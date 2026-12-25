import { GoogleGenAI } from "@google/genai";
import crypto from "crypto";
import type { Express, Response } from "express";
import fs from "fs";
import {
  type AuthedRequest,
  createId,
  maskReference,
  requireAuth,
} from "./auth.ts";
import {
  type DbDiscoveryCase,
  type DbDiscoveryDocument,
  type DbDiscoveryPossibleAsset,
  type DbDiscoveryScanRecord,
  type DbDuplicateWarning,
  type DbFinancialConnection,
  mutateDb,
  readDb,
} from "./db.ts";
import {
  VALID_ASSET_CATEGORIES,
  canEditCase,
  computeCaseSummary,
  pushAudit,
  resolveSafeUploadPath,
} from "./discoveryRoutes.ts";

const SCANNER_MODEL = "gemini-helium";
const MAX_SCAN_BYTES = 8 * 1024 * 1024;
const ALLOWED_SCAN_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY_MISSING");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function mapScannerError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw === "GEMINI_API_KEY_MISSING" || raw.includes("not configured")) {
    return {
      status: 503,
      message:
        "AI Document Scanner is unavailable because the server Gemini API key is not configured. Please verify it in Settings > Secrets and retry.",
    };
  }
  if (
    raw.includes("API_KEY_INVALID") ||
    raw.includes("403") ||
    raw.includes("PERMISSION_DENIED") ||
    raw.includes("UNAUTHENTICATED")
  ) {
    return {
      status: 502,
      message:
        "Unable to authorize the AI scanning service. Please verify the API key in Settings > Secrets and retry.",
    };
  }
  if (raw.includes("429") || raw.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message:
        "The AI scanning service reached its rate limit. Please wait a moment and retry.",
    };
  }
  if (raw.includes("UNREADABLE_DOC:")) {
    return {
      status: 422,
      message: raw.replace("UNREADABLE_DOC:", "").trim(),
    };
  }
  if (error instanceof SyntaxError || raw.includes("JSON")) {
    return {
      status: 502,
      message:
        "The AI scanner returned an invalid structured response. Please retry with a clearer document.",
    };
  }
  return {
    status: 502,
    message:
      "AI document processing failed. Please verify the file is readable and retry.",
  };
}

// Mask PAN, Aadhaar, and long numeric account/policy/card references before storing previews or logs
export function maskSensitiveInText(input: string): string {
  if (!input) return "";
  let out = input;
  // Mask Indian PAN pattern (e.g., ABCDE1234F -> AB••••4F)
  out = out.replace(/\b([A-Z]{5})([0-9]{4})([A-Z])\b/gi, (_m, a: string, b: string, c: string) => {
    return `${a.slice(0, 2).toUpperCase()}••••${b.slice(-1)}${c.toUpperCase()}`;
  });
  // Mask Aadhaar-like spaced/hyphenated 12 digits
  out = out.replace(/\b\d{4}[\s-]\d{4}[\s-](\d{4})\b/g, "XXXX-XXXX-$1");
  // Mask any continuous 8+ digit identifier (keep only last 4 digits)
  out = out.replace(/\b\d{8,20}\b/g, (digits) => `XXXX${digits.slice(-4)}`);
  // Mask common sensitive auth secrets if accidentally present in pasted text (without touching postal PIN placeholders)
  out = out.replace(/\b(OTP|CVV|PASSWORD|PASSCODE|UPI\s+PIN|ATM\s+PIN)\s*[:=\-]?\s*\S+/gi, "$1: [REDACTED]");
  out = out.replace(/\bPIN\s*[:=\-]\s*\d{4,6}\b/gi, "PIN: [REDACTED]");
  return out;
}

function validateFileIntegrity(
  buf: Buffer,
  mimeType: string
): { ok: true; textLength: number; decodedText?: string } | { ok: false; reason: string } {
  if (!buf || buf.length === 0) {
    return { ok: false, reason: "The uploaded file is empty (0 bytes)." };
  }
  if (buf.length > MAX_SCAN_BYTES) {
    return { ok: false, reason: "The file exceeds the 8 MB scanner limit." };
  }
  if (!ALLOWED_SCAN_MIMES.has(mimeType)) {
    return {
      ok: false,
      reason: "Unsupported file format. Upload PDF, JPG, JPEG, PNG, WebP, or TXT.",
    };
  }

  if (mimeType === "application/pdf") {
    const header = buf.subarray(0, 1024).toString("latin1");
    if (!header.includes("%PDF-")) {
      return {
        ok: false,
        reason: "This PDF file appears corrupted or invalid (missing PDF header). Upload a valid PDF and retry.",
      };
    }
    if (buf.length < 100) {
      return {
        ok: false,
        reason: "This PDF file appears truncated or incomplete. Please re-upload the full document.",
      };
    }
    const tail = buf.subarray(Math.max(0, buf.length - 1024)).toString("latin1");
    if (!tail.includes("%%EOF")) {
      return {
        ok: false,
        reason: "This PDF file appears truncated or corrupted (missing end-of-file marker). Please re-upload and retry.",
      };
    }
    return { ok: true, textLength: 0 };
  }

  if (mimeType === "image/png") {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
      return {
        ok: false,
        reason: "This PNG image appears corrupted or invalid. Please re-export and retry.",
      };
    }
    return { ok: true, textLength: 0 };
  }

  if (mimeType === "image/jpeg") {
    if (buf.length < 16 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return {
        ok: false,
        reason: "This JPEG image appears corrupted or invalid. Please re-upload and retry.",
      };
    }
    return { ok: true, textLength: 0 };
  }

  if (mimeType === "image/webp") {
    if (
      buf.length < 16 ||
      buf.subarray(0, 4).toString("ascii") !== "RIFF" ||
      buf.subarray(8, 12).toString("ascii") !== "WEBP"
    ) {
      return {
        ok: false,
        reason: "This WebP image appears corrupted or invalid. Please re-upload and retry.",
      };
    }
    return { ok: true, textLength: 0 };
  }

  // Plain text validation: ensure UTF-8 readable text (not binary garbage)
  const decoded = buf.toString("utf-8").replace(/\0/g, "");
  const trimmed = decoded.trim();
  if (trimmed.length < 8) {
    return {
      ok: false,
      reason: "The text file has too little readable content to analyze.",
    };
  }
  const controlMatches = buf.filter(
    (byte) => byte < 9 || (byte > 13 && byte < 32)
  ).length;
  if (controlMatches / buf.length > 0.1) {
    return {
      ok: false,
      reason: "This TXT file appears to contain unreadable binary or corrupted bytes.",
    };
  }
  return { ok: true, textLength: trimmed.length, decodedText: trimmed };
}

interface RawAiFinding {
  institutionName: string;
  assetCategory: string;
  maskedReference: string;
  nomineeName: string;
  holderOrPolicyholder: string;
  amountOrPremium: string;
  pageOrMessageRef: string;
  confidenceScore: number;
  detailsSummary: string;
  branchOrDpOrScheme: string;
  policyOrAccountType: string;
  statusHint: string;
  maturityOrExpiryDate: string;
  agentOrContactHint: string;
}

interface RawAiConnection {
  patternType: string;
  institutionName: string;
  supportingTransaction: string;
  dateOrFrequency: string;
  amountHint: string;
  explanation: string;
}

interface RawAiExtractionResult {
  documentReadable: boolean;
  unreadableReason: string;
  extractedTextPreview: string;
  findings: RawAiFinding[];
  connections: RawAiConnection[];
}

function normalizeCategory(raw: string): string {
  const lower = (raw || "").toLowerCase();
  const exact = VALID_ASSET_CATEGORIES.find((c) => c.toLowerCase() === lower);
  if (exact) return exact;
  if (lower.includes("fixed deposit") || lower.includes("fd") || lower.includes("rd")) {
    return "Fixed deposits";
  }
  if (lower.includes("health")) return "Health insurance";
  if (lower.includes("insurance") || lower.includes("lic") || lower.includes("term") || lower.includes("policy")) {
    return "Life insurance";
  }
  if (lower.includes("mutual") || lower.includes("sip") || lower.includes("amc") || lower.includes("folio")) {
    return "Mutual funds";
  }
  if (lower.includes("demat") || lower.includes("share") || lower.includes("stock") || lower.includes("equity") || lower.includes("cdsl") || lower.includes("nsdl")) {
    return "Shares and demat accounts";
  }
  if (lower.includes("epf") || lower.includes("ppf") || lower.includes("uan")) {
    return "EPF and PPF";
  }
  if (lower.includes("nps") || lower.includes("pran") || lower.includes("pension")) {
    return "NPS and pension";
  }
  if (lower.includes("loan") || lower.includes("property") || lower.includes("mortgage")) {
    return "Property and loans";
  }
  return "Bank accounts";
}

function normalizeInstitutionKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/\b(ltd|limited|bank|india|of|pvt|private|insurance|co|company|life|general|mutual|fund|amc|investments|financial|services)\b/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function extractLast4Digits(ref: string): string {
  const cleaned = (ref || "").replace(/[^a-zA-Z0-9]/g, "");
  if (!cleaned || /notprovided|unknown|na/i.test(cleaned)) return "";
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length >= 3) return digits.slice(-4);
  return cleaned.length >= 4 ? cleaned.slice(-4).toLowerCase() : "";
}

function normalizeNomineeKey(name: string): string {
  return (name || "")
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|smt|shri|dr|late)\b\.?/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function clampConfidence(val: unknown): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return 50;
  // Convert 0..1 scores to 0..100 if model ever returns decimal probability
  if (n > 0 && n <= 1) return Math.round(n * 100);
  return Math.max(0, Math.min(100, Math.round(n)));
}

async function extractWithGemini(
  buf: Buffer,
  mimeType: string,
  fileName: string,
  docCategory: string,
  decodedText?: string
): Promise<RawAiExtractionResult> {
  const ai = getGeminiClient();

  const systemInstruction =
    "You are a forensic financial document extraction assistant for Family Claim Helper, helping families discover possible financial assets after a death. " +
    "Read the provided document accurately (performing OCR if PDF or image). " +
    "CRITICAL RULES:\n" +
    "1. Extract ONLY facts explicitly present in the document. NEVER invent institutions, account numbers, balances, nominees, or dates.\n" +
    "2. Mask ALL sensitive identifiers to AT MOST the last 4 characters (e.g., XXXX4821, AB••••4F). NEVER return full PAN, Aadhaar, account, policy, folio, UAN, PRAN, card, or DP numbers.\n" +
    "3. NEVER extract, repeat, or ask for passwords, OTPs, UPI PINs, ATM PINs, or CVVs. Redact them if encountered.\n" +
    "4. If the document is blank, illegible, corrupted, or contains no readable financial information, set documentReadable=false and explain why in unreadableReason.\n" +
    "5. Choose assetCategory strictly from: " +
    VALID_ASSET_CATEGORIES.join(", ") +
    ".\n" +
    "6. For bank documents: extract bank name, branch, masked account number, account type, FD/RD clues, recurring insurance/SIP deductions, dividends, interest credits.\n" +
    "7. For insurance documents: extract insurer, masked policy number, policy type, policyholder, insured person, nominee name, premium/amount, status, maturity/expiry date, agent contact clue.\n" +
    "8. For investments: extract AMC/fund/institution, scheme name, masked folio/demat ref, DP name, SIP details, shareholding or dividend clues.\n" +
    "9. For retirement documents: extract EPF/PPF/NPS/pension institution, masked member/UAN/PRAN/account ref, contribution or pension clues.\n" +
    "10. For SMS/email screenshots or TXT exports: extract institution, transaction type, amount, date, masked reference clue, recurring pattern clues.\n" +
    "11. In connections[], list financial intelligence patterns (recurring SIP, insurance premium payment, FD interest, dividend credit, pension deposit, repeated payments to same institution) with the exact supporting transaction line/clue and a plain-language explanation.\n" +
    "12. Provide honest confidenceScore (0 to 100) reflecting how clearly and explicitly the document supports each finding (e.g., official policy doc = 85-98, SMS clue = 55-78, partial/blurry mention = 30-55).\n" +
    "13. Keep extractedTextPreview short (<= 600 chars) and masked — it must be actual text read from the document.";

  const inputBlocks: Array<
    | { type: "text"; text: string }
    | { type: "image"; mime_type: string; data: string }
    | { type: "document"; mime_type: string; data: string }
  > = [];

  if (mimeType === "text/plain") {
    const safeText = maskSensitiveInText((decodedText || buf.toString("utf-8")).slice(0, 20000));
    inputBlocks.push({
      type: "text",
      text: `Document category: ${docCategory}\nFile name: ${fileName}\n\nDocument text:\n${safeText}`,
    });
  } else if (mimeType === "application/pdf") {
    inputBlocks.push({
      type: "document",
      mime_type: "application/pdf",
      data: buf.toString("base64"),
    });
    inputBlocks.push({
      type: "text",
      text: `Document category: ${docCategory}\nFile name: ${fileName}\nPerform OCR/text extraction and extract all explicit financial asset findings and recurring financial connection patterns.`,
    });
  } else {
    inputBlocks.push({
      type: "image",
      mime_type: mimeType,
      data: buf.toString("base64"),
    });
    inputBlocks.push({
      type: "text",
      text: `Document category: ${docCategory}\nFile name: ${fileName}\nPerform OCR and extract all explicit financial asset findings and recurring financial connection patterns.`,
    });
  }

  const interaction = await ai.interactions.create({
    model: SCANNER_MODEL,
    input: inputBlocks,
    system_instruction: systemInstruction,
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          documentReadable: { type: "boolean" },
          unreadableReason: { type: "string" },
          extractedTextPreview: { type: "string" },
          findings: {
            type: "array",
            items: {
              type: "object",
              properties: {
                institutionName: { type: "string" },
                assetCategory: { type: "string" },
                maskedReference: { type: "string" },
                nomineeName: { type: "string" },
                holderOrPolicyholder: { type: "string" },
                amountOrPremium: { type: "string" },
                pageOrMessageRef: { type: "string" },
                confidenceScore: { type: "number" },
                detailsSummary: { type: "string" },
                branchOrDpOrScheme: { type: "string" },
                policyOrAccountType: { type: "string" },
                statusHint: { type: "string" },
                maturityOrExpiryDate: { type: "string" },
                agentOrContactHint: { type: "string" },
              },
              required: [
                "institutionName",
                "assetCategory",
                "maskedReference",
                "nomineeName",
                "holderOrPolicyholder",
                "amountOrPremium",
                "pageOrMessageRef",
                "confidenceScore",
                "detailsSummary",
                "branchOrDpOrScheme",
                "policyOrAccountType",
                "statusHint",
                "maturityOrExpiryDate",
                "agentOrContactHint",
              ],
            },
          },
          connections: {
            type: "array",
            items: {
              type: "object",
              properties: {
                patternType: { type: "string" },
                institutionName: { type: "string" },
                supportingTransaction: { type: "string" },
                dateOrFrequency: { type: "string" },
                amountHint: { type: "string" },
                explanation: { type: "string" },
              },
              required: [
                "patternType",
                "institutionName",
                "supportingTransaction",
                "dateOrFrequency",
                "amountHint",
                "explanation",
              ],
            },
          },
        },
        required: [
          "documentReadable",
          "unreadableReason",
          "extractedTextPreview",
          "findings",
          "connections",
        ],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("UNREADABLE_DOC: The AI scanner returned an empty response. Please retry with a clearer document.");
  }
  return JSON.parse(rawText) as RawAiExtractionResult;
}

function addWarningIfNotExists(
  c: DbDiscoveryCase,
  warning: Omit<DbDuplicateWarning, "id" | "resolved" | "resolvedAt" | "createdAt">,
  now: string
): boolean {
  if (!c.duplicateWarnings) c.duplicateWarnings = [];
  const exists = c.duplicateWarnings.some(
    (w) =>
      w.kind === warning.kind &&
      w.title.toLowerCase() === warning.title.toLowerCase() &&
      w.details === warning.details
  );
  if (exists) return false;
  c.duplicateWarnings.unshift({
    id: createId("dwr"),
    ...warning,
    resolved: false,
    resolvedAt: null,
    createdAt: now,
  });
  return true;
}

function applyFindingsWithDedupeAndConflicts(
  c: DbDiscoveryCase,
  doc: DbDiscoveryDocument,
  rawFindings: RawAiFinding[],
  rawConnections: RawAiConnection[],
  now: string
): {
  createdCount: number;
  duplicateCount: number;
  conflictCount: number;
  connectionsCount: number;
} {
  let createdCount = 0;
  let duplicateCount = 0;
  let conflictCount = 0;
  let connectionsCount = 0;

  if (!c.financialConnections) c.financialConnections = [];
  if (!c.duplicateWarnings) c.duplicateWarnings = [];

  // Duplicate document warning check (if doc hash matches any other doc in case)
  if (doc.contentHash) {
    const hashPeer = c.documents.find(
      (d) => d.id !== doc.id && d.contentHash === doc.contentHash
    );
    if (hashPeer) {
      if (
        addWarningIfNotExists(
          c,
          {
            kind: "duplicate_document",
            title: `Repeated document content: ${doc.originalName}`,
            details: `"${doc.originalName}" shares identical content (SHA-256) with "${hashPeer.originalName}". Duplicate findings will be merged/flagged instead of duplicated.`,
            relatedIds: [hashPeer.id, doc.id],
          },
          now
        )
      ) {
        duplicateCount += 1;
      }
    }
  }

  for (const raw of rawFindings) {
    const institutionName = String(raw.institutionName || "").trim().slice(0, 140);
    if (!institutionName) continue;

    const assetCategory = normalizeCategory(raw.assetCategory);
    const safeRefRaw = maskSensitiveInText(String(raw.maskedReference || "").trim());
    const maskedRef =
      safeRefRaw && !/^not provided|unknown|n\/a$/i.test(safeRefRaw)
        ? maskReference(safeRefRaw)
        : "Not provided";
    const nomineeName = maskSensitiveInText(String(raw.nomineeName || "").trim()).slice(0, 120);
    const confidenceScore = clampConfidence(raw.confidenceScore);
    const pageOrMessageRef = maskSensitiveInText(String(raw.pageOrMessageRef || "").trim()).slice(0, 80);
    const detailsSummary = maskSensitiveInText(String(raw.detailsSummary || "").trim()).slice(0, 380);

    const extractedDetails: Record<string, string> = {};
    const addDetail = (key: string, val: string) => {
      const clean = maskSensitiveInText(String(val || "").trim()).slice(0, 180);
      if (clean && !/^(n\/a|none|unknown|not provided|-)$/i.test(clean)) {
        extractedDetails[key] = clean;
      }
    };
    addDetail("Holder / Policyholder", raw.holderOrPolicyholder);
    addDetail("Amount / Premium", raw.amountOrPremium);
    addDetail("Branch / DP / Scheme", raw.branchOrDpOrScheme);
    addDetail("Type", raw.policyOrAccountType);
    addDetail("Status", raw.statusHint);
    addDetail("Maturity / Expiry", raw.maturityOrExpiryDate);
    addDetail("Agent / Contact Clue", raw.agentOrContactHint);
    if (nomineeName) addDetail("Nominee", nomineeName);

    const instKey = normalizeInstitutionKey(institutionName);
    const refLast4 = extractLast4Digits(maskedRef);
    const nomKey = normalizeNomineeKey(nomineeName);

    // 1. Check existing possible assets for exact duplicate OR same-institution clues OR nominee conflicts
    const samePossibleMatch = c.possibleAssets.find((p) => {
      const pInst = normalizeInstitutionKey(p.institutionName);
      if (!instKey || pInst !== instKey || p.assetCategory !== assetCategory) return false;
      const pLast4 = extractLast4Digits(p.maskedReference);
      if (refLast4 && pLast4) return refLast4 === pLast4;
      if (!refLast4 && !pLast4) return true;
      // One has ref and the other doesn't (e.g., SMS clue vs full policy doc) -> treat as possible link/duplicate review
      return false;
    });

    // 2. Check existing known assets for nominee conflict or reference match
    const matchingKnown = c.knownAssets.filter((k) => {
      const kInst = normalizeInstitutionKey(k.institution);
      return instKey && kInst === instKey;
    });

    let conflictNote = "";
    if (nomKey) {
      for (const k of matchingKnown) {
        const kNomKey = normalizeNomineeKey(k.holderOrNominee);
        if (kNomKey && kNomKey !== nomKey) {
          conflictNote = `Nominee conflict: "${nomineeName}" in ${doc.originalName} vs "${k.holderOrNominee}" in Known Assets (${k.institution}).`;
          if (
            addWarningIfNotExists(
              c,
              {
                kind: "nominee_conflict",
                title: `Conflicting nominee for ${institutionName}`,
                details: conflictNote,
                relatedIds: [k.id, doc.id],
              },
              now
            )
          ) {
            conflictCount += 1;
          }
        }
      }
      for (const p of c.possibleAssets) {
        const pInst = normalizeInstitutionKey(p.institutionName);
        if (!instKey || pInst !== instKey) continue;
        const pNomKey = normalizeNomineeKey(p.nomineeName || "");
        if (pNomKey && pNomKey !== nomKey) {
          const msg = `Nominee conflict: "${nomineeName}" in ${doc.originalName} vs "${p.nomineeName}" in ${p.sourceDocumentName || "existing lead"} (${p.institutionName}, Ref ${p.maskedReference}).`;
          conflictNote = conflictNote ? `${conflictNote} ${msg}` : msg;
          p.conflictNote = p.conflictNote ? p.conflictNote : msg;
          if (
            addWarningIfNotExists(
              c,
              {
                kind: "nominee_conflict",
                title: `Conflicting nominee for ${institutionName}`,
                details: msg,
                relatedIds: [p.id, doc.id],
              },
              now
            )
          ) {
            conflictCount += 1;
          }
        }
      }
    }

    // 3. Check different account/policy references at same institution & category (warn, never auto-delete!)
    if (refLast4) {
      const diffRefPeer = c.possibleAssets.find((p) => {
        const pInst = normalizeInstitutionKey(p.institutionName);
        if (!instKey || pInst !== instKey || p.assetCategory !== assetCategory) return false;
        const pLast4 = extractLast4Digits(p.maskedReference);
        return Boolean(pLast4 && pLast4 !== refLast4);
      });
      if (diffRefPeer) {
        addWarningIfNotExists(
          c,
          {
            kind: "same_institution_diff_ref",
            title: `Multiple references at ${institutionName} (${assetCategory})`,
            details: `Found Ref ${maskedRef} in "${doc.originalName}" alongside Ref ${diffRefPeer.maskedReference} in "${diffRefPeer.sourceDocumentName || "existing record"}". Verify whether these are separate accounts/policies.`,
            relatedIds: [diffRefPeer.id, doc.id],
          },
          now
        );
      }
    }

    if (samePossibleMatch) {
      // If there is a nominee conflict with the existing match, keep a distinct warning AND still avoid blind duplicate creation
      samePossibleMatch.isDuplicateFlag = true;
      if (confidenceScore > (samePossibleMatch.confidenceScore ?? 0)) {
        samePossibleMatch.confidenceScore = confidenceScore;
      }
      if (nomineeName && !samePossibleMatch.nomineeName) {
        samePossibleMatch.nomineeName = nomineeName;
      }
      if (Object.keys(extractedDetails).length > 0) {
        samePossibleMatch.extractedDetails = {
          ...(samePossibleMatch.extractedDetails || {}),
          ...extractedDetails,
        };
      }
      if (conflictNote && !samePossibleMatch.conflictNote?.includes(conflictNote)) {
        samePossibleMatch.conflictNote = conflictNote;
      }
      samePossibleMatch.updatedAt = now;
      if (
        addWarningIfNotExists(
          c,
          {
            kind: "duplicate_asset",
            title: `Possible duplicate asset skipped: ${institutionName}`,
            details: `Finding (${assetCategory}, Ref ${maskedRef}) from "${doc.originalName}" matches existing lead from "${samePossibleMatch.sourceDocumentName || "earlier entry"}" (Ref ${samePossibleMatch.maskedReference}). Updated details without duplicating.`,
            relatedIds: [samePossibleMatch.id, doc.id],
          },
          now
        )
      ) {
        duplicateCount += 1;
      }
      continue;
    }

    // Create new possible asset in review queue (never auto-marked legally verified!)
    const item: DbDiscoveryPossibleAsset = {
      id: createId("dpa"),
      institutionName,
      assetCategory,
      maskedReference: maskedRef,
      sourceDocumentId: doc.id,
      sourceDocumentName: doc.originalName,
      sourcePageOrRef: pageOrMessageRef,
      discoveryDate: now.slice(0, 10),
      status: "Awaiting User Review",
      origin: "AI Scan",
      confidenceScore,
      nomineeName,
      extractedDetails,
      isDuplicateFlag: false,
      conflictNote,
      notes: detailsSummary,
      createdAt: now,
      updatedAt: now,
    };
    c.possibleAssets.unshift(item);
    createdCount += 1;
  }

  // Save financial intelligence connections (avoid exact duplicates for same doc)
  for (const conn of rawConnections) {
    const patternType = String(conn.patternType || "").trim().slice(0, 80);
    const institutionName = String(conn.institutionName || "").trim().slice(0, 140);
    const supportingTransaction = maskSensitiveInText(
      String(conn.supportingTransaction || "").trim()
    ).slice(0, 260);
    const explanation = maskSensitiveInText(String(conn.explanation || "").trim()).slice(0, 320);
    if (!patternType || !institutionName || !supportingTransaction) continue;

    const alreadyExists = c.financialConnections.some(
      (x) =>
        x.sourceDocumentId === doc.id &&
        x.institutionName.toLowerCase() === institutionName.toLowerCase() &&
        x.supportingTransaction.toLowerCase() === supportingTransaction.toLowerCase()
    );
    if (alreadyExists) continue;

    const entry: DbFinancialConnection = {
      id: createId("fnc"),
      patternType,
      institutionName,
      supportingTransaction,
      sourceDocumentId: doc.id,
      sourceDocumentName: doc.originalName,
      dateOrFrequency: maskSensitiveInText(String(conn.dateOrFrequency || "").trim()).slice(0, 80),
      amountHint: maskSensitiveInText(String(conn.amountHint || "").trim()).slice(0, 60),
      explanation: explanation || `Possible ${patternType.toLowerCase()} connection with ${institutionName}.`,
      createdAt: now,
    };
    c.financialConnections.unshift(entry);
    connectionsCount += 1;
  }

  return { createdCount, duplicateCount, conflictCount, connectionsCount };
}

export function registerScannerRoutes(app: Express): void {
  // Run real AI OCR / financial extraction on an uploaded discovery case document
  app.post(
    "/api/discovery/:caseId/documents/:docId/scan",
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const docId = String(req.params.docId);
      const consentConfirmed = Boolean(req.body?.consentConfirmed);

      if (!consentConfirmed) {
        return res.status(400).json({
          error:
            "Explicit privacy consent is required before sending a document to the AI scanner.",
        });
      }

      const dbSnap = readDb();
      const caseSnap = dbSnap.discoveryCases.find((c) => c.id === caseId);
      if (!caseSnap) {
        return res.status(404).json({ error: "Discovery case not found." });
      }
      if (!canEditCase(caseSnap, req.user!.id)) {
        return res.status(403).json({
          error: "You are not authorized to run AI document scanning on this case.",
        });
      }
      const docSnap = caseSnap.documents.find((d) => d.id === docId);
      if (!docSnap) {
        return res.status(404).json({ error: "Document not found in this case." });
      }

      const filePath = resolveSafeUploadPath(docSnap.storedFileName);
      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({
          error: "Document file is missing on server storage. Please re-upload and retry.",
        });
      }

      const startedAt = new Date().toISOString();
      const scanId = createId("scn");

      // Record failure helper that persists honest scan failure & audit log
      const recordFailure = (status: number, errorMessage: string, textLen = 0) => {
        const completedAt = new Date().toISOString();
        const updated = mutateDb((db) => {
          const c = db.discoveryCases.find((x) => x.id === caseId);
          if (!c) return null;
          const d = c.documents.find((x) => x.id === docId);
          if (d) {
            d.scanStatus = "Failed";
            d.lastScanId = scanId;
            d.lastScanError = errorMessage.slice(0, 300);
            d.lastScannedAt = completedAt;
          }
          if (!c.scanHistory) c.scanHistory = [];
          const rec: DbDiscoveryScanRecord = {
            id: scanId,
            documentId: docSnap.id,
            documentName: docSnap.originalName,
            docCategory: docSnap.category,
            status: "Failed",
            startedAt,
            completedAt,
            extractedTextLength: textLen,
            findingsCount: 0,
            connectionsCount: 0,
            duplicateCount: 0,
            conflictCount: 0,
            errorMessage: errorMessage.slice(0, 300),
            modelUsed: SCANNER_MODEL,
            consentGivenByUserId: req.user!.id,
            consentGivenByName: req.user!.fullName,
            consentTimestamp: startedAt,
          };
          c.scanHistory.unshift(rec);
          c.updatedAt = completedAt;
          pushAudit(
            db,
            c,
            req.user!.id,
            req.user!.fullName,
            "AI document scan failed",
            `${docSnap.originalName}: ${errorMessage.slice(0, 200)}`
          );
          return computeCaseSummary(c, req.user!.id);
        });
        return res.status(status).json({ error: errorMessage, discoveryCase: updated });
      };

      // Step 1: Read bytes & validate file integrity
      let buf: Buffer;
      try {
        buf = fs.readFileSync(filePath);
      } catch {
        return recordFailure(500, "Could not read the stored document file. Please re-upload and retry.");
      }

      const integrity = validateFileIntegrity(buf, docSnap.mimeType);
      if (!integrity.ok) {
        return recordFailure(422, integrity.reason, 0);
      }

      // Compute content hash if legacy doc didn't have one
      const contentHash =
        docSnap.contentHash || crypto.createHash("sha256").update(buf).digest("hex");

      // Step 2: Run real Gemini extraction (NO fake fallback!)
      let extracted: RawAiExtractionResult;
      try {
        extracted = await extractWithGemini(
          buf,
          docSnap.mimeType,
          docSnap.originalName,
          docSnap.category,
          integrity.decodedText
        );
      } catch (err) {
        const mapped = mapScannerError(err);
        return recordFailure(mapped.status, mapped.message, integrity.textLength);
      }

      if (!extracted.documentReadable) {
        const reason =
          maskSensitiveInText(extracted.unreadableReason || "").trim() ||
          "The scanner could not read clear financial text from this file. Please upload a clearer scan or text export and retry.";
        return recordFailure(422, reason, integrity.textLength);
      }

      const safePreview = maskSensitiveInText(
        (extracted.extractedTextPreview || integrity.decodedText || "").slice(0, 600)
      );
      const completedAt = new Date().toISOString();

      const outcome = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return null;
        const doc = c.documents.find((d) => d.id === docId);
        if (!doc) return null;

        doc.contentHash = contentHash;
        doc.scanStatus = "Processed";
        doc.lastScanId = scanId;
        doc.lastScanError = "";
        doc.lastScannedAt = completedAt;
        doc.extractedTextPreview = safePreview;

        const stats = applyFindingsWithDedupeAndConflicts(
          c,
          doc,
          Array.isArray(extracted.findings) ? extracted.findings : [],
          Array.isArray(extracted.connections) ? extracted.connections : [],
          completedAt
        );

        if (!c.scanHistory) c.scanHistory = [];
        const scanRecord: DbDiscoveryScanRecord = {
          id: scanId,
          documentId: doc.id,
          documentName: doc.originalName,
          docCategory: doc.category,
          status: "Succeeded",
          startedAt,
          completedAt,
          extractedTextLength: integrity.textLength || safePreview.length,
          findingsCount: stats.createdCount,
          connectionsCount: stats.connectionsCount,
          duplicateCount: stats.duplicateCount,
          conflictCount: stats.conflictCount,
          errorMessage: "",
          modelUsed: SCANNER_MODEL,
          consentGivenByUserId: req.user!.id,
          consentGivenByName: req.user!.fullName,
          consentTimestamp: startedAt,
        };
        c.scanHistory.unshift(scanRecord);
        c.updatedAt = completedAt;

        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          "AI document scan completed",
          `${doc.originalName}: ${stats.createdCount} new possible assets, ${stats.connectionsCount} connections, ${stats.duplicateCount} duplicates, ${stats.conflictCount} conflicts (consent recorded).`
        );

        return {
          scanRecord,
          stats,
          discoveryCase: computeCaseSummary(c, req.user!.id),
        };
      });

      if (!outcome) {
        return res.status(404).json({ error: "Discovery case or document was removed during scan." });
      }
      return res.json(outcome);
    }
  );

  // Resolve / acknowledge a duplicate or conflict warning (never deletes underlying records!)
  app.post(
    "/api/discovery/:caseId/duplicate-warnings/:warnId/resolve",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const warnId = String(req.params.warnId);

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to update warnings on this case." };
        }
        const warn = (c.duplicateWarnings || []).find((w) => w.id === warnId);
        if (!warn) return { status: 404 as const, error: "Warning not found." };

        warn.resolved = true;
        warn.resolvedByName = req.user!.fullName;
        warn.resolvedAt = new Date().toISOString();
        c.updatedAt = warn.resolvedAt;
        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          "Reviewed duplicate/conflict warning",
          warn.title
        );
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );
}

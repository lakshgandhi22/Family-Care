import crypto from "crypto";
import type { Express, Response } from "express";
import fs from "fs";
import path from "path";
import {
  type AuthedRequest,
  createId,
  getActiveMembership,
  hasPermission,
  maskReference,
  requireAuth,
  validateUploadBytes,
} from "./auth.ts";
import {
  type ClaimantCapacity,
  type DatabaseSchema,
  type DbDiscoveryCase,
  type DbDiscoveryDocument,
  type DbDiscoveryKnownAsset,
  type DbDiscoveryPossibleAsset,
  type DiscoveryCaseStatus,
  type PossibleAssetStatus,
  type TriState,
  mutateDb,
  readDb,
} from "./db.ts";
import {
  OFFICIAL_SOURCES,
  computeClaimReadiness,
  detectSpecialCases,
  refreshChecklistAvailability,
} from "./claimRules.ts";
import { computeTrackerAnalytics } from "./claimTrackerRoutes.ts";

const DATA_DIR = path.resolve(process.cwd(), "data");
const UPLOADS_DIR = path.resolve(DATA_DIR, "uploads");
const KEY_FILE = path.resolve(DATA_DIR, ".vault-key");

const ALLOWED_DOC_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
]);

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const VALID_TRISTATE: TriState[] = ["Yes", "No", "Unknown"];
const VALID_CASE_STATUSES: DiscoveryCaseStatus[] = [
  "Draft",
  "In Progress",
  "Under Review",
  "Ready for Claims",
];
const VALID_CAPACITIES: ClaimantCapacity[] = [
  "",
  "Nominee",
  "Legal Heir",
  "Executor",
  "Authorized Representative",
  "Multiple Roles",
];
export const VALID_POSSIBLE_STATUSES: PossibleAssetStatus[] = [
  "Unverified",
  "Awaiting User Review",
  "Verified",
  "Rejected",
  "Duplicate",
  "Uncertain",
];
export const VALID_ASSET_CATEGORIES = [
  "Bank accounts",
  "Fixed deposits",
  "Life insurance",
  "Health insurance",
  "Mutual funds",
  "Shares and demat accounts",
  "EPF and PPF",
  "NPS and pension",
  "Property and loans",
];
const VALID_DOC_CATEGORIES = [
  "Death certificate",
  "PAN document",
  "Identity proof",
  "Address proof",
  "Bank statements",
  "Passbooks",
  "Insurance policies",
  "Investment statements",
  "Will",
  "Legal heir certificate",
  "Succession certificate",
  "Other supporting documents",
];

function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o700 });
  }
}

function getEncryptionKey(): Buffer {
  const envKey = process.env.VAULT_ENCRYPTION_KEY?.trim();
  if (envKey && envKey.length >= 16) {
    return crypto.createHash("sha256").update(envKey).digest();
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  if (fs.existsSync(KEY_FILE)) {
    const hex = fs.readFileSync(KEY_FILE, "utf-8").trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, "hex");
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, generated.toString("hex"), { encoding: "utf-8", mode: 0o600 });
  return generated;
}

function encryptSensitive(plain: string): string {
  const clean = plain.trim();
  if (!clean) return "";
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(clean, "utf-8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

function maskPan(pan: string): string {
  const clean = pan.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!clean) return "";
  if (clean.length < 5) return "••••";
  return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
}

function extractAadhaarLast4(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits ? digits.slice(-4) : "";
}

function normalizeTri(val: unknown, fallback: TriState = "Unknown"): TriState {
  return VALID_TRISTATE.includes(val as TriState) ? (val as TriState) : fallback;
}

export function resolveSafeUploadPath(storedFileName: string): string | null {
  const safeBase = path.basename(storedFileName);
  if (!/^[a-zA-Z0-9_\-.]+$/.test(safeBase)) return null;
  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

function generateCaseRef(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `FCH-${year}-${suffix}`;
}

const PROTECTED_CLAIM_STATUSES = new Set([
  "Submitted",
  "Under Review",
  "Additional Documents Requested",
  "Approved",
  "Settled",
  "Rejected",
  "Closed",
]);

function maskAuditText(input: string): string {
  return input
    .replace(/\b([A-Z]{5})([0-9]{4})([A-Z])\b/gi, (_m, a: string, b: string, c: string) =>
      `${a.slice(0, 2).toUpperCase()}••••${b.slice(-1)}${c.toUpperCase()}`
    )
    .replace(/\b\d{4}[\s-]\d{4}[\s-](\d{4})\b/g, "XXXX-XXXX-$1")
    .replace(/\b\d{8,20}\b/g, (d) => `XXXX${d.slice(-4)}`);
}

export function pushAudit(
  db: DatabaseSchema,
  c: DbDiscoveryCase,
  userId: string,
  userName: string,
  action: string,
  details: string
): void {
  const timestamp = new Date().toISOString();
  const safeDetails = maskAuditText(details).slice(0, 400);
  c.auditLog.unshift({
    id: createId("daud"),
    actorUserId: userId,
    actorName: userName,
    action,
    details: safeDetails,
    timestamp,
  });
  if (c.auditLog.length > 200) c.auditLog = c.auditLog.slice(0, 200);

  if (c.familyId) {
    db.auditLogs.unshift({
      id: createId("aud"),
      familyId: c.familyId,
      actorUserId: userId,
      actorName: userName,
      category: "claim",
      action: `[Discovery ${c.caseReferenceId}] ${action}`,
      details: safeDetails,
      timestamp,
    });
    if (db.auditLogs.length > 500) db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

export function canViewCase(c: DbDiscoveryCase, userId: string): boolean {
  if (c.ownerUserId === userId) return true;
  if (!c.familyId) return false;
  const m = getActiveMembership(c.familyId, userId);
  if (!m) return false;
  return (
    m.role === "Primary Account Holder" ||
    hasPermission(m, "canManageClaims") ||
    hasPermission(m, "canViewAssets")
  );
}

export function canEditCase(c: DbDiscoveryCase, userId: string): boolean {
  if (c.ownerUserId === userId) return true;
  if (!c.familyId) return false;
  const m = getActiveMembership(c.familyId, userId);
  if (!m) return false;
  return m.role === "Primary Account Holder" || hasPermission(m, "canManageClaims");
}

function sanitizeDoc(doc: DbDiscoveryDocument) {
  return {
    id: doc.id,
    vaultDocumentId: doc.vaultDocumentId,
    category: doc.category,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    notes: doc.notes,
    uploadedByName: doc.uploadedByName,
    contentHash: doc.contentHash || "",
    scanStatus: doc.scanStatus || "Pending",
    lastScanId: doc.lastScanId ?? null,
    lastScanError: doc.lastScanError || "",
    lastScannedAt: doc.lastScannedAt ?? null,
    extractedTextPreview: doc.extractedTextPreview || "",
    createdAt: doc.createdAt,
  };
}

export function computeCaseSummary(c: DbDiscoveryCase, userId: string) {
  const missingInfo: string[] = [];
  if (!c.deceased.fullName.trim()) missingInfo.push("Deceased person's full name");
  if (!c.deceased.dateOfDeath.trim()) missingInfo.push("Date of death");
  if (!c.deceased.panMasked) missingInfo.push("Masked PAN reference");
  if (!c.claimant.fullName.trim()) missingInfo.push("Claimant's full name");
  if (!c.claimant.relationship.trim()) missingInfo.push("Claimant's relationship");
  if (!c.claimant.capacity) missingInfo.push("Claimant legal capacity (nominee / heir / executor)");
  if (!c.claimant.identityDocRef.trim()) missingInfo.push("Claimant identity document reference");

  const hasDeathCertDoc = c.documents.some((d) => d.category === "Death certificate");
  if (!hasDeathCertDoc && c.legal.deathCertificateAvailable !== "Yes") {
    missingInfo.push("Death certificate (document or availability confirmation)");
  }

  const edgeCaseFlags: Array<{ key: string; title: string; guidance: string }> = [];
  if (c.legal.deathCertificateAvailable === "No" || c.legal.deathCertificateAvailable === "Unknown") {
    edgeCaseFlags.push({
      key: "missing_death_cert",
      title: "Death certificate missing or unknown",
      guidance:
        "Most institutions require an official death certificate before releasing balances or processing claims. Obtain certified copies from the local registrar before submitting formal claims.",
    });
  }
  if (c.legal.willAvailable === "No" || c.legal.willAvailable === "Unknown") {
    edgeCaseFlags.push({
      key: "no_will",
      title: "No will recorded",
      guidance:
        "When no will is available, succession laws determine final ownership. Gather legal heir details and check whether institutions require a legal heir or succession certificate.",
    });
  }
  if (c.legal.multipleLegalHeirs === "Yes") {
    edgeCaseFlags.push({
      key: "multiple_heirs",
      title: "Multiple legal heirs",
      guidance:
        "Coordinate consent letters, indemnity bonds, or succession documentation among all lawful heirs. A single nominee does not override other heirs' ownership rights.",
    });
  }
  if (c.legal.minorNomineePresent === "Yes") {
    edgeCaseFlags.push({
      key: "minor_nominee",
      title: "Minor nominee present",
      guidance:
        "Payouts involving minor nominees generally require an appointed legal guardian's verification and supporting guardianship documentation.",
    });
  }
  if (c.legal.noNomineeKnown === "Yes") {
    edgeCaseFlags.push({
      key: "no_nominee",
      title: "No nominee known on assets",
      guidance:
        "Assets without recorded nominees typically require a legal heir certificate, probate, or succession certificate along with KYC proofs of claimants.",
    });
  }
  if (c.legal.ongoingDispute === "Yes") {
    edgeCaseFlags.push({
      key: "dispute",
      title: "Ongoing family or legal dispute",
      guidance:
        "Document all dispute notes neutrally. Institutions generally freeze disputed payouts pending formal settlement or court order—Family Claim Helper never makes ownership rulings.",
    });
  }
  if (
    c.legal.conflictingNomineeInfo === "Yes" ||
    c.knownAssets.some((a) => a.hasConflict)
  ) {
    edgeCaseFlags.push({
      key: "conflicting_nominee",
      title: "Conflicting nominee information",
      guidance:
        "Cross-check nomination acknowledgements directly with each bank, insurer, or depository before filing a claim.",
    });
  }
  if (c.knowsAllAssets === "I don't know all the details") {
    edgeCaseFlags.push({
      key: "unknown_assets",
      title: "Incomplete asset visibility",
      guidance:
        "Upload available bank statements, passbooks, SMS/email exports, tax filings, and insurance notices. Phase 4 automated scanning will use these saved documents to flag possible assets for review.",
    });
  }

  // Completion score based on real recorded steps (7 checkpoints)
  const checks = [
    Boolean(c.deceased.fullName.trim() && c.deceased.dateOfDeath.trim()),
    Boolean(c.deceased.panMasked || c.deceased.aadhaarLast4 || c.deceased.lastKnownAddress.trim()),
    Boolean(c.claimant.fullName.trim() && c.claimant.capacity && c.claimant.identityDocRef.trim()),
    Object.values(c.legal).filter((v) => v !== "Unknown").length >= 4,
    c.documents.length > 0,
    c.knownAssets.length > 0 || c.knowsAllAssets === "I don't know all the details",
    hasDeathCertDoc,
  ];
  const completionPct = Math.round((checks.filter(Boolean).length / checks.length) * 100);

  const scanHistory = c.scanHistory ?? [];
  const financialConnections = c.financialConnections ?? [];
  const duplicateWarnings = c.duplicateWarnings ?? [];

  const processedCount = c.documents.filter((d) => d.scanStatus === "Processed").length;
  const failedCount = c.documents.filter((d) => d.scanStatus === "Failed").length;
  const awaitingCount = c.documents.filter(
    (d) => !d.scanStatus || d.scanStatus === "Pending" || d.scanStatus === "Processing"
  ).length;
  const awaitingReviewCount = c.possibleAssets.filter(
    (p) =>
      p.status === "Unverified" ||
      p.status === "Awaiting User Review" ||
      p.status === "Uncertain"
  ).length;
  const unresolvedDuplicateCount = duplicateWarnings.filter((w) => !w.resolved).length;

  let nextRecommendedAction = "Complete the deceased person's profile and date of death.";
  if (!c.deceased.fullName.trim() || !c.deceased.dateOfDeath.trim()) {
    nextRecommendedAction = "Complete the deceased person's full name and date of death.";
  } else if (!c.claimant.fullName.trim() || !c.claimant.capacity) {
    nextRecommendedAction = "Add claimant identity details and confirm your relationship/capacity.";
  } else if (!hasDeathCertDoc) {
    nextRecommendedAction = "Upload the official death certificate (or note its status under Legal & Family Details).";
  } else if (awaitingCount > 0 && c.documents.length > 0) {
    nextRecommendedAction = "Open the AI Document Scanner to extract financial clues from your uploaded documents.";
  } else if (failedCount > 0) {
    nextRecommendedAction = "Review failed document scans in the AI Document Scanner and retry with a clearer file.";
  } else if (awaitingReviewCount > 0) {
    nextRecommendedAction = "Review possible assets awaiting confirmation before initiating institutional claims.";
  } else if (c.knowsAllAssets === "I don't know all the details" && c.documents.length < 2) {
    nextRecommendedAction = "Upload bank statements, SMS/email exports, or policy notices to discover possible assets.";
  } else if (c.knownAssets.length === 0) {
    nextRecommendedAction = "Record any known bank accounts, insurance policies, investments, or loans.";
  } else {
    nextRecommendedAction = "Review missing items, conflicts, and prepare institution-specific claim packets.";
  }

  return {
    id: c.id,
    caseReferenceId: c.caseReferenceId,
    familyId: c.familyId,
    status: c.status,
    canEdit: canEditCase(c, userId),
    deceased: {
      fullName: c.deceased.fullName,
      dateOfBirth: c.deceased.dateOfBirth,
      dateOfDeath: c.deceased.dateOfDeath,
      lastKnownAddress: c.deceased.lastKnownAddress,
      panMasked: c.deceased.panMasked,
      hasPanSaved: Boolean(c.deceased.panEncrypted || c.deceased.panMasked),
      aadhaarLast4: c.deceased.aadhaarLast4,
      contactNumber: c.deceased.contactNumber,
      email: c.deceased.email,
      state: c.deceased.state,
      city: c.deceased.city,
    },
    claimant: c.claimant,
    legal: c.legal,
    knowsAllAssets: c.knowsAllAssets,
    knownAssets: c.knownAssets,
    possibleAssets: c.possibleAssets.map((p) => ({
      ...p,
      origin: p.origin || "Manual",
      confidenceScore: p.confidenceScore ?? null,
      sourcePageOrRef: p.sourcePageOrRef || "",
      nomineeName: p.nomineeName || "",
      extractedDetails: p.extractedDetails || {},
      isDuplicateFlag: Boolean(p.isDuplicateFlag),
      conflictNote: p.conflictNote || "",
    })),
    documents: c.documents.map(sanitizeDoc),
    scanHistory: scanHistory.slice(0, 100),
    financialConnections: financialConnections.slice(0, 100),
    duplicateWarnings: duplicateWarnings.slice(0, 100),
    claimPlans: (c.claimPlans ?? []).map((plan) => ({
      ...plan,
      checklist: refreshChecklistAvailability(plan.checklist, c.documents),
    })),
    claimLetters: (c.claimLetters ?? []).slice(0, 100),
    claimChat: (c.claimChat ?? []).slice(-80),
    claimReadiness: computeClaimReadiness({
      ...c,
      claimPlans: (c.claimPlans ?? []).map((plan) => ({
        ...plan,
        checklist: refreshChecklistAvailability(plan.checklist, c.documents),
      })),
    }),
    specialCaseGuidance: detectSpecialCases(c),
    officialSources: OFFICIAL_SOURCES,
    trackedClaims: c.trackedClaims ?? [],
    trackerAnalytics: computeTrackerAnalytics(c),
    scannerStats: {
      totalDocuments: c.documents.length,
      processedCount,
      awaitingCount,
      failedCount,
      discoveredAssetsCount: c.possibleAssets.length,
      awaitingReviewCount,
      duplicateWarningsCount: duplicateWarnings.length,
      unresolvedDuplicateCount,
    },
    auditLog: c.auditLog.slice(0, 60),
    notes: c.notes,
    summary: {
      documentsCount: c.documents.length,
      knownAssetsCount: c.knownAssets.length,
      possibleAssetsAwaitingCount: awaitingReviewCount,
      missingInfo,
      edgeCaseFlags,
      completionPct,
      nextRecommendedAction,
    },
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

function mapToVaultDocCategory(cat: string):
  | "PAN-related Documents"
  | "Bank Statements"
  | "Passbooks"
  | "Insurance Policies"
  | "Investment Statements"
  | "Property Documents"
  | "Will Documents"
  | "Other Supporting Records" {
  switch (cat) {
    case "PAN document":
      return "PAN-related Documents";
    case "Bank statements":
      return "Bank Statements";
    case "Passbooks":
      return "Passbooks";
    case "Insurance policies":
      return "Insurance Policies";
    case "Investment statements":
      return "Investment Statements";
    case "Will":
      return "Will Documents";
    default:
      return "Other Supporting Records";
  }
}

export function registerDiscoveryRoutes(app: Express): void {
  // List authorized discovery cases
  app.get("/api/discovery", requireAuth, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const cases = db.discoveryCases
      .filter((c) => canViewCase(c, req.user!.id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => computeCaseSummary(c, req.user!.id));
    return res.json({ cases });
  });

  // Create new discovery case (draft or active)
  app.post("/api/discovery", requireAuth, (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    const familyId =
      typeof b.familyId === "string" && b.familyId.trim() ? b.familyId.trim() : null;

    if (familyId) {
      const m = getActiveMembership(familyId, req.user!.id);
      if (!m || (!hasPermission(m, "canManageClaims") && m.role !== "Primary Account Holder")) {
        return res.status(403).json({
          error: "You do not have permission to create a discovery case for this family group.",
        });
      }
    }

    const deceasedIn = b.deceased ?? {};
    const fullName = String(deceasedIn.fullName || b.deceasedName || "").trim();
    if (!fullName) {
      return res.status(400).json({ error: "Please enter the deceased person's full name." });
    }

    const rawPan = typeof deceasedIn.pan === "string" ? deceasedIn.pan.trim().toUpperCase() : "";
    const rawAadhaar = typeof deceasedIn.aadhaarRef === "string" ? deceasedIn.aadhaarRef.trim() : "";

    const created = mutateDb((db) => {
      const now = new Date().toISOString();
      const claimantIn = b.claimant ?? {};
      const legalIn = b.legal ?? {};

      const newCase: DbDiscoveryCase = {
        id: createId("dsc"),
        caseReferenceId: generateCaseRef(),
        familyId,
        ownerUserId: req.user!.id,
        status: VALID_CASE_STATUSES.includes(b.status) ? b.status : "Draft",
        deceased: {
          fullName: fullName.slice(0, 120),
          dateOfBirth: String(deceasedIn.dateOfBirth || "").trim().slice(0, 20),
          dateOfDeath: String(deceasedIn.dateOfDeath || "").trim().slice(0, 20),
          lastKnownAddress: String(deceasedIn.lastKnownAddress || "").trim().slice(0, 400),
          panMasked: rawPan ? maskPan(rawPan) : "",
          panEncrypted: rawPan ? encryptSensitive(rawPan) : "",
          aadhaarLast4: rawAadhaar ? extractAadhaarLast4(rawAadhaar) : "",
          contactNumber: String(deceasedIn.contactNumber || "").trim().slice(0, 24),
          email: String(deceasedIn.email || "").trim().slice(0, 160),
          state: String(deceasedIn.state || "").trim().slice(0, 80),
          city: String(deceasedIn.city || "").trim().slice(0, 80),
        },
        claimant: {
          fullName: String(claimantIn.fullName || req.user!.fullName).trim().slice(0, 120),
          relationship: String(claimantIn.relationship || "").trim().slice(0, 80),
          contactNumber: String(claimantIn.contactNumber || req.user!.mobileNumber).trim().slice(0, 40),
          email: String(claimantIn.email || req.user!.email).trim().slice(0, 160),
          identityDocRef: maskReference(String(claimantIn.identityDocRef || "")),
          addressProofRef: String(claimantIn.addressProofRef || "").trim().slice(0, 120),
          capacity: VALID_CAPACITIES.includes(claimantIn.capacity) ? claimantIn.capacity : "",
        },
        legal: {
          deathCertificateAvailable: normalizeTri(legalIn.deathCertificateAvailable),
          willAvailable: normalizeTri(legalIn.willAvailable),
          legalHeirCertificateAvailable: normalizeTri(legalIn.legalHeirCertificateAvailable),
          multipleLegalHeirs: normalizeTri(legalIn.multipleLegalHeirs),
          minorNomineePresent: normalizeTri(legalIn.minorNomineePresent),
          ongoingDispute: normalizeTri(legalIn.ongoingDispute),
          successionCertificateAvailable: normalizeTri(legalIn.successionCertificateAvailable),
          noNomineeKnown: normalizeTri(legalIn.noNomineeKnown),
          conflictingNomineeInfo: normalizeTri(legalIn.conflictingNomineeInfo),
        },
        knowsAllAssets: ["Yes", "I don't know all the details", "Unknown"].includes(b.knowsAllAssets)
          ? b.knowsAllAssets
          : "Unknown",
        knownAssets: [],
        possibleAssets: [],
        documents: [],
        scanHistory: [],
        financialConnections: [],
        duplicateWarnings: [],
        claimPlans: [],
        claimLetters: [],
        claimChat: [],
        trackedClaims: [],
        auditLog: [],
        notes: String(b.notes || "").trim().slice(0, 1000),
        createdAt: now,
        updatedAt: now,
      };
      if (!claimantIn.identityDocRef) newCase.claimant.identityDocRef = "";

      pushAudit(
        db,
        newCase,
        req.user!.id,
        req.user!.fullName,
        "Created discovery case",
        `Started case ${newCase.caseReferenceId} for ${newCase.deceased.fullName} (${newCase.status}).`
      );
      db.discoveryCases.unshift(newCase);
      return computeCaseSummary(newCase, req.user!.id);
    });

    return res.status(201).json({ discoveryCase: created });
  });

  // Get single case
  app.get("/api/discovery/:caseId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const db = readDb();
    const existing = db.discoveryCases.find((c) => c.id === caseId);
    if (!existing) return res.status(404).json({ error: "Discovery case not found." });
    if (!canViewCase(existing, req.user!.id)) {
      return res.status(403).json({ error: "You are not authorized to access this discovery case." });
    }
    return res.json({ discoveryCase: computeCaseSummary(existing, req.user!.id) });
  });

  // Update case (deceased, claimant, legal, status, notes, draft save)
  app.put("/api/discovery/:caseId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const b = req.body ?? {};
    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) {
        return { status: 403 as const, error: "You are not authorized to edit this discovery case." };
      }

      if (b.status && VALID_CASE_STATUSES.includes(b.status)) {
        c.status = b.status;
      }
      if (["Yes", "I don't know all the details", "Unknown"].includes(b.knowsAllAssets)) {
        c.knowsAllAssets = b.knowsAllAssets;
      }
      if (typeof b.notes === "string") {
        c.notes = b.notes.trim().slice(0, 1000);
      }

      if (b.deceased && typeof b.deceased === "object") {
        const d = b.deceased;
        if (typeof d.fullName === "string" && d.fullName.trim()) c.deceased.fullName = d.fullName.trim().slice(0, 120);
        if (typeof d.dateOfBirth === "string") c.deceased.dateOfBirth = d.dateOfBirth.trim().slice(0, 20);
        if (typeof d.dateOfDeath === "string") c.deceased.dateOfDeath = d.dateOfDeath.trim().slice(0, 20);
        if (typeof d.lastKnownAddress === "string") c.deceased.lastKnownAddress = d.lastKnownAddress.trim().slice(0, 400);
        if (typeof d.contactNumber === "string") c.deceased.contactNumber = d.contactNumber.trim().slice(0, 24);
        if (typeof d.email === "string") c.deceased.email = d.email.trim().slice(0, 160);
        if (typeof d.state === "string") c.deceased.state = d.state.trim().slice(0, 80);
        if (typeof d.city === "string") c.deceased.city = d.city.trim().slice(0, 80);
        if (typeof d.pan === "string" && d.pan.trim()) {
          c.deceased.panMasked = maskPan(d.pan);
          c.deceased.panEncrypted = encryptSensitive(d.pan.toUpperCase());
        }
        if (typeof d.aadhaarRef === "string" && d.aadhaarRef.trim()) {
          c.deceased.aadhaarLast4 = extractAadhaarLast4(d.aadhaarRef);
        }
      }

      if (b.claimant && typeof b.claimant === "object") {
        const cl = b.claimant;
        if (typeof cl.fullName === "string") c.claimant.fullName = cl.fullName.trim().slice(0, 120);
        if (typeof cl.relationship === "string") c.claimant.relationship = cl.relationship.trim().slice(0, 80);
        if (typeof cl.contactNumber === "string") c.claimant.contactNumber = cl.contactNumber.trim().slice(0, 40);
        if (typeof cl.email === "string") c.claimant.email = cl.email.trim().slice(0, 160);
        if (typeof cl.addressProofRef === "string") c.claimant.addressProofRef = cl.addressProofRef.trim().slice(0, 120);
        if (typeof cl.identityDocRef === "string" && cl.identityDocRef.trim()) {
          c.claimant.identityDocRef = maskReference(cl.identityDocRef.trim().slice(0, 80));
        }
        if (VALID_CAPACITIES.includes(cl.capacity)) {
          c.claimant.capacity = cl.capacity;
        }
      }

      if (b.legal && typeof b.legal === "object") {
        const l = b.legal;
        c.legal.deathCertificateAvailable = normalizeTri(l.deathCertificateAvailable, c.legal.deathCertificateAvailable);
        c.legal.willAvailable = normalizeTri(l.willAvailable, c.legal.willAvailable);
        c.legal.legalHeirCertificateAvailable = normalizeTri(l.legalHeirCertificateAvailable, c.legal.legalHeirCertificateAvailable);
        c.legal.multipleLegalHeirs = normalizeTri(l.multipleLegalHeirs, c.legal.multipleLegalHeirs);
        c.legal.minorNomineePresent = normalizeTri(l.minorNomineePresent, c.legal.minorNomineePresent);
        c.legal.ongoingDispute = normalizeTri(l.ongoingDispute, c.legal.ongoingDispute);
        c.legal.successionCertificateAvailable = normalizeTri(l.successionCertificateAvailable, c.legal.successionCertificateAvailable);
        c.legal.noNomineeKnown = normalizeTri(l.noNomineeKnown, c.legal.noNomineeKnown);
        c.legal.conflictingNomineeInfo = normalizeTri(l.conflictingNomineeInfo, c.legal.conflictingNomineeInfo);
      }

      c.updatedAt = new Date().toISOString();
      pushAudit(db, c, req.user!.id, req.user!.fullName, "Saved case details", `Updated case information (status: ${c.status}).`);
      return { discoveryCase: computeCaseSummary(c, req.user!.id) };
    });

    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.json(result);
  });

  // Delete discovery case (owner or Primary Account Holder)
  app.delete("/api/discovery/:caseId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      const isOwner = c.ownerUserId === req.user!.id;
      const isPrimary = c.familyId
        ? getActiveMembership(c.familyId, req.user!.id)?.role === "Primary Account Holder"
        : false;
      if (!isOwner && !isPrimary) {
        return { status: 403 as const, error: "Only the case creator or Primary Account Holder can delete this case." };
      }
      if ((c.trackedClaims || []).some((cl) => PROTECTED_CLAIM_STATUSES.has(cl.status))) {
        return {
          status: 409 as const,
          error: "This case contains submitted or finalized claims and cannot be deleted to preserve historical audit evidence.",
        };
      }

      c.documents.forEach((doc) => {
        const p = resolveSafeUploadPath(doc.storedFileName);
        if (p && fs.existsSync(p)) {
          fs.unlinkSync(p);
        }
        if (doc.vaultDocumentId) {
          db.vaultDocuments = db.vaultDocuments.filter((v) => v.id !== doc.vaultDocumentId);
        }
      });

      db.discoveryCases = db.discoveryCases.filter((x) => x.id !== caseId);
      return { ok: true };
    });
    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.json(result);
  });

  // -------- KNOWN ASSETS --------
  app.post("/api/discovery/:caseId/known-assets", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const b = req.body ?? {};
    const institution = String(b.institution || "").trim();
    if (!institution) return res.status(400).json({ error: "Please enter the institution or asset name." });

    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) return { status: 403 as const, error: "Not authorized to edit this case." };
      const now = new Date().toISOString();
      const asset: DbDiscoveryKnownAsset = {
        id: createId("dka"),
        category: VALID_ASSET_CATEGORIES.includes(b.category) ? b.category : "Bank accounts",
        institution: institution.slice(0, 140),
        referenceMasked: b.reference ? maskReference(String(b.reference)) : "Not provided",
        holderOrNominee: String(b.holderOrNominee || "").trim().slice(0, 140),
        hasConflict: Boolean(b.hasConflict),
        notes: String(b.notes || "").trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      };
      c.knownAssets.unshift(asset);
      c.updatedAt = now;
      pushAudit(db, c, req.user!.id, req.user!.fullName, "Added known asset", `${asset.institution} (${asset.category})`);
      return { discoveryCase: computeCaseSummary(c, req.user!.id) };
    });
    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.status(201).json(result);
  });

  app.put("/api/discovery/:caseId/known-assets/:assetId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const assetId = String(req.params.assetId);
    const b = req.body ?? {};
    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) return { status: 403 as const, error: "Not authorized to edit this case." };
      const asset = c.knownAssets.find((a) => a.id === assetId);
      if (!asset) return { status: 404 as const, error: "Known asset not found." };
      if (VALID_ASSET_CATEGORIES.includes(b.category)) asset.category = b.category;
      if (typeof b.institution === "string" && b.institution.trim()) asset.institution = b.institution.trim().slice(0, 140);
      if (typeof b.reference === "string" && b.reference.trim()) asset.referenceMasked = maskReference(b.reference);
      if (typeof b.holderOrNominee === "string") asset.holderOrNominee = b.holderOrNominee.trim().slice(0, 140);
      if (typeof b.hasConflict === "boolean") asset.hasConflict = b.hasConflict;
      if (typeof b.notes === "string") asset.notes = b.notes.trim().slice(0, 400);
      asset.updatedAt = new Date().toISOString();
      c.updatedAt = asset.updatedAt;
      pushAudit(db, c, req.user!.id, req.user!.fullName, "Updated known asset", asset.institution);
      return { discoveryCase: computeCaseSummary(c, req.user!.id) };
    });
    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.json(result);
  });

  app.delete("/api/discovery/:caseId/known-assets/:assetId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const assetId = String(req.params.assetId);
    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) return { status: 403 as const, error: "Not authorized to edit this case." };
      c.knownAssets = c.knownAssets.filter((a) => a.id !== assetId);
      c.updatedAt = new Date().toISOString();
      pushAudit(db, c, req.user!.id, req.user!.fullName, "Removed known asset", `Removed asset ${assetId}`);
      return { discoveryCase: computeCaseSummary(c, req.user!.id) };
    });
    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.json(result);
  });

  // -------- POSSIBLE ASSETS (PHASE 4 PREPARATION — NO AUTO-INVENTED DATA) --------
  app.post("/api/discovery/:caseId/possible-assets", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const b = req.body ?? {};
    const institutionName = String(b.institutionName || "").trim();
    if (!institutionName) return res.status(400).json({ error: "Please enter the institution name." });

    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) return { status: 403 as const, error: "Not authorized to edit this case." };
      const sourceDoc = b.sourceDocumentId
        ? c.documents.find((d) => d.id === b.sourceDocumentId)
        : undefined;
      const now = new Date().toISOString();
      const item: DbDiscoveryPossibleAsset = {
        id: createId("dpa"),
        institutionName: institutionName.slice(0, 140),
        assetCategory: VALID_ASSET_CATEGORIES.includes(b.assetCategory) ? b.assetCategory : "Bank accounts",
        maskedReference: b.maskedReference ? maskReference(String(b.maskedReference)) : "Not provided",
        sourceDocumentId: sourceDoc?.id ?? null,
        sourceDocumentName: sourceDoc?.originalName ?? String(b.sourceDocumentName || "").trim().slice(0, 140),
        sourcePageOrRef: String(b.sourcePageOrRef || "").trim().slice(0, 80),
        discoveryDate: String(b.discoveryDate || now.slice(0, 10)).trim().slice(0, 20),
        status: VALID_POSSIBLE_STATUSES.includes(b.status) ? b.status : "Unverified",
        origin: "Manual",
        confidenceScore: null,
        nomineeName: String(b.nomineeName || "").trim().slice(0, 120),
        extractedDetails: {},
        isDuplicateFlag: false,
        conflictNote: "",
        notes: String(b.notes || "").trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      };
      c.possibleAssets.unshift(item);
      c.updatedAt = now;
      pushAudit(db, c, req.user!.id, req.user!.fullName, "Recorded possible asset lead", `${item.institutionName} (${item.status})`);
      return { discoveryCase: computeCaseSummary(c, req.user!.id) };
    });
    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.status(201).json(result);
  });

  app.put("/api/discovery/:caseId/possible-assets/:assetId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const assetId = String(req.params.assetId);
    const b = req.body ?? {};
    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) return { status: 403 as const, error: "Not authorized to edit this case." };
      const item = c.possibleAssets.find((p) => p.id === assetId);
      if (!item) return { status: 404 as const, error: "Possible asset record not found." };
      if (typeof b.institutionName === "string" && b.institutionName.trim()) item.institutionName = b.institutionName.trim().slice(0, 140);
      if (VALID_ASSET_CATEGORIES.includes(b.assetCategory)) item.assetCategory = b.assetCategory;
      if (typeof b.maskedReference === "string" && b.maskedReference.trim()) item.maskedReference = maskReference(b.maskedReference);
      if (VALID_POSSIBLE_STATUSES.includes(b.status)) item.status = b.status;
      if (typeof b.nomineeName === "string") item.nomineeName = b.nomineeName.trim().slice(0, 120);
      if (typeof b.sourcePageOrRef === "string") item.sourcePageOrRef = b.sourcePageOrRef.trim().slice(0, 80);
      if (typeof b.notes === "string") item.notes = b.notes.trim().slice(0, 400);
      if (b.extractedDetails && typeof b.extractedDetails === "object") {
        const clean: Record<string, string> = {};
        Object.entries(b.extractedDetails as Record<string, unknown>).slice(0, 16).forEach(([k, v]) => {
          if (typeof v === "string" && v.trim()) clean[k.slice(0, 50)] = v.trim().slice(0, 200);
        });
        item.extractedDetails = { ...(item.extractedDetails || {}), ...clean };
      }
      item.updatedAt = new Date().toISOString();
      c.updatedAt = item.updatedAt;
      const actionLabel =
        typeof b.reviewAction === "string" && b.reviewAction.trim()
          ? `Reviewed possible asset (${b.reviewAction.trim().slice(0, 32)})`
          : "Updated possible asset status";
      pushAudit(db, c, req.user!.id, req.user!.fullName, actionLabel, `${item.institutionName} → ${item.status}`);
      return { discoveryCase: computeCaseSummary(c, req.user!.id) };
    });
    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.json(result);
  });

  app.delete("/api/discovery/:caseId/possible-assets/:assetId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const assetId = String(req.params.assetId);
    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) return { status: 403 as const, error: "Not authorized to edit this case." };
      c.possibleAssets = c.possibleAssets.filter((p) => p.id !== assetId);
      c.updatedAt = new Date().toISOString();
      pushAudit(db, c, req.user!.id, req.user!.fullName, "Removed possible asset lead", assetId);
      return { discoveryCase: computeCaseSummary(c, req.user!.id) };
    });
    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.json(result);
  });

  // -------- DOCUMENTS (CONNECTED TO DOCUMENT VAULT BACKEND) --------
  app.post("/api/discovery/:caseId/documents", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const b = req.body ?? {};
    const mimeType = String(b.mimeType || "").trim();
    const base64 = typeof b.fileBase64 === "string" ? b.fileBase64 : "";
    const originalName = path.basename(String(b.fileName || "document").trim()).slice(0, 140);

    if (!ALLOWED_DOC_MIMES.has(mimeType)) {
      return res.status(400).json({ error: "Supported document formats: PDF, PNG, JPEG, WebP, or plain text." });
    }
    if (!base64) return res.status(400).json({ error: "Please choose a file to upload." });

    const buf = Buffer.from(base64, "base64");
    if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
      return res.status(400).json({ error: "File must be between 1 byte and 8 MB." });
    }
    const byteCheck = validateUploadBytes(buf, mimeType);
    if (!byteCheck.ok) {
      return res.status(400).json({ error: byteCheck.error });
    }

    const snap = readDb().discoveryCases.find((x) => x.id === caseId);
    if (!snap) return res.status(404).json({ error: "Discovery case not found." });
    if (!canEditCase(snap, req.user!.id)) {
      return res.status(403).json({ error: "You are not authorized to upload documents to this case." });
    }

    ensureUploadsDir();
    const ext = mimeType === "application/pdf" ? ".pdf"
      : mimeType === "image/png" ? ".png"
      : mimeType === "image/webp" ? ".webp"
      : mimeType === "image/jpeg" ? ".jpg" : ".txt";
    const storedFileName = `${createId("ddoc")}${ext}`;
    const destPath = resolveSafeUploadPath(storedFileName);
    if (!destPath) return res.status(400).json({ error: "Invalid file path." });
    fs.writeFileSync(destPath, buf, { mode: 0o600 });

    const contentHash = crypto.createHash("sha256").update(buf).digest("hex");

    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      const category = VALID_DOC_CATEGORIES.includes(b.category)
        ? b.category
        : "Other supporting documents";
      const now = new Date().toISOString();
      let vaultDocumentId: string | null = null;

      // Check for duplicate file content already uploaded to this case
      const existingSameHash = c.documents.find((d) => d.contentHash === contentHash);

      // Mirror reference into the family's existing Document Vault when attached to a family group
      if (c.familyId) {
        vaultDocumentId = createId("vdc");
        db.vaultDocuments.unshift({
          id: vaultDocumentId,
          familyId: c.familyId,
          ownerUserId: req.user!.id,
          uploadedByUserId: req.user!.id,
          uploadedByName: req.user!.fullName,
          docCategory: mapToVaultDocCategory(category),
          linkedAssetKind: "none",
          linkedAssetId: null,
          linkedAssetLabel: `Discovery Case ${c.caseReferenceId} · ${c.deceased.fullName}`,
          originalName,
          storedFileName,
          mimeType,
          sizeBytes: buf.length,
          notes: String(b.notes || `Uploaded under ${category}`).trim().slice(0, 300),
          createdAt: now,
        });
      }

      const doc: DbDiscoveryDocument = {
        id: createId("dcd"),
        vaultDocumentId,
        category,
        originalName,
        storedFileName,
        mimeType,
        sizeBytes: buf.length,
        notes: String(b.notes || "").trim().slice(0, 300),
        uploadedByUserId: req.user!.id,
        uploadedByName: req.user!.fullName,
        contentHash,
        scanStatus: "Pending",
        lastScanId: null,
        lastScanError: "",
        lastScannedAt: null,
        extractedTextPreview: "",
        createdAt: now,
      };
      c.documents.unshift(doc);

      if (existingSameHash) {
        if (!c.duplicateWarnings) c.duplicateWarnings = [];
        c.duplicateWarnings.unshift({
          id: createId("dwr"),
          kind: "duplicate_document",
          title: `Duplicate document detected: ${originalName}`,
          details: `"${originalName}" has the exact same file content (SHA-256 match) as "${existingSameHash.originalName}" uploaded earlier. Both files are kept for auditability; review before scanning.`,
          relatedIds: [existingSameHash.id, doc.id],
          resolved: false,
          resolvedAt: null,
          createdAt: now,
        });
      }

      c.updatedAt = now;
      pushAudit(
        db,
        c,
        req.user!.id,
        req.user!.fullName,
        existingSameHash ? "Uploaded duplicate document" : "Uploaded case document",
        existingSameHash
          ? `${originalName} matches content of ${existingSameHash.originalName} (${category})`
          : `${originalName} (${category})`
      );
      return {
        discoveryCase: computeCaseSummary(c, req.user!.id),
        uploadedDocumentId: doc.id,
        isDuplicateDocument: Boolean(existingSameHash),
      };
    });

    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.status(201).json(result);
  });

  app.get("/api/discovery/:caseId/documents/:docId/content", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const docId = String(req.params.docId);
    const db = readDb();
    const c = db.discoveryCases.find((x) => x.id === caseId);
    if (!c) return res.status(404).json({ error: "Discovery case not found." });
    if (!canViewCase(c, req.user!.id)) {
      return res.status(403).json({ error: "You are not authorized to view this document." });
    }
    const doc = c.documents.find((d) => d.id === docId);
    if (!doc) return res.status(404).json({ error: "Document not found." });
    const filePath = resolveSafeUploadPath(doc.storedFileName);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Document file is no longer available on disk." });
    }
    res.setHeader("Content-Type", doc.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${doc.originalName.replace(/["\\\r\n]/g, "_")}"`
    );
    return res.sendFile(filePath);
  });

  app.delete("/api/discovery/:caseId/documents/:docId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const docId = String(req.params.docId);
    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) {
        return { status: 403 as const, error: "You are not authorized to delete documents from this case." };
      }
      const doc = c.documents.find((d) => d.id === docId);
      if (doc) {
        const linkedToProtectedClaim = (c.trackedClaims || []).some(
          (cl) =>
            PROTECTED_CLAIM_STATUSES.has(cl.status) &&
            (cl.supportingDocIds.includes(doc.id) ||
              cl.docRequests.some((r) => r.uploadedDocumentId === doc.id))
        );
        if (linkedToProtectedClaim) {
          return {
            status: 409 as const,
            error: "This document is attached to a submitted or finalized claim and cannot be deleted to preserve historical evidence.",
          };
        }
        const p = resolveSafeUploadPath(doc.storedFileName);
        if (p && fs.existsSync(p)) {
          fs.unlinkSync(p);
        }
        if (doc.vaultDocumentId) {
          db.vaultDocuments = db.vaultDocuments.filter((v) => v.id !== doc.vaultDocumentId);
        }
        c.documents = c.documents.filter((d) => d.id !== docId);
        c.updatedAt = new Date().toISOString();
        pushAudit(db, c, req.user!.id, req.user!.fullName, "Deleted case document", doc.originalName);
      }
      return { discoveryCase: computeCaseSummary(c, req.user!.id) };
    });
    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.json(result);
  });
}

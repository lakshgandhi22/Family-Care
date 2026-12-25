import { GoogleGenAI } from "@google/genai";
import type { Express, Response } from "express";
import { type AuthedRequest, createId, requireAuth } from "./auth.ts";
import {
  ALL_SUBTYPES,
  OFFICIAL_SOURCES,
  buildAssetChecklist,
  buildClaimRoadmap,
  detectSpecialCases,
  normalizeClaimSubType,
} from "./claimRules.ts";
import {
  type ClaimAssetSubType,
  type ClaimLetterType,
  type DbClaimChatMessage,
  type DbClaimLetter,
  type DbClaimPlan,
  type DbDiscoveryCase,
  mutateDb,
  readDb,
} from "./db.ts";
import {
  canEditCase,
  canViewCase,
  computeCaseSummary,
  pushAudit,
} from "./discoveryRoutes.ts";
import { maskSensitiveInText } from "./scannerRoutes.ts";

const ASSISTANT_MODEL = "gemini-helium";

const VALID_LETTER_TYPES: ClaimLetterType[] = [
  "Bank account claim",
  "Fixed deposit claim",
  "Life insurance claim",
  "Mutual fund transmission request",
  "Demat/share transmission request",
  "EPF claim assistance",
  "Missing document clarification",
  "Claim status follow-up",
  "Additional document submission",
];

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY_MISSING");
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function mapAiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw === "GEMINI_API_KEY_MISSING" || raw.includes("not configured")) {
    return {
      status: 503,
      message:
        "Smart Claim Assistant AI is unavailable because the server Gemini API key is not configured. Please verify it in Settings > Secrets and try again.",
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
        "Unable to authorize the AI guidance service. Please verify the API key in Settings > Secrets.",
    };
  }
  if (raw.includes("429") || raw.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message: "The AI guidance service reached its rate limit. Please wait a moment and retry.",
    };
  }
  return {
    status: 502,
    message: "Could not complete the AI request right now. Please try again.",
  };
}

function buildMaskedCaseContext(c: DbDiscoveryCase, plan?: DbClaimPlan | null): string {
  const verifiedAssets = c.possibleAssets.filter((p) => p.status === "Verified");
  const allAssets = c.possibleAssets.map((p) => ({
    id: p.id,
    institution: p.institutionName,
    category: p.assetCategory,
    maskedRef: p.maskedReference,
    nominee: p.nomineeName || "Not recorded",
    reviewStatus: p.status,
    sourceDoc: p.sourceDocumentName || "Manual",
    conflict: p.conflictNote || "None",
  }));
  const docs = c.documents.map((d) => `${d.originalName} (${d.category}, scan:${d.scanStatus || "Pending"})`);
  const plansSummary = (c.claimPlans || []).map((pl) => {
    const missing = pl.checklist.filter((x) => !x.available).map((x) => x.documentName);
    const doneSteps = pl.roadmap.filter((t) => t.completed).length;
    return {
      institution: pl.institutionName,
      subType: pl.subType,
      hasNominee: pl.hasNominee,
      completedSteps: `${doneSteps}/${pl.roadmap.length}`,
      missingDocuments: missing,
      additionalDocsRequested: pl.additionalDocsRequested,
      additionalDocsNote: pl.additionalDocsNote || "",
      acknowledgementRefs: pl.roadmap
        .filter((t) => t.acknowledgementRef)
        .map((t) => `Step ${t.stepNumber}: ${t.acknowledgementRef}`),
    };
  });

  return maskSensitiveInText(
    JSON.stringify(
      {
        caseRef: c.caseReferenceId,
        deceased: {
          fullName: c.deceased.fullName || "Not provided",
          dateOfDeath: c.deceased.dateOfDeath || "Not provided",
          panMasked: c.deceased.panMasked || "Not provided",
          cityState: [c.deceased.city, c.deceased.state].filter(Boolean).join(", ") || "Not provided",
        },
        claimant: {
          fullName: c.claimant.fullName || "Not provided",
          relationship: c.claimant.relationship || "Not provided",
          capacity: c.claimant.capacity || "Not specified",
          contact: c.claimant.contactNumber || c.claimant.email || "Not provided",
        },
        legalFlags: c.legal,
        uploadedDocuments: docs,
        userReviewedConfirmedCount: verifiedAssets.length,
        possibleAssets: allAssets,
        focusedPlan: plan
          ? {
              institutionName: plan.institutionName,
              subType: plan.subType,
              maskedReference: plan.maskedReference,
              nomineeName: plan.nomineeName || "Not recorded",
              hasNominee: plan.hasNominee,
              additionalDocsRequested: plan.additionalDocsRequested,
              additionalDocsNote: plan.additionalDocsNote,
            }
          : null,
        claimPlansSummary: plansSummary,
        officialSources: OFFICIAL_SOURCES.map((s) => `${s.authority}: ${s.url} (checked ${s.lastCheckedDate})`),
      },
      null,
      2
    )
  ).slice(0, 12000);
}

export function registerClaimAssistantRoutes(app: Express): void {
  // Generate or refresh a personalized claim plan (checklist + special-case keys + 9-step roadmap)
  app.post(
    "/api/discovery/:caseId/claim-plans",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const b = req.body ?? {};
      const possibleAssetId = String(b.possibleAssetId || "").trim();
      if (!possibleAssetId) {
        return res.status(400).json({ error: "Please select a possible asset to generate a claim plan." });
      }

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to generate claim plans for this case." };
        }
        const asset = c.possibleAssets.find((p) => p.id === possibleAssetId);
        if (!asset) {
          return { status: 404 as const, error: "Selected asset not found in this case." };
        }

        if (!c.claimPlans) c.claimPlans = [];
        const existing = c.claimPlans.find((pl) => pl.possibleAssetId === possibleAssetId);

        const subType: ClaimAssetSubType = ALL_SUBTYPES.includes(b.subType)
          ? b.subType
          : existing?.subType ||
            normalizeClaimSubType(asset.assetCategory, asset.institutionName, asset.notes);

        const hasNominee =
          typeof b.hasNominee === "boolean"
            ? b.hasNominee
            : c.legal.noNomineeKnown === "Yes"
              ? false
              : Boolean(asset.nomineeName && asset.nomineeName.trim());

        const additionalDocsRequested =
          typeof b.additionalDocsRequested === "boolean"
            ? b.additionalDocsRequested
            : existing?.additionalDocsRequested ?? false;
        const additionalDocsNote =
          typeof b.additionalDocsNote === "string"
            ? maskSensitiveInText(b.additionalDocsNote.trim()).slice(0, 400)
            : existing?.additionalDocsNote ?? "";

        const checklist = buildAssetChecklist(
          subType,
          c,
          { institutionName: asset.institutionName, hasNominee },
          additionalDocsRequested
        );
        const specialCaseKeys = detectSpecialCases(c, {
          nomineeName: asset.nomineeName,
          hasNominee,
          maskedReference: asset.maskedReference,
          additionalDocsRequested,
        }).map((s) => s.key);

        const now = new Date().toISOString();
        let plan: DbClaimPlan;
        if (existing) {
          existing.subType = subType;
          existing.institutionName = asset.institutionName;
          existing.assetCategory = asset.assetCategory;
          existing.maskedReference = asset.maskedReference;
          existing.nomineeName = asset.nomineeName || "";
          existing.hasNominee = hasNominee;
          existing.claimantCapacity = c.claimant.capacity;
          existing.additionalDocsRequested = additionalDocsRequested;
          existing.additionalDocsNote = additionalDocsNote;
          existing.specialCaseKeys = specialCaseKeys;
          existing.checklist = checklist;
          existing.updatedAt = now;
          plan = existing;
          pushAudit(
            db,
            c,
            req.user!.id,
            req.user!.fullName,
            "Refreshed claim checklist & roadmap",
            `${plan.institutionName} (${plan.subType})`
          );
        } else {
          plan = {
            id: createId("cpl"),
            possibleAssetId: asset.id,
            institutionName: asset.institutionName,
            assetCategory: asset.assetCategory,
            subType,
            maskedReference: asset.maskedReference,
            nomineeName: asset.nomineeName || "",
            hasNominee,
            claimantCapacity: c.claimant.capacity,
            additionalDocsRequested,
            additionalDocsNote,
            outcomeNote: "",
            specialCaseKeys,
            checklist,
            roadmap: buildClaimRoadmap(asset.institutionName, subType),
            createdByUserId: req.user!.id,
            createdByName: req.user!.fullName,
            createdAt: now,
            updatedAt: now,
          };
          c.claimPlans.unshift(plan);
          pushAudit(
            db,
            c,
            req.user!.id,
            req.user!.fullName,
            "Generated claim checklist & roadmap",
            `${plan.institutionName} (${plan.subType}, nominee=${hasNominee ? "yes" : "no"})`
          );
        }

        c.updatedAt = now;
        return { planId: plan.id, discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.status(201).json(result);
    }
  );

  // Update claim plan metadata (outcome note, additional docs requested, subType/nominee toggle)
  app.patch(
    "/api/discovery/:caseId/claim-plans/:planId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const planId = String(req.params.planId);
      const b = req.body ?? {};

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to update this claim plan." };
        }
        const plan = (c.claimPlans || []).find((p) => p.id === planId);
        if (!plan) return { status: 404 as const, error: "Claim plan not found." };

        let rebuild = false;
        if (ALL_SUBTYPES.includes(b.subType) && b.subType !== plan.subType) {
          plan.subType = b.subType;
          rebuild = true;
        }
        if (typeof b.hasNominee === "boolean" && b.hasNominee !== plan.hasNominee) {
          plan.hasNominee = b.hasNominee;
          rebuild = true;
        }
        if (
          typeof b.additionalDocsRequested === "boolean" &&
          b.additionalDocsRequested !== plan.additionalDocsRequested
        ) {
          plan.additionalDocsRequested = b.additionalDocsRequested;
          rebuild = true;
        }
        if (typeof b.additionalDocsNote === "string") {
          plan.additionalDocsNote = maskSensitiveInText(b.additionalDocsNote.trim()).slice(0, 400);
        }
        if (typeof b.outcomeNote === "string") {
          plan.outcomeNote = maskSensitiveInText(b.outcomeNote.trim()).slice(0, 500);
        }
        if (rebuild) {
          plan.checklist = buildAssetChecklist(
            plan.subType,
            c,
            { institutionName: plan.institutionName, hasNominee: plan.hasNominee },
            plan.additionalDocsRequested
          );
          plan.specialCaseKeys = detectSpecialCases(c, {
            nomineeName: plan.nomineeName,
            hasNominee: plan.hasNominee,
            maskedReference: plan.maskedReference,
            additionalDocsRequested: plan.additionalDocsRequested,
          }).map((s) => s.key);
        }
        plan.updatedAt = new Date().toISOString();
        c.updatedAt = plan.updatedAt;
        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          "Updated claim plan",
          `${plan.institutionName} (${plan.subType})`
        );
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Update individual roadmap task (complete, notes, attached doc, acknowledgement ref)
  app.patch(
    "/api/discovery/:caseId/claim-plans/:planId/tasks/:taskId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const planId = String(req.params.planId);
      const taskId = String(req.params.taskId);
      const b = req.body ?? {};

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to update roadmap tasks." };
        }
        const plan = (c.claimPlans || []).find((p) => p.id === planId);
        if (!plan) return { status: 404 as const, error: "Claim plan not found." };
        const task = plan.roadmap.find((t) => t.id === taskId);
        if (!task) return { status: 404 as const, error: "Roadmap task not found." };

        const now = new Date().toISOString();
        const prevCompleted = task.completed;
        if (typeof b.completed === "boolean") {
          task.completed = b.completed;
          task.completedAt = b.completed ? now : null;
          task.completedByName = b.completed ? req.user!.fullName : "";
        }
        if (typeof b.notes === "string") {
          task.notes = maskSensitiveInText(b.notes.trim()).slice(0, 600);
        }
        if (typeof b.acknowledgementRef === "string") {
          task.acknowledgementRef = maskSensitiveInText(b.acknowledgementRef.trim()).slice(0, 120);
        }
        if ("attachedDocumentId" in b) {
          const docId = typeof b.attachedDocumentId === "string" ? b.attachedDocumentId.trim() : "";
          if (!docId) {
            task.attachedDocumentId = null;
            task.attachedDocumentName = "";
          } else {
            const doc = c.documents.find((d) => d.id === docId);
            if (!doc) return { status: 404 as const, error: "Attached document not found in this case." };
            task.attachedDocumentId = doc.id;
            task.attachedDocumentName = doc.originalName;
          }
        }
        plan.updatedAt = now;
        c.updatedAt = now;

        const actionLabel =
          task.completed !== prevCompleted
            ? task.completed
              ? `Completed roadmap step ${task.stepNumber}`
              : `Reopened roadmap step ${task.stepNumber}`
            : `Updated roadmap step ${task.stepNumber}`;
        pushAudit(db, c, req.user!.id, req.user!.fullName, actionLabel, `${plan.institutionName}: ${task.title}`);
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Generate editable DRAFT claim letter with Gemini (no fake fallbacks!)
  app.post(
    "/api/discovery/:caseId/claim-letters/generate",
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const b = req.body ?? {};
      const letterType = String(b.letterType || "").trim() as ClaimLetterType;
      if (!VALID_LETTER_TYPES.includes(letterType)) {
        return res.status(400).json({ error: "Please choose a valid claim letter type." });
      }
      const planId = typeof b.claimPlanId === "string" ? b.claimPlanId.trim() : "";
      const extraContext = maskSensitiveInText(String(b.extraContext || "").trim()).slice(0, 600);

      const dbSnap = readDb();
      const caseSnap = dbSnap.discoveryCases.find((x) => x.id === caseId);
      if (!caseSnap) return res.status(404).json({ error: "Discovery case not found." });
      if (!canEditCase(caseSnap, req.user!.id)) {
        return res.status(403).json({ error: "You are not authorized to generate claim letters for this case." });
      }

      const planSnap = planId ? (caseSnap.claimPlans || []).find((p) => p.id === planId) : null;
      const institutionName =
        planSnap?.institutionName ||
        maskSensitiveInText(String(b.institutionName || "").trim()).slice(0, 140) ||
        "[Institution Name]";

      const maskedContext = buildMaskedCaseContext(caseSnap, planSnap);

      let letterBody = "";
      try {
        const ai = getGeminiClient();
        const interaction = await ai.interactions.create({
          model: ASSISTANT_MODEL,
          input:
            `Generate a formal, polite, ready-to-edit DRAFT letter for: "${letterType}".\n` +
            `Target institution: ${institutionName}\n` +
            (extraContext ? `User-supplied note/context: ${extraContext}\n` : "") +
            `\nVerified masked case context (use placeholders like [Branch Address] / [Date] / [Acknowledgement Ref] for any missing facts — NEVER invent data!):\n${maskedContext}`,
          system_instruction:
            "You are a careful claim drafting assistant for Family Claim Helper. " +
            "Draft a clear, respectful, formal letter in plain text (no markdown code fences). " +
            "RULES:\n" +
            "1. Start with the exact header line: DRAFT — NOT AN OFFICIAL INSTITUTION FORM. REVIEW AND EDIT BEFORE SUBMITTING.\n" +
            "2. Use ONLY verified masked facts from the supplied context. For any unknown value (branch address, submission date, claim ref, full account number), write a bracketed placeholder like [Insert Full Account/Policy Number] so the user fills it offline before submission.\n" +
            "3. NEVER invent balances, policy numbers, legal rulings, claim approval timelines, or fake official URLs.\n" +
            "4. NEVER claim Family Claim Helper is affiliated with or submitting directly to the institution.\n" +
            "5. Remember that a nominee is not automatically the sole legal owner; frame wording respectfully and accurately based on the claimant's recorded capacity.\n" +
            "6. Include a clear Enclosures checklist listing uploaded documents vs. placeholders for pending ones.\n" +
            "7. Never include or ask for passwords, OTPs, UPI PINs, ATM PINs, or CVVs.",
          store: false,
        });
        letterBody = maskSensitiveInText(interaction.output_text?.trim() || "");
        if (!letterBody) {
          return res.status(502).json({
            error: "The AI drafting service returned an empty letter. Please try again.",
          });
        }
      } catch (err) {
        const mapped = mapAiError(err);
        return res.status(mapped.status).json({ error: mapped.message });
      }

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return null;
        if (!c.claimLetters) c.claimLetters = [];
        const now = new Date().toISOString();
        const letter: DbClaimLetter = {
          id: createId("clt"),
          claimPlanId: planSnap?.id ?? null,
          possibleAssetId: planSnap?.possibleAssetId ?? null,
          letterType,
          title: `${letterType} — ${institutionName}`,
          institutionName,
          body: letterBody.slice(0, 12000),
          isDraft: true,
          modelUsed: ASSISTANT_MODEL,
          createdByUserId: req.user!.id,
          createdByName: req.user!.fullName,
          createdAt: now,
          updatedAt: now,
        };
        c.claimLetters.unshift(letter);
        c.updatedAt = now;
        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          "Generated draft claim letter",
          `${letterType} for ${institutionName}`
        );
        return { letter, discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if (!result) return res.status(404).json({ error: "Discovery case was removed." });
      return res.status(201).json(result);
    }
  );

  // Save edits to a draft letter
  app.put(
    "/api/discovery/:caseId/claim-letters/:letterId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const letterId = String(req.params.letterId);
      const b = req.body ?? {};
      const body = typeof b.body === "string" ? b.body.trim() : "";
      if (!body) return res.status(400).json({ error: "Letter body cannot be empty." });

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to edit this draft letter." };
        }
        const letter = (c.claimLetters || []).find((l) => l.id === letterId);
        if (!letter) return { status: 404 as const, error: "Draft letter not found." };
        if (typeof b.title === "string" && b.title.trim()) {
          letter.title = maskSensitiveInText(b.title.trim()).slice(0, 160);
        }
        letter.body = maskSensitiveInText(body).slice(0, 12000);
        letter.updatedAt = new Date().toISOString();
        c.updatedAt = letter.updatedAt;
        pushAudit(db, c, req.user!.id, req.user!.fullName, "Edited draft claim letter", letter.title);
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Delete draft letter
  app.delete(
    "/api/discovery/:caseId/claim-letters/:letterId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const letterId = String(req.params.letterId);
      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to delete this draft letter." };
        }
        c.claimLetters = (c.claimLetters || []).filter((l) => l.id !== letterId);
        c.updatedAt = new Date().toISOString();
        pushAudit(db, c, req.user!.id, req.user!.fullName, "Deleted draft claim letter", letterId);
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });
      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Contextual AI Guidance Chat inside each discovery case
  app.post(
    "/api/discovery/:caseId/claim-chat",
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const question = maskSensitiveInText(String(req.body?.question || "").trim()).slice(0, 1500);
      if (!question) {
        return res.status(400).json({ error: "Please enter a question for the claim assistant." });
      }

      const dbSnap = readDb();
      const caseSnap = dbSnap.discoveryCases.find((x) => x.id === caseId);
      if (!caseSnap) return res.status(404).json({ error: "Discovery case not found." });
      if (!canViewCase(caseSnap, req.user!.id)) {
        return res.status(403).json({ error: "You are not authorized to access this case." });
      }

      const maskedContext = buildMaskedCaseContext(caseSnap, null);
      const recentHistory = (caseSnap.claimChat || [])
        .slice(-6)
        .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content.slice(0, 500)}`)
        .join("\n");

      let reply = "";
      try {
        const ai = getGeminiClient();
        const interaction = await ai.interactions.create({
          model: ASSISTANT_MODEL,
          input:
            `Case context (masked):\n${maskedContext}\n\n` +
            (recentHistory ? `Recent conversation:\n${recentHistory}\n\n` : "") +
            `User question: ${question}`,
          system_instruction:
            "You are the Smart Claim Assistant for Family Claim Helper, guiding a bereaved family neutrally and practically. " +
            "RULES:\n" +
            "1. Clearly separate (a) 'From Your Case Records' (verified facts present in the supplied JSON context) and (b) 'General Guidance / Please Confirm With Institution' (general regulatory info or assumptions).\n" +
            "2. Reference only the verified official URLs provided in officialSources[] when citing regulators (RBI, IRDAI, Bima Bharosa, LIC, AMFI, SEBI, EPFO, PFRDA, NPS Trust). NEVER invent URLs.\n" +
            "3. Never present institution-dependent rules as universal mandates. Say 'Please confirm with the institution' when specific policies vary.\n" +
            "4. Never decide legal ownership, never guarantee claim settlements, and clearly state that nominee status does not automatically establish sole beneficial ownership.\n" +
            "5. Remember Family Claim Helper never submits claims or transfers money directly.\n" +
            "6. Never ask for or expose passwords, OTPs, UPI PINs, ATM PINs, CVVs, or full account/PAN/Aadhaar numbers.\n" +
            "7. Keep answers calm, concise, well-structured, and empathetic.",
          store: false,
        });
        reply = maskSensitiveInText(interaction.output_text?.trim() || "");
        if (!reply) {
          return res.status(502).json({ error: "No response generated. Please try asking again." });
        }
      } catch (err) {
        const mapped = mapAiError(err);
        return res.status(mapped.status).json({ error: mapped.message });
      }

      const outcome = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return null;
        if (!c.claimChat) c.claimChat = [];
        const now = new Date().toISOString();
        const userMsg: DbClaimChatMessage = {
          id: createId("ccm"),
          role: "user",
          content: question,
          authorName: req.user!.fullName,
          modelUsed: "",
          createdAt: now,
        };
        const aiMsg: DbClaimChatMessage = {
          id: createId("ccm"),
          role: "assistant",
          content: reply.slice(0, 6000),
          authorName: "Smart Claim Assistant",
          modelUsed: ASSISTANT_MODEL,
          createdAt: now,
        };
        c.claimChat.push(userMsg, aiMsg);
        if (c.claimChat.length > 80) c.claimChat = c.claimChat.slice(-80);
        c.updatedAt = now;
        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          "Asked Smart Claim Assistant",
          question.slice(0, 120)
        );
        return { reply: aiMsg.content, discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if (!outcome) return res.status(404).json({ error: "Discovery case was removed." });
      return res.json(outcome);
    }
  );
}

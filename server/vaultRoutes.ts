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
  type DatabaseSchema,
  type DbBankAccount,
  type DbInsurancePolicy,
  type DbInvestment,
  type DbNominee,
  type DbNomineeMapping,
  type DbPropertyLiability,
  type DbVaultDocument,
  type DbVaultInstructions,
  type DbVaultProfile,
  mutateDb,
  readDb,
} from "./db.ts";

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
  if (!digits) return "";
  return digits.slice(-4);
}

function recordVaultAudit(
  db: DatabaseSchema,
  familyId: string,
  userId: string,
  userName: string,
  action: string,
  details: string
): void {
  db.auditLogs.unshift({
    id: createId("aud"),
    familyId,
    actorUserId: userId,
    actorName: userName,
    category: "asset",
    action,
    details: details.slice(0, 400),
    timestamp: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

function resolveSafeUploadPath(storedFileName: string): string | null {
  const safeBase = path.basename(storedFileName);
  if (!/^[a-zA-Z0-9_\-.]+$/.test(safeBase)) return null;
  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

function sanitizeDoc(doc: DbVaultDocument) {
  return {
    id: doc.id,
    familyId: doc.familyId,
    docCategory: doc.docCategory,
    linkedAssetKind: doc.linkedAssetKind,
    linkedAssetId: doc.linkedAssetId,
    linkedAssetLabel: doc.linkedAssetLabel,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    expiryDate: doc.expiryDate || "",
    notes: doc.notes,
    uploadedByName: doc.uploadedByName,
    createdAt: doc.createdAt,
  };
}

function appendNomineeHistory(
  db: DatabaseSchema,
  familyId: string,
  assetKind: "bank" | "insurance" | "investment" | "property",
  assetId: string,
  assetLabel: string,
  action: "added" | "updated" | "verification_changed" | "evidence_linked" | "mapping_added" | "mapping_updated" | "mapping_removed" | "conflict_flagged",
  previousSnapshot: Record<string, string | number | boolean | null>,
  newSnapshot: Record<string, string | number | boolean | null>,
  userId: string,
  userName: string,
  reason = ""
): void {
  if (!db.nomineeHistoryLog) db.nomineeHistoryLog = [];
  db.nomineeHistoryLog.unshift({
    id: createId("nhi"),
    familyId,
    assetKind,
    assetId,
    assetLabel: assetLabel.slice(0, 160),
    action,
    previousSnapshot,
    newSnapshot,
    changedByUserId: userId,
    changedByName: userName,
    reason: reason.slice(0, 300),
    timestamp: new Date().toISOString(),
  });
  if (db.nomineeHistoryLog.length > 1000) {
    db.nomineeHistoryLog = db.nomineeHistoryLog.slice(0, 1000);
  }
}

function buildVaultBundle(db: DatabaseSchema, familyId: string, userId: string) {
  const profile = db.vaultProfiles.find((p) => p.familyId === familyId) ?? null;
  const banks = db.bankAccounts.filter((b) => b.familyId === familyId);
  const policies = db.insurancePolicies.filter((i) => i.familyId === familyId);
  const investments = db.investments.filter((i) => i.familyId === familyId);
  const properties = db.propertyLiabilities.filter((p) => p.familyId === familyId);
  const nominees = db.nominees.filter((n) => n.familyId === familyId);
  const mappings = db.nomineeMappings.filter((m) => m.familyId === familyId);
  const documents = db.vaultDocuments.filter((d) => d.familyId === familyId).map(sanitizeDoc);
  const instructions = db.vaultInstructions.find((i) => i.familyId === familyId) ?? null;

  const user = db.users.find((u) => u.id === userId);
  const defaultProfile: DbVaultProfile = profile ?? {
    familyId,
    ownerUserId: userId,
    fullLegalName: user?.fullName ?? "",
    dateOfBirth: "",
    panMasked: "",
    panEncrypted: "",
    aadhaarLast4: "",
    address: "",
    email: user?.email ?? "",
    phone: user?.mobileNumber ?? "",
    maritalStatus: "",
    emergencyContact: "",
    familyRelationshipsNote: "",
    updatedAt: new Date().toISOString(),
  };

  // Build completeness & blind spots strictly from real records
  const totalTrackableAssets =
    banks.length + policies.length + investments.length + properties.length;

  const allAssetRefs: Array<{
    kind: "bank" | "insurance" | "investment" | "property";
    id: string;
    label: string;
    hasInlineNominee: boolean;
    verified: boolean;
    hasDoc: boolean;
  }> = [
    ...banks.map((b) => ({
      kind: "bank" as const,
      id: b.id,
      label: `${b.bankName} (${b.accountType})`,
      hasInlineNominee: b.nomineeName.trim().length > 0,
      verified: b.institutionVerified,
      hasDoc: documents.some((d) => d.linkedAssetKind === "bank" && d.linkedAssetId === b.id),
    })),
    ...policies.map((p) => ({
      kind: "insurance" as const,
      id: p.id,
      label: `${p.company} (${p.policyType})`,
      hasInlineNominee: p.nomineeName.trim().length > 0,
      verified: p.institutionVerified,
      hasDoc: documents.some((d) => d.linkedAssetKind === "insurance" && d.linkedAssetId === p.id),
    })),
    ...investments.map((inv) => ({
      kind: "investment" as const,
      id: inv.id,
      label: `${inv.institution} (${inv.investmentType})`,
      hasInlineNominee: inv.nomineeName.trim().length > 0,
      verified: inv.institutionVerified,
      hasDoc: documents.some((d) => d.linkedAssetKind === "investment" && d.linkedAssetId === inv.id),
    })),
    ...properties.map((pr) => ({
      kind: "property" as const,
      id: pr.id,
      label: `${pr.title} (${pr.category})`,
      hasInlineNominee: pr.nomineeName.trim().length > 0,
      verified: pr.institutionVerified,
      hasDoc: documents.some((d) => d.linkedAssetKind === "property" && d.linkedAssetId === pr.id),
    })),
  ];

  const assetsWithNominee = allAssetRefs.filter(
    (a) =>
      a.hasInlineNominee ||
      mappings.some((m) => m.assetKind === a.kind && m.assetId === a.id)
  ).length;

  const missingNominees = allAssetRefs
    .filter(
      (a) =>
        !a.hasInlineNominee &&
        !mappings.some((m) => m.assetKind === a.kind && m.assetId === a.id)
    )
    .map((a) => ({ kind: a.kind, id: a.id, label: a.label }));

  const missingDocumentWarnings = allAssetRefs
    .filter((a) => !a.hasDoc)
    .map((a) => ({ kind: a.kind, id: a.id, label: a.label }));

  const unverifiedAssets = allAssetRefs
    .filter((a) => !a.verified)
    .map((a) => ({ kind: a.kind, id: a.id, label: a.label }));

  const blindSpots: Array<{ category: string; message: string }> = [];
  if (banks.length === 0) {
    blindSpots.push({
      category: "Bank Accounts",
      message: "No bank accounts recorded yet. Add savings, joint, or current accounts.",
    });
  }
  if (!policies.some((p) => p.policyType === "Life Insurance" || p.policyType === "Term Insurance")) {
    blindSpots.push({
      category: "Life / Term Insurance",
      message: "No life or term insurance policies recorded.",
    });
  }
  if (!policies.some((p) => p.policyType === "Health Insurance")) {
    blindSpots.push({
      category: "Health Insurance",
      message: "No health insurance policy recorded.",
    });
  }
  if (
    !investments.some(
      (i) =>
        i.investmentType === "Fixed Deposits" ||
        i.investmentType === "PPF" ||
        i.investmentType === "EPF" ||
        i.investmentType === "NPS" ||
        i.investmentType === "Pension Accounts"
    )
  ) {
    blindSpots.push({
      category: "Retirement & Fixed Savings",
      message: "No Fixed Deposits, PPF, EPF, NPS, or Pension accounts recorded yet.",
    });
  }
  if (!investments.some((i) => i.investmentType === "Mutual Funds" || i.investmentType === "Shares" || i.investmentType === "Demat Accounts")) {
    blindSpots.push({
      category: "Market Investments",
      message: "No mutual funds, shares, or Demat accounts recorded yet.",
    });
  }
  if (properties.length === 0) {
    blindSpots.push({
      category: "Property & Liabilities",
      message: "No property ownership, valuables, or loan obligations recorded yet.",
    });
  }
  if (!instructions?.hasWill || instructions.hasWill === "No") {
    blindSpots.push({
      category: "Will & Executor Instructions",
      message: "No will or executor details have been documented in Important Instructions.",
    });
  }
  if (!instructions?.contactFirstName?.trim()) {
    blindSpots.push({
      category: "First Emergency Contact",
      message: "Specify who should be contacted first inside Important Instructions.",
    });
  }

  return {
    profile: {
      familyId: defaultProfile.familyId,
      fullLegalName: defaultProfile.fullLegalName,
      dateOfBirth: defaultProfile.dateOfBirth,
      panMasked: defaultProfile.panMasked,
      hasPanSaved: Boolean(defaultProfile.panEncrypted || defaultProfile.panMasked),
      aadhaarLast4: defaultProfile.aadhaarLast4,
      address: defaultProfile.address,
      email: defaultProfile.email,
      phone: defaultProfile.phone,
      maritalStatus: defaultProfile.maritalStatus,
      emergencyContact: defaultProfile.emergencyContact,
      familyRelationshipsNote: defaultProfile.familyRelationshipsNote,
      updatedAt: defaultProfile.updatedAt,
    },
    banks,
    policies: policies.map((p) => ({
      ...p,
      policyNumberMasked: maskReference(p.policyNumber),
    })),
    investments: investments.map((i) => ({
      ...i,
      accountReferenceMasked: maskReference(i.accountReference),
    })),
    properties: properties.map((p) => ({
      ...p,
      referenceMasked: maskReference(p.reference),
    })),
    nominees,
    nomineeMappings: mappings,
    documents,
    instructions: instructions ?? {
      familyId,
      ownerUserId: userId,
      contactFirstName: "",
      contactFirstRelation: "",
      contactFirstPhone: "",
      contactFirstEmail: "",
      originalDocumentsLocation: "",
      claimCoordinatorName: "",
      claimCoordinatorContact: "",
      hasWill: "No" as const,
      willLocation: "",
      executorName: "",
      executorContact: "",
      minorGuardianName: "",
      minorGuardianContact: "",
      additionalNotes: "",
      updatedAt: "",
    },
    completeness: {
      bankAccountsCount: banks.length,
      insurancePoliciesCount: policies.length,
      investmentAccountsCount: investments.length,
      propertyLiabilitiesCount: properties.length,
      totalTrackableAssets,
      assetsWithNominee,
      nomineeCompletionPct:
        totalTrackableAssets > 0
          ? Math.round((assetsWithNominee / totalTrackableAssets) * 100)
          : 0,
      documentsCount: documents.length,
      missingNominees,
      missingDocumentWarnings,
      unverifiedAssets,
      blindSpots,
    },
  };
}

function unlinkDeletedAssetDocs(
  db: DatabaseSchema,
  familyId: string,
  kind: "bank" | "insurance" | "investment" | "property",
  assetId: string
): void {
  db.vaultDocuments.forEach((doc) => {
    if (doc.familyId === familyId && doc.linkedAssetKind === kind && doc.linkedAssetId === assetId) {
      const prevLabel = doc.linkedAssetLabel;
      doc.linkedAssetKind = "none";
      doc.linkedAssetId = null;
      doc.linkedAssetLabel = prevLabel ? `${prevLabel} (Asset removed)` : "Previously linked asset removed";
    }
  });
}

function checkView(req: AuthedRequest, res: Response, familyId: string): boolean {
  const actor = getActiveMembership(familyId, req.user!.id);
  if (!actor || (!hasPermission(actor, "canViewAssets") && actor.role !== "Primary Account Holder")) {
    res.status(403).json({ error: "You do not have permission to view this financial vault." });
    return false;
  }
  return true;
}

function checkEdit(req: AuthedRequest, res: Response, familyId: string): boolean {
  const actor = getActiveMembership(familyId, req.user!.id);
  if (!actor || !hasPermission(actor, "canEditAssets")) {
    res.status(403).json({ error: "You do not have permission to modify this financial vault." });
    return false;
  }
  return true;
}

export function registerVaultRoutes(app: Express): void {
  // Fetch full Phase 2 Financial Vault bundle
  app.get("/api/vault/:familyId", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkView(req, res, familyId)) return;
    const db = readDb();
    return res.json(buildVaultBundle(db, familyId, req.user!.id));
  });

  // Personal Profile save
  app.put("/api/vault/:familyId/profile", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const bundle = mutateDb((db) => {
      const existing = db.vaultProfiles.find((p) => p.familyId === familyId);
      const panInput = typeof b.pan === "string" ? b.pan.trim().toUpperCase() : "";
      const nextPanEncrypted = panInput
        ? encryptSensitive(panInput)
        : existing?.panEncrypted ?? "";
      const nextPanMasked = panInput
        ? maskPan(panInput)
        : existing?.panMasked ?? "";

      const aadhaarInput = typeof b.aadhaarRef === "string" ? b.aadhaarRef.trim() : "";
      const aadhaarLast4 = aadhaarInput
        ? extractAadhaarLast4(aadhaarInput)
        : existing?.aadhaarLast4 ?? "";

      const record: DbVaultProfile = {
        familyId,
        ownerUserId: req.user!.id,
        fullLegalName: String(b.fullLegalName || "").trim().slice(0, 120),
        dateOfBirth: String(b.dateOfBirth || "").trim().slice(0, 20),
        panMasked: nextPanMasked,
        panEncrypted: nextPanEncrypted,
        aadhaarLast4,
        address: String(b.address || "").trim().slice(0, 400),
        email: String(b.email || "").trim().slice(0, 160),
        phone: String(b.phone || "").trim().slice(0, 24),
        maritalStatus: String(b.maritalStatus || "").trim().slice(0, 40),
        emergencyContact: String(b.emergencyContact || "").trim().slice(0, 200),
        familyRelationshipsNote: String(b.familyRelationshipsNote || "").trim().slice(0, 500),
        updatedAt: new Date().toISOString(),
      };

      const idx = db.vaultProfiles.findIndex((p) => p.familyId === familyId);
      if (idx >= 0) db.vaultProfiles[idx] = record;
      else db.vaultProfiles.push(record);

      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Updated personal profile", "Updated vault personal profile details.");
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  // -------- BANK ACCOUNTS --------
  app.post("/api/vault/:familyId/banks", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const bankName = String(b.bankName || "").trim();
    if (!bankName) return res.status(400).json({ error: "Please enter the bank name." });

    const rawAcc = String(b.accountNumber || "").trim();
    const last4 = rawAcc.slice(-4);
    const dbCheck = readDb();
    const duplicate = rawAcc && dbCheck.bankAccounts.find(
      (x) =>
        x.familyId === familyId &&
        x.bankName.trim().toLowerCase() === bankName.toLowerCase() &&
        x.accountNumberLast4 === last4 &&
        x.accountType.trim().toLowerCase() === String(b.accountType || "Savings").trim().toLowerCase()
    );
    if (duplicate && !b.allowDuplicate) {
      return res.status(409).json({
        error: `A ${duplicate.bankName} ${duplicate.accountType} account ending in ${last4} already exists in this vault. Update the existing record instead of creating a duplicate.`,
      });
    }

    const bundle = mutateDb((db) => {
      const now = new Date().toISOString();
      const nomineeName = String(b.nomineeName || "").trim().slice(0, 120);
      const item: DbBankAccount = {
        id: createId("bnk"),
        familyId,
        ownerUserId: req.user!.id,
        bankName: bankName.slice(0, 120),
        branch: String(b.branch || "").trim().slice(0, 120),
        accountType: String(b.accountType || "Savings").trim().slice(0, 60),
        accountNumberMasked: maskReference(rawAcc),
        accountNumberLast4: last4,
        ifsc: String(b.ifsc || "").trim().toUpperCase().slice(0, 20),
        jointHolder: String(b.jointHolder || "").trim().slice(0, 120),
        accountHolder: String(b.accountHolder || "").trim().slice(0, 120),
        nomineeName,
        nomineeRelation: String(b.nomineeRelation || "").trim().slice(0, 60),
        nomineeContact: String(b.nomineeContact || "").trim().slice(0, 160),
        nomineeSharePercent: Number.isFinite(Number(b.nomineeSharePercent)) && Number(b.nomineeSharePercent) > 0 && Number(b.nomineeSharePercent) <= 100
          ? Math.round(Number(b.nomineeSharePercent) * 100) / 100
          : undefined,
        appointeeName: String(b.appointeeName || "").trim().slice(0, 120),
        appointeeRelation: String(b.appointeeRelation || "").trim().slice(0, 60),
        appointeeContact: String(b.appointeeContact || "").trim().slice(0, 160),
        status: ["Active", "Joint", "Dormant", "Closed"].includes(b.status) ? b.status : "Active",
        // Never mark a nominee as institution-verified merely because the user entered details
        institutionVerified: false,
        nominationRegStatus: nomineeName ? "Recorded" : "Missing",
        notes: String(b.notes || "").trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      };
      db.bankAccounts.unshift(item);
      if (nomineeName) {
        appendNomineeHistory(
          db,
          familyId,
          "bank",
          item.id,
          `${item.bankName} (${item.accountType})`,
          "added",
          {},
          { nomineeName: item.nomineeName, nomineeRelation: item.nomineeRelation, status: "Recorded" },
          req.user!.id,
          req.user!.fullName,
          "Initial nominee recorded when adding bank account."
        );
      }
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Added bank account", `${item.bankName} (${item.accountType})`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.status(201).json(bundle);
  });

  app.put("/api/vault/:familyId/banks/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const bundle = mutateDb((db) => {
      const existing = db.bankAccounts.find((x) => x.id === id && x.familyId === familyId);
      if (!existing) return null;
      const prevNom = {
        nomineeName: existing.nomineeName,
        nomineeRelation: existing.nomineeRelation,
        nomineeContact: existing.nomineeContact || "",
        nomineeSharePercent: existing.nomineeSharePercent ?? null,
        status: existing.nominationRegStatus || (existing.nomineeName ? "Recorded" : "Missing"),
      };
      if (typeof b.bankName === "string" && b.bankName.trim()) existing.bankName = b.bankName.trim().slice(0, 120);
      if (typeof b.branch === "string") existing.branch = b.branch.trim().slice(0, 120);
      if (typeof b.accountType === "string") existing.accountType = b.accountType.trim().slice(0, 60);
      if (typeof b.accountNumber === "string" && b.accountNumber.trim()) {
        existing.accountNumberMasked = maskReference(b.accountNumber.trim());
        existing.accountNumberLast4 = b.accountNumber.trim().slice(-4);
      }
      if (typeof b.ifsc === "string") existing.ifsc = b.ifsc.trim().toUpperCase().slice(0, 20);
      if (typeof b.jointHolder === "string") existing.jointHolder = b.jointHolder.trim().slice(0, 120);
      if (typeof b.accountHolder === "string") existing.accountHolder = b.accountHolder.trim().slice(0, 120);
      if (typeof b.nomineeName === "string") existing.nomineeName = b.nomineeName.trim().slice(0, 120);
      if (typeof b.nomineeRelation === "string") existing.nomineeRelation = b.nomineeRelation.trim().slice(0, 60);
      if (typeof b.nomineeContact === "string") existing.nomineeContact = b.nomineeContact.trim().slice(0, 160);
      if (b.nomineeSharePercent !== undefined && b.nomineeSharePercent !== "") {
        const sp = Number(b.nomineeSharePercent);
        if (Number.isFinite(sp) && sp > 0 && sp <= 100) existing.nomineeSharePercent = Math.round(sp * 100) / 100;
      }
      if (typeof b.appointeeName === "string") existing.appointeeName = b.appointeeName.trim().slice(0, 120);
      if (typeof b.appointeeRelation === "string") existing.appointeeRelation = b.appointeeRelation.trim().slice(0, 60);
      if (typeof b.appointeeContact === "string") existing.appointeeContact = b.appointeeContact.trim().slice(0, 160);
      if (["Active", "Joint", "Dormant", "Closed"].includes(b.status)) existing.status = b.status;
      if (typeof b.institutionVerified === "boolean") {
        // Require linked nomination evidence doc to mark verified
        const hasEvidence = Boolean(
          existing.nominationEvidenceDocId ||
          db.vaultDocuments.some((d) => d.familyId === familyId && d.linkedAssetKind === "bank" && d.linkedAssetId === existing.id)
        );
        existing.institutionVerified = b.institutionVerified && hasEvidence;
      }
      if (typeof b.notes === "string") existing.notes = b.notes.trim().slice(0, 400);
      existing.updatedAt = new Date().toISOString();
      if (prevNom.nomineeName !== existing.nomineeName || prevNom.nomineeRelation !== existing.nomineeRelation || prevNom.nomineeContact !== (existing.nomineeContact || "")) {
        appendNomineeHistory(
          db,
          familyId,
          "bank",
          existing.id,
          `${existing.bankName} (${existing.accountType})`,
          "updated",
          prevNom,
          {
            nomineeName: existing.nomineeName,
            nomineeRelation: existing.nomineeRelation,
            nomineeContact: existing.nomineeContact || "",
            nomineeSharePercent: existing.nomineeSharePercent ?? null,
            status: existing.nominationRegStatus || (existing.nomineeName ? "Recorded" : "Missing"),
          },
          req.user!.id,
          req.user!.fullName,
          "Updated bank account nominee details."
        );
      }
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Updated bank account", existing.bankName);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    if (!bundle) return res.status(404).json({ error: "Bank account not found." });
    return res.json(bundle);
  });

  app.delete("/api/vault/:familyId/banks/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const bundle = mutateDb((db) => {
      db.bankAccounts = db.bankAccounts.filter((x) => !(x.id === id && x.familyId === familyId));
      db.nomineeMappings = db.nomineeMappings.filter((m) => !(m.assetKind === "bank" && m.assetId === id && m.familyId === familyId));
      unlinkDeletedAssetDocs(db, familyId, "bank", id);
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Removed bank account", `Removed bank record ${id}`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  // -------- INSURANCE POLICIES --------
  const POLICY_TYPES = ["Life Insurance", "Term Insurance", "Health Insurance", "Accidental Insurance", "Other Insurance"];

  app.post("/api/vault/:familyId/insurance", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const company = String(b.company || "").trim();
    if (!company) return res.status(400).json({ error: "Please enter the insurance company." });

    const rawPol = String(b.policyNumber || "").trim();
    const dbInsCheck = readDb();
    const dupPol = rawPol && dbInsCheck.insurancePolicies.find(
      (x) =>
        x.familyId === familyId &&
        x.company.trim().toLowerCase() === company.toLowerCase() &&
        x.policyNumber.trim().toLowerCase() === rawPol.toLowerCase()
    );
    if (dupPol && !b.allowDuplicate) {
      return res.status(409).json({
        error: `An insurance policy for ${dupPol.company} with this policy number already exists in this vault.`,
      });
    }

    const bundle = mutateDb((db) => {
      const now = new Date().toISOString();
      const nomineeName = String(b.nomineeName || "").trim().slice(0, 120);
      const item: DbInsurancePolicy = {
        id: createId("ins"),
        familyId,
        ownerUserId: req.user!.id,
        company: company.slice(0, 120),
        policyNumber: rawPol.slice(0, 60),
        policyholder: String(b.policyholder || "").trim().slice(0, 120),
        insuredPerson: String(b.insuredPerson || "").trim().slice(0, 120),
        policyType: POLICY_TYPES.includes(b.policyType) ? b.policyType : "Life Insurance",
        sumAssured: String(b.sumAssured || "").trim().slice(0, 60),
        startDate: String(b.startDate || "").trim().slice(0, 20),
        expiryDate: String(b.expiryDate || "").trim().slice(0, 20),
        premiumDetails: String(b.premiumDetails || "").trim().slice(0, 160),
        nomineeName,
        nomineeRelation: String(b.nomineeRelation || "").trim().slice(0, 60),
        nomineeContact: String(b.nomineeContact || "").trim().slice(0, 160),
        nomineeSharePercent: Number.isFinite(Number(b.nomineeSharePercent)) && Number(b.nomineeSharePercent) > 0 && Number(b.nomineeSharePercent) <= 100
          ? Math.round(Number(b.nomineeSharePercent) * 100) / 100
          : undefined,
        appointeeName: String(b.appointeeName || "").trim().slice(0, 120),
        appointeeRelation: String(b.appointeeRelation || "").trim().slice(0, 60),
        appointeeContact: String(b.appointeeContact || "").trim().slice(0, 160),
        agentContact: String(b.agentContact || "").trim().slice(0, 160),
        institutionVerified: false,
        nominationRegStatus: nomineeName ? "Recorded" : "Missing",
        notes: String(b.notes || "").trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      };
      db.insurancePolicies.unshift(item);
      if (nomineeName) {
        appendNomineeHistory(
          db,
          familyId,
          "insurance",
          item.id,
          `${item.company} (${item.policyType})`,
          "added",
          {},
          { nomineeName: item.nomineeName, nomineeRelation: item.nomineeRelation, status: "Recorded" },
          req.user!.id,
          req.user!.fullName,
          "Initial nominee recorded when adding insurance policy."
        );
      }
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Added insurance policy", `${item.company} (${item.policyType})`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.status(201).json(bundle);
  });

  app.put("/api/vault/:familyId/insurance/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const bundle = mutateDb((db) => {
      const existing = db.insurancePolicies.find((x) => x.id === id && x.familyId === familyId);
      if (!existing) return null;
      const prevNom = {
        nomineeName: existing.nomineeName,
        nomineeRelation: existing.nomineeRelation,
        nomineeContact: existing.nomineeContact || "",
        appointeeName: existing.appointeeName || "",
      };
      if (typeof b.company === "string" && b.company.trim()) existing.company = b.company.trim().slice(0, 120);
      if (typeof b.policyNumber === "string" && b.policyNumber.trim()) existing.policyNumber = b.policyNumber.trim().slice(0, 60);
      if (typeof b.policyholder === "string") existing.policyholder = b.policyholder.trim().slice(0, 120);
      if (typeof b.insuredPerson === "string") existing.insuredPerson = b.insuredPerson.trim().slice(0, 120);
      if (POLICY_TYPES.includes(b.policyType)) existing.policyType = b.policyType;
      if (typeof b.sumAssured === "string") existing.sumAssured = b.sumAssured.trim().slice(0, 60);
      if (typeof b.startDate === "string") existing.startDate = b.startDate.trim().slice(0, 20);
      if (typeof b.expiryDate === "string") existing.expiryDate = b.expiryDate.trim().slice(0, 20);
      if (typeof b.premiumDetails === "string") existing.premiumDetails = b.premiumDetails.trim().slice(0, 160);
      if (typeof b.nomineeName === "string") existing.nomineeName = b.nomineeName.trim().slice(0, 120);
      if (typeof b.nomineeRelation === "string") existing.nomineeRelation = b.nomineeRelation.trim().slice(0, 60);
      if (typeof b.nomineeContact === "string") existing.nomineeContact = b.nomineeContact.trim().slice(0, 160);
      if (typeof b.appointeeName === "string") existing.appointeeName = b.appointeeName.trim().slice(0, 120);
      if (typeof b.appointeeRelation === "string") existing.appointeeRelation = b.appointeeRelation.trim().slice(0, 60);
      if (typeof b.appointeeContact === "string") existing.appointeeContact = b.appointeeContact.trim().slice(0, 160);
      if (typeof b.agentContact === "string") existing.agentContact = b.agentContact.trim().slice(0, 160);
      if (typeof b.institutionVerified === "boolean") {
        const hasEvidence = Boolean(
          existing.nominationEvidenceDocId ||
          db.vaultDocuments.some((d) => d.familyId === familyId && d.linkedAssetKind === "insurance" && d.linkedAssetId === existing.id)
        );
        existing.institutionVerified = b.institutionVerified && hasEvidence;
      }
      if (typeof b.notes === "string") existing.notes = b.notes.trim().slice(0, 400);
      existing.updatedAt = new Date().toISOString();
      if (prevNom.nomineeName !== existing.nomineeName || prevNom.nomineeRelation !== existing.nomineeRelation || prevNom.appointeeName !== (existing.appointeeName || "")) {
        appendNomineeHistory(
          db,
          familyId,
          "insurance",
          existing.id,
          `${existing.company} (${existing.policyType})`,
          "updated",
          prevNom,
          {
            nomineeName: existing.nomineeName,
            nomineeRelation: existing.nomineeRelation,
            nomineeContact: existing.nomineeContact || "",
            appointeeName: existing.appointeeName || "",
          },
          req.user!.id,
          req.user!.fullName,
          "Updated insurance policy nominee details."
        );
      }
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Updated insurance policy", existing.company);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    if (!bundle) return res.status(404).json({ error: "Policy not found." });
    return res.json(bundle);
  });

  app.delete("/api/vault/:familyId/insurance/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const bundle = mutateDb((db) => {
      db.insurancePolicies = db.insurancePolicies.filter((x) => !(x.id === id && x.familyId === familyId));
      db.nomineeMappings = db.nomineeMappings.filter((m) => !(m.assetKind === "insurance" && m.assetId === id && m.familyId === familyId));
      unlinkDeletedAssetDocs(db, familyId, "insurance", id);
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Removed insurance policy", `Removed policy ${id}`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  // -------- INVESTMENTS --------
  const INV_TYPES = ["Mutual Funds", "Shares", "Demat Accounts", "Bonds", "Fixed Deposits", "PPF", "EPF", "NPS", "Pension Accounts"];

  app.post("/api/vault/:familyId/investments", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const institution = String(b.institution || "").trim();
    if (!institution) return res.status(400).json({ error: "Please enter the institution or broker name." });

    const rawRef = String(b.accountReference || "").trim();
    const invType = INV_TYPES.includes(b.investmentType) ? b.investmentType : "Mutual Funds";
    const dbInvCheck = readDb();
    const dupInv = rawRef && dbInvCheck.investments.find(
      (x) =>
        x.familyId === familyId &&
        x.institution.trim().toLowerCase() === institution.toLowerCase() &&
        x.investmentType === invType &&
        x.accountReference.trim().toLowerCase() === rawRef.toLowerCase()
    );
    if (dupInv && !b.allowDuplicate) {
      return res.status(409).json({
        error: `A ${dupInv.institution} (${dupInv.investmentType}) account with this reference already exists in this vault.`,
      });
    }

    const bundle = mutateDb((db) => {
      const now = new Date().toISOString();
      const nomineeName = String(b.nomineeName || "").trim().slice(0, 120);
      const item: DbInvestment = {
        id: createId("inv"),
        familyId,
        ownerUserId: req.user!.id,
        investmentType: invType,
        institution: institution.slice(0, 120),
        accountReference: rawRef.slice(0, 80),
        holderName: String(b.holderName || "").trim().slice(0, 120),
        nomineeName,
        nomineeRelation: String(b.nomineeRelation || "").trim().slice(0, 60),
        nomineeContact: String(b.nomineeContact || "").trim().slice(0, 160),
        nomineeSharePercent: Number.isFinite(Number(b.nomineeSharePercent)) && Number(b.nomineeSharePercent) > 0 && Number(b.nomineeSharePercent) <= 100
          ? Math.round(Number(b.nomineeSharePercent) * 100) / 100
          : undefined,
        appointeeName: String(b.appointeeName || "").trim().slice(0, 120),
        appointeeRelation: String(b.appointeeRelation || "").trim().slice(0, 60),
        appointeeContact: String(b.appointeeContact || "").trim().slice(0, 160),
        institutionVerified: false,
        nominationRegStatus: nomineeName ? "Recorded" : "Missing",
        notes: String(b.notes || "").trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      };
      db.investments.unshift(item);
      if (nomineeName) {
        appendNomineeHistory(
          db,
          familyId,
          "investment",
          item.id,
          `${item.institution} (${item.investmentType})`,
          "added",
          {},
          { nomineeName: item.nomineeName, nomineeRelation: item.nomineeRelation, status: "Recorded" },
          req.user!.id,
          req.user!.fullName,
          "Initial nominee recorded when adding investment account."
        );
      }
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Added investment account", `${item.institution} (${item.investmentType})`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.status(201).json(bundle);
  });

  app.put("/api/vault/:familyId/investments/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const bundle = mutateDb((db) => {
      const existing = db.investments.find((x) => x.id === id && x.familyId === familyId);
      if (!existing) return null;
      const prevNom = { nomineeName: existing.nomineeName, nomineeRelation: existing.nomineeRelation };
      if (INV_TYPES.includes(b.investmentType)) existing.investmentType = b.investmentType;
      if (typeof b.institution === "string" && b.institution.trim()) existing.institution = b.institution.trim().slice(0, 120);
      if (typeof b.accountReference === "string" && b.accountReference.trim()) existing.accountReference = b.accountReference.trim().slice(0, 80);
      if (typeof b.holderName === "string") existing.holderName = b.holderName.trim().slice(0, 120);
      if (typeof b.nomineeName === "string") existing.nomineeName = b.nomineeName.trim().slice(0, 120);
      if (typeof b.nomineeRelation === "string") existing.nomineeRelation = b.nomineeRelation.trim().slice(0, 60);
      if (typeof b.nomineeContact === "string") existing.nomineeContact = b.nomineeContact.trim().slice(0, 160);
      if (typeof b.appointeeName === "string") existing.appointeeName = b.appointeeName.trim().slice(0, 120);
      if (typeof b.appointeeRelation === "string") existing.appointeeRelation = b.appointeeRelation.trim().slice(0, 60);
      if (typeof b.appointeeContact === "string") existing.appointeeContact = b.appointeeContact.trim().slice(0, 160);
      if (typeof b.institutionVerified === "boolean") {
        const hasEvidence = Boolean(
          existing.nominationEvidenceDocId ||
          db.vaultDocuments.some((d) => d.familyId === familyId && d.linkedAssetKind === "investment" && d.linkedAssetId === existing.id)
        );
        existing.institutionVerified = b.institutionVerified && hasEvidence;
      }
      if (typeof b.notes === "string") existing.notes = b.notes.trim().slice(0, 400);
      existing.updatedAt = new Date().toISOString();
      if (prevNom.nomineeName !== existing.nomineeName || prevNom.nomineeRelation !== existing.nomineeRelation) {
        appendNomineeHistory(
          db,
          familyId,
          "investment",
          existing.id,
          `${existing.institution} (${existing.investmentType})`,
          "updated",
          prevNom,
          { nomineeName: existing.nomineeName, nomineeRelation: existing.nomineeRelation },
          req.user!.id,
          req.user!.fullName,
          "Updated investment nominee details."
        );
      }
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Updated investment account", existing.institution);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    if (!bundle) return res.status(404).json({ error: "Investment not found." });
    return res.json(bundle);
  });

  app.delete("/api/vault/:familyId/investments/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const bundle = mutateDb((db) => {
      db.investments = db.investments.filter((x) => !(x.id === id && x.familyId === familyId));
      db.nomineeMappings = db.nomineeMappings.filter((m) => !(m.assetKind === "investment" && m.assetId === id && m.familyId === familyId));
      unlinkDeletedAssetDocs(db, familyId, "investment", id);
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Removed investment account", `Removed investment ${id}`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  // -------- PROPERTY & LIABILITIES --------
  const PROP_CATS = [
    "Property Ownership",
    "Vehicle Details",
    "Gold and Other Valuables",
    "Home Loans",
    "Personal Loans",
    "Credit Card Outstanding Balances",
    "Business Ownership",
    "Other Financial Obligations",
  ];

  app.post("/api/vault/:familyId/properties", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const title = String(b.title || "").trim();
    if (!title) return res.status(400).json({ error: "Please enter a title or description." });

    const bundle = mutateDb((db) => {
      const now = new Date().toISOString();
      const item: DbPropertyLiability = {
        id: createId("prp"),
        familyId,
        ownerUserId: req.user!.id,
        kind: b.kind === "Liability" ? "Liability" : "Asset",
        category: PROP_CATS.includes(b.category) ? b.category : "Property Ownership",
        title: title.slice(0, 140),
        institutionOrLocation: String(b.institutionOrLocation || "").trim().slice(0, 160),
        reference: String(b.reference || "").trim().slice(0, 80),
        estimatedAmount: String(b.estimatedAmount || "").trim().slice(0, 60),
        coOwnerOrGuarantor: String(b.coOwnerOrGuarantor || "").trim().slice(0, 120),
        nomineeName: String(b.nomineeName || "").trim().slice(0, 120),
        institutionVerified: Boolean(b.institutionVerified),
        notes: String(b.notes || "").trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      };
      db.propertyLiabilities.unshift(item);
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, `Added ${item.kind.toLowerCase()} record`, `${item.title} (${item.category})`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.status(201).json(bundle);
  });

  app.put("/api/vault/:familyId/properties/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const bundle = mutateDb((db) => {
      const existing = db.propertyLiabilities.find((x) => x.id === id && x.familyId === familyId);
      if (!existing) return null;
      if (b.kind === "Asset" || b.kind === "Liability") existing.kind = b.kind;
      if (PROP_CATS.includes(b.category)) existing.category = b.category;
      if (typeof b.title === "string" && b.title.trim()) existing.title = b.title.trim().slice(0, 140);
      if (typeof b.institutionOrLocation === "string") existing.institutionOrLocation = b.institutionOrLocation.trim().slice(0, 160);
      if (typeof b.reference === "string" && b.reference.trim()) existing.reference = b.reference.trim().slice(0, 80);
      if (typeof b.estimatedAmount === "string") existing.estimatedAmount = b.estimatedAmount.trim().slice(0, 60);
      if (typeof b.coOwnerOrGuarantor === "string") existing.coOwnerOrGuarantor = b.coOwnerOrGuarantor.trim().slice(0, 120);
      if (typeof b.nomineeName === "string") existing.nomineeName = b.nomineeName.trim().slice(0, 120);
      if (typeof b.institutionVerified === "boolean") existing.institutionVerified = b.institutionVerified;
      if (typeof b.notes === "string") existing.notes = b.notes.trim().slice(0, 400);
      existing.updatedAt = new Date().toISOString();
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Updated property/liability record", existing.title);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    if (!bundle) return res.status(404).json({ error: "Record not found." });
    return res.json(bundle);
  });

  app.delete("/api/vault/:familyId/properties/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const bundle = mutateDb((db) => {
      db.propertyLiabilities = db.propertyLiabilities.filter((x) => !(x.id === id && x.familyId === familyId));
      db.nomineeMappings = db.nomineeMappings.filter((m) => !(m.assetKind === "property" && m.assetId === id && m.familyId === familyId));
      unlinkDeletedAssetDocs(db, familyId, "property", id);
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Removed property/liability record", `Removed record ${id}`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  // -------- NOMINEES & MAPPINGS --------
  app.post("/api/vault/:familyId/nominees", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const fullName = String(b.fullName || "").trim();
    if (!fullName) return res.status(400).json({ error: "Please enter the nominee's full name." });

    const bundle = mutateDb((db) => {
      const now = new Date().toISOString();
      const nominee: DbNominee = {
        id: createId("nom"),
        familyId,
        ownerUserId: req.user!.id,
        fullName: fullName.slice(0, 120),
        relationship: String(b.relationship || "").trim().slice(0, 60),
        contactInfo: String(b.contactInfo || "").trim().slice(0, 160),
        dateOfBirth: String(b.dateOfBirth || "").trim().slice(0, 20),
        isMinor: Boolean(b.isMinor),
        guardianNote: String(b.guardianNote || "").trim().slice(0, 240),
        createdAt: now,
        updatedAt: now,
      };
      db.nominees.unshift(nominee);
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Added nominee", `${nominee.fullName} (${nominee.relationship})`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.status(201).json(bundle);
  });

  app.put("/api/vault/:familyId/nominees/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const bundle = mutateDb((db) => {
      const existing = db.nominees.find((n) => n.id === id && n.familyId === familyId);
      if (!existing) return null;
      if (typeof b.fullName === "string" && b.fullName.trim()) existing.fullName = b.fullName.trim().slice(0, 120);
      if (typeof b.relationship === "string") existing.relationship = b.relationship.trim().slice(0, 60);
      if (typeof b.contactInfo === "string") existing.contactInfo = b.contactInfo.trim().slice(0, 160);
      if (typeof b.dateOfBirth === "string") existing.dateOfBirth = b.dateOfBirth.trim().slice(0, 20);
      if (typeof b.isMinor === "boolean") existing.isMinor = b.isMinor;
      if (typeof b.guardianNote === "string") existing.guardianNote = b.guardianNote.trim().slice(0, 240);
      existing.updatedAt = new Date().toISOString();
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Updated nominee", existing.fullName);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    if (!bundle) return res.status(404).json({ error: "Nominee not found." });
    return res.json(bundle);
  });

  app.delete("/api/vault/:familyId/nominees/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const bundle = mutateDb((db) => {
      db.nominees = db.nominees.filter((n) => !(n.id === id && n.familyId === familyId));
      db.nomineeMappings = db.nomineeMappings.filter((m) => !(m.nomineeId === id && m.familyId === familyId));
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Removed nominee", `Removed nominee ${id}`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  app.post("/api/vault/:familyId/nominee-mappings", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const share = Number(b.sharePercent ?? 100);
    if (!Number.isFinite(share) || share <= 0 || share > 100) {
      return res.status(400).json({ error: "Share percentage must be between 1 and 100." });
    }
    const kind = b.assetKind;
    if (!["bank", "insurance", "investment", "property"].includes(kind)) {
      return res.status(400).json({ error: "Invalid asset category." });
    }

    const result = mutateDb((db) => {
      const nomineeId = String(b.nomineeId || "");
      const assetId = String(b.assetId || "");
      const nomineeExists = db.nominees.some((n) => n.id === nomineeId && n.familyId === familyId);
      if (!nomineeExists) {
        return { error: "Selected nominee does not belong to this family vault." as const };
      }
      const assetExists =
        kind === "bank"
          ? db.bankAccounts.some((a) => a.id === assetId && a.familyId === familyId)
          : kind === "insurance"
          ? db.insurancePolicies.some((a) => a.id === assetId && a.familyId === familyId)
          : kind === "investment"
          ? db.investments.some((a) => a.id === assetId && a.familyId === familyId)
          : db.propertyLiabilities.some((a) => a.id === assetId && a.familyId === familyId);
      if (!assetExists) {
        return { error: "Selected asset does not belong to this family vault." as const };
      }
      const mapping: DbNomineeMapping = {
        id: createId("map"),
        familyId,
        ownerUserId: req.user!.id,
        nomineeId,
        assetKind: kind,
        assetId,
        assetLabel: String(b.assetLabel || "").trim().slice(0, 160),
        sharePercent: Math.round(share * 100) / 100,
        nominationDate: String(b.nominationDate || "").trim().slice(0, 20),
        institutionVerified: ["Verified", "Unverified", "Pending"].includes(b.institutionVerified)
          ? b.institutionVerified
          : "Pending",
        appointeeName: String(b.appointeeName || "").trim().slice(0, 120),
        appointeeRelation: String(b.appointeeRelation || "").trim().slice(0, 60),
        appointeeContact: String(b.appointeeContact || "").trim().slice(0, 160),
        evidenceDocId: typeof b.evidenceDocId === "string" && b.evidenceDocId.trim() ? b.evidenceDocId.trim() : null,
        statusNote: String(b.statusNote || "").trim().slice(0, 240),
        updatedAt: new Date().toISOString(),
      };
      db.nomineeMappings.unshift(mapping);
      appendNomineeHistory(
        db,
        familyId,
        kind,
        assetId,
        mapping.assetLabel || assetId,
        "mapping_added",
        {},
        { nomineeId, sharePercent: mapping.sharePercent, institutionVerified: mapping.institutionVerified },
        req.user!.id,
        req.user!.fullName,
        `Mapped nominee with ${mapping.sharePercent}% share.`
      );
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Mapped nominee to asset", `${mapping.assetLabel} (${mapping.sharePercent}%)`);
      return { bundle: buildVaultBundle(db, familyId, req.user!.id) };
    });
    if ("error" in result) return res.status(400).json({ error: result.error });
    return res.status(201).json(result.bundle);
  });

  app.put("/api/vault/:familyId/nominee-mappings/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const share = b.sharePercent !== undefined ? Number(b.sharePercent) : null;
    if (share !== null && (!Number.isFinite(share) || share <= 0 || share > 100)) {
      return res.status(400).json({ error: "Share percentage must be between 1 and 100." });
    }
    const bundle = mutateDb((db) => {
      const existing = db.nomineeMappings.find((m) => m.id === id && m.familyId === familyId);
      if (!existing) return null;
      const prev = { sharePercent: existing.sharePercent, institutionVerified: existing.institutionVerified };
      if (share !== null) existing.sharePercent = Math.round(share * 100) / 100;
      if (typeof b.nominationDate === "string") existing.nominationDate = b.nominationDate.trim().slice(0, 20);
      if (["Verified", "Unverified", "Pending"].includes(b.institutionVerified)) {
        existing.institutionVerified = b.institutionVerified;
      }
      if (typeof b.appointeeName === "string") existing.appointeeName = b.appointeeName.trim().slice(0, 120);
      if (typeof b.appointeeRelation === "string") existing.appointeeRelation = b.appointeeRelation.trim().slice(0, 60);
      if (typeof b.appointeeContact === "string") existing.appointeeContact = b.appointeeContact.trim().slice(0, 160);
      if (typeof b.evidenceDocId === "string") existing.evidenceDocId = b.evidenceDocId.trim() || null;
      if (typeof b.statusNote === "string") existing.statusNote = b.statusNote.trim().slice(0, 240);
      existing.updatedAt = new Date().toISOString();
      appendNomineeHistory(
        db,
        familyId,
        existing.assetKind,
        existing.assetId,
        existing.assetLabel || existing.assetId,
        "mapping_updated",
        prev,
        { sharePercent: existing.sharePercent, institutionVerified: existing.institutionVerified },
        req.user!.id,
        req.user!.fullName,
        "Updated nominee mapping."
      );
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Updated nominee mapping", `${existing.assetLabel} (${existing.sharePercent}%)`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    if (!bundle) return res.status(404).json({ error: "Nominee mapping not found." });
    return res.json(bundle);
  });

  app.delete("/api/vault/:familyId/nominee-mappings/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const id = String(req.params.id);
    if (!checkEdit(req, res, familyId)) return;
    const bundle = mutateDb((db) => {
      const existing = db.nomineeMappings.find((m) => m.id === id && m.familyId === familyId);
      if (existing) {
        appendNomineeHistory(
          db,
          familyId,
          existing.assetKind,
          existing.assetId,
          existing.assetLabel || existing.assetId,
          "mapping_removed",
          { nomineeId: existing.nomineeId, sharePercent: existing.sharePercent, institutionVerified: existing.institutionVerified },
          {},
          req.user!.id,
          req.user!.fullName,
          "Removed nominee mapping (history retained)."
        );
      }
      db.nomineeMappings = db.nomineeMappings.filter((m) => !(m.id === id && m.familyId === familyId));
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  // -------- DOCUMENT VAULT (Upload / Preview / Delete) --------
  const DOC_CATEGORIES = [
    "PAN-related Documents",
    "Bank Statements",
    "Passbooks",
    "Insurance Policies",
    "Investment Statements",
    "Property Documents",
    "Will Documents",
    "Nomination Acknowledgement",
    "Identity & Legal Documents",
    "Other Supporting Records",
  ];

  app.post("/api/vault/:familyId/documents", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const mimeType = String(b.mimeType || "").trim();
    const base64 = typeof b.fileBase64 === "string" ? b.fileBase64 : "";
    const originalName = path.basename(String(b.fileName || "document").trim()).slice(0, 140);

    if (!ALLOWED_DOC_MIMES.has(mimeType)) {
      return res.status(400).json({ error: "Supported document formats: PDF, PNG, JPEG, WebP, or plain text." });
    }
    if (!base64) {
      return res.status(400).json({ error: "Please choose a file to upload." });
    }
    const buf = Buffer.from(base64, "base64");
    if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
      return res.status(400).json({ error: "File must be between 1 byte and 8 MB." });
    }
    const byteCheck = validateUploadBytes(buf, mimeType);
    if (!byteCheck.ok) {
      return res.status(400).json({ error: byteCheck.error });
    }

    const linkedKind = ["none", "bank", "insurance", "investment", "property"].includes(b.linkedAssetKind)
      ? b.linkedAssetKind
      : "none";
    const linkedAssetId = linkedKind === "none" ? null : String(b.linkedAssetId || "").trim() || null;

    if (linkedKind !== "none" && linkedAssetId) {
      const dbSnap = readDb();
      const validLink =
        linkedKind === "bank"
          ? dbSnap.bankAccounts.some((a) => a.id === linkedAssetId && a.familyId === familyId)
          : linkedKind === "insurance"
          ? dbSnap.insurancePolicies.some((a) => a.id === linkedAssetId && a.familyId === familyId)
          : linkedKind === "investment"
          ? dbSnap.investments.some((a) => a.id === linkedAssetId && a.familyId === familyId)
          : dbSnap.propertyLiabilities.some((a) => a.id === linkedAssetId && a.familyId === familyId);
      if (!validLink) {
        return res.status(400).json({ error: "Linked asset does not belong to this family vault." });
      }
    }

    ensureUploadsDir();
    const ext = mimeType === "application/pdf" ? ".pdf"
      : mimeType === "image/png" ? ".png"
      : mimeType === "image/webp" ? ".webp"
      : mimeType === "image/jpeg" ? ".jpg" : ".txt";
    const storedFileName = `${createId("doc")}${ext}`;
    const destPath = resolveSafeUploadPath(storedFileName);
    if (!destPath) return res.status(400).json({ error: "Invalid file path." });
    fs.writeFileSync(destPath, buf, { mode: 0o600 });

    const bundle = mutateDb((db) => {
      const docRecord: DbVaultDocument = {
        id: createId("vdc"),
        familyId,
        ownerUserId: req.user!.id,
        uploadedByUserId: req.user!.id,
        uploadedByName: req.user!.fullName,
        docCategory: DOC_CATEGORIES.includes(b.docCategory) ? b.docCategory : "Other Supporting Records",
        linkedAssetKind: linkedKind,
        linkedAssetId,
        linkedAssetLabel: String(b.linkedAssetLabel || "").trim().slice(0, 160),
        originalName,
        storedFileName,
        mimeType,
        sizeBytes: buf.length,
        expiryDate: typeof b.expiryDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.expiryDate.trim())
          ? b.expiryDate.trim()
          : "",
        notes: String(b.notes || "").trim().slice(0, 300),
        createdAt: new Date().toISOString(),
      };
      db.vaultDocuments.unshift(docRecord);
      if (docRecord.docCategory === "Nomination Acknowledgement" && linkedKind !== "none" && linkedAssetId) {
        appendNomineeHistory(
          db,
          familyId,
          linkedKind,
          linkedAssetId,
          docRecord.linkedAssetLabel || linkedAssetId,
          "evidence_linked",
          {},
          { docId: docRecord.id, fileName: docRecord.originalName },
          req.user!.id,
          req.user!.fullName,
          `Linked nomination acknowledgement document "${docRecord.originalName}".`
        );
      }
      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Uploaded vault document", `${originalName} (${docRecord.docCategory})`);
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.status(201).json(bundle);
  });

  app.get("/api/vault/:familyId/documents/:docId/content", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const docId = String(req.params.docId);
    if (!checkView(req, res, familyId)) return;
    const db = readDb();
    const doc = db.vaultDocuments.find((d) => d.id === docId && d.familyId === familyId);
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

  app.delete("/api/vault/:familyId/documents/:docId", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const docId = String(req.params.docId);
    if (!checkEdit(req, res, familyId)) return;
    const PROTECTED = new Set([
      "Submitted",
      "Under Review",
      "Additional Documents Requested",
      "Approved",
      "Settled",
      "Rejected",
      "Closed",
    ]);
    const result = mutateDb((db) => {
      const doc = db.vaultDocuments.find((d) => d.id === docId && d.familyId === familyId);
      if (doc) {
        const linkedToProtected = db.discoveryCases.some(
          (c) =>
            c.familyId === familyId &&
            c.documents.some((cd) => cd.vaultDocumentId === docId) &&
            (c.trackedClaims || []).some(
              (cl) =>
                PROTECTED.has(cl.status) &&
                c.documents.some(
                  (cd) =>
                    cd.vaultDocumentId === docId &&
                    (cl.supportingDocIds.includes(cd.id) ||
                      cl.docRequests.some((r) => r.uploadedDocumentId === cd.id))
                )
            )
        );
        if (linkedToProtected) {
          return {
            status: 409 as const,
            error: "This document is linked to a submitted or finalized claim and cannot be deleted to preserve historical evidence.",
          };
        }
        const filePath = resolveSafeUploadPath(doc.storedFileName);
        if (filePath && fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
        db.vaultDocuments = db.vaultDocuments.filter((d) => d.id !== docId);
        recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Deleted vault document", doc.originalName);
      }
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    if ("error" in result) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  });

  // -------- IMPORTANT INSTRUCTIONS --------
  app.put("/api/vault/:familyId/instructions", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const bundle = mutateDb((db) => {
      const record: DbVaultInstructions = {
        familyId,
        ownerUserId: req.user!.id,
        contactFirstName: String(b.contactFirstName || "").trim().slice(0, 120),
        contactFirstRelation: String(b.contactFirstRelation || "").trim().slice(0, 60),
        contactFirstPhone: String(b.contactFirstPhone || "").trim().slice(0, 24),
        contactFirstEmail: String(b.contactFirstEmail || "").trim().slice(0, 160),
        originalDocumentsLocation: String(b.originalDocumentsLocation || "").trim().slice(0, 500),
        claimCoordinatorName: String(b.claimCoordinatorName || "").trim().slice(0, 120),
        claimCoordinatorContact: String(b.claimCoordinatorContact || "").trim().slice(0, 160),
        hasWill: ["Yes", "No", "In Progress"].includes(b.hasWill) ? b.hasWill : "No",
        willLocation: String(b.willLocation || "").trim().slice(0, 300),
        executorName: String(b.executorName || "").trim().slice(0, 120),
        executorContact: String(b.executorContact || "").trim().slice(0, 160),
        minorGuardianName: String(b.minorGuardianName || "").trim().slice(0, 120),
        minorGuardianContact: String(b.minorGuardianContact || "").trim().slice(0, 160),
        additionalNotes: String(b.additionalNotes || "").trim().slice(0, 800),
        updatedAt: new Date().toISOString(),
      };
      const idx = db.vaultInstructions.findIndex((i) => i.familyId === familyId);
      if (idx >= 0) db.vaultInstructions[idx] = record;
      else db.vaultInstructions.push(record);

      recordVaultAudit(db, familyId, req.user!.id, req.user!.fullName, "Updated important instructions", "Saved emergency, will, executor, and guardian notes.");
      return buildVaultBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });
}

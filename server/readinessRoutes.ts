import type { Express, Response } from "express";
import PDFDocument from "pdfkit";
import {
  type AuthedRequest,
  createId,
  getActiveMembership,
  hasPermission,
  maskReference,
  requireAuth,
} from "./auth.ts";
import {
  type ChecklistItemStatus,
  type ChecklistSectionId,
  type DatabaseSchema,
  type DbNomineeHistoryEntry,
  type DbReadinessChecklistItem,
  type DbReviewReminder,
  type DbVaultDocument,
  type NomineeStatusLabel,
  type ReminderCategory,
  type ReminderFrequency,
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

// ---------------- CONSTANTS & DEFINITIONS ----------------

const VALID_NOMINEE_STATUSES: NomineeStatusLabel[] = [
  "Verified",
  "Recorded",
  "Pending Verification",
  "Missing",
  "Conflict Detected",
  "Institution Confirmation Required",
];

const VALID_CHECKLIST_STATUSES: ChecklistItemStatus[] = [
  "Pending",
  "Completed",
  "Not Applicable",
];

const VALID_REMINDER_FREQUENCIES: ReminderFrequency[] = [
  "Monthly",
  "Quarterly",
  "Semi-Annual",
  "Annual",
  "Off",
];

export const DEFAULT_CHECKLIST_BLUEPRINT: Array<{
  itemKey: string;
  section: ChecklistSectionId;
  title: string;
  description: string;
}> = [
  // A. Financial Information
  { itemKey: "a_banks", section: "A", title: "Add all known bank accounts", description: "Include savings, salary, joint, and dormant bank accounts." },
  { itemKey: "a_insurance", section: "A", title: "Add insurance policies", description: "Record life, term, health, and accidental insurance policies." },
  { itemKey: "a_investments", section: "A", title: "Add investment accounts", description: "Record mutual funds, demat accounts, shares, and bonds." },
  { itemKey: "a_fds", section: "A", title: "Add fixed deposits", description: "Include bank and corporate fixed deposit records." },
  { itemKey: "a_retirement", section: "A", title: "Add retirement and pension information", description: "Record PPF, EPF, NPS, and pension accounts." },
  { itemKey: "a_liabilities", section: "A", title: "Add relevant liabilities", description: "Note home loans, personal loans, credit cards, and guarantees." },
  // B. Nominee Information
  { itemKey: "b_check_all", section: "B", title: "Check nominees for every recorded asset", description: "Ensure no active financial asset is missing a nominee record." },
  { itemKey: "b_verify_ack", section: "B", title: "Verify nomination acknowledgements", description: "Cross-check nominations against official institution acknowledgements." },
  { itemKey: "b_review_names", section: "B", title: "Review nominee names and relationships", description: "Confirm legal names and relationships match official records." },
  { itemKey: "b_check_shares", section: "B", title: "Check nominee shares where applicable", description: "Confirm multiple nominee percentages total exactly 100%." },
  { itemKey: "b_minor_appointee", section: "B", title: "Review minor nominee and appointee details", description: "Record guardian or appointee details for any minor nominee." },
  { itemKey: "b_resolve_conflicts", section: "B", title: "Resolve conflicting nominee records", description: "Flag and reconcile inconsistent nominee names or shares across documents." },
  // C. Important Documents
  { itemKey: "c_bank_stmt", section: "C", title: "Upload bank statements", description: "Store recent statements or passbook copies linked to each account." },
  { itemKey: "c_ins_policy", section: "C", title: "Upload insurance policies", description: "Upload current policy schedules and endorsement documents." },
  { itemKey: "c_nom_ack", section: "C", title: "Upload nomination acknowledgements", description: "Attach institution-issued nomination receipts or screenshots." },
  { itemKey: "c_inv_stmt", section: "C", title: "Upload investment statements", description: "Store CAS, demat holdings, FD receipts, or EPF/PPF passbooks." },
  { itemKey: "c_id_legal", section: "C", title: "Upload identity and relevant legal documents", description: "Include masked PAN records, wills, or supporting legal papers." },
  { itemKey: "c_check_expiry", section: "C", title: "Check document expiry or update requirements", description: "Review expiry dates on policies and time-sensitive records." },
  // D. Family Preparedness
  { itemKey: "d_add_members", section: "D", title: "Add authorized family members", description: "Invite trusted relatives who may need to locate records." },
  { itemKey: "d_set_perms", section: "D", title: "Set appropriate family permissions", description: "Assign Viewer, Claim Coordinator, or Authorized roles carefully." },
  { itemKey: "d_emergency_contact", section: "D", title: "Add emergency contact details", description: "Designate who should be contacted first in an emergency." },
  { itemKey: "d_instructions", section: "D", title: "Write family financial instructions", description: "Document key contacts, executor details, and practical notes." },
  { itemKey: "d_records_location", section: "D", title: "Explain where important records are stored", description: "Note physical folders or locker locations without saving passwords or PINs." },
  { itemKey: "d_review_reminder", section: "D", title: "Set a reminder to review information periodically", description: "Configure automatic in-app reminders under Review My Information." },
];

export const DEFAULT_REMINDERS: Array<{
  category: ReminderCategory;
  title: string;
  description: string;
  defaultFrequency: ReminderFrequency;
}> = [
  {
    category: "nominee_review",
    title: "Review nominee information",
    description: "Confirm nominees, relationships, and share percentages are still accurate.",
    defaultFrequency: "Semi-Annual",
  },
  {
    category: "asset_update",
    title: "Update financial assets",
    description: "Add newly opened bank accounts, investments, or closed accounts.",
    defaultFrequency: "Quarterly",
  },
  {
    category: "insurance_renewal",
    title: "Renew or update insurance documents",
    description: "Upload renewed health, life, or term policy schedules before expiry.",
    defaultFrequency: "Annual",
  },
  {
    category: "missing_nomination",
    title: "Check missing nomination records",
    description: "Follow up on any assets without verified nomination acknowledgements.",
    defaultFrequency: "Quarterly",
  },
  {
    category: "family_permissions",
    title: "Review family permissions",
    description: "Confirm which family members have view, edit, or claim coordination access.",
    defaultFrequency: "Semi-Annual",
  },
  {
    category: "emergency_instructions",
    title: "Update emergency instructions",
    description: "Ensure emergency contacts and document locations remain current.",
    defaultFrequency: "Annual",
  },
];

// ---------------- HELPERS ----------------

function checkView(req: AuthedRequest, res: Response, familyId: string): boolean {
  const actor = getActiveMembership(familyId, req.user!.id);
  if (!actor || (!hasPermission(actor, "canViewAssets") && actor.role !== "Primary Account Holder")) {
    res.status(403).json({ error: "You do not have permission to access this family readiness centre." });
    return false;
  }
  return true;
}

function checkEdit(req: AuthedRequest, res: Response, familyId: string): boolean {
  const actor = getActiveMembership(familyId, req.user!.id);
  if (!actor || !hasPermission(actor, "canEditAssets")) {
    res.status(403).json({ error: "Your role does not have permission to edit financial or nominee records." });
    return false;
  }
  return true;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function nextDueForFrequency(freq: ReminderFrequency, fromDate?: Date): string {
  const d = fromDate ? new Date(fromDate.getTime()) : new Date();
  switch (freq) {
    case "Monthly":
      d.setMonth(d.getMonth() + 1);
      break;
    case "Quarterly":
      d.setMonth(d.getMonth() + 3);
      break;
    case "Semi-Annual":
      d.setMonth(d.getMonth() + 6);
      break;
    case "Annual":
      d.setFullYear(d.getFullYear() + 1);
      break;
    case "Off":
    default:
      return "";
  }
  return d.toISOString().slice(0, 10);
}

function recordAudit(
  db: DatabaseSchema,
  familyId: string,
  userId: string,
  userName: string,
  category: "nominee" | "readiness" | "asset",
  action: string,
  details: string
): void {
  db.auditLogs.unshift({
    id: createId("aud"),
    familyId,
    actorUserId: userId,
    actorName: userName,
    category,
    action,
    details: maskSensitiveInText(details).slice(0, 400),
    timestamp: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

function pushNomineeHistory(
  db: DatabaseSchema,
  entry: Omit<DbNomineeHistoryEntry, "id" | "timestamp">
): void {
  if (!db.nomineeHistoryLog) db.nomineeHistoryLog = [];
  db.nomineeHistoryLog.unshift({
    id: createId("nhi"),
    ...entry,
    assetLabel: maskSensitiveInText(entry.assetLabel).slice(0, 160),
    reason: maskSensitiveInText(entry.reason).slice(0, 300),
    timestamp: new Date().toISOString(),
  });
  if (db.nomineeHistoryLog.length > 1000) {
    db.nomineeHistoryLog = db.nomineeHistoryLog.slice(0, 1000);
  }
}

function isExpiredOrExpiring(dateStr: string | undefined, withinDays = 30): "expired" | "expiring" | "ok" {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "ok";
  const today = new Date().toISOString().slice(0, 10);
  if (dateStr < today) return "expired";
  const threshold = addDaysIso(withinDays);
  if (dateStr <= threshold) return "expiring";
  return "ok";
}

function normalizeName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

function sanitizeVaultDocRef(doc: DbVaultDocument) {
  return {
    id: doc.id,
    docCategory: doc.docCategory,
    originalName: doc.originalName,
    expiryDate: doc.expiryDate || "",
    createdAt: doc.createdAt,
  };
}

// ---------------- CORE NOMINEE + READINESS ENGINE ----------------

export interface UnifiedNomineeAssetRow {
  assetKind: "bank" | "insurance" | "investment" | "property";
  assetId: string;
  institutionName: string;
  assetType: string;
  maskedIdentifier: string;
  holderName: string;
  lifeAssured: string;
  accountStatus: string;
  nomineeName: string;
  nomineeRelation: string;
  nomineeContact: string;
  nomineeSharePercent: number | null;
  isMinorNominee: boolean;
  appointeeName: string;
  appointeeRelation: string;
  appointeeContact: string;
  mappedNominees: Array<{
    mappingId: string;
    nomineeId: string;
    fullName: string;
    relationship: string;
    contactInfo: string;
    sharePercent: number;
    isMinor: boolean;
    appointeeName: string;
    institutionVerified: "Verified" | "Unverified" | "Pending";
    nominationDate: string;
    statusNote: string;
  }>;
  statusLabel: NomineeStatusLabel;
  statusReason: string;
  hasConflict: boolean;
  conflictDetails: string;
  missingFields: string[];
  linkedDocuments: Array<{
    id: string;
    docCategory: string;
    originalName: string;
    expiryDate: string;
    createdAt: string;
  }>;
  nominationEvidenceDocs: Array<{
    id: string;
    docCategory: string;
    originalName: string;
    expiryDate: string;
    createdAt: string;
  }>;
  expiryDate: string;
  expiryState: "expired" | "expiring" | "ok";
  lastVerificationDate: string;
  historyCount: number;
  updatedAt: string;
}

export interface ReadinessRecommendation {
  id: string;
  priority: "High Priority" | "Medium Priority" | "Low Priority";
  category: string;
  whatNeedsAttention: string;
  whyImportant: string;
  whatToDo: string;
  documentsNeeded: string[];
  whereToContactOrVerify: string;
  actionTarget: {
    section: "readiness" | "vault" | "members" | "permissions";
    tab: string;
    assetKind?: "bank" | "insurance" | "investment" | "property";
    assetId?: string;
    label: string;
  };
}

export function computeReadinessBundle(db: DatabaseSchema, familyId: string, userId: string) {
  const family = db.families.find((f) => f.id === familyId);
  const members = db.familyMembers.filter((m) => m.familyId === familyId);
  const activeMembers = members.filter((m) => m.status === "Active");
  const myMembership = activeMembers.find((m) => m.userId === userId);
  const canEdit = Boolean(myMembership && hasPermission(myMembership, "canEditAssets"));

  const banks = db.bankAccounts.filter((b) => b.familyId === familyId);
  const policies = db.insurancePolicies.filter((p) => p.familyId === familyId);
  const investments = db.investments.filter((i) => i.familyId === familyId);
  const properties = db.propertyLiabilities.filter((p) => p.familyId === familyId);
  const legacyAssets = db.vaultAssets.filter((a) => a.familyId === familyId);
  const nominees = db.nominees.filter((n) => n.familyId === familyId);
  const mappings = db.nomineeMappings.filter((m) => m.familyId === familyId);
  const documents = db.vaultDocuments.filter((d) => d.familyId === familyId);
  const instructions = db.vaultInstructions.find((i) => i.familyId === familyId) ?? null;
  const profile = db.vaultProfiles.find((p) => p.familyId === familyId) ?? null;
  const historyLog = (db.nomineeHistoryLog || []).filter((h) => h.familyId === familyId);

  // Pull any nominee conflicts detected in linked discovery cases (Phase 4 scanner)
  const linkedDiscoveryCases = db.discoveryCases.filter((c) => c.familyId === familyId);
  const discoveryConflictInstitutions = new Set<string>();
  linkedDiscoveryCases.forEach((c) => {
    (c.duplicateWarnings || [])
      .filter((w) => w.kind === "nominee_conflict" && !w.resolved)
      .forEach((w) => {
        const text = `${w.title} ${w.details}`.toLowerCase();
        discoveryConflictInstitutions.add(text);
      });
  });

  // Helper to evaluate one asset's complete nominee status honestly (never auto-verify!)
  const evaluateAsset = (input: {
    assetKind: "bank" | "insurance" | "investment" | "property";
    assetId: string;
    institutionName: string;
    assetType: string;
    maskedIdentifier: string;
    holderName: string;
    lifeAssured?: string;
    accountStatus?: string;
    nomineeName: string;
    nomineeRelation: string;
    nomineeContact?: string;
    nomineeSharePercent?: number;
    appointeeName?: string;
    appointeeRelation?: string;
    appointeeContact?: string;
    explicitStatus?: NomineeStatusLabel;
    explicitEvidenceDocId?: string | null;
    institutionVerifiedFlag: boolean;
    lastVerifiedDate?: string;
    expiryDate?: string;
    notes?: string;
    updatedAt: string;
    missingCoreFields: string[];
  }): UnifiedNomineeAssetRow => {
    const linkedDocs = documents.filter(
      (d) => d.linkedAssetKind === input.assetKind && d.linkedAssetId === input.assetId
    );
    const nomEvidenceDocs = linkedDocs.filter(
      (d) =>
        d.docCategory === "Nomination Acknowledgement" ||
        d.id === input.explicitEvidenceDocId ||
        /nominee|nomination/i.test(d.originalName) ||
        /nominee|nomination/i.test(d.notes)
    );

    const assetMappings = mappings
      .filter((m) => m.assetKind === input.assetKind && m.assetId === input.assetId)
      .map((m) => {
        const nom = nominees.find((n) => n.id === m.nomineeId);
        return {
          mappingId: m.id,
          nomineeId: m.nomineeId,
          fullName: nom?.fullName || "Unknown Nominee",
          relationship: nom?.relationship || "",
          contactInfo: nom?.contactInfo || "",
          sharePercent: m.sharePercent,
          isMinor: Boolean(nom?.isMinor),
          appointeeName: m.appointeeName || nom?.guardianNote || "",
          institutionVerified: m.institutionVerified,
          nominationDate: m.nominationDate,
          statusNote: m.statusNote,
        };
      });

    const inlineName = input.nomineeName.trim();
    const effectiveName = inlineName || assetMappings.map((m) => m.fullName).join(", ");
    const effectiveRelation = input.nomineeRelation.trim() || assetMappings.map((m) => m.relationship).filter(Boolean).join(", ");
    const effectiveContact = (input.nomineeContact || "").trim() || assetMappings.map((m) => m.contactInfo).filter(Boolean).join(", ");
    const effectiveShare = assetMappings.length > 0
      ? assetMappings.reduce((sum, m) => sum + (Number.isFinite(m.sharePercent) ? m.sharePercent : 0), 0)
      : input.nomineeSharePercent ?? null;

    const isMinorNominee = assetMappings.some((m) => m.isMinor) ||
      nominees.some((n) => n.isMinor && inlineName && normalizeName(n.fullName) === normalizeName(inlineName));

    const effectiveAppointee = (input.appointeeName || "").trim() ||
      assetMappings.map((m) => m.appointeeName).filter(Boolean).join(", ");

    // Detect conflicts rigorously
    const conflictReasons: string[] = [];
    if (inlineName && assetMappings.length === 1) {
      if (normalizeName(inlineName) !== normalizeName(assetMappings[0].fullName)) {
        conflictReasons.push(
          `Asset record lists nominee "${inlineName}", while the nominee mapping lists "${assetMappings[0].fullName}".`
        );
      }
    }
    if (assetMappings.length > 1) {
      const totalShare = Math.round(assetMappings.reduce((sum, m) => sum + m.sharePercent, 0) * 100) / 100;
      if (Math.abs(totalShare - 100) > 0.01) {
        conflictReasons.push(
          `Multiple nominee shares total ${totalShare}% instead of 100%. Verify official institution allocation.`
        );
      }
    }
    if (assetMappings.length === 1 && inlineName && assetMappings[0].sharePercent < 100 && input.nomineeSharePercent === 100) {
      conflictReasons.push("Nominee share percentage differs between the asset record and nominee mapping.");
    }
    // Check if two linked nomination acknowledgement docs contain conflicting notes
    if (nomEvidenceDocs.length >= 2) {
      const uniqueNotes = new Set(
        nomEvidenceDocs
          .map((d) => d.notes.trim().toLowerCase())
          .filter((n) => n.length > 0 && /nominee|conflict|mismatch|different/i.test(n))
      );
      if (uniqueNotes.size >= 2 || nomEvidenceDocs.some((d) => /conflict|mismatch/i.test(d.notes))) {
        conflictReasons.push("Supporting nomination documents appear to show inconsistent nominee notes. Confirm directly with the institution.");
      }
    }
    if (input.notes && /conflict|mismatch/i.test(input.notes)) {
      conflictReasons.push(`Note flagged a possible nominee discrepancy: "${input.notes.slice(0, 120)}".`);
    }
    // Check linked discovery conflicts referencing this institution
    const instLower = input.institutionName.trim().toLowerCase();
    if (instLower) {
      for (const txt of discoveryConflictInstitutions) {
        if (txt.includes(instLower)) {
          conflictReasons.push("A deceased-person discovery scan flagged a nominee conflict mentioning this institution.");
          break;
        }
      }
    }
    if (input.explicitStatus === "Conflict Detected" && conflictReasons.length === 0) {
      conflictReasons.push("Marked as Conflict Detected pending reconciliation with the institution.");
    }

    const hasConflict = conflictReasons.length > 0;
    const hasNominee = Boolean(effectiveName);
    const hasEvidence = nomEvidenceDocs.length > 0;
    const mappingVerified = assetMappings.length > 0 && assetMappings.every((m) => m.institutionVerified === "Verified");
    const userMarkedVerified =
      input.explicitStatus === "Verified" || input.institutionVerifiedFlag || mappingVerified;

    let statusLabel: NomineeStatusLabel;
    let statusReason: string;

    if (hasConflict) {
      statusLabel = "Conflict Detected";
      statusReason = conflictReasons[0];
    } else if (!hasNominee) {
      statusLabel = "Missing";
      statusReason = "No nominee details have been recorded for this asset yet.";
    } else if (userMarkedVerified && hasEvidence && (input.lastVerifiedDate || input.explicitStatus === "Verified")) {
      statusLabel = "Verified";
      statusReason = "Supporting nomination evidence is uploaded and marked checked.";
    } else if (input.explicitStatus === "Institution Confirmation Required" || input.accountStatus === "Dormant" || input.accountStatus === "Closed") {
      statusLabel = "Institution Confirmation Required";
      statusReason = input.accountStatus === "Dormant" || input.accountStatus === "Closed"
        ? `Account is marked ${input.accountStatus}. Confirm current nomination status directly with the institution.`
        : "Direct confirmation with the financial institution is required to verify current nomination records.";
    } else if (input.explicitStatus === "Pending Verification" || hasEvidence || assetMappings.some((m) => m.institutionVerified === "Pending")) {
      statusLabel = "Pending Verification";
      statusReason = hasEvidence
        ? "Nomination evidence is uploaded, but verification check has not yet been confirmed."
        : "Nominee confirmation is pending supporting evidence or institution review.";
    } else {
      statusLabel = "Recorded";
      statusReason = "Nominee details were entered by the user, but no supporting nomination evidence has been checked yet.";
    }

    const missingFields: string[] = [...input.missingCoreFields];
    if (hasNominee) {
      if (!effectiveRelation) missingFields.push("Nominee relationship");
      if (!effectiveContact) missingFields.push("Nominee contact details");
      if (isMinorNominee && !effectiveAppointee) missingFields.push("Appointee / guardian details for minor nominee");
      if (!hasEvidence) missingFields.push("Nomination acknowledgement document");
    }

    const assetHistoryCount = historyLog.filter(
      (h) => h.assetKind === input.assetKind && h.assetId === input.assetId
    ).length;

    return {
      assetKind: input.assetKind,
      assetId: input.assetId,
      institutionName: input.institutionName,
      assetType: input.assetType,
      maskedIdentifier: input.maskedIdentifier,
      holderName: input.holderName || profile?.fullLegalName || "",
      lifeAssured: input.lifeAssured || "",
      accountStatus: input.accountStatus || "Active",
      nomineeName: effectiveName,
      nomineeRelation: effectiveRelation,
      nomineeContact: effectiveContact,
      nomineeSharePercent: effectiveShare !== null ? Math.round(effectiveShare * 100) / 100 : null,
      isMinorNominee,
      appointeeName: effectiveAppointee,
      appointeeRelation: input.appointeeRelation || "",
      appointeeContact: input.appointeeContact || "",
      mappedNominees: assetMappings,
      statusLabel,
      statusReason,
      hasConflict,
      conflictDetails: conflictReasons.join(" "),
      missingFields,
      linkedDocuments: linkedDocs.map(sanitizeVaultDocRef),
      nominationEvidenceDocs: nomEvidenceDocs.map(sanitizeVaultDocRef),
      expiryDate: input.expiryDate || "",
      expiryState: isExpiredOrExpiring(input.expiryDate, 30),
      lastVerificationDate: input.lastVerifiedDate || "",
      historyCount: assetHistoryCount,
      updatedAt: input.updatedAt,
    };
  };

  const nomineeRows: UnifiedNomineeAssetRow[] = [
    ...banks.map((b) => {
      const missing: string[] = [];
      if (!b.accountNumberLast4) missing.push("Account identifier");
      if (!b.accountHolder && !profile?.fullLegalName) missing.push("Account holder name");
      if (!b.branch) missing.push("Branch name");
      return evaluateAsset({
        assetKind: "bank",
        assetId: b.id,
        institutionName: b.bankName,
        assetType: b.accountType,
        maskedIdentifier: b.accountNumberMasked || "Not provided",
        holderName: b.accountHolder || b.jointHolder || profile?.fullLegalName || "",
        accountStatus: b.status,
        nomineeName: b.nomineeName,
        nomineeRelation: b.nomineeRelation,
        nomineeContact: b.nomineeContact,
        nomineeSharePercent: b.nomineeSharePercent,
        appointeeName: b.appointeeName,
        appointeeRelation: b.appointeeRelation,
        appointeeContact: b.appointeeContact,
        explicitStatus: b.nominationRegStatus,
        explicitEvidenceDocId: b.nominationEvidenceDocId,
        institutionVerifiedFlag: b.institutionVerified,
        lastVerifiedDate: b.lastNomineeVerifiedDate,
        notes: b.notes,
        updatedAt: b.updatedAt,
        missingCoreFields: missing,
      });
    }),
    ...policies.map((p) => {
      const missing: string[] = [];
      if (!p.policyNumber) missing.push("Policy number");
      if (!p.policyholder) missing.push("Policyholder name");
      if (!p.insuredPerson) missing.push("Life assured");
      if (!p.expiryDate) missing.push("Policy expiry / maturity date");
      return evaluateAsset({
        assetKind: "insurance",
        assetId: p.id,
        institutionName: p.company,
        assetType: p.policyType,
        maskedIdentifier: maskReference(p.policyNumber),
        holderName: p.policyholder || profile?.fullLegalName || "",
        lifeAssured: p.insuredPerson || "",
        nomineeName: p.nomineeName,
        nomineeRelation: p.nomineeRelation,
        nomineeContact: p.nomineeContact,
        nomineeSharePercent: p.nomineeSharePercent,
        appointeeName: p.appointeeName,
        appointeeRelation: p.appointeeRelation,
        appointeeContact: p.appointeeContact,
        explicitStatus: p.nominationRegStatus,
        explicitEvidenceDocId: p.nominationEvidenceDocId,
        institutionVerifiedFlag: p.institutionVerified,
        lastVerifiedDate: p.lastNomineeVerifiedDate,
        expiryDate: p.expiryDate,
        notes: p.notes,
        updatedAt: p.updatedAt,
        missingCoreFields: missing,
      });
    }),
    ...investments.map((i) => {
      const missing: string[] = [];
      if (!i.accountReference) missing.push("Account / folio reference");
      if (!i.holderName && !profile?.fullLegalName) missing.push("Account holder name");
      return evaluateAsset({
        assetKind: "investment",
        assetId: i.id,
        institutionName: i.institution,
        assetType: i.investmentType,
        maskedIdentifier: maskReference(i.accountReference),
        holderName: i.holderName || profile?.fullLegalName || "",
        nomineeName: i.nomineeName,
        nomineeRelation: i.nomineeRelation,
        nomineeContact: i.nomineeContact,
        nomineeSharePercent: i.nomineeSharePercent,
        appointeeName: i.appointeeName,
        appointeeRelation: i.appointeeRelation,
        appointeeContact: i.appointeeContact,
        explicitStatus: i.nominationRegStatus,
        explicitEvidenceDocId: i.nominationEvidenceDocId,
        institutionVerifiedFlag: i.institutionVerified,
        lastVerifiedDate: i.lastNomineeVerifiedDate,
        notes: i.notes,
        updatedAt: i.updatedAt,
        missingCoreFields: missing,
      });
    }),
    ...properties.map((pr) => {
      const missing: string[] = [];
      if (!pr.institutionOrLocation) missing.push("Institution or location");
      return evaluateAsset({
        assetKind: "property",
        assetId: pr.id,
        institutionName: pr.title,
        assetType: `${pr.kind} · ${pr.category}`,
        maskedIdentifier: maskReference(pr.reference),
        holderName: pr.coOwnerOrGuarantor || profile?.fullLegalName || "",
        nomineeName: pr.nomineeName,
        nomineeRelation: pr.nomineeRelation || "",
        nomineeContact: pr.nomineeContact,
        nomineeSharePercent: pr.nomineeSharePercent,
        explicitStatus: pr.nominationRegStatus,
        explicitEvidenceDocId: pr.nominationEvidenceDocId,
        institutionVerifiedFlag: pr.institutionVerified,
        lastVerifiedDate: pr.lastNomineeVerifiedDate,
        notes: pr.notes,
        updatedAt: pr.updatedAt,
        missingCoreFields: missing,
      });
    }),
  ];

  // Checklist merge (defaults + saved rows)
  const savedChecklist = (db.readinessChecklists || []).filter((c) => c.familyId === familyId);
  const checklist = DEFAULT_CHECKLIST_BLUEPRINT.map((bp) => {
    const saved = savedChecklist.find((s) => s.itemKey === bp.itemKey);
    return {
      itemKey: bp.itemKey,
      section: bp.section,
      title: bp.title,
      description: bp.description,
      status: (saved?.status ?? "Pending") as ChecklistItemStatus,
      notes: saved?.notes ?? "",
      updatedByName: saved?.updatedByName ?? "",
      updatedAt: saved?.updatedAt ?? "",
    };
  });

  const applicableChecklist = checklist.filter((c) => c.status !== "Not Applicable");
  const completedChecklistCount = applicableChecklist.filter((c) => c.status === "Completed").length;
  const checklistPct = applicableChecklist.length > 0
    ? Math.round((completedChecklistCount / applicableChecklist.length) * 100)
    : 0;

  // Reminders merge (defaults + saved rows)
  const savedReminders = (db.reviewReminders || []).filter((r) => r.familyId === familyId);
  const todayIso = new Date().toISOString().slice(0, 10);
  const reminders = DEFAULT_REMINDERS.map((def) => {
    const saved = savedReminders.find((r) => r.category === def.category);
    const freq = saved?.frequency ?? def.defaultFrequency;
    const enabled = saved ? saved.enabled : false;
    const nextDue = saved?.nextDueDate ?? (enabled ? nextDueForFrequency(freq) : "");
    return {
      category: def.category,
      title: def.title,
      description: def.description,
      frequency: freq,
      enabled,
      nextDueDate: nextDue,
      isDue: Boolean(enabled && freq !== "Off" && nextDue && nextDue <= todayIso),
      lastReviewedAt: saved?.lastReviewedAt ?? null,
      lastNotifiedAt: saved?.lastNotifiedAt ?? null,
      updatedAt: saved?.updatedAt ?? "",
    };
  });

  // Document expiry & missing counts
  const expiredDocs = documents.filter((d) => isExpiredOrExpiring(d.expiryDate, 30) === "expired");
  const expiringDocs = documents.filter((d) => isExpiredOrExpiring(d.expiryDate, 30) === "expiring");
  const expiredPolicies = policies.filter((p) => isExpiredOrExpiring(p.expiryDate, 30) === "expired");
  const assetsMissingDocs = nomineeRows.filter((r) => r.linkedDocuments.length === 0);
  const missingOrExpiredDocCount = assetsMissingDocs.length + expiredDocs.length + expiredPolicies.length;

  // Nominee counts
  const assetsWithoutNominees = nomineeRows.filter((r) => r.statusLabel === "Missing");
  const nomineesAwaitingVerification = nomineeRows.filter(
    (r) =>
      r.statusLabel === "Recorded" ||
      r.statusLabel === "Pending Verification" ||
      r.statusLabel === "Institution Confirmation Required" ||
      r.statusLabel === "Conflict Detected"
  );
  const verifiedNomineesCount = nomineeRows.filter((r) => r.statusLabel === "Verified").length;
  const conflictsCount = nomineeRows.filter((r) => r.statusLabel === "Conflict Detected").length;

  // Count distinct nominee records (directory + unique inline names)
  const uniqueNomineeNames = new Set<string>();
  nominees.forEach((n) => {
    if (n.fullName.trim()) uniqueNomineeNames.add(normalizeName(n.fullName));
  });
  nomineeRows.forEach((r) => {
    if (r.nomineeName.trim()) {
      r.nomineeName.split(",").forEach((part) => {
        const clean = normalizeName(part);
        if (clean) uniqueNomineeNames.add(clean);
      });
    }
  });

  // ---------------- MODULE 3: RECOMMENDATIONS ----------------
  const recommendations: ReadinessRecommendation[] = [];

  if (banks.length === 0) {
    recommendations.push({
      id: "rec_no_banks",
      priority: "High Priority",
      category: "Asset Coverage",
      whatNeedsAttention: "No bank accounts have been recorded in the Family Financial Vault.",
      whyImportant: "Bank accounts are typically the first accounts families need to locate and coordinate claims for during an emergency.",
      whatToDo: "Add each active, joint, and dormant savings or current account with its masked account number and nominee details.",
      documentsNeeded: ["Recent bank statement or passbook front page", "Nomination acknowledgement if available"],
      whereToContactOrVerify: "Check your bank statements or net-banking profile; confirm specific claim requirements with your branch.",
      actionTarget: { section: "vault", tab: "banks", label: "Add Bank Account" },
    });
  }

  if (policies.length === 0) {
    recommendations.push({
      id: "rec_no_insurance",
      priority: "Medium Priority",
      category: "Asset Coverage",
      whatNeedsAttention: "No insurance policies are recorded yet.",
      whyImportant: "Families frequently miss life, term, or health insurance policies when policy details are not recorded in advance.",
      whatToDo: "Add all known life, term, health, or accidental insurance policies along with nominee and appointee details.",
      documentsNeeded: ["Insurance policy schedule", "Latest premium receipt or endorsement"],
      whereToContactOrVerify: "Check insurer portals, email receipts, or ask your insurance advisor to confirm current policy details.",
      actionTarget: { section: "vault", tab: "insurance", label: "Add Insurance Policy" },
    });
  }

  // Per-asset recommendations
  nomineeRows.forEach((row) => {
    if (row.statusLabel === "Conflict Detected") {
      recommendations.push({
        id: `rec_conflict_${row.assetKind}_${row.assetId}`,
        priority: "High Priority",
        category: "Nominee Conflict",
        whatNeedsAttention: `Conflicting nominee details detected for ${row.institutionName} (${row.assetType}).`,
        whyImportant: "Inconsistent nominee names or share percentages across records can delay payouts and create disputes among family members.",
        whatToDo: `${row.conflictDetails} Cross-check the latest official institution record and update this entry with supporting evidence.`,
        documentsNeeded: ["Latest institution nomination acknowledgement", "Account or policy endorsement copy"],
        whereToContactOrVerify: `Contact ${row.institutionName} directly to confirm the official registered nomination record. Requirements vary by institution.`,
        actionTarget: { section: "readiness", tab: "nominees", assetKind: row.assetKind, assetId: row.assetId, label: "Review Conflict" },
      });
    } else if (row.statusLabel === "Missing") {
      const isIns = row.assetKind === "insurance";
      const isBank = row.assetKind === "bank";
      recommendations.push({
        id: `rec_nom_missing_${row.assetKind}_${row.assetId}`,
        priority: "High Priority",
        category: "Missing Nominee",
        whatNeedsAttention: `No nominee recorded for ${row.institutionName} (${row.assetType}, ${row.maskedIdentifier}).`,
        whyImportant: "Without a registered nominee, families may face longer legal heir or succession verification steps before accessing funds.",
        whatToDo: isBank
          ? "Contact your bank branch or use its official online portal to ask about registering a nominee, then record the nominee and acknowledgement here."
          : isIns
          ? "Contact your insurer to verify or update the policy nomination, then add the policy document and nominee details here."
          : "Confirm the applicable nomination process with the institution or registrar, then update this asset's nominee details.",
        documentsNeeded: ["Institution-specific nomination form", "Nominee identity details (as required by institution)"],
        whereToContactOrVerify: `Contact ${row.institutionName} directly to confirm their current nomination procedure and accepted forms.`,
        actionTarget: { section: "readiness", tab: "nominees", assetKind: row.assetKind, assetId: row.assetId, label: "Add Nominee" },
      });
    } else if (row.statusLabel === "Recorded") {
      recommendations.push({
        id: `rec_nom_evidence_${row.assetKind}_${row.assetId}`,
        priority: "Medium Priority",
        category: "Nominee Verification",
        whatNeedsAttention: `Nominee "${row.nomineeName}" is recorded for ${row.institutionName}, but no nomination acknowledgement is uploaded.`,
        whyImportant: "Manually entered details are not proof of registration. Institutions rely solely on their official nomination record.",
        whatToDo: "Upload a nomination acknowledgement, updated passbook page, or policy schedule showing the nominee name, then mark it verified once checked.",
        documentsNeeded: ["Nomination acknowledgement receipt, passbook nomination page, or policy schedule"],
        whereToContactOrVerify: `Download from ${row.institutionName}'s official portal or request a written confirmation from your branch or advisor.`,
        actionTarget: { section: "vault", tab: "documents", assetKind: row.assetKind, assetId: row.assetId, label: "Upload Evidence" },
      });
    } else if (row.statusLabel === "Pending Verification" || row.statusLabel === "Institution Confirmation Required") {
      recommendations.push({
        id: `rec_nom_confirm_${row.assetKind}_${row.assetId}`,
        priority: "Medium Priority",
        category: "Nominee Verification",
        whatNeedsAttention: `${row.institutionName} (${row.assetType}) requires nomination verification.`,
        whyImportant: "Confirming your nomination matches the institution's live record prevents surprises during a claim.",
        whatToDo: row.statusLabel === "Institution Confirmation Required"
          ? `Contact ${row.institutionName} to confirm whether the nomination on record is still active, then log the verification date here.`
          : "Review the uploaded nomination evidence document and confirm that names, relationships, and shares match accurately.",
        documentsNeeded: ["Uploaded nomination acknowledgement or latest institution confirmation"],
        whereToContactOrVerify: `Verify directly with ${row.institutionName}. Specific verification rules differ by institution.`,
        actionTarget: { section: "readiness", tab: "nominees", assetKind: row.assetKind, assetId: row.assetId, label: "Verify Nominee" },
      });
    }

    if (row.isMinorNominee && !row.appointeeName) {
      recommendations.push({
        id: `rec_minor_app_${row.assetKind}_${row.assetId}`,
        priority: "High Priority",
        category: "Minor Nominee",
        whatNeedsAttention: `Minor nominee recorded on ${row.institutionName} without appointee/guardian details.`,
        whyImportant: "Institutions typically require a designated appointee or legal guardian to receive benefits on behalf of a minor nominee.",
        whatToDo: "Add the appointee or legal guardian's full name, relationship, and contact details for this asset.",
        documentsNeeded: ["Appointee nomination record / guardianship proof if applicable"],
        whereToContactOrVerify: `Confirm appointee requirements directly with ${row.institutionName}.`,
        actionTarget: { section: "readiness", tab: "nominees", assetKind: row.assetKind, assetId: row.assetId, label: "Add Appointee" },
      });
    }

    if (row.missingFields.some((f) => f !== "Nomination acknowledgement document")) {
      const otherMissing = row.missingFields.filter((f) => f !== "Nomination acknowledgement document");
      recommendations.push({
        id: `rec_incomplete_${row.assetKind}_${row.assetId}`,
        priority: "Low Priority",
        category: "Incomplete Details",
        whatNeedsAttention: `Incomplete information on ${row.institutionName} (${row.assetType}).`,
        whyImportant: "Complete records help family members contact the right branch or advisor without guesswork.",
        whatToDo: `Add the following missing fields: ${otherMissing.join(", ")}.`,
        documentsNeeded: ["Latest statement, policy copy, or nominee contact details"],
        whereToContactOrVerify: `Review your existing records for ${row.institutionName} or contact them if a field is unavailable.`,
        actionTarget: {
          section: row.assetKind === "bank" ? "vault" : row.assetKind === "insurance" ? "vault" : row.assetKind === "investment" ? "vault" : "vault",
          tab: row.assetKind === "bank" ? "banks" : row.assetKind === "insurance" ? "insurance" : row.assetKind === "investment" ? "investments" : "properties",
          assetKind: row.assetKind,
          assetId: row.assetId,
          label: "Complete Record",
        },
      });
    }
  });

  // Expired / expiring documents & policies
  [...expiredDocs, ...expiringDocs].forEach((d) => {
    const expired = isExpiredOrExpiring(d.expiryDate, 30) === "expired";
    recommendations.push({
      id: `rec_doc_exp_${d.id}`,
      priority: expired ? "High Priority" : "Medium Priority",
      category: expired ? "Expired Document" : "Expiring Document",
      whatNeedsAttention: `Document "${d.originalName}" ${expired ? "expired" : "is expiring soon"} (${d.expiryDate}).`,
      whyImportant: "Outdated or expired policy/identity documents can slow down verification when a family files a claim.",
      whatToDo: "Obtain an updated copy or renewal document and upload it to the Document Vault with the new expiry date.",
      documentsNeeded: [`Renewed or updated ${d.docCategory}`],
      whereToContactOrVerify: "Contact the issuing institution to request an updated copy.",
      actionTarget: { section: "vault", tab: "documents", label: "Update Document" },
    });
  });

  expiredPolicies.forEach((p) => {
    recommendations.push({
      id: `rec_pol_exp_${p.id}`,
      priority: "High Priority",
      category: "Expired Policy",
      whatNeedsAttention: `${p.company} (${p.policyType}) shows an expiry date of ${p.expiryDate}.`,
      whyImportant: "An expired policy may no longer provide coverage unless it has been renewed or converted.",
      whatToDo: "Confirm whether this policy has been renewed, matured, or lapsed, and update the policy schedule and expiry date.",
      documentsNeeded: ["Renewal certificate or maturity/closure statement"],
      whereToContactOrVerify: `Confirm current status directly with ${p.company}.`,
      actionTarget: { section: "vault", tab: "insurance", label: "Review Policy" },
    });
  });

  // Family contact & instructions
  const hasOtherMember = activeMembers.length > 1;
  if (!hasOtherMember) {
    recommendations.push({
      id: "rec_no_family_member",
      priority: "Medium Priority",
      category: "Family Preparedness",
      whatNeedsAttention: "No authorized family member has joined your family group yet.",
      whyImportant: "Adding at least one trusted relative ensures someone can locate records and coordinate claims if needed.",
      whatToDo: "Invite a trusted spouse, adult child, or relative and assign appropriate read-only or coordination permissions.",
      documentsNeeded: ["Family member's email address"],
      whereToContactOrVerify: "Manage trusted members inside Family Members and Access & Permissions.",
      actionTarget: { section: "members", tab: "members", label: "Invite Family Member" },
    });
  }

  if (!instructions?.contactFirstName?.trim() && !family?.emergencyContactName?.trim()) {
    recommendations.push({
      id: "rec_no_em_contact",
      priority: "Medium Priority",
      category: "Family Preparedness",
      whatNeedsAttention: "No primary emergency contact is recorded in Important Instructions.",
      whyImportant: "Clear emergency contact instructions prevent confusion during an urgent family situation.",
      whatToDo: "Record who should be contacted first, their relationship, phone number, and where physical documents are stored.",
      documentsNeeded: ["None — personal instructions only (never store passwords or PINs)"],
      whereToContactOrVerify: "Update inside My Financial Vault → Instructions.",
      actionTarget: { section: "vault", tab: "instructions", label: "Add Instructions" },
    });
  }

  const dueReminders = reminders.filter((r) => r.isDue);
  if (dueReminders.length > 0) {
    recommendations.push({
      id: "rec_due_reminders",
      priority: "Low Priority",
      category: "Periodic Review",
      whatNeedsAttention: `${dueReminders.length} scheduled review reminder${dueReminders.length > 1 ? "s are" : " is"} due.`,
      whyImportant: "Periodic checks keep nominee names, renewed policies, and contact info accurate over time.",
      whatToDo: `Review: ${dueReminders.map((r) => r.title).join(", ")}.`,
      documentsNeeded: ["Latest statements if any asset or nominee changed"],
      whereToContactOrVerify: "Review and mark complete under Review My Information.",
      actionTarget: { section: "readiness", tab: "reminders", label: "Review Now" },
    });
  }

  // Sort High -> Medium -> Low
  const prioRank: Record<ReadinessRecommendation["priority"], number> = {
    "High Priority": 0,
    "Medium Priority": 1,
    "Low Priority": 2,
  };
  recommendations.sort((a, b) => prioRank[a.priority] - prioRank[b.priority]);

  // ---------------- MODULE 1: DYNAMIC MULTI-FACTOR READINESS % ----------------
  // Never show 100% simply because documents have been uploaded!
  const assetTotal = nomineeRows.length;
  const assetCoverageScore =
    (banks.length > 0 ? 7 : 0) +
    (policies.length > 0 ? 7 : 0) +
    (investments.length > 0 ? 6 : 0); // max 20

  const nomineeCoverageScore = assetTotal > 0
    ? Math.round(((assetTotal - assetsWithoutNominees.length) / assetTotal) * 25)
    : 0; // max 25

  const nomineeEvidenceScore = assetTotal > 0
    ? Math.round((verifiedNomineesCount / assetTotal) * 20)
    : 0; // max 20 (requires uploaded evidence AND explicit verification check!)

  const docSupportScore = assetTotal > 0
    ? Math.max(
        0,
        Math.round(((assetTotal - assetsMissingDocs.length) / assetTotal) * 15) -
          (expiredDocs.length + expiredPolicies.length > 0 ? 5 : 0)
      )
    : 0; // max 15

  const conflictFreeScore = assetTotal > 0
    ? conflictsCount === 0 ? 10 : Math.max(0, 10 - conflictsCount * 4)
    : 0; // max 10

  const prepScore = Math.round(
    (checklistPct / 100) * 6 +
    (instructions?.contactFirstName?.trim() || family?.emergencyContactName?.trim() ? 2 : 0) +
    (hasOtherMember ? 2 : 0)
  ); // max 10

  const overallReadinessPct = Math.min(
    100,
    Math.max(
      0,
      assetCoverageScore +
        nomineeCoverageScore +
        nomineeEvidenceScore +
        docSupportScore +
        conflictFreeScore +
        prepScore
    )
  );

  const totalAssetsRecorded = nomineeRows.length + legacyAssets.length;

  return {
    familyId,
    familyName: family?.familyName ?? "Family Group",
    canEdit,
    generatedAt: new Date().toISOString(),
    metrics: {
      totalFinancialAssets: totalAssetsRecorded,
      totalBankAccounts: banks.length,
      totalInsurancePolicies: policies.length,
      totalInvestmentAccounts: investments.length,
      totalPropertiesLiabilities: properties.length,
      totalLegacyAssets: legacyAssets.length,
      totalNomineesRecorded: uniqueNomineeNames.size,
      assetsWithoutNominees: assetsWithoutNominees.length,
      nomineesAwaitingVerification: nomineesAwaitingVerification.length,
      verifiedNominees: verifiedNomineesCount,
      conflictsDetected: conflictsCount,
      missingOrExpiredDocuments: missingOrExpiredDocCount,
      pendingRecommendedActions: recommendations.length,
      overallReadinessPct,
      checklistCompleted: completedChecklistCount,
      checklistApplicable: applicableChecklist.length,
      checklistPct,
      dueRemindersCount: dueReminders.length,
    },
    scoreBreakdown: [
      { label: "Asset Categories Covered", score: assetCoverageScore, max: 20 },
      { label: "Nominees Recorded", score: nomineeCoverageScore, max: 25 },
      { label: "Nomination Evidence Verified", score: nomineeEvidenceScore, max: 20 },
      { label: "Supporting & Current Documents", score: docSupportScore, max: 15 },
      { label: "Conflict-Free Records", score: conflictFreeScore, max: 10 },
      { label: "Family Preparedness & Checklist", score: prepScore, max: 10 },
    ],
    nomineeRows,
    recommendations,
    checklist,
    reminders,
    nomineeHistory: historyLog.slice(0, 120),
    availableDocuments: documents.map(sanitizeVaultDocRef),
    externalDeliveryNotice:
      "In-app notifications are active for review reminders. External email (SMTP) and SMS delivery are not configured — no external messages are sent.",
  };
}

function buildEmergencyGuideData(db: DatabaseSchema, familyId: string, userId: string) {
  const readiness = computeReadinessBundle(db, familyId, userId);
  const family = db.families.find((f) => f.id === familyId);
  const instructions = db.vaultInstructions.find((i) => i.familyId === familyId) ?? null;
  const members = db.familyMembers.filter((m) => m.familyId === familyId && m.status === "Active");
  const documents = db.vaultDocuments.filter((d) => d.familyId === familyId);

  return {
    familyId,
    familyName: family?.familyName ?? "Family Group",
    generatedAt: new Date().toISOString(),
    privacyNotice:
      "All account numbers, policy numbers, PAN, and Aadhaar identifiers are masked. Passwords, OTPs, PINs, and credentials are never stored or included. This guide is never shared automatically without authorization.",
    readinessPct: readiness.metrics.overallReadinessPct,
    summaryMetrics: {
      totalFinancialAssets: readiness.metrics.totalFinancialAssets,
      totalNomineesRecorded: readiness.metrics.totalNomineesRecorded,
      assetsWithoutNominees: readiness.metrics.assetsWithoutNominees,
      nomineesAwaitingVerification: readiness.metrics.nomineesAwaitingVerification,
      missingOrExpiredDocuments: readiness.metrics.missingOrExpiredDocuments,
    },
    assets: readiness.nomineeRows.map((row) => ({
      assetKind: row.assetKind,
      assetId: row.assetId,
      institutionName: maskSensitiveInText(row.institutionName),
      assetType: row.assetType,
      maskedIdentifier: row.maskedIdentifier,
      holderName: row.holderName,
      nomineeName: row.nomineeName || "Not recorded",
      nomineeRelation: row.nomineeRelation || "—",
      nomineeSharePercent: row.nomineeSharePercent,
      appointeeName: row.appointeeName || "",
      statusLabel: row.statusLabel,
      documentLocations:
        row.linkedDocuments.length > 0
          ? row.linkedDocuments.map((d) => `${d.docCategory}: ${d.originalName}`)
          : ["No document linked in vault yet"],
    })),
    vaultDocumentIndex: documents.map((d) => ({
      docCategory: d.docCategory,
      originalName: d.originalName,
      linkedAssetLabel: d.linkedAssetLabel || "General Vault",
      expiryDate: d.expiryDate || "",
    })),
    authorizedFamilyContacts: members.map((m) => ({
      fullName: m.fullName,
      relationship: m.relationship,
      role: m.role,
      email: m.email,
      mobileNumber: m.mobileNumber,
    })),
    instructions: {
      contactFirstName: instructions?.contactFirstName || family?.emergencyContactName || "Not specified",
      contactFirstRelation: instructions?.contactFirstRelation || "—",
      contactFirstPhone: instructions?.contactFirstPhone || family?.emergencyContactPhone || "—",
      contactFirstEmail: instructions?.contactFirstEmail || "—",
      originalDocumentsLocation: instructions?.originalDocumentsLocation || family?.emergencyNotes || "Not specified",
      claimCoordinatorName: instructions?.claimCoordinatorName || "Not specified",
      claimCoordinatorContact: instructions?.claimCoordinatorContact || "—",
      hasWill: instructions?.hasWill || "No",
      willLocation: instructions?.willLocation || "—",
      executorName: instructions?.executorName || "—",
      executorContact: instructions?.executorContact || "—",
      minorGuardianName: instructions?.minorGuardianName || "—",
      minorGuardianContact: instructions?.minorGuardianContact || "—",
      additionalNotes: maskSensitiveInText(instructions?.additionalNotes || ""),
    },
    recommendedNextSteps: readiness.recommendations.slice(0, 12).map((r) => ({
      priority: r.priority,
      whatNeedsAttention: r.whatNeedsAttention,
      whatToDo: r.whatToDo,
      whereToContactOrVerify: r.whereToContactOrVerify,
    })),
  };
}

// ---------------- ROUTE REGISTRATION ----------------

export function registerReadinessRoutes(app: Express): void {
  // 1. Full Readiness & Nominee Management Centre payload
  app.get("/api/readiness/:familyId", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkView(req, res, familyId)) return;
    const db = readDb();
    return res.json(computeReadinessBundle(db, familyId, req.user!.id));
  });

  // 2. Direct Nominee Update / Verification on any Financial Asset (preserves history!)
  app.put("/api/readiness/:familyId/asset-nominee", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkEdit(req, res, familyId)) return;
    const b = req.body ?? {};
    const assetKind = String(b.assetKind || "");
    const assetId = String(b.assetId || "");
    if (!["bank", "insurance", "investment", "property"].includes(assetKind) || !assetId) {
      return res.status(400).json({ error: "Valid assetKind and assetId are required." });
    }

    const shareRaw = b.nomineeSharePercent;
    let parsedShare: number | undefined;
    if (shareRaw !== undefined && shareRaw !== null && shareRaw !== "") {
      const n = Number(shareRaw);
      if (!Number.isFinite(n) || n <= 0 || n > 100) {
        return res.status(400).json({ error: "Nominee share percentage must be between 1 and 100." });
      }
      parsedShare = Math.round(n * 100) / 100;
    }

    const requestedStatus: NomineeStatusLabel | undefined = VALID_NOMINEE_STATUSES.includes(b.nominationRegStatus)
      ? b.nominationRegStatus
      : undefined;

    const result = mutateDb((db) => {
      const asset =
        assetKind === "bank"
          ? db.bankAccounts.find((x) => x.id === assetId && x.familyId === familyId)
          : assetKind === "insurance"
          ? db.insurancePolicies.find((x) => x.id === assetId && x.familyId === familyId)
          : assetKind === "investment"
          ? db.investments.find((x) => x.id === assetId && x.familyId === familyId)
          : db.propertyLiabilities.find((x) => x.id === assetId && x.familyId === familyId);

      if (!asset) return { status: 404 as const, error: "Asset record not found in this family vault." };

      const evidenceDocId = typeof b.nominationEvidenceDocId === "string" && b.nominationEvidenceDocId.trim()
        ? b.nominationEvidenceDocId.trim()
        : asset.nominationEvidenceDocId ?? null;

      if (evidenceDocId) {
        const doc = db.vaultDocuments.find((d) => d.id === evidenceDocId && d.familyId === familyId);
        if (!doc) {
          return { status: 400 as const, error: "Selected nomination evidence document does not belong to this family vault." };
        }
      }

      // Check linked evidence docs on this asset
      const hasAnyEvidence = Boolean(
        evidenceDocId ||
          db.vaultDocuments.some(
            (d) =>
              d.familyId === familyId &&
              d.linkedAssetKind === assetKind &&
              d.linkedAssetId === assetId &&
              (d.docCategory === "Nomination Acknowledgement" || /nominee|nomination/i.test(d.originalName))
          )
      );

      // CRITICAL: Never allow marking a nominee Verified without supporting evidence!
      if ((requestedStatus === "Verified" || b.institutionVerified === true) && !hasAnyEvidence) {
        return {
          status: 400 as const,
          error:
            "A nominee cannot be marked Verified until a supporting nomination acknowledgement document is uploaded and linked to this asset.",
        };
      }

      const previousSnapshot: Record<string, string | number | boolean | null> = {
        nomineeName: asset.nomineeName || "",
        nomineeRelation: ("nomineeRelation" in asset ? asset.nomineeRelation : "") || "",
        nomineeContact: asset.nomineeContact || "",
        nomineeSharePercent: asset.nomineeSharePercent ?? null,
        nominationRegStatus: asset.nominationRegStatus || (asset.nomineeName ? "Recorded" : "Missing"),
        nominationEvidenceDocId: asset.nominationEvidenceDocId ?? null,
        lastNomineeVerifiedDate: asset.lastNomineeVerifiedDate || "",
      };

      const nextName = typeof b.nomineeName === "string" ? b.nomineeName.trim().slice(0, 120) : asset.nomineeName;
      if (typeof b.nomineeName === "string") asset.nomineeName = nextName;
      if ("nomineeRelation" in asset && typeof b.nomineeRelation === "string") {
        asset.nomineeRelation = b.nomineeRelation.trim().slice(0, 60);
      }
      if (typeof b.nomineeContact === "string") {
        asset.nomineeContact = b.nomineeContact.trim().slice(0, 160);
      }
      if (parsedShare !== undefined) {
        asset.nomineeSharePercent = parsedShare;
      }
      if ("appointeeName" in asset && typeof b.appointeeName === "string") {
        asset.appointeeName = b.appointeeName.trim().slice(0, 120);
      }
      if ("appointeeRelation" in asset && typeof b.appointeeRelation === "string") {
        asset.appointeeRelation = b.appointeeRelation.trim().slice(0, 60);
      }
      if ("appointeeContact" in asset && typeof b.appointeeContact === "string") {
        asset.appointeeContact = b.appointeeContact.trim().slice(0, 160);
      }
      if (evidenceDocId !== undefined) {
        asset.nominationEvidenceDocId = evidenceDocId;
      }

      const finalStatus: NomineeStatusLabel = !nextName.trim()
        ? "Missing"
        : requestedStatus ?? (hasAnyEvidence ? "Pending Verification" : "Recorded");
      asset.nominationRegStatus = finalStatus;
      asset.institutionVerified = finalStatus === "Verified" && hasAnyEvidence;
      if (finalStatus === "Verified") {
        asset.lastNomineeVerifiedDate =
          typeof b.lastNomineeVerifiedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.lastNomineeVerifiedDate)
            ? b.lastNomineeVerifiedDate
            : new Date().toISOString().slice(0, 10);
      }
      asset.updatedAt = new Date().toISOString();

      const assetLabel =
        assetKind === "bank" && "bankName" in asset
          ? `${asset.bankName} (${asset.accountType})`
          : assetKind === "insurance" && "company" in asset
          ? `${asset.company} (${asset.policyType})`
          : assetKind === "investment" && "institution" in asset
          ? `${asset.institution} (${asset.investmentType})`
          : "title" in asset
          ? `${asset.title}`
          : assetId;

      const newSnapshot: Record<string, string | number | boolean | null> = {
        nomineeName: asset.nomineeName || "",
        nomineeRelation: ("nomineeRelation" in asset ? asset.nomineeRelation : "") || "",
        nomineeContact: asset.nomineeContact || "",
        nomineeSharePercent: asset.nomineeSharePercent ?? null,
        nominationRegStatus: finalStatus,
        nominationEvidenceDocId: asset.nominationEvidenceDocId ?? null,
        lastNomineeVerifiedDate: asset.lastNomineeVerifiedDate || "",
      };

      const actionKind =
        !previousSnapshot.nomineeName && newSnapshot.nomineeName
          ? "added"
          : previousSnapshot.nominationRegStatus !== newSnapshot.nominationRegStatus
          ? "verification_changed"
          : previousSnapshot.nominationEvidenceDocId !== newSnapshot.nominationEvidenceDocId
          ? "evidence_linked"
          : "updated";

      pushNomineeHistory(db, {
        familyId,
        assetKind: assetKind as "bank" | "insurance" | "investment" | "property",
        assetId,
        assetLabel,
        action: actionKind,
        previousSnapshot,
        newSnapshot,
        changedByUserId: req.user!.id,
        changedByName: req.user!.fullName,
        reason: typeof b.reason === "string" && b.reason.trim() ? b.reason.trim() : `Updated nominee record (${finalStatus}).`,
      });

      recordAudit(
        db,
        familyId,
        req.user!.id,
        req.user!.fullName,
        "nominee",
        `Nominee ${actionKind.replace("_", " ")}`,
        `${assetLabel}: ${previousSnapshot.nomineeName || "None"} → ${newSnapshot.nomineeName || "None"} (${finalStatus}).`
      );

      return computeReadinessBundle(db, familyId, req.user!.id);
    });

    if ("error" in result) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  });

  // 3. Family Financial Preparation Checklist update (Module 4)
  app.put("/api/readiness/:familyId/checklist/:itemKey", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const itemKey = String(req.params.itemKey);
    if (!checkEdit(req, res, familyId)) return;

    const blueprint = DEFAULT_CHECKLIST_BLUEPRINT.find((bp) => bp.itemKey === itemKey);
    if (!blueprint) {
      return res.status(404).json({ error: "Checklist item not found." });
    }
    const status = req.body?.status;
    if (!VALID_CHECKLIST_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Status must be Pending, Completed, or Not Applicable." });
    }
    const notes = typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0, 400) : "";

    const bundle = mutateDb((db) => {
      if (!db.readinessChecklists) db.readinessChecklists = [];
      const existing = db.readinessChecklists.find(
        (c) => c.familyId === familyId && c.itemKey === itemKey
      );
      const now = new Date().toISOString();
      if (existing) {
        existing.status = status;
        existing.notes = notes || existing.notes;
        existing.updatedByUserId = req.user!.id;
        existing.updatedByName = req.user!.fullName;
        existing.updatedAt = now;
      } else {
        const entry: DbReadinessChecklistItem = {
          id: createId("chk"),
          familyId,
          itemKey,
          section: blueprint.section,
          title: blueprint.title,
          status,
          notes,
          updatedByUserId: req.user!.id,
          updatedByName: req.user!.fullName,
          updatedAt: now,
        };
        db.readinessChecklists.push(entry);
      }
      recordAudit(
        db,
        familyId,
        req.user!.id,
        req.user!.fullName,
        "readiness",
        "Updated preparation checklist",
        `${blueprint.title} → ${status}`
      );
      return computeReadinessBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  // 4. Review Reminders update (Module 6)
  app.put("/api/readiness/:familyId/reminders/:category", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const category = String(req.params.category) as ReminderCategory;
    if (!checkEdit(req, res, familyId)) return;

    const def = DEFAULT_REMINDERS.find((d) => d.category === category);
    if (!def) {
      return res.status(404).json({ error: "Reminder category not found." });
    }
    const frequency = req.body?.frequency as ReminderFrequency;
    if (!VALID_REMINDER_FREQUENCIES.includes(frequency)) {
      return res.status(400).json({ error: "Invalid reminder frequency." });
    }
    const enabled = Boolean(req.body?.enabled) && frequency !== "Off";
    const markReviewed = Boolean(req.body?.markReviewed);
    const requestedDue = typeof req.body?.nextDueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.body.nextDueDate)
      ? req.body.nextDueDate
      : "";

    const bundle = mutateDb((db) => {
      if (!db.reviewReminders) db.reviewReminders = [];
      let rec = db.reviewReminders.find((r) => r.familyId === familyId && r.category === category);
      const now = new Date().toISOString();
      const computedDue = markReviewed || !requestedDue
        ? (enabled ? nextDueForFrequency(frequency) : "")
        : requestedDue;

      if (rec) {
        rec.frequency = frequency;
        rec.enabled = enabled;
        rec.nextDueDate = computedDue;
        if (markReviewed) rec.lastReviewedAt = now;
        rec.updatedByUserId = req.user!.id;
        rec.updatedAt = now;
      } else {
        rec = {
          id: createId("rem"),
          familyId,
          category,
          title: def.title,
          frequency,
          enabled,
          nextDueDate: computedDue,
          lastReviewedAt: markReviewed ? now : null,
          lastNotifiedAt: null,
          updatedByUserId: req.user!.id,
          updatedAt: now,
        };
        db.reviewReminders.push(rec);
      }

      recordAudit(
        db,
        familyId,
        req.user!.id,
        req.user!.fullName,
        "readiness",
        markReviewed ? "Completed scheduled review" : "Updated review reminder",
        `${def.title}: ${enabled ? `${frequency} (next due ${computedDue || "TBD"})` : "Off"}`
      );
      return computeReadinessBundle(db, familyId, req.user!.id);
    });
    return res.json(bundle);
  });

  // 5. Trigger due review reminder notifications using existing in-app notification system (Module 6)
  app.post("/api/readiness/:familyId/reminders/check", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkView(req, res, familyId)) return;

    const outcome = mutateDb((db) => {
      const today = new Date().toISOString().slice(0, 10);
      const due = (db.reviewReminders || []).filter(
        (r) =>
          r.familyId === familyId &&
          r.enabled &&
          r.frequency !== "Off" &&
          r.nextDueDate &&
          r.nextDueDate <= today &&
          (!r.lastNotifiedAt || r.lastNotifiedAt.slice(0, 10) < today)
      );
      const activeUserIds = db.familyMembers
        .filter((m) => m.familyId === familyId && m.status === "Active" && m.userId)
        .map((m) => m.userId!);

      const now = new Date().toISOString();
      due.forEach((r) => {
        activeUserIds.forEach((uid) => {
          db.notifications.unshift({
            id: createId("ntf"),
            userId: uid,
            familyId,
            title: `Review Reminder: ${r.title}`,
            message: `Your ${r.frequency.toLowerCase()} check for "${r.title}" is due (${r.nextDueDate}). Review inside Financial Readiness & Nominees.`,
            type: "info",
            read: false,
            dismissed: false,
            createdAt: now,
          });
        });
        r.lastNotifiedAt = now;
      });
      if (db.notifications.length > 600) {
        db.notifications = db.notifications.slice(0, 600);
      }
      return {
        notificationsSent: due.length,
        bundle: computeReadinessBundle(db, familyId, req.user!.id),
      };
    });
    return res.json(outcome);
  });

  // 6. My Family Emergency Guide JSON (Module 5)
  app.get("/api/readiness/:familyId/emergency-guide", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkView(req, res, familyId)) return;
    const db = readDb();
    return res.json(buildEmergencyGuideData(db, familyId, req.user!.id));
  });

  // 7. My Family Emergency Guide PDF Download — masked identifiers only! (Module 5)
  app.get("/api/readiness/:familyId/emergency-guide.pdf", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    if (!checkView(req, res, familyId)) return;

    const guide = mutateDb((db) => {
      const data = buildEmergencyGuideData(db, familyId, req.user!.id);
      recordAudit(
        db,
        familyId,
        req.user!.id,
        req.user!.fullName,
        "readiness",
        "Downloaded Family Emergency Guide PDF",
        `Generated masked printable summary for "${data.familyName}".`
      );
      return data;
    });

    const safeFile = `${guide.familyName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40)}_Emergency_Guide.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeFile}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");

    const doc = new PDFDocument({ margin: 46, size: "A4" });
    doc.pipe(res);

    doc.fontSize(20).fillColor("#163C2E").text("My Family Emergency Guide");
    doc.moveDown(0.25);
    doc.fontSize(11).fillColor("#384540").text(`${guide.familyName} · Readiness: ${guide.readinessPct}%`);
    doc.fontSize(8.5).fillColor("#5B6963").text(`Generated: ${guide.generatedAt.slice(0, 19).replace("T", " ")} UTC`);
    doc.text(guide.privacyNotice);
    doc.moveDown(0.8);

    // Summary
    doc.fontSize(12.5).fillColor("#14201C").text("Readiness Snapshot");
    doc.moveDown(0.2);
    doc.fontSize(9.5).fillColor("#2B3732");
    doc.text(
      `Assets Recorded: ${guide.summaryMetrics.totalFinancialAssets} | Nominees Recorded: ${guide.summaryMetrics.totalNomineesRecorded} | ` +
      `Assets Without Nominees: ${guide.summaryMetrics.assetsWithoutNominees} | Awaiting Verification: ${guide.summaryMetrics.nomineesAwaitingVerification} | ` +
      `Missing/Expired Docs: ${guide.summaryMetrics.missingOrExpiredDocuments}`
    );
    doc.moveDown(0.8);

    // Financial Assets & Nominees (Masked)
    doc.fontSize(12.5).fillColor("#14201C").text(`Financial Assets & Nominees (${guide.assets.length})`);
    doc.moveDown(0.25);
    if (guide.assets.length === 0) {
      doc.fontSize(9.5).fillColor("#5B6963").text("No financial assets recorded yet.");
    } else {
      guide.assets.forEach((a, idx) => {
        doc.fontSize(10).fillColor("#163C2E").text(
          `${idx + 1}. ${a.institutionName} — ${a.assetType} (${a.maskedIdentifier})`
        );
        doc.fontSize(9).fillColor("#2B3732");
        doc.text(
          `   Holder: ${a.holderName || "—"} | Nominee: ${a.nomineeName} (${a.nomineeRelation})${a.nomineeSharePercent !== null ? ` · ${a.nomineeSharePercent}%` : ""}`
        );
        if (a.appointeeName) doc.text(`   Appointee (Minor Nominee): ${a.appointeeName}`);
        doc.text(`   Nomination Status: ${a.statusLabel}`);
        doc.text(`   Vault Document Location: ${a.documentLocations.join("; ")}`);
        doc.moveDown(0.35);
      });
    }
    doc.moveDown(0.5);

    // Authorized Family Contacts
    doc.fontSize(12.5).fillColor("#14201C").text("Authorized Family Contacts");
    doc.moveDown(0.2);
    doc.fontSize(9).fillColor("#2B3732");
    guide.authorizedFamilyContacts.forEach((m) => {
      doc.text(`• ${m.fullName} — ${m.relationship} (${m.role}) | ${m.email}${m.mobileNumber ? ` | ${m.mobileNumber}` : ""}`);
    });
    doc.moveDown(0.7);

    // Instructions
    doc.fontSize(12.5).fillColor("#14201C").text("Account Holder Instructions");
    doc.moveDown(0.2);
    doc.fontSize(9).fillColor("#2B3732");
    doc.text(`First Contact: ${guide.instructions.contactFirstName} (${guide.instructions.contactFirstRelation}) | ${guide.instructions.contactFirstPhone} | ${guide.instructions.contactFirstEmail}`);
    doc.text(`Physical Records Location: ${guide.instructions.originalDocumentsLocation}`);
    doc.text(`Will Status: ${guide.instructions.hasWill}${guide.instructions.willLocation !== "—" ? ` | Location: ${guide.instructions.willLocation}` : ""}`);
    doc.text(`Executor: ${guide.instructions.executorName} (${guide.instructions.executorContact})`);
    if (guide.instructions.minorGuardianName !== "—") {
      doc.text(`Minor Guardian: ${guide.instructions.minorGuardianName} (${guide.instructions.minorGuardianContact})`);
    }
    if (guide.instructions.additionalNotes) {
      doc.text(`Notes: ${guide.instructions.additionalNotes}`);
    }
    doc.moveDown(0.7);

    // Next steps
    doc.fontSize(12.5).fillColor("#14201C").text("Recommended Next Steps");
    doc.moveDown(0.2);
    doc.fontSize(9).fillColor("#2B3732");
    if (guide.recommendedNextSteps.length === 0) {
      doc.text("No pending actions flagged.");
    } else {
      guide.recommendedNextSteps.forEach((s) => {
        doc.text(`• [${s.priority}] ${s.whatNeedsAttention} — ${s.whatToDo}`);
      });
    }

    doc.moveDown(0.8);
    doc.fontSize(8).fillColor("#5B6963").text(
      "Important Legal Note: A registered nominee is not automatically the sole legal heir or beneficial owner. " +
      "This guide does not determine legal ownership or guarantee claim approval. Always confirm institution-specific requirements directly."
    );
    doc.end();
  });

  // 8. Module 7: Deceased-Person Journey Integration — Preview linked Family Vault assets & nominee statuses
  app.get("/api/discovery/:caseId/vault-preview", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const db = readDb();
    const c = db.discoveryCases.find((x) => x.id === caseId);
    if (!c) return res.status(404).json({ error: "Discovery case not found." });
    if (!canViewCase(c, req.user!.id)) {
      return res.status(403).json({ error: "You are not authorized to access this discovery case." });
    }
    if (!c.familyId) {
      return res.json({
        linkedFamily: false,
        assets: [],
        roleDistinctions: [],
      });
    }
    const membership = getActiveMembership(c.familyId, req.user!.id);
    if (!membership || (!hasPermission(membership, "canViewAssets") && membership.role !== "Primary Account Holder")) {
      return res.status(403).json({
        error: "You do not have permission to view this family's Family Financial Vault records.",
      });
    }

    const readiness = computeReadinessBundle(db, c.familyId, req.user!.id);
    const existingRefs = new Set(
      c.possibleAssets.map((p) => `${p.institutionName.trim().toLowerCase()}|${p.maskedReference.trim().toLowerCase()}`)
    );

    const assets = readiness.nomineeRows.map((row) => ({
      ...row,
      alreadyInPossibleAssets: existingRefs.has(
        `${row.institutionName.trim().toLowerCase()}|${row.maskedIdentifier.trim().toLowerCase()}`
      ),
    }));

    return res.json({
      linkedFamily: true,
      familyName: readiness.familyName,
      assets,
      summary: {
        total: assets.length,
        missingNominee: assets.filter((a) => a.statusLabel === "Missing").length,
        conflictsOrOutdated: assets.filter((a) => a.statusLabel === "Conflict Detected" || a.expiryState === "expired").length,
        verified: assets.filter((a) => a.statusLabel === "Verified").length,
      },
      roleDistinctions: [
        { role: "Registered Nominee", explanation: "Person named with the institution to receive proceeds/custody. Not automatically the sole legal heir or beneficial owner." },
        { role: "Legal Heir", explanation: "Person entitled to inherit the estate under a valid will or applicable succession law." },
        { role: "Claimant", explanation: "Person formally submitting the claim or transmission request to an institution." },
        { role: "Authorized Representative", explanation: "Family member or executor acting on behalf of heirs with proper authority." },
        { role: "Appointee for Minor Nominee", explanation: "Adult designated to receive benefits on behalf of a nominee who is legally a minor." },
      ],
    });
  });

  // 9. Module 7: Confirm & Import selected Family Vault assets into Possible Assets queue
  app.post("/api/discovery/:caseId/import-vault-assets", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const selected: Array<{ assetKind: string; assetId: string }> = Array.isArray(req.body?.assets)
      ? req.body.assets
      : [];
    if (selected.length === 0) {
      return res.status(400).json({ error: "Select at least one vault asset to confirm and import." });
    }

    const mapCategory = (row: UnifiedNomineeAssetRow): string => {
      if (row.assetKind === "bank") return "Bank accounts";
      if (row.assetKind === "insurance") {
        return row.assetType.toLowerCase().includes("health") ? "Health insurance" : "Life insurance";
      }
      if (row.assetKind === "investment") {
        const t = row.assetType.toLowerCase();
        if (t.includes("fixed")) return "Fixed deposits";
        if (t.includes("mutual")) return "Mutual funds";
        if (t.includes("demat") || t.includes("share")) return "Shares and demat accounts";
        if (t.includes("ppf") || t.includes("epf")) return "EPF and PPF";
        if (t.includes("nps") || t.includes("pension")) return "NPS and pension";
        return "Mutual funds";
      }
      return "Property and loans";
    };

    const result = mutateDb((db) => {
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return { status: 404 as const, error: "Discovery case not found." };
      if (!canEditCase(c, req.user!.id)) {
        return { status: 403 as const, error: "You are not authorized to import assets into this case." };
      }
      if (!c.familyId) {
        return { status: 400 as const, error: "This discovery case is not linked to a Family Group." };
      }
      const readiness = computeReadinessBundle(db, c.familyId, req.user!.id);
      const now = new Date().toISOString();
      let importedCount = 0;

      for (const pick of selected.slice(0, 50)) {
        const row = readiness.nomineeRows.find(
          (r) => r.assetKind === pick.assetKind && r.assetId === pick.assetId
        );
        if (!row) continue;

        const alreadyExists = c.possibleAssets.some(
          (p) =>
            p.institutionName.trim().toLowerCase() === row.institutionName.trim().toLowerCase() &&
            p.maskedReference.trim().toLowerCase() === row.maskedIdentifier.trim().toLowerCase()
        );
        if (alreadyExists) continue;

        c.possibleAssets.unshift({
          id: createId("dpa"),
          institutionName: row.institutionName,
          assetCategory: mapCategory(row),
          maskedReference: row.maskedIdentifier,
          sourceDocumentId: row.nominationEvidenceDocs[0]?.id ?? row.linkedDocuments[0]?.id ?? null,
          sourceDocumentName:
            row.nominationEvidenceDocs[0]?.originalName ??
            row.linkedDocuments[0]?.originalName ??
            "Family Financial Vault Record",
          sourcePageOrRef: `Vault ${row.assetKind} record`,
          discoveryDate: now.slice(0, 10),
          status: row.hasConflict ? "Awaiting User Review" : "Verified",
          origin: "Manual",
          confidenceScore: null,
          nomineeName: row.nomineeName || "",
          extractedDetails: {
            "Nominee Status": row.statusLabel,
            "Nominee Relation": row.nomineeRelation || "Not specified",
            "Share %": row.nomineeSharePercent !== null ? `${row.nomineeSharePercent}%` : "Not specified",
            ...(row.appointeeName ? { "Appointee (Minor)": row.appointeeName } : {}),
            "Source": "Family Financial Vault (Authorized Import)",
          },
          isDuplicateFlag: false,
          conflictNote: row.conflictDetails || "",
          notes: `Imported from Family Vault by ${req.user!.fullName}. Nominee status: ${row.statusLabel}. A nominee is not automatically treated as the sole legal heir.`,
          createdAt: now,
          updatedAt: now,
        });
        importedCount += 1;
      }

      if (importedCount > 0) {
        c.updatedAt = now;
        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          "Imported assets from Family Vault",
          `Confirmed and added ${importedCount} vault record(s) with nominee statuses to Possible Assets.`
        );
      }

      return {
        importedCount,
        discoveryCase: computeCaseSummary(c, req.user!.id),
      };
    });

    if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
    return res.json(result);
  });
}

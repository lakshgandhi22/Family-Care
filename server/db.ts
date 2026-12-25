import fs from "fs";
import path from "path";

export type AccountType =
  | "Primary Account Holder"
  | "Spouse"
  | "Son / Daughter"
  | "Parent"
  | "Sibling"
  | "Other Trusted Family Member";

export type MemberRole =
  | "Primary Account Holder"
  | "Authorized Family Member"
  | "Viewer"
  | "Claim Coordinator";

export interface MemberPermissions {
  canViewAssets: boolean;
  canEditAssets: boolean;
  canManageMembers: boolean;
  canManageClaims: boolean;
  canReviewEmergency: boolean;
}

export interface DbUser {
  id: string;
  fullName: string;
  email: string;
  mobileNumber: string;
  country: string;
  preferredLanguage: string;
  accountType: AccountType;
  passwordSalt: string;
  passwordHash: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DbSession {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface DbVerificationToken {
  id: string;
  userId: string;
  purpose: "email_verify" | "otp_verify" | "password_reset";
  codeSalt: string;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface DbFamily {
  id: string;
  familyName: string;
  ownerUserId: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyNotes: string;
  onboardingComplete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DbFamilyMember {
  id: string;
  familyId: string;
  userId: string | null;
  fullName: string;
  email: string;
  mobileNumber: string;
  relationship: AccountType;
  role: MemberRole;
  permissions: MemberPermissions;
  status: "Active" | "Pending" | "Rejected";
  inviteCode: string | null;
  invitedByUserId: string;
  joinedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbVaultAsset {
  id: string;
  familyId: string;
  category: string;
  institution: string;
  referenceNumber: string;
  nomineeName: string;
  nomineeRelation: string;
  documentNote: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbEmergencyEvidence {
  id: string;
  fileName: string;
  fileType: string;
  sizeLabel: string;
  note: string;
  uploadedAt: string;
}

export interface DbEmergencyRequest {
  id: string;
  familyId: string;
  requesterUserId: string;
  requesterName: string;
  requesterEmail: string;
  reason: "Passing" | "Incapacity";
  incidentDate: string;
  narrative: string;
  identityVerificationType: string;
  identityDocLast4: string;
  identityDeclarationAccepted: boolean;
  identityOtpVerified: boolean;
  evidenceItems: DbEmergencyEvidence[];
  status: "Submitted" | "Under Review" | "Approved" | "Rejected" | "Cancelled";
  vaultUnlocked: boolean;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewerNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbAuditLog {
  id: string;
  familyId: string;
  actorUserId: string;
  actorName: string;
  category: "auth" | "family" | "permission" | "asset" | "emergency" | "claim" | "nominee" | "readiness";
  action: string;
  details: string;
  timestamp: string;
}

export interface DbNotification {
  id: string;
  userId: string;
  familyId: string | null;
  title: string;
  message: string;
  type: "invite" | "emergency" | "security" | "info" | "claim" | "document_request" | "task" | "comment";
  read: boolean;
  dismissed?: boolean;
  createdAt: string;
}

export interface DbNotificationPreferences {
  userId: string;
  claimStatusChanges: boolean;
  documentRequests: boolean;
  taskAssignments: boolean;
  dueReminders: boolean;
  familyActivity: boolean;
  updatedAt: string;
}

export interface DbClaimChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface DbClaimAssetItem {
  id: string;
  category: string;
  institution: string;
  maskedReference: string;
  sourceNote: string;
  status: "Identified" | "Documents Gathering" | "Submitted" | "Under Review" | "Settled";
  checklist: DbClaimChecklistItem[];
  updatedAt: string;
}

export interface DbUploadedDocMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeLabel: string;
  uploadedAt: string;
  summary: string;
}

export interface DbClaimCase {
  id: string;
  userId: string;
  familyId: string | null;
  deceasedName: string;
  dateOfPassing: string;
  relationship: string;
  notes: string;
  createdAt: string;
  documents: DbUploadedDocMeta[];
  assets: DbClaimAssetItem[];
}

export interface DbVaultProfile {
  familyId: string;
  ownerUserId: string;
  fullLegalName: string;
  dateOfBirth: string;
  panMasked: string;
  panEncrypted: string;
  aadhaarLast4: string;
  address: string;
  email: string;
  phone: string;
  maritalStatus: string;
  emergencyContact: string;
  familyRelationshipsNote: string;
  updatedAt: string;
}

export interface DbBankAccount {
  id: string;
  familyId: string;
  ownerUserId: string;
  bankName: string;
  branch: string;
  accountType: string;
  accountNumberMasked: string;
  accountNumberLast4: string;
  ifsc: string;
  jointHolder: string;
  nomineeName: string;
  nomineeRelation: string;
  status: "Active" | "Joint" | "Dormant" | "Closed";
  institutionVerified: boolean;
  accountHolder?: string;
  nomineeContact?: string;
  nomineeSharePercent?: number;
  nominationRegStatus?: NomineeStatusLabel;
  nominationEvidenceDocId?: string | null;
  lastNomineeVerifiedDate?: string;
  appointeeName?: string;
  appointeeRelation?: string;
  appointeeContact?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbInsurancePolicy {
  id: string;
  familyId: string;
  ownerUserId: string;
  company: string;
  policyNumber: string;
  policyholder: string;
  insuredPerson: string;
  policyType:
    | "Life Insurance"
    | "Term Insurance"
    | "Health Insurance"
    | "Accidental Insurance"
    | "Other Insurance";
  sumAssured: string;
  startDate: string;
  expiryDate: string;
  premiumDetails: string;
  nomineeName: string;
  nomineeRelation: string;
  agentContact: string;
  institutionVerified: boolean;
  nomineeContact?: string;
  nomineeSharePercent?: number;
  appointeeName?: string;
  appointeeRelation?: string;
  appointeeContact?: string;
  nominationRegStatus?: NomineeStatusLabel;
  nominationEvidenceDocId?: string | null;
  lastNomineeVerifiedDate?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbInvestment {
  id: string;
  familyId: string;
  ownerUserId: string;
  investmentType:
    | "Mutual Funds"
    | "Shares"
    | "Demat Accounts"
    | "Bonds"
    | "Fixed Deposits"
    | "PPF"
    | "EPF"
    | "NPS"
    | "Pension Accounts";
  institution: string;
  accountReference: string;
  holderName: string;
  nomineeName: string;
  nomineeRelation: string;
  institutionVerified: boolean;
  nomineeContact?: string;
  nomineeSharePercent?: number;
  appointeeName?: string;
  appointeeRelation?: string;
  appointeeContact?: string;
  nominationRegStatus?: NomineeStatusLabel;
  nominationEvidenceDocId?: string | null;
  lastNomineeVerifiedDate?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbPropertyLiability {
  id: string;
  familyId: string;
  ownerUserId: string;
  kind: "Asset" | "Liability";
  category:
    | "Property Ownership"
    | "Vehicle Details"
    | "Gold and Other Valuables"
    | "Home Loans"
    | "Personal Loans"
    | "Credit Card Outstanding Balances"
    | "Business Ownership"
    | "Other Financial Obligations";
  title: string;
  institutionOrLocation: string;
  reference: string;
  estimatedAmount: string;
  coOwnerOrGuarantor: string;
  nomineeName: string;
  institutionVerified: boolean;
  nomineeRelation?: string;
  nomineeContact?: string;
  nomineeSharePercent?: number;
  nominationRegStatus?: NomineeStatusLabel;
  nominationEvidenceDocId?: string | null;
  lastNomineeVerifiedDate?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbNominee {
  id: string;
  familyId: string;
  ownerUserId: string;
  fullName: string;
  relationship: string;
  contactInfo: string;
  dateOfBirth: string;
  isMinor: boolean;
  guardianNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbNomineeMapping {
  id: string;
  familyId: string;
  ownerUserId: string;
  nomineeId: string;
  assetKind: "bank" | "insurance" | "investment" | "property";
  assetId: string;
  assetLabel: string;
  sharePercent: number;
  nominationDate: string;
  institutionVerified: "Verified" | "Unverified" | "Pending";
  statusLabel?: NomineeStatusLabel;
  appointeeName?: string;
  appointeeRelation?: string;
  appointeeContact?: string;
  evidenceDocId?: string | null;
  lastVerifiedDate?: string;
  statusNote: string;
  updatedAt: string;
}

export interface DbVaultDocument {
  id: string;
  familyId: string;
  ownerUserId: string;
  uploadedByUserId: string;
  uploadedByName: string;
  docCategory:
    | "PAN-related Documents"
    | "Bank Statements"
    | "Passbooks"
    | "Insurance Policies"
    | "Investment Statements"
    | "Property Documents"
    | "Will Documents"
    | "Nomination Acknowledgement"
    | "Identity & Legal Documents"
    | "Other Supporting Records";
  linkedAssetKind: "none" | "bank" | "insurance" | "investment" | "property";
  linkedAssetId: string | null;
  linkedAssetLabel: string;
  originalName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  expiryDate?: string;
  notes: string;
  createdAt: string;
}

export interface DbVaultInstructions {
  familyId: string;
  ownerUserId: string;
  contactFirstName: string;
  contactFirstRelation: string;
  contactFirstPhone: string;
  contactFirstEmail: string;
  originalDocumentsLocation: string;
  claimCoordinatorName: string;
  claimCoordinatorContact: string;
  hasWill: "Yes" | "No" | "In Progress";
  willLocation: string;
  executorName: string;
  executorContact: string;
  minorGuardianName: string;
  minorGuardianContact: string;
  additionalNotes: string;
  updatedAt: string;
}

export type TriState = "Yes" | "No" | "Unknown";

export type DiscoveryCaseStatus =
  | "Draft"
  | "In Progress"
  | "Under Review"
  | "Ready for Claims";

export type ClaimantCapacity =
  | ""
  | "Nominee"
  | "Legal Heir"
  | "Executor"
  | "Authorized Representative"
  | "Multiple Roles";

export type PossibleAssetStatus =
  | "Unverified"
  | "Awaiting User Review"
  | "Verified"
  | "Rejected"
  | "Duplicate"
  | "Uncertain";

export type DiscoveryDocScanStatus =
  | "Pending"
  | "Processing"
  | "Processed"
  | "Failed";

export interface DbDiscoveryDocument {
  id: string;
  vaultDocumentId: string | null;
  category: string;
  originalName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  notes: string;
  uploadedByUserId: string;
  uploadedByName: string;
  contentHash?: string;
  scanStatus?: DiscoveryDocScanStatus;
  lastScanId?: string | null;
  lastScanError?: string;
  lastScannedAt?: string | null;
  extractedTextPreview?: string;
  createdAt: string;
}

export interface DbDiscoveryKnownAsset {
  id: string;
  category: string;
  institution: string;
  referenceMasked: string;
  holderOrNominee: string;
  hasConflict: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbDiscoveryPossibleAsset {
  id: string;
  institutionName: string;
  assetCategory: string;
  maskedReference: string;
  sourceDocumentId: string | null;
  sourceDocumentName: string;
  sourcePageOrRef?: string;
  discoveryDate: string;
  status: PossibleAssetStatus;
  origin?: "Manual" | "AI Scan";
  confidenceScore?: number | null;
  nomineeName?: string;
  extractedDetails?: Record<string, string>;
  isDuplicateFlag?: boolean;
  conflictNote?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbDiscoveryScanRecord {
  id: string;
  documentId: string;
  documentName: string;
  docCategory: string;
  status: "Succeeded" | "Failed";
  startedAt: string;
  completedAt: string;
  extractedTextLength: number;
  findingsCount: number;
  connectionsCount: number;
  duplicateCount: number;
  conflictCount: number;
  errorMessage: string;
  modelUsed: string;
  consentGivenByUserId: string;
  consentGivenByName: string;
  consentTimestamp: string;
}

export interface DbFinancialConnection {
  id: string;
  patternType: string;
  institutionName: string;
  supportingTransaction: string;
  sourceDocumentId: string;
  sourceDocumentName: string;
  dateOrFrequency: string;
  amountHint: string;
  explanation: string;
  createdAt: string;
}

export interface DbDuplicateWarning {
  id: string;
  kind:
    | "duplicate_document"
    | "duplicate_asset"
    | "nominee_conflict"
    | "same_institution_diff_ref";
  title: string;
  details: string;
  relatedIds: string[];
  resolved: boolean;
  resolvedByName?: string;
  resolvedAt?: string | null;
  createdAt: string;
}

export type ClaimAssetSubType =
  | "Bank savings accounts"
  | "Fixed deposits"
  | "Life insurance"
  | "Health insurance"
  | "Mutual funds"
  | "Shares and demat accounts"
  | "EPF"
  | "PPF"
  | "NPS"
  | "Pension accounts";

export type ClaimLetterType =
  | "Bank account claim"
  | "Fixed deposit claim"
  | "Life insurance claim"
  | "Mutual fund transmission request"
  | "Demat/share transmission request"
  | "EPF claim assistance"
  | "Missing document clarification"
  | "Claim status follow-up"
  | "Additional document submission";

export interface DbClaimChecklistEntry {
  id: string;
  documentName: string;
  reason: string;
  requirementType: "Mandatory" | "Conditional" | "Institution-dependent";
  available: boolean;
  matchedDocumentId: string | null;
  matchedDocumentName: string;
  verificationStatus:
    | "Uploaded"
    | "Missing"
    | "Institution Confirmation Required";
  howToObtain: string;
  sourceLabel: string;
  sourceUrl: string | null;
  lastCheckedDate: string;
  needsInstitutionConfirm: boolean;
}

export interface DbClaimRoadmapTask {
  id: string;
  stepNumber: number;
  title: string;
  description: string;
  completed: boolean;
  completedAt: string | null;
  completedByName: string;
  notes: string;
  attachedDocumentId: string | null;
  attachedDocumentName: string;
  acknowledgementRef: string;
}

export interface DbClaimPlan {
  id: string;
  possibleAssetId: string;
  institutionName: string;
  assetCategory: string;
  subType: ClaimAssetSubType;
  maskedReference: string;
  nomineeName: string;
  hasNominee: boolean;
  claimantCapacity: ClaimantCapacity;
  additionalDocsRequested: boolean;
  additionalDocsNote: string;
  outcomeNote: string;
  specialCaseKeys: string[];
  checklist: DbClaimChecklistEntry[];
  roadmap: DbClaimRoadmapTask[];
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbClaimLetter {
  id: string;
  claimPlanId: string | null;
  possibleAssetId: string | null;
  letterType: ClaimLetterType;
  title: string;
  institutionName: string;
  body: string;
  isDraft: true;
  modelUsed: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbClaimChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  authorName: string;
  modelUsed: string;
  createdAt: string;
}

export type ClaimTrackStatus =
  | "Not Started"
  | "Documents Pending"
  | "Ready for Submission"
  | "Submitted"
  | "Under Review"
  | "Additional Documents Requested"
  | "Approved"
  | "Settled"
  | "Rejected"
  | "Closed";

export interface DbClaimTimelineEvent {
  id: string;
  eventType:
    | "created"
    | "documents"
    | "checklist"
    | "submitted"
    | "acknowledgement"
    | "doc_requested"
    | "doc_uploaded"
    | "status_updated"
    | "outcome"
    | "task"
    | "comment"
    | "custom";
  title: string;
  details: string;
  previousStatus?: ClaimTrackStatus | "";
  newStatus?: ClaimTrackStatus | "";
  actorUserId: string;
  actorName: string;
  timestamp: string;
}

export interface DbClaimDocRequest {
  id: string;
  requestedDocName: string;
  description: string;
  dueDate: string;
  assignedToUserId: string | null;
  assignedToName: string;
  status: "Pending" | "Uploaded" | "Submitted";
  uploadedDocumentId: string | null;
  uploadedDocumentName: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbClaimCollabTask {
  id: string;
  title: string;
  notes: string;
  dueDate: string;
  assignedToUserId: string | null;
  assignedToName: string;
  completed: boolean;
  completedAt: string | null;
  completedByName: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbClaimComment {
  id: string;
  authorUserId: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface DbTrackedClaim {
  id: string;
  claimCode: string;
  discoveryCaseId: string;
  possibleAssetId: string | null;
  institutionName: string;
  assetCategory: string;
  maskedReference: string;
  claimantName: string;
  nomineeInfo: string;
  submissionDate: string;
  acknowledgementRef: string;
  status: ClaimTrackStatus;
  coordinatorUserId: string | null;
  coordinatorName: string;
  notes: string;
  outcomeNotes: string;
  supportingDocIds: string[];
  timeline: DbClaimTimelineEvent[];
  docRequests: DbClaimDocRequest[];
  tasks: DbClaimCollabTask[];
  comments: DbClaimComment[];
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbDiscoveryAuditEntry {
  id: string;
  actorUserId: string;
  actorName: string;
  action: string;
  details: string;
  timestamp: string;
}

export interface DbDiscoveryCase {
  id: string;
  caseReferenceId: string;
  familyId: string | null;
  ownerUserId: string;
  status: DiscoveryCaseStatus;
  deceased: {
    fullName: string;
    dateOfBirth: string;
    dateOfDeath: string;
    lastKnownAddress: string;
    panMasked: string;
    panEncrypted: string;
    aadhaarLast4: string;
    contactNumber: string;
    email: string;
    state: string;
    city: string;
  };
  claimant: {
    fullName: string;
    relationship: string;
    contactNumber: string;
    email: string;
    identityDocRef: string;
    addressProofRef: string;
    capacity: ClaimantCapacity;
  };
  legal: {
    deathCertificateAvailable: TriState;
    willAvailable: TriState;
    legalHeirCertificateAvailable: TriState;
    multipleLegalHeirs: TriState;
    minorNomineePresent: TriState;
    ongoingDispute: TriState;
    successionCertificateAvailable: TriState;
    noNomineeKnown: TriState;
    conflictingNomineeInfo: TriState;
  };
  knowsAllAssets: "Yes" | "I don't know all the details" | "Unknown";
  knownAssets: DbDiscoveryKnownAsset[];
  possibleAssets: DbDiscoveryPossibleAsset[];
  documents: DbDiscoveryDocument[];
  scanHistory?: DbDiscoveryScanRecord[];
  financialConnections?: DbFinancialConnection[];
  duplicateWarnings?: DbDuplicateWarning[];
  claimPlans?: DbClaimPlan[];
  claimLetters?: DbClaimLetter[];
  claimChat?: DbClaimChatMessage[];
  trackedClaims?: DbTrackedClaim[];
  auditLog: DbDiscoveryAuditEntry[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseSchema {
  users: DbUser[];
  sessions: DbSession[];
  verificationTokens: DbVerificationToken[];
  families: DbFamily[];
  familyMembers: DbFamilyMember[];
  vaultAssets: DbVaultAsset[];
  emergencyRequests: DbEmergencyRequest[];
  auditLogs: DbAuditLog[];
  notifications: DbNotification[];
  notificationPreferences?: DbNotificationPreferences[];
  claimCases: DbClaimCase[];
  // Phase 2 Financial Vault collections
  vaultProfiles: DbVaultProfile[];
  bankAccounts: DbBankAccount[];
  insurancePolicies: DbInsurancePolicy[];
  investments: DbInvestment[];
  propertyLiabilities: DbPropertyLiability[];
  nominees: DbNominee[];
  nomineeMappings: DbNomineeMapping[];
  vaultDocuments: DbVaultDocument[];
  vaultInstructions: DbVaultInstructions[];
  // Phase 3 Deceased Person Asset Discovery
  discoveryCases: DbDiscoveryCase[];
  // Enhancement: Family Financial Readiness & Nominee Management Centre
  readinessChecklists?: DbReadinessChecklistItem[];
  reviewReminders?: DbReviewReminder[];
  nomineeHistoryLog?: DbNomineeHistoryEntry[];
}

export type NomineeStatusLabel =
  | "Verified"
  | "Recorded"
  | "Pending Verification"
  | "Missing"
  | "Conflict Detected"
  | "Institution Confirmation Required";

export type ChecklistSectionId = "A" | "B" | "C" | "D";

export type ChecklistItemStatus = "Pending" | "Completed" | "Not Applicable";

export interface DbReadinessChecklistItem {
  id: string;
  familyId: string;
  itemKey: string;
  section: ChecklistSectionId;
  title: string;
  status: ChecklistItemStatus;
  notes: string;
  updatedByUserId: string;
  updatedByName: string;
  updatedAt: string;
}

export type ReminderFrequency = "Monthly" | "Quarterly" | "Semi-Annual" | "Annual" | "Off";

export type ReminderCategory =
  | "nominee_review"
  | "asset_update"
  | "insurance_renewal"
  | "missing_nomination"
  | "family_permissions"
  | "emergency_instructions";

export interface DbReviewReminder {
  id: string;
  familyId: string;
  category: ReminderCategory;
  title: string;
  frequency: ReminderFrequency;
  enabled: boolean;
  nextDueDate: string;
  lastReviewedAt: string | null;
  lastNotifiedAt: string | null;
  updatedByUserId: string;
  updatedAt: string;
}

export interface DbNomineeHistoryEntry {
  id: string;
  familyId: string;
  assetKind: "bank" | "insurance" | "investment" | "property";
  assetId: string;
  assetLabel: string;
  action: "added" | "updated" | "verification_changed" | "evidence_linked" | "mapping_added" | "mapping_updated" | "mapping_removed" | "conflict_flagged";
  previousSnapshot: Record<string, string | number | boolean | null>;
  newSnapshot: Record<string, string | number | boolean | null>;
  changedByUserId: string;
  changedByName: string;
  reason: string;
  timestamp: string;
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "famvault-db.json");

function createEmptyDb(): DatabaseSchema {
  return {
    users: [],
    sessions: [],
    verificationTokens: [],
    families: [],
    familyMembers: [],
    vaultAssets: [],
    emergencyRequests: [],
    auditLogs: [],
    notifications: [],
    notificationPreferences: [],
    claimCases: [],
    vaultProfiles: [],
    bankAccounts: [],
    insurancePolicies: [],
    investments: [],
    propertyLiabilities: [],
    nominees: [],
    nomineeMappings: [],
    vaultDocuments: [],
    vaultInstructions: [],
    discoveryCases: [],
    readinessChecklists: [],
    reviewReminders: [],
    nomineeHistoryLog: [],
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

let cachedDb: DatabaseSchema | null = null;

export function readDb(): DatabaseSchema {
  if (cachedDb) return cachedDb;
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    const empty = createEmptyDb();
    cachedDb = empty;
    writeDb(empty);
    return empty;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    cachedDb = {
      ...createEmptyDb(),
      ...parsed,
    };
    return cachedDb;
  } catch {
    const empty = createEmptyDb();
    cachedDb = empty;
    writeDb(empty);
    return empty;
  }
}

export function writeDb(db: DatabaseSchema): void {
  ensureDataDir();
  cachedDb = db;
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), { encoding: "utf-8", mode: 0o600 });
  fs.renameSync(tmpFile, DB_FILE);
}

export function mutateDb<T>(fn: (db: DatabaseSchema) => T): T {
  const db = readDb();
  const result = fn(db);
  writeDb(db);
  return result;
}

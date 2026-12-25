export type AppRoute = "landing" | "auth" | "vault" | "claim" | "demo";
export type AuthMode =
  | "login"
  | "signup"
  | "forgot"
  | "reset"
  | "verify-email"
  | "verify-otp";
export type IntendedDestination = "vault" | "claim";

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

export type FinancialCategory =
  | "Bank Accounts"
  | "Fixed Deposits"
  | "Life Insurance"
  | "Health Insurance"
  | "Mutual Funds"
  | "Stocks and Demat"
  | "EPF and PPF"
  | "NPS and Pension"
  | "Property and Loans";

export type InfoPageId =
  | "about"
  | "contact"
  | "privacy"
  | "terms"
  | "security"
  | "disclaimer"
  | "institutions";

export interface SessionUser {
  id: string;
  fullName: string;
  email: string;
  mobileNumber: string;
  country: string;
  preferredLanguage: string;
  accountType: AccountType;
  emailVerified: boolean;
  phoneVerified: boolean;
  createdAt: string;
}

export interface PreviewDelivery {
  note?: string;
  emailVerifyCode?: string;
  otpCode?: string;
  resetCode?: string;
}

export interface FamilyProfile {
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

export interface FamilyMemberRecord {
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
  joinedAt: string | null;
  createdAt: string;
}

export interface VaultAssetRecord {
  id: string;
  familyId: string;
  category: FinancialCategory;
  institution: string;
  referenceNumber: string;
  referenceMasked: string;
  nomineeName: string;
  nomineeRelation: string;
  documentNote: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmergencyEvidence {
  id: string;
  fileName: string;
  fileType: string;
  sizeLabel: string;
  note: string;
  uploadedAt: string;
}

export interface EmergencyRequestRecord {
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
  evidenceItems: EmergencyEvidence[];
  status: "Submitted" | "Under Review" | "Approved" | "Rejected" | "Cancelled";
  vaultUnlocked: boolean;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewerNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  familyId: string;
  actorUserId: string;
  actorName: string;
  category: "auth" | "family" | "permission" | "asset" | "emergency" | "claim" | "nominee" | "readiness";
  action: string;
  details: string;
  timestamp: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  familyId: string | null;
  title: string;
  message: string;
  type:
    | "invite"
    | "emergency"
    | "security"
    | "info"
    | "claim"
    | "document_request"
    | "task"
    | "comment";
  read: boolean;
  dismissed?: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  userId: string;
  claimStatusChanges: boolean;
  documentRequests: boolean;
  taskAssignments: boolean;
  dueReminders: boolean;
  familyActivity: boolean;
  updatedAt: string;
}

export interface ExternalDeliveryStatus {
  smtpConfigured: boolean;
  smsConfigured: boolean;
  notice: string;
}

export interface PendingInviteSummary {
  id: string;
  familyId: string;
  familyName: string;
  relationship: AccountType;
  role: MemberRole;
  inviteCode: string | null;
  createdAt: string;
}

export interface FamilySummary {
  family: FamilyProfile;
  myMembership: {
    id: string;
    role: MemberRole;
    relationship: AccountType;
    permissions: MemberPermissions;
  };
  members: FamilyMemberRecord[];
  assets: VaultAssetRecord[];
  emergencyRequests: EmergencyRequestRecord[];
  auditLogs: AuditLogRecord[];
  metrics: {
    totalActiveMembers: number;
    pendingInvitations: number;
    totalAssets: number;
    nominatedAssets: number;
    nomineeCompletionPct: number;
    openEmergencyRequests: number;
  };
}

export type ClaimStatus =
  | "Identified"
  | "Documents Gathering"
  | "Submitted"
  | "Under Review"
  | "Settled";

export interface ChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface ClaimAssetItem {
  id: string;
  category: FinancialCategory;
  institution: string;
  maskedReference: string;
  sourceNote: string;
  status: ClaimStatus;
  checklist: ChecklistItem[];
  updatedAt: string;
}

export interface UploadedDocMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeLabel: string;
  uploadedAt: string;
  summary: string;
}

export interface ClaimCase {
  id: string;
  userId: string;
  familyId?: string | null;
  deceasedName: string;
  dateOfPassing: string;
  relationship: string;
  notes: string;
  createdAt: string;
  documents: UploadedDocMeta[];
  assets: ClaimAssetItem[];
}

export interface ScanResultAsset {
  institution: string;
  category: string;
  maskedReference: string;
  evidenceNote: string;
  suggestedDocuments: string[];
}

export interface ScanResult {
  summary: string;
  detectedAssets: ScanResultAsset[];
  disclaimer: string;
}

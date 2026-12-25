import type { AssetKind } from "./vault";

export type NomineeStatusLabel =
  | "Verified"
  | "Recorded"
  | "Pending Verification"
  | "Missing"
  | "Conflict Detected"
  | "Institution Confirmation Required";

export type ChecklistSectionId = "A" | "B" | "C" | "D";

export type ChecklistItemStatus = "Pending" | "Completed" | "Not Applicable";

export type ReminderFrequency = "Monthly" | "Quarterly" | "Semi-Annual" | "Annual" | "Off";

export type ReminderCategory =
  | "nominee_review"
  | "asset_update"
  | "insurance_renewal"
  | "missing_nomination"
  | "family_permissions"
  | "emergency_instructions";

export interface ReadinessDocRef {
  id: string;
  docCategory: string;
  originalName: string;
  expiryDate: string;
  createdAt: string;
}

export interface UnifiedNomineeAssetRow {
  assetKind: AssetKind;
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
  linkedDocuments: ReadinessDocRef[];
  nominationEvidenceDocs: ReadinessDocRef[];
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
    assetKind?: AssetKind;
    assetId?: string;
    label: string;
  };
}

export interface ReadinessChecklistEntry {
  itemKey: string;
  section: ChecklistSectionId;
  title: string;
  description: string;
  status: ChecklistItemStatus;
  notes: string;
  updatedByName: string;
  updatedAt: string;
}

export interface ReviewReminderEntry {
  category: ReminderCategory;
  title: string;
  description: string;
  frequency: ReminderFrequency;
  enabled: boolean;
  nextDueDate: string;
  isDue: boolean;
  lastReviewedAt: string | null;
  lastNotifiedAt: string | null;
  updatedAt: string;
}

export interface NomineeHistoryEntry {
  id: string;
  familyId: string;
  assetKind: AssetKind;
  assetId: string;
  assetLabel: string;
  action: string;
  previousSnapshot: Record<string, string | number | boolean | null>;
  newSnapshot: Record<string, string | number | boolean | null>;
  changedByUserId: string;
  changedByName: string;
  reason: string;
  timestamp: string;
}

export interface ReadinessBundle {
  familyId: string;
  familyName: string;
  canEdit: boolean;
  generatedAt: string;
  metrics: {
    totalFinancialAssets: number;
    totalBankAccounts: number;
    totalInsurancePolicies: number;
    totalInvestmentAccounts: number;
    totalPropertiesLiabilities: number;
    totalLegacyAssets: number;
    totalNomineesRecorded: number;
    assetsWithoutNominees: number;
    nomineesAwaitingVerification: number;
    verifiedNominees: number;
    conflictsDetected: number;
    missingOrExpiredDocuments: number;
    pendingRecommendedActions: number;
    overallReadinessPct: number;
    checklistCompleted: number;
    checklistApplicable: number;
    checklistPct: number;
    dueRemindersCount: number;
  };
  scoreBreakdown: Array<{ label: string; score: number; max: number }>;
  nomineeRows: UnifiedNomineeAssetRow[];
  recommendations: ReadinessRecommendation[];
  checklist: ReadinessChecklistEntry[];
  reminders: ReviewReminderEntry[];
  nomineeHistory: NomineeHistoryEntry[];
  availableDocuments: ReadinessDocRef[];
  externalDeliveryNotice: string;
}

export interface EmergencyGuideData {
  familyId: string;
  familyName: string;
  generatedAt: string;
  privacyNotice: string;
  readinessPct: number;
  summaryMetrics: {
    totalFinancialAssets: number;
    totalNomineesRecorded: number;
    assetsWithoutNominees: number;
    nomineesAwaitingVerification: number;
    missingOrExpiredDocuments: number;
  };
  assets: Array<{
    assetKind: AssetKind;
    assetId: string;
    institutionName: string;
    assetType: string;
    maskedIdentifier: string;
    holderName: string;
    nomineeName: string;
    nomineeRelation: string;
    nomineeSharePercent: number | null;
    appointeeName: string;
    statusLabel: NomineeStatusLabel;
    documentLocations: string[];
  }>;
  vaultDocumentIndex: Array<{
    docCategory: string;
    originalName: string;
    linkedAssetLabel: string;
    expiryDate: string;
  }>;
  authorizedFamilyContacts: Array<{
    fullName: string;
    relationship: string;
    role: string;
    email: string;
    mobileNumber: string;
  }>;
  instructions: {
    contactFirstName: string;
    contactFirstRelation: string;
    contactFirstPhone: string;
    contactFirstEmail: string;
    originalDocumentsLocation: string;
    claimCoordinatorName: string;
    claimCoordinatorContact: string;
    hasWill: string;
    willLocation: string;
    executorName: string;
    executorContact: string;
    minorGuardianName: string;
    minorGuardianContact: string;
    additionalNotes: string;
  };
  recommendedNextSteps: Array<{
    priority: string;
    whatNeedsAttention: string;
    whatToDo: string;
    whereToContactOrVerify: string;
  }>;
}

export interface DiscoveryVaultPreview {
  linkedFamily: boolean;
  familyName?: string;
  assets: Array<UnifiedNomineeAssetRow & { alreadyInPossibleAssets: boolean }>;
  summary?: {
    total: number;
    missingNominee: number;
    conflictsOrOutdated: number;
    verified: number;
  };
  roleDistinctions: Array<{ role: string; explanation: string }>;
}

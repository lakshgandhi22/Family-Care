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

export interface DiscoveryDocumentRecord {
  id: string;
  vaultDocumentId: string | null;
  category: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  notes: string;
  uploadedByName: string;
  contentHash?: string;
  scanStatus?: DiscoveryDocScanStatus;
  lastScanId?: string | null;
  lastScanError?: string;
  lastScannedAt?: string | null;
  extractedTextPreview?: string;
  createdAt: string;
}

export interface DiscoveryKnownAssetRecord {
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

export interface DiscoveryPossibleAssetRecord {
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

export interface DiscoveryScanRecord {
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

export interface FinancialConnectionRecord {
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

export interface DuplicateWarningRecord {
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

export interface ScannerStats {
  totalDocuments: number;
  processedCount: number;
  awaitingCount: number;
  failedCount: number;
  discoveredAssetsCount: number;
  awaitingReviewCount: number;
  duplicateWarningsCount: number;
  unresolvedDuplicateCount: number;
}

export interface DiscoveryAuditRecord {
  id: string;
  actorUserId: string;
  actorName: string;
  action: string;
  details: string;
  timestamp: string;
}

export interface DiscoveryEdgeCaseFlag {
  key: string;
  title: string;
  guidance: string;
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

export interface ClaimChecklistEntry {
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

export interface ClaimRoadmapTask {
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

export interface ClaimPlanRecord {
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
  checklist: ClaimChecklistEntry[];
  roadmap: ClaimRoadmapTask[];
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimLetterRecord {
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

export interface ClaimChatMessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  authorName: string;
  modelUsed: string;
  createdAt: string;
}

export interface SpecialCaseGuidanceRecord {
  key: string;
  title: string;
  en: string;
  hi: string;
  gu: string;
  note: string;
}

export interface OfficialSourceRecord {
  id: string;
  authority: string;
  title: string;
  url: string;
  lastCheckedDate: string;
  scope: string;
}

export interface ClaimReadinessByAsset {
  planId: string;
  possibleAssetId: string;
  institutionName: string;
  subType: ClaimAssetSubType;
  docsAvailable: number;
  docsMissing: number;
  completedTasks: number;
  pendingTasks: number;
  readinessPct: number;
}

export interface ClaimReadinessSummary {
  totalPossibleAssets: number;
  assetsAwaitingReview: number;
  checklistsGenerated: number;
  documentsAvailable: number;
  documentsMissing: number;
  completedActionItems: number;
  pendingActions: number;
  readinessByAsset: ClaimReadinessByAsset[];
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

export interface ClaimTimelineEvent {
  id: string;
  eventType:
    | "created"
    | "status_updated"
    | "submitted"
    | "acknowledgement"
    | "doc_requested"
    | "doc_uploaded"
    | "task"
    | "comment"
    | "outcome"
    | "custom";
  title: string;
  details: string;
  previousStatus?: ClaimTrackStatus;
  newStatus?: ClaimTrackStatus;
  actorUserId: string;
  actorName: string;
  timestamp: string;
}

export interface ClaimDocRequest {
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

export interface ClaimCollabTask {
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

export interface ClaimComment {
  id: string;
  authorUserId: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface TrackedClaimRecord {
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
  timeline: ClaimTimelineEvent[];
  docRequests: ClaimDocRequest[];
  tasks: ClaimCollabTask[];
  comments: ClaimComment[];
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrackerAnalytics {
  totalClaims: number;
  notStarted: number;
  documentsPending: number;
  readyForSubmission: number;
  submitted: number;
  underReview: number;
  additionalDocumentsRequested: number;
  approved: number;
  settled: number;
  rejected: number;
  closed: number;
  overdueTasks: number;
  pendingFamilyActions: number;
  statusDistribution: Array<{ status: ClaimTrackStatus; count: number }>;
  byInstitution: Array<{ institution: string; count: number }>;
  byCategory: Array<{ category: string; count: number }>;
  outstandingDocRequests: Array<{
    claimId: string;
    claimCode: string;
    institutionName: string;
    requestId: string;
    requestedDocName: string;
    dueDate: string;
    assignedToName: string;
    status: "Pending" | "Uploaded" | "Submitted";
    isOverdue: boolean;
  }>;
  upcomingDeadlines: Array<{
    kind: "Document Request" | "Task";
    claimId: string;
    claimCode: string;
    institutionName: string;
    label: string;
    dueDate: string;
    assignedToName: string;
    isOverdue: boolean;
  }>;
  recentlyUpdated: Array<{
    id: string;
    claimCode: string;
    institutionName: string;
    status: ClaimTrackStatus;
    updatedAt: string;
  }>;
}

export interface AssigneeMember {
  userId: string;
  fullName: string;
  role: string;
  relationship: string;
}

export interface DiscoveryCaseRecord {
  id: string;
  caseReferenceId: string;
  familyId: string | null;
  status: DiscoveryCaseStatus;
  canEdit: boolean;
  deceased: {
    fullName: string;
    dateOfBirth: string;
    dateOfDeath: string;
    lastKnownAddress: string;
    panMasked: string;
    hasPanSaved: boolean;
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
  knownAssets: DiscoveryKnownAssetRecord[];
  possibleAssets: DiscoveryPossibleAssetRecord[];
  documents: DiscoveryDocumentRecord[];
  scanHistory: DiscoveryScanRecord[];
  financialConnections: FinancialConnectionRecord[];
  duplicateWarnings: DuplicateWarningRecord[];
  claimPlans: ClaimPlanRecord[];
  claimLetters: ClaimLetterRecord[];
  claimChat: ClaimChatMessageRecord[];
  claimReadiness: ClaimReadinessSummary;
  specialCaseGuidance: SpecialCaseGuidanceRecord[];
  officialSources: OfficialSourceRecord[];
  trackedClaims: TrackedClaimRecord[];
  trackerAnalytics: TrackerAnalytics;
  scannerStats: ScannerStats;
  auditLog: DiscoveryAuditRecord[];
  notes: string;
  summary: {
    documentsCount: number;
    knownAssetsCount: number;
    possibleAssetsAwaitingCount: number;
    missingInfo: string[];
    edgeCaseFlags: DiscoveryEdgeCaseFlag[];
    completionPct: number;
    nextRecommendedAction: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface VaultProfileRecord {
  familyId: string;
  fullLegalName: string;
  dateOfBirth: string;
  panMasked: string;
  hasPanSaved: boolean;
  aadhaarLast4: string;
  address: string;
  email: string;
  phone: string;
  maritalStatus: string;
  emergencyContact: string;
  familyRelationshipsNote: string;
  updatedAt: string;
}

export interface BankAccountRecord {
  id: string;
  familyId: string;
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
  notes: string;
  updatedAt: string;
}

export type InsuranceType =
  | "Life Insurance"
  | "Term Insurance"
  | "Health Insurance"
  | "Accidental Insurance"
  | "Other Insurance";

export interface InsurancePolicyRecord {
  id: string;
  familyId: string;
  company: string;
  policyNumber: string;
  policyNumberMasked: string;
  policyholder: string;
  insuredPerson: string;
  policyType: InsuranceType;
  sumAssured: string;
  startDate: string;
  expiryDate: string;
  premiumDetails: string;
  nomineeName: string;
  nomineeRelation: string;
  agentContact: string;
  institutionVerified: boolean;
  notes: string;
  updatedAt: string;
}

export type InvestmentType =
  | "Mutual Funds"
  | "Shares"
  | "Demat Accounts"
  | "Bonds"
  | "Fixed Deposits"
  | "PPF"
  | "EPF"
  | "NPS"
  | "Pension Accounts";

export interface InvestmentRecord {
  id: string;
  familyId: string;
  investmentType: InvestmentType;
  institution: string;
  accountReference: string;
  accountReferenceMasked: string;
  holderName: string;
  nomineeName: string;
  nomineeRelation: string;
  institutionVerified: boolean;
  notes: string;
  updatedAt: string;
}

export type PropertyCategory =
  | "Property Ownership"
  | "Vehicle Details"
  | "Gold and Other Valuables"
  | "Home Loans"
  | "Personal Loans"
  | "Credit Card Outstanding Balances"
  | "Business Ownership"
  | "Other Financial Obligations";

export interface PropertyLiabilityRecord {
  id: string;
  familyId: string;
  kind: "Asset" | "Liability";
  category: PropertyCategory;
  title: string;
  institutionOrLocation: string;
  reference: string;
  referenceMasked: string;
  estimatedAmount: string;
  coOwnerOrGuarantor: string;
  nomineeName: string;
  institutionVerified: boolean;
  notes: string;
  updatedAt: string;
}

export interface NomineeRecord {
  id: string;
  familyId: string;
  fullName: string;
  relationship: string;
  contactInfo: string;
  dateOfBirth: string;
  isMinor: boolean;
  guardianNote: string;
  updatedAt: string;
}

export type AssetKind = "bank" | "insurance" | "investment" | "property";

export interface NomineeMappingRecord {
  id: string;
  familyId: string;
  nomineeId: string;
  assetKind: AssetKind;
  assetId: string;
  assetLabel: string;
  sharePercent: number;
  nominationDate: string;
  institutionVerified: "Verified" | "Unverified" | "Pending";
  statusNote: string;
  updatedAt: string;
}

export type VaultDocCategory =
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

export interface VaultDocumentRecord {
  id: string;
  familyId: string;
  docCategory: VaultDocCategory;
  linkedAssetKind: "none" | AssetKind;
  linkedAssetId: string | null;
  linkedAssetLabel: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  expiryDate?: string;
  notes: string;
  uploadedByName: string;
  createdAt: string;
}

export interface VaultInstructionsRecord {
  familyId: string;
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

export interface VaultCompleteness {
  bankAccountsCount: number;
  insurancePoliciesCount: number;
  investmentAccountsCount: number;
  propertyLiabilitiesCount: number;
  totalTrackableAssets: number;
  assetsWithNominee: number;
  nomineeCompletionPct: number;
  documentsCount: number;
  missingNominees: Array<{ kind: AssetKind; id: string; label: string }>;
  missingDocumentWarnings: Array<{ kind: AssetKind; id: string; label: string }>;
  unverifiedAssets: Array<{ kind: AssetKind; id: string; label: string }>;
  blindSpots: Array<{ category: string; message: string }>;
}

export interface VaultBundle {
  profile: VaultProfileRecord;
  banks: BankAccountRecord[];
  policies: InsurancePolicyRecord[];
  investments: InvestmentRecord[];
  properties: PropertyLiabilityRecord[];
  nominees: NomineeRecord[];
  nomineeMappings: NomineeMappingRecord[];
  documents: VaultDocumentRecord[];
  instructions: VaultInstructionsRecord;
  completeness: VaultCompleteness;
}

import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  apiAddNominee,
  apiAddNomineeMapping,
  apiDeleteBank,
  apiDeleteInsurance,
  apiDeleteInvestment,
  apiDeleteNominee,
  apiDeleteNomineeMapping,
  apiDeleteProperty,
  apiDeleteVaultDoc,
  apiGetVault,
  apiSaveBank,
  apiSaveInstructions,
  apiSaveInsurance,
  apiSaveInvestment,
  apiSaveProperty,
  apiSaveVaultProfile,
  apiUpdateNominee,
  apiUpdateNomineeMapping,
  apiUploadVaultDoc,
} from "../lib/vaultApi";
import { formatReadableDate } from "../lib/storage";
import type {
  AssetKind,
  BankAccountRecord,
  InsurancePolicyRecord,
  InsuranceType,
  InvestmentRecord,
  InvestmentType,
  NomineeMappingRecord,
  NomineeRecord,
  PropertyCategory,
  PropertyLiabilityRecord,
  VaultBundle,
  VaultDocCategory,
  VaultDocumentRecord,
} from "../types/vault";
import { DocumentPreviewModal } from "./DocumentPreviewModal";

export type VaultSubTab =
  | "completeness"
  | "profile"
  | "banks"
  | "insurance"
  | "investments"
  | "properties"
  | "nominees"
  | "documents"
  | "instructions";

interface MyFinancialVaultProps {
  familyId: string;
  canEdit: boolean;
  initialTab?: VaultSubTab;
  onChanged?: () => void;
  onOpenReadiness?: (tab?: string) => void;
}

const INSURANCE_TYPES: InsuranceType[] = [
  "Life Insurance",
  "Term Insurance",
  "Health Insurance",
  "Accidental Insurance",
  "Other Insurance",
];

const INVESTMENT_TYPES: InvestmentType[] = [
  "Mutual Funds",
  "Shares",
  "Demat Accounts",
  "Bonds",
  "Fixed Deposits",
  "PPF",
  "EPF",
  "NPS",
  "Pension Accounts",
];

const PROPERTY_CATEGORIES: PropertyCategory[] = [
  "Property Ownership",
  "Vehicle Details",
  "Gold and Other Valuables",
  "Home Loans",
  "Personal Loans",
  "Credit Card Outstanding Balances",
  "Business Ownership",
  "Other Financial Obligations",
];

const DOC_CATEGORIES: VaultDocCategory[] = [
  "PAN-related Documents",
  "Bank Statements",
  "Passbooks",
  "Insurance Policies",
  "Nomination Acknowledgement",
  "Investment Statements",
  "Property Documents",
  "Will Documents",
  "Identity & Legal Documents",
  "Other Supporting Records",
];

const ALLOWED_EXT_MIMES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  txt: "text/plain",
};

function inferMimeType(file: File): string {
  if (file.type && Object.values(ALLOWED_EXT_MIMES).includes(file.type)) {
    return file.type;
  }
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  return ALLOWED_EXT_MIMES[ext] || file.type || "";
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const str = String(r.result || "");
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    r.onerror = () => reject(new Error("Could not read file."));
    r.readAsDataURL(file);
  });
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MyFinancialVault({
  familyId,
  canEdit,
  initialTab,
  onChanged,
  onOpenReadiness,
}: MyFinancialVaultProps) {
  const [bundle, setBundle] = useState<VaultBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<VaultSubTab>(initialTab || "completeness");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [previewDoc, setPreviewDoc] = useState<VaultDocumentRecord | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  // Profile state
  const [profForm, setProfForm] = useState({
    fullLegalName: "",
    dateOfBirth: "",
    pan: "",
    aadhaarRef: "",
    address: "",
    email: "",
    phone: "",
    maritalStatus: "",
    emergencyContact: "",
    familyRelationshipsNote: "",
  });

  // Bank form state
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bankForm, setBankForm] = useState({
    bankName: "",
    branch: "",
    accountType: "Savings",
    accountNumber: "",
    ifsc: "",
    jointHolder: "",
    nomineeName: "",
    nomineeRelation: "",
    status: "Active" as BankAccountRecord["status"],
    institutionVerified: false,
    notes: "",
  });

  // Insurance form state
  const [editingInsId, setEditingInsId] = useState<string | null>(null);
  const [insForm, setInsForm] = useState({
    company: "",
    policyNumber: "",
    policyholder: "",
    insuredPerson: "",
    policyType: "Life Insurance" as InsuranceType,
    sumAssured: "",
    startDate: "",
    expiryDate: "",
    premiumDetails: "",
    nomineeName: "",
    nomineeRelation: "",
    agentContact: "",
    institutionVerified: false,
    notes: "",
  });

  // Investment form state
  const [editingInvId, setEditingInvId] = useState<string | null>(null);
  const [invForm, setInvForm] = useState({
    investmentType: "Mutual Funds" as InvestmentType,
    institution: "",
    accountReference: "",
    holderName: "",
    nomineeName: "",
    nomineeRelation: "",
    institutionVerified: false,
    notes: "",
  });

  // Property & Liability form state
  const [editingPropId, setEditingPropId] = useState<string | null>(null);
  const [propForm, setPropForm] = useState({
    kind: "Asset" as "Asset" | "Liability",
    category: "Property Ownership" as PropertyCategory,
    title: "",
    institutionOrLocation: "",
    reference: "",
    estimatedAmount: "",
    coOwnerOrGuarantor: "",
    nomineeName: "",
    institutionVerified: false,
    notes: "",
  });

  // Nominee forms
  const [editingNomineeId, setEditingNomineeId] = useState<string | null>(null);
  const [nomForm, setNomForm] = useState({
    fullName: "",
    relationship: "",
    contactInfo: "",
    dateOfBirth: "",
    isMinor: false,
    guardianNote: "",
  });

  const [editingMappingId, setEditingMappingId] = useState<string | null>(null);
  const [mapForm, setMapForm] = useState({
    nomineeId: "",
    assetRef: "",
    sharePercent: "100",
    nominationDate: "",
    institutionVerified: "Pending" as "Verified" | "Unverified" | "Pending",
    statusNote: "",
  });

  // Document Upload form
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docCategory, setDocCategory] = useState<VaultDocCategory>("Bank Statements");
  const [docAssetRef, setDocAssetRef] = useState("none");
  const [docNotes, setDocNotes] = useState("");
  const [docExpiryDate, setDocExpiryDate] = useState("");
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Important Instructions form
  const [instForm, setInstForm] = useState({
    contactFirstName: "",
    contactFirstRelation: "",
    contactFirstPhone: "",
    contactFirstEmail: "",
    originalDocumentsLocation: "",
    claimCoordinatorName: "",
    claimCoordinatorContact: "",
    hasWill: "No" as "Yes" | "No" | "In Progress",
    willLocation: "",
    executorName: "",
    executorContact: "",
    minorGuardianName: "",
    minorGuardianContact: "",
    additionalNotes: "",
  });

  const resetBankForm = useCallback(() => {
    setEditingBankId(null);
    setBankForm({
      bankName: "", branch: "", accountType: "Savings", accountNumber: "", ifsc: "",
      jointHolder: "", nomineeName: "", nomineeRelation: "", status: "Active",
      institutionVerified: false, notes: "",
    });
  }, []);

  const resetInsForm = useCallback(() => {
    setEditingInsId(null);
    setInsForm({
      company: "", policyNumber: "", policyholder: "", insuredPerson: "",
      policyType: "Life Insurance", sumAssured: "", startDate: "", expiryDate: "",
      premiumDetails: "", nomineeName: "", nomineeRelation: "", agentContact: "",
      institutionVerified: false, notes: "",
    });
  }, []);

  const resetInvForm = useCallback(() => {
    setEditingInvId(null);
    setInvForm({
      investmentType: "Mutual Funds", institution: "", accountReference: "",
      holderName: "", nomineeName: "", nomineeRelation: "", institutionVerified: false, notes: "",
    });
  }, []);

  const resetPropForm = useCallback(() => {
    setEditingPropId(null);
    setPropForm({
      kind: "Asset", category: "Property Ownership", title: "", institutionOrLocation: "",
      reference: "", estimatedAmount: "", coOwnerOrGuarantor: "", nomineeName: "",
      institutionVerified: false, notes: "",
    });
  }, []);

  const resetNomineeForm = useCallback(() => {
    setEditingNomineeId(null);
    setNomForm({
      fullName: "", relationship: "", contactInfo: "", dateOfBirth: "",
      isMinor: false, guardianNote: "",
    });
  }, []);

  const resetMappingForm = useCallback(() => {
    setEditingMappingId(null);
    setMapForm({
      nomineeId: "", assetRef: "", sharePercent: "100",
      nominationDate: "", institutionVerified: "Pending", statusNote: "",
    });
  }, []);

  const hydrateForms = (data: VaultBundle) => {
    setProfForm({
      fullLegalName: data.profile.fullLegalName,
      dateOfBirth: data.profile.dateOfBirth,
      pan: "",
      aadhaarRef: "",
      address: data.profile.address,
      email: data.profile.email,
      phone: data.profile.phone,
      maritalStatus: data.profile.maritalStatus,
      emergencyContact: data.profile.emergencyContact,
      familyRelationshipsNote: data.profile.familyRelationshipsNote,
    });
    setInstForm({
      contactFirstName: data.instructions.contactFirstName,
      contactFirstRelation: data.instructions.contactFirstRelation,
      contactFirstPhone: data.instructions.contactFirstPhone,
      contactFirstEmail: data.instructions.contactFirstEmail,
      originalDocumentsLocation: data.instructions.originalDocumentsLocation,
      claimCoordinatorName: data.instructions.claimCoordinatorName,
      claimCoordinatorContact: data.instructions.claimCoordinatorContact,
      hasWill: data.instructions.hasWill,
      willLocation: data.instructions.willLocation,
      executorName: data.instructions.executorName,
      executorContact: data.instructions.executorContact,
      minorGuardianName: data.instructions.minorGuardianName,
      minorGuardianContact: data.instructions.minorGuardianContact,
      additionalNotes: data.instructions.additionalNotes,
    });
  };

  const loadVault = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotice("");
    setPreviewDoc(null);
    setDocFile(null);
    setDocAssetRef("none");
    setDocNotes("");
    resetBankForm();
    resetInsForm();
    resetInvForm();
    resetPropForm();
    resetNomineeForm();
    resetMappingForm();
    try {
      const data = await apiGetVault(familyId);
      setBundle(data);
      hydrateForms(data);
    } catch (err) {
      setBundle(null);
      setError(err instanceof Error ? err.message : "Could not load My Financial Vault.");
    } finally {
      setLoading(false);
    }
  }, [familyId, resetBankForm, resetInsForm, resetInvForm, resetPropForm, resetNomineeForm, resetMappingForm]);

  useEffect(() => {
    void loadVault();
  }, [loadVault]);

  const applyUpdate = (next: VaultBundle, msg: string) => {
    setBundle(next);
    setError("");
    setNotice(msg);
    onChanged?.();
  };

  const runDelete = async (action: () => Promise<VaultBundle>, msg: string, fallbackErr: string) => {
    setError("");
    try {
      const next = await action();
      applyUpdate(next, msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : fallbackErr);
    }
  };

  const allLinkableAssets: Array<{ key: string; kind: AssetKind; id: string; label: string }> =
    bundle
      ? [
          ...bundle.banks.map((b) => ({
            key: `bank:${b.id}`,
            kind: "bank" as const,
            id: b.id,
            label: `Bank · ${b.bankName} (${b.accountNumberMasked})`,
          })),
          ...bundle.policies.map((p) => ({
            key: `insurance:${p.id}`,
            kind: "insurance" as const,
            id: p.id,
            label: `Insurance · ${p.company} (${p.policyType})`,
          })),
          ...bundle.investments.map((i) => ({
            key: `investment:${i.id}`,
            kind: "investment" as const,
            id: i.id,
            label: `Investment · ${i.institution} (${i.investmentType})`,
          })),
          ...bundle.properties.map((pr) => ({
            key: `property:${pr.id}`,
            kind: "property" as const,
            id: pr.id,
            label: `${pr.kind} · ${pr.title}`,
          })),
        ]
      : [];

  const getLinkedDocs = (kind: AssetKind, assetId: string): VaultDocumentRecord[] =>
    bundle ? bundle.documents.filter((d) => d.linkedAssetKind === kind && d.linkedAssetId === assetId) : [];

  const handleQuickUpload = async (
    file: File,
    category: VaultDocCategory,
    kind: AssetKind,
    assetId: string,
    assetLabel: string
  ) => {
    const mimeType = inferMimeType(file);
    if (!Object.values(ALLOWED_EXT_MIMES).includes(mimeType)) {
      setError("Supported document formats: PDF, PNG, JPEG, WebP, or plain text (.txt).");
      return;
    }
    setError("");
    try {
      const fileBase64 = await readFileAsBase64(file);
      const next = await apiUploadVaultDoc(familyId, {
        fileName: file.name,
        mimeType,
        fileBase64,
        docCategory: category,
        linkedAssetKind: kind,
        linkedAssetId: assetId,
        linkedAssetLabel: assetLabel,
      });
      applyUpdate(next, `Uploaded "${file.name}" and linked it to ${assetLabel}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload document.");
    }
  };

  const handleDocVaultUpload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!docFile) {
      setError("Please select a document file to upload.");
      return;
    }
    const mimeType = inferMimeType(docFile);
    if (!Object.values(ALLOWED_EXT_MIMES).includes(mimeType)) {
      setError("Supported document formats: PDF, PNG, JPEG, WebP, or plain text (.txt).");
      return;
    }
    setUploadingDoc(true);
    setError("");
    try {
      const fileBase64 = await readFileAsBase64(docFile);
      const matched = allLinkableAssets.find((a) => a.key === docAssetRef);
      const uploadedName = docFile.name;
      const next = await apiUploadVaultDoc(familyId, {
        fileName: uploadedName,
        mimeType,
        fileBase64,
        docCategory,
        linkedAssetKind: matched ? matched.kind : "none",
        linkedAssetId: matched?.id,
        linkedAssetLabel: matched?.label || "",
        notes: docNotes,
        expiryDate: docExpiryDate || undefined,
      });
      setDocFile(null);
      if (docInputRef.current) docInputRef.current.value = "";
      setDocNotes("");
      setDocExpiryDate("");
      setDocAssetRef("none");
      applyUpdate(next, `Document "${uploadedName}" saved in Document Vault.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploadingDoc(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-[15px] text-[#5B6963]">
        Loading My Financial Vault...
      </div>
    );
  }

  if (!bundle) {
    return (
      <div className="rounded-xl border border-[#E6C7C7] bg-[#FDF5F5] p-8 text-center space-y-3">
        <p className="text-[14.5px] font-medium text-[#7D2929]">
          {error || "Unable to open this financial vault."}
        </p>
        <p className="text-[13px] text-[#5B6963]">
          If your permissions were changed recently, ask the Primary Account Holder to review your access in Access & Permissions.
        </p>
      </div>
    );
  }

  const subTabs: Array<{ id: VaultSubTab; label: string }> = [
    { id: "completeness", label: "Completeness" },
    { id: "profile", label: "Personal Profile" },
    { id: "banks", label: `Banks (${bundle.banks.length})` },
    { id: "insurance", label: `Insurance (${bundle.policies.length})` },
    { id: "investments", label: `Investments (${bundle.investments.length})` },
    { id: "properties", label: `Property & Loans (${bundle.properties.length})` },
    { id: "nominees", label: `Nominees (${bundle.nominees.length})` },
    { id: "documents", label: `Documents (${bundle.documents.length})` },
    { id: "instructions", label: "Instructions" },
  ];

  const startEditBank = (b: BankAccountRecord) => {
    setEditingBankId(b.id);
    setBankForm({
      bankName: b.bankName,
      branch: b.branch,
      accountType: b.accountType,
      accountNumber: "",
      ifsc: b.ifsc,
      jointHolder: b.jointHolder,
      nomineeName: b.nomineeName,
      nomineeRelation: b.nomineeRelation,
      status: b.status,
      institutionVerified: b.institutionVerified,
      notes: b.notes,
    });
    setNotice("");
    setError("");
  };

  const startEditIns = (p: InsurancePolicyRecord) => {
    setEditingInsId(p.id);
    setInsForm({
      company: p.company,
      policyNumber: p.policyNumber,
      policyholder: p.policyholder,
      insuredPerson: p.insuredPerson,
      policyType: p.policyType,
      sumAssured: p.sumAssured,
      startDate: p.startDate,
      expiryDate: p.expiryDate,
      premiumDetails: p.premiumDetails,
      nomineeName: p.nomineeName,
      nomineeRelation: p.nomineeRelation,
      agentContact: p.agentContact,
      institutionVerified: p.institutionVerified,
      notes: p.notes,
    });
    setNotice("");
    setError("");
  };

  const startEditInv = (i: InvestmentRecord) => {
    setEditingInvId(i.id);
    setInvForm({
      investmentType: i.investmentType,
      institution: i.institution,
      accountReference: i.accountReference,
      holderName: i.holderName,
      nomineeName: i.nomineeName,
      nomineeRelation: i.nomineeRelation,
      institutionVerified: i.institutionVerified,
      notes: i.notes,
    });
    setNotice("");
    setError("");
  };

  const startEditProp = (p: PropertyLiabilityRecord) => {
    setEditingPropId(p.id);
    setPropForm({
      kind: p.kind,
      category: p.category,
      title: p.title,
      institutionOrLocation: p.institutionOrLocation,
      reference: p.reference,
      estimatedAmount: p.estimatedAmount,
      coOwnerOrGuarantor: p.coOwnerOrGuarantor,
      nomineeName: p.nomineeName,
      institutionVerified: p.institutionVerified,
      notes: p.notes,
    });
    setNotice("");
    setError("");
  };

  const startEditNominee = (n: NomineeRecord) => {
    setEditingNomineeId(n.id);
    setNomForm({
      fullName: n.fullName,
      relationship: n.relationship,
      contactInfo: n.contactInfo,
      dateOfBirth: n.dateOfBirth,
      isMinor: n.isMinor,
      guardianNote: n.guardianNote,
    });
    setNotice("");
    setError("");
  };

  const startEditMapping = (m: NomineeMappingRecord) => {
    setEditingMappingId(m.id);
    setMapForm({
      nomineeId: m.nomineeId,
      assetRef: `${m.assetKind}:${m.assetId}`,
      sharePercent: String(m.sharePercent),
      nominationDate: m.nominationDate,
      institutionVerified: m.institutionVerified,
      statusNote: m.statusNote,
    });
    setNotice("");
    setError("");
  };

  const renderLinkedDocs = (docs: VaultDocumentRecord[]) => {
    if (docs.length === 0) return null;
    return (
      <div className="mt-2.5 flex flex-wrap gap-2">
        {docs.map((doc) => (
          <button
            key={doc.id}
            type="button"
            onClick={() => setPreviewDoc(doc)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D4E2DA] bg-[#F3F7F5] px-2.5 py-1 text-[12px] font-medium text-[#163C2E] hover:bg-[#E7F0EB] cursor-pointer"
          >
            <FileText className="h-3 w-3 shrink-0" />
            <span className="max-w-[180px] truncate">{doc.originalName}</span>
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E0DAD0] pb-5">
        <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">
          Phase 2 · Private Asset Registry
        </p>
        <h1 className="mt-1.5 font-serif text-[36px] font-semibold text-[#14201C]">
          My Financial Vault
        </h1>
        <p className="mt-1 text-[14.5px] text-[#5B6963]">
          Record your personal profile, bank accounts, insurance, investments, retirement accounts (PPF, EPF, NPS, Pension), property, liabilities, nominees, documents, and family instructions.
        </p>
      </div>

      {onOpenReadiness && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] px-4 py-3.5">
          <div className="flex items-start sm:items-center gap-2.5 text-[13.5px] text-[#163C2E]">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              Review nominee status, missing evidence, recommended next steps, and your printable Emergency Guide in the Readiness &amp; Nominee Centre.
            </span>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenReadiness("nominees")}
              className="rounded-lg border border-[#163C2E] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#163C2E] hover:bg-[#FAF8F4] cursor-pointer"
            >
              My Nominees
            </button>
            <button
              type="button"
              onClick={() => onOpenReadiness("dashboard")}
              className="rounded-lg bg-[#163C2E] px-3 py-1.5 text-[12.5px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
            >
              Open Readiness Centre
            </button>
          </div>
        </div>
      )}

      {!canEdit && (
        <div className="flex items-center gap-2.5 rounded-lg border border-[#E0DAD0] bg-[#F2EEE6]/80 px-4 py-3 text-[13.5px] text-[#384540]">
          <Lock className="h-4 w-4 text-[#163C2E] shrink-0" />
          <span>Read-only access. Your current role can view permitted records and documents but cannot add, edit, or delete entries.</span>
        </div>
      )}

      {/* Sub-navigation bar */}
      <div className="flex flex-wrap gap-1 border-b border-[#E0DAD0]">
        {subTabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setError("");
              setNotice("");
              setTab(item.id);
            }}
            className={`px-3.5 py-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === item.id
                ? "border-[#163C2E] text-[#163C2E]"
                : "border-transparent text-[#5B6963] hover:text-[#163C2E]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-4 py-3 text-[13.5px] text-[#7D2929]">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-lg border border-[#D4E2DA] bg-[#F3F7F5] px-4 py-3 text-[13.5px] text-[#163C2E]">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* -------- 1. FINANCIAL COMPLETENESS & BLIND SPOTS -------- */}
      {tab === "completeness" && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-[#E0DAD0] divide-y lg:divide-y-0 sm:divide-x divide-[#E0DAD0]">
            {[
              { label: "Bank Accounts", value: bundle.completeness.bankAccountsCount },
              { label: "Insurance Policies", value: bundle.completeness.insurancePoliciesCount },
              { label: "Investment & Retirement", value: bundle.completeness.investmentAccountsCount },
              {
                label: "Nominee Completion",
                value: `${bundle.completeness.nomineeCompletionPct}%`,
                sub: `${bundle.completeness.assetsWithNominee} / ${bundle.completeness.totalTrackableAssets} records`,
              },
            ].map((s) => (
              <div key={s.label} className="py-5 sm:px-5 first:sm:pl-0">
                <p className="text-[13px] text-[#5B6963]">{s.label}</p>
                <p className="mt-1 font-serif text-[34px] font-semibold text-[#14201C] tabular-nums">
                  {s.value}
                </p>
                {s.sub && <p className="text-[12px] text-[#5B6963]">{s.sub}</p>}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
              <h2 className="font-serif text-[25px] font-semibold text-[#14201C]">
                Financial Blind Spots
              </h2>
              {bundle.completeness.blindSpots.length === 0 ? (
                <p className="text-[14px] text-[#163C2E]">
                  All core financial categories and key instructions have at least one record.
                </p>
              ) : (
                <ul className="space-y-3">
                  {bundle.completeness.blindSpots.map((spot) => (
                    <li
                      key={spot.category}
                      className="rounded-lg border border-[#E2D5B8] bg-[#FCF9F2] p-3.5 text-[13.5px]"
                    >
                      <p className="font-semibold text-[#14201C]">{spot.category}</p>
                      <p className="mt-0.5 text-[#4A4335]">{spot.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="lg:col-span-6 space-y-6">
              <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
                <h3 className="font-serif text-[22px] font-semibold text-[#14201C]">
                  Missing Nominee Warnings ({bundle.completeness.missingNominees?.length ?? 0})
                </h3>
                {!bundle.completeness.missingNominees || bundle.completeness.missingNominees.length === 0 ? (
                  <p className="text-[13.5px] text-[#5B6963]">
                    {bundle.completeness.totalTrackableAssets === 0
                      ? "Add your first asset to track nominee coverage."
                      : "Every recorded asset has nominee information recorded."}
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E7E1D5] text-[13.5px] text-[#384540]">
                    {bundle.completeness.missingNominees.slice(0, 6).map((w) => (
                      <li key={`nom-${w.kind}-${w.id}`} className="py-2 flex items-center justify-between gap-2">
                        <span>{w.label}</span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setMapForm((prev) => ({ ...prev, assetRef: `${w.kind}:${w.id}` }));
                              setTab("nominees");
                            }}
                            className="text-[12.5px] font-medium text-[#163C2E] hover:underline cursor-pointer shrink-0"
                          >
                            Assign
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
                <h3 className="font-serif text-[22px] font-semibold text-[#14201C]">
                  Missing Document Warnings ({bundle.completeness.missingDocumentWarnings.length})
                </h3>
                {bundle.completeness.missingDocumentWarnings.length === 0 ? (
                  <p className="text-[13.5px] text-[#5B6963]">
                    {bundle.completeness.totalTrackableAssets === 0
                      ? "Add your first asset to track supporting documents."
                      : "Every recorded asset has at least one linked document."}
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E7E1D5] text-[13.5px] text-[#384540]">
                    {bundle.completeness.missingDocumentWarnings.slice(0, 6).map((w) => (
                      <li key={`${w.kind}-${w.id}`} className="py-2 flex items-center justify-between gap-2">
                        <span>{w.label}</span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setDocAssetRef(`${w.kind}:${w.id}`);
                              setTab("documents");
                            }}
                            className="text-[12.5px] font-medium text-[#163C2E] hover:underline cursor-pointer shrink-0"
                          >
                            Upload
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
                <h3 className="font-serif text-[22px] font-semibold text-[#14201C]">
                  Assets Requiring Verification ({bundle.completeness.unverifiedAssets.length})
                </h3>
                {bundle.completeness.unverifiedAssets.length === 0 ? (
                  <p className="text-[13.5px] text-[#5B6963]">
                    No unverified records flagged.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E7E1D5] text-[13.5px] text-[#384540]">
                    {bundle.completeness.unverifiedAssets.slice(0, 6).map((w) => (
                      <li key={`${w.kind}-${w.id}`} className="py-2">
                        {w.label}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* -------- 2. PERSONAL PROFILE -------- */}
      {tab === "profile" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const next = await apiSaveVaultProfile(familyId, profForm);
              setProfForm((p) => ({ ...p, pan: "", aadhaarRef: "" }));
              applyUpdate(next, "Personal profile saved securely. Sensitive PAN is encrypted at rest.");
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not save profile.");
            }
          }}
          className="rounded-xl border border-[#E0DAD0] bg-white p-6 lg:p-8 space-y-5 max-w-[820px]"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input type="text" placeholder="Full legal name" value={profForm.fullLegalName} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, fullLegalName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input type="date" aria-label="Date of birth" value={profForm.dateOfBirth} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, dateOfBirth: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <div>
              <input type="password" placeholder={bundle.profile.panMasked ? `PAN saved (${bundle.profile.panMasked}) — enter to update` : "PAN (encrypted at rest)"} value={profForm.pan} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, pan: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
              <p className="mt-1 text-[11.5px] text-[#5B6963]">Stored encrypted on server; displayed masked only.</p>
            </div>
            <div>
              <input type="text" maxLength={16} placeholder={bundle.profile.aadhaarLast4 ? `Aadhaar ending ••••${bundle.profile.aadhaarLast4} — update last 4` : "Masked Aadhaar (last 4 digits only)"} value={profForm.aadhaarRef} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, aadhaarRef: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
              <p className="mt-1 text-[11.5px] text-[#5B6963]">Only the last 4 digits are retained.</p>
            </div>
            <input type="email" placeholder="Email address" value={profForm.email} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, email: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input type="tel" placeholder="Phone number" value={profForm.phone} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, phone: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <select value={profForm.maritalStatus} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, maritalStatus: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]">
              <option value="">Marital status</option>
              <option value="Single">Single</option>
              <option value="Married">Married</option>
              <option value="Widowed">Widowed</option>
              <option value="Divorced">Divorced</option>
            </select>
            <input type="text" placeholder="Emergency contact name & phone" value={profForm.emergencyContact} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, emergencyContact: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          </div>
          <textarea rows={2} placeholder="Residential address" value={profForm.address} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, address: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          <textarea rows={2} placeholder="Family relationships summary" value={profForm.familyRelationshipsNote} disabled={!canEdit} onChange={(e) => setProfForm({ ...profForm, familyRelationshipsNote: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          {canEdit && (
            <button type="submit" className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] cursor-pointer">
              Save Personal Profile
            </button>
          )}
        </form>
      )}

      {/* -------- 3. BANK ACCOUNTS -------- */}
      {tab === "banks" && (
        <div className="space-y-6">
          {canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const next = await apiSaveBank(familyId, bankForm, editingBankId || undefined);
                  const wasEdit = Boolean(editingBankId);
                  resetBankForm();
                  applyUpdate(next, wasEdit ? "Bank account updated." : "Bank account added.");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not save bank account.");
                }
              }}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
            >
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                {editingBankId ? "Edit Bank Account" : "Add Bank Account"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <input required placeholder="Bank name" value={bankForm.bankName} onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Branch" value={bankForm.branch} onChange={(e) => setBankForm({ ...bankForm, branch: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <select value={bankForm.accountType} onChange={(e) => setBankForm({ ...bankForm, accountType: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  <option>Savings</option><option>Current</option><option>Salary</option><option>NRE / NRO</option><option>Joint Savings</option>
                </select>
                <input placeholder={editingBankId ? "New account number (optional)" : "Account number (stored masked)"} value={bankForm.accountNumber} onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="IFSC code" value={bankForm.ifsc} onChange={(e) => setBankForm({ ...bankForm, ifsc: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Joint account holder" value={bankForm.jointHolder} onChange={(e) => setBankForm({ ...bankForm, jointHolder: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Nominee name" value={bankForm.nomineeName} onChange={(e) => setBankForm({ ...bankForm, nomineeName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Nominee relationship" value={bankForm.nomineeRelation} onChange={(e) => setBankForm({ ...bankForm, nomineeRelation: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <select value={bankForm.status} onChange={(e) => setBankForm({ ...bankForm, status: e.target.value as BankAccountRecord["status"] })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  <option>Active</option><option>Joint</option><option>Dormant</option><option>Closed</option>
                </select>
              </div>
              <input placeholder="Notes (e.g., locker attached, passbook shelf location)" value={bankForm.notes} onChange={(e) => setBankForm({ ...bankForm, notes: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              <label className="inline-flex items-center gap-2 text-[13px] text-[#384540]">
                <input type="checkbox" checked={bankForm.institutionVerified} onChange={(e) => setBankForm({ ...bankForm, institutionVerified: e.target.checked })} className="accent-[#163C2E]" />
                <span>Nomination verified with bank</span>
              </label>
              <div className="flex gap-2.5">
                <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#163C2E] px-5 py-2 text-[13.5px] font-medium text-[#FAF8F4] cursor-pointer">
                  <Plus className="h-4 w-4" />
                  <span>{editingBankId ? "Update Account" : "Save Account"}</span>
                </button>
                {editingBankId && (
                  <button type="button" onClick={resetBankForm} className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer">Cancel</button>
                )}
              </div>
            </form>
          )}

          <div className="space-y-3">
            {bundle.banks.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">No bank accounts recorded yet.</p>
            ) : (
              bundle.banks.map((b) => (
                <article key={b.id} className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-serif text-[22px] font-semibold text-[#14201C]">
                      {b.bankName} · {b.accountType}
                    </p>
                    <p className="text-[13px] text-[#5B6963] font-mono tabular-nums">
                      {b.accountNumberMasked} {b.ifsc ? `· IFSC ${b.ifsc}` : ""} {b.branch ? `· ${b.branch}` : ""}
                    </p>
                    <p className="text-[13px] text-[#384540]">
                      Status: {b.status} · Nominee: {b.nomineeName ? `${b.nomineeName}${b.nomineeRelation ? ` (${b.nomineeRelation})` : ""}` : "Missing"} · {b.institutionVerified ? "Verified" : "Pending verification"}
                    </p>
                    {b.jointHolder && <p className="text-[12.5px] text-[#5B6963]">Joint holder: {b.jointHolder}</p>}
                    {b.notes && <p className="text-[12.5px] text-[#5B6963]">{b.notes}</p>}
                    {renderLinkedDocs(getLinkedDocs("bank", b.id))}
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer hover:bg-[#F2EEE6]">
                        <Upload className="h-3.5 w-3.5" />
                        <span>Upload</span>
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void handleQuickUpload(f, "Passbooks", "bank", b.id, `Bank · ${b.bankName}`);
                          }}
                        />
                      </label>
                      <button type="button" onClick={() => startEditBank(b)} className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer"><Pencil className="h-3.5 w-3.5" />Edit</button>
                      <button type="button" aria-label={`Delete ${b.bankName}`} onClick={() => void runDelete(() => apiDeleteBank(familyId, b.id), "Bank account removed.", "Could not remove bank account.")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* -------- 4. INSURANCE -------- */}
      {tab === "insurance" && (
        <div className="space-y-6">
          {canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const next = await apiSaveInsurance(familyId, insForm, editingInsId || undefined);
                  const wasEdit = Boolean(editingInsId);
                  resetInsForm();
                  applyUpdate(next, wasEdit ? "Insurance policy updated." : "Insurance policy added.");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not save policy.");
                }
              }}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
            >
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                {editingInsId ? "Edit Insurance Policy" : "Add Insurance Policy"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <input required placeholder="Insurance company" value={insForm.company} onChange={(e) => setInsForm({ ...insForm, company: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <select value={insForm.policyType} onChange={(e) => setInsForm({ ...insForm, policyType: e.target.value as InsuranceType })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  {INSURANCE_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
                <input placeholder="Policy number" value={insForm.policyNumber} onChange={(e) => setInsForm({ ...insForm, policyNumber: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Policyholder" value={insForm.policyholder} onChange={(e) => setInsForm({ ...insForm, policyholder: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Insured person" value={insForm.insuredPerson} onChange={(e) => setInsForm({ ...insForm, insuredPerson: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Sum assured" value={insForm.sumAssured} onChange={(e) => setInsForm({ ...insForm, sumAssured: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input type="date" aria-label="Start date" value={insForm.startDate} onChange={(e) => setInsForm({ ...insForm, startDate: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input type="date" aria-label="Expiry date" value={insForm.expiryDate} onChange={(e) => setInsForm({ ...insForm, expiryDate: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Premium details (e.g., Annual)" value={insForm.premiumDetails} onChange={(e) => setInsForm({ ...insForm, premiumDetails: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Nominee name" value={insForm.nomineeName} onChange={(e) => setInsForm({ ...insForm, nomineeName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Nominee relationship" value={insForm.nomineeRelation} onChange={(e) => setInsForm({ ...insForm, nomineeRelation: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Agent contact" value={insForm.agentContact} onChange={(e) => setInsForm({ ...insForm, agentContact: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              </div>
              <input placeholder="Notes (optional)" value={insForm.notes} onChange={(e) => setInsForm({ ...insForm, notes: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              <label className="inline-flex items-center gap-2 text-[13px] text-[#384540]">
                <input type="checkbox" checked={insForm.institutionVerified} onChange={(e) => setInsForm({ ...insForm, institutionVerified: e.target.checked })} className="accent-[#163C2E]" />
                <span>Nomination verified with insurer</span>
              </label>
              <div className="flex gap-2.5">
                <button type="submit" className="rounded-lg bg-[#163C2E] px-5 py-2 text-[13.5px] font-medium text-[#FAF8F4] cursor-pointer">{editingInsId ? "Update Policy" : "Save Policy"}</button>
                {editingInsId && <button type="button" onClick={resetInsForm} className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer">Cancel</button>}
              </div>
            </form>
          )}

          <div className="space-y-3">
            {bundle.policies.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">No insurance policies recorded yet.</p>
            ) : (
              bundle.policies.map((p) => (
                <article key={p.id} className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-serif text-[22px] font-semibold text-[#14201C]">{p.company} · {p.policyType}</p>
                    <p className="text-[13px] text-[#5B6963] font-mono">Policy {p.policyNumberMasked} {p.sumAssured ? `· Cover ${p.sumAssured}` : ""}</p>
                    <p className="text-[13px] text-[#384540]">
                      Nominee: {p.nomineeName ? `${p.nomineeName}${p.nomineeRelation ? ` (${p.nomineeRelation})` : ""}` : "Missing"} {p.expiryDate ? `· Expires ${formatReadableDate(p.expiryDate)}` : ""} · {p.institutionVerified ? "Verified" : "Unverified"}
                    </p>
                    {p.agentContact && <p className="text-[12.5px] text-[#5B6963]">Agent: {p.agentContact}</p>}
                    {p.notes && <p className="text-[12.5px] text-[#5B6963]">{p.notes}</p>}
                    {renderLinkedDocs(getLinkedDocs("insurance", p.id))}
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer hover:bg-[#F2EEE6]">
                        <Upload className="h-3.5 w-3.5" /><span>Policy PDF</span>
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void handleQuickUpload(f, "Insurance Policies", "insurance", p.id, `Insurance · ${p.company}`);
                          }}
                        />
                      </label>
                      <button type="button" onClick={() => startEditIns(p)} className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer"><Pencil className="h-3.5 w-3.5" />Edit</button>
                      <button type="button" aria-label={`Delete ${p.company}`} onClick={() => void runDelete(() => apiDeleteInsurance(familyId, p.id), "Policy removed.", "Could not remove policy.")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* -------- 5. INVESTMENTS & RETIREMENT -------- */}
      {tab === "investments" && (
        <div className="space-y-6">
          {canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const next = await apiSaveInvestment(familyId, invForm, editingInvId || undefined);
                  const wasEdit = Boolean(editingInvId);
                  resetInvForm();
                  applyUpdate(next, wasEdit ? "Investment updated." : "Investment recorded.");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not save investment.");
                }
              }}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
            >
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                {editingInvId ? "Edit Investment / Retirement Account" : "Add Investment / Retirement Account"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <select value={invForm.investmentType} onChange={(e) => setInvForm({ ...invForm, investmentType: e.target.value as InvestmentType })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  {INVESTMENT_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
                <input required placeholder="AMC / Broker / Bank / Authority" value={invForm.institution} onChange={(e) => setInvForm({ ...invForm, institution: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Folio / Demat / UAN / PRAN / FD ref" value={invForm.accountReference} onChange={(e) => setInvForm({ ...invForm, accountReference: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Account holder name" value={invForm.holderName} onChange={(e) => setInvForm({ ...invForm, holderName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Nominee name" value={invForm.nomineeName} onChange={(e) => setInvForm({ ...invForm, nomineeName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Nominee relationship" value={invForm.nomineeRelation} onChange={(e) => setInvForm({ ...invForm, nomineeRelation: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              </div>
              <input placeholder="Notes (e.g., maturity date, employer EPF office, advisor contact)" value={invForm.notes} onChange={(e) => setInvForm({ ...invForm, notes: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              <label className="inline-flex items-center gap-2 text-[13px] text-[#384540]">
                <input type="checkbox" checked={invForm.institutionVerified} onChange={(e) => setInvForm({ ...invForm, institutionVerified: e.target.checked })} className="accent-[#163C2E]" />
                <span>Nomination verified with institution</span>
              </label>
              <div className="flex gap-2.5">
                <button type="submit" className="rounded-lg bg-[#163C2E] px-5 py-2 text-[13.5px] font-medium text-[#FAF8F4] cursor-pointer">{editingInvId ? "Update Account" : "Save Investment"}</button>
                {editingInvId && <button type="button" onClick={resetInvForm} className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer">Cancel</button>}
              </div>
            </form>
          )}

          <div className="space-y-3">
            {bundle.investments.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">No investment or retirement accounts recorded yet.</p>
            ) : (
              bundle.investments.map((i) => (
                <article key={i.id} className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-serif text-[22px] font-semibold text-[#14201C]">{i.institution} · {i.investmentType}</p>
                    <p className="text-[13px] text-[#5B6963] font-mono">Ref {i.accountReferenceMasked}{i.holderName ? ` · Holder: ${i.holderName}` : ""}</p>
                    <p className="text-[13px] text-[#384540]">
                      Nominee: {i.nomineeName ? `${i.nomineeName}${i.nomineeRelation ? ` (${i.nomineeRelation})` : ""}` : "Missing"} · {i.institutionVerified ? "Verified" : "Unverified"}
                    </p>
                    {i.notes && <p className="text-[12.5px] text-[#5B6963]">{i.notes}</p>}
                    {renderLinkedDocs(getLinkedDocs("investment", i.id))}
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer hover:bg-[#F2EEE6]">
                        <Upload className="h-3.5 w-3.5" /><span>Statement</span>
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void handleQuickUpload(f, "Investment Statements", "investment", i.id, `Investment · ${i.institution}`);
                          }}
                        />
                      </label>
                      <button type="button" onClick={() => startEditInv(i)} className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer"><Pencil className="h-3.5 w-3.5" />Edit</button>
                      <button type="button" aria-label={`Delete ${i.institution}`} onClick={() => void runDelete(() => apiDeleteInvestment(familyId, i.id), "Investment removed.", "Could not remove investment.")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* -------- 6. PROPERTY & LIABILITIES -------- */}
      {tab === "properties" && (
        <div className="space-y-6">
          {canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const next = await apiSaveProperty(familyId, propForm, editingPropId || undefined);
                  const wasEdit = Boolean(editingPropId);
                  resetPropForm();
                  applyUpdate(next, wasEdit ? "Record updated." : "Property / liability record added.");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not save record.");
                }
              }}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
            >
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                {editingPropId ? "Edit Record" : "Add Property, Valuable, or Liability"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <select value={propForm.kind} onChange={(e) => setPropForm({ ...propForm, kind: e.target.value as "Asset" | "Liability" })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  <option value="Asset">Asset / Ownership</option><option value="Liability">Loan / Obligation</option>
                </select>
                <select value={propForm.category} onChange={(e) => setPropForm({ ...propForm, category: e.target.value as PropertyCategory })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  {PROPERTY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
                <input required placeholder="Title / description" value={propForm.title} onChange={(e) => setPropForm({ ...propForm, title: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Location or lender" value={propForm.institutionOrLocation} onChange={(e) => setPropForm({ ...propForm, institutionOrLocation: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Deed / reg / loan reference" value={propForm.reference} onChange={(e) => setPropForm({ ...propForm, reference: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Value / outstanding note (optional)" value={propForm.estimatedAmount} onChange={(e) => setPropForm({ ...propForm, estimatedAmount: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Co-owner / guarantor" value={propForm.coOwnerOrGuarantor} onChange={(e) => setPropForm({ ...propForm, coOwnerOrGuarantor: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Nominee / beneficiary note" value={propForm.nomineeName} onChange={(e) => setPropForm({ ...propForm, nomineeName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              </div>
              <input placeholder="Notes (e.g., original deed location, repayment schedule)" value={propForm.notes} onChange={(e) => setPropForm({ ...propForm, notes: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              <label className="inline-flex items-center gap-2 text-[13px] text-[#384540]">
                <input type="checkbox" checked={propForm.institutionVerified} onChange={(e) => setPropForm({ ...propForm, institutionVerified: e.target.checked })} className="accent-[#163C2E]" />
                <span>Details verified with lender / registry</span>
              </label>
              <div className="flex gap-2.5">
                <button type="submit" className="rounded-lg bg-[#163C2E] px-5 py-2 text-[13.5px] font-medium text-[#FAF8F4] cursor-pointer">{editingPropId ? "Update Record" : "Save Record"}</button>
                {editingPropId && <button type="button" onClick={resetPropForm} className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer">Cancel</button>}
              </div>
            </form>
          )}

          <div className="space-y-3">
            {bundle.properties.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">No property or liability records added yet.</p>
            ) : (
              bundle.properties.map((p) => (
                <article key={p.id} className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-serif text-[22px] font-semibold text-[#14201C]">{p.title}</p>
                    <p className="text-[13px] text-[#5B6963]">{p.kind} · {p.category} {p.institutionOrLocation ? `· ${p.institutionOrLocation}` : ""}</p>
                    <p className="text-[13px] text-[#384540]">
                      Ref {p.referenceMasked} {p.estimatedAmount ? `· ${p.estimatedAmount}` : ""} · Nominee: {p.nomineeName || "Missing"} · {p.institutionVerified ? "Verified" : "Unverified"}
                    </p>
                    {p.coOwnerOrGuarantor && <p className="text-[12.5px] text-[#5B6963]">Co-owner / guarantor: {p.coOwnerOrGuarantor}</p>}
                    {p.notes && <p className="text-[12.5px] text-[#5B6963]">{p.notes}</p>}
                    {renderLinkedDocs(getLinkedDocs("property", p.id))}
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer hover:bg-[#F2EEE6]">
                        <Upload className="h-3.5 w-3.5" /><span>Doc</span>
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void handleQuickUpload(f, "Property Documents", "property", p.id, `${p.kind} · ${p.title}`);
                          }}
                        />
                      </label>
                      <button type="button" onClick={() => startEditProp(p)} className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer"><Pencil className="h-3.5 w-3.5" />Edit</button>
                      <button type="button" aria-label={`Delete ${p.title}`} onClick={() => void runDelete(() => apiDeleteProperty(familyId, p.id), "Record removed.", "Could not remove record.")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* -------- 7. NOMINEE MANAGEMENT -------- */}
      {tab === "nominees" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E2D5B8] bg-[#FCF9F2] p-4 text-[13.5px] text-[#4A4335]">
            A nominee does not automatically become the sole legal heir or beneficial owner. For many asset classes, a nominee serves as a custodian authorized to receive funds on behalf of lawful heirs. Always verify applicable succession laws.
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {canEdit && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const next = editingNomineeId
                      ? await apiUpdateNominee(familyId, editingNomineeId, nomForm)
                      : await apiAddNominee(familyId, nomForm);
                    const wasEdit = Boolean(editingNomineeId);
                    resetNomineeForm();
                    applyUpdate(next, wasEdit ? "Nominee updated." : "Nominee added to directory.");
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Could not save nominee.");
                  }
                }}
                className="lg:col-span-5 rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3.5 h-fit"
              >
                <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                  {editingNomineeId ? "Edit Nominee" : "Add Nominee"}
                </h2>
                <input required placeholder="Full name" value={nomForm.fullName} onChange={(e) => setNomForm({ ...nomForm, fullName: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input required placeholder="Relationship" value={nomForm.relationship} onChange={(e) => setNomForm({ ...nomForm, relationship: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Phone / email" value={nomForm.contactInfo} onChange={(e) => setNomForm({ ...nomForm, contactInfo: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input type="date" aria-label="Nominee date of birth" value={nomForm.dateOfBirth} onChange={(e) => setNomForm({ ...nomForm, dateOfBirth: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <label className="inline-flex items-center gap-2 text-[13px] text-[#384540]">
                  <input type="checkbox" checked={nomForm.isMinor} onChange={(e) => setNomForm({ ...nomForm, isMinor: e.target.checked })} className="accent-[#163C2E]" />
                  <span>Nominee is a minor</span>
                </label>
                {nomForm.isMinor && (
                  <input placeholder="Guardian name & contact" value={nomForm.guardianNote} onChange={(e) => setNomForm({ ...nomForm, guardianNote: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                )}
                <div className="flex gap-2">
                  <button type="submit" className="flex-1 rounded-lg bg-[#163C2E] px-5 py-2 text-[14px] font-medium text-[#FAF8F4] cursor-pointer">
                    {editingNomineeId ? "Update Nominee" : "Save Nominee"}
                  </button>
                  {editingNomineeId && (
                    <button type="button" onClick={resetNomineeForm} className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer">
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}

            <div className={`${canEdit ? "lg:col-span-7" : "lg:col-span-12"} space-y-4`}>
              {bundle.nominees.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">No nominees added yet.</p>
              ) : (
                bundle.nominees.map((n) => (
                  <div key={n.id} className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#14201C]">{n.fullName} {n.isMinor ? "(Minor)" : ""}</p>
                      <p className="text-[13px] text-[#5B6963]">
                        {n.relationship} {n.contactInfo ? `· ${n.contactInfo}` : ""} {n.dateOfBirth ? `· DOB ${formatReadableDate(n.dateOfBirth)}` : ""}
                      </p>
                      {n.guardianNote && <p className="text-[12.5px] text-[#384540]">Guardian: {n.guardianNote}</p>}
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button type="button" onClick={() => startEditNominee(n)} className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer"><Pencil className="h-3.5 w-3.5" />Edit</button>
                        <button type="button" aria-label={`Delete ${n.fullName}`} onClick={() => void runDelete(() => apiDeleteNominee(familyId, n.id), "Nominee removed.", "Could not remove nominee.")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    )}
                  </div>
                ))
              )}

              {canEdit && bundle.nominees.length > 0 && allLinkableAssets.length > 0 && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (editingMappingId) {
                      try {
                        const next = await apiUpdateNomineeMapping(familyId, editingMappingId, {
                          sharePercent: Number(mapForm.sharePercent),
                          nominationDate: mapForm.nominationDate,
                          institutionVerified: mapForm.institutionVerified,
                          statusNote: mapForm.statusNote,
                        });
                        resetMappingForm();
                        applyUpdate(next, "Nominee mapping updated.");
                      } catch (err) {
                        setError(err instanceof Error ? err.message : "Could not update mapping.");
                      }
                      return;
                    }
                    const matched = allLinkableAssets.find((a) => a.key === mapForm.assetRef);
                    if (!mapForm.nomineeId || !matched) {
                      setError("Please select both a nominee and an asset to create a mapping.");
                      return;
                    }
                    try {
                      const next = await apiAddNomineeMapping(familyId, {
                        nomineeId: mapForm.nomineeId,
                        assetKind: matched.kind,
                        assetId: matched.id,
                        assetLabel: matched.label,
                        sharePercent: Number(mapForm.sharePercent),
                        nominationDate: mapForm.nominationDate,
                        institutionVerified: mapForm.institutionVerified,
                        statusNote: mapForm.statusNote,
                      });
                      resetMappingForm();
                      applyUpdate(next, "Nominee mapped to asset.");
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Could not map nominee.");
                    }
                  }}
                  className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3"
                >
                  <h3 className="font-serif text-[21px] font-semibold text-[#14201C]">
                    {editingMappingId ? "Edit Nominee Mapping" : "Map Nominee to Individual Asset"}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select required disabled={Boolean(editingMappingId)} value={mapForm.nomineeId} onChange={(e) => setMapForm({ ...mapForm, nomineeId: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px] disabled:opacity-60">
                      <option value="">Select nominee</option>
                      {bundle.nominees.map((n) => <option key={n.id} value={n.id}>{n.fullName}</option>)}
                    </select>
                    <select required disabled={Boolean(editingMappingId)} value={mapForm.assetRef} onChange={(e) => setMapForm({ ...mapForm, assetRef: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px] disabled:opacity-60">
                      <option value="">Select asset</option>
                      {allLinkableAssets.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                    </select>
                    <input type="number" min={1} max={100} value={mapForm.sharePercent} onChange={(e) => setMapForm({ ...mapForm, sharePercent: e.target.value })} placeholder="Share %" className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]" />
                    <input type="date" aria-label="Nomination date" value={mapForm.nominationDate} onChange={(e) => setMapForm({ ...mapForm, nominationDate: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]" />
                    <select value={mapForm.institutionVerified} onChange={(e) => setMapForm({ ...mapForm, institutionVerified: e.target.value as "Verified" | "Unverified" | "Pending" })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]">
                      <option value="Verified">Institution Verified</option>
                      <option value="Pending">Verification Pending</option>
                      <option value="Unverified">Unverified / Outdated</option>
                    </select>
                    <input placeholder="Status note (optional)" value={mapForm.statusNote} onChange={(e) => setMapForm({ ...mapForm, statusNote: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]" />
                  </div>
                  <div className="flex gap-2">
                    <button type="submit" className="rounded-lg bg-[#163C2E] px-5 py-2 text-[13.5px] font-medium text-[#FAF8F4] cursor-pointer">
                      {editingMappingId ? "Update Mapping" : "Add Mapping"}
                    </button>
                    {editingMappingId && (
                      <button type="button" onClick={resetMappingForm} className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer">
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              )}

              {bundle.nomineeMappings.length > 0 && (
                <div className="rounded-xl border border-[#E0DAD0] bg-white divide-y divide-[#E7E1D5]">
                  {bundle.nomineeMappings.map((m) => {
                    const nom = bundle.nominees.find((n) => n.id === m.nomineeId);
                    return (
                      <div key={m.id} className="p-4 flex items-center justify-between gap-3 text-[13.5px]">
                        <div>
                          <p className="font-semibold text-[#14201C]">{nom?.fullName || "Nominee"} → {m.assetLabel}</p>
                          <p className="text-[#5B6963]">
                            Share: {m.sharePercent}% · {m.institutionVerified} {m.nominationDate ? `· Dated ${formatReadableDate(m.nominationDate)}` : ""}
                          </p>
                          {m.statusNote && <p className="text-[12.5px] text-[#5B6963]">{m.statusNote}</p>}
                        </div>
                        {canEdit && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button type="button" onClick={() => startEditMapping(m)} className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-2.5 py-1 text-[12px] cursor-pointer"><Pencil className="h-3 w-3" />Edit</button>
                            <button type="button" aria-label={`Delete mapping ${m.assetLabel}`} onClick={() => void runDelete(() => apiDeleteNomineeMapping(familyId, m.id), "Mapping removed.", "Could not remove mapping.")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* -------- 8. DOCUMENT VAULT -------- */}
      {tab === "documents" && (
        <div className="space-y-6">
          {canEdit && (
            <form onSubmit={handleDocVaultUpload} className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">Upload Supporting Document</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <select value={docCategory} onChange={(e) => setDocCategory(e.target.value as VaultDocCategory)} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  {DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
                <select value={docAssetRef} onChange={(e) => setDocAssetRef(e.target.value)} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  <option value="none">General / Household Document</option>
                  {allLinkableAssets.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-2.5 rounded-lg border border-dashed border-[#C7BFB0] bg-[#FAF8F4] px-4 py-3.5 cursor-pointer text-[14px] text-[#384540]">
                <Upload className="h-4 w-4 text-[#163C2E]" />
                <span>{docFile ? `${docFile.name} (${formatSize(docFile.size)})` : "Choose PDF, PNG, JPEG, WebP, or TXT file (max 8 MB)"}</span>
                <input ref={docInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt" className="sr-only" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <input
                  placeholder="Document notes (optional)"
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2 text-[14px]"
                />
                <label className="flex items-center gap-2 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[12.5px] text-[#5B6963]">
                  <span className="shrink-0">Expiry:</span>
                  <input
                    type="date"
                    value={docExpiryDate}
                    onChange={(e) => setDocExpiryDate(e.target.value)}
                    className="w-full bg-transparent text-[13.5px] text-[#14201C] focus:outline-none"
                  />
                </label>
              </div>
              <button type="submit" disabled={uploadingDoc} className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer">
                {uploadingDoc ? "Uploading..." : "Upload to Document Vault"}
              </button>
            </form>
          )}

          {bundle.documents.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">No documents uploaded yet.</p>
          ) : (
            <div className="divide-y divide-[#E7E1D5] rounded-xl border border-[#E0DAD0] bg-white">
              {bundle.documents.map((doc) => (
                <div key={doc.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <FileText className="h-5 w-5 text-[#163C2E] mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-[#14201C] truncate">{doc.originalName}</p>
                      <p className="text-[12.5px] text-[#5B6963]">
                        {doc.docCategory} {doc.linkedAssetLabel ? `· ${doc.linkedAssetLabel}` : ""} · {formatSize(doc.sizeBytes)}
                        {doc.expiryDate ? ` · Expires ${formatReadableDate(doc.expiryDate)}` : ""}
                      </p>
                      {doc.notes && <p className="text-[12px] text-[#5B6963] mt-0.5">{doc.notes}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => setPreviewDoc(doc)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#163C2E] px-3 py-1.5 text-[12.5px] font-medium text-[#163C2E] cursor-pointer">
                      <Eye className="h-3.5 w-3.5" /><span>Preview</span>
                    </button>
                    {canEdit && (
                      <button type="button" aria-label={`Delete ${doc.originalName}`} onClick={() => void runDelete(() => apiDeleteVaultDoc(familyId, doc.id), "Document deleted.", "Could not delete document.")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* -------- 9. IMPORTANT INSTRUCTIONS -------- */}
      {tab === "instructions" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const next = await apiSaveInstructions(familyId, instForm);
              applyUpdate(next, "Important family instructions saved.");
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not save instructions.");
            }
          }}
          className="rounded-xl border border-[#E0DAD0] bg-white p-6 lg:p-8 space-y-5 max-w-[820px]"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input placeholder="Who should be contacted first (Name)" value={instForm.contactFirstName} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, contactFirstName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="Relationship" value={instForm.contactFirstRelation} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, contactFirstRelation: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="First contact phone" value={instForm.contactFirstPhone} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, contactFirstPhone: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="First contact email" value={instForm.contactFirstEmail} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, contactFirstEmail: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="Who should coordinate claims (Name)" value={instForm.claimCoordinatorName} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, claimCoordinatorName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="Claim coordinator contact" value={instForm.claimCoordinatorContact} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, claimCoordinatorContact: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          </div>
          <textarea rows={2} placeholder="Where original documents are stored (folder, locker, attorney office)" value={instForm.originalDocumentsLocation} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, originalDocumentsLocation: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E7E1D5]">
            <select value={instForm.hasWill} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, hasWill: e.target.value as "Yes" | "No" | "In Progress" })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]">
              <option value="No">Will Status: Not yet prepared</option>
              <option value="In Progress">Will Status: In progress</option>
              <option value="Yes">Will Status: Executed will exists</option>
            </select>
            <input placeholder="Will storage location" value={instForm.willLocation} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, willLocation: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="Executor name" value={instForm.executorName} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, executorName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="Executor contact" value={instForm.executorContact} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, executorContact: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="Guardian for minor beneficiaries (Name)" value={instForm.minorGuardianName} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, minorGuardianName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="Guardian contact details" value={instForm.minorGuardianContact} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, minorGuardianContact: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          </div>
          <textarea rows={2} placeholder="Additional family instructions" value={instForm.additionalNotes} disabled={!canEdit} onChange={(e) => setInstForm({ ...instForm, additionalNotes: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          {canEdit && (
            <button type="submit" className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] cursor-pointer">
              Save Important Instructions
            </button>
          )}
        </form>
      )}

      <DocumentPreviewModal familyId={familyId} doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}

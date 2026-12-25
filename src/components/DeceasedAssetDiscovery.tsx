import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileText,
  Lock,
  Pencil,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  apiCreateDiscoveryCase,
  apiDeleteDiscoveryCase,
  apiDeleteDiscoveryDoc,
  apiDeleteDiscoveryKnownAsset,
  apiDeleteDiscoveryPossibleAsset,
  apiFetchDiscoveryDocBlob,
  apiListDiscoveryCases,
  apiSaveDiscoveryKnownAsset,
  apiSaveDiscoveryPossibleAsset,
  apiUpdateDiscoveryCase,
  apiUploadDiscoveryDoc,
} from "../lib/discoveryApi";
import { formatReadableDate } from "../lib/storage";
import type {
  ClaimantCapacity,
  DiscoveryCaseRecord,
  DiscoveryCaseStatus,
  DiscoveryDocumentRecord,
  DiscoveryKnownAssetRecord,
  DiscoveryPossibleAssetRecord,
  PossibleAssetStatus,
  TriState,
} from "../types/discovery";
import { AiDocumentScannerPanel } from "./AiDocumentScannerPanel";
import { ClaimTrackerPanel } from "./ClaimTrackerPanel";
import { DiscoveryVaultNomineePanel } from "./DiscoveryVaultNomineePanel";
import { DocumentPreviewModal } from "./DocumentPreviewModal";
import { SmartClaimAssistantPanel } from "./SmartClaimAssistantPanel";

type DiscoveryTab =
  | "dashboard"
  | "vault"
  | "deceased"
  | "claimant"
  | "documents"
  | "scanner"
  | "known"
  | "possible"
  | "assistant"
  | "tracker";

interface DeceasedAssetDiscoveryProps {
  familyId: string;
  onChanged?: () => void;
}

const ASSET_CATEGORIES = [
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

const DOC_CATEGORIES = [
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

const POSSIBLE_STATUSES: PossibleAssetStatus[] = [
  "Unverified",
  "Awaiting User Review",
  "Verified",
  "Rejected",
  "Duplicate",
  "Uncertain",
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

export function DeceasedAssetDiscovery({ familyId, onChanged }: DeceasedAssetDiscoveryProps) {
  const [cases, setCases] = useState<DiscoveryCaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<DiscoveryTab>("dashboard");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  // Create new case quick form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDeathDate, setNewDeathDate] = useState("");
  const [newRelation, setNewRelation] = useState("");
  const [newKnowsAll, setNewKnowsAll] = useState<"Yes" | "I don't know all the details" | "Unknown">("I don't know all the details");

  // Edit forms hydrated from active case
  const [deceasedForm, setDeceasedForm] = useState({
    fullName: "",
    dateOfBirth: "",
    dateOfDeath: "",
    lastKnownAddress: "",
    pan: "",
    aadhaarRef: "",
    contactNumber: "",
    email: "",
    state: "",
    city: "",
  });

  const [claimantForm, setClaimantForm] = useState({
    fullName: "",
    relationship: "",
    contactNumber: "",
    email: "",
    identityDocRef: "",
    addressProofRef: "",
    capacity: "" as ClaimantCapacity,
  });

  const [legalForm, setLegalForm] = useState({
    deathCertificateAvailable: "Unknown" as TriState,
    willAvailable: "Unknown" as TriState,
    legalHeirCertificateAvailable: "Unknown" as TriState,
    multipleLegalHeirs: "Unknown" as TriState,
    minorNomineePresent: "Unknown" as TriState,
    ongoingDispute: "Unknown" as TriState,
    successionCertificateAvailable: "Unknown" as TriState,
    noNomineeKnown: "Unknown" as TriState,
    conflictingNomineeInfo: "Unknown" as TriState,
  });

  const [caseStatus, setCaseStatus] = useState<DiscoveryCaseStatus>("Draft");
  const [knowsAll, setKnowsAll] = useState<"Yes" | "I don't know all the details" | "Unknown">("Unknown");
  const [caseNotes, setCaseNotes] = useState("");

  // Document upload
  const [docCategory, setDocCategory] = useState(DOC_CATEGORIES[0]);
  const [docNotes, setDocNotes] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingLabel, setUploadingLabel] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DiscoveryDocumentRecord | null>(null);

  // Known asset form
  const [editingKnownId, setEditingKnownId] = useState<string | null>(null);
  const [knownForm, setKnownForm] = useState({
    category: ASSET_CATEGORIES[0],
    institution: "",
    reference: "",
    holderOrNominee: "",
    hasConflict: false,
    notes: "",
  });

  // Possible asset form
  const [editingPossibleId, setEditingPossibleId] = useState<string | null>(null);
  const [possibleForm, setPossibleForm] = useState({
    institutionName: "",
    assetCategory: ASSET_CATEGORIES[0],
    maskedReference: "",
    sourceDocumentId: "",
    sourcePageOrRef: "",
    nomineeName: "",
    discoveryDate: new Date().toISOString().slice(0, 10),
    status: "Unverified" as PossibleAssetStatus,
    notes: "",
  });

  const hydrateCaseForms = (c: DiscoveryCaseRecord) => {
    setDeceasedForm({
      fullName: c.deceased.fullName,
      dateOfBirth: c.deceased.dateOfBirth,
      dateOfDeath: c.deceased.dateOfDeath,
      lastKnownAddress: c.deceased.lastKnownAddress,
      pan: "",
      aadhaarRef: "",
      contactNumber: c.deceased.contactNumber,
      email: c.deceased.email,
      state: c.deceased.state,
      city: c.deceased.city,
    });
    setClaimantForm({
      fullName: c.claimant.fullName,
      relationship: c.claimant.relationship,
      contactNumber: c.claimant.contactNumber,
      email: c.claimant.email,
      identityDocRef: "",
      addressProofRef: c.claimant.addressProofRef,
      capacity: c.claimant.capacity,
    });
    setLegalForm({ ...c.legal });
    setCaseStatus(c.status);
    setKnowsAll(c.knowsAllAssets);
    setCaseNotes(c.notes);
  };

  const loadCases = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiListDiscoveryCases();
      setCases(res.cases);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load discovery cases.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  const activeCase = cases.find((c) => c.id === activeCaseId) ?? null;

  const replaceCase = (updated: DiscoveryCaseRecord, msg?: string) => {
    setCases((prev) => {
      const idx = prev.findIndex((c) => c.id === updated.id);
      if (idx >= 0) {
        const clone = [...prev];
        clone[idx] = updated;
        return clone;
      }
      return [updated, ...prev];
    });
    hydrateCaseForms(updated);
    setError("");
    if (msg) setNotice(msg);
    onChanged?.();
  };

  const handleOpenCase = (c: DiscoveryCaseRecord) => {
    setActiveCaseId(c.id);
    hydrateCaseForms(c);
    setTab("dashboard");
    setError("");
    setNotice("");
    setEditingKnownId(null);
    setEditingPossibleId(null);
    setPreviewDoc(null);
  };

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setError("Please enter the deceased person's full name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await apiCreateDiscoveryCase({
        familyId,
        status: "Draft",
        knowsAllAssets: newKnowsAll,
        deceased: {
          fullName: newName.trim(),
          dateOfDeath: newDeathDate,
        },
        claimant: {
          relationship: newRelation.trim(),
        },
      });
      setShowNewForm(false);
      setNewName("");
      setNewDeathDate("");
      setNewRelation("");
      replaceCase(res.discoveryCase, `Case ${res.discoveryCase.caseReferenceId} created and saved as draft.`);
      setActiveCaseId(res.discoveryCase.id);
      setTab("deceased");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create discovery case.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCaseDetails = async (
    nextStatus?: DiscoveryCaseStatus,
    msg = "Case details saved."
  ) => {
    if (!activeCase) return;
    setSaving(true);
    setError("");
    try {
      const res = await apiUpdateDiscoveryCase(activeCase.id, {
        status: nextStatus ?? caseStatus,
        knowsAllAssets: knowsAll,
        notes: caseNotes,
        deceased: deceasedForm,
        claimant: claimantForm,
        legal: legalForm,
      });
      replaceCase(res.discoveryCase, msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save case details.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCase = async (caseId: string) => {
    setError("");
    try {
      await apiDeleteDiscoveryCase(caseId);
      setCases((prev) => prev.filter((c) => c.id !== caseId));
      if (activeCaseId === caseId) setActiveCaseId(null);
      setNotice("Discovery case deleted.");
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete case.");
    }
  };

  const handleUploadDocuments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase || selectedFiles.length === 0) {
      setError("Please select one or more documents to upload.");
      return;
    }
    setError("");
    setNotice("");
    let latestCase = activeCase;
    let uploadedCount = 0;

    try {
      for (const file of selectedFiles) {
        const mimeType = inferMimeType(file);
        if (!Object.values(ALLOWED_EXT_MIMES).includes(mimeType)) {
          throw new Error(`Unsupported format for "${file.name}". Use PDF, PNG, JPEG, WebP, or TXT.`);
        }
        setUploadingLabel(file.name);
        setUploadProgress(1);
        const fileBase64 = await readFileAsBase64(file);
        const res = await apiUploadDiscoveryDoc(
          activeCase.id,
          {
            fileName: file.name,
            mimeType,
            fileBase64,
            category: docCategory,
            notes: docNotes,
          },
          (pct) => setUploadProgress(pct)
        );
        latestCase = res.discoveryCase;
        uploadedCount += 1;
      }
      setSelectedFiles([]);
      setDocNotes("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      replaceCase(
        latestCase,
        `Uploaded ${uploadedCount} document${uploadedCount > 1 ? "s" : ""} under "${docCategory}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Document upload failed.");
      if (uploadedCount > 0) replaceCase(latestCase);
    } finally {
      setUploadProgress(null);
      setUploadingLabel("");
    }
  };

  const fetchDocBlob = useCallback(
    (docId: string) => {
      if (!activeCase) return Promise.reject(new Error("No case selected."));
      return apiFetchDiscoveryDocBlob(activeCase.id, docId);
    },
    [activeCase]
  );

  if (loading) {
    return <div className="py-16 text-center text-[15px] text-[#5B6963]">Loading discovery cases...</div>;
  }

  // -------- CASE LIST VIEW --------
  if (!activeCase) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E0DAD0] pb-5">
          <div>
            <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">
              Phase 3–5 · Asset Discovery, AI Scanner &amp; Smart Claim Assistant
            </p>
            <h1 className="mt-1.5 font-serif text-[36px] font-semibold leading-tight text-[#14201C]">
              Find and Claim Deceased Person&apos;s Assets
            </h1>
            <p className="mt-1 text-[14.5px] text-[#5B6963]">
              Register a case, upload documents, scan for financial clues, review possible assets, and follow personalized claim roadmaps, checklists, and draft letters.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setError("");
              setNotice("");
              setShowNewForm((v) => !v);
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Start New Case</span>
          </button>
        </div>

        <div className="rounded-xl border border-[#E2D5B8] bg-[#FCF9F2] p-4 text-[13.5px] text-[#4A4335]">
          <strong>Important notice:</strong> Declaring a passing does not automatically unlock financial records or transfer ownership. Never enter passwords, OTPs, UPI PINs, CVVs, or ATM PINs anywhere in this module.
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

        {showNewForm && (
          <form onSubmit={handleCreateCase} className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
            <h2 className="font-serif text-[25px] font-semibold text-[#14201C]">
              Register a New Discovery Case
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input
                required
                placeholder="Deceased person's full name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
              />
              <input
                type="date"
                aria-label="Date of death"
                value={newDeathDate}
                onChange={(e) => setNewDeathDate(e.target.value)}
                className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
              />
              <input
                placeholder="Your relationship (e.g., Spouse, Son, Daughter)"
                value={newRelation}
                onChange={(e) => setNewRelation(e.target.value)}
                className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
              />
              <select
                value={newKnowsAll}
                onChange={(e) => setNewKnowsAll(e.target.value as "Yes" | "I don't know all the details" | "Unknown")}
                className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
              >
                <option value="I don't know all the details">I don&apos;t know all the financial details</option>
                <option value="Yes">I know all the financial assets</option>
                <option value="Unknown">Not sure yet</option>
              </select>
            </div>
            <div className="flex gap-2.5">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer"
              >
                {saving ? "Creating..." : "Create Draft Case"}
              </button>
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="rounded-lg border border-[#D6CFC2] px-4 py-2.5 text-[14px] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {cases.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CFC7B8] bg-[#F2EEE6]/40 p-12 text-center space-y-2">
            <p className="font-serif text-[24px] font-semibold text-[#14201C]">No discovery cases yet</p>
            <p className="text-[14px] text-[#5B6963]">
              Click &ldquo;Start New Case&rdquo; to begin organizing a deceased family member&apos;s documents and financial records.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {cases.map((c) => (
              <article
                key={c.id}
                className="rounded-xl border border-[#E0DAD0] bg-white p-6 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-[12px] text-[#5B6963]">{c.caseReferenceId}</p>
                      <h3 className="font-serif text-[25px] font-semibold text-[#14201C]">
                        {c.deceased.fullName}
                      </h3>
                    </div>
                    <span className="text-[12.5px] font-semibold text-[#163C2E] shrink-0">{c.status}</span>
                  </div>
                  <p className="text-[13px] text-[#384540]">
                    {c.summary.documentsCount} documents · {c.summary.knownAssetsCount} known assets ·{" "}
                    {c.summary.possibleAssetsAwaitingCount} awaiting review
                  </p>
                  <p className="text-[12.5px] text-[#5B6963]">
                    Completion: <strong>{c.summary.completionPct}%</strong> · Updated {formatReadableDate(c.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-[#E7E1D5]">
                  <button
                    type="button"
                    onClick={() => handleOpenCase(c)}
                    className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
                  >
                    Open Case
                  </button>
                  {c.canEdit && (
                    <button
                      type="button"
                      aria-label={`Delete case ${c.caseReferenceId}`}
                      onClick={() => void handleDeleteCase(c.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  // -------- ACTIVE CASE WORKSPACE --------
  const subTabs: Array<{ id: DiscoveryTab; label: string }> = [
    { id: "dashboard", label: "Case Dashboard" },
    { id: "vault", label: "Vault Records & Nominees" },
    { id: "deceased", label: "Deceased Info" },
    { id: "claimant", label: "Claimant & Legal" },
    { id: "documents", label: `Documents (${activeCase.documents.length})` },
    { id: "scanner", label: "AI Document Scanner" },
    { id: "known", label: `Known Assets (${activeCase.knownAssets.length})` },
    { id: "possible", label: `Possible Assets (${activeCase.possibleAssets.length})` },
    { id: "assistant", label: "Smart Claim Assistant" },
    { id: "tracker", label: `Claim Tracker (${activeCase.trackedClaims?.length || 0})` },
  ];

  const startEditKnown = (a: DiscoveryKnownAssetRecord) => {
    setEditingKnownId(a.id);
    setKnownForm({
      category: a.category,
      institution: a.institution,
      reference: "",
      holderOrNominee: a.holderOrNominee,
      hasConflict: a.hasConflict,
      notes: a.notes,
    });
  };

  const startEditPossible = (p: DiscoveryPossibleAssetRecord) => {
    setEditingPossibleId(p.id);
    setPossibleForm({
      institutionName: p.institutionName,
      assetCategory: p.assetCategory,
      maskedReference: "",
      sourceDocumentId: p.sourceDocumentId || "",
      sourcePageOrRef: p.sourcePageOrRef || "",
      nomineeName: p.nomineeName || "",
      discoveryDate: p.discoveryDate,
      status: p.status,
      notes: p.notes,
    });
  };

  const handleQuickReviewPossible = async (
    p: DiscoveryPossibleAssetRecord,
    status: PossibleAssetStatus,
    reviewAction: string
  ) => {
    try {
      const res = await apiSaveDiscoveryPossibleAsset(
        activeCase.id,
        { status, reviewAction },
        p.id
      );
      replaceCase(res.discoveryCase, `${p.institutionName} marked as ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update review status.");
    }
  };

  const legalQuestions: Array<{ key: keyof typeof legalForm; label: string }> = [
    { key: "deathCertificateAvailable", label: "Is a death certificate available?" },
    { key: "willAvailable", label: "Is a will available?" },
    { key: "legalHeirCertificateAvailable", label: "Is a legal heir certificate available?" },
    { key: "multipleLegalHeirs", label: "Are there multiple legal heirs?" },
    { key: "minorNomineePresent", label: "Is any nominee a minor?" },
    { key: "ongoingDispute", label: "Is there an ongoing family or legal dispute?" },
    { key: "successionCertificateAvailable", label: "Is a succession certificate available, if applicable?" },
    { key: "noNomineeKnown", label: "Are there assets with no known nominee?" },
    { key: "conflictingNomineeInfo", label: "Is there conflicting nominee information?" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#E0DAD0] pb-5">
        <div>
          <button
            type="button"
            onClick={() => setActiveCaseId(null)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#163C2E] hover:underline mb-2 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All Discovery Cases</span>
          </button>
          <h1 className="font-serif text-[34px] font-semibold leading-tight text-[#14201C]">
            {activeCase.deceased.fullName}
          </h1>
          <p className="mt-1 font-mono text-[12.5px] text-[#5B6963]">
            {activeCase.caseReferenceId} · Status: {caseStatus} · {activeCase.summary.completionPct}% complete
          </p>
        </div>

        {activeCase.canEdit && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={caseStatus}
              onChange={(e) => setCaseStatus(e.target.value as DiscoveryCaseStatus)}
              className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
            >
              <option value="Draft">Draft</option>
              <option value="In Progress">In Progress</option>
              <option value="Under Review">Under Review</option>
              <option value="Ready for Claims">Ready for Claims</option>
            </select>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveCaseDetails("Draft", "Progress saved as draft.")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#163C2E] px-3.5 py-2 text-[13px] font-medium text-[#163C2E] cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Draft</span>
            </button>
          </div>
        )}
      </div>

      {!activeCase.canEdit && (
        <div className="flex items-center gap-2.5 rounded-lg border border-[#E0DAD0] bg-[#F2EEE6]/80 px-4 py-3 text-[13.5px] text-[#384540]">
          <Lock className="h-4 w-4 text-[#163C2E] shrink-0" />
          <span>Read-only access. Your current role can view this case but cannot modify records or upload documents.</span>
        </div>
      )}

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

      {/* 1B. LINKED VAULT RECORDS & NOMINEES */}
      {tab === "vault" && (
        <DiscoveryVaultNomineePanel
          caseId={activeCase.id}
          canEdit={activeCase.canEdit}
          onCaseUpdated={(updated) => replaceCase(updated, "Vault records synced to Possible Assets.")}
          onGoToPossibleAssets={() => setTab("possible")}
        />
      )}

      {/* 1. CASE DASHBOARD */}
      {tab === "dashboard" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-[#E0DAD0] divide-y lg:divide-y-0 sm:divide-x divide-[#E0DAD0]">
            {[
              { label: "Documents Uploaded", value: activeCase.summary.documentsCount },
              { label: "Known Assets", value: activeCase.summary.knownAssetsCount },
              { label: "Awaiting Verification", value: activeCase.summary.possibleAssetsAwaitingCount },
              { label: "Case Completion", value: `${activeCase.summary.completionPct}%` },
            ].map((s) => (
              <div key={s.label} className="py-5 sm:px-5 first:sm:pl-0">
                <p className="text-[13px] text-[#5B6963]">{s.label}</p>
                <p className="mt-1 font-serif text-[34px] font-semibold text-[#14201C] tabular-nums">{s.value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-5">
            <p className="text-[11.5px] font-semibold tracking-[0.1em] uppercase text-[#163C2E]">
              Next Recommended Action
            </p>
            <p className="mt-1 text-[15px] font-medium text-[#14201C]">
              {activeCase.summary.nextRecommendedAction}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 space-y-5">
              <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-2.5 text-[14px]">
                <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">Claimant Summary</h2>
                <p><strong>Name:</strong> {activeCase.claimant.fullName || "Not provided"}</p>
                <p><strong>Relationship:</strong> {activeCase.claimant.relationship || "Not provided"}</p>
                <p><strong>Legal capacity:</strong> {activeCase.claimant.capacity || "Not specified"}</p>
                <p><strong>Contact:</strong> {activeCase.claimant.contactNumber || activeCase.claimant.email || "Not provided"}</p>
                <p className="pt-2 border-t border-[#E7E1D5] text-[12.5px] text-[#5B6963]">
                  A nominee is not automatically treated as the sole legal owner.
                </p>
              </div>

              <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
                <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                  Missing Information ({activeCase.summary.missingInfo.length})
                </h2>
                {activeCase.summary.missingInfo.length === 0 ? (
                  <p className="text-[13.5px] text-[#163C2E]">Core deceased, claimant, and death-certificate details are recorded.</p>
                ) : (
                  <ul className="list-disc pl-5 space-y-1.5 text-[13.5px] text-[#384540]">
                    {activeCase.summary.missingInfo.map((m) => <li key={m}>{m}</li>)}
                  </ul>
                )}
              </div>
            </div>

            <div className="lg:col-span-6 space-y-5">
              <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
                <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                  Edge-Case Guidance ({activeCase.summary.edgeCaseFlags.length})
                </h2>
                {activeCase.summary.edgeCaseFlags.length === 0 ? (
                  <p className="text-[13.5px] text-[#5B6963]">No special edge cases flagged yet.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {activeCase.summary.edgeCaseFlags.map((flag) => (
                      <li key={flag.key} className="rounded-lg border border-[#E2D5B8] bg-[#FCF9F2] p-3.5 text-[13px]">
                        <p className="font-semibold text-[#14201C]">{flag.title}</p>
                        <p className="mt-0.5 text-[#4A4335] leading-relaxed">{flag.guidance}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-2.5">
                <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">Case Audit Log</h2>
                <div className="divide-y divide-[#E7E1D5] max-h-[260px] overflow-auto">
                  {activeCase.auditLog.slice(0, 12).map((entry) => (
                    <div key={entry.id} className="py-2.5 text-[13px]">
                      <p className="font-medium text-[#14201C]">{entry.action}</p>
                      <p className="text-[12px] text-[#5B6963]">
                        {entry.actorName} · {entry.details} · {formatReadableDate(entry.timestamp)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. DECEASED PERSON'S INFORMATION */}
      {tab === "deceased" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSaveCaseDetails(undefined, "Deceased person's information saved.");
          }}
          className="rounded-xl border border-[#E0DAD0] bg-white p-6 lg:p-8 space-y-5 max-w-[840px]"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input required placeholder="Full legal name" disabled={!activeCase.canEdit} value={deceasedForm.fullName} onChange={(e) => setDeceasedForm({ ...deceasedForm, fullName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input type="date" aria-label="Date of birth" disabled={!activeCase.canEdit} value={deceasedForm.dateOfBirth} onChange={(e) => setDeceasedForm({ ...deceasedForm, dateOfBirth: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input type="date" aria-label="Date of death" disabled={!activeCase.canEdit} value={deceasedForm.dateOfDeath} onChange={(e) => setDeceasedForm({ ...deceasedForm, dateOfDeath: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <div>
              <input type="password" disabled={!activeCase.canEdit} placeholder={activeCase.deceased.panMasked ? `PAN saved (${activeCase.deceased.panMasked}) — enter to update` : "PAN reference (encrypted & masked)"} value={deceasedForm.pan} onChange={(e) => setDeceasedForm({ ...deceasedForm, pan: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
              <p className="mt-1 text-[11.5px] text-[#5B6963]">Stored encrypted; shown masked only.</p>
            </div>
            <div>
              <input type="text" maxLength={16} disabled={!activeCase.canEdit} placeholder={activeCase.deceased.aadhaarLast4 ? `Aadhaar ••••${activeCase.deceased.aadhaarLast4} — update last 4` : "Aadhaar reference (optional, last 4 only)"} value={deceasedForm.aadhaarRef} onChange={(e) => setDeceasedForm({ ...deceasedForm, aadhaarRef: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
              <p className="mt-1 text-[11.5px] text-[#5B6963]">Only the trailing 4 digits are kept.</p>
            </div>
            <input type="tel" placeholder="Last known phone number (if available)" disabled={!activeCase.canEdit} value={deceasedForm.contactNumber} onChange={(e) => setDeceasedForm({ ...deceasedForm, contactNumber: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input type="email" placeholder="Last known email (if available)" disabled={!activeCase.canEdit} value={deceasedForm.email} onChange={(e) => setDeceasedForm({ ...deceasedForm, email: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="City" disabled={!activeCase.canEdit} value={deceasedForm.city} onChange={(e) => setDeceasedForm({ ...deceasedForm, city: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
            <input placeholder="State" disabled={!activeCase.canEdit} value={deceasedForm.state} onChange={(e) => setDeceasedForm({ ...deceasedForm, state: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          </div>
          <textarea rows={2} placeholder="Last known residential address" disabled={!activeCase.canEdit} value={deceasedForm.lastKnownAddress} onChange={(e) => setDeceasedForm({ ...deceasedForm, lastKnownAddress: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          <textarea rows={2} placeholder="General case notes (never include passwords, OTPs, UPI PINs, CVVs, or ATM PINs)" disabled={!activeCase.canEdit} value={caseNotes} onChange={(e) => setCaseNotes(e.target.value)} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]" />
          {activeCase.canEdit && (
            <button type="submit" disabled={saving} className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer">
              {saving ? "Saving..." : "Save Deceased Information"}
            </button>
          )}
        </form>
      )}

      {/* 3. CLAIMANT & LEGAL DETAILS */}
      {tab === "claimant" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSaveCaseDetails(undefined, "Claimant and legal details saved.");
          }}
          className="space-y-6 max-w-[880px]"
        >
          <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
            <h2 className="font-serif text-[25px] font-semibold text-[#14201C]">Claimant Information</h2>
            <p className="text-[13px] text-[#5B6963]">
              A nominee is not automatically the sole legal owner. Always confirm legal heirship or executor status separately.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input placeholder="Claimant's full name" disabled={!activeCase.canEdit} value={claimantForm.fullName} onChange={(e) => setClaimantForm({ ...claimantForm, fullName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14px]" />
              <input placeholder="Relationship with deceased person" disabled={!activeCase.canEdit} value={claimantForm.relationship} onChange={(e) => setClaimantForm({ ...claimantForm, relationship: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14px]" />
              <input placeholder="Contact phone" disabled={!activeCase.canEdit} value={claimantForm.contactNumber} onChange={(e) => setClaimantForm({ ...claimantForm, contactNumber: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14px]" />
              <input type="email" placeholder="Contact email" disabled={!activeCase.canEdit} value={claimantForm.email} onChange={(e) => setClaimantForm({ ...claimantForm, email: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14px]" />
              <input placeholder={activeCase.claimant.identityDocRef ? `ID saved (${activeCase.claimant.identityDocRef}) — enter to update` : "Identity document type / ref (masked)"} disabled={!activeCase.canEdit} value={claimantForm.identityDocRef} onChange={(e) => setClaimantForm({ ...claimantForm, identityDocRef: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14px]" />
              <input placeholder="Address proof type / reference" disabled={!activeCase.canEdit} value={claimantForm.addressProofRef} onChange={(e) => setClaimantForm({ ...claimantForm, addressProofRef: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14px]" />
              <select disabled={!activeCase.canEdit} value={claimantForm.capacity} onChange={(e) => setClaimantForm({ ...claimantForm, capacity: e.target.value as ClaimantCapacity })} className="sm:col-span-2 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14px]">
                <option value="">Select claimant&apos;s capacity</option>
                <option value="Nominee">Nominee</option>
                <option value="Legal Heir">Legal Heir</option>
                <option value="Executor">Executor</option>
                <option value="Authorized Representative">Authorized Representative</option>
                <option value="Multiple Roles">Multiple Roles (e.g., Nominee &amp; Legal Heir)</option>
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
            <h2 className="font-serif text-[25px] font-semibold text-[#14201C]">Legal and Family Details</h2>
            <p className="text-[13px] text-[#5B6963]">Mark any uncertain answer as Unknown and update it later.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {legalQuestions.map((q) => (
                <label key={q.key} className="block space-y-1.5 text-[13.5px]">
                  <span className="font-medium text-[#14201C]">{q.label}</span>
                  <select
                    disabled={!activeCase.canEdit}
                    value={legalForm[q.key]}
                    onChange={(e) => setLegalForm({ ...legalForm, [q.key]: e.target.value as TriState })}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
                  >
                    <option value="Unknown">Unknown</option>
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                  </select>
                </label>
              ))}
            </div>
          </div>

          {activeCase.canEdit && (
            <button type="submit" disabled={saving} className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer">
              {saving ? "Saving..." : "Save Claimant & Legal Details"}
            </button>
          )}
        </form>
      )}

      {/* 4. DOCUMENT UPLOAD */}
      {tab === "documents" && (
        <div className="space-y-6">
          {activeCase.canEdit && (
            <form onSubmit={handleUploadDocuments} className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">Upload Supporting Documents</h2>
              <p className="text-[13px] text-[#5B6963]">
                Uploaded files are securely stored and linked to your family&apos;s Document Vault backend. Do not upload files containing plaintext passwords or PINs.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <select value={docCategory} onChange={(e) => setDocCategory(e.target.value)} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  {DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
                <input placeholder="Notes (optional)" value={docNotes} onChange={(e) => setDocNotes(e.target.value)} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              </div>
              <label className="flex items-center gap-2.5 rounded-lg border border-dashed border-[#C7BFB0] bg-[#FAF8F4] px-4 py-4 cursor-pointer text-[14px] text-[#384540]">
                <Upload className="h-4 w-4 text-[#163C2E] shrink-0" />
                <span>
                  {selectedFiles.length > 0
                    ? `${selectedFiles.length} file${selectedFiles.length > 1 ? "s" : ""} selected: ${selectedFiles.map((f) => f.name).join(", ")}`
                    : "Select one or more PDF, PNG, JPEG, WebP, or TXT files (max 8 MB each)"}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                  className="sr-only"
                  onChange={(e) => setSelectedFiles(Array.from(e.target.files ?? []))}
                />
              </label>

              {uploadProgress !== null && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[12.5px] text-[#163C2E]">
                    <span>Uploading {uploadingLabel}...</span>
                    <span className="font-mono tabular-nums">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#E7E1D5] overflow-hidden">
                    <div className="h-full bg-[#163C2E] transition-all" style={{ width: `${uploadProgress}%` }} />
                  </div>
                </div>
              )}

              <button type="submit" disabled={uploadProgress !== null} className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer">
                {uploadProgress !== null ? "Uploading..." : "Upload Selected Documents"}
              </button>
            </form>
          )}

          {activeCase.documents.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">
              No case documents uploaded yet.
            </p>
          ) : (
            <div className="divide-y divide-[#E7E1D5] rounded-xl border border-[#E0DAD0] bg-white">
              {activeCase.documents.map((doc) => (
                <div key={doc.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <FileText className="h-5 w-5 text-[#163C2E] mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-[#14201C] truncate">{doc.originalName}</p>
                      <p className="text-[12.5px] text-[#5B6963]">
                        {doc.category} · {formatSize(doc.sizeBytes)} · Uploaded by {doc.uploadedByName}
                      </p>
                      {doc.notes && <p className="text-[12px] text-[#5B6963] mt-0.5">{doc.notes}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => setPreviewDoc(doc)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#163C2E] px-3 py-1.5 text-[12.5px] font-medium text-[#163C2E] cursor-pointer">
                      <Eye className="h-3.5 w-3.5" /><span>Preview</span>
                    </button>
                    {activeCase.canEdit && (
                      <button
                        type="button"
                        aria-label={`Delete ${doc.originalName}`}
                        onClick={async () => {
                          try {
                            const res = await apiDeleteDiscoveryDoc(activeCase.id, doc.id);
                            replaceCase(res.discoveryCase, "Document removed.");
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Could not delete document.");
                          }
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"
                      >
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

      {/* 4B. AI DOCUMENT SCANNER & FINANCIAL INTELLIGENCE (PHASE 4) */}
      {tab === "scanner" && (
        <AiDocumentScannerPanel
          activeCase={activeCase}
          onCaseUpdated={replaceCase}
          onError={(msg) => {
            setError(msg);
            if (msg) setNotice("");
          }}
          onPreviewDoc={(doc) => setPreviewDoc(doc)}
          onGoToPossibleAssets={() => setTab("possible")}
        />
      )}

      {/* 5. KNOWN FINANCIAL ASSETS */}
      {tab === "known" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3">
            <label className="block text-[14px] font-medium text-[#14201C]">
              Do you know all of the deceased person&apos;s financial assets?
            </label>
            <div className="flex flex-wrap gap-3 items-center">
              <select
                disabled={!activeCase.canEdit}
                value={knowsAll}
                onChange={(e) => setKnowsAll(e.target.value as "Yes" | "I don't know all the details" | "Unknown")}
                className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2 text-[14px]"
              >
                <option value="Yes">Yes, I know the known assets</option>
                <option value="I don't know all the details">I don&apos;t know all the details</option>
                <option value="Unknown">Unknown</option>
              </select>
              {activeCase.canEdit && (
                <button
                  type="button"
                  onClick={() => void handleSaveCaseDetails(undefined, "Asset visibility preference saved.")}
                  className="rounded-lg border border-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#163C2E] cursor-pointer"
                >
                  Save Choice
                </button>
              )}
            </div>
            {knowsAll === "I don't know all the details" && (
              <div className="rounded-lg border border-[#D4E2DA] bg-[#F3F7F5] p-4 text-[13.5px] text-[#163C2E] space-y-2">
                <p>
                  <strong>That&apos;s completely okay.</strong> Upload any available bank statements, SMS/email exports, insurance notices, tax returns, or passbook photos in the <strong>Documents</strong> tab to prepare for Phase 4 automated discovery.
                </p>
                <button type="button" onClick={() => setTab("documents")} className="underline font-medium cursor-pointer">
                  Go to Documents Upload
                </button>
              </div>
            )}
          </div>

          {activeCase.canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await apiSaveDiscoveryKnownAsset(activeCase.id, knownForm, editingKnownId || undefined);
                  setEditingKnownId(null);
                  setKnownForm({ category: ASSET_CATEGORIES[0], institution: "", reference: "", holderOrNominee: "", hasConflict: false, notes: "" });
                  replaceCase(res.discoveryCase, editingKnownId ? "Known asset updated." : "Known asset added.");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not save known asset.");
                }
              }}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
            >
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                {editingKnownId ? "Edit Known Asset" : "Add Known Financial Asset"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <select value={knownForm.category} onChange={(e) => setKnownForm({ ...knownForm, category: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  {ASSET_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
                <input required placeholder="Institution / insurer / property name" value={knownForm.institution} onChange={(e) => setKnownForm({ ...knownForm, institution: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Account / policy ref (masked)" value={knownForm.reference} onChange={(e) => setKnownForm({ ...knownForm, reference: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Known nominee or joint holder" value={knownForm.holderOrNominee} onChange={(e) => setKnownForm({ ...knownForm, holderOrNominee: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Notes" value={knownForm.notes} onChange={(e) => setKnownForm({ ...knownForm, notes: e.target.value })} className="sm:col-span-2 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              </div>
              <label className="inline-flex items-center gap-2 text-[13px] text-[#384540]">
                <input type="checkbox" checked={knownForm.hasConflict} onChange={(e) => setKnownForm({ ...knownForm, hasConflict: e.target.checked })} className="accent-[#163C2E]" />
                <span>Conflicting nominee or ownership information noted</span>
              </label>
              <div className="flex gap-2">
                <button type="submit" className="rounded-lg bg-[#163C2E] px-5 py-2 text-[13.5px] font-medium text-[#FAF8F4] cursor-pointer">
                  {editingKnownId ? "Update Asset" : "Add Known Asset"}
                </button>
                {editingKnownId && (
                  <button type="button" onClick={() => setEditingKnownId(null)} className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer">Cancel</button>
                )}
              </div>
            </form>
          )}

          {activeCase.knownAssets.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">No known assets recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {activeCase.knownAssets.map((a) => (
                <article key={a.id} className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-serif text-[22px] font-semibold text-[#14201C]">{a.institution} · {a.category}</p>
                    <p className="text-[13px] text-[#5B6963] font-mono">Ref {a.referenceMasked}</p>
                    <p className="text-[13px] text-[#384540]">
                      Nominee / holder: {a.holderOrNominee || "Unknown"}{a.hasConflict ? " · Conflict flagged" : ""}
                    </p>
                    {a.notes && <p className="text-[12.5px] text-[#5B6963]">{a.notes}</p>}
                  </div>
                  {activeCase.canEdit && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button type="button" onClick={() => startEditKnown(a)} className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer"><Pencil className="h-3.5 w-3.5" />Edit</button>
                      <button
                        type="button"
                        aria-label={`Delete ${a.institution}`}
                        onClick={async () => {
                          try {
                            const res = await apiDeleteDiscoveryKnownAsset(activeCase.id, a.id);
                            replaceCase(res.discoveryCase, "Known asset removed.");
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Could not remove asset.");
                          }
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. POSSIBLE ASSETS & AI RESULTS REVIEW */}
      {tab === "possible" && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-4 text-[13.5px] text-[#163C2E]">
            <div>
              <strong>Human review required:</strong> AI-extracted leads are saved as{" "}
              <em>Awaiting User Review</em>. Confirming a lead records your review only — it never establishes legal ownership or final institutional verification.
            </div>
            <button
              type="button"
              onClick={() => setTab("scanner")}
              className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] shrink-0 cursor-pointer"
            >
              Open AI Scanner
            </button>
          </div>

          {activeCase.canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await apiSaveDiscoveryPossibleAsset(
                    activeCase.id,
                    editingPossibleId ? { ...possibleForm, reviewAction: "Edit" } : possibleForm,
                    editingPossibleId || undefined
                  );
                  setEditingPossibleId(null);
                  setPossibleForm({
                    institutionName: "",
                    assetCategory: ASSET_CATEGORIES[0],
                    maskedReference: "",
                    sourceDocumentId: "",
                    sourcePageOrRef: "",
                    nomineeName: "",
                    discoveryDate: new Date().toISOString().slice(0, 10),
                    status: "Unverified",
                    notes: "",
                  });
                  replaceCase(res.discoveryCase, editingPossibleId ? "Possible asset updated." : "Possible asset lead recorded.");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not save possible asset.");
                }
              }}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
            >
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                {editingPossibleId ? "Edit / Update Possible Asset" : "Log a Possible Asset Lead"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <input required placeholder="Institution name" value={possibleForm.institutionName} onChange={(e) => setPossibleForm({ ...possibleForm, institutionName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <select value={possibleForm.assetCategory} onChange={(e) => setPossibleForm({ ...possibleForm, assetCategory: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  {ASSET_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
                <input placeholder="Account / policy ref (masked)" value={possibleForm.maskedReference} onChange={(e) => setPossibleForm({ ...possibleForm, maskedReference: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input placeholder="Nominee name (optional)" value={possibleForm.nomineeName} onChange={(e) => setPossibleForm({ ...possibleForm, nomineeName: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <select value={possibleForm.sourceDocumentId} onChange={(e) => setPossibleForm({ ...possibleForm, sourceDocumentId: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  <option value="">Source document (optional)</option>
                  {activeCase.documents.map((d) => <option key={d.id} value={d.id}>{d.originalName}</option>)}
                </select>
                <input placeholder="Page / message reference (optional)" value={possibleForm.sourcePageOrRef} onChange={(e) => setPossibleForm({ ...possibleForm, sourcePageOrRef: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <input type="date" aria-label="Discovery date" value={possibleForm.discoveryDate} onChange={(e) => setPossibleForm({ ...possibleForm, discoveryDate: e.target.value })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
                <select value={possibleForm.status} onChange={(e) => setPossibleForm({ ...possibleForm, status: e.target.value as PossibleAssetStatus })} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]">
                  {POSSIBLE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <input placeholder="Verification notes" value={possibleForm.notes} onChange={(e) => setPossibleForm({ ...possibleForm, notes: e.target.value })} className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]" />
              <div className="flex gap-2">
                <button type="submit" className="rounded-lg bg-[#163C2E] px-5 py-2 text-[13.5px] font-medium text-[#FAF8F4] cursor-pointer">
                  {editingPossibleId ? "Update Lead" : "Save Lead"}
                </button>
                {editingPossibleId && (
                  <button type="button" onClick={() => setEditingPossibleId(null)} className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer">Cancel</button>
                )}
              </div>
            </form>
          )}

          {activeCase.possibleAssets.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">
              No possible assets awaiting verification yet. Upload documents and run the AI Document Scanner, or log a lead manually above.
            </p>
          ) : (
            <div className="space-y-3.5">
              {activeCase.possibleAssets.map((p) => {
                const sourceDoc = p.sourceDocumentId
                  ? activeCase.documents.find((d) => d.id === p.sourceDocumentId)
                  : undefined;
                const detailsEntries = Object.entries(p.extractedDetails || {});
                return (
                  <article key={p.id} className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-serif text-[22px] font-semibold text-[#14201C]">
                            {p.institutionName} · {p.assetCategory}
                          </p>
                          <span className="text-[11.5px] font-semibold px-2 py-0.5 rounded border border-[#D6CFC2] bg-[#FAF8F4] text-[#384540]">
                            {p.origin || "Manual"}
                          </span>
                          {typeof p.confidenceScore === "number" && (
                            <span className="text-[11.5px] font-mono font-semibold px-2 py-0.5 rounded border border-[#C9DBD1] bg-[#EEF5F1] text-[#163C2E]">
                              {p.confidenceScore}% confidence
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] text-[#5B6963] font-mono">
                          Ref {p.maskedReference} · Discovered {formatReadableDate(p.discoveryDate)}
                          {p.sourcePageOrRef ? ` · ${p.sourcePageOrRef}` : ""}
                        </p>
                        <p className="text-[13px] text-[#384540]">
                          Status: <strong>{p.status}</strong>
                          {p.nomineeName ? ` · Nominee: ${p.nomineeName}` : ""}
                          {p.sourceDocumentName ? ` · Source: ${p.sourceDocumentName}` : ""}
                          {sourceDoc && (
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(sourceDoc)}
                              className="ml-2 inline-flex items-center gap-1 text-[#163C2E] underline font-medium cursor-pointer"
                            >
                              <Eye className="h-3 w-3" />
                              <span>Preview</span>
                            </button>
                          )}
                        </p>
                      </div>

                      {activeCase.canEdit && (
                        <button
                          type="button"
                          aria-label={`Delete lead ${p.institutionName}`}
                          onClick={async () => {
                            try {
                              const res = await apiDeleteDiscoveryPossibleAsset(activeCase.id, p.id);
                              replaceCase(res.discoveryCase, "Possible asset lead removed.");
                            } catch (err) {
                              setError(err instanceof Error ? err.message : "Could not remove lead.");
                            }
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] shrink-0 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {p.conflictNote && (
                      <div className="rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-3.5 py-2 text-[12.5px] text-[#7D2929]">
                        <strong>Conflict alert:</strong> {p.conflictNote}
                      </div>
                    )}

                    {p.isDuplicateFlag && (
                      <div className="rounded-lg border border-[#E2D5B8] bg-[#FCF9F2] px-3.5 py-2 text-[12.5px] text-[#6A5328]">
                        <strong>Duplicate check:</strong> Matched an earlier document/lead and merged without creating a duplicate row.
                      </div>
                    )}

                    {detailsEntries.length > 0 && (
                      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2 rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] p-3.5 text-[12.5px]">
                        {detailsEntries.map(([k, v]) => (
                          <div key={k}>
                            <dt className="text-[#5B6963] font-medium">{k}</dt>
                            <dd className="text-[#14201C] break-words">{v}</dd>
                          </div>
                        ))}
                      </dl>
                    )}

                    {p.notes && <p className="text-[13px] text-[#384540]">{p.notes}</p>}

                    {activeCase.canEdit && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7E1D5]">
                        <button
                          type="button"
                          onClick={() => void handleQuickReviewPossible(p, "Verified", "Confirm")}
                          className="rounded-lg bg-[#163C2E] px-3 py-1.5 text-[12.5px] font-medium text-[#FAF8F4] cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditPossible(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickReviewPossible(p, "Uncertain", "Mark as Uncertain")}
                          className="rounded-lg border border-[#C7B385] bg-[#FCF9F2] px-3 py-1.5 text-[12.5px] font-medium text-[#6A5328] cursor-pointer"
                        >
                          Mark as Uncertain
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickReviewPossible(p, "Rejected", "Reject")}
                          className="rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-3 py-1.5 text-[12.5px] font-medium text-[#7D2929] cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 7. SMART CLAIM ASSISTANT & AI CLAIM GUIDANCE (PHASE 5) */}
      {tab === "assistant" && (
        <SmartClaimAssistantPanel
          activeCase={activeCase}
          onCaseUpdated={replaceCase}
          onError={(msg) => {
            setError(msg);
            if (msg) setNotice("");
          }}
          onPreviewDoc={(doc) => setPreviewDoc(doc)}
        />
      )}

      {/* 8. CLAIM TRACKER, COLLABORATION & PDF REPORTS (PHASE 6) */}
      {tab === "tracker" && (
        <ClaimTrackerPanel
          activeCase={activeCase}
          onCaseUpdated={replaceCase}
          onError={(msg) => {
            setError(msg);
            if (msg) setNotice("");
          }}
          onNotice={(msg) => {
            setNotice(msg);
            if (msg) setError("");
          }}
          onPreviewDoc={(doc) => setPreviewDoc(doc)}
        />
      )}

      <DocumentPreviewModal
        familyId={activeCase.familyId || ""}
        doc={previewDoc}
        fetchBlob={fetchDocBlob}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
}

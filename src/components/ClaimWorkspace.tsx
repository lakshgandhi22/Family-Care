import {
  CheckSquare,
  FileSearch,
  MessageSquareText,
  Plus,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useState } from "react";
import { FINANCIAL_CATEGORIES } from "../data/content";
import {
  apiCreateClaim,
  apiDeleteClaim,
  apiListClaims,
  apiUpdateClaim,
  getSessionToken,
} from "../lib/api";
import {
  createId,
  formatReadableDate,
  generateChecklistForCategory,
} from "../lib/storage";
import type {
  ClaimAssetItem,
  ClaimCase,
  ClaimStatus,
  FinancialCategory,
  ScanResult,
  SessionUser,
} from "../types";

interface ClaimWorkspaceProps {
  user: SessionUser;
  onSwitchToVault: () => void;
}

const CLAIM_STATUSES: ClaimStatus[] = [
  "Identified",
  "Documents Gathering",
  "Submitted",
  "Under Review",
  "Settled",
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export function ClaimWorkspace({ onSwitchToVault }: ClaimWorkspaceProps) {
  const [cases, setCases] = useState<ClaimCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [apiError, setApiError] = useState("");

  // Registration form
  const [deceasedName, setDeceasedName] = useState("");
  const [dateOfPassing, setDateOfPassing] = useState("");
  const [relationship, setRelationship] = useState("");
  const [caseNotes, setCaseNotes] = useState("");

  // Document scanner state
  const [snippet, setSnippet] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);

  // Manual asset add state
  const [manualCategory, setManualCategory] = useState<FinancialCategory>("Bank Accounts");
  const [manualInstitution, setManualInstitution] = useState("");
  const [manualRef, setManualRef] = useState("");

  // Smart Claim Assistant state
  const [question, setQuestion] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantError, setAssistantError] = useState("");
  const [assistantReply, setAssistantReply] = useState("");

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    apiListClaims()
      .then((res) => {
        if (!mounted) return;
        setCases(res.claimCases);
        setSelectedId(res.claimCases[0]?.id ?? null);
        setCreatingNew(res.claimCases.length === 0);
      })
      .catch((err) => {
        if (!mounted) return;
        setApiError(err instanceof Error ? err.message : "Could not load claim cases.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const activeCase = cases.find((c) => c.id === selectedId) ?? null;

  const persistCaseUpdate = async (updated: ClaimCase) => {
    setApiError("");
    setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    try {
      await apiUpdateClaim(updated.id, {
        notes: updated.notes,
        documents: updated.documents,
        assets: updated.assets,
      });
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Could not save claim updates.");
    }
  };

  const handleRegisterCase = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!deceasedName.trim()) return;
    setApiError("");
    try {
      const res = await apiCreateClaim({
        deceasedName: deceasedName.trim(),
        dateOfPassing,
        relationship: relationship.trim() || "Family Member",
        notes: caseNotes.trim(),
      });
      setCases((prev) => [res.claimCase, ...prev]);
      setSelectedId(res.claimCase.id);
      setCreatingNew(false);
      setDeceasedName("");
      setDateOfPassing("");
      setRelationship("");
      setCaseNotes("");
      setScanResult(null);
      setScanError("");
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Could not create claim case.");
    }
  };

  const handleScanDocument = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeCase) return;
    setScanError("");
    setScanResult(null);

    if (!snippet.trim() && !selectedFile) {
      setScanError("Upload a PDF/image/text file or paste a bank/insurance message snippet to scan.");
      return;
    }

    setScanning(true);
    try {
      let fileBase64 = "";
      let mimeType = "";
      let fileName = "";

      if (selectedFile) {
        fileBase64 = await fileToBase64(selectedFile);
        mimeType = selectedFile.type || "text/plain";
        fileName = selectedFile.name;
      }

      const token = getSessionToken();
      const response = await fetch("/api/analyze-document", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          textSnippet: snippet,
          fileBase64: fileBase64 || undefined,
          mimeType: mimeType || undefined,
          fileName: fileName || undefined,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        setScanError(data.error || "Document scanning could not be completed.");
        return;
      }

      setScanResult(data as ScanResult);
      if (selectedFile) {
        const sizeKb = Math.max(1, Math.round(selectedFile.size / 1024));
        await persistCaseUpdate({
          ...activeCase,
          documents: [
            {
              id: createId("doc"),
              name: selectedFile.name,
              mimeType: selectedFile.type || "file",
              sizeLabel: `${sizeKb} KB`,
              uploadedAt: new Date().toISOString(),
              summary: data.summary || "Reviewed with document scanner",
            },
            ...activeCase.documents,
          ],
        });
      }
      setSelectedFile(null);
      setSnippet("");
    } catch {
      setScanError("Could not reach the document scanning endpoint. Please try again.");
    } finally {
      setScanning(false);
    }
  };

  const handleAddDetectedLead = async (
    institution: string,
    categoryText: string,
    maskedReference: string,
    evidenceNote: string,
    suggestedDocs: string[]
  ) => {
    if (!activeCase) return;
    const validCat = FINANCIAL_CATEGORIES.find((c) => c.name === categoryText)?.name ?? "Bank Accounts";
    const defaultList = generateChecklistForCategory(validCat);
    const mergedDocs =
      suggestedDocs.length > 0
        ? suggestedDocs.map((label) => ({ id: createId("chk"), label, checked: false }))
        : defaultList;

    const newItem: ClaimAssetItem = {
      id: createId("clm"),
      category: validCat,
      institution: institution || "Unverified Institution",
      maskedReference: maskedReference || "Pending lookup",
      sourceNote: evidenceNote || "Identified from document scan",
      status: "Identified",
      checklist: mergedDocs,
      updatedAt: new Date().toISOString(),
    };
    await persistCaseUpdate({
      ...activeCase,
      assets: [newItem, ...activeCase.assets],
    });
  };

  const handleAddManualAsset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeCase || !manualInstitution.trim()) return;
    const newItem: ClaimAssetItem = {
      id: createId("clm"),
      category: manualCategory,
      institution: manualInstitution.trim(),
      maskedReference: manualRef.trim() ? `••••${manualRef.trim().slice(-4)}` : "Not provided",
      sourceNote: "Added manually",
      status: "Identified",
      checklist: generateChecklistForCategory(manualCategory),
      updatedAt: new Date().toISOString(),
    };
    await persistCaseUpdate({
      ...activeCase,
      assets: [newItem, ...activeCase.assets],
    });
    setManualInstitution("");
    setManualRef("");
  };

  const handleStatusChange = async (assetId: string, status: ClaimStatus) => {
    if (!activeCase) return;
    await persistCaseUpdate({
      ...activeCase,
      assets: activeCase.assets.map((item) =>
        item.id === assetId
          ? { ...item, status, updatedAt: new Date().toISOString() }
          : item
      ),
    });
  };

  const handleToggleChecklist = async (assetId: string, checkId: string) => {
    if (!activeCase) return;
    await persistCaseUpdate({
      ...activeCase,
      assets: activeCase.assets.map((item) =>
        item.id === assetId
          ? {
              ...item,
              checklist: item.checklist.map((chk) =>
                chk.id === checkId ? { ...chk, checked: !chk.checked } : chk
              ),
              updatedAt: new Date().toISOString(),
            }
          : item
      ),
    });
  };

  const handleAskAssistant = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!question.trim() || !activeCase) return;
    setAssistantBusy(true);
    setAssistantError("");
    setAssistantReply("");

    const summary = `Deceased: ${activeCase.deceasedName} (${activeCase.relationship}). Tracked categories: ${
      activeCase.assets.map((a) => `${a.category} (${a.status})`).join(", ") || "None yet"
    }.`;

    try {
      const token = getSessionToken();
      const response = await fetch("/api/claim-assistant", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ question: question.trim(), contextSummary: summary }),
      });
      const data = await response.json();
      if (!response.ok) {
        setAssistantError(data.error || "Unable to fetch guidance right now.");
        return;
      }
      setAssistantReply(data.reply);
    } catch {
      setAssistantError("Could not reach the claim guidance service.");
    } finally {
      setAssistantBusy(false);
    }
  };

  const handleDeleteCase = async (caseId: string) => {
    setApiError("");
    try {
      await apiDeleteClaim(caseId);
      const remaining = cases.filter((c) => c.id !== caseId);
      setCases(remaining);
      if (selectedId === caseId) {
        setSelectedId(remaining[0]?.id ?? null);
        if (remaining.length === 0) setCreatingNew(true);
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Could not remove claim case.");
    }
  };

  if (loading) {
    return (
      <main className="min-h-[calc(100vh-68px)] bg-[#FAF8F4] flex items-center justify-center p-8">
        <p className="text-[15px] text-[#5B6963]">Loading claim cases...</p>
      </main>
    );
  }

  return (
    <main className="min-h-[calc(100vh-68px)] bg-[#FAF8F4] py-10 lg:py-14 px-6 lg:px-10">
      <div className="mx-auto max-w-[1200px]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#E0DAD0] pb-8">
          <div>
            <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">
              After a loss · Asset Discovery & Claim Roadmap
            </p>
            <h1 className="mt-2 font-serif text-[36px] lg:text-[42px] font-semibold leading-tight text-[#14201C]">
              Deceased-Person Claim Cases
            </h1>
            <p className="mt-1.5 text-[14.5px] text-[#5B6963]">
              Organize available documents, identify potential financial institutions, prepare checklists, and track claim progress.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setCreatingNew(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>New Claim Case</span>
            </button>
            <button
              type="button"
              onClick={onSwitchToVault}
              className="rounded-lg border border-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] cursor-pointer"
            >
              Family Dashboard
            </button>
          </div>
        </div>

        {apiError && (
          <p className="mt-6 rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-4 py-3 text-[14px] text-[#7D2929]">
            {apiError}
          </p>
        )}

        {creatingNew ? (
          <form
            onSubmit={handleRegisterCase}
            className="mt-9 max-w-[740px] rounded-2xl border border-[#E0DAD0] bg-white p-8 space-y-6"
          >
            <div>
              <h2 className="font-serif text-[30px] font-semibold text-[#14201C]">
                Register a Claim Case
              </h2>
              <p className="mt-1.5 text-[14.5px] text-[#5B6963]">
                The deceased person did not need to register beforehand. Enter basic details to begin organizing documents and claim steps.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="dec-name" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                  Deceased Person's Full Name
                </label>
                <input
                  id="dec-name"
                  type="text"
                  required
                  value={deceasedName}
                  onChange={(e) => setDeceasedName(e.target.value)}
                  placeholder="Full legal name"
                  className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[15px] focus:border-[#163C2E] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="dec-rel" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                  Your Relationship
                </label>
                <input
                  id="dec-rel"
                  type="text"
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value)}
                  placeholder="e.g., Spouse, Daughter, Son"
                  className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[15px] focus:border-[#163C2E] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="dec-date" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                  Date of Passing
                </label>
                <input
                  id="dec-date"
                  type="date"
                  value={dateOfPassing}
                  onChange={(e) => setDateOfPassing(e.target.value)}
                  className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[15px] focus:border-[#163C2E] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="dec-notes" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                Available Documents or Initial Notes
              </label>
              <textarea
                id="dec-notes"
                rows={3}
                value={caseNotes}
                onChange={(e) => setCaseNotes(e.target.value)}
                placeholder="Note what you already have (e.g., death certificate copy, bank passbook, employer PF contact)."
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[15px] focus:border-[#163C2E] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-2 border-t border-[#E7E1D5]">
              {cases.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCreatingNew(false)}
                  className="rounded-lg border border-[#D6CFC2] px-5 py-2.5 text-[14px] font-medium text-[#384540] cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="rounded-lg bg-[#163C2E] px-7 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
              >
                Create Claim Case
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <aside className="lg:col-span-3 space-y-3">
              <p className="text-[12px] font-semibold tracking-[0.08em] uppercase text-[#5B6963]">
                Your Cases
              </p>
              {cases.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    item.id === selectedId
                      ? "border-[#163C2E] bg-white"
                      : "border-[#E0DAD0] bg-[#F2EEE6]/50 hover:bg-white"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className="w-full text-left cursor-pointer"
                  >
                    <p className="font-serif text-[20px] font-semibold text-[#14201C] truncate">
                      {item.deceasedName}
                    </p>
                    <p className="text-[12.5px] text-[#5B6963]">
                      {item.relationship} · {item.assets.length} claim leads
                    </p>
                  </button>
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleDeleteCase(item.id)}
                      className="inline-flex items-center gap-1 text-[12px] text-[#5B6963] hover:text-[#7D2929] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              ))}
            </aside>

            {activeCase && (
              <div className="lg:col-span-9 space-y-8">
                <div className="rounded-xl border border-[#E0DAD0] bg-white p-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-serif text-[30px] font-semibold text-[#14201C]">
                      {activeCase.deceasedName}
                    </h2>
                    <span className="text-[13px] text-[#5B6963]">
                      {activeCase.dateOfPassing
                        ? `Passed ${formatReadableDate(activeCase.dateOfPassing)}`
                        : `Opened ${formatReadableDate(activeCase.createdAt)}`}
                    </span>
                  </div>
                  {activeCase.notes && (
                    <p className="mt-2 text-[14.5px] text-[#384540]">{activeCase.notes}</p>
                  )}
                </div>

                {/* AI Document Scanner */}
                <section className="rounded-xl border border-[#E0DAD0] bg-white p-6 lg:p-7 space-y-5">
                  <div className="flex items-start gap-3">
                    <FileSearch className="h-5 w-5 text-[#163C2E] mt-1 shrink-0" />
                    <div>
                      <h3 className="font-serif text-[25px] font-semibold text-[#14201C]">
                        AI Document Scanner & Asset Discovery
                      </h3>
                      <p className="text-[14px] text-[#5B6963]">
                        Upload a PDF statement, policy image, or text file—or paste an email/SMS alert—to identify potential institutions and document checklists.
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleScanDocument} className="space-y-4">
                    <label className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-dashed border-[#C7BFB0] bg-[#FAF8F4] px-4 py-4 cursor-pointer hover:border-[#163C2E] transition-colors">
                      <span className="inline-flex items-center gap-2.5 text-[14px] text-[#384540]">
                        <Upload className="h-4 w-4 text-[#163C2E]" />
                        <span>
                          {selectedFile
                            ? selectedFile.name
                            : "Choose PDF, PNG, JPEG, WebP, or TXT document (max 7 MB)"}
                        </span>
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                        className="sr-only"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                      />
                    </label>

                    <textarea
                      rows={3}
                      value={snippet}
                      onChange={(e) => setSnippet(e.target.value)}
                      placeholder="Or paste text from an insurance renewal notice, bank SMS, or email snippet..."
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[14.5px] focus:border-[#163C2E] focus:outline-none"
                    />

                    {scanError && (
                      <p className="rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-4 py-2.5 text-[13.5px] text-[#7D2929]">
                        {scanError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={scanning}
                      className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] disabled:opacity-60 cursor-pointer"
                    >
                      {scanning ? "Analyzing document..." : "Scan Document for Leads"}
                    </button>
                  </form>

                  {scanResult && (
                    <div className="rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-5 space-y-4">
                      <p className="text-[14.5px] font-medium text-[#14201C]">{scanResult.summary}</p>
                      {scanResult.detectedAssets.length > 0 ? (
                        <div className="space-y-3">
                          {scanResult.detectedAssets.map((lead, idx) => (
                            <div
                              key={`${lead.institution}-${idx}`}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#E0DAD0] bg-white p-4"
                            >
                              <div>
                                <p className="font-semibold text-[#14201C]">{lead.institution}</p>
                                <p className="text-[13px] text-[#5B6963]">
                                  {lead.category} · Ref {lead.maskedReference}
                                </p>
                                <p className="mt-1 text-[13px] text-[#384540]">{lead.evidenceNote}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddDetectedLead(
                                    lead.institution,
                                    lead.category,
                                    lead.maskedReference,
                                    lead.evidenceNote,
                                    lead.suggestedDocuments
                                  )
                                }
                                className="rounded-lg border border-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Add to Tracker
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[13.5px] text-[#5B6963]">
                          No specific institutions could be verified from that input.
                        </p>
                      )}
                      <p className="text-[12px] text-[#5B6963]">{scanResult.disclaimer}</p>
                    </div>
                  )}
                </section>

                {/* Manual Lead Entry + Claim Progress Tracker */}
                <section className="space-y-5">
                  <div>
                    <h3 className="font-serif text-[26px] font-semibold text-[#14201C]">
                      Claim Progress Tracker & Document Checklists
                    </h3>
                    <p className="text-[14px] text-[#5B6963]">
                      Track each institution separately and check off required documents as you prepare them.
                    </p>
                  </div>

                  <form
                    onSubmit={handleAddManualAsset}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-3 rounded-xl border border-[#E0DAD0] bg-white p-4"
                  >
                    <select
                      value={manualCategory}
                      onChange={(e) => setManualCategory(e.target.value as FinancialCategory)}
                      className="sm:col-span-4 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
                    >
                      {FINANCIAL_CATEGORIES.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={manualInstitution}
                      onChange={(e) => setManualInstitution(e.target.value)}
                      placeholder="Institution name"
                      className="sm:col-span-4 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
                    />
                    <input
                      type="text"
                      value={manualRef}
                      onChange={(e) => setManualRef(e.target.value)}
                      placeholder="Last 4 digits (optional)"
                      className="sm:col-span-2 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
                    />
                    <button
                      type="submit"
                      className="sm:col-span-2 rounded-lg bg-[#163C2E] px-4 py-2 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
                    >
                      Add Lead
                    </button>
                  </form>

                  {activeCase.assets.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#CFC7B8] bg-[#F2EEE6]/50 p-10 text-center text-[14.5px] text-[#5B6963]">
                      No claim items added yet. Scan a document above or add a known bank, policy, or investment manually to generate its checklist.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {activeCase.assets.map((asset) => {
                        const checkedCount = asset.checklist.filter((c) => c.checked).length;
                        return (
                          <article
                            key={asset.id}
                            className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E7E1D5] pb-4">
                              <div>
                                <h4 className="font-serif text-[23px] font-semibold text-[#14201C]">
                                  {asset.institution}
                                </h4>
                                <p className="text-[13px] text-[#5B6963]">
                                  {asset.category} · Ref {asset.maskedReference} · {checkedCount}/{asset.checklist.length} documents ready
                                </p>
                              </div>
                              <select
                                value={asset.status}
                                onChange={(e) =>
                                  handleStatusChange(asset.id, e.target.value as ClaimStatus)
                                }
                                className="rounded-lg border border-[#163C2E]/40 bg-[#F3F7F5] px-3.5 py-2 text-[13.5px] font-medium text-[#163C2E]"
                              >
                                {CLAIM_STATUSES.map((status) => (
                                  <option key={status} value={status}>
                                    {status}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <ul className="space-y-2">
                              {asset.checklist.map((item) => (
                                <li key={item.id}>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleChecklist(asset.id, item.id)}
                                    className="flex items-start gap-2.5 text-left text-[14px] text-[#384540] hover:text-[#163C2E] cursor-pointer"
                                  >
                                    {item.checked ? (
                                      <CheckSquare className="h-4 w-4 text-[#163C2E] mt-0.5 shrink-0" />
                                    ) : (
                                      <Square className="h-4 w-4 text-[#8D9893] mt-0.5 shrink-0" />
                                    )}
                                    <span className={item.checked ? "line-through text-[#6E7B75]" : ""}>
                                      {item.label}
                                    </span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Smart Claim Assistant */}
                <section className="rounded-xl border border-[#E0DAD0] bg-[#F2EEE6]/70 p-6 lg:p-7 space-y-4">
                  <div className="flex items-start gap-3">
                    <MessageSquareText className="h-5 w-5 text-[#163C2E] mt-1 shrink-0" />
                    <div>
                      <h3 className="font-serif text-[24px] font-semibold text-[#14201C]">
                        Smart Claim Assistant
                      </h3>
                      <p className="text-[13.5px] text-[#5B6963]">
                        Ask plain-language questions about claim forms, nominee rules, or next steps. Informational guidance only.
                      </p>
                    </div>
                  </div>
                  <form onSubmit={handleAskAssistant} className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="e.g., What documents are needed if a bank account has no nominee?"
                      className="flex-1 rounded-lg border border-[#D6CFC2] bg-white px-4 py-2.5 text-[14.5px] focus:border-[#163C2E] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={assistantBusy}
                      className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    >
                      {assistantBusy ? "Thinking..." : "Ask Assistant"}
                    </button>
                  </form>
                  {assistantError && (
                    <p className="text-[13.5px] text-[#7D2929]">{assistantError}</p>
                  )}
                  {assistantReply && (
                    <div className="rounded-lg border border-[#E0DAD0] bg-white p-5 text-[14.5px] leading-[1.7] text-[#283530] whitespace-pre-wrap">
                      {assistantReply}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

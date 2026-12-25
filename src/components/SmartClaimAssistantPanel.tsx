import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FilePenLine,
  Globe,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import {
  apiAskClaimChat,
  apiDeleteClaimLetter,
  apiGenerateClaimLetter,
  apiGenerateClaimPlan,
  apiUpdateClaimLetter,
  apiUpdateClaimPlan,
  apiUpdateRoadmapTask,
} from "../lib/discoveryApi";
import { formatReadableDate } from "../lib/storage";
import type {
  ClaimAssetSubType,
  ClaimLetterRecord,
  ClaimLetterType,
  ClaimPlanRecord,
  ClaimRoadmapTask,
  DiscoveryCaseRecord,
  DiscoveryDocumentRecord,
} from "../types/discovery";

type AssistantView = "plans" | "guidance" | "letters" | "chat" | "sources";
type Lang = "en" | "hi" | "gu";

interface SmartClaimAssistantPanelProps {
  activeCase: DiscoveryCaseRecord;
  onCaseUpdated: (updated: DiscoveryCaseRecord, notice?: string) => void;
  onError: (msg: string) => void;
  onPreviewDoc: (doc: DiscoveryDocumentRecord) => void;
}

const SUBTYPES: ClaimAssetSubType[] = [
  "Bank savings accounts",
  "Fixed deposits",
  "Life insurance",
  "Health insurance",
  "Mutual funds",
  "Shares and demat accounts",
  "EPF",
  "PPF",
  "NPS",
  "Pension accounts",
];

const LETTER_TYPES: ClaimLetterType[] = [
  "Bank account claim",
  "Fixed deposit claim",
  "Life insurance claim",
  "Mutual fund transmission request",
  "Demat/share transmission request",
  "EPF claim assistance",
  "Missing document clarification",
  "Claim status follow-up",
  "Additional document submission",
];

const STARTER_QUESTIONS = [
  "What should I do if there is no nominee?",
  "Why is a legal heir certificate requested?",
  "Which documents are still missing?",
  "What should I do after submitting my bank claim?",
];

export function SmartClaimAssistantPanel({
  activeCase,
  onCaseUpdated,
  onError,
  onPreviewDoc,
}: SmartClaimAssistantPanelProps) {
  const [view, setView] = useState<AssistantView>("plans");
  const [lang, setLang] = useState<Lang>("en");

  // Plan generation controls
  const [selectedAssetId, setSelectedAssetId] = useState(
    activeCase.possibleAssets[0]?.id || ""
  );
  const [subTypeOverride, setSubTypeOverride] = useState<"" | ClaimAssetSubType>("");
  const [nomineeOverride, setNomineeOverride] = useState<"auto" | "yes" | "no">("auto");
  const [addDocsFlag, setAddDocsFlag] = useState(false);
  const [addDocsNote, setAddDocsNote] = useState("");
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [activePlanId, setActivePlanId] = useState<string>(
    activeCase.claimPlans?.[0]?.id || ""
  );
  const [taskDrafts, setTaskDrafts] = useState<
    Record<string, { notes: string; ack: string; docId: string }>
  >({});
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [outcomeDraft, setOutcomeDraft] = useState("");

  // Letter generator controls
  const [letterType, setLetterType] = useState<ClaimLetterType>(LETTER_TYPES[0]);
  const [letterPlanId, setLetterPlanId] = useState<string>(
    activeCase.claimPlans?.[0]?.id || ""
  );
  const [letterInstitution, setLetterInstitution] = useState("");
  const [letterContext, setLetterContext] = useState("");
  const [generatingLetter, setGeneratingLetter] = useState(false);
  const [editingLetterId, setEditingLetterId] = useState<string | null>(null);
  const [letterEditBody, setLetterEditBody] = useState("");
  const [letterEditTitle, setLetterEditTitle] = useState("");
  const [copiedLetterId, setCopiedLetterId] = useState<string | null>(null);

  // Chat controls
  const [chatInput, setChatInput] = useState("");
  const [askingChat, setAskingChat] = useState(false);

  const readiness = activeCase.claimReadiness || {
    totalPossibleAssets: activeCase.possibleAssets.length,
    assetsAwaitingReview: activeCase.summary.possibleAssetsAwaitingCount,
    checklistsGenerated: activeCase.claimPlans?.length || 0,
    documentsAvailable: 0,
    documentsMissing: 0,
    completedActionItems: 0,
    pendingActions: 0,
    readinessByAsset: [],
  };
  const plans = activeCase.claimPlans || [];
  const letters = activeCase.claimLetters || [];
  const chat = activeCase.claimChat || [];
  const guidance = activeCase.specialCaseGuidance || [];
  const sources = activeCase.officialSources || [];

  const activePlan: ClaimPlanRecord | null =
    plans.find((p) => p.id === activePlanId) || plans[0] || null;

  const getTaskDraft = (t: ClaimRoadmapTask) =>
    taskDrafts[t.id] || {
      notes: t.notes || "",
      ack: t.acknowledgementRef || "",
      docId: t.attachedDocumentId || "",
    };

  const handleGeneratePlan = async (assetId?: string) => {
    const targetId = assetId || selectedAssetId;
    if (!targetId) {
      onError("Please select a possible asset first.");
      return;
    }
    setGeneratingPlan(true);
    onError("");
    try {
      const payload: Record<string, unknown> = {
        possibleAssetId: targetId,
        additionalDocsRequested: addDocsFlag,
        additionalDocsNote: addDocsNote,
      };
      if (subTypeOverride) payload.subType = subTypeOverride;
      if (nomineeOverride === "yes") payload.hasNominee = true;
      if (nomineeOverride === "no") payload.hasNominee = false;
      const res = await apiGenerateClaimPlan(activeCase.id, payload);
      setActivePlanId(res.planId);
      setLetterPlanId(res.planId);
      onCaseUpdated(res.discoveryCase, "Personalized claim checklist & 9-step roadmap generated.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not generate claim roadmap.");
    } finally {
      setGeneratingPlan(false);
    }
  };

  const handleToggleAdditionalDocs = async (plan: ClaimPlanRecord) => {
    onError("");
    try {
      const next = !plan.additionalDocsRequested;
      const res = await apiUpdateClaimPlan(activeCase.id, plan.id, {
        additionalDocsRequested: next,
      });
      onCaseUpdated(
        res.discoveryCase,
        next
          ? "Checklist updated for institution-requested additional documents."
          : "Additional-document flag cleared."
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update claim plan.");
    }
  };

  const handleSaveTask = async (
    plan: ClaimPlanRecord,
    task: ClaimRoadmapTask,
    overrideCompleted?: boolean
  ) => {
    setSavingTaskId(task.id);
    onError("");
    const d = getTaskDraft(task);
    try {
      const res = await apiUpdateRoadmapTask(activeCase.id, plan.id, task.id, {
        completed: typeof overrideCompleted === "boolean" ? overrideCompleted : task.completed,
        notes: d.notes,
        acknowledgementRef: d.ack,
        attachedDocumentId: d.docId,
      });
      onCaseUpdated(res.discoveryCase, `Updated Step ${task.stepNumber}: ${task.title}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save task.");
    } finally {
      setSavingTaskId(null);
    }
  };

  const handleGenerateLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneratingLetter(true);
    onError("");
    try {
      const res = await apiGenerateClaimLetter(activeCase.id, {
        letterType,
        claimPlanId: letterPlanId || undefined,
        institutionName: letterInstitution,
        extraContext: letterContext,
      });
      const newest = res.discoveryCase.claimLetters?.[0];
      if (newest) {
        setEditingLetterId(newest.id);
        setLetterEditBody(newest.body);
        setLetterEditTitle(newest.title);
      }
      setLetterContext("");
      onCaseUpdated(
        res.discoveryCase,
        `Draft "${letterType}" letter generated. Review and edit before submitting.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not generate claim letter.");
    } finally {
      setGeneratingLetter(false);
    }
  };

  const handleSaveLetterEdit = async (letterId: string) => {
    onError("");
    try {
      const res = await apiUpdateClaimLetter(activeCase.id, letterId, {
        title: letterEditTitle,
        body: letterEditBody,
      });
      setEditingLetterId(null);
      onCaseUpdated(res.discoveryCase, "Draft letter edits saved.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save letter edits.");
    }
  };

  const handleCopyLetter = async (letter: ClaimLetterRecord) => {
    try {
      await navigator.clipboard.writeText(letter.body);
      setCopiedLetterId(letter.id);
      setTimeout(() => setCopiedLetterId(null), 2000);
    } catch {
      onError("Could not copy to clipboard.");
    }
  };

  const handleDownloadLetter = (letter: ClaimLetterRecord) => {
    const blob = new Blob([letter.body], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${letter.letterType.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_draft.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleAskChat = async (questionOverride?: string) => {
    const q = (questionOverride ?? chatInput).trim();
    if (!q) return;
    setAskingChat(true);
    onError("");
    try {
      const res = await apiAskClaimChat(activeCase.id, q);
      setChatInput("");
      onCaseUpdated(res.discoveryCase);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not get assistant guidance.");
    } finally {
      setAskingChat(false);
    }
  };

  const reqBadgeClass = (t: string) => {
    if (t === "Mandatory") return "border-[#C9DBD1] bg-[#EEF5F1] text-[#163C2E]";
    if (t === "Conditional") return "border-[#E2D5B8] bg-[#FCF9F2] text-[#6A5328]";
    return "border-[#D6CFC2] bg-[#FAF8F4] text-[#4A4335]";
  };

  return (
    <div className="space-y-6">
      {/* Legal Safeguard Banner */}
      <div className="rounded-xl border border-[#E2D5B8] bg-[#FCF9F2] p-4 flex items-start gap-3 text-[13px] text-[#4A4335]">
        <ShieldAlert className="h-4.5 w-4.5 text-[#8A5A1A] mt-0.5 shrink-0" />
        <p className="leading-relaxed">
          <strong>Important legal notice:</strong> The financial institution makes the final claim decision. Confirming an asset here does <strong>not</strong> establish legal proof of ownership, and nominee status does <strong>not</strong> automatically confer sole beneficial ownership. Family Claim Helper never automatically submits claims or guarantees settlements.
        </p>
      </div>

      {/* Claim Readiness Dashboard (real dynamic metrics) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: "Possible Assets", value: readiness.totalPossibleAssets },
          { label: "Awaiting Review", value: readiness.assetsAwaitingReview },
          { label: "Checklists Ready", value: readiness.checklistsGenerated },
          { label: "Docs Available", value: readiness.documentsAvailable },
          { label: "Docs Missing", value: readiness.documentsMissing },
          { label: "Tasks Done", value: readiness.completedActionItems },
          { label: "Tasks Pending", value: readiness.pendingActions },
        ].map((m) => (
          <div
            key={m.label}
            className="rounded-xl border border-[#E0DAD0] bg-white px-4 py-3.5"
          >
            <p className="text-[11.5px] font-medium text-[#5B6963] leading-tight">
              {m.label}
            </p>
            <p className="mt-1 font-serif text-[28px] font-semibold leading-none text-[#14201C] tabular-nums">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {readiness.readinessByAsset.length > 0 && (
        <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#163C2E]">
            Claim Readiness by Asset (calculated from uploaded documents &amp; completed steps)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {readiness.readinessByAsset.map((item) => (
              <button
                key={item.planId}
                type="button"
                onClick={() => {
                  setActivePlanId(item.planId);
                  setView("plans");
                }}
                className="text-left rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] p-3.5 space-y-2 hover:border-[#163C2E] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[#14201C] truncate">
                    {item.institutionName} · {item.subType}
                  </span>
                  <span className="font-mono font-semibold text-[#163C2E] tabular-nums shrink-0">
                    {item.readinessPct}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E7E1D5] overflow-hidden">
                  <div
                    className="h-full bg-[#163C2E] transition-all"
                    style={{ width: `${item.readinessPct}%` }}
                  />
                </div>
                <p className="text-[11.5px] text-[#5B6963]">
                  Docs: {item.docsAvailable} available, {item.docsMissing} missing · Tasks:{" "}
                  {item.completedTasks} done, {item.pendingTasks} pending
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#E0DAD0] pb-3">
        {[
          { id: "plans" as AssistantView, label: `Roadmaps & Checklists (${plans.length})`, icon: ClipboardCheck },
          { id: "guidance" as AssistantView, label: `Special-Case Guidance (${guidance.length})`, icon: Globe },
          { id: "letters" as AssistantView, label: `AI Claim Letters (${letters.length})`, icon: FilePenLine },
          { id: "chat" as AssistantView, label: "Guidance Chat", icon: MessageSquareText },
          { id: "sources" as AssistantView, label: `Official Sources (${sources.length})`, icon: BookOpen },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = view === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setView(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium border cursor-pointer ${
                active
                  ? "bg-[#163C2E] text-[#FAF8F4] border-[#163C2E]"
                  : "bg-white text-[#384540] border-[#D6CFC2] hover:border-[#163C2E]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. ROADMAPS & CHECKLISTS */}
      {view === "plans" && (
        <div className="space-y-6">
          {activeCase.canEdit && (
            <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                Generate Personalized Claim Roadmap
              </h2>
              {activeCase.possibleAssets.length === 0 ? (
                <p className="text-[13.5px] text-[#5B6963]">
                  Add or scan at least one asset in <strong>AI Document Scanner</strong> or <strong>Possible Assets</strong> to build an asset-specific checklist and claim roadmap.
                </p>
              ) : (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select
                      value={selectedAssetId}
                      onChange={(e) => setSelectedAssetId(e.target.value)}
                      className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
                    >
                      <option value="">Select asset...</option>
                      {activeCase.possibleAssets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.institutionName} · {p.assetCategory} ({p.status})
                        </option>
                      ))}
                    </select>
                    <select
                      value={subTypeOverride}
                      onChange={(e) =>
                        setSubTypeOverride(e.target.value as "" | ClaimAssetSubType)
                      }
                      className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
                    >
                      <option value="">Auto-detect asset sub-type</option>
                      {SUBTYPES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <select
                      value={nomineeOverride}
                      onChange={(e) =>
                        setNomineeOverride(e.target.value as "auto" | "yes" | "no")
                      }
                      className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
                    >
                      <option value="auto">Nominee: From asset / legal flags</option>
                      <option value="yes">Nominee registered</option>
                      <option value="no">No nominee registered</option>
                    </select>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-[13px] text-[#384540] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={addDocsFlag}
                        onChange={(e) => setAddDocsFlag(e.target.checked)}
                        className="accent-[#163C2E]"
                      />
                      <span>Institution requested additional documents</span>
                    </label>
                    {addDocsFlag && (
                      <input
                        placeholder="Note what the institution asked for..."
                        value={addDocsNote}
                        onChange={(e) => setAddDocsNote(e.target.value)}
                        className="flex-1 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-1.5 text-[13px]"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={generatingPlan || !selectedAssetId}
                    onClick={() => void handleGeneratePlan()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#163C2E] px-5 py-2.5 text-[13.5px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw className={`h-4 w-4 ${generatingPlan ? "animate-spin" : ""}`} />
                    <span>
                      {generatingPlan ? "Building Roadmap..." : "Generate / Refresh Checklist & Roadmap"}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {plans.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">
              No claim roadmaps generated yet. Choose an asset above to generate a dynamic checklist and 9-step roadmap.
            </p>
          ) : (
            <div className="space-y-5">
              {plans.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {plans.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setActivePlanId(pl.id)}
                      className={`rounded-lg border px-3.5 py-2 text-[13px] font-medium cursor-pointer ${
                        activePlan?.id === pl.id
                          ? "border-[#163C2E] bg-[#EEF5F1] text-[#163C2E]"
                          : "border-[#D6CFC2] bg-white text-[#384540]"
                      }`}
                    >
                      {pl.institutionName} · {pl.subType}
                    </button>
                  ))}
                </div>
              )}

              {activePlan && (
                <div className="space-y-5">
                  <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[12px] text-[#5B6963]">
                          Ref {activePlan.maskedReference} · {activePlan.hasNominee ? `Nominee: ${activePlan.nomineeName || "Registered"}` : "No nominee registered"}
                        </p>
                        <h3 className="font-serif text-[26px] font-semibold text-[#14201C]">
                          {activePlan.institutionName} — {activePlan.subType}
                        </h3>
                      </div>
                      {activeCase.canEdit && (
                        <button
                          type="button"
                          onClick={() => void handleToggleAdditionalDocs(activePlan)}
                          className="rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] font-medium text-[#14201C] shrink-0 cursor-pointer"
                        >
                          {activePlan.additionalDocsRequested
                            ? "Additional Docs Flagged (Clear)"
                            : "Flag Additional Docs Requested"}
                        </button>
                      )}
                    </div>

                    {/* Dynamic Document Checklist */}
                    <div className="space-y-2.5">
                      <h4 className="text-[14px] font-semibold text-[#14201C]">
                        Dynamic Document Checklist ({activePlan.checklist.length} items)
                      </h4>
                      <div className="divide-y divide-[#E7E1D5] rounded-lg border border-[#E7E1D5]">
                        {activePlan.checklist.map((item) => {
                          const matchedDoc = item.matchedDocumentId
                            ? activeCase.documents.find((d) => d.id === item.matchedDocumentId)
                            : undefined;
                          return (
                            <div key={item.id} className="p-4 space-y-1.5 text-[13px]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-semibold text-[#14201C]">
                                  {item.documentName}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${reqBadgeClass(item.requirementType)}`}
                                  >
                                    {item.requirementType}
                                  </span>
                                  <span
                                    className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                                      item.available
                                        ? "border-[#C9DBD1] bg-[#EEF5F1] text-[#163C2E]"
                                        : "border-[#E6C7C7] bg-[#FDF5F5] text-[#7D2929]"
                                    }`}
                                  >
                                    {item.available ? "Uploaded" : item.verificationStatus}
                                  </span>
                                </div>
                              </div>
                              <p className="text-[#384540]">{item.reason}</p>
                              <p className="text-[12.5px] text-[#5B6963]">
                                <strong>How to obtain:</strong> {item.howToObtain}
                              </p>
                              <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#5B6963] pt-0.5">
                                {item.sourceUrl ? (
                                  <a
                                    href={item.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[#163C2E] underline font-medium"
                                  >
                                    <span>Source: {item.sourceLabel}</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <span className="font-medium text-[#6A5328]">
                                    Please confirm with the institution.
                                  </span>
                                )}
                                <span>Checked: {item.lastCheckedDate}</span>
                                {item.needsInstitutionConfirm && item.sourceUrl && (
                                  <span className="text-[#6A5328]">
                                    · Please confirm exact format with the institution.
                                  </span>
                                )}
                                {matchedDoc && (
                                  <button
                                    type="button"
                                    onClick={() => onPreviewDoc(matchedDoc)}
                                    className="inline-flex items-center gap-1 text-[#163C2E] underline font-medium cursor-pointer"
                                  >
                                    <Eye className="h-3 w-3" />
                                    <span>{matchedDoc.originalName}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* 9-Step Ordered Action Roadmap */}
                  <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
                    <h4 className="font-serif text-[23px] font-semibold text-[#14201C]">
                      Ordered 9-Step Claim Roadmap
                    </h4>
                    <div className="space-y-3">
                      {activePlan.roadmap.map((task) => {
                        const draft = getTaskDraft(task);
                        const isSaving = savingTaskId === task.id;
                        return (
                          <div
                            key={task.id}
                            className={`rounded-lg border p-4 space-y-2.5 ${
                              task.completed
                                ? "border-[#C9DBD1] bg-[#F5F9F6]"
                                : "border-[#E0DAD0] bg-white"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <label className="flex items-start gap-2.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={!activeCase.canEdit || isSaving}
                                  checked={task.completed}
                                  onChange={() =>
                                    void handleSaveTask(activePlan, task, !task.completed)
                                  }
                                  className="mt-1 h-4 w-4 accent-[#163C2E] shrink-0"
                                />
                                <div>
                                  <p className="font-semibold text-[14px] text-[#14201C]">
                                    Step {task.stepNumber}: {task.title}
                                  </p>
                                  <p className="text-[12.5px] text-[#5B6963]">
                                    {task.description}
                                  </p>
                                  {task.completedAt && (
                                    <p className="text-[11.5px] text-[#163C2E] mt-0.5">
                                      Completed by {task.completedByName} on{" "}
                                      {formatReadableDate(task.completedAt)}
                                    </p>
                                  )}
                                </div>
                              </label>
                            </div>

                            {activeCase.canEdit && (
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#EAE4D9]">
                                <input
                                  placeholder="Notes / status update"
                                  value={draft.notes}
                                  onChange={(e) =>
                                    setTaskDrafts((prev) => ({
                                      ...prev,
                                      [task.id]: { ...draft, notes: e.target.value },
                                    }))
                                  }
                                  className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-1.5 text-[12.5px]"
                                />
                                <input
                                  placeholder="Acknowledgement / Ref #"
                                  value={draft.ack}
                                  onChange={(e) =>
                                    setTaskDrafts((prev) => ({
                                      ...prev,
                                      [task.id]: { ...draft, ack: e.target.value },
                                    }))
                                  }
                                  className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-1.5 text-[12.5px]"
                                />
                                <div className="flex gap-2">
                                  <select
                                    value={draft.docId}
                                    onChange={(e) =>
                                      setTaskDrafts((prev) => ({
                                        ...prev,
                                        [task.id]: { ...draft, docId: e.target.value },
                                      }))
                                    }
                                    className="flex-1 min-w-0 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-2.5 py-1.5 text-[12.5px]"
                                  >
                                    <option value="">Attach doc...</option>
                                    {activeCase.documents.map((d) => (
                                      <option key={d.id} value={d.id}>
                                        {d.originalName}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => void handleSaveTask(activePlan, task)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#163C2E] px-3 py-1.5 text-[12px] font-medium text-[#FAF8F4] shrink-0 cursor-pointer"
                                  >
                                    <Save className="h-3.5 w-3.5" />
                                    <span>Save</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {activeCase.canEdit && (
                      <div className="pt-3 border-t border-[#E7E1D5] flex flex-col sm:flex-row gap-2">
                        <input
                          placeholder={
                            activePlan.outcomeNote
                              ? `Outcome: ${activePlan.outcomeNote}`
                              : "Record final claim outcome (e.g., Approved / Pending / Escalated)"
                          }
                          value={outcomeDraft}
                          onChange={(e) => setOutcomeDraft(e.target.value)}
                          className="flex-1 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!outcomeDraft.trim()) return;
                            try {
                              const res = await apiUpdateClaimPlan(
                                activeCase.id,
                                activePlan.id,
                                { outcomeNote: outcomeDraft.trim() }
                              );
                              setOutcomeDraft("");
                              onCaseUpdated(res.discoveryCase, "Claim outcome note saved.");
                            } catch (err) {
                              onError(err instanceof Error ? err.message : "Could not save outcome.");
                            }
                          }}
                          className="rounded-lg border border-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#163C2E] shrink-0 cursor-pointer"
                        >
                          Save Outcome
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. MULTILINGUAL SPECIAL-CASE GUIDANCE (EN / HI / GU) */}
      {view === "guidance" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-[25px] font-semibold text-[#14201C]">
                Special-Case Guidance
              </h2>
              <p className="text-[13px] text-[#5B6963]">
                Detected automatically from this case&apos;s legal flags, documents, and claim plans.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[#D6CFC2] overflow-hidden bg-white shrink-0">
              {[
                { id: "en" as Lang, label: "English" },
                { id: "hi" as Lang, label: "हिन्दी" },
                { id: "gu" as Lang, label: "ગુજરાતી" },
              ].map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setLang(l.id)}
                  className={`px-3.5 py-1.5 text-[13px] font-medium cursor-pointer ${
                    lang === l.id
                      ? "bg-[#163C2E] text-[#FAF8F4]"
                      : "text-[#384540] hover:bg-[#FAF8F4]"
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          {guidance.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">
              No special edge cases are currently flagged on this case.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {guidance.map((g) => (
                <article
                  key={g.key}
                  className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-2"
                >
                  <h3 className="font-serif text-[21px] font-semibold text-[#14201C]">
                    {g.title}
                  </h3>
                  <p className="text-[14px] text-[#2B3732] leading-relaxed">
                    {g[lang]}
                  </p>
                  <p className="text-[12px] text-[#5B6963] pt-2 border-t border-[#EAE4D9]">
                    {g.note}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. AI CLAIM LETTER GENERATOR (DRAFTS) */}
      {view === "letters" && (
        <div className="space-y-6">
          {activeCase.canEdit && (
            <form
              onSubmit={handleGenerateLetter}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
            >
              <div>
                <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
                  Generate Editable Draft Claim Letter
                </h2>
                <p className="text-[13px] text-[#5B6963]">
                  Drafts use only masked case facts and bracketed placeholders for unknown details. Always review, edit, and pair with the institution&apos;s official claim form.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={letterType}
                  onChange={(e) => setLetterType(e.target.value as ClaimLetterType)}
                  className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
                >
                  {LETTER_TYPES.map((lt) => (
                    <option key={lt} value={lt}>
                      {lt}
                    </option>
                  ))}
                </select>
                <select
                  value={letterPlanId}
                  onChange={(e) => setLetterPlanId(e.target.value)}
                  className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
                >
                  <option value="">Optional: Link to a claim plan...</option>
                  {plans.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.institutionName} ({pl.subType})
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Institution name (if no plan selected)"
                  value={letterInstitution}
                  onChange={(e) => setLetterInstitution(e.target.value)}
                  className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
                />
              </div>
              <textarea
                rows={2}
                placeholder="Optional extra note (e.g., date submitted, acknowledgement ref, specific additional docs requested)"
                value={letterContext}
                onChange={(e) => setLetterContext(e.target.value)}
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              />
              <button
                type="submit"
                disabled={generatingLetter}
                className="inline-flex items-center gap-2 rounded-lg bg-[#163C2E] px-5 py-2.5 text-[13.5px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer"
              >
                {generatingLetter ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FilePenLine className="h-4 w-4" />
                )}
                <span>{generatingLetter ? "Generating Draft..." : "Generate Draft Letter"}</span>
              </button>
            </form>
          )}

          {letters.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#CFC7B8] p-8 text-center text-[14px] text-[#5B6963]">
              No draft letters generated yet.
            </p>
          ) : (
            <div className="space-y-4">
              {letters.map((l) => {
                const isEditing = editingLetterId === l.id;
                return (
                  <article
                    key={l.id}
                    className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div>
                        <span className="inline-block text-[11px] font-semibold uppercase tracking-[0.06em] px-2 py-0.5 rounded border border-[#E2D5B8] bg-[#FCF9F2] text-[#6A5328]">
                          Draft — Not an Official Institution Form
                        </span>
                        <h3 className="mt-1 font-serif text-[21px] font-semibold text-[#14201C]">
                          {l.title}
                        </h3>
                        <p className="text-[12px] text-[#5B6963]">
                          Created by {l.createdByName} · Updated {formatReadableDate(l.updatedAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyLetter(l)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-2.5 py-1.5 text-[12px] cursor-pointer"
                        >
                          {copiedLetterId === l.id ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#163C2E]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedLetterId === l.id ? "Copied" : "Copy"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadLetter(l)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D6CFC2] px-2.5 py-1.5 text-[12px] cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download</span>
                        </button>
                        {activeCase.canEdit && !isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLetterId(l.id);
                              setLetterEditTitle(l.title);
                              setLetterEditBody(l.body);
                            }}
                            className="rounded-lg border border-[#163C2E] px-2.5 py-1.5 text-[12px] font-medium text-[#163C2E] cursor-pointer"
                          >
                            Edit
                          </button>
                        )}
                        {activeCase.canEdit && (
                          <button
                            type="button"
                            aria-label={`Delete draft ${l.title}`}
                            onClick={async () => {
                              try {
                                const res = await apiDeleteClaimLetter(activeCase.id, l.id);
                                onCaseUpdated(res.discoveryCase, "Draft letter deleted.");
                              } catch (err) {
                                onError(err instanceof Error ? err.message : "Could not delete draft.");
                              }
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6963] hover:text-[#7D2929] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2.5">
                        <input
                          value={letterEditTitle}
                          onChange={(e) => setLetterEditTitle(e.target.value)}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
                        />
                        <textarea
                          rows={12}
                          value={letterEditBody}
                          onChange={(e) => setLetterEditBody(e.target.value)}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2.5 font-mono text-[12.5px] leading-relaxed"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSaveLetterEdit(l.id)}
                            className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
                          >
                            Save Changes
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingLetterId(null)}
                            className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13px] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <pre className="rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] p-4 font-mono text-[12.5px] text-[#2B3732] whitespace-pre-wrap break-words max-h-[340px] overflow-auto leading-relaxed">
                        {l.body}
                      </pre>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. CONTEXTUAL AI GUIDANCE CHAT */}
      {view === "chat" && (
        <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
          <div>
            <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
              Contextual Claim Guidance Chat
            </h2>
            <p className="text-[13px] text-[#5B6963]">
              Answers use this case&apos;s masked details, user-reviewed assets, uploaded documents, checklists, and verified regulatory sources. General guidance is clearly distinguished from confirmed case facts.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {STARTER_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={askingChat}
                onClick={() => void handleAskChat(q)}
                className="rounded-lg border border-[#D4E2DA] bg-[#F3F7F5] px-3 py-1.5 text-[12.5px] text-[#163C2E] hover:bg-[#E7F0EB] cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] p-4 space-y-3 max-h-[420px] overflow-auto">
            {chat.length === 0 ? (
              <p className="text-[13.5px] text-[#5B6963] text-center py-6">
                Ask a question about missing documents, nominees, legal heir certificates, or next steps for this case.
              </p>
            ) : (
              chat.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg p-3.5 text-[13.5px] leading-relaxed ${
                    m.role === "user"
                      ? "bg-[#163C2E] text-[#FAF8F4] ml-8"
                      : "bg-white border border-[#E0DAD0] text-[#1F2B26] mr-8"
                  }`}
                >
                  <p className="text-[11px] font-semibold opacity-75 mb-1">
                    {m.authorName} · {formatReadableDate(m.createdAt)}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{m.content}</p>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskChat();
            }}
            className="flex gap-2"
          >
            <input
              placeholder="Ask about your case documents, nominees, or claim steps..."
              value={chatInput}
              disabled={askingChat}
              onChange={(e) => setChatInput(e.target.value)}
              className="flex-1 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14px]"
            />
            <button
              type="submit"
              disabled={askingChat || !chatInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#163C2E] px-5 py-2.5 text-[13.5px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer"
            >
              {askingChat ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>Ask</span>
            </button>
          </form>
        </div>
      )}

      {/* 5. VERIFIED OFFICIAL SOURCES */}
      {view === "sources" && (
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-4 text-[13px] text-[#163C2E]">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <p>
              Official regulator portals below are listed for independent verification. Family Claim Helper is <strong>not</strong> connected to or endorsed by any bank, insurer, or government agency. When requirements vary by branch or policy, confirm directly with the institution.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sources.map((s) => (
              <article
                key={s.id}
                className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#163C2E]">
                    {s.authority}
                  </span>
                  <span className="text-[11.5px] font-mono text-[#5B6963]">
                    Checked {s.lastCheckedDate}
                  </span>
                </div>
                <h3 className="font-serif text-[20px] font-semibold text-[#14201C]">
                  {s.title}
                </h3>
                <p className="text-[13px] text-[#384540]">{s.scope}</p>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#163C2E] underline pt-1"
                >
                  <span>{s.url}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

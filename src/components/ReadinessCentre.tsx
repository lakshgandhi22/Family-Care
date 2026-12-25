import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  History,
  Lock,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  apiCheckDueReminders,
  apiDownloadEmergencyGuidePdf,
  apiGetEmergencyGuide,
  apiGetReadiness,
  apiUpdateAssetNominee,
  apiUpdateChecklistItem,
  apiUpdateReminder,
} from "../lib/readinessApi";
import { formatReadableDate } from "../lib/storage";
import type {
  ChecklistItemStatus,
  ChecklistSectionId,
  EmergencyGuideData,
  NomineeStatusLabel,
  ReadinessBundle,
  ReminderFrequency,
  UnifiedNomineeAssetRow,
} from "../types/readiness";

export type ReadinessTab =
  | "dashboard"
  | "nominees"
  | "actions"
  | "checklist"
  | "guide"
  | "reminders";

interface ReadinessCentreProps {
  familyId: string;
  initialTab?: ReadinessTab;
  onNavigateVault?: (tab: string) => void;
  onNavigateDashboard?: (section: "members" | "permissions") => void;
  onChanged?: () => void;
}

const SECTION_META: Record<ChecklistSectionId, { label: string; subtitle: string }> = {
  A: { label: "A. Financial Information", subtitle: "Record all accounts, policies, investments, retirement funds, and liabilities." },
  B: { label: "B. Nominee Information", subtitle: "Confirm nominee names, relationships, shares, appointees, and resolve conflicts." },
  C: { label: "C. Important Documents", subtitle: "Upload statements, policies, acknowledgements, legal docs, and verify expiry dates." },
  D: { label: "D. Family Preparedness", subtitle: "Set up trusted family members, permissions, instructions, and periodic reviews." },
};

const ALL_STATUS_LABELS: NomineeStatusLabel[] = [
  "Verified",
  "Recorded",
  "Pending Verification",
  "Missing",
  "Conflict Detected",
  "Institution Confirmation Required",
];

const FREQUENCIES: ReminderFrequency[] = ["Monthly", "Quarterly", "Semi-Annual", "Annual", "Off"];

function statusStyle(status: NomineeStatusLabel): string {
  switch (status) {
    case "Verified":
      return "text-[#163C2E] bg-[#E8EFEb] border-[#C6D8CE]";
    case "Conflict Detected":
      return "text-[#7D2929] bg-[#FDF5F5] border-[#E6C7C7]";
    case "Missing":
      return "text-[#7A4414] bg-[#FCF4EC] border-[#E6CEB6]";
    case "Pending Verification":
      return "text-[#5B523E] bg-[#FCF9F2] border-[#E2D5B8]";
    case "Institution Confirmation Required":
      return "text-[#3D4B63] bg-[#F2F5FA] border-[#CAD4E5]";
    case "Recorded":
    default:
      return "text-[#384540] bg-[#F2EEE6] border-[#DDD6C8]";
  }
}

function priorityStyle(priority: "High Priority" | "Medium Priority" | "Low Priority"): string {
  if (priority === "High Priority") return "text-[#7D2929] bg-[#FDF5F5] border-[#E6C7C7]";
  if (priority === "Medium Priority") return "text-[#5B523E] bg-[#FCF9F2] border-[#E2D5B8]";
  return "text-[#384540] bg-[#F2EEE6] border-[#DDD6C8]";
}

export function ReadinessCentre({
  familyId,
  initialTab = "dashboard",
  onNavigateVault,
  onNavigateDashboard,
  onChanged,
}: ReadinessCentreProps) {
  const [tab, setTab] = useState<ReadinessTab>(initialTab);
  const [bundle, setBundle] = useState<ReadinessBundle | null>(null);
  const [guide, setGuide] = useState<EmergencyGuideData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Nominee filters
  const [nomSearch, setNomSearch] = useState("");
  const [nomKindFilter, setNomKindFilter] = useState<"all" | "bank" | "insurance" | "investment" | "property">("all");
  const [nomStatusFilter, setNomStatusFilter] = useState<"all" | NomineeStatusLabel>("all");
  const [showHistory, setShowHistory] = useState(false);

  // Nominee edit modal/inline state
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [nomForm, setNomForm] = useState({
    nomineeName: "",
    nomineeRelation: "",
    nomineeContact: "",
    nomineeSharePercent: "",
    appointeeName: "",
    appointeeRelation: "",
    appointeeContact: "",
    nominationRegStatus: "Recorded" as NomineeStatusLabel,
    nominationEvidenceDocId: "",
    lastNomineeVerifiedDate: "",
    reason: "",
  });
  const [saving, setSaving] = useState(false);

  // Recommendations filter
  const [prioFilter, setPrioFilter] = useState<"all" | "High Priority" | "Medium Priority" | "Low Priority">("all");
  const [guideLoading, setGuideLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadReadiness = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiGetReadiness(familyId);
      setBundle(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load financial readiness data.");
    } finally {
      setLoading(false);
    }
  }, [familyId]);

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness]);

  const loadGuide = useCallback(async () => {
    setGuideLoading(true);
    setError("");
    try {
      const data = await apiGetEmergencyGuide(familyId);
      setGuide(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load emergency guide.");
    } finally {
      setGuideLoading(false);
    }
  }, [familyId]);

  useEffect(() => {
    if (tab === "guide") {
      void loadGuide();
    }
  }, [tab, loadGuide]);

  const applyBundle = (next: ReadinessBundle, msg?: string) => {
    setBundle(next);
    if (msg) {
      setNotice(msg);
      setError("");
    }
    onChanged?.();
  };

  const openNomineeEditor = (row: UnifiedNomineeAssetRow) => {
    setEditingKey(`${row.assetKind}:${row.assetId}`);
    setNomForm({
      nomineeName: row.nomineeName,
      nomineeRelation: row.nomineeRelation,
      nomineeContact: row.nomineeContact,
      nomineeSharePercent: row.nomineeSharePercent !== null ? String(row.nomineeSharePercent) : "",
      appointeeName: row.appointeeName,
      appointeeRelation: row.appointeeRelation,
      appointeeContact: row.appointeeContact,
      nominationRegStatus: row.statusLabel,
      nominationEvidenceDocId: row.nominationEvidenceDocs[0]?.id ?? "",
      lastNomineeVerifiedDate: row.lastVerificationDate || new Date().toISOString().slice(0, 10),
      reason: "",
    });
    setError("");
    setNotice("");
  };

  const handleSaveNominee = async (row: UnifiedNomineeAssetRow, event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const next = await apiUpdateAssetNominee(familyId, {
        assetKind: row.assetKind,
        assetId: row.assetId,
        nomineeName: nomForm.nomineeName,
        nomineeRelation: nomForm.nomineeRelation,
        nomineeContact: nomForm.nomineeContact,
        nomineeSharePercent: nomForm.nomineeSharePercent ? Number(nomForm.nomineeSharePercent) : undefined,
        appointeeName: nomForm.appointeeName,
        appointeeRelation: nomForm.appointeeRelation,
        appointeeContact: nomForm.appointeeContact,
        nominationRegStatus: nomForm.nominationRegStatus,
        nominationEvidenceDocId: nomForm.nominationEvidenceDocId || null,
        lastNomineeVerifiedDate: nomForm.lastNomineeVerifiedDate || undefined,
        reason: nomForm.reason || undefined,
      });
      setEditingKey(null);
      applyBundle(next, `Updated nominee details for ${row.institutionName}. History preserved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update nominee record.");
    } finally {
      setSaving(false);
    }
  };

  const handleChecklistStatus = async (itemKey: string, status: ChecklistItemStatus) => {
    setError("");
    try {
      const next = await apiUpdateChecklistItem(familyId, itemKey, { status });
      applyBundle(next, `Checklist updated (${status}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update checklist item.");
    }
  };

  const handleReminderSave = async (
    category: ReadinessBundle["reminders"][number]["category"],
    frequency: ReminderFrequency,
    enabled: boolean,
    markReviewed = false
  ) => {
    setError("");
    try {
      const next = await apiUpdateReminder(familyId, category, {
        frequency,
        enabled,
        markReviewed,
      });
      applyBundle(next, markReviewed ? "Review marked complete and rescheduled." : "Review reminder updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update reminder.");
    }
  };

  const handleTriggerDueChecks = async () => {
    setError("");
    try {
      const res = await apiCheckDueReminders(familyId);
      applyBundle(
        res.bundle,
        res.notificationsSent > 0
          ? `Sent ${res.notificationsSent} in-app review reminder notification(s).`
          : "No new review reminders are due today."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check review reminders.");
    }
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setError("");
    try {
      const blob = await apiDownloadEmergencyGuidePdf(familyId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(bundle?.familyName || "Family").replace(/[^a-zA-Z0-9_-]/g, "_")}_Emergency_Guide.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice("My Family Emergency Guide PDF downloaded with masked identifiers.");
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download PDF guide.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const filteredNominees = useMemo(() => {
    if (!bundle) return [];
    const q = nomSearch.trim().toLowerCase();
    return bundle.nomineeRows.filter((row) => {
      if (nomKindFilter !== "all" && row.assetKind !== nomKindFilter) return false;
      if (nomStatusFilter !== "all" && row.statusLabel !== nomStatusFilter) return false;
      if (!q) return true;
      return (
        row.institutionName.toLowerCase().includes(q) ||
        row.assetType.toLowerCase().includes(q) ||
        row.nomineeName.toLowerCase().includes(q) ||
        row.nomineeRelation.toLowerCase().includes(q) ||
        row.maskedIdentifier.toLowerCase().includes(q)
      );
    });
  }, [bundle, nomSearch, nomKindFilter, nomStatusFilter]);

  const filteredRecs = useMemo(() => {
    if (!bundle) return [];
    if (prioFilter === "all") return bundle.recommendations;
    return bundle.recommendations.filter((r) => r.priority === prioFilter);
  }, [bundle, prioFilter]);

  const handleActionJump = (rec: ReadinessBundle["recommendations"][number]) => {
    if (rec.actionTarget.section === "readiness") {
      setTab(rec.actionTarget.tab as ReadinessTab);
      if (rec.actionTarget.assetKind && rec.actionTarget.assetId && bundle) {
        const found = bundle.nomineeRows.find(
          (r) => r.assetKind === rec.actionTarget.assetKind && r.assetId === rec.actionTarget.assetId
        );
        if (found) openNomineeEditor(found);
      }
      return;
    }
    if (rec.actionTarget.section === "vault") {
      onNavigateVault?.(rec.actionTarget.tab);
      return;
    }
    if (rec.actionTarget.section === "members" || rec.actionTarget.section === "permissions") {
      onNavigateDashboard?.(rec.actionTarget.section);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-[15px] text-[#5B6963]">
        Loading Family Financial Readiness & Nominee Management Centre...
      </div>
    );
  }

  if (!bundle) {
    return (
      <div className="rounded-xl border border-[#E6C7C7] bg-[#FDF5F5] p-8 text-center text-[14.5px] text-[#7D2929]">
        {error || "Unable to load readiness centre."}
      </div>
    );
  }

  const tabs: Array<{ id: ReadinessTab; label: string; count?: number }> = [
    { id: "dashboard", label: "Readiness Dashboard" },
    { id: "nominees", label: "My Nominees", count: bundle.nomineeRows.length },
    { id: "actions", label: "What Should I Do Next?", count: bundle.metrics.pendingRecommendedActions },
    { id: "checklist", label: "Preparation Checklist", count: bundle.metrics.checklistPct },
    { id: "guide", label: "My Family Emergency Guide" },
    { id: "reminders", label: "Review My Information", count: bundle.metrics.dueRemindersCount || undefined },
  ];

  const m = bundle.metrics;

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E0DAD0] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">
            Financial Preparedness Centre
          </p>
          <h1 className="mt-1.5 font-serif text-[34px] lg:text-[40px] font-semibold leading-tight text-[#14201C]">
            Family Financial Readiness &amp; Nominees
          </h1>
          <p className="mt-1 text-[14px] text-[#5B6963]">
            Calculated live from your saved vault records, nominee acknowledgements, document expiry dates, and checklist progress.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReadiness()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6CFC2] bg-white px-3.5 py-2 text-[13px] font-medium text-[#384540] hover:bg-[#F2EEE6] self-start cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {!bundle.canEdit && (
        <div className="flex items-center gap-2.5 rounded-lg border border-[#E0DAD0] bg-[#F2EEE6]/80 px-4 py-3 text-[13.5px] text-[#384540]">
          <Lock className="h-4 w-4 text-[#163C2E] shrink-0" />
          <span>Read-only role. You can review readiness status and download authorized masked guides, but cannot edit nominee or checklist records.</span>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 border-b border-[#E0DAD0]">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setError("");
              setNotice("");
            }}
            className={`px-3.5 py-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === t.id
                ? "border-[#163C2E] text-[#163C2E]"
                : "border-transparent text-[#5B6963] hover:text-[#163C2E]"
            }`}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="ml-1.5 font-mono text-[11px] opacity-75">
                {t.id === "checklist" ? `${t.count}%` : t.count}
              </span>
            )}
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

      {/* ---------------- MODULE 1: READINESS DASHBOARD ---------------- */}
      {tab === "dashboard" && (
        <div className="space-y-7">
          {/* Overall Readiness Banner */}
          <section className="rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="text-[11.5px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">
                  Overall Financial Readiness
                </p>
                <p className="mt-1 font-serif text-[46px] font-semibold leading-none text-[#163C2E] tabular-nums">
                  {m.overallReadinessPct}%
                </p>
                <p className="mt-1.5 text-[13.5px] text-[#384540]">
                  Uploading documents alone never gives 100%. Readiness reflects asset coverage, verified nominee acknowledgements, conflict resolution, and family preparedness.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setTab("actions")}
                  className="rounded-lg bg-[#163C2E] px-4 py-2.5 text-[13px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
                >
                  View {m.pendingRecommendedActions} Next Step{m.pendingRecommendedActions === 1 ? "" : "s"}
                </button>
                <button
                  type="button"
                  onClick={() => setTab("guide")}
                  className="rounded-lg border border-[#163C2E] bg-white px-4 py-2.5 text-[13px] font-medium text-[#163C2E] hover:bg-[#FAF8F4] cursor-pointer"
                >
                  Emergency Guide
                </button>
              </div>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#DCE6E0] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#163C2E] transition-all duration-500"
                style={{ width: `${m.overallReadinessPct}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
              {bundle.scoreBreakdown.map((part) => (
                <div key={part.label} className="rounded-lg border border-[#D4E2DA] bg-white/80 px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-[12px] text-[#384540]">
                    <span>{part.label}</span>
                    <span className="font-mono font-semibold text-[#163C2E] tabular-nums">
                      {part.score}/{part.max}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#EAE5DC] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#2B6852]"
                      style={{ width: `${part.max > 0 ? Math.round((part.score / part.max) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 10 Key Metrics Grid */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {[
              { label: "Total Assets Recorded", value: m.totalFinancialAssets, tone: "normal" },
              { label: "Bank Accounts", value: m.totalBankAccounts, tone: "normal" },
              { label: "Insurance Policies", value: m.totalInsurancePolicies, tone: "normal" },
              { label: "Investment Accounts", value: m.totalInvestmentAccounts, tone: "normal" },
              { label: "Nominees Recorded", value: m.totalNomineesRecorded, tone: "normal" },
              { label: "Assets Without Nominees", value: m.assetsWithoutNominees, tone: m.assetsWithoutNominees > 0 ? "warn" : "ok" },
              { label: "Nominees Awaiting Verification", value: m.nomineesAwaitingVerification, tone: m.nomineesAwaitingVerification > 0 ? "warn" : "ok" },
              { label: "Missing / Expired Documents", value: m.missingOrExpiredDocuments, tone: m.missingOrExpiredDocuments > 0 ? "warn" : "ok" },
              { label: "Pending Recommended Actions", value: m.pendingRecommendedActions, tone: m.pendingRecommendedActions > 0 ? "warn" : "ok" },
              { label: "Checklist Completed", value: `${m.checklistCompleted}/${m.checklistApplicable}`, tone: "normal" },
            ].map((card) => (
              <div
                key={card.label}
                className={`rounded-xl border p-4 ${
                  card.tone === "warn"
                    ? "border-[#E2D5B8] bg-[#FCF9F2]"
                    : card.tone === "ok"
                    ? "border-[#D4E2DA] bg-[#F3F7F5]/60"
                    : "border-[#E0DAD0] bg-white"
                }`}
              >
                <p className="text-[12px] text-[#5B6963] leading-snug">{card.label}</p>
                <p className="mt-1.5 font-serif text-[32px] font-semibold text-[#14201C] leading-none tabular-nums">
                  {card.value}
                </p>
              </div>
            ))}
          </div>

          {/* Priority Actions Preview & Legal Note */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
                  Top Priorities Right Now
                </h2>
                <button
                  type="button"
                  onClick={() => setTab("actions")}
                  className="text-[13px] font-medium text-[#163C2E] hover:underline cursor-pointer"
                >
                  View all ({bundle.recommendations.length})
                </button>
              </div>
              {bundle.recommendations.length === 0 ? (
                <p className="text-[14px] text-[#163C2E]">
                  No urgent gaps detected. Continue periodic checks under Review My Information.
                </p>
              ) : (
                <div className="space-y-3">
                  {bundle.recommendations.slice(0, 4).map((rec) => (
                    <div key={rec.id} className="rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] p-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <span className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${priorityStyle(rec.priority)}`}>
                          {rec.priority}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleActionJump(rec)}
                          className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#163C2E] hover:underline cursor-pointer shrink-0"
                        >
                          <span>{rec.actionTarget.label}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="text-[14px] font-semibold text-[#14201C]">{rec.whatNeedsAttention}</p>
                      <p className="text-[13px] text-[#384540]">{rec.whatToDo}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-5">
              <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
                <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                  Important Role Distinctions
                </h2>
                <ul className="space-y-2 text-[13px] text-[#384540] leading-relaxed">
                  <li><strong>Registered Nominee:</strong> Named with the institution to receive custody/proceeds; not automatically the sole legal heir or beneficial owner.</li>
                  <li><strong>Legal Heir:</strong> Entitled to inherit under a valid will or applicable succession laws.</li>
                  <li><strong>Claimant:</strong> Family member or representative submitting a claim request.</li>
                  <li><strong>Appointee:</strong> Adult designated for a minor nominee where required.</li>
                </ul>
              </div>

              <div className="rounded-xl border border-[#E2D5B8] bg-[#FCF9F2] p-5 space-y-2 text-[13px] text-[#4A4335]">
                <p className="font-semibold text-[#14201C]">Quick Check</p>
                <p>
                  {m.conflictsDetected > 0
                    ? `${m.conflictsDetected} asset record(s) have nominee conflicts requiring reconciliation.`
                    : "Zero nominee conflicts detected across your current vault records."}
                </p>
                <button
                  type="button"
                  onClick={() => setTab("nominees")}
                  className="mt-1 inline-flex items-center gap-1.5 text-[#163C2E] font-medium hover:underline cursor-pointer"
                >
                  <span>Open My Nominees</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- MODULE 2: MY NOMINEES ---------------- */}
      {tab === "nominees" && (
        <div className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-[#5B6963] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={nomSearch}
                onChange={(e) => setNomSearch(e.target.value)}
                placeholder="Search bank, insurer, nominee name, or masked ID..."
                className="w-full rounded-lg border border-[#D6CFC2] bg-white pl-9 pr-3.5 py-2 text-[13.5px]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={nomKindFilter}
                onChange={(e) => setNomKindFilter(e.target.value as typeof nomKindFilter)}
                className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
              >
                <option value="all">All asset types</option>
                <option value="bank">Bank Accounts</option>
                <option value="insurance">Insurance Policies</option>
                <option value="investment">Investments &amp; Retirement</option>
                <option value="property">Property &amp; Liabilities</option>
              </select>
              <select
                value={nomStatusFilter}
                onChange={(e) => setNomStatusFilter(e.target.value as typeof nomStatusFilter)}
                className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
              >
                <option value="all">All statuses</option>
                {ALL_STATUS_LABELS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[13px] font-medium cursor-pointer ${
                  showHistory
                    ? "border-[#163C2E] bg-[#163C2E] text-[#FAF8F4]"
                    : "border-[#D6CFC2] bg-white text-[#384540]"
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span>Audit History ({bundle.nomineeHistory.length})</span>
              </button>
            </div>
          </div>

          {showHistory && (
            <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3">
              <h3 className="font-serif text-[22px] font-semibold text-[#14201C]">
                Nominee Audit &amp; Change History
              </h3>
              <p className="text-[12.5px] text-[#5B6963]">
                Every nominee addition, edit, evidence upload, and verification-status change is preserved permanently.
              </p>
              {bundle.nomineeHistory.length === 0 ? (
                <p className="text-[13.5px] text-[#5B6963]">No nominee changes recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#E7E1D5] max-h-[300px] overflow-auto">
                  {bundle.nomineeHistory.map((h) => (
                    <div key={h.id} className="py-2.5 text-[13px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#14201C]">
                          {h.assetLabel} · <span className="text-[#163C2E]">{h.action.replace("_", " ")}</span>
                        </span>
                        <span className="text-[11.5px] font-mono text-[#5B6963]">
                          {formatReadableDate(h.timestamp)}
                        </span>
                      </div>
                      <p className="text-[#384540] mt-0.5">{h.reason}</p>
                      <p className="text-[12px] text-[#5B6963]">
                        By {h.changedByName}
                        {h.previousSnapshot.nomineeName || h.newSnapshot.nomineeName
                          ? ` · Nominee: "${String(h.previousSnapshot.nomineeName || "None")}" → "${String(h.newSnapshot.nomineeName || "None")}"`
                          : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {filteredNominees.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CFC7B8] bg-[#F2EEE6]/40 p-12 text-center space-y-2">
              <Users className="h-7 w-7 text-[#5B6963] mx-auto" strokeWidth={1.6} />
              <p className="font-serif text-[23px] font-semibold text-[#14201C]">No matching assets found</p>
              <p className="text-[13.5px] text-[#5B6963]">
                Add bank accounts, insurance policies, or investments inside My Financial Vault to manage nominees here.
              </p>
              {onNavigateVault && (
                <button
                  type="button"
                  onClick={() => onNavigateVault("banks")}
                  className="mt-2 rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
                >
                  Open Financial Vault
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredNominees.map((row) => {
                const key = `${row.assetKind}:${row.assetId}`;
                const isEditing = editingKey === key;
                return (
                  <article key={key} className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5B6963]">
                            {row.assetKind} · {row.assetType}
                          </span>
                          <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11.5px] font-semibold ${statusStyle(row.statusLabel)}`}>
                            {row.statusLabel === "Verified" && <ShieldCheck className="h-3 w-3" />}
                            {row.statusLabel === "Conflict Detected" && <ShieldAlert className="h-3 w-3" />}
                            {row.statusLabel}
                          </span>
                          {row.expiryState === "expired" && (
                            <span className="rounded-md border border-[#E6C7C7] bg-[#FDF5F5] px-2 py-0.5 text-[11px] font-semibold text-[#7D2929]">
                              Expired ({row.expiryDate})
                            </span>
                          )}
                          {row.expiryState === "expiring" && (
                            <span className="rounded-md border border-[#E2D5B8] bg-[#FCF9F2] px-2 py-0.5 text-[11px] font-semibold text-[#5B523E]">
                              Expiring {row.expiryDate}
                            </span>
                          )}
                        </div>
                        <h3 className="font-serif text-[23px] font-semibold text-[#14201C]">
                          {row.institutionName}
                        </h3>
                        <p className="text-[13px] text-[#5B6963] font-mono">
                          ID: {row.maskedIdentifier}
                          {row.holderName ? ` · Holder: ${row.holderName}` : ""}
                          {row.lifeAssured ? ` · Life Assured: ${row.lifeAssured}` : ""}
                        </p>
                      </div>
                      {bundle.canEdit && !isEditing && (
                        <button
                          type="button"
                          onClick={() => openNomineeEditor(row)}
                          className="rounded-lg border border-[#163C2E] px-3.5 py-1.5 text-[13px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] self-start cursor-pointer"
                        >
                          {row.nomineeName ? "Edit / Verify Nominee" : "Add Nominee"}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#EAE4D9] text-[13px]">
                      <div>
                        <p className="text-[11.5px] text-[#5B6963]">Nominee Full Name</p>
                        <p className="font-medium text-[#14201C]">{row.nomineeName || "Not recorded"}</p>
                      </div>
                      <div>
                        <p className="text-[11.5px] text-[#5B6963]">Relationship &amp; Share</p>
                        <p className="font-medium text-[#14201C]">
                          {row.nomineeRelation || "—"}
                          {row.nomineeSharePercent !== null ? ` · ${row.nomineeSharePercent}%` : ""}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11.5px] text-[#5B6963]">Contact &amp; Verification Date</p>
                        <p className="font-medium text-[#14201C]">
                          {row.nomineeContact || "Not provided"}
                          {row.lastVerificationDate ? ` · Checked ${row.lastVerificationDate}` : ""}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11.5px] text-[#5B6963]">Evidence Documents</p>
                        <p className="font-medium text-[#14201C]">
                          {row.nominationEvidenceDocs.length > 0
                            ? row.nominationEvidenceDocs.map((d) => d.originalName).join(", ")
                            : "No nomination acknowledgement"}
                        </p>
                      </div>
                    </div>

                    {(row.isMinorNominee || row.appointeeName) && (
                      <div className="rounded-lg border border-[#E2D5B8] bg-[#FCF9F2] px-3.5 py-2 text-[12.5px] text-[#4A4335]">
                        <strong>Minor Nominee / Appointee:</strong>{" "}
                        {row.appointeeName
                          ? `${row.appointeeName}${row.appointeeRelation ? ` (${row.appointeeRelation})` : ""}${row.appointeeContact ? ` · ${row.appointeeContact}` : ""}`
                          : "Appointee details not yet recorded."}
                      </div>
                    )}

                    {row.hasConflict && (
                      <div className="flex items-start gap-2 rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-3.5 py-2.5 text-[13px] text-[#7D2929]">
                        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                        <span>{row.conflictDetails}</span>
                      </div>
                    )}

                    {!row.hasConflict && (
                      <p className="text-[12.5px] text-[#5B6963]">{row.statusReason}</p>
                    )}

                    {isEditing && bundle.canEdit && (
                      <form onSubmit={(e) => void handleSaveNominee(row, e)} className="mt-3 pt-4 border-t border-[#E0DAD0] space-y-3 bg-[#FAF8F4] rounded-lg p-4">
                        <p className="text-[13px] font-semibold text-[#163C2E]">
                          Update Nominee &amp; Verification Status
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          <input
                            type="text"
                            placeholder="Nominee full name"
                            value={nomForm.nomineeName}
                            onChange={(e) => setNomForm({ ...nomForm, nomineeName: e.target.value })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          />
                          <input
                            type="text"
                            placeholder="Relationship (e.g., Spouse, Daughter)"
                            value={nomForm.nomineeRelation}
                            onChange={(e) => setNomForm({ ...nomForm, nomineeRelation: e.target.value })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          />
                          <input
                            type="text"
                            placeholder="Contact phone / email"
                            value={nomForm.nomineeContact}
                            onChange={(e) => setNomForm({ ...nomForm, nomineeContact: e.target.value })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          />
                          <input
                            type="number"
                            min={1}
                            max={100}
                            step="0.01"
                            placeholder="Share % (e.g., 100)"
                            value={nomForm.nomineeSharePercent}
                            onChange={(e) => setNomForm({ ...nomForm, nomineeSharePercent: e.target.value })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          />
                          <select
                            value={nomForm.nominationRegStatus}
                            onChange={(e) => setNomForm({ ...nomForm, nominationRegStatus: e.target.value as NomineeStatusLabel })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          >
                            {ALL_STATUS_LABELS.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                          <select
                            value={nomForm.nominationEvidenceDocId}
                            onChange={(e) => setNomForm({ ...nomForm, nominationEvidenceDocId: e.target.value })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          >
                            <option value="">No evidence document selected</option>
                            {bundle.availableDocuments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.docCategory}: {d.originalName}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Appointee name (if minor nominee)"
                            value={nomForm.appointeeName}
                            onChange={(e) => setNomForm({ ...nomForm, appointeeName: e.target.value })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          />
                          <input
                            type="text"
                            placeholder="Appointee relation"
                            value={nomForm.appointeeRelation}
                            onChange={(e) => setNomForm({ ...nomForm, appointeeRelation: e.target.value })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          />
                          <input
                            type="date"
                            aria-label="Last verification date"
                            value={nomForm.lastNomineeVerifiedDate}
                            onChange={(e) => setNomForm({ ...nomForm, lastNomineeVerifiedDate: e.target.value })}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                          />
                        </div>
                        <input
                          type="text"
                          placeholder="Reason for update (recorded in permanent audit history)"
                          value={nomForm.reason}
                          onChange={(e) => setNomForm({ ...nomForm, reason: e.target.value })}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13.5px]"
                        />
                        <p className="text-[12px] text-[#5B6963]">
                          Note: Marking a nominee as Verified requires a linked nomination acknowledgement document. Prior details remain in Audit History.
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={saving}
                            className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer"
                          >
                            {saving ? "Saving..." : "Save Nominee Update"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingKey(null)}
                            className="rounded-lg border border-[#D6CFC2] bg-white px-4 py-2 text-[13px] font-medium text-[#384540] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ---------------- MODULE 3: WHAT SHOULD I DO NEXT? ---------------- */}
      {tab === "actions" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[14px] text-[#384540]">
              Actionable next steps generated directly from your missing fields, unverified nominations, conflicts, and expiry dates.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(["all", "High Priority", "Medium Priority", "Low Priority"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPrioFilter(p)}
                  className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-medium cursor-pointer ${
                    prioFilter === p
                      ? "border-[#163C2E] bg-[#163C2E] text-[#FAF8F4]"
                      : "border-[#D6CFC2] bg-white text-[#384540]"
                  }`}
                >
                  {p === "all" ? `All (${bundle.recommendations.length})` : p}
                </button>
              ))}
            </div>
          </div>

          {filteredRecs.length === 0 ? (
            <div className="rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-8 text-center">
              <CheckCircle2 className="h-7 w-7 text-[#163C2E] mx-auto" />
              <p className="mt-2 font-serif text-[23px] font-semibold text-[#14201C]">No items in this priority level</p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredRecs.map((rec) => (
                <article key={rec.id} className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-md border px-2 py-0.5 text-[11.5px] font-semibold ${priorityStyle(rec.priority)}`}>
                        {rec.priority}
                      </span>
                      <span className="text-[12px] font-medium text-[#5B6963]">{rec.category}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleActionJump(rec)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#163C2E] px-3.5 py-1.5 text-[12.5px] font-medium text-[#FAF8F4] hover:bg-[#112F24] self-start cursor-pointer"
                    >
                      <span>{rec.actionTarget.label}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[13px] pt-2 border-t border-[#EAE4D9]">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6963]">1. What needs attention</p>
                      <p className="mt-0.5 font-medium text-[#14201C]">{rec.whatNeedsAttention}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6963]">2. Why it is important</p>
                      <p className="mt-0.5 text-[#384540]">{rec.whyImportant}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6963]">3. What you should do</p>
                      <p className="mt-0.5 text-[#384540]">{rec.whatToDo}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6963]">4. Documents that may be needed</p>
                      <p className="mt-0.5 text-[#384540]">{rec.documentsNeeded.join("; ")}</p>
                    </div>
                    <div className="md:col-span-2">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6963]">5. Where to contact or verify</p>
                      <p className="mt-0.5 text-[#384540]">{rec.whereToContactOrVerify}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---------------- MODULE 4: PREPARATION CHECKLIST ---------------- */}
      {tab === "checklist" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.1em] text-[#163C2E]">Checklist Progress</p>
              <p className="font-serif text-[28px] font-semibold text-[#14201C] tabular-nums">
                {m.checklistCompleted} of {m.checklistApplicable} applicable items completed ({m.checklistPct}%)
              </p>
            </div>
            <ClipboardCheck className="h-7 w-7 text-[#163C2E]" strokeWidth={1.6} />
          </div>

          {(["A", "B", "C", "D"] as ChecklistSectionId[]).map((sec) => {
            const items = bundle.checklist.filter((c) => c.section === sec);
            return (
              <section key={sec} className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
                <div>
                  <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">{SECTION_META[sec].label}</h2>
                  <p className="text-[13px] text-[#5B6963]">{SECTION_META[sec].subtitle}</p>
                </div>
                <div className="divide-y divide-[#EAE4D9]">
                  {items.map((item) => (
                    <div key={item.itemKey} className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className={`text-[14px] font-medium ${item.status === "Completed" ? "text-[#163C2E]" : item.status === "Not Applicable" ? "text-[#5B6963] line-through" : "text-[#14201C]"}`}>
                          {item.title}
                        </p>
                        <p className="text-[12.5px] text-[#5B6963]">{item.description}</p>
                        {item.updatedAt && (
                          <p className="text-[11px] text-[#5B6963]">
                            Updated by {item.updatedByName} on {formatReadableDate(item.updatedAt)}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(["Completed", "Pending", "Not Applicable"] as ChecklistItemStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            disabled={!bundle.canEdit}
                            onClick={() => void handleChecklistStatus(item.itemKey, st)}
                            className={`rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                              item.status === st
                                ? st === "Completed"
                                  ? "border-[#163C2E] bg-[#163C2E] text-[#FAF8F4]"
                                  : st === "Not Applicable"
                                  ? "border-[#5B6963] bg-[#5B6963] text-white"
                                  : "border-[#9B8352] bg-[#FCF9F2] text-[#5B523E]"
                                : "border-[#D6CFC2] bg-white text-[#384540] hover:bg-[#F2EEE6]"
                            }`}
                          >
                            {st === "Not Applicable" ? "N/A" : st}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* ---------------- MODULE 5: MY FAMILY EMERGENCY GUIDE ---------------- */}
      {tab === "guide" && (
        <div className="space-y-5">
          <div className="rounded-xl border border-[#E2D5B8] bg-[#FCF9F2] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-[13px] text-[#4A4335]">
              <Lock className="h-4 w-4 mt-0.5 text-[#163C2E] shrink-0" />
              <span>
                <strong>Privacy Protection:</strong> Full bank account numbers, PAN, Aadhaar, passwords, OTPs, and PINs are never included. This guide is never shared automatically without your authorization.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#163C2E] bg-white px-3.5 py-2 text-[13px] font-medium text-[#163C2E] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print</span>
              </button>
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{downloadingPdf ? "Generating PDF..." : "Download PDF"}</span>
              </button>
            </div>
          </div>

          {guideLoading || !guide ? (
            <p className="py-12 text-center text-[14px] text-[#5B6963]">Preparing your secure emergency guide preview...</p>
          ) : (
            <div className="rounded-xl border border-[#E0DAD0] bg-white p-8 space-y-6 print:border-0 print:p-0">
              <div className="border-b border-[#E0DAD0] pb-4">
                <p className="text-[11px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">My Family Emergency Guide</p>
                <h2 className="font-serif text-[32px] font-semibold text-[#14201C]">{guide.familyName}</h2>
                <p className="text-[13px] text-[#5B6963]">
                  Generated {formatReadableDate(guide.generatedAt)} · Readiness Score: <strong>{guide.readinessPct}%</strong>
                </p>
              </div>

              <div className="space-y-3">
                <h3 className="font-serif text-[22px] font-semibold text-[#14201C]">Recorded Financial Assets &amp; Nominees</h3>
                {guide.assets.length === 0 ? (
                  <p className="text-[13.5px] text-[#5B6963]">No assets recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px] border-collapse">
                      <thead>
                        <tr className="border-b border-[#D6CFC2] text-[#5B6963]">
                          <th className="py-2 pr-3 font-semibold">Institution / Type</th>
                          <th className="py-2 pr-3 font-semibold">Masked ID</th>
                          <th className="py-2 pr-3 font-semibold">Nominee &amp; Status</th>
                          <th className="py-2 font-semibold">Vault Document Location</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAE4D9]">
                        {guide.assets.map((a) => (
                          <tr key={`${a.assetKind}:${a.assetId}`}>
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold text-[#14201C]">{a.institutionName}</p>
                              <p className="text-[12px] text-[#5B6963]">{a.assetType}</p>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[12px]">{a.maskedIdentifier}</td>
                            <td className="py-2.5 pr-3">
                              <p className="text-[#14201C]">
                                {a.nomineeName} ({a.nomineeRelation})
                                {a.nomineeSharePercent !== null ? ` · ${a.nomineeSharePercent}%` : ""}
                              </p>
                              <p className="text-[11.5px] text-[#5B6963]">{a.statusLabel}</p>
                            </td>
                            <td className="py-2.5 text-[12px] text-[#384540]">{a.documentLocations.join("; ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-[#E0DAD0]">
                <div className="space-y-2 text-[13px]">
                  <h3 className="font-serif text-[21px] font-semibold text-[#14201C]">Authorized Family Contacts</h3>
                  {guide.authorizedFamilyContacts.map((c) => (
                    <p key={c.email} className="text-[#384540]">
                      <strong>{c.fullName}</strong> ({c.relationship} · {c.role}) — {c.email}
                      {c.mobileNumber ? ` · ${c.mobileNumber}` : ""}
                    </p>
                  ))}
                </div>
                <div className="space-y-1.5 text-[13px] text-[#384540]">
                  <h3 className="font-serif text-[21px] font-semibold text-[#14201C]">Account Holder Instructions</h3>
                  <p><strong>First Contact:</strong> {guide.instructions.contactFirstName} ({guide.instructions.contactFirstPhone})</p>
                  <p><strong>Physical Records:</strong> {guide.instructions.originalDocumentsLocation}</p>
                  <p><strong>Will Status:</strong> {guide.instructions.hasWill} {guide.instructions.willLocation !== "—" ? `· ${guide.instructions.willLocation}` : ""}</p>
                  <p><strong>Executor:</strong> {guide.instructions.executorName} ({guide.instructions.executorContact})</p>
                  {guide.instructions.additionalNotes && <p><strong>Notes:</strong> {guide.instructions.additionalNotes}</p>}
                </div>
              </div>

              {guide.recommendedNextSteps.length > 0 && (
                <div className="pt-3 border-t border-[#E0DAD0] space-y-2">
                  <h3 className="font-serif text-[21px] font-semibold text-[#14201C]">Recommended Next Steps</h3>
                  <ul className="list-disc pl-5 space-y-1 text-[13px] text-[#384540]">
                    {guide.recommendedNextSteps.slice(0, 6).map((s, idx) => (
                      <li key={idx}><strong>[{s.priority}]</strong> {s.whatNeedsAttention}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-[12px] text-[#5B6963] pt-3 border-t border-[#EAE4D9]">
                <FileText className="h-3.5 w-3.5 inline mr-1" />
                A registered nominee is not automatically the sole legal heir or beneficial owner. Confirm all institution-specific requirements directly.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ---------------- MODULE 6: REVIEW MY INFORMATION (REMINDERS) ---------------- */}
      {tab === "reminders" && (
        <div className="space-y-5">
          <div className="rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-[14px] font-semibold text-[#163C2E]">Automatic In-App Review Reminders</p>
              <p className="text-[13px] text-[#384540]">{bundle.externalDeliveryNotice}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleTriggerDueChecks()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] shrink-0 cursor-pointer"
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>Check Due Reminders</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {bundle.reminders.map((rem) => (
              <div
                key={rem.category}
                className={`rounded-xl border p-5 space-y-3 ${
                  rem.isDue ? "border-[#E2D5B8] bg-[#FCF9F2]" : "border-[#E0DAD0] bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-[22px] font-semibold text-[#14201C]">{rem.title}</h3>
                    <p className="text-[13px] text-[#5B6963]">{rem.description}</p>
                  </div>
                  {rem.isDue && (
                    <span className="rounded-md border border-[#E2D5B8] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#7A4414] shrink-0">
                      Due Now
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EAE4D9]">
                  <select
                    disabled={!bundle.canEdit}
                    value={rem.enabled ? rem.frequency : "Off"}
                    onChange={(e) => {
                      const val = e.target.value as ReminderFrequency;
                      void handleReminderSave(rem.category, val, val !== "Off", false);
                    }}
                    className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-1.5 text-[13px] disabled:opacity-60"
                  >
                    {FREQUENCIES.map((f) => (
                      <option key={f} value={f}>
                        {f === "Off" ? "Off (Disabled)" : `Every: ${f}`}
                      </option>
                    ))}
                  </select>
                  {rem.enabled && bundle.canEdit && (
                    <button
                      type="button"
                      onClick={() => void handleReminderSave(rem.category, rem.frequency, true, true)}
                      className="rounded-lg border border-[#163C2E] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] cursor-pointer"
                    >
                      Mark Reviewed
                    </button>
                  )}
                </div>
                <p className="text-[12px] text-[#5B6963]">
                  {rem.enabled && rem.nextDueDate
                    ? `Next review due: ${rem.nextDueDate}`
                    : "Reminder disabled."}
                  {rem.lastReviewedAt ? ` · Last reviewed ${formatReadableDate(rem.lastReviewedAt)}` : ""}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  FilePlus2,
  Lock,
  MessageSquare,
  Plus,
  Trash2,
  Upload,
  UserCheck,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  apiAddClaimComment,
  apiAddTrackedClaimTimeline,
  apiChangeTrackedClaimStatus,
  apiCreateClaimDocRequest,
  apiCreateClaimTask,
  apiCreateTrackedClaim,
  apiDeleteTrackedClaim,
  apiDownloadCaseReportPdf,
  apiListCaseAssignees,
  apiUpdateClaimDocRequest,
  apiUpdateClaimTask,
  apiUpdateTrackedClaim,
  apiUploadDiscoveryDoc,
} from "../lib/discoveryApi";
import { formatReadableDate } from "../lib/storage";
import type {
  AssigneeMember,
  ClaimTrackStatus,
  DiscoveryCaseRecord,
  DiscoveryDocumentRecord,
  TrackedClaimRecord,
} from "../types/discovery";

interface ClaimTrackerPanelProps {
  activeCase: DiscoveryCaseRecord;
  onCaseUpdated: (c: DiscoveryCaseRecord) => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onPreviewDoc: (doc: DiscoveryDocumentRecord) => void;
}

const ALL_STATUSES: ClaimTrackStatus[] = [
  "Not Started",
  "Documents Pending",
  "Ready for Submission",
  "Submitted",
  "Under Review",
  "Additional Documents Requested",
  "Approved",
  "Settled",
  "Rejected",
  "Closed",
];

const PROTECTED_STATUSES = new Set<ClaimTrackStatus>([
  "Submitted",
  "Under Review",
  "Additional Documents Requested",
  "Approved",
  "Settled",
  "Rejected",
  "Closed",
]);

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

const STATUS_STYLE: Record<ClaimTrackStatus, string> = {
  "Not Started": "bg-[#F2EEE6] text-[#384540] border-[#D6CFC2]",
  "Documents Pending": "bg-[#FCF9F2] text-[#6A5328] border-[#DFCFA5]",
  "Ready for Submission": "bg-[#EEF4F1] text-[#163C2E] border-[#C5D8CE]",
  Submitted: "bg-[#EEF4F1] text-[#163C2E] border-[#9EC0AE]",
  "Under Review": "bg-[#F2F6FA] text-[#1F4A6D] border-[#C2D4E4]",
  "Additional Documents Requested": "bg-[#FDF5F5] text-[#7D2929] border-[#E6C7C7]",
  Approved: "bg-[#E9F5EE] text-[#164A2E] border-[#9ECBB0]",
  Settled: "bg-[#163C2E] text-[#FAF8F4] border-[#163C2E]",
  Rejected: "bg-[#FDF5F5] text-[#7D2929] border-[#D9A7A7]",
  Closed: "bg-[#EBE7DF] text-[#454D49] border-[#CFC7B8]",
};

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

function isPastDate(dateStr: string): boolean {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  return dateStr < new Date().toISOString().slice(0, 10);
}

export function ClaimTrackerPanel({
  activeCase,
  onCaseUpdated,
  onError,
  onNotice,
  onPreviewDoc,
}: ClaimTrackerPanelProps) {
  const claims = activeCase.trackedClaims || [];
  const analytics = activeCase.trackerAnalytics;

  const [assignees, setAssignees] = useState<AssigneeMember[]>([]);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(
    claims[0]?.id ?? null
  );
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Create claim form state
  const [newAssetId, setNewAssetId] = useState("");
  const [newInstitution, setNewInstitution] = useState("");
  const [newCategory, setNewCategory] = useState("Bank accounts");
  const [newRef, setNewRef] = useState("");
  const [newClaimant, setNewClaimant] = useState(activeCase.claimant.fullName || "");
  const [newNominee, setNewNominee] = useState("");
  const [newSubDate, setNewSubDate] = useState("");
  const [newAckRef, setNewAckRef] = useState("");
  const [newStatus, setNewStatus] = useState<ClaimTrackStatus>("Not Started");
  const [newCoordinatorId, setNewCoordinatorId] = useState("");
  const [newNotes, setNewNotes] = useState("");

  // Selected claim interactive state
  const [nextStatus, setNextStatus] = useState<ClaimTrackStatus>("Not Started");
  const [statusExplanation, setStatusExplanation] = useState("");
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaForm, setMetaForm] = useState({
    claimantName: "",
    nomineeInfo: "",
    submissionDate: "",
    acknowledgementRef: "",
    coordinatorUserId: "",
    notes: "",
    outcomeNotes: "",
    supportingDocIds: [] as string[],
  });

  // Additional doc request form
  const [showDocReqForm, setShowDocReqForm] = useState(false);
  const [docReqForm, setDocReqForm] = useState({
    requestedDocName: "",
    description: "",
    dueDate: "",
    assignedToUserId: "",
  });

  // Task form
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [taskForm, setTaskForm] = useState({
    title: "",
    notes: "",
    dueDate: "",
    assignedToUserId: "",
  });

  // Custom timeline event form
  const [timelineTitle, setTimelineTitle] = useState("");
  const [timelineDetails, setTimelineDetails] = useState("");

  // Comment input
  const [commentText, setCommentText] = useState("");

  // Inline guarded delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiListCaseAssignees(activeCase.id)
      .then((res) => {
        if (active) setAssignees(res.assignees || []);
      })
      .catch(() => {
        if (active) setAssignees([]);
      });
    return () => {
      active = false;
    };
  }, [activeCase.id]);

  useEffect(() => {
    if (claims.length === 0) {
      setSelectedClaimId(null);
      return;
    }
    if (!selectedClaimId || !claims.some((c) => c.id === selectedClaimId)) {
      setSelectedClaimId(claims[0].id);
    }
  }, [claims, selectedClaimId]);

  const selectedClaim: TrackedClaimRecord | null = useMemo(
    () => claims.find((c) => c.id === selectedClaimId) ?? null,
    [claims, selectedClaimId]
  );

  useEffect(() => {
    if (!selectedClaim) return;
    setNextStatus(selectedClaim.status);
    setStatusExplanation("");
    setEditingMeta(false);
    setConfirmDeleteId(null);
    setMetaForm({
      claimantName: selectedClaim.claimantName,
      nomineeInfo: selectedClaim.nomineeInfo,
      submissionDate: selectedClaim.submissionDate,
      acknowledgementRef: selectedClaim.acknowledgementRef,
      coordinatorUserId: selectedClaim.coordinatorUserId || "",
      notes: selectedClaim.notes,
      outcomeNotes: selectedClaim.outcomeNotes,
      supportingDocIds: [...selectedClaim.supportingDocIds],
    });
  }, [selectedClaim?.id, selectedClaim?.status, selectedClaim?.updatedAt]);

  const handleSelectPossibleAsset = (assetId: string) => {
    setNewAssetId(assetId);
    const asset = activeCase.possibleAssets.find((p) => p.id === assetId);
    if (asset) {
      setNewInstitution(asset.institutionName);
      setNewCategory(asset.assetCategory);
      setNewNominee(asset.nomineeName || "");
      setNewRef("");
    }
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    onError("");
    try {
      const blob = await apiDownloadCaseReportPdf(activeCase.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeCase.caseReferenceId}_claim_report.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotice("Claim status PDF report downloaded (sensitive identifiers are masked).");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not download PDF report.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleCreateClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError("");
    try {
      const res = await apiCreateTrackedClaim(activeCase.id, {
        possibleAssetId: newAssetId || undefined,
        institutionName: newInstitution,
        assetCategory: newCategory,
        reference: newRef || undefined,
        claimantName: newClaimant,
        nomineeInfo: newNominee,
        submissionDate: newSubDate,
        acknowledgementRef: newAckRef,
        status: newStatus,
        coordinatorUserId: newCoordinatorId || undefined,
        notes: newNotes,
      });
      onCaseUpdated(res.discoveryCase);
      setSelectedClaimId(res.claimId);
      setShowCreateForm(false);
      setNewAssetId("");
      setNewInstitution("");
      setNewRef("");
      setNewNominee("");
      setNewSubDate("");
      setNewAckRef("");
      setNewStatus("Not Started");
      setNewNotes("");
      onNotice("New claim record created and added to the tracker.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not create claim record.");
    } finally {
      setBusy(false);
    }
  };

  const handleStatusUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClaim) return;
    setBusy(true);
    onError("");
    try {
      const res = await apiChangeTrackedClaimStatus(activeCase.id, selectedClaim.id, {
        status: nextStatus,
        explanation: statusExplanation,
      });
      onCaseUpdated(res.discoveryCase);
      setStatusExplanation("");
      onNotice(`Claim status updated to "${nextStatus}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update claim status.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClaim) return;
    setBusy(true);
    onError("");
    try {
      const res = await apiUpdateTrackedClaim(activeCase.id, selectedClaim.id, {
        ...metaForm,
        coordinatorUserId: metaForm.coordinatorUserId || null,
      });
      onCaseUpdated(res.discoveryCase);
      setEditingMeta(false);
      onNotice("Claim details updated.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update claim details.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDocRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClaim) return;
    setBusy(true);
    onError("");
    try {
      const res = await apiCreateClaimDocRequest(activeCase.id, selectedClaim.id, {
        ...docReqForm,
        assignedToUserId: docReqForm.assignedToUserId || undefined,
      });
      onCaseUpdated(res.discoveryCase);
      setDocReqForm({ requestedDocName: "", description: "", dueDate: "", assignedToUserId: "" });
      setShowDocReqForm(false);
      onNotice("Additional document request recorded.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not add document request.");
    } finally {
      setBusy(false);
    }
  };

  const handleUploadForDocRequest = async (reqId: string, docName: string, file: File) => {
    if (!selectedClaim) return;
    setBusy(true);
    onError("");
    try {
      const base64 = await readFileAsBase64(file);
      const mimeType =
        file.type ||
        (file.name.toLowerCase().endsWith(".pdf")
          ? "application/pdf"
          : file.name.toLowerCase().endsWith(".png")
            ? "image/png"
            : file.name.toLowerCase().endsWith(".webp")
              ? "image/webp"
              : file.name.toLowerCase().endsWith(".txt")
                ? "text/plain"
                : "image/jpeg");
      const up = await apiUploadDiscoveryDoc(activeCase.id, {
        fileName: file.name,
        mimeType,
        fileBase64: base64,
        category: "Other supporting documents",
        notes: `Uploaded for ${selectedClaim.claimCode}: ${docName}`,
      });
      if (!up.uploadedDocumentId) {
        onCaseUpdated(up.discoveryCase);
        onError("Upload finished, but the document link could not be attached automatically.");
        return;
      }
      const linked = await apiUpdateClaimDocRequest(activeCase.id, selectedClaim.id, reqId, {
        uploadedDocumentId: up.uploadedDocumentId,
        status: "Uploaded",
      });
      onCaseUpdated(linked.discoveryCase);
      onNotice(`"${file.name}" uploaded and linked to the document request.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not upload requested document.");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateDocReq = async (
    reqId: string,
    body: Record<string, unknown>,
    successMsg: string
  ) => {
    if (!selectedClaim) return;
    setBusy(true);
    onError("");
    try {
      const res = await apiUpdateClaimDocRequest(activeCase.id, selectedClaim.id, reqId, body);
      onCaseUpdated(res.discoveryCase);
      onNotice(successMsg);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update document request.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClaim) return;
    setBusy(true);
    onError("");
    try {
      const res = await apiCreateClaimTask(activeCase.id, selectedClaim.id, {
        ...taskForm,
        assignedToUserId: taskForm.assignedToUserId || undefined,
      });
      onCaseUpdated(res.discoveryCase);
      setTaskForm({ title: "", notes: "", dueDate: "", assignedToUserId: "" });
      setShowTaskForm(false);
      onNotice("Collaboration task assigned.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not create task.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTask = async (taskId: string, completed: boolean) => {
    if (!selectedClaim) return;
    setBusy(true);
    onError("");
    try {
      const res = await apiUpdateClaimTask(activeCase.id, selectedClaim.id, taskId, { completed });
      onCaseUpdated(res.discoveryCase);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update task.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddTimeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClaim || !timelineTitle.trim()) return;
    setBusy(true);
    onError("");
    try {
      const res = await apiAddTrackedClaimTimeline(activeCase.id, selectedClaim.id, {
        title: timelineTitle.trim(),
        details: timelineDetails.trim(),
      });
      onCaseUpdated(res.discoveryCase);
      setTimelineTitle("");
      setTimelineDetails("");
      onNotice("Timeline event recorded.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not add timeline event.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClaim || !commentText.trim()) return;
    setBusy(true);
    onError("");
    try {
      const res = await apiAddClaimComment(activeCase.id, selectedClaim.id, commentText.trim());
      onCaseUpdated(res.discoveryCase);
      setCommentText("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not post comment.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteClaim = async (claimId: string) => {
    setBusy(true);
    onError("");
    try {
      const res = await apiDeleteTrackedClaim(activeCase.id, claimId, true);
      onCaseUpdated(res.discoveryCase);
      setConfirmDeleteId(null);
      onNotice("Draft claim record deleted.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not delete claim record.");
    } finally {
      setBusy(false);
    }
  };

  const maxStatusCount = Math.max(
    1,
    ...(analytics?.statusDistribution || []).map((s) => s.count)
  );

  return (
    <div className="space-y-6">
      {/* Honest Manual-Updates Disclaimer */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#DFCFA5] bg-[#FCF9F2] px-4 py-3 text-[13px] text-[#6A5328]">
        <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
        <span>
          <strong>Manual Tracking Notice:</strong> Claim statuses and acknowledgements are entered
          manually by authorized family members. Family Claim Helper does not receive live updates
          from banks, insurers, or government portals, and never auto-approves or auto-settles claims.
        </span>
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E0DAD0] pb-5">
        <div>
          <h2 className="font-serif text-[30px] font-semibold text-[#14201C]">
            Claim Tracker &amp; Collaboration
          </h2>
          <p className="mt-1 text-[14px] text-[#5B6963]">
            Track separate claims per financial asset, coordinate family tasks, log additional
            document requests, and export masked PDF status reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={() => void handleDownloadPdf()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#163C2E] bg-white px-4 py-2 text-[13px] font-medium text-[#163C2E] hover:bg-[#EEF4F1] disabled:opacity-60 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>{downloadingPdf ? "Generating PDF..." : "Download PDF Report"}</span>
          </button>
          {activeCase.canEdit && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>New Claim Record</span>
            </button>
          )}
        </div>
      </div>

      {/* Analytics KPI Strip */}
      {analytics && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: "Total Claims", value: analytics.totalClaims, tone: "text-[#14201C]" },
              { label: "Not Started", value: analytics.notStarted, tone: "text-[#384540]" },
              { label: "Docs Pending", value: analytics.documentsPending, tone: "text-[#6A5328]" },
              { label: "Submitted", value: analytics.submitted, tone: "text-[#163C2E]" },
              { label: "Under Review", value: analytics.underReview, tone: "text-[#1F4A6D]" },
              {
                label: "Add. Docs Req.",
                value: analytics.additionalDocumentsRequested,
                tone: analytics.additionalDocumentsRequested > 0 ? "text-[#7D2929]" : "text-[#384540]",
              },
              { label: "Approved", value: analytics.approved, tone: "text-[#164A2E]" },
              { label: "Settled", value: analytics.settled, tone: "text-[#163C2E]" },
              {
                label: "Rejected",
                value: analytics.rejected,
                tone: analytics.rejected > 0 ? "text-[#7D2929]" : "text-[#384540]",
              },
              {
                label: "Overdue Tasks",
                value: analytics.overdueTasks,
                tone: analytics.overdueTasks > 0 ? "text-[#7D2929]" : "text-[#163C2E]",
                highlight: analytics.overdueTasks > 0,
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className={`rounded-xl border p-3.5 ${
                  kpi.highlight
                    ? "border-[#E6C7C7] bg-[#FDF5F5]"
                    : "border-[#E0DAD0] bg-white"
                }`}
              >
                <p className="text-[11.5px] font-medium text-[#5B6963]">{kpi.label}</p>
                <p className={`mt-1 font-serif text-[28px] font-semibold leading-none ${kpi.tone}`}>
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          {/* Outstanding Document Requests Alert */}
          {analytics.outstandingDocRequests.length > 0 && (
            <div className="rounded-xl border border-[#E6C7C7] bg-[#FDF5F5] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13.5px] font-semibold text-[#7D2929]">
                  Outstanding Additional Document Requests ({analytics.outstandingDocRequests.length})
                </p>
                <span className="font-mono text-[11.5px] text-[#7D2929]">
                  Pending family actions: {analytics.pendingFamilyActions}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {analytics.outstandingDocRequests.map((item) => (
                  <button
                    key={item.requestId}
                    type="button"
                    onClick={() => setSelectedClaimId(item.claimId)}
                    className="text-left rounded-lg border border-[#E6C7C7] bg-white px-3.5 py-2.5 hover:border-[#7D2929] cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[#14201C] truncate">
                        {item.requestedDocName}
                      </span>
                      {item.isOverdue && (
                        <span className="font-mono text-[10.5px] font-semibold uppercase text-[#7D2929] shrink-0">
                          Overdue
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#5B6963]">
                      {item.claimCode} · {item.institutionName} · Due:{" "}
                      {item.dueDate || "No date"} · {item.assignedToName}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Status distribution + Breakdown */}
          {analytics.totalClaims > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 rounded-xl border border-[#E0DAD0] bg-white p-4 space-y-2">
                <h3 className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6963]">
                  Status Distribution
                </h3>
                <div className="space-y-1.5">
                  {analytics.statusDistribution
                    .filter((s) => s.count > 0)
                    .map((s) => (
                      <div key={s.status} className="grid grid-cols-[124px_1fr_24px] sm:grid-cols-[175px_1fr_28px] items-center gap-2 sm:gap-2.5 text-[12px] sm:text-[12.5px]">
                        <span className="truncate text-[#2B3732]">{s.status}</span>
                        <div className="h-2 rounded-full bg-[#F2EEE6] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              s.status === "Rejected" || s.status === "Additional Documents Requested"
                                ? "bg-[#9B3B3B]"
                                : s.status === "Settled" || s.status === "Approved"
                                  ? "bg-[#163C2E]"
                                  : "bg-[#4B7564]"
                            }`}
                            style={{ width: `${Math.max(10, Math.round((s.count / maxStatusCount) * 100))}%` }}
                          />
                        </div>
                        <span className="text-right font-mono text-[#14201C]">{s.count}</span>
                      </div>
                    ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#E0DAD0] bg-white p-4 space-y-3">
                <div>
                  <h3 className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6963]">
                    By Institution
                  </h3>
                  <ul className="mt-1.5 space-y-1 text-[12.5px] text-[#2B3732]">
                    {analytics.byInstitution.map((i) => (
                      <li key={i.institution} className="flex justify-between gap-2">
                        <span className="truncate">{i.institution}</span>
                        <span className="font-mono text-[#14201C]">{i.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {analytics.upcomingDeadlines.length > 0 && (
                  <div className="border-t border-[#E7E1D5] pt-2.5">
                    <h3 className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6963] inline-flex items-center gap-1">
                      <CalendarClock className="h-3.5 w-3.5" /> Upcoming Deadlines
                    </h3>
                    <ul className="mt-1.5 space-y-1 text-[12px]">
                      {analytics.upcomingDeadlines.slice(0, 4).map((d, idx) => (
                        <li
                          key={`${d.claimId}-${idx}`}
                          className={`flex justify-between gap-2 ${
                            d.isOverdue ? "text-[#7D2929] font-medium" : "text-[#2B3732]"
                          }`}
                        >
                          <span className="truncate">{d.label}</span>
                          <span className="font-mono shrink-0">{d.dueDate}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create New Claim Form */}
      {showCreateForm && activeCase.canEdit && (
        <form
          onSubmit={handleCreateClaim}
          className="rounded-xl border border-[#C5D8CE] bg-white p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-serif text-[23px] font-semibold text-[#14201C]">
              Create Claim Record
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-[13px] text-[#5B6963] hover:text-[#14201C] cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">
                Link to a discovered / possible asset (optional)
              </label>
              <select
                value={newAssetId}
                onChange={(e) => handleSelectPossibleAsset(e.target.value)}
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              >
                <option value="">-- Enter manually or select an asset --</option>
                {activeCase.possibleAssets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.institutionName} · {p.assetCategory} ({p.maskedReference}) [{p.status}]
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">Institution *</label>
              <input
                required
                value={newInstitution}
                onChange={(e) => setNewInstitution(e.target.value)}
                placeholder="e.g., State Bank of India"
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">Asset Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              >
                {ASSET_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">
                Account / Policy Ref (auto-masked)
              </label>
              <input
                value={newRef}
                onChange={(e) => setNewRef(e.target.value)}
                placeholder="Optional reference number"
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">Claimant Name</label>
              <input
                value={newClaimant}
                onChange={(e) => setNewClaimant(e.target.value)}
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">Nominee Info (if known)</label>
              <input
                value={newNominee}
                onChange={(e) => setNewNominee(e.target.value)}
                placeholder="Nominee name / relationship"
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">Assigned Coordinator</label>
              <select
                value={newCoordinatorId}
                onChange={(e) => setNewCoordinatorId(e.target.value)}
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              >
                <option value="">Assign to me</option>
                {assignees.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.fullName} ({m.role})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">Initial Status</label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as ClaimTrackStatus)}
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              >
                {ALL_STATUSES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">Submission Date</label>
              <input
                type="date"
                value={newSubDate}
                onChange={(e) => setNewSubDate(e.target.value)}
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">
                Acknowledgement / Ref #
              </label>
              <input
                value={newAckRef}
                onChange={(e) => setNewAckRef(e.target.value)}
                placeholder="Institution ack number"
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-[12px] font-medium text-[#5B6963] mb-1">Notes</label>
              <textarea
                rows={2}
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Branch contact, filing notes, or next steps (avoid writing full OTPs, passwords, or PANs)"
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13.5px]"
              />
            </div>
          </div>

          <div className="flex gap-2.5">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#163C2E] px-5 py-2 text-[13.5px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer"
            >
              {busy ? "Saving..." : "Save Claim Record"}
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13.5px] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Main Split Workspace */}
      {claims.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CFC7B8] bg-[#F2EEE6]/40 p-10 text-center space-y-2">
          <p className="font-serif text-[23px] font-semibold text-[#14201C]">
            No claim records tracked yet
          </p>
          <p className="text-[13.5px] text-[#5B6963]">
            Create a separate claim record for each bank account, insurance policy, or investment
            you are claiming under this case.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-5 items-start">
          {/* Left: Claims List */}
          <div className="space-y-2.5">
            {claims.map((cl) => {
              const hasOverdue =
                cl.docRequests.some((r) => r.status === "Pending" && isPastDate(r.dueDate)) ||
                cl.tasks.some((t) => !t.completed && isPastDate(t.dueDate));
              const isActive = cl.id === selectedClaim?.id;
              return (
                <button
                  key={cl.id}
                  type="button"
                  onClick={() => setSelectedClaimId(cl.id)}
                  className={`w-full text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                    isActive
                      ? "border-[#163C2E] bg-white shadow-sm"
                      : "border-[#E0DAD0] bg-white/80 hover:border-[#B9C9C0]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-[11.5px] text-[#5B6963]">{cl.claimCode}</span>
                    {hasOverdue && (
                      <span className="font-mono text-[10px] font-semibold uppercase text-[#7D2929]">
                        Overdue
                      </span>
                    )}
                  </div>
                  <p className="mt-1 font-serif text-[19px] font-semibold text-[#14201C] leading-snug">
                    {cl.institutionName}
                  </p>
                  <p className="text-[12px] text-[#5B6963]">{cl.assetCategory}</p>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span
                      className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[cl.status]}`}
                    >
                      {cl.status}
                    </span>
                    <span className="text-[11px] text-[#5B6963]">
                      {cl.docRequests.filter((r) => r.status === "Pending").length} req ·{" "}
                      {cl.tasks.filter((t) => !t.completed).length} tasks
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Selected Claim Details */}
          {selectedClaim && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#E7E1D5] pb-4">
                  <div>
                    <p className="font-mono text-[12px] text-[#5B6963]">
                      {selectedClaim.claimCode} · Case {activeCase.caseReferenceId}
                    </p>
                    <h3 className="font-serif text-[27px] font-semibold text-[#14201C]">
                      {selectedClaim.institutionName}
                    </h3>
                    <p className="text-[13px] text-[#5B6963]">
                      {selectedClaim.assetCategory} · Ref: {selectedClaim.maskedReference}
                    </p>
                  </div>
                  <div className="flex flex-col items-start sm:items-end gap-2">
                    <span
                      className={`rounded-md border px-2.5 py-1 text-[12px] font-semibold ${STATUS_STYLE[selectedClaim.status]}`}
                    >
                      {selectedClaim.status}
                    </span>
                    {!activeCase.canEdit && (
                      <span className="inline-flex items-center gap-1 text-[11.5px] text-[#5B6963]">
                        <Lock className="h-3.5 w-3.5" /> Read-only viewer access
                      </span>
                    )}
                  </div>
                </div>

                {/* Metadata Grid */}
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2.5 text-[13px]">
                  <div>
                    <dt className="text-[#5B6963] text-[11.5px] uppercase tracking-[0.06em]">Claimant</dt>
                    <dd className="text-[#14201C] font-medium">{selectedClaim.claimantName || "Not set"}</dd>
                  </div>
                  <div>
                    <dt className="text-[#5B6963] text-[11.5px] uppercase tracking-[0.06em]">Nominee Info</dt>
                    <dd className="text-[#14201C]">{selectedClaim.nomineeInfo || "Not provided"}</dd>
                  </div>
                  <div>
                    <dt className="text-[#5B6963] text-[11.5px] uppercase tracking-[0.06em]">Coordinator</dt>
                    <dd className="text-[#14201C] inline-flex items-center gap-1">
                      <UserCheck className="h-3.5 w-3.5 text-[#163C2E]" />
                      {selectedClaim.coordinatorName || "Unassigned"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5B6963] text-[11.5px] uppercase tracking-[0.06em]">Submission Date</dt>
                    <dd className="text-[#14201C] font-mono text-[12.5px]">
                      {selectedClaim.submissionDate || "Not submitted yet"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[#5B6963] text-[11.5px] uppercase tracking-[0.06em]">
                      Acknowledgement / Reference #
                    </dt>
                    <dd className="text-[#14201C] font-mono text-[12.5px]">
                      {selectedClaim.acknowledgementRef || "Not recorded"}
                    </dd>
                  </div>
                </dl>

                {selectedClaim.notes && (
                  <p className="text-[13px] text-[#384540] bg-[#FAF8F4] border border-[#E7E1D5] rounded-lg px-3.5 py-2.5">
                    {selectedClaim.notes}
                  </p>
                )}
                {selectedClaim.outcomeNotes && (
                  <div className="rounded-lg border border-[#C5D8CE] bg-[#EEF4F1] px-3.5 py-2.5 text-[13px] text-[#163C2E]">
                    <strong>Outcome / Status Explanation:</strong> {selectedClaim.outcomeNotes}
                  </div>
                )}

                {/* Linked Supporting Documents */}
                <div className="space-y-1.5">
                  <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#5B6963]">
                    Supporting Documents ({selectedClaim.supportingDocIds.length})
                  </p>
                  {selectedClaim.supportingDocIds.length === 0 ? (
                    <p className="text-[12.5px] text-[#5B6963]">
                      No documents linked yet. Edit details or upload via a document request below.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedClaim.supportingDocIds.map((docId) => {
                        const d = activeCase.documents.find((x) => x.id === docId);
                        if (!d) return null;
                        return (
                          <button
                            key={docId}
                            type="button"
                            onClick={() => onPreviewDoc(d)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-1 text-[12px] text-[#163C2E] hover:bg-[#EEF4F1] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span className="max-w-[200px] truncate">{d.originalName}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Manual Status Update Form */}
                {activeCase.canEdit && (
                  <form
                    onSubmit={handleStatusUpdate}
                    className="rounded-lg border border-[#E0DAD0] bg-[#FAF8F4] p-3.5 space-y-2.5"
                  >
                    <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#163C2E]">
                      Manual Status Update
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr_auto] gap-2.5">
                      <select
                        aria-label="Claim status"
                        value={nextStatus}
                        onChange={(e) => setNextStatus(e.target.value as ClaimTrackStatus)}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      >
                        {ALL_STATUSES.map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                      <input
                        value={statusExplanation}
                        onChange={(e) => setStatusExplanation(e.target.value)}
                        placeholder="Optional explanation, rejection reason, or settlement note"
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] disabled:opacity-60 cursor-pointer"
                      >
                        Update Status
                      </button>
                    </div>
                  </form>
                )}

                {/* Actions Row: Edit Metadata & Guarded Delete */}
                {activeCase.canEdit && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E7E1D5]">
                    <button
                      type="button"
                      onClick={() => setEditingMeta((v) => !v)}
                      className="rounded-lg border border-[#D6CFC2] px-3.5 py-1.5 text-[12.5px] font-medium text-[#14201C] cursor-pointer"
                    >
                      {editingMeta ? "Close Editor" : "Edit Details / Coordinator / Docs"}
                    </button>

                    {PROTECTED_STATUSES.has(selectedClaim.status) ? (
                      <span className="inline-flex items-center gap-1 text-[11.5px] text-[#5B6963]">
                        <Lock className="h-3.5 w-3.5" /> Protected status — deletion locked to preserve history
                      </span>
                    ) : confirmDeleteId === selectedClaim.id ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] text-[#7D2929]">Delete this draft claim?</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteClaim(selectedClaim.id)}
                          className="rounded-md bg-[#7D2929] px-3 py-1 text-[12px] font-medium text-white cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md border border-[#D6CFC2] px-2.5 py-1 text-[12px] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedClaim.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E6C7C7] px-3 py-1.5 text-[12.5px] text-[#7D2929] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete Draft
                      </button>
                    )}
                  </div>
                )}

                {/* Edit Claim Metadata Form */}
                {editingMeta && activeCase.canEdit && (
                  <form
                    onSubmit={handleSaveMeta}
                    className="rounded-lg border border-[#C5D8CE] bg-[#F7FAF8] p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11.5px] text-[#5B6963] mb-1">Claimant Name</label>
                        <input
                          value={metaForm.claimantName}
                          onChange={(e) => setMetaForm((f) => ({ ...f, claimantName: e.target.value }))}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11.5px] text-[#5B6963] mb-1">Coordinator</label>
                        <select
                          value={metaForm.coordinatorUserId}
                          onChange={(e) => setMetaForm((f) => ({ ...f, coordinatorUserId: e.target.value }))}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                        >
                          <option value="">Unassigned</option>
                          {assignees.map((m) => (
                            <option key={m.userId} value={m.userId}>{m.fullName} ({m.role})</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11.5px] text-[#5B6963] mb-1">Submission Date</label>
                        <input
                          type="date"
                          value={metaForm.submissionDate}
                          onChange={(e) => setMetaForm((f) => ({ ...f, submissionDate: e.target.value }))}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11.5px] text-[#5B6963] mb-1">Acknowledgement / Ref #</label>
                        <input
                          value={metaForm.acknowledgementRef}
                          onChange={(e) => setMetaForm((f) => ({ ...f, acknowledgementRef: e.target.value }))}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11.5px] text-[#5B6963] mb-1">Nominee Info</label>
                        <input
                          value={metaForm.nomineeInfo}
                          onChange={(e) => setMetaForm((f) => ({ ...f, nomineeInfo: e.target.value }))}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11.5px] text-[#5B6963] mb-1">Notes</label>
                        <textarea
                          rows={2}
                          value={metaForm.notes}
                          onChange={(e) => setMetaForm((f) => ({ ...f, notes: e.target.value }))}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11.5px] text-[#5B6963] mb-1">Outcome / Final Notes</label>
                        <textarea
                          rows={2}
                          value={metaForm.outcomeNotes}
                          onChange={(e) => setMetaForm((f) => ({ ...f, outcomeNotes: e.target.value }))}
                          className="w-full rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                        />
                      </div>
                    </div>
                    {activeCase.documents.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11.5px] font-medium text-[#5B6963]">Link Supporting Case Documents</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {activeCase.documents.map((doc) => {
                            const checked = metaForm.supportingDocIds.includes(doc.id);
                            return (
                              <label key={doc.id} className="flex items-center gap-2 text-[12.5px] text-[#2B3732] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setMetaForm((f) => ({
                                      ...f,
                                      supportingDocIds: checked
                                        ? f.supportingDocIds.filter((id) => id !== doc.id)
                                        : [...f.supportingDocIds, doc.id],
                                    }))
                                  }
                                />
                                <span className="truncate">{doc.originalName}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
                    >
                      Save Details
                    </button>
                  </form>
                )}
              </div>

              {/* Additional Document Requests */}
              <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-serif text-[22px] font-semibold text-[#14201C]">
                    Additional Document Requests ({selectedClaim.docRequests.length})
                  </h4>
                  {activeCase.canEdit && (
                    <button
                      type="button"
                      onClick={() => setShowDocReqForm((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#163C2E] px-3 py-1.5 text-[12.5px] font-medium text-[#163C2E] cursor-pointer"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" /> Log Request
                    </button>
                  )}
                </div>

                {showDocReqForm && activeCase.canEdit && (
                  <form onSubmit={handleCreateDocRequest} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] p-3.5 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        required
                        placeholder="Requested document name (e.g., Legal Heir Certificate)"
                        value={docReqForm.requestedDocName}
                        onChange={(e) => setDocReqForm((f) => ({ ...f, requestedDocName: e.target.value }))}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      />
                      <input
                        type="date"
                        aria-label="Due date"
                        value={docReqForm.dueDate}
                        onChange={(e) => setDocReqForm((f) => ({ ...f, dueDate: e.target.value }))}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      />
                      <select
                        value={docReqForm.assignedToUserId}
                        onChange={(e) => setDocReqForm((f) => ({ ...f, assignedToUserId: e.target.value }))}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      >
                        <option value="">Unassigned</option>
                        {assignees.map((m) => (
                          <option key={m.userId} value={m.userId}>{m.fullName}</option>
                        ))}
                      </select>
                      <input
                        placeholder="Institution's description / instructions"
                        value={docReqForm.description}
                        onChange={(e) => setDocReqForm((f) => ({ ...f, description: e.target.value }))}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-[#163C2E] px-4 py-1.5 text-[12.5px] font-medium text-[#FAF8F4] cursor-pointer"
                    >
                      Save Document Request
                    </button>
                  </form>
                )}

                {selectedClaim.docRequests.length === 0 ? (
                  <p className="text-[13px] text-[#5B6963]">No additional document requests logged.</p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedClaim.docRequests.map((reqItem) => {
                      const overdue = reqItem.status === "Pending" && isPastDate(reqItem.dueDate);
                      return (
                        <div
                          key={reqItem.id}
                          className={`rounded-lg border p-3.5 space-y-2 ${
                            overdue ? "border-[#E6C7C7] bg-[#FDF5F5]" : "border-[#E7E1D5] bg-[#FAF8F4]"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-[13.5px] font-semibold text-[#14201C]">
                                {reqItem.requestedDocName}
                                {overdue && (
                                  <span className="ml-2 font-mono text-[10.5px] uppercase text-[#7D2929]">
                                    Overdue
                                  </span>
                                )}
                              </p>
                              <p className="text-[12px] text-[#5B6963]">
                                Due: {reqItem.dueDate || "No date"} · Assigned:{" "}
                                {reqItem.assignedToName || "Unassigned"}
                              </p>
                            </div>
                            <span className="font-mono text-[11.5px] font-semibold text-[#163C2E]">
                              {reqItem.status}
                            </span>
                          </div>
                          {reqItem.description && (
                            <p className="text-[12.5px] text-[#384540]">{reqItem.description}</p>
                          )}
                          {reqItem.uploadedDocumentName && (
                            <p className="text-[12px] text-[#163C2E]">
                              Attached: <strong>{reqItem.uploadedDocumentName}</strong>
                            </p>
                          )}
                          {activeCase.canEdit && (
                            <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-[#E7E1D5]">
                              <label className="inline-flex items-center gap-1.5 rounded-md border border-[#163C2E] bg-white px-2.5 py-1 text-[12px] font-medium text-[#163C2E] cursor-pointer">
                                <Upload className="h-3.5 w-3.5" />
                                <span>Upload File</span>
                                <input
                                  type="file"
                                  className="sr-only"
                                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) void handleUploadForDocRequest(reqItem.id, reqItem.requestedDocName, f);
                                    e.target.value = "";
                                  }}
                                />
                              </label>
                              {activeCase.documents.length > 0 && (
                                <select
                                  aria-label="Link existing document"
                                  value=""
                                  onChange={(e) => {
                                    if (!e.target.value) return;
                                    void handleUpdateDocReq(
                                      reqItem.id,
                                      { uploadedDocumentId: e.target.value, status: "Uploaded" },
                                      "Existing document linked."
                                    );
                                  }}
                                  className="rounded-md border border-[#D6CFC2] bg-white px-2 py-1 text-[12px]"
                                >
                                  <option value="">Link existing doc...</option>
                                  {activeCase.documents.map((d) => (
                                    <option key={d.id} value={d.id}>{d.originalName}</option>
                                  ))}
                                </select>
                              )}
                              <select
                                aria-label="Request status"
                                value={reqItem.status}
                                onChange={(e) =>
                                  void handleUpdateDocReq(
                                    reqItem.id,
                                    { status: e.target.value },
                                    `Request marked as "${e.target.value}".`
                                  )
                                }
                                className="rounded-md border border-[#D6CFC2] bg-white px-2 py-1 text-[12px]"
                              >
                                <option value="Pending">Pending</option>
                                <option value="Uploaded">Uploaded</option>
                                <option value="Submitted">Submitted</option>
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Family Collaboration Tasks */}
              <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-serif text-[22px] font-semibold text-[#14201C]">
                    Family Tasks ({selectedClaim.tasks.filter((t) => t.completed).length}/
                    {selectedClaim.tasks.length} done)
                  </h4>
                  {activeCase.canEdit && (
                    <button
                      type="button"
                      onClick={() => setShowTaskForm((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#163C2E] px-3 py-1.5 text-[12.5px] font-medium text-[#163C2E] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> Assign Task
                    </button>
                  )}
                </div>

                {showTaskForm && activeCase.canEdit && (
                  <form onSubmit={handleCreateTask} className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] p-3.5 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        required
                        placeholder="Task title (e.g., Visit branch with original passbook)"
                        value={taskForm.title}
                        onChange={(e) => setTaskForm((f) => ({ ...f, title: e.target.value }))}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      />
                      <select
                        value={taskForm.assignedToUserId}
                        onChange={(e) => setTaskForm((f) => ({ ...f, assignedToUserId: e.target.value }))}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      >
                        <option value="">Unassigned</option>
                        {assignees.map((m) => (
                          <option key={m.userId} value={m.userId}>{m.fullName}</option>
                        ))}
                      </select>
                      <input
                        type="date"
                        aria-label="Task due date"
                        value={taskForm.dueDate}
                        onChange={(e) => setTaskForm((f) => ({ ...f, dueDate: e.target.value }))}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      />
                      <input
                        placeholder="Task notes"
                        value={taskForm.notes}
                        onChange={(e) => setTaskForm((f) => ({ ...f, notes: e.target.value }))}
                        className="rounded-lg border border-[#D6CFC2] bg-white px-3 py-2 text-[13px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-[#163C2E] px-4 py-1.5 text-[12.5px] font-medium text-[#FAF8F4] cursor-pointer"
                    >
                      Save Task
                    </button>
                  </form>
                )}

                {selectedClaim.tasks.length === 0 ? (
                  <p className="text-[13px] text-[#5B6963]">No collaboration tasks assigned yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {selectedClaim.tasks.map((t) => {
                      const overdue = !t.completed && isPastDate(t.dueDate);
                      return (
                        <li
                          key={t.id}
                          className={`flex items-start gap-3 rounded-lg border px-3.5 py-2.5 ${
                            overdue ? "border-[#E6C7C7] bg-[#FDF5F5]" : "border-[#E7E1D5] bg-[#FAF8F4]"
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!activeCase.canEdit || busy}
                            checked={t.completed}
                            onChange={(e) => void handleToggleTask(t.id, e.target.checked)}
                            className="mt-1 cursor-pointer"
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-[13.5px] font-medium ${
                                t.completed ? "line-through text-[#5B6963]" : "text-[#14201C]"
                              }`}
                            >
                              {t.title}
                              {overdue && (
                                <span className="ml-2 font-mono text-[10.5px] uppercase text-[#7D2929]">
                                  Overdue
                                </span>
                              )}
                            </p>
                            <p className="text-[12px] text-[#5B6963]">
                              {t.assignedToName || "Unassigned"} · Due: {t.dueDate || "No date"}
                              {t.completedByName ? ` · Completed by ${t.completedByName}` : ""}
                            </p>
                            {t.notes && <p className="mt-0.5 text-[12px] text-[#384540]">{t.notes}</p>}
                          </div>
                          {t.completed && <CheckCircle2 className="h-4 w-4 text-[#163C2E] shrink-0 mt-0.5" />}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Comments & Chronological Timeline */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3.5">
                  <h4 className="font-serif text-[21px] font-semibold text-[#14201C] inline-flex items-center gap-1.5">
                    <MessageSquare className="h-4 w-4 text-[#163C2E]" /> Family Comments
                  </h4>
                  {activeCase.canEdit && (
                    <form onSubmit={handleAddComment} className="flex gap-2">
                      <input
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="Share a note with family members..."
                        className="flex-1 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[13px]"
                      />
                      <button
                        type="submit"
                        disabled={busy || !commentText.trim()}
                        className="rounded-lg bg-[#163C2E] px-3.5 py-2 text-[12.5px] font-medium text-[#FAF8F4] disabled:opacity-50 cursor-pointer"
                      >
                        Post
                      </button>
                    </form>
                  )}
                  {selectedClaim.comments.length === 0 ? (
                    <p className="text-[13px] text-[#5B6963]">No comments posted yet.</p>
                  ) : (
                    <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                      {selectedClaim.comments.map((cm) => (
                        <div key={cm.id} className="rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] p-3">
                          <div className="flex justify-between gap-2 text-[11.5px] text-[#5B6963]">
                            <span className="font-semibold text-[#14201C]">{cm.authorName}</span>
                            <span className="font-mono">{formatReadableDate(cm.createdAt)}</span>
                          </div>
                          <p className="mt-1 text-[13px] text-[#2B3732]">{cm.content}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3.5">
                  <h4 className="font-serif text-[21px] font-semibold text-[#14201C]">
                    Claim Timeline ({selectedClaim.timeline.length})
                  </h4>
                  {activeCase.canEdit && (
                    <form onSubmit={handleAddTimeline} className="space-y-2">
                      <input
                        value={timelineTitle}
                        onChange={(e) => setTimelineTitle(e.target.value)}
                        placeholder="Add custom event (e.g., Called branch manager)"
                        className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-1.5 text-[12.5px]"
                      />
                      <div className="flex gap-2">
                        <input
                          value={timelineDetails}
                          onChange={(e) => setTimelineDetails(e.target.value)}
                          placeholder="Optional details"
                          className="flex-1 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-1.5 text-[12.5px]"
                        />
                        <button
                          type="submit"
                          disabled={busy || !timelineTitle.trim()}
                          className="rounded-lg border border-[#163C2E] px-3 py-1.5 text-[12px] font-medium text-[#163C2E] disabled:opacity-50 cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </form>
                  )}
                  <ol className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1 border-l border-[#D6CFC2] pl-4">
                    {selectedClaim.timeline.map((ev) => (
                      <li key={ev.id} className="relative text-[12.5px]">
                        <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[#163C2E]" />
                        <p className="font-semibold text-[#14201C]">{ev.title}</p>
                        {ev.details && <p className="text-[#384540]">{ev.details}</p>}
                        <p className="font-mono text-[11px] text-[#5B6963]">
                          {ev.actorName} · {formatReadableDate(ev.timestamp)}
                        </p>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  HelpCircle,
  Loader2,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  apiResolveDuplicateWarning,
  apiScanDiscoveryDoc,
  apiUploadDiscoveryDoc,
} from "../lib/discoveryApi";
import { formatReadableDate } from "../lib/storage";
import type {
  DiscoveryCaseRecord,
  DiscoveryDocumentRecord,
} from "../types/discovery";

interface AiDocumentScannerPanelProps {
  activeCase: DiscoveryCaseRecord;
  onCaseUpdated: (updated: DiscoveryCaseRecord, notice?: string) => void;
  onError: (msg: string) => void;
  onPreviewDoc: (doc: DiscoveryDocumentRecord) => void;
  onGoToPossibleAssets: () => void;
}

const SCAN_DOC_CATEGORIES = [
  "Bank statements",
  "Passbooks",
  "Insurance policies",
  "Investment statements",
  "Other supporting documents",
  "PAN document",
  "Identity proof",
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

export function AiDocumentScannerPanel({
  activeCase,
  onCaseUpdated,
  onError,
  onPreviewDoc,
  onGoToPossibleAssets,
}: AiDocumentScannerPanelProps) {
  const [consentChecked, setConsentChecked] = useState(false);
  const [scanningDocId, setScanningDocId] = useState<string | null>(null);
  const [uploadCategory, setUploadCategory] = useState(SCAN_DOC_CATEGORIES[0]);
  const [uploadNotes, setUploadNotes] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [resolvingWarnId, setResolvingWarnId] = useState<string | null>(null);
  const [expandedPreviewId, setExpandedPreviewId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stats = activeCase.scannerStats || {
    totalDocuments: activeCase.documents.length,
    processedCount: 0,
    awaitingCount: activeCase.documents.length,
    failedCount: 0,
    discoveredAssetsCount: activeCase.possibleAssets.length,
    awaitingReviewCount: activeCase.possibleAssets.length,
    duplicateWarningsCount: 0,
    unresolvedDuplicateCount: 0,
  };

  const scanHistory = activeCase.scanHistory || [];
  const connections = activeCase.financialConnections || [];
  const warnings = activeCase.duplicateWarnings || [];

  const handleScanDocument = async (doc: DiscoveryDocumentRecord) => {
    if (!consentChecked) {
      onError(
        "Please tick the privacy & AI scanning consent checkbox before analyzing a document."
      );
      return;
    }
    setScanningDocId(doc.id);
    onError("");
    try {
      const res = await apiScanDiscoveryDoc(activeCase.id, doc.id, true);
      const { createdCount, connectionsCount, duplicateCount, conflictCount } =
        res.stats;
      const parts = [
        `${createdCount} new possible asset${createdCount === 1 ? "" : "s"}`,
      ];
      if (connectionsCount > 0) {
        parts.push(
          `${connectionsCount} financial connection${connectionsCount === 1 ? "" : "s"}`
        );
      }
      if (duplicateCount > 0) {
        parts.push(`${duplicateCount} duplicate alert${duplicateCount === 1 ? "" : "s"}`);
      }
      if (conflictCount > 0) {
        parts.push(`${conflictCount} nominee conflict${conflictCount === 1 ? "" : "s"}`);
      }
      onCaseUpdated(
        res.discoveryCase,
        `Scanned "${doc.originalName}": ${parts.join(", ")}. Review findings in Possible Assets.`
      );
    } catch (err) {
      const e = err as Error & { discoveryCase?: DiscoveryCaseRecord };
      if (e.discoveryCase) {
        onCaseUpdated(e.discoveryCase);
      }
      onError(e.message || "AI document scan failed. Please verify the file and retry.");
    } finally {
      setScanningDocId(null);
    }
  };

  const handleUploadAndScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      onError("Please select a PDF, image (JPG/PNG/WebP), or TXT document to upload.");
      return;
    }
    if (!consentChecked) {
      onError(
        "Please tick the privacy & AI scanning consent checkbox before uploading & scanning."
      );
      return;
    }
    const mimeType = inferMimeType(selectedFile);
    if (!Object.values(ALLOWED_EXT_MIMES).includes(mimeType)) {
      onError("Supported formats: PDF, JPG, JPEG, PNG, WebP, or TXT (max 8 MB).");
      return;
    }

    onError("");
    setUploadProgress(1);
    let uploadedCase: DiscoveryCaseRecord | null = null;
    let uploadedDocId: string | undefined;

    try {
      const fileBase64 = await readFileAsBase64(selectedFile);
      const up = await apiUploadDiscoveryDoc(
        activeCase.id,
        {
          fileName: selectedFile.name,
          mimeType,
          fileBase64,
          category: uploadCategory,
          notes: uploadNotes,
        },
        (pct) => setUploadProgress(pct)
      );
      uploadedCase = up.discoveryCase;
      uploadedDocId = up.uploadedDocumentId;
      onCaseUpdated(
        up.discoveryCase,
        up.isDuplicateDocument
          ? `Uploaded "${selectedFile.name}" (duplicate content warning flagged). Starting AI scan...`
          : `Uploaded "${selectedFile.name}". Starting AI scan...`
      );
      setSelectedFile(null);
      setUploadNotes("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      onError(err instanceof Error ? err.message : "Document upload failed.");
      setUploadProgress(null);
      return;
    } finally {
      setUploadProgress(null);
    }

    if (uploadedCase && uploadedDocId) {
      const targetDoc = uploadedCase.documents.find((d) => d.id === uploadedDocId);
      if (targetDoc) {
        await handleScanDocument(targetDoc);
      }
    }
  };

  const handleResolveWarning = async (warnId: string) => {
    setResolvingWarnId(warnId);
    onError("");
    try {
      const res = await apiResolveDuplicateWarning(activeCase.id, warnId);
      onCaseUpdated(res.discoveryCase, "Warning marked as reviewed.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update warning.");
    } finally {
      setResolvingWarnId(null);
    }
  };

  const statusTone = (status?: string) => {
    if (status === "Processed") return "text-[#163C2E] bg-[#EEF5F1] border-[#C9DBD1]";
    if (status === "Failed") return "text-[#7D2929] bg-[#FDF5F5] border-[#E6C7C7]";
    return "text-[#6A5328] bg-[#FCF7EC] border-[#E5D5B2]";
  };

  return (
    <div className="space-y-6">
      {/* Scanner Dashboard Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: "Total Docs", value: stats.totalDocuments },
          { label: "Processed", value: stats.processedCount },
          { label: "Awaiting Scan", value: stats.awaitingCount },
          { label: "Possible Assets", value: stats.discoveredAssetsCount },
          { label: "Awaiting Review", value: stats.awaitingReviewCount },
          { label: "Dup / Conflicts", value: stats.unresolvedDuplicateCount },
          { label: "Failed Scans", value: stats.failedCount },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-[#E0DAD0] bg-white px-4 py-3.5"
          >
            <p className="text-[11.5px] font-medium text-[#5B6963] leading-tight">
              {item.label}
            </p>
            <p className="mt-1 font-serif text-[28px] font-semibold leading-none text-[#14201C] tabular-nums">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Mandatory Privacy & Consent Gate */}
      <div className="rounded-xl border border-[#C9DBD1] bg-[#F3F7F5] p-5 space-y-3">
        <div className="flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-[#163C2E] mt-0.5 shrink-0" />
          <div className="space-y-1 text-[13.5px] text-[#243730]">
            <p className="font-semibold text-[#14201C]">
              Privacy Notice &amp; AI Document Extraction Disclosure
            </p>
            <p className="leading-relaxed">
              Documents are processed on our secure backend via our AI extraction service with{" "}
              <strong>zero server-side model storage</strong>. Account, policy, PAN, and Aadhaar numbers are masked to at most the last 4 digits. Findings are saved strictly as{" "}
              <em>Awaiting User Review</em> and are never treated as legally verified ownership.
            </p>
          </div>
        </div>
        <label className="flex items-start gap-2.5 pt-2 border-t border-[#D4E2DA] cursor-pointer text-[13.5px] text-[#14201C]">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => setConsentChecked(e.target.checked)}
            className="mt-1 accent-[#163C2E] h-4 w-4 shrink-0"
          />
          <span>
            I authorize sending the selected document(s) to the AI scanner for financial clue extraction. I confirm I will not submit banking passwords, OTPs, UPI PINs, ATM PINs, or CVVs.
          </span>
        </label>
      </div>

      {/* Upload New Document & Scan */}
      {activeCase.canEdit && (
        <form
          onSubmit={handleUploadAndScan}
          className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
                Upload &amp; Scan New Document
              </h2>
              <p className="text-[13px] text-[#5B6963]">
                Bank statements, passbooks, FD receipts, insurance policies, mutual fund/demat/EPF/PPF/NPS statements, pension letters, SMS/email screenshots, or TXT exports (max 8 MB).
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <select
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value)}
              className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
            >
              {SCAN_DOC_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <input
              placeholder="Optional description (e.g., HDFC Jan–Mar SMS export)"
              value={uploadNotes}
              onChange={(e) => setUploadNotes(e.target.value)}
              className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
            />
          </div>
          <label className="flex items-center gap-2.5 rounded-lg border border-dashed border-[#C7BFB0] bg-[#FAF8F4] px-4 py-4 cursor-pointer text-[14px] text-[#384540]">
            <Upload className="h-4 w-4 text-[#163C2E] shrink-0" />
            <span>
              {selectedFile
                ? `${selectedFile.name} (${formatSize(selectedFile.size)})`
                : "Select PDF, JPG, JPEG, PNG, WebP, or TXT file"}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
              className="sr-only"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
            />
          </label>

          {uploadProgress !== null && (
            <div className="space-y-1">
              <div className="flex justify-between text-[12px] text-[#163C2E]">
                <span>Uploading to Document Vault...</span>
                <span className="font-mono tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#E7E1D5] overflow-hidden">
                <div
                  className="h-full bg-[#163C2E] transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={uploadProgress !== null || Boolean(scanningDocId) || !consentChecked}
              className="inline-flex items-center gap-2 rounded-lg bg-[#163C2E] px-5 py-2.5 text-[13.5px] font-medium text-[#FAF8F4] disabled:opacity-55 cursor-pointer"
            >
              <ScanSearch className="h-4 w-4" />
              <span>
                {uploadProgress !== null
                  ? "Uploading..."
                  : scanningDocId
                    ? "Scanning..."
                    : "Upload & Scan Now"}
              </span>
            </button>
            <button
              type="button"
              onClick={onGoToPossibleAssets}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#163C2E] px-4 py-2.5 text-[13.5px] font-medium text-[#163C2E] cursor-pointer"
            >
              <span>Review Possible Assets ({stats.awaitingReviewCount} awaiting)</span>
            </button>
          </div>
        </form>
      )}

      {/* Existing Uploaded Documents Queue */}
      <div className="rounded-xl border border-[#E0DAD0] bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E7E1D5] flex items-center justify-between gap-3">
          <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
            Documents Available for Scanning ({activeCase.documents.length})
          </h2>
        </div>

        {activeCase.documents.length === 0 ? (
          <p className="p-8 text-center text-[14px] text-[#5B6963]">
            No documents uploaded to this case yet. Upload a document above or from the Documents tab.
          </p>
        ) : (
          <div className="divide-y divide-[#E7E1D5]">
            {activeCase.documents.map((doc) => {
              const isBusy = scanningDocId === doc.id;
              const status = doc.scanStatus || "Pending";
              return (
                <div key={doc.id} className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <FileText className="h-5 w-5 text-[#163C2E] mt-0.5 shrink-0" />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[#14201C] truncate">
                            {doc.originalName}
                          </p>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium border rounded ${statusTone(status)}`}
                          >
                            {status}
                          </span>
                        </div>
                        <p className="text-[12.5px] text-[#5B6963]">
                          {doc.category} · {formatSize(doc.sizeBytes)}
                          {doc.lastScannedAt
                            ? ` · Last scanned ${formatReadableDate(doc.lastScannedAt)}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewDoc(doc)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6CFC2] px-3 py-1.5 text-[12.5px] font-medium text-[#14201C] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Preview</span>
                      </button>

                      {activeCase.canEdit && (
                        <button
                          type="button"
                          disabled={Boolean(scanningDocId) || !consentChecked}
                          onClick={() => void handleScanDocument(doc)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#163C2E] px-3.5 py-1.5 text-[12.5px] font-medium text-[#FAF8F4] disabled:opacity-55 cursor-pointer"
                        >
                          {isBusy ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Scanning...</span>
                            </>
                          ) : status === "Failed" || status === "Processed" ? (
                            <>
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>{status === "Failed" ? "Retry Scan" : "Rescan"}</span>
                            </>
                          ) : (
                            <>
                              <ScanSearch className="h-3.5 w-3.5" />
                              <span>Scan with AI</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {status === "Failed" && doc.lastScanError && (
                    <div className="flex items-start gap-2 rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-3.5 py-2.5 text-[12.5px] text-[#7D2929]">
                      <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>
                        <strong>Scan failed:</strong> {doc.lastScanError}
                      </span>
                    </div>
                  )}

                  {doc.extractedTextPreview && (
                    <div className="text-[12.5px]">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPreviewId(expandedPreviewId === doc.id ? null : doc.id)
                        }
                        className="text-[#163C2E] font-medium underline cursor-pointer"
                      >
                        {expandedPreviewId === doc.id
                          ? "Hide masked text preview"
                          : "Show masked extracted text preview"}
                      </button>
                      {expandedPreviewId === doc.id && (
                        <pre className="mt-2 rounded-lg border border-[#E0DAD0] bg-[#FAF8F4] p-3 text-[12px] font-mono text-[#384540] whitespace-pre-wrap break-words max-h-[180px] overflow-auto">
                          {doc.extractedTextPreview}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Duplicate & Conflict Warnings Panel */}
      <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-[#8A5A1A]" />
            <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
              Duplicate &amp; Conflict Warnings ({stats.unresolvedDuplicateCount} open)
            </h2>
          </div>
        </div>
        <p className="text-[13px] text-[#5B6963]">
          Conflicting nominee names, duplicate documents, and multiple references at the same institution are surfaced here for manual verification. No records are ever deleted automatically.
        </p>

        {warnings.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#CFC7B8] p-5 text-center text-[13.5px] text-[#5B6963]">
            No duplicate or nominee conflict warnings detected yet.
          </p>
        ) : (
          <div className="space-y-3">
            {warnings.map((w) => (
              <div
                key={w.id}
                className={`rounded-lg border p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                  w.resolved
                    ? "border-[#E0DAD0] bg-[#FAF8F4] opacity-75"
                    : w.kind === "nominee_conflict"
                      ? "border-[#E6C7C7] bg-[#FDF5F5]"
                      : "border-[#E2D5B8] bg-[#FCF9F2]"
                }`}
              >
                <div className="space-y-1 text-[13px]">
                  <p className="font-semibold text-[#14201C]">{w.title}</p>
                  <p className="text-[#384540] leading-relaxed">{w.details}</p>
                  {w.resolved && w.resolvedByName && (
                    <p className="text-[12px] text-[#163C2E]">
                      Reviewed by {w.resolvedByName}
                    </p>
                  )}
                </div>
                {!w.resolved && activeCase.canEdit && (
                  <button
                    type="button"
                    disabled={resolvingWarnId === w.id}
                    onClick={() => void handleResolveWarning(w.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#163C2E] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#163C2E] shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{resolvingWarnId === w.id ? "Saving..." : "Mark Reviewed"}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Financial Intelligence / Possible Connections */}
      <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-[#163C2E]" />
          <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
            Financial Intelligence &amp; Possible Connections ({connections.length})
          </h2>
        </div>
        <p className="text-[13px] text-[#5B6963]">
          Recurring SIP debits, insurance premiums, FD interest, dividends, pension deposits, or repeated institutional payments detected in your scanned documents.
        </p>

        {connections.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#CFC7B8] p-5 text-center text-[13.5px] text-[#5B6963]">
            No recurring financial patterns detected yet. Scan bank statements, SMS exports, or investment records to uncover clues.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {connections.map((conn) => (
              <article
                key={conn.id}
                className="rounded-lg border border-[#D4E2DA] bg-[#F7FAF8] p-4 space-y-1.5 text-[13px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#163C2E]">
                    {conn.patternType}
                  </span>
                  {conn.amountHint && (
                    <span className="font-mono text-[12px] text-[#14201C]">
                      {conn.amountHint}
                    </span>
                  )}
                </div>
                <p className="font-semibold text-[#14201C] text-[14.5px]">
                  {conn.institutionName}
                </p>
                <p className="text-[#384540] leading-relaxed">{conn.explanation}</p>
                <p className="font-mono text-[11.5px] text-[#5B6963] pt-1 border-t border-[#DCE6DF]">
                  Evidence: {conn.supportingTransaction}
                </p>
                <p className="text-[11.5px] text-[#5B6963]">
                  Source: {conn.sourceDocumentName}
                  {conn.dateOrFrequency ? ` · ${conn.dateOrFrequency}` : ""}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Scan History */}
      <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4.5 w-4.5 text-[#163C2E]" />
          <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
            Scan History ({scanHistory.length})
          </h2>
        </div>

        {scanHistory.length === 0 ? (
          <p className="text-[13.5px] text-[#5B6963]">
            No AI scans have been executed on this case yet.
          </p>
        ) : (
          <div className="divide-y divide-[#E7E1D5]">
            {scanHistory.map((h) => (
              <div
                key={h.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
              >
                <div className="space-y-0.5">
                  <p className="font-medium text-[#14201C]">
                    {h.documentName}{" "}
                    <span
                      className={`ml-1.5 text-[11.5px] font-semibold ${
                        h.status === "Succeeded" ? "text-[#163C2E]" : "text-[#7D2929]"
                      }`}
                    >
                      · {h.status}
                    </span>
                  </p>
                  <p className="text-[12px] text-[#5B6963]">
                    {formatReadableDate(h.completedAt)} · Consent by {h.consentGivenByName}
                    {h.status === "Succeeded"
                      ? ` · ${h.findingsCount} assets, ${h.connectionsCount} connections, ${h.duplicateCount} duplicates, ${h.conflictCount} conflicts`
                      : ""}
                  </p>
                  {h.errorMessage && (
                    <p className="text-[12px] text-[#7D2929]">{h.errorMessage}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

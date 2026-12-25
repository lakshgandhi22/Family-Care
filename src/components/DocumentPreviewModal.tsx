import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { apiFetchDocumentBlob } from "../lib/vaultApi";
import type { VaultDocumentRecord } from "../types/vault";

interface PreviewableDoc {
  id: string;
  originalName: string;
  mimeType: string;
  docCategory?: string;
  category?: string;
  linkedAssetLabel?: string;
}

interface DocumentPreviewModalProps {
  familyId: string;
  doc: PreviewableDoc | VaultDocumentRecord | null;
  onClose: () => void;
  fetchBlob?: (docId: string) => Promise<Blob>;
}

export function DocumentPreviewModal({ familyId, doc, onClose, fetchBlob }: DocumentPreviewModalProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!doc) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    setLoading(true);
    setError("");
    setTextContent(null);
    setUrl(null);

    const loader = fetchBlob ? fetchBlob(doc.id) : apiFetchDocumentBlob(familyId, doc.id);
    loader
      .then(async (blob) => {
        if (cancelled) return;
        if (doc.mimeType === "text/plain") {
          const text = await blob.text();
          setTextContent(text);
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not preview document.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [familyId, doc, fetchBlob]);

  if (!doc) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C221A]/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${doc.originalName}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[820px] max-h-[88vh] flex flex-col rounded-2xl border border-[#E0DAD0] bg-[#FAF8F4] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#E0DAD0] px-6 py-4 bg-white">
          <div className="min-w-0">
            <h3 className="font-serif text-[22px] font-semibold text-[#14201C] truncate">
              {doc.originalName}
            </h3>
            <p className="text-[12.5px] text-[#5B6963]">
              {("docCategory" in doc && doc.docCategory) || ("category" in doc && doc.category) || "Document"}
              {doc.linkedAssetLabel ? ` · ${doc.linkedAssetLabel}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {url && (
              <a
                href={url}
                download={doc.originalName}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#163C2E] px-3 py-1.5 text-[13px] font-medium text-[#163C2E] hover:bg-[#F3F7F5]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E0DAD0] text-[#384540] hover:bg-[#F2EEE6] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6 bg-[#F2EEE6]/60 min-h-[300px] flex items-center justify-center">
          {loading && <p className="text-[14px] text-[#5B6963]">Loading document preview...</p>}
          {error && <p className="text-[14px] text-[#7D2929]">{error}</p>}
          {!loading && !error && url && doc.mimeType.startsWith("image/") && (
            <img src={url} alt={doc.originalName} className="max-h-[65vh] rounded-lg object-contain border border-[#E0DAD0] bg-white" />
          )}
          {!loading && !error && url && doc.mimeType === "application/pdf" && (
            <iframe src={url} title={doc.originalName} className="w-full h-[65vh] rounded-lg border border-[#E0DAD0] bg-white" />
          )}
          {!loading && !error && doc.mimeType === "text/plain" && textContent !== null && (
            <pre className="w-full max-h-[65vh] overflow-auto rounded-lg border border-[#E0DAD0] bg-white p-5 text-[13.5px] font-mono text-[#1B2421] whitespace-pre-wrap">
              {textContent}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

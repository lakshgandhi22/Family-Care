import { AlertCircle, AlertTriangle, CheckCircle2, FolderLock, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { apiGetDiscoveryVaultPreview, apiImportVaultAssetsToCase } from "../lib/readinessApi";
import type { DiscoveryCaseRecord } from "../types/discovery";
import type { DiscoveryVaultPreview } from "../types/readiness";
import type { AssetKind } from "../types/vault";

interface DiscoveryVaultNomineePanelProps {
  caseId: string;
  canEdit: boolean;
  onCaseUpdated: (updated: DiscoveryCaseRecord) => void;
  onGoToPossibleAssets: () => void;
}

export function DiscoveryVaultNomineePanel({
  caseId,
  canEdit,
  onCaseUpdated,
  onGoToPossibleAssets,
}: DiscoveryVaultNomineePanelProps) {
  const [preview, setPreview] = useState<DiscoveryVaultPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [importing, setImporting] = useState(false);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiGetDiscoveryVaultPreview(caseId);
      setPreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load linked Family Vault records.");
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const toggle = (key: string) => {
    setSelected((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleImport = async () => {
    if (!preview) return;
    const picks: Array<{ assetKind: AssetKind; assetId: string }> = preview.assets
      .filter((a) => selected[`${a.assetKind}:${a.assetId}`] && !a.alreadyInPossibleAssets)
      .map((a) => ({ assetKind: a.assetKind, assetId: a.assetId }));
    if (picks.length === 0) {
      setError("Select at least one vault record that has not already been imported.");
      return;
    }
    setImporting(true);
    setError("");
    try {
      const res = await apiImportVaultAssetsToCase(caseId, picks);
      onCaseUpdated(res.discoveryCase);
      setSelected({});
      setNotice(
        `Confirmed and added ${res.importedCount} record(s) with nominee statuses into Possible Assets. You can now generate claim checklists in Smart Claim Assistant and track progress in Claim Tracker.`
      );
      await loadPreview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import vault assets.");
    } finally {
      setImporting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 text-[14px] text-[#5B6963]">
        Checking linked Family Financial Vault records...
      </div>
    );
  }

  if (error && !preview) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-4 py-3 text-[13.5px] text-[#7D2929]">
        <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  if (!preview || !preview.linkedFamily) {
    return (
      <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 text-[14px] text-[#5B6963]">
        This discovery case is not linked to a Family Group vault, so no pre-recorded assets are available to retrieve.
      </div>
    );
  }

  const pickedCount = preview.assets.filter(
    (a) => selected[`${a.assetKind}:${a.assetId}`] && !a.alreadyInPossibleAssets
  ).length;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#D4E2DA] bg-[#F3F7F5] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[#163C2E]">
            <FolderLock className="h-4 w-4" />
            <p className="text-[12px] font-semibold uppercase tracking-[0.1em]">
              Linked Family Vault Records · {preview.familyName}
            </p>
          </div>
          <p className="text-[13.5px] text-[#384540]">
            Previously recorded assets and nominee statuses from the Family Financial Vault. Review carefully before confirming them into the Possible Assets queue.
          </p>
        </div>
        {preview.summary && (
          <div className="flex flex-wrap gap-3 text-[12.5px] shrink-0">
            <span className="font-mono">Total: <strong>{preview.summary.total}</strong></span>
            <span className="font-mono text-[#7A4414]">Missing nominee: <strong>{preview.summary.missingNominee}</strong></span>
            <span className="font-mono text-[#7D2929]">Conflicts/Outdated: <strong>{preview.summary.conflictsOrOutdated}</strong></span>
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-4 py-3 text-[13.5px] text-[#7D2929]">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-[#D4E2DA] bg-[#F3F7F5] px-4 py-3 text-[13.5px] text-[#163C2E]">
          <span className="flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{notice}</span>
          </span>
          <button
            type="button"
            onClick={onGoToPossibleAssets}
            className="text-[13px] font-semibold underline shrink-0 cursor-pointer"
          >
            Open Possible Assets
          </button>
        </div>
      )}

      {/* Clear Role Distinction Banner */}
      <div className="rounded-xl border border-[#E2D5B8] bg-[#FCF9F2] p-4 space-y-2">
        <p className="text-[12.5px] font-semibold text-[#14201C]">
          Legal Role Distinction (Important — Claim Ownership Is Not Decided Here)
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-[12px] text-[#4A4335]">
          {preview.roleDistinctions.map((rd) => (
            <p key={rd.role}>
              <strong>{rd.role}:</strong> {rd.explanation}
            </p>
          ))}
        </div>
      </div>

      {preview.assets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CFC7B8] bg-[#F2EEE6]/40 p-10 text-center text-[14px] text-[#5B6963]">
          No financial assets are currently saved in this family&apos;s Family Financial Vault.
        </div>
      ) : (
        <div className="space-y-3">
          {preview.assets.map((row) => {
            const key = `${row.assetKind}:${row.assetId}`;
            const checked = Boolean(selected[key]);
            return (
              <div
                key={key}
                className="rounded-xl border border-[#E0DAD0] bg-white p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  {canEdit && !row.alreadyInPossibleAssets && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.institutionName}`}
                      checked={checked}
                      onChange={() => toggle(key)}
                      className="mt-1 h-4 w-4 accent-[#163C2E] cursor-pointer"
                    />
                  )}
                  <div className="space-y-1 text-[13.5px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-serif text-[21px] font-semibold text-[#14201C]">
                        {row.institutionName}
                      </span>
                      <span className="text-[12px] text-[#5B6963]">
                        {row.assetType} · <span className="font-mono">{row.maskedIdentifier}</span>
                      </span>
                      {row.alreadyInPossibleAssets && (
                        <span className="rounded-md bg-[#E8EFEB] border border-[#C6D8CE] px-2 py-0.5 text-[11px] font-semibold text-[#163C2E]">
                          In Possible Assets
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] text-[#384540]">
                      <strong>Registered Nominee:</strong>{" "}
                      {row.nomineeName || <span className="text-[#7A4414]">Missing — no nominee recorded</span>}
                      {row.nomineeRelation ? ` (${row.nomineeRelation})` : ""}
                      {row.nomineeSharePercent !== null ? ` · ${row.nomineeSharePercent}%` : ""}
                    </p>
                    {row.appointeeName && (
                      <p className="text-[12.5px] text-[#384540]">
                        <strong>Appointee (for minor nominee):</strong> {row.appointeeName}
                      </p>
                    )}
                    <p className="text-[12.5px] text-[#5B6963] flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#163C2E]">
                        {row.statusLabel === "Verified" && <ShieldCheck className="h-3.5 w-3.5" />}
                        {row.statusLabel === "Conflict Detected" && <AlertTriangle className="h-3.5 w-3.5 text-[#7D2929]" />}
                        Status: {row.statusLabel}
                      </span>
                      <span>
                        · Evidence: {row.nominationEvidenceDocs.length > 0
                          ? row.nominationEvidenceDocs.map((d) => d.originalName).join(", ")
                          : "None linked"}
                      </span>
                    </p>
                    {row.hasConflict && (
                      <p className="text-[12.5px] text-[#7D2929] font-medium">
                        Conflict warning: {row.conflictDetails}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-[12.5px] text-[#5B6963]">
                Confirmed records move into the Possible Assets queue so you can generate claim checklists and track claims.
              </p>
              <button
                type="button"
                disabled={importing || pickedCount === 0}
                onClick={() => void handleImport()}
                className="rounded-lg bg-[#163C2E] px-5 py-2.5 text-[13.5px] font-medium text-[#FAF8F4] disabled:opacity-50 cursor-pointer"
              >
                {importing
                  ? "Confirming..."
                  : `Confirm & Add ${pickedCount > 0 ? pickedCount : ""} to Possible Assets`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

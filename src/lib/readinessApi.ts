import { getSessionToken } from "./api";
import type { DiscoveryCaseRecord } from "../types/discovery";
import type {
  ChecklistItemStatus,
  DiscoveryVaultPreview,
  EmergencyGuideData,
  NomineeStatusLabel,
  ReadinessBundle,
  ReminderCategory,
  ReminderFrequency,
} from "../types/readiness";
import type { AssetKind } from "../types/vault";

const enc = (s: string) => encodeURIComponent(s);

async function readinessRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getSessionToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers, credentials: "include" });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    throw new Error(typeof data.error === "string" ? data.error : "Request failed.");
  }
  return data as T;
}

export const apiGetReadiness = (familyId: string) =>
  readinessRequest<ReadinessBundle>(`/api/readiness/${enc(familyId)}`);

export const apiUpdateAssetNominee = (
  familyId: string,
  payload: {
    assetKind: AssetKind;
    assetId: string;
    nomineeName?: string;
    nomineeRelation?: string;
    nomineeContact?: string;
    nomineeSharePercent?: number | string;
    appointeeName?: string;
    appointeeRelation?: string;
    appointeeContact?: string;
    nominationRegStatus?: NomineeStatusLabel;
    nominationEvidenceDocId?: string | null;
    lastNomineeVerifiedDate?: string;
    reason?: string;
  }
) =>
  readinessRequest<ReadinessBundle>(`/api/readiness/${enc(familyId)}/asset-nominee`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

export const apiUpdateChecklistItem = (
  familyId: string,
  itemKey: string,
  payload: { status: ChecklistItemStatus; notes?: string }
) =>
  readinessRequest<ReadinessBundle>(
    `/api/readiness/${enc(familyId)}/checklist/${enc(itemKey)}`,
    { method: "PUT", body: JSON.stringify(payload) }
  );

export const apiUpdateReminder = (
  familyId: string,
  category: ReminderCategory,
  payload: {
    frequency: ReminderFrequency;
    enabled: boolean;
    nextDueDate?: string;
    markReviewed?: boolean;
  }
) =>
  readinessRequest<ReadinessBundle>(
    `/api/readiness/${enc(familyId)}/reminders/${enc(category)}`,
    { method: "PUT", body: JSON.stringify(payload) }
  );

export const apiCheckDueReminders = (familyId: string) =>
  readinessRequest<{ notificationsSent: number; bundle: ReadinessBundle }>(
    `/api/readiness/${enc(familyId)}/reminders/check`,
    { method: "POST" }
  );

export const apiGetEmergencyGuide = (familyId: string) =>
  readinessRequest<EmergencyGuideData>(`/api/readiness/${enc(familyId)}/emergency-guide`);

export async function apiDownloadEmergencyGuidePdf(familyId: string): Promise<Blob> {
  const token = getSessionToken();
  const res = await fetch(`/api/readiness/${enc(familyId)}/emergency-guide.pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error("Could not generate Family Emergency Guide PDF.");
  }
  return res.blob();
}

export const apiGetDiscoveryVaultPreview = (caseId: string) =>
  readinessRequest<DiscoveryVaultPreview>(`/api/discovery/${enc(caseId)}/vault-preview`);

export const apiImportVaultAssetsToCase = (
  caseId: string,
  assets: Array<{ assetKind: AssetKind; assetId: string }>
) =>
  readinessRequest<{ importedCount: number; discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/import-vault-assets`,
    { method: "POST", body: JSON.stringify({ assets }) }
  );

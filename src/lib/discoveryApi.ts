import { getSessionToken } from "./api";
import type { AssigneeMember, DiscoveryCaseRecord } from "../types/discovery";

const enc = (s: string) => encodeURIComponent(s);

async function discoveryRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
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

export const apiListDiscoveryCases = () =>
  discoveryRequest<{ cases: DiscoveryCaseRecord[] }>("/api/discovery");

export const apiGetDiscoveryCase = (caseId: string) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(`/api/discovery/${enc(caseId)}`);

export const apiCreateDiscoveryCase = (body: Record<string, unknown>) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>("/api/discovery", {
    method: "POST",
    body: JSON.stringify(body),
  });

export const apiUpdateDiscoveryCase = (caseId: string, body: Record<string, unknown>) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(`/api/discovery/${enc(caseId)}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });

export const apiDeleteDiscoveryCase = (caseId: string) =>
  discoveryRequest<{ ok: boolean }>(`/api/discovery/${enc(caseId)}`, {
    method: "DELETE",
  });

export const apiSaveDiscoveryKnownAsset = (
  caseId: string,
  body: Record<string, unknown>,
  assetId?: string
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    assetId
      ? `/api/discovery/${enc(caseId)}/known-assets/${enc(assetId)}`
      : `/api/discovery/${enc(caseId)}/known-assets`,
    { method: assetId ? "PUT" : "POST", body: JSON.stringify(body) }
  );

export const apiDeleteDiscoveryKnownAsset = (caseId: string, assetId: string) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/known-assets/${enc(assetId)}`,
    { method: "DELETE" }
  );

export const apiSaveDiscoveryPossibleAsset = (
  caseId: string,
  body: Record<string, unknown>,
  assetId?: string
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    assetId
      ? `/api/discovery/${enc(caseId)}/possible-assets/${enc(assetId)}`
      : `/api/discovery/${enc(caseId)}/possible-assets`,
    { method: assetId ? "PUT" : "POST", body: JSON.stringify(body) }
  );

export const apiDeleteDiscoveryPossibleAsset = (caseId: string, assetId: string) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/possible-assets/${enc(assetId)}`,
    { method: "DELETE" }
  );

// Uses XMLHttpRequest to emit real upload progress percentages (0-100)
export function apiUploadDiscoveryDoc(
  caseId: string,
  payload: {
    fileName: string;
    mimeType: string;
    fileBase64: string;
    category: string;
    notes?: string;
  },
    onProgress?: (pct: number) => void
  ): Promise<{
    discoveryCase: DiscoveryCaseRecord;
    uploadedDocumentId?: string;
    isDuplicateDocument?: boolean;
  }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/discovery/${enc(caseId)}/documents`, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", "application/json");
    const token = getSessionToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText || "{}") as Record<string, unknown>;
      } catch {
        // ignore parse error
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(
          data as unknown as {
            discoveryCase: DiscoveryCaseRecord;
            uploadedDocumentId?: string;
            isDuplicateDocument?: boolean;
          }
        );
      } else {
        reject(new Error(typeof data.error === "string" ? data.error : "Document upload failed."));
      }
    };

    xhr.onerror = () => reject(new Error("Network error while uploading document."));
    xhr.send(JSON.stringify(payload));
  });
}

export const apiDeleteDiscoveryDoc = (caseId: string, docId: string) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/documents/${enc(docId)}`,
    { method: "DELETE" }
  );

export async function apiFetchDiscoveryDocBlob(caseId: string, docId: string): Promise<Blob> {
  const token = getSessionToken();
  const res = await fetch(`/api/discovery/${enc(caseId)}/documents/${enc(docId)}/content`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error("Could not load document preview.");
  }
  return res.blob();
}

export async function apiScanDiscoveryDoc(
  caseId: string,
  docId: string,
  consentConfirmed: boolean
): Promise<{
  discoveryCase: DiscoveryCaseRecord;
  stats: {
    createdCount: number;
    duplicateCount: number;
    conflictCount: number;
    connectionsCount: number;
  };
}> {
  const token = getSessionToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(
    `/api/discovery/${enc(caseId)}/documents/${enc(docId)}/scan`,
    {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ consentConfirmed }),
    }
  );
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    const err = new Error(
      typeof data.error === "string" ? data.error : "AI document scan failed."
    ) as Error & { discoveryCase?: DiscoveryCaseRecord };
    if (data.discoveryCase) {
      err.discoveryCase = data.discoveryCase as DiscoveryCaseRecord;
    }
    throw err;
  }
  return data as unknown as {
    discoveryCase: DiscoveryCaseRecord;
    stats: {
      createdCount: number;
      duplicateCount: number;
      conflictCount: number;
      connectionsCount: number;
    };
  };
}

export const apiResolveDuplicateWarning = (caseId: string, warnId: string) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/duplicate-warnings/${enc(warnId)}/resolve`,
    { method: "POST" }
  );

// Phase 5: Smart Claim Assistant & AI Claim Guidance
export const apiGenerateClaimPlan = (
  caseId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ planId: string; discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/claim-plans`,
    { method: "POST", body: JSON.stringify(body) }
  );

export const apiUpdateClaimPlan = (
  caseId: string,
  planId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/claim-plans/${enc(planId)}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );

export const apiUpdateRoadmapTask = (
  caseId: string,
  planId: string,
  taskId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/claim-plans/${enc(planId)}/tasks/${enc(taskId)}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );

export const apiGenerateClaimLetter = (
  caseId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/claim-letters/generate`,
    { method: "POST", body: JSON.stringify(body) }
  );

export const apiUpdateClaimLetter = (
  caseId: string,
  letterId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/claim-letters/${enc(letterId)}`,
    { method: "PUT", body: JSON.stringify(body) }
  );

export const apiDeleteClaimLetter = (caseId: string, letterId: string) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/claim-letters/${enc(letterId)}`,
    { method: "DELETE" }
  );

export const apiAskClaimChat = (caseId: string, question: string) =>
  discoveryRequest<{ reply: string; discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/claim-chat`,
    { method: "POST", body: JSON.stringify({ question }) }
  );

// Phase 6: Claim Tracker, Collaboration & PDF Reports
export const apiListCaseAssignees = (caseId: string) =>
  discoveryRequest<{ assignees: AssigneeMember[] }>(
    `/api/discovery/${enc(caseId)}/assignees`
  );

export const apiCreateTrackedClaim = (
  caseId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ claimId: string; discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims`,
    { method: "POST", body: JSON.stringify(body) }
  );

export const apiUpdateTrackedClaim = (
  caseId: string,
  claimId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );

export const apiChangeTrackedClaimStatus = (
  caseId: string,
  claimId: string,
  body: { status: string; explanation?: string }
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}/status`,
    { method: "POST", body: JSON.stringify(body) }
  );

export const apiAddTrackedClaimTimeline = (
  caseId: string,
  claimId: string,
  body: { title: string; details?: string }
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}/timeline`,
    { method: "POST", body: JSON.stringify(body) }
  );

export const apiCreateClaimDocRequest = (
  caseId: string,
  claimId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ requestId: string; discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}/doc-requests`,
    { method: "POST", body: JSON.stringify(body) }
  );

export const apiUpdateClaimDocRequest = (
  caseId: string,
  claimId: string,
  reqId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}/doc-requests/${enc(reqId)}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );

export const apiCreateClaimTask = (
  caseId: string,
  claimId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ taskId: string; discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}/tasks`,
    { method: "POST", body: JSON.stringify(body) }
  );

export const apiUpdateClaimTask = (
  caseId: string,
  claimId: string,
  taskId: string,
  body: Record<string, unknown>
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}/tasks/${enc(taskId)}`,
    { method: "PATCH", body: JSON.stringify(body) }
  );

export const apiAddClaimComment = (
  caseId: string,
  claimId: string,
  content: string
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}/comments`,
    { method: "POST", body: JSON.stringify({ content }) }
  );

export const apiDeleteTrackedClaim = (
  caseId: string,
  claimId: string,
  confirmed: boolean
) =>
  discoveryRequest<{ discoveryCase: DiscoveryCaseRecord }>(
    `/api/discovery/${enc(caseId)}/tracked-claims/${enc(claimId)}`,
    { method: "DELETE", body: JSON.stringify({ confirmed }) }
  );

export async function apiDownloadCaseReportPdf(caseId: string): Promise<Blob> {
  const token = getSessionToken();
  const res = await fetch(`/api/discovery/${enc(caseId)}/report.pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error("Could not generate PDF report.");
  }
  return res.blob();
}

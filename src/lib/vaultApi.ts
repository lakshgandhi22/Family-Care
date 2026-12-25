import { getSessionToken } from "./api";
import type { AssetKind, VaultBundle, VaultDocCategory } from "../types/vault";

async function vaultRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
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
    throw new Error(typeof data.error === "string" ? data.error : "Vault request failed.");
  }
  return data as T;
}

const enc = (s: string) => encodeURIComponent(s);

export const apiGetVault = (familyId: string) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}`);

export const apiSaveVaultProfile = (familyId: string, body: Record<string, unknown>) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/profile`, {
    method: "PUT",
    body: JSON.stringify(body),
  });

export const apiSaveBank = (familyId: string, body: Record<string, unknown>, id?: string) =>
  vaultRequest<VaultBundle>(
    id ? `/api/vault/${enc(familyId)}/banks/${enc(id)}` : `/api/vault/${enc(familyId)}/banks`,
    { method: id ? "PUT" : "POST", body: JSON.stringify(body) }
  );

export const apiDeleteBank = (familyId: string, id: string) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/banks/${enc(id)}`, { method: "DELETE" });

export const apiSaveInsurance = (familyId: string, body: Record<string, unknown>, id?: string) =>
  vaultRequest<VaultBundle>(
    id ? `/api/vault/${enc(familyId)}/insurance/${enc(id)}` : `/api/vault/${enc(familyId)}/insurance`,
    { method: id ? "PUT" : "POST", body: JSON.stringify(body) }
  );

export const apiDeleteInsurance = (familyId: string, id: string) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/insurance/${enc(id)}`, { method: "DELETE" });

export const apiSaveInvestment = (familyId: string, body: Record<string, unknown>, id?: string) =>
  vaultRequest<VaultBundle>(
    id ? `/api/vault/${enc(familyId)}/investments/${enc(id)}` : `/api/vault/${enc(familyId)}/investments`,
    { method: id ? "PUT" : "POST", body: JSON.stringify(body) }
  );

export const apiDeleteInvestment = (familyId: string, id: string) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/investments/${enc(id)}`, { method: "DELETE" });

export const apiSaveProperty = (familyId: string, body: Record<string, unknown>, id?: string) =>
  vaultRequest<VaultBundle>(
    id ? `/api/vault/${enc(familyId)}/properties/${enc(id)}` : `/api/vault/${enc(familyId)}/properties`,
    { method: id ? "PUT" : "POST", body: JSON.stringify(body) }
  );

export const apiDeleteProperty = (familyId: string, id: string) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/properties/${enc(id)}`, { method: "DELETE" });

export const apiAddNominee = (familyId: string, body: Record<string, unknown>) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/nominees`, {
    method: "POST",
    body: JSON.stringify(body),
  });

export const apiUpdateNominee = (familyId: string, id: string, body: Record<string, unknown>) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/nominees/${enc(id)}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });

export const apiDeleteNominee = (familyId: string, id: string) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/nominees/${enc(id)}`, { method: "DELETE" });

export const apiAddNomineeMapping = (familyId: string, body: Record<string, unknown>) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/nominee-mappings`, {
    method: "POST",
    body: JSON.stringify(body),
  });

export const apiUpdateNomineeMapping = (familyId: string, id: string, body: Record<string, unknown>) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/nominee-mappings/${enc(id)}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });

export const apiDeleteNomineeMapping = (familyId: string, id: string) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/nominee-mappings/${enc(id)}`, { method: "DELETE" });

export const apiUploadVaultDoc = (
  familyId: string,
  payload: {
    fileName: string;
    mimeType: string;
    fileBase64: string;
    docCategory: VaultDocCategory;
    linkedAssetKind: "none" | AssetKind;
    linkedAssetId?: string;
    linkedAssetLabel?: string;
    notes?: string;
    expiryDate?: string;
  }
) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/documents`, {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const apiDeleteVaultDoc = (familyId: string, docId: string) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/documents/${enc(docId)}`, {
    method: "DELETE",
  });

export async function apiFetchDocumentBlob(familyId: string, docId: string): Promise<Blob> {
  const token = getSessionToken();
  const res = await fetch(`/api/vault/${enc(familyId)}/documents/${enc(docId)}/content`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error("Could not load document preview.");
  }
  return res.blob();
}

export const apiSaveInstructions = (familyId: string, body: Record<string, unknown>) =>
  vaultRequest<VaultBundle>(`/api/vault/${enc(familyId)}/instructions`, {
    method: "PUT",
    body: JSON.stringify(body),
  });

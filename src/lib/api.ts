import type {
  AccountType,
  ClaimCase,
  ExternalDeliveryStatus,
  FamilySummary,
  MemberPermissions,
  MemberRole,
  NotificationPreferences,
  NotificationRecord,
  PendingInviteSummary,
  PreviewDelivery,
  SessionUser,
} from "../types";

// Session token is held strictly in JS memory (never written to localStorage/sessionStorage).
let memoryToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memoryToken = token;
}

export function getSessionToken(): string | null {
  return memoryToken;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }

  if (!response.ok) {
    const msg = typeof data.error === "string" ? data.error : "Request failed. Please try again.";
    throw new Error(msg);
  }
  return data as T;
}

// ---------- AUTH ----------

export async function apiSignup(payload: {
  fullName: string;
  email: string;
  mobileNumber: string;
  password: string;
  confirmPassword: string;
  country: string;
  preferredLanguage: string;
  accountType: AccountType;
}): Promise<{ token: string; user: SessionUser; previewDelivery?: PreviewDelivery }> {
  const res = await apiRequest<{
    token: string;
    user: SessionUser;
    previewDelivery?: PreviewDelivery;
  }>("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setSessionToken(res.token);
  return res;
}

export async function apiLogin(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: SessionUser }> {
  const res = await apiRequest<{ token: string; user: SessionUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setSessionToken(res.token);
  return res;
}

export async function apiLogout(): Promise<void> {
  try {
    if (memoryToken) {
      await apiRequest("/api/auth/logout", { method: "POST" });
    }
  } finally {
    setSessionToken(null);
  }
}

export async function apiMe(): Promise<{
  user: SessionUser;
  unreadNotifications: number;
  pendingInvites: PendingInviteSummary[];
}> {
  return apiRequest("/api/auth/me");
}

export async function apiUpdateProfile(payload: {
  fullName?: string;
  mobileNumber?: string;
  country?: string;
  preferredLanguage?: string;
  accountType?: AccountType;
}): Promise<{ user: SessionUser }> {
  return apiRequest("/api/auth/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function apiRequestEmailVerification(): Promise<{
  message: string;
  previewCode?: string;
  previewNote?: string;
}> {
  return apiRequest("/api/auth/request-email-verification", { method: "POST" });
}

export async function apiVerifyEmail(code: string): Promise<{ user: SessionUser }> {
  return apiRequest("/api/auth/verify-email", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export async function apiRequestOtp(): Promise<{
  message: string;
  previewCode?: string;
  previewNote?: string;
}> {
  return apiRequest("/api/auth/request-otp", { method: "POST" });
}

export async function apiVerifyOtp(code: string): Promise<{ user: SessionUser }> {
  return apiRequest("/api/auth/verify-otp", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export async function apiForgotPassword(email: string): Promise<{
  message: string;
  previewCode?: string;
  previewNote?: string;
}> {
  return apiRequest("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function apiResetPassword(payload: {
  email: string;
  code: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ message: string }> {
  return apiRequest("/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------- FAMILIES ----------

export async function apiListFamilies(): Promise<{
  families: FamilySummary[];
  pendingInvites: PendingInviteSummary[];
}> {
  return apiRequest("/api/families");
}

export async function apiCreateFamily(payload: {
  familyName: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyNotes?: string;
}): Promise<{ familySummary: FamilySummary }> {
  return apiRequest("/api/families", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function apiUpdateFamily(
  familyId: string,
  payload: {
    familyName?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    emergencyNotes?: string;
  }
): Promise<{ familySummary: FamilySummary }> {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function apiInviteMember(
  familyId: string,
  payload: {
    fullName: string;
    email: string;
    mobileNumber?: string;
    relationship: AccountType;
    role: MemberRole;
    permissions?: Partial<MemberPermissions>;
  }
): Promise<{ inviteCode: string; familySummary: FamilySummary }> {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}/invitations`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function apiRespondInvite(
  codeOrId: string,
  decision: "accept" | "reject"
): Promise<{ ok: boolean; decision: string; familyId: string; familySummary: FamilySummary | null }> {
  return apiRequest(`/api/invitations/${encodeURIComponent(codeOrId)}/respond`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
}

export async function apiUpdateMemberPermissions(
  familyId: string,
  memberId: string,
  payload: { role: MemberRole; permissions: MemberPermissions }
): Promise<{ familySummary: FamilySummary }> {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/members/${encodeURIComponent(memberId)}/permissions`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

// ---------- VAULT ASSETS ----------

export async function apiAddAsset(
  familyId: string,
  payload: {
    category: string;
    institution: string;
    referenceNumber: string;
    nomineeName: string;
    nomineeRelation: string;
    documentNote: string;
  }
): Promise<{ familySummary: FamilySummary }> {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}/assets`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function apiDeleteAsset(
  familyId: string,
  assetId: string
): Promise<{ familySummary: FamilySummary }> {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/assets/${encodeURIComponent(assetId)}`,
    { method: "DELETE" }
  );
}

// ---------- EMERGENCY ACCESS ----------

export async function apiSubmitEmergencyRequest(
  familyId: string,
  payload: {
    reason: "Passing" | "Incapacity";
    incidentDate: string;
    narrative: string;
    identityVerificationType: string;
    identityDocLast4: string;
    identityDeclarationAccepted: boolean;
    evidenceItems: Array<{
      fileName: string;
      fileType: string;
      sizeLabel: string;
      note: string;
    }>;
  }
): Promise<{ familySummary: FamilySummary }> {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}/emergency-requests`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function apiReviewEmergencyRequest(
  familyId: string,
  requestId: string,
  payload: { decision: "Under Review" | "Approved" | "Rejected"; reviewerNotes: string }
): Promise<{ familySummary: FamilySummary }> {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/emergency-requests/${encodeURIComponent(requestId)}/review`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

// ---------- NOTIFICATIONS ----------

export async function apiListNotifications(): Promise<{
  notifications: NotificationRecord[];
  externalDelivery?: ExternalDeliveryStatus;
}> {
  return apiRequest("/api/notifications");
}

export async function apiMarkNotificationRead(id: string): Promise<void> {
  await apiRequest(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "POST" });
}

export async function apiMarkAllNotificationsRead(): Promise<void> {
  await apiRequest("/api/notifications/read-all", { method: "POST" });
}

export async function apiDismissNotification(id: string): Promise<void> {
  await apiRequest(`/api/notifications/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function apiGetNotificationPreferences(): Promise<{
  preferences: NotificationPreferences;
  externalDelivery: ExternalDeliveryStatus;
}> {
  return apiRequest("/api/notifications/preferences");
}

export async function apiUpdateNotificationPreferences(
  prefs: Partial<
    Pick<
      NotificationPreferences,
      | "claimStatusChanges"
      | "documentRequests"
      | "taskAssignments"
      | "dueReminders"
      | "familyActivity"
    >
  >
): Promise<{
  preferences: NotificationPreferences;
  externalDelivery: ExternalDeliveryStatus;
}> {
  return apiRequest("/api/notifications/preferences", {
    method: "PUT",
    body: JSON.stringify(prefs),
  });
}

// ---------- CLAIM CASES ----------

export async function apiListClaims(): Promise<{ claimCases: ClaimCase[] }> {
  return apiRequest("/api/claims");
}

export async function apiCreateClaim(payload: {
  deceasedName: string;
  dateOfPassing: string;
  relationship: string;
  notes: string;
}): Promise<{ claimCase: ClaimCase }> {
  return apiRequest("/api/claims", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function apiUpdateClaim(
  caseId: string,
  payload: Partial<Pick<ClaimCase, "notes" | "documents" | "assets">>
): Promise<{ claimCase: ClaimCase }> {
  return apiRequest(`/api/claims/${encodeURIComponent(caseId)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function apiDeleteClaim(caseId: string): Promise<void> {
  await apiRequest(`/api/claims/${encodeURIComponent(caseId)}`, { method: "DELETE" });
}

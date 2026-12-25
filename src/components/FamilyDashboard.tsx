import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Eye,
  EyeOff,
  FileSearch,
  FolderLock,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { FINANCIAL_CATEGORIES } from "../data/content";
import {
  apiAddAsset,
  apiCreateFamily,
  apiDeleteAsset,
  apiDismissNotification,
  apiGetNotificationPreferences,
  apiInviteMember,
  apiListFamilies,
  apiListNotifications,
  apiMarkAllNotificationsRead,
  apiMarkNotificationRead,
  apiRespondInvite,
  apiReviewEmergencyRequest,
  apiSubmitEmergencyRequest,
  apiUpdateFamily,
  apiUpdateMemberPermissions,
  apiUpdateNotificationPreferences,
  apiUpdateProfile,
} from "../lib/api";
import { formatReadableDate } from "../lib/storage";
import { apiGetReadiness } from "../lib/readinessApi";
import type { ReadinessBundle } from "../types/readiness";
import { MyFinancialVault, type VaultSubTab } from "./MyFinancialVault";
import { DeceasedAssetDiscovery } from "./DeceasedAssetDiscovery";
import { ReadinessCentre, type ReadinessTab } from "./ReadinessCentre";
import type {
  AccountType,
  AuthMode,
  ExternalDeliveryStatus,
  FamilyMemberRecord,
  FamilySummary,
  FinancialCategory,
  MemberPermissions,
  MemberRole,
  NotificationPreferences,
  NotificationRecord,
  PendingInviteSummary,
  SessionUser,
} from "../types";

export type DashboardSection =
  | "overview"
  | "readiness"
  | "vault"
  | "discovery"
  | "members"
  | "permissions"
  | "assets"
  | "emergency"
  | "notifications"
  | "audit"
  | "profile";

interface FamilyDashboardProps {
  user: SessionUser;
  requestedSection?: DashboardSection | null;
  pendingInviteCode?: string | null;
  onClearPendingInvite: () => void;
  onClearRequestedSection: () => void;
  onOpenClaimCases: () => void;
  onOpenVerify: (mode: AuthMode) => void;
  onUserUpdated: (user: SessionUser) => void;
  onUnreadCountChange: (count: number) => void;
  onLogout: () => void;
}

const RELATIONSHIPS: AccountType[] = [
  "Spouse",
  "Son / Daughter",
  "Parent",
  "Sibling",
  "Other Trusted Family Member",
];

const ASSIGNABLE_ROLES: MemberRole[] = [
  "Authorized Family Member",
  "Viewer",
  "Claim Coordinator",
];

const PERMISSION_LABELS: Array<{ key: keyof MemberPermissions; label: string; help: string }> = [
  { key: "canViewAssets", label: "View assets", help: "See recorded institutions and masked references." },
  { key: "canEditAssets", label: "Manage assets", help: "Add or remove family financial records." },
  { key: "canManageMembers", label: "Invite members", help: "Send invitations to trusted relatives." },
  { key: "canManageClaims", label: "Coordinate claims", help: "Handle claim checklists and assigned tasks." },
  { key: "canReviewEmergency", label: "Review emergency requests", help: "Review evidence and approve controlled access." },
];

export function FamilyDashboard({
  user,
  requestedSection,
  pendingInviteCode,
  onClearPendingInvite,
  onClearRequestedSection,
  onOpenClaimCases,
  onOpenVerify,
  onUserUpdated,
  onUnreadCountChange,
  onLogout,
}: FamilyDashboardProps) {
  const [section, setSection] = useState<DashboardSection>("overview");
  const [loading, setLoading] = useState(true);
  const [families, setFamilies] = useState<FamilySummary[]>([]);
  const [activeFamilyId, setActiveFamilyId] = useState<string | null>(null);
  const [pendingInvites, setPendingInvites] = useState<PendingInviteSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [bannerError, setBannerError] = useState("");
  const [bannerSuccess, setBannerSuccess] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [requestedReadinessTab, setRequestedReadinessTab] = useState<ReadinessTab | undefined>(undefined);
  const [requestedVaultTab, setRequestedVaultTab] = useState<VaultSubTab | undefined>(undefined);
  const [overviewReadiness, setOverviewReadiness] = useState<ReadinessBundle | null>(null);

  // Create Family form
  const [newFamilyName, setNewFamilyName] = useState(`${user.fullName}'s Family`);
  const [newEmName, setNewEmName] = useState("");
  const [newEmPhone, setNewEmPhone] = useState("");
  const [newEmNotes, setNewEmNotes] = useState("");
  const [manualInviteCode, setManualInviteCode] = useState(pendingInviteCode || "");

  // Edit emergency contact
  const [editingEmergencyContact, setEditingEmergencyContact] = useState(false);
  const [editEmName, setEditEmName] = useState("");
  const [editEmPhone, setEditEmPhone] = useState("");
  const [editEmNotes, setEditEmNotes] = useState("");

  // Invite member form
  const [invName, setInvName] = useState("");
  const [invEmail, setInvEmail] = useState("");
  const [invMobile, setInvMobile] = useState("");
  const [invRel, setInvRel] = useState<AccountType>("Spouse");
  const [invRole, setInvRole] = useState<MemberRole>("Authorized Family Member");
  const [lastCreatedInvite, setLastCreatedInvite] = useState<string | null>(null);

  // Asset form
  const [showAssetForm, setShowAssetForm] = useState(false);
  const [astCategory, setAstCategory] = useState<FinancialCategory>("Bank Accounts");
  const [astInstitution, setAstInstitution] = useState("");
  const [astRef, setAstRef] = useState("");
  const [astNominee, setAstNominee] = useState("");
  const [astNomRel, setAstNomRel] = useState("");
  const [astDocNote, setAstDocNote] = useState("");
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  // Emergency request form
  const [emReason, setEmReason] = useState<"Passing" | "Incapacity">("Passing");
  const [emDate, setEmDate] = useState("");
  const [emNarrative, setEmNarrative] = useState("");
  const [emIdType, setEmIdType] = useState("Government Photo ID");
  const [emIdLast4, setEmIdLast4] = useState("");
  const [emDeclaration, setEmDeclaration] = useState(false);
  const [emEvidenceFile, setEmEvidenceFile] = useState<File | null>(null);
  const [emEvidenceNote, setEmEvidenceNote] = useState("");
  const [reviewNotesMap, setReviewNotesMap] = useState<Record<string, string>>({});

  // Audit filter
  const [auditFilter, setAuditFilter] = useState<string>("all");

  // Notifications Center (Phase 6)
  const [notifFilter, setNotifFilter] = useState<"all" | "unread" | "claims">("all");
  const [showNotifPrefs, setShowNotifPrefs] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences | null>(null);
  const [externalDelivery, setExternalDelivery] = useState<ExternalDeliveryStatus>({
    smtpConfigured: false,
    smsConfigured: false,
    notice:
      "In-app notifications are active. External email (SMTP) and SMS delivery are not configured — no external messages are sent.",
  });

  // Profile form
  const [profName, setProfName] = useState(user.fullName);
  const [profMobile, setProfMobile] = useState(user.mobileNumber);
  const [profCountry, setProfCountry] = useState(user.country);
  const [profLang, setProfLang] = useState(user.preferredLanguage);

  const loadData = useCallback(async () => {
    setLoading(true);
    setBannerError("");
    try {
      const [famRes, notifRes, prefRes] = await Promise.all([
        apiListFamilies(),
        apiListNotifications(),
        apiGetNotificationPreferences(),
      ]);
      setFamilies(famRes.families);
      setPendingInvites(famRes.pendingInvites);
      setNotifications(notifRes.notifications);
      if (notifRes.externalDelivery) setExternalDelivery(notifRes.externalDelivery);
      setNotifPrefs(prefRes.preferences);
      onUnreadCountChange(notifRes.notifications.filter((n) => !n.read).length);
      setActiveFamilyId((prev) =>
        prev && famRes.families.some((f) => f.family.id === prev)
          ? prev
          : famRes.families[0]?.family.id ?? null
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not load family data.");
    } finally {
      setLoading(false);
    }
  }, [onUnreadCountChange]);

  const refreshFamiliesSilently = useCallback(async () => {
    try {
      const [famRes, notifRes] = await Promise.all([
        apiListFamilies(),
        apiListNotifications(),
      ]);
      setFamilies(famRes.families);
      setPendingInvites(famRes.pendingInvites);
      setNotifications(notifRes.notifications);
      onUnreadCountChange(notifRes.notifications.filter((n) => !n.read).length);
    } catch {
      // Keep current view state if background refresh fails
    }
  }, [onUnreadCountChange]);

  const loadOverviewReadiness = useCallback(async (fid: string | null) => {
    if (!fid) {
      setOverviewReadiness(null);
      return;
    }
    try {
      const bundle = await apiGetReadiness(fid);
      setOverviewReadiness(bundle);
    } catch {
      setOverviewReadiness(null);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    void loadOverviewReadiness(activeFamilyId);
  }, [activeFamilyId, loadOverviewReadiness]);

  useEffect(() => {
    if (requestedSection) {
      setSection(requestedSection);
      onClearRequestedSection();
    }
  }, [requestedSection, onClearRequestedSection]);

  const active = families.find((f) => f.family.id === activeFamilyId) ?? null;

  const replaceSummary = (summary: FamilySummary) => {
    setFamilies((prev) => {
      const idx = prev.findIndex((f) => f.family.id === summary.family.id);
      if (idx >= 0) {
        const clone = [...prev];
        clone[idx] = summary;
        return clone;
      }
      return [summary, ...prev];
    });
    setActiveFamilyId(summary.family.id);
  };

  const showSuccess = (msg: string) => {
    setBannerError("");
    setBannerSuccess(msg);
  };

  const handleCreateFamily = async (event: React.FormEvent) => {
    event.preventDefault();
    setBannerError("");
    setBannerSuccess("");
    try {
      const res = await apiCreateFamily({
        familyName: newFamilyName,
        emergencyContactName: newEmName,
        emergencyContactPhone: newEmPhone,
        emergencyNotes: newEmNotes,
      });
      replaceSummary(res.familySummary);
      showSuccess(`Family group "${res.familySummary.family.familyName}" created.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not create family group.");
    }
  };

  const handleRespondInvite = async (codeOrId: string, decision: "accept" | "reject") => {
    setBannerError("");
    setBannerSuccess("");
    try {
      const res = await apiRespondInvite(codeOrId, decision);
      if (res.familySummary) {
        replaceSummary(res.familySummary);
      }
      setManualInviteCode("");
      onClearPendingInvite();
      await loadData();
      showSuccess(
        decision === "accept"
          ? "Invitation accepted. You are now a member of the family group."
          : "Invitation declined."
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not respond to invitation.");
    }
  };

  const handleInviteMember = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    setBannerError("");
    setBannerSuccess("");
    setLastCreatedInvite(null);
    try {
      const res = await apiInviteMember(active.family.id, {
        fullName: invName,
        email: invEmail,
        mobileNumber: invMobile,
        relationship: invRel,
        role: invRole,
      });
      replaceSummary(res.familySummary);
      const link = `${window.location.origin}/?invite=${res.inviteCode}`;
      setLastCreatedInvite(link);
      setInvName("");
      setInvEmail("");
      setInvMobile("");
      showSuccess("Invitation recorded. Share the invitation link below with your family member.");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not send invitation.");
    }
  };

  const handleCopyLink = (text: string, id: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedCode(id);
    window.setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleUpdateEmergencyContact = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    try {
      const res = await apiUpdateFamily(active.family.id, {
        emergencyContactName: editEmName,
        emergencyContactPhone: editEmPhone,
        emergencyNotes: editEmNotes,
      });
      replaceSummary(res.familySummary);
      setEditingEmergencyContact(false);
      showSuccess("Emergency contact details updated.");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not update details.");
    }
  };

  const handlePermissionToggle = async (
    member: FamilyMemberRecord,
    nextRole: MemberRole,
    nextPerms: MemberPermissions
  ) => {
    if (!active) return;
    setBannerError("");
    try {
      const res = await apiUpdateMemberPermissions(active.family.id, member.id, {
        role: nextRole,
        permissions: nextPerms,
      });
      replaceSummary(res.familySummary);
      showSuccess(`Updated permissions for ${member.fullName}.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not update permissions.");
    }
  };

  const handleAddAsset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    setBannerError("");
    try {
      const res = await apiAddAsset(active.family.id, {
        category: astCategory,
        institution: astInstitution,
        referenceNumber: astRef,
        nomineeName: astNominee,
        nomineeRelation: astNomRel,
        documentNote: astDocNote,
      });
      replaceSummary(res.familySummary);
      setAstInstitution("");
      setAstRef("");
      setAstNominee("");
      setAstNomRel("");
      setAstDocNote("");
      setShowAssetForm(false);
      showSuccess("Financial asset record saved.");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not save asset.");
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    if (!active) return;
    try {
      const res = await apiDeleteAsset(active.family.id, assetId);
      replaceSummary(res.familySummary);
      showSuccess("Asset record removed.");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not remove asset.");
    }
  };

  const handleSubmitEmergency = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    setBannerError("");
    const evidenceItems = emEvidenceFile
      ? [
          {
            fileName: emEvidenceFile.name,
            fileType: emEvidenceFile.type || "document",
            sizeLabel: `${Math.max(1, Math.round(emEvidenceFile.size / 1024))} KB`,
            note: emEvidenceNote.trim(),
          },
        ]
      : emEvidenceNote.trim()
      ? [
          {
            fileName: "Evidence summary statement",
            fileType: "text/plain",
            sizeLabel: "Note",
            note: emEvidenceNote.trim(),
          },
        ]
      : [];

    try {
      const res = await apiSubmitEmergencyRequest(active.family.id, {
        reason: emReason,
        incidentDate: emDate,
        narrative: emNarrative,
        identityVerificationType: emIdType,
        identityDocLast4: emIdLast4,
        identityDeclarationAccepted: emDeclaration,
        evidenceItems,
      });
      replaceSummary(res.familySummary);
      setEmDate("");
      setEmNarrative("");
      setEmIdLast4("");
      setEmDeclaration(false);
      setEmEvidenceFile(null);
      setEmEvidenceNote("");
      showSuccess(
        "Emergency access request submitted. The financial vault remains locked until reviewed and approved by an authorized person."
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not submit request.");
    }
  };

  const handleReviewEmergency = async (
    requestId: string,
    decision: "Under Review" | "Approved" | "Rejected"
  ) => {
    if (!active) return;
    setBannerError("");
    try {
      const res = await apiReviewEmergencyRequest(active.family.id, requestId, {
        decision,
        reviewerNotes: reviewNotesMap[requestId] || "",
      });
      replaceSummary(res.familySummary);
      showSuccess(`Emergency request marked as "${decision}".`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not update request.");
    }
  };

  const handleMarkRead = async (id: string) => {
    await apiMarkNotificationRead(id);
    const updated = notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
    setNotifications(updated);
    onUnreadCountChange(updated.filter((n) => !n.read).length);
  };

  const handleMarkAllRead = async () => {
    await apiMarkAllNotificationsRead();
    const updated = notifications.map((n) => ({ ...n, read: true }));
    setNotifications(updated);
    onUnreadCountChange(0);
  };

  const handleDismissNotification = async (id: string) => {
    try {
      await apiDismissNotification(id);
      const updated = notifications.filter((n) => n.id !== id);
      setNotifications(updated);
      onUnreadCountChange(updated.filter((n) => !n.read).length);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not dismiss notification.");
    }
  };

  const handleToggleNotifPref = async (
    key:
      | "claimStatusChanges"
      | "documentRequests"
      | "taskAssignments"
      | "dueReminders"
      | "familyActivity"
  ) => {
    if (!notifPrefs) return;
    try {
      const res = await apiUpdateNotificationPreferences({ [key]: !notifPrefs[key] });
      setNotifPrefs(res.preferences);
      setExternalDelivery(res.externalDelivery);
      showSuccess("Notification preferences saved.");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not save notification preferences.");
    }
  };

  const handleUpdateProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setBannerError("");
    try {
      const res = await apiUpdateProfile({
        fullName: profName,
        mobileNumber: profMobile,
        country: profCountry,
        preferredLanguage: profLang,
      });
      onUserUpdated(res.user);
      showSuccess("Account profile updated.");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Could not update profile.");
    }
  };

  if (loading) {
    return (
      <main className="min-h-[calc(100vh-68px)] bg-[#FAF8F4] flex items-center justify-center p-8">
        <p className="text-[15px] text-[#5B6963]">Loading your family dashboard...</p>
      </main>
    );
  }

  // First-time onboarding when user has no family yet
  if (!active) {
    return (
      <main className="min-h-[calc(100vh-68px)] bg-[#FAF8F4] py-12 px-6">
        <div className="mx-auto max-w-[820px] space-y-8">
          <div>
            <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">
              Phase 1 · Family Setup
            </p>
            <h1 className="mt-2 font-serif text-[38px] font-semibold leading-tight text-[#14201C]">
              Welcome, {user.fullName}
            </h1>
            <p className="mt-2 text-[15px] text-[#384540]">
              Create a new family group as the Primary Account Holder, or accept an invitation sent to <strong>{user.email}</strong>.
            </p>
          </div>

          {bannerError && (
            <p className="rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-4 py-3 text-[14px] text-[#7D2929]">
              {bannerError}
            </p>
          )}
          {bannerSuccess && (
            <p className="rounded-lg border border-[#D4E2DA] bg-[#F3F7F5] px-4 py-3 text-[14px] text-[#163C2E]">
              {bannerSuccess}
            </p>
          )}

          {/* Pending Invitations Matching Email */}
          {pendingInvites.length > 0 && (
            <section className="rounded-2xl border border-[#163C2E]/30 bg-[#F3F7F5] p-6 space-y-4">
              <h2 className="font-serif text-[26px] font-semibold text-[#163C2E]">
                Pending Family Invitations
              </h2>
              {pendingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-[#D4E2DA] bg-white p-5"
                >
                  <div>
                    <p className="font-semibold text-[#14201C]">{inv.familyName}</p>
                    <p className="text-[13.5px] text-[#5B6963]">
                      Relationship: {inv.relationship} · Role: {inv.role}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleRespondInvite(inv.inviteCode || inv.id, "accept")}
                      className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondInvite(inv.inviteCode || inv.id, "reject")}
                      className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13px] font-medium text-[#384540] hover:bg-[#F2EEE6] cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* Create Family Group */}
          <form
            onSubmit={handleCreateFamily}
            className="rounded-2xl border border-[#E0DAD0] bg-white p-8 space-y-5"
          >
            <h2 className="font-serif text-[28px] font-semibold text-[#14201C]">
              Create a Family Group
            </h2>
            <div>
              <label htmlFor="cf-name" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                Family Group Name
              </label>
              <input
                id="cf-name"
                type="text"
                required
                value={newFamilyName}
                onChange={(e) => setNewFamilyName(e.target.value)}
                placeholder="e.g., Mehta Family Vault"
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[15px] focus:border-[#163C2E] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="cf-em-name" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                  Primary Emergency Contact
                </label>
                <input
                  id="cf-em-name"
                  type="text"
                  value={newEmName}
                  onChange={(e) => setNewEmName(e.target.value)}
                  placeholder="Spouse or trusted relative"
                  className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[15px]"
                />
              </div>
              <div>
                <label htmlFor="cf-em-phone" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                  Emergency Contact Phone
                </label>
                <input
                  id="cf-em-phone"
                  type="tel"
                  value={newEmPhone}
                  onChange={(e) => setNewEmPhone(e.target.value)}
                  placeholder="+91 ..."
                  className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[15px]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="cf-em-notes" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                Emergency Instructions (Optional)
              </label>
              <textarea
                id="cf-em-notes"
                rows={3}
                value={newEmNotes}
                onChange={(e) => setNewEmNotes(e.target.value)}
                placeholder="Where physical folders or certified identity documents are kept (never store passwords or PINs)."
                className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[15px]"
              />
            </div>

            <button
              type="submit"
              className="rounded-lg bg-[#163C2E] px-7 py-3 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
            >
              Create Family Group
            </button>
          </form>

          {/* Enter Invite Code */}
          <div className="rounded-2xl border border-[#E0DAD0] bg-white p-7 space-y-4">
            <h3 className="font-serif text-[23px] font-semibold text-[#14201C]">
              Have an Invitation Code?
            </h3>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={manualInviteCode}
                onChange={(e) => setManualInviteCode(e.target.value)}
                placeholder="Paste invitation code from link"
                className="flex-1 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-[14.5px]"
              />
              <button
                type="button"
                disabled={!manualInviteCode.trim()}
                onClick={() => handleRespondInvite(manualInviteCode.trim(), "accept")}
                className="rounded-lg border border-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] disabled:opacity-50 cursor-pointer"
              >
                Accept Invite
              </button>
              <button
                type="button"
                onClick={onOpenClaimCases}
                className="rounded-lg border border-[#D6CFC2] px-5 py-2.5 text-[14px] font-medium text-[#384540] hover:bg-[#F2EEE6] cursor-pointer"
              >
                Go to Claim Cases
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const unreadCount = notifications.filter((n) => !n.read).length;
  const isPrimary = active.myMembership.role === "Primary Account Holder";
  const canManageMembers = isPrimary || active.myMembership.permissions.canManageMembers;
  const canEditAssets = isPrimary || active.myMembership.permissions.canEditAssets;
  const canReviewEmergency = isPrimary || active.myMembership.permissions.canReviewEmergency;

  const filteredLogs =
    auditFilter === "all"
      ? active.auditLogs
      : active.auditLogs.filter((l) => l.category === auditFilter);

  const navItems: Array<{
    id: DashboardSection;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "readiness", label: "Readiness & Nominees", icon: ShieldCheck },
    { id: "vault", label: "My Financial Vault", icon: FolderLock },
    { id: "discovery", label: "Find and Claim Deceased Person's Assets", icon: Search },
    {
      id: "members",
      label: "Family Members",
      icon: Users,
      badge: active.metrics.pendingInvitations || undefined,
    },
    { id: "permissions", label: "Access & Permissions", icon: KeyRound },
    { id: "assets", label: "Financial Assets", icon: Landmark },
    {
      id: "emergency",
      label: "Emergency Access",
      icon: ShieldAlert,
      badge: active.metrics.openEmergencyRequests || undefined,
    },
    {
      id: "notifications",
      label: "Notifications",
      icon: Bell,
      badge: unreadCount || undefined,
    },
    { id: "audit", label: "Audit Trail", icon: ClipboardList },
    { id: "profile", label: "Account & Profile", icon: UserCheck },
  ];

  return (
    <div className="min-h-[calc(100vh-68px)] bg-[#FAF8F4] flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full lg:w-[272px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#E0DAD0] bg-[#F2EEE6]/60 px-4 py-6 flex flex-col justify-between">
        <div>
          <div className="px-3 pb-5 border-b border-[#E0DAD0]">
            <p className="text-[11px] font-semibold tracking-[0.12em] uppercase text-[#5B6963]">
              Active Family
            </p>
            <p className="mt-1 font-serif text-[22px] font-semibold text-[#163C2E] truncate">
              {active.family.familyName}
            </p>
            <p className="mt-0.5 text-[12.5px] text-[#5B6963]">
              {active.myMembership.role}
            </p>
            {families.length > 1 && (
              <select
                value={active.family.id}
                onChange={(e) => setActiveFamilyId(e.target.value)}
                className="mt-3 w-full rounded-md border border-[#D6CFC2] bg-white px-2.5 py-1.5 text-[13px]"
              >
                {families.map((f) => (
                  <option key={f.family.id} value={f.family.id}>
                    {f.family.familyName}
                  </option>
                ))}
              </select>
            )}
          </div>

          <nav className="mt-4 flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              const selected = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setBannerError("");
                    setBannerSuccess("");
                    setSection(item.id);
                    if (item.id === "overview" || item.id === "audit") {
                      void refreshFamiliesSilently();
                      if (item.id === "overview" && activeFamilyId) {
                        void loadOverviewReadiness(activeFamilyId);
                      }
                    }
                  }}
                  className={`flex items-center justify-between gap-2.5 rounded-lg px-3.5 py-2.5 text-[13.5px] font-medium whitespace-nowrap lg:whitespace-normal text-left shrink-0 transition-colors cursor-pointer ${
                    selected
                      ? "bg-[#163C2E] text-[#FAF8F4]"
                      : "text-[#384540] hover:bg-[#E7E1D5]/60 hover:text-[#163C2E]"
                  }`}
                >
                  <span className="flex items-start lg:items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0 lg:mt-0" strokeWidth={1.7} />
                    <span className="leading-snug">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        selected ? "text-[#D8C7A0]" : "text-[#163C2E] font-semibold"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={onOpenClaimCases}
              className="mt-1 lg:mt-4 lg:border-t lg:border-[#E0DAD0] lg:pt-4 flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-[13.5px] font-medium text-[#163C2E] hover:bg-[#E7E1D5]/60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSearch className="h-4 w-4 shrink-0" strokeWidth={1.7} />
              <span>Claim Cases</span>
            </button>
          </nav>
        </div>

        <div className="hidden lg:block pt-5 mt-6 border-t border-[#E0DAD0] px-3">
          <p className="text-[13px] font-semibold text-[#14201C] truncate">{user.fullName}</p>
          <p className="text-[12px] text-[#5B6963] truncate">
            {user.emailVerified ? "Email verified" : "Email unverified"} ·{" "}
            {user.phoneVerified ? "OTP verified" : "OTP pending"}
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-[#5B6963] hover:text-[#163C2E] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 px-6 py-8 lg:px-10 lg:py-10 max-w-[1100px] w-full">
        {bannerError && (
          <div className="mb-6 flex items-start gap-2.5 rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-4 py-3 text-[14px] text-[#7D2929]">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{bannerError}</span>
          </div>
        )}
        {bannerSuccess && (
          <div className="mb-6 flex items-start gap-2.5 rounded-lg border border-[#D4E2DA] bg-[#F3F7F5] px-4 py-3 text-[14px] text-[#163C2E]">
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
        )}

        {/* Verification Reminder Strip */}
        {(!user.emailVerified || !user.phoneVerified) && section === "overview" && (
          <div className="mb-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-[#E2D5B8] bg-[#FCF9F2] p-5">
            <div>
              <p className="text-[14px] font-semibold text-[#14201C]">
                Complete account verification
              </p>
              <p className="text-[13px] text-[#5B523E]">
                {!user.emailVerified && "Email verification pending. "}
                {!user.phoneVerified && "Mobile OTP verification pending."}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              {!user.emailVerified && (
                <button
                  type="button"
                  onClick={() => onOpenVerify("verify-email")}
                  className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
                >
                  Verify Email
                </button>
              )}
              {!user.phoneVerified && (
                <button
                  type="button"
                  onClick={() => onOpenVerify("verify-otp")}
                  className="rounded-lg border border-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#163C2E] cursor-pointer"
                >
                  Verify OTP
                </button>
              )}
            </div>
          </div>
        )}

        {/* Pending Invitations Alert */}
        {pendingInvites.length > 0 && section === "overview" && (
          <div className="mb-7 rounded-xl border border-[#163C2E]/25 bg-[#F3F7F5] p-5 space-y-3">
            <p className="text-[14px] font-semibold text-[#163C2E]">
              You have {pendingInvites.length} pending family invitation{pendingInvites.length > 1 ? "s" : ""}
            </p>
            {pendingInvites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-white border border-[#D4E2DA] p-4"
              >
                <span className="text-[14px] text-[#14201C]">
                  <strong>{inv.familyName}</strong> · {inv.relationship} ({inv.role})
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleRespondInvite(inv.inviteCode || inv.id, "accept")}
                    className="rounded-lg bg-[#163C2E] px-3.5 py-1.5 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespondInvite(inv.inviteCode || inv.id, "reject")}
                    className="rounded-lg border border-[#D6CFC2] px-3.5 py-1.5 text-[13px] font-medium text-[#384540] cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* -------- OVERVIEW -------- */}
        {section === "overview" && (
          <div className="space-y-8">
            <div className="border-b border-[#E0DAD0] pb-6">
              <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-[#5B6963]">
                Family Dashboard
              </p>
              <h1 className="mt-2 font-serif text-[36px] lg:text-[42px] font-semibold leading-tight text-[#14201C]">
                {active.family.familyName}
              </h1>
              <p className="mt-1.5 text-[14.5px] text-[#5B6963]">
                {user.country} · {user.preferredLanguage} · Created{" "}
                {formatReadableDate(active.family.createdAt)}
              </p>
            </div>

            {/* Real Metrics Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-[#E0DAD0] divide-y lg:divide-y-0 sm:divide-x divide-[#E0DAD0]">
              {[
                { label: "Family Members", value: String(active.metrics.totalActiveMembers) },
                { label: "Pending Invitations", value: String(active.metrics.pendingInvitations) },
                { label: "Registered Assets", value: String(active.metrics.totalAssets) },
                {
                  label: "Nominee Completion",
                  value:
                    active.metrics.totalAssets > 0
                      ? `${active.metrics.nomineeCompletionPct}%`
                      : "0%",
                  sub: `${active.metrics.nominatedAssets} of ${active.metrics.totalAssets}`,
                },
              ].map((stat) => (
                <div key={stat.label} className="py-6 sm:px-6 first:sm:pl-0">
                  <p className="text-[13px] text-[#5B6963]">{stat.label}</p>
                  <p className="mt-1 font-serif text-[36px] font-semibold text-[#14201C] tabular-nums">
                    {stat.value}
                  </p>
                  {stat.sub && <p className="text-[12px] text-[#5B6963]">{stat.sub}</p>}
                </div>
              ))}
            </div>

            {/* Family Financial Readiness Overview Card */}
            {overviewReadiness && (
              <section className="rounded-xl border border-[#D4E2DA] bg-white p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E7E1D5] pb-4">
                  <div>
                    <p className="text-[11.5px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">
                      Family Financial Readiness Centre
                    </p>
                    <h2 className="mt-1 font-serif text-[26px] font-semibold text-[#14201C]">
                      Overall Readiness: {overviewReadiness.metrics.overallReadinessPct}%
                    </h2>
                    <p className="text-[13px] text-[#5B6963]">
                      Based on saved assets, nominee coverage, checked evidence, current documents, conflict resolution, and checklist progress.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setRequestedReadinessTab("nominees");
                        setSection("readiness");
                      }}
                      className="rounded-lg border border-[#163C2E] px-3.5 py-2 text-[13px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] cursor-pointer"
                    >
                      My Nominees
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRequestedReadinessTab("guide");
                        setSection("readiness");
                      }}
                      className="rounded-lg border border-[#D6CFC2] px-3.5 py-2 text-[13px] font-medium text-[#384540] hover:bg-[#F2EEE6] cursor-pointer"
                    >
                      My Family Emergency Guide
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRequestedReadinessTab("reminders");
                        setSection("readiness");
                      }}
                      className="rounded-lg bg-[#163C2E] px-3.5 py-2 text-[13px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
                    >
                      Review My Information
                    </button>
                  </div>
                </div>

                <div className="h-2 w-full rounded-full bg-[#EFECE5] overflow-hidden">
                  <div
                    className="h-full bg-[#163C2E] transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, overviewReadiness.metrics.overallReadinessPct))}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-[13px]">
                  <div>
                    <p className="text-[#5B6963]">Vault Assets</p>
                    <p className="font-serif text-[26px] font-semibold text-[#14201C] tabular-nums">
                      {overviewReadiness.metrics.totalFinancialAssets}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#5B6963]">Nominees Recorded</p>
                    <p className="font-serif text-[26px] font-semibold text-[#14201C] tabular-nums">
                      {overviewReadiness.metrics.totalNomineesRecorded}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#5B6963]">Without Nominees</p>
                    <p className="font-serif text-[26px] font-semibold text-[#7D2929] tabular-nums">
                      {overviewReadiness.metrics.assetsWithoutNominees}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#5B6963]">Need Verification</p>
                    <p className="font-serif text-[26px] font-semibold text-[#9B8352] tabular-nums">
                      {overviewReadiness.metrics.nomineesAwaitingVerification}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#5B6963]">Missing/Expired Docs</p>
                    <p className="font-serif text-[26px] font-semibold text-[#14201C] tabular-nums">
                      {overviewReadiness.metrics.missingOrExpiredDocuments}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#5B6963]">Pending Actions</p>
                    <p className="font-serif text-[26px] font-semibold text-[#163C2E] tabular-nums">
                      {overviewReadiness.metrics.pendingRecommendedActions}
                    </p>
                  </div>
                </div>

                {overviewReadiness.recommendations.length > 0 && (
                  <div className="pt-3 border-t border-[#E7E1D5] space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6963]">
                        What Should I Do Next?
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setRequestedReadinessTab("actions");
                          setSection("readiness");
                        }}
                        className="text-[12.5px] font-medium text-[#163C2E] hover:underline cursor-pointer"
                      >
                        View all {overviewReadiness.recommendations.length} actions
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {overviewReadiness.recommendations.slice(0, 2).map((rec) => (
                        <div
                          key={rec.id}
                          className="rounded-lg border border-[#E0DAD0] bg-[#FAF8F4] p-3.5 text-[13px]"
                        >
                          <p className="font-semibold text-[#14201C]">{rec.whatNeedsAttention}</p>
                          <p className="mt-0.5 text-[12px] text-[#5B6963]">
                            {rec.priority} · {rec.whatToDo}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7">
              {/* Emergency Contacts Card */}
              <div className="lg:col-span-5 rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
                    Emergency Contacts
                  </h2>
                  {isPrimary && !editingEmergencyContact && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditEmName(active.family.emergencyContactName);
                        setEditEmPhone(active.family.emergencyContactPhone);
                        setEditEmNotes(active.family.emergencyNotes);
                        setEditingEmergencyContact(true);
                      }}
                      className="text-[13px] font-medium text-[#163C2E] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  )}
                </div>

                {editingEmergencyContact ? (
                  <form onSubmit={handleUpdateEmergencyContact} className="space-y-3">
                    <input
                      type="text"
                      value={editEmName}
                      onChange={(e) => setEditEmName(e.target.value)}
                      placeholder="Primary emergency contact name"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
                    />
                    <input
                      type="tel"
                      value={editEmPhone}
                      onChange={(e) => setEditEmPhone(e.target.value)}
                      placeholder="Contact phone number"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
                    />
                    <textarea
                      rows={3}
                      value={editEmNotes}
                      onChange={(e) => setEditEmNotes(e.target.value)}
                      placeholder="Emergency folder location or access instructions"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3 py-2 text-[14px]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingEmergencyContact(false)}
                        className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[13px] font-medium text-[#384540] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-2 text-[14.5px] text-[#384540]">
                    <p>
                      <strong className="text-[#14201C]">Primary contact:</strong>{" "}
                      {active.family.emergencyContactName || "Not set yet"}
                    </p>
                    <p>
                      <strong className="text-[#14201C]">Phone:</strong>{" "}
                      {active.family.emergencyContactPhone || "Not provided"}
                    </p>
                    <p className="pt-2 border-t border-[#E7E1D5] text-[14px] leading-relaxed text-[#5B6963]">
                      {active.family.emergencyNotes ||
                        "Add instructions noting where important physical documents and certificates are stored."}
                    </p>
                  </div>
                )}
              </div>

              {/* Recent Activity */}
              <div className="lg:col-span-7 rounded-xl border border-[#E0DAD0] bg-white p-6">
                <div className="flex items-center justify-between border-b border-[#E7E1D5] pb-3.5">
                  <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
                    Recent Activities
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSection("audit")}
                    className="text-[13px] font-medium text-[#163C2E] hover:underline cursor-pointer"
                  >
                    Full Audit Trail
                  </button>
                </div>
                <div className="mt-2 divide-y divide-[#E7E1D5]">
                  {active.auditLogs.slice(0, 5).map((log) => (
                    <div key={log.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <div>
                        <p className="text-[14px] font-medium text-[#14201C]">{log.action}</p>
                        <p className="text-[12.5px] text-[#5B6963]">
                          {log.actorName} · {log.details}
                        </p>
                      </div>
                      <span className="font-mono text-[11.5px] text-[#5B6963] whitespace-nowrap shrink-0 tabular-nums">
                        {formatReadableDate(log.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* -------- READINESS & NOMINEE MANAGEMENT CENTRE -------- */}
        {section === "readiness" && (
          <ReadinessCentre
            familyId={active.family.id}
            initialTab={requestedReadinessTab}
            onNavigateVault={(vaultTab) => {
              setRequestedVaultTab((vaultTab as VaultSubTab) || "completeness");
              setSection("vault");
            }}
            onNavigateDashboard={(target) => setSection(target)}
            onChanged={() => {
              void refreshFamiliesSilently();
              void loadOverviewReadiness(active.family.id);
            }}
          />
        )}

        {/* -------- MY FINANCIAL VAULT (PHASE 2) -------- */}
        {section === "vault" && (
          <MyFinancialVault
            familyId={active.family.id}
            canEdit={canEditAssets}
            initialTab={requestedVaultTab}
            onChanged={() => {
              void refreshFamiliesSilently();
              void loadOverviewReadiness(active.family.id);
            }}
            onOpenReadiness={(target) => {
              setRequestedReadinessTab((target as ReadinessTab) || "dashboard");
              setSection("readiness");
            }}
          />
        )}

        {/* -------- DECEASED PERSON ASSET DISCOVERY (PHASE 3) -------- */}
        {section === "discovery" && (
          <DeceasedAssetDiscovery
            familyId={active.family.id}
            onChanged={() => void refreshFamiliesSilently()}
          />
        )}

        {/* -------- FAMILY MEMBERS & INVITATIONS -------- */}
        {section === "members" && (
          <div className="space-y-8">
            <div className="border-b border-[#E0DAD0] pb-6">
              <h1 className="font-serif text-[36px] font-semibold text-[#14201C]">
                Family Members & Invitations
              </h1>
              <p className="mt-1.5 text-[14.5px] text-[#5B6963]">
                View registered relatives, track invitation statuses, and invite trusted family members by email or shareable link.
              </p>
            </div>

            {canManageMembers && (
              <form
                onSubmit={handleInviteMember}
                className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-5"
              >
                <div className="flex items-center gap-2 text-[#163C2E]">
                  <UserPlus className="h-5 w-5" />
                  <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
                    Invite a Family Member
                  </h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <input
                    type="text"
                    required
                    value={invName}
                    onChange={(e) => setInvName(e.target.value)}
                    placeholder="Full name"
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                  <input
                    type="email"
                    required
                    value={invEmail}
                    onChange={(e) => setInvEmail(e.target.value)}
                    placeholder="Email address"
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                  <input
                    type="tel"
                    value={invMobile}
                    onChange={(e) => setInvMobile(e.target.value)}
                    placeholder="Mobile (optional)"
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                  <select
                    value={invRel}
                    onChange={(e) => setInvRel(e.target.value as AccountType)}
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  >
                    {RELATIONSHIPS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <select
                    value={invRole}
                    onChange={(e) => setInvRole(e.target.value as MemberRole)}
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  >
                    {ASSIGNABLE_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
                  >
                    Send Invitation
                  </button>
                </div>

                {lastCreatedInvite && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#D4E2DA] bg-[#F3F7F5] p-3.5 text-[13px]">
                    <span className="truncate font-mono text-[#163C2E]">{lastCreatedInvite}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyLink(lastCreatedInvite, "new")}
                      className="inline-flex items-center gap-1.5 rounded-md bg-white border border-[#D4E2DA] px-3 py-1.5 font-medium text-[#163C2E] shrink-0 cursor-pointer"
                    >
                      {copiedCode === "new" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedCode === "new" ? "Copied" : "Copy Link"}</span>
                    </button>
                  </div>
                )}
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {active.members.map((member) => {
                const inviteUrl = member.inviteCode
                  ? `${window.location.origin}/?invite=${member.inviteCode}`
                  : null;
                return (
                  <article
                    key={member.id}
                    className="rounded-xl border border-[#E0DAD0] bg-white p-6 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-serif text-[23px] font-semibold text-[#14201C]">
                            {member.fullName}
                          </h3>
                          <p className="text-[13px] text-[#5B6963]">
                            {member.relationship} · {member.email}
                          </p>
                        </div>
                        <span
                          className={`text-[12px] font-semibold ${
                            member.status === "Active"
                              ? "text-[#163C2E]"
                              : member.status === "Pending"
                              ? "text-[#876F3F]"
                              : "text-[#7D2929]"
                          }`}
                        >
                          {member.status}
                        </span>
                      </div>
                      <p className="mt-3 text-[13.5px] text-[#384540]">
                        Role: <strong className="font-semibold text-[#14201C]">{member.role}</strong>
                      </p>
                    </div>

                    {inviteUrl && member.status === "Pending" && (
                      <div className="flex items-center justify-between gap-2 border-t border-[#E7E1D5] pt-3">
                        <span className="font-mono text-[11.5px] text-[#5B6963] truncate">
                          Code: {member.inviteCode}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(inviteUrl, member.id)}
                          className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#163C2E] hover:underline shrink-0 cursor-pointer"
                        >
                          {copiedCode === member.id ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedCode === member.id ? "Copied" : "Copy Invite Link"}</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* -------- ACCESS & PERMISSIONS -------- */}
        {section === "permissions" && (
          <div className="space-y-8">
            <div className="border-b border-[#E0DAD0] pb-6">
              <h1 className="font-serif text-[36px] font-semibold text-[#14201C]">
                Access Control & Permissions
              </h1>
              <p className="mt-1.5 text-[14.5px] text-[#5B6963]">
                Server-enforced role-based permissions. Only the Primary Account Holder can modify roles and granular access rights.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { title: "Primary Account Holder", desc: "Full family, asset, member, and emergency review permissions." },
                { title: "Authorized Family Member", desc: "Custom permissions assigned by the Primary Account Holder." },
                { title: "Viewer", desc: "Read-only access to permitted vault records and status." },
                { title: "Claim Coordinator", desc: "Manage claim-related checklists and assigned documentation tasks." },
              ].map((item) => (
                <div key={item.title} className="rounded-xl border border-[#E0DAD0] bg-white p-5">
                  <p className="font-semibold text-[14px] text-[#163C2E]">{item.title}</p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[#5B6963]">{item.desc}</p>
                </div>
              ))}
            </div>

            <div className="space-y-4">
              {active.members
                .filter((m) => m.status !== "Rejected")
                .map((member) => {
                  const locked = member.role === "Primary Account Holder" || !isPrimary;
                  return (
                    <div
                      key={member.id}
                      className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E7E1D5] pb-4">
                        <div>
                          <p className="font-serif text-[22px] font-semibold text-[#14201C]">
                            {member.fullName}
                          </p>
                          <p className="text-[13px] text-[#5B6963]">
                            {member.relationship} · {member.email} · {member.status}
                          </p>
                        </div>

                        {member.role === "Primary Account Holder" || !isPrimary ? (
                          <span className="text-[13px] font-semibold text-[#163C2E]">
                            {member.role}
                          </span>
                        ) : (
                          <select
                            value={member.role}
                            onChange={(e) =>
                              handlePermissionToggle(
                                member,
                                e.target.value as MemberRole,
                                member.permissions
                              )
                            }
                            className="rounded-lg border border-[#163C2E]/40 bg-[#F3F7F5] px-3.5 py-2 text-[13.5px] font-medium text-[#163C2E]"
                          >
                            {ASSIGNABLE_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {PERMISSION_LABELS.map((perm) => (
                          <label
                            key={perm.key}
                            className={`flex items-start gap-2.5 rounded-lg border p-3 text-[13px] ${
                              locked
                                ? "border-[#E7E1D5] bg-[#FAF8F4] opacity-80"
                                : "border-[#E0DAD0] bg-white hover:border-[#163C2E]/40 cursor-pointer"
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={locked}
                              checked={Boolean(member.permissions[perm.key])}
                              onChange={(e) =>
                                handlePermissionToggle(member, member.role, {
                                  ...member.permissions,
                                  [perm.key]: e.target.checked,
                                })
                              }
                              className="mt-0.5 accent-[#163C2E]"
                            />
                            <span>
                              <span className="block font-medium text-[#14201C]">{perm.label}</span>
                              <span className="block text-[12px] text-[#5B6963]">{perm.help}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* -------- FINANCIAL ASSETS -------- */}
        {section === "assets" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E0DAD0] pb-6">
              <div>
                <h1 className="font-serif text-[36px] font-semibold text-[#14201C]">
                  Registered Financial Assets
                </h1>
                <p className="mt-1 text-[14.5px] text-[#5B6963]">
                  Sensitive reference numbers are masked by default. Nominee completion updates automatically.
                </p>
              </div>
              {canEditAssets && (
                <button
                  type="button"
                  onClick={() => setShowAssetForm((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add Financial Record</span>
                </button>
              )}
            </div>

            {showAssetForm && canEditAssets && (
              <form
                onSubmit={handleAddAsset}
                className="rounded-xl border border-[#D6CFC2] bg-white p-6 space-y-4"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <select
                    value={astCategory}
                    onChange={(e) => setAstCategory(e.target.value as FinancialCategory)}
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  >
                    {FINANCIAL_CATEGORIES.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={astInstitution}
                    onChange={(e) => setAstInstitution(e.target.value)}
                    placeholder="Institution or insurer name"
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                  <input
                    type="text"
                    value={astRef}
                    onChange={(e) => setAstRef(e.target.value)}
                    placeholder="Policy or account reference (masked by default)"
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                  <input
                    type="text"
                    value={astNominee}
                    onChange={(e) => setAstNominee(e.target.value)}
                    placeholder="Nominee full name"
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                  <input
                    type="text"
                    value={astNomRel}
                    onChange={(e) => setAstNomRel(e.target.value)}
                    placeholder="Nominee relationship"
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                  <input
                    type="text"
                    value={astDocNote}
                    onChange={(e) => setAstDocNote(e.target.value)}
                    placeholder="Document location note"
                    className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                </div>
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setShowAssetForm(false)}
                    className="rounded-lg border border-[#D6CFC2] px-4 py-2 text-[14px] text-[#384540] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#163C2E] px-6 py-2 text-[14px] font-medium text-[#FAF8F4] cursor-pointer"
                  >
                    Save Asset
                  </button>
                </div>
              </form>
            )}

            {active.assets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CFC7B8] bg-[#F2EEE6]/50 p-10 text-center text-[14.5px] text-[#5B6963]">
                {active.myMembership.permissions.canViewAssets || isPrimary
                  ? "No financial records added yet."
                  : "You do not currently have permission to view financial asset records."}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#E0DAD0] bg-white">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E0DAD0] bg-[#F2EEE6]/70 text-[12px] font-semibold text-[#5B6963]">
                      <th className="py-3.5 px-5">Institution</th>
                      <th className="py-3.5 px-5">Category</th>
                      <th className="py-3.5 px-5">Reference</th>
                      <th className="py-3.5 px-5">Nominee</th>
                      <th className="py-3.5 px-5">Document Location</th>
                      {canEditAssets && <th className="py-3.5 px-5 text-right">Remove</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7E1D5] text-[14px]">
                    {active.assets.map((asset) => {
                      const shown = Boolean(revealedIds[asset.id]);
                      return (
                        <tr key={asset.id}>
                          <td className="py-4 px-5 font-medium text-[#14201C]">{asset.institution}</td>
                          <td className="py-4 px-5 text-[#384540]">{asset.category}</td>
                          <td className="py-4 px-5 font-mono text-[13px] tabular-nums">
                            <span className="inline-flex items-center gap-2">
                              <span>{shown ? asset.referenceNumber || "Not provided" : asset.referenceMasked}</span>
                              {asset.referenceNumber && (
                                <button
                                  type="button"
                                  aria-label={shown ? "Mask reference" : "Reveal reference"}
                                  onClick={() =>
                                    setRevealedIds((p) => ({ ...p, [asset.id]: !p[asset.id] }))
                                  }
                                  className="text-[#5B6963] hover:text-[#163C2E] cursor-pointer"
                                >
                                  {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                </button>
                              )}
                            </span>
                          </td>
                          <td className="py-4 px-5 text-[#384540]">
                            {asset.nomineeName || "Missing nominee"}
                          </td>
                          <td className="py-4 px-5 text-[#5B6963]">{asset.documentNote || "Not noted"}</td>
                          {canEditAssets && (
                            <td className="py-4 px-5 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteAsset(asset.id)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#5B6963] hover:bg-[#FDF5F5] hover:text-[#7D2929] cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* -------- EMERGENCY ACCESS -------- */}
        {section === "emergency" && (
          <div className="space-y-8">
            <div className="border-b border-[#E0DAD0] pb-6">
              <h1 className="font-serif text-[36px] font-semibold text-[#14201C]">
                Controlled Emergency Access
              </h1>
              <p className="mt-1.5 text-[14.5px] text-[#384540]">
                Reporting a passing or incapacity <strong>never</strong> automatically unlocks the financial vault. Every request requires supporting evidence, identity verification, and authorized manual review.
              </p>
            </div>

            {/* Submit Request Form */}
            <form
              onSubmit={handleSubmitEmergency}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 lg:p-7 space-y-5"
            >
              <div className="flex items-center gap-2.5 text-[#163C2E]">
                <Lock className="h-5 w-5" />
                <h2 className="font-serif text-[25px] font-semibold text-[#14201C]">
                  Submit Emergency Access Request
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="em-reason" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Reason for Request
                  </label>
                  <select
                    id="em-reason"
                    value={emReason}
                    onChange={(e) => setEmReason(e.target.value as "Passing" | "Incapacity")}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  >
                    <option value="Passing">Passing of Primary Account Holder</option>
                    <option value="Incapacity">Medical Incapacity</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="em-date" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Relevant Date
                  </label>
                  <input
                    id="em-date"
                    type="date"
                    required
                    value={emDate}
                    onChange={(e) => setEmDate(e.target.value)}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="em-narrative" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                  Circumstances & Purpose of Request
                </label>
                <textarea
                  id="em-narrative"
                  rows={3}
                  required
                  value={emNarrative}
                  onChange={(e) => setEmNarrative(e.target.value)}
                  placeholder="Briefly explain the situation and why emergency review is requested (at least 20 characters)."
                  className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex items-center gap-2.5 rounded-lg border border-dashed border-[#C7BFB0] bg-[#FAF8F4] px-4 py-3 cursor-pointer text-[13.5px] text-[#384540]">
                  <Upload className="h-4 w-4 text-[#163C2E] shrink-0" />
                  <span className="truncate">
                    {emEvidenceFile
                      ? emEvidenceFile.name
                      : "Attach supporting evidence (PDF/Image)"}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    className="sr-only"
                    onChange={(e) => setEmEvidenceFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <input
                  type="text"
                  value={emEvidenceNote}
                  onChange={(e) => setEmEvidenceNote(e.target.value)}
                  placeholder="Evidence description (e.g., Hospital summary / certificate ref)"
                  className="rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E7E1D5]">
                <div>
                  <label htmlFor="em-id-type" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Identity Verification Document Type
                  </label>
                  <select
                    id="em-id-type"
                    value={emIdType}
                    onChange={(e) => setEmIdType(e.target.value)}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px]"
                  >
                    <option value="Government Photo ID">Government Photo ID</option>
                    <option value="Passport">Passport</option>
                    <option value="Driver's License">Driver's License</option>
                    <option value="National Identity Card">National Identity Card</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="em-id-last4" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Last 4 Characters of ID Document
                  </label>
                  <input
                    id="em-id-last4"
                    type="text"
                    required
                    minLength={4}
                    maxLength={8}
                    value={emIdLast4}
                    onChange={(e) => setEmIdLast4(e.target.value)}
                    placeholder="e.g., 4821"
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[14.5px] font-mono"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-[13.5px] text-[#384540] cursor-pointer">
                <input
                  type="checkbox"
                  checked={emDeclaration}
                  onChange={(e) => setEmDeclaration(e.target.checked)}
                  className="mt-1 accent-[#163C2E]"
                />
                <span>
                  I declare that the information and evidence submitted are accurate, and I understand that submitting this request does not automatically unlock the family vault.
                </span>
              </label>

              <button
                type="submit"
                className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] cursor-pointer"
              >
                Submit for Authorized Review
              </button>
            </form>

            {/* Request History & Review */}
            <div className="space-y-4">
              <h2 className="font-serif text-[26px] font-semibold text-[#14201C]">
                Submitted Requests
              </h2>
              {active.emergencyRequests.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CFC7B8] bg-[#F2EEE6]/50 p-8 text-center text-[14.5px] text-[#5B6963]">
                  No emergency access requests have been filed.
                </div>
              ) : (
                active.emergencyRequests.map((reqItem) => {
                  const isFinal = reqItem.status === "Approved" || reqItem.status === "Rejected";
                  const canApproveThis =
                    canReviewEmergency && !isFinal && reqItem.requesterUserId !== user.id;
                  return (
                    <article
                      key={reqItem.id}
                      className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#E7E1D5] pb-4">
                        <div>
                          <p className="font-serif text-[23px] font-semibold text-[#14201C]">
                            {reqItem.reason} · Requested by {reqItem.requesterName}
                          </p>
                          <p className="text-[13px] text-[#5B6963]">
                            Incident date: {formatReadableDate(reqItem.incidentDate)} · Submitted{" "}
                            {formatReadableDate(reqItem.createdAt)}
                          </p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-[13px] font-semibold text-[#163C2E]">
                            Status: {reqItem.status}
                          </p>
                          <p className="text-[12px] text-[#5B6963]">
                            {reqItem.vaultUnlocked
                              ? "Controlled vault access approved"
                              : "Vault remains locked"}
                          </p>
                        </div>
                      </div>

                      <p className="text-[14.5px] text-[#384540]">{reqItem.narrative}</p>

                      <div className="text-[13px] text-[#5B6963] space-y-1">
                        <p>
                          <strong className="text-[#14201C]">Identity check:</strong>{" "}
                          {reqItem.identityVerificationType} ending {reqItem.identityDocLast4} ·{" "}
                          {reqItem.identityOtpVerified ? "Mobile OTP verified" : "OTP not yet verified"}
                        </p>
                        <p>
                          <strong className="text-[#14201C]">Evidence:</strong>{" "}
                          {reqItem.evidenceItems.map((e) => `${e.fileName}${e.note ? ` (${e.note})` : ""}`).join(", ")}
                        </p>
                      </div>

                      {reqItem.reviewedByName && (
                        <div className="rounded-lg bg-[#F2EEE6] px-4 py-3 text-[13px] text-[#384540]">
                          Reviewed by <strong>{reqItem.reviewedByName}</strong>
                          {reqItem.reviewerNotes ? ` · "${reqItem.reviewerNotes}"` : ""}
                        </div>
                      )}

                      {canReviewEmergency && !isFinal && (
                        <div className="pt-3 border-t border-[#E7E1D5] space-y-3">
                          <input
                            type="text"
                            value={reviewNotesMap[reqItem.id] || ""}
                            onChange={(e) =>
                              setReviewNotesMap((prev) => ({
                                ...prev,
                                [reqItem.id]: e.target.value,
                              }))
                            }
                            placeholder="Reviewer notes (logged in audit trail)"
                            className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2 text-[14px]"
                          />
                          <div className="flex flex-wrap gap-2.5">
                            <button
                              type="button"
                              onClick={() => handleReviewEmergency(reqItem.id, "Under Review")}
                              className="rounded-lg border border-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#163C2E] cursor-pointer"
                            >
                              Mark Under Review
                            </button>
                            <button
                              type="button"
                              disabled={!canApproveThis}
                              onClick={() => handleReviewEmergency(reqItem.id, "Approved")}
                              className="rounded-lg bg-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] disabled:opacity-50 cursor-pointer"
                            >
                              Approve Access
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewEmergency(reqItem.id, "Rejected")}
                              className="rounded-lg border border-[#C78F8F] px-4 py-2 text-[13px] font-medium text-[#7D2929] cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                          {reqItem.requesterUserId === user.id && (
                            <p className="text-[12px] text-[#5B6963]">
                              Self-approval is blocked. Another authorized reviewer must approve this request.
                            </p>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* -------- NOTIFICATIONS -------- */}
        {section === "notifications" && (() => {
          const filteredNotifs = notifications.filter((n) => {
            if (notifFilter === "unread") return !n.read;
            if (notifFilter === "claims") {
              return (
                n.type === "claim" ||
                n.type === "document_request" ||
                n.type === "task" ||
                n.type === "comment"
              );
            }
            return true;
          });
          return (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E0DAD0] pb-6">
                <div>
                  <h1 className="font-serif text-[36px] font-semibold text-[#14201C]">
                    Notification Center
                  </h1>
                  <p className="mt-1 text-[14.5px] text-[#5B6963]">
                    Claim status changes, document requests, assigned tasks, family activity, and security notices.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNotifPrefs((v) => !v)}
                    className="rounded-lg border border-[#D6CFC2] bg-white px-3.5 py-2 text-[13px] font-medium text-[#14201C] cursor-pointer"
                  >
                    {showNotifPrefs ? "Hide Preferences" : "Preferences"}
                  </button>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="rounded-lg border border-[#163C2E] px-4 py-2 text-[13px] font-medium text-[#163C2E] cursor-pointer"
                    >
                      Mark All Read
                    </button>
                  )}
                </div>
              </div>

              {/* Honest External Delivery Notice */}
              <div className="flex items-start gap-2.5 rounded-xl border border-[#DFCFA5] bg-[#FCF9F2] px-4 py-3 text-[13px] text-[#6A5328]">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>
                  {externalDelivery.notice}
                  {!externalDelivery.smtpConfigured && !externalDelivery.smsConfigured
                    ? " (SMTP: not configured · SMS: not configured)"
                    : ""}
                </span>
              </div>

              {/* Preferences Drawer */}
              {showNotifPrefs && notifPrefs && (
                <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 space-y-3">
                  <h2 className="font-serif text-[22px] font-semibold text-[#14201C]">
                    In-App Notification Preferences
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13.5px]">
                    {([
                      ["claimStatusChanges", "Claim status changes"],
                      ["documentRequests", "Additional document requests"],
                      ["taskAssignments", "Assigned collaboration tasks"],
                      ["dueReminders", "Upcoming & overdue due reminders"],
                      ["familyActivity", "Family comments & case activity"],
                    ] as const).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex items-center justify-between gap-3 rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] px-3.5 py-2.5 cursor-pointer"
                      >
                        <span className="text-[#14201C]">{label}</span>
                        <input
                          type="checkbox"
                          checked={notifPrefs[key]}
                          onChange={() => void handleToggleNotifPref(key)}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Filter tabs */}
              <div className="flex flex-wrap gap-2">
                {([
                  ["all", `All (${notifications.length})`],
                  ["unread", `Unread (${unreadCount})`],
                  ["claims", "Claims & Tasks"],
                ] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setNotifFilter(val)}
                    className={`rounded-lg border px-3.5 py-1.5 text-[13px] font-medium cursor-pointer ${
                      notifFilter === val
                        ? "border-[#163C2E] bg-[#163C2E] text-[#FAF8F4]"
                        : "border-[#D6CFC2] bg-white text-[#2B3732]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {filteredNotifs.length === 0 ? (
                <p className="text-[14.5px] text-[#5B6963]">No notifications match this filter.</p>
              ) : (
                <div className="divide-y divide-[#E0DAD0] rounded-xl border border-[#E0DAD0] bg-white">
                  {filteredNotifs.map((notif) => (
                    <div
                      key={notif.id}
                      className={`p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                        notif.read ? "bg-white" : "bg-[#F3F7F5]/70"
                      }`}
                    >
                      <div>
                        <p className="text-[14.5px] font-semibold text-[#14201C]">
                          {notif.title}
                        </p>
                        <p className="mt-1 text-[14px] text-[#384540]">{notif.message}</p>
                        <p className="mt-1 font-mono text-[11.5px] text-[#5B6963]">
                          {notif.type.replace("_", " ")} · {formatReadableDate(notif.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {!notif.read && (
                          <button
                            type="button"
                            onClick={() => handleMarkRead(notif.id)}
                            className="text-[12.5px] font-medium text-[#163C2E] hover:underline whitespace-nowrap cursor-pointer"
                          >
                            Mark read
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Dismiss notification ${notif.title}`}
                          onClick={() => void handleDismissNotification(notif.id)}
                          className="text-[12.5px] text-[#5B6963] hover:text-[#7D2929] whitespace-nowrap cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* -------- AUDIT TRAIL -------- */}
        {section === "audit" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E0DAD0] pb-6">
              <div>
                <h1 className="font-serif text-[36px] font-semibold text-[#14201C]">
                  Audit Trail
                </h1>
                <p className="mt-1 text-[14.5px] text-[#5B6963]">
                  Permanent record of family creation, invitations, permission changes, asset updates, and emergency reviews.
                </p>
              </div>
              <select
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                className="rounded-lg border border-[#D6CFC2] bg-white px-3.5 py-2 text-[13.5px]"
              >
                <option value="all">All events</option>
                <option value="family">Family & invitations</option>
                <option value="permission">Permissions</option>
                <option value="asset">Financial assets</option>
                <option value="nominee">Nominee updates</option>
                <option value="readiness">Readiness & guides</option>
                <option value="emergency">Emergency access</option>
              </select>
            </div>

            <div className="divide-y divide-[#E7E1D5] rounded-xl border border-[#E0DAD0] bg-white">
              {filteredLogs.length === 0 ? (
                <p className="p-8 text-center text-[14.5px] text-[#5B6963]">
                  No activity entries match this filter.
                </p>
              ) : (
                filteredLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-[14.5px] font-medium text-[#14201C]">{log.action}</p>
                      <p className="text-[13px] text-[#5B6963]">
                        {log.actorName} · {log.category} · {log.details}
                      </p>
                    </div>
                    <span className="font-mono text-[12px] text-[#5B6963] whitespace-nowrap shrink-0 tabular-nums">
                      {formatReadableDate(log.timestamp)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* -------- PROFILE & VERIFICATION -------- */}
        {section === "profile" && (
          <div className="space-y-8 max-w-[740px]">
            <div className="border-b border-[#E0DAD0] pb-6">
              <h1 className="font-serif text-[36px] font-semibold text-[#14201C]">
                Account & Security
              </h1>
              <p className="mt-1 text-[14.5px] text-[#5B6963]">
                Manage your personal profile, verification status, and session security.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] text-[#5B6963]">Email verification</p>
                  <p className="mt-0.5 text-[15px] font-semibold text-[#14201C]">
                    {user.emailVerified ? "Verified" : "Pending"}
                  </p>
                </div>
                {!user.emailVerified && (
                  <button
                    type="button"
                    onClick={() => onOpenVerify("verify-email")}
                    className="rounded-lg bg-[#163C2E] px-3.5 py-2 text-[13px] font-medium text-[#FAF8F4] cursor-pointer"
                  >
                    Verify
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] text-[#5B6963]">Mobile OTP verification</p>
                  <p className="mt-0.5 text-[15px] font-semibold text-[#14201C]">
                    {user.phoneVerified ? "Verified" : "Pending"}
                  </p>
                </div>
                {!user.phoneVerified && (
                  <button
                    type="button"
                    onClick={() => onOpenVerify("verify-otp")}
                    className="rounded-lg border border-[#163C2E] px-3.5 py-2 text-[13px] font-medium text-[#163C2E] cursor-pointer"
                  >
                    Verify OTP
                  </button>
                )}
              </div>
            </div>

            <form
              onSubmit={handleUpdateProfile}
              className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Full Legal Name
                  </label>
                  <input
                    type="text"
                    required
                    value={profName}
                    onChange={(e) => setProfName(e.target.value)}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    required
                    value={profMobile}
                    onChange={(e) => setProfMobile(e.target.value)}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Country
                  </label>
                  <input
                    type="text"
                    value={profCountry}
                    onChange={(e) => setProfCountry(e.target.value)}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Preferred Language
                  </label>
                  <input
                    type="text"
                    value={profLang}
                    onChange={(e) => setProfLang(e.target.value)}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2">
                <button
                  type="submit"
                  className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] cursor-pointer"
                >
                  Save Changes
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-2 text-[14px] font-medium text-[#7D2929] hover:underline cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </form>

            <div className="rounded-xl border border-[#E0DAD0] bg-[#F2EEE6]/70 p-5 flex items-center gap-3 text-[13.5px] text-[#384540]">
              <Shield className="h-5 w-5 text-[#163C2E] shrink-0" />
              <span>
                Email: <strong>{user.email}</strong> · Account type: <strong>{user.accountType}</strong>. Password reset is available from the Login screen.
              </span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

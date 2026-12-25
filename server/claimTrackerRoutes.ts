import crypto from "crypto";
import type { Express, Response } from "express";
import PDFDocument from "pdfkit";
import { type AuthedRequest, createId, maskReference, requireAuth } from "./auth.ts";
import {
  type ClaimTrackStatus,
  type DatabaseSchema,
  type DbClaimCollabTask,
  type DbClaimDocRequest,
  type DbClaimTimelineEvent,
  type DbDiscoveryCase,
  type DbNotificationPreferences,
  type DbTrackedClaim,
  mutateDb,
  readDb,
} from "./db.ts";
import {
  canEditCase,
  canViewCase,
  computeCaseSummary,
  pushAudit,
} from "./discoveryRoutes.ts";
import { maskSensitiveInText } from "./scannerRoutes.ts";

export const CLAIM_TRACK_STATUSES: ClaimTrackStatus[] = [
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

const PROTECTED_FROM_DELETE = new Set<ClaimTrackStatus>([
  "Submitted",
  "Under Review",
  "Additional Documents Requested",
  "Approved",
  "Settled",
  "Rejected",
  "Closed",
]);

function generateClaimCode(): string {
  const year = new Date().getFullYear();
  const hex = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `CLM-${year}-${hex}`;
}

function getPrefs(db: DatabaseSchema, userId: string): DbNotificationPreferences {
  const found = (db.notificationPreferences || []).find((p) => p.userId === userId);
  if (found) return found;
  return {
    userId,
    claimStatusChanges: true,
    documentRequests: true,
    taskAssignments: true,
    dueReminders: true,
    familyActivity: true,
    updatedAt: new Date().toISOString(),
  };
}

function notifyFamilyMembers(
  db: DatabaseSchema,
  c: DbDiscoveryCase,
  actorUserId: string,
  type: "claim" | "document_request" | "task" | "comment" | "info",
  prefKey: keyof Omit<DbNotificationPreferences, "userId" | "updatedAt">,
  title: string,
  message: string,
  specificUserIds?: string[]
): void {
  const targets = new Set<string>();
  if (specificUserIds && specificUserIds.length > 0) {
    specificUserIds.forEach((id) => {
      if (id) targets.add(id);
    });
  } else {
    targets.add(c.ownerUserId);
    if (c.familyId) {
      db.familyMembers
        .filter((m) => m.familyId === c.familyId && m.status === "Active" && m.userId)
        .forEach((m) => targets.add(m.userId!));
    }
  }
  // Never spam actor about their own click unless no other member exists
  if (targets.size > 1) targets.delete(actorUserId);

  const safeTitle = maskSensitiveInText(title).slice(0, 120);
  const safeMessage = maskSensitiveInText(message).slice(0, 300);
  const now = new Date().toISOString();

  targets.forEach((uid) => {
    const prefs = getPrefs(db, uid);
    if (!prefs[prefKey]) return;
    db.notifications.unshift({
      id: createId("ntf"),
      userId: uid,
      familyId: c.familyId,
      title: safeTitle,
      message: safeMessage,
      type,
      read: false,
      dismissed: false,
      createdAt: now,
    });
  });

  if (db.notifications.length > 600) {
    db.notifications = db.notifications.slice(0, 600);
  }
}

function addTimeline(
  claim: DbTrackedClaim,
  event: Omit<DbClaimTimelineEvent, "id" | "timestamp">,
  timestamp = new Date().toISOString()
): void {
  claim.timeline.unshift({
    id: createId("tev"),
    ...event,
    title: maskSensitiveInText(event.title).slice(0, 140),
    details: maskSensitiveInText(event.details).slice(0, 500),
    timestamp,
  });
  if (claim.timeline.length > 200) claim.timeline = claim.timeline.slice(0, 200);
}

function isPastDate(dateStr: string): boolean {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const today = new Date().toISOString().slice(0, 10);
  return dateStr < today;
}

export function computeTrackerAnalytics(c: DbDiscoveryCase) {
  const claims = c.trackedClaims ?? [];
  const counts: Record<ClaimTrackStatus, number> = {
    "Not Started": 0,
    "Documents Pending": 0,
    "Ready for Submission": 0,
    Submitted: 0,
    "Under Review": 0,
    "Additional Documents Requested": 0,
    Approved: 0,
    Settled: 0,
    Rejected: 0,
    Closed: 0,
  };
  const byInstMap = new Map<string, number>();
  const byCatMap = new Map<string, number>();
  let overdueTasks = 0;
  let pendingFamilyActions = 0;

  const outstandingDocRequests: Array<{
    claimId: string;
    claimCode: string;
    institutionName: string;
    requestId: string;
    requestedDocName: string;
    dueDate: string;
    assignedToName: string;
    status: "Pending" | "Uploaded" | "Submitted";
    isOverdue: boolean;
  }> = [];

  const upcomingDeadlines: Array<{
    kind: "Document Request" | "Task";
    claimId: string;
    claimCode: string;
    institutionName: string;
    label: string;
    dueDate: string;
    assignedToName: string;
    isOverdue: boolean;
  }> = [];

  for (const cl of claims) {
    counts[cl.status] = (counts[cl.status] || 0) + 1;
    byInstMap.set(cl.institutionName, (byInstMap.get(cl.institutionName) || 0) + 1);
    byCatMap.set(cl.assetCategory, (byCatMap.get(cl.assetCategory) || 0) + 1);

    for (const r of cl.docRequests || []) {
      const overdue = r.status === "Pending" && isPastDate(r.dueDate);
      if (r.status === "Pending") {
        pendingFamilyActions += 1;
        if (overdue) overdueTasks += 1;
        outstandingDocRequests.push({
          claimId: cl.id,
          claimCode: cl.claimCode,
          institutionName: cl.institutionName,
          requestId: r.id,
          requestedDocName: r.requestedDocName,
          dueDate: r.dueDate,
          assignedToName: r.assignedToName || "Unassigned",
          status: r.status,
          isOverdue: overdue,
        });
        if (r.dueDate) {
          upcomingDeadlines.push({
            kind: "Document Request",
            claimId: cl.id,
            claimCode: cl.claimCode,
            institutionName: cl.institutionName,
            label: r.requestedDocName,
            dueDate: r.dueDate,
            assignedToName: r.assignedToName || "Unassigned",
            isOverdue: overdue,
          });
        }
      }
    }

    for (const t of cl.tasks || []) {
      if (!t.completed) {
        pendingFamilyActions += 1;
        const overdue = isPastDate(t.dueDate);
        if (overdue) overdueTasks += 1;
        if (t.dueDate) {
          upcomingDeadlines.push({
            kind: "Task",
            claimId: cl.id,
            claimCode: cl.claimCode,
            institutionName: cl.institutionName,
            label: t.title,
            dueDate: t.dueDate,
            assignedToName: t.assignedToName || "Unassigned",
            isOverdue: overdue,
          });
        }
      }
    }
  }

  upcomingDeadlines.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const recentlyUpdated = [...claims]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6)
    .map((cl) => ({
      id: cl.id,
      claimCode: cl.claimCode,
      institutionName: cl.institutionName,
      status: cl.status,
      updatedAt: cl.updatedAt,
    }));

  return {
    totalClaims: claims.length,
    notStarted: counts["Not Started"],
    documentsPending: counts["Documents Pending"],
    readyForSubmission: counts["Ready for Submission"],
    submitted: counts.Submitted,
    underReview: counts["Under Review"],
    additionalDocumentsRequested: counts["Additional Documents Requested"],
    approved: counts.Approved,
    settled: counts.Settled,
    rejected: counts.Rejected,
    closed: counts.Closed,
    overdueTasks,
    pendingFamilyActions,
    statusDistribution: CLAIM_TRACK_STATUSES.map((s) => ({ status: s, count: counts[s] })),
    byInstitution: Array.from(byInstMap.entries()).map(([institution, count]) => ({
      institution,
      count,
    })),
    byCategory: Array.from(byCatMap.entries()).map(([category, count]) => ({
      category,
      count,
    })),
    outstandingDocRequests,
    upcomingDeadlines: upcomingDeadlines.slice(0, 12),
    recentlyUpdated,
  };
}

function getFamilyAssigneeList(db: DatabaseSchema, c: DbDiscoveryCase) {
  const members: Array<{ userId: string; fullName: string; role: string; relationship: string }> = [];
  if (c.familyId) {
    db.familyMembers
      .filter((m) => m.familyId === c.familyId && m.status === "Active" && m.userId)
      .forEach((m) => {
        members.push({
          userId: m.userId!,
          fullName: m.fullName,
          role: m.role,
          relationship: m.relationship,
        });
      });
  }
  if (!members.some((m) => m.userId === c.ownerUserId)) {
    const owner = db.users.find((u) => u.id === c.ownerUserId);
    if (owner) {
      members.push({
        userId: owner.id,
        fullName: owner.fullName,
        role: "Primary Account Holder",
        relationship: owner.accountType,
      });
    }
  }
  return members;
}

export function registerClaimTrackerRoutes(app: Express): void {
  // Active family members list for coordinator / task assignment dropdowns
  app.get(
    "/api/discovery/:caseId/assignees",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const db = readDb();
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return res.status(404).json({ error: "Discovery case not found." });
      if (!canViewCase(c, req.user!.id)) {
        return res.status(403).json({ error: "You are not authorized to access this case." });
      }
      return res.json({ assignees: getFamilyAssigneeList(db, c) });
    }
  );

  // Create separate claim record under a discovery case
  app.post(
    "/api/discovery/:caseId/tracked-claims",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const b = req.body ?? {};
      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to create claims in this case." };
        }

        const possibleAsset = b.possibleAssetId
          ? c.possibleAssets.find((p) => p.id === String(b.possibleAssetId))
          : null;
        const institutionName = maskSensitiveInText(
          String(b.institutionName || possibleAsset?.institutionName || "").trim()
        ).slice(0, 140);
        if (!institutionName) {
          return { status: 400 as const, error: "Please select an asset or enter the institution name." };
        }

        const assignees = getFamilyAssigneeList(db, c);
        const coordinator = b.coordinatorUserId
          ? assignees.find((a) => a.userId === String(b.coordinatorUserId))
          : assignees.find((a) => a.userId === req.user!.id);

        const rawStatus = CLAIM_TRACK_STATUSES.includes(b.status) ? b.status : "Not Started";
        const ackRef = maskSensitiveInText(String(b.acknowledgementRef || "").trim()).slice(0, 120);
        const subDate = String(b.submissionDate || "").trim().slice(0, 20);
        const now = new Date().toISOString();

        const claim: DbTrackedClaim = {
          id: createId("tcl"),
          claimCode: generateClaimCode(),
          discoveryCaseId: c.id,
          possibleAssetId: possibleAsset?.id ?? null,
          institutionName,
          assetCategory: String(
            b.assetCategory || possibleAsset?.assetCategory || "Bank accounts"
          ).trim().slice(0, 80),
          maskedReference: possibleAsset?.maskedReference
            ? possibleAsset.maskedReference
            : b.reference
              ? maskReference(String(b.reference))
              : "Not provided",
          claimantName: String(b.claimantName || c.claimant.fullName || req.user!.fullName)
            .trim()
            .slice(0, 120),
          nomineeInfo: maskSensitiveInText(
            String(b.nomineeInfo || possibleAsset?.nomineeName || "").trim()
          ).slice(0, 160),
          submissionDate: subDate,
          acknowledgementRef: ackRef,
          status: rawStatus,
          coordinatorUserId: coordinator?.userId ?? null,
          coordinatorName: coordinator?.fullName ?? "",
          notes: maskSensitiveInText(String(b.notes || "").trim()).slice(0, 800),
          outcomeNotes: "",
          supportingDocIds: Array.isArray(b.supportingDocIds)
            ? (b.supportingDocIds as string[]).filter((id) =>
                c.documents.some((d) => d.id === id)
              )
            : [],
          timeline: [],
          docRequests: [],
          tasks: [],
          comments: [],
          createdByUserId: req.user!.id,
          createdByName: req.user!.fullName,
          createdAt: now,
          updatedAt: now,
        };

        addTimeline(
          claim,
          {
            eventType: "created",
            title: `Claim record created (${claim.claimCode})`,
            details: `${claim.institutionName} · ${claim.assetCategory} · Status: ${claim.status}`,
            newStatus: claim.status,
            actorUserId: req.user!.id,
            actorName: req.user!.fullName,
          },
          now
        );

        if (ackRef) {
          addTimeline(
            claim,
            {
              eventType: "acknowledgement",
              title: "Acknowledgement reference recorded",
              details: `Ref: ${ackRef}${subDate ? ` · Submitted: ${subDate}` : ""}`,
              actorUserId: req.user!.id,
              actorName: req.user!.fullName,
            },
            now
          );
        }

        if (!c.trackedClaims) c.trackedClaims = [];
        c.trackedClaims.unshift(claim);
        c.updatedAt = now;

        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          "Created tracked claim",
          `${claim.claimCode} · ${claim.institutionName} (${claim.status})`
        );
        notifyFamilyMembers(
          db,
          c,
          req.user!.id,
          "claim",
          "claimStatusChanges",
          `New claim tracked: ${claim.institutionName}`,
          `${req.user!.fullName} created ${claim.claimCode} (${claim.status}) for case ${c.caseReferenceId}.`
        );

        return { claimId: claim.id, discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.status(201).json(result);
    }
  );

  // Update claim metadata (coordinator, ack ref, submission date, nominee, notes, docs)
  app.patch(
    "/api/discovery/:caseId/tracked-claims/:claimId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const b = req.body ?? {};
      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to edit this claim." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };

        const now = new Date().toISOString();
        if (typeof b.claimantName === "string" && b.claimantName.trim()) {
          claim.claimantName = b.claimantName.trim().slice(0, 120);
        }
        if (typeof b.nomineeInfo === "string") {
          claim.nomineeInfo = maskSensitiveInText(b.nomineeInfo.trim()).slice(0, 160);
        }
        if (typeof b.submissionDate === "string") {
          claim.submissionDate = b.submissionDate.trim().slice(0, 20);
        }
        if (typeof b.acknowledgementRef === "string") {
          const nextAck = maskSensitiveInText(b.acknowledgementRef.trim()).slice(0, 120);
          if (nextAck && nextAck !== claim.acknowledgementRef) {
            claim.acknowledgementRef = nextAck;
            addTimeline(
              claim,
              {
                eventType: "acknowledgement",
                title: "Acknowledgement reference updated",
                details: `Ref: ${nextAck}`,
                actorUserId: req.user!.id,
                actorName: req.user!.fullName,
              },
              now
            );
          }
        }
        if (typeof b.notes === "string") {
          claim.notes = maskSensitiveInText(b.notes.trim()).slice(0, 800);
        }
        if (typeof b.outcomeNotes === "string") {
          const nextOut = maskSensitiveInText(b.outcomeNotes.trim()).slice(0, 800);
          if (nextOut && nextOut !== claim.outcomeNotes) {
            claim.outcomeNotes = nextOut;
            addTimeline(
              claim,
              {
                eventType: "outcome",
                title: "Final outcome note recorded",
                details: nextOut,
                actorUserId: req.user!.id,
                actorName: req.user!.fullName,
              },
              now
            );
          }
        }
        if (Array.isArray(b.supportingDocIds)) {
          claim.supportingDocIds = (b.supportingDocIds as string[]).filter((id) =>
            c.documents.some((d) => d.id === id)
          );
        }
        if ("coordinatorUserId" in b) {
          const assignees = getFamilyAssigneeList(db, c);
          const coord = b.coordinatorUserId
            ? assignees.find((a) => a.userId === String(b.coordinatorUserId))
            : null;
          const prevName = claim.coordinatorName;
          claim.coordinatorUserId = coord?.userId ?? null;
          claim.coordinatorName = coord?.fullName ?? "";
          if (coord && coord.fullName !== prevName) {
            addTimeline(
              claim,
              {
                eventType: "custom",
                title: "Claim coordinator assigned",
                details: `Assigned to ${coord.fullName}.`,
                actorUserId: req.user!.id,
                actorName: req.user!.fullName,
              },
              now
            );
            notifyFamilyMembers(
              db,
              c,
              req.user!.id,
              "task",
              "taskAssignments",
              `Assigned as coordinator: ${claim.claimCode}`,
              `You were assigned to coordinate the ${claim.institutionName} claim for case ${c.caseReferenceId}.`,
              [coord.userId]
            );
          }
        }

        claim.updatedAt = now;
        c.updatedAt = now;
        pushAudit(db, c, req.user!.id, req.user!.fullName, "Updated tracked claim", claim.claimCode);
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Manual claim status change (records previous -> new, actor, timestamp, optional explanation)
  app.post(
    "/api/discovery/:caseId/tracked-claims/:claimId/status",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const newStatus = String(req.body?.status || "").trim() as ClaimTrackStatus;
      const explanation = maskSensitiveInText(String(req.body?.explanation || "").trim()).slice(0, 500);

      if (!CLAIM_TRACK_STATUSES.includes(newStatus)) {
        return res.status(400).json({ error: "Invalid claim status." });
      }

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to change claim status." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };

        const previousStatus = claim.status;
        if (previousStatus === newStatus && !explanation) {
          return { discoveryCase: computeCaseSummary(c, req.user!.id) };
        }

        const now = new Date().toISOString();
        claim.status = newStatus;
        if (newStatus === "Submitted" && !claim.submissionDate) {
          claim.submissionDate = now.slice(0, 10);
        }
        if (explanation && (newStatus === "Rejected" || newStatus === "Settled" || newStatus === "Closed")) {
          claim.outcomeNotes = explanation;
        }
        claim.updatedAt = now;
        c.updatedAt = now;

        addTimeline(
          claim,
          {
            eventType: newStatus === "Submitted" ? "submitted" : newStatus === "Settled" || newStatus === "Rejected" ? "outcome" : "status_updated",
            title: `Status updated: ${previousStatus} → ${newStatus}`,
            details: explanation || "Manual status update recorded by authorized family member.",
            previousStatus,
            newStatus,
            actorUserId: req.user!.id,
            actorName: req.user!.fullName,
          },
          now
        );

        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          `Claim status changed (${claim.claimCode})`,
          `${previousStatus} → ${newStatus}${explanation ? ` · ${explanation}` : ""}`
        );
        notifyFamilyMembers(
          db,
          c,
          req.user!.id,
          "claim",
          "claimStatusChanges",
          `Claim ${claim.claimCode}: ${newStatus}`,
          `${claim.institutionName} claim moved from "${previousStatus}" to "${newStatus}" by ${req.user!.fullName}.`
        );

        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Add custom timeline event
  app.post(
    "/api/discovery/:caseId/tracked-claims/:claimId/timeline",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const title = maskSensitiveInText(String(req.body?.title || "").trim()).slice(0, 140);
      const details = maskSensitiveInText(String(req.body?.details || "").trim()).slice(0, 500);
      if (!title) return res.status(400).json({ error: "Please enter an event title." });

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to add timeline events." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };
        const now = new Date().toISOString();
        addTimeline(
          claim,
          { eventType: "custom", title, details, actorUserId: req.user!.id, actorName: req.user!.fullName },
          now
        );
        claim.updatedAt = now;
        c.updatedAt = now;
        pushAudit(db, c, req.user!.id, req.user!.fullName, "Added claim timeline event", `${claim.claimCode}: ${title}`);
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.status(201).json(result);
    }
  );

  // Add additional document request from institution
  app.post(
    "/api/discovery/:caseId/tracked-claims/:claimId/doc-requests",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const b = req.body ?? {};
      const requestedDocName = maskSensitiveInText(String(b.requestedDocName || "").trim()).slice(0, 140);
      if (!requestedDocName) {
        return res.status(400).json({ error: "Please enter the requested document name." });
      }

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to add document requests." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };

        const assignees = getFamilyAssigneeList(db, c);
        const assignee = b.assignedToUserId
          ? assignees.find((a) => a.userId === String(b.assignedToUserId))
          : null;
        const now = new Date().toISOString();

        const reqItem: DbClaimDocRequest = {
          id: createId("cdr"),
          requestedDocName,
          description: maskSensitiveInText(String(b.description || "").trim()).slice(0, 400),
          dueDate: String(b.dueDate || "").trim().slice(0, 20),
          assignedToUserId: assignee?.userId ?? null,
          assignedToName: assignee?.fullName ?? "",
          status: "Pending",
          uploadedDocumentId: null,
          uploadedDocumentName: "",
          createdByUserId: req.user!.id,
          createdByName: req.user!.fullName,
          createdAt: now,
          updatedAt: now,
        };
        claim.docRequests.unshift(reqItem);
        if (claim.status !== "Additional Documents Requested" && claim.status !== "Settled" && claim.status !== "Closed") {
          const prev = claim.status;
          claim.status = "Additional Documents Requested";
          addTimeline(
            claim,
            {
              eventType: "status_updated",
              title: `Status updated: ${prev} → Additional Documents Requested`,
              details: `Institution requested: ${requestedDocName}`,
              previousStatus: prev,
              newStatus: "Additional Documents Requested",
              actorUserId: req.user!.id,
              actorName: req.user!.fullName,
            },
            now
          );
        }
        addTimeline(
          claim,
          {
            eventType: "doc_requested",
            title: `Additional document requested: ${requestedDocName}`,
            details: `${reqItem.dueDate ? `Due ${reqItem.dueDate} · ` : ""}${assignee ? `Assigned to ${assignee.fullName}` : "Unassigned"}`,
            actorUserId: req.user!.id,
            actorName: req.user!.fullName,
          },
          now
        );
        claim.updatedAt = now;
        c.updatedAt = now;

        pushAudit(db, c, req.user!.id, req.user!.fullName, "Logged additional document request", `${claim.claimCode}: ${requestedDocName}`);
        notifyFamilyMembers(
          db,
          c,
          req.user!.id,
          "document_request",
          "documentRequests",
          `Document requested (${claim.claimCode})`,
          `${claim.institutionName} requested "${requestedDocName}"${reqItem.dueDate ? ` (due ${reqItem.dueDate})` : ""}.`,
          assignee ? [assignee.userId] : undefined
        );

        return { requestId: reqItem.id, discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.status(201).json(result);
    }
  );

  // Update additional document request (link uploaded doc, mark Pending/Uploaded/Submitted)
  app.patch(
    "/api/discovery/:caseId/tracked-claims/:claimId/doc-requests/:reqId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const reqId = String(req.params.reqId);
      const b = req.body ?? {};

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to update document requests." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };
        const reqItem = claim.docRequests.find((r) => r.id === reqId);
        if (!reqItem) return { status: 404 as const, error: "Document request not found." };

        const now = new Date().toISOString();
        if (b.uploadedDocumentId) {
          const doc = c.documents.find((d) => d.id === String(b.uploadedDocumentId));
          if (!doc) return { status: 404 as const, error: "Document not found in this case." };
          reqItem.uploadedDocumentId = doc.id;
          reqItem.uploadedDocumentName = doc.originalName;
          if (!claim.supportingDocIds.includes(doc.id)) claim.supportingDocIds.push(doc.id);
          if (!b.status) reqItem.status = "Uploaded";
          addTimeline(
            claim,
            {
              eventType: "doc_uploaded",
              title: `Requested document uploaded: ${reqItem.requestedDocName}`,
              details: `Attached file: ${doc.originalName}`,
              actorUserId: req.user!.id,
              actorName: req.user!.fullName,
            },
            now
          );
          notifyFamilyMembers(
            db,
            c,
            req.user!.id,
            "document_request",
            "documentRequests",
            `Requested document uploaded (${claim.claimCode})`,
            `${req.user!.fullName} uploaded "${reqItem.requestedDocName}" for ${claim.institutionName}.`
          );
        }
        if (["Pending", "Uploaded", "Submitted"].includes(b.status)) {
          reqItem.status = b.status;
        }
        if (typeof b.dueDate === "string") reqItem.dueDate = b.dueDate.trim().slice(0, 20);
        reqItem.updatedAt = now;
        claim.updatedAt = now;
        c.updatedAt = now;
        pushAudit(
          db,
          c,
          req.user!.id,
          req.user!.fullName,
          "Updated document request",
          `${claim.claimCode}: ${reqItem.requestedDocName} → ${reqItem.status}`
        );
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Assign family collaboration task
  app.post(
    "/api/discovery/:caseId/tracked-claims/:claimId/tasks",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const b = req.body ?? {};
      const title = maskSensitiveInText(String(b.title || "").trim()).slice(0, 140);
      if (!title) return res.status(400).json({ error: "Please enter a task title." });

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to assign claim tasks." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };
        const assignees = getFamilyAssigneeList(db, c);
        const assignee = b.assignedToUserId
          ? assignees.find((a) => a.userId === String(b.assignedToUserId))
          : null;
        const now = new Date().toISOString();

        const task: DbClaimCollabTask = {
          id: createId("ctk"),
          title,
          notes: maskSensitiveInText(String(b.notes || "").trim()).slice(0, 400),
          dueDate: String(b.dueDate || "").trim().slice(0, 20),
          assignedToUserId: assignee?.userId ?? null,
          assignedToName: assignee?.fullName ?? "",
          completed: false,
          completedAt: null,
          completedByName: "",
          createdByUserId: req.user!.id,
          createdByName: req.user!.fullName,
          createdAt: now,
          updatedAt: now,
        };
        claim.tasks.unshift(task);
        addTimeline(
          claim,
          {
            eventType: "task",
            title: `Task assigned: ${title}`,
            details: `${assignee ? `To ${assignee.fullName}` : "Unassigned"}${task.dueDate ? ` · Due ${task.dueDate}` : ""}`,
            actorUserId: req.user!.id,
            actorName: req.user!.fullName,
          },
          now
        );
        claim.updatedAt = now;
        c.updatedAt = now;
        pushAudit(db, c, req.user!.id, req.user!.fullName, "Assigned claim task", `${claim.claimCode}: ${title}`);
        notifyFamilyMembers(
          db,
          c,
          req.user!.id,
          "task",
          "taskAssignments",
          `Task assigned (${claim.claimCode})`,
          `${req.user!.fullName} assigned "${title}"${task.dueDate ? ` (due ${task.dueDate})` : ""}.`,
          assignee ? [assignee.userId] : undefined
        );
        return { taskId: task.id, discoveryCase: computeCaseSummary(c, req.user!.id) };
      });

      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.status(201).json(result);
    }
  );

  // Update task completion/notes
  app.patch(
    "/api/discovery/:caseId/tracked-claims/:claimId/tasks/:taskId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const taskId = String(req.params.taskId);
      const b = req.body ?? {};
      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to update claim tasks." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };
        const task = claim.tasks.find((t) => t.id === taskId);
        if (!task) return { status: 404 as const, error: "Task not found." };
        const now = new Date().toISOString();
        if (typeof b.completed === "boolean") {
          task.completed = b.completed;
          task.completedAt = b.completed ? now : null;
          task.completedByName = b.completed ? req.user!.fullName : "";
          addTimeline(
            claim,
            {
              eventType: "task",
              title: b.completed ? `Task completed: ${task.title}` : `Task reopened: ${task.title}`,
              details: `Updated by ${req.user!.fullName}.`,
              actorUserId: req.user!.id,
              actorName: req.user!.fullName,
            },
            now
          );
        }
        if (typeof b.notes === "string") task.notes = maskSensitiveInText(b.notes.trim()).slice(0, 400);
        task.updatedAt = now;
        claim.updatedAt = now;
        c.updatedAt = now;
        pushAudit(db, c, req.user!.id, req.user!.fullName, "Updated claim task", `${claim.claimCode}: ${task.title}`);
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });
      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Family comment on claim
  app.post(
    "/api/discovery/:caseId/tracked-claims/:claimId/comments",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const content = maskSensitiveInText(String(req.body?.content || "").trim()).slice(0, 800);
      if (!content) return res.status(400).json({ error: "Please enter a comment." });

      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "Viewers cannot post comments on claims." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };
        const now = new Date().toISOString();
        claim.comments.unshift({
          id: createId("ccm"),
          authorUserId: req.user!.id,
          authorName: req.user!.fullName,
          content,
          createdAt: now,
        });
        addTimeline(
          claim,
          { eventType: "comment", title: "Family comment added", details: content, actorUserId: req.user!.id, actorName: req.user!.fullName },
          now
        );
        claim.updatedAt = now;
        c.updatedAt = now;
        notifyFamilyMembers(
          db,
          c,
          req.user!.id,
          "comment",
          "familyActivity",
          `New comment on ${claim.claimCode}`,
          `${req.user!.fullName} commented on the ${claim.institutionName} claim.`
        );
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });
      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.status(201).json(result);
    }
  );

  // Guarded delete (blocks accidental removal of submitted/in-review/approved/settled/rejected/closed claims)
  app.delete(
    "/api/discovery/:caseId/tracked-claims/:claimId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const claimId = String(req.params.claimId);
      const confirmed = Boolean(req.body?.confirmed || req.query.confirmed === "true");
      if (!confirmed) {
        return res.status(400).json({ error: "Confirmation is required before deleting a claim record." });
      }
      const result = mutateDb((db) => {
        const c = db.discoveryCases.find((x) => x.id === caseId);
        if (!c) return { status: 404 as const, error: "Discovery case not found." };
        if (!canEditCase(c, req.user!.id)) {
          return { status: 403 as const, error: "You are not authorized to delete claims." };
        }
        const claim = (c.trackedClaims || []).find((x) => x.id === claimId);
        if (!claim) return { status: 404 as const, error: "Claim record not found." };
        if (PROTECTED_FROM_DELETE.has(claim.status)) {
          return {
            status: 409 as const,
            error: `Claims with status "${claim.status}" cannot be deleted to preserve the historical audit record.`,
          };
        }
        c.trackedClaims = (c.trackedClaims || []).filter((x) => x.id !== claimId);
        c.updatedAt = new Date().toISOString();
        pushAudit(db, c, req.user!.id, req.user!.fullName, "Deleted draft claim", `${claim.claimCode} (${claim.institutionName})`);
        return { discoveryCase: computeCaseSummary(c, req.user!.id) };
      });
      if ("error" in result) return res.status(result.status ?? 400).json({ error: result.error });
      return res.json(result);
    }
  );

  // Genuine downloadable PDF Case & Claim Tracking Report (masked identifiers!)
  app.get(
    "/api/discovery/:caseId/report.pdf",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const caseId = String(req.params.caseId);
      const db = readDb();
      const c = db.discoveryCases.find((x) => x.id === caseId);
      if (!c) return res.status(404).json({ error: "Discovery case not found." });
      if (!canViewCase(c, req.user!.id)) {
        return res.status(403).json({ error: "You are not authorized to export this report." });
      }

      const generatedAt = new Date().toISOString();
      const analytics = computeTrackerAnalytics(c);
      const safeFile = `${c.caseReferenceId.replace(/[^a-zA-Z0-9_-]/g, "_")}_claim_report.pdf`;

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${safeFile}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");

      const doc = new PDFDocument({ margin: 48, size: "A4" });
      doc.pipe(res);

      doc.fontSize(20).fillColor("#163C2E").text("Family Claim Helper — Claim Status Report");
      doc.moveDown(0.3);
      doc.fontSize(10).fillColor("#5B6963").text(`Case Reference: ${c.caseReferenceId} | Generated: ${generatedAt}`);
      doc.text("Sensitive identifiers (PAN, Aadhaar, account/policy numbers) are masked for privacy.");
      doc.text("Status records are maintained manually by authorized family members — not live bank/insurer feeds.");
      doc.moveDown(1);

      // Deceased & Claimant Summary
      doc.fontSize(13).fillColor("#14201C").text("Case Summary");
      doc.moveDown(0.3);
      doc.fontSize(10).fillColor("#2B3732");
      doc.text(`Deceased Person: ${c.deceased.fullName || "Not provided"}`);
      doc.text(`Date of Death: ${c.deceased.dateOfDeath || "Not provided"} | PAN (Masked): ${c.deceased.panMasked || "Not provided"} | Aadhaar: ${c.deceased.aadhaarLast4 ? "XXXX-XXXX-" + c.deceased.aadhaarLast4 : "Not provided"}`);
      doc.text(`Claimant: ${c.claimant.fullName || "Not provided"} (${c.claimant.relationship || "N/A"}, Capacity: ${c.claimant.capacity || "Not specified"})`);
      doc.text(`Total Claims: ${analytics.totalClaims} | Pending Family Actions: ${analytics.pendingFamilyActions} | Overdue Tasks: ${analytics.overdueTasks}`);
      doc.moveDown(0.9);

      // Identified Assets
      doc.fontSize(13).fillColor("#14201C").text(`Identified Assets (${c.possibleAssets.length})`);
      doc.moveDown(0.3);
      doc.fontSize(9.5).fillColor("#2B3732");
      if (c.possibleAssets.length === 0) {
        doc.text("No possible assets recorded.");
      } else {
        c.possibleAssets.forEach((p, idx) => {
          doc.text(
            `${idx + 1}. ${maskSensitiveInText(p.institutionName)} | ${p.assetCategory} | Ref: ${p.maskedReference} | Status: ${p.status}`
          );
        });
      }
      doc.moveDown(0.9);

      // Claim Records & Timelines
      const claims = c.trackedClaims || [];
      doc.fontSize(13).fillColor("#14201C").text(`Tracked Claims (${claims.length})`);
      doc.moveDown(0.3);
      if (claims.length === 0) {
        doc.fontSize(10).fillColor("#5B6963").text("No claim records created yet.");
      } else {
        claims.forEach((cl) => {
          doc.fontSize(11).fillColor("#163C2E").text(`${cl.claimCode} — ${maskSensitiveInText(cl.institutionName)} (${cl.assetCategory})`);
          doc.fontSize(9.5).fillColor("#2B3732");
          doc.text(`Status: ${cl.status} | Ref: ${cl.maskedReference} | Ack Ref: ${cl.acknowledgementRef || "None"}`);
          doc.text(`Claimant: ${cl.claimantName} | Coordinator: ${cl.coordinatorName || "Unassigned"} | Submitted: ${cl.submissionDate || "Not submitted"}`);
          if (cl.nomineeInfo) doc.text(`Nominee: ${maskSensitiveInText(cl.nomineeInfo)}`);
          if (cl.outcomeNotes) doc.text(`Outcome / Explanation: ${maskSensitiveInText(cl.outcomeNotes)}`);

          const pendingReqs = cl.docRequests.filter((r) => r.status === "Pending");
          if (pendingReqs.length > 0) {
            doc.text("Pending Document Requests:");
            pendingReqs.forEach((r) => {
              doc.text(`  • ${r.requestedDocName} (Due: ${r.dueDate || "No date"}, Assigned: ${r.assignedToName || "Unassigned"})`);
            });
          }

          const doneTasks = cl.tasks.filter((t) => t.completed);
          const openTasks = cl.tasks.filter((t) => !t.completed);
          doc.text(`Tasks: ${doneTasks.length} completed, ${openTasks.length} outstanding.`);
          if (openTasks.length > 0) {
            openTasks.forEach((t) => {
              doc.text(`  • [Open] ${t.title} (Due: ${t.dueDate || "No date"}, Assigned: ${t.assignedToName || "Unassigned"})`);
            });
          }

          doc.text("Timeline (latest events):");
          cl.timeline.slice(0, 6).forEach((ev) => {
            doc.text(`  - [${ev.timestamp.slice(0, 10)}] ${maskSensitiveInText(ev.title)} (${ev.actorName})`);
          });
          doc.moveDown(0.7);
        });
      }

      doc.moveDown(0.5);
      doc.fontSize(8.5).fillColor("#5B6963").text(
        "Disclaimer: This report is for family record-keeping only. Family Claim Helper is not affiliated with any bank, insurer, or regulator and does not determine legal ownership or guarantee claim settlements."
      );
      doc.end();
    }
  );
}

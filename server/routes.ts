import type { Express, Request, Response } from "express";
import {
  type AuthedRequest,
  VALID_ACCOUNT_TYPES,
  VALID_ROLES,
  createId,
  defaultPermissionsForRole,
  generateInviteCode,
  generateSessionToken,
  generateSixDigitCode,
  getActiveMembership,
  hasPermission,
  hashSecret,
  hashSessionToken,
  isValidEmail,
  maskReference,
  requireAuth,
  sanitizeUser,
  setSessionCookie,
  clearSessionCookie,
  verifySecret,
} from "./auth.ts";
import {
  type AccountType,
  type DatabaseSchema,
  type DbClaimCase,
  type DbNotificationPreferences,
  type MemberPermissions,
  type MemberRole,
  mutateDb,
  readDb,
} from "./db.ts";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VERIFY_TTL_MS = 15 * 60 * 1000;

function addAudit(
  db: DatabaseSchema,
  familyId: string,
  actorUserId: string,
  actorName: string,
  category: "auth" | "family" | "permission" | "asset" | "emergency" | "claim",
  action: string,
  details = ""
): void {
  db.auditLogs.unshift({
    id: createId("aud"),
    familyId,
    actorUserId,
    actorName,
    category,
    action,
    details: details.slice(0, 500),
    timestamp: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

function addNotification(
  db: DatabaseSchema,
  userId: string,
  familyId: string | null,
  title: string,
  message: string,
  type: "invite" | "emergency" | "security" | "info"
): void {
  db.notifications.unshift({
    id: createId("ntf"),
    userId,
    familyId,
    title: title.slice(0, 120),
    message: message.slice(0, 400),
    type,
    read: false,
    createdAt: new Date().toISOString(),
  });
  if (db.notifications.length > 500) {
    db.notifications = db.notifications.slice(0, 500);
  }
}

function issueToken(
  db: DatabaseSchema,
  userId: string,
  purpose: "email_verify" | "otp_verify" | "password_reset"
): string {
  // Invalidate prior unused tokens for same user + purpose
  const nowIso = new Date().toISOString();
  db.verificationTokens.forEach((t) => {
    if (t.userId === userId && t.purpose === purpose && !t.usedAt) {
      t.usedAt = nowIso;
    }
  });
  const code = generateSixDigitCode();
  const { salt, hash } = hashSecret(code);
  db.verificationTokens.unshift({
    id: createId("tok"),
    userId,
    purpose,
    codeSalt: salt,
    codeHash: hash,
    attempts: 0,
    maxAttempts: 5,
    expiresAt: new Date(Date.now() + VERIFY_TTL_MS).toISOString(),
    usedAt: null,
    createdAt: nowIso,
  });
  return code;
}

function consumeToken(
  db: DatabaseSchema,
  userId: string,
  purpose: "email_verify" | "otp_verify" | "password_reset",
  submittedCode: string
): { ok: boolean; error?: string } {
  const token = db.verificationTokens.find(
    (t) => t.userId === userId && t.purpose === purpose && !t.usedAt
  );
  if (!token) {
    return { ok: false, error: "No active verification code found. Please request a new code." };
  }
  if (new Date(token.expiresAt).getTime() <= Date.now()) {
    token.usedAt = new Date().toISOString();
    return { ok: false, error: "This verification code has expired. Please request a new one." };
  }
  if (token.attempts >= token.maxAttempts) {
    token.usedAt = new Date().toISOString();
    return { ok: false, error: "Too many incorrect attempts. Please request a new code." };
  }
  token.attempts += 1;
  const cleanCode = submittedCode.trim();
  if (!/^\d{6}$/.test(cleanCode) || !verifySecret(cleanCode, token.codeSalt, token.codeHash)) {
    return { ok: false, error: "Incorrect verification code. Please check and try again." };
  }
  token.usedAt = new Date().toISOString();
  return { ok: true };
}

function buildFamilySummary(db: DatabaseSchema, familyId: string, userId: string) {
  const family = db.families.find((f) => f.id === familyId);
  if (!family) return null;
  const members = db.familyMembers.filter((m) => m.familyId === familyId);
  const myMembership = members.find((m) => m.userId === userId && m.status === "Active");
  if (!myMembership) return null;

  const assets = db.vaultAssets
    .filter((a) => a.familyId === familyId)
    .map((a) => ({
      ...a,
      referenceMasked: maskReference(a.referenceNumber),
    }));

  const emergencyRequests = db.emergencyRequests.filter((r) => r.familyId === familyId);
  const auditLogs = db.auditLogs.filter((l) => l.familyId === familyId).slice(0, 80);

  const canSeeFullMembers =
    myMembership.role === "Primary Account Holder" || myMembership.permissions.canManageMembers;

  const sanitizedMembers = members.map((m) => ({
    id: m.id,
    familyId: m.familyId,
    userId: m.userId,
    fullName: m.fullName,
    email: m.email,
    mobileNumber: m.mobileNumber,
    relationship: m.relationship,
    role: m.role,
    permissions: m.permissions,
    status: m.status,
    // Expose inviteCode only to managers for pending invites so they can share the link
    inviteCode:
      canSeeFullMembers && m.status === "Pending" ? m.inviteCode : null,
    joinedAt: m.joinedAt,
    createdAt: m.createdAt,
  }));

  const vaultMappings = db.nomineeMappings.filter((m) => m.familyId === familyId);
  const vaultBanks = db.bankAccounts.filter((b) => b.familyId === familyId);
  const vaultPolicies = db.insurancePolicies.filter((p) => p.familyId === familyId);
  const vaultInvestments = db.investments.filter((i) => i.familyId === familyId);
  const vaultProperties = db.propertyLiabilities.filter((p) => p.familyId === familyId);

  const phase1Nominated = assets.filter((a) => a.nomineeName.trim().length > 0).length;
  const phase2Nominated =
    vaultBanks.filter(
      (b) => b.nomineeName.trim().length > 0 || vaultMappings.some((m) => m.assetKind === "bank" && m.assetId === b.id)
    ).length +
    vaultPolicies.filter(
      (p) => p.nomineeName.trim().length > 0 || vaultMappings.some((m) => m.assetKind === "insurance" && m.assetId === p.id)
    ).length +
    vaultInvestments.filter(
      (i) => i.nomineeName.trim().length > 0 || vaultMappings.some((m) => m.assetKind === "investment" && m.assetId === i.id)
    ).length +
    vaultProperties.filter(
      (p) => p.nomineeName.trim().length > 0 || vaultMappings.some((m) => m.assetKind === "property" && m.assetId === p.id)
    ).length;

  const combinedTotalAssets =
    assets.length + vaultBanks.length + vaultPolicies.length + vaultInvestments.length + vaultProperties.length;
  const combinedNominated = phase1Nominated + phase2Nominated;

  return {
    family,
    myMembership: {
      id: myMembership.id,
      role: myMembership.role,
      relationship: myMembership.relationship,
      permissions: myMembership.permissions,
    },
    members: sanitizedMembers,
    assets: myMembership.permissions.canViewAssets || myMembership.role === "Primary Account Holder"
      ? assets
      : [],
    emergencyRequests,
    auditLogs,
    metrics: {
      totalActiveMembers: members.filter((m) => m.status === "Active").length,
      pendingInvitations: members.filter((m) => m.status === "Pending").length,
      totalAssets: combinedTotalAssets,
      nominatedAssets: combinedNominated,
      nomineeCompletionPct:
        combinedTotalAssets > 0 ? Math.round((combinedNominated / combinedTotalAssets) * 100) : 0,
      openEmergencyRequests: emergencyRequests.filter(
        (r) => r.status === "Submitted" || r.status === "Under Review"
      ).length,
    },
  };
}

export function registerApiRoutes(app: Express): void {
  // ---------------- AUTHENTICATION ----------------

  app.post("/api/auth/signup", (req: Request, res: Response) => {
    const {
      fullName,
      email,
      mobileNumber,
      password,
      confirmPassword,
      country,
      preferredLanguage,
      accountType,
    } = req.body ?? {};

    const cleanName = typeof fullName === "string" ? fullName.trim() : "";
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const cleanMobile = typeof mobileNumber === "string" ? mobileNumber.trim() : "";
    const cleanCountry = typeof country === "string" ? country.trim() : "India";
    const cleanLanguage = typeof preferredLanguage === "string" ? preferredLanguage.trim() : "English";
    const cleanAccountType: AccountType = VALID_ACCOUNT_TYPES.includes(accountType)
      ? accountType
      : "Primary Account Holder";

    if (cleanName.length < 2 || cleanName.length > 120) {
      return res.status(400).json({ error: "Please enter your full legal name (2–120 characters)." });
    }
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (cleanMobile.length < 7 || cleanMobile.length > 20) {
      return res.status(400).json({ error: "Please enter a valid mobile number." });
    }
    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters long." });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: "Password and confirm password do not match." });
    }

    const result = mutateDb((db) => {
      if (db.users.some((u) => u.email === cleanEmail)) {
        return { error: "An account with this email already exists. Please log in instead." };
      }

      const now = new Date().toISOString();
      const { salt, hash } = hashSecret(password);
      const userId = createId("usr");

      const newUser = {
        id: userId,
        fullName: cleanName,
        email: cleanEmail,
        mobileNumber: cleanMobile,
        country: cleanCountry.slice(0, 80),
        preferredLanguage: cleanLanguage.slice(0, 40),
        accountType: cleanAccountType,
        passwordSalt: salt,
        passwordHash: hash,
        emailVerified: false,
        phoneVerified: false,
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(newUser);

      // Issue initial email verification code & mobile OTP code
      const emailVerifyCode = issueToken(db, userId, "email_verify");
      const otpCode = issueToken(db, userId, "otp_verify");

      // Prune expired sessions and create new session token
      const nowMs = Date.now();
      db.sessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > nowMs);
      const rawToken = generateSessionToken();
      db.sessions.push({
        tokenHash: hashSessionToken(rawToken),
        userId,
        createdAt: now,
        expiresAt: new Date(nowMs + SESSION_TTL_MS).toISOString(),
      });

      // Notify if any pending family invitations already match this email
      const matchingInvites = db.familyMembers.filter(
        (m) => m.email === cleanEmail && m.status === "Pending"
      );
      matchingInvites.forEach((inv) => {
        const fam = db.families.find((f) => f.id === inv.familyId);
        addNotification(
          db,
          userId,
          inv.familyId,
          "Pending family invitation",
          `You have a pending invitation to join ${fam?.familyName ?? "a family group"} as ${inv.role}.`,
          "invite"
        );
      });

      addNotification(
        db,
        userId,
        null,
        "Verify your email and mobile",
        "Complete email and OTP verification from your profile to strengthen family account security.",
        "security"
      );

      return {
        token: rawToken,
        user: sanitizeUser(newUser),
        previewDelivery: {
          note: "Preview delivery (no external email/SMS provider configured). Use these one-time codes to complete verification.",
          emailVerifyCode,
          otpCode,
        },
      };
    });

    if ("error" in result) {
      return res.status(409).json({ error: result.error });
    }
    setSessionCookie(req, res, result.token, SESSION_TTL_MS);
    return res.status(201).json(result);
  });

  app.post("/api/auth/login", (req: Request, res: Response) => {
    const { email, password } = req.body ?? {};
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!isValidEmail(cleanEmail) || typeof password !== "string" || !password) {
      return res.status(400).json({ error: "Please enter a valid email and password." });
    }

    const result = mutateDb((db) => {
      const user = db.users.find((u) => u.email === cleanEmail);
      if (!user || !verifySecret(password, user.passwordSalt, user.passwordHash)) {
        return { error: "Invalid email or password." };
      }

      const nowMs = Date.now();
      db.sessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > nowMs);
      const rawToken = generateSessionToken();
      const now = new Date().toISOString();
      db.sessions.push({
        tokenHash: hashSessionToken(rawToken),
        userId: user.id,
        createdAt: now,
        expiresAt: new Date(nowMs + SESSION_TTL_MS).toISOString(),
      });

      return { token: rawToken, user: sanitizeUser(user) };
    });

    if ("error" in result) {
      return res.status(401).json({ error: result.error });
    }
    setSessionCookie(req, res, result.token, SESSION_TTL_MS);
    return res.json(result);
  });

  app.post("/api/auth/logout", requireAuth, (req: AuthedRequest, res: Response) => {
    mutateDb((db) => {
      db.sessions = db.sessions.filter((s) => s.tokenHash !== req.sessionTokenHash);
    });
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  app.get("/api/auth/me", requireAuth, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const user = req.user!;
    const unreadNotifications = db.notifications.filter(
      (n) => n.userId === user.id && !n.read && !n.dismissed
    ).length;
    const pendingInvites = db.familyMembers
      .filter((m) => m.email === user.email && m.status === "Pending")
      .map((m) => ({
        id: m.id,
        familyId: m.familyId,
        familyName: db.families.find((f) => f.id === m.familyId)?.familyName ?? "Family Group",
        relationship: m.relationship,
        role: m.role,
        inviteCode: m.inviteCode,
        createdAt: m.createdAt,
      }));
    return res.json({
      user: sanitizeUser(user),
      unreadNotifications,
      pendingInvites,
    });
  });

  // Update basic user profile fields
  app.patch("/api/auth/profile", requireAuth, (req: AuthedRequest, res: Response) => {
    const { fullName, mobileNumber, country, preferredLanguage, accountType } = req.body ?? {};
    const updatedUser = mutateDb((db) => {
      const user = db.users.find((u) => u.id === req.user!.id);
      if (!user) return null;
      if (typeof fullName === "string" && fullName.trim().length >= 2) {
        user.fullName = fullName.trim().slice(0, 120);
      }
      if (typeof mobileNumber === "string" && mobileNumber.trim().length >= 7) {
        const nextMobile = mobileNumber.trim().slice(0, 20);
        if (nextMobile !== user.mobileNumber) {
          user.mobileNumber = nextMobile;
          user.phoneVerified = false;
        }
      }
      if (typeof country === "string" && country.trim()) {
        user.country = country.trim().slice(0, 80);
      }
      if (typeof preferredLanguage === "string" && preferredLanguage.trim()) {
        user.preferredLanguage = preferredLanguage.trim().slice(0, 40);
      }
      if (VALID_ACCOUNT_TYPES.includes(accountType)) {
        user.accountType = accountType;
      }
      user.updatedAt = new Date().toISOString();
      return sanitizeUser(user);
    });
    if (!updatedUser) return res.status(404).json({ error: "User not found." });
    return res.json({ user: updatedUser });
  });

  // Email verification request & verify
  app.post("/api/auth/request-email-verification", requireAuth, (req: AuthedRequest, res: Response) => {
    const code = mutateDb((db) => issueToken(db, req.user!.id, "email_verify"));
    return res.json({
      message: "A 6-digit email verification code has been generated.",
      previewCode: code,
      previewNote: "Preview delivery (no external email gateway connected).",
    });
  });

  app.post("/api/auth/verify-email", requireAuth, (req: AuthedRequest, res: Response) => {
    const { code } = req.body ?? {};
    if (typeof code !== "string") {
      return res.status(400).json({ error: "Please enter the 6-digit verification code." });
    }
    const result = mutateDb((db) => {
      const check = consumeToken(db, req.user!.id, "email_verify", code);
      if (!check.ok) return { error: check.error };
      const user = db.users.find((u) => u.id === req.user!.id);
      if (!user) return { error: "Account not found." };
      user.emailVerified = true;
      user.updatedAt = new Date().toISOString();
      addNotification(
        db,
        user.id,
        null,
        "Email verified",
        "Your email address has been verified successfully.",
        "security"
      );
      return { user: sanitizeUser(user) };
    });
    if ("error" in result) return res.status(400).json({ error: result.error });
    return res.json(result);
  });

  // Mobile OTP request & verify
  app.post("/api/auth/request-otp", requireAuth, (req: AuthedRequest, res: Response) => {
    const code = mutateDb((db) => issueToken(db, req.user!.id, "otp_verify"));
    return res.json({
      message: "A 6-digit OTP code has been generated for your registered mobile number.",
      previewCode: code,
      previewNote: "Preview delivery (no external SMS gateway connected).",
    });
  });

  app.post("/api/auth/verify-otp", requireAuth, (req: AuthedRequest, res: Response) => {
    const { code } = req.body ?? {};
    if (typeof code !== "string") {
      return res.status(400).json({ error: "Please enter the 6-digit OTP code." });
    }
    const result = mutateDb((db) => {
      const check = consumeToken(db, req.user!.id, "otp_verify", code);
      if (!check.ok) return { error: check.error };
      const user = db.users.find((u) => u.id === req.user!.id);
      if (!user) return { error: "Account not found." };
      user.phoneVerified = true;
      user.updatedAt = new Date().toISOString();
      addNotification(
        db,
        user.id,
        null,
        "Mobile number verified",
        "Your mobile OTP verification is complete.",
        "security"
      );
      return { user: sanitizeUser(user) };
    });
    if ("error" in result) return res.status(400).json({ error: result.error });
    return res.json(result);
  });

  // Forgot & Reset Password
  app.post("/api/auth/forgot-password", (req: Request, res: Response) => {
    const { email } = req.body ?? {};
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    const outcome = mutateDb((db) => {
      const user = db.users.find((u) => u.email === cleanEmail);
      if (!user) {
        return { found: false as const };
      }
      const code = issueToken(db, user.id, "password_reset");
      return { found: true as const, code };
    });
    return res.json({
      message: "If an account exists for that email, a 6-digit password reset code has been generated.",
      ...(outcome.found
        ? {
            previewCode: outcome.code,
            previewNote: "Preview delivery (no external email gateway connected).",
          }
        : {}),
    });
  });

  app.post("/api/auth/reset-password", (req: Request, res: Response) => {
    const { email, code, newPassword, confirmPassword } = req.body ?? {};
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (typeof code !== "string") {
      return res.status(400).json({ error: "Please enter the 6-digit reset code." });
    }
    if (typeof newPassword !== "string" || newPassword.length < 8) {
      return res.status(400).json({ error: "New password must be at least 8 characters long." });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: "New password and confirmation do not match." });
    }

    const result = mutateDb((db) => {
      const user = db.users.find((u) => u.email === cleanEmail);
      if (!user) {
        return { error: "Invalid email or reset code." };
      }
      const check = consumeToken(db, user.id, "password_reset", code);
      if (!check.ok) {
        return { error: check.error };
      }
      const { salt, hash } = hashSecret(newPassword);
      user.passwordSalt = salt;
      user.passwordHash = hash;
      user.updatedAt = new Date().toISOString();
      // Revoke existing sessions on password reset
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);
      addNotification(
        db,
        user.id,
        null,
        "Password updated",
        "Your account password was reset and previous sessions were signed out.",
        "security"
      );
      return { ok: true };
    });

    if ("error" in result) return res.status(400).json({ error: result.error });
    return res.json({ message: "Password reset successfully. Please sign in with your new password." });
  });

  // ---------------- FAMILIES & DASHBOARD ----------------

  app.get("/api/families", requireAuth, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const user = req.user!;
    const memberships = db.familyMembers.filter(
      (m) => m.userId === user.id && m.status === "Active"
    );
    const families = memberships
      .map((m) => buildFamilySummary(db, m.familyId, user.id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    const pendingInvites = db.familyMembers
      .filter((m) => m.email === user.email && m.status === "Pending")
      .map((m) => ({
        id: m.id,
        familyId: m.familyId,
        familyName: db.families.find((f) => f.id === m.familyId)?.familyName ?? "Family Group",
        relationship: m.relationship,
        role: m.role,
        inviteCode: m.inviteCode,
        createdAt: m.createdAt,
      }));

    return res.json({ families, pendingInvites });
  });

  app.post("/api/families", requireAuth, (req: AuthedRequest, res: Response) => {
    const { familyName, emergencyContactName, emergencyContactPhone, emergencyNotes } = req.body ?? {};
    const cleanFamilyName = typeof familyName === "string" ? familyName.trim() : "";
    if (cleanFamilyName.length < 2 || cleanFamilyName.length > 100) {
      return res.status(400).json({ error: "Please enter a family group name (2–100 characters)." });
    }

    const summary = mutateDb((db) => {
      const user = req.user!;
      const now = new Date().toISOString();
      const familyId = createId("fam");

      db.families.push({
        id: familyId,
        familyName: cleanFamilyName,
        ownerUserId: user.id,
        emergencyContactName: typeof emergencyContactName === "string" ? emergencyContactName.trim().slice(0, 120) : "",
        emergencyContactPhone: typeof emergencyContactPhone === "string" ? emergencyContactPhone.trim().slice(0, 24) : "",
        emergencyNotes: typeof emergencyNotes === "string" ? emergencyNotes.trim().slice(0, 1000) : "",
        onboardingComplete: true,
        createdAt: now,
        updatedAt: now,
      });

      db.familyMembers.push({
        id: createId("mem"),
        familyId,
        userId: user.id,
        fullName: user.fullName,
        email: user.email,
        mobileNumber: user.mobileNumber,
        relationship: "Primary Account Holder",
        role: "Primary Account Holder",
        permissions: defaultPermissionsForRole("Primary Account Holder"),
        status: "Active",
        inviteCode: null,
        invitedByUserId: user.id,
        joinedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      addAudit(
        db,
        familyId,
        user.id,
        user.fullName,
        "family",
        "Created family group",
        `Initialized "${cleanFamilyName}" with ${user.fullName} as Primary Account Holder.`
      );

      return buildFamilySummary(db, familyId, user.id);
    });

    return res.status(201).json({ familySummary: summary });
  });

  app.patch("/api/families/:familyId", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const membership = getActiveMembership(familyId, req.user!.id);
    if (!membership || membership.role !== "Primary Account Holder") {
      return res.status(403).json({ error: "Only the Primary Account Holder can edit family settings." });
    }

    const { familyName, emergencyContactName, emergencyContactPhone, emergencyNotes } = req.body ?? {};
    const summary = mutateDb((db) => {
      const fam = db.families.find((f) => f.id === familyId);
      if (!fam) return null;
      if (typeof familyName === "string" && familyName.trim().length >= 2) {
        fam.familyName = familyName.trim().slice(0, 100);
      }
      if (typeof emergencyContactName === "string") {
        fam.emergencyContactName = emergencyContactName.trim().slice(0, 120);
      }
      if (typeof emergencyContactPhone === "string") {
        fam.emergencyContactPhone = emergencyContactPhone.trim().slice(0, 24);
      }
      if (typeof emergencyNotes === "string") {
        fam.emergencyNotes = emergencyNotes.trim().slice(0, 1000);
      }
      fam.updatedAt = new Date().toISOString();
      addAudit(db, familyId, req.user!.id, req.user!.fullName, "family", "Updated family profile", "Updated family details or emergency contact notes.");
      return buildFamilySummary(db, familyId, req.user!.id);
    });

    if (!summary) return res.status(404).json({ error: "Family group not found." });
    return res.json({ familySummary: summary });
  });

  // ---------------- MEMBERS & INVITATIONS ----------------

  app.post("/api/families/:familyId/invitations", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const actor = getActiveMembership(familyId, req.user!.id);
    if (!hasPermission(actor, "canManageMembers")) {
      return res.status(403).json({ error: "You do not have permission to invite family members." });
    }

    const { fullName, email, mobileNumber, relationship, role, permissions } = req.body ?? {};
    const cleanName = typeof fullName === "string" ? fullName.trim() : "";
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const cleanRel: AccountType = VALID_ACCOUNT_TYPES.includes(relationship)
      ? relationship
      : "Other Trusted Family Member";
    const cleanRole: MemberRole =
      VALID_ROLES.includes(role) && role !== "Primary Account Holder"
        ? role
        : "Authorized Family Member";

    if (cleanName.length < 2) {
      return res.status(400).json({ error: "Please enter the family member's name." });
    }
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }

    const basePerms = defaultPermissionsForRole(cleanRole);
    const finalPerms: MemberPermissions =
      cleanRole === "Authorized Family Member" && permissions && typeof permissions === "object"
        ? {
            canViewAssets: Boolean(permissions.canViewAssets ?? basePerms.canViewAssets),
            canEditAssets: Boolean(permissions.canEditAssets ?? basePerms.canEditAssets),
            canManageMembers: Boolean(permissions.canManageMembers ?? basePerms.canManageMembers),
            canManageClaims: Boolean(permissions.canManageClaims ?? basePerms.canManageClaims),
            canReviewEmergency: Boolean(permissions.canReviewEmergency ?? basePerms.canReviewEmergency),
          }
        : basePerms;

    const outcome = mutateDb((db) => {
      const fam = db.families.find((f) => f.id === familyId);
      if (!fam) return { error: "Family group not found.", status: 404 };
      const existingMember = db.familyMembers.find(
        (m) => m.familyId === familyId && m.email === cleanEmail && m.status !== "Rejected"
      );
      if (existingMember) {
        return { error: "A member or pending invitation with this email already exists in this family.", status: 409 };
      }

      const inviteCode = generateInviteCode();
      const now = new Date().toISOString();
      const member = {
        id: createId("mem"),
        familyId,
        userId: null,
        fullName: cleanName.slice(0, 120),
        email: cleanEmail,
        mobileNumber: typeof mobileNumber === "string" ? mobileNumber.trim().slice(0, 20) : "",
        relationship: cleanRel,
        role: cleanRole,
        permissions: finalPerms,
        status: "Pending" as const,
        inviteCode,
        invitedByUserId: req.user!.id,
        joinedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      db.familyMembers.push(member);

      const existingUser = db.users.find((u) => u.email === cleanEmail);
      if (existingUser) {
        addNotification(
          db,
          existingUser.id,
          familyId,
          "Family invitation received",
          `${req.user!.fullName} invited you to join ${fam.familyName} as ${cleanRole}.`,
          "invite"
        );
      }

      addAudit(
        db,
        familyId,
        req.user!.id,
        req.user!.fullName,
        "family",
        "Invited family member",
        `Invited ${cleanName} (${cleanEmail}) as ${cleanRel} · Role: ${cleanRole}.`
      );

      return {
        inviteCode,
        familySummary: buildFamilySummary(db, familyId, req.user!.id),
      };
    });

    if ("error" in outcome) {
      return res.status(outcome.status || 400).json({ error: outcome.error });
    }
    return res.status(201).json(outcome);
  });

  // Lookup invitation by code (for invite link preview)
  app.get("/api/invitations/:inviteCode", requireAuth, (req: AuthedRequest, res: Response) => {
    const code = String(req.params.inviteCode).trim();
    const db = readDb();
    const invite = db.familyMembers.find((m) => m.inviteCode === code && m.status === "Pending");
    if (!invite) {
      return res.status(404).json({ error: "Invitation link is invalid or already handled." });
    }
    const fam = db.families.find((f) => f.id === invite.familyId);
    return res.json({
      invitation: {
        id: invite.id,
        familyId: invite.familyId,
        familyName: fam?.familyName ?? "Family Group",
        email: invite.email,
        relationship: invite.relationship,
        role: invite.role,
        createdAt: invite.createdAt,
      },
    });
  });

  // Accept or Reject an invitation (either by memberId matching logged-in email or inviteCode)
  app.post("/api/invitations/:inviteCode/respond", requireAuth, (req: AuthedRequest, res: Response) => {
    const code = String(req.params.inviteCode).trim();
    const { decision } = req.body ?? {};
    if (decision !== "accept" && decision !== "reject") {
      return res.status(400).json({ error: "Decision must be 'accept' or 'reject'." });
    }

    const outcome = mutateDb((db) => {
      const user = req.user!;
      const invite = db.familyMembers.find(
        (m) =>
          (m.inviteCode === code || m.id === code) &&
          m.status === "Pending" &&
          m.email === user.email
      );
      if (!invite) {
        return { error: "No matching pending invitation found for your account email." };
      }

      const now = new Date().toISOString();
      invite.updatedAt = now;
      invite.inviteCode = null;
      if (decision === "accept") {
        invite.status = "Active";
        invite.userId = user.id;
        invite.fullName = user.fullName;
        invite.mobileNumber = user.mobileNumber;
        invite.joinedAt = now;
      } else {
        invite.status = "Rejected";
      }

      const fam = db.families.find((f) => f.id === invite.familyId);
      if (fam) {
        addNotification(
          db,
          fam.ownerUserId,
          fam.id,
          decision === "accept" ? "Invitation accepted" : "Invitation declined",
          `${user.fullName} ${decision === "accept" ? "joined" : "declined to join"} ${fam.familyName}.`,
          "invite"
        );
      }

      addAudit(
        db,
        invite.familyId,
        user.id,
        user.fullName,
        "family",
        decision === "accept" ? "Accepted invitation" : "Rejected invitation",
        `${user.fullName} (${user.email}) ${decision === "accept" ? "accepted" : "rejected"} the invitation.`
      );

      return {
        ok: true,
        decision,
        familyId: invite.familyId,
        familySummary: decision === "accept" ? buildFamilySummary(db, invite.familyId, user.id) : null,
      };
    });

    if ("error" in outcome) {
      return res.status(404).json({ error: outcome.error });
    }
    return res.json(outcome);
  });

  // Update member role & granular permissions (Primary Account Holder only)
  app.patch(
    "/api/families/:familyId/members/:memberId/permissions",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const familyId = String(req.params.familyId);
      const memberId = String(req.params.memberId);
      const actor = getActiveMembership(familyId, req.user!.id);
      if (!actor || actor.role !== "Primary Account Holder") {
        return res.status(403).json({
          error: "Only the Primary Account Holder can modify member roles and permissions.",
        });
      }

      const { role, permissions } = req.body ?? {};
      const outcome = mutateDb((db) => {
        const target = db.familyMembers.find(
          (m) => m.id === memberId && m.familyId === familyId
        );
        if (!target) return { error: "Family member not found.", status: 404 };
        if (target.role === "Primary Account Holder") {
          return { error: "Primary Account Holder permissions cannot be downgraded.", status: 400 };
        }

        if (VALID_ROLES.includes(role) && role !== "Primary Account Holder") {
          target.role = role;
        }
        const defaults = defaultPermissionsForRole(target.role);
        target.permissions = permissions && typeof permissions === "object"
          ? {
              canViewAssets: Boolean(permissions.canViewAssets ?? defaults.canViewAssets),
              canEditAssets: Boolean(permissions.canEditAssets ?? defaults.canEditAssets),
              canManageMembers: Boolean(permissions.canManageMembers ?? defaults.canManageMembers),
              canManageClaims: Boolean(permissions.canManageClaims ?? defaults.canManageClaims),
              canReviewEmergency: Boolean(permissions.canReviewEmergency ?? defaults.canReviewEmergency),
            }
          : defaults;
        target.updatedAt = new Date().toISOString();

        if (target.userId) {
          addNotification(
            db,
            target.userId,
            familyId,
            "Permissions updated",
            `Your role is now ${target.role}. Check Access & Permissions for details.`,
            "security"
          );
        }

        addAudit(
          db,
          familyId,
          req.user!.id,
          req.user!.fullName,
          "permission",
          "Updated member permissions",
          `Updated ${target.fullName} to role ${target.role}.`
        );

        return { familySummary: buildFamilySummary(db, familyId, req.user!.id) };
      });

      if ("error" in outcome) {
        return res.status(outcome.status || 400).json({ error: outcome.error });
      }
      return res.json(outcome);
    }
  );

  // ---------------- VAULT ASSETS ----------------

  app.post("/api/families/:familyId/assets", requireAuth, (req: AuthedRequest, res: Response) => {
    const familyId = String(req.params.familyId);
    const actor = getActiveMembership(familyId, req.user!.id);
    if (!hasPermission(actor, "canEditAssets")) {
      return res.status(403).json({ error: "You do not have permission to add financial assets." });
    }

    const { category, institution, referenceNumber, nomineeName, nomineeRelation, documentNote } = req.body ?? {};
    const cleanInst = typeof institution === "string" ? institution.trim() : "";
    if (!cleanInst) {
      return res.status(400).json({ error: "Please enter the financial institution name." });
    }

    const summary = mutateDb((db) => {
      const now = new Date().toISOString();
      db.vaultAssets.unshift({
        id: createId("ast"),
        familyId,
        category: typeof category === "string" ? category.slice(0, 60) : "Bank Accounts",
        institution: cleanInst.slice(0, 120),
        referenceNumber: typeof referenceNumber === "string" ? referenceNumber.trim().slice(0, 60) : "",
        nomineeName: typeof nomineeName === "string" ? nomineeName.trim().slice(0, 120) : "",
        nomineeRelation: typeof nomineeRelation === "string" ? nomineeRelation.trim().slice(0, 60) : "",
        documentNote: typeof documentNote === "string" ? documentNote.trim().slice(0, 300) : "",
        createdByUserId: req.user!.id,
        createdAt: now,
        updatedAt: now,
      });

      addAudit(
        db,
        familyId,
        req.user!.id,
        req.user!.fullName,
        "asset",
        "Added financial asset record",
        `Recorded ${cleanInst} (${String(category || "Bank Accounts")}).`
      );

      return buildFamilySummary(db, familyId, req.user!.id);
    });

    return res.status(201).json({ familySummary: summary });
  });

  app.delete(
    "/api/families/:familyId/assets/:assetId",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const familyId = String(req.params.familyId);
      const assetId = String(req.params.assetId);
      const actor = getActiveMembership(familyId, req.user!.id);
      if (!hasPermission(actor, "canEditAssets")) {
        return res.status(403).json({ error: "You do not have permission to remove financial assets." });
      }

      const outcome = mutateDb((db) => {
        const asset = db.vaultAssets.find((a) => a.id === assetId && a.familyId === familyId);
        if (!asset) return { error: "Asset record not found." };
        db.vaultAssets = db.vaultAssets.filter((a) => a.id !== assetId);
        addAudit(
          db,
          familyId,
          req.user!.id,
          req.user!.fullName,
          "asset",
          "Removed financial asset record",
          `Removed ${asset.institution} (${asset.category}).`
        );
        return { familySummary: buildFamilySummary(db, familyId, req.user!.id) };
      });
      if ("error" in outcome) return res.status(404).json({ error: outcome.error });
      return res.json(outcome);
    }
  );

  // ---------------- EMERGENCY ACCESS REQUESTS ----------------

  app.post(
    "/api/families/:familyId/emergency-requests",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const familyId = String(req.params.familyId);
      const actor = getActiveMembership(familyId, req.user!.id);
      if (!actor) {
        return res.status(403).json({ error: "Only active family members can submit an emergency access request." });
      }

      const {
        reason,
        incidentDate,
        narrative,
        identityVerificationType,
        identityDocLast4,
        identityDeclarationAccepted,
        evidenceItems,
      } = req.body ?? {};

      if (reason !== "Passing" && reason !== "Incapacity") {
        return res.status(400).json({ error: "Please select whether the request relates to passing or incapacity." });
      }
      if (!incidentDate || typeof incidentDate !== "string") {
        return res.status(400).json({ error: "Please provide the relevant incident date." });
      }
      if (typeof narrative !== "string" || narrative.trim().length < 20) {
        return res.status(400).json({ error: "Please provide a clear description (at least 20 characters)." });
      }
      if (!identityDeclarationAccepted) {
        return res.status(400).json({ error: "You must confirm the identity declaration before submitting." });
      }
      if (typeof identityDocLast4 !== "string" || identityDocLast4.trim().length < 4) {
        return res.status(400).json({ error: "Please enter the last 4 characters of your identity document." });
      }

      const cleanEvidence = Array.isArray(evidenceItems)
        ? evidenceItems.slice(0, 10).map((item) => ({
            id: createId("ev"),
            fileName: String(item?.fileName || "Supporting document").slice(0, 160),
            fileType: String(item?.fileType || "document").slice(0, 80),
            sizeLabel: String(item?.sizeLabel || "—").slice(0, 40),
            note: String(item?.note || "").slice(0, 300),
            uploadedAt: new Date().toISOString(),
          }))
        : [];

      if (cleanEvidence.length === 0) {
        return res.status(400).json({ error: "Please attach or document at least one piece of supporting evidence." });
      }

      const summary = mutateDb((db) => {
        const now = new Date().toISOString();
        const requestRecord = {
          id: createId("emg"),
          familyId,
          requesterUserId: req.user!.id,
          requesterName: req.user!.fullName,
          requesterEmail: req.user!.email,
          reason: reason as "Passing" | "Incapacity",
          incidentDate: incidentDate.slice(0, 20),
          narrative: narrative.trim().slice(0, 1500),
          identityVerificationType: String(identityVerificationType || "Government Photo ID").slice(0, 80),
          identityDocLast4: identityDocLast4.trim().slice(-4),
          identityDeclarationAccepted: true,
          identityOtpVerified: req.user!.phoneVerified,
          evidenceItems: cleanEvidence,
          status: "Submitted" as const,
          // CRITICAL: Never automatically unlock the vault upon reporting a death or incapacity!
          vaultUnlocked: false,
          reviewedByUserId: null,
          reviewedByName: null,
          reviewerNotes: "",
          createdAt: now,
          updatedAt: now,
        };
        db.emergencyRequests.unshift(requestRecord);

        // Notify Primary Holder & emergency reviewers
        const reviewers = db.familyMembers.filter(
          (m) =>
            m.familyId === familyId &&
            m.status === "Active" &&
            m.userId &&
            m.userId !== req.user!.id &&
            (m.role === "Primary Account Holder" || m.permissions.canReviewEmergency)
        );
        reviewers.forEach((rev) => {
          addNotification(
            db,
            rev.userId!,
            familyId,
            "Emergency access request submitted",
            `${req.user!.fullName} submitted an emergency access request (${reason}). The vault remains locked pending manual review.`,
            "emergency"
          );
        });

        addAudit(
          db,
          familyId,
          req.user!.id,
          req.user!.fullName,
          "emergency",
          "Submitted emergency access request",
          `Reason: ${reason}. Evidence attached: ${cleanEvidence.length}. Vault remains locked pending authorized review.`
        );

        return buildFamilySummary(db, familyId, req.user!.id);
      });

      return res.status(201).json({ familySummary: summary });
    }
  );

  app.post(
    "/api/families/:familyId/emergency-requests/:requestId/review",
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const familyId = String(req.params.familyId);
      const requestId = String(req.params.requestId);
      const actor = getActiveMembership(familyId, req.user!.id);
      if (!hasPermission(actor, "canReviewEmergency")) {
        return res.status(403).json({
          error: "You do not have permission to review emergency access requests.",
        });
      }

      const { decision, reviewerNotes } = req.body ?? {};
      if (!["Under Review", "Approved", "Rejected"].includes(decision)) {
        return res.status(400).json({ error: "Invalid review decision." });
      }

      const outcome = mutateDb((db) => {
        const record = db.emergencyRequests.find(
          (r) => r.id === requestId && r.familyId === familyId
        );
        if (!record) return { error: "Emergency request not found.", status: 404 };

        // Prevent self-approval by the requester!
        if (record.requesterUserId === req.user!.id && decision === "Approved") {
          return {
            error: "Requesters cannot approve their own emergency access request.",
            status: 403,
          };
        }

        if (record.status === "Approved" || record.status === "Rejected") {
          return {
            error: "This request has already reached a final review decision.",
            status: 409,
          };
        }

        record.status = decision;
        record.reviewedByUserId = req.user!.id;
        record.reviewedByName = req.user!.fullName;
        record.reviewerNotes = typeof reviewerNotes === "string" ? reviewerNotes.trim().slice(0, 800) : "";
        // Explicit controlled approval only
        record.vaultUnlocked = decision === "Approved";
        record.updatedAt = new Date().toISOString();

        addNotification(
          db,
          record.requesterUserId,
          familyId,
          `Emergency request ${decision.toLowerCase()}`,
          `${req.user!.fullName} marked your request as "${decision}".${
            record.reviewerNotes ? ` Note: ${record.reviewerNotes}` : ""
          }`,
          "emergency"
        );

        addAudit(
          db,
          familyId,
          req.user!.id,
          req.user!.fullName,
          "emergency",
          `Emergency request marked ${decision}`,
          `Request by ${record.requesterName}. ${record.vaultUnlocked ? "Controlled vault access granted." : "Vault remains locked."}`
        );

        return { familySummary: buildFamilySummary(db, familyId, req.user!.id) };
      });

      if ("error" in outcome) {
        return res.status(outcome.status || 400).json({ error: outcome.error });
      }
      return res.json(outcome);
    }
  );

  // ---------------- NOTIFICATIONS ----------------

  const EXTERNAL_DELIVERY_STATUS = {
    smtpConfigured: false,
    smsConfigured: false,
    notice:
      "In-app notifications are active. External email (SMTP) and SMS delivery are not configured — no external messages are sent.",
  };

  const defaultNotificationPrefs = (userId: string): DbNotificationPreferences => ({
    userId,
    claimStatusChanges: true,
    documentRequests: true,
    taskAssignments: true,
    dueReminders: true,
    familyActivity: true,
    updatedAt: new Date().toISOString(),
  });

  app.get("/api/notifications", requireAuth, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const list = db.notifications
      .filter((n) => n.userId === req.user!.id && !n.dismissed)
      .slice(0, 80);
    return res.json({
      notifications: list,
      externalDelivery: EXTERNAL_DELIVERY_STATUS,
    });
  });

  app.post("/api/notifications/:id/read", requireAuth, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    mutateDb((db) => {
      const target = db.notifications.find((n) => n.id === id && n.userId === req.user!.id);
      if (target) target.read = true;
    });
    return res.json({ ok: true });
  });

  app.post("/api/notifications/read-all", requireAuth, (req: AuthedRequest, res: Response) => {
    mutateDb((db) => {
      db.notifications.forEach((n) => {
        if (n.userId === req.user!.id && !n.dismissed) n.read = true;
      });
    });
    return res.json({ ok: true });
  });

  app.delete("/api/notifications/:id", requireAuth, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    mutateDb((db) => {
      const target = db.notifications.find((n) => n.id === id && n.userId === req.user!.id);
      if (target) {
        target.dismissed = true;
        target.read = true;
      }
    });
    return res.json({ ok: true });
  });

  app.get("/api/notifications/preferences", requireAuth, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const prefs =
      (db.notificationPreferences || []).find((p) => p.userId === req.user!.id) ||
      defaultNotificationPrefs(req.user!.id);
    return res.json({
      preferences: prefs,
      externalDelivery: EXTERNAL_DELIVERY_STATUS,
    });
  });

  app.put("/api/notifications/preferences", requireAuth, (req: AuthedRequest, res: Response) => {
    const b = req.body ?? {};
    const saved = mutateDb((db) => {
      if (!db.notificationPreferences) db.notificationPreferences = [];
      const existing = db.notificationPreferences.find((p) => p.userId === req.user!.id);
      const next: DbNotificationPreferences = {
        ...(existing || defaultNotificationPrefs(req.user!.id)),
        userId: req.user!.id,
        claimStatusChanges:
          typeof b.claimStatusChanges === "boolean"
            ? b.claimStatusChanges
            : existing?.claimStatusChanges ?? true,
        documentRequests:
          typeof b.documentRequests === "boolean"
            ? b.documentRequests
            : existing?.documentRequests ?? true,
        taskAssignments:
          typeof b.taskAssignments === "boolean"
            ? b.taskAssignments
            : existing?.taskAssignments ?? true,
        dueReminders:
          typeof b.dueReminders === "boolean"
            ? b.dueReminders
            : existing?.dueReminders ?? true,
        familyActivity:
          typeof b.familyActivity === "boolean"
            ? b.familyActivity
            : existing?.familyActivity ?? true,
        updatedAt: new Date().toISOString(),
      };
      if (existing) {
        Object.assign(existing, next);
      } else {
        db.notificationPreferences.push(next);
      }
      return next;
    });
    return res.json({
      preferences: saved,
      externalDelivery: EXTERNAL_DELIVERY_STATUS,
    });
  });

  // ---------------- CLAIM CASES (Persisted Backend) ----------------

  app.get("/api/claims", requireAuth, (req: AuthedRequest, res: Response) => {
    const db = readDb();
    const cases = db.claimCases.filter((c) => c.userId === req.user!.id);
    return res.json({ claimCases: cases });
  });

  app.post("/api/claims", requireAuth, (req: AuthedRequest, res: Response) => {
    const { deceasedName, dateOfPassing, relationship, notes } = req.body ?? {};
    const cleanName = typeof deceasedName === "string" ? deceasedName.trim() : "";
    if (!cleanName) {
      return res.status(400).json({ error: "Please enter the deceased person's full name." });
    }
    const created = mutateDb((db) => {
      const item: DbClaimCase = {
        id: createId("case"),
        userId: req.user!.id,
        familyId: null,
        deceasedName: cleanName.slice(0, 120),
        dateOfPassing: typeof dateOfPassing === "string" ? dateOfPassing.slice(0, 20) : "",
        relationship: typeof relationship === "string" ? relationship.trim().slice(0, 80) : "Family Member",
        notes: typeof notes === "string" ? notes.trim().slice(0, 1000) : "",
        createdAt: new Date().toISOString(),
        documents: [],
        assets: [],
      };
      db.claimCases.unshift(item);
      return item;
    });
    return res.status(201).json({ claimCase: created });
  });

  app.put("/api/claims/:caseId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const body = req.body ?? {};
    const updated = mutateDb((db) => {
      const existing = db.claimCases.find(
        (c) => c.id === caseId && c.userId === req.user!.id
      );
      if (!existing) return null;
      if (typeof body.notes === "string") existing.notes = body.notes.slice(0, 1000);
      if (Array.isArray(body.documents)) existing.documents = body.documents.slice(0, 50);
      if (Array.isArray(body.assets)) existing.assets = body.assets.slice(0, 100);
      return existing;
    });
    if (!updated) return res.status(404).json({ error: "Claim case not found." });
    return res.json({ claimCase: updated });
  });

  app.delete("/api/claims/:caseId", requireAuth, (req: AuthedRequest, res: Response) => {
    const caseId = String(req.params.caseId);
    const removed = mutateDb((db) => {
      const before = db.claimCases.length;
      db.claimCases = db.claimCases.filter(
        (c) => !(c.id === caseId && c.userId === req.user!.id)
      );
      return db.claimCases.length < before;
    });
    if (!removed) return res.status(404).json({ error: "Claim case not found." });
    return res.json({ ok: true });
  });
}

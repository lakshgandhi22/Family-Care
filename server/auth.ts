import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import {
  type AccountType,
  type DbFamilyMember,
  type DbUser,
  type MemberPermissions,
  type MemberRole,
  readDb,
} from "./db.ts";

export const VALID_ACCOUNT_TYPES: AccountType[] = [
  "Primary Account Holder",
  "Spouse",
  "Son / Daughter",
  "Parent",
  "Sibling",
  "Other Trusted Family Member",
];

export const VALID_ROLES: MemberRole[] = [
  "Primary Account Holder",
  "Authorized Family Member",
  "Viewer",
  "Claim Coordinator",
];

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

export function hashSecret(secret: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(secret, actualSalt, 64).toString("hex");
  return { salt: actualSalt, hash: derived };
}

export function verifySecret(secret: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(secret, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function generateInviteCode(): string {
  return crypto.randomBytes(16).toString("base64url");
}

export function sanitizeUser(user: DbUser) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    mobileNumber: user.mobileNumber,
    country: user.country,
    preferredLanguage: user.preferredLanguage,
    accountType: user.accountType,
    emailVerified: user.emailVerified,
    phoneVerified: user.phoneVerified,
    createdAt: user.createdAt,
  };
}

export function defaultPermissionsForRole(role: MemberRole): MemberPermissions {
  switch (role) {
    case "Primary Account Holder":
      return {
        canViewAssets: true,
        canEditAssets: true,
        canManageMembers: true,
        canManageClaims: true,
        canReviewEmergency: true,
      };
    case "Authorized Family Member":
      return {
        canViewAssets: true,
        canEditAssets: false,
        canManageMembers: false,
        canManageClaims: true,
        canReviewEmergency: false,
      };
    case "Claim Coordinator":
      return {
        canViewAssets: true,
        canEditAssets: false,
        canManageMembers: false,
        canManageClaims: true,
        canReviewEmergency: false,
      };
    case "Viewer":
    default:
      return {
        canViewAssets: true,
        canEditAssets: false,
        canManageMembers: false,
        canManageClaims: false,
        canReviewEmergency: false,
      };
  }
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim().toLowerCase());
}

export function maskReference(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return "Not provided";
  if (cleaned.length <= 4) return cleaned;
  return `${"•".repeat(Math.min(8, cleaned.length - 4))}${cleaned.slice(-4)}`;
}

export interface AuthedRequest extends Request {
  user?: DbUser;
  sessionTokenHash?: string;
}

const SESSION_COOKIE_NAME = "fv_session";

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  return req.secure || proto.includes("https");
}

export function setSessionCookie(req: Request, res: Response, rawToken: string, maxAgeMs: number): void {
  const maxAgeSec = Math.floor(maxAgeMs / 1000);
  const secure = isSecureRequest(req);
  const sameSite = secure ? "None" : "Lax";
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    "HttpOnly",
    `SameSite=${sameSite}`,
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) attrs.push("Secure", "Partitioned");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const sameSite = secure ? "None" : "Lax";
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    `SameSite=${sameSite}`,
    "Max-Age=0",
  ];
  if (secure) attrs.push("Secure", "Partitioned");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function validateUploadBytes(buf: Buffer, mimeType: string): { ok: true } | { ok: false; error: string } {
  if (!buf || buf.length === 0) {
    return { ok: false, error: "The uploaded file is empty (0 bytes)." };
  }
  if (mimeType === "application/pdf") {
    const header = buf.subarray(0, 1024).toString("latin1");
    if (!header.includes("%PDF-")) {
      return { ok: false, error: "This PDF file appears invalid or corrupted (missing PDF header)." };
    }
    return { ok: true };
  }
  if (mimeType === "image/png") {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
      return { ok: false, error: "This PNG image appears invalid or corrupted." };
    }
    return { ok: true };
  }
  if (mimeType === "image/jpeg") {
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return { ok: false, error: "This JPEG image appears invalid or corrupted." };
    }
    return { ok: true };
  }
  if (mimeType === "image/webp") {
    if (
      buf.length < 12 ||
      buf.subarray(0, 4).toString("ascii") !== "RIFF" ||
      buf.subarray(8, 12).toString("ascii") !== "WEBP"
    ) {
      return { ok: false, error: "This WebP image appears invalid or corrupted." };
    }
    return { ok: true };
  }
  if (mimeType === "text/plain") {
    if (buf.subarray(0, 512).includes(0)) {
      return { ok: false, error: "This text file appears to contain binary data." };
    }
    return { ok: true };
  }
  return { ok: false, error: "Unsupported file format." };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || "";
  const usedBearer = authHeader.startsWith("Bearer ");
  let token = usedBearer ? authHeader.slice(7).trim() : "";
  if (!token) {
    token = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME) || "";
  }
  if (!token) {
    res.status(401).json({ error: "Please sign in to continue." });
    return;
  }
  // CSRF check for cookie-authenticated mutating requests when Origin is supplied
  if (!usedBearer && MUTATING_METHODS.has(req.method.toUpperCase())) {
    const originHeader = req.headers.origin;
    if (typeof originHeader === "string" && originHeader.trim()) {
      try {
        const originHost = new URL(originHeader).host.toLowerCase();
        const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
        if (rawHost && originHost !== rawHost) {
          res.status(403).json({ error: "Cross-origin request rejected for security." });
          return;
        }
      } catch {
        res.status(403).json({ error: "Invalid request origin." });
        return;
      }
    }
  }
  const tokenHash = hashSessionToken(token);
  const db = readDb();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session) {
    res.status(401).json({ error: "Your session has expired. Please sign in again." });
    return;
  }
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    res.status(401).json({ error: "Your session has expired. Please sign in again." });
    return;
  }
  const user = db.users.find((u) => u.id === session.userId);
  if (!user) {
    res.status(401).json({ error: "Account not found. Please sign in again." });
    return;
  }
  req.user = user;
  req.sessionTokenHash = tokenHash;
  next();
}

export function getActiveMembership(familyId: string, userId: string): DbFamilyMember | undefined {
  const db = readDb();
  return db.familyMembers.find(
    (m) => m.familyId === familyId && m.userId === userId && m.status === "Active"
  );
}

export function hasPermission(
  member: DbFamilyMember | undefined,
  permission: keyof MemberPermissions
): boolean {
  if (!member || member.status !== "Active") return false;
  if (member.role === "Primary Account Holder") return true;
  return Boolean(member.permissions[permission]);
}

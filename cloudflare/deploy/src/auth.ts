import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { Context, Next } from "hono";
// @ts-ignore — CJS module; wrangler bundles it
import { runDb } from "./lib/db.cjs";
import type { AuthUser, Env } from "./types.js";
import { AUTH_SOURCE_UPSTREAM, isUpstreamAuthConfigured, normalizeHubRole } from "./lib/upstreamAuth.js";

const JWT_EXPIRY_DEFAULT = "7d";

/**
 * Resolve JWT access lifetime from env. Accepts jose-style compact durations only
 * (digits + s|m|h|d|w). Empty or invalid values fall back to {@link JWT_EXPIRY_DEFAULT}.
 */
export function resolveJwtExpiry(raw: string | undefined): string {
  const s = String(raw ?? "").trim();
  if (!s) return JWT_EXPIRY_DEFAULT;
  const normalized = s.replace(/\s+/g, "").toLowerCase();
  if (!/^\d+[smhdw]$/.test(normalized)) return JWT_EXPIRY_DEFAULT;
  return normalized;
}

export const ORG_REQUIRED_MESSAGE = "User must be associated with an organization";
export const EMAIL_PASSWORD_REQUIRED_MESSAGE = "Email and password are required";

/** Single implicit hub after D1 orgs were removed. */
export const HUB_ORGANIZATION_ID = 1;

/** Default Ticket Hub operator when no app Bearer JWT is present. */
export const STUB_OPERATOR_EMAIL = "operator@localhost";

export function hubOperatorUser(email: string, role?: string): AuthUser {
  const e = String(email || "operator").trim() || "operator";
  const username = e.includes("@") ? e.split("@")[0] : e;
  return {
    id: 1,
    username: username || "operator",
    email: e,
    role: normalizeHubRole(role) || "operator",
    organizationId: HUB_ORGANIZATION_ID,
    adminOrganizationIds: [HUB_ORGANIZATION_ID],
    organizationIds: [HUB_ORGANIZATION_ID],
    fullName: null,
  };
}

export const BCRYPT_PASSWORD_COST = 12;

/** Parse bcrypt cost from `$2a$10$...` / `$2b$12$...` hashes; null when not bcrypt. */
export function getBcryptCostFromHash(hash: string): number | null {
  const m = /^\$2[aby]\$(\d{2})\$/.exec(String(hash ?? ""));
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : null;
}

export function passwordHashNeedsRehash(hash: string): boolean {
  const cost = getBcryptCostFromHash(hash);
  return cost == null || cost < BCRYPT_PASSWORD_COST;
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_PASSWORD_COST);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function addSessionVersionBumpUpdate(updates: string[], values: unknown[]) {
  updates.push("session_version = COALESCE(session_version, 0) + ?");
  values.push(1);
}

export async function bumpSessionVersion(db: { run: Function }, userId: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    db.run(
      `UPDATE users
       SET session_version = COALESCE(session_version, 0) + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [userId],
      function (this: { changes?: number }, err: Error | null) {
        if (err) {
          reject(err);
          return;
        }
        if (!this || this.changes === 0) {
          reject(new Error("User not found"));
          return;
        }
        resolve();
      }
    );
  });
}

type JwtUserPayload = JWTPayload & {
  id?: number;
  username?: string;
  email?: string;
  role?: string;
  organizationId?: number;
  sessionVersion?: number;
  authSource?: string;
};

export async function generateToken(
  user: {
    id: number;
    username: string;
    email: string;
    role: string;
    default_organization_id?: number | null;
    organization_id?: number | null;
    session_version?: number | null;
    authSource?: string;
  },
  secret: string,
  jwtExpiry: string = JWT_EXPIRY_DEFAULT
): Promise<string> {
  const jwtSecret = String(secret || "").trim();
  if (!jwtSecret) {
    throw new Error("Server misconfiguration: JWT_SECRET");
  }
  const key = new TextEncoder().encode(jwtSecret);
  const orgId = user.default_organization_id ?? user.organization_id ?? undefined;
  return new SignJWT({
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    organizationId: orgId,
    sessionVersion: Number(user.session_version ?? 0),
    ...(user.authSource ? { authSource: user.authSource } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(jwtExpiry)
    .sign(key);
}

export async function verifyToken(token: string, secret: string): Promise<JwtUserPayload | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key);
    return payload as JwtUserPayload;
  } catch {
    return null;
  }
}

export const ACTIVITY_LOGIN_GAP_MS = 24 * 60 * 60 * 1000;

function clientIpFromHono(c: Context): string | null {
  const raw = c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for") || "";
  const first = String(raw).split(",")[0].trim();
  return first || null;
}

/** Parse D1/SQLite `YYYY-MM-DD HH:MM:SS` (UTC) or ISO timestamps. */
export function parseSqliteUtcMs(raw: unknown): number | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) ? s.replace(" ", "T") + "Z" : s;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** True when last_login is missing or older than 24 hours. */
export function isActivityLoginDue(lastLoginRaw: unknown, nowMs: number = Date.now()): boolean {
  const t = parseSqliteUtcMs(lastLoginRaw);
  if (t == null) return true;
  return nowMs - t >= ACTIVITY_LOGIN_GAP_MS;
}

/**
 * If last_login is null or older than 24h, bump it and insert login_history.
 * At most one write per user per day; password login still always logs.
 */
export async function maybeRecordActivityLogin(
  db: { run: Function },
  userId: number,
  ip: string | null | undefined,
  lastLoginRaw?: unknown
): Promise<boolean> {
  if (!isActivityLoginDue(lastLoginRaw)) return false;
  const updated = await runDb(
    db,
    `UPDATE users SET last_login = CURRENT_TIMESTAMP
     WHERE id = ? AND (last_login IS NULL OR last_login < datetime('now', '-24 hours'))`,
    [userId]
  );
  if (!updated || !updated.changes) return false;
  await runDb(db, "INSERT INTO login_history (user_id, ip_address) VALUES (?, ?)", [
    userId,
    ip ?? null,
  ]);
  return true;
}

export { isUpstreamAuthConfigured };

async function userFromBearer(env: Env, token: string): Promise<AuthUser | null> {
  const secret = String(env.JWT_SECRET || "").trim();
  if (!token || !secret) return null;
  const decoded = await verifyToken(token, secret);
  if (!decoded) return null;
  if (isUpstreamAuthConfigured(env) && decoded.authSource !== AUTH_SOURCE_UPSTREAM) {
    return null;
  }
  const email = String(decoded.email || decoded.username || "");
  if (!email) return null;
  return hubOperatorUser(email, decoded.role);
}

/** Attach JWT user when present; never 401. Used by public share routes. */
export async function optionalAuthMiddleware(
  c: Context<{ Bindings: Env; Variables: { user: AuthUser } }>,
  next: Next
) {
  const token = c.req.header("Authorization")?.replace(/^Bearer\s+/, "") || "";
  const user = await userFromBearer(c.env, token);
  c.set("user", user || hubOperatorUser(STUB_OPERATOR_EMAIL));
  return await next();
}

export async function authMiddleware(c: Context<{ Bindings: Env; Variables: { user: AuthUser } }>, next: Next) {
  const token = c.req.header("Authorization")?.replace(/^Bearer\s+/, "") || "";
  const user = await userFromBearer(c.env, token);
  if (user) {
    c.set("user", user);
    return await next();
  }
  if (isUpstreamAuthConfigured(c.env)) {
    return c.json({ error: "Authentication required" }, 401);
  }
  c.set("user", hubOperatorUser(STUB_OPERATOR_EMAIL));
  return await next();
}

/**
 * Org IDs the user can administer.
 * Uses per-org admin memberships only — never treat mere membership / default org as admin.
 * Legacy exception: global `users.role === "admin"` with a default org and no admin rows.
 */
export function getAdminOrgIds(user: AuthUser): number[] {
  if (user.adminOrganizationIds && user.adminOrganizationIds.length > 0) {
    return user.adminOrganizationIds.map((id) => Number(id)).filter((n) => Number.isFinite(n));
  }
  if (user.role === "admin" && user.organizationId != null) {
    const oid = Number(user.organizationId);
    return Number.isFinite(oid) ? [oid] : [];
  }
  return [];
}

/** Org admin for a specific org, or global dev. */
export function canAdminOrganization(user: AuthUser, organizationId: number): boolean {
  if (user.role === "dev") return true;
  const oid = Number(organizationId);
  if (Number.isNaN(oid)) return false;
  return getAdminOrgIds(user).includes(oid);
}

export function canAccessOrganization(user: AuthUser, organizationId: number): boolean {
  if (user.role === "dev") return true;
  const oid = Number(organizationId);
  if (Number.isNaN(oid)) return false;
  if (getAdminOrgIds(user).includes(oid)) return true;
  if (Array.isArray(user.organizationIds) && user.organizationIds.some((x) => Number(x) === oid)) {
    return true;
  }
  return false;
}

/** Mutations (write) — membership / admin / dev only; not public-catalog viewers. */
export function canMutateOrganization(user: AuthUser, organizationId: number): boolean {
  return canAccessOrganization(user, organizationId);
}

/**
 * Read org data: member/admin/dev, or public catalog (user belongs to an org with share_to_public).
 */
export async function canViewOrganization(
  user: AuthUser,
  organizationId: number
): Promise<boolean> {
  return canAccessOrganization(user, organizationId);
}

export async function canUseDevTicketHub(
  _user: AuthUser,
  _organizationId: number
): Promise<boolean> {
  return false;
}

export function authorize(...allowedRoles: string[]) {
  return (user: AuthUser | undefined): boolean => {
    if (!user) return false;
    if (allowedRoles.includes(user.role)) return true;
    if (allowedRoles.includes("admin") && user.adminOrganizationIds && user.adminOrganizationIds.length > 0) {
      return true;
    }
    return false;
  };
}

export function authorizeMiddleware(...allowedRoles: string[]) {
  return async (c: Context<{ Bindings: Env; Variables: { user: AuthUser } }>, next: Next) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Authentication required" }, 401);
    if (authorize(...allowedRoles)(user)) {
      return await next();
    }
    return c.json({ error: "Insufficient permissions" }, 403);
  };
}

export async function requireOrganizationMiddleware(
  c: Context<{ Bindings: Env; Variables: { user: AuthUser; orgId?: number } }>,
  next: Next
) {
  const user = c.get("user");
  if (!user?.organizationId) {
    return c.json({ error: ORG_REQUIRED_MESSAGE }, 400);
  }
  c.set("orgId", user.organizationId);
  return await next();
}

export async function login(
  _emailOrUsername: string,
  _password: string,
  _ipAddress: string | undefined,
  _userAgent: string | undefined,
  _secret: string,
  _jwtExpiryRaw?: string
): Promise<never> {
  throw new Error("Password login is disabled; use GET /api/auth/session");
}

import { Hono } from "hono";
import {
  authMiddleware,
  generateToken,
  resolveJwtExpiry,
  verifyToken,
  HUB_ORGANIZATION_ID,
  hubOperatorUser,
  STUB_OPERATOR_EMAIL,
} from "../auth.js";
import { getDatabase } from "../database.js";
import {
  AUTH_SOURCE_UPSTREAM,
  isUpstreamAuthConfigured,
  verifyUpstreamPassword,
} from "../lib/upstreamAuth.js";
import {
  clearLoginRateLimits,
  loginRateLimitBlock,
  logAuthRateLimitBlock,
  normalizeLoginIdentifier,
  recordFailedLoginAttempt,
} from "../lib/loginRateLimit.js";
import type { AuthUser, Env } from "../types.js";

const r = new Hono<{ Bindings: Env; Variables: { user: AuthUser } }>() as any;

const INVALID_CREDENTIALS = "Invalid credentials";
const LOGIN_UNAVAILABLE = "Sign-in is temporarily unavailable. Try again later.";
const TOO_MANY = "Too many sign-in attempts. Try again later.";

function sessionUserJson(user: AuthUser) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    organizationId: user.organizationId ?? HUB_ORGANIZATION_ID,
    defaultOrganizationId: HUB_ORGANIZATION_ID,
    organizationIds: user.organizationIds?.length ? user.organizationIds : [HUB_ORGANIZATION_ID],
    adminOrganizationIds: user.adminOrganizationIds?.length
      ? user.adminOrganizationIds
      : [HUB_ORGANIZATION_ID],
    organizationMemberships: [{ organizationId: HUB_ORGANIZATION_ID, role: "manager" }],
    fullName: user.fullName ?? null,
    phone: null,
    preferredLanguage: "en",
  };
}

async function mintSession(
  env: Env,
  email: string,
  opts?: { role?: string; authSource?: string }
) {
  const user = hubOperatorUser(email, opts?.role);
  const token = await generateToken(
    {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      default_organization_id: HUB_ORGANIZATION_ID,
      session_version: 0,
      authSource: opts?.authSource,
    },
    String(env.JWT_SECRET || "").trim(),
    resolveJwtExpiry(env.JWT_EXPIRY)
  );
  return { token, user: sessionUserJson(user) };
}

function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  const raw = c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for") || "";
  return String(raw).split(",")[0].trim() || "unknown";
}

r.get("/session", async (c) => {
  const secret = String(c.env.JWT_SECRET || "").trim();
  if (!secret) {
    return c.json({ error: "Server misconfiguration: JWT_SECRET" }, 500);
  }
  const requireLogin = isUpstreamAuthConfigured(c.env);
  const bearer = c.req.header("Authorization")?.replace(/^Bearer\s+/, "") || "";
  if (bearer) {
    const decoded = await verifyToken(bearer, secret);
    const email = decoded && String(decoded.email || decoded.username || "");
    const upstreamOk = !requireLogin || decoded?.authSource === AUTH_SOURCE_UPSTREAM;
    if (decoded && email && upstreamOk) {
      return c.json(
        await mintSession(c.env, email, {
          role: decoded.role,
          authSource: requireLogin ? AUTH_SOURCE_UPSTREAM : undefined,
        })
      );
    }
  }
  if (requireLogin) {
    return c.json({ error: "Authentication required", requireLogin: true }, 401);
  }
  return c.json(await mintSession(c.env, STUB_OPERATOR_EMAIL));
});

r.post("/login", async (c) => {
  if (!isUpstreamAuthConfigured(c.env)) {
    return c.json(
      {
        error: "Password login is disabled. Open this app to receive a session automatically.",
      },
      410
    );
  }
  const secret = String(c.env.JWT_SECRET || "").trim();
  if (!secret) {
    return c.json({ error: "Server misconfiguration: JWT_SECRET" }, 500);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const email = normalizeLoginIdentifier(String(body.email || body.username || ""));
  const password = String(body.password || "");
  if (!email || !password) {
    return c.json({ error: "Email and password are required" }, 400);
  }

  const db = getDatabase();
  const ip = clientIp(c);
  const blocked = await loginRateLimitBlock(db, ip, email);
  if (blocked) {
    logAuthRateLimitBlock("login", blocked.scope, blocked.resetAt);
    return c.json({ error: TOO_MANY }, 429);
  }

  const result = await verifyUpstreamPassword(c.env, email, password);
  if (result.ok === false) {
    await recordFailedLoginAttempt(db, ip, email);
    if (result.status >= 500) {
      return c.json({ error: LOGIN_UNAVAILABLE }, 503);
    }
    return c.json({ error: INVALID_CREDENTIALS }, 401);
  }

  await clearLoginRateLimits(db, ip, email);
  return c.json(
    await mintSession(c.env, result.email, {
      role: result.role,
      authSource: AUTH_SOURCE_UPSTREAM,
    })
  );
});

r.post("/logout", authMiddleware, async (c) => c.json({ ok: true }));

r.post("/forgot-password", async (c) => {
  return c.json({ error: "Password reset is not available for this app." }, 410);
});

r.post("/reset-password", async (c) => {
  return c.json({ error: "Password reset is not available for this app." }, 410);
});

r.get("/me", authMiddleware, async (c) => {
  return c.json(sessionUserJson(c.get("user")));
});

export { r as authRoutes };

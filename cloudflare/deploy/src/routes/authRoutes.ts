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
import type { AuthUser, Env } from "../types.js";

const r = new Hono<{ Bindings: Env; Variables: { user: AuthUser } }>() as any;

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

async function mintSession(env: Env, email: string) {
  const user = hubOperatorUser(email);
  const token = await generateToken(
    {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      default_organization_id: HUB_ORGANIZATION_ID,
      session_version: 0,
    },
    String(env.JWT_SECRET || "").trim(),
    resolveJwtExpiry(env.JWT_EXPIRY)
  );
  return { token, user: sessionUserJson(user) };
}

r.get("/session", async (c) => {
  const secret = String(c.env.JWT_SECRET || "").trim();
  if (!secret) {
    return c.json({ error: "Server misconfiguration: JWT_SECRET" }, 500);
  }
  const bearer = c.req.header("Authorization")?.replace(/^Bearer\s+/, "") || "";
  if (bearer) {
    const decoded = await verifyToken(bearer, secret);
    if (decoded && (decoded.email || decoded.username)) {
      return c.json(await mintSession(c.env, String(decoded.email || decoded.username)));
    }
  }
  return c.json(await mintSession(c.env, STUB_OPERATOR_EMAIL));
});

r.post("/login", async (c) => {
  return c.json(
    {
      error: "Password login is disabled. Open this app to receive a session automatically.",
    },
    410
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

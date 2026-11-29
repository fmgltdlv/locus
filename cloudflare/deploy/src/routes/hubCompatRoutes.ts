import { Hono } from "hono";
import { authMiddleware, HUB_ORGANIZATION_ID, hubOperatorUser } from "../auth.js";
import { getWorkerKv } from "../envContext.js";
import type { AuthUser, Env } from "../types.js";

function hasUsanServiceCreds(env: Env): boolean {
  const user = String(env.USAN_SERVICE_USERNAME || env.NGEN_USER || env.USAN_USER || "").trim();
  const pass = String(env.USAN_SERVICE_PASSWORD || env.NGEN_PASS || env.USAN_PASS || "");
  return Boolean(user && pass);
}

const r = new Hono<{ Bindings: Env; Variables: { user: AuthUser } }>() as any;

r.use("*", authMiddleware);

const HUB_ORG = {
  id: HUB_ORGANIZATION_ID,
  name: "Ticket Hub",
  is_member: 1,
  is_default: 1,
  accessMode: "member",
};

function prefKey(user: AuthUser): string {
  const email = String(user.email || "").trim().toLowerCase() || `id:${user.id}`;
  return `ui_pref:v1:${email}`;
}

r.get("/admin/inbox-counts", (c) =>
  c.json({
    total: 0,
    serviceRequestsNew: 0,
    usanImportQueue: 0,
    pacImportQueue: 0,
    errorIncidents: 0,
  })
);

r.get("/data/reported-events", (c) => c.json({ events: [] }));

r.get("/users/me/ui-preferences", async (c) => {
  const user = c.get("user") || hubOperatorUser("");
  const kv = getWorkerKv();
  if (kv) {
    const raw = await kv.get(prefKey(user), "text");
    if (raw) {
      try {
        return c.json({ preferences: JSON.parse(raw), updatedAt: null, storage: "kv" });
      } catch {
        return c.json({ preferences: {}, updatedAt: null, storage: "kv" });
      }
    }
  }
  return c.json({ preferences: null, updatedAt: null, storage: kv ? "kv" : "memory" });
});

r.put("/users/me/ui-preferences", async (c) => {
  const user = c.get("user") || hubOperatorUser("");
  let body: Record<string, unknown> = {};
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const prefs = body.preferences != null ? body.preferences : body;
  if (typeof prefs !== "object" || prefs === null || Array.isArray(prefs)) {
    return c.json({ error: "preferences must be a JSON object" }, 400);
  }
  const kv = getWorkerKv();
  if (kv) {
    await kv.put(prefKey(user), JSON.stringify(prefs));
    return c.json({ ok: true, storage: "kv" });
  }
  return c.json({ ok: true, storage: "memory" });
});

r.get("/user-organizations/user/:id", (c) => c.json([HUB_ORG]));

r.get("/organizations", (c) => c.json([HUB_ORG]));

r.get("/organizations/:id/source-accounts", (c) => {
  if (hasUsanServiceCreds(c.env)) {
    return c.json([{ id: 1, account_type: "master", accountType: "master" }]);
  }
  return c.json([]);
});

export { r as hubCompatRoutes };

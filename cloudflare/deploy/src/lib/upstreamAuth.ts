import { decodeJwt } from "jose";
import type { Env } from "../types.js";

export const DEFAULT_UPSTREAM_LOGIN_PATH = "/api/auth/login";
export const AUTH_SOURCE_UPSTREAM = "upstream";

const HUB_ROLES = new Set(["operator", "admin", "dev", "manager", "tech"]);

export function isUpstreamAuthConfigured(env: Env): boolean {
  if (env.AUTH_UPSTREAM) return true;
  return Boolean(String(env.AUTH_UPSTREAM_URL || "").trim());
}

export function upstreamLoginPath(env: Env): string {
  const raw = String(env.AUTH_UPSTREAM_LOGIN_PATH || "").trim() || DEFAULT_UPSTREAM_LOGIN_PATH;
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringField(obj: Record<string, unknown> | null, keys: string[]): string {
  if (!obj) return "";
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

export function pickUpstreamToken(body: unknown): string {
  const root = asRecord(body);
  const nested = asRecord(root?.data) || asRecord(root?.result) || asRecord(root?.session);
  return (
    stringField(root, ["token", "accessToken", "access_token", "jwt"]) ||
    stringField(nested, ["token", "accessToken", "access_token", "jwt"])
  );
}

function emailFromJwtPayload(token: string): string {
  try {
    const payload = decodeJwt(token) as Record<string, unknown>;
    const email = stringField(payload, ["email", "preferred_username", "upn"]);
    if (email) return email;
    const sub = stringField(payload, ["sub"]);
    return sub.includes("@") ? sub : "";
  } catch {
    return "";
  }
}

export function pickUpstreamEmail(body: unknown, token: string): string {
  const root = asRecord(body);
  const user = asRecord(root?.user) || asRecord(root?.account) || asRecord(asRecord(root?.data)?.user);
  const email =
    stringField(user, ["email", "username"]) ||
    stringField(root, ["email", "username"]) ||
    (token ? emailFromJwtPayload(token) : "");
  return email.toLowerCase();
}

export function pickUpstreamRole(body: unknown): string | undefined {
  const root = asRecord(body);
  const user = asRecord(root?.user) || asRecord(root?.account);
  const role = stringField(user, ["role"]) || stringField(root, ["role"]);
  const normalized = role.toLowerCase();
  return HUB_ROLES.has(normalized) ? normalized : undefined;
}

export function normalizeHubRole(role: unknown): string | undefined {
  const normalized = String(role || "").trim().toLowerCase();
  return HUB_ROLES.has(normalized) ? normalized : undefined;
}

export async function verifyUpstreamPassword(
  env: Env,
  email: string,
  password: string
): Promise<{ ok: true; email: string; role?: string } | { ok: false; status: number }> {
  const path = upstreamLoginPath(env);
  const payload = JSON.stringify({ email, password });
  const headers = { Accept: "application/json", "Content-Type": "application/json" };
  let response: Response;
  try {
    if (env.AUTH_UPSTREAM) {
      response = await env.AUTH_UPSTREAM.fetch(
        new Request(`https://auth-upstream${path}`, {
          method: "POST",
          headers,
          body: payload,
        })
      );
    } else {
      const base = String(env.AUTH_UPSTREAM_URL || "").trim().replace(/\/+$/, "");
      response = await fetch(`${base}${path}`, {
        method: "POST",
        headers,
        body: payload,
        signal: AbortSignal.timeout(15_000),
      });
    }
  } catch {
    return { ok: false, status: 503 };
  }

  if (!response.ok) {
    return { ok: false, status: response.status };
  }

  let body: unknown = {};
  try {
    body = await response.json();
  } catch {
    body = {};
  }

  const token = pickUpstreamToken(body);
  const resolvedEmail = pickUpstreamEmail(body, token) || email;
  if (!resolvedEmail) return { ok: false, status: 502 };
  return { ok: true, email: resolvedEmail, role: pickUpstreamRole(body) };
}

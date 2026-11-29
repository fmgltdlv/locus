# Excavator API (Cloudflare Worker)

Hono + **KV** (`APP_KV`) + optional **R2**. There is **no D1**. nGen/USAN login is Worker secrets only.

The Worker serves Ticket Hub + map APIs. With no upstream auth configured, `GET /api/auth/session` issues a hub operator JWT (no Locus user table). Set `AUTH_UPSTREAM_URL` (or bind `AUTH_UPSTREAM`) to check email/password against another app’s `POST /api/auth/login` and require the Locus login page.

## Prerequisites

- Node 18+
- A Cloudflare account and [`wrangler`](https://developers.cloudflare.com/workers/wrangler/) (installed via `npm install` in this folder)

## Config

- **`wrangler.toml`** — your real bindings and `[vars]` (gitignored; copy from the example).
- **`wrangler.core.toml`** — committed Core env (bindings + public vars; no JWT/nGen secrets).
- **`wrangler.toml.example`** — template with `REPLACE_*` placeholders.

## Secrets

Set with `npx wrangler secret put` (and `--env core` for Core):

- `JWT_SECRET` — signs short-lived hub operator sessions from `GET /api/auth/session` or `POST /api/auth/login`.
- Optional: `AUTH_UPSTREAM_URL` (or bind `AUTH_UPSTREAM`) plus `AUTH_UPSTREAM_LOGIN_PATH` to require login against another app. Omit both to keep open hub sessions.
- `USAN_SERVICE_USERNAME` / `USAN_SERVICE_PASSWORD` — nGen service login (aliases `NGEN_USER` / `NGEN_PASS`).

Local: `.dev.vars` in this directory (gitignored). Session minting is the same as production (hub operator token).

## Develop and deploy

```bash
npm run dev           # local Worker (often port 8787)
npm run deploy        # wrangler deploy
npm run deploy:core   # Core UI assets + Worker (`wrangler.core.toml` on CI)
```

## Frontend

The UI is `../../frontend/`. Core build (`npm run build:core`) uses same-origin API (`window.API_BASE_URL = ''`).

# Excavator API (Cloudflare Worker)

Hono + **KV** (`APP_KV`) + optional **R2**. There is **no D1**. nGen/USAN login is Worker secrets only.

The Worker serves Ticket Hub + map APIs. People sign in via **Cloudflare Access** (or another gateway in front of the Worker), not a Locus user table.

## Prerequisites

- Node 18+
- A Cloudflare account and [`wrangler`](https://developers.cloudflare.com/workers/wrangler/) (installed via `npm install` in this folder)

## Config

- **`wrangler.toml`** — your real bindings and `[vars]` (gitignored; copy from the example).
- **`wrangler.core.toml`** — committed Core env (bindings + public vars; no JWT/nGen secrets).
- **`wrangler.toml.example`** — template with `REPLACE_*` placeholders.

## Secrets

Set with `npx wrangler secret put` (and `--env core` for Core):

- `JWT_SECRET` — signs short-lived app sessions after Access.
- `USAN_SERVICE_USERNAME` / `USAN_SERVICE_PASSWORD` — nGen service login (aliases `NGEN_USER` / `NGEN_PASS`).
- `CF_ACCESS_TEAM_DOMAIN` / `CF_ACCESS_AUD` — verify Cloudflare Access JWTs (team host + application audience). Without these, Access assertion headers are ignored.

Local: `.dev.vars` in this directory (gitignored). `wrangler dev` on localhost issues a stub operator session without Access.

## Develop and deploy

```bash
npm run dev           # local Worker (often port 8787)
npm run deploy        # wrangler deploy
npm run deploy:core   # Core UI assets + Worker (`wrangler.core.toml` on CI)
```

Put Cloudflare Access (Zero Trust) on `core.ayowerks.com` / the Worker route in the dashboard.

## Frontend

The UI is `../../frontend/`. Core build (`npm run build:core`) uses same-origin API (`window.API_BASE_URL = ''`).

# Cloudflare

- **Worker (API):** [`deploy/`](deploy/) — Hono, KV, optional R2. nGen login is `USAN_SERVICE_*` secrets (no D1). Run **`npm install`**, then **`npm run dev`** (see [`deploy/README.md`](deploy/README.md)).
- **Pages helper:** [`frontend-pages/`](frontend-pages/) — optional Wrangler Pages project for deploying `../frontend/`.
- **Bundle readme template:** [`bundle/README.md`](bundle/README.md) — copied into the release zip by `../scripts/build-cloudflare-bundle.ps1`.

**Deployment** (Worker, D1, R2, Pages, release zip notes) is in **[`docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md)**. Long-running or heavy jobs (Playwright, large image/PDF work) run **outside** the Worker — see the “Scripts outside the Worker” section there. A legacy in-repo **Node** backend is **not** part of this tree anymore.

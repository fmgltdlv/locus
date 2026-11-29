# Secret rotation checklist

Run this after any credential may have been exposed (public git leak, shared zip, lost laptop) or before handing off production access.

| Secret | Where to set | Action |
|--------|----------------|--------|
| `JWT_SECRET` | `wrangler secret put JWT_SECRET` (per env) | Rotating invalidates all user sessions. |
| `USAN_SERVICE_USERNAME` / `USAN_SERVICE_PASSWORD` | Wrangler secrets | Change at the operator portal if the password was exposed. |
| Mapbox `pk.*` token | Mapbox dashboard | Revoke token; issue new; restrict allowed URLs. |

## Cloudflare (quick commands)

```bash
cd cloudflare/deploy
npx wrangler secret put JWT_SECRET --env staging   # omit --env for default/production
npx wrangler secret put USAN_SERVICE_USERNAME
npx wrangler secret put USAN_SERVICE_PASSWORD
```

Verify deployment env in the dashboard: **Workers & Pages → your Worker → Settings → Variables and secrets**.

## Verify locally before push

```bash
npm run check:public
```
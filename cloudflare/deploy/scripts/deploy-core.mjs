#!/usr/bin/env node
/** Deploy Core Worker: UI assets + API on the core env (see wrangler.toml [env.core]). */
import { execSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEPLOY_DIR = join(__dirname, "..");
const FRONTEND_DIR = join(DEPLOY_DIR, "..", "..", "frontend");

function wranglerConfigFlag() {
  if (existsSync(join(DEPLOY_DIR, "wrangler.toml"))) {
    return "--config wrangler.toml";
  }
  if (existsSync(join(DEPLOY_DIR, "wrangler.core.toml"))) {
    return "--config wrangler.core.toml";
  }
  throw new Error(
    "No Wrangler config: add gitignored wrangler.toml locally, or wrangler.core.toml for Workers Builds."
  );
}

function run(cmd, cwd = DEPLOY_DIR, env = {}) {
  console.log(`\n> ${cmd}\n`);
  execSync(cmd, {
    cwd,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, ...env },
  });
}

run("npm run build:core", FRONTEND_DIR);
// Pages `_redirects` 200 rewrites are rejected by Workers static assets (infinite-loop check).
rmSync(join(FRONTEND_DIR, "dist", "_redirects"), { force: true });
const wranglerConfig = wranglerConfigFlag();
run(`npx wrangler d1 migrations apply DB --remote --env core ${wranglerConfig}`);
run(`npx wrangler deploy --env core ${wranglerConfig}`);
try {
  run("node scripts/post-deploy-credential-repack.mjs", DEPLOY_DIR, { WRANGLER_ENV: "core" });
} catch (err) {
  console.warn(
    "[deploy-core] credential repack skipped or failed (DNS/workers.dev may not be ready yet).",
    err instanceof Error ? err.message : err
  );
}
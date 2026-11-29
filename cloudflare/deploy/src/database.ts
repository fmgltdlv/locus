/**
 * Per-request D1 access compatible with legacy sqlite3 callback style (run/get/all).
 * Used with AsyncLocalStorage so ported backend code can call getDatabase() safely on Workers.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { D1Database } from "@cloudflare/workers-types";

export type SqliteLike = {
  run(
    sql: string,
    params: unknown[] | ((err: Error | null, ctx?: { changes: number; lastID: number }) => void),
    cb?: (err: Error | null, ctx?: { changes: number; lastID: number }) => void
  ): void;
  get(
    sql: string,
    params: unknown[] | ((err: Error | null, row?: Record<string, unknown>) => void),
    cb?: (err: Error | null, row?: Record<string, unknown>) => void
  ): void;
  all(
    sql: string,
    params: unknown[] | ((err: Error | null, rows?: Record<string, unknown>[]) => void),
    cb?: (err: Error | null, rows?: Record<string, unknown>[]) => void
  ): void;
};

const als = new AsyncLocalStorage<SqliteLike>();

/** No-op sqlite adapter when D1 is not bound (KV / nGen-only Worker). */
export function createNullSqliteAdapter(): SqliteLike {
  return {
    run(_sql, params, cb) {
      const callback =
        typeof params === "function"
          ? (params as (err: Error | null, ctx?: { changes: number; lastID: number }) => void)
          : (cb as (err: Error | null, ctx?: { changes: number; lastID: number }) => void);
      const ctx = { changes: 0, lastID: 0 };
      (callback as (this: typeof ctx, err: Error | null) => void).call(ctx, null);
    },
    get(_sql, params, cb) {
      const callback =
        typeof params === "function"
          ? (params as (err: Error | null, row?: Record<string, unknown>) => void)
          : (cb as (err: Error | null, row?: Record<string, unknown>) => void);
      callback(null, undefined);
    },
    all(_sql, params, cb) {
      const callback =
        typeof params === "function"
          ? (params as (err: Error | null, rows?: Record<string, unknown>[]) => void)
          : (cb as (err: Error | null, rows?: Record<string, unknown>[]) => void);
      callback(null, []);
    },
  };
}

export function runWithDb<T>(db: D1Database | null | undefined, fn: () => T): T {
  const adapter = db ? createSqliteAdapter(db) : createNullSqliteAdapter();
  return als.run(adapter, fn);
}

/** Legacy name used across ported routes and libs */
export function getDatabase(): SqliteLike {
  const db = als.getStore();
  if (!db) {
    throw new Error("getDatabase() called outside request context (missing runWithDb middleware)");
  }
  return db;
}

export function createSqliteAdapter(d1: D1Database): SqliteLike {
  return {
    run(sql, params, cb) {
      let p: unknown[] = [];
      let callback: (err: Error | null, ctx?: { changes: number; lastID: number }) => void;
      if (typeof params === "function") {
        callback = params as (err: Error | null, ctx?: { changes: number; lastID: number }) => void;
        p = [];
      } else {
        p = params || [];
        callback = cb as (err: Error | null, ctx?: { changes: number; lastID: number }) => void;
      }
      d1.prepare(sql)
        .bind(...p)
        .run()
        .then((meta) => {
          const ctx = {
            changes: meta.meta.changes ?? 0,
            lastID: meta.meta.last_row_id ?? 0,
          };
          (callback as (this: typeof ctx, err: Error | null) => void).call(ctx, null);
        })
        .catch((e) => callback(e instanceof Error ? e : new Error(String(e))));
    },
    get(sql, params, cb) {
      let p: unknown[] = [];
      let callback: (err: Error | null, row?: Record<string, unknown>) => void;
      if (typeof params === "function") {
        callback = params as (err: Error | null, row?: Record<string, unknown>) => void;
        p = [];
      } else {
        p = params || [];
        callback = cb as (err: Error | null, row?: Record<string, unknown>) => void;
      }
      d1.prepare(sql)
        .bind(...p)
        .first<Record<string, unknown>>()
        .then((row) => callback(null, row ?? undefined))
        .catch((e) => callback(e instanceof Error ? e : new Error(String(e))));
    },
    all(sql, params, cb) {
      let p: unknown[] = [];
      let callback: (err: Error | null, rows?: Record<string, unknown>[]) => void;
      if (typeof params === "function") {
        callback = params as (err: Error | null, rows?: Record<string, unknown>[]) => void;
        p = [];
      } else {
        p = params || [];
        callback = cb as (err: Error | null, rows?: Record<string, unknown>[]) => void;
      }
      d1.prepare(sql)
        .bind(...p)
        .all<Record<string, unknown>>()
        .then((r) => callback(null, r.results ?? []))
        .catch((e) => callback(e instanceof Error ? e : new Error(String(e))));
    },
  };
}

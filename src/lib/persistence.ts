import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Decision } from "./types";

/**
 * Durable persistence for runtime state, backed by node:sqlite (built in, zero
 * deps, file-based). This is the first productization step away from pure
 * in-memory globals: the decision log now survives cold starts / restarts.
 *
 * Design principles:
 *   - OPTIONAL. If the DB can't be opened (read-only FS, disabled, unsupported),
 *     everything silently falls back to in-memory so the portable demo still
 *     runs with zero setup. Persistence is an enhancement, never a hard dep.
 *   - NEVER breaks the request path. Every read/write is wrapped so a storage
 *     error can't fail a gateway decision.
 *   - The DB handle lives on a globalThis singleton so it survives Next.js HMR.
 *
 * Enable/disable:  TRUSTMCP_PERSIST=off  disables it.
 * Location:        TRUSTMCP_DB=path/to.db  (default: .data/trustmcp.db)
 */

type SqliteDb = {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  };
};

const DB_PATH = process.env.TRUSTMCP_DB ?? ".data/trustmcp.db";
const DISABLED = process.env.TRUSTMCP_PERSIST === "off";

interface PersistState {
  db: SqliteDb | null;
  ready: boolean;
}

const g = globalThis as unknown as { __trustmcpDb?: PersistState };

function state(): PersistState {
  if (g.__trustmcpDb) return g.__trustmcpDb;
  const s: PersistState = { db: null, ready: false };
  g.__trustmcpDb = s;

  if (DISABLED) return s;
  try {
    mkdirSync(dirname(DB_PATH), { recursive: true });
    const db = new DatabaseSync(DB_PATH) as unknown as SqliteDb;
    db.exec(
      "CREATE TABLE IF NOT EXISTS decisions (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, json TEXT NOT NULL)",
    );
    db.exec("CREATE INDEX IF NOT EXISTS idx_decisions_ts ON decisions(ts DESC)");
    // Generic snapshot store for singleton state (registries, policy, queues …).
    db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, json TEXT NOT NULL)");
    s.db = db;
    s.ready = true;
  } catch {
    // Unsupported / read-only — stay in pure in-memory mode.
    s.db = null;
    s.ready = false;
  }
  return s;
}

export function persistenceEnabled(): boolean {
  const s = state();
  return s.ready && s.db != null;
}

/** Persist one decision. No-op (and never throws) when persistence is off. */
export function saveDecision(d: Decision): void {
  const s = state();
  if (!s.db) return;
  try {
    s.db
      .prepare("INSERT OR REPLACE INTO decisions (id, ts, json) VALUES (?, ?, ?)")
      .run(d.id, d.ts, JSON.stringify(d));
  } catch {
    // swallow — persistence must never break a gateway decision
  }
}

/** Load the most recent persisted decisions (newest first). */
export function loadDecisions(limit = 200): Decision[] {
  const s = state();
  if (!s.db) return [];
  try {
    const rows = s.db
      .prepare("SELECT json FROM decisions ORDER BY ts DESC LIMIT ?")
      .all(limit) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json) as Decision);
  } catch {
    return [];
  }
}

/** Total persisted decisions (across all time, not just the in-memory window). */
export function decisionCount(): number {
  const s = state();
  if (!s.db) return 0;
  try {
    const row = s.db.prepare("SELECT COUNT(*) AS n FROM decisions").get() as { n: number };
    return row?.n ?? 0;
  } catch {
    return 0;
  }
}

/** Keep the table bounded so a long-running demo can't grow without limit. */
export function pruneDecisions(keep = 5000): void {
  const s = state();
  if (!s.db) return;
  try {
    s.db.exec(
      `DELETE FROM decisions WHERE id NOT IN (SELECT id FROM decisions ORDER BY ts DESC LIMIT ${keep})`,
    );
  } catch {
    // ignore
  }
}

/** Wipe persisted decisions (used by /api/reset?feed=true). */
export function clearPersisted(): void {
  const s = state();
  if (!s.db) return;
  try {
    s.db.exec("DELETE FROM decisions");
  } catch {
    // ignore
  }
}

/**
 * Generic snapshot store for singleton state (upstream registry, policy doc,
 * approval queue, …). Each module flushes its whole state under a stable key on
 * mutation and hydrates from it on first boot. Never throws.
 */
export function saveState(key: string, value: unknown): void {
  const s = state();
  if (!s.db) return;
  try {
    s.db
      .prepare("INSERT OR REPLACE INTO kv (key, json) VALUES (?, ?)")
      .run(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

export function loadState<T>(key: string): T | null {
  const s = state();
  if (!s.db) return null;
  try {
    const row = s.db.prepare("SELECT json FROM kv WHERE key = ?").get(key) as
      | { json: string }
      | undefined;
    return row ? (JSON.parse(row.json) as T) : null;
  } catch {
    return null;
  }
}

/** Drop a snapshot key (used by per-module reset paths). */
export function clearState(key: string): void {
  const s = state();
  if (!s.db) return;
  try {
    s.db.prepare("DELETE FROM kv WHERE key = ?").run(key);
  } catch {
    // ignore
  }
}

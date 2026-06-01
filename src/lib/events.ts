import { recordReputationSignal } from "./reputation";
import { clearPersisted, loadDecisions, saveDecision } from "./persistence";
import type { Decision } from "./types";

/**
 * Decision log + pub/sub for the live dashboard. The in-memory ring is a
 * globalThis singleton so it survives Next.js HMR / route-handler reloads, and
 * it is now backed by durable persistence (see ./persistence): on first boot the
 * ring is hydrated from the store, and every new decision is persisted. The
 * dashboard feed, revenue, analytics, audit and replay all read through
 * recentDecisions(), so this single seam makes all of them survive a restart.
 */
type Listener = (d: Decision) => void;

interface Bus {
  decisions: Decision[];
  listeners: Set<Listener>;
}

const g = globalThis as unknown as { __trustmcpBus?: Bus };

const MAX = 200;

function bus(): Bus {
  if (!g.__trustmcpBus) {
    // Hydrate the in-memory window from durable storage (newest first).
    g.__trustmcpBus = { decisions: loadDecisions(MAX), listeners: new Set() };
  }
  return g.__trustmcpBus;
}

export function recordDecision(d: Decision): void {
  const b = bus();
  b.decisions.unshift(d);
  if (b.decisions.length > MAX) b.decisions.length = MAX;
  // Persist before fan-out so a restart can't lose an observed decision.
  saveDecision(d);
  // Feed the runtime behavioral signal into the reputation write-back ledger.
  recordReputationSignal(d);
  for (const l of b.listeners) {
    try {
      l(d);
    } catch {
      // ignore listener errors
    }
  }
}

export function recentDecisions(limit = 100): Decision[] {
  return bus().decisions.slice(0, limit);
}

/** Wipe the decision feed from both the in-memory ring and durable storage. */
export function clearDecisions(): void {
  bus().decisions.length = 0;
  clearPersisted();
}

export function subscribe(l: Listener): () => void {
  const b = bus();
  b.listeners.add(l);
  return () => b.listeners.delete(l);
}

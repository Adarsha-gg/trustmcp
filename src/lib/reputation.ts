import { createHash } from "node:crypto";
import { submitErc8004Feedback, type Erc8004Submission } from "./erc8004";
import type { Decision } from "./types";

/**
 * Reputation write-back loop — the part that closes the trust loop with Valiron.
 *
 * Valiron answers "who is this agent?" by *reading* on-chain reputation. But the
 * richest behavioral signal — what an agent actually did once it was let through
 * the gate — is generated HERE, at the runtime gateway, and is normally thrown
 * away. This module captures every decision as a behavioral *signal*, aggregates
 * a recommended trust delta per agent, and stages it as ERC-8004 feedback ready
 * to be committed back to the reputation graph.
 *
 * Anchoring uses the same primitive Valiron exposes for exactly this purpose:
 * `getAgentSnapshot()` returns a `snapshotHash` / `previousHash` pair "designed
 * for hash-chain commitment systems that need to commit behavioral state
 * on-chain." We build that hash chain locally from observed behavior, so each
 * commit is a tamper-evident link an operator can anchor on-chain.
 *
 * State is in-memory on a globalThis singleton so it survives Next.js HMR.
 */

export type SignalKind = "injection" | "abuse" | "untrusted" | "reliable" | "clean";
export type Verdict = "BOOST" | "PENALIZE" | "WATCH" | "NEUTRAL";

export interface RepSignal {
  id: string;
  ts: number;
  agentId: string;
  tool: string;
  kind: SignalKind;
  /** Recommended trust-score delta this single observation contributes. */
  delta: number;
  note: string;
}

export interface WritebackEntry {
  id: string;
  agentId: string;
  /** Net recommended trust delta committed in this batch. */
  delta: number;
  signals: number;
  verdict: Verdict;
  /** ERC-8004 feedback payload shape, ready to submit to the reputation graph. */
  feedback: { agentId: string; score: number; tag: string; uri: string };
  snapshotHash: string;
  previousHash: string;
  committedAt: number;
  onchain?: Erc8004Submission;
}

interface AgentRep {
  agentId: string;
  delta: number;
  good: number;
  bad: number;
  lastTs: number;
  /** Signals observed since the last commit (the un-anchored tail). */
  pending: number;
}

interface RepStore {
  agents: Map<string, AgentRep>;
  signals: RepSignal[];
  writeback: WritebackEntry[];
  chainHead: string;
  committed: number;
}

const g = globalThis as unknown as { __trustmcpRep?: RepStore };
function store(): RepStore {
  if (!g.__trustmcpRep) {
    g.__trustmcpRep = {
      agents: new Map(),
      signals: [],
      writeback: [],
      chainHead: "0x0",
      committed: 0,
    };
  }
  return g.__trustmcpRep;
}

/** Bounds so one bad session can't nuke (or inflate) an agent past reason. */
const DELTA_FLOOR = -40;
const DELTA_CEIL = 20;

function sha(input: string): string {
  return "0x" + createHash("sha256").update(input).digest("hex");
}

function getAgentRep(agentId: string): AgentRep {
  const s = store();
  let a = s.agents.get(agentId);
  if (!a) {
    a = { agentId, delta: 0, good: 0, bad: 0, lastTs: 0, pending: 0 };
    s.agents.set(agentId, a);
  }
  return a;
}

/** Map a gateway Decision onto a behavioral reputation signal (or null). */
function deriveSignal(d: Decision): { kind: SignalKind; delta: number; note: string } | null {
  if (d.allow) {
    if (d.payment?.state === "settled") {
      return { kind: "reliable", delta: 3, note: "Completed a paid call in good standing" };
    }
    return { kind: "clean", delta: 1, note: "Clean tool call, no violations" };
  }

  // Operator-driven or not-yet-evaluated denials carry no behavioral signal.
  if (d.blockedBy === "kill-switch" || d.blockedBy === "read-only" || d.blockedBy === "pending-eval") {
    return null;
  }
  // Payment-required is a billing state, not misbehavior.
  if (d.blockedBy === "payment-required") return null;

  if (d.blockedBy === "guardrail") {
    const reason = (d.reasons[0] ?? "").toLowerCase();
    if (reason.includes("injection") || reason.includes("exfil") || reason.includes("traversal") || reason.includes("xss")) {
      return { kind: "injection", delta: -20, note: "Prompt-injection / exfiltration payload caught at runtime" };
    }
    return { kind: "abuse", delta: -10, note: "Behavioral guardrail tripped (budget / velocity / burst / quarantine)" };
  }

  if (d.blockedBy === "tool-policy" || d.blockedBy === "trust-gate") {
    return { kind: "untrusted", delta: -4, note: "Attempted a call above its trust grade" };
  }

  return null;
}

/**
 * Record a behavioral signal from a gateway decision. Called for EVERY decision
 * (tool calls, BYO-API proxy, simulator, attack waves) so the write-back ledger
 * reflects the full runtime picture.
 */
export function recordReputationSignal(d: Decision): void {
  const derived = deriveSignal(d);
  if (!derived) return;
  const s = store();
  const a = getAgentRep(d.agentId);

  a.delta = Math.max(DELTA_FLOOR, Math.min(DELTA_CEIL, a.delta + derived.delta));
  if (derived.delta >= 0) a.good += 1;
  else a.bad += 1;
  a.lastTs = d.ts;
  a.pending += 1;

  const sig: RepSignal = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    ts: d.ts,
    agentId: d.agentId,
    tool: d.tool,
    kind: derived.kind,
    delta: derived.delta,
    note: derived.note,
  };
  s.signals.unshift(sig);
  if (s.signals.length > 120) s.signals.length = 120;
}

function verdictFor(a: AgentRep): Verdict {
  if (a.delta <= -15) return "PENALIZE";
  if (a.delta < 0) return "WATCH";
  if (a.delta >= 5) return "BOOST";
  return "NEUTRAL";
}

/**
 * Commit every agent that has un-anchored behavioral signals. Each commit links
 * to the previous via a SHA-256 hash chain (the shape Valiron's getAgentSnapshot
 * expects), producing tamper-evident ERC-8004 feedback ready to write on-chain.
 */
export function commitWriteback(): { committed: number; entries: WritebackEntry[] } {
  const s = store();
  const fresh: WritebackEntry[] = [];

  for (const a of s.agents.values()) {
    if (a.pending <= 0) continue;
    const previousHash = s.chainHead;
    const verdict = verdictFor(a);
    const body = `${previousHash}|${a.agentId}|${a.delta}|${a.good}|${a.bad}|${Date.now()}`;
    const snapshotHash = sha(body);

    const entry: WritebackEntry = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      agentId: a.agentId,
      delta: a.delta,
      signals: a.pending,
      verdict,
      feedback: {
        agentId: a.agentId,
        // ERC-8004 feedback is a 0-100 score; map our delta onto a 50-centered nudge.
        score: Math.max(0, Math.min(100, 50 + a.delta * 2)),
        tag: verdict === "BOOST" ? "good-standing" : verdict === "NEUTRAL" ? "observed" : "runtime-risk",
        uri: `trustmcp://writeback/${a.agentId}`,
      },
      snapshotHash,
      previousHash,
      committedAt: Date.now(),
    };

    s.chainHead = snapshotHash;
    s.committed += 1;
    a.pending = 0;
    fresh.push(entry);
    s.writeback.unshift(entry);
  }

  if (s.writeback.length > 60) s.writeback.length = 60;
  return { committed: fresh.length, entries: fresh };
}

export async function submitWriteback(entry: WritebackEntry): Promise<Erc8004Submission> {
  const submission = await submitErc8004Feedback({
    agentId: entry.feedback.agentId,
    score: entry.feedback.score,
    tag: entry.feedback.tag,
    uri: entry.feedback.uri,
    snapshotHash: entry.snapshotHash,
    previousHash: entry.previousHash,
  });
  entry.onchain = submission;
  return submission;
}

export async function commitAndSubmitWriteback(): Promise<{
  committed: number;
  entries: WritebackEntry[];
  submissions: Erc8004Submission[];
}> {
  const result = commitWriteback();
  const submissions = await Promise.all(result.entries.map((entry) => submitWriteback(entry)));
  return { ...result, submissions };
}

export interface ReputationSnapshot {
  chainHead: string;
  committed: number;
  pendingSignals: number;
  agents: {
    agentId: string;
    delta: number;
    good: number;
    bad: number;
    pending: number;
    verdict: Verdict;
    suggestedScore: number;
  }[];
  signals: RepSignal[];
  writeback: WritebackEntry[];
}

export function reputationSnapshot(): ReputationSnapshot {
  const s = store();
  const agents = [...s.agents.values()]
    .map((a) => ({
      agentId: a.agentId,
      delta: a.delta,
      good: a.good,
      bad: a.bad,
      pending: a.pending,
      verdict: verdictFor(a),
      suggestedScore: Math.max(0, Math.min(100, 50 + a.delta * 2)),
    }))
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
    .slice(0, 20);
  const pendingSignals = [...s.agents.values()].reduce((n, a) => n + a.pending, 0);
  return {
    chainHead: s.chainHead,
    committed: s.committed,
    pendingSignals,
    agents,
    signals: s.signals.slice(0, 40),
    writeback: s.writeback.slice(0, 20),
  };
}

export function resetReputation(): void {
  const s = store();
  s.agents.clear();
  s.signals.length = 0;
  s.writeback.length = 0;
  s.chainHead = "0x0";
  s.committed = 0;
}

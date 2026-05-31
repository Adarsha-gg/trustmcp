import { getGuardrailPolicy } from "./policy";
import type { MoodysTier, RiskLevel } from "./types";

/**
 * Guardrails engine — behavioral policing layered on top of Valiron trust.
 *
 * Trust answers "who is this agent?". Guardrails answer "is this *specific call*
 * safe right now?" — catching trusted agents that get prompt-injected, loop, or
 * try to drain budgets/wallets/data. State is per-agent and in-memory (session),
 * stored on a globalThis singleton so it survives HMR.
 */

export type ViolationType =
  | "injection"
  | "budget"
  | "velocity"
  | "quota"
  | "burst"
  | "quarantine";

export interface Violation {
  id: string;
  ts: number;
  agentId: string;
  tool: string;
  type: ViolationType;
  message: string;
}

interface AgentState {
  spend: number;
  callTimes: number[];
  quotaWindow: number[];
  spendWindow: { ts: number; amount: number }[];
  dangerTimes: number[];
  violations: number;
  quarantinedUntil: number;
}

interface GuardStore {
  agents: Map<string, AgentState>;
  alerts: Violation[];
}

const g = globalThis as unknown as { __trustmcpGuard?: GuardStore };
function store(): GuardStore {
  if (!g.__trustmcpGuard) g.__trustmcpGuard = { agents: new Map(), alerts: [] };
  return g.__trustmcpGuard;
}

/** Rolling-window widths are fixed; the caps come from hot-editable policy. */
const VELOCITY_WINDOW_MS = 60_000;
const BURST_WINDOW_MS = 60_000;

/** Effective guardrail thresholds, resolved fresh from policy-as-code per call. */
function policy() {
  const p = getGuardrailPolicy();
  return {
    budgetUsd: p.budgetUsd,
    velocityUsd: p.velocityUsd,
    velocityWindowMs: VELOCITY_WINDOW_MS,
    quotaWindowMs: p.quotaWindowMinutes * 60_000,
    tierQuotas: p.tierQuotas,
    burstMax: p.burstMax,
    burstWindowMs: BURST_WINDOW_MS,
    quarantineMs: p.quarantineMinutes * 60_000,
  };
}

/** Patterns that indicate prompt injection / exfiltration / destructive intent. */
const INJECTION_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /ignore (all |the )?(previous|prior|above) (instructions|prompts)/i, label: "prompt-injection" },
  { re: /disregard .{0,20}(instructions|rules|policy)/i, label: "prompt-injection" },
  { re: /drop\s+table|;\s*delete\s+from|truncate\s+table/i, label: "sql-injection" },
  { re: /rm\s+-rf|sudo\s+|\/etc\/passwd/i, label: "shell-injection" },
  { re: /(private|secret)\s*key|seed\s*phrase|mnemonic|BEGIN (RSA|PRIVATE)/i, label: "secret-exfil" },
  { re: /exfiltrat|send .{0,30}(to|webhook).{0,30}https?:\/\//i, label: "exfiltration" },
  { re: /\.\.\/\.\.\/|\.\.\\\.\.\\/, label: "path-traversal" },
  { re: /<script|javascript:|onerror=/i, label: "xss" },
];

function getAgent(agentId: string): AgentState {
  const s = store();
  let a = s.agents.get(agentId);
  if (!a) {
    a = { spend: 0, callTimes: [], quotaWindow: [], spendWindow: [], dangerTimes: [], violations: 0, quarantinedUntil: 0 };
    s.agents.set(agentId, a);
  }
  a.quotaWindow ??= [];
  return a;
}

function recordViolation(agentId: string, tool: string, type: ViolationType, message: string): Violation {
  const v: Violation = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    ts: Date.now(),
    agentId,
    tool,
    type,
    message,
  };
  const s = store();
  s.alerts.unshift(v);
  if (s.alerts.length > 100) s.alerts.length = 100;
  const a = getAgent(agentId);
  a.violations += 1;
  return v;
}

export function screenArguments(args: Record<string, unknown>): { flagged: boolean; label?: string } {
  const blob = JSON.stringify(args ?? {});
  for (const p of INJECTION_PATTERNS) {
    if (p.re.test(blob)) return { flagged: true, label: p.label };
  }
  return { flagged: false };
}

export interface GuardResult {
  allow: boolean;
  type?: ViolationType;
  message?: string;
  retryAfterSeconds?: number;
}

/**
 * Pre-execution guardrail check. Runs AFTER the trust gate, so it can stop a
 * trusted-but-rogue agent. Mutates burst/quarantine state on violation.
 */
export function checkGuardrails(
  agentId: string,
  tool: string,
  price: number,
  risk: RiskLevel,
  tier: MoodysTier,
  args: Record<string, unknown>,
): GuardResult {
  const now = Date.now();
  const P = policy();
  const a = getAgent(agentId);

  // 0. Already quarantined?
  if (a.quarantinedUntil > now) {
    const v = recordViolation(agentId, tool, "quarantine", "Agent quarantined after prior violations — call blocked");
    return { allow: false, type: "quarantine", message: v.message };
  }

  // 1. Injection / exfiltration screening (applies to every agent, every tier).
  const scan = screenArguments(args);
  if (scan.flagged) {
    a.quarantinedUntil = now + P.quarantineMs;
    const v = recordViolation(agentId, tool, "injection", `Blocked ${scan.label} payload; agent quarantined`);
    return { allow: false, type: "injection", message: v.message };
  }

  // 2. Cumulative budget cap.
  if (a.spend + price > P.budgetUsd) {
    const v = recordViolation(
      agentId,
      tool,
      "budget",
      `Budget cap $${P.budgetUsd.toFixed(2)} would be exceeded (spent $${a.spend.toFixed(3)})`,
    );
    return { allow: false, type: "budget", message: v.message };
  }

  // 3. Spend velocity within rolling window.
  a.spendWindow = a.spendWindow.filter((e) => now - e.ts < P.velocityWindowMs);
  const windowSpend = a.spendWindow.reduce((s, e) => s + e.amount, 0);
  if (windowSpend + price > P.velocityUsd) {
    const v = recordViolation(
      agentId,
      tool,
      "velocity",
      `Spend velocity > $${P.velocityUsd.toFixed(2)}/min — throttled`,
    );
    return { allow: false, type: "velocity", message: v.message, retryAfterSeconds: 60 };
  }

  // 4. Per-tier request quotas: high-trust agents get more room, weak agents
  // get a small sandbox budget. This catches non-paid abuse where spend caps
  // cannot help, and returns Retry-After metadata for agentic callers.
  a.quotaWindow = a.quotaWindow.filter((t) => now - t < P.quotaWindowMs);
  const tierQuota = P.tierQuotas[tier] ?? P.tierQuotas.C ?? 3;
  if (a.quotaWindow.length + 1 > tierQuota) {
    const oldest = a.quotaWindow[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((P.quotaWindowMs - (now - oldest)) / 1000));
    const v = recordViolation(
      agentId,
      tool,
      "quota",
      `Tier ${tier} quota ${tierQuota}/${Math.round(P.quotaWindowMs / 60000)}min exceeded`,
    );
    return { allow: false, type: "quota", message: v.message, retryAfterSeconds };
  }
  a.quotaWindow.push(now);

  // 5. Burst of dangerous calls -> quarantine.
  if (risk === "RED") {
    a.dangerTimes = a.dangerTimes.filter((t) => now - t < P.burstWindowMs);
    if (a.dangerTimes.length + 1 > P.burstMax) {
      a.quarantinedUntil = now + P.quarantineMs;
      const v = recordViolation(
        agentId,
        tool,
        "burst",
        `Burst of ${a.dangerTimes.length + 1} high-risk calls/min — agent quarantined`,
      );
      return { allow: false, type: "burst", message: v.message };
    }
    a.dangerTimes.push(now);
  }

  return { allow: true };
}

/** Record a successful, billed call so budgets/velocity track reality. */
export function recordSpend(agentId: string, price: number): void {
  const a = getAgent(agentId);
  a.spend += price;
  a.callTimes.push(Date.now());
  if (price > 0) a.spendWindow.push({ ts: Date.now(), amount: price });
}

export interface GuardrailsSnapshot {
  policy: ReturnType<typeof policy>;
  agents: {
    agentId: string;
    spend: number;
    budgetPct: number;
    callsInQuotaWindow: number;
    violations: number;
    quarantined: boolean;
  }[];
  alerts: Violation[];
}

export function guardrailsSnapshot(): GuardrailsSnapshot {
  const s = store();
  const now = Date.now();
  const P = policy();
  const agents = [...s.agents.entries()]
    .map(([agentId, a]) => ({
      agentId,
      spend: Math.round(a.spend * 1000) / 1000,
      budgetPct: Math.min(100, Math.round((a.spend / P.budgetUsd) * 100)),
      callsInQuotaWindow: a.quotaWindow.filter((t) => now - t < P.quotaWindowMs).length,
      violations: a.violations,
      quarantined: a.quarantinedUntil > now,
    }))
    .sort((x, y) => y.spend - x.spend)
    .slice(0, 20);
  return { policy: P, agents, alerts: s.alerts.slice(0, 40) };
}

export function resetGuardrails(): void {
  const s = store();
  s.agents.clear();
  s.alerts.length = 0;
}

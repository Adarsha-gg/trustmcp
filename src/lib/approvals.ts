import { createHash } from "node:crypto";
import { getApprovalThreshold, getToolPolicy } from "./policy";
import type { ToolDef } from "./types";

/**
 * Human-in-the-loop approvals.
 *
 * Trust + guardrails are automatic. But the highest-stakes actions — moving
 * money, deleting data — warrant a human in the loop even when the agent is
 * fully trusted. When such a call passes every automated check, the gateway
 * PAUSES it: a pending approval is created, the agent receives a 202 with an
 * approval id, and a human approves or denies from the console. On the agent's
 * retry (same agent + tool + args) the resolved verdict is applied — execute on
 * approve, 403 on deny.
 *
 * Requests are keyed by agent+tool+args so the two-request pause/resume flow
 * matches the same logical call. In-memory on a globalThis singleton (HMR-safe).
 */

export type ApprovalStatus = "pending" | "approved" | "denied";

export interface ApprovalRequest {
  id: string;
  key: string;
  ts: number;
  agentId: string;
  tool: string;
  amountUsd: number | null;
  argsPreview: string;
  reason: string;
  status: ApprovalStatus;
  resolvedAt?: number;
}

interface ApprovalStore {
  byKey: Map<string, ApprovalRequest>;
  order: string[]; // keys, newest first
}

const g = globalThis as unknown as { __trustmcpApprovals?: ApprovalStore };
function store(): ApprovalStore {
  if (!g.__trustmcpApprovals) g.__trustmcpApprovals = { byKey: new Map(), order: [] };
  return g.__trustmcpApprovals;
}

/** Pending requests older than this auto-expire (treated as denied). */
const PENDING_TTL_MS = 10 * 60_000;

function sha(input: string): string {
  return createHash("sha256").update(input).digest("hex").slice(0, 12);
}

function keyFor(agentId: string, tool: string, args: Record<string, unknown>): string {
  return `${agentId}::${tool}::${sha(JSON.stringify(args ?? {}))}`;
}

function amountFrom(args: Record<string, unknown>): number | null {
  const a = args?.amountUsd;
  return typeof a === "number" ? a : null;
}

/** Does this call require human sign-off before it runs? Policy can force or waive. */
export function needsApproval(tool: ToolDef, args: Record<string, unknown>): boolean {
  const override = getToolPolicy(tool.name).requiresApproval;
  if (override === true) return true;
  if (override === false) return false;
  // null -> derive: RED tools, or any call at/above the approval threshold.
  if (tool.risk === "RED") return true;
  const amt = amountFrom(args);
  return amt !== null && amt >= getApprovalThreshold();
}

function reasonFor(tool: ToolDef, args: Record<string, unknown>): string {
  const amt = amountFrom(args);
  if (tool.name === "send_payment" && amt !== null) return `Moves $${amt} via x402 — high-stakes transfer`;
  if (tool.risk === "RED") return `${tool.name} is a destructive / high-risk action`;
  if (amt !== null) return `Call value $${amt} ≥ $${getApprovalThreshold()} approval threshold`;
  return "High-stakes action requires human sign-off";
}

export interface ApprovalCheck {
  /** "execute" = approved, proceed. "wait" = pending. "deny" = rejected. */
  outcome: "execute" | "wait" | "deny";
  request: ApprovalRequest;
}

/**
 * Resolve the approval state for a high-stakes call. Creates a pending request
 * on first sight; returns the standing verdict on retry. Expired pendings are
 * treated as denials so a call never hangs forever.
 */
export function requireApproval(
  agentId: string,
  tool: ToolDef,
  args: Record<string, unknown>,
): ApprovalCheck {
  const s = store();
  const key = keyFor(agentId, tool.name, args);
  const now = Date.now();
  let req = s.byKey.get(key);

  if (req && req.status === "pending" && now - req.ts > PENDING_TTL_MS) {
    req.status = "denied";
    req.resolvedAt = now;
    req.reason = "Approval timed out — auto-denied";
  }

  if (!req) {
    const amount = amountFrom(args);
    req = {
      id: `apr_${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      key,
      ts: now,
      agentId,
      tool: tool.name,
      amountUsd: amount,
      argsPreview: JSON.stringify(args ?? {}).slice(0, 120),
      reason: reasonFor(tool, args),
      status: "pending",
    };
    s.byKey.set(key, req);
    s.order = s.order.filter((k) => k !== key); // drop any stale position so a key is never listed twice
    s.order.unshift(key);
    if (s.order.length > 60) {
      const drop = s.order.splice(60);
      for (const k of drop) s.byKey.delete(k);
    }
  }

  if (req.status === "approved") return { outcome: "execute", request: req };
  if (req.status === "denied") return { outcome: "deny", request: req };
  return { outcome: "wait", request: req };
}

export function consumeApproval(agentId: string, tool: ToolDef, args: Record<string, unknown>): void {
  const s = store();
  const key = keyFor(agentId, tool.name, args);
  s.byKey.delete(key);
}

export function resolveApproval(id: string, approve: boolean): ApprovalRequest | null {
  const s = store();
  for (const req of s.byKey.values()) {
    if (req.id === id) {
      req.status = approve ? "approved" : "denied";
      req.resolvedAt = Date.now();
      if (!approve) req.reason = "Denied by operator";
      return req;
    }
  }
  return null;
}

export interface ApprovalsSnapshot {
  pending: ApprovalRequest[];
  resolved: ApprovalRequest[];
  thresholdUsd: number;
}

export function approvalsSnapshot(): ApprovalsSnapshot {
  const s = store();
  const seen = new Set<string>();
  const all = (s.order.map((k) => s.byKey.get(k)).filter(Boolean) as ApprovalRequest[])
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  return {
    pending: all.filter((r) => r.status === "pending").slice(0, 20),
    resolved: all.filter((r) => r.status !== "pending").slice(0, 20),
    thresholdUsd: getApprovalThreshold(),
  };
}

export function resetApprovals(): void {
  const s = store();
  s.byKey.clear();
  s.order.length = 0;
}

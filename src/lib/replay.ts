import { recentDecisions } from "./events";
import { getPolicy, type GuardrailPolicy, type PolicyDoc, type PolicyPatch, type ToolPolicy } from "./policy";
import { dynamicPrice, TOOLS_BY_NAME } from "./tools";
import type { Decision } from "./types";

type ReplayBlocker = Decision["blockedBy"] | "approval-required";

export interface ReplayChange {
  id: string;
  ts: number;
  agentId: string;
  tool: string;
  actual: {
    allow: boolean;
    blockedBy?: Decision["blockedBy"];
    price: number;
  };
  replay: {
    allow: boolean;
    blockedBy?: ReplayBlocker;
    price: number;
    reasons: string[];
  };
  delta: {
    verdict: "newly_allowed" | "newly_blocked" | "unchanged";
    price: number;
  };
}

export interface ReplayResult {
  policy: PolicyDoc;
  summary: {
    total: number;
    actualAllowed: number;
    replayAllowed: number;
    newlyAllowed: number;
    newlyBlocked: number;
    changed: number;
    actualRevenue: number;
    replayRevenue: number;
    revenueDelta: number;
  };
  changes: ReplayChange[];
  caveats: string[];
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function clonePolicy(doc: PolicyDoc): PolicyDoc {
  return {
    tools: Object.fromEntries(
      Object.entries(doc.tools).map(([name, p]) => [name, { ...p } satisfies ToolPolicy]),
    ),
    guardrails: { ...doc.guardrails },
    approvalThresholdUsd: doc.approvalThresholdUsd,
  };
}

function mergePolicy(base: PolicyDoc, patch: PolicyPatch): PolicyDoc {
  const next = clonePolicy(base);

  if (patch.tools) {
    for (const [name, incoming] of Object.entries(patch.tools)) {
      const cur = next.tools[name] ?? { minScore: 65, basePrice: 0, requiresApproval: null };
      next.tools[name] = {
        minScore: incoming.minScore !== undefined ? clamp(Math.round(incoming.minScore), 0, 100) : cur.minScore,
        basePrice: incoming.basePrice !== undefined ? clamp(incoming.basePrice, 0, 100) : cur.basePrice,
        requiresApproval: incoming.requiresApproval !== undefined ? incoming.requiresApproval : cur.requiresApproval,
      };
    }
  }

  if (patch.guardrails) {
    const cur = next.guardrails;
    const g: Partial<GuardrailPolicy> = patch.guardrails;
    next.guardrails = {
      budgetUsd: g.budgetUsd !== undefined ? clamp(g.budgetUsd, 0.01, 1000) : cur.budgetUsd,
      velocityUsd: g.velocityUsd !== undefined ? clamp(g.velocityUsd, 0.01, 1000) : cur.velocityUsd,
      burstMax: g.burstMax !== undefined ? clamp(Math.round(g.burstMax), 1, 100) : cur.burstMax,
      quarantineMinutes: g.quarantineMinutes !== undefined ? clamp(g.quarantineMinutes, 1, 120) : cur.quarantineMinutes,
      quotaWindowMinutes: g.quotaWindowMinutes !== undefined ? clamp(Math.round(g.quotaWindowMinutes), 1, 120) : cur.quotaWindowMinutes,
      tierQuotas: g.tierQuotas !== undefined
        ? {
            ...(cur.tierQuotas ?? {}),
            ...Object.fromEntries(
              Object.entries(g.tierQuotas).map(([tier, max]) => [
                tier,
                typeof max === "number" ? clamp(Math.round(max), 1, 10000) : max,
              ]),
            ),
          }
        : cur.tierQuotas,
    };
  }

  if (patch.approvalThresholdUsd !== undefined) {
    next.approvalThresholdUsd = clamp(patch.approvalThresholdUsd, 0, 100000);
  }

  return next;
}

function replayOne(d: Decision, policy: PolicyDoc): ReplayChange {
  const tool = TOOLS_BY_NAME.get(d.tool);
  const toolPolicy = policy.tools[d.tool] ?? {
    minScore: tool?.minScore ?? 65,
    basePrice: tool?.basePrice ?? d.price,
    requiresApproval: null,
  };
  const replayPrice = tool ? dynamicPrice(toolPolicy.basePrice, d.tier) : toolPolicy.basePrice;
  const reasons: string[] = [];
  let blockedBy: ReplayBlocker | undefined;

  if (d.blockedBy === "trust-gate" || d.blockedBy === "pending-eval") {
    blockedBy = d.blockedBy;
    reasons.push("Identity / evaluation blockers are preserved in replay.");
  } else if (d.score < toolPolicy.minScore) {
    blockedBy = "tool-policy";
    reasons.push(`Replay policy requires score >= ${toolPolicy.minScore}; agent had ${d.score}.`);
  } else if (toolPolicy.requiresApproval === true) {
    blockedBy = "approval-required";
    reasons.push("Replay policy forces human approval for this tool.");
  } else if (toolPolicy.requiresApproval === null && tool?.risk === "RED") {
    blockedBy = "approval-required";
    reasons.push("Replay policy derives human approval from RED tool risk.");
  } else if (d.blockedBy === "payment-required" && replayPrice > 0) {
    blockedBy = "payment-required";
    reasons.push(`Original call was unpaid; replay policy still prices it at $${replayPrice.toFixed(3)}.`);
  } else if (d.blockedBy && !["tool-policy", "payment-required", "approval-required"].includes(d.blockedBy)) {
    blockedBy = d.blockedBy;
    reasons.push(`Non-policy blocker preserved from original decision: ${d.blockedBy}.`);
  } else {
    reasons.push(`Replay policy allows score ${d.score} at floor ${toolPolicy.minScore}.`);
  }

  const allow = !blockedBy;
  const actualPaid = d.payment?.state === "settled" ? d.payment.amount : 0;
  const replayPaid = allow && actualPaid > 0 ? replayPrice : 0;

  let verdict: ReplayChange["delta"]["verdict"] = "unchanged";
  if (!d.allow && allow) verdict = "newly_allowed";
  if (d.allow && !allow) verdict = "newly_blocked";

  return {
    id: d.id,
    ts: d.ts,
    agentId: d.agentId,
    tool: d.tool,
    actual: { allow: d.allow, blockedBy: d.blockedBy, price: actualPaid || d.price },
    replay: { allow, blockedBy, price: replayPaid || replayPrice, reasons },
    delta: {
      verdict,
      price: Math.round((replayPaid - actualPaid) * 1000) / 1000,
    },
  };
}

export function replayPolicyPatch(patch: PolicyPatch, limit = 100): ReplayResult {
  const policy = mergePolicy(getPolicy(), patch);
  const decisions = recentDecisions(clamp(Math.round(limit), 1, 200));
  const changes = decisions.map((d) => replayOne(d, policy));
  const actualAllowed = decisions.filter((d) => d.allow).length;
  const replayAllowed = changes.filter((c) => c.replay.allow).length;
  const actualRevenue = decisions.reduce(
    (sum, d) => sum + (d.payment?.state === "settled" ? d.payment.amount : 0),
    0,
  );
  const replayRevenue = changes.reduce((sum, c) => sum + (c.replay.allow ? Math.max(0, c.replay.price) : 0), 0);
  const newlyAllowed = changes.filter((c) => c.delta.verdict === "newly_allowed").length;
  const newlyBlocked = changes.filter((c) => c.delta.verdict === "newly_blocked").length;

  return {
    policy,
    summary: {
      total: decisions.length,
      actualAllowed,
      replayAllowed,
      newlyAllowed,
      newlyBlocked,
      changed: newlyAllowed + newlyBlocked,
      actualRevenue: Math.round(actualRevenue * 1000) / 1000,
      replayRevenue: Math.round(replayRevenue * 1000) / 1000,
      revenueDelta: Math.round((replayRevenue - actualRevenue) * 1000) / 1000,
    },
    changes: changes.filter((c) => c.delta.verdict !== "unchanged" || c.delta.price !== 0).slice(0, 50),
    caveats: [
      "Replay does not re-run tool arguments, downstream tools, payments, or time-window guardrails.",
      "Identity, pending-evaluation, unpaid-payment, kill-switch, read-only, guardrail, and poisoning blockers are preserved from the original decision.",
      "Use replay to preview trust floors, prices, and approval policy impact before applying a live policy patch.",
    ],
  };
}

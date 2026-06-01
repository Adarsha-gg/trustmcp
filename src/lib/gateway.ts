import { consumeApproval, needsApproval, requireApproval } from "./approvals";
import { recordDecision } from "./events";
import { checkGuardrails, recordSpend } from "./guardrails";
import { getIncident } from "./config";
import { isReadOnlyAllowed } from "./incident";
import { isOperatorEnabled, operatorGate } from "./operator";
import { getToolPolicy } from "./policy";
import { shieldResponse } from "./poisoning";
import { riskFromScore, routeFromScore } from "./trust";
import { bandFloorScore, decodeProof, verifyTrustProof } from "./zk-trust";
import { dynamicPrice, TOOLS_BY_NAME } from "./tools";
import { evaluateAgent } from "./trust";
import type { Decision, ToolDef, TrustResult } from "./types";
import {
  buildPaymentRequirements,
  PAYMENT_ASSET,
  PAYMENT_NETWORK,
  verifyAndSettle,
  type X402Requirements,
} from "./x402";

export interface GateOutcome {
  decision: Decision;
  result?: unknown;
  error?: { code: number; message: string; retryAfterSeconds?: number };
  /** Present when the tool is paid and payment is required (HTTP 402). */
  paymentRequired?: X402Requirements;
  /** Present when a payment settled — receipt for the x-payment-response header. */
  settlement?: { amount: number; txHash: string };
  /** Present when a high-stakes call is paused awaiting human approval (HTTP 202). */
  approvalRequired?: { id: string; reason: string };
}

let counter = 0;
function decisionId(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter}`;
}

/**
 * Core trust-gated tool execution. Every tool call flows through here:
 *   1. Resolve the tool + its trust policy
 *   2. Score the calling agent with Valiron
 *   3. Enforce min-score / pending policy
 *   4. Compute risk-adjusted price
 *   5. Execute the downstream tool (or deny) and log the decision
 */
export async function handleToolCall(
  agentId: string | null,
  toolName: string,
  args: Record<string, unknown>,
  payment?: string | null,
  /** When set, gate this tool instead of looking it up — used for proxied
   *  downstream-MCP tools whose `run` forwards to a real upstream server. */
  toolOverride?: ToolDef,
  /** When set, a zero-knowledge trust proof is verified instead of resolving an
   *  agent id — the gateway learns only the proven predicate, never identity. */
  trustProof?: string | null,
): Promise<GateOutcome> {
  const tool = toolOverride ?? TOOLS_BY_NAME.get(toolName);

  if (!tool) {
    return { error: { code: -32601, message: `Unknown tool: ${toolName}` } } as GateOutcome;
  }

  // Effective rules from policy-as-code (hot-editable), falling back to the
  // tool's declared defaults (so proxied tools without a policy entry still gate).
  const pol = getToolPolicy(toolName, { minScore: tool.minScore, basePrice: tool.basePrice });

  // Zero-knowledge trust proof: an agent may prove "trust ≥ this tool's floor
  // (and World-ID verified)" instead of sending x-agent-id. The gateway verifies
  // the proof and learns only the predicate — never the identity, wallet, or
  // exact score. A valid proof yields an identity-free pseudonym for guardrails.
  let zkTrust: TrustResult | null = null;
  if (trustProof) {
    const decoded = decodeProof(trustProof);
    const v = decoded ? verifyTrustProof(decoded, pol.minScore) : { ok: false, reason: "malformed proof" };
    if (!v.ok || !decoded) {
      const decision: Decision = {
        id: decisionId(), ts: Date.now(), agentId: "zk-anon", tool: toolName,
        allow: false, blockedBy: "trust-gate", score: 0, tier: "C", riskLevel: "RED",
        route: "sandbox_only", price: 0,
        reasons: [`ZK trust proof rejected — ${v.reason ?? "invalid proof"}`], source: "zk",
      };
      recordDecision(decision);
      return { decision, error: { code: 403, message: `ZK proof rejected: ${v.reason ?? "invalid"}` } };
    }
    const floor = bandFloorScore(v.band!);
    agentId = v.pseudonym!;
    zkTrust = {
      agentId, allow: true, score: floor, tier: v.band!,
      riskLevel: riskFromScore(floor), route: routeFromScore(floor),
      reasons: [`ZK proof verified — tier ≥ ${v.band}${v.worldId ? " · World ID ✓" : ""}; identity withheld`],
      source: "zk",
    };
  }

  if (!agentId) {
    const decision: Decision = {
      id: decisionId(),
      ts: Date.now(),
      agentId: "anonymous",
      tool: toolName,
      allow: false,
      blockedBy: "trust-gate",
      score: 0,
      tier: "C",
      riskLevel: "RED",
      route: "sandbox_only",
      price: 0,
      reasons: ["Missing agent identity (x-agent-id header)"],
      source: "mock",
    };
    recordDecision(decision);
    return { decision, error: { code: 401, message: "Missing agent identity" } };
  }

  if (getIncident() === "fail_closed") {
    const decision: Decision = {
      id: decisionId(),
      ts: Date.now(),
      agentId,
      tool: toolName,
      allow: false,
      blockedBy: "kill-switch",
      score: 0,
      tier: "C",
      riskLevel: "RED",
      route: "sandbox_only",
      price: 0,
      reasons: ["Kill switch active — gateway is fail-closed until disabled"],
      source: "mock",
    };
    recordDecision(decision);
    return { decision, error: { code: 503, message: "Gateway fail-closed" } };
  }

  let trust: TrustResult;
  if (zkTrust) {
    // Trust already established by the zero-knowledge proof — skip the Valiron
    // lookup entirely, so the gateway never resolves who this agent is.
    trust = zkTrust;
  } else if (isOperatorEnabled()) {
    // Real Valiron operator gate — also logs billable usage to the dashboard.
    const og = await operatorGate(agentId, {
      pricePerCall: pol.basePrice,
      minTrustScore: pol.minScore,
      tool: toolName,
    });
    trust = {
      agentId,
      allow: og.allow,
      score: og.score,
      tier: og.tier,
      riskLevel: og.riskLevel,
      route: og.route,
      reasons: og.reasons,
      source: "live",
      pending: og.pending,
    };
  } else {
    trust = await evaluateAgent(agentId, { minScore: pol.minScore });
  }
  const price = dynamicPrice(pol.basePrice, trust.tier);

  const base: Omit<Decision, "allow" | "blockedBy"> = {
    id: decisionId(),
    ts: Date.now(),
    agentId,
    tool: toolName,
    score: trust.score,
    tier: trust.tier,
    riskLevel: trust.riskLevel,
    route: trust.route,
    price,
    reasons: trust.reasons,
    source: trust.source,
  };

  if (trust.pending) {
    const decision: Decision = {
      ...base,
      allow: false,
      blockedBy: "pending-eval",
      reasons: ["Agent pending evaluation — retry in 30s"],
    };
    recordDecision(decision);
    return { decision, error: { code: 403, message: "Agent pending evaluation" } };
  }

  if (getIncident() === "read_only" && !isReadOnlyAllowed(tool.risk, toolName)) {
    const decision: Decision = {
      ...base,
      allow: false,
      blockedBy: "read-only",
      reasons: [`Read-only mode — "${toolName}" blocked; only public GREEN tools allowed`],
    };
    recordDecision(decision);
    return { decision, error: { code: 403, message: "Read-only incident mode" } };
  }

  if (trust.score < pol.minScore) {
    const decision: Decision = {
      ...base,
      allow: false,
      blockedBy: "tool-policy",
      reasons: [
        `Tool "${toolName}" requires score ≥ ${pol.minScore}; agent has ${trust.score} (${trust.tier})`,
      ],
    };
    recordDecision(decision);
    return {
      decision,
      error: {
        code: 403,
        message: `Insufficient trust: need ${pol.minScore}, have ${trust.score} (${trust.tier})`,
      },
    };
  }

  // Guardrails: police the actual call even for trusted agents (injection,
  // budget, velocity, burst, quarantine). This is what stops a hijacked AAA.
  const guard = checkGuardrails(agentId, toolName, price, trust.riskLevel, trust.tier, args);
  if (!guard.allow) {
    const decision: Decision = {
      ...base,
      allow: false,
      blockedBy: "guardrail",
      reasons: [`Guardrail (${guard.type}): ${guard.message}`],
    };
    recordDecision(decision);
    return {
      decision,
      error: {
        code: guard.type === "velocity" || guard.type === "quota" ? 429 : 403,
        message: `Guardrail blocked: ${guard.message}`,
        retryAfterSeconds: guard.retryAfterSeconds,
      },
    };
  }

  // Human-in-the-loop: high-stakes calls pause for sign-off even when fully
  // trusted. First sight -> 202 pending; on retry the operator's verdict applies.
  let consumeSatisfiedApproval = false;
  if (needsApproval(tool, args)) {
    const check = requireApproval(agentId, tool, args);
    if (check.outcome === "wait") {
      const decision: Decision = {
        ...base,
        allow: false,
        blockedBy: "approval-required",
        reasons: [`Awaiting human approval — ${check.request.reason} (id ${check.request.id})`],
      };
      recordDecision(decision);
      return {
        decision,
        error: { code: 202, message: `Awaiting human approval (id ${check.request.id})` },
        approvalRequired: { id: check.request.id, reason: check.request.reason },
      };
    }
    if (check.outcome === "deny") {
      const decision: Decision = {
        ...base,
        allow: false,
        blockedBy: "approval-denied",
        reasons: [`Human approval denied — ${check.request.reason}`],
      };
      recordDecision(decision);
      return { decision, error: { code: 403, message: "Approval denied by operator" } };
    }
    // outcome === "execute" -> approved; consume after the downstream tool runs so
    // a pre-execution payment challenge does not burn the human approval.
    consumeSatisfiedApproval = true;
  }

  // x402: paid tools require settled payment before execution. Price is already
  // trust-adjusted, so low-trust agents are quoted (and pay) more.
  if (price > 0) {
    const settled = await verifyAndSettle(payment ?? null, price);
    if (!settled.ok) {
      const decision: Decision = {
        ...base,
        allow: false,
        blockedBy: "payment-required",
        reasons: [`402 Payment Required — $${price.toFixed(3)} ${PAYMENT_ASSET} (${settled.reason ?? "payment needed"})`],
        payment: { state: "required", amount: price, network: PAYMENT_NETWORK(), asset: PAYMENT_ASSET },
      };
      recordDecision(decision);
      return {
        decision,
        error: { code: 402, message: `Payment required: $${price.toFixed(3)} ${PAYMENT_ASSET}` },
        paymentRequired: buildPaymentRequirements(toolName, price),
      };
    }

    const result = await tool.run(args);
    if (consumeSatisfiedApproval) consumeApproval(agentId, tool, args);
    recordSpend(agentId, price);
    const poison = poisonGuard(base, agentId, toolName, result);
    if (poison) return poison;
    const decision: Decision = {
      ...base,
      allow: true,
      payment: {
        state: "settled",
        amount: settled.amount,
        network: PAYMENT_NETWORK(),
        asset: PAYMENT_ASSET,
        txHash: settled.txHash,
      },
    };
    recordDecision(decision);
    return { decision, result, settlement: { amount: settled.amount, txHash: settled.txHash! } };
  }

  // Free tool — no payment needed.
  const result = await tool.run(args);
  if (consumeSatisfiedApproval) consumeApproval(agentId, tool, args);
  recordSpend(agentId, price);
  const poison = poisonGuard(base, agentId, toolName, result);
  if (poison) return poison;
  const decision: Decision = { ...base, allow: true };
  recordDecision(decision);
  return { decision, result };
}

/**
 * Tool Poisoning Shield (runtime channel): scan a tool's response before it
 * reaches the agent. If hidden instructions / exfiltration / invisible-unicode
 * payloads are found, withhold the poisoned result and return a block instead.
 * Returns null when the response is clean.
 */
function poisonGuard(
  base: Omit<Decision, "allow" | "blockedBy">,
  agentId: string,
  toolName: string,
  result: unknown,
): GateOutcome | null {
  const hits = shieldResponse(toolName, agentId, result);
  if (hits.length === 0) return null;
  const labels = hits.map((h) => h.label).join(", ");
  const decision: Decision = {
    ...base,
    allow: false,
    blockedBy: "tool-poisoning",
    reasons: [`Tool-poisoning shield: poisoned response withheld (${labels})`],
  };
  recordDecision(decision);
  return {
    decision,
    error: { code: 502, message: `Poisoned tool response blocked (${labels})` },
  };
}

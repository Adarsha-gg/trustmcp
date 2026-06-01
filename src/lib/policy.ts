import CHECKED_IN_POLICY from "../../trustmcp.policy";
import { clearState, loadState, saveState } from "./persistence";
import { TOOLS } from "./tools";
import type { MoodysTier } from "./types";

const PERSIST_KEY = "policy";

/**
 * Policy-as-code — the single, hot-reloadable source of truth for the rules the
 * gateway enforces. Trust thresholds, prices, approval requirements, and the
 * guardrail caps all live here so an operator can tune the gateway from the
 * console (or a checked-in `trustmcp.policy` document) without a redeploy.
 *
 * The gateway, guardrails, and approval layers read their effective values from
 * here. Edits apply on the next call — no restart. In-memory on a globalThis
 * singleton, seeded from the tool catalog + sane defaults.
 */

export interface ToolPolicy {
  minScore: number;
  basePrice: number;
  /** true = always human-review, false = never, null = derive (RED or ≥ threshold). */
  requiresApproval: boolean | null;
}

export interface GuardrailPolicy {
  budgetUsd: number;
  velocityUsd: number;
  burstMax: number;
  quarantineMinutes: number;
  quotaWindowMinutes: number;
  tierQuotas: Partial<Record<MoodysTier, number>>;
}

export interface PolicyDoc {
  tools: Record<string, ToolPolicy>;
  guardrails: GuardrailPolicy;
  approvalThresholdUsd: number;
}

function defaultTierQuotas(): Record<MoodysTier, number> {
  return {
    AAA: 120,
    AA: 100,
    A: 80,
    BAA: 60,
    BA: 40,
    B: 25,
    CAA: 10,
    CA: 5,
    C: 3,
  };
}

function defaults(): PolicyDoc {
  const tools: Record<string, ToolPolicy> = {};
  const checkedIn: PolicyDoc = CHECKED_IN_POLICY;
  for (const t of TOOLS) {
    tools[t.name] = checkedIn.tools[t.name] ?? {
      minScore: t.minScore,
      basePrice: t.basePrice,
      requiresApproval: null,
    };
  }
  return {
    tools,
    guardrails: {
      ...checkedIn.guardrails,
      quotaWindowMinutes: checkedIn.guardrails.quotaWindowMinutes ?? 5,
      tierQuotas: {
        ...defaultTierQuotas(),
        ...(checkedIn.guardrails.tierQuotas ?? {}),
      },
    },
    approvalThresholdUsd: checkedIn.approvalThresholdUsd,
  };
}

const g = globalThis as unknown as { __trustmcpPolicy?: PolicyDoc };
function doc(): PolicyDoc {
  // Hydrate operator edits from durable storage; otherwise seed from defaults.
  if (!g.__trustmcpPolicy) g.__trustmcpPolicy = loadState<PolicyDoc>(PERSIST_KEY) ?? defaults();
  g.__trustmcpPolicy.guardrails.quotaWindowMinutes ??= 5;
  g.__trustmcpPolicy.guardrails.tierQuotas = {
    ...defaultTierQuotas(),
    ...(g.__trustmcpPolicy.guardrails.tierQuotas ?? {}),
  };
  return g.__trustmcpPolicy;
}

export function getPolicy(): PolicyDoc {
  return doc();
}

export function getToolPolicy(
  name: string,
  fallback?: { minScore: number; basePrice: number },
): ToolPolicy {
  const d = doc();
  if (d.tools[name]) return d.tools[name];
  const t = TOOLS.find((x) => x.name === name);
  return {
    minScore: fallback?.minScore ?? t?.minScore ?? 65,
    basePrice: fallback?.basePrice ?? t?.basePrice ?? 0,
    requiresApproval: null,
  };
}

export function getGuardrailPolicy(): GuardrailPolicy {
  return doc().guardrails;
}

export function getApprovalThreshold(): number {
  return doc().approvalThresholdUsd;
}

/** Clamp helpers keep operator edits inside sane ranges. */
function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export interface PolicyPatch {
  tools?: Record<string, Partial<ToolPolicy>>;
  guardrails?: Partial<GuardrailPolicy>;
  approvalThresholdUsd?: number;
}

/** Merge a partial patch into the live policy. Returns the new document. */
export function updatePolicy(patch: PolicyPatch): PolicyDoc {
  const d = doc();
  if (patch.tools) {
    for (const [name, tp] of Object.entries(patch.tools)) {
      const cur = d.tools[name] ?? { minScore: 65, basePrice: 0, requiresApproval: null };
      d.tools[name] = {
        minScore: tp.minScore !== undefined ? clamp(Math.round(tp.minScore), 0, 100) : cur.minScore,
        basePrice: tp.basePrice !== undefined ? clamp(tp.basePrice, 0, 100) : cur.basePrice,
        requiresApproval: tp.requiresApproval !== undefined ? tp.requiresApproval : cur.requiresApproval,
      };
    }
  }
  if (patch.guardrails) {
    const gp = d.guardrails;
    d.guardrails = {
      budgetUsd: patch.guardrails.budgetUsd !== undefined ? clamp(patch.guardrails.budgetUsd, 0.01, 1000) : gp.budgetUsd,
      velocityUsd: patch.guardrails.velocityUsd !== undefined ? clamp(patch.guardrails.velocityUsd, 0.01, 1000) : gp.velocityUsd,
      burstMax: patch.guardrails.burstMax !== undefined ? clamp(Math.round(patch.guardrails.burstMax), 1, 100) : gp.burstMax,
      quarantineMinutes: patch.guardrails.quarantineMinutes !== undefined ? clamp(patch.guardrails.quarantineMinutes, 1, 120) : gp.quarantineMinutes,
      quotaWindowMinutes: patch.guardrails.quotaWindowMinutes !== undefined ? clamp(Math.round(patch.guardrails.quotaWindowMinutes), 1, 120) : gp.quotaWindowMinutes,
      tierQuotas: patch.guardrails.tierQuotas !== undefined
        ? {
            ...defaultTierQuotas(),
            ...(gp.tierQuotas ?? {}),
            ...Object.fromEntries(
              Object.entries(patch.guardrails.tierQuotas).map(([tier, max]) => [
                tier,
                typeof max === "number" ? clamp(Math.round(max), 1, 10000) : max,
              ]),
            ),
          }
        : gp.tierQuotas,
    };
  }
  if (patch.approvalThresholdUsd !== undefined) {
    d.approvalThresholdUsd = clamp(patch.approvalThresholdUsd, 0, 100000);
  }
  saveState(PERSIST_KEY, d);
  return d;
}

export function resetPolicy(): PolicyDoc {
  g.__trustmcpPolicy = defaults();
  clearState(PERSIST_KEY);
  return g.__trustmcpPolicy;
}

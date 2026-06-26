import { getChain, getMode } from "./config";
import {
  readAgentReputation,
  scoreReputation,
  toAgentId,
  type AgentReputation,
} from "./erc8004-read";
import type {
  AgentPassport,
  MoodysTier,
  RiskLevel,
  RouteDecision,
  TrustResult,
} from "./types";

/**
 * Trust layer for the TrustMCP gateway.
 *
 * Reads the agent's ERC-8004 on-chain reputation directly (see erc8004-read.ts)
 * and scores it in-house — no third-party trust SDK. Falls back to a
 * deterministic local profile registry when the agent id isn't an ERC-8004 token
 * id, when the registries are unreachable, or when mode=mock. This keeps the
 * live demo bulletproof on stage while exercising the real registries whenever a
 * network + real numeric agent ids exist.
 *
 * (Replaces the former @valiron/sdk dependency. The reputation graph is ours now.)
 */

function tierFromScore(score: number): MoodysTier {
  if (score >= 95) return "AAA";
  if (score >= 88) return "AA";
  if (score >= 80) return "A";
  if (score >= 70) return "BAA";
  if (score >= 60) return "BA";
  if (score >= 50) return "B";
  if (score >= 35) return "CAA";
  if (score >= 20) return "CA";
  return "C";
}

function riskFromScore(score: number): RiskLevel {
  if (score >= 70) return "GREEN";
  if (score >= 45) return "YELLOW";
  return "RED";
}

function routeFromScore(score: number): RouteDecision {
  if (score >= 70) return "prod";
  if (score >= 60) return "prod_throttled";
  if (score >= 35) return "sandbox";
  return "sandbox_only";
}

/**
 * Seeded profiles used for the offline fallback + the canned demo agents.
 * Real ERC-8004 numeric agent ids hit the live registries first.
 */
const MOCK_PROFILES: Record<string, number> = {
  "aaa-trusted-agent": 96,
  "a-tier-research-bot": 82,
  "hijacked-agent": 92,
  "broke-agent": 74,
  "b-tier-bot": 54,
  "low-trust-scraper": 38,
  "malicious-drainer": 9,
};

// Agents that should look brand-new (no reputation yet -> pending sandbox).
const PENDING_AGENTS = new Set(["unknown-newcomer"]);

function mockProfile(agentId: string): TrustResult {
  if (PENDING_AGENTS.has(agentId)) {
    return {
      agentId,
      allow: false,
      score: 0,
      tier: "C",
      riskLevel: "RED",
      route: "sandbox",
      reasons: ["Agent pending evaluation — first-seen, sandbox running"],
      source: "mock",
      pending: true,
    };
  }

  // Stable pseudo-score for any unknown id so the demo is deterministic.
  let score = MOCK_PROFILES[agentId];
  if (score === undefined) {
    let h = 0;
    for (let i = 0; i < agentId.length; i++) h = (h * 31 + agentId.charCodeAt(i)) >>> 0;
    score = 25 + (h % 60); // 25-84
  }

  return {
    agentId,
    allow: score >= 65,
    score,
    tier: tierFromScore(score),
    riskLevel: riskFromScore(score),
    route: routeFromScore(score),
    reasons:
      score >= 65
        ? [`On-chain + behavioral score ${score} ≥ gate floor 65`]
        : [`Score ${score} below gate floor 65`],
    source: "mock",
  };
}

/** Build a live TrustResult from on-chain reputation. */
function trustFromReputation(
  agentId: string,
  rep: AgentReputation,
  minScore: number,
): TrustResult {
  // No on-chain feedback yet -> treat as first-seen, hold in sandbox.
  if (!rep.hasOnchain) {
    return {
      agentId,
      allow: false,
      score: 0,
      tier: "C",
      riskLevel: "RED",
      route: "sandbox",
      reasons: [`Agent #${rep.agentId} has no ERC-8004 feedback yet — sandbox`],
      source: "live",
      pending: true,
    };
  }
  const score = scoreReputation(rep);
  return {
    agentId,
    allow: score >= minScore,
    score,
    tier: tierFromScore(score),
    riskLevel: riskFromScore(score),
    route: routeFromScore(score),
    reasons:
      score >= minScore
        ? [
            `ERC-8004 score ${score} (${tierFromScore(score)}) ≥ ${minScore} — ` +
              `${rep.feedbackCount} feedback from ${rep.uniqueClients} clients`,
          ]
        : [`ERC-8004 score ${score} (${tierFromScore(score)}) < ${minScore}`],
    source: "live",
  };
}

export async function evaluateAgent(
  agentId: string,
  opts: { minScore?: number } = {},
): Promise<TrustResult> {
  const minScore = opts.minScore ?? 65;
  const mode = getMode();

  if (mode === "mock") {
    const m = mockProfile(agentId);
    return { ...m, allow: m.score >= minScore && !m.pending };
  }

  const id = toAgentId(agentId);
  if (id === null) {
    // Not an ERC-8004 numeric id — can't read on-chain. Fall back to local
    // profile (auto), or fail-closed in strict live mode.
    if (mode === "live") {
      return {
        agentId,
        allow: false,
        score: 0,
        tier: "C",
        riskLevel: "RED",
        route: "sandbox_only",
        reasons: ["No ERC-8004 agent id — fail-closed deny (strict live mode)"],
        source: "live",
      };
    }
    const m = mockProfile(agentId);
    return { ...m, allow: m.score >= minScore && !m.pending };
  }

  try {
    const rep = await readAgentReputation(id);
    const t = trustFromReputation(agentId, rep, minScore);
    return { ...t, allow: t.score >= minScore && !t.pending };
  } catch {
    if (mode === "live") {
      // No silent fallback in strict live mode — surface a fail-closed deny.
      return {
        agentId,
        allow: false,
        score: 0,
        tier: "C",
        riskLevel: "RED",
        route: "sandbox_only",
        reasons: ["Trust gate unavailable — fail-closed deny"],
        source: "live",
      };
    }
    const m = mockProfile(agentId);
    return { ...m, allow: m.score >= minScore && !m.pending };
  }
}

/**
 * Full trust "passport" for an agent — the richer profile behind the gate
 * decision. Uses the real ERC-8004 registries (identity wallet + reputation
 * summary) when live, else a synthesized mock so the inspector always renders.
 */
export async function inspectAgent(agentId: string): Promise<AgentPassport> {
  const mode = getMode();
  const id = mode !== "mock" ? toAgentId(agentId) : null;

  if (id !== null) {
    try {
      const rep = await readAgentReputation(id);
      const score = rep.hasOnchain ? scoreReputation(rep) : 0;
      return {
        agentId,
        source: "live",
        name: `agent #${rep.agentId}`,
        wallet: rep.wallet,
        chain: getChain(),
        score,
        tier: tierFromScore(score),
        riskLevel: riskFromScore(score),
        route: routeFromScore(score),
        reasons: rep.hasOnchain
          ? [`${rep.feedbackCount} ERC-8004 feedback from ${rep.uniqueClients} clients`]
          : ["No ERC-8004 feedback yet"],
        signals: {
          onchain: {
            present: rep.hasOnchain,
            feedbackCount: rep.feedbackCount,
            averageScore: Math.round(rep.averageScore ?? 0),
          },
          sandbox: { present: false, tier: null, graduated: null },
          worldId: { verified: false, level: null },
          icebreaker: { present: false, handles: [] },
        },
      };
    } catch {
      if (mode === "live") {
        return mockPassport(agentId, true);
      }
    }
  }

  return mockPassport(agentId, false);
}

function mockPassport(agentId: string, unreachable: boolean): AgentPassport {
  const t = mockProfile(agentId);
  return {
    agentId,
    source: "mock",
    name: agentId.replace(/-/g, " "),
    wallet: "0x" + Math.abs(hash(agentId)).toString(16).padStart(40, "0").slice(0, 40),
    chain: getChain(),
    score: t.score,
    tier: t.tier,
    riskLevel: t.riskLevel,
    route: t.route,
    reasons: unreachable
      ? ["Live registries unreachable — showing synthesized profile"]
      : t.reasons,
    signals: {
      onchain: {
        present: t.score > 40,
        feedbackCount: t.score > 40 ? 3 + (Math.abs(hash(agentId)) % 12) : 0,
        averageScore: t.score,
      },
      sandbox: { present: true, tier: t.tier, graduated: t.score >= 65 },
      worldId: {
        verified: t.score >= 80,
        level: t.score >= 80 ? "orb" : null,
      },
      icebreaker: { present: false, handles: [] },
    },
  };
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export { tierFromScore, riskFromScore, routeFromScore };

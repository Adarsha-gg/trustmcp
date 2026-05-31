import { inspectAgent } from "./trust";
import type { AgentPassport } from "./types";

export interface OnboardingStep {
  id: string;
  title: string;
  status: "done" | "todo";
  detail: string;
}

export interface OnboardingPlan {
  agent: Pick<AgentPassport, "agentId" | "score" | "tier" | "riskLevel" | "route" | "source">;
  readyForPartners: boolean;
  targetScore: number;
  steps: OnboardingStep[];
}

export async function buildOnboardingPlan(agentId: string, targetScore = 80): Promise<OnboardingPlan> {
  const p = await inspectAgent(agentId);
  const steps: OnboardingStep[] = [
    {
      id: "onchain-reputation",
      title: "Establish on-chain reputation",
      status: p.signals.onchain.present ? "done" : "todo",
      detail: p.signals.onchain.present
        ? `${p.signals.onchain.feedbackCount} feedback events, average score ${p.signals.onchain.averageScore}.`
        : "Collect ERC-8004 feedback from clean tool calls before calling partner APIs.",
    },
    {
      id: "sandbox-graduation",
      title: "Graduate behavioral sandbox",
      status: p.signals.sandbox.graduated ? "done" : "todo",
      detail: p.signals.sandbox.graduated
        ? `Sandbox tier ${p.signals.sandbox.tier}; graduated for production routing.`
        : "Run low-risk tools without guardrail violations until the sandbox tier graduates.",
    },
    {
      id: "world-id",
      title: "Verify personhood / uniqueness",
      status: p.signals.worldId.verified ? "done" : "todo",
      detail: p.signals.worldId.verified
        ? `World ID verified at ${p.signals.worldId.level ?? "unknown"} level.`
        : "Attach a World ID proof so sellers can distinguish a real operator from throwaway automation.",
    },
    {
      id: "partner-floor",
      title: `Reach partner trust floor ${targetScore}`,
      status: p.score >= targetScore ? "done" : "todo",
      detail: p.score >= targetScore
        ? `Current score ${p.score} meets the recommended partner floor.`
        : `Current score ${p.score}; needs +${targetScore - p.score} points before high-trust partners should allow writes/payments.`,
    },
  ];

  return {
    agent: {
      agentId: p.agentId,
      score: p.score,
      tier: p.tier,
      riskLevel: p.riskLevel,
      route: p.route,
      source: p.source,
    },
    readyForPartners: p.score >= targetScore && steps.every((s) => s.status === "done"),
    targetScore,
    steps,
  };
}

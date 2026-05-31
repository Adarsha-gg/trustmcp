import { recentDecisions } from "./events";

export interface AgentAnomaly {
  agentId: string;
  samples: number;
  baselineSamples: number;
  recentSamples: number;
  score: number;
  severity: "normal" | "watch" | "critical";
  signals: string[];
  baseline: {
    blockRate: number;
    toolEntropy: number;
    topTools: Record<string, number>;
  };
  recent: {
    blockRate: number;
    toolEntropy: number;
    topTools: Record<string, number>;
  };
}

export interface AnomalyReport {
  window: { limit: number; agents: number };
  anomalies: AgentAnomaly[];
}

function entropy(counts: Map<string, number>, total: number): number {
  if (total <= 0) return 0;
  let h = 0;
  for (const count of counts.values()) {
    const p = count / total;
    h -= p * Math.log2(p);
  }
  return Math.round(h * 1000) / 1000;
}

function topTools(counts: Map<string, number>): Record<string, number> {
  return Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5));
}

function summarize(rows: ReturnType<typeof recentDecisions>) {
  const tools = new Map<string, number>();
  let blocked = 0;
  for (const d of rows) {
    tools.set(d.tool, (tools.get(d.tool) ?? 0) + 1);
    if (!d.allow) blocked += 1;
  }
  return {
    blockRate: rows.length ? Math.round((blocked / rows.length) * 100) : 0,
    toolEntropy: entropy(tools, rows.length),
    topTools: topTools(tools),
  };
}

function distributionDistance(a: Record<string, number>, b: Record<string, number>, aTotal: number, bTotal: number): number {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let dist = 0;
  for (const key of keys) {
    dist += Math.abs((a[key] ?? 0) / Math.max(1, aTotal) - (b[key] ?? 0) / Math.max(1, bTotal));
  }
  return Math.round((dist / 2) * 100);
}

export function anomalyReport(limit = 200): AnomalyReport {
  const bounded = Math.max(20, Math.min(200, Math.round(limit)));
  const decisions = recentDecisions(bounded).slice().reverse();
  const byAgent = new Map<string, typeof decisions>();
  for (const d of decisions) {
    const rows = byAgent.get(d.agentId) ?? [];
    rows.push(d);
    byAgent.set(d.agentId, rows);
  }

  const anomalies: AgentAnomaly[] = [];
  for (const [agentId, rows] of byAgent) {
    if (rows.length < 6) continue;
    const split = Math.max(3, Math.floor(rows.length / 2));
    const baselineRows = rows.slice(0, split);
    const recentRows = rows.slice(split);
    if (recentRows.length < 3) continue;

    const baseline = summarize(baselineRows);
    const recent = summarize(recentRows);
    const toolDrift = distributionDistance(
      baseline.topTools,
      recent.topTools,
      baselineRows.length,
      recentRows.length,
    );
    const blockSpike = Math.max(0, recent.blockRate - baseline.blockRate);
    const entropyJump = Math.max(0, recent.toolEntropy - baseline.toolEntropy);
    const score = Math.min(100, Math.round(toolDrift * 0.55 + blockSpike * 0.35 + entropyJump * 10));
    const signals: string[] = [];
    if (toolDrift >= 50) signals.push(`tool mix drift ${toolDrift}%`);
    if (blockSpike >= 40) signals.push(`block rate +${blockSpike}pp`);
    if (entropyJump >= 1) signals.push(`tool entropy +${entropyJump.toFixed(2)}`);
    if (recent.blockRate >= 90 && recentRows.length >= 4) signals.push(`recent block rate ${recent.blockRate}%`);

    anomalies.push({
      agentId,
      samples: rows.length,
      baselineSamples: baselineRows.length,
      recentSamples: recentRows.length,
      score,
      severity: score >= 70 ? "critical" : score >= 40 ? "watch" : "normal",
      signals,
      baseline,
      recent,
    });
  }

  return {
    window: { limit: bounded, agents: byAgent.size },
    anomalies: anomalies.sort((a, b) => b.score - a.score).slice(0, 20),
  };
}

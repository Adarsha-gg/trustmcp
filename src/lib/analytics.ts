import { recentDecisions } from "./events";

export interface AnalyticsRow {
  id: string;
  calls: number;
  allowed: number;
  blocked: number;
  blockRate: number;
  settledSpend: number;
  quotedSpend: number;
  projectedMonthlySpend: number;
}

export interface AnalyticsAlert {
  level: "watch" | "critical";
  code: string;
  message: string;
  agentId?: string;
  tool?: string;
}

export interface SpendAnalytics {
  window: {
    limit: number;
    observedSeconds: number;
    firstTs: number | null;
    lastTs: number | null;
  };
  totals: {
    calls: number;
    allowed: number;
    blocked: number;
    blockRate: number;
    settledRevenue: number;
    quotedRevenue: number;
    projectedMonthlyRevenue: number;
  };
  agents: AnalyticsRow[];
  tools: AnalyticsRow[];
  alerts: AnalyticsAlert[];
}

type MutableRow = Omit<AnalyticsRow, "blockRate" | "projectedMonthlySpend">;

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function emptyRow(id: string): MutableRow {
  return { id, calls: 0, allowed: 0, blocked: 0, settledSpend: 0, quotedSpend: 0 };
}

function finalize(row: MutableRow, observedSeconds: number): AnalyticsRow {
  const monthlyScale = observedSeconds > 0 ? (30 * 24 * 60 * 60) / observedSeconds : 0;
  return {
    ...row,
    settledSpend: round(row.settledSpend),
    quotedSpend: round(row.quotedSpend),
    blockRate: row.calls ? Math.round((row.blocked / row.calls) * 100) : 0,
    projectedMonthlySpend: round(row.settledSpend * monthlyScale),
  };
}

export function spendAnalytics(limit = 200): SpendAnalytics {
  const bounded = Math.max(1, Math.min(200, Math.round(limit)));
  const decisions = recentDecisions(bounded).slice().reverse();
  const firstTs = decisions[0]?.ts ?? null;
  const lastTs = decisions.at(-1)?.ts ?? null;
  const observedSeconds = firstTs && lastTs ? Math.max(1, Math.round((lastTs - firstTs) / 1000)) : 0;

  const byAgent = new Map<string, MutableRow>();
  const byTool = new Map<string, MutableRow>();
  let allowed = 0;
  let settledRevenue = 0;
  let quotedRevenue = 0;

  for (const d of decisions) {
    const settled = d.payment?.state === "settled" ? d.payment.amount : 0;
    const quoted = d.payment ? d.payment.amount : d.price;
    settledRevenue += settled;
    quotedRevenue += quoted;
    if (d.allow) allowed += 1;

    for (const [key, map] of [[d.agentId, byAgent], [d.tool, byTool]] as const) {
      const row = map.get(key) ?? emptyRow(key);
      row.calls += 1;
      row.allowed += d.allow ? 1 : 0;
      row.blocked += d.allow ? 0 : 1;
      row.settledSpend += settled;
      row.quotedSpend += quoted;
      map.set(key, row);
    }
  }

  const agents = [...byAgent.values()]
    .map((row) => finalize(row, observedSeconds))
    .sort((a, b) => b.settledSpend - a.settledSpend || b.calls - a.calls)
    .slice(0, 12);
  const tools = [...byTool.values()]
    .map((row) => finalize(row, observedSeconds))
    .sort((a, b) => b.settledSpend - a.settledSpend || b.calls - a.calls)
    .slice(0, 12);

  const blocked = decisions.length - allowed;
  const monthlyScale = observedSeconds > 0 ? (30 * 24 * 60 * 60) / observedSeconds : 0;
  const alerts: AnalyticsAlert[] = [];

  for (const a of agents) {
    if (a.calls >= 3 && a.blockRate >= 80) {
      alerts.push({
        level: "critical",
        code: "agent-high-block-rate",
        agentId: a.id,
        message: `${a.id} is blocked on ${a.blockRate}% of recent calls.`,
      });
    }
    if (a.projectedMonthlySpend >= 100) {
      alerts.push({
        level: "watch",
        code: "projected-spend",
        agentId: a.id,
        message: `${a.id} projects to $${a.projectedMonthlySpend.toFixed(2)}/month at current pace.`,
      });
    }
  }

  for (const t of tools) {
    if (t.calls >= 3 && t.blockRate >= 80) {
      alerts.push({
        level: "watch",
        code: "tool-high-block-rate",
        tool: t.id,
        message: `${t.id} has a ${t.blockRate}% block rate in recent traffic.`,
      });
    }
  }

  return {
    window: { limit: bounded, observedSeconds, firstTs, lastTs },
    totals: {
      calls: decisions.length,
      allowed,
      blocked,
      blockRate: decisions.length ? Math.round((blocked / decisions.length) * 100) : 0,
      settledRevenue: round(settledRevenue),
      quotedRevenue: round(quotedRevenue),
      projectedMonthlyRevenue: round(settledRevenue * monthlyScale),
    },
    agents,
    tools,
    alerts: alerts.slice(0, 20),
  };
}

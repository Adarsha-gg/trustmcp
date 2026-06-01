import { approvalsSnapshot, resolveApproval } from "@/lib/approvals";
import { anomalyReport } from "@/lib/anomaly";
import { spendAnalytics } from "@/lib/analytics";
import { buildAndAnchorAuditExport, buildAuditExport } from "@/lib/audit";
import { getChain, getIncident, getMode, setIncident, type IncidentMode } from "@/lib/config";
import { recentDecisions } from "@/lib/events";
import { guardrailsSnapshot } from "@/lib/guardrails";
import {
  registerUpstream as registerMcpUpstream,
  listUpstreams as listMcpUpstreams,
} from "@/lib/mcp-upstreams";
import { buildOnboardingPlan } from "@/lib/onboarding";
import { requireOperator } from "@/lib/operator-auth";
import { shieldSnapshot } from "@/lib/poisoning";
import type { PolicyPatch } from "@/lib/policy";
import { replayPolicyPatch } from "@/lib/replay";
import { commitAndSubmitWriteback, reputationSnapshot } from "@/lib/reputation";
import { inspectAgent, evaluateAgent } from "@/lib/trust";
import {
  addUpstream as addApiUpstream,
  listUpstreams as listApiUpstreams,
} from "@/lib/upstreams";
import { deriveAgentKey, encodeProof, proveTrust } from "@/lib/zk-trust";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Operator MCP server — run the whole gateway from your CLI / MCP client.
 *
 * The /api/mcp endpoint is for AGENTS calling gated tools. This one is for the
 * OPERATOR: add an MCP server or API, inspect an agent, approve a paused
 * payment, commit the reputation write-back, flip the kill switch — all as MCP
 * tool calls, so you never have to open the dashboard. Add it to Claude/Cursor:
 *
 *   claude mcp add --transport http trustmcp-ops \
 *     https://<deploy>/api/mcp/operator --header "x-operator-token: <token>"
 */

interface JsonRpcReq {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type Args = Record<string, unknown>;
interface OpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (a: Args) => Promise<unknown> | unknown;
}

const obj = (props: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties: props,
  required,
});
const str = { type: "string" };
const num = { type: "number" };
const bool = { type: "boolean" };

const TOOLS: OpTool[] = [
  {
    name: "gateway_status",
    description: "Overall gateway health: traffic, allow/block, revenue, incident mode, trust mode.",
    inputSchema: obj({}),
    run: () => {
      const d = recentDecisions(200);
      const allowed = d.filter((x) => x.allow).length;
      const revenue = d.reduce((s, x) => s + (x.payment?.state === "settled" ? x.payment.amount : 0), 0);
      return {
        decisions: d.length,
        allowed,
        blocked: d.length - allowed,
        revenueUsd: Math.round(revenue * 1000) / 1000,
        incident: getIncident(),
        trustMode: getMode(),
        chain: getChain(),
      };
    },
  },
  {
    name: "inspect_agent",
    description: "Resolve an agent id/wallet into its full Valiron trust passport (score, tier, signals).",
    inputSchema: obj({ agentId: str }, ["agentId"]),
    run: (a) => inspectAgent(String(a.agentId)),
  },
  {
    name: "agent_onboarding_plan",
    description: "Turn an agent trust passport into concrete steps for reaching a partner-ready trust floor.",
    inputSchema: obj({ agentId: str, targetScore: num }, ["agentId"]),
    run: (a) => buildOnboardingPlan(String(a.agentId), typeof a.targetScore === "number" ? a.targetScore : 80),
  },
  {
    name: "list_upstreams",
    description: "List every registered upstream — both BYO APIs and downstream MCP servers — with their trust gates.",
    inputSchema: obj({}),
    run: () => ({
      apis: listApiUpstreams().map((u) => ({ id: u.id, name: u.name, baseUrl: u.baseUrl, minScore: u.minScore, pricePerCall: u.pricePerCall })),
      mcpServers: listMcpUpstreams().map((u) => ({ id: u.id, name: u.name, url: u.url, minScore: u.minScore })),
    }),
  },
  {
    name: "register_mcp_server",
    description: "Trust-gate a real downstream MCP server. Its tools become gated + namespaced under this gateway.",
    inputSchema: obj({ id: str, url: str, name: str, minScore: num }, ["id", "url"]),
    run: (a) => {
      const r = registerMcpUpstream({
        id: String(a.id),
        name: a.name ? String(a.name) : String(a.id),
        url: String(a.url),
        minScore: typeof a.minScore === "number" ? a.minScore : 50,
        pricePerCall: 0,
        risk: "YELLOW",
      });
      return r.ok ? { ok: true, registered: a.id } : { ok: false, error: r.error };
    },
  },
  {
    name: "register_api",
    description: "Trust-gate + x402-monetize any HTTPS API as a reverse proxy at /api/gateway/<id>/<path>.",
    inputSchema: obj({ name: str, baseUrl: str, minScore: num, pricePerCall: num }, ["name", "baseUrl"]),
    run: (a) => {
      try {
        const u = addApiUpstream({
          name: String(a.name),
          baseUrl: String(a.baseUrl),
          minScore: typeof a.minScore === "number" ? a.minScore : 50,
          pricePerCall: typeof a.pricePerCall === "number" ? a.pricePerCall : 0.01,
        });
        return { ok: true, id: u.id, endpoint: `/api/gateway/${u.id}/<path>` };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "failed" };
      }
    },
  },
  {
    name: "list_pending_approvals",
    description: "List high-stakes calls paused awaiting human sign-off.",
    inputSchema: obj({}),
    run: () => approvalsSnapshot().pending,
  },
  {
    name: "resolve_approval",
    description: "Approve or deny a paused high-stakes call by id.",
    inputSchema: obj({ id: str, decision: { type: "string", enum: ["approve", "deny"] } }, ["id", "decision"]),
    run: (a) => {
      const r = resolveApproval(String(a.id), a.decision === "approve");
      return r ? { ok: true, status: r.status, tool: r.tool } : { ok: false, error: "approval not found" };
    },
  },
  {
    name: "reputation_status",
    description: "Behavioral reputation write-back ledger: pending signals, recommended trust deltas, hash-chain head.",
    inputSchema: obj({}),
    run: () => {
      const s = reputationSnapshot();
      return { pendingSignals: s.pendingSignals, committedBatches: s.committed, chainHead: s.chainHead, agents: s.agents.slice(0, 8) };
    },
  },
  {
    name: "export_audit_log",
    description: "Export recent gateway decisions as a tamper-evident hash chain for audits and disputes.",
    inputSchema: obj({ limit: num, anchor: bool }),
    run: (a) => {
      const limit = typeof a.limit === "number" ? a.limit : 100;
      return a.anchor === true ? buildAndAnchorAuditExport(limit) : buildAuditExport(limit);
    },
  },
  {
    name: "commit_writeback",
    description: "Commit pending behavioral signals back to the reputation graph as hash-chained ERC-8004 feedback.",
    inputSchema: obj({}),
    run: async () => {
      const r = await commitAndSubmitWriteback();
      return { committed: r.committed, submissions: r.submissions, chainHead: reputationSnapshot().chainHead };
    },
  },
  {
    name: "guardrails_status",
    description: "Behavioral guardrail state: policy caps, per-agent spend, recent violations.",
    inputSchema: obj({}),
    run: () => {
      const s = guardrailsSnapshot();
      return { policy: s.policy, agents: s.agents.slice(0, 8), recentAlerts: s.alerts.slice(0, 6) };
    },
  },
  {
    name: "simulate_policy_replay",
    description: "Replay recent gateway decisions against a proposed policy patch without mutating live policy.",
    inputSchema: obj({
      patch: {
        type: "object",
        description: "Same shape accepted by /api/policy: tools, guardrails, approvalThresholdUsd.",
      },
      limit: num,
    }, ["patch"]),
    run: (a) => replayPolicyPatch((a.patch ?? {}) as PolicyPatch, typeof a.limit === "number" ? a.limit : 100),
  },
  {
    name: "spend_analytics",
    description: "Revenue, quoted spend, top agents/tools, monthly projections, and alert flags from recent decisions.",
    inputSchema: obj({ limit: num }),
    run: (a) => spendAnalytics(typeof a.limit === "number" ? a.limit : 200),
  },
  {
    name: "anomaly_report",
    description: "Detect per-agent behavior drift from recent decisions: tool-mix drift, block-rate spikes, and entropy jumps.",
    inputSchema: obj({ limit: num }),
    run: (a) => anomalyReport(typeof a.limit === "number" ? a.limit : 200),
  },
  {
    name: "shield_status",
    description: "Tool Poisoning Shield: tools quarantined for poisoned descriptions + recent poison-response blocks.",
    inputSchema: obj({}),
    run: () => {
      const s = shieldSnapshot();
      return { blocked: s.blocked, quarantinedTools: s.quarantinedTools, recent: s.events.slice(0, 6) };
    },
  },
  {
    name: "set_incident_mode",
    description: "Flip the gateway incident mode: normal | read_only | fail_closed (kill switch).",
    inputSchema: obj({ mode: { type: "string", enum: ["normal", "read_only", "fail_closed"] } }, ["mode"]),
    run: (a) => {
      const mode = a.mode as IncidentMode;
      if (!["normal", "read_only", "fail_closed"].includes(mode)) return { ok: false, error: "invalid mode" };
      setIncident(mode);
      return { ok: true, incident: mode };
    },
  },
  {
    name: "generate_trust_proof",
    description: "Generate a zero-knowledge trust proof for an agent (proves tier ≥ floor without revealing identity).",
    inputSchema: obj({ agentId: str }, ["agentId"]),
    run: async (a) => {
      const agentId = String(a.agentId);
      const trust = await evaluateAgent(agentId);
      const proof = proveTrust(deriveAgentKey(agentId), trust.tier, trust.score >= 80, `ops-${Date.now().toString(36)}`);
      return { xTrustProof: encodeProof(proof), revealed: { tier: trust.tier, worldId: trust.score >= 80 }, hides: "identity, wallet, exact score" };
    },
  },
];

const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

function ok(id: JsonRpcReq["id"], result: unknown) {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, result });
}
function rpcErr(id: JsonRpcReq["id"], code: number, message: string) {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

export async function POST(req: Request) {
  // Operator console = privileged. Requires the operator token in production;
  // frictionless in local dev.
  const denied = requireOperator(req);
  if (denied) return denied;

  let body: JsonRpcReq;
  try {
    body = (await req.json()) as JsonRpcReq;
  } catch {
    return rpcErr(null, -32700, "Parse error");
  }
  const { id, method, params } = body;

  switch (method) {
    case "initialize":
      return ok(id, {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "trustmcp-operator", version: "0.1.0" },
        instructions: "Operate the TrustMCP gateway from your client: register upstreams, inspect agents, approve high-stakes calls, commit reputation write-back, flip the kill switch.",
      });
    case "notifications/initialized":
      return new Response(null, { status: 202 });
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
    case "tools/call": {
      const name = params?.name as string | undefined;
      const args = (params?.arguments as Args) ?? {};
      const tool = name ? TOOLS_BY_NAME.get(name) : undefined;
      if (!tool) return rpcErr(id, -32601, `Unknown operator tool: ${name}`);
      try {
        const result = await tool.run(args);
        return ok(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
      } catch (e) {
        return ok(id, { isError: true, content: [{ type: "text", text: JSON.stringify({ error: e instanceof Error ? e.message : "tool failed" }) }] });
      }
    }
    default:
      return rpcErr(id, -32601, `Method not found: ${method}`);
  }
}

export async function GET() {
  return Response.json({
    name: "trustmcp-operator",
    transport: "streamable-http (json-rpc)",
    endpoint: "/api/mcp/operator",
    tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
    install: 'claude mcp add --transport http trustmcp-ops <ORIGIN>/api/mcp/operator',
  });
}

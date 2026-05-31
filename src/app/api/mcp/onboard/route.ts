import {
  linkWorldId,
  listOnboardSessions,
  onboardStatus,
  proveKey,
  runSandbox,
  startOnboard,
} from "@/lib/onboarding-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Agent onboarding MCP server — take a brand-new agent from "unknown" to
 * "trust-graded" from the CLI. Intentionally UNGATED (a newcomer has no trust
 * and no operator token yet); it only mutates that agent's own onboarding
 * session. Add it the same one-command way:
 *
 *   claude mcp add --transport http trustmcp-onboard <origin>/api/mcp/onboard
 */

interface JsonRpcReq {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}
type Args = Record<string, unknown>;

const obj = (props: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties: props, required });
const str = { type: "string" };

const TOOLS = [
  {
    name: "onboard_start",
    description: "Begin onboarding a new agent. Returns a checklist + a challenge nonce to sign.",
    inputSchema: obj({ handle: str, wallet: str }, ["handle"]),
    run: (a: Args) => startOnboard(String(a.handle), a.wallet ? String(a.wallet) : null),
  },
  {
    name: "onboard_prove_key",
    description: "Prove key ownership by signing the onboarding nonce (EIP-191 style).",
    inputSchema: obj({ handle: str, signature: str }, ["handle", "signature"]),
    run: (a: Args) => proveKey(String(a.handle), String(a.signature ?? "")),
  },
  {
    name: "onboard_link_world_id",
    description: "Attach a World ID proof of personhood to the agent's identity (raises trust).",
    inputSchema: obj({ handle: str, proof: str }, ["handle"]),
    run: (a: Args) => linkWorldId(String(a.handle), a.proof ? String(a.proof) : undefined),
  },
  {
    name: "onboard_run_sandbox",
    description: "Run the behavioral sandbox evaluation and compute the agent's tier/score.",
    inputSchema: obj({ handle: str }, ["handle"]),
    run: (a: Args) => runSandbox(String(a.handle)),
  },
  {
    name: "onboard_status",
    description: "Show the agent's current trust profile + which tools are now in reach.",
    inputSchema: obj({ handle: str }, ["handle"]),
    run: (a: Args) => onboardStatus(String(a.handle)),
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
        serverInfo: { name: "trustmcp-onboard", version: "0.1.0" },
        instructions: "Onboard a new agent from unknown to trust-graded: onboard_start → onboard_prove_key → onboard_link_world_id → onboard_run_sandbox → onboard_status.",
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
      if (!tool) return rpcErr(id, -32601, `Unknown onboarding tool: ${name}`);
      const result = tool.run(args);
      return ok(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
    }
    default:
      return rpcErr(id, -32601, `Method not found: ${method}`);
  }
}

export async function GET() {
  return Response.json({
    name: "trustmcp-onboard",
    transport: "streamable-http (json-rpc)",
    endpoint: "/api/mcp/onboard",
    tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
    sessions: listOnboardSessions(),
  });
}

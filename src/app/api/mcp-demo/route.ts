import { createHash } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A plain, ungated downstream MCP server — the thing TrustMCP sits in front of.
 *
 * It speaks the same JSON-RPC MCP dialect as any real MCP server (initialize,
 * tools/list, tools/call) and has NO trust logic of its own. TrustMCP's
 * `/api/mcp` registers this as an upstream, fetches this catalog, and forwards
 * calls here over real HTTP *after* the trust → guardrails → approval → x402
 * pipeline passes. Point TrustMCP at any real MCP URL the same way; this one is
 * self-hosted so the demo never depends on an external server being up.
 */

interface JsonRpcReq {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: "echo",
    description: "Echo back the provided text.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    run: (a: Record<string, unknown>) => ({ echoed: String(a.text ?? "") }),
  },
  {
    name: "reverse",
    description: "Reverse the provided text.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    run: (a: Record<string, unknown>) => ({ reversed: String(a.text ?? "").split("").reverse().join("") }),
  },
  {
    name: "sha256",
    description: "Return the SHA-256 hash of the provided text.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    run: (a: Record<string, unknown>) => ({ sha256: createHash("sha256").update(String(a.text ?? "")).digest("hex") }),
  },
];

function ok(id: JsonRpcReq["id"], result: unknown) {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, result });
}
function err(id: JsonRpcReq["id"], code: number, message: string) {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

export async function POST(req: Request) {
  let body: JsonRpcReq;
  try {
    body = (await req.json()) as JsonRpcReq;
  } catch {
    return err(null, -32700, "Parse error");
  }
  const { id, method, params } = body;

  switch (method) {
    case "initialize":
      return ok(id, {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "demo-mcp-server", version: "1.0.0" },
      });
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
    case "tools/call": {
      const name = params?.name as string | undefined;
      const args = (params?.arguments as Record<string, unknown>) ?? {};
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return err(id, -32601, `Unknown tool: ${name}`);
      return ok(id, { content: [{ type: "text", text: JSON.stringify(tool.run(args)) }] });
    }
    default:
      return err(id, -32601, `Method not found: ${method}`);
  }
}

export async function GET() {
  return Response.json({ name: "demo-mcp-server", tools: TOOLS.map((t) => t.name) });
}

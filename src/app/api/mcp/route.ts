import { NextRequest } from "next/server";
import { handleToolCall } from "@/lib/gateway";
import {
  buildProxiedToolDef,
  getUpstreamById,
  isToolQuarantined,
  listAllProxiedTools,
  parseProxiedToolName,
} from "@/lib/mcp-upstreams";
import { TOOLS } from "@/lib/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * MCP-compatible Streamable HTTP endpoint (JSON-RPC 2.0).
 *
 * Implements `initialize`, `tools/list`, and `tools/call`. Every `tools/call`
 * is run through the Valiron trust gate before the downstream tool executes,
 * so a real MCP client can point at this URL and inherit trust gating for free.
 *
 * Agent identity is read from the `x-agent-id` header (ERC-8004 id) or
 * `x-agent-address` (key-based wallet), falling back to params._meta.agentId.
 */

interface JsonRpcReq {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

function ok(id: JsonRpcReq["id"], result: unknown) {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, result });
}

function err(id: JsonRpcReq["id"], code: number, message: string, data?: unknown) {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message, data } });
}

function agentFromRequest(req: NextRequest, params?: Record<string, unknown>): string | null {
  const header = req.headers.get("x-agent-id") || req.headers.get("x-agent-address");
  if (header) return header;
  const meta = params?._meta as Record<string, unknown> | undefined;
  if (meta && typeof meta.agentId === "string") return meta.agentId;
  return null;
}

export async function POST(req: NextRequest) {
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
        serverInfo: { name: "trustmcp-gateway", version: "0.1.0" },
        instructions:
          "Trust-gated MCP gateway. Tool calls are scored by Valiron; low-trust agents are throttled or blocked.",
      });

    case "notifications/initialized":
      return new Response(null, { status: 202 });

    case "ping":
      return ok(id, {});

    case "tools/list": {
      const native = TOOLS.map((t) => ({
        name: t.name,
        description: `${t.description} [trust≥${t.minScore}, risk=${t.risk}${
          t.basePrice ? `, $${t.basePrice}/call` : ""
        }]`,
        inputSchema: t.inputSchema,
      }));
      // Merge in tools proxied from registered downstream MCP servers, gated by
      // this gateway and namespaced `<upstream>.<tool>`. Tools whose description
      // is poisoned are quarantined by the shield and withheld from the agent.
      const proxied = (await listAllProxiedTools())
        .filter(({ poisoned }) => !poisoned)
        .map(({ upstream, tool }) => ({
          name: `${upstream.id}.${tool.name}`,
          description: `${tool.description} [via ${upstream.name}, trust≥${upstream.minScore}]`,
          inputSchema: tool.inputSchema,
        }));
      return ok(id, { tools: [...native, ...proxied] });
    }

    case "tools/call": {
      const agentId = agentFromRequest(req, params);
      const name = params?.name as string | undefined;
      const args = (params?.arguments as Record<string, unknown>) ?? {};
      if (!name) return err(id, -32602, "Missing tool name");

      const meta = params?._meta as Record<string, unknown> | undefined;
      const payment = req.headers.get("x-payment") ?? (meta?.payment as string | undefined) ?? null;
      // Zero-knowledge trust proof (privacy-preserving alternative to x-agent-id).
      const trustProof = req.headers.get("x-trust-proof") ?? (meta?.trustProof as string | undefined) ?? null;

      // Proxied downstream-MCP tool (`<upstream>.<tool>`)? Gate it through the
      // same pipeline, then forward to the real upstream server over HTTP.
      const proxied = parseProxiedToolName(name);
      let outcome;
      if (proxied) {
        const upstream = getUpstreamById(proxied.upstreamId);
        if (!upstream) return err(id, -32601, `Unknown MCP upstream: ${proxied.upstreamId}`);
        // Poison shield (description channel): scan the catalog on-demand so a
        // direct call can't bypass a poisoned-description quarantine even if the
        // agent never fetched tools/list first.
        await listAllProxiedTools();
        if (isToolQuarantined(name)) {
          return ok(id, {
            isError: true,
            content: [{ type: "text", text: JSON.stringify({ denied: true, code: 403, message: `Tool "${name}" quarantined by poison shield (poisoned description)` }) }],
          });
        }
        const toolDef = buildProxiedToolDef(upstream, proxied.tool);
        outcome = await handleToolCall(agentId, toolDef.name, args, payment, toolDef, trustProof);
      } else {
        outcome = await handleToolCall(agentId, name, args, payment, undefined, trustProof);
      }

      if (outcome.error) {
        // Surface as a tool result with isError so MCP clients see the denial.
        // For 402, include the x402 `accepts` so the agent can pay and retry.
        return ok(id, {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  denied: true,
                  ...outcome.error,
                  ...(outcome.paymentRequired ? { paymentRequired: outcome.paymentRequired } : {}),
                  decision: outcome.decision,
                },
                null,
                2,
              ),
            },
          ],
        });
      }

      return ok(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                allowed: true,
                tier: outcome.decision.tier,
                price: outcome.decision.price,
                payment: outcome.decision.payment ?? null,
                result: outcome.result,
              },
              null,
              2,
            ),
          },
        ],
      });
    }

    default:
      return err(id, -32601, `Method not found: ${method}`);
  }
}

export async function GET() {
  return Response.json({
    name: "trustmcp-gateway",
    transport: "streamable-http (json-rpc)",
    endpoint: "/api/mcp",
    methods: ["initialize", "tools/list", "tools/call"],
  });
}

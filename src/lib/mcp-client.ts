/**
 * Minimal MCP client — JSON-RPC over HTTP to a downstream MCP server. Used by
 * the gateway to forward `tools/list` and `tools/call` to a real upstream MCP
 * server after the trust pipeline passes.
 */

export interface DownstreamTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

let rpcId = 0;

async function rpc(url: string, method: string, params?: Record<string, unknown>): Promise<unknown> {
  rpcId += 1;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId, method, params }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Downstream MCP HTTP ${res.status}`);
  const json = (await res.json()) as { result?: unknown; error?: { message: string } };
  if (json.error) throw new Error(json.error.message);
  return json.result;
}

/** Fetch the downstream server's tool catalog. */
export async function listDownstreamTools(url: string): Promise<DownstreamTool[]> {
  const result = (await rpc(url, "tools/list")) as { tools?: DownstreamTool[] };
  return result.tools ?? [];
}

/** Invoke a tool on the downstream server and return its parsed result. */
export async function callDownstreamTool(
  url: string,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const result = (await rpc(url, "tools/call", { name, arguments: args })) as {
    content?: { type: string; text?: string }[];
    isError?: boolean;
  };
  const text = result.content?.find((c) => c.type === "text")?.text;
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return result;
}

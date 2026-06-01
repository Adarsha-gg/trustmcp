import { callDownstreamTool, listDownstreamTools, type DownstreamTool } from "./mcp-client";
import { loadState, saveState } from "./persistence";
import { isToolQuarantined, shieldDescription } from "./poisoning";
import type { RiskLevel, ToolDef } from "./types";
import { assertSafeUrl, UnsafeUrlError } from "./upstreams";

/**
 * Registry of downstream MCP servers that TrustMCP gates. Each upstream is a
 * real MCP server reachable over HTTP JSON-RPC; TrustMCP fetches its catalog,
 * exposes the tools (namespaced `<id>.<tool>`) through its own /api/mcp, and
 * forwards calls there AFTER the trust → guardrails → approval → x402 pipeline.
 *
 * This is the productized version of "drop-in protection for any MCP server":
 * the downstream needs zero trust logic of its own. Seeded with a self-hosted
 * demo server so the flow works end-to-end offline; register any real MCP URL
 * the same way. In-memory on a globalThis singleton (HMR-safe).
 */

export interface McpUpstream {
  id: string;
  name: string;
  url: string;
  /** Minimum Valiron score required to call any tool on this server. */
  minScore: number;
  /** Trust-adjusted base price per call (USD). */
  pricePerCall: number;
  /** Risk band applied to proxied tools (drives guardrail burst rules). */
  risk: RiskLevel;
  builtin?: boolean;
}

interface UpstreamStore {
  upstreams: Map<string, McpUpstream>;
  seeded: boolean;
}

const g = globalThis as unknown as { __trustmcpMcpUpstreams?: UpstreamStore };
const PERSIST_KEY = "mcp-upstreams";

function store(): UpstreamStore {
  if (!g.__trustmcpMcpUpstreams) {
    const upstreams = new Map<string, McpUpstream>();
    // Hydrate user-registered (non-builtin) MCP servers from durable storage.
    const saved = loadState<McpUpstream[]>(PERSIST_KEY);
    if (saved) for (const u of saved) if (!u.builtin) upstreams.set(u.id, u);
    g.__trustmcpMcpUpstreams = { upstreams, seeded: false };
  }
  return g.__trustmcpMcpUpstreams;
}

/** Flush user-registered MCP servers (builtins are re-seeded each boot). */
function persist(): void {
  const userAdded = [...store().upstreams.values()].filter((u) => !u.builtin);
  saveState(PERSIST_KEY, userAdded);
}

const DEMO_ORIGIN = process.env.TRUSTMCP_ORIGIN ?? "http://localhost:3000";

function seed(): void {
  const s = store();
  if (s.seeded) return;
  s.seeded = true;
  s.upstreams.set("demo", {
    id: "demo",
    name: "Demo MCP server (self-hosted)",
    url: `${DEMO_ORIGIN}/api/mcp-demo`,
    minScore: 40,
    pricePerCall: 0,
    risk: "GREEN",
    builtin: true,
  });
}

export function listUpstreams(): McpUpstream[] {
  seed();
  return [...store().upstreams.values()];
}

export function getUpstreamById(id: string): McpUpstream | undefined {
  seed();
  return store().upstreams.get(id);
}

export function registerUpstream(input: Omit<McpUpstream, "builtin">): { ok: boolean; error?: string } {
  seed();
  if (!input.id || !/^[a-z0-9-]+$/.test(input.id)) return { ok: false, error: "id must be lowercase alphanumeric / dashes" };
  if (store().upstreams.has(input.id)) return { ok: false, error: "id already registered" };
  if (!["GREEN", "YELLOW", "RED"].includes(input.risk)) return { ok: false, error: "risk must be GREEN, YELLOW, or RED" };

  let url: URL;
  try {
    url = assertSafeUrl(input.url);
  } catch (e) {
    return { ok: false, error: e instanceof UnsafeUrlError ? e.message : "Invalid upstream URL" };
  }

  store().upstreams.set(input.id, {
    ...input,
    name: input.name.trim().slice(0, 80) || input.id,
    url: (url.origin + url.pathname).replace(/\/$/, ""),
    minScore: Math.round(clampNum(input.minScore, 50, 0, 100)),
    pricePerCall: clampNum(input.pricePerCall, 0, 0, 100),
  });
  persist();
  return { ok: true };
}

export function removeUpstream(id: string): void {
  const s = store();
  const u = s.upstreams.get(id);
  if (u && !u.builtin) {
    s.upstreams.delete(id);
    persist();
  }
}

const NS = ".";
export function proxiedToolName(upstreamId: string, tool: string): string {
  return `${upstreamId}${NS}${tool}`;
}
export function parseProxiedToolName(name: string): { upstreamId: string; tool: string } | null {
  const i = name.indexOf(NS);
  if (i <= 0) return null;
  return { upstreamId: name.slice(0, i), tool: name.slice(i + 1) };
}

/**
 * List all proxied tools across every upstream. Each downstream tool's
 * description + schema is scanned at connect-time by the Tool Poisoning Shield;
 * poisoned tools are flagged (and the shield quarantines them) so callers can
 * keep them out of the agent's tools/list.
 */
export async function listAllProxiedTools(): Promise<
  { upstream: McpUpstream; tool: DownstreamTool; poisoned: boolean }[]
> {
  const out: { upstream: McpUpstream; tool: DownstreamTool; poisoned: boolean }[] = [];
  for (const upstream of listUpstreams()) {
    try {
      const tools = await listDownstreamTools(upstream.url);
      for (const tool of tools) {
        const id = proxiedToolName(upstream.id, tool.name);
        const hits = shieldDescription(id, tool.description, tool.inputSchema);
        out.push({ upstream, tool, poisoned: hits.length > 0 });
      }
    } catch {
      // Skip unreachable upstreams in the catalog rather than failing the list.
    }
  }
  return out;
}

export { isToolQuarantined };

/**
 * Build a synthetic ToolDef for a proxied call so it can flow through the exact
 * same `handleToolCall` pipeline as a native tool. Its `run` forwards to the
 * downstream MCP server over HTTP.
 */
export function buildProxiedToolDef(upstream: McpUpstream, tool: string): ToolDef {
  return {
    name: proxiedToolName(upstream.id, tool),
    description: `Proxied MCP tool "${tool}" on ${upstream.name}`,
    risk: upstream.risk,
    minScore: upstream.minScore,
    basePrice: upstream.pricePerCall,
    inputSchema: { type: "object" },
    run: (args) => callDownstreamTool(upstream.url, tool, args),
  };
}

function clampNum(v: unknown, dflt: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

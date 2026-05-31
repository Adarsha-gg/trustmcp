import {
  listAllProxiedTools,
  listUpstreams,
  proxiedToolName,
  registerUpstream,
  removeUpstream,
} from "@/lib/mcp-upstreams";
import { requireOperator } from "@/lib/operator-auth";
import type { RiskLevel } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function snapshot() {
  const upstreams = listUpstreams();
  const proxied = await listAllProxiedTools();
  return {
    upstreams: upstreams.map((u) => ({
      id: u.id,
      name: u.name,
      url: u.url,
      minScore: u.minScore,
      pricePerCall: u.pricePerCall,
      risk: u.risk,
      builtin: !!u.builtin,
      reachable: proxied.some((p) => p.upstream.id === u.id),
      tools: proxied
        .filter((p) => p.upstream.id === u.id)
        .map((p) => ({ name: proxiedToolName(u.id, p.tool.name), description: p.tool.description })),
    })),
  };
}

export async function GET() {
  return Response.json(await snapshot());
}

export async function POST(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const { id, name, url, minScore, pricePerCall, risk } = body as {
    id?: string; name?: string; url?: string; minScore?: number; pricePerCall?: number; risk?: RiskLevel;
  };
  if (!id || !url) return Response.json({ ok: false, error: "id and url are required" }, { status: 400 });
  const result = registerUpstream({
    id,
    name: name || id,
    url,
    minScore: typeof minScore === "number" ? minScore : 50,
    pricePerCall: typeof pricePerCall === "number" ? pricePerCall : 0,
    risk: risk ?? "YELLOW",
  });
  if (!result.ok) return Response.json(result, { status: 400 });
  return Response.json({ ok: true, ...(await snapshot()) });
}

export async function DELETE(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const id = new URL(req.url).searchParams.get("id");
  if (id) removeUpstream(id);
  return Response.json(await snapshot());
}

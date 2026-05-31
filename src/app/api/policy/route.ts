import { getPolicy, resetPolicy, updatePolicy, type PolicyPatch } from "@/lib/policy";
import { requireOperator } from "@/lib/operator-auth";
import { TOOLS } from "@/lib/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function withMeta() {
  return {
    policy: getPolicy(),
    tools: TOOLS.map((t) => ({ name: t.name, risk: t.risk, description: t.description })),
  };
}

export async function GET() {
  return Response.json(withMeta());
}

export async function POST(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  if ((body as { action?: string }).action === "reset") {
    resetPolicy();
    return Response.json({ ok: true, ...withMeta() });
  }
  updatePolicy(body as PolicyPatch);
  return Response.json({ ok: true, ...withMeta() });
}

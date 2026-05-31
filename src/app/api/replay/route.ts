import type { PolicyPatch } from "@/lib/policy";
import { requireOperator } from "@/lib/operator-auth";
import { replayPolicyPatch } from "@/lib/replay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const patch = ((body as { patch?: PolicyPatch }).patch ?? body) as PolicyPatch;
  const limit =
    typeof (body as { limit?: unknown }).limit === "number"
      ? (body as { limit: number }).limit
      : 100;

  return Response.json({ ok: true, replay: replayPolicyPatch(patch, limit) });
}

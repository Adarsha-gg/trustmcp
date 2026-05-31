import { buildOnboardingPlan } from "@/lib/onboarding";
import { requireOperator } from "@/lib/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const agentId = url.searchParams.get("agentId");
  if (!agentId) return Response.json({ error: "agentId is required" }, { status: 400 });

  const targetScore = Number(url.searchParams.get("targetScore") ?? 80);
  return Response.json(await buildOnboardingPlan(agentId, Number.isFinite(targetScore) ? targetScore : 80));
}

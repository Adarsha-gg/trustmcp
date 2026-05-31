import { spendAnalytics } from "@/lib/analytics";
import { requireOperator } from "@/lib/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit") ?? 200);
  return Response.json(spendAnalytics(Number.isFinite(limit) ? limit : 200));
}

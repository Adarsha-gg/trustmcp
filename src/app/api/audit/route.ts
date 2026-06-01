import { buildAndAnchorAuditExport, buildAuditExport } from "@/lib/audit";
import { requireOperator } from "@/lib/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit") ?? 100);
  const bounded = Number.isFinite(limit) ? limit : 100;
  const shouldAnchor = url.searchParams.get("anchor") === "1" || url.searchParams.get("anchor") === "true";
  const audit = shouldAnchor
    ? await buildAndAnchorAuditExport(bounded)
    : buildAuditExport(bounded);
  return Response.json(audit);
}

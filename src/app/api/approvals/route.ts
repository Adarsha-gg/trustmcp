import { approvalsSnapshot, resetApprovals, resolveApproval } from "@/lib/approvals";
import { requireOperator } from "@/lib/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(approvalsSnapshot());
}

export async function POST(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const { id, action } = body as { id?: string; action?: string };

  if (action === "reset") {
    resetApprovals();
    return Response.json({ ok: true, ...approvalsSnapshot() });
  }

  if (!id || (action !== "approve" && action !== "deny")) {
    return Response.json({ error: "id and action (approve|deny) required" }, { status: 400 });
  }

  const req2 = resolveApproval(id, action === "approve");
  if (!req2) return Response.json({ error: "Approval not found" }, { status: 404 });
  return Response.json({ ok: true, request: req2, ...approvalsSnapshot() });
}

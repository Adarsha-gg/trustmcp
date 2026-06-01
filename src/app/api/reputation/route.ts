import { commitAndSubmitWriteback, reputationSnapshot, resetReputation } from "@/lib/reputation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(reputationSnapshot());
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const action = (body as { action?: string }).action;

  if (action === "reset") {
    resetReputation();
    return Response.json({ ok: true, ...reputationSnapshot() });
  }

  // Default action: commit the pending behavioral signals back to the graph.
  const result = await commitAndSubmitWriteback();
  return Response.json({
    ok: true,
    justCommitted: result.committed,
    submissions: result.submissions,
    ...reputationSnapshot(),
  });
}

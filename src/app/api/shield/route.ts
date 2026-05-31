import { requireOperator } from "@/lib/operator-auth";
import { resetShield, shieldSnapshot } from "@/lib/poisoning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(shieldSnapshot());
}

export async function POST(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  if ((body as { action?: string }).action === "reset") {
    resetShield();
  }
  return Response.json({ ok: true, ...shieldSnapshot() });
}

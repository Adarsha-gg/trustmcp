import { resetApprovals } from "@/lib/approvals";
import { resetGuardrails } from "@/lib/guardrails";
import { requireOperator } from "@/lib/operator-auth";
import { resetPolicy } from "@/lib/policy";
import { resetReputation } from "@/lib/reputation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One-shot demo reset — clears guardrail state, reputation ledger, approval
 * queue, and policy overrides back to defaults. Handy before a live demo so the
 * gateway starts from a known-clean slate. (Does not clear the decision feed,
 * which is harmless scroll-back.)
 */
export async function POST(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  resetGuardrails();
  resetReputation();
  resetApprovals();
  resetPolicy();
  return Response.json({ ok: true, reset: ["guardrails", "reputation", "approvals", "policy"] });
}

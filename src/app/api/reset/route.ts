import { resetApprovals } from "@/lib/approvals";
import { clearDecisions } from "@/lib/events";
import { resetGuardrails } from "@/lib/guardrails";
import { requireOperator } from "@/lib/operator-auth";
import { resetPolicy } from "@/lib/policy";
import { resetReputation } from "@/lib/reputation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One-shot demo reset — clears guardrail state, reputation ledger, approval
 * queue, and policy overrides back to defaults. Handy before a live demo so the
 * gateway starts from a known-clean slate.
 *
 * By default the decision feed is kept (harmless scroll-back). Pass `?feed=true`
 * to also wipe the durable decision log for a fully clean slate.
 */
export async function POST(req: Request) {
  const denied = requireOperator(req);
  if (denied) return denied;

  resetGuardrails();
  resetReputation();
  resetApprovals();
  resetPolicy();

  const reset = ["guardrails", "reputation", "approvals", "policy"];
  if (new URL(req.url).searchParams.get("feed") === "true") {
    clearDecisions();
    reset.push("decisions");
  }
  return Response.json({ ok: true, reset });
}

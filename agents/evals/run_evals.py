"""Run the gateway-decision eval suite and report (console + Logfire).

    uv run trustmcp-evals

Requires the gateway running with deterministic scoring:
    VALIRON_MODE=mock npm run dev

Each case resets gateway state first (so quarantine/quota/spend never leak between
cases), then fires one tool call and scores the decision. With a LOGFIRE_TOKEN set,
the full eval run — every case as a span — shows up in the Logfire dashboard.
"""

from __future__ import annotations

import asyncio
import sys

from trustmcp_agents import observability
from trustmcp_agents.config import get_settings
from trustmcp_agents.gateway import GatewayClient
from evals.dataset import GatewayCall, build_dataset
from evals.evaluators import ActualDecision

# Module-level client shared by the task fn (set up in main before evaluate()).
_client: GatewayClient | None = None


async def evaluate_gateway(call: GatewayCall) -> ActualDecision:
    """The task under evaluation: reset, run one tool call, return the decision."""
    assert _client is not None, "gateway client not initialized"
    await _client.reset()  # per-case isolation (no token needed in local dev)
    res = await _client.call_tool(call.agent_id, call.tool, call.args, auto_pay=call.auto_pay)
    return ActualDecision(
        allowed=res.allowed,
        blocked_by=res.blocked_by,
        code=res.code,
        tier=res.tier,
        score=res.score,
        message=res.message,
    )


async def _amain() -> int:
    global _client
    observability.configure(service_name="trustmcp-evals")
    settings = get_settings()
    print(f"Gateway: {settings.mcp_endpoint}")

    async with GatewayClient(settings.gateway_url, operator_token=settings.operator_token) as client:
        _client = client
        try:
            await client.list_tools()
        except Exception as exc:
            print(f"ERROR: cannot reach gateway at {settings.mcp_endpoint}: {exc}")
            print("Start it with:  VALIRON_MODE=mock npm run dev")
            return 2

        dataset = build_dataset()
        # Sequential: cases reset shared in-memory gateway state, so don't overlap.
        report = await dataset.evaluate(evaluate_gateway, max_concurrency=1)

    report.print(include_input=True, include_output=True, include_durations=False)

    # Non-zero exit if any assertion failed, so this is CI-friendly.
    failures = sum(
        1
        for case in report.cases
        for assertion in case.assertions.values()
        if not assertion.value
    )
    print(f"\n{'✅ all assertions passed' if failures == 0 else f'❌ {failures} assertion(s) failed'}")
    return 0 if failures == 0 else 1


def main() -> None:
    sys.exit(asyncio.run(_amain()))


if __name__ == "__main__":
    main()

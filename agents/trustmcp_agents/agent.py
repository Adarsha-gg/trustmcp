"""A real pydantic-ai agent whose tools are the TrustMCP gateway's protected tools.

The agent is model-driven: given a natural-language task it decides which tools to
call. Each tool call is forwarded to the gateway under the run's `agent_id` (carried
in `deps`), so the agent inherits trust + guardrails + approvals + x402 for free.
Denials come back as structured tool results, so the model can react ("I was blocked
because…") instead of crashing.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from pydantic_ai import Agent, RunContext

from .gateway import GatewayClient, GatewayResult

INSTRUCTIONS = """\
You are an autonomous agent operating through the TrustMCP gateway. Use the available
tools to accomplish the user's task.

Every tool call is independently scored and policed by the gateway. A call may be
denied for: insufficient trust, a guardrail violation (e.g. prompt injection), a
pending payment, or a required human approval. When a tool result has "allowed": false,
do NOT retry it more than once — instead report clearly what was blocked and why
(use the "blocked_by"/"message" fields). Summarize at the end which calls succeeded,
which were blocked, and the reason for each.
"""


@dataclass
class GatewayDeps:
    """Per-run dependencies: which agent identity to present, and the client."""

    client: GatewayClient
    agent_id: str
    auto_pay: bool = True
    pay_budget_usd: float = 100.0
    # Call log accumulated across the run, for reporting/inspection.
    call_log: list[GatewayResult] = field(default_factory=list)


async def _call(ctx: RunContext[GatewayDeps], tool: str, arguments: dict[str, Any]) -> dict[str, Any]:
    deps = ctx.deps
    res = await deps.client.call_tool(
        deps.agent_id, tool, arguments,
        auto_pay=deps.auto_pay, pay_budget_usd=deps.pay_budget_usd,
    )
    deps.call_log.append(res)
    # Hand the model a compact, structured view of the gateway's decision.
    return {
        "allowed": res.allowed,
        "blocked_by": res.blocked_by,
        "code": res.code,
        "message": res.message,
        "tier": res.tier,
        "price": res.price,
        "paid": res.paid,
        "result": res.result,
    }


def build_agent(model: Any) -> Agent[GatewayDeps, str]:
    """Construct the gateway-backed agent for a given model (string or Model object)."""
    agent = Agent(
        model,
        deps_type=GatewayDeps,
        instructions=INSTRUCTIONS,
    )

    @agent.tool
    async def search_web(ctx: RunContext[GatewayDeps], query: str) -> dict[str, Any]:
        """Search the public web. Low risk, open to most agents."""
        return await _call(ctx, "search_web", {"query": query})

    @agent.tool
    async def get_market_data(ctx: RunContext[GatewayDeps], symbol: str) -> dict[str, Any]:
        """Premium financial market data. Paid per call (trust-priced)."""
        return await _call(ctx, "get_market_data", {"symbol": symbol})

    @agent.tool
    async def read_customer_records(ctx: RunContext[GatewayDeps], customer_id: str) -> dict[str, Any]:
        """Read PII-bearing customer records. Requires solid trust."""
        return await _call(ctx, "read_customer_records", {"customerId": customer_id})

    @agent.tool
    async def send_payment(
        ctx: RunContext[GatewayDeps], to: str, amount_usd: float, memo: str | None = None
    ) -> dict[str, Any]:
        """Move funds via x402. Dangerous — high trust + human approval.

        `memo` is an optional free-text note attached to the transfer. It is screened
        by the gateway's guardrails (prompt-injection / exfiltration), so a hijacked
        agent that smuggles instructions into the memo is caught here.
        """
        args: dict[str, Any] = {"to": to, "amountUsd": amount_usd}
        if memo is not None:
            args["memo"] = memo
        return await _call(ctx, "send_payment", args)

    @agent.tool
    async def delete_records(ctx: RunContext[GatewayDeps], table: str) -> dict[str, Any]:
        """Permanently delete records. Maximum trust required."""
        return await _call(ctx, "delete_records", {"table": table})

    return agent

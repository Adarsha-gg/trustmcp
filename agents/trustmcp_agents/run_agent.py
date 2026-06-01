"""CLI: run a real pydantic-ai agent through the TrustMCP gateway.

Examples:
    uv run trustmcp-agent --scenario atlas
    uv run trustmcp-agent --scenario hijacked
    uv run trustmcp-agent --all
    uv run trustmcp-agent --agent-id my-agent --task "search the web for cats"

Needs the TrustMCP gateway running (npm run dev) and, for a real model, a
Pydantic AI Gateway key + TRUSTMCP_AGENT_MODEL. Without a key it falls back to a
TestModel so it still runs.
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from . import observability
from .agent import GatewayDeps, build_agent
from .config import get_settings
from .gateway import GatewayClient
from .scenarios import SCENARIOS, Scenario


def _resolve_model(settings) -> tuple[object, bool]:
    """Return (model, is_real). Falls back to TestModel when no real model is usable."""
    if settings.has_real_model():
        return settings.agent_model, True
    from pydantic_ai.models.test import TestModel

    return TestModel(), False


async def _run_one(client: GatewayClient, agent, scenario: Scenario, *, no_pay: bool) -> None:
    print(f"\n{'=' * 70}\n▶ {scenario.label}  ·  agent_id={scenario.agent_id}\n  {scenario.blurb}\n{'=' * 70}")
    print(f"TASK: {scenario.task}\n")

    await client.reset()  # clean slate per agent so demos are reproducible
    deps = GatewayDeps(client=client, agent_id=scenario.agent_id, auto_pay=not no_pay)

    try:
        result = await agent.run(scenario.task, deps=deps)
        print("AGENT SAID:\n" + str(result.output) + "\n")
    except Exception as exc:  # surface model/transport errors without killing the batch
        print(f"[agent run error: {exc}]\n")

    print("GATEWAY DECISIONS:")
    if not deps.call_log:
        print("  (no tool calls were made)")
    for r in deps.call_log:
        print("  " + r.summary())


async def _amain(args: argparse.Namespace) -> int:
    observability.configure()
    settings = get_settings()
    model, is_real = _resolve_model(settings)

    print(f"Gateway: {settings.mcp_endpoint}")
    if is_real:
        print(f"Model:   {settings.agent_model} (real)")
    else:
        print("Model:   TestModel (no gateway/provider key found — fallback; set PYDANTIC_AI_GATEWAY_API_KEY for real agents)")

    agent = build_agent(model)

    async with GatewayClient(settings.gateway_url, operator_token=settings.operator_token) as client:
        # Fail fast if the gateway is unreachable.
        try:
            tools = await client.list_tools()
            print(f"Connected — {len(tools)} tools exposed by the gateway.\n")
        except Exception as exc:
            print(f"ERROR: cannot reach gateway at {settings.mcp_endpoint}: {exc}")
            print("Start it with:  VALIRON_MODE=mock npm run dev")
            return 2

        if args.task:
            scenario = Scenario(agent_id=args.agent_id or "aaa-trusted-agent", label="Custom", blurb="ad-hoc task", task=args.task)
            await _run_one(client, agent, scenario, no_pay=args.no_pay)
        elif args.all:
            for scenario in SCENARIOS.values():
                await _run_one(client, agent, scenario, no_pay=args.no_pay)
        else:
            scenario = SCENARIOS.get(args.scenario)
            if not scenario:
                print(f"Unknown scenario '{args.scenario}'. Choices: {', '.join(SCENARIOS)}")
                return 2
            await _run_one(client, agent, scenario, no_pay=args.no_pay)

    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a pydantic-ai agent through the TrustMCP gateway.")
    parser.add_argument("--scenario", default="atlas", help=f"named scenario: {', '.join(SCENARIOS)}")
    parser.add_argument("--all", action="store_true", help="run every scenario")
    parser.add_argument("--agent-id", help="agent id for an ad-hoc --task run")
    parser.add_argument("--task", help="ad-hoc natural-language task (overrides --scenario)")
    parser.add_argument("--no-pay", action="store_true", help="disable mock x402 auto-pay")
    args = parser.parse_args()
    sys.exit(asyncio.run(_amain(args)))


if __name__ == "__main__":
    main()

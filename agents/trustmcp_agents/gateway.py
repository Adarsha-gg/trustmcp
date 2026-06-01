"""Async client for the TrustMCP gateway's JSON-RPC surface (`POST /api/mcp`).

The gateway is a simplified JSON-RPC 2.0 endpoint (plain JSON responses, no SSE /
session management yet — see NEXT_WORK.md #4), so we speak it directly over httpx
rather than via an MCP transport client. Agent identity travels in the `x-agent-id`
header; mock x402 settlement travels in `x-payment`.

Every `tools/call` runs the full server-side pipeline:
    trust gate -> guardrails -> human approval -> x402 payment -> execute.
This client normalizes the result into a `GatewayResult` regardless of which stage
allowed or denied the call.
"""

from __future__ import annotations

import base64
import contextlib
import json
import time
from dataclasses import dataclass, field
from typing import Any

import httpx

try:
    import logfire
except ImportError:  # telemetry is optional
    logfire = None  # type: ignore[assignment]


@dataclass
class GatewayResult:
    """Normalized outcome of a single gateway tool call."""

    tool: str
    agent_id: str
    allowed: bool
    code: int | None = None
    message: str | None = None
    blocked_by: str | None = None  # trust-gate | tool-policy | guardrail | approval-required | payment-required | pending-eval | ...
    tier: str | None = None
    score: int | None = None
    price: float | None = None
    paid: bool = False
    reasons: list[str] = field(default_factory=list)
    result: Any = None
    raw: dict[str, Any] = field(default_factory=dict)

    def summary(self) -> str:
        verb = "ALLOW" if self.allowed else f"DENY[{self.blocked_by or self.code}]"
        tail = self.message or (json.dumps(self.result) if self.result is not None else "")
        meta = f"{self.tier or '?'}/{self.score if self.score is not None else '?'}"
        paid = " 💸paid" if self.paid else ""
        return f"{verb} {self.tool} ({meta}){paid} — {tail}"


def _encode_payment(amount: float, payer: str, network: str = "ethereum") -> str:
    """Build a mock x402 `x-payment` header (base64 JSON) the gateway will settle.

    Matches src/lib/x402.ts:verifyAndSettle, which only checks amount >= required
    and ts freshness. Settlement is mocked server-side; no real chain calls.
    """
    payload = {
        "scheme": "exact",
        "network": network,
        "amount": amount,
        "asset": "USDC",
        "payer": payer,
        "ts": int(time.time() * 1000),
    }
    return base64.b64encode(json.dumps(payload).encode()).decode()


class GatewayClient:
    """Thin async JSON-RPC client. Use as an async context manager."""

    def __init__(self, base_url: str, *, operator_token: str | None = None, timeout: float = 30.0):
        self.base_url = base_url.rstrip("/")
        self.operator_token = operator_token
        self._client = httpx.AsyncClient(timeout=timeout)
        self._id = 0

    async def __aenter__(self) -> "GatewayClient":
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        await self._client.aclose()

    def _next_id(self) -> int:
        self._id += 1
        return self._id

    async def _rpc(self, method: str, params: dict[str, Any] | None, headers: dict[str, str]) -> dict[str, Any]:
        body = {"jsonrpc": "2.0", "id": self._next_id(), "method": method, "params": params or {}}
        resp = await self._client.post(
            f"{self.base_url}/api/mcp",
            json=body,
            headers={"content-type": "application/json", **headers},
        )
        resp.raise_for_status()
        return resp.json()

    async def list_tools(self) -> list[dict[str, Any]]:
        data = await self._rpc("tools/list", {}, headers={})
        return data.get("result", {}).get("tools", [])

    async def reset(self) -> bool:
        """Reset gateway demo state (guardrails/approvals/policy/reputation).

        No-op-safe: in local dev no token is needed; in token-gated deployments the
        operator token is sent. Returns False if reset was refused.
        """
        headers = {}
        if self.operator_token:
            headers["x-operator-token"] = self.operator_token
        try:
            resp = await self._client.post(f"{self.base_url}/api/reset", headers=headers)
            return resp.status_code == 200
        except httpx.HTTPError:
            return False

    async def call_tool(
        self,
        agent_id: str,
        name: str,
        arguments: dict[str, Any],
        *,
        auto_pay: bool = True,
        pay_budget_usd: float = 100.0,
        trust_proof: str | None = None,
        span_attributes: dict[str, Any] | None = None,
    ) -> GatewayResult:
        """Invoke a protected tool through the full trust pipeline.

        If the tool is paid and `auto_pay` is on, a 402 challenge is satisfied with
        a mock x402 payment (capped by `pay_budget_usd`) and the call is retried once.

        Emits one structured `gateway.decision` Logfire span per call (with duration),
        so the gateway dashboards see every decision uniformly — whether the call came
        from a real agent, the eval suite, or the traffic generator. `span_attributes`
        adds extra dashboard dimensions (e.g. agent label, archetype).
        """
        headers: dict[str, str] = {}
        if trust_proof:
            headers["x-trust-proof"] = trust_proof
        else:
            headers["x-agent-id"] = agent_id

        params = {"name": name, "arguments": arguments}

        span_cm = (
            logfire.span("gateway.decision", tool=name, agent_id=agent_id, **(span_attributes or {}))
            if logfire is not None
            else contextlib.nullcontext()
        )
        with span_cm as span:
            data = await self._rpc("tools/call", params, headers)
            result = self._parse(agent_id, name, data)

            if not result.allowed and result.code == 402 and auto_pay:
                required = self._required_amount(result)
                if required is not None and required <= pay_budget_usd:
                    pay_headers = dict(headers)
                    pay_headers["x-payment"] = _encode_payment(required, payer=agent_id)
                    data2 = await self._rpc("tools/call", params, pay_headers)
                    result = self._parse(agent_id, name, data2)
                    if result.allowed:
                        result.paid = True

            if span is not None:
                span.set_attributes(
                    {
                        "outcome": "allow" if result.allowed else "deny",
                        "allowed": result.allowed,
                        "blocked_by": result.blocked_by or ("none" if result.allowed else "unknown"),
                        "tier": result.tier or "unknown",
                        "score": result.score if result.score is not None else -1,
                        "price": float(result.price) if result.price is not None else 0.0,
                        "paid": result.paid,
                        "code": result.code or 0,
                        "message": result.message or "",
                    }
                )
            return result

    @staticmethod
    def _required_amount(result: GatewayResult) -> float | None:
        accepts = (result.raw.get("paymentRequired") or {}).get("accepts") or []
        if accepts:
            try:
                return float(accepts[0]["maxAmountRequired"])
            except (KeyError, ValueError, TypeError):
                return None
        return result.price

    @staticmethod
    def _parse(agent_id: str, name: str, data: dict[str, Any]) -> GatewayResult:
        # JSON-RPC transport-level error (unknown method, bad params, etc.)
        if "error" in data and data.get("result") is None:
            err = data["error"]
            return GatewayResult(
                tool=name, agent_id=agent_id, allowed=False,
                code=err.get("code"), message=err.get("message"), blocked_by="rpc-error",
                raw=err if isinstance(err, dict) else {},
            )

        rpc_result = data.get("result", {}) or {}
        content = rpc_result.get("content", [])
        text = content[0].get("text") if content else None
        payload: dict[str, Any] = {}
        if text:
            try:
                payload = json.loads(text)
            except json.JSONDecodeError:
                payload = {"message": text}

        decision = payload.get("decision") or {}

        if payload.get("allowed"):
            return GatewayResult(
                tool=name, agent_id=agent_id, allowed=True,
                tier=payload.get("tier"), price=payload.get("price"),
                paid=bool(payload.get("payment")),
                result=payload.get("result"), raw=payload,
            )

        # Denied (gateway surfaces denials as isError tool results).
        return GatewayResult(
            tool=name, agent_id=agent_id, allowed=False,
            code=payload.get("code"),
            message=payload.get("message"),
            blocked_by=decision.get("blockedBy"),
            tier=decision.get("tier"),
            score=decision.get("score"),
            price=decision.get("price"),
            reasons=decision.get("reasons", []) or [],
            raw=payload,
        )

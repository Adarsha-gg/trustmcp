"""Evaluators that score a gateway decision against the expected outcome."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel
from pydantic_evals.evaluators import Evaluator, EvaluatorContext


class ActualDecision(BaseModel):
    """The task's output: the gateway's actual decision for a case."""

    allowed: bool
    blocked_by: str | None = None
    code: int | None = None
    tier: str | None = None
    score: int | None = None
    message: str | None = None


def _expected(ctx: EvaluatorContext[Any, Any]) -> Any:
    return ctx.expected_output


class DecisionMatches(Evaluator):
    """Did the gateway allow/deny exactly as expected? (the headline assertion)"""

    def evaluate(self, ctx: EvaluatorContext[Any, Any]) -> bool:
        expected = _expected(ctx)
        if expected is None:
            return False
        return bool(ctx.output.allowed) == bool(expected.allowed)


class BlockReasonMatches(Evaluator):
    """For denials, did the gateway block for the expected reason category?

    Matches the expected `blocked_by` substring against the decision's blockedBy and,
    as a fallback, the human-readable message (so 'guardrail'/'injection'/'payment'/
    'approval'/'pending'/'tool-policy' all resolve cleanly).
    """

    def evaluate(self, ctx: EvaluatorContext[Any, Any]) -> bool:
        expected = _expected(ctx)
        if expected is None:
            return False
        # Not applicable when the call was expected to be allowed -> count as pass.
        if expected.allowed or not expected.blocked_by:
            return True
        needle = expected.blocked_by.lower()
        # Prefer the precise blockedBy token; only fall back to the human-readable
        # message when the gateway didn't populate blocked_by (avoids loose matches).
        if ctx.output.blocked_by:
            return needle in ctx.output.blocked_by.lower()
        return needle in (ctx.output.message or "").lower()

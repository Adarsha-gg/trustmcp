"""Logfire setup. Idempotent and safe to call from any entrypoint.

With a LOGFIRE_TOKEN present, traces (agent runs, model calls, gateway HTTP, eval
cases) ship to the Logfire dashboard. Without one, `send_to_logfire='if-token-present'`
makes the whole thing a no-op so demos and CI run unchanged.
"""

from __future__ import annotations

_CONFIGURED = False


def configure(service_name: str = "trustmcp-agents") -> None:
    global _CONFIGURED
    if _CONFIGURED:
        return
    _CONFIGURED = True

    try:
        import logfire
    except ImportError:  # logfire optional at runtime
        return

    logfire.configure(
        service_name=service_name,
        send_to_logfire="if-token-present",
        console=False,
    )
    # Trace pydantic-ai agent/model/tool activity and the gateway HTTP calls.
    logfire.instrument_pydantic_ai()
    try:
        logfire.instrument_httpx(capture_all=True)
    except Exception:  # httpx instrumentation is best-effort
        pass

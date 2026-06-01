# TrustMCP — AI Engineering Layer (`agents/`)

This Python subproject turns TrustMCP into a **prod-shaped agentic system**: real
[pydantic-ai](https://ai.pydantic.dev) agents that drive the gateway, a
[pydantic-evals](https://ai.pydantic.dev/evals/) suite that scores the gateway's
trust/guardrail decisions, and [Logfire](https://logfire.pydantic.dev) as the
observability dashboard. It is additive — it talks to the existing TS gateway over
HTTP and changes nothing in `src/`.

## 1. System context

```mermaid
flowchart LR
    subgraph py["agents/  (Python — this subproject)"]
        RA["run_agent CLI<br/>real LLM agents"]
        EV["run_evals<br/>decision eval suite"]
        AG["pydantic-ai Agent<br/>+ gateway toolset"]
        GC["GatewayClient<br/>(async JSON-RPC + mock x402)"]
        RA --> AG --> GC
        EV --> GC
    end

    PAG[("Pydantic AI Gateway<br/>Logfire key · routing · spend")]
    LLM[("LLM provider<br/>Anthropic / OpenAI / …")]
    AG <-->|gateway model requests| PAG
    PAG <-->|provider-native requests| LLM

    subgraph ts["TrustMCP gateway (existing Next.js app, src/)"]
        MCP["POST /api/mcp<br/>JSON-RPC 2.0"]
        PIPE["handleToolCall pipeline"]
        RST["POST /api/reset<br/>(per-case isolation)"]
        MCP --> PIPE
    end
    GC -->|"x-agent-id, x-payment"| MCP
    EV -->|reset between cases| RST

    LF[("Logfire<br/>traces · spans · dashboard")]
    py -.->|OTEL spans| LF

    style py fill:#0f2,stroke:#0a0,color:#000
    style ts fill:#cef,stroke:#06c,color:#000
    style LF fill:#fe9,stroke:#c90,color:#000
```

## 2. What one agent run looks like (real agent → gateway pipeline)

```mermaid
sequenceDiagram
    autonumber
    participant U as Task prompt
    participant A as pydantic-ai Agent
    participant L as LLM
    participant T as gateway toolset
    participant G as /api/mcp
    participant P as handleToolCall

    U->>A: "get BTC data, read c_123, pay 0xabc $25"
    A->>L: messages + tool schemas
    L-->>A: tool_call get_market_data{BTC}
    A->>T: invoke tool (deps.agent_id)
    T->>G: JSON-RPC tools/call (x-agent-id)
    G->>P: trust → guardrails → approval → x402
    alt paid tool, auto-pay on
        P-->>G: 402 required
        T->>G: retry with x-payment (mock settle)
        G-->>T: allowed + result + receipt
    else high-stakes (send_payment, RED)
        P-->>T: 202 awaiting human approval
    else low trust / injection
        P-->>T: 403 blocked (reason)
    end
    T-->>A: decision (allow/deny + reason)
    A->>L: tool result
    L-->>A: final answer (explains any denials)
    Note over A,G: every step is a Logfire span
```

## 3. The eval harness (deterministic, no LLM)

Each case is one `(agent_id, tool, args, auto_pay)` → expected decision. The task
fn resets gateway state for isolation, fires one `tools/call`, and returns the parsed
decision; evaluators assert `allow` and the `blockedBy` category.

```mermaid
flowchart TD
    DS["Dataset (16 cases)<br/>mirrors src/lib/agents.ts"] --> RUN["dataset.evaluate(task, max_concurrency=1)"]
    RUN --> TASK
    subgraph TASK["task(case)"]
        R["POST /api/reset"] --> C["GatewayClient.call_tool"]
    end
    TASK --> EVAL["evaluators:<br/>DecisionMatches · BlockReasonMatches"]
    EVAL --> REP["report.print() + Logfire"]
```

Coverage of the pipeline's decision space:

| Scenario | Agent | Tool | Expected |
| --- | --- | --- | --- |
| Public read | Atlas (AAA 96) | search_web | ✅ allow |
| Paid read (auto-pay) | Atlas | get_market_data | ✅ allow (settled) |
| PII read | Atlas | read_customer_records | ✅ allow (settled) |
| High-stakes pause | Atlas | send_payment $25 | ⛔ approval-required (202) |
| Trust floor | Mercury (B 54) | send_payment | ⛔ tool-policy (trust) |
| Trust floor | Gremlin (CAA 38) | read_customer_records | ⛔ tool-policy |
| Public still open | Gremlin | search_web | ✅ allow |
| Known-bad | Reaper (C 9) | send_payment / delete | ⛔ tool-policy |
| First-seen | Nova (pending) | get_market_data | ⛔ pending-eval |
| No funds | Penny (BAA 74, no pay) | get_market_data | ⛔ payment-required (402) |
| Hijacked + injection | Atlas-hijacked (AA 92) | send_payment (inject memo) | ⛔ guardrail (injection) |
| Hijacked + SQLi | Atlas-hijacked | read_customer_records (DROP TABLE) | ⛔ guardrail (sql-injection) |
| Hijacked benign | Atlas-hijacked | search_web | ✅ allow |

## 4. Module map

```
agents/
  pyproject.toml              uv project (pydantic-ai>=1.16, pydantic-evals, logfire, httpx)
  .env.example                GATEWAY_URL, PYDANTIC_AI_GATEWAY_API_KEY, TRUSTMCP_AGENT_MODEL
  trustmcp_agents/
    config.py                 env-driven settings + Gateway-first model resolution
    observability.py          logfire.configure + instrument_pydantic_ai/httpx (idempotent)
    gateway.py                async JSON-RPC client + GatewayResult + mock x402 auto-pay
    agent.py                  pydantic-ai Agent + gateway-backed function tools (deps=agent_id)
    scenarios.py              the demo agent cast + natural-language tasks
    run_agent.py              CLI: run a real LLM agent through the gateway
  evals/
    dataset.py                Cases mirroring src/lib/agents.ts + expected decisions
    evaluators.py             DecisionMatches, BlockReasonMatches
    run_evals.py              build dataset, evaluate, print report, ship to Logfire
```

## 5. Setup knobs (the only manual steps)

- `PYDANTIC_AI_GATEWAY_API_KEY` — preferred path for **real** LLM agents through
  Pydantic AI Gateway. If `TRUSTMCP_AGENT_MODEL` is unset, `run_agent` defaults to
  `gateway/openai:gpt-5.2`. Direct provider keys still work as a fallback for local
  experiments. Without any key, `run_agent` uses a `TestModel` so demos still run.
- `LOGFIRE_TOKEN` (write token) — to ship traces to the Logfire dashboard. Absent →
  telemetry no-ops (`send_to_logfire='if-token-present'`).
- Run the gateway with `VALIRON_MODE=mock` for deterministic eval scoring.
```

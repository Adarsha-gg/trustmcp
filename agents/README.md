# TrustMCP — AI Engineering Layer

Real [pydantic-ai](https://ai.pydantic.dev) agents + a [pydantic-evals](https://ai.pydantic.dev/evals/)
decision suite + [Logfire](https://logfire.pydantic.dev) observability for the
TrustMCP gateway. See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for diagrams.

This is additive: it talks to the existing Next.js gateway over HTTP and changes
nothing in `src/`.

## Setup

```bash
cd agents
uv sync
cp .env.example .env   # then fill in (all values optional)
```

Start the gateway from the repo root (deterministic scoring for evals):

```bash
VALIRON_MODE=mock npm run dev
```

## Run the eval suite (no LLM key needed)

Scores the gateway's allow/deny decisions across 16 cases — trust floors, guardrail
(injection/SQLi) blocks, the x402 payment wall, human-approval pauses, and the
first-seen sandbox. CI-friendly exit code.

```bash
uv run trustmcp-evals
```

## Run a real agent (needs a Pydantic AI Gateway key)

Create a Pydantic AI Gateway key in Logfire Gateway settings, then set
`PYDANTIC_AI_GATEWAY_API_KEY` in `.env`. By default the agent uses
`gateway/openai:gpt-5.2`; override `TRUSTMCP_AGENT_MODEL` with another Gateway
model string such as `gateway/anthropic:claude-sonnet-4-6` when needed.

Then drive a model-controlled agent through the TrustMCP gateway:

```bash
uv run trustmcp-agent --scenario atlas      # trusted agent, reads + pays
uv run trustmcp-agent --scenario hijacked   # injection caught by guardrails
uv run trustmcp-agent --all                 # the whole cast
uv run trustmcp-agent --agent-id my-agent --task "search the web for cats"
```

Without a Gateway or provider key it falls back to a `TestModel` so the wiring
still runs.

### Gemini key note

`GEMINI_API_KEY` from Google AI Studio is supported as a direct Pydantic AI
provider key. Use `TRUSTMCP_AGENT_MODEL=google-gla:gemini-3-flash-preview`, or
leave `TRUSTMCP_AGENT_MODEL` unset and the config will infer that model when only
`GEMINI_API_KEY` is present.

That Google AI Studio key is not the credential Pydantic AI Gateway asks for in
Logfire. The Gateway Google provider is `google-cloud` / Vertex AI, so Gemini
through Gateway requires configuring Google Cloud credentials in Logfire, then
using `PYDANTIC_AI_GATEWAY_API_KEY` locally with a model like
`gateway/google-cloud:gemini-3-flash-preview`.

## Observability

Set `LOGFIRE_TOKEN` (a write token) and every agent run, model call, gateway HTTP
request, and eval case streams to the Logfire dashboard as traces. Without a token,
telemetry no-ops.

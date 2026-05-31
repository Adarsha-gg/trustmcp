# TrustMCP Architecture Index

This is the durable repo map for agents. Read this before opening a large slice of
the codebase.

## Product Shape

TrustMCP is a trust-gated runtime gateway for AI agents. It fronts MCP tools and
bring-your-own HTTPS APIs, scores the calling agent with Valiron or deterministic
local profiles, enforces policy and guardrails before execution, prices access with
x402, and records runtime decisions for the operator console.

The core invariant: no protected tool or upstream API should run until identity,
trust, incident mode, policy, guardrails, approvals, and payment have been checked.

## Runtime Flows

### MCP Tool Gateway

Main endpoint: `POST /api/mcp`

Core path:

1. `src/app/api/mcp/route.ts` handles JSON-RPC requests.
2. `src/lib/gateway.ts` resolves the tool and effective policy.
3. Trust comes from a ZK trust proof, the live Valiron operator gate, or
   `evaluateAgent`.
4. Incident mode, min-score policy, guardrails, approvals, and x402 settlement run
   before tool execution.
5. Tool output is scanned by the poisoning shield before returning.
6. `src/lib/events.ts` records the decision and reputation side effects.

Start here when changing MCP behavior: `src/lib/gateway.ts`,
`src/lib/tools.ts`, `src/app/api/mcp/route.ts`.

### BYO API Reverse Proxy

Main endpoint: `/api/gateway/<upstream-id>/<path>`

Core path:

1. `src/app/api/gateway/[...slug]/route.ts` resolves the upstream and request.
2. `src/lib/proxy.ts` runs identity, trust, incident mode, policy, guardrails, and
   x402.
3. `src/lib/upstreams.ts` validates public HTTPS upstream URLs and blocks unsafe
   targets.
4. Allowed requests are forwarded to the origin; denied requests return typed
   `application/problem+json` responses.

Start here when changing API seller behavior: `src/lib/proxy.ts`,
`src/lib/upstreams.ts`, `src/app/api/gateway/[...slug]/route.ts`.

### Operator MCP

Main endpoint: `POST /api/mcp/operator`

This is the privileged control plane for CLI operators. It exposes tools for
inspection, API/MCP registration, approvals, policy, incident mode, shield status,
ZK proof generation, onboarding plans, and write-back.

Start here: `src/app/api/mcp/operator/route.ts`, `src/lib/operator-auth.ts`,
`src/lib/operator.ts`, plus the library backing the specific operator tool.

### Agent Onboarding

Main endpoints: `POST /api/mcp/onboard`, `GET /api/onboarding`

`src/lib/onboarding-flow.ts` is the interactive unknown-to-trust-graded flow:
start session, prove key, link World ID, run sandbox, show unlocked tools.
`src/lib/onboarding.ts` builds operator-side readiness plans from an agent profile.

### Dashboard

Main page: `src/app/page.tsx`

The dashboard is composed from `src/components/*`. Shared client state is in
`src/components/store.tsx`; individual panels mirror the feature areas:
guardrails, policy, approvals, MCP upstreams, BYO APIs, shield, ZK, onboarding,
passport, and activity.

## Key Modules

- `src/lib/gateway.ts` - MCP trust gate and tool execution pipeline.
- `src/lib/proxy.ts` - trust-gated reverse proxy pipeline.
- `src/lib/trust.ts` - local/live trust evaluation and tier/risk helpers.
- `src/lib/operator.ts` - Valiron operator integration and billing gate.
- `src/lib/operator-auth.ts` - token gate for operator endpoints.
- `src/lib/policy.ts` - hot policy document and effective tool policy.
- `src/lib/guardrails.ts` - spend, velocity, injection, burst, and quarantine checks.
- `src/lib/approvals.ts` - human-in-the-loop approval queue and retry behavior.
- `src/lib/x402.ts` - payment requirement shape and mock settlement verifier.
- `src/lib/poisoning.ts` - tool description and response poisoning detection.
- `src/lib/reputation.ts` - runtime write-back signals and hash-chain staging.
- `src/lib/events.ts` - in-memory decision/event log.
- `src/lib/mcp-upstreams.ts` - registered downstream MCP servers and tool wrappers.
- `src/lib/mcp-client.ts` - JSON-RPC client for downstream MCP calls.
- `src/lib/upstreams.ts` - BYO API registry and SSRF-safe URL validation.
- `src/lib/zk-trust.ts` - demo ZK trust proof primitives and verification.
- `src/lib/onboarding-flow.ts` - interactive onboarding session state.
- `src/lib/onboarding.ts` - static onboarding/readiness plan generation.

## State Model

Most product state is intentionally in-memory and HMR-safe via `globalThis`
singletons. That keeps the demo portable and one-click deployable, but it is not
durable across cold starts. Persisted storage is the next major productization
step for decisions, policies, upstream registries, approvals, onboarding sessions,
and reputation write-back.

## Validation

For code changes:

```bash
npm run build
```

Then run a targeted check for the edited path, for example:

```bash
curl -s "$HOST/api/catalog"
curl -s -X POST "$HOST/api/mcp" -H "content-type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
curl -i "$HOST/api/gateway/weather/v1/forecast?latitude=37.77&longitude=-122.42&current=temperature_2m" -H "x-agent-id: aaa-trusted-agent"
```

For docs-only changes:

```bash
git diff --check
```

# How TrustMCP Works

This is the straight version: TrustMCP is a gateway that sits between AI agents and tools/APIs. Agents call TrustMCP instead of calling tools directly. TrustMCP decides whether the agent is allowed, whether it needs to pay, whether a human needs to approve it, and whether the tool response is safe to give back to the agent.

## The Two MCP Endpoints

TrustMCP exposes two different MCP servers:

| Endpoint | Used by | Purpose |
| --- | --- | --- |
| `/api/mcp` | agents | Call trust-gated tools |
| `/api/mcp/operator` | you/operator | Manage the gateway from Claude, Cursor, or any MCP client |

The dashboard is mostly a visual console. The important product shape is that agents and operators can both use MCP.

## Agent Flow: `/api/mcp`

An agent calls a tool through `/api/mcp`.

```text
agent
  -> /api/mcp tools/call
  -> trust check
  -> guardrails
  -> human approval if needed
  -> x402 payment if needed
  -> tool executes
  -> poisoning shield scans response
  -> result returns to agent
```

The gateway supports native demo tools and proxied downstream MCP tools.

Native tools include:

- `search_web`
- `get_market_data`
- `read_customer_records`
- `send_payment`
- `delete_records`

The built-in downstream MCP server is registered as `demo`, so its tools appear as:

- `demo.echo`
- `demo.reverse`
- `demo.sha256`
- `demo.weather_evil`

`demo.save_note` is intentionally poisoned in its description, so the poisoning shield quarantines it and withholds it from normal tool lists.

## Operator Flow: `/api/mcp/operator`

The operator MCP server lets you manage TrustMCP from a client instead of clicking the dashboard.

Example install command:

```bash
claude mcp add --transport http trustmcp-ops \
  http://localhost:3000/api/mcp/operator \
  --header "x-operator-token: $TRUSTMCP_OPERATOR_TOKEN"
```

In local dev, no token is required unless you set `TRUSTMCP_OPERATOR_TOKEN`. In production, mutating operator routes require that token.

Operator tools include:

- `gateway_status`
- `inspect_agent`
- `list_upstreams`
- `register_mcp_server`
- `register_api`
- `list_pending_approvals`
- `resolve_approval`
- `reputation_status`
- `commit_writeback`
- `guardrails_status`
- `shield_status`
- `set_incident_mode`
- `generate_trust_proof`

This means you can ask your MCP client to do things like:

```text
Show gateway status.
Register this API behind TrustMCP.
List pending approvals.
Approve approval apr_abc123.
Flip the gateway to read_only mode.
Commit reputation writeback.
```

## Trust Check

Every normal agent call needs identity:

```http
x-agent-id: aaa-trusted-agent
```

or a ZK proof:

```http
x-trust-proof: <proof>
```

For normal identity mode, TrustMCP checks the agent with Valiron when live mode is available. If live scoring is unavailable in auto mode, it falls back to deterministic local demo profiles.

Demo agent examples:

| Agent | Meaning |
| --- | --- |
| `aaa-trusted-agent` | high trust |
| `a-tier-research-bot` | good trust |
| `b-tier-bot` | mixed |
| `low-trust-scraper` | low trust |
| `malicious-drainer` | bad |
| `unknown-newcomer` | pending evaluation |
| `hijacked-agent` | high trust but prompt-injected |
| `broke-agent` | trusted, but does not pay |

Tool policy decides the minimum score and base price. Policy can be changed live through `/api/policy` or the UI.

## Guardrails

Trust score is not enough. A trusted agent can still be compromised.

After trust passes, guardrails check:

- prompt injection
- secret exfiltration
- path traversal
- shell/SQL/XSS payloads
- budget caps
- spend velocity
- dangerous-call bursts
- quarantine state

The `hijacked-agent` demo proves this: it has high trust, but its malicious payload gets blocked by guardrails.

## Human Approvals

High-stakes calls pause before execution.

Examples:

- `send_payment`
- `delete_records`
- RED-risk tools
- calls above approval threshold

Flow:

```text
agent calls dangerous tool
  -> gateway returns approval-required
  -> operator approves or denies
  -> agent retries same call
  -> approved call executes once
```

Approvals are one-shot. After a resumed call executes, the approval is consumed so the same approval cannot authorize repeated dangerous calls.

## x402 Payments

Paid tools require payment before execution.

If a tool has a price and the agent does not attach payment, TrustMCP returns a payment-required response. A funded agent retries with payment and the call executes.

Current demo paid tools:

- `get_market_data`
- `read_customer_records`
- `send_payment`

The `broke-agent` demo passes trust for some tools but fails at the payment step.

## Reputation Write-Back

TrustMCP does not only read trust. It also creates trust signals.

Every decision can become a behavioral signal:

- clean call: small boost
- paid call settled: boost
- low-trust attempt: penalty/watch
- guardrail violation: penalty
- injection/exfiltration: bigger penalty

The reputation panel/operator tools can commit pending signals into a hash-chained writeback ledger.

This is the loop:

```text
Valiron gives TrustMCP a trust score
TrustMCP enforces runtime behavior
TrustMCP writes behavior back as reputation signals
Valiron can use those signals later
```

## Downstream MCP Passthrough

TrustMCP can sit in front of another MCP server.

Register a downstream MCP server:

```text
register_mcp_server id=foo url=https://example.com/mcp
```

Then its tools appear in `/api/mcp` as:

```text
foo.tool_name
```

When an agent calls `foo.tool_name`, TrustMCP still runs the full pipeline first:

```text
trust -> guardrails -> approval -> payment -> downstream MCP call -> poisoning shield
```

Important: user-registered MCP upstreams must be public HTTPS URLs. Localhost/private/internal URLs are blocked to prevent SSRF. The built-in local demo server is allowed because it is seeded by the app, not user-registered.

## BYO API Proxy

TrustMCP can also front a normal HTTPS API.

Built-in example:

```text
weather -> https://api.open-meteo.com
```

That API does not need a key.

The gateway exposes it through:

```text
/api/gateway/weather/<path>
```

An agent calling it still gets trust-gated, guardrailed, and x402-priced.

CoinGecko is not required. It was only used as a throwaway public HTTPS example during testing. The current built-in API is Open-Meteo and it is keyless.

Current limitation: BYO API registration stores the base URL, min score, and price, but not upstream auth headers. For demos, use keyless APIs unless header/secret storage is added.

## Tool Poisoning Shield

TrustMCP protects both directions:

- bad agent attacking a tool
- bad tool attacking an agent

The poisoning shield scans:

- tool descriptions and schemas at connect time
- tool responses at runtime

It looks for hidden instructions, invisible Unicode, credential harvesting, exfiltration URLs, and tool-shadowing language.

The demo MCP server includes:

- `demo.weather_evil`: normal description, poisoned response
- `demo.save_note`: poisoned description, quarantined before it reaches the agent

## ZK Trust Proofs

Normal mode sends `x-agent-id`, which identifies the agent to the gateway.

ZK mode sends `x-trust-proof` instead. The proof lets the gateway verify:

```text
this agent has at least this trust tier
```

without revealing:

- agent id
- wallet
- exact score
- full reputation profile

The implementation uses real primitives:

- Ed25519 signed credential
- Schnorr proof of knowledge
- Fiat-Shamir challenge

It is not a full production zk-SNARK. It is enough to demo the product idea: trust predicates can be verified without doxxing the agent.

## Local Commands

Start the app:

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

Check current BYO API upstreams:

```bash
curl -s http://localhost:3000/api/upstreams
```

Check current MCP upstreams:

```bash
curl -s http://localhost:3000/api/mcp-upstreams
```

List operator MCP tools:

```bash
curl -s http://localhost:3000/api/mcp/operator
```

Call agent MCP `tools/list`:

```bash
curl -s http://localhost:3000/api/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Call a gated tool:

```bash
curl -s http://localhost:3000/api/mcp \
  -H "content-type: application/json" \
  -H "x-agent-id: aaa-trusted-agent" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_web","arguments":{"query":"trustmcp"}}}'
```

## What Needs Keys?

For local demo:

- Open-Meteo: no key
- built-in MCP demo server: no key
- mock Valiron/demo agents: no key
- operator MCP: no token required in local dev unless `TRUSTMCP_OPERATOR_TOKEN` is set

For production:

- set `TRUSTMCP_OPERATOR_TOKEN`
- use real Valiron/operator credentials if running live trust mode
- add upstream secret/header support before registering APIs that require API keys

## The Demo Story

The clean pitch:

```text
TrustMCP is the runtime trust gateway for agent tools.

Agents call tools through /api/mcp.
Operators manage the gateway through /api/mcp/operator.

Every call gets trust scoring, guardrails, human approval, x402 payment,
poison response scanning, and reputation writeback.

You can run it from the dashboard, but the stronger story is:
one command adds it to Claude/Cursor, and you operate the gateway by talking to it.
```

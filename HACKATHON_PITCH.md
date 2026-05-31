# Hackathon Pitch

## One Sentence

TrustMCP is the runtime trust gateway for MCP: every agent tool call is scored, guardrailed, approval-gated, payment-gated, poison-scanned, and written back into reputation before the tool ever runs.

## The Problem

Agents are starting to call tools, APIs, wallets, and databases through MCP.

MCP tells the model what tools exist, but it does not answer the operational questions a seller or tool owner actually cares about:

- Which agent is calling?
- Is this agent trustworthy enough for this tool?
- Is the agent behaving safely right now?
- Has it paid?
- Does this action need a human?
- Is the tool trying to poison the agent?
- Does this behavior improve or damage the agent's reputation later?

x402 solves payment. Valiron solves trust identity and reputation. TrustMCP connects those to the actual runtime tool call.

## The Product

TrustMCP sits between agents and tools.

```text
agent -> TrustMCP -> tool/API/MCP server
```

Every call runs this pipeline:

```text
identity or ZK proof
  -> Valiron trust tier
  -> runtime guardrails
  -> human approval if high-risk
  -> x402 payment if paid
  -> tool/API execution
  -> tool-poisoning response scan
  -> reputation writeback
```

The key framing:

```text
Valiron tells you who the agent is.
TrustMCP decides what that agent can do right now.
```

## Why It Wins

Most demos stop at "look, I can call an MCP tool."

TrustMCP shows what a real agent economy needs:

- Trust before execution
- Behavior checks after trust passes
- Payments only after safety passes
- Human approval for high-stakes actions
- Tool-poisoning defense in both tool descriptions and tool responses
- Reputation writeback so runtime behavior improves the trust graph
- Operator control from Claude/Cursor, not just a dashboard

This makes TrustMCP feel like infrastructure, not a web app.

## What To Demo First

Do not start with all features. Start with the sharpest story.

### 1. The Hook

Say:

> "x402 lets agents pay. It does not tell sellers which agents to trust. TrustMCP is the runtime layer that decides whether an agent can call a tool before the tool runs."

Show the dashboard hero or CLI section.

### 2. Low-Trust Agent Blocked

Run:

```text
malicious-drainer -> delete_records
```

Point:

```text
blocked before the tool runs
```

### 3. Trusted Agent Goes Rogue

Run the hijacked/trusted agent injection demo.

Point:

```text
identity passed, behavior failed
```

This is the most important moment. It proves why trust alone is not enough.

### 4. Approval Pause

Trigger a high-risk action.

Point:

```text
the agent gets paused, a human approves, then the retry executes once
```

### 5. Poisoned Tool Blocked

Call:

```text
demo.weather_evil
```

Point:

```text
the trusted agent called a malicious tool, but the poisoned response never reached the agent context
```

### 6. Operator MCP

Show the one-line install:

```bash
claude mcp add --transport http trustmcp-ops \
  https://<deploy>/api/mcp/operator --header "x-operator-token: $TOKEN"
```

Say:

> "You do not have to open the dashboard. You can operate the gateway by talking to it from Claude or Cursor: register APIs, approve payments, flip the kill switch, commit reputation writeback."

### 7. Reputation Writeback

Click commit writeback or call `commit_writeback`.

Point:

```text
the gateway becomes a data source for Valiron, not only a consumer
```

## The 20-Second Technical Explanation

TrustMCP exposes two MCP servers:

| Endpoint | Purpose |
| --- | --- |
| `/api/mcp` | agents call gated tools |
| `/api/mcp/operator` | operators manage the gateway from an MCP client |

It also fronts normal HTTPS APIs through:

```text
/api/gateway/<id>/<path>
```

The built-in API demo uses Open-Meteo, which needs no key.

## What Is Real

These are implemented in the repo:

- MCP JSON-RPC endpoint for agents
- MCP JSON-RPC endpoint for operators
- Native tool catalog
- Downstream MCP passthrough
- BYO HTTPS API proxy
- SSRF guard for user-registered upstreams
- Valiron SDK integration with deterministic fallback
- x402-style payment challenge and receipt flow
- Human approval queue
- One-shot approval consumption
- Guardrail engine with quarantine
- Tool-poisoning scanner
- Reputation signal ledger and hash-chain writeback staging
- ZK trust proof demo using Ed25519 credentials and Schnorr proof primitives
- Live dashboard and SSE event stream

## What Is Demo-Scoped

Be honest if asked:

- State is in memory, not a database.
- x402 settlement is demo settlement, not real USDC settlement.
- Reputation writeback is staged hash-chained feedback, not submitted on-chain yet.
- ZK proofs use real primitives but are not a production zk-SNARK.
- BYO APIs currently support keyless public HTTPS APIs; upstream secret/header storage is not built yet.

That honesty helps. The point of the hackathon build is the end-to-end product shape.

## Judge FAQ

### Do I need CoinGecko?

No. CoinGecko was only used once as a public HTTPS test URL. The built-in BYO API demo is Open-Meteo and it needs no API key.

### Do I need an API key for the demo?

No for local demo mode.

You only need production secrets if you deploy with:

- real operator token: `TRUSTMCP_OPERATOR_TOKEN`
- real Valiron operator billing key
- future upstream APIs that require auth headers

### Is this competing with Valiron?

No. It is an enforcement layer on top of Valiron.

Valiron gives identity, trust score, reputation, and routing. TrustMCP turns that into runtime decisions for MCP tools and feeds behavior back as reputation signals.

### Why not just use x402?

Because payment is not trust.

A malicious scraper can pay. A hijacked AAA agent can pay. TrustMCP decides whether the call is safe before payment and execution.

### Why MCP?

Because MCP is where agents are actually getting tools. If MCP becomes the agent tool layer, enforcement has to live at that boundary.

## The Best Closing Line

> "TrustMCP turns Valiron trust into runtime enforcement for every MCP tool call, then writes behavior back into the trust graph."

## Links

- [README](README.md)
- [How It Works](HOW_IT_WORKS.md)
- [Demo Script](DEMO.md)
- [Roadmap](ROADMAP.md)

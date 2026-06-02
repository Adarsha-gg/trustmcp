# TrustMCP — a trust-gated MCP gateway

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/Adarsha-gg/trustmcp)

Deployed -> trustmcp.vercel.app

## Judge Path
ready for prod🫡
If you are reviewing this cold, start here:

- [Hackathon pitch](HACKATHON_PITCH.md) — what to say, what to demo, what is real
- [How it works](HOW_IT_WORKS.md) — plain-English architecture and local curl commands
- [Demo script](DEMO.md) — 120-second video script and backup terminal path
- [Architecture index](ARCHITECTURE.md) — runtime flows, key files, and validation
- [Next work](NEXT_WORK.md) — current PR stack and efficient handoff notes

**Live demo:** open `/` and hit **Run simulation** to watch agents run *The
Gauntlet* — the trust pipeline visualized end to end. Paid calls settle **real
USDC on Base Sepolia**, shown as ↗ Basescan links in the decision feed (see the
on-chain runbook in [DEMO.md](DEMO.md)).

The core idea: **Valiron tells you who the agent is. TrustMCP decides what that
agent can do right now, at runtime, before each MCP tool call.**

> **One-click deploy** spins up your own gateway. Then register any HTTPS API in
> the UI (or `POST /api/upstreams`) and it's instantly trust-gated + x402-priced
> at `https://<your-deploy>/api/gateway/<id>/<path>`.

**The identity & reputation layer for MCP tool calls.** TrustMCP sits in front of
your [Model Context Protocol](https://modelcontextprotocol.io) tools and scores
every calling agent with [Valiron](https://valiron.co) *before* the tool runs.
High-trust agents get full access, mediocre agents are throttled and pay more,
and low-trust or unknown agents are sandboxed or blocked — automatically.

Built on [`@valiron/sdk`](https://www.npmjs.com/package/@valiron/sdk) (ERC-8004
on-chain reputation + behavioral sandbox + Moody's-style AAA→C tiers).

```
Agent ─tools/call─▶  TrustMCP gateway                                       ──▶ allow / deny
                          │
   identity ─▶ Valiron trust ─▶ guardrails ─▶ human approval ─▶ x402 pay ─▶ run
                          │                                                   │
                          └──▶ live decision feed (dashboard)                 │
                          ◀── behavioral signal write-back to Valiron ◀───────┘
```

The gateway doesn't just *consume* Valiron's trust score — every runtime decision
(an injection caught, a budget drained, a paid call honored) is written **back**
into Valiron's reputation graph as hash-chained ERC-8004 feedback. TrustMCP is the
MCP-native enforcement layer on top of Valiron, and a data source for it.

## Why it matters

MCP is becoming the default way agents reach tools — APIs, wallets, databases.
But MCP has **no notion of *which* agent is calling or whether it can be
trusted**. TrustMCP closes that gap: it's a drop-in MCP endpoint that inherits
Valiron's trust gating, so a single line of config protects every tool from
malicious or unproven agents.

## Features

- **Bring Your Own API — trust-gated reverse proxy** (the real use case). Point
  TrustMCP at *any* existing HTTPS API and it instantly becomes a monetized,
  protected endpoint at `/api/gateway/<id>/<path>`. Every request runs the full
  pipeline — **identity → Valiron trust → guardrails → x402 payment** — *before*
  your origin is ever touched. This is what an API/data/compute seller in the
  agent economy actually needs: x402 gives you *payments*, but **payment ≠ trust**.
  Sellers can't tell a paying agent from an abusive scraper; this closes that
  gap with zero code changes. SSRF-guarded (public HTTPS only). Denials use
  RFC 9457 `application/problem+json` with typed codes + `Retry-After`, so the
  *calling agent* can react programmatically. Ships seeded with a live upstream
  (Open-Meteo weather) so it works end-to-end out of the box.

  ```bash
  # Trusted, funded agent → real upstream data + x-payment-response receipt
  curl -H "x-agent-id: aaa-trusted-agent" -H "x-payment: <auth>" \
    "$HOST/api/gateway/weather/v1/forecast?latitude=37.77&longitude=-122.42&current=temperature_2m"
  # Low-trust scraper → 403 problem+json (never reaches your origin)
  # Trusted but unpaid → 402 + x402 accepts block (trust-priced)
  ```

- **MCP-compatible endpoint** (`POST /api/mcp`, JSON-RPC: `initialize`,
  `tools/list`, `tools/call`) — point any MCP client at it.
- **Operate the gateway from your CLI — no dashboard.** A second MCP server at
  `/api/mcp/operator` exposes the whole operator console as tools, so you manage
  TrustMCP by *talking to it* from Claude/Cursor: `inspect_agent`,
  `register_mcp_server`, `register_api`, `list_pending_approvals`,
  `resolve_approval`, `commit_writeback`, `set_incident_mode` (kill switch),
  `shield_status`, `generate_trust_proof`, and more. One command to add it:
  ```bash
  claude mcp add --transport http trustmcp-ops \
    https://<deploy>/api/mcp/operator --header "x-operator-token: $TOKEN"
  ```
  Then: *"register my API", "show the riskiest agents", "approve that payment",
  "flip the kill switch"* — all from the CLI. (operator-token gated.)
- **Real downstream-MCP passthrough — drop-in protection for any MCP server.**
  Register a real downstream MCP server URL and its tools appear in *this*
  gateway, namespaced `<upstream>.<tool>` and trust-gated. A `tools/call` runs
  the full pipeline — trust → guardrails → approval → x402 — then forwards to the
  real server over JSON-RPC *only if it passes*. The downstream needs zero trust
  logic of its own. Ships with a self-hosted demo MCP server (`/api/mcp-demo`) so
  it works end-to-end offline. (`#mcp`, registry at `/api/mcp-upstreams`)
- **Zero-knowledge trust proofs — prove trust without revealing identity.**
  Normally an agent sends `x-agent-id` and the gateway resolves its wallet, full
  on-chain reputation, and exact score — fully doxxed to every seller it calls.
  Instead the agent can present an `x-trust-proof`: a **zero-knowledge proof that
  it meets the tool's trust floor (and is World-ID verified)**, and the gateway
  gates on it while learning *only the predicate* — never the identity, wallet,
  or exact score (even the audit log shows an anonymous `zk:` pseudonym). Real ZK
  primitives — a Schnorr proof of knowledge (Fiat-Shamir) over a 2048-bit
  safe-prime group, bound to an Ed25519 issuer credential — same selective-
  disclosure family as World ID's proof of personhood, which already sits in
  Valiron's stack. (`#zk`, `/api/zk`)
- **Tool Poisoning Shield — protect the *agent* from a malicious *tool*.** The
  reverse-direction defense. MCP's structural gap (CVE-2025-54136): tool
  descriptions are checked once at connect-time, but tool *responses* flow
  straight into the model with no equivalent check. As the gateway, TrustMCP
  scans **both** channels — quarantining tools whose *description* hides
  instructions (rug-pull / supply-chain) so they never reach `tools/list`, and
  blocking poisoned *responses* (hidden instructions, exfiltration directives,
  invisible-unicode payloads) before they reach the agent's context. (`#shield`,
  `/api/shield`)
- **Per-tool trust policy** — each tool declares a minimum Valiron score; risky
  tools (`send_payment`, `delete_records`) demand AAA-grade trust.
- **Risk-adjusted dynamic pricing** — bad agents pay up to 8× per call (the
  Valiron dynamic-pricing pattern) so abuse subsidizes its own risk.
- **x402 agentic payments** — paid tools answer `402 Payment Required` with a
  spec-shaped `accepts` block (scheme, trust-priced amount, payTo, network,
  asset). The agent attaches an `x-payment` header and retries; the gateway
  verifies + settles and returns an `x-payment-response` receipt — all *after*
  trust + guardrails pass. Works over the MCP endpoint and a dedicated HTTP
  endpoint (`/api/x402/<tool>`).
- **Auto-sandbox** — unknown agents are held `pending` evaluation, never allowed
  through blind.
- **Agent onboarding — unknown → trust-graded, from the CLI.** A brand-new agent
  self-onboards through five MCP tools at `/api/mcp/onboard` (`onboard_start`,
  `onboard_prove_key`, `onboard_link_world_id`, `onboard_run_sandbox`,
  `onboard_status`): prove key ownership, link World ID, run the sandbox — and
  watch its score climb and tools unlock as it graduates past the trust floor.
  Interactive wizard at `#onboard`. (Pairs with the operator-side
  `agent_onboarding_plan` tool, which reports an agent's remaining checklist.)
- **Guardrails engine** — behavioral policing *after* the trust gate, so even a
  trusted agent that gets prompt-injected or loops is caught: per-agent spend
  budgets + velocity caps, prompt-injection/exfiltration screening on tool
  arguments, per-tier request quotas with `Retry-After` metadata, high-risk
  burst detection, and automatic **quarantine**. This is the rogue-agent defense
  identity alone can't provide (see `ROADMAP.md`).
- **Spend analytics & alerts.** Operators can query `GET /api/analytics` or the
  `spend_analytics` operator MCP tool for settled revenue, quoted spend, top
  agents/tools, monthly run-rate projections, and high-block-rate alerts.
- **Anomaly scoring.** `GET /api/anomalies` and operator MCP `anomaly_report`
  score per-agent behavior drift from recent decisions: tool-mix changes,
  block-rate spikes, and tool-entropy jumps.
- **Reputation write-back — closing the trust loop.** Valiron *reads* reputation;
  TrustMCP *writes it back*. Every runtime decision becomes a behavioral signal
  with a recommended trust delta (injection caught → penalize, paid call honored
  → boost), and **Commit write-back** stages them as ERC-8004 feedback anchored
  in a tamper-evident SHA-256 hash chain — the exact shape Valiron's
  `getAgentSnapshot()` is designed for. The gateway becomes a *data source* for
  the trust graph it runs on, not just a consumer. (`#reputation`)
- **Tamper-evident audit export.** Operators can export recent gateway decisions
  as a SHA-256 hash chain via `GET /api/audit` or the operator MCP tool
  `export_audit_log`, giving sellers a portable proof trail for audits,
  disputes, and incident review.
- **Human-in-the-loop approvals.** High-stakes calls (move money, delete data)
  *pause* at the gateway even for a AAA agent: the agent gets a `202`, the call
  waits in a review queue, and resumes on the agent's retry once a human approves
  (or is blocked on deny). Pause → approve → resume, built into the gate.
  (`#approvals`)
- **Policy replay lab.** Before applying a live policy change, operators can
  replay recent gateway decisions against a proposed patch and see newly blocked
  calls, newly allowed calls, and revenue deltas. Use `POST /api/replay` or the
  operator MCP tool `simulate_policy_replay` to test trust floors, prices, and
  approval rules without mutating production policy.
- **Policy-as-code, hot-reloaded.** Trust thresholds, prices, per-tool approval
  rules, and guardrail caps are seeded from checked-in `trustmcp.policy.ts` and
  can be edited live, applied on the *next call* with no redeploy — the
  difference between a fixed demo and a product an operator runs. (`#policy`)
- **Agent Passport inspector** — resolve any agent ID / wallet into its full
  Valiron trust profile: on-chain ERC-8004 reputation, behavioral sandbox tier,
  World ID proof-of-personhood, and routing — a credit report for agents.
- **Agent onboarding plan.** Operators can call `GET /api/onboarding` or MCP
  `agent_onboarding_plan` to turn an agent passport into partner-readiness steps:
  on-chain reputation, sandbox graduation, World ID, and target trust floor.
- **Attack-wave simulator** — unleash a swarm of malicious agents at the most
  dangerous tools and watch the gateway hold the line in real time.
- **Live security console** — real-time SSE dashboard of every allow/deny
  decision, with revenue, allow/block, and per-agent stats.
- **Runtime trust-mode toggle** — flip `auto` / `live` / `mock` from the UI with
  no restart. `live` is strict real-API-only; `mock` is fully offline.
- **Frictionless connect** — copy-paste `mcp.json` for Claude/Cursor and a ready
  curl command, generated for your host.
- **Bulletproof demo** — `auto` mode uses the real SDK when reachable and falls
  back to deterministic local profiles offline, so the stage demo never dies.

## Quick start

```bash
npm install
npm run dev                  # http://localhost:3000
```

Open the dashboard and click **▶ Run full demo**, or drive it from a terminal:

```bash
# trusted agent — allowed, AAA pricing
npx tsx scripts/agent.ts aaa-trusted-agent send_payment '{"to":"0xabc","amountUsd":25}'

# low-trust scraper — blocked from sensitive tools
npx tsx scripts/agent.ts low-trust-scraper delete_records '{"table":"users"}'

# brand-new agent — held pending sandbox evaluation
npx tsx scripts/agent.ts unknown-newcomer get_market_data '{"symbol":"SOL"}'
```

## The product is one line

You don't operate from a dashboard. You point your MCP client (Claude, Cursor,
any client) at TrustMCP and your agents call tools like normal — every call is
transparently scored by Valiron and policed by guardrails before it runs:

```json
{
  "mcpServers": {
    "trustmcp": {
      "url": "https://your-trustmcp.app/api/mcp",
      "headers": { "x-agent-id": "YOUR_AGENT_ID" }
    }
  }
}
```

That's it. Trusted agents flow through; rogue, hijacked, or over-spending agents
get blocked.

### The dashboard is just "what happened"

Open the page and click **▶ Run sample traffic** to watch the read-only activity
log fill with ALLOW/DENY decisions — including a AAA-trusted agent that gets
prompt-injected and is caught + quarantined by guardrails (`guardrail:` rows).
Flip the **mode toggle** (auto/live/mock) to prove it's hitting the real Valiron
API. Deeper views (agent passport, guardrail budgets, attack simulator) are
available via the API routes and `scripts/`.

## Real operator billing (optional)

By default TrustMCP gates locally. Flip on the **real Valiron operator** to route
every tool call through the production trust gate *and* log billable usage to
your [Valiron dashboard](https://valiron.co/dashboard) (revenue, agents, call
logs, analytics):

```bash
# 1. Create your operator account + register the paid endpoints + print your key
VALIRON_EMAIL=you@example.com VALIRON_PASSWORD=secret VALIRON_NAME="You" \
  npx tsx scripts/register-operator.ts

# 2. Put the printed key in .env.local
echo 'VALIRON_OPERATOR_KEY=val_op_xxxx' >> .env.local

# 3. Restart — the header badge flips to "operator: live billing"
npm run dev
```

When `VALIRON_OPERATOR_KEY` is set, `src/lib/operator.ts` drives the SDK's
`paywall` middleware from inside the Next.js route handlers (via a small
Express-shaped shim), so gating decisions and usage are recorded on the real
Valiron backend. Remove the key to fall back to the local trust layer.

## x402 payment handshake (try it)

```bash
# 1) Call a paid tool with no payment -> 402 + accepts
curl -i -X POST http://localhost:3000/api/x402/get_market_data \
  -H 'x-agent-id: aaa-trusted-agent' -H 'content-type: application/json' \
  -d '{"symbol":"BTC"}'
# => HTTP 402  { "accepts": [{ "scheme":"exact","maxAmountRequired":"0.020", ... }] }

# 2) Attach an x-payment authorization and retry -> 200 + x-payment-response
PAY=$(node -e "console.log(Buffer.from(JSON.stringify({amount:1.0,ts:Date.now()})).toString('base64'))")
curl -i -X POST http://localhost:3000/api/x402/get_market_data \
  -H 'x-agent-id: aaa-trusted-agent' -H "x-payment: $PAY" \
  -H 'content-type: application/json' -d '{"symbol":"BTC"}'
# => HTTP 200  { result, payment: { state:"settled", amount:0.02, txHash } }
```

Low-trust agents are blocked **before** they ever get a price. In the dashboard
demo, the **Penny (no funds)** agent shows the raw `402` rows; everyone else
settles via x402 and shows green `PAID` rows.

## How the trust gate works

`src/lib/gateway.ts` runs every tool call through `evaluateAgent()`
(`src/lib/trust.ts`), which calls `valiron.gate(agentId, { minScore })`. The
result (score, tier, risk, route) drives the allow/deny decision and the
`dynamicPrice()` calculation in `src/lib/tools.ts`.

To run against **real** agents, set `VALIRON_MODE=live` and pass real ERC-8004
agent IDs (e.g. `25459`) via the `x-agent-id` header.

## Project layout

```
src/
  app/
    page.tsx              # tabbed console: live / inspect / connect
    api/mcp/route.ts      # MCP JSON-RPC gateway
    api/events/route.ts   # SSE decision stream
    api/simulate/route.ts # drive demo agents
    api/attack/route.ts   # red-team attack-wave simulator
    api/inspect/route.ts  # agent passport lookup
    api/config/route.ts   # runtime trust-mode toggle
    api/catalog/route.ts  # tools + agents for the UI
  lib/
    trust.ts              # Valiron integration + passport + offline fallback
    gateway.ts            # core gate-then-execute logic
    tools.ts              # gated tool catalog + dynamic pricing
    agents.ts             # demo agents
    events.ts             # in-memory decision bus
    config.ts             # runtime trust-mode config
scripts/agent.ts          # CLI MCP client
```

## License

MIT

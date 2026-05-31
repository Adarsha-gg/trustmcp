# TrustMCP — Roadmap & Left To Do

> Living backlog. We keep shipping. Newest flagship work lands at the top of
> "In progress / next"; everything below is the queue.

## The pain point we're chasing

People who expose tools/APIs to AI agents (MCP servers, x402 endpoints, internal
agent platforms) share one nightmare:

> **A trusted agent gets prompt-injected, jailbroken, or stuck in a loop — and
> before anyone notices it has drained a wallet, deleted records, exfiltrated
> PII, or burned thousands of dollars in API spend.**

Identity & reputation (Valiron) answers *"who is calling and can I trust them?"*
But the most expensive incidents come from agents that *were* trusted and then
went rogue mid-session. Trust is necessary but not sufficient. The money/safety
pain lives in the **actual call**: what is this agent trying to do *right now*,
how fast, how much is it spending, and does the payload look malicious?

**TrustMCP's answer: Trust (identity) + Guardrails (behavior) at the gateway.**
Every tool call is scored *and* policed in real time, and a trusted agent that
starts misbehaving is automatically quarantined.

---

## ✅ Shipped

- MCP-compatible gateway (`initialize` / `tools/list` / `tools/call`)
- Valiron trust gating per tool (min-score policy)
- Risk-adjusted dynamic pricing (bad agents pay more)
- Auto-sandbox for unknown agents
- Live SSE decision console
- Agent Passport inspector (real `getAgentProfile`: ERC-8004, sandbox, World ID)
- Attack-wave simulator
- Runtime trust-mode toggle (auto / live / mock)
- Frictionless Connect tab (mcp.json + curl)
- Real Valiron operator billing (paywall middleware in Next + usage logging)
- x402 agentic payments — 402 challenge + `x-payment` settlement + receipts,
  over both the MCP endpoint and a dedicated HTTP endpoint (trust-priced)
- Seamless single-page UI: drop-in `mcp.json` hero + read-only activity log
- **Bring Your Own API — trust-gated reverse proxy** (`/api/gateway/<id>/<path>`):
  register any real HTTPS API and it becomes monetized + protected (identity →
  trust → guardrails → x402 → forward) with zero code changes. SSRF-guarded,
  RFC 9457 machine-readable errors, seeded with a live upstream (Open-Meteo).
  This is the productized customer use case, not a mock tool.

## 🔥 In progress / next (the flagship)

- [x] **Guardrails engine** — the rogue-agent killer:
  - [x] Per-agent **spend budget caps** + velocity limits (runaway-cost defense)
  - [x] **Prompt-injection / exfiltration screening** on tool arguments
  - [x] **Burst / anomaly detection** (too many high-risk calls in a window)
  - [x] **Automatic quarantine** — misbehaving trusted agents get locked down
  - [x] Live alerts feed + per-agent budget meters in the UI

## 📋 Backlog — 10+ features to build next

0. ✅ **Zero-knowledge trust proofs** — an agent proves "trust ≥ the tool's floor
   (+ World-ID verified)" via `x-trust-proof` instead of `x-agent-id`; the gateway
   learns only the predicate, never identity/wallet/exact score (audit log shows a
   `zk:` pseudonym). Real Schnorr PoK (Fiat-Shamir) over a 2048-bit safe-prime
   group + Ed25519 issuer credential. `#zk`, `/api/zk`. *Next: unlinkable
   presentations (BBS+/re-randomization) and a full zk-SNARK range proof so even
   the tier band isn't revealed.*

1. ✅ **Policy-as-code editor** — per-tool min score, price, approval rule + the
   guardrail caps and approval threshold are one hot-reloaded document, applied
   on the next call with no redeploy. UI editor at `#policy`, API at `/api/policy`.
   Defaults are seeded from checked-in `trustmcp.policy.ts`. *Next: per-agent
   scopes, allowed hours/geo.*
2. ✅ **Real downstream-MCP passthrough** — register a real MCP server URL; its
   tools appear in `/api/mcp` namespaced `<upstream>.<tool>` and trust-gated, and
   a `tools/call` runs the full pipeline then forwards over JSON-RPC. Self-hosted
   demo server at `/api/mcp-demo`, registry at `/api/mcp-upstreams`, UI at `#mcp`.
   *Next: adopt `@modelcontextprotocol/sdk` Streamable HTTP + session management
   so any compliant client/inspector works, and downstream auth pass-through.*
3. ✅ **Human-in-the-loop approvals** — high-stakes calls (RED tools, or ≥ the
   approval threshold) pause at the gateway; the agent gets a `202`, the call
   waits in the review queue (`#approvals`, `/api/approvals`), and resumes on the
   agent's retry once approved (or is blocked on deny). *Next: push the pending
   request to Slack/Telegram via Valiron webhook events instead of polling.*
4. ~~**x402 settlement integration**~~ ✅ done (mock settlement; swap in a real
   facilitator / on-chain settle next). Next: real USDC settlement on Base.
5. **Audit log + tamper-evident trail** — ✅ operator export now hash-chains
   recent decisions via `/api/audit` and `export_audit_log`. Next: persist every
   decision to a database and commit Valiron `getAgentSnapshot()` hash chains
   on-chain for provable, immutable history (compliance / disputes).
6. ✅ **Reputation write-back** — runtime behavior at the gateway becomes a
   recommended trust delta per agent, staged as ERC-8004 feedback and anchored in
   a SHA-256 hash chain (the shape `getAgentSnapshot()` expects). UI at
   `#reputation`, API at `/api/reputation`. Closes the loop — the gateway is a
   *data source* for Valiron, not just a consumer. *Next: submit the feedback
   on-chain via a signer / real ERC-8004 registry write.*
7. ✅ **Anomaly scoring** — operator API/MCP now detects per-agent behavioral
   drift from recent decisions: tool mix, block-rate spikes, and entropy jumps.
   Next: persist longer baselines and add model-assisted args-entropy scoring.
8. **Multi-tenant operator console** — teams, multiple gateways, per-environment
   keys, role-based access, and usage/cost dashboards per project.
9. ✅ **Spend analytics & alerts** — operator API/MCP now reports settled
   revenue, quoted spend, projected monthly run rates, top agents/tools, and
   high-block-rate alerts. Next: budget burn-down charts and anomaly alerts via
   email/Slack.
10. **SDK / drop-in middleware package** — publish `@trustmcp/guard` so any
    Express/Fastify/Next/Hono API gets Trust + Guardrails in one line.
11. ✅ **Agent identity onboarding flow** — operator API/MCP now turns an agent
    passport into concrete readiness steps for on-chain reputation, sandbox
    graduation, World ID, and partner trust floors. Next: guided Icebreaker
    linking and wallet UX.
12. ✅ **Replay & simulation lab** — record real traffic, replay against new
    policies to see what *would* have been blocked before you ship a rule.
    `POST /api/replay` and operator MCP `simulate_policy_replay` compare recent
    decisions against a proposed policy patch without mutating live policy.
13. ✅ **Rate-limit & quota tiers** — per-tier request quotas (AAA gets more) with
    Retry-After + 429 semantics that match what Valiron's sandbox rewards.
14. ~~**Kill switch / attack mode**~~ ✅ UI + runtime toggle (`fail_closed` / `read_only` via `/api/config`) + attack wave button.
15. **Vercel one-click deploy** — `Deploy` button, hosted demo URL, env wizard.

## Stretch / moonshots

- Cross-gateway shared threat intel (a bad agent blocked at one gateway warns others)
- Natural-language policy authoring ("never let unverified agents move money")
- Browser extension to inspect any agent's passport on the web

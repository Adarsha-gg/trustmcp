# TrustMCP — Team Guide

Two-person hackathon split for **PoC Fest NYC**. This file gets a new teammate from
`git clone` to productive in ~5 minutes, and defines who owns what so we build in
parallel without colliding.

> New here? Read in this order: this file → `FLOW.md` (the visual) →
> `ARCHITECTURE.md` (the file map). Skip the rest until you need it.

## What we're building (10-second version)

TrustMCP is a **trust-gated runtime gateway** for AI agents. It fronts MCP tools and
real HTTPS APIs, and lets no call run until 8 gates pass: identity → trust →
incident mode → policy → guardrails → approvals → x402 payment → (run) → poisoning
scan. See `FLOW.md` for the diagram.

---

## 5-minute setup

```bash
git clone <repo-url> trustmcp
cd trustmcp
npm install
cp .env.example .env        # defaults work offline — no keys needed to start
npm run dev                 # http://localhost:3000
```

That's it. With zero env keys the gateway runs fully offline on local demo trust
profiles. The dashboard is at `http://localhost:3000`.

**Requirements:** Node 20+ (repo built/tested on Node 25). Next.js 16 + Turbopack.

### Quick smoke test

```bash
# homepage
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/

# list the trust-gated tools
curl -s -X POST http://localhost:3000/api/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'

# call a tool as a trusted agent
curl -s -X POST http://localhost:3000/api/mcp \
  -H "content-type: application/json" -H "x-agent-id: aaa-trusted-agent" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search_web","arguments":{"query":"hello"}}}'
```

### Validate before pushing

```bash
npm run build        # required for any code change
# + one targeted curl/MCP check that exercises the path you touched
```

---

## Who owns what

The gateway is built so our lanes barely overlap. Each gate is its own module behind
a stable signature, so we can build in parallel.

### 🔗 Blockchain lane (Adarsha)

Swap the mocked money/identity layer for real chain calls behind existing interfaces.

| Feature | File | State → job |
| --- | --- | --- |
| **x402 settlement** (headline) | `src/lib/x402.ts` | Mock verifier, no chain calls → real **USDC settlement on Base**. |
| **Reputation write-back** | `src/lib/reputation.ts` | Staged ERC-8004 feedback + hash chain → **signer → on-chain registry write**. |
| **Audit anchoring** | `src/lib/audit.ts` | In-memory hash chain → **commit chain root on-chain**. |
| **ZK trust proofs** | `src/lib/zk-trust.ts` | Real Schnorr, server-side prover → optional client-side / on-chain verifier. |

### 🤖 AI lane (teammate)

Upgrade the heuristic "is this agent acting sketchy" checks to real models.

| Feature | File | State → job |
| --- | --- | --- |
| **Prompt-injection / poisoning** | `src/lib/poisoning.ts`, `src/lib/guardrails.ts` | Regex/heuristic screening → **model-assisted detection** on args + tool output. |
| **Anomaly scoring** | `src/lib/anomaly.ts` | Tool-mix/entropy heuristics → **model-assisted args-entropy scoring**, longer baselines. |
| **NL policy authoring** | `src/lib/policy.ts` | (moonshot) plain English → policy doc, e.g. "never let unverified agents move money". |

> AI lane tip: this is a Vercel/Next stack — wire LLMs through the **Vercel AI
> Gateway** with `"provider/model"` strings, defaulting to the latest Claude model.

### The seam between us

`src/lib/gateway.ts` is the shared contract. Guardrails (AI) run **before** x402
(blockchain). Keep each module's function signatures stable and we never block each
other. **`gateway.ts` is the one file to coordinate on** — ping before changing its
shape.

---

## Working rules (from AGENTS.md)

- One focused PR per change unless we agree on a batch.
- Don't revert or touch each other's branches.
- For Next.js route/runtime changes, read the matching guide in
  `node_modules/next/dist/docs/` first — this is a modified Next.js, APIs differ.
- Run `npm run build` + a targeted check after code changes.
- State is intentionally in-memory (`globalThis` singletons) — portable demo, not
  durable across restarts. Don't "fix" this without a plan; see `DECISIONS.md`.

## Environment variables

All optional — defaults run offline. See `.env.example` for the full list.

| Var | Purpose |
| --- | --- |
| `VALIRON_MODE` | `auto` (default) / `live` / `mock` — trust layer behavior. |
| `VALIRON_CHAIN` | Chain for `@valiron/sdk` (ethereum, base, monad, solana…). |
| `X402_PAY_TO` | Address that receives tool payments (blockchain lane will use this). |
| `VALIRON_OPERATOR_KEY` | Optional — real operator billing/usage logging. |
| `TRUSTMCP_OPERATOR_TOKEN` | Token gate for the operator control-plane endpoints. |

## Useful endpoints

| Endpoint | What |
| --- | --- |
| `POST /api/mcp` | MCP tool gateway (the main flow). |
| `/api/gateway/<id>/<path>` | BYO API reverse proxy. |
| `POST /api/mcp/operator` | Operator control plane (policy, approvals, kill switch). |
| `GET /` | Operator dashboard. |

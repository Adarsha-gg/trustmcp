# Deploying TrustMCP to Vercel

TrustMCP is a Next.js **16.2.6** app (React 19.2.4). It deploys to Vercel as a
standard Node.js Next.js project — Vercel auto-detects the framework, runs
`next build`, and serves the App Router routes (`src/app/api/*`) as serverless
functions. No custom adapter or output mode is required.

This document is the exact, step-by-step deploy runbook. It is **preparation
only** — nothing here has been executed against Vercel. Run it yourself when
ready (see also `GO_PUBLIC.md` for the full go-live ordering).

---

## 0. Prerequisites

- A Vercel account with access to the GitHub repo `Adarsha-gg/trustmcp`.
- Node.js 18+ locally (build verified on Node v25.2.1; Vercel's default Node
  runtime is fine).
- The repo builds locally: `npm install && npm run build` (verified passing —
  see "Build verification" below).

---

## 1. Import the project into Vercel

1. Go to <https://vercel.com/new>.
2. Select the `Adarsha-gg/trustmcp` GitHub repository and click **Import**.
   - The repo must be accessible to your Vercel account. If it is still
     private, either keep it private (Vercel can deploy private repos) or make
     it public per `GO_PUBLIC.md` first.
3. Vercel will detect **Next.js** automatically. Leave the framework preset as
   detected.

Alternatively, the README ships a one-click deploy button:
`https://vercel.com/new/clone?repository-url=https://github.com/Adarsha-gg/trustmcp`

---

## 2. Build & output settings (defaults are correct)

Leave these at Vercel's auto-detected defaults — they match `package.json`:

| Setting          | Value             |
| ---------------- | ----------------- |
| Framework preset | Next.js           |
| Install command  | `npm install`     |
| Build command    | `next build`      |
| Output directory | (auto)            |
| Node.js version  | (default / 20.x+) |

`package.json` scripts:

```json
{ "dev": "next dev", "build": "next build", "start": "next start" }
```

An optional `vercel.json` is included at the repo root. It only pins the
framework and a region; it is **not** required and is not wired into any CI.
Delete it if you prefer pure auto-detection.

---

## 3. Environment variables (names only)

Set these in the Vercel project's **Settings -> Environment Variables** wizard
(or during import). **All are optional for a basic demo** — the app falls back
to safe local-mode defaults when they are unset. Set only what your demo needs.

> Do NOT paste secret values into this file, the repo, or commit history.
> Enter them only in the Vercel dashboard.

### Trust / Valiron operator (optional — enables live trust scoring)

| Variable                  | Read by                        | Default if unset                | Purpose                                                                 |
| ------------------------- | ------------------------------ | ------------------------------- | ----------------------------------------------------------------------- |
| `VALIRON_MODE`            | `src/lib/config.ts`            | `auto`                          | Trust mode. `auto` uses local deterministic profiles; `live` uses Valiron. |
| `VALIRON_CHAIN`           | `src/lib/config.ts`            | `ethereum`                      | Chain identifier for ERC-8004 trust lookups.                            |
| `VALIRON_OPERATOR_KEY`    | `src/lib/operator.ts`          | (unset -> live billing gate off) | Valiron operator API key. **Secret.** When set, drives the live SDK.   |

### Payments / x402 (optional)

| Variable      | Read by                              | Default if unset                                | Purpose                                  |
| ------------- | ------------------------------------ | ----------------------------------------------- | ---------------------------------------- |
| `X402_PAY_TO` | `src/lib/x402.ts`, `src/lib/proxy.ts` | `0x000000000000000000000000000000000000d3aD` | Payee address for x402 payment requirements. |

### Operator control plane (recommended if exposing `/api/mcp/operator`)

| Variable                   | Read by                    | Default if unset                  | Purpose                                                              |
| -------------------------- | -------------------------- | --------------------------------- | -------------------------------------------------------------------- |
| `TRUSTMCP_OPERATOR_TOKEN`  | `src/lib/operator-auth.ts` | (unset -> operator endpoint open) | **Secret.** Bearer token gating the privileged operator MCP server. **Set this in production** so the operator control plane is not unauthenticated. |

### Internal origin / downstream demo (usually leave unset)

| Variable           | Read by                    | Default if unset        | Purpose                                                  |
| ------------------ | -------------------------- | ----------------------- | -------------------------------------------------------- |
| `TRUSTMCP_ORIGIN`  | `src/lib/mcp-upstreams.ts` | `http://localhost:3000` | Origin used for the bundled demo downstream MCP server.  |

> On Vercel, if `TRUSTMCP_ORIGIN` is needed it should point at the deployed URL
> (e.g. `https://<your-deploy>.vercel.app`), not localhost.

### Registration helper script only (NOT a runtime/deploy var)

`scripts/register-operator.ts` reads `VALIRON_API`, `VALIRON_EMAIL`,
`VALIRON_PASSWORD`, `VALIRON_NAME` to mint a `VALIRON_OPERATOR_KEY`. These are
used **locally** when registering an operator and should never be set in Vercel.

### The `agents/` layer is local-only — NOT part of the Vercel deploy

The `agents/` Python layer (pydantic-ai agents, pydantic-evals, Logfire dashboards)
lives on this branch but is a **local developer/eval tool**, not part of the
deployed app. Only the Next.js gateway is deployed to Vercel; the env vars above are
all it needs.

The Python layer has its own separate config (run locally from `agents/`, see
`agents/.env.example`): `GATEWAY_URL` (points at the deployed gateway or localhost),
`TRUSTMCP_AGENT_MODEL` + a provider key (e.g. `GEMINI_API_KEY`), and `LOGFIRE_TOKEN`
(write token, ships telemetry to the Logfire `poc-hackathon-winner` project). Do
**not** put these in Vercel — they belong in `agents/.env` on whoever runs the
agents/evals/demo for the recording.

---

## 4. Deploy

In the Vercel UI, click **Deploy**. Vercel runs `npm install` then
`next build`. First deploy typically completes in 1–3 minutes.

(Do not run `vercel --prod` from this prep environment — use the dashboard, or
run the CLI yourself after reviewing `GO_PUBLIC.md`.)

---

## 5. IMPORTANT: in-memory state / cold-start caveat

Per `ARCHITECTURE.md`, **all product state is in-memory** via `globalThis`
singletons: decisions, policies, upstream registries, approvals, onboarding
sessions, reputation write-back, the event log, etc. There is no database.

Consequences on Vercel serverless:

- State is **per-instance** and **resets on cold start**. A scaled-out or
  recycled function loses all runtime decisions and registrations.
- Different concurrent serverless instances may not share state, so a write on
  one request may not be visible on the next.
- This is **fine for a single-session live demo** but is not durable.

**Demo mitigations:**

- **Pre-warm** immediately before presenting: hit `/api/catalog` and
  `/api/mcp` (see verification below) ~30s before the demo so the instance is
  hot and seeded.
- Keep the demo within one continuous session; avoid long idle gaps that let
  the instance go cold.
- Use `POST /api/reset` if you need to reset demo state cleanly between runs.
- If you need durability later, persisting state is the documented next
  productization step (`ARCHITECTURE.md` "State Model").

---

## 6. Verify the deploy (`/api/mcp` smoke test)

Replace `$HOST` with your Vercel URL (e.g. `https://trustmcp.vercel.app`).

```bash
HOST="https://<your-deploy>.vercel.app"

# 1. Catalog should return JSON (also pre-warms the instance)
curl -s "$HOST/api/catalog" | head

# 2. MCP tools/list — the core gateway endpoint
curl -s -X POST "$HOST/api/mcp" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'

# 3. BYO API reverse proxy (trust-gated) — expect 200 for a trusted agent
curl -i "$HOST/api/gateway/weather/v1/forecast?latitude=37.77&longitude=-122.42&current=temperature_2m" \
  -H "x-agent-id: aaa-trusted-agent"
```

Expected:

- `/api/catalog` returns a JSON body (HTTP 200).
- `/api/mcp` `tools/list` returns a JSON-RPC result listing tools.
- The gateway call returns either a forwarded `200` (trusted) or a typed
  `application/problem+json` denial — both prove the trust gate is running.

If the operator endpoint is gated, confirm it rejects unauthenticated calls:

```bash
curl -i -X POST "$HOST/api/mcp/operator" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
# Expect 401/403 when TRUSTMCP_OPERATOR_TOKEN is set.
```

---

## 7. Build verification (done in prep)

`npm install && npm run build` was run in the prep worktree and **succeeded**:

- TypeScript compiled cleanly.
- Static pages generated (5/5).
- All API routes compiled as dynamic server functions (`/api/mcp`,
  `/api/gateway/[...slug]`, `/api/mcp/operator`, and ~25 others).

No build errors or type errors.

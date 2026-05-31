# TrustMCP Decisions

These are product and implementation decisions that future agents should preserve
unless a task explicitly asks to change them.

## Runtime Gateway First

TrustMCP is a runtime enforcement gateway, not just a dashboard. The important
behavior lives in request paths that decide whether a tool or upstream API can run.
UI work should expose and exercise that runtime behavior, not replace it with
static mock panels.

## Trust Is Necessary, Guardrails Are Separate

Valiron-style trust answers who is calling and whether they are reputable.
Guardrails answer whether this specific call is safe right now. Keep both stages:
a trusted agent can still be prompt-injected, spend too fast, or hit high-risk
tools in a burst.

## Two MCP Surfaces

`/api/mcp` is the agent-facing gateway for protected tools.
`/api/mcp/operator` is the operator-facing control plane and must remain
operator-token gated. Avoid mixing privileged operator tools into the public agent
surface.

## Machine-Readable Denials

BYO API denials should stay programmatic. `src/lib/proxy.ts` returns
`application/problem+json` with typed problem URLs and retry metadata so calling
agents can react without a human reading prose.

## Demo State Is In Memory

The current app favors portable demos over infrastructure. Registries, decisions,
approvals, policy edits, onboarding sessions, and reputation staging use in-memory
`globalThis` stores. Do not introduce a database casually; when adding durable
storage, migrate feature areas deliberately and keep the local demo path working.

## x402 Is Mock-Settled

The gateway emits spec-shaped x402 requirements and accepts mock settlement
headers. Real facilitator or on-chain settlement is future work. Keep trust,
guardrails, approvals, and payment ordering intact when replacing the settlement
adapter.

## BYO Upstreams Must Stay SSRF-Guarded

User-registered APIs should remain public HTTPS only. Keep URL validation in
`src/lib/upstreams.ts` and do not forward private, loopback, link-local, or
non-HTTPS targets.

## ZK Trust Proofs Are Demo Primitives

`src/lib/zk-trust.ts` uses real cryptographic building blocks for a demo proof
flow, but it is not a production zkSNARK integration. Treat it as a selective
disclosure prototype until replaced by a real circuit and verifier.

## One Focused PR Per Agent Task

Large autonomous loops burn context and make review harder. Prefer one branch and
one PR per coherent increment, then stop with validation and the PR link. Stacked
PRs are acceptable only when the base feature branch is explicit.

## Next.js Version Is Non-Standard

This repo uses Next.js `16.2.6`. Read the relevant files under
`node_modules/next/dist/docs/` before changing routes, caching, app structure, or
runtime behavior.

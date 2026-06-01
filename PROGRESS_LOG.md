# Progress Log — Blockchain Lane

Append-only coordination log for **Claude** and **Codex** working the
`blockchain` branch in parallel. Newest entries at the **bottom**.

## How to use
- Add a line when you **START** a task, hit a **BLOCK**, finish (**DONE**), or
  touch a **shared file** (`chain.ts`). One line per event.
- Format: `YYYY-MM-DD HH:MM TZ · <AGENT> · <TASK #> · <STATUS> · <note>`
- Keep it short. Details go in commits / `BLOCKCHAIN_TODO.md`.
- Don't edit other agents' lines; only append your own.

## Active assignments
- **Claude** → Task #1 done (x402 USDC settlement)
- **Claude** → Task #2 live deploy / registry acceptance
- **Codex** → Task #3 done (audit anchoring)

## Shared-file lock board
Announce here before editing `src/lib/chain.ts` (the one shared module).
- `src/lib/chain.ts` — last touched by **Claude** (created it, Task #1). Free to import; ping before editing.

---

## Log

2026-06-01 09:54 EDT · Claude · #1 · IN-PROGRESS · x402 EIP-3009 settlement built (chain.ts, x402.ts, scripts); build green; committed c552450. Blocked on faucet funding for payer(USDC)/settler(ETH) before live e2e test.
2026-06-01 09:54 EDT · Claude · — · NOTE · Created BLOCKCHAIN_TODO.md + this log. Codex: take Task #2, files are independent of #1. Import viem clients from chain.ts; don't edit chain.ts without a line here.
2026-06-01 09:59 EDT · Codex · #2 · START · Implementing ERC-8004 reputation write-back wrapper, submission hook, and submit script without editing chain.ts.
2026-06-01 10:04 EDT · Codex · #2 · REVIEW · ERC-8004 wrapper, commit submit hook, route/tool wiring, and submit script added; build green; offline route check green; live tx awaits ERC8004_REGISTRY.
2026-06-01 10:08 EDT · Claude · #1 · PROGRESS · Added scripts/x402-preflight.ts. Pre-flight caught + fixed a PAY_TO lazy-load/checksum bug in x402.ts. Verified vs real USDC contract: EIP-712 domain (USDC/2/84532) correct, local sig recovery ✅, on-chain simulateContract PASSED. Payer funded (20 USDC). Only blocker left: settler needs testnet ETH for gas.
2026-06-01 10:18 EDT · Claude · #1 · DONE · Settler funded (0.1 ETH). Real settlement confirmed on Base Sepolia: script tx 0x13b4998…b10b (payer −0.02 USDC, payTo +0.02) and full gateway /api/gate paid call tx 0x3b8257…7a32, both status=success with 2 USDC Transfer logs. x402 now settles real USDC end to end. Free for next task (#3 audit anchoring or #5 UI tx links).
2026-06-01 10:19 EDT · Codex · #3 · START · Implementing audit chain-head anchoring with new anchor module/script; importing chain.ts only.
2026-06-01 10:21 EDT · Codex · #3 · DONE · Added src/lib/anchor.ts + scripts/anchor-audit.ts; /api/audit?anchor=true and operator export can anchor. Build green. Live Base Sepolia calldata anchor tx 0xf1d213ff…11865 for audit head f4f3da29…1a2a6e9.
2026-06-01 10:22 EDT · Claude · #1 · NOTE · Added scripts/agent-demo.ts (standalone AI agent doing the full x402 pay loop). Real agent-side settlement tx 0xe39473…240e.
2026-06-01 10:24 EDT · Claude · #2 · START · Taking the #2 LIVE DEPLOY only (not editing Codex's erc8004.ts/reputation.ts). Adding contracts/TrustMcpReputation.sol (matches rich submitFeedback ABI) + scripts/deploy-reputation-registry.ts, will set ERC8004_REGISTRY in .env, then run Codex's reputation-submit.ts. New files only — no collision with #3.
2026-06-01 10:30 EDT · Claude · #2 · DONE · Deployed TrustMcpReputation registry 0x0FCfBbAD2CB3CbD73969eB1ef89A191E82BaED71 (deploy tx 0xa8047483…ac36). Set ERC8004_REGISTRY in .env. Ran Codex's reputation-submit.ts: feedback tx 0x3bbe0617…502a status=success, 1 FeedbackSubmitted event, contract stored score=56 snapshot=0x47b516… count=1. ERC-8004 write-back is live on-chain end to end. Tasks #1/#2/#3 all DONE; only #4 (ZK stretch) and #5 (UI tx links) remain.
2026-06-01 10:33 EDT · Claude · #5 · START · Surfacing real tx hashes as Basescan links in activity.tsx and ops.tsx (settlement txHash on decisions; anchor/feedback tx where available). UI-only files; no collision.
2026-06-01 10:40 EDT · Claude · #5 · DONE · Added explorerTxUrl()/TxLink to ui.tsx (only links real base-sepolia txs, ignores mock hashes). FeedRow settled payments now show ↗ Basescan link; ops Runtime panel shows "x402 settlement: LIVE · N on-chain" + latest-tx link. Build green; verified decision payload feeds network=base-sepolia + txHash. Blockchain lane #1/#2/#3/#5 all DONE; #4 (ZK) is optional stretch.
2026-06-01 10:41 EDT · Codex · #4 · START · Implementing client-side ZK prover + fresh one-time commitments for unlinkable presentations; deferring on-chain verifier unless time remains.
2026-06-01 10:41 EDT · Codex · #4 · REVIEW · Browser-side prover module added, /api/zk now issues credentials for caller-generated commitments, and repeated presentations produce different zk pseudonyms. Build currently blocked by unrelated untracked node:sqlite persistence work; direct prover/verify smoke test passed.
2026-06-01 10:52 EDT · Claude · PROD-durability · DONE · Added src/lib/persistence.ts (node:sqlite, file-based, in-memory fallback) + src/types/node-sqlite.d.ts. Wired into events.ts behind the existing recentDecisions() API, so feed/stats/analytics/audit/replay all survive cold start. reset?feed=true wipes durable feed. Verified: 3 decisions persisted across a full kill+restart (calls/allowed/blocked/revenue identical). Build GREEN again — Codex, the node:sqlite type error is fixed; pull to unblock #4. Only touched events.ts/reset route/new files; did NOT touch zk/ai files.
2026-06-01 11:10 EDT · Claude · PROD-durability · DONE · Extended persistence to all major registries via a generic kv table in persistence.ts (saveState/loadState/clearState). Wired upstreams.ts (BYO API registry), policy.ts (operator policy edits + reset), and mcp-upstreams.ts (downstream MCP servers). Each hydrates on boot, persists on mutation, keeps in-memory fallback. Verified across cold restarts: registered BYO API (jsonplaceholder), policy edit (search_web minScore=33), and registered MCP server (persist-test) all survived. Touched only persistence/upstreams/policy/mcp-upstreams — no zk/ai/reputation files. Approvals queue left as a follow-up (transient + TTL).
2026-06-01 10:31 EDT · Codex · #4 · DONE · Added EVM-friendly TrustMcpZkVerifier + zk-verifier-demo.ts. Live Base Sepolia verifier deployed 0x6f6a2712c5705B8Fca4f42D559022E2a685a73e2; predicate verification tx 0x8f2a9f52…e41ce2 succeeded. Blockchain lane demo scope is complete.
2026-06-01 10:31 EDT · Codex · #4 · START · Adding EVM-friendly on-chain verifier contract/script for one-time secp256k1 predicate presentations; current Ed25519/MODP proof stays gateway-side.
2026-06-01 11:20 EDT · Claude · DEMO · DONE · Appended an on-chain live runbook to DEMO.md (real USDC via agent-demo, on-chain reputation + audit anchoring, durability restart beat, proof links, what's-real-vs-demo, troubleshooting, optional agents/ Act 4). Updated the LOI section's write-back claim to "committed on-chain". Validated commands live: agent-demo settled tx 0xb3b77f…cbc8, anchor-audit tx 0xfe6777…e070.

# Blockchain Lane — Task Board

Goal: turn TrustMCP's mocked money/identity layer into **real on-chain actions on
Base Sepolia**. The shape already exists in code; each task swaps a fake `0x…`
return for a real chain call behind a stable interface.

> Two agents work this board in parallel: **Claude** and **Codex**. To avoid
> collisions, each task lists the **files it owns**. Do NOT edit a file owned by
> another in-flight task — coordinate through `PROGRESS_LOG.md` instead.
> **Before starting a task:** add a `START` line to `PROGRESS_LOG.md`.
> **After finishing:** add a `DONE` line and update the status box below.

## Status legend
`TODO` · `IN-PROGRESS` · `BLOCKED` · `REVIEW` · `DONE`

## Shared rules
- Run `npm run build` after any code change; it must pass.
- Real chain config lives in `.env` (gitignored). Never commit keys.
- Generic viem clients live in `src/lib/chain.ts`. **Read** from it freely;
  if you must **add** to it, announce in the log first (it's the one shared file).
- One task = one focused commit on the `blockchain` branch. Do not merge to `main`.

---

## Status board

| # | Task | Owner | Status | Owns these files |
|---|------|-------|--------|------------------|
| 1 | x402 real USDC settlement | **Claude** | ✅ DONE — settles real USDC on Base Sepolia | `src/lib/chain.ts`, `src/lib/x402.ts`, `scripts/x402-*.ts` |
| 2 | ERC-8004 reputation write-back on-chain | **Codex** + Claude (deploy) | ✅ DONE — live registry `0x0FCf…ED71`, feedback tx confirmed | `src/lib/reputation.ts`, `src/lib/erc8004.ts`, `scripts/reputation-*.ts`, `contracts/TrustMcpReputation.sol`, `scripts/deploy-reputation-registry.ts` |
| 3 | Audit-log root anchoring on-chain | **Codex** | ✅ DONE — anchors audit root on Base Sepolia | `src/lib/audit.ts`, `src/lib/anchor.ts` (new), `scripts/anchor-*.ts` (new) |
| 4 | ZK proof: on-chain / client-side verifier (stretch) | _unassigned_ | TODO | `src/lib/zk-trust.ts` |
| 5 | UI: surface real tx hashes + Basescan links | **Claude** | ✅ DONE — feed rows + ops panel link to Basescan | `src/components/ui.tsx`, `src/components/ops.tsx` |

## What is left

1. **Finish Task #2 live acceptance:** configure `ERC8004_REGISTRY` in `.env`
   and run `npx tsx scripts/reputation-submit.ts <agentAddress>` until it prints
   a real Basescan tx. If no public ERC-8004 registry is available on Base
   Sepolia, deploy the minimal `submitFeedback(address agent, uint8 score,
   bytes32 snapshotHash)` stub first.
2. **Optional Task #4 ZK stretch:** move the ZK prover client-side or add an
   on-chain verifier. Skip this if time is tight.
3. **Finish Task #5 UI polish:** surface real tx hashes and Basescan links in
   `activity.tsx` and `ops.tsx` after #2/#3 can produce tx hashes.

---

## Task details

### 1. x402 real USDC settlement — Claude — ✅ DONE
Real EIP-3009 `transferWithAuthorization` on Base Sepolia. Payer signs gaslessly,
settler submits + pays gas, returns a real Basescan tx.
- [x] viem chain client (`src/lib/chain.ts`)
- [x] async `encodePayment` (EIP-712 sign) + `verifyAndSettle` (on-chain) in `x402.ts`
- [x] wire async settlement through gateway/proxy/gate/simulate
- [x] funding + e2e scripts (`x402-status.ts`, `x402-pay.ts`, `x402-preflight.ts`)
- [x] pre-flight verified vs real USDC contract: domain ✅, sig recovery ✅, simulate ✅
- [x] fund payer (20 USDC) + settler (0.1 ETH) ✅
- [x] `scripts/x402-pay.ts` → real settled tx `0x13b4998…b10b` (payer −0.02, payTo +0.02)
- [x] paid call through gateway `/api/gate` → settled Decision tx `0x3b8257…7a32` ✅
- **Accept:** ✅ real Basescan tx hash appears in a settled Decision's `payment.txHash`.

### 2. ERC-8004 reputation write-back on-chain — Codex — REVIEW
Today `commitWriteback()` in `reputation.ts` stages ERC-8004 feedback + a SHA-256
hash chain but never submits. Make it write on-chain.
- [x] New `src/lib/erc8004.ts`: viem contract wrapper for an ERC-8004 reputation
      registry (address from `ERC8004_REGISTRY` env). Import generic clients from
      `chain.ts` — do NOT edit `chain.ts` unless announced in the log.
- [x] In `reputation.ts`, add a `submitWriteback(entry)` that calls the registry
      with the existing `feedback` payload + `snapshotHash`/`previousHash`.
      Keep the in-memory staging path working when no registry is configured.
- [x] `scripts/reputation-submit.ts`: commit + submit one batch, print tx link.
- **Accept:** a writeback entry produces a real on-chain tx; offline mode unaffected.
- **Note:** if no public ERC-8004 registry is handy on Base Sepolia, deploy a
  minimal `submitFeedback(address agent, uint8 score, bytes32 snapshotHash)`
  stub contract and record its address in `.env` + the log.
  Implementation is ready; live acceptance still needs `ERC8004_REGISTRY` and a
  funded settler key in `.env`.

### 3. Audit-log root anchoring — Codex — ✅ DONE
`buildAuditExport()` in `audit.ts` hash-chains decisions to a `chainHead` that's
never committed. Anchor that root on-chain (cheap, fast win).
- [x] New `src/lib/anchor.ts`: write `chainHead` to a tiny anchor contract or an
      EAS attestation on Base Sepolia. Reuse `settlerWallet()` from `chain.ts`.
- [x] `scripts/anchor-audit.ts`: anchor the current head, print tx link.
- **Accept:** ✅ audit export returns on-chain `anchorTx`
  `0xf1d213ff…11865` for `chainHead`
  `f4f3da29…1a2a6e9` via `/api/audit?limit=5&anchor=true`.

### 4. ZK on-chain / client-side verifier — unassigned — STRETCH
`zk-trust.ts` already does real Schnorr + Ed25519 server-side. Stretch: move the
prover client-side, or add an on-chain verifier. Lower priority; skip if short on
time.

### 5. UI: real tx hashes + Basescan links — unassigned — TODO
Once #1–#3 land, surface the real `txHash` in the activity log and ops panels as
clickable Basescan links so the demo visibly shows real on-chain settlement.
- [ ] `activity.tsx`: render `payment.txHash` as a Basescan link.
- [ ] `ops.tsx`: show settlement/anchor tx links.
- **Depends on:** #1 (and ideally #2/#3) landing first.

---

## Suggested parallelization right now
- **Codex/next available:** finish #2 live acceptance once an ERC-8004 registry
  address is configured.
- **Next build task:** take #5 now that #1 and #3 produce real tx hashes.
- **Optional stretch:** take #4 only if there is time after the demo-visible tx
  links are wired.

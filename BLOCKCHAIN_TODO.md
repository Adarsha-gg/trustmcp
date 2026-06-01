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
| 4 | ZK proof: on-chain / client-side verifier (stretch) | **Codex** | REVIEW — client-side prover + unlinkable presentations built | `src/lib/zk-trust.ts`, `src/lib/zk-client.ts`, `src/app/api/zk/route.ts`, `src/components/zk-panel.tsx` |
| 5 | UI: surface real tx hashes + Basescan links | **Claude** | ✅ DONE — feed rows + ops panel link to Basescan | `src/components/ui.tsx`, `src/components/ops.tsx` |

## What is left

1. **Optional Task #4 final step:** add an on-chain verifier only if the demo
   needs a contract-facing proof story. Client-side proving and unlinkable
   one-time presentations are built.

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

### 2. ERC-8004 reputation write-back on-chain — Codex + Claude — ✅ DONE
Today `commitWriteback()` in `reputation.ts` stages ERC-8004 feedback + a SHA-256
hash chain but never submits. Make it write on-chain.
- [x] New `src/lib/erc8004.ts`: viem contract wrapper for an ERC-8004 reputation
      registry (address from `ERC8004_REGISTRY` env). Import generic clients from
      `chain.ts` — do NOT edit `chain.ts` unless announced in the log.
- [x] In `reputation.ts`, add a `submitWriteback(entry)` that calls the registry
      with the existing `feedback` payload + `snapshotHash`/`previousHash`.
      Keep the in-memory staging path working when no registry is configured.
- [x] `scripts/reputation-submit.ts`: commit + submit one batch, print tx link.
- [x] `contracts/TrustMcpReputation.sol` + `scripts/deploy-reputation-registry.ts`:
      deploy a Base Sepolia registry compatible with the rich `submitFeedback`
      ABI.
- **Accept:** ✅ writeback entry produced feedback tx `0x3bbe0617…502a` against
  registry `0x0FCfBbAD2CB3CbD73969eB1ef89A191E82BaED71`; offline mode
  unaffected.
- **Note:** if no public ERC-8004 registry is handy on Base Sepolia, deploy a
  minimal `submitFeedback(address agent, uint8 score, bytes32 snapshotHash)`
  stub contract and record its address in `.env` + the log.

### 3. Audit-log root anchoring — Codex — ✅ DONE
`buildAuditExport()` in `audit.ts` hash-chains decisions to a `chainHead` that's
never committed. Anchor that root on-chain (cheap, fast win).
- [x] New `src/lib/anchor.ts`: write `chainHead` to a tiny anchor contract or an
      EAS attestation on Base Sepolia. Reuse `settlerWallet()` from `chain.ts`.
- [x] `scripts/anchor-audit.ts`: anchor the current head, print tx link.
- **Accept:** ✅ audit export returns on-chain `anchorTx`
  `0xf1d213ff…11865` for `chainHead`
  `f4f3da29…1a2a6e9` via `/api/audit?limit=5&anchor=true`.

### 4. ZK on-chain / client-side verifier — Codex — REVIEW
`zk-trust.ts` already does real Schnorr + Ed25519 server-side. Stretch: move the
prover client-side, add unlinkable presentations, or add an on-chain verifier.
- [x] Move proving client-side: `/api/zk` now issues a credential for a
      caller-generated commitment; the browser generates the Schnorr proof.
- [x] Add practical unlinkability: each generated proof uses a fresh one-time
      presentation key, so the gateway sees a different `zk:` pseudonym each
      time.
- [ ] On-chain verifier: still optional. Current Ed25519 credential + 2048-bit
      MODP Schnorr flow is not Solidity-friendly; use a SNARK-friendly circuit
      or switch to secp256k1/EVM precompile-friendly primitives if this becomes
      necessary.

### 5. UI: real tx hashes + Basescan links — Claude — ✅ DONE
Once #1–#3 land, surface the real `txHash` in the activity log and ops panels as
clickable Basescan links so the demo visibly shows real on-chain settlement.
- [x] `ui.tsx`: add `explorerTxUrl()` + `TxLink`, guarded to real
      `base-sepolia` tx hashes only.
- [x] `activity.tsx` / feed rows: render settled `payment.txHash` as a Basescan
      link.
- [x] `ops.tsx`: show live x402 settlement count and latest tx link.
- **Accept:** ✅ dashboard surfaces real Basescan links for live settlement
  decisions.

---

## Suggested parallelization right now
- **Only remaining blockchain-lane work:** optional #4 ZK stretch.
- **Recommended next ZK step:** skip on-chain verifier for demo unless required;
  if required, first choose the verifier primitive/circuit instead of porting
  the current Node-oriented proof directly to Solidity.

# Merge Plan — `agentic-engineering` × blockchain work

Status: **PREPARED, NOT EXECUTED.** This documents how to land the AI-engineering
branch alongside the blockchain branch with the least pain. Update the branch name
below once the blockchain work is pushed.

## TL;DR

- **Textual conflict surface ≈ zero.** The entire `agentic-engineering` branch is
  additive and lives in **`agents/`** (19 files, ~2277 insertions). It touches **no
  `src/` file**. The blockchain work is expected entirely in `src/` + `package.json`.
  Different directories → git will merge them cleanly.
- **The real risk is a *semantic* seam, not a merge conflict** (see §2). The Python
  layer talks to the gateway over HTTP and depends on two contracts the blockchain
  work is likely to change: the `/api/mcp` response shape and **x402 settlement**.

## 1. Current state (as of this writing)

- `origin/main` == merge-base `1cb15d4` (team-onboarding PR #13). Main has no new
  `src/` work yet.
- `agentic-engineering` is strictly ahead of main, additive, `agents/`-only.
- Blockchain branch: **NOT on origin yet** — get its name and push it before the
  trial merge below. Likely touches: `src/lib/x402.ts` (on-chain settlement),
  `src/lib/reputation.ts` (ERC-8004 write-back), `src/lib/trust.ts`,
  `src/lib/operator.ts`, new `src/lib/chain*.ts` / API routes, and `package.json`
  (web3 deps — viem/ethers/wagmi).

## 2. Semantic seam — the thing to actually verify after merge

The Python layer (`agents/`) is a gateway *client*. It does NOT import `src/`, so
nothing breaks at build time — but two runtime contracts matter:

1. **x402 mock settlement.** `agents/trustmcp_agents/gateway.py:_encode_payment`
   sends a base64 mock `x-payment` header that today's
   `src/lib/x402.ts:verifyAndSettle` accepts (amount + freshness check only). If the
   blockchain work replaces that with **real on-chain settlement**, `auto_pay=True`
   will start failing with 402 — breaking `demo_traffic` paid calls and the
   `atlas-market`/`atlas-records` agent steps.
   - **Mitigation:** keep a mock/simulated settlement path behind an env flag
     (e.g. `X402_SETTLEMENT=mock|onchain`) so the demo + evals stay green, OR run
     those flows with `auto_pay=False`. Coordinate this flag with the teammate.
2. **`/api/mcp` response shape.** `gateway.py:_parse` reads exactly:
   `result.content[0].text` → JSON with `allowed`, `tier`, `price`, `payment`,
   `result`; on denial `decision.blockedBy/tier/score/price/reasons`, plus
   `paymentRequired.accepts[0].maxAmountRequired`. If blockchain changes these field
   names or nesting, `_parse` silently mis-parses (no crash, wrong dashboard data).
   - **Mitigation:** if the contract changes, update `_parse` + re-run
     `uv run trustmcp-evals` (it asserts the exact decision categories).
3. **Trust source.** Evals run with `VALIRON_MODE=mock` for deterministic scores. If
   blockchain reads trust on-chain, keep `mock` working for the eval/demo path.

## 3. Shared files to watch (the only places git could actually conflict)

| File | Risk | Note |
| --- | --- | --- |
| `package.json` / `package-lock.json` | Med | Blockchain adds web3 deps; I did not commit any change here. Take theirs + `npm install`. |
| `README.md` / `ARCHITECTURE.md` (root) | Low | If both edit. My docs are under `agents/`. |
| `src/lib/*` | **None from me** | I changed nothing in `src/`. |

## 4. Recommended sequence

**Option A (recommended): land AI layer first, blockchain rebases onto it.**
1. Open PR `agentic-engineering → main` now (it's clean/additive, low risk).
2. Merge it. Main now has `agents/` + dashboards.
3. Blockchain branch rebases on updated main (only `src/` + deps → no conflict with
   `agents/`), then merges.
4. Run the post-merge verification (§5).

**Option B: parallel PRs into main.** Both PR into main independently; merge order
doesn't matter because the file sets are disjoint. Resolve `package.json` once.

**Option C: integration branch.** Cut `integration/demo`, merge both into it, run §5,
then fast-forward main. Safest if the blockchain work is large/unstable.

## 5. Post-merge verification (run after the merge, before the demo)

```bash
# 1. Gateway still builds with blockchain changes
npm run build

# 2. Start gateway (mock trust for determinism)
VALIRON_MODE=mock npm run dev      # add X402_SETTLEMENT=mock if that flag lands

# 3. Decision contract intact? (asserts exact block categories)
cd agents && uv run trustmcp-evals          # expect 16/16

# 4. Real agent + telemetry still flow
uv run trustmcp-agent --scenario hijacked   # injection -> guardrail
uv run python -m trustmcp_agents.demo_traffic --rounds 3
```
If (3) fails on `payment-required` cases → x402 settlement changed; see §2.1.
If (3) fails on parse/None → response shape changed; update `gateway.py:_parse`.

## 6. Trial merge (run the moment the blockchain branch is pushed — non-destructive)

```bash
git fetch origin
# Preview conflicts WITHOUT touching the working tree (git >= 2.38):
git merge-tree --write-tree agentic-engineering origin/<blockchain-branch>
# or a throwaway worktree trial:
git worktree add /tmp/merge-test agentic-engineering
cd /tmp/merge-test && git merge --no-commit --no-ff origin/<blockchain-branch>
git diff --name-only --diff-filter=U     # list any real conflicts
git merge --abort && cd - && git worktree remove /tmp/merge-test
```

## 7. Open question for the team

- **Where is the blockchain branch?** Push it (or share the name) so the §6 trial
  merge can run for real.
- **Is x402 going real on-chain for the demo, or staying mock?** This decides whether
  `auto_pay` flows need the `X402_SETTLEMENT=mock` escape hatch.

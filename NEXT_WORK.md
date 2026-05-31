# TrustMCP Next Work

Last updated: 2026-05-31.

This is the handoff file for keeping future agent sessions cheap and focused.
Start with `ARCHITECTURE.md`, then this file, then only the targeted source files
for the task.

## Current Open PR Stack

Open draft PRs currently visible on GitHub:

| PR | Branch | Base | Purpose |
| --- | --- | --- | --- |
| #5 | `codex/policy-replay-lab` | `feat/runtime-enforcement-suite` | Replay recorded decisions against edited policy. |
| #6 | `codex/tier-quotas` | `feat/runtime-enforcement-suite` | Per-tier quota and Retry-After behavior. |
| #7 | `codex/checked-in-policy` | `feat/runtime-enforcement-suite` | Seed policy from checked-in config. |
| #8 | `codex/audit-export` | `feat/runtime-enforcement-suite` | Tamper-evident audit export. |
| #9 | `codex/spend-analytics` | `feat/runtime-enforcement-suite` | Spend analytics reporting. |
| #10 | `codex/anomaly-scoring` | `feat/runtime-enforcement-suite` | Anomaly scoring report. |

If continuing one of these, check out that branch and inspect its diff before
editing. If making generally useful docs or mainline fixes, branch from `main`.

## Best Next Increments

1. Merge or close the existing stacked runtime PRs before starting another stacked
   feature against `feat/runtime-enforcement-suite`.
2. Productize durability: choose a storage backend and persist decisions,
   policies, upstream registries, approvals, onboarding sessions, and reputation
   write-back without breaking the in-memory demo path.
3. Replace mock x402 settlement with a real facilitator adapter behind the
   existing `src/lib/x402.ts` interface.
4. Upgrade downstream MCP passthrough toward Streamable HTTP/session management
   and auth pass-through.
5. Add an SDK or middleware package only after the gateway contract is stable.

## Efficient Agent Workflow

- One chat should target one PR.
- Read `AGENTS.md`, `ARCHITECTURE.md`, `NEXT_WORK.md`, and `DECISIONS.md` first.
- Use the architecture index to pick 2-5 files; avoid repo-wide reads unless the
  task truly spans the system.
- Before editing Next.js routes or app behavior, read the matching docs under
  `node_modules/next/dist/docs/`.
- After editing, run `npm run build` for code changes and a targeted runtime check
  for the changed route/tool.
- Stop after opening the PR and reporting validation. Do not keep mining for more
  unrelated work in the same chat.

## Branching Guidance

- Use `main` as the base for docs, small fixes, and features that do not depend on
  the runtime stack.
- Use `feat/runtime-enforcement-suite` only for follow-ups that depend on that
  stack.
- Do not retarget stacked PRs casually; verify branch ancestry first.

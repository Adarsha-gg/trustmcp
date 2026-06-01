# Go-Public Checklist — TrustMCP (PoC Fest)

Ordered, copy-pasteable runbook to take TrustMCP from private to public,
deployed, and demo-ready for the hackathon.

**Everything below marked `RUN THESE YOURSELF` is for the human operator to run.
This checklist was prepared (audited + drafted) but NONE of the outward/
irreversible steps (make repo public, push, deploy) have been executed.**

Hackathon rule reminders:

- Repo must be **PUBLIC**.
- Only code built **on/after 2026-05-18** is eligible.
- Project must be **DEPLOYED + demo-ready**.

---

## Step 0 — Audit results summary (already done in prep)

| Check                         | Verdict                                                                 |
| ----------------------------- | ----------------------------------------------------------------------- |
| Secret scan (full history)    | **CLEAN** — no API keys/tokens/private keys/`.env` files found.         |
| Secret scan (working tree)    | **CLEAN** — no secret patterns; `.env*`, `*.pem`, `.cursor/mcp.json` are gitignored. |
| Provenance (first commit)     | **PASS** — first commit `2026-05-29`, after the `2026-05-18` cutoff.    |
| Build (`npm run build`)       | **PASS** — TypeScript + static + all API routes compiled.               |

Because the secret scan is clean, **Step 1 (history scrub) is NOT needed** for
this repo. It is included below only as a contingency if a future scan finds a
hit.

---

## Step 1 — Secret scrub (CONTINGENCY ONLY — skip if audit is clean)

> Only run if a secret scan finds a committed secret. The current audit is
> clean, so normally **skip this entire step.**

First, re-confirm the scan (read-only):

```bash
# RUN THIS YOURSELF (read-only re-scan)
git log --all -p | grep -nE \
  'AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{16,}|pylf_v[12]_[A-Za-z0-9]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}'
# No output = clean. If clean, skip the rest of Step 1.
```

If (and only if) a hit is found, scrub it BEFORE making the repo public.
Rotate the leaked credential first, then rewrite history with one of:

```bash
# RUN THESE YOURSELF — destructive history rewrite. Back up the repo first.

# Option A: git-filter-repo (recommended)
#   pip install git-filter-repo
git filter-repo --invert-paths --path PATH/TO/LEAKED_FILE        # remove a file
# or replace a string everywhere:
#   echo 'LEAKED_SECRET==>REDACTED' > replacements.txt
#   git filter-repo --replace-text replacements.txt

# Option B: BFG Repo-Cleaner
#   bfg --delete-files LEAKED_FILE.env
#   bfg --replace-text replacements.txt
git reflog expire --expire=now --all && git gc --prune=now --aggressive

# Then force-push the rewritten history:
git push --force --all && git push --force --tags
```

> NOTE: the prep agent did NOT run any of these — history is untouched.

---

## Step 2 — Confirm provenance (eligibility)

The earliest commit is **2026-05-29**, comfortably after the **2026-05-18**
cutoff. Verify yourself:

```bash
# RUN THIS YOURSELF
git log --reverse --format='%ci %h %s' | head -1
# Expect: 2026-05-29 ... Initial commit: TrustMCP ...
```

Document provenance in the README so judges can verify at a glance. Suggested
README snippet:

```markdown
## Provenance
Built for PoC Fest. First commit 2026-05-29; all work is on/after the
2026-05-18 eligibility date. See `git log --reverse` for the full timeline.
```

---

## Step 3 — Final pre-public sanity (local)

```bash
# RUN THESE YOURSELF
git status                       # working tree clean / expected files only
git ls-files | grep -iE '\.env|\.pem|mcp\.json'   # expect: no secret files tracked
npm install && npm run build     # expect: build succeeds
```

---

## Step 4 — Make the repo PUBLIC

> Irreversible-ish (history becomes visible). Do this only AFTER Steps 1–3 pass.

```bash
# RUN THIS YOURSELF
gh repo edit Adarsha-gg/trustmcp --visibility public --accept-visibility-change-consequences
```

(If your `gh` version rejects the consent flag, use:
`gh repo edit Adarsha-gg/trustmcp --visibility public`.)

Verify:

```bash
# RUN THIS YOURSELF
gh repo view Adarsha-gg/trustmcp --json visibility
```

---

## Step 5 — Deploy to Vercel

Follow `DEPLOY.md` for the full walkthrough. Short version:

1. Import `Adarsha-gg/trustmcp` at <https://vercel.com/new> (Next.js
   auto-detected).
2. Set env vars in the Vercel wizard (names + defaults in `DEPLOY.md` §3).
   Minimum recommended for a public demo: `TRUSTMCP_OPERATOR_TOKEN` so the
   operator control plane is not open.
3. Click **Deploy** (or, yourself: `vercel --prod`).

> The prep agent did NOT deploy. Run the deploy yourself.

---

## Step 6 — Smoke-test the live deploy

```bash
# RUN THESE YOURSELF — replace HOST with your Vercel URL
HOST="https://<your-deploy>.vercel.app"

curl -s "$HOST/api/catalog" | head
curl -s -X POST "$HOST/api/mcp" -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
curl -i "$HOST/api/gateway/weather/v1/forecast?latitude=37.77&longitude=-122.42&current=temperature_2m" \
  -H "x-agent-id: aaa-trusted-agent"
```

Expected: `/api/catalog` 200 JSON, `/api/mcp` returns a JSON-RPC tool list,
gateway returns a forwarded 200 or a typed `application/problem+json` denial.

---

## Step 7 — Pre-warm right before the demo (cold-start caveat)

State is in-memory and resets on cold start (see `DEPLOY.md` §5). ~30 seconds
before presenting:

```bash
# RUN THESE YOURSELF
curl -s "$HOST/api/catalog" >/dev/null
curl -s -X POST "$HOST/api/mcp" -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' >/dev/null
# Optional clean slate between dry-runs:
curl -s -X POST "$HOST/api/reset" >/dev/null
```

Keep the demo in one continuous session; avoid long idle gaps.

---

## Done-when

- [ ] Secret scan clean (Step 0/1)
- [ ] Provenance confirmed + documented in README (Step 2)
- [ ] Local build passes (Step 3)
- [ ] Repo is public (Step 4)
- [ ] Vercel deploy live (Step 5)
- [ ] Live smoke-test passes (Step 6)
- [ ] Instance pre-warmed before the demo (Step 7)

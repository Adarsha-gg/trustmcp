<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Repo Context Index

Before doing broad work, read these files in this order:

1. `ARCHITECTURE.md` - product shape, runtime flows, and the file map.
2. `NEXT_WORK.md` - current handoff, open PR stack, and recommended next increments.
3. `DECISIONS.md` - decisions that should not be rediscovered or casually reversed.
4. `ROADMAP.md` - product backlog and shipped feature list.

Use the index to choose targeted files instead of scanning the whole repo. For most
tasks, read only the route, library module, and component named by the index, then
run focused checks.

## Working Rules

- Keep each change to one focused PR unless the user explicitly asks for a larger
  batch.
- Preserve user work and unrelated branches; do not revert changes you did not make.
- For Next.js route, app, cache, or runtime changes, read the matching guide in
  `node_modules/next/dist/docs/` before editing code.
- For code changes, run `npm run build` and at least one targeted curl or MCP check
  that exercises the changed path.
- For docs-only changes, run `git diff --check`; `npm run build` is optional unless
  links or generated content affect the app.

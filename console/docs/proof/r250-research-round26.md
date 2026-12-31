# R250 — research round 26 and next-stage plan

Date: 2026-12-19. Starting base: `main` at `481fe10c` (after R245 OAuth
conformance and R249 site OAuth conformance block). Version stays 0.1.72
(console) and 0.2.0 (standalone package); 399 tools in 53 groups, 88 test
suites, 7 client profiles, 20 hosts, 8 themes, 6 languages. No application
code, tool, view, version, gate threshold, ranking, frozen set, limit,
dependency or CHANGELOG entry changed.

## What changed

- `console/docs/research/round26-2026-12.md` — new research report (the brief
  is in Polish; the report is in English like rounds 24 and 25):
  1. what the repo has now at `481fe10c`, with file evidence, including R225,
     R239, R240, R241, R242, R244, R245, R246, R247 and R249; R243, R235 and
     R248 are in flight and not on `origin/main` at that commit;
  2. market and spec state checked on 2026-12-19: MCP 2026-07-28 and the
     2027-03-30 release with a mid-January 2027 soft freeze, open drafts
     (SEP-3570 tasks in core, SEP-3405 conformance-driven SDK tiers, SEP-3498,
     SEP-2778, SEP-3149, progressive-disclosure `groups/list`), merged changes
     (CIMD draft-03, `_meta` restoration, SEP-2792, SEP-3371), official
     extension matrix update of 2026-12-19, host changes of 14–18 December
     (Claude Code 2.1.349 events beta and 2.1.352 per-parameter rules, Claude
     Enterprise MCP tunnels GA, GitHub Copilot app MCP Apps preview, Google
     Workspace Studio approvals, Cloudflare portals Skills and Events),
     registry counts around 96,000–99,000 records, competitor releases
     (ContextForge v1.1.3, Bifrost HTTP v2.9.2, Obot v0.29.1), December
     security incidents (mcp-atlassian, Okta, Kiro Crew, Loom for AWS, Agenta,
     CopilotKit, reference servers), and the tool-tax and cost evidence
     (Setta, Last9, arXiv 2611.19123 and 2612.11850, Baseten, Snowflake,
     harness benchmarks);
  3. gaps G12–G21 with priorities and repo evidence;
  4. tasks T50–T57 that need no decision, then T40–T47 carried from Round 25
     and new T58/T59 with decisions; new decisions D14–D18 with
     recommendations, each with goal, files, test, acceptance and blocking
     decision;
  5. KPI baselines, out of scope and sources.
- `console/docs/proof/r250-research-round26.md` — this proof.

No CHANGELOG entry (per the R250 brief), no version bump, no `npm publish`,
no tags, no product code.

## Checks

- `git fetch origin main` and `git pull --rebase origin main` — local `main`
  is at `481fe10c`, equal to `origin/main` before this report was written.
  R245 (`49041fb2`) and R249 (`3147bc42`) are the latest content commits on
  `origin/main`; no commit for R243, R235 or R248 was found there.
- Live checks on 2026-12-19: `https://your-server.example/api/health` → HTTP 200,
  `{"ok":true,...,"version":"0.1.72"}`; `https://mcp-aio.freebuff.site/` →
  HTTP 200; `https://your-server.example/server-card` → HTTP 200;
  `https://your-server.example/.well-known/ai-catalog.json` → HTTP 200;
  `npm view agent-env-mcp-server version` → 404.
- GitHub check-runs on `481fe10c` (`/commits/481fe10c/check-runs`): 5 runs
  read, 4 success (`Container image`, `Composite action`, `npm tarball`,
  `Page against the repository`), 1 in progress (`Scores against the budget`),
  0 failures.
- Repo evidence read: `src/facts.ts`, `console/docs/research/round25-2026-12.md`,
  `console/docs/roadmap-2026-12-next.md`, `console/docs/oauth-conformance.md`,
  `console/docs/context-optimizer.md`, `console/docs/tool-discovery.md`,
  `console/docs/proof/r240-release-readiness.md`,
  `console/docs/proof/r242-t34-grafana-pack.md`,
  `console/docs/proof/r245-t33-oauth-conformance.md`,
  `console/docs/proof/r225-context-optimizer.md`,
  `console/docs/proof/r237-research-round25.md`,
  `console/docs/proof/r246-t35-install-smoke.md`,
  `console/docs/proof/r247-t36-host-matrix-freshness.md`,
  `console/docs/proof/r242-t34-grafana-pack.md`; checked that
  `events-extension.ts` already emits `title` for event types, that
  `host-matrix.ts` has a single global `HOST_MATRIX_CHECKED` and per-row
  `protocolNote` only, that `console/tests` has no official conformance
  harness, and that `server-card.test.ts` covers the AI Catalog endpoint.
- `git show --stat HEAD` and `git log --oneline origin/main` were read for
  commit evidence; no source file was edited.
- Docs gate after adding this report and proof:
  `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (links, anchors
  and numeric claims pass).
- Facts after rebase: `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0
  (`0.1.72 with 399 tools in 53 groups, 88 test suites, 7 client profiles
  (local checkout)`).
- No full test suite was run for R250: only documentation changed.

## Files

- Added: `console/docs/research/round26-2026-12.md`.
- Added (gitignored, staged with `git add -f`):
  `console/docs/proof/r250-research-round26.md`.
- Not changed: code, tests, site, package files, `CHANGELOG.md`, workflows,
  host matrix, frozen sets, thresholds, rankings.

## CI after push

The report and this proof are committed together and pushed to `main` with
rebase. A CI run starts on the new commit; the documentation-only change does
not alter any runtime, test or site result. The CI state recorded in the
report is that of `481fe10c` before this commit.

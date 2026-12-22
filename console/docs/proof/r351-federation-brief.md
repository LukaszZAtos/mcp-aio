# R351 / T109 — Federation decision brief proof

Date: 2026-12-20. Base branch `main`; work is rebased on `origin/main`
`c2312f56` before the final commit (this includes R344 / T111). No
implementation, no version bump (0.1.72), no publish, no tag, no force push,
no new dependency or MCP tool; 390 tools in 52 groups, 88 suites and 7 client
profiles stay unchanged.

## What was made

- Added the decision brief
  [`console/docs/research/federation-brief.md`](../research/federation-brief.md):
  upstream model (`POST /upstream`, `GET /upstream`, `DELETE /upstream/:id`,
  `POST /upstream/:id/probe`), `name__` prefix and `name__2` collisions,
  `probing`/`ready`/`degraded`/`disabled` lifecycle, SSRF and untrusted-content
  controls, KPI and context-cost limits, paths A and B, the six-task plan and
  the risks/do-not list.
- Linked the brief from the docs index in `console/docs/README.md`.
- Updated T109 in `console/docs/continuous-improvement-tasks.json` to link the
  brief and record R351 (`alsoR`), and added the path A plan as six separate
  planned tasks in round 34: R352/T112 (store and API), R353/T113 (SSRF probe),
  R354/T114 (names and collisions), R355/T115 (gateway discovery), R356/T116
  (calls and response boundary), R357/T117 (context-cost guard). Each task
  carries gates and tests. No implementation started. Upstream R344 already
  owns T111, so the plan uses T112–T117.
- Recommendation: **path A first** (one owner, secrets in server environment
  variables, no per-user OAuth). Path B waits for D36. The plan has **six
  tasks**. Lukasz is asked to approve path A and the six tasks; D36 stays open
  for path B.

## Links

- Brief: [`console/docs/research/federation-brief.md`](../research/federation-brief.md)
- Docs index: `console/docs/README.md`
- Tasks: `console/docs/continuous-improvement-tasks.json` (T109; round 34
  R352–R357 / T112–T117)
- Related: [R349 decision brief](r349-federation-decision.md),
  [round 33 research](../research/round33-2026-12.md),
  [context cost model](../context-cost-model.md)

## Gates

Commands run on the final tree from the repository root unless a `cd` is
shown:

| Gate | Command | Result |
| --- | --- | --- |
| Console tests | `cd console && npm test` | pass (exit 0; full suite and evals; 88 suites stay 88; run with the same R351 docs/tasks changes on base `d83e35e8`) |
| Console lint | `cd console && npm run lint` | pass (exit 0; `tsc --noEmit`) |
| Docs check | `cd agent-env-mcp-server && npm run verify:docs` | pass (exit 0; 29 files, 171 links, 59 anchors, 27 numbers, 390 tools in 52 groups) |
| Facts check | `npm run check:facts` | pass (exit 0; 0.1.72 with 390 tools in 52 groups, 88 test suites, 7 client profiles) |
| Generated check | `cd console && npm run verify:generated` | pass (exit 0; 6/6 artifacts fresh on base `c2312f56`) |
| Whitespace | `git diff --check` | clean (exit 0) |

No code, test, workflow, dependency, threshold, frozen set or generated site
data changed. Only this brief, the docs index row, the task table and this
proof are added or edited. The quick gates (docs, facts, lint, generated) were
rerun on base `c2312f56`; the full test suite ran on base `d83e35e8` with the
same R351 files before the final upstream rebase.

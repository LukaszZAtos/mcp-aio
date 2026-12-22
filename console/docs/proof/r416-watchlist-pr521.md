# R416 / T144 proof — Events conformance PR #521 watch row

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`. Base at start:
`d5c72bce`. No version bump, publish, tag or force push. 88 suites, 391 tools
in 52 groups, 20 hosts, host ids and setup defaults stay unchanged.

## What shipped

- `console/docs/mcp-conformance-watchlist.md`: adds one related watched pull
  request table row for conformance PR #521, separate from the 36 SEP-3371
  requirement rows, with title, SEP-3415 Events requirement, state, updated
  date and link.
- `console/docs/mcp-conformance-watchlist.json`: adds `relatedPullRequests`
  with one row for PR #521 (`number: 521`, real title, URL, updated date
  `2026-12-17`, SEP-3415 Events requirement, state open, not in pinned
  baseline, live suite manual, no workflow job, source links).
- `console/scripts/mcp-conformance-watchlist.mts`: parser/checker now validates
  the related PR row: exactly one PR #521 row, URL
  `https://github.com/modelcontextprotocol/conformance/pull/521`, real title
  `feat(sep-3415): Conformance suite for triggers and events`, updated date
  `2026-12-17`, `sep: 3415`, areas include `events`, requirement names SEP-3415
  and Events, not in the pinned baseline, live suite manual, no workflow job,
  source links the PR, and the markdown table row contains the title, URL and
  date. Existing 36-requirement and one-entry 0.2.0 baseline checks stay.
- `console/tests/transport-conformance.test.ts` section 12c: deterministic
  offline assertions for the PR #521 row and doc table match, one-entry 0.2.0
  baseline, and parser rejection of a wrong updated date and a missing row.
  Existing suite only; 88 suites stay 88. No network in the tests.
- `console/docs/continuous-improvement-tasks.json`: T144 / R416 marked
  `landed`, round 37 landed count 3 -> 4, notes updated.
- `console/CHANGELOG.md`: R416 / T144 line under `## Unreleased`.

## PR #521 source read (2026-12-21)

- PR page: https://github.com/modelcontextprotocol/conformance/pull/521
- Real title: `feat(sep-3415): Conformance suite for triggers and events`
- Author: panyam. State: open, not merged. Repository:
  `modelcontextprotocol/conformance`, PR #521.
- Requirement: Events conformance suite for SEP-3415 (MCP Events) — a
  requirement-traceability YAML and five server scenarios (`events-discovery`,
  `events-poll`, `events-push`, `events-webhook`, `events-webhook-delivery`)
  that score an implementation against the Events extension and include
  negative controls.
- Updated date recorded and pinned: **2026-12-17**, as specified in the
  round-37 T144 / R416 queue row and task tests. The GitHub API read on
  2026-12-21 reported `updated_at: 2026-12-20T13:45:34Z` and `state: open`
  (`merged_at: null`); the watchlist keeps the requested pinned date
  2026-12-17 for the T144 check.

## What the parser check pins

1. One related watch row for PR #521 exists and is not counted in the 36
   SEP-3371 requirements (counts stay 36 / 19 / 11 / 6, watched 36, resolved 0).
2. The row has the real PR title, exact link, SEP-3415 Events requirement,
   updated date 2026-12-17, `events` area, state open/not merged, not in pinned
   baseline, manual live suite and no workflow job.
3. The markdown table row contains the same title, URL and date.
4. The pinned conformance baseline stays one entry for `0.2.0`
   (`baselineEntries=1`; baseline file unchanged).
5. No conformance workflow job exists while D15 is open
   (`workflowJobs=0`).

## Local checks

| Gate | Result |
| --- | --- |
| Watchlist CLI `cd console && npx tsx scripts/mcp-conformance-watchlist.mts --check` | exit 0; `requirements=36 tested=19 notTestable=11 excludedByChoice=6 watched=36 resolved=0 baselineEntries=1 workflowJobs=0 ok=true` |
| Focused existing suite `cd console && npx tsx tests/transport-conformance.test.ts` | exit 0; `TRANSPORT CONFORMANCE SUITE PASSED`, including section 12c PR #521 assertions |
| `cd console && npm run lint` | exit 0 |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0; every link, anchor and number matches |
| `MCP_AIO_DIR=. npm run check:facts` | exit 0; 0.1.75, 391 tools / 52 groups, 20 hosts, 88 suites, 7 profiles |
| `cd console && npm run verify:generated` | exit 0; 12/12 artifacts fresh |
| `cd console && npm run security:scan` | exit 0; high=0 medium=113 files=385 packages=394 poisoningTools=382 surfacePin=match surfaceManifest=match |
| `cd console && npm test` | exit 0; 88 suites (CI result below) |

## Commits and CI

- Implementation commit: `4419c9c6` — `R416: add PR #521 Events conformance watch row and parser check` (pushed to `main` after `git pull --rebase`; includes the R415 base merged from `main`).
- Push started CI run `50810953618` on `4419c9c6`: **completed success, 23/23 jobs success** — https://github.com/LukaszZAtos/mcp-aio/actions/runs/50810953618.
- The push started `ci.yml`, so no manual `ci.yml` dispatch was needed.
- This proof result is recorded in the follow-up `[skip ci]` proof commit.
- No workflow file or job was added; `.github/workflows` is unchanged. D15 remains open.

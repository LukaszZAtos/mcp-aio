# R417 (T145): dated Inspector security advisory guidance

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). Round-37 item T145 maps to
R417 in the task table. No publish, tag or force push. No product, doctor or
setup CLI code changed: the change adds dated documentation and an offline doc
check. 382 tools in 52 groups, 88 suites, 20 hosts, 7 profiles, host ids,
setup defaults, thresholds and prefix hashes stay unchanged.

## 1. Advisory facts read 2026-12-21

| Fact | Value |
| --- | --- |
| Advisory | [GHSA-pm8r-w6jq-59hg](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-pm8r-w6jq-59hg), "MCP Apps: ui/download-file approval executes after the view starts navigating away" |
| Published | 2026-12-18 |
| Severity | Low, CVSS 3.1 base score 2.6, CWE-664 |
| Affected package and versions | `@modelcontextprotocol/inspector` <= 2.19.0 (the default v2 MCP Apps viewer) |
| What it affects | `bridge.ondownloadfile` uses a synchronous `window.confirm` modal to approve `ui/download-file`. If an MCP App starts frame navigation while that dialog is open, the modal blocks the host and sandbox proxy teardown. Accepting it executes `downloadResourceItem` for the departing view because there is no post-confirm view or bridge-generation liveness check. A departing view can execute its pending host-mediated file download or HTTP(S) link opening after navigating away. The user still reviews and accepts the sanitized item summary, which is why severity is Low. |
| Patched version and fix | 2.20.0, published 2026-12-18. The [2.20.0 release](https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0) says an MCP App file download now needs approval in the same view that asked for it; if the view navigates away while the dialog is open, the dialog closes and nothing is downloaded (issue #3334, PR #3335). |
| Minimum safe version | **Inspector 2.20.0 or newer is the minimum safe version.** |
| Source read date | 2026-12-21 (advisory page and 2.20.0 release page) |

The advisory's suggested remediation is an asynchronous, host-rendered
confirmation bound to the current view/bridge generation, invalidated on
departure or disposal, with a view-liveness re-check after approval and before
each item. The 2.20.0 release notes confirm the download confirmation is now a
host modal bound to the requesting view (issue #3334, PR #3335).

## 2. Where the note lives

- `console/docs/security.md`: new section "Host security: MCP Inspector advisory
  (read 2026-12-21)" with the advisory id and link, affected range, impact,
  2.20.0 fix and minimum safe version, plus the relation to our views (R415)
  and the statement that no host count, id, doctor output or setup default
  changes.
- `console/docs/hosts/inspector.md`: new section "Security advisory (read
  2026-12-21)" under the host guidance with the same advisory id, affected
  range, impact, 2.20.0 fix and minimum safe version. The host row, host id and
  recorded 2.19.0 matrix minimum are unchanged.
- `console/docs/host-capabilities.md`: new section "Inspector download approval
  advisory (read 2026-12-21)" with the advisory id, affected range, fix,
  minimum safe version and no host/capability/row change.
- `console/docs/mcp-apps.md`: the existing Inspector 2.20.0 lesson now states
  the advisory id, affected range, impact, 2.20.0 fix, minimum safe version and
  read date; the source list dates the advisory read 2026-12-21.
- `console/tests/host-smoke.test.ts` (existing suite, 88 suites stay 88):
  offline document check for all four docs and two negative self-checks.
- `console/docs/continuous-improvement-tasks.json`: marks T145 / R417
  `landed`, raises round 37 `landed` from 5 to 6, and records the test list.
- `console/CHANGELOG.md`: adds the R417 / T145 Unreleased entry.
- Added this proof file (`git add -f`; `console/docs/proof/` is ignored).

## 3. What the doc check pins

The check runs at the start of `main()` in `console/tests/host-smoke.test.ts`,
before any server or loopback setup; it reads only local files and uses no
network.

| Check | What it asserts | A change that would make it fail |
| --- | --- | --- |
| R417 guidance loop | Each of `docs/security.md`, `docs/hosts/inspector.md`, `docs/host-capabilities.md` and `docs/mcp-apps.md` has `GHSA-pm8r-w6jq-59hg`, the full advisory URL, `` `@modelcontextprotocol/inspector` <= 2.19.0 ``, the phrase `fixed in 2.20.0`, the sentence "Inspector 2.20.0 or newer is the minimum safe version" and the read date 2026-12-21. | Removing the advisory id, link, affected range, fix, 2.20.0 minimum sentence or read date from any of the four docs fails the assertion. |
| Negative removal checks | Replacing every `GHSA-pm8r-w6jq-59hg` in the Inspector guidance copy throws `must cite GHSA-pm8r-w6jq-59hg`; replacing the minimum-safe-version sentence throws `minimum safe version`. | If the helper stops checking the id or the 2.20.0 minimum, these `assert.throws` calls fail. |
| Host boundary check | `HOST_MATRIX` has 20 entries and `SETUP_HOSTS` has 20 entries; the existing host-smoke checks still compare every matrix row, host id, host page and setup default against the code. | Adding or removing a host or changing the host rows/defaults would fail this check or the existing host-matrix checks. |

## 4. Local gates

All commands ran locally from the repository checkout on 2026-12-21 (Node
`v24.22.1`, Linux). No gate, test, threshold or budget was changed.

| Check | Result | Measured values |
| --- | --- | --- |
| `cd console && npx tsx tests/host-smoke.test.ts` | exit 0 | `PASS R103 host smoke: real SDK client over Streamable HTTP, R96 surfaces, sources and webhooks, 4485 ms` |
| `cd console && npm test` | exit 0 | `NPMTEST_RC:0`; full suite passed, 88 suites unchanged |
| `cd console && npm run lint` | exit 0 | `tsc --noEmit` clean |
| `cd console && npm run security:scan` | exit 0 | high=0 medium=113 files=385 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `cd console && npm run verify:generated` | exit 0 | 12/12 artifacts fresh |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 | 29 files, 171 relative/repository links, 59 with an anchor, 27 numbers, 88/88 documented tools, 382 tools in 52 groups |
| `MCP_AIO_DIR=. npm run check:facts` | exit 0 | 382 tools, 52 groups, 20 hosts, 88 suites, 7 profiles, version 0.1.75 |
| `git diff --check` | exit 0 | clean |

## 5. CI

- Commit `9f0bb817` was pushed to `main` after `git pull --rebase --autostash
  origin main` (upstream `e809b3bb` and the agent-skill commit `8e06655a` were
  kept).
- First push run [50813856370](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50813856370)
on `9f0bb817`: 22/23 jobs passed. `Server speed and memory` failed only the
p95 regression check: `callP95RegressionPct=6.04` (limit 5, baseline 247.21 ms,
allowed median p95 <= 259.57 ms, measured 262.15 ms). All absolute thresholds
passed (`coldStartMs=464.58` limit 3000, `rssAfterStartMb=105.86` limit 450,
`rssAfterFirstToolCallMb=119.11` limit 700, `rssAfter100CallsMb=140.39` limit
700, `callP95Ms=262.15` limit 1000). The rerun attempt was blocked by the
workflow gate-truth step: a gate cannot pass by rerunning and needs a new
commit. This proof-only follow-up commit starts a new first-attempt run without
changing product or test behavior.
- Companion push runs on `9f0bb817`: `Distribution`
[50813856851](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50813856851),
`Lighthouse`
[50813856718](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50813856718),
`Server startup and memory gate`
[50813856573](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50813856573)
and `Site version`
[50813856533](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50813856533)
completed; the final CI result is recorded in the hand-off.
- Proof-only commit `36c31c93` was pushed after rebasing onto `0245e7d2`.
  Its fresh first-attempt push run
  [50816303693](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50816303693)
  completed `success`, 23/23 jobs passed, including `Server speed and memory`,
  `Operator console`, `Console widths`, `Documentation claims`, Node
  20/22/24, `Dependency and surface scan`, `Root site`, `Real Docker`, `Real
  Chromium` and `Site release sync`.
- Companion push runs on `36c31c93`: `Distribution`
  [50816303661](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50816303661)
  success, `Lighthouse`
  [50816303628](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50816303628)
  success, `Server startup and memory gate`
  [50816303595](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50816303595)
  success, and `Site version`
  [50816303487](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50816303487)
  failure only in the two known deploy-credential jobs.
- Check-runs for `36c31c93`: 30 total, 28 `completed:success`, 2
  `completed:failure`. The two failures are the known Site version jobs
  `Page against the repository` and `Deploy production site` in run
  `50816303487`, which stay red on the missing deploy credential; they were
  not touched.

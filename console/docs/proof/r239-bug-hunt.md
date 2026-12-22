# R239 bug hunt — new code R223–R236 — proof

Date: 2026-12-19. Branch: `main`. Version unchanged: `0.1.72`, 384 tools in
52 groups, 88 suites, 7 client profiles, 20 hosts. No threshold, ranking,
limit-set, profile, version or tool-surface change.

## Found and fixed defects

| Area | Defect | Fix | Regression test |
| --- | --- | --- | --- |
| Continuous Improvement frozen set | `verifyFrozenSet` checked `full.startsWith(workspaceDir)`, so `/ws2/frozen.txt` passed when the workspace was `/ws` | Compare `relative(workspaceDir, full)` and reject `..` segments or absolute escapes | `console/tests/continuous-improvement.test.ts` |
| Continuous Improvement cycle | The tool filtered `category` after `buildCycleProposals` took the top 3 deviations, so a category outside the top 3 returned no proposals | `buildCycleProposals` takes an optional category and filters deviations before sorting and slicing; the tool no longer post-filters | `console/tests/continuous-improvement.test.ts` |
| Continuous Improvement report | `limit` only sliced the top-level `kpis`; the calculation, `json`, Markdown and saved files still used all experiments | Pass `limit` into `collectKpiReport` for the experiment list, and return the same KPI array in `kpis` and `json.kpis` | `console/tests/continuous-improvement.test.ts` |
| Continuous Improvement decide | A second `decide` on an already decided experiment overwrote the decision and appended a duplicate outcome line | Refuse a non-pending decision with the same rule as `measure` | `console/tests/continuous-improvement.test.ts` |
| Continuous Improvement Markdown | A metric or unit containing a pipe character or a newline broke the Markdown table row | Escape pipes and newlines in table cells | `console/tests/continuous-improvement.test.ts` |
| `mcp.callProjected` | `projectValue` wrote `out[key] = value`; a field named `__proto__` changed the result prototype instead of creating an own JSON field | Define the result property with `Object.defineProperty` | `console/tests/agent-ux-gateway.test.ts` |
| Token budget forecast | `projectedExceeded` used `>` for tokens while the snapshot uses `>=`, so a projection exactly at the token limit reported false | Use `>=` for the token dimension | `console/tests/token-budget.test.ts` |
| Prometheus `/metrics` labels | Series keys kept raw control characters while labels rendered them as spaces, so `a\nb` and `a b` produced two series with identical labels | Normalize control characters in `safeToolName` before the key and the label render | `console/tests/token-budget.test.ts` |
| Host token header syntax (R227) | OpenClaw config snippet used `${env:VAR}` while its docs, `hostconfig` and `setup` use `${VAR}`; OpenCode `hostconfig` and `setup` used `${VAR}` while its docs and config snippet use `${env:VAR}` | Align per host in `console/agent-env-mcp-server/src/config-snippets.ts`, `console/agent-env-mcp-server/src/hostconfig.ts`, `console/agent-env-mcp-server/src/setup-installer.ts` and the matching `agent-env-mcp-server/src/` files | `console/tests/state.test.ts` |

## Reviewed, left unchanged

- R223 operator alerts (`budget.warning`, `budget.exceeded`, SLO alerts,
  `agentenv://alerts`, forecast, OTel, admin route): access checks, once-per-period
  markers, aggregation and redaction reviewed; no confirmed defect.
- R230 `GET /metrics`: admin scope, exact `text/plain; version=0.0.4`
  content type, metric families, historical buckets and escaping reviewed; only
  the tool-name normalization above changed.
- R228 SBOM, RFC 8707, digest pin, R231/R233 eval harness and quality data,
  R234 `verify-install.mjs` host list: reviewed; no confirmed defect. Task
  definitions, answers, thresholds and checksum were not touched.
- In-progress R232/R235/R236/R237/R238 files were not edited; the untracked
  `console/p3/` directory was left alone.

## Gates

| Command | Result |
| --- | --- |
| targeted tests (`continuous-improvement`, `state`, `agent-ux-gateway`, `token-budget`) | exit 0, all assertions pass |
| `cd console && npm run lint` | exit 0 (`tsc --noEmit`) |
| `cd console && npm run build` | exit 0 (`build:server wrote dist-server/`) |
| `cd console && npm run security:scan` | exit 0: high=0 medium=80 files=315 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `MCP_AIO_DIR=$PWD npm run check:facts` | exit 0: 0.1.72 with 384 tools in 52 groups, 88 test suites, 7 client profiles (local checkout) |
| `cd agent-env-mcp-server && npm test` | exit 0: 557 passed, 0 failed |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0: links, anchors, registry numbers, console catalogue and unpublished versions agree |
| `cd console && npm test` | exit 0: all test files in the test script pass (run in batches; no failure) |

No UI file changed, so `i18n:gate` was not run. The proof directory is
ignored by git and this file is added with `git add -f`.

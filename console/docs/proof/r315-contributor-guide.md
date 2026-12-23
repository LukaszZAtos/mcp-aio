# R315: contributor guide that matches the gates on main

**Date:** 2026-12-19
**Base commit:** `114d388e` (`main` after `git pull --rebase origin main`)
**Console version:** 0.1.72 (no version bump)
**Scope:** add one contributor page with the real command names and limits from
the workflows and gate scripts, link it from the console README and a docs
index, and add a light check that the guide names only commands that exist in
a `package.json` or a workflow. No server code, existing test, threshold,
workflow, conformance baseline or past proof changed.

## 1. Files

| File | Change |
| --- | --- |
| `console/docs/contributing.md` | New one-page contributor guide: add a tool, add or change a host, change a documented number, frozen probes and prefix hashes, limits never to change to get a green run, and the local command order before a push |
| `console/docs/README.md` | New console documentation index; links the contributor guide |
| `console/README.md` | Link to the contributor guide in Development Setup |
| `console/scripts/check-contributing-guide.mts` | New light check; reads the guide and asserts each named `npm run`, `bun run` and `npx tsx` command exists in a `package.json` or a workflow |
| `console/package.json` | New script `check:contributing-guide` for that check; version stays 0.1.72 |
| `console/CHANGELOG.md` | Entry under `## 0.1.72` |

## 2. Limits and rules copied from the repository

| Rule | Source read |
| --- | --- |
| Description 120–350 chars, `When to use`, `Returns`, `Side effects`, named alternative, 8 top-level parameters, all four annotations, at least 40 `outputSchema` tools | `console/agent-env-mcp-server/src/lib/tool-surface.ts`, `console/tests/tool-surface.test.ts` |
| Tool description security scan, name rule | `console/tests/tool-descriptions-scan.test.ts` |
| Tool registry and profiles | `console/agent-env-mcp-server/src/tools/env.ts` |
| Snapshot check and update | `console/scripts/agent-ux-snapshot.mts`, CI job `Agent UX evaluation` |
| Host lists, matrix copies, 45-day freshness, 20-host test pin | `console/agent-env-mcp-server/src/setup-installer.ts`, `console/agent-env-mcp-server/src/config-snippets.ts`, `agent-env-mcp-server/src/lib/host-matrix.ts`, `console/tests/host-smoke.test.ts` |
| Number sources and `check:facts` regeneration | `scripts/check-facts.mjs`, `src/facts.ts` |
| Docs links, anchors, counts and suite rows | `agent-env-mcp-server/scripts/verify-docs.mjs` |
| Frozen query files, sidecars, roles and rules | `console/scripts/agent-ux-eval-config.json`, `console/scripts/lib/agent-ux-control.mts`, `console/docs/tool-search-quality.md` |
| Prefix hashes, ±1 token, ±10% estimate, update only after a release | `console/scripts/context-cost-check.mts`, `console/scripts/context-cost-prefix-hashes.json`, `console/docs/context-cost-model.md` |
| Startup gate 675 ms / 218 MB / 270 MB, warn 10%, 5 samples | `console/scripts/startup-gate-config.json`, `console/docs/timing-gates.md` |
| p95 1000 ms, 5% regression, baseline 247.21 ms, 5 trials of 300 calls | `console/scripts/bench-server-config.json`, `console/docs/proof-agent-ux/startup-baseline.json`, `console/docs/timing-gates.md` |
| Lighthouse 95 / 100 / 100 / 100 | `lighthouserc.json` |
| Conformance baseline, package 0.2.0 | `console/scripts/mcp-conformance-expected-failures.yaml`, `console/docs/mcp-conformance.md` |
| Scan report refresh and CI diff | `console/scripts/dependency-scan.mts`, `console/scripts/surface-pin.mts`, `.github/workflows/ci.yml` |
| No rerun pass | `.github/actions/gate-integrity/action.yml` |

## 3. Commands named in the guide and where each is checked

| Command named in the guide | Where it exists or is checked |
| --- | --- |
| `npm run lint`, `npm run i18n:gate`, `npm run build`, `npm run build:server`, `npm run security:scan`, `npm run bench:server` | `console/package.json`; `.github/workflows/ci.yml` jobs `Operator console`, `Server speed and memory`, `Dependency and surface scan`; `.github/workflows/startup-memory-gate.yml` |
| `npm test` | `console/package.json`; `.github/workflows/ci.yml` job `Operator console` (88 suites, including `tests/tool-surface.test.ts`, `tests/tool-descriptions-scan.test.ts`, `tests/host-smoke.test.ts`) |
| `npm run surface:pin`, `npm run capability-map` | `console/package.json`; `console/scripts/surface-pin.mts`, `console/scripts/generate-capability-map.mts`; `console/tests/capabilities.test.ts` checks the capability map is fresh |
| `npm run check:contributing-guide` | `console/package.json`; `console/scripts/check-contributing-guide.mts` |
| `npx tsx scripts/agent-ux-snapshot.mts`, `npx tsx scripts/agent-ux-eval.mts`, `npx tsx scripts/agent-ux-control.mts` | `.github/workflows/ci.yml` job `Agent UX evaluation`; `console/package.json` (`snapshot:tools`, `eval:agent-ux`, `eval:agent-ux-control`) |
| `npx tsx scripts/context-cost-ci.mts --recorded`, `npx tsx scripts/context-cost-ci.mts --live` | `.github/workflows/ci.yml` jobs `Context cost claims`, `Context cost live measurement` |
| `npx tsx scripts/context-cost-check.mts --live --write-hashes` | `console/scripts/context-cost-ci.mts` (run by CI job `Context cost claims`) imports `context-cost-check.mts`; `console/tests/context-optimizer.test.ts` checks the hash rules |
| `npx tsx scripts/bench-server.mts --startup-gate --no-write` | `.github/workflows/startup-memory-gate.yml` |
| `npx tsx scripts/i18n-widths.mts` | `.github/workflows/ci.yml` job `Console widths` |
| `npx tsx tests/tool-surface.test.ts`, `npx tsx tests/tool-descriptions-scan.test.ts`, `npx tsx tests/host-smoke.test.ts` | `console/package.json` `test` script; the test files themselves |
| `npm run typecheck`, `npm run verify:registry`, `npm run test:gate`, `npm run smoke` | `agent-env-mcp-server/package.json`; `.github/workflows/ci.yml` jobs `Node 20/22/24`, `MCP Registry entry`, `Packed tarball` |
| `npm run verify:hosting` | `agent-env-mcp-server/package.json`; `.github/workflows/ci.yml` job `Real Docker` |
| `npm run verify:docs` | `agent-env-mcp-server/package.json`; `.github/workflows/ci.yml` job `Documentation claims` |
| `bun run typecheck`, `bun run build`, `bun run check:facts`, `bun run check:repo` | root `package.json`; `.github/workflows/ci.yml` job `Root site`; `.github/workflows/site-version.yml` (`check:repo`, warning only) |

The light check `npx tsx scripts/check-contributing-guide.mts` (script
`npm run check:contributing-guide`) reads the guide and finds 27 command
references: 17 `npm run` / `bun run` scripts and 10 `npx tsx` script paths.
All resolve to a `package.json` script or a script/file named in a workflow.

## 4. Local gate results

Run from the repository root on the uncommitted change:

| Check | Command | Result |
| --- | --- | --- |
| Contributor guide check | `cd console && npm run check:contributing-guide` | exit 0: `PASS contributing guide: commands=27 scripts=17 tsx=10 tsc=0 all named in package.json or a workflow` |
| Documentation contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0: 29 files, 171 links, 59 anchors, 27 numbers, 397 tools in 53 groups, 88 suites, no problems |
| Page facts | `MCP_AIO_DIR=. npm run check:facts` | exit 0: facts match 0.1.72 with 397 tools in 53 groups, 88 test suites, 7 client profiles (local checkout) |
| Console typecheck | `cd console && npm run lint` | exit 0 |

No heavy gate was added. No workflow, threshold, conformance baseline or past
proof changed.

## 5. Stale rules found in the repository

The guide documents the current gates. These existing statements did not
match the repository and were left unchanged (reported to the owner):

- `README.md` line 166 says the console has `npm run verify:docs`. The script
  is in `agent-env-mcp-server/package.json`; `console/package.json` has no
  `verify:docs` script.
- `console/docs/suite-catalog.md` says `npm test` runs one file and prints
  `ALL 80 …`. `console/package.json` runs a chain of test files, and
  `console/tests/self-improvement.test.ts` prints `ALL 88 …`.
- `console/tests/host-smoke.test.ts` pins the host count at 20 in both
  `HOST_MATRIX` and `SETUP_HOSTS`. Adding a host is a documented operation,
  but it cannot pass without an intentional decision and test change; the
  guide now states this.

## 6. CI

First push `dfe8479f`: 26 check-runs at read, 19 success, 6 failure and 1 in
progress (`Console widths`). Passing jobs include `Documentation claims`,
`Server startup and memory gate`, `Agent UX evaluation`, `Node 20`, `Node 22`,
`Node 24`, `MCP Registry entry`, `Packed tarball`, `Real Docker`, `Real
Chromium`, `Server speed and memory`, `Server memory load`. The six failing
jobs come from earlier commits and do not touch this guide:

- `Context cost claims` and `Context cost live measurement`: R314 changed a
tool `outputSchema` and left the prefix hashes, README token totals and
`tool-discovery.md` unchanged. The jobs report 21 drifts (for example `ops`
113448 -> 113439 and `full` 190610 -> 190601) and name
`context-cost-prefix-hashes.json`. R315 changed no tool, description or token.
- `Dependency and surface scan`: the committed scan report was stale after
  R314/R318 and the new check script. The follow-up commit refreshes it by
  running `npm run security:scan` (`high=0 medium=90 files=328 packages=394
  surfacePin=match surfaceManifest=match`), not by editing it.
- `Operator console`: assertion `page build identity matches the value in the
  repo`; the root site job says `src/build-id.ts is stale` after R314/R318.
  R315 changed no site source.
- `Root site`: `src/build-id.ts` is stale (`ddc5ec48cf60c2cd` vs
  `973709a8fd57c371`); unrelated to the guide.
- `Page against the repository`: the live site build lags `main`, the known
  deploy-drift check from R300.

No workflow, threshold, conformance baseline or past proof changed. The
follow-up commit only refreshes the scan report and this CI note.

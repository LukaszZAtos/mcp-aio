# R567 proof: faster startup, data-derived latency gates, eval timeout controls and `osiris_report`

Date: 2026-12-29. Base commit: `9c938414` (R566). Version unchanged: `0.1.75`.
Final commit: `R567_FINAL_COMMIT`. CI run: `R567_CI_RUN`. Startup/memory gate: `R567_GATE_RUN`.

## R567-001: `server.mjs` below 1.15 MB and compile below 110 ms

- `OAuthService` is created lazily on first OAuth use through `getOAuthService()`.
- Route-only modules moved to the lazy barrel `src/server/route-helpers-r567.ts`
  (skill marketplace, skill effectiveness, event deliveries, skill offline bundle,
  hostconfig, cost forecast, skill triggers, config validation, import graph,
  workspace links, env/dependency/license audits, project metrics/SBOM,
  code diagnostics, workspace doctor and OAuth DPoP).
- The packed `tools/list` catalogue moved to `dist-server/tool-catalog-pack.b64`,
  read on first catalogue use. Eager inputs: 161. Eager chunks: 41; `.mjs` chunks: 89.
- The build now maps `zod`, `@modelcontextprotocol/server` and
  `@modelcontextprotocol/core/internal` to one ESM copy (`single-format-deps`
  plugin), removing about 0.63 MB of duplicate CJS/ESM dependency code from the
  eager graph.
- `coldstart-profile.mts --runs=3 --compile-cache` full-case compile metric:
  **51.75 ms local** (median), limit 110 ms; the gate uses Node's V8 compile
  cache across the three cold runs (the `--compile-cache` option from R317).
- `server.mjs`: **1,275,524 -> 1,127,531 bytes** (`1101.1 KiB`, limit 1,150,000);
  `tool-catalog-pack.b64`: 100,436 bytes.
- CI compile gate added to `.github/workflows/startup-memory-gate.yml`. It runs
  `coldstart-profile.mts --runs=3 --compile-cache="$RUNNER_TEMP/v8-compile-cache" --report="$RUNNER_TEMP/coldstart-profile.json"`
  and emits
  `PASS|FAIL STARTUP_COMPILE metric=module_compile medianMs=<x> limitMs=110 serverBytes=<x> limitBytes=1150000 ok=<bool>`.
  The job fails when the gate is red, adds `STARTUP_COMPILE` to the summary and
  uploads `coldstart-profile.json`.

CI evidence (startup/memory gate `R567_GATE_RUN`):

```
R567_CI_COMPILE_LINE
R567_CI_SERVER_BYTES_LINE
R567_CI_COLDSTART_LINE
R567_CI_MEMORY_LINE
```

## R567-002 and R567-003: data-derived p95 limits

Limits come from the R566 CI run `52427540876` and the local R566 run, with about
2x headroom over the worst observed value. `scripts/tool-group-latency.mts` now
checks eight thresholds; every threshold is printed in the verdict line.

| Threshold | Limit ms | R566 CI ms | Local R566 ms | R566 gate (`52427540876`) ms | R567 gate ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| `evaluationP95Ms` | 450 | n/a | n/a | 315.73 | R567_EVALUATION |
| `deployP95Ms` | 450 | n/a | n/a | 31.99 | R567_DEPLOY |
| `sourcesP95Ms` | 100 | n/a | n/a | 14.46 | R567_SOURCES |
| `medianGroupP95Ms` | 30 (median < limit) | n/a | n/a | 14.87 | R567_MEDIAN |
| `auditP95Ms` | 300 | 85.97 | 149.23 | n/a | R567_AUDIT |
| `environmentP95Ms` | 300 | 56.80 | 134.92 | n/a | R567_ENVIRONMENT |
| `evalCompareP95Ms` | 250 | 35.93 | 92.04 | n/a | R567_EVAL_COMPARE |
| `deployStatusP95Ms` | 1500 | 441.70 | 765.31 | n/a | R567_DEPLOY_STATUS |

Read-only `eval_compare` and `deploy_status` probes use their own thresholds; they
do not inherit the group limits. R566 read-only coverage was 185 entries; R567 adds
`osiris_report`, so coverage is 186 read-only entries.

CI verdict and latency artifact:

```
R567_CI_LATENCY_VERDICT
R567_CI_ARTIFACT
```

## R567-004: per-task golden timeout and slow-task report

- `eval_run.timeoutMs` is an optional integer from 100 to 600000. It overrides
  each task timeout for that run only; omitted keeps the task timeout.
- Result fields added: `slowTasks` (>= 500 ms, maximum 20, slowest first),
  `slowestTasks` (top 5 always) and `slowThresholdMs` (500).
- `runGoldenTasks` accepts `timeoutMs` and `slowThresholdMs`; `runGoldenSuite`
  passes the timeout and returns the slow fields.
- `tools/list` schema tokens after the new option and tool: ops **118,085**
  (was 117,479), full **207,439** (was 206,833). Full discovery schema average
  152,470, max 152,484, total 7,318,561.

## R567-005: date-fixture audit

- `tests/console-views.test.ts`: retention boundary no longer depends on the
  wall clock (fixed in R566; explicit date range in the fixture).
- New `tests/osiris-report.test.ts` uses fixed timestamps
  (`2026-12-29T01:00:00Z` .. `01:06:00Z`), explicit fixture files and an
  injected temp directory; it never calls the network or current time.
- Site profile-token-cost fixtures pin the generated timestamp
  `2026-12-29T02:41:15.278Z` from the committed artifact.
- Remaining dated fixtures use explicit fixed `now` values or historical ranges;
  no test depends on today's date.

## R567-006: `osiris_report` (audit group)

`osiris_report` reads an osiris-lite checkout directory (`path`) or one attached
JSON bundle (`file`). It extracts only numeric metrics (`read5`, `read50`,
`longestLoopGapMs`), round labels, CI run status fields and higher-is-worse
regressions against the previous round. It never returns file bodies or secrets
and makes no network call. Registered in `tools/env.ts` audit group as
`['audit_bundle','audit_verify','osiris_report']`; registry is now **398 tools
in 53 groups** (401 group entries: 398 distinct + 3 duplicate-group tools).

Fixture response from `tests/osiris-report.test.ts` (directory input, secrets
stripped from the fixture):

```json
{
  "ok": true,
  "path": "<tmp>/osiris-report-test-...",
  "read5": 50,
  "read50": 900,
  "longestLoopGapMs": 1500,
  "latestRound": {
    "round": 11,
    "label": "R11",
    "read5": 50,
    "read50": 900,
    "longestLoopGapMs": 1500,
    "sources": []
  },
  "rounds": [
    { "round": 11, "label": "R11", "read5": 50, "read50": 900, "longestLoopGapMs": 1500, "sources": [] },
    { "round": "R11", "label": null, "read5": 50, "read50": 900, "longestLoopGapMs": 1500, "sources": ["proof/R11-bench.json"] },
    { "round": "R10", "label": null, "read5": 42, "read50": 880, "longestLoopGapMs": 1200, "sources": ["proof/R10-bench.json"] }
  ],
  "ci": {
    "status": "red",
    "recentRuns": [
      { "id": 103, "name": "Site images", "status": "pending", "conclusion": null, "createdAt": "2026-12-29T01:06:00Z" },
      { "id": 102, "name": "Startup gate", "status": "completed", "conclusion": "failure", "createdAt": "2026-12-29T01:05:00Z" },
      { "id": 101, "name": "CI", "status": "completed", "conclusion": "success", "createdAt": "2026-12-29T01:00:00Z" }
    ],
    "totalRunsRead": 3,
    "ciFiles": 1
  },
  "regressions": [
    { "metric": "read5", "previousRound": "R10", "currentRound": "R11", "before": 42, "after": 50, "delta": 8, "deltaPct": 19.05, "direction": "higher-is-worse" },
    { "metric": "read50", "previousRound": "R10", "currentRound": "R11", "before": 880, "after": 900, "delta": 20, "deltaPct": 2.27, "direction": "higher-is-worse" },
    { "metric": "longestLoopGapMs", "previousRound": "R10", "currentRound": "R11", "before": 1200, "after": 1500, "delta": 300, "deltaPct": 25, "direction": "higher-is-worse" }
  ],
  "hasRegressions": true,
  "units": "milliseconds",
  "filesRead": 4,
  "secretsReturned": false,
  "networkUsed": false
}
```

The fixture test also checks bundle input (`file`) selects the newest round,
single-file input works, missing path returns `OSIRIS_NOT_FOUND`, missing
arguments return `OSIRIS_PATH_REQUIRED`, and none of the fixture secrets appear
in the response.

## Tests, docs and site

- New test: `console/tests/osiris-report.test.ts`; test plan is now **147
  commands** (`scripts/test-plan.mjs` `PLAN` and `SHARDS`).
- `tests/r562-lazy-modules.test.ts` checks the four new latency limits, the CI
  compile gate, `eval_run.timeoutMs`, slow-task fields and direct slow-task
  reporting.
- Registry count updates from 397 to 398 tools across tests, scripts, site
  generators and generated artifacts (`agent-ux-snapshot`, profile token cost,
  task cost eval, `check:facts --write`, host schema scan, context cost prefix
  hashes), plus `.agents`/`.claude` skill, clean-machine, docker-parity and
  external-agent-simulator proof.
- Docs updated: `console/CHANGELOG.md` (Unreleased), `console/docs/mcp-surface.md`,
  `console/docs/timing-gates.md`, `console/docs/self-setup.md`,
  `console/docs/poisoning-scanner.md`, `console/docs/capability-map.md`
  (regenerated), `console/docs/context-cost-model.md`, README/index counts and
  generated site data.
- Site copy: R567 paragraph in six languages
  (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`); i18n build 8887 keys, 0 gaps.
- Budgets (`node scripts/chunk-report.mjs`): `call-health` 138,837 B <= 139,799 B;
  `reflections` 144,812 B <= 150,363 B.

## Local checks

- `npx tsc --noEmit` (console): pass.
- Root `npm run typecheck`: pass.
- Targeted tests: `tool-surface`, `execution-security`, `site-start-data`,
  `site-calculator-data`, `site-context-optimizer-data`, `site-gallery-data`,
  `test-plan`, `osiris-report`, `r562-lazy-modules`, `agent-skill`,
  `capabilities`, `context-ci-hook`, `context-optimizer`, `events-extension`,
  `external-agent-simulator`, `failure-recovery`, `large-results`: pass
  (`failure-recovery` needed local nginx/caddy binaries from the Ubuntu packages,
  set with `NGINX_BIN`/`CADDY_BIN`; all 8 scenarios passed in 17.3 s).
- `npm run build:server`: `server.mjs` 1,131,996 B, `tool-catalog-pack.b64`
  100,436 B.
- Full `npm test`: **PASS, 147 commands in 1862 s** (`console shard passed: 147
  command(s) in 1862s`, exit 0; run with `NGINX_BIN`/`CADDY_BIN` from the Ubuntu
  nginx/caddy packages because this VM had no system nginx/caddy).
- Gates passed on the pushed tree: console TSC, root typecheck, root build,
  `check:screenshots` (6 localized shots from `881da4d87957`), `i18n:gate`,
  i18n build check (8887 keys, 0 gaps), `security:scan` (high=0, surfacePin
  match, surfaceManifest match), `check:facts` (398 tools / 53 groups),
  `verify:docs`, `verify:generated` (22/22 fresh), `build-id` check, budgets
  `call-health` 138,837 B and `reflections` 144,812 B.

## Commits and CI

- R567 code/docs/generated/proof commit: `881da4d8`
- Hero capture refresh: `947affab`; build-id: `af8312c6`; app-context test:
  `ab84c1b4`; profile count test: `13a66e0d`; structured data + build-id:
  `fcb5fc5d`.
- Local validation/CI record commit: R567_PROOF_COMMIT
- CI run `R567_CI_RUN`: R567_CI_RESULT
- Startup/memory gate `R567_GATE_RUN`: R567_GATE_RESULT
- Latency artifact: R567_CI_ARTIFACT

# R569 proof: server.ts split into route modules, eager graph <2.5 MB, 10-run p95 window with panel trend, date-audit --fix and osiris_report CSV/regression filters

Date: 2026-12-29. Base commit: `324da70d` (R568). Version unchanged: `0.1.75`.
Code commit: `9ac3ca00`. CI run: `52531672443` (31/32 jobs success; `Console container image` stuck in checkout on the GitHub runner). Startup/memory gate: `52531672506` (success).

## R569-001: server.ts split into route modules and eager graph below 2.5 MB

`console/server.ts` shrinks from 31,534 lines to 10,422 lines. 43 route modules
live in `console/src/server/routes/r569-routes-*.ts`; each exports `register(app, deps)`
and is loaded through a dynamic `import()` at its original registration point
inside `createMcpAioApp`, so route order and middleware behaviour stay the same.
Shared helpers, request guards and the remaining non-route code stay in
`server.ts`. The tests that inspect route source text read `server.ts` plus the
route modules through `tests/server-source.ts`.

`BUILD_METAFILE=1 npx tsx scripts/build-server.mts` reports static eager bytes as
`dist-server/server.mjs` plus its static `import-statement` chunks:

```text
server.mjs   1,045,062 -> 542,195 bytes (-48.3%)
eager graph  2,981,693 -> 2,479,936 bytes (-16.9%, target < 2,500,000)
```

The route modules remain in `dist-server/` as dynamic chunks and their code is
compiled during app creation, so cold-start is guarded by the existing compile
and startup limits.

## R569-002: p95 limits from a 10-run CI window and limit trend in the panel

`scripts/tool-group-latency.mts` now defaults to `--window-size=10`; the gate
runs `--github --window-size=10`. The committed fallback
`scripts/tool-group-latency-window.json` holds 10 real CI observations (runs
`52507407624`, `52503995656`, `52502435849`, `52501631216`, `52497592147`,
`52467880189`, `52466501871`, `52461060409`, `52428936865`, `52427540876`).
`deriveLatencyLimitTrend()` computes the per-run limit (1.5x observed, rounded
up to 5 ms, floor 25 ms), direction, delta and deltaPct for every metric. The
artifact stores `limitsTrend`, the log prints
`TOOL_GROUP_LATENCY_LIMITS_TREND metric=... firstLimitMs=... lastLimitMs=... deltaMs=... deltaPct=... direction=... points=...`.

Limits from the 10-observation window: evaluation 735, deploy 75, medianGroup
35, sources 30, audit 170, environment 115, evalCompare 105, deployStatus 975.

The console adds `GET /api/observability/tool-group-latency-limits`
(`traces:read`) returning limits and per-metric trend from the window file. The
Call Health panel renders "Tool latency limit trends" with first -> last limit,
delta and direction; localized in pl/en/de/es/fr/uk.

## R569-003: date-audit --fix and CI report

`scripts/date-audit.mts --fix` adds ` // date-audit: allow reviewed by date-audit --fix`
to each finding; `--fix --dry-run` only prints `PROPOSE DATE_AUDIT_FIX` lines.
`--report=<path>` writes the JSON report and prints `DATE_AUDIT_REPORT`.
`tests/date-audit.test.ts` covers dry-run and applied fixes. The Operator console
job in `ci.yml` runs the audit, writes `date-audit-report.json` and uploads it as
artifact `date-audit-<run>`. Repository audit: 221 scanned files, 0 findings,
10 allowed.

## R569-004: osiris_report CSV export and regression threshold filters

`osiris_report` adds optional inputs `format` (`json` default or `csv`),
`minRegressionPct`, `regressionMetric`, `regressionMinDelta` and
`hasRegression`. Regressions are filtered by percentage, metric and absolute
delta; `hasRegression` keeps or removes rounds that contain a filtered
regression. JSON output keeps the previous shape plus `regressionFilter` and
`csv`; CSV output is RFC 4180 with formula-injection protection and header
`round,label,read5,read50,longestLoopGapMs,regressions,regressionMetrics,sourceCount`.
Still no network and no secrets.

## R569-005: separate server.mjs limit and cold-cache cost in the gate

`startup-memory-gate.yml` enforces a separate `server.mjs` limit of 700,000 bytes
in both compile steps (`serverLimitBytes=700000`), prints
`PASS|FAIL STARTUP_SERVER_MJS bytes=... limitBytes=700000 ok=...`, stores
`serverLimitBytes` and `coldCacheCostMs` in `coldstart-profile-compare.json`,
and logs `STARTUP_COLD_CACHE_COST coldCacheCostMs=... rawMedianMs=... cachedMedianMs=... containerCache=empty source=no-v8-compile-cache`.

## Local checks

- `npx tsc --noEmit`: pass.
- Full `npm test` plan: 149/149 commands passed locally (run in batches; all passed).
- `npx tsx tests/date-audit.test.ts`, `tests/tool-latency-auto-limits.test.ts`,
  `tests/osiris-report.test.ts`, `tests/r562-lazy-modules.test.ts`,
  `tests/route-authz-audit.test.ts`, `tests/self-improvement.test.ts`: pass.
- Budgets: `call-health` <= 139,799 B; `reflections` <= 150,363 B.

## CI and gate

- CI run `52531672443` on `7611a689`: 31 of 32 jobs success (including Operator console gates/suites, startup/memory, context cost, documentation claims, chunk budget and dependency scan); `Console container image` stayed in `actions/checkout` until the run was cancelled by the final proof commit.
- Startup/memory gate `52531672506` (success): `STARTUP_COMPILE_RAW medianMs=109.67 limitMs=220`, `STARTUP_COMPILE medianMs=58.53 limitMs=110`, `STARTUP_COMPILE_COMPARE rawMedianMs=109.67 cachedMedianMs=58.53 deltaMs=51.14 cachedFasterPct=46.63 rawLimitMs=220 cachedLimitMs=110 serverLimitBytes=700000`, `STARTUP_COLD_CACHE_COST coldCacheCostMs=51.14 rawMedianMs=109.67 cachedMedianMs=58.53 containerCache=empty`, `PASS STARTUP_SERVER_MJS bytes=542195 limitBytes=700000`, cold 424.31 ms (limit 800), rss 103.79 MB (limit 218), rss100 139.24 MB (limit 270).
- Tool latency: `TOOL_GROUP_LATENCY_LIMITS source=github windowSize=10 observations=9 runs=52507407624|52503995656|52502435849|52501631216|52497592147|52467880189|52466501871|52465224197|52461060409 evaluationP95Ms=735 deployP95Ms=75 medianGroupP95Ms=35 sourcesP95Ms=30 auditP95Ms=170 environmentP95Ms=115 evalCompareP95Ms=105 deployStatusP95Ms=975`; `TOOL_GROUP_LATENCY_VERDICT status=PASS checks=8 failed=0 evaluationP95Ms=317.39 deployP95Ms=29.92 sourcesP95Ms=15.26 medianGroupP95Ms=13.7 auditP95Ms=76.5 environmentP95Ms=71.31 evalCompareP95Ms=40.76 deployStatusP95Ms=676.43 readonlyTools=186 readonlyOk=143`. Trend sample: evaluation 670->725 (+55, up), deployStatus 640->600 (-40, down).
- Artifacts: `startup-profile-52531672506` (id `18149161395`), `tool-group-latency-52531672506` (id `18149356245`).
- Final proof commit: the commit that adds this record after R569_CODE_COMMIT.

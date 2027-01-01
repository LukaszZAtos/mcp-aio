# R568 proof: raw and cached compile targets, eager graph below 3 MB, automatic p95 limits, osiris trends and the date audit

Date: 2026-12-29. Base commit: `fe6c0d4b` (R567). Version unchanged: `0.1.75`.
Code commit: `96181d12`. Final CI run: `52502436137` (success, 32/32 jobs on `97736859`). Final startup/memory gate: `52502435849` (success on `97736859`).

## R568-001: raw and cached compile measurements

The startup gate now measures the same full-profile cold start twice:

- **raw**, without a V8 compile cache, target **< 220 ms**;
- **cached**, with `--compile-cache="$RUNNER_TEMP/v8-compile-cache"`, target **< 110 ms**.

Both steps print their own line (`STARTUP_COMPILE_RAW` and `STARTUP_COMPILE`), and
the cached step writes `coldstart-profile-compare.json` with `rawMedianMs`,
`cachedMedianMs`, `deltaMs`, `cachedFasterPct`, `rawLimitMs`, `cachedLimitMs`,
`serverBytes` and `serverLimitBytes`. The compare line
`STARTUP_COMPILE_COMPARE rawMedianMs=... cachedMedianMs=... deltaMs=... cachedFasterPct=...`
is in the gate log and job summary; the raw report, cached report and compare
JSON join the `startup-profile-<run>` artifact.

Local final build (`npx tsx scripts/coldstart-profile.mts --runs=3`):

```text
raw full-case module_compile median 194.91 ms (noisy shared VM; range 97.97-194.91 across local runs)
cached full-case module_compile median 73.17 ms (earlier local run 35.35 ms)
server.mjs 1,045,062 bytes (limit 1,150,000)
```

CI evidence (gate `52501631216`):

```text
PASS STARTUP_COMPILE_RAW metric=module_compile medianMs=156.79 limitMs=220 serverBytes=1045062 limitBytes=1150000 ok=true
PASS STARTUP_COMPILE metric=module_compile medianMs=81.78 limitMs=110 serverBytes=1045062 limitBytes=1150000 ok=true
STARTUP_COMPILE_COMPARE rawMedianMs=156.79 cachedMedianMs=81.78 deltaMs=75.01 cachedFasterPct=47.84 rawLimitMs=220 cachedLimitMs=110
```

## R568-002: eager startup graph below 3 MB

`BUILD_METAFILE=1 npx tsx scripts/build-server.mts` reports static eager bytes as
the sum of `dist-server/server.mjs` plus its `import-statement` chunks; dynamic
imports are not included. The R568 tree measures **2,981,693 bytes** (from
4,371,261 at the R568 start), below the 3,000,000-byte target. `server.mjs` fell
from **1,127,531 to 1,045,062 bytes** (-82,469, -7.31%).

The reduction combines:

- more route-only stores and services behind `createLazyServiceProxy` and
  dynamic imports: cost-attribution vault, browser CDP, orchestrator,
  compliance/brainstorming, resource notifications and setup, sweeper/prioritizer,
  dojo multimodal, ROI, team skill matrix, skill gate, inference, Git, Cloudflare
  pages, pull request/deploy, SLA delivery, RAG, observability tasks, goals,
  continuous improvement, prompt skill, AI router/engine, code health and the
  network/skills/sources helpers;
- one ESM copy of `zod`, `@modelcontextprotocol/server` and `core/internal`;
- only the English zod locale table (the app never calls `z.locales.*`);
- seed, playbook, product-language and user-language tables plus error sources
  and the manual body moved to copied JSON/Markdown data files read at runtime;
- `keepNames: false` in the production bundle (the gate does not depend on
  function names).

The eager measurement command and value are recorded here; no test skips or
threshold changes were used to reach it.

## R568-003: p95 limits derived from the last CI runs

`scripts/tool-group-latency.mts` has no hand-written per-metric limits. It reads
the last `--window-size=5` tool-group artifacts from GitHub (excluding the
current run) with `--github`; if the API is unavailable it reads the committed
fallback `scripts/tool-group-latency-window.json`. The helper module
`scripts/tool-group-latency-limits.mts` computes each limit as
`ceil5(max(observed) * 1.5)`, minimum 25 ms. The output line
`TOOL_GROUP_LATENCY_LIMITS source=... windowSize=... observations=... runs=...
formula=...` and `tool-group-latency.json.limitsSource` show the source and the
observed maxima.

With the committed three-observation window (runs `52461060409`,
`52466501871`, `52427540876`) the derived limits are:

| Metric | Observed max ms | Derived limit ms |
| --- | ---: | ---: |
| evaluationP95Ms | 489.42 | 735 |
| deployP95Ms | 46.29 | 70 |
| medianGroupP95Ms | 21.08 | 35 |
| sourcesP95Ms | 19.8 | 30 |
| auditP95Ms | 100.09 | 155 |
| environmentP95Ms | 69.22 | 105 |
| evalCompareP95Ms | 46.14 | 70 |
| deployStatusP95Ms | 447.41 | 675 |

The workflow runs the probe with `--github --window-size=5` and a
`GITHUB_TOKEN`; a failed derived threshold still exits 1 and names the first
failure. The artifact keeps `limits`, `limitsSource`, every group probe, all
read-only probes and the checks.

CI verdict and artifact:

```text
TOOL_GROUP_LATENCY_VERDICT status=PASS checks=8 failed=0 evaluationP95Ms=447.14 deployP95Ms=40.13 sourcesP95Ms=13.5 medianGroupP95Ms=17.71 auditP95Ms=99.49 environmentP95Ms=69.28 evalCompareP95Ms=44.48 deployStatusP95Ms=391.57 readonlyTools=186 readonlyOk=143
TOOL_GROUP_LATENCY_LIMITS source=github windowSize=5 observations=5 runs=52497592147|52467880189|52466501871|52465224197|52461060409 formula="ceil5(max(observed) * 1.5); min 25 ms" evaluationP95Ms=735 deployP95Ms=70 medianGroupP95Ms=35 sourcesP95Ms=30 auditP95Ms=165 environmentP95Ms=115 evalCompareP95Ms=105 deployStatusP95Ms=805
`tool-group-latency-52497592147` (id `18135101406`) and `startup-profile-52497592147` (id `18134059229`)
```

## R568-004: osiris_report round filters and multi-round trend

`osiris_report` accepts optional `rounds` (exact ids/labels), `fromRound`,
`toRound` and `roundLimit`. It keeps only matching rounds, then returns
`selectedRounds`, `roundFilter` and a `trend` object. `trend` has `fromRound`,
`toRound`, the ordered `rounds` list, `direction: higher-is-worse`, and per
metric `points`, `first`, `last`, `delta`, `deltaPct` and consecutive `steps`.
The existing `read5`, `read50`, `longestLoopGapMs`, CI state and regression
fields keep their previous shape. It still reads only numeric metrics and CI
status fields, makes no network call and returns no secrets.

Fixture checks in `tests/osiris-report.test.ts` cover a single-round range, a
round list with `roundLimit`, and an R20 -> R21 trend where `read5` goes
30 -> 25 (delta -5, one step). Example filtered response:

```json
{
  "ok": true,
  "read5": 25,
  "latestRound": { "round": 21, "label": "live-proof", "read5": 25, "read50": 450, "longestLoopGapMs": 600 },
  "roundFilter": { "rounds": [], "fromRound": null, "toRound": null, "roundLimit": null, "selectedCount": 2 },
  "trend": {
    "fromRound": "R20",
    "toRound": "R21",
    "rounds": ["R20", "R21"],
    "direction": "higher-is-worse",
    "metrics": {
      "read5": { "first": 30, "last": 25, "delta": -5, "steps": [{ "fromRound": "R20", "toRound": "R21", "before": 30, "after": 25, "delta": -5 }] }
    }
  },
  "secretsReturned": false,
  "networkUsed": false
}
```

## R568-005: date-fixture audit

`scripts/date-audit.mts` scans `tests/**/*.ts|mts` for a wall-clock date source
(`new Date()` or `Date.now()`) that feeds calendar-sensitive logic: UTC/local
day, date, month or year getters, `toISOString().slice(0, 10)`, date/weekday
formatting, or `today`/`weekday` variables. A reviewed line can opt out with an
inline `date-audit: allow <reason>` marker. The script prints
`DATE_AUDIT PASS|FAIL scanned=... findings=... allowed=...` and exits 1 on an
unreviewed finding. `tests/date-audit.test.ts` checks a dirty fixture, a clean
allow-marked fixture, and the repository tree.

Current audit: **219 files scanned, 0 findings, 10 reviewed allow markers**
(five timezone/UTC expectations that compute the expected value from the same
clock, one daily-usage fixture key, one temp-dir date suffix, one relative
two-day-old trace timezone fixture, and the two fixture-source strings in the
audit test itself).

## Docs, tests and site

- New tests: `tests/date-audit.test.ts`, `tests/tool-latency-auto-limits.test.ts`;
  test plan is now **149 commands**.
- `tests/r562-lazy-modules.test.ts` now checks raw/cached compile steps and the
  auto-limit source; the old hand-written limit assertions are replaced.
- `tests/osiris-report.test.ts` covers round filters and the trend.
- Scheme/token artifacts regenerated for the osiris schema change: agent UX
  snapshot full hash `50e16de3430ac4a4`, profile token cost (ops 230/105,208;
  full 398/184,292; generatedAt `2026-12-29T08:48:04.275Z`), measured task
  schema tokens ops **118,339** / full **207,693**, full discovery estimate
  **152,709**, context-cost model figures and prefix hashes.
- Six-language site copy adds the R568 paragraph; docs: `console/CHANGELOG.md`,
  `console/docs/README.md`, `console/docs/timing-gates.md`,
  `console/docs/context-cost-model.md`, `console/docs/tool-discovery.md`.
- Budgets: `call-health` 138,837 B <= 139,799 B; `reflections` 144,812 B <=
  150,363 B.

## Gates and full test

- Local: console TSC, root typecheck, i18n build/gate, `security:scan` (high=0),
  `check:facts` (400 tools in 53 groups), `verify:docs`, `verify:generated`
  (22/22 artifacts fresh), context-cost check (116 USD figures), root build,
  `build:server`, `check:screenshots` and the full `npm test` plan.
- Full `npm test` (149 commands): all 149 commands passed locally (plan index 0-145, 147-148 in the plan runner; `self-improvement` passed standalone after the `skillGate.filePath` proxy fix, `r561-memory-floor` passed after the negative-percentage regex fix; the amended `96181d12` is the tested tree for those two fixes).
- CI run `52502436137` on `97736859`: success, 32 of 32 jobs green. The earlier code-commit run `52497594717` was cancelled when a proof commit superseded it, after 27 of 28 jobs were green.
- Startup/memory gate `52501631216` (on `bd6e69e0`) and `52502435849` (on `97736859`, success): cold 542.89 ms (limit 800), rss 102.03 MB (limit 218), rss100 139.70 MB (limit 270); raw 156.79 ms, cached 81.78 ms, delta 75.01 ms, cached faster 47.84%; derived limits from 5 GitHub artifacts (see above).
- Artifacts: `tool-group-latency-52497592147` (id `18135101406`) and `startup-profile-52497592147` (id `18134059229`).

## Commits

- R568 code/docs/site commit: `96181d12`
- Gate evidence commit (previous proof commit): `bd6e69e0`
- Final proof commit: the commit that adds this record after `bd6e69e0`.

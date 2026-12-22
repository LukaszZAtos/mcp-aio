# R448 / T173 browser performance and network diagnostics — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, console version `0.1.75`.
Round 40 task **T173 / R448** shipped first: two read-only tools in the existing
`browser` group, on the local Chromium CDP session already provided by the
server. No new dependency, no version bump, no publish, no tag, no gate or
budget change, and the site copy is left for the site chat as requested.

## 1. Deliverables

- `console/agent-env-mcp-server/src/browser/diagnostics.ts`: pure analysis and
  redaction module plus the PerformanceObserver page scripts:
  - `BROWSER_PERF_INIT_SCRIPT` and `BROWSER_PERF_COLLECT_EXPRESSION` collect
    LCP, INP, CLS, TTFB, render-blocking resources, largest elements and long
    tasks in the page;
  - `analyzeBrowserPerformance` computes ratings and insights, each insight
    carrying a concrete `fix`;
  - `redactBrowserUrl` and `redactBrowserText` redact tokens, cookies, URL
    query secrets and generic key/value secrets before output;
  - `buildBrowserNetworkPage` filters and cursor-paginates requests and
    console messages without an unbounded response.
- `console/agent-env-mcp-server/src/browser/cdp.ts`: installs the collection
  script at session start (so navigation is measured from the first load),
  stores per-session diagnostics, and adds `collectPerformance` with optional
  reload and bounded wait.
- `console/agent-env-mcp-server/src/tools/browser.ts`: registers
  `browser_performance` and `browser_network`:
  - `browser_performance`: optional `sessionId`, `reload` (default false),
    `waitMs` 0..15000 (default 800), `detail` `compact`/`full`. Bounded
    response with Core Web Vitals, ratings, insights and fixes, blockers,
    largest elements, long tasks and a raw-trace artifact id. The raw trace is
    written to the existing artifact store when deps are present and the trace
    is redacted.
  - `browser_network`: optional `sessionId`, `kind` `requests`/`console`,
    `filter` max 200 chars, `level`, `failedOnly`, `cursor`, `limit` 1..200
    (default 50). Request rows carry method, redacted URL, status, size,
    duration and failure; console rows carry level, redacted text and source
    location. Always returns one page with total and next cursor.
  - both declare `readOnlyHint: true`, `idempotentHint: true`,
    `destructiveHint: false`, `openWorldHint: false`; strict schemas with
    `additionalProperties: false` and bounded fields; and a clear
    `No browser session is attached.` error when no session exists (or a
    `No sessionId given and multiple browser sessions are attached.` error
    listing the ids).
  - session resolution: omitted `sessionId` auto-selects the single attached
    session; multiple sessions require `sessionId`.
- `console/agent-env-mcp-server/src/tools/env.ts`: both tools added to the
  `browser` group (and therefore the `full` profile; `gateway` stays at five entries).
- `console/agent-env-mcp-server/src/runtime.ts`: passes `artifacts` and
  `context` to `registerBrowserTools` for raw-trace spill.
- `console/tests/browser-probe.test.ts`: extended offline tests (still inside
  the existing suite, so the suite count stays 88):
  - CDP response probes and page script collection (no live network);
  - redaction of bearer/API tokens, cookies and secret URL parameters;
  - LCP/INP/CLS/TTFB ratings, render blockers, largest elements, long tasks
    and insight fix text;
  - network request and console filtering, level/failedOnly, cursor
    pagination and hard limit 200;
  - tool registration, annotations, strict schema limits and <=8 top-level
    fields;
  - no-session clear error and artifact spill with redacted raw trace.
- Regenerated artifacts:
  - `console/docs/proof-agent-ux/tools-snapshot.json` (full 385);
  - `src/profile-token-cost.generated.json` and
    `console/docs/profile-token-cost.md` (full: 388 tools, 659,170 chars,
    164,793 estimated tokens);
  - `console/scripts/context-cost-prefix-hashes.json` and
    `console/docs/context-cost-model.md` / `console/docs/tool-discovery.md` /
    `README.md` profile table (full: 385 entries, 659,186 bytes, 188,786 r50k
    tokens, snapshot estimate 134,335);
  - `console/docs/capability-map.md`, `console/docs/host-schema-scan.md`
    (388 tools, 26 `propertyNames`, 29 `anyOf`, depth 9, max 4,616 bytes);
  - `console/surface-pin.json` and security scan report
    (`poisoningTools=385`, `surfacePin=match`, `surfaceManifest=match`,
    high=0);
  - site facts and generated files in the repo: `src/facts.ts` (384),
    `src/chart-data.ts`, `src/profile-data.ts`, `src/catalog-data.ts`,
    `src/cost-data.ts`, `src/calculator-evidence.generated.ts`,
    `src/accuracy-data.ts`, `src/learning-data.ts`,
    `console/agent-env-mcp-server/src/lib/schema-tokens.generated.ts`,
    `src/tools-catalog.generated.json` (388 group entries for 385 distinct
    tools), `src/features.generated.json`, `src/agent-skill.generated.json`,
    `src/troubleshooting.generated.json`, `src/verified.generated.json`,
    `src/i18n/structured-data.generated.ts`, `src/build-id.ts`, and counts in
    the READMEs/skills/docs and existing tests;
  - `console/docs/proof-agent-ux/eval.json` discovery full values
    (134,335 schema, 134,347 average, 134,361 max, 6,448,657 total, ratio
    59.2).
- `console/CHANGELOG.md`: one entry under `Unreleased`.
- `console/docs/continuous-improvement-tasks.json`: round 40 `landed` 2, T173
  `status: landed`, note added; older rows unchanged.

## 2. Behavior and limits

- `browser_performance` returns compact data by default (`detail: compact`):
  vitals with numeric value, rating (`good`/`needs-improvement`/`poor` or
  `unknown`), and unit; render-blocking resources; up to the largest element
  rows; long tasks; and insights with `id`, `severity`, `title`, `detail`,
  `fix`. `detail: full` includes the bounded trace fields; the complete raw
  trace is always spilled to the artifact store (`artifact://...`) with the
  redactor applied.
- `browser_network` never returns more than the requested page: default
  `limit` 50, maximum 200, `cursor` is an opaque offset, and totals plus
  `nextCursor` are returned. Filters are applied before pagination. URLs and
  console text are redacted before rows are built.
- Both tools refuse clear no-session cases and never open a browser or make a
  network request themselves; they only read the attached local session.

## 3. Offline test run and gates

| Check | Command | Observed result |
| --- | --- | --- |
| Browser diagnostics test | `cd console && npx tsx tests/browser-probe.test.ts` | exit 0; `PASS browser diagnostics...` |
| Full tests | `cd console && npm test` | exit 0; all 88 all-in-one MCP platform test suites passed, including the extended browser diagnostics test |
| Lint / typecheck | `cd console && npm run lint` | exit 0 |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0; 29 files, 171 links, 59 anchors, 27 numbers, 88/88 documented tools, 388 tools in 52 groups |
| Facts | `cd mcp-aio && MCP_AIO_DIR=. npm run check:facts` | exit 0; 0.1.75, 388 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles |
| Generated artifacts | `cd console && npm run verify:generated` | exit 0; 17/17 fresh after the final security scan |
| Security scan | `cd console && npm run security:scan` | exit 0; `high=0 medium=114 files=396 packages=391 poisoningTools=385 poisoningSkills=7 surfacePin=match surfaceManifest=match` |
| Whitespace | `cd mcp-aio && git diff --check` | exit 0 (no output) |

Manual spot checks on the new code path:

- `npx tsx tests/browser-probe.test.ts` exercises analysis, redaction,
  pagination, registration, annotations, schema field limit and no-session
  error entirely offline.
- `npx tsx scripts/context-cost-check.mts --live --write-hashes` reported all
  7 profiles byte-identical across repeat calls and restart; gateway stays at
  five entries / 2,554 r50k tokens, full is 388 tools / 188,786 r50k tokens.
- `npm run surface:pin` reported `tools=385 skills=7 blocking=0 warnings=0`.

## 4. What the website should say

Owner asked that website wording for the feature go into this list; this chat
does not edit the site copy (the site chat owns it). Suggested wording:

- **Browser diagnostics in the browser group.** Two new read-only tools,
  `browser_performance` and `browser_network`, work on the existing local
  Chromium session with no new dependency.
- **Measure pages instead of guessing.** `browser_performance` traces the
  active page and returns Core Web Vitals (LCP, INP, CLS, TTFB),
  render-blocking resources, largest elements and long tasks; every insight
  comes with what to fix, the output is bounded, and the raw trace is saved in
  the artifact store.
- **See network and console failures.** `browser_network` lists requests with
  method, URL, status, size, duration and failures, plus console messages;
  text, level and failed-only filters work with cursor pagination (default 50,
  max 200), so one response is never unbounded.
- **Safe output.** Tokens, cookies and secret query values are redacted,
  annotations are honest (`readOnlyHint: true`, `idempotentHint: true`), input
  schemas are strict and bounded, and the tools give a clear
  `No browser session is attached.` error.
- **Tool count and profile.** 388 tools in 52 groups (up from 382); the two
  tools are in the `browser` group and the `full` profile, while `gateway`
  stays at its five entries and version 0.1.75 is unchanged.
- **Example and score rule.** Show one real trace example with LCP/INP/CLS and
  a failed request plus measured before/after timing once a real page trace
  is captured; do **not** claim a performance score from this delivery,
  because the tests here are offline and no live website trace was recorded.

## 5. Owner decisions

- **Website feature copy:** publish the wording above in the site chat; no
  site files here were edited for feature copy.
- **Sample trace and score:** decide whether to capture a real page trace for
  a public example; only then publish a score/timing claim.
- **Remaining round 40 queue:** T174 and T176-T187 are unchanged; T175/R450 landed in a parallel chat and is preserved; no other task or
  version/publish decision is included in R448.

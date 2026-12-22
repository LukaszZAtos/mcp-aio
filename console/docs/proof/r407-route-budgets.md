# R407 console route budgets and the next entry-closure cut

## 1. What changed

R391 cut the default route by lazy-loading five language catalogs. R407 adds a budget for every route and takes the remaining entry closure down again.

The measurement showed that the entry chunk still held the full Polish catalog: 7,884 keys, about 202,615 B gzip of the 238,213 B gzip entry chunk after R391. The overview screen shows only the shell and overview words. The other keys belong to the 51 lazy view routes.

- `console/scripts/i18n-build.mts` now also generates a split Polish catalog:
  - `console/src/lib/locales/pl.core.ts` holds the 508 keys used by the shell, the overview screen and shared shell components.
  - `console/src/lib/locales/pl-split/*.ts` holds one small chunk per view route with the keys that route needs.
  - `console/src/lib/locales/pl.sections.ts` maps each route id in `src/App.tsx` to the lazy loader of its view chunk. Routes that share a view share a chunk. The default overview route has no loader because its keys are in the core.
  - `console/src/lib/locales/pl.rest.ts` holds keys the browser does not reference (server-side and unreferenced keys). It loads only when `loadLang('pl')` asks for the full catalog (tests, audits and tools).
  - The full `console/src/lib/locales/pl.ts`, and `en`, `de`, `es`, `uk`, `fr`, stay generated as before for the server locale tables, tests and tools.
- `console/src/lib/i18n.ts` starts the Polish catalog with the core keys. `loadBootLang('pl')` loads only the core; another language still loads its one lazy catalog. `loadSectionLang(route)` loads that route's Polish chunk and merges it. `loadLangForSection(lang, route)` is the language switch path. `loadLang('pl')` still loads the full catalog for tests and audits.
- `console/src/main.tsx` calls `loadBootLang` before the first render.
- `console/src/App.tsx` wraps the view area in `RouteLangGate`: a non-default route waits for its own Polish catalog chunk in parallel with the lazy view import. The overview route renders immediately. The language switch loads the Polish chunk for the open route before it switches. No route, view, theme, text or layout changed.
- No deploy workflow, release key, RAG code, memory index, auto-update, site file or other gate changed.

Entry chunk after R407: 49,889 B gzip (was 238,213 B gzip before R407). Default route after R407: **129,342 B JS gzip** (was **317,666 B JS gzip** on the same `main` commit before R407; 317,702 B in the R391 proof and the unchanged default-route budget baseline).

## 2. Per-route budgets

`console/scripts/chunk-report.mjs` is extended:

- The default-route budget stays exactly as R391 set it: baseline **317,702 B JS gzip + 5% = 333,587 B**. `--check-budget` fails if that baseline is changed.
- Every other route has an entry in the generated `console/scripts/chunk-budgets.json`. `--write-budgets` measures each route and sets its baseline to the measured JS gzip plus the same 5% headroom, one entry per route. The default route entry keeps the fixed 317,702 B baseline.
- `--check-budget` reads that file, prints all 52 routes and limits, and fails with the route name and both numbers:
  `FAIL <route>: measured <n> B JS gzip > limit <m> B (baseline <b> B + 5%).`
- `--write-budgets` also writes `console/docs/chunk-budgets.md`, the generated table a human can read with all 52 routes, their measured JS gzip, baseline, limit and CSS gzip.
- `.github/workflows/ci.yml` keeps the `Console chunk budget` job and runs the same `node scripts/chunk-report.mjs --check-budget`; the job description and step name now say it covers every route.

Routes with their own budget: **52** (the unchanged default-route budget plus 51 new per-route entries).

Passing check on the final tree:

```
Per-route JS gzip budgets: 52/52 pass; default route (overview) measured 129342 B, budget 333587 B (baseline 317702 B + 5%).
```

## 3. Negative test

To prove the gate catches a quiet heavy import, `FeedbackView.tsx` (route `feedback`, which does not use d3 today) temporarily got a static `import * as d3 from 'd3'` with a top-level reference so the bundler keeps it. Then:

```
$ cd console && node scripts/chunk-report.mjs --check-budget
exit 1

| feedback | FeedbackView | 228415 | 135501 | 142276 | FAIL |
...
Per-route JS gzip budgets: 43/52 pass; default route (overview) measured 129426 B, budget 333587 B (baseline 317702 B + 5%).
...
FAIL feedback: measured 228415 B JS gzip > limit 142276 B (baseline 135501 B + 5%).
FAIL heatmap: measured 228712 B JS gzip > limit 182528 B (baseline 173837 B + 5%).
FAIL health: measured 228827 B JS gzip > limit 182645 B (baseline 173948 B + 5%).
FAIL graph: measured 249264 B JS gzip > limit 204086 B (baseline 194368 B + 5%).
FAIL memory-fusion: measured 229355 B JS gzip > limit 183204 B (baseline 174480 B + 5%).
```

`feedback` is named with both numbers. Eight other routes that already use the shared `vendor-visuals` chunk also failed because the temporary d3 import pulled more d3 modules into that shared chunk. The import was removed afterwards and the final tree passes 52/52.

## 4. Before and after per route

Before: `main` at `7380bf00` (the commit this work started from), built with `node scripts/chunk-report.mjs`. After: the final R407 tree built with the same script after the split. JS gzip is the initial entry closure plus that route's view closure (including its lazy Polish catalog chunk in the route closure); CSS gzip is reported separately and is unchanged at 19,240 B for every route. All 52 sidebar routes are listed.

| Measurement | Before R407 | After R407 | Change |
| --- | ---: | ---: | ---: |
| Default route (`overview`) JS gzip | 317,666 B | 129,342 B | **-188,324 B (-59.3%)** |
| Shared entry `index-*.js` gzip (level 9) | 238,213 B | 49,889 B | -188,324 B (-79.1%) |
| Heaviest route (`orchestrator`) JS gzip | 386,897 B | 198,573 B | **-188,324 B (-48.7%)** |
| Lowest route JS gzip | 317,666 B | 131,484 B (quality) | -188,324 B or more |
| Highest route JS gzip | 386,897 B | 198,573 B | -188,324 B |
| Routes that grew | — | **0 of 52** | — |

| Route | Before R407 JS gzip (B) | After R407 JS gzip (B) | Change (B) | Reduction | Budget after +5% (B) | CSS gzip (B) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| overview | 317,666 | 129,342 | -188,324 | 59.3% | 333,587 | 19,240 |
| product | 320,580 | 132,255 | -188,325 | 58.7% | 138,867 | 19,240 |
| agent-efficiency | 327,367 | 139,043 | -188,324 | 57.5% | 145,995 | 19,240 |
| agent-setup | 327,165 | 138,840 | -188,325 | 57.6% | 145,782 | 19,240 |
| agents | 327,373 | 139,049 | -188,324 | 57.5% | 146,001 | 19,240 |
| inference | 365,263 | 176,940 | -188,323 | 51.6% | 185,787 | 19,240 |
| workflows | 330,456 | 142,131 | -188,325 | 57.0% | 149,237 | 19,240 |
| prompts | 321,888 | 133,564 | -188,324 | 58.5% | 140,242 | 19,240 |
| mcp-catalog | 352,258 | 163,934 | -188,324 | 53.5% | 172,130 | 19,240 |
| mcp-fleet | 334,267 | 145,943 | -188,324 | 56.3% | 153,240 | 19,240 |
| dojo | 381,334 | 193,578 | -187,756 | 49.2% | 203,256 | 19,240 |
| brainstorming | 327,407 | 139,082 | -188,325 | 57.5% | 146,036 | 19,240 |
| coordination-hub | 341,829 | 153,505 | -188,324 | 55.1% | 161,180 | 19,240 |
| orchestrator | 386,897 | 198,573 | -188,324 | 48.7% | 208,501 | 19,240 |
| collaboration | 323,853 | 135,528 | -188,325 | 58.2% | 142,304 | 19,240 |
| interaction-log | 322,386 | 134,062 | -188,324 | 58.4% | 140,765 | 19,240 |
| dojo-scheduler | 323,027 | 134,703 | -188,324 | 58.3% | 141,438 | 19,240 |
| timeline | 325,976 | 137,652 | -188,324 | 57.8% | 144,534 | 19,240 |
| batches | 371,830 | 183,504 | -188,326 | 50.6% | 192,679 | 19,240 |
| approvals | 332,066 | 143,742 | -188,324 | 56.7% | 150,929 | 19,240 |
| sandboxes | 325,405 | 137,080 | -188,325 | 57.9% | 143,934 | 19,240 |
| git | 321,222 | 132,897 | -188,325 | 58.6% | 139,541 | 19,240 |
| database | 321,476 | 133,152 | -188,324 | 58.6% | 139,809 | 19,240 |
| automations | 323,549 | 135,224 | -188,325 | 58.2% | 141,985 | 19,240 |
| skills-evals | 335,044 | 146,720 | -188,324 | 56.2% | 154,056 | 19,240 |
| skill-matrix | 324,241 | 135,917 | -188,324 | 58.1% | 142,712 | 19,240 |
| training | 363,683 | 175,361 | -188,322 | 51.8% | 184,129 | 19,240 |
| agent-ux-eval | 321,581 | 133,256 | -188,325 | 58.6% | 139,918 | 19,240 |
| quality | 319,811 | 131,484 | -188,327 | 58.9% | 138,058 | 19,240 |
| learning | 323,308 | 134,983 | -188,325 | 58.2% | 141,732 | 19,240 |
| search | 320,300 | 131,976 | -188,324 | 58.8% | 138,574 | 19,240 |
| feedback | 323,817 | 135,494 | -188,323 | 58.2% | 142,268 | 19,240 |
| consents | 321,907 | 133,584 | -188,323 | 58.5% | 140,263 | 19,240 |
| discovery | 321,631 | 133,306 | -188,325 | 58.6% | 139,971 | 19,240 |
| deliveries | 323,748 | 135,424 | -188,324 | 58.2% | 142,195 | 19,240 |
| call-health | 321,467 | 133,142 | -188,325 | 58.6% | 139,799 | 19,240 |
| costs | 323,286 | 134,963 | -188,323 | 58.3% | 141,711 | 19,240 |
| skills | 321,734 | 133,409 | -188,325 | 58.5% | 140,079 | 19,240 |
| audit | 322,304 | 133,980 | -188,324 | 58.4% | 140,679 | 19,240 |
| heatmap | 362,154 | 173,829 | -188,325 | 52.0% | 182,520 | 19,240 |
| health | 362,265 | 173,939 | -188,326 | 52.0% | 182,635 | 19,240 |
| reflections | 331,527 | 143,203 | -188,324 | 56.8% | 150,363 | 19,240 |
| graph | 382,685 | 194,362 | -188,323 | 49.2% | 204,080 | 19,240 |
| memory-fusion | 362,797 | 174,472 | -188,325 | 51.9% | 183,195 | 19,240 |
| workspace | 334,199 | 145,876 | -188,323 | 56.4% | 153,169 | 19,240 |
| cloudflare | 324,480 | 136,156 | -188,324 | 58.0% | 142,963 | 19,240 |
| access | 322,850 | 134,527 | -188,323 | 58.3% | 141,253 | 19,240 |
| agent-panel | 327,387 | 139,063 | -188,324 | 57.5% | 146,016 | 19,240 |
| mcp-apps | 335,993 | 147,668 | -188,325 | 56.1% | 155,051 | 19,240 |
| optimization-journal | 326,665 | 138,341 | -188,324 | 57.7% | 145,258 | 19,240 |
| cost-attribution | 332,451 | 144,126 | -188,325 | 56.6% | 151,332 | 19,240 |
| knowledge-vault | 332,451 | 144,126 | -188,325 | 56.6% | 151,332 | 19,240 |

The same table with the measured values and limits is in the generated `console/docs/chunk-budgets.md`.

## 5. Throttled measurements

Profile: simulated slow 4G (1.6 Mbps down, 750 kbps up, 150 ms RTT), 4x CPU slowdown, cache disabled, fresh browser context per run, demo console with the UI token. Each number is the median of 3 cold runs. Before is commit `7380bf00`; after is the R407 tree before the last upstream commits landed (upstream changes since then touch Dojo error strings, updater staging and server cleanup; the 52-route build shifted by at most 124 B and all budgets still pass). `first paint` is the browser first-contentful-paint from navigation start; `usable` is the time from navigation start until the route's content is rendered and no loading status is shown. The login form is part of the cold load in both runs.

| Route | Before first paint (ms) | After first paint (ms) | Before usable (ms) | After usable (ms) | Usable change (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| overview | 2752 | 1704 | 3373 | 2155 | -1218 |
| orchestrator | 2820 | 1840 | 3325 | 2319 | -1006 |
| graph | 2684 | 1796 | 3239 | 2336 | -903 |
| dojo | 2852 | 1812 | 3364 | 2339 | -1025 |
| batches | 2748 | 1772 | 3277 | 2243 | -1034 |
| inference | 2852 | 1856 | 3345 | 2492 | -852 |

All six measured routes are faster after the change in both first paint and time to usable. No route was worse, so nothing was reverted.

## 6. R381 checks

- **Axe, dark and light, keyboard:** `npx tsx scripts/r381-a11y-check.mts` passed on the R407 built console: `R381_A11Y ok: 21 routes x 8 themes, 23 link checks, 33 screenshots` (0 axe nodes in all 8 themes; table arrow navigation and the Settings dialog focus trap/Escape/focus return included). The generated R381 shots were restored after reading the result so this commit stays focused on R407.
- **Widths in six languages:** `npx tsx scripts/i18n-widths.mts` passed on the R407 built console: exit 0, `Width proof passed: no overflow, no new Polish in English, no layout QA findings.` It walked the console at 375, 768, 1024 and 1440 pixels in all six languages and wrote 1200 screenshots; the generated `docs/proof-i18n` files and shots were restored after reading the result.
- **Polish coverage:** a browser walk over all 52 routes in Polish and a language switch English to Polish on `orchestrator` found zero missing translations and zero error boundary failures.

## 7. Gates

Run from `console/` unless noted, on the final rebased tree.

| Gate | Result |
| --- | --- |
| `npm test` | PASS (exit 0) — `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` |
| `npm run lint` (`tsc --noEmit`) | PASS (exit 0) |
| `npm run build` | PASS (exit 0) — Vite client plus `build:server` |
| `npm run i18n:gate` | PASS (exit 0) — 115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths |
| `npm run verify:docs` (from `agent-env-mcp-server/`) | PASS (exit 0) — every link resolves, every anchor exists, every number matches the registry |
| `npm run check:facts` | PASS (exit 0) — `0.1.75 with 387 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles` |
| `npm run verify:generated` | PASS (exit 0) — `11/11 artifacts fresh` |
| `npm run security:scan` | PASS (exit 0) — `high=0 medium=113 files=382 packages=391`, report regenerated for the added generated locale files |
| `node scripts/chunk-report.mjs --check-budget` | PASS (exit 0) — `52/52 pass`, default route 129,342 B under 333,587 B |
| `node scripts/check-budget.mjs` (from repo root) | PASS (exit 0) — `check-budget: within budget` |
| `npx tsx scripts/r381-a11y-check.mts` | PASS (exit 0) — 0 axe nodes on 21 routes x 8 themes; 23 link checks; keyboard checks; 33 screenshots |
| `npx tsx scripts/i18n-widths.mts` | PASS (exit 0) — no overflow, no new Polish in English, no layout QA findings |
| `git diff --check` | PASS (exit 0) |

## 8. CI

R407 was committed as `3cb56abb` (`R407: add per-route console chunk budgets and split the Polish catalog`) with the follow-up `94b3d52b` (`R407: refresh localized console captures and generated site files`) on base `2463fc57`, then pushed to `main`.

- Push CI run on `94b3d52b` (https://github.com/LukaszZAtos/mcp-aio/actions/runs/50679298740) failed in Node 20/22/24, Documentation claims, Root site, Operator console and Dependency and surface scan. The causes were not in R407 code: another commit on `main` (R413 proof) cited a file that was no longer present, and the screenshot manifest recorded the pre-amend commit hash, which a fresh CI clone cannot resolve. Both were fixed on `main` by `fcc7756c` and `dd19956a` (the latter recaptured the six console screenshots from reachable history). The R407 jobs `Console chunk budget` and `Console widths` passed in that run.
- Manual `workflow_dispatch` of `ci.yml` on current `main` at `fbb4af03` (which contains all R407 commits): https://github.com/LukaszZAtos/mcp-aio/actions/runs/50682232244 — **success**, all **23 of 23 jobs** passed, including `Console chunk budget`, `Console widths`, `Node 20`, `Node 22`, `Node 24`, `Documentation claims`, `Root site`, `Operator console`, `Dependency and surface scan`, `Real Chromium`, `Real Docker` and `Context cost claims`.
- Check-runs on `fbb4af03`: 23 total, 23 success. The site checks that stay red on deploy credentials are in separate workflows, not in `ci.yml`: Lighthouse `Page against the repository` and `Scores against the budget`, and `Deploy production site` in the site version workflow. They fail on the missing deployment and Lighthouse credentials and are unrelated to R407.

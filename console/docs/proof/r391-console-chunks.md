# R391 console chunks: lazy language catalogs and the default-route budget

## 1. Why the shared chunk was heavy

The R391 baseline build showed one shared entry chunk, `dist/assets/index-vxaeWcgw.js`, at **3,775,293 B raw / 1,288,385 B gzip (gzip level 9)**. The view routes were already lazy: `console/src/App.tsx` had 51 `lazy()` imports and only `OverviewView` in the entry. The D3/motion vendor chunk was not in the initial route closure; it loaded only with the routes that use it.

The real weight was the six language catalogs in `console/src/lib/i18n.ts`. The module statically imported `pl`, `en`, `de`, `es`, `uk` and `fr`; their source files are about 200 kB gzip each, and they made up about 97% of the entry chunk. Every route downloaded all six catalogs even though a screen shows one language.

## 2. What changed

- `console/src/lib/i18n.ts` now statically imports only the default Polish catalog. The other five catalogs (`en`, `de`, `es`, `uk`, `fr`) are separate dynamic-import chunks loaded by a new `loadLang(lang)` function, cached per language, with in-flight promise sharing.
- `console/src/main.tsx` awaits `loadLang(readLang())` before the first render, so a saved `console.lang` or `?lang=xx` still paints in the requested language on the first screen. If a non-default chunk cannot load, it falls back to Polish instead of rendering missing keys.
- `console/src/App.tsx` makes the language switch load the chosen catalog first, keeps the current language until it is ready, and ignores a stale click if a newer language was picked. The Settings radio still switches in place without a reload and still saves `console.lang` and updates a pinned `?lang=`.
- `console/scripts/chunk-report.mjs` is the reproducible measurement: it runs `vite build` with the manifest, parses the 52 route ids and view imports from `src/App.tsx`, and sums the gzip-9 bytes of the entry closure plus each route's lazy view closure (JavaScript and CSS kept separate).
- No view behavior, route name, translation text, server route, root site file, RAG code, memory gate or deploy workflow changed. The root site's own budget is not touched; `node scripts/check-budget.mjs` still exits 0.

The five non-default catalog chunks after the split (gzip level 9, not loaded on the default route): `en` 193,270 B, `de` 210,741 B, `es` 205,797 B, `fr` 209,962 B, `uk` 232,048 B. The final entry `dist/assets/index-B4ume1ay.js` is 711,017 B raw / 238,249 B gzip. The lazy view chunks keep their existing per-route boundaries; routes that use D3/motion still load `vendor-visuals` only when they open.

## 3. Before and after per route

Before: main at the start of R391 (`63aa6a21`), built with `node scripts/chunk-report.mjs`. After: the final R391 tree rebased on current `main`, built with the same script. JS gzip is the initial entry closure plus that route's view chunk closure; CSS gzip is reported separately and did not change. All 52 sidebar routes are listed.

| Measurement | Before R391 | After R391 | Change |
| --- | ---: | ---: | ---: |
| Default route (`overview`) JS gzip | 1,367,838 B | 317,702 B | **-1,050,136 B (-76.8%)** |
| Shared entry `index-*.js` gzip (level 9) | 1,288,385 B | 238,249 B | -1,050,136 B (-81.5%) |
| Default route CSS gzip | 19,240 B | 19,240 B | 0 B |
| Lowest route JS gzip | 1,367,838 B | 317,702 B | -1,050,136 B |
| Highest route JS gzip | 1,437,067 B | 386,932 B | -1,050,135 B |
| Routes that grew | — | **0 of 52** | — |

**Target check:** the default route must load at least 40% less JS. It loads **76.8% less**: 1,367,838 B before, 317,702 B after. No route grew; the largest after size is still below the smallest before size.

| Route | Before JS gzip (B) | After JS gzip (B) | Change (B) | Reduction | After CSS gzip (B) |
| --- | ---: | ---: | ---: | ---: | ---: |
| overview | 1,367,838 | 317,702 | -1,050,136 | 76.8% | 19,240 |
| product | 1,370,750 | 320,614 | -1,050,136 | 76.6% | 19,240 |
| agent-efficiency | 1,377,538 | 327,402 | -1,050,136 | 76.2% | 19,240 |
| agent-setup | 1,377,335 | 327,197 | -1,050,138 | 76.2% | 19,240 |
| agents | 1,377,544 | 327,408 | -1,050,136 | 76.2% | 19,240 |
| inference | 1,415,345 | 365,210 | -1,050,135 | 74.2% | 19,240 |
| workflows | 1,380,626 | 330,490 | -1,050,136 | 76.1% | 19,240 |
| prompts | 1,372,059 | 321,922 | -1,050,137 | 76.5% | 19,240 |
| mcp-catalog | 1,402,429 | 352,292 | -1,050,137 | 74.9% | 19,240 |
| mcp-fleet | 1,384,438 | 334,302 | -1,050,136 | 75.9% | 19,240 |
| dojo | 1,431,427 | 381,366 | -1,050,061 | 73.4% | 19,240 |
| brainstorming | 1,377,577 | 327,441 | -1,050,136 | 76.2% | 19,240 |
| coordination-hub | 1,392,000 | 341,864 | -1,050,136 | 75.4% | 19,240 |
| orchestrator | 1,437,067 | 386,932 | -1,050,135 | 73.1% | 19,240 |
| collaboration | 1,374,023 | 323,887 | -1,050,136 | 76.4% | 19,240 |
| interaction-log | 1,372,557 | 322,421 | -1,050,136 | 76.5% | 19,240 |
| dojo-scheduler | 1,373,198 | 323,062 | -1,050,136 | 76.5% | 19,240 |
| timeline | 1,376,147 | 326,011 | -1,050,136 | 76.3% | 19,240 |
| batches | 1,421,999 | 371,864 | -1,050,135 | 73.8% | 19,240 |
| approvals | 1,382,237 | 332,101 | -1,050,136 | 76.0% | 19,240 |
| sandboxes | 1,375,575 | 325,438 | -1,050,137 | 76.3% | 19,240 |
| git | 1,371,394 | 321,255 | -1,050,138 | 76.6% | 19,240 |
| database | 1,371,647 | 321,510 | -1,050,137 | 76.6% | 19,240 |
| automations | 1,373,720 | 323,584 | -1,050,136 | 76.4% | 19,240 |
| skills-evals | 1,385,215 | 335,079 | -1,050,136 | 75.8% | 19,240 |
| skill-matrix | 1,373,737 | 324,276 | -1,049,461 | 76.4% | 19,240 |
| training | 1,413,855 | 363,719 | -1,050,136 | 74.3% | 19,240 |
| agent-ux-eval | 1,371,751 | 321,614 | -1,050,137 | 76.6% | 19,240 |
| quality | 1,369,980 | 319,844 | -1,050,136 | 76.7% | 19,240 |
| learning | 1,373,479 | 323,342 | -1,050,137 | 76.5% | 19,240 |
| search | 1,370,470 | 320,334 | -1,050,136 | 76.6% | 19,240 |
| feedback | 1,373,987 | 323,852 | -1,050,135 | 76.4% | 19,240 |
| consents | 1,372,077 | 321,941 | -1,050,136 | 76.5% | 19,240 |
| discovery | 1,371,802 | 321,665 | -1,050,137 | 76.6% | 19,240 |
| deliveries | 1,373,919 | 323,781 | -1,050,138 | 76.4% | 19,240 |
| call-health | 1,371,637 | 321,500 | -1,050,137 | 76.6% | 19,240 |
| costs | 1,373,456 | 323,321 | -1,050,135 | 76.5% | 19,240 |
| skills | 1,371,904 | 321,768 | -1,050,136 | 76.5% | 19,240 |
| audit | 1,372,474 | 322,338 | -1,050,136 | 76.5% | 19,240 |
| heatmap | 1,412,324 | 362,188 | -1,050,136 | 74.4% | 19,240 |
| health | 1,412,436 | 362,298 | -1,050,138 | 74.3% | 19,240 |
| reflections | 1,381,697 | 331,560 | -1,050,137 | 76.0% | 19,240 |
| graph | 1,432,855 | 382,720 | -1,050,135 | 73.3% | 19,240 |
| memory-fusion | 1,412,968 | 362,832 | -1,050,136 | 74.3% | 19,240 |
| workspace | 1,384,369 | 334,234 | -1,050,135 | 75.9% | 19,240 |
| cloudflare | 1,374,651 | 324,514 | -1,050,137 | 76.4% | 19,240 |
| access | 1,373,021 | 322,885 | -1,050,136 | 76.5% | 19,240 |
| agent-panel | 1,377,557 | 327,422 | -1,050,135 | 76.2% | 19,240 |
| mcp-apps | 1,386,162 | 336,027 | -1,050,135 | 75.8% | 19,240 |
| optimization-journal | 1,376,766 | 326,700 | -1,050,066 | 76.3% | 19,240 |
| cost-attribution | 1,382,620 | 332,484 | -1,050,136 | 76.0% | 19,240 |
| knowledge-vault | 1,382,620 | 332,484 | -1,050,136 | 76.0% | 19,240 |

## 4. CI budget check

`.github/workflows/ci.yml` has a new job named **`Console chunk budget`** (`console-chunk-budget`). It installs the console lockfile, runs `node scripts/chunk-report.mjs --check-budget`, prints the full per-route table in the job log, and fails when the default route (`overview`) JS gzip size is above **317,702 B + 5% = 333,587 B**.

Local check on the final tree:

```
Default route (overview): 317702 B JS gzip, 19240 B CSS gzip, 336942 B total.
Budget (overview JS gzip): 317702 B <= 333587 B (baseline 317702 B + 5%): PASS.
```

## 5. R381 checks re-run on the touched console

The shell and boot code changed, so the R381 browser proof ran again on the built console:

- **Axe, dark and light:** `npx tsx scripts/r381-a11y-check.mts` audited 21 routes in all 8 themes (dark: phosphor, graphite, nord, contrast; light: paper, sand, solarized, pastel): **0 violations / 0 axe nodes in every theme**, `failures: []`. The audit JSON and 33 screenshots were regenerated under `console/docs/proof/r381-shots/`; the generated R381 shot files were restored after reading the result so this commit stays focused on R391.
- **Keyboard:** the table audit passed on 10 routes with row sets (75 rows total) — ArrowDown/ArrowUp moved the focused row, Home/End and Enter/Space behavior unchanged. The Settings dialog still traps Tab/Shift+Tab, closes on Escape, and returns focus to its opener.
- **Links:** 23 link checks in English + 3 per language on `skills`/`cloudflare` in en/pl/de/es/fr/uk passed; external links still say they open in a new tab.
- **Widths:** `npx tsx scripts/i18n-widths.mts --widths=375,1024` ran all 50 listed routes at **375 px and 1024 px in en/pl/de/es/uk/fr**: **0 of 600 measurements overflow**, 0 Polish words/letters in English, 0 layout QA findings (1,800 checks), final line `Width proof passed: no overflow, no new Polish in English, no layout QA findings.` The generated `console/docs/proof-i18n/` changes were restored after reading the result.
- **Language loading behavior (Chromium check):** opening `overview` in Polish requested only `index`, runtime, `vendor-icons` and `vendor-react` (4 JS files, no other catalog). Switching to German in Settings requested only the `de-*.js` chunk and changed the document title; the saved `console.lang=de` then loaded only the `de` chunk before the German login screen rendered. The `chunk-report` table confirms no route's JS closure includes a non-default catalog.
- **Width script note:** the existing width script lists 50 routes while the sidebar currently has 52 sections (the same two-section gap as before R391); the R381 proof used the same 50-route list. R391 did not add or change any view route.

## 6. Gates

Run on the final rebased tree, from `console/` unless noted.

| Gate | Result |
| --- | --- |
| `npm test` | PASS (exit 0) — `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` |
| `npm run lint` (`tsc --noEmit`) | PASS (exit 0) |
| `npm run build` | PASS (exit 0) — Vite client plus `build:server` |
| `npm run i18n:gate` | PASS (exit 0) — 115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths |
| `npm run verify:docs` (`cd agent-env-mcp-server`) | PASS (exit 0) — every link, anchor, number and console catalogue check passed |
| `MCP_AIO_DIR=. npm run check:facts` (repo root) | PASS (exit 0) — `facts match: 0.1.75 with 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles` |
| `npm run verify:generated` | PASS — 10/10 artifacts fresh (security-scan, capability-map, facts-files, tools-snapshot, context-cost, site-release-history, site-tools-catalog, site-hosts-catalog, site-install-matrix, site-build-id) |
| `npm run security:scan` | PASS (exit 0) — `high=0 medium=112 files=377 packages=394`; report refreshed |
| `node scripts/chunk-report.mjs --check-budget` | PASS — overview 317,702 B <= 333,587 B |
| `npx tsx scripts/r381-a11y-check.mts` | PASS (exit 0) — 0 axe nodes on 21 routes x 8 themes; 23 link checks; 33 screenshots |
| `npx tsx scripts/i18n-widths.mts --widths=375,1024` | PASS (exit 0) — 0/600 overflow, 0 Polish in English, 0 layout findings |
| `node scripts/check-budget.mjs` (repo root) | PASS (exit 0) — `check-budget: within budget`; root site untouched |
| `git diff --check` | PASS |

Rebase note: remote main `31ec8c82` removed the old auto-training optimization record. The existing `topEfficiencyWins` assertion in `self-improvement.test.ts` compared token savings, while `/api/overview/executive-summary` ranks those wins by the weighted efficiency score (`token*1.4 + latency*1.1 + success*1.8`). Without the removed record the two orders differ, so the assertion now checks the weighted score order and keeps the positive token-savings check.

## 7. Files changed

- New: `console/scripts/chunk-report.mjs`, this proof.
- Changed: `.github/workflows/ci.yml` (new `Console chunk budget` job), `console/src/lib/i18n.ts`, `console/src/main.tsx`, `console/src/App.tsx`.
- Tests updated to await `loadLang` before switching catalogs: `console/tests/self-improvement.test.ts`, `console/tests/feedback-view.test.ts`, `console/tests/discovery-view.test.ts`, `console/tests/deliveries-view.test.ts`, `console/tests/usage-learning-view.test.ts`, `console/tests/search-probe-view.test.ts`, `console/tests/console-find.test.ts`, `console/tests/command-palette.test.ts`, `console/tests/rag-search-view.ts`; script updated: `console/scripts/i18n-render.mts`.
- Regenerated: `console/docs/proof-security/dependency-scan.md` after the scan.

## 8. CI

R391 commit `5283a7e7` was pushed to `main` and `ci.yml` was dispatched by hand. Run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50648311743 — completed **success**, 23/23 jobs green, including **`Console chunk budget`** (job https://github.com/LukaszZAtos/mcp-aio/actions/runs/50648311743/job/156286894212) and **`Operator console`** (job https://github.com/LukaszZAtos/mcp-aio/actions/runs/50648311743/job/156286894412).

Check-runs for `5283a7e7` total 53: **51 success**, 2 known failures in the deploy workflow that R391 does not touch: `Page against the repository` and `Deploy production site`.

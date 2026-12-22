# R394 — Initial JS closure cut for real headroom

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work
started from `b7116fae` after `git pull --rebase origin main`; another
`git pull --rebase origin main` runs before commit and rebased the change onto
`85cfc4e0`, which brought other chats' version **0.1.75** and generated site
data. R394 does not bump the version (no bump, publish, tag or force push). The
**102,400 B** limit stays as it is and `scripts/check-budget.mjs` is not
changed.

## Result

| Measure | Before | After | Change |
| --- | ---: | ---: | ---: |
| Initial JS closure (B gzip level 9) | 98,753 | **90,002** | **−8,751** |
| Limit (unchanged) | 102,400 | 102,400 | — |
| Budget left (B gzip) | 3,647 | **12,398** | +8,751 |
| Root `check-budget` main JS | 96.4 kB / 100 kB | 87.9 kB / 100 kB | −8.5 kB |
| Root `check-budget` EN page | 109 kB / 120 kB | 100.4 kB / 120 kB | −8.6 kB |

The cut is **8,751 B gzip** (8.86%), above the required 8,000 B, and lands
under 90,800 B. `npm run build` prints `within budget` with the same 100 kB
main JS and 120 kB EN page guards.

## 1. Measuring the first paint

`scripts/initial-closure.mjs` is a dependency-free Node script. It reads the
entry script from `dist/client/index.html`, follows static imports through
`dist/client/assets/*.js`, and prints every chunk in the initial closure with
raw bytes, gzip level 9 bytes (the same measure as `scripts/check-budget.mjs`),
all static importers, and the on-demand chunks that share the module. It also
audits static section imports in `src/pages/Home.tsx` and `src/App.tsx` against
a role table, so it names every static section that is below the fold,
click-only or route-only.

Source audit before this change:

- `Home.tsx` static: `Hero` (first paint), `Cost` (below the fold),
  `Catalogue` (below the fold: comparison tables, profile bars, group bars,
  `OneServer` diagram, scroll-drawn charts), `CatalogSearch` (click-only shell;
  its panel was already lazy), `Inside` (below the fold: themes/languages
  tables, keys chart, `Fold`).
- `App.tsx` static: `Footer` (below the fold), `NotFound` (404 route only).

### Before: clean `main` initial closure

Measured from the built site before the first edit (build at `b7116fae`,
source of the reported 98,753 B baseline; the final rebase onto `85cfc4e0`
changed other chats' generated site data and version only).

| Chunk | Raw B | Gzip level 9 B | Imported by (initial closure) | What it carried |
| --- | ---: | ---: | --- | --- |
| `chart-data-DFFMyp_U.js` | 1,422 | 419 | `index`, `cx` | group counts for the charts (below the fold) |
| `cx-Ccu2DPEl.js` | 41,194 | 15,569 | `index` | React runtime, i18n/base copy, SEO and preload helpers |
| `facts-D3JG-oNh.js` | 3,964 | 1,878 | `index`, `cx` | facts, measured results and profile numbers |
| `index-CtzD_5kk.js` | 272,088 | 80,887 | `index.html` | app shell, Hero, Cost, Catalogue, CatalogSearch, Inside, Footer, NotFound |
| **Total** | **318,668** | **98,753** | | |

### After: final built closure

Command: `node scripts/initial-closure.mjs` on the final build.

| Chunk | Raw B | Gzip level 9 B | Imported by (initial closure) | Shared with on-demand chunks |
| --- | ---: | ---: | --- | --- |
| `index-DCy5PN5u.js` | 284,490 | 90,002 | `index.html` | 48 on-demand chunks (static import target: React/i18n/components) |
| **Total** | **284,490** | **90,002** | | |

Source audit after this change: `Home.tsx` static sections are only `Hero`
(first paint); `App.tsx` keeps `Nav` (first paint), `Home` (first paint) and
`Footer` (below the fold); `NotFound` is lazy. `Home.tsx` now has 28 deferred
section imports, including `Cost`, `Catalogue`, `CatalogSearch` and `Inside`.

## 2. What moved off the first paint

`src/pages/Home.tsx` now uses the existing `deferred(...)` helper
(`IntersectionObserver` with `800px` root margin plus the first scroll) for
four sections that were static before:

| Moved work | Section id | On-demand chunk (raw B / gzip level 9 B) | Why it can leave the first paint |
| --- | --- | --- | --- |
| `Cost` | `savings` | `Cost-B1Y902r4.js` 3,494 / 1,275 | below the fold; ledger rows, budget stats and `StatText`/`FeatureGlyph` |
| `Catalogue` | `tools` | `Catalogue-eLRWSg1F.js` 16,426 / 4,449 | below the fold; comparison tables, `OneServer`, profile data, chart drawing, `Bars`, `GroupBars` |
| `CatalogSearch` | `catalog-search` | `CatalogSearch-8G9ngsWS.js` 2,456 / 1,138 | click-only shell; the panel stays lazy in `CatalogSearchPanel-DAwo6YUm.js` (129,808 / 15,211) |
| `Inside` | `inside` | `Inside-BOTagfxh.js` 5,726 / 1,663 | below the fold; themes/languages tables, keys chart, `Fold` |
| `NotFound` | `/` 404 route | `NotFound-CSlG7pX7.js` 1,578 / 677 | 404 route only; loaded with `React.lazy` and `<Suspense fallback={null}>` in `src/App.tsx` |

The shared animation and chart helpers are also outside the initial closure
and load with the lazy sections: `Bars-3kJGSJJe.js` (2,080 / 976),
`useDraw-CHJXVnP2.js` (930 / 585), `profile-data-Ezu2qNv1.js` (1,770 / 644),
`Fold-B0PitEgn.js` (569 / 369) and `RichText-ywtEeZD0.js` (354 / 262).
`Footer` remains static.

### What cannot move without changing first paint, with numbers

- The initial chunk is **90,002 B gzip / 284,490 B raw**. It contains the
  first-paint app shell (`Home`, `Hero`, `Nav`, `Footer`, router/SEO) and the
  runtime (`React`, `ReactDOM`, i18n and base English copy). Vite module
  analysis shows `src/i18n/en.ts` alone contributes about **31.8 kB** of
  minified source to the entry; it is the base `Copy` type shared by all six
  languages and is needed for the first-paint copy and tests. Moving Hero,
  Nav, the runtime or base copy would change what the visitor sees on first
  paint.
- `Footer` is below the fold, but a measured lazy-Footer attempt raised the
  closure from **90,005 B to 91,336 B gzip (+1,331 B)**: Vite split the shared
  runtime/base copy into `cx-1BCawypG.js` (15,520 B gzip), `facts` (1,878 B),
  `chart-data` (419 B) and `index` (73,519 B). That split costs more than the
  footer saves, so the attempt was reverted and Footer stays static.

## 3. No regression checks

### Chromium QA, 375/1024 px, six languages, dark and light

Real Chromium (Playwright `chromium_headless_shell` 1194) against the final
built preview. **48 route cases**: 6 languages (`en`, `pl`, `de`, `es`, `fr`,
`uk`) × 2 widths (375 px, 1024 px) × 2 OS colour schemes (dark, light), for
both `/` (24) and `/r394-no-such-page` (24).

- **First paint:** on EN `/`, the only JS request at the top is
  `index-DCy5PN5u.js`; 28 below-fold placeholders are `aria-busy` and no
  section chunk loads before the first scroll. Other languages also request
  their existing locale chunk (`pl-*.js`, `de-*.js`, `es-*.js`, `fr-*.js`,
  `uk-*.js`) as before; no section chunk loads before the first scroll.
- **Deferred sections:** after the first scroll all 29 home sections render,
  all `aria-busy` placeholders clear, and `#savings`, `#tools`,
  `#catalog-search`, `#inside` and the footer are present. The click-only
  search panel opens in EN and loads 386 tools in 52 groups (12 initial
  results, counter `386 tools in 52 groups`).
- **Overflow:** document scroll width equals the viewport width in every
  case; maximum section scroll width is 0; **0** visible elements sit outside
  the viewport.
- **Charts draw real data:** 96 chart checks (4 charts × 24 root cases) pass.
  `manifest-chart` has 7 drawn bars and 7 distinct widths;
  `selection-chart` 3/3; `results-tokens-chart` 2/2; `keys-chart` has 6 drawn
  bars (all six languages show the same 7,827 keys, so its bars are correctly
  equal). Across the root cases, all 15 `svg[role="img"]` elements have a
  title and description and no `NaN`/`undefined`; `OneServer` has its 7
  profile labels and 7 circles; `GroupBars` has 52 bars with 13 distinct
  widths, all at `scaleX(1)` after their transition (0 undrawn).
- **No console errors or failed requests** in any case; the 404 route loads
  only `index` plus `NotFound-CSlG7pX7.js` and renders its localized heading.
- **Axe:** `axe-core` run on the full document after all lazy sections and
  charts loaded, no rules filtered, in both dark and light OS colour schemes:
  **0 violations across 48 route scans** (24 root + 24 404) **plus 4 search
  panel scans**, total **52 scans**. The site has one dark palette
  (`color-scheme: dark`, background `rgb(5, 11, 13)`), and both OS colour
  schemes were scanned as in R385/R390.

Full-page axe found one pre-existing duplicate landmark name: `#tools` and
`#tool-catalog` both exposed the region name `386 tools in 52 groups`.
`src/sections/Tools.tsx` now adds a screen-reader-only `— {copy.eyebrow}`
suffix to the lazy Tools heading, so the two regions have unique names with
no visible change. After that fix all 52 scans report 0 violations.

The EN 375 px and 1024 px screenshots of the hero and the moved Catalogue
charts were inspected; the charts show the measured profile values and the
layout has no horizontal overflow.

### Lighthouse on the root page

Local `lighthouse` 13.9.1, desktop preset, same categories and thresholds as
`lighthouserc.json` (performance ≥ 0.95, accessibility 1, best-practices 1,
SEO 1), three runs against the final preview:

| Run | Performance | Accessibility | Best practices | SEO | LCP | CLS | TBT |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 99 | 100 | 100 | 100 | 0.7 s | 0 | 0 ms |
| 2 | 99 | 100 | 100 | 100 | 0.7 s | 0 | 0 ms |
| 3 | 99 | 100 | 100 | 100 | 0.7 s | 0 | 0 ms |
| **Median** | **99** | **100** | **100** | **100** | **0.7 s** | **0** | **0 ms** |

All three runs pass every current threshold; no run warnings.

## Local gate results

| Check | Result |
| --- | --- |
| Root `npm run build` | PASS — `check-budget: within budget`; initial JS 90,002 B gzip; `index-DCy5PN5u.js` 87.9 kB main JS / 100.4 kB EN page |
| Root `npm run typecheck` | PASS |
| Root `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS — 0.1.75, 386 tools / 52 groups, 20 hosts, 88 test suites, 7 client profiles |
| Root `node scripts/check-release-sync.mjs` | PASS — `Site release sync: PASS` (76 releases from CHANGELOG.md) |
| `cd console && npm run lint` | PASS — `tsc --noEmit` |
| `cd console && npm run i18n:gate` | PASS — 115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths |
| `cd console && npm run security:scan` | PASS — `high=0 medium=111 files=373 packages=391 poisoningTools=382 poisoningSkills=6`, report fresh and unchanged |
| `cd console && npm run verify:generated` | PASS — `9/9 artifacts fresh` |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS — verified after this proof update |
| `cd console && npm test` | PASS — exit 0 on the final base `85cfc4e0`; `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` (includes `site-context-optimizer-data.test.ts`) |
| Chromium 375/1024 six-language QA + axe | PASS — 48 route cases, 52 axe scans, 0 violations, 0 overflow, 0 outside viewport, 96/96 chart checks |
| Lighthouse root page | PASS — median 99 / 100 / 100 / 100 |
| `git pull --rebase origin main` before commit | PASS — pulled to `85cfc4e0` immediately before the local commit; rebased again after CI before this proof update |

## CI

Dispatched `ci.yml` on `main` (run
[50639701003](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50639701003),
head `2cab10cf`, containing the R394 code commit `31f728e2`): **success**.
All **22/22** workflow jobs passed, including Root site, Real Chromium, Site
release sync, Documentation claims, Context cost claims, Console widths,
Operator console, Node 20/22/24, Real Docker and Dependency and surface scan.

Check runs on `2cab10cf`: **26 success, 2 failure, 28 total, none pending**.
The two failures are the push-triggered `Deploy production site` and
`Page against the repository` checks (run
[50639697402](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50639697402));
those workflows were not changed or touched, per scope. Commit `7648ec84`
(R399, another chat) landed after the CI run; this proof update only changes
this proof file.

## Files

Site/root: `src/pages/Home.tsx`, `src/App.tsx`, `src/sections/Tools.tsx`,
`src/build-id.ts`, `scripts/initial-closure.mjs`.

Proof: `console/docs/proof/r394-site-closure.md` (added with `git add -f`
because `console/docs/proof/` is ignored).

No console code, RAG code, shared server code, deploy workflow or budget
guard was changed.

# R477 — site memory and search section

Date: 23 Dec 2026. Base at start: `origin/main` at `1fd76f19`. While this work was in progress, `origin/main` advanced to `2bb208aa` (`feat(mcp-apps): add code health and security scan views (R477)`); `git pull --rebase origin main` was run before the commit and brought that commit in (it changed console UI files and some shared lazy-copy files, with conflicts only in `src/build-id.ts` and `console/docs/proof-security/dependency-scan.md`, both regenerated). Final tree is on top of `2bb208aa`. Branch: `freebuff/51724990c6676908840d4277`.

Scope: add a "memory and search" section to the product site, backed by generated data from the repository. No MCP behaviour, host registry, threshold or budget change. `src/product.ts` was restored to the tracked `checked: '21 Dec 2026'` after the build completed, as in R465/R468. The final build id is `81e8cb3c0c598a40` and `node scripts/build-id.mjs --check` passes.

The upstream `2bb208aa` commit changed `console/src` without refreshing the six console hero screenshots, so `build` failed at `check-screenshots` after the merge (`screenshot console-overview-en.png: commit dc5028513fb2 is older than the last console UI change 2bb208aa`). The six hero captures were recaptured from the real console with `node scripts/capture-hero.mjs` (commit `2bb208aa4571`, 397 tools in 53 groups, v0.1.75), rewriting `public/images/hero/console-overview-<lang>.png` and `src/hero.generated.json` (the six PNG SHA-256 values stayed identical, so only `src/hero.generated.json` changed; it now records commit `2bb208aa4571`); `node scripts/check-screenshots.mjs --check` now reports `PASS — 6 localized screenshots match page languages, disk SHA-256 hashes and console UI history`. The updated hero manifest is part of this commit.

## What the section says and where it sits

The section is `<section id="memory-search" data-memory-search>` in `src/sections/MemorySearch.tsx`, a lazy `duo`/`tall` layout on `band-page` between `#knowledge` and `#ai` (`src/sections/layouts.ts`, `src/pages/Home.tsx`). The nav item sits after the catalogue entry (`src/sections/Nav.tsx`) and has a single-word label per language to keep the 1440 nav on one line: `Memory`, `Pami\u0119\u0107`, `Gedächtnis`, `Memoria`, `Mémoire`, `Пам'ять`. Copy lives in six `src/i18n/copy/memory-search-<lang>.ts` modules; the Polish module contains only `\uXXXX` escapes for non-ASCII characters (verified by test and by a non-ASCII byte scan).

The section shows:

- **One memory, many keys** — save (`memory_set`), search (`memory_search`) and recall in plain words, plus list (`memory_list`), read (`memory_get`) and tidy (`memory_consolidate`). It states what a note is (hierarchical key, value, tags), that search matches the key, full words in tags and value (case-insensitive), boosts exact key hits (10) over tag hits (6), and accepts partial words as short as 4 characters. It says search is not semantic and does not use a language model; a shared stem or trigram can find a fact without the exact words.
- **Recall and vector search** — `research` and `full` add `rag_search` (group `rag`), with the local 128-dimension int8 hash embedder (`mcp-aio/local-hash-v2-d128`) and a cosine threshold of 0.25 for a vector-only hit. The copy also states the limits honestly: a shared word, 3-character stem, bigram or glossary term can match, the embedder works offline with no network call, and the frozen question set is the quality gate.
- **Each profile keeps its own notes** — notes are namespaced by the key path before the last slash; `memory_list` with a prefix returns only that profile (`prefix "r344/profile-coding"` example), and dedupe/supersede compares notes within the same namespace so one profile's key never overwrites or supersedes another's. The card uses the real R461 fixture keys `r344/profile-gateway/notes/runbook` and `r344/profile-coding/notes/runbook`, and notes that the gateway profile has no direct memory tool and reaches them through `tool_search`, `tool_describe` and `tool_dispatch`.
- **Animated example** — question "Where does the backup runbook live?" goes in, a `MEMORY_SEARCH` hit returns key `r344/profile-coding/notes/runbook`, then `MEMORY_GET` returns the remembered value "The backup runbook lives in docs/runbook.md and restores from the nightly archive." Animation is CSS/SVG only (`src/styles.css`), uses `transform` and `box-shadow` (text stays fully opaque so contrast is stable at every animation phase), and `@media (prefers-reduced-motion: reduce)` forces the final visible state. No new dependency.
- **Numbers from the server code** — 15 tiles generated from `src/memory.generated.json`, plus the profile chips and source links. The copy only states what those generated values and the source files support.

The footer sources card links `src/memory.generated.json`, `scripts/memory-data.mjs`, `console/agent-env-mcp-server/src/tools/memory.ts`, `console/agent-env-mcp-server/src/tools/rag.ts`, `console/docs/memory-recall.md` and `console/docs/vector-memory.md`.

## Generated data and sources

`scripts/memory-data.mjs` (registered in the root `package.json` build chain after `round40-data.mjs`, and in `console/scripts/verify-generated.mts` as `site-memory`) parses the live tool schemas, namespace/scoring code, limits, RAG constants and recall gate config. `node scripts/memory-data.mjs --check` passes and `verify:generated` reports 21/21 fresh artifacts.

Claims header: version `0.1.75`, `tools: 392`, `groups: 52`, `hosts: 20`, `suites: 88`, `profiles: 7`.

| Fact from generated data | Value |
| --- | --- |
| Group / direct tools | `memory`: `memory_set`, `memory_get`, `memory_search`, `memory_list`, `memory_delete`, `memory_consolidate` (six entries in group `memory`) |
| Profiles listing them directly | 6 of 7: `minimal` 6, `coding` 5, `orchestrator` 6, `research` 6, `ops` 6, `full` 6; `gateway` 0 direct, reaches them via `tool_search`/`tool_describe`/`tool_dispatch` |
| Coding omission | `memory_consolidate` is not in the `coding` profile |
| Note limits | key 200 chars; value 100,000 chars; tag 40 chars; 20 tags per note |
| Duplicate / supersede | near-duplicate threshold 0.85 Jaccard, scoped to the same namespace |
| Search | query 400 chars, tag 60 chars, excerpt 220 chars, context 40 chars; default 20 / max 100 hits; scoring 10 key / 6 tag / 5 value / 4 / 3 / 2 |
| List | default 50 / max 500 rows; prefix max 200 chars |
| Consolidate | 2–50 keys; key 200 chars; batch limit 1–50 (default 20); stale days 1–3650 (default 90); compare 500; groups 50; contradictions 100; chains 100; stale notes 100; chain depth 50 |
| RAG (`rag_search`) | group `rag`, profiles `research` and `full`; query 1–1000 chars; default 8 / max 25 hits; 48 collections max; 8,192 chunks; 16 MiB text / 12 MiB vectors; 8,192 vectors; cosine 0.25; candidate pool 60; lexical scale 5; ASCII cosine weight 0.2; bilingual 1.0; title 1.5; same-file 0.72; min score 0.12 |
| Local embedder | 128 dimensions int8, model `mcp-aio/local-hash-v2-d128`, algorithm `hashed-char3-word-bigram-glossary-v2`, batch 64, char n-gram 3, bigram 0.5, char 0.35, expansion 0.9, variant 0.6 |
| Recall eval | 40 frozen questions (10 tool, 10 doc, 8 constant, 6 proof, 6 memory; frozen 2026-12-19, SHA-256 `c625de1d…`) + 20 paraphrases (4 each; SHA-256 `f5d8e0a3…`); gate: recall@1 ≥ 0.65, recall@5 ≥ 0.85, median ≤ 250 ms, p95 ≤ 400 ms |

Two honest limits are kept out of the claims in the copy: `memory_cross_pollinate` belongs to the `evolution` group (so it is not counted among the 6 memory-group tools), and `memory_search` does not take a profile filter (isolation is shown with namespaced keys, `memory_list` prefix and namespace-scoped dedupe/supersede). The recall gate thresholds and frozen-set sizes are shown as configuration; the section does not claim a measured pass rate.

## Rendered snapshots before and after

Baseline was built from a clean `git archive` of `origin/main` at `1fd76f19` in `/tmp/r477-base` (same build steps; baseline `bun run build` log at `/tmp/r477-before-build.log` stopped only at `check-screenshots` because the archive has no `.git`; `vite build`, `postbuild.mjs` and `inline-css.mjs` were then run directly). After is the final build of this change on top of `1fd76f19` + upstream `2bb208aa`. Each snapshot loaded a fresh page at 1440 px with reduced motion and the target section forced to load; raw JSON is in this folder. `2bb208aa` did not add or remove a main-page section or nav item, and the `#knowledge` hashes below are identical before and after the merged build.

| Language | Main sections | Nav items | `#knowledge` text chars / SHA-256 prefix (before → after) | `#memory-search` present | `#memory-search` text chars / SHA-256 prefix | Page overflow |
| --- | --- | --- | --- | --- | --- | --- |
| en | 41 → 42 | 12 → 13 | 1640 / `00713b1bfd58` → same | false → true | 3777 / `41a42245ac2e` | 0 |
| pl | 41 → 42 | 12 → 13 | 1763 / `61ae40980aa4` → same | false → true | 4007 / `a38b8985f189` | 0 |
| de | 41 → 42 | 12 → 13 | 1942 / `7860126dfd0e` → same | false → true | 4139 / `46b139091962` | 0 |
| es | 41 → 42 | 12 → 13 | 1961 / `457e89bb2961` → same | false → true | 4273 / `86bfc7a2d671` | 0 |
| fr | 41 → 42 | 12 → 13 | 1931 / `87ff2b18047e` → same | false → true | 4319 / `2270cb6bebf1` | 0 |
| uk | 41 → 42 | 12 → 13 | 1694 / `0a675242744d` → same | false → true | 3994 / `d8ce85e0b255` | 0 |

Raw snapshots: [`r477-snapshot-before.json`](r477-snapshot-before.json), [`r477-snapshot-after.json`](r477-snapshot-after.json), and [`r477-snapshot-after-knowledge.json`](r477-snapshot-after-knowledge.json) (separate after load that forces `#knowledge` to render, used to confirm the identical hashes above; `#memory-search` stays a lazy placeholder in that run, so its 15 generated tiles are not counted until it enters the viewport).

Section order after: `(hero), savings, tools, tool-catalog, hosts, catalog-search, knowledge, memory-search, ai, …` (13 nav items; `#memory-search` is the fourth section link). Width QA at 1440/768/390 for all six languages: document overflow 0, section overflow 0, no page errors; section heights 2,505–2,660 px at 1440, 3,041–3,324 px at 768, 4,482–4,966 px at 390.

### Screenshots (1440 px, reduced motion, final build)

| File | Language | Size | PNG bytes | SHA-256 |
| --- | --- | --- | --- | --- |
| [`r477-memory-search-en-1440.png`](r477-memory-search-en-1440.png) | en | 1440×2505 | 347,174 | `56a7b0a035f5fe469b63e56e507536e2123fafafbef9524fee1e9b998011822f` |
| [`r477-memory-search-pl-1440.png`](r477-memory-search-pl-1440.png) | pl | 1440×2564 | 404,268 | `f584df1c093224fba54eb47fb8eae1e64bdf15a435290d78f15cba9d478c7809` |
| [`r477-memory-search-de-1440.png`](r477-memory-search-de-1440.png) | de | 1440×2600 | 399,900 | `9f1bd9331e617b7786b16b24b59e9426be1d53c841723c3356af29585128e0c3` |
| [`r477-memory-search-es-1440.png`](r477-memory-search-es-1440.png) | es | 1440×2515 | 364,046 | `2cfc97466905fc2e8d0c519312e065e80e2d9c107686da47d1e72cb0f62305ab` |
| [`r477-memory-search-fr-1440.png`](r477-memory-search-fr-1440.png) | fr | 1440×2549 | 365,530 | `b876d051042f97a9452c47ebe21fc16071131b799a30f1f8ac7e174286a3c1df` |
| [`r477-memory-search-uk-1440.png`](r477-memory-search-uk-1440.png) | uk | 1440×2660 | 371,697 | `da9fcdf7fae1c67f645550fd351d2bdfcc1d26c429a78be098587b0f7abdd6d5` |

The captures hide the sticky header only for the element screenshot so it does not overlay the tall section; the header was not changed in the site. The Polish and English screenshots were viewed during this round; the other four were checked by the width/overflow run and axe, not individually by eye.

## Budget

No budget constant was changed (`MAIN_KB = 100`, entry closure budget 102,400 B, EN page 120 kB, other locales 155 kB).

| Measurement | Before (`1fd76f19`) | After | Delta |
| --- | --- | --- | --- |
| `check-budget` main JS (initial JS, gzip) | 80.1 kB of 100 kB | 80.2 kB of 100 kB | +0.1 kB |
| Exact initial JS closure (`initial-closure.mjs`, gzip-9) | 259,692 B raw / 82,032 B gzip, 7 chunks | 259,992 B raw / 82,087 B gzip, 7 chunks | +300 B raw / +55 B gzip |
| Page entry script (`index-*.js`, gzip-9) | `index-DdJ7LR9K.js` 241,130 B raw / 74,386 B gzip | `index-D33C5_ZB.js` 241,394 B raw / 74,431 B gzip | +264 B raw / +45 B gzip |
| `index.html` (inline CSS, gzip-9) | 76,914 B raw / 16,319 B gzip | 78,255 B raw / 16,625 B gzip | +1,341 B raw / +306 B gzip |
| `check-budget` EN page | 96 kB of 120 kB | 96.4 kB of 120 kB | +0.4 kB |
| `check-budget` DE page | 97.9 kB of 155 kB | 98.2 kB of 155 kB | +0.3 kB |
| `check-budget` ES page | 98 kB of 155 kB | 98.3 kB of 155 kB | +0.3 kB |
| `check-budget` FR page | 98 kB of 155 kB | 98.3 kB of 155 kB | +0.3 kB |
| `check-budget` PL page | 98 kB of 155 kB | 98.4 kB of 155 kB | +0.4 kB |
| `check-budget` UK page | 98.3 kB of 155 kB | 98.7 kB of 155 kB | +0.4 kB |

Both page-entry measures are under the 102,400 B limit: entry script 74,431 B and initial closure 82,087 B gzip-9. The new lazy `MemorySearch-hRkRdusG.js` chunk is 14,270 B raw / 3,859 B gzip and is not part of the initial closure. After the merged upstream commit, the locale lazy chunks are EN `lazy-en-DaksVAxQ.js` 67,317 B gzip, PL 77,115 B, DE 76,103 B, ES 73,599 B, FR 75,984 B, UK 87,823 B (these include the upstream MCP Apps copy).

## Accessibility (axe)

Tool: axe-core 4.14.1 from `console/node_modules`, Chromium headless shell 1194 via Playwright 1.56.1, JavaScript on. Matrix: 6 languages × 3 widths = 18 runs; each run scrolled the whole page until all lazy sections loaded (`aria-busy="true"` = 0), audited 43 `<section>` elements (41 with ids after the new section plus hero and console-gallery new-views), and audited all 10 embedded MCP Apps iframes separately (the upstream `2bb208aa` commit added the code health and security scan views).

| Result | Value |
| --- | --- |
| Runs completed | 18 / 18 |
| Host page violations | 0 critical, 0 serious, 0 moderate, 0 minor (0 nodes) |
| Embedded frame violations | 0 critical, 0 serious, 0 moderate, 0 minor (0 nodes) |
| Sections per run | 43 |
| Frames audited per run | 10 (180 frame audits across the 18 runs) |
| Incomplete (needs review, not a violation) | 1 serious `color-contrast` rule per run (143–214 nodes, pre-existing SVG chart marks; same as R467 baseline) |

During development, the first audit caught `color-contrast` on the demo cards while text was mid-fade (computed opacity lowered contrast). The fix keeps all demo text at full opacity and animates only `transform` on the cards and `box-shadow`/arrow `opacity` on the decorative arrow (the arrow is `aria-hidden`), with a static reduced-motion override; all 18 runs were rerun after the fix and report 0 violations. Raw results are the 18 `r477-axe-<lang>-<width>.json` files in this folder (for example [`r477-axe-en-1440.json`](r477-axe-en-1440.json), `summary.violations.total = 0`, `incomplete.serious = 1`).

## Checks run

| Check | Command | Result |
| --- | --- | --- |
| Site build | `npm run build` (root) | exit 0 on the merged tree; all generators, build id check, typecheck, budget, images and screenshot checks passed; `check-budget` lines above |
| Generated data freshness | `node scripts/memory-data.mjs --check` | exit 0 |
| Typecheck (root) | `npm run typecheck` (root) | exit 0 |
| Images | `node scripts/check-images.mjs` | exit 0 |
| Budget | `node scripts/check-budget.mjs` | exit 0; main JS 80.2 kB of 100 kB, EN 96.4 kB of 120 kB, locale pages 98.2–98.7 kB of 155 kB |
| Facts | `MCP_AIO_DIR=. node scripts/check-facts.mjs` | exit 0 |
| Docs | `cd agent-env-mcp-server && npm run verify:docs` | exit 0 (29 files; this is the CI working directory); the first run flagged a numeric tool-count phrase in this proof as a count claim; reworded to "six entries in group `memory`" |
| Generated verification | `cd console && npm run verify:generated` | exit 0; 21/21 fresh, including `site-memory` |
| Security scan | `cd console && npm run security:scan`; `npm run security:scan -- --check` | exit 0; `high=0 medium=116 files=417 packages=391`, source lines 215,561; report fresh after updating the source line count in `console/docs/proof-security/dependency-scan.md` |
| Lint | `cd console && npm run lint` | exit 0 |
| Typecheck (console) | `cd console && npm run typecheck` | exit 0 |
| Site tests | all 10 `console/tests/site-*.test.ts` suites (including `site-start-data.test.ts`) after the merge | exit 0; R477 tests cover generator shape/freshness, temp-tree drift mutation, wiring, six-language copy and Polish escapes, JSDOM render of all six languages, source links and 15 stats |
| Screenshot check | `node scripts/check-screenshots.mjs --check` | exit 0 after recapturing the six hero screenshots for the upstream console UI change; recorded commit `2bb208aa4571` |
| Accessibility | 18 axe runs (`r477-axe-*`) on the merged final build | 0 violations in all 6 languages at 1440/768/390; 43 sections and 10 frames per run; raw JSON in this folder |
| Remote | `git pull --rebase origin main` before start and before commit | see commit history |

Not changed: MCP behaviour, tool registry, host registry, thresholds, budgets, `src/product.ts` (restored to tracked date). The new section touches only site sources, the generator/build chain, the `verify-generated` list and site tests.

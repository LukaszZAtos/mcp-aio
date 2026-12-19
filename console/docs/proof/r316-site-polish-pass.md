# R316 — full-page site look pass after round 30 (proof)

Date: 2026-12-19. Started from `main`, then rebased the site changes onto
`ec3bf45b` (upstream R310–R318, R314/R315 included, all kept); no upstream
file was reverted. Version stays `0.1.72`; 382 tools in 52 groups, 88 test
suites, 7 profiles. CHANGELOG entry is under `## 0.1.72` in
`console/CHANGELOG.md`. No version bump, no server code, test, threshold or
workflow change, no new dependency, no new section, and no copy rewrite beyond
the missing catalogue labels. Palette, Retro terminal look, six languages,
lazy chunks and generated facts are unchanged.

## Flaw list, ranked by visibility

| # | Section / width / languages | Flaw | Status |
| --- | --- | --- | --- |
| 1 | `#tools` (Catalogue), all widths, all 6 languages | Group list and search summary showed **50 of 52 groups · 383 group entries** while the heading and search placeholder said 52 groups. `discovery` and `feedback` were absent from `catalogue.groups`, so both were missing from the list and their bars fell back to raw ids (`discovery`, `feedback`). | **Fixed** in `src/i18n/{en,pl,de,es,fr,uk}.ts`: added localized `discovery` and `feedback` names (`Discovery`/`Feedback`, `Odkrywanie`/`Zgłoszenia`, `Entdeckung`/`Feedback`, `Descubrimiento`/`Comentarios`, `Découverte`/`Retours`, `Виявлення`/`Відгуки`). Now 52 of 52 groups · 385 group entries in every language, with localized bar labels. |
| 2 | `#savings` (Cost), 375 px, all languages | The three savings stats were forced into `grid-cols-3` inside the 312 px content column. Labels and notes squeezed into narrow columns, `orchestrator` broke mid-word as `orchestrato` / `r`, and notes ran as 10–15 line slivers. | **Fixed** in `src/sections/Cost.tsx`: `grid-cols-1 gap-5` on phones, `sm:grid-cols-3 sm:gap-4`. |
| 3 | `#security` ConsentTrace and `#knowledge` AgentLoop diagrams, 375/768/1440, all 6 languages | SVG text overflowed its card or the SVG edge: ConsentTrace step 04 (EN) and steps 01–02 (ES), step 04 (FR) were clipped at the right SVG edge; UK crossed the card by 7 units. AgentLoop lines crossed the box border in PL, DE, ES and FR (FR environment line by 25 units). | **Fixed** in `src/components/diagrams/ConsentTrace.tsx` and `AgentLoop.tsx`: body/line size now fits the available card width (`isCyrillic` factor included). Automated box-fit check after the fix: 0 overflowing text elements in both diagrams in all 6 languages. |
| 4 | `#pricing` (estimator card), 1440 px (also 1024 px and up) | The profile `<select>` sat in a 201 px two-column field inside the 5/12 column and clipped its selected option (`Gateway · 2,533 to…`). | **Fixed** in `src/sections/Pricing.tsx`: two fields stay side by side at `sm`, single column at `lg`. Measured after fix: select 393 px wide, selected text 176 px. |
| 5 | `#kalkulator`, `#quality`, `#learning`, `#security`, `#improvement`, `#start` source lines, 375 and 1440, all languages | `break-all` on source links split words mid-word (for example `cons` / `ole/docs/tool-discovery.md` in the calculator). | **Fixed**: source links in `Calculator`, `Accuracy`, `Learning`, `Control`, `Improvement` and `Start` use `break-words`; Start file-path captions too. Paths now wrap between items, not inside `console`. |
| 6 | All sections at 768 px | Rhythm jumped from the phone step (32/56/80 px) to desktop (96/160/240 px) at 768 px although most sections stay single-column until 1024 px. Hero top blank was 240 px and the EN 768 page was 103,198 px tall. | **Fixed** in `src/styles.css`: a tablet step at 768–1023 px (64/96/128 px). EN 768 full-page height is now 99,823 px (−3,375 px); hero top blank is 128 px. |
| 7 | `#cta`, 1440 px | Centred sub-paragraph ended with a single-word last line (`loop.`). | **Fixed** in `src/sections/Cta.tsx`: `text-pretty` on the paragraph; last line is now `the loop.`. |
| 8 | `#protections`, 768 and 1440 px | Equal-height 2×2 grid pairs the short "Read-only views" card with the long R309 "One error shape" card; the left card has a blank lower half. | **Left open.** Balancing it needs a shorter R309 sentence or reordering cards, which would be a copy rewrite/layout change outside this pass. |
| 9 | `#inside`, `#faq`, `#install`, `#connect`, 1440 px | Split/faq layouts leave visible vertical blank under the shorter left column (for example the FAQ "open an issue" note beside a taller question list). | **Left open.** Filling it needs new copy or a layout change; not a broken layout, text or data defect. No new section was added. |

Fixed: **7**. Left open with reason: **2**.

## Worst three flaws — before and after

All pairs are EN at 375 px viewport, taken from the local build served on
port 3000 before and after the source changes (sticky header hidden in the
viewport pairs; before crops from the full-page captures).

### 1. Catalogue missing two groups

- Before: [`r316-before-catalogue-en-375.png`](r316-before-catalogue-en-375.png)
  (375×1,000) — summary reads `50 of 52 groups · 383 group entries`.
- After: [`r316-after-catalogue-en-375.png`](r316-after-catalogue-en-375.png)
  (375×1,000) — summary reads `52 of 52 groups · 385 group entries`.
- All six rendered summaries checked after the fix:
  EN `52 of 52 groups · 385 group entries`, PL `52 z 52 grup · 385 pozycji grup`,
  DE `52 von 52 Gruppen · 385 Gruppeneinträge`, ES `52 de 52 grupos · 385 entradas de grupo`,
  FR `52 sur 52 groupes · 385 entrées de groupe`, UK `52 з 52 груп · 385 записів групи`.

### 2. Mobile savings stats squeezed into three columns

- Before: [`r316-before-savings-mobile-en-375.png`](r316-before-savings-mobile-en-375.png)
  (360×500) — `52 / 7 / 99%` in three narrow columns, `orchestrato / r`.
- After: [`r316-after-savings-mobile-en-375.png`](r316-after-savings-mobile-en-375.png)
  (360×500) — each stat on its own row, every label and note intact.

### 3. Diagram text clipped or crossing its box

- Before: [`r316-before-diagram-en-375.png`](r316-before-diagram-en-375.png)
  (375×1,000) — receipt line clipped at `both writte`.
- After: [`r316-after-diagram-en-375.png`](r316-after-diagram-en-375.png)
  (375×1,000) — receipt line fits and reads `the run and the block, both written`.

## Full-page captures

Captured with Playwright from the local build on port 3000; EN and PL at 375,
768 and 1440 px. The after full-page captures were taken with
`prefers-reduced-motion: reduce` so counters and bars show their final values;
the before captures were scrolled through the whole page before capture.

| Language / width | Before size | Before height | After size | After height |
| --- | --- | ---: | --- | ---: |
| EN 375 | 360×143,220 | 143,220 | 360×143,413 | 143,413 |
| EN 768 | 753×103,198 | 103,198 | 753×99,823 | 99,823 |
| EN 1440 | 1,425×76,968 | 76,968 | 1,425×77,096 | 77,096 |
| PL 375 | 360×152,073 | 152,073 | 360×152,240 | 152,240 |
| PL 768 | 753×106,912 | 106,912 | 753×103,537 | 103,537 |
| PL 1440 | 1,425×80,369 | 80,369 | 1,425×80,497 | 80,497 |

No horizontal page scroll at any width or language: document `scrollWidth`
was 360 at 375, 753 at 768 and 1,425 at 1440 (scrollbar width included in the
viewport). The only horizontal scrollers remain the intentional MCP Apps
iframe and code blocks (`overflow-x-auto`).

## Changes

- `src/i18n/{en,pl,de,es,fr,uk}.ts`: two missing group names per language.
- `src/sections/Cost.tsx`: mobile stats stack.
- `src/sections/Pricing.tsx`: estimator fields single column at `lg`.
- `src/components/diagrams/ConsentTrace.tsx`, `AgentLoop.tsx`: text fits its card.
- `src/sections/{Calculator,Accuracy,Learning,Control,Improvement,Start}.tsx`:
  source/path links use `break-words`.
- `src/styles.css`: tablet rhythm step at 768–1023 px.
- `src/sections/Cta.tsx`: `text-pretty`.
- `src/build-id.ts`: `ca752ef0468682a6`.
- `console/CHANGELOG.md`: R316 entry under `## 0.1.72`.

## Gates and sizes

- `npm run typecheck` -> exit 0.
- `bun run build` -> exit 0; `check-budget: within budget`; `src/product.ts`
  restored afterward.
- `MCP_AIO_DIR=. npm run check:facts` -> exit 0 (`facts match: 0.1.72 with 382
  tools in 52 groups, 88 test suites, 7 client profiles`).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (29 files).
- Build identity `ca752ef0468682a6`; entry `/assets/index-BsLV8tla.js`.

| Chunk | Role | gzip | raw |
| --- | --- | ---: | ---: |
| `Protections-DRsffThQ.js` | lazy section (EN copy) | 0.6 kB (625 B) | 1,319 B |
| `Pricing-CSJ8aKSF.js` | lazy pricing section | 2.3 kB (2,384 B) | 7,893 B |
| `lazy-en-BdAWc-Tw.js` | lazy EN copy | 37.1 kB | 103,443 B |
| `lazy-de-BmDVHtDo.js` | lazy DE copy | 42.0 kB | 116,139 B |
| `lazy-es-B8qCySnY.js` | lazy ES copy | 40.5 kB | 117,452 B |
| `lazy-fr-CNyx6SBJ.js` | lazy FR copy | 41.8 kB | 122,264 B |
| `lazy-uk-Bbicr6vB.js` | lazy UK copy | 48.3 kB | 168,489 B |
| `lazy-pl-BsVFdp-i.js` | lazy PL copy | 42.2 kB | 114,190 B |

Initial locale chunks: DE `de-CyYY1wYN.js` 14.0 kB, ES `es-lupJKfkB.js` 13.8 kB,
FR `fr-D-30Dk9w.js` 14.2 kB, UK `uk-BZFfN_DT.js` 16.5 kB,
PL `pl-ChpZMQwq.js` 14.4 kB gzip. Main JS 99.7 kB gzip of 100 kB; EN page 112 kB
of 120 kB; DE 126, ES 125.8, FR 126.2, UK 128.5, PL 126.5 kB of 155 kB.

## Live build

Production deploy is made from the same build after the commit is on `main`;
the live page `<meta name="mcp-aio-build">` must read
`ca752ef0468682a6` and the entry `/assets/index-BsLV8tla.js`.
`node scripts/check-site-build.mjs` is run against live `main` after the
deploy. Lighthouse runs on the pushed head; its result is reported with the
task reply.

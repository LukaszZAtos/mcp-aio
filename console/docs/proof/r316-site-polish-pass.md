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
| 5 | `#kalkulator`, `#quality`, `#learning`, `#security`, `#improvement`, `#start` source lines, 375 and 1440, all languages | `break-all` on source links split words mid-word (for example the word `console` in the calculator). | **Fixed**: source links in `Calculator`, `Accuracy`, `Learning`, `Control`, `Improvement` and `Start` use `break-words`; Start file-path captions too. Paths now wrap between items, not inside `console`. |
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

## R323 — closing the two open flaws

Both flaws R316 left open are closed. The site keeps the Retro terminal look,
the palette, six languages, lazy chunks and the budget. No new dependency, no
new section, no new marketing sentence, no version bump. No server code, test,
threshold, workflow or older proof file was changed. Version stays `0.1.72`.

### 1. `#protections`, 768 and 1440, all 6 languages

- Card order is now **Read-only views · Verified live build · One error shape ·
  Checked hosts**, so the two short cards sit together and the two longer cards
  sit together. The reorder is in `src/sections/Protections.tsx`.
- The long **One error shape** body is shortened in all six lazy copy files.
  It keeps the one JSON error body on `/mcp`, the console API and the event
  stream; the header/body mismatch `[redacted]` answer; the unknown-tool answer
  on app and bundle and the console API; and the header/error case counts. Every
  status code and number comes from `PROTECTIONS`: `421 HOST_REQUIRED`,
  `421 HOST_NOT_ALLOWED`, `403 -32000`, `200 JSON-RPC -32602`, `404` console,
  `30` header cases and `15` error cases. No claim was added.
- English body after the cut: “Bad Host or Origin: one JSON error body on /mcp,
  console API and event stream: 421 HOST_REQUIRED, 421 HOST_NOT_ALLOWED,
  403 -32000. Mismatch: [redacted]; unknown tool: 200 JSON-RPC -32602 on app and
  bundle (console 404). 30 header and 15 error cases pass on both.”
- Largest blank inside a card beyond its normal 20 px bottom padding (px), before
  and after:

| Language | 1440 before | 1440 after | 768 before | 768 after |
| --- | ---: | ---: | ---: | ---: |
| EN | 131 | 27 | 244 | 26 |
| PL | 139 | 34 | 211 | 26 |
| DE | 106 | 52 | 238 | 79 |
| ES | 165 | 34 | 271 | 60 |
| FR | 165 | 34 | 271 | 60 |
| UK | 165 | 60 | 271 | 52 |

### 2. `#inside`, `#faq`, `#install`, `#connect`, 1440, all 6 languages

All changes are layout only, with existing copy and existing facts:

- **Inside** (`src/sections/Inside.tsx`): the language title, sub and four
  stats move under the theme block in the left column; the key chart/table,
  four language points and source links stay in the right column. On mobile the
  order stays themes → languages title/stats → key chart → points → sources.
- **FAQ** (`src/sections/Faq.tsx`): ten questions become two ruled columns,
  four questions on the left and six plus the existing “Open an issue” note on
  the right. The first question stays open. At 768 and 375 the two columns stack
  in reading order.
- **Install** (`src/sections/Install.tsx`): the three distribution tracks and
  the three steps stay side by side; the existing config and requirements grid
  moves to a full-width ruled row under both columns.
- **Connect** (`src/sections/Connect.tsx`, `ConnectGateway.tsx`,
  `ConnectDocker.tsx`): the gateway profile becomes a compact full-width strip
  above the two columns (title/body/source left, the two measured numbers right
  at desktop); hosts stay on the left and Docker on the right. The rule between
  gateway and Docker is no longer needed.

Natural content-height difference between the two columns (px, absolute; before
was `left − right` on the old split):

| Section | Measure | EN | PL | DE | ES | FR | UK |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Inside | before | 995 | 913 | 944 | 916 | 943 | 944 |
| Inside | after | 15 | 124 | 121 | 121 | 121 | 147 |
| FAQ | before | 659 | 659 | 686 | 660 | 686 | 686 |
| FAQ | after | 4 | 23 | 4 | 4 | 4 | 4 |
| Install | before | 593 | 645 | 621 | 645 | 700 | 673 |
| Install | after | 14 | 66 | 42 | 66 | 95 | 94 |
| Connect | before | 438 | 509 | 434 | 457 | 412 | 461 |
| Connect | after | 10 | 81 | 7 | 29 | 16 | 33 |

No horizontal page scroll or clipped text appeared in any language at 1440 or
768 after the changes.

### 3. Language check and other sections

Checked at 1440 and 768 in all six languages (`en`, `pl`, `de`, `es`, `fr`,
`uk`) on the built site:

- **Protections**: card contents keep all codes and numbers; the largest
  stretched-card blank is 79 px at 768 and 60 px at 1440 (was up to 271 px at
  768 and 165 px at 1440).
- **Inside / FAQ / Install / Connect**: measured in the table above; all stay
  within 15–147 px for Inside and 4–95 px for the other three (were 412–995 px).
  No section adds a horizontal scroller.
- **Every other section** (hero, savings, tools, catalog-search, knowledge, ai,
  hosting, security, console, quality, learning, improvement, proof, agent-ux,
  mcp-apps, whats-new, start, profiles, pricing, kalkulator, cta): scanned in
  all six languages at 1440 and 768 for horizontal overflow, elements past the
  section edge and a card stretched with empty lower padding. Result: 0
  overflow, 0 clipped elements, 0 card-stretch cases. Sections outside the four
  named split/faq layouts were not changed; their existing asymmetric
  editorial column heights (for example Savings, Quality and Security) stay as
  they were before R323 and are not regressions from this pass.

### Before and after captures

Full section captures from the local build (sticky header hidden), EN and PL at
768 and 1440. `before` was built from `f1cbbe51` before the edits; `after` from
the final build `ce8fa0ae3d08012d`. PNGs are palette-optimized copies in this
folder.

| Section | Language | Before 1440 | After 1440 | Before 768 | After 768 |
| --- | --- | --- | --- | --- | --- |
| Protections | EN | [`r323-before-protections-en-1440.png`](r323-before-protections-en-1440.png) | [`r323-after-protections-en-1440.png`](r323-after-protections-en-1440.png) | [`r323-before-protections-en-768.png`](r323-before-protections-en-768.png) | [`r323-after-protections-en-768.png`](r323-after-protections-en-768.png) |
| Protections | PL | [`r323-before-protections-pl-1440.png`](r323-before-protections-pl-1440.png) | [`r323-after-protections-pl-1440.png`](r323-after-protections-pl-1440.png) | [`r323-before-protections-pl-768.png`](r323-before-protections-pl-768.png) | [`r323-after-protections-pl-768.png`](r323-after-protections-pl-768.png) |
| Inside | EN | [`r323-before-inside-en-1440.png`](r323-before-inside-en-1440.png) | [`r323-after-inside-en-1440.png`](r323-after-inside-en-1440.png) | [`r323-before-inside-en-768.png`](r323-before-inside-en-768.png) | [`r323-after-inside-en-768.png`](r323-after-inside-en-768.png) |
| Inside | PL | [`r323-before-inside-pl-1440.png`](r323-before-inside-pl-1440.png) | [`r323-after-inside-pl-1440.png`](r323-after-inside-pl-1440.png) | [`r323-before-inside-pl-768.png`](r323-before-inside-pl-768.png) | [`r323-after-inside-pl-768.png`](r323-after-inside-pl-768.png) |
| FAQ | EN | [`r323-before-faq-en-1440.png`](r323-before-faq-en-1440.png) | [`r323-after-faq-en-1440.png`](r323-after-faq-en-1440.png) | [`r323-before-faq-en-768.png`](r323-before-faq-en-768.png) | [`r323-after-faq-en-768.png`](r323-after-faq-en-768.png) |
| FAQ | PL | [`r323-before-faq-pl-1440.png`](r323-before-faq-pl-1440.png) | [`r323-after-faq-pl-1440.png`](r323-after-faq-pl-1440.png) | [`r323-before-faq-pl-768.png`](r323-before-faq-pl-768.png) | [`r323-after-faq-pl-768.png`](r323-after-faq-pl-768.png) |
| Install | EN | [`r323-before-install-en-1440.png`](r323-before-install-en-1440.png) | [`r323-after-install-en-1440.png`](r323-after-install-en-1440.png) | [`r323-before-install-en-768.png`](r323-before-install-en-768.png) | [`r323-after-install-en-768.png`](r323-after-install-en-768.png) |
| Install | PL | [`r323-before-install-pl-1440.png`](r323-before-install-pl-1440.png) | [`r323-after-install-pl-1440.png`](r323-after-install-pl-1440.png) | [`r323-before-install-pl-768.png`](r323-before-install-pl-768.png) | [`r323-after-install-pl-768.png`](r323-after-install-pl-768.png) |
| Connect | EN | [`r323-before-connect-en-1440.png`](r323-before-connect-en-1440.png) | [`r323-after-connect-en-1440.png`](r323-after-connect-en-1440.png) | [`r323-before-connect-en-768.png`](r323-before-connect-en-768.png) | [`r323-after-connect-en-768.png`](r323-after-connect-en-768.png) |
| Connect | PL | [`r323-before-connect-pl-1440.png`](r323-before-connect-pl-1440.png) | [`r323-after-connect-pl-1440.png`](r323-after-connect-pl-1440.png) | [`r323-before-connect-pl-768.png`](r323-before-connect-pl-768.png) | [`r323-after-connect-pl-768.png`](r323-after-connect-pl-768.png) |

### Changes

- `src/sections/Protections.tsx`: balanced card order.
- `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`: concise One error shape body.
- `src/sections/Inside.tsx`: themes + language overview left; key chart and
  language points right.
- `src/sections/Faq.tsx`: 4 + 6 two-column ruled list with the issue note.
- `src/sections/Install.tsx`: config and requirements moved to a full-width row.
- `src/sections/Connect.tsx`, `src/components/ConnectGateway.tsx`,
  `src/components/ConnectDocker.tsx`: gateway strip above hosts and Docker.
- `src/build-id.ts`: `ce8fa0ae3d08012d`.
- No CHANGELOG entry: no documented number moved; version stays `0.1.72`.

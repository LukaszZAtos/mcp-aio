# R466 — site first-load headroom

The site build now loads only the first-screen shell copy, hero, shell facts and
technical constants in the initial JavaScript closure. Below-the-fold copy,
footer, charts, copy buttons, secondary icons and the stateful button load on
scroll or on tap. The visible page is unchanged.

No threshold, budget or test file was changed. `scripts/check-budget.mjs` still
reads the same limits (`MAIN_KB = 100`, entry 102,400 B) and the same tests pass.

## Sizes

| Metric | Before (`3cbcd486`) | After | Target / budget |
| --- | ---: | ---: | --- |
| Main JS (`check-budget`, initial closure) | 88.9 kB gzip (90,991 B) | **80.0 kB gzip (81,889 B)** | ≤ 80 kB gzip (81,920 B) / limit 100 kB |
| Entry script `index-*.js` (gzip level 9) | 90,991 B (raw 287,934 B) | **74,243 B (raw 240,784 B)** | ≤ 88,000 B gzip |
| Initial closure total gzip level 9 | 90,991 B (1 chunk) | **81,889 B (7 chunks)** | — |
| EN page (`check-budget`) | 104.8 kB gzip | **96.0 kB gzip** | limit 120 kB |
| PL page (`check-budget`) | 116.1 kB gzip | **98.0 kB gzip** | limit 155 kB |

The entry SHA-256 prefix is `afb4659e8a5250d0`; `check-budget` reports
`main JS 80 kB gzip of 100 kB` and `within budget`.

### Initial closure chunk table

Baseline (`3cbcd486`): one chunk, `index-CG0M-wtV.js`, 287,934 B raw,
90,991 B gzip level 9.

After:

| Chunk | Raw B | Gzip level 9 B |
| --- | ---: | ---: |
| `index-tDfAyL_H.js` (entry: ReactDOM, router, Hero, Nav, home registry, shell metadata) | 240,784 | 74,243 |
| `cx-D4zXxMU2.js` (React, i18n provider, cx; shared with 51 on-demand chunks) | 14,236 | 5,278 |
| `en-NrIVbGxm.js` (first-screen EN shell copy) | 3,428 | 1,604 |
| `rolldown-runtime-4tVxZq34.js` | 237 | 196 |
| `shell-content-DNhkNJRB.js` (REPO, DOCS, hero shot constants) | 262 | 224 |
| `shell-facts-V1ARhBz4.js` (first-screen facts subset) | 213 | 172 |
| `meta-Cw1BP6c-.js` (canonical/JSON-LD browser helpers) | 186 | 172 |
| **Total** | **259,346** | **81,889** |

Key moved/on-demand chunks (gzip level 9): `lazy-en` 65,720 B (184,900 raw),
`lazy-pl` 75,226 B (206,147 raw), `lazy-de` 74,345 B, `lazy-es` 71,795 B,
`lazy-fr` 74,145 B, `lazy-uk` 85,664 B; non-active locale shells DE 1,879 B,
ES 1,955 B, FR 1,963 B, PL 1,996 B, UK 2,303 B; component chunks Footer 801 B,
Cost 1,366 B, Catalogue 5,198 B, Inside 1,755 B, Faq 851 B, CatalogSearch
1,290 B, CatalogSearchPanel 16,038 B, Tools 13,405 B, ProfileGuide 2,145 B,
Pricing 2,404 B, Calculator 3,133 B, NotFound 774 B, icons-extra 570 B,
CopyButton 600 B, useLazyCopy 889 B, Bars 970 B, chart-data 424 B, useDraw
585 B. Install/Connect/Profile/Releases/changelog/code-intelligence and all
other sections remain in their existing deferred chunks.

## LCP and first-load transfer

Harness: Playwright `chromium_headless_shell`, viewport 1440×900, fresh context
per language, `reducedMotion: reduce`, `goto(..., waitUntil: 'load')` plus
2,500 ms settle, local `vite preview` serving raw JS, LCP from
`PerformanceObserver('largest-contentful-paint')` and transfer from
Navigation + Resource Timing `transferSize`. LCP element was a `SPAN` in every
run; 0 page or console errors.

| Language | LCP before | LCP after | Total transfer before | Total transfer after | Delta |
| --- | ---: | ---: | ---: | ---: | ---: |
| EN | 188 ms | 260 ms | 619,206 B | **592,892 B** | −26,314 B (−4.3%) |
| PL | 244 ms | 328 ms | 648,461 B | **597,189 B** | −51,272 B (−7.9%) |

The first load requests 5 resources in EN before and 11 after (6 in PL before,
12 after): the entry script became 241,084 B over the wire in place of
288,234 B, plus the small initial chunks (`rolldown-runtime`, `shell-content`,
`shell-facts`, `en`, `meta`, `cx`) and the active-locale shell chunk. The local
LCP rose slightly because of those extra small script requests while the total
first-load bytes fell; both LCP values remain under 0.35 s locally.

## What moved out of the first load

- **First-screen copy split.** `src/i18n/shell/{en,pl,de,es,fr,uk}.ts` now hold
  only `meta`, `ui`, `brand`, `nav`, `shots` and `hero`. The full base locale
  files spread the shell copy and keep below-the-fold copy; tests still import
  the full copies unchanged. The browser i18n provider imports only the EN
  shell and loads `shell/{lang}.ts` on a language switch.
- **Below-the-fold copy is lazy.** `cost`, `profiles`, `catalogue`,
  `diagrams.oneServer`, `inside`, `footer`, `catalogSearch`, `faq` and
  `notFound` are exposed from the six lazy copy chunks (via the base copy
  objects) and the affected sections now read `useLazyCopy()`. This covers the
  catalogue/chart, code and profile sections, FAQ, inside, footer, pricing,
  calculator, not-found, catalog search and `OneServer`.
- **Footer deferred.** `DeferredFooter` renders the same `<footer>` band
  placeholder and loads `Footer` with an IntersectionObserver (`rootMargin:
  800px 0px`) / first scroll, like the other deferred sections.
- **SEO runtime split.** `src/i18n/meta.ts` keeps the tiny browser
  canonical/JSON-LD text helpers; the JSON-LD builders in `seo.ts` stay out of
  the initial closure and refresh on a language switch. FAQ JSON-LD is updated
  when the lazy FAQ copy arrives.
- **Shell constants split.** `src/shell-content.ts` holds first-screen
  `REPO`/`DOCS`/hero shot constants (re-exported by `src/content.ts` for the
  lazy sections and scripts); `src/shell-facts.ts` holds the first-screen
  subset of `src/facts.ts`. `check-images.mjs`, `check-screenshots.mjs` and
  `site-captures.mjs` now read `src/shell-content.ts`; no check logic or
  threshold changed.
- **Icons split.** First-screen `ArrowRight`, `ArrowUpRight`, `Menu` and
  `LoaderCircle` stay in `src/components/icons.tsx`; `Check`, `Minus`,
  `Search`, `TriangleAlert`, `Lock`, `Plus` and `Copy` moved to
  `src/components/icons-extra.tsx`, imported only by lazy sections and the
  lazy `CopyButton`.
- **Stateful button split.** `src/components/Button.tsx` keeps
  `ButtonLink`/`IconButton`/`buttonClass` for the header and hero; the loading
  `Button` moved to `src/components/ButtonAction.tsx` and is imported by
  below-the-fold components/pages.

## Browser verification

First-screen screenshots were compared against a baseline build of `3cbcd486`
in a detached worktree with the same viewport, locale, reduced-motion setting
and wait. All four renders are **pixel-identical (0 differing pixels, identical
SHA-256)**:

- EN desktop 1440×900: `c1b40e6d0f2d` before and after
- PL desktop 1440×900: `fade3e2d3fb0` before and after
- EN phone 390×844: `b2c832542f45` before and after
- PL phone 390×844: `84d47d96f52a` before and after

After screenshots:

![EN first screen desktop](r466-first-en-desktop.png)
![PL first screen desktop](r466-first-pl-desktop.png)
![EN first screen phone](r466-first-en-phone.png)
![PL first screen phone](r466-first-pl-phone.png)

Functional QA in Chromium (EN and PL desktop, EN and PL phone):

- Scrolled through all 40 sections and the footer: 40/40 sections and the
  footer loaded, 0 `aria-busy` leftovers, 0 bad/empty sections, 0 console or
  page errors. Charts rendered in `#tools`; profile, code-intelligence,
  changelog, install, console, FAQ and inside sections all had their content.
- Install chooser: 16 host options, selecting `claude-code` changed the panel
  from `claude-desktop` to `claude-code`.
- Catalog search: tapping the opener loaded `#catalog-search-panel` with its
  input and results (4,110 EN / 4,210 PL characters).
- Copy button: clicked a lazy copy button; clipboard received the 23-character
  command and the label changed `Copy command` → `Copied` (PL: `Kopiuj
  polecenie` → `Skopiowano`).
- Language switch: cycled DE, ES, FR, UK, PL, EN; `html[lang]`, hero `<h1>`,
  document title, canonical URL and `aria-pressed` updated for every language,
  and all four JSON-LD scripts (`jsonld-app`, `jsonld-faq`,
  `jsonld-breadcrumb`, `jsonld-website`) matched the selected `inLanguage`.
- Phone 390×844: 0 px horizontal overflow before and after scrolling, mobile
  menu opened (29 header links), all sections and the footer loaded, copy
  button worked, 0 errors.

## Gates run

All passed on the final build (version stays 0.1.75, no publish or tags):

- `npm run build` (includes `check:images` and `check:budget`)
- `npm run check:images` — 6 hero captures, 192 gallery shots, 432 references
- `npm run check:budget` — main JS 80 kB / 100 kB, EN 96 kB / 120 kB, PL 98 kB
  / 155 kB, within budget
- `npm run check:facts` — 0.1.75, 397 tools in 53 groups, 20 hosts, 88 suites,
  7 profiles
- `cd agent-env-mcp-server && npm run verify:docs`
- `cd console && npm run verify:generated` — 19/19 artifacts fresh
- `cd console && npm run security:scan -- --check`
- `cd console && npm run lint`
- `npm run typecheck`
- `cd console && npx tsx tests/site-start-data.test.ts`
- `cd console && npx tsx tests/site-structured-data.test.ts`
- `cd console && npx tsx tests/site-gallery-data.test.ts`
- `cd console && npx tsx tests/site-improvement-data.test.ts`
- `cd console && npx tsx tests/site-calculator-data.test.ts`
- `cd console && npx tsx tests/site-context-optimizer-data.test.ts`

The site tests were not modified. No Polish strings were authored; inserted
Polish copy was moved unchanged and lazy-pl added only key references.

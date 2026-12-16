# i18n proof — 0.1.44

What was measured, with which numbers, and what is still open.

## Delivery state, measured on `ca5d57d`

| Check | Result |
| --- | --- |
| Commit measured | `ca5d57d737c4278e9829ad843d3b4b1db0903b84` |
| CI run [49153557688](https://github.com/LukaszZAtos/mcp-aio/actions/runs/49153557688) | 11 of 11 jobs success: `Console widths`, `Real Chromium`, Node 20/22/24, `Documentation claims`, `Operator console`, `Real Docker`, `Root site`, `Packed tarball`, `MCP Registry entry` |
| `Console widths` on that run | `Width proof passed: no overflow, no new Polish in English.` 304 screenshots uploaded |
| Lighthouse run [49153557610](https://github.com/LukaszZAtos/mcp-aio/actions/runs/49153557610) | success with the budget unchanged (performance 0.95, accessibility 1, best practices 1, SEO 1): home page 97/100/100/100, 404 page 99/100/100/100 |
| Home page, Lighthouse | FCP 1.0 s, LCP 1.0 s, TBT 0 ms, CLS 0.006, 499 KiB over the wire |
| Width gate, run again on the product tree | 304 cases, 0 overflow over 0 px, 0 Polish words and 0 letters on 38 of 38 routes in English |
| Built console, local Lighthouse | performance 100, accessibility 100, best practices 100, SEO 100 (FCP 0.7 s, TBT 0 ms, 466 KiB) |

The gate command is `npx tsx scripts/i18n-widths.mts` on the built console. The
`Console widths` job runs the same command on every push, so the row above and
the job log are the same check. Commits after `ca5d57d` change this
documentation only, never the console bundle, so the numbers still hold.

## 1. Catalogs and the guard

`npm test` prints, from suite 83:

```
ok   i18n: 7025 keys in both catalogs, 0 gaps, 0 dead keys, 0 Polish words in English
ok   i18n: Polish left in 1 of 88 source files, 14 letters (backlog 14)
ALL 83 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED
```

- 7 025 keys in `pl.ts`, 7 025 in `en.ts`, 0 keys on one side only.
- 0 English values that still carry a Polish letter.
- 0 dead keys, 0 `t()` calls naming a key the catalog does not have.
- Plural forms picked by `Intl.PluralRules`: Polish `1 wstrzymane` / `5 wstrzymanych`,
  English `5 paused`; both catalogs keep `one`, `few`, `many`, `other`.
- Numbers by `Intl` with the language's own separators: `12,345.5` (en-GB) and
  `12 345,5` (pl-PL).
- The only Polish left in `src` is 14 letters in
  `src/server/trace-prompt-optimizer.ts`: Polish words the optimiser matches
  inside an operator's own prompt. It is analysis data, not product text. Every
  other file reads zero, and `docs/i18n-backlog.json` records exactly that.

The command is `npx tsx scripts/lang-audit.mts --source`, and the same numbers
come out of `scripts/lang-audit.mts` against a live server.

## 2. Widths and language, measured in Chromium

```
38 routes x 375/768/1440/2560 px x en/pl = 304 cases
overflow over 0 px: 0
Polish in English: 0 words, 0 letters, 38 of 38 routes clean
```

- Table: [`widths.md`](widths.md) — route, width, language, overflow, culprit.
- Screenshots: `docs/proof-i18n/shots/` — 304 files, `<route>-<lang>-<width>.png`.
  The folder is git-ignored and uploaded as the CI artifact instead.
- Text and attributes per case: `docs/proof-i18n/english-text/`.
- Numbers only: [`widths-observed.json`](widths-observed.json).
- CI: the `Console widths` job on an image with Chromium, which uploads the
  screenshots as the `console-widths-shots` artifact.

The gate keeps no budget and no exception. It counts Polish letters and the whole
Polish words of `scripts/i18n-pl-words.json` on every visible text node and on the
`aria-label`, `title`, `placeholder` and `alt` of every visible element, and it
fails on any overflow over 0 px or a single Polish letter or word in English.

```
npx tsx scripts/i18n-widths.mts                    # every route, width and language
npx tsx scripts/i18n-widths.mts --widths=375 --langs=en
```

## 3. How English reaches every screen

- **Views.** The extractor (`scripts/i18n-extract.mts`) reads every view and panel,
  adds the Polish strings to `scripts/i18n-catalog.json`, and `scripts/i18n-build.mts`
  writes `pl.ts` and `en.ts`. A view calls `__t('key')` for text and for
  `title` / `aria-label` / `placeholder` / `alt`.
- **Seeded demo records.** `src/lib/api.ts` sends `Accept-Language`, and
  `sendRedactedJson` in `server.ts` runs every response body through
  `localizeSeed`, whose English table is
  `agent-env-mcp-server/src/lib/seed-lang.ts`. Any route, any store.
- **Server text.** API error messages in `server.ts` and `src/server/*.ts` are
  mapped to catalog keys in `src/server/error-sources.json` and translated by
  `localizeServerErrorPayload` / `localizeServerText` in the request language.
  The hardcoded-text gate (`npm run i18n:gate`) scans both UI and server error
  messages; `scripts/i18n-allow-hardcoded.json` lists the exceptions with reasons.
- **Screens.** PL/UK screenshots of the same `overview` screen and the axe result
  are in `pl/README.md`, `pl/overview-pl-1440.png`, `uk/overview-uk-1440.png`
  and `uk/overview-a11y.md`.
- **The Git view.** `src/server/demo-git.ts` builds a fixed English demo
  repository inside the agent home. The view never renders a `git diff` of the
  product checkout, which differs between machines and can carry any language.

## 4. Startup, measured with Lighthouse

The layout review rebuilt the shell into 14 sections, and the first screen had to
get smaller again. Three changes, no threshold touched:

- `src/App.tsx` lazy-loads 37 of the 38 views, so the first bundle holds the shell
  and the overview only.
- `vite.config.ts` splits `react`, the icons, the chart code and the rest of the
  vendor code into chunks that stay cached between deploys.
- `server.ts` gzips the built text assets once and keeps the result for the next
  request.

Measured with Lighthouse 13 on the production build (`NODE_ENV=production`, the
desktop preset, Chrome 141):

| Category | Score |
| --- | ---: |
| Performance | 100 |
| Accessibility | 100 |
| Best practices | 100 |
| SEO | 100 |

First contentful paint 0.7 s, largest contentful paint 0.7 s, total blocking time
0 ms, cumulative layout shift 0, 466 KiB over the wire. Two accessibility and SEO
faults the run found are fixed: the login screen had no `<main>` landmark, and
`public/robots.txt` was missing.

## 5. What is still open

- `docs/i18n-backlog.json`: 14 Polish letters in
  `src/server/trace-prompt-optimizer.ts`. Those words are matched inside the
  operator's prompt, so they are data, not labels.
- The English of a seeded demo string is a lookup by exact Polish text. A new
  seeded Polish string shows Polish until an entry lands in `seed-lang.ts`; the
  Chromium run is the check that catches it.

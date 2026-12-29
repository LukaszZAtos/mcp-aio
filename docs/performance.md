# Performance of the live page

Production is published with Freebuff Sites. `Site version` runs a `Deploy production site` job on a push to `main`; it stops with the exact missing Freebuff Sites production deploy permission because GitHub Actions has no Freebuff Sites credential (see [console/docs/site-deploy.md](../console/docs/site-deploy.md)). Until that permission exists, follow the manual steps in that document after a push. `Page against the repository` waits for the deploy job of the same commit and fails when the live build identity does not match `main`.

## Why the Lighthouse job was unstable

Lighthouse measures `https://mcp-aio.freebuff.site/` on every push. It failed on
the home page with Performance 0.75–0.87 against the 0.95 threshold while
accessibility, best practices and SEO stayed at 1.0. The median run in the
failed jobs showed:

- TBT 0 ms and CLS 0.004: JavaScript and layout were not the problem.
- LCP was the H1 text, not the hero image.
- FCP and LCP moved with the root document TTFB (220 ms → 540 ms between runs).
- Two render-blocking stylesheets sat before the first paint: the hashed site
  CSS and the Google Fonts CSS. The fonts themselves came from a second origin
  (`fonts.gstatic.com`), after the render-blocking stylesheet.
- The live site was deployed on 14 Dec 2026 and still served console 0.1.43
  from before the 0.1.63 bump, while `main` was on 0.1.63.

The failure was a measurement of load-chain latency, not a regression in the
page code: the bundle size was unchanged and the hero image was already AVIF.

## What changed

- **Fonts are self-hosted.** `scripts/fetch-fonts.mjs` fetches the six WOFF2
  files the page uses — Jost, Source Serif 4 and JetBrains Mono, each in the
  `latin` and `latin-ext` subsets — into `public/fonts/` at build time and
  checks each one by SHA-256; they are declared in `src/styles.css`. The Google
  Fonts stylesheet and both preconnects are gone, so no third-party CSS blocks
  rendering and no second origin is on the LCP path. Jost, the H1 face, is
  preloaded from `index.html`. A browser downloads only the subsets whose
  `unicode-range` matches the text: an English, German, Spanish or French page
  asks for the three `latin` files (180 kB), and a Polish page also asks for
  the three `latin-ext` files (130 kB), so Polish diacritics use the display,
  serif and mono faces instead of a system fallback.
- **CSS is inlined at build time.** `scripts/inline-css.mjs` (part of
  `bun run build`) replaces the hashed stylesheet link with a `<style>` block,
  so the first paint needs only the HTML document.
- **Cache headers are set by the Worker.** `src/worker/index.ts` marks
  `/assets/`, `/fonts/` and `/images/` as `public, max-age=31536000, immutable`;
  HTML gets `public, max-age=0, s-maxage=60, stale-while-revalidate=300`.
- **The production site was redeployed** with console 0.1.63 and these changes
  (`https://mcp-aio.freebuff.site`).
- No thresholds in `lighthouserc.json`, no visuals, images, palette or layout
  changed. `console/` was not touched.

## Before and after

Local built site, desktop preset, 3 runs with `npx lighthouse`, same machine:

| Metric | Before | After |
| --- | --- | --- |
| Performance | 100 / 94 / 100 (median 100) | 100 / 100 / 98 (median 100) |
| FCP / LCP median | 474 ms | 216 ms |
| TBT median | 46 ms | 48 ms |
| CLS median | 0.003 | 0.000 |
| JS (gzip) | 104.9 kB | 104.9 kB |
| Images (all files) | 1042.8 kB | 1042.8 kB |
| Font bytes requested | 281 kB (4 files, Google) | 180 kB English (3 files), 310 kB Polish (6 files), same origin |
| Total transfer | 751 kB | 650 kB |

Live page, desktop preset, 3 runs (`npx lighthouse`, after deploy; before =
median of the failed CI run 49609793199):

| Metric | Before (CI, failed) | After (live, 3 runs) |
| --- | --- | --- |
| Performance | 85 (0.75 / 0.87 / 0.85) | 100 / 100 / 100 |
| LCP | 1729 ms | 482 / 243 / 266 ms |
| TBT | 0 ms | 9 / 58 / 28 ms |
| CLS | 0.004 | 0.000 |
| Total transfer | 477 KiB | 377 KiB |
| Render-blocking resources | 2 (348–420 ms) | 0 |

`npx @lhci/cli@0.15.1 autorun --config=./lighthouserc.json` against the live
site passed all assertions for `/` and `/no-such-page` (median Performance
99 / 100; FCP 600 / 510 ms; LCP 740 / 571 ms; TBT 20 / 0 ms; CLS 0 / 0.003).

The one retained visual difference is none: the same WOFF2 faces from Google
Fonts are served from the same origin. The hero AVIF and the four console
figures are unchanged.

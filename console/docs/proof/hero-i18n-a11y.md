# Localized hero console captures: live axe, widths and network (R133)

R133 replaces the shared Polish hero screenshot with six localized overview
captures of console 0.1.72 (382 tools in 52 groups, 381 group entries) in the
phosphor theme: EN, PL, DE, ES, FR and UK. `scripts/capture-hero.mjs` captures
them at 1440x900 with device scale 2 (2880x1800 PNG) and records checksums,
bytes, dimensions, version and facts in `src/hero.generated.json`.
`public/images/hero/console-overview-<lang>.png` is the source set;
`scripts/responsive-images.mjs` writes WebP 640/1280 and AVIF 640/960/1280/1920
for each language into `public/images/resp/`, and the former shared PNG is
removed. `Hero` renders only the active
language set, the Worker swaps the `imagesrcset` of the `hero-preload` link on
`?lang=...`, and `applyMeta` swaps it again when the header language switcher
changes language. `scripts/og-image.mjs` builds the 1200x630 sharing card from
the English capture. Alt text and captions come from the existing `shots.overview`
i18n entries.

## Live checks on 2026-12-17

Production: `https://mcp-aio.freebuff.site` (site
`3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production published), deployed on
2026-12-17. The Worker asset handler was then extracted from its Hono wrapper
for testability, rebuilt and redeployed with the same site assets; the checks
below were re-run on that final deployment. Browser: headless Chromium 159 via
Playwright. Check script: the temporary round QA runner (not committed);
axe-core 4.14.1 from the console dependencies.

- **18/18 live cases** (6 languages x 3 widths: 1440x900, 390x844, 320x700):
  `html lang` matches the requested language; the hero image `src`,
  `srcset` and AVIF `<source>` all name only `console-overview-<lang>-*`; the
  preload `imagesrcset` names the same language; `currentSrc` loads the AVIF
  for that language; the 2880x1800 image is loaded (`naturalWidth > 0`,
  `loading="eager"`, `fetchpriority="high"`); alt text and caption are present
  and localized; no Polish diacritics appear in the hero section text, alt or
  caption outside PL; no panel names another language's files.
- **Network per language**: every direct-load case requested only one hero
  capture, `console-overview-<lang>-1280.avif`; no request for another
  language's hero file. Real Worker HTML for `/`, `/?lang=en|pl|de|es|fr|uk`
  was checked with curl: root and EN carry the EN `imagesrcset`, every other
  language carries its own set and `Content-Language` (`pl`, `de`, `es`, `fr`,
  `uk`); the former shared `console-overview-1280.avif` URL returns only the
  SPA HTML fallback (no old image asset exists in the deployment).
- **Language switch without flashing**: starting at `/?lang=en`, clicking the
  real header `DE` button then the `UK` button changed `document.lang`, the
  hero `src`/`currentSrc` and the preload `imagesrcset` to DE and then UK.
  Requests after the clicks were only `console-overview-de-1280.avif` and then
  `console-overview-uk-1280.avif`; no other language was requested and the
  previous image is replaced by a keyed remount (`key={lang}`), so no
  wrong-language hero remains on screen after the switch.
- **axe-core 4.14.1**: 0 violations and 0 failing nodes across all 18 scans
  on the full live page.
- **Overflow**: 0 px document overflow, 0 px hero section overflow and 0 px
  hero figure overflow in all 18 cases.
- **Console**: 0 console errors, 0 page errors and 0 failed responses in all
  18 cases.
- **Lighthouse** (workflow run
  [50093585375](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50093585375),
  `lighthouse.yml`, dispatched after the deploy): **success, 7/7 URLs** passed
  the unchanged thresholds (root, PL, DE, ES, FR, UK and the 404 page; median of
  3 runs; performance >= 95, accessibility 100, best practices 100, SEO 100).
- **Screenshots** (live production, full hero figure including the localized
  caption, taken on 2026-12-17):
  - [`hero-i18n-en-1440.png`](hero-i18n-en-1440.png)
  - [`hero-i18n-de-1440.png`](hero-i18n-de-1440.png)
  - [`hero-i18n-uk-1440.png`](hero-i18n-uk-1440.png)
  - [`hero-i18n-en-390.png`](hero-i18n-en-390.png)
  - [`hero-i18n-de-390.png`](hero-i18n-de-390.png)
  - [`hero-i18n-uk-390.png`](hero-i18n-uk-390.png)
- **Gates before the commit**: `npm run typecheck`, console `npm run lint`,
  `npx tsx tests/site-gallery-data.test.ts` (extended existing suite; total 88
  suites, no new suite), `npm run build` with `check-images` (6 localized hero
  captures, 186 gallery shots across 6 languages, 408 references
  checksummed in `dist/client`), `check-budget` (main JS 100.0/100 kB gzip =
  102386/102400 bytes; EN page 112.2/120 kB; PL page 126.7/155 kB; page images
  per language EN 486.2, PL 489.3, DE 490.0, ES 494.9, FR 493.8, UK 490.9 kB of
  1200 kB), `npm run check:facts` (0.1.72, 382 tools in 52 groups, 88 suites),
  console `npm run security:scan` (high 0, medium 71, 275 files, 391 packages;
  the report `console/docs/proof-security/dependency-scan.md` is current and
  unchanged because no dependency changed), and `agent-env-mcp-server`
  `npm run verify:docs`. Version stays 0.1.72, 382 tools, 52 groups; no budget
  or gate threshold was raised; no publish, tag or force push.

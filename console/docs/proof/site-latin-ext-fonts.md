# Site latin-ext fonts for Polish diacritics

Date: 2026-12-29. Repository `LukaszZAtos/mcp-aio`, branch `main`. Base commit
`324da70d`. Console version stays `0.1.75` (no bump, publish, tag or deploy).

## Problem

`src/styles.css` declared only the Google Fonts `latin` subset (unicode range
ending at U+00FF) for Jost, Source Serif 4 and JetBrains Mono. Polish
diacritics ą, ć, ę, ł, ń, ś, ź and ż (U+0104–017C, Latin Extended-A) had no
glyph in those files, so the browser fell back to a system face in body text,
labels and the top navigation (for example "Pamięć", "Bezpieczeństwo").

## Fix

`scripts/fetch-fonts.mjs` now fetches six WOFF2 files into `public/fonts/` at
build time and verifies each by SHA-256:

| Family | Subset | File | Bytes | SHA-256 |
| --- | --- | --- | ---: | --- |
| Jost | latin | `jost-latin.woff2` | 26 576 | `7726a5cd6f3c0e876c028ea2a643d45f7aad4b0f164b70966c669f4a4668f4b9` |
| Jost | latin-ext | `jost-latin-ext.woff2` | 17 104 | `312ef2b80cefd8d6fd0e8553536862e7103f80be117a5aeba333dac68e4c0a6a` |
| Source Serif 4 | latin | `source-serif-4-latin.woff2` | 122 360 | `f2ea9c12d2fe9bd3a9589b02ad2c0909da88f30938c91adc838c4f4098f9f9e0` |
| Source Serif 4 | latin-ext | `source-serif-4-latin-ext.woff2` | 100 872 | `155f6e701097cc269cf8d5d7ac86795f263f1afbeb47c14d1d747108c9335389` |
| JetBrains Mono | latin | `jetbrains-mono-latin.woff2` | 31 432 | `83c005d49d8a6a50474c73a5a36ac0468076e9c4a29da7bdb14995d80560a5be` |
| JetBrains Mono | latin-ext | `jetbrains-mono-latin-ext.woff2` | 11 624 | `db5ff4db83e580426280e9337a58dc57d3a83784a1b03ad80914651594441d52` |

`src/styles.css` declares both faces under the same family name and weight
range (`400 600` for Jost and Source Serif 4, `400 500` for JetBrains Mono),
using Google Fonts' `latin` and `latin-ext` unicode ranges verbatim.
`latin-ext` is declared before `latin`, so overlapping ranges resolve to
`latin` exactly as before: text with no Polish letters requests the same three
`latin` files (180 368 bytes) as before. A Polish page adds the three
`latin-ext` files (129 600 bytes; total 309 968 bytes).

The three roles keep their families:

- display (`--font-display`): `'Jost', 'Jost Fallback', …`
- sans (`--font-sans`): `'Source Serif 4', 'Serif Fallback', …`
- mono (`--font-mono`): `'JetBrains Mono', 'Mono Fallback', …`

## Six languages

Characters found in `src/i18n/<lang>.ts`, `src/i18n/shell/<lang>.ts` and
`src/i18n/copy/*-<lang>.ts` (with `\uXXXX` escapes decoded), checked against
the declared unicode ranges and the actual font cmaps:

| Language | Letters outside `latin` (U+0000–00FF) | Covered by |
| --- | --- | --- |
| PL | ą ć ę ł ń ś ź ż (Ą Ć Ę Ł Ń Ś Ź Ż); ó is U+00F3 in `latin` | `latin-ext` + `latin` |
| EN | none | `latin` |
| DE | none; ä ö ü ß Ä Ö Ü are U+00E4–00DF in `latin` | `latin` |
| ES | none; ñ á é í ó ú ü ¿ ¡ « » are in `latin` | `latin` |
| FR | none; œ is U+0153 in `latin`; accents are in `latin` | `latin` |
| UK | Cyrillic U+0404–0491 | system fallback, as before (unchanged) |

The font cmap check on the six downloaded files (fontTools) found every Polish
letter in each family's pair (`latin` + `latin-ext`): no missing letters for
Jost, Source Serif 4 or JetBrains Mono. Arrows and math symbols (→ U+2192,
≈ U+2248, ≤ U+2264, ≥ U+2265) were outside the Google subsets before this
change and keep the fallback; this change does not touch them.

## Checks

- `node scripts/fetch-fonts.mjs`: 6 font(s) ready, checksums match.
- `node scripts/build-id.mjs --write` then `bun run build`: pass, within
  budget; `dist/client/fonts/` has all six files and the inline CSS declares
  all six faces.
- `npm run check:facts`: pass. `cd agent-env-mcp-server && npm run verify:docs`:
  pass. `cd console && npm run i18n:gate`: pass.
  `cd console && npm run verify:generated`: 22/22 artifacts fresh.
- `cd console && npm run security:scan`: `high=0`, `medium=129`,
  `surfacePin=match`, `surfaceManifest=match`; the committed report is
  unchanged.
- `cd console && npx tsx tests/site-start-data.test.ts`: pass (reads
  `src/styles.css`); `npx tsx tests/mcp-apps.test.ts`: pass (its CSP
  `font-src` assertions are unchanged).
- CSP: the console response header in `console/server.ts` keeps
  `font-src 'self' data: https://fonts.gstatic.com`; self-hosted `/fonts/*`
  files are same-origin and pass through `'self'`. The site Worker sets no CSP
  and serves `/fonts/` with immutable cache headers.
- `git diff --check`: clean.
- Docs: `docs/design.md` lists both `latin` and `latin-ext` files per family;
  `docs/performance.md` gives 180 kB English and 310 kB Polish.

# R462 — product site synced with the console (health and cost view)

Date: 23 December 2026. Branch: `main`, started from `a8fe4dbf` (R461) and rebased onto `5c065853` (R472 tools change) before push. Scope: site copy, site
screenshots and the gallery capture tooling only. No console behaviour, MCP tool surface,
threshold, budget, pricing, check or proof-data change; no version bump, publish or tag.

## Measured counts (taken from the repository, not from old copy)

| Claim | Measured value | Source / command |
| --- | --- | --- |
| Console routes | **53** | 53 entries in `NAV_ITEMS`, `console/src/App.tsx` |
| Console views | **52** | 52 `console/src/views/*.tsx` files; `console/tests/console-views.test.ts` expects 52 |
| Translation keys | **7 950** in each of the six catalogs | `'key':` entries in `console/src/lib/locales/{pl,en,de,es,fr,uk}.ts` (7950 each) |
| Tools / groups | **392** tools in 52 groups | `check-facts` and `src/tools-catalog.generated.json` |
| Version | **0.1.75** | `console/package.json`, generated `src/product.ts` and structured data |
| Other snapshot numbers | 88 test suites, 7 client profiles, 20 hosts | `MCP_AIO_DIR=. node scripts/check-facts.mjs` |

`check-facts`: `facts match: 0.1.75 with 392 tools in 52 groups, 20 hosts, 88 test suites,
7 client profiles (local checkout)`.

## Claims audit — what was wrong and what changed

Fixed:

- Console routes `52` → **53** and console views **52** added explicitly:
  - `src/content.ts`: `CONSOLE_ROUTES = 53`, `CONSOLE_VIEWS = 52`; `LANGUAGE_KEYS` 7888 → **7950** and the display `7 888` → `7 950`.
  - `src/sections/Inside.tsx`: hardcoded routes row `'38'` → 53 via the constant; added a **console views 52** row (9 rows total) and updated the comment.
  - All six `src/i18n/{en,pl,de,es,fr,uk}.ts`: meta description carries `53 console routes, 52 views and 7 950 translation keys`; language stats show 53 routes with the note that the console has 53 routes and 52 views; keys 7 950; keys table title `9 rows`; new `consoleViews` label.
  - All six `src/i18n/copy/lazy-*.ts`: `honest` keys 7 950; console heading sub `53 routes / 52 views`; `viewsLabel` `13 highlighted routes of 53`; `countLabel` 8 new views; new `routeNames.healthCost` matching the console navigation and localized `newViewDescriptions.healthCost` (cost table per profile, four `code_health` counts, changed-only mode). New/changed Polish strings use `\uXXXX` escapes only (no raw Polish diacritics on added lines).
  - `src/sections/Console.tsx` and `src/sections/layouts.ts` comments/labels: `13 highlighted routes of 53`.
  - `index.html`: meta/og/twitter descriptions with the measured counts, noscript `Measured 23 December 2026: 392 tools in 52 groups, 53 console routes, 52 console views, 88 test suites, 7 client profiles, and 7 950 console translation keys in six active languages.`
  - `src/i18n/structured-data.generated.ts` regenerated with `bun scripts/generate-structured-data.ts`; all six localized descriptions now carry the counts (version remains 0.1.75).
- Confirmed correct, no change: tools **392** in 52 groups, version **0.1.75**, 88 suites, 7 profiles, 20 hosts. `index.html` intentionally carries no product version literal (`console/tests/site-structured-data.test.ts` asserts this); the version stays generated in `src/product.ts` and the structured data.
- Note on Polish escapes: existing `src/i18n/pl.ts` and `src/i18n/copy/lazy-pl.ts` carry earlier raw Polish copy; every line added or changed by this round has zero raw Polish diacritics and uses `\uXXXX` escapes. `src/i18n/structured-data.generated.ts` is generator output (same policy as before).

No stale `7 888` / routes `52` claims remain in the searched site copy, `index.html` or structured data.

## Health and cost card in the console gallery

- First entry in `newViewRoutes`: `healthCost` (new 8th card), localized in all six languages.
  Route name matches the console navigation (`Health and cost`, `Zdrowie i koszty`, `Zustand und Kosten`, `Salud y coste`, `Santé et coût`, `Стан і вартість`). Description is short and honest: measured `tools/list` cost table for the seven profiles, four `code_health` counts (dead code, duplication, import cycles, complexity), and the changed-only toggle that narrows scanning to files changed since a Git ref.
- Screenshots are element captures of `#main > div` in the phosphor theme:
  - desktop viewport 1440×900 at device scale factor 2, encoded to 640/1280 WebP;
  - narrow viewport 390×844, encoded to 300/450 WebP;
  - six languages × 2 widths for desktop and 2 widths for narrow. The card spans two columns on `sm+` and shows desktop and narrow images together (`src/components/ConsoleGallery.tsx`).
- Observed dimensions (CSS pixels before responsive encoding): PL 2352×1124 / narrow 732×2242; EN 2352×1096 / 732×2162; DE 2352×1124 / 732×2338; ES 2352×1124 / 732×2322; FR 2352×1124 / 732×2338; UK 2352×1096 / 732×2338.
- I opened the generated EN desktop (1280w) and narrow (450w) images: the card shows the cost table for the seven profiles with the "No MCP profile is bound to this session" note (the gallery capture token is unbound, so no `Current` row is claimed), the four `code_health` counts, and the Changed only toggle. Nothing is fabricated.
- Capture tooling only:
  - `scripts/capture-console-gallery.mjs` adds `captureHealthCost`, validates real data, adds narrow alt text and manifest `narrow`, lowers WebP quality 32 → 28, and sets `AGENT_ENV_EVENTS_ENABLED=1` in the capture server because the server card now gates the Events extension on that env flag; it also sets `AGENT_ENV_AUTO_UPDATE=0` for deterministic captures. None of these alter console behaviour.
  - `scripts/check-images.mjs` validates the 8 new views, narrow files, hashes, dimensions and 432 references.
  - `scripts/check-budget.mjs` accounts for the narrow WebP files in the lazy set and expects 8 new views / 66 files per language; thresholds are unchanged (main JS 100 kB / 102 400 B gzip, gallery lazy 1800 kB).
  - `console/tests/site-gallery-data.test.ts` updated and passing.
- Gallery regenerated: **192 shots** (144 theme + 48 new views), **396 WebP files**, 9 670.3 kB total catalogue. Every language's lazy set is inside 1800 kB with 66 files.

## Changelog / recent-changes entry

- `console/CHANGELOG.md` Unreleased now has the **Console health and cost view (23 December 2026)** entry (the **Product site: trust checks section (22 December 2026)** entry from R460 is still there).
- The site `#whats-new` list is generated from released changelog entries only (`scripts/release-history.mjs` ignores `## Unreleased`), and this round makes no version bump or publish. The two entries are in the changelog source and will appear in `#whats-new` at the next release. `src/release-history.generated.json` still matches the 76 released entries.

## Size before and after

Built at baseline `a8fe4dbf` (`/tmp/r462-before-build.log`) and after the changes on the merged tree (`/tmp/r462-after-build-merged.log`) with `npm run build`; entry and gallery chunk sizes measured with `stat -c%s` and `gzip -9 -c`.

| Measure | Before | After | Delta |
| --- | --- | --- | --- |
| Entry script raw | 287 456 B (`index-CAXk-8hA.js`) | 287 554 B (`index-BrcS9Sba.js`) | +98 B |
| Entry script gzip-9 | 90 851 B | 90 707 B | −144 B |
| Gallery component chunk raw | 11 479 B (`Console-BVdBwcmd.js`) | 12 650 B (`Console-CTqmtdyz.js`) | +1 171 B |
| Gallery component chunk gzip-9 | 3 217 B | 3 440 B | +223 B |
| `index.html` raw | 57 329 B | 57 771 B | +442 B |
| `check-budget` main JS | 88.7 kB of 100 kB | 88.7 kB of 100 kB | 0 |
| `check-budget` EN page | 101.4 kB of 120 kB | 101.5 kB of 120 kB | +0.1 kB |
| ES gallery lazy set (worst language) | 1 776.1 kB in 62 files | 1 656.6 kB in 66 files | −119.5 kB |
| Gallery shots / WebP files | 186 / 372 | 192 / 396 | +6 / +24 |
| `check-images` references | 408 | 432 | +24 |

All six gallery lazy sets after: PL 1 605.4 kB, EN 1 543.7 kB, DE 1 637.3 kB, ES 1 656.6 kB, FR 1 623.8 kB, UK 1 603.6 kB (all 66 files, limit 1 800 kB). Main JS gzip-9 is 90 707 B (88.6 KiB), below the 102 400 B gzip budget. The lower WebP quality (32 → 28) paid for the new desktop and narrow files without changing any budget threshold.

Generated files: `src/build-id.ts` updated to `b3df960ab597cf5c` for the merged site sources; `src/i18n/structured-data.generated.ts` and the six gallery manifests regenerated. `src/product.ts` was restored to its tracked date so no unrelated build timestamp is committed (version remains 0.1.75).

## Checks run

| Check | Result |
| --- | --- |
| `npm run build` (site: generators, build-id check, screenshots, Vite, postbuild, inline CSS, `check-images`, `check-budget`) | exit 0, `within budget` |
| `npm run check:images` | exit 0 — 6 hero captures, 192 gallery shots (192 expected), 432 references, all present and checksummed in `dist/client` |
| `node scripts/check-budget.mjs` | exit 0 — `within budget` |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | exit 0 — `facts match: 0.1.75 with 392 tools in 52 groups...` |
| `npm run typecheck` (site) | exit 0 |
| `npm run --prefix console lint` (`tsc --noEmit`) | exit 0 |
| `npm run --prefix console verify:generated` | exit 0 — `PASS verify:generated: 19/19 artifacts fresh` |
| `npm run --prefix console security:scan` | exit 0 — `high=0 medium=116 files=415 packages=391 poisoningTools=392 poisoningSkills=7 poisoningFindings=3 poisoningExempted=3 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match` |
| `npx tsx tests/site-gallery-data.test.ts` (in `console/`) | exit 0 — 144 theme shots + 48 new views, 396 WebP files, health and cost element screenshots, 6 localized copies, rendered lazy tiles |
| `npx tsx tests/site-structured-data.test.ts` (in `console/`) | exit 0 — 6 languages, 4 types each, 10 FAQ questions per language, version 0.1.75 |

`console/docs/proof-security/dependency-scan.md` is unchanged by the scan (source line counts did not move). No other test suites were run for this site-copy round.

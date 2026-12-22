# R370 — Red checks proof (`Root site` and `Operator console`)

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Started from
`main` at `4d5e18d7` with `git pull --rebase origin main`; synced again to
`origin/main` (`f3dfbc4a`) before the commit. The version stays **0.1.73** (no
bump, publish, tag or force push). **386 tools in 52 groups**, **88 suites**,
**7 client profiles**, all thresholds and the context-cost prefix hashes stay
unchanged. Other chats' commits are kept.

## Cause and culprit

CI run `50589826913` on `4d5e18d7` had 19 of 21 green checks. The two red jobs
were `Root site` (job `156101107166`) and `Operator console` (job `156101107065`).

| Job | Exact error from the API log | Source location |
| --- | --- | --- |
| `Root site` | `check-images: 3 image problem(s)` — `hero version 0.1.72 does not match console 0.1.73`, `hero version 0.1.72 does not match src/facts.ts 0.1.73`, `gallery version 0.1.72 does not match console 0.1.73`; `error: script "build" exited with code 1` (`Root site/7_Build.txt` lines 108-112). | `scripts/check-images.mjs:112`, `scripts/check-images.mjs:113`, `scripts/check-images.mjs:245-246` |
| `Operator console` | `AssertionError [ERR_ASSERTION]: gallery version matches the console version` — `'0.1.72' !== '0.1.73'` (`Operator console/11_Run the end-to-end suite.txt` lines 4088-4099). | `console/tests/site-gallery-data.test.ts:325:10` |

Both failures reproduce locally on `4d5e18d7`: `bun run build` exits 1 with the
same three `check-images` lines, and `cd console && npx tsx tests/site-gallery-data.test.ts`
exits 1 with the same assertion.

The commit that broke both checks is **`bd3f43c6`** ("Prepare console 0.1.73
with shared MCP and Dojo skill routing, opt-out and read-only version pins").
It moved `console/package.json`, `src/facts.ts` and `src/product.ts` to 0.1.73
but did not regenerate the hero and gallery captures/manifests, and left the
capture script, gallery copy and hero/gallery test assertions on 0.1.72. Its
added English release copy also put the initial main JS over the existing
100 kB gzip budget by a few bytes once `check-images` was fixed, so the root
site needed both the capture refresh and a bundle fix without touching the
threshold.

Local runs on worktrees from the requested range (same commands, before any fix):

| Commit | `Root site` local build | `Operator console` gallery test |
| --- | --- | --- |
| `03a9d379` | exit 0, `check-images` clean, `check-budget: within budget` | exit 0, `site gallery data tests passed` |
| `81f352e5` | exit 0, `check-images` clean, `check-budget: within budget` | exit 0, `site gallery data tests passed` |
| `bd3f43c6` | exit 1, `check-images: 3 image problem(s)`, `error: script "build" exited with code 1` | exit 1, `AssertionError [ERR_ASSERTION]: gallery version matches the console version` (`'0.1.72' !== '0.1.73'`) |

## Fix on `main`

While R370 was diagnosing and testing the fix, other chats pushed the fixes for
the same regression to `origin/main`; R370 synced to them and did not revert or
duplicate them:

- **`cce97930`** ("Refresh all six console galleries for 0.1.73 and validate
  rendered version labels") re-captured all six console galleries and the hero
  at 0.1.73, updated `src/hero.generated.json`,
  `src/console-gallery.generated.json` and the six language slices, made the
  capture script and localized discovery descriptions produce the current
  version from `{version}`/`pkg.version` instead of a literal, and made the
  gallery/hero test assertions use `manifest.version`/`pkg.version` (including
  rendered version-label checks). No check was removed or weakened.
- **`8b349b95`** ("Load localized release history on demand to keep the initial
  bundle under 100 KiB") moved release history into the lazy per-language copy
  chunks and lazy-loaded the `Releases` section, keeping the initial main JS
  under the existing 100 kB gzip budget without changing the threshold or code
  splitting limits. Measured on the final tree: standard zlib sum **98581 bytes
  of 102400** (3819-byte margin).

R370's own local recaptures and copy edits were based on the older base, were
superseded by those commits, and were discarded on sync so the other chats'
work is preserved. This R370 commit adds the proof file only; there are no
product changes from R370 that duplicate or revert `cce97930` or `8b349b95`.
Version consistency was checked on the final tree: `console/package.json`,
`src/facts.ts`, `src/product.ts`, `src/hero.generated.json`,
`src/console-gallery.generated.json` and the built `dist/client/index.html` all
carry 0.1.73. Remaining `0.1.72` strings are historical release entries in the
lazy localized copy (and unrelated test fixtures), not current-version checks;
`rg` finds no current `0.1.72` literal in the root site source, scripts or
`site-gallery-data.test.ts`.

## Green evidence after the fix

Full suite and fast gates were run on `54056742`; root-site and site-test files
are unchanged through the final base `f3dfbc4a` (`git diff --name-only`
returns no matching files), and the fast console gates were rechecked on
`f3dfbc4a`.

| Gate | Result |
| --- | --- |
| `Root site` local: `bun run typecheck` | Exit 0. |
| `Root site` local: `bun run build` | Exit 0: `check-images` reports no problems and `check-budget: within budget`; standard zlib initial main JS 98581 bytes of the unchanged 102400-byte limit. |
| `Root site` local: branding grep | `BRANDING_OK` (no PHOSPHOR/example.com matches in `dist/`). |
| `Root site` local: `bun run dev -- --port 8788 --strictPort` | `GET /api/health -> {"ok":true}`, `GET /` serves the expected MCP-AIO title, `/pricing`, `/docs`, `/changelog`, `/styleguide` return 200, `GET /api/nope -> 404`, `SITE_SMOKE_OK`. |
| `Operator console` local: `npx tsx tests/site-gallery-data.test.ts` | Exit 0: `site gallery data tests passed: 144 theme shots + 42 new views (6 languages), 372 WebP files, six localized copies, discovery, deliveries and feedback-review evidence, rendered lazy tiles and six localized hero captures with preload and Worker localization`. |
| `Operator console` local: `npx tsx tests/site-structured-data.test.ts` | Exit 0: `site structured data: 6 languages, 4 types each, 10 FAQ questions per language, version 0.1.73`. |
| `npm run lint` (console) | Exit 0 (`tsc --noEmit`). |
| `npm run i18n:gate` (console) | Exit 0. |
| `npm run build` (console) | Exit 0. |
| `npm test` (console, existing 88-suite command) | Passed on `54056742`: exit 0, log line `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` (88 suites, existing command). |
| `memory-recall-eval.mts --gate --no-json` (console CI) | Exit 0: `GATE PASS: 4/4 thresholds met`. |
| `verify:docs` (`agent-env-mcp-server`) | Exit 0; 386 tools/52 groups/88 suites and every link/anchor match. |
| `check:facts` (root) | Exit 0: `facts match: 0.1.73 with 386 tools in 52 groups, 88 test suites, 7 client profiles (github main)`. |
| `verify:generated` (console) | Exit 0: `PASS verify:generated: 6/6 artifacts fresh`. |
| `security:scan` (console) | Exit 0: `high=0 medium=104 files=364 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`. |

The proof commit was pushed to `main` and `.github/workflows/ci.yml` was
dispatched by hand; the CI check-runs on the final commit are reported with
the handoff.

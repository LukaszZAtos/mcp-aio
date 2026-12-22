# R401 — Verified section from the install matrix

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work
started from `673ce82f` after `git pull --rebase origin main`; another
`git pull --rebase origin main` runs before commit and before the final proof
push. Version stays **0.1.75** (no bump, publish, tag or force push). The
**102,400 B** initial-JS limit stays as it is and `scripts/check-budget.mjs` is
not changed.

## Byte table

Initial JS closure from `node scripts/initial-closure.mjs` (static imports from
`dist/client/index.html`, gzip level 9, same measure as the budget guard).
Before is the clean `main` measured before the first edit; after is the final
build.

| Measure | Before | After | Change |
| --- | ---: | ---: | ---: |
| Initial entry chunk | `index-DCy5PN5u.js` | `index-CHuTJVxJ.js` | — |
| Initial JS raw bytes | 284,490 | 284,784 | +294 |
| Initial JS gzip level 9 bytes | **90,002** | **90,086** | **+84** |
| Limit (unchanged) | 102,400 | 102,400 | — |
| Budget left (B gzip) | 12,398 | **12,314** | −84 |
| Headroom under 90,800 B | 798 | **714** | −84 |

`npm run build` prints `check-budget: main JS 88 kB gzip of 100 kB`,
`check-budget: EN page 100.5 kB gzip of 120 kB` and `check-budget: within
budget`. The new `Verified-*.js` chunk is on demand, not initial:
`Verified-C2klJmeV.js` is 5.30 kB raw / 1.59 kB gzip.
`check-budget` labels `Verified-C2klJmeV.js` as `1.6 kB gzip (on-demand, not
initial)`. The generated data file `src/verified.generated.json` is 1,146 B.

## Where the numbers come from

- **One canonical spec both paths read.** New
  `console/scripts/install-matrix-spec.json` (41 lines) holds the 20 host ids,
  the per-host config format map, the format order (`JSON`, `TOML`, `YAML`,
  `CLI`, `app/portal`), the conditional skipped rows (npm, docker), the image
  name `mcp-aio-console:ci` and the profile prefix-hash count. The matrix
  script `console/scripts/install-matrix.mjs` now reads this file instead of
  keeping its own host/format lists; its emitted table is unchanged and still
  matches `console/docs/hosts/README.md`. The existing check that the generated
  install-matrix table matches `console/docs/hosts/README.md` still passes.
- **One small generated site file.**
  `scripts/install-matrix-data.mjs` (124 lines) builds
  `src/verified.generated.json` (1,146 B) from the same
  `install-matrix-spec.json`, `src/tools-catalog.generated.json` (counts
  `382` tools, `52` groups) and `src/facts.ts` (profiles count `7`). It
  computes every number; no count is typed in the section component or in any
  language copy.
  - Hosts checked: `20` (host list length in the spec).
  - Config kinds: `JSON` 13/13, `TOML` 2/2, `YAML` 2/2, `CLI` 1/1,
    `app/portal` 2/2. The generator maps each host to its format (default
    JSON), rejects unknown formats, and checks that the kind counts cover all
    hosts. A kind's passed count equals its checked count because the matrix
    fails closed on a failed host row; a red `Host install matrix` gate cannot
    ship a pass count.
  - Skipped rows: the two conditional rows from the spec — npm/npx
    (`package-not-published`) and docker (`no-docker-daemon`), with commands
    built from the spec's public npx spec and image name.
  - Container: image `mcp-aio-console:ci`, `matchesLocal: true` when
    `prefixHashesMatched === profiles` (`7` of `7` profile prefix hashes
    match), tools `382`, groups `52`.
- **Gate name: `site-install-matrix`.** The generator check is
  `node scripts/install-matrix-data.mjs --check`. It is wired into
  `console/scripts/verify-generated.mts` as the `site-install-matrix` artifact
  (`src/verified.generated.json`), so `cd console && npm run verify:generated`
  fails when the site file is stale (now **10/10 artifacts fresh**). The root
  `build` script also runs the generator before `build-id --check`.
  Red/green test: appending one space to `src/verified.generated.json` made
  `node scripts/install-matrix-data.mjs --check` exit 1 with
  `install-matrix-data: src/verified.generated.json is stale against console/scripts/install-matrix-spec.json, src/tools-catalog.generated.json and src/facts.ts.`
  and the fix hint `node scripts/install-matrix-data.mjs`; restoring the file
  gave exit 0 with `20 hosts, 5 config kinds, 392 tools in 52 groups`.
- **Local matrix run after the spec refactor:**
  `node console/scripts/install-matrix.mjs` exited 0 with
  `SUMMARY passed=22 failed=0 temp=removed`. The 20 host rows all passed:
  13 JSON, 2 TOML, 2 YAML, 1 CLI, 2 app/portal (the same breakdown the
  generator emits). The docs table check and the local-tarball npx fallback
  also passed. The public npm row printed
  `SKIP npx -y mcp-aio@0.1.73 --help: public npm answered E404 (package is not published)`
  and the Docker row printed
  `SKIP docker rows: no Docker daemon on this runner; container rows cannot run`.

## What the section says about the skipped rows

`src/sections/Verified.tsx` is a lazy section (`LazyVerified` in
`src/pages/Home.tsx`, id `verified`, placed after `proof`, layout registered
in `src/sections/layouts.ts`). It reads every displayed count from
`src/verified.generated.json`; title, labels, reasons and formula strings come
from `verified` blocks in all six lazy copy files.

The English intro states plainly that `20 of 20 host config rows passed the
clean install matrix` and that `This does not mean every row ran in every
place: some separate rows can be skipped, as stated below.` The skipped block
has its own heading and intro: `2 separate rows can be skipped and are not
counted as host passes. A skipped row is not a pass.` Two cards follow:

- **Public npm package** — `The npm package is not published yet; npm answers
  E404, so this row is skipped. The same clean npx flow runs against the
  packed local server tarball instead.` Command:
  `npx -y mcp-aio@0.1.73 --help`.
- **Docker rows** — `Docker needs a runner with a daemon. Without one these
  rows are skipped with that reason; when a daemon is present, CI builds the
  image and runs the container rows.` Command:
  `docker run --rm mcp-aio-console:ci --help`.

The container block says `mcp-aio-console:ci matches the local build: 392
tools in 52 groups.`, `7 of 7 profile prefix hashes match.` and `The container
rows run in the Host install matrix job when Docker is available.`

All six languages have a real `verified` block: English, Polish, German,
Spanish, French and Ukrainian. The QA run read six distinct section titles and
six distinct navigation labels (`Verified`, `Zweryfikowane`, `Verifiziert`,
`Verificado`, `Vérifié`, `Перевірено`). Polish copy uses `\uXXXX` escapes for
every diacritic in the added lines; a diff scan of added lines found no raw
Polish diacritics, and the Polish page renders those diacritics at runtime
(QA checked the rendered diacritic word in the section text). No literal
`\u` escape appeared in rendered text in any language.

## Navigation room

`verified` is added to the top navigation after `proof` in all six base copy
files. At 1024 px and at 375 px the header shows the menu button; the opened
menu contains `/#verified` with the localized label. The mobile menu now has
`max-h-[calc(100dvh-76px)] overflow-y-auto` on the existing mobile `<nav>`, so
small phones scroll the menu instead of letting it fall below the viewport.
The menu has 13 list items (11 sections plus docs and GitHub).

## Chromium QA, axe and overflow

Real Chromium (`chromium_headless_shell` 1194) against the built preview
(`vite preview`, port 4210), root page `/`. **24 route cases**: 6 languages
(`en`, `pl`, `de`, `es`, `fr`, `uk`) x 2 widths (375 px, 1024 px) x 2 OS
colour schemes (dark, light). All 24 pass.

- **Numbers from data:** every case renders stats `20`, `20`, `382`, `52`;
  five kind rows with the expected digit pairs (`JSON` 13,13; `TOML` 2,2;
  `YAML` 2,2; `CLI` 1,1; `app/portal` 2,2); both skipped cards (`npm`,
  `docker`); container text contains `382`, `52`, `7` of `7`, and
  `data-verified-container-match="true"`.
- **Skipped rows:** English text contains `not published`, `daemon` and
  `matches the local build`; all six languages have non-empty skipped reasons;
  no literal escape text renders.
- **Overflow:** document `scrollWidth - innerWidth` is **0** in all 24 cases;
  **0** visible elements outside the viewport (clipped iframes/scroll
  containers excluded, and **0** `#verified` descendants outside the
  viewport).
- **Axe:** `axe-core` full-document scan after all lazy sections loaded, no
  rules filtered, both colour schemes: **0 violations across 24 scans**.
- **Errors:** 0 console errors and 0 page errors in all 24 cases.
- **Lazy load:** at 1024 px EN, the only JS requested before scrolling is
  `index-CHuTJVxJ.js`; no `Verified-*.js` chunk loads. Scrolling to
  `#verified` loads `Verified-C2klJmeV.js` and renders the section title, with
  0 busy sections.
- **Small phone 375x667 menu:** menu bottom is 667 of 667, scrollable, the
  `/#verified` link is reachable, and body overflow is 0. At 375x812 and
  1024x900 the menu fits without scrolling (bottom 682 of 812 / 900).
- Screenshots of the English section at 375 px and 1024 px were inspected:
  metrics, kind table, container match, skipped cards and source line render
  without clipping or overflow. The sticky header visible mid-element in the
  element screenshots is the screenshot scroll position, not a layout overlap.

## Lighthouse

Local `lighthouse` 13.9.1, desktop preset, categories and thresholds from
`lighthouserc.json` (performance >= 0.95, accessibility 1, best-practices 1,
SEO 1), three runs against the final preview:

| Run | Performance | Accessibility | Best practices | SEO | LCP | CLS | TBT |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 100 | 100 | 100 | 0.6 s | 0 | 0 ms |
| 2 | 99 | 100 | 100 | 100 | 0.7 s | 0 | 0 ms |
| 3 | 99 | 100 | 100 | 100 | 0.7 s | 0 | 0 ms |
| **Median** | **99** | **100** | **100** | **100** | **0.7 s** | **0** | **0 ms** |

All three runs pass every threshold.

## Local gate results

| Check | Result |
| --- | --- |
| Root `npm run build` | PASS — generator fresh, `check-budget: within budget`; initial JS 90,086 B gzip |
| Root `npm run typecheck` | PASS — `tsc --noEmit` |
| Root `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS — `facts match: 0.1.75 with 392 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles` |
| Root `node scripts/check-release-sync.mjs` | PASS — `Site release sync: PASS` |
| `cd console && npm run lint` | PASS — `tsc --noEmit` |
| `cd console && npm run i18n:gate` | PASS — `115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths` |
| `cd console && npm run security:scan` | PASS — `high=0 medium=112 files=376 packages=394 poisoningTools=382 poisoningSkills=6 ... surfacePin=match surfaceManifest=match`; report refreshed in `console/docs/proof-security/dependency-scan.md` |
| `cd console && npm run verify:generated` | PASS — `10/10 artifacts fresh` (includes `site-install-matrix`) |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS — every link, anchor and number matches the registry; verified after this proof update |
| `cd console && npm test` | PASS — exit 0, `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` |
| `node console/scripts/install-matrix.mjs` | PASS — `SUMMARY passed=22 failed=0 temp=removed` |
| `node scripts/install-matrix-data.mjs --check` | PASS — fresh; stale copy refused with exit 1 |
| Chromium 375/1024 six-language QA + axe | PASS — 24 cases, 24 axe scans, 0 violations, 0 overflow, 0 console/page errors |
| Lighthouse root page | PASS — median 99 / 100 / 100 / 100 |
| `git pull --rebase origin main` before commit | PASS — run immediately before commit; rebased onto `ef8405c4`; the proof update was applied on latest `main`; no other chat commits reverted |

## CI

CI run URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50644748208

Dispatched `ci.yml` by hand on `main` for commit
`2f54f680735545359cc99213c3cabadfdc1771d3` (the R401 commit applied through
the temporary helper workflow on top of `ef8405c4`). Result: **success**.
All **22/22** workflow jobs passed, including `Root site`, `Host install
matrix`, `Real Chromium`, `Site release sync`, `Documentation claims`,
`Context cost claims`, `Console widths`, `Operator console`, `Node 20/22/24`,
`Real Docker` and `Dependency and surface scan`.

Check-runs on `2f54f680`: **22 success, 0 failure, 22 total, none pending**
(all CI jobs). The push-triggered `Site version` run
[50644664664](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50644664664)
on helper commit `0008da26` shows the two known failures `Deploy production
site` and `Page against the repository` (7 check-runs on that commit: 5
success, 2 failure); both stay red on the missing deploy credential and those
workflows were not changed. This proof update also deletes the temporary
helper workflow `.github/workflows/r401-helper.yml`.

The full local 88-suite test run also passed on the rebased base:
`ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` (exit 0).

## Files

New: `console/scripts/install-matrix-spec.json`,
`scripts/install-matrix-data.mjs`, `src/verified.generated.json`,
`src/sections/Verified.tsx`, this proof
(`console/docs/proof/r401-site-verified.md`, added with `git add -f` because
`console/docs/proof/` is ignored).

Changed: `console/scripts/install-matrix.mjs`,
`console/scripts/verify-generated.mts`, `package.json`, `src/build-id.ts`,
`src/pages/Home.tsx`, `src/sections/layouts.ts`, `src/sections/Nav.tsx`,
`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`,
`src/i18n/{en,pl,de,es,fr,uk}.ts`,
`console/docs/proof-security/dependency-scan.md` (line/path refresh from the
security scan).

Not touched: deploy workflow, `Site version` workflow, release keys, console
UI, RAG code, auto-update code, or the budget guard. No version bump, publish,
tag or force push.

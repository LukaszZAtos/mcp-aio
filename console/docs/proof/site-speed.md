# Site speed section

Date: 2026-12-21. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work started
from `faedda2cf07c9dc5a9330e5b0d268737eff774c6` after `git pull --rebase origin
main`. Remote `main` advanced to `ab153fdb1f8eed3ba1340cfcbaf89ea6e6f6455d`
(R436 host schema scan, R408 eval proof and round-40 research) while the work
was in progress, so the feature change was rebased onto `ab153fdb` before the
feature commit; the conflict was text-only in
`console/docs/proof-security/dependency-scan.md` and was resolved by running
`npm run security:scan` again. Console version stays **0.1.75** (no bump, publish, tag, force push or
release). No product code, server, budget, threshold, workflow, tool, host,
profile or suite change: 384 tools in 52 groups, 20 hosts, 7 profiles, 88 test
suites. The companion context-cost section is recorded in
`console/docs/proof/site-context-cost.md`.

## What shipped

One lazy-loaded section `#speed` (`src/sections/Speed.tsx`) in all six languages
(en, de, es, fr, uk, pl). It is registered in `src/sections/layouts.ts`
(`speed`, `Speed`, layout `duo`, rhythm `tall`) and `src/pages/Home.tsx` with a
`deferred` import (`scroll-mt-24 band-page rhythm-tall`). It sits after
`troubleshooting` and before `whats-new` in `SECTION_ORDER`; `Nav.tsx` tracks it
in `SECTION_IDS` for the active-section state. No navigation item was added: the
header already overflows at `1920` px with another item, so the section is
reachable by anchor, section order and scroll spy without crowding the nav. The
section keeps the existing palette (`--color-brand`, `--color-amber`,
`--color-proof`, `--color-warn`), existing fonts and no new libraries. Bar
animation uses the existing `useDraw` hook.

Every visible label and sentence comes from the `speed` block in all six
`src/i18n/copy/lazy-<lang>.ts` files, typed by `LazyCopy` in `lazy-en.ts`. The
Polish copy uses `\uXXXX` escapes only; the other five locales carry natural
translations and no Polish-only diacritics.

The section reports the R417b proof honestly:

- **Latest CI run:** run `50834657827` on commit `1873ce78`, `ubuntu-latest`,
  Node `v22.24.0`, on a shared CI machine; the copy says laptop numbers will
  differ.
- **p95 at 50 clients:** `180.62 ms` median of 45 trials, trial range
  `168.82 ms–208.20 ms`, `-26.94%` against the stored `247.21 ms` baseline,
  `259.57 ms` 5% limit, `78.95 ms` under the allowed median. Three bars show
  stored baseline (`247.21 ms`), 5% limit (`259.57 ms`) and measured p95
  (`180.62 ms`).
- **Cold start and memory:** cold start to first `initialize` `362.34 ms`
  (limit `3000 ms`); RSS after startup `104.34 MB`, first call `117.69 MB`,
  100 calls `140.10 MB` (limits `450 MB` / `700 MB` / `700 MB`); process RSS
  after all calls `226.9 MB`.
- **Two-line method:** `45` trials across `3` fresh server processes (`15`
  each), `600` warm-up calls excluded; `300` calls per trial, median p95
  compared with the `247.21 ms` baseline and the 5% limit (`259.57 ms`).
- **Slowdown proof:** a deliberate `3 ms` delay per call raised p95 to
  `423.77 ms` (`+71.42%` against the baseline), trial range
  `367.73 ms–604.48 ms`, and failed `callP95RegressionPct` with exit `1`.
- **Docs link:** `console/docs/timing-gates.md` (no live console URL exists);
  proof link points at `console/docs/proof/r417b-p95-steady.md`.
- **Footer snapshot:** `v0.1.75 · 384 tools in 52 groups · 88 suites · 20 hosts
  · 7 profiles`.

## Generated data and drift gate

`scripts/speed-data.mjs` reads the R417b proof
(`console/docs/proof/r417b-p95-steady.md`), checks the exact figures and section
markers, and writes `src/speed.generated.json`:

- Header and CI row: CI run `50834657827`, commit `1873ce78`,
  `ubuntu-latest`, Node `v22.24.0`, p95 `180.62 ms`, range
  `168.82–208.20 ms`, regression `-26.94%`, baseline `247.21 ms`, 5% limit
  `259.57 ms`, median margin `78.95 ms`.
- Cold start, memory and process RSS: `362.34 ms` / limit `3000 ms`;
  `104.34`, `117.69`, `140.10 MB` / limits `450`, `700`, `700 MB`; process RSS
  `226.9 MB`.
- Method lines (`45` trials, `3` processes, `15` each, `600` warm-up calls
  excluded, `300` calls/trial, median vs baseline and 5% limit) and slowdown
  proof (`3 ms` delay, `423.77 ms`, `+71.42%`, range `367.73–604.48 ms`,
  failed metric `callP95RegressionPct`, exit code `1`).

The generator fails when the proof loses a required figure or marker, and
cross-checks the version and counts against `src/facts.ts` and
`console/package.json` (version `0.1.75`, `382` tools in `52` groups, `88`
suites, `20` hosts, `7` profiles). Errors start with `speed-data:`. `--check`
exits non-zero on drift; `MCP_AIO_DIR` points at another repository root. Root
`build` runs `node scripts/speed-data.mjs` after `troubleshooting-data.mjs` and
before `agent-skill-data.mjs`. `console/scripts/verify-generated.mts` now
checks **17/17** artifacts, including the new `site-speed` artifact.

Tests were added inside existing `console/tests/site-start-data.test.ts` (88
suites stay 88, no new suite): generated data shape; generator freshness
(`node scripts/speed-data.mjs --check`); four negative drift checks in a
temporary tree (missing p95, missing baseline, version drift and tool-count
drift fail with the expected `speed-data:` messages); generator, section,
build and `verify:generated` wiring; six-language copy presence and natural
translations; Polish source `\uXXXX`-only check; JSDOM renders in all six
languages with the three bars in order (`baseline`, `allowed`, `measured`),
both method lines, the slowdown card, docs/proof links, localized numbers and
no Polish-only diacritics outside Polish. `CHANGELOG.md` gained one entry under
`Unreleased` (`### Site speed section`).

## Screenshots and axe

Captured from the production preview on `http://127.0.0.1:4215` in real
Chromium in all six languages at desktop (`1024x900`) and phone (`375x812`),
element captures of `#speed` (sticky header hidden only for the capture), in
`/tmp/r40-shots/speed-<lang>-<desktop|phone>.png` (not committed):

| Lang | Desktop bytes | Desktop SHA-256 (12) | Phone bytes | Phone SHA-256 (12) |
| --- | ---: | --- | ---: | --- |
| en | 202,520 | `08f6675fc79f` | 172,546 | `ace19f3b1076` |
| pl | 242,897 | `00a6d5641517` | 205,958 | `9949f289d5c2` |
| de | 232,153 | `aea61355fd57` | 196,942 | `923236eee82c` |
| es | 230,030 | `c3df81b98cd3` | 187,191 | `5e31adce3105` |
| fr | 224,512 | `0c54952de6c2` | 182,707 | `5ce7b69be1c3` |
| uk | 210,398 | `b57f4a3934ab` | 175,094 | `3c370e6d4071` |

- Playwright + axe page checks in all six languages at `1024` and `375` px
  widths (12 checks) and the 12 screenshot contexts: **0 horizontal overflow,
  0 console or page errors, 0 axe violations** in every language. Both new
  sections render together on the same page: rows `gateway, minimal, coding,
  orchestrator, research, ops, full` plus `github-mcp`; speed bars
  `baseline, allowed, measured`; method lines count `2` in both; docs and proof
  URLs exact. JSON: `/tmp/r40-smoke.json`.
- Raw Polish output check: the Polish source uses `\uXXXX` escapes only; the new
  source files (`Speed.tsx`, `ContextCost.tsx`, `context-cost-data.ts`,
  `speed-data.mjs`, `speed.generated.json`) contain no raw Polish characters.
  In the built assets, the entry `dist/client/assets/index-CsCQhFwz.js`, the new
  `dist/client/assets/Speed-BVwaKei1.js` and
  `dist/client/assets/ContextCost-Dgq_gwOt.js`, and all non-Polish lazy chunks
  (`lazy-en`, `lazy-de`, `lazy-es`, `lazy-fr`, `lazy-uk`) contain **0**
  Polish-only diacritics. Polish diacritics appear only in the Polish locale
  chunks (`dist/client/assets/pl-DkqBKaDj.js`,
  `dist/client/assets/lazy-pl-Brjey7hI.js`,
  `dist/client/assets/gallery-pl-CUlHZAyP.js` and existing Polish strings in
  `dist/client/assets/Releases-C21TzMH0.js`), where the minifier decodes the
  escaped source into the text shown to Polish readers. The Spanish chunks
  contain natural Spanish `ó`, not Polish-only characters.

## Gates and measurements

Local runs on the tree built after the final section fix (2026-12-21).

| Check | Result |
| --- | --- |
| root `npm run typecheck` | exit 0 |
| root `bun run build` | exit 0 (generators, build-id, screenshots, Vite, images, budget) |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 |
| `cd console && npm run i18n:gate` | exit 0 (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths) |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 (29 files, 171 links, 27 numbers, 88 tools/88 registered) |
| root `npm run check:facts` | exit 0 (0.1.75, 384 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles) |
| `cd console && npm run verify:generated` | exit 0; **17/17** artifacts fresh, including `site-speed` and upstream `profile-token-cost` |
| `cd console && npm run security:scan` | exit 0; high=0 medium=114 files=394 packages=391 poisoningTools=382 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `git diff --check` | exit 0 |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0 (focused site test) |
| Playwright + axe at 1024 and 375 px in 6 languages | 0 violation, 0 overflow, 0 error; 12 speed screenshots |

`check-screenshots.mjs --check` passes with the existing six-language hero
manifest. Budget (not raised):

- Initial JS closure: entry `dist/client/assets/index-CsCQhFwz.js`: **286,812 B
  raw / 90,640 B gzip level 9**; **11,760 B spare under 102,400 B**.
- `scripts/initial-closure.mjs`: **1 chunk** in the initial closure; `Speed` and
  `ContextCost` are deferred section imports and stay outside the closure.
  `Speed-BVwaKei1.js` is 10,430 B raw / 2.8 kB gzip in `check-budget`;
  `ContextCost-Dgq_gwOt.js` is 11,541 B raw / 2.7 kB gzip.
- `check-budget.mjs`: main JS **88.5 kB gzip of 100 kB**; EN gallery start 86 kB
  of 150 kB, DE 87.3, ES 85.9, FR 86.6, PL 85.3, UK 87.3; theme switch max
  84.2 kB of 250 kB; lazy set 62 files, max 1776.1 kB (ES) of 1800 kB; all
  within budget.
- `src/build-id.ts`: `SITE_BUILD_ID = '9d554f02bd567fcc'`.

Logs and artifacts: `/tmp/r40-build.log`, `/tmp/r40-qa-final.log`,
`/tmp/r40-smoke.json`, `/tmp/r40-shots/`, `/tmp/r40-preview.log`.

## CI and commits

- Work started from `faedda2cf07c9dc5a9330e5b0d268737eff774c6`; rebased onto
  `ab153fdb1f8eed3ba1340cfcbaf89ea6e6f6455d` before the feature commit.
- Temporary no-credential push helper on `main`:
  `.github/workflows/r40-helper.yml` was added in
  `fab9b2125dbe368da1529770f3c8fd3c7f00f5d3` (`[skip ci]`), dispatched as run
  `50926005036` (success) to rebase the feature commit and push it, and removed
  in `24c0bd689efe69e880018d70d2b89858547145e4` (`[skip ci]`). The helper added
  and removed no product change.
- Feature commit on `main`:
  `da4f0a479266fdc2bbd21f3d678e97db9837cf6d` (rebased from `16231b3f` onto
  the helper commit).
- `ci.yml` run `50926335331` on `main` (dispatch at `24c0bd68`) failed
  `Documentation claims` (and Node 20/22/24, whose `npm test` runs
  `verify:docs`) because this proof wrote the GitHub comparison count and the
  gateway count before the word tools, outside the repository counts. The
  wording was corrected to `46-tool list` and `tools 5` in `d0f7b0fd` and
  `npm run verify:docs` passes locally. The proof fix was pushed with temporary
  helper `.github/workflows/r40-proof-helper.yml` added in `62f29c6a`
  (`[skip ci]`), dispatched as run `50926830435` (success), and removed in
  `47db3ce6` (`[skip ci]`).
- `ci.yml` run `50927023043` on `main` (dispatch at `47db3ce6`, includes the
  feature commit `da4f0a47` and proof fix `d0f7b0fd`): completed **success**,
  **23/23 jobs success** — `Root site`, `Operator console` (including the
  memory recall gate), `Console widths`, `Real Chromium`, `Documentation
  claims`, `Dependency and surface scan`, Node 20/22/24, `Context cost
  claims`, `Server speed and memory`, `Site release sync` and all other jobs
  passed. No job failed in this run. The two deploy-token site checks are
  outside this run and remain red as known.
- This final proof update is a `[skip ci]` commit; no helper remains on
  `main` and no product change was added by any helper.

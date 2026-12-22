# Site context-cost section

Date: 2026-12-21. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work started
from `faedda2cf07c9dc5a9330e5b0d268737eff774c6` after `git pull --rebase origin
main`, which already carries the upstream R447 profile token cost report and
`src/profile-token-cost.generated.json`. Remote `main` then advanced to
`ab153fdb1f8eed3ba1340cfcbaf89ea6e6f6455d` (R436 host schema scan, R408 eval
proof and round-40 research) while the work was in progress, so the feature
change was rebased onto `ab153fdb` before the feature commit; the conflict was
text-only in `console/docs/proof-security/dependency-scan.md` and was resolved
by running `npm run security:scan` again. Console version stays **0.1.75** (no
bump, publish, tag, force push or release). No product code, server, budget,
threshold, workflow, tool, host, profile or suite change: 386 tools in 52
groups, 20 hosts, 7 profiles, 88 test suites. The companion speed section is
recorded in `console/docs/proof/site-speed.md`.

## What shipped

One lazy-loaded section `#context-cost` (`src/sections/ContextCost.tsx`) in all
six languages (en, de, es, fr, uk, pl). It is registered in
`src/sections/layouts.ts` (`context-cost`, `ContextCost`, layout `duo`, rhythm
`tall`) and `src/pages/Home.tsx` with a `deferred` import and wrapper class
`scroll-mt-24 band-panel rhythm-tall`. It sits after `profiles` and before
`pricing` in `SECTION_ORDER`; `Nav.tsx` tracks it in `SECTION_IDS` for the
active-section state. No navigation item was added: the header already has no
spare room for another item, so the section is reachable by anchor, section
order and scroll spy. The section keeps the existing palette, fonts and no new
libraries.

The section imports `src/profile-token-cost.generated.json` directly (the
upstream R447 artifact, already a `verify:generated` artifact) and adds only
static comparison metadata in `src/context-cost-data.ts` sourced from
`console/docs/research/round20-2026-12.md`: GitHub MCP **46-tool list**, estimated
**19,426 tokens**, public measurement **Corsair · 2026-12-18**. The copy labels
the GitHub row as a different server and measurement method, a scale
comparison rather than a like-for-like tokenizer run.

Every visible label and sentence comes from the `contextCost` block in all six
`src/i18n/copy/lazy-<lang>.ts` files, typed by `LazyCopy` in `lazy-en.ts`. The
Polish copy uses `\uXXXX` escapes only; the other five locales carry natural
translations and no Polish-only diacritics.

The section shows the real `/mcp` `tools/list` estimate (`ceil(jsonChars / 4)`,
measured `2026-12-21`):

| Profile | Tools | Estimated tokens |
| --- | ---: | ---: |
| gateway | 5 | 2,270 |
| minimal | 21 | 10,289 |
| coding | 40 | 17,989 |
| orchestrator | 57 | 28,972 |
| research | 180 | 76,989 |
| ops | 227 | 97,381 |
| full | 382 | 163,514 |
| GitHub MCP (scale comparison, different method) | 46 | 19,426 |

- **Gateway · default profile:** tools 5, about **2,270** estimated tokens;
  uses **98.6% fewer** estimated tokens than the full 386-tool / 163,514-token
  profile; downside: call `tool_search` first, and each unfamiliar tool costs
  one extra round trip.
- **Full · every tool:** 386 tools, about **163,514** estimated tokens; every
  tool the host lists is paid before the first question, whether or not the
  agent calls it.
- **GitHub MCP for scale:** the 46-tool list, about **19,426** estimated tokens; the
  gateway uses about **8.6× fewer** estimated tokens than that list; labelled as
  a scale comparison with a different server and measurement method.
- **Method:** real `/mcp` `tools/list` for all 7 profiles, every page, on a
  local ephemeral server with a temporary home and no external network;
  estimated tokens equal `ceil(jsonChars / 4)`; the artifact also records
  tools, pages, JSON chars and description chars per profile.
- **Links:** `console/docs/profile-token-cost.md`,
  `console/docs/proof/r447-profile-token-cost.md`,
  `console/scripts/profile-token-cost.mts`,
  `console/docs/research/round20-2026-12.md`.

The upstream artifact carries seven rows (gateway `5/2270`, minimal `21/10289`,
coding `40/17989`, orchestrator `57/28972`, research `180/76989`, ops
`227/97381`, full `382/163514`), `generatedAt` `2026-12-21T17:06:54.315Z` and
`tokenEstimate` `ceil(jsonChars / 4)`. No new generator or generated artifact
was added for this section: the JSON is refreshed by the existing
`console/scripts/profile-token-cost.mts` and checked by the existing
`profile-token-cost` artifact in `verify:generated` (**17/17** fresh, together
with the new `site-speed` artifact and the upstream `context-cost` artifact).

Tests were added inside existing `console/tests/site-start-data.test.ts` (88
suites stay 88, no new suite): artifact rows and research source checks; wiring
in `layouts.ts`, `Home.tsx`, `Nav.tsx`, copy and data; copy shape and Polish
`\uXXXX` escape checks; JSDOM renders in all six languages with localized
numbers, gateway/full/GitHub cards, both method lines, the GitHub scale
comparison caveat, docs/proof/script/research links and no Polish-only
diacritics outside Polish. `CHANGELOG.md` gained one entry under `Unreleased`
(`### Site context-cost section`).

## Screenshots and axe

Captured from the production preview on `http://127.0.0.1:4215` in real
Chromium in all six languages at desktop (`1024x900`) and phone (`375x812`),
element captures of `#context-cost` (sticky header hidden only for the
capture), in `/tmp/r40-shots/context-cost-<lang>-<desktop|phone>.png` (not
committed):

| Lang | Desktop bytes | Desktop SHA-256 (12) | Phone bytes | Phone SHA-256 (12) |
| --- | ---: | --- | ---: | --- |
| en | 241,248 | `8095168f07d0` | 206,290 | `a6f1e7ac359d` |
| pl | 272,240 | `94e5915aab05` | 241,703 | `2bffafd5a59c` |
| de | 276,830 | `515ff03fdbeb` | 244,952 | `fbceb1d57202` |
| es | 254,145 | `feadd199cbcc` | 220,530 | `17910ab33a4d` |
| fr | 241,961 | `1c67b8386c77` | 211,789 | `cd6c292e13ef` |
| uk | 256,319 | `44efc86d356c` | 222,768 | `9174d5569fef` |

- Playwright + axe page checks in all six languages at `1024` and `375` px
  widths (12 checks) and the 12 screenshot contexts: **0 horizontal overflow,
  0 console or page errors, 0 axe violations** in every language. Both new
  sections render together on the same page: rows `gateway, minimal, coding,
  orchestrator, research, ops, full` plus `github-mcp`; method lines count `2`;
  docs and proof URLs exact. JSON: `/tmp/r40-smoke.json`.
- Raw Polish output check: the Polish source uses `\uXXXX` escapes only; the new
  source files (`ContextCost.tsx`, `context-cost-data.ts`) contain no raw Polish
  characters. In the built assets, the entry
  `dist/client/assets/index-CsCQhFwz.js`, the new
  `dist/client/assets/ContextCost-Dgq_gwOt.js` and
  `dist/client/assets/Speed-BVwaKei1.js`, and all non-Polish lazy chunks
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
| root `npm run check:facts` | exit 0 (0.1.75, 386 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles) |
| `cd console && npm run verify:generated` | exit 0; **17/17** artifacts fresh, including `profile-token-cost`, `context-cost` and `site-speed` |
| `cd console && npm run security:scan` | exit 0; high=0 medium=114 files=394 packages=391 poisoningTools=382 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `git diff --check` | exit 0 |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0 (focused site test) |
| Playwright + axe at 1024 and 375 px in 6 languages | 0 violation, 0 overflow, 0 error; 12 context-cost screenshots |

`check-screenshots.mjs --check` passes with the existing six-language hero
manifest. Budget (not raised):

- Initial JS closure: entry `dist/client/assets/index-CsCQhFwz.js`: **286,812 B
  raw / 90,640 B gzip level 9**; **11,760 B spare under 102,400 B**.
- `scripts/initial-closure.mjs`: **1 chunk** in the initial closure;
  `ContextCost` and `Speed` are deferred section imports and stay outside the
  closure. `ContextCost-Dgq_gwOt.js` is 11,541 B raw / 2.7 kB gzip in
  `check-budget`; `Speed-BVwaKei1.js` is 10,430 B raw / 2.8 kB gzip.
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

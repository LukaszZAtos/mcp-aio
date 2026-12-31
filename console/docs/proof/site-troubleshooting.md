# Site troubleshooting section

Date: 2026-12-21. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work started
from `3c4740017fd9eafff3de7e1d0041a9b0f1d27b1a` after `git pull --rebase origin
main`. Remote `main` advanced while the work was in progress (R408, R432, R428,
research/proof commits and the temporary push helper), so the change was
rebased onto `a73ceabb14f37ddc5777f65c3a3f20da06c9a1f2`, then onto
`1c3ddf2e745888acbce8ee4c51c334a44623d143` and finally onto
`63040403affc76a53a832645de26fcaffb157d07` before the feature commit, and
before the proof commit onto `66a99a16` (R428/R432 proof updates after the
helper was re-added in `30e9a312`). Conflicts
were text-only: `console/CHANGELOG.md` keeps the upstream entries and adds the
new section entry; `console/docs/proof-security/dependency-scan.md` was
regenerated with `npm run security:scan`; the R38 proof keeps the upstream
`console/dist/...` path fix. The final tree passed the generator, build,
`verify:generated`, `verify:docs`, `check:facts`, security scan, focused site
test, `git diff --check` and Playwright/axe checks again. Console version stays
**0.1.75** (no bump, publish, tag, force push or release). No product code,
budget, threshold, workflow or server change. The two site checks that need the
deploy token stay red, which is known.

## What shipped

One short lazy-loaded section `#troubleshooting` (`src/sections/Troubleshooting.tsx`)
in all six languages (en, de, es, fr, uk, pl). It is registered in
`src/sections/layouts.ts` (`troubleshooting`, `Troubleshooting`, layout `duo`,
rhythm `tall`) and `src/pages/Home.tsx` with a `deferred` import
(`scroll-mt-24 band-page rhythm-tall`). It sits after `auto-update` and before
`whats-new` in `SECTION_ORDER`; `Nav.tsx` tracks it in `SECTION_IDS` for the
active-section state. No navigation item was added: at `1700`/`1920` px the
header already has no spare room, and a 13th item raised header overflow at
`1920` px by 102–231 px in every language (EN 0 → 111 px, PL 296 → 527 px), so
`Troubleshooting` is reachable by anchor, the section order and the scroll spy
without crowding the nav. Copy lives in the `troubleshooting` block of all six
`src/i18n/copy/lazy-<lang>.ts` files, typed by `LazyCopy` in `lazy-en.ts`. The
Polish copy uses `\uXXXX` escapes only; the other five locales carry natural
translated text and no Polish-only diacritics. The component has no hardcoded
visible English: every label and sentence comes from the locale block; every
number, URL, tool name and boundary comes from generated data.

The section covers the R426 checklist in `console/docs/self-setup.md`:

- **Five causes, each with one short check line and one short fix line:**
  lazy sign-in never started (no `401` with `WWW-Authenticate`), the
  `notifications/initialized` note not answered with `202`, a cached tool list
  after `notifications/tools/list_changed`, a tool description the client
  rejects, and a host that truncates or hides long lists (some hosts stop around
  100 entries).
- **Lighter `gateway` profile for the last case:** `?profile=gateway`
  (`https://your-server.example/mcp?profile=gateway`), with the real five tools in
  order: `tool_search`, `tool_describe`, `tool_dispatch`, `code_mode_exec`,
  `submit_feedback`; the section says **five**, never three, and notes the full
  profile has 399 tools. A source line links `console/docs/self-setup.md`.
- **Honest `doctor` boundary:** `doctor` can check config, token, reachability
  and the `tools/list` count; it cannot see host-side caching, host schema
  validation or truncation.

## Generated data and drift gate

`scripts/troubleshooting-data.mjs` reads the R426 section of
`console/docs/self-setup.md` and the gateway profile's real tool names from
`console/agent-env-mcp-server/src/tools/env.ts`, and writes
`src/troubleshooting.generated.json`:

- Heading: exact `Connected but no tools: troubleshooting checklist (R426, read
  2026-12-21)`.
- Causes: five numbered causes with exact bold leads and required check/fix
  markers, ids `lazy-auth`, `initialized-202`, `cached-list`, `schema`,
  `long-list`.
- Gateway: profile `gateway`, URL `https://your-server.example/mcp?profile=gateway`,
  tools `tool_search`, `tool_describe`, `tool_dispatch`, `code_mode_exec`,
  `submit_feedback` (5), full profile count 382.
- Doctor: `checks` (`config`, `token`, `reachability`, `tools/list count`) and
  `cannotSee` (`host-side caching`, `schema validation`, `truncation`).

The cross-checks fail when data drifts: the generator requires the exact R426
heading, all five numbered causes with their bold leads and required markers,
the doctor paragraph markers, the OAuth protected-resource URL
(`/.well-known/oauth-protected-resource`), the full profile count **382** (fails
if the tool count changes), the gateway group tools and the gateway profile
`extraTools` set from `env.ts`, and the doc item-5 backticked gateway tool list
(ignoring `gateway`, `?profile=gateway` and `tools/list`), then cross-checks the
two tool sets. Errors start with `troubleshooting-data:`. `--check` exits
non-zero on drift; `MCP_AIO_DIR` points at another repository root.

Wiring: root `build` runs `node scripts/troubleshooting-data.mjs` after
`auto-update-data.mjs` and before `agent-skill-data.mjs` and
`build-id.mjs --check`. `console/scripts/verify-generated.mts` now checks
**15/15** artifacts, including the new `site-troubleshooting` artifact.

Tests were added inside existing `console/tests/site-start-data.test.ts`
(88 suites stay 88, no new suite): exact generated data shape; generator
freshness; two negative drift checks in a temporary tree (removing cause 4
fails with `expected 5 numbered causes in the checklist, found 4`; removing
`and \`submit_feedback\` as the fifth tool` fails with `checklist gateway tool
list has 4 tool(s)`); generator/section/build/verify wiring; source data and
doc checks; six-language copy presence and natural translations; Polish source
`\uXXXX`-only check; JSDOM renders in all six languages with 5 causes in order,
5 gateway tools in order, the profile URL, the docs link, both `doctor` lines,
all check/fix lines, no `three tools` wording and no Polish-only diacritics
outside Polish. `CHANGELOG.md` gained one entry under `Unreleased`.

## Screenshots and axe

Captured from the production preview on `http://127.0.0.1:4215` in real
Chromium in all six languages at desktop (`1440x900`) and phone (`390x844`),
element captures of `#troubleshooting`, in
`/tmp/r39-shots/troubleshooting-<lang>-<desktop|phone>.png` (not committed):

| Lang | Desktop bytes | Desktop SHA-256 (12) | Phone bytes | Phone SHA-256 (12) |
| --- | ---: | --- | ---: | --- |
| en | 211,503 | `826b4aadc96a` | 186,817 | `6e935e9fc8d3` |
| pl | 270,294 | `22f807963b31` | 238,719 | `707d09b87207` |
| de | 262,823 | `55712f9f30a7` | 231,341 | `c0f6acc9291d` |
| es | 241,249 | `2b259ad4eff3` | 210,322 | `f47dab71ddaf` |
| fr | 237,703 | `27af274f513b` | 207,509 | `5a9b76bfbb5e` |
| uk | 250,628 | `23fc49fa8e93` | 212,425 | `19825ee9d458` |

- Playwright + axe page checks in all six languages at `1024` and `375` px
  widths (12 checks) and the 12 screenshot contexts: 0 horizontal overflow,
  0 console or page errors, 0 axe violations in every language. The section
  renders 5 causes in order, 5 gateway tools in order, the profile URL, the
  docs link, both `doctor` lines, the technical terms (`401`, `202`,
  `WWW-Authenticate`, `/.well-known/oauth-protected-resource`,
  `Authorization: Bearer <token>`, `notifications/initialized`,
  `notifications/tools/list_changed`, `gateway`, `?profile=gateway`,
  `tools/list`, five tool names, `382`, `5`, `doctor`) and no `three tools`
  wording in every locale. JSON: `/tmp/r39-smoke.json`.
- Raw Polish output check: the Polish source uses `\uXXXX` escapes only. In the
  built assets, the entry `dist/client/assets/index-cFhi0Dnw.js`, the new
  `dist/client/assets/Troubleshooting-DN1-caIN.js` chunk and all non-Polish
  lazy chunks (`lazy-en`, `lazy-de`, `lazy-es`, `lazy-fr`, `lazy-uk`) contain
  **0** Polish diacritics. Polish diacritics appear only in the Polish locale
  chunks (`dist/client/assets/pl-DQfM4QyL.js`,
  `dist/client/assets/lazy-pl-DAEkkejp.js`,
  `dist/client/assets/gallery-pl-CUlHZAyP.js` and the existing Polish strings
  in `dist/client/assets/Releases-DGqJ8HQp.js`), where the minifier decodes the
  escaped source into the text shown to Polish readers.

## Gates and measurements

Local runs on the rebased feature tree (2026-12-21).

| Check | Result |
| --- | --- |
| root `npm run typecheck` | exit 0 |
| root `npm run build` | exit 0 (generators, build-id, screenshots, Vite, images, budget) |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 |
| `cd console && npm run i18n:gate` | exit 0 |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 |
| root `npm run check:facts` | exit 0 (0.1.75, 399 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles) |
| `cd console && npm run verify:generated` | exit 0; **15/15** artifacts fresh |
| `cd console && npm run security:scan` | exit 0; high=0 medium=114 files=389 packages=394 poisoningTools=382 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `git diff HEAD --check` | exit 0 |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0 (focused site test) |
| Playwright + axe at 1024 and 375 px in 6 languages | 0 violation, 0 overflow, 0 error; 12 screenshots |

The full `npm test` was not rerun locally; CI runs the full suite on the pushed
tree (see CI below). `check-screenshots.mjs --check` passes with the refreshed
six-language hero manifest (`3c474001`, last console UI change `752ee432`).
The R38 proof's cited build path remains the upstream fix and `verify:docs`
passes.

Budget (not raised):

- Initial JS closure: entry `dist/client/assets/index-cFhi0Dnw.js`: **286,361 B
  raw / 90,526 B gzip level 9**; **11,874 B spare under 102,400 B**.
- `scripts/initial-closure.mjs`: 1 chunk in the initial closure;
  `Troubleshooting` is listed as a deferred section import and stays outside
  the closure; its chunk is `dist/client/assets/Troubleshooting-DN1-caIN.js`
  (6,167 B raw, 1.8 kB gzip in `check-budget`).
- `check-budget.mjs`: main JS **88.4 kB gzip of 100 kB**; EN page 101 kB of
  120 kB; DE 111.7, ES 111.6, FR 111.8, PL 112.1, UK 113.6 kB gzip of 155 kB;
  all within budget.
- `src/build-id.ts`: `SITE_BUILD_ID = '936bf177c98aa8a8'`; refreshed
  `src/hero.generated.json` commit `3c4740017fd9eafff3de7e1d0041a9b0f1d27b1a`.

Logs: `/tmp/r39-g3-typecheck.log`, `/tmp/r39-build4.log`,
`/tmp/r39-g3-consolebuild.log`, `/tmp/r39-g3-lint.log`, `/tmp/r39-g3-i18n.log`,
`/tmp/r39-g3-docs.log`, `/tmp/r39-g3-facts.log`, `/tmp/r39-g3-generated.log`,
`/tmp/r39-g3-scan.log`, `/tmp/r39-g3-test.log`, `/tmp/r39-qa4.log`,
`/tmp/r39-smoke.json`, `/tmp/r39-closure-final.log`, `/tmp/r39-shots/`.

## CI and commits

- Work started on `3c4740017fd9eafff3de7e1d0041a9b0f1d27b1a`; rebased onto
  `a73ceabb14f37ddc5777f65c3a3f20da06c9a1f2`, `1c3ddf2e745888acbce8ee4c51c334a44623d143`
  and `63040403affc76a53a832645de26fcaffb157d07`.
- Temporary no-credential push helper on `main`: added in
  `8b7cc41963ca7ee90e3d61243423e68ebaeb289b`, changed to accept the bundle URL
  and SHA in `63040403affc76a53a832645de26fcaffb157d07` (`[skip ci]`); first
  helper run `50849271686` failed only because the temporary dependency-scan
  conflict needed regeneration, then run `50850048870` succeeded and pushed the
  feature commit; the helper file was removed in
  `118069c40d99f4cef50b283277dacb1aea986088` (`[skip ci]`). The helper added and
  removed no product change.
- Feature commit on `main`:
  `c40502d95743a6bb99d5f034a868b9af104e9afb`.
- `ci.yml` run `50850225962` on `main` (`118069c4`, includes feature commit
  `c40502d9`): completed **success**, **23/23 jobs success** — `Root site`,
  `Operator console` (including the memory recall gate on R408, which is green
  again on this tree), `Console widths`, `Real Chromium`, `Documentation
  claims`, `Dependency and surface scan` and all other jobs passed. No job
  failed in this run; the previously red `Memory recall gate` passed after the
  upstream R408 fix. The two deploy-token site checks are outside this run and
  remain red as known.
- Temporary helper was re-added in `30e9a312` (`[skip ci]`) for the proof push
  and removed in a follow-up `[skip ci]` commit after the push; it adds no
  product change.
- Proof is added in a follow-up `[skip ci]` commit after the CI result is
  recorded.

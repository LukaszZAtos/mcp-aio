# Site automatic updates section

Date: 2026-12-21. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work started
from `496a0a27f15e217113f8128e63de2c40eda2da0a` after `git pull --rebase origin
main`. Remote `main` advanced to `f8da0fa0a6936af2e4973ec362afef4a16e93f94`
(R417b and R426) during the round, so the commit was rebased onto it before the
commit and push; the only conflict was the generated
`console/docs/proof-security/dependency-scan.md`, resolved by rerunning
`npm run security:scan`, and the rebased tree passed the generator, build,
`verify:generated`, `verify:docs`, `check:facts`, security scan,
`check-screenshots` and focused site tests again. Console version stays
**0.1.75** (no bump, publish, tag, force push or release). No product code,
budget, threshold or workflow changed.
`.github/workflows/site-version.yml` is untouched; the two site checks that need
the deploy token stay red, which is known.

## What shipped

One short lazy-loaded section `#auto-update` (`src/sections/AutoUpdate.tsx`) in
all six languages (en, de, es, fr, uk, pl). It is registered in
`src/sections/layouts.ts` (`auto-update`, `AutoUpdate`, layout `duo`, rhythm
`tall`) and `src/pages/Home.tsx` with a `deferred` import
(`scroll-mt-24 band-page rhythm-tall`). It sits after `agent-skill` and before
`whats-new` in `SECTION_ORDER`; `Nav.tsx` tracks it in `SECTION_IDS`, and the
nav item `{ id: 'auto-update', label }` is added to all six `src/i18n/<lang>.ts`
files before `whats-new`. Copy lives in the `autoUpdate` block of all six
`src/i18n/copy/lazy-<lang>.ts` files, typed by `LazyCopy` in `lazy-en.ts`. The
Polish copy uses `\uXXXX` escapes only; the other five locales carry real
translated text and no Polish-only diacritics. The component has no hardcoded
visible English: every label and sentence comes from the locale block; every
number, command, endpoint, path and limit comes from generated data.

The section says:

- **Auto-update is on by default**, with no variable to set: `AGENT_ENV_AUTO_UPDATE=1`,
  `AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS=12`, `AGENT_ENV_AUTO_UPDATE_DIR=$AGENT_ENV_HOME/auto-update`,
  `AGENT_ENV_AUTO_UPDATE_BRANCH=main`. It checks `LukaszZAtos/mcp-aio` `main`
  every 12 h; the first check runs 60 s after start; a failed version is tried
  at most 3 times for the same commit and a new commit resets the count.
- **One update cycle, five steps:** check the source; download the HTTPS tarball
  and build it in its own folder (`npm ci --include=dev --no-audit --no-fund`,
  `npm run build`); test on a temporary port with its own state folder
  (`/api/health` must return `{"ok": true}`); switch the `current` link
  atomically and watch (`/api/health` again plus one real `task_list` call
  through `/mcp?profile=full` in 10 s); restart with exit code 75 after in-flight
  requests finish.
- **If anything fails:** download, signature, build, health or post-switch
  failure keeps the old version or brings it back within seconds; state records
  one plain line: `<reason>; old version kept`.
- **Watchdog between cycles:** every 2 min it repeats the health check and one
  tool call in a 10 s window; a failed check restarts with a 15 s base backoff;
  after 2 failed restarts it rolls back to the previous good build.
- **Status and rollback:** `mcp-aio update --status`, `mcp-aio update --rollback`;
  the console shows the state under Settings, Automatic updates; the status
  endpoint `GET /api/system/auto-update` needs the `admin` scope.
- **Current limits, in plain sight (not a footnote):** the production signing
  key is not configured: `release-public-keys.json` has 0 trusted keys, so the
  signed-manifest path is not active in production and a manifest that exists
  without a trusted key is refused with `MANIFEST_KEY_UNKNOWN`; there is no npm
  release yet, so updates come from the GitHub repository; auto-update covers
  the Node/Docker process (the console and `/mcp`), not this marketing site or
  Cloudflare Pages and Workers.
- A source line links `console/docs/auto-update.md`.

## Generated data and drift gate

`scripts/auto-update-data.mjs` reads `console/docs/auto-update.md`,
`console/src/server/auto-update.ts`, `release-public-keys.json`,
`docs/distribution.md` and `console/src/lib/locales/en.ts`, and writes
`src/auto-update.generated.json`:

- Repo: owner `LukaszZAtos`, repo `mcp-aio`, full `LukaszZAtos/mcp-aio`, branch
  `main`.
- Defaults: enabled true, `AGENT_ENV_AUTO_UPDATE=1`, disabled values
  `0/false/off/no`, interval 12 h, maximum 720 h, first check 60 s, dir
  `$AGENT_ENV_HOME/auto-update`, branch env name.
- Cycle: max attempts 3; HTTPS tarball
  `https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/<sha>`; build commands
  above; health path `/api/health` and body `{"ok": true}`; `task_list`,
  profile `full`, post-switch window 10 s, restart exit code 75; refusal suffix
  `; old version kept`.
- Watchdog: interval 120000 ms (2 min), max restarts 2, backoff 15 s, probe
  timeout 10 s, constant names `AUTO_UPDATE_WATCHDOG_*`.
- Commands: status and rollback strings, status path `/api/system/auto-update`,
  scope `admin`; console labels `Settings` and `Automatic updates`.
- Security: `release-public-keys.json`, 0 trusted keys, signed-manifest path
  inactive, `MANIFEST_KEY_UNKNOWN`, no manifest on `main`.
- npm: not published, source `docs/distribution.md`. Scope: console and `/mcp`.

The cross-checks fail when data drifts: the generator compares the doc interval,
maximum, first-check delay, attempt limit and all four watchdog table rows and
constant names against `console/src/server/auto-update.ts`; checks the owner and
repo; checks the doc statements for defaults, settings path, endpoints, refusal
suffix and limits; requires `release-public-keys.json` to have **0** keys (fails
when a trusted key is added so the visible limitation cannot go stale); requires
`docs/distribution.md` to keep the `The npm release itself is not published.`
sentence; and extracts the two console labels from the English locale. `--check`
exits non-zero on drift; `MCP_AIO_DIR` points at another repository root.

Wiring: root `build` runs `node scripts/auto-update-data.mjs` before
`build-id.mjs --check` and `check-screenshots.mjs --check`.
`console/scripts/verify-generated.mts` now checks 14 artifacts, including the
new `site-auto-update` artifact.

Tests were added inside existing `console/tests/site-start-data.test.ts`
(88 suites stay 88, no new suite): exact generated data shape; generator
freshness; two negative drift checks in a temporary tree (changing
`AUTO_UPDATE_WATCHDOG_MAX_RESTARTS` from 2 to 3 in the copied code, and adding
one key to the copied `release-public-keys.json`); build and
`verify:generated` wiring; lazy home, layouts and Nav wiring; section source
checks; six-language copy shape, translated titles and technical terms; nav
labels in six locales; and a JSDOM render in six languages (5 steps, 4 default
env rows, refusal line, 2 commands, status endpoint, 3 limits, docs link,
localized titles and exit-code label).

## Screenshots and axe

- `node scripts/capture-hero.mjs` refreshed the screenshot manifest
  `src/hero.generated.json`: `capturedAt` `2026-12-21T15:30:06.867Z`, commit
  `496a0a27f15e217113f8128e63de2c40eda2da0a`, `consoleUiCommit`
  `752ee43272814cb3e3551838e86645a69652dc03`, version 0.1.75, 382 distinct
  tools in 52 groups. The six `public/images/hero/console-overview-<lang>.png`
  bytes are unchanged (same SHA-256 values as before), and
  `node scripts/check-screenshots.mjs --check` passes.
- Fresh section screenshots were taken from the production preview in real
  Chromium in all six languages at desktop (`1440x900`) and phone (`390x844`),
  element captures of `#auto-update`, in `/tmp/r38-shots/auto-update-<lang>-<desktop|phone>.png`
  (not committed):

| Lang | Desktop bytes | Desktop SHA-256 (12) | Phone bytes | Phone SHA-256 (12) |
| --- | ---: | --- | ---: | --- |
| en | 273,215 | `9756d473291f` | 227,834 | `452a2393a40a` |
| pl | 321,211 | `813239a3d08a` | 268,959 | `8302786d7685` |
| de | 336,172 | `4e0d5d098968` | 281,376 | `4da5ecce362d` |
| es | 307,136 | `fa3dbe5c5f3c` | 245,936 | `65ac8c80a786` |
| fr | 301,471 | `0dee81c7ffd9` | 247,318 | `e2fd0c0c3f16` |
| uk | 286,448 | `5f421448f3fe` | 234,092 | `e469d63a105f` |

- Playwright + axe page checks in all six languages at `1024` and `375` px
  widths (12 checks) and the 12 screenshot contexts: 0 horizontal overflow,
  0 console or page errors, 0 axe violations in every language. The section
  renders 5 steps, 4 default env rows, the exact refusal line, both commands,
  `GET /api/system/auto-update`, 3 limits (`signing`, `npm`, `scope`), the
  docs link and the technical terms in every locale. JSON: `/tmp/r38-smoke.json`.

## Gates and measurements

Local runs on the feature tree before the final rebase (2026-12-21). The
post-rebase reruns are listed after the table; CI ran the full suite on the
pushed tree.

| Check | Result |
| --- | --- |
| root `npm run typecheck` | exit 0 |
| root `npm run build` | exit 0 (generators, build-id, screenshots, Vite, images, budget) |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 |
| `cd console && npm run i18n:gate` | exit 0 (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths) |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 |
| root `npm run check:facts` | exit 0 (0.1.75, 382 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles) |
| `cd console && npm run verify:generated` | exit 0; 14/14 artifacts fresh |
| `cd console && npm run security:scan` | exit 0; high=0 medium=113 files=388 packages=391 poisoningTools=382 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `git diff --check` | exit 0 |
| `cd console && npm test` | exit 0; `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` |
| Playwright + axe at 1024 and 375 px in 6 languages | 0 violation, 0 overflow, 0 error; 12 screenshots |
| Lighthouse 13.9.1 desktop, 3 runs on the built preview | each 99 performance / 100 accessibility / 100 best-practices / 100 SEO; median 99 / 100 / 100 / 100 |

After the rebase onto `f8da0fa0` these checks were rerun and passed: root
`npm run build` exit 0; `verify:generated` 14/14; `verify:docs`; `check:facts`;
`security:scan` (numbers above); `node scripts/check-screenshots.mjs --check`;
focused `npx tsx tests/site-start-data.test.ts` exit 0; `git diff --check` exit 0.
The full `npm test` was not rerun locally after the rebase; CI ran the full suite
on the pushed tree (see CI below).

Budget (not raised):

- Initial JS closure: entry `console/dist/assets/index-NRKndiOQ.js`: **286,095 B raw /
  90,468 B gzip level 9**; **11,932 B spare under 102,400 B**.
- `scripts/initial-closure.mjs`: 1 chunk in the initial closure; `AutoUpdate` is
  listed as a deferred section import and stays outside the closure.
- `check-budget.mjs`: main JS 88.3 kB gzip of 100 kB; EN page 100.9 kB of 120 kB;
  DE 111.7, ES 111.6, FR 111.8, PL 112.1, UK 113.5 kB gzip of 155 kB; all within
  budget.

Logs: `/tmp/r38-typecheck.log`, `/tmp/r38-build2.log`, `/tmp/r38-lint.log`,
`/tmp/r38-i18n.log`, `/tmp/r38-verify-docs.log`, `/tmp/r38-facts.log`,
`/tmp/r38-scan.log`, `/tmp/r38-vg2.log`, `/tmp/r38-test.log`, `/tmp/r38-qa.log`,
`/tmp/r38-smoke.json`, `/tmp/r38-lh/run{1,2,3}.json`, `/tmp/r38-capture.log`,
`/tmp/r38-shots/`.

## CI and commits

- Work started on `496a0a27f15e217113f8128e63de2c40eda2da0a`; rebased onto
  `f8da0fa0a6936af2e4973ec362afef4a16e93f94` (two remote commits, R417b and
  R426) with only the generated dependency report regenerated.
- Temporary no-credential push helper on `main`:
  `99311067a76d22c5e73ef6c4b0d83daa8ad90d7e` (`.github/workflows/r38-helper.yml`,
  `[skip ci]`) was dispatched as run `50837255963` (success) to rebase the
  feature commit onto `main` and push it; the helper file was removed in
  `b27ed1d05fc5d8188853e6b69c5f36fc05e25cc4` (`[skip ci]`). The helper added
  and removed no product change.
- Rebased feature commit on `main`:
  `ddd1b52591e5b66e1bcd46163f53ed0aaa48b5ef`.
- `ci.yml` run `50837433276` on `main` (`b27ed1d0`, includes feature commit
  `ddd1b525`): completed **failure**, **22/23 jobs success**. The only failed
  job is `Operator console`, step `Memory recall gate`:
  `GATE rag recall@1: actual=0.525 limit>=0.65 FAIL`; recall@5 0.875 passed,
  median latency 28.286 ms and p95 33.848 ms passed, `corpus_files=506`. This
  failure is inherited from upstream `b2495f4a` (R408 vector memory), which
  already failed the same gate in runs `50829676133` and `50830772040` (see
  `console/docs/proof/r423-retry-safety.md`). R38 changes no RAG code, question
  set, threshold or corpus file (its `console/docs/proof-security/dependency-scan.md`
  and `console/CHANGELOG.md` are outside the memory-recall corpus). Local
  reproduction on the pushed tree produced the same 0.525 recall@1 result. All
  other CI jobs passed, including `Root site` (typecheck, build, served page),
  `Documentation claims`, `Real Chromium`, `Real Docker`, client interop, and
  the other `Operator console` steps (lint, hardcoded text gate, client build,
  end-to-end suite). This proof file is added under `console/docs/proof` later
  in a `[skip ci]` commit; it does not quote the frozen questions.

# R390 — Hosts section on the site from the installer and console host data

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work
started from `57a4cd0b` after `git pull --rebase origin main`; another
`git pull --rebase origin main` runs before commit. Version stays **0.1.73**
(no bump, publish, tag or force push). **20 hosts**, 6 languages, generated
count **20** in `src/hosts.generated.json`.

## What now feeds the site

### One generated data file

`src/hosts.generated.json` is generated from the repository host data, not a
hand-written list:

-   `scripts/lib/hosts-catalog.mjs` uses Node's built-in type stripping (with a
  TypeScript dependency fallback for older Node in the root build, so the
  no-install Site release sync job works) and reads `SETUP_HOSTS` in
  `console/agent-env-mcp-server/src/setup-installer.ts` (the installer host
  list and the same list `scripts/check-facts.mjs` counts), checks it against
  `CONFIG_HOSTS` in `console/agent-env-mcp-server/src/config-snippets.ts`, the
  legacy `HOSTS` table in `console/agent-env-mcp-server/src/hostconfig.ts`
  (minus the `json` alias), and the console's `HOST_CONFIGS` in
  `console/src/lib/agent-panel.ts`.
- The installer default URL and profile
  (`DEFAULT_SETUP_URL` / `DEFAULT_SETUP_PROFILE`) are checked against
  `DEFAULT_REMOTE_URL` and used with the console's own `buildMcpEndpoint` and
  `HOST_CONFIGS[].build`. Each generated config block is therefore the exact
  console block at `https://your-server.example/mcp?profile=gateway`, with OAuth as
  the default and no token or Authorization header.
- Generated content stores `id`, `name`, `configPath`, `docPath` and `config`
  for each host, plus `endpoint`, `sources` and `counts.hosts`. Missing names,
  paths, docs or build functions fail generation instead of shipping a blank
  card. A host list change in any of the checked sources changes the file or
  fails generation.
- `scripts/hosts-catalog.mjs` writes the file and `--check` fails when it is
  stale. The root `build` script runs it before `build-id --check`; the file is
  excluded from the site build id because the build rewrites it, the same rule
  as `src/release-history.generated.json`. It is a `verify:generated` artifact
  (`site-hosts-catalog`).

### `Hosts` section

`src/sections/Hosts.tsx` is a lazy section (`LazyHosts` in `src/pages/Home.tsx`,
id `hosts`, directly after `tool-catalog`, layout `list`). Its chunk,
`Hosts-*.js`, and the generated JSON are imported on demand and are not in the
initial JS closure.

- All 20 hosts render from the generated catalogue, each with its name, a
  localized one-line what-it-is, the config path, the exact config block and a
  native `<button type="button">` copy button. A copy uses
  `navigator.clipboard.writeText(host.config)` and changes the visible button
  text plus a polite status region to the localized copied or failed state.
  The list-empty branch renders a localized empty state when the generated
  host list is empty.
- Headings, count, config-path label, copy label, accessible copy label,
  copied/failed button text and status messages, empty state, fallback
  description, source label and all 20 host descriptions are real translations
  in all six lazy copy files
  (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`), used by the component with no
  English fallback. The generated host list drives the cards; descriptions are
  keyed by generated host id.
- Keyboard: every card follows the host heading and description with the
  button, then the config path and a focusable `<pre tabIndex={0}>`; the button
  has a visible focus ring and min 44 px height. `<pre>` wraps long config
  lines so no horizontal page overflow occurs at 375 px.

### Site release sync gate and facts

`src/facts.ts` adds `hosts: 20`; `scripts/check-facts.mjs` reads `SETUP_HOSTS`
from the installer, checks `hosts page=20 repo=20`, includes `20 hosts` in its
`facts match:` summary and prints the host line on drift.
`scripts/lib/release-history.mjs` (`parseCheckFactsCounts`,
`evaluateReleaseSync`) and `scripts/check-release-sync.mjs` now also check the
generated host catalogue. The gate fails when the file is missing, malformed,
stale against the installer/console host sources, its declared count differs
from the array, or its host count differs from the count `check:facts` prints.
Existing CHANGELOG/footer/history/context-cost and tools catalogue rules stay
unchanged.

`console/tests/site-context-optimizer-data.test.ts` checks the generated host
file against `SETUP_HOSTS` + `HOST_CONFIGS`, all host configs target the OAuth
endpoint with no Authorization header, the lazy import and absence of a
hand-kept host list, all six lazy copy shapes and translations, and the gate
red/green cases. One test adds `fake-r390-host` to the host tables and console
config specs: the generated file changes to 21 hosts with the fake config, and
the gate reports the count mismatch against `check:facts` (20 hosts). A stale
generated file is also rejected, and a host added only to `SETUP_HOSTS` makes
generation fail.

### Red fake-host output

Temporarily added `fake-r390-host` to `src/hosts.generated.json` (21 hosts in
the file and in its counts field) while `check:facts` still counted 20 hosts,
then ran `node scripts/check-release-sync.mjs` (never committed):

```text
FAIL Site release sync: 2 problem(s)
  - hosts catalogue has 21 hosts but check:facts counted 20 (host count differs from check:facts)
  - hosts catalogue file is stale against the host sources; run `node scripts/hosts-catalog.mjs`
  history contains last two CHANGELOG entries: 0.1.73, 0.1.72
  tools catalogue matches check:facts: 388 tools in 52 groups (385 group entries)
Site release sync: FAIL
```

Exit code 1. Restored the file with `node scripts/hosts-catalog.mjs`
(`cmp` against the saved copy was identical) and ran the gate again:

```text
ok   CHANGELOG.md latest 0.1.73 (2026-12-20) is not newer than the site footer 0.1.73 (product 0.1.73)
ok   history contains last two CHANGELOG entries: 0.1.73, 0.1.72
ok   tools catalogue matches check:facts: 388 tools in 52 groups (385 group entries)
ok   hosts catalogue matches check:facts: 20 hosts
ok   site tool count and context cost match check:facts (74 releases from CHANGELOG.md)
Site release sync: PASS
```

Exit code 0.

## Budget table

Initial JS closure from the built site, gzip level 9 (same static-import
closure as `scripts/check-budget.mjs`). Before is the clean current `main`
measured before the first edit; R385 reported **98,691 B** for the same
closure, and the only later root change before this work was the console
package/workflow line that changes the build id, not JS chunks.

| Chunk | Before (B gzip) | After (B gzip) |
| --- | ---: | ---: |
| `chart-data-*.js` | 419 | 419 |
| `cx-*.js` | 15,573 | 15,569 |
| `facts-*.js` | 1,873 | 1,878 |
| `index-*.js` | 80,826 | 80,887 |
| **Initial closure** | **98,691** | **98,753** |
| Limit | 102,400 | 102,400 |
| **Budget left** | **3,709** | **3,647** |

Growth is **+62 B** of the allowed 300 B; no second chunk split was needed.
`check-budget` prints `main JS 96.4 kB gzip of 100 kB`, `EN page 109 kB gzip of
120 kB` and `within budget`. The generated host data and UI live only in the
on-demand `Hosts-BxYX6Rrx.js` chunk (8,676 B raw, 2,470 B gzip level 9;
`check-budget` prints 2.4 kB gzip on-demand), and the new copy lives in the six
lazy language chunks. No route gained a new initial chunk.

## 375 px and 1024 px checks

Real Chromium (headless_shell 1194) against the built preview, 12 cases:
6 languages (EN, PL, DE, ES, FR, UK) × 2 widths (375 px and 1024 px). In every
case the section is inside the viewport, document `scrollWidth` equals the
viewport width, the section has no horizontal scroller, **0** elements sit
outside the viewport, all 20 host cards render with unique names, non-empty
localized descriptions and non-empty config blocks, the first config path and
copy button text are localized, and there are no browser errors or failed
requests. The EN 375 px and 1024 px screenshots were inspected
(`.shots/r390-hosts-en-375.png` and `.shots/r390-hosts-en-1024.png`).

- **Keyboard copy:** focus the first config `<pre>`, Shift+Tab lands on the
  first native copy button (`Claude Code`), Enter copies and the button text
  and status change to the localized copied state. Reading the clipboard
  returns the exact config block shown in the card. Failure is tested by
  replacing `navigator.clipboard.writeText` with a rejection: the button text
  and status change to the localized failed state for the second host. Both
  states are exercised in all six languages at both widths.
- **Descriptions:** the first host description matches the lazy copy in each
  language, and all 20 descriptions differ per language as translated copy.
- **Axe:** `axe-core` run directly on `#hosts` with no rules filtered, under
  both dark and light OS colour schemes after the copied and failed states:
  **0 violations across 24 section scans** (6 languages × 2 widths × 2 colour
  schemes). No new colour or theme was added.

| Width | Languages | Hosts each | Page overflow | Outside viewport | Axe scans | Violations |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 375 | 6 | 20 | 0 | 0 | 12 | 0 |
| 1024 | 6 | 20 | 0 | 0 | 12 | 0 |

## Local gate results

| Check | Result |
| --- | --- |
| Root `npm run build` | PASS — generated host catalogue, release history, build id, `check-budget: within budget`; initial JS 98,753 B gzip |
| Root `npm run typecheck` | PASS |
| Root `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS — 0.1.73, 388 tools / 52 groups / 20 hosts, 88 suites, 7 profiles; `hosts page=20 repo=20` |
| `node scripts/hosts-catalog.mjs --check` | PASS — `20 hosts, https://your-server.example/mcp?profile=gateway` |
| `node scripts/release-history.mjs --check` | PASS — 74 releases, latest 0.1.73 |
| `node scripts/check-release-sync.mjs` | PASS — green above; red fake mismatch shown above |
| `cd console && npm run lint` | PASS — `tsc --noEmit` |
| `cd console && npm run i18n:gate` | PASS — `115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths` |
| `cd console && npm run security:scan` | PASS — report refreshed for two added scanned lines (`188495`), no high findings (`high=0`), `security:scan --check` fresh |
| `cd console && npm run verify:generated` | PASS — 9/9 artifacts fresh (includes `site-hosts-catalog`) |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS — 29 files, 171 links, 27 numbers; console catalogue and meta 388 tools in 52 groups agree, proof numbers agree |
| `cd console && npm test` | PASS — exit 0, `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` (includes `site-context-optimizer-data.test.ts` with R390 checks). The first run on the old base hit the unused `konsensus` catalog key that `origin/main` `833843ab` removes; after rebasing onto `a13235fa`, the full suite passed. |
| Chromium 375/1024 six-language QA + axe | PASS — 12 cases, 24 axe scans, 0 violations |
| `git pull --rebase origin main` before commit | PASS — run before commit (rebased onto latest `main`; no other chat commits reverted) |

## CI

CI run URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50627619450

Dispatched manually on `main` for commit
`e54fbc121ffe0a0c7cfe1f2db57a292b2e712ca5` (the bot push starts no run).
Result: **success**. All 21 check-runs passed, including `Root site`,
`Site release sync`, `Operator console`, `Console widths` and
`Dependency and surface scan`.

## Files

Site/root: `scripts/lib/hosts-catalog.mjs`, `scripts/hosts-catalog.mjs`,
`src/hosts.generated.json`, `src/sections/Hosts.tsx`,
`src/sections/layouts.ts`, `src/pages/Home.tsx`,
`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`, `scripts/check-facts.mjs`,
`src/facts.ts`, `scripts/lib/release-history.mjs`,
`scripts/check-release-sync.mjs`, `scripts/lib/site-build-id.mjs`,
`package.json`, `src/build-id.ts`, `README.md`,
`console/scripts/verify-generated.mts`,
`console/docs/proof-security/dependency-scan.md`.

Tests/docs: `console/tests/site-context-optimizer-data.test.ts`, this proof
(`console/docs/proof/r390-site-hosts.md`, added with `git add -f` because
`console/docs/proof/` is ignored).

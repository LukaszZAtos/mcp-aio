# R385 — Whole tool catalogue on the site from the server registry

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work
started from `4f1e45b7` and was rebased onto the latest `main` before commit.
Version stays **0.1.73** (no bump, publish, tag or force push). **388 tools in
52 groups**, **88 suites**, 7 client profiles, thresholds and limits stay
unchanged.

## What now feeds the site

### One generated data file

`src/tools-catalog.generated.json` is generated from the server's own manifest.
It is the only catalogue file imported by the new section, and it is not kept
by hand:

- `scripts/lib/tools-catalog.mjs` parses `TOOL_GROUPS` in
  `console/agent-env-mcp-server/src/tools/env.ts` (the same source
  `scripts/check-facts.mjs` counts to 388 tools in 52 groups) for every group,
  its order and its tool names.
- The one-line summaries are the server's own tool titles from
  `console/docs/proof-agent-ux/tools-snapshot.json` (`profiles.full.tools`);
  the first sentence of the snapshot description is the fallback. A registry
  tool without a summary fails generation instead of shipping a blank line.
- `scripts/tools-catalog.mjs` writes the file
  (`388 tools in 52 groups, 385 group entries`) and `--check` fails when it is
  stale. The root `build` script runs it before `build-id --check`; the file is
  excluded from the site build id because the build rewrites it, the same rule
  as `src/release-history.generated.json`. It is also a `verify:generated`
  artifact (`site-tools-catalog`).
- Generated content stores group ids, tool names and one-line summaries only.
  Group labels come from the existing six-language catalogue
  (`t.catalogue.groups`), group descriptions from the existing translated
  `groupBodies`, and the tool names and summaries stay English as the server
  sends them.

### `Tools` section

`src/sections/Tools.tsx` is a lazy section (`LazyTools` in `src/pages/Home.tsx`,
id `tool-catalog`, between `Catalogue` and `CatalogSearch`, layout `list`).
Its chunk, `Tools-*.js`, is imported on demand and is not in the initial JS
closure.

- All 52 groups render as native `<details>` rows. Each summary has the group
  name on the left and a localized count beside it (the number of tool rows in
  that group), and opens to the group description plus its tools: mono
  `tool_name` and the generated one-line summary.
- The search field filters groups as the visitor types. It searches the group
  name and description in the **current page language** (diacritic- and
  case-insensitive, so `pamiec` also finds `Pamięć`) as well as the English
  tool name, summary and underscore-free name. Matching groups open while a
  query is present.
- The heading, eyebrow, subtitle, search label, placeholder, count labels and
  empty state are in all six lazy copy files
  (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`), with real translations and no
  English fallback. The empty state is a plain `role="status"` paragraph that
  names the query. The result counter is a polite live region and shows
  distinct tools (`52 groups · 388 tools`), matching the heading despite the
  385 group entries caused by a small number of tools that sit in more than one
  group.
- Keyboard: the search input has a visible focus ring and label, Tab reaches
  the native summary, Enter opens it. The section uses the site's existing
  palette and tokens with no new theme or colour.

### Site release sync gate

`scripts/lib/release-history.mjs` (`evaluateReleaseSync` and the new
`parseCheckFactsCounts`) and `scripts/check-release-sync.mjs` now also check
the generated tool catalogue. The gate fails when the file is missing,
malformed, stale against `env.ts` + `tools-snapshot.json`, or when its
tool/group counts differ from the counts `check:facts` prints. Existing
CHANGELOG/footer/history/context-cost rules stay unchanged.

`console/tests/site-context-optimizer-data.test.ts` checks the generated file
against `TOOL_GROUPS` and the snapshot titles, the 52 group labels in all six
catalogues, the lazy import and absence of hand-kept tool names, all six lazy
copy shapes and translations, and the gate red/green cases. One test adds
`fake_r385_tool` to a copy of the registry and snapshot: the generated file
changes to 383 tool entries / 52 groups / 386 group entries with the fake summary, and the
gate reports the count mismatch against `check:facts` (388 tools / 52 groups).
A stale generated file is also rejected.

### Red fake-mismatch output

Temporarily added `fake_r385_tool` to `src/tools-catalog.generated.json`
(383 tool entries, 386 group entries) while `check:facts` still counted 388 tools in 52
groups, then ran `node scripts/check-release-sync.mjs` (never committed):

```text
FAIL Site release sync: 2 problem(s)
  - tools catalogue has 383 tools but check:facts counted 382 (tool count differs from check:facts)
  - tools catalogue file is stale against the tool registry and tools snapshot; run `node scripts/tools-catalog.mjs`
  history contains last two CHANGELOG entries: 0.1.73, 0.1.72
Site release sync: FAIL
```

Exit code 1. Restored the file with `node scripts/tools-catalog.mjs`
(`cmp` against the saved copy was identical) and ran the gate again:

```text
ok   CHANGELOG.md latest 0.1.73 (2026-12-20) is not newer than the site footer 0.1.73 (product 0.1.73)
ok   history contains last two CHANGELOG entries: 0.1.73, 0.1.72
ok   tools catalogue matches check:facts: 388 tools in 52 groups (385 group entries)
ok   site tool count and context cost match check:facts (74 releases from CHANGELOG.md)
Site release sync: PASS
```

Exit code 0.

## Budget table

Initial JS closure from the built site, gzip level 9 (same static-import
closure as `scripts/check-budget.mjs`). Before is the clean current `main`
measured before the first edit; R377 reported **98,622 B** for the same closure
(5 B larger than current `main`).

| Chunk | Before (B gzip) | After (B gzip) |
| --- | ---: | ---: |
| `chart-data-*.js` | 419 | 419 |
| `cx-*.js` | 15,573 | 15,573 |
| `facts-*.js` | 1,873 | 1,873 |
| `index-*.js` | 80,752 | 80,826 |
| **Initial closure** | **98,617** | **98,691** |
| Limit | 102,400 | 102,400 |
| **Budget left** | **3,783** | **3,709** |

`check-budget` prints `main JS 96.4 kB gzip of 100 kB`, `EN page 108.9 kB gzip
of 120 kB` and `within budget`. The generated catalogue and the Tools UI live
only in the on-demand `Tools-Bjk50w5t.js` chunk (43,759 B raw, 13,041 B gzip
level 9; `check-budget` prints 12.7 kB gzip on-demand), and the new copy lives
in the six lazy language chunks. No route gained a new initial chunk.

## 375 px and 1024 px checks

Real Chromium (headless_shell 1194) against the built preview, 12 cases:
6 languages (EN, PL, DE, ES, FR, UK) × 2 widths (375 px and 1024 px). In every
case the section is inside the viewport, document `scrollWidth` equals the
viewport width, the section has no horizontal scroller, **0** elements sit
outside the viewport, all 52 groups start closed, summary height and search
input height are at least 44 px, and there are no browser errors or failed
requests. The EN 375 px and 1024 px screenshots were inspected
(`.shots/r387-tools-en-375.png` and `.shots/r387-tools-en-1024.png`).

- **Search in the page language:** typing the translated group label
  (`Memory`, `Pamięć`, `Gedächtnis`, `Memoria`, `Mémoire`, `Пам’ять`) opens the
  `memory` group with its five tool rows and filters the other groups; the matching
  result count is 5 / 3 / 2 / 3 / 3 / 1 groups for EN / PL / DE / ES / FR / UK.
  Typing `fs_grep` opens `files` with the tool and its summary; the empty
  query `zzzz-no-such-tool` gives **0** groups, a visible plain empty state
  that names the query, and translated copy (not the English fallback) in
  every non-EN language. The heading and counter show 388 tools and 52 groups.
- **Keyboard:** focus the search input, Tab lands on the first native
  `<summary>`, Enter opens that group and shows its tool rows.
- **Axe:** `axe-core` run directly on `#tool-catalog` with no rules filtered,
  in the site's root palette (one dark palette with phosphor accent) under
  both dark and light OS colour schemes: **0 violations across 60 section
  scans** (open group, filtered results, empty state, and both colour schemes
  per language and width). No new colour or theme was added.

| Width | Languages | Groups | Page overflow | Outside viewport | Axe scans | Violations |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 375 | 6 | 52 each | 0 | 0 | 30 | 0 |
| 1024 | 6 | 52 each | 0 | 0 | 30 | 0 |

## Local gate results

| Check | Result |
| --- | --- |
| Root `bun run build` | PASS — generated catalogue, release history, build id, `check-budget: within budget`; initial JS 98,691 B gzip |
| Root `bun run typecheck` | PASS |
| Root `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS — 0.1.73, 388 tools / 52 groups, 88 suites, 7 profiles; `catalog 388 tools in 52 groups` |
| `node scripts/tools-catalog.mjs --check` | PASS — `388 tools in 52 groups, 385 entries` |
| `node scripts/release-history.mjs --check` | PASS — 74 releases, latest 0.1.73 |
| `node scripts/check-release-sync.mjs` | PASS — green above; red fake mismatch shown above |
| `cd console && npm run lint` | PASS — `tsc --noEmit` |
| `cd console && npm run i18n:gate` | PASS |
| `cd console && npm run security:scan` | PASS — report refreshed for the one added scanned line (`188015`), no high findings; `security:scan --check` fresh |
| `cd console && npm run verify:generated` | PASS — 8/8 artifacts fresh (includes `site-tools-catalog`) |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS — 29 files, 171 links, 27 numbers; console catalogue and meta 388 tools in 52 groups agree, proof numbers agree |
| `cd console && npm test` | PASS — exit 0, `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` (includes `site-context-optimizer-data.test.ts` with R385 checks) |
| Chromium 375/1024 six-language QA + axe | PASS — 12 cases, 60 axe scans, 0 violations |
| `git pull --rebase origin main` before commit | PASS — run before commit (rebased onto latest `main`; no other chat commits reverted) |

## Files

Site/root: `scripts/lib/tools-catalog.mjs`, `scripts/tools-catalog.mjs`,
`src/tools-catalog.generated.json`, `src/sections/Tools.tsx`,
`src/sections/layouts.ts`, `src/pages/Home.tsx`,
`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`, `scripts/lib/release-history.mjs`,
`scripts/check-release-sync.mjs`, `scripts/lib/site-build-id.mjs`,
`package.json`, `src/build-id.ts`, `README.md`,
`console/scripts/verify-generated.mts`,
`console/docs/proof-security/dependency-scan.md`.

Tests/docs: `console/tests/site-context-optimizer-data.test.ts`, this proof
(`console/docs/proof/r385-site-tools.md`, added with `git add -f` because
`console/docs/proof/` is ignored).

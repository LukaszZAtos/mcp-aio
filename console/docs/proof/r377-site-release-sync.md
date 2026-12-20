# R377 — Site release history from CHANGELOG and Site release sync gate

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work
started from `b41b83f0`; `git pull --rebase origin main` replayed it onto
`a09343cd` while keeping the incoming R374/R376/R378 commits. Version stays
**0.1.73** (no bump, publish, tag or force push). **382 tools in 52 groups**,
**88 suites**, 7 client profiles, thresholds, context-cost prefix hashes and
federation limits stay unchanged.

## What now feeds the site

### Release history

The root site release history has one source: `console/CHANGELOG.md`.

- `scripts/lib/release-history.mjs` parses only released
  `## x.y.z - YYYY-MM-DD` entries (`## Unreleased` is ignored), keeps the
  version and ISO date, and parses each `###` heading and its paragraphs, lists
  and code fences.
- `scripts/release-history.mjs` writes `src/release-history.generated.json`
  (74 releases, latest `0.1.73` 2026-12-20, second `0.1.72` 2026-12-16). The
  root `build` script runs it before `build-id --check`; `--check` fails when
  the generated file is stale. The generated file is excluded from the site
  build id because `bun run build` rewrites it (same rule as `src/product.ts`).
- `src/sections/Releases.tsx` is the only importer. It stays in the lazy
  `Releases-*.js` chunk: it shows the newest two entries in full (version,
  date, every change heading and block) and folds the other 72 behind one
  summary. Entry text stays English, exactly as in the CHANGELOG.
- The section eyebrow, title, subtitle, fold labels, current label, guarantee
  text and older summary come from the six lazy copy catalogs
  (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`). The hand-kept `releases.items`
  arrays were removed from all six; no version string is kept in release copy.

### Feature list numbers

- Tool count, group count, suite count, profile count, version and measured
  context costs come from `src/facts.ts` (`FACTS`, `MEASURED`), the generated
  `src/cost-data.ts` snapshot and `src/product.ts`.
- The hand-written coding-profile `40 tools` in all six top-level catalogs
  (`src/i18n/{en,pl,de,es,fr,uk}.ts`, shot caption and coding blurb) now
  interpolates `MEASURED.manifest.coding.tools`.
- Federation prose numbers stay as lazy-copy literals, and
  `console/tests/site-context-optimizer-data.test.ts` checks every digit
  against `FEDERATION_*`. It also checks `FACTS` against `MEASURED`, the
  context-cost snapshot and `COST_PROFILES`, and checks
  `FEDERATION_PROBE.maxDescriptionChars` (350) against the server
  `MAX_DESCRIPTION_CHARS` source. Adding that probe field records the existing
  350-character limit; no federation limit value changed.

## Site release sync gate

Local command: `node scripts/check-release-sync.mjs` (`npm run
check:release-sync`). CI job **Site release sync** was added to
`.github/workflows/ci.yml` without changing existing jobs. It needs no
install, network or browser: checkout, gate-integrity, Node 22, then the gate.

The gate fails when:

1. `console/CHANGELOG.md` has a released version newer than the site footer:
   `FACTS.version` (`src/facts.ts`) or `PRODUCT.version` (`src/product.ts`).
2. `src/release-history.generated.json` is missing either of the last two
   CHANGELOG entries, has a different date/change list, has a different release
   count, or otherwise differs from the CHANGELOG.
3. `MCP_AIO_DIR=<repo> node scripts/check-facts.mjs` fails — that is the site
   tool count or measured context cost disagreeing with the product snapshot
   and `check:facts`.

`console/tests/site-context-optimizer-data.test.ts` covers generated history
against the CHANGELOG, the last two entries in all six languages, absence of
hand-kept release versions, feature-number source comparisons, and gate
red/green cases (newer version, missing last two entries, failed check:facts)
plus a real CLI spawn.

### Red gate on a fake version bump

Temporarily inserted `## 0.1.74 - 2026-12-21` before `## Unreleased` in
`console/CHANGELOG.md` (never committed) and ran the gate:

```text
FAIL Site release sync: 4 problem(s)
  - CHANGELOG.md has version 0.1.74 (2026-12-21), newer than the site footer version 0.1.73 (src/facts.ts FACTS.version)
  - CHANGELOG.md has version 0.1.74 (2026-12-21), newer than the site footer product 0.1.73 (src/product.ts PRODUCT.version)
  - site release history is missing CHANGELOG entry 0.1.74 (2026-12-21)
  - site release history has 74 releases, CHANGELOG.md has 75
Site release sync: FAIL
```

Exit code 1. Reverted the file and ran the gate again:

```text
ok   CHANGELOG.md latest 0.1.73 (2026-12-20) is not newer than the site footer 0.1.73 (product 0.1.73)
ok   history contains last two CHANGELOG entries: 0.1.73, 0.1.72
ok   site tool count and context cost match check:facts (74 releases from CHANGELOG.md)
Site release sync: PASS
```

Exit code 0; `git diff -- console/CHANGELOG.md` is empty.

## Budget and 375 px

Initial JS closure after the build (gzip level 9, same method as
`scripts/check-budget.mjs`):

| Chunk | Bytes gzip |
| --- | ---: |
| `index-*.js` | 80,757 |
| `cx-*.js` | 15,573 |
| `facts-*.js` | 1,873 |
| `chart-data-*.js` | 419 |
| **Initial closure** | **98,622** |
| Limit | 102,400 |
| **Budget left** | **3,778** |

`check-budget` reports `main JS 96.3 kB gzip of 100 kB` and `within budget`.
The generated history and the release copy are in the lazy
`Releases-*.js` chunk (232,963 B gzip, 693.66 kB raw) and six lazy-language
chunks; none is in the initial closure.

`check-images` now ignores a relative prose path such as
`public/images/console-overview.png` quoted in release history text, while
still checking root-relative `/images/...` references; the build and image
check pass with the old CHANGELOG prose kept verbatim.

Real Chromium run on the built preview at 375 px and 1440 px in all six
languages (12 cases): document scroll width equals the viewport, the
`#whats-new` section stays inside the viewport, 2 recent entries
(`0.1.73`, `0.1.72`) and 72 older entries render, footer reads `0.1.73`,
0 clipped text nodes and 0 elements outside the viewport.

## Local gate results

| Check | Result |
| --- | --- |
| `bun run build` (includes release history, check-images, check-budget) | PASS |
| `bun run typecheck` (root) | PASS |
| `cd console && npm run lint` | PASS |
| `cd console && npm run i18n:gate` | PASS (113 UI files, 101 allowlisted texts) |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS (0.1.73, 382 tools / 52 groups, 88 suites, 7 profiles) |
| `node scripts/release-history.mjs --check` | PASS (74 releases, latest 0.1.73) |
| `node scripts/check-release-sync.mjs` | PASS (green above; red shown above) |
| `cd console && npm run verify:generated` | PASS (7/7 artifacts fresh) |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS (29 files, links and claims match) |
| `cd console && npm run security:scan` | PASS (high=0; matched report unchanged because the verify-generated edit keeps the scanned line count and spawn line 20) |
| `cd console && npx tsx tests/site-context-optimizer-data.test.ts` | PASS |
| `cd console && npx tsx scripts/i18n-widths.mts` | PASS — 1200 measurements, no overflow, no new Polish in English, no layout QA findings |
| `cd console && npm test` | PASS — exit 0, full suite chain (focused site test, lint and verify:generated rerun after rebase) |
| post-rebase checks | PASS — release history fresh, build id matches, gate PASS, local check:facts PASS, security:scan PASS, verify:generated 7/7 fresh, focused site test PASS, lint PASS |

The widths run rewrote tracked screenshots under `console/docs/proof-i18n/`;
they were reverted and are not part of this change.

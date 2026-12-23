# R461 console health and cost view

Route: `?view=health-cost` (navigation id `health-cost`, placed after `costs`).
View: `console/src/views/RepoHealthCostView.tsx`.

The screen answers one question: is this repository healthy, and what does the tool surface cost.

## What the view shows

- Top summary line (`[data-testid="health-cost-summary"]`): commit short SHA, the four `code_health` counts, the current profile with its tool count and token cost, and either the scanned files or the changed-since narrowing. A screenshot of this line is enough to read the state.
- Left half: the seven real profiles from `src/profile-token-cost.generated.json` (measured `tools/list` per profile, tokens = `ceil(jsonChars / 4)`), sorted by token cost. The row for the current profile carries the `Current` badge. The current profile is the MCP profile bound to the caller token or agent (`caller.mcpProfile`, resolved through the token record for a console login). An unbound operator session shows "No MCP profile is bound to this session" instead of a false mark.
- Right half: the latest `code_health` result for the workspace (`analyzeCodeHealth`, the same analyzer behind the existing `code_health` tool, called directly in the server glue so opening the view does not write trace or artifact rows and no new MCP tool is added). Counts are shown for dead code, duplication, import cycles and complexity; the complexity threshold, truncation note, warnings, scan timestamp and commit come from the real result. The "Changed only" toggle passes `changedSince` (default `HEAD~1`, editable) and shows the changed file count next to the scanned file count. `changedSince` uses the same simple-ref validation and `GitService.rangeDiff` resolution as the tool handler.
- States: loading, empty and error for both halves. Missing data (report absent or malformed, workspace not a Git repository, invalid ref, changed-files failure, failed scan, unavailable action field) renders "unavailable" with a short localized reason. Retry actions are on every empty/error panel.
- Languages: all six catalogs (`pl`, `en`, `de`, `es`, `fr`, `uk`) carry the 62 new keys (`nav.health-cost`, `navShort.health-cost`, 60 `healthCost.*` keys). The new view source has 0 Polish letters; all copy goes through the catalog.
- Theme compatibility: only existing semantic tokens (`bg-surface`, `border-line`, `text-ink`, `text-muted-ink`, `border-accent`, `bg-accent-soft`, `text-accent`, `border-danger`, `bg-danger-soft`, `text-danger`); no `dark:` variants, palette shades or literal colours.

## Data glue (server)

- `GET /api/health-cost/profiles` (`traces:read`): reads the generated report (bundled copy `dist-server/docs/profile-token-cost.generated.json` as well as the repo path), validates rows, sorts ascending by `estimatedTokens`, and reports `currentProfile`. Missing report → `available: false, reason: "report-missing"`; malformed report → `reason: "report-invalid"`.
- `GET /api/health-cost/code?changedSince=HEAD~1` (`traces:read`): runs the four analyzer actions with `maxFindings: 200`, resolves the commit from `stores.git.log(1)`, validates and resolves `changedSince`, and returns per-action `{ count, truncated, available }`, `filesScanned`, `changedFilesCount`, `complexityThreshold`, `warnings`, `commit`/`commitReason`. Unavailable cases return HTTP 200 with `available: false` and a reason code; unexpected failures return 500 and surface in the error state.
- `scripts/build-server.mts` copies the generated report into `dist-server/docs/` so the bundled console can read it; `scripts/i18n-widths.mts` and `scripts/axe-scan.mts` include the new route. The existing view-inventory test now expects 52 views.

## Real data captured (production bundle, temporary home, workspace = repo root)

`dist-server/server.mjs`, `AGENT_ENV_WORKSPACE_DIR` = repository root, temporary home, admin token minted with `mcpProfile: "coding"`:

- Profiles: `available: true`, 7 rows, `currentProfile: "coding"`, report generated `2026-12-22T19:19:54.991Z`, token estimate `ceil(jsonChars / 4)`.

  | Profile | Tools | Est. tokens | JSON chars | Current |
  | --- | ---: | ---: | ---: | --- |
  | gateway | 5 | 2,270 | 9,080 | |
  | minimal | 22 | 10,922 | 43,688 | |
  | coding | 40 | 18,436 | 73,743 | yes |
  | orchestrator | 62 | 34,127 | 136,506 | |
  | research | 181 | 78,131 | 312,521 | |
  | ops | 229 | 98,867 | 395,465 | |
  | full | 392 | 172,480 | 689,917 | |

- `code_health` (whole workspace): commit `8e8e24d7` (`8e8e24d7eaf17966a52a09f6c8b91b13e6f1bc41`, "ci: remove temporary R460 site push helper [skip ci]"), 271 files scanned, threshold 8, dead code 200+, duplication 200+, cycles 7+, complexity 200+. The `+` marks `truncated: true` from the analyzer's own limits; real warnings returned and shown: "Directory scan stopped at 2000 entries.", "Skipped 1 file(s) in unsupported languages: Shell (1). Supported languages: TypeScript, JavaScript, Python.", "Stopped at 4194304 total bytes; more files may exist.", "Finding list capped at 1000 during analysis." Request time ~2.7 s.
- Changed only (`changedSince=HEAD~1`): `available: true`, 17 changed files, 271 source files scanned; counts 0+ for all four actions (workspace dirty at capture time, so the change set is the 17 R461 files). Summary text: `commit 8e8e24d7 · dead code 200+ · duplication 200+ · cycles 7+ · complexity 200+ · profile coding: 40 listed tool entries, 18,436 tokens · 271 files scanned`; changed scope text: `Files changed since HEAD~1: 17 · 271 source files scanned`.
- Raw run evidence: `r461-health-cost-evidence.json`; raw axe: `r461-health-cost-axe.json`.

Note: screenshots were captured with the R461 changes in the working tree while `HEAD` was `8e8e24d7`; after this commit is pushed, a fresh load shows the new commit SHA in the same line.

## Screenshots

All captured from the production bundle through a real browser login with the profile-bound token, default theme (Phosphor / "Retro terminal"), default state (Changed only off), 1440x1000 and 390x844 full page.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `r461-health-cost-en-1440.png` | 221,957 | `1838529184f399156032d83ff1f9c92c22f5323f27ff0822b56d1a8481779592` |
| `r461-health-cost-en-390.png` | 162,693 | `9c139e27aef57e34230600f5401f195fbf5b3eeefa6f66a626acba91c47a3bdf` |
| `r461-health-cost-pl-1440.png` | 234,124 | `3e22c684505db3250aa1af18c5b6d9a5fe3855c2b2d2b514310c9e1c730b07c4` |
| `r461-health-cost-pl-390.png` | 170,817 | `f2779be9fc7f89a9acdde3a953ab2f2192a9cc8c32fec1aaccbc0d336b1f59f8` |
| `r461-health-cost-en-1440-changed.png` (Changed only on, `HEAD~1`, 17 files) | 224,001 | `d77ddfff99cdb2dbbf12f3f92ba7d1abf91cc33514137c802bb8b99dd5fdf97a` |

At 390 px the JSON chars column is hidden with `sm:table-cell` so the table fits without clipping; horizontal overflow measured 0 px at 390 and 375 (English) and 390 (Polish).

## Axe

`axe-core` run over the whole document (no rule filtering):

| View | Violations |
| --- | ---: |
| English, 1440x1000 | 0 |
| English, 390x844 | 0 |
| Polish, 1440x1000 | 0 |
| Polish, 390x844 | 0 |

## States, languages, themes

- Loading: both halves show the loading panel while the endpoints are pending (count 2).
- Error: both halves show `role="alert"` error panels with the server message and Retry when the endpoints return 500.
- Unavailable with reason: missing report → "Cost table unavailable: the generated profile-token-cost report was not found."; non-Git workspace → "code_health unavailable: the workspace is not a Git repository."
- Empty: available cost report with 0 rows → "The cost report has no profile rows."; available scan with 0 files → "No TypeScript, JavaScript or Python source files to scan."
- Partial unavailable field: one action `{ available: false, count: null }` renders "DUPLICATION / Unavailable / the scan did not complete." while the other three keep their counts.
- Languages: German, Spanish, French and Ukrainian headings and summary lines render with real data (`Repository-Zustand und Werkzeugkosten`, `Salud del repositorio y coste de herramientas`, `Santé du dépôt et coût des outils`, `Стан репозиторію та вартість інструментів`); no page errors in any language.
- Themes: all eight themes render the view and change the page surface — phosphor, paper, graphite, sand, nord, contrast, solarized, pastel (computed body background differs for each). "Retro terminal" (Phosphor) is the default in all screenshots and axe runs.

## Checks run

- `console: npm run lint` (`tsc --noEmit`) — pass.
- root `bun run typecheck` — pass.
- `console: npx tsx scripts/i18n-build.mts` (7950 keys, 0 gaps in all six catalogs, 51 view chunks) and `npm run i18n:gate` — pass.
- `console: npm run verify:generated` — pass, 19/19 artifacts fresh (the updated `docs/proof-security/dependency-scan.md` line count is included).
- `console: npm run security:scan` — pass, high=0, surface pin/manifest match (report refreshed).
- root `MCP_AIO_DIR=. node scripts/check-facts.mjs` — pass.
- `console: npx tsx tests/command-palette.test.ts` — pass.
- `console: npx tsx tests/console-views.test.ts` — pass after updating the view inventory from 51 to 52 files (new view uses `ListState`).
- `console: node tests/view-recovery-browser.mjs` (Chromium with the local libs/font config) — pass.
- `console: npm run build` (client + server bundle) — pass.
- Theme/Polish/dead-key spot check: new view has 0 Polish letters, 0 theme-guard violations, and all 60 `healthCost.*` keys are referenced.

# Tool-search quality route

The console route `?view=quality` (sidebar **Search quality**) shows how often
`tool_search` returns the right tool on the frozen control sets in the
repository. It reads only report data; it does not run a search or invent a
number.

## Data source

- `docs/proof-agent-ux/control.json` — current metrics, roles and query counts.
- `docs/agent-ux.md` — first-run metrics for each measurement set.
- `scripts/agent-ux-control*-queries.json` — frozen query files; the generator
  checks that each file has the same number of queries as the report.

The view imports one generated module, `src/lib/tool-search-quality.ts`. Run
`npx tsx scripts/generate-tool-search-quality.mts` from `console/` after the
reports change. `tests/tool-search-quality.test.ts` rebuilds the module from the
reports and fails when any number, role, query count or first-run value drifts.
The test is part of `npm test`.

## What the screen shows

- **Measurement sets** (`control4`–`control8`, plus control9, control10, control11,
  control12 and any newer measurement set in the reports; `control8` is the
  voice-dictation set, `control9` is the support-chat shorthand set, `control10`
  is the README and product-documentation paraphrase set, `control11` is the
  outcome-described everyday work and life set, each 70 queries with 18 typos, 6
  consumer no-tool requests and 4 out-of-catalog concept requests, and `control12`
  is the new-feature feedback/server-discovery/project-life set with 72 queries,
  27 typos, 6 consumer no-tool requests including 2 weather and 6 out-of-catalog
  concepts): query count, first-run
  top-1/top-3/MRR and no-tool, and the current after-fix score. The first run is
  the blind number because the set was frozen before its first run and never
  tuned on. An after-fix value is a regression measurement, not evidence for new
  users; a set without an after-fix rerun shows `—` in that column (`control9`
  has an R61 after-fix rerun of 1.000, 6/6 no-tool; `control10` has an R68
  after-fix rerun of 1.000, 10/10 no-tool, while its first run 0.571 / 0.729 /
  0.659 remains the blind value; `control11` has an R80 after-fix rerun of
  1.000 / 1.000 / 1.000, 10/10 no-tool, while its first run 0.743 / 0.814 /
  0.777, 9/10 no-tool remains the blind value; `control12` has an R84 after-fix
  rerun of 1.000 / 1.000 / 1.000, 12/12 no-tool, while its first run 0.583 /
  0.722 / 0.641, 12/12 no-tool remains the blind value).
- **First-run chart**: top-1 of each measurement set in order, on a 0–100% scale.
- **Tuning sets** (`control1`–`control3`): shown in a separate group with the
  note that they gate regressions and are not evidence for new users.
- **Why the first run counts**: a short explanation of frozen sets, after-fix
  regression values and tuning sets.

All visible text comes from the six-language catalog. The route is in the
sidebar, the Ctrl/Cmd+K palette and the width proof. It has no animation, so it
also respects `prefers-reduced-motion`.

## Proof

- `docs/proof/quality-pl-1440.png` — Polish screen.
- `docs/proof/quality-en-1440.png` — English screen.
- `docs/proof/quality-a11y.md` — axe and width results for all themes and
  languages.

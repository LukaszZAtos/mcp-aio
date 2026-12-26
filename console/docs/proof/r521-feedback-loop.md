# R521 proof — feedback loop read model, report list and feedback error patterns

Date: 2026-12-26
Base on `main`: `528f56d8f84ba96f3e5ad81115cbf14633257ef4`
Build id: `cf71b13a0f0459d0` (`node scripts/build-id.mjs --check` matches
`src/build-id.ts`)
Version unchanged: `0.1.75`; 397 tools in 53 groups, 88 suites, 20 hosts,
7 profiles. Existing thresholds, gates, budgets and suite count were not
changed.

## What was added

- `console/agent-env-mcp-server/src/lib/tool-learning.ts`:
  - `listFeedbackReports`: owner-scoped list of saved reports with filters
    `source`, `windowMinutes`, `result`, `tool`, `limit`, `offset`, paging and
    empty-list behaviour without data.
  - `buildFeedbackInsights` / `buildFeedbackReadModel`: feedback aggregates
    (top error tools, grouped redacted error messages, feedback-only error
    tools, window) merged with the R520 source quality summary.
  - `worstTools` on every feedback source.
  - New `feedback_error_pattern` recommendation kind (same validation error in
    one tool >= 3 times in feedback, new rule; existing rules untouched).
  - Optional CSV feedback sections (`buildToolObservabilityCsv` second argument).
- `console/server.ts`:
  - `GET /api/observability/feedback` returns `sources`, `totals`, insights,
    `filters`, `paging` and `reports`; invalid `result` returns 400
    `FEEDBACK_FILTER_INVALID`; same `traces:read` + `ownerAccessFor` as POST.
  - `feedback` block in `/api/observability/tools`, `/api/observability/recommendations`
    and POST `/api/observability/feedback` includes the R521 aggregates.
  - `/api/observability/recommendations` passes owner-scoped reports to
    `buildToolRecommendations`.
  - `/api/observability/export?feedback=1` adds aggregates to JSON and four
    CSV sections; without `feedback=1` the export stays as in R520.
- `console/src/views/CallHealthView.tsx`: feedback sources table adds the
  **Worst tools** column (top 3 error tools with counts); recommendation filter
  and labels include `feedback_error_pattern`.
- i18n: new `learn.kind/reason/action.feedback_error_pattern` and
  `learn.feedback.worst` in `i18n-base.json` (PL/EN) and all four language
  partials, 8195 keys with 0 gaps.
- Docs: `console/docs/tool-recommendations.md`, `console/docs/README.md`;
  CHANGELOG Unreleased.
- Site: R521 point in all six `src/i18n/copy/lazy-*.ts` (PL diacritics as
  `\uXXXX`, no raw Polish characters in the source line); build id regenerated.
- Tests, existing suites only:
  - `console/tests/trace-anomaly.test.ts`: empty/filtered/paged report list,
    feedback insights, redacted grouped messages, feedback-only error tools,
    `feedback_error_pattern`, CSV sections.
  - `console/tests/console-views.test.ts`: empty list, `/feedback` filters,
    owner isolation, invalid result, insights in `/tools`,
    `feedback_error_pattern` isolation, `feedback=1` JSON/CSV export.

## Gate results

| Gate | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | PASS (0 errors) |
| `cd console && npx tsx tests/trace-anomaly.test.ts` | PASS (R521 block included) |
| `cd console && npx tsx tests/console-views.test.ts` | PASS (`console views tests passed`) |
| `cd console && npx tsx scripts/i18n-build.mts` | PASS 8195 keys, de/es/uk/fr 8195/8195, 0 gaps |
| `cd console && npm run i18n:gate` | PASS (122 UI files + server files, 0 hardcoded) |
| `cd console && npm run security:scan` | PASS high=0 medium=123 files=482 packages=391; surfacePin=match; surfaceManifest=match |
| `npm run check:facts` | PASS 397 tools / 53 groups / 20 hosts / 88 suites / 7 profiles / 0.1.75 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS 29 files, 171 links, 27 claims |
| `node scripts/build-id.mjs --check` | PASS `cf71b13a0f0459d0` |
| `git diff --check` | PASS |
| `cd console && npm test` | Known environment failure at `tests/site-accuracy-data.test.ts`: missing root `react` in this VM (root `node_modules` not installed). All preceding suites, including `console-views.test.ts`, passed in the local chain; full CI runs the complete suite. |
| `node scripts/check-screenshots.mjs --check` | Hero captures refreshed after the `CallHealthView.tsx` change via the temporary capture workflow and committed separately. |
| GitHub Actions `ci.yml` | Dispatched on `main` after push; result reported in the final message. |

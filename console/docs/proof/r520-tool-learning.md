# R520 proof — data-driven tool recommendations, feedback and export

Date: 2026-12-26
Base on `main`: `fbda37506d956169a60257d6715dc8d8be44dc84`
Build id: `c32d90df5734807d` (`node scripts/build-id.mjs --check` matches
`src/build-id.ts`)
Version unchanged: `0.1.75`; 397 tools in 53 groups, 88 suites, 20 hosts,
7 profiles.

## What was added

- `console/agent-env-mcp-server/src/lib/tool-learning.ts`: pure R520 logic —
  `buildToolRecommendations` (5 rules), `validateFeedbackReport`,
  `buildFeedbackSummary` (source quality), `buildToolObservabilityCsv`,
  `isValidationFailure` and redaction.
- `console/agent-env-mcp-server/src/store/observability-feedback.ts`:
  owner-scoped feedback store (`observability-feedback.json` under
  `AGENT_ENV_HOME`, file lock, atomic mode 0600 write, max 500 reports).
- `console/agent-env-mcp-server/src/runtime.ts`: store wired into
  `UnifiedStores`.
- `console/server.ts`:
  - `GET /api/observability/recommendations`
  - `GET` and `POST /api/observability/feedback`
  - `GET /api/observability/export` (`format=json|csv`)
  - `feedback` block attached to `/api/observability/tools`
  - all use `requireScope('traces:read')` and `ownerAccessFor(req)`.
- `console/src/views/CallHealthView.tsx`: recommendations table (kind filter,
  summary, paging, severity/kind/subject/reason/action) and feedback sources
  table (source, quality, reports, calls, success, tools, last report).
- i18n: 42 `learn.*` keys in `i18n-base.json` (PL/EN) and
  `i18n-{de,es,fr,uk}/part-r520-tool-learning.json`; generated locales rebuilt.
- Docs: `console/docs/tool-recommendations.md`, link in `console/docs/README.md`
  and `console/docs/tool-observability.md`, CHANGELOG under Unreleased.
- Site: R520 point in all six `src/i18n/copy/lazy-*.ts`; PL diacritics as
  `\uXXXX`; build id regenerated.
- Tests (existing suites only):
  `console/tests/trace-anomaly.test.ts` (R520 recommendations, feedback
  validation/limits/redaction/quality, CSV) and
  `console/tests/console-views.test.ts` (live endpoints, scope, owner
  isolation, JSON/CSV export, feedback POST 401/403/400/413/201).

## Gate results

| Gate | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | PASS (0 errors) |
| `cd console && npx tsx tests/trace-anomaly.test.ts` | PASS (R520 block included) |
| `cd console && npx tsx tests/console-views.test.ts` | PASS (`console views tests passed`) |
| `cd console && npm run i18n:gate` | PASS (122 UI files + server files, 0 hardcoded) |
| `cd console && npm run security:scan` | PASS high=0 medium=123 files=482 packages=391; surfacePin=match; surfaceManifest=match |
| `cd console && npx tsx scripts/i18n-build.mts` | PASS 8191 keys, de/es/uk/fr 8191/8191, 0 gaps |
| `node scripts/build-id.mjs --check` | PASS `c32d90df5734807d` |
| `npm run check:facts` | PASS 397 tools / 53 groups / 20 hosts / 88 suites / 7 profiles / 0.1.75 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS 29 files, 171 links, 27 claims |
| `git diff --check` | PASS |
| `cd console && npm test` | Known environment failure at `tests/site-accuracy-data.test.ts`: `ERR_MODULE_NOT_FOUND: Cannot find package 'react' imported from .../mcp-aio/src/i18n/index.tsx` (root `node_modules` not installed in this VM). All preceding suites in the chain, including `console-views.test.ts` and the R520 `trace-anomaly` assertions, passed. |
| `node scripts/check-screenshots.mjs --check` | Requires fresh hero captures after the `CallHealthView.tsx` change; refreshed via the capture workflow and committed separately. |
| GitHub Actions `ci.yml` | Dispatched on `main` after push; result reported in the final message. |

Thresholds, budgets, tool surface, version and suite count were not changed.

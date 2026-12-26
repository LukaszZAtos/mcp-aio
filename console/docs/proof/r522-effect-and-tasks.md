# R522 proof — effect measurement, recommendation tasks and implementation evidence

Date: 2026-12-26
Base on `main`: `cd2df650da05552c790116a15382771ac8777a62`
Build id before hero refresh: `a559def4e74714cb` (`node scripts/build-id.mjs --check`
matches `src/build-id.ts`; final id is reported after the six hero captures).
Version unchanged: `0.1.75`; 397 tools in 53 groups, 88 suites, 20 hosts,
7 profiles. Existing thresholds, gates, budgets and suite count were not
changed.

## What was added

- `console/agent-env-mcp-server/src/lib/observability-effect.ts`:
  - `measureEffect`: before window `[baselineAt - windowMinutes, baselineAt]`,
    after window `(baselineAt, baselineAt + afterMinutes]`, calls/errors/
    errorRate/p95Ms/latencySamples on both sides, and status `IMPROVED`,
    `UNCHANGED`, `WORSE` or `INSUFFICIENT_DATA`. Missing before or after data is
    always `INSUFFICIENT_DATA`, never `IMPROVED`.
  - Trace and feedback sample helpers; trace samples use `status === 'error'`
    or `meta.failure === true`; feedback samples use `result === 'error'` with
    an optional message/pattern predicate.
- `console/agent-env-mcp-server/src/lib/tool-learning.ts`:
  - `buildToolRecommendations`: every recommendation gets `effect`,
    `afterMinutes` option, `effectWindow` and `summary.byEffect`; existing rules
    and thresholds are untouched.
  - Feedback insights: `effectWindow`, `effect` on `topErrorTools` and
    `topErrorMessages`, and new `errorPatterns` (one row per tool + redacted
    error message, with effect).
  - CSV builder: optional `[effects]`, `[task_summary]` and `[tasks]` sections;
    feedback sections stay unchanged when only effects/tasks are requested.
- `console/agent-env-mcp-server/src/lib/tool-observability.ts`: per-tool `effect`
  computed over all visible events with the same baseline/after rules;
  `afterMinutes` option and top-level `effectWindow`.
- `console/agent-env-mcp-server/src/store/observability-tasks.ts`:
  - Owner-scoped `ObservabilityTaskStore` (`observability-tasks.json`, file
    lock, atomic write, 500-task cap). Accept creates an `accepted` task with
    owner, reason, numbers and one step (idempotent for active tasks);
    `resolve` needs evidence and stores `commit`/`sha`/`description` after
    redaction; `dismiss` sets `dismissed`; `list` filters by `ownerAccessFor`
    (operator sees all, token sees only its own).
  - `validateTaskEvidence` accepts flat or nested `evidence`; at least one
    non-empty `commit`, `sha` or `description` is required.
- `console/agent-env-mcp-server/src/runtime.ts`: wires `ObservabilityTaskStore`
  into the runtime store set.
- `console/server.ts`:
  - `afterMinutes` forwarded on `/api/observability/tools`,
    `/api/observability/recommendations`, `/api/observability/feedback` and
    `/api/observability/export`.
  - `GET /api/observability/tasks` list with status filter, paging, summary
    counts, `ageMinutes` and evidence.
  - `POST /api/observability/recommendations/:id/accept`,
    `POST .../resolve` (400 `EVIDENCE_REQUIRED`/`EVIDENCE_INVALID`, 404
    `TASK_NOT_FOUND`, 409 `TASK_NOT_ACTIVE`) and `POST .../dismiss`; all use
    `traces:read` and `ownerAccessFor`.
  - `GET /api/observability/export?tasks=1` adds `tasks`, `taskSummary` and
    `effects` (`window`, `summary.byStatus`, `recommendations`, `patterns`,
    `tools`) to JSON and `[effects]`, `[task_summary]`, `[tasks]` to CSV;
    `feedback=1` also carries `effects`.
- `console/src/views/CallHealthView.tsx`: recommendation table adds the
  **Effect** column (status, errors/calls/P95 before → after, first detection);
  new **Recommendation tasks** table (status, recommendation and step, evidence,
  age) loaded from `/api/observability/tasks?limit=10` and refreshed on the
  existing timer.
- i18n: 22 new keys (`learn.col.effect`, `learn.effect.*`, `learn.tasks.*`) in
  `console/scripts/i18n-base.json` with PL values stored as `\uXXXX` escapes,
  plus DE/ES/FR/UK partials; build now 8217 keys, 0 gaps.
- Site: R522 point after R521 in all six `src/i18n/copy/lazy-*.ts`;
  `src/build-id.ts` regenerated.
- Docs: `console/docs/tool-recommendations.md`, `console/docs/tool-observability.md`,
  `console/docs/README.md`; CHANGELOG Unreleased.
- Tests, existing suites only:
  - `console/tests/trace-anomaly.test.ts`: `measureEffect` statuses including
    `INSUFFICIENT_DATA` without after data, `never_used` effect
    `INSUFFICIENT_DATA`, feedback pattern/tool/message effects, recommendation
    effects, read-model row effects, effects CSV section, evidence validation,
    task store ownership/accept/resolve/dismiss, tasks CSV sections.
  - `console/tests/console-views.test.ts`: real console server effect fields on
    recommendations/tools/feedback patterns, `never_used` after data empty,
    accept/resolve/dismiss/list endpoints, owner isolation for tokens A/B and
    operator, missing/blank evidence 400, other-owner resolve 404, idempotent
    accept, dismissed resolve 409, `tasks=1` JSON/CSV export and UI source
    checks.

## Gate results

| Gate | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | PASS (0 errors) |
| `cd console && npx tsx tests/trace-anomaly.test.ts` | PASS (R522 block included) |
| `cd console && npx tsx tests/console-views.test.ts` | PASS (`console views tests passed`) |
| `cd console && npx tsx scripts/i18n-build.mts --check` | PASS 8217 keys, de/es/uk/fr 8217/8217, 0 gaps |
| `cd console && npm run i18n:gate` | PASS (122 UI files + server files, 0 hardcoded) |
| `cd console && npm run security:scan` | PASS high=0 medium=123 files=484 packages=391; surfacePin=match; surfaceManifest=match |
| `npm run check:facts` | PASS 397 tools / 53 groups / 20 hosts / 88 suites / 7 profiles / 0.1.75 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS 29 files, 171 links, 27 claims |
| `node scripts/build-id.mjs --check` | PASS `a559def4e74714cb` before hero refresh |
| `git diff --check` | PASS |
| `node scripts/check-screenshots.mjs --check` | Hero captures refreshed after the `CallHealthView.tsx` change via the temporary capture workflow and committed separately; final check reported in the final message. |
| GitHub Actions `ci.yml` | Dispatched on `main` after push; result reported in the final message. |

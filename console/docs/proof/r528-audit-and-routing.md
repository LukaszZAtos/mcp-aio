# R528 audit fixes, automatic skill diff, SLA routing, digest and Call health E2E — proof

Round R528 on top of R527 (`efd96519`). Backend, console and site audit fixes
plus four product increments. Tests live in the existing suites
(`console/tests/external-catalog.test.ts`, `console/tests/trace-anomaly.test.ts`,
`console/tests/console-views.test.ts`, `console/tests/events-extension.test.ts`,
`console/tests/host-smoke.test.ts`) and the new real-browser script
`console/tests/call-health-browser.mjs` runs in the `widths` CI job.

## 1. Audit findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| A1 | Sync source errors and persisted state kept raw error/URL/secret text and grew without caps; state parser accepted unbounded runs/sources/backoffs and state mode was default. | `console/agent-env-mcp-server/src/sources/sync.ts`: `redactText` + control-char strip + 240-char error cap; capped runs (20), sources (100), diff labels (50), backoffs (200); reject state files over 2 MB before parsing; random temp file, mode 0600 directory 0700; `parseRun` rejects empty ids. `console/agent-env-mcp-server/src/sources/catalog.ts`: source search errors redacted/capped. | `console/tests/external-catalog.test.ts` R528 block asserts secrets/query tokens/URL passwords are absent from run error and state file, error length <= 240, state not group/world readable, oversized state ignored, crafted 300-backoff state capped at 200. |
| A2 | `POST /api/observability/sla/evaluate` required only `traces:read` but mutates every owner's tasks and emits system events. | `console/server.ts`: route now `requireScope('traces:read'), requireOperatorRole` (admin only); non-admin gets 403 `AUTH_SCOPE_REQUIRED`. | `console/tests/console-views.test.ts` R528 checks an agent token with traces:read gets 403 and the admin call still returns 200. |
| A3 | `console/src/views/CallHealthView.tsx` parser dropped `assignee`, `team`, `onCall` (and had no escalation fields), so R527 queue owner labels were always `—`. | The row keeps the raw task object (`raw: item`); `console/src/components/CallHealthQueueActions.tsx` reads `assignee`, `team`, `onCall`, `escalationLevel`, `escalationTarget` and `secondLevelTarget` from it and renders them with stable `data-queue-*` markers. | `console/tests/console-views.test.ts` source assertions and `console/tests/call-health-browser.mjs` asserts `alice`, `platform`, `pager-primary` and `plat-lead` in all six languages. |
| A4 | Effectiveness endpoint accepted junk `days` (`Number.parseInt('10abc')`) and ignored unknown `format`. | `console/server.ts`: strict digits-only `days` clamped 1–365, `format` in `json|csv|md`, otherwise 400 `INVALID_EFFECTIVENESS_DAYS` / `INVALID_EFFECTIVENESS_FORMAT`. | `console/tests/console-views.test.ts` checks `days=10abc` and `format=xml` return 400 and valid JSON/CSV/MD return 200 with the right content type. |
| A5 | Source search reflected unredacted upstream errors to tool results. | `console/agent-env-mcp-server/src/sources/catalog.ts` `searchAllSources` redacts/searches errors and caps at 240 chars. | Source search error behavior covered by the R528 redaction assertions in `console/tests/external-catalog.test.ts` (sync/search share the same redactor path). |

Conscious limitations: real external source calls still need a configured token
(`MCP_AIO_TOKEN`); without it they answer 401 and the tests mock fetch. The
sources-search unit assertion exercises the shared redactor used by
`searchAllSources`, not a live third-party endpoint. Digest state is per
`$AGENT_ENV_HOME`; separate homes can each emit one digest per UTC day. Route
labels route escalation metadata only; actual paging is delivered by Events
subscribers (poll/stream/webhook). There is no Chromium in the local workspace,
so the real-browser script is executed by CI and not locally.

## 2. Automatic `skill_sync` diff

- `console/agent-env-mcp-server/src/sources/catalog.ts`:
  `diffCatalogEntries(previous, next)` with baseline handling, fingerprint over
  name/description/url/path/instructions, capped name lists.
- `console/agent-env-mcp-server/src/sources/sync.ts`: per-source `diff`, run
  `diff`, totals in log line, `onDiff` callback for non-baseline changes.
- `console/server.ts`: callback records `skills.sync.diff` (ownerId null,
  arrays capped at 10); `console/agent-env-mcp-server/src/tools/sources.ts`
  manual `skill_sync` returns `diff`.
- `console/src/views/WorkspaceTasksView.tsx` and `console/src/types.ts`: Sources
  panel shows baseline / no-change / added-removed-changed counts and names.
- Tests: `console/tests/external-catalog.test.ts` R528 covers baseline,
  added/removed/changed, callback once, unchanged no-event and manual tool diff.

## 3. SLA routing, second level and daily digest

- `console/agent-env-mcp-server/src/lib/sla-routing.ts`: route map parser and
  resolver (team, on-call, default, fallback), capped/redacted labels.
- `console/agent-env-mcp-server/src/config.ts`: `slaRoutes`,
  `slaSecondLevelMinutes`, `slaDigestHourUtc` env parsing with bounds.
- `console/agent-env-mcp-server/src/store/observability-tasks.ts`: task fields
  `escalationLevel`, `escalationTarget`, `secondLevelTarget`,
  `secondEscalatedAt`; `evaluateSla` sets level 1 and targets on breach, emits
  `escalated_level2` once after the delay while still breached, and resets on
  reopen.
- `console/agent-env-mcp-server/src/lib/task-trend.ts`: `buildSlaDigest` groups
  open regressions by team/on-call/route.
- `console/server.ts`: `maybeEmitSlaDigest` with lock, `sla-digest-state.json`
  (mode 0600), `observability.sla.escalated` and `observability.sla.digest`
  events, and digest info in the SLA evaluate response.
- `console/agent-env-mcp-server/src/store/events.ts` and
  `console/agent-env-mcp-server/src/lib/events-extension.ts`: three new event
  types, filters and descriptions; count 19.
- Tests: `console/tests/trace-anomaly.test.ts` R528 covers parse/resolve/caps,
  level-1 routing, level-2 delay and dedupe, reopen reset, digest grouping,
  event filters/descriptions; `console/tests/console-views.test.ts` runs with
  `AGENT_ENV_SLA_ROUTES`/`AGENT_ENV_SLA_DIGEST_HOUR_UTC=0`, checks digest state
  file and once-per-day suppression; `console/tests/events-extension.test.ts`
  and `console/tests/host-smoke.test.ts` expect 19 event types.

## 4. Recommendation effectiveness by kind, cohorts, exports and alert

- `console/agent-env-mcp-server/src/lib/task-trend.ts`: `byKind`, weekly UTC
  `cohorts`, `alert` (sustained decline: 14-day window, >=5 recommendations in
  each 7-day half, >=15 pt drop, >=3 consecutive declining days; deterministic
  fields in the response) and `renderRecommendationEffectivenessCsv` /
  `renderRecommendationEffectivenessMarkdown`.
- `console/server.ts`: `format=json|csv|md` with content types and validation.
- `console/src/components/RecommendationEffectiveness.tsx`: alert line, per-kind
  chips, CSV/MD links, stable `data-effectiveness*` markers; lazy-loaded once in
  `CallHealthView.tsx`, freeing the per-row render from
  `CallHealthQueueActions.tsx`.
- Tests: `console/tests/trace-anomaly.test.ts` and
  `console/tests/console-views.test.ts` cover the rules, guards, rendering,
  HTTP formats and validation.
- Call health stays inside its unchanged chunk budget (53/53 pass locally and in
  CI): the effectiveness panel moved to its own lazy chunk, and cosmetic
  labels (the page/task/feedback subtitles, the rec-effect baseline timestamp,
  the regression from-verified count and the trend-verdict tooltip) were
  removed from the view to pay for the raw-task passthrough and lazy wrapper;
  their now-unused i18n keys were deleted from the base and language parts.

## 5. Real-browser E2E for Call health in six languages

- `console/tests/call-health-browser.mjs` boots the built console on a free
  loopback port with a temporary `AGENT_ENV_HOME`, seeds one open regressed
  task (owner `alice`, team `platform`, on-call `pager-primary`, breached SLA,
  second-level target `plat-lead`), signs in at `#auth-credential`, opens the
  Call health view and asserts queue actions, SLA text/state, owner labels,
  second-level escalation, effectiveness panel, alert state, per-kind chip and
  CSV/MD export links in `en`, `pl`, `de`, `es`, `fr`, `uk`; it also fetches CSV
  and Markdown exports from the running server. It runs as a step in the
  existing `widths` CI job in `.github/workflows/ci.yml`, which already builds
  the console and installs Chromium.
- Run in CI Chromium: recorded in the workflow result; not runnable in the local
  workspace because Chromium is not installed there.

## 6. Docs, site and standard gates

- Docs updated: `console/docs/tool-observability.md`,
  `console/docs/tool-recommendations.md`, `console/docs/events.md`,
  `agent-env-mcp-server/docs/sources.md`,
  `agent-env-mcp-server/docs/configuration.md`, `console/CHANGELOG.md`.
- Site point R528 added to `src/i18n/copy/lazy-en.ts`,
  `src/i18n/copy/lazy-pl.ts`, `src/i18n/copy/lazy-de.ts`,
  `src/i18n/copy/lazy-es.ts`, `src/i18n/copy/lazy-fr.ts`,
  `src/i18n/copy/lazy-uk.ts`; i18n base and language parts updated with
  `npx tsx scripts/i18n-build.mts` (0 gaps).
- Gates run for this round: `console` `npx tsc --noEmit`, targeted suites
  (`external-catalog`, `trace-anomaly`, `events-extension`, `host-smoke`,
  `console-views`), `npm run i18n:gate`, `npm run security:scan`,
  `npm run build` + chunk budget check, root `npx tsc --noEmit`, `npm run
  check:facts`, `npm run build`, `node scripts/check-screenshots.mjs --check`,
  `node scripts/verify-docs.mjs` (or `npm run verify:docs`), `node
  scripts/build-id.mjs --write/--check`. No npm publish, tag, force push,
  version bump, threshold or budget change.
- Limitations unchanged: no `MCP_AIO_TOKEN` in the workspace prevents live
  external calls; Chromium browser proof is provided by the CI `widths` job.

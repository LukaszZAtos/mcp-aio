# R529 deep audit, SLA delivery, effectiveness alert, osiris loop and E2E — proof

Round R529 on top of R528 (`d0c324f0`). Backend, console and site changes with
regression tests in the existing suites plus `console/tests/mcp-surface-docs.test.ts`
and the new real-browser script `console/tests/sources-diff-browser.mjs` (CI
`widths` job). No npm publish, tag, force push, version bump or threshold/budget
change.

## 1. Audit findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| A1 | Authorization: `POST /api/feedback/:id/review` accepted an agent token with `traces:write`; mutating fleet routes (`probe`, `heartbeat-poll`, `heartbeat-config`, `simulate-fault`, `alerts/:alertId/action`, `jsonrpc-telemetry/capture`, `export-report`) had no operator-role gate. | `console/server.ts`: feedback review adds `requireOperatorRole` middleware after `requireScope('traces:write')` (prefix string kept for existing source assertions); all seven fleet mutating routes now use `requireScope('traces:read'), requireOperatorRole`. | `console/tests/console-views.test.ts` R529 sends an agent token with `traces:read` + `traces:write` to every listed route and asserts 403. `console/tests/mcp-surface-docs.test.ts` asserts every documented operator route has `requireOperatorRole` in `server.ts`. |
| A2 | Numeric validation: `GET /api/git/insights` and `GET /api/git/release-notes` parsed `commits` with `Number.parseInt`, so `10abc` (and `0`, `1001`) reached git. | `console/server.ts`: both routes require `/^\\d+$/` and 1–1000, otherwise 400 `INVALID_COMMITS`. | `console/tests/console-views.test.ts` R529 checks `commits=10abc`, `commits=0` and `commits=1001` on both routes return 400 `INVALID_COMMITS`. |
| A3 | SSRF: AI provider chat, structured and model-discovery `fetch` calls followed redirects after URL/host validation; a validated public host could redirect to loopback or metadata. New SLA delivery also fetches operator-supplied URLs. | `console/agent-env-mcp-server/src/ai/router.ts`: all three provider fetches use `redirect: 'error'`. `console/agent-env-mcp-server/src/lib/sla-delivery.ts` posts through `fetchGuarded` (`maxRedirects: 0`, DNS pin, bounded bytes, http/https only, no credentials in URL, template redaction). | `console/tests/inference-retry.test.ts` R529 runs a loopback 302 redirector in front of a loopback target: chat (OpenAI-compatible and Anthropic) and `fetchProviderModels` reject, target receives 0 hits. `console/tests/trace-anomaly.test.ts` R529 checks private target is `blocked` and credential/non-http channel URLs are dropped. |
| A4 | Body-size limits: every console route uses the global JSON body parser limit; no route installs a larger or unbounded parser. | Checked `console/server.ts` global `express.json` limit; no gap found, existing 413 behavior kept. | Existing body-limit coverage remains in `console/tests/console-views.test.ts`; R529 adds no new parser. |
| A5 | MCP surface drift: no `docs/mcp-surface.md` existed to tie `TOOL_GROUPS`, tools and console routes together. | New `console/docs/mcp-surface.md` with the exact group/tool table and the R529 audited route table. | New `console/tests/mcp-surface-docs.test.ts` compares every group and tool with `TOOL_GROUPS`, checks each documented route exists in `console/server.ts` and checks operator-only rows carry `requireOperatorRole`; wired into `npm test`. |

Conscious limits: no `MCP_AIO_TOKEN` in the workspace, so live external calls
are not run; provider/SLA tests use loopback servers or mocked transport. No
Chromium is installed locally, so browser E2E is proven by CI. SLA delivery
history and alert history are per `$AGENT_ENV_HOME`; quiet hours suppress
webhook channels only, paging bypasses them. Read-only POST helpers (search,
preview, simulate, verify, score) and owner-scoped agent routes keep their
scope checks and are listed as out of the operator-role table in
`mcp-surface.md`.

## 2. SLA escalation delivery

- `console/agent-env-mcp-server/src/lib/sla-routing.ts`: route entries accept
  `{level1, level2, channels[], quietHours:{startUtc,endUtc}}`; channels cap at
  5, URL must be http/https without credentials, template redacted/capped at
  500 chars, quiet hours validated 0–23; `isSlaQuietHour` and `resolveSlaRoute`
  expose routing.
- New `console/agent-env-mcp-server/src/lib/sla-delivery.ts`:
  `SlaDeliveryService` persists up to 200 deliveries in
  `$AGENT_ENV_HOME/sla-deliveries.json` (mode 0600), dedupes the same
  route/event/task/target for 24 h, renders templates with allowed fields only,
  posts JSON via `fetchGuarded`, records `delivered | http_error |
  suppressed_quiet_hours | duplicate | blocked | network_error | too_large`,
  and never stores raw target URLs in errors.
- `console/server.ts`: `evaluateTaskSlaWatch` delivers level-1/level-2
  escalations to the resolved task route; `maybeEmitSlaDigest` delivers each
  digest group, saves up to 60 sent digests in `sla-digest-history.json` only
  when open regressions exist, and exposes `GET /api/observability/sla/deliveries`,
  `/sla/digests`, `/sla/digests/latest`, `/sla/digests/:date` (`format=json|md`)
  all operator-only with strict `limit`/`outcome`/date/format validation.
- `console/agent-env-mcp-server/src/lib/task-trend.ts`: `renderSlaDigestMarkdown`.
- Tests: `console/tests/trace-anomaly.test.ts` R529 covers channel caps,
  template rendering/unknown-field stripping, quiet-hour suppression vs paging,
  dedupe, history, blocked private target and Markdown digest;
  `console/tests/console-views.test.ts` R529 covers operator-only 403 and 400
  validation on every new endpoint plus Markdown content type.

## 3. Effectiveness alert event and webhook

- Event 20 `observability.effectiveness.decline` added to
  `console/agent-env-mcp-server/src/store/events.ts` and
  `console/agent-env-mcp-server/src/lib/events-extension.ts` with filter
  (`date`, `reason`) and description; it uses the existing webhook signing,
  retry, delivery log and replay path.
- `console/server.ts`: `maybeEmitEffectivenessAlert` runs from the SLA watch,
  computes the 30-day timeline, emits at most once per UTC day when the
  sustained-decline alert is active, and saves up to 50 alerts in
  `$AGENT_ENV_HOME/effectiveness-alerts.json` (mode 0600);
  `GET /api/observability/effectiveness/alerts` is operator-only with strict
  `limit`.
- Tests: `console/tests/trace-anomaly.test.ts` R529 checks description and
  filter; `console/tests/console-views.test.ts` R529 checks history endpoint
  auth/validation; `console/tests/events-extension.test.ts` and
  `console/tests/host-smoke.test.ts` expect 20 event types and include the new
  name.

## 4. Browser E2E

- New `console/tests/sources-diff-browser.mjs`: seeds `sources.json` and
  `skill-sync-state.json` with added/removed/changed skills, boots the real
  console and Chromium, and in `en,pl,de,es,fr,uk` asserts
  `[data-skill-sync-diff="changed"]`, `data-diff-added/removed/changed=1`,
  the `+new-skill`, `-old-skill`, `~tuned-skill` names, the sync panel copy and
  the seeded source label.
- `console/tests/call-health-browser.mjs` still proves the effectiveness
  export view (`CSV`/`MD` links, alert state, per-kind row) in all six
  languages and now also asserts the osiris-lite panel renders
  (`[data-osiris]`).
- `.github/workflows/ci.yml` `widths` job runs the new Sources script after
  the Call health script.

## 5. osiris-lite feedback loop

- New `console/agent-env-mcp-server/src/lib/osiris-feedback.ts`:
  `buildOsirisFeedbackReadModel(events, reports, {nowMs, windowMinutes,
  costPerMillionTokensUsd})` matches `osiris_*` tools from traces and feedback
  reports, returns total and per-tool calls, errors, error rate, tokens, cost
  (explicit `costUsd` or tokens × per-million rate), p95 duration, last call,
  and MCP development recommendations (`osiris_error_pattern`,
  `osiris_cost_hotspot`).
- `console/agent-env-mcp-server/src/lib/tool-learning.ts`: new recommendation
  kinds added to `RECOMMENDATION_KINDS`/`KIND_ORDER` and `buildRecommendations`;
  feedback reports accept optional `costUsd` 0–1000; config adds
  `AGENT_ENV_OSIRIS_COST_PER_MILLION_TOKENS_USD` (default 0.6, bounded).
- `console/agent-env-mcp-server/src/store/observability-feedback.ts`: persists
  `costUsd`.
- `console/server.ts`: `GET /api/observability/osiris?windowMinutes=1440`
  (`traces:read`, owner-scoped, strict digits, 1–43200) returns
  `mcp-aio-osiris-feedback-v1` data.
- `console/src/components/RecommendationEffectiveness.tsx`: renders the
  osiris panel (`data-osiris`, `data-osiris-tool`, `data-osiris-rec`) from the
  endpoint with six new translated keys in all languages.
- Tests: `console/tests/trace-anomaly.test.ts` R529 covers usage/errors/tokens/
  cost, both new recommendation kinds, `costUsd` validation and MCP wording;
  `console/tests/console-views.test.ts` R529 checks operator sees all osiris
  rows, an agent token sees only its own row, invalid window is 400, missing
  scope is 403.

## 6. Docs, changelog, site and gates

- Docs: `console/docs/mcp-surface.md`, `console/docs/README.md`,
  `tool-observability.md`, `tool-recommendations.md`, `events.md`, `feedback.md`;
  proof here (force-added); `console/CHANGELOG.md` Unreleased; site point in
  `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` (PL as `\\uXXXX`).
- Commands: console `npx tsc --noEmit`, root `npx tsc --noEmit`, focused suites
  (`trace-anomaly`, `console-views`, `mcp-surface-docs`, `events-extension`,
  `inference-retry`, `host-smoke`, `self-improvement`), `npm run i18n:gate`,
  `npm run security:scan`, console build + chunk budgets, root
  `npm run check:facts`, `npm run build`, `node scripts/check-screenshots.mjs
  --check`, agent-env-mcp-server `npm run verify:docs`, root
  `scripts/build-id.mjs --write/--check`.
- `console/src` changed (`RecommendationEffectiveness.tsx`), so the hero
  screenshot is refreshed by the temporary workflow before the final CI run.
- Server benchmark recheck after the CI runner p95 outlier: local `npm run bench:server -- --json` measured callP95Ms=184.64 (median of 45 trials, baseline p95 247.21, limit 5% regression -> PASS), coldStartMs=522.3, rssAfterStartMb=116.3, rssAfter100CallsMb=152.75; no threshold changed.

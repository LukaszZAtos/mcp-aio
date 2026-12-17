# Event deliveries console view (R109)

The console route `?view=deliveries` (**Event deliveries**, nav keys
`nav.deliveries` / `navShort.deliveries`) shows the R97/R100 webhook delivery
log and offers manual replay. It appears in the sidebar and the Ctrl/Cmd+K
palette, uses the same shell as `?view=discovery` / `?view=feedback`, and keeps
all new UI text in catalog keys (`deliveries.*`, 85 keys plus the two nav keys).

## Existing API and the thin console transport layer

The delivery log, cursor pagination, outcome/subscription filters, summary
calculation and replay behavior already live in `WebhookService` (R97/R100).
The server events files (`console/agent-env-mcp-server/src/store/events.ts`,
`console/agent-env-mcp-server/src/store/webhooks.ts`,
`console/agent-env-mcp-server/src/lib/events-extension.ts`) were not changed. The console adds only a thin HTTP
transport layer in `console/server.ts` + `console/src/server/event-deliveries.ts`:

| Route | Scope | Behavior |
| --- | --- | --- |
| `GET /api/events/deliveries` | `traces:read` | `stores.webhooks.listDeliveries({ access: { operator: true }, outcome?, subscriptionId?, cursor?, limit })`; query `limit` 1–100 (default 50), `outcome` (`delivered`, `failed` or an exact outcome), `subscriptionId`, opaque `cursor`. |
| `GET /api/events/subscriptions` | `traces:read` | `stores.webhooks.list({ operator: true })`, reduced to `{ id, name, status, expiresAt }` for the subscription filter. |
| `POST /api/events/replay` | `admin` | Body `{ subscriptionId, webhookId?, cursor?, limit? }` (`webhookId` or `cursor`; `limit` 1–10) forwarded to `stores.webhooks.replay({ access: { operator: true }, ... })`. |

Why the extra work is needed:

- The console previously had no HTTP routes for these MCP methods, so the three
  routes above are new transport adapters over the existing store methods.
- `events/deliveries` rows carry `eventId`/`eventSeq` but no event type. The
  server joins `eventName` from `stores.webhooks.list({ operator: true })`; when
  the subscription was removed, it falls back to the retained event buffer
  (`stores.events.list` with `encodeEventCursor(eventSeq - 1)`, limit 1). If
  neither source knows the name, the client shows the localized
  “unknown event type” fallback.
- The server whitelists delivery fields to `id`, `seq`, `subscriptionId`,
  `eventName`, `eventId`, `eventSeq`, `webhookId`, `attempt`, `replay`,
  `timestamp`, `durationMs`, `outcome`, `httpStatus`. It drops `error` text,
  `ownerId`, URLs, secrets, headers, content and all unknown fields. The client
  parser in `console/src/lib/deliveries.ts` applies the same whitelist again.

Both GET routes answer `200 { ok: true, enabled: false, …empty }` when
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0` (or unset), so the view can render the
disabled explanation without treating it as an error. Replay checks the body
first (`400 invalid_request`) and then answers `503 { ok: false, error:
"webhooks_disabled" }` when webhooks are off. Replay errors are mapped to
stable readable codes:

| Store error | HTTP | Code |
| --- | --- | --- |
| webhooks disabled | 503 | `webhooks_disabled` |
| replay rate limit (default 10 events/min per token) | 429 | `replay_rate_limited` |
| unknown subscription | 404 | `subscription_unknown` |
| expired subscription | 409 | `subscription_expired` |
| unknown `webhookId` for this subscription | 404 | `webhook_unknown` |
| event no longer in the retained buffer | 410 | `event_gone` |
| bad replay cursor / target / body | 400 | `invalid_cursor`, `invalid_target`, `invalid_request` |
| other failure | 500 | `replay_failed` |

Delivery list errors map to `invalid_cursor` (400), `subscription_unknown`
(404), `webhooks_disabled` (503) or `list_failed` (500). Error responses carry
only `{ ok: false, error }` through the redacted JSON helper.

## View `?view=deliveries`

The lazy `DeliveriesView` reads `GET /api/events/subscriptions` (optional, the
log still works if it fails) and `GET /api/events/deliveries` through
`apiRequest`:

- **Filters**: outcome select (all / delivered / failed / exact value; exact
  adds a text input for an outcome such as `http_error`), subscription select
  (from `/api/events/subscriptions`; an active URL subscription that is no
  longer in the list stays selectable as “unknown subscription”), and limit
  (10 / 25 / 50 / 100). Active filters are written to the URL (`outcome`,
  `subscriptionId`, `limit`) with `replaceSearch`, preserving `view`, `lang`,
  `q`, `tab`; `popstate` restores them. A **Clear filters** button appears when
  a filter is active.
- **Summary** comes from the API `summary` for the filtered set before `limit`:
  attempts, delivered, failed, `byResult` rows with localized labels for
  `delivered`/`failed` and exact outcome names with counts, a generated
  timestamp, an empty-byResult note, and loaded/shown/subscriptions line.
- **Delivery list** is a semantic `<table>` with a screen-reader `<caption>`,
  six `scope="col"` headers (time, outcome, attempt, subscription, event type,
  ID) in an `overflow-x-auto` wrapper. Rows show time, outcome (+ HTTP status
  when present), attempt (or unknown), subscription name + id, event type +
  event id, webhook-id + delivery id, and a replay badge for `replay: true`.
  Rows never show content, URLs, secrets, headers or error text.
- **Pagination** uses **Load more** with the API cursor. It appends new rows,
  de-duplicates by delivery id, updates the loaded/shown line and the live
  region, and keeps the first-page `summary` (the filtered total before limit).
- **Manual replay**: each row with a `webhookId` has a **Replay** button
  (`type="button"`, localized `aria-label`). It opens a modal `role="dialog"`
  with `aria-modal="true"`, an event/subscription description that mentions
  `replay: true`, and the webhook id. Focus moves to the confirm button,
  Escape/Cancel closes it and returns focus to the trigger. Confirming sends
  `POST /api/events/replay`; on success the dialog closes, the list and
  subscriptions reload, a success notice shows the replayed/delivered/failed
  counts and the new `msg_replay_…` webhook-id with `(replay: true)`, the
  `aria-live` region announces the new id, and focus moves to the success
  notice heading. Readable replay errors stay in the dialog as an alert.
  `window.confirm()` is never used.
- **States**: loading (`role="status"`), initial empty, filtered empty with
  **Clear filters**, error states (`forbidden` 401/403 with the `traces:read`
  hint, `missing` 404/405, `disabled`, `invalid` malformed data, `failed` with
  **Try again**), disabled webhooks (`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0` with
  the env explanation and retry), replay error, load-more failure. A single
  `sr-only` `role="status" aria-live="polite"` region announces the shown/total
  count or replay result.

All new strings use keys in `console/scripts/i18n-base.json` and
`console/scripts/i18n-{de,es,fr,uk}/part-111-deliveries.json` with exact slot
parity; the catalog is 7356 keys after R109 (7269 + 87). `i18n:gate` reports
zero hardcoded UI text. The route is registered in `src/App.tsx`,
`src/types.ts`, `scripts/i18n-widths.mts` and `scripts/axe-scan.mts`.

## Tests and proof

- `console/tests/deliveries.test.ts`: parser/whitelist/filter/error unit tests
  plus a real console app with a seeded delivery log: 401/403 scopes, disabled
  GET/subscriptions and 503 replay, body validation, enabled list with summary,
  `byResult`, filters, cursor/limit, `eventName` join, `subscriptions` without
  URLs/secrets, invalid cursor, unknown subscription, replay error mapping and
  no URL/secret/header/content/error/owner text in responses.
- `console/tests/deliveries-view.test.ts`: route/palette/width/axe/catalog
  registration and real JSDOM renders for summary/byResult, six-column table
  semantics, privacy, replay dialog (focus, Escape, Cancel, no `window.confirm`),
  cursor pagination, filter query + URL + summary changes, exact outcome,
  subscription/limit, clear filters, filtered empty, empty, loading,
  disabled + retry, 403/404/500/invalid errors + retry, replay success with
  refresh + `msg_replay_…` + `replay: true` + live region, readable rate-limit
  and disabled replay errors.
- `console/docs/proof/deliveries-a11y.md`: axe-core 0 violations in 8 themes ×
  6 languages (48 scans), 0 px overflow at 375/768/1024/1440 px in 6 languages
  (24 measurements), 0 console/page/API errors, replay against a real loopback
  receiver, and screenshots `deliveries-en-1440.png`,
  `deliveries-pl-1440.png`, `deliveries-pl-375.png`.
- Version stays 0.1.72; no tool, schema, ranking or gate threshold changed.

# Events (R89 poll, R92 push, R94 webhook, R97 log/replay/list_changed, R100 summary/CLI, R184 draft webhooks, R406 approval delivery)


R89 closes gap L2 from the round 11 research
(`docs/research/round11-2026-12.md`): the server records lightweight events and
an agent can resume from a cursor instead of polling a status tool in a loop.
The contract follows the MCP Events extension (SEP-3415,
`io.modelcontextprotocol/events`). The extension is **off by default**: set
`AGENT_ENV_EVENTS_ENABLED=1` to advertise it in `server/discover` and
`/server-card` and register `events/*`. Without the flag the default surface
has no Events extension, `events/list` is an unknown method, and the tool
count is unchanged (400 tools in 53 groups). `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`
only adds webhook methods while the Events extension itself is enabled.

## Client compatibility: `Mcp-Name` on `events/*` (read 2026-12-21)

On the Streamable HTTP transport, SEP-3415 requires the client to set
`Mcp-Name` to `params.name` (the event name) on `events/poll`,
`events/stream`, `events/subscribe` and `events/unsubscribe`. It is a
routing header: transport intermediaries and load balancers can route and
rate-limit by event type without parsing the request body, as they do for
`tools/call` and `prompts/get`. `events/list` has no `params.name` and
carries no `Mcp-Name`. An event name that is not safe plain ASCII uses the
transport Base64 sentinel encoding.

**Client SDK 2.6.0 or newer is the minimum client version.** The TypeScript
SDK `@modelcontextprotocol/client` 2.6.0 (released 2026-12-17) sends
`Mcp-Name` on all four `events/*` methods; clients built on SDK 2.5.0 or
older do not send it. On protocol 2026-07-28 our SDK 2.6.0 handler
(`createMcpHandler`) requires the header whether or not the server serves
Events, so a missing or mismatched `Mcp-Name` gets HTTP `400 Bad Request`
with JSON-RPC `HeaderMismatch` (`-32020`). An older client therefore sees
Events fail with `400` and `-32020`; the spec-compliant fix is to upgrade
the client SDK. The 2025-11-25 era is not affected because Events requires
2026-07-28.

A server should validate the header against the request body and reject a
missing or mismatched `Mcp-Name` with HTTP `400` and `-32020`, as the
transport's standard-header rules require. The server test in
`console/tests/events-extension.test.ts` pins the `events/poll` refusal
(R341), and a well-behaved server does not weaken it for older clients.
MCP Inspector 2.20.0 (PR #3352, merged 2026-12-20) removed its local
`Mcp-Name` wrapper because the SDK 2.6.0 transport sends the header itself;
reference servers (PR #6009, merged 2026-12-20) run SDK 2.6.0 and pin the
refusal on all four methods.

Sources (read 2026-12-21):

- [SEP-3415 Events extension](https://modelcontextprotocol.io/seps/3415-events-extension), Streamable HTTP routing headers.
- [MCP specification 2026-07-28, Streamable HTTP standard request headers](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), `Mcp-Name` and `HeaderMismatch` `-32020`.
- [TypeScript SDK 2.6.0 release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0), published 2026-12-17, and the [client CHANGELOG](https://github.com/modelcontextprotocol/typescript-sdk/blob/v2.6.0/packages/client/CHANGELOG.md).
- [Reference servers PR #6009](https://github.com/modelcontextprotocol/servers/pull/6009), merged 2026-12-20.
- [Inspector PR #3352](https://github.com/modelcontextprotocol/inspector/pull/3352), merged 2026-12-20.

## Discovery and methods

`server/discover`, `/server-card` and `initialize` advertise
`io.modelcontextprotocol/events`. The extension adds three core MCP methods,
plus three opt-in webhook methods, never tools: the tool catalogue stays at 400 tools in 53 groups, gateway five tools
and 2,533 measured schema tokens, and the `tools/list` snapshot is unchanged.
The methods require the 2026-07-28 revision and `AGENT_ENV_EVENTS_ENABLED=1`.
While webhooks are disabled the enabled extension capability carries `delivery: ["poll", "stream"]` and
`methods: ["events/list", "events/poll", "events/stream"]`; with
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1` they add `"webhook"` and
`"events/subscribe"`, `"events/unsubscribe"`, `"events/subscriptions"`,
`"events/deliveries"`, `"events/replay"`. The
capability and `/server-card` are generated from the same function.

`events/list` lists the event **types** (the SEP-3415 contract):
`{ cursor?, limit? }` returns `resultType: "complete"`, `events[]` and
`nextCursor` for pagination. Every type has `name`, `title`, `description`,
`delivery`, `inputSchema` (the subscription arguments) and `payloadSchema`.
The result also carries `deliveryModes: ["poll", "stream"]`, `bufferTtlMs`
and `maxEvents` (the buffer entry cap). Every type advertises
`delivery: ["poll", "stream"]`.

`events/poll` returns the event **occurrences** for one type:
`{ name, arguments?, cursor?, maxEvents?, since? }` returns:

```json
{
  "resultType": "complete",
  "events": [
    {
      "eventId": "evt_…",
      "name": "feedback.created",
      "timestamp": "2026-12-17T03:00:00.000Z",
      "description": "New feedback report fb_… of type bug about fs_read.",
      "data": { "feedbackId": "fb_…", "feedbackType": "bug", "tool": "fs_read" },
      "cursor": "eyJ2IjoxLCJzZXEiOjEyfQ"
    }
  ],
  "cursor": "…",
  "hasMore": false,
  "truncated": false,
  "droppedEvents": 0,
  "droppedBytes": 0,
  "dropped": { "events": 0, "bytes": 0, "reason": null },
  "gap": null,
  "warning": null,
  "warnings": [],
  "retention": { "maxEntries": 500, "maxBytes": 524288, "ttlMs": 86400000, "retainedEvents": 0, "retainedBytes": 0 },
  "nextPollMs": 5000
}
```

- `name` is the type filter: one event type per poll, as in SEP-3415.
- `cursor: null` (or omitted without `since`) starts from now: no old events
  are returned and the fresh cursor is safe to save. `cursor` from the last
  result resumes without a gap; every event repeats its `cursor`.
- `since` (ISO 8601) replays the retained buffer from that time. With `since`
  the poll works without a saved cursor; with both, both filters apply.
- `droppedEvents` and `droppedBytes` count events removed by retention
  (`dropped` carries the same counts). When a cursor or `since` is older than
  the retained window, `truncated: true` and `gap` state plainly what was
  missed (`reason`, `count`, `bytes`, and sequence bounds when known).
- `warnings` and `warning` report degraded storage: a corrupt log, a
  half-written trailing line, a read-only data directory, or a failed write.
  Events stays available and the server keeps serving other tools.
- `arguments` applies the type's filters: `type` and `tool` for
  `feedback.created`; `tool` and `status` for `task.finished`,
  `approval.requested` and `approval.decided`; `tool` for
  artifacts; `path` and `scope` for `file.changed`; `profile`, `key` and
  `action` for `memory.changed`. `memory.changed` fires when `memory_set`
  creates or updates a note, `memory_delete` deletes one, or
  `memory_consolidate` applies a merge; `profile` is the memory key namespace
  (parent path, or `root`) and the payload carries only `profile`, `key`,
  `action` (and optional `supersededCount`), never the note value.
- `maxEvents` (default 20, at most 100) paginates. `hasMore: true` means poll
  again immediately with the returned cursor (`nextPollMs: 0`).
- `truncated: true` means the saved cursor is older than the retained buffer
  window: some events were skipped. It is a normal result, not an error.
- An unknown type or a malformed cursor/since answers `-32602` with a hint.
- The HTTP request sets `Mcp-Name` to `name`, as SEP-3415 asks for `events/poll`.

## Push stream (`events/stream`, R92)

`events/stream` keeps one subscription open for one event type and pushes
notifications over the request's Streamable HTTP SSE response (or stdio
notifications where the transport supports them). It uses the same event
types, redaction, forbidden keys, token isolation and durable buffer as
`events/poll`.

Request params: `{ name, arguments?, cursor?, since?, maxAgeMs?, heartbeatMs? }`.
The HTTP request sets `Mcp-Name` to `name`, `Mcp-Method: events/stream` and
`Accept: application/json, text/event-stream`. `Last-Event-ID` is accepted as
a cursor when `cursor` is omitted or `null`.

Frames (JSON-RPC notifications on the SSE `data:` lines):

- `notifications/events/active` — first frame: `{ cursor, truncated,
  heartbeatMs, _meta: { "io.modelcontextprotocol/subscriptionId": "sub_…" } }`.
- `notifications/events/event` — one occurrence, same fields as in
  `events/poll` (`eventId`, `name`, `timestamp`, `description`, `data`,
  `cursor`) plus the subscription `_meta`.
- `notifications/events/heartbeat` — `{ cursor, _meta }` every `heartbeatMs`
  (default 15 s, `AGENT_ENV_EVENTS_HEARTBEAT_MS`; params 50 ms–60 s).
- `notifications/events/end` — `{ reason: "ttl", cursor, _meta }` when the
  stream reaches `maxAgeMs` (default 5 min, `AGENT_ENV_EVENTS_STREAM_TTL_MS`;
  params 100 ms–1 h), then the request returns `resultType: "complete"` and
  the SSE stream closes.

Resume rules:

- `cursor` (or `Last-Event-ID`) replays the retained backlog after that cursor
  first, then follows live events. `truncated: true` in `active` means the
  cursor was older than the retained window.
- No cursor and no `since` starts from now, like `events/poll` with
  `cursor: null`. `since` replays from that ISO 8601 time.
- `arguments` applies the same type filters as `events/poll` (`type`/`tool`
  for feedback, `tool`/`status` for tasks, `tool` for artifacts, `path`/`scope`
  for `file.changed`). A `file.changed` stream stores a baseline on start and
  records live changes while it is open; content never enters the event.
- Disconnecting the client aborts the request, closes the subscription and
  releases its slot. Each token may hold 3 concurrent streams
  (`AGENT_ENV_EVENTS_MAX_STREAMS_PER_TOKEN`), with 50 total
  (`AGENT_ENV_EVENTS_MAX_STREAMS`); over the limit answers `-32000` with a
  hint to close a stream or use `events/poll`.
- A client that does not open a stream keeps using `events/poll` unchanged.

## Webhook delivery (`events/subscribe`, R94)

Webhook delivery is **off by default**. Set `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`
to enable it; without the switch `events/subscribe`, `events/unsubscribe` and
`events/subscriptions` answer `-32000` with a hint, and neither `events/list`
nor the capability/card advertises `webhook`.

Methods:

- `events/subscribe { name, url, arguments?, ttlMs?, verify? }` creates a
  subscription for one event type and returns
  `{ subscription: { id, name, url, arguments, createdAt, expiresAt, status,
  lastAttemptAt, lastDeliveredAt, lastStatus, lastError }, secret }`. `secret`
  (`whsec_…`) is shown **once**; only an opaque digest/key is stored in
  `webhooks.json` (in the events directory), and later `events/subscriptions` / `unsubscribe`
  never return it. `ttlMs` is 100 ms–7 days (default 24 h,
  `AGENT_ENV_EVENTS_WEBHOOK_TTL_MS`); `verify: true` first sends a Standard
  Webhooks verification challenge (`{ "type": "webhook.verification",
  "challenge": "…" }`) and requires a 2xx answer. `file.changed` needs
  `arguments: { path, scope }` like polling.
- `events/subscriptions {}` lists subscriptions owned by the caller; the
  operator (admin token) sees all. Expired subscriptions and subscriptions of
  expired or revoked tokens are removed automatically. The console REST route
  `GET /api/events/subscriptions` uses the same rule (R186): a non-admin token
  with `traces:read` sees only its own subscriptions, an operator session sees
  all.
- `events/unsubscribe { id }` removes one subscription (own, or any for the
  operator).

Signing follows Standard Webhooks:

- Headers: `webhook-id` (`msg_<subscriptionId>_<seq>`, stable across retries),
  `webhook-timestamp` (Unix seconds), `webhook-signature` (`v1,<base64>`), plus
  `webhook-attempt` and `content-type: application/json`.
- Signature: `v1,` + base64 of `HMAC-SHA256(key, "<webhook-id>.<timestamp>.<body>")`,
  where `key` is the 32-byte key decoded from the one-time `whsec_…` secret.
- Body: `{ id, type, timestamp, description, data, cursor, subscriptionId }` —
  the same light event, redacted, with no message, file/artifact content or
  secrets. `type` is the event type and `arguments` filters it as in poll.
  Approval events carry only the schema fields (`approval.requested`:
  `approvalId`, `tool`, `status`, `requestedBy`, `expiresAt`;
  `approval.decided`: `approvalId`, `tool`, `status`, `decidedAt`); arguments,
  memory keys/values and decision notes never enter the body.
- A rejected or failed delivery ends with one subscription `lastStatus: "failed"`
  and a clear `lastError` (for example `HTTP 410`), while each retry attempt is
  recorded separately in the delivery log with `outcome`, `httpStatus` and
  `error`. Each subscription has its own queue, so a failing or slow endpoint
  does not block other subscriptions.

Delivery, retry and SSRF:

- One queue per subscription, sequential delivery. The cursor advances after a
  successful 2xx or after the final failed attempt. R545 uses the SEP-3415
  retry queue: 5 s, 30 s, 2 min and 5 min after the first try
  (`WEBHOOK_RETRY_DELAYS_MS`, 5 attempts total, `AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS`),
  and every retry regenerates `webhook-timestamp` and `webhook-signature`.
  Tests may shorten the queue with `AGENT_ENV_EVENTS_WEBHOOK_RETRY_DELAYS_MS`
  (comma-separated ms) or the legacy `AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS`
  test override. Timeouts use `AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS` (default 5 s).
- R546 persists the retry queue and dead letters in
  `$AGENT_ENV_HOME/events/webhook-queue.json` (atomic under its own lock, at
  most 500 pending entries and 500 dead letters). A pending entry carries the
  event ids, attempt count, `nextAttemptAt` and the last attempt outcome, HTTP
  status, duration and time. After a restart the worker resumes the next
  attempt from that file instead of starting at attempt 1. An event that
  exhausts the attempts (or is no longer retained) moves to dead letters with
  `reason: "max_attempts"` or `"event_gone"` and the last outcome/status; the
  dead letter is never retried automatically. Unsubscribing or expiry drops
  the subscription's pending entries. `events/deliveries` and
  `GET /api/events/deliveries` keep the light attempt history
  (`timestamp`, `durationMs`, `attempt`, `outcome`, `httpStatus`) and add a
  sanitized `queue` object with `pending`, `deadLetters` and
  `counts: { pending, due, deadLetters }`, filtered by caller like deliveries
  and carrying no owner id, URL or error text. Tests cover a queue resume
  after restart, dead-lettering, the HTTP queue view and `events/unsubscribe`
  after a draft subscription's TTL refresh.
- Body size is capped at `AGENT_ENV_EVENTS_WEBHOOK_MAX_BODY_BYTES` (16 KiB) and
  the response body at `AGENT_ENV_EVENTS_WEBHOOK_MAX_RESPONSE_BYTES` (64 KiB).
- Only `https://` URLs are accepted; plain `http://` is refused unless the
  development-only switch `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP=1` is set.
  Credentials in URLs are refused.
- Before **every** attempt the host is checked and resolved; private, loopback,
  link-local, multicast, reserved and cloud-metadata addresses (`127.0.0.0/8`,
  `10/8`, `172.16/12`, `192.168/16`, `169.254/16`, `100.64/10`, `::1`,
  `fc00::/7`, `fe80::/10`, `::ffff:127.0.0.1`, `metadata.google.internal`,
  `169.254.169.254`, …) are refused and the connection is pinned to the
  validated address. The development-only `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE=1`
  switch allows loopback for local tests. R545 adds `trustedOrigins` as
  `AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS` (comma-separated exact origins
  such as `http://127.0.0.1:9000`): a matching origin skips the https and
  private-address rules only when `NODE_ENV` is not `production`. In
  production `trustedOrigins` and both local test switches are ignored.
- Redirects are never followed: a 3xx answer fails the attempt. The test
  receiver in the suite runs on loopback with both test switches; all other
  tests run with the webhook disabled or the URL gates active.
- Limits: `AGENT_ENV_EVENTS_WEBHOOK_MAX_PER_TOKEN` (default 5) and
  `AGENT_ENV_EVENTS_WEBHOOK_MAX_TOTAL` (default 50). The store is
  `$AGENT_ENV_HOME/events/webhooks.json`, atomic under the events lock and
  capped at 256 KiB. The background worker is stopped with the app; no timer
  remains after shutdown.

### Regression webhook recipe (R526)

`observability.regression.opened` is a normal Events type (`delivery: ["poll", "stream"]`,
webhook-capable with `AGENT_ENV_EVENTS_ENABLED=1` and `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`).
The payload carries `taskId`, `recommendationId`, `trigger` (`error_rate`,
`pattern_recurrence` or `p95_latency`), `triggers`, `surfaceDigest`,
`surfaceChangedSinceAccept`, `errorRate`, `baselineErrorRate` and `link` to
`/api/observability/tasks/:id/report?format=json`. Filters: `taskId` and `trigger`
(comma-separated triggers accepted). Example subscription:

```json
{
  "method": "events/subscribe",
  "params": {
    "name": "observability.regression.opened",
    "url": "https://ops.example.test/hooks/regressions",
    "arguments": { "trigger": "error_rate,p95_latency" },
    "ttlMs": 86400000
  }
}
```

The existing Standard Webhooks signing (`webhook-id`, `webhook-timestamp`,
`webhook-signature`), retries, delivery log (`events/deliveries`) and replay
(`events/replay`) apply unchanged; no new secret or delivery path is needed.

### SLA breach webhook recipe (R527)

`observability.sla.breached` fires once per regression cycle when an open
regressed task passes its 60-minute queue SLA target without resolution. The
payload carries `taskId`, `subject`, `subjectType`, `group`, `trigger`,
`regressedAt`, `dueAt`, `ageMinutes`, `targetMinutes`, `assignee`, `team`,
`onCall` and `link` (`/api/observability/tasks/:id/report`). Filters: `taskId`
and `trigger`. It uses the same poll, stream, webhook signing/retry, delivery
log and replay path as every other event:

```json
{
  "method": "events/subscribe",
  "params": {
    "name": "observability.sla.breached",
    "url": "https://ops.example.test/hooks/sla",
    "arguments": { "trigger": "error_rate,p95_latency" },
    "ttlMs": 86400000
  }
}
```

The SLA watch also records a `reminded` history entry once after a snooze
expires (no duplicate while the task stays open) and emits the same task
transition to OTel logs. `POST /api/observability/sla/evaluate` runs the same
check on demand (admin operator only).

### R528 catalog diff, second-level SLA and daily digest webhooks

Three more typed events use the same poll, stream, webhook signing/retry,
delivery log and replay path (event type count is 19):

- `skills.sync.diff`: fires after an automatic or manual skill refresh when
  skills were added, removed or changed against the previous cached catalog.
  The first sync is a baseline and does not emit. Payload: `runId`, `trigger`,
  `sourceId`, `sourceKind`, `sourceLabel`, `baseline`, `added`, `removed`,
  `changed`, plus `addedSkills`, `removedSkills`, `changedSkills` (at most 10
  names in the event; at most 50 in the sync run). Filters: `sourceId` and
  `change` (`added` | `removed` | `changed`; matches when that count is > 0).
- `observability.sla.escalated`: fires once per regression cycle after
  `AGENT_ENV_SLA_SECOND_LEVEL_MINUTES` past an SLA breach while the task is
  still open. Payload: `taskId`, `subject`, `subjectType`, `group`, `trigger`,
  `level` (2), `target`, `escalationTarget`, `secondLevelTarget`, `routedBy`
  (`team` | `on-call` | `default` | `fallback`), `ageMinutes`,
  `secondLevelMinutes`, `assignee`, `team`, `onCall`, `link`. Filters:
  `taskId` and `trigger`.
- `observability.sla.digest`: fires at most once per UTC day at
  `AGENT_ENV_SLA_DIGEST_HOUR_UTC` when at least one open regression exists.
  Payload: `date`, `generatedAt`, `targetMinutes`, `openRegressions`,
  `breached`, `secondLevel`, and `groups` (at most 10 in the event), each with
  route targets, `team`, `onCall`, `routedBy`, counts and oldest age. Filters:
  `date` and `team`.

Example subscription for catalog changes:

```json
{
  "method": "events/subscribe",
  "params": {
    "name": "skills.sync.diff",
    "url": "https://ops.example.test/hooks/skills",
    "arguments": { "change": "added" },
    "ttlMs": 86400000
  }
}
```

### Draft ChatGPT contract (R184, L2 round 20)

With `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`, `events/subscribe` also accepts the
draft ChatGPT/OpenAI MCP Events shape:

```json
{
  "name": "feedback.created",
  "arguments": { "type": "bug" },
  "cursor": null,
  "ttlMs": 30000,
  "delivery": {
    "mode": "webhook",
    "url": "https://receiver.example.com/hook",
    "secret": "whsec_<base64>"
  }
}
```

It returns the flat result `{ resultType: "complete", id, refreshBefore,
 cursor, truncated }` and never returns a generated secret. `delivery.secret`
is the client-supplied HMAC key (`whsec_` plus standard base64 of a 24–64 byte
key, per SEP-3415); a bad secret answers `-32602`, and errors never echo the
secret. Repeating `events/subscribe` with the same token, name, canonical
arguments and callback URL refreshes the TTL (`expiresAt`/`refreshBefore`) and
keeps one subscription record; `events/unsubscribe` with `{ name, arguments?,
 delivery: { mode: "webhook", url } }` removes it idempotently. Only the decoded HMAC key digest is
stored in `webhooks.json`. The subscription ID is deterministic: SHA-256 of
`(ownerId, name, canonical(arguments), url)` with a `wsub_` prefix and 32 hex
digits. The same token, name, canonical arguments and URL get the same ID;
repeat subscribe or refresh updates that record, replaces the signing key and
keeps one entry, while another token gets a different ID. `cursor` must be a
cursor returned by this server; omitted or `null` on a new subscription starts
from the latest cursor, and on refresh the stored cursor is kept unless a
cursor is supplied. `truncated` is true when the requested cursor is older than
the retained buffer. `refreshBefore` is 80% of the granted TTL.

Before accepting a draft subscription the server POSTs
`{ "type": "verification", "challenge": "…" }` through the same
`validateWebhookTarget` SSRF guard and limits as deliveries, with a unique
`webhook-id`, `webhook-timestamp`, `webhook-signature` and
`X-MCP-Subscription-Id`. It requires a 2xx answer and the same `challenge` in
the JSON response (constant-time compare). A missing or wrong echo, timeout or
non-2xx answer fails the subscription with `-32015 CallbackEndpointError`, a
safe message and `data.reason` (`challenge_failed` or `timeout`), without the
secret or challenge. Legacy `verify: true` keeps its previous
`webhook.verification` challenge and `-32000` error.

Draft deliveries use body
`{ eventId, name, timestamp, data, cursor }` (no legacy `id`, `type`,
`description` or `subscriptionId` fields) and headers
`X-MCP-Subscription-Id`, `webhook-id` equal to `eventId` (also on retries and
replay), `webhook-timestamp`, `webhook-signature` (Standard Webhooks, signed
with the client key) and optional `webhook-attempt`. Legacy subscriptions keep
their previous body and headers. `events/unsubscribe` accepts `{ id }` or the
draft selector `{ name, arguments?, delivery: { mode: "webhook", url } }`;
selector unsubscribe resolves the owner-scoped deterministic ID, is idempotent
for drafts (a missing record returns `removed: false`), and a selector from
token A never removes token B's record. Every subscription record now carries
`protocol` (`legacy` or `draft`), `refreshBefore` and `truncated`; old
`webhooks.json` entries without these fields read as `legacy`, with
`refreshBefore` defaulting to `expiresAt` and `truncated: false`.

### Delivery log (`events/deliveries`, R97)

Every webhook delivery attempt is logged as one light record: `id`, `seq`,
`subscriptionId`, `eventId`, `eventSeq`, `webhookId`, `attempt`, `replay`,
`timestamp`, `durationMs`, `outcome` (`delivered`, `http_error`,
`network_error`, `timeout`, `ssrf_blocked`, `redirect_refused`,
`response_too_large`, `request_too_large`), `httpStatus` and `error`. The log
never stores the event body or data, the endpoint URL, the secret or request
headers; `ownerId` is kept only for isolation and is not returned.

- Store: `webhook-deliveries.json` (in the events directory), atomic under the
  events lock. TTL is the event buffer TTL (`AGENT_ENV_EVENTS_TTL_MS`, 24 h)
  and the entry cap is the event buffer cap (`AGENT_ENV_EVENTS_MAX_ENTRIES`,
  500).
- `events/deliveries { subscriptionId?, cursor?, limit?, outcome? }` returns
  `{ resultType: "complete", deliveries, summary, cursor, hasMore, truncated }`.
  `cursor` is opaque (omit it to start from the oldest retained attempt);
  `limit` is 1–100 (default 50); `outcome` filters by result, with `delivered`
  and `failed` aliases (`result` is accepted as the older alias). The
  subscription must belong to the caller; the operator sees all. A removed
  subscription keeps its log until the log TTL, and only its owner or the
  operator can read it.
- `summary` is computed from the same filtered set as the query
  (`subscriptionId`, `outcome`, and the `cursor` range), before `limit`
  pagination: `{ attempts, delivered, failed, byResult }`. `byResult` maps
  every outcome present in the set to its count. Empty matches give
  `{ attempts: 0, delivered: 0, failed: 0, byResult: {} }`; replay attempts
  and TTL pruning use the same log, and another token never sees a foreign
  subscription's summary. `GET /api/events/deliveries` passes the same caller
  access (R186), so its `deliveries`, `summary`, `cursor` and `hasMore` count
  only the caller's visible rows; an admin session sees all.
- The method is disabled with the rest of webhooks and answers `-32000` with
  a hint.

### Replay (`events/replay`, R97)

`events/replay { subscriptionId, webhookId?, cursor?, limit? }` resends the
event behind one original `webhook-id` from the delivery log, or a range of
events after an event cursor (up to 10 per call, same type/filter as the
subscription). Only the subscription owner or the operator can replay. Each
replay uses a new `webhook-id` (`msg_replay_…`) and a fresh Standard Webhooks
signature, the same light body, and the same retry, timeout, SSRF and
per-subscription queue limits as normal delivery. The subscription event
cursor is not changed. Each attempt is logged with `replay: true` and the new
`webhook-id`. The per-token rate limit is
`AGENT_ENV_EVENTS_WEBHOOK_REPLAY_PER_MINUTE` (default 10 events per minute);
over the limit answers `-32000`. Replay is disabled with the rest of webhooks.

### `notifications/events/list_changed` (R97)

Open `events/stream` subscriptions (SSE or stdio) receive
`notifications/events/list_changed` for the **same token** when a webhook
subscription is created (`reason: "created"`), expires by TTL
(`reason: "expired"`) or is removed (`reason: "deleted"`). The frame has the
same shape as the other event notifications:
`{ reason, subscriptionId, name, cursor, _meta: { "io.modelcontextprotocol/subscriptionId": "sub_…" } }`.
It carries no event body, URL or secret. Another token's stream never receives
it. The notification needs the webhook switch only for the subscription
change itself; streams keep working when webhooks are disabled.

### Local CLI (R100)

`agent-env-mcp events deliveries` (console stdio CLI:
`npx tsx agent-env-mcp-server/src/index.ts events deliveries ...`) reads the
same log and applies the same filters as `events/deliveries`:

```
events deliveries [--subscriptionId <id>] [--outcome <outcome|delivered|failed>]
                  [--limit <n>] [--cursor <cursor>]
```

Flags: `--subscriptionId` (aliases `--subscription-id`, `--subscription`) is
optional; `--outcome` (alias `--result`) is optional; `--limit` is 1–100;
`--cursor` continues a page. It prints the same JSON shape as the MCP method
(`resultType: "complete"`, `deliveries`, `summary`, `cursor`, `hasMore`,
`truncated`). The CLI reads `AGENT_ENV_HOME` (same as the store) and honours
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`; without the switch it exits non-zero
with the same hint. No event content, URL, secret or headers are stored or
printed.

## Event types and real sources

Every type is fed by an existing server mechanism. No source is invented, and
nothing changes Tasks or the automation scheduler.

| Type | Source in the server | Data (triage only) |
| --- | --- | --- |
| `feedback.created` | `submit_feedback` accepted a report | `feedbackId`, `feedbackType`, optional `tool` |
| `task.finished` | a durable task reaches `completed`, `failed` or `cancelled` (including recovery after restart) | `taskId`, `tool`, `status` |
| `artifact.created` | a new artifact is stored by R86 large-result handling | `artifactId`, `tool`, `totalBytes` |
| `artifact.deleted` | `artifact_delete` removes an artifact | `artifactId` |
| `file.changed` | a watched workspace or sandbox file changes between two polls with the same `path` and `scope`; `created`, `modified` or `deleted` | `path`, `scope`, `change`, `sizeBytes`, `sha256Prefix` |
| `skill.promoted` | the skill gate promotes a skill | `slug` |
| `budget.warning` | a token crosses its per-token budget warning percentage (once per window; R223) | `tokenRef`, `period`, `threshold`, `state`, usage/limits, `detail`, `forecast` |
| `budget.exceeded` | a token reaches its per-token budget limit (once per window; R223) | same as `budget.warning` with `threshold: "exceeded"` |
| `slo.warning` | product SLO alert changes, worst severity warning (one aggregated event; R223) | `windowDays`, `changed`, `severity`, `codes`, `metrics`, `details`, `active`, `detail` |
| `slo.critical` | product SLO alert changes with a new/changed critical alert (R223) | same as `slo.warning` with `severity: "critical"` |
| `tool.alert` | the 300 s scheduler evaluator sees a per-tool anomaly rule fire (`p99_regression`, `payload_growth`, `timeout_surge`, `tool_call_spike`, `error_rate_surge`, `latency_regression`) outside its cooldown or with a higher severity (R610) | `tool`, `rule`, `severity`, `windowMinutes`, `recent`, `baseline`, `ratio`, `threshold`, `firedAt` |
| `tool.alert.resolved` | a previously active per-tool rule no longer crosses its threshold (once per incident; R610) | `tool`, `rule`, `since`, `resolvedAt` |
| `approval.requested` | an irreversible action asks for out-of-band operator approval (R402) | `approvalId`, `tool`, `status: "pending"`, `requestedBy`, `expiresAt` |
| `approval.decided` | an operator approves or rejects an out-of-band request (R402) | `approvalId`, `tool`, `status` (`approved` or `rejected`), `decidedAt` |

`file.changed` needs no new tool: poll it with `arguments: { path, scope }`.
The first poll (`cursor: null`) stores a hash baseline per token and returns no
event; a later poll compares the current file and records one event when the
file exists, changed or disappeared. The file content never enters the event;
read it with `fs_read`. A path outside the workspace or sandbox and a symlink
are refused. The baseline is keyed by token, so two tokens watch independently.

Per-tool alerts come from `analyzeTraceAnomalies` (recent 15 min vs baseline 105 min)
through `evaluateToolAlertChanges` in `console/agent-env-mcp-server/src/lib/tool-alert-evaluator.ts`,
called from the existing 300 s product report timer. State is kept in
`$AGENT_ENV_HOME/tool-alert-state.json` under a lock, at most 2,000 `(tool, rule)`
entries (inactive entries older than 7 days are dropped). Cooldowns: 15 min for
`timeout_surge` and `error_rate_surge`, 30 min for `p99_regression`,
`tool_call_spike` and `latency_regression`, 60 min for `payload_growth`. A
severity escalation fires immediately; a resolved rule fires one
`tool.alert.resolved`. Events are shared system events (`ownerId: null`) and
use the same signed webhooks, poll and stream subscriptions; subscribe to
`tool.alert` with `arguments: { tool, rule, severity }` to filter.

Events are lightweight by design:

- No secret and no free-form text: every string passes the audit redactor and
  is shortened; forbidden keys (`message`, `intent`, `content`, `text`,
  `secret`, `token`) are dropped from event data. The feedback message and
  intent never enter an event; the full report stays in `feedback.jsonl` and
  the existing feedback view/API. Artifact and file content never enter an
  event; read the full object with `resources/read`, `artifact_read`, `fs_read`
  or `tasks/get`. Approval events carry only the id, tool, status and
  timestamps; arguments, parameters digests, decision notes and secrets never
  enter them. The requester token and operators see an approval event; other
  tokens do not.
- `description` is generated from the type and the safe data fields only.
- Event payloads are untrusted data, like tool results.

## Buffer, TTL and isolation

- Store: `$AGENT_ENV_HOME/events/events.jsonl` — an append-only JSON Lines log
  under the server data directory, one `EventRecord` per line — plus
  `events.meta.json` for the monotonic next sequence and retention drop totals;
  `watches.json` holds file baselines. Writes are serialized with the events
  lock and retained lines are compacted atomically only when retention drops
  old events.
- Retention is capped by both count and bytes: 24 h TTL default
  (`AGENT_ENV_EVENTS_TTL_MS`), 500 entries (`AGENT_ENV_EVENTS_MAX_ENTRIES`) and
  512 KiB (`AGENT_ENV_EVENTS_MAX_BYTES`). The oldest events are dropped first;
  `events/poll` reports what was dropped and states a gap for an old cursor.
  Sequence numbers keep rising across restart, so a saved cursor detects a
  missed window instead of silently restarting at 1.
- The same `AGENT_ENV_EVENTS_ENABLED=1` switch gates storage: with the flag off
  Events is not registered and no events files or directory are written at all
  (the store keeps only an in-memory fallback for internal callers).
- Crash and damage cases degrade honestly: a half-written last line is
  skipped, valid lines before it are kept, and new events still append; a
  corrupt file produces a warning and a stated gap without crashing the server;
  a read-only data directory leaves retained events readable, refuses new
  writes with a warning and gap, and never fails another tool; two server
  processes share the append lock and keep one monotonic sequence with no lost
  events. Warning text never contains record content, secrets or note values.
- Event payloads stay bounded and safe: `memory.changed` carries only
  `profile`, `key` and `action` (no note value; `note`, `value`, `message`,
  `intent`, `content`, `text`, `secret` and `token` keys are stripped from event
  data). No secret or note content is written to the store.
- Ownership: each event records the caller token id (`ownerId`). A token sees
  its own events and shared system events (`ownerId: null`, e.g.
  `skill.promoted`); the operator (admin token) sees all. Another token never
  receives a private event in `events/poll`, even with a saved cursor or
  `since`. File baselines are per token too.
- `feedback.created` and artifact events belong to the token that made them;
  a task event belongs to the task's token (`tokenId`), or is shared when the
  task has no token.

## Delivery modes

SEP-3415 defines three delivery modes: poll (`events/poll`), push
(`events/stream`) and webhook (`events/subscribe`). R89 implemented poll and
R92 adds push; R94 adds opt-in webhook. Every type advertises
`delivery: ["poll", "stream"]`, plus `"webhook"` only while the webhook
switch is on.

- **Poll is complete**: durable buffer, cursor across restarts, `since`,
  pagination, `hasMore`, `truncated`, `nextPollMs`, filters and token
  isolation.
- **Push is live**: SSE/stdio notifications, backlog replay from cursor or
  `Last-Event-ID`, heartbeat, TTL end, per-token stream limit and cleanup on
  disconnect.
- **Webhook is opt-in** (R94): `events/subscribe` signs deliveries with
  Standard Webhooks, retries with backoff, validates the URL and DNS before
  every attempt and refuses private/loopback/link-local/metadata targets and
  redirects. It is off by default: without
  `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1` the webhook methods answer `-32000`
  with a hint and no `delivery` list includes `webhook`.
- There is no double delivery to a client that waits on `tasks/get`: an event
  is triage only; the full task result still comes from `tasks/get`.

## Host Events coverage (R407)

Host-side Events support is kept in [host-matrix.md](host-matrix.md) and the
dated harness addendum in [host-capabilities.md](host-capabilities.md). Claude
Code 2.1.349+ adds MCP event subscriptions as an opt-in public beta
(`CLAUDE_CODE_EXPERIMENTAL_MCP_EVENTS=1`, 2026-07-28 HTTP/stdio only, not
claude.ai connectors); it stays off by default and does not change this
server's Events extension, the event types, the 400 tools in 53 groups or the
five-tool gateway. Host-side Events rows stay in `host-matrix.md`: Inspector
2.20.0, Postman 12.39.0+ and OpenCode support Events; OpenClaw supports
webhook delivery only; VS Code, Cursor, Codex, Goose, Claude Desktop, Copilot
CLI and the other tracked hosts have no dated Events support.

## Tests

`console/tests/events-extension.test.ts` checks:

- approval events (R402) are covered in `console/tests/execution-security.test.ts`:
  `approval.requested` and `approval.decided` come from a real OOB request and
  decision, carry no arguments, digest, note or secret, and stay hidden from
  another token;
- R406 end-to-end approval delivery in the same Events suite: real OOB
  `approval.requested` and `approval.decided` events arrive as live
  `events/stream` frames and signed webhook deliveries, filtered by `tool` and
  `status` (approved and rejected); approval-only subscribers get no feedback
  or other event types, and a filter that matches nothing gets no frame and no
  webhook; stream `data` and webhook bodies have only the approval schema
  fields; a canary in the deleted memory key/value and in the decision note
  never appears in a stream frame or webhook body; approval stream reconnect
  resumes backlog then live via `cursor` and `Last-Event-ID`; an unread slow
  stream cannot block a healthy stream, and reconnecting past the trimmed
  buffer reports `truncated: true` with only the retained tail and later live
  events; a receiver that answers 410 ends in one failed subscription state
  with `lastError: "HTTP 410"` and three logged `http_error` attempts while the
  healthy approval subscription still receives the signed event;

- `server/discover` and `/server-card` advertise the extension; gateway five
  tools, full 400 tools, no `events/*` in `tools/list`;
- `events/list` returns the twelve types with schemas, `delivery: ["poll", "stream"]`
  and paginated pages; the extension capability and `/server-card` advertise
  both delivery modes and `events/stream`;
- `feedback.created` from a real `submit_feedback` call: event fields, type
  filter, `since`, cursor and pagination; the message and secret never appear;
- `artifact.created` and `artifact.deleted` from real R86 store operations;
- `task.finished` from a real task completion;
- `file.changed` from a modified watched file: baseline, change, no duplicate,
  no file content, path escape refused;
- `skill.promoted` from a real skill-gate promotion;
- isolation between two tokens for feedback, artifact and file watches, and
  shared system events in the store;
- `events/stream`: live event after a real source call, `arguments` type
  filter, no message/secret/content in frames, token isolation, resume from
  `cursor` and from `Last-Event-ID` (backlog then live), heartbeat, TTL
  `notifications/events/end` and stream close, per-token limit and cleanup
  after disconnect, `file.changed` live change, and `events/poll` still works;
- `events/subscribe`: disabled by default with a clear error and no `webhook`
  delivery; one-time secret not stored in plaintext; verified Standard
  Webhooks signature at a local receiver; `arguments` type filter; no message
  or secret in the body; retry after a 500 with attempt 2 and a valid
  signature; verification challenge; redirect refused and target host not
  contacted; `http`, localhost, private, link-local, metadata and IPv6 loopback
  URLs refused; per-token limit, TTL expiry, token isolation, subscription
  removal on token revoke, owner-scoped unsubscribe, and operator visibility;
  `isPrivateAddress` unit checks; no new tools (382/52);
- R97: delivery log without body/URL/secret/headers, cursor, limit, result
  filter, foreign-token isolation, TTL expiry and entry cap; replay by
  `webhook-id` and by cursor with a new `webhook-id` and a receiver-verified
  signature, replay log entries, rate limit and isolation; disabled-method
  errors; `notifications/events/list_changed` for created, expired and deleted
  on the owning token's stream only, without URL or secret;
- R100: delivery `summary` from the same filtered set (no filters, filtered
  outcome, after replay, empty filters, token isolation, operator, TTL) and
  the `events deliveries` CLI with `--outcome`/`--subscriptionId`/`--limit`
  matching the MCP result and summary;
- store unit checks: TTL, entry cap, truncation cursor, redaction and dropped
  forbidden fields. The test removes its temporary home and unit directory.

No browser or long-running server is left behind by the test.

## What stays for later

- `notifications/events/list_changed` for the event type catalogue if it
  changes (R97 covers webhook subscription changes).
- More sources only when their store exists and can emit a safe triage record.


### R529 effectiveness decline event

The event type count is 20 in R529. `observability.effectiveness.decline` fires at
most once per UTC day when the 30-day recommendation effectiveness alert is
active (`sustained_decline`: last 7 days vs previous 7 days, at least 5
recommendations each, at least a 15 point drop and at least 3 consecutive
declining days). It uses the same poll, stream, webhook signing/retry,
delivery log and replay path as the other 19 types.

Payload: `date`, `reason` (`sustained_decline`), `recentEffectiveRatePct`,
`previousEffectiveRatePct`, `dropPct`, `consecutiveDecliningDays`,
`recentRecommendations`, `previousRecommendations`, `detail`. Filters: `date`
and `reason`. `GET /api/observability/effectiveness/alerts` returns the bounded
history (up to 50 entries, operator only).

### R531 osiris task stalled event

The event type count is 21. `observability.osiris.task.stalled` fires when an
accepted or resolved `osiris_*` task has no verification for longer than
`AGENT_ENV_OSIRIS_STALL_MS` (default 24 h, clamp 1 s–30 days). At most one event
per task, status and UTC day is recorded; bounded history is stored in
`$AGENT_ENV_HOME/osiris-stall-alerts.json`. Payload: `date`, `taskId`,
`recommendationId`, `kind`, `subject`, `status`, `ageMinutes`,
`stalledForMinutes`, `thresholdMinutes`, `link`. Filters: `taskId`, `status`,
`date`. The SLA watch returns `osirisStalled` (`detected`, `emitted`,
`thresholdMinutes`, `taskIds`).

### R532 osiris stall escalation payload

`observability.osiris.task.stalled` data also carries `alertKind` (`initial`, `reminder` or `level2`), `level` (1 or 2) and, for level 2, `level2Minutes` and `secondLevelTarget`. The event name and filters (`taskId`, `status`, `date`) stay unchanged; delivery reminders go through the SLA channel events `osiris_stalled`, `osiris_stalled_reminder` and `osiris_stalled_level2`.

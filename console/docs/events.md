# Events (R89)

R89 closes gap L2 from the round 11 research
(`docs/research/round11-2026-12.md`): the server records lightweight events and
an agent can resume from a cursor instead of polling a status tool in a loop.
The contract follows the MCP Events extension (SEP-3415,
`io.modelcontextprotocol/events`).

## Discovery and methods

`server/discover`, `/server-card` and `initialize` advertise
`io.modelcontextprotocol/events`. The extension adds two MCP methods, never
tools: the tool catalogue stays at 378 tools in 52 groups, gateway five tools
and 2,443 measured schema tokens, and the `tools/list` snapshot is unchanged.
The methods require the 2026-07-28 revision.

`events/list` lists the event **types** (the SEP-3415 contract):
`{ cursor?, limit? }` returns `resultType: "complete"`, `events[]` and
`nextCursor` for pagination. Every type has `name`, `title`, `description`,
`delivery`, `inputSchema` (the subscription arguments) and `payloadSchema`.
The result also carries `deliveryModes: ["poll"]`, `bufferTtlMs` and
`maxEvents` (the buffer entry cap).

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
  "nextPollMs": 5000
}
```

- `name` is the type filter: one event type per poll, as in SEP-3415.
- `cursor: null` (or omitted without `since`) starts from now: no old events
  are returned and the fresh cursor is safe to save. `cursor` from the last
  result resumes without a gap; every event repeats its `cursor`.
- `since` (ISO 8601) replays the retained buffer from that time. With `since`
  the poll works without a saved cursor; with both, both filters apply.
- `arguments` applies the type's filters: `type` and `tool` for
  `feedback.created`; `tool` and `status` for `task.finished`; `tool` for
  artifacts; `path` and `scope` for `file.changed`.
- `maxEvents` (default 20, at most 100) paginates. `hasMore: true` means poll
  again immediately with the returned cursor (`nextPollMs: 0`).
- `truncated: true` means the saved cursor is older than the retained buffer
  window: some events were skipped. It is a normal result, not an error.
- An unknown type or a malformed cursor/since answers `-32602` with a hint.
- The HTTP request sets `Mcp-Name` to `name`, as SEP-3415 asks for `events/poll`.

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

`file.changed` needs no new tool: poll it with `arguments: { path, scope }`.
The first poll (`cursor: null`) stores a hash baseline per token and returns no
event; a later poll compares the current file and records one event when the
file exists, changed or disappeared. The file content never enters the event;
read it with `fs_read`. A path outside the workspace or sandbox and a symlink
are refused. The baseline is keyed by token, so two tokens watch independently.

Events are lightweight by design:

- No secret and no free-form text: every string passes the audit redactor and
  is shortened; forbidden keys (`message`, `intent`, `content`, `text`,
  `secret`, `token`) are dropped from event data. The feedback message and
  intent never enter an event; the full report stays in `feedback.jsonl` and
  the existing feedback view/API. Artifact and file content never enter an
  event; read the full object with `resources/read`, `artifact_read`, `fs_read`
  or `tasks/get`.
- `description` is generated from the type and the safe data fields only.
- Event payloads are untrusted data, like tool results.

## Buffer, TTL and isolation

- Store: `$AGENT_ENV_HOME/events/events.json` (events and monotonic sequence)
  and `watches.json` (file baselines), written atomically under a lock.
- Buffer TTL: 24 h default, `AGENT_ENV_EVENTS_TTL_MS`. Entry cap: 500,
  `AGENT_ENV_EVENTS_MAX_ENTRIES`. Byte cap: 512 KiB,
  `AGENT_ENV_EVENTS_MAX_BYTES`. Expired events are pruned on every operation;
  the oldest are trimmed first. Sequence numbers keep rising, so an old cursor
  is detected and answers `truncated: true`.
- Ownership: each event records the caller token id (`ownerId`). A token sees
  its own events and shared system events (`ownerId: null`, e.g.
  `skill.promoted`); the operator (admin token) sees all. Another token never
  receives a private event in `events/poll`, even with a saved cursor or
  `since`. File baselines are per token too.
- `feedback.created` and artifact events belong to the token that made them;
  a task event belongs to the task's token (`tokenId`), or is shared when the
  task has no token.

## Delivery modes and why poll only

SEP-3415 defines three delivery modes: poll (`events/poll`), push
(`events/stream`) and webhook (`events/subscribe`). This round implements
**poll only** and advertises `delivery: ["poll"]` for every type.

- **Poll is complete**: durable buffer, cursor across restarts, `since`,
  pagination, `hasMore`, `truncated`, `nextPollMs`, filters and token
  isolation.
- **Push and webhook are deferred**, as the research orders them
  (poll → push → webhook). There is no half-working stream or webhook:
  webhook needs a full SSRF test, Standard Webhooks HMAC signature, retry with
  backoff, body size limit, HTTPS-only callback, TTL refresh and endpoint
  verification; those are not enabled here. No `AGENT_ENV_EVENTS_WEBHOOK_*`
  switch exists yet, so the default is off by having no webhook path. The next
  step is push over Streamable HTTP SSE/stdio, then opt-in webhook behind
  `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1` after those checks.
- There is no double delivery to a client that waits on `tasks/get`: an event
  is triage only; the full task result still comes from `tasks/get`.

## Tests

`console/tests/events-extension.test.ts` checks:

- `server/discover` and `/server-card` advertise the extension; gateway five
  tools, full 378 tools, no `events/*` in `tools/list`;
- `events/list` returns the six types with schemas, `delivery: ["poll"]` and
  paginated pages;
- `feedback.created` from a real `submit_feedback` call: event fields, type
  filter, `since`, cursor and pagination; the message and secret never appear;
- `artifact.created` and `artifact.deleted` from real R86 store operations;
- `task.finished` from a real task completion;
- `file.changed` from a modified watched file: baseline, change, no duplicate,
  no file content, path escape refused;
- `skill.promoted` from a real skill-gate promotion;
- isolation between two tokens for feedback, artifact and file watches, and
  shared system events in the store;
- store unit checks: TTL, entry cap, truncation cursor, redaction and dropped
  forbidden fields. The test removes its temporary home and unit directory.

No browser or long-running server is left behind by the test.

## What stays for later

- Push mode (`events/stream`) and webhook (`events/subscribe`) with HMAC,
  retries and SSRF checks, default off.
- `notifications/events/list_changed` if the event type catalogue changes.
- More sources only when their store exists and can emit a safe triage record.

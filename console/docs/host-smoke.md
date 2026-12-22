# Host smoke: real MCP SDK client over Streamable HTTP (R93, R96, R103)

`tests/host-smoke.test.ts` is the "real MCP client" gate. It starts the console
server on a loopback port with an isolated `AGENT_ENV_HOME` and temporary
tokens, connects with the official SDK client already in this repository
(`@modelcontextprotocol/client`, `StreamableHTTPClientTransport`) over
Streamable HTTP, and checks the new protocol surfaces together with the
protocol. Unit tests that call `fetch` directly cannot catch a mismatch between
the server and the real client.

## What it checks

1. **`initialize`** with a legacy-era SDK client: `serverInfo.name` is
   `io.github.LukaszZAtos/agent-env`, `resources` is declared, and
   `io.modelcontextprotocol/skills` and `io.modelcontextprotocol/events` are
   advertised.
2. **`server/discover`** with a modern-era SDK client (`2026-07-28`):
   `serverInfo` identity, declared `resources`, both extension identifiers, and
   the Events capability with `delivery: ["poll", "stream"]` and methods
   `events/list`, `events/poll`, `events/stream`. Webhook (`events/subscribe`)
   stays off by default and is not advertised (R94). The Server Card
   `remotes[0].extensionsInfo` must equal the live `server/discover`
   capabilities.
3. **Skills (R83)**: `skills/list` publishes promoted skills and repository
   playbooks only (`candidate`, `demoted` and secret-bearing skills are absent);
   `skills/get` returns the same entry as `skills/list` and refuses a candidate;
   `resources/read` on the skill URI matches the manifest `sha256:` digest and
   byte size.
4. **Events list (R89, R92, R94)**: `events/list` returns the ten event types,
   each with `delivery: ["poll", "stream"]`, `inputSchema` and `payloadSchema`;
   `deliveryModes` is `["poll", "stream"]`; `bufferTtlMs` and `maxEvents` are
   positive; `limit` plus `nextCursor` pages through every type once; an invalid
   cursor is refused.
5. **Large results (R86)**: `fs_read` of a file over the inline limit returns a
   `resource_link` (`agentenv://artifacts/<id>/content`) and an envelope with
   `complete: false`; `resources/read` through the client fetches the full text,
   and its byte size and `sha256` match the envelope and link; the secret is
   redacted and both ends of the file are present.
6. **Small result**: a small `fs_read` has one text block, no `resource_link`,
   and the original `structuredContent` fields.
7. **Poll delivery and type filter (R89, R92)**: `events/poll` with saved
   cursors receives a real `artifact.created` event from the large read and a
   real `feedback.created` event from `submit_feedback`, with no artifact
   content, feedback message or secret; `hasMore`, `truncated` and `nextPollMs`
   are present. `arguments.type = "bug"` includes the bug report while
   `arguments.type = "performance"` excludes it.
8. **Token isolation (R89, R92)**: two additional agent tokens A and B are
   minted through claim and token endpoints. Token A creates a large result
   with a `resource_link` and a feedback report. Token B is refused on
   `resources/read` of A's artifact URI and the refusal contains no artifact
   content or secret; A still reads its own artifact with matching size and
   `sha256`. A sees its artifact and feedback events in `events/poll`; B does
   not see them with a saved cursor or `since`, and B's `events/list` returns
   only the type catalogue with no occurrence ids or secrets.
9. **Push stream, live event, heartbeat and isolation (R92)**: with
   `AGENT_ENV_EVENTS_HEARTBEAT_MS=100`, `events/stream` through the SDK first
   delivers `notifications/events/active` (`cursor`, `truncated: false`,
   `heartbeatMs: 100`, subscription id), then a lightweight
   `notifications/events/event` after `submit_feedback` with no message, content
   or secret and the same subscription id, then `notifications/events/heartbeat`
   with the same subscription id. `arguments.type = "bug"` filters out a
   `performance` report. A second stream opened by token B receives none of
   token A's events.
10. **Push stream TTL (R92)**: with `AGENT_ENV_EVENTS_STREAM_TTL_MS=350`, the
    stream ends with `notifications/events/end` (`reason: "ttl"`, cursor,
    subscription id) and the SDK request resolves with `reason: "ttl"` and a
    cursor. The SDK validates and removes the wire `resultType` before handing
    the result to the caller.
11. **Push stream resume (R92)**: resuming from `cursor` and from the
    `Last-Event-ID` header (on a dedicated modern client) replays the backlog
    event once, then delivers a new live event once; event ids are unique and
    there are no duplicates.
12. **Push stream limit and release (R92)**: three concurrent streams for token
    A open with distinct subscription ids; a fourth is refused with JSON-RPC
    error `-32000` and a message with `limit 3` (the default
    `AGENT_ENV_EVENTS_MAX_STREAMS_PER_TOKEN`). After all three connections close
    and the server releases the slots, a new stream opens again.
13. **Other real event sources (R103)**: each source produces a light event
    read through `events/poll`:
    - `file.changed`: a baseline poll with `cursor: null` and
      `arguments: { path, scope }`, then a workspace file write, then the next
      poll returns `modified` with `path`, `scope`, `sizeBytes` and
      `sha256Prefix`, and no file content or secret;
    - `artifact.deleted`: the real `artifact_delete` tool removes the R86
      artifact and the poll returns its id, with no artifact content or
      secret;
    - `task.finished`: a real `TaskJobStore` completion hook adds the task id,
      `tool: "sandbox_exec"` and `status: "completed"`, with no task result,
      message or secret;
    - `skill.promoted`: a real `SkillGateService` candidate and five successful
      trace events promote the skill, and the event data is only `{ slug }`
      with no secret.
14. **Webhooks enabled (R103, R94/R97)**: with
    `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`,
    `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP=1`,
    `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE=1` and short poll/backoff values,
    `server/discover`, the Server Card and `events/list` advertise
    `delivery: ["poll", "stream", "webhook"]` and the five webhook methods.
    A loopback HTTP receiver gets `events/subscribe` output: the response
    carries a `whsec_…` secret once, later `events/subscriptions` calls do not
    return it, and token B sees no token A subscriptions. After
    `submit_feedback`, the receiver verifies the Standard Webhooks signature
    (`webhook-id` = `msg_<subscriptionId>_…`, numeric `webhook-timestamp`,
    HMAC-SHA256 `v1,…` `webhook-signature`) and the light body with no
    message or secret. `events/deliveries` has the matching `delivered` entry
    (HTTP 200, attempt 1, `replay: false`) without content, URL, secret,
    headers or body/data. `events/replay` by `webhook-id` sends a new
    `msg_replay_…` id with a valid signature and the same light body, and the
    log has an entry with `replay: true`. `notifications/events/list_changed`
    arrives in token A's `events/stream` for `created` and `deleted`
    (subscription id, name, cursor, stream subscription id, no URL or secret),
    while token B's stream gets none. `events/unsubscribe` sends `deleted` and
    stops later deliveries.
15. **Webhooks disabled again (R103)**: after the switch is cleared,
    `events/subscribe` is refused with JSON-RPC error `-32000` and a hint with
    `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`; `server/discover`, the Server Card and
    `events/list` carry `delivery: ["poll", "stream"]` and no webhook methods.
16. **Discovery documents**: `GET /server-card`,
    `GET /.well-known/ai-catalog.json` and `GET /.well-known/agent-feedback`
    return 200 with their media type, an ETag and 304 for a matching
    `If-None-Match`, and 406 JSON `not_acceptable` for `Accept: text/html`.
17. **No token**: `POST /mcp` without `Authorization` returns 401 with a Bearer
    challenge and a readable JSON error that contains no token, session token,
    `AGENT_ENV_HOME` path, secret or stack trace.

## R93 finding and fix

The real-client smoke passed all client and protocol checks. It found one gap
in the public discovery contract: `/.well-known/agent-feedback` used the
legacy plain well-known helper, so it had no `ETag`/304 and answered 200 to
`Accept: text/html` instead of 406. In `console/server.ts` the route now uses
the same discovery-document path as the Server Card and AI Catalog, with
`application/json` as its media type (from
`AGENT_FEEDBACK_MEDIA_TYPE` in `src/server/well-known.ts`). It now sends
`Vary: Accept`, CORS and cache headers, an `ETag`, 304 on a matching
`If-None-Match`, and 406 JSON `not_acceptable` on an incompatible `Accept`. The
document shape, `spec_version`, `tool` and `endpoint` are unchanged. The
finding is also pinned in `tests/feedback.test.ts`.

## R96 finding and fix

R96 extended the same smoke with the R92 stream, token isolation and
`events/list` surfaces against the current `main` (which also has R94 webhook
default-off and R95 feedback counters). Every added scenario passed through the
real SDK client; no server change was needed. The smoke now guards the stream
limit release, `cursor` and `Last-Event-ID` resume, heartbeat/TTL environment
shortening, event privacy and cross-token isolation, and webhook not being
advertised while disabled.

## R103 finding and fix

R103 added the remaining real event sources and the webhook happy path through
the real SDK client. All added scenarios passed on the first run against the
current `main` (with R94/R97 webhooks, R100 delivery summary/CLI filters and the
other merged work); no server change was needed and
`agent-env-mcp-server/src/lib/events-extension.ts` was not edited. File changes
are made in the isolated workspace, task and skill events use the real server
store hooks, artifact deletion uses the real `artifact_delete` tool, and every
event, subscription, delivery log, replay and list_changed frame is read
through the SDK client. Webhook environment values are set per scenario and
restored in `finally`; the local HTTP receiver and streams are also closed in
`finally`.

## Where it runs

- Locally from `console/`: `npx tsx tests/host-smoke.test.ts` (also part of
  `npm test`, at the end of the chain).
- CI: the `console` job, named **Operator console**, in
  `.github/workflows/ci.yml`, step **Run the end-to-end suite** (`npm test`).
  There is no separate heavy job and no extra service or browser.

## Runtime and stability

- Measured locally after R103: about 5.0 seconds inside the smoke, about
  6.2 seconds for the whole `tsx` process (including startup and cleanup); the
  smoke stays under the 10-second target. R96 was about 3.5–5.0 seconds inside
  the smoke and R93 about 1.2–2.2 seconds.
- Flexible port: `app.listen(0, '127.0.0.1')`, so parallel runs do not collide.
- Isolation: fresh `mkdtemp` under the OS temp directory for
  `AGENT_ENV_HOME` and the workspace; tokens are minted through the normal
  claim and token endpoints and are never printed.
- Timeouts: each scenario step has a 15-second timeout; a 90-second watchdog
  exits with failure if the process ever hangs. The watchdog is cleared on
  exit.
- Shortened environment for streams and webhooks: each scenario sets only the
  values it needs (`AGENT_ENV_EVENTS_HEARTBEAT_MS=100`,
  `AGENT_ENV_EVENTS_STREAM_TTL_MS=350` for the TTL stream, explicit
  `maxAgeMs: 5000` for longer streams; webhook scenarios set `ENABLED=1`,
  `ALLOW_HTTP=1`, `ALLOW_PRIVATE=1`, poll/backoff 20 ms and timeout 500 ms) and
  restores the previous values in `finally`.
- Cleanup: every stream is closed by aborting its request in `finally`, the
  local webhook receiver and extra clients/transports are closed in `finally`,
  a leftover subscription is removed best effort in `finally`, and the server
  connections, background stores and temporary home are removed at the end.
- Network and processes: loopback only (including the local webhook receiver),
  no public network, no child process.
- No tools, schemas, ranking, control sets, thresholds or version changed:
  `tools/list` stays 391 tools in 52 groups, the gateway stays at five entries
  and 2,533 measured tokens, and the version stays 0.1.72.

## Not covered by this smoke

- Webhook edge paths: retry after a 500, `verify: true` challenge, SSRF /
  redirect / non-HTTPS URL refusals, subscription limits and TTL expiry,
  `list_changed` on expiry, replay by cursor range and the replay rate limit,
  deliveries summary and CLI filters (R100); they stay in
  `tests/events-extension.test.ts` and the webhook store tests.
- R90/R95/R99 feedback console view filters, counters and the counter scope
  caption; their tests stay in `tests/feedback.test.ts` and
  `tests/feedback-view.test.ts`. R98 site gallery/capability notes and R100 CLI
  remain in their own suites.
- Other SDK languages and transports; this smoke covers the TypeScript SDK
  over Streamable HTTP on loopback only.

## Related documents

- [feedback.md](feedback.md) — Agent Feedback Protocol discovery and storage
- [server-card.md](server-card.md) — Server Card and AI Catalog headers and ETag
- [skills-over-mcp.md](skills-over-mcp.md) — Skills extension manifest and digests
- [events.md](events.md) — Events extension types, cursors, push and webhook
- [large-results.md](large-results.md) — R86 artifact envelope and `resources/read`

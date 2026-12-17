# Host smoke: real MCP SDK client over Streamable HTTP (R93, R96)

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
4. **Events list (R89, R92, R94)**: `events/list` returns the six event types,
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
13. **Discovery documents**: `GET /server-card`,
    `GET /.well-known/ai-catalog.json` and `GET /.well-known/agent-feedback`
    return 200 with their media type, an ETag and 304 for a matching
    `If-None-Match`, and 406 JSON `not_acceptable` for `Accept: text/html`.
14. **No token**: `POST /mcp` without `Authorization` returns 401 with a Bearer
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

## Where it runs

- Locally from `console/`: `npx tsx tests/host-smoke.test.ts` (also part of
  `npm test`, at the end of the chain).
- CI: the `console` job, named **Operator console**, in
  `.github/workflows/ci.yml`, step **Run the end-to-end suite** (`npm test`).
  There is no separate heavy job and no extra service or browser.

## Runtime and stability

- Measured locally after R96: about 3.5–5.0 seconds inside the smoke, about
  4.3–6.4 seconds for the whole `tsx` process (including startup and cleanup);
  under parallel gates the smoke part can reach about 6 seconds. R93 was about
  1.2–2.2 seconds inside the smoke.
- Flexible port: `app.listen(0, '127.0.0.1')`, so parallel runs do not collide.
- Isolation: fresh `mkdtemp` under the OS temp directory for
  `AGENT_ENV_HOME` and the workspace; tokens are minted through the normal
  claim and token endpoints and are never printed.
- Timeouts: each scenario step has a 15-second timeout; a 90-second watchdog
  exits with failure if the process ever hangs. The watchdog is cleared on
  exit.
- Shortened environment for streams: each scenario sets only the values it
  needs (`AGENT_ENV_EVENTS_HEARTBEAT_MS=100`,
  `AGENT_ENV_EVENTS_STREAM_TTL_MS=350` for the TTL stream, explicit
  `maxAgeMs: 5000` for longer streams) and restores the previous values in
  `finally`.
- Cleanup: every stream is closed by aborting its request in `finally`, extra
  clients and transports are closed in `finally`, and the server connections,
  background stores and temporary home are removed at the end.
- Network and processes: loopback only, no public network, no child process.
- No tools, schemas, ranking, control sets, thresholds or version changed:
  `tools/list` stays 378 tools in 52 groups, the gateway stays at five entries
  and 2,443 measured tokens, and the version stays 0.1.72.

## Not covered by this smoke

- R94 webhook delivery when `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`
  (`events/subscribe`, signed delivery, retries, SSRF rules); its tests stay in
  `tests/events-extension.test.ts` and the webhook store tests.
- R90/R95 feedback console view filters and counted API responses; their tests
  stay in `tests/feedback.test.ts` and `tests/feedback-view.test.ts`.
- Stream sources beyond `feedback.created` (`file.changed`, `task.finished`,
  `skill.promoted`, artifact deletion); they are covered by the Events unit
  suite, not repeated here to keep the smoke short.

## Related documents

- [feedback.md](feedback.md) — Agent Feedback Protocol discovery and storage
- [server-card.md](server-card.md) — Server Card and AI Catalog headers and ETag
- [skills-over-mcp.md](skills-over-mcp.md) — Skills extension manifest and digests
- [events.md](events.md) — Events extension types, cursors, push and webhook
- [large-results.md](large-results.md) — R86 artifact envelope and `resources/read`

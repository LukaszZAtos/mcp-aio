# Host smoke: real MCP SDK client over Streamable HTTP (R93)

`tests/host-smoke.test.ts` is the "real MCP client" gate. It starts the console
server on a loopback port with an isolated `AGENT_ENV_HOME` and a temporary
token, connects with the official SDK client already in this repository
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
   `serverInfo` identity, declared `resources`, and both extension identifiers.
   The Server Card `remotes[0].extensionsInfo` must equal the live
   `server/discover` capabilities.
3. **Skills (R83)**: `skills/list` publishes promoted skills and repository
   playbooks only (`candidate`, `demoted` and secret-bearing skills are absent);
   `skills/get` returns the same entry as `skills/list` and refuses a candidate;
   `resources/read` on the skill URI matches the manifest `sha256:` digest and
   byte size.
4. **Events contract (R89 poll, R92 push)**: `events/list` returns the six event
   types with their delivery modes (including poll) and schemas; `events/poll`
   with a fresh cursor returns an empty start cursor.
   `artifact.created` event from the large read and a real `feedback.created`
   event from `submit_feedback`, with no artifact content, feedback message or
   secret in either event.
5. **Large results (R86)**: `fs_read` of a file over the inline limit returns a
   `resource_link` (`agentenv://artifacts/<id>/content`) and an envelope with
   `complete: false`; `resources/read` through the client fetches the full text,
   and its byte size and `sha256` match the envelope and link; the secret is
   redacted and both ends of the file are present.
6. **Small result**: a small `fs_read` has one text block, no `resource_link`,
   and the original `structuredContent` fields.
7. **Event delivery**: `events/poll` with the saved cursors receives a real
   `artifact.created` event from the large read and a real `feedback.created`
   event from `submit_feedback`, with no artifact content, feedback message or
   secret in either event.
8. **Discovery documents**: `GET /server-card`,
   `GET /.well-known/ai-catalog.json` and `GET /.well-known/agent-feedback`
   return 200 with their media type, an ETag and 304 for a matching
   `If-None-Match`, and 406 JSON `not_acceptable` for `Accept: text/html`.
9. **No token**: `POST /mcp` without `Authorization` returns 401 with a Bearer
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

## Where it runs

- Locally from `console/`: `npx tsx tests/host-smoke.test.ts` (also part of
  `npm test`, at the end of the chain).
- CI: the `console` job, named **Operator console**, in
  `.github/workflows/ci.yml`, step **Run the end-to-end suite** (`npm test`).
  There is no separate heavy job and no extra service or browser.

## Runtime and stability

- Measured locally: about 2.2 seconds inside the smoke, about 3.3 seconds for
  the whole `tsx` process (including startup and cleanup).
- Flexible port: `app.listen(0, '127.0.0.1')`, so parallel runs do not collide.
- Isolation: fresh `mkdtemp` under the OS temp directory for
  `AGENT_ENV_HOME` and the workspace; the token is minted through the normal
  claim and token endpoints and is never printed.
- Timeouts: each step has a 15-second timeout; a 90-second watchdog exits with
  failure if the process ever hangs. The watchdog is cleared on exit.
- Cleanup: clients, transports, server connections, background stores and the
  temporary home are closed and removed in `finally`.
- Network and processes: loopback only, no public network, no child process.
- No tools, schemas, ranking, control sets, thresholds or version changed:
  `tools/list` stays 378 tools in 52 groups, the gateway stays at five entries
  and 2,443 measured tokens, and the version stays 0.1.72.

## Related documents

- [feedback.md](feedback.md) — Agent Feedback Protocol discovery and storage
- [server-card.md](server-card.md) — Server Card and AI Catalog headers and ETag
- [skills-over-mcp.md](skills-over-mcp.md) — Skills extension manifest and digests
- [events.md](events.md) — Events extension types, cursors and privacy
- [large-results.md](large-results.md) — R86 artifact envelope and `resources/read`

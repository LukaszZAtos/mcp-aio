# Reliability of tool calls (R8c)

The console runs every tool call through one execution policy in
`console/agent-env-mcp-server/src/lib/resilience.ts`, wired in
`console/agent-env-mcp-server/src/runtime.ts`.

- **Time budget**: 15 s by default (`AGENT_ENV_TOOL_TIMEOUT_MS`), with
  per-tool or per-group overrides in `AGENT_ENV_TOOL_TIMEOUT_OVERRIDES`
  (`web_fetch=5000,web=8000` or JSON). `skill_browse` (60 s) and `skill_import`
  (180 s) have longer built-in budgets because they read whole repositories;
  `tool_dispatch` uses the per-tool budget of its target when that is longer. A timeout returns `TIMEOUT` with a hint.
- **Circuit breaker**: one breaker per external dependency (`web`, `http`,
  `browser`, `deploy`, `bridge`, `mail`). After the failure threshold the
  circuit opens and returns `CIRCUIT_OPEN` with a wait hint; after the cooldown
  one half-open probe is allowed. Success closes the circuit, failure reopens
  it.
- **Retry**: only tools annotated `readOnlyHint: true` or `idempotentHint: true`.
  The attempt limit is `AGENT_ENV_RETRY_MAX_ATTEMPTS`; the delay grows
  exponentially from `AGENT_ENV_RETRY_BASE_MS` and a 429 `Retry-After` is
  respected. Write tools are never retried automatically.
- **Write idempotency**: the `Idempotency-Key` HTTP header deduplicates a write
  per caller, tool and key. The same key and arguments return the first result;
  other arguments with the same key return `IDEMPOTENCY_CONFLICT`. This is a
  console convention, not an MCP standard.
- **Metrics**: trace events carry `meta` (`timeout`, `retries`, `circuitOpened`,
  `idempotentReplay`, ...). `TraceStore.analyze` and
  `GET /api/mcp/resilience` show calls, errors, timeouts, retries, circuit
  opens, circuit blocks and idempotent replays per tool.

## Durable state across restarts and replicas

Breakers and completed idempotency results are stored in
`resilience.json` in the `AGENT_ENV_HOME` directory (the same home as
`resume.json`). The file has `version: 1`, `updatedAt`, `breakers` and
`idempotency`. Every write uses `withLock` on
a lock file in the `AGENT_ENV_HOME` `.locks` directory and `writeFileAtomic`, the same pattern
as `resume.json` from R8a.

- On startup and before every call, the service reloads the file, so a restart
  or a second replica sees the current circuit state and stored results.
  `GET /api/mcp/resilience` also reloads before it answers and returns
  `persistent: true`.
- An open circuit stays open until `openUntil` passes, including after a
  restart. After the cooldown the next call is the single half-open probe.
- A repeated `Idempotency-Key` returns the stored first result instead of
  running the write again. The same key with different arguments returns
  `IDEMPOTENCY_CONFLICT`.
- Expired idempotency entries are removed when the file is loaded or saved.
  Entries live for `AGENT_ENV_IDEMPOTENCY_TTL_MS` (default 10 minutes) and never
  longer than 24 hours. The file keeps at most 500 idempotency records and at
  most 1 MB; the oldest records are dropped first.
- Only completed results are written. If the process dies in the middle of the
  first write, no result exists yet, so the next call with that key runs the
  write again. Exactly-once across a crash in the middle of an upstream action
  still needs upstream idempotency.
- Concurrent calls in one process with the same key wait for the first call.
  Across two replicas, a replica that finishes first writes the result and the
  other replica replays it; an in-flight call in another process is not locked
  out until it finishes.

## DNS pinning in the SSRF guard

`web_fetch` and `http_request` use `console/agent-env-mcp-server/src/lib/ssrf.ts`.
The guard blocks loopback, private, link-local, multicast and reserved
addresses for literal IPs and DNS results, and re-validates every redirect hop.
Each request uses `node:http`/`node:https` with a custom `lookup` that returns
the exact validated IP. The URL hostname stays in the Host header and TLS SNI,
but there is no second DNS query before connect, so the connection cannot be
sent to another address by DNS rebinding. `tests/resilience.test.ts` injects a
resolver that would return a different IP on the second call and proves the
resolver is called once per hop and the request reaches the validated address.

No locale files or the UI "Ocena" view were changed in this step; parallel work
owns them.

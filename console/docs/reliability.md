# Reliability of tool calls (R8c)

The console runs every tool call through one execution policy in
`console/agent-env-mcp-server/src/lib/resilience.ts`, wired in
`console/agent-env-mcp-server/src/runtime.ts`.

- **Time budget**: 15 s by default (`AGENT_ENV_TOOL_TIMEOUT_MS`), with
  per-tool or per-group overrides in `AGENT_ENV_TOOL_TIMEOUT_OVERRIDES`
  (`web_fetch=5000,web=8000` or JSON). A timeout returns `TIMEOUT` with a hint.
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
- **SSRF guard**: `web_fetch` and `http_request` block loopback, private,
  link-local, multicast and reserved addresses for literal IPs and DNS results,
  and re-validate every redirect hop (`console/agent-env-mcp-server/src/lib/ssrf.ts`).
  Full DNS pinning is still open.

Open items: DNS pinning against rebinding; circuit and idempotency state live
in process memory (a restart or another replica starts fresh); no locale or UI
"Ocena" changes were made in this step because that view and the locale files
are owned by parallel work.

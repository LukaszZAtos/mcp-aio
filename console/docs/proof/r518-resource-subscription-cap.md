# R518: resource subscriptions are capped per session

## Finding

The `resources/subscribe` handler in
`console/agent-env-mcp-server/src/runtime.ts` added each URI to the session's
`subscribedResourceUris` set with no limit. A legacy session could subscribe
to distinct dynamic resource URIs (`agentenv://tasks/...`,
`agentenv://memory/...`, `agentenv://goals/...`) in a loop and grow that set
for the whole life of the session.

## Fix

- New exported constant `MAX_RESOURCE_SUBSCRIPTIONS_PER_SESSION = 64` in
  `console/agent-env-mcp-server/src/lib/resource-subscriptions.ts`.
- `resources/subscribe` refuses a new distinct URI once the session holds 64,
  with JSON-RPC error `-32602`: `Too many resource subscriptions in this
  session (limit 64). Unsubscribe from a resource before subscribing to
  another.`
- Re-subscribing an already held URI stays a no-op and `resources/unsubscribe`
  removes the URI, freeing a slot. The cap applies on both the legacy session
  set and the per-request modern subscription set.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/capability-gaps.test.ts`: PASS; the R518 block in the R159
  suite subscribes 64 URIs, re-subscribes an existing one, asserts the 65th is
  refused, unsubscribes one and subscribes a new one.
- `npm run i18n:gate`: OK (message lives in the MCP runtime, not the console
  server). Site hardening copy names the cap in all 6 languages;
  `src/build-id.ts` refreshed.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: see the run log in the push commit.

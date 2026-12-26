# R504: cap a JSON-RPC batch on /mcp at 100 messages

## Finding

The MCP TypeScript SDK advisory GHSA-46jr-4wx8-v453 (fixed in 1.32.0 and
`@modelcontextprotocol/server` 2.3.0, opt-in) caps a JSON-RPC batch at 100
messages with a 400 answer. The Dec 14, 2026 review of the 2026 MCP SDK
advisories lists the same gap: the 1 MiB request body cap in
`console/agent-env-mcp-server/src/lib/request-limits.ts` does not limit a
batch length, so one body under the byte cap can hold thousands of tiny
messages.

The server's `/mcp` route in `console/server.ts` read the array body and
built `bodyMessageList` with no message count check, on both the legacy and
the modern handler.

## Fix

- `console/agent-env-mcp-server/src/lib/request-limits.ts`: new
  `maxBatchMessages` limit, default 100, env override
  `AGENT_ENV_HTTP_MAX_BATCH_MESSAGES`, included in `GET /api/health` under
  `limits.body.maxBatchMessages`.
- `console/server.ts`: after the content-type and Accept checks and before
  `bodyMessageList` is built, an array body longer than the limit gets HTTP
  400 with JSON-RPC error `-32600` and top-level `code: "BATCH_TOO_LARGE"`,
  `limitMessages` and `received`. A batch of 100 messages still passes.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; section 18 sends a
  101-message batch (400 `BATCH_TOO_LARGE`) and a 100-message batch (200).
- `node scripts/build-id.mjs --check` and `node scripts/check-facts.mjs`:
  build-id `271e4b2f7828bfce`, no count change (397 tools in 53 groups).
- `npm run security:scan` in `console/`: report refreshed to match the tree.
- Site copy in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` names the cap.

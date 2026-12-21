# R441 / T168 safe unexpected error detail proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`. Round 39 first delivery.
No new tool, no `tools/list` change, no version, host, profile, threshold, prefix
hash or frozen recall set change.

## What changed

- `console/agent-env-mcp-server/src/lib/handler-error.ts` adds the fixed
  `Internal server error` message, JSON-RPC `-32603` response builder, a
  16-character lowercase hex correlation id and the safe log formatter.
- `console/agent-env-mcp-server/src/lib/tracing.ts` catches an unexpected
  non-`ProtocolError` exception from a registered tool handler, writes the full
  redacted error with the correlation id to the server log, and marks the error
  for the protocol layer.
- `console/agent-env-mcp-server/src/runtime.ts` replaces the SDK's raw
  `createToolError` text with a JSON-RPC `-32603` error carrying
  `error.data.correlationId`; intentional SDK `ProtocolError` responses keep
  their codes and messages.
- `console/server.ts` changes the `/mcp` route catch to log the full redacted
  error with a correlation id and return the same fixed `-32603` response with
  HTTP `500`; `logServerWarning` now returns the logging promise so the catch
  can await it.
- `console/docs/transport-conformance.md` documents the error contract and
  `console/CHANGELOG.md` records one entry under Unreleased.
- `console/docs/continuous-improvement-tasks.json` marks T168 / R441 landed in
  round 39 and sets round 39 landed to 1, fixes `["R441"]`.

## Tests added (test-first)

`console/tests/transport-conformance.test.ts` section 17, `Safe unexpected
error detail (R441 / T168)`:

- `unexpected tool handler error (modern)` and `unexpected tool handler error
  (legacy)`: a tool handler throwing an unexpected `Error` with an internal
  path, module name, `file:///` URL, upstream URL and token-like text returns
  HTTP `200`, JSON-RPC `-32603`, `error.message === "Internal server error"`,
  `error.data.correlationId` matching `/^[a-f0-9]{16}$/`, no result block, no
  stack hint and none of the internal text or token-like value in the body.
- The same two cases assert the server log contains the correlation id and the
  full internal marker, while the token-like value is redacted.
- `unexpected thrown string` and `unexpected thrown non-Error object`: both
  get the same generic `-32603`, correlation id and redacted log treatment,
  and their text stays out of the response body.
- `route catch`: a route-level unexpected error returns HTTP `500`, JSON-RPC
  `-32603`, the fixed message, a correlation id and no internal detail; the
  log gets the correlation id and the full error.
- Intentional errors keep their codes and messages: validation
  (`INVALID_ARGUMENTS` with field and rule), not-found (`-32602 Tool ... not
  found`, no `data`), header mismatch (`-32020`, `Mcp-Param-Tool header is
  absent`), auth refusal (`-32001`, `AUTH_TOKEN_MISSING`) and rate limit
  (`429`, `Retry-After`, `RATE_LIMITED`, message).

Observed before the fix: section 17 failed with `actual undefined, expected
-32603` for the modern unexpected tool handler error (the SDK returned an
isError tool result with the raw message). After the fix the full transport
suite passed, including existing sections 15 and 16.

## Existing assertions changed

No existing assertion changed. Existing `/mcp` transport, error-parity,
header-mismatch, auth, rate-limit and security tests stay green. The
`unexpected tool handler error` checks were added as new assertions; the
existing assertion that explicitly checks `-32603` in `r8d-output-otel` and
the existing tool error code checks needed no edit.

## Sources

- [Python SDK 1.30.1](https://github.com/modelcontextprotocol/python-sdk/releases/tag/v1.30.1)
  (published 2026-12-21, read 2026-12-22): generic `-32603` internal error for
  an unhandled handler exception with no exception text leak.
- `console/docs/research/round39-2026-12.md` T168 row and
  `console/docs/proof/r39-research.md` for the dated source note.
- Repository code read and changed: `console/server.ts`,
  `console/agent-env-mcp-server/src/lib/tracing.ts`,
  `console/agent-env-mcp-server/src/runtime.ts`,
  `console/agent-env-mcp-server/src/lib/handler-error.ts`,
  `console/agent-env-mcp-server/src/lib/safe-log.ts`,
  `console/agent-env-mcp-server/src/lib/result.ts`,
  `console/tests/transport-conformance.test.ts`.
- SDK behavior read: `@modelcontextprotocol/server` v2.6.0 `tools/call`
  `createToolError` catch and `_onrequest` error-data response path.

## Local checks

- `cd console && npm test` -> exit 0 (all suites passed, including section 17
  of `console/tests/transport-conformance.test.ts`; section 17 printed `R441
  safe unexpected errors: generic -32603, correlation id, log detail,
  intentional codes preserved`, then `TRANSPORT CONFORMANCE SUITE PASSED`).
- `cd console && npm run lint` -> exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (29 files, every
  link, anchor and number resolves; proof path exists).
- `npm run check:facts` -> exit 0 (`facts match: 0.1.75 with 382 tools in 52
  groups, 20 hosts, 88 test suites, 7 client profiles`).
- `cd console && npm run verify:generated` -> exit 0 (`PASS
  verify:generated: 16/16 artifacts fresh`).
- `cd console && npm run security:scan` -> exit 0 (`security:scan high=0
  medium=114 files=392 packages=391 poisoningTools=382 poisoningSkills=7
  poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match`); the scan refreshed
  `console/docs/proof-security/dependency-scan.md` for the new source file and
  lines.
- `git diff --check` -> exit 0.

## Commit, push and CI

Recorded after the push.

# R303 / T83 — wire and error parity checks (proof)

Date: 2026-12-19. Started from `main` at `3d263b14` (round 30 research)
after `git pull --rebase origin main`. Version stays 0.1.72; 391 tools in
52 groups, 88 test suites, 7 client profiles, 6 languages. No version bump, no
threshold, `tools/list` shape, git tool, console route path, workflow,
conformance baseline or `context-cost-check.mts` change. No decision from
Lukasz was needed.

## What was tested first

Test section 15 in `console/tests/transport-conformance.test.ts` runs one parity
set against two targets: the imported app (`createMcpAioApp`) and the built
production bundle (`dist-server/server.mjs`, built by the suite with
`scripts/build-server.mts` and started by `tests/interop/harness.ts`). The
section prints:

```text
R303 parity (in-process): 30 header cases and 15 error cases passed
R303 parity (built): 30 header cases and 15 error cases passed
PASS 15. Wire and error parity (R303 / T83)
TRANSPORT CONFORMANCE SUITE PASSED
exit code: 0
```

Header cases are sent with a raw TCP socket because `fetch` cannot send two
`Host` or two `Origin` lines. Three transports are covered on each target:
`POST /mcp?profile=gateway` (modern 2026-07-28 `tools/list` with a valid bearer
token), `GET /api/overview` (a console API route guarded by `requireScope`,
with a valid bearer token) and `GET /api/events` (the SSE stream, with a valid
one-time ticket). Each transport gets the same ten cases.

Before the fix (probe against the built server with the same requests):

```text
mcp dup host 421 HOST_REQUIRED
mcp dup host foreign 421 HOST_REQUIRED
mcp comma host 421 HOST_NOT_ALLOWED
mcp foreign host 421 HOST_NOT_ALLOWED
mcp origin foreign 403
mcp origin dup allowed 403
mcp origin dup foreign 403
mcp origin comma 403
api dup host 200
api comma host 200
api foreign host 200
api origin foreign 200
api origin dup allowed 200
api origin dup foreign 200
api origin comma 200
```

The pre-fix probe did not include `/api/events`; its handler had no Host or
Origin check at all, only the one-time ticket. The pre-fix probe of the console
API showed all hostile Host/Origin variants were accepted with a valid token
(`200`). The pre-fix probe of the error paths showed that schema
`INVALID_ARGUMENTS` errors already named only the field and rule, but the SDK
2026-07-28 header/body mismatch error echoed the supplied value:

```text
mismatch 400 echoPwd=true
{"jsonrpc":"2.0","error":{"code":-32020,"message":"Bad Request: the request headers and body disagree: the body carries tool=\"P@ssw0rd-looking-secret-98765\" but the Mcp-Param-Tool header is absent","data":{"mismatch":{"header":"Mcp-Param-Tool","body":"the body carries tool=\"P@ssw0rd-looking-secret-98765\" but the Mcp-Param-Tool header is absent"}}},"id":17}
```

After the fix:

```text
api dup host 421 HOST_REQUIRED
api comma host 421 HOST_NOT_ALLOWED
api foreign host 421 HOST_NOT_ALLOWED
api origin foreign 403
api origin dup allowed 403
api origin dup foreign 403
api origin comma 403
sse dup host 421 HOST_REQUIRED
sse comma host 421 HOST_NOT_ALLOWED
sse foreign host 421 HOST_NOT_ALLOWED
sse origin foreign 403
sse origin dup foreign 403
sse origin comma 403
mismatch 400 echoPwd=false
{"jsonrpc":"2.0","error":{"code":-32020,"message":"Bad Request: the request headers and body disagree: the body carries tool=[redacted] but the Mcp-Param-Tool header is absent","data":{"mismatch":{"header":"Mcp-Param-Tool","body":"the body carries tool=[redacted] but the Mcp-Param-Tool header is absent"}}},"id":17}
```

## What the test proves

| Case | Expected | Result |
| --- | --- | --- |
| `/mcp`, console API and SSE with allowed Host loopback and loopback Origin | 200; tools list, console caller or SSE `connected` | pass (both targets) |
| Missing Origin (non-browser client) on all three transports | accepted, 200 | pass |
| Foreign Host on all three transports | 421 `HOST_NOT_ALLOWED`, same JSON-RPC body as `/mcp` | pass |
| Duplicate Host, and duplicate Host with a foreign value | 421 `HOST_REQUIRED`, same JSON body as `/mcp` and as missing Host | pass |
| Comma-joined Host | 421 `HOST_NOT_ALLOWED`, same JSON body as foreign Host | pass |
| Foreign Origin with a valid token on all three transports | 403 `-32000`, same body as `/mcp`; no tools, caller or SSE stream | pass |
| Duplicate Origin (allowed twice; allowed then foreign) and comma-joined Origin | 403 `-32000`, same body as foreign Origin | pass |
| Legacy `/mcp` bad Origin with a valid token | 403 | pass |
| Missing Host on in-process `/api/overview` | 421 `HOST_REQUIRED`, same body as duplicate Host | pass |
| Invalid arguments with token-looking value (`aenv_` + 64 hex) and password-looking value in a wrong-type field (`tool_describe.tools`, `code_mode_exec.timeoutMs`), modern and legacy | `INVALID_ARGUMENTS` names field and rule, never repeats the value, no stack/path | pass |
| Modern `tool_dispatch` with `tool="<secret value>"` and no `Mcp-Param-Tool` header | 400 `-32020`, names `tool` and `Mcp-Param-Tool header is absent`, value replaced by `[redacted]` in message and `data.mismatch.body` | pass (was echoing before fix) |
| Unknown tool name (direct `tools/call` and `tool_dispatch` target), modern and legacy | today's shape: full-registration app `200 -32602 Tool <name> not found`; lazy built bundle `404 -32601 Method not found` on modern and `200` SSE `-32601` on legacy; dispatch keeps `TOOL_NOT_IN_PROFILE`; no stack/path. **Superseded by R309 / T85**: all builds and both MCP transports now answer `200 -32602 Tool <name> not found` (see `console/docs/proof/r309-error-shape-parity.md`) | pass |
| Unknown profile | 400 `-32602`, `PROFILE_UNKNOWN` denial with `next_step`, token not echoed, no stack/path | pass |

Run count per target: 30 header cases (10 cases x 3 transports) and 15 error
cases. Both targets pass all of them.

## Changes

- `console/server.ts`
  - Extracted the existing `/mcp` Host and Origin validation into
    `guardHostAndOrigin`; it rejects a missing/duplicate Host with
    `421 HOST_REQUIRED`, a foreign/comma-joined Host with `421 HOST_NOT_ALLOWED`
    and a foreign/duplicate/comma-joined Origin with `403 -32000`.
  - Called the guard from `/mcp`, from `requireScope` (every console API route
    that accepts the same bearer auth) and at the start of `GET /api/events`.
  - Added `sanitizeErrorEcho`: for a JSON `-32020` response with
    `data.mismatch`, replace every supplied value in `error.message` and
    `data.mismatch.body` with `[redacted]` (for example `tool=[redacted]`),
    keeping the field, header name and rule. Applied to non-streaming `/mcp`
    responses after secret redaction.
- `console/tests/transport-conformance.test.ts`
  - Added section 15 with the raw TCP helper, the 10 header cases x 3 transports
    and the 15 error cases, run against the imported app and the built bundle.
  - Updated existing R251/R269 rows that recorded the old "API routes do not
    check Host" behaviour to the new 421 answers; no row was dropped.
- `console/docs/transport-conformance.md`: added the R303 section and updated
  the Host validation limit.
- `console/docs/untrusted-content.md`: added the R303 error-echo section.
- `console/CHANGELOG.md`: added `### Wire and error parity checks (R303 / T83)`
  under `## 0.1.72`.

## Gates

All commands run from the repository checkout after the final edits:

- `cd console && npx tsx tests/transport-conformance.test.ts` -> exit 0.
- `cd console && npm test` -> exit 0 (88 suites stay 88; the transport
  conformance suite is the third suite in the script and ends with
  `TRANSPORT CONFORMANCE SUITE PASSED`).
- `cd console && npm run lint` (`tsc --noEmit`) -> exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (every link
  resolves, every anchor exists, every number matches the registry).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> exit 0 (`facts match: 0.1.72
  with 391 tools in 52 groups, 88 test suites, 7 client profiles`).
- `cd console && npm run security:scan` -> exit 0 after the rebase onto
  `3d4fe4e9` (`high=0 medium=86 files=321 packages=394 poisoningTools=382
  poisoningSkills=6 poisoningBlocking=0 surfacePin=match surfaceManifest=match`;
  the +1 medium and +1 file come from the upstream R304 context-cost CI work,
  and `docs/proof-security/dependency-scan.md` was refreshed to 175,417 lines).

## Limits and what could not be tested locally

- Duplicate headers are tested through a raw TCP socket; Node's `fetch` client
  cannot send two `Host` or two `Origin` lines. Real browser DNS-rebinding was
  not run; the hostile headers are sent directly.
- On the built server, a request with no `Host` at all is rejected by Node's
  HTTP parser with `400` before Express sees it; the shared guard's
  `421 HOST_REQUIRED` for missing Host is tested on the in-process app (where
  the parser check is off, as in the existing R124 tests) and duplicate Host is
  tested on both targets.
- The guard covers `/mcp`, `/api` routes that use `requireScope` and
  `/api/events`. Public endpoints (`/api/health`, `/.well-known/*`, OAuth
  routes, incoming webhooks) keep their existing rules and are not changed.
- The SDK `onerror` hook still logs the original mismatch text to the internal
  server log; the caller's response is sanitized. Log sanitization was not
  changed in this task.
- The unknown tool answer differs between the full-registration in-process app
  (`200 -32602 Tool <name> not found`) and the lazy production bundle (modern
  `404 -32601`, legacy SSE `-32601`). Both are recorded as today's shapes; the
  bundle registration behaviour was not changed. **Superseded by R309 / T85**:
  the lazy bundle now answers the same `200 -32602 Tool <name> not found` as the
  full app; see `console/docs/proof/r309-error-shape-parity.md`.

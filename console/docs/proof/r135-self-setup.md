# R135 proof — self-setup for AI agents

Date: 2026-12-17. Version stays 0.1.72, tools 378 in 52 groups, suites 88, no
new dependency, no new tool. No tokens appear below.

## What changed

- `console/agent-env-mcp-server/src/manual.ts`: `MANUAL_SUMMARY` starts with
  `FIRST_CONTACT_INSTRUCTIONS` (profile `gateway`, OAuth 2.1 with DCR/CIMD via
  `/.well-known/oauth-protected-resource` or `Authorization: Bearer <token>`,
  `tool_search` first, `submit_feedback` fallback); the rest was shortened.
- `console/agent-env-mcp-server/src/lib/authorization-denial.ts`: optional
  `next_step`, `PROFILE_UNKNOWN` and `TOOL_NOT_IN_PROFILE` denial codes,
  `NEXT_STEP_AUTH`, `NEXT_STEP_SCOPE`, `NEXT_STEP_GATEWAY`,
  `NEXT_STEP_TOOL_SEARCH`; `authDenial` fills `next_step` for 401/scope.
- `console/server.ts`: unknown `?profile=` returns 400 JSON-RPC with the R114
  envelope in `error.data` plus `next_step`; 401/403 keep their codes.
- `console/agent-env-mcp-server/src/runtime.ts`: a direct `tools/call` for a
  tool outside the profile returns `TOOL_NOT_IN_PROFILE` + `next_step` in
  `structuredContent` and `_meta`; read-only checks still run first.
- `console/agent-env-mcp-server/src/tools/gateway.ts`: `tool_dispatch` with an
  out-of-profile target keeps its `TOOL_ERROR` body and `Token Policy Ceiling`
  text and adds the R114 envelope with `next_step`.
- `console/agent-env-mcp-server/src/lib/server-identity.ts` and
  `console/src/server/server-card.ts`: shared connection section in
  `_meta["io.github.LukaszZAtos/agent-env/connection"]` on `/server-card` and
  `/.well-known/ai-catalog.json`.
- `console/agent-env-mcp-server/src/config-snippets.ts` and
  `agent-env-mcp-server/src/config-snippets.ts`: eighth host `hermes`
  (`~/.hermes/config.yaml`, `mcp_servers`, `url`, `Authorization: Bearer
  ${AENV_TOKEN}`); seven JSON hosts unchanged.
- Tests updated in existing suites: `playbooks.test.ts`, `server-card.test.ts`,
  `execution-security.test.ts` (all in the 88 suites), and the existing CLI test
  `agent-env-mcp-server/scripts/doctor-config.test.mjs`.

## Checks observed

| Check | Result |
| --- | --- |
| `cd console && npm run lint` (`tsc --noEmit`) | pass |
| `npx tsc --noEmit` (repository root) | pass |
| `cd console && npm run i18n:gate` | pass, OK (103 UI files + server files) |
| `npm run check:facts` | pass, 390 tools / 52 groups / 88 suites / 0.1.72 |
| `cd console && npx tsx tests/playbooks.test.ts` | pass; instructions 160 before, 247 after (limit 400, growth 87/90) |
| `cd console && npx tsx tests/server-card.test.ts` | pass; connection section equal in card, catalog and discover instructions |
| `cd console && npx tsx tests/execution-security.test.ts` | pass; includes `PASS R135 first-contact errors` |
| `cd agent-env-mcp-server && npm run build && node --test scripts/doctor-config.test.mjs` | pass, 5/5 |
| `cd agent-env-mcp-server && npm run verify:docs` | pass after docs added |
| `cd console && npm test` | all suites pass; the long background run reached 38 commands then the runner killed the process with 137 (environment), remaining commands passed individually (see below) |
| `cd agent-env-mcp-server && npm run test:gate` | pass, 28/28 |
| `cd console && npm run security:scan` | pass, high=0 medium=71 files=275 packages=393, fresh `docs/proof-security/dependency-scan.md` |
| CI on pushed commit | checked after push in the agent report (23 checks expected) |

## Full test run note

The single long `npm test` background process was killed by the runner with
exit 137 after 38 of 45 commands (no assertion failure; the last line was a
passing `deliveries` suite). Every remaining command was then run separately
and passed with exit 0: `deliveries-view`, `feedback`, `server-card`,
`events-extension`, `large-results`, `skills-extension`, `host-smoke`.
`deliveries-view.test.ts` also passed twice standalone. No test or threshold
was changed or skipped.

## `initialize` example (no token)

`instructions` from the live MCP client in `tests/playbooks.test.ts` and from
`server/discover` in `tests/server-card.test.ts` starts with:

```text
First connection: use profile gateway (default; ?profile=coding|full or stdio --profile <id> to widen). Auth: OAuth 2.1 with DCR/CIMD via /.well-known/oauth-protected-resource, or Authorization: Bearer <token>. Call tool_search before any tool lookup; if something is missing, call submit_feedback.
```

Trimmed response shape (no token):

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "serverInfo": {
      "name": "io.github.LukaszZAtos/agent-env",
      "version": "0.1.72"
    },
    "instructions": "First connection: use profile gateway (default; ?profile=coding|full or stdio --profile <id> to widen). Auth: OAuth 2.1 with DCR/CIMD via /.well-known/oauth-protected-resource, or Authorization: Bearer <token>. Call tool_search before any tool lookup; if something is missing, call submit_feedback. ..."
  }
}
```

## First-contact error shape (R135 test)

401 missing token: `error.data.authorizationDenial.code === "AUTH_TOKEN_MISSING"`
(unchanged) and `error.data.next_step` equals
`error.data.authorizationDenial.next_step` (OAuth 2.1 or Bearer text, no token).

Unknown profile (`?profile=not-a-real-profile`): HTTP 400,
`error.data.authorizationDenial.code === "PROFILE_UNKNOWN"`, `next_step` names
`gateway` and `tool_search`.

Direct `tools/call` `fs_read` on `gateway`: `result.isError === true`,
`structuredContent.code === "TOOL_NOT_IN_PROFILE"`, same object in `_meta`, body
still `TOOL_ERROR`.

`tool_dispatch` `fs_write` outside the token profile: `structuredContent.code
=== "TOOL_NOT_IN_PROFILE"`, `next_step` names `tool_search`, body still
`TOOL_ERROR` and mentions `Token Policy Ceiling`.

# R505: answer a foreign or other-profile session like an expired one

## Finding

A live legacy `Mcp-Session-Id` was checked against the caller token (`ownerKey`)
and the profile in `console/server.ts`. A mismatch returned HTTP 403 with
"belongs to another caller" or the session's profile id. Anyone holding a
guessed or leaked id could tell a live session from an unknown one, and the
profile error echoed the profile the session was opened with.

The MCP Streamable HTTP spec says an invalid or unknown session id gets 404 so
the client starts over with `initialize`.

## Fix

- `console/server.ts`: an owner mismatch or a profile mismatch now returns
  HTTP 404 with JSON-RPC `-32001` and
  `error.data = { code: "SESSION_EXPIRED", retryable: true, recovery: "initialize" }`,
  the same body an unknown or expired server-minted id already gets. The error
  names no caller and no profile.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; section 5 mints a
  second caller token and sends a live session id from it, and sends the own
  token with another profile. Both get 404 `-32001` `SESSION_EXPIRED` with
  `recovery: initialize` and no "forbidden", "another caller" or "profile" in
  the body.
- `console/docs/transport-conformance.md` row 9 updated.
- Site hardening copy in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` names the
  behaviour; `src/build-id.ts` refreshed after the copy change.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: PASS.

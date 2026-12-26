# R500: the confirmation form shows the call arguments

## Finding

`maybeMrtrConfirmation()` in `console/agent-env-mcp-server/src/irreversible/mrtr.ts`
built the elicitation message as `Approve "<tool>"? <reason> Nothing runs until
the answer is accepted.` The operator saw the tool name only and could not see
which path, key, command or query the call would use. OWASP MCP Security Cheat
Sheet section 4 (Human-in-the-Loop) asks to display the full tool call
parameters, not just a summary name.

## Fix

- New `describeMrtrArgs(tool, args)` in `console/agent-env-mcp-server/src/irreversible/mrtr.ts`: sorted argument
  keys, at most 8 keys, values flattened to one line and cut at 80 characters,
  total preview cut at 400 characters, `dryRun` omitted.
- Values under credential-like keys (token, secret, password, api key,
  authorization, card, ...) and `value` for `secret_set` render as `[redacted]`;
  the joined preview also passes through `redactText()`.
- The elicitation message is now
  `Approve "<tool>"? Arguments: <preview>. <reason> Nothing runs until the answer is accepted.`
- Test: `console/tests/execution-security.test.ts` R114 MRTR block asserts
  `Approve "memory_delete"` and `key=r114/deny-note` in the form message.
- Site security copy (6 languages) names the confirmation parameters and
  build-id became `6b5d6b2bf63dc7c3`.

## Verification

- `npx tsx tests/execution-security.test.ts`: ALL EXECUTION SECURITY TESTS PASSED.
- `npx tsc --noEmit -p tsconfig.json`: pass.
- `npm run security:scan`: high=0, surfacePin=match.
- `node scripts/build-id.mjs --check`: pass. `node scripts/check-facts.mjs`: match.

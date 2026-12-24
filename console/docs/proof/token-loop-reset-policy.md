# Token loop guard reset status policy — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `fb765999`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`TokenLoopGuard.resetToken()` in
`console/agent-env-mcp-server/src/lib/token-loop-guard.ts` cleared the
in-memory trip state and returned a `TokenLoopStatusEntry` whose `policy`
field was always `defaultTokenLoopPolicy()`. It never read the persistent
`token-loop-limits.json` policy. After an operator set a custom policy (for
example `maxConsecutiveErrors: 3`, `maxIdenticalCallsInWindow: 10`,
`cooldownMs: 4000`) and tripped the guard, `POST
/api/operator/loop-guard/:tokenId/reset` responded with defaults (8/5/60000)
even though `GET /api/operator/loop-guard/:tokenId` still reported the custom
policy. That made the reset response contradict stored state.

## 2. Fix

- `resetToken(tokenId)` is now `async`, loads the actual policy with
  `await this.getPolicy(tokenId)`, clears the state, and returns that policy
  in the status entry.
- `console/server.ts` awaits `tokenLoopGuard.resetToken(req.params.tokenId!)`
  in `POST /api/operator/loop-guard/:tokenId/reset` (the route is already
  async).
- `console/tests/token-loop-guard.test.ts` asserts the reset status carries
  the persisted custom values `maxConsecutiveErrors: 3`,
  `maxIdenticalCallsInWindow: 10`, `cooldownMs: 4000` after a trip.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/token-loop-guard.test.ts
PASS token-loop-guard tests (identical loop, error loop, ok reset, cooldown, resetToken, disabled bypass, persistence, redaction)
(exit 0)
```

## 4. Limits

Reset still clears only the in-memory counters/trip state for the handled
token; it does not delete the persisted policy, which is intended. No
thresholds, tool counts, profiles, suites or version changed.

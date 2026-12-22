# R301 — remove the lock-heartbeat flake in state.test.ts (proof)

Date: 2026-12-19. Version stays 0.1.72; 390 tools in 52 groups, 88 test suites, 7 client profiles, 20 hosts, 6 languages. No threshold, other test, `runtime.ts`, git tool, console route, workflow, `context-cost-check.mts` or conformance baseline change. `console/p3/` was not touched.

## Reproduce before the fix

Machine: Linux cloud VM, 4 CPUs (`nproc` = 4), Node v24.22.1 (tsx), idle except for the test loop. Load was made with 4 busy `while :; do :; done` shells, one per CPU, killed after the loop.

Idle loop (40 runs of `npx tsx tests/state.test.ts`):

```
BEFORE IDLE DONE runs=40 failures=0 elapsed=163s
```

Loaded loop (30 runs, 4 busy processes):

```
LOAD FAIL run=22 exit=1
SyntaxError: Unexpected end of JSON input
    at JSON.parse (<anonymous>)
    at withLock.heartbeatMs (.../console/tests/state.test.ts:655:26)
    at async withLock (.../console/agent-env-mcp-server/src/lib/lock.ts:295:12)
    at async <anonymous> (.../console/tests/state.test.ts:646:3)
LOAD DONE runs=30 failures=1 elapsed=177s
```

Observed timing and state: the heartbeat test used `heartbeatMs: 20`, `staleMs: 40`, read the lock after a fixed 80 ms sleep, and failed on the second `JSON.parse` of `heartbeat.lock` because `readFile` returned zero bytes. Under 4 busy cores the failure appeared once in 30 runs (~5.9 s per run); idle runs did not hit it in 40 tries (~4.1 s per run).

## Root cause

The fault is in the product code of the lock heartbeat, not in the test's wall-clock budget. `startHeartbeat().beat()` rewrote `heartbeat.lock` in place with `open('r+')`, `truncate(0)`, then `writeFile(...)`. Between truncate and write the lock file is empty (and during the write it can be partial). Any reader in that window sees no readable owner: the test's `JSON.parse` throws `Unexpected end of JSON input`, and a contender can treat the live lock as an ownerless stale lock when `age > staleMs`.

The test's fixed 80 ms sleep is also a weaker timing assumption (four 20 ms beats must finish in 80 ms), but it did not cause the recorded failures.

## Changes

1. `console/agent-env-mcp-server/src/lib/lock.ts`: the heartbeat now writes the new owner JSON to a unique temporary file in the lock directory (`flag: 'wx'`), sets its mtime, re-checks that the lock still has our `nonce`, and atomically `rename`s it over the lock. The temporary file is always removed in `finally`. Readers now see either the old complete lock or the new complete lock.
2. `console/tests/state.test.ts` heartbeat test: replaced the fixed 80 ms sleep with a wait for the observable change (poll every 5 ms up to a 2 s deadline). Every read during heartbeats must parse as complete JSON; the test still requires `ts` and mtime to increase, so a missing heartbeat still fails.
3. `console/tests/state.test.ts` new failure-direction test: writes a lock with a live pid, an old mtime and nonce `stopped-heartbeat-owner`, sets `AGENT_ENV_LOCK_STALE_MS=50` (restored in `finally`), and acquires the same lock. It asserts the function ran, the lock was recovered, and `recovery.jsonl` contains an entry with `stalePid` = this pid and reason `no heartbeat for ... ms (AGENT_ENV_LOCK_STALE_MS=50)`. The suite count stays 88 (same `state.test.ts` suite).

## Regression cases shown failing

- Before the fix, under load: `SyntaxError: Unexpected end of JSON input` at `state.test.ts:655:26` (above).
- After the fix, with the heartbeat temporarily disabled (`inFlight = beat()` replaced by `inFlight = Promise.resolve()`):

```
REGRESSION_EXIT=1
SyntaxError/AssertionError: heartbeat refreshes ts
    at withLock.heartbeatMs (.../console/tests/state.test.ts:671:14)
```

The temporary edit was reverted to `inFlight = beat()`.

## Loop runs after the fix

Idle (40 runs):

```
POST IDLE DONE runs=40 failures=0 elapsed=162s
```

Loaded (30 runs, 4 busy processes):

```
POST LOAD DONE runs=30 failures=0 elapsed=196s
```

Total loops: 80 idle runs (40 before, 40 after) and 60 loaded runs (30 before, 30 after); 1 failure before the fix, 0 after.

## Gates

- `npx tsx tests/state.test.ts`: exit 0 (also new failure-direction test passing).
- `cd console && npm run lint`: exit 0.
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0.
- `cd console && npm run security:scan`: exit 0, `high=0`; `console/docs/proof-security/dependency-scan.md` refreshed for the added source lines.
- `cd console && npm test`: exit 0 on the final tree (88 suites; background run, exit code recorded).

# R490: loop guard does not accumulate state while disabled

## Problem

`TokenLoopGuard.recordCallResult` read the policy and then recorded the call
timestamp and error count before checking `policy.enabled`. Errors made while
the guard was disabled stayed in memory. After re-enabling the guard, the next
call could trip `consecutive_error_loop` (or an identical-call loop) because
of calls the admin made while enforcement was off.

## Fix

- `recordCallResult` returns the allowed decision before touching state when
  the policy is disabled.
- `setPolicy` deletes the token's in-memory state when the saved policy is
  disabled, so both the old counters and any new calls start clean after
  re-enabling.
- Regression in `token-loop-guard.test.ts` disables the policy, records three
  errors and re-enables it; the next check is allowed with zero counts.

## Verification

```
cd console
npx tsx tests/token-loop-guard.test.ts
npx tsc --noEmit -p tsconfig.json
npm run security:scan
```

All pass: `PASS token-loop-guard tests`, `TSC=0`, `SCAN=0`.

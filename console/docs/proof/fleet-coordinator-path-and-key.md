# Fleet coordinator path aliases and reserved keys — proof

Date: 2026-12-26. Repository: `mcp-aio`, branch `main`, based on `91903e6c`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`FleetCoordinatorStore` (`console/agent-env-mcp-server/src/lib/fleet-coordinator.ts`) built path leases with string cleanup:
`src/auth/./token.ts` and `src/ui/../auth/token.ts` were retained as different
strings, so `pathsOverlap` treated them as disjoint from `src/auth` and two
machines could claim overlapping work. The store also indexed `machines` as a
plain object with a user-supplied `machineId`; a `__proto__` machine id
mutated the prototype instead of creating a record, and `heartbeat`/`claim`
could read inherited properties.

## 2. Fix

- `normalizeFleetPath` now applies `posix.normalize` after slash/leading-slash
  cleanup, so dot segments alias one canonical path.
- `enqueueTask` rejects normalized paths equal to `..` or starting with `../`
  (`Task paths must stay inside the workspace root.`).
- `getMachine` uses `Object.prototype.hasOwnProperty`, `setMachine` uses
  `Object.defineProperty`, and `sweepStale` skips malformed machine records.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/fleet-coordinator.test.ts
PASS fleet-coordinator tests (3 machines, 10 overlapping tasks, 0 collisions, offline heartbeat work stealing, path aliases and reserved keys)
(exit 0)
```

The regression asserts the three dot-segment aliases overlap, an escaping
path is rejected, and a `__proto__` machine registers/heartbeats without
polluting `Object.prototype`.

## 4. Limits

Path comparison remains case-sensitive POSIX-style; `..` escaping is rejected at
enqueue. No thresholds, tool counts, profiles, suites or version changed.

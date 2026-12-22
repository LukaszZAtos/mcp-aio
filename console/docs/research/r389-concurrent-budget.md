# R389 / T125 — concurrent probe global budget guard

**Date:** 2026-12-20
**Task:** T125 (round 35 research, planned as R372; shipped as R389)
**Scope:** guard/test for the two global federation caps and a small failure-code correction in the store. No new tool, suite, route, threshold or federation limit changed.

## What changed

- `console/agent-env-mcp-server/src/federation/store.ts`: when a ready probe fails the global commit check, the stored failure is now the exact code `global_tool_limit` or `global_budget_exceeded`, not the generic `context_budget`. The check still runs inside the file lock at commit, so simultaneous probes cannot both claim the last slots or tokens. Per-server and schema failures keep `context_budget`.
- `console/tests/execution-security.test.ts`: new `testR389ConcurrentProbeBudget()` in the existing suite. Two deterministic offline races use injected transport, resolver and a barrier at `tools/list` so both probes are in flight together:
  - Tool race: two ready bases hold 25 entries; two racing probes each return 5 entries. Exactly one commits `ready`; the loser is `degraded` with `global_tool_limit`, zero entries and zero tokens. Ready totals stop at 30 entries.
  - Token race: two ready bases hold 7,435 tokens and 17 entries; two racing probes each return one 555-token entry. Exactly one commits `ready`; the loser is `degraded` with `global_budget_exceeded`. Ready totals stop at 7,990 tokens and 18 entries, and the measured one-step worst case stays within 10,000 tokens.
  - Both races verify the 600 / 4,000 / 8,000 / 15 / 30 / 10,000 limits and the static 388-tool / 52-group local registry stay unchanged.
- `console/tests/token-budget.test.ts`: the R365 context profile loop now expects the exact `global_tool_limit` code for the eight over-cap servers.
- `console/docs/upstream-probes.md`: the failure table lists `global_tool_limit` and `global_budget_exceeded`; `context_budget` now covers per-server budget or schema limits.

## Result

- No new suite file, so the total stays 88.
- The proof is in `console/docs/proof/r389-round35-next.md`.

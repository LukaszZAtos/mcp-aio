# Team memory role-filtered reads — proof

Date: 2026-12-26. Repository: `mcp-aio`, branch `main`.
Console version unchanged (`0.1.75`); this fix adds no tools (399 tools in 53
groups on current main).

## 1. Problem

`TeamMemoryGovernanceStore` had namespace visibility rules and
`GET /api/memory/governance/visible` applied them, but two HTTP reads bypassed
them:

- `GET /api/memory/governance` (`console/server.ts`) called
  `snapshot(validStatus)` with no role filter and returned every proposal,
  including `value` stored for `security/` and `restricted/` keys, to any token
  with `memory:read`.
- `GET /api/memory` (list and `?q=` search) returned all `MemoryStore` records
  to any `memory:read` caller.

A viewer token could therefore read restricted notes/proposals despite the
role visibility contract.

## 2. Fix

- `TeamMemoryGovernanceStore.snapshot(status?, role?)` filters proposals with
  `filterVisibleMemoryRecords` when a role is supplied and recomputes counts
  from the visible set.
- `GET /api/memory/governance` derives the effective role from caller scopes
  (`admin` → admin, `memory:write` → contributor, else viewer) and passes it to
  `snapshot`; response includes `role`.
- `GET /api/memory` applies the same effective role and current rules to both
  list and search results.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/team-memory-policy.test.ts
PASS team-memory-policy tests (3-role visibility isolation, viewer 403, review queue, case-insensitive self-approval 409, stale-base 409, rule validation, approve/reject lifecycle, role-filtered snapshots and routes)
(exit 0)
```

The regression creates `public/`, `team/` and `security/` proposals and asserts
viewer sees only `public/readme`, contributor sees public+team, admin sees
security; it also scans `server.ts` for the role-filtered route calls.

## 4. Limits

HTTP API reads and the MCP memory read tools are filtered; MCP write paths
(`memory_set`/`memory_delete`) remain a separate write-path decision. See
`console/docs/proof/mcp-memory-role-reads.md` for the MCP read integration.
No thresholds, tool counts, profiles, suites or version changed.

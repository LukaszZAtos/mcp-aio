# MCP memory role reads — proof

Date: 2026-12-27. Repository: `mcp-aio`, branch `main`.
Console version unchanged (`0.1.75`); this fix adds no tools (399 tools in 53
groups on current main).

## 1. Problem

After the HTTP role filtering, the live MCP memory tools still bypassed
team-memory visibility: `registerMemoryTools` received only `MemoryStore`,
`memory_get` read any key, and `memory_list`/`memory_search` returned every
note. A viewer-scoped MCP token could therefore read `security/` notes and
proposals that `/api/memory/governance/visible` correctly hid.

## 2. Fix

- `TeamMemoryGovernanceStore` is created once in `createUnifiedStores`
  (`UnifiedStores.teamMemoryGovernanceStore`) and shared by console routes and
  the runtime.
- `buildMcpServerInstance` accepts optional `teamMemoryRole`; the console
  derives it from caller scopes (`admin` → admin, `memory:write` →
  contributor, otherwise viewer) and passes it when building `/mcp` servers.
- `registerMemoryTools` accepts `governance` and `teamMemoryRole`; `memory_get`
  rejects keys outside `readableRoles` with `Memory key "<key>" is not readable
  for role "<role>".`, and `memory_search`/`memory_list` filter before
  pagination. Omitting the role keeps legacy unrestricted behavior for
  internal/tests callers.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/multi-workspace.test.ts
PASS multi-workspace tests
(exit 0)
$ cd console && npx tsx tests/team-memory-policy.test.ts
PASS team-memory-policy tests (... role-filtered snapshots and routes)
(exit 0)
```

The regression writes `public/role-read` and `security/role-read`, builds a
`viewer` MCP server and asserts `memory_get` fails, `memory_list` and
`memory_search` include only the public key; a `admin` server reads the security
key.

## 4. Limits

This change covers MCP read tools; direct `memory_set`/`memory_delete` and
governance proposal writes remain a separate write-path decision (the default
wildcard rule would require operator configuration if writes are enforced
globally). No thresholds, tool counts, profiles, suites or version changed.

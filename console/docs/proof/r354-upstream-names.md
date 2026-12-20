# R354 / T114 — Federation tool names

The resolver in `agent-env-mcp-server/src/federation/names.ts` takes all
approved tool lists together. It reserves the full built-in registry before
allocating any names, including tools hidden by the active profile. Additional
reservations extend that set. Namespace ordering uses ASCII comparison and
each list retains the upstream order. Map entries retain the original index
so duplicate names never overwrite one another.

The result can be serialized in a probe snapshot. R353 owns production
snapshot persistence and approval. R355 and R356 own discovery and dispatch.
This step makes no network requests and exposes no upstream tools.

## Local checks

Run each command in the console directory.

- `node --import tsx tests/tool-surface.test.ts` passed. A reserved
  github__search yields github__search__2 and github__search__3. A literal
  search__2 is disambiguated again. The 382 built-ins are unchanged.
- `node --import tsx tests/execution-security.test.ts` passed. Invalid
  identifiers and a hundredth identical name are reported by position.
  Raw invalid values are omitted. The 16-character namespace and 64-character
  name limits keep even a suffixed result below the 120-character ceiling.
- `node --import tsx tests/restart-continuity.test.ts` passed. The test
  writes a fixture snapshot, reloads the upstream store from disk, reverses
  namespace order and verifies byte-identical JSON after resolution.

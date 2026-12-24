# R493: shared memory and learned instincts across the operator's agents

Date: 2026-12-24

## Goal

All agents created by the operator on one MCP-AIO instance share what they learn:
memory notes (how a task was done) and learned project instincts.

## What was already shared

- `MemoryStore` is created once per instance in `createUnifiedStores` (`cfg.memoryDir`).
  Every agent token calls the same `memory_*` tools; `memory_search` and `memory_list`
  do not filter by token. Each record keeps `author` (agent name) and `authors`.

## Change

- `InstinctStore` accepts `sharedAcrossAgents` (option, default off for direct use).
  In shared mode `ownerKey()` returns the internal constant `shared`, so every agent
  token of the instance uses one project opt-in and one pool of lessons.
- `config.instinctsShared` reads `AGENT_ENV_INSTINCTS_SHARED` (default on; `0` restores
  per-token isolation). The runtime passes it to the store; both the MCP tools and the
  console `/api/instincts*` routes use the same store, so both follow the setting.
- Promotion from evidence, redaction, deletion, caps (20 per project, 100 per pool),
  hooks off by default and master switch `AGENT_ENV_INSTINCTS_ENABLED` are unchanged.

## Proof

- `console/tests/instincts.test.ts`: shared store mode (agent-a saves and opts a project
  in, agent-b lists and gets the prompt block), per-owner isolation in direct non-shared
  store mode, and the console endpoint with two admin agent tokens (token B lists and
  deletes token A's instinct, showing one shared pool by default).
- Command: `cd console && npx tsx tests/instincts.test.ts` -> PASS.
- `npx tsc --noEmit -p tsconfig.json` -> clean.
- Docs: `console/README.md`, `integrations/skill-catalog/README.md`, `console/CHANGELOG.md`.
- Website: feature "Shared by every agent" in all six languages now mentions shared
  learned project lessons; build id refreshed.

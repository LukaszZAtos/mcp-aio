# T179 / R454 memory consolidation report and explicit-key apply — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `1bd53693`
(T195 / R470). Version stays `0.1.75`; tools move to 392 in 53 groups (395 group
entries, 88 suites, 7 profiles, 20 hosts).

## 1. Task

Round 40 row 7 (still planned after the other 11 round-40 tasks landed): add
`memory_consolidate` for a read-only report of near-duplicates, active
contradictions, stale notes and superseded chains, with apply allowed only on
explicit keys and a dry-run preview. Adds 1 MCP tool; no owner decision.

## 2. Change

- `console/agent-env-mcp-server/src/lib/memory-consolidate.ts`:
  `analyzeMemoryConsolidation(records, { staleDays, now, limit })` computes
  counts and bounded lists:
  - near-duplicate groups inside a key namespace with the existing
    `factJaccard` >= `DUPLICATE_JACCARD_THRESHOLD` (0.85), union-find groups,
    newest key kept by default;
  - active contradictions where `isContradictingFact` holds and notes share a
    namespace or a tag;
  - stale active notes (`updatedAt` older than `staleDays`, default 90);
  - superseded chains (`supersededBy` links) with terminal active flag, dangling
    and cycle detection, capped depth;
  - caps (500 compared notes, 50 groups/limit, 100 contradictions, 100 chains,
    100 stale notes) with explicit `truncated` flags and `limits`.
- `console/agent-env-mcp-server/src/store/memory.ts`: new
  `consolidateDuplicates(keepKey, duplicateKeys, { tags, author })` under the
  existing writer lock. It validates active keys in the same namespace, merges
  tags/authors into the kept note, writes the kept record atomically, and marks
  only the listed duplicate records `supersededBy: keepKey` — files are never
  deleted.
- `console/agent-env-mcp-server/src/tools/memory.ts`: new
  `memory_consolidate` tool (6 flat params):
  - `mode` `report` (default) is read-only, returns `readOnly: true`,
    `writes: false`, counts, groups, contradictions, chains, stale notes;
  - `mode` `preview`/`apply` requires explicit `keys` (2+) from one group;
    default `dryRun: true` returns a preview (keepKey, duplicateKeys, members,
    mergedTags) and writes nothing;
  - `mode` `apply` + `dryRun: false` applies the explicit group and returns
    target, superseded keys and post-apply counts.
  Annotations: `readOnlyHint: false, destructiveHint: true` because apply can
  hide notes from default recall; the description states report is the
  read-only default.
- `console/agent-env-mcp-server/src/tools/env.ts`: added to the `memory` group;
  added to `coding` `excludeTools` to keep the 40-tool Cursor cap. Profile counts:
  minimal 22, coding 40, orchestrator 62, research 181, ops 229, full 392.
- Skills `.agents/skills/mcp-aio/SKILL.md` and `.claude/skills/mcp-aio/SKILL.md`
  updated for 397 tools and a one-line mention of `memory_consolidate`.
- Regenerated snapshot, surface pin, capability map, host schema scan, profile
  token cost, context-cost model and prefix hashes, R15 task cost, security
  report and site facts; README/profile tables, host docs, CHANGELOG, round 40
  row and proof updated.

## 3. Verification

```text
cd console && npx tsc --noEmit                 # exit 0
cd console && npx tsx tests/execution-security.test.ts
PASS R454 memory consolidate: groups=1 contradictions=1 chains=2 stale=1 applied=superseded2
```

`testR454MemoryConsolidate` writes real memory records to a temporary store and
checks: 3 near-identical active notes form one group keeping the newest;
contradicting tagged pair is reported; stale note is reported; superseded chain
and dangling link are reported; report leaves bytes unchanged; explicit apply
merges tags and author, marks the other two keys `supersededBy` the kept key,
keeps their files on disk, removes the duplicate group after apply, and rejects
an already superseded duplicate.

Regenerated values on this tree: estimated profile tokens `minimal 10,922`,
`coding 18,436`, `orchestrator 34,127`, `research 78,131`, `ops 98,867`,
`full 172,480`; measured r50k schema tokens `minimal 12,337`, `coding 20,995`,
`orchestrator 38,358`, `research 88,856`, `ops 112,768`, `full 196,842`.
`context-cost-check --check` (116 USD figures) and `verify:generated` 18/18 were
run after regeneration.

## 4. Limits (stated, not fixed here)

- Duplicate/contradiction detection uses the existing offline token rules
  (general word overlap/leading-frame comparison), not an embedding model;
  semantic duplicates with different wording can be missed.
- Apply changes only the explicit duplicate group: it hides duplicates from
  default recall by marking `supersededBy`, merges tags/authors, and leaves
  values untouched on disk. It does not rewrite note bodies or delete history.
- Pair comparison is capped at 500 compared notes; truncation is reported.

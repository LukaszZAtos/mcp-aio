# R344 / T111 — memory save dedupe and contradiction supersede

Date: 2026-12-19. Starting point: `main` after `git pull --rebase origin main`
(see the pushed commit for the final base). Other chats' changes (R332–R343)
were kept. Console version stays `0.1.72`; 392 tools in 52 groups, 88 suites,
7 client profiles, 20 hosts, 6 languages. R344 had no row in
`console/docs/continuous-improvement-tasks.json`, so it was assigned the next
free task ID `T111` (`defect-fix`, `planned: false`, `status: landed`, no change
to the planned/landed counts). No version bump, no npm publish, no tag, no
force push and no threshold relaxation. No tool was added, removed or renamed
(392 tools stay 382; `memory_set` is the save tool and `memory_search` is the
search tool).

Frozen 40-question set and hash untouched:
`c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c`.

## What changed

- `console/agent-env-mcp-server/src/store/memory-facts.ts` (new): offline
  token/multiset comparison and general threshold rules, with no model, no
  network and no rules keyed on specific text, ids or tool names.
  - Duplicate: multiset Jaccard over lowercase word/number tokens without
    general grammar stopwords, threshold `DUPLICATE_JACCARD_THRESHOLD = 0.85`.
    Punctuation, casing and sentence order do not change the multiset.
  - Contradiction: same leading frame (copula/scalar verb, prepositional frame,
    or preposition inside the frame) and different content-only value tails.
    Boundary constants: one subject content token before a copula or scalar
    verb, two content tokens before a prepositional frame. Tails that contain
    a grammar word (for example an added `in`-phrase vs an adjective) or an
    added value word do not trigger a contradiction.
- `console/agent-env-mcp-server/src/store/memory.ts`:
  - `MemoryRecord` gains `supersededBy: string | null`; old records normalize to
    `null`. `MemorySearchHit` carries it too.
  - `save()` returns `{ record, action, duplicate, duplicateOf, superseded,
    message }`; `set()` still returns the record so existing callers keep
    working.
  - Duplicate save: keeps the existing key, updates its `updatedAt`
    monotonically, returns `action: "duplicate"`, `duplicate: true`,
    `duplicateOf` and the existing id; creates no second entry.
  - Contradiction save: creates the new note and writes `supersededBy` on each
    older contradicting active note; old notes stay on disk and readable. A
    same-key contradiction saves the new fact under a derived key (`<key>~2`,
    `~3`, ...) and leaves the old note at its key with `supersededBy` set.
  - `search()` hides `supersededBy` notes unless `includeSuperseded: true`.
- `console/agent-env-mcp-server/src/tools/memory.ts`:
  - `memory_set` reply now has `id`, `record`, `action`, `duplicate`,
    `duplicateOf`, `superseded`, `message`; description documents dedupe,
    supersede and the fields.
  - `memory_search` input schema has `includeSuperseded: boolean` default
    `false` with a description; compact/full hits carry `supersededBy`.
  - `memory_list` full rows carry `supersededBy`.
- `console/agent-env-mcp-server/src/lib/output-schemas.ts`: documents
  `supersededBy` on the memory record and the new `memory_set` reply fields
  (with descriptions).
- `console/docs/memory-recall.md`: new section on save dedupe, contradiction
  supersede, the search flag, response fields, thresholds and failure/negative
  behavior.
- `console/CHANGELOG.md`: R344 / T111 entry under `## 0.1.72`.
- Generated artifacts refreshed because the tool schema, descriptions and
  snapshot changed: `console/docs/proof-agent-ux/tools-snapshot.json`,
  `console/docs/proof-agent-ux/eval.json`, `console/docs/proof-agent-ux/eval.md`,
  `console/docs/tool-discovery.md`, `console/scripts/context-cost-prefix-hashes.json`,
  `console/scripts/context-cost-check.mts`, `console/docs/context-cost-model.md`,
  `README.md` profile table, `src/calculator-evidence.generated.ts` (via
  `check-facts --write`), `src/build-id.ts` and
  `console/docs/proof-security/dependency-scan.md`. Existing tests that pinned
  the old `memory_list`/`memory_search` row keys or the old full-profile
  discovery token counts were updated to include `supersededBy` and the new
  measured numbers; no assertion was weakened.

## Before and after by case

The "before" results were observed with the old code through the tool handlers
(`console` at the start of R344). `entries` is `memory.list().length` in the
same temporary store.

| Case | Result before | Result after |
| --- | --- | --- |
| Same fact twice, second call uses a new key | 2 entries; second reply has no `action`, `duplicate` or `id`; it returned the new key `k/b` | 1 entry; second reply `action: "duplicate"`, `duplicate: true`, `duplicateOf` and `id` are the existing key, `updatedAt` is newer, message names duplicate; no second file |
| Near-identical fact: punctuation and casing (`The release train departs at 09:30 UTC.` vs `the release train departs at 09:30 utc`) | 3 entries; new key `k/c`; no action/duplicate field | `action: "duplicate"`, existing key returned; entry count stays 1 for that fact |
| Near-identical fact: sentence order (`The office is in Paris and the team is small.` vs `The team is small, and the office is in Paris!`) | New entry created | `action: "duplicate"`, existing key `r344/order-a` returned; no new entry |
| Contradicting city (`The office city is Paris.` then `The office city is London.`) | 5 entries in the probe store; new note says no `superseded`; old note has no `supersededBy`; both search results (default and `includeSuperseded`) return both keys | 2 entries for the pair; old note has `supersededBy: "r344/city-new"`; default search returns only `r344/city-new`; `includeSuperseded: true` returns both; `memory_get(old)` still returns Paris |
| Contradicting price (`10 USD` vs `25 USD`), name (`Orion` vs `Vega`), lives-in (`Paris` vs `London`) | Each pair stored two active notes, no `supersededBy` | Each old note has `supersededBy` set to the new key; new reply `action: "created"`, `superseded: [old key]`; old notes still readable |
| Same-key contradiction (`r344/same-key`: `The office city is Rome.` then `The office city is Milan.`) | One note overwritten, no `supersededBy`, old value gone | New note `r344/same-key~2` with Milan; old `r344/same-key` still reads Rome with `supersededBy: "r344/same-key~2"`; default search shows the new note only, `includeSuperseded: true` shows both |
| Different but related fact (`The warehouse city is Berlin.` vs `The warehouse has 24 desks.`) | Both stored separately | Both stored separately; `action: "created"`, `duplicate: false`, `superseded: []`; both `supersededBy: null` |
| Negative: pairs sharing only a topic (API uses OAuth vs uses rate limiting; server has 8 GB RAM vs has 4 CPU cores; service runs on port 8080 vs runs in Docker; office city Paris vs backup city Lyon; deploy region vs backup region same value; team uses Docker vs supports Docker; server is in Paris vs server is fast) | Both stored separately | All seven pairs stay separate and active: `action: "created"`, `duplicate: false`, `superseded: []`, both `supersededBy: null` |
| Boundary: duplicate similarity exactly 0.85 (17/20 tokens) vs 17/21 | Rule did not exist | 17/20 is duplicate (`true`); 17/21 is not (`false`) |
| Boundary: contradiction frames | Rule did not exist | one subject token + copula (`owner is Alice/Bob`) true; no subject content (`is Alice/Bob`) false; two content tokens before `in` (`alpha beta live in Paris/London`) true; one content token before `in` (`alpha in Paris/London`) false; added tail word (`New York` vs `New York City`) false |

## Tests

Added the R344 block to the existing `console/tests/state.test.ts` suite (88
suites stay 88). It uses a temporary directory and a fake MCP server that
captures the real `registerMemoryTools` handlers; no network, no model and no
wall-clock assertion.

Red before the fix (first run, old code):

```
cd console && npx tsx tests/state.test.ts
STATE_TEST_BEFORE_EXIT=1
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
+ actual - expected

+ undefined
- 'duplicate'
```

That is the second same-fact call: old code returned no `action` and created a
second entry. The probe before the fix printed:

```
same twice: entries=2 secondAction=undefined secondKey=k/b
near punctuation: entries=3 action=undefined key=k/c
contradiction: entries=5 newSupersedes=undefined oldSupersededBy=undefined searchDefault=k/city-new,k/city-old searchInclude=k/city-new,k/city-old
related: entries=7 newAction=undefined oldSupersededBy=undefined
```

Green after the fix:

```
cd console && npx tsx tests/state.test.ts
STATE_TEST_AFTER_EXIT=0
PASS R344 memory save dedupe, contradiction supersede, search flag, topic negatives and threshold boundaries
state.test.ts: all checks passed
```

## Memory recall gate on the final tree

Command (timed locally):

```
cd console && npx tsx scripts/memory-recall-eval.mts --gate --no-json
```

Result: exit 0, final run after the rebase wall duration **85 s**.

```
label=run
rag recall@1=0.675 recall@5=0.875 median=66.038ms p95=82.002ms
tool_search recall@1=0.9 recall@5=0.9 median=10.181ms p95=25.224ms
frozen_set_sha256=c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c
corpus_files=407 corpus_chunks=5609
GATE rag recall@1: actual=0.675 limit>=0.65 PASS
GATE rag recall@5: actual=0.875 limit>=0.85 PASS
GATE rag median latency: actual=66.038 limit<=250 PASS
GATE rag p95 latency: actual=82.002 limit<=400 PASS
GATE PASS: 4/4 thresholds met
```

## Gates

| Gate | Result |
| --- | --- |
| `npm test` (console, all 88 suites) | PASS (exit 0) |
| `npm run lint` (console) | PASS |
| `npm run build` (console, client and server) | PASS |
| `node agent-env-mcp-server/scripts/verify-docs.mjs` | PASS |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS (facts-files fresh via `--write`) |
| `npm run verify:generated` (console) | PASS (6/6 artifacts fresh) |
| `npx tsx scripts/memory-recall-eval.mts --gate --no-json` | PASS (4/4 thresholds, exit 0) |
| `npm run security:scan` (console) | PASS (high 0, medium 102, files 346) |
| CI on pushed commit `d83e35e8` | 28 check-runs: 26 success; the only failures are `Deploy production site` and `Page against the repository` (known R337 missing site deploy credential); no other failures |

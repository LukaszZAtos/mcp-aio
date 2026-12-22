# R332 / T101 — knowledge store measured on real questions

Date: 2026-12-19. Starting point: `main` at `4f3a3d85` after
`git pull --rebase origin main`; other chats' changes were kept. Console
version stays `0.1.72`; 388 tools in 52 groups, 88 suites, 7 client profiles,
20 hosts, 6 languages. Task ID `T101` is the row for `R332` in
`console/docs/continuous-improvement-tasks.json`. No new MCP tool, no new
dependency, no threshold change and no new workflow. No version bump.

## Frozen question set

- File: `console/docs/eval/memory-recall/memory-recall-questions.json`
- SHA-256 sidecar: `console/docs/eval/memory-recall/memory-recall-questions.json.sha256`
  — `c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c`
- 40 questions written from the repository before the first run: 10 find a
  tool, 10 find the doc that explains a behaviour, 8 find where a constant is
  defined, 6 find a past proof for an R-number, 6 find a memory note.
- Expected answers are repository paths or tool names. The six memory-note
  questions point to frozen memory notes under
  `console/docs/eval/memory-recall/memory-notes/` (eight JSON notes, written
  from repository facts); the notes are indexed alongside the repository docs.
- The question file was hashed before the first measurement and was not edited
  after it. The eval script (`console/scripts/memory-recall-eval.mts`) checks
  the sidecar before every run and refuses a mismatch.

Frozen-set check before the first run and after the second run:

```
c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c  memory-recall-questions.json
memory-recall-questions.json: OK
```

## Measurement method

`console/scripts/memory-recall-eval.mts` builds one RAG collection from 383
workspace files (4,452,596 bytes, 5,255 chunks at the default 1,100-character
chunk size): top-level `console/docs/*.md`, `console/docs/proof`, the
`agent-env-mcp-server/src/{lib,tools,paid}` source directories,
`agent-env-mcp-server/docs/memory.md` and the frozen memory notes. The same
corpus is used in both runs.

- **RAG index**: all 40 questions, `rag_search` equivalent with `limit: 5`.
  Recall is against the hit `sourcePath`.
- **tool_search**: the 10 tool-finding questions against the full 388-tool
  `console/docs/proof-agent-ux/tools-snapshot.json` catalogue with `limit: 5`.
  Recall is against the top hit names. `tool_search` cannot answer doc, proof
  or constant questions, so those 10 questions are its applicable subset.
- **Latency**: median of 5 in-process repetitions per question, then median
  and nearest-rank p95 across questions; one warm-up query is excluded.
- First results are published unchanged in
  `console/docs/eval/memory-recall/run-before.json`. The after run is
  `console/docs/eval/memory-recall/run-after.json`.

## First result (before the change, unchanged)

Command:

```
cd console && npx tsx scripts/memory-recall-eval.mts --label before --write docs/eval/memory-recall/run-before.json --no-json
```

```
label=before
rag recall@1=0.375 recall@5=0.725 median=1051.293ms p95=1131.624ms
tool_search recall@1=0.9 recall@5=0.9 median=13.113ms p95=20.92ms
frozen_set_sha256=c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c
corpus_files=383 corpus_chunks=5255
```

RAG by category (before): tool 5/10 @1, 8/10 @5; doc 1/10 @1, 7/10 @5;
constant 2/8 @1, 5/8 @5; proof 5/6 @1, 6/6 @5; memory 2/6 @1, 3/6 @5.

The RAG index was weak: 11 of 40 questions missed the expected path in the
top 5, natural-language questions missed snake_case constants, file paths and
memory-note keys, and each query took about one second because the index and
all chunk token/trigram work was rebuilt on every search. `tool_search` was
already strong at 0.9 recall@5 on its 10 questions, so it was not changed.

## Change (R332 / T101)

Changed only the RAG index query path and ranking in
`console/agent-env-mcp-server/src/store/rag.ts`; `tool_search` ranking was not
touched, no chunk size or index cap was changed, and no per-query rule was
added.

1. **Code-aware tokenization** (`tokenize`): split camelCase and identifier
   separators (`_`, `.`, `/`, `-`) and keep both the whole token and its
   parts. `STATE_FILE_MAX_BYTES_DEFAULT` now contributes
   `state/file/max/bytes/default`; `readJsonStateFile` contributes
   `read/json/state/file`; path segments contribute their words. Added plural
   normalization and the general aliases `maximum` → `max` and
   `minimum` → `min`.
2. **Query-side stopword filter** (`tokenizeQuery`): common function words
   stay in indexed text but do not score query matches.
3. **Cached search index**: parsed documents/chunks, tokenized chunks and
   title tokens are cached in memory with a file `mtimeMs:size` stamp. A write
   invalidates the cache; a changed index file reloads before the next search.
4. **Bounded trigram rerank**: lexical BM25 and title/path overlap pick the
   top 160 candidates; character trigrams rerank only those and only when
   there is lexical or exact evidence. This removes trigram-only noise and
   keeps unrelated chunks out of the answer.

## Second result (after the change, same frozen set)

Command:

```
cd console && npx tsx scripts/memory-recall-eval.mts --label after --write docs/eval/memory-recall/run-after.json --no-json
```

```
label=after
rag recall@1=0.675 recall@5=0.875 median=68.634ms p95=87.118ms
tool_search recall@1=0.9 recall@5=0.9 median=13.338ms p95=23.343ms
frozen_set_sha256=c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c
corpus_files=383 corpus_chunks=5255
```

RAG by category (after): tool 7/10 @1, 8/10 @5; doc 2/10 @1, 7/10 @5;
constant 6/8 @1, 8/8 @5; proof 6/6 @1, 6/6 @5; memory 6/6 @1, 6/6 @5.

## Before and after side by side

| Measure | Before | After | Change |
| --- | ---: | ---: | ---: |
| RAG recall@1 (40 questions) | 0.375 (15/40) | 0.675 (27/40) | +0.300 |
| RAG recall@5 (40 questions) | 0.725 (29/40) | 0.875 (35/40) | +0.150 |
| RAG median latency | 1051.293 ms | 68.634 ms | −982.659 ms (93.5%) |
| RAG p95 latency | 1131.624 ms | 87.118 ms | −1044.506 ms (92.3%) |
| tool_search recall@1 (10 questions) | 0.900 (9/10) | 0.900 (9/10) | 0 |
| tool_search recall@5 (10 questions) | 0.900 (9/10) | 0.900 (9/10) | 0 |
| tool_search median latency | 13.113 ms | 13.338 ms | +0.225 ms (noise) |
| tool_search p95 latency | 20.920 ms | 23.343 ms | +2.423 ms (noise) |

`tool_search` stayed unchanged at 9/10 recall@5; the one miss is `tool-03`
("Search my indexed repository documents for a passage") returning git tools
instead of `rag_search`. No `tool_search` rule or synonym was changed.

## Worst five questions after the change (all five misses with top-5 retrieval)

| Question id | Question | Expected | Retrieved (top 5 paths in order) |
| --- | --- | --- | --- |
| `tool-02` | Find notes I stored earlier about a topic | `console/agent-env-mcp-server/src/tools/memory.ts` | `agent-env-mcp-server/docs/memory.md`; `console/agent-env-mcp-server/src/tools/tool-search.ts`; `agent-env-mcp-server/docs/memory.md`; `agent-env-mcp-server/docs/memory.md`; `console/agent-env-mcp-server/src/tools/promotion.ts` |
| `tool-06` | Show the latest commits in this git repository | `console/agent-env-mcp-server/src/tools/git.ts` | `console/agent-env-mcp-server/src/tools/tool-search.ts`; `console/docs/proof/r294-ci-concurrency.md`; `console/agent-env-mcp-server/src/lib/playbooks.ts`; `console/docs/i18n.md`; `console/docs/operator-runbook.md` |
| `doc-03` | How do OAuth protected resource and authorization server metadata work? | `console/docs/oauth-conformance.md` | `console/docs/discovery-readiness.md`; `console/docs/self-setup.md`; `console/docs/proof/r144-mcp-setup-json.md`; `console/docs/proof/r140-oauth-one-screen.md`; `console/docs/server-card.md` |
| `doc-07` | How are corrupt state files moved to quarantine? | `console/docs/state.md` | `console/agent-env-mcp-server/src/lib/json-store.ts`; `console/docs/operator-runbook.md`; `console/agent-env-mcp-server/src/lib/json-store.ts`; `console/docs/proof/r155-state-quarantine-agent-limits.md`; `console/agent-env-mcp-server/src/tools/memory.ts` |
| `doc-10` | How do host setup smoke checks cover every host configuration? | `console/docs/host-smoke.md` | `console/docs/proof/r149-hosts-setup-doctor.md`; `console/docs/README.md`; `console/docs/host-matrix.md`; `console/docs/doctor.md`; `console/docs/proof/r222-bug-hunt.md` |

The other non-first hits after the change: `tool-01` rank 4 (`memory.ts`),
`doc-01` rank 4 (`tool-discovery.md`), `doc-02` rank 3
(`transport-conformance.md`), `doc-05` rank 2 (`poisoning-scanner.md`),
`doc-08` rank 2 (`usage-learning.md`), `doc-09` rank 2
(`context-optimizer.md`), `constant-01` rank 3 (`json-store.ts`),
`constant-07` rank 2 (`token-count.ts`).

## Tests (existing suite, 88 suites stay 88)

Added to `console/tests/rag-index-integrity.test.ts`:

1. Natural-language identifier query: a collection of three short prose retry
   guides plus a `retry-policy.ts` document with
   `export const MAX_RETRY_ATTEMPTS = 3`; the query
   "Where is the maximum number of retry attempts defined?" must rank
   `retry-policy.ts` first.
   - **Before the fix (fails today):**
     `AssertionError: a natural-language query must rank the constant document first: actual 'retry-guide-1.md', expected 'retry-policy.ts'`.
   - **After the fix (passes):**
     `PASS R332 RAG natural-language identifier query and refresh after a workspace file change`.
2. Index refresh after a workspace file changes: `refresh.txt` starts with
   "alpha policy for the old release gate", is indexed and searched; the file
   is then changed to "omega policy for the new deploy gate", re-indexed with
   `indexWorkspace`, and the new text must be found while the old text must not
   remain in any hit.

Focused suite commands and results:

```
# before the fix
cd console && npx tsx tests/rag-index-integrity.test.ts
EXIT:1 (natural-language assertion above)

# after the fix
cd console && npx tsx tests/rag-index-integrity.test.ts
PASS RAG overlap, long lines, exact excerpts, tags, repeated indexing, distinct sources and single-file size limit
PASS R332 RAG natural-language identifier query and refresh after a workspace file change
EXIT:0
```

## Gates

- New tests before and after the fix: before exit 1 with the
  `retry-guide-1.md` / `retry-policy.ts` assertion; after exit 0 with both
  `PASS R332 ...` lines (commands and output above).
- `cd console && npm test` — PASS (all 88 suites, exit 0).
- `cd console && npm run lint` — PASS (`tsc --noEmit`, exit 0).
- `node agent-env-mcp-server/scripts/verify-docs.mjs` — PASS (exit 0).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — PASS (exit 0; plain
  `npm run check:facts` without the local checkout variable reported the
  calculator evidence stale, while the same script with the documented
  `MCP_AIO_DIR=.` local setting passes and `verify:generated` runs it fresh).
- `cd console && npm run verify:generated` — PASS (6/6 artifacts fresh, exit 0).
- `cd console && npm run security:scan` — ran because source changed;
  `high=0 medium=96 files=335 packages=391`, poisoning 388 tools / 6 skills,
  0 blocking / 0 warnings, surface pin and manifest match; refreshed
  `console/docs/proof-security/dependency-scan.md`.

No threshold, baseline, tool count, schema, workflow, dependency or version
change. Old proofs were not edited. Other chats' untracked `console/p3/` was
left untouched.

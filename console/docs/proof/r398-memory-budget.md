# R398 - Bound the RAG memory index with a budget

Date: 2026-12-20. Repo `LukaszZAtos/mcp-aio`, `main`. Version on main stayed
`0.1.75` (not bumped). No threshold, frozen question set or eval chunk size was
changed. No console UI, site, deploy workflow, federation or auto-update code
was touched.

Code commit on main: `4ca363d7` (rebased on `90385c10`; same content as
`2e858d0d`, the tree the recall gate first ran on, before the final rebase).
Recall numbers below are the first gate run on that committed tree, with no
tuning afterwards.

## 1. Why the old rule failed

The only upper bound was a check in `RagStore.ingestText` that threw when the
index passed 6000 chunks. The index still grew to 6000 chunks, so the recall
gate was pushed over its memory limit, and the fix each time was to shrink the
gate corpus. There was no byte cap, no consolidation, no eviction and no way
to keep a file findable after a drop.

Now the budget is enforced inside `RagStore` on every write.

## 2. Budget caps

Named constants in `console/agent-env-mcp-server/src/store/rag.ts`:

| Constant | Value | Meaning |
| --- | --- | --- |
| `RAG_INDEX_MAX_CHUNKS` | `8192` | Maximum chunks in one index |
| `RAG_INDEX_MAX_BYTES` | `16777216` (16 MiB) | Maximum UTF-8 bytes of all chunk texts |

Both numbers come from the document set, not from the gate:

- The evaluated document set on main is 471-473 files, about 5400-5500 chunks
  and about 5.0 MiB of source text (baseline run on this tree before the code
  change: 471 files, 5464 chunks, 5247600 source bytes).
- `8192` is about 1.5x that chunk count (5464 x 1.5 = 8196).
- `16 MiB` is about 3x the source text size, which leaves room for chunk
  overlap and index growth to about 2.5x the indexed text.
- The recall gate thresholds stay `recall@1 >= 0.65`, `recall@5 >= 0.85`,
  `median <= 250 ms`, `p95 <= 400 ms` and are not used to size the index.

`RagStore` accepts an optional `{ maxChunks, maxBytes }` third argument for
tests only; production uses the two constants above.

## 3. Consolidation rule (runs first when over budget)

When a write makes the index pass either cap, near-duplicate chunks merge
before anything is evicted. Two chunks in the same collection qualify when:

- they are in the same file (same document) and the same non-empty markdown
  section heading (`## Notes`, etc.), or
- their token-set Jaccard overlap is at least `RAG_CONSOLIDATION_OVERLAP = 0.6`
  and both chunks have at least `RAG_CONSOLIDATION_MIN_TOKENS = 4` distinct
  terms.

The best pair (same-section first, then highest overlap) merges; the loop
repeats while the index is over budget and a pair exists. For each merge:

- The kept metadata is the newest document by `updatedAt` (tie: lower
  `chunkIndex`, then chunk id), so the newest source is kept by default.
- The kept text is the strongest side: more distinct terms, then more tokens,
  then newer (tie: chunk id).
- Lines from the weaker side that carry terms missing from the strongest text
  are appended (up to `RAG_MERGE_EXTRA_CHARS = 400` chars), so an answer that
  lived in the merged-away part stays findable.
- Every merged part keeps its source path and line span in `chunk.sources`
  (`docId`, `title`, `sourcePath`, `chunkIndex`, `startLine`, `endLine`).
- `answeredQueries` counters add up.

## 4. Eviction rule (runs when consolidation is not enough)

If the index is still over budget, the lowest-value chunk is dropped, one at a
time, until both caps hold. Value order, lowest first:

1. Never answered a real query before one that did (`answeredQueries > 0`
   keeps a chunk). `RagStore.search` records the chunk ids it returns in
   memory; the next write applies them to the chunk counters before the budget
   runs, so this adds no I/O to the search path.
2. Older document `updatedAt` first (newest kept by default).
3. Lower section weight first: a chunk with a markdown section heading (weight
   1) is kept over one without (weight 0).
4. Deterministic tie-break: source path/title, `chunkIndex`, chunk id.

Every drop is appended to `evictionLog` in the index file with `at`, `reason`
(`lowest-value`), `chunkId`, `docId`, `collection`, `sourcePath`, `startLine`,
`endLine`, `answeredQueries`, `updatedAt`, `sectionWeight` and, when used, the
`replacedBySummaryChunkId`. A drop can therefore be explained later from the
index file alone.

Never lose a whole file:

- A summary chunk is never evicted.
- If a document's last chunk is dropped (byte cap case), it is replaced by one
  short summary chunk (`RAG_SUMMARY_MAX_CHARS = 280`): document title, first
  heading and the first 200 characters of the dropped chunk. The summary is
  searchable, so the file still answers queries.
- If a document has no chunks of its own after a cross-file merge, its path and
  line span remain in the merged chunk's `sources`; a document not represented
  anywhere gets a summary chunk.
- When the chunk cap is over, the last chunk of a document is not dropped for
  chunk-count eviction; each file keeps at least one chunk.

## 5. Refusal reason code

If the index is still over either cap after consolidation and eviction (for
example, the chunk cap is smaller than the number of files, or only summary
chunks remain and still exceed a cap), the write is not saved. The stored index
stays unchanged and `RagStore.ingestText` throws `RagIndexFullError` with
`code = 'RAG_INDEX_FULL'` and a message that starts with `RAG_INDEX_FULL:`. The
index never grows past a cap.

## 6. Tests (88 suites stay 88)

Added to the existing `console/tests/rag-index-integrity.test.ts` suite:

- The two exported cap constants have their expected values.
- Chunk cap holds at exactly the limit and one chunk over; one over drops and
  records the oldest lowest-value chunk. The same inputs run twice drop the
  same chunks in the same order (deterministic eviction).
- Byte cap holds at exactly the limit and one chunk over; the drop is recorded
  and total chunk text stays at or under the cap.
- High-overlap consolidation merges before eviction, keeps the strongest text
  and both source paths; a query for the merged answer is found.
- Same-file same-section consolidation keeps the answer line from the weaker
  part and both source line spans; a query that scored on the merged part is
  still found.
- A file whose last chunk is evicted keeps one short summary chunk, still
  answers its query, and the eviction record names the summary chunk.
- A full index refuses with `RAG_INDEX_FULL` and leaves the index file
  byte-for-byte unchanged.

`console/scripts/memory-recall-eval.mts` skips this proof file in the measured
corpus, as it does for r332, r359 and r392.

## 7. Recall table (first gate run on committed tree `2e858d0d`, no tuning)

| Metric | R392 committed tree `160b14da` | Baseline on main before this change (same VM) | R398 committed tree `2e858d0d` (first run) | Change vs R392 | Threshold | Result |
| --- | --- | --- | --- | --- | --- | --- |
| RAG recall@1 | 0.750 (30/40) | 0.750 | **0.750 (30/40)** | 0 | >= 0.65 | PASS |
| RAG recall@5 | 0.925 (37/40) | 0.925 | **0.925 (37/40)** | 0 | >= 0.85 | PASS |
| RAG median latency | 37.798 ms | 39.002 ms | **38.972 ms** | +1.174 ms | <= 250 ms | PASS |
| RAG p95 latency | 52.599 ms | 43.338 ms | **44.291 ms** | -8.308 ms | <= 400 ms | PASS |
| Frozen set SHA-256 | `c625de1d...5758c` | `c625de1d...5758c` | `c625de1d...5758c` | unchanged | unchanged | PASS |
| Corpus | 464 files / 5401 chunks | 471 files / 5464 chunks | 473 files / 5487 chunks | main moved on | none | - |

Gate output on `2e858d0d`:

```
label=run
rag recall@1=0.75 recall@5=0.925 median=38.972ms p95=44.291ms
tool_search recall@1=0.9 recall@5=0.9 median=5.679ms p95=12.515ms
frozen_set_sha256=c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c
corpus_files=473 corpus_chunks=5487 json_chunk_size=3000 proof_markdown_chunk_size=1500
GATE rag recall@1: actual=0.75 limit>=0.65 PASS
GATE rag recall@5: actual=0.925 limit>=0.85 PASS
GATE rag median latency: actual=38.972 limit<=250 PASS
GATE rag p95 latency: actual=44.291 limit<=400 PASS
GATE PASS: 4/4 thresholds met
```

Median is 1.174 ms slower than the R392 quote of 37.798 ms. This is run-to-run
noise, not the budget: the same VM measured 39.002 ms median on main before the
change, and no consolidation or eviction ran on the eval corpus (5487 chunks
< 8192, and chunk text is far below 16 MiB). Recall is identical and p95 is
8.308 ms better than R392. The ranking code and thresholds were not tuned or
changed; the only search-path addition records returned chunk ids in memory.
The frozen hash is unchanged.

## 8. Gates

Run on the committed tree `2e858d0d` unless noted:

| Gate | Result |
| --- | --- |
| `npm test` (88 suites) | PASS (exit 0 chain, no failure markers) |
| lint (`tsc --noEmit`) | PASS |
| build | PASS |
| `i18n:gate` | PASS (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths) |
| `verify:docs` | PASS |
| `check:facts` | PASS (0.1.75, 390 tools / 52 groups, 20 hosts, 88 suites) |
| `verify:generated` | PASS 10/10 after refreshing `console/docs/proof-security/dependency-scan.md` (other chats' main changes made it stale: source lines 191116 -> 191564) |
| `security:scan` | PASS high=0 medium=112 files=378 packages=393 |
| memory load | PASS 3/3 (rssAfter100Mb=203.43/450, growthFinalVs100Pct=3.02/15, rssAfterGcVsStartPct=7.12/20) |
| recall gate | PASS 4/4 (numbers above) |
| ASCII in agent-facing source | `rag.ts` and `memory-recall-eval.mts` contain no non-ASCII byte; `rag-lexicon.ts` stays ASCII |

## 9. CI

Code and proof commit `d5a0d785` on `main`: 53 check-runs, 51 success, 2
failure (`Page against the repository`, `Deploy production site` - expected on
the missing deploy credential). The `CI` workflow ran 23/23 jobs green,
including `Operator console`, `Server startup and memory gate`, `memory-load`,
and the recall gate.

CI URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50652375157

Manually dispatched `ci.yml` run (workflow_dispatch, curl returned 204):
https://github.com/LukaszZAtos/mcp-aio/actions/runs/50652404859

The two site checks (`Deploy production site`, `Page against the repository`)
are expected to stay red on the missing deploy credential.

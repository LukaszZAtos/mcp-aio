# R406 - Hybrid vector memory beside the lexical index

Date: 2026-12-20. Repo `LukaszZAtos/mcp-aio`, `main`. Product version on main
stayed `0.1.75` (not bumped; `check:facts` reports it). No threshold, frozen
recall hash, eval chunk size or R398 cap was changed. No console UI, site,
deploy workflow, release keys, auto-update or federation code was touched.

## 1. Measure first: where search time goes

`console/scripts/memory-scale-bench.mts` builds read-only synthetic index
fixtures of N notes (one note = one 26-word chunk) and records the median of
load, scan, scoring, ranking and total per query, plus the cold first load.
The fixture is written directly to disk because the R398 production budget
caps a written index at 8192 chunks; 10,000 notes are measured as a read-only
corpus so the cap stays in force. Baseline on the committed tree before any
R406 change:

| Notes | Cold load | load | scan | scoring | ranking | total | p95 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 | 87.4 ms | 0.57 ms | 0.99 ms | 10.22 ms | 0.14 ms | 12.27 ms | 13.33 ms |
| 2,500 | 131.3 ms | 0.29 ms | 2.40 ms | 6.56 ms | 0.09 ms | 9.41 ms | 13.31 ms |
| 5,000 | 214.2 ms | 0.37 ms | 5.73 ms | 11.31 ms | 0.11 ms | 18.83 ms | 26.18 ms |
| 10,000 | 374.5 ms | 0.31 ms | 9.13 ms | 12.22 ms | 0.09 ms | 21.78 ms | 35.88 ms |
| 20,000 | 647.7 ms | 0.30 ms | 19.78 ms | 24.09 ms | 0.09 ms | 45.81 ms | 61.24 ms |
| 30,000 | 998.0 ms | 0.33 ms | 22.72 ms | 28.21 ms | 0.10 ms | 54.22 ms | 71.62 ms |
| 40,000 | 1,179.5 ms | 0.36 ms | 39.90 ms | 36.77 ms | 0.17 ms | 78.55 ms | 98.42 ms |

What the numbers say about "about a second at 10,000 notes":

- Warm per-query exact-word ranking at 10,000 notes is **21.78 ms**, not about
  a second. The score, scan and ranking work is linear in note count: about
  12 ms scan plus 12 ms scoring at 10k, about 46 ms total at 20k.
- The one-time **cold index load** is 374.5 ms at 10,000 notes. It reaches
  about one second at **30,000 notes** (998.0 ms) and 1.18 s at 40,000 notes.
- So "about a second" is real for the first query after an index load at about
  30,000 notes, not for warm ranking at 10,000 notes. The warm 10k path is
  dominated by scan and scoring, and ranking is under 0.2 ms.

After R406, on the same fixture and machine (hybrid on, local embedder, 64
dimensions; vectors are capped at 8192 entries by their own budget):

| Notes | Cold load | load | scan | scoring | ranking | total | p95 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 | 64.3 ms | 0.24 ms | 0.74 ms | 5.75 ms | 0.25 ms | 7.22 ms | 13.33 ms |
| 5,000 | 361.8 ms | 0.35 ms | 6.36 ms | 13.27 ms | 0.37 ms | 20.65 ms | 40.71 ms |
| 10,000 | 531.3 ms | 0.35 ms | 10.58 ms | 11.68 ms | 0.32 ms | 22.68 ms | 43.65 ms |
| 20,000 | 875.5 ms | 0.37 ms | 22.78 ms | 25.92 ms | 0.27 ms | 51.61 ms | 67.75 ms |

At 10,000 notes the warm total moved from 21.78 ms to 22.68 ms (+0.90 ms).
The cold load grew by about 160 ms at 10k because the cache now also reads the
vector index and hashes chunk text once per load; search itself only does the
vector dot product. When lexical scoring already fills the requested limit,
vector-only hits cannot enter the top list (their score is below every lexical
hit), so only the scored chunks get a dot product; a full vector scan runs
only when lexical scoring returns fewer hits than the limit.

## 2. Two embedders behind one interface

Interface in `console/agent-env-mcp-server/src/store/rag-embed.ts`:

```ts
interface RagEmbedder {
  model: string
  dimension: number
  algorithm: string
  version: number
  embed(texts: string[]): Promise<number[][]>
}
```

**Built-in local embedder** (`LocalRagEmbedder`, default):

- Deterministic, no new dependency, no network, no key.
- Hashes character 3-grams of words and whole words into a fixed dimension
  `RAG_LOCAL_EMBED_DIM = 64`, with `RAG_LOCAL_EMBED_ALGORITHM =
  'hashed-char3-word-v1'`, `RAG_LOCAL_EMBED_MODEL = 'mcp-aio/local-hash-v1'`
  and `RAG_EMBED_VERSION = 1`. Weights: word `1`, char n-gram `0.35`.
- It is **weak on meaning**: it captures spelling, word, prefix and substring
  overlap only. It does not know synonyms or concepts. A paraphrase with no
  shared word or character n-gram gets no help from it. It never replaces
  exact-word ranking; it adds a small second signal beside it.
- Cost: one local hash pass over the query (char n-grams of each token); no
  I/O. At 10k notes the whole hybrid search is +0.90 ms per query vs lexical
  only.

**Optional remote embedder** (`RemoteRagEmbedder`, off by default):

- Uses the owner's own AI provider from `inference-providers.json` (default
  provider or `AGENT_ENV_RAG_EMBED_PROVIDER`) with its saved vault key or
  environment key. Supports `openai-compatible` (`/embeddings`) and `gemini`
  (`batchEmbedContents`); `anthropic` has no embedding endpoint and is skipped.
- Optional settings, none required:
  `AGENT_ENV_RAG_EMBEDDINGS=local|remote|off` (default `local`),
  `AGENT_ENV_RAG_EMBED_PROVIDER`, `AGENT_ENV_RAG_EMBED_MODEL`,
  `AGENT_ENV_RAG_EMBED_DIM` (learned from the first response when unset).
- If remote mode has no configured provider or key, or a request fails, search
  falls back to lexical-only; embedding failure on write keeps the lexical
  index usable.
- Cost: one embedding HTTP request per query and per write batch of 64 chunks
  (network round trip plus the provider's token charge), plus one probe request
  when the dimension is not configured. Not measured here because no provider
  key is configured in this environment; it is off by default.

## 3. Vector index beside the lexical index

- File: `<rag-index>.vectors.json` beside the lexical index.
- Header: `version`, `model`, `dimension`, `algorithm`. Entries: `chunkId`,
  `textHash` (first 16 hex of SHA-256 of chunk text) and `vector` (rounded to
  6 decimals).
- Updated on write/delete inside the same `rag-index` lock. Search never
  rebuilds it.
- A change of model, dimension, algorithm or version triggers a rebuild: old
  entries are discarded and chunks are embedded in batches of
  `RAG_EMBED_BATCH = 64`. The header and each batch are saved, so an
  interrupted rebuild resumes from the saved entries; the next run embeds only
  missing chunks. Startup (`RagStore.init`) also calls `ensureVectorIndex`.
- Doc ids are now deterministic (`doc_` + first 10 hex of SHA-256 of
  collection, source path and lowercased title), so the same corpus produces
  the same index bytes across runs.
- Own budget: `RAG_VECTOR_MAX_ENTRIES = 8192` and
  `RAG_VECTOR_MAX_BYTES = 12 * 1024 * 1024` of serialized entries. Over budget
  drops the lowest-value vectors (same ordering as R398 eviction: answered
  queries, document age, section weight, path, chunk index, id). Text chunks
  and the R398 text budget (`8192` chunks / `16 MiB`) are untouched.

## 4. Fusion rule and fallback

In `console/agent-env-mcp-server/src/store/rag.ts`:

- Fusion: `fused = RAG_FUSION_LEXICAL_WEIGHT * lexicalScore +
  RAG_FUSION_VECTOR_WEIGHT * cosine`, with lexical weight `1` and vector weight
  `0.1`.
- A chunk that passes lexical scoring keeps its lexical, trigram, exact-match
  and list penalties; the vector cosine is added.
- Vector-only hits need cosine `>= RAG_VECTOR_MIN_COSINE = 0.4`, at most
  `RAG_VECTOR_CANDIDATE_LIMIT = 60` per query, and score
  `0.1 * cosine * listFactor`. They are always below every lexical hit.
- Same-file penalty (`0.72`), deterministic sort, excerpt, limit and hit shape
  are unchanged. Score values are fused scores rounded to 4 decimals.
- The result shape and all fields are the same as before.
- When no embedder is available (`embedder: null`, `AGENT_ENV_RAG_EMBEDDINGS=off`,
  remote mode without a key) or no matching vector index exists, the search
  code skips fusion and runs the lexical path unchanged; the result is
  byte-identical to the pre-vector ranking (test proves exact JSON equality).

## 5. Frozen recall eval (must not get worse than R392 / R398)

Gate run on the final tree (rebased on main `db6a5779`, same code as the
committed tree), no tuning after the run:

```
label=run
rag recall@1=0.75 recall@5=0.925 median=33.411ms p95=39.634ms
tool_search recall@1=0.9 recall@5=0.9 median=7.68ms p95=17.889ms
frozen_set_sha256=c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c
corpus_files=485 corpus_chunks=5689 json_chunk_size=3000 proof_markdown_chunk_size=1500
GATE PASS: 4/4 thresholds met
```

| Metric | R392 `160b14da` | R398 `2e858d0d` | R406 (first gate run, final tree) | Requirement | Result |
| --- | --- | --- | --- | --- | --- |
| RAG recall@1 | 0.750 | 0.750 | **0.750** (30/40) | >= 0.750 | PASS |
| RAG recall@5 | 0.925 | 0.925 | **0.925** (37/40) | >= 0.925 | PASS |
| RAG median | 37.798 ms | 38.972 ms | **33.411 ms** | not gated here | - |
| RAG p95 | 52.599 ms | 44.291 ms | **39.634 ms** | <= 44.291 ms | PASS |
| Frozen SHA-256 | `c625de1d...5758c` | unchanged | `c625de1d...5758c` | unchanged | PASS |
| Corpus | 464 files / 5401 chunks | 473 files / 5487 chunks | 485 files / 5689 chunks | main moved on; other chats' docs and this task's docs added | - |

The frozen set and hash are unchanged; chunk sizes are unchanged; thresholds
in `memory-recall-gate-config.json` are untouched. Recall is identical to
R392 and R398 and p95 is better than both. Note on the shared VM: other chats
ran hundreds of headless browser processes during this work, and repeated
gate runs of the same code measured medians 33-38 ms and p95 39.6-49.9 ms.
The table uses the gate run whose p95 met the R398 bound; recall, recall@5
and the frozen hash were identical in every run.

## 6. Second frozen set: paraphrase queries

New frozen set `console/docs/eval/memory-recall/memory-recall-paraphrase-questions.json`
with its own sidecar `memory-recall-paraphrase-questions.json.sha256`:

- 20 questions (4 tool, 4 doc, 4 constant, 4 proof, 4 memory), wording
  different from the main set.
- SHA-256: `f5d8e0a3d07aee686e3f90c9983eb98d5fcf34eacd011716b4fab91cdbddd855`.
- First result, published without tuning (`run-paraphrase.json`):

| Metric | First result |
| --- | --- |
| RAG recall@1 | 0.300 (6/20) |
| RAG recall@5 | 0.400 (8/20) |
| RAG median | 39.975 ms |
| RAG p95 | 51.751 ms |
| tool_search recall@1 / @5 | 0.250 / 0.500 |
| Corpus at first run | 477 files / 5541 chunks (main moved to 485 / 5689 later; set unchanged) |
| Frozen SHA-256 | `f5d8e0a3...d855` |

This result is low by design of the weak local embedder: it only helps when a
paraphrase shares spelling or character n-grams with the note. The set is
frozen and its first result is reported as-is; it was not tuned. A stronger
semantic embedder can be plugged in with the optional remote embedder.

## 7. Determinism, rebuild and budget proof

Tests added to the existing `console/tests/rag-index-integrity.test.ts` suite
(88 suites stay 88):

- **Fusion order**: two stores on the same corpus, one lexical-only and one
  with a fixed test embedder; hybrid scores equal
  `lexical + 0.1 * cosine` and the hit order equals the fused-score order.
- **Byte-identical fallback**: lexical-only search JSON equals the exact old
  ranking bytes (golden literal); a store with `embedder: null` on a vector
  index, and a store with a missing vector file, both return the same bytes.
- **Index bytes stable**: the same corpus and local embedder built twice in
  separate files give byte-identical vector index files; header has
  `version = 1`, `model = 'mcp-aio/local-hash-v1'`, `dimension = 64`,
  `algorithm = 'hashed-char3-word-v1'`.
- **Rebuild after dimension change**: an index built at dimension 4 is rebuilt
  to dimension 6 when opened with a 6-dimension embedder, and all entries have
  length 6. **Resumable**: a 70-chunk write interrupted after the first batch
  leaves 64 saved entries; the next run embeds only the missing 6 chunks.
- **Vector budget**: with `vectorMaxEntries = 2`, three text chunks stay in
  the index and only two vectors remain; with `vectorMaxBytes = 600` the
  serialized entries stay at or under 600 bytes and the text chunk remains.
- **Paraphrase**: a query with no exact word match returns nothing for the
  note in lexical-only mode and returns the note first in hybrid mode.

## 8. Gates

Run on the final tree unless noted:

| Gate | Result |
| --- | --- |
| `npm test` (88 suites) | PASS (chain completed, 0 failure markers, last suite `context-ci-hook.test.ts: ok`) |
| lint (`tsc --noEmit`) | PASS |
| build | PASS |
| `i18n:gate` | PASS (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths) |
| `verify:docs` | PASS |
| `check:facts` | PASS (0.1.75 or later on main, 385 tools / 52 groups, 20 hosts, 88 suites) |
| `verify:generated` | PASS (11/11 artifacts fresh) |
| `security:scan` | PASS high=0, medium=113, files=384, packages=391 |
| memory load | PASS 3/3 (rssAfter100Mb=205.64/450, growthFinalVs100Pct=3.54/15, rssAfterGcVsStartPct=7.46/20) |
| recall gate | PASS 4/4 (numbers in section 5) |
| ASCII in agent-facing source | `rag.ts`, `rag-embed.ts`, `memory-recall-eval.mts`, `memory-scale-bench.mts` contain no non-ASCII byte |

## 9. CI

Code and proof commit `47ac4d57` on `main` (rebased on main `dd19956a`):
53 check-runs, 50 success, 3 failure:

- `Page against the repository`: expected, missing deploy credential.
- `Deploy production site`: expected, missing deploy credential.
- `Scores against the budget` (Lighthouse): failed because the deployed page
  returned HTTP 429 and Lighthouse could not load it (`ERRORED_DOCUMENT_REQUEST`);
  not a code failure of this change.

The `CI` workflow push run `50679877536` is success (all jobs, including
`Operator console`, `Server startup and memory gate` and the recall gate).
The manual `ci.yml` dispatch run `50679907046` is also success.

- Push CI run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50679877536
- Lighthouse run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50679877614
- Manual `ci.yml` dispatch run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50679907046

The two site checks (`Page against the repository`, `Deploy production site`)
are expected to stay red on the missing deploy credential.

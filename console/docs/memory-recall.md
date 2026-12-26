# Memory recall measurement and gate

The knowledge store is measured on a frozen 40-question set in
`console/docs/eval/memory-recall/` (10 tool, 10 doc, 8 constant, 6 proof and
6 memory-note questions; SHA-256
`c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c`,
checked against `memory-recall-questions.json.sha256`). The set and its
fixtures do not change between runs.

The temporary evaluation index allows 16,384 chunks and 32 MiB independently
of operator retention settings. Before scoring, the evaluator compares the
number of chunks ingested with the number retained. An empty or incomplete
index stops the run. Review capacity before interpreting recall scores.
Production retention limits are unchanged.

## Run the measurement

From `console/`:

```bash
npx tsx scripts/memory-recall-eval.mts
npx tsx scripts/memory-recall-eval.mts --label after --write docs/eval/memory-recall/run-after.json
```

The script verifies the frozen hash before it runs any query. Without flags it
is a measurement run and exits 0 even when metrics are poor, so the baseline is
never lost. It reports RAG recall@1, recall@5, median latency and p95 latency,
plus the same numbers for `tool_search`.

## Run the gate

Thresholds live in one file next to the script,
`console/scripts/memory-recall-gate-config.json`:

| Metric | Threshold |
| --- | --- |
| RAG recall@1 | >= 0.65 |
| RAG recall@5 | >= 0.85 |
| RAG median latency | <= 250 ms |
| RAG p95 latency | <= 400 ms |

From `console/`:

```bash
npx tsx scripts/memory-recall-eval.mts --gate
npx tsx scripts/memory-recall-eval.mts --gate --report=docs/eval/memory-recall/run-after.json
```

`--gate` prints each metric as PASS or FAIL and exits 1 when any threshold
breaks, naming every broken metric. `--gate --report=<file>` evaluates a saved
or artificial report without running queries; it checks that the report's
`frozenSet.sha256` matches the frozen set. The CI `Memory recall` job runs
`npx tsx scripts/memory-recall-eval.mts --gate --json` beside the console jobs,
not after them.

## When the gate fails

1. Read the `GATE FAIL:` line to see which metric broke and by how much.
2. Do not edit the frozen question set, relax the thresholds or lower a
   latency limit to get green. The frozen set and thresholds are fixed.
3. Check the recent change to indexing, tokenization, ranking, caching or
   corpus collection. A failing recall metric usually points at tokenizer or
   ranking changes; a failing latency metric points at index build, cache
   invalidation or corpus size.
4. Run the measurement with `--label` and `--write` to record the numbers,
   fix the cause or revert the change, and run `--gate` again on the same
   frozen set.
5. Record the before/after result in the task proof and CHANGELOG.

## Memory save dedupe and superseded facts (R344)

`memory_set` keeps the saved facts clean offline, with no model and no network.
Dedupe and supersession apply within the key's namespace: the parent path before
the last `/`. Keys in different parent paths (for example profile-prefixed keys
such as `profile-gateway/notes/runbook` and `profile-coding/notes/runbook`) are
separate namespaces and stay isolated (R461):

- **Duplicate on save**: a new fact in the same namespace whose content tokens
  are at or above the duplicate threshold (`DUPLICATE_JACCARD_THRESHOLD = 0.85`,
  multiset Jaccard over lowercase word/number tokens without general grammar
  stopwords) is not created as a second entry. Punctuation, casing and sentence
  order do not change the token multiset. The reply returns `action: "duplicate"`,
  `duplicate: true`, `duplicateOf` and `id` set to the existing note key,
  updates the existing note's `updatedAt`, and keeps one entry. The same value
  saved under another namespace creates the requested key instead of touching
  the existing note; a copy from `legacy/runbook` to `rescued/runbook` is a new
  note.
- **Contradiction on save**: a new fact in the same namespace with the same
  leading frame and a different content-only value tail (for example a
  different single value, numeric value or name) creates the new note and marks
  each older contradicting note in that namespace with `supersededBy: <new key>`.
  A contradiction in another namespace stays separate and active. The old note
  stays on disk and readable with `memory_get` and `memory_list`; it is never deleted. The
  reply has `action: "created"`, `duplicate: false`, `superseded: [old keys]`
  and a message naming what happened. If the new fact is saved under the same
  key as the contradicting old fact, the new fact gets a derived key
  (`<key>~2`, then `~3`, ...) and the old note stays at its original key with
  `supersededBy` set to the new key, so the old note is still readable.
- **Search flag**: `memory_search` hides notes with `supersededBy` set by
  default and returns the new note. Pass `includeSuperseded: true` in the
  request to include superseded notes too; the flag is in the tool input
  schema and defaults to `false`. Compact and full hits carry the note's
  `supersededBy` value, and `memory_list` full rows include it as well.

The rules use general token overlap and general grammar frames (copulas,
scalar verbs and prepositions), not rules keyed on specific text, ids or tool
names. Pairs that share only a topic (for example different attributes,
compatible verbs such as `uses`/`has`, or an added value word) stay separate
and active. The frame boundaries are general constants next to the duplicate
threshold: one subject content token before a copula or scalar verb, and two
content tokens before a prepositional frame. Boundary tests live in
`console/tests/state.test.ts` and use artificial values, no wall-clock timing
and no network.


## Ranking changes (R359)

R359 raises offline recall on the frozen 40-question set with general,
deterministic methods only. The frozen set, its hash, the gate thresholds, the
tool count and the `memory_search` response shape stay the same.

- **BM25F-style fields**: body, title path (`RAG_TITLE_WEIGHT = 1.5`) and
  markdown headings (`RAG_HEADING_WEIGHT = 0.3`) with one weighted length
  normalisation (`k1 = 1.5`, `b = 0.75`) and trigram weight `3.0`.
- **Same-file repeat penalty** (`RAG_SAME_FILE_PENALTY = 0.72`): each repeated
  chunk from the same file gets a fixed factor.
- **Short-quoted keyword-list penalty** (`RAG_LIST_PENALTY = 0.65`, density
  floor `0.4`, range `0.5`): chunks dominated by short quoted literals (alias
  or synonym tables) get a bounded score reduction.
- **Section-boundary trimming**: an overflowing markdown chunk that is at
  least 60% full ends before its last inner heading; the next chunk starts at
  that heading and overlap never crosses a heading.
- **Query-only PL→EN map and synonyms** in
  `agent-env-mcp-server/src/store/rag-lexicon.ts`: Polish base words map to
  English on the query side only, and two general English synonym groups
  (`latest/recent/newest`, `const/constant/define/defined/definition`) expand
  the query only. Indexed text keeps legacy alias + plural normalisation.
  No network or model is used.
- **Light stemming backoff without a new dependency**: `ragStem` strips common
  English suffixes; a query term with document frequency 0 adds its stem as an
  extra term while the exact term stays first.
- **Deterministic order and minimum score**: sort by score, then path/title,
  chunk index and document id; a hit must satisfy `score > RAG_MIN_SCORE`
  (`0.12`).

Measured on the frozen set: recall@1 0.675 → 0.725, recall@5 0.875 → 0.925,
median 64.0 → 54.8 ms, p95 80.7 → 72.7 ms. Tests live in the existing
`console/tests/rag-index-integrity.test.ts` suite (88 suites stay 88). Proof
with the metric table and every recall@1 miss (top 3 before/after and reason):
`console/docs/proof/r359-memory-recall.md`.

## Hybrid vector memory (R406)

Ranking by exact words stays the default and keeps working with no key and no
network. A vector index sits beside the lexical index and adds a second signal.

- **Embedder interface** in
  `console/agent-env-mcp-server/src/store/rag-embed.ts`:
  `RagEmbedder { model, dimension, algorithm, version, embed(texts) }`.
- **Built-in local embedder** (`LocalRagEmbedder`, default): deterministic,
  no new dependency, no network, no key. It hashes character 3-grams and words
  into a fixed dimension `RAG_LOCAL_EMBED_DIM = 64`, with algorithm name
  `RAG_LOCAL_EMBED_ALGORITHM = 'hashed-char3-word-v1'` and model name
  `RAG_LOCAL_EMBED_MODEL = 'mcp-aio/local-hash-v1'`. It is weak on meaning: it
  captures spelling, word and character overlap, not synonyms or concepts. A
  paraphrase with no shared word or character n-gram gets no help from it.
- **Optional remote embedder** (`RemoteRagEmbedder`, off by default): calls
  the owner's configured AI provider (`inference-providers.json`) with the
  provider's saved key or environment key. Optional settings, none required:
  `AGENT_ENV_RAG_EMBEDDINGS=local|remote|off` (default `local`),
  `AGENT_ENV_RAG_EMBED_PROVIDER=<provider id>`,
  `AGENT_ENV_RAG_EMBED_MODEL=<embedding model>`,
  `AGENT_ENV_RAG_EMBED_DIM=<dimension>` (learned from the first response when
  unset). Only `openai-compatible` and `gemini` formats support embeddings.
  Remote mode with no configured provider or key falls back to lexical-only.
- **Vector index** is stored beside the lexical index as
  `rag-index.json.vectors.json`. It stores `version`, `model`, `dimension`,
  `algorithm` and one entry per chunk with a chunk text hash. It is updated on
  writes and deletes, never rebuilt on search. A change of model, dimension,
  algorithm or version triggers a rebuild; the header and each batch of
  `RAG_EMBED_BATCH = 64` entries are saved, so an interrupted rebuild resumes
  from the saved entries.
- **Own budget**: vectors have their own named cap
  `RAG_VECTOR_MAX_ENTRIES = 8192` and `RAG_VECTOR_MAX_BYTES = 12 MiB` of
  serialized entries. When vectors pass the cap the lowest-value vectors are
  dropped; text chunks and the R398 text budget are untouched.
- **Fusion rule**: fused score = `RAG_FUSION_LEXICAL_WEIGHT * lexicalScore`
  (`1`) + `RAG_FUSION_VECTOR_WEIGHT * cosine` (`0.1`). A vector-only hit
  needs cosine `>= RAG_VECTOR_MIN_COSINE = 0.4`, at most
  `RAG_VECTOR_CANDIDATE_LIMIT = 60` per query, and scores
  `0.1 * cosine * listFactor`. The same-file penalty, deterministic sort,
  excerpt and hit shape stay the same. When no embedder or no matching vector
  index is available, search runs the lexical code path unchanged and returns
  byte-identical results to the pre-vector ranking.
- **Second frozen set**: `console/docs/eval/memory-recall/memory-recall-paraphrase-questions.json`
  with its own `.sha256` sidecar (20 paraphrase queries, SHA-256
  `f5d8e0a3d07aee686e3f90c9983eb98d5fcf34eacd011716b4fab91cdbddd855`). Run it
  with `npx tsx scripts/memory-recall-eval.mts --set=paraphrase --label paraphrase-first --write docs/eval/memory-recall/run-paraphrase.json`.
  The first published result is in `run-paraphrase.json` and
  `console/docs/proof/r406-vector-memory.md`.
- **R408 refinement**: the defaults are now the refined local embedder
  (`mcp-aio/local-hash-v2-d128`, dimension 128, int8 storage, word bigrams
  and query-side bilingual glossary), the normalized fusion
  `lexical / (lexical + 5) + 1.0 * cosine`, and the visibility command
  `npm run memory:vector-status`. See [vector-memory.md](vector-memory.md) and
  `console/docs/proof/r408-vector-refine.md` for the dev and frozen tables.

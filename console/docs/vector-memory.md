# Vector memory (R408)

R406 added a small local vector side to memory search. R408 makes that local
embedder better on the development query set, stores vectors in int8, and
reports the vector state with one command. The lexical-only path stays
byte-identical to the old ranking, and the R398 and R406 budgets are unchanged.

## Local embedder

The default local embedder is `LocalRagEmbedder` with profile `combined`:

- **Name**: `mcp-aio/local-hash-v2-d128`
- **Algorithm**: `hashed-char3-word-bigram-glossary-v2`
- **Dimension**: `RAG_LOCAL_EMBED_DIM_V2 = 128`
- **Storage**: `int8` by default (`quantization: 'int8'`, scale 127)
- **Features**: hashed words, character 3-grams, adjacent word bigrams and
  query-side bilingual glossary expansions (Polish to English and English to
  Polish) plus the R359 synonym and plural variants. Documents use the plain
  text features; queries add expansions (`embedQuerySync`). This asymmetry
  lets a Polish query match an English note and the reverse.
- **Same model metadata**: the model, dimension, algorithm and quantization
  are stored in the vector index header. A change to any of them triggers a
  rebuild on the next write or startup.
- **What stays weak**: it still has no learned concepts, no context and no
  synonyms outside the built-in glossary and lexicon. A hit needs a shared
  word, character n-gram or glossary term. On the dev set (6,034 chunks), Polish
  queries to English notes reach recall@1 0.000 and recall@5 0.250; English
  queries to Polish notes reach 0.125 and 0.625. Polish recall@1 is still
  0.000.

## Storage and size

The vector index is stored beside the lexical index as
`rag-index.json.vectors.json`. Its header has `version`, `model`, `dimension`,
`algorithm` and `quantization`; each entry has `chunkId`, `textHash` and
`vector`.

- int8 stores each dimension as one signed byte in `[-127, 127]`.
- Vector budget is unchanged: `RAG_VECTOR_MAX_ENTRIES = 8192` and
  `RAG_VECTOR_MAX_BYTES = 12 MiB` of serialized entries.
- On the 24-question dev corpus (6,034 chunks), the combined 128-dimension
  index is 7,410,747 bytes as float and 2,615,941 bytes as int8 (-64.7%). Dev
  recall@1 is 0.083 for both; recall@5 is 0.458 for int8 and 0.417 for float,
  so int8 has no recall loss (loss 0.000, limit 0.01).
- At 10,000 notes (`console/scripts/memory-scale-bench.mts`), the vector entry
  cap is 8192. R406 v1 float holds 8192 entries in 4,892,040 bytes. The R408
  d128 int8 file keeps 8192 entries in 3,424,263 bytes; the R408 d128 float
  file is 8,313,166 bytes. So the refined index is 30% smaller than R406 v1
  and 59% smaller than the same model in float.

## Update, rebuild and remote cost

- **Adding one note**: the write embeds only new or changed chunks. Unchanged
  chunks keep their `textHash` and are not embedded again. The 1,000-note bench
  measures `addNoteEmbeddedTexts = 1` (44.6 ms on the shared VM).
- **Rebuild**: a change of model, dimension, algorithm, version or quantization
  rebuilds in batches of `RAG_EMBED_BATCH = 64`. The header and each batch are
  saved, so an interrupted rebuild resumes from the saved entries. On 10,000
  notes, an interrupted rebuild saves the first 64 entries in 38.7 ms; the
  resumed run embeds the other 9,936 in 6,163.9 ms, 6,202.6 ms in total. The
  same rebuild in float takes 14,699.6 ms.
- **Remote embedder**: still optional and off unless
  `AGENT_ENV_RAG_EMBEDDINGS=remote`. Tokens are counted with `gpt-tokenizer`
  over the 10,000-note fixture: 449,014 input tokens. At the documented
  `text-embedding-3-small` rate of USD 0.02 per 1M input tokens, that is about
  USD 0.00898 per 10,000 notes. A second run with unchanged notes sends 0
  tokens and costs USD 0, because the text hash cache skips every unchanged
  note. Real prices depend on the provider and model the owner selects.

## Ranking rule

Two lines:

1. A lexical hit is scored `lexical / (lexical + 5) + w * cosine`
   (`RAG_FUSION_LEXICAL_SCALE = 5`): `w = 0.2` for ASCII queries
   (`RAG_FUSION_LEXICAL_COSINE_WEIGHT`) and `w = 1.0` for queries with
   non-ASCII letters (`RAG_FUSION_BILINGUAL_COSINE_WEIGHT`); the strongest
   lexical hit stays above other lexical hits unless a lower hit is within 5%
   of its raw lexical score and leads its cosine by at least 0.2
   (`RAG_FUSION_OVERTAKE_RAW_RATIO`, `RAG_FUSION_OVERTAKE_COSINE_MARGIN`).
2. A vector-only hit needs `cosine >= RAG_VECTOR_MIN_COSINE = 0.25` and a
   shared character trigram with a query token or bilingual expansion term;
   it scores `1.0 * cosine * listFactor` (`RAG_FUSION_VECTOR_WEIGHT = 1.0`),
   with at most `RAG_VECTOR_CANDIDATE_LIMIT = 60` per query.

The same-file penalty, deterministic sort, excerpt and hit shape are
unchanged. When no embedder or no matching vector index is available, search
runs the lexical code path unchanged and returns the same bytes as before.

Why these weights: on the dev set the refined embedder raised raw vector-only
recall@5 from 0.083 to 0.250. A strong uniform cosine weight gave dev
recall@1 0.125 / recall@5 0.542, but on the frozen 40-question set it demoted
lexical rank-1 hits (recall@1 0.525, recall@5 0.875). The final rule keeps the
strongest lexical hit first and uses `w = 0.2` on ASCII queries; `w = 1.0` is
used only for non-ASCII Polish queries where lexical overlap is weaker. Final
dev result: recall@1 0.083 / recall@5 0.458 (lexical-only 0.083 / 0.208;
R406 0.083 / 0.208), keyword-free 0.000 / 0.125 (lexical-only 0.000 / 0.000)
and `pl-en` 0.000 / 0.250. Frozen gate on the 511-file / 6,034-chunk corpus:
recall@1 0.750, recall@5 0.925 (see the proof).

## Visibility

One command prints the vector state:

```bash
cd console
npm run memory:vector-status
npx tsx scripts/rag-vector-status.mts --index=/path/to/rag-index.json --json
```

It reports the embedder name, profile, dimension, quantization, vector count,
usable count, bytes against `RAG_VECTOR_MAX_BYTES`, vector index file size,
chunks, pending chunks, rebuild state and whether search is `hybrid` or
`lexical`.

The environment-independent check needs no provider key and ignores embedding
environment variables:

```bash
cd console
npm run memory:vector-check
```

It builds a small temporary index with the local embedder, prints the same
fields and exits non-zero if any invariant is wrong.

## Development set

The development set is separate from both frozen sets:
`console/docs/eval/memory-recall/memory-recall-dev-questions.json` with
`.sha256` sidecar (24 questions: 8 English paraphrase, 8 Polish queries to
English notes, 8 English queries to Polish notes; SHA-256
`50e93bd63ad8d7e4d8aa3958001c4d3c4d443698c2ae82ab912dec97323c09be`). Run it
with:

```bash
cd console
npx tsx scripts/memory-dev-eval.mts --variant=all
```

See `console/docs/proof/r408-vector-refine.md` for every before and after
table, per-language recall, the 10,000-note benchmark and the frozen eval
results.

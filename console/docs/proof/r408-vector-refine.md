# R408 vector memory refinement - proof

Scope: refine the R406 local vector memory. No version bump, no publish, no
tag, no force push. R398 text caps (`RAG_INDEX_MAX_CHUNKS = 8192`,
`RAG_INDEX_MAX_BYTES = 16 MiB`), the R406 vector budget (8192 entries /
12 MiB) and the lexical-only fallback bytes are unchanged. The deploy
workflow, release keys, site, console UI, auto-update and federation code are
not touched.

## 1. Development set (separate from both frozen sets)

File: `console/docs/eval/memory-recall/memory-recall-dev-questions.json`.
Sidecar: `memory-recall-dev-questions.json.sha256`.
SHA-256: `50e93bd63ad8d7e4d8aa3958001c4d3c4d443698c2ae82ab912dec97323c09be`.

24 questions, counted by pair:

| Pair | Questions | Meaning |
| --- | ---: | --- |
| `en-en` | 8 | English paraphrase query to English note |
| `pl-en` | 8 | Polish query to English note |
| `en-pl` | 8 | English query to Polish note |

The dev corpus has 5,725 chunks from 489 files (the frozen eval skip list also
skips this proof file). Harness: `console/scripts/memory-dev-eval.mts`. It
checks the sidecar hash before any query, builds the lexical index once with
`embedder: null`, writes each candidate vector file and runs `RagStore`.
`keywordFree` marks a query with no shared raw query word in the expected
document; exact lexical matching gives 0 hits on those queries.

## 2. Embedder candidates, one at a time

All candidates use the same dev set and corpus. "Vector-only" ranks all chunks
by cosine, with no lexical score. "Fused" applies the candidate fusion weights
at screening (weight 1.5, lexical scale 5, cosine floor 0.25); the final
choice and its weight are in section 4. Baseline is R406 v1 at weight 0.1,
linear lexical scale 0 and cosine floor 0.4.

| Candidate | Model | Dim | Storage | Dev file bytes | Vector-only r@1 | Vector-only r@5 | Fused r@1 | Fused r@5 |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| R406 baseline | `local-hash-v1` | 64 | float | 3,789,433 | 0.000 | 0.083 | 0.083 | 0.208 |
| R406 v1 + screening fusion | `local-hash-v1` | 64 | float | 3,789,433 | 0.000 | 0.083 | 0.083 | 0.250 |
| + word bigrams only | `local-hash-bigram-v1` | 64 | float | 3,834,452 | 0.000 | 0.125 | 0.083 | 0.208 |
| + bilingual glossary only | `local-hash-glossary-v1` | 64 | float | 3,789,451 | 0.000 | 0.042 | 0.083 | 0.417 |
| + glossary at 256 dims | `local-hash-glossary-v1-d256` | 256 | int8 | 4,193,647 | 0.125 | 0.417 | 0.042 | 0.458 |
| v1 at 256 dims | `local-hash-v1-d256` | 256 | int8 | 4,193,629 | 0.000 | 0.167 | 0.042 | 0.292 |
| combined (bigrams + glossary) | `local-hash-v2-d256` | 256 | int8 | 4,241,605 | 0.083 | 0.333 | 0.083 | 0.500 |
| **combined, chosen dim** | **`local-hash-v2-d128`** | **128** | **int8** | **2,481,585** | **0.042** | **0.250** | **0.125** | **0.542** |
| combined, same model float | `local-hash-v2-d128` | 128 | float | 7,027,546 | 0.042 | 0.250 | 0.125 | 0.542 |

What the dev set showed:

- **Word bigrams**: raw vector-only recall@5 moved 0.083 -> 0.125; fused
  recall did not improve alone. Kept only as part of `combined`.
- **Bilingual glossary (query/document asymmetry)**: dev fused recall@5 moved
  0.208 -> 0.417 at 64 dims; Polish->English fused recall@5 moved 0.000 ->
  0.125 and English->Polish 0.375 -> 0.625. Median target cosine moved 0.311
  -> 0.372 before the final glossary forms. Kept.
- **Dimension**: 64 dims collide more; 256 dims gave higher raw vector-only
  recall@5 (0.333 combined, 0.417 glossary) but lower fused recall@5 (0.500)
  than 128 dims (0.542) and twice the file size. Kept 128 dims.
- **Combined**: bigrams plus glossary and 128 dims is the best fused dev
  result, and the smallest of the improved candidates.
- **int8 compression**: same recall as float on dev (loss 0.000, limit 0.01);
  dev file 7,027,546 -> 2,481,585 bytes (-64.7%). Kept as the default.

What stays weak:

- The local embedder has no learned meaning, context or synonyms outside the
  built-in glossary. A hit needs shared words, character n-grams or glossary
  terms.
- Polish queries to English notes still reach only recall@1 0.000 and
  recall@5 0.250. English queries to Polish notes reach 0.250 / 0.875.
- Overall Polish recall@1 is 0.000; some exact-word lexical hits are demoted
  when a vector hit is close (dev-en-04 ranked 2 instead of lexical 1).

## 3. Per-language and keyword-free dev results

| Slice | Questions | Lexical-only r@1 | Lexical-only r@5 | R406 baseline r@1 | R406 baseline r@5 | Final r@1 | Final r@5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 24 | 0.083 | 0.208 | 0.083 | 0.208 | **0.125** | **0.542** |
| English (`en`) | 16 | - | - | 0.125 | 0.313 | **0.188** | **0.688** |
| Polish (`pl`) | 8 | - | - | 0.000 | 0.000 | **0.000** | **0.250** |
| `en-en` | 8 | - | - | 0.125 | 0.250 | 0.125 | 0.500 |
| `pl-en` | 8 | - | - | 0.000 | 0.000 | 0.000 | 0.250 |
| `en-pl` | 8 | - | - | 0.125 | 0.375 | 0.250 | 0.875 |
| Keyword-free (no shared raw word) | 8 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | **0.250** |

A keyword-free hit does not come from an exact keyword only: the vector side
finds the note, and a vector-only hit is allowed only when it shares at least
one character trigram with a non-stopword query token or a bilingual expansion
term. That rule keeps unrelated hash-collision chunks out. New final hits
include `dev-en-03`, `dev-en-05`, `dev-plen-03`, `dev-plen-08`, `dev-enpl-02`,
`dev-enpl-03` and `dev-enpl-05`; the keyword-free r@5 is 0.250 against 0.000
for lexical-only.

## 4. Ranking rule and weights

Final rule, two lines:

1. Fused lexical hit score = `lexical / (lexical + 5) + 1.0 * cosine`
   (`RAG_FUSION_LEXICAL_SCALE = 5`, `RAG_FUSION_VECTOR_WEIGHT = 1.0`).
2. Vector-only hit score = `1.0 * cosine * listFactor`; it needs
   `cosine >= RAG_VECTOR_MIN_COSINE = 0.25`, a shared character trigram with a
   query token or bilingual expansion term, and at most
   `RAG_VECTOR_CANDIDATE_LIMIT = 60` hits per query.

Weight grid on the final d128 int8 embedder (same 5,725-chunk dev corpus):

| Vector weight | Dev r@1 | Dev r@5 | Keyword-free r@5 | Note |
| ---: | ---: | ---: | ---: | --- |
| 0.5 | 0.083 | 0.417 | 0.000 | weaker than best |
| **1.0** | **0.125** | **0.542** | **0.250** | **chosen: smallest weight at best recall** |
| 1.5 | 0.125 | 0.542 | 0.250 | tie with 1.0, more vector influence |
| 2.0 | 0.125 | 0.542 | 0.250 | tie; `en-en` 0.250 r@1 but `en-pl` r@1 0.125 |

Dev reason: 1.0 is the smallest weight that reaches the best dev recall@1
(0.125) and recall@5 (0.542), so lexical ranking keeps the most influence.
Lexical-only fallback bytes are unchanged (R406 golden test still passes).

## 5. Size, speed, update and remote cost at 10,000 notes

Benchmark: `npx tsx scripts/memory-scale-bench.mts --sizes=10000 ...` from
`console/`; read-only fixture of 10,000 notes (1 chunk per note). The R398
text cap keeps the production index at 8192 chunks and the R406 vector cap
keeps 8192 vectors.

| Index at 10,000 notes | Vectors kept | Vector file bytes | Median search | p95 search (30 queries) |
| --- | ---: | ---: | ---: | ---: |
| R406 v1 float (before) | 8,192 | 4,892,040 | 16.439 ms | 25.581 ms |
| R408 d128 float (same model) | 8,192 | 8,313,166 | 15.817 ms | 32.281 ms |
| **R408 d128 int8 (after)** | **8,192** | **3,424,263** | **18.452 ms** | **25.545 ms** |

R408 int8 is 30% smaller than R406 v1 and 59% smaller than the same d128
model in float, and keeps all 8,192 vectors. Search time stays in the same
20-40 ms range on the shared VM; run-to-run p95 varies by several ms between
runs.

Update cost:

| Measurement | Result |
| --- | ---: |
| Add one note at 1,000 notes: texts embedded | 1 |
| Add one note at 1,000 notes: time | 44.649 ms |
| Add one note at 10,000 notes | refused by R398 chunk cap (10,000 > 8192); read-only fixture, not changed |
| Rebuild 10,000 notes (int8): first saved batch before interruption | 64 entries, 38.663 ms |
| Rebuild resume: remaining texts embedded | 9,936 |
| Rebuild resume: remaining time | 6,163.928 ms |
| Rebuild total (int8) | 6,202.591 ms |
| Rebuild total (d128 float) | 14,699.555 ms |
| Unchanged note: embedded again? | no (textHash cache; unit test embeds 0) |

Remote embedder (owner's API provider):

| Measurement per 10,000 notes | Result |
| --- | ---: |
| Input tokens (gpt-tokenizer over fixture) | 449,014 |
| Cost at USD 0.02 / 1M input tokens (`text-embedding-3-small` rate) | USD 0.00898 |
| Second run, all notes unchanged: tokens / cost | 0 / USD 0 |

No provider key is configured here, so the remote cost is a token-based
estimate at the documented rate. Real cost depends on the configured provider
and model. The text hash cache skips unchanged notes, so an unchanged note is
never embedded twice.

## 6. Visibility and docs

- Command: `npm run memory:vector-status` (or
  `npx tsx scripts/rag-vector-status.mts --index=<file> --json`). It reports
  embedder name, profile, dimension, quantization, vector count, usable count,
  bytes against the 12 MiB budget, vector file size, chunk count, pending
  chunks, rebuild state and `hybrid` or `lexical` search mode.
- Environment-independent check: `npm run memory:vector-check`
  (`npx tsx scripts/rag-vector-status.mts --check --embedder=local`). It
  builds a three-note temporary index with the local embedder, prints the same
  fields and exits 0 only when all invariants hold. Result here: PASS.
- Docs page: `console/docs/vector-memory.md`, linked from
  `console/docs/memory-recall.md` and the console documentation index
  `console/docs/README.md`.

## 7. Gates and tests

All commands below run on the committed tree unless marked before commit.

| Gate | Result |
| --- | --- |
| `npm test` (including `tests/rag-index-integrity.test.ts`, 88 suites) | pass (log ends clean; all suites and evals passed, no failure lines) |
| `npm run lint` (`tsc --noEmit`) | pass |
| `npm run build` | pass (client and server bundles written) |
| `npm run i18n:gate` | pass (115 UI files + server files, 101 allowlisted texts) |
| `npm run verify:docs` (from `agent-env-mcp-server/`) | pass (29 files, every link/anchor/number matches) |
| `npm run check:facts` (from repo root, `MCP_AIO_DIR=.`) | pass (0.1.75, 382 tools / 52 groups, 88 suites) |
| `npm run verify:generated` | pass (11/11 artifacts fresh; `src/build-id.ts` refreshed) |
| `npm run security:scan` | pass (high=0, medium=113, 387 files, 391 packages, surface pin/manifest match) |
| `memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | 3/3 pass (rssAfter100Mb 133.74 MB / 450, growth 3.55% / 15, gc 16.12% / 20) |
| Recall gate `memory-recall-eval.mts --gate --no-json` | FROZEN_GATE_RESULT |
| Paraphrase set `memory-recall-eval.mts --set=paraphrase --label paraphrase-first --write docs/eval/memory-recall/run-paraphrase.json --no-json` | FROZEN_PARA_RESULT |

## 8. Frozen evals (first run on the committed tree, no tuning)

FROZEN_TABLES

## 9. CI

CI_URL_PLACEHOLDER

The two site checks stay red on the deploy credential (expected on this
branch). All other checks are reported from the GitHub check-runs API.

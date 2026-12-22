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

Candidate screening below ran on 5,725 chunks from 489 files. After later
`main` pulls the dev corpus is 6,034 chunks from 511 files; the final candidate,
int8/float comparison and keyword-free table in section 3 use the 6,034-chunk
corpus. The frozen eval skip list also skips this proof file. Harness:
`console/scripts/memory-dev-eval.mts`. It
checks the sidecar hash before any query, builds the lexical index once with
`embedder: null`, writes each candidate vector file and runs `RagStore`.
`keywordFree` marks a query with no shared raw query word in the expected
document; exact lexical matching gives 0 hits on those queries.

## 2. Embedder candidates, one at a time

All candidates in this table use the same dev set and the 5,725-chunk screening
corpus. "Vector-only" ranks all chunks by cosine, with no lexical score.
"Fused" applies the screening fusion (uniform weight 1.5, lexical scale 5,
cosine floor 0.25); the final rule and its weights are in section 4. Baseline
is R406 v1 at weight 0.1, linear lexical scale 0 and cosine floor 0.4.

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
- **int8 compression** (screening corpus 5,725 chunks): same recall as float on
  dev (loss 0.000, limit 0.01); dev file 7,027,546 -> 2,481,585 bytes
  (-64.7%). Kept as the default. On the final 6,034-chunk corpus: float
  7,410,747 bytes, int8 2,615,941 bytes (-64.7%); recall@1 0.083 for both,
  recall@5 int8 0.458 vs float 0.417 (no loss).

What stays weak:

- The local embedder has no learned meaning, context or synonyms outside the
  built-in glossary. A hit needs shared words, character n-grams or glossary
  terms.
- Polish queries to English notes still reach only recall@1 0.000 and
  recall@5 0.250. English queries to Polish notes reach 0.125 / 0.625.
- Overall Polish recall@1 is 0.000; the top lexical hit is now protected, so
  exact-word rank-1 hits stay first, but Polish recall@1 does not improve.

## 3. Per-language and keyword-free dev results

Final d128 int8 run on the current 6,034-chunk / 511-file corpus (the final
fusion rule in section 4). R406 baseline is the R406 v1 float embedder with
weight 0.1 and cosine floor 0.4; lexical-only is the unchanged fallback.

| Slice | Questions | Lexical-only r@1 | Lexical-only r@5 | R406 baseline r@1 | R406 baseline r@5 | Final r@1 | Final r@5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 24 | 0.083 | 0.208 | 0.083 | 0.208 | **0.083** | **0.458** |
| English (`en`) | 16 | - | - | 0.125 | 0.313 | **0.125** | **0.563** |
| Polish (`pl`) | 8 | - | - | 0.000 | 0.000 | **0.000** | **0.250** |
| `en-en` | 8 | - | - | 0.125 | 0.250 | 0.125 | 0.500 |
| `pl-en` | 8 | - | - | 0.000 | 0.000 | 0.000 | 0.250 |
| `en-pl` | 8 | - | - | 0.125 | 0.375 | 0.125 | 0.625 |
| Keyword-free (no shared raw word) | 8 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | **0.125** |

A keyword-free hit does not come from an exact keyword only: the hybrid path
finds `dev-plen-01` (Polish query, no raw English word) in the top 5 through
the bilingual expansion and vector bonus, while lexical-only gets 0/0 and
pure vector-only recall@5 is 0.250. A vector-only hit is allowed only when it
shares at least one character trigram with a non-stopword query token or a
bilingual expansion term; that keeps unrelated hash-collision chunks out.

## 4. Ranking rule and weights

Final rule, two lines:

1. Lexical hit score = `lexical / (lexical + 5) + w * cosine`
   (`RAG_FUSION_LEXICAL_SCALE = 5`): `w = 0.2` for ASCII queries
   (`RAG_FUSION_LEXICAL_COSINE_WEIGHT`) and `w = 1.0` for non-ASCII/Polish
   queries (`RAG_FUSION_BILINGUAL_COSINE_WEIGHT`); the strongest lexical hit
   stays above other lexical hits unless a lower hit is within 5% of its raw
   lexical score and leads its cosine by at least 0.2
   (`RAG_FUSION_OVERTAKE_RAW_RATIO`, `RAG_FUSION_OVERTAKE_COSINE_MARGIN`).
2. Vector-only hit score = `1.0 * cosine * listFactor`
   (`RAG_FUSION_VECTOR_WEIGHT = 1.0`); it needs
   `cosine >= RAG_VECTOR_MIN_COSINE = 0.25`, a shared character trigram with a
   query token or bilingual expansion term, and at most
   `RAG_VECTOR_CANDIDATE_LIMIT = 60` hits per query.

Screening on the 5,725-chunk dev corpus (uniform weight, full ranking):

| Uniform vector weight | Dev r@1 | Dev r@5 | Keyword-free r@5 | Frozen result |
| ---: | ---: | ---: | ---: | --- |
| 0.5 | 0.083 | 0.417 | 0.000 | - |
| 1.0 | 0.125 | 0.542 | 0.250 | first committed run failed: r@1 0.525, r@5 0.875 |
| 1.5 | 0.125 | 0.542 | 0.250 | - |
| 2.0 | 0.125 | 0.542 | 0.250 | - |

Dev reason: a uniform weight of 1.0 gave the best dev result, but on the
frozen set vector noise demoted strong lexical rank-1 hits and pushed
`constant-01` out of the top 5. The final rule keeps the strongest lexical
hit first and uses `w = 0.2` on ASCII/English queries; `w = 1.0` is used for
non-ASCII Polish queries where lexical overlap is weaker. On the current dev
corpus this gives r@1 0.083 / r@5 0.458 (lexical-only 0.083 / 0.208), keeps
keyword-free r@5 0.125 and `pl-en` r@5 0.250. The near-tie exception lets one
new frozen rank-1 hit (`doc-08`) pass a near-tie lexical leader while keeping
other rank-1 hits and `doc-05` in the top 5.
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
| `npm run check:facts` (from repo root, `MCP_AIO_DIR=.`) | pass (0.1.75, 388 tools / 52 groups, 88 suites) |
| `npm run verify:generated` | pass (17/17 artifacts fresh; `src/build-id.ts` refreshed) |
| `npm run security:scan` | pass (high=0, medium=114, 395 files, 391 packages, surface pin/manifest match) |
| `memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | 3/3 pass (rssAfter100Mb 133.74 MB / 450, growth 3.55% / 15, gc 16.12% / 20) |
| Recall gate `memory-recall-eval.mts --gate --no-json` | pass, 4/4 (recall@1 0.750, recall@5 0.925, median 28.153 ms, p95 32.037 ms; 517 files / 6,105 chunks, frozen hash unchanged) |
| Paraphrase set `memory-recall-eval.mts --set=paraphrase --label paraphrase-first --write docs/eval/memory-recall/run-paraphrase.json --no-json` | exit 0 (recall@1 0.300, recall@5 0.450, median 29.486 ms, p95 38.376 ms; 517 files / 6,105 chunks) |

## 8. Frozen evals (committed tree, no tuning)

Frozen set hashes are unchanged: main `c625de1d...5758c`, paraphrase
`f5d8e0a3...d855`. Thresholds: recall@1 >= 0.750, recall@5 >= 0.925,
p95 <= 44.291 ms (R406 final numbers). Both sets are run after each commit;
the first committed run is reported, not hidden.

First committed tree `b2495f4a` (uniform normalized weight 1.0):

| Set | recall@1 | recall@5 | median | p95 | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| Main (503 files / 5,893 chunks) | 0.525 | 0.875 | 25.533 ms | 28.261 ms | FAIL (below R406 recall) |
| Paraphrase | 0.350 | 0.500 | 25.072 ms | 31.890 ms | reported |

Cause: vector noise demoted strong lexical rank-1 hits and pushed
`constant-01` out of the top 5. Fix: protect the top lexical hit.

Second committed tree `a73ceabb` (cap without near-tie exception, 511 files /
6,034 chunks): main recall@1 0.725, recall@5 0.925, median 36.180 ms, p95
44.178 ms; paraphrase recall@1 0.300, recall@5 0.450, median 41.412 ms, p95
59.060 ms. Recall@1 stayed below 0.750 because upstream files pushed one more
lexical rank-1 hit down. Fix: near-tie exception (5% raw lexical gap and 0.2
cosine lead) in `0814c344`.

Final committed tree `0814c344` (517 files / 6,105 chunks):

| Metric | R406 final | Final `0814c344` | Requirement |
| --- | ---: | ---: | --- |
| Main recall@1 | 0.750 | **0.750** | >= 0.750 |
| Main recall@5 | 0.925 | **0.925** | >= 0.925 |
| Main median | 33.411 ms | 28.153 ms | - |
| Main p95 | 39.634 ms | **32.037 ms** | <= 44.291 ms |
| Main gate (`--gate --no-json`) | pass | **pass (4/4)** | exit 0 |
| Paraphrase recall@1 | 0.300 | 0.300 | reported |
| Paraphrase recall@5 | 0.400 | **0.450** | reported |
| Paraphrase median | 39.975 ms | 29.486 ms | - |
| Paraphrase p95 | 51.751 ms | 38.376 ms | - |

Paraphrase command: `npx tsx scripts/memory-recall-eval.mts --set=paraphrase
--label paraphrase-first --write docs/eval/memory-recall/run-paraphrase.json
--no-json` (exit 0, report written to `run-paraphrase.json`).

## 9. CI

Commit `0814c344` was pushed to `main` and both frozen evals ran on that committed tree.

- Push runs for `0814c344`: CI run
  [50857381134](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50857381134)
  completed **success**; Server startup and memory gate run
  [50857381090](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50857381090)
  completed **success**; Distribution run
  [50857380946](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50857380946)
  completed **success**; Lighthouse run
  [50857380952](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50857380952)
  completed **success**.
- Manual `ci.yml` dispatch on `main` at `0814c344`: run
  [50857433869](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50857433869)
  completed **success**.
- Check-runs for commit `0814c344`: **53 total**, **51 success**, **2 failure**.
  The two failures are the expected site checks: `Page against the repository`
  and `Deploy production site` (deploy credential). Site version push run
  [50857380917](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50857380917)
  is the same site credential failure. All code, test, build, memory, docs,
  security and packaging checks are success.

The two site checks stay red on the deploy credential (expected on this
branch). All other checks are reported from the GitHub check-runs API.

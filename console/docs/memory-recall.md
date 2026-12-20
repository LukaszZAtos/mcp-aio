# Memory recall measurement and gate

The knowledge store is measured on a frozen 40-question set in
`console/docs/eval/memory-recall/` (10 tool, 10 doc, 8 constant, 6 proof and
6 memory-note questions; SHA-256
`c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c`,
checked against `memory-recall-questions.json.sha256`). The set and its
fixtures do not change between runs.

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
`frozenSet.sha256` matches the frozen set. The CI `Operator console` job runs
`npx tsx scripts/memory-recall-eval.mts --gate --no-json` after the end-to-end
suite.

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

`memory_set` keeps the saved facts clean offline, with no model and no network:

- **Duplicate on save**: a new fact whose content tokens are at or above the
  duplicate threshold (`DUPLICATE_JACCARD_THRESHOLD = 0.85`, multiset Jaccard
  over lowercase word/number tokens without general grammar stopwords) is not
  created as a second entry. Punctuation, casing and sentence order do not
  change the token multiset. The reply returns `action: "duplicate"`,
  `duplicate: true`, `duplicateOf` and `id` set to the existing note key,
  updates the existing note's `updatedAt`, and keeps one entry.
- **Contradiction on save**: a new fact with the same leading frame and a
  different content-only value tail (for example a different single value,
  numeric value or name) creates the new note and marks each older
  contradicting note with `supersededBy: <new key>`. The old note stays on disk
  and readable with `memory_get` and `memory_list`; it is never deleted. The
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

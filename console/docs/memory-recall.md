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

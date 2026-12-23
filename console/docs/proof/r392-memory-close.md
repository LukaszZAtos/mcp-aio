# R392 — Close the memory loop and make agent-facing RAG lexicon ASCII-only

Date: 2026-12-20. Repo `LukaszZAtos/mcp-aio`, `main`. The version stayed
`0.1.74` (set by other chats on `main`; this change does not bump it). No
threshold, frozen question set, eval chunk size or other chat's commit was
changed.

State read before work: R359 is on `main` as `43999921`. `git pull --rebase
origin main` started at `a13235fa`; before commit the branch was rebased twice,
first onto `60ef9677`, then onto `160b14da` (`0.1.74`). `Operator console` is green again on `main`: the
`i18n:gate` failure at `console/src/server/latency-monitor.ts:315` is gone and
`i18n:gate` exits 0. The 6000-chunk RAG limit error is gone and the eval uses
`json_chunk_size=3000` and `proof_markdown_chunk_size=1500`; untouched.

## 1. Local run on current main

Commands from `console/` unless noted. This is the local equivalent of the
`Operator console` job in `.github/workflows/ci.yml`:

| Step | Result |
| --- | --- |
| `npm run lint` | PASS (exit 0) |
| `npm run i18n:gate` | PASS (exit 0): `i18n hardcoded gate: OK (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths)` |
| `npm run build` | PASS (exit 0) |
| `npm test` | PASS (exit 0, 88 suites per `check:facts`) |
| `npx tsx scripts/memory-recall-eval.mts --gate --no-json` | PASS 4/4 (exit 0) |

Recall gate output on the final tree (`160b14da`):

```
label=run
rag recall@1=0.75 recall@5=0.925 median=37.798ms p95=52.599ms
tool_search recall@1=0.9 recall@5=0.9 median=5.123ms p95=15.118ms
frozen_set_sha256=c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c
corpus_files=464 corpus_chunks=5401 json_chunk_size=3000 proof_markdown_chunk_size=1500
GATE rag recall@1: actual=0.75 limit>=0.65 PASS
GATE rag recall@5: actual=0.925 limit>=0.85 PASS
GATE rag median latency: actual=37.798 limit<=250 PASS
GATE rag p95 latency: actual=52.599 limit<=400 PASS
GATE PASS: 4/4 thresholds met
```

The frozen hash is unchanged. The chunk size and thresholds were not touched.

## 2. `rag-lexicon.ts` Polish diacritic

What happened: `47f6121a` added `'się'` to `RAG_QUERY_STOPWORDS` in
`console/agent-env-mcp-server/src/store/rag-lexicon.ts`, outside the
`// i18n-data:` region, so the agent-text language sweep failed (other chats'
local `npm test` failed on it). Another commit, `8a9363cd`, moved that stopword
into `POLISH_QUERY_STOPWORDS` inside the `// i18n-data:` region. That hid it
from the sweep, but the file still held 57 raw non-ASCII Polish diacritic
bytes (`ą ć ę ł ń ó ś ź ż`). The sweep skip of the whole `i18n-data` region is
the blind spot.

Fix: all 57 raw diacritics in `console/agent-env-mcp-server/src/store/rag-lexicon.ts`
are now `\uXXXX` escapes (for example `'si\u0119'`, `zapisa\u0107`). The file
is 100 % ASCII. The string values are identical at runtime, so matching
behaviour and ranking are unchanged (PL/EN test passes, recall numbers
unchanged).

Test added in `console/tests/rag-index-integrity.test.ts` (88 suites stay 88):
it reads `rag-lexicon.ts` as bytes and fails on the first byte above `0x7F`,
so a non-ASCII byte cannot come back into that file, even inside the
`i18n-data` region that the language sweep skips.

## 3. Memory recall numbers next to R359

First gate run on `main` (`60ef9677`), then final-tree run after the last
rebase (`160b14da`); no tuning afterwards:

| Metric | R359 (`43999921`) | R392 (first run on main) | R392 (committed tree `160b14da`) | Change vs R359 | Threshold | Result |
| --- | --- | --- | --- | --- | --- | --- |
| RAG recall@1 | 0.725 (29/40) | **0.750 (30/40)** | **0.750 (30/40)** | +0.025 | >= 0.65 | PASS |
| RAG recall@5 | 0.925 (37/40) | **0.925 (37/40)** | **0.925 (37/40)** | 0 | >= 0.85 | PASS |
| RAG median latency | 34.234 ms | **37.585 ms** | **37.798 ms** | +3.564 ms | <= 250 ms | PASS |
| RAG p95 latency | 41.020 ms | **55.735 ms** | **52.599 ms** | +11.579 ms | <= 400 ms | PASS |
| Frozen set SHA-256 | `c625de1d…5758c` | `c625de1d…5758c` | `c625de1d…5758c` | unchanged | unchanged | PASS |
| Corpus | 439 files / 5944 chunks (R359 tree) | 463 files / 5399 chunks | 464 files / 5401 chunks | main moved on | none | — |

The numbers hold: both recall thresholds pass, recall@1 rose by 0.025 (one
more question at rank 1, from the RAG changes other chats made after R359) and
recall@5 is unchanged. Latency is in the same range and far inside limits.
An earlier run on `a13235fa` gave the same recall (0.750 / 0.925) with median
36.044 ms and p95 49.556 ms. No threshold, chunk size or proof text changed
the ranking between these runs.

`console/scripts/memory-recall-eval.mts` skips this proof in the eval corpus
for the same reason as `r332-memory-recall.md` and `r359-memory-recall.md`:
it quotes the frozen questions. Frozen set, hash and thresholds are unchanged.

## 4. Blind-spot test: answer in a low-scoring section

Added in `console/tests/rag-index-integrity.test.ts` (same suite, 88 stays 88).
A `runbook.md` document has a long intro that repeats the query term `quota`
many times, then a late short `## Recovery` section that contains the answer.
The only query match in that section is its markdown heading (`recovery`, and
`quota`), and the heading field has weight `0.3`, so BM25F gives that section
a low score next to the long intro. The test asserts that:

- the `Recovery` section has its own chunk (section-boundary trimming), and
- a search for `quota recovery` returns that section chunk in the top hits
  and its score clears `RAG_MIN_SCORE` (`> 0.12`).

Focused run: PASS R392 low-scoring section answer and ASCII-only rag-lexicon.ts.

## Gates (final tree, local)

| Gate | Result |
| --- | --- |
| `cd console && npm test` (88 suites) | PASS (exit 0, 88 suites) on `60ef9677` before the final rebase onto `160b14da`; the later commits are other chats' notification and proof changes, and CI reruns the suite on the commit |
| `cd console && npm run lint` | PASS (exit 0) |
| `cd console && npm run build` | PASS (exit 0) |
| `cd console && npm run i18n:gate` | PASS (exit 0) |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS (exit 0, 29 files; r377 proof issue does not reproduce on current main) |
| `MCP_AIO_DIR=. npm run check:facts` | PASS (exit 0: 0.1.74, 397 tools / 53 groups, 20 hosts, 88 suites) |
| `cd console && npm run verify:generated` | PASS 9/9 fresh (exit 0) |
| `cd console && npm run security:scan` | PASS high=0 (exit 0; medium=111, report refreshed for main's line shifts) |
| `cd console && npx tsx scripts/memory-recall-eval.mts --gate --no-json` | PASS 4/4 (exit 0) |
| `cd console && npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | PASS 3/3 (rssAfter100Mb=206.07/450, growthFinalVs100Pct=3.06/15, rssAfterGcVsStartPct=7.58/20) |
| `cd console && npx tsx scripts/bench-server.mts --startup-gate --no-write --json` | FAIL coldStartMs only locally: 829.75 ms > 675 ms limit (gVisor VM; rssAfterStartMb=175.61/218 and rssAfter100CallsMb=203.44/270 PASS). Not caused by this change; check the CI runner result. |

Files changed: `console/agent-env-mcp-server/src/store/rag-lexicon.ts`,
`console/tests/rag-index-integrity.test.ts`,
`console/scripts/memory-recall-eval.mts`,
`console/docs/proof-security/dependency-scan.md` (regenerated for main's line
shifts), this proof file (skipped in the eval corpus).

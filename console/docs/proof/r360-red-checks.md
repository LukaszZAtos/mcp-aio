# R360 — Red server gates: memory after GC and client cancellation

Date: 2026-12-20. Version stays `0.1.72`. No gate limit, threshold,
conformance baseline, tool name/count (392 tools in 52 groups), prefix hash or
workflow was changed. No publish, tag or force push.

The two red gates were reproduced with the CI commands locally. On CI at
`e46c26b6` and `d11c7f40` both were red; the last green pair was at
`87d8a7f6` before R349 (`c2312f56`). Parallel main commits fixed the production
causes before this change landed: `49701141` shares request storage across
bundles, `ddd233e0` builds lazy tools as shared ESM entries, `09cab0c0` skips
unrelated registration factories on single-tool requests, and `08f9c5e6` packs
the `r50k_base` vocabulary as data with a bounded merge cache. This change adds
the missing regression cases to existing suites and this proof; the final tree
has both gates green locally and on CI (`0e54c371`).

## Gate results

| Gate | Before | After | Limit | Cause of the regression and fix |
| --- | --- | --- | --- | --- |
| `Server memory load` (CI command: `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write`) | CI `e46c26b6` / `d11c7f40`: RSS after GC **29.01%** vs start (FAIL). Local raw before fixes (`49701141`): `CALLS calls=100 rss=149.0MB elapsed=1005ms` / `CALLS calls=300 rss=153.7MB elapsed=2274ms` / `MEMORY start=107.9MB rss100=149.0MB sessions=153.8MB gc=130.3MB growth=3.2%`, **FAIL `rssAfterGcVsStartPct=20.78` (limit 20)** | Node 24 local: `CALLS calls=100 rss=133.1MB` / `MEMORY start=101.4MB rss100=133.1MB sessions=137.9MB gc=118.1MB growth=3.4%`, **PASS `rssAfterGcVsStartPct=16.41`**; Node 22.24 local: `start=102.4MB rss100=138.8MB sessions=144.7MB gc=121.3MB growth=3.3%`, **PASS `18.48%`**; all three checks PASS | `rssAfter100Mb <= 450MB`, `growthFinalVs100Pct <= 15%`, `rssAfterGcVsStartPct <= 20%` (unchanged) | R349 split tool registration into a second CJS bundle (`tools.cjs`) that duplicated shared modules and loaded every tool factory plus the large `r50k_base` tokenizer on the first task, so one-time work after the smaller ready baseline exceeded the 20% ratio. Fix: one ESM code-splitting build shares runtime dependencies and request state, single-tool builds skip unrelated registration factories, and the tokenizer loads its gzip-packed vocabulary with a 1024-entry merge cache. |
| `Official client interoperability` (CI command: `npm run test:interop`; local focused `PYTHON_BIN=.venv-interop/bin/python npx tsx tests/interop.test.ts`) | CI `e46c26b6` / `d11c7f40`: SDK cancel timed out after 2500 ms waiting for server abort, stats `hits:1, aborts:0` (FAIL). Local raw on `49701141` before this change: all 6 scenarios PASS | **All 6 scenarios PASS**: TypeScript SDK HTTP 2026-07-28 and 2025-11-25, Python SDK HTTP 2026-07-28 and 2025-11-25, both stdio; cancel stats `hits:1, aborts:1, completes:0`, cancel settled in 0–2 ms | Cancel must settle within the unchanged client cancel limit (2500 ms for server abort) | The second CJS bundle had its own `resilience.ts`/`request-lang.ts` `AsyncLocalStorage` instances, so `runWithExecutionSignal` set the cancel signal in the server copy while `web_fetch` in `tools.cjs` read its own empty copy; the abort never reached `requestPinned`. Fix: realm-shared request storage handles (`49701141`) plus one shared ESM module graph (`ddd233e0`), so the cancel signal reaches the tool's `AbortController`. |
| `npm run lint` (`tsc --noEmit`) | — | PASS | exit 0 | — |
| `npm run build` | — | PASS | exit 0 | — |
| `npm test` (88 suites unchanged) | red server behavior in the two gates above | PASS (88 suites, including new assertions in `resilience.test.ts` and `lazy-tools.test.ts`) | exit 0 | — |
| `verify:docs` | — | PASS | exit 0 | — |
| `check:facts` | — | PASS | exit 0 | — |
| `verify:generated` | — | PASS | exit 0 | — |
| `security:scan` | — | PASS | exit 0 | — |

## Raw reproduction before the fix

`npm run build:server` on `49701141` before the fixes, then the CI memory
command:

```
CALLS calls=100 rss=149.0MB elapsed=1005ms
CALLS calls=300 rss=153.7MB elapsed=2274ms
MEMORY start=107.9MB rss100=149.0MB rss500=—MB rss1000=—MB sessions=153.8MB gc=130.3MB growth=3.2%
PASS memory rssAfter100Mb=148.99 (limit 450)
PASS memory growthFinalVs100Pct=3.17 (limit 15)
FAIL memory rssAfterGcVsStartPct=20.78 (limit 20)
```

The SDK cancel failure before `49701141` was the four HTTP scenarios timing out
with `timed out after 2500 ms waiting for server abort of <id>` and
`stats={"hits":1,"aborts":0,"completes":0}`; both stdio scenarios passed.

## Raw output at the final tree

```
CALLS calls=100 rss=133.1MB
CALLS calls=300 rss=137.9MB
MEMORY start=101.4MB rss100=133.1MB rss500=—MB rss1000=—MB sessions=137.9MB gc=118.1MB growth=3.4%
PASS memory rssAfter100Mb=133.10 (limit 450)
PASS memory growthFinalVs100Pct=3.40 (limit 15)
PASS memory rssAfterGcVsStartPct=16.41 (limit 20)
```

Focused interoperability at the final tree:

```
typescript-sdk http 2026-07-28: PASS, cancel stats {hits:1, aborts:1, completes:0}
typescript-sdk http 2025-11-25: PASS, cancel stats {hits:1, aborts:1, completes:0}
python-sdk http 2026-07-28: PASS, cancel stats {hits:1, aborts:1, completes:0}
python-sdk http 2025-11-25: PASS, cancel stats {hits:1, aborts:1, completes:0}
typescript-sdk stdio 2025-11-25: PASS
python-sdk stdio 2025-11-25: PASS
```

## Tests added to existing suites (88 stays 88)

- `console/tests/resilience.test.ts`: `testCancellationAndBoundedCache` —
  cancels a running tool, checks the tool's `AbortSignal` is aborted, the abort
  listener runs once (`aborts=1`), the result is `CANCELLED`, the cancelled
  task finishes no work and the cancelled idempotency key stores no result (a
  later call with the same key runs fresh); then checks the context-guard
  read cache/session/event maps stay within their entry, byte, session and
  event limits over a fixed series of calls (no real-clock waits).
- `console/tests/lazy-tools.test.ts`: `testMemoryAfterDeterministicSeries` —
  starts the built server with the inspector, records ready RSS, runs 12 fixed
  tool tasks (`memory_list`, `skill_list`, `task_list` repeated), resets guards,
  forces GC and asserts RSS after GC stays within 20% of start (no elapsed-time
  assertion).
- Existing `tests/transport-conformance.test.ts` section 8 covers legacy
  `notifications/cancelled` stopping the slow tool, raising upstream aborts and
  writing no JSON-RPC result; `49701141` also added the shared request-storage
  case to `tests/resilience.test.ts`.

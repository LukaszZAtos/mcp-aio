# R349 — Cold-start headroom without moving the 675 ms limit

Date: 2026-12-20. Started from `main` at `eb7c4441`; rebased onto upstream
`main` at `87d8a7f6` before commit. Runtime code was identical from the first
rebased base `228721ba` through `b927940d`; `0f788721` added static catalog
cache sharing and one `server.ts` line, so the startup benchmarks were re-run
against `0f788721` as the paired base. Later upstream commits (through
`d83e35e8`) change the AI router, RAG excerpts, memory store/tools and tests,
and already updated the committed context prefix table; the final context and
all other gates were re-run on `d83e35e8` and re-checked on `87d8a7f6`. Version
stays `0.1.72`; 391 tools in 52 groups, 88 suites and 7 profiles are unchanged.
No tool name, tool count, gated description, prefix order, context-cost hash,
threshold, conformance baseline, workflow, dependency, npm publish, tag or
force push was changed. The cold-start limit stays **675 ms**.

The first measurement pass on `eb7c4441` gave 529.79 ms → 339.31 ms. A paired
pass on `228721ba` gave 498.26 ms → 345.06 ms. The tables below are the final
paired pass on `0f788721`, so before and after use the same tree.

## Result

Startup gate (5 fresh processes, cold cache, limit 675 ms):

| Metric | Before (`0f788721`) | After | Change |
| --- | ---: | ---: | ---: |
| Cold start median | 440.29 ms | **398.06 ms** | **−42.23 ms (−9.6%)** |
| Cold start samples | 463.24, 418.83, 415.64, 440.29, 440.70 | 428.93, 398.06, 358.61, 362.65, 429.24 | spread 70.6 ms after |
| Headroom to 675 ms | 234.71 ms | **276.94 ms** | +42.23 ms |
| p95 at 50 clients (median of 5 trials) | 163.07 ms | **147.54 ms** | −15.53 ms |
| RSS after start (MB) | 125.39 | **108.15** | −17.24 |
| RSS after first tool call (MB) | 141.73 | **129.65** | −12.08 |
| RSS after 100 calls (MB) | 174.88 | **167.03** | −7.85 |
| RSS after GC (MB, diagnostic) | 125.34 | **107.91** | −17.43 |

Normal server benchmark (3 fresh processes, same 675 ms limit family):

| Metric | Before (`0f788721`) | After | Change |
| --- | ---: | ---: | ---: |
| Cold start median | 400.47 ms | **322.46 ms** | −78.01 ms (−19.5%) |
| Cold samples | 400.38, 400.80, 400.47 | 330.96, 319.66, 322.46 | — |
| p95 at 50 clients | 162.99 ms | **174.52 ms** | **+11.53 ms (+7.1%, worse)** |
| RSS after start (MB) | 124.90 | **107.10** | −17.80 |
| RSS after first tool call (MB) | 142.13 | **130.57** | −11.56 |
| RSS after 100 calls (MB) | 171.53 | **167.53** | −4.00 |

**Did any measurement get worse?** Yes, one noisy metric: the separate
server benchmark's p95 at 50 clients was 174.52 ms after versus 162.99 ms
before in this final-base run (and 194.72 ms in the preceding final-base run).
That benchmark's p95 was not stable across runs: on `228721ba` it improved
from 152.84 ms to 135.22 ms, and the startup gate's p95 improved on every
paired run (`228721ba`: 160.66 → 138.68 ms; `0f788721`: 163.07 → 147.54 ms,
with the preceding run at 153.52 ms). All p95 values stay far below the
1000 ms limit and the regression gate passed. Every other measured metric
improved in every paired run; cold start won by 42–153 ms depending on host
load (498.26 → 345.06 ms on `228721ba`, 440.29 → 398.06 ms on `0f788721`).

Startup diagnostics on the rebased build show `modules-loaded` at
207.0–208.1 ms, `stores-ready` at 236.3–238.4 ms and `listening` at
249.6–251.9 ms (three manual runs; baseline `listening` was about 438 ms).
All 7 context prefix hashes are unchanged by this work and match
the committed table on `87d8a7f6`; upstream had already changed the profile
tables in R345/T106 and R344 before this branch was rebased:

| Profile | Tools | Bytes | Tokens | Hash |
| --- | ---: | ---: | ---: | --- |
| gateway | 5 | 9006 | 2525 | `20d5e3e16315a55b` |
| minimal | 21 | 41080 | 11626 | `f301afef19edcd5e` |
| coding | 40 | 71963 | 20559 | `ac9a4fd7e286e2d7` |
| orchestrator | 57 | 115435 | 32672 | `8ce595fef4be29d1` |
| research | 180 | 307800 | 87644 | `05fbd14a0777b58b` |
| ops | 227 | 389571 | 111213 | `d5ab2e90199daac5` |
| full | 382 | 653182 | 187062 | `c8cf96e462519cd2` |

`npx tsx scripts/context-cost-check.mts --live` passed: 7/7 profiles identical,
same order and restart result, tokens within 1 token of the profile table.

## Startup profile and heavy imports

Method: baseline tree built with `npm run build:server`; three fresh processes
started with `node --cpu-prof --cpu-prof-dir=/tmp/r349-cpu` and stopped on
`listening`. Samples were mapped through the source maps with
`node:module.SourceMap`; medians below are self CPU with idle, program and GC
samples excluded. Profile categories (median of 3): module compile/link
132.5 ms; other 60.4 ms; Node internal 42.9 ms; zod 28.9 ms; server bundle eval
27.4 ms; app modules 12.8 ms; express 8.6 ms; stores 1.4 ms; MCP SDK 0.3 ms.
Wall time is larger than the profile sum because it includes process spawn,
Node boot and file I/O. The profile was taken on the initial baseline
`eb7c4441`; final bundle sizes on the rebased tree are shown in the table.

| Module (source or bundle) | Startup CPU (ms) | Needed immediately? | Decision |
| --- | ---: | --- | --- |
| Node ESM compile/link (`node:internal/modules/esm/utils`, all static chunks) | 115.8 file / 132.5 category | Yes | Kept; static `server.mjs` cut from 3881.2 KiB to 3248.4 KiB; deferred code is in separate chunks |
| `server.ts` eval + `dist-server/server.mjs` | 45.4 (27.4 + 18.0) | Yes | Kept: startup routes and runtime |
| Shared esbuild chunks (`chunk-MOJDVFJC` 18.9, `chunk-TWWJBAWM` 10.6, `chunk-GGXQQIUF` 1.8) | 31.3 | Yes | Kept: helpers used by startup code |
| zod (`core/core` 11.0, `core/util` 7.1, `classic/schemas` 5.8, `core/schemas` 3.8, `core/api` 0.8) | 28.9 category | Yes | Kept; startup sets `globalThis.__mcpAioZod`, and `tools.cjs` reuses that one copy |
| express + path-to-regexp | 8.6 category | Yes | Kept: HTTP routes |
| `agent-env-mcp-server/src/cloudflare/report-export.ts` | 5.6 | No: only the report export route | Lazy dynamic import; `report-export-TDCVN4OC.mjs` loads on that route |
| `agent-env-mcp-server/src/lib/untrusted.ts` regex table | 4.9 | No: first sanitize call | Pattern lists and loose regexes compile on first use; matching behavior unchanged |
| `SnapshotStore.init()` (scrypt signing-key derivation) | 35.0 median isolated (31.4, 39.8, 35.5, 35.0, 34.5) | No: first snapshot or signing call | Deferred; `scanCorruption()` still reads checkpoints at startup without deriving the key; `init()` is idempotent and awaited by every snapshot method |
| Tool registration modules (`tools/*`, 56 register functions; largest `optimization-journal.ts` 143,838 B, `tool-search.ts` 127,538 B, `verification.ts` 40,145 B, `console/agent-env-mcp-server/src/browser/cdp.ts` 39,607 B) | Each below 0.8 self CPU (below top-35 cutoff); compile cost is in the ESM category | No for health, `tools/list` and discovery; yes on first `tools/call` | Moved behind `tool-modules.ts`; production emits `tools.cjs` (1996.3 KiB) and loads it on first tool registration |
| MCP Apps HTML views (`console/agent-env-mcp-server/src/mcp-apps/views.ts`, 62,835 B) | Below 0.8 self CPU | No: first resource read | Lazy dynamic import; `views-4T2D4QKV.mjs` is 63,446 B |
| Other app/runtime/stores modules | 12.8 app + 1.4 stores + 0.3 MCP SDK | Yes | Kept: startup config, runtime and stores |

The profile explains the two largest wins: moving the tool registration code
removes about 2 MiB of code from the startup compile/eval path, and deferring
snapshot key derivation removes the 35 ms scrypt task from `stores-ready` (it
was the longest task in the startup `Promise.all`).

## What moved to lazy loading

- **All 56 tool registration functions and `usageQueryClass`** now live behind
  `console/agent-env-mcp-server/src/tool-modules.ts`. Source and tests keep the
  same synchronous re-exports. The production server build replaces that file
  with a small synchronous wrapper that `require`s `dist-server/tools.cjs` on
  the first tool registration. `tools.cjs` is CommonJS so it works in the
  runtime image, which has no `node_modules`; all dependencies stay bundled.
  `tools.cjs` gets the startup bundle's Zod through `globalThis.__mcpAioZod`
  instead of embedding a second copy. An `import.meta.url` banner keeps asset
  paths working in the CJS chunk.
- **MCP Apps HTML views** load with dynamic `import('./views.js')` on the first
  resource read. Resource metadata and order are unchanged.
- **The Cloudflare PDF/CSV exporter** loads with dynamic import inside the
  report route handler.
- **Prompt-injection regexes** in `console/agent-env-mcp-server/src/lib/untrusted.ts` compile on the first
  sanitize call instead of at module import.
- **`SnapshotStore` key/config setup** runs on the first snapshot or signing
  method; startup still scans checkpoint files for corruption without deriving
  the scrypt key.

No background warm task was added. The first lazy `tools/call` loads the chunk
on demand and stays well below the existing 15,000 ms default tool timeout.
Measured first calls on the final rebased build (warm server, cold lazy chunk):

| First call | Result | Time |
| --- | --- | ---: |
| `memory_list` (first tool call; loads `tools.cjs`) | 200, no error | 213.3 ms |
| `tool_search` | 200, no error | 66.9 ms |
| `snapshot_list` (also initializes snapshot key) | 200, no error | 81.0 ms |
| `optimization_journal_list` | 200, no error | 7.4 ms |
| `doc_to_markdown` | 200, no error | 13.4 ms |
| `browser_sessions_list` | 200, no error | 27.2 ms |

`[lazy-tools] modules loaded` appeared only on the first `tools/call`
(t=389.0 ms from process start), not after health or any `tools/list`.

## Tests first

The lazy checks were added to the existing `console/tests/lazy-tools.test.ts`
suite (88 suites stay 88). New checks:

1. After health and all 7 `tools/list` profiles, stderr must not contain
   `[lazy-tools] modules loaded`.
2. After the first `tools/call`, the marker must appear.
3. First calls of `env_overview`, `capability_lookup`, `tool_search`,
   `optimization_journal_list`, `browser_sessions_list` and `doc_to_markdown`
   must return 200 and no error result.

Red run: the updated test was copied into a clean worktree at `eb7c4441`, the
baseline server was built, and the test failed:

```text
$ cd /tmp/r349-red/console && npx tsx scripts/build-server.mts && npx tsx tests/lazy-tools.test.ts
AssertionError [ERR_ASSERTION]: the first tools/call must load the lazy tool modules
    at main (/tmp/r349-red/console/tests/lazy-tools.test.ts:217:12)
exit 1
```

The baseline has no separate lazy chunk or load marker. Green run on the final
tree:

```text
$ cd console && npx tsx tests/lazy-tools.test.ts
PASS lazy tool schemas: full hash matches, one build per tool, unknown tool builds nothing
exit 0
```

## Gates

- `cd console && npx tsx tests/lazy-tools.test.ts` — PASS (red before the fix,
  green after).
- `cd console && npx tsx tests/poisoning-scanner.test.ts` — PASS (regex lazy
  compile; 20 benign, 9 malicious, 391 tools / 6 skills, surface digests match).
- `cd console && npm test` — PASS on `d83e35e8` (exit 0; 88 suites, 144
  PASS lines, last suite `context-ci-hook.test.ts`); after the final
  `87d8a7f6` upstream commits, `tests/state.test.ts`,
  `tests/context-optimizer.test.ts` and `tests/lazy-tools.test.ts` PASS and CI
  runs the full suite on the pushed SHA.
- `cd console && npm run lint` — PASS (`tsc --noEmit`).
- `cd console && npm run build` — PASS (client build + server build;
  `server.mjs=3248.4KiB`, `tools.cjs=1996.3KiB`, `views-4T2D4QKV.mjs=63,446 B`,
  `report-export-TDCVN4OC.mjs=12,776 B`).
- `cd console && npx tsx scripts/context-cost-check.mts --live` — PASS (7/7
  profiles byte-identical across repeat and restart, hashes match the committed
  table on the rebased tree).
- `cd console && npx tsx scripts/memory-recall-eval.mts --gate --no-json` —
  PASS (4/4 thresholds; median 39.959 ms, p95 49.897 ms).
- `cd agent-env-mcp-server && npm run verify:docs` — PASS (29 files, 171
  links, 391 tools in 52 groups, 88 suites).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — PASS (0.1.72, 391 tools in 52
  groups, 88 suites, 7 profiles).
- `cd console && npm run security:scan` — PASS (high=0, 391 tools, 6 skills,
  surface pin/manifest match; regenerated `docs/proof-security/dependency-scan.md`).
- `cd console && npm run verify:generated` — PASS (6/6 artifacts fresh;
  `src/build-id.ts` is `bd05c988ae04d6e6`).
- `cd console && npx tsx tests/lazy-tools.test.ts` — PASS on the rebased tree.

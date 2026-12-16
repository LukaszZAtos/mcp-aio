# Server speed and memory benchmark (before and after)

Generated 2026-12-16T09:50:08.981Z by `npx tsx scripts/bench-server.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Cold start is spawn of the real server process through the first successful `initialize` response on `/mcp`. Memory is the child process RSS from `/proc/<pid>/status` (or `ps`). Latency is the client round trip for `memory_list({})` through `/mcp` on the full profile, after 20 warm-up calls per concurrency level (excluded). Each level runs 3 trials of 300 calls; percentiles use nearest rank per trial and the reported p50/p95/p99 are the median across trials. The p95 threshold and the 5% regression limit apply to the median p95 at 50 clients, never a single trial.

Previous report, kept beside this one: [`startup-r12.md`](startup-r12.md) (R12, before lazy schemas); [`startup-r10.md`](startup-r10.md) (R10).

## Summary

| Metric | Before | After | Threshold | Result |
| --- | ---: | ---: | ---: | --- |
| Cold start median (ms) | 1143.40 | 586.78 | ≤ 3000 | PASS |
| RSS after start (MB) | 264.76 | 188.89 | ≤ 450 | PASS |
| RSS after first tools/call (MB) | — | 199.80 | ≤ 700 | PASS |
| RSS after 100 calls (MB) | 335.75 | 234.35 | ≤ 700 | PASS |
| Call p95 at 50 clients, median of 3 trials (ms) | 247.21 | 168.11 | ≤ 1000 | PASS |

R14 targets: RSS after start ≤ 190 MB was met; cold start ≤ 850 ms was met. The p95 regression limit of 5% at 50 clients passed (-32%).

## Startup memory and time breakdown (R14)

Measured on Node v24.22.1 (linux x64, 4 CPUs) with `AGENT_ENV_STARTUP_DIAGNOSTICS=1` and `/proc/<pid>/status` RSS (median of runs). The before column is commit `5b3a15e` built and measured the same way with `--max-old-space-size=192 --max-semi-space-size=8`; the after column uses `--max-old-space-size=192 --max-semi-space-size=4`.

### Time (ms)

| Phase | Before R14 (ms) | After R14 (ms) | How measured |
| --- | ---: | ---: | --- |
| Node boot + import/evaluate ESM modules | 612.8 | 348.6 | `performance.now()` at the server module body, after dependencies evaluate |
| App setup: stores, seed, routes, listen | 318.7 | 191.8 | `listening` timestamp minus modules-loaded (old demo git init 97.6 ms is deferred; stores ~167 ms) |
| First `initialize` request | 100.9 | 58.7 | client round trip; before parses the catalogue and registers 376 entries, after reads metadata only |
| Spawn/HTTP overhead and run variance | ~66 | ~0 (±15) | benchmark cold start minus the diagnostic phases; the two are separate 3-run medians |
| **Cold start median (benchmark)** | **1098.79** | **586.78** | spawn → first successful `initialize` response, median of 3 runs |
| First `tools/list` (deferred catalogue work) | — | ~90.0 | benchmark full-profile `tools/list` median (gzip decode + parse + 376 light registrations, plus the lazy R15 r50k_base tokenizer load on first use) |

### Memory after start (MB RSS)

| Category | MB | How measured |
| --- | ---: | --- |
| Node v24.22.1 empty process | 130.0 | RSS of an empty `node` process (median 128-131 MB) |
| HTTP + MCP SDK + Express/Zod runtime floor | 28.0 | RSS of a bare HTTP/MCP server with 0-1 tool (158 MB median, range 153-163) minus the empty process |
| Server modules, stores and routes before `initialize` | 27.0 | diagnostic listening RSS 185.0 MB minus the 158 MB floor; includes ASCII bundle source 3.0 MB + Zod chunk 0.5 MB, V8 code/bytecode and ~60 stores |
| Legacy `initialize` session (metadata only) | 3.9 | benchmark RSS after initialize 188.9 MB minus diagnostic listening 185.0 MB |
| Tool catalogue after `initialize` | 0.0 | deferred: 76 KB base64 gzip blob + 8 KB metadata index in the bundle; first `tools/list` takes ~90 ms (catalogue plus the lazy R15 r50k_base tokenizer); first `tools/call` adds about 10.9 MB (bench 199.8 MB) |
| Locale tables at start | 0.0 | six gzip files (1.1 MB total) in `dist-server/locales/`, one loaded on first use of a language |
| `@google/genai` and MCP client chunks | 0.0 | lazy chunks 0.67 MB and about 0.9 MB, imported only when inference or an external MCP client runs |
| **RSS after initialize (diagnostic / benchmark median)** | **185.0 / 188.89** | diagnostic listening median 185.0 MB / `bench-server.mts` median (samples 193.28, 188.89, 178.44) |

## Startup and memory gate (CI)

The `Server startup and memory gate` workflow (`.github/workflows/startup-memory-gate.yml`) runs the same benchmark on every push to `main` and on `workflow_dispatch`: `npx tsx scripts/bench-server.mts --startup-gate --no-write`. The thresholds are fixed numbers in `scripts/startup-gate-config.json`, not percentages of the current measurement. They come from the measurement on 16 December 2026 (commit `38ae8a3`, R14), with about 15% headroom above the median of three runs:

| Gate metric | Threshold (fixed number) | 16 December 2026 median | Headroom |
| --- | ---: | ---: | ---: |
| Cold start, median of 3 fresh processes | 675 ms | 586.78 ms | ~15% |
| RSS after `initialize`, median of 3 fresh processes | 218 MB | 188.89 MB | ~15% |
| RSS after 100 `memory_list` calls, after 20 warm-up calls | 270 MB | 234.35 MB | ~15% |

Method: cold start and RSS after start use the median of three fresh processes; p95 uses 20 excluded warm-up calls per concurrency level and the median of three trials of 300 calls. RSS after 100 calls is sampled after the 20 warm-up calls and the first 100 calls of the 1-client trial. A gate value within 10% below its threshold prints `WARN startup-gate <metric>=<number> (limit <limit>) within 10% of threshold` and a GitHub warning, and still passes; a value above the threshold prints `FAIL startup-gate <metric>=<number> (limit <limit>)` and fails the job. The job runs gate-integrity, so a rerun of a failed run cannot turn green; fix the first failure in a new commit. The p95 threshold and the 5% regression limit in `scripts/bench-server-config.json` are unchanged and are not part of this gate config.

Reproduce locally from `console/`:

```bash
npm ci
npm run build:server
npx tsx scripts/bench-server.mts --startup-gate --no-write
```

<!-- memory-load:start -->
## Memory load test (R14)

Generated 2026-12-16T09:49:43.157Z by `npx tsx scripts/memory-load.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Server: `node --enable-source-maps --max-old-space-size=192 --max-semi-space-size=4 dist-server/server.mjs`; 1000 mixed calls (memory_list, model_price_list, golden_task_list, mcp_apps_status, skill_list, task_list, token_savings_report) and 200 extra sessions. RSS is the child process RSS from `/proc/<pid>/status` (fallback `ps`).

| Point | RSS (MB) |
| --- | ---: |
| After start (initialize) | 192.4 |
| After 100 calls | 218.3 |
| After 200 calls | 222.9 |
| After 300 calls | 223.6 |
| After 400 calls | 223.6 |
| After 500 calls | 224.5 |
| After 600 calls | 242.2 |
| After 700 calls | 242.2 |
| After 800 calls | 243.4 |
| After 900 calls | 243.4 |
| After 1000 calls | 243.7 |
| After 200 extra sessions | 243.7 |
| After forced GC | 223.0 |

Growth from 100 calls to 1000 calls: **11.6%** (limit ≤ 15%).

| Check | Actual | Limit | Result |
| --- | ---: | ---: | --- |
| `rssAfter100Mb` | 218.3 MB | ≤ 450.0 MB | PASS |
| `growthFinalVs100Pct` | 11.6 % | ≤ 15.0 % | PASS |
| `rssAfterGcVsStartPct` | 15.9 % | ≤ 20.0 % | PASS |
<!-- memory-load:end -->

## What changed

- R14: the startup memory and time cuts keep the same `tools/list` surface and digest. The production bundle is written as pure ASCII so V8 keeps the source string one byte wide instead of two (about 12 MB RSS). The six locale catalogues are gzip files in `dist-server/locales/` loaded only when a language is first requested (about 22 MB RSS). The 376-tool catalogue is packed as a 76 KB base64 gzip blob plus a small metadata index; legacy `initialize` answers from the metadata and parses/registers the catalogue only on the first `tools/list` or `tools/call`. `@google/genai` and `@modelcontextprotocol/client` load in lazy chunks only when inference or an external MCP client runs. `createDemoGitService` is deferred until the first `/api/git/*` call (about 80 ms). The build replaces the two duplicate `iconv-lite` tables and `mime-db` with small UTF-8/MIME shims, and the production young generation flag is `--max-semi-space-size=4` instead of 8 (about 8 MB RSS).
- R13: tool schemas are lazy. At build time `scripts/generate-tool-catalog.mts` captures the exact `tools/list` definitions for both protocol eras (name, title, description, annotations, icons, `_meta` and input/output JSON Schemas) and embeds them in `dist-server/server.mjs`. At startup the server registers lightweight list entries only; the first `tools/call` of a tool evaluates that tool's registration, builds its Zod schema and handler once, and caches them. Concurrent first calls share the one build; an unknown tool fails without building anything; profiles, read-only mode, `tool_dispatch` and legacy sessions keep working. Dynamic macros, bridge tools and changed healed docstrings fall back to the full registration path. `tools/list` is byte-for-byte the same surface: all 7 profile hashes match `tools-snapshot.json` and the tools digest is unchanged.
- R12: production starts with `--max-old-space-size=192 --max-semi-space-size=8` (`npm start`, Docker `CMD` and both benchmarks), which caps the young and old V8 heap. Without the cap, 1000 mixed calls grow RSS from about 400 to 595 MB (+50%); with it the final measured run grew 294 to 320 MB (+8.7%, see the table above), and after GC it returned to 283 MB (start 264 MB). The cap costs about 5% sequential time (6.2-6.4 s to 6.6 s for 1000 mixed calls); raise the limit if latency matters more than memory.
- R12: a `tools/call` registers only the requested tool on its fresh SDK server (the full catalog template stays cached for tools/list and other methods). This removes ~370 tool registrations from every call path: p95 at 50 clients drops from 524 ms to 247 ms in the final run (about 250-325 ms across runs), and RSS after 100 calls is about 336 MB in this benchmark.
- R12: `TraceStore` keeps a bounded parsed-event cache (`AGENT_ENV_TRACE_CACHE_MAX_EVENTS`, `AGENT_ENV_TRACE_CACHE_MAX_BYTES`, `AGENT_ENV_TRACE_CACHE_TTL_MS`), so token budget checks and reports do not re-read and re-parse the whole trace file on every call.
- R12: every in-memory map has a cap and an `AGENT_ENV_*` override: ContextGuard sessions/read cache/failures/events, external MCP sessions, memory sessions, SSE tickets, auth failure keys, scope elevations and the elevation log. ContextGuard adds per-session and total cache byte limits with LRU eviction.
- `npm run build` runs the client build and `build:server`; esbuild bundles the server into `dist-server/server.mjs` with linked source maps. `npm run dev` stays `tsx server.ts`.
- The Docker runtime keeps only `package.json`, `dist/` and `dist-server/` and starts with the same flags as `npm start`.

## `tools/list` per profile (median of runs)

| Profile | Tools | JSON bytes | Before (ms) | After (ms) | Change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | 4 | 7844 | 27.78 | 14.05 | -49.4% |
| `minimal` | 21 | 41161 | 7.34 | 19.37 | 163.9% |
| `coding` | 40 | 73342 | 35.98 | 15.36 | -57.3% |
| `orchestrator` | 56 | 114634 | 14.74 | 17.27 | 17.2% |
| `research` | 175 | 302581 | 44.46 | 48.76 | 9.7% |
| `ops` | 221 | 385455 | 30.28 | 59.71 | 97.2% |
| `full` | 376 | 650090 | 58.85 | 89.99 | 52.9% |

## Simple call latency by concurrency

| Clients | Calls/trial | Trials | p50 before → after (ms) | p95 before → after (ms) | p99 before → after (ms) |
| ---: | ---: | ---: | --- | --- | --- |
| 1 | 300 | 3 | 4.49 → 4.16 (-7.3%) | 6.42 → 6.00 (-6.5%) | 10.14 → 20.22 (99.4%) |
| 10 | 300 | 3 | 32.13 → 27.93 (-13.1%) | 37.31 → 51.90 (39.1%) | 44.17 → 60.05 (36.0%) |
| 50 | 300 | 3 | 146.15 → 142.47 (-2.5%) | 247.21 → 168.11 (-32.0%) | 257.51 → 170.43 (-33.8%) |

## Method

- Server: `node --enable-source-maps --max-old-space-size=192 --max-semi-space-size=4 dist-server/server.mjs` (the production bundle) with a temporary `AGENT_ENV_HOME`, `NODE_ENV=production` and `AGENT_ENV_UI_TOKEN`; OTel off.
- Cold start: 3 fresh processes; ready when `initialize` returns protocolVersion `2025-11-25`. Samples: 548.2, 586.8, 591.9 ms.
- Memory: RSS after initialize (median of 3 cold runs: 193.3, 188.9, 178.4 MB), after the first tools/call (lazy build; 205.7, 199.8, 191.8 MB), after the first 100 calls of the 1-client trial, and after all batches.
- `tools/list`: all 7 profiles on `/mcp`, 3 runs per profile, median.
- Calls: `memory_list` with `{}` on the `full` profile, 20 warm-up calls per concurrency level excluded, then 3 trials of 300 calls each at 1, 10, 50 concurrent clients. Reported p50/p95/p99 and mean/max are the median of the trial values.
- Thresholds are in `scripts/bench-server-config.json`; the p95 threshold and the regression limit apply to the median p95 across trials. CI runs the same script (`npm run bench:server`).


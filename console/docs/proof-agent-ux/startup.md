# Server speed and memory benchmark (before and after)

Generated 2026-12-16T04:36:41.460Z by `npx tsx scripts/bench-server.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Cold start is spawn of the real server process through the first successful `initialize` response on `/mcp`. Memory is the child process RSS from `/proc/<pid>/status` (or `ps`). Latency is the client round trip for `memory_list({})` through `/mcp` on the full profile; percentiles use nearest rank.

Previous report, kept beside this one: [`startup-r10.md`](startup-r10.md) (R10, prebuilt `dist-server` bundle).

## Summary

| Metric | Before | After | Threshold | Result |
| --- | ---: | ---: | ---: | --- |
| Cold start median (ms) | 1163.15 | 1150.33 | ≤ 3000 | PASS |
| RSS after start (MB) | 308.27 | 261.73 | ≤ 450 | PASS |
| RSS after 100 calls (MB) | 568.66 | 303.20 | ≤ 700 | PASS |
| Call p95 at 50 clients (ms) | 523.58 | 324.09 | ≤ 1000 | PASS |

<!-- memory-load:start -->
## Memory load test (R12)

Generated 2026-12-16T04:36:32.489Z by `npx tsx scripts/memory-load.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Server: `node --enable-source-maps --max-old-space-size=128 --max-semi-space-size=8 dist-server/server.mjs`; 1000 mixed calls (memory_list, model_price_list, golden_task_list, mcp_apps_status, skill_list, task_list, token_savings_report) and 200 extra sessions. RSS is the child process RSS from `/proc/<pid>/status` (fallback `ps`).

| Point | RSS (MB) |
| --- | ---: |
| After start (initialize) | 270.5 |
| After 100 calls | 302.1 |
| After 200 calls | 321.1 |
| After 300 calls | 321.8 |
| After 400 calls | 321.3 |
| After 500 calls | 322.0 |
| After 600 calls | 337.3 |
| After 700 calls | 337.5 |
| After 800 calls | 337.5 |
| After 900 calls | 338.1 |
| After 1000 calls | 338.4 |
| After 200 extra sessions | 338.4 |
| After forced GC | 286.9 |

Growth from 100 calls to 1000 calls: **12.0%** (limit ≤ 15%).

| Check | Actual | Limit | Result |
| --- | ---: | ---: | --- |
| `rssAfter100Mb` | 302.1 MB | ≤ 450.0 MB | PASS |
| `growthFinalVs100Pct` | 12.0 % | ≤ 15.0 % | PASS |
| `rssAfterGcVsStartPct` | 6.1 % | ≤ 20.0 % | PASS |
<!-- memory-load:end -->

## What changed

- R12: production starts with `--max-old-space-size=128 --max-semi-space-size=8` (`npm start`, Docker `CMD` and both benchmarks), which caps the young and old V8 heap. Without the cap, 1000 mixed calls grow RSS from about 400 to 595 MB (+50%); with it the final measured run grew 302 to 338 MB (+12%, see the table above), and after GC it returned to 287 MB (start 271 MB). The cap costs about 5% sequential time (6.2-6.4 s to 6.6 s for 1000 mixed calls); raise the limit if latency matters more than memory.
- R12: a `tools/call` registers only the requested tool on its fresh SDK server (the full catalog template stays cached for tools/list and other methods). This removes ~370 tool registrations from every call path: p95 at 50 clients drops from 524 ms to 324 ms in the final run (about 250-325 ms across runs), and RSS after 100 calls is about 303 MB.
- R12: `TraceStore` keeps a bounded parsed-event cache (`AGENT_ENV_TRACE_CACHE_MAX_EVENTS`, `AGENT_ENV_TRACE_CACHE_MAX_BYTES`, `AGENT_ENV_TRACE_CACHE_TTL_MS`), so token budget checks and reports do not re-read and re-parse the whole trace file on every call.
- R12: every in-memory map has a cap and an `AGENT_ENV_*` override: ContextGuard sessions/read cache/failures/events, external MCP sessions, memory sessions, SSE tickets, auth failure keys, scope elevations and the elevation log. ContextGuard adds per-session and total cache byte limits with LRU eviction.
- `npm run build` runs the client build and `build:server`; esbuild bundles the server into `dist-server/server.mjs` with linked source maps. `npm run dev` stays `tsx server.ts`.
- The Docker runtime keeps only `package.json`, `dist/` and `dist-server/` and starts with the same flags as `npm start`.

## `tools/list` per profile (median of runs)

| Profile | Tools | JSON bytes | Before (ms) | After (ms) | Change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | 3 | 5627 | 6.99 | 20.30 | 190.4% |
| `minimal` | 21 | 40120 | 15.16 | 10.53 | -30.5% |
| `coding` | 40 | 71470 | 10.26 | 38.06 | 271.0% |
| `orchestrator` | 56 | 111930 | 17.48 | 16.49 | -5.7% |
| `research` | 175 | 293261 | 36.35 | 56.58 | 55.7% |
| `ops` | 221 | 373976 | 33.25 | 42.46 | 27.7% |
| `full` | 375 | 628701 | 47.43 | 82.34 | 73.6% |

## Simple call latency by concurrency

| Clients | Calls | p50 before → after (ms) | p95 before → after (ms) | p99 before → after (ms) |
| ---: | ---: | --- | --- | --- |
| 1 | 100 | 7.90 → 4.71 (-40.4%) | 21.74 → 6.85 (-68.5%) | 22.27 → 9.79 (-56.0%) |
| 10 | 100 | 73.97 → 34.95 (-52.8%) | 147.74 → 83.75 (-43.3%) | 150.67 → 84.46 (-43.9%) |
| 50 | 100 | 327.69 → 196.27 (-40.1%) | 523.58 → 324.09 (-38.1%) | 552.30 → 334.21 (-39.5%) |

## Method

- Server: `node --enable-source-maps --max-old-space-size=128 --max-semi-space-size=8 dist-server/server.mjs` (the production bundle) with a temporary `AGENT_ENV_HOME`, `NODE_ENV=production` and `AGENT_ENV_UI_TOKEN`; OTel off.
- Cold start: 3 fresh processes; ready when `initialize` returns protocolVersion `2025-11-25`. Samples: 1150.3, 1104.0, 1207.7 ms.
- Memory: RSS after initialize (median of 3 cold runs: 245.7, 261.7, 262.9 MB), after the 100 calls of the 1-client batch, and after all batches.
- `tools/list`: all 7 profiles on `/mcp`, 3 runs per profile, median.
- Calls: `memory_list` with `{}` on the `full` profile, 100 calls per concurrency level (1, 10, 50), one warm-up call excluded.
- Thresholds are in `scripts/bench-server-config.json`; CI runs the same script with `--check`.


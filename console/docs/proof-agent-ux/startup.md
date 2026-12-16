# Server speed and memory benchmark (before and after)

Generated 2026-12-16T04:45:35.615Z by `npx tsx scripts/bench-server.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Cold start is spawn of the real server process through the first successful `initialize` response on `/mcp`. Memory is the child process RSS from `/proc/<pid>/status` (or `ps`). Latency is the client round trip for `memory_list({})` through `/mcp` on the full profile; percentiles use nearest rank.

Previous report, kept beside this one: [`startup-r10.md`](startup-r10.md) (R10, prebuilt `dist-server` bundle).

## Summary

| Metric | Before | After | Threshold | Result |
| --- | ---: | ---: | ---: | --- |
| Cold start median (ms) | 1163.15 | 1143.40 | ≤ 3000 | PASS |
| RSS after start (MB) | 308.27 | 264.76 | ≤ 450 | PASS |
| RSS after 100 calls (MB) | 568.66 | 335.75 | ≤ 700 | PASS |
| Call p95 at 50 clients (ms) | 523.58 | 247.21 | ≤ 1000 | PASS |

<!-- memory-load:start -->
## Memory load test (R12)

Generated 2026-12-16T04:45:27.098Z by `npx tsx scripts/memory-load.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Server: `node --enable-source-maps --max-old-space-size=192 --max-semi-space-size=8 dist-server/server.mjs`; 1000 mixed calls (memory_list, model_price_list, golden_task_list, mcp_apps_status, skill_list, task_list, token_savings_report) and 200 extra sessions. RSS is the child process RSS from `/proc/<pid>/status` (fallback `ps`).

| Point | RSS (MB) |
| --- | ---: |
| After start (initialize) | 264.0 |
| After 100 calls | 294.1 |
| After 200 calls | 298.4 |
| After 300 calls | 299.8 |
| After 400 calls | 301.9 |
| After 500 calls | 302.8 |
| After 600 calls | 319.3 |
| After 700 calls | 319.3 |
| After 800 calls | 319.3 |
| After 900 calls | 319.5 |
| After 1000 calls | 319.5 |
| After 200 extra sessions | 319.5 |
| After forced GC | 283.3 |

Growth from 100 calls to 1000 calls: **8.7%** (limit ≤ 15%).

| Check | Actual | Limit | Result |
| --- | ---: | ---: | --- |
| `rssAfter100Mb` | 294.1 MB | ≤ 450.0 MB | PASS |
| `growthFinalVs100Pct` | 8.7 % | ≤ 15.0 % | PASS |
| `rssAfterGcVsStartPct` | 7.3 % | ≤ 20.0 % | PASS |
<!-- memory-load:end -->

## What changed

- R12: production starts with `--max-old-space-size=192 --max-semi-space-size=8` (`npm start`, Docker `CMD` and both benchmarks), which caps the young and old V8 heap. Without the cap, 1000 mixed calls grow RSS from about 400 to 595 MB (+50%); with it the final measured run grew 294 to 320 MB (+8.7%, see the table above), and after GC it returned to 283 MB (start 264 MB). The cap costs about 5% sequential time (6.2-6.4 s to 6.6 s for 1000 mixed calls); raise the limit if latency matters more than memory.
- R12: a `tools/call` registers only the requested tool on its fresh SDK server (the full catalog template stays cached for tools/list and other methods). This removes ~370 tool registrations from every call path: p95 at 50 clients drops from 524 ms to 247 ms in the final run (about 250-325 ms across runs), and RSS after 100 calls is about 336 MB in this benchmark.
- R12: `TraceStore` keeps a bounded parsed-event cache (`AGENT_ENV_TRACE_CACHE_MAX_EVENTS`, `AGENT_ENV_TRACE_CACHE_MAX_BYTES`, `AGENT_ENV_TRACE_CACHE_TTL_MS`), so token budget checks and reports do not re-read and re-parse the whole trace file on every call.
- R12: every in-memory map has a cap and an `AGENT_ENV_*` override: ContextGuard sessions/read cache/failures/events, external MCP sessions, memory sessions, SSE tickets, auth failure keys, scope elevations and the elevation log. ContextGuard adds per-session and total cache byte limits with LRU eviction.
- `npm run build` runs the client build and `build:server`; esbuild bundles the server into `dist-server/server.mjs` with linked source maps. `npm run dev` stays `tsx server.ts`.
- The Docker runtime keeps only `package.json`, `dist/` and `dist-server/` and starts with the same flags as `npm start`.

## `tools/list` per profile (median of runs)

| Profile | Tools | JSON bytes | Before (ms) | After (ms) | Change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | 3 | 5627 | 6.99 | 27.78 | 297.4% |
| `minimal` | 21 | 40120 | 15.16 | 7.34 | -51.6% |
| `coding` | 40 | 71470 | 10.26 | 35.98 | 250.7% |
| `orchestrator` | 56 | 111930 | 17.48 | 14.74 | -15.7% |
| `research` | 175 | 293261 | 36.35 | 44.46 | 22.3% |
| `ops` | 221 | 373976 | 33.25 | 30.28 | -8.9% |
| `full` | 375 | 628701 | 47.43 | 58.85 | 24.1% |

## Simple call latency by concurrency

| Clients | Calls | p50 before → after (ms) | p95 before → after (ms) | p99 before → after (ms) |
| ---: | ---: | --- | --- | --- |
| 1 | 100 | 7.90 → 4.49 (-43.2%) | 21.74 → 6.42 (-70.5%) | 22.27 → 10.14 (-54.5%) |
| 10 | 100 | 73.97 → 32.13 (-56.6%) | 147.74 → 37.31 (-74.7%) | 150.67 → 44.17 (-70.7%) |
| 50 | 100 | 327.69 → 146.15 (-55.4%) | 523.58 → 247.21 (-52.8%) | 552.30 → 257.51 (-53.4%) |

## Method

- Server: `node --enable-source-maps --max-old-space-size=192 --max-semi-space-size=8 dist-server/server.mjs` (the production bundle) with a temporary `AGENT_ENV_HOME`, `NODE_ENV=production` and `AGENT_ENV_UI_TOKEN`; OTel off.
- Cold start: 3 fresh processes; ready when `initialize` returns protocolVersion `2025-11-25`. Samples: 1194.8, 1067.3, 1143.4 ms.
- Memory: RSS after initialize (median of 3 cold runs: 265.6, 262.6, 264.8 MB), after the 100 calls of the 1-client batch, and after all batches.
- `tools/list`: all 7 profiles on `/mcp`, 3 runs per profile, median.
- Calls: `memory_list` with `{}` on the `full` profile, 100 calls per concurrency level (1, 10, 50), one warm-up call excluded.
- Thresholds are in `scripts/bench-server-config.json`; CI runs the same script with `--check`.


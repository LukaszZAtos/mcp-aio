# Server speed and memory benchmark (before and after)

Generated 2026-12-16T06:32:26.273Z by `npx tsx scripts/bench-server.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Cold start is spawn of the real server process through the first successful `initialize` response on `/mcp`. Memory is the child process RSS from `/proc/<pid>/status` (or `ps`). Latency is the client round trip for `memory_list({})` through `/mcp` on the full profile; percentiles use nearest rank.

Previous report, kept beside this one: [`startup-r12.md`](startup-r12.md) (R12, before lazy schemas); [`startup-r10.md`](startup-r10.md) (R10).

## Summary

| Metric | Before | After | Threshold | Result |
| --- | ---: | ---: | ---: | --- |
| Cold start median (ms) | 1143.40 | 1098.79 | ≤ 3000 | PASS |
| RSS after start (MB) | 264.76 | 227.84 | ≤ 450 | PASS |
| RSS after first tools/call (MB) | — | 228.77 | ≤ 700 | PASS |
| RSS after 100 calls (MB) | 335.75 | 261.82 | ≤ 700 | PASS |
| Call p95 at 50 clients (ms) | 247.21 | 210.11 | ≤ 1000 | PASS |

R13 targets: RSS after start target ≤ 200 MB missed locally (227.8 MB; Node v24.22.1 alone uses about 130 MB RSS in this environment); cold start target ≤ 700 ms locally missed (1098.8 ms; the 10 MB production bundle compiles in about 200 ms). The p95 regression limit of 5% at 50 clients passed.

<!-- memory-load:start -->
## Memory load test (R13)

Generated 2026-12-16T06:31:32.856Z by `npx tsx scripts/memory-load.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Server: `node --enable-source-maps --max-old-space-size=192 --max-semi-space-size=8 dist-server/server.mjs`; 1000 mixed calls (memory_list, model_price_list, golden_task_list, mcp_apps_status, skill_list, task_list, token_savings_report) and 200 extra sessions. RSS is the child process RSS from `/proc/<pid>/status` (fallback `ps`).

| Point | RSS (MB) |
| --- | ---: |
| After start (initialize) | 237.7 |
| After 100 calls | 258.7 |
| After 200 calls | 262.5 |
| After 300 calls | 263.1 |
| After 400 calls | 263.4 |
| After 500 calls | 270.0 |
| After 600 calls | 284.3 |
| After 700 calls | 284.3 |
| After 800 calls | 284.3 |
| After 900 calls | 285.6 |
| After 1000 calls | 288.6 |
| After 200 extra sessions | 288.6 |
| After forced GC | 252.2 |

Growth from 100 calls to 1000 calls: **11.5%** (limit ≤ 15%).

| Check | Actual | Limit | Result |
| --- | ---: | ---: | --- |
| `rssAfter100Mb` | 258.7 MB | ≤ 450.0 MB | PASS |
| `growthFinalVs100Pct` | 11.5 % | ≤ 15.0 % | PASS |
| `rssAfterGcVsStartPct` | 6.1 % | ≤ 20.0 % | PASS |
<!-- memory-load:end -->

## What changed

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
| `gateway` | 4 | 7644 | 27.78 | 6.14 | -77.9% |
| `minimal` | 21 | 40218 | 7.34 | 6.79 | -7.5% |
| `coding` | 40 | 71470 | 35.98 | 10.16 | -71.8% |
| `orchestrator` | 56 | 111930 | 14.74 | 11.06 | -25.0% |
| `research` | 175 | 293359 | 44.46 | 20.07 | -54.9% |
| `ops` | 221 | 373976 | 30.28 | 24.46 | -19.2% |
| `full` | 376 | 630718 | 58.85 | 38.11 | -35.2% |

## Simple call latency by concurrency

| Clients | Calls | p50 before → after (ms) | p95 before → after (ms) | p99 before → after (ms) |
| ---: | ---: | --- | --- | --- |
| 1 | 100 | 4.49 → 4.58 (2.0%) | 6.42 → 7.14 (11.2%) | 10.14 → 9.08 (-10.5%) |
| 10 | 100 | 32.13 → 30.38 (-5.4%) | 37.31 → 51.26 (37.4%) | 44.17 → 53.05 (20.1%) |
| 50 | 100 | 146.15 → 134.38 (-8.1%) | 247.21 → 210.11 (-15.0%) | 257.51 → 218.11 (-15.3%) |

## Method

- Server: `node --enable-source-maps --max-old-space-size=192 --max-semi-space-size=8 dist-server/server.mjs` (the production bundle) with a temporary `AGENT_ENV_HOME`, `NODE_ENV=production` and `AGENT_ENV_UI_TOKEN`; OTel off.
- Cold start: 3 fresh processes; ready when `initialize` returns protocolVersion `2025-11-25`. Samples: 1135.1, 1098.8, 921.9 ms.
- Memory: RSS after initialize (median of 3 cold runs: 227.8, 240.2, 226.9 MB), after the first tools/call (lazy build; 228.8, 241.2, 228.6 MB), after the 100 calls of the 1-client batch, and after all batches.
- `tools/list`: all 7 profiles on `/mcp`, 3 runs per profile, median.
- Calls: `memory_list` with `{}` on the `full` profile, 100 calls per concurrency level (1, 10, 50), one warm-up call excluded.
- Thresholds are in `scripts/bench-server-config.json`; CI runs the same script with `--check`.


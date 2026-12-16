# Server speed and memory benchmark (before and after)

Generated 2026-12-16T01:20:17.348Z by `npx tsx scripts/bench-server.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Cold start is spawn of the real server process through the first successful `initialize` response on `/mcp`. Memory is the child process RSS from `/proc/<pid>/status` (or `ps`). Latency is the client round trip for `memory_list({})` through `/mcp` on the full profile; percentiles use nearest rank.

## Summary

| Metric | Before | After | Threshold | Result |
| --- | ---: | ---: | ---: | --- |
| Cold start median (ms) | 2082.54 | 2182.16 | ≤ 6000 | PASS |
| RSS after start (MB) | 378.76 | 382.71 | ≤ 600 | PASS |
| RSS after 100 calls (MB) | 699.07 | 510.46 | ≤ 800 | PASS |
| Call p95 at 50 clients (ms) | 13002.16 | 528.60 | ≤ 1500 | PASS |

## What changed

- The console caches the registered tool catalog per stores, profile, era and read-only mode (`buildMcpServerInstance` with `cacheRegistrations`). A cached entry keeps the SDK tool configs and guarded handlers; each request replays them on a fresh server instance, while session/agent/run options come from the request context.
- The cheap fold check reads the zod object shape instead of converting every input schema to JSON; catalog input/output JSON schemas are created lazily; the tools digest is skipped on `tools/call` and `tools/list` responses that never serialize capabilities.
- The cached input schema conversion is memoized inside `lenientSchema`, so repeated `tools/list` on the same profile does not re-parse zod schemas.

## `tools/list` per profile (median of runs)

| Profile | Tools | JSON bytes | Before (ms) | After (ms) | Change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | 3 | 5627 | 175.20 | 5.96 | -96.6% |
| `minimal` | 19 | 35865 | 82.43 | 9.49 | -88.5% |
| `coding` | 40 | 71470 | 95.12 | 20.57 | -78.4% |
| `orchestrator` | 50 | 98129 | 113.54 | 12.81 | -88.7% |
| `research` | 173 | 289006 | 166.95 | 31.52 | -81.1% |
| `ops` | 218 | 367861 | 167.04 | 34.40 | -79.4% |
| `full` | 368 | 613016 | 221.76 | 57.38 | -74.1% |

## Simple call latency by concurrency

| Clients | Calls | p50 before → after (ms) | p95 before → after (ms) | p99 before → after (ms) |
| ---: | ---: | --- | --- | --- |
| 1 | 100 | 141.25 → 8.59 (-93.9%) | 165.11 → 20.71 (-87.5%) | 184.85 → 23.13 (-87.5%) |
| 10 | 100 | 1344.84 → 69.06 (-94.9%) | 1580.48 → 150.22 (-90.5%) | 2362.29 → 155.10 (-93.4%) |
| 50 | 100 | 6674.88 → 315.25 (-95.3%) | 13002.16 → 528.60 (-95.9%) | 13524.63 → 549.54 (-95.9%) |

## Method

- Server: `node --import tsx server.ts` with a temporary `AGENT_ENV_HOME`, `NODE_ENV=production` and `AGENT_ENV_UI_TOKEN`; OTel off.
- Cold start: 3 fresh processes; ready when `initialize` returns protocolVersion `2025-11-25`. Samples: 2208.3, 2088.8, 2182.2 ms.
- Memory: RSS after initialize (median of 3 cold runs: 382.7, 383.6, 380.2 MB), after the 100 calls of the 1-client batch, and after all batches.
- `tools/list`: all 7 profiles on `/mcp`, 3 runs per profile, median.
- Calls: `memory_list` with `{}` on the `full` profile, 100 calls per concurrency level (1, 10, 50), one warm-up call excluded.
- Thresholds are in `scripts/bench-server-config.json`; CI runs the same script with `--check`.


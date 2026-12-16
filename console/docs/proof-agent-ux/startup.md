# Server speed and memory benchmark (before and after)

Generated 2026-12-16T02:54:05.053Z by `npx tsx scripts/bench-server.mts` on Node v24.22.1 (linux x64, 4 CPUs).
Cold start is spawn of the real server process through the first successful `initialize` response on `/mcp`. Memory is the child process RSS from `/proc/<pid>/status` (or `ps`). Latency is the client round trip for `memory_list({})` through `/mcp` on the full profile; percentiles use nearest rank.

Previous report, kept beside this one: [`startup-r9b.md`](startup-r9b.md) (R9b, `tsx server.ts`).

## Summary

| Metric | Before | After | Threshold | Result |
| --- | ---: | ---: | ---: | --- |
| Cold start median (ms) | 2182.16 | 1163.15 | ≤ 3000 | PASS |
| RSS after start (MB) | 382.71 | 308.27 | ≤ 450 | PASS |
| RSS after 100 calls (MB) | 510.46 | 568.66 | ≤ 700 | PASS |
| Call p95 at 50 clients (ms) | 528.60 | 523.58 | ≤ 1000 | PASS |

## What changed

- `npm run build` now runs the client build and `build:server`; esbuild bundles `server.ts` and the stdio CLI into `dist-server/server.mjs` and `dist-server/stdio.mjs` with linked source maps that point at the real TypeScript files.
- `npm start`, the Docker image and this benchmark run `node --enable-source-maps dist-server/server.mjs`. There is no `tsx` and no TypeScript transpilation at startup; `npm run dev` stays `tsx server.ts` with the Vite middleware and HMR.
- Files the server reads at runtime are copied into `dist-server/`: `routing/prices.json`, `golden/tasks/` and `docs/proof-agent-ux/eval.json`. `/api/mcp/profiles` and host snippets point at `dist-server/stdio.mjs` when running the bundle.
- The Docker runtime installs no `node_modules` and copies no TypeScript sources: it carries only `package.json`, `dist/` and `dist-server/` and starts with the same command as `npm start`.
- Cold start and RSS after start drop because the server loads one prebuilt bundle instead of tsx and the TypeScript module graph; RSS after 100 calls is slightly higher and stays under its threshold.

## `tools/list` per profile (median of runs)

| Profile | Tools | JSON bytes | Before (ms) | After (ms) | Change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | 3 | 5627 | 5.96 | 6.99 | 17.3% |
| `minimal` | 19 | 35865 | 9.49 | 15.16 | 59.7% |
| `coding` | 40 | 71470 | 20.57 | 10.26 | -50.1% |
| `orchestrator` | 50 | 98129 | 12.81 | 17.48 | 36.5% |
| `research` | 173 | 289006 | 31.52 | 36.35 | 15.3% |
| `ops` | 219 | 369721 | 34.40 | 33.25 | -3.3% |
| `full` | 369 | 614876 | 57.38 | 47.43 | -17.3% |

## Simple call latency by concurrency

| Clients | Calls | p50 before → after (ms) | p95 before → after (ms) | p99 before → after (ms) |
| ---: | ---: | --- | --- | --- |
| 1 | 100 | 8.59 → 7.90 (-8.0%) | 20.71 → 21.74 (5.0%) | 23.13 → 22.27 (-3.7%) |
| 10 | 100 | 69.06 → 73.97 (7.1%) | 150.22 → 147.74 (-1.7%) | 155.10 → 150.67 (-2.9%) |
| 50 | 100 | 315.25 → 327.69 (3.9%) | 528.60 → 523.58 (-0.9%) | 549.54 → 552.30 (0.5%) |

## Method

- Server: `node --enable-source-maps dist-server/server.mjs` (the production bundle) with a temporary `AGENT_ENV_HOME`, `NODE_ENV=production` and `AGENT_ENV_UI_TOKEN`; OTel off.
- Cold start: 3 fresh processes; ready when `initialize` returns protocolVersion `2025-11-25`. Samples: 1163.2, 1155.1, 1183.7 ms.
- Memory: RSS after initialize (median of 3 cold runs: 314.4, 308.3, 305.8 MB), after the 100 calls of the 1-client batch, and after all batches.
- `tools/list`: all 7 profiles on `/mcp`, 3 runs per profile, median.
- Calls: `memory_list` with `{}` on the `full` profile, 100 calls per concurrency level (1, 10, 50), one warm-up call excluded.
- Thresholds are in `scripts/bench-server-config.json`; CI runs the same script with `--check`.


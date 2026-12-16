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

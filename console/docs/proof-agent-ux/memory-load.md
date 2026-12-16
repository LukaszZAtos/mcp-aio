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

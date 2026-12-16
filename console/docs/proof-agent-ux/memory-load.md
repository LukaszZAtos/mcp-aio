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

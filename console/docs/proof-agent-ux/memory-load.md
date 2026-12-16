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

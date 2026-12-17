# R88 collision probes outside control1-control12

Source: scripts/agent-ux-r88-probes.json (SHA-256 5bfd8c0ddf4d70745979f4668381fed196c9aea585e4469b93af65ffe2cb2381). These 24 probes are on intent collisions between new surfaces and older tasks, are not part of control1-control12 and are not listed in controlSets. Informational measurement only.

## First probe run (blind baseline)

Queries: 24 | top-1: 0.833 | top-3: 0.917 | MRR: 0.868 | no-tool: 0/0 | misses: 4

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| lang en | 4 | 1.000 | 1.000 | 1.000 |
| lang pl | 4 | 1.000 | 1.000 | 1.000 |
| lang de | 4 | 0.750 | 1.000 | 0.875 |
| lang es | 4 | 0.750 | 1.000 | 0.833 |
| lang fr | 4 | 1.000 | 1.000 | 1.000 |
| lang uk | 4 | 0.500 | 0.500 | 0.500 |

Status: informational probe run; top-1 0.833 (20/24), 4 misses. No tuning before this run.

### First-run misses

| ID | Lang | Query | Expected | Rank | Predicted |
| --- | --- | --- | --- | ---: | --- |
| r88-11 | de | zeig mir die logs vom prozess | process_logs | 2 | process_list, process_logs, process_stop |
| r88-13 | es | muestra los logs de la aplicación | app_logs | 3 | interaction_log_query, git_log, app_logs |
| r88-21 | uk | покажи логи процесу | process_logs | — |  |
| r88-22 | uk | що вміє цей MCP-сервер? | capability_lookup | — | mcp_bridge_list, mcp_apps_diff, mcp_apps_budget |

## After-fix probe rerun

Queries: 24 | top-1: 1.000 | top-3: 1.000 | MRR: 1.000 | no-tool: 0/0 | misses: 0

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| lang en | 4 | 1.000 | 1.000 | 1.000 |
| lang pl | 4 | 1.000 | 1.000 | 1.000 |
| lang de | 4 | 1.000 | 1.000 | 1.000 |
| lang es | 4 | 1.000 | 1.000 | 1.000 |
| lang fr | 4 | 1.000 | 1.000 | 1.000 |
| lang uk | 4 | 1.000 | 1.000 | 1.000 |

Status: informational probe rerun; top-1 1.000 (24/24), top-3 1.000, MRR 1.000, 0 misses.

### After-fix misses

| ID | Lang | Query | Expected | Rank | Predicted |
| --- | --- | --- | --- | ---: | --- |
| — | — | no misses | — | — | — |

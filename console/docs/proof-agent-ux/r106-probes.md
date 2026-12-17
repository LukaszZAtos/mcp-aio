# R106 collision probes outside control1-control12

Source: scripts/agent-ux-r106-probes.json (SHA-256 56d6f14e2f91dc9bfddf0f803da42822fba371ac48dd41ff984d3e6a27b7ba5a). These 24 probes cover collisions between fresh non-tool surfaces (feedback reports/statistics, events/subscriptions/webhooks and server discovery/card/catalog) and catalog tools. They are not part of control1-control12 and are not listed in controlSets. Informational measurement only.

## First probe run (blind baseline)

Queries: 24 | top-1: 0.542 | top-3: 0.542 | MRR: 0.542 | no-tool: 13/24 | misses: 11

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| lang en | 4 | 0.500 | 0.500 | 0.500 |
| lang pl | 4 | 0.750 | 0.750 | 0.750 |
| lang de | 4 | 0.500 | 0.500 | 0.500 |
| lang es | 4 | 0.500 | 0.500 | 0.500 |
| lang fr | 4 | 0.250 | 0.250 | 0.250 |
| lang uk | 4 | 0.750 | 0.750 | 0.750 |

Status: informational probe run; top-1 0.542 (13/24), 11 misses. No tuning before this run.

### First-run misses

| ID | Lang | Query | Expected | Rank | Predicted |
| --- | --- | --- | --- | ---: | --- |
| r106-03 | en | show the MCP event types and delivery modes supported by the server |  | — | mcp_bridge_list, mcp_apps_status, mcp_bridge_add |
| r106-04 | en | show the MCP server card for this server |  | — | mcp_bridge_list, mcp_apps_status, mcp_bridge_add |
| r106-08 | pl | pokaz dokument odkrywania serwera MCP server/discover |  | — | mcp_bridge_list, mcp_apps_status, mcp_bridge_add |
| r106-11 | de | abonniere den ereignis-stream des mcp-servers |  | — | mcp_bridge_add, mcp_apps_status, mcp_bridge_list |
| r106-12 | de | zeig den ai-catalog des mcp-servers |  | — | mcp_bridge_list, mcp_bridge_sync, mcp_bridge_call |
| r106-15 | es | muestra las suscripciones de webhook del servidor |  | — | webhook_list, webhook_create, webhook_delete |
| r106-16 | es | muestra la tarjeta del servidor mcp server card |  | — | mcp_bridge_list, mcp_bridge_call, mcp_bridge_sync |
| r106-18 | fr | affiche les statistiques des retours par type et outil |  | — | usage_report, usage_learning_report, browser_click |
| r106-19 | fr | affiche le journal des livraisons webhook et rejoue la derniere |  | — | webhook_list, webhook_create, webhook_delete |
| r106-20 | fr | affiche la carte du serveur MCP et ses capacites de decouverte |  | — | mcp_bridge_list, mcp_apps_status, mcp_bridge_add |
| r106-24 | uk | покажи каталог AI та картку MCP-сервера |  | — | mcp_bridge_list, mcp_apps_budget, mcp_apps_diff |

## After-fix probe rerun

Queries: 24 | top-1: 1.000 | top-3: 1.000 | MRR: 1.000 | no-tool: 24/24 | misses: 0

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

# R519 research: what MCP gateways monitor in 2026

**Date:** 2026-12-26. **Scope:** read-only research for the R519 tool behaviour
read model. No tool, threshold, version or generated file changes here.

## Sources read on 2026-12-26

| Source | Date | What it shows |
| --- | --- | --- |
| [Vercel Observability: MCP](https://vercel.com/docs/observability/mcp) | updated 2026-12-16 | Public beta MCP tab built on OpenTelemetry MCP `SERVER` spans. Panels: tool calls, failed calls by reason, P50/P75/P95 latency, P50/P95 response size, top tools and clients. Tables show per-tool call volume, failure rate, P50/P95/Max and P95/total tokens. Response sizes are bytes (4 bytes per token estimate). |
| [Vercel changelog: Monitor MCP servers](https://vercel.com/changelog/monitor-mcp-servers-in-vercel-observability) | 2026-12-02 | States the core problem: `/mcp` traffic previously looked like HTTP requests, and HTTP 200 can still carry a failed tool call. Their tab tracks volume, failure reasons, P50/P75/P95 latency and client usage. |
| [Flowlines: How to monitor a remote MCP server](https://flowlines.ai/blog/remote-mcp-server-monitoring) | updated 2026-10-22 | Metrics per tool: request rate, error ratio split by class, p50/p95/p99 latency, payload size, saturation, auth failures. Example alerts: error rate above 5% for 5 min **and** at least 100 calls; P95 above 2 s for 5 min **and** at least 100 calls. States thresholds are starting points to tune. |
| [Azure API Management: Monitor MCP servers](https://learn.microsoft.com/en-us/azure/api-management/monitor-mcp-servers) | 2026 | Kusto examples for p50/p95 latency per tool and per-tool error rate over 5-minute bins from `tools/call` spans. |
| [Google Cloud: Monitor MCP traffic](https://docs.cloud.google.com/mcp/monitor-mcp-servers) | 2026 | Per-tool error rate and p99 latency by MCP primitive; explains p99 finds tail outliers that averages hide. |
| [WSO2: MCP monitoring](https://wso2.com/api-platform/learn/mcp-monitoring) | 2026-08-24 | Track per tool, not per server: call frequency and spikes, latency percentiles, payload size and backend time. Payload matters because output goes into the model context window and inflates token cost. |
| [Kong AI Gateway: Gen AI OpenTelemetry metrics](https://developer.konghq.com/ai-gateway/ai-otel-metrics) | 2026 | MCP metrics include response body size, request error count and latency, labelled by MCP method and tool. |
| [Last9: MCP server monitoring with OpenTelemetry](https://last9.io/blog/mcp-server-monitoring) | 2026-10-19 | OpenTelemetry conventions define `mcp.server.operation.duration` with `mcp.method.name`, `gen_ai.tool.name` and `error.type`, so rate, error rate and latency per tool come from one metric. |
| [Databricks: Metrics for AI agents and MCP tools](https://answers.databricks.com/metrics-track-ai-agents-mcp-tools) | 2026-10-28 | Per-tool call volume and failure rate, policy denials, caller identity, error types, latency percentiles and token volume tied to an owner. |

## What operators look at

1. **Errors per tool, not per server.** HTTP 200 hides a tool failure. A tool
   that returns `isError: true` or a tool-level error must be counted per tool.
   Gateways split protocol, auth, transport and tool errors.
2. **Latency percentiles p50/p95/p99.** Averages hide the tail that agents wait
   on. p95 is the usual alert candidate; p99 catches cold starts and outliers.
3. **Response size and token cost.** Tool output goes straight into the model
   context. Vercel shows P50/P95 response size and estimated tokens
   (4 bytes per token); WSO2 says oversized output inflates cost and can degrade
   answers.
4. **Trend over a window.** Operators compare the current window with the
   previous one to see call-rate spikes, error surges and payload growth.
5. **Anomalies with low noise.** Alert rules combine a ratio with a minimum
   volume so a handful of calls does not page anyone at night.
6. **Ownership and auth.** Per-token attribution and scope checks appear across
   the sources; a caller must not see another caller's calls.

## Thresholds chosen for this console and why

The console is a local, single-operator view over `TraceStore` with low call
volume (tens to hundreds of calls, not 100 calls per 5 minutes). We reuse the
existing `trace-anomaly` engine defaults instead of inventing a second rule set.

| Rule | Value | Why |
| --- | --- | --- |
| Read-model window | 60 min, previous 60 min | Matches one operator session; gives enough samples for p50/p95/p99 without loading the whole trace file. Configurable 1–1440 min. |
| Error-rate surge | error rate >= 40% **and** at least 5 errors in the window | Flowlines uses 5% with >= 100 calls. At local volume 100 calls per window is rarely reached, so a 5% rule would either never fire or fire on 1 error out of 20. 5 errors and 40% keeps noise low and catches a broken tool. Severity is high at >= 75% error rate or >= 15 errors. |
| P95 latency regression | recent P95 >= 2.5x baseline P95, both >= 5 samples, recent P95 >= 500 ms | Flowlines alerts at P95 > 2 s. For local tools, a relative jump of 2.5x catches a real regression before it reaches 2 s; the 500 ms floor stops 20 ms -> 50 ms jitter from alerting. High at >= 5x. |
| Call-rate spike | 3x baseline rate with at least 15 recent calls | Existing `trace-anomaly` rule for runaway loops. Token-level findings stay on `/api/operator/anomalies`. |
| Payload size | `outputBytes` when present, else `outputChars`, else `resultTokens * 4` | Same byte/estimate rule as Vercel and the trace store's R8d byte field; no new measurement. |
| Paging and filters | default 25 rows (1–100), offset paging; name substring and group filter | One page fits the panel and the response stays small. |

Per-tool alerts in this read model are the existing `error_rate_surge` and
`latency_regression` findings with `subjectType: 'tool'`. The alert list is
returned both as a top-level `alerts` array (for download or a script) and on
each tool row, so the console can show a badge without a second request. There
is no new store, no new notification channel, and no change to `/metrics`,
Prometheus rules or Grafana.

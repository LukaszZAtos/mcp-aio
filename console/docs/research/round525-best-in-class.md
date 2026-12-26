# R525 research: observability and governance for MCP, best in class

**Date:** 2026-12-26. **Scope:** read-only comparison for R525 and the R526
plan. This file adds no tool, version, threshold or generated file change.
Product capabilities below come from vendor documentation and standards pages
linked in the source tables. Where a claim was only available from a secondary
roundup, it is marked as such and not used for the ranking.

## 1. Market map

The market splits into three classes, and the classes overlap more in 2026 than
in 2025:

| Class | Leaders reviewed | Main job |
| --- | --- | --- |
| MCP gateway | [Docker MCP Gateway](https://docs.docker.com/ai/mcp-gateway), [Kong AI Gateway](https://developer.konghq.com/mcp), [Cloudflare MCP server portals](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals), [LiteLLM MCP](https://docs.litellm.ai/docs/mcp), [Portkey MCP Gateway](https://portkey.ai/docs/product/mcp-gateway), [Zuplo MCP Gateway](https://zuplo.com/docs/mcp-gateway/overview), [LangSmith Tool Gateway](https://docs.langchain.com/langsmith/tool-gateway), [AWS AgentCore Gateway and Policy](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/policy.html) | One endpoint, auth, tool allowlists, policy, per-call logs |
| Agent observability | [Langfuse](https://langfuse.com/docs), [LangSmith](https://docs.langchain.com/langsmith), [Arize Phoenix](https://arize.com/docs/phoenix), [Arize Signal](https://arize.com/docs/ax/observe/signal), [Braintrust](https://docs.braintrust.dev), [Helicone](https://docs.helicone.ai), [W&B Weave](https://weave-docs.wandb.ai), [Galileo](https://docs.galileo.ai), [Patronus](https://docs.patronus.ai/docs), [PostHog MCP Analytics](https://posthog.com/mcp-analytics) | Traces, latency and errors, evals, cost, alerts, issue triage |
| MCP governance and security | [MCP Registry](https://modelcontextprotocol.io/registry/about), [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10), [Invariant MCP-Scan](https://explorer.invariantlabs.ai/docs/mcp-scan), [Cisco MCP Scanner](https://github.com/cisco-ai-defense/mcp-scanner), [Cisco AI Defense](https://www.cisco.com/c/en/us/products/collateral/security/ai-defense/ai-defense-ds.html), [Lasso MCP Gateway](https://www.lasso.security/use-cases/mcp-security), [Zenity](https://zenity.io/platform/mcp-security), [SentinelOne Prompt Security](https://www.sentinelone.com/platform/prompt-security-agentic-ai-security), [MCP Guardian](https://github.com/rudraneel93/mcp-guardian) | Inventory, policy, poison and rug-pull detection, DLP, audit, compliance mapping |

Standards that define the bar:

- [MCP specification: authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization)
  and [security best practices](https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices):
  RFC 9728 protected-resource metadata, RFC 8707 resource indicators, OAuth 2.1
  audience checks, no token passthrough.
- [MCP specification: tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools):
  human-in-the-loop confirmation, input validation, access control, rate
  limits, audit logging.
- [OpenTelemetry GenAI MCP semantic conventions](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/mcp.md):
  `mcp.method.name`, `gen_ai.tool.name`, `jsonrpc.request.id`, `error.type`,
  `mcp.*` span names.
- [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10), including MCP03
  tool poisoning, MCP08 lack of audit and telemetry, MCP09 shadow MCP servers
  and [OWASP MCP Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html)
  with full-definition hash pinning.
- [OWASP AISVS C10 MCP Security](https://github.com/OWASP/AISVS/blob/main/1.01/en/0x10-C10-MCP-Security.md)
  for allowlisted servers and scope-filtered `tools/list`.

## 2. What best-in-class products ship

| Capability | Reference products and primary source | What "best" looks like |
| --- | --- | --- |
| Per-tool reliability: calls, errors, P50/P95/P99, payload bytes | [Vercel Observability MCP](https://vercel.com/docs/observability/mcp), [Azure API Management MCP monitoring](https://learn.microsoft.com/en-us/azure/api-management/monitor-mcp-servers), [Google Cloud MCP monitoring](https://docs.cloud.google.com/mcp/monitor-mcp-servers), [PostHog MCP Analytics](https://posthog.com/mcp-analytics) | Native OTel-based rollups per tool, error ratio by class, P95/P99, response size, agent feedback and intent clusters |
| OpenTelemetry GenAI/MCP export | [Langfuse OTel](https://langfuse.com/integrations/native/opentelemetry), [Phoenix](https://arize.com/docs/phoenix), [Weave](https://weave-docs.wandb.ai), [Kong GenAI OTel metrics](https://developer.konghq.com/ai-gateway/ai-otel-metrics) | Standard `gen_ai.*` and `mcp.*` spans and metrics ingestible by any OTLP backend |
| Online and offline evals, datasets, annotation queues | [Langfuse evaluation](https://langfuse.com/docs/evaluation/core-concepts), [Langfuse annotation queues](https://langfuse.com/docs/evaluation/evaluation-methods/annotation-queues), [Phoenix](https://arize.com/docs/phoenix), [Weave guardrails and monitors](https://weave-docs.wandb.ai/guides/evaluation/guardrails_and_monitors) | LLM-as-judge, code evaluators, datasets, experiments, human calibration |
| Threshold alerts and paging | [Langfuse alerts](https://langfuse.com/docs/observability/features/alerts), [LangSmith alerts](https://docs.langchain.com/langsmith/alerts), [Helicone alerts](https://docs.helicone.ai/features/alerts), [Galileo log alerts](https://docs.galileo.ai/how-to-guides/basics/set-up-alerts-on-logs) | Error rate, latency, cost, feedback score, eval score; Slack, PagerDuty, webhooks, GitHub Actions |
| Issue clustering with evidence and proposed fix | [Arize Signal](https://arize.com/docs/ax/observe/signal) | Scheduled sweeps group recurring failures into ranked issues with trace evidence and a proposed prompt, code, config or eval fix; Enterprise can open fix PRs |
| Cost and token tracking with spend alerts | [Langfuse token and cost tracking](https://langfuse.com/docs/observability/features/token-and-cost-tracking), [Helicone cost alerts](https://docs.helicone.ai/features/alerts) | Cost per observation, alerts, budgets |
| Tool allowlists and per-consumer tool ACL | [Docker profiles](https://github.com/docker/mcp-gateway/blob/main/docs/profiles.md), [LiteLLM MCP control](https://docs.litellm.ai/docs/mcp_control), [Cloudflare MCP portals](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals), [Portkey MCP Gateway](https://portkey.ai/docs/aigw/product/mcp-gateway) | Per key, team, user or portal tool enable/disable, inheritance, portal-selected tools and prompts |
| OAuth 2.1 and IdP-brokered upstream auth | [LiteLLM MCP OAuth](https://docs.litellm.ai/docs/mcp_oauth), [Portkey MCP auth](https://portkey.ai/features/mcp), [Cloudflare MCP portals GA](https://developers.cloudflare.com/changelog/post/2026-09-24-mcp-portals-ga) | AS discovery, DCR, PKCE, client credentials, token exchange, no raw token to client |
| Policy-as-code and human approval | [AWS AgentCore Policy (Cedar)](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/policy.html), [Docker governance](https://docs.docker.com/ai/sandboxes/governance/access-controls/mcp), [LangSmith Tool Gateway](https://docs.langchain.com/langsmith/tool-gateway) | Cedar/OPA rules, approve/edit/reject interrupts, approval policies for a tool call |
| Guardrails and DLP on arguments and results | [LiteLLM MCP guardrail](https://docs.litellm.ai/docs/mcp_guardrail), [Portkey MCP guardrails](https://portkey.ai/docs/product/mcp-gateway/guardrails), [Lasso](https://www.lasso.security/use-cases/mcp-security) | Presidio PII block/mask before and after a call, JSON schema and regex checks, DLP |
| Tool-definition integrity and change monitoring | [Invariant MCP-Scan](https://explorer.invariantlabs.ai/docs/mcp-scan), [Cisco MCP Scanner](https://github.com/cisco-ai-defense/mcp-scanner), [AI Security Gateway tool change monitor](https://docs.aisecgateway.com/features/mcp-tool-change.html), [MCP Guardian](https://github.com/rudraneel93/mcp-guardian) | Full-definition hash pinning, description/schema/annotation diffs, poisoning checks, drift detection |
| Audit logs and compliance reports | [LangSmith audit logs](https://docs.langchain.com/langsmith/audit-logs), [Langfuse audit logs](https://langfuse.com/docs/administration/audit-logs), [Lasso](https://www.lasso.security/use-cases/mcp-security), [MCP Guardian](https://github.com/rudraneel93/mcp-guardian) | Call and configuration-change audit, retention, OWASP/NIST/MITRE mapping, SOC2/HIPAA/PCI reports |
| Outcome analytics and gateway metrics | [Zuplo MCP analytics](https://zuplo.com/docs/mcp-gateway/observability/analytics), [Zato MCP alerts](https://zato.io/docs/ai/mcp/alerts.html), [Docker MCP Gateway](https://docs.docker.com/ai/mcp-gateway) | Seven outcome classes, failure origin, threshold alerts, call logging and interceptors |
| Registry and discovery | [MCP Registry](https://modelcontextprotocol.io/registry/about), [Cloudflare portals](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals) | Verified namespace, `server.json`, discovery API, portal catalogue |

## 3. Gap analysis: mcp-aio today against the leaders

This table uses the current repository at version `0.1.75` (397 tools, 53
groups). "Have" means code or documentation exists in this repository today.

| Area | What we have (R519-R525 and earlier) | What best-in-class has that we lack | Real advantage for us? |
| --- | --- | --- | --- |
| Per-tool reliability | R519 `GET /api/observability/tools`: calls, errors, error rate, P50/P95/P99, payload bytes, alerts, R522 before/after effect; R525 exact error-rate comparison | Native OTel per-tool dashboards, error classification by protocol/auth/transport/tool, outcome classes (Zuplo), agent intent clusters (PostHog) | Partial: our data is first-party and zero-instrumentation, but we have fewer dimensions (no protocol/auth split) |
| MCP gateway | Gateway profile (4 meta-tools), `tool_search`, 397 tools in 53 groups, 7 profiles, tool surface manifest and pin, response cache, bridge policy and audit | Cedar/OPA policy-as-code, portal per-user tool provisioning, upstream federation OAuth with DCR/PKCE, failover and load balancing | Strong in single-binary gateway + catalog; weaker in policy portability and federation auth |
| OAuth and access control | OAuth 2.1 authorization server, RFC 9207 `iss`, RFC 8707 resource indicators, PKCE, scopes, per-token ownership, request limits, tools/call rate limit (R125), agent limits | Enterprise SSO/SCIM, org/team hierarchy, IdP-brokered upstream OAuth, per-user portal ACLs | Medium: covers spec MUSTs and per-token isolation; enterprise identity gaps remain |
| OTel and export | Optional OTLP/HTTP JSON spans with `mcp.method.name`, `gen_ai.operation.name`, `gen_ai.tool.name`, `rpc.status_code`; Prometheus metrics; JSON/CSV export for R519-R524 | OTLP logs/metrics for every task/recommendation/regression event and backend-native dashboards | Medium: spans exist; the new R522-R524 effect/task data is not yet exported as OTel events |
| Deterministic effect measurement | R522 before/after effect; R523 `1x`/`2x`/`4x` post-evidence trend, baseline, verdict; R524 auto `verified`; R525 p95 and pattern reopen | Most products stop at alerts and eval scores; Arize Signal proposes a fix but does not document a measured post-fix verification gate or automatic reopen | **Strong differentiator:** measured proof attached to a remediation state |
| Remediation loop | R520-R521 recommendations and feedback reports; R522 task lifecycle (`open`, `accepted`, `resolved`, `verified`, `dismissed`); R523 regressions; R524 `regressionSummary` and `open_regressions`; R525 composite filters and worst-regression order | Signal ranked issues with trace evidence and proposed fix PRs; PostHog agent feedback and missing-capability clusters; alert routing to Slack/PagerDuty | **Strong differentiator:** telemetry -> recommendation -> evidence -> measured verified -> automatic reopen. Gap: no automatic PR or issue tracker sync |
| Regression detection | Error-rate `WORSE`, pattern recurrence, R525 P95 latency growth (same thresholds as R519: >=2.5x, >=5 samples, >=500 ms), regression summary and history | Definition-change detection via hashes (MCP-Scan, AI Security Gateway) and drift acknowledgement (Patronus) | Strong on **behavioral** regressions; definition pinning exists via surface manifest but is not correlated with behavioral regressions |
| Evals and quality | `eval_judge` model-graded rubric, evals tools; static and golden-task suites | LLM-judge online evals over live traces, datasets, experiments, annotation queues, human-vs-judge calibration | Medium: we have pieces; no live-eval pipeline or annotation queue |
| Cost and budgets | Cost ledger and receipts, token budgets, budget envelopes, agent `maxCostUsd`, profile token costs | Cost tracking per trace/observation, spend alerts built into observability UI | Comparable for local use; lacks per-model/provider spend dashboard and alert routing |
| Guardrails and DLP | Output guardrail, secret redaction, prompt-injection checks, security posture score, Lethal Trifecta check | Enterprise DLP, PII block/mask on tool args and results, webhook/JSON-schema guardrails on MCP calls | Medium: tool-argument DLP and compliance mapping are thinner |
| Audit and governance | Traces, bridge audit, C1 ledger, approval gates, security scan, surface pin/manifest, registry ledger hash chain | Tamper-resistant admin audit with retention and read-access events, compliance reports mapped to OWASP/NIST/MITRE, SSO | Medium: strong local evidence chain; no org retention/reporting product |
| Alerts | Operator alerts, trace anomalies, `open_regressions` recommendation, events webhooks with signatures/retry | Threshold alerts to Slack/PagerDuty/email, eval alerts, SLO burn-rate alerting | Gap: no native notification integrations and no paging grade routing |
| Scale and operations | Local JSON stores with atomic writes, locks, caps (500 tasks, 500 feedback reports, 5000 trace read); paging 1-100 | Managed multi-tenant cloud, long retention, high availability, streaming ingest | Gap for large teams; acceptable for the local operator scope |

### Bugs found in R519-R525 during the R525 review

Detailed in `console/docs/proof/r525-regressions-and-review.md`; summary:

1. Rounded `errorRate` (3 decimals) hid small error-rate changes on large
   samples (for example 1/10000 vs 2/10000); comparison now uses exact count
   cross-multiplication.
2. Future-dated samples could enter a trend window before `nowMs`; the trend
   now ignores samples after the evaluation time.
3. R525 closed the missing P95 growth trigger for reopening `resolved` and
   `verified` tasks, using the existing R519 P95 thresholds.
4. Stored task timestamps with time-zone offsets were sorted as text; stored
   timestamps are now normalised to UTC and sorted by epoch.
5. R519 `lastCallAt` sort and R521 feedback report sort used text order across
   offset timestamps; both now sort by epoch.
6. R521 feedback pattern window included the exact start boundary while trace
   windows exclude it; now consistent.
7. CSV fallback `[task_summary]` omitted `verified`; now includes it.
8. `taskRegressionSummary` and regression rows now expose P95 baseline/window
   fields; the `open_regressions` alert mentions P95 when that is the trigger.
9. Parallel writes were already serialized by the store lock; R525 adds
   regression coverage for parallel verify/reopen/accept and for shared trend
   computation reuse on large task lists.

## 4. Ranking

### 4.1 Closest reference products for our scope

Scores are 1-5 for how much a product teaches or competes with the R519-R525
observability/governance loop. They are a research judgement, not a benchmark.

| Rank | Product | Class | Why it ranks here | Where we differ |
| --- | --- | --- | --- | --- |
| 1 | [LangSmith Tool Gateway](https://docs.langchain.com/langsmith/tool-gateway) + [LangSmith](https://docs.langchain.com/langsmith) | Gateway + observability | Closest combined gateway, tracing, approval policies and audit logs | We add per-tool reliability, task lifecycle, measured verification and regression reopen |
| 2 | [Arize Signal](https://arize.com/docs/ax/observe/signal) | Agent observability | Closest to recommendations: ranked issues, trace evidence, proposed fix | Signal does not document measured post-fix verification or automatic reopen |
| 3 | [Langfuse](https://langfuse.com/docs) | Agent observability | Strong OTel, evals, prompts, alerts, annotation queues | No MCP gateway or remediation task gate |
| 4 | [Docker MCP Gateway](https://docs.docker.com/ai/mcp-gateway) | MCP gateway | Strong local gateway: profiles, interceptors, secrets blocking, signatures, logging | No per-tool effect/regression workflow |
| 5 | [LiteLLM MCP](https://docs.litellm.ai/docs/mcp) | Gateway | Broad MCP control: ACL, OAuth, guardrails, budgets, fallbacks | Proxy focus; no verified remediation loop |
| 6 | [Cloudflare MCP server portals](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals) | Gateway | Portal catalogues, per-portal tools/prompts, Code Mode and `minimize_tools` | No local task/regression proof |
| 7 | [Lasso](https://www.lasso.security/use-cases/mcp-security) / [MCP Guardian](https://github.com/rudraneel93/mcp-guardian) | Governance | Inventory, drift, policy, DLP, compliance mapping | Security-first; no behavioral effect verification |
| 8 | [PostHog MCP Analytics](https://posthog.com/mcp-analytics) | Observability | Per-tool errors, P95, feedback, intent clusters | Analytics only; no gateway or governance |
| 9 | [AWS AgentCore Policy](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/policy.html) + Gateway | Gateway + policy | Cedar policy-as-code, default deny | No local remediation loop |
| 10 | [Zuplo MCP Gateway](https://zuplo.com/docs/mcp-gateway/overview) | Gateway | Clean MCP outcome analytics and failure origin | No task/verification lifecycle |

### 4.2 Where our observability/governance stands

| Axis | Position | Evidence |
| --- | --- | --- |
| Closed-loop remediation | **Ahead of what we could find documented**: telemetry -> recommendation -> evidence task -> measured `verified` -> automatic reopen on error, P95 or pattern recurrence | R519-R525 code, proof files, tests |
| First-party gateway + observability + governance in one binary | **Strong**: no SDK instrumentation for the gateway path | 397 tools, 53 groups, gateway profile, trace store, security posture |
| Evals and quality | **Behind** leaders: no live LLM-judge evaluators, datasets or annotation queues | `eval_judge` exists, but no live eval pipeline |
| Enterprise governance | **Behind**: no SSO/SCIM, org hierarchy, compliance mapping reports, native Slack/PagerDuty routing | Token scopes, OAuth 2.1, bridge policy, approvals exist |
| Standard interoperability | **Behind**: OTel spans exist, but R522-R525 task/effect/regression events are not exported as OTel events | `otel.ts` covers tool spans and metrics |
| Alerting reach | **Behind**: recommendations and events webhooks exist, no native paging integrations | `open_regressions`, events webhook |

**Defensible claim:** "We found no product that documents a closed loop where
a remediation is marked verified only by a post-fix effect measurement and is
automatically reopened when the effect regresses." Keep the wording as "we
found no documented product"; do not claim "first" or "only".

## 5. R526 plan (8 points)

| # | Point | Why it gives real advantage | Size |
| --- | --- | --- | --- |
| 1 | Require a **completed** `4x` window before automatic `verified` (use `nowMs >= window.endAt`) and expose `verifiedWindowComplete` in the trend | Stops early verification from a partial `4x` window; keeps the R524 criteria unchanged | S |
| 2 | **OTel events for tasks, effects and regressions**: emit spans or log records with the existing task/regression ids, status, trigger (`WORSE`, `RECURRENCE`, `P95`) and measurement link | Makes the closed loop visible in Langfuse/Phoenix/Datadog without a second pipeline | M |
| 3 | **Regression trigger taxonomy in API/UI/export**: `trigger` (`error_rate`, `pattern_recurrence`, `p95_latency`), per-trigger counts in `regressionSummary`, and CSV trigger columns | Turns "REGRESSED" into an actionable diagnosis; supports filtering by cause | S |
| 4 | **Correlate surface pin changes with behavioral regressions**: when a task reopens, attach the latest tool surface pin/manifest change for the subject, if any | Links MCP03 definition change and behavioral regression; neither Docker/MCP-Scan nor Signal alone does both | M |
| 5 | **Regression routing through events**: emit an `observability.regression.opened` event and webhook subscription for `open_regressions`, with existing signing/retry; add a Slack/PagerDuty webhook recipe in docs | Closes the paging gap without adding a vendor SDK | S |
| 6 | **Investigation bundle**: `GET /api/observability/tasks/:id/report?format=json|md` with baseline vs windows, regressions, history, measurement links and export hashes | Audit-ready evidence for one incident; useful for humans and agents | M |
| 7 | **Owner/admin regression queue controls**: assignee, acknowledge/snooze, and SLA aging for open regressions in the task store and Call health | Turns alerts into a work queue for teams; stays owner-scoped | M |
| 8 | **Live eval hook for verification**: optional rubric/eval score attached to a task as a second verification signal (deterministic effect remains required) | Adds quality evaluation to the loop without replacing measured errors/latency | M |

## 6. Sources

Standards and registries:

- https://modelcontextprotocol.io/specification/latest/basic/authorization
- https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices
- https://modelcontextprotocol.io/specification/2026-07-28/server/tools
- https://modelcontextprotocol.io/registry/about
- https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/mcp.md
- https://owasp.org/projects/mcp-top-10
- https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html
- https://github.com/OWASP/AISVS/blob/main/1.01/en/0x10-C10-MCP-Security.md
- https://www.rfc-editor.org/rfc/rfc9728.html
- https://www.rfc-editor.org/rfc/rfc8707.html

Gateways:

- https://docs.docker.com/ai/mcp-gateway
- https://github.com/docker/mcp-gateway/blob/main/docs/security.md
- https://github.com/docker/mcp-gateway/blob/main/docs/profiles.md
- https://docs.docker.com/ai/sandboxes/governance/access-controls/mcp
- https://developer.konghq.com/mcp
- https://developer.konghq.com/ai-gateway/ai-otel-metrics
- https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals
- https://developers.cloudflare.com/changelog/post/2026-09-24-mcp-portals-ga
- https://zuplo.com/docs/mcp-gateway/overview
- https://zuplo.com/docs/mcp-gateway/observability/analytics
- https://portkey.ai/docs/product/mcp-gateway
- https://portkey.ai/docs/product/mcp-gateway/guardrails
- https://portkey.ai/features/mcp
- https://docs.litellm.ai/docs/mcp
- https://docs.litellm.ai/docs/mcp_control
- https://docs.litellm.ai/docs/mcp_oauth
- https://docs.litellm.ai/docs/mcp_guardrail
- https://docs.langchain.com/langsmith/tool-gateway
- https://docs.langchain.com/langsmith/tool-gateway-traces
- https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/policy.html

Observability:

- https://langfuse.com/docs
- https://langfuse.com/docs/observability/features/alerts
- https://langfuse.com/docs/observability/features/token-and-cost-tracking
- https://langfuse.com/docs/evaluation/core-concepts
- https://langfuse.com/docs/evaluation/evaluation-methods/annotation-queues
- https://langfuse.com/docs/administration/audit-logs
- https://langfuse.com/integrations/native/opentelemetry
- https://docs.langchain.com/langsmith
- https://docs.langchain.com/langsmith/alerts
- https://docs.langchain.com/langsmith/audit-logs
- https://arize.com/docs/phoenix
- https://arize.com/docs/ax/observe/signal
- https://docs.braintrust.dev
- https://docs.helicone.ai/features/alerts
- https://weave-docs.wandb.ai/guides/evaluation/guardrails_and_monitors
- https://docs.galileo.ai/how-to-guides/basics/set-up-alerts-on-logs
- https://docs.patronus.ai/docs/agent_evals/agent_observability
- https://posthog.com/mcp-analytics
- https://vercel.com/docs/observability/mcp
- https://learn.microsoft.com/en-us/azure/api-management/monitor-mcp-servers
- https://docs.cloud.google.com/mcp/monitor-mcp-servers
- https://zato.io/docs/ai/mcp/alerts.html

Governance and security:

- https://explorer.invariantlabs.ai/docs/mcp-scan
- https://github.com/cisco-ai-defense/mcp-scanner
- https://www.cisco.com/c/en/us/products/collateral/security/ai-defense/ai-defense-ds.html
- https://www.lasso.security/use-cases/mcp-security
- https://github.com/lasso-security/mcp-gateway
- https://zenity.io/platform/mcp-security
- https://www.sentinelone.com/platform/prompt-security-agentic-ai-security
- https://github.com/rudraneel93/mcp-guardian
- https://docs.aisecgateway.com/features/mcp-tool-change.html

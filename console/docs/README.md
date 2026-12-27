# Console documentation index

Start with the [console README](../README.md) for the architecture, tool
catalogue and API.

Before you change a tool, a host or a documented number, read
[contributing.md](contributing.md). It lists the rules from the workflows,
scripts and tests, with the real commands and limits.

| Document | What it covers |
| --- | --- |
| [mcp-surface.md](mcp-surface.md) | R529 source-checked map of `TOOL_GROUPS` (all groups and tools) and the audited console routes with operator-only gates and strict input validation |
| [contributing.md](contributing.md) | Add a tool or a host, change a number, frozen probes, prefix hashes, limits never to change and the local command order before a push |
| [tool-observability.md](tool-observability.md) | R519 per-tool behaviour read model (`GET /api/observability/tools`), query parameters, row fields, ownership and alert rules, and the Call health panel |
| [proof/r530-audit.md](proof/r530-audit.md) | R530 proof: SLA queue, osiris task loop, authz scan, R529 gap closure, limits and paging |
| [proof/r531-audit.md](proof/r531-audit.md) | R531 proof: queue metrics/history/aging/expiry/bulk requeue, osiris stalled alerts, multi-file authz scan and exemption contracts |
| [proof/r532-audit.md](proof/r532-audit.md) | R532 proof: osiris stall SLA escalation/reminders/quiet hours, signed Prometheus/JSON metrics export chain, dynamic flagged-route authz and data-driven audit |
| [proof/r538-audit.md](proof/r538-audit.md) | R538 proof: prune audit before/after cursor and CSV/JSON export, gzip task archive with `archive-manifest.json` and integrity-checked restore, batch directory verifier with signed aggregate report and `--verify-report`, configurable orphan threshold with dry-run plan and path containment, six-language retention E2E |
| [proof/r537-audit.md](proof/r537-audit.md) | R537 proof: task archive rotation/restore/CLI, prune audit UI and orphan CSV/JSON downloads, recursive signed SLA directory verifier with symlink containment, recommendation cursor v3 and v2 compatibility, browser E2E dry-run/confirm/real prune |
| [proof/r536-audit.md](proof/r536-audit.md) | R536 proof: cursor filter/window context binding and v2 tokens, retention prune dry-run/real API + audit + health + orphan report + panel confirmation, directory SLA verifier with JSON report artifact, JSONL task archive and per-owner counts, R535 module review fixes and tests |
| [proof/r535-audit.md](proof/r535-audit.md) | R535 proof: recommendation snapshot cursors and >100 pages, multi-file SLA verifier CLI, retention status API/panel and policy preview, 180-day task retention, R534 review fixes and tests |
| [proof/r534-audit.md](proof/r534-audit.md) | R534 proof: streaming recommendation export and group filter, offline SLA audit verifier and full-chain export, retention policy with persisted trimmedStart, 100-task stall watcher, R533 bug review and regression tests |
| [sla-export-verification.md](sla-export-verification.md) | R534-R536 offline verification of signed SLA metrics exports against the audit chain (`npm run verify:sla-export`, including `--dir` report artifact), chain export formats, retention prune/health/archive and state retention limits |
| [proof/r533-audit.md](proof/r533-audit.md) | R533 proof: recommendation ranking/folding/filters/export, Call health groups and never_used counter, SLA export history with audit-chain preview/offline verification, stallHistory export, R530–R532 bug review and limits |
| [tool-recommendations.md](tool-recommendations.md) | R520–R525 data-driven recommendations (`GET /api/observability/recommendations`, `feedback_error_pattern`), feedback report format and limits (`POST /api/observability/feedback`), saved report list and filters (`GET /api/observability/feedback`), feedback insights in the read model, source quality, R522 effect measurement (before/after windows and statuses), recommendation tasks with implementation evidence (`/accept`, `/resolve`, `/dismiss`, `GET /api/observability/tasks`), JSON/CSV export with `feedback=1`/`tasks=1`, R523 post-evidence `1x`/`2x`/`4x` trend, automatic `REGRESSED` reopen with task history and measurement link, `status`/`regressed=1` filters, `regressions` export, R524 automatic `verified` status, `regressionSummary`, `open_regressions` recommendation, `verified=1` filter, `verified`/`regressionSummary` export, R525 composite `regressed+verified` filters, worst-regression order and paging, P95/pattern reopen, edge-case fixes and the Call health panel with the Open regressions bar; R529 SLA channel delivery, templates, quiet hours, dedupe, digest history/MD, effectiveness decline alert history and the osiris-lite feedback loop with MCP development recommendations; R530 SLA retry/backoff/dead-letter queue and manual retry, automatic osiris_* tasks with loop metric, full authz route scan, task paging/numbering and tool-description annotation parity; R531 queue metrics/history, dead-letter aging/auto-expiry, confirmed bulk requeue, osiris stalled task alerts, multi-file authz scan and per-exemption test contracts; R532 osiris stall SLA channel escalation with daily reminders/level 2/quiet hours, stall history in Call health, Prometheus/JSON SLA metrics and signed export audit chain, dynamic flagged-route authz; R533 recommendation rank/impact/groups with folded never_used, dataOnly/severity filters and CSV/JSON export, SLA export history/audit-chain preview with offline verification, stallHistory in export and R530–R532 bug fixes; R534 streamed NDJSON/CSV recommendation export with page/pageSize and X-Total-Count, clickable Call health group filter, offline SLA verifier CLI and operator full-chain export, age/size retention with persisted trimmedStart, 100-task stall watcher and R533 logic fixes; R535 snapshot cursor `after` across JSON/CSV/NDJSON with pageSize up to 1000, multi-file verifier CLI with JSON summary, retention status API/panel and osiris policy preview, 180-day/500-task retention, R534 sort/prune review fixes; R536 cursor context binding (`filtersHash`, v2, 400 `INVALID_RECOMMENDATION_CURSOR_CONTEXT` in 6 languages), retention prune API/panel with audit/health/orphan report, directory verifier with JSON report artifact, task JSONL archive and R535 review fixes |
| [research/round525-best-in-class.md](research/round525-best-in-class.md) | R525 research: MCP gateways, agent observability and MCP governance compared with our observability/governance, gap table, ranking, defensible advantages and the R526 plan with sources |
| [research/round-r519-mcp-gateway-observability.md](research/round-r519-mcp-gateway-observability.md) | R519 research: what MCP gateways monitor in 2026, sources, and why these per-tool thresholds fit a low-volume local console |
| [research/federation-brief.md](research/federation-brief.md) | Federation of outside MCP servers behind one URL: upstream model, security, KPI impact, paths A and B, and the R352–R357 plan (R351 / T109) |
| [hosts/README.md](hosts/README.md) | Host configurations, `setup`, `config <host>` and OAuth |
| [hosts/github-mcp-recipe.md](hosts/github-mcp-recipe.md) | Dated operator recipe for the official remote GitHub MCP Server through `mcp_bridge`: toolset URL/header, `/readonly`, SecretStore token placement, untrusted issue/PR text, audit and repin (R459 / T184) |
| [upstream-probes.md](upstream-probes.md) | Federation probes, failure codes, approval, live upstream checks and the read-only `mcp_bridge_audit` report |
| [host-matrix.md](host-matrix.md) | Host versions, extension support, checked dates and refresh checklist |
| [timing-gates.md](timing-gates.md) | Startup, memory and p95 gates, sample policy and threshold rule |
| [mcp-conformance.md](mcp-conformance.md) | Official MCP conformance audit and expected-failure baseline |
| [tool-search-quality.md](tool-search-quality.md) | `tool_search` quality, frozen control sets and the per-stage frozen-set rule |
| [memory-recall.md](memory-recall.md) | Frozen 40-question memory recall measurement, fixed threshold gate and failure steps |
| [vector-memory.md](vector-memory.md) | R408 local embedder, int8 vector storage, fusion rule, cost and the visibility command and check |
| [agent-ux.md](agent-ux.md) | Agent UX baseline and blind control sets |
| [browser.md](browser.md) | Browser inspection: default text mode, `mode: "aria"` accessibility snapshot, node cap/maxChars truncation and `@eN` refs |
| [code-intelligence.md](code-intelligence.md) | R472 `symbol_trace` and `code_impact`: limits, deterministic ranking model, confidence marks and what the static analysis cannot see |
| [eval-judge.md](eval-judge.md) | R457 `eval_judge`: advisory model-graded rubric evaluation, configured-provider requirement, bounds, receipt and deterministic evidence |
| [qa-mode.md](qa-mode.md) | R466 opt-in QA mode: `AGENT_ENV_EXTENDED_VERIFY` / `AGENT_ENV_EXTENDED_WORKFLOWS`, host example, the 11 `verify_*` tools and their limits |
| [tool-discovery.md](tool-discovery.md) | Gateway discovery cost and measured schema tokens |
| [profile-token-cost.md](profile-token-cost.md) | R447 real `tools/list` cost per profile, which profile to connect and reproduction command |
| [context-cost-model.md](context-cost-model.md) | Context cost figures, cache formula and prefix hash check |
| [registry-ledger.md](registry-ledger.md) | Registry ledger hash chain, `append`/`verify`/`report` commands and what to do when the chain breaks |
| [suite-catalog.md](suite-catalog.md) | Suite rows from 60 up and the catalogue rule |
| [proof-security/README.md](proof-security/README.md) | Dependency and surface scan report |
| [operator-runbook.md](operator-runbook.md) | Operator guide, OAuth, limits, runbooks and SLOs |

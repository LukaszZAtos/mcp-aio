# MCP surface: tool groups and console routes

This file is the source-checked map of the MCP tool groups and the console HTTP
route surface. `console/tests/mcp-surface-docs.test.ts` fails when a group, a
tool or a documented route no longer matches the code.

## Tool groups

Each group is the exact membership of `TOOL_GROUPS` in
`agent-env-mcp-server/src/tools/env.ts`. Tools execute under `tools/call` and
carry the scope and policy checks described in `docs/capability-map.md`.

| Group | Tools |
| --- | --- |
| `environment` | `env_overview`, `env_check`, `time_convert` |
| `discovery` | `capability_lookup` |
| `memory` | `memory_set`, `memory_get`, `memory_search`, `memory_list`, `memory_delete`, `memory_consolidate` |
| `instincts` | `instinct_save`, `instinct_list`, `instinct_toggle`, `instinct_review`, `instinct_delete` |
| `skills` | `skill_create`, `skill_list`, `skill_read`, `skill_delete`, `skill_semantic_search` |
| `evolution` | `skill_versions`, `skill_diff`, `skill_rollback`, `reflection_propose`, `reflection_list`, `eval_suite_save`, `eval_suite_list`, `profiler_analyze`, `profiler_estimate_cost`, `trace_optimize_prompt`, `memory_cross_pollinate`, `snapshot_create`, `snapshot_list`, `snapshot_verify`, `snapshot_restore` |
| `graph` | `graph_link`, `graph_neighbors`, `knowledge_context` |
| `governance` | `policy_status`, `policy_simulate` |
| `audit` | `audit_bundle`, `audit_verify`, `osiris_report`, `osiris_round_results` |
| `feedback` | `submit_feedback` |
| `product` | `product_metrics` |
| `sources` | `source_list`, `source_add`, `source_remove`, `skill_browse`, `skill_import`, `skill_sync`, `tool_search` |
| `tasks` | `task_add`, `task_update`, `task_list`, `task_remove`, `planning_notebook` |
| `agent_self` | `agent_inbox`, `agent_command_ack`, `agent_command_result` |
| `agents` | `agent_create`, `agent_list`, `agent_get`, `agent_update`, `agent_disable`, `agent_enable`, `agent_rotate_token`, `agent_revoke_token`, `agent_activity`, `agent_stats`, `agent_command_send`, `agent_inbox`, `agent_command_ack`, `agent_command_result`, `agent_state`, `swarm_create`, `swarm_list`, `swarm_run`, `swarm_status` |
| `secrets` | `secret_set`, `secret_list`, `secret_remove`, `secret_scan` |
| `http` | `http_request` |
| `web` | `web_fetch`, `package_verify` |
| `files` | `fs_list`, `fs_read`, `fs_write`, `fs_edit`, `fs_grep`, `fs_delete`, `doc_to_markdown`, `archive_read`, `symbol_search`, `symbol_trace`, `code_impact`, `code_health`, `repo_pack` |
| `git` | `git_status`, `git_diff`, `git_log`, `git_branch`, `git_commit` |
| `pr` | `pr_prepare`, `pr_create`, `pr_status`, `pr_checks` |
| `deploy` | `deploy_plan`, `deploy_run`, `deploy_status` |
| `test` | `test_detect`, `test_run`, `test_failures`, `test_rerun_failed` |
| `outcomes` | `outcome_record`, `outcome_query`, `outcome_summary` |
| `reflections` | `reflection_grounded_save`, `reflection_grounded_list`, `reflection_verify`, `reflection_evidence` |
| `promotion` | `skill_promote`, `skill_demote`, `skill_compare`, `skill_gate_report` |
| `trajectory` | `trace_mine`, `skill_candidate`, `skill_candidate_list`, `skill_candidate_accept`, `skill_usage` |
| `evaluation` | `golden_task_list`, `golden_task_save`, `eval_run`, `eval_judge`, `eval_compare`, `eval_schedule` |
| `routing` | `model_price_list`, `model_price_save`, `model_route`, `route_receipt`, `route_report` |
| `budget` | `budget_set`, `budget_status`, `budget_forecast`, `budget_check`, `budget_report` |
| `optimization_advice` | `optimization_advice`, `optimization_advice_history`, `context_optimizer`, `context_pack_build` |
| `sqlite` | `db_list`, `db_schema`, `db_query`, `db_execute` |
| `mcp_bridge` | `mcp_bridge_list`, `mcp_bridge_add`, `mcp_bridge_sync`, `mcp_bridge_audit`, `mcp_bridge_call`, `mcp_bridge_toggle`, `mcp_bridge_repin`, `mcp_bridge_remove` |
| `inference` | `ai_provider_list`, `ai_provider_models`, `ai_provider_test`, `ai_complete` |
| `automations` | `cron_list`, `cron_create`, `cron_toggle`, `cron_delete`, `webhook_list`, `webhook_create`, `webhook_delete` |
| `sandbox` | `sandbox_exec`, `sandbox_info`, `sandbox_policy`, `sandbox_reset`, `sandbox_create`, `sandbox_list`, `sandbox_run`, `sandbox_vm_eval`, `sandbox_destroy` |
| `traces` | `trace_record`, `trace_query`, `trace_analyze`, `usage_report`, `token_savings_report`, `interaction_log_query`, `usage_learning_report` |
| `handovers` | `handover_save`, `handover_list`, `handover_read` |
| `tokens` | `token_create`, `token_list`, `token_revoke` |
| `apps` | `app_deploy`, `app_list`, `app_logs`, `app_control`, `app_remove` |
| `cloudflare` | `pages_status`, `pages_deploy`, `pages_deployments`, `pages_delete` |
| `browser` | `browser_open`, `browser_screenshot`, `browser_sessions_list`, `browser_session_start`, `browser_navigate`, `browser_click`, `browser_type`, `browser_inspect`, `browser_performance`, `browser_network`, `browser_session_close` |
| `rag` | `rag_collections`, `rag_ingest_text`, `rag_index_workspace`, `rag_search`, `rag_delete_document` |
| `workflows` | `workflow_list`, `workflow_get`, `workflow_save`, `workflow_run`, `workflow_runs`, `workflow_delete` |
| `prompts` | `prompt_list`, `prompt_get`, `prompt_save`, `prompt_render`, `prompt_delete` |
| `processes` | `process_list`, `process_start`, `process_logs`, `process_stop` |
| `orchestrator` | `orchestrator_sync`, `orchestrator_claim_paths`, `orchestrator_publish_contract`, `orchestrator_handoff`, `orchestrator_checkpoint_workstream`, `orchestrator_status`, `orchestrator_submit_task_plan`, `orchestrator_peer_review_signoff`, `orchestrator_list_task_plans`, `orchestrator_resource_status` |
| `dojo_scheduler` | `dojo_schedule_list`, `dojo_schedule_create`, `dojo_schedule_toggle`, `dojo_schedule_run_now`, `dojo_schedule_delete` |
| `gateway` | `tool_dispatch`, `code_mode_exec`, `tool_describe` |
| `goals` | `goal_create`, `goal_list`, `goal_get`, `goal_verify`, `goal_update`, `goal_log_progress`, `goal_resume_brief`, `goal_delete` |
| `optimization_journal` | `optimization_journal_list`, `optimization_journal_record`, `continuous_improvement_cycle`, `continuous_improvement_experiment`, `continuous_improvement_report`, `agent_insight_engine_analyze`, `skill_prune_analyze`, `skill_prune_consolidate`, `resource_governor_status`, `pattern_analyzer_scan`, `pattern_analyzer_promote_macro`, `macro_tool_execute`, `roi_cache_lookup`, `roi_cache_store`, `roi_cache_invalidate`, `roi_budget_guard`, `roi_business_case_report`, `skill_matrix_evaluate`, `skill_matrix_add_requirement`, `skill_matrix_auto_assign_training`, `mcp_booster_report`, `mcp_booster_heal_docstring`, `mcp_booster_diagnose_error`, `mcp_booster_tx_begin`, `mcp_booster_tx_commit`, `mcp_booster_tx_rollback`, `mcp_booster_compact_session`, `mcp_booster_scan_injection`, `mcp_booster_semantic_route`, `mcp_booster_watchdog_scan`, `mcp_booster_verify_contracts`, `cost_attribution_report`, `cost_attribution_record`, `cost_attribution_set_budget`, `cost_predictor_forecast`, `cost_predictor_configure_alert`, `knowledge_vault_commit`, `knowledge_vault_list`, `knowledge_vault_get`, `knowledge_vault_search`, `knowledge_vault_verify`, `resource_notification_poll`, `resource_notification_pause_task`, `agent_setup_list_profiles`, `agent_setup_apply_profile`, `dojo_template_list`, `dojo_template_save`, `dojo_template_deploy`, `agent_executive_summary`, `dojo_compare_runs`, `agent_health_guardian_scan`, `agent_health_guardian_reset_retry`, `agent_health_guardian_logs`, `agent_efficiency_audit_report`, `agent_efficiency_fuzzy_patch`, `agent_efficiency_symbol_skeleton`, `agent_efficiency_dry_run_simulate`, `agent_efficiency_hypothesis_ledger`, `agent_efficiency_context_pack`, `agent_efficiency_verify_grounding`, `agent_efficiency_model_tier_route`, `agent_efficiency_json_repair`, `agent_efficiency_checkpoint_cursor`, `agent_efficiency_idempotency_guard`, `dojo_intake_grounder_commit`, `dojo_intake_grounder_list`, `dojo_intake_grounder_inject`, `dojo_drift_detector_analyze`, `dojo_drift_detector_report`, `dojo_drift_detector_reanchor`, `ephemeral_memory_sweeper_scan`, `ephemeral_memory_sweeper_sweep`, `ephemeral_memory_sweeper_restore`, `dojo_task_prioritizer_evaluate`, `dojo_task_prioritizer_record_rl_feedback`, `dojo_task_prioritizer_apply`, `auto_compliance_auditor_scan`, `auto_compliance_auditor_remediate`, `auto_compliance_auditor_status`, `agent_brainstorming_list_boards`, `agent_brainstorming_upsert_board`, `agent_brainstorming_serialize_to_orchestrator`, `agent_shared_env_bootstrap`, `agent_blackboard_upsert`, `agent_blackboard_query`, `agent_semantic_lock_acquire`, `agent_semantic_lock_release`, `agent_consensus_propose`, `agent_consensus_vote`, `agent_bundle_list`, `agent_bundle_assemble`, `agent_bundle_match_task`, `agent_presence_heartbeat`, `agent_task_auction_delegate`, `agent_playbook_list`, `agent_playbook_compose`, `agent_handoff_capsule_create`, `agent_env_dependency_doctor`, `mcp_universal_registry_register`, `mcp_universal_registry_query`, `mcp_universal_registry_resolve_deps`, `mcp_universal_registry_record_usage`, `mcp_universal_registry_pull`, `mcp_universal_registry_verify`, `agent_shared_env_pack_assemble`, `agent_shared_env_pack_list`, `agent_swarm_help_request`, `agent_swarm_help_resolve`, `agent_swarm_toolbelt_federate`, `dojo_skill_suggestion_analyze`, `dojo_skill_suggestion_apply`, `agent_state_sync_status`, `agent_state_sync_broadcast`, `agent_state_sync_session_reconcile`, `persona_modeler_list`, `persona_modeler_upsert_yaml`, `mcp_plugin_scaffold_templates`, `mcp_plugin_scaffold_generate`, `dojo_export_session_report`, `mcp_fleet_overview_report`, `mcp_fleet_health_probe`, `mcp_fleet_heartbeat_poll`, `mcp_fleet_disconnect_alerts`, `workflow_dojo_routing_flowchart`, `skill_builder_sandbox_validate`, `orchestrator_autonomous_swarm`, `brainstorming_routing_animate`, `autonomous_swarm_analytics_report`, `skills_eval_benchmark_suite`, `mcp_tool_jsonrpc_telemetry`, `mcp_fleet_server_analytics`, `mcp_fleet_export_audit_report`, `agent_behavior_audit_module` |
| `mcp_apps` | `mcp_apps_status`, `mcp_apps_diff`, `mcp_apps_budget` |
| `artifacts` | `artifact_list`, `artifact_read`, `artifact_grep`, `artifact_delete` |

## Console routes added or audited in R529

`POST`, `PATCH`, `PUT` and `DELETE` routes that change console state and act for
the operator require `requireOperatorRole` in addition to a scope. Owner-scoped
read endpoints stay available to an agent token with `traces:read` and return
only that token owner rows. Numeric and enum query parameters accept digits or
listed values only and answer `400` with an `INVALID_*` code.

| Route | Access | Notes |
| --- | --- | --- |
| `POST /api/feedback/:id/review` | `traces:write` + operator role | A1: rejects agent tokens even with write scope |
| `POST /api/mcp/fleet-overview/probe` | `traces:read` + operator role | A1: fleet mutation |
| `POST /api/mcp/fleet-overview/heartbeat-poll` | `traces:read` + operator role | A1: fleet mutation |
| `PATCH /api/mcp/fleet-overview/heartbeat-config` | `traces:read` + operator role | A1: fleet config |
| `POST /api/mcp/fleet-overview/simulate-fault` | `traces:read` + operator role | A1: fleet mutation |
| `POST /api/mcp/fleet-overview/alerts/:alertId/action` | `traces:read` + operator role | A1: alert action |
| `POST /api/mcp/fleet-overview/jsonrpc-telemetry/capture` | `traces:read` + operator role | A1: telemetry capture |
| `POST /api/mcp/fleet-overview/export-report` | `traces:read` + operator role | A1: export job |
| `GET /api/git/insights` | `traces:read` | A2: `commits` is digits-only 1-1000 |
| `GET /api/git/release-notes` | `traces:read` | A2: `commits` is digits-only 1-1000 |
| `GET /api/observability/sla/deliveries` | `traces:read` + operator role | R529 delivery history; `limit`, `outcome` enum |
| `GET /api/observability/sla/digests` | `traces:read` + operator role | R529 sent digest history |
| `GET /api/observability/sla/digests/latest` | `traces:read` + operator role | R529 current/latest digest; `format=json\|md` |
| `GET /api/observability/sla/digests/:date` | `traces:read` + operator role | R529 stored digest; date and format validated |
| `GET /api/observability/effectiveness/alerts` | `traces:read` + operator role | R529 alert history |
| `GET /api/observability/osiris` | `traces:read` | R529 owner-scoped osiris loop; `windowMinutes` digits-only |
| `GET /api/observability/sla/queue` | `traces:read` + operator role | R530/R531 queue preview with metrics, aging and history (no URLs/bodies); strict `limit` |
| `GET /api/observability/sla/queue/metrics` | `traces:read` + operator role | R532 Prometheus (`format=prometheus`) or JSON (`format=json`, default) SLA queue metrics; 400 `INVALID_SLA_METRICS_FORMAT` |
| `POST /api/observability/sla/queue/metrics/export` | `traces:read` + operator role | R532 signed metrics export file and audit-chain entry (201); body `format` json/prometheus; 400 `INVALID_SLA_METRICS_FORMAT` |
| `POST /api/observability/sla/queue/:id/retry` | `traces:read` + operator role | R530 manual retry of a queued or dead-letter job; 404/409/400 |
| `POST /api/observability/sla/queue/requeue` | `traces:read` + operator role | R531 bulk requeue of dead letters; `confirm: true` required, optional `ids`/`limit`; 400 `CONFIRMATION_REQUIRED`/`INVALID_REQUEUE_IDS`/`INVALID_REQUEUE_LIMIT` |
| `POST /api/observability/sla/evaluate` | `traces:read` + operator role | R530 watch enqueues deliveries, processes a bounded batch, syncs osiris tasks; 409 `SLA_WATCH_BUSY` when already running |
| `GET /api/observability/tasks` | `traces:read` | R530 strict digits-only `limit`/`offset` (400 `TASK_PAGING_INVALID`); paging metadata and row numbering in Call health |
| `GET /api/observability/recommendations` | `traces:read` | R533/R535/R536 ranked recommendations (`rank`, `impact`, `summary.groups`) with v2 `after` context-bound snapshot cursor (`filtersHash`, `asOf`) and `paging.nextCursor`; `expand=never_used`, `dataOnly=1`, `severity=high\|medium\|low`; 400 `INVALID_RECOMMENDATION_SEVERITY`/`INVALID_RECOMMENDATION_DATA_ONLY`/`INVALID_RECOMMENDATION_EXPAND`/`INVALID_RECOMMENDATION_CURSOR`/`INVALID_RECOMMENDATION_CURSOR_CONTEXT` |
| `GET /api/observability/recommendations/export` | `traces:read` | R533/R534/R535 ranked export (`format=csv`, `json` or `ndjson`, default JSON) with the same filters, streamed CSV/NDJSON without a row cap, `page`/`pageSize` 1–1000 (multi-chunk above 100), `after` v3 snapshot cursor in JSON/CSV/NDJSON with `X-Next-Cursor`, `allowPageSizeChange=1|true` opt-in for v3 page-size changes with legacy v2 acceptance, `never_used` on demand, `X-Total-Count`/`X-Returned-Count`; 400 `INVALID_RECOMMENDATION_EXPORT_FORMAT`, `INVALID_RECOMMENDATION_PAGE`, `INVALID_RECOMMENDATION_PAGE_SIZE`, `INVALID_RECOMMENDATION_KIND`, `INVALID_RECOMMENDATION_CURSOR`, `INVALID_RECOMMENDATION_CURSOR_CONTEXT`, `INVALID_RECOMMENDATION_ALLOW_PAGE_SIZE_CHANGE`, `INVALID_RECOMMENDATION_PAGING` |
| `GET /api/observability/sla/queue/metrics/exports` | `traces:read` + operator role | R533/R534/R535 export history with chain preview, `chainState` (`trimmedStart`, `firstIndex`, `trimmedAt`), per-file verification and `retention` status; strict `limit` 1–100 (400 `INVALID_SLA_EXPORT_LIMIT`) |
| `GET /api/observability/sla/queue/metrics/exports/chain` | `traces:read` + operator role | R534 full audit-chain export (`format=json|ndjson`, default JSON; NDJSON `meta` first); `X-Total-Count`, `X-Chain-Trimmed`; 400 `INVALID_SLA_CHAIN_FORMAT` |
| `GET /api/observability/sla/queue/metrics/exports/:id/download` | `traces:read` + operator role | R533 download one signed export file for offline `verifySlaMetricsExport`; 400 `INVALID_SLA_EXPORT_ID`, 404 `SLA_EXPORT_NOT_FOUND` |
| `GET /api/observability/retention` | `traces:read` + operator role | R535/R536 retention status for SLA chain, export files, osiris alerts, SLA deliveries, skill sync state and tasks (sizes, counts, trimmedStart, oldest/newest), aggregate `health`, export orphan rows, task `byOwner`/archive status and policy preview |
| `POST /api/observability/retention/prune` | `traces:read` + operator role | R536/R538/R539 retention prune with `dryRun` default true and real run `{ "dryRun": false }`; per-state actions for chain/exports, osiris, SLA deliveries, skill sync and signed-manifest task archive, orphan report, health, audit event `observability.retention.pruned` with `trigger`/`archive*` fields; exports action adds `filesToDelete`/`plannedFiles`, `plannedBytes`/`bytesToDelete`, `orphanPlan` and `blockedFiles`; tasks action exposes `archiveIntegrity` or `errorCode`/`errorCodes`/`issues` plus audit event `observability.retention.archive.integrity`; response adds `trigger` and `archiveIntegrityFailure`; 400 `INVALID_RETENTION_PRUNE_DRY_RUN`. `GET /api/observability/retention` adds `schedule` (enabled, intervalMs, dryRun, orphanMaxAgeMs, active, nextRunAt, runs, lastStatus, lastRunAt, lastEventId, lastError, lastSummary) |
| `GET /api/observability/retention/tasks-archive` | `traces:read` + operator role | R537/R538 filtered read of gzip archived tasks (`from`, `to`, `owner`, `limit` 1–500, `offset`) with manifest/integrity result; 400 `INVALID_TASK_ARCHIVE_RANGE`, `INVALID_TASK_ARCHIVE_PAGING`; 409 `TASK_ARCHIVE_INTEGRITY_ERROR` with `codes` and `issues` (Ed25519 manifest/anchor/key errors) |
| `POST /api/observability/retention/tasks-archive/restore` | `traces:read` + operator role | R537/R538 restore gzip archived tasks by time/owner (`dryRun` default true, `refreshUpdatedAt` default false, max 500 per call) after manifest integrity check; 400 `INVALID_TASK_ARCHIVE_RANGE`, `INVALID_TASK_ARCHIVE_DRY_RUN`, `INVALID_TASK_ARCHIVE_REFRESH`; 409 `TASK_ARCHIVE_INTEGRITY_ERROR` with `codes` and `issues` |
| `GET /api/observability/retention/audit` | `traces:read` + operator role | R537/R538/R539 `observability.retention.pruned` history newest first with `from`/`to`/`actor`/`dryRun`/`eventId` filters, `minCount`/`maxCount` and named count ranges, `page`/`limit` 1–100 or filter-bound `before`/`after` cursors (`nextCursor`/`prevCursor`), and `format=csv|json|ndjson` download export; rows add `trigger` and `archive`; 400 `INVALID_RETENTION_AUDIT_RANGE`, `INVALID_RETENTION_AUDIT_DRY_RUN`, `INVALID_RETENTION_AUDIT_PAGING`, `INVALID_RETENTION_AUDIT_CURSOR`, `INVALID_RETENTION_AUDIT_CURSOR_CONTEXT`, `INVALID_RETENTION_AUDIT_EVENT_ID`, `INVALID_RETENTION_AUDIT_COUNT_RANGE`, `INVALID_RETENTION_AUDIT_FORMAT` |
| `GET /api/observability/retention/orphans` | `traces:read` + operator role | R537 orphan export report download (`format=csv|json`, default json); 400 `INVALID_RETENTION_ORPHAN_FORMAT` |
| `GET /api/observability/osiris` | `traces:read` | R529/R530/R531/R532/R533/R535 owner-scoped osiris loop plus `loop` task effectiveness, stalled metric, `stallHistory` and `retentionPolicy` preview |

## Limits

- Browser calls to external URLs use the shared SSRF guard with DNS resolution,
  pinned addresses, byte bounds and redirect refusal (`redirect: "error"` for AI
  provider fetches, `maxRedirects: 0` for guarded fetches).
- Request bodies use the global console JSON limit; no route accepts an
  unbounded body.
- This table does not list every mutating route; the complete policy is
  `console/agent-env-mcp-server/src/lib/route-authz-policy.ts`. All 382
  mutating routes across 2 route files are checked: 308 gated routes carry
  `requireOperatorRole` and 74 explicit exemptions are classified as
  `public_auth`, `self_service` or `read_only` (each with a reason). Static
  test `console/tests/route-authz-audit.test.ts` walks every route source file,
  fails when a new POST/PATCH/PUT/DELETE route lacks the role and exemption,
  and requires every exemption to have its own named contract in
  `console/tests/route-authz-exemption-contract.ts`; the dynamic test in
  `console/tests/console-views.test.ts` sends an agent token with the admin
  scope to every gated route (expects 403) and probes every exemption (expects
  not 403).
- SLA queue limits: 200 active jobs, 50 dead letters, 5 attempts, exponential
  backoff from 1 min to 16 min, batch of 10 jobs per watch; a full queue records
  `queue_full` without sending; dead letters expire after 7 days (R531). A running SLA watch rejects an overlapping
  manual or timer run with `SLA_WATCH_BUSY` (409).
- Call health task paging sends `limit=10&offset` and renders row numbers plus
  `toolObs.paging` previous/next controls. Tool description side effects and
  retry labels are checked against runtime annotations in
  `console/tests/tool-descriptions-scan.test.ts`.

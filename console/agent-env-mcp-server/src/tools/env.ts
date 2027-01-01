import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { MEASURED_SCHEMA_TOKENS } from '../lib/schema-tokens.generated.js'

import type { AppsManager } from '../apps/manager.js'
import type { Config } from '../config.js'
import { checkToolchain } from '../env/toolchain.js'
import { CLIENT_CONFIG_MAX_PATHS, checkClientConfigs } from '../lib/client-config-check.js'
import { walk } from '../lib/fsx.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { corruptionSummary } from '../store/quarantine.js'
import type { HandoverStore } from '../store/handovers.js'
import type { MemoryStore } from '../store/memory.js'
import type { SecretStore } from '../store/secrets.js'
import type { SkillStore } from '../store/skills.js'
import type { SourceStore } from '../store/sources.js'
import type { TaskStore } from '../store/tasks.js'
import type { TraceStore } from '../store/traces.js'

export interface ToolGroupEntry {
  group: string
  tools: string[]
}

export const TOOL_GROUPS: ToolGroupEntry[] = [
  { group: 'environment', tools: ['env_overview', 'env_check', 'time_convert'] },
  { group: 'discovery', tools: ['capability_lookup'] },
  {
    group: 'memory',
    tools: ['memory_set', 'memory_get', 'memory_search', 'memory_list', 'memory_delete', 'memory_consolidate'],
  },
  {
    group: 'instincts',
    tools: ['instinct_save', 'instinct_list', 'instinct_toggle', 'instinct_review', 'instinct_delete'],
  },
  {
    group: 'skills',
    tools: ['skill_create', 'skill_list', 'skill_read', 'skill_delete', 'skill_semantic_search'],
  },
  {
    group: 'evolution',
    tools: [
      'skill_versions',
      'skill_diff',
      'skill_rollback',
      'reflection_propose',
      'reflection_list',
      'eval_suite_save',
      'eval_suite_list',
      'profiler_analyze',
      'profiler_estimate_cost',
      'trace_optimize_prompt',
      'memory_cross_pollinate',
      'snapshot_create',
      'snapshot_list',
      'snapshot_verify',
      'snapshot_restore',
    ],
  },
  {
    group: 'graph',
    tools: ['graph_link', 'graph_neighbors', 'knowledge_context'],
  },
  { group: 'governance', tools: ['policy_status', 'policy_simulate'] },
  { group: 'audit', tools: ['audit_bundle', 'audit_verify', 'osiris_report', 'osiris_round_results'] },
  { group: 'feedback', tools: ['submit_feedback'] },
  { group: 'product', tools: ['product_metrics'] },
  {
    group: 'sources',
    tools: ['source_list', 'source_add', 'source_remove', 'skill_browse', 'skill_import', 'skill_sync', 'tool_search'],
  },
  {
    group: 'tasks',
    tools: ['task_add', 'task_update', 'task_list', 'task_remove', 'planning_notebook'],
  },
  {
    // The only agent tools an agent token may reach: its own inbox and the two
    // calls that close a command. The registry tools stay behind agents:write.
    group: 'agent_self',
    tools: ['agent_inbox', 'agent_command_ack', 'agent_command_result'],
  },
  {
    group: 'agents',
    tools: [
      'agent_create',
      'agent_list',
      'agent_get',
      'agent_update',
      'agent_disable',
      'agent_enable',
      'agent_rotate_token',
      'agent_revoke_token',
      'agent_activity',
      'agent_stats',
      'agent_command_send',
      'agent_inbox',
      'agent_command_ack',
      'agent_command_result',
      'agent_state',
      'swarm_create',
      'swarm_list',
      'swarm_run',
      'swarm_status',
    ],
  },
  { group: 'secrets', tools: ['secret_set', 'secret_list', 'secret_remove', 'secret_scan'] },
  { group: 'http', tools: ['http_request'] },
  { group: 'web', tools: ['web_fetch', 'package_verify'] },
  {
    group: 'files',
    tools: ['fs_list', 'fs_read', 'fs_write', 'fs_edit', 'fs_grep', 'fs_delete', 'doc_to_markdown', 'archive_read', 'symbol_search', 'symbol_trace', 'code_impact', 'code_health', 'repo_pack'],
  },
  {
    group: 'git',
    tools: ['git_status', 'git_diff', 'git_log', 'git_branch', 'git_commit'],
  },
  {
    // Roadmap A5: the pull request flow lives in its own group, so the coding
    // profile keeps its 40-tool ceiling and the tools are found by name.
    group: 'pr',
    tools: ['pr_prepare', 'pr_create', 'pr_status', 'pr_checks'],
  },
  {
    // Roadmap A6: plan, run and read the console deployment. The group is
    // separate from `cloudflare` (Pages) and from `git`, and it stays out of the
    // coding profile so that profile keeps its 40-tool ceiling.
    group: 'deploy',
    tools: ['deploy_plan', 'deploy_run', 'deploy_status'],
  },
  {
    group: 'test',
    tools: ['test_detect', 'test_run', 'test_failures', 'test_rerun_failed'],
  },
  {
    group: 'outcomes',
    tools: ['outcome_record', 'outcome_query', 'outcome_summary'],
  },
  {
    group: 'reflections',
    tools: ['reflection_grounded_save', 'reflection_grounded_list', 'reflection_verify', 'reflection_evidence'],
  },
  {
    group: 'promotion',
    tools: ['skill_promote', 'skill_demote', 'skill_compare', 'skill_gate_report'],
  },
  {
    group: 'trajectory',
    tools: ['trace_mine', 'skill_candidate', 'skill_candidate_list', 'skill_candidate_accept', 'skill_usage'],
  },
  {
    group: 'evaluation',
    tools: ['golden_task_list', 'golden_task_save', 'eval_run', 'eval_judge', 'eval_compare', 'eval_schedule'],
  },
  {
    group: 'routing',
    tools: ['model_price_list', 'model_price_save', 'model_route', 'route_receipt', 'route_report'],
  },
  {
    group: 'budget',
    tools: ['budget_set', 'budget_status', 'budget_forecast', 'budget_check', 'budget_report'],
  },
  {
    group: 'optimization_advice',
    tools: ['optimization_advice', 'optimization_advice_history', 'context_optimizer', 'context_pack_build'],
  },
  {
    group: 'sqlite',
    tools: ['db_list', 'db_schema', 'db_query', 'db_execute'],
  },
  {
    group: 'mcp_bridge',
    tools: [
      'mcp_bridge_list',
      'mcp_bridge_add',
      'mcp_bridge_sync',
      'mcp_bridge_audit',
      'mcp_bridge_call',
      'mcp_bridge_toggle',
      'mcp_bridge_repin',
      'mcp_bridge_remove',
    ],
  },
  {
    group: 'inference',
    tools: ['ai_provider_list', 'ai_provider_models', 'ai_provider_test', 'ai_complete'],
  },
  {
    group: 'automations',
    tools: [
      'cron_list',
      'cron_create',
      'cron_toggle',
      'cron_delete',
      'webhook_list',
      'webhook_create',
      'webhook_delete',
    ],
  },
  {
    group: 'sandbox',
    tools: [
      'sandbox_exec',
      'sandbox_info',
      'sandbox_policy',
      'sandbox_reset',
      'sandbox_create',
      'sandbox_list',
      'sandbox_run',
      'sandbox_vm_eval',
      'sandbox_destroy',
    ],
  },
  {
    group: 'traces',
    tools: ['trace_record', 'trace_query', 'trace_analyze', 'usage_report', 'token_savings_report', 'interaction_log_query', 'usage_learning_report'],
  },
  {
    group: 'handovers',
    tools: ['handover_save', 'handover_list', 'handover_read'],
  },
  { group: 'tokens', tools: ['token_create', 'token_list', 'token_revoke'] },
  {
    group: 'apps',
    tools: ['app_deploy', 'app_list', 'app_logs', 'app_control', 'app_remove'],
  },
  {
    group: 'cloudflare',
    tools: ['pages_status', 'pages_deploy', 'pages_deployments', 'pages_delete'],
  },
  {
    group: 'browser',
    tools: [
      'browser_open',
      'browser_screenshot',
      'browser_sessions_list',
      'browser_session_start',
      'browser_navigate',
      'browser_click',
      'browser_type',
      'browser_inspect',
      'browser_performance',
      'browser_network',
      'browser_session_close',
    ],
  },
  {
    group: 'rag',
    tools: ['rag_collections', 'rag_ingest_text', 'rag_index_workspace', 'rag_search', 'rag_delete_document'],
  },
  {
    group: 'workflows',
    tools: ['workflow_list', 'workflow_get', 'workflow_save', 'workflow_run', 'workflow_runs', 'workflow_delete'],
  },
  {
    group: 'prompts',
    tools: ['prompt_list', 'prompt_get', 'prompt_save', 'prompt_render', 'prompt_delete'],
  },
  {
    group: 'processes',
    tools: ['process_list', 'process_start', 'process_logs', 'process_stop'],
  },
  {
    group: 'orchestrator',
    tools: [
      'orchestrator_sync',
      'orchestrator_claim_paths',
      'orchestrator_publish_contract',
      'orchestrator_handoff',
      'orchestrator_checkpoint_workstream',
      'orchestrator_status',
      'orchestrator_submit_task_plan',
      'orchestrator_peer_review_signoff',
      'orchestrator_list_task_plans',
      'orchestrator_resource_status',
    ],
  },
  {
    group: 'dojo_scheduler',
    tools: [
      'dojo_schedule_list',
      'dojo_schedule_create',
      'dojo_schedule_toggle',
      'dojo_schedule_run_now',
      'dojo_schedule_delete',
    ],
  },
  {
    group: 'gateway',
    tools: ['tool_dispatch', 'code_mode_exec', 'tool_describe'],
  },
  {
    group: 'goals',
    tools: [
      'goal_create',
      'goal_list',
      'goal_get',
      'goal_verify',
      'goal_update',
      'goal_log_progress',
      'goal_resume_brief',
      'goal_delete',
    ],
  },
  {
    group: 'optimization_journal',
    tools: [
      'optimization_journal_list',
      'optimization_journal_record',
      'continuous_improvement_cycle',
      'continuous_improvement_experiment',
      'continuous_improvement_report',
      'agent_insight_engine_analyze',
      'skill_prune_analyze',
      'skill_prune_consolidate',
      'resource_governor_status',
      'pattern_analyzer_scan',
      'pattern_analyzer_promote_macro',
      'macro_tool_execute',
      'roi_cache_lookup',
      'roi_cache_store',
      'roi_cache_invalidate',
      'roi_budget_guard',
      'roi_business_case_report',
      'skill_matrix_evaluate',
      'skill_matrix_add_requirement',
      'skill_matrix_auto_assign_training',
      'mcp_booster_report',
      'mcp_booster_heal_docstring',
      'mcp_booster_diagnose_error',
      'mcp_booster_tx_begin',
      'mcp_booster_tx_commit',
      'mcp_booster_tx_rollback',
      'mcp_booster_compact_session',
      'mcp_booster_scan_injection',
      'mcp_booster_semantic_route',
      'mcp_booster_watchdog_scan',
      'mcp_booster_verify_contracts',
      'cost_attribution_report',
      'cost_attribution_record',
      'cost_attribution_set_budget',
      'cost_predictor_forecast',
      'cost_predictor_configure_alert',
      'knowledge_vault_commit',
      'knowledge_vault_list',
      'knowledge_vault_get',
      'knowledge_vault_search',
      'knowledge_vault_verify',
      'resource_notification_poll',
      'resource_notification_pause_task',
      'agent_setup_list_profiles',
      'agent_setup_apply_profile',
      'dojo_template_list',
      'dojo_template_save',
      'dojo_template_deploy',
      'agent_executive_summary',
      'dojo_compare_runs',
      'agent_health_guardian_scan',
      'agent_health_guardian_reset_retry',
      'agent_health_guardian_logs',
      'agent_efficiency_audit_report',
      'agent_efficiency_fuzzy_patch',
      'agent_efficiency_symbol_skeleton',
      'agent_efficiency_dry_run_simulate',
      'agent_efficiency_hypothesis_ledger',
      'agent_efficiency_context_pack',
      'agent_efficiency_verify_grounding',
      'agent_efficiency_model_tier_route',
      'agent_efficiency_json_repair',
      'agent_efficiency_checkpoint_cursor',
      'agent_efficiency_idempotency_guard',
      'dojo_intake_grounder_commit',
      'dojo_intake_grounder_list',
      'dojo_intake_grounder_inject',
      'dojo_drift_detector_analyze',
      'dojo_drift_detector_report',
      'dojo_drift_detector_reanchor',
      'ephemeral_memory_sweeper_scan',
      'ephemeral_memory_sweeper_sweep',
      'ephemeral_memory_sweeper_restore',
      'dojo_task_prioritizer_evaluate',
      'dojo_task_prioritizer_record_rl_feedback',
      'dojo_task_prioritizer_apply',
      'auto_compliance_auditor_scan',
      'auto_compliance_auditor_remediate',
      'auto_compliance_auditor_status',
      'agent_brainstorming_list_boards',
      'agent_brainstorming_upsert_board',
      'agent_brainstorming_serialize_to_orchestrator',
      'agent_shared_env_bootstrap',
      'agent_blackboard_upsert',
      'agent_blackboard_query',
      'agent_semantic_lock_acquire',
      'agent_semantic_lock_release',
      'agent_consensus_propose',
      'agent_consensus_vote',
      'agent_bundle_list',
      'agent_bundle_assemble',
      'agent_bundle_match_task',
      'agent_presence_heartbeat',
      'agent_task_auction_delegate',
      'agent_playbook_list',
      'agent_playbook_compose',
      'agent_handoff_capsule_create',
      'agent_env_dependency_doctor',
      'mcp_universal_registry_register',
      'mcp_universal_registry_query',
      'mcp_universal_registry_resolve_deps',
      'mcp_universal_registry_record_usage',
      'mcp_universal_registry_pull',
      'mcp_universal_registry_verify',
      'agent_shared_env_pack_assemble',
      'agent_shared_env_pack_list',
      'agent_swarm_help_request',
      'agent_swarm_help_resolve',
      'agent_swarm_toolbelt_federate',
      'dojo_skill_suggestion_analyze',
      'dojo_skill_suggestion_apply',
      'agent_state_sync_status',
      'agent_state_sync_broadcast',
      'agent_state_sync_session_reconcile',
      'persona_modeler_list',
      'persona_modeler_upsert_yaml',
      'mcp_plugin_scaffold_templates',
      'mcp_plugin_scaffold_generate',
      'dojo_export_session_report',
      'mcp_fleet_overview_report',
      'mcp_fleet_health_probe',
      'mcp_fleet_heartbeat_poll',
      'mcp_fleet_disconnect_alerts',
      'workflow_dojo_routing_flowchart',
      'skill_builder_sandbox_validate',
      'orchestrator_autonomous_swarm',
      'brainstorming_routing_animate',
      'autonomous_swarm_analytics_report',
      'skills_eval_benchmark_suite',
      'mcp_tool_jsonrpc_telemetry',
      'mcp_fleet_server_analytics',
      'mcp_fleet_export_audit_report',
      'agent_behavior_audit_module',
    ],
  },
  {
    group: 'mcp_apps',
    tools: ['mcp_apps_status', 'mcp_apps_diff', 'mcp_apps_budget'],
  },
  {
    group: 'artifacts',
    tools: ['artifact_list', 'artifact_read', 'artifact_grep', 'artifact_delete'],
  },
]

export const ESTIMATED_TOKENS_PER_TOOL_SCHEMA = 65
export const CURSOR_TOOL_LIMIT = 40

export interface McpClientProfile {
  id: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full'
  name: string
  description: string
  recommendedFor: string
  groups: string[]
  extraTools?: string[]
  /** Tools in the groups above that this profile leaves out (R11 keeps coding at 40 tools). */
  excludeTools?: string[]
  /**
   * `read` means the profile may not run an irreversible action, even with a
   * consent: it has no right to write, so it has no right to undo nothing.
   */
  access: 'read' | 'write'
}

export const MCP_CLIENT_PROFILES: McpClientProfile[] = [
  {
    id: 'gateway',
    name: 'Progressive gateway + code mode + feedback (5 tools, -98% tokens)',
    description:
      'Only 4 meta-tools in context (tool_search, tool_describe, tool_dispatch, code_mode_exec) plus submit_feedback, with dynamic discovery, schema lookup, dispatch and a JS code mode sandbox. Saves about 98% of the schema tokens per turn while fully enforcing the approval gate and the token limit.',
    recommendedFor: 'Cursor, Claude Code, long multi-step sessions and minimal context cost',
    groups: ['gateway'],
    extraTools: ['tool_search', 'submit_feedback'],
    access: 'write',
  },
  {
    id: 'minimal',
    name: 'Minimal (ultra-light)',
    description: 'Memory, skills, environment, capability discovery and tool_search. The lowest schema token overhead per turn.',
    recommendedFor: 'Fast sessions with dynamic tool search',
    groups: ['environment', 'discovery', 'memory', 'skills', 'sources'],
    access: 'read',
  },
  {
    id: 'coding',
    name: 'Coding and Sandbox (Cursor ≤40)',
    description:
      'Files, Git, tests, sandbox, memory, skills and artifacts, optimized for the 40-tool limit in Cursor and Claude Code. Task planning lives in the orchestration profile.',
    recommendedFor: 'Cursor, Claude Code, Windsurf, VS Code',
    groups: ['environment', 'files', 'memory', 'skills', 'git', 'test', 'sandbox', 'artifacts'],
    // R11/R12 document, archive, timezone and symbol tools stay in the other
    // profiles; leaving them out keeps this profile at the Cursor 40-tool cap.
    // discovery and tasks are not in this profile, so capability_lookup and
    // planning_notebook cannot enter it either.
    excludeTools: ['time_convert', 'doc_to_markdown', 'archive_read', 'symbol_search', 'symbol_trace', 'code_impact', 'code_health', 'repo_pack', 'sandbox_info', 'memory_consolidate'],
    // R225: one context-optimizer tool keeps this profile at the 40-tool cap.
    extraTools: ['context_optimizer'],
    access: 'write',
  },
  {
    id: 'orchestrator',
    name: 'Multi-agent orchestration',
    description:
      'Parallel collaboration with path leases, contracts, handovers, goals, artifacts and the knowledge graph.',
    recommendedFor: 'Agent teams that share one repository',
    groups: [
      'environment',
      'discovery',
      'files',
      'memory',
      'skills',
      'graph',
      'tasks',
      'goals',
      'artifacts',
      'handovers',
      'orchestrator',
      'feedback',
    ],
    access: 'write',
  },
  {
    id: 'research',
    name: 'Research, RAG and knowledge',
    description:
      'Hybrid RAG, knowledge graph, web_fetch, HTTP, artifacts, source catalogue, optimization journal and prompt templates.',
    recommendedFor: 'Document analysis, knowledge synthesis and audit',
    groups: [
      'environment',
      'discovery',
      'memory',
      'skills',
      'graph',
      'rag',
      'web',
      'http',
      'sources',
      'prompts',
      'reflections',
      'artifacts',
      'optimization_journal',
      'feedback',
    ],
    extraTools: ['context_optimizer'],
    access: 'read',
  },
  {
    id: 'ops',
    name: 'Operations, workflow and the MCP bridge',
    description:
      'Workflow pipelines, automations, processes, SQLite, traces, approval gate, artifacts, optimization, AI and the external MCP bridge.',
    recommendedFor: 'DevOps operators, monitoring and integrations',
    groups: [
      'environment',
      'discovery',
      'memory',
      'skills',
      'traces',
      'outcomes',
      'promotion',
      'trajectory',
      'evaluation',
      'routing',
      'budget',
      'optimization_advice',
      'governance',
      'audit',
      'product',
      'workflows',
      'automations',
      'processes',
      'sqlite',
      'mcp_bridge',
      'inference',
      'artifacts',
      'optimization_journal',
      'feedback',
    ],
    access: 'write',
  },
  {
    id: 'full',
    name: 'Full (all groups)',
    description: 'The full set of all registered MCP tool groups with no filtering.',
    recommendedFor: 'Advanced environment without a tool limit',
    groups: TOOL_GROUPS.map((g) => g.group),
    access: 'write',
  },
]

const KNOWN_GROUP_MAP = new Map(TOOL_GROUPS.map((g) => [g.group, g.tools.length]))
const GROUP_TOOLS_MAP = new Map(TOOL_GROUPS.map((g) => [g.group, new Set(g.tools)]))
const SESSION_ID_RE = /^[a-zA-Z0-9._:-]{3,64}$/

function computeExcludedToolsForGroups(effectiveGroups: string[], candidateExcludes: string[]): string[] {
  const selected = new Set<string>()
  for (const group of effectiveGroups) {
    const tools = GROUP_TOOLS_MAP.get(group)
    if (tools) for (const tool of tools) selected.add(tool)
  }
  const excluded: string[] = []
  for (const tool of candidateExcludes) {
    if (selected.has(tool) && !excluded.includes(tool)) excluded.push(tool)
  }
  return excluded
}

function computeExtraToolsForGroups(effectiveGroups: string[], candidateExtras: string[]): string[] {
  const included = new Set<string>()
  for (const g of effectiveGroups) {
    const tools = GROUP_TOOLS_MAP.get(g)
    if (tools) {
      for (const t of tools) included.add(t)
    }
  }
  const uniqueExtras: string[] = []
  for (const tool of candidateExtras) {
    if (!included.has(tool) && !uniqueExtras.includes(tool)) {
      uniqueExtras.push(tool)
    }
  }
  return uniqueExtras
}

export function sanitizeSessionId(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!SESSION_ID_RE.test(trimmed)) return null
  if (trimmed.includes('..')) return null
  return trimmed
}

export function sanitizeAgentLabel(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 64)
  return cleaned.length > 0 ? cleaned : null
}

export interface ResolvedMcpProfileSelection {
  profileId: string
  groups: string[] | undefined
  /** `read` profiles may not run an irreversible action, even with a consent. */
  accessMode: 'read' | 'write'
  effectiveGroups: string[]
  allowedExtraTools: string[]
  excludedTools: string[]
  isFiltered: boolean
  toolCount: number
  estimatedSchemaTokensPerTurn: number
  measuredSchemaTokensPerTurn: number | null
  schemaTokensSource: 'measured' | 'estimated'
  schemaTokenizer: string | null
  schemaTokenizerEncoding: string | null
  schemaTokenizerVersion: string | null
  cursorCompatible: boolean
  unknownGroups: string[]
}

export function resolveMcpProfileSelection(input: {
  profile?: string | null
  groups?: string | string[] | null
  extraBridgeToolCount?: number
}): ResolvedMcpProfileSelection {
  const extraBridge = Math.max(0, input.extraBridgeToolCount ?? 0)
  const rawProfile = typeof input.profile === 'string' ? input.profile.trim().toLowerCase() : ''
  const matchedProfile = rawProfile ? MCP_CLIENT_PROFILES.find((p) => p.id === rawProfile) : undefined

  const rawGroupTokens: string[] = Array.isArray(input.groups)
    ? input.groups.map((item) => item.trim().toLowerCase()).filter(Boolean)
    : typeof input.groups === 'string'
      ? input.groups
          .split(',')
          .map((item) => item.trim().toLowerCase())
          .filter(Boolean)
      : []

  const validExtraGroups: string[] = []
  const unknownGroups: string[] = []
  for (const token of rawGroupTokens) {
    if (KNOWN_GROUP_MAP.has(token)) {
      validExtraGroups.push(token)
    } else {
      unknownGroups.push(token)
    }
  }

  let effectiveGroups: string[]
  let isFiltered = false
  let profileId = 'full'
  let candidateExtras: string[] = []
  let candidateExcludes: string[] = []
  let accessMode: 'read' | 'write' = 'write'

  if (matchedProfile && matchedProfile.id !== 'full') {
    const merged = new Set<string>([...matchedProfile.groups, ...validExtraGroups])
    effectiveGroups = [...merged]
    isFiltered = true
    profileId = validExtraGroups.length > 0 ? `${matchedProfile.id}+custom` : matchedProfile.id
    candidateExtras = matchedProfile.extraTools ?? []
    candidateExcludes = matchedProfile.excludeTools ?? []
    // Extra groups do not grant the right to write: the profile still decides it.
    accessMode = matchedProfile.access
  } else if (validExtraGroups.length > 0) {
    effectiveGroups = [...new Set(validExtraGroups)]
    isFiltered = effectiveGroups.length < TOOL_GROUPS.length
    profileId = 'custom'
    if (effectiveGroups.includes('gateway')) {
      candidateExtras = ['tool_search']
    }
  } else {
    effectiveGroups = TOOL_GROUPS.map((g) => g.group)
    isFiltered = false
    profileId = 'full'
  }

  const allowedExtraTools = isFiltered ? computeExtraToolsForGroups(effectiveGroups, candidateExtras) : []
  const excludedTools = isFiltered ? computeExcludedToolsForGroups(effectiveGroups, candidateExcludes) : []

  let toolCount =
    effectiveGroups.reduce((sum, g) => sum + (KNOWN_GROUP_MAP.get(g) ?? 0), 0) +
    allowedExtraTools.length -
    excludedTools.length
  if (effectiveGroups.includes('mcp_bridge')) {
    toolCount += extraBridge
  }

  const measuredSchema = MEASURED_SCHEMA_TOKENS[profileId]
  return {
    profileId,
    groups: isFiltered ? effectiveGroups : undefined,
    accessMode,
    effectiveGroups,
    allowedExtraTools,
    excludedTools,
    isFiltered,
    toolCount,
    estimatedSchemaTokensPerTurn: toolCount * ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
    measuredSchemaTokensPerTurn: measuredSchema ? measuredSchema.tokens : null,
    schemaTokensSource: measuredSchema ? 'measured' : 'estimated',
    schemaTokenizer: measuredSchema ? measuredSchema.tokenizer : null,
    schemaTokenizerEncoding: measuredSchema ? measuredSchema.tokenizerEncoding : null,
    schemaTokenizerVersion: measuredSchema ? measuredSchema.tokenizerVersion : null,
    cursorCompatible: toolCount <= CURSOR_TOOL_LIMIT,
    unknownGroups,
  }
}

export const MCP_PROFILE_IDS = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const
export type McpProfileId = (typeof MCP_PROFILE_IDS)[number]

export interface TokenMcpPolicyConstraint {
  mcpProfile?: McpProfileId | null
  mcpAllowedGroups?: string[] | null
}

export interface EnforcedMcpProfileSelection extends ResolvedMcpProfileSelection {
  clampedByToken: boolean
  tokenPolicyProfile: McpProfileId | null
  /** Maximum groups callable via tool_dispatch / code_mode_exec (undefined = full server access). */
  dispatchCeilingGroups: string[] | undefined
}

export function enforceTokenMcpPolicy(
  requested: ResolvedMcpProfileSelection,
  tokenPolicy?: TokenMcpPolicyConstraint | null,
  extraBridgeToolCount = 0,
): EnforcedMcpProfileSelection {
  const extraBridge = Math.max(0, extraBridgeToolCount)
  const hasProfileLock = Boolean(tokenPolicy?.mcpProfile && tokenPolicy.mcpProfile !== 'full')
  const validTokenGroups = Array.isArray(tokenPolicy?.mcpAllowedGroups)
    ? tokenPolicy!.mcpAllowedGroups.map((g) => g.trim().toLowerCase()).filter((g) => KNOWN_GROUP_MAP.has(g))
    : []
  const hasGroupLock = validTokenGroups.length > 0

  if (!hasProfileLock && !hasGroupLock) {
    return {
      ...requested,
      clampedByToken: false,
      tokenPolicyProfile: tokenPolicy?.mcpProfile ?? null,
      dispatchCeilingGroups: undefined,
    }
  }

  let ceilingSet: Set<string>
  let dispatchCeilingGroups: string[] | undefined

  if (tokenPolicy?.mcpProfile === 'gateway') {
    // Token locked to the progressive-disclosure gateway: expose only 4 meta-tools,
    // and bound dynamic dispatch to validTokenGroups if also specified.
    ceilingSet = new Set(['gateway'])
    dispatchCeilingGroups = hasGroupLock ? [...new Set([...validTokenGroups, 'gateway'])] : undefined
  } else if (hasProfileLock) {
    const prof = MCP_CLIENT_PROFILES.find((p) => p.id === tokenPolicy!.mcpProfile)
    ceilingSet = new Set(prof ? prof.groups : TOOL_GROUPS.map((g) => g.group))
    if (hasGroupLock) {
      const explicit = new Set(validTokenGroups)
      ceilingSet = new Set([...ceilingSet].filter((g) => explicit.has(g)))
    }
    dispatchCeilingGroups = [...ceilingSet]
  } else {
    ceilingSet = new Set(validTokenGroups)
    dispatchCeilingGroups = [...ceilingSet]
  }

  const intersected = requested.effectiveGroups.filter((g) => ceilingSet.has(g))
  const clampedByToken = intersected.length < requested.effectiveGroups.length
  const effectiveGroups = intersected.length > 0 ? intersected : [...ceilingSet]
  const isFiltered = effectiveGroups.length < TOOL_GROUPS.length
  const allowedExtraTools =
    isFiltered && effectiveGroups.includes('gateway')
      ? computeExtraToolsForGroups(effectiveGroups, ['tool_search'])
      : []
  const ceilingProfile = hasProfileLock
    ? MCP_CLIENT_PROFILES.find((p) => p.id === tokenPolicy!.mcpProfile)
    : undefined
  const excludedTools = computeExcludedToolsForGroups(
    effectiveGroups,
    ceilingProfile?.excludeTools ?? requested.excludedTools,
  ).filter((tool) => !allowedExtraTools.includes(tool))

  let toolCount =
    effectiveGroups.reduce((sum, g) => sum + (KNOWN_GROUP_MAP.get(g) ?? 0), 0) +
    allowedExtraTools.length -
    excludedTools.length
  if (effectiveGroups.includes('mcp_bridge')) {
    toolCount += extraBridge
  }

  let profileId = requested.profileId
  if (clampedByToken) {
    if (tokenPolicy?.mcpProfile && !hasGroupLock) {
      profileId = tokenPolicy.mcpProfile
    } else {
      profileId = 'token-scoped'
    }
  }

  const measuredSchema = MEASURED_SCHEMA_TOKENS[profileId]
  return {
    profileId,
    groups: isFiltered ? effectiveGroups : undefined,
    accessMode: requested.accessMode,
    effectiveGroups,
    allowedExtraTools,
    excludedTools,
    isFiltered,
    toolCount,
    estimatedSchemaTokensPerTurn: toolCount * ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
    measuredSchemaTokensPerTurn: measuredSchema ? measuredSchema.tokens : null,
    schemaTokensSource: measuredSchema ? 'measured' : 'estimated',
    schemaTokenizer: measuredSchema ? measuredSchema.tokenizer : null,
    schemaTokenizerEncoding: measuredSchema ? measuredSchema.tokenizerEncoding : null,
    schemaTokenizerVersion: measuredSchema ? measuredSchema.tokenizerVersion : null,
    cursorCompatible: toolCount <= CURSOR_TOOL_LIMIT,
    unknownGroups: requested.unknownGroups,
    clampedByToken,
    tokenPolicyProfile: tokenPolicy?.mcpProfile ?? null,
    dispatchCeilingGroups,
  }
}

const SHORT_DESCRIPTION_CHARS = 120

function shortDescription(text: string): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim())
  return chars.length <= SHORT_DESCRIPTION_CHARS ? chars.join('') : `${chars.slice(0, SHORT_DESCRIPTION_CHARS - 1).join('').trimEnd()}…`
}

export function registerEnvTools(
  server: McpServer,
  config: Config,
  memory: MemoryStore,
  skills: SkillStore,
  traces: TraceStore,
  handovers: HandoverStore,
  apps: AppsManager,
  sources: SourceStore,
  tasks: TaskStore,
  secrets: SecretStore,
): void {
  server.registerTool(
    'env_overview',
    {
      title: 'Inspect the agent environment overview',
      description:
        'Return directory roots, resource counts, open tasks, recent handovers, memory keys, and available tool groups. Call this once to orient yourself.',
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const unavailable: string[] = []
        async function section<T>(name: string, read: () => Promise<T>): Promise<T | null> {
          try {
            return await read()
          } catch {
            unavailable.push(name)
            return null
          }
        }
        const [
          memories,
          skillList,
          handoverOverview,
          traceSummary,
          sourceList,
          taskCounts,
          secretNames,
          topFiles,
          appState,
        ] = await Promise.all([
          section('memory', () => memory.list()),
          section('skills', () => skills.overview()),
          section('handovers', () => handovers.overview()),
          section('traces', () => traces.summary()),
          section('sources', () => sources.list()),
          section('tasks', () => tasks.counts()),
          section('secrets', () => secrets.names()),
          section('workspace', () => walk(config.workspaceDir, { limit: 40, depth: 2 })),
          section('apps', () => apps.list()),
        ])

        return okJson({
          ...(unavailable.length ? { partial: true, unavailable: unavailable.sort() } : {}),
          name: config.name,
          version: config.version,
          agent: config.agentLabel,
          roots: {
            home: config.home,
            workspace: config.workspaceDir,
            extraWorkspaceRoots: config.extraWorkspaceRoots ?? [],
            sandbox: config.sandboxDir,
            memory: config.memoryDir,
            skills: config.skillsDir,
            traces: config.tracesDir,
            handovers: config.handoversDir,
          },
          counts: {
            memory: memories?.length ?? null,
            skills: skillList?.length ?? null,
            handovers: handoverOverview?.sessionIds.length ?? null,
            traces: traceSummary?.events ?? null,
            sources: sourceList?.length ?? null,
            tasks: taskCounts,
            secrets: secretNames?.length ?? null,
            apps: appState?.apps.length ?? null,
            dockerAvailable: appState?.engine.available ?? null,
          },
          corrupt: corruptionSummary(),
          memoryKeys: (memories ?? []).slice(0, 20).map((m) => m.key),
          skills: (skillList ?? []).slice(0, 20).map((s) => ({
            slug: s.slug,
            name: s.name,
            description: shortDescription(s.description),
          })),
          recentHandovers: (handoverOverview?.recent ?? []).map((h) => ({
            id: h.id,
            sessionId: h.sessionId,
            title: h.title,
            updatedAt: h.updatedAt,
          })),
          workspaceTopLevel: (topFiles ?? []).slice(0, 25).map((f) => f.path),
          // Counts only: every tool name pushed this answer over the inline budget, and
          // then the agent got an artifact notice instead of its orientation.
          toolGroupCounts: Object.fromEntries(TOOL_GROUPS.map((g) => [g.group, g.tools.length])),
          more: 'Counts cover the whole hub; your token may allow fewer groups. tools/list names the tools you can call, tool_search finds one by task, skill_list has whole descriptions.',
          // R403: one line per host that has no write plan, so a user knows what to do by hand.
          manualSetup: (await import('../setup-installer.js')).manualSetupByHost(),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'env_check',
    {
      title: 'Check available CLI runtimes and headless browser',
      description:
        'Probe node, git, docker, python, compilers, and headless Chromium availability on the host machine.',
      inputSchema: z.object({
        clientConfigPaths: z
          .array(
            z
              .string()
              .min(1)
              .max(300)
              .describe(
                'Workspace-relative (or absolute inside an allowed root) MCP client config path, e.g. .vscode/mcp.json or .mcp.json.',
              ),
          )
          .max(CLIENT_CONFIG_MAX_PATHS)
          .optional()
          .describe(
            'Optional read-only check of MCP client configs: stale "servers" key, unsupported ${input:...} variables, envFile, duplicate server names and likely plaintext secrets (values never echoed).',
          ),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const result = await checkToolchain({
          browserCommand: config.browserBin,
          browserTimeoutMs: Math.min(config.browserTimeoutMs, 15_000),
          required: config.requiredTools,
        })
        const clientConfigPaths = args?.clientConfigPaths
        if (clientConfigPaths && clientConfigPaths.length > 0) {
          const clientConfigCheck = await checkClientConfigs(config, clientConfigPaths)
          return okJson({ ...result, clientConfigCheck })
        }
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

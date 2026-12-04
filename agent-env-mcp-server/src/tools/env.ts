import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AppsManager } from '../apps/manager.js'
import type { Config } from '../config.js'
import { checkToolchain } from '../env/toolchain.js'
import { walk } from '../lib/fsx.js'
import { describeError, fail, okJson } from '../lib/result.js'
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
  { group: 'environment', tools: ['env_overview', 'env_check'] },
  { group: 'memory', tools: ['memory_set', 'memory_get', 'memory_search', 'memory_list', 'memory_delete'] },
  { group: 'skills', tools: ['skill_create', 'skill_list', 'skill_read', 'skill_delete', 'skill_semantic_search'] },
  { group: 'evolution', tools: ['skill_versions', 'skill_diff', 'skill_rollback', 'reflection_propose', 'reflection_list', 'eval_suite_save', 'eval_suite_list', 'profiler_analyze', 'profiler_estimate_cost', 'trace_optimize_prompt', 'memory_cross_pollinate', 'snapshot_create', 'snapshot_list', 'snapshot_verify', 'snapshot_restore'] },
  { group: 'graph', tools: ['graph_link', 'graph_neighbors', 'knowledge_context'] },
  { group: 'governance', tools: ['policy_status', 'policy_simulate'] },
  { group: 'sources', tools: ['source_list', 'source_add', 'source_remove', 'skill_browse', 'skill_import', 'skill_sync', 'tool_search'] },
  { group: 'tasks', tools: ['task_add', 'task_update', 'task_list', 'task_remove'] },
  { group: 'secrets', tools: ['secret_set', 'secret_list', 'secret_remove'] },
  { group: 'http', tools: ['http_request'] },
  { group: 'web', tools: ['web_fetch'] },
  { group: 'files', tools: ['fs_list', 'fs_read', 'fs_write', 'fs_edit', 'fs_grep', 'fs_delete'] },
  { group: 'git', tools: ['git_status', 'git_diff', 'git_log', 'git_branch', 'git_commit'] },
  { group: 'sqlite', tools: ['db_list', 'db_schema', 'db_query', 'db_execute'] },
  { group: 'mcp_bridge', tools: ['mcp_bridge_list', 'mcp_bridge_add', 'mcp_bridge_sync', 'mcp_bridge_call', 'mcp_bridge_remove'] },
  { group: 'inference', tools: ['ai_provider_list', 'ai_provider_models', 'ai_provider_test', 'ai_complete'] },
  { group: 'automations', tools: ['cron_list', 'cron_create', 'cron_toggle', 'cron_delete', 'webhook_list', 'webhook_create', 'webhook_delete'] },
  {
    group: 'sandbox',
    tools: [
      'sandbox_exec',
      'sandbox_info',
      'sandbox_reset',
      'sandbox_create',
      'sandbox_list',
      'sandbox_run',
      'sandbox_vm_eval',
      'sandbox_destroy',
    ],
  },
  { group: 'traces', tools: ['trace_record', 'trace_query', 'trace_analyze', 'usage_report', 'interaction_log_query'] },
  { group: 'handovers', tools: ['handover_save', 'handover_list', 'handover_read'] },
  { group: 'tokens', tools: ['token_create', 'token_list', 'token_revoke'] },
  { group: 'apps', tools: ['app_deploy', 'app_list', 'app_logs', 'app_control', 'app_remove'] },
  { group: 'cloudflare', tools: ['pages_status', 'pages_deploy', 'pages_deployments', 'pages_delete'] },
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
]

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
      description: 'Return directory roots, resource counts, open tasks, recent handovers, memory keys, and available tool groups. Call this once to orient yourself.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const [memories, skillList, handoverList, traceSummary, sourceList, taskCounts, secretNames, topFiles, appState] =
          await Promise.all([
            memory.list(),
            skills.list(),
            handovers.list(10),
            traces.summary(),
            sources.list(),
            tasks.counts(),
            secrets.names(),
            walk(config.workspaceDir, { limit: 40, depth: 2 }).catch(() => []),
            apps.list().catch(() => ({ engine: { available: false }, apps: [] })),
          ])

        return okJson({
          name: config.name,
          version: config.version,
          agent: config.agentLabel,
          roots: {
            home: config.home,
            workspace: config.workspaceDir,
            sandbox: config.sandboxDir,
            memory: config.memoryDir,
            skills: config.skillsDir,
            traces: config.tracesDir,
            handovers: config.handoversDir,
          },
          counts: {
            memory: memories.length,
            skills: skillList.length,
            handovers: handoverList.length,
            traces: traceSummary.events,
            sources: sourceList.length,
            tasks: taskCounts,
            secrets: secretNames.length,
            apps: appState.apps.length,
            dockerAvailable: appState.engine.available,
          },
          memoryKeys: memories.slice(0, 20).map((m) => m.key),
          skills: skillList.slice(0, 20).map((s) => ({ slug: s.slug, name: s.name, description: s.description })),
          recentHandovers: handoverList.slice(0, 5).map((h) => ({ id: h.id, sessionId: h.sessionId, title: h.title, updatedAt: h.updatedAt })),
          workspaceTopLevel: topFiles.slice(0, 25).map((f) => f.path),
          toolGroups: TOOL_GROUPS,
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
      description: 'Probe node, git, docker, python, compilers, and headless Chromium availability on the host machine.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const result = await checkToolchain({
          browserCommand: config.browserBin,
          browserTimeoutMs: Math.min(config.browserTimeoutMs, 15_000),
          required: config.requiredTools,
        })
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AppsManager } from '../apps/manager.js'
import type { Config } from '../config.js'
import { formatBytes, walk } from '../lib/fsx.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { HandoverStore } from '../store/handovers.js'
import type { MemoryStore } from '../store/memory.js'
import type { SkillStore } from '../store/skills.js'
import type { TraceStore } from '../store/traces.js'

export const TOOL_GROUPS = [
  { group: 'memory', tools: ['memory_set', 'memory_get', 'memory_search', 'memory_list', 'memory_delete'] },
  { group: 'skills', tools: ['skill_create', 'skill_list', 'skill_read', 'skill_delete'] },
  { group: 'files', tools: ['fs_list', 'fs_read', 'fs_write', 'fs_edit', 'fs_grep', 'fs_delete'] },
  { group: 'sandbox', tools: ['sandbox_exec', 'sandbox_info', 'sandbox_reset'] },
  { group: 'traces', tools: ['trace_record', 'trace_query', 'trace_analyze'] },
  { group: 'handovers', tools: ['handover_save', 'handover_list', 'handover_read'] },
  { group: 'tokens', tools: ['token_create', 'token_list', 'token_revoke'] },
  { group: 'apps', tools: ['app_deploy', 'app_list', 'app_logs', 'app_control', 'app_remove'] },
  { group: 'environment', tools: ['env_overview'] },
]

export function registerEnvTools(
  server: McpServer,
  config: Config,
  memory: MemoryStore,
  skills: SkillStore,
  traces: TraceStore,
  handovers: HandoverStore,
  apps: AppsManager,
): void {
  server.registerTool(
    'env_overview',
    {
      title: 'Orient in the environment',
      description: `One call that answers "where am I and what do I have". Start a session with it.

Args: none.

Returns: JSON with every root path, how many memories and skills exist (with the memory keys and skill names), a short workspace listing, the sandbox size, the active limits and the tool groups.
Follow up with memory_search, skill_read or fs_list to go deeper.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const memories = await memory.list()
        const skillList = await skills.list()
        const traceSummary = await traces.summary()
        const handoverList = await handovers.list(5)
        const hosted = await apps.list()
        const workspaceEntries = await walk(config.workspaceDir, { limit: 40, depth: 1 })
        const sandboxEntries = await walk(config.sandboxDir, { limit: 40, depth: 2 })
        const sandboxSize = sandboxEntries.reduce((sum, entry) => sum + entry.size, 0)
        return okJson({
          roots: {
            home: config.home,
            memory: config.memoryDir,
            skills: config.skillsDir,
            sandbox: config.sandboxDir,
            workspace: config.workspaceDir,
          },
          memory: {
            count: memories.length,
            recent: memories.slice(0, 20).map((record) => ({ key: record.key, tags: record.tags, updatedAt: record.updatedAt })),
          },
          skills: {
            count: skillList.length,
            names: skillList.map((skill) => skill.name),
          },
          workspace: {
            top_level: workspaceEntries.map((entry) => (entry.type === 'directory' ? `${entry.path}/` : entry.path)),
            truncated: workspaceEntries.length >= 40,
          },
          sandbox: { files: sandboxEntries.filter((entry) => entry.type === 'file').length, size: formatBytes(sandboxSize) },
          apps: {
            count: hosted.apps.length,
            running: hosted.apps.filter((app) => app.status === 'running').length,
            docker: { command: config.dockerBin, available: hosted.engine.available, version: hosted.engine.serverVersion },
            hosted: hosted.apps.slice(0, 10).map((app) => ({ name: app.name, status: app.status, url: app.url })),
          },
          traces: { events: traceSummary.events, sessions: traceSummary.sessions, errors: traceSummary.errors, lastAt: traceSummary.lastAt },
          handovers: {
            count: (await handovers.list(500)).length,
            latest: handoverList.map((handover) => ({ id: handover.id, sessionId: handover.sessionId, title: handover.title, updatedAt: handover.updatedAt })),
          },
          limits: {
            shell: config.shell,
            command_timeout_ms: config.commandTimeoutMs,
            max_output_chars: config.maxOutputChars,
            unsafe_commands_allowed: config.allowUnsafeCommands,
            trace_retention: config.traceRetention,
            agent_label: config.agentLabel,
            dashboard: `agent-env-mcp --ui (default http://${config.uiHost}:${config.uiPort})`,
          },
          tool_groups: TOOL_GROUPS,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

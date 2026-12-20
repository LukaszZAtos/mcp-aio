import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { manualSetupByHost } from '../setup-installer.js'

import type { AppsManager } from '../apps/manager.js'
import { browserInfo } from '../browser/engine.js'
import type { Config } from '../config.js'
import { checkToolchain } from '../env/toolchain.js'
import { formatBytes, walk } from '../lib/fsx.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { HandoverStore } from '../store/handovers.js'
import type { MemoryStore } from '../store/memory.js'
import type { SkillStore } from '../store/skills.js'
import type { SecretStore } from '../store/secrets.js'
import type { SourceStore } from '../store/sources.js'
import type { TaskStore } from '../store/tasks.js'
import type { TraceStore } from '../store/traces.js'
import { allGroups, resolveToolSelection } from './selection.js'

export const TOOL_GROUPS = [
  { group: 'memory', tools: ['memory_set', 'memory_get', 'memory_search', 'memory_list', 'memory_delete', 'memory_export', 'memory_import'] },
  { group: 'skills', tools: ['skill_create', 'skill_list', 'skill_read', 'skill_delete'] },
  { group: 'sources', tools: ['source_list', 'source_add', 'source_remove', 'skill_browse', 'skill_import', 'skill_sync', 'tool_search'] },
  { group: 'files', tools: ['fs_list', 'fs_read', 'fs_write', 'fs_edit', 'fs_grep', 'fs_delete'] },
  { group: 'git', tools: ['git_status', 'git_diff', 'git_log', 'git_branch'] },
  { group: 'sandbox', tools: ['sandbox_exec', 'sandbox_info', 'sandbox_reset'] },
  { group: 'processes', tools: ['proc_start', 'proc_list', 'proc_logs', 'proc_stop'] },
  { group: 'traces', tools: ['trace_record', 'trace_query', 'trace_analyze', 'usage_report'] },
  { group: 'handovers', tools: ['handover_save', 'handover_list', 'handover_read'] },
  { group: 'tokens', tools: ['token_create', 'token_list', 'token_revoke'] },
  { group: 'apps', tools: ['app_deploy', 'app_list', 'app_logs', 'app_control', 'app_remove'] },
  { group: 'pages', tools: ['pages_deploy', 'pages_list', 'pages_deployments', 'pages_rollback', 'pages_domains', 'pages_domain_add', 'pages_domain_remove', 'pages_remove'] },
  { group: 'dns', tools: ['dns_zones', 'dns_records', 'dns_record_create', 'dns_record_update', 'dns_record_delete'] },
  { group: 'browser', tools: ['browser_open', 'browser_screenshot'] },
  { group: 'web', tools: ['web_fetch'] },
  { group: 'http', tools: ['http_request'] },
  { group: 'ai', tools: ['ai_providers', 'ai_models', 'ai_chat', 'ai_embeddings'] },
  { group: 'assist', tools: ['ai_summarize', 'diff_review', 'commit_message', 'explain_error', 'changelog_draft'] },
  { group: 'tasks', tools: ['task_add', 'task_update', 'task_list', 'task_remove', 'task_claim', 'task_release'] },
  { group: 'secrets', tools: ['secret_set', 'secret_list', 'secret_remove'] },
  { group: 'coordination', tools: ['agent_inbox'] },
  { group: 'environment', tools: ['env_overview', 'env_check'] },
]

/** The groups this process exposes; every group when the environment names none. */
function selectedGroups(requested: string[]): string[] {
  const selection = resolveToolSelection(requested)
  return selection.groups.length > 0 ? selection.groups : allGroups()
}

/** How many tools `tools/list` carries, which is what a session pays for. */
function exposedToolCount(requested: string[]): number {
  const selection = resolveToolSelection(requested)
  return selection.groups.length > 0 ? selection.tools.length : TOOL_GROUPS.reduce((sum, entry) => sum + entry.tools.length, 0)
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
      title: 'Orient in the environment',
      description: `One call that answers "where am I and what do I have". Start a session with it.

Args: none.

Returns: JSON with every root path, how many memories, skills, tasks and secrets exist (with their names, never secret values), a short workspace listing, the sandbox size, the active limits and the tool groups.
Follow up with memory_search, skill_read or fs_list to go deeper.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const memories = await memory.list()
        const skillList = await skills.list()
        const traceSummary = await traces.summary()
        const handoverList = await handovers.list(Number.POSITIVE_INFINITY)
        const hosted = await apps.list()
        const sourceList = await sources.list()
        const sourceInfo = await sources.catalogInfo()
        const taskCounts = await tasks.counts()
        const secretNames = await secrets.names()
        const openTasks = (await tasks.list({ limit: 200 })).filter((task) => task.status === 'todo' || task.status === 'doing').slice(0, 10)
        const browser = await browserInfo(config.browserBin, Math.min(config.browserTimeoutMs, 15_000))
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
            tasks: config.tasksFile,
            secrets: config.secretsFile,
          },
          memory: {
            count: memories.length,
            recent: memories
              .slice(0, 20)
              .map((record) => ({ key: record.key, tags: record.tags, author: record.author, authors: record.authors, updatedAt: record.updatedAt })),
            shared: 'Every agent pointed at this memory directory reads and writes the same notes.',
          },
          skills: {
            count: skillList.length,
            names: skillList.map((skill) => skill.name),
            shared: 'Every agent pointed at this skills directory sees the same library.',
          },
          sources: {
            count: sourceList.length,
            cached: sourceInfo.size,
            list: sourceList.map((source) => ({
              id: source.id,
              kind: source.kind,
              target: source.target,
              catalog: sourceInfo.get(source.id)?.count ?? null,
              lastError: source.lastError,
            })),
            hint: 'skill_browse to see what a source holds, skill_import to pull one skill, skill_sync to pull everything new, tool_search for MCP tool servers.',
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
          tasks: {
            counts: taskCounts,
            open: openTasks.map((task) => ({ id: task.id, title: task.title, status: task.status, agent: task.agent })),
            hint: 'task_list reads the whole plan; task_update moves one task; the dashboard shows it in the Tasks tab.',
          },
          secrets: {
            count: secretNames.length,
            names: secretNames,
            keySource: secrets.keySource,
            hint: 'Names only: values are never returned. http_request resolves {{secret:name}} in headers and body; secret_list shows descriptions and ages.',
          },
          traces: { events: traceSummary.events, sessions: traceSummary.sessions, errors: traceSummary.errors, lastAt: traceSummary.lastAt },
          handovers: {
            count: handoverList.length,
            latest: handoverList.slice(0, 5).map((handover) => ({ id: handover.id, sessionId: handover.sessionId, title: handover.title, updatedAt: handover.updatedAt })),
          },
          capabilities: {
            platform: { os: process.platform, arch: process.arch, node: process.version },
            browser: {
              available: browser.available,
              command: browser.command,
              version: browser.version,
              ...(browser.available ? {} : { hint: browser.hint }),
            },
            docker: hosted.engine,
            shell: config.shell,
            required_tools: config.requiredTools,
          },
          limits: {
            shell: config.shell,
            command_timeout_ms: config.commandTimeoutMs,
            max_output_chars: config.maxOutputChars,
            unsafe_commands_allowed: config.allowUnsafeCommands,
            trace_retention: config.traceRetention,
            web_max_bytes: config.webMaxBytes,
            agent_label: config.agentLabel,
            dashboard: `agent-env-mcp --ui (default http://${config.uiHost}:${config.uiPort})`,
          },
          tools: {
            exposed: exposedToolCount(config.toolGroups),
            total: TOOL_GROUPS.reduce((sum, entry) => sum + entry.tools.length, 0),
            groups: selectedGroups(config.toolGroups),
            hidden_groups: allGroups().filter((name) => !selectedGroups(config.toolGroups).includes(name)),
            hint: 'AGENT_ENV_TOOL_GROUPS narrows the manifest; a tool that is not listed here is not registered at all.',
          },
          tool_groups: TOOL_GROUPS,
          manual_setup: manualSetupByHost(),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'env_check',
    {
      title: 'Check the tools this machine can run',
      description: `Answer "can I build, test, browse and host here?" with one call: probe every runtime, package manager, language toolchain, the browser and the Docker engine, and say what is missing and how to install it.

Args:
  - require (string[]): names that must be present for ok to be true, e.g. ["node", "npm", "git", "browser", "docker"]. Default: AGENT_ENV_REQUIRED_TOOLS (${config.requiredTools.join(', ')}). "browser" means the browser tools; any other name is probed even if it is not in the catalogue.

Returns: JSON {ok, platform, required, missing_required, browser, docker, tools: [{name, group, available, version, required, hint}], missing, install_hints, checked_at}.

Use it before installing something, when a command fails with "not found", or to prove the environment is ready. It runs each tool with its version flag, so it takes about a second.`,
      inputSchema: z.object({
        require: z.array(z.string().min(1).max(80)).max(30).optional().describe('Tool names that must be available'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const required = args.require ?? config.requiredTools
        const [toolchain, hosted] = await Promise.all([
          checkToolchain({
            browserCommand: config.browserBin,
            browserTimeoutMs: Math.min(config.browserTimeoutMs, 20_000),
            required,
          }),
          apps.list(),
        ])

        return okJson({
          ok: toolchain.ok,
          platform: toolchain.platform,
          required,
          missing_required: toolchain.missing_required,
          browser: {
            available: toolchain.browser.available,
            command: toolchain.browser.command,
            version: toolchain.browser.version,
            ...(toolchain.browser.available ? {} : { error: toolchain.browser.error, hint: toolchain.browser.hint }),
            ...(toolchain.browser.available ? {} : { tried: toolchain.browser.tried }),
          },
          docker: hosted.engine,
          tools: toolchain.tools,
          missing: toolchain.missing,
          install_hints: toolchain.install_hints,
          checked_at: new Date().toISOString(),
        })
      } catch (error) {
        return fail(describeError(error), 'Set AGENT_ENV_BROWSER and AGENT_ENV_REQUIRED_TOOLS, then call env_check again.')
      }
    },
  )
}

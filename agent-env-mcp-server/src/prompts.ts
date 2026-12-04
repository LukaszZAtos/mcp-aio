import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from './config.js'
import { walk } from './lib/fsx.js'
import type { HandoverStore } from './store/handovers.js'
import type { MemoryStore } from './store/memory.js'
import { renderPromptTemplate, type PromptStore } from './store/prompts.js'
import type { SecretStore } from './store/secrets.js'
import type { SkillStore } from './store/skills.js'
import type { TaskStore } from './store/tasks.js'
import type { TraceStore } from './store/traces.js'

/** Builds the opening context an agent would otherwise have to assemble by hand. */
export function registerPrompts(
  server: McpServer,
  config: Config,
  memory: MemoryStore,
  skills: SkillStore,
  handovers: HandoverStore,
  traces: TraceStore,
  tasks: TaskStore,
  secrets: SecretStore,
  promptStore?: PromptStore,
): void {
  server.registerPrompt(
    'briefing',
    {
      title: 'Session briefing',
      description:
        'Open a session with the environment laid out: roots, recent memories, available skills, workspace top level and the working rules. Optionally pass the goal so the briefing highlights relevant notes and skills.',
      argsSchema: z.object({
        goal: z.string().max(1000).optional().describe('What you are about to work on'),
        focus: z.string().max(200).optional().describe('Keyword to prioritise in memory search, e.g. "billing"'),
      }),
    },
    async (args) => {
      const memories = await memory.list()
      const allSkills = await skills.list()
      const workspace = await walk(config.workspaceDir, { limit: 40, depth: 1 })
      const recentHandovers = await handovers.list(3)
      const taskCounts = await tasks.counts()
      const secretNames = await secrets.names()
      const openTasks = (await tasks.list({ limit: 100 })).filter((task) => task.status === 'todo' || task.status === 'doing').slice(0, 12)
      const traceSummary = await traces.summary()
      const keyword = (args.focus ?? args.goal ?? '').trim()
      const relevant = keyword ? await memory.search({ query: keyword, limit: 8, offset: 0 }) : { hits: [], total: 0 }

      const lines: string[] = [
        '# Briefing',
        '',
        args.goal ? `Goal: ${args.goal}` : 'No goal given.',
        '',
        '## Environment',
        `- memory: ${config.memoryDir} (${memories.length} notes)`,
        `- skills: ${config.skillsDir} (${allSkills.length} skills)`,
        `- workspace: ${config.workspaceDir}`,
        `- sandbox: ${config.sandboxDir} (shell: ${config.shell}, timeout: ${config.commandTimeoutMs} ms)`,
        '',
        '## Plan',
        taskCounts.total === 0
          ? '- empty; put the first step on it with task_add'
          : `${taskCounts.open} open of ${taskCounts.total} (${taskCounts.doing} in progress)`,
        openTasks.length > 0 ? openTasks.map((task) => `- [${task.status}] ${task.id} ${task.title}`).join('\n') : '',
        '',
        '## Secrets',
        secretNames.length > 0
          ? `${secretNames.length} stored (names only): ${secretNames.join(', ')} - use them as {{secret:name}} in http_request headers or body`
          : '- none stored; secret_set keeps an API key out of the transcript, http_request spends it',
        '',
        '## Skills',
        allSkills.length > 0
          ? allSkills.map((skill) => `- ${skill.name}: ${skill.description}`).join('\n')
          : '- none yet; create one with skill_create when you work out a procedure worth keeping',
        '',
        '## Workspace top level',
        workspace.length > 0
          ? workspace.slice(0, 30).map((entry) => `- ${entry.type === 'directory' ? `${entry.path}/` : entry.path}`).join('\n')
          : '- empty',
        '',
        '## Handovers',
        recentHandovers.length > 0
          ? recentHandovers
              .map((handover) => `- **${handover.title}** (${handover.sessionId}, ${handover.updatedAt}): ${handover.next[0] ?? handover.summary.replace(/\s+/g, ' ').slice(0, 100)}`)
              .join('\n')
          : '- none yet; write one with handover_save before this session ends',
        '',
        '## Memory',
      ]

      if (relevant.hits.length > 0) {
        lines.push(`Most relevant to "${keyword}":`)
        for (const hit of relevant.hits) lines.push(`- **${hit.key}** (${hit.tags.join(', ') || 'untagged'}): ${hit.excerpt}`)
      } else if (memories.length > 0) {
        lines.push(`Most recent:`)
        for (const record of memories.slice(0, 10)) {
          lines.push(`- **${record.key}** (${record.tags.join(', ') || 'untagged'}): ${record.value.replace(/\s+/g, ' ').slice(0, 120)}`)
        }
      } else {
        lines.push('- nothing saved yet')
      }

      lines.push(
        '',
        '## Working rules',
        '1. Search memory and skills before doing work that has been done before.',
        '2. Read files with fs_read/fs_grep before editing; prefer fs_edit for targeted changes.',
        '3. Run builds and tests with sandbox_exec and read exit_code and stderr.',
        '4. Save decisions, state and gotchas with memory_set; turn repeated procedures into skills with skill_create.',
        '5. Keep every path inside the workspace or sandbox; nothing else is reachable.',
        '6. Record steps that happen outside the tools with trace_record, and finish the session with handover_save (done, next, blockers).',
        `7. ${traceSummary.events} trace events are on record for ${traceSummary.sessions} session(s); trace_analyze turns them into findings.`,
        '8. When the work produces something runnable, host it with app_deploy and report the URL; app_list says whether Docker answers.',
      )

      return {
        messages: [{ role: 'user', content: { type: 'text', text: lines.join('\n') } }],
      }
    },
  )

  if (promptStore) {
    server.registerPrompt(
      'template',
      {
        title: 'Render saved MCP-AIO prompt template',
        description:
          'Render any reusable prompt template saved in Prompt Studio (e.g. code-review, bug-triage, architecture-audit, release-notes) by slug.',
        argsSchema: z.object({
          slug: z.string().min(1).max(64).describe('Prompt template slug, e.g. "code-review"'),
          variables_json: z.string().max(4000).optional().describe('Optional JSON object of template variables'),
        }),
      },
      async (args) => {
        const record = await promptStore.get(args.slug)
        if (!record) {
          throw new Error(`Prompt template "${args.slug}" not found.`)
        }
        let vars: Record<string, string> = {}
        if (args.variables_json?.trim()) {
          try {
            const parsed = JSON.parse(args.variables_json) as Record<string, unknown>
            if (parsed && typeof parsed === 'object') {
              for (const [k, v] of Object.entries(parsed)) {
                vars[k] = String(v ?? '')
              }
            }
          } catch {
            throw new Error('variables_json must be a valid JSON object.')
          }
        }
        const { rendered } = renderPromptTemplate(record, vars)
        return {
          messages: [{ role: 'user', content: { type: 'text', text: rendered } }],
        }
      },
    )
  }
}

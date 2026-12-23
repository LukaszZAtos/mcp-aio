import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from './config.js'
import { walk } from './lib/fsx.js'
import type { EvalStore } from './store/evals.js'
import type { GoalStore } from './store/goals.js'
import type { HandoverStore } from './store/handovers.js'
import type { MemoryStore } from './store/memory.js'
import type { OrchestratorStore } from './store/orchestrator.js'
import { renderPromptTemplate, type PromptStore } from './store/prompts.js'
import type { ReflectionStore } from './store/reflections.js'
import type { SecretStore } from './store/secrets.js'
import type { SkillStore } from './store/skills.js'
import type { TaskStore } from './store/tasks.js'
import type { TraceStore } from './store/traces.js'

// Only immutable argument schemas are shared. Handlers close over their own stores.
const briefingArgs = z.object({
  goal: z.string().max(1000).optional().describe('What you are about to work on'),
  focus: z.string().max(200).optional().describe('Keyword to prioritise in memory search, e.g. "billing"'),
})

const templateArgs = z.object({
  slug: z.string().min(1).max(64).describe('Prompt template slug, e.g. "code-review"'),
  variables_json: z.string().max(4000).optional().describe('Optional JSON object of template variables'),
})

const orchestratorArgs = z.object({
  projectId: z
    .string()
    .max(80)
    .optional()
    .describe('Target orchestrator project ID (defaults to latest active project)'),
  agentId: z
    .string()
    .max(80)
    .optional()
    .describe('Your workstream agentId to highlight owned paths and dependencies'),
})

const reflectionArgs = z.object({
  sessionId: z.string().max(80).optional().describe('Optional sessionId to focus trace analysis on'),
})

const goalArgs = z.object({
  goalId: z.string().max(80).optional().describe('Target goal ID (defaults to highest-priority active goal)'),
})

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
  extra?: {
    orchestrator?: OrchestratorStore
    reflections?: ReflectionStore
    goals?: GoalStore
    evals?: EvalStore
  },
): void {
  server.registerPrompt(
    'briefing',
    {
      title: 'Session briefing',
      description:
        'Open a session with the environment laid out: roots, recent memories, available skills, workspace top level and the working rules. Optionally pass the goal so the briefing highlights relevant notes and skills.',
      argsSchema: briefingArgs,
    },
    async (args) => {
      const memories = await memory.list({ activeOnly: true })
      const allSkills = await skills.list()
      const workspace = await walk(config.workspaceDir, {
        limit: 40,
        depth: 1,
      })
      const recentHandovers = await handovers.list(3)
      const taskCounts = await tasks.counts()
      const secretNames = await secrets.names()
      const openTasks = (await tasks.list({ limit: 100 }))
        .filter((task) => task.status === 'todo' || task.status === 'doing')
        .slice(0, 12)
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
          ? workspace
              .slice(0, 30)
              .map((entry) => `- ${entry.type === 'directory' ? `${entry.path}/` : entry.path}`)
              .join('\n')
          : '- empty',
        '',
        '## Handovers',
        recentHandovers.length > 0
          ? recentHandovers
              .map(
                (handover) =>
                  `- **${handover.title}** (${handover.sessionId}, ${handover.updatedAt}): ${handover.next[0] ?? handover.summary.replace(/\s+/g, ' ').slice(0, 100)}`,
              )
              .join('\n')
          : '- none yet; write one with handover_save before this session ends',
        '',
        '## Memory',
      ]

      if (relevant.hits.length > 0) {
        lines.push(`Most relevant to "${keyword}":`)
        for (const hit of relevant.hits)
          lines.push(`- **${hit.key}** (${hit.tags.join(', ') || 'untagged'}): ${hit.excerpt}`)
      } else if (memories.length > 0) {
        lines.push(`Most recent:`)
        for (const record of memories.slice(0, 10)) {
          lines.push(
            `- **${record.key}** (${record.tags.join(', ') || 'untagged'}): ${record.value.replace(/\s+/g, ' ').slice(0, 120)}`,
          )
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
        argsSchema: templateArgs,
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

  if (extra?.orchestrator) {
    const orchestrator = extra.orchestrator
    server.registerPrompt(
      'orchestrator_briefing',
      {
        title: 'Multi-agent orchestrator coordination briefing',
        description:
          'Generate an authoritative coordination briefing with exclusive ownedPaths leases, read-only boundaries, active shared contracts, and handoff rules for a multi-agent project.',
        argsSchema: orchestratorArgs,
      },
      async (args) => {
        const projects = await orchestrator.listProjects()
        const project =
          (args.projectId ? projects.find((p) => p.id === args.projectId) : null) ??
          projects.find((p) => p.status === 'active') ??
          projects[0]

        if (!project) {
          return {
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: '# Orchestrator briefing\n\nNo active orchestration projects. Create a project in the Project Orchestrator panel or check the `agentenv://orchestrator/projects` resource.',
                },
              },
            ],
          }
        }

        const myStream = args.agentId ? project.workstreams.find((w) => w.agentId === args.agentId) : null
        const lines = [
          `# Orchestrator Briefing: ${project.name} (${project.id})`,
          `Status: ${project.status} · Exclusive Leases: ${project.autoEnforceLeases ? 'ENFORCED' : 'advisory'}`,
          `Goal: ${project.goal}`,
          '',
          '## Workstreams & Path Leases',
          ...project.workstreams.map((w) => {
            const marker = myStream && w.id === myStream.id ? ' [YOU]' : ''
            return `- **${w.agentName}** (\`${w.agentId}\`${marker}, status: ${w.status}): ownedPaths=[${w.ownedPaths.join(', ') || 'none'}], readOnly=[${w.readOnlyPaths.join(', ') || 'none'}] — ${w.goal}`
          }),
          '',
          '## Shared Contracts',
          ...(project.contracts.length > 0
            ? project.contracts.map(
                (c) =>
                  `- **${c.name}** (memory: \`${c.memoryKey ?? 'n/a'}\`, owner: ${c.ownerAgentId}, v${c.version}): ${c.summary}`,
              )
            : ['- No published contracts. Use `orchestrator_publish_contract` before changing shared interfaces.']),
          '',
          '## Coordination Rules',
          '1. Call `orchestrator_sync` before editing to bind the current session to the work stream.',
          '2. Write only inside your `ownedPaths`: a write to another path is rejected by the runtime guard.',
          '3. Publish API and type contracts with `orchestrator_publish_contract` and hand over finished modules with `orchestrator_handoff`.',
          '4. Save milestones through `orchestrator_checkpoint_workstream`.',
        ]
        return {
          messages: [{ role: 'user', content: { type: 'text', text: lines.join('\n') } }],
        }
      },
    )
  }

  server.registerPrompt(
    'post_mortem',
    {
      title: 'Evidence-based session post-mortem & skill evolution prompt',
      description:
        'Assemble recent execution trace errors, latency hotspots, and prior reflections to guide a root-cause post-mortem and concrete SKILL.md improvement.',
      argsSchema: reflectionArgs,
    },
    async (args) => {
      const sessionId = args.sessionId?.trim() || undefined
      const [events, handoverList, recentReflections] = await Promise.all([
        traces.read({ sessionId, limit: 200 }),
        handovers.list(50),
        extra?.reflections ? extra.reflections.list(sessionId) : Promise.resolve([]),
      ])
      const analysis = await traces.analyze({ sessionId, limit: 500 }, new Set(handoverList.map((h) => h.sessionId)))
      const errorEvents = events.filter((ev) => ev.status === 'error').slice(-10)
      const lines = [
        `# Session Post-Mortem${sessionId ? ` (${sessionId})` : ' (Global)'}`,
        '',
        '## Trace Telemetry',
        `- Events analyzed: ${analysis.totals.events} · Calls: ${analysis.totals.calls}`,
        `- Errors: ${analysis.totals.errors} (errorRate: ${(analysis.totals.errorRate * 100).toFixed(1)}%) · Total tokens: ${analysis.totals.tokens}`,
        '',
        '## Recent Error Events',
        ...(errorEvents.length > 0
          ? errorEvents.map(
              (ev) =>
                `- [${ev.ts}] session=\`${ev.sessionId}\` tool=\`${ev.tool ?? ev.kind}\` (${ev.durationMs}ms): ${(ev.error ?? 'unknown error').slice(0, 180)}`,
            )
          : ['- No errors were recorded in the analysed scope.']),
        '',
        '## Recent Reflections',
        ...(recentReflections.length > 0
          ? recentReflections
              .slice(0, 5)
              .map(
                (r) =>
                  `- **${r.title}** (${r.severity} / ${r.verificationStatus}): ${r.rootCauseHypothesis.slice(0, 160)}`,
              )
          : ['- No earlier reflections.']),
        '',
        '## Post-Mortem Checklist',
        '1. Identify the root cause of the recurring errors or retry loops and give the exact trace IDs.',
        '2. Save the reflection report with `reflection_propose` and evidence from the traces.',
        '3. If the problem is in the procedure, update the matching `SKILL.md` with `skill_create` (new version) and record the finding in `memory_set`.',
      ]
      return {
        messages: [{ role: 'user', content: { type: 'text', text: lines.join('\n') } }],
      }
    },
  )

  if (extra?.goals && extra?.evals) {
    const goals = extra.goals
    const evals = extra.evals
    server.registerPrompt(
      'goal_execution_brief',
      {
        title: 'Live verified goal execution brief',
        description:
          'Verify a persistent goal against live workspace/memory/skill/task/eval state and generate a compact, actionable execution briefing with unmet criteria, context pack, and recommended next step.',
        argsSchema: goalArgs,
      },
      async (args) => {
        let goalId = args.goalId?.trim() || ''
        if (!goalId) {
          const active = await goals.list({ status: 'active', limit: 1 })
          const fallback = active[0] ?? (await goals.list({ limit: 1 }))[0]
          if (!fallback) {
            return {
              messages: [
                {
                  role: 'user',
                  content: {
                    type: 'text',
                    text: '# Goal execution brief\n\nNo goals defined. Use the `goal_create` tool or the **Goals and Verification** tab to define a goal with verifiable criteria.',
                  },
                },
              ],
            }
          }
          goalId = fallback.id
        }
        const brief = await goals.buildResumeBrief(
          goalId,
          { config, memory, skills, tasks, evals },
          { verifyFirst: true, actor: 'mcp-prompt' },
        )
        return {
          messages: [
            {
              role: 'user',
              content: { type: 'text', text: brief.renderedMarkdown },
            },
          ],
        }
      },
    )
  }
}

import { stat } from 'node:fs/promises'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from './config.js'
import { resolveInside, walk } from './lib/fsx.js'
import type { AgentAutopilotService } from './store/agent-autopilot.js'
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
import {
  getGatewayExecutionHistoryEntry,
  getGatewayToolAffinitySummary,
  listGatewayExecutionHistory,
} from './tools/gateway.js'
import type { RegisteredToolCatalogEntry } from './tools/sources.js'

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
    autopilot?: AgentAutopilotService
    getToolCatalog?: () => RegisteredToolCatalogEntry[]
  },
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

  if (extra?.orchestrator) {
    const orchestrator = extra.orchestrator
    server.registerPrompt(
      'orchestrator_briefing',
      {
        title: 'Multi-agent orchestrator coordination briefing',
        description:
          'Generate an authoritative coordination briefing with exclusive ownedPaths leases, read-only boundaries, active shared contracts, and handoff rules for a multi-agent project.',
        argsSchema: z.object({
          projectId: z.string().max(80).optional().describe('Target orchestrator project ID (defaults to latest active project)'),
          agentId: z.string().max(80).optional().describe('Your workstream agentId to highlight owned paths and dependencies'),
        }),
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
                  text: '# Orchestrator Briefing\n\nBrak aktywnych projektów orkiestracji. Utwórz projekt w panelu Orkiestrator Projektów lub sprawdź zasób `agentenv://orchestrator/projects`.',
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
            : ['- Brak opublikowanych kontraktów. Użyj `orchestrator_publish_contract` przed zmianą współdzielonych interfejsów.']),
          '',
          '## Coordination Rules',
          '1. Wywołaj `orchestrator_sync` przed rozpoczęciem edycji, aby powiązać bieżącą sesję ze strumieniem prac.',
          '2. Zapisuj wyłącznie w swoich ścieżkach `ownedPaths` — zapis w cudzej ścieżce zostanie odrzucony przez strażnika runtime.',
          '3. Publikuj kontrakty API/typów przez `orchestrator_publish_contract` i przekazuj gotowe moduły przez `orchestrator_handoff`.',
          '4. Zapisuj kamienie milowe przez `orchestrator_checkpoint_workstream`.',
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
      argsSchema: z.object({
        sessionId: z.string().max(80).optional().describe('Optional sessionId to focus trace analysis on'),
      }),
    },
    async (args) => {
      const sessionId = args.sessionId?.trim() || undefined
      const [events, handoverList, recentReflections] = await Promise.all([
        traces.read({ sessionId, limit: 200 }),
        handovers.list(50),
        extra?.reflections ? extra.reflections.list(sessionId) : Promise.resolve([]),
      ])
      const analysis = await traces.analyze(
        { sessionId, limit: 500 },
        new Set(handoverList.map((h) => h.sessionId)),
      )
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
          : ['- Brak zarejestrowanych błędów w analizowanym zakresie.']),
        '',
        '## Recent Reflections',
        ...(recentReflections.length > 0
          ? recentReflections
              .slice(0, 5)
              .map((r) => `- **${r.title}** (${r.severity} / ${r.verificationStatus}): ${r.rootCauseHypothesis.slice(0, 160)}`)
          : ['- Brak wcześniejszych refleksji.']),
        '',
        '## Post-Mortem Checklist',
        '1. Zidentyfikuj główną przyczynę (root cause) powtarzających się błędów lub pętli ponowień z podaniem konkretnych ID śladów.',
        '2. Zapisz raport refleksji narzędziem `reflection_propose` z dowodami ze śladów.',
        '3. Jeśli problem dotyczy procedury, zaktualizuj odpowiedni `SKILL.md` narzędziem `skill_create` (nowa wersja) i utrwal wniosek w `memory_set`.',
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
        argsSchema: z.object({
          goalId: z.string().max(80).optional().describe('Target goal ID (defaults to highest-priority active goal)'),
        }),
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
                    text: '# Goal Execution Brief\n\nBrak zdefiniowanych celów. Użyj narzędzia `goal_create` lub zakładki **Cele i Weryfikacja**, aby zdefiniować cel z weryfikowalnymi kryteriami.',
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
          messages: [{ role: 'user', content: { type: 'text', text: brief.renderedMarkdown } }],
        }
      },
    )
  }

  if (extra?.autopilot && extra?.getToolCatalog) {
    const autopilot = extra.autopilot
    const getToolCatalog = extra.getToolCatalog
    server.registerPrompt(
      'autopilot_mission',
      {
        title: '1-call All-in-One Autopilot mission brief',
        description:
          'Synthesize a compact <600-token mission packet combining BM25F semantic tool picks, SKILL.md directives, workflows, grounded Memory/KnowledgeVault facts, Orchestrator path leases, Approval warnings, and a ready-to-run tool_dispatch DAG template.',
        argsSchema: z.object({
          task: z.string().min(3).max(1500).describe('Engineering objective or security investigation task'),
          candidate_paths: z
            .string()
            .max(600)
            .optional()
            .describe('Optional comma-separated workspace relative file paths planned for editing'),
          only_read_only: z.enum(['true', 'false']).optional().describe('Restrict recommended tools to read-only probes'),
        }),
      },
      async (args) => {
        const candidatePaths = args.candidate_paths
          ? args.candidate_paths
              .split(',')
              .map((p) => p.trim())
              .filter(Boolean)
              .slice(0, 10)
          : undefined
        const brief = await autopilot.buildMissionBrief(
          {
            task: args.task,
            candidatePaths,
            onlyReadOnly: args.only_read_only === 'true',
            maxTools: 6,
            maxContextTokens: 650,
          },
          getToolCatalog(),
        )
        const lines: string[] = [
          `# Autopilot Mission Brief (${brief.briefId})`,
          `Task: ${brief.task}`,
          `Estimated tokens: ~${brief.estimatedBriefTokens} (replaces ${brief.coldStartCallsReplaced} cold-start calls) · Strategy: \`${brief.executionStrategy.recommendedMode}\``,
          '',
          '## Recommended Tools',
          ...brief.recommendedTools.map(
            (t) =>
              `- \`${t.tool}\` [${t.group}, ${t.annotations.readOnlyHint ? 'read-only' : 'mutating'}, policy=${t.policyAction}]: ${t.title} — \`${t.gatewayDispatchHint}\``,
          ),
          '',
          '## Grounded Knowledge & Skills',
          ...(brief.matchedSkills.length > 0
            ? brief.matchedSkills.map((s) => `- Skill \`${s.slug}\`: ${s.description}`)
            : ['- Brak dopasowanych umiejętności SKILL.md.']),
          ...(brief.groundedKnowledge.length > 0
            ? brief.groundedKnowledge.map((k) => `- [${k.source}:${k.status}] \`${k.key}\`: ${k.excerpt}`)
            : ['- Brak pasujących wpisów w pamięci roboczej / Knowledge Vault.']),
          ...(brief.pathLeaseChecks.length > 0
            ? [
                '',
                '## Path Lease Pre-Check',
                ...brief.pathLeaseChecks.map(
                  (p) => `- \`${p.path}\`: ${p.allowed ? 'ALLOWED' : `BLOCKED (${p.reason ?? 'lease conflict'})`}`,
                ),
              ]
            : []),
          ...(brief.executionStrategy.approvalWarnings.length > 0
            ? [
                '',
                '## Approval Gate Warnings',
                ...brief.executionStrategy.approvalWarnings.map((w) => `- ${w}`),
              ]
            : []),
          '',
          '## Execution Strategy',
          brief.executionStrategy.rationale,
          '',
          '```json',
          JSON.stringify(brief.executionStrategy.gatewayBatchTemplate, null, 2),
          '```',
        ]
        return {
          messages: [{ role: 'user', content: { type: 'text', text: lines.join('\n') } }],
        }
      },
    )

    server.registerPrompt(
      'verify_and_close_mission',
      {
        title: 'Post-task verification & sealing mission closure checklist',
        description:
          'Perform a safe read-only pre-closure check (changed file existence inside workspace, active Orchestrator path-lease boundaries) and emit a ready-to-run mcp_autopilot_verify_and_seal JSON payload to verify & seal the mission into Memory / Knowledge Vault.',
        argsSchema: z.object({
          summary: z.string().min(5).max(2000).describe('Concise summary of verified work completed in this mission'),
          changed_paths: z
            .string()
            .max(1000)
            .optional()
            .describe('Optional comma-separated workspace relative file paths modified during the mission'),
          memory_key: z
            .string()
            .max(120)
            .optional()
            .describe('Optional Memory key under which to seal the verified summary'),
          vault_slug: z
            .string()
            .max(120)
            .optional()
            .describe('Optional Knowledge Vault note slug to seal long-term architectural decisions'),
        }),
      },
      async (args) => {
        const changedPaths = args.changed_paths
          ? args.changed_paths
              .split(',')
              .map((p) => p.trim())
              .filter(Boolean)
              .slice(0, 20)
          : []

        const fileChecks: Array<{ path: string; status: string; bytes?: number }> = []
        for (const relPath of changedPaths) {
          try {
            const abs = resolveInside(config.workspaceDir, relPath)
            const info = await stat(abs)
            fileChecks.push({
              path: relPath,
              status: info.isFile() ? 'EXISTS_FILE' : info.isDirectory() ? 'EXISTS_DIR' : 'EXISTS_OTHER',
              bytes: info.size,
            })
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            fileChecks.push({
              path: relPath,
              status: msg.includes('escapes') || msg.includes('outside') ? 'OUTSIDE_WORKSPACE_BLOCKED' : 'MISSING',
            })
          }
        }

        const leaseNotes: string[] = []
        if (extra?.orchestrator && changedPaths.length > 0) {
          const projects = await extra.orchestrator.listProjects().catch(() => [])
          const activeProjects = projects.filter((p) => p.status === 'active')
          for (const proj of activeProjects) {
            for (const ws of proj.workstreams) {
              if (ws.ownedPaths.length === 0) continue
              const touched = changedPaths.filter((cp) =>
                ws.ownedPaths.some((op) => cp === op || cp.startsWith(op.endsWith('/') ? op : `${op}/`)),
              )
              if (touched.length > 0) {
                leaseNotes.push(
                  `- Project \`${proj.id}\` · workstream \`${ws.agentId}\` (${ws.status}) owns: ${touched.map((p) => `\`${p}\``).join(', ')}`,
                )
              }
            }
          }
        }

        const sealPayload: Record<string, unknown> = {
          summary: args.summary.trim(),
          ...(changedPaths.length > 0 ? { changedPaths } : {}),
          ...(args.memory_key?.trim() ? { memoryKey: args.memory_key.trim() } : {}),
          ...(args.vault_slug?.trim() ? { vaultSlug: args.vault_slug.trim() } : {}),
          runSecurityScan: true,
        }

        const lines: string[] = [
          '# Verify & Close Mission Checklist (Read-Only Pre-Check)',
          '',
          '## Mission Summary',
          args.summary.trim(),
          '',
          '## Changed Paths Verification',
          ...(fileChecks.length > 0
            ? fileChecks.map(
                (f) => `- \`${f.path}\`: **${f.status}**${typeof f.bytes === 'number' ? ` (${f.bytes} B)` : ''}`,
              )
            : ['- Brak jawnej listy zmienionych ścieżek (`changed_paths`).']),
          ...(leaseNotes.length > 0 ? ['', '## Active Orchestrator Lease Overlaps', ...leaseNotes] : []),
          '',
          '## Required Closure Steps',
          '1. Potwierdź brak nieoczekiwanych plików `MISSING` lub `OUTSIDE_WORKSPACE_BLOCKED` powyżej.',
          '2. Uruchom narzędzie `mcp_autopilot_verify_and_seal` (przez `tool_dispatch` lub `code_mode_exec`) z poniższym ładunkiem, aby wykonać skan sekretów i zapieczętować wynik w pamięci / Knowledge Vault.',
          '3. Jeżeli zmieniły się kontrakty API lub architektura, zaktualizuj dokument kontekstu przed zamknięciem sesji.',
          '',
          '## Ready-to-Run `mcp_autopilot_verify_and_seal` Payload',
          '```json',
          JSON.stringify(
            {
              tool: 'mcp_autopilot_verify_and_seal',
              arguments: sealPayload,
            },
            null,
            2,
          ),
          '```',
        ]
        return {
          messages: [{ role: 'user', content: { type: 'text', text: lines.join('\n') } }],
        }
      },
    )
  }

  server.registerPrompt(
    'debug_failed_execution',
    {
      title: 'Diagnose & recover a failed MCP Gateway execution',
      description:
        'Inspects a specific gwx_* gateway execution (or the latest failed run), extracts involved tool input schemas and replay payloads, and generates a structured root-cause & zero-side-effect recovery plan using mcp.validate(), mcp.plan(), and dryRun.',
      argsSchema: z.object({
        execution_id: z
          .string()
          .trim()
          .max(80)
          .optional()
          .describe('Optional gwx_* execution ID from agentenv://gateway/history; omits to inspect the latest failed execution'),
      }),
    },
    async (args) => {
      const requestedId = args.execution_id?.trim()
      const recent = listGatewayExecutionHistory({ limit: 30 })
      const target = requestedId
        ? getGatewayExecutionHistoryEntry(requestedId)
        : (recent.find((entry) => !entry.ok) ?? recent[0] ?? null)

      if (!target) {
        const emptyText = requestedId
          ? `# Debug Failed Execution\n\nNie znaleziono wpisu historii wykonania o identyfikatorze \`${requestedId}\`.\nSprawdź dostępne wykonania w zasobie \`agentenv://gateway/history\`.`
          : '# Debug Failed Execution\n\nBrak zarejestrowanych wykonań bramy w `agentenv://gateway/history`. Uruchom najpierw `tool_dispatch` lub `code_mode_exec`.'
        return {
          messages: [{ role: 'user', content: { type: 'text', text: emptyText } }],
        }
      }

      const catalog = extra?.getToolCatalog?.() ?? []
      const catalogByName = new Map(catalog.map((c) => [c.name, c]))
      const toolSchemaNotes = target.tools.slice(0, 8).map((toolName) => {
        const entry = catalogByName.get(toolName)
        if (!entry) {
          return `- \`${toolName}\`: **nieobecne w bieżącym katalogu** (możliwa blokada profilu lub Token Policy Ceiling)`
        }
        const schema = entry.inputSchema as { required?: unknown; properties?: Record<string, unknown> } | undefined
        const required = Array.isArray(schema?.required)
          ? schema.required.filter((k): k is string => typeof k === 'string')
          : []
        const allowed =
          schema?.properties && typeof schema.properties === 'object'
            ? Object.keys(schema.properties).slice(0, 12)
            : []
        return `- \`${toolName}\`: required=[${required.join(', ') || 'none'}] · allowed=[${allowed.join(', ') || 'any'}]`
      })

      const replayPreview = JSON.stringify(target.replayPayload, null, 2).slice(0, 2_400)
      const lines = [
        '# Debug Failed MCP Gateway Execution',
        '',
        `## Target Execution: \`${target.id}\``,
        `- **Status**: ${target.ok ? 'OK (brak awarii — tryb przeglądu)' : 'FAILED'}`,
        `- **Mode**: \`${target.mode}\` · **Session**: \`${target.sessionId}\` · **Duration**: ${target.durationMs} ms`,
        `- **Timestamp**: ${target.ts}`,
        `- **Calls**: ${target.callsCount} · **Skipped**: ${target.skippedSteps}`,
        `- **Summary**: ${target.summary}`,
        '',
        '## Involved Tool Schemas & Availability',
        ...(toolSchemaNotes.length > 0 ? toolSchemaNotes : ['- Brak zarejestrowanych wywołań narzędzi podrzędnych.']),
        '',
        '## Redacted Replay Payload',
        '```json',
        replayPreview,
        '```',
        '',
        '## Guided Zero-Side-Effect Recovery Plan',
        '1. Zweryfikuj parametry i politykę tokenu za pomocą `code_mode_exec` z `mcp.validate(tool, args)` (pojedyncze narzędzie) lub `mcp.plan(steps)` (cały DAG) — 0 ms, bez efektów ubocznych.',
        '2. Jeżeli błąd wynikał z powtórzonego klucza `idempotencyKey`, sprawdź `agentenv://gateway/idempotency` lub unieważnij klucz przed ponowieniem.',
        '3. Przetestuj poprawiony ładunek z `dryRun: true` w `tool_dispatch`, zanim uruchomisz rzeczywistą mutację.',
        '4. Zwróć zwięzłą przyczynę źródłową (root cause), poprawione argumenty oraz minimalny plan weryfikacji.',
      ]

      return {
        messages: [{ role: 'user', content: { type: 'text', text: lines.join('\n') } }],
      }
    },
  )

  server.registerPrompt(
    'optimize_dag_pipeline',
    {
      title: 'Optimize a multi-step MCP DAG pipeline for speed, tokens & reliability',
      description:
        'Analyzes recent MCP Gateway executions, tool latency/degraded health (agentenv://gateway/affinity), and existing Autopilot recipes to generate a concrete optimization plan using parallel dependsOn fan-out waves, pick output projection, timeoutMs guards, post-step assert checks, and idempotencyKey.',
      argsSchema: z.object({
        goal: z
          .string()
          .trim()
          .max(400)
          .optional()
          .describe('Optional pipeline goal or workflow description to optimize'),
        execution_id: z
          .string()
          .trim()
          .max(80)
          .optional()
          .describe('Optional gwx_* execution ID to optimize as baseline'),
      }),
    },
    async (args) => {
      const recent = listGatewayExecutionHistory({ limit: 15 })
      const baseline = args.execution_id
        ? getGatewayExecutionHistoryEntry(args.execution_id)
        : (recent.find((e) => e.mode === 'batch') ?? recent[0] ?? null)
      const affinity = getGatewayToolAffinitySummary(12)
      const recipes = extra?.autopilot ? await extra.autopilot.listRecipes().catch(() => []) : []

      const slowOrDegraded = [
        ...affinity.degradedTools.map(
          (d) =>
            `- **DEGRADED** \`${d.tool}\`: success=${d.successRatePct}%, avg=${d.avgDurationMs}ms (${d.invocations} wywołań) — zalecane \`timeoutMs\` + \`retry\` / \`onError: "fallback"\``,
        ),
        ...affinity.topTools
          .filter((t) => t.avgDurationMs >= 250 && !affinity.degradedTools.some((d) => d.tool === t.tool))
          .slice(0, 5)
          .map(
            (t) =>
              `- **SLOW** \`${t.tool}\`: avg=${t.avgDurationMs}ms, success=${t.successRatePct}% — kandydat do równoległej fali \`dependsOn\` + \`pick\``,
          ),
      ]

      const recentLines = recent.slice(0, 6).map(
        (e) =>
          `- \`${e.id}\` [${e.mode}] ${e.ok ? 'OK' : 'ERR'} · ${e.durationMs}ms · calls=${e.callsCount} · tools=[${e.tools.slice(0, 4).join(', ')}]`,
      )

      const recipeLines = recipes.slice(0, 5).map(
        (r) => `- \`${r.slug}\` (${r.category}): ${r.title} [${r.steps.length} kroków]`,
      )

      const lines = [
        '# Optimize MCP DAG Pipeline (All-in-One MCP 2.9)',
        '',
        ...(args.goal ? [`## Target Goal`, args.goal, ''] : []),
        '## Baseline Execution',
        ...(baseline
          ? [
              `- **ID**: \`${baseline.id}\` · **Mode**: \`${baseline.mode}\` · **Status**: ${baseline.ok ? 'OK' : 'FAILED'} · **Duration**: ${baseline.durationMs} ms`,
              `- **Tools**: ${baseline.tools.join(', ') || 'brak'}`,
              `- **Summary**: ${baseline.summary}`,
            ]
          : ['- Brak bazowego wykonania — zaprojektuj zoptymalizowany DAG od zera na podstawie celu.']),
        '',
        '## Live Latency & Degraded Tool Telemetry (`agentenv://gateway/affinity`)',
        ...(slowOrDegraded.length > 0
          ? slowOrDegraded
          : ['- Wszystkie monitorowane narzędzia działają w normie (brak zdegradowanych lub wolnych narzędzi).']),
        '',
        '## Recent Gateway Executions',
        ...(recentLines.length > 0 ? recentLines : ['- Brak historii wykonań.']),
        '',
        '## Reusable Autopilot Recipes (`agentenv://autopilot/recipes`)',
        ...(recipeLines.length > 0 ? recipeLines : ['- Brak zapisanych przepisów.']),
        '',
        '## MCP 2.9 Optimization Checklist',
        '1. **Fan-Out / Fan-In Waves**: zastąp sekwencyjne wywołania read-only jawnymi zależnościami `dependsOn` (`parallelReadOnly: true`, do 4 kroków/falę).',
        '2. **Token Compression (`pick` + `saveAs`)**: użyj `pick: ["field.sub"]` aby obciąć zbędny JSON, a pełne wyniki odkładaj w scratchpadzie (`saveAs`).',
        '3. **Self-Verifying Guards (`timeoutMs` + `assert`)**: dodaj `timeoutMs` (100..30000 ms) oraz deklaratywne `assert: { path: "$output.<field>", ... }` dla krytycznych kroków; połącz z `onError: "skip" | "fallback"` oraz `retry`.',
        '4. **Safe Retries (`idempotencyKey`)**: dla mutacji ustaw klucz `idempotencyKey` (15-min deduplikacja).',
        '5. **Zero-Cost Preflight**: zweryfikuj zoptymalizowany graf za pomocą `mcp.plan(steps)` (0 ms) lub `tool_dispatch({ batch, dryRun: true })` przed uruchomieniem.',
      ]

      return {
        messages: [{ role: 'user', content: { type: 'text', text: lines.join('\n') } }],
      }
    },
  )
}

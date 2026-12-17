import { ResourceTemplate } from '@modelcontextprotocol/server'
import type { McpServer } from '@modelcontextprotocol/server'

import type { Config } from './config.js'
import { MANUAL } from './manual.js'
import type { AgentAutopilotService } from './store/agent-autopilot.js'
import type { ArtifactSpillStore } from './store/artifacts.js'
import type { ContextGuardService } from './store/context-guard.js'
import type { EvalStore } from './store/evals.js'
import type { GoalStore } from './store/goals.js'
import type { HandoverStore } from './store/handovers.js'
import type { InferenceProviderStore } from './store/inference.js'
import type { MemoryStore } from './store/memory.js'
import type { OrchestratorStore } from './store/orchestrator.js'
import type { PolicyStore } from './store/policies.js'
import type { PromptStore } from './store/prompts.js'
import type { RagStore } from './store/rag.js'
import type { SecretStore } from './store/secrets.js'
import type { SkillStore } from './store/skills.js'
import type { TaskStore } from './store/tasks.js'
import type { WorkflowStore } from './store/workflows.js'
import { CURSOR_TOOL_LIMIT, MCP_CLIENT_PROFILES, resolveMcpProfileSelection } from './tools/env.js'
import {
  getCodeModeScratchpadSession,
  getCodeModeScratchpadStats,
  getGatewayExecutionTelemetry,
  getGatewayToolAffinitySummary,
  listCodeModeScratchpadSessions,
  listGatewayExecutionHistory,
  listIdempotencyCacheEntries,
} from './tools/gateway.js'
import type { RegisteredToolCatalogEntry } from './tools/sources.js'

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

/** Memory notes, skills, tasks, goals, handovers, orchestrator, policies, profiles, RAG, workflows, providers and prompts are readable by URI. */
export function registerResources(
  server: McpServer,
  config: Config,
  memory: MemoryStore,
  skills: SkillStore,
  extra?: {
    rag?: RagStore
    workflows?: WorkflowStore
    inference?: InferenceProviderStore
    prompts?: PromptStore
    tasks?: TaskStore
    handovers?: HandoverStore
    orchestrator?: OrchestratorStore
    policies?: PolicyStore
    goals?: GoalStore
    evals?: EvalStore
    artifacts?: ArtifactSpillStore
    contextGuard?: ContextGuardService
    autopilot?: AgentAutopilotService
    secrets?: SecretStore
    getToolCatalog?: () => RegisteredToolCatalogEntry[]
  },
): void {
  server.registerResource(
    'manual',
    'agentenv://manual',
    {
      title: 'Environment manual',
      description: 'How memory, skills, file tools and the sandbox work, and how to work in this environment.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: MANUAL }] }),
  )

  server.registerResource(
    'memory-note',
    new ResourceTemplate('agentenv://memory/{key}', {
      list: async () => {
        const records = await memory.list()
        return {
          resources: records.map((record) => ({
            uri: `agentenv://memory/${encodeURIComponent(record.key)}`,
            name: record.key,
            title: record.key,
            description: record.tags.length > 0 ? `tags: ${record.tags.join(', ')}` : undefined,
            mimeType: 'application/json',
          })),
        }
      },
      complete: {
        key: async (value) => {
          const records = await memory.list()
          return records
            .map((record) => record.key)
            .filter((key) => key.toLowerCase().includes(value.toLowerCase()))
            .slice(0, 20)
        },
      },
    }),
    {
      title: 'Memory note',
      description: 'One saved memory note, addressed by its exact key.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const key = decodeURIComponent(first(variables.key))
      const record = await memory.get(key)
      if (!record) throw new Error(`No memory stored under "${key}".`)
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(record, null, 2) }] }
    },
  )

  server.registerResource(
    'skill',
    new ResourceTemplate('agentenv://skills/{name}', {
      list: async () => {
        const all = await skills.list()
        return {
          resources: all.map((skill) => ({
            uri: `agentenv://skills/${encodeURIComponent(skill.slug)}`,
            name: skill.name,
            title: skill.name,
            description: skill.description,
            mimeType: 'text/markdown',
          })),
        }
      },
      complete: {
        name: async (value) => {
          const all = await skills.list()
          return all
            .map((skill) => skill.slug)
            .filter((slug) => slug.includes(value.toLowerCase()))
            .slice(0, 20)
        },
      },
    }),
    {
      title: 'Skill',
      description: 'A saved skill: frontmatter, instructions and the list of its extra files.',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const name = decodeURIComponent(first(variables.name))
      const skill = await skills.read(name)
      if (!skill) throw new Error(`No skill named "${name}".`)
      const files = skill.files.filter((file) => file !== 'SKILL.md')
      const text = [
        `---`,
        `name: ${skill.name}`,
        `description: ${skill.description}`,
        `updated: ${skill.updatedAt}`,
        `---`,
        '',
        skill.instructions,
        '',
        ...(files.length > 0 ? ['## Files', '', ...files.map((file) => `- ${file}`)] : []),
      ].join('\n')
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text }] }
    },
  )

  if (extra?.rag) {
    const rag = extra.rag
    server.registerResource(
      'rag-collections',
      'agentenv://rag/collections',
      {
        title: 'Local RAG knowledge collections',
        description: 'Summary of indexed RAG collections and documents.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const res = await rag.listCollections()
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(res, null, 2) }] }
      },
    )
  }

  if (extra?.workflows) {
    const workflows = extra.workflows
    server.registerResource(
      'workflows-catalog',
      'agentenv://workflows',
      {
        title: 'Saved MCP/AI workflows',
        description: 'All multi-step workflow definitions stored in MCP-AIO.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const list = await workflows.list()
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(list, null, 2) }] }
      },
    )
  }

  if (extra?.inference) {
    const inference = extra.inference
    server.registerResource(
      'ai-providers',
      'agentenv://providers',
      {
        title: 'Configured AI inference providers',
        description: 'Configured inference APIs (public metadata only, never exposing secret keys).',
        mimeType: 'application/json',
      },
      async (uri) => {
        const state = await inference.list()
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(state, null, 2) }] }
      },
    )
  }

  if (extra?.prompts) {
    const prompts = extra.prompts
    server.registerResource(
      'prompt-template',
      new ResourceTemplate('agentenv://prompts/{slug}', {
        list: async () => {
          const all = await prompts.list()
          return {
            resources: all.map((p) => ({
              uri: `agentenv://prompts/${encodeURIComponent(p.slug)}`,
              name: p.slug,
              title: p.title,
              description: p.description,
              mimeType: 'application/json',
            })),
          }
        },
        complete: {
          slug: async (value) => {
            const all = await prompts.list()
            return all
              .map((p) => p.slug)
              .filter((s) => s.includes(value.toLowerCase()))
              .slice(0, 20)
          },
        },
      }),
      {
        title: 'Reusable prompt template',
        description: 'A reusable MCP prompt template and its argument schema.',
        mimeType: 'application/json',
      },
      async (uri, variables) => {
        const slug = decodeURIComponent(first(variables.slug))
        const item = await prompts.get(slug)
        if (!item) throw new Error(`No prompt template named "${slug}".`)
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(item, null, 2) }] }
      },
    )
  }

  if (extra?.tasks) {
    const tasks = extra.tasks
    server.registerResource(
      'tasks-board',
      'agentenv://tasks',
      {
        title: 'Workspace task board',
        description: 'Open, in-progress, and recent workspace tasks with summary counts.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const [counts, items] = await Promise.all([tasks.counts(), tasks.list({ limit: 50 })])
        return {
          contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ counts, tasks: items }, null, 2) }],
        }
      },
    )
  }

  if (extra?.handovers) {
    const handovers = extra.handovers
    server.registerResource(
      'handover-note',
      new ResourceTemplate('agentenv://handovers/{id}', {
        list: async () => {
          const all = await handovers.list(25)
          return {
            resources: all.map((h) => ({
              uri: `agentenv://handovers/${encodeURIComponent(h.id)}`,
              name: h.id,
              title: h.title,
              description: `session: ${h.sessionId} · updated: ${h.updatedAt}`,
              mimeType: 'application/json',
            })),
          }
        },
        complete: {
          id: async (value) => {
            const all = await handovers.list(30)
            return all
              .map((h) => h.id)
              .filter((id) => id.toLowerCase().includes(value.toLowerCase()))
              .slice(0, 20)
          },
        },
      }),
      {
        title: 'Session handover note',
        description: 'Structured session handover (summary, done, next, blockers, files).',
        mimeType: 'application/json',
      },
      async (uri, variables) => {
        const id = decodeURIComponent(first(variables.id))
        const item = await handovers.read(id)
        if (!item) throw new Error(`No handover found with id "${id}".`)
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(item, null, 2) }] }
      },
    )
  }

  if (extra?.orchestrator) {
    const orchestrator = extra.orchestrator
    server.registerResource(
      'orchestrator-projects',
      'agentenv://orchestrator/projects',
      {
        title: 'Multi-agent orchestrator projects & path leases',
        description: 'Active multi-agent project missions, exclusive ownedPaths leases, workstreams, and shared contracts.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const projects = await orchestrator.listProjects()
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify({ count: projects.length, projects }, null, 2),
            },
          ],
        }
      },
    )
  }

  if (extra?.policies) {
    const policies = extra.policies
    server.registerResource(
      'governance-policies',
      'agentenv://governance/policies',
      {
        title: 'Governance policies & Approval Gate status',
        description: 'Active tool policy rules (allow / require_approval / deny) and pending approval count.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const [rules, pending] = await Promise.all([
          policies.listRules(),
          policies.listApprovals({ status: 'pending' }),
        ])
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify(
                {
                  rulesCount: rules.length,
                  pendingApprovalsCount: pending.length,
                  rules,
                  pendingApprovals: pending.slice(0, 20).map((p) => ({
                    id: p.id,
                    sessionId: p.sessionId,
                    tool: p.tool,
                    target: p.target,
                    riskLevel: p.riskLevel,
                    createdAt: p.createdAt,
                  })),
                },
                null,
                2,
              ),
            },
          ],
        }
      },
    )
  }

  if (extra?.goals) {
    const goals = extra.goals
    server.registerResource(
      'goals-board',
      'agentenv://goals',
      {
        title: 'Verifiable goals & progress board',
        description: 'All defined goals with completion %, unmet criteria counts, and next recommended actions.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const [counts, items] = await Promise.all([goals.counts(), goals.list({ limit: 50 })])
        return {
          contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ counts, goals: items }, null, 2) }],
        }
      },
    )

    if (extra.tasks && extra.evals) {
      const verifyDeps = {
        config,
        memory,
        skills,
        tasks: extra.tasks,
        evals: extra.evals,
      }
      server.registerResource(
        'goal-brief',
        new ResourceTemplate('agentenv://goals/{id}', {
          list: async () => {
            const all = await goals.list({ limit: 25 })
            return {
              resources: all.map((g) => ({
                uri: `agentenv://goals/${encodeURIComponent(g.id)}`,
                name: g.id,
                title: g.title,
                description: `${g.status} · ${g.progressPct}% (${g.criteria.filter((c) => c.status === 'passed').length}/${g.criteria.length})`,
                mimeType: 'application/json',
              })),
            }
          },
          complete: {
            id: async (value) => {
              const all = await goals.list({ limit: 50 })
              return all
                .map((g) => g.id)
                .filter((id) => id.toLowerCase().includes(value.toLowerCase()))
                .slice(0, 20)
            },
          },
        }),
        {
          title: 'Live verified goal execution brief',
          description: 'Deterministically verified progress, unmet criteria, relevant memories, skills, tasks, and next action for a goal.',
          mimeType: 'application/json',
        },
        async (uri, variables) => {
          const id = decodeURIComponent(first(variables.id))
          const brief = await goals.buildResumeBrief(id, verifyDeps, { verifyFirst: true, actor: 'mcp-resource' })
          return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(brief, null, 2) }] }
        },
      )
    }
  }

  if (extra?.artifacts) {
    const artifacts = extra.artifacts
    const contextGuard = extra.contextGuard
    server.registerResource(
      'artifacts-board',
      'agentenv://artifacts',
      {
        title: 'Spilled tool output artifacts & Context Guard stats',
        description: 'Immutable SHA-256 artifacts spilled from oversized tool responses plus token savings and loop-breaker telemetry.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const [items, stats, guardStatus] = await Promise.all([
          artifacts.list({ limit: 50 }),
          artifacts.stats(),
          contextGuard ? contextGuard.getStatus() : Promise.resolve(null),
        ])
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify(
                {
                  stats,
                  guard: guardStatus
                    ? { config: guardStatus.config, telemetry: guardStatus.telemetry }
                    : null,
                  artifacts: items,
                },
                null,
                2,
              ),
            },
          ],
        }
      },
    )

    server.registerResource(
      'artifact-content',
      new ResourceTemplate('agentenv://artifacts/{id}', {
        list: async () => {
          const all = await artifacts.list({ limit: 30 })
          return {
            resources: all.map((a) => ({
              uri: `agentenv://artifacts/${encodeURIComponent(a.id)}`,
              name: a.id,
              title: `${a.tool} (${a.totalLines} lines)`,
              description: `${a.totalChars} chars · saved ~${a.savedEstimatedTokens} tokens`,
              mimeType: 'application/json',
            })),
          }
        },
        complete: {
          id: async (value) => {
            const all = await artifacts.list({ limit: 50 })
            return all
              .map((a) => a.id)
              .filter((id) => id.toLowerCase().includes(value.toLowerCase()))
              .slice(0, 20)
          },
        },
      }),
      {
        title: 'Spilled output artifact slice',
        description: 'First 200 lines and metadata of an immutable spilled MCP output artifact. Use artifact_read / artifact_grep for full navigation.',
        mimeType: 'application/json',
      },
      async (uri, variables) => {
        const id = decodeURIComponent(first(variables.id))
        const slice = await artifacts.readLines(id, { offsetLine: 1, limitLines: 200, maxChars: 24_000 })
        if (!slice) throw new Error(`Artifact "${id}" not found.`)
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(slice, null, 2) }] }
      },
    )
  }

  server.registerResource(
    'mcp-profiles',
    'agentenv://profiles',
    {
      title: 'Scoped MCP client tool profiles',
      description: 'Predefined MCP tool profiles (?profile=...) with tool counts, estimated schema tokens/turn, and Cursor ≤40 compatibility.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const profiles = MCP_CLIENT_PROFILES.map((p) => {
        const resolved = resolveMcpProfileSelection({ profile: p.id })
        return {
          ...p,
          toolCount: resolved.toolCount,
          estimatedSchemaTokensPerTurn: resolved.estimatedSchemaTokensPerTurn,
          cursorCompatible: resolved.cursorCompatible,
        }
      })
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify({ cursorToolLimit: CURSOR_TOOL_LIMIT, profiles }, null, 2),
          },
        ],
      }
    },
  )

  if (extra?.autopilot && extra?.getToolCatalog) {
    const autopilot = extra.autopilot
    const getToolCatalog = extra.getToolCatalog
    server.registerResource(
      'autopilot-readiness',
      'agentenv://autopilot/readiness',
      {
        title: 'All-in-One MCP Readiness & Discovery Benchmark',
        description:
          'Live empirical readiness score across 6 pillars: multi-word Recall@5/MRR, Progressive Gateway token savings, MCP 2026 annotations, Code Mode scratchpad telemetry, Autopilot rollback, and docstring clarity.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const report = await autopilot.evaluateAllInOneReadiness(getToolCatalog(), { autoHealTopTools: 0 })
        return {
          contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(report, null, 2) }],
        }
      },
    )

    server.registerResource(
      'autopilot-recipes-index',
      'agentenv://autopilot/recipes',
      {
        title: 'Parameterized Autopilot DAG Recipes',
        description:
          'Built-in and custom reusable multi-tool DAG pipelines with {{inputs.<param>}} templates, when guards, pick projections, and retry/fallback policies.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const recipes = await autopilot.listRecipes()
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify({ count: recipes.length, recipes }, null, 2),
            },
          ],
        }
      },
    )

    server.registerResource(
      'autopilot-recipe-detail',
      new ResourceTemplate('agentenv://autopilot/recipes/{slug}', {
        list: async () => {
          const all = await autopilot.listRecipes()
          return {
            resources: all.map((r) => ({
              uri: `agentenv://autopilot/recipes/${encodeURIComponent(r.slug)}`,
              name: r.slug,
              title: r.title,
              description: `${r.builtin ? 'builtin' : 'custom'} · ${r.steps.length} steps · ${r.description}`,
              mimeType: 'application/json',
            })),
          }
        },
        complete: {
          slug: async (value) => {
            const all = await autopilot.listRecipes()
            return all
              .map((r) => r.slug)
              .filter((slug) => slug.toLowerCase().includes(value.toLowerCase()))
              .slice(0, 20)
          },
        },
      }),
      {
        title: 'Autopilot DAG Recipe Definition',
        description: 'Full parameterized DAG recipe definition (parameters, steps, retry/fallback, pick/when) addressable by slug.',
        mimeType: 'application/json',
      },
      async (uri, variables) => {
        const slug = decodeURIComponent(first(variables.slug))
        const recipe = await autopilot.getRecipe(slug)
        if (!recipe) throw new Error(`No Autopilot DAG recipe found for slug "${slug}".`)
        return {
          contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(recipe, null, 2) }],
        }
      },
    )
  }

  server.registerResource(
    'gateway-telemetry',
    'agentenv://gateway/telemetry',
    {
      title: 'Live Gateway execution telemetry & adaptive tool affinity',
      description:
        'Live runtime metrics for tool_dispatch (topological dependsOn DAG/retry/fallback/rich when/idempotency), Code Mode 2.8 (validate/plan/scratchpad snapshots/memo/schema/recipe/assert), scratchpad byte stats, top invoked tools, degraded tool alerts, and persistent Markov co-occurrence pairs.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const payload = {
        telemetry: getGatewayExecutionTelemetry(),
        scratchpad: getCodeModeScratchpadStats(),
        affinity: getGatewayToolAffinitySummary(12),
      }
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(payload, null, 2) }],
      }
    },
  )

  server.registerResource(
    'gateway-tool-affinity',
    'agentenv://gateway/affinity',
    {
      title: 'Adaptive Tool Affinity, Degraded Tool Health & Markov Co-Occurrence Matrix',
      description:
        'Dedicated live tool health & affinity resource tracking per-tool invocation counts, success rates, average latencies, degradedTools alerts (successRatePct <= 75%), and Markov follow-up transition pairs.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const summary = getGatewayToolAffinitySummary(25)
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(summary, null, 2) }],
      }
    },
  )

  server.registerResource(
    'gateway-history',
    'agentenv://gateway/history',
    {
      title: 'Gateway Execution History & Replay Ledger',
      description:
        'Recent redacted single, batch DAG, and Code Mode 2.7 gateway executions with tool traces, saved scratchpad keys, durations, and replay payloads.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const entries = listGatewayExecutionHistory({ limit: 30 })
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify({ count: entries.length, entries }, null, 2),
          },
        ],
      }
    },
  )

  server.registerResource(
    'gateway-idempotency-cache',
    'agentenv://gateway/idempotency',
    {
      title: 'Active tool_dispatch Idempotency Deduplication Cache',
      description:
        'Live list of active 15-minute idempotencyKey entries stored by tool_dispatch (session, mode, executionId, error flag, and remaining TTL) for safe retry auditing.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const entries = listIdempotencyCacheEntries({ limit: 50 })
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify({ count: entries.length, entries }, null, 2),
          },
        ],
      }
    },
  )

  server.registerResource(
    'gateway-scratchpad-index',
    'agentenv://gateway/scratchpad',
    {
      title: 'Code Mode 0-token session scratchpad index',
      description: 'Active server-side Code Mode scratchpad sessions, key counts, byte usage, and redacted entry previews.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const extraSecrets = extra?.secrets ? await extra.secrets.rawValues().catch(() => []) : []
      const payload = {
        stats: getCodeModeScratchpadStats(),
        sessions: listCodeModeScratchpadSessions(extraSecrets),
      }
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(payload, null, 2) }],
      }
    },
  )

  server.registerResource(
    'gateway-scratchpad-session',
    new ResourceTemplate('agentenv://gateway/scratchpad/{sessionId}', {
      list: async () => {
        const sessions = listCodeModeScratchpadSessions()
        return {
          resources: sessions.map((s) => ({
            uri: `agentenv://gateway/scratchpad/${encodeURIComponent(s.sessionId)}`,
            name: s.sessionId,
            title: `Scratchpad (${s.keyCount} keys · ${s.totalBytes} B)`,
            description: `Updated ${s.updatedAt}`,
            mimeType: 'application/json',
          })),
        }
      },
      complete: {
        sessionId: async (value) => {
          return listCodeModeScratchpadSessions()
            .map((s) => s.sessionId)
            .filter((id) => id.toLowerCase().includes(value.toLowerCase()))
            .slice(0, 20)
        },
      },
    }),
    {
      title: 'Code Mode session scratchpad entries',
      description: 'Redacted entries stored in a specific Code Mode session scratchpad (0 LLM tokens while retained server-side).',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const sid = decodeURIComponent(first(variables.sessionId))
      const extraSecrets = extra?.secrets ? await extra.secrets.rawValues().catch(() => []) : []
      const bucket = getCodeModeScratchpadSession(sid, extraSecrets)
      if (!bucket) throw new Error(`No Code Mode scratchpad entries stored for session "${sid}".`)
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(bucket, null, 2) }],
      }
    },
  )
}

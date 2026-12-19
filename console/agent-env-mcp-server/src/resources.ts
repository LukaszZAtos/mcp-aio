import { ResourceTemplate } from '@modelcontextprotocol/server'
import type { McpServer } from '@modelcontextprotocol/server'

import type { Config } from './config.js'
import {
  configureUntrustedBoundary,
  markUntrustedResourceResult,
  sanitizeResourceMetadataFields,
} from './lib/untrusted.js'
import { MANUAL } from './manual.js'
import { PLAYBOOKS, playbookById, playbookMarkdown, playbooksIndex } from './lib/playbooks.js'
import { buildSetupRecipe } from './lib/setup-recipe.js'
import { shortTokenLabel } from './lib/operator-alerts.js'
import type { ArtifactSpillStore } from './store/artifacts.js'
import type { ContextGuardService } from './store/context-guard.js'
import type { EventStore } from './store/events.js'
import type { TokenBudgetStore } from './store/token-budgets.js'
import type { TokenStore } from './store/tokens.js'
import type { EvalStore } from './store/evals.js'
import type { GoalStore } from './store/goals.js'
import type { HandoverStore } from './store/handovers.js'
import type { InferenceProviderStore } from './store/inference.js'
import type { MemoryStore } from './store/memory.js'
import type { OrchestratorStore } from './store/orchestrator.js'
import type { PolicyStore } from './store/policies.js'
import type { PromptStore } from './store/prompts.js'
import type { RagStore } from './store/rag.js'
import type { ResumeMarker, ResumeStore } from './store/resume.js'
import type { SkillStore } from './store/skills.js'
import type { TaskStore } from './store/tasks.js'
import type { WorkflowStore } from './store/workflows.js'
import { CURSOR_TOOL_LIMIT, MCP_CLIENT_PROFILES, resolveMcpProfileSelection } from './tools/env.js'

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

export type GuardedResourceReadResult = { contents: Array<Record<string, unknown>> }

/** R128: cache hints for `resources/read`; every non-static resource is private and uncached. */
export type ResourceCacheHint = { ttlMs: number; cacheScope: 'public' | 'private' }

export const RESOURCE_CACHE_HINTS: Readonly<Record<string, ResourceCacheHint>> = {
  manual: { ttlMs: 30_000, cacheScope: 'public' },
  setup: { ttlMs: 30_000, cacheScope: 'public' },
  'playbooks-index': { ttlMs: 30_000, cacheScope: 'public' },
  playbook: { ttlMs: 30_000, cacheScope: 'public' },
  'mcp-profiles': { ttlMs: 30_000, cacheScope: 'private' },
}

export const DEFAULT_RESOURCE_CACHE_HINT: ResourceCacheHint = { ttlMs: 0, cacheScope: 'private' }

type GuardedResourceHandler = (
  uri: URL,
  variables?: Record<string, string | string[]>,
  extra?: unknown,
) => Promise<GuardedResourceReadResult>

type ResourceListLike = { resources?: Array<Record<string, unknown>>; [key: string]: unknown }

/**
 * R120: wraps a resource template's list callback so resource names and
 * descriptions are cleaned like any other untrusted text, while URIs and MIME
 * types stay intact.
 */
function wrapTemplateList(template: ResourceTemplate): ResourceTemplate {
  const list = template.listCallback
  if (!list) return template
  const complete: Record<string, unknown> = {}
  for (const variable of template.uriTemplate.variableNames) {
    const callback = template.completeCallback(variable)
    if (callback) complete[variable] = callback
  }
  return new ResourceTemplate(template.uriTemplate.toString(), {
    list: async () => {
      const result = (await (list as unknown as () => Promise<ResourceListLike>)()) as ResourceListLike
      return {
        ...result,
        ...(Array.isArray(result.resources)
          ? { resources: result.resources.map((resource) => sanitizeResourceMetadataFields(resource)) }
          : {}),
      } as never
    },
    ...(Object.keys(complete).length > 0 ? { complete } : {}),
  } as never)
}

/** Register one resource through the shared R110/R120 untrusted-content boundary. */
export function registerGuardedResource(
  server: McpServer,
  name: string,
  target: string | ResourceTemplate,
  metadata: Record<string, unknown>,
  handler: GuardedResourceHandler,
  options?: { trustedMetadata?: boolean },
): void {
  const guardedTarget = typeof target === 'string' ? target : wrapTemplateList(target)
  const wrapped = async (
    uri: URL,
    variables?: Record<string, string | string[]>,
    extra?: unknown,
  ): Promise<GuardedResourceReadResult> => {
    const result = await handler(uri, variables, extra)
    return markUntrustedResourceResult(uri.href, result)
  }
  const register = server.registerResource as unknown as (
    name: string,
    target: string | ResourceTemplate,
    metadata: Record<string, unknown>,
    handler: unknown,
  ) => void
  // R297: static repository metadata is already clean (tested by the resource
  // suite), so it skips the sanitize regex compile on the cold-start path.
  // Dynamic template listings and every other caller still sanitize.
  register.call(server, name, guardedTarget, options?.trustedMetadata ? metadata : sanitizeResourceMetadataFields(metadata), wrapped)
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
    resume?: ResumeStore
    orchestrator?: OrchestratorStore
    policies?: PolicyStore
    goals?: GoalStore
    evals?: EvalStore
    artifacts?: ArtifactSpillStore
    contextGuard?: ContextGuardService
    /** R86: the current caller; artifacts are visible only to their owner or the operator. */
    artifactAccess?: { ownerId?: string | null; operator?: boolean }
    /** R223: operator alert events and per-token budget forecasts for clients without Events. */
    events?: EventStore
    tokens?: TokenStore
    tokenBudgets?: TokenBudgetStore
    alertAccess?: { ownerId?: string | null; operator?: boolean }
  },
): void {
  configureUntrustedBoundary({
    home: config.home,
    provenance: config.untrustedProvenance !== false,
    keyFile: config.untrustedKeyFile,
  })
  type ResourceMetadataLike = {
    title?: string
    description?: string
    mimeType?: string
    [key: string]: unknown
  }
  type ResourceReadResult = GuardedResourceReadResult

  function registerResource(name: string, uri: string, metadata: ResourceMetadataLike, handler: (uri: URL) => Promise<ResourceReadResult>): void
  function registerResource(
    name: string,
    template: ResourceTemplate,
    metadata: ResourceMetadataLike,
    handler: (uri: URL, variables: Record<string, string | string[]>) => Promise<ResourceReadResult>,
  ): void
  function registerResource(
    name: string,
    target: string | ResourceTemplate,
    metadata: ResourceMetadataLike,
    handler:
      | GuardedResourceHandler
      | ((uri: URL, variables: Record<string, string | string[]>) => Promise<ResourceReadResult>),
  ): void {
    const cacheHint = (metadata.cacheHint as ResourceCacheHint | undefined) ?? RESOURCE_CACHE_HINTS[name] ?? DEFAULT_RESOURCE_CACHE_HINT
    registerGuardedResource(
      server,
      name,
      target,
      { ...metadata, cacheHint },
      handler as GuardedResourceHandler,
      { trustedMetadata: true },
    )
  }

  registerResource(
    'manual',
    'agentenv://manual',
    {
      title: 'Environment manual',
      description: 'How memory, skills, file tools and the sandbox work, and how to work in this environment.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: MANUAL }] }),
  )

  registerResource(
    'setup',
    'agentenv://setup',
    {
      title: 'MCP connection setup recipe',
      description:
        'Machine-readable connection recipe: endpoint with profile gateway, OAuth 2.1 metadata, scope mcp:call, resources and next steps. Same contract as /.well-known/mcp-setup.json.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const base = (process.env.APP_URL?.trim() || config.deployUrl).replace(/\/+$/, '')
      const recipe = buildSetupRecipe({ baseUrl: base, version: config.version })
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(recipe, null, 2) }],
      }
    },
  )

  registerResource(
    'playbooks-index',
    'agentenv://playbooks',
    {
      title: 'Agent playbooks (index)',
      description:
        'Short index of the ready macro prompts: id, title, when to use, goal, step count and tool names. Read agentenv://playbooks/<id> for the full playbook.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(playbooksIndex(), null, 2) }],
    }),
  )

  registerResource(
    'playbook',
    new ResourceTemplate('agentenv://playbooks/{id}', {
      list: async () => ({
        resources: PLAYBOOKS.map((playbook) => ({
          uri: `agentenv://playbooks/${encodeURIComponent(playbook.id)}`,
          name: playbook.id,
          title: playbook.title,
          description: playbook.whenToUse,
          mimeType: 'text/markdown',
        })),
      }),
      complete: {
        id: async (value) =>
          PLAYBOOKS.map((playbook) => playbook.id)
            .filter((id) => id.includes(value.toLowerCase()))
            .slice(0, 20),
      },
    }),
    {
      title: 'Agent playbook',
      description:
        'Full macro prompt for one task: goal, ordered steps with tool names, definition of done, pitfalls, tip and tool alternatives.',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const id = decodeURIComponent(first(variables.id))
      const playbook = playbookById(id)
      if (!playbook) {
        throw new Error(
          `No playbook named "${id}". Available: ${PLAYBOOKS.map((item) => item.id).join(', ')}.`,
        )
      }
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: playbookMarkdown(playbook) }] }
    },
  )

  registerResource(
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

  registerResource(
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
    registerResource(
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
    registerResource(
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
    registerResource(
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
    registerResource(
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
    registerResource(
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
    registerResource(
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
    registerResource(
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
    registerResource(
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
    registerResource(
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
      registerResource(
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

  if (extra?.resume && extra.tasks && extra.handovers) {
    const resume = extra.resume
    const tasks = extra.tasks
    const handovers = extra.handovers
    const orchestrator = extra.orchestrator
    registerResource(
      'resume',
      'agentenv://resume',
      {
        title: 'Where you left off',
        description:
          'Read this after a restart or in a new session: the last task plan, the last handover and the active task with their timestamps and session IDs.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const [resumeFile, taskItems, handoverItems, projects] = await Promise.all([
          resume.read(),
          tasks.list({ limit: 1_000_000 }),
          handovers.list(1_000),
          orchestrator ? orchestrator.listProjects() : Promise.resolve([]),
        ])
        const taskSorted = [...taskItems].sort(
          (a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        )
        const handoverSorted = [...handoverItems].sort(
          (a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        )
        const plans = projects
          .flatMap((project) => (project.peerReviews ?? []).map((review) => ({ projectId: project.id, review })))
          .sort(
            (a, b) =>
              b.review.updatedAt.localeCompare(a.review.updatedAt) ||
              b.review.createdAt.localeCompare(a.review.createdAt) ||
              b.review.id.localeCompare(a.review.id),
          )
        const latestPlan = plans[0] ?? null
        const activeTask = taskSorted.find((task) => task.status === 'doing') ?? taskSorted.find((task) => task.status === 'todo') ?? null
        const lastHandover = handoverSorted[0] ?? null
        const marker = resumeFile.lastWorkedOn

        const lastPlan = latestPlan
          ? {
              source: 'orchestrator' as const,
              id: latestPlan.review.id,
              projectId: latestPlan.projectId,
              workstreamId: latestPlan.review.workstreamId,
              title: latestPlan.review.planTitle,
              summary: latestPlan.review.planSummary,
              status: latestPlan.review.status,
              agent: latestPlan.review.authorAgentId,
              sessionId:
                latestPlan.review.authorSessionId ??
                (marker && marker.kind === 'plan' && marker.id === latestPlan.review.id ? marker.sessionId : null),
              createdAt: latestPlan.review.createdAt,
              updatedAt: latestPlan.review.updatedAt,
              planSha256: latestPlan.review.planSha256,
            }
          : activeTask
            ? {
                source: 'task_board' as const,
                id: activeTask.id,
                taskId: activeTask.id,
                title: activeTask.title,
                summary: activeTask.note,
                status: activeTask.status,
                agent: activeTask.agent,
                sessionId: activeTask.sessionId ?? null,
                createdAt: activeTask.createdAt,
                updatedAt: activeTask.updatedAt,
              }
            : null

        let lastWorkedOn = marker
        if (!lastWorkedOn) {
          // Old homes written before the pointer existed: derive it from the
          // newest durable record so the first restart still answers.
          const candidates: Array<{ at: string; marker: ResumeMarker }> = []
          if (latestPlan) {
            candidates.push({
              at: latestPlan.review.updatedAt,
              marker: {
                at: latestPlan.review.updatedAt,
                sessionId: latestPlan.review.authorSessionId ?? 'unknown',
                agent: latestPlan.review.authorAgentId,
                action: 'plan_save',
                kind: 'plan',
                id: latestPlan.review.id,
                title: latestPlan.review.planTitle,
                status: latestPlan.review.status,
              },
            })
          }
          if (lastHandover) {
            candidates.push({
              at: lastHandover.updatedAt,
              marker: {
                at: lastHandover.updatedAt,
                sessionId: lastHandover.sessionId,
                agent: lastHandover.agent,
                action: 'handover_save',
                kind: 'handover',
                id: lastHandover.id,
                title: lastHandover.title,
              },
            })
          }
          if (activeTask) {
            candidates.push({
              at: activeTask.updatedAt,
              marker: {
                at: activeTask.updatedAt,
                sessionId: activeTask.sessionId ?? 'unknown',
                agent: activeTask.agent,
                action: 'task_update',
                kind: 'task',
                id: activeTask.id,
                title: activeTask.title,
                status: activeTask.status,
              },
            })
          }
          candidates.sort((a, b) => b.at.localeCompare(a.at) || b.marker.id.localeCompare(a.marker.id))
          lastWorkedOn = candidates[0]?.marker ?? null
        }

        const snapshot = {
          version: 1,
          lastWorkedOn,
          lastPlan,
          lastHandover,
          activeTask,
        }
        return {
          contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(snapshot, null, 2) }],
        }
      },
    )
  }

  if (extra?.artifacts) {
    const artifacts = extra.artifacts
    const contextGuard = extra.contextGuard
    const access = (): { ownerId?: string | null; operator?: boolean } => ({
      ownerId: extra?.artifactAccess?.ownerId ?? null,
      operator: extra?.artifactAccess?.operator === true,
    })
    registerResource(
      'artifacts-board',
      'agentenv://artifacts',
      {
        title: 'Spilled tool output artifacts & Context Guard stats',
        description: 'Immutable SHA-256 artifacts spilled from oversized tool responses plus token savings and loop-breaker telemetry.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const [items, stats, guardStatus] = await Promise.all([
          artifacts.list({ limit: 50, access: access() }),
          artifacts.stats(access()),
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

    registerResource(
      'artifact-content',
      new ResourceTemplate('agentenv://artifacts/{id}', {
        list: async () => {
          const all = await artifacts.list({ limit: 30, access: access() })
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
            const all = await artifacts.list({ limit: 50, access: access() })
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
        const slice = await artifacts.readLines(id, { offsetLine: 1, limitLines: 200, maxChars: 24_000, access: access() })
        if (!slice) throw new Error(`Artifact "${id}" not found.`)
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(slice, null, 2) }] }
      },
    )
  }

  if (extra?.artifacts) {
    const artifacts = extra.artifacts
    const access = (): { ownerId?: string | null; operator?: boolean } => ({
      ownerId: extra?.artifactAccess?.ownerId ?? null,
      operator: extra?.artifactAccess?.operator === true,
    })
    registerResource(
      'artifact-content-full',
      new ResourceTemplate('agentenv://artifacts/{id}/content', {
        list: async () => {
          const all = await artifacts.list({ limit: 30, access: access() })
          return {
            resources: all.map((a) => ({
              uri: `agentenv://artifacts/${encodeURIComponent(a.id)}/content`,
              name: `${a.id}-content`,
              title: `Complete result of ${a.tool} (${a.totalBytes} bytes)`,
              description: `Complete immutable artifact; sha256:${a.sha256}; ${a.totalBytes} bytes.`,
              mimeType: 'text/plain',
            })),
          }
        },
        complete: {
          id: async (value) => {
            const all = await artifacts.list({ limit: 50, access: access() })
            return all
              .map((a) => a.id)
              .filter((id) => id.toLowerCase().includes(value.toLowerCase()))
              .slice(0, 20)
          },
        },
      }),
      {
        title: 'Complete spilled tool result',
        description:
          'The complete, secret-redacted text of a spilled tool result. The resource_link in the tool result points here; read it with resources/read.',
        mimeType: 'text/plain',
      },
      async (uri, variables) => {
        const id = decodeURIComponent(first(variables.id))
        const full = await artifacts.readFull(id, access())
        if (!full) throw new Error(`Artifact "${id}" not found.`)
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'text/plain',
              text: full.content,
              _meta: { artifactId: full.artifact.id, sha256: full.artifact.sha256, size: full.artifact.totalBytes },
            },
          ],
        }
      },
    )
  }

  // R223 (G4): read-only operator alerts and budget forecasts for clients that
  // do not implement the Events extension. Only an operator (admin) caller or
  // a stdio session without a token sees it; other tokens neither list nor
  // read or subscribe to it.
  if (extra?.events && (extra.alertAccess?.operator === true || !extra.alertAccess?.ownerId)) {
    const eventsStore = extra.events
    const tokensStore = extra.tokens
    const tokenBudgetsStore = extra.tokenBudgets
    registerResource(
      'operator-alerts',
      'agentenv://alerts',
      {
        title: 'Operator alerts and budget forecasts',
        description:
          'Recent per-token budget warning/exceeded and SLO change events plus the current per-token budget forecast at the current burn rate. Read-only and admin-only; subscribe to receive notifications/resources/updated when a new alert is recorded.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const page = await eventsStore.list({
          access: { operator: true },
          since: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
          limit: 50,
          filter: (event) =>
            event.name === 'budget.warning' ||
            event.name === 'budget.exceeded' ||
            event.name === 'slo.warning' ||
            event.name === 'slo.critical',
        })
        const tokenBudgets: Array<Record<string, unknown>> = []
        if (tokensStore && tokenBudgetsStore) {
          for (const row of await tokensStore.listWithBudgets()) {
            let snapshot: unknown = null
            if (row.budget) {
              try {
                snapshot = (await tokenBudgetsStore.inspect(row.record.id, row.budget)).snapshot
              } catch {
                snapshot = null
              }
            }
            tokenBudgets.push({
              tokenRef: shortTokenLabel(row.record.id),
              label: row.record.label,
              role: row.record.role,
              active: row.record.active,
              configured: row.budget !== null,
              budget: row.budget,
              snapshot,
            })
          }
        }
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify(
                {
                  generatedAt: new Date().toISOString(),
                  resource: 'agentenv://alerts',
                  alerts: page.events.map((event) => ({
                    id: event.id,
                    name: event.name,
                    ts: event.ts,
                    description: event.description,
                    data: event.data,
                  })),
                  tokenBudgets,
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

  registerResource(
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
}

import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { byteLimitFromEnv } from '../lib/bounded-read.js'
import { readJsonStateFile } from '../lib/json-store.js'

/** R195: bounded read for the workflows state file (16 MiB by default). */
export const WORKFLOW_STATE_MAX_BYTES_DEFAULT = 16 * 1024 * 1024
import { withLock } from '../lib/lock.js'

export type WorkflowStepKind = 'mcp_tool' | 'ai_prompt' | 'agent_run'

export interface WorkflowStepDefinition {
  id: string
  title: string
  kind: WorkflowStepKind
  toolName?: string | null
  toolArgs?: Record<string, unknown>
  prompt?: string | null
  systemPrompt?: string | null
  providerId?: string | null
  model?: string | null
  allowedToolGroups?: string[]
  skillSlug?: string | null
  maxSteps?: number
  waitForCompletion?: boolean
  continueOnError?: boolean
}

export interface WorkflowDefinition {
  id: string
  name: string
  description: string
  tags: string[]
  steps: WorkflowStepDefinition[]
  author: string
  createdAt: string
  updatedAt: string
}

export interface WorkflowStepOutcome {
  stepId: string
  title: string
  kind: WorkflowStepKind
  status: 'ok' | 'error' | 'skipped'
  output: string
  error: string | null
  durationMs: number
  providerId?: string | null
  model?: string | null
  runId?: string | null
}

export interface WorkflowRunRecord {
  id: string
  workflowId: string
  workflowName: string
  status: 'running' | 'succeeded' | 'failed'
  inputs: Record<string, string>
  stepResults: WorkflowStepOutcome[]
  triggeredBy: string
  startedAt: string
  finishedAt: string | null
  durationMs: number
}

interface WorkflowsFile {
  version: 1
  workflows: WorkflowDefinition[]
  runs: WorkflowRunRecord[]
}

function isWorkflowsFile(value: unknown): value is WorkflowsFile {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<WorkflowsFile>).workflows) &&
    Array.isArray((value as Partial<WorkflowsFile>).runs)
}

const STEP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,48}$/i

export function interpolateTemplate(
  template: string,
  context: {
    inputs: Record<string, string>
    steps: Record<string, { output: string; status: string }>
  },
): string {
  return template.replace(
    /\{\{\s*(inputs|steps)\.([a-zA-Z0-9_-]+)(?:\.(output|status))?\s*\}\}/g,
    (_match, scope, key, field) => {
      if (scope === 'inputs') {
        return context.inputs[key] ?? ''
      }
      const step = context.steps[key]
      if (!step) return ''
      return field === 'status' ? step.status : step.output
    },
  )
}

export function interpolateUnknown(
  value: unknown,
  context: {
    inputs: Record<string, string>
    steps: Record<string, { output: string; status: string }>
  },
): unknown {
  if (typeof value === 'string') return interpolateTemplate(value, context)
  if (Array.isArray(value)) return value.map((item) => interpolateUnknown(item, context))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = interpolateUnknown(v, context)
    }
    return out
  }
  return value
}

function starterWorkflows(): WorkflowDefinition[] {
  const now = new Date().toISOString()
  return [
    {
      id: 'wf_project_audit',
      name: 'Environment and Git repository audit',
      description:
        'Collects the MCP overview, checks the Git status and stores a synthetic audit note in durable memory.',
      tags: ['audit', 'git', 'starter'],
      author: 'system',
      createdAt: now,
      updatedAt: now,
      steps: [
        {
          id: 'overview',
          title: 'Collect the MCP environment overview',
          kind: 'mcp_tool',
          toolName: 'env_overview',
          toolArgs: {},
          continueOnError: false,
        },
        {
          id: 'git_check',
          title: 'Check current Git status',
          kind: 'mcp_tool',
          toolName: 'git_status',
          toolArgs: {},
          continueOnError: true,
        },
        {
          id: 'save_note',
          title: 'Store the report in agent memory',
          kind: 'mcp_tool',
          toolName: 'memory_set',
          toolArgs: {
            key: 'audit/workflow-latest',
            value: 'Cel audytu: {{inputs.focus}}\n\n--- GIT ---\n{{steps.git_check.output}}',
            tags: ['workflow', 'audit'],
          },
          continueOnError: false,
        },
      ],
    },
  ]
}

export class WorkflowStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const read = await readJsonStateFile(this.filePath, {
      store: 'workflows',
      validate: isWorkflowsFile,
      maxBytes: byteLimitFromEnv('AGENT_ENV_WORKFLOW_STATE_MAX_BYTES', WORKFLOW_STATE_MAX_BYTES_DEFAULT),
    })
    if (read.ok && read.missing) {
      await this.writeFile({
        version: 1,
        workflows: starterWorkflows(),
        runs: [],
      })
    }
  }

  private async readFile(): Promise<WorkflowsFile> {
    const read = await readJsonStateFile(this.filePath, {
      store: 'workflows',
      validate: isWorkflowsFile,
      maxBytes: byteLimitFromEnv('AGENT_ENV_WORKFLOW_STATE_MAX_BYTES', WORKFLOW_STATE_MAX_BYTES_DEFAULT),
    })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, workflows: starterWorkflows(), runs: [] }
    const parsed = read.value as WorkflowsFile
    return {
      version: 1,
      workflows: Array.isArray(parsed.workflows) ? parsed.workflows : [],
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
    }
  }

  private async writeFile(data: WorkflowsFile): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(data, null, 2)}\n`)
  }

  async list(): Promise<WorkflowDefinition[]> {
    const data = await this.readFile()
    return [...data.workflows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(id: string): Promise<WorkflowDefinition | null> {
    const data = await this.readFile()
    return data.workflows.find((w) => w.id === id) ?? null
  }

  async listRuns(workflowId?: string, limit = 40): Promise<WorkflowRunRecord[]> {
    const data = await this.readFile()
    const filtered = workflowId ? data.runs.filter((r) => r.workflowId === workflowId) : data.runs
    return filtered.slice(0, Math.min(Math.max(limit, 1), 200))
  }

  async save(input: {
    id?: string
    name: string
    description?: string
    tags?: string[]
    steps: WorkflowStepDefinition[]
    author?: string
  }): Promise<WorkflowDefinition> {
    const name = input.name.trim().slice(0, 120)
    if (!name) throw new Error('A workflow name is required.')
    if (!Array.isArray(input.steps) || input.steps.length === 0) {
      throw new Error('A workflow must contain at least one step.')
    }
    if (input.steps.length > 15) {
      throw new Error('A workflow can have at most 15 steps.')
    }

    const seenIds = new Set<string>()
    const normalizedSteps: WorkflowStepDefinition[] = input.steps.map((s, idx) => {
      const id = (s.id?.trim() || `step_${idx + 1}`).replace(/[^a-zA-Z0-9_-]+/g, '_')
      if (!STEP_ID_RE.test(id)) {
        throw new Error(`Invalid step id "${s.id}".`)
      }
      if (seenIds.has(id)) {
        throw new Error(`Duplikat identyfikatora kroku "${id}".`)
      }
      seenIds.add(id)
      const kind: WorkflowStepKind = s.kind === 'ai_prompt' || s.kind === 'agent_run' ? s.kind : 'mcp_tool'
      if (kind === 'mcp_tool' && !s.toolName?.trim()) {
        throw new Error(`Step "${id}" of type mcp_tool requires a tool name (toolName).`)
      }
      if ((kind === 'ai_prompt' || kind === 'agent_run') && !s.prompt?.trim()) {
        throw new Error(`Step "${id}" of type ${kind} requires a prompt body.`)
      }
      return {
        id,
        title: (s.title?.trim() || id).slice(0, 120),
        kind,
        toolName: kind === 'mcp_tool' ? s.toolName!.trim() : null,
        toolArgs: kind === 'mcp_tool' && s.toolArgs && typeof s.toolArgs === 'object' ? s.toolArgs : {},
        prompt: kind !== 'mcp_tool' ? s.prompt!.trim().slice(0, 16_000) : null,
        systemPrompt: s.systemPrompt?.trim() ? s.systemPrompt.trim().slice(0, 4000) : null,
        providerId: s.providerId?.trim() || null,
        model: s.model?.trim() || null,
        allowedToolGroups: Array.isArray(s.allowedToolGroups) ? s.allowedToolGroups.slice(0, 25) : undefined,
        skillSlug: s.skillSlug?.trim() || null,
        maxSteps: typeof s.maxSteps === 'number' ? Math.min(Math.max(s.maxSteps, 1), 30) : undefined,
        waitForCompletion: s.waitForCompletion !== false,
        continueOnError: Boolean(s.continueOnError),
      }
    })

    return withLock(this.lockDir, 'workflows', async () => {
      const data = await this.readFile()
      const now = new Date().toISOString()
      const id = input.id?.trim() || `wf_${randomBytes(5).toString('hex')}`
      const existingIdx = data.workflows.findIndex((w) => w.id === id)
      const record: WorkflowDefinition = {
        id,
        name,
        description: (input.description ?? '').trim().slice(0, 500),
        tags: (input.tags ?? [])
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 10),
        steps: normalizedSteps,
        author: input.author?.trim() || 'operator',
        createdAt: existingIdx >= 0 ? data.workflows[existingIdx]!.createdAt : now,
        updatedAt: now,
      }
      if (existingIdx >= 0) {
        data.workflows[existingIdx] = record
      } else {
        data.workflows.push(record)
      }
      await this.writeFile(data)
      return record
    })
  }

  async delete(id: string): Promise<boolean> {
    return withLock(this.lockDir, 'workflows', async () => {
      const data = await this.readFile()
      const before = data.workflows.length
      data.workflows = data.workflows.filter((w) => w.id !== id)
      if (data.workflows.length === before) return false
      await this.writeFile(data)
      return true
    })
  }

  async recordRun(run: WorkflowRunRecord): Promise<WorkflowRunRecord> {
    return withLock(this.lockDir, 'workflows', async () => {
      const data = await this.readFile()
      const idx = data.runs.findIndex((r) => r.id === run.id)
      if (idx >= 0) {
        data.runs[idx] = run
      } else {
        data.runs.unshift(run)
      }
      if (data.runs.length > 120) {
        data.runs = data.runs.slice(0, 120)
      }
      await this.writeFile(data)
      return run
    })
  }
}

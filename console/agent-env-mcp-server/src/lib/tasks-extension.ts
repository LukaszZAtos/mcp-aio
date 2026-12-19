/**
 * The Tasks extension for the 2026-07-28 revision (roadmap P5, SEP-2663).
 *
 * A client opts in per request with
 * `_meta.clientCapabilities.extensions["io.modelcontextprotocol/tasks"] = {}`.
 * Only then may a long tool answer with `CreateTaskResult` (`resultType:
 * "task"`); the server advertises the same extension under
 * `capabilities.extensions` and serves `tasks/get`, `tasks/update` and
 * `tasks/cancel` for the records in the durable store.
 *
 * A client without the extension, and every 2025-era request, gets the plain
 * synchronous tool result it always got. `tasks/*` asked without the extension
 * is refused with -32021 and the capability the caller is missing.
 */
import { ProtocolError, type ServerContext, type ServerExtension } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { isModernRequest } from '../irreversible/mrtr.js'
import type { TaskJobRecord, TaskJobStore, TaskJobView } from '../store/task-jobs.js'
import { TASKS_EXTENSION_ID } from './server-identity.js'

export { TASKS_EXTENSION_ID }
export const TASK_POLL_INTERVAL_MS = 500
const MINUTE = 60_000

/**
 * The tools that are really long: a build or a batch may run for minutes, and a
 * deploy or an evaluation writes state on the other side. Everything else stays
 * synchronous, so a fast call never pays for a poll loop.
 */
export const TASK_TOOLS: Readonly<Record<string, { kind: 'build' | 'batch' | 'deploy' | 'eval'; ttlMs: number }>> = {
  // Builds and runs inside the sandbox, and the project test runner.
  sandbox_exec: { kind: 'build', ttlMs: 30 * MINUTE },
  sandbox_run: { kind: 'build', ttlMs: 30 * MINUTE },
  sandbox_vm_eval: { kind: 'build', ttlMs: 30 * MINUTE },
  test_run: { kind: 'build', ttlMs: 30 * MINUTE },
  test_rerun_failed: { kind: 'build', ttlMs: 30 * MINUTE },
  // Batches: a workflow, a swarm, a recorded macro and a scheduled Dojo run.
  workflow_run: { kind: 'batch', ttlMs: 30 * MINUTE },
  swarm_run: { kind: 'batch', ttlMs: 30 * MINUTE },
  macro_tool_execute: { kind: 'batch', ttlMs: 30 * MINUTE },
  dojo_schedule_run_now: { kind: 'batch', ttlMs: 30 * MINUTE },
  // Deploys and evaluations change something outside this home.
  pages_deploy: { kind: 'deploy', ttlMs: 10 * MINUTE },
  app_deploy: { kind: 'deploy', ttlMs: 10 * MINUTE },
  eval_run: { kind: 'eval', ttlMs: 10 * MINUTE },
  eval_compare: { kind: 'eval', ttlMs: 10 * MINUTE },
}

/** The TTL this tool's task gets, or null when the tool stays synchronous. */
export function taskTtlFor(tool: string, now = Date.now()): number | null {
  const entry = TASK_TOOLS[tool]
  if (!entry) return null
  const override = Number.parseInt(process.env.AGENT_ENV_TASK_TTL_MS ?? '', 10)
  if (Number.isFinite(override) && override >= 1) return Math.min(override, 24 * 60 * MINUTE)
  void now
  return entry.ttlMs
}

function envelopeOf(ctx: ServerContext | undefined): Record<string, unknown> | undefined {
  const envelope = ctx?.mcpReq?.envelope
  return envelope && typeof envelope === 'object' ? (envelope as Record<string, unknown>) : undefined
}

/** True only when the client opted in to this extension on this request. */
export function clientSupportsTasks(ctx: ServerContext | undefined): boolean {
  const capabilities = envelopeOf(ctx)?.['io.modelcontextprotocol/clientCapabilities']
  if (!capabilities || typeof capabilities !== 'object') return false
  const extensions = (capabilities as Record<string, unknown>).extensions
  if (!extensions || typeof extensions !== 'object') return false
  const entry = (extensions as Record<string, unknown>)[TASKS_EXTENSION_ID]
  return entry !== undefined && entry !== null && typeof entry === 'object'
}

function missingTaskCapability(): ProtocolError {
  return new ProtocolError(
    -32021,
    `The client did not declare the "${TASKS_EXTENSION_ID}" extension. Add it to _meta.clientCapabilities.extensions.`,
    { requiredCapabilities: { extensions: { [TASKS_EXTENSION_ID]: {} } } },
  )
}

/** The `Task` part of `CreateTaskResult`; `resultType: "task"` marks it. */
export function createTaskResult(record: TaskJobRecord): Record<string, unknown> {
  return {
    resultType: 'task',
    taskId: record.taskId,
    status: record.status,
    ...(record.statusMessage ? { statusMessage: record.statusMessage } : {}),
    createdAt: record.createdAt,
    lastUpdatedAt: record.lastUpdatedAt,
    ttlMs: record.ttlMs,
    pollIntervalMs: record.pollIntervalMs,
  }
}

/** The `tasks/get` answer: a complete result whose shape follows the status. */
export function taskGetResult(record: TaskJobView): Record<string, unknown> {
  const base: Record<string, unknown> = {
    resultType: 'complete',
    taskId: record.taskId,
    status: record.status,
    ...(record.statusMessage ? { statusMessage: record.statusMessage } : {}),
    createdAt: record.createdAt,
    lastUpdatedAt: record.lastUpdatedAt,
    ttlMs: record.ttlMs,
    pollIntervalMs: record.pollIntervalMs,
  }
  if (record.progress !== null) base.progress = record.progress
  if (record.status === 'input_required') {
    base.inputRequests = record.inputRequests ?? {}
    if (record.requestState) base.requestState = record.requestState
  }
  if (record.status === 'completed') base.result = record.result ?? {}
  if (record.status === 'failed') base.error = record.error ?? { code: -32603, message: 'The task failed.' }
  return base
}

const taskIdParams = z.object({ taskId: z.string().min(1).max(200) })
const taskUpdateParams = z.object({
  taskId: z.string().min(1).max(200),
  inputResponses: z.record(z.string(), z.unknown()).optional(),
})

export interface TasksExtensionAccess {
  /** Token that owns the task; null for operator/stdio callers without a token record. */
  tokenId: string | null
  /** Operator session or admin caller: may see and stop any task. */
  operator: boolean
}

export interface TasksExtensionDeps {
  access?: () => TasksExtensionAccess
}

function canAccessTask(record: TaskJobRecord, access: TasksExtensionAccess): boolean {
  if (access.operator) return true
  // A task without a token owner belongs to the operator only; a regular token
  // must not claim it by guessing a task id.
  if (record.tokenId === null) return false
  return access.tokenId !== null && record.tokenId === access.tokenId
}

/**
 * The extension the server passes to `new McpServer(..., { extensions })`.
 *
 * `setup` runs once per server instance: the capability is advertised, and the
 * three methods are registered as custom requests with their own schemas (the
 * SDK's 2025-era task vocabulary has no runtime on the modern era).
 */
export function createTasksExtension(store: TaskJobStore, deps?: TasksExtensionDeps): ServerExtension {
  const accessOf = (): TasksExtensionAccess => deps?.access?.() ?? { tokenId: null, operator: false }
  const notFound = (): ProtocolError => new ProtocolError(-32602, 'Task not found')
  const owned = async (taskId: string): Promise<TaskJobView> => {
    const access = accessOf()
    const record = await store.get(taskId)
    // A foreign task returns the same error as a missing one, so a token cannot
    // probe whether another token owns a task id.
    if (!record || !canAccessTask(record, access)) throw notFound()
    return record
  }
  return {
    id: TASKS_EXTENSION_ID,
    setup(ctx) {
      ctx.capability({})
      const guard = (context: ServerContext): void => {
        if (!isModernRequest(context)) {
          throw new ProtocolError(-32601, 'tasks/* belongs to the 2026-07-28 revision; this request is on the 2025 era.')
        }
        if (!clientSupportsTasks(context)) throw missingTaskCapability()
      }

      ctx.setRequestHandler('tasks/get', { params: taskIdParams }, async (params, context) => {
        guard(context)
        const record = await owned(params.taskId)
        if (record.expired) throw new ProtocolError(-32602, 'Task has expired')
        return taskGetResult(record)
      })

      ctx.setRequestHandler('tasks/update', { params: taskUpdateParams }, async (params, context) => {
        guard(context)
        const current = await owned(params.taskId)
        if (current.expired) throw new ProtocolError(-32602, 'Task has expired')
        // The SDK lifts inputResponses off the params wire object onto
        // context.mcpReq before dispatch; keep params.inputResponses as a
        // fallback for callers that still pass it inside params.
        const inputResponses = context.mcpReq.inputResponses ?? params.inputResponses ?? {}
        const record = await store.answer(params.taskId, inputResponses)
        if (!record) throw notFound()
        if (record.expired) throw new ProtocolError(-32602, 'Task has expired')
        return {}
      })

      ctx.setRequestHandler('tasks/cancel', { params: taskIdParams }, async (params, context) => {
        guard(context)
        const current = await owned(params.taskId)
        if (current.expired) throw new ProtocolError(-32602, 'Task has expired')
        const record = await store.cancel(params.taskId)
        if (!record) throw notFound()
        if (record.expired) throw new ProtocolError(-32602, 'Task has expired')
        return {}
      })
    },
  }
}

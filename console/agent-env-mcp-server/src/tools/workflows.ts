import { randomBytes } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { runInferenceChatTurn } from '../ai/router.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { InferenceProviderStore } from '../store/inference.js'
import {
  interpolateTemplate,
  interpolateUnknown,
  type WorkflowDefinition,
  type WorkflowRunRecord,
  type WorkflowStepOutcome,
  type WorkflowStore,
} from '../store/workflows.js'

export type WorkflowToolInvoker = (
  toolName: string,
  args: Record<string, unknown>,
  meta: { sessionId: string; agent: string },
) => Promise<{ isError: boolean; output: string }>

export async function executeWorkflowDefinition(params: {
  workflow: WorkflowDefinition
  inputs?: Record<string, string>
  triggeredBy: string
  workflows: WorkflowStore
  inference: InferenceProviderStore
  timeoutMs: number
  invokeTool: WorkflowToolInvoker
  onStepProgress?: (snapshot: {
    runId: string
    workflowId: string
    stepIndex: number
    stepId: string
    status: 'running' | 'ok' | 'error' | 'skipped'
  }) => void
  startAgentRun?: (input: {
    title: string
    prompt: string
    providerId?: string | null
    model?: string | null
    allowedToolGroups?: string[]
    skillSlug?: string | null
    maxSteps?: number
    waitForCompletion?: boolean
  }) => Promise<{
    runId: string
    summary: string
    finalOutput?: string
    status: string
  }>
}): Promise<WorkflowRunRecord> {
  const startedAt = new Date().toISOString()
  const startedMs = Date.now()
  const runId = `wfr_${randomBytes(5).toString('hex')}`
  const sessionId = `ses_wf_${runId}`
  const inputs: Record<string, string> = {}
  for (const [k, v] of Object.entries(params.inputs ?? {})) {
    inputs[k] = String(v ?? '')
  }

  const stepContext: Record<string, { output: string; status: string }> = {}
  const stepResults: WorkflowStepOutcome[] = []
  let failed = false

  // Persist initial running state for real-time routing monitor
  await params.workflows.recordRun({
    id: runId,
    workflowId: params.workflow.id,
    workflowName: params.workflow.name,
    status: 'running',
    inputs,
    stepResults: [],
    triggeredBy: params.triggeredBy,
    startedAt,
    finishedAt: null,
    durationMs: 0,
  })

  for (let stepIdx = 0; stepIdx < params.workflow.steps.length; stepIdx += 1) {
    const step = params.workflow.steps[stepIdx]!
    if (failed) {
      stepResults.push({
        stepId: step.id,
        title: step.title,
        kind: step.kind,
        status: 'skipped',
        output: '',
        error: 'Skipped because the previous step failed.',
        durationMs: 0,
      })
      params.onStepProgress?.({
        runId,
        workflowId: params.workflow.id,
        stepIndex: stepIdx,
        stepId: step.id,
        status: 'skipped',
      })
      continue
    }

    const stepStart = Date.now()
    const ctx = { inputs, steps: stepContext }
    params.onStepProgress?.({
      runId,
      workflowId: params.workflow.id,
      stepIndex: stepIdx,
      stepId: step.id,
      status: 'running',
    })

    try {
      if (step.kind === 'mcp_tool') {
        const toolName = step.toolName ?? ''
        if (!toolName) throw new Error('The step definition has no MCP tool name.')
        if (toolName === 'workflow_run') {
          throw new Error('A recursive workflow_run call inside a workflow is blocked.')
        }
        const resolvedArgs = interpolateUnknown(step.toolArgs ?? {}, ctx) as Record<string, unknown>
        const res = await params.invokeTool(toolName, resolvedArgs, {
          sessionId,
          agent: `workflow:${params.workflow.id}`,
        })
        const output = res.output.slice(0, 16_000)
        const outcome: WorkflowStepOutcome = {
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: res.isError ? 'error' : 'ok',
          output,
          error: res.isError ? output.slice(0, 600) : null,
          durationMs: Date.now() - stepStart,
        }
        stepResults.push(outcome)
        stepContext[step.id] = { output, status: outcome.status }
        if (res.isError && !step.continueOnError) failed = true
      } else if (step.kind === 'ai_prompt') {
        const promptText = interpolateTemplate(step.prompt ?? '', ctx)
        const systemText = step.systemPrompt
          ? interpolateTemplate(step.systemPrompt, ctx)
          : 'You are the assistant for an MCP-AIO pipeline step. Answer concretely and briefly.'
        const active = await params.inference.resolveActiveProvider(step.providerId ?? undefined)
        const chosenModel = step.model?.trim() || active.provider.defaultModel
        const turn = await runInferenceChatTurn({
          provider: active.provider,
          apiKey: active.apiKey,
          model: chosenModel,
          systemInstruction: systemText,
          messages: [{ role: 'user', text: promptText }],
          tools: [],
          allowLoopback: params.inference.allowLoopback,
          timeoutMs: params.timeoutMs,
        })
        const output = (turn.text || '').slice(0, 16_000)
        const outcome: WorkflowStepOutcome = {
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: 'ok',
          output,
          error: null,
          durationMs: Date.now() - stepStart,
          providerId: active.provider.id,
          model: chosenModel,
        }
        stepResults.push(outcome)
        stepContext[step.id] = { output, status: 'ok' }
      } else if (step.kind === 'agent_run') {
        if (!params.startAgentRun) {
          throw new Error('The agent_run step is not available in this context.')
        }
        const promptText = interpolateTemplate(step.prompt ?? '', ctx)
        const started = await params.startAgentRun({
          title: `[Workflow: ${params.workflow.name}] ${step.title}`,
          prompt: promptText,
          providerId: step.providerId ?? null,
          model: step.model ?? null,
          allowedToolGroups: step.allowedToolGroups,
          skillSlug: step.skillSlug ?? null,
          maxSteps: step.maxSteps ?? undefined,
          waitForCompletion: step.waitForCompletion !== false,
        })
        const isErr = started.status === 'failed' || started.status === 'timed_out' || started.status === 'cancelled'
        const outputVal = started.finalOutput || started.summary
        const outcome: WorkflowStepOutcome = {
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: isErr ? 'error' : 'ok',
          output: outputVal.slice(0, 16_000),
          error: isErr ? outputVal.slice(0, 600) : null,
          durationMs: Date.now() - stepStart,
          runId: started.runId,
          providerId: step.providerId ?? null,
          model: step.model ?? null,
        }
        stepResults.push(outcome)
        stepContext[step.id] = { output: outputVal, status: outcome.status }
        if (isErr && !step.continueOnError) failed = true
      }
    } catch (err) {
      const msg = describeError(err)
      stepResults.push({
        stepId: step.id,
        title: step.title,
        kind: step.kind,
        status: 'error',
        output: '',
        error: msg,
        durationMs: Date.now() - stepStart,
      })
      stepContext[step.id] = { output: '', status: 'error' }
      if (!step.continueOnError) failed = true
    }

    const latestOutcome = stepResults[stepResults.length - 1]
    await params.workflows.recordRun({
      id: runId,
      workflowId: params.workflow.id,
      workflowName: params.workflow.name,
      status: 'running',
      inputs,
      stepResults: [...stepResults],
      triggeredBy: params.triggeredBy,
      startedAt,
      finishedAt: null,
      durationMs: Date.now() - startedMs,
    })
    if (latestOutcome) {
      params.onStepProgress?.({
        runId,
        workflowId: params.workflow.id,
        stepIndex: stepIdx,
        stepId: step.id,
        status: latestOutcome.status,
      })
    }
  }

  const record: WorkflowRunRecord = {
    id: runId,
    workflowId: params.workflow.id,
    workflowName: params.workflow.name,
    status: failed ? 'failed' : 'succeeded',
    inputs,
    stepResults,
    triggeredBy: params.triggeredBy,
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startedMs,
  }
  await params.workflows.recordRun(record)
  return record
}

const stepSchema = z.object({
  id: z.string().min(1).max(48),
  title: z.string().min(1).max(120),
  kind: z.enum(['mcp_tool', 'ai_prompt', 'agent_run']).default('mcp_tool'),
  toolName: z.string().max(120).optional(),
  toolArgs: z.record(z.string(), z.unknown()).optional(),
  prompt: z.string().max(16_000).optional(),
  systemPrompt: z.string().max(4000).optional(),
  providerId: z.string().max(80).optional(),
  model: z.string().max(160).optional(),
  allowedToolGroups: z.array(z.string().max(40)).max(25).optional(),
  skillSlug: z.string().max(80).optional(),
  maxSteps: z.number().int().min(1).max(30).optional(),
  waitForCompletion: z.boolean().optional(),
  continueOnError: z.boolean().optional(),
})

export function registerWorkflowTools(
  server: McpServer,
  workflows: WorkflowStore,
  inference: InferenceProviderStore,
  timeoutMs: number,
  invokeTool: WorkflowToolInvoker,
  context: { agent: string },
  startAgentRun?: (input: {
    title: string
    prompt: string
    providerId?: string | null
    model?: string | null
    allowedToolGroups?: string[]
    skillSlug?: string | null
    maxSteps?: number
    waitForCompletion?: boolean
  }) => Promise<{
    runId: string
    summary: string
    finalOutput?: string
    status: string
  }>,
): void {
  server.registerTool(
    'workflow_list',
    {
      title: 'List multi-step MCP/AI workflows',
      description:
        'Return all saved multi-step workflows (pipelines combining MCP tools, AI prompts across providers, and agent runs).',
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const items = await workflows.list()
        return okJson({ count: items.length, workflows: items })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'workflow_get',
    {
      title: 'Inspect a workflow definition',
      description: 'Return the full step-by-step definition of a workflow by ID.',
      inputSchema: z.object({
        id: z.string().min(1).max(80),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const wf = await workflows.get(args.id)
        if (!wf) return fail(`Workflow "${args.id}" not found.`)
        return okJson(wf)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'workflow_save',
    {
      title: 'Create or update a multi-step MCP/AI workflow',
      description:
        'Save a reusable pipeline of MCP tool calls and AI prompt steps. Steps can reference previous outputs with {{steps.<stepId>.output}} and runtime inputs with {{inputs.<key>}}.',
      inputSchema: z.object({
        id: z.string().max(80).optional(),
        name: z.string().min(1).max(120),
        description: z.string().max(500).optional(),
        tags: z.array(z.string().max(40)).max(10).optional(),
        steps: z.array(stepSchema).min(1).max(15),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const saved = await workflows.save({
          id: args.id,
          name: args.name,
          description: args.description,
          tags: args.tags,
          steps: args.steps,
          author: context.agent,
        })
        return okJson(saved)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'workflow_run',
    {
      title: 'Execute a saved multi-step workflow',
      description:
        'Run a saved workflow sequentially with optional input variables and record full step-by-step results.',
      inputSchema: z.object({
        id: z.string().min(1).max(80).describe('Workflow ID'),
        inputs: z
          .record(z.string(), z.string())
          .optional()
          .describe('Key-value inputs substituted into {{inputs.<key>}}'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const wf = await workflows.get(args.id)
        if (!wf) return fail(`Workflow "${args.id}" not found.`)
        const outcome = await executeWorkflowDefinition({
          workflow: wf,
          inputs: args.inputs,
          triggeredBy: context.agent,
          workflows,
          inference,
          timeoutMs,
          invokeTool,
          startAgentRun,
        })
        return okJson(outcome)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'workflow_runs',
    {
      title: 'List recent workflow execution runs',
      description: 'Return historical workflow run outcomes and step logs.',
      inputSchema: z.object({
        workflow_id: z.string().max(80).optional(),
        limit: z.number().int().min(1).max(100).default(20),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const runs = await workflows.listRuns(args.workflow_id, args.limit)
        return okJson({ count: runs.length, runs })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'workflow_delete',
    {
      title: 'Delete a saved workflow',
      description: 'Permanently remove a workflow definition by ID.',
      inputSchema: z.object({
        id: z.string().min(1).max(80),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const deleted = await workflows.delete(args.id)
        if (!deleted) return fail(`Workflow "${args.id}" not found.`)
        return okJson({ deleted: true, id: args.id })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )
}

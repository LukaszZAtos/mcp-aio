import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { Config } from '../config.js'
import {
  INSTINCT_ACTION_MAX,
  INSTINCT_ID_PATTERN,
  INSTINCT_PROJECT_PATTERN,
  INSTINCT_SOURCES,
  INSTINCT_TRIGGER_MAX,
  InstinctStore,
} from '../store/instincts.js'
import type { SecretStore } from '../store/secrets.js'

export interface InstinctToolDeps {
  config: Config
  store: InstinctStore
  context: AgentContext
  secrets?: SecretStore
  ownerId?: () => string | null
}

const projectId = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(INSTINCT_PROJECT_PATTERN)
  .describe('Opaque project identifier (letters, digits, dot, underscore, hyphen; up to 64 characters).')

const evidence = z
  .object({
    successes: z.number().int().min(0).max(1_000_000).describe('Completed runs that succeeded.'),
    failures: z.number().int().min(0).max(1_000_000).describe('Completed runs that failed.'),
  })
  .describe('Counts from completed runs. The server computes confidence and status from these counts.')

/**
 * ECC rollout point 4: opt-in project instincts. The master switch and the
 * per-project user consent are both required for a write or a prompt injection.
 * Promotion is computed from evidence with the Wilson lower bound. No handler
 * here makes a network or model call.
 */
export function registerInstinctTools(server: McpServer, deps: InstinctToolDeps): void {
  const owner = (): string | null => deps.ownerId?.() ?? (deps.context as { ownerId?: string | null }).ownerId ?? null
  const masterOn = (): boolean => deps.config.instinctsEnabled === true && deps.store.enabled
  const extraSecrets = async (): Promise<string[]> => deps.secrets?.rawValues().catch(() => [] as string[]) ?? []

  server.registerTool(
    'instinct_save',
    {
      title: 'Save a project-scoped instinct candidate with evidence',
      description:
        'Save or update a small project lesson (trigger, action, source) and its completed-run evidence. When to use: the agent learned a recurring lesson for one project and the user opted that project in. Returns: the stored instinct, deterministic promotion checks and limits. A candidate stays inactive until at least 5 successful runs and a 95% Wilson lower bound above 0.5. Requires AGENT_ENV_INSTINCTS_ENABLED=1 and explicit project opt-in; secrets and personal data are redacted; no network or model call.',
      inputSchema: z.object({
        projectId,
        id: z.string().regex(INSTINCT_ID_PATTERN).optional().describe('Existing instinct id to update.'),
        trigger: z.string().trim().min(1).max(INSTINCT_TRIGGER_MAX).describe('When the instinct should fire; at most 200 characters.'),
        action: z.string().trim().min(1).max(INSTINCT_ACTION_MAX).describe('What the agent should do differently; at most 500 characters.'),
        source: z.enum(INSTINCT_SOURCES).optional().describe('Origin of the lesson: session, eval or manual. Omit when updating an existing instinct to keep its original source.'),
        evidence: evidence.optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!masterOn()) {
          return fail('Instincts are disabled. Set AGENT_ENV_INSTINCTS_ENABLED=1 first.', 'Ask the operator to enable instincts, then opt the project in explicitly.')
        }
        const result = await deps.store.save(
          owner(),
          {
            projectId: args.projectId,
            ...(args.id ? { id: args.id } : {}),
            trigger: args.trigger,
            action: args.action,
            source: args.source,
            ...(args.evidence ? { evidence: args.evidence } : {}),
          },
          await extraSecrets(),
        )
        return okJson({ ok: true, ...result })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'instinct_list',
    {
      title: 'List project-scoped instincts',
      description:
        'List instincts for one project of the current owner with status, confidence and evidence counts. When to use: review what was learned for this project. Returns: project opt-in state, candidates and promoted instincts, limits. Read-only; entries never cross owners or projects.',
      inputSchema: z.object({ projectId }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const review = deps.store.review(owner(), args.projectId)
        return okJson({
          ok: true,
          enabled: masterOn(),
          projectEnabled: masterOn() && review.projectEnabled,
          hooksEnabled: deps.config.instinctHooksEnabled === true,
          instincts: review.instincts,
          limits: review.limits,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'instinct_toggle',
    {
      title: 'Enable or disable instincts for one project',
      description:
        'Record explicit user consent for instincts in one project of the current owner. Disabled is the default; while disabled nothing is saved and no instinct is injected into prompts. Requires AGENT_ENV_INSTINCTS_ENABLED=1. Returns: the new project opt-in state.',
      inputSchema: z.object({ projectId, enabled: z.boolean().describe('true to opt in after explicit user consent; false to disable.') }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!masterOn()) {
          return fail('Instincts are disabled. Set AGENT_ENV_INSTINCTS_ENABLED=1 first.', 'Ask the operator to enable instincts before opting a project in.')
        }
        const result = await deps.store.setProjectEnabled(owner(), args.projectId, args.enabled)
        return okJson({ ok: true, ...result, hooksEnabled: deps.config.instinctHooksEnabled === true })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'instinct_review',
    {
      title: 'Review instinct candidates and promotion evidence',
      description:
        'Review all instincts for one project, or one instinct with its full promotion arithmetic. Promotion depends only on stored evidence: at least 5 successful runs and a 95% Wilson lower bound above 0.5. When to use: check why a candidate is not promoted or which instincts are active. Read-only; never accepts a confidence or status opinion.',
      inputSchema: z.object({ projectId, id: z.string().regex(INSTINCT_ID_PATTERN).optional().describe('Optional instinct id for one detailed promotion review.') }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const review = deps.store.review(owner(), args.projectId, args.id)
        return okJson({
          ok: true,
          ...review,
          enabled: masterOn(),
          projectEnabled: masterOn() && review.projectEnabled,
          hooksEnabled: deps.config.instinctHooksEnabled === true,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'instinct_delete',
    {
      title: 'Delete a project-scoped instinct',
      description:
        'Permanently remove one instinct from its owner and project. The stored file is rewritten without the row. When to use: the user asks to forget a lesson or it is no longer valid. Returns: whether a row was removed.',
      inputSchema: z.object({ projectId, id: z.string().regex(INSTINCT_ID_PATTERN) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await deps.store.delete(owner(), args.projectId, args.id)
        return okJson({ ok: true, id: args.id, removed })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

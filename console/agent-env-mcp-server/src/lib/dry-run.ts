/**
 * R549: universal dry-run for every state-changing tool.
 *
 * A tool with `annotations.readOnlyHint !== true` accepts `{ dryRun: true }`.
 * Tools that already declare their own `dryRun` schema field keep their native
 * dry-run path; every other non-read-only tool is answered by the runtime gate
 * before validation, policy, approval or the handler runs, with a side-effect
 * free plan that says what would execute.
 */
import { createHash } from 'node:crypto'
import { z } from 'zod'

export const DRY_RUN_ARG = 'dryRun'
export const DRY_RUN_FORMAT = 'mcp-aio-dry-run-v1' as const

export interface DryRunAnnotations {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export interface DryRunPreview {
  ok: true
  dryRun: true
  format: typeof DRY_RUN_FORMAT
  tool: string
  executed: false
  wouldExecute: true
  argumentKeys: string[]
  argumentBytes: number
  argumentsDigest: string
  annotations: {
    readOnlyHint: false
    destructiveHint: boolean | null
    idempotentHint: boolean | null
    openWorldHint: boolean | null
  }
  note: string
}

export function toolNeedsDryRun(annotations: DryRunAnnotations | undefined): boolean {
  return annotations?.readOnlyHint !== true
}

export function hasDryRunRequest(args: unknown): boolean {
  return Boolean(
    args &&
      typeof args === 'object' &&
      !Array.isArray(args) &&
      (args as Record<string, unknown>)[DRY_RUN_ARG] === true,
  )
}

export function hasDryRunFalse(args: unknown): boolean {
  return Boolean(
    args &&
      typeof args === 'object' &&
      !Array.isArray(args) &&
      (args as Record<string, unknown>)[DRY_RUN_ARG] === false,
  )
}

/** Removes the dryRun control flag; the argument digest covers only real args. */
export function stripDryRunArg(args: unknown): unknown {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args
  const copy = { ...(args as Record<string, unknown>) }
  delete copy[DRY_RUN_ARG]
  return copy
}

export function buildDryRunPreview(
  tool: string,
  args: unknown,
  annotations: DryRunAnnotations | undefined,
): DryRunPreview {
  const clean = stripDryRunArg(args)
  let serialized = '{}'
  try {
    serialized = JSON.stringify(clean ?? {})
  } catch {
    serialized = '{}'
  }
  const argumentKeys = clean && typeof clean === 'object' && !Array.isArray(clean)
    ? Object.keys(clean as Record<string, unknown>).slice(0, 50)
    : []
  return {
    ok: true,
    dryRun: true,
    format: DRY_RUN_FORMAT,
    tool,
    executed: false,
    wouldExecute: true,
    argumentKeys,
    argumentBytes: Buffer.byteLength(serialized, 'utf8'),
    argumentsDigest: createHash('sha256').update(serialized, 'utf8').digest('hex').slice(0, 16),
    annotations: {
      readOnlyHint: false,
      destructiveHint: typeof annotations?.destructiveHint === 'boolean' ? annotations.destructiveHint : null,
      idempotentHint: typeof annotations?.idempotentHint === 'boolean' ? annotations.idempotentHint : null,
      openWorldHint: typeof annotations?.openWorldHint === 'boolean' ? annotations.openWorldHint : null,
    },
    note: 'Dry run: nothing was executed and no state was changed. Repeat without dryRun to apply.',
  }
}

/** Output schema branch for the generic dry-run preview. */
export function dryRunPreviewSchema() {
  return z
    .object({
      ok: z.literal(true),
      dryRun: z.literal(true),
      format: z.literal(DRY_RUN_FORMAT),
      tool: z.string(),
      executed: z.literal(false),
      wouldExecute: z.literal(true),
      argumentKeys: z.array(z.string()),
      argumentBytes: z.number(),
      argumentsDigest: z.string(),
      annotations: z.object({
        readOnlyHint: z.literal(false),
        destructiveHint: z.boolean().nullable(),
        idempotentHint: z.boolean().nullable(),
        openWorldHint: z.boolean().nullable(),
      }),
      note: z.string(),
    })
    .passthrough()
}

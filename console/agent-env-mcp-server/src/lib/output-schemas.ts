import { z } from 'zod'

/**
 * Structured results for the 2026-07-28 revision (roadmap P3).
 *
 * Twenty tools that an agent calls first now declare an `outputSchema` and
 * return the same object as `structuredContent`. The text block stays exactly
 * what it was: `okJson` serialises the one object it also returns, so the two
 * can never disagree and nothing is JSON-encoded twice.
 *
 * The schemas are the store record types: a field that is always there is
 * marked required (`author: z.string().nullable()` is a required nullable field,
 * not an optional one), and the only optional fields are the ones the stores
 * themselves only sometimes write (`versionCount`, `latestVersion`).
 *
 * `trimNotice` is the second branch of every schema. The context guard turns a
 * result that does not fit the inline budget into one short notice that names
 * the artifact holding the rest; keeping that notice inside the schema means a
 * trimmed result is still valid structured output, and a client can tell a trim
 * from a short answer by reading `trimmed: true`.
 */

const memoryRecord = z.object({
  key: z.string(),
  value: z.string(),
  tags: z.array(z.string()),
  author: z.string().nullable(),
  authors: z.array(z.string()),
  sessionId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  supersededBy: z.string().nullable().describe('Key of the newer contradicting note that superseded this one; null while active.'),
})

const corruptSummary = z.object({
  count: z.number(),
  keys: z.array(z.string()),
  firstSeenAt: z.string().nullable(),
  quarantineDir: z.string().nullable(),
  recover: z.string(),
  byStore: z.record(z.string(), z.number()),
})

const memoryHit = z.object({ key: z.string(), score: z.number() }).passthrough()

const skillMeta = z.object({
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  updatedAt: z.string(),
  files: z.array(z.string()),
  dir: z.string(),
  author: z.string().nullable(),
  authors: z.array(z.string()),
  source: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  // Written by the store only once a snapshot exists, so these two are the only
  // optional fields in the twenty schemas.
  versionCount: z.number().optional(),
  latestVersion: z.string().optional(),
})

const skillRecord = skillMeta.extend({ instructions: z.string() })

const skillVersion = z.object({
  version: z.number(),
  versionId: z.string(),
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  instructions: z.string(),
  author: z.string().nullable(),
  reason: z.string().nullable(),
  reflectionId: z.string().nullable(),
  contentHash: z.string(),
  chars: z.number(),
  createdAt: z.string(),
})

const taskRecord = z
  .object({
    id: z.string(),
    title: z.string(),
    status: z.enum(['todo', 'doing', 'done', 'dropped']),
  })
  .passthrough()

const taskCounts = z.object({
  total: z.number(),
  todo: z.number(),
  doing: z.number(),
  done: z.number(),
  dropped: z.number(),
  open: z.number(),
})

const handoverRecord = z.object({
  id: z.string(),
  sessionId: z.string(),
  agent: z.string(),
  title: z.string(),
  summary: z.string(),
  done: z.array(z.string()),
  next: z.array(z.string()),
  blockers: z.array(z.string()),
  artifacts: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const fileEntry = z.object({
  path: z.string(),
  size: z.number(),
  type: z.enum(['file', 'directory']),
})

const managedProcess = z.object({
  id: z.string(),
  name: z.string(),
  command: z.string(),
  workdir: z.enum(['sandbox', 'workspace']),
  cwd: z.string(),
  pid: z.number().nullable(),
  status: z.enum(['running', 'exited', 'stopped', 'error']),
  exitCode: z.number().nullable(),
  signal: z.string().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  logLinesCount: z.number(),
})

const isolatedCell = z.object({
  id: z.string(),
  name: z.string(),
  profile: z.string(),
  networkPolicy: z.string(),
  executionCount: z.number(),
})

/**
 * What a tool returns when its answer did not fit the inline budget. It is the
 * only shape in which a trimmed result ever arrives: the full payload is in the
 * artifact the notice names, so no client is handed a cut JSON string.
 */
export const trimNotice = z
  .object({
    trimmed: z.literal(true),
    reason: z.string(),
    artifactId: z.string(),
    resourceUri: z.string(),
    totalChars: z.number(),
    inlineBudgetChars: z.number(),
    nextActions: z.object({
      readLines: z.string(),
      search: z.string(),
    }),
  })
  .passthrough()

/**
 * R8d: every read-only tool returns a JSON object (okJson or the trim notice),
 * so this open-object schema is the truthful contract for the read-only tools
 * that do not need a hand-written record shape. It invents no fields; the named
 * optional keys are the envelope keys that can appear on any tool result, and
 * additional properties stay open for the tool's own payload.
 */
export const readOnlyResultSchema = z
  .object({
    ok: z.unknown().optional(),
    count: z.unknown().optional(),
    trimmed: z.literal(true).optional(),
    _untrustedContent: z
      .object({
        dataOnly: z.literal(true),
        source: z.string(),
        hash: z.string(),
      })
      .passthrough()
      .optional(),
  })
  .catchall(z.unknown())
  .describe(
    'Read-only tool result: a JSON object with the tool payload, or the trim notice when the answer exceeded the inline budget.',
  )

/** The tool name -> the fields of its result. One entry per structured tool. */
export const OUTPUT_SHAPES = {
  memory_set: {
    id: z.string().describe('Key of the saved note, or the existing note when duplicate.'),
    record: memoryRecord,
    action: z.enum(['created', 'updated', 'duplicate']).describe('What the save did.'),
    duplicate: z.boolean().describe('True when an existing near-identical note was kept.'),
    duplicateOf: z.string().nullable().describe('Existing note key for a duplicate; otherwise null.'),
    superseded: z.array(z.string()).describe('Older contradicting note keys marked supersededBy this note.'),
    message: z.string().describe('Human-readable summary of what the save did.'),
  },
  memory_get: { record: memoryRecord },
  memory_search: { hits: z.array(memoryHit), total: z.number(), corrupt: corruptSummary },
  memory_list: {
    count: z.number(),
    corrupt: corruptSummary,
    items: z.array(z.object({ key: z.string() }).passthrough()),
  },
  memory_delete: { key: z.string(), deleted: z.boolean() },
  // `skill_create` answers with what the store wrote, not only the record: the
  // caller needs to know whether a new skill appeared and which snapshot landed.
  skill_create: { skill: z.object({ created: z.boolean(), record: skillRecord, version: skillVersion }) },
  skill_read: { skill: skillRecord, file: z.object({ path: z.string(), content: z.string() }).optional() },
  skill_list: { count: z.number(), skills: z.array(skillMeta) },
  skill_delete: { name: z.string(), deleted: z.boolean() },
  task_add: { task: taskRecord },
  task_update: { task: taskRecord, before: taskRecord },
  task_list: { counts: taskCounts, tasks: z.array(taskRecord) },
  task_remove: { id: z.string(), removed: z.boolean() },
  handover_save: { handover: handoverRecord },
  handover_read: { handover: handoverRecord },
  handover_list: { count: z.number(), handovers: z.array(handoverRecord) },
  fs_list: { scope: z.enum(['workspace', 'sandbox']), path: z.string(), count: z.number(), entries: z.array(fileEntry) },
  fs_write: { scope: z.enum(['workspace', 'sandbox']), path: z.string(), bytes: z.number() },
  process_list: { count: z.number(), processes: z.array(managedProcess) },
  sandbox_info: {
    sandboxDir: z.string(),
    shell: z.string(),
    commandTimeoutMs: z.number(),
    maxTimeoutMs: z.number(),
    isolatedCellsCount: z.number(),
    isolatedCells: z.array(isolatedCell),
    fileCount: z.number(),
    files: z.array(fileEntry),
  },
} satisfies Record<string, z.ZodRawShape>

export type StructuredToolName = keyof typeof OUTPUT_SHAPES

/** The names of the twenty tools, in the order the docs list them. */
export const STRUCTURED_TOOLS = Object.keys(OUTPUT_SHAPES) as StructuredToolName[]

/**
 * The `outputSchema` to pass to `registerTool`: the tool's own shape, or the
 * trim notice when the context guard had to shorten the answer.
 */
export function outputSchemaFor(tool: StructuredToolName): z.ZodType {
  return z.object(OUTPUT_SHAPES[tool]).passthrough().or(trimNotice)
}

/** Field names a console can show without importing zod into the browser. */
export function structuredOutputFields(tool: StructuredToolName): string[] {
  return Object.keys(OUTPUT_SHAPES[tool])
}

/** The notice the guard swaps in when a structured result does not fit. */
export function trimNoticeFor(input: {
  tool: string
  artifactId: string
  resourceUri: string
  totalChars: number
  inlineBudgetChars: number
}): z.infer<typeof trimNotice> {
  return {
    trimmed: true,
    reason: `${input.tool} returned more than the inline budget of ${input.inlineBudgetChars} characters; the full answer is in the artifact below.`,
    artifactId: input.artifactId,
    resourceUri: input.resourceUri,
    totalChars: input.totalChars,
    inlineBudgetChars: input.inlineBudgetChars,
    nextActions: {
      readLines: `artifact_read({ artifactId: "${input.artifactId}", offsetLine: 1, limitLines: 120 })`,
      search: `artifact_grep({ artifactId: "${input.artifactId}", pattern: "<text to find>" })`,
    },
  }
}

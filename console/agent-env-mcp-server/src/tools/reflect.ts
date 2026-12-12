import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { GroundedReflectionStore, type ExpectedOutcome } from '../store/grounded-reflections.js'
import type { GraphStore } from '../store/graph.js'

const OUTCOMES = ['success', 'partial', 'failed', 'unknown'] as const

const evidenceSchema = z.object({
  kind: z.enum(['outcome', 'trace']).describe('outcome reads the ledger from `test_run`; trace reads the trace log'),
  id: z.string().max(80).optional().describe('An out_... ledger id or a trc_... trace id'),
  runId: z.string().max(80).optional().describe('A trun_... run id returned by test_run'),
  expectOutcome: z
    .enum(OUTCOMES)
    .optional()
    .describe('Optional: the ledger outcome this claim needs; a mismatch rejects the reflection'),
  note: z.string().max(400).optional(),
})

/**
 * The grounded path. The legacy `reflection_propose` / `reflection_list` pair
 * still serves the console report view; these tools are the ones that refuse an
 * ungrounded lesson, so the names carry the distinction.
 */
export function registerGroundedReflectionTools(
  server: McpServer,
  store: GroundedReflectionStore,
  graph?: GraphStore,
): void {
  server.registerTool(
    'reflection_grounded_save',
    {
      title: 'Save a reflection only if a real record backs it',
      description:
        'Verify a lesson against the stores and store it. Every evidence reference is resolved for real: an `outcome` reference by ledger id or test run id, a `trace` reference by trace id. A reference that does not exist, a claim shorter than 10 characters, a rationale shorter than 20, or an `expectOutcome` that the record does not carry makes the reflection rejected. A rejected reflection is still written, on purpose, and answers `{ ok: true, accepted: false, stored: true, reasons: [...] }`: `ok` means the call stored it, `accepted` means the evidence held up. `stored` is false only when the file could not be written, and that case is an error. Nothing is accepted on its shape alone.',
      inputSchema: z.object({
        kind: z.enum(['lesson', 'failure', 'improvement']).default('lesson'),
        claim: z.string().min(1).max(2000).describe('What was learned, in one or two sentences'),
        rationale: z
          .string()
          .min(1)
          .max(4000)
          .describe('Why the evidence supports the claim; this is what a reader checks first'),
        evidence: z.array(evidenceSchema).min(0).max(10).default([]),
        sessionId: z.string().max(120).optional(),
        agent: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await store.save({
          kind: args.kind,
          claim: args.claim,
          rationale: args.rationale,
          evidence: args.evidence,
          ...(args.sessionId ? { sessionId: args.sessionId } : {}),
          ...(args.agent ? { agent: args.agent } : {}),
        })
        const rejected = result.record.status === 'rejected'
        // One clear shape for a partial result: the write happened, the lesson
        // was refused. `ok` means "the call did what it promises", `accepted`
        // says whether the evidence held up.
        const payload = {
          ok: result.stored,
          accepted: result.stored && !rejected,
          stored: result.stored,
          status: result.record.status,
          reasons: rejected ? result.record.reasons : [],
          file: store.filePath,
          record: result.record,
          ...(result.error ? { storeError: result.error } : {}),
        }
        if (!result.stored) {
          return { ...okJson(payload), isError: true }
        }
        if (rejected) {
          // Stored on purpose: a wrong lesson stays visible with its reasons, so
          // the caller reads a result, not a failure.
          return okJson(payload)
        }
        // A grounded lesson links to what proves it, so the graph can answer
        // "which lessons rest on this run". A graph failure never undoes the save.
        let linkedToGraph = 0
        if (graph) {
          for (const evidence of result.record.resolvedEvidence) {
            if (!evidence.found || !evidence.id) continue
            const isTrace = evidence.kind === 'trace'
            try {
              await graph.addEdge({
                fromKind: 'reflection',
                fromId: result.record.id,
                toKind: isTrace ? 'trace' : 'run',
                toId: isTrace ? evidence.id : (evidence.runId ?? evidence.id),
                relation: isTrace ? 'derived_from_trace' : 'evidences_finding',
                author: args.agent ?? 'operator',
                note: 'reflection evidence',
              })
              linkedToGraph += 1
            } catch {
              // Ignore one failed edge: the reflection is already stored.
            }
          }
        }
        return okJson({ ...payload, linkedToGraph })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'reflection_grounded_list',
    {
      title: 'List grounded and rejected reflections',
      description:
        'Return stored grounded reflections, newest first, with filters by status, kind, session and run id. Rejected entries stay in the list with the reasons they were refused, so a wrong lesson is visible. A damaged line is skipped and counted in `skippedLines`. Reads the file on disk, so it answers after a restart.',
      inputSchema: z.object({
        status: z.enum(['grounded', 'rejected']).optional(),
        kind: z.enum(['lesson', 'failure', 'improvement']).optional(),
        sessionId: z.string().max(120).optional(),
        runId: z.string().max(80).optional().describe('Only reflections that cite this trun_... run'),
        since: z.string().max(40).optional(),
        order: z.enum(['newest', 'oldest']).default('newest'),
        limit: z.number().int().min(1).max(500).default(20),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await store.list(args)
        return okJson({ ...result, count: result.records.length })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'reflection_verify',
    {
      title: 'Re-check a stored reflection against the stores',
      description:
        'Re-resolve the evidence of a stored reflection against the ledger and trace log as they are now, without writing anything. Returns the verdict, every check with its detail, the reasons, and whether the verdict differs from the one stored at save time. Use it before promoting a lesson into a skill.',
      inputSchema: z.object({
        reflectionId: z.string().min(1).max(80).describe('A grf_... id'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await store.get(args.reflectionId)
        if (!record) {
          return fail(`No reflection ${args.reflectionId} in the ledger. Use reflection_grounded_list to see the ids that exist.`)
        }
        const verification = await store.verify(record)
        return okJson({
          reflectionId: record.id,
          claim: record.claim,
          storedStatus: record.status,
          status: verification.status,
          changed: verification.status !== record.status,
          checks: verification.checks,
          reasons: verification.reasons,
          resolvedEvidence: verification.resolvedEvidence,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'reflection_evidence',
    {
      title: 'Show the evidence behind a reflection',
      description:
        'Return the evidence of a stored reflection as it resolved at save time: the store it came from, the id, the verdict or trace status, and a short excerpt of the real record. This is the answer to "what proves this lesson".',
      inputSchema: z.object({
        reflectionId: z.string().min(1).max(80).describe('A grf_... id'),
        refresh: z
          .boolean()
          .default(false)
          .describe('Resolve again against the current stores instead of returning the saved resolution'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await store.get(args.reflectionId)
        if (!record) {
          return fail(`No reflection ${args.reflectionId} in the ledger. Use reflection_grounded_list to see the ids that exist.`)
        }
        const resolved = args.refresh ? (await store.verify(record)).resolvedEvidence : record.resolvedEvidence
        return okJson({
          reflectionId: record.id,
          status: record.status,
          claim: record.claim,
          rationale: record.rationale,
          refreshed: args.refresh,
          evidenceCount: resolved.length,
          resolvedEvidence: resolved,
          reasons: record.reasons,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export type { ExpectedOutcome }

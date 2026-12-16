import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { slugify } from '../lib/fsx.js'
import { mineToolSequences, type MinedPattern } from '../trajectory/mine.js'
import type { CandidateStore, SkillCandidate } from '../store/candidates.js'
import type { EvalStore } from '../store/evals.js'
import type { GoldenRunStore } from '../store/golden.js'
import type { OutcomeStore } from '../store/outcomes.js'
import type { PromotionStore } from '../store/promotions.js'
import { summarizeWindow } from '../store/promotions.js'
import type { SkillGateService } from '../store/skill-gate.js'
import type { SkillStore } from '../store/skills.js'
import type { TraceStore } from '../store/traces.js'
import { TOOL_GROUPS } from './env.js'
import { promotionGate, MAX_RUN_IDS, MIN_RUNS } from './promotion.js'

export interface TrajectoryDeps {
  traces: TraceStore
  candidates: CandidateStore
  skills: SkillStore
  evals: EvalStore
  outcomes: OutcomeStore
  promotions: PromotionStore
  goldenRuns?: GoldenRunStore
  /** R10: a newly activated skill starts as a gate candidate. */
  skillGate?: SkillGateService
}

const TOOL_GROUP = new Map(TOOL_GROUPS.flatMap((entry) => entry.tools.map((tool) => [tool, entry.group] as const)))

function groupsOf(tools: string[]): string[] {
  return [...new Set(tools.map((tool) => TOOL_GROUP.get(tool) ?? 'unknown'))]
}

function titleFor(pattern: MinedPattern): string {
  return `Run ${pattern.tools.map((tool) => `\`${tool}\``).join(' → ')}`
}

/**
 * The SKILL.md body a promotion would write. Steps are numbered and keep the
 * tool names, so a reader can replay the path. Conditions say when the path
 * applies and which tool groups it needs.
 */
function instructionsFor(pattern: MinedPattern, name: string, when: string): string {
  return [
    `# ${name}`,
    '',
    `Mined from ${pattern.support} successful occurrences across ${pattern.sessions.length} session(s).`,
    '',
    '## When to use',
    '',
    when,
    '',
    '## Steps',
    '',
    ...pattern.tools.map((tool, index) => `${index + 1}. Call \`${tool}\`.`),
    '',
    '## Evidence',
    '',
    `Trace ids: ${pattern.traceIds.slice(0, 10).join(', ') || 'none recorded'}`,
    '',
  ].join('\n')
}

function buildCandidate(
  pattern: MinedPattern,
  name: string,
  description: string,
): Omit<SkillCandidate, 'id' | 'at' | 'status' | 'acceptance' | 'rejection'> {
  const when = `Reuse when the work needs these tools in this order: ${pattern.tools.join(' → ')}.`
  return {
    version: 1,
    name,
    slug: slugify(name),
    description,
    instructions: instructionsFor(pattern, name, when),
    steps: pattern.tools.map((tool, index) => ({
      index: index + 1,
      tool,
      note: `Step ${index + 1} of a path that succeeded ${pattern.support} time(s).`,
    })),
    conditions: {
      when,
      toolGroups: groupsOf(pattern.tools),
      ngram: pattern.length,
      minSupport: pattern.support,
    },
    evidence: {
      traceIds: pattern.traceIds,
      runIds: pattern.runIds,
      sessions: pattern.sessions.length,
      support: pattern.support,
    },
  }
}

export function registerTrajectoryTools(server: McpServer, deps: TrajectoryDeps): void {
  const { traces, candidates, skills, evals, outcomes, promotions } = deps

  server.registerTool(
    'trace_mine',
    {
      title: 'Find repeated successful tool paths in the trace log',
      description:
        'Scan the trace log for short tool sequences that happen again and again and only in events that ended `ok`. Returns each pattern with its support, the sessions it spans, the trace ids that prove it and any run ids the traces carry. Nothing is invented: a pattern that occurs once is not returned, and events with an error are skipped and counted.',
      inputSchema: z.object({
        minLength: z.number().int().min(2).max(8).default(3),
        maxLength: z.number().int().min(2).max(10).default(5),
        minSupport: z.number().int().min(2).max(50).default(2),
        limit: z.number().int().min(1).max(100).default(20),
        sessionId: z.string().max(120).optional(),
        groupBy: z
          .enum(['timeline', 'session'])
          .default('timeline')
          .describe(
            'timeline walks the whole log in time order, which is the only stream where a path repeats when each API call gets its own session id; session keeps a path inside one session',
          ),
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
        const events = await traces.read({
          limit: 5000,
          ...(args.sessionId ? { sessionId: args.sessionId } : {}),
        })
        const result = mineToolSequences(events, {
          minLength: args.minLength,
          maxLength: args.maxLength,
          minSupport: args.minSupport,
          limit: args.limit,
          groupBy: args.groupBy,
        })
        return okJson({
          ok: true,
          patterns: result.patterns,
          scannedEvents: result.scannedEvents,
          scannedSessions: result.scannedSessions,
          skippedErrors: result.skippedErrors,
          ...(result.patterns.length === 0
            ? {
                next: 'No repeatable paths: run the tools in the same order at least twice (minSupport), then call trace_mine again.',
              }
            : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_candidate',
    {
      title: 'Turn a repeated trajectory into a skill candidate with its evidence',
      description:
        'Look the tool sequence up in the trace log again, count how often it really succeeded, and write a candidate: name, description, numbered steps, when to use it, the tool groups it needs, the SKILL.md body and the trace ids behind it. A sequence that is not in the log, or that succeeded fewer times than `minSupport`, is refused with `insufficient_evidence`; no candidate is stored without proof.',
      inputSchema: z.object({
        tools: z.array(z.string().min(1).max(80)).min(2).max(8).describe('The tool sequence, in order'),
        name: z.string().min(3).max(160).optional(),
        description: z.string().min(5).max(500).optional(),
        minSupport: z.number().int().min(2).max(50).default(2),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const events = await traces.read({ limit: 5000 })
        const mined = mineToolSequences(events, {
          minLength: args.tools.length,
          maxLength: args.tools.length,
          minSupport: 1,
          limit: 500,
          groupBy: 'timeline',
        })
        const key = args.tools.join('>')
        const pattern = mined.patterns.find((entry) => entry.key === key)
        if (!pattern) {
          return fail(
            `insufficient_evidence: the sequence ${key} does not occur in the trace log; run it first, then mine it`,
          )
        }
        if (pattern.support < args.minSupport) {
          return fail(
            `insufficient_evidence: the sequence ${key} succeeded ${pattern.support} time(s), ${args.minSupport} required`,
          )
        }

        const name = args.name ?? titleFor(pattern)
        const description =
          args.description ?? `Reusable path: ${pattern.tools.join(' → ')} (${pattern.support} successful occurrences).`
        const built = buildCandidate(pattern, name, description)
        const stored = await candidates.append(built)
        return okJson({
          ok: true,
          candidateId: stored.candidate.id,
          stored: stored.stored,
          file: candidates.filePath,
          candidate: stored.candidate,
          ...(stored.error ? { storeError: stored.error } : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_candidate_list',
    {
      title: 'List skill candidates with the decision each one got',
      description:
        'Read the stored candidates, newest diagnostic first, with the status of each (`pending`, `accepted` or `rejected`), the reasons a candidate was refused, the version it was accepted as, and the counters. A torn line is skipped and counted in `skippedLines`. Reads the file, so it answers after a restart.',
      inputSchema: z.object({
        status: z.enum(['pending', 'accepted', 'rejected']).optional(),
        slug: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).default(20),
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
        const result = await candidates.list(args)
        return okJson({ ...result, count: result.candidates.length })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_candidate_accept',
    {
      title: 'Activate a skill candidate through the promotion gate',
      description:
        'Write the candidate as a skill version, then run the same gate as `skill_promote`: a passing eval, at least 5 runs with a known verdict resolved in the outcome ledger, and a Wilson lower bound above zero. The first version of a new skill has nothing to replace, so only that bound rule applies. A refusal is stored on the candidate and in the promotion ledger with its reason (`no_evaluation`, `insufficient_runs`, `low_confidence`, `evidence_not_found`) and returned as an error; the gate is never skipped.',
      inputSchema: z.object({
        candidateId: z.string().min(1).max(80),
        runIds: z.array(z.string().min(1).max(80)).max(MAX_RUN_IDS).default([]),
        baselineRunIds: z.array(z.string().min(1).max(80)).max(MAX_RUN_IDS).default([]),
        evalRunId: z.string().max(80).optional(),
        minRuns: z.number().int().min(MIN_RUNS).max(50).default(MIN_RUNS),
        author: z.string().max(80).optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const candidate = await candidates.get(args.candidateId)
        if (!candidate) {
          return fail(`No candidate ${args.candidateId}. Use skill_candidate first.`)
        }
        if (candidate.status === 'accepted') {
          return fail(`Candidate ${candidate.id} was already accepted as "${candidate.name}".`)
        }

        const existing = await skills.read(candidate.name)
        const savedSkill = await skills.save({
          name: candidate.name,
          description: candidate.description,
          instructions: candidate.instructions,
          overwrite: true,
          author: args.author ?? 'skill_candidate_accept',
          reason: `Candidate ${candidate.id} from ${candidate.evidence.traceIds.length} traces`,
        })
        if (deps.skillGate && !existing) {
          await deps.skillGate.registerCandidate(savedSkill.record.name, savedSkill.record.slug)
        }
        const versions = await skills.listVersions(candidate.name)
        const versionId = versions[0]?.versionId
        if (!versionId) {
          return fail(`Skill "${candidate.name}" was written but has no version to gate.`)
        }

        const gate = await promotionGate(
          {
            skills,
            evals,
            outcomes,
            promotions,
            ...(deps.goldenRuns ? { goldenRuns: deps.goldenRuns } : {}),
          },
          {
            skillName: candidate.name,
            versionId,
            runIds: args.runIds,
            baselineRunIds: args.baselineRunIds,
            ...(args.evalRunId ? { evalRunId: args.evalRunId } : {}),
            minRuns: args.minRuns,
            author: args.author ?? 'skill_candidate_accept',
            allowFirstActivation: !existing,
            allowActiveVersion: true,
          },
        )

        const reasons = (gate.payload.reasons as string[] | undefined) ?? []
        const updated = await candidates.append({
          ...candidate,
          status: gate.accepted ? 'accepted' : 'rejected',
          acceptance: gate.accepted
            ? {
                at: new Date().toISOString(),
                decisionId: String((gate.payload.decision as { id?: string } | undefined)?.id ?? ''),
                activatedVersionId: String(gate.payload.activatedVersionId ?? ''),
                reasons,
                window: gate.payload.window,
              }
            : null,
          rejection: gate.accepted ? candidate.rejection : { at: new Date().toISOString(), reasons },
        })

        return gate.accepted
          ? okJson({
              ok: true,
              candidate: updated.candidate,
              gate: gate.payload,
              gateStored: updated.stored,
            })
          : {
              ...okJson({
                ok: false,
                candidate: updated.candidate,
                gate: gate.payload,
                gateStored: updated.stored,
              }),
              isError: true,
            }
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_usage',
    {
      title: 'Count how often a skill ran and with what result, from the ledger',
      description:
        'Read the outcome ledger entries that name a skill (`source: "skill"` with `evidence.skillSlug`, optionally `skillVersion` and `runId`), and return the calls, the wins, the losses, the runs with no verdict, the success rate with its Wilson lower bound, the split by version and the recent entries. Numbers come from records that exist; nothing is inferred from a claim. A torn ledger line is skipped and counted.',
      inputSchema: z.object({
        skillName: z.string().max(200).optional(),
        slug: z.string().max(200).optional(),
        since: z.string().max(40).optional(),
        limit: z.number().int().min(1).max(200).default(20),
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
        let slug = args.slug ?? null
        if (!slug && args.skillName) {
          const skill = await skills.read(args.skillName)
          if (!skill) return fail(`No skill named "${args.skillName}".`)
          slug = skill.slug
        }

        const { records, skippedLines } = await outcomes.query({
          source: 'skill',
          limit: 500,
          ...(args.since ? { since: args.since } : {}),
        })
        const relevant = records.filter((record) => {
          const evidence = record.evidence as Record<string, unknown>
          if (slug && evidence.skillSlug !== slug) return false
          return typeof evidence.skillSlug === 'string'
        })
        const window = summarizeWindow(relevant.map((record) => record.outcome))
        const byVersion = new Map<string, number>()
        for (const record of relevant) {
          const version = String((record.evidence as Record<string, unknown>).skillVersion ?? 'unversioned')
          byVersion.set(version, (byVersion.get(version) ?? 0) + 1)
        }
        const recent = [...relevant]
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, args.limit)
          .map((record) => ({
            at: record.at,
            outcome: record.outcome,
            runId: (record.evidence as Record<string, unknown>).runId ?? null,
            skillSlug: (record.evidence as Record<string, unknown>).skillSlug,
            skillVersion: (record.evidence as Record<string, unknown>).skillVersion ?? null,
            project: record.evidence.project ?? null,
            recordId: record.id,
          }))

        const candidateSummary = await candidates.list({
          limit: 1,
          ...(slug ? { slug } : {}),
        })
        return okJson({
          slug,
          calls: relevant.length,
          runs: window.runs,
          wins: window.wins,
          losses: window.losses,
          unknown: window.unknown,
          successRate: window.runs > 0 ? window.wins / window.runs : null,
          lowerBound: window.lowerBound,
          byVersion: Object.fromEntries([...byVersion.entries()].sort(([a], [b]) => a.localeCompare(b))),
          recent,
          candidates: candidateSummary.byStatus,
          skippedLines,
          ledgerFile: outcomes.filePath,
          candidateFile: candidates.filePath,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

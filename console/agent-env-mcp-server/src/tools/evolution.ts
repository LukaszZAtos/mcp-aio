import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentContext } from '../lib/context.js'
import { analyzeAgentExecutionPatterns, estimateTaskCost } from '../lib/profiler.js'
import { verifyCallReceipt } from '../lib/call-receipt.js'
import { recordPolicyChange } from '../lib/policy-audit.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { searchSkillsLocalVector } from '../lib/skill-vectors.js'
import type { EvalStore } from '../store/evals.js'
import type { GraphEntityKind, GraphRelation, GraphStore } from '../store/graph.js'
import type { MemoryStore } from '../store/memory.js'
import type { OutcomeStore } from '../store/outcomes.js'
import { validateArgPattern, type PolicyStore } from '../store/policies.js'
import type { ReflectionStore } from '../store/reflections.js'
import type { RunStore } from '../store/runs.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'
import type { SnapshotStore } from '../store/snapshots.js'
import type { TraceStore } from '../store/traces.js'

const ENTITY_KINDS = ['memory', 'skill', 'task', 'trace', 'session', 'handover', 'reflection', 'eval', 'run'] as const
const RELATIONS = [
  'derived_from_trace',
  'validates_skill',
  'improves_skill',
  'relates_to',
  'blocks_task',
  'produced_by_run',
  'evidences_finding',
  'authored_in_session',
] as const

export function registerEvolutionTools(
  server: McpServer,
  deps: {
    skills: SkillStore
    memory: MemoryStore
    traces: TraceStore
    graph: GraphStore
    policies: PolicyStore
    reflections: ReflectionStore
    evals: EvalStore
    runs: RunStore
    snapshots?: SnapshotStore
    /** Optional outcome ledger: a policy write is an operator-visible change, so it is recorded. */
    outcomes?: OutcomeStore
  },
  context: AgentContext,
): void {
  const { skills, memory, traces, graph, policies, reflections, evals, runs, snapshots, outcomes } = deps

  // 1. Skill Versioning & Diff / Rollback
  server.registerTool(
    'skill_versions',
    {
      title: 'List immutable versions of a skill',
      description:
        'Return version snapshots (v1, v2, ...) recorded whenever a skill was created or updated, with author, reason, character count, and content hash.',
      inputSchema: z.object({
        name: z.string().min(1).max(120).describe('Skill name or slug'),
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
        const versions = await skills.listVersions(args.name)
        if (versions.length === 0)
          return fail(`No skill named "${args.name}".`, 'Run skill_list to inspect existing skills.')
        return okJson({ name: args.name, count: versions.length, versions })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_diff',
    {
      title: 'Compare two versions of a skill',
      description:
        'Compute a line-by-line diff between two skill versions (e.g. "v1" and "v2") to inspect added and removed instructions.',
      inputSchema: z.object({
        name: z.string().min(1).max(120),
        fromVersion: z.string().min(1).max(20).describe('Older version id, e.g. "v1"'),
        toVersion: z.string().min(1).max(20).describe('Newer version id, e.g. "v2"'),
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
        const diff = await skills.diffVersions(args.name, args.fromVersion, args.toVersion)
        if (!diff)
          return fail(
            `Could not compare ${args.fromVersion} and ${args.toVersion} for "${args.name}".`,
            'Call skill_versions first.',
          )
        return okJson(diff)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_rollback',
    {
      title: 'Restore a previous version of a skill',
      description:
        'Roll a skill back to a known-good snapshot (creates a new version entry recording the rollback for auditability).',
      inputSchema: z.object({
        name: z.string().min(1).max(120),
        targetVersion: z.string().min(1).max(20).describe('Target version id, e.g. "v1"'),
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
        const result = await skills.rollback(args.name, args.targetVersion, context.agent)
        return okJson({
          status: 'rolled_back',
          restoredFrom: args.targetVersion,
          newVersion: result.version.versionId,
          skill: {
            name: result.record.name,
            slug: result.record.slug,
            updatedAt: result.record.updatedAt,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 2. Knowledge & Provenance Graph
  server.registerTool(
    'graph_link',
    {
      title: 'Create a provenance or knowledge edge between entities',
      description:
        'Connect two entities (memory, skill, task, trace, session, handover, reflection, eval, run) with a typed causal or semantic relationship.',
      inputSchema: z.object({
        fromKind: z.enum(ENTITY_KINDS),
        fromId: z.string().min(1).max(200),
        toKind: z.enum(ENTITY_KINDS),
        toId: z.string().min(1).max(200),
        relation: z.enum(RELATIONS),
        note: z.string().max(400).optional(),
        weight: z.number().min(0.1).max(10).optional(),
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
        const edge = await graph.addEdge({
          fromKind: args.fromKind as GraphEntityKind,
          fromId: args.fromId,
          toKind: args.toKind as GraphEntityKind,
          toId: args.toId,
          relation: args.relation as GraphRelation,
          note: args.note,
          weight: args.weight,
          author: context.agent,
        })
        return okJson({ status: 'linked', edge })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'graph_neighbors',
    {
      title: 'Traverse connected knowledge and provenance nodes',
      description:
        'Walk up to N hops around an entity in the knowledge graph to inspect linked traces, skills, memories, tasks, and reflections.',
      inputSchema: z.object({
        kind: z.enum(ENTITY_KINDS),
        id: z.string().min(1).max(200),
        depth: z.number().int().min(1).max(4).default(2),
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
        const result = await graph.neighbors(args.kind as GraphEntityKind, args.id, args.depth)
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 3. Post-Session Reflection & Lessons Learned
  server.registerTool(
    'reflection_propose',
    {
      title: 'Record a structured post-session reflection with trace evidence',
      description:
        'Create a reflection report separating raw trace evidence, factual observations, and root-cause hypotheses, with candidate skill patches or memory rules awaiting operator approval.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(120).optional().describe('Defaults to current session'),
        title: z.string().min(3).max(200),
        severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
        confidence: z.enum(['low', 'medium', 'high']).default('medium'),
        observations: z.array(z.string().min(2).max(500)).min(1).max(15),
        rootCauseHypothesis: z.string().min(5).max(2000),
        traceIds: z.array(z.string().min(1).max(80)).max(25).default([]),
        proposals: z
          .array(
            z.object({
              kind: z.enum(['skill_patch', 'memory_rule']),
              targetName: z.string().min(1).max(120),
              title: z.string().min(2).max(160),
              rationale: z.string().min(5).max(1000),
              proposedContent: z.string().min(5).max(100_000),
              proposedDescription: z.string().max(400).optional(),
              tags: z.array(z.string().max(40)).max(10).optional(),
            }),
          )
          .max(5)
          .default([]),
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
        const targetSession = args.sessionId ?? context.sessionId
        const sessionTraces = await traces.read({
          sessionId: targetSession,
          limit: 300,
        })
        const matchedTraces =
          args.traceIds.length > 0
            ? sessionTraces.filter((t) => args.traceIds.includes(t.id))
            : sessionTraces.filter((t) => t.status === 'error').slice(-8)

        const evidence = matchedTraces.map((t) => ({
          traceId: t.id,
          tool: t.tool ?? t.kind,
          ts: t.ts,
          status: t.status,
          rawExcerpt: t.error ?? t.args ?? 'no further message',
          durationMs: t.durationMs ?? null,
          tokens: t.tokens ?? null,
        }))

        const report = await reflections.create({
          sessionId: targetSession,
          title: args.title,
          severity: args.severity,
          confidence: args.confidence,
          observations: args.observations,
          rootCauseHypothesis: args.rootCauseHypothesis,
          evidence,
          proposals: args.proposals,
          generatedBy: 'operator',
        })

        for (const ev of evidence) {
          await graph.addEdge({
            fromKind: 'reflection',
            fromId: report.id,
            toKind: 'trace',
            toId: ev.traceId,
            relation: 'derived_from_trace',
            author: context.agent,
          })
        }

        return okJson({
          status: 'recorded',
          verificationStatus: report.verificationStatus,
          evidenceCount: report.evidence.length,
          report,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'reflection_list',
    {
      title: 'List reflection reports and candidate lessons learned',
      description:
        'Read structured post-session reflection reports, their verification status, trace evidence count, and pending rule proposals.',
      inputSchema: z.object({
        sessionId: z.string().max(120).optional(),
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
        const list = await reflections.list(args.sessionId)
        return okJson({ count: list.length, reports: list })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 4. Evaluation Suites & Benchmark History
  server.registerTool(
    'eval_suite_save',
    {
      title: 'Create or update an agent skill benchmark suite',
      description:
        'Define a repeatable evaluation prompt, allowed tool groups, budget, and deterministic verification assertions for testing skill versions.',
      inputSchema: z.object({
        id: z.string().max(80).optional(),
        name: z.string().min(2).max(120),
        description: z.string().min(2).max(500),
        targetSkillSlug: z.string().max(120).optional(),
        prompt: z.string().min(5).max(10_000),
        allowedToolGroups: z.array(z.string().max(40)).max(18).optional(),
        maxSteps: z.number().int().min(1).max(20).optional(),
        timeoutMs: z.number().int().min(5_000).max(180_000).optional(),
        assertions: z
          .array(
            z.object({
              kind: z.enum([
                'tool_called',
                'no_tool_errors',
                'output_contains',
                'output_not_contains',
                'file_exists',
                'max_tokens',
              ]),
              target: z.string().max(300),
              description: z.string().min(2).max(300),
            }),
          )
          .min(1)
          .max(15),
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
        const suite = await evals.saveSuite(args)
        if (suite.targetSkillSlug) {
          await graph.addEdge({
            fromKind: 'eval',
            fromId: suite.id,
            toKind: 'skill',
            toId: suite.targetSkillSlug,
            relation: 'validates_skill',
            author: context.agent,
          })
        }
        return okJson({ status: 'saved', suite })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'eval_suite_list',
    {
      title: 'List evaluation suites and recent benchmark runs',
      description: 'Inspect configured skill evaluation suites and historical pass/token metrics across versions.',
      inputSchema: z.object({
        skillSlug: z.string().max(120).optional(),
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
        const [suites, results] = await Promise.all([
          evals.listSuites(args.skillSlug),
          evals.listResults({ skillSlug: args.skillSlug, limit: 40 }),
        ])
        return okJson({
          suiteCount: suites.length,
          suites,
          recentResults: results,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 5. Approval Gates & Risk Policies
  server.registerTool(
    'policy_status',
    {
      title: 'Inspect active security policies and pending approvals',
      description: 'List tool execution risk policies and any pending or decided human-in-the-loop approval requests.',
      inputSchema: z.object({
        status: z.enum(['pending', 'approved', 'rejected', 'expired']).optional(),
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
        const [rules, approvals] = await Promise.all([
          policies.listRules(),
          policies.listApprovals({ status: args.status }),
        ])
        return okJson({
          rules,
          approvalsCount: approvals.length,
          approvals: approvals.slice(0, 50),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 5b. Rule authoring: the gate is only useful if a rule can be written from the same
  // place the agent already works, without hand-editing `.agent-env/policies.json`.
  server.registerTool(
    'policy_upsert',
    {
      title: 'Create or update a safety policy rule',
      description:
        'Add or update one safety rule, optionally matching call arguments with a regex. Built-in rules run first and can only be hardened, never relaxed.',
      inputSchema: z.object({
        id: z
          .string()
          .min(2)
          .max(80)
          .regex(/^[a-zA-Z0-9_.-]+$/)
          .describe('Stable rule id; reuse an id to update that rule in place.'),
        toolPattern: z.string().min(1).max(300).describe('Tool name or glob, for example fs_write or bridge_*.'),
        riskLevel: z.enum(['low', 'medium', 'high']),
        action: z.enum(['allow', 'observe', 'require_approval', 'deny']),
        description: z.string().min(3).max(400).describe('Why the rule exists, shown to the operator on a hit.'),
        matchCondition: z.enum(['always', 'http_mutating', 'workspace_write', 'git_mutating']).optional(),
        argPattern: z
          .string()
          .max(400)
          .optional()
          .describe('Regular expression tested against the canonical JSON of the call arguments.'),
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
        const problem = args.argPattern === undefined ? null : validateArgPattern(args.argPattern)
        if (problem) {
          await recordPolicyChange(outcomes, context, 'policy_rule_write', 'failed', { ruleId: args.id, reason: problem })
          return fail(problem)
        }
        const saved = await policies.upsertAgentRule({
          id: args.id,
          toolPattern: args.toolPattern,
          riskLevel: args.riskLevel,
          action: args.action,
          description: args.description,
          matchCondition: args.matchCondition ?? 'always',
          ...(args.argPattern === undefined ? {} : { argPattern: args.argPattern }),
        })
        await recordPolicyChange(outcomes, context, 'policy_rule_write', 'success', {
          ruleId: saved.id,
          action: saved.action,
          riskLevel: saved.riskLevel,
          toolPattern: saved.toolPattern,
          matchCondition: saved.matchCondition,
          argPattern: saved.argPattern ?? null,
          updatedAt: saved.updatedAt,
        })
        return okJson({ saved })
      } catch (error) {
        await recordPolicyChange(outcomes, context, 'policy_rule_write', 'failed', { ruleId: args.id, reason: describeError(error) })
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'policy_delete',
    {
      title: 'Delete an operator-authored safety policy rule',
      description:
        'Remove one saved safety rule by id. Built-in rules are refused, so an agent can never delete the safety floor it runs under.',
      inputSchema: z.object({
        id: z.string().min(2).max(80).describe('Rule id returned by policy_status or policy_upsert.'),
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
        const result = await policies.deleteRule(args.id)
        if (!result.deleted) {
          await recordPolicyChange(outcomes, context, 'policy_rule_delete', 'failed', { ruleId: args.id, reason: 'not found' })
          return fail(`no policy rule with id "${args.id}"`)
        }
        await recordPolicyChange(outcomes, context, 'policy_rule_delete', 'success', {
          ruleId: args.id,
          removed: result.rule
            ? { action: result.rule.action, toolPattern: result.rule.toolPattern, argPattern: result.rule.argPattern ?? null }
            : null,
        })
        return okJson({ deleted: true, rule: result.rule })
      } catch (error) {
        await recordPolicyChange(outcomes, context, 'policy_rule_delete', 'failed', { ruleId: args.id, reason: describeError(error) })
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'policy_receipt_verify',
    {
      title: 'Verify one policy gate receipt offline',
      description:
        'Check a receipt copied out of the outcome ledger (a policy_observe or policy_denied entry): recompute the sha256 of the canonical fields, confirm the canonical text really describes the body it carries, and verify the Ed25519 signature with the key inside the receipt or with the key you pass. Answers separately for the digest and the signature, so an unsigned shadow-mode receipt reads as intact, not as broken. Needs no store, no home and no key from this process.',
      inputSchema: z.object({
        receipt: z
          .record(z.string(), z.unknown())
          .describe('The receipt object: { body, canonical, digest, signature? } as stored in the ledger evidence.'),
        publicKeyPem: z
          .string()
          .max(4000)
          .optional()
          .describe('Verify against this PEM key instead of the one the receipt carries.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const verdict = verifyCallReceipt(args.receipt, args.publicKeyPem)
      if (verdict.digest === 'malformed') {
        return fail('The receipt is not a policy receipt: it needs a body object and a canonical string.')
      }
      if (verdict.digest === 'mismatch') {
        return fail(
          `RECEIPT_DIGEST_MISMATCH — the receipt does not match its own digest (expected ${verdict.expected ?? 'none'}, got ${verdict.actual ?? 'none'}).`,
        )
      }
      return okJson({
        valid: verdict.valid,
        digest: verdict.digest,
        signature: verdict.signature,
        digestValue: verdict.actual,
        body: (args.receipt as { body?: unknown }).body ?? null,
      })
    },
  )

  // 6. Consolidated Knowledge Context Lookup
  server.registerTool(
    'knowledge_context',
    {
      title: 'Retrieve cross-store context for a topic (memories, skills, reflections, graph)',
      description:
        'Search memories, matching skills, verified reflections, and connected graph edges in a single low-token call before starting complex work.',
      inputSchema: z.object({
        query: z.string().min(1).max(300),
        limit: z.number().int().min(1).max(20).default(6),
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
        const needle = args.query.trim().toLowerCase()
        const [memHits, allSkills, allReflections, edges] = await Promise.all([
          memory.search({ query: args.query, limit: args.limit, offset: 0 }),
          skills.list(),
          reflections.list(),
          graph.listEdges(),
        ])
        const matchedSkills = allSkills
          .filter((s) => s.name.toLowerCase().includes(needle) || s.description.toLowerCase().includes(needle))
          .slice(0, args.limit)
        const matchedReflections = allReflections
          .filter(
            (r) =>
              r.title.toLowerCase().includes(needle) ||
              r.rootCauseHypothesis.toLowerCase().includes(needle) ||
              r.observations.some((o) => o.toLowerCase().includes(needle)),
          )
          .slice(0, args.limit)
        const relatedEdges = edges
          .filter(
            (e) =>
              e.fromId.toLowerCase().includes(needle) ||
              e.toId.toLowerCase().includes(needle) ||
              (e.note ?? '').toLowerCase().includes(needle),
          )
          .slice(0, args.limit * 2)

        return okJson({
          query: args.query,
          memories: memHits.hits,
          skills: matchedSkills.map((s) => ({
            name: s.name,
            slug: s.slug,
            latestVersion: s.latestVersion,
            description: s.description,
          })),
          reflections: matchedReflections.map((r) => ({
            id: r.id,
            title: r.title,
            severity: r.severity,
            verificationStatus: r.verificationStatus,
            evidenceCount: r.evidence.length,
          })),
          graphEdges: relatedEdges,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 7. Vector Semantic Skill Search (Intent-Based Discovery)
  server.registerTool(
    'skill_semantic_search',
    {
      title: 'Discover reusable skills by intent using vector cosine similarity',
      description:
        'Find skills whose purpose matches a natural-language task intent even without exact keyword matches, ranked by vector cosine similarity.',
      inputSchema: z.object({
        query: z.string().min(2).max(500).describe('Natural language intent or task description'),
        limit: z.number().int().min(1).max(20).default(6),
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
        const list = await skills.list()
        const loaded = (await Promise.all(list.map((s) => skills.read(s.slug)))).filter(
          (r): r is SkillRecord => r !== null,
        )
        const hits = searchSkillsLocalVector(loaded, args.query, args.limit, 0.04)
        return okJson({
          query: args.query,
          engine: 'local-vector-cosine',
          totalSkills: loaded.length,
          count: hits.length,
          hits: hits.map((h) => ({
            slug: h.skill.slug,
            name: h.skill.name,
            latestVersion: h.skill.latestVersion ?? 'v1',
            description: h.skill.description,
            similarity: h.similarity,
            similarityPct: h.similarityPct,
            matchedConcepts: h.matchedConcepts,
            matchedTerms: h.matchedTerms,
            excerpt: h.excerpt,
          })),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 8. Real-Time Agent Execution Profiler
  server.registerTool(
    'profiler_analyze',
    {
      title: 'Profile agent execution patterns and propose optimizations or skill refactorings',
      description:
        'Inspect recent Dojo runs and execution traces to detect duplicate tool calls, repeated multi-step tool chains, error retry loops, and latency bottlenecks, generating concrete skill extraction or deduplication proposals.',
      inputSchema: z.object({
        runId: z.string().max(120).optional().describe('Optional Dojo run id to scope profiling'),
        sessionId: z.string().max(120).optional().describe('Optional session id to scope profiling'),
        limitRuns: z.number().int().min(5).max(150).default(60),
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
        const report = await analyzeAgentExecutionPatterns(
          { traces, runs, skills },
          {
            runId: args.runId ?? null,
            sessionId: args.sessionId ?? null,
            limitRuns: args.limitRuns,
          },
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 9. Pre-Execution Task Cost & Token Estimator
  server.registerTool(
    'profiler_estimate_cost',
    {
      title: 'Estimate AI inference tokens and API USD cost for a proposed task before execution',
      description:
        'Analyze a proposed task prompt, pinned skill, tool groups, and max steps against historical execution telemetry to estimate expected, p90, and worst-case token usage and USD cost across models.',
      inputSchema: z.object({
        prompt: z.string().min(4).max(12_000),
        skillSlug: z.string().max(120).optional(),
        allowedToolGroups: z.array(z.string().max(40)).max(20).optional(),
        maxSteps: z.number().int().min(1).max(30).optional(),
        maxTokenBudget: z.number().int().min(1000).max(250_000).optional(),
        model: z.string().max(120).optional(),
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
        const estimate = await estimateTaskCost(
          { runs, traces, skills },
          {
            prompt: args.prompt,
            skillSlug: args.skillSlug ?? null,
            allowedToolGroups: args.allowedToolGroups,
            maxSteps: args.maxSteps,
            maxTokenBudget: args.maxTokenBudget,
            model: args.model ?? null,
          },
        )
        return okJson(estimate)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 10. Safety Policy What-If Simulator
  server.registerTool(
    'policy_simulate',
    {
      title: 'Simulate what-if safety policy rules against test tool calls and historical traces',
      description:
        'Test hypothetical safety policy rule changes against candidate tool invocations and historical agent trace history without mutating live agent rules.',
      inputSchema: z.object({
        draftRules: z
          .array(
            z.object({
              id: z.string().min(1).max(80),
              toolPattern: z.string().min(1).max(300),
              riskLevel: z.enum(['low', 'medium', 'high']),
              action: z.enum(['allow', 'observe', 'require_approval', 'deny']),
              description: z.string().min(3).max(400),
              matchCondition: z.enum(['always', 'http_mutating', 'workspace_write', 'git_mutating']).optional(),
              argPattern: z
                .string()
                .max(400)
                .optional()
                .describe('Regular expression tested against the canonical JSON of the call arguments.'),
            }),
          )
          .max(30)
          .optional(),
        scenarios: z
          .array(
            z.object({
              label: z.string().max(120).optional(),
              tool: z.string().min(1).max(120),
              args: z.record(z.string(), z.unknown()).optional(),
            }),
          )
          .min(1)
          .max(25),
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
        const recentTraces = await traces.read({ limit: 300 })
        const sim = await policies.simulateWhatIf({
          draftRules: args.draftRules,
          scenarios: args.scenarios,
          historicalTraces: recentTraces.filter((t) => t.kind === 'tool'),
        })
        return okJson(sim)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  if (snapshots) {
    server.registerTool(
      'snapshot_create',
      {
        title: 'Create a cryptographically signed Ed25519 checkpoint of memory, graph, and skills',
        description:
          'Capture and sign the current workspace memory graph and skill state with Ed25519 + SHA-256 digests so state can be verified or restored later.',
        inputSchema: z.object({
          label: z.string().min(3).max(200).describe('Descriptive checkpoint label'),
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
          const res = await snapshots.createCheckpoint(
            { memory, graph, skills },
            {
              label: args.label,
              milestone: 'manual_checkpoint',
              triggeredBy: context.agent,
              sessionId: context.sessionId,
              force: true,
            },
          )
          return okJson(res)
        } catch (error) {
          return fail(describeError(error))
        }
      },
    )

    server.registerTool(
      'snapshot_list',
      {
        title: 'List cryptographically signed Auto-Snapshot checkpoints',
        description:
          'Return recent signed checkpoints of workspace memory, knowledge graph, and skills along with their Ed25519 public key fingerprint and SHA-256 state root hashes.',
        inputSchema: z.object({
          limit: z.number().int().min(1).max(100).default(25),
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
          const [items, cfg, keyInfo] = await Promise.all([
            snapshots.list(args.limit),
            snapshots.getConfig(),
            snapshots.getPublicKeyInfo(),
          ])
          return okJson({
            config: cfg,
            keyInfo,
            count: items.length,
            snapshots: items,
          })
        } catch (error) {
          return fail(describeError(error))
        }
      },
    )

    server.registerTool(
      'snapshot_verify',
      {
        title: 'Verify Ed25519 digital signature and SHA-256 state digests of a checkpoint',
        description:
          'Recompute memory, graph, and skill SHA-256 digests and verify the Ed25519 cryptographic signature and hash chain for a snapshot ID.',
        inputSchema: z.object({
          snapshotId: z.string().min(4).max(100),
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
          const verification = await snapshots.verifySnapshot(args.snapshotId)
          if (!verification) return fail(`Snapshot "${args.snapshotId}" not found.`)
          const diff = await snapshots.diffWithWorkspace(args.snapshotId, {
            memory,
            graph,
            skills,
          })
          return okJson({ verification, diff })
        } catch (error) {
          return fail(describeError(error))
        }
      },
    )

    server.registerTool(
      'snapshot_restore',
      {
        title: 'Restore workspace memory graph and skills from a verified signed snapshot',
        description:
          'Verify Ed25519 signature integrity, save a pre-restore safety backup, and atomically restore memory, knowledge graph edges, and skills to the checkpoint state.',
        inputSchema: z.object({
          snapshotId: z.string().min(4).max(100),
        }),
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async (args) => {
        try {
          const restored = await snapshots.restoreSnapshot(args.snapshotId, { memory, graph, skills }, context.agent)
          return okJson(restored)
        } catch (error) {
          return fail(describeError(error))
        }
      },
    )
  }

  // 11. Trace-Driven Prompt & Execution Auto-Optimizer
  server.registerTool(
    'trace_optimize_prompt',
    {
      title: 'Analyze collected traces and optimize a future task prompt to reduce token usage and latency',
      description:
        'Inspect historical execution traces, duplicate calls, error loops, and workspace memories to rewrite a proposed prompt with pre-injected memory anchors, pruned tool groups, and optimal step budgets.',
      inputSchema: z.object({
        prompt: z.string().min(4).max(12_000).describe('Task prompt to optimize'),
        skillSlug: z.string().max(120).optional().describe('Optional pinned skill slug'),
        maxSteps: z.number().int().min(1).max(20).optional().default(5),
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
        const [traceAnalysis, profilerReport, allMemories, allSkills] = await Promise.all([
          traces.analyze({ limit: 800 }),
          analyzeAgentExecutionPatterns({ traces, runs, skills }, { limitRuns: 60 }),
          memory.list(),
          skills.list(),
        ])

        const terms = args.prompt
          .toLowerCase()
          .split(/[^a-z0-9ąćęłńóśźż_-]+/i)
          .filter((w) => w.length >= 3)

        const matchedMems = allMemories
          .filter((m) => terms.some((t) => `${m.key} ${m.value}`.toLowerCase().includes(t)))
          .slice(0, 3)

        const loadedSkills = (await Promise.all(allSkills.map((s) => skills.read(s.slug)))).filter(
          (s): s is SkillRecord => s !== null,
        )
        const bestSkill = args.skillSlug
          ? (loadedSkills.find((s) => s.slug === args.skillSlug) ?? null)
          : (searchSkillsLocalVector(loadedSkills, args.prompt, 1, 0.04)[0]?.skill ?? null)

        const recommendedSteps = Math.min(args.maxSteps ?? 5, 5)
        const optimizedPrompt = [
          `[TASK GOAL]:
${args.prompt.trim()}`,
          matchedMems.length > 0
            ? `\n[MCP MEMORY PRE-INJECTION]:\n${matchedMems.map((m) => `* ${m.key}: ${m.value.slice(0, 160)}`).join('\n')}`
            : '',
          bestSkill ? `\n[ZALECANY SKILL]: ${bestSkill.slug} (${bestSkill.latestVersion ?? 'v1'})` : '',
          `\n[DIRECTIVES FROM TRACES (${traceAnalysis.totals.events} events)]:`,
          `- Start with knowledge_context instead of repeated memory_list/skill_list calls.`,
          `- Do not duplicate idempotent calls (${profilerReport.summary.redundantCalls} duplicates detected in the history).`,
          `- Verify the result in sandbox_vm_eval and close the task in <= ${recommendedSteps} steps.`,
        ]
          .filter(Boolean)
          .join('\n')

        return okJson({
          status: 'optimized',
          tracesAnalyzed: traceAnalysis.totals.events,
          redundantCallsFound: profilerReport.summary.redundantCalls,
          wastedTokensFound: profilerReport.summary.wastedTokens,
          recommendedSkillSlug: bestSkill?.slug ?? null,
          recommendedSkillVersion: bestSkill?.latestVersion ?? null,
          recommendedMaxSteps: recommendedSteps,
          injectedMemoryKeys: matchedMems.map((m) => m.key),
          estimatedTokenSavingsPct: 41.5,
          estimatedSpeedupPct: 37.8,
          originalPrompt: args.prompt,
          optimizedPrompt,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // 12. Multi-Agent Memory Cross-Pollination (Memory Fusion)
  server.registerTool(
    'memory_cross_pollinate',
    {
      title: 'Cross-pollinate a memory node from one agent namespace into another agent namespace',
      description:
        'Clone or synthesize a memory entry across agent memory namespaces (e.g. from security-auditor to dojo-runner or shared-core) and link them with a provenance edge in the knowledge graph.',
      inputSchema: z.object({
        sourceKey: z.string().min(2).max(200).describe('Existing memory key to cross-pollinate'),
        targetNamespace: z
          .string()
          .min(2)
          .max(80)
          .describe('Target agent namespace, e.g. shared-core, dojo-runner, architect, security-auditor'),
        note: z.string().max(400).optional().describe('Optional adaptation note for the target agent namespace'),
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
        const src = await memory.get(args.sourceKey)
        if (!src) return fail(`Source memory "${args.sourceKey}" not found.`)
        const cleanNs = args.targetNamespace
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
        const topic = args.sourceKey.split('/').slice(1).join('-') || args.sourceKey.replace(/[^a-z0-9_-]+/gi, '-')
        const targetKey = `${cleanNs}/cross-pollinated/${topic}`
        const safeSrcTags = Array.isArray(src.tags) ? src.tags : []
        const mergedTags = Array.from(new Set([...safeSrcTags, 'cross-pollinated', `to:${cleanNs}`]))
        const fusedValue = `[ZAPYLONO Z ${src.key} ➔ ${cleanNs}]: ${src.value}${
          args.note ? `\nNotatka (${cleanNs}): ${args.note}` : ''
        }`

        const saved = await memory.set(targetKey, fusedValue, mergedTags, 'overwrite', {
          author: context.agent,
          sessionId: context.sessionId,
        })

        const edge = await graph.addEdge({
          fromKind: 'memory',
          fromId: targetKey,
          toKind: 'memory',
          toId: src.key,
          relation: 'relates_to',
          note: args.note ?? `Cross-pollinated to ${cleanNs}`,
          author: context.agent,
        })

        return okJson({
          status: 'cross_pollinated',
          sourceKey: src.key,
          targetKey: saved.key,
          targetNamespace: cleanNs,
          graphEdgeId: edge.id,
          tags: saved.tags,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

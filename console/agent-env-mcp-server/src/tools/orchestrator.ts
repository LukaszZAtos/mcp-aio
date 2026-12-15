import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, failForProjectError, okJson } from '../lib/result.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'
import { MESSAGES } from '../lib/messages.js'
import type { GraphStore } from '../store/graph.js'
import type { MemoryStore } from '../store/memory.js'
import type { ResumeStore } from '../store/resume.js'
import {
  type OrchestratorStore,
  type SharedContractKind,
  type SharedContractStatus,
} from '../store/orchestrator.js'

export function registerOrchestratorTools(
  server: McpServer,
  orchestrator: OrchestratorStore,
  memory: MemoryStore,
  graph: GraphStore,
  context: AgentContext,
  resume?: ResumeStore,
): void {
  server.registerTool(
    'orchestrator_sync',
    {
      title: 'Sync multi-agent project boundaries, contracts, and handoffs',
      description:
        'Call this first when joining a multi-agent project. Returns your exclusive ownedPaths (safe to edit), peer doNotEditPaths, active shared contracts, and unread handoffs/directives.',
      inputSchema: z.object({
        projectId: z.string().max(80).optional(),
        agentId: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await orchestrator.syncForAgent({
          projectId: args.projectId,
          agentId: args.agentId ?? context.agent,
          sessionId: context.sessionId,
        })
        return okJson({
          sessionId: context.sessionId,
          callerAgent: args.agentId ?? context.agent,
          ...res,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_claim_paths',
    {
      title: 'Claim or release exclusive write-path leases',
      description:
        'Reserve exclusive write paths (e.g. ["src/views/NewView.tsx"]) or release finished paths so peer agents do not collide with your edits. Fails on overlapping leases held by peers.',
      inputSchema: z.object({
        projectId: z.string().max(80).optional(),
        agentId: z.string().max(80).optional(),
        claimPaths: z.array(z.string().max(260)).max(24).optional(),
        releasePaths: z.array(z.string().max(260)).max(24).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await orchestrator.claimPaths({
          projectId: args.projectId,
          agentId: args.agentId ?? context.agent,
          sessionId: context.sessionId,
          claimPaths: args.claimPaths,
          releasePaths: args.releasePaths,
        }).catch((error: unknown) => {
          // An empty home has no project yet, so there is nothing to lock. That
          // is an empty state, not a failure: answer with an empty list and the
          // one step that fixes it.
          const message = describeError(error)
          if (/NO_ACTIVE_PROJECT/.test(message)) {
            return okJson({
              ok: true,
              granted: [],
              released: [],
              conflicts: [],
              overlapsDetected: 0,
              next: MESSAGES.orchestratorClaimEmptyNext,
            })
          }
          throw error
        })
        if ('content' in res) return res
        const idle = res.granted.length === 0 && res.released.length === 0
        return okJson({
          ok: true,
          granted: res.granted,
          released: res.released,
          conflicts: res.conflicts,
          overlapsDetected: res.project.overlaps.length,
          ...(idle
            ? {
                next: MESSAGES.orchestratorClaimIdleNext,
              }
            : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_publish_contract',
    {
      title: 'Publish an interface contract for peer agents',
      description:
        'Publish or update a shared contract (API endpoint schema, TypeScript type, or ready file milestone) and store an anchor in MCP Memory + Knowledge Graph for downstream agents.',
      inputSchema: z.object({
        projectId: z.string().max(80).optional(),
        name: z.string().min(2).max(160),
        kind: z
          .enum(['api_schema', 'types_interface', 'file_ready', 'test_gate', 'constraint'])
          .optional()
          .default('api_schema'),
        consumerAgentIds: z.array(z.string().max(80)).max(12).optional(),
        status: z.enum(['draft', 'published', 'verified', 'needs_change']).optional().default('published'),
        summary: z.string().min(4).max(4000),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const memKey = `orchestrator/contracts/${args.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')}`
        const res = await orchestrator.publishContract(args.projectId, {
          name: args.name,
          kind: args.kind as SharedContractKind,
          ownerAgentId: context.agent,
          consumerAgentIds: args.consumerAgentIds,
          status: args.status as SharedContractStatus,
          summary: args.summary,
          memoryKey: memKey,
        })
        await memory.set(
          memKey,
          `Contract "${res.contract.name}" v${res.contract.version} (${res.contract.kind}, ${res.contract.status}) by ${res.contract.ownerAgentId}:\n${res.contract.summary}`,
          ['orchestrator', 'contract', res.contract.kind],
          'overwrite',
          { author: context.agent, sessionId: context.sessionId },
        )
        await graph.addEdge({
          fromKind: 'memory',
          fromId: memKey,
          toKind: 'session',
          toId: context.sessionId,
          relation: 'authored_in_session',
          note: `Orchestrator contract v${res.contract.version}`,
          author: context.agent,
        })
        return okJson({ contract: res.contract, memoryKey: memKey })
      } catch (error) {
        return failForProjectError(error) ?? fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_handoff',
    {
      title: 'Send a handoff, path-access request, or blocker to peer agents',
      description:
        'Coordinate across agents without stepping on each other’s files: request temporary access to a locked path, notify peers of a completed handoff, or report a blocker.',
      inputSchema: z.object({
        projectId: z.string().max(80).optional(),
        toAgent: z.string().max(80).optional().default('all'),
        kind: z
          .enum(['handoff', 'request_access', 'blocker', 'status_update'])
          .optional()
          .default('handoff'),
        content: z.string().min(2).max(2000),
        relatedPaths: z.array(z.string().max(260)).max(12).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await orchestrator.postMessage(args.projectId, {
          fromAgent: context.agent,
          toAgent: args.toAgent,
          kind: args.kind,
          content: args.content,
          relatedPaths: args.relatedPaths,
        })
        return okJson({ message: res.message, projectId: res.project.id })
      } catch (error) {
        return failForProjectError(error) ?? fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_checkpoint_workstream',
    {
      title: 'Update workstream progress or release finished write locks',
      description:
        'Report workstream progress, record produced deliverables, mark done, and optionally release your write-path locks so QA or peer agents can take over.',
      inputSchema: z.object({
        projectId: z.string().max(80).optional(),
        agentId: z.string().max(80).optional(),
        status: z.enum(['idle', 'running', 'awaiting_handoff', 'paused', 'blocked', 'done']).optional(),
        progressNote: z.string().max(1200).optional(),
        deliverables: z.array(z.string().max(260)).max(20).optional(),
        releaseLocks: z.boolean().optional().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const project = await orchestrator.checkpointWorkstream({
          projectId: args.projectId,
          agentId: args.agentId ?? context.agent,
          sessionId: context.sessionId,
          status: args.status,
          progressNote: args.progressNote,
          deliverables: args.deliverables,
          releaseLocks: args.releaseLocks,
        })
        return okJson({
          projectId: project.id,
          workstreams: project.workstreams.map((w) => ({
            agentId: w.agentId,
            status: w.status,
            ownedPaths: w.ownedPaths,
            progressNote: w.progressNote,
          })),
        })
      } catch (error) {
        return failForProjectError(error) ?? fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_status',
    {
      title: 'Inspect all orchestration projects, path overlaps, dependency bottlenecks, and blocked collisions',
      description:
        'Overview of active multi-agent projects, workstream leases, overlaps, circular dependencies, bottlenecks, resource budgets, and collision audit log.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const projects = await orchestrator.listProjects()
        return okJson({
          projectsCount: projects.length,
          projects: projects.slice(0, 10),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_resource_status',
    {
      title: 'Inspect live project memory, token usage, governor pressure, and task dependencies',
      description:
        'Returns real-time agent memory footprint, token consumption against project budgets, Resource Governor throttling status, and dependency bottlenecks/cycles.',
      inputSchema: z.object({
        projectId: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const allProjects = await orchestrator.listProjects()
        const projects = args.projectId
          ? allProjects.filter((p) => p.id === args.projectId)
          : allProjects.slice(0, 5)
        const allMemories = await memory.list()
        const summaries = projects.map((proj) => {
          const wsUsage = proj.workstreams.map((ws) => {
            const ownedMem = allMemories.filter(
              (m) =>
                (ws.boundSessionId && m.sessionId === ws.boundSessionId) ||
                m.author === ws.agentId ||
                m.authors.includes(ws.agentId) ||
                m.key.startsWith(`${ws.agentId}/`),
            )
            const bytes = ownedMem.reduce(
              (acc, m) => acc + Buffer.byteLength(m.key, 'utf8') + Buffer.byteLength(m.value, 'utf8'),
              0,
            )
            return {
              agentId: ws.agentId,
              status: ws.status,
              priority: ws.priority,
              isCollaborativeWorkflow: ws.isCollaborativeWorkflow,
              governorAction: ws.governorAction,
              memoryEntries: ownedMem.length,
              memoryBytes: bytes,
            }
          })
          return {
            projectId: proj.id,
            name: proj.name,
            resourceBudget: proj.resourceBudget,
            hasCycles: proj.dependencyAnalysis.hasCycles,
            cycles: proj.dependencyAnalysis.cycles,
            bottlenecks: proj.dependencyAnalysis.bottlenecks,
            workstreamResources: wsUsage,
          }
        })
        return okJson({ projects: summaries })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_submit_task_plan',
    {
      title: 'Submit a proposed task plan for multi-agent Peer Review with pre-execution Dojo conflict detection',
      description:
        'Before executing workstream operations in the Dojo, submit your structured multi-step task plan and target file paths for peer review. Automatically detects path lease collisions, concurrent plan overlaps, and unverified contract dependencies.',
      inputSchema: z.object({
        projectId: z.string().max(80),
        workstreamId: z.string().max(80).optional(),
        authorAgentId: z.string().min(2).max(80).optional(),
        authorAgentName: z.string().max(120).optional(),
        authorRole: z.string().max(120).optional(),
        planTitle: z.string().min(3).max(200),
        planSummary: z.string().min(4).max(2000),
        proposedSteps: z
          .array(
            z.object({
              stepNumber: z.number().int().min(1).max(30).optional(),
              action: z.string().min(3).max(400),
              toolName: z.string().max(100).optional(),
              targetPath: z.string().max(260).nullable().optional(),
              expectedOutcome: z.string().max(400).optional(),
            }),
          )
          .min(1)
          .max(25),
        targetPaths: z.array(z.string().max(260)).max(30).optional(),
        requiredToolGroups: z.array(z.string().max(80)).max(20).optional(),
        pinnedSkillSlugs: z.array(z.string().max(100)).max(20).optional(),
        requiredApprovalsCount: z.number().int().min(1).max(5).optional(),
        assignedReviewerAgentIds: z.array(z.string().max(80)).max(10).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await orchestrator.submitTaskPlanForPeerReview(args.projectId, {
          ...args,
          authorAgentId: args.authorAgentId ?? context.agent,
          authorSessionId: context.sessionId,
        })
        if (resume) {
          await resume
            .mark({
              at: res.review.updatedAt,
              sessionId: context.sessionId,
              agent: context.agent,
              action: 'plan_save',
              kind: 'plan',
              id: res.review.id,
              title: res.review.planTitle,
              status: res.review.status,
            })
            .catch(() => undefined)
        }
        return okJson({
          review: res.review,
          projectId: res.project.id,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_peer_review_signoff',
    {
      title: 'Sign off on a peer agent’s proposed task plan in the Project Orchestrator',
      description:
        'Review another agent’s proposed task plan and record a cryptographic SHA-256 sign-off (approved, changes_requested, or rejected). Self-sign-off is forbidden; optionally resolve blocking Dojo path collisions.',
      inputSchema: z.object({
        projectId: z.string().max(80),
        reviewId: z.string().min(2).max(100),
        reviewerAgentId: z.string().min(2).max(80).optional(),
        reviewerAgentName: z.string().max(120).optional(),
        reviewerRole: z.string().max(120).optional(),
        decision: z.enum(['approved', 'changes_requested', 'rejected']),
        logicQualityRatingPct: z.number().int().min(10).max(100).optional(),
        comments: z.string().min(3).max(2000),
        suggestedPathAdjustments: z.array(z.string().max(260)).max(25).optional(),
        resolveBlockingPathConflicts: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await orchestrator.signOffTaskPlanReview(args.projectId, args.reviewId, {
          reviewerAgentId: args.reviewerAgentId ?? context.agent,
          reviewerAgentName: args.reviewerAgentName,
          reviewerRole: args.reviewerRole,
          decision: args.decision,
          logicQualityRatingPct: args.logicQualityRatingPct,
          comments: args.comments,
          suggestedPathAdjustments: args.suggestedPathAdjustments,
          resolveBlockingPathConflicts: args.resolveBlockingPathConflicts,
        })
        return okJson({
          review: res.review,
          projectId: res.project.id,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_list_task_plans',
    {
      title: 'List all proposed task plans, Dojo conflict analyses, and Peer Review sign-offs for a project',
      description:
        'Return all workstream task plans in the Project Orchestrator along with their Peer Review sign-off statuses, SHA-256 approval receipts, and detected Dojo path/contract conflicts.',
      inputSchema: z.object({
        projectId: z.string().max(80),
        detail: detailField,
        cursor: cursorField,
        limit: limitField,
        offset: offsetField,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 50, maxLimit: 500 },
        )
        if (pageArgs.error) return pageArgs.error
        const detail = resolveDetail(args.detail)
        const reviews = await orchestrator.listTaskPlanReviews(args.projectId)
        const page = paginateItems(reviews, pageArgs.window)
        const rows =
          detail === 'full'
            ? page.items
            : page.items.map((review) => ({ id: review.id, title: review.planTitle, status: review.status }))
        return okJson({
          projectId: args.projectId,
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          peerReviews: rows,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

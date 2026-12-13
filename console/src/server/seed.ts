import { demoMode } from '../../agent-env-mcp-server/src/lib/demo.js'
import { SEED_PL } from '../../agent-env-mcp-server/src/lib/seed-content.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

/**
 * Populates an empty .agent-env store on first boot with sample skills (including
 * v1 -> v2 version history), memory notes, tasks, an evaluation benchmark suite, a sample
 * trace session with a structured reflection report, and provenance graph edges.
 *
 * This is demo content: a fresh home must not look like a used one, so the rows are
 * written only with `AGENT_ENV_DEMO=1` (see `demoMode()`), and every row carries the
 * `_seed_` marker, which makes the API answer `demo: true`. Without the flag a fresh
 * home stays empty and the console shows its own empty states instead of fake history.
 * Never overwrites or touches an already-initialized workspace.
 *
 * The words of the rows live in `agent-env-mcp-server/src/lib/seed-content.ts` (Polish,
 * the default demo language) and their English in
 * `agent-env-mcp-server/src/lib/seed-lang.ts`, which the console API applies when the
 * request asks for English.
 */
const BOOTSTRAP_AUTHOR = 'bootstrap_seed_01'

export async function seedInitialWorkspaceIfEmpty(stores: UnifiedStores): Promise<void> {
  if (!demoMode()) return

  const [existingSkills, existingMemories, existingTraces] = await Promise.all([
    stores.skills.list(),
    stores.memory.list(),
    stores.traces.read({ limit: 5 }),
  ])

  if (existingSkills.length > 0 || existingMemories.length > 0 || existingTraces.length > 0) {
    return
  }

  // 1. Seed a real Skill with v1 -> v2 evolution so version diffing & rollback are immediately inspectable
  await stores.skills.save({
    name: 'workspace-audit-protocol',
    description: SEED_PL.auditDescription,
    instructions: SEED_PL.auditV1Instructions.join('\n'),
    overwrite: true,
    author: BOOTSTRAP_AUTHOR,
    reason: SEED_PL.auditV1Reason,
  })

  await stores.skills.save({
    name: 'workspace-audit-protocol',
    description: SEED_PL.auditDescription,
    instructions: SEED_PL.auditV2Instructions.join('\n'),
    overwrite: true,
    author: BOOTSTRAP_AUTHOR,
    reason: SEED_PL.auditV2Reason,
  })

  await stores.skills.save({
    name: 'safe-sandbox-verification',
    description: SEED_PL.sandboxDescription,
    instructions: SEED_PL.sandboxInstructions.join('\n'),
    overwrite: true,
    author: BOOTSTRAP_AUTHOR,
    reason: SEED_PL.sandboxReason,
  })

  // 2. Seed durable Memory notes
  const archMem = await stores.memory.set(
    'architecture/mcp-aio-overview',
    SEED_PL.memoryArchitecture,
    ['architecture', 'mcp', 'core'],
    'overwrite',
    { author: BOOTSTRAP_AUTHOR, sessionId: 'ses_bootstrap_seed_01' },
  )

  const ruleMem = await stores.memory.set(
    'rules/context-budget-guard',
    SEED_PL.memoryContextRule,
    ['rules', 'performance', 'tokens'],
    'overwrite',
    { author: BOOTSTRAP_AUTHOR, sessionId: 'ses_bootstrap_seed_01' },
  )

  // 3. Seed shared Tasks
  const t1 = await stores.tasks.add({
    title: SEED_PL.taskBenchmarkTitle,
    note: SEED_PL.taskBenchmarkNote,
    status: 'todo',
    agent: BOOTSTRAP_AUTHOR,
  })

  await stores.tasks.add({
    title: SEED_PL.taskClientTitle,
    note: SEED_PL.taskClientNote,
    status: 'doing',
    agent: BOOTSTRAP_AUTHOR,
  })

  // 4. Seed initial trace events + handover + evidence-backed reflection report
  stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'session-start',
    status: 'ok',
  })
  const okTrace = stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'tool',
    tool: 'env_overview',
    status: 'ok',
    durationMs: 18,
    outputChars: 1420,
    tokens: 355,
    args: '{}',
  })
  const readTrace = stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'tool',
    tool: 'fs_read',
    status: 'ok',
    durationMs: 9,
    outputChars: 980,
    tokens: 245,
    args: '{"path":"package.json"}',
  })
  stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'tool',
    tool: 'fs_list',
    status: 'ok',
    durationMs: 11,
    outputChars: 640,
    tokens: 160,
    args: '{"path":"src"}',
  })
  stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'session-end',
    status: 'ok',
    durationMs: 410,
  })
  await stores.traces.waitForPending()

  await stores.handovers.save({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    title: SEED_PL.handoverTitle,
    summary: SEED_PL.handoverSummary,
    done: [...SEED_PL.handoverDone],
    next: [...SEED_PL.handoverNext],
    blockers: [],
    artifacts: ['package.json', 'server.ts'],
  })

  const reflection = await stores.reflections.create({
    sessionId: 'ses_bootstrap_seed_01',
    title: SEED_PL.reflectionTitle,
    severity: 'low',
    confidence: 'high',
    verificationStatus: 'applied_to_skill',
    observations: [SEED_PL.reflectionObservation(readTrace.id), SEED_PL.reflectionObservation2],
    rootCauseHypothesis: SEED_PL.reflectionRootCause,
    evidence: [
      {
        traceId: readTrace.id,
        tool: 'fs_read',
        ts: readTrace.ts,
        status: 'ok',
        rawExcerpt: '{"path":"package.json"} -> ok (245 tokens, 9 ms)',
        durationMs: readTrace.durationMs ?? 9,
        tokens: readTrace.tokens ?? 245,
      },
    ],
    proposals: [
      {
        kind: 'skill_patch',
        targetName: 'workspace-audit-protocol',
        title: SEED_PL.proposalTitle,
        rationale: SEED_PL.proposalRationale,
        proposedDescription: SEED_PL.auditDescription,
        proposedContent: (await stores.skills.read('workspace-audit-protocol'))?.instructions ?? '',
      },
    ],
    generatedBy: 'deterministic-analyzer',
  })
  if (reflection.proposals[0]) {
    await stores.reflections.updateProposalStatus(reflection.id, reflection.proposals[0].id, 'applied', 'v2')
  }

  // 5. Seed a ready-to-run Evaluation Benchmark Suite
  const suite = await stores.evals.saveSuite({
    name: SEED_PL.suiteName,
    description: SEED_PL.suiteDescription,
    targetSkillSlug: 'workspace-audit-protocol',
    prompt: SEED_PL.suitePrompt,
    allowedToolGroups: ['environment', 'files', 'memory', 'graph'],
    maxSteps: 6,
    timeoutMs: 60_000,
    assertions: [
      {
        kind: 'no_tool_errors',
        target: '0',
        description: SEED_PL.assertionNoErrors,
      },
      {
        kind: 'file_exists',
        target: 'metadata.json',
        description: SEED_PL.assertionFileExists,
      },
      {
        kind: 'output_contains',
        target: 'MCP-AIO',
        description: SEED_PL.assertionOutputContains,
      },
      {
        kind: 'max_tokens',
        target: '6000',
        description: SEED_PL.assertionMaxTokens,
      },
    ],
  })

  // 6. Seed provenance edges in GraphStore
  await stores.graph.addEdge({
    fromKind: 'reflection',
    fromId: reflection.id,
    toKind: 'trace',
    toId: readTrace.id,
    relation: 'derived_from_trace',
    note: SEED_PL.graphReflectionTrace,
    author: BOOTSTRAP_AUTHOR,
  })
  await stores.graph.addEdge({
    fromKind: 'reflection',
    fromId: reflection.id,
    toKind: 'skill',
    toId: 'workspace-audit-protocol',
    relation: 'improves_skill',
    note: SEED_PL.graphReflectionSkill,
    author: BOOTSTRAP_AUTHOR,
  })
  await stores.graph.addEdge({
    fromKind: 'eval',
    fromId: suite.id,
    toKind: 'skill',
    toId: 'workspace-audit-protocol',
    relation: 'validates_skill',
    note: SEED_PL.graphEvalSkill,
    author: BOOTSTRAP_AUTHOR,
  })
  await stores.graph.addEdge({
    fromKind: 'memory',
    fromId: archMem.key,
    toKind: 'trace',
    toId: okTrace.id,
    relation: 'authored_in_session',
    author: BOOTSTRAP_AUTHOR,
  })
  await storeGraphRuleEdge(stores, ruleMem.key)
  await stores.graph.addEdge({
    fromKind: 'task',
    fromId: t1.id,
    toKind: 'eval',
    toId: suite.id,
    relation: 'relates_to',
    author: BOOTSTRAP_AUTHOR,
  })
}

async function storeGraphRuleEdge(stores: UnifiedStores, memoryKey: string): Promise<void> {
  await stores.graph.addEdge({
    fromKind: 'memory',
    fromId: memoryKey,
    toKind: 'skill',
    toId: 'workspace-audit-protocol',
    relation: 'relates_to',
    note: SEED_PL.graphMemoryRule,
    author: BOOTSTRAP_AUTHOR,
  })
}

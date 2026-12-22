/**
 * R225: context optimizer suite.
 *
 * Covers hard token budget, deduplication and citations, redaction, empty
 * state, prompt history without full content, feedback weight direction and a
 * small frozen before/after measurement (raw source dump vs packed context).
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { runProgressiveDiscoveryCheck } from '../scripts/progressive-discovery-check.mts'
import {
  PROFILE_IDS,
  cacheCostPer1000,
  checkContextCostModel,
  checkLiveProfileReport,
  parseProfileTable,
  parseToolDiscoveryCostTable,
  prefixHash,
  type PrefixHashFile,
  type ProfileMeasurement,
} from '../scripts/context-cost-check.mts'

import {
  estimateTokens,
  rankAndPack,
  type ContextCandidate,
} from '../agent-env-mcp-server/src/lib/context-optimizer.js'
import { ContextOptimizerStore } from '../agent-env-mcp-server/src/store/context-optimizer.js'
import {
  registerContextOptimizerTool,
  type ContextOptimizerDeps,
} from '../agent-env-mcp-server/src/tools/context-optimizer.js'
import {
  extractPromptFromArgs,
  PromptHistoryStore,
} from '../agent-env-mcp-server/src/store/prompt-history.js'
import { MCP_CLIENT_PROFILES, TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.js'

async function main(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'r225-context-'))
  try {
    // 1. Tool registration: existing group, not a new group; coding/research/ops reach it.
    const group = TOOL_GROUPS.find((entry) => entry.group === 'optimization_advice')
    assert.ok(group?.tools.includes('context_optimizer'), 'context_optimizer sits in optimization_advice')
    const coding = MCP_CLIENT_PROFILES.find((profile) => profile.id === 'coding')
    const research = MCP_CLIENT_PROFILES.find((profile) => profile.id === 'research')
    const ops = MCP_CLIENT_PROFILES.find((profile) => profile.id === 'ops')
    assert.ok(coding?.extraTools?.includes('context_optimizer'), 'coding profile exposes context_optimizer')
    assert.ok(research?.extraTools?.includes('context_optimizer'), 'research profile exposes context_optimizer')
    assert.ok(ops?.groups.includes('optimization_advice'), 'ops profile reaches context_optimizer through its group')

    // 2. Budget, deduplication, citation and rejection counts.
    const candidates: ContextCandidate[] = [
      {
        sourceType: 'handover',
        sourceRef: 'hnd_deploy',
        title: 'Deploy handover',
        excerpt: 'Run the release manifest check and verify the deployment health endpoint before closing.',
        timestamp: '2026-12-17T10:00:00.000Z',
      },
      {
        sourceType: 'memory',
        sourceRef: 'release/checklist',
        title: 'Release checklist',
        excerpt: 'Release checklist: run tests, verify facts and check docs before deploy.',
        timestamp: '2026-12-16T10:00:00.000Z',
      },
      {
        sourceType: 'knowledge',
        sourceRef: 'release-policy',
        title: 'Release policy',
        excerpt: 'Release policy requires a green test run and a manifest digest before deploy.',
        timestamp: '2026-12-15T10:00:00.000Z',
      },
      {
        sourceType: 'skill',
        sourceRef: 'deploy-skill',
        title: 'Deploy skill',
        excerpt: 'Deploy steps: plan, run, check status and record outcome for release work.',
      },
      // Duplicate content in another source must not be included twice.
      {
        sourceType: 'rag',
        sourceRef: 'release-notes#0',
        title: 'Release notes chunk',
        excerpt: 'Release policy requires a green test run and a manifest digest before deploy.',
      },
      {
        sourceType: 'prompt_history',
        sourceRef: 'ph_1',
        title: 'Prompt: deploy release',
        excerpt: 'deploy release verify manifest docs',
        contentHash: 'a'.repeat(64),
      },
      {
        sourceType: 'trace_pattern',
        sourceRef: 'fs_read>test_run>git_commit',
        title: 'Repeated successful trace pattern',
        excerpt: 'repeated successful path: fs_read -> test_run -> git_commit support 3',
      },
    ]
    const packed = rankAndPack({ query: 'deploy release check policy tests docs', maxTokenBudget: 160, candidates })
    assert.ok(packed.metrics.packageTokens <= 160, `package ${packed.metrics.packageTokens} exceeds 160`)
    assert.equal(estimateTokens(packed.package), packed.metrics.packageTokens)
    assert.ok(packed.items.length > 0, 'pack contains items')
    assert.ok(packed.metrics.rejectedBy.duplicate >= 1, 'duplicate excerpt was rejected')
    assert.equal(
      packed.metrics.includedItems + packed.metrics.rejectedItems,
      candidates.length,
      'every candidate is included or rejected exactly once',
    )
    assert.equal(
      packed.metrics.rejectedItems,
      packed.metrics.rejectedBy.duplicate + packed.metrics.rejectedBy.lowRelevance + packed.metrics.rejectedBy.budget,
      'rejected item count matches its breakdown',
    )
    const citations = new Set<string>()
    for (const item of packed.items) {
      assert.ok(item.sourceRef.length > 0, 'item has source reference')
      assert.ok(item.citation.startsWith(`${item.sourceType}:`), 'item has citation')
      assert.ok(packed.package.includes(`[source: ${item.citation}; relevance`), `package cites ${item.citation}`)
      assert.ok(!citations.has(item.citation), 'no duplicate citation')
      citations.add(item.citation)
    }
    assert.ok(packed.metrics.sourceTokens > packed.metrics.packageTokens, 'package is smaller than source excerpts')
    assert.ok(packed.metrics.reductionPct > 0, 'reduction percent is positive')

    // 3. Redaction in package, query and source reference.
    const secret = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX123456'
    const bearer = 'Bearer abcdefghijklmnopqrstuvwxyz123456'
    const redacted = rankAndPack({
      query: `find secret ${secret} release`,
      maxTokenBudget: 300,
      candidates: [
        {
          sourceType: 'memory',
          sourceRef: 'notes/api',
          title: 'API note',
          excerpt: `Use ${secret} and ${bearer} for the release check.`,
        },
      ],
    })
    assert.ok(!redacted.package.includes(secret), 'api key not in package')
    assert.ok(!redacted.package.includes('abcdefghijklmnopqrstuvwxyz123456'), 'bearer token not in package')
    assert.ok(redacted.package.includes('[REDACTED'), 'redaction marker present')
    assert.ok(!redacted.package.includes(secret.slice(0, 12)), 'partial secret prefix not in package')

    // 4. Empty state.
    const empty = rankAndPack({ query: 'nothing stored here', maxTokenBudget: 200, candidates: [] })
    assert.equal(empty.items.length, 0)
    assert.equal(empty.metrics.includedItems, 0)
    assert.equal(empty.metrics.rejectedItems, 0)
    assert.ok(empty.metrics.packageTokens <= 200)
    assert.ok(empty.package.includes('No matching context found'))

    // 5. Prompt history: whitelist, snippet cap, redaction, disabled switch.
    const historyFile = join(dir, 'prompt-history.jsonl')
    const history = new PromptHistoryStore(historyFile)
    const longPrompt = `Check release ${secret} ${'x'.repeat(260)} UNIQUE_TAIL_SHOULD_NOT_BE_STORED`
    const recorded = await history.record({
      prompt: longPrompt,
      profile: 'coding',
      tool: 'context_optimizer',
      toolsUsed: ['context_optimizer', 'git_status'],
      inputTokens: 123,
      outputTokens: 45,
      durationMs: 17,
      outcome: 'success',
      sessionId: 'ses-r225',
      agent: 'tester',
    })
    assert.ok(recorded)
    assert.equal(recorded!.snippet.length <= 200, true, 'snippet is capped at 200 characters')
    assert.match(recorded!.contentHash, /^[0-9a-f]{64}$/)
    assert.equal(
      recorded!.contentHash,
      createHash('sha256').update(recorded!.snippet, 'utf8').digest('hex'),
      'contentHash is SHA-256 of the redacted snippet, not of the full prompt',
    )
    assert.equal(recorded!.toolsUsed.length, 2)
    const rawHistory = await readFile(historyFile, 'utf8')
    assert.ok(!rawHistory.includes(secret), 'secret is not stored in prompt history')
    assert.ok(!rawHistory.includes('UNIQUE_TAIL_SHOULD_NOT_BE_STORED'), 'full prompt text is not stored')
    const parsedLine = JSON.parse(rawHistory.trim()) as Record<string, unknown>
    assert.deepEqual(
      Object.keys(parsedLine).sort(),
      [
        'agent',
        'contentHash',
        'durationMs',
        'id',
        'inputTokens',
        'outcome',
        'outputTokens',
        'profile',
        'sessionId',
        'snippet',
        'source',
        'tool',
        'toolsUsed',
        'ts',
        'version',
      ].sort(),
    )
    const listed = await history.list({ limit: 5 })
    assert.equal(listed.entries.length, 1)
    assert.equal(listed.entries[0]!.outcome, 'success')
    assert.equal(listed.skippedLines, 0)
    const disabledFile = join(dir, 'prompt-history-disabled.jsonl')
    const disabled = new PromptHistoryStore(disabledFile, { enabled: false })
    assert.equal(
      await disabled.record({
        prompt: 'should not write',
        profile: 'full',
        tool: 'memory_set',
        inputTokens: 1,
        outputTokens: 1,
        durationMs: 1,
        outcome: 'success',
      }),
      null,
    )
    await assert.rejects(() => readFile(disabledFile, 'utf8'))
    assert.deepEqual(await disabled.list(), { entries: [], skippedLines: 0 })
    assert.equal(extractPromptFromArgs({ query: 'deploy release' }), 'deploy release')
    assert.equal(extractPromptFromArgs({ memoryKey: 'no-prompt' }), null)

    // 6. Feedback changes source and term weights in the expected direction.
    const optimizer = new ContextOptimizerStore(join(dir, 'context-optimizer.json'))
    const pack = await optimizer.savePack({
      sessionId: 'ses-r225',
      queryHash: 'f'.repeat(64),
      queryTerms: ['deploy', 'release'],
      maxTokenBudget: 300,
      packageTokens: 120,
      sourceTokens: 500,
      includedItems: 2,
      rejectedItems: 3,
      items: [
        { id: 'item-1', sourceType: 'handover', sourceRef: 'hnd_1', tokens: 50, relevance: 0.9 },
        { id: 'item-2', sourceType: 'memory', sourceRef: 'mem_1', tokens: 50, relevance: 0.6 },
      ],
    })
    const success = await optimizer.applyFeedback({
      packId: pack.id,
      usedItemIds: ['item-1'],
      outcome: 'success',
    })
    assert.ok(success.ok && success.weights)
    assert.ok((success.weights!.sourceWeights.handover ?? 1) > 1, 'used handover source weight rises on success')
    assert.ok((success.weights!.sourceWeights.memory ?? 1) < 1, 'unused source weight falls on success')
    assert.ok((success.weights!.termWeights.deploy ?? 1) > 1, 'query term weight rises on used success')
    const afterSuccess = success.weights!.sourceWeights.handover ?? 1
    const failed = await optimizer.applyFeedback({
      packId: pack.id,
      usedItemIds: ['item-1'],
      outcome: 'failed',
    })
    assert.ok(failed.ok && failed.weights)
    assert.ok(
      (failed.weights!.sourceWeights.handover ?? 1) < afterSuccess,
      'used source weight falls on failure',
    )
    assert.ok((failed.weights!.termWeights.deploy ?? 1) < (success.weights!.termWeights.deploy ?? 1))
    const latest = await optimizer.getPack(undefined, 'ses-r225')
    assert.equal(latest?.id, pack.id, 'latest pack for session is found')
    const unknown = await optimizer.applyFeedback({ packId: pack.id, usedItemIds: [], outcome: 'unknown' })
    assert.deepEqual(unknown.weights, failed.weights, 'unknown outcome leaves weights unchanged')
    const missing = await optimizer.applyFeedback({ packId: 'missing-pack', usedItemIds: [], outcome: 'success' })
    assert.equal(missing.ok, false)

    // 7. Small frozen before/after measurement (not tuned after the first run).
    // Frozen set: 4 tasks, one matching source excerpt per task. Before = dump
    // every source excerpt. After = context_optimizer package at 400 tokens.
    const frozenTasks = [
      { id: 'release', query: 'release manifest digest check', expect: 'manifest digest alpha' },
      { id: 'billing', query: 'billing invoice reconciliation', expect: 'invoice ledger beta' },
      { id: 'incident', query: 'incident postmortem timeline', expect: 'postmortem timeline gamma' },
      { id: 'onboarding', query: 'onboarding checklist access', expect: 'onboarding access delta' },
    ]
    const frozenSources: ContextCandidate[] = [
      {
        sourceType: 'knowledge',
        sourceRef: 'release/policy',
        title: 'Release policy',
        excerpt: 'manifest digest alpha must be checked before release.',
        timestamp: '2026-12-17T12:00:00.000Z',
      },
      {
        sourceType: 'knowledge',
        sourceRef: 'billing/ledger',
        title: 'Billing ledger',
        excerpt: 'invoice ledger beta reconciliation runs after closing.',
        timestamp: '2026-12-16T12:00:00.000Z',
      },
      {
        sourceType: 'handover',
        sourceRef: 'hnd_incident',
        title: 'Incident handover',
        excerpt: 'postmortem timeline gamma is required for the incident report.',
        timestamp: '2026-12-15T12:00:00.000Z',
      },
      {
        sourceType: 'skill',
        sourceRef: 'onboarding',
        title: 'Onboarding skill',
        excerpt: 'onboarding access delta checklist for the new agent.',
        timestamp: '2026-12-14T12:00:00.000Z',
      },
      // Unrelated workspace notes make the raw dump realistic. They do not
      // match the frozen queries and are expected to fall out of the pack.
      ...Array.from({ length: 10 }, (_, index) => ({
        sourceType: 'memory' as const,
        sourceRef: `archive/note-${index}`,
        title: `Archive note ${index}`,
        excerpt: `Historical workspace note ${index} about archived dashboards, legacy scripts, old changelogs, meeting minutes and other unrelated background material kept for reference.`,
        timestamp: '2026-11-01T12:00:00.000Z',
      })),
    ]
    let beforeTokens = 0
    let afterTokens = 0
    let hitsBefore = 0
    let hitsAfter = 0
    for (const task of frozenTasks) {
      const rawDump = frozenSources.map((source) => `${source.title}: ${source.excerpt}`).join('\n')
      beforeTokens += estimateTokens(rawDump)
      if (rawDump.toLowerCase().includes(task.expect)) hitsBefore += 1
      const result = rankAndPack({ query: task.query, maxTokenBudget: 400, candidates: frozenSources })
      afterTokens += result.metrics.packageTokens
      if (result.package.toLowerCase().includes(task.expect)) hitsAfter += 1
      assert.ok(result.metrics.packageTokens <= 400, `frozen task ${task.id} stays in budget`)
    }
    assert.ok(afterTokens < beforeTokens, 'packed context uses fewer tokens than the source dump')
    assert.equal(hitsAfter, hitsBefore, 'packed context keeps every required frozen fact')

    // 8. Regression R248: inherited object keys must never be read as learned term weights.
    const prototypeQuery = rankAndPack({
      query: 'constructor __proto__ release check',
      maxTokenBudget: 200,
      candidates: [
        {
          sourceType: 'knowledge',
          sourceRef: 'release/policy',
          title: 'Release policy',
          excerpt: 'release check constructor __proto__ policy',
        },
      ],
    })
    assert.ok(prototypeQuery.items.length > 0, 'prototype-key query still packs a matching item')
    for (const item of prototypeQuery.items) {
      assert.ok(Number.isFinite(item.relevance), `relevance stays finite for term ${item.title}`)
    }
    assert.ok(!prototypeQuery.package.includes('NaN'), 'package never prints NaN relevance')

    // 9. Regression R248: a damaged state file is normalized, never a crash.
    const brokenPath = join(dir, 'context-optimizer-broken.json')
    await writeFile(
      brokenPath,
      JSON.stringify({
        version: 1,
        sourceWeights: { handover: 'oops', __proto__: 5 },
        termWeights: { constructor: 4, deploy: 1.2 },
        packs: [
          {
            id: 'broken-pack',
            queryTerms: ['deploy', '__proto__'],
            items: [
              { id: 'item-1', sourceType: 'memory', sourceRef: 'm', tokens: 5, relevance: 0.5 },
              { id: 'bad', sourceType: 'not_a_source' },
            ],
          },
          { id: 5 },
        ],
        feedback: [
          { id: 'fb-broken', packId: 'broken-pack' },
          null,
          { id: 'fb-2', packId: 'broken-pack', usedItemIds: ['item-1'], outcome: 'success' },
        ],
      }),
    )
    const broken = new ContextOptimizerStore(brokenPath)
    const brokenSnapshot = await broken.experimentSnapshot()
    assert.equal(brokenSnapshot.packs, 1, 'only the valid pack survives normalization')
    assert.equal(brokenSnapshot.feedbackRecords, 2, 'valid feedback entries survive normalization')
    const brokenFeedback = await broken.applyFeedback({
      packId: 'broken-pack',
      usedItemIds: ['item-1'],
      outcome: 'success',
    })
    assert.equal(brokenFeedback.ok, true, 'feedback on a repaired state succeeds')
    assert.ok(
      Number.isFinite(brokenFeedback.weights!.termWeights.deploy ?? 1),
      'learned term weight stays finite after corrupted state',
    )
    assert.ok((brokenFeedback.weights!.termWeights.deploy ?? 1) > 1.2, 'learned weight moves from its stored value')
    assert.equal(
      Object.prototype.hasOwnProperty.call(brokenFeedback.weights!.termWeights, '__proto__'),
      false,
      'reserved key __proto__ is never stored as a weight',
    )

    // 10. Regression R248: history query searches the whole file, not only the newest limit entries.
    const searchHistory = new PromptHistoryStore(join(dir, 'prompt-history-search.jsonl'))
    await searchHistory.record({
      prompt: 'oldest needle prompt for history search',
      profile: 'coding',
      tool: 'memory_search',
      inputTokens: 5,
      outputTokens: 2,
      durationMs: 1,
      outcome: 'success',
    })
    for (let index = 0; index < 24; index += 1) {
      await searchHistory.record({
        prompt: `unrelated workspace prompt number ${index}`,
        profile: 'coding',
        tool: 'memory_search',
        inputTokens: 5,
        outputTokens: 2,
        durationMs: 1,
        outcome: 'success',
      })
    }
    type ToolHandler = (args: Record<string, unknown>) => Promise<{ content: Array<{ type: string; text?: string }> }>
    const handlers = new Map<string, ToolHandler>()
    registerContextOptimizerTool(
      {
        registerTool(name: string, _config: unknown, handler: unknown) {
          if (name === 'context_optimizer') handlers.set(name, handler as ToolHandler)
        },
      } as never,
      { promptHistory: searchHistory } as unknown as ContextOptimizerDeps,
      { sessionId: 'ses-history-search', agent: 'tester' } as never,
    )
    const historyHandler = handlers.get('context_optimizer')
    assert.ok(historyHandler, 'context_optimizer tool registered')
    const historyReply = await historyHandler({ action: 'history', query: 'needle', limit: 5 })
    const historyBody = JSON.parse(
      historyReply.content.map((part: { type: string; text?: string }) => part.text ?? '').join('\n'),
    )
    assert.equal(historyBody.ok, true)
    assert.equal(historyBody.count, 1, 'history query finds the oldest matching entry beyond the newest limit')
    assert.ok(historyBody.entries[0].snippet.includes('needle'))

    // Exercise the registered pack handler, including a failed RAG read.
    const emptyList = async () => []
    const { RagStore } = await import('../agent-env-mcp-server/src/store/rag.js')
    const { config } = await import('../agent-env-mcp-server/src/config.js')
    const rag = new RagStore(join(dir, 'evidence.json'), { ...config, workspaceDir: dir })
    await rag.init()
    const notes: { key: string; excerpt: string }[] = []
    const sources = {
      config: {}, optimizer, rag,
      secrets: { rawValues: emptyList },
      promptHistory: { list: async () => ({ entries: [], skippedLines: 0 }) },
      handovers: { list: emptyList }, coordinationHub: { listHandoffCapsules: emptyList },
      traces: { read: emptyList }, memory: { search: async () => ({ hits: notes }), list: emptyList },
      reflections: { list: emptyList }, groundedReflections: { list: async () => ({ records: [] }) },
      skills: { list: emptyList }, knowledgeVault: { listEntries: emptyList },
    }
    const packHandlers = new Map<string, ToolHandler>()
    registerContextOptimizerTool({
      registerTool(name: string, _schema: unknown, handler: ToolHandler) { packHandlers.set(name, handler) },
    } as never, sources as unknown as ContextOptimizerDeps, { sessionId: 'test', agent: 'tester' } as never)
    const queryPack = async (query: string) => {
      const result = await packHandlers.get('context_optimizer')!({ action: 'pack', query, tokenBudget: 600 })
      const data = JSON.parse(result.content[0]!.text!)
      assert.equal(data.ok, true, result.content[0]!.text)
      return data
    }
    assert.equal((await queryPack('storage retention')).rag.status, 'empty_index')
    await rag.ingestText({ title: 'policy', sourcePath: 'docs/policy.md',
      content: 'Storage retention policy\nRemove backups after 21 days.' })
    const found = await queryPack('storage retention')
    assert.deepEqual(found.rag, { status: 'included', retrieved: 1, included: 1 })
    assert.match(found.package, /L1-L2: docs\/policy\.md/)
    assert.match(found.package, /21 days/)
    await rag.ingestText({ title: 'policy', sourcePath: 'docs/policy.md',
      content: '\n\nStorage retention policy\nRemove backups after 21 days.\n' })
    const moved = await queryPack('storage retention')
    assert.match(moved.package, /L3-L4: docs\/policy\.md/)
    assert.match(moved.package, /21 days/)
    assert.equal((await queryPack('lunar orbit')).rag.status, 'no_match')
    // The ranker must preserve the alias match already found by RAG.
    await rag.ingestText({ title: 'limits', content: 'MAX = 7' })
    const aliasPack = await queryPack('maximum')
    assert.match(aliasPack.package, /MAX = 7/)
    assert.equal(aliasPack.rag.status, 'included')
    const weak = await queryPack('storage orbit lunar telescope crater satellite comet planet galaxy stars sky asteroid')
    assert.deepEqual(weak.rag, { status: 'excluded', retrieved: 1, included: 0 })
    rag.search = async () => { throw new Error('confidential-index-error') }
    notes.push({ key: 'storage', excerpt: 'Storage retention follows the local backup schedule.' })
    const degraded = await queryPack('storage retention')
    assert.match(degraded.package, /local backup schedule/)
    assert.deepEqual(degraded.rag, { status: 'unavailable', retrieved: null, included: 0 })
    assert.doesNotMatch(JSON.stringify(degraded), /confidential-index-error/)

    const { MemoryStore } = await import('../agent-env-mcp-server/src/store/memory.js')
    const facts = new MemoryStore(join(dir, 'facts'))
    await facts.init()
    await facts.save('old', 'The office city is Rome.', ['verified', 'fact'])
    await facts.save('new', 'The office city is Milan.', ['fact'])
    Object.assign(sources, { memory: facts })
    const currentFacts = await queryPack('office city')
    assert.match(currentFacts.package, /Milan/)
    assert.doesNotMatch(JSON.stringify(currentFacts.items), /Rome/)
    assert.equal((await facts.list()).length, 2, 'historical notes stay available for inspection')

    // R261 regression: a query also finds a match older than the newest 500 entries.
    const bulkLines = Array.from({ length: 600 }, (_, index) =>
      JSON.stringify({
        version: 1,
        id: `ph_bulk_${index}`,
        ts: '2026-12-02T00:00:00.000Z',
        contentHash: 'b'.repeat(64),
        snippet: `bulk unrelated prompt number ${index}`,
        profile: 'coding',
        tool: 'memory_search',
        toolsUsed: ['memory_search'],
        inputTokens: 5,
        outputTokens: 2,
        durationMs: 1,
        outcome: 'success',
        source: 'tool_call',
      }),
    )
    await appendFile(searchHistory.filePath, `${bulkLines.join('\n')}\n`)
    const deepReply = await historyHandler({ action: 'history', query: 'needle', limit: 5 })
    const deepBody = JSON.parse(
      deepReply.content.map((part: { type: string; text?: string }) => part.text ?? '').join('\n'),
    )
    assert.equal(deepBody.ok, true)
    assert.equal(deepBody.count, 1, 'history query searches past the newest 500 entries')
    assert.ok(deepBody.entries[0].snippet.includes('needle'))

    // R282 (T74): every USD number in the context cost model recomputes from
    // the stated tokens and cache multipliers (internal helper, no new suite).
    {
      const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
      const costDoc = await readFile(join(consoleRoot, 'docs', 'context-cost-model.md'), 'utf8')
      const costCheck = checkContextCostModel(costDoc)
      assert.equal(
        costCheck.ok,
        true,
        `context cost figures must recompute within a cent: ${costCheck.mismatches.join('; ')}`,
      )
      assert.ok(costCheck.docFigures.length > 50, 'the doc carries the USD figures')
      assert.ok(costDoc.includes('context-cost-check.mts'), 'the doc names the internal check script')
      assert.ok(costDoc.includes('387-tool catalogue'), 'the doc keeps the script out of the tool catalogue')
      assert.ok(costDoc.includes('T56 stays linear until D13'), 'T56 stays linear until D13')
    }

    // R290 (T79): prefix hash file and the live-check helper rules.
    {
      const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
      const repoRoot = join(consoleRoot, '..')
      const readme = await readFile(join(repoRoot, 'README.md'), 'utf8')
      const discovery = await readFile(join(consoleRoot, 'docs', 'tool-discovery.md'), 'utf8')
      const costDoc = await readFile(join(consoleRoot, 'docs', 'context-cost-model.md'), 'utf8')
      const hashes = JSON.parse(
        await readFile(join(consoleRoot, 'scripts', 'context-cost-prefix-hashes.json'), 'utf8'),
      ) as PrefixHashFile
      const consoleVersion = (
        JSON.parse(await readFile(join(consoleRoot, 'package.json'), 'utf8')) as { version: string }
      ).version
      const profileTable = parseProfileTable(readme)
      const discoveryCost = parseToolDiscoveryCostTable(discovery)
      assert.equal(hashes.version, consoleVersion, 'prefix hashes were recorded for the current version')
      assert.match(hashes.note, /real release/, 'the hash file says when to update it')
      assert.equal(PROFILE_IDS.length, 7, 'the live check covers all 7 profiles')
      for (const profile of PROFILE_IDS) {
        const row = hashes.profiles[profile]
        assert.ok(row, `prefix hash file has ${profile}`)
        assert.match(row.hash, /^[0-9a-f]{64}$/, `${profile} hash is SHA-256`)
        assert.equal(row.tokens, profileTable[profile]?.tokens, `${profile} tokens match the README profile table`)
        assert.equal(row.tools, profileTable[profile]?.tools, `${profile} entries match the README profile table`)
      }
      assert.equal(discoveryCost.gatewayTools, 5, 'tool-discovery.md gateway tools parse')
      assert.equal(discoveryCost.fullTools, 387, 'tool-discovery.md full tools parse')

      const measurements: ProfileMeasurement[] = PROFILE_IDS.map((profile) => ({
        profile,
        tools: hashes.profiles[profile].tools,
        bytes: hashes.profiles[profile].bytes,
        tokens: hashes.profiles[profile].tokens,
        estimate:
          profile === 'gateway'
            ? discoveryCost.gatewaySchemaTokens!
            : profile === 'full'
              ? discoveryCost.fullSchemaTokens!
              : hashes.profiles[profile].tokens,
        hash: hashes.profiles[profile].hash,
        orderStable: true,
        restartStable: true,
      }))
      const pass = checkLiveProfileReport({ measurements, profileTable, discoveryCost, expectedHashes: hashes, version: consoleVersion })
      assert.equal(pass.ok, true, `live helper passes on the checked-in hashes: ${pass.mismatches.join('; ')}`)

      const changed = measurements.map((row) =>
        row.profile === 'gateway' ? { ...row, hash: prefixHash([{ name: 'changed' }]) } : row,
      )
      const sameVersion = checkLiveProfileReport({ measurements: changed, profileTable, discoveryCost, expectedHashes: hashes, version: consoleVersion })
      assert.equal(sameVersion.ok, false, 'a changed prefix hash fails while the version did not change')
      assert.ok(sameVersion.mismatches.some((line) => line.includes('version stayed')), 'the mismatch names the unchanged version')
      const bumped = checkLiveProfileReport({ measurements: changed, profileTable, discoveryCost, expectedHashes: hashes, version: '9.9.9' })
      assert.equal(bumped.ok, true, 'a changed hash with a changed version is a note, not a failure')
      assert.ok(bumped.notes.length > 0, 'the version change is reported as a note')

      assert.ok(Math.abs(cacheCostPer1000(190_601, 1) - 819.5843) < 0.001, 'gateway/full cache formula stays T74-consistent')
      assert.ok(costDoc.includes('Live prefix check (R290 / T79)'), 'the cost model records the live check')
      assert.ok(costDoc.includes('context-cost-prefix-hashes.json'), 'the cost model names the hash file')
      assert.ok(costDoc.includes('plus or minus 1 token'), 'the cost model states the token tolerance')
    }

    // R399 (T128): host-practice progressive discovery regression.
    {
      const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
      const result = await runProgressiveDiscoveryCheck()
      assert.equal(result.band.window, 200_000, 'the reference window stays 200,000 tokens')
      assert.ok(
        result.gatewayTokens >= result.band.min && result.gatewayTokens <= result.band.max,
        `gateway tokens ${result.gatewayTokens} must be inside ${result.band.min}..${result.band.max}`,
      )
      assert.equal(result.order.identical, true, 'tool order is identical across two fresh processes')
      for (const profile of PROFILE_IDS) {
        assert.match(result.hashesBefore[profile] ?? '', /^[a-f0-9]{64}$/, `${profile} hash is SHA-256`)
        assert.equal(
          result.hashesBefore[profile],
          result.hashesAfter[profile],
          `${profile} prefix hash must stay the same after search/describe`,
        )
      }
      assert.equal(result.hashesMatchExpected, true, 'all 7 prefix hashes match the checked-in file')
      assert.equal(result.append.searchFound, true, 'real upstream stub tool is found by tool_search')
      assert.equal(result.append.described, true, 'real upstream stub tool is described by tool_describe')
      assert.equal(result.append.prefixUnchanged, true, 'append keeps the existing tool prefix unchanged')
      assert.equal(result.append.toolsListUnchanged, true, 'discovery does not alter static tools/list')
      assert.equal(result.append.index, result.append.baseCount, 'discovered tool appends at the end')
      const docs = await readFile(join(consoleRoot, 'docs', 'mcp-conformance.md'), 'utf8')
      assert.ok(
        docs.includes('npx tsx scripts/progressive-discovery-check.mts'),
        'conformance docs give one copyable progressive discovery command',
      )
      console.log(
        `PASS R399 progressive discovery: tokens=${result.gatewayTokens} band=${result.band.min}..${result.band.max} ` +
          `order=identical hashes=7 sameBeforeAfter=yes append=${result.append.tool}@${result.append.index} prefix=unchanged`,
      )
    }

    process.stdout.write(
      `PASS R225 context optimizer: budget=ok dedupe=ok citations=ok redaction=ok feedback=ok empty=ok frozenTasks=${frozenTasks.length} beforeTokens=${beforeTokens} afterTokens=${afterTokens} hitsBefore=${hitsBefore} hitsAfter=${hitsAfter}\n`,
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

await main()

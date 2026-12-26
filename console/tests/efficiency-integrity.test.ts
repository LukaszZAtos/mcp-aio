import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../agent-env-mcp-server/src/config.js'
import { AgentEfficiencyHubStore } from '../agent-env-mcp-server/src/store/agent-efficiency-hub.js'
import { ArtifactSpillStore } from '../agent-env-mcp-server/src/store/artifacts.js'
import type { KnowledgeVaultStore } from '../agent-env-mcp-server/src/store/cost-attribution-vault.js'
import type { MemoryStore } from '../agent-env-mcp-server/src/store/memory.js'
import { OutcomeStore } from '../agent-env-mcp-server/src/store/outcomes.js'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'

const home = await mkdtemp(join(tmpdir(), 'efficiency-integrity-'))
async function load() {
  const store = new AgentEfficiencyHubStore(home)
  await store.init()
  return store
}
try {
  // Multiple batches, including a warm read cache and two distinct owners.
  const burstDir = join(home, 'trace-burst')
  const burst = new TraceStore(burstDir)
  const base = { sessionId: 'test', agent: 'test', kind: 'custom', status: 'ok' } as const
  burst.record({ ...base, id: 'initial' })
  assert.equal((await burst.read()).length, 1)
  const ids = Array.from({ length: 135 }, (_, i) =>
    burst.record({ ...base, id: String(i), tokenId: i % 2 ? 'odd' : 'even' }).id)
  await burst.waitForPendingStrict()
  const persisted = (await readFile(join(burstDir, 'events.jsonl'), 'utf8')).trim().split('\n')
  assert.deepEqual(persisted.map(line => JSON.parse(line).id), ['initial', ...ids])
  const visible = { access: { ownerId: 'odd' } }
  const odd = ids.filter((_, i) => i % 2).reverse()
  for (const store of [burst, new TraceStore(burstDir)]) {
    assert.deepEqual((await store.read(visible)).map(e => e.id), odd)
  }
  burst.record({ ...base, id: 'before' })
  burst.record({ ...base, id: 'malformed', meta: { invalid: BigInt(1) } })
  burst.record({ ...base, id: 'after' })
  await assert.rejects(burst.waitForPendingStrict(), /serialize a BigInt/)
  burst.record({ ...base, id: 'recovered' })
  await burst.waitForPendingStrict()
  assert.deepEqual((await burst.read({ limit: 3 })).map(e => e.id), ['recovered', 'after', 'before'])

  const fresh = (await load()).getOverviewReport()
  assert.equal(fresh.summary.totalEfficiencyInvocations, 0)
  assert.equal(fresh.summary.totalTokensSavedByHub, 0)
  assert.equal(fresh.summary.averageGroundingScorePct, null)
  assert.equal(fresh.hypotheses.length, 0)
  const legacy: Record<string, number[]> = {
    fuzzy_ast_patch: [14, 34200, 11], symbol_skeleton_indexer: [29, 148500, 6],
    pre_exec_dry_run: [18, 21600, 9], hypothesis_ledger: [23, 31850, 15],
    budgeted_context_packer: [35, 89400, 8], anti_hallucination_grounding: [19, 15200, 12],
    adaptive_model_tier_router: [41, 64000, 5], malformed_json_auto_repair: [24, 28800, 24],
    resumable_checkpoint_cursor: [16, 42000, 10], idempotency_side_effect_guard: [27, 19500, 15],
  }
  await writeFile(join(home, 'agent-efficiency-hub.json'), JSON.stringify({
    hypotheses: [{ id: 'real', status: 'untested', hypothesisStatement: 'real observation' }],
    recentDryRuns: [{ id: 'dryrun_seed_01', createdAt: '2026-12-07T09:15:00.000Z' }],
    pillarStats: Object.fromEntries(Object.entries(legacy).map(([id, [usageCount, tokensSavedTotal, preventedFailuresTotal]]) =>
      [id, { usageCount, tokensSavedTotal, preventedFailuresTotal }])),
  }))
  const migrated = await load()
  const report = migrated.getOverviewReport()
  assert.equal(report.summary.totalEfficiencyInvocations, 1)
  assert.equal(report.summary.totalTokensSavedByHub, 850)
  assert.equal(report.summary.totalPreventedAgentFailures, 1)
  assert.equal(report.hypotheses[0]?.id, 'real')
  assert.equal(report.recentDryRuns.length, 0)
  await migrated.manageHypothesisLedger({ action: 'propose', hypothesisStatement: 'another observation' })
  const reloaded = (await load()).getOverviewReport()
  assert.equal(reloaded.summary.totalEfficiencyInvocations, 2)
  assert.equal(reloaded.hypotheses.length, 2)

  // R204: workspace source files over the hub limit fail with a clear error before readFile.
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const bigSource = join(workspace, 'big.ts')
  await writeFile(bigSource, 'export const x = 1\n', 'utf8')
  await truncate(bigSource, 4096)
  const prevLimit = process.env.AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES
  process.env.AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES = '1024'
  try {
    const cfg = { ...config, workspaceDir: workspace }
    await assert.rejects(
      () => migrated.fuzzyPatchFile(cfg, { path: 'big.ts', targetBlock: 'x', replacementBlock: 'y' }),
      (error: unknown) => error instanceof Error && /too large/i.test(error.message) && /AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES/.test(error.message),
    )
    await assert.rejects(
      () => migrated.extractSymbolSkeleton(cfg, { path: 'big.ts' }),
      (error: unknown) => error instanceof Error && /too large/i.test(error.message) && /AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES/.test(error.message),
    )
  } finally {
    if (prevLimit === undefined) delete process.env.AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES
    else process.env.AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES = prevLimit
  }

  // Regression: workspace path guards must refuse symlinks and absolute paths
  // outside the workspace for fuzzy patch, skeleton extraction and dry-run.
  const outsideSource = 'export function outsideCode() { return 1 }\n'
  const outsidePath = join(home, 'outside-code.ts')
  await writeFile(outsidePath, outsideSource, 'utf8')
  await symlink(outsidePath, join(workspace, 'escape.ts'))
  const guardedCfg = { ...config, workspaceDir: workspace }
  await assert.rejects(
    () =>
      migrated.fuzzyPatchFile(guardedCfg, {
        path: 'escape.ts',
        targetBlock: 'export function outsideCode() { return 1 }',
        replacementBlock: 'export function outsideCode() { return 2 }',
        applyToDisk: true,
      }),
    (error: unknown) => error instanceof Error && /symbolic link|escapes allowed root/i.test(error.message),
    'fuzzy patch must not follow a workspace symlink',
  )
  assert.equal(await readFile(outsidePath, 'utf8'), outsideSource, 'a rejected fuzzy patch must not change the outside file')
  // Exact patch replacement text must be literal, not a String.replace pattern.
  const literalPatchPath = join(workspace, 'literal-patch.ts')
  await writeFile(literalPatchPath, 'export const value = 1\n', 'utf8')
  const literalPatch = await migrated.fuzzyPatchFile(guardedCfg, {
    path: 'literal-patch.ts',
    targetBlock: 'export const value = 1',
    replacementBlock: 'export const value = "$& $$ $1"',
    applyToDisk: true,
  })
  assert.equal(literalPatch.matched, true)
  assert.equal(literalPatch.matchStrategy, 'exact')
  assert.equal(await readFile(literalPatchPath, 'utf8'), 'export const value = "$& $$ $1"\n')
  await assert.rejects(
    () => migrated.extractSymbolSkeleton(guardedCfg, { path: 'escape.ts' }),
    (error: unknown) => error instanceof Error && /symbolic link|escapes allowed root/i.test(error.message),
    'symbol skeleton must not follow a workspace symlink',
  )
  await assert.rejects(
    () => migrated.extractSymbolSkeleton(guardedCfg, { path: outsidePath }),
    (error: unknown) => error instanceof Error && /symbolic link|escapes allowed root/i.test(error.message),
    'symbol skeleton must not read an absolute path outside the workspace',
  )
  const dryRun = await (await load()).simulateDryRunPlan(
    {
      cfg: guardedCfg,
      policies: { evaluateToolCall: async () => ({ action: 'allow', riskLevel: 'low', rule: { description: 'allowed' } }) } as never,
      orchestrator: { checkWriteAccess: async () => ({ allowed: true }) } as never,
    },
    { plannedSteps: [{ tool: 'fs_read', args: { path: outsidePath } }] },
  )
  assert.equal(dryRun.steps[0]?.fileExistsOnDisk, false, 'dry-run must not confirm files outside the workspace')

  // R451 / T176: grounding verifier checks path:line, turn URLs, outcome ids and unsupported sentences offline.
  const groundingHub = await load()
  const groundingWorkspace = join(home, 'grounding-workspace')
  await mkdir(join(groundingWorkspace, 'src'), { recursive: true })
  await writeFile(join(groundingWorkspace, 'src', 'demo.ts'), 'line one\nline two\nline three\n', 'utf8')
  const groundingCfg = { ...config, workspaceDir: groundingWorkspace }
  const groundArtifacts = new ArtifactSpillStore(join(home, 'grounding-artifacts'))
  const groundOutcomes = new OutcomeStore(join(home, 'grounding-outcomes.jsonl'))
  const groundTraces = new TraceStore(join(home, 'grounding-traces'))
  await Promise.all([groundArtifacts.init(), groundOutcomes.init(), groundTraces.init()])
  const memoryStub = { list: async () => [] } as unknown as MemoryStore
  const vaultStub = { listEntries: async () => [] } as unknown as KnowledgeVaultStore
  const groundingDeps = {
    cfg: groundingCfg,
    memory: memoryStub,
    knowledgeVault: vaultStub,
    outcomes: groundOutcomes,
    artifacts: groundArtifacts,
    traces: groundTraces,
  }
  const spilled = await groundArtifacts.spill({
    tool: 'web_fetch',
    sessionId: 'ground-test',
    agent: 'test',
    argsPreview: '{"url":"https://artifact.example.com/page"}',
    content: 'Fetched https://artifact.example.com/page and https://artifact.example.com/second',
    inlineCharsReturned: 10,
  })
  groundTraces.record({
    sessionId: 'ground-test',
    agent: 'test',
    kind: 'tool',
    tool: 'http_request',
    status: 'ok',
    args: JSON.stringify({ url: 'https://trace.example.com/data' }),
  })
  await groundTraces.waitForPending()
  const recordedOutcome = await groundOutcomes.record({
    source: 'test',
    kind: 'test_run',
    outcome: 'success',
    evidence: { runId: 'trun_ground_offline_001' },
  })
  const outcomeId = recordedOutcome.record.id

  const legacyGrounding = await groundingHub.verifyReferenceGrounding(groundingDeps, {
    draftText: 'Sprawdzono package.json oraz narzędzie env_overview.',
  })
  assert.equal(legacyGrounding.hallucinatedCount, 0)
  assert.equal(legacyGrounding.unsupportedCount, 0)
  assert.equal(legacyGrounding.unsupportedSentences.length, 0)
  assert.equal(legacyGrounding.isSafeToPublish, true)

  const groundingOutside = join(home, 'grounding-outside.ts')
  await writeFile(groundingOutside, 'line one\nline two\n', 'utf8')
  await symlink(groundingOutside, join(groundingWorkspace, 'outside-link.ts'))
  const pathEscapeReport = await groundingHub.verifyReferenceGrounding(groundingDeps, {
    draftText: 'Files checked.',
    explicitFilePaths: ['outside-link.ts', groundingOutside],
  })
  assert.equal(
    pathEscapeReport.verifiedReferences.filter((ref) => ref.refType === 'file_path').length,
    0,
    'grounding must not verify symlinks or absolute paths outside the workspace',
  )
  assert.ok(pathEscapeReport.hallucinatedReferences.some((ref) => ref.refType === 'file_path' && ref.rawReference === 'outside-link.ts'))
  assert.ok(pathEscapeReport.hallucinatedReferences.some((ref) => ref.refType === 'file_path' && ref.rawReference === groundingOutside))
  assert.equal(
    legacyGrounding.summary,
    `All references (${legacyGrounding.verifiedCount}/${legacyGrounding.totalReferencesChecked}) were confirmed in the workspace and the MCP registries.`,
  )

  const lineReport = await groundingHub.verifyReferenceGrounding(groundingDeps, {
    draftText:
      'Value is in src/demo.ts:2. Guard is in src/demo.ts:1-3. Broken line src/demo.ts:99. Broken range src/demo.ts:2-8. Missing file src/missing.ts:1.',
  })
  const verifiedLines = lineReport.verifiedReferences.filter((ref) => ref.refType === 'file_line')
  assert.deepEqual(verifiedLines.map((ref) => ref.rawReference), ['src/demo.ts:2', 'src/demo.ts:1-3'])
  const badLine = lineReport.unsupportedReferences.find((ref) => ref.rawReference === 'src/demo.ts:99')
  const badRange = lineReport.unsupportedReferences.find((ref) => ref.rawReference === 'src/demo.ts:2-8')
  const missingLineFile = lineReport.unsupportedReferences.find((ref) => ref.rawReference === 'src/missing.ts:1')
  assert.equal(badLine?.reason, 'line_out_of_range')
  assert.equal(badLine?.lineCount, 3)
  assert.equal(badRange?.reason, 'line_out_of_range')
  assert.equal(missingLineFile?.reason, 'file_missing')
  assert.ok(missingLineFile?.closestValidSuggestion)
  assert.equal(lineReport.isSafeToPublish, false)
  assert.equal(lineReport.unsupportedCount, 6)
  assert.ok(lineReport.unsupportedSentences.some((item) => item.sentence === 'Broken line src/demo.ts:99.'))

  const urlPass = await groundingHub.verifyReferenceGrounding(groundingDeps, {
    draftText:
      'Web source https://web.example.com/result is listed. Artifact source https://artifact.example.com/page is fetched. Trace source https://trace.example.com/data is recorded.',
    explicitSourceUrls: ['https://web.example.com/result'],
  })
  const verifiedUrls = urlPass.verifiedReferences.filter((ref) => ref.refType === 'url')
  assert.equal(verifiedUrls.length, 3)
  assert.equal(verifiedUrls.find((ref) => ref.rawReference === 'https://web.example.com/result')?.verificationSource, 'explicitSourceUrls')
  assert.ok(verifiedUrls.find((ref) => ref.rawReference === 'https://artifact.example.com/page')?.verificationSource.includes('artifact_store'))
  assert.ok(verifiedUrls.find((ref) => ref.rawReference === 'https://trace.example.com/data')?.verificationSource.includes('http_trace'))
  assert.equal(urlPass.isSafeToPublish, true)
  assert.equal(urlPass.unsupportedSentences.length, 0)
  assert.equal(urlPass.sourceCoverage.find((item) => item.source === 'web_result')?.available, true)

  const urlFail = await groundingHub.verifyReferenceGrounding(groundingDeps, {
    draftText: 'See https://invented.example.com/fake for data.',
    explicitSourceUrls: ['https://web.example.com/result'],
  })
  const badUrl = urlFail.unsupportedReferences.find((ref) => ref.rawReference === 'https://invented.example.com/fake')
  assert.equal(badUrl?.refType, 'url')
  assert.equal(badUrl?.reason, 'url_not_in_turn_sources')
  assert.equal(urlFail.unsupportedSentences[0]?.sentence, 'See https://invented.example.com/fake for data.')
  assert.equal(urlFail.unsupportedSentences[0]?.status, 'unsupported')
  assert.equal(urlFail.isSafeToPublish, false)

  const idPass = await groundingHub.verifyReferenceGrounding(groundingDeps, {
    draftText: `Outcome ${outcomeId}, run trun_ground_offline_001 and artifact ${spilled.artifact.id} exist.`,
  })
  assert.ok(idPass.verifiedReferences.some((ref) => ref.refType === 'outcome_id' && ref.rawReference === outcomeId))
  assert.ok(idPass.verifiedReferences.some((ref) => ref.refType === 'test_run_id' && ref.rawReference === 'trun_ground_offline_001'))
  assert.ok(idPass.verifiedReferences.some((ref) => ref.refType === 'artifact_id' && ref.rawReference === spilled.artifact.id))
  assert.equal(idPass.isSafeToPublish, true)

  const idFail = await groundingHub.verifyReferenceGrounding(groundingDeps, {
    draftText: 'Outcome out_ffffffffffffffff, run trun_missing_ground_001 and artifact art_ffffffffffffffff do not exist.',
  })
  assert.ok(idFail.unsupportedReferences.some((ref) => ref.refType === 'outcome_id' && ref.reason === 'outcome_id_not_found'))
  assert.ok(idFail.unsupportedReferences.some((ref) => ref.refType === 'test_run_id' && ref.reason === 'test_run_id_not_found'))
  assert.ok(idFail.unsupportedReferences.some((ref) => ref.refType === 'artifact_id' && ref.reason === 'artifact_id_not_found'))
  assert.equal(idFail.unsupportedSentences[0]?.status, 'unsupported')
  assert.equal(idFail.isSafeToPublish, false)

  const bareGrounding = await groundingHub.verifyReferenceGrounding(
    { cfg: groundingCfg, memory: memoryStub, knowledgeVault: vaultStub },
    { draftText: 'See https://nowhere.example.com/a and outcome out_ffffffffffffffff.' },
  )
  assert.ok(bareGrounding.unverifiableReferences.some((ref) => ref.refType === 'url' && ref.reason === 'url_sources_unavailable'))
  assert.ok(bareGrounding.unverifiableReferences.some((ref) => ref.refType === 'outcome_id' && ref.reason === 'outcome_ledger_unavailable'))
  assert.equal(bareGrounding.verifiedCount, 0)
  assert.equal(bareGrounding.isSafeToPublish, false)
  assert.ok(bareGrounding.sourceCoverage.every((item) => item.available === false))

  const sentenceReport = await groundingHub.verifyReferenceGrounding(groundingDeps, {
    draftText: 'package.json exists.\nThis plain claim has no matching source in the turn.',
  })
  assert.equal(sentenceReport.unsupportedSentences.length, 1)
  assert.equal(sentenceReport.unsupportedSentences[0]?.sentence, 'This plain claim has no matching source in the turn.')
  assert.equal(sentenceReport.unsupportedSentences[0]?.status, 'unsupported')
  assert.ok(sentenceReport.summary.includes('"This plain claim has no matching source in the turn."'))
  assert.equal(sentenceReport.unsupportedCount, 1)
  assert.equal(sentenceReport.isSafeToPublish, false)

  const manyPaths = Array.from({ length: 60 }, (_, index) => `src/missing_${index}.ts`).join(' ')
  const boundedGrounding = await groundingHub.verifyReferenceGrounding(groundingDeps, { draftText: manyPaths })
  assert.equal(boundedGrounding.hallucinatedReferences.length, 50)
  assert.equal(boundedGrounding.truncated, true)
  assert.ok(boundedGrounding.summary.includes('capped at 50 references'))
  assert.equal(boundedGrounding.isSafeToPublish, false)

  console.log('PASS empty efficiency metrics, legacy demo removal, real usage preserved after restart, bounded workspace reads, R451 grounding checks')
} finally {
  await rm(home, { recursive: true, force: true })
}

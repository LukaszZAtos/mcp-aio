import { AgentCoordinationAndEnvHubStore } from '../agent-env-mcp-server/src/store/agent-coordination-hub.js'
import { skillHistory } from '../src/lib/skill-history.js'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { approvedVersion, recommendSkill, searchSkillsLocalVector } from '../agent-env-mcp-server/src/lib/skill-vectors.js'
import { extractConcepts, recommendSkill as consoleRecommendSkill } from '../src/lib/skill-recommend.js'
import { evaluateSkillRun, skillMarkerOf } from '../agent-env-mcp-server/src/lib/skill-run.js'
import { SkillStore, type SkillRecord } from '../agent-env-mcp-server/src/store/skills.js'
import { importSkillEntry } from '../agent-env-mcp-server/src/sources/import.js'

assert.deepEqual(skillHistory(undefined), [])
assert.deepEqual(skillHistory([null, {}, { successful: 'false' }]), [])
const at = '2026-12-20T05:30:00Z'
assert.deepEqual(skillHistory([
  { at, successful: true, reasons: [] },
  { at, successful: false, reasons: ['no_calls', 'run_error', 'run_error'] },
  { at: 'invalid', successful: false, reasons: ['constructor', 'unknown'] },
]), [
  { at: null, labels: ['skills.history.failed'] },
  { at, labels: ['skills.history.noCalls', 'skills.history.runError'] },
  { at, labels: ['skills.history.success'] },
])
assert.equal(skillHistory(Array(11).fill({ successful: false })).length, 10)

const batch = {
  id: 'batch', kind: 'session-end', ts: '', status: 'ok' as const, resultTokens: 140,
  meta: { calls: 2, callResultTokens: [70, 70] },
}
const budget = { perCallTokens: 100 }
const scored = evaluateSkillRun(batch, budget)
assert.equal(scored.successful, true)
assert.equal(scored.costTokens, 140)
for (const callResultTokens of [[101, 39], [70], [1, 1], [141, -1], undefined]) {
  assert.deepEqual(evaluateSkillRun({ ...batch, meta: { calls: 2, callResultTokens } }, budget).reasons, ['token_budget_exceeded'])
}
for (const [runLimit, reason] of [['steps', 'step_limit'], ['duration', 'duration_limit'], ['tokens', 'token_budget_exceeded']]) {
  const stopped = { ...batch, status: 'error' as const, meta: { ...batch.meta, runLimit } }
  assert.deepEqual(evaluateSkillRun(stopped, budget).reasons, [reason])
  const withError = evaluateSkillRun({ ...stopped, meta: { ...stopped.meta, failedTool: true } }, budget)
  assert.ok(withError.reasons.includes('tool_error'))
}

const interrupted = { ...batch, status: 'error' as const }
for (const [failedTool, expected] of [
  [false, ['user_cancelled']],
  [true, ['tool_error', 'user_cancelled']],
  [undefined, ['tool_error', 'user_cancelled']],
] as const) {
  const meta = { ...batch.meta, failedTool, cancelledByUser: true }
  assert.deepEqual(evaluateSkillRun({ ...interrupted, meta }, budget).reasons, expected)
}
const providerFailure = { ...interrupted, meta: { ...batch.meta, failedTool: false } }
assert.deepEqual(evaluateSkillRun(providerFailure, budget).reasons, ['run_error'])
assert.deepEqual(evaluateSkillRun({ ...providerFailure, kind: 'tool-call' }, budget).reasons, ['tool_error', 'token_budget_exceeded'])

const make = (slug: string) => ({
  slug, name: slug, description: '', instructions: '', latestVersion: 'v1', updatedAt: '2026-01-02T00:00:00Z',
} as SkillRecord)
const skills = ['frontend-design', 'doc-coauthoring', 'sqlite-rag-schema-migration'].map(make)
assert.equal(recommendSkill(skills, 'Zbuduj landing page w React')?.skill.slug, 'frontend-design')
assert.equal(recommendSkill(skills, 'Napisz dokumentację techniczną projektu')?.skill.slug, 'doc-coauthoring')
assert.deepEqual(searchSkillsLocalVector(skills, 'Jaka jest pogoda jutro?', 3), [])
assert.equal(recommendSkill([make('frontend-design-one'), make('frontend-design-two')], 'frontend design'), null)
assert.equal(recommendSkill([make('a-b')], '!!!'), null)
assert.equal(recommendSkill([make('build')], 'build a tree'), null)
assert.equal(recommendSkill([make('x')], 'calculate x plus y'), null)
assert.equal(recommendSkill([make('x')], 'x')?.similarity, 1)
const versions = [make('api-v-1'), make('api-v-2')]
assert.equal(recommendSkill(versions, 'Compare api-v-1 and api-v-2'), null)
assert.equal(recommendSkill(versions, 'Use api-v-2')?.skill.slug, 'api-v-2')
assert.equal(recommendSkill(versions, 'Use api-v-1')?.skill.slug, 'api-v-1')
assert.equal(recommendSkill(versions, 'Use api-v-3'), null)
assert.equal(recommendSkill([make('api-v2')], 'Use api-v1'), null)
// A versioned mention is one choice even when the base skill is installed.
const apiFamily = [make('api'), ...versions, make('api-client')]
for (const query of ['Użyj api-v-2', 'Use api v2', 'API_V_2']) {
  assert.equal(recommendSkill(apiFamily, query)?.skill.slug, 'api-v-2')
}
assert.equal(recommendSkill([make('api-v2')], 'Użyj api-v-2')?.similarity, 1)
assert.equal(recommendSkill(apiFamily, 'Użyj api-v-3'), null)
assert.equal(recommendSkill(apiFamily, 'Compare api and api-v-2'), null)
assert.equal(recommendSkill(apiFamily, 'Porównaj api-v-2 i api'), null)
assert.equal(recommendSkill(apiFamily, 'Use api')?.skill.slug, 'api')
for (const query of ['Skip api-v-2', 'Bez użycia API_V_2', 'What does api v2 do?', 'Pomiń skilla api-v2',
  'How can I use api-v2?', 'I need help with api-v2', 'Stop using api-v2', 'Not using api-v2']) {
  assert.equal(searchSkillsLocalVector(apiFamily, query, 1)[0]?.skill.slug, 'api-v-2')
  assert.equal(recommendSkill(apiFamily, query), null, query)
  assert.equal(consoleRecommendSkill(apiFamily, query), null, query)
}
for (const query of ['Run api-v2 without saving files', 'Proszę użyć api-v-2', 'skill: api-v2']) {
  assert.equal(recommendSkill(apiFamily, query)?.skill.slug, 'api-v-2')
}
const approval = [{ slug: skills[0].slug, promotedAt: '2026-01-03T00:00:00Z' }]
assert.equal(approvedVersion(skills[0], []), null)
assert.equal(approvedVersion(skills[0], approval), 'v1')
assert.equal(approvedVersion(skills[0], [{ ...approval[0], skillVersion: 'v2' }]), null)
assert.equal(approvedVersion(skills[0], [{ ...approval[0], skillUpdatedAt: '2026-01-01T00:00:00Z' }]), null)
assert.equal(approvedVersion({ ...skills[0], updatedAt: '2026-01-04T00:00:00Z' }, approval), null)
const event = { id: '1', ts: '', status: 'ok' as const, meta: { skillSlug: 'demo' } }
assert.equal(skillMarkerOf({ ...event, kind: 'session-start' }), null)
assert.equal(skillMarkerOf({ ...event, kind: 'session-end' })?.slug, 'demo')

const original = globalThis.fetch
try {
  const resolved = 'https://raw.githubusercontent.com/org/repo/HEAD/nested/demo/SKILL.md'
  let name = 'org-demo'
  globalThis.fetch = async url => {
    if (String(url).includes('/git/trees/')) return Response.json({ tree: [{ type: 'blob', path: 'nested/demo/SKILL.md' }] })
    if (String(url) === resolved) return new Response(`---\nname: ${name}\n---\nDo the task`)
    return new Response('', { status: 404 })
  }
  const install = () => importSkillEntry({
    source: { kind: 'skills-sh', target: 'https://skills.sh/api' },
    entry: { name: 'org-demo', path: 'org/repo/org-demo', url: 'https://example.org/missing' },
    config: { githubApi: 'https://api.github.com', githubRaw: 'https://raw.githubusercontent.com', fetchTimeoutMs: 2000 },
    skills: { save: async (record: unknown) => ({ record }) },
  } as unknown as Parameters<typeof importSkillEntry>[0])
  assert.equal((await install()).sourceUrl, resolved)
  name = 'different'
  await assert.rejects(install, /does not match/)

  // R204: the downloaded skill body is capped by Content-Length and by the stream counter.
  const prevLimit = process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES
  process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES = '64'
  try {
    let saved = 0
    const bigImport = () => importSkillEntry({
      source: { kind: 'github', target: 'https://example.org' },
      entry: { name: 'big-skill', url: 'https://example.org/big/SKILL.md' },
      config: { githubApi: 'https://api.github.com', githubRaw: 'https://raw.githubusercontent.com', fetchTimeoutMs: 2000 },
      skills: { save: async (record: unknown) => { saved += 1; return { record } } },
    } as unknown as Parameters<typeof importSkillEntry>[0])
    globalThis.fetch = async () => new Response('x'.repeat(100), { headers: { 'content-length': '100' } })
    await assert.rejects(bigImport, /too large to download/i)
    await assert.rejects(bigImport, /AGENT_ENV_SKILL_IMPORT_MAX_BYTES/)
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(70)))
        controller.enqueue(new TextEncoder().encode('x'.repeat(70)))
        controller.close()
      },
    }))
    await assert.rejects(bigImport, /too large to download/i)
    await assert.rejects(bigImport, /AGENT_ENV_SKILL_IMPORT_MAX_BYTES/)
    assert.equal(saved, 0, 'an oversized skill is never saved')
  } finally {
    if (prevLimit === undefined) delete process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES
    else process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES = prevLimit
  }
} finally {
  globalThis.fetch = original
}

// R206 (L7): the console recommender is a pure module in console/src/lib and
// gives the same answer as the server skill-vectors module; DojoRunsView no
// longer imports the server package into the Vite bundle.
const paritySkills = [
  { slug: 'frontend-design', name: 'frontend design', description: 'Build accessible React landing pages with Tailwind layout.', instructions: 'Design a responsive interface and check contrast and a11y.' },
  { slug: 'doc-coauthoring', name: 'doc coauthoring', description: 'Write technical documentation and proposals.', instructions: 'Draft a readme or specification with clear sections.' },
  { slug: 'sqlite-rag-schema-migration', name: 'sqlite rag schema migration', description: 'Safe SQL schema migration and rollback.', instructions: 'Plan a database table migration and backup before the query.' },
  { slug: 'security-audit', name: 'security audit', description: 'Audit secrets, tokens and permissions.', instructions: 'Review policies for secret leakage and redact findings.' },
]
for (const query of [
  'Zbuduj landing page w React',
  'Napisz dokumentację techniczną projektu',
  'Bezpieczny audyt repozytorium',
  'Migracja schematu SQL z rollbackiem',
  'Jaka jest pogoda jutro?',
  'frontend design',
]) {
  assert.deepEqual(
    consoleRecommendSkill(paritySkills, query),
    recommendSkill(paritySkills, query),
    `console and server recommendSkill must agree for "${query}"`,
  )
}
const dojoSource = await readFile(new URL('../src/views/DojoRunsView.tsx', import.meta.url), 'utf8')
assert.equal(dojoSource.includes('agent-env-mcp-server'), false, 'DojoRunsView must not import a server module')
const lightSource = await readFile(new URL('../src/lib/skill-recommend.ts', import.meta.url), 'utf8')
assert.equal(/from\s+['"]node:/.test(lightSource), false, 'skill-recommend must have no Node imports')
assert.match(dojoSource, /from '\.\.\/lib\/skill-recommend'/, 'DojoRunsView must import the light recommender')

// A rejected batch must not publish instructions or leave partial attachments.
const home = await mkdtemp(join(tmpdir(), 'skill-write-'))
try {
  const store = new SkillStore(home)
  // Prompt inspection of a filesystem import must not publish a baseline snapshot.
  await mkdir(join(home, 'manual'))
  await writeFile(join(home, 'manual', 'SKILL.md'), '---\nname: manual\ndescription: test\n---\nFollow these steps.')
  assert.equal((await store.getVersion('manual', 'v1', { readOnly: true }))?.versionId, 'v1')
  assert.equal(await store.getVersion('manual', 'v2', { readOnly: true }), null)
  assert.deepEqual(await readdir(home), ['manual'])
  const input = { name: 'procedure', description: 'test', instructions: 'original', overwrite: true }
  await store.save(input)
  for (const invalid of ['SKILL.md', '.', 'notes/./first.txt', 'notes']) {
    await assert.rejects(store.save({
      ...input, instructions: 'uncommitted', files: { 'notes/first.txt': 'first', [invalid]: 'second' },
    }))
    assert.equal((await store.read(input.name))?.instructions.trim(), 'original')
    assert.deepEqual(await readdir(join(home, input.name)), ['SKILL.md'])
    assert.equal((await store.listVersions(input.name)).length, 1)
  }
  await assert.rejects(store.save({ ...input, name: 'new-skill', files: { 'SKILL.md': 'invalid' } }))
  assert.equal(await store.read('new-skill'), null)
  const saved = await store.save({ ...input, instructions: 'updated', files: { 'notes/file.txt': 'ok' } })
  assert.equal(saved.version.versionId, 'v2')
  for (const alias of ['1', 'v1', ' V0001 ']) {
    assert.equal((await store.getVersion(input.name, alias))?.versionId, 'v1')
  }
  for (const invalid of ['v1junk', 'v1.2', '1e3', '+1', 'v 1', 'v0', '9007199254740993']) {
    assert.equal(await store.getVersion(input.name, invalid), null, invalid)
    assert.equal(await store.diffVersions(input.name, invalid, 'v2'), null)
    await assert.rejects(store.rollback(input.name, invalid), /does not exist/)
  }
  assert.equal((await store.listVersions(input.name)).length, 2)
  await assert.rejects(store.save({ ...input, files: { 'notes/file.txt/nested': 'bad' } }))
  assert.equal((await store.read(input.name))?.instructions.trim(), 'updated')
} finally {
  await rm(home, { recursive: true, force: true })
}

assert(!extractConcepts('report').includes('git_repo'))
assert(extractConcepts('repos').includes('git_repo'))
assert(!extractConcepts('restore restart').includes('web_http'))
assert(extractConcepts('RESTful').includes('web_http'))

// A question about a skill or a quoted command is searchable, not an instruction.
const labelCatalog = [make('parcel-label')]
for (const query of [
  'Should I use parcel-label?', 'Can we run parcel-label?', 'Did you run parcel-label?',
  'Why did you use the skill parcel-label?', 'I already use parcel-label.',
  'Explain the command "run parcel-label".', 'What happens if I run parcel-label?',
  'Quote “please use the skill parcel-label”.', 'Show an example: `run parcel-label`.',
  'Zacytuj „uruchom parcel-label”.', 'Co oznacza «użyj parcel-label»?',
  'Czy proszę uruchomić parcel-label?', 'Use parcel-label or a manual approach?',
  'Użyj parcel-label albo innej procedury.', 'run parcel-label?', 'parcel-label?',
]) {
  assert.equal(searchSkillsLocalVector(labelCatalog, query)[0]?.skill.slug, 'parcel-label', query)
  assert.equal(recommendSkill(labelCatalog, query), null, query)
}
for (const query of [
  'Can you run parcel-label for me?', 'Could you please use the skill parcel-label?',
  'Please run "parcel-label".', 'Use parcel-label to check whether I should use a printer.',
  'Użyj „parcel-label” do przygotowania etykiet.', 'Proszę uruchomić parcel-label.',
  'Przygotuj paczkę za pomocą parcel-label.', 'parcel-label',
]) assert.equal(recommendSkill(labelCatalog, query)?.skill.slug, 'parcel-label', query)

const nested = ['api', 'client', 'api-client', 'api-client-v2'].map(make)
for (const catalog of [nested, [...nested].reverse()]) {
  assert.equal(recommendSkill(catalog, 'Use api-client')?.skill.slug, 'api-client')
  assert.equal(recommendSkill(catalog, 'Użyj api-client-v2')?.skill.slug, 'api-client-v2')
  assert.deepEqual(searchSkillsLocalVector(catalog, 'Use api-client-v3'), [])
  assert.equal(recommendSkill(catalog, 'Compare api-client and api'), null)
  assert.equal(recommendSkill(catalog, 'Compare client with api-client-v2'), null)
}

const backupTasks = [
  { slug: 'daily-save', name: 'Database snapshots', description: 'Create a backup of the database.', instructions: 'Save it.' },
  { slug: 'verify-save', name: 'Integrity', description: 'Verify the checksum of each backup.', instructions: 'Check it.' },
]
for (const catalog of [backupTasks, [...backupTasks].reverse()]) {
  for (const query of ['Make a checksum for the database backup.', 'Utwórz sumę kontrolną kopii zapasowej.',
    'List backup checksums.', 'Nie sprawdzaj sumy kontrolnej kopii.', 'Nie wykonuj kopii zapasowej.']) {
    assert.equal(recommendSkill(catalog, query), null, query)
  }
  for (const query of ['Check database backup checksums.', 'Zweryfikuj sumę kontrolną kopii.']) {
    assert.equal(recommendSkill(catalog, query)?.skill.slug, 'verify-save', query)
  }
}

const importRows = { slug: 'rows-in', name: 'Spreadsheet import', description: 'Import CSV into Excel.', instructions: 'Load rows.' }
assert.equal(recommendSkill([importRows], 'Count rows in this spreadsheet'), null)
assert.equal(recommendSkill([importRows], 'Run rows-in now')?.similarity, 1)
assert.equal(recommendSkill([importRows], 'rows_in')?.similarity, 1)
assert.equal(recommendSkill([importRows], 'Convert an Excel workbook to CSV'), null)
assert.equal(recommendSkill([importRows], 'Convert CSV into a workbook')?.skill.slug, 'rows-in')

const registryHome = await mkdtemp(join(tmpdir(), 'registry-deps-'))
try {
  const hub = new AgentCoordinationAndEnvHubStore(join(registryHome, 'hub.json'))
  const skills = new SkillStore(join(registryHome, 'skills'))
  const register = (slug: string, requiresSkills: string[]) => hub.registerUniversalSkill({}, {
    name: slug, slug, description: 'Fixture skill', authorAgentId: 'publisher',
    instructions: 'Fixture instructions for ' + slug, requiresSkills,
  })
  const install = (slug: string) => hub.resolveUniversalSkillDependencies({ skills }, { slug, autoInstallToSkillStore: true })
  await register('real-leaf', [])
  await register('invalid-root', ['real-leaf', 'absent-leaf'])
  const preview = await hub.resolveUniversalSkillDependencies({ skills }, { slug: 'invalid-root' })
  assert.ok(preview.missingInSkillStore.includes('absent-leaf'))
  await assert.rejects(install('invalid-root'), /absent-leaf/)
  await assert.rejects(hub.pullUniversalSkillToAgent({ skills }, {
    slug: 'absent-root', targetAgentId: 'test-worker',
  }), /REGISTRY_ENTRY_NOT_FOUND/)
  await register('cycle-one', ['cycle-two'])
  await register('cycle-two', ['cycle-one'])
  const cycle = await hub.resolveUniversalSkillDependencies({ skills }, { slug: 'cycle-one' })
  assert.deepEqual(cycle.cyclePath, ['cycle-one', 'cycle-two', 'cycle-one'])
  await assert.rejects(install('cycle-one'), /cycle/i)
  await assert.rejects(hub.assembleSharedTeamEnvironmentPack({ skills }, {
    name: 'Invalid pack', description: 'Failure in the last root', rootSkillSlugs: ['real-leaf', 'invalid-root'],
  }), /absent-leaf/)
  assert.deepEqual(await skills.list(), [])
  await register('absent-leaf', [])
  await assert.rejects(hub.resolveUniversalSkillDependencies({ skills }, {
    slug: 'invalid-root', autoInstallToSkillStore: true, expectedPlanId: preview.planId,
  }), /plan changed/)
  assert.deepEqual(await skills.list(), [])
  const installed = await install('invalid-root')
  assert.deepEqual(installed.autoInstalledSlugs, ['real-leaf', 'absent-leaf', 'invalid-root'])
  assert.deepEqual((await install('invalid-root')).autoInstalledSlugs, [])
  assert.equal((await skills.list()).length, 3)

  // Simulate a local edit after list() but before the dependency write.
  await register('local-race', [])
  const save = skills.save.bind(skills)
  skills.save = async input => {
    await save({ name: input.name, description: 'Local', instructions: 'Keep my edits', overwrite: false })
    return save(input)
  }
  await assert.rejects(install('local-race'), /already exists/)
  assert.equal((await skills.read('local-race'))?.instructions.trim(), 'Keep my edits')
} finally {
  await rm(registryHome, { recursive: true, force: true })
}

const syncHome = await mkdtemp(join(tmpdir(), 'registry-sync-'))
try {
  const hub = new AgentCoordinationAndEnvHubStore(join(syncHome, 'hub.json'))
  const skills = new SkillStore(join(syncHome, 'skills'))
  const slug = 'sync-fixture'
  const publish = (instructions: string) => hub.registerUniversalSkill({ skills }, {
    slug, name: 'Sync fixture', description: 'Sync test', authorAgentId: 'publisher', instructions,
  })
  // A failure between the two file writes must be recoverable by replay.
  const realSave = skills.save.bind(skills)
  skills.save = async input => {
    await realSave(input)
    throw new Error('interrupted sync')
  }
  await assert.rejects(publish('Original'), /interrupted sync/)
  assert.ok(!(await hub.listUniversalRegistrySkills()).some(entry => entry.slug === slug))
  const pending = await skills.read(slug)
  skills.save = realSave
  const original = await publish('Original')
  assert.deepEqual(await skills.read(slug), pending)
  const before = await skills.read(slug)
  await hub.verifyUniversalRegistrySkill({ slug, verifierAgentId: 'reviewer', status: 'gold_standard' })
  const retry = await publish('Original')
  assert.equal(retry.latestVersionId, original.latestVersionId)
  assert.equal(retry.verificationStatus, 'gold_standard')
  assert.deepEqual(await skills.read(slug), before)
  const [a, b] = await Promise.all([publish('Updated'), publish('Updated')])
  assert.equal(a.latestVersionId, 'v2')
  assert.equal(b.latestVersionId, 'v2')
  assert.equal((await skills.read(slug))?.instructions.trim(), 'Updated')
  await skills.save({ name: slug, description: 'Local', instructions: 'My edits', overwrite: true })
  const local = await skills.read(slug)
  await assert.rejects(publish('Third'), /local skill/i)
  assert.deepEqual(await skills.read(slug), local)
  const record = (await hub.listUniversalRegistrySkills()).find(item => item.slug === slug)
  assert.equal(record?.latestVersionId, 'v2')
  assert.equal(record?.instructions, 'Updated')
  await skills.save({ name: 'other', description: 'Local', instructions: 'Only here', overwrite: false })
  await assert.rejects(hub.registerUniversalSkill({ skills }, {
    name: 'other', description: 'Unrelated', authorAgentId: 'publisher', instructions: 'Different content',
  }), /local skill/i)
  assert.equal((await skills.read('other'))?.instructions.trim(), 'Only here')
  assert.ok(!(await hub.listUniversalRegistrySkills()).some(entry => entry.slug === 'other'))
} finally {
  await rm(syncHome, { recursive: true, force: true })
}

const usageHome = await mkdtemp(join(tmpdir(), 'registry-usage-'))
try {
  const hub = new AgentCoordinationAndEnvHubStore(join(usageHome, 'hub.json'))
  const slug = 'measurement-fixture'
  const entry = await hub.registerUniversalSkill({}, {
    name: slug, description: 'Measured outcomes', instructions: 'Fixture instructions',
    authorAgentId: 'publisher', pinnedMcpTools: ['fixture_measurement'],
  })
  assert.deepEqual([entry.usageCount, entry.successCount, entry.failureCount, entry.pullCount], [0, 0, 0, 0])
  assert.deepEqual(entry.pulledByAgents, [])
  assert.equal(entry.effectivenessRankScore, 0)
  const report = await hub.suggestDojoSkillsAndToolsFromRegistry({}, { taskDescription: 'measurement fixture', limit: 15 })
  const suggestion = report.suggestedSkills.find(item => item.skillSlug === slug)
  assert.equal(suggestion?.estimatedSuccessRateLiftPct, 0)
  assert.equal(suggestion?.usageCount, 0)
  const failed = await hub.recordUniversalSkillUsage({ slug, succeeded: false })
  assert.equal(failed.successRatePct, 0)
  assert.equal(failed.latencySamples, 0)
  assert.equal(failed.tokensSavedSamples, 0)
  await hub.recordUniversalSkillUsage({ slug, succeeded: true, latencyMs: 200 })
  await hub.recordUniversalSkillUsage({ slug, succeeded: true, tokensSaved: 1200 })
  const final = await hub.recordUniversalSkillUsage({ slug, succeeded: true, latencyMs: 0, tokensSaved: 400 })
  assert.deepEqual([final.usageCount, final.failureCount, final.successRatePct], [4, 1, 75])
  assert.deepEqual([final.avgLatencyMs, final.latencySamples], [100, 2])
  assert.deepEqual([final.avgTokensSaved, final.tokensSavedSamples], [800, 2])
} finally {
  await rm(usageHome, { recursive: true, force: true })
}

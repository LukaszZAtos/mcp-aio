/**
 * R12 capability lookup, capability map consistency, planning notebook and
 * project symbol search.
 *
 * Run from console/:
 *   npx tsx tests/capabilities.test.ts
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import {
  CAPABILITY_CATEGORIES,
  allCapabilityTools,
  lookupCapabilities,
  profilesForTool,
  renderCapabilityMapMarkdown,
} from '../agent-env-mcp-server/src/lib/capabilities.js'
import {
  CAPABILITY_STATUS_LABELS,
  PRODUCT_LANGS,
  type ProductLang,
} from '../agent-env-mcp-server/src/lib/product-i18n.js'
import { currentRequestLang, runWithRequestLang } from '../agent-env-mcp-server/src/lib/request-lang.js'
import { resolveMcpLang } from '../src/server/i18n-server.js'

const here = dirname(fileURLToPath(import.meta.url))
const consoleRoot = resolve(here, '..')

// R314: English-facing output and shipped catalog data must not carry Polish
// diacritics or common Polish words. `ó` is left out because Spanish and French
// use it as a normal letter.
const POLISH_ONLY_LETTERS = /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/
const POLISH_FUNCTION_WORDS = [
  'oraz', 'nie', 'sie', 'przez', 'dla', 'ktory', 'ktora', 'ktore', 'tego', 'tym', 'przy',
  'jako', 'musi', 'tylko', 'bedzie', 'zostal', 'moze', 'aby', 'jesli', 'gdy', 'lub', 'albo', 'takze',
  'juz', 'beda', 'byc', 'sa', 'zostaly', 'wszystkie', 'kazdy', 'danych', 'narzedzie', 'narzedzia',
  'pamiec', 'pamieci', 'sesji', 'kroki', 'zadania', 'zadanie', 'raport', 'blad', 'bledy', 'nalezy',
  'wywolaj', 'zapisz', 'sprawdz', 'uzyj', 'wynik', 'wyniku', 'liczba', 'wersja', 'zmian', 'zmiany',
  'projektu', 'agenta', 'agentow', 'wymagana', 'wymagany', 'znaleziono', 'podaj', 'wskaz', 'zamknij',
  'pobierz', 'zweryfikuj', 'zapisuje', 'wykonaj', 'identyfikator', 'schemat', 'tresc', 'pole', 'wpisz',
  'ustaw', 'zwraca', 'zwroc', 'lista', 'opcje', 'tryb', 'wartosc', 'wartosci', 'blokada', 'zgoda',
  'pelne', 'czesciowe', 'brak',
]

function collectStrings(value: unknown, out: string[] = [], skipKey = 'query'): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out, skipKey)
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (key === skipKey) continue
      collectStrings(item, out, skipKey)
    }
  }
  return out
}

function testConfig(home: string, workspaceDir: string, sandboxDir: string): Config {
  return {
    ...config,
    home,
    workspaceDir,
    sandboxDir,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    skillGateFile: join(home, 'skills', '.gate', 'skill-gate.jsonl'),
    skillMinSuccessfulRuns: 5,
    skillMinSuccessRatePct: 90,
    skillMinConfidenceUpperPct: 80,
    skillMaxCostRatioPct: 100,
    skillCandidateMaxAgeHours: 168,
    skillMaxConsecutiveFailures: 3,
    skillDemoteAfterBadRuns: 2,
    skillBaselineCostTokens: 1200,
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    readOnly: false,
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
    ssrfAllowLocal: true,
    tokenBudgetPerCall: 25_000,
    tokenBudgetPerSession: 2_000_000,
    tokenBudgetWarningPct: 80,
    tokenBudgetHardStopPct: 100,
  }
}

interface CallReply {
  isError: boolean
  text: string
  json: Record<string, any>
  raw: Record<string, any>
}

interface OpenServer {
  call: (name: string, args?: Record<string, unknown>) => Promise<CallReply>
  listTools: () => Promise<Array<Record<string, any>>>
  close: () => Promise<void>
}

async function openServer(
  stores: Awaited<ReturnType<typeof import('../agent-env-mcp-server/src/runtime.js').createUnifiedStores>>,
  options: {
    allowedGroups?: string[]
    allowedExtraTools?: string[]
    excludedTools?: string[]
    profile: string
  },
): Promise<OpenServer> {
  const { buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')
  const { server } = buildMcpServerInstance(stores, {
    sessionId: 'capabilities-test',
    agent: 'capabilities-test-agent',
    profile: options.profile,
    enforcePolicyGates: false,
    ...(options.allowedGroups ? { allowedGroups: options.allowedGroups } : {}),
    ...(options.allowedExtraTools ? { allowedExtraTools: options.allowedExtraTools } : {}),
    ...(options.excludedTools ? { excludedTools: options.excludedTools } : {}),
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'capabilities-test-client', version: '1.0.0' })
  await client.connect(clientTransport)
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<CallReply> => {
    const raw = (await client.callTool({ name, arguments: args })) as Record<string, any>
    const text = (raw.content ?? [])
      .filter((c: { type?: string }) => c.type === 'text')
      .map((c: { text?: string }) => c.text ?? '')
      .join('\n')
    let json: Record<string, any> = {}
    try {
      json = JSON.parse(text) as Record<string, any>
    } catch {
      json = {}
    }
    return { isError: Boolean(raw.isError), text, json, raw }
  }
  const listTools = async (): Promise<Array<Record<string, any>>> => {
    const listed = await client.listTools()
    return listed.tools as unknown as Array<Record<string, any>>
  }
  const close = async (): Promise<void> => {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }
  return { call, listTools, close }
}

async function callOk(server: OpenServer, name: string, args: Record<string, unknown>): Promise<CallReply> {
  const reply = await server.call(name, args)
  assert.equal(reply.isError, false, `${name} must succeed: ${reply.text}`)
  assert.ok(reply.raw.structuredContent, `${name} must return structuredContent`)
  return reply
}

async function main(): Promise<void> {
  // 1. Single source: generated document matches the data module.
  const docPath = join(consoleRoot, 'docs', 'capability-map.md')
  const doc = await readFile(docPath, 'utf8')
  assert.equal(
    doc,
    renderCapabilityMapMarkdown(),
    'console/docs/capability-map.md must be generated from lib/capabilities.ts; run npm run capability-map -- --write',
  )

  // 2. Snapshot consistency: every map tool is in the full snapshot and every snapshot tool has a category.
  const snapshot = JSON.parse(
    await readFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'tools-snapshot.json'), 'utf8'),
  ) as { profiles: { full: { tools: Array<{ name: string; description?: string }> } } }
  const snapshotTools = new Set(snapshot.profiles.full.tools.map((tool) => tool.name))
  const mapTools = new Set(allCapabilityTools())
  assert.equal(snapshotTools.size, 397, 'the full snapshot must list 397 tools')
  for (const tool of mapTools) {
    assert.ok(snapshotTools.has(tool), `capability map lists "${tool}", which is missing from the snapshot`)
  }
  for (const tool of snapshotTools) {
    assert.ok(mapTools.has(tool), `snapshot tool "${tool}" has no category in the capability map`)
  }
  const categoryToolCount = CAPABILITY_CATEGORIES.reduce((sum, category) => sum + category.tools.length, 0)
  assert.ok(categoryToolCount >= snapshotTools.size)
  for (const category of CAPABILITY_CATEGORIES) {
    assert.ok(category.limitation.trim().endsWith('.'), `${category.id} limitation must be one sentence ending in a full stop`)
    if (category.status !== 'full') {
      assert.ok(category.missing && category.missing.trim().length > 0, `${category.id} needs a missing part`)
      assert.ok(category.nearestAlternative, `${category.id} needs a nearest alternative`)
      const altTools = category.nearestAlternative?.tools ?? []
      assert.ok(altTools.length > 0, `${category.id} alternative needs tools`)
      for (const tool of altTools) assert.ok(snapshotTools.has(tool), `${category.id} alternative tool "${tool}" must exist`)
    }
  }

  // 3. R12 tools stay out of coding/gateway; R13 tool_describe is in gateway and full.
  for (const tool of ['tool_describe']) {
    assert.ok(mapTools.has(tool), `${tool} must have a capability category`)
    const profiles = profilesForTool(tool)
    assert.ok(profiles.includes('full'), `${tool} must be in the full profile`)
    assert.ok(profiles.includes('gateway'), `${tool} must be in the gateway profile`)
  }
  for (const tool of ['capability_lookup', 'planning_notebook', 'symbol_search', 'symbol_trace', 'code_impact', 'secret_scan', 'code_health']) {
    assert.ok(mapTools.has(tool), `${tool} must have a capability category`)
    const profiles = profilesForTool(tool)
    assert.ok(profiles.includes('full'), `${tool} must be in the full profile`)
    assert.equal(profiles.includes('coding'), false, `${tool} must not enter the coding profile`)
    assert.equal(profiles.includes('gateway'), false, `${tool} must not enter the gateway profile`)
  }

  // 4. Direct lookup: natural-language questions and category names.
  const pdfLookup = lookupCapabilities('Czy potrafisz odczytać PDF i zamienić go na Markdown?')
  assert.equal(pdfLookup.matches[0]?.id, 'document-conversion')
  assert.equal(pdfLookup.matches[0]?.status, 'partial')
  assert.equal(pdfLookup.matches[0]?.statusLabel, 'partial', 'English is the default status label language')
  assert.equal(
    lookupCapabilities('Czy potrafisz odczytać PDF i zamienić go na Markdown?', 1, 'pl').matches[0]?.statusLabel,
    'częściowe',
    'Polish request language returns the Polish label',
  )
  assert.ok(pdfLookup.matches[0]?.tools.some((tool) => tool.name === 'doc_to_markdown'))
  assert.match(pdfLookup.matches[0]?.missing ?? '', /OCR/)
  assert.ok((pdfLookup.matches[0]?.nearestAlternative?.tools ?? []).includes('fs_read'))

  const symbolLookup = lookupCapabilities('Gdzie znajdę definicje i użycia funkcji w TypeScript?')
  assert.equal(symbolLookup.matches[0]?.id, 'code-intelligence')
  assert.equal(symbolLookup.matches[0]?.status, 'full')
  assert.equal(symbolLookup.matches[0]?.statusLabel, 'full')
  assert.equal(lookupCapabilities('symbol search', 1, 'pl').matches[0]?.statusLabel, 'pełne')
  assert.ok(symbolLookup.matches[0]?.tools.some((tool) => tool.name === 'symbol_search'))
  assert.equal(symbolLookup.matches[0]?.tools.find((tool) => tool.name === 'symbol_search')?.profiles.includes('coding'), false)

  const mailLookup = lookupCapabilities('Czy umiesz wysłać maila i dodać wydarzenie w kalendarzu?')
  assert.equal(mailLookup.matches[0]?.id, 'external-connectors')
  assert.equal(mailLookup.matches[0]?.status, 'none')
  assert.equal(mailLookup.matches[0]?.statusLabel, 'none')
  assert.equal(
    lookupCapabilities('Czy umiesz wysłać maila i dodać wydarzenie w kalendarzu?', 1, 'pl').matches[0]?.statusLabel,
    'brak',
  )
  assert.equal(mailLookup.matches[0]?.tools.length, 0)
  assert.ok(mailLookup.matches[0]?.missing)
  assert.ok((mailLookup.matches[0]?.nearestAlternative?.tools ?? []).includes('http_request'))

  const exactLookup = lookupCapabilities('Planning, tasks and working notebook')
  assert.equal(exactLookup.matches[0]?.id, 'planning-notebook')
  assert.ok(exactLookup.matches[0]?.tools.some((tool) => tool.name === 'planning_notebook'))

  const capabilitySelfLookup = lookupCapabilities('capability_lookup')
  assert.ok(capabilitySelfLookup.matches.some((match) => match.tools.some((tool) => tool.name === 'capability_lookup')))

  // 4b. R314 leak scan: English-facing tool output and shipped catalog data
  // carry no Polish diacritics and no common Polish function words.
  {
    const guardFile = JSON.parse(
      await readFile(join(consoleRoot, 'scripts', 'i18n-pl-guard-words.json'), 'utf8'),
    ) as { words: string[] }
    const guardWords = [...new Set([...guardFile.words, ...POLISH_FUNCTION_WORDS])].sort((a, b) => b.length - a.length)
    const guardPattern = new RegExp(`\\b(${guardWords.join('|')})\\b`, 'i')
    const assertNoPolish = (text: string, label: string): void => {
      assert.deepEqual(
        [...new Set(text.match(POLISH_ONLY_LETTERS) ?? [])],
        [],
        `${label} carries no Polish-only letters`,
      )
      const normalized = text.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      const words = [...new Set(normalized.match(guardPattern) ?? [])]
      assert.deepEqual(words, [], `${label} carries no Polish words: ${words.slice(0, 5).join(', ')}`)
    }
    const lookupQueries = [
      'PDF to Markdown',
      'symbol search',
      'send email and calendar',
      'capability_lookup',
      'zzzz unknown unmatched phrase',
    ]
    for (const lang of ['en', ...PRODUCT_LANGS.filter((item) => item !== 'pl')] as ProductLang[]) {
      for (const query of lookupQueries) {
        const output = lookupCapabilities(query, 5, lang)
        const text = collectStrings(output).join('\n')
        assertNoPolish(text, `capability_lookup ${lang} output for ${query}`)
      }
    }
    for (const lang of PRODUCT_LANGS.filter((item) => item !== 'pl')) {
      for (const status of ['full', 'partial', 'none'] as const) {
        assertNoPolish(CAPABILITY_STATUS_LABELS[status][lang], `capability status label ${status} in ${lang}`)
      }
    }
    assertNoPolish(renderCapabilityMapMarkdown(), 'generated capability map')
    const snapshotText = await readFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'tools-snapshot.json'), 'utf8')
    assertNoPolish(snapshotText, 'shipped tools snapshot')
  }

  const root = join('/tmp', `capabilities-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  const sandbox = join(root, 'sandbox')
  await mkdir(join(workspace, 'src'), { recursive: true })
  await mkdir(sandbox, { recursive: true })
  await mkdir(home, { recursive: true })
  const { createUnifiedStores } = await import('../agent-env-mcp-server/src/runtime.js')
  const { resolveMcpProfileSelection } = await import('../agent-env-mcp-server/src/tools/env.js')
  const stores = await createUnifiedStores(testConfig(home, workspace, sandbox))
  const full = await openServer(stores, { profile: 'full' })
  try {
    const tools = await full.listTools()
    for (const name of ['capability_lookup', 'planning_notebook', 'symbol_search']) {
      const tool = tools.find((item) => item.name === name)
      assert.ok(tool, `${name} must be registered`)
      assert.ok(tool.outputSchema, `${name} must declare outputSchema`)
      assert.match(String(tool.description), /When to use: .+\. Returns: .+\. Side effects: .+\./)
      assert.equal(tool.annotations?.readOnlyHint, name !== 'planning_notebook')
    }

    // R502: an argument object over AGENT_ENV_MAX_TOOL_ARG_BYTES is refused before the handler runs.
    const previousArgLimit = process.env.AGENT_ENV_MAX_TOOL_ARG_BYTES
    process.env.AGENT_ENV_MAX_TOOL_ARG_BYTES = '4096'
    try {
      const oversized = await full.call('memory_set', { key: 'r502/big-note', value: 'y'.repeat(8192) })
      assert.equal(oversized.isError, true, 'oversized arguments must be refused')
      assert.equal(oversized.json.code, 'ARGUMENTS_TOO_LARGE')
      assert.match(String(oversized.json.hint), /AGENT_ENV_MAX_TOOL_ARG_BYTES/)
      const missing = await full.call('memory_get', { key: 'r502/big-note' })
      assert.equal(missing.text.includes('y'.repeat(64)), false, 'the handler must not have stored the oversized note')
    } finally {
      if (previousArgLimit === undefined) delete process.env.AGENT_ENV_MAX_TOOL_ARG_BYTES
      else process.env.AGENT_ENV_MAX_TOOL_ARG_BYTES = previousArgLimit
    }

    // 5. capability_lookup through the real MCP tool.
    const lookup = await callOk(full, 'capability_lookup', { query: 'notatnik do planowania z zadaniem i hipotezą' })
    assert.equal(lookup.json.matches[0]?.id, 'planning-notebook')
    assert.equal(lookup.json.matches[0]?.statusLabel, 'full', 'MCP tool defaults to English')
    // The request language reaches the tool through the request-scoped storage
    // and the MCP request header resolver (HTTP transport tested in the R314 proof).
    assert.equal(currentRequestLang(), 'en', 'stdio and direct calls default to English')
    assert.equal(runWithRequestLang('pl', () => currentRequestLang()), 'pl', 'request language is request-scoped')
    assert.equal(resolveMcpLang(undefined, 'pl-PL,pl;q=0.9'), 'pl', 'Accept-Language selects Polish')
    assert.equal(resolveMcpLang(undefined, 'en-GB'), 'en', 'Accept-Language selects English')
    assert.equal(resolveMcpLang(undefined, undefined), 'en', 'MCP request language defaults to English')
    assert.ok(lookup.json.matches[0]?.tools.some((tool: { name: string }) => tool.name === 'planning_notebook'))
    assert.ok(lookup.json.matches[0]?.profiles.includes('full'))
    assert.ok(lookup.json.matches[0]?.limitation.length > 0)
    const noMatch = await callOk(full, 'capability_lookup', { query: 'zzzz unknown unmatched phrase' })
    assert.equal(noMatch.json.count, 0)
    assert.ok(noMatch.json.hint)

    // 6. Planning notebook: task id and hypothesis id are checked, updates persist.
    const task = await callOk(full, 'task_add', { title: 'Plan capability work', status: 'doing' })
    const taskId = String(task.json.task.id)
    const hyp = await callOk(full, 'agent_efficiency_hypothesis_ledger', {
      action: 'propose',
      title: 'Symbol lookup covers usages',
      hypothesisStatement: 'Static token scan finds definitions and usages without a language server.',
    })
    const hypothesisId = String(hyp.json.activeHypothesis.id)
    assert.ok(hypothesisId.startsWith('hyp_'))

    const note = await callOk(full, 'planning_notebook', {
      action: 'add',
      taskId,
      text: 'Check TS and Python fixtures first.',
      state: 'doing',
      hypothesisId,
    })
    const noteId = String(note.json.note.id)
    assert.equal(note.json.note.taskId, taskId)
    assert.equal(note.json.note.state, 'doing')
    assert.equal(note.json.note.hypothesisId, hypothesisId)

    const second = await callOk(full, 'planning_notebook', { action: 'add', taskId, text: 'Second short note.' })
    assert.equal(second.json.note.hypothesisId, null)
    assert.equal(second.json.note.state, 'open')

    const listed = await callOk(full, 'planning_notebook', { action: 'list', taskId })
    assert.equal(listed.json.count, 2)
    const byHypothesis = await callOk(full, 'planning_notebook', { action: 'list', hypothesisId })
    assert.equal(byHypothesis.json.count, 1)
    assert.equal(byHypothesis.json.notes[0].id, noteId)

    const updated = await callOk(full, 'planning_notebook', {
      action: 'update',
      id: noteId,
      text: 'Fixtures checked; blocked on review.',
      state: 'blocked',
      hypothesisId: null,
    })
    assert.equal(updated.json.note.state, 'blocked')
    assert.equal(updated.json.note.hypothesisId, null)
    assert.equal(updated.json.note.text, 'Fixtures checked; blocked on review.')
    assert.match(updated.json.note.updatedAt, /^\d{4}-\d{2}-\d{2}T/)

    const missingTask = await full.call('planning_notebook', { action: 'add', taskId: 'tsk_missing', text: 'x' })
    assert.equal(missingTask.isError, true)
    const missingHyp = await full.call('planning_notebook', {
      action: 'add',
      taskId,
      text: 'x',
      hypothesisId: 'hyp_missing',
    })
    assert.equal(missingHyp.isError, true)
    const missingNote = await full.call('planning_notebook', { action: 'update', id: 'note_missing', state: 'done' })
    assert.equal(missingNote.isError, true)
    const persisted = JSON.parse(await readFile(join(home, 'planning-notebook.json'), 'utf8')) as { notes: Array<{ id: string }> }
    assert.ok(persisted.notes.some((item) => item.id === noteId))

    // 7. Symbol search: TypeScript, JavaScript and Python definitions and usages, static only.
    await writeFile(
      join(workspace, 'src', 'a.ts'),
      [
        'export function greet(name: string): string {',
        '  return `Hello ${name}`',
        '}',
        'export class Greeter {',
        '  hello(name: string) {',
        '    return greet(name)',
        '  }',
        '}',
        'const message = greet("world")',
        'new Greeter().hello("world")',
        'export function trap() {',
        '  throw new Error("symbol_search must not execute project code")',
        '}',
      ].join('\n'),
    )
    await writeFile(
      join(workspace, 'src', 'b.js'),
      ['function assist(value) {', '  return value', '}', 'assist(1)'].join('\n'),
    )
    await writeFile(
      join(workspace, 'src', 'c.py'),
      ['def compute_total(items):', '    return sum(items)', '', 'total = compute_total([1, 2])', 'class Worker:', '    def run_task(self):', '        return compute_total([])'].join('\n'),
    )
    await writeFile(join(workspace, 'src', 'trap.js'), 'process.exit(99)\nassist(1)\n')
    await mkdir(join(workspace, 'node_modules', 'pkg'), { recursive: true })
    await writeFile(join(workspace, 'node_modules', 'pkg', 'ignored.ts'), 'export function greet() { return 1 }\n')

    const tsBoth = await callOk(full, 'symbol_search', { query: 'greet', path: 'src' })
    assert.equal(tsBoth.json.language, 'auto')
    assert.ok(tsBoth.json.filesScanned >= 3)
    assert.ok(tsBoth.json.matches.some((m: any) => m.file === 'src/a.ts' && m.role === 'definition' && m.name === 'greet' && m.line === 1))
    assert.ok(tsBoth.json.matches.some((m: any) => m.file === 'src/a.ts' && m.role === 'usage' && m.line === 6))
    assert.ok(tsBoth.json.matches.every((m: any) => !m.file.includes('node_modules')))
    assert.ok(tsBoth.json.matches.every((m: any) => typeof m.column === 'number' && m.column >= 1))

    const tsDefs = await callOk(full, 'symbol_search', { query: 'greet', path: 'src', kind: 'definition' })
    assert.ok(tsDefs.json.matches.length >= 1)
    assert.ok(tsDefs.json.matches.every((m: any) => m.role === 'definition'))

    const method = await callOk(full, 'symbol_search', { query: 'hello', path: 'src/a.ts' })
    assert.ok(method.json.matches.some((m: any) => m.role === 'definition' && m.symbolKind === 'method'))

    const js = await callOk(full, 'symbol_search', { query: 'assist', path: 'src', language: 'javascript' })
    assert.equal(js.json.matches[0]?.language, 'javascript')
    assert.ok(js.json.matches.some((m: any) => m.file === 'src/b.js' && m.role === 'definition'))
    assert.ok(js.json.matches.some((m: any) => m.file === 'src/b.js' && m.role === 'usage'))

    const py = await callOk(full, 'symbol_search', { query: 'compute_total', path: 'src/c.py' })
    assert.equal(py.json.matches[0]?.language, 'python')
    assert.ok(py.json.matches.some((m: any) => m.role === 'definition' && m.symbolKind === 'function'))
    assert.ok(py.json.matches.some((m: any) => m.role === 'usage'))

    const limited = await callOk(full, 'symbol_search', { query: 'greet', path: 'src', limit: 1 })
    assert.equal(limited.json.count, 1)
    assert.equal(limited.json.truncated, true)

    const escape = await full.call('symbol_search', { query: 'greet', path: '../outside' })
    assert.equal(escape.isError, true)
    const unsupported = await full.call('symbol_search', { query: 'greet', path: 'src' })
    assert.equal(unsupported.isError, false)

    // 7b. R472: symbol_trace and code_impact give honest static hints.
    const r472Tools = await full.listTools()
    for (const name of ['symbol_trace', 'code_impact']) {
      const tool = r472Tools.find((item) => item.name === name)
      assert.ok(tool, `${name} must be registered in the full profile`)
      assert.equal(tool.annotations?.readOnlyHint, true, `${name} is read-only`)
      assert.equal(tool.annotations?.idempotentHint, true, `${name} is idempotent`)
      assert.equal(tool.annotations?.destructiveHint, false, `${name} is not destructive`)
      assert.equal(tool.annotations?.openWorldHint, false, `${name} stays local`)
    }

    await writeFile(
      join(workspace, 'src', 'second.ts'),
      "import { greet } from './a'\nexport function secondCaller(name: string) { return greet(name) }\n",
    )
    await writeFile(
      join(workspace, 'src', 'refs.ts'),
      [
        "import { greet } from './a'",
        "import type { Greeter } from './a'",
        "export { greet } from './a'",
        'const obj = { greet: 1 }',
        "export function useGreet() { return greet('x') }",
      ].join('\n'),
    )
    await writeFile(join(workspace, 'src', 'barrel.ts'), "export { greet } from './a'\n")
    await writeFile(
      join(workspace, 'src', 'multiline.ts'),
      ["import {", "  greet,", "} from './a'", "export function multilineCaller() { return greet('multi') }"].join('\n'),
    )
    await writeFile(
      join(workspace, 'src', 'type-use.ts'),
      ["import type { Greeter } from './a'", 'export function makeGreeter(g: Greeter): string { return typeof g }'].join('\n'),
    )
    await writeFile(join(workspace, 'src', 'loose.ts'), "export function looseCall() { return greet('loose') }\n")

    const traceGreet = await callOk(full, 'symbol_trace', { symbol: 'greet', path: 'src', maxResults: 100 })
    assert.equal(traceGreet.json.found, true)
    assert.equal(traceGreet.json.partial, false)
    assert.ok(
      traceGreet.json.matches.some(
        (m: any) => m.file === 'src/a.ts' && m.line === 1 && m.kind === 'definition' && m.symbolKind === 'function' && m.confidence === 'high',
      ),
    )
    assert.ok(
      traceGreet.json.matches.some(
        (m: any) => m.file === 'src/a.ts' && m.line === 6 && m.kind === 'reference' && m.text.includes('greet'),
      ),
    )
    assert.ok(traceGreet.json.matches.some((m: any) => m.file === 'src/refs.ts' && m.line === 1 && m.kind === 'import'))
    assert.ok(traceGreet.json.matches.some((m: any) => m.file === 'src/refs.ts' && m.line === 3 && m.kind === 'export'))
    assert.ok(
      traceGreet.json.matches.some((m: any) => m.file === 'src/multiline.ts' && m.line === 2 && m.kind === 'import'),
      'multiline static import is classified as import',
    )
    assert.ok(
      traceGreet.json.matches.some(
        (m: any) => m.file === 'src/refs.ts' && m.line === 4 && m.kind === 'reference' && m.lowConfidence === true,
      ),
    )
    assert.ok(traceGreet.json.matches.every((m: any) => !m.file.includes('node_modules')))
    assert.ok(traceGreet.json.coverage.cannotSee.some((item: string) => /dynamic imports/i.test(item)))
    assert.match(traceGreet.json.note, /not proof/i)

    const traceJs = await callOk(full, 'symbol_trace', { symbol: 'assist', path: 'src/b.js' })
    assert.ok(traceJs.json.matches.some((m: any) => m.language === 'javascript' && m.kind === 'definition'))
    const tracePy = await callOk(full, 'symbol_trace', { symbol: 'compute_total', path: 'src/c.py' })
    assert.ok(tracePy.json.matches.some((m: any) => m.language === 'python' && m.kind === 'definition'))

    const partialTrace = await callOk(full, 'symbol_trace', { symbol: 'greet', path: 'src', maxResults: 2 })
    assert.equal(partialTrace.json.matches.length, 2)
    assert.equal(partialTrace.json.partial, true)
    assert.ok(partialTrace.json.counts.total > 2)
    assert.match(partialTrace.json.message, /partial/i)

    const emptyTrace = await callOk(full, 'symbol_trace', { symbol: 'neverDefinedAnywhere', path: 'src' })
    assert.equal(emptyTrace.json.found, false)
    assert.equal(emptyTrace.json.matches.length, 0)
    assert.equal(emptyTrace.json.partial, false)
    assert.match(emptyTrace.json.message, /No definitions or references/)

    const escapeTrace = await full.call('symbol_trace', { symbol: 'greet', path: '../outside' })
    assert.equal(escapeTrace.isError, true)
    const unsupportedTraceFile = await full.call('symbol_trace', { symbol: 'greet', path: 'src/a.txt' })
    assert.equal(unsupportedTraceFile.isError, true)

    await writeFile(join(root, 'outside-symbol.ts'), 'export function symlinkOnly() { return 1 }\n')
    await symlink(join(root, 'outside-symbol.ts'), join(workspace, 'src', 'linked.ts'))
    const symlinkDirTrace = await callOk(full, 'symbol_trace', { symbol: 'symlinkOnly', path: 'src' })
    assert.equal(symlinkDirTrace.json.found, false)
    assert.equal(symlinkDirTrace.json.matches.length, 0)
    const symlinkFileTrace = await full.call('symbol_trace', { symbol: 'symlinkOnly', path: 'src/linked.ts' })
    assert.equal(symlinkFileTrace.isError, true)

    const hugePath = join(workspace, 'src', 'huge.ts')
    await writeFile(hugePath, 'export const hugeSymbol = 1\n' + '//' + 'x'.repeat(600 * 1024) + '\n')
    const hugeTrace = await callOk(full, 'symbol_trace', { symbol: 'hugeSymbol', path: 'src/huge.ts' })
    assert.equal(hugeTrace.json.found, false)
    assert.equal(hugeTrace.json.partial, true)
    assert.ok(hugeTrace.json.warnings.some((warning: string) => /larger than 524288 bytes/.test(warning)))
    await rm(hugePath, { force: true })

    const impactGreet = await callOk(full, 'code_impact', { symbol: 'greet' })
    assert.equal(impactGreet.json.mode, 'symbol')
    assert.equal(impactGreet.json.partial, false)
    assert.ok(impactGreet.json.targets.some((t: any) => t.file === 'src/a.ts' && t.symbol === 'greet' && t.exported === true))
    const secondHit = impactGreet.json.hits.find((hit: any) => hit.file === 'src/second.ts')
    assert.ok(secondHit, 'consumer.ts imports and calls greet')
    assert.equal(secondHit.reason, 'direct_import')
    assert.equal(secondHit.confidence, 'high')
    assert.equal(secondHit.lowConfidence, false)
    assert.ok(secondHit.targetSymbols.includes('greet'))
    assert.ok(secondHit.exportedSymbols.includes('secondCaller'))
    assert.ok(secondHit.evidence.some((e: any) => e.file === 'src/second.ts' && e.line === 1))
    const barrelHit = impactGreet.json.hits.find((hit: any) => hit.file === 'src/barrel.ts')
    assert.ok(barrelHit, 'barrel.ts re-exports greet')
    assert.equal(barrelHit.reason, 're_export')
    assert.equal(barrelHit.confidence, 'high')
    assert.ok(barrelHit.exportedSymbols.includes('greet'))
    const multilineHit = impactGreet.json.hits.find((hit: any) => hit.file === 'src/multiline.ts')
    assert.ok(multilineHit, 'multiline.ts imports greet across lines')
    assert.equal(multilineHit.reason, 'direct_import')
    assert.equal(multilineHit.confidence, 'high')
    assert.ok(multilineHit.exportedSymbols.includes('multilineCaller'))
    const looseHit = impactGreet.json.hits.find((hit: any) => hit.file === 'src/loose.ts')
    assert.ok(looseHit, 'loose.ts calls greet without an import')
    assert.equal(looseHit.reason, 'call_site')
    assert.equal(looseHit.confidence, 'low')
    assert.equal(looseHit.lowConfidence, true)
    assert.ok(looseHit.exportedSymbols.includes('looseCall'))
    assert.equal(impactGreet.json.rankingModel.version, 'r472-impact-v1')
    assert.ok(impactGreet.json.coverage.cannotSee.some((item: string) => /dynamic imports/i.test(item)))
    assert.match(impactGreet.json.note, /hint, not certainty/i)
    for (let index = 1; index < impactGreet.json.hits.length; index += 1) {
      assert.ok(impactGreet.json.hits[index - 1].score >= impactGreet.json.hits[index].score, 'hits are sorted by score')
      assert.equal(impactGreet.json.hits[index].rank, index + 1)
    }
    const repeatImpact = await callOk(full, 'code_impact', { symbol: 'greet' })
    assert.deepEqual(repeatImpact.json.hits, impactGreet.json.hits, 'same input gives the same ranked order')

    const impactType = await callOk(full, 'code_impact', { symbol: 'Greeter' })
    const typeHit = impactType.json.hits.find((hit: any) => hit.file === 'src/type-use.ts')
    assert.ok(typeHit, 'type-use.ts imports Greeter as a type')
    assert.equal(typeHit.reason, 'type_only_use')
    assert.equal(typeHit.confidence, 'high')
    assert.ok(typeHit.exportedSymbols.includes('makeGreeter'))

    const noDepImpact = await callOk(full, 'code_impact', { symbol: 'trap' })
    assert.equal(noDepImpact.json.targets.length, 1)
    assert.equal(noDepImpact.json.hits.length, 0)
    assert.equal(noDepImpact.json.partial, false)
    assert.match(noDepImpact.json.message, /No dependent files/)

    const missingImpact = await callOk(full, 'code_impact', { symbol: 'doesNotExistAnywhere' })
    assert.equal(missingImpact.json.targets.length, 0)
    assert.equal(missingImpact.json.hits.length, 0)
    assert.equal(missingImpact.json.partial, false)
    assert.match(missingImpact.json.message, /No definitions found/)

    const fileLineImpact = await callOk(full, 'code_impact', { file: 'src/a.ts', changedLines: [1] })
    assert.equal(fileLineImpact.json.mode, 'file')
    assert.equal(fileLineImpact.json.changedLinesSource, 'input')
    assert.deepEqual(fileLineImpact.json.changedLines, [1])
    assert.ok(fileLineImpact.json.targets.some((t: any) => t.file === 'src/a.ts' && t.symbol === 'greet'))
    assert.ok(fileLineImpact.json.hits.some((hit: any) => hit.file === 'src/second.ts' && hit.reason === 'direct_import'))

    const cappedImpact = await callOk(full, 'code_impact', { symbol: 'greet', maxResults: 1 })
    assert.equal(cappedImpact.json.hits.length, 1)
    assert.equal(cappedImpact.json.partial, true)
    assert.equal(cappedImpact.json.truncated, true)
    assert.ok(cappedImpact.json.counts.hits > 1)

    const escapeImpact = await full.call('code_impact', { file: '../outside;rm.ts', changedLines: [1] })
    assert.equal(escapeImpact.isError, true)
    const symlinkImpact = await full.call('code_impact', { file: 'src/linked.ts', changedLines: [1] })
    assert.equal(symlinkImpact.isError, true)
    const bothInputs = await full.call('code_impact', { symbol: 'greet', file: 'src/a.ts' })
    assert.equal(bothInputs.isError, true)
    const linesWithoutTarget = await full.call('code_impact', { changedLines: [1] })
    assert.equal(linesWithoutTarget.isError, true)
    await rm(join(workspace, 'src', 'linked.ts'), { force: true })

    const git = (args: string[]) => execFileSync('git', args, { cwd: workspace, encoding: 'utf8' })
    git(['init', '-b', 'main'])
    git(['config', 'user.email', 'capabilities@example.test'])
    git(['config', 'user.name', 'Capabilities Test'])
    const baseA = [
      'export function greet(name: string): string {',
      '  return `Hello ${name}`',
      '}',
      'export class Greeter {',
      '  hello(name: string) {',
      '    return greet(name)',
      '  }',
      '}',
      'const message = greet("world")',
      'new Greeter().hello("world")',
      'export function trap() {',
      '  throw new Error("symbol_search must not execute project code")',
      '}',
    ].join('\n')
    await writeFile(join(workspace, 'src', 'notes.txt'), 'initial\n')
    git(['add', 'src'])
    git(['commit', '-m', 'initial'])
    await writeFile(join(workspace, 'src', 'a.ts'), baseA.replace('`Hello ${name}`', '`Hi ${name}`'))
    const workImpact = await callOk(full, 'code_impact', {})
    assert.equal(workImpact.json.mode, 'working_tree')
    assert.equal(workImpact.json.changedLinesSource, 'working_tree')
    assert.equal(workImpact.json.isRepo, true)
    assert.ok(workImpact.json.changedLines.includes(2))
    assert.ok(workImpact.json.changedFiles.some((f: any) => f.path === 'src/a.ts' && f.status === 'modified' && f.changedLines.includes(2)))
    assert.ok(workImpact.json.targets.some((t: any) => t.file === 'src/a.ts' && t.symbol === 'greet'))
    assert.ok(workImpact.json.hits.some((hit: any) => hit.file === 'src/second.ts' && hit.reason === 'direct_import'))

    git(['checkout', '--', 'src/a.ts'])
    const cleanImpact = await callOk(full, 'code_impact', {})
    assert.equal(cleanImpact.json.mode, 'working_tree')
    assert.equal(cleanImpact.json.targets.length, 0)
    assert.equal(cleanImpact.json.hits.length, 0)
    assert.equal(cleanImpact.json.partial, false)
    assert.match(cleanImpact.json.message, /No working-tree changes/)

    for (let index = 0; index < 45; index += 1) {
      await writeFile(
        join(workspace, 'src', `spill-${index}.ts`),
        `import { greet } from './a'\nexport function spillCaller${index}() { return greet('${index}') }\n`,
      )
    }
    const spillImpact = await callOk(full, 'code_impact', { symbol: 'greet', maxResults: 200 })
    assert.match(String(spillImpact.json.artifactId ?? ''), /^art_[0-9a-f]{16}$/, 'large code_impact output spills to an artifact')
    assert.equal(spillImpact.json.partial, true)
    assert.equal(spillImpact.json.truncated, true)
    assert.ok(spillImpact.json.hits.length <= 12, 'inline preview keeps at most 12 hits')
    assert.match(spillImpact.json.message, /artifact/)
    assert.ok(Number(spillImpact.json.artifactBytes) > 18_000)
    for (let index = 0; index < 45; index += 1) {
      await rm(join(workspace, 'src', `spill-${index}.ts`), { force: true })
    }

    // 7c. R464: secret_scan is local, read-only, bounded and never leaks the raw secret.
    const r464Tools = await full.listTools()
    const secretScanTool = r464Tools.find((item) => item.name === 'secret_scan')
    assert.ok(secretScanTool, 'secret_scan must be registered in the full profile')
    assert.equal(secretScanTool.annotations?.readOnlyHint, true, 'secret_scan is read-only')
    assert.equal(secretScanTool.annotations?.idempotentHint, true, 'secret_scan is idempotent')
    assert.equal(secretScanTool.annotations?.destructiveHint, false, 'secret_scan is not destructive')
    assert.equal(secretScanTool.annotations?.openWorldHint, false, 'secret_scan stays local')

    const fakeGithub = `ghp_${'A'.repeat(36)}`
    const fakeAws = `AKIA${'B'.repeat(16)}`
    const inlineSecret = await callOk(full, 'secret_scan', {
      text: ['first line', `const token = "${fakeGithub}"`, 'plain line'].join('\n'),
      maxFindings: 5,
    })
    assert.equal(inlineSecret.json.source, 'text')
    assert.equal(inlineSecret.json.clean, false)
    assert.equal(inlineSecret.json.findings.length, 1)
    assert.equal(inlineSecret.json.findings[0].file, null)
    assert.equal(inlineSecret.json.findings[0].line, 2)
    assert.equal(inlineSecret.json.findings[0].rule, 'github-token')
    assert.equal(inlineSecret.json.findings[0].severity, 'high')
    assert.match(inlineSecret.json.findings[0].redactedMatch, /REDACTED/)
    assert.equal(inlineSecret.text.includes(fakeGithub), false, 'secret_scan must not print the full token')
    assert.equal(inlineSecret.raw.structuredContent?._untrustedContent?.dataOnly, true, 'secret_scan result is marked untrusted data')

    const boundedSecret = await callOk(full, 'secret_scan', {
      text: [fakeGithub, fakeAws, 'postgres://user:password@localhost/app'].join('\n'),
      maxFindings: 1,
    })
    assert.equal(boundedSecret.json.findings.length, 1)
    assert.equal(boundedSecret.json.truncated, true)
    assert.match(boundedSecret.json.message, /Stopped|Found|maxFindings/i)

    const cleanSecret = await callOk(full, 'secret_scan', { text: 'const answer = 40 + 2\n' })
    assert.equal(cleanSecret.json.clean, true)
    assert.equal(cleanSecret.json.findings.length, 0)
    const combinedInputs = await full.call('secret_scan', { text: 'x', path: 'src/a.ts' })
    assert.equal(combinedInputs.isError, true)
    assert.match(combinedInputs.text, /INVALID_ARGUMENTS|text cannot be combined/i)

    await writeFile(join(workspace, 'src', 'leak.env'), ['SAFE=1', `TOKEN=${fakeGithub}`].join('\n'))
    const fileSecret = await callOk(full, 'secret_scan', { path: 'src/leak.env' })
    assert.equal(fileSecret.json.source, 'workspace')
    assert.equal(fileSecret.json.targetKind, 'file')
    assert.equal(fileSecret.json.path, 'src/leak.env')
    assert.ok(fileSecret.json.findings.some((f: any) => f.file === 'src/leak.env' && f.line === 2 && f.rule === 'github-token'))
    assert.equal(fileSecret.text.includes(fakeGithub), false, 'file scan must not print the full token')

    await mkdir(join(workspace, 'node_modules', 'ignored'), { recursive: true })
    await writeFile(join(workspace, 'node_modules', 'ignored', 'secret.env'), `TOKEN=${fakeAws}\n`)
    await writeFile(join(workspace, 'src', 'binary.bin'), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(fakeAws)]))
    const outsideFile = join(root, 'outside-secret.env')
    await writeFile(outsideFile, `OUTSIDE=${fakeAws}\n`)
    await symlink(outsideFile, join(workspace, 'src', 'escape.env'))
    const directorySecret = await callOk(full, 'secret_scan', { path: 'src' })
    assert.ok(directorySecret.json.findings.some((f: any) => f.file === 'src/leak.env'))
    assert.ok(directorySecret.json.findings.every((f: any) => !f.file.includes('node_modules') && f.file !== 'src/binary.bin' && f.file !== 'src/escape.env'))
    assert.ok(directorySecret.json.skippedFiles.some((f: any) => f.path === 'src/escape.env' && /symlink/i.test(f.reason)))
    assert.ok(directorySecret.json.skippedFiles.some((f: any) => f.path === 'src/binary.bin' && f.reason === 'binary'))
    const escapedPath = await full.call('secret_scan', { path: 'src/escape.env' })
    assert.equal(escapedPath.isError, true)
    assert.match(escapedPath.text, /symbolic link|escapes/i)

    const stagedLeakFile = 'src/staged-leak.env'
    await writeFile(join(workspace, stagedLeakFile), `AWS=${fakeAws}\n`)
    git(['add', stagedLeakFile])
    const stagedSecret = await callOk(full, 'secret_scan', { staged: true })
    assert.equal(stagedSecret.json.source, 'staged')
    assert.equal(stagedSecret.json.staged, true)
    assert.ok(stagedSecret.json.findings.some((f: any) => f.file === stagedLeakFile && f.line === 1 && f.rule === 'aws-access-key'))
    assert.equal(stagedSecret.text.includes(fakeAws), false, 'staged scan must not print the full token')
    git(['reset', '-q', '--', stagedLeakFile])
    await rm(join(workspace, stagedLeakFile), { force: true })

    // Regression: an added line that starts with "++ " appears as "+++ ..."
    // inside the hunk and must not be mistaken for a file header.
    const stagedPlusFile = 'src/staged-plus.env'
    await writeFile(join(workspace, stagedPlusFile), `++ ${fakeGithub}\n`)
    git(['add', stagedPlusFile])
    const stagedPlusSecret = await callOk(full, 'secret_scan', { staged: true })
    assert.ok(
      stagedPlusSecret.json.findings.some((f: any) => f.file === stagedPlusFile && f.line === 1 && f.rule === 'github-token'),
      'staged scan must find a secret on an added line starting with ++',
    )
    assert.equal(stagedPlusSecret.text.includes(fakeGithub), false, 'staged ++ line scan must not print the full token')
    git(['reset', '-q', '--', stagedPlusFile])
    await rm(join(workspace, stagedPlusFile), { force: true })

    // 7d. R465: code_health static hints for dead code, duplication, cycles and complexity.
    const r465Tools = await full.listTools()
    assert.equal(r465Tools.some((item) => item.name === 'mcp_booster_blast_radius'), false, 'retired blast radius tool is not listed')
    const codeHealthTool = r465Tools.find((item) => item.name === 'code_health')
    assert.ok(codeHealthTool, 'code_health must be registered in the full profile')
    assert.equal(codeHealthTool.annotations?.readOnlyHint, true, 'code_health is read-only')
    assert.equal(codeHealthTool.annotations?.idempotentHint, true, 'code_health is idempotent')
    assert.equal(codeHealthTool.annotations?.destructiveHint, false, 'code_health is not destructive')
    assert.equal(codeHealthTool.annotations?.openWorldHint, false, 'code_health stays local')

    await mkdir(join(workspace, 'src', 'health'), { recursive: true })
    await writeFile(
      join(workspace, 'src', 'health', 'a.ts'),
      [
        "import { beta } from './b'",
        'export function alpha(values: number[]) {',
        '  let total = 0',
        '  for (const value of values) {',
        '    total += value * 2',
        '  }',
        '  return total + beta(values).length',
        '}',
        'export function unusedHealth(x: number) { return x + 1 }',
        'export function dupAlpha(values: number[]) {',
        '  let total = 0',
        '  for (const value of values) {',
        '    total += value * 2',
        '  }',
        '  return total',
        '}',
      ].join('\n'),
    )
    await writeFile(
      join(workspace, 'src', 'health', 'b.ts'),
      [
        "import { alpha } from './a'",
        'export function beta(values: number[]) { return alpha([]) }',
        'export function dupBeta(values: number[]) {',
        '  let total = 0',
        '  for (const value of values) {',
        '    total += value * 2',
        '  }',
        '  return total',
        '}',
        'export function complexHealth(x: number): number {',
        '  let y = x',
        '  if (x > 1) { y += 1 }',
        '  if (x > 2) { y += 1 }',
        '  if (x > 3) { y += 1 }',
        '  if (x > 4) { y += 1 }',
        '  if (x > 5) { y += 1 }',
        '  if (x > 6) { y += 1 }',
        '  if (x > 7) { y += 1 }',
        '  if (x > 8) { y += 1 }',
        '  return y',
        '}',
      ].join('\n'),
    )
    await writeFile(join(workspace, 'src', 'health', 'orphan.ts'), 'export function orphanExport() { return 1 }\n')
    await writeFile(join(workspace, 'src', 'health', 'old.ts'), 'export function oldDeadHealth() { return 1 }\n')
    await writeFile(join(workspace, 'src', 'health', 'new.ts'), 'export function newDeadHealth() { return 1 }\n')
    git(['add', 'src/health'])
    git(['commit', '-m', 'add code health fixture'])
    await writeFile(
      join(workspace, 'src', 'health', 'new.ts'),
      ['export function newDeadHealth() { return 1 }', 'export function newDeadHealthTwo() { return 2 }'].join('\n'),
    )

    const deadHealth = await callOk(full, 'code_health', { action: 'dead_code', maxFindings: 50 })
    assert.equal(deadHealth.json.action, 'dead_code')
    assert.ok(deadHealth.json.filesScanned >= 5)
    assert.ok(deadHealth.json.findings.some((f: any) => f.kind === 'dead_export' && f.file === 'src/health/a.ts' && f.symbol === 'unusedHealth' && f.hintOnly === true))
    assert.ok(deadHealth.json.findings.some((f: any) => f.kind === 'dead_file' && f.file === 'src/health/orphan.ts'))
    assert.equal(deadHealth.raw.structuredContent?._untrustedContent?.dataOnly, true, 'code_health result is marked untrusted data')

    const changedHealth = await callOk(full, 'code_health', { action: 'dead_code', changedSince: 'HEAD', maxFindings: 50 })
    assert.equal(changedHealth.json.changedSince, 'HEAD')
    assert.ok(changedHealth.json.changedFilesCount >= 1)
    assert.ok(changedHealth.json.findings.some((f: any) => f.file === 'src/health/new.ts' && f.symbol === 'newDeadHealthTwo'))
    assert.ok(changedHealth.json.findings.every((f: any) => f.file !== 'src/health/old.ts'), 'changedSince filters unchanged files')
    const badChanged = await full.call('code_health', { action: 'dead_code', changedSince: '--no-index' })
    assert.equal(badChanged.isError, true)

    const dupHealth = await callOk(full, 'code_health', { action: 'duplication', maxFindings: 50 })
    assert.ok(dupHealth.json.findings.some((f: any) => f.kind === 'duplicate_function' && f.file === 'src/health/b.ts' && f.symbol === 'dupBeta' && f.related.some((r: any) => r.file === 'src/health/a.ts' && r.symbol === 'dupAlpha')))

    const cycleHealth = await callOk(full, 'code_health', { action: 'cycles', maxFindings: 50 })
    assert.ok(cycleHealth.json.findings.some((f: any) => f.kind === 'import_cycle' && f.related.some((r: any) => r.file === 'src/health/a.ts') && f.related.some((r: any) => r.file === 'src/health/b.ts')))

    const complexHealth = await callOk(full, 'code_health', { action: 'complexity', maxFindings: 50 })
    assert.equal(complexHealth.json.complexityThreshold, 8)
    assert.ok(complexHealth.json.findings.some((f: any) => f.kind === 'complexity_hotspot' && f.file === 'src/health/b.ts' && f.symbol === 'complexHealth' && f.metric >= 8))

    const boundedHealth = await callOk(full, 'code_health', { action: 'dead_code', maxFindings: 1 })
    assert.equal(boundedHealth.json.findings.length, 1)
    assert.equal(boundedHealth.json.truncated, true)

    const manyDeadLines: string[] = []
    for (let i = 0; i < 45; i += 1) manyDeadLines.push(`export function manyDead${i}() { return ${i} }`)
    await writeFile(join(workspace, 'src', 'health', 'many.ts'), manyDeadLines.join('\n') + '\n')
    const largeHealth = await callOk(full, 'code_health', { action: 'dead_code', maxFindings: 200 })
    assert.match(String(largeHealth.json.artifactId ?? ''), /^art_[0-9a-f]{16}$/, 'large code_health output is stored as an artifact')
    assert.equal(largeHealth.json.artifactUri, `agentenv://artifacts/${largeHealth.json.artifactId}`)

    // 7e. T192: local OpenAPI JSON validation and dryRun preview in http_request.
    {
      await mkdir(join(workspace, 'spec'), { recursive: true })
      const openapiSpec = {
        openapi: '3.0.3',
        info: { title: 'R468 demo', version: '1.0.0' },
        paths: {
          '/items/{id}': {
            get: {
              operationId: 'getItem',
              parameters: [
                { name: 'id', in: 'path', required: true, schema: { type: 'string', pattern: '^[a-z0-9-]+$' } },
                { name: 'verbose', in: 'query', schema: { type: 'boolean' } },
                { name: 'X-Trace', in: 'header', required: true, schema: { type: 'string', minLength: 2 } },
              ],
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        required: ['id', 'name', 'nested'],
                        additionalProperties: false,
                        properties: {
                          id: { type: 'string' },
                          name: { type: 'string' },
                          nested: {
                            type: 'object',
                            required: ['count'],
                            additionalProperties: false,
                            properties: { count: { type: 'integer' } },
                          },
                        },
                      },
                    },
                  },
                },
                '404': {
                  description: 'missing',
                  content: { 'application/json': { schema: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } } } },
                },
              },
            },
            post: {
              operationId: 'updateItem',
              parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
              requestBody: {
                required: true,
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['name'],
                      additionalProperties: false,
                      properties: {
                        name: { type: 'string', minLength: 2 },
                        tags: { type: 'array', items: { type: 'string' }, maxItems: 2 },
                        meta: {
                          type: 'object',
                          required: ['kind'],
                          additionalProperties: false,
                          properties: { kind: { type: 'string', enum: ['a', 'b'] } },
                        },
                      },
                    },
                  },
                },
              },
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        required: ['ok'],
                        additionalProperties: false,
                        properties: { ok: { type: 'boolean' } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }
      const unsupportedSpec = {
        openapi: '3.1.0',
        info: { title: 'R468 unsupported', version: '1.0.0' },
        paths: {
          '/u': {
            post: {
              operationId: 'unsupportedOp',
              requestBody: {
                required: true,
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: { x: { type: 'string', format: 'uuid' } },
                    },
                  },
                },
              },
              responses: { '200': { description: 'ok' } },
            },
          },
        },
      }
      await writeFile(join(workspace, 'spec', 'openapi.json'), JSON.stringify(openapiSpec))
      await writeFile(join(workspace, 'spec', 'unsupported.json'), JSON.stringify(unsupportedSpec))
      await writeFile(join(workspace, 'spec', 'spec.yaml'), 'openapi: 3.0.3\npaths: {}\n')

      let hits = 0
      const server = createServer((req, res) => {
        hits += 1
        const chunks: Buffer[] = []
        req.on('data', (chunk) => chunks.push(chunk as Buffer))
        req.on('end', () => {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const send = (status: number, payload: unknown) => {
            res.writeHead(status, { 'content-type': 'application/json' })
            res.end(JSON.stringify(payload))
          }
          if (url.pathname === '/items/abc' && req.method === 'GET') {
            return send(200, { id: 'abc', name: 'Widget', nested: { count: 2 } })
          }
          if (url.pathname === '/items/bad' && req.method === 'GET') {
            return send(200, { id: 'bad', name: 123, extra: true, nested: {} })
          }
          if (url.pathname === '/items/abc' && req.method === 'POST') {
            return send(200, { ok: true })
          }
          return send(404, { error: 'not found' })
        })
      })
      await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
      const address = server.address()
      const port = address && typeof address === 'object' ? address.port : 0
      const base = `http://127.0.0.1:${port}`
      try {
        const dryValid = await callOk(full, 'http_request', {
          url: `${base}/items/abc?verbose=true`,
          headers: { 'X-Trace': 'tr' },
          openapiPath: 'spec/openapi.json',
          dryRun: true,
        })
        assert.equal(dryValid.json.ok, true)
        assert.equal(dryValid.json.dryRun, true)
        assert.equal(dryValid.json.sent, false)
        assert.equal(dryValid.json.contract.request.status, 'valid')
        assert.equal(dryValid.json.contract.operationId, 'getItem')
        assert.equal(dryValid.json.contract.pathTemplate, '/items/{id}')
        assert.equal(dryValid.json.contract.openapiVersion, '3.0.3')
        assert.equal(hits, 0, 'dryRun must not send the HTTP request')

        const dryInvalid = await callOk(full, 'http_request', {
          url: `${base}/items/BAD?verbose=maybe`,
          headers: {},
          openapiPath: 'spec/openapi.json',
          dryRun: true,
        })
        assert.equal(dryInvalid.json.ok, false)
        assert.equal(dryInvalid.json.sent, false)
        assert.equal(dryInvalid.json.contract.request.status, 'invalid')
        const invalidMismatches = dryInvalid.json.contract.request.mismatches as Array<Record<string, any>>
        assert.ok(invalidMismatches.some((m) => m.location === 'path' && m.path === 'id' && m.keyword === 'pattern'))
        assert.ok(invalidMismatches.some((m) => m.location === 'query' && m.path === 'verbose' && m.keyword === 'type'))
        assert.ok(invalidMismatches.some((m) => m.location === 'header' && m.path === 'X-Trace' && m.keyword === 'required'))
        assert.equal(hits, 0, 'invalid dryRun must not send')

        const blocked = await callOk(full, 'http_request', {
          url: `${base}/items/abc?verbose=true`,
          headers: {},
          openapiPath: 'spec/openapi.json',
          validateResponse: true,
        })
        assert.equal(blocked.json.ok, false)
        assert.equal(blocked.json.sent, false)
        assert.equal(blocked.json.contract.request.status, 'invalid')
        assert.equal(hits, 0, 'invalid request must be refused before sending')

        const validGet = await callOk(full, 'http_request', {
          url: `${base}/items/abc?verbose=true`,
          headers: { 'X-Trace': 'tr' },
          openapiPath: 'spec/openapi.json',
          validateResponse: true,
        })
        assert.equal(validGet.json.sent, true)
        assert.equal(validGet.json.contract.request.status, 'valid')
        assert.equal(validGet.json.contract.response.status, 'valid')
        assert.equal(validGet.json.contract.valid, true)
        assert.equal(JSON.parse(validGet.json.body).name, 'Widget')
        assert.equal(hits, 1)

        const badResponse = await callOk(full, 'http_request', {
          url: `${base}/items/bad`,
          headers: { 'x-trace': 'tr' },
          openapiPath: 'spec/openapi.json',
          validateResponse: true,
        })
        assert.equal(badResponse.json.ok, true)
        assert.equal(badResponse.json.sent, true)
        assert.equal(badResponse.json.contract.request.status, 'valid')
        assert.equal(badResponse.json.contract.response.status, 'invalid')
        assert.equal(badResponse.json.contract.valid, false)
        const responseMismatches = badResponse.json.contract.response.mismatches as Array<Record<string, any>>
        assert.ok(responseMismatches.some((m) => m.location === 'response.body' && m.path === '$.name' && m.keyword === 'type'))
        assert.ok(responseMismatches.some((m) => m.location === 'response.body' && m.path === '$.nested.count' && m.keyword === 'required'))
        assert.ok(responseMismatches.some((m) => m.location === 'response.body' && m.path === '$.extra' && m.keyword === 'additionalProperties'))
        assert.equal(hits, 2)

        const postValid = await callOk(full, 'http_request', {
          url: `${base}/items/abc`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'New', tags: ['x'], meta: { kind: 'a' } }),
          openapiPath: 'spec/openapi.json',
          operationId: 'updateItem',
          validateResponse: true,
        })
        assert.equal(postValid.json.sent, true)
        assert.equal(postValid.json.contract.operationId, 'updateItem')
        assert.equal(postValid.json.contract.request.status, 'valid')
        assert.equal(postValid.json.contract.response.status, 'valid')
        assert.equal(postValid.json.contract.valid, true)
        assert.equal(hits, 3)

        const postInvalid = await callOk(full, 'http_request', {
          url: `${base}/items/abc`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'N', meta: { kind: 'c' } }),
          openapiPath: 'spec/openapi.json',
          operationId: 'updateItem',
          dryRun: true,
        })
        assert.equal(postInvalid.json.ok, false)
        assert.equal(postInvalid.json.sent, false)
        const postMismatches = postInvalid.json.contract.request.mismatches as Array<Record<string, any>>
        assert.ok(postMismatches.some((m) => m.location === 'body' && m.path === '$.name' && m.keyword === 'minLength'))
        assert.ok(postMismatches.some((m) => m.location === 'body' && m.path === '$.meta.kind' && m.keyword === 'enum'))
        assert.equal(hits, 3)

        const unsupported = await callOk(full, 'http_request', {
          url: `${base}/u`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ x: 'abc' }),
          openapiPath: 'spec/unsupported.json',
          operationId: 'unsupportedOp',
          dryRun: true,
        })
        assert.equal(unsupported.json.ok, false)
        assert.equal(unsupported.json.sent, false)
        assert.equal(unsupported.json.contract.request.status, 'unsupported')
        assert.equal(unsupported.json.contract.request.valid, false)
        assert.ok((unsupported.json.contract.request.unsupported as Array<Record<string, any>>).some((item) => item.keyword === 'format'))

        const missingSpec = await full.call('http_request', { url: `${base}/items/abc`, dryRun: true })
        assert.equal(missingSpec.isError, true)
        assert.equal(missingSpec.json.code, 'OPENAPI_REQUIRED')
        const yamlSpec = await full.call('http_request', {
          url: `${base}/items/abc`,
          openapiPath: 'spec/spec.yaml',
          dryRun: true,
        })
        assert.equal(yamlSpec.isError, true)
        assert.equal(yamlSpec.json.code, 'OPENAPI_INVALID')
        const resetHttpCircuit = await callOk(full, 'http_request', {
          url: `${base}/items/abc?verbose=true`,
          headers: { 'X-Trace': 'tr' },
          openapiPath: 'spec/openapi.json',
          dryRun: true,
        })
        assert.equal(resetHttpCircuit.json.contract.request.status, 'valid', 'a success resets the HTTP circuit breaker')
        const escapedSpec = await full.call('http_request', {
          url: `${base}/items/abc`,
          openapiPath: '../outside.json',
          dryRun: true,
        })
        assert.equal(escapedSpec.isError, true)
        assert.equal(escapedSpec.json.code, 'OPENAPI_PATH_INVALID')
        const missingOp = await full.call('http_request', {
          url: `${base}/items/abc`,
          openapiPath: 'spec/openapi.json',
          operationId: 'missingOp',
          dryRun: true,
        })
        assert.equal(missingOp.isError, true)
        assert.equal(missingOp.json.code, 'OPENAPI_OPERATION_NOT_FOUND')
      } finally {
        await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
      }
    }

    // 8. Profile budget: the real tools/list for coding and gateway excludes the new tools.
    const codingSelection = resolveMcpProfileSelection({ profile: 'coding' })
    const coding = await openServer(stores, {
      profile: 'coding',
      allowedGroups: codingSelection.groups,
      allowedExtraTools: codingSelection.allowedExtraTools,
      excludedTools: codingSelection.excludedTools,
    })
    try {
      const codingTools = (await coding.listTools()).map((tool) => tool.name)
      assert.equal(codingTools.length, 40, 'coding profile must stay at 40 tools')
      for (const name of ['capability_lookup', 'planning_notebook', 'symbol_search', 'symbol_trace', 'code_impact', 'code_health', 'secret_scan', 'doc_to_markdown', 'archive_read', 'time_convert']) {
        assert.equal(codingTools.includes(name), false, `coding profile must exclude ${name}`)
      }
    } finally {
      await coding.close()
    }
    const gatewaySelection = resolveMcpProfileSelection({ profile: 'gateway' })
    const gateway = await openServer(stores, {
      profile: 'gateway',
      allowedGroups: gatewaySelection.groups,
      allowedExtraTools: gatewaySelection.allowedExtraTools,
      excludedTools: gatewaySelection.excludedTools,
    })
    try {
      const gatewayTools = (await gateway.listTools()).map((tool) => tool.name)
      assert.equal(gatewayTools.length, 5, 'gateway profile must expose 4 meta-tools and submit_feedback')
      assert.ok(gatewayTools.includes('tool_describe'), 'gateway profile must include tool_describe')
      for (const name of ['capability_lookup', 'planning_notebook', 'symbol_search', 'symbol_trace', 'code_impact', 'code_health', 'secret_scan']) {
        assert.equal(gatewayTools.includes(name), false, `gateway profile must exclude ${name}`)
      }
    } finally {
      await gateway.close()
    }
  } finally {
    await full.close()
    try {
      await stores.traces.waitForPendingStrict()
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 5 })
    }
  }
  console.log('PASS capabilities: lookup, generated map, planning notebook, symbol search, profile budgets')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

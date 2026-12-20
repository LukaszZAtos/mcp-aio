/**
 * R304 (T84): CI gate for the published context-cost claims.
 *
 * `--recorded` (default, offline): no network and no model key. It runs the
 * existing `context-cost-check.mts --live` check in-process (the app listens
 * on a loopback port with a temporary home), compares every profile's prefix
 * hash, tool count, byte count and token total with the committed values in
 * `scripts/context-cost-prefix-hashes.json`, the README profile table and
 * `docs/tool-discovery.md`, recomputes every USD figure in
 * `docs/context-cost-model.md`, and checks the site's generated
 * `src/cost-data.ts` and `src/calculator-evidence.generated.ts` against the
 * evidence `scripts/check-facts.mjs` uses. On drift it prints the old value,
 * the new value, the delta, the file to regenerate and the command for it.
 *
 * `--live`: non-blocking live measurement. When `CONTEXT_COST_LIVE_URL` is
 * set (and optional `CONTEXT_COST_LIVE_TOKEN`), it reads `tools/list` for all
 * 7 profiles from that server and reports drift. An unreachable server is
 * reported with a warning and exits 0; drift exits 1 so the workflow can keep
 * the job non-blocking. Without a URL it runs the in-process measurement.
 *
 * Run from console/:
 *   npx tsx scripts/context-cost-ci.mts --recorded
 *   npx tsx scripts/context-cost-ci.mts --live
 */
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  PROFILE_IDS,
  R14_CODING_SCHEMA,
  T55_FULL_SCHEMA,
  T55_GATEWAY_SCHEMA,
  checkContextCostModel,
  parseProfileTable,
  parseToolDiscoveryCostTable,
  prefixHash,
  snapshotEstimateTokens,
  type PrefixHashFile,
  type ProfileId,
  type ProfileMeasurement,
} from './context-cost-check.mts'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'
import { checkUpstreamBudget } from './upstream-budget-check.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const LIVE = process.argv.includes('--live')
const MODE = LIVE ? 'live' : 'recorded'

const HASH_FILE = 'console/scripts/context-cost-prefix-hashes.json'
const HASH_COMMAND = 'cd console && npx tsx scripts/context-cost-check.mts --live --write-hashes'
const USD_FILE = 'console/docs/context-cost-model.md'
const USD_COMMAND = 'cd console && npx tsx scripts/context-cost-check.mts'
const README_FILE = 'README.md'
const DISCOVERY_FILE = 'console/docs/tool-discovery.md'
const COST_DATA_FILE = 'src/cost-data.ts'
const CALCULATOR_FILE = 'src/calculator-evidence.generated.ts'
const SITE_COMMAND = 'bun run check:facts --write'

interface Drift {
  profile: string
  field: string
  oldValue: string
  newValue: string
  delta?: string
  file: string
  command: string
}

const drifts: Drift[] = []
const notes: string[] = []

function deltaOf(oldValue: number, newValue: number): string {
  const diff = newValue - oldValue
  return diff > 0 ? `+${diff}` : String(diff)
}

function addNumberDrift(
  profile: string,
  field: string,
  oldValue: number,
  newValue: number,
  file: string,
  command: string,
): void {
  if (oldValue === newValue) return
  drifts.push({
    profile,
    field,
    oldValue: String(oldValue),
    newValue: String(newValue),
    delta: deltaOf(oldValue, newValue),
    file,
    command,
  })
}

function addStringDrift(
  profile: string,
  field: string,
  oldValue: string,
  newValue: string,
  file: string,
  command: string,
): void {
  if (oldValue === newValue) return
  drifts.push({ profile, field, oldValue, newValue, file, command })
}

function printDrifts(): void {
  for (const drift of drifts) {
    const delta = drift.delta ? ` delta=${drift.delta}` : ''
    console.error(
      `DRIFT ${drift.profile} ${drift.field}: old=${drift.oldValue} new=${drift.newValue}${delta}`,
    )
    console.error(`  file: ${drift.file}`)
    console.error(`  regenerate: ${drift.command}`)
  }
}

interface MeasuredRow {
  profile: ProfileId
  tools: number
  bytes: number
  tokens: number
  table: number
  estimate: number
  hash: string
  orderStable: boolean
  restartStable: boolean
}

const PROFILE_LINE =
  /^\s{2}([a-z]+)\s+tools=\s*(\d+)\s+bytes=\s*(\d+)\s+tokens=\s*(\d+)\s+table=\s*(\d+)\s+estimate=\s*(\d+)\s+hash=([0-9a-f]+)\s+order=(\S+)\s+restart=(\S+)\s*$/

function parseProfileLines(output: string): MeasuredRow[] {
  const rows: MeasuredRow[] = []
  for (const line of output.split('\n')) {
    const match = PROFILE_LINE.exec(line)
    if (!match) continue
    const profile = match[1] as ProfileId
    if (!PROFILE_IDS.includes(profile)) continue
    rows.push({
      profile,
      tools: Number(match[2]),
      bytes: Number(match[3]),
      tokens: Number(match[4]),
      table: Number(match[5]),
      estimate: Number(match[6]),
      hash: match[7]!,
      orderStable: match[8] === 'ok',
      restartStable: match[9] === 'ok',
    })
  }
  return rows
}

interface InProcessResult {
  ok: boolean
  status: number | null
  reason: string
  rows: MeasuredRow[]
  output: string
}

function runInProcessCheck(): InProcessResult {
  const result = spawnSync('npx', ['tsx', 'scripts/context-cost-check.mts', '--live'], {
    cwd: consoleRoot,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, NO_UPDATE_NOTIFIER: '1' },
  })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  const rows = parseProfileLines(output)
  if (result.error) {
    return { ok: false, status: null, reason: String(result.error.message ?? result.error), rows, output }
  }
  if (rows.length === 0) {
    const lastLine = output.trim().split('\n').filter(Boolean).at(-1) ?? 'no output'
    return { ok: false, status: result.status, reason: lastLine, rows, output }
  }
  return {
    ok: result.status === 0,
    status: result.status,
    reason: result.status === 0 ? '' : 'context-cost-check.mts --live exited non-zero',
    rows,
    output,
  }
}

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
}

const LIVE_PROTOCOL = '2026-07-28'

async function probeLiveServer(baseUrl: string, token: string): Promise<ProfileMeasurement[]> {
  const base = baseUrl.replace(/\/$/, '')
  const measurements: ProfileMeasurement[] = []
  for (const profile of PROFILE_IDS) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': LIVE_PROTOCOL,
      'Mcp-Method': 'tools/list',
    }
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await fetch(`${base}/mcp?profile=${encodeURIComponent(profile)}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': LIVE_PROTOCOL,
            'io.modelcontextprotocol/clientInfo': { name: 'context-cost-ci', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
      signal: AbortSignal.timeout(15_000),
    })
    const text = await response.text()
    const payload = payloadOf(response.headers.get('content-type') ?? '', text)
    const result = (payload.result ?? {}) as { tools?: Record<string, unknown>[] }
    if (response.status !== 200 || !Array.isArray(result.tools)) {
      const error = payload.error as { message?: string } | undefined
      throw new Error(`tools/list for ${profile} failed: ${error?.message ?? response.status}`)
    }
    const tools = result.tools
    const prefixText = JSON.stringify({ tools })
    const measured = await measureTokens(prefixText)
    if (!measured.measured) throw new Error(`tokenizer unavailable for ${profile}: ${measured.reason ?? 'unknown'}`)
    measurements.push({
      profile,
      tools: tools.length,
      bytes: Buffer.byteLength(prefixText, 'utf8'),
      tokens: measured.tokens,
      estimate: snapshotEstimateTokens(tools),
      hash: prefixHash(tools),
      orderStable: true,
      restartStable: true,
    })
  }
  return measurements
}

async function checkClaims(
  rows: MeasuredRow[],
  checkExitOk: boolean,
): Promise<void> {
  const [hashesText, readme, discoveryDoc, costDoc] = await Promise.all([
    readFile(join(consoleRoot, 'scripts', 'context-cost-prefix-hashes.json'), 'utf8'),
    readFile(join(repoRoot, 'README.md'), 'utf8'),
    readFile(join(consoleRoot, 'docs', 'tool-discovery.md'), 'utf8'),
    readFile(join(consoleRoot, 'docs', 'context-cost-model.md'), 'utf8'),
  ])
  const hashes = JSON.parse(hashesText) as PrefixHashFile
  await checkUpstreamBudget(hashes.profiles.gateway.tokens)
  const profileTable = parseProfileTable(readme)
  const discoveryCost = parseToolDiscoveryCostTable(discoveryDoc)
  const byProfile = new Map(rows.map((row) => [row.profile, row]))

  // Every USD figure in the cost model must still recompute from the stated
  // token counts, prices and cache multipliers.
  const usd = checkContextCostModel(costDoc)
  for (const mismatch of usd.mismatches) {
    const docFigure = mismatch.match(/^\$([0-9][0-9,]*(?:\.[0-9]+)?)/)
    drifts.push({
      profile: 'context-cost-model',
      field: 'USD figure',
      oldValue: docFigure ? `$${docFigure[1]}` : 'documented',
      newValue: docFigure ? 'no matching recomputed figure' : mismatch,
      file: USD_FILE,
      command: USD_COMMAND,
    })
  }

  for (const profile of PROFILE_IDS) {
    const row = byProfile.get(profile)
    if (!row) {
      drifts.push({
        profile,
        field: 'measurement',
        oldValue: 'present in committed data',
        newValue: 'missing from the live check',
        file: HASH_FILE,
        command: 'cd console && npx tsx scripts/context-cost-check.mts --live',
      })
      continue
    }
    const expected = hashes.profiles?.[profile]
    if (!expected) {
      drifts.push({
        profile,
        field: 'prefix hash entry',
        oldValue: 'present',
        newValue: 'missing',
        file: HASH_FILE,
        command: HASH_COMMAND,
      })
    } else {
      addNumberDrift(profile, 'tools', expected.tools, row.tools, HASH_FILE, HASH_COMMAND)
      addNumberDrift(profile, 'bytes', expected.bytes, row.bytes, HASH_FILE, HASH_COMMAND)
      addNumberDrift(profile, 'tokens', expected.tokens, row.tokens, HASH_FILE, HASH_COMMAND)
      addStringDrift(profile, 'prefix hash', expected.hash.slice(0, 16), row.hash.slice(0, 16), HASH_FILE, HASH_COMMAND)
    }

    const tableRow = profileTable[profile]
    if (!tableRow) {
      drifts.push({
        profile,
        field: 'README profile table row',
        oldValue: 'present',
        newValue: 'missing',
        file: README_FILE,
        command: 'restore the row in the README.md profile table to the measured values',
      })
    } else {
      addNumberDrift(profile, 'tools (README)', tableRow.tools, row.tools, README_FILE, 'update the README.md profile table (hand-maintained)')
      addNumberDrift(profile, 'tokens (README)', tableRow.tokens, row.tokens, README_FILE, 'update the README.md profile table (hand-maintained)')
    }

    if (!row.orderStable) {
      addStringDrift(profile, 'repeat tools/list bytes', 'identical', 'changed', 'console/server.ts', 'make tools/list byte-identical on repeated calls')
    }
    if (!row.restartStable) {
      addStringDrift(profile, 'restart tools/list bytes', 'identical', 'changed', 'console/server.ts', 'make tools/list byte-identical after a restart')
    }

    if (profile === 'gateway' || profile === 'full') {
      const expectedEstimate =
        profile === 'gateway' ? discoveryCost.gatewaySchemaTokens : discoveryCost.fullSchemaTokens
      if (expectedEstimate === undefined) {
        drifts.push({
          profile,
          field: 'tool-discovery.md schema tokens',
          oldValue: 'present',
          newValue: 'missing',
          file: DISCOVERY_FILE,
          command: 'cd console && npm run eval:agent-ux',
        })
      } else {
        addNumberDrift(
          profile,
          'snapshot estimate (tool-discovery.md)',
          expectedEstimate,
          row.estimate,
          DISCOVERY_FILE,
          'cd console && npm run eval:agent-ux',
        )
      }
    }
  }

  // The published USD model uses measured T55/R14 constants. A changed
  // profile that was not re-priced leaves those constants stale.
  const documentedConstants: { profile: ProfileId; constant: number }[] = [
    { profile: 'gateway', constant: T55_GATEWAY_SCHEMA },
    { profile: 'full', constant: T55_FULL_SCHEMA },
    { profile: 'coding', constant: R14_CODING_SCHEMA },
  ]
  for (const { profile, constant } of documentedConstants) {
    const row = byProfile.get(profile)
    if (!row) continue
    if (constant !== row.tokens) {
      drifts.push({
        profile,
        field: 'documented schema token constant',
        oldValue: String(constant),
        newValue: String(row.tokens),
        delta: deltaOf(constant, row.tokens),
        file: 'console/scripts/context-cost-check.mts and console/docs/context-cost-model.md',
        command: USD_COMMAND,
      })
    }
  }

  if (!checkExitOk && drifts.length === 0) {
    drifts.push({
      profile: 'context-cost-check.mts --live',
      field: 'exit status',
      oldValue: 'exit 0',
      newValue: 'non-zero',
      file: HASH_FILE,
      command: 'cd console && npx tsx scripts/context-cost-check.mts --live',
    })
  }

  console.log(
    `checked ${rows.length} profiles against ${HASH_FILE}, ${README_FILE} and ${DISCOVERY_FILE}; ${usd.docFigures.length} USD figures in ${USD_FILE} against ${usd.computed} recomputed values`,
  )
}

interface SiteCostRow {
  id: string
  tools: number
  tokens: number
  measured: boolean
}

function parseCostRows(source: string): Map<string, SiteCostRow> {
  const rows = new Map<string, SiteCostRow>()
  for (const match of source.matchAll(
    /\{ id: '([a-z]+)', tools: (\d+), tokens: (\d+), measured: (true|false) \}/g,
  )) {
    rows.set(match[1]!, {
      id: match[1]!,
      tools: Number(match[2]),
      tokens: Number(match[3]),
      measured: match[4] === 'true',
    })
  }
  return rows
}

async function checkSiteData(): Promise<void> {
  let costDataSource = ''
  let calculatorSource = ''
  try {
    costDataSource = await readFile(join(repoRoot, 'src', 'cost-data.ts'), 'utf8')
    calculatorSource = await readFile(join(repoRoot, 'src', 'calculator-evidence.generated.ts'), 'utf8')
  } catch (error) {
    drifts.push({
      profile: 'site',
      field: 'generated cost data',
      oldValue: 'present',
      newValue: `unreadable: ${String(error)}`,
      file: `${COST_DATA_FILE}, ${CALCULATOR_FILE}`,
      command: SITE_COMMAND,
    })
    return
  }

  let snapshot: { profiles?: Record<string, { tools?: unknown[]; count?: number }> } = {}
  let tasks: {
    generatedAt?: string
    schema?: Record<string, { tools?: number; tokens?: number; tokensMeasured?: boolean }>
  } = {}
  let evalJson: { generatedAt?: string; discovery?: Record<string, unknown> } = {}
  try {
    snapshot = JSON.parse(
      await readFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'tools-snapshot.json'), 'utf8'),
    ) as typeof snapshot
    tasks = JSON.parse(
      await readFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'tasks.json'), 'utf8'),
    ) as typeof tasks
    evalJson = JSON.parse(
      await readFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'eval.json'), 'utf8'),
    ) as typeof evalJson
  } catch (error) {
    drifts.push({
      profile: 'site',
      field: 'generated evidence sources',
      oldValue: 'readable',
      newValue: `unreadable: ${String(error)}`,
      file: COST_DATA_FILE,
      command: SITE_COMMAND,
    })
    return
  }

  const actualRows = parseCostRows(costDataSource)
  const expectedRows = new Map<string, SiteCostRow>()
  for (const id of PROFILE_IDS) {
    const profile = snapshot.profiles?.[id]
    const measured = tasks.schema?.[id]
    const tools = Array.isArray(profile?.tools) ? profile!.tools!.length : 0
    const tokens = Number(measured?.tokens)
    const measuredOk = measured?.tokensMeasured === true && Number.isFinite(tokens) && tokens > 0
    expectedRows.set(id, { id, tools, tokens: measuredOk ? tokens : 0, measured: measuredOk })
  }

  for (const id of PROFILE_IDS) {
    const actual = actualRows.get(id)
    const expected = expectedRows.get(id)!
    if (!actual) {
      drifts.push({
        profile: id,
        field: 'src/cost-data.ts profile row',
        oldValue: 'present',
        newValue: 'missing',
        file: COST_DATA_FILE,
        command: SITE_COMMAND,
      })
      continue
    }
    addNumberDrift(id, 'site tools (cost-data)', actual.tools, expected.tools, COST_DATA_FILE, SITE_COMMAND)
    addNumberDrift(id, 'site schema tokens (cost-data)', actual.tokens, expected.tokens, COST_DATA_FILE, SITE_COMMAND)
    addStringDrift(
      id,
      'site measured flag (cost-data)',
      String(actual.measured),
      String(expected.measured),
      COST_DATA_FILE,
      SITE_COMMAND,
    )
  }

  // Calculator evidence: compare the values that come from eval.json and
  // tasks.json with the committed generated file.
  const discovery = (evalJson.discovery ?? {}) as {
    queries?: number
    gatewayTools?: number
    fullTools?: number
    gateway?: { schemaTokens?: number; avgScenarioTokens?: number }
    full?: { schemaTokens?: number; avgScenarioTokens?: number }
  }
  const readNumber = (pattern: RegExp): number | null => {
    const match = pattern.exec(calculatorSource)
    return match ? Number(match[1]) : null
  }
  const checkCalculatorNumber = (field: string, actual: number | null, expected: number): void => {
    if (actual === null) {
      drifts.push({
        profile: 'site',
        field: `calculator evidence ${field}`,
        oldValue: 'present',
        newValue: 'missing',
        file: CALCULATOR_FILE,
        command: SITE_COMMAND,
      })
      return
    }
    addNumberDrift('site', `calculator evidence ${field}`, actual, expected, CALCULATOR_FILE, SITE_COMMAND)
  }
  checkCalculatorNumber(
    'schemaRange.gateway',
    readNumber(/schemaRange:\s*\{\s*gateway:\s*(\d+),/),
    expectedRows.get('gateway')!.tokens,
  )
  checkCalculatorNumber(
    'schemaRange.full',
    readNumber(/schemaRange:\s*\{[\s\S]*?full:\s*(\d+),/),
    expectedRows.get('full')!.tokens,
  )
  checkCalculatorNumber(
    'hardQueries.queries',
    readNumber(/hardQueries:\s*\{\s*queries:\s*(\d+),/),
    Number(discovery.queries ?? 0),
  )
  checkCalculatorNumber(
    'hardQueries.schemaOnly.gateway',
    readNumber(/schemaOnly:\s*\{\s*gateway:\s*(\d+),/),
    Number(discovery.gateway?.schemaTokens ?? 0),
  )
  checkCalculatorNumber(
    'hardQueries.schemaOnly.full',
    readNumber(/schemaOnly:\s*\{[\s\S]*?full:\s*(\d+),/),
    Number(discovery.full?.schemaTokens ?? 0),
  )
  checkCalculatorNumber(
    'hardQueries.averageTask.gateway',
    readNumber(/averageTask:\s*\{\s*gateway:\s*(\d+),/),
    Number(discovery.gateway?.avgScenarioTokens ?? 0),
  )
  checkCalculatorNumber(
    'hardQueries.averageTask.full',
    readNumber(/averageTask:\s*\{[\s\S]*?full:\s*(\d+),/),
    Number(discovery.full?.avgScenarioTokens ?? 0),
  )

  // Run the existing generator check offline (`MCP_AIO_DIR` makes it read the
  // local checkout, so no network and no registry fetch). It is the authority
  // for the full generated files; the comparisons above add the old/new/delta
  // details and the two files this job owns.
  const facts = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'check-facts.mjs')], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, MCP_AIO_DIR: repoRoot },
  })
  const factsOutput = `${facts.stdout ?? ''}${facts.stderr ?? ''}`
  const costStale = /^FAIL cost-data /m.test(factsOutput)
  const calculatorStale = /^FAIL calculator evidence /m.test(factsOutput)
  if (costStale && !drifts.some((drift) => drift.file === COST_DATA_FILE)) {
    drifts.push({
      profile: 'site',
      field: 'src/cost-data.ts freshness',
      oldValue: 'fresh',
      newValue: 'stale',
      file: COST_DATA_FILE,
      command: SITE_COMMAND,
    })
  }
  if (calculatorStale && !drifts.some((drift) => drift.file === CALCULATOR_FILE)) {
    drifts.push({
      profile: 'site',
      field: 'src/calculator-evidence.generated.ts freshness',
      oldValue: 'fresh',
      newValue: 'stale',
      file: CALCULATOR_FILE,
      command: SITE_COMMAND,
    })
  }
  if (facts.error) {
    notes.push(`check-facts could not start: ${String(facts.error.message ?? facts.error)}`)
  } else if (facts.status !== 0 && !costStale && !calculatorStale) {
    notes.push('check-facts reported unrelated stale data; only cost-data and calculator evidence are owned by this job')
  }
  console.log(
    `checked ${COST_DATA_FILE} (${actualRows.size} profile rows) and ${CALCULATOR_FILE} against the committed evidence; check-facts exit ${facts.status ?? 'null'}`,
  )
}

const unreachable = (reason: string): number => {
  console.log(`::warning::Live context-cost server unreachable: ${reason}`)
  console.log('LIVE context-cost check skipped: the server was unreachable; this job is non-blocking.')
  return 0
}

async function main(): Promise<number> {
  let rows: MeasuredRow[] = []
  let checkExitOk = true

  if (LIVE && process.env.CONTEXT_COST_LIVE_URL) {
    const url = process.env.CONTEXT_COST_LIVE_URL
    const token = process.env.CONTEXT_COST_LIVE_TOKEN ?? ''
    console.log(`live measurement against ${url} (7 profiles)`)
    try {
      const measurements = await probeLiveServer(url, token)
      rows = measurements.map((row) => ({
        profile: row.profile,
        tools: row.tools,
        bytes: row.bytes,
        tokens: row.tokens,
        table: row.tokens,
        estimate: row.estimate,
        hash: row.hash,
        orderStable: row.orderStable,
        restartStable: row.restartStable,
      }))
    } catch (error) {
      return unreachable(String(error instanceof Error ? error.message : error))
    }
  } else {
    if (LIVE) console.log('CONTEXT_COST_LIVE_URL is not set; running the in-process measurement instead')
    const result = runInProcessCheck()
    if (result.rows.length === 0) {
      if (LIVE) return unreachable(result.reason)
      console.error(`FAIL context-cost CI (${MODE}): the in-process measurement did not run: ${result.reason}`)
      console.error('  file: console/scripts/context-cost-check.mts')
      console.error('  regenerate: cd console && npx tsx scripts/context-cost-check.mts --live')
      return 1
    }
    rows = result.rows
    checkExitOk = result.ok
    console.log(`in-process measurement finished (context-cost-check.mts --live exit ${result.status ?? 'null'})`)
  }

  await checkClaims(rows, checkExitOk)
  await checkSiteData()

  if (drifts.length > 0) {
    printDrifts()
    for (const note of notes) console.log(`NOTE ${note}`)
    console.error(`FAIL context-cost CI (${MODE}): ${drifts.length} drift(s) from the committed values`)
    return 1
  }
  for (const note of notes) console.log(`NOTE ${note}`)
  console.log(`PASS context-cost CI (${MODE}): all 7 profile prefix hashes and token totals, every documented USD figure, and the site cost data match their committed values`)
  return 0
}

process.exit(await main())

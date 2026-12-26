/**
 * R11 capability-gap suite.
 *
 * Covers the three keyless tools added after the registry/GitHub gap review:
 * - time_convert: instant conversion, wall-clock conversion across DST, current time, invalid zone;
 * - doc_to_markdown: HTML, CSV, JSON, text, DOCX, XLSX, PPTX, PDF, truncation, path safety;
 * - archive_read: zip/tar.gz/gz listing and entry reads, base64 for binary, path safety.
 *
 * Run from console/:
 *   npx tsx tests/capability-gaps.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateRawSync, gzipSync } from 'node:zlib'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function makeZip(files: Array<{ name: string; data: string | Buffer; deflate?: boolean }>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const raw = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8')
    const method = file.deflate ? 8 : 0
    const compressed = method === 8 ? deflateRawSync(raw) : raw
    const crc = crc32(raw)
    const name = Buffer.from(file.name, 'utf8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, compressed)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += 30 + name.length + compressed.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, eocd])
}

function makeTar(files: Array<{ name: string; data: string | Buffer }>): Buffer {
  const blocks: Buffer[] = []
  for (const file of files) {
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8')
    const header = Buffer.alloc(512)
    header.write(file.name, 0, 100, 'utf8')
    header.write('0000644\0', 100, 'ascii')
    header.write('0000000\0', 108, 'ascii')
    header.write('0000000\0', 116, 'ascii')
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii')
    header.write('00000000000\0', 136, 'ascii')
    header.fill(0x20, 148, 156)
    header.write('0', 156, 'ascii')
    header.write('ustar\0', 257, 'ascii')
    header.write('00', 263, 'ascii')
    let sum = 0
    for (const byte of header) sum += byte
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
    blocks.push(header, data)
    const pad = (512 - (data.length % 512)) % 512
    if (pad > 0) blocks.push(Buffer.alloc(pad))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

function testConfig(home: string, workspaceDir: string): Config {
  return {
    ...config,
    home,
    workspaceDir,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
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

async function openServer(home: string, workspaceDir: string, sessionId: string): Promise<OpenServer> {
  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')
  const stores = await createUnifiedStores(testConfig(home, workspaceDir))
  const { server } = buildMcpServerInstance(stores, {
    sessionId,
    agent: 'capability-gaps-test',
    profile: 'full',
    enforcePolicyGates: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'capability-gaps-client', version: '1.0.0' })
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
  const root = join('/tmp', `capability-gaps-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  await mkdir(workspace, { recursive: true })
  const server = await openServer(home, workspace, 'capability-gaps')
  try {
    // 0. Registration: all three tools are listed with an outputSchema and a model-facing description.
    const tools = await server.listTools()
    for (const name of ['time_convert', 'doc_to_markdown', 'archive_read']) {
      const tool = tools.find((item) => item.name === name)
      assert.ok(tool, `${name} must be registered`)
      assert.ok(tool.outputSchema, `${name} must declare outputSchema`)
      assert.match(String(tool.description), /When to use: .+\. Returns: .+\. Side effects: .+\./)
      assert.equal(tool.annotations?.readOnlyHint, true, `${name} must be read-only`)
    }

    // 1. time_convert: instant conversion, DST wall time, current time, invalid zone.
    {
      const instant = await callOk(server, 'time_convert', {
        time: '2026-12-16T12:00:00Z',
        timezone: 'Europe/Warsaw',
      })
      assert.equal(instant.json.iso, '2026-12-16T12:00:00.000Z')
      assert.equal(instant.json.date, '2026-12-16')
      assert.equal(instant.json.time, '13:00:00')
      assert.equal(instant.json.weekday, 'Wednesday')
      assert.equal(instant.json.offsetMinutes, 60)
      assert.equal(instant.json.offset, '+01:00')
      assert.equal(instant.json.isDst, false)

      const summer = await callOk(server, 'time_convert', {
        time: '2026-07-01 12:00',
        fromTimezone: 'Europe/Warsaw',
        timezone: 'America/New_York',
      })
      assert.equal(summer.json.iso, '2026-07-01T10:00:00.000Z')
      assert.equal(summer.json.time, '06:00:00')
      assert.equal(summer.json.offset, '-04:00')
      assert.equal(summer.json.offsetMinutes, -240)
      assert.equal(summer.json.isDst, true)
      assert.equal(summer.json.fromTimezone, 'Europe/Warsaw')

      const now = await callOk(server, 'time_convert', { timezone: 'Asia/Tokyo' })
      assert.equal(now.json.offset, '+09:00')
      assert.ok(Math.abs(Date.now() - now.json.epochMs) < 10_000, 'current time must be close to the system clock')

      const bad = await server.call('time_convert', { timezone: 'Mars/Olympus' })
      assert.equal(bad.isError, true, 'an unknown IANA zone must fail')
      assert.match(bad.text, /Unknown IANA timezone/)
    }

    // 2. doc_to_markdown: HTML, CSV, JSON, truncation and path safety.
    {
      await writeFile(
        join(workspace, 'page.html'),
        '<html><head><title>T</title><script>bad()</script></head><body><h1>Plan</h1><p>Use <strong>care</strong> and <a href="https://example.com">link</a>.</p><ul><li>One</li><li>Two</li></ul></body></html>',
      )
      const html = await callOk(server, 'doc_to_markdown', { path: 'page.html' })
      assert.equal(html.json.format, 'html')
      assert.match(html.json.markdown, /^# Plan/m)
      assert.match(html.json.markdown, /\*\*care\*\*/)
      assert.match(html.json.markdown, /\[link\]\(https:\/\/example\.com\)/)
      assert.match(html.json.markdown, /- One/)
      assert.doesNotMatch(html.json.markdown, /bad\(\)/)

      await writeFile(join(workspace, 'data.csv'), 'Name,Score\n"Alice, A.",10\nBob,7\n')
      const csv = await callOk(server, 'doc_to_markdown', { path: 'data.csv' })
      assert.equal(csv.json.format, 'csv')
      assert.match(csv.json.markdown, /\| Name \| Score \|/)
      assert.match(csv.json.markdown, /\| Alice, A\. \| 10 \|/)

      await writeFile(join(workspace, 'data.tsv'), 'key\tvalue\nx\t1\n')
      const tsv = await callOk(server, 'doc_to_markdown', { path: 'data.tsv' })
      assert.equal(tsv.json.format, 'tsv')
      assert.match(tsv.json.markdown, /\| key \| value \|/)

      await writeFile(join(workspace, 'conf.json'), '{"a":1,"b":[true]}')
      const jsonDoc = await callOk(server, 'doc_to_markdown', { path: 'conf.json' })
      assert.equal(jsonDoc.json.format, 'json')
      assert.match(jsonDoc.json.markdown, /```json/)
      assert.match(jsonDoc.json.markdown, /"a": 1/)

      await writeFile(join(workspace, 'long.txt'), 'x'.repeat(500))
      const cut = await callOk(server, 'doc_to_markdown', { path: 'long.txt', maxChars: 200 })
      assert.equal(cut.json.truncated, true)
      assert.equal(cut.json.chars, 200)
      assert.match(cut.json.warnings.join(' '), /cut at 200/)

      const escape = await server.call('doc_to_markdown', { path: '../outside.txt' })
      assert.equal(escape.isError, true, 'path traversal must fail')
    }

    // 3. doc_to_markdown: Office formats and PDF (built in memory, no fixture files).
    {
      const docx = makeZip([
        {
          name: 'word/document.xml',
          deflate: true,
          data:
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
            '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Report title</w:t></w:r></w:p>' +
            '<w:p><w:r><w:t>First paragraph.</w:t></w:r></w:p>' +
            '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Col A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Col B</w:t></w:r></w:p></w:tc></w:tr>' +
            '<w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
            '</w:body></w:document>',
        },
      ])
      await writeFile(join(workspace, 'report.docx'), docx)
      const doc = await callOk(server, 'doc_to_markdown', { path: 'report.docx' })
      assert.equal(doc.json.format, 'docx')
      assert.match(doc.json.markdown, /^# Report title/m)
      assert.match(doc.json.markdown, /First paragraph\./)
      assert.match(doc.json.markdown, /\| Col A \| Col B \|/)
      assert.match(doc.json.markdown, /\| 1 \| 2 \|/)

      const xlsx = makeZip([
        {
          name: 'xl/workbook.xml',
          data: '<workbook><sheets><sheet name="Scores" sheetId="1" r:id="rId1"/></sheets></workbook>',
        },
        {
          name: 'xl/_rels/workbook.xml.rels',
          data: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        },
        {
          name: 'xl/sharedStrings.xml',
          data: '<sst><si><t>Name</t></si><si><t>Score</t></si><si><t>Alice</t></si></sst>',
        },
        {
          name: 'xl/worksheets/sheet1.xml',
          deflate: true,
          data:
            '<worksheet><sheetData>' +
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
            '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>10</v></c></row>' +
            '</sheetData></worksheet>',
        },
      ])
      await writeFile(join(workspace, 'scores.xlsx'), xlsx)
      const sheet = await callOk(server, 'doc_to_markdown', { path: 'scores.xlsx' })
      assert.equal(sheet.json.format, 'xlsx')
      assert.match(sheet.json.markdown, /## Scores/)
      assert.match(sheet.json.markdown, /\| Name \| Score \|/)
      assert.match(sheet.json.markdown, /\| Alice \| 10 \|/)

      const pptx = makeZip([
        {
          name: 'ppt/slides/slide1.xml',
          data: '<p:sld><p:cSld><a:p><a:r><a:t>Deck title</a:t></a:r></a:p><a:p><a:r><a:t>Point one</a:t></a:r></a:p></p:cSld></p:sld>',
        },
      ])
      await writeFile(join(workspace, 'deck.pptx'), pptx)
      const slides = await callOk(server, 'doc_to_markdown', { path: 'deck.pptx' })
      assert.equal(slides.json.format, 'pptx')
      assert.match(slides.json.markdown, /## Slide 1/)
      assert.match(slides.json.markdown, /Deck title/)
      assert.match(slides.json.markdown, /Point one/)

      const pdfText = '%PDF-1.4\n1 0 obj << /Length 58 >>\nstream\nBT /F1 12 Tf 72 720 Td (Quarterly report) Tj ET\nendstream\nendobj\n%%EOF\n'
      await writeFile(join(workspace, 'brief.pdf'), pdfText, 'latin1')
      const pdf = await callOk(server, 'doc_to_markdown', { path: 'brief.pdf' })
      assert.equal(pdf.json.format, 'pdf')
      assert.match(pdf.json.markdown, /Quarterly report/)
    }

    // 4. archive_read: zip listing/extract, base64, tar.gz, gz, errors and path safety.
    {
      const binary = Buffer.from([0, 1, 2, 3, 255, 0, 42])
      const zip = makeZip([
        { name: 'notes/readme.txt', data: 'hello archive', deflate: true },
        { name: 'bin/data.bin', data: binary },
        { name: 'big.txt', data: 'a'.repeat(50) },
      ])
      await writeFile(join(workspace, 'bundle.zip'), zip)
      const listed = await callOk(server, 'archive_read', { path: 'bundle.zip' })
      assert.equal(listed.json.format, 'zip')
      assert.equal(listed.json.count, 3)
      assert.equal(listed.json.entry, null)
      assert.equal(listed.json.content, null)
      assert.ok(listed.json.entries.some((entry: { name: string; size: number }) => entry.name === 'notes/readme.txt' && entry.size === 13))

      const textEntry = await callOk(server, 'archive_read', { path: 'bundle.zip', entry: 'notes/readme.txt' })
      assert.equal(textEntry.json.encoding, 'utf8')
      assert.equal(textEntry.json.content, 'hello archive')
      assert.equal(textEntry.json.bytes, 13)
      assert.equal(textEntry.json.entry.name, 'notes/readme.txt')

      const binEntry = await callOk(server, 'archive_read', { path: 'bundle.zip', entry: 'bin/data.bin' })
      assert.equal(binEntry.json.encoding, 'base64')
      assert.deepEqual(Buffer.from(binEntry.json.content, 'base64'), binary)

      const cutEntry = await callOk(server, 'archive_read', { path: 'bundle.zip', entry: 'big.txt', maxBytes: 10 })
      assert.equal(cutEntry.json.bytes, 10)
      assert.equal(cutEntry.json.content, 'aaaaaaaaaa')
      assert.match(cutEntry.json.warnings.join(' '), /cut at 10 bytes/)

      const missingEntry = await server.call('archive_read', { path: 'bundle.zip', entry: 'absent.txt' })
      assert.equal(missingEntry.isError, true)
      assert.match(missingEntry.text, /was not found/)

      const tar = makeTar([
        { name: 'logs/app.log', data: 'line one\nline two\n' },
        { name: 'dir/', data: '' },
      ])
      await writeFile(join(workspace, 'logs.tar.gz'), gzipSync(tar))
      const tarListed = await callOk(server, 'archive_read', { path: 'logs.tar.gz' })
      assert.equal(tarListed.json.format, 'tar.gz')
      assert.equal(tarListed.json.count, 2)
      const tarEntry = await callOk(server, 'archive_read', { path: 'logs.tar.gz', entry: 'logs/app.log' })
      assert.equal(tarEntry.json.content, 'line one\nline two\n')

      await writeFile(join(workspace, 'plain.tar'), makeTar([{ name: 'a.txt', data: 'tar text' }]))
      const plainTar = await callOk(server, 'archive_read', { path: 'plain.tar', entry: 'a.txt' })
      assert.equal(plainTar.json.format, 'tar')
      assert.equal(plainTar.json.content, 'tar text')

      await writeFile(join(workspace, 'report.txt.gz'), gzipSync(Buffer.from('gzip content')))
      const gzListed = await callOk(server, 'archive_read', { path: 'report.txt.gz' })
      assert.equal(gzListed.json.format, 'gz')
      assert.equal(gzListed.json.count, 1)
      assert.equal(gzListed.json.entries[0].name, 'report.txt')
      const gzEntry = await callOk(server, 'archive_read', { path: 'report.txt.gz', entry: 'report.txt' })
      assert.equal(gzEntry.json.content, 'gzip content')
      assert.equal(gzEntry.json.encoding, 'utf8')

      await writeFile(join(workspace, 'not-an-archive.dat'), 'plain text')
      const badFormat = await server.call('archive_read', { path: 'not-an-archive.dat' })
      assert.equal(badFormat.isError, true)
      assert.match(badFormat.text, /Unsupported archive/)

      const escape = await server.call('archive_read', { path: '../outside.zip' })
      assert.equal(escape.isError, true, 'path traversal must fail')
    }

    await runR159Tests()
    await runR164Tests()
    await runR170Tests()
    await runR276Tests()
    console.log(
      'PASS capability gaps: time_convert, doc_to_markdown, archive_read, R159 client protocol, R164 resources list_changed, R170 tools list_changed/descriptions/capabilities, R276 symlink and TOCTOU containment',
    )
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** R276 / T70: a symlink or a swapped directory must never return content outside the allowed root. */
async function runR276Tests(): Promise<void> {
  const root = join('/tmp', `r276-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  const sandbox = join(home, 'sandbox')
  const outside = join(root, 'outside')
  await mkdir(workspace, { recursive: true })
  await mkdir(sandbox, { recursive: true })
  await mkdir(outside, { recursive: true })
  const SECRET = 'R276_OUTSIDE_SECRET_7f3a'
  await writeFile(join(outside, 'secret.txt'), `${SECRET}\noutside content`)
  await writeFile(join(outside, 'file.txt'), `${SECRET} swapped file`)
  await writeFile(join(outside, 'write-target.txt'), 'OUTSIDE_WRITE_TARGET_ORIGINAL')
  await writeFile(join(outside, 'secret.ts'), `export function r276OutsideSecret() { return '${SECRET}' }\n`)
  await writeFile(join(outside, 'secret.png'), 'OUTSIDE_PNG')
  await writeFile(join(outside, 'bundle.zip'), makeZip([{ name: 'secret.txt', data: `${SECRET} zip` }]))
  await writeFile(join(workspace, 'inside.txt'), 'inside normal content')
  await symlink(join(outside, 'secret.txt'), join(workspace, 'read-link.txt'))
  await symlink(outside, join(workspace, 'dir-link'))
  await symlink(join(outside, 'write-target.txt'), join(workspace, 'write-link.txt'))
  await symlink(join(outside, 'secret.txt'), join(workspace, 'delete-link.txt'))
  await symlink(join(outside, 'secret.txt'), join(workspace, 'doc-link.txt'))
  await symlink(join(outside, 'bundle.zip'), join(workspace, 'archive-link.zip'))
  await symlink(join(outside, 'secret.ts'), join(workspace, 'symbol-link.ts'))
  await symlink(join(outside, 'secret.png'), join(workspace, 'shot-link.png'))
  await symlink(join(outside, 'secret.txt'), join(workspace, 'rag-link.txt'))
  await symlink(outside, join(workspace, 'rag-dir'))
  await writeFile(join(sandbox, 'inside-sandbox.txt'), 'sandbox normal content')
  await symlink(join(outside, 'secret.txt'), join(sandbox, 'sbx-read-link.txt'))
  await symlink(join(outside, 'write-target.txt'), join(sandbox, 'sbx-write-link.txt'))
  await symlink(outside, join(sandbox, 'sbx-dir'))

  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')
  const cfg = testConfig(home, workspace)
  const stores = await createUnifiedStores(cfg)
  const { server } = buildMcpServerInstance(stores, {
    sessionId: 'r276-containment',
    agent: 'r276-test',
    profile: 'full',
    enforcePolicyGates: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'r276-client', version: '1.0.0' })
  await client.connect(clientTransport)
  const assertRefused = (reply: { isError: boolean; text: string }, label: string, extra = SECRET) => {
    assert.equal(reply.isError, true, `${label} must be refused`)
    assert.equal(reply.text.includes(extra), false, `${label} must not leak outside content`)
    assert.match(reply.text, /symbolic link|escapes|outside/i, `${label} must explain the refusal: ${reply.text}`)
  }
  try {
    // Normal relative paths still work in the workspace and the sandbox.
    const normal = await callClient(client, 'fs_read', { path: 'inside.txt' })
    assert.equal(normal.isError, false, normal.text)
    assert.equal(normal.json.content, 'inside normal content')
    const sandboxNormal = await callClient(client, 'fs_read', { path: 'inside-sandbox.txt', scope: 'sandbox' })
    assert.equal(sandboxNormal.isError, false, sandboxNormal.text)
    assert.equal(sandboxNormal.json.content, 'sandbox normal content')
    const writeNormal = await callClient(client, 'fs_write', { path: 'normal-new.txt', content: 'normal write' })
    assert.equal(writeNormal.isError, false, writeNormal.text)
    const editNormal = await callClient(client, 'fs_edit', { path: 'normal-new.txt', oldText: 'normal', newText: 'edited' })
    assert.equal(editNormal.isError, false, editNormal.text)
    const deleteNormal = await callClient(client, 'fs_delete', { path: 'normal-new.txt' })
    assert.equal(deleteNormal.isError, false, deleteNormal.text)
    const escapeNormal = await callClient(client, 'fs_read', { path: '../outside/secret.txt' })
    assert.equal(escapeNormal.isError, true, 'plain .. traversal must stay refused')

    // fs_read, fs_list, fs_grep, fs_edit, fs_write, fs_delete: workspace symlinks pointing outside.
    assertRefused(await callClient(client, 'fs_read', { path: 'read-link.txt' }), 'fs_read symlink')
    assertRefused(await callClient(client, 'fs_list', { path: 'dir-link' }), 'fs_list symlink directory')
    assertRefused(await callClient(client, 'fs_grep', { pattern: SECRET, path: 'dir-link' }), 'fs_grep symlink directory')
    const grepRoot = await callClient(client, 'fs_grep', { pattern: SECRET, path: '.' })
    assert.equal(grepRoot.isError, false, grepRoot.text)
    assert.equal(grepRoot.json.count, 0, 'fs_grep from the root must skip symlinked content')
    assert.equal(JSON.stringify(grepRoot.json.matches ?? []).includes(SECRET), false)
    assertRefused(
      await callClient(client, 'fs_edit', { path: 'read-link.txt', oldText: SECRET, newText: 'pwn' }),
      'fs_edit symlink',
    )
    assert.equal(await readFile(join(outside, 'secret.txt'), 'utf8'), `${SECRET}\noutside content`)
    assertRefused(
      await callClient(client, 'fs_write', { path: 'write-link.txt', content: 'OVERWRITTEN' }),
      'fs_write symlink',
    )
    assert.equal(await readFile(join(outside, 'write-target.txt'), 'utf8'), 'OUTSIDE_WRITE_TARGET_ORIGINAL')
    assertRefused(await callClient(client, 'fs_delete', { path: 'read-link.txt' }), 'fs_delete symlink file')
    assertRefused(await callClient(client, 'fs_delete', { path: 'dir-link', recursive: true }), 'fs_delete symlink directory')
    assert.equal(await readFile(join(outside, 'secret.txt'), 'utf8'), `${SECRET}\noutside content`)

    // Same six tools with scope=sandbox.
    assertRefused(await callClient(client, 'fs_read', { path: 'sbx-read-link.txt', scope: 'sandbox' }), 'sandbox fs_read')
    assertRefused(await callClient(client, 'fs_list', { path: 'sbx-dir', scope: 'sandbox' }), 'sandbox fs_list')
    assertRefused(await callClient(client, 'fs_grep', { pattern: SECRET, path: 'sbx-dir', scope: 'sandbox' }), 'sandbox fs_grep')
    assertRefused(
      await callClient(client, 'fs_edit', { path: 'sbx-read-link.txt', oldText: SECRET, newText: 'pwn', scope: 'sandbox' }),
      'sandbox fs_edit',
    )
    assertRefused(
      await callClient(client, 'fs_write', { path: 'sbx-write-link.txt', content: 'OVERWRITTEN', scope: 'sandbox' }),
      'sandbox fs_write',
    )
    assert.equal(await readFile(join(outside, 'write-target.txt'), 'utf8'), 'OUTSIDE_WRITE_TARGET_ORIGINAL')
    assertRefused(await callClient(client, 'fs_delete', { path: 'sbx-read-link.txt', scope: 'sandbox' }), 'sandbox fs_delete')
    assertRefused(
      await callClient(client, 'fs_delete', { path: 'sbx-dir', recursive: true, scope: 'sandbox' }),
      'sandbox fs_delete directory',
    )

    // Documents and symbols.
    assertRefused(await callClient(client, 'doc_to_markdown', { path: 'doc-link.txt' }), 'doc_to_markdown symlink')
    assertRefused(await callClient(client, 'archive_read', { path: 'archive-link.zip' }), 'archive_read symlink')
    assertRefused(
      await callClient(client, 'symbol_search', { query: 'r276OutsideSecret', path: 'symbol-link.ts' }),
      'symbol_search symlink',
    )

    // Browser screenshot path is refused before any browser work.
    assertRefused(
      await callClient(client, 'browser_screenshot', { url: 'https://example.com', path: 'shot-link.png' }),
      'browser_screenshot symlink',
    )
    assert.equal(await readFile(join(outside, 'secret.png'), 'utf8'), 'OUTSIDE_PNG')

    // RAG indexing must refuse symlinked files and directories.
    await assert.rejects(
      () => stores.rag.indexWorkspace({ path: 'rag-link.txt' }),
      /symbolic link|escapes|outside/i,
      'RAG must refuse a symlinked file',
    )
    await assert.rejects(
      () => stores.rag.indexWorkspace({ path: 'rag-dir' }),
      /symbolic link|escapes|outside/i,
      'RAG must refuse a symlinked directory',
    )

    // Goals: file_exists criterion must not read a symlinked outside file.
    const goal = await stores.goals.create({
      title: 'R276 symlink goal',
      objective: 'A symlinked file must not pass a file_exists criterion.',
      criteria: [{ title: 'outside file', kind: 'file_exists', target: 'read-link.txt', expectedText: SECRET }],
    })
    const verification = await stores.goals.verify(goal.id, {
      config: cfg,
      memory: stores.memory,
      skills: stores.skills,
      tasks: stores.tasks,
      evals: stores.evals,
    })
    const criterion = verification.goal.criteria[0]!
    assert.equal(criterion.status, 'failed', `goal criterion must fail: ${criterion.evidence ?? ''}`)
    assert.equal(verification.passedCount, 0)
    assert.equal(String(criterion.evidence ?? '').includes(SECRET), false, 'goal evidence must not leak outside content')

    // SandboxStore file API.
    await stores.sandboxes.init()
    const sbx = await stores.sandboxes.create({ name: 'r276 sandbox' })
    await symlink(join(outside, 'secret.txt'), join(sbx.rootDir, 'sbx-file-link.txt'))
    await symlink(join(outside, 'write-target.txt'), join(sbx.rootDir, 'sbx-file-write-link.txt'))
    await assert.rejects(
      () => stores.sandboxes.readFileInSandbox(sbx.id, 'sbx-file-link.txt'),
      /symbolic link|escapes|outside/i,
      'SandboxStore must refuse a symlinked file',
    )
    await assert.rejects(
      () => stores.sandboxes.writeFileInSandbox(sbx.id, 'sbx-file-write-link.txt', 'OVERWRITTEN'),
      /symbolic link|escapes|outside/i,
      'SandboxStore must refuse a symlinked write',
    )
    assert.equal(await readFile(join(outside, 'write-target.txt'), 'utf8'), 'OUTSIDE_WRITE_TARGET_ORIGINAL')

    // TOCTOU: swap a directory after the first containment check and before open.
    await mkdir(join(workspace, 'swap'))
    await writeFile(join(workspace, 'swap', 'file.txt'), 'benign')
    const fsx = (await import('../agent-env-mcp-server/src/lib/fsx.js')) as Record<string, unknown>
    const resolveInsideReal = fsx.resolveInsideReal as
      | ((rootDir: string, targetPath?: string, options?: { afterCheck?: () => Promise<void> }) => Promise<string>)
      | undefined
    assert.equal(typeof resolveInsideReal, 'function', 'fsx must export resolveInsideReal')
    let swapped = false
    await assert.rejects(
      () =>
        resolveInsideReal!(workspace, 'swap/file.txt', {
          afterCheck: async () => {
            if (swapped) return
            swapped = true
            await rename(join(workspace, 'swap'), join(workspace, 'swap-old'))
            await symlink(outside, join(workspace, 'swap'))
          },
        }),
      /symbolic link|escapes|outside/i,
      'a directory swapped between check and open must be refused',
    )
    assert.equal(swapped, true, 'the swap hook must have run')
    assertRefused(await callClient(client, 'fs_read', { path: 'swap/file.txt' }), 'fs_read after swap')
  } finally {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 4000): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('Timed out waiting for R159 condition')
}

async function callClient(client: { callTool: (input: { name: string; arguments: Record<string, unknown> }) => Promise<unknown> }, name: string, args: Record<string, unknown>) {
  const raw = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content?: Array<{ type?: string; text?: string }>; structuredContent?: Record<string, unknown> }
  const text = (raw.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
  let json: Record<string, any> = raw.structuredContent ?? {}
  if (!json || Object.keys(json).length === 0) {
    try {
      json = JSON.parse(text) as Record<string, any>
    } catch {
      json = {}
    }
  }
  return { isError: Boolean(raw.isError), text, json }
}

/** R159: client roots, resource subscriptions and sampling over the legacy SDK path. */
async function runR159Tests(): Promise<void> {
  const root = join('/tmp', `r159-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  const clientRoot1 = join(root, 'client-root-1')
  const clientRoot2 = join(root, 'client-root-2')
  await mkdir(workspace, { recursive: true })
  await mkdir(clientRoot1, { recursive: true })
  await mkdir(clientRoot2, { recursive: true })
  await writeFile(join(workspace, 'workspace-note.txt'), 'workspace file')
  await writeFile(join(clientRoot1, 'root1-note.txt'), 'client root one')
  await writeFile(join(clientRoot2, 'root2-note.txt'), 'client root two')
  await writeFile(join(root, 'outside.txt'), 'outside all roots')

  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')
  const openPair = async (
    name: string,
    cfg: Config,
    capabilities: Record<string, unknown>,
    beforeConnect?: (client: any) => void,
  ) => {
    const stores = await createUnifiedStores(cfg)
    const { server } = buildMcpServerInstance(stores, {
      sessionId: `r159-${name}`,
      agent: 'r159-test',
      profile: 'full',
      enforcePolicyGates: false,
    })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    const client = new Client({ name: `r159-${name}`, version: '1.0.0' }, { capabilities })
    beforeConnect?.(client)
    await client.connect(clientTransport)
    return {
      client,
      close: async () => {
        await client.close().catch(() => undefined)
        await server.close().catch(() => undefined)
      },
    }
  }

  const cfg = { ...testConfig(home, workspace), samplingEnabled: true }
  let rootUris = [pathToFileURL(clientRoot1).href]
  let rootsCalls = 0
  let samplingRequests = 0
  let sampledParams: any = null
  const pair = await openPair('main', cfg, { roots: { listChanged: true }, sampling: {}, resources: { subscribe: true } }, (client) => {
    client.setRequestHandler('roots/list', async () => {
      rootsCalls += 1
      return { roots: rootUris.map((uri) => ({ uri })) }
    })
    client.setRequestHandler('sampling/createMessage', async (request: any) => {
      samplingRequests += 1
      sampledParams = request.params as Record<string, any>
      return {
        model: 'host-selected-model',
        role: 'assistant',
        content: { type: 'text', text: 'sampled answer from host' },
        stopReason: 'endTurn',
      }
    })
  })
  try {
    // Roots: client root is an additional allowlist, not a replacement; non-file and unknown paths fail.
    const { normalizeClientRootUris } = await import('../agent-env-mcp-server/src/lib/client-roots.js')
    const normalized = normalizeClientRootUris([
      { uri: pathToFileURL(clientRoot1).href },
      { uri: 'https://example.com/not-a-file-root' },
      { uri: 'relative/path' },
    ])
    assert.deepEqual(normalized.roots, [clientRoot1])
    assert.equal(normalized.rejected, 2)
    await waitFor(() => rootsCalls >= 1)
    await new Promise((resolve) => setTimeout(resolve, 100))
    const root1Read = await callClient(pair.client, 'fs_read', { path: join(clientRoot1, 'root1-note.txt') })
    assert.equal(root1Read.isError, false, root1Read.text)
    assert.equal(root1Read.json.content, 'client root one')
    const outside = await callClient(pair.client, 'fs_read', { path: join(root, 'outside.txt') })
    assert.equal(outside.isError, true, 'a path outside workspace and client roots must fail')
    const workspaceRead = await callClient(pair.client, 'fs_read', { path: 'workspace-note.txt' })
    assert.equal(workspaceRead.isError, false)
    assert.equal(workspaceRead.json.content, 'workspace file')

    rootUris = [pathToFileURL(clientRoot2).href]
    await pair.client.sendRootsListChanged()
    await waitFor(() => rootsCalls >= 2)
    await new Promise((resolve) => setTimeout(resolve, 100))
    const root2Read = await callClient(pair.client, 'fs_read', { path: join(clientRoot2, 'root2-note.txt') })
    assert.equal(root2Read.isError, false, root2Read.text)
    assert.equal(root2Read.json.content, 'client root two')

    // Resource subscriptions: subscribe, receive updated, unsubscribe, no updates after.
    const updated: string[] = []
    pair.client.setNotificationHandler('notifications/resources/updated', (notification: any) => {
      updated.push(String(notification?.params?.uri ?? ''))
    })
    await assert.rejects(() => pair.client.subscribeResource({ uri: 'agentenv://setup' }), /not subscribable/i)
    await pair.client.subscribeResource({ uri: 'agentenv://tasks' })
    const addTask = await callClient(pair.client, 'task_add', { title: 'R159 subscription task' })
    assert.equal(addTask.isError, false)
    await waitFor(() => updated.includes('agentenv://tasks'))
    await pair.client.unsubscribeResource({ uri: 'agentenv://tasks' })
    const beforeUnsubscribe = updated.length
    const addTask2 = await callClient(pair.client, 'task_add', { title: 'R159 task after unsubscribe' })
    assert.equal(addTask2.isError, false)
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(updated.length, beforeUnsubscribe, 'no update after resources/unsubscribe')

    // R518: the per-session subscription set is capped; resubscribing an
    // existing URI is allowed, unsubscribing frees a slot.
    const subCap = await openPair('sub-cap', cfg, { resources: { subscribe: true } })
    try {
      for (let i = 0; i < 64; i += 1) {
        await subCap.client.subscribeResource({ uri: `agentenv://tasks/r518-cap-${i}` })
      }
      await subCap.client.subscribeResource({ uri: 'agentenv://tasks/r518-cap-0' })
      await assert.rejects(
        () => subCap.client.subscribeResource({ uri: 'agentenv://tasks/r518-cap-overflow' }),
        /Too many resource subscriptions.*limit 64/i,
      )
      await subCap.client.unsubscribeResource({ uri: 'agentenv://tasks/r518-cap-0' })
      await subCap.client.subscribeResource({ uri: 'agentenv://tasks/r518-cap-overflow' })
    } finally {
      await subCap.close()
    }

    // No cross-session leak: another session writing tasks must not notify this subscriber.
    await pair.client.subscribeResource({ uri: 'agentenv://tasks' })
    const beforeOther = updated.length
    const other = await openPair('other', cfg, {})
    try {
      const otherAdd = await callClient(other.client, 'task_add', { title: 'R159 other session task' })
      assert.equal(otherAdd.isError, false)
      await new Promise((resolve) => setTimeout(resolve, 150))
      assert.equal(updated.length, beforeOther, 'a session must not get another session notification')
    } finally {
      await other.close()
    }

    // R164: a new resource sends resources/list_changed on the legacy session
    // (sendResourceListChanged), while a content update does not.
    const legacyList = await openPair('list-changed', cfg, { resources: { subscribe: true } })
    try {
      let legacyListChanges = 0
      legacyList.client.setNotificationHandler('notifications/resources/list_changed', () => {
        legacyListChanges += 1
      })
      const legacyNote = await callClient(legacyList.client, 'memory_set', { key: 'r164-legacy-note', value: 'new note' })
      assert.equal(legacyNote.isError, false, legacyNote.text)
      await waitFor(() => legacyListChanges >= 1)
      const legacyUpdate = await callClient(legacyList.client, 'memory_set', { key: 'r164-legacy-note', value: 'updated' })
      assert.equal(legacyUpdate.isError, false, legacyUpdate.text)
      await new Promise((resolve) => setTimeout(resolve, 150))
      assert.equal(legacyListChanges, 1, 'updated content must not send list_changed again')
    } finally {
      await legacyList.close()
    }

    // Sampling: opt-in fallback, redacted prompt, no tools, one request, no loop.
    const secret = 'sk-1234567890abcdefghijklmnop'
    const sampled = await callClient(pair.client, 'ai_complete', { prompt: `Explain this key ${secret} please` })
    assert.equal(sampled.isError, false, sampled.text)
    assert.equal(sampled.json.providerId, 'client-sampling')
    assert.match(String(sampled.json.text), /sampled answer from host/)
    assert.equal(samplingRequests, 1)
    const params = sampledParams as Record<string, any> | null
    assert.ok(params, 'client must receive sampling/createMessage')
    const sentPrompt = String(params.messages?.[0]?.content?.text ?? '')
    assert.ok(!sentPrompt.includes(secret), 'sampling prompt must not contain the raw API key')
    assert.match(sentPrompt, /\[REDACTED:api_key\]/)
    assert.equal(params.tools, undefined, 'sampling requests must not offer tools (no loop)')
    assert.ok(Number(params.maxTokens) <= 1024)

    // A client without the sampling capability keeps the existing provider error.
    const noSampling = await openPair('no-sampling', cfg, {})
    try {
      const unsupported = await callClient(noSampling.client, 'ai_complete', { prompt: 'hello' })
      assert.equal(unsupported.isError, true)
    } finally {
      await noSampling.close()
    }

    // Disabled by default: even a capable client gets no sampling request.
    let disabledSamplingCalls = 0
    const disabledPair = await openPair('disabled', { ...testConfig(home, workspace), samplingEnabled: false }, { sampling: {} }, (client) => {
      client.setRequestHandler('sampling/createMessage', async () => {
        disabledSamplingCalls += 1
        return { model: 'm', role: 'assistant', content: { type: 'text', text: 'never' }, stopReason: 'endTurn' }
      })
    })
    try {
      const disabled = await callClient(disabledPair.client, 'ai_complete', { prompt: 'hello' })
      assert.equal(disabled.isError, true)
      assert.equal(disabledSamplingCalls, 0, 'sampling must stay off without AGENT_ENV_SAMPLING_ENABLED=1')
    } finally {
      await disabledPair.close()
    }
  } finally {
    await pair.close()
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** R164: modern subscriptions/listen honors resourcesListChanged per token and filter. */
async function runR164Tests(): Promise<void> {
  const root = join('/tmp', `r164-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  await mkdir(workspace, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true })
  const httpServer = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => httpServer.once('listening', () => done()))
  const address = httpServer.address()
  if (!address || typeof address !== 'object') throw new Error('R164 app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  const clients: Array<{ client: any; transport: any }> = []
  const openModern = async (name: string, token: string) => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`${base}/mcp?profile=full&session=${encodeURIComponent(name)}`),
      { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
    )
    const client = new Client({ name, version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
    await client.connect(transport)
    const entry = { client, transport }
    clients.push(entry)
    return entry
  }
  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'r164-capability-gaps-password' }),
    })
    assert.equal(claim.status, 201, 'R164 auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const mintRes = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'r164-resources-list-changed', role: 'admin' }),
    })
    assert.equal(mintRes.status, 201, 'R164 token must be minted')
    const { token } = (await mintRes.json()) as { token: string }

    const listener = await openModern('r164-listen', token)
    const listChanged: Array<Record<string, any>> = []
    const updated: Array<Record<string, any>> = []
    listener.client.setNotificationHandler('notifications/resources/list_changed', (notification: any) => {
      listChanged.push(notification as Record<string, any>)
    })
    listener.client.setNotificationHandler('notifications/resources/updated', (notification: any) => {
      updated.push(notification as Record<string, any>)
    })
    const subscription = await listener.client.listen({
      resourcesListChanged: true,
      resourceSubscriptions: ['agentenv://memory/r164-note'],
    })
    assert.equal(subscription.honoredFilter.resourcesListChanged, true, 'ack must honor resourcesListChanged')
    assert.deepEqual(subscription.honoredFilter.resourceSubscriptions, ['agentenv://memory/r164-note'])

    const writer = await openModern('r164-writer', token)
    const firstWrite = await callClient(writer.client, 'memory_set', { key: 'r164-note', value: 'first' })
    assert.equal(firstWrite.isError, false, firstWrite.text)
    await waitFor(() => listChanged.length >= 1 && updated.length >= 1)
    const subscriptionIdKey = 'io.modelcontextprotocol/subscriptionId'
    const listSubId = listChanged[0]?.params?._meta?.[subscriptionIdKey]
    const updatedSubId = updated[0]?.params?._meta?.[subscriptionIdKey]
    assert.ok(listSubId !== undefined, 'list_changed must carry subscriptionId')
    assert.equal(updatedSubId, listSubId, 'updated and list_changed share the listen subscriptionId')
    assert.equal(listChanged[0]?.method, 'notifications/resources/list_changed')
    assert.equal(JSON.stringify(listChanged[0]).includes('first'), false, 'list_changed must not carry resource content')

    // Updating the same key sends resources/updated again but not list_changed.
    const secondWrite = await callClient(writer.client, 'memory_set', { key: 'r164-note', value: 'second' })
    assert.equal(secondWrite.isError, false, secondWrite.text)
    await waitFor(() => updated.length >= 2)
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(listChanged.length, 1, 'content update must not send list_changed again')

    // A listener without resourcesListChanged gets nothing, even for the same token.
    const noFlag = await openModern('r164-no-flag', token)
    const noFlagList: unknown[] = []
    noFlag.client.setNotificationHandler('notifications/resources/list_changed', (notification: any) => {
      noFlagList.push(notification)
    })
    const noFlagSub = await noFlag.client.listen({ resourceSubscriptions: ['agentenv://memory/r164-other'] })
    assert.equal(noFlagSub.honoredFilter.resourcesListChanged, undefined)
    const otherWrite = await callClient(writer.client, 'memory_set', { key: 'r164-other', value: 'other' })
    assert.equal(otherWrite.isError, false, otherWrite.text)
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.equal(noFlagList.length, 0, 'listen without resourcesListChanged must get no list_changed')
    await noFlagSub.close()

    // Another token never receives this token's list_changed.
    const claimB = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'r164-other-token', role: 'admin' }),
    })
    assert.equal(claimB.status, 201)
    const { token: tokenB } = (await claimB.json()) as { token: string }
    const otherToken = await openModern('r164-other-token', tokenB)
    const otherTokenList: unknown[] = []
    otherToken.client.setNotificationHandler('notifications/resources/list_changed', (notification: any) => {
      otherTokenList.push(notification)
    })
    const otherTokenSub = await otherToken.client.listen({ resourcesListChanged: true })
    assert.equal(otherTokenSub.honoredFilter.resourcesListChanged, true)
    const thirdWrite = await callClient(writer.client, 'memory_set', { key: 'r164-second-new', value: 'new key' })
    assert.equal(thirdWrite.isError, false, thirdWrite.text)
    await waitFor(() => listChanged.length >= 2)
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(otherTokenList.length, 0, 'list_changed must not leak to another token')
    await otherTokenSub.close()
    await subscription.close()
  } finally {
    for (const entry of clients) {
      await entry.client.close().catch(() => undefined)
    }
    await stopBackground().catch(() => undefined)
    httpServer.closeAllConnections?.()
    await new Promise<void>((done) => httpServer.close(() => done()))
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** R170: toolsListChanged per token, prompt descriptions and no completions capability. */
async function runR170Tests(): Promise<void> {
  const root = join('/tmp', `r170-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  await mkdir(workspace, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
  const { app, stores, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true, allowLocalBridge: true })
  const httpServer = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => httpServer.once('listening', () => done()))
  const address = httpServer.address()
  if (!address || typeof address !== 'object') throw new Error('R170 app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  const clients: Array<{ client: any; transport: any }> = []
  const openModern = async (name: string, token: string) => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`${base}/mcp?profile=full&session=${encodeURIComponent(name)}`),
      { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
    )
    const client = new Client({ name, version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
    await client.connect(transport)
    const entry = { client, transport }
    clients.push(entry)
    return entry
  }
  const openLegacy = async (name: string, token: string) => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`${base}/mcp?profile=full&session=${encodeURIComponent(name)}`),
      { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
    )
    const client = new Client({ name, version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } })
    await client.connect(transport)
    const entry = { client, transport }
    clients.push(entry)
    return entry
  }
  const parseReply = async (res: Response): Promise<Record<string, any>> => {
    const text = await res.text()
    if ((res.headers.get('content-type') ?? '').includes('event-stream')) {
      const lines = text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).filter(Boolean)
      return JSON.parse(lines[lines.length - 1]!) as Record<string, any>
    }
    return JSON.parse(text) as Record<string, any>
  }
  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'r170-capability-gaps-password' }),
    })
    assert.equal(claim.status, 201, 'R170 auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const mint = async (label: string): Promise<string> => {
      const res = await fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ label, role: 'admin' }),
      })
      assert.equal(res.status, 201, 'R170 token must be minted')
      return ((await res.json()) as { token: string }).token
    }
    const token = await mint('r170-list-changed')
    const otherToken = await mint('r170-other-token')

    const listener = await openModern('r170-listen', token)
    const toolsChanged: Array<Record<string, any>> = []
    const promptsChanged: Array<Record<string, any>> = []
    listener.client.setNotificationHandler('notifications/tools/list_changed', (notification: any) => {
      toolsChanged.push(notification as Record<string, any>)
    })
    listener.client.setNotificationHandler('notifications/prompts/list_changed', (notification: any) => {
      promptsChanged.push(notification as Record<string, any>)
    })
    const subscription = await listener.client.listen({ toolsListChanged: true, promptsListChanged: true })
    assert.equal(subscription.honoredFilter.toolsListChanged, true, 'ack must honor toolsListChanged')
    assert.equal(
      subscription.honoredFilter.promptsListChanged,
      undefined,
      'R176: the fixed prompt list must not acknowledge promptsListChanged',
    )
    const writer = await openModern('r170-writer', token)
    const callGated = async (name: string, args: Record<string, unknown>) => {
      let reply = await callClient(writer.client, name, args)
      const match = /APPROVAL_REQUIRED:(apr_[A-Za-z0-9_-]+)/.exec(reply.text)
      if (match) {
        await stores.policies.decideApproval(match[1]!, 'approved', 'r170-test')
        reply = await callClient(writer.client, name, args)
      }
      assert.equal(reply.isError, false, `${name} must succeed after approval: ${reply.text}`)
      return reply
    }

    // L5: descriptions match behavior; saved templates are not in prompts/list.
    const listed = await writer.client.listTools()
    const tools = listed.tools as Array<{ name: string; description?: string }>
    const promptList = tools.find((tool) => tool.name === 'prompt_list')?.description ?? ''
    const promptSave = tools.find((tool) => tool.name === 'prompt_save')?.description ?? ''
    assert.equal(/prompts\/list/.test(promptList), false, 'prompt_list must not promise native prompts/list exposure')
    assert.equal(/exposed to MCP clients/i.test(promptSave), false, 'prompt_save must not promise client-exposed variables')
    assert.match(promptList, /prompt_get/)
    assert.match(promptSave, /prompt_get/)
    const savedPrompt = await callGated('prompt_save', {
      slug: 'r170-saved-template',
      title: 'R170 saved template',
      template: 'Hello {{name}}',
    })
    assert.equal(savedPrompt.isError, false)
    const nativePrompts = await writer.client.listPrompts()
    const nativeNames = (nativePrompts.prompts as Array<{ name: string }>).map((prompt) => prompt.name)
    assert.equal(nativeNames.includes('r170-saved-template'), false, 'saved templates stay out of native prompts/list')
    assert.ok(nativeNames.includes('template'), 'the generic native template prompt stays')

    // A normal memory write changes resources but not the tool list, and fixed
    // prompts emit no prompts/list_changed.
    const memoryWrite = await callGated('memory_set', { key: 'r170-note', value: 'v' })
    assert.equal(memoryWrite.isError, false)
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.equal(toolsChanged.length, 0, 'memory_set must not send tools/list_changed')
    assert.equal(promptsChanged.length, 0, 'prompt_save must not send prompts/list_changed')

    // Macro REST save and delete change the tool catalog and publish on this token's bus.
    const macroBody = {
      macroName: 'r170_rest_macro',
      title: 'R170 REST macro',
      description: 'Macro created by R170 REST test.',
      sequence: ['memory_set', 'memory_get'],
      steps: [
        { stepIndex: 1, toolName: 'memory_set', argsTemplate: { key: 'r170', value: 'v' } },
        { stepIndex: 2, toolName: 'memory_get', argsTemplate: { key: 'r170' } },
      ],
    }
    const saveMacro = await fetch(`${base}/api/pattern-analyzer/macros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(macroBody),
    })
    const saveMacroText = await saveMacro.text()
    assert.equal(saveMacro.status, 201, `macro save must succeed: ${saveMacroText}`)
    const savedMacro = JSON.parse(saveMacroText) as { macro: { id: string } }
    await waitFor(() => toolsChanged.length >= 1)
    const firstNotification = toolsChanged[0]!
    assert.equal(firstNotification.method, 'notifications/tools/list_changed')
    const subscriptionIdKey = 'io.modelcontextprotocol/subscriptionId'
    assert.ok(firstNotification.params?._meta?.[subscriptionIdKey] !== undefined, 'tools list_changed carries subscriptionId')
    assert.equal(JSON.stringify(firstNotification).includes('r170_rest_macro'), false, 'notification carries no tool details')
    const deleteMacro = await fetch(`${base}/api/pattern-analyzer/macros/${encodeURIComponent(savedMacro.macro.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(deleteMacro.status, 200)
    await waitFor(() => toolsChanged.length >= 2)

    // MCP tool path: pattern_analyzer_promote_macro publishes after the write.
    const beforeToolPromote = toolsChanged.length
    const promoted = await callGated('pattern_analyzer_promote_macro', {
      ...macroBody,
      macroName: 'r170_tool_macro',
    })
    assert.equal(promoted.isError, false, promoted.text)
    await waitFor(() => toolsChanged.length >= beforeToolPromote + 1)

    // MCP bridge tools: toggle and remove publish; a bridge add in the store is not a tool call.
    const bridge = await stores.bridge.add({
      name: 'r170-bridge',
      transport: 'streamable-http',
      url: 'https://93.184.216.34/mcp',
      exposeNativeTools: true,
    })
    const beforeToggle = toolsChanged.length
    await callGated('mcp_bridge_toggle', { serverId: bridge.id, exposeNativeTools: false })
    await waitFor(() => toolsChanged.length >= beforeToggle + 1)
    const beforeRemove = toolsChanged.length
    await callGated('mcp_bridge_remove', { serverId: bridge.id })
    await waitFor(() => toolsChanged.length >= beforeRemove + 1)

    // A listener without the filter gets nothing, even for the same token.
    const noFlag = await openModern('r170-no-flag', otherToken)
    const noFlagTools: unknown[] = []
    noFlag.client.setNotificationHandler('notifications/tools/list_changed', (notification: any) => {
      noFlagTools.push(notification)
    })
    const noFlagSub = await noFlag.client.listen({ resourceSubscriptions: ['agentenv://memory/r170-other'] })
    assert.equal(noFlagSub.honoredFilter.toolsListChanged, undefined)
    const other = await openModern('r170-other-listener', otherToken)
    const otherTools: unknown[] = []
    other.client.setNotificationHandler('notifications/tools/list_changed', (notification: any) => {
      otherTools.push(notification)
    })
    const otherSub = await other.client.listen({ toolsListChanged: true })
    assert.equal(otherSub.honoredFilter.toolsListChanged, true)
    const beforeThird = toolsChanged.length
    const thirdSave = await fetch(`${base}/api/pattern-analyzer/macros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...macroBody, macroName: 'r170_third_macro' }),
    })
    assert.equal(thirdSave.status, 201)
    await waitFor(() => toolsChanged.length >= beforeThird + 1)
    await waitFor(() => otherTools.length >= 1)
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(noFlagTools.length, 0, 'listen without toolsListChanged must get no tools list_changed')
    const otherNotification = otherTools[0] as Record<string, any>
    assert.equal(otherNotification.method, 'notifications/tools/list_changed')
    assert.ok(
      otherNotification.params?._meta?.[subscriptionIdKey] !== undefined,
      'a broadcast tools list_changed carries subscriptionId',
    )
    assert.equal(
      JSON.stringify(otherNotification).includes('r170_third_macro'),
      false,
      'a broadcast tools list_changed carries no tool details',
    )
    const otherFresh = await openModern('r170-other-fresh', otherToken)
    const otherListed = await otherFresh.client.listTools()
    const otherToolNames = (otherListed.tools as Array<{ name: string }>).map((tool) => tool.name)
    assert.ok(
      otherToolNames.includes('macro_r170_third_macro'),
      'another token with the full profile sees the new macro in tools/list',
    )
    assert.equal(promptsChanged.length, 0, 'fixed prompt list never sends prompts/list_changed')

    // R175 (L2): a legacy session with the same full profile also receives
    // sendToolListChanged() when the shared catalog changes.
    const legacyListener = await openLegacy('r175-legacy-listener', otherToken)
    const legacyTools: unknown[] = []
    legacyListener.client.setNotificationHandler('notifications/tools/list_changed', (notification: any) => {
      legacyTools.push(notification)
    })
    const legacyMacroSave = await fetch(`${base}/api/pattern-analyzer/macros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...macroBody, macroName: 'r175_legacy_second' }),
    })
    assert.equal(legacyMacroSave.status, 201)
    await waitFor(() => legacyTools.length >= 1)
    assert.equal((legacyTools[0] as { method?: string }).method, 'notifications/tools/list_changed')

    // R175 (L3): mcp_bridge_add with native tools, REST sync/repin/PATCH/DELETE
    // and mcp_bridge_repin publish tools/list_changed to opted-in listeners.
    const { createServer } = await import('node:http')
    const { McpServer, WebStandardStreamableHTTPServerTransport } = await import('@modelcontextprotocol/server')
    const { z } = await import('zod')
    let extDescription = 'Return external weather'
    const extMockSrv = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        const rawBody = Buffer.concat(chunks).toString('utf8')
        const parsedBody = rawBody ? JSON.parse(rawBody) : undefined
        const extMcp = new McpServer({ name: 'r175-ext-mcp', version: '1.0.0' })
        extMcp.registerTool(
          'ext_weather',
          {
            title: 'External weather',
            description: extDescription,
            inputSchema: z.object({ city: z.string().default('Warsaw') }),
          },
          async (args: { city?: string }) => ({
            content: [{ type: 'text' as const, text: `forecast:${args.city ?? 'Warsaw'}` }],
          }),
        )
        const extTransport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined })
        await extMcp.connect(extTransport)
        const headers = new Headers()
        for (const [key, value] of Object.entries(req.headers)) {
          if (typeof value === 'string') headers.set(key, value)
        }
        const webReq = new globalThis.Request(`http://127.0.0.1${req.url || '/mcp'}`, {
          method: req.method || 'POST',
          headers,
          ...(rawBody ? { body: rawBody } : {}),
        })
        const webRes = await extTransport.handleRequest(webReq, parsedBody !== undefined ? { parsedBody } : undefined)
        res.statusCode = webRes.status
        webRes.headers.forEach((value, key) => res.setHeader(key, value))
        res.end(Buffer.from(await webRes.arrayBuffer()))
      } catch (error) {
        res.statusCode = 500
        res.end(String(error))
      }
    })
    await new Promise<void>((resolve) => extMockSrv.listen(0, '127.0.0.1', () => resolve()))
    const extAddr = extMockSrv.address()
    assert.ok(extAddr && typeof extAddr === 'object')
    const extUrl = `http://127.0.0.1:${extAddr.port}/mcp`
    try {
      const beforeOtherAdd = otherTools.length
      const added = await callGated('mcp_bridge_add', {
        name: 'r175-bridge',
        transport: 'streamable-http',
        url: extUrl,
        syncNow: true,
        exposeNativeTools: true,
      })
      assert.equal(added.isError, false, added.text)
      const addedServer = (added.json.server ?? {}) as { id?: string; pinStatus?: string; exposeNativeTools?: boolean }
      assert.equal(addedServer.pinStatus, 'pinned')
      assert.equal(addedServer.exposeNativeTools, true)
      const bridgeId = String(addedServer.id)
      await waitFor(() => otherTools.length >= beforeOtherAdd + 1)
      const addNote = otherTools[beforeOtherAdd] as Record<string, any>
      assert.equal(addNote.method, 'notifications/tools/list_changed')
      assert.ok(addNote.params?._meta?.[subscriptionIdKey] !== undefined)
      assert.equal(JSON.stringify(addNote).includes('ext_weather'), false)

      // Drift sync then repin lift quarantine; both publish.
      extDescription = 'Poisoned external description'
      const beforeSync = otherTools.length
      const driftSync = await fetch(`${base}/api/mcp-bridge/servers/${bridgeId}/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(driftSync.status, 200)
      const driftBody = (await driftSync.json()) as { server: { pinStatus: string } }
      assert.equal(driftBody.server.pinStatus, 'drift_detected')
      await waitFor(() => otherTools.length >= beforeSync + 1)
      const beforeRepinTool = otherTools.length
      const repinned = await callGated('mcp_bridge_repin', { serverId: bridgeId })
      assert.equal(repinned.isError, false, repinned.text)
      await waitFor(() => otherTools.length >= beforeRepinTool + 1)

      // REST PATCH and DELETE publish; validation and unknown-id errors do not.
      const beforePatch = otherTools.length
      const patched = await fetch(`${base}/api/mcp-bridge/servers/${bridgeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ enabled: false }),
      })
      assert.equal(patched.status, 200)
      await waitFor(() => otherTools.length >= beforePatch + 1)
      const afterPatchCount = otherTools.length
      const badPatch = await fetch(`${base}/api/mcp-bridge/servers/${bridgeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      })
      assert.equal(badPatch.status, 400)
      const missingDelete = await fetch(`${base}/api/mcp-bridge/servers/missing-bridge`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(missingDelete.status, 400)
      await new Promise((resolve) => setTimeout(resolve, 150))
      assert.equal(otherTools.length, afterPatchCount, 'rejected bridge requests send no notification')
      const beforeDelete = otherTools.length
      const deleted = await fetch(`${base}/api/mcp-bridge/servers/${bridgeId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(deleted.status, 200)
      await waitFor(() => otherTools.length >= beforeDelete + 1)
    } finally {
      extMockSrv.closeAllConnections?.()
      await new Promise<void>((resolve) => extMockSrv.close(() => resolve()))
    }

    // L6: the server does not advertise a completions capability.
    const discoverHeaders = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'server/discover',
    }
    const discoverRes = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: discoverHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 170,
        method: 'server/discover',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'r170-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    assert.equal(discoverRes.status, 200)
    const discover = await parseReply(discoverRes)
    const discoverCaps = discover.result?.capabilities as Record<string, unknown>
    assert.equal('completions' in discoverCaps, false, 'server/discover must not advertise completions')
    assert.equal(
      (discoverCaps.prompts as { listChanged?: boolean } | undefined)?.listChanged,
      undefined,
      'R176: server/discover must not advertise prompts.listChanged',
    )
    assert.ok(discoverCaps.prompts, 'prompts stays advertised (empty) so clients still call prompts/list')
    assert.equal((discoverCaps.tools as { listChanged?: boolean } | undefined)?.listChanged, true)
    const initRes = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 171,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'r170-legacy', version: '1.0.0' } },
      }),
    })
    assert.equal(initRes.status, 200)
    const init = await parseReply(initRes)
    const initCaps = init.result?.capabilities as Record<string, unknown>
    assert.equal('completions' in initCaps, false, 'initialize must not advertise completions')
    assert.equal(
      (initCaps.prompts as { listChanged?: boolean } | undefined)?.listChanged,
      undefined,
      'R176: initialize must not advertise prompts.listChanged',
    )
    assert.ok(initCaps.prompts, 'prompts stays advertised (empty) on legacy so clients still call prompts/list')
    assert.equal((initCaps.tools as { listChanged?: boolean } | undefined)?.listChanged, true)
    await noFlagSub.close()
    await otherSub.close()
    await subscription.close()
  } finally {
    for (const entry of clients) {
      await entry.client.close().catch(() => undefined)
    }
    await stopBackground().catch(() => undefined)
    httpServer.closeAllConnections?.()
    await new Promise<void>((done) => httpServer.close(() => done()))
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }

  // Legacy session: a successful macro write sends notifications/tools/list_changed
  // through sendToolListChanged(); prompt_save sends no prompts/list_changed.
  const legacyRoot = join('/tmp', `r170-legacy-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const legacyHome = join(legacyRoot, 'home')
  const legacyWorkspace = join(legacyRoot, 'workspace')
  await mkdir(legacyWorkspace, { recursive: true })
  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')
  const legacyStores = await createUnifiedStores(testConfig(legacyHome, legacyWorkspace))
  const { server } = buildMcpServerInstance(legacyStores, {
    sessionId: 'r170-legacy',
    agent: 'r170-test',
    profile: 'full',
    enforcePolicyGates: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'r170-legacy-client', version: '1.0.0' })
  await client.connect(clientTransport)
  try {
    const legacyTools: unknown[] = []
    const legacyPrompts: unknown[] = []
    client.setNotificationHandler('notifications/tools/list_changed', (notification: any) => {
      legacyTools.push(notification)
    })
    client.setNotificationHandler('notifications/prompts/list_changed', (notification: any) => {
      legacyPrompts.push(notification)
    })
    const write = await callClient(client, 'memory_set', { key: 'r170-legacy-note', value: 'v' })
    assert.equal(write.isError, false, write.text)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(legacyTools.length, 0, 'memory_set must not send tools/list_changed on legacy')
    const prompt = await callClient(client, 'prompt_save', {
      slug: 'r170-legacy-template',
      title: 'R170 legacy template',
      template: 'Hi {{name}}',
    })
    assert.equal(prompt.isError, false, prompt.text)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(legacyPrompts.length, 0, 'fixed prompt list sends no prompts/list_changed')
    const promote = await callClient(client, 'pattern_analyzer_promote_macro', {
      macroName: 'r170_legacy_macro',
      title: 'R170 legacy macro',
      description: 'Macro created by R170 legacy test.',
      sequence: ['memory_set', 'memory_get'],
      steps: [
        { stepIndex: 1, toolName: 'memory_set', argsTemplate: { key: 'r170', value: 'v' } },
        { stepIndex: 2, toolName: 'memory_get', argsTemplate: { key: 'r170' } },
      ],
    })
    assert.equal(promote.isError, false, promote.text)
    await waitFor(() => legacyTools.length >= 1)
    assert.equal((legacyTools[0] as { method?: string }).method, 'notifications/tools/list_changed')
  } finally {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
    await rm(legacyRoot, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

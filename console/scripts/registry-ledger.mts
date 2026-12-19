/**
 * R342: append-only registry ledger with a SHA-256 hash chain.
 *
 * Every registry touch is one JSONL entry with its evidence hash. The ledger
 * stores no evidence content, tokens, emails or secrets. The hash covers the
 * canonical entry data fields only (no prevHash, no hash), and prevHash links
 * each entry to the previous entry hash, so an edit, insertion or deletion in
 * the middle breaks verify.
 *
 *   npx tsx scripts/registry-ledger.mts append --input entry.json [--ledger path]
 *   npx tsx scripts/registry-ledger.mts verify [--ledger path]
 *   npx tsx scripts/registry-ledger.mts report [--ledger path]
 *
 * Run from console/. The default ledger is docs/registry-ledger.jsonl.
 */
import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const defaultLedgerPath = join(consoleRoot, 'docs', 'registry-ledger.jsonl')

const INPUT_FIELDS = ['evidenceHash', 'kind', 'server', 'state', 'ts', 'version'] as const
const ENTRY_FIELDS = ['ts', 'kind', 'server', 'version', 'state', 'evidenceHash', 'prevHash', 'hash'] as const
const STATES = new Set(['verified', 'unverified', 'pending', 'failed'])
const HASH_RE = /^[0-9a-f]{64}$/
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/

interface EntryData {
  ts: string
  kind: string
  server: string
  version: string
  state: string
  evidenceHash: string
}

interface LedgerEntry extends EntryData {
  prevHash: string | null
  hash: string
}

class LedgerError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message)
  }
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/** Canonical data fields, keys sorted, no spaces; prevHash and hash are excluded. */
function canonicalEntryData(entry: EntryData): string {
  return JSON.stringify({
    evidenceHash: entry.evidenceHash,
    kind: entry.kind,
    server: entry.server,
    state: entry.state,
    ts: entry.ts,
    version: entry.version,
  })
}

function computeEntryHash(entry: EntryData): string {
  return sha256Hex(canonicalEntryData(entry))
}

function checkTokenField(name: string, value: unknown, pattern: RegExp, maxLength: number, hint: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength || !pattern.test(value)) {
    throw new LedgerError(`${name} is invalid: ${hint}`)
  }
  return value
}

function validateState(value: unknown): string {
  if (typeof value !== 'string' || !STATES.has(value)) {
    throw new LedgerError(`state is invalid: use one of ${[...STATES].join(', ')}`)
  }
  return value
}

function validateEvidenceHash(value: unknown): string {
  if (typeof value !== 'string' || !HASH_RE.test(value)) {
    throw new LedgerError(
      'evidenceHash must be 64 lowercase hex characters (SHA-256 of the evidence file); do not put evidence content in the ledger',
    )
  }
  return value
}

function validateTimestamp(value: unknown): string {
  if (typeof value !== 'string' || !TS_RE.test(value) || Number.isNaN(Date.parse(value))) {
    throw new LedgerError('ts must be an ISO-8601 UTC timestamp such as 2026-12-19T12:00:00.000Z')
  }
  return value
}

function validateEntryData(value: Record<string, unknown>): EntryData {
  return {
    ts: validateTimestamp(value.ts),
    kind: checkTokenField('kind', value.kind, /^[a-z][a-z0-9_-]{0,31}$/, 32, 'use lowercase letters, digits, _ or -'),
    server: checkTokenField(
      'server',
      value.server,
      /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/,
      200,
      'use a registry server name such as io.github.user/server',
    ),
    version: checkTokenField(
      'version',
      value.version,
      /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/,
      64,
      'use a version token such as 0.2.0',
    ),
    state: validateState(value.state),
    evidenceHash: validateEvidenceHash(value.evidenceHash),
  }
}

function readInput(data: unknown): EntryData {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new LedgerError('input file must contain one JSON object')
  }
  const raw = data as Record<string, unknown>
  const unknown = Object.keys(raw)
    .filter((key) => !(INPUT_FIELDS as readonly string[]).includes(key))
    .sort()
  if (unknown.length > 0) {
    throw new LedgerError(
      `input has unknown field(s): ${unknown.join(', ')}; allowed fields: ts, kind, server, version, state, evidenceHash (no evidence content, tokens or emails)`,
    )
  }
  const missing = (['kind', 'server', 'version', 'state', 'evidenceHash'] as const).filter(
    (key) => !(key in raw),
  )
  if (missing.length > 0) {
    throw new LedgerError(`input is missing required field(s): ${missing.join(', ')}`)
  }
  return validateEntryData({
    ...raw,
    ts: raw.ts === undefined ? new Date().toISOString() : raw.ts,
  })
}

function validateStoredEntry(line: string, lineNo: number): LedgerEntry {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    throw new LedgerError(`line ${lineNo}: not valid JSON`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LedgerError(`line ${lineNo}: entry is not a JSON object`)
  }
  const raw = parsed as Record<string, unknown>
  const keys = Object.keys(raw)
  const unknown = keys.filter((key) => !(ENTRY_FIELDS as readonly string[]).includes(key))
  if (unknown.length > 0) {
    throw new LedgerError(`line ${lineNo}: entry has unknown field(s): ${unknown.join(', ')}`)
  }
  const missing = ENTRY_FIELDS.filter((key) => !(key in raw))
  if (missing.length > 0) {
    throw new LedgerError(`line ${lineNo}: entry is missing field(s): ${missing.join(', ')}`)
  }
  if (raw.prevHash !== null && (typeof raw.prevHash !== 'string' || !HASH_RE.test(raw.prevHash))) {
    throw new LedgerError(`line ${lineNo}: prevHash must be null or 64 lowercase hex characters`)
  }
  if (typeof raw.hash !== 'string' || !HASH_RE.test(raw.hash)) {
    throw new LedgerError(`line ${lineNo}: hash must be 64 lowercase hex characters`)
  }
  const data = validateEntryData(raw)
  return { ...data, prevHash: raw.prevHash as string | null, hash: raw.hash }
}

interface LoadedLedger {
  entries: LedgerEntry[]
  raw: string
}

async function loadLedger(path: string, allowMissing: boolean): Promise<LoadedLedger> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && allowMissing) {
      return { entries: [], raw: '' }
    }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new LedgerError(`ledger file not found: ${path}`)
    }
    throw new LedgerError(`cannot read ledger: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (raw.trim() === '') return { entries: [], raw }
  const lines = raw.split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  const entries: LedgerEntry[] = []
  for (const [index, line] of lines.entries()) {
    const lineNo = index + 1
    if (line.trim() === '') throw new LedgerError(`line ${lineNo}: empty line in ledger`)
    const entry = validateStoredEntry(line.trim(), lineNo)
    const expectedPrevHash = entries.length === 0 ? null : entries[entries.length - 1]!.hash
    if (entry.prevHash !== expectedPrevHash) {
      throw new LedgerError(`line ${lineNo}: prevHash does not match the previous entry hash (chain break)`)
    }
    const expectedHash = computeEntryHash(entry)
    if (entry.hash !== expectedHash) {
      throw new LedgerError(`line ${lineNo}: hash mismatch (entry content was edited)`)
    }
    entries.push(entry)
  }
  return { entries, raw }
}

function usage(): string {
  return [
    'Usage:',
    '  npx tsx scripts/registry-ledger.mts append --input <file.json> [--ledger <path>]',
    '  npx tsx scripts/registry-ledger.mts verify [--ledger <path>]',
    '  npx tsx scripts/registry-ledger.mts report [--ledger <path>]',
    '',
    'The default ledger is console/docs/registry-ledger.jsonl.',
  ].join('\n')
}

function parseArgs(argv: string[]): { command: string; ledgerPath: string; inputPath: string | null } {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h') {
    console.log(usage())
    process.exit(0)
  }
  if (!['append', 'verify', 'report'].includes(command)) {
    throw new LedgerError(`unknown command ${JSON.stringify(command)}\n${usage()}`, 2)
  }
  let ledger: string | null = null
  let input: string | null = null
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i]
    const value = rest[i + 1]
    if (flag !== '--ledger' && flag !== '--input') {
      throw new LedgerError(`unknown argument ${JSON.stringify(flag)}\n${usage()}`, 2)
    }
    if (typeof value !== 'string' || value.length === 0) {
      throw new LedgerError(`${flag} needs a path\n${usage()}`, 2)
    }
    if (flag === '--ledger') ledger = value
    else input = value
  }
  if (command === 'append' && !input) throw new LedgerError('append needs --input <file.json>', 2)
  if (command !== 'append' && input) throw new LedgerError(`${command} does not take --input`, 2)
  return {
    command,
    ledgerPath: ledger ? resolve(process.cwd(), ledger) : defaultLedgerPath,
    inputPath: input ? resolve(process.cwd(), input) : null,
  }
}

function buildEntry(data: EntryData, prevHash: string | null): LedgerEntry {
  return {
    ts: data.ts,
    kind: data.kind,
    server: data.server,
    version: data.version,
    state: data.state,
    evidenceHash: data.evidenceHash,
    prevHash,
    hash: computeEntryHash(data),
  }
}

async function appendCommand(inputPath: string, ledgerPath: string): Promise<void> {
  let inputText: string
  try {
    inputText = await readFile(inputPath, 'utf8')
  } catch (error) {
    throw new LedgerError(`cannot read input file: ${error instanceof Error ? error.message : String(error)}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(inputText)
  } catch {
    throw new LedgerError('input file is not valid JSON')
  }
  const data = readInput(parsed)
  // Refuse to extend a broken chain: fix or restore the ledger first.
  const current = await loadLedger(ledgerPath, true)
  const prevHash = current.entries.length === 0 ? null : current.entries[current.entries.length - 1]!.hash
  const entry = buildEntry(data, prevHash)
  await mkdir(dirname(ledgerPath), { recursive: true })
  const prefix = current.raw.length > 0 && !current.raw.endsWith('\n') ? '\n' : ''
  await appendFile(ledgerPath, `${prefix}${JSON.stringify(entry)}\n`, 'utf8')
  console.log(JSON.stringify(entry))
}

async function verifyCommand(ledgerPath: string): Promise<void> {
  const { entries } = await loadLedger(ledgerPath, false)
  const head = entries.length === 0 ? 'null' : entries[entries.length - 1]!.hash
  console.log(`OK ${entries.length} entries, chain valid, head ${head}`)
}

function sortedCounts(counts: Map<string, number>): Record<string, number> {
  return Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)))
}

async function reportCommand(ledgerPath: string): Promise<void> {
  const { entries } = await loadLedger(ledgerPath, false)
  const byKind = new Map<string, number>()
  const byState = new Map<string, number>()
  const servers = new Map<string, { entries: number; verified: number; unverified: number; last: LedgerEntry }>()
  let verified = 0
  let unverified = 0
  for (const entry of entries) {
    byKind.set(entry.kind, (byKind.get(entry.kind) ?? 0) + 1)
    byState.set(entry.state, (byState.get(entry.state) ?? 0) + 1)
    if (entry.state === 'verified') verified += 1
    if (entry.state === 'unverified') unverified += 1
    const server = servers.get(entry.server) ?? { entries: 0, verified: 0, unverified: 0, last: entry }
    server.entries += 1
    if (entry.state === 'verified') server.verified += 1
    if (entry.state === 'unverified') server.unverified += 1
    server.last = entry
    servers.set(entry.server, server)
  }
  const report = {
    ok: true,
    entries: entries.length,
    verified,
    unverified,
    byState: sortedCounts(byState),
    byKind: sortedCounts(byKind),
    servers: Object.fromEntries(
      [...servers.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([server, value]) => [server, value]),
    ),
    headHash: entries.length === 0 ? null : entries[entries.length - 1]!.hash,
  }
  console.log(JSON.stringify(report, null, 2))
}

async function main(): Promise<void> {
  const { command, ledgerPath, inputPath } = parseArgs(process.argv.slice(2))
  if (command === 'append') await appendCommand(inputPath!, ledgerPath)
  else if (command === 'verify') await verifyCommand(ledgerPath)
  else await reportCommand(ledgerPath)
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`FAIL registry ledger: ${message}`)
  process.exitCode = error instanceof LedgerError ? error.exitCode : 1
})

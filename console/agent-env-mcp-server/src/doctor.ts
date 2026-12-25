import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { open, readFile, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

import { config } from './config.js'
import {
  formatHostSupport,
  hostMatrixEntry,
  hostMatrixRecommendations,
  hostMatrixReport,
  type HostMatrixReport,
} from './lib/host-matrix.js'
import { inspectHostConfig, normalizeSetupHost, SETUP_HOSTS } from './setup-installer.js'
import { CONFIG_HOSTS } from './config-snippets.js'
import { HOSTS } from './hostconfig.js'
import { readSurfacePin, verifySurfacePin, computeSkillsDigest, computeToolDescriptionsDigest } from './lib/surface-pin.js'
import { compareSurfaceDigests, surfaceDigestEntry } from './lib/surface-manifest.js'
import {
  bridgeToolInputs,
  repoStaticSkillTexts,
  scanSurface,
  type SurfaceBridgeToolInput,
  type SurfaceScanReport,
  type SurfaceSkillInput,
  type SurfaceToolInput,
} from './lib/surface-scan.js'
import { SkillStore } from './store/skills.js'
import {
  inspectAgentHome,
  readSchemaManifest,
  STORE_SCHEMA_VERSION,
  type SchemaManifest,
  type StoreMigrationEntry,
} from './store/schema.js'

export type DoctorStatus = 'ok' | 'warn' | 'fail'

export interface DoctorLine {
  status: DoctorStatus
  label: string
  detail: string
}

export interface DoctorOptions {
  url?: string
  token?: string
  timeoutMs?: number
  host?: string
  configPath?: string
}

export interface DoctorSchemaFile {
  file: string
  kind: StoreMigrationEntry['kind']
  schemaVersion: number | null
  from: number | null
  to: number
  action: StoreMigrationEntry['action']
  reason?: string
}

export interface DoctorSchemaInfo {
  supported: number
  files: DoctorSchemaFile[]
  migration: {
    pending: number
    adopted: number
    migrated: number
    unchanged: number
    skipped: number
    refused: number
    last: SchemaManifest | null
  }
}

export interface HostCoverage {
  hosts: number
  configEntries: number
  docPages: number
  missingConfig: string[]
  missingDocs: string[]
  docsDir: string | null
}

export interface DoctorReport {
  lines: DoctorLine[]
  next: string
  exitCode: 0 | 1
  schema: DoctorSchemaInfo
  hostMatrix?: HostMatrixReport
  hostCoverage?: HostCoverage
  /** R219: warn-only description scan summary. */
  poisoning?: {
    warnOnly: true
    tools: number
    skills: number
    bridgeTools: number
    blocking: number
    warnings: number
    findings: SurfaceScanReport['findings']
  }
  durationMs: number
}

interface TokenRecordLike {
  id?: unknown
  label?: unknown
  role?: unknown
  scopes?: unknown
  hash?: unknown
  tokenHash?: unknown
  revokedAt?: unknown
  expiresAt?: unknown
}

function line(status: DoctorStatus, label: string, detail: string): DoctorLine {
  return { status, label, detail }
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const record = error as { code?: unknown; cause?: { code?: unknown }; message?: unknown }
    if (typeof record.code === 'string') return record.code
    if (record.cause && typeof record.cause.code === 'string') return record.cause.code
    if (typeof record.message === 'string') return record.message
  }
  return String(error)
}

function isReadOnly(): boolean {
  const raw = process.env.AGENT_ENV_READONLY?.trim().toLowerCase()
  return (
    (config as unknown as { readOnly?: boolean }).readOnly === true ||
    raw === '1' ||
    raw === 'true' ||
    raw === 'yes' ||
    raw === 'on'
  )
}

function checkNode(): DoctorLine {
  const version = process.versions.node
  const major = Number.parseInt(version.split('.')[0] ?? '0', 10)
  if (major >= 20) return line('ok', 'node', `${version} (requires >=20)`)
  return line('fail', 'node', `${version} is too old (requires >=20)`)
}

async function checkHome(): Promise<DoctorLine> {
  const home = resolve(config.home)
  let info
  try {
    info = await stat(home)
  } catch (error) {
    const code = errorCode(error)
    if (code === 'ENOENT') {
      return line('warn', 'home', `${home} does not exist yet (the server creates it on first start)`)
    }
    return line('fail', 'home', `${home} cannot be checked: ${code}`)
  }
  if (!info.isDirectory()) {
    return line('fail', 'home', `${home} is not a directory`)
  }
  const probe = join(home, `.doctor-write-${process.pid}-${Date.now()}.tmp`)
  try {
    const handle = await open(probe, 'wx', 0o600)
    try {
      await handle.writeFile('ok')
    } finally {
      await handle.close()
    }
    await rm(probe, { force: true })
    return line('ok', 'home', `${home} exists and is writable`)
  } catch (error) {
    await rm(probe, { force: true }).catch(() => undefined)
    const code = errorCode(error)
    return line('fail', 'home', `${home} is not writable: ${code}`)
  }
}

function checkReadOnly(): DoctorLine {
  if (isReadOnly()) {
    return line('warn', 'readonly', 'AGENT_ENV_READONLY=1: read-only mode (write tools are hidden)')
  }
  return line('ok', 'readonly', 'AGENT_ENV_READONLY unset (read-write mode)')
}

interface StateFile {
  name: string
  path: string
  kind: 'tokens' | 'json'
}

function stateFiles(): StateFile[] {
  const home = resolve(config.home)
  const values = config as unknown as Record<string, unknown>
  const pick = (field: string, fallbackName: string): string => {
    const value = values[field]
    return typeof value === 'string' && value.trim() ? resolve(value) : join(home, fallbackName)
  }
  return [
    { name: 'tokens.json', path: pick('tokensFile', 'tokens.json'), kind: 'tokens' },
    { name: 'apps.json', path: pick('appsFile', 'apps.json'), kind: 'json' },
    { name: 'tasks.json', path: pick('tasksFile', 'tasks.json'), kind: 'json' },
    { name: 'inbox.json', path: pick('inboxFile', 'inbox.json'), kind: 'json' },
    { name: 'sources.json', path: pick('sourcesFile', 'sources.json'), kind: 'json' },
    { name: 'secrets.json', path: pick('secretsFile', 'secrets.json'), kind: 'json' },
    { name: 'oauth-clients.json', path: join(home, 'oauth-clients.json'), kind: 'json' },
    { name: 'oauth-state.json', path: join(home, 'oauth-state.json'), kind: 'json' },
    { name: 'resilience.json', path: join(home, 'resilience.json'), kind: 'json' },
    { name: 'resume.json', path: join(home, 'resume.json'), kind: 'json' },
    { name: 'policies.json', path: join(home, 'policies.json'), kind: 'json' },
    { name: 'approvals.json', path: join(home, 'approvals.json'), kind: 'json' },
  ]
}

async function checkStateFiles(): Promise<DoctorLine> {
  const existing: string[] = []
  const invalid: string[] = []
  for (const file of stateFiles()) {
    let text: string
    try {
      text = await readFile(file.path, 'utf8')
    } catch (error) {
      const code = errorCode(error)
      if (code === 'ENOENT') continue
      existing.push(file.name)
      invalid.push(`${file.name} (${code})`)
      continue
    }
    existing.push(file.name)
    try {
      const parsed: unknown = JSON.parse(text)
      if (file.kind === 'tokens') {
        if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { tokens?: unknown }).tokens)) {
          invalid.push(`${file.name} (expected a "tokens" array)`)
        }
      }
    } catch {
      invalid.push(`${file.name} (invalid JSON)`)
    }
  }
  if (invalid.length > 0) {
    return line('fail', 'state files', `${invalid.length} invalid: ${invalid.join(', ')}`)
  }
  if (existing.length === 0) {
    return line('warn', 'state files', `none yet in ${resolve(config.home)} (fresh install)`)
  }
  return line('ok', 'state files', `${existing.length} valid (${existing.join(', ')})`)
}

async function checkSchema(home: string): Promise<{ lines: DoctorLine[]; info: DoctorSchemaInfo }> {
  const report = await inspectAgentHome(home)
  const manifest = await readSchemaManifest(home)
  const lines: DoctorLine[] = []
  const files: DoctorSchemaFile[] = []
  for (const entry of report.entries) {
    files.push({
      file: entry.file,
      kind: entry.kind,
      schemaVersion: entry.from ?? null,
      from: entry.from,
      to: entry.to,
      action: entry.action,
      ...(entry.reason ? { reason: entry.reason } : {}),
    })
    if (entry.action === 'refuse') {
      lines.push(
        line(
          'fail',
          'schema',
          `${entry.file}: schema v${entry.from} is newer than supported v${STORE_SCHEMA_VERSION}; ` +
            'upgrade agent-env-mcp-server to a release that reads it or restore a backup; no file was changed',
        ),
      )
    } else if (entry.action === 'skip') {
      lines.push(line('warn', 'schema', `${entry.file}: ${entry.reason ?? 'skipped'}; left untouched`))
    } else if (entry.action === 'adopt') {
      lines.push(line('warn', 'schema', `${entry.file}: unversioned -> v${entry.to} (adopt on next start)`))
    } else if (entry.action === 'migrate') {
      lines.push(line('warn', 'schema', `${entry.file}: v${entry.from} -> v${entry.to} (migrate on next start)`))
    } else if (entry.from === null) {
      lines.push(line('ok', 'schema', `${entry.file}: current (unversioned records accepted)`))
    } else {
      lines.push(line('ok', 'schema', `${entry.file}: v${entry.from} (current)`))
    }
  }
  if (report.entries.length === 0) {
    lines.push(line('warn', 'schema', 'no versioned state files yet'))
  }
  const info: DoctorSchemaInfo = {
    supported: STORE_SCHEMA_VERSION,
    files,
    migration: {
      pending: report.adopted + report.migrated,
      adopted: report.adopted,
      migrated: report.migrated,
      unchanged: report.unchanged,
      skipped: report.skipped,
      refused: report.refused,
      last: manifest,
    },
  }
  const lastNote =
    manifest === null
      ? ''
      : `; last migration ${manifest.updatedAt} migrated ${manifest.migrated.length} file(s)` +
        (manifest.migrated.length > 0 ? ` (${manifest.migrated.slice(0, 8).join(', ')}${manifest.migrated.length > 8 ? ', ...' : ''})` : '')
  if (report.refused > 0) {
    lines.push(
      line(
        'fail',
        'migration',
        `${report.refused} file(s) refused because their schema is newer than supported v${STORE_SCHEMA_VERSION}; no file was changed${lastNote}`,
      ),
    )
  } else if (report.adopted + report.migrated > 0) {
    lines.push(
      line(
        'warn',
        'migration',
        `${report.adopted} adopt + ${report.migrated} migrate pending; start the server once or run --migrate to update them${lastNote}`,
      ),
    )
  } else if (manifest !== null) {
    lines.push(line('ok', 'migration', `all ${report.unchanged} file(s) current${lastNote}`))
  } else {
    lines.push(line('ok', 'migration', `all ${report.unchanged} file(s) current; no migration has run yet`))
  }
  return { lines, info }
}

async function checkPort(url: URL | null, rawUrl: string): Promise<DoctorLine> {
  if (!url) {
    return line('fail', 'port', `cannot read the port from invalid URL "${rawUrl}"`)
  }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const localHost = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  if (!localHost) {
    return line('warn', 'port', `check skipped for remote host ${host}`)
  }
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return line('fail', 'port', `invalid port ${url.port || '(empty)'} in ${url.toString()}`)
  }
  const bindHost = host === 'localhost' ? '127.0.0.1' : host
  return await new Promise<DoctorLine>((resolveLine) => {
    const server = createServer()
    let settled = false
    const finish = (result: DoctorLine): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveLine(result)
    }
    const timer = setTimeout(() => {
      server.close()
      finish(line('warn', 'port', `${bindHost}:${port} check timed out`))
    }, 400)
    timer.unref()
    server.once('error', (error) => {
      const code = errorCode(error)
      if (code === 'EADDRINUSE') {
        finish(line('warn', 'port', `${port} is already in use (the server may already be running)`))
      } else if (code === 'EACCES') {
        finish(line('fail', 'port', `${port} cannot be bound: EACCES`))
      } else {
        finish(line('fail', 'port', `${port} cannot be bound: ${code}`))
      }
    })
    server.listen({ host: bindHost, port, exclusive: true }, () => {
      server.close(() => finish(line('ok', 'port', `${port} is free on ${bindHost}`)))
    })
  })
}

async function checkToken(token: string): Promise<DoctorLine> {
  if (!token) {
    return line('warn', 'token', 'AENV_TOKEN not set; /mcp auth was not checked')
  }
  const preview = token.length > 13 ? `${token.slice(0, 13)}...` : token
  if (!/^aenv_[A-Za-z0-9_-]+$/.test(token)) {
    return line('fail', 'token', `${preview} does not look like an aenv_ token`)
  }
  const values = config as unknown as Record<string, unknown>
  const tokensPath =
    typeof values.tokensFile === 'string' && values.tokensFile.trim()
      ? resolve(values.tokensFile)
      : join(resolve(config.home), 'tokens.json')
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(tokensPath, 'utf8'))
  } catch (error) {
    const code = errorCode(error)
    return line('warn', 'token', `set, but ${tokensPath} cannot be read (${code}); permissions not checked`)
  }
  const records = Array.isArray((parsed as { tokens?: unknown })?.tokens)
    ? ((parsed as { tokens: TokenRecordLike[] }).tokens ?? [])
    : []
  const hash = createHash('sha256').update(token).digest('hex')
  const record = records.find((item) => {
    const candidate = typeof item.hash === 'string' ? item.hash : typeof item.tokenHash === 'string' ? item.tokenHash : ''
    return candidate === hash
  })
  if (!record) {
    return line('warn', 'token', `set (${preview}), but not found in tokens.json; permissions not checked`)
  }
  const label = typeof record.label === 'string' && record.label ? record.label : preview
  if (record.revokedAt) {
    return line('fail', 'token', `"${label}" is revoked`)
  }
  if (typeof record.expiresAt === 'string' && record.expiresAt && Date.parse(record.expiresAt) <= Date.now()) {
    return line('fail', 'token', `"${label}" expired at ${record.expiresAt}`)
  }
  const role = typeof record.role === 'string' ? record.role : 'agent'
  const scopes = Array.isArray(record.scopes) ? record.scopes.filter((scope): scope is string => typeof scope === 'string') : []
  const allowed = role === 'admin' || scopes.includes('admin') || scopes.includes('mcp:call')
  if (!allowed) {
    return line('warn', 'token', `"${label}" is active but lacks the mcp:call scope (has ${scopes.join(', ') || 'none'})`)
  }
  return line('ok', 'token', `"${label}" active (role=${role}, scopes=${scopes.join(', ') || 'admin'})`)
}

function targetUrl(options: DoctorOptions): { raw: string; url: URL | null } {
  const raw =
    options.url?.trim() ||
    process.env.AGENT_ENV_MCP_URL?.trim() ||
    process.env.MCP_URL?.trim() ||
    `http://127.0.0.1:${process.env.PORT?.trim() || '3000'}/mcp`
  try {
    return { raw, url: new URL(raw) }
  } catch {
    return { raw, url: null }
  }
}

function extractTools(payload: unknown): unknown[] | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as { result?: { tools?: unknown }; tools?: unknown; error?: unknown }
  if (record.error) return null
  if (Array.isArray(record.result?.tools)) return record.result.tools
  if (Array.isArray(record.tools)) return record.tools
  return null
}

function parseToolsBody(text: string, contentType: string): unknown[] | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  if (contentType.includes('text/event-stream') || trimmed.startsWith('data:')) {
    for (const part of trimmed.split(/\r?\n/)) {
      const value = part.startsWith('data:') ? part.slice(5).trim() : ''
      if (!value || value === '[DONE]') continue
      try {
        const tools = extractTools(JSON.parse(value))
        if (tools) return tools
      } catch {
        // A non-JSON SSE event is not a tools/list reply.
      }
    }
    return null
  }
  try {
    return extractTools(JSON.parse(trimmed))
  } catch {
    return null
  }
}

export function profileCostRecommendation(raw: string, toolCount: number): DoctorLine | null {
  try {
    const url = new URL(raw)
    const profile = (url.searchParams.get('profile') ?? '').trim().toLowerCase()
    if (profile !== 'full' && profile !== 'ops') return null
    return line(
      'warn',
      'profile',
      `${profile} lists ${toolCount} tools; use gateway, minimal or coding for a lower tools/list token cost`,
    )
  } catch {
    return null
  }
}

interface DoctorListedTool {
  name: string
  title?: string
  description?: string
  inputSchema?: unknown
  outputSchema?: unknown
  annotations?: Record<string, unknown> | null
  icons?: unknown
}

async function checkMcp(
  options: DoctorOptions,
  token: string,
): Promise<{ endpoint: DoctorLine; tools: DoctorLine; toolsList?: DoctorListedTool[] }> {
  const { raw, url } = targetUrl(options)
  if (!url) {
    return {
      endpoint: line('fail', 'mcp endpoint', `invalid URL "${raw}"`),
      tools: line('warn', 'tools/list', 'skipped: invalid URL'),
    }
  }
  const timeoutMs = options.timeoutMs ?? Number.parseInt(process.env.AGENT_ENV_DOCTOR_TIMEOUT_MS ?? '', 10)
  const timeout = Number.isFinite(timeoutMs) && timeoutMs >= 100 ? Math.min(timeoutMs, 2000) : 900
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  timer.unref()
  const started = performance.now()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': '2026-07-28',
    'Mcp-Method': 'tools/list',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
    params: {
      _meta: {
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientInfo': { name: 'agent-env-doctor', version: '1.0.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    },
  })
  try {
    const response = await fetch(url, { method: 'POST', headers, body, signal: controller.signal })
    const status = response.status
    const elapsed = Math.round(performance.now() - started)
    if (!response.ok) {
      const auth = status === 401 || status === 403
      const text = await response.text().catch(() => '')
      const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 80)
      const detail = `${url.toString()} answered HTTP ${status}${snippet ? ` (${snippet})` : ''} in ${elapsed} ms`
      return {
        endpoint: line(auth ? 'warn' : 'fail', 'mcp endpoint', detail),
        tools: line('warn', 'tools/list', `skipped: /mcp answered HTTP ${status}`),
      }
    }
    const text = await response.text()
    const totalElapsed = Math.round(performance.now() - started)
    const endpoint = line('ok', 'mcp endpoint', `${url.toString()} reachable (HTTP ${status}, ${totalElapsed} ms)`)
    const tools = parseToolsBody(text, response.headers.get('content-type') ?? '')
    if (!tools) {
      return {
        endpoint,
        tools: line('fail', 'tools/list', `response did not include result.tools (${totalElapsed} ms)`),
      }
    }
    return {
      endpoint,
      tools: line('ok', 'tools/list', `${tools.length} tools in ${totalElapsed} ms`),
      toolsList: tools.filter(
        (tool): tool is DoctorListedTool =>
          Boolean(tool) && typeof tool === 'object' && typeof (tool as { name?: unknown }).name === 'string',
      ),
    }
  } catch (error) {
    const elapsed = Math.round(performance.now() - started)
    const aborted = controller.signal.aborted
    const reason = aborted ? `timed out after ${timeout} ms` : errorCode(error)
    return {
      endpoint: line('warn', 'mcp endpoint', `${url.toString()} not reachable (${reason}, ${elapsed} ms)`),
      tools: line('warn', 'tools/list', `skipped: /mcp not reachable (${reason})`),
    }
  } finally {
    clearTimeout(timer)
  }
}

function nextAction(lines: DoctorLine[], urlRaw: string): string {
  const failed = lines.find((item) => item.status === 'fail')
  if (failed) {
    switch (failed.label) {
      case 'node':
        return 'Next: install Node.js 20 or newer and run doctor again.'
      case 'home':
        return `Next: fix the permissions on AGENT_ENV_HOME (${resolve(config.home)}) so the server can write its state.`
      case 'state files':
        return `Next: repair or remove the corrupt state file in ${resolve(config.home)} (move it aside to start fresh).`
      case 'token':
        return 'Next: create a fresh token in the console with the mcp:call scope, export it as AENV_TOKEN, and run doctor again.'
      case 'port':
        return 'Next: choose a free AGENT_ENV_UI_PORT or stop the process that holds the port.'
      case 'mcp endpoint':
        return `Next: check that the MCP server is running at ${urlRaw} (or pass the right URL to doctor).`
      case 'host':
        return 'Next: pass a supported --host id and rerun doctor (see setup --help).'
      case 'schema':
      case 'migration':
        return 'Next: upgrade agent-env-mcp-server to a release that supports the newer schema, or restore a backup; no file was changed.'
      default:
        return `Next: fix the failed "${failed.label}" check and run doctor again.`
    }
  }
  const label = (name: string): DoctorLine | undefined => lines.find((item) => item.label === name)
  if (label('mcp endpoint')?.status === 'warn' || label('tools/list')?.status === 'warn') {
    return 'Next: start the MCP server (or pass its URL as "doctor <url>"), then run doctor again.'
  }
  if (label('host')?.status === 'warn') {
    return 'Next: add the server to that host with "setup --host <id> --apply" (dry-run is the default).'
  }
  if (label('token')?.status === 'warn') {
    return 'Next: set AENV_TOKEN to a token with the mcp:call scope, then add the server to your host with "npx agent-env-mcp-server config <host>".'
  }
  if (label('state files')?.status === 'warn') {
    return 'Next: start the server once to create its state, then add it to your host with "npx agent-env-mcp-server config <host>".'
  }
  if (
    label('poisoning tools')?.status === 'warn' ||
    label('poisoning skills')?.status === 'warn' ||
    label('poisoning bridge')?.status === 'warn' ||
    label('surface pin')?.status === 'warn' ||
    label('manifest digests')?.status === 'warn' ||
    label('bridge pin')?.status === 'warn'
  ) {
    return 'Next: review the warn-only poisoning scan lines and fix the named descriptions, skills or bridge pins.'
  }
  return 'Next: add the server to your host with "npx agent-env-mcp-server config <host>".'
}

function hostMatrixLines(host: NonNullable<ReturnType<typeof normalizeSetupHost>>): DoctorLine[] {
  const entry = hostMatrixEntry(host)
  const lines = [
    line('ok', 'host support', formatHostSupport(entry)),
    line('ok', 'host protocol', `${entry.name}: default era ${entry.defaultProtocolEra}; ${entry.protocolNote}`),
  ]
  for (const recommendation of hostMatrixRecommendations(entry)) {
    lines.push(line(entry.listedInClientMatrix ? 'ok' : 'warn', 'host advice', recommendation))
  }
  return lines
}

function findHostsDocsDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(process.cwd(), 'docs', 'hosts'),
    resolve(process.cwd(), 'console', 'docs', 'hosts'),
    resolve(here, '..', '..', 'docs', 'hosts'),
    resolve(here, '..', '..', 'console', 'docs', 'hosts'),
  ]
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isDirectory()) return candidate
    } catch {
      // try the next location
    }
  }
  return null
}

function hostCoverage(): { line: DoctorLine; coverage: HostCoverage } {
  const docsDir = findHostsDocsDir()
  const missingConfig = SETUP_HOSTS.filter(
    (host) => !(CONFIG_HOSTS as readonly string[]).includes(host) || !(HOSTS as readonly string[]).includes(host),
  )
  const missingDocs = docsDir ? SETUP_HOSTS.filter((host) => !existsHostPage(docsDir, host)) : []
  const documentedOnly = missingConfig.filter((host) => !missingDocs.includes(host))
  const configEntries = SETUP_HOSTS.length - missingConfig.length
  const docPages = docsDir ? SETUP_HOSTS.length - missingDocs.length : 0
  const detail = docsDir
    ? `${configEntries}/${SETUP_HOSTS.length} hosts have a config entry; ${docPages}/${SETUP_HOSTS.length} have a host page; ${documentedOnly.length} documented only${missingConfig.length ? ` (${missingConfig.join(', ')}; no fail for a documented-only host)` : ''}`
    : `${configEntries}/${SETUP_HOSTS.length} hosts have a config entry; host pages not found next to this checkout (docs/hosts)`
  const status: DoctorStatus = docsDir && missingConfig.length === 0 && missingDocs.length === 0 ? 'ok' : 'warn'
  return {
    line: line(status, 'host coverage', detail),
    coverage: { hosts: SETUP_HOSTS.length, configEntries, docPages, missingConfig, missingDocs, docsDir },
  }
}

function existsHostPage(docsDir: string, host: string): boolean {
  try {
    return statSync(join(docsDir, `${host}.md`)).isFile()
  } catch {
    return false
  }
}

async function checkHost(
  options: DoctorOptions,
): Promise<{ lines: DoctorLine[]; url: string | null; matrix: HostMatrixReport | null }> {
  if (!options.host) return { lines: [], url: null, matrix: null }
  const host = normalizeSetupHost(options.host)
  if (!host) {
    return {
      lines: [line('fail', 'host', `unknown host "${options.host}"; valid hosts: ${SETUP_HOSTS.join(', ')}`)],
      url: null,
      matrix: null,
    }
  }
  const matrix = hostMatrixReport(hostMatrixEntry(host))
  const supportLines = hostMatrixLines(host)
  const inspections = await inspectHostConfig(host, process.cwd(), process.env, options.configPath)
  const found = inspections.find((item) => item.found)
  if (found) {
    const where = found.path ?? '(no file)'
    const auth = found.auth ? `; auth: ${found.auth}` : ''
    const urlText = found.url ? `; url: ${found.url}` : ''
    return {
      lines: [
        line(
          'ok',
          'host',
          `${host}: entry "${found.entryName}" found in ${where}${urlText}${auth} (header values and secrets are not printed)`,
        ),
        ...supportLines,
      ],
      url: found.url,
      matrix,
    }
  }
  const missing = inspections.map((item) => `${item.note ?? 'not found'}${item.path ? ` (${item.path})` : ''}`).join('; ') || 'no config path'
  return {
    lines: [line('warn', 'host', `${host}: no mcp-aio/agent-env entry found (${missing})`), ...supportLines],
    url: null,
    matrix,
  }
}

async function collectDoctorSkills(): Promise<SurfaceSkillInput[]> {
  const skills = repoStaticSkillTexts()
  try {
    const store = new SkillStore(resolve(config.skillsDir))
    const list = await store.list()
    for (const meta of list) {
      const record = await store.read(meta.slug)
      if (!record) continue
      skills.push({
        uri: `skill://mcp-aio/${meta.slug}/SKILL.md`,
        name: meta.slug,
        description: record.description,
        text: record.instructions,
      })
    }
  } catch {
    // A broken skill folder must not hide the playbook corpus.
  }
  return skills
}

async function collectDoctorBridge(): Promise<{
  bridgeTools: SurfaceBridgeToolInput[]
  digestWarnings: string[]
}> {
  try {
    const raw = await readFile(resolve(config.mcpBridgeFile), 'utf8')
    const parsed = JSON.parse(raw) as { servers?: unknown }
    const servers = Array.isArray(parsed.servers) ? parsed.servers : []
    const records = servers.filter(
      (server): server is Parameters<typeof bridgeToolInputs>[0][number] =>
        Boolean(server) && typeof server === 'object' && Array.isArray((server as { tools?: unknown }).tools),
    )
    const digestWarnings: string[] = []
    for (const server of records) {
      const current = typeof server.descriptionDigest === 'string' ? server.descriptionDigest : null
      const pinned = typeof server.pinnedDescriptionDigest === 'string' ? server.pinnedDescriptionDigest : null
      if (current && pinned && current !== pinned) {
        digestWarnings.push(`${server.name}: description digest differs from the pinned value`)
      }
    }
    return { bridgeTools: bridgeToolInputs(records), digestWarnings }
  } catch {
    return { bridgeTools: [], digestWarnings: [] }
  }
}

function poisoningLine(label: string, rows: SurfaceScanReport['findings']): DoctorLine {
  if (rows.length === 0) return line('ok', label, '0 blocking, 0 warnings')
  const blocking = rows.filter((row) => row.severity === 'high').length
  const warnings = rows.filter((row) => row.severity === 'medium').length
  const first = rows[0]!
  return line(
    'warn',
    label,
    `${blocking} blocking, ${warnings} warnings; first: ${first.surface} ${first.name} [${first.class}] ${first.reason}`,
  )
}

async function checkPoisoning(
  toolsList: DoctorListedTool[] | undefined,
): Promise<{ lines: DoctorLine[]; report: SurfaceScanReport }> {
  const tools: SurfaceToolInput[] = (toolsList ?? []).map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    annotations: tool.annotations,
    icons: tool.icons,
  }))
  const skills = await collectDoctorSkills()
  const { bridgeTools, digestWarnings } = await collectDoctorBridge()
  const report = scanSurface({ tools, skills, bridgeTools })
  const lines: DoctorLine[] = []
  if (!toolsList) {
    lines.push(line('warn', 'poisoning tools', 'skipped: tools/list not available'))
  } else {
    lines.push(poisoningLine('poisoning tools', report.findings.filter((row) => row.surface === 'tool')))
  }
  lines.push(poisoningLine('poisoning skills', report.findings.filter((row) => row.surface === 'skill')))
  lines.push(poisoningLine('poisoning bridge', report.findings.filter((row) => row.surface === 'bridge')))
  if (digestWarnings.length > 0) {
    lines.push(line('warn', 'bridge pin', digestWarnings.join('; ')))
  } else if (bridgeTools.length > 0) {
    lines.push(line('ok', 'bridge pin', `${bridgeTools.length} bridged tool descriptions match the pinned digest`))
  }

  const pinPath =
    process.env.AGENT_ENV_SURFACE_PIN_FILE?.trim() ||
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'surface-pin.json')
  const pin = await readSurfacePin(pinPath)
  if (!pin) {
    lines.push(line('warn', 'surface pin', `no pin file at ${pinPath}; run npm run surface:pin`))
  } else if (toolsList) {
    const check = verifySurfacePin(pin, { tools, skills })
    if (check.ok) {
      lines.push(line('ok', 'surface pin', `tool and skill digests match ${pinPath}`))
    } else {
      const detail = check.mismatches
        .map((item) => `${item.surface}: expected ${item.expected.slice(0, 12)}… got ${item.actual.slice(0, 12)}…`)
        .join('; ')
      lines.push(line('warn', 'surface pin', `digest differs from ${pinPath} (${detail})`))
    }
  } else {
    const actualSkills = computeSkillsDigest(skills)
    if (actualSkills === pin.skillsDigest) {
      lines.push(line('ok', 'surface pin', `skills digest matches ${pinPath}; tools/list skipped`))
    } else {
      lines.push(
        line(
          'warn',
          'surface pin',
          `skills digest differs from ${pinPath} (expected ${pin.skillsDigest.slice(0, 12)}… got ${actualSkills.slice(0, 12)}…)`,
        ),
      )
    }
  }

  // R228/T14: compare what the client sees (tools/list), the local skill cache
  // and (when present) the bridge-pinned descriptions with the release manifest
  // surface entry. Warn-only: a different digest or a missing entry never blocks.
  const manifest = pin ? { surface: surfaceDigestEntry(pin) } : null
  const observations: Array<Parameters<typeof compareSurfaceDigests>[1][number]> = []
  if (toolsList) {
    observations.push({
      source: 'client tools/list',
      toolDescriptionsDigest: computeToolDescriptionsDigest(tools),
    })
  }
  observations.push({ source: 'local skills cache', skillsDigest: computeSkillsDigest(skills) })
  if (bridgeTools.length > 0) {
    observations.push({
      source: 'bridge-pinned cache',
      bridgeDescriptionsDigest: computeToolDescriptionsDigest(
        bridgeTools.map((tool) => ({
          name: `${tool.serverId}/${tool.toolName}`,
          description: tool.description,
        })),
      ),
    })
  }
  const manifestCheck = compareSurfaceDigests(manifest, observations)
  if (manifestCheck.ok) {
    lines.push(
      line(
        'ok',
        'manifest digests',
        `${observations.length} observed surface digest(s) match the release manifest surface entry`,
      ),
    )
  } else {
    lines.push(
      line(
        'warn',
        'manifest digests',
        `${manifestCheck.warnings.length} warning(s): ${manifestCheck.warnings
          .slice(0, 3)
          .map((warning) => warning.message)
          .join('; ')}${manifestCheck.warnings.length > 3 ? '; …' : ''}`,
      ),
    )
  }
  return { lines, report }
}

export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorReport> {
  const started = performance.now()
  const token = (options.token ?? process.env.AENV_TOKEN ?? process.env.AGENT_ENV_TOKEN ?? '').trim()
  const hostCheck = await checkHost(options)
  const effectiveOptions: DoctorOptions =
    !options.url?.trim() && hostCheck.url ? { ...options, url: hostCheck.url } : options
  const { raw, url } = targetUrl(effectiveOptions)
  const lines: DoctorLine[] = []
  lines.push(checkNode())
  lines.push(await checkHome())
  lines.push(checkReadOnly())
  lines.push(await checkStateFiles())
  const schema = await checkSchema(resolve(config.home))
  lines.push(...schema.lines)
  lines.push(...hostCheck.lines)
  const coverage = hostCoverage()
  lines.push(coverage.line)
  lines.push(await checkPort(url, raw))
  lines.push(await checkToken(token))
  const mcp = await checkMcp(effectiveOptions, token)
  lines.push(mcp.endpoint)
  lines.push(mcp.tools)
  if (mcp.tools.status === 'ok' && mcp.toolsList && mcp.toolsList.length > 0) {
    const profileHint = profileCostRecommendation(raw, mcp.toolsList.length)
    if (profileHint) lines.push(profileHint)
  }
  const poisoning = await checkPoisoning(mcp.toolsList)
  lines.push(...poisoning.lines)
  const durationMs = Math.round(performance.now() - started)
  lines.push(line('ok', 'timing', `doctor finished in ${durationMs} ms`))
  const exitCode: 0 | 1 = lines.some((item) => item.status === 'fail') ? 1 : 0
  return {
    lines,
    next: nextAction(lines, raw),
    exitCode,
    schema: schema.info,
    ...(hostCheck.matrix ? { hostMatrix: hostCheck.matrix } : {}),
    hostCoverage: coverage.coverage,
    poisoning: {
      warnOnly: true,
      tools: poisoning.report.counts.tools,
      skills: poisoning.report.counts.skills,
      bridgeTools: poisoning.report.counts.bridgeTools,
      blocking: poisoning.report.counts.blocking,
      warnings: poisoning.report.counts.warnings,
      findings: poisoning.report.findings,
    },
    durationMs,
  }
}

export function formatDoctorReport(report: DoctorReport): string {
  const width = 4
  const rows = report.lines.map((item) => `${item.status.padEnd(width)} ${item.label}: ${item.detail}`)
  return `${rows.join('\n')}\n${report.next}\n`
}

export function formatDoctorJson(report: DoctorReport): string {
  return `${JSON.stringify(
    {
      ok: report.exitCode === 0,
      exitCode: report.exitCode,
      next: report.next,
      version: config.version,
      durationMs: report.durationMs,
      lines: report.lines,
      checks: report.lines,
      state: {
        schemaVersion: report.schema.supported,
        files: report.schema.files,
        migration: report.schema.migration,
      },
      ...(report.hostMatrix ? { hostMatrix: report.hostMatrix } : {}),
      ...(report.hostCoverage ? { hostCoverage: report.hostCoverage } : {}),
      ...(report.poisoning ? { poisoning: report.poisoning } : {}),
    },
    null,
    2,
  )}\n`
}

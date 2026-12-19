/**
 * R330: container doctor mode. Runs inside the image against the built bundle
 * and the running server; it needs no checkout and no docs folder. It reads
 * /api/health, /server-card and /api/overview from the running server, plus
 * the bundled host and language lists, and prints one summary:
 * version, tools, groups, hosts, languages and compile-cache state.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

import { PRODUCT_LANGS } from './lib/product-i18n.js'
import { SETUP_HOSTS } from './setup-installer.js'

export interface ContainerDoctorLine {
  status: 'ok' | 'warn' | 'fail'
  label: string
  detail: string
}

export interface ContainerDoctorCache {
  state: 'on' | 'off'
  path: string | null
  detail: string
}

export interface ContainerDoctorSummary {
  version: string | null
  tools: number | null
  groups: number | null
  hosts: number
  languages: number
  cache: ContainerDoctorCache
}

export interface ContainerDoctorReport {
  ok: boolean
  healthy: boolean
  exitCode: 0 | 1
  lines: ContainerDoctorLine[]
  summary: ContainerDoctorSummary
  durationMs: number
}

export interface ContainerDoctorOptions {
  url?: string
  token?: string
  timeoutMs?: number
}

function line(status: ContainerDoctorLine['status'], label: string, detail: string): ContainerDoctorLine {
  return { status, label, detail }
}

function doctorTimeoutMs(options: ContainerDoctorOptions): number {
  const raw = options.timeoutMs ?? Number.parseInt(process.env.AGENT_ENV_DOCTOR_TIMEOUT_MS ?? '', 10)
  return Number.isFinite(raw) && raw >= 100 ? Math.min(raw, 3000) : 1500
}

function containerBaseUrl(raw?: string): string | null {
  const value =
    raw?.trim() ||
    process.env.AGENT_ENV_DOCTOR_URL?.trim() ||
    `http://127.0.0.1:${process.env.PORT?.trim() || '3000'}`
  try {
    const url = new URL(value)
    if (url.pathname === '/mcp' || url.pathname.endsWith('/mcp')) {
      url.pathname = url.pathname.slice(0, -4) || '/'
    }
    url.search = ''
    url.hash = ''
    return url.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

interface JsonResult {
  status: number | null
  body: unknown
  text: string
  ms: number
  error: string
}

async function getJson(url: string, headers: Record<string, string>, timeoutMs: number): Promise<JsonResult> {
  const started = performance.now()
  try {
    const response = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(timeoutMs) })
    const text = await response.text()
    let body: unknown = null
    try {
      body = JSON.parse(text) as unknown
    } catch {
      body = null
    }
    return {
      status: response.status,
      body,
      text,
      ms: Math.round(performance.now() - started),
      error: '',
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      status: null,
      body: null,
      text: '',
      ms: Math.round(performance.now() - started),
      error: message,
    }
  }
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function inspectCompileCache(): ContainerDoctorCache {
  const dir = process.env.NODE_COMPILE_CACHE?.trim()
  if (!dir) return { state: 'off', path: null, detail: 'NODE_COMPILE_CACHE unset' }
  try {
    if (!statSync(dir).isDirectory()) return { state: 'off', path: dir, detail: 'cache path is not a directory' }
  } catch {
    return { state: 'off', path: dir, detail: 'cache directory missing' }
  }
  if (!existsSync(join(dir, '.prewarmed'))) {
    return { state: 'off', path: dir, detail: 'pre-warm marker missing' }
  }
  const probe = join(dir, `.doctor-write-${process.pid}-${randomBytes(4).toString('hex')}`)
  try {
    writeFileSync(probe, '', { flag: 'wx', mode: 0o600 })
    unlinkSync(probe)
  } catch {
    try {
      unlinkSync(probe)
    } catch {
      // The probe was never created or the directory is read-only.
    }
    return { state: 'off', path: dir, detail: 'not writable' }
  }
  return { state: 'on', path: dir, detail: 'pre-warmed and writable' }
}

export async function runContainerDoctor(options: ContainerDoctorOptions = {}): Promise<ContainerDoctorReport> {
  const started = performance.now()
  const timeoutMs = doctorTimeoutMs(options)
  const base = containerBaseUrl(options.url)
  const token = (options.token ?? process.env.AGENT_ENV_UI_TOKEN ?? process.env.AENV_TOKEN ?? process.env.AGENT_ENV_TOKEN ?? '').trim()
  const lines: ContainerDoctorLine[] = []
  let version: string | null = null
  let tools: number | null = null
  let groups: number | null = null
  let healthy = false

  if (!base) {
    lines.push(line('fail', 'health', `invalid server URL "${options.url ?? ''}"`))
    lines.push(line('fail', 'version', 'skipped: invalid server URL'))
    lines.push(line('fail', 'tools', 'skipped: invalid server URL'))
    lines.push(line('fail', 'groups', 'skipped: invalid server URL'))
  } else {
    const health = await getJson(`${base}/api/health`, { Accept: 'application/json' }, timeoutMs)
    const healthBody = recordOf(health.body)
    if (health.status === 200 && healthBody?.ok === true && typeof healthBody.version === 'string' && healthBody.version) {
      healthy = true
      version = healthBody.version
      lines.push(line('ok', 'health', `${base}/api/health answered HTTP 200 in ${health.ms} ms`))
    } else {
      const reason = health.status === null ? health.error : `HTTP ${health.status}`
      lines.push(line('fail', 'health', `${base}/api/health did not answer healthy (${reason}, ${health.ms} ms)`))
    }

    const card = await getJson(`${base}/server-card`, { Accept: 'application/json' }, timeoutMs)
    const cardBody = recordOf(card.body)
    const cardVersion = typeof cardBody?.version === 'string' ? cardBody.version : ''
    if (card.status === 200 && cardVersion && version && cardVersion === version) {
      lines.push(line('ok', 'version', `${version} (health and /server-card agree)`))
    } else if (card.status === 200 && cardVersion && !version) {
      version = cardVersion
      lines.push(line('ok', 'version', `${cardVersion} (/server-card; /api/health failed)`))
    } else if (card.status === 200 && cardVersion && version && cardVersion !== version) {
      lines.push(line('fail', 'version', `/api/health says ${version}, /server-card says ${cardVersion}`))
    } else {
      const reason = card.status === null ? card.error : `HTTP ${card.status}`
      lines.push(line('fail', 'version', `/server-card did not answer a version (${reason}, ${card.ms} ms)`))
    }

    const overview = await getJson(
      `${base}/api/overview`,
      {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      timeoutMs,
    )
    const overviewBody = recordOf(overview.body)
    const totalTools = typeof overviewBody?.totalTools === 'number' ? overviewBody.totalTools : null
    const toolGroups = Array.isArray(overviewBody?.toolGroups) ? overviewBody.toolGroups.length : null
    if (overview.status === 200 && totalTools !== null && toolGroups !== null) {
      tools = totalTools
      groups = toolGroups
      lines.push(line('ok', 'tools', `${totalTools} tools`))
      lines.push(line('ok', 'groups', `${toolGroups} groups`))
    } else if (overview.status === 401 || overview.status === 403) {
      const hint = token ? 'token was rejected' : 'auth is on; use AGENT_ENV_UI_TOKEN or AENV_TOKEN inside the container'
      lines.push(line('fail', 'tools', `/api/overview answered HTTP ${overview.status} (${hint})`))
      lines.push(line('fail', 'groups', `/api/overview answered HTTP ${overview.status} (${hint})`))
    } else {
      const reason = overview.status === null ? overview.error : `HTTP ${overview.status}`
      lines.push(line('fail', 'tools', `/api/overview did not return totalTools (${reason}, ${overview.ms} ms)`))
      lines.push(line('fail', 'groups', `/api/overview did not return toolGroups (${reason}, ${overview.ms} ms)`))
    }
  }

  const hosts = SETUP_HOSTS.length
  if (hosts > 0) lines.push(line('ok', 'hosts', `${hosts} hosts`))
  else lines.push(line('fail', 'hosts', 'bundled host list is empty'))

  const languages = PRODUCT_LANGS.length
  if (languages > 0) lines.push(line('ok', 'languages', `${languages} languages (${PRODUCT_LANGS.join(', ')})`))
  else lines.push(line('fail', 'languages', 'bundled language list is empty'))

  const cache = inspectCompileCache()
  lines.push(
    line(
      cache.state === 'on' ? 'ok' : 'warn',
      'cache',
      cache.state === 'on'
        ? `on (${cache.path}, ${cache.detail})`
        : `off (${cache.path ?? 'no path'}, ${cache.detail})`,
    ),
  )

  const exitCode: 0 | 1 = lines.some((item) => item.status === 'fail') ? 1 : 0
  return {
    ok: exitCode === 0,
    healthy,
    exitCode,
    lines,
    summary: { version, tools, groups, hosts, languages, cache },
    durationMs: Math.round(performance.now() - started),
  }
}

export function formatContainerDoctorReport(report: ContainerDoctorReport): string {
  const rows = report.lines.map((item) => `${item.status.padEnd(4)} ${item.label}: ${item.detail}`)
  return `${rows.join('\n')}\n`
}

export function formatContainerDoctorJson(report: ContainerDoctorReport): string {
  return `${JSON.stringify(report, null, 2)}\n`
}

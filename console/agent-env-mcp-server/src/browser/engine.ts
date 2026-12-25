import { execFile } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

import { hostEnv, parseCommandLine } from '../lib/cmdline.js'
import { isLoopbackIp, isPrivateOrReservedIp } from '../lib/ssrf.js'
import { ssrfLocalTestActive } from '../lib/ssrf-test-hook.js'

const execFileAsync = promisify(execFile)

export class BrowserError extends Error {
  hint: string | null
  constructor(message: string, hint?: string | null) {
    super(message)
    this.name = 'BrowserError'
    this.hint = hint ?? null
  }
}

export interface BrowserInfo {
  available: boolean
  command: string
  version?: string | null
  isHeadlessShell?: boolean
  error?: string | null
  hint?: string | null
}

const STATIC_CANDIDATE_BROWSERS = [
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  'chromium',
  'chromium-browser',
  'google-chrome',
  'google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

function discoverPlaywrightBrowsers(): string[] {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH?.trim() || '',
    '/ms-playwright',
    join(homedir(), '.cache', 'ms-playwright'),
  ].filter(Boolean)

  const found: string[] = []
  for (const root of roots) {
    try {
      const entries = readdirSync(root)
      for (const entry of entries) {
        if (entry.startsWith('chromium_headless_shell-')) {
          found.push(join(root, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'))
          found.push(join(root, entry, 'chrome-linux', 'headless_shell'))
        } else if (entry.startsWith('chromium-')) {
          found.push(join(root, entry, 'chrome-linux', 'chrome'))
          found.push(join(root, entry, 'chrome-linux64', 'chrome'))
        }
      }
    } catch {
      // Directory does not exist
    }
  }
  return found
}

export function isHeadlessShellBinary(command: string): boolean {
  const [bin] = parseCommandLine(command)
  if (!bin) return false
  const name = basename(bin).toLowerCase()
  return name.includes('headless-shell') || name.includes('headless_shell')
}

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new BrowserError('URL is required.')
  }
  // Explicitly reject dangerous schemes before auto-prepending https://
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    const scheme = trimmed.slice(0, trimmed.indexOf(':') + 1)
    throw new BrowserError(
      `Unsupported URL protocol "${scheme}".`,
      'Only http:// and https:// URLs are allowed.',
    )
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    throw new BrowserError(`Invalid URL "${raw}".`, 'Provide a valid http:// or https:// address.')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BrowserError(
      `Unsupported URL protocol "${parsed.protocol}".`,
      'Only http:// and https:// URLs are allowed.',
    )
  }
  return parsed.toString()
}

function isPrivateOrRestrictedHost(hostname: string, allowLoopback: boolean): string | null {
  if (ssrfLocalTestActive()) return null
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]!.replace(/\.+$/, '')

  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.startsWith('169.254.')
  ) {
    return 'Browser access to cloud metadata addresses is blocked.'
  }

  if (host === '0.0.0.0' || host === '::' || host === '0:0:0:0:0:0:0:0') {
    return 'Browser access to the unspecified address 0.0.0.0 is blocked.'
  }

  const isLoopbackHost = host === 'localhost' || host.endsWith('.localhost') || isLoopbackIp(host)
  if (isLoopbackHost) {
    if (allowLoopback) return null
    return 'Browser access to loopback addresses (localhost/127.0.0.1) is blocked.'
  }

  if (isIP(host) && isPrivateOrReservedIp(host)) {
    const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
    if (ipv4Match) {
      const a = Number(ipv4Match[1])
      const b = Number(ipv4Match[2])
      if (a === 10) return 'Access to the private network 10.0.0.0/8 is blocked.'
      if (a === 172 && b >= 16 && b <= 31) return 'Access to the private network 172.16.0.0/12 is blocked.'
      if (a === 192 && b === 168) return 'Access to the private network 192.168.0.0/16 is blocked.'
      if (a === 100 && b >= 64 && b <= 127) return 'Access to the CGNAT range 100.64.0.0/10 is blocked.'
      if (a === 0) return 'Access to the 0.0.0.0/8 network is blocked.'
      return `Access to the private or reserved IPv4 address ${host} is blocked.`
    }
    return 'Access to private and local IPv6 addresses is blocked.'
  }

  // Internal hostnames
  if (host.endsWith('.internal') || host.endsWith('.local')) {
    return 'Access to internal domains (.internal/.local) is blocked.'
  }

  return null
}

export function assertSafeBrowserUrl(raw: string, options?: { allowLoopback?: boolean }): string {
  const normalized = normalizeUrl(raw)
  const parsed = new URL(normalized)
  const allowLoopback = options?.allowLoopback ?? process.env.AGENT_ENV_BROWSER_ALLOW_LOOPBACK === '1'
  const reason = isPrivateOrRestrictedHost(parsed.hostname, allowLoopback)
  if (reason) {
    throw new BrowserError(reason, 'Provide a public http:// or https:// URL.')
  }
  return normalized
}

/**
 * Resolve the hostname and refuse names that answer with a loopback, private,
 * link-local or metadata address. A public-looking name such as localtest.me
 * (which resolves to ::1) must not reach Chromium just because its literal
 * text passed assertSafeBrowserUrl.
 */
export async function assertSafeBrowserUrlResolved(
  raw: string,
  options?: {
    allowLoopback?: boolean
    resolveHost?: (host: string) => Promise<Array<{ address: string; family: number }>>
  },
): Promise<string> {
  const normalized = assertSafeBrowserUrl(raw, options)
  if (ssrfLocalTestActive()) return normalized
  const parsed = new URL(normalized)
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').split('%')[0] ?? ''
  if (!host || isIP(host)) return normalized
  let addresses: Array<{ address: string; family: number }>
  try {
    addresses = options?.resolveHost
      ? await options.resolveHost(host)
      : (await lookup(host, { all: true, verbatim: true })).map((entry) => ({
          address: entry.address,
          family: entry.family,
        }))
  } catch {
    throw new BrowserError(`Browser could not resolve host "${host}".`, 'Provide a public http:// or https:// URL.')
  }
  if (addresses.length === 0) {
    throw new BrowserError(`Browser could not resolve host "${host}".`, 'Provide a public http:// or https:// URL.')
  }
  const allowLoopback = options?.allowLoopback ?? process.env.AGENT_ENV_BROWSER_ALLOW_LOOPBACK === '1'
  for (const entry of addresses) {
    if (allowLoopback && isLoopbackIp(entry.address)) continue
    if (isLoopbackIp(entry.address) || isPrivateOrReservedIp(entry.address)) {
      throw new BrowserError(
        `Browser access to host "${host}" resolving to loopback or a private, link-local or metadata address is blocked.`,
        'Provide a public http:// or https:// URL.',
      )
    }
  }
  return normalized
}

async function probeBrowserCommand(command: string, timeoutMs: number): Promise<string | null> {
  const [bin, ...prefixArgs] = parseCommandLine(command)
  if (!bin) return null
  try {
    const res = await execFileAsync(bin, [...prefixArgs, '--version'], {
      env: hostEnv(),
      timeout: Math.min(timeoutMs, 5_000),
      maxBuffer: 256 * 1024,
    })
    const version = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim()
    return version || 'detected'
  } catch {
    return null
  }
}

let cachedBrowserProbe: { key: string; expiresAt: number; info: BrowserInfo } | null = null

export async function browserInfo(configuredCommand = '', timeoutMs = 10_000): Promise<BrowserInfo> {
  const cacheKey = configuredCommand.trim()
  if (cachedBrowserProbe && cachedBrowserProbe.key === cacheKey && Date.now() < cachedBrowserProbe.expiresAt) {
    return cachedBrowserProbe.info
  }

  const discovered = discoverPlaywrightBrowsers()
  const rawCandidates = cacheKey
    ? [cacheKey, ...STATIC_CANDIDATE_BROWSERS, ...discovered]
    : [...STATIC_CANDIDATE_BROWSERS, ...discovered]
  const candidates = [...new Set(rawCandidates)]

  for (const candidate of candidates) {
    const version = await probeBrowserCommand(candidate, timeoutMs)
    if (version) {
      const info: BrowserInfo = {
        available: true,
        command: candidate,
        version,
        isHeadlessShell: isHeadlessShellBinary(candidate),
        error: null,
        hint: null,
      }
      cachedBrowserProbe = { key: cacheKey, expiresAt: Date.now() + 30_000, info }
      return info
    }
  }

  const missing: BrowserInfo = {
    available: false,
    command: cacheKey,
    version: null,
    isHeadlessShell: false,
    error: 'No headless Chromium/Chrome binary was found on this host.',
    hint: 'Install chromium or set AGENT_ENV_BROWSER to a Chromium-compatible executable path.',
  }
  cachedBrowserProbe = { key: cacheKey, expiresAt: Date.now() + 5_000, info: missing }
  return missing
}

export async function renderPage(
  info: BrowserInfo,
  options: { url: string; waitMs?: number; timeoutMs?: number },
): Promise<{ html: string; headless: string }> {
  if (!info.available || !info.command) {
    throw new BrowserError(info.error ?? 'Browser is not available.', info.hint)
  }
  const safeUrl = await assertSafeBrowserUrlResolved(options.url)
  const [bin, ...prefixArgs] = parseCommandLine(info.command)
  if (!bin) throw new BrowserError('Invalid browser command.')

  const isShell = info.isHeadlessShell ?? isHeadlessShellBinary(info.command)
  const args = [
    ...prefixArgs,
    ...(isShell ? [] : ['--headless=new']),
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--virtual-time-budget=' + String(Math.max(500, options.waitMs ?? 1500)),
    '--dump-dom',
    safeUrl,
  ]

  try {
    const res = await execFileAsync(bin, args, {
      env: hostEnv(),
      timeout: options.timeoutMs ?? 20_000,
      maxBuffer: 12 * 1024 * 1024,
    })
    return { html: String(res.stdout ?? ''), headless: isShell ? 'headless-shell' : 'new' }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    throw new BrowserError(`Failed to render page: ${msg}`, 'Ensure the target URL is reachable and Chromium can run headless.')
  }
}

export async function captureScreenshot(
  info: BrowserInfo,
  options: { url: string; path: string; width: number; height: number; waitMs?: number; timeoutMs?: number },
): Promise<{ path: string; headless: string }> {
  if (!info.available || !info.command) {
    throw new BrowserError(info.error ?? 'Browser is not available.', info.hint)
  }
  const safeUrl = await assertSafeBrowserUrlResolved(options.url)
  const [bin, ...prefixArgs] = parseCommandLine(info.command)
  if (!bin) throw new BrowserError('Invalid browser command.')

  const isShell = info.isHeadlessShell ?? isHeadlessShellBinary(info.command)
  const args = [
    ...prefixArgs,
    ...(isShell ? [] : ['--headless=new']),
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    `--window-size=${options.width},${options.height}`,
    '--virtual-time-budget=' + String(Math.max(500, options.waitMs ?? 1500)),
    `--screenshot=${options.path}`,
    safeUrl,
  ]

  try {
    await execFileAsync(bin, args, {
      env: hostEnv(),
      timeout: options.timeoutMs ?? 20_000,
      maxBuffer: 4 * 1024 * 1024,
    })
    return { path: options.path, headless: isShell ? 'headless-shell' : 'new' }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    throw new BrowserError(`Failed to capture screenshot: ${msg}`)
  }
}

export function extractTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (!match) return null
  return decodeHtmlEntities(match[1] ?? '').replace(/\s+/g, ' ').trim() || null
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number.parseInt(n, 10)
      return Number.isFinite(code) ? String.fromCharCode(code) : ''
    })
}

export function htmlToText(html: string): string {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/?(?:p|div|br|li|tr|h[1-6]|section|article|header|footer|main)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
  return decodeHtmlEntities(stripped)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function htmlToMarkdown(html: string, baseUrl?: string): string {
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)
  let work = bodyMatch ? (bodyMatch[1] ?? html) : html
  work = work
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_m, c) => `\n# ${htmlToText(c)}\n\n`)
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_m, c) => `\n## ${htmlToText(c)}\n\n`)
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_m, c) => `\n### ${htmlToText(c)}\n\n`)
    .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, (_m, c) => `\n#### ${htmlToText(c)}\n\n`)
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, label) => {
      const text = htmlToText(label).replace(/\s+/g, ' ').trim()
      if (!text) return ''
      const rawHref = String(href).trim()
      if (!rawHref || rawHref.startsWith('javascript:')) return text
      try {
        const resolved = baseUrl ? new URL(rawHref, baseUrl).toString() : rawHref
        return `[${text}](${resolved})`
      } catch {
        return text
      }
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, c) => `\n- ${htmlToText(c).replace(/\n+/g, ' ').trim()}`)
    .replace(/<(?:pre|code)[^>]*>([\s\S]*?)<\/(?:pre|code)>/gi, (_m, c) => ` \`${decodeHtmlEntities(c).replace(/<[^>]+>/g, '').trim()}\` `)
    .replace(/<\/?(?:p|div|section|article|blockquote|tr|br)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')

  return decodeHtmlEntities(work)
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function extractLinks(html: string, baseUrl: string, limit = 40): Array<{ text: string; href: string }> {
  const out: Array<{ text: string; href: string }> = []
  const seen = new Set<string>()
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(html)) !== null && out.length < limit) {
    const rawHref = (match[1] ?? '').trim()
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue
    let href: string
    try {
      href = new URL(rawHref, baseUrl).toString()
    } catch {
      continue
    }
    if (seen.has(href)) continue
    seen.add(href)
    const text = htmlToText(match[2] ?? '').slice(0, 120)
    out.push({ text: text || href, href })
  }
  return out
}

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { hostEnv, parseCommandLine } from '../lib/cmdline.js'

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
  error?: string | null
  hint?: string | null
}

const CANDIDATE_BROWSERS = [
  'chromium',
  'chromium-browser',
  'google-chrome',
  'google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new BrowserError('URL is required.')
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    throw new BrowserError(`Invalid URL "${raw}".`, 'Provide a valid http:// or https:// address.')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BrowserError(`Unsupported URL protocol "${parsed.protocol}".`, 'Only http:// and https:// URLs are allowed.')
  }
  return parsed.toString()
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

export async function browserInfo(configuredCommand = '', timeoutMs = 10_000): Promise<BrowserInfo> {
  const candidates = configuredCommand.trim()
    ? [configuredCommand.trim(), ...CANDIDATE_BROWSERS]
    : CANDIDATE_BROWSERS

  for (const candidate of candidates) {
    const version = await probeBrowserCommand(candidate, timeoutMs)
    if (version) {
      return {
        available: true,
        command: candidate,
        version,
        error: null,
        hint: null,
      }
    }
  }

  return {
    available: false,
    command: configuredCommand.trim() || '',
    version: null,
    error: 'No headless Chromium/Chrome binary was found on this host.',
    hint: 'Install chromium or set AGENT_ENV_BROWSER to a Chromium-compatible executable path.',
  }
}

export async function renderPage(
  info: BrowserInfo,
  options: { url: string; waitMs?: number; timeoutMs?: number },
): Promise<{ html: string; headless: string }> {
  if (!info.available || !info.command) {
    throw new BrowserError(info.error ?? 'Browser is not available.', info.hint)
  }
  const [bin, ...prefixArgs] = parseCommandLine(info.command)
  if (!bin) throw new BrowserError('Invalid browser command.')

  const headlessFlag = '--headless=new'
  const args = [
    ...prefixArgs,
    headlessFlag,
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--virtual-time-budget=' + String(Math.max(500, options.waitMs ?? 1500)),
    '--dump-dom',
    options.url,
  ]

  try {
    const res = await execFileAsync(bin, args, {
      env: hostEnv(),
      timeout: options.timeoutMs ?? 20_000,
      maxBuffer: 12 * 1024 * 1024,
    })
    return { html: String(res.stdout ?? ''), headless: 'new' }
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
  const [bin, ...prefixArgs] = parseCommandLine(info.command)
  if (!bin) throw new BrowserError('Invalid browser command.')

  const args = [
    ...prefixArgs,
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    `--window-size=${options.width},${options.height}`,
    '--virtual-time-budget=' + String(Math.max(500, options.waitMs ?? 1500)),
    `--screenshot=${options.path}`,
    options.url,
  ]

  try {
    await execFileAsync(bin, args, {
      env: hostEnv(),
      timeout: options.timeoutMs ?? 20_000,
      maxBuffer: 4 * 1024 * 1024,
    })
    return { path: options.path, headless: 'new' }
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

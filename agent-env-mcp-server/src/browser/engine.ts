import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { firstLine, hostEnv, parseCommandLine, runExecutable, type ExecResult } from '../lib/cmdline.js'
import { pathExists } from '../lib/fsx.js'
import { OperationCancelled } from '../lib/request.js'

/**
 * Headless pages without a driver library: a Chromium-family browser is
 * launched with `--headless`, `--dump-dom` for the rendered document and
 * `--screenshot` for a PNG. That keeps the server dependency-free and works
 * with the browser the machine already has.
 */
export const BROWSER_HINT =
  'Install a Chromium-family browser: `apt-get install -y chromium` (Debian/Ubuntu), `brew install --cask chromium` (macOS), `winget install Chromium.Chromium` (Windows), or `npx playwright install chromium` for a private copy. Then point AGENT_ENV_BROWSER at it, for example AGENT_ENV_BROWSER="/usr/bin/chromium".'

const CANDIDATES: string[] =
  process.platform === 'win32'
    ? [
        '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
        '"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"',
        '"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"',
        '"C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"',
        'chrome',
        'chromium',
        'msedge',
      ]
    : process.platform === 'darwin'
      ? [
          '"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"',
          '"/Applications/Chromium.app/Contents/MacOS/Chromium"',
          '"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"',
          '"/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"',
          'chromium',
          'google-chrome',
          'chrome',
        ]
      : [
          'chromium',
          'chromium-browser',
          'google-chrome',
          'google-chrome-stable',
          'chrome',
          'microsoft-edge',
          'microsoft-edge-stable',
          'brave-browser',
          'brave',
        ]

export interface BrowserInfo {
  /** The command line in use: AGENT_ENV_BROWSER, or the first candidate that answered. */
  command: string
  available: boolean
  version: string | null
  error: string | null
  hint: string | null
  /** Which executables were tried, in order. */
  tried: string[]
}

export class BrowserError extends Error {
  constructor(
    message: string,
    readonly hint: string | null = null,
  ) {
    super(message)
  }
}

/** Probe results are cached: a successful browser is not re-launched on every call. */
const cache = new Map<string, { at: number; info: BrowserInfo }>()
const FAILURE_TTL_MS = 15_000

export async function browserInfo(configured: string, timeoutMs = 20_000): Promise<BrowserInfo> {
  const key = configured.trim() || '(auto)'
  const cached = cache.get(key)
  if (cached && (cached.info.available || Date.now() - cached.at < FAILURE_TTL_MS)) return cached.info

  const wanted = configured.trim()
  const candidates = wanted ? [wanted] : CANDIDATES
  const tried: string[] = []
  let lastError = ''

  for (const candidate of candidates) {
    tried.push(candidate)
    const outcome = await runExecutable([...parseCommandLine(candidate), '--version'], {
      timeoutMs: Math.min(timeoutMs, 10_000),
      env: hostEnv(),
      outputCap: 8_000,
    })
    if (outcome.spawnError === 'not found') {
      lastError = `${candidate}: not found on PATH`
      continue
    }
    if (outcome.spawnError) {
      lastError = `${candidate}: ${outcome.spawnError}`
      continue
    }
    if (outcome.timedOut) {
      lastError = `${candidate}: no answer within ${Math.min(timeoutMs, 10_000)} ms`
      continue
    }
    const version = firstLine(outcome.stdout, '') || firstLine(outcome.stderr, '')
    if (outcome.code === 0 || version) {
      const info: BrowserInfo = {
        command: candidate,
        available: true,
        version: version ? version.slice(0, 160) : null,
        error: null,
        hint: null,
        tried,
      }
      cache.set(key, { at: Date.now(), info })
      return info
    }
    lastError = `${candidate}: exited with ${outcome.code ?? 'a signal'}: ${firstLine(outcome.stderr, 'no output')}`
  }

  const info: BrowserInfo = {
    command: wanted || CANDIDATES[0] || 'chromium',
    available: false,
    version: null,
    error: wanted
      ? `No browser answered for AGENT_ENV_BROWSER="${wanted}"${lastError ? ` (${lastError})` : ''}.`
      : 'No Chromium-family browser was found on PATH (chromium, google-chrome, chrome, Edge or Brave).',
    hint: BROWSER_HINT,
    tried,
  }
  cache.set(key, { at: Date.now(), info })
  return info
}

/** Only web pages: browser_open is not a file reader and must not run javascript: URLs. */
export function normalizeUrl(input: string): string {
  const raw = input.trim()
  if (!raw) throw new BrowserError('A page URL is required.', 'Pass the address you want to look at, for example "http://127.0.0.1:3000".')
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `http://${raw}`
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    throw new BrowserError(`"${input}" is not a URL.`, 'Include the scheme, for example "https://example.com".')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BrowserError(
      `Only http:// and https:// pages can be opened; "${parsed.protocol}" is not allowed.`,
      'Use fs_read for local files, and start a server before pointing browser_open at an app.',
    )
  }
  return parsed.toString()
}

function launchArgs(mode: string, profile: string, width: number, height: number, waitMs: number): string[] {
  const args = [
    mode,
    '--disable-gpu',
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-translate',
    '--disable-dev-shm-usage',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    `--virtual-time-budget=${waitMs}`,
  ]
  // Chrome refuses to start as root without this, which is common in containers.
  if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox')
  return args
}

async function withProfile<T>(fn: (profile: string) => Promise<T>): Promise<T> {
  const profile = await mkdtemp(join(tmpdir(), 'agent-env-browser-'))
  try {
    return await fn(profile)
  } finally {
    await rm(profile, { recursive: true, force: true }).catch(() => {})
  }
}

function failure(info: BrowserInfo, outcome: ExecResult, timeoutMs: number): BrowserError {
  if (outcome.cancelled) return new BrowserError('The browser was stopped because the call was cancelled.', 'Nothing is left running; open the page again if you still need it.')
  if (outcome.spawnError) {
    return new BrowserError(`Could not start "${info.command}": ${outcome.spawnError}.`, BROWSER_HINT)
  }
  if (outcome.timedOut) {
    return new BrowserError(
      `The browser did not finish within ${timeoutMs} ms.`,
      'Raise AGENT_ENV_BROWSER_TIMEOUT_MS, or lower wait_ms if the page is simply slow to settle.',
    )
  }
  const detail = firstLine(outcome.stderr, 'no output')
  return new BrowserError(
    `The browser exited with ${outcome.code ?? 'a signal'}: ${detail}`,
    'Try opening the URL in a normal browser. Some pages need a login or block headless clients.',
  )
}

export interface RenderOptions {
  url: string
  width?: number
  height?: number
  waitMs: number
  timeoutMs: number
}

export interface PageRender {
  html: string
  stderr: string
  headless: string
}

const HEADLESS_MODES = ['--headless=new', '--headless']

export async function renderPage(info: BrowserInfo, options: RenderOptions): Promise<PageRender> {
  let last: ExecResult | null = null
  for (const mode of HEADLESS_MODES) {
    const outcome = await withProfile((profile) =>
      runExecutable(
        [
          ...parseCommandLine(info.command),
          ...launchArgs(mode, profile, options.width ?? 1280, options.height ?? 900, options.waitMs),
          '--dump-dom',
          options.url,
        ],
        { timeoutMs: options.timeoutMs, env: hostEnv(), outputCap: 8_000_000 },
      ),
    )
    last = outcome
    if (outcome.cancelled) throw new OperationCancelled('The browser was stopped when the call was cancelled: its process group is gone and the private profile was removed. Nothing is left running.')
    if (outcome.spawnError || outcome.timedOut) throw failure(info, outcome, options.timeoutMs)
    if (outcome.code === 0 && outcome.stdout.trim().length > 0) {
      return { html: outcome.stdout, stderr: outcome.stderr, headless: mode }
    }
  }
  throw failure(info, last ?? { argv: [], code: null, stdout: '', stderr: '', timedOut: false, cancelled: false, durationMs: 0, spawnError: null }, options.timeoutMs)
}

export interface ScreenshotOptions extends RenderOptions {
  path: string
}

export async function captureScreenshot(info: BrowserInfo, options: ScreenshotOptions): Promise<{ headless: string; stderr: string }> {
  let last: ExecResult | null = null
  for (const mode of HEADLESS_MODES) {
    const outcome = await withProfile((profile) =>
      runExecutable(
        [
          ...parseCommandLine(info.command),
          ...launchArgs(mode, profile, options.width ?? 1280, options.height ?? 800, options.waitMs),
          `--screenshot=${options.path}`,
          options.url,
        ],
        { timeoutMs: options.timeoutMs, env: hostEnv(), outputCap: 2_000_000 },
      ),
    )
    last = outcome
    if (outcome.cancelled) throw new OperationCancelled('The browser was stopped when the call was cancelled: its process group is gone and the private profile was removed. Nothing is left running.')
    if (outcome.spawnError || outcome.timedOut) throw failure(info, outcome, options.timeoutMs)
    if (outcome.code === 0 && (await pathExists(options.path))) return { headless: mode, stderr: outcome.stderr }
  }
  throw failure(info, last ?? { argv: [], code: null, stdout: '', stderr: '', timedOut: false, cancelled: false, durationMs: 0, spawnError: null }, options.timeoutMs)
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  middot: '·',
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    const key = code.toLowerCase()
    if (key.startsWith('#x')) {
      const point = Number.parseInt(key.slice(2), 16)
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match
    }
    if (key.startsWith('#')) {
      const point = Number.parseInt(key.slice(1), 10)
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match
    }
    return ENTITIES[key] ?? match
  })
}

export function extractTitle(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  if (!match?.[1]) return null
  const title = decodeEntities(match[1]).replace(/\s+/g, ' ').trim()
  return title || null
}

/** The visible text of a document: scripts, styles, templates and tags removed. */
export function htmlToText(html: string): string {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|main|nav|li|tr|h[1-6]|table|blockquote|pre|form)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')

  return decodeEntities(cleaned)
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export interface PageLink {
  text: string
  href: string
}

/** Real links only: fragments, javascript:, mailto:, tel: and data: are skipped. */
export function extractLinks(html: string, baseUrl: string, limit = 100): PageLink[] {
  const links: PageLink[] = []
  const pattern = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi
  // Anchors written inside a script or a template are text, not links: an
  // inline script that injects markup was counted twice before this.
  const visible = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')

  for (const match of visible.matchAll(pattern)) {
    const raw = (match[1] ?? match[2] ?? match[3] ?? '').trim()
    if (!raw || raw.startsWith('#') || /^(javascript|mailto|tel|data|blob):/i.test(raw)) continue
    let href: string
    try {
      href = new URL(raw, baseUrl).toString()
    } catch {
      continue
    }
    if (!/^https?:/i.test(href)) continue
    const text = htmlToText(match[4] ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
    links.push({ text, href })
    if (links.length >= limit) break
  }
  return links
}

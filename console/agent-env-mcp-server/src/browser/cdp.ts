import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { Config } from '../config.js'
import { hostEnv, parseCommandLine } from '../lib/cmdline.js'
import { ensureDir, resolveInsideReal, slugify } from '../lib/fsx.js'
import { capText } from '../lib/result.js'
import {
  ariaSnapshotExpression,
  DEFAULT_ARIA_MAX_NODES,
  finalizeAriaSnapshot,
  MAX_ARIA_MAX_NODES,
  type BrowserAriaInspectResult,
  type RawAriaSnapshot,
} from './accessibility.js'
import { BROWSER_PERF_COLLECT_EXPRESSION, BROWSER_PERF_INIT_SCRIPT, type BrowserPerformanceRaw } from './diagnostics.js'
import {
  assertSafeBrowserUrlResolved,
  browserInfo,
  BrowserError,
  isHeadlessShellBinary,
} from './engine.js'
import { comparePngBuffers } from './visual-diff.js'

export interface BrowserVisualBaselineRecord {
  name: string
  slug: string
  url: string
  title: string
  width: number
  height: number
  preset: ViewportPreset
  sha256: string
  bytes: number
  elementCount: number
  elements: Array<{ selector: string; role: string; text: string; rect: ElementRect }>
  savedAt: string
}

export interface BrowserVisualDiffReport {
  baselineName: string
  baselineUrl: string
  currentUrl: string
  passed: boolean
  diffPercent: number
  thresholdPercent: number
  diffPixels: number
  totalPixels: number
  dimensionsChanged: boolean
  baselineDimensions: { width: number; height: number }
  currentDimensions: { width: number; height: number }
  layoutDrift: {
    addedElements: string[]
    removedElements: string[]
    shiftedElements: Array<{ selector: string; dx: number; dy: number; dw: number; dh: number }>
  }
  diffImagePath: string
  diffDataUrl?: string
  baselineDataUrl?: string
  currentDataUrl?: string
}

export type ViewportPreset = 'desktop' | 'wide' | 'tablet' | 'mobile' | 'custom'

export const VIEWPORT_PRESETS: Record<Exclude<ViewportPreset, 'custom'>, { width: number; height: number; mobile: boolean }> = {
  desktop: { width: 1280, height: 800, mobile: false },
  wide: { width: 1440, height: 900, mobile: false },
  tablet: { width: 820, height: 1024, mobile: true },
  mobile: { width: 391, height: 844, mobile: true },
}

export interface ElementRect {
  x: number
  y: number
  width: number
  height: number
}

export interface InteractiveElementSummary {
  ref: string
  tag: string
  role: string
  type: string | null
  text: string
  ariaLabel: string | null
  placeholder: string | null
  value: string | null
  checked: boolean | null
  disabled: boolean
  name: string | null
  id: string | null
  href: string | null
  selector: string
  rect: ElementRect
}

export interface BrowserConsoleEntry {
  id: string
  level: 'log' | 'info' | 'warn' | 'error' | 'debug'
  text: string
  source: string
  timestamp: string
}

export interface BrowserNetworkEntry {
  requestId: string
  method: string
  url: string
  resourceType: string
  status: number | null
  statusText: string | null
  mimeType: string | null
  encodedBytes: number
  durationMs: number | null
  failed: boolean
  errorText: string | null
  startedAt: string
}

export interface BrowserCookieEntry {
  name: string
  value: string
  domain: string
  path: string
  httpOnly: boolean
  secure: boolean
  sameSite: string | null
  expires: number
}

export interface BrowserSessionSummary {
  id: string
  url: string
  title: string
  width: number
  height: number
  preset: ViewportPreset
  mobile: boolean
  historyLength: number
  consoleCount: number
  errorCount: number
  networkCount: number
  failedNetworkCount: number
  createdAt: string
  lastActivityAt: string
}

export interface BrowserInspectResult {
  sessionId: string
  url: string
  title: string
  text: string
  markdown: string
  truncated: boolean
  width: number
  height: number
  preset: ViewportPreset
  scrollY: number
  scrollHeight: number
  canGoBack: boolean
  canGoForward: boolean
  consoleCount: number
  errorCount: number
  networkCount: number
  failedNetworkCount: number
  screenshotDataUrl?: string | null
  interactiveElements: InteractiveElementSummary[]
}

export type BrowserExtractMode =
  | 'markdown'
  | 'links'
  | 'tables'
  | 'forms'
  | 'metadata'
  | 'headings'
  | 'a11y_tree'
  | 'selector_text'

export interface BrowserMacroStep {
  action: 'navigate' | 'click' | 'hover' | 'type' | 'select' | 'press_key' | 'scroll' | 'wait_for' | 'extract' | 'viewport' | 'back' | 'forward' | 'reload'
  url?: string
  target?: string
  selector?: string
  ref?: string
  text?: string
  clear?: boolean
  submit?: boolean
  value?: string
  label?: string
  checked?: boolean
  key?: string
  direction?: 'up' | 'down' | 'top' | 'bottom'
  amountPx?: number
  mode?: BrowserExtractMode
  preset?: ViewportPreset
  width?: number
  height?: number
  timeoutMs?: number
  waitMs?: number
}

export interface BrowserMacroStepResult {
  index: number
  action: string
  ok: boolean
  durationMs: number
  url: string
  summary: string
  extracted?: unknown
  error?: string
}

interface PendingCdpRequest {
  resolve: (value: Record<string, unknown>) => void
  reject: (err: Error) => void
  timer: NodeJS.Timeout
}

type CdpEventListener = (params: Record<string, unknown>) => void

class CdpConnection {
  private ws: WebSocket
  private nextId = 1
  private readonly pending = new Map<number, PendingCdpRequest>()
  private readonly listeners = new Map<string, Set<CdpEventListener>>()
  private closed = false

  private constructor(ws: WebSocket) {
    this.ws = ws
    this.ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          id?: number
          method?: string
          params?: Record<string, unknown>
          result?: Record<string, unknown>
          error?: { message?: string }
        }
        if (typeof msg.id === 'number') {
          const req = this.pending.get(msg.id)
          if (req) {
            clearTimeout(req.timer)
            this.pending.delete(msg.id)
            if (msg.error) {
              req.reject(new Error(msg.error.message || 'CDP protocol error'))
            } else {
              req.resolve(msg.result ?? {})
            }
          }
        } else if (typeof msg.method === 'string') {
          const set = this.listeners.get(msg.method)
          if (set) {
            for (const fn of set) {
              try {
                fn(msg.params ?? {})
              } catch {
                // Keep event loop resilient
              }
            }
          }
        }
      } catch {
        // Ignore malformed CDP frames
      }
    })
    this.ws.addEventListener('close', () => {
      this.closed = true
      for (const req of this.pending.values()) {
        clearTimeout(req.timer)
        req.reject(new Error('The browser session connection was closed.'))
      }
      this.pending.clear()
      this.listeners.clear()
    })
  }

  static async connect(wsUrl: string, timeoutMs = 10_000): Promise<CdpConnection> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl)
      const timer = setTimeout(() => {
        ws.close()
        reject(new Error('Timed out while connecting to Chrome DevTools Protocol.'))
      }, timeoutMs)

      ws.addEventListener('open', () => {
        clearTimeout(timer)
        resolve(new CdpConnection(ws))
      })
      ws.addEventListener('error', () => {
        clearTimeout(timer)
        reject(new Error('Could not connect to the browser WebSocket.'))
      })
    })
  }

  onEvent(method: string, handler: CdpEventListener): void {
    let set = this.listeners.get(method)
    if (!set) {
      set = new Set()
      this.listeners.set(method, set)
    }
    set.add(handler)
  }

  send(method: string, params: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new Error('The browser session is already closed.'))
    }
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP command ${method} timed out after ${timeoutMs} ms.`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evalJson<T>(expression: string): Promise<T> {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    const ex = res.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined
    if (ex) {
      throw new Error(ex.exception?.description || ex.text || 'Page script execution error.')
    }
    const inner = res.result as { value?: T } | undefined
    return inner?.value as T
  }

  close(): void {
    this.closed = true
    try {
      this.ws.close()
    } catch {
      // ignore
    }
  }
}

interface LiveBrowserSession {
  id: string
  process: ChildProcess
  profileDir: string
  cdp: CdpConnection
  url: string
  title: string
  width: number
  height: number
  preset: ViewportPreset
  mobile: boolean
  consoleLogs: BrowserConsoleEntry[]
  networkLogs: BrowserNetworkEntry[]
  networkStartTimes: Map<string, number>
  historyUrls: string[]
  createdAt: string
  lastActivityAt: number
}

const MAX_DEVTOOLS_ENTRIES = 200

const KEY_DEFINITIONS: Record<string, { key: string; code: string; keyCode: number; text?: string }> = {
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  ' ': { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  Home: { key: 'Home', code: 'Home', keyCode: 36 },
  End: { key: 'End', code: 'End', keyCode: 35 },
}

function buildElementLookupExpr(target: string): string {
  const trimmed = target.trim()
  if (/^@?e\d+$/i.test(trimmed)) {
    const normalizedRef = trimmed.startsWith('@') ? trimmed.toLowerCase() : `@${trimmed.toLowerCase()}`
    return `document.querySelector('[data-mcp-ref=${JSON.stringify(normalizedRef)}]')`
  }
  return `document.querySelector(${JSON.stringify(trimmed)})`
}

async function waitForDevToolsWsUrl(proc: ChildProcess, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let stderrBuf = ''
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        reject(new BrowserError(`The browser did not start DevTools within ${timeoutMs} ms.`))
      }
    }, timeoutMs)

    const onData = (chunk: Buffer | string) => {
      stderrBuf += String(chunk)
      const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderrBuf)
      if (match && !settled) {
        settled = true
        clearTimeout(timer)
        resolve(match[1]!)
      }
    }

    proc.stderr?.on('data', onData)
    proc.once('exit', (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(new BrowserError(`The browser exited before opening the session (code ${code ?? 'null'}).`))
      }
    })
    proc.once('error', (err) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(new BrowserError(`Could not start the browser process: ${err.message}`))
      }
    })
  })
}

async function findPageTargetWs(browserWsUrl: string): Promise<string> {
  const parsed = new URL(browserWsUrl)
  const httpBase = `http://${parsed.host}`
  for (let i = 0; i < 15; i++) {
    try {
      const res = await fetch(`${httpBase}/json/list`, { signal: AbortSignal.timeout(3000) })
      if (res.ok) {
        const targets = (await res.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
        if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl
      }
    } catch {
      // retry briefly
    }
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new BrowserError('Could not find the page target in the running Chromium process.')
}

export class InteractiveBrowserManager {
  private readonly sessions = new Map<string, LiveBrowserSession>()
  private readonly gcTimer: NodeJS.Timeout

  constructor(private readonly config: Config) {
    this.gcTimer = setInterval(() => {
      void this.pruneExpired()
    }, 30_000)
    this.gcTimer.unref()
  }

  private async pruneExpired(): Promise<void> {
    const now = Date.now()
    for (const [id, session] of this.sessions.entries()) {
      if (now - session.lastActivityAt > this.config.browserSessionTtlMs) {
        await this.closeSession(id).catch(() => undefined)
      }
    }
  }

  listSessions(): BrowserSessionSummary[] {
    return [...this.sessions.values()].map((s) => ({
      id: s.id,
      url: s.url,
      title: s.title,
      width: s.width,
      height: s.height,
      preset: s.preset,
      mobile: s.mobile,
      historyLength: s.historyUrls.length,
      consoleCount: s.consoleLogs.length,
      errorCount: s.consoleLogs.filter((c) => c.level === 'error').length,
      networkCount: s.networkLogs.length,
      failedNetworkCount: s.networkLogs.filter((n) => n.failed || (n.status !== null && n.status >= 400)).length,
      createdAt: s.createdAt,
      lastActivityAt: new Date(s.lastActivityAt).toISOString(),
    }))
  }

  private wireDevToolsCapture(session: LiveBrowserSession): void {
    const pushConsole = (entry: Omit<BrowserConsoleEntry, 'id' | 'timestamp'>) => {
      session.consoleLogs.push({
        id: `c_${Date.now().toString(36)}_${randomBytes(2).toString('hex')}`,
        timestamp: new Date().toISOString(),
        ...entry,
      })
      if (session.consoleLogs.length > MAX_DEVTOOLS_ENTRIES) {
        session.consoleLogs.splice(0, session.consoleLogs.length - MAX_DEVTOOLS_ENTRIES)
      }
    }

    session.cdp.onEvent('Runtime.consoleAPICalled', (params) => {
      const rawType = String(params.type ?? 'log').toLowerCase()
      const level: BrowserConsoleEntry['level'] =
        rawType === 'error' || rawType === 'assert'
          ? 'error'
          : rawType === 'warning' || rawType === 'warn'
            ? 'warn'
            : rawType === 'info'
              ? 'info'
              : rawType === 'debug'
                ? 'debug'
                : 'log'
      const args = Array.isArray(params.args) ? (params.args as Array<{ value?: unknown; description?: string }>) : []
      const text = args
        .map((a) => (a.value !== undefined ? String(a.value) : a.description ?? ''))
        .filter(Boolean)
        .join(' ')
        .slice(0, 600)
      if (text) {
        pushConsole({ level, text, source: 'console' })
      }
    })

    session.cdp.onEvent('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined
      const msg = (details?.exception?.description || details?.text || 'Uncaught JavaScript exception').slice(0, 600)
      pushConsole({ level: 'error', text: msg, source: 'exception' })
    })

    session.cdp.onEvent('Log.entryAdded', (params) => {
      const entry = params.entry as { level?: string; text?: string; source?: string } | undefined
      if (!entry?.text) return
      const level: BrowserConsoleEntry['level'] =
        entry.level === 'error' ? 'error' : entry.level === 'warning' ? 'warn' : entry.level === 'info' ? 'info' : 'log'
      pushConsole({ level, text: entry.text.slice(0, 600), source: entry.source ?? 'browser' })
    })

    session.cdp.onEvent('Network.requestWillBeSent', (params) => {
      const requestId = String(params.requestId ?? '')
      const request = params.request as { url?: string; method?: string } | undefined
      if (!requestId || !request?.url) return
      if (request.url.startsWith('data:')) return
      session.networkStartTimes.set(requestId, Date.now())
      const existingIdx = session.networkLogs.findIndex((n) => n.requestId === requestId)
      const entry: BrowserNetworkEntry = {
        requestId,
        method: request.method ?? 'GET',
        url: request.url.slice(0, 500),
        resourceType: String(params.type ?? 'Other'),
        status: null,
        statusText: null,
        mimeType: null,
        encodedBytes: 0,
        durationMs: null,
        failed: false,
        errorText: null,
        startedAt: new Date().toISOString(),
      }
      if (existingIdx >= 0) {
        session.networkLogs[existingIdx] = entry
      } else {
        session.networkLogs.push(entry)
        if (session.networkLogs.length > MAX_DEVTOOLS_ENTRIES) {
          session.networkLogs.splice(0, session.networkLogs.length - MAX_DEVTOOLS_ENTRIES)
        }
      }
    })

    session.cdp.onEvent('Network.responseReceived', (params) => {
      const requestId = String(params.requestId ?? '')
      const response = params.response as { status?: number; statusText?: string; mimeType?: string } | undefined
      const item = session.networkLogs.find((n) => n.requestId === requestId)
      if (!item || !response) return
      item.status = typeof response.status === 'number' ? response.status : item.status
      item.statusText = typeof response.statusText === 'string' ? response.statusText : item.statusText
      item.mimeType = typeof response.mimeType === 'string' ? response.mimeType : item.mimeType
      const started = session.networkStartTimes.get(requestId)
      if (started) item.durationMs = Math.max(1, Date.now() - started)
    })

    session.cdp.onEvent('Network.loadingFinished', (params) => {
      const requestId = String(params.requestId ?? '')
      const item = session.networkLogs.find((n) => n.requestId === requestId)
      if (!item) return
      if (typeof params.encodedDataLength === 'number') {
        item.encodedBytes = Math.max(0, Math.round(params.encodedDataLength))
      }
      const started = session.networkStartTimes.get(requestId)
      if (started) {
        item.durationMs = Math.max(1, Date.now() - started)
        session.networkStartTimes.delete(requestId)
      }
    })

    session.cdp.onEvent('Network.loadingFailed', (params) => {
      const requestId = String(params.requestId ?? '')
      const item = session.networkLogs.find((n) => n.requestId === requestId)
      if (!item) return
      item.failed = true
      item.errorText = typeof params.errorText === 'string' ? params.errorText : 'Network error'
      const started = session.networkStartTimes.get(requestId)
      if (started) {
        item.durationMs = Math.max(1, Date.now() - started)
        session.networkStartTimes.delete(requestId)
      }
    })
  }

  async startSession(input: {
    url: string
    width?: number
    height?: number
    preset?: ViewportPreset
    waitMs?: number
    includeScreenshot?: boolean
  }): Promise<BrowserInspectResult> {
    await this.pruneExpired()
    if (this.sessions.size >= this.config.maxBrowserSessions) {
      throw new BrowserError(
        `Reached the limit of ${this.config.maxBrowserSessions} concurrent browser sessions. Close one of the open sessions.`,
      )
    }

    const safeUrl = await assertSafeBrowserUrlResolved(input.url)
    const info = await browserInfo(this.config.browserBin, this.config.browserTimeoutMs)
    if (!info.available) {
      throw new BrowserError(info.error ?? 'No Chromium browser is available on the host.', info.hint ?? undefined)
    }

    const preset: ViewportPreset = input.preset ?? (input.width || input.height ? 'custom' : 'desktop')
    const presetSpec = preset !== 'custom' ? VIEWPORT_PRESETS[preset] : null
    const width = Math.max(320, Math.min(input.width ?? presetSpec?.width ?? 1280, 1920))
    const height = Math.max(240, Math.min(input.height ?? presetSpec?.height ?? 800, 1200))
    const mobile = presetSpec?.mobile ?? width <= 540

    const profileDir = await mkdtemp(join(tmpdir(), 'mcp-aio-cdp-'))
    const [bin, ...prefixArgs] = parseCommandLine(info.command)
    if (!bin) throw new BrowserError('Invalid browser command.')

    const isShell = info.isHeadlessShell ?? isHeadlessShellBinary(info.command)
    const launchArgs = [
      ...prefixArgs,
      ...(isShell ? [] : ['--headless=new']),
      '--remote-debugging-port=0',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-dev-shm-usage',
      `--user-data-dir=${profileDir}`,
      `--window-size=${width},${height}`,
      'about:blank',
    ]
    if (process.platform === 'linux' && process.getuid?.() === 0) {
      launchArgs.push('--no-sandbox')
    }

    const proc = spawn(bin, launchArgs, {
      env: hostEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    try {
      const browserWs = await waitForDevToolsWsUrl(proc, Math.min(this.config.browserTimeoutMs, 15_000))
      const pageWs = await findPageTargetWs(browserWs)
      const cdp = await CdpConnection.connect(pageWs, 10_000)

      await cdp.send('Page.enable')
      await cdp.send('Runtime.enable')
      await cdp.send('Network.enable')
      await cdp.send('Log.enable').catch(() => undefined)
      // Install the performance observers before the first navigation so LCP,
      // CLS, long tasks and event timing see the whole load.
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: BROWSER_PERF_INIT_SCRIPT }).catch(() => undefined)
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile,
      })

      const id = `bs_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
      const session: LiveBrowserSession = {
        id,
        process: proc,
        profileDir,
        cdp,
        url: safeUrl,
        title: '',
        width,
        height,
        preset,
        mobile,
        consoleLogs: [],
        networkLogs: [],
        networkStartTimes: new Map(),
        historyUrls: [],
        createdAt: new Date().toISOString(),
        lastActivityAt: Date.now(),
      }
      this.wireDevToolsCapture(session)
      this.sessions.set(id, session)
      return await this.navigate(id, {
        url: safeUrl,
        waitMs: input.waitMs ?? 1000,
        includeScreenshot: input.includeScreenshot ?? false,
      })
    } catch (error) {
      proc.kill('SIGKILL')
      await rm(profileDir, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  }

  private getLiveSession(sessionId: string): LiveBrowserSession {
    const s = this.sessions.get(sessionId)
    if (!s) {
      throw new BrowserError(`Browser session "${sessionId}" does not exist or expired.`)
    }
    s.lastActivityAt = Date.now()
    return s
  }

  private async captureLiveFrameDataUrl(session: LiveBrowserSession): Promise<string | null> {
    try {
      const shot = await session.cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 78,
      })
      const b64 = typeof shot.data === 'string' ? shot.data : ''
      return b64 ? `data:image/jpeg;base64,${b64}` : null
    } catch {
      return null
    }
  }

  async navigate(
    sessionId: string,
    input: { url: string; waitMs?: number; includeScreenshot?: boolean },
  ): Promise<BrowserInspectResult> {
    const session = this.getLiveSession(sessionId)
    const safeUrl = await assertSafeBrowserUrlResolved(input.url)
    await session.cdp.send('Page.navigate', { url: safeUrl })
    const settleMs = Math.max(150, Math.min(input.waitMs ?? 1000, 15_000))
    await new Promise((r) => setTimeout(r, settleMs))
    if (session.historyUrls[session.historyUrls.length - 1] !== safeUrl) {
      session.historyUrls.push(safeUrl)
      if (session.historyUrls.length > 50) session.historyUrls.shift()
    }
    return this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
  }

  async history(
    sessionId: string,
    input: { direction: 'back' | 'forward' | 'reload'; waitMs?: number; includeScreenshot?: boolean },
  ): Promise<BrowserInspectResult> {
    const session = this.getLiveSession(sessionId)
    if (input.direction === 'reload') {
      await session.cdp.send('Page.reload', { ignoreCache: false })
    } else {
      const nav = (await session.cdp.send('Page.getNavigationHistory')) as {
        currentIndex?: number
        entries?: Array<{ id: number; url: string }>
      }
      const idx = typeof nav.currentIndex === 'number' ? nav.currentIndex : 0
      const entries = Array.isArray(nav.entries) ? nav.entries : []
      const targetIdx = input.direction === 'back' ? idx - 1 : idx + 1
      const entry = entries[targetIdx]
      if (!entry) {
        throw new BrowserError(
          input.direction === 'back'
            ? 'No previous page in the session history.'
            : 'No next page in the session history.',
        )
      }
      await session.cdp.send('Page.navigateToHistoryEntry', { entryId: entry.id })
    }
    const settleMs = Math.max(150, Math.min(input.waitMs ?? 700, 10_000))
    await new Promise((r) => setTimeout(r, settleMs))
    return this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
  }

  async setViewport(
    sessionId: string,
    input: { preset?: ViewportPreset; width?: number; height?: number; mobile?: boolean; includeScreenshot?: boolean },
  ): Promise<BrowserInspectResult> {
    const session = this.getLiveSession(sessionId)
    const preset: ViewportPreset = input.preset ?? (input.width || input.height ? 'custom' : 'desktop')
    const spec = preset !== 'custom' ? VIEWPORT_PRESETS[preset] : null
    const width = Math.max(320, Math.min(input.width ?? spec?.width ?? session.width, 1920))
    const height = Math.max(240, Math.min(input.height ?? spec?.height ?? session.height, 1200))
    const mobile = input.mobile ?? spec?.mobile ?? width <= 540

    await session.cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    })
    session.width = width
    session.height = height
    session.preset = preset
    session.mobile = mobile
    await new Promise((r) => setTimeout(r, 200))
    return this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
  }

  async click(
    sessionId: string,
    input: { selector?: string; ref?: string; target?: string; x?: number; y?: number; waitMs?: number; includeScreenshot?: boolean },
  ): Promise<BrowserInspectResult & { clicked: boolean }> {
    const session = this.getLiveSession(sessionId)
    if (typeof input.x === 'number' && typeof input.y === 'number') {
      const cx = Math.max(0, Math.min(input.x, session.width))
      const cy = Math.max(0, Math.min(input.y, session.height))
      await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy })
      await session.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 })
      await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 })
    } else {
      const lookupTarget = (input.ref || input.target || input.selector || '').trim()
      if (!lookupTarget) {
        throw new BrowserError('Provide an @e1 ref, a CSS selector, or (x, y) coordinates.')
      }
      const lookupExpr = buildElementLookupExpr(lookupTarget)
      const clicked = await session.cdp.evalJson<boolean>(`(() => {
        const el = ${lookupExpr};
        if (!el) return false;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        if (typeof el.focus === 'function') el.focus();
        if (typeof el.click === 'function') { el.click(); return true; }
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      })()`)
      if (!clicked) {
        throw new BrowserError(`No element matched: ${lookupTarget}`)
      }
    }
    const settleMs = Math.max(100, Math.min(input.waitMs ?? 500, 10_000))
    await new Promise((r) => setTimeout(r, settleMs))
    const inspected = await this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
    return { ...inspected, clicked: true }
  }

  async hover(
    sessionId: string,
    input: { selector?: string; ref?: string; target?: string; includeScreenshot?: boolean },
  ): Promise<BrowserInspectResult & { hovered: boolean }> {
    const session = this.getLiveSession(sessionId)
    const lookupTarget = (input.ref || input.target || input.selector || '').trim()
    if (!lookupTarget) throw new BrowserError('Provide an @e1 ref or CSS selector to hover.')
    const lookupExpr = buildElementLookupExpr(lookupTarget)
    const center = await session.cdp.evalJson<{ x: number; y: number } | null>(`(() => {
      const el = ${lookupExpr};
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`)
    if (!center) throw new BrowserError(`No element to hover was found: ${lookupTarget}`)
    await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: center.x, y: center.y })
    await new Promise((r) => setTimeout(r, 180))
    const inspected = await this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
    return { ...inspected, hovered: true }
  }

  async type(
    sessionId: string,
    input: {
      selector?: string
      ref?: string
      target?: string
      text: string
      clear?: boolean
      submit?: boolean
      waitMs?: number
      includeScreenshot?: boolean
    },
  ): Promise<BrowserInspectResult & { typed: boolean }> {
    const session = this.getLiveSession(sessionId)
    const lookupTarget = (input.ref || input.target || input.selector || '').trim()
    if (!lookupTarget) throw new BrowserError('Provide an @e1 ref or CSS selector of the form field.')
    const lookupExpr = buildElementLookupExpr(lookupTarget)
    const textJson = JSON.stringify(input.text)
    const clearBool = Boolean(input.clear ?? true)
    const submitBool = Boolean(input.submit ?? false)

    const typed = await session.cdp.evalJson<boolean>(`(() => {
      const el = ${lookupExpr};
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.focus();
      const nextVal = ${clearBool} ? ${textJson} : String(el.value || '') + ${textJson};
      if ('value' in el) {
        const proto = Object.getPrototypeOf(el);
        const desc = Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && desc.set) desc.set.call(el, nextVal);
        else el.value = nextVal;
      } else {
        el.textContent = nextVal;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (${submitBool} && el.form && typeof el.form.requestSubmit === 'function') {
        el.form.requestSubmit();
      }
      return true;
    })()`)
    if (!typed) {
      throw new BrowserError(`No form field was found for: ${lookupTarget}`)
    }
    const settleMs = Math.max(100, Math.min(input.waitMs ?? 350, 10_000))
    await new Promise((r) => setTimeout(r, settleMs))
    const inspected = await this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
    return { ...inspected, typed: true }
  }

  async selectOption(
    sessionId: string,
    input: {
      selector?: string
      ref?: string
      target?: string
      value?: string
      label?: string
      checked?: boolean
      waitMs?: number
      includeScreenshot?: boolean
    },
  ): Promise<BrowserInspectResult & { selected: string | boolean }> {
    const session = this.getLiveSession(sessionId)
    const lookupTarget = (input.ref || input.target || input.selector || '').trim()
    if (!lookupTarget) throw new BrowserError('Provide an @e1 ref or CSS selector for the select/checkbox field.')
    const lookupExpr = buildElementLookupExpr(lookupTarget)

    const outcome = await session.cdp.evalJson<{ ok: boolean; selected: string | boolean; error?: string }>(`(() => {
      const el = ${lookupExpr};
      if (!el) return { ok: false, selected: false, error: 'Element not found.' };
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const tag = el.tagName.toLowerCase();
      if (tag === 'select') {
        const targetVal = ${JSON.stringify(input.value ?? null)};
        const targetLabel = ${JSON.stringify(input.label ?? null)};
        const opts = Array.from(el.options || []);
        const match = opts.find((o) =>
          (targetVal !== null && o.value === targetVal) ||
          (targetLabel !== null && o.text.trim().toLowerCase() === targetLabel.trim().toLowerCase())
        );
        if (!match) return { ok: false, selected: false, error: 'No matching <option> was found.' };
        el.value = match.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, selected: match.value };
      }
      if (tag === 'input' && (el.type === 'checkbox' || el.type === 'radio')) {
        const nextChecked = ${typeof input.checked === 'boolean' ? String(input.checked) : 'undefined'};
        el.checked = nextChecked === undefined ? !el.checked : nextChecked;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, selected: Boolean(el.checked) };
      }
      return { ok: false, selected: false, error: 'The element is not a <select> list or a checkbox/radio field.' };
    })()`)

    if (!outcome.ok) {
      throw new BrowserError(outcome.error ?? `Could not select an option for: ${lookupTarget}`)
    }
    const settleMs = Math.max(80, Math.min(input.waitMs ?? 250, 8_000))
    await new Promise((r) => setTimeout(r, settleMs))
    const inspected = await this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
    return { ...inspected, selected: outcome.selected }
  }

  async pressKey(
    sessionId: string,
    input: { key: string; waitMs?: number; includeScreenshot?: boolean },
  ): Promise<BrowserInspectResult & { pressed: string }> {
    const session = this.getLiveSession(sessionId)
    const rawKey = input.key.trim()
    if (!rawKey) throw new BrowserError('Provide a key name (for example Enter, Tab, Escape, ArrowDown).')
    const def = KEY_DEFINITIONS[rawKey] ?? {
      key: rawKey,
      code: rawKey.length === 1 ? `Key${rawKey.toUpperCase()}` : rawKey,
      keyCode: rawKey.length === 1 ? rawKey.toUpperCase().charCodeAt(0) : 0,
      text: rawKey.length === 1 ? rawKey : undefined,
    }
    await session.cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.keyCode,
      nativeVirtualKeyCode: def.keyCode,
      ...(def.text ? { text: def.text } : {}),
    })
    await session.cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.keyCode,
      nativeVirtualKeyCode: def.keyCode,
    })
    const settleMs = Math.max(80, Math.min(input.waitMs ?? 300, 8_000))
    await new Promise((r) => setTimeout(r, settleMs))
    const inspected = await this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
    return { ...inspected, pressed: def.key }
  }

  async scroll(
    sessionId: string,
    input: {
      direction?: 'up' | 'down' | 'top' | 'bottom'
      amountPx?: number
      selector?: string
      ref?: string
      target?: string
      includeScreenshot?: boolean
    },
  ): Promise<BrowserInspectResult> {
    const session = this.getLiveSession(sessionId)
    const lookupTarget = (input.ref || input.target || input.selector || '').trim()
    if (lookupTarget) {
      const lookupExpr = buildElementLookupExpr(lookupTarget)
      const ok = await session.cdp.evalJson<boolean>(`(() => {
        const el = ${lookupExpr};
        if (!el) return false;
        el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
        return true;
      })()`)
      if (!ok) throw new BrowserError(`No element to scroll was found: ${lookupTarget}`)
    } else {
      const dir = input.direction ?? 'down'
      const amount = Math.max(50, Math.min(input.amountPx ?? Math.round(session.height * 0.75), 5000))
      await session.cdp.evalJson<void>(`(() => {
        if (${JSON.stringify(dir)} === 'top') window.scrollTo(0, 0);
        else if (${JSON.stringify(dir)} === 'bottom') window.scrollTo(0, document.documentElement.scrollHeight);
        else if (${JSON.stringify(dir)} === 'up') window.scrollBy(0, -${amount});
        else window.scrollBy(0, ${amount});
      })()`)
    }
    await new Promise((r) => setTimeout(r, 150))
    return this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
  }

  async waitFor(
    sessionId: string,
    input: { text?: string; selector?: string; timeoutMs?: number; includeScreenshot?: boolean },
  ): Promise<BrowserInspectResult & { matched: boolean; waitedMs: number }> {
    const session = this.getLiveSession(sessionId)
    const timeoutMs = Math.max(200, Math.min(input.timeoutMs ?? 6000, 20_000))
    const started = Date.now()
    let matched = false

    while (Date.now() - started < timeoutMs) {
      matched = await session.cdp.evalJson<boolean>(`(() => {
        const textQuery = ${JSON.stringify(input.text ?? null)};
        const selQuery = ${JSON.stringify(input.selector ?? null)};
        const textOk = !textQuery || (document.body?.innerText || '').toLowerCase().includes(textQuery.toLowerCase());
        const selOk = !selQuery || Boolean(document.querySelector(selQuery));
        return textOk && selOk;
      })()`)
      if (matched) break
      await new Promise((r) => setTimeout(r, 150))
    }

    const waitedMs = Date.now() - started
    const inspected = await this.inspect(sessionId, { includeScreenshot: input.includeScreenshot })
    if (!matched) {
      throw new BrowserError(
        `Timed out after ${timeoutMs} ms waiting for ${input.text ? `text "${input.text}"` : `selector "${input.selector}"`}.`,
      )
    }
    return { ...inspected, matched: true, waitedMs }
  }

  async extract(
    sessionId: string,
    input: { mode: BrowserExtractMode; selector?: string; maxChars?: number },
  ): Promise<{ sessionId: string; url: string; mode: BrowserExtractMode; data: unknown }> {
    const session = this.getLiveSession(sessionId)
    const maxChars = Math.min(input.maxChars ?? 16_000, this.config.maxOutputChars)
    const rootExpr = input.selector ? `document.querySelector(${JSON.stringify(input.selector)})` : 'document.body'

    const extracted = await session.cdp.evalJson<unknown>(`(() => {
      const mode = ${JSON.stringify(input.mode)};
      const root = ${rootExpr} || document.body;

      if (mode === 'metadata') {
        const metas = {};
        for (const m of Array.from(document.querySelectorAll('meta'))) {
          const k = m.getAttribute('name') || m.getAttribute('property');
          const v = m.getAttribute('content');
          if (k && v) metas[k] = v.slice(0, 400);
        }
        const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || null;
        return {
          title: document.title || '',
          url: location.href,
          lang: document.documentElement.lang || null,
          canonical,
          meta: metas,
          counts: {
            headings: document.querySelectorAll('h1,h2,h3,h4').length,
            links: document.querySelectorAll('a[href]').length,
            forms: document.querySelectorAll('form').length,
            tables: document.querySelectorAll('table').length,
            images: document.querySelectorAll('img').length,
          },
        };
      }

      if (mode === 'headings') {
        return Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6')).slice(0, 80).map((h) => ({
          level: Number(h.tagName.slice(1)),
          text: (h.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 200),
          id: h.id || null,
        }));
      }

      if (mode === 'links') {
        const seen = new Set();
        const out = [];
        for (const a of Array.from(root.querySelectorAll('a[href]'))) {
          if (out.length >= 100) break;
          const href = a.href || '';
          if (!href || href.startsWith('javascript:') || seen.has(href)) continue;
          seen.add(href);
          out.push({
            ref: a.getAttribute('data-mcp-ref') || null,
            text: (a.innerText || a.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 140) || href,
            href,
          });
        }
        return out;
      }

      if (mode === 'tables') {
        return Array.from(root.querySelectorAll('table')).slice(0, 15).map((tbl, idx) => {
          const rows = Array.from(tbl.querySelectorAll('tr')).slice(0, 50).map((tr) =>
            Array.from(tr.querySelectorAll('th,td')).map((c) => (c.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 160))
          );
          const headers = rows[0] || [];
          return { index: idx, caption: tbl.caption?.innerText?.trim() || null, headers, rows: rows.slice(1) };
        });
      }

      if (mode === 'forms') {
        return Array.from(root.querySelectorAll('form')).slice(0, 20).map((form, idx) => ({
          index: idx,
          id: form.id || null,
          action: form.action || location.href,
          method: (form.method || 'GET').toUpperCase(),
          fields: Array.from(form.querySelectorAll('input,textarea,select,button')).slice(0, 40).map((f) => ({
            ref: f.getAttribute('data-mcp-ref') || null,
            tag: f.tagName.toLowerCase(),
            type: f.getAttribute('type') || null,
            name: f.getAttribute('name') || null,
            id: f.id || null,
            placeholder: f.getAttribute('placeholder') || null,
            value: f.type === 'password' ? '***' : ('value' in f ? String(f.value || '').slice(0, 120) : null),
          })),
        }));
      }

      if (mode === 'a11y_tree') {
        const landmarks = Array.from(
          root.querySelectorAll('header,nav,main,aside,footer,section[aria-label],h1,h2,h3,a,button,input,textarea,select,[role]')
        ).slice(0, 120);
        return landmarks.map((el) => ({
          ref: el.getAttribute('data-mcp-ref') || null,
          role: el.getAttribute('role') || el.tagName.toLowerCase(),
          name: (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('name') || '')
            .replace(/\\s+/g, ' ').trim().slice(0, 140),
        }));
      }

      if (mode === 'selector_text') {
        return {
          selector: ${JSON.stringify(input.selector ?? 'body')},
          text: (root.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim(),
        };
      }

      // Default: clean structured Markdown conversion
      const walk = (node) => {
        if (!node) return '';
        if (node.nodeType === 3) return (node.textContent || '').replace(/\\s+/g, ' ');
        if (node.nodeType !== 1) return '';
        const tag = node.tagName.toLowerCase();
        if (['script', 'style', 'noscript', 'svg', 'iframe'].includes(tag)) return '';
        const style = window.getComputedStyle(node);
        if (style && (style.display === 'none' || style.visibility === 'hidden')) return '';
        const childrenText = Array.from(node.childNodes).map(walk).join('');
        const clean = childrenText.replace(/[ \\t]+/g, ' ').trim();
        if (!clean && tag !== 'br' && tag !== 'hr') return '';
        if (/^h[1-6]$/.test(tag)) return '\\n\\n' + '#'.repeat(Number(tag[1])) + ' ' + clean + '\\n\\n';
        if (tag === 'a') {
          const href = node.href || '';
          return href && !href.startsWith('javascript:') ? '[' + clean + '](' + href + ') ' : clean + ' ';
        }
        if (tag === 'li') return '\\n- ' + clean;
        if (tag === 'pre') return '\\n\\n\`\`\`\\n' + (node.innerText || '').trim() + '\\n\`\`\`\\n\\n';
        if (tag === 'code') return '\`' + clean + '\`';
        if (tag === 'blockquote') return '\\n> ' + clean + '\\n';
        if (tag === 'br') return '\\n';
        if (tag === 'hr') return '\\n---\\n';
        if (['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'tr'].includes(tag)) return '\\n' + clean + '\\n';
        return childrenText;
      };
      return walk(root).replace(/\\n{3,}/g, '\\n\\n').trim();
    })()`)

    let finalData: unknown = extracted
    if (typeof extracted === 'string') {
      finalData = capText(extracted, maxChars).text
    } else if (
      input.mode === 'selector_text' &&
      extracted &&
      typeof extracted === 'object' &&
      'text' in extracted &&
      typeof (extracted as { text?: unknown }).text === 'string'
    ) {
      const capped = capText((extracted as { text: string }).text, maxChars)
      finalData = { ...(extracted as Record<string, unknown>), text: capped.text, truncated: capped.truncated }
    }

    return {
      sessionId: session.id,
      url: session.url,
      mode: input.mode,
      data: finalData,
    }
  }

  async inspect(
    sessionId: string,
    options?: { selector?: string; maxChars?: number; includeScreenshot?: boolean },
  ): Promise<BrowserInspectResult> {
    const session = this.getLiveSession(sessionId)
    const rootExpr = options?.selector ? `document.querySelector(${JSON.stringify(options.selector)})` : 'document.body'

    const snapshot = await session.cdp.evalJson<{
      url: string
      title: string
      text: string
      markdown: string
      scrollY: number
      scrollHeight: number
      interactiveElements: InteractiveElementSummary[]
    }>(`(() => {
      const root = ${rootExpr} || document.body;
      // Clear previous refs
      for (const prev of Array.from(document.querySelectorAll('[data-mcp-ref]'))) {
        prev.removeAttribute('data-mcp-ref');
      }

      const cssPath = (el) => {
        if (el.id) return '#' + CSS.escape(el.id);
        const tag = el.tagName.toLowerCase();
        const name = el.getAttribute('name');
        if (name) return tag + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
        const parts = [];
        let cur = el;
        for (let depth = 0; cur && cur.nodeType === 1 && depth < 4; depth++) {
          let seg = cur.tagName.toLowerCase();
          if (cur.id) { parts.unshift('#' + CSS.escape(cur.id)); break; }
          const parent = cur.parentElement;
          if (parent) {
            const sameTagSiblings = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
            if (sameTagSiblings.length > 1) {
              seg += ':nth-of-type(' + (sameTagSiblings.indexOf(cur) + 1) + ')';
            }
          }
          parts.unshift(seg);
          cur = parent;
        }
        return parts.join(' > ') || tag;
      };

      const rawNodes = Array.from(
        root.querySelectorAll('a[href], button, input:not([type="hidden"]), textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [contenteditable="true"]')
      );

      const interactiveElements = [];
      let refCounter = 0;
      for (const el of rawNodes) {
        if (interactiveElements.length >= 80) break;
        const style = window.getComputedStyle(el);
        if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;

        refCounter++;
        const ref = '@e' + refCounter;
        el.setAttribute('data-mcp-ref', ref);

        const tag = el.tagName.toLowerCase();
        const type = el.getAttribute('type');
        const implicitRole =
          tag === 'a' ? 'link' :
          tag === 'button' ? 'button' :
          tag === 'select' ? 'combobox' :
          tag === 'textarea' ? 'textbox' :
          tag === 'input' ? (type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' : type === 'submit' || type === 'button' ? 'button' : 'textbox') :
          'interactive';
        const role = el.getAttribute('role') || implicitRole;
        const ariaLabel = el.getAttribute('aria-label');
        const placeholder = el.getAttribute('placeholder');
        const value = type === 'password' ? '***' : ('value' in el && typeof el.value === 'string' ? el.value.slice(0, 120) : null);
        const checked = (type === 'checkbox' || type === 'radio') ? Boolean(el.checked) : null;
        const disabled = Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true');
        const text = (el.innerText || ariaLabel || placeholder || value || el.getAttribute('title') || '')
          .replace(/\\s+/g, ' ').trim().slice(0, 120);

        interactiveElements.push({
          ref,
          tag,
          role,
          type,
          text,
          ariaLabel,
          placeholder,
          value,
          checked,
          disabled,
          name: el.getAttribute('name'),
          id: el.id || null,
          href: tag === 'a' ? (el.href || el.getAttribute('href')) : null,
          selector: cssPath(el),
          rect: {
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          },
        });
      }

      const mdLines = [];
      for (const h of Array.from(root.querySelectorAll('h1,h2,h3')).slice(0, 20)) {
        const t = (h.innerText || '').replace(/\\s+/g, ' ').trim();
        if (t) mdLines.push('#'.repeat(Number(h.tagName[1])) + ' ' + t);
      }
      const bodyText = (root.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
      const markdown = mdLines.length > 0 ? mdLines.join('\\n') + '\\n\\n' + bodyText : bodyText;

      return {
        url: location.href,
        title: document.title || '',
        text: bodyText,
        markdown,
        scrollY: Math.round(window.scrollY || 0),
        scrollHeight: Math.round(document.documentElement.scrollHeight || 0),
        interactiveElements,
      };
    })()`)

    let canGoBack = false
    let canGoForward = false
    try {
      const nav = (await session.cdp.send('Page.getNavigationHistory')) as {
        currentIndex?: number
        entries?: Array<{ id: number; url: string }>
      }
      const idx = typeof nav.currentIndex === 'number' ? nav.currentIndex : 0
      const entries = Array.isArray(nav.entries) ? nav.entries : []
      // Ignore initial about:blank at index 0
      canGoBack = idx > 1 || (idx === 1 && entries[0]?.url !== 'about:blank')
      canGoForward = idx < entries.length - 1
    } catch {
      // ignore
    }

    session.url = snapshot.url || session.url
    session.title = snapshot.title || ''
    const maxChars = Math.min(options?.maxChars ?? 8000, this.config.maxOutputChars)
    const cappedText = capText(snapshot.text || '', maxChars)
    const cappedMd = capText(snapshot.markdown || snapshot.text || '', maxChars)
    const screenshotDataUrl = options?.includeScreenshot ? await this.captureLiveFrameDataUrl(session) : undefined

    return {
      sessionId: session.id,
      url: session.url,
      title: session.title,
      text: cappedText.text,
      markdown: cappedMd.text,
      truncated: cappedText.truncated,
      width: session.width,
      height: session.height,
      preset: session.preset,
      scrollY: snapshot.scrollY ?? 0,
      scrollHeight: snapshot.scrollHeight ?? session.height,
      canGoBack,
      canGoForward,
      consoleCount: session.consoleLogs.length,
      errorCount: session.consoleLogs.filter((c) => c.level === 'error').length,
      networkCount: session.networkLogs.length,
      failedNetworkCount: session.networkLogs.filter((n) => n.failed || (n.status !== null && n.status >= 400)).length,
      ...(screenshotDataUrl !== undefined ? { screenshotDataUrl } : {}),
      interactiveElements: snapshot.interactiveElements ?? [],
    }
  }

  async inspectAria(
    sessionId: string,
    options?: { selector?: string; maxChars?: number; maxNodes?: number },
  ): Promise<BrowserAriaInspectResult> {
    const session = this.getLiveSession(sessionId)
    const maxChars = Math.min(options?.maxChars ?? 8000, this.config.maxOutputChars)
    const maxNodes = Math.max(1, Math.min(Math.floor(options?.maxNodes ?? DEFAULT_ARIA_MAX_NODES), MAX_ARIA_MAX_NODES))
    const raw = await session.cdp.evalJson<RawAriaSnapshot>(
      ariaSnapshotExpression({ selector: options?.selector, maxNodes }),
    )

    let canGoBack = false
    let canGoForward = false
    try {
      const nav = (await session.cdp.send('Page.getNavigationHistory')) as {
        currentIndex?: number
        entries?: Array<{ id: number; url: string }>
      }
      const idx = typeof nav.currentIndex === 'number' ? nav.currentIndex : 0
      const entries = Array.isArray(nav.entries) ? nav.entries : []
      canGoBack = idx > 1 || (idx === 1 && entries[0]?.url !== 'about:blank')
      canGoForward = idx < entries.length - 1
    } catch {
      // ignore
    }

    session.url = raw.url || session.url
    session.title = raw.title || ''
    return finalizeAriaSnapshot({
      raw,
      sessionId: session.id,
      width: session.width,
      height: session.height,
      preset: session.preset,
      canGoBack,
      canGoForward,
      maxChars,
      maxNodes,
    })
  }

  async getDevToolsSnapshot(
    sessionId: string,
    options?: { consoleLevel?: string; networkFilter?: string; failedOnly?: boolean; limit?: number },
  ): Promise<{
    sessionId: string
    url: string
    consoleLogs: BrowserConsoleEntry[]
    networkLogs: BrowserNetworkEntry[]
    cookies: BrowserCookieEntry[]
    historyUrls: string[]
  }> {
    const session = this.getLiveSession(sessionId)
    const limit = Math.max(1, Math.min(options?.limit ?? 100, MAX_DEVTOOLS_ENTRIES))

    let consoleLogs = [...session.consoleLogs]
    if (options?.consoleLevel && options.consoleLevel !== 'all') {
      consoleLogs = consoleLogs.filter((c) => c.level === options.consoleLevel)
    }

    let networkLogs = [...session.networkLogs]
    if (options?.failedOnly) {
      networkLogs = networkLogs.filter((n) => n.failed || (n.status !== null && n.status >= 400))
    }
    if (options?.networkFilter?.trim()) {
      const q = options.networkFilter.trim().toLowerCase()
      networkLogs = networkLogs.filter(
        (n) => n.url.toLowerCase().includes(q) || n.resourceType.toLowerCase().includes(q) || n.method.toLowerCase().includes(q),
      )
    }

    let cookies: BrowserCookieEntry[] = []
    try {
      const res = (await session.cdp.send('Network.getCookies')) as {
        cookies?: Array<{
          name?: string
          value?: string
          domain?: string
          path?: string
          httpOnly?: boolean
          secure?: boolean
          sameSite?: string
          expires?: number
        }>
      }
      cookies = (res.cookies ?? []).slice(0, 80).map((c) => ({
        name: c.name ?? '',
        value: (c.value ?? '').slice(0, 120),
        domain: c.domain ?? '',
        path: c.path ?? '/',
        httpOnly: Boolean(c.httpOnly),
        secure: Boolean(c.secure),
        sameSite: c.sameSite ?? null,
        expires: typeof c.expires === 'number' ? c.expires : -1,
      }))
    } catch {
      // ignore
    }

    return {
      sessionId: session.id,
      url: session.url,
      consoleLogs: consoleLogs.slice(-limit),
      networkLogs: networkLogs.slice(-limit),
      cookies,
      historyUrls: [...session.historyUrls],
    }
  }

  async getSessionDiagnostics(sessionId: string): Promise<{
    sessionId: string
    url: string
    title: string
    consoleLogs: BrowserConsoleEntry[]
    networkLogs: BrowserNetworkEntry[]
    historyUrls: string[]
  }> {
    const session = this.getLiveSession(sessionId)
    return {
      sessionId: session.id,
      url: session.url,
      title: session.title,
      consoleLogs: [...session.consoleLogs],
      networkLogs: [...session.networkLogs],
      historyUrls: [...session.historyUrls],
    }
  }

  async collectPerformance(sessionId: string, input: { reload?: boolean; waitMs?: number }): Promise<BrowserPerformanceRaw> {
    const session = this.getLiveSession(sessionId)
    const waitMs = Math.max(0, Math.min(Math.floor(input.waitMs ?? 800), 15_000))
    if (input.reload) {
      await session.cdp.send('Page.reload', { ignoreCache: false })
    }
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs))
    try {
      const raw = await session.cdp.evalJson<string>(BROWSER_PERF_COLLECT_EXPRESSION)
      const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
      return parsed as BrowserPerformanceRaw
    } catch (error) {
      throw new BrowserError(
        `Could not read performance metrics from the page: ${error instanceof Error ? error.message : String(error)}`,
        'Reload the page with browser_performance reload=true, or open the URL again with browser_navigate.',
      )
    }
  }

  async clearCookies(sessionId: string): Promise<{ sessionId: string; cleared: boolean }> {
    const session = this.getLiveSession(sessionId)
    await session.cdp.send('Network.clearBrowserCookies')
    return { sessionId: session.id, cleared: true }
  }

  async captureSessionScreenshot(
    sessionId: string,
    pathArg?: string,
    options?: { fullPage?: boolean; returnBase64?: boolean },
  ): Promise<{ path: string; bytes: number; dataUrl?: string }> {
    const session = this.getLiveSession(sessionId)
    const shot = await session.cdp.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: Boolean(options?.fullPage),
    })
    const b64 = typeof shot.data === 'string' ? shot.data : ''
    if (!b64) throw new BrowserError('The browser did not return PNG screenshot data.')

    let target: string
    if (pathArg) {
      if (!/\.png$/i.test(pathArg)) throw new BrowserError('The screenshot path must end in .png.')
      target = await resolveInsideReal(this.config.workspaceDir, pathArg)
    } else {
      const host = new URL(session.url).hostname || 'session'
      target = join(this.config.browserDir, 'screenshots', `${slugify(host)}-${Date.now()}.png`)
    }
    await ensureDir(dirname(target))
    const buf = Buffer.from(b64, 'base64')
    await writeFile(target, buf)
    return {
      path: target,
      bytes: buf.byteLength,
      ...(options?.returnBase64 ? { dataUrl: `data:image/png;base64,${b64}` } : {}),
    }
  }

  async runMacro(
    sessionId: string,
    steps: BrowserMacroStep[],
    options?: { includeScreenshot?: boolean; stopOnError?: boolean },
  ): Promise<{
    sessionId: string
    ok: boolean
    totalDurationMs: number
    steps: BrowserMacroStepResult[]
    finalSnapshot: BrowserInspectResult
  }> {
    this.getLiveSession(sessionId)
    const stopOnError = options?.stopOnError ?? true
    const cappedSteps = steps.slice(0, 20)
    const results: BrowserMacroStepResult[] = []
    const totalStart = Date.now()
    let allOk = true

    for (let i = 0; i < cappedSteps.length; i++) {
      const step = cappedSteps[i]!
      const stepStart = Date.now()
      try {
        let summary = ''
        let extracted: unknown
        if (step.action === 'navigate') {
          if (!step.url) throw new BrowserError('The navigate step requires the url parameter.')
          const r = await this.navigate(sessionId, { url: step.url, waitMs: step.waitMs })
          summary = `Opened ${r.url} (${r.interactiveElements.length} elements)`
        } else if (step.action === 'click') {
          const r = await this.click(sessionId, { target: step.target ?? step.ref ?? step.selector, waitMs: step.waitMs })
          summary = `Clicked ${step.target ?? step.ref ?? step.selector} -> ${r.url}`
        } else if (step.action === 'hover') {
          await this.hover(sessionId, { target: step.target ?? step.ref ?? step.selector })
          summary = `Hovered over ${step.target ?? step.ref ?? step.selector}`
        } else if (step.action === 'type') {
          await this.type(sessionId, {
            target: step.target ?? step.ref ?? step.selector,
            text: step.text ?? '',
            clear: step.clear,
            submit: step.submit,
            waitMs: step.waitMs,
          })
          summary = `Typed text into ${step.target ?? step.ref ?? step.selector}`
        } else if (step.action === 'select') {
          const r = await this.selectOption(sessionId, {
            target: step.target ?? step.ref ?? step.selector,
            value: step.value,
            label: step.label,
            checked: step.checked,
            waitMs: step.waitMs,
          })
          summary = `Selected option: ${String(r.selected)}`
        } else if (step.action === 'press_key') {
          const r = await this.pressKey(sessionId, { key: step.key ?? 'Enter', waitMs: step.waitMs })
          summary = `Pressed key ${r.pressed}`
        } else if (step.action === 'scroll') {
          const r = await this.scroll(sessionId, {
            direction: step.direction,
            amountPx: step.amountPx,
            target: step.target ?? step.ref ?? step.selector,
          })
          summary = `Scrolled page (scrollY=${r.scrollY}px)`
        } else if (step.action === 'wait_for') {
          const r = await this.waitFor(sessionId, {
            text: step.text,
            selector: step.selector ?? step.target,
            timeoutMs: step.timeoutMs,
          })
          summary = `Condition met in ${r.waitedMs} ms`
        } else if (step.action === 'extract') {
          const r = await this.extract(sessionId, {
            mode: step.mode ?? 'markdown',
            selector: step.selector ?? step.target,
          })
          extracted = r.data
          summary = `Extracted data (mode: ${r.mode})`
        } else if (step.action === 'viewport') {
          const r = await this.setViewport(sessionId, {
            preset: step.preset,
            width: step.width,
            height: step.height,
          })
          summary = `Set viewport ${r.width}x${r.height} (${r.preset})`
        } else if (step.action === 'back' || step.action === 'forward' || step.action === 'reload') {
          const r = await this.history(sessionId, { direction: step.action, waitMs: step.waitMs })
          summary = `History: ${step.action} -> ${r.url}`
        }
        const live = this.getLiveSession(sessionId)
        results.push({
          index: i + 1,
          action: step.action,
          ok: true,
          durationMs: Math.max(1, Date.now() - stepStart),
          url: live.url,
          summary,
          ...(extracted !== undefined ? { extracted } : {}),
        })
      } catch (err) {
        allOk = false
        const live = this.sessions.get(sessionId)
        results.push({
          index: i + 1,
          action: step.action,
          ok: false,
          durationMs: Math.max(1, Date.now() - stepStart),
          url: live?.url ?? '',
          summary: `Step ${step.action} error`,
          error: err instanceof Error ? err.message : String(err),
        })
        if (stopOnError) break
      }
    }

    const finalSnapshot = await this.inspect(sessionId, { includeScreenshot: options?.includeScreenshot ?? true })
    return {
      sessionId,
      ok: allOk,
      totalDurationMs: Math.max(1, Date.now() - totalStart),
      steps: results,
      finalSnapshot,
    }
  }

  private baselinesDir(): string {
    return join(this.config.browserDir, 'baselines')
  }

  async listVisualBaselines(): Promise<Array<Omit<BrowserVisualBaselineRecord, 'elements'>>> {
    const dir = this.baselinesDir()
    try {
      const files = await readdir(dir)
      const out: Array<Omit<BrowserVisualBaselineRecord, 'elements'>> = []
      for (const f of files) {
        if (!f.endsWith('.json')) continue
        try {
          const raw = await readFile(join(dir, f), 'utf8')
          const parsed = JSON.parse(raw) as BrowserVisualBaselineRecord
          if (parsed && parsed.slug && parsed.name) {
            const { elements: _ignored, ...summary } = parsed
            out.push(summary)
          }
        } catch {
          // ignore malformed metadata
        }
      }
      return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    } catch {
      return []
    }
  }

  async saveVisualBaseline(
    sessionId: string,
    input: { name: string },
  ): Promise<Omit<BrowserVisualBaselineRecord, 'elements'> & { previewDataUrl: string }> {
    const session = this.getLiveSession(sessionId)
    const cleanName = input.name.trim().slice(0, 80)
    if (!cleanName) throw new BrowserError('Provide a visual baseline name.')
    const slug = slugify(cleanName)
    if (!slug) throw new BrowserError('Invalid visual baseline name.')

    const [inspected, shot] = await Promise.all([
      this.inspect(sessionId, { maxChars: 1000, includeScreenshot: false }),
      session.cdp.send('Page.captureScreenshot', { format: 'png' }),
    ])
    const b64 = typeof shot.data === 'string' ? shot.data : ''
    if (!b64) throw new BrowserError('The browser did not return a PNG image for the baseline.')

    const pngBuf = Buffer.from(b64, 'base64')
    const sha256 = createHash('sha256').update(pngBuf).digest('hex')
    const dir = this.baselinesDir()
    await ensureDir(dir)

    const record: BrowserVisualBaselineRecord = {
      name: cleanName,
      slug,
      url: inspected.url,
      title: inspected.title,
      width: session.width,
      height: session.height,
      preset: session.preset,
      sha256,
      bytes: pngBuf.byteLength,
      elementCount: inspected.interactiveElements.length,
      elements: inspected.interactiveElements.map((e) => ({
        selector: e.selector,
        role: e.role,
        text: e.text,
        rect: e.rect,
      })),
      savedAt: new Date().toISOString(),
    }

    await Promise.all([
      writeFile(join(dir, `${slug}.png`), pngBuf),
      writeFile(join(dir, `${slug}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8'),
    ])

    const { elements: _elements, ...summary } = record
    return {
      ...summary,
      previewDataUrl: `data:image/png;base64,${b64}`,
    }
  }

  async diffAgainstBaseline(
    sessionId: string,
    input: { name: string; maxDiffPercent?: number; pixelTolerance?: number; includeImages?: boolean },
  ): Promise<BrowserVisualDiffReport> {
    const session = this.getLiveSession(sessionId)
    const slug = slugify(input.name.trim())
    if (!slug) throw new BrowserError('Provide a visual baseline name to compare.')

    const dir = this.baselinesDir()
    let baselineMeta: BrowserVisualBaselineRecord
    let baselinePng: Buffer
    try {
      const [metaRaw, pngRaw] = await Promise.all([
        readFile(join(dir, `${slug}.json`), 'utf8'),
        readFile(join(dir, `${slug}.png`)),
      ])
      baselineMeta = JSON.parse(metaRaw) as BrowserVisualBaselineRecord
      baselinePng = pngRaw
    } catch {
    throw new BrowserError(`Visual baseline "${input.name}" was not found. Save the baseline first.`)
    }

    const [currentInspect, currentShot] = await Promise.all([
      this.inspect(sessionId, { maxChars: 1000, includeScreenshot: false }),
      session.cdp.send('Page.captureScreenshot', { format: 'png' }),
    ])
    const b64 = typeof currentShot.data === 'string' ? currentShot.data : ''
    if (!b64) throw new BrowserError('The browser did not return the current PNG screenshot.')
    const currentPng = Buffer.from(b64, 'base64')

    const pixelDiff = comparePngBuffers(baselinePng, currentPng, {
      maxDiffPercent: input.maxDiffPercent ?? 1.5,
      pixelTolerance: input.pixelTolerance ?? 18,
    })

    // Compute structural DOM geometry drift
    const baseMap = new Map(baselineMeta.elements.map((e) => [e.selector, e]))
    const currMap = new Map(currentInspect.interactiveElements.map((e) => [e.selector, e]))
    const addedElements: string[] = []
    const removedElements: string[] = []
    const shiftedElements: Array<{ selector: string; dx: number; dy: number; dw: number; dh: number }> = []

    for (const [sel, currEl] of currMap.entries()) {
      const prev = baseMap.get(sel)
      if (!prev) {
        addedElements.push(sel)
      } else {
        const dx = currEl.rect.x - prev.rect.x
        const dy = currEl.rect.y - prev.rect.y
        const dw = currEl.rect.width - prev.rect.width
        const dh = currEl.rect.height - prev.rect.height
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4 || Math.abs(dw) > 4 || Math.abs(dh) > 4) {
          shiftedElements.push({ selector: sel, dx, dy, dw, dh })
        }
      }
    }
    for (const sel of baseMap.keys()) {
      if (!currMap.has(sel)) removedElements.push(sel)
    }

    const diffsDir = join(this.config.browserDir, 'diffs')
    await ensureDir(diffsDir)
    const diffImagePath = join(diffsDir, `${slug}-${Date.now()}.png`)
    await writeFile(diffImagePath, pixelDiff.diffPngBuffer)

    const includeImages = input.includeImages !== false
    return {
      baselineName: baselineMeta.name,
      baselineUrl: baselineMeta.url,
      currentUrl: currentInspect.url,
      passed: pixelDiff.passed,
      diffPercent: pixelDiff.diffPercent,
      thresholdPercent: pixelDiff.thresholdPercent,
      diffPixels: pixelDiff.diffPixels,
      totalPixels: pixelDiff.totalPixels,
      dimensionsChanged: pixelDiff.dimensionsChanged,
      baselineDimensions: pixelDiff.baselineDimensions,
      currentDimensions: pixelDiff.currentDimensions,
      layoutDrift: {
        addedElements: addedElements.slice(0, 30),
        removedElements: removedElements.slice(0, 30),
        shiftedElements: shiftedElements.slice(0, 30),
      },
      diffImagePath,
      ...(includeImages
        ? {
            diffDataUrl: `data:image/png;base64,${pixelDiff.diffPngBuffer.toString('base64')}`,
            baselineDataUrl: `data:image/png;base64,${baselinePng.toString('base64')}`,
            currentDataUrl: `data:image/png;base64,${b64}`,
          }
        : {}),
    }
  }

  async deleteVisualBaseline(name: string): Promise<{ deleted: boolean; slug: string }> {
    const slug = slugify(name.trim())
    if (!slug) return { deleted: false, slug: '' }
    const dir = this.baselinesDir()
    try {
      await rm(join(dir, `${slug}.json`), { force: true })
      await rm(join(dir, `${slug}.png`), { force: true })
      return { deleted: true, slug }
    } catch {
      return { deleted: false, slug }
    }
  }

  async closeSession(sessionId: string): Promise<{ closed: boolean; sessionId: string }> {
    const session = this.sessions.get(sessionId)
    if (!session) return { closed: false, sessionId }
    this.sessions.delete(sessionId)
    session.cdp.close()
    try {
      session.process.kill('SIGTERM')
    } catch {
      // ignore
    }
    await rm(session.profileDir, { recursive: true, force: true }).catch(() => undefined)
    return { closed: true, sessionId }
  }

  async closeAll(): Promise<void> {
    clearInterval(this.gcTimer)
    for (const id of [...this.sessions.keys()]) {
      await this.closeSession(id).catch(() => undefined)
    }
  }
}

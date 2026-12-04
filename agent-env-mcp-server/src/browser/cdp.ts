import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { Config } from '../config.js'
import { hostEnv, parseCommandLine } from '../lib/cmdline.js'
import { ensureDir, resolveInside, slugify } from '../lib/fsx.js'
import { capText } from '../lib/result.js'
import { browserInfo, BrowserError, normalizeUrl } from './engine.js'

export interface InteractiveElementSummary {
  tag: string
  type: string | null
  text: string
  name: string | null
  id: string | null
  href: string | null
  selector: string
}

export interface BrowserSessionSummary {
  id: string
  url: string
  title: string
  width: number
  height: number
  createdAt: string
  lastActivityAt: string
}

export interface BrowserInspectResult {
  sessionId: string
  url: string
  title: string
  text: string
  truncated: boolean
  interactiveElements: InteractiveElementSummary[]
}

interface PendingCdpRequest {
  resolve: (value: Record<string, unknown>) => void
  reject: (err: Error) => void
  timer: NodeJS.Timeout
}

class CdpConnection {
  private ws: WebSocket
  private nextId = 1
  private readonly pending = new Map<number, PendingCdpRequest>()
  private closed = false

  private constructor(ws: WebSocket) {
    this.ws = ws
    this.ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          id?: number
          result?: Record<string, unknown>
          error?: { message?: string }
        }
        if (typeof msg.id === 'number') {
          const req = this.pending.get(msg.id)
          if (req) {
            clearTimeout(req.timer)
            this.pending.delete(msg.id)
            if (msg.error) {
              req.reject(new Error(msg.error.message || 'Błąd protokołu CDP'))
            } else {
              req.resolve(msg.result ?? {})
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
        req.reject(new Error('Połączenie z sesją przeglądarki zostało zamknięte.'))
      }
      this.pending.clear()
    })
  }

  static async connect(wsUrl: string, timeoutMs = 10_000): Promise<CdpConnection> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl)
      const timer = setTimeout(() => {
        ws.close()
        reject(new Error('Przekroczono czas nawiązywania połączenia z Chrome DevTools Protocol.'))
      }, timeoutMs)

      ws.addEventListener('open', () => {
        clearTimeout(timer)
        resolve(new CdpConnection(ws))
      })
      ws.addEventListener('error', () => {
        clearTimeout(timer)
        reject(new Error('Nie udało się połączyć z gniazdem WebSocket przeglądarki.'))
      })
    })
  }

  send(method: string, params: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new Error('Sesja przeglądarki jest już zamknięta.'))
    }
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Polecenie CDP ${method} przekroczyło limit czasu (${timeoutMs} ms).`))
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
      throw new Error(ex.exception?.description || ex.text || 'Błąd wykonania skryptu w stronie.')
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
  createdAt: string
  lastActivityAt: number
}

function assertSafeInteractiveUrl(raw: string): string {
  const normalized = normalizeUrl(raw)
  const parsed = new URL(normalized)
  const host = parsed.hostname.toLowerCase()
  if (host === '169.254.169.254' || host === 'metadata.google.internal' || host.startsWith('169.254.')) {
    throw new BrowserError('Dostęp przeglądarki do adresów metadanych chmurowych jest zablokowany.')
  }
  return normalized
}

async function waitForDevToolsWsUrl(proc: ChildProcess, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let stderrBuf = ''
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        reject(new BrowserError(`Przeglądarka nie uruchomiła protokołu DevTools w ciągu ${timeoutMs} ms.`))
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
        reject(new BrowserError(`Przeglądarka zakończyła działanie przed otwarciem sesji (kod ${code ?? 'null'}).`))
      }
    })
    proc.once('error', (err) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(new BrowserError(`Nie można uruchomić procesu przeglądarki: ${err.message}`))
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
  throw new BrowserError('Nie udało się odnaleźć karty strony w uruchomionym procesie Chromium.')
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
      createdAt: s.createdAt,
      lastActivityAt: new Date(s.lastActivityAt).toISOString(),
    }))
  }

  async startSession(input: { url: string; width?: number; height?: number; waitMs?: number }): Promise<BrowserInspectResult> {
    await this.pruneExpired()
    if (this.sessions.size >= this.config.maxBrowserSessions) {
      throw new BrowserError(
        `Osiągnięto limit ${this.config.maxBrowserSessions} jednoczesnych sesji przeglądarki. Zamknij jedną z otwartych sesji.`,
      )
    }

    const safeUrl = assertSafeInteractiveUrl(input.url)
    const info = await browserInfo(this.config.browserBin, this.config.browserTimeoutMs)
    if (!info.available) {
      throw new BrowserError(info.error ?? 'Brak dostępnej przeglądarki Chromium na hoście.', info.hint ?? undefined)
    }

    const width = Math.max(320, Math.min(input.width ?? 1280, 1920))
    const height = Math.max(240, Math.min(input.height ?? 800, 1200))
    const profileDir = await mkdtemp(join(tmpdir(), 'mcp-aio-cdp-'))

    const [bin, ...prefixArgs] = parseCommandLine(info.command)
    if (!bin) throw new BrowserError('Nieprawidłowa komenda przeglądarki.')

    const launchArgs = [
      ...prefixArgs,
      '--headless=new',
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
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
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
        createdAt: new Date().toISOString(),
        lastActivityAt: Date.now(),
      }
      this.sessions.set(id, session)
      return await this.navigate(id, { url: safeUrl, waitMs: input.waitMs ?? 1200 })
    } catch (error) {
      proc.kill('SIGKILL')
      await rm(profileDir, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  }

  private getLiveSession(sessionId: string): LiveBrowserSession {
    const s = this.sessions.get(sessionId)
    if (!s) {
      throw new BrowserError(`Sesja przeglądarki "${sessionId}" nie istnieje lub wygasła.`)
    }
    s.lastActivityAt = Date.now()
    return s
  }

  async navigate(sessionId: string, input: { url: string; waitMs?: number }): Promise<BrowserInspectResult> {
    const session = this.getLiveSession(sessionId)
    const safeUrl = assertSafeInteractiveUrl(input.url)
    await session.cdp.send('Page.navigate', { url: safeUrl })
    const settleMs = Math.max(150, Math.min(input.waitMs ?? 1200, 15_000))
    await new Promise((r) => setTimeout(r, settleMs))
    return this.inspect(sessionId)
  }

  async click(sessionId: string, input: { selector: string; waitMs?: number }): Promise<BrowserInspectResult & { clicked: boolean }> {
    const session = this.getLiveSession(sessionId)
    const selJson = JSON.stringify(input.selector)
    const clicked = await session.cdp.evalJson<boolean>(`(() => {
      const el = document.querySelector(${selJson});
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      if (typeof el.click === 'function') { el.click(); return true; }
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      return true;
    })()`)
    if (!clicked) {
      throw new BrowserError(`Nie znaleziono elementu pasującego do selektora: ${input.selector}`)
    }
    const settleMs = Math.max(100, Math.min(input.waitMs ?? 600, 10_000))
    await new Promise((r) => setTimeout(r, settleMs))
    const inspected = await this.inspect(sessionId)
    return { ...inspected, clicked: true }
  }

  async type(
    sessionId: string,
    input: { selector: string; text: string; clear?: boolean; submit?: boolean; waitMs?: number },
  ): Promise<BrowserInspectResult & { typed: boolean }> {
    const session = this.getLiveSession(sessionId)
    const selJson = JSON.stringify(input.selector)
    const textJson = JSON.stringify(input.text)
    const clearBool = Boolean(input.clear ?? true)
    const submitBool = Boolean(input.submit ?? false)

    const typed = await session.cdp.evalJson<boolean>(`(() => {
      const el = document.querySelector(${selJson});
      if (!el) return false;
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
      throw new BrowserError(`Nie znaleziono pola formularza dla selektora: ${input.selector}`)
    }
    const settleMs = Math.max(100, Math.min(input.waitMs ?? 400, 10_000))
    await new Promise((r) => setTimeout(r, settleMs))
    const inspected = await this.inspect(sessionId)
    return { ...inspected, typed: true }
  }

  async inspect(sessionId: string, options?: { selector?: string; maxChars?: number }): Promise<BrowserInspectResult> {
    const session = this.getLiveSession(sessionId)
    const rootExpr = options?.selector ? `document.querySelector(${JSON.stringify(options.selector)})` : 'document.body'
    const snapshot = await session.cdp.evalJson<{
      url: string
      title: string
      text: string
      interactiveElements: InteractiveElementSummary[]
    }>(`(() => {
      const root = ${rootExpr} || document.body;
      const nodes = Array.from(root.querySelectorAll('a, button, input, textarea, select, [role="button"]')).slice(0, 60);
      const interactiveElements = nodes.map((el, idx) => {
        const tag = el.tagName.toLowerCase();
        const id = el.id || null;
        const name = el.getAttribute('name');
        const type = el.getAttribute('type');
        const href = tag === 'a' ? el.getAttribute('href') : null;
        const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.value || '').replace(/\\s+/g, ' ').trim().slice(0, 100);
        let selector = tag;
        if (id) selector = '#' + CSS.escape(id);
        else if (name) selector = tag + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
        else selector = tag + ':nth-of-type(' + (idx + 1) + ')';
        return { tag, type, text, name, id, href, selector };
      });
      return {
        url: location.href,
        title: document.title || '',
        text: (root.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim(),
        interactiveElements,
      };
    })()`)

    session.url = snapshot.url || session.url
    session.title = snapshot.title || ''
    const capped = capText(snapshot.text || '', Math.min(options?.maxChars ?? 8000, this.config.maxOutputChars))
    return {
      sessionId: session.id,
      url: session.url,
      title: session.title,
      text: capped.text,
      truncated: capped.truncated,
      interactiveElements: snapshot.interactiveElements ?? [],
    }
  }

  async captureSessionScreenshot(sessionId: string, pathArg?: string): Promise<{ path: string; bytes: number }> {
    const session = this.getLiveSession(sessionId)
    const shot = await session.cdp.send('Page.captureScreenshot', { format: 'png' })
    const b64 = typeof shot.data === 'string' ? shot.data : ''
    if (!b64) throw new BrowserError('Przeglądarka nie zwróciła danych zrzutu ekranu PNG.')

    let target: string
    if (pathArg) {
      if (!/\.png$/i.test(pathArg)) throw new BrowserError('Ścieżka zrzutu ekranu musi kończyć się na .png.')
      target = resolveInside(this.config.workspaceDir, pathArg)
    } else {
      const host = new URL(session.url).hostname || 'session'
      target = join(this.config.browserDir, 'screenshots', `${slugify(host)}-${Date.now()}.png`)
    }
    await ensureDir(dirname(target))
    const buf = Buffer.from(b64, 'base64')
    await writeFile(target, buf)
    return { path: target, bytes: buf.byteLength }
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

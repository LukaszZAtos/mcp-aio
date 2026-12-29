import { stat } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { BrowserMacroStep, InteractiveBrowserManager } from '../browser/cdp.js'
import {
  analyzeBrowserPerformance,
  buildBrowserNetworkPage,
  redactBrowserText,
  redactBrowserUrl,
} from '../browser/diagnostics.js'
import {
  assertSafeBrowserUrlResolved,
  browserInfo,
  BrowserError,
  captureScreenshot,
  extractLinks,
  extractTitle,
  htmlToMarkdown,
  htmlToText,
  renderPage,
} from '../browser/engine.js'
import type { Config } from '../config.js'
import { ensureDir, PathError, resolveInsideReal, slugify } from '../lib/fsx.js'
import { fetchGuarded } from '../lib/ssrf.js'
import { capText, describeError, fail, okJson, withResultLimit, type ToolTextResult } from '../lib/result.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'
import type { ArtifactSpillStore } from '../store/artifacts.js'

interface HttpProbe {
  status: number | null
  contentType: string | null
  finalUrl: string | null
  error: string | null
}

const platformFetch = globalThis.fetch

export async function probeHttp(url: string): Promise<HttpProbe> {
  try {
    const target = await assertSafeBrowserUrlResolved(url)
    // Tests replace globalThis.fetch; production uses the pinned, SSRF-guarded
    // transport that validates every redirect hop and enforces DNS pinning.
    if (globalThis.fetch === platformFetch) {
      const result = await fetchGuarded(target, {
        method: 'GET',
        headers: { 'user-agent': 'agent-env/browser_open' },
        timeoutMs: 10_000,
        maxRedirects: 5,
        discardBody: true,
      })
      return {
        status: result.response.status,
        contentType: result.headers['content-type'] ?? null,
        finalUrl: result.finalUrl,
        error: null,
      }
    }
    const signal = AbortSignal.timeout(10_000)
    let current = target
    for (let hop = 0; hop <= 5; hop++) {
      const response = await fetch(current, {
        redirect: 'manual',
        headers: { 'user-agent': 'agent-env/browser_open' },
        signal,
      })
      await response.body?.cancel()
      const location = response.headers.get('location')
      if (!location || ![301, 302, 303, 307, 308].includes(response.status)) {
        return { status: response.status, contentType: response.headers.get('content-type'), finalUrl: current, error: null }
      }
      current = await assertSafeBrowserUrlResolved(new URL(location, current).href)
    }
    throw new Error('HTTP probe exceeded five redirects')
  } catch (error) {
    return { status: null, contentType: null, finalUrl: null, error: describeError(error) }
  }
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
}

function handleBrowserErr(error: unknown) {
  if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
  return fail(describeError(error))
}

const macroStepSchema = z.object({
  action: z.enum([
    'navigate',
    'click',
    'hover',
    'type',
    'select',
    'press_key',
    'scroll',
    'wait_for',
    'extract',
    'viewport',
    'back',
    'forward',
    'reload',
  ]),
  url: z.string().max(2000).optional(),
  target: z.string().max(400).optional().describe('Element ref (@e1) or CSS selector'),
  selector: z.string().max(400).optional(),
  ref: z.string().max(32).optional(),
  text: z.string().max(4000).optional(),
  clear: z.boolean().optional(),
  submit: z.boolean().optional(),
  value: z.string().max(400).optional(),
  label: z.string().max(400).optional(),
  checked: z.boolean().optional(),
  key: z.string().max(40).optional(),
  direction: z.enum(['up', 'down', 'top', 'bottom']).optional(),
  amountPx: z.number().int().min(50).max(5000).optional(),
  mode: z.enum(['markdown', 'links', 'tables', 'forms', 'metadata', 'headings', 'a11y_tree', 'selector_text']).optional(),
  preset: z.enum(['desktop', 'wide', 'tablet', 'mobile', 'custom']).optional(),
  width: z.number().int().min(320).max(1920).optional(),
  height: z.number().int().min(240).max(1200).optional(),
  timeoutMs: z.number().int().min(200).max(20_000).optional(),
  waitMs: z.number().int().min(50).max(15_000).optional(),
})

export interface BrowserDiagnosticsDeps {
  artifacts?: ArtifactSpillStore
  context?: { sessionId: string; agent: string; ownerId?: string | null }
}

async function resolveBrowserSession(
  sessions: InteractiveBrowserManager | undefined,
  requested?: string,
): Promise<{ id: string } | { error: ToolTextResult }> {
  if (!sessions) {
    return {
      error: fail(
        'No browser session is attached.',
        'Start one with browser_session_start first, then pass its sessionId (or omit sessionId when exactly one session is open).',
      ),
    }
  }
  const trimmed = requested?.trim()
  if (trimmed) return { id: trimmed }
  const open = await sessions.listSessions()
  if (open.length === 0) {
    return {
      error: fail(
        'No browser session is attached.',
        'Start one with browser_session_start({ url: "https://..." }), then call this tool again.',
      ),
    }
  }
  if (open.length === 1) return { id: open[0]!.id }
  return {
    error: fail(
      `More than one browser session is open (${open.length}).`,
      'Pass sessionId from browser_sessions_list to choose the page.',
    ),
  }
}

export function registerBrowserTools(
  server: McpServer,
  config: Config,
  sessions?: InteractiveBrowserManager,
  deps?: BrowserDiagnosticsDeps,
): void {
  server.registerTool(
    'browser_open',
    {
      title: 'Open a page in a headless browser',
      description: 'Load a web page in a real headless browser and return what it renders: title, visible text, links and HTTP status.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000).describe('Page to open (http/https)'),
        wait_ms: z.number().int().min(0).max(30_000).default(1500).describe('Time the page gets to settle'),
        max_chars: z.number().int().min(500).max(100_000).default(8000).describe('Cap on the returned text'),
        include_html: z.boolean().default(false).describe('Also return the rendered HTML'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      let url: string
      try {
        url = await assertSafeBrowserUrlResolved(args.url)
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }

      const info = await browserInfo(config.browserBin, config.browserTimeoutMs)
      if (!info.available) return fail(info.error ?? 'No browser is available.', info.hint ?? undefined)

      try {
        const [probe, rendered] = await Promise.all([
          probeHttp(url),
          renderPage(info, { url, waitMs: args.wait_ms, timeoutMs: config.browserTimeoutMs }),
        ])
        const text = htmlToText(rendered.html)
        const links = extractLinks(rendered.html, probe.finalUrl ?? url, 40)

        return withResultLimit(
          okJson({
            url,
            final_url: probe.finalUrl ?? url,
            status: probe.status,
            content_type: probe.contentType,
            title: extractTitle(rendered.html),
            text,
            text_chars: text.length,
            truncated: false,
            links,
            ...(probe.error ? { http_error: probe.error } : {}),
            ...(args.include_html ? { html: rendered.html } : {}),
            browser: { command: info.command, version: info.version, headless: rendered.headless },
          }),
          args.max_chars,
        )
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_screenshot',
    {
      title: 'Screenshot a page',
      description: 'Render a web page and save a PNG screenshot.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000).describe('Page to capture (http/https)'),
        path: z.string().min(1).max(500).optional().describe('PNG path, relative to the workspace'),
        width: z.number().int().min(320).max(3840).default(1280).describe('Viewport width'),
        height: z.number().int().min(240).max(2160).default(800).describe('Viewport height'),
        wait_ms: z.number().int().min(0).max(30_000).default(1500).describe('Time the page gets to settle'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      let url: string
      try {
        url = await assertSafeBrowserUrlResolved(args.url)
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }

      let target: string
      try {
        if (args.path) {
          if (!/\.png$/i.test(args.path)) {
            return fail('A screenshot path must end in .png.', 'Chrome picks the image format from the file extension; write "shot.png".')
          }
          target = await resolveInsideReal(config.workspaceDir, args.path)
        } else {
          const host = new URL(url).hostname || 'page'
          target = join(config.browserDir, 'screenshots', `${slugify(host)}-${stamp()}.png`)
        }
      } catch (error) {
        if (error instanceof PathError) return fail(error.message)
        return fail(describeError(error))
      }

      const info = await browserInfo(config.browserBin, config.browserTimeoutMs)
      if (!info.available) return fail(info.error ?? 'No browser is available.', info.hint ?? undefined)

      try {
        await ensureDir(dirname(target))
        const shot = await captureScreenshot(info, {
          url,
          path: target,
          width: args.width,
          height: args.height,
          waitMs: args.wait_ms,
          timeoutMs: config.browserTimeoutMs,
        })
        const file = await stat(target)
        const inWorkspace = relative(config.workspaceDir, target)

        return okJson({
          url,
          path: target,
          ...(inWorkspace && !inWorkspace.startsWith('..') ? { workspace_path: inWorkspace.split('\\').join('/') } : {}),
          width: args.width,
          height: args.height,
          bytes: file.size,
          browser: { command: info.command, version: info.version, headless: shot.headless },
        })
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error), 'Check that the folder is writable and the URL answers.')
      }
    },
  )

  server.registerTool(
    'browser_performance',
    {
      title: 'Measure page performance and Core Web Vitals',
      description:
        'Measure Core Web Vitals (LCP, INP, CLS, TTFB), render-blocking resources, largest elements and long tasks on the attached page and return actionable fixes. Use browser_network for requests and console messages; use browser_inspect for page text. Returns metrics, ratings, insights and the raw trace artifact id. Side effects: read-only on the attached browser session.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(80).optional().describe('Browser session ID; optional when exactly one session is open'),
        reload: z.boolean().default(false).describe('Reload the page before measuring so observers capture the full load'),
        waitMs: z.number().int().min(0).max(15_000).default(800).describe('Settle time after reload or before collecting, in ms'),
        detail: z.enum(['compact', 'full']).default('compact').describe('compact returns top 5 lists; full returns top 10'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const resolved = await resolveBrowserSession(sessions, args.sessionId)
      if ('error' in resolved) return resolved.error
      if (!sessions) {
        return fail('No browser session is attached.', 'Start one with browser_session_start first.')
      }
      try {
        const raw = await sessions.collectPerformance(resolved.id, { reload: args.reload, waitMs: args.waitMs })
        const report = analyzeBrowserPerformance(raw, { detail: args.detail })
        const rawJson = redactBrowserText(JSON.stringify(raw, null, 2))
        let rawTrace: Record<string, unknown>
        if (deps?.artifacts) {
          try {
            const stored = await deps.artifacts.spill({
              tool: 'browser_performance',
              sessionId: deps.context?.sessionId ?? resolved.id,
              agent: deps.context?.agent ?? 'browser',
              ownerId: deps.context?.ownerId ?? null,
              argsPreview: JSON.stringify({ sessionId: resolved.id, reload: args.reload, waitMs: args.waitMs }),
              content: rawJson,
              inlineCharsReturned: 0,
              previewHeadChars: 600,
              previewTailChars: 200,
            })
            const artifact = stored.artifact
            rawTrace = {
              saved: true,
              artifact_id: artifact.id,
              resource_uri: `agentenv://artifacts/${artifact.id}`,
              bytes: artifact.totalBytes,
              lines: artifact.totalLines,
              sha256: artifact.sha256,
              read_with: `artifact_read({ artifactId: "${artifact.id}", offsetLine: 1, limitLines: 120 })`,
            }
          } catch (error) {
            rawTrace = { saved: false, reason: describeError(error) }
          }
        } else {
          rawTrace = { saved: false, reason: 'The artifact store is not attached.' }
        }
        return withResultLimit(
          okJson({
            sessionId: resolved.id,
            ...report,
            raw_trace: rawTrace,
          }),
          config.maxOutputChars,
        )
      } catch (error) {
        if (error instanceof BrowserError) {
          const hint = error.hint ?? 'Start a fresh session with browser_session_start and try again.'
          return fail(error.message, hint)
        }
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_network',
    {
      title: 'List network requests and console messages of a browser session',
      description:
        'List network requests (method, URL, status, size, duration, failures) or console messages from the attached browser session, with filtering and cursor pagination. Use browser_performance for Core Web Vitals; use browser_inspect for page text. Returns one page of redacted rows with counts and the next cursor. Side effects: read-only on the attached browser session.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(80).optional().describe('Browser session ID; optional when exactly one session is open'),
        kind: z.enum(['requests', 'console']).default('requests').describe('Return requests or console messages'),
        filter: z.string().max(200).optional().describe('Case-insensitive text filter on URL, method, type, status or message'),
        level: z.enum(['all', 'log', 'info', 'warn', 'error', 'debug']).default('all').describe('Console level filter'),
        failedOnly: z.boolean().default(false).describe('Keep only failed requests and HTTP 4xx/5xx responses'),
        cursor: cursorField,
        limit: z.number().int().min(1).max(200).optional().describe('Rows per page, default 50, max 200'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const resolved = await resolveBrowserSession(sessions, args.sessionId)
      if ('error' in resolved) return resolved.error
      if (!sessions) {
        return fail('No browser session is attached.', 'Start one with browser_session_start first.')
      }
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, limit: args.limit },
          { defaultLimit: 50, maxLimit: 200 },
        )
        if (pageArgs.error) return pageArgs.error
        const logs = await sessions.getSessionDiagnostics(resolved.id)
        const page = buildBrowserNetworkPage({
          kind: args.kind,
          requests: logs.networkLogs,
          console: logs.consoleLogs,
          filter: args.filter,
          level: args.level,
          failedOnly: args.failedOnly,
          limit: pageArgs.window.limit,
          offset: pageArgs.window.offset,
        })
        return withResultLimit(
          okJson({
            sessionId: resolved.id,
            url: redactBrowserUrl(logs.url),
            title: redactBrowserText(logs.title),
            history: logs.historyUrls.slice(-10).map(redactBrowserUrl),
            ...page,
          }),
          config.maxOutputChars,
        )
      } catch (error) {
        if (error instanceof BrowserError) {
          const hint = error.hint ?? 'Start a fresh session with browser_session_start and try again.'
          return fail(error.message, hint)
        }
        return fail(describeError(error))
      }
    },
  )

  if (!sessions) return

  server.registerTool(
    'browser_sessions_list',
    {
      title: 'List active interactive CDP browser sessions',
      description: 'Return all open interactive browser sessions (session ID, current URL, title, viewport, last activity).',
      inputSchema: z.object({
        detail: detailField,
        cursor: cursorField,
        limit: limitField,
        offset: offsetField,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 20, maxLimit: 200 },
        )
        if (pageArgs.error) return pageArgs.error
        const detail = resolveDetail(args.detail)
        const info = await browserInfo(config.browserBin, config.browserTimeoutMs)
        const page = paginateItems(await sessions.listSessions(), pageArgs.window)
        const rows =
          detail === 'full'
            ? page.items
            : page.items.map((s) => ({ id: s.id, title: s.title, url: s.url }))
        return okJson({
          browserAvailable: info.available,
          browserVersion: info.version,
          browserHint: info.available ? null : info.hint,
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          sessions: rows,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_session_start',
    {
      title: 'Start a persistent interactive headless browser session',
      description: 'Launch an isolated headless Chromium session via Chrome DevTools Protocol, navigate to a URL, and return visible text and interactive DOM selectors.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000).describe('Initial http:// or https:// URL'),
        width: z.number().int().min(320).max(1920).default(1280),
        height: z.number().int().min(240).max(1200).default(800),
        waitMs: z.number().int().min(150).max(15_000).default(1200),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(await sessions.startSession(args))
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_navigate',
    {
      title: 'Navigate an active browser session to a URL',
      description: 'Load a new URL inside an existing interactive browser session and return updated text and interactive elements.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(80),
        url: z.string().min(1).max(2000),
        waitMs: z.number().int().min(150).max(15_000).default(1200),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(await sessions.navigate(args.sessionId, { url: args.url, waitMs: args.waitMs }))
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_click',
    {
      title: 'Click an element in an interactive browser session',
      description: 'Click a DOM element matching a CSS selector inside an active interactive browser session and return the updated DOM state.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(80),
        selector: z.string().min(1).max(400).describe('CSS selector (e.g. from browser_inspect)'),
        waitMs: z.number().int().min(100).max(10_000).default(600),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(await sessions.click(args.sessionId, { selector: args.selector, waitMs: args.waitMs }))
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_type',
    {
      title: 'Type text into a form input in an interactive browser session',
      description: 'Fill a form input or textarea matching a CSS selector and optionally submit its form.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(80),
        selector: z.string().min(1).max(400),
        text: z.string().max(4000),
        clear: z.boolean().default(true).describe('Replace existing field value before typing'),
        submit: z.boolean().default(false).describe('Submit enclosing form after typing'),
        waitMs: z.number().int().min(100).max(10_000).default(400),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(await sessions.type(args.sessionId, args))
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_inspect',
    {
      title: 'Inspect DOM text, Markdown, or the accessibility tree with @eN refs',
      description:
        'Read current URL, page title, Markdown, visible text, scroll metrics, and interactive DOM elements with stable @e1..@eN refs and viewport bounding boxes. Set mode: "aria" for a bounded accessibility tree with role, name, state and a stable @eN ref for each actionable node; pick aria when you need structured element refs without a vision model and do not need the raw visible text. Keep the default text mode when you need the raw visible text or Markdown. Aria mode honors maxNodes and maxChars and states any truncation in a note; returned @eN refs work with browser_click, browser_type and browser_select.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(80),
        selector: z.string().max(400).optional().describe('Optional CSS container selector'),
        mode: z.enum(['text', 'aria']).default('text').describe('text keeps the current visible text, Markdown and interactive elements; aria returns the accessibility tree with role, name, state and @eN refs for actionable nodes'),
        maxNodes: z.number().int().min(1).max(400).default(200).describe('Maximum accessibility nodes returned in aria mode; a truncation note appears when the cap is hit'),
        maxChars: z.number().int().min(500).max(50_000).default(8000).describe('Cap on text and Markdown in text mode, or on the serialized response in aria mode'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.mode === 'aria') {
          return okJson(
            await sessions.inspectAria(args.sessionId, {
              selector: args.selector,
              maxChars: args.maxChars,
              maxNodes: args.maxNodes,
            }),
          )
        }
        return okJson(await sessions.inspect(args.sessionId, { selector: args.selector, maxChars: args.maxChars }))
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_session_close',
    {
      title: 'Close an interactive browser session',
      description: 'Terminate an open interactive browser session and delete its temporary profile directory.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        return okJson(await sessions.closeSession(args.sessionId))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
  if (process.env.AGENT_ENV_EXTENDED_BROWSER === '1') {
    server.registerTool(
      'browser_history',
      {
        title: 'Navigate browser history (back, forward, reload)',
        description: 'Go back, forward, or reload the current page in an active Chromium CDP session.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          direction: z.enum(['back', 'forward', 'reload']),
          waitMs: z.number().int().min(100).max(10_000).default(600),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      },
      async (args) => {
        try {
          return okJson(await sessions.history(args.sessionId, { direction: args.direction, waitMs: args.waitMs }))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_click',
      {
        title: 'Click an element or coordinate in a browser session',
        description: 'Click an element by @eN Accessibility Ref, CSS selector, or viewport (x, y) coordinates.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          selector: z.string().min(1).max(400).optional().describe('Element ref (e.g. @e1) or CSS selector'),
          ref: z.string().min(1).max(32).optional().describe('Element ref from browser_inspect (e.g. @e3)'),
          x: z.number().min(0).max(3840).optional().describe('Optional viewport X coordinate'),
          y: z.number().min(0).max(2160).optional().describe('Optional viewport Y coordinate'),
          waitMs: z.number().int().min(100).max(10_000).default(500),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      },
      async (args) => {
        try {
          return okJson(
            await sessions.click(args.sessionId, {
              ref: args.ref,
              selector: args.selector,
              x: args.x,
              y: args.y,
              waitMs: args.waitMs,
            }),
          )
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_hover',
      {
        title: 'Hover mouse pointer over an element',
        description: 'Move the real Chromium mouse cursor onto an element by @eN ref or CSS selector to reveal hover menus/tooltips.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          target: z.string().min(1).max(400).describe('Element ref (@e1) or CSS selector'),
        }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          return okJson(await sessions.hover(args.sessionId, { target: args.target }))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_type',
      {
        title: 'Type text into a form input in an interactive browser session',
        description: 'Fill a form input or textarea by @eN ref or CSS selector and optionally submit its enclosing form.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          selector: z.string().min(1).max(400).optional().describe('Element ref (@e2) or CSS selector'),
          ref: z.string().min(1).max(32).optional().describe('Element ref from browser_inspect (e.g. @e2)'),
          text: z.string().max(4000),
          clear: z.boolean().default(true).describe('Replace existing field value before typing'),
          submit: z.boolean().default(false).describe('Submit enclosing form after typing'),
          waitMs: z.number().int().min(100).max(10_000).default(350),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      },
      async (args) => {
        try {
          return okJson(await sessions.type(args.sessionId, args))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_select',
      {
        title: 'Select dropdown option or toggle checkbox/radio',
        description: 'Choose an option in a <select> dropdown (by value or visible label) or toggle a checkbox/radio button.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          target: z.string().min(1).max(400).describe('Element ref (@e4) or CSS selector'),
          value: z.string().max(400).optional(),
          label: z.string().max(400).optional(),
          checked: z.boolean().optional(),
          waitMs: z.number().int().min(80).max(8_000).default(250),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      async (args) => {
        try {
          return okJson(await sessions.selectOption(args.sessionId, args))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_press_key',
      {
        title: 'Press a keyboard key in a browser session',
        description: 'Send a real keyboard keyDown/keyUp event via CDP (e.g. Enter, Escape, Tab, ArrowDown, PageDown, Backspace).',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          key: z.string().min(1).max(40).describe('Key name (Enter, Escape, Tab, ArrowDown, PageDown, Space, etc.)'),
          waitMs: z.number().int().min(80).max(8_000).default(300),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      async (args) => {
        try {
          return okJson(await sessions.pressKey(args.sessionId, args))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_scroll',
      {
        title: 'Scroll the page or scroll an element into view',
        description: 'Scroll up, down, top, bottom, or bring a specific @eN element / CSS selector into view.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          direction: z.enum(['up', 'down', 'top', 'bottom']).default('down'),
          amountPx: z.number().int().min(50).max(5000).optional(),
          target: z.string().max(400).optional().describe('Optional @eN ref or CSS selector to scroll into view'),
        }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      async (args) => {
        try {
          return okJson(await sessions.scroll(args.sessionId, args))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_wait_for',
      {
        title: 'Wait for text or a DOM selector to appear',
        description: 'Poll the live page DOM until specific visible text and/or a CSS selector appears.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          text: z.string().max(400).optional(),
          selector: z.string().max(400).optional(),
          timeoutMs: z.number().int().min(200).max(20_000).default(6000),
        }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        if (!args.text && !args.selector) {
          return fail('Provide at least "text" or "selector" to wait for.')
        }
        try {
          return okJson(await sessions.waitFor(args.sessionId, args))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_viewport',
      {
        title: 'Switch browser viewport size or device preset',
        description: 'Emulate Desktop (1280x800), Wide (1440x900), Tablet (820x1024), Mobile (390x844), or custom dimensions.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          preset: z.enum(['desktop', 'wide', 'tablet', 'mobile', 'custom']).optional(),
          width: z.number().int().min(320).max(1920).optional(),
          height: z.number().int().min(240).max(1200).optional(),
          mobile: z.boolean().optional(),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          return okJson(await sessions.setViewport(args.sessionId, args))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_inspect',
      {
        title: 'Inspect DOM text, Markdown, or the accessibility tree with @eN refs',
        description:
          'Read current URL, page title, Markdown, visible text, scroll metrics, and interactive DOM elements with stable @e1..@eN refs and viewport bounding boxes. Set mode: "aria" for a bounded accessibility tree with role, name, state and a stable @eN ref for each actionable node; pick aria when you need structured element refs without a vision model and do not need the raw visible text. Keep the default text mode when you need the raw visible text or Markdown. Aria mode honors maxNodes and maxChars and states any truncation in a note; returned @eN refs work with browser_click, browser_type and browser_select.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          selector: z.string().max(400).optional().describe('Optional CSS container selector'),
          mode: z.enum(['text', 'aria']).default('text').describe('text keeps the current visible text, Markdown and interactive elements; aria returns the accessibility tree with role, name, state and @eN refs for actionable nodes'),
          maxNodes: z.number().int().min(1).max(400).default(200).describe('Maximum accessibility nodes returned in aria mode; a truncation note appears when the cap is hit'),
          maxChars: z.number().int().min(500).max(50_000).default(8000).describe('Cap on text and Markdown in text mode, or on the serialized response in aria mode'),
        }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          if (args.mode === 'aria') {
            return okJson(
              await sessions.inspectAria(args.sessionId, {
                selector: args.selector,
                maxChars: args.maxChars,
                maxNodes: args.maxNodes,
              }),
            )
          }
          return okJson(await sessions.inspect(args.sessionId, { selector: args.selector, maxChars: args.maxChars }))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_extract',
      {
        title: 'Extract structured data from an active browser page',
        description:
          'Extract clean Markdown, Links, HTML Tables, Forms, OpenGraph Metadata, Headings outline, Accessibility Tree, or CSS selector text.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          mode: z.enum(['markdown', 'links', 'tables', 'forms', 'metadata', 'headings', 'a11y_tree', 'selector_text']).default('markdown'),
          selector: z.string().max(400).optional(),
          maxChars: z.number().int().min(500).max(50_000).default(16_000),
        }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          return okJson(await sessions.extract(args.sessionId, args))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_devtools_logs',
      {
        title: 'Read Chromium Console logs, Network waterfall, and Cookies',
        description:
          'Inspect live console messages/errors, HTTP network requests (status, latency, bytes, failures), session cookies, and navigation history.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          consoleLevel: z.enum(['all', 'log', 'info', 'warn', 'error', 'debug']).default('all'),
          networkFilter: z.string().max(200).optional(),
          failedOnly: z.boolean().default(false),
          limit: z.number().int().min(1).max(200).default(80),
          clearCookies: z.boolean().default(false).describe('Optionally clear all session cookies before returning snapshot'),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          if (args.clearCookies) {
            await sessions.clearCookies(args.sessionId)
          }
          return okJson(
            await sessions.getDevToolsSnapshot(args.sessionId, {
              consoleLevel: args.consoleLevel,
              networkFilter: args.networkFilter,
              failedOnly: args.failedOnly,
              limit: args.limit,
            }),
          )
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_macro_run',
      {
        title: 'Run a multi-step browser automation workflow atomically',
        description:
          'Execute up to 20 deterministic browser steps (navigate, wait_for, type, select, click, press_key, scroll, viewport, extract) in a single MCP call with per-step timing.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          steps: z.array(macroStepSchema).min(1).max(20),
          stopOnError: z.boolean().default(true),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      },
      async (args) => {
        try {
          return okJson(
            await sessions.runMacro(args.sessionId, args.steps as BrowserMacroStep[], {
              includeScreenshot: false,
              stopOnError: args.stopOnError,
            }),
          )
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_visual_baseline',
      {
        title: 'Save, list, or delete named visual regression baselines',
        description:
          'Capture and store a full-resolution PNG + DOM layout geometry baseline for the active Chromium session, list all saved baselines, or delete an obsolete baseline.',
        inputSchema: z.object({
          action: z.enum(['save', 'list', 'delete']).default('save'),
          sessionId: z.string().min(1).max(80).optional().describe('Required when action="save"'),
          name: z.string().min(1).max(80).optional().describe('Baseline name (e.g. homepage-desktop). Required for save/delete'),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          if (args.action === 'list') {
            const baselines = await sessions.listVisualBaselines()
            return okJson({ count: baselines.length, baselines })
          }
          if (args.action === 'delete') {
            if (!args.name?.trim()) return fail('Provide the baseline name to delete.')
            return okJson(await sessions.deleteVisualBaseline(args.name.trim()))
          }
          if (!args.sessionId?.trim()) return fail('Provide sessionId when saving a baseline.')
          if (!args.name?.trim()) return fail('Provide the baseline name.')
          return okJson(await sessions.saveVisualBaseline(args.sessionId.trim(), { name: args.name.trim() }))
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )

    server.registerTool(
      'browser_visual_diff',
      {
        title: 'Compare current browser viewport against a saved visual baseline',
        description:
          'Run pixel-by-pixel RGBA visual regression diffing and structural DOM geometry drift detection against a named baseline, emitting diffPercent, layoutDrift, and a crimson-highlighted diff PNG.',
        inputSchema: z.object({
          sessionId: z.string().min(1).max(80),
          name: z.string().min(1).max(80).describe('Saved baseline name to compare against'),
          maxDiffPercent: z.number().min(0).max(100).default(1.0).describe('Maximum allowed pixel difference percentage before failing'),
          pixelTolerance: z.number().int().min(0).max(128).default(14).describe('Per-channel RGBA anti-aliasing tolerance (0-128)'),
          includeImages: z.boolean().default(false).describe('Include base64 data URLs for baseline, current, and highlighted diff PNGs'),
        }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          return okJson(
            await sessions.diffAgainstBaseline(args.sessionId, {
              name: args.name,
              maxDiffPercent: args.maxDiffPercent,
              pixelTolerance: args.pixelTolerance,
              includeImages: args.includeImages,
            }),
          )
        } catch (error) {
          return handleBrowserErr(error)
        }
      },
    )
  }

}


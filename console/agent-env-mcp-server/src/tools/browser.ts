import { stat } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { InteractiveBrowserManager } from '../browser/cdp.js'
import {
  browserInfo,
  BrowserError,
  captureScreenshot,
  extractLinks,
  extractTitle,
  htmlToText,
  normalizeUrl,
  renderPage,
} from '../browser/engine.js'
import type { Config } from '../config.js'
import { ensureDir, PathError, resolveInside, slugify } from '../lib/fsx.js'
import { capText, describeError, fail, okJson } from '../lib/result.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'

interface HttpProbe {
  status: number | null
  contentType: string | null
  finalUrl: string | null
  error: string | null
}

async function probeHttp(url: string): Promise<HttpProbe> {
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': 'agent-env/browser_open' },
      signal: AbortSignal.timeout(10_000),
    })
    await response.body?.cancel()
    return { status: response.status, contentType: response.headers.get('content-type'), finalUrl: response.url, error: null }
  } catch (error) {
    return { status: null, contentType: null, finalUrl: null, error: describeError(error) }
  }
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
}

export function registerBrowserTools(server: McpServer, config: Config, sessions?: InteractiveBrowserManager): void {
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
        url = normalizeUrl(args.url)
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }

      const info = await browserInfo(config.browserBin, config.browserTimeoutMs)
      if (!info.available) return fail(info.error ?? 'No browser is available.', info.hint ?? undefined)

      try {
        const probe = await probeHttp(url)
        const rendered = await renderPage(info, {
          url,
          waitMs: args.wait_ms,
          timeoutMs: config.browserTimeoutMs,
        })
        const text = capText(htmlToText(rendered.html), args.max_chars)
        const links = extractLinks(rendered.html, probe.finalUrl ?? url, 40)

        return okJson({
          url,
          final_url: probe.finalUrl ?? url,
          status: probe.status,
          content_type: probe.contentType,
          title: extractTitle(rendered.html),
          text: text.text,
          text_chars: text.originalChars,
          truncated: text.truncated,
          links,
          ...(probe.error ? { http_error: probe.error } : {}),
          ...(args.include_html
            ? { html: capText(rendered.html, Math.min(config.maxOutputChars, 50_000)).text }
            : {}),
          browser: { command: info.command, version: info.version, headless: rendered.headless },
        })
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
        url = normalizeUrl(args.url)
      } catch (error) {
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }

      const info = await browserInfo(config.browserBin, config.browserTimeoutMs)
      if (!info.available) return fail(info.error ?? 'No browser is available.', info.hint ?? undefined)

      let target: string
      try {
        if (args.path) {
          if (!/\.png$/i.test(args.path)) {
            return fail('A screenshot path must end in .png.', 'Chrome picks the image format from the file extension; write "shot.png".')
          }
          target = resolveInside(config.workspaceDir, args.path)
        } else {
          const host = new URL(url).hostname || 'page'
          target = join(config.browserDir, 'screenshots', `${slugify(host)}-${stamp()}.png`)
        }
      } catch (error) {
        if (error instanceof PathError) return fail(error.message)
        return fail(describeError(error))
      }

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
        const page = paginateItems(sessions.listSessions(), pageArgs.window)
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
      title: 'Inspect DOM text and interactive elements of a browser session',
      description: 'Read current URL, page title, visible text, and clickable/editable DOM selectors from an active browser session.',
      inputSchema: z.object({
        sessionId: z.string().min(1).max(80),
        selector: z.string().max(400).optional().describe('Optional CSS container selector'),
        maxChars: z.number().int().min(500).max(50_000).default(8000),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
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
}


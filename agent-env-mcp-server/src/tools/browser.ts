import { stat } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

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
import { ensureDir, PathError, resolveInsideReal, slugify } from '../lib/fsx.js'
import { abortableSignal, OperationCancelled } from '../lib/request.js'
import { capText, describeError, fail, okJson } from '../lib/result.js'

interface HttpProbe {
  status: number | null
  contentType: string | null
  finalUrl: string | null
  error: string | null
}

/**
 * The HTTP status and the final URL come from a plain request; the document
 * itself comes from the browser, which is the part a fetch cannot do (client
 * rendering, redirects inside scripts, assets).
 */
async function probeHttp(url: string): Promise<HttpProbe> {
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': 'agent-env/browser_open' },
      signal: abortableSignal(10_000),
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

export function registerBrowserTools(server: McpServer, config: Config): void {
  server.registerTool(
    'browser_open',
    {
      title: 'Open a page in a headless browser',
      description: `Load a web page in a real headless browser and return what it renders: title, visible text, links and the HTTP status. This is how you check an app you built, read a site that needs JavaScript, or confirm a URL answers.

Args:
  - url (string): http:// or https:// address. A bare host becomes http://.
  - wait_ms (number): how long the page may settle before the snapshot, default 1500, max 30000.
  - max_chars (number): cap on the returned text, default 8000, max 100000.
  - include_html (boolean): also return the rendered HTML (capped), default false. Useful when the text alone is not enough to debug a layout.

Returns: JSON {url, status, content_type, title, text, text_chars, truncated, links: [{text, href}], browser: {command, version}}.

Engine: a Chromium-family browser (Chrome, Chromium, Edge, Brave) found on PATH, or the command in AGENT_ENV_BROWSER. Nothing to install on the Node side. When none is found the error names the install command and the variable to set.

Limits: it loads the page once and reads it; there is no click, typing or session. Pages behind a login show the login page.`,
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
        if (error instanceof OperationCancelled) return okJson({ cancelled: true, url, hint: error.hint })
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'browser_screenshot',
    {
      title: 'Screenshot a page',
      description: `Render a web page and save a PNG screenshot. Use it to see a layout, capture a bug, or put a picture of the running app next to a report.

Args:
  - url (string): http:// or https:// address. A bare host becomes http://.
  - path (string): where to write the PNG, relative to the workspace, default browser/screenshots/<host>-<time>.png inside AGENT_ENV_HOME. Must end in .png.
  - width (number): viewport width, default 1280, max 3840.
  - height (number): viewport height, default 800, max 2160.
  - wait_ms (number): how long the page may settle first, default 1500, max 30000.

Returns: JSON {url, path, workspace_path?, width, height, bytes, browser: {command, version}}.

Errors: no browser (install it or set AGENT_ENV_BROWSER), a path outside the workspace, a page that never finishes loading.`,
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
          target = await resolveInsideReal(config.workspaceDir, args.path)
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
        if (error instanceof OperationCancelled) return okJson({ cancelled: true, url, path: target, hint: error.hint })
        if (error instanceof BrowserError) return fail(error.message, error.hint ?? undefined)
        return fail(describeError(error), 'Check that the folder is writable and the URL answers.')
      }
    },
  )
}

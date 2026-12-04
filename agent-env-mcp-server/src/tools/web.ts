import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { extractLinks, extractTitle, htmlToText, normalizeUrl } from '../browser/engine.js'
import type { Config } from '../config.js'
import { capText, describeError, fail, okJson } from '../lib/result.js'

export function registerWebTools(server: McpServer, config: Config): void {
  server.registerTool(
    'web_fetch',
    {
      title: 'Fetch and extract readable text from a web page',
      description: 'Download an HTTP/HTTPS URL and extract title, readable text, and links.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000),
        maxChars: z.number().int().min(500).max(100_000).optional().default(12_000),
        includeLinks: z.boolean().optional().default(true),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const url = normalizeUrl(args.url)
        const response = await fetch(url, {
          redirect: 'follow',
          headers: { 'user-agent': `${config.name}/${config.version} web_fetch` },
          signal: AbortSignal.timeout(config.fetchTimeoutMs),
        })
        const contentType = response.headers.get('content-type') ?? ''
        const buf = await response.arrayBuffer()
        const limited = Buffer.from(buf).subarray(0, config.webMaxBytes).toString('utf8')
        const isHtml = contentType.includes('html') || /<html[\s>]/i.test(limited)
        const textSource = isHtml ? htmlToText(limited) : limited
        const capped = capText(textSource, args.maxChars)

        return okJson({
          ok: response.ok,
          status: response.status,
          url,
          finalUrl: response.url,
          contentType,
          title: isHtml ? extractTitle(limited) : null,
          text: capped.text,
          truncated: capped.truncated,
          links: isHtml && args.includeLinks ? extractLinks(limited, response.url, 40) : [],
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { extractLinks, extractTitle, htmlToText, normalizeUrl } from '../browser/engine.js'
import type { Config } from '../config.js'
import { describeError, fail, failCode, okJson, withResultLimit } from '../lib/result.js'
import { fetchGuarded, ResponseTooLargeError, SsrfBlockedError } from '../lib/ssrf.js'
import { runWithSsrfLocalTest } from '../lib/ssrf-test-hook.js'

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
        const fetchPage = () => fetchGuarded(
          url,
          {
            headers: { 'user-agent': `${config.name}/${config.version} web_fetch` },
            timeoutMs: config.fetchTimeoutMs,
          },
        )
        const { response, finalUrl, headers, body } = config.ssrfAllowLocal
          ? await runWithSsrfLocalTest(fetchPage)
          : await fetchPage()
        const contentType = headers['content-type'] ?? ''
        const limited = body.subarray(0, config.webMaxBytes).toString('utf8')
        const isHtml = contentType.includes('html') || /<html[\s>]/i.test(limited)
        const textSource = isHtml ? htmlToText(limited) : limited

        return withResultLimit(
          okJson({
            ok: response.ok,
            status: response.status,
            url,
            finalUrl,
            contentType,
            title: isHtml ? extractTitle(limited) : null,
            text: textSource,
            truncated: false,
            links: isHtml && args.includeLinks ? extractLinks(limited, finalUrl, 40) : [],
          }),
          args.maxChars,
        )
      } catch (error) {
        if (error instanceof SsrfBlockedError) {
          return failCode(
            'SSRF_BLOCKED',
            error.message,
            'Use a public http(s) URL. Private, loopback and link-local targets are blocked; set AGENT_ENV_SSRF_ALLOW_LOCAL=1 only for local tests.',
          )
        }
        if (error instanceof ResponseTooLargeError) {
          return failCode(
            'RESPONSE_TOO_LARGE',
            error.message,
            'The response body is capped at 5 MiB (5,242,880 bytes) while streaming. Fetch a smaller resource, or use range/pagination when the server supports it.',
          )
        }
        return fail(describeError(error))
      }
    },
  )
}

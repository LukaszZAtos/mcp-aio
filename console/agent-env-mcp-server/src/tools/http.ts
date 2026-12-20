import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, failCode, okJson, withResultLimit } from '../lib/result.js'
import { fetchGuarded, ResponseTooLargeError, SsrfBlockedError } from '../lib/ssrf.js'
import { runWithSsrfLocalTest } from '../lib/ssrf-test-hook.js'
import type { SecretStore } from '../store/secrets.js'

export function registerHttpTools(server: McpServer, secrets: SecretStore, config: Config): void {
  server.registerTool(
    'http_request',
    {
      title: 'Perform an HTTP API request',
      description: 'Send an HTTP request with optional {{secret:name}} placeholder substitution in URL, headers, or body. Secret values are automatically scrubbed from outputs.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000),
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']).optional().default('GET'),
        headers: z.record(z.string(), z.string()).optional(),
        body: z.string().max(200_000).optional(),
        timeoutMs: z.number().int().min(500).max(120_000).optional(),
        includeHeaders: z
          .boolean()
          .optional()
          .describe('Return response headers even on a successful response with a body'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const usedSecrets: string[] = []
      try {
        const resolvedUrl = await secrets.resolvePlaceholders(args.url)
        usedSecrets.push(...resolvedUrl.usedSecrets)

        let parsedUrl: URL
        try {
          parsedUrl = new URL(resolvedUrl.resolved)
        } catch {
          return failCode('SSRF_BLOCKED', 'SSRF_BLOCKED: the URL is not valid.', 'Provide a full http:// or https:// URL with a public host.')
        }
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          return failCode('SSRF_BLOCKED', 'SSRF_BLOCKED: only http:// and https:// URLs are supported.', 'Use an http:// or https:// URL.')
        }

        const resolvedHeaders: Record<string, string> = {}
        for (const [k, v] of Object.entries(args.headers ?? {})) {
          const r = await secrets.resolvePlaceholders(v)
          usedSecrets.push(...r.usedSecrets)
          resolvedHeaders[k] = r.resolved
        }

        let resolvedBody: string | undefined
        if (args.body !== undefined) {
          const r = await secrets.resolvePlaceholders(args.body)
          usedSecrets.push(...r.usedSecrets)
          resolvedBody = r.resolved
        }

        const started = Date.now()
        const sendRequest = () => fetchGuarded(
          parsedUrl.toString(),
          {
            method: args.method,
            headers: resolvedHeaders,
            body: resolvedBody,
            timeoutMs: args.timeoutMs ?? config.fetchTimeoutMs,
          },
        )
        const { response, finalUrl, headers: responseHeaders, body } = config.ssrfAllowLocal
          ? await runWithSsrfLocalTest(sendRequest)
          : await sendRequest()
        const rawText = body.toString('utf8')
        // R369: successful responses with a body usually need only the body and
        // status. Headers stay on errors, empty bodies and HEAD, and can be
        // requested explicitly with includeHeaders.
        const keepHeaders =
          args.includeHeaders === true || args.method === 'HEAD' || !response.ok || rawText.length === 0

        return withResultLimit(
          okJson(
            {
              ok: response.ok,
              status: response.status,
              statusText: response.statusText,
              durationMs: Date.now() - started,
              url: finalUrl,
              ...(keepHeaders ? { headers: responseHeaders } : {}),
              body: rawText,
              truncated: false,
              bytes: Buffer.byteLength(rawText, 'utf8'),
            },
            usedSecrets,
          ),
          config.maxOutputChars,
        )
      } catch (error) {
        if (error instanceof SsrfBlockedError) {
          return failCode(
            'SSRF_BLOCKED',
            error.message,
            'Use a public http(s) URL. Private, loopback and link-local targets are blocked; set AGENT_ENV_SSRF_ALLOW_LOCAL=1 only for local tests.',
            usedSecrets,
          )
        }
        if (error instanceof ResponseTooLargeError) {
          return failCode(
            'RESPONSE_TOO_LARGE',
            error.message,
            'The response body is capped at 5 MiB (5,242,880 bytes) while streaming. Fetch a smaller resource, or use range/pagination when the server supports it.',
            usedSecrets,
          )
        }
        return fail(describeError(error), undefined, usedSecrets)
      }
    },
  )
}

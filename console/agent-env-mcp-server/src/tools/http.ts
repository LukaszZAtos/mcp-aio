import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { capText, describeError, fail, okJson } from '../lib/result.js'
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
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const usedSecrets: string[] = []
      try {
        const resolvedUrl = await secrets.resolvePlaceholders(args.url)
        usedSecrets.push(...resolvedUrl.usedSecrets)

        const parsedUrl = new URL(resolvedUrl.resolved)
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          return fail('Only http:// and https:// URLs are supported.')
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
        const response = await fetch(parsedUrl.toString(), {
          method: args.method,
          headers: resolvedHeaders,
          body: args.method === 'GET' || args.method === 'HEAD' ? undefined : resolvedBody,
          signal: AbortSignal.timeout(args.timeoutMs ?? config.fetchTimeoutMs),
        })
        const rawText = await response.text()
        const capped = capText(rawText, config.maxOutputChars)

        const responseHeaders: Record<string, string> = {}
        response.headers.forEach((value, key) => {
          responseHeaders[key] = value
        })

        return okJson(
          {
            ok: response.ok,
            status: response.status,
            statusText: response.statusText,
            durationMs: Date.now() - started,
            url: response.url,
            headers: responseHeaders,
            body: capped.text,
            truncated: capped.truncated,
            bytes: rawText.length,
          },
          usedSecrets,
        )
      } catch (error) {
        return fail(describeError(error), undefined, usedSecrets)
      }
    },
  )
}

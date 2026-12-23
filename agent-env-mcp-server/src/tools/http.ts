import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { OperationCancelled } from '../lib/request.js'
import { capText, describeError, fail, okJson } from '../lib/result.js'
import { HTTP_METHODS, htmlToText, sendRequest } from '../lib/web.js'
import type { SecretStore } from '../store/secrets.js'

const PLACEHOLDER = /\{\{secret:([a-zA-Z0-9._-]{1,64})\}\}/g

/** Names referenced by a template, with duplicates removed, in first-use order. */
export function secretPlaceholders(text: string): string[] {
  const names: string[] = []
  for (const match of text.matchAll(PLACEHOLDER)) {
    const name = match[1]!.toLowerCase()
    if (!names.includes(name)) names.push(name)
  }
  return names
}

/**
 * Replaces every {{secret:name}} with its value, in this process only. An
 * unknown name is a hard error that lists the stored names, never a silent
 * empty string: an unauthenticated request that looks successful is worse than
 * a failure.
 */
export async function resolvePlaceholders(text: string, secrets: SecretStore): Promise<{ text: string; used: string[] }> {
  const names = secretPlaceholders(text)
  if (names.length === 0) return { text, used: [] }
  const values = new Map<string, string>()
  for (const name of names) {
    const value = await secrets.get(name)
    if (value === null) {
      const known = await secrets.names()
      throw new Error(
        `The placeholder {{secret:${name}}} names no stored secret. ${known.length > 0 ? `Stored: ${known.join(', ')}.` : 'No secrets are stored yet; add one with secret_set.'}`,
      )
    }
    values.set(name, value)
  }
  const resolved = text.replace(PLACEHOLDER, (whole, name: string) => values.get(name.toLowerCase()) ?? whole)
  return { text: resolved, used: names }
}

export function registerHttpTools(server: McpServer, secrets: SecretStore, config: Config): void {
  server.registerTool(
    'http_request',
    {
      title: 'Call an authenticated API with a stored secret',
      description: `Send one HTTP request whose credentials never enter the transcript. Any header value or the body may contain {{secret:NAME}}; the placeholder is replaced inside this process, the request goes out with the real value, and the value is replaced with «redacted:NAME» everywhere the answer is shown.

Args:
  - method ("GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS"): default "POST" when a body is given, otherwise "GET".
  - url (string): absolute http:// or https:// address.
  - headers (object): header name to value, e.g. {"authorization": "Bearer {{secret:github-token}}"}. Values may mix placeholders and literal text.
  - body (string): raw request body, with or without placeholders.
  - json (object): shortcut for body + content-type: application/json. Cannot be combined with body.
  - timeout_ms (number): 1000-120000, default ${config.fetchTimeoutMs}.
  - max_bytes (number): how much of the answer is read, 1000-${config.webMaxBytes}, default ${config.webMaxBytes}.
  - max_chars (number): 500-200000, default 12000. Caps the returned body/text.

Returns: JSON {method, url, final_url, status, ok, content_type, bytes, truncated, ms, text, body, text_chars, secrets: [names], response_headers}.
"secrets" lists the names that were used, not their values. HTML answers also come out as readable text in "text"; "body" is the raw response.

Errors: an unknown {{secret:NAME}} (the message lists stored names), a non-http(s) URL, an unsupported method, an unreachable host, a timeout.
Only what the request was given is resolved: nothing is written to disk and no secret is logged, traced or returned.`,
      inputSchema: z.object({
        method: z.enum(HTTP_METHODS).optional(),
        url: z.string().min(4).max(2000).describe('Absolute http:// or https:// URL'),
        headers: z.record(z.string().min(1).max(200), z.string().max(8000)).optional(),
        body: z.string().max(200_000).optional(),
        json: z.record(z.string(), z.unknown()).optional(),
        timeout_ms: z.number().int().min(1_000).max(120_000).optional(),
        max_bytes: z.number().int().min(1_000).max(config.webMaxBytes).optional(),
        max_chars: z.number().int().min(500).max(200_000).default(12_000),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        if (args.body !== undefined && args.json !== undefined) {
          return fail('Pass either "body" or "json", not both.', 'Use json for an object, body for raw text.')
        }
        const headers: Record<string, string> = {}
        const used = new Set<string>()
        for (const [key, value] of Object.entries(args.headers ?? {})) {
          const resolved = await resolvePlaceholders(value, secrets)
          resolved.used.forEach((name) => used.add(name))
          headers[key.toLowerCase()] = resolved.text
        }

        let body: string | undefined
        if (args.body !== undefined) {
          const resolved = await resolvePlaceholders(args.body, secrets)
          resolved.used.forEach((name) => used.add(name))
          body = resolved.text
        } else if (args.json !== undefined) {
          const resolved = await resolvePlaceholders(JSON.stringify(args.json), secrets)
          resolved.used.forEach((name) => used.add(name))
          body = resolved.text
          if (!Object.keys(headers).some((key) => key === 'content-type')) headers['content-type'] = 'application/json'
        }

        const method = (args.method ?? (body === undefined ? 'GET' : 'POST')).toUpperCase()
        const response = await sendRequest(args.url, {
          method,
          headers,
          ...(body !== undefined ? { body } : {}),
          maxBytes: args.max_bytes ?? config.webMaxBytes,
          timeoutMs: args.timeout_ms ?? config.fetchTimeoutMs,
        })

        const raw = response.buffer.toString('utf8')
        const isHtml = response.contentType === 'text/html' || response.contentType === 'application/xhtml+xml'
        const text = isHtml ? htmlToText(raw) : raw
        const capped = capText(text, Math.min(args.max_chars, config.maxOutputChars))
        const cappedBody = capText(raw, Math.min(args.max_chars, config.maxOutputChars))
        const responseHeaders: Record<string, string> = {}
        for (const name of ['content-type', 'content-length', 'location', 'www-authenticate', 'x-request-id']) {
          const headerValue = response.headers.get(name)
          if (headerValue) responseHeaders[name] = headerValue
        }

        return okJson({
          method,
          url: response.url,
          final_url: response.finalUrl,
          status: response.status,
          ok: response.ok,
          content_type: response.contentType || 'unknown',
          bytes: response.buffer.length,
          truncated: response.truncated || cappedBody.truncated,
          ...(response.totalBytes !== undefined ? { totalBytes: response.totalBytes } : {}),
          ...(response.truncated || cappedBody.truncated
            ? { capBytes: args.max_bytes ?? config.webMaxBytes, capChars: Math.min(args.max_chars, config.maxOutputChars), realChars: raw.length }
            : {}),
          ms: response.ms,
          text_chars: capped.text.length,
          secrets: [...used],
          request: { headers: Object.keys(headers), sent_body: body !== undefined },
          text: capped.text,
          body: cappedBody.text,
          response_headers: responseHeaders,
          ...(response.ok ? {} : { hint: `The server answered ${response.status}; the body above is its response, not a failure of the request.` }),
        })
      } catch (error) {
        if (error instanceof OperationCancelled) return okJson({ cancelled: true, url: args.url, hint: error.hint })
        return fail(describeError(error))
      }
    },
  )
}

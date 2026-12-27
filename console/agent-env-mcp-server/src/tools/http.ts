import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import {
  loadOpenApiSpec,
  OpenApiError,
  selectOpenApiOperation,
  validateOpenApiRequest,
  validateOpenApiResponse,
  type OpenApiContractCheck,
  type SelectedOperation,
} from '../lib/openapi-validate.js'
import { describeError, fail, failCode, okJson, withResultLimit } from '../lib/result.js'
import { fetchGuarded, ResponseTooLargeError, SsrfBlockedError } from '../lib/ssrf.js'
import { runWithSsrfLocalTest } from '../lib/ssrf-test-hook.js'
import type { SecretStore } from '../store/secrets.js'

interface ContractReport {
  openapiPath: string
  openapiVersion: string
  operationId: string | null
  method: string
  pathTemplate: string
  dryRun: boolean
  request: OpenApiContractCheck
  response?: OpenApiContractCheck
  responseSkipped?: string
  valid: boolean
}

export function registerHttpTools(server: McpServer, secrets: SecretStore, config: Config): void {
  server.registerTool(
    'http_request',
    {
      title: 'Perform an HTTP API request',
      description:
        'Send an HTTP request. The server fills in {{secret:name}} placeholders in the URL, headers or body. Optional openapiPath (workspace JSON OpenAPI 3.0/3.1), operationId, validateResponse and dryRun check the request and response locally; secrets are scrubbed from outputs.',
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
        openapiPath: z
          .string()
          .min(1)
          .max(400)
          .optional()
          .describe('Workspace-relative JSON OpenAPI 3.0/3.1 file; YAML is not supported in phase 1'),
        operationId: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe('OpenAPI operationId to validate instead of matching method and path'),
        validateResponse: z
          .boolean()
          .optional()
          .describe('Validate the response status, Content-Type and JSON body against the OpenAPI operation'),
        dryRun: z
          .boolean()
          .optional()
          .describe('Validate against openapiPath and return a preview without sending any HTTP request'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const usedSecrets: string[] = []
      try {
        const dryRun = args.dryRun === true
        if ((dryRun || args.validateResponse === true || args.operationId !== undefined) && !args.openapiPath) {
          return failCode(
            'OPENAPI_REQUIRED',
            `${dryRun ? 'dryRun' : args.validateResponse === true ? 'validateResponse' : 'operationId'} requires openapiPath.`,
            'Pass a workspace-relative JSON OpenAPI file in openapiPath, or remove the OpenAPI option.',
          )
        }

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
        let selected: SelectedOperation | undefined
        let contract: ContractReport | undefined
        if (args.openapiPath) {
          const loaded = await loadOpenApiSpec(config.workspaceDir, args.openapiPath)
          selected = selectOpenApiOperation(loaded, args.method, parsedUrl, args.operationId)
          const requestCheck = validateOpenApiRequest(loaded, selected, {
            method: args.method,
            url: parsedUrl,
            headers: resolvedHeaders,
            ...(resolvedBody !== undefined ? { bodyText: resolvedBody } : {}),
          })
          contract = {
            openapiPath: loaded.path,
            openapiVersion: loaded.version,
            operationId: selected.operationId,
            method: selected.method.toUpperCase(),
            pathTemplate: selected.pathTemplate,
            dryRun,
            request: requestCheck,
            valid: requestCheck.valid,
          }
          if (dryRun) {
            return withResultLimit(
              okJson(
                {
                  ok: requestCheck.status === 'valid',
                  dryRun: true,
                  sent: false,
                  status: 0,
                  statusText: 'dry run',
                  durationMs: Date.now() - started,
                  url: parsedUrl.toString(),
                  body: '',
                  truncated: false,
                  bytes: 0,
                  preview: {
                    method: selected.method.toUpperCase(),
                    url: parsedUrl.toString(),
                    pathTemplate: selected.pathTemplate,
                    operationId: selected.operationId,
                    headerCount: Object.keys(resolvedHeaders).length,
                    bodyBytes: resolvedBody === undefined ? 0 : Buffer.byteLength(resolvedBody, 'utf8'),
                    requestValid: requestCheck.valid,
                  },
                  contract: {
                    ...contract,
                    ...(args.validateResponse === true ? { responseSkipped: 'dryRun does not send a request' } : {}),
                  },
                },
                usedSecrets,
              ),
              config.maxOutputChars,
            )
          }
          if (requestCheck.status === 'invalid') {
            return withResultLimit(
              okJson(
                {
                  ok: false,
                  dryRun: false,
                  sent: false,
                  status: 0,
                  statusText: 'contract validation failed',
                  durationMs: Date.now() - started,
                  url: parsedUrl.toString(),
                  body: '',
                  truncated: false,
                  bytes: 0,
                  message: 'Request does not match the OpenAPI operation; no HTTP request was sent.',
                  contract,
                },
                usedSecrets,
              ),
              config.maxOutputChars,
            )
          }
        }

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

        if (contract && selected && args.validateResponse === true) {
          contract.response = validateOpenApiResponse(selected, {
            status: response.status,
            headers: responseHeaders,
            bodyText: rawText,
          })
          contract.valid = contract.request.valid && contract.response.valid
        }

        return withResultLimit(
          okJson(
            {
              ok: response.ok,
              status: response.status,
              statusText: response.statusText,
              durationMs: Date.now() - started,
              url: finalUrl,
              ...(args.openapiPath ? { sent: true } : {}),
              ...(contract ? { contract } : {}),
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
        if (error instanceof OpenApiError) {
          return failCode(error.code, error.message, error.hint, usedSecrets)
        }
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

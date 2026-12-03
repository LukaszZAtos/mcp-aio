import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { MIN_SECRET_LENGTH } from '../lib/redact.js'
import { SecretNameError, SecretStore, SecretValueError, validateSecretName } from '../store/secrets.js'
import type { TraceStore } from '../store/traces.js'
import type { TraceContext } from './telemetry.js'

export function registerSecretTools(server: McpServer, secrets: SecretStore, traces: TraceStore, context: TraceContext): void {
  server.registerTool(
    'secret_set',
    {
      title: 'Store a secret',
      description: `Keep an API key, token or password for later use without putting it in the transcript. The value is encrypted with AES-256-GCM at rest; the key comes from AGENT_ENV_SECRET_KEY or from a generated key file next to the store, never from the store itself.

Args:
  - name (string): lowercase identifier, e.g. "github-token" or "stripe.test_key" (a-z, 0-9, dot, dash, underscore; up to 64).
  - value (string): the secret itself, at least ${MIN_SECRET_LENGTH} and at most 20000 characters. It is never returned, listed, traced or logged. A shorter value is refused with an error naming the minimum: nothing shorter can be redacted reliably.
  - description (string): what it is for, so the next session knows what "stripe.test_key" means.
  - overwrite (boolean): default false. Replacing an existing name must be explicit; without it the call fails and names the existing length and update time.

Returns: JSON {status: "created" | "updated", name, length, description, updatedAt, keySource}.
Use it with http_request: headers or body may contain {{secret:name}}, resolved inside this process.

Choice: encrypt, do not trust 0600 alone. A backup, a shared home or a copied folder is a realistic leak, and a ciphertext with the key file kept out of it costs nothing here.`,
      inputSchema: z.object({
        name: z.string().min(1).max(64).describe('Lowercase identifier for the secret'),
        value: z.string().min(1).max(20_000).describe('The secret value; never returned'),
        description: z.string().max(500).optional(),
        overwrite: z.boolean().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await secrets.set({
          name: args.name,
          value: args.value,
          ...(args.description !== undefined ? { description: args.description } : {}),
          agent: context.agent,
          overwrite: args.overwrite,
        })
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'secret_set',
          status: 'ok',
          args: `${result.status} "${result.secret.name}" (${result.secret.length} chars)`,
        })
        return okJson({
          status: result.status,
          name: result.secret.name,
          length: result.secret.length,
          description: result.secret.description,
          createdAt: result.secret.createdAt,
          updatedAt: result.secret.updatedAt,
          keySource: secrets.keySource,
          ...(result.previousDescription !== null ? { previousDescription: result.previousDescription } : {}),
        })
      } catch (error) {
        if (error instanceof SecretNameError) return fail(error.message, 'Example: secret_set {name: "github-token", value: "…"}')
        if (error instanceof SecretValueError) return fail(error.message, `Real API tokens are far longer; the minimum is ${MIN_SECRET_LENGTH} characters.`)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'secret_list',
    {
      title: 'List stored secrets',
      description: `List what is stored — names, descriptions, lengths, who wrote them and when — and never a value. Use it before reaching for a name you half-remember, and to tell "not stored yet" from "stored under another name".

Args:
  - query (string): case-insensitive match on name and description, optional.

Returns: JSON {count, file, keySource, mode, secrets: [{name, description, length, author, createdAt, updatedAt}]}.
A secret used through http_request stays here; the value only ever exists in this process, in encrypted form on disk, and inside the request it was asked for.`,
      inputSchema: z.object({
        query: z.string().max(200).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const all = await secrets.list()
        const needle = args.query?.trim().toLowerCase() ?? ''
        const matched = needle
          ? all.filter((secret) => `${secret.name}\n${secret.description}`.toLowerCase().includes(needle))
          : all
        return okJson({
          count: matched.length,
          total: all.length,
          file: secrets.path,
          keySource: secrets.keySource,
          mode: await secrets.mode(),
          secrets: matched,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'secret_remove',
    {
      title: 'Remove a secret',
      description: `Delete one stored secret. The value is gone the moment the file is rewritten; the redaction filter forgets it too.

Args:
  - name (string): the secret name.

Returns: JSON {removed: true, name, description, length}.
Errors: an unknown name lists the names that do exist, so a typo is visible without another call.`,
      inputSchema: z.object({
        name: z.string().min(1).max(64).describe('Secret name'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const name = validateSecretName(args.name)
        const removed = await secrets.remove(name)
        if (!removed) {
          const known = await secrets.names()
          const hint = known.length > 0 ? `Stored secrets: ${known.join(', ')}.` : 'No secrets are stored yet.'
          return fail(`No secret named "${name}".`, hint)
        }
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'secret_remove',
          status: 'ok',
          args: `removed "${removed.name}"`,
        })
        return okJson({ removed: true, name: removed.name, description: removed.description, length: removed.length })
      } catch (error) {
        if (error instanceof SecretNameError) return fail(error.message)
        return fail(describeError(error))
      }
    },
  )
}

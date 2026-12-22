import { canLearnSearch } from '../lib/search-learning.js'
import vm from 'node:vm'
import type { McpServer, ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { attachAuthorizationDenial, makeAuthorizationDenial, NEXT_STEP_TOOL_SEARCH } from '../lib/authorization-denial.js'
import { redactText } from '../lib/redact.js'
import { describeError, fail, okJson, withResultLimit } from '../lib/result.js'
import { neutralizeDiscoveryValue } from '../lib/discovery-neutralize.js'
import { editDistance, nearestToolNames } from '../lib/tool-name-match.js'
import type { SecretStore } from '../store/secrets.js'
import type { UsageLearningStore } from '../store/usage-learning.js'
import type { RegisteredToolCatalogEntry } from './sources.js'
import { buildDescribedTool, oneSentence, whenToUseFor } from '../lib/tool-discovery.js'
import { searchToolCatalog, upstreamSearchEntry, usageQueryClass } from './tool-search.js'

const RECURSIVE_GATEWAY_TOOLS = new Set(['tool_dispatch', 'code_mode_exec'])

const FORBIDDEN_CODE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bprocess\b/, label: 'process' },
  { re: /\brequire\s*\(/, label: 'require()' },
  { re: /\bchild_process\b/, label: 'child_process' },
  { re: /\b__proto__\b/, label: '__proto__' },
  {
    re: /\bconstructor\s*\.\s*constructor\b/,
    label: 'constructor.constructor',
  },
  { re: /\bimport\s*\(/, label: 'dynamic import()' },
  { re: /\bglobalThis\b/, label: 'globalThis' },
]

export interface GatewayDispatchResult {
  isError: boolean
  content: Array<{ type: string; text?: string; [key: string]: unknown }>
  text: string
  resultType?: string
  inputRequests?: Record<string, unknown>
  requestState?: string
  structuredContent?: Record<string, unknown>
  /** R63: next-step hint metadata from the dispatched tool result. */
  _meta?: Record<string, unknown>
}

export interface GatewayToolsDeps {
  invokeGuardedTool: (tool: string, args: Record<string, unknown>, ctx?: ServerContext) => Promise<GatewayDispatchResult>
  isToolDispatchable: (tool: string) => boolean
  getUpstreamTools?: () => Promise<import('../lib/tool-discovery.js').DescribedTool[]>
  listDispatchableCatalog: () => RegisteredToolCatalogEntry[]
  maxOutputChars: number
  secrets?: SecretStore
  /** R54: ranking learned from local usage; autoPin only in the gateway profile. */
  usage?: UsageLearningStore
  autoPin?: boolean
}

function tryParseJson(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

// R338: one copy of each mcp.call result. Structured results keep the parsed
// object and isError; plain text without structured data keeps the text.
export function shapeCodeModeCallResult(
  isError: boolean,
  redactedText: string,
): { ok: boolean; isError: boolean; data?: unknown; text?: string } {
  const data = tryParseJson(redactedText)
  return {
    ok: !isError,
    isError,
    ...(data !== null ? { data } : { text: redactedText }),
  }
}

interface CodeModeCallEnvelope {
  ok: boolean
  isError: boolean
  data?: unknown
  text?: string
}

function asCodeModeCallEnvelope(value: unknown): CodeModeCallEnvelope | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.ok !== 'boolean' || typeof record.isError !== 'boolean') return null
  const keys = Object.keys(record)
  if (keys.some((key) => !['ok', 'isError', 'data', 'text'].includes(key))) return null
  if (!Object.prototype.hasOwnProperty.call(record, 'data') && typeof record.text !== 'string') return null
  return {
    ok: record.ok,
    isError: record.isError,
    ...(Object.prototype.hasOwnProperty.call(record, 'data') ? { data: record.data } : {}),
    ...(typeof record.text === 'string' ? { text: record.text } : {}),
  }
}

function formatLogArg(val: unknown): string {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val)
  } catch {
    return String(val)
  }
}

// R460: a script that both prints and returns the same value must not repeat it
// in the payload. Compare the rendered log line with the returned value before
// serialization, keep the returned value in its original type and drop only
// identical captured log lines.
function omitLogsDuplicatingResult(logs: string[], result: unknown): string[] {
  if (result === null || result === undefined) return logs
  let rendered: string | null = null
  if (typeof result === 'string') {
    rendered = result
  } else {
    try {
      const serialized = JSON.stringify(result)
      rendered = typeof serialized === 'string' ? serialized : null
    } catch {
      rendered = null
    }
  }
  if (rendered === null) return logs
  const kept = logs.filter((line) => line !== rendered)
  return kept.length === logs.length ? logs : kept
}

function safeCloneJson(value: unknown): unknown {
  // R86: never cut the code-mode result into a silent preview. The runtime
  // stores the complete payload as an artifact with resource_link when it is
  // above the inline limit.
  if (value === undefined) return null
  try {
    const serialized = JSON.stringify(value)
    if (serialized === undefined) return String(value)
    return JSON.parse(serialized)
  } catch {
    return String(value)
  }
}

// R229 / T24: mcp.callProjected(tool, args, fields) selects only the requested
// fields from a tool's JSON data. A path uses dots for objects and [] for
// arrays (for example "count" or "items[].key"); a missing field is omitted.
interface ProjectionNode {
  terminal: boolean
  props: Map<string, ProjectionNode>
  wildcard?: ProjectionNode
}

type ProjectionToken = { kind: 'prop'; key: string } | { kind: 'wildcard' }

function newProjectionNode(): ProjectionNode {
  return { terminal: false, props: new Map() }
}

function parseProjectionPath(field: string): ProjectionToken[] {
  const trimmed = field.trim()
  if (!trimmed) {
    throw new Error('mcp.callProjected: each field path must be a non-empty string.')
  }
  const tokens: ProjectionToken[] = []
  for (const segment of trimmed.split('.')) {
    const match = /^([A-Za-z0-9_$-]+)((?:\[\])*)$/.exec(segment)
    if (!match) {
      throw new Error(
        `mcp.callProjected: invalid field path "${field}". Use dot paths and [] for arrays, for example "items[].key".`,
      )
    }
    tokens.push({ kind: 'prop', key: match[1] })
    for (let i = 0; i < match[2].length / 2; i += 1) tokens.push({ kind: 'wildcard' })
  }
  return tokens
}

export function buildProjectionTree(fields: unknown): ProjectionNode {
  if (!Array.isArray(fields) || fields.length === 0) {
    throw new Error('mcp.callProjected: fields must be a non-empty array of field paths (strings).')
  }
  const root = newProjectionNode()
  for (const field of fields) {
    if (typeof field !== 'string') {
      throw new Error('mcp.callProjected: fields must be a non-empty array of field paths (strings).')
    }
    let node = root
    for (const token of parseProjectionPath(field)) {
      if (token.kind === 'wildcard') {
        node.wildcard = node.wildcard ?? newProjectionNode()
        node = node.wildcard
      } else {
        let child = node.props.get(token.key)
        if (!child) {
          child = newProjectionNode()
          node.props.set(token.key, child)
        }
        node = child
      }
    }
    node.terminal = true
  }
  return root
}

function projectValue(source: unknown, node: ProjectionNode): { found: boolean; value: unknown } {
  if (node.terminal) return { found: true, value: safeCloneJson(source) }
  if (Array.isArray(source)) {
    if (!node.wildcard) return { found: false, value: undefined }
    const projectedItems = source.map((item) => {
      const projected = projectValue(item, node.wildcard!)
      if (projected.found) return projected.value
      return item !== null && typeof item === 'object' && !Array.isArray(item) ? {} : null
    })
    return { found: true, value: projectedItems }
  }
  if (source !== null && typeof source === 'object') {
    const record = source as Record<string, unknown>
    const out: Record<string, unknown> = {}
    let found = false
    for (const [key, child] of node.props) {
      if (!Object.prototype.hasOwnProperty.call(record, key)) continue
      const projected = projectValue(record[key], child)
      if (!projected.found) continue
      Object.defineProperty(out, key, { value: projected.value, enumerable: true, writable: true, configurable: true })
      found = true
    }
    return found ? { found: true, value: out } : { found: false, value: undefined }
  }
  return { found: false, value: undefined }
}

export function projectFields(data: unknown, tree: ProjectionNode): unknown {
  if (data === null || data === undefined) return {}
  const projected = projectValue(data, tree)
  return projected.found ? projected.value : {}
}

export function registerGatewayTools(server: McpServer, deps: GatewayToolsDeps): void {
  server.registerTool(
    'tool_dispatch',
    {
      title: 'Dynamically invoke any permitted MCP tool by name',
      description:
        'Progressive Disclosure gateway dispatcher. First call tool_search to get the exact tool name and parameters (detail="full" gives full schemas), then call tool_dispatch({ tool, args }). Arguments are validated against the tool schema; an invalid call returns INVALID_ARGUMENTS with the field, type and allowed values to fix. Enforces the Policy Gate, Approval Gate (returns input_required in the modern era or APPROVAL_REQUIRED when waiting), Orchestrator write leases, secret redaction, tracing and Token Policy Ceiling.',
      inputSchema: z.object({
        tool: z.string().min(1).max(120).describe('Exact MCP tool name (built-in or native bridge_*)'),
        args: z
          .record(z.string(), z.unknown())
          .optional()
          .default({})
          .describe('Arguments object matching the target tool schema'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args, ctx) => {
      const targetName = args.tool.trim()
      if (RECURSIVE_GATEWAY_TOOLS.has(targetName)) {
        return fail(`Recursive call of gateway meta-tool "${targetName}" is prohibited.`)
      }
      if (!deps.isToolDispatchable(targetName) &&
          !(targetName.includes('__') && (await deps.getUpstreamTools?.())?.some(tool => tool.name === targetName))) {
        const names = deps
          .listDispatchableCatalog()
          .map((entry) => entry.name)
          .filter((name) => name !== 'tool_dispatch' && name !== 'code_mode_exec')
        // R69: at most 2 close names, and only when the name is really close
        // so a no-tool request does not get a misleading tool suggestion.
        const scored = nearestToolNames(targetName, names, 2)
        const hint = scored.length
          ? `Use tool_search to find the exact name. The closest allowed tools are: ${scored.join(', ')}. Check the profile and the Token Policy Ceiling if the tool exists but is blocked.`
          : 'Use tool_search to list the tools allowed for the current session and token. Check the profile and the Token Policy Ceiling if the tool exists but is blocked.'
        deps.usage?.recordFailure({
          kind: 'unknown_tool',
          tool: targetName,
          hinted: scored.length > 0,
        })
        return attachAuthorizationDenial(
          fail(`Tool "${targetName}" is unknown, unavailable or blocked by the profile / Token Policy Ceiling.`, hint),
          makeAuthorizationDenial({
            code: 'TOOL_NOT_IN_PROFILE',
            reason: 'tool_not_in_profile',
            requestable: false,
            retryable: false,
            approvable: false,
            legacyCode: 'TOOL_ERROR',
            next_step: NEXT_STEP_TOOL_SEARCH,
            remediation: { hint, command: null, url: null },
          }),
        )
      }
      try {
        const safeArgs =
          args.args && typeof args.args === 'object' && !Array.isArray(args.args)
            ? (args.args as Record<string, unknown>)
            : {}
        const result = await deps.invokeGuardedTool(targetName, safeArgs, ctx)
        if (result.resultType === 'input_required') {
          return {
            resultType: 'input_required',
            ...(result.inputRequests ? { inputRequests: result.inputRequests } : {}),
            ...(result.requestState ? { requestState: result.requestState } : {}),
            ...(result.structuredContent ? { structuredContent: result.structuredContent } : {}),
            ...(result._meta ? { _meta: result._meta } : {}),
          } as unknown as ReturnType<typeof okJson>
        }
        return {
          isError: result.isError,
          content: result.content.length > 0 ? result.content : [{ type: 'text' as const, text: result.text || '{}' }],
          ...(result._meta ? { _meta: result._meta } : {}),
        } as unknown as ReturnType<typeof okJson>
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'tool_describe',
    {
      title: 'Describe tools and show example calls',
      description:
        'Get the full input schema and an example call for up to 5 tools found with tool_search. Returns a fixed object with count and tools; each tool has name, a one-sentence description, whenToUse, inputSchema and exampleCall for tool_dispatch. An unknown name returns a clear error with the nearest matching tools instead of an empty result.',
      inputSchema: z.object({
        tools: z
          .array(z.string().min(1).max(120))
          .min(1)
          .max(5)
          .describe('Up to 5 exact tool names returned by tool_search'),
      }),
      outputSchema: z.object({
        count: z.number().int(),
        tools: z.array(
          z.object({
            name: z.string(),
            description: z.string(),
            whenToUse: z.string().optional(),
            inputSchema: z.record(z.string(), z.unknown()),
            exampleCall: z.object({
              tool: z.string(),
              args: z.record(z.string(), z.unknown()),
            }),
          }),
        ),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const names = [...new Set((args.tools ?? []).map((name) => name.trim()).filter(Boolean))]
        if (names.length === 0) {
          return fail('Provide at least one tool name.', 'Pass tools: ["tool_search"] with up to 5 exact names from tool_search.')
        }
        if (names.length > 5) {
          return fail('At most 5 tool names can be described in one call.', 'Split the names into groups of at most 5.')
        }
        const catalog = deps.listDispatchableCatalog()
        const byName = new Map(catalog.map((entry) => [entry.name, entry]))
        const remote = names.some(name => !byName.has(name)) ? await deps.getUpstreamTools?.() ?? [] : []
        const upstream = new Map(remote.map(tool => [tool.name, tool]))
        const unknown = names.filter((name) => !byName.has(name) && !upstream.has(name))
        if (unknown.length > 0) {
          const catalogue = catalog.map((entry) => ({
            name: entry.name,
            title: entry.title,
            description: entry.description,
            group: entry.group ?? 'system',
            source: 'builtin' as const,
            inputSchema: entry.inputSchema,
            outputSchema: entry.outputSchema,
          }))
          const nearest = new Set<string>()
          for (const name of unknown) {
            const searched = searchToolCatalog(catalogue, { query: name, limit: 3 })
            for (const hit of searched.matches) nearest.add(hit.name)
            const byDistance = catalog
              .map((entry) => ({ name: entry.name, distance: editDistance(name, entry.name) }))
              .sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name))
              .slice(0, 3)
            for (const item of byDistance) nearest.add(item.name)
          }
          const suggestions = [...nearest].slice(0, 5)
          return fail(
            `Unknown tool${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}.`,
            `Nearest matches: ${suggestions.join(', ')}. Call tool_search with a natural-language query, then pass exact names from its matches.`,
          )
        }
        const tools = neutralizeDiscoveryValue(
          names.map(name => byName.has(name) ? buildDescribedTool(byName.get(name)!) : upstream.get(name)!),
          'tool_describe',
        )
        return okJson({ count: tools.length, tools })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'code_mode_exec',
    {
      title: 'Execute multi-step MCP logic inside a Zero-I/O JS Code Mode sandbox',
      description:
        'Anthropic/Cloudflare Code Mode: run an async JavaScript snippet inside an isolated Zero-I/O V8 node:vm sandbox with injected mcp.call(tool, args) and mcp.search(query). Chain calls and return only the fields you need, e.g. `const r = await mcp.call("memory_search", { query: "release" }); return r.data.items.map(i => i.key);` or `const hits = mcp.search("save a memory note"); return hits.matches.map(m => m.name);`. Every mcp.call enforces the Policy Gate, Approval Gate (an unapproved tool stops the script with MRTR/APPROVAL_REQUIRED, never a fake success), Orchestrator leases, tracing, Token Policy Ceiling and budget limits.',
      inputSchema: z.object({
        code: z
          .string()
          .min(1)
          .max(24_000)
          .describe(
            'Async JS function body supporting await and return. Example: const res = await mcp.call("memory_list", {}); return res.data.items.length;',
          ),
        timeoutMs: z.number().int().min(100).max(15_000).optional().default(8_000),
        maxCalls: z.number().int().min(1).max(20).optional().default(12),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args, ctx) => {
      const startedAt = Date.now()
      const code = args.code
      for (const rule of FORBIDDEN_CODE_PATTERNS) {
        if (rule.re.test(code)) {
          return fail(
            `CODE_MODE_POLICY_BLOCKED: Niedozwolony identyfikator "${rule.label}" w skrypcie Code Mode.`,
            'The code mode sandbox is strictly zero-I/O and exposes only mcp.call(), mcp.search() and the standard ECMAScript API.',
          )
        }
      }

      const timeoutMs = Math.min(Math.max(args.timeoutMs ?? 8_000, 100), 15_000)
      const maxCalls = Math.min(Math.max(args.maxCalls ?? 12, 1), 20)
      const deadline = startedAt + timeoutMs
      const checkedSecrets = deps.secrets ? await deps.secrets.rawValues().catch(() => null) : []
      const extraSecrets = checkedSecrets ?? []

      const logs: string[] = []
      const logLoss = { clipped: 0, dropped: 0, unserializable: 0 }
      const logSummary = () => logLoss.clipped || logLoss.dropped || logLoss.unserializable
        ? { logLoss: { ...logLoss } } : {}
      const calls: Array<{
        index: number
        tool: string
        durationMs: number
        isError: boolean
        pending?: boolean
      }> = []
      let aborted = false

      const pushLog = (level: string, items: unknown[]) => {
        if (logs.length >= 50) {
          logLoss.dropped++
          return
        }
        const line = redactText(items.map(formatLogArg).join(' '), extraSecrets)
        let safeLine = line
        if (line.length > 500) {
          logLoss.clipped++
          const cut = line.charCodeAt(499)
          safeLine = line.slice(0, cut >= 0xd800 && cut <= 0xdbff ? 499 : 500)
        }
        logs.push(level === 'log' ? safeLine : `[${level}] ${safeLine}`)
      }

      const runCall = async (toolName: unknown, toolArgs?: unknown) => {
          if (aborted || Date.now() > deadline) {
            throw new Error(`CODE_MODE_TIMEOUT: Przekroczono limit czasu wykonania (${timeoutMs} ms).`)
          }
          if (typeof toolName !== 'string' || !toolName.trim()) {
            throw new Error('mcp.call requires a non-empty tool name (string).')
          }
          const cleanName = toolName.trim()
          if (RECURSIVE_GATEWAY_TOOLS.has(cleanName)) {
            throw new Error(`Recursive call of "${cleanName}" from code mode is prohibited.`)
          }
          if (calls.length >= maxCalls) {
            throw new Error(
              `CODE_MODE_MAX_CALLS: reached the limit of ${maxCalls} mcp.call calls in one Code Mode session.`,
            )
          }
          if (!deps.isToolDispatchable(cleanName) && !upstream.some(tool => tool.name === cleanName)) {
            throw new Error(
              `TOKEN_POLICY_DENIED: tool "${cleanName}" is blocked by the profile or the Token Policy Ceiling.`,
            )
          }
          const safeArgs =
            toolArgs && typeof toolArgs === 'object' && !Array.isArray(toolArgs)
              ? (toolArgs as Record<string, unknown>)
              : {}
          const callStart = Date.now()
          // Reserve the slot synchronously, before another parallel call
          // can inspect the budget. Preserve start order in the report.
          const entry: (typeof calls)[number] = {
            index: calls.length + 1, tool: cleanName, durationMs: 0, isError: false, pending: true,
          }
          calls.push(entry)
          let outcome
          try {
            outcome = await deps.invokeGuardedTool(cleanName, safeArgs, ctx)
          } catch (error) {
            entry.isError = true
            throw error
          } finally {
            entry.durationMs = Date.now() - callStart
            delete entry.pending
          }
          if (outcome.resultType === 'input_required') {
            entry.isError = true
            throw new Error(
              `MRTR_APPROVAL_REQUIRED: tool "${cleanName}" awaits operator approval before it can run. Nothing was executed. Confirm through the client elicitation and call it again, or use tool_dispatch directly.`,
            )
          }
          entry.isError = outcome.isError
          const redactedText = redactText(outcome.text, extraSecrets)
          return shapeCodeModeCallResult(outcome.isError, redactedText)
      }

      const upstream = (await deps.getUpstreamTools?.() ?? []).map(upstreamSearchEntry)
      const runSearch = (query: unknown, opts: unknown) => {
        const limit = Math.min(Math.max(Number((opts as { limit?: number } | undefined)?.limit) || 8, 1), 8)
        const catalog = deps.listDispatchableCatalog()
        const result = searchToolCatalog(
          [...catalog.map((entry) => ({
            name: entry.name,
            title: entry.title,
            description: entry.description,
            group: entry.group ?? 'system',
            source: 'builtin' as const,
            inputSchema: entry.inputSchema,
            outputSchema: entry.outputSchema,
          })), ...upstream],
          {
            query: typeof query === 'string' ? query : '',
            limit,
            usage: deps.usage?.rankingProvider({ pin: deps.autoPin === true }),
          },
        )
        // Nested mcp.call already goes through tracing. Record its candidates
        // in the same session without copying script text into recent queries.
        if (deps.usage?.enabled && canLearnSearch(query, checkedSecrets)) {
          deps.usage.recordSearch({
            sessionId: ctx.sessionId,
            query: '[mcp.search]',
            classKey: usageQueryClass(query),
            matches: result.matches.map(match => match.name),
          })
        } else {
          deps.usage?.interruptSearch(ctx.sessionId)
        }
        const matches = neutralizeDiscoveryValue(result.matches.map((match) => ({
          tool: match.name,
          title: match.description,
          description: match.description,
          ...(match.whenToUse ? { whenToUse: match.whenToUse } : {}),
        })), 'mcp.search')
        return {
          total: result.count,
          approximate: false,
          ...(result.missing ? { hint: neutralizeDiscoveryValue(result.missing, 'mcp.search') } : {}),
          ...(result.dropped ? { dropped: result.dropped } : {}),
          matches,
        }
      }

      // R311: the code runs in a DONT_CONTEXTIFY realm with no host object or
      // function. The only bridge is a callable proxy whose property access is
      // empty and whose prototype is null; it accepts JSON text and sends JSON
      // text back through a context callback. Host results never enter the
      // context as host objects, so `JSON.constructor.constructor` and its
      // obfuscated forms stay inside the realm and cannot reach host process.
      const respond = (
        callback: unknown,
        body: { ok: true; value: unknown } | { ok: false; error: string },
      ): void => {
        if (typeof callback !== 'function') return
        let text: string
        try {
          text = JSON.stringify(body)
        } catch {
          text = JSON.stringify({ ok: false, error: 'code mode result could not be serialized' })
        }
        try {
          ;(callback as (value: string) => void)(text)
        } catch {
          // The context callback may throw after the script is aborted; ignore.
        }
      }

      const hostInvoke = new Proxy(
        function hostInvokeTarget() {
          return undefined
        },
        {
          get() {
            return undefined
          },
          set() {
            return false
          },
          getPrototypeOf() {
            return null
          },
          setPrototypeOf() {
            return false
          },
          isExtensible() {
            return false
          },
          preventExtensions() {
            return false
          },
          ownKeys() {
            return []
          },
          getOwnPropertyDescriptor() {
            return undefined
          },
          has() {
            return false
          },
          defineProperty() {
            return false
          },
          deleteProperty() {
            return false
          },
          apply(_target, _thisArg, invokeArgs) {
            const callback = invokeArgs[1]
            let payload: Record<string, unknown>
            try {
              payload = JSON.parse(String(invokeArgs[0] ?? '')) as Record<string, unknown>
            } catch {
              respond(callback, { ok: false, error: 'mcp bridge received invalid JSON.' })
              return undefined
            }
            if (!payload || typeof payload !== 'object') {
              respond(callback, { ok: false, error: 'mcp bridge received an invalid request.' })
              return undefined
            }
            const op = payload.op
            if (op === 'search') {
              try {
                return JSON.stringify({ ok: true, value: runSearch(payload.query, payload.opts) })
              } catch (error) {
                return JSON.stringify({ ok: false, error: describeError(error) })
              }
            }
            if (op === 'logError') {
              logLoss.unserializable++
              return undefined
            }
            if (op === 'log') {
              const level = String(payload.level ?? 'log')
              const items = Array.isArray(payload.args) ? payload.args : []
              pushLog(level, items)
              return undefined
            }
            if (op === 'call' || op === 'callProjected') {
              const task =
                op === 'call'
                  ? runCall(payload.tool, payload.args)
                  : (async () => {
                      const tree = buildProjectionTree(payload.fields)
                      const outcome = await runCall(payload.tool, payload.args)
                      // Keep the normal error envelope so a script can read
                      // ok/code/hint; success returns only projected fields.
                      if (outcome.isError) return outcome
                      return projectFields(outcome.data, tree)
                    })()
              void task.then(
                (value) => respond(callback, { ok: true, value }),
                (error) => respond(callback, { ok: false, error: describeError(error) }),
              )
              return undefined
            }
            respond(callback, { ok: false, error: `unknown mcp bridge operation: ${String(op)}` })
            return undefined
          },
        },
      )

      const context = vm.createContext(vm.constants.DONT_CONTEXTIFY, {
        name: 'mcp-aio-code-mode',
        codeGeneration: { strings: false, wasm: false },
      }) as Record<string, unknown>
      context.__mcpAioInvoke = hostInvoke
      const bootstrap = `
        (() => {
          const invoke = globalThis.__mcpAioInvoke;
          Object.defineProperty(globalThis, '__mcpAioInvoke', {
            value: undefined,
            writable: false,
            configurable: true,
          });
          delete globalThis.__mcpAioInvoke;
          const callHost = (op, payload) => new Promise((resolve, reject) => {
            try {
              invoke(JSON.stringify({ op, ...payload }), (text) => {
                try {
                  const parsed = JSON.parse(String(text));
                  if (parsed && parsed.ok === true) resolve(parsed.value);
                  else reject(new Error(parsed && parsed.error ? parsed.error : 'mcp bridge error'));
                } catch (error) {
                  reject(error);
                }
              });
            } catch (error) {
              reject(error);
            }
          });
          const search = (query = '', opts) => {
            const text = invoke(JSON.stringify({ op: 'search', query, opts }));
            const parsed = JSON.parse(String(text));
            if (parsed && parsed.ok === true) return parsed.value;
            throw new Error(parsed && parsed.error ? parsed.error : 'mcp bridge error');
          };
          Object.defineProperty(globalThis, 'mcp', {
            value: Object.freeze({
              call: (tool, args) => callHost('call', { tool, args }),
              callProjected: (tool, args, fields) => callHost('callProjected', { tool, args, fields }),
              search,
            }),
            writable: false,
            configurable: false,
          });
          const log = (level, args) => {
            try {
              invoke(JSON.stringify({ op: 'log', level, args }));
            } catch {
              invoke('{"op":"logError"}');
            }
          };
          Object.defineProperty(globalThis, 'console', {
            value: Object.freeze({
              log: (...items) => log('log', items),
              warn: (...items) => log('warn', items),
              error: (...items) => log('error', items),
            }),
            writable: false,
            configurable: false,
          });
        })();
      `
      const setup = new vm.Script(bootstrap, { filename: 'code-mode-bootstrap.mjs' })
      setup.runInContext(context, { timeout: 100 })

      const wrappedSource = `(async () => {\n"use strict";\n${code}\n})()`
      let timer: NodeJS.Timeout | undefined

      try {
        const script = new vm.Script(wrappedSource, {
          filename: 'code-mode.mjs',
        })
        const execPromise = Promise.resolve(
          script.runInContext(context, {
            timeout: timeoutMs,
            breakOnSigint: true,
          }) as Promise<unknown>,
        )

        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            aborted = true
            reject(new Error(`CODE_MODE_TIMEOUT: Przekroczono limit czasu wykonania (${timeoutMs} ms).`))
          }, timeoutMs)
        })

        const rawResult = await Promise.race([execPromise, timeoutPromise])
        if (timer) clearTimeout(timer)

        const cloned = safeCloneJson(rawResult)
        // R345: a single mcp.call result keeps one ok, its isError and data at
        // the top level instead of repeating ok under result. The calls array
        // stays only when two or more calls make it more than a repeat.
        const callEnvelope = asCodeModeCallEnvelope(cloned)
        const returnedValue = callEnvelope
          ? (Object.prototype.hasOwnProperty.call(callEnvelope, 'data') ? callEnvelope.data : callEnvelope.text)
          : cloned
        const visibleLogs = omitLogsDuplicatingResult(logs, returnedValue)
        const reportedCalls = calls.length >= 2 ? { calls } : {}
        const finalPayload = callEnvelope
          ? {
              ok: callEnvelope.ok,
              isError: callEnvelope.isError,
              ...(Object.prototype.hasOwnProperty.call(callEnvelope, 'data') ? { data: callEnvelope.data } : {}),
              ...(callEnvelope.text !== undefined ? { text: callEnvelope.text } : {}),
              logs: visibleLogs,
              ...logSummary(),
              callsCount: calls.length,
              ...reportedCalls,
              durationMs: Date.now() - startedAt,
            }
          : {
              ok: true,
              result: cloned,
              logs: visibleLogs,
              ...logSummary(),
              callsCount: calls.length,
              ...reportedCalls,
              durationMs: Date.now() - startedAt,
            }
        const safeText = redactText(JSON.stringify(finalPayload, null, 2), extraSecrets)
        return withResultLimit(
          {
            isError: false,
            content: [{ type: 'text' as const, text: safeText }],
          },
          deps.maxOutputChars,
        )
      } catch (error) {
        if (timer) clearTimeout(timer)
        aborted = true
        const msg = redactText(describeError(error), extraSecrets)
        return fail(
          `Code Mode execution error: ${msg}`,
          JSON.stringify({
            ok: false,
            error: msg,
            logs,
            ...logSummary(),
            callsCount: calls.length,
            calls,
            durationMs: Date.now() - startedAt,
          }),
        )
      }
    },
  )
}

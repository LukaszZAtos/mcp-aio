import vm from 'node:vm'
import type { McpServer, ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { redactText } from '../lib/redact.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { SecretStore } from '../store/secrets.js'
import type { RegisteredToolCatalogEntry } from './sources.js'
import { searchToolCatalog } from './tool-search.js'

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
  content: Array<{ type: 'text'; text: string }>
  text: string
  resultType?: string
  inputRequests?: Record<string, unknown>
  requestState?: string
  structuredContent?: Record<string, unknown>
}

export interface GatewayToolsDeps {
  invokeGuardedTool: (tool: string, args: Record<string, unknown>, ctx?: ServerContext) => Promise<GatewayDispatchResult>
  isToolDispatchable: (tool: string) => boolean
  listDispatchableCatalog: () => RegisteredToolCatalogEntry[]
  maxOutputChars: number
  secrets?: SecretStore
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

function formatLogArg(val: unknown): string {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val)
  } catch {
    return String(val)
  }
}

function serializeResult(value: unknown): string {
  if (value === undefined) return 'null'
  try {
    return JSON.stringify(value) ?? JSON.stringify(String(value))
  } catch {
    return JSON.stringify(String(value))
  }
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
      if (!deps.isToolDispatchable(targetName)) {
        const names = deps
          .listDispatchableCatalog()
          .map((entry) => entry.name)
          .filter((name) => name !== 'tool_dispatch' && name !== 'code_mode_exec')
        const scored = names
          .map((name) => ({ name, distance: editDistance(targetName, name) }))
          .sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name))
          .slice(0, 3)
          .map((item) => item.name)
        const hint = scored.length
          ? `Use tool_search to find the exact name, e.g. the closest allowed tools are: ${scored.join(', ')}. Check the profile and the Token Policy Ceiling if the tool exists but is blocked.`
          : 'Use tool_search to list the tools allowed for the current session and token.'
        return fail(`Tool "${targetName}" is unknown, unavailable or blocked by the profile / Token Policy Ceiling.`, hint)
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
          } as unknown as ReturnType<typeof okJson>
        }
        return {
          isError: result.isError,
          content: result.content.length > 0 ? result.content : [{ type: 'text' as const, text: result.text || '{}' }],
        }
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
      const extraSecrets = deps.secrets ? await deps.secrets.rawValues().catch(() => []) : []

      const logs: string[] = []
      const calls: Array<{
        index: number
        tool: string
        durationMs: number
        isError: boolean
      }> = []
      let aborted = false

      const pushLog = (level: string, items: unknown[]) => {
        if (logs.length >= 50) return
        const line = items.map(formatLogArg).join(' ')
        const safeLine = redactText(line, extraSecrets).slice(0, 500)
        logs.push(level === 'log' ? safeLine : `[${level}] ${safeLine}`)
      }

      const mcpBridge = Object.freeze({
        call: async (toolName: unknown, toolArgs?: unknown) => {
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
          if (!deps.isToolDispatchable(cleanName)) {
            throw new Error(
              `TOKEN_POLICY_DENIED: tool "${cleanName}" is blocked by the profile or the Token Policy Ceiling.`,
            )
          }
          const safeArgs =
            toolArgs && typeof toolArgs === 'object' && !Array.isArray(toolArgs)
              ? (toolArgs as Record<string, unknown>)
              : {}
          const callStart = Date.now()
          // Reserve the slot before dispatch so concurrent calls share the same budget.
          const call = { index: calls.length + 1, tool: cleanName, durationMs: 0, isError: true }
          calls.push(call)
          let outcome: GatewayDispatchResult
          try {
            outcome = await deps.invokeGuardedTool(cleanName, safeArgs, ctx)
            if (outcome.resultType === 'input_required') {
              throw new Error(
                `MRTR_APPROVAL_REQUIRED: tool "${cleanName}" awaits operator approval before it can run. Nothing was executed. Confirm through the client elicitation and call it again, or use tool_dispatch directly.`,
              )
            }
            call.isError = outcome.isError
          } finally {
            call.durationMs = Date.now() - callStart
          }
          const redactedText = redactText(outcome.text, extraSecrets)
          return {
            ok: !outcome.isError,
            isError: outcome.isError,
            data: tryParseJson(redactedText),
            text: redactedText,
          }
        },
        search: (query = '', opts?: { limit?: number; offset?: number }) => {
          const limit = Math.min(Math.max(Number(opts?.limit) || 20, 1), 50)
          const catalog = deps.listDispatchableCatalog()
          const result = searchToolCatalog(
            catalog.map((entry) => ({
              name: entry.name,
              title: entry.title,
              description: entry.description,
              group: entry.group ?? 'system',
              source: 'builtin' as const,
              inputSchema: entry.inputSchema,
              outputSchema: entry.outputSchema,
            })),
            { query: typeof query === 'string' ? query.slice(0, 200) : '', detail: 'names', limit, offset: opts?.offset },
          )
          return {
            total: result.total,
            nextOffset: result.nextOffset,
            approximate: result.approximate,
            ...(result.hint ? { hint: result.hint } : {}),
            matches: result.matches.map((match) => ({
              tool: match.name,
              title: match.title,
              group: match.group,
              description: match.description,
              score: match.score,
            })),
          }
        },
      })

      const sandboxGlobals = Object.create(null) as Record<string, unknown>
      sandboxGlobals.mcp = mcpBridge
      sandboxGlobals.console = Object.freeze({
        log: (...items: unknown[]) => pushLog('log', items),
        warn: (...items: unknown[]) => pushLog('warn', items),
        error: (...items: unknown[]) => pushLog('error', items),
      })
      sandboxGlobals.JSON = JSON
      sandboxGlobals.Math = Math
      sandboxGlobals.Date = Date
      sandboxGlobals.URL = URL
      sandboxGlobals.URLSearchParams = URLSearchParams

      const context = vm.createContext(sandboxGlobals, {
        name: 'mcp-aio-code-mode',
        codeGeneration: { strings: false, wasm: false },
      })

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

        const serialized = serializeResult(rawResult)
        const durationMs = Date.now() - startedAt
        // Budget the complete envelope, including escaped characters and diagnostic logs.
        const fits = serialized.length <= Math.min(deps.maxOutputChars, 40_000)
        let safeText = fits ? redactText(JSON.stringify({
          ok: true, result: JSON.parse(serialized), logs, callsCount: calls.length, calls, durationMs,
        }), extraSecrets) : ''
        if (!fits || safeText.length > deps.maxOutputChars) {
          const preview = redactText(serialized, extraSecrets)
          const summary = {
            ok: true, truncated: true, callsCount: calls.length, durationMs,
            result: { truncated: true, preview: '', originalChars: preview.length },
          }
          let length = Math.max(0, Math.min(preview.length, deps.maxOutputChars, 40_000))
          do {
            summary.result.preview = preview.slice(0, length)
            safeText = JSON.stringify(summary)
            if (safeText.length <= deps.maxOutputChars || !length) break
            length = Math.floor(length / 2)
          } while (length >= 0)
          if (safeText.length > deps.maxOutputChars) safeText = '{"truncated":true}'
          if (safeText.length > deps.maxOutputChars) safeText = '{}'
        }
        return {
          isError: false,
          content: [{ type: 'text' as const, text: safeText }],
        }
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
            callsCount: calls.length,
            calls,
            durationMs: Date.now() - startedAt,
          }),
        )
      }
    },
  )
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost)
    }
    previous = current
  }
  return previous[b.length]!
}

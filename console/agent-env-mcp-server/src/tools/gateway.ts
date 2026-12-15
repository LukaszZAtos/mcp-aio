import vm from 'node:vm'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { redactText } from '../lib/redact.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { SecretStore } from '../store/secrets.js'
import type { RegisteredToolCatalogEntry } from './sources.js'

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
}

export interface GatewayToolsDeps {
  invokeGuardedTool: (tool: string, args: Record<string, unknown>) => Promise<GatewayDispatchResult>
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

function safeCloneJson(value: unknown, maxChars: number): unknown {
  if (value === undefined) return null
  try {
    const serialized = JSON.stringify(value)
    if (serialized === undefined) return String(value)
    if (serialized.length <= maxChars) return JSON.parse(serialized)
    return {
      truncated: true,
      preview: serialized.slice(0, maxChars),
      originalChars: serialized.length,
    }
  } catch {
    return String(value).slice(0, maxChars)
  }
}

export function registerGatewayTools(server: McpServer, deps: GatewayToolsDeps): void {
  server.registerTool(
    'tool_dispatch',
    {
      title: 'Dynamically invoke any permitted MCP tool by name',
      description:
        'Progressive Disclosure gateway dispatcher. Use tool_search first to discover tool names and parameters, then call tool_dispatch({ tool, args }). Enforces full Policy Gate / Approval Gate, Orchestrator write leases, secret redaction, tracing, and Token Policy Ceiling.',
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
    async (args) => {
      const targetName = args.tool.trim()
      if (RECURSIVE_GATEWAY_TOOLS.has(targetName)) {
        return fail(`Recursive call of gateway meta-tool "${targetName}" is prohibited.`)
      }
      if (!deps.isToolDispatchable(targetName)) {
        return fail(
          `Tool "${targetName}" is unavailable or blocked by the profile or the Token Policy Ceiling.`,
          'Use tool_search to list the tools allowed for the current session and token.',
        )
      }
      try {
        const safeArgs =
          args.args && typeof args.args === 'object' && !Array.isArray(args.args)
            ? (args.args as Record<string, unknown>)
            : {}
        const result = await deps.invokeGuardedTool(targetName, safeArgs)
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
        'Anthropic/Cloudflare Code Mode: run an async JavaScript snippet inside an isolated Zero-I/O V8 node:vm sandbox with injected mcp.call(tool, args) and mcp.search(query). Chain multiple MCP tool calls, filter/aggregate intermediate data inside the sandbox, and return only the final computed result to save ~85% context tokens. Every mcp.call enforces full Approval Gate, Orchestrator leases, tracing, and Token Policy Ceiling.',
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
    async (args) => {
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
            outcome = await deps.invokeGuardedTool(cleanName, safeArgs)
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
        search: (query = '', opts?: { limit?: number }) => {
          const q = typeof query === 'string' ? query.trim().toLowerCase() : ''
          const limit = Math.min(Math.max(Number(opts?.limit) || 20, 1), 50)
          const catalog = deps.listDispatchableCatalog()
          const filtered = catalog
            .filter((entry) => {
              if (!q) return true
              const hay = `${entry.name} ${entry.title} ${entry.description}`.toLowerCase()
              return hay.includes(q)
            })
          const matches = filtered.slice(0, limit)
            .map((entry) => ({
              tool: entry.name,
              title: entry.title,
              description: entry.description.slice(0, 180),
            }))
          return { total: filtered.length, matches }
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

        const cloned = safeCloneJson(rawResult, Math.min(deps.maxOutputChars, 40_000))
        const finalPayload = {
          ok: true,
          result: cloned,
          logs,
          callsCount: calls.length,
          calls,
          durationMs: Date.now() - startedAt,
        }
        const safeText = redactText(JSON.stringify(finalPayload, null, 2), extraSecrets).slice(0, deps.maxOutputChars)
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

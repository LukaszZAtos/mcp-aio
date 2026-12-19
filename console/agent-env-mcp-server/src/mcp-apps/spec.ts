import type { McpServer } from '@modelcontextprotocol/server'

/**
 * MCP Apps (extension `io.modelcontextprotocol/ui`, specification 2026-01-26).
 *
 * A tool advertises its view with `_meta.ui.resourceUri`, pointing at a
 * `ui://` resource whose `mimeType` is `text/html;profile=mcp-app`. The host
 * fetches that resource with `resources/read`, renders it in a sandboxed iframe
 * and forwards the tool result with `ui/notifications/tool-result`.
 *
 * The extension is optional. A host declares it in `capabilities.extensions`
 * during `initialize`, or in the per-request `_meta.clientCapabilities`
 * envelope on the 2026-07-28 revision:
 *
 *   { "extensions": { "io.modelcontextprotocol/ui": { "mimeTypes": ["text/html;profile=mcp-app"] } } }
 *
 * Only then does `tools/list` carry `_meta.ui`. A host that does not declare
 * the extension sees the same tools without that key and keeps the normal
 * text + `structuredContent` result.
 */
export const MCP_APPS_EXTENSION_ID = 'io.modelcontextprotocol/ui'
export const MCP_APPS_MIME_TYPE = 'text/html;profile=mcp-app'
export const MCP_APPS_PROTOCOL_VERSION = '2026-01-26'

export const MCP_APPS_RESOURCES = {
  serverStatus: 'ui://mcp-aio/server-status',
  diff: 'ui://mcp-aio/diff',
  budget: 'ui://mcp-aio/budget',
  tokenBudget: 'ui://mcp-aio/token-budget',
  oobApprovals: 'ui://mcp-aio/oob-approvals',
  approvalsTasks: 'ui://mcp-aio/approvals-tasks',
  memoryExplorer: 'ui://mcp-aio/memory-explorer',
  testInspector: 'ui://mcp-aio/test-inspector',
} as const

/** R220/R232: focused views registered next to the combined tool views. */
export const MCP_APPS_FOCUSED_RESOURCES = [
  MCP_APPS_RESOURCES.tokenBudget,
  MCP_APPS_RESOURCES.oobApprovals,
  MCP_APPS_RESOURCES.approvalsTasks,
  MCP_APPS_RESOURCES.memoryExplorer,
  MCP_APPS_RESOURCES.testInspector,
] as const

export const MCP_APPS_TOOL_RESOURCE: Record<string, string> = {
  mcp_apps_status: MCP_APPS_RESOURCES.serverStatus,
  mcp_apps_diff: MCP_APPS_RESOURCES.diff,
  mcp_apps_budget: MCP_APPS_RESOURCES.budget,
}

/**
 * R232: existing read-only tools that advertise the third wave of views.
 * `_meta.ui` is still stripped by `installMcpAppsToolMeta` for hosts without
 * the MCP Apps extension and for `AGENT_ENV_MCP_APPS=off`.
 */
export const MCP_APPS_ATTACHED_TOOL_RESOURCE: Record<string, string> = {
  task_list: MCP_APPS_RESOURCES.approvalsTasks,
  knowledge_context: MCP_APPS_RESOURCES.memoryExplorer,
  memory_list: MCP_APPS_RESOURCES.memoryExplorer,
  skill_list: MCP_APPS_RESOURCES.memoryExplorer,
  knowledge_vault_list: MCP_APPS_RESOURCES.memoryExplorer,
  rag_collections: MCP_APPS_RESOURCES.memoryExplorer,
  test_failures: MCP_APPS_RESOURCES.testInspector,
  sandbox_list: MCP_APPS_RESOURCES.testInspector,
}

export function mcpAppsAttachedMeta(tool: string): Record<string, unknown> | undefined {
  const resourceUri = MCP_APPS_ATTACHED_TOOL_RESOURCE[tool]
  if (!resourceUri) return undefined
  return { ui: { resourceUri, visibility: ['model', 'app'] } }
}

/** Server-side kill switch: `AGENT_ENV_MCP_APPS=off` keeps the tools text-only. */
export function mcpAppsEnabledByEnv(): boolean {
  const raw = (process.env.AGENT_ENV_MCP_APPS ?? '').trim().toLowerCase()
  return !(raw === 'off' || raw === '0' || raw === 'false' || raw === 'disabled')
}

/**
 * True only when the client lists `text/html;profile=mcp-app` under the MCP
 * Apps extension. A bare extension object without `mimeTypes`, or a list that
 * misses the HTML profile, is not support.
 */
export function clientDeclaresMcpApps(capabilities: unknown): boolean {
  if (!capabilities || typeof capabilities !== 'object') return false
  const extensions = (capabilities as Record<string, unknown>).extensions
  if (!extensions || typeof extensions !== 'object') return false
  const entry = (extensions as Record<string, unknown>)[MCP_APPS_EXTENSION_ID]
  if (!entry || typeof entry !== 'object') return false
  const mimeTypes = (entry as Record<string, unknown>).mimeTypes
  return Array.isArray(mimeTypes) && mimeTypes.includes(MCP_APPS_MIME_TYPE)
}

/** Reads `_meta.clientCapabilities` from a modern per-request envelope. */
export function requestDeclaredCapabilities(request: unknown): unknown {
  const record = (request ?? {}) as { params?: { _meta?: unknown }; _meta?: unknown }
  const meta = record.params?._meta ?? record._meta
  if (!meta || typeof meta !== 'object') return undefined
  return (meta as Record<string, unknown>)['io.modelcontextprotocol/clientCapabilities']
}

interface ToolMetaTool {
  name?: unknown
  _meta?: unknown
}

interface ToolListResult {
  tools?: unknown
  [key: string]: unknown
}

interface HandlerSeam {
  _requestHandlers?: Map<string, unknown>
  setRequestHandler: (method: string, handler: unknown) => void
  getClientCapabilities?: () => unknown
}

/**
 * Wraps the `tools/list` handler and keeps `_meta.ui` only for a host that
 * declared MCP Apps. The registered tool carries `_meta.ui`; the wrapper strips
 * just that key (and `_meta` when nothing else is left) for every other caller.
 *
 * Call it after `installDeterministicListings`, so the sorted, paged result is
 * filtered in place and the SDK still owns the encoding and cache hints.
 */
export function installMcpAppsToolMeta(server: McpServer, options: { mcpApps?: boolean } = {}): void {
  const low = (server as unknown as { server?: HandlerSeam }).server
  if (!low || !(low._requestHandlers instanceof Map)) {
    throw new Error('mcp-apps: the SDK no longer keeps its request handlers in _requestHandlers')
  }
  const previous = low._requestHandlers.get('tools/list')
  if (typeof previous !== 'function') return

  const supportsFor = (request: unknown): boolean => {
    if (!mcpAppsEnabledByEnv()) return false
    if (typeof options.mcpApps === 'boolean') return options.mcpApps
    const declared = requestDeclaredCapabilities(request)
    if (declared !== undefined) return clientDeclaresMcpApps(declared)
    if (typeof low.getClientCapabilities === 'function') {
      return clientDeclaresMcpApps(low.getClientCapabilities())
    }
    return false
  }

  const handler = async (request: unknown, context: unknown): Promise<unknown> => {
    const result = (await (previous as (r: unknown, c: unknown) => Promise<unknown>)(request, context)) as
      | ToolListResult
      | undefined
    if (!result || !Array.isArray(result.tools)) return result
    const supported = supportsFor(request)
    const tools = (result.tools as ToolMetaTool[]).map((tool) => {
      if (!tool || typeof tool !== 'object') return tool
      const meta = tool._meta
      if (!meta || typeof meta !== 'object') return tool
      const ui = (meta as Record<string, unknown>).ui
      if (!ui || typeof ui !== 'object' || typeof (ui as Record<string, unknown>).resourceUri !== 'string') {
        return tool
      }
      if (supported) return tool
      const { ui: _dropped, ...rest } = meta as Record<string, unknown>
      const clone = { ...tool } as ToolMetaTool
      if (Object.keys(rest).length > 0) clone._meta = rest
      else delete clone._meta
      return clone
    })
    return { ...result, tools }
  }
  low.setRequestHandler('tools/list', handler)
}

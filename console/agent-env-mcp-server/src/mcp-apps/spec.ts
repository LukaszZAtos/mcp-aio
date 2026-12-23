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

/**
 * R409 / T132: tool visibility shape from the MCP Apps 2026-01-26 spec.
 *
 * `_meta.ui.visibility` is an array of contexts that may see and call a tool:
 * - `['model', 'app']` (also the default when the field is absent) is a normal
 *   dual-visible tool;
 * - `['app']` is app-only: it is not model-facing, and only an app context can
 *   list or call it. Opt in per tool with `mcpAppsAppOnlyMeta(resourceUri)` or
 *   `mcpAppsUiMeta(resourceUri, { appOnly: true })`. Existing tools keep
 *   `MCP_APPS_DEFAULT_VISIBILITY` unchanged.
 */
export const MCP_APPS_VISIBILITY_MODEL = 'model'
export const MCP_APPS_VISIBILITY_APP = 'app'
export const MCP_APPS_DEFAULT_VISIBILITY = ['model', 'app'] as const
export const MCP_APPS_APP_ONLY_VISIBILITY = ['app'] as const
export type McpAppsVisibilityRole = (typeof MCP_APPS_DEFAULT_VISIBILITY)[number]

export function mcpAppsVisibility(options: { appOnly?: boolean } = {}): McpAppsVisibilityRole[] {
  return options.appOnly === true ? [...MCP_APPS_APP_ONLY_VISIBILITY] : [...MCP_APPS_DEFAULT_VISIBILITY]
}

/**
 * R427 / T155: ext-apps v2.2.0 `_meta.ui.entrypoints`. An entry declares that
 * the user may open the tool's View directly from the host UI; the host calls
 * the tool with `{}`. Only tools that accept `{}` and have a real View carry
 * an entrypoint. `global` is a starting point in the host's own app list.
 */
export interface McpAppsEntrypoint {
  type: string
  [key: string]: unknown
}

export const MCP_APPS_GLOBAL_ENTRYPOINT: McpAppsEntrypoint = { type: 'global' }

export const MCP_APPS_TOOL_ENTRYPOINTS: Record<string, readonly McpAppsEntrypoint[]> = {
  mcp_apps_status: [MCP_APPS_GLOBAL_ENTRYPOINT],
  mcp_apps_budget: [MCP_APPS_GLOBAL_ENTRYPOINT],
  task_list: [MCP_APPS_GLOBAL_ENTRYPOINT],
  memory_list: [MCP_APPS_GLOBAL_ENTRYPOINT],
  skill_list: [MCP_APPS_GLOBAL_ENTRYPOINT],
  knowledge_vault_list: [MCP_APPS_GLOBAL_ENTRYPOINT],
  rag_collections: [MCP_APPS_GLOBAL_ENTRYPOINT],
  test_failures: [MCP_APPS_GLOBAL_ENTRYPOINT],
  sandbox_list: [MCP_APPS_GLOBAL_ENTRYPOINT],
  secret_scan: [MCP_APPS_GLOBAL_ENTRYPOINT],
}

/** Copies the real entrypoints for one tool, or an empty list when it has none. */
export function mcpAppsEntrypointsFor(tool: string): McpAppsEntrypoint[] {
  return (MCP_APPS_TOOL_ENTRYPOINTS[tool] ?? []).map((entry) => ({ ...entry }))
}

export function mcpAppsUiMeta(
  resourceUri: string,
  options: { appOnly?: boolean; entrypoints?: readonly McpAppsEntrypoint[] } = {},
): { ui: { resourceUri: string; visibility: McpAppsVisibilityRole[]; entrypoints?: McpAppsEntrypoint[] } } {
  const ui: { resourceUri: string; visibility: McpAppsVisibilityRole[]; entrypoints?: McpAppsEntrypoint[] } = {
    resourceUri,
    visibility: mcpAppsVisibility(options),
  }
  if (options.entrypoints !== undefined) {
    const entrypoints = options.entrypoints.map((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.type !== 'string' || entry.type.length === 0) {
        throw new Error('mcp-apps: entrypoint must be an object with a non-empty string type')
      }
      return { ...entry }
    })
    if (entrypoints.length > 0) ui.entrypoints = entrypoints
  }
  return { ui }
}

/** Opt-in helper for an app-only tool: `_meta.ui.visibility` becomes `['app']`. */
export function mcpAppsAppOnlyMeta(resourceUri: string): {
  ui: { resourceUri: string; visibility: McpAppsVisibilityRole[] }
} {
  return mcpAppsUiMeta(resourceUri, { appOnly: true })
}

export interface McpAppsToolVisibilityState {
  /** True when the tool explicitly carries `_meta.ui.visibility`. */
  declared: boolean
  /** False when `visibility` is present but is not an array of strings. */
  valid: boolean
  /** Effective roles; absent defaults to `['model', 'app']`. */
  visibility: string[]
  /** True when the tool can be called by an app but not by the model. */
  appOnly: boolean
  /** True when a model-facing tools/list may include the tool. */
  modelVisible: boolean
  /** True when an app-context tools/list may include the tool. */
  appVisible: boolean
}

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/**
 * Reads `_meta.ui.visibility` from a tool definition or registration config.
 * Absent visibility defaults to `['model', 'app']` (spec 2026-01-26 and the
 * Inspector app-visibility advisory GHSA-6977-jcvm-w66h). Malformed visibility
 * fails closed for both contexts.
 */
export function mcpAppsToolVisibility(tool: unknown): McpAppsToolVisibilityState {
  const toolRecord = objectRecord(tool)
  const meta = objectRecord(toolRecord?._meta)
  const ui = objectRecord(meta?.ui)
  if (!ui || !Object.prototype.hasOwnProperty.call(ui, 'visibility')) {
    return {
      declared: false,
      valid: true,
      visibility: [...MCP_APPS_DEFAULT_VISIBILITY],
      appOnly: false,
      modelVisible: true,
      appVisible: true,
    }
  }
  const raw = ui.visibility
  if (!Array.isArray(raw) || raw.some((entry) => typeof entry !== 'string')) {
    return {
      declared: true,
      valid: false,
      visibility: [],
      appOnly: false,
      modelVisible: false,
      appVisible: false,
    }
  }
  const visibility = [...new Set(raw as string[])]
  const modelVisible = visibility.includes(MCP_APPS_VISIBILITY_MODEL)
  const appVisible = visibility.includes(MCP_APPS_VISIBILITY_APP)
  return {
    declared: true,
    valid: true,
    visibility,
    appOnly: appVisible && !modelVisible,
    modelVisible,
    appVisible,
  }
}

/** True when a tools/list entry may be shown in the requested context. */
export function mcpAppsToolVisibleInContext(tool: unknown, appContext: boolean): boolean {
  const state = mcpAppsToolVisibility(tool)
  return appContext ? state.appVisible : state.modelVisible
}

/** Filters tools/list entries for a model context or an app context. */
export function filterMcpAppsToolsForContext<T>(tools: readonly T[], appContext: boolean): T[] {
  return tools.filter((tool) => {
    if (!tool || typeof tool !== 'object') return true
    return mcpAppsToolVisibleInContext(tool, appContext)
  })
}

function requestMetaOf(request: unknown): unknown {
  const record = objectRecord(request)
  const params = objectRecord(record?.params)
  return params?._meta ?? record?._meta
}

/**
 * True when a tools/list request carries the host-attested app-origin marker
 * proposed in ext-apps issue #738 (`initiator: "app"`). Without the marker a
 * request is model-facing, so app-only tools stay hidden.
 */
export function isAppUiToolsRequest(request: unknown): boolean {
  const meta = objectRecord(requestMetaOf(request))
  const extension = objectRecord(meta?.[MCP_APPS_EXTENSION_ID])
  return extension?.initiator === 'app'
}

/**
 * R305 / T82: display-mode metadata on the UI resource `_meta.ui`.
 *
 * `availableDisplayModes` and `preferredDisplayMode` are defined in ext-apps
 * v2.2.0 (released 2026-12-16, PR #845) and in the draft specification
 * (`specification/draft/apps.mdx`). The stable 2026-01-26 specification still
 * declares display modes only through `appCapabilities.availableDisplayModes`,
 * and ext-apps marks that field deprecated while keeping it as the host
 * fallback. Removing the two resource fields is a one-line change: set this
 * constant to false (the fields then disappear from resources/list and
 * resources/read).
 */
export const MCP_APPS_RESOURCE_DISPLAY_MODE_META = true

/** ext-apps v2.2.0 `McpUiDisplayModeSchema` allowed values. */
export const MCP_APPS_DISPLAY_MODE_VALUES = ['inline', 'fullscreen', 'pip'] as const
export type McpUiDisplayMode = (typeof MCP_APPS_DISPLAY_MODE_VALUES)[number]

/**
 * Modes our views can actually serve. The views send the same list as the
 * deprecated `appCapabilities.availableDisplayModes` fallback in `ui/initialize`.
 * `pip` is not advertised because no view implements picture-in-picture.
 */
export const MCP_APPS_SUPPORTED_DISPLAY_MODES: readonly McpUiDisplayMode[] = ['inline', 'fullscreen']
export const MCP_APPS_PREFERRED_DISPLAY_MODE: McpUiDisplayMode = 'inline'

export interface McpAppsDisplayModeMeta {
  availableDisplayModes: McpUiDisplayMode[]
  preferredDisplayMode: McpUiDisplayMode
}

/**
 * Builds and validates the display-mode metadata for `_meta.ui`. Unknown
 * display modes and a preferred mode outside `availableDisplayModes` are
 * rejected, never passed through to a host.
 */
export function mcpAppsDisplayModeMeta(
  modes: readonly string[] = MCP_APPS_SUPPORTED_DISPLAY_MODES,
  preferred: string = MCP_APPS_PREFERRED_DISPLAY_MODE,
): McpAppsDisplayModeMeta {
  const allowed = MCP_APPS_DISPLAY_MODE_VALUES as readonly string[]
  if (!Array.isArray(modes) || modes.length === 0) {
    throw new Error('mcp-apps: availableDisplayModes must be a non-empty array')
  }
  const unknown = modes.filter((mode) => !allowed.includes(mode))
  if (unknown.length > 0) {
    throw new Error(`mcp-apps: unknown display mode: ${unknown.join(', ')}`)
  }
  if (!allowed.includes(preferred)) {
    throw new Error(`mcp-apps: unknown preferred display mode: ${preferred}`)
  }
  const unique = [...new Set(modes)]
  if (!unique.includes(preferred)) {
    throw new Error(`mcp-apps: preferred display mode ${preferred} is not in availableDisplayModes`)
  }
  return {
    availableDisplayModes: unique as McpUiDisplayMode[],
    preferredDisplayMode: preferred as McpUiDisplayMode,
  }
}

export const MCP_APPS_RESOURCES = {
  serverStatus: 'ui://mcp-aio/server-status',
  diff: 'ui://mcp-aio/diff',
  budget: 'ui://mcp-aio/budget',
  tokenBudget: 'ui://mcp-aio/token-budget',
  oobApprovals: 'ui://mcp-aio/oob-approvals',
  approvalsTasks: 'ui://mcp-aio/approvals-tasks',
  memoryExplorer: 'ui://mcp-aio/memory-explorer',
  testInspector: 'ui://mcp-aio/test-inspector',
  codeHealth: 'ui://mcp-aio/code-health',
  securityScan: 'ui://mcp-aio/security-scan',
} as const

/** R220/R232/R477: focused views registered next to the combined tool views. */
export const MCP_APPS_FOCUSED_RESOURCES = [
  MCP_APPS_RESOURCES.tokenBudget,
  MCP_APPS_RESOURCES.oobApprovals,
  MCP_APPS_RESOURCES.approvalsTasks,
  MCP_APPS_RESOURCES.memoryExplorer,
  MCP_APPS_RESOURCES.testInspector,
  MCP_APPS_RESOURCES.codeHealth,
  MCP_APPS_RESOURCES.securityScan,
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
  code_health: MCP_APPS_RESOURCES.codeHealth,
  secret_scan: MCP_APPS_RESOURCES.securityScan,
}

export function mcpAppsAttachedMeta(
  tool: string,
  options: { appOnly?: boolean } = {},
): Record<string, unknown> | undefined {
  const resourceUri = MCP_APPS_ATTACHED_TOOL_RESOURCE[tool]
  if (!resourceUri) return undefined
  return mcpAppsUiMeta(resourceUri, { ...options, entrypoints: mcpAppsEntrypointsFor(tool) })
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
  const meta = requestMetaOf(request)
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
    const appContext = isAppUiToolsRequest(request)
    const visibleTools = filterMcpAppsToolsForContext(result.tools as ToolMetaTool[], appContext)
    const tools = visibleTools.map((tool) => {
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

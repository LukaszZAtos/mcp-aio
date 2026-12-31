import { AsyncLocalStorage } from 'node:async_hooks'
import type { ProductLang } from './product-i18n.js'
import type { UserLanguageContext } from './user-language.js'

// Keep context intact even when a host bundles the tool handlers separately.
// Share the storage handles in this JS realm, never the active request values.
export interface McpMeteringAttribution {
  method: string
  name: string | null
  source: 'header' | 'body-fallback' | 'header-mismatch'
  mismatch: boolean
  headerMethod: string | null
  headerName: string | null
  bodyMethod: string | null
  bodyName: string | null
}

const key = Symbol.for('mcp-aio.request-storage.v1')
function createStorage() {
  return {
    signal: new AsyncLocalStorage<AbortSignal>(),
    meta: new AsyncLocalStorage<Record<string, unknown>>(),
    language: new AsyncLocalStorage<ProductLang>(),
    userLanguage: new AsyncLocalStorage<UserLanguageContext>(),
    headers: new AsyncLocalStorage<{
      mcpMethodHeader?: string | null
      mcpNameHeader?: string | null
      toolGate?: Record<string, unknown>
      metering?: McpMeteringAttribution
    }>(),
  }
}

const realm = globalThis as typeof globalThis & { [key]?: ReturnType<typeof createStorage> }
export const requestStorage = realm[key] ??= createStorage()

export function runWithMcpHeaders<T>(
  state: {
    mcpMethodHeader?: string | null
    mcpNameHeader?: string | null
    toolGate?: Record<string, unknown>
    metering?: McpMeteringAttribution
  },
  fn: () => T,
): T {
  return requestStorage.headers.run(state, fn)
}

/** R582: per-request metering for the tool description/metadata gate (advisory, no new blocking). */
export function setCurrentToolGateMetering(value: Record<string, unknown> | null): void {
  const state = requestStorage.headers.getStore()
  if (state) state.toolGate = value ?? undefined
}

export function currentToolGateMetering(): Record<string, unknown> | null {
  return requestStorage.headers.getStore()?.toolGate ?? null
}

/** R583: SEP-2243 header-keyed metering attribution for the current request. */
export function currentMeteringAttribution(): McpMeteringAttribution | null {
  return requestStorage.headers.getStore()?.metering ?? null
}

/** SEP-2243 headers captured from the HTTP request, alongside the JSON-RPC body. */
export function currentMcpHeaderFields(): Record<string, string> {
  const state = requestStorage.headers.getStore()
  const fields: Record<string, string> = {}
  if (state?.mcpMethodHeader) fields.mcpMethodHeader = state.mcpMethodHeader
  if (state?.mcpNameHeader) fields.mcpNameHeader = state.mcpNameHeader
  return fields
}

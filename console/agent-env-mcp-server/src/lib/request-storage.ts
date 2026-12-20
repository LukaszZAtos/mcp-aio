import { AsyncLocalStorage } from 'node:async_hooks'
import type { ProductLang } from './product-i18n.js'

// server.mjs and lazy tools.cjs evaluate separate copies of this module.
// Share the storage handles in this JS realm, never the active request values.
const key = Symbol.for('mcp-aio.request-storage.v1')
function createStorage() {
  return {
    signal: new AsyncLocalStorage<AbortSignal>(),
    meta: new AsyncLocalStorage<Record<string, unknown>>(),
    language: new AsyncLocalStorage<ProductLang>(),
  }
}

const realm = globalThis as typeof globalThis & { [key]?: ReturnType<typeof createStorage> }
export const requestStorage = realm[key] ??= createStorage()

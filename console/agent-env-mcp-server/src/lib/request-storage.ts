import { AsyncLocalStorage } from 'node:async_hooks'
import type { ProductLang } from './product-i18n.js'
import type { UserLanguageContext } from './user-language.js'

// Keep context intact even when a host bundles the tool handlers separately.
// Share the storage handles in this JS realm, never the active request values.
const key = Symbol.for('mcp-aio.request-storage.v1')
function createStorage() {
  return {
    signal: new AsyncLocalStorage<AbortSignal>(),
    meta: new AsyncLocalStorage<Record<string, unknown>>(),
    language: new AsyncLocalStorage<ProductLang>(),
    userLanguage: new AsyncLocalStorage<UserLanguageContext>(),
  }
}

const realm = globalThis as typeof globalThis & { [key]?: ReturnType<typeof createStorage> }
export const requestStorage = realm[key] ??= createStorage()

import { AsyncLocalStorage } from 'node:async_hooks'

import type { ProductLang } from './product-i18n.js'

/**
 * Language of the current MCP request. The console sets it from `?lang=` or
 * `Accept-Language`; stdio and direct in-process calls get English.
 */
const requestLangStorage = new AsyncLocalStorage<ProductLang>()

export function runWithRequestLang<T>(lang: ProductLang | undefined, fn: () => T): T {
  return lang ? requestLangStorage.run(lang, fn) : fn()
}

export function currentRequestLang(): ProductLang {
  return requestLangStorage.getStore() ?? 'en'
}

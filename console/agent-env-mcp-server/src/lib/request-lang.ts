import { requestStorage } from './request-storage.js'

import type { ProductLang } from './product-i18n.js'

/**
 * Language of the current MCP request. The console sets it from `?lang=` or
 * `Accept-Language`; stdio and direct in-process calls get English.
 */
const requestLangStorage = requestStorage.language

export function runWithRequestLang<T>(lang: ProductLang | undefined, fn: () => T): T {
  return lang ? requestLangStorage.run(lang, fn) : fn()
}

export function currentRequestLang(): ProductLang {
  return requestLangStorage.getStore() ?? 'en'
}

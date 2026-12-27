import { requestStorage } from './request-storage.js'

import type { ProductLang } from './product-i18n.js'
import type { UserLanguageContext } from './user-language.js'

/**
 * Language of the current MCP request. The console sets it from `?lang=` or
 * `Accept-Language`; stdio and direct in-process calls get English.
 */
const requestLangStorage = requestStorage.language
const userLanguageStorage = requestStorage.userLanguage

export function runWithRequestLang<T>(lang: ProductLang | undefined, fn: () => T): T {
  return lang ? requestLangStorage.run(lang, fn) : fn()
}

export function currentRequestLang(): ProductLang {
  return requestLangStorage.getStore() ?? 'en'
}

/** R548: request-scoped SEP-2792 language context (present only with MCP_USER_LANGUAGE=on). */
export function runWithUserLanguage<T>(context: UserLanguageContext | undefined, fn: () => T): T {
  return context ? userLanguageStorage.run(context, fn) : fn()
}

export function currentUserLanguage(): UserLanguageContext | null {
  return userLanguageStorage.getStore() ?? null
}

/** Selected language when the flag path is active, otherwise null. */
export function activeUserLanguage(): ProductLang | null {
  const context = userLanguageStorage.getStore()
  return context?.enabled ? context.lang : null
}

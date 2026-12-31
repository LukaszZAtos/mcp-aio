/**
 * R588: SEP-2792 localization of tool, prompt and resource titles and
 * descriptions. The English source text is the key; the catalog carries all
 * six languages with no gaps. Names, URIs, schema keys and enum values never
 * change — only `title` and `description` are replaced.
 */
import { readFileSync } from 'node:fs'
import type { McpServer } from '@modelcontextprotocol/server'

import { currentUserLanguage } from './request-lang.js'
import { withContentLanguage, USER_LANGUAGES, type UserLanguageContext } from './user-language.js'
import type { ProductLang } from './product-i18n.js'

export type LocalizedText = Record<ProductLang, string>

export interface LocalizedEntry {
  title?: LocalizedText
  description?: LocalizedText
  arguments?: Record<string, LocalizedText>
}

export interface ToolLanguageCatalog {
  version: number
  languages: ProductLang[]
  tools: Record<string, LocalizedEntry>
  prompts: Record<string, LocalizedEntry>
  resources: Record<string, LocalizedEntry>
  resourceTemplates: Record<string, LocalizedEntry>
}

const CATALOG = JSON.parse(
  readFileSync(new URL('./tool-language-catalog.json', import.meta.url), 'utf8'),
) as ToolLanguageCatalog

export const TOOL_LANGUAGE_LANGUAGES: readonly ProductLang[] = USER_LANGUAGES
export const TOOL_LANGUAGE_SAMPLES = ['memory_set', 'fs_read', 'env_overview', 'capability_lookup'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function localizedField(field: LocalizedText | undefined, lang: ProductLang): string | undefined {
  if (!field) return undefined
  return field[lang] ?? field.en
}

/** Localizes one tool listing item; name, schema, annotations and icons stay untouched. */
export function localizeToolItem<T extends Record<string, unknown>>(item: T, lang: ProductLang): T {
  if (lang === 'en') return item
  const name = typeof item.name === 'string' ? item.name : ''
  const entry = CATALOG.tools[name]
  if (!entry) return item
  const title = localizedField(entry.title, lang)
  const description = localizedField(entry.description, lang)
  return {
    ...item,
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
  }
}

export function localizePromptItem<T extends Record<string, unknown>>(item: T, lang: ProductLang): T {
  if (lang === 'en') return item
  const name = typeof item.name === 'string' ? item.name : ''
  const entry = CATALOG.prompts[name]
  if (!entry) return item
  const title = localizedField(entry.title, lang)
  const description = localizedField(entry.description, lang)
  const args = Array.isArray(item.arguments)
    ? (item.arguments as Array<Record<string, unknown>>).map((arg) => {
        const argName = typeof arg.name === 'string' ? arg.name : ''
        const argDesc = localizedField(entry.arguments?.[argName], lang)
        return argDesc !== undefined ? { ...arg, description: argDesc } : arg
      })
    : item.arguments
  return {
    ...item,
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(Array.isArray(item.arguments) ? { arguments: args } : {}),
  }
}

/** Localizes a resource listing item by its exact URI. */
export function localizeResourceItem<T extends Record<string, unknown>>(item: T, lang: ProductLang): T {
  if (lang === 'en') return item
  const uri = typeof item.uri === 'string' ? item.uri : ''
  const entry = CATALOG.resources[uri]
  if (!entry) return item
  const title = localizedField(entry.title, lang)
  const description = localizedField(entry.description, lang)
  return {
    ...item,
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
  }
}

/** Localizes a resource template by its URI template. */
export function localizeResourceTemplateItem<T extends Record<string, unknown>>(item: T, lang: ProductLang): T {
  if (lang === 'en') return item
  const uriTemplate = typeof item.uriTemplate === 'string' ? item.uriTemplate : ''
  const entry = CATALOG.resourceTemplates[uriTemplate]
  if (!entry) return item
  const title = localizedField(entry.title, lang)
  const description = localizedField(entry.description, lang)
  return {
    ...item,
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
  }
}

/** Localizes the optional description of a `prompts/get` result. */
export function localizePromptGetResult<T>(result: T, promptName: string, lang: ProductLang): T {
  if (lang === 'en' || !isRecord(result)) return result
  const entry = CATALOG.prompts[promptName]
  const description = localizedField(entry?.description, lang)
  if (description === undefined) return result
  return { ...result, description } as T
}

export function toolLanguageCatalogSummary(): {
  languages: readonly ProductLang[]
  tools: number
  prompts: number
  resources: number
  resourceTemplates: number
} {
  return {
    languages: TOOL_LANGUAGE_LANGUAGES,
    tools: Object.keys(CATALOG.tools).length,
    prompts: Object.keys(CATALOG.prompts).length,
    resources: Object.keys(CATALOG.resources).length,
    resourceTemplates: Object.keys(CATALOG.resourceTemplates).length,
  }
}

export function isSupportedToolLanguage(value: string | null | undefined): value is ProductLang {
  return typeof value === 'string' && (TOOL_LANGUAGE_LANGUAGES as readonly string[]).includes(value)
}

/** One tool as an agent sees it after language negotiation. */
export function localizedToolPreview(
  name: string,
  lang: ProductLang,
): { name: string; title: string; description: string; contentLanguage: ProductLang } | null {
  const entry = CATALOG.tools[name]
  if (!entry) return null
  return {
    name,
    title: localizedField(entry.title, lang) ?? '',
    description: localizedField(entry.description, lang) ?? '',
    contentLanguage: lang,
  }
}

export function toolLanguageSamples(
  lang: ProductLang,
): Array<{ name: string; title: string; description: string; contentLanguage: ProductLang }> {
  return TOOL_LANGUAGE_SAMPLES.map((name) => localizedToolPreview(name, lang)).filter(
    (item): item is NonNullable<typeof item> => item !== null,
  )
}

interface HandlerSeam {
  _requestHandlers?: Map<string, unknown>
  setRequestHandler: (method: string, handler: unknown) => void
}

/**
 * Wraps the list/get handlers installed by the SDK and list-order: localizes
 * titles/descriptions for the request language and adds `contentLanguage` to
 * the result `_meta`. With the language context disabled (flag off) it is a
 * no-op, so old behavior stays byte-identical.
 */
export function installLocalizedListings(server: McpServer): void {
  const low = (server as unknown as { server?: HandlerSeam }).server
  if (!low || !(low._requestHandlers instanceof Map)) return
  const wrap = (
    method: string,
    transform: (result: Record<string, unknown>, request: Record<string, unknown>) => Record<string, unknown>,
  ): void => {
    const previous = low._requestHandlers?.get(method)
    if (typeof previous !== 'function') return
    const handler = async (request: unknown, context: unknown): Promise<unknown> => {
      const raw = (await (previous as (r: unknown, c: unknown) => Promise<unknown>)(request, context)) as
        | Record<string, unknown>
        | undefined
      const langContext = currentUserLanguage()
      if (!langContext?.enabled || !isRecord(raw)) return raw
      const params = isRecord(request) && isRecord(request.params) ? request.params : {}
      const localized = transform(raw, params)
      return withContentLanguage(localized, langContext)
    }
    low.setRequestHandler(method, handler)
  }
  wrap('tools/list', (result) => {
    const lang = (currentUserLanguage()?.lang ?? 'en') as ProductLang
    if (!Array.isArray(result.tools)) return result
    return { ...result, tools: (result.tools as Array<Record<string, unknown>>).map((item) => localizeToolItem(item, lang)) }
  })
  wrap('prompts/list', (result) => {
    const lang = (currentUserLanguage()?.lang ?? 'en') as ProductLang
    if (!Array.isArray(result.prompts)) return result
    return {
      ...result,
      prompts: (result.prompts as Array<Record<string, unknown>>).map((item) => localizePromptItem(item, lang)),
    }
  })
  wrap('resources/list', (result) => {
    const lang = (currentUserLanguage()?.lang ?? 'en') as ProductLang
    if (!Array.isArray(result.resources)) return result
    return {
      ...result,
      resources: (result.resources as Array<Record<string, unknown>>).map((item) => localizeResourceItem(item, lang)),
    }
  })
  wrap('resources/templates/list', (result) => {
    const lang = (currentUserLanguage()?.lang ?? 'en') as ProductLang
    if (!Array.isArray(result.resourceTemplates)) return result
    return {
      ...result,
      resourceTemplates: (result.resourceTemplates as Array<Record<string, unknown>>).map((item) =>
        localizeResourceTemplateItem(item, lang),
      ),
    }
  })
  wrap('prompts/get', (result, request) => {
    const lang = (currentUserLanguage()?.lang ?? 'en') as ProductLang
    const name = typeof request.name === 'string' ? request.name : ''
    return localizePromptGetResult(result, name, lang)
  })
  wrap('resources/read', (result) => result)
}

export type { UserLanguageContext }

/*
  Browser metadata helpers that the first paint needs. The heavier JSON-LD
  builders stay in seo.ts and load on a language switch or with the lazy copy.
*/
export type SeoLang = 'en' | 'de' | 'es' | 'fr' | 'uk' | 'pl'

export const SITE = 'https://mcp-aio.freebuff.site'
export const SEO_LANGS: SeoLang[] = ['en', 'de', 'es', 'fr', 'uk', 'pl']

export const langPath = (lang: SeoLang) => (lang === 'en' ? '/' : `/?lang=${lang}`)

export function canonicalUrl(lang: SeoLang, path = '/'): string {
  const clean = path.replace(/\/+$/, '') || '/'
  return `${SITE}${clean}${lang === 'en' ? '' : `?lang=${lang}`}`
}

export const BUILD_ID_META = 'mcp-aio-build'
export const STRUCTURED_DATA_IDS = ['jsonld-app', 'jsonld-faq', 'jsonld-breadcrumb', 'jsonld-website'] as const
export type StructuredDataId = (typeof STRUCTURED_DATA_IDS)[number]

/* `</script>` cannot appear inside an inline JSON-LD script. */
export const jsonLdText = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c')

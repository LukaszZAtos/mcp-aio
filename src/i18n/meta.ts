/*
  Browser metadata helpers that the first paint needs. The heavier JSON-LD
  builders stay in seo.ts and load on a language switch or with the lazy copy.
*/
export type SeoLang = 'en' | 'de' | 'es' | 'fr' | 'uk' | 'pl'

export const SITE = 'https://mcp-aio.freebuff.site'
export const SEO_LANGS: SeoLang[] = ['en', 'de', 'es', 'fr', 'uk', 'pl']

export const langPath = (lang: SeoLang) => (lang === 'en' ? '/' : `/?lang=${lang}`)

/*
  Every language has a real address of the same page: `/` for English and
  `/<lang>/` for each translation. The query form (`/?lang=xx`) still works and
  stays the canonical URL in metadata.
*/
const PATH_LANG = /^\/(en|de|es|fr|uk|pl)\/?$/i

export function langFromPath(pathname: string): SeoLang | null {
  const match = PATH_LANG.exec(pathname)
  return match ? (match[1]!.toLowerCase() as SeoLang) : null
}

export function isHomePath(pathname: string): boolean {
  return pathname === '/' || pathname === '' || langFromPath(pathname) !== null
}

/* The address after a language switch: keep the hash and other query keys. */
export function languageUrl(href: string, lang: SeoLang): string {
  const url = new URL(href)
  if (langFromPath(url.pathname)) {
    url.pathname = lang === 'en' ? '/' : `/${lang}/`
    url.searchParams.delete('lang')
  } else if (lang === 'en') {
    url.searchParams.delete('lang')
  } else {
    url.searchParams.set('lang', lang)
  }
  return `${url.pathname}${url.search}${url.hash}`
}

export function canonicalUrl(lang: SeoLang, path = '/'): string {
  const clean = path.replace(/\/+$/, '') || '/'
  return `${SITE}${clean}${lang === 'en' ? '' : `?lang=${lang}`}`
}

export const BUILD_ID_META = 'mcp-aio-build'
export const STRUCTURED_DATA_IDS = ['jsonld-app', 'jsonld-faq', 'jsonld-breadcrumb', 'jsonld-website'] as const
export type StructuredDataId = (typeof STRUCTURED_DATA_IDS)[number]

/* `</script>` cannot appear inside an inline JSON-LD script. */
export const jsonLdText = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c')

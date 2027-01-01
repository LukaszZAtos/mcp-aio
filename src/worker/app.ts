import { HERO_AVIF_WIDTHS, HERO_BASE } from '../content'
import { de } from '../i18n/de'
import { en, type Copy } from '../i18n/en'
import { es } from '../i18n/es'
import { fr } from '../i18n/fr'
import { pl } from '../i18n/pl'
import type { SeoLang } from '../i18n/seo'
import { canonicalUrl, injectStructuredDataHtml } from '../i18n/seo'
import { isHomePath, langFromPath } from '../i18n/meta'
import { STRUCTURED_DATA } from '../i18n/structured-data.generated'
import { uk } from '../i18n/uk'

/*
  The asset handler from the Worker, kept free of the Hono wrapper so it can
  run without the framework in unit tests. For a one-page site the same
  index.html serves every language, so the Worker localizes the head, canonical
  URL and JSON-LD in the HTML before sending it to a crawler or a first paint;
  the browser still hydrates the same page and keeps the switcher working.
*/
export type WorkerEnv = { ASSETS: { fetch: (request: Request) => Promise<Response> } }

const CATALOGS: Record<SeoLang, Copy> = { en, de, es, fr, uk, pl }
const isSeoLang = (value: string | null): value is Exclude<SeoLang, 'en'> => value === 'de' || value === 'es' || value === 'fr' || value === 'uk' || value === 'pl'

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function setMeta(html: string, attr: 'name' | 'property', key: string, value: string): string {
  const pattern = new RegExp(`<meta ${attr}="${escapeRegExp(key)}" content="[^"]*"\\s*/?>`)
  return html.replace(pattern, `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`)
}

function localizeHeroPreload(html: string, lang: SeoLang): string {
  const srcset = HERO_AVIF_WIDTHS.map((width) => `/images/resp/${HERO_BASE}${lang}-${width}.avif ${width}w`).join(', ')
  return html.replace(/<link\b[^>]*\bid=(?:"hero-preload"|'hero-preload'|hero-preload)(?=[\s/>])[^>]*>/i, (tag) => {
    if (!/\bimagesrcset=(?:"[^"]*"|'[^']*')/i.test(tag)) return tag
    return tag.replace(/\bimagesrcset=(?:"[^"]*"|'[^']*')/i, `imagesrcset="${escapeHtml(srcset)}"`)
  })
}

function localizeHtml(html: string, lang: Exclude<SeoLang, 'en'>, t: Copy, path: string): string {
  const canonical = canonicalUrl(lang, path)
  let out = html
    .replace(/<html lang="[^"]*">/, `<html lang="${lang}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(t.meta.title)}</title>`)
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${escapeHtml(canonical)}$2`)

  out = setMeta(out, 'name', 'description', t.meta.description)
  out = setMeta(out, 'property', 'og:locale', t.meta.locale)
  out = setMeta(out, 'property', 'og:url', canonical)
  out = setMeta(out, 'property', 'og:title', t.meta.title)
  out = setMeta(out, 'property', 'og:description', t.meta.description)
  out = setMeta(out, 'property', 'og:image:alt', t.meta.imageAlt)
  out = setMeta(out, 'name', 'twitter:title', t.meta.title)
  out = setMeta(out, 'name', 'twitter:description', t.meta.description)
  out = setMeta(out, 'name', 'twitter:image:alt', t.meta.imageAlt)
  out = localizeHeroPreload(out, lang)
  return injectStructuredDataHtml(out, STRUCTURED_DATA[lang])
}

export async function handleAssetRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const query = url.searchParams.get('lang')?.toLowerCase() ?? null
  const lang: SeoLang = isSeoLang(query) ? query : langFromPath(path) ?? 'en'
  const asset = path.startsWith('/assets/') || path.startsWith('/fonts/') || path.startsWith('/images/')

  let res: Response
  if (asset || lang === 'en') {
    res = await env.ASSETS.fetch(request)
  } else {
    /* Read the HTML uncompressed so the head and JSON-LD can be localized. */
    const requestHeaders = new Headers(request.headers)
    requestHeaders.set('accept-encoding', 'identity')
    res = await env.ASSETS.fetch(new Request(request.url, { method: request.method, headers: requestHeaders }))
  }

  const headers = new Headers(res.headers)
  const type = headers.get('content-type') ?? ''

  if (asset) {
    /* Fingerprinted JS, fonts and images never change at the same URL. */
    headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  } else if (type.startsWith('text/html')) {
    if (lang !== 'en') {
      const html = await res.text()
      headers.delete('content-encoding')
      headers.delete('content-length')
      headers.set('Content-Type', 'text/html; charset=utf-8')
      headers.set('Content-Language', lang)
      headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
      return new Response(localizeHtml(html, lang, CATALOGS[lang], isHomePath(path) ? '/' : path), {
        status: res.status,
        statusText: res.statusText,
        headers,
      })
    }
    /* Let the edge keep the page briefly so a run does not hit the origin on
       every request, while a deploy still shows up within a minute. */
    headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
  }

  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

import { SITE_BUILD_ID } from '../build-id'
import { REPO } from '../shell-content'
import { PRODUCT } from '../product'
import { BUILD_ID_META, canonicalUrl, jsonLdText, type SeoLang, type StructuredDataId } from './meta'
import type { Copy } from './en'

export {
  BUILD_ID_META,
  SEO_LANGS,
  SITE,
  STRUCTURED_DATA_IDS,
  canonicalUrl,
  jsonLdText,
  langPath,
  type SeoLang,
  type StructuredDataId,
} from './meta'

/*
  One set of SEO facts for the browser, the Worker and the static HTML. The
  language variants stay on the single page as `?lang=de|es|fr|uk|pl`, the
  address the switcher has always used and the one the section hashes already
  share. English is the default at `/` and x-default; every variant has a
  self-canonical and all six plus x-default are listed in the sitemap and
  hreflang links.

  The JSON-LD builders below are the only place that turns a language copy into
  structured data. `scripts/generate-structured-data.ts` snapshots every
  language into `structured-data.generated.ts`; the build injects the English
  snapshot into `<head>`, the Worker injects the requested language for SSR and
  the browser keeps the same four scripts in sync after a language switch.
  The product version comes from `PRODUCT.version`, generated from
  `console/package.json` by `scripts/product-version.mjs`; it is never typed
  by hand in the structured data module or in `index.html`.
*/
export function injectBuildIdHtml(html: string): string {
  const tag = `<meta name="${BUILD_ID_META}" content="${SITE_BUILD_ID}" />`
  const pattern = new RegExp(`[ \\t]*<meta\\s+name="${BUILD_ID_META}"[^>]*>[ \\t]*\\n?`, 'i')
  const withoutOld = html.replace(pattern, '')
  const closing = withoutOld.indexOf('</head>')
  if (closing < 0) return withoutOld
  return `${withoutOld.slice(0, closing)}    ${tag}\n${withoutOld.slice(closing)}`
}

export type SoftwareApplicationLd = {
  '@context': 'https://schema.org'
  '@type': 'SoftwareApplication'
  name: string
  description: string
  applicationCategory: 'DeveloperApplication'
  operatingSystem: string
  softwareVersion: string
  url: string
  license: 'MIT'
  sameAs: string[]
  codeRepository: string
  inLanguage: SeoLang
}

export type FaqPageLd = {
  '@context': 'https://schema.org'
  '@type': 'FAQPage'
  inLanguage: SeoLang
  mainEntity: Array<{
    '@type': 'Question'
    name: string
    acceptedAnswer: {
      '@type': 'Answer'
      text: string
    }
  }>
}

export type BreadcrumbListLd = {
  '@context': 'https://schema.org'
  '@type': 'BreadcrumbList'
  inLanguage: SeoLang
  itemListElement: Array<{
    '@type': 'ListItem'
    position: number
    name: string
    item: string
  }>
}

export type WebSiteLd = {
  '@context': 'https://schema.org'
  '@type': 'WebSite'
  name: string
  description: string
  url: string
  inLanguage: SeoLang
}

export type StructuredDataDocument = SoftwareApplicationLd | FaqPageLd | BreadcrumbListLd | WebSiteLd
export type StructuredDataEntry = { id: StructuredDataId; data: StructuredDataDocument }

/*
  The product is the hosted MCP server; it is not a desktop application tied to
  one operating system. `#pricing` measures token costs and labels the USD
  figure as an estimate; it advertises no free monetary plan and no fixed
  price, so there is no currency to quote in an Offer. `offers` is therefore
  deliberately left out.
*/
export const OPERATING_SYSTEM = 'Cloud'
export const SOFTWARE_LICENSE = 'MIT'

export function softwareApplicationLd(lang: SeoLang, t: Pick<Copy, 'brand' | 'meta'>, path = '/'): SoftwareApplicationLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: t.brand.name,
    description: t.meta.description,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: OPERATING_SYSTEM,
    softwareVersion: PRODUCT.version,
    url: canonicalUrl(lang, path),
    license: SOFTWARE_LICENSE,
    sameAs: [REPO],
    codeRepository: REPO,
    inLanguage: lang,
  }
}

export function faqPageLd(lang: SeoLang, t: Pick<Copy, 'faq'>): FaqPageLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: lang,
    mainEntity: t.faq.items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  }
}

export function breadcrumbListLd(lang: SeoLang, t: Pick<Copy, 'ui' | 'nav'> & Partial<Pick<Copy, 'faq'>>, path = '/'): BreadcrumbListLd {
  const base = canonicalUrl(lang, path)
  const faqLabel = t.nav.items.find((item) => item.id === 'faq')?.label ?? t.faq?.heading.title ?? ''
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    inLanguage: lang,
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: t.ui.homeLabel,
        item: base,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: faqLabel,
        item: `${base}#faq`,
      },
    ],
  }
}

export function websiteLd(lang: SeoLang, t: Pick<Copy, 'brand' | 'meta'>, path = '/'): WebSiteLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: t.brand.name,
    description: t.meta.description,
    url: canonicalUrl(lang, path),
    inLanguage: lang,
  }
}

export function structuredDataEntries(
  lang: SeoLang,
  t: Pick<Copy, 'meta' | 'ui' | 'brand' | 'nav'> & Partial<Pick<Copy, 'faq'>>,
  path = '/',
): StructuredDataEntry[] {
  return [
    { id: 'jsonld-app', data: softwareApplicationLd(lang, t, path) },
    ...(t.faq ? [{ id: 'jsonld-faq' as const, data: faqPageLd(lang, { faq: t.faq }) }] : []),
    { id: 'jsonld-breadcrumb', data: breadcrumbListLd(lang, t, path) },
    { id: 'jsonld-website', data: websiteLd(lang, t, path) },
  ]
}


export function structuredDataEntriesHtml(entries: StructuredDataEntry[]): string {
  return entries
    .map((entry) => `<script type="application/ld+json" id="${entry.id}">${jsonLdText(entry.data)}</script>`)
    .join('\n    ')
}

const JSON_LD_SCRIPT = /[ \t]*<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>[ \t]*\n?/g

export function injectStructuredDataHtml(html: string, entries: StructuredDataEntry[]): string {
  const withoutOld = html.replace(JSON_LD_SCRIPT, '')
  const closing = withoutOld.indexOf('</head>')
  if (closing < 0) return withoutOld
  const block = `    ${structuredDataEntriesHtml(entries)}\n`
  return `${withoutOld.slice(0, closing)}${block}${withoutOld.slice(closing)}`
}

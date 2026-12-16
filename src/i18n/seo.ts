import { REPO } from '../content'
import { FACTS } from '../facts'
import type { Copy } from './en'

/*
  One set of SEO facts for the browser, the Worker and the static HTML. The
  language variants stay on the single page as `?lang=de|es|fr|uk|pl`, the
  address the switcher has always used and the one the section hashes already
  share. English is the default at `/` and x-default; every variant has a
  self-canonical and all six plus x-default are listed in the sitemap and
  hreflang links.
*/
export type SeoLang = 'en' | 'de' | 'es' | 'fr' | 'uk' | 'pl'

export const SITE = 'https://mcp-aio.freebuff.site'
export const SEO_LANGS: SeoLang[] = ['en', 'de', 'es', 'fr', 'uk', 'pl']

export const langPath = (lang: SeoLang) => (lang === 'en' ? '/' : `/?lang=${lang}`)

export function canonicalUrl(lang: SeoLang, path = '/'): string {
  const clean = path.replace(/\/+$/, '') || '/'
  return `${SITE}${clean}${lang === 'en' ? '' : `?lang=${lang}`}`
}

export function softwareApplicationLd(t: Copy) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: t.brand.name,
    description: t.meta.description,
    url: `${SITE}/`,
    codeRepository: REPO,
    license: `${REPO}/blob/main/LICENSE`,
    softwareVersion: FACTS.version,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Node.js, Docker, Web',
    offers: {
      '@type': 'Offer',
      price: 0,
      priceCurrency: 'USD',
    },
    isAccessibleForFree: true,
  }
}

export function faqPageLd(t: Copy) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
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

/* `</script>` cannot appear inside an inline JSON-LD script. */
export const jsonLdText = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c')

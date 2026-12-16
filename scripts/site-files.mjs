/*
  Writes robots.txt and sitemap.xml at build time from one URL, so the host in
  the sitemap and the canonical link cannot drift apart. The six language
  variants live on the same page as `?lang=` addresses; each one is listed with
  its xhtml:link alternates (six languages plus x-default).
*/
import { writeFile } from 'node:fs/promises'

const SITE = 'https://mcp-aio.freebuff.site'
const LANGS = [
  { code: 'en', path: '/', priority: '1.0' },
  { code: 'de', path: '/?lang=de', priority: '0.9' },
  { code: 'es', path: '/?lang=es', priority: '0.9' },
  { code: 'fr', path: '/?lang=fr', priority: '0.9' },
  { code: 'uk', path: '/?lang=uk', priority: '0.9' },
  { code: 'pl', path: '/?lang=pl', priority: '0.9' },
]
const HOME = `${SITE}/`

const robots = `User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`

const alternates = (indent) => [
  ...LANGS.map(({ code, path }) => `${indent}<xhtml:link rel="alternate" hreflang="${code}" href="${SITE}${path}" />`),
  `${indent}<xhtml:link rel="alternate" hreflang="x-default" href="${HOME}" />`,
]

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${LANGS.map(({ path, priority }) => `  <url>
    <loc>${SITE}${path}</loc>
    <changefreq>weekly</changefreq>
    <priority>${priority}</priority>
${alternates('    ').join('\n')}
  </url>`).join('\n')}
</urlset>
`

await writeFile('public/robots.txt', robots)
await writeFile('public/sitemap.xml', sitemap)
console.log(`site-files: robots.txt and sitemap.xml for ${SITE} (${LANGS.length} language variants)`)

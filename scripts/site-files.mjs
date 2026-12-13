/*
  Writes robots.txt and sitemap.xml at build time from one URL, so the host in
  the sitemap and the canonical link cannot drift apart.

  Output: public/robots.txt, public/sitemap.xml
*/
import { writeFile } from 'node:fs/promises'

const SITE = 'https://mcp-aio.freebuff.site'
const PAGES = ['/']

const robots = `User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${PAGES.map((p) => `  <url>\n    <loc>${SITE}${p}</loc>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>`).join('\n')}
</urlset>
`

await writeFile('public/robots.txt', robots)
await writeFile('public/sitemap.xml', sitemap)
console.log(`site-files: robots.txt and sitemap.xml for ${SITE} (${PAGES.length} page)`)

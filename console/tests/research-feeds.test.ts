/**
 * Stage 11 tests: rss:, feed:, sitemap:, arxiv:, wiki:, cve:, osv: web intel adapter.
 *
 * Run from console/:
 *   npx tsx tests/research-feeds.test.ts
 */
import assert from 'node:assert/strict'

import { fetchWebIntel, isWebIntelTarget, type WebIntelOptions } from '../agent-env-mcp-server/src/lib/research-feeds.js'

type MockResponder = (url: URL) => { status: number; body: string; contentType?: string }

function mockOptions(responder: MockResponder): WebIntelOptions {
  return {
    timeoutMs: 5_000,
    userAgent: 'mcp-aio-test/1.0',
    resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (url: URL) => {
      const res = responder(url)
      const headers: Record<string, string> = { 'content-type': res.contentType ?? 'application/xml' }
      return {
        status: res.status,
        statusText: res.status >= 200 && res.status < 300 ? 'OK' : 'Error',
        headers,
        body: Buffer.from(res.body, 'utf8'),
      }
    },
  }
}

async function run(): Promise<void> {
  assert.equal(isWebIntelTarget('rss:https://example.com/feed.xml'), true)
  assert.equal(isWebIntelTarget('feed:https://example.com/atom.xml'), true)
  assert.equal(isWebIntelTarget('sitemap:https://example.com/sitemap.xml'), true)
  assert.equal(isWebIntelTarget('arxiv:2401.12345'), true)
  assert.equal(isWebIntelTarget('wiki:pl/Warszawa'), true)
  assert.equal(isWebIntelTarget('cve:CVE-2024-12345'), true)
  assert.equal(isWebIntelTarget('osv:GHSA-3xgq-45jj-v275'), true)
  assert.equal(isWebIntelTarget('https://example.com'), false)

  // RSS 2.0
  const rssRes = await fetchWebIntel(
    'rss:https://example.com/rss.xml',
    mockOptions(() => ({
      status: 200,
      body: `<rss version="2.0"><channel>
        <title><![CDATA[Tech & News]]></title>
        <link>https://example.com</link>
        <item>
          <title><![CDATA[Hello <b>World</b>]]></title>
          <link>https://example.com/post-1</link>
          <pubDate>Wed, 23 Dec 2026 10:00:00 GMT</pubDate>
          <author>Alice</author>
          <description><![CDATA[<p>Summary &amp; details.</p>]]></description>
        </item>
      </channel></rss>`,
    })),
  )
  assert.equal(rssRes.ok, true)
  assert.equal(rssRes.mode, 'rss_feed')
  if (rssRes.ok && rssRes.mode === 'rss_feed') {
    assert.equal(rssRes.format, 'rss')
    assert.equal(rssRes.feedTitle, 'Tech & News')
    assert.equal(rssRes.count, 1)
    assert.equal(rssRes.items[0]?.title, 'Hello World')
    assert.equal(rssRes.items[0]?.summary, 'Summary & details.')
  }

  // Atom
  const atomRes = await fetchWebIntel(
    'feed:https://example.com/atom.xml',
    mockOptions(() => ({
      status: 200,
      body: `<feed xmlns="http://www.w3.org/2005/Atom">
        <title>Atom Blog</title>
        <link rel="alternate" href="https://example.com/blog"/>
        <entry>
          <title>Entry One</title>
          <link rel="alternate" href="https://example.com/blog/1"/>
          <published>2026-12-23T08:00:00Z</published>
          <author><name>Bob</name></author>
          <summary>Compact atom summary.</summary>
        </entry>
      </feed>`,
    })),
  )
  assert.equal(atomRes.ok, true)
  if (atomRes.ok && atomRes.mode === 'rss_feed') {
    assert.equal(atomRes.format, 'atom')
    assert.equal(atomRes.feedLink, 'https://example.com/blog')
    assert.equal(atomRes.items[0]?.author, 'Bob')
  }

  // Sitemap urlset
  const smRes = await fetchWebIntel(
    'sitemap:https://example.com/sitemap.xml',
    mockOptions(() => ({
      status: 200,
      body: `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://example.com/</loc><lastmod>2026-12-20</lastmod><priority>1.0</priority></url>
        <url><loc>https://example.com/docs</loc><changefreq>weekly</changefreq></url>
      </urlset>`,
    })),
  )
  assert.equal(smRes.ok, true)
  if (smRes.ok && smRes.mode === 'sitemap') {
    assert.equal(smRes.kind, 'urlset')
    assert.equal(smRes.count, 2)
    assert.equal(smRes.truncated, false)
  }

  // Sitemap index
  const smIdxRes = await fetchWebIntel(
    'sitemap:https://example.com/sitemap-index.xml',
    mockOptions(() => ({
      status: 200,
      body: `<sitemapindex><sitemap><loc>https://example.com/sm1.xml</loc></sitemap></sitemapindex>`,
    })),
  )
  assert.equal(smIdxRes.ok, true)
  if (smIdxRes.ok && smIdxRes.mode === 'sitemap') {
    assert.equal(smIdxRes.kind, 'sitemapindex')
    assert.equal(smIdxRes.entries[0]?.loc, 'https://example.com/sm1.xml')
  }

  // arXiv ID lookup vs search query
  let lastArxivUrl = ''
  const arxivIdRes = await fetchWebIntel(
    'arxiv:2401.12345',
    mockOptions((url) => {
      lastArxivUrl = url.toString()
      return {
        status: 200,
        body: `<feed><entry>
          <id>http://arxiv.org/abs/2401.12345v1</id>
          <title>Sample Paper</title>
          <author><name>Jane Doe</name></author>
          <published>2024-01-22T00:00:00Z</published>
          <summary>Paper abstract text.</summary>
          <link title="pdf" href="http://arxiv.org/pdf/2401.12345v1"/>
        </entry></feed>`,
      }
    }),
  )
  assert.match(lastArxivUrl, /id_list=2401\.12345/)
  assert.equal(arxivIdRes.ok, true)
  if (arxivIdRes.ok && arxivIdRes.mode === 'arxiv') {
    assert.equal(arxivIdRes.papers[0]?.id, '2401.12345v1')
    assert.equal(arxivIdRes.papers[0]?.pdfUrl, 'http://arxiv.org/pdf/2401.12345v1')
  }

  await fetchWebIntel(
    'arxiv:model context protocol',
    mockOptions((url) => {
      lastArxivUrl = url.toString()
      return { status: 200, body: '<feed></feed>' }
    }),
  )
  assert.match(lastArxivUrl, /search_query=all:model%20context%20protocol/)

  // Wikipedia (default en + pl)
  let lastWikiUrl = ''
  const wikiRes = await fetchWebIntel(
    'wiki:pl/Warszawa',
    mockOptions((url) => {
      lastWikiUrl = url.toString()
      return {
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          title: 'Warszawa',
          description: 'stolica Polski',
          extract: 'Warszawa jest stolicą Polski.',
          content_urls: { desktop: { page: 'https://pl.wikipedia.org/wiki/Warszawa' } },
        }),
      }
    }),
  )
  assert.equal(lastWikiUrl, 'https://pl.wikipedia.org/api/rest_v1/page/summary/Warszawa')
  assert.equal(wikiRes.ok, true)
  if (wikiRes.ok && wikiRes.mode === 'wikipedia') {
    assert.equal(wikiRes.lang, 'pl')
    assert.equal(wikiRes.url, 'https://pl.wikipedia.org/wiki/Warszawa')
  }

  // OSV / CVE
  const osvRes = await fetchWebIntel(
    'cve:CVE-2024-12345',
    mockOptions(() => ({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'GHSA-test-1234-5678',
        summary: 'Sample vuln',
        details: 'Detailed advisory description.',
        aliases: ['CVE-2024-12345'],
        database_specific: { severity: 'HIGH' },
        affected: [
          {
            package: { ecosystem: 'npm', name: 'example-pkg' },
            ranges: [{ events: [{ introduced: '0' }, { fixed: '1.2.3' }] }],
          },
        ],
        references: [{ url: 'https://example.com/advisory' }],
      }),
    })),
  )
  assert.equal(osvRes.ok, true)
  if (osvRes.ok && osvRes.mode === 'osv_vuln') {
    assert.equal(osvRes.severity, 'HIGH')
    assert.equal(osvRes.affected[0]?.fixed, '1.2.3')
  }

  // Error handling
  const badScheme = await fetchWebIntel('ftp:example.com', mockOptions(() => ({ status: 200, body: '' })))
  assert.equal(badScheme.ok, false)

  const badVuln = await fetchWebIntel('cve:../../etc/passwd', mockOptions(() => ({ status: 200, body: '' })))
  assert.equal(badVuln.ok, false)

  const notFound = await fetchWebIntel('osv:GHSA-missing', mockOptions(() => ({ status: 404, body: '{}' })))
  assert.equal(notFound.ok, false)
  if (!notFound.ok) assert.match(notFound.error, /HTTP 404/)

  console.log('PASS research-feeds tests (rss, feed/atom, sitemap, arxiv, wiki, cve/osv, error handling)')
}

await run()

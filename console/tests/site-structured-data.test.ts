/**
 * Root site structured-data conformance suite:
 * - every language has SoftwareApplication, FAQPage, BreadcrumbList and WebSite
 *   built from one typed module (`src/i18n/seo.ts`);
 * - the committed snapshot matches the current language copy, so changing an
 *   FAQ question or answer makes this test fail until the snapshot is rebuilt;
 * - FAQPage carries exactly the visible FAQ questions and answers (>= 3);
 * - softwareVersion comes from the generated product data / console package,
 *   never from a hand-typed literal in the site template;
 * - `#pricing` has no free monetary plan or currency, so SoftwareApplication
 *   carries no invented `offers`.
 *
 * Run from console/:
 *   npx tsx tests/site-structured-data.test.ts
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { de } from '../../src/i18n/de.ts'
import { en, type Copy } from '../../src/i18n/en.ts'
import { es } from '../../src/i18n/es.ts'
import { fr } from '../../src/i18n/fr.ts'
import { pl } from '../../src/i18n/pl.ts'
import {
  SEO_LANGS,
  STRUCTURED_DATA_IDS,
  canonicalUrl,
  jsonLdText,
  structuredDataEntries,
  type BreadcrumbListLd,
  type FaqPageLd,
  type SeoLang,
  type SoftwareApplicationLd,
  type StructuredDataEntry,
  type WebSiteLd,
} from '../../src/i18n/seo.ts'
import { STRUCTURED_DATA } from '../../src/i18n/structured-data.generated.ts'
import { uk } from '../../src/i18n/uk.ts'
import { REPO } from '../../src/content.ts'
import { FACTS, MEASURED } from '../../src/facts.ts'
import { FACTS as SHELL_FACTS, MEASURED as SHELL_MEASURED } from '../../src/shell-facts.ts'
import { LANGUAGE_CATALOGS } from '../../src/content.ts'
import { SAMPLE_STATUS } from '../../src/mcp-apps-data.ts'
import { PRODUCT } from '../../src/product.ts'
import { BUILD_ID_META, injectBuildIdHtml } from '../../src/i18n/seo.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const copies: Record<SeoLang, Copy> = { en, de, es, fr, uk, pl }
const langs = SEO_LANGS

function parse(entry: StructuredDataEntry) {
  const text = jsonLdText(entry.data)
  assert.ok(!text.includes('<'), `${entry.id} must not contain a raw < inside a script`)
  return JSON.parse(text) as StructuredDataEntry['data']
}

async function main(): Promise<void> {
  const pkg = JSON.parse(await readFile(join(root, 'console', 'package.json'), 'utf8')) as { version: string }
  assert.equal(PRODUCT.version, pkg.version, 'product.ts version matches console/package.json')
  assert.equal(FACTS.version, pkg.version, 'facts.ts version matches console/package.json')
  const rootPkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { version: string }
  assert.equal(rootPkg.version, pkg.version, 'root site package.json version matches console/package.json')
  assert.equal(SHELL_FACTS.version, FACTS.version, 'first-screen shell facts version matches full site facts')
  assert.equal(SHELL_FACTS.tools, FACTS.tools, 'first-screen shell facts tool count matches full site facts')
  assert.equal(SHELL_FACTS.groups, FACTS.groups, 'first-screen shell facts group count matches full site facts')
  for (const [profileId, expected] of Object.entries({ gateway: MEASURED.manifest.gateway, coding: MEASURED.manifest.coding, full: MEASURED.manifest.full })) {
    assert.equal(SHELL_MEASURED.manifest[profileId as 'gateway' | 'coding' | 'full'].tools, expected.tools, `first-screen shell facts ${profileId} tools match full facts`)
    assert.equal(SHELL_MEASURED.manifest[profileId as 'gateway' | 'coding' | 'full'].tokens, expected.tokens, `first-screen shell facts ${profileId} tokens match full facts`)
  }
  const plLocale = await readFile(join(root, 'console', 'src', 'lib', 'locales', 'pl.ts'), 'utf8')
  const actualLocaleKeys = plLocale.split('\n').filter((line) => /^  '[^']+':/.test(line)).length
  assert.ok(LANGUAGE_CATALOGS.every((catalog) => catalog.keys === actualLocaleKeys), 'site language key count matches the console locale catalog')
  assert.ok(LANGUAGE_CATALOGS.every((catalog) => catalog.keys === actualLocaleKeys && catalog.display === actualLocaleKeys.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')), 'every site language card carries the real key count')
  for (const lang of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const shell = await readFile(join(root, 'src', 'i18n', 'shell', `${lang}.ts`), 'utf8')
    assert.ok(!shell.includes('7 950') && !shell.includes('7.950') && !shell.includes('7\\u00A0950') && !shell.includes('7\\u202F950'), `${lang}: shell meta description carries the current language key count`)
  }
  assert.equal(SAMPLE_STATUS.server.version, FACTS.version, 'MCP Apps sample status carries the current product version')
  assert.equal(SAMPLE_STATUS.tools.total, FACTS.tools, 'MCP Apps sample status carries the current tool count')
  assert.equal(SAMPLE_STATUS.tools.groups, FACTS.groups, 'MCP Apps sample status carries the current group count')
  for (const [profileId, expected] of Object.entries(MEASURED.manifest)) {
    const sampleProfile = SAMPLE_STATUS.tools.profiles.find((profile) => profile.id === profileId)
    assert.ok(sampleProfile, `MCP Apps sample status lists profile ${profileId}`)
    assert.equal(sampleProfile!.toolCount, expected.tools, `MCP Apps sample status profile ${profileId} matches the current manifest`)
  }

  const indexHtml = await readFile(join(root, 'index.html'), 'utf8')
  const { computeSiteBuildId } = (await import('../../scripts/lib/site-build-id.mjs')) as {
    computeSiteBuildId: (root: string) => Promise<string>
  }
  const exposedBuildId = injectBuildIdHtml(indexHtml).match(new RegExp(`<meta name="${BUILD_ID_META}" content="([^"]+)"`))?.[1]
  assert.equal(exposedBuildId, await computeSiteBuildId(root), 'page build identity matches the value in the repo')
  assert.ok(!indexHtml.includes('application/ld+json'), 'index.html must not carry hand-written JSON-LD')
  assert.ok(!indexHtml.includes(pkg.version), 'index.html must not hard-code the product version')
  const seoSource = await readFile(join(root, 'src', 'i18n', 'seo.ts'), 'utf8')
  assert.ok(!seoSource.includes(pkg.version), 'seo.ts must read softwareVersion from data, not a literal')

  for (const lang of langs) {
    const copy = copies[lang]
    const expected = structuredDataEntries(lang, copy)
    const generated = STRUCTURED_DATA[lang]
    assert.ok(generated, `${lang}: generated snapshot exists`)
    assert.deepEqual(
      generated,
      expected,
      `${lang}: structured-data snapshot drifted from copy/FAQ/version; run bun scripts/generate-structured-data.ts`,
    )
    assert.deepEqual(
      generated.map((entry) => entry.id),
      [...STRUCTURED_DATA_IDS],
      `${lang}: four script ids in order`,
    )

    const app = parse(generated[0]!) as SoftwareApplicationLd
    const faq = parse(generated[1]!) as FaqPageLd
    const breadcrumb = parse(generated[2]!) as BreadcrumbListLd
    const website = parse(generated[3]!) as WebSiteLd

    assert.equal(app['@type'], 'SoftwareApplication')
    assert.equal(app.name, copy.brand.name)
    assert.equal(app.description, copy.meta.description)
    assert.equal(app.applicationCategory, 'DeveloperApplication')
    assert.match(app.operatingSystem, /cloud/i, `${lang}: operatingSystem reflects the cloud MCP server`)
    assert.equal(app.softwareVersion, pkg.version)
    assert.equal(app.softwareVersion, PRODUCT.version)
    assert.equal(app.url, canonicalUrl(lang))
    assert.equal(app.license, 'MIT')
    assert.ok(app.sameAs.includes(REPO), `${lang}: sameAs includes the GitHub repository`)
    assert.equal(app.inLanguage, lang)
    assert.ok(!('offers' in app), `${lang}: #pricing has no free monetary plan, so no offers`)
    assert.ok(!('isAccessibleForFree' in app), `${lang}: no invented free-plan claim`)

    assert.equal(faq['@type'], 'FAQPage')
    assert.equal(faq.inLanguage, lang)
    assert.ok(faq.mainEntity.length >= 3, `${lang}: FAQPage must have at least 3 questions`)
    assert.equal(faq.mainEntity.length, copy.faq.items.length, `${lang}: FAQ count matches the visible section`)
    for (const [index, question] of faq.mainEntity.entries()) {
      const item = copy.faq.items[index]!
      assert.equal(question['@type'], 'Question')
      assert.equal(question.name, item.q, `${lang}: question ${index + 1} matches visible FAQ text`)
      assert.equal(question.acceptedAnswer['@type'], 'Answer')
      assert.equal(question.acceptedAnswer.text, item.a, `${lang}: answer ${index + 1} matches visible FAQ text`)
    }
    const serialized = JSON.stringify(faq)
    assert.ok(!serialized.includes('Do I need an API key to start?') || lang === 'en', `${lang}: no English FAQ fallback`)

    assert.equal(breadcrumb['@type'], 'BreadcrumbList')
    assert.equal(breadcrumb.inLanguage, lang)
    assert.deepEqual(
      breadcrumb.itemListElement.map((item) => item.position),
      [1, 2],
    )
    assert.equal(breadcrumb.itemListElement[0]?.item, canonicalUrl(lang))
    assert.equal(breadcrumb.itemListElement[1]?.item, `${canonicalUrl(lang)}#faq`)
    assert.equal(breadcrumb.itemListElement[0]?.name, copy.ui.homeLabel)

    assert.equal(website['@type'], 'WebSite')
    assert.equal(website.name, copy.brand.name)
    assert.equal(website.description, copy.meta.description)
    assert.equal(website.url, canonicalUrl(lang))
    assert.equal(website.inLanguage, lang)

    const allText = generated.map((entry) => jsonLdText(entry.data)).join('\n')
    const parsed = generated.map((entry) => JSON.parse(jsonLdText(entry.data)))
    assert.equal(parsed.length, 4)
    assert.ok(allText.length > 0)
  }

  assert.deepEqual(Object.keys(STRUCTURED_DATA).sort(), [...langs].sort())
  console.log(`site structured data: ${langs.length} languages, 4 types each, ${en.faq.items.length} FAQ questions per language, version ${pkg.version}`)
}

await main()

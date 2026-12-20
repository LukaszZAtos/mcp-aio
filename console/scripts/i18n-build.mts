// Builds the six catalogs from the inputs:
//
//   scripts/i18n-base.json      hand-written keys (shell, settings, login, panels)
//   scripts/i18n-catalog.json   every extracted string, in key order
//   scripts/i18n-en.json        English for the extracted strings, same order
//   scripts/i18n-de/*.json      German, one file per translation pass
//   scripts/i18n-es/*.json      Spanish, one file per translation pass
//   scripts/i18n-uk/*.json      Ukrainian, one file per translation pass
//
//   npx tsx scripts/i18n-build.mts
//
// The script refuses to write a catalog with a gap, an extra key or a German
// or Spanish string that lost a `{slot}`, so a half-translated tree cannot be
// committed by accident. German and Spanish need `one` and `other` for their
// plural rules, so a `.few` or `.many` key that only Polish uses is copied from
// the `.other` form.

import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

interface Entry {
  key: string
  pl: string
  en: string
}

const root = process.cwd()
const base: Entry[] = JSON.parse(await readFile(join(root, 'scripts', 'i18n-base.json'), 'utf8'))
const extracted: Array<{ key: string; pl: string }> = JSON.parse(
  await readFile(join(root, 'scripts', 'i18n-catalog.json'), 'utf8'),
)
const english: Record<string, string> = JSON.parse(await readFile(join(root, 'scripts', 'i18n-en.json'), 'utf8'))

// Keyed, not positional: a re-sorted extraction can never shift a translation
// onto the wrong Polish string.
const missing = extracted.filter((entry) => !english[entry.key]?.trim())
if (missing.length > 0) {
  process.stdout.write(`english is missing ${missing.length} keys, first: ${missing[0]!.key} ${missing[0]!.pl.slice(0, 60)}\n`)
  process.exit(1)
}

const entries: Entry[] = [...base, ...extracted.map((entry) => ({ key: entry.key, pl: entry.pl, en: english[entry.key]! }))]
const seen = new Set<string>()
for (const entry of entries) {
  if (seen.has(entry.key)) throw new Error(`duplicate key ${entry.key}`)
  seen.add(entry.key)
}

const slots = (text: string) => (text.match(/\{(\w+)\}/g) ?? []).sort().join(',')
const englishKeys = new Set(entries.map((entry) => entry.key))

/**
 * Reads one translated catalog from `scripts/i18n-<lang>/*.json` and holds it to
 * the same bar as the Polish and English sources: every key present, nothing
 * extra, every `{slot}` unchanged, no English clone outside the allowlist, and
 * the Polish-only `.few`/`.many` plurals copied from `.other`.
 */
async function loadCatalog(lang: string, label: string): Promise<Record<string, string>> {
  const catalog: Record<string, string> = {}
  const files = (await readdir(join(root, 'scripts', `i18n-${lang}`))).filter((name) => name.endsWith('.json')).sort()
  for (const name of files) {
    const part: Record<string, string> = JSON.parse(await readFile(join(root, 'scripts', `i18n-${lang}`, name), 'utf8'))
    for (const [key, text] of Object.entries(part)) {
      if (key in catalog) throw new Error(`duplicate ${label} key ${key} in ${name}`)
      catalog[key] = text
    }
  }

  const extra = Object.keys(catalog).filter((key) => !englishKeys.has(key))
  if (extra.length > 0) {
    process.stdout.write(`${label} has ${extra.length} keys that no catalog has, first: ${extra[0]}\n`)
    process.exit(1)
  }
  const gaps = entries.filter((entry) => !catalog[entry.key]?.trim())
  if (gaps.length > 0) {
    process.stdout.write(`${label} is missing ${gaps.length} keys, first: ${gaps[0]!.key} ${gaps[0]!.en.slice(0, 60)}\n`)
    process.exit(1)
  }
  const slotGaps = entries.filter((entry) => slots(entry.en) !== slots(catalog[entry.key]!))
  if (slotGaps.length > 0) {
    process.stdout.write(
      `${label} changed the slots of ${slotGaps.length} keys, first: ${slotGaps[0]!.key} (en ${slots(slotGaps[0]!.en)} / ${lang} ${slots(catalog[slotGaps[0]!.key]!)})\n`,
    )
    process.exit(1)
  }

  // German and Spanish plural: `one` for 1, `other` for everything else. A key
  // that only the Polish `few`/`many` rules use copies the plural .other form.
  for (const entry of entries) {
    const match = entry.key.match(/^(.*)\.(few|many)$/)
    if (!match) continue
    const baseKey = match[1]!
    if (catalog[entry.key]) continue
    const plural = catalog[`${baseKey}.other`]
    if (!plural) throw new Error(`${label} plural base ${baseKey} has no .other form`)
    catalog[entry.key] = plural
  }

  // A string that is byte-identical to the English one is allowed only when the
  // word is a real technical term; the allowlist records why.
  const allow = new Set<string>(
    JSON.parse(await readFile(join(root, 'scripts', `i18n-${lang}-allow-english.json`), 'utf8')) as string[],
  )
  const sameAsEnglish = entries.filter(
    (entry) => catalog[entry.key] === entry.en && entry.en.trim().length > 2 && !allow.has(entry.key),
  )
  if (sameAsEnglish.length > 0) {
    process.stdout.write(
      `${label} repeats the English word on ${sameAsEnglish.length} keys, first: ${sameAsEnglish[0]!.key} = ${sameAsEnglish[0]!.en}\n`,
    )
    process.exit(1)
  }

  for (const entry of entries) {
    if (!catalog[entry.key]?.trim()) throw new Error(`${label} has an empty value for ${entry.key}`)
  }
  return catalog
}

const german = await loadCatalog('de', 'german')
const spanish = await loadCatalog('es', 'spanish')
const spanishKeys = new Set(Object.keys(spanish))
const ukrainian = await loadCatalog('uk', 'ukrainian')
const ukrainianKeys = new Set(Object.keys(ukrainian))
const french = await loadCatalog('fr', 'french')
const frenchKeys = new Set(Object.keys(french))

const quote = (text: string) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`
const header = `// Generated by scripts/i18n-build.mts. Edit the JSON inputs, then run it again.\n`
const plBody = entries.map((entry) => `  ${quote(entry.key)}: ${quote(entry.pl)},`).join('\n')
const enBody = entries.map((entry) => `  ${quote(entry.key)}: ${quote(entry.en)},`).join('\n')
const deBody = entries.map((entry) => `  ${quote(entry.key)}: ${quote(german[entry.key]!)},`).join('\n')
const esBody = entries.map((entry) => `  ${quote(entry.key)}: ${quote(spanish[entry.key]!)},`).join('\n')
const ukBody = entries.map((entry) => `  ${quote(entry.key)}: ${quote(ukrainian[entry.key]!)},`).join('\n')
const frBody = entries.map((entry) => `  ${quote(entry.key)}: ${quote(french[entry.key]!)},`).join('\n')

async function emitCatalog(path: string, content: string): Promise<void> {
  if (!process.argv.includes('--check')) return writeFile(path, content)
  const current = await readFile(path, 'utf8')
  if (current.replace(/\r\n/g, '\n') !== content) {
    throw new Error(`Stale translation catalog ${path}. Update the JSON sources and run npx tsx scripts/i18n-build.mts`)
  }
}

await emitCatalog(join(root, 'src/lib/locales/pl.ts'), `${header}\nexport const pl = {\n${plBody}\n} as const\n`)
await emitCatalog(
  join(root, 'src/lib/locales/en.ts'),
  `${header}import type { pl } from './pl'\n\n// Every key of the Polish catalog, and nothing else.\nexport const en: Record<keyof typeof pl, string> = {\n${enBody}\n}\n`,
)
await emitCatalog(
  join(root, 'src/lib/locales/de.ts'),
  `${header}import type { pl } from './pl'\n\n// Every key of the Polish catalog, in German. German plural rules need \`one\`\n// and \`other\`; \`.few\` and \`.many\` carry the plural form as well.\nexport const de: Record<keyof typeof pl, string> = {\n${deBody}\n}\n`,
)
await emitCatalog(
  join(root, 'src/lib/locales/es.ts'),
  `${header}import type { pl } from './pl'\n\n// Every key of the Polish catalog, in Spanish. Spanish plural rules need \`one\`\n// and \`other\`; \`.few\` and \`.many\` carry the plural form as well.\nexport const es: Record<keyof typeof pl, string> = {\n${esBody}\n}\n`,
)

await emitCatalog(
  join(root, 'src/lib/locales/uk.ts'),
  `${header}import type { pl } from './pl'\n\n// Every key of the Polish catalog, in Ukrainian. Ukrainian plural rules need \`one\`,\n// \`few\`, \`many\` and \`other\`.\nexport const uk: Record<keyof typeof pl, string> = {\n${ukBody}\n}\n`,
)

await emitCatalog(
  join(root, 'src/lib/locales/fr.ts'),
  `${header}import type { pl } from './pl'\n\n// Every key of the Polish catalog, in French. French plural rules need \`one\`\n// and \`other\`; \`.few\` and \`.many\` carry the plural form as well.\nexport const fr: Record<keyof typeof pl, string> = {\n${frBody}\n}\n`,
)

process.stdout.write(
  `i18n build: ${entries.length} keys (${base.length} hand-written, ${extracted.length} extracted), de ${Object.keys(german).length}/${entries.length}, es ${spanishKeys.size}/${entries.length}, uk ${ukrainianKeys.size}/${entries.length}, fr ${frenchKeys.size}/${entries.length}, 0 gaps\n`,
)

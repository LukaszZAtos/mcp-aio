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

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, normalize, relative, resolve } from 'node:path'

interface Entry {
  key: string
  pl: string
  en: string
}

/**
 * R611: JSON.parse keeps only the last of two identical object keys, so a
 * duplicate key in a flat translation or English file would vanish silently.
 * These files are flat objects, one `"key": "value"` per line; count the raw
 * keys before parsing and fail on a duplicate. Also checks that the base and
 * extracted arrays carry no repeated `key` field and no missing key.
 */
function failDuplicateKeys(label: string, text: string): void {
  const counts = new Map<string, number>()
  for (const match of text.matchAll(/^\s*"((?:[^"\\]|\\.)*)"\s*:/gm)) {
    const key = match[1]!
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const duplicate = [...counts.entries()].find(([, count]) => count > 1)
  if (duplicate) {
    process.stdout.write(`${label} has a duplicate key ${duplicate[0]} (${duplicate[1]} times)\n`)
    process.exit(1)
  }
}

function failArrayDuplicateKeys(label: string, entries: Array<{ key?: unknown }>): void {
  const seen = new Set<string>()
  for (const entry of entries) {
    if (typeof entry.key !== 'string' || entry.key.trim() === '') {
      process.stdout.write(`${label} has an entry without a key\n`)
      process.exit(1)
    }
    if (seen.has(entry.key)) {
      process.stdout.write(`${label} has a duplicate key ${entry.key}\n`)
      process.exit(1)
    }
    seen.add(entry.key)
  }
}

const root = process.cwd()
const baseText = await readFile(join(root, 'scripts', 'i18n-base.json'), 'utf8')
const catalogText = await readFile(join(root, 'scripts', 'i18n-catalog.json'), 'utf8')
const englishText = await readFile(join(root, 'scripts', 'i18n-en.json'), 'utf8')
const base: Entry[] = JSON.parse(baseText)
const extracted: Array<{ key: string; pl: string }> = JSON.parse(catalogText)
const english: Record<string, string> = JSON.parse(englishText)
failArrayDuplicateKeys('i18n-base.json', base)
failArrayDuplicateKeys('i18n-catalog.json', extracted)
for (const [index, entry] of base.entries()) {
  if (typeof entry.pl !== 'string' || !entry.pl.trim() || typeof entry.en !== 'string' || !entry.en.trim()) {
    process.stdout.write(`i18n-base.json entry ${index + 1} (${entry.key}) is missing its pl or en text\n`)
    process.exit(1)
  }
}
for (const [index, entry] of extracted.entries()) {
  if (typeof entry.pl !== 'string' || !entry.pl.trim()) {
    process.stdout.write(`i18n-catalog.json entry ${index + 1} (${entry.key}) is missing its pl text\n`)
    process.exit(1)
  }
}
failDuplicateKeys('i18n-en.json', englishText)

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
  if (seen.has(entry.key)) {
    process.stdout.write(`duplicate key ${entry.key} between i18n-base.json and i18n-catalog.json\n`)
    process.exit(1)
  }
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
    const partText = await readFile(join(root, 'scripts', `i18n-${lang}`, name), 'utf8')
    failDuplicateKeys(`i18n-${lang}/${name}`, partText)
    const part: Record<string, string> = JSON.parse(partText)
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
  if (!process.argv.includes('--check')) {
    await mkdir(dirname(path), { recursive: true })
    return writeFile(path, content)
  }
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

// R407: split the Polish catalog so the default route loads only the words its
// first paint needs. The shell, the overview screen and every key the client
// sources do not reference stay in `pl.core.ts`; each view route gets its own
// generated chunk under `pl-split/`, loaded with that route. The full
// `locales/pl.ts` above is still generated for the server locale tables, tests
// and tools that need every key at once.
const keySet = new Set(entries.map((entry) => entry.key))
const entryByKey = new Map(entries.map((entry) => [entry.key, entry]))

const clientFiles: string[] = []
function walkClient(dir: string): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const rel = relative(root, full).replace(/\\/g, '/')
    if (rel === 'src/lib/locales' || rel === 'src/server') continue
    if (statSync(full).isDirectory()) walkClient(full)
    else if (/\.(ts|tsx)$/.test(name)) clientFiles.push(full)
  }
}
walkClient(join(root, 'src'))

function resolveSrc(specifier: string, from: string): string | null {
  const basePath = normalize(resolve(dirname(from), specifier))
  for (const candidate of [basePath, `${basePath}.ts`, `${basePath}.tsx`, join(basePath, 'index.ts'), join(basePath, 'index.tsx')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

function staticImports(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  const out: string[] = []
  for (const match of source.matchAll(/(?:\bfrom|\bimport)\s*['"](\.[^'"]+)['"]/g)) {
    const target = resolveSrc(match[1]!, file)
    if (target) out.push(target)
  }
  return out
}

function allImports(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  const out: string[] = []
  for (const match of source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
    const target = resolveSrc(match[1]!, file)
    if (target) out.push(target)
  }
  return out
}

const keysByFile = new Map<string, Set<string>>()
for (const file of clientFiles) {
  const source = readFileSync(file, 'utf8')
  const keys = new Set<string>()
  // Key-shaped quoted literals only. A broad quote pairing breaks on an
  // apostrophe in JSX text; catalog keys themselves are ASCII slugs and dots.
  for (const match of source.matchAll(/(['"])([A-Za-z0-9_.-]+)\1/g)) {
    const value = match[2]
    if (value && keySet.has(value)) keys.add(value)
  }
  for (const match of source.matchAll(/`([^`$]*)\$\{/g)) {
    const prefix = match[1] ?? ''
    if (prefix.length < 3) continue
    for (const key of keySet) if (key.startsWith(prefix)) keys.add(key)
  }
  for (const match of source.matchAll(/\bplural\(\s*'([^']+)'/g)) {
    const prefix = `${match[1]}.`
    for (const key of keySet) if (key.startsWith(prefix)) keys.add(key)
  }
  keysByFile.set(file, keys)
}

const appFile = join(root, 'src', 'App.tsx')
const appSource = readFileSync(appFile, 'utf8')
const lazyViews = new Map<string, string>()
for (const match of appSource.matchAll(/const (\w+) = lazy\(\(\) =>\s*import\('([^']+)'\)/g)) {
  const target = resolveSrc(match[2]!, appFile)
  if (target) lazyViews.set(match[1]!, target)
}
const staticViews = new Map<string, string>()
for (const match of appSource.matchAll(/import \{ (\w+) \} from '(\.\/views\/[^']+)'/g)) {
  const target = resolveSrc(match[2]!, appFile)
  if (target) staticViews.set(match[1]!, target)
}
const routeIds = [...appSource.matchAll(/\{ id: '([^']+)', labelKey:/g)].map((match) => match[1]!)
const sectionComponents = new Map<string, string>()
for (const match of appSource.matchAll(/section === '([^']+)' &&\s*\(?\s*<(\w+)/g)) sectionComponents.set(match[1]!, match[2]!)

// The shell is everything statically reachable from the entry and App.tsx
// (including the default OverviewView). Lazy view routes are separate.
const shellFiles = new Set<string>()
const shellStack = [join(root, 'src', 'main.tsx'), appFile]
while (shellStack.length > 0) {
  const file = shellStack.pop()!
  if (shellFiles.has(file)) continue
  shellFiles.add(file)
  for (const next of staticImports(file)) shellStack.push(next)
}
const coreKeys = new Set<string>()
for (const file of shellFiles) for (const key of keysByFile.get(file) ?? []) coreKeys.add(key)

// One chunk per view module; two routes that share a view share its chunk.
const viewChunks = new Map<string, Set<string>>()
for (const viewFile of [...lazyViews.values(), ...staticViews.values()]) {
  if (shellFiles.has(viewFile)) continue
  const closure = new Set<string>()
  const stack = [viewFile]
  while (stack.length > 0) {
    const file = stack.pop()!
    if (closure.has(file)) continue
    closure.add(file)
    for (const next of allImports(file)) stack.push(next)
  }
  const chunkKeys = new Set<string>()
  for (const file of closure) {
    for (const key of keysByFile.get(file) ?? []) if (!coreKeys.has(key)) chunkKeys.add(key)
  }
  viewChunks.set(viewFile, chunkKeys)
}

const routeChunk = new Map<string, string | null>()
for (const route of routeIds) {
  const component = sectionComponents.get(route)
  if (!component) throw new Error(`i18n-build: no section condition for route ${route}`)
  const viewFile = lazyViews.get(component) ?? staticViews.get(component)
  if (!viewFile) throw new Error(`i18n-build: no import for ${component} (route ${route})`)
  if (shellFiles.has(viewFile)) {
    routeChunk.set(route, null)
    continue
  }
  const chunkName = relative(join(root, 'src', 'views'), viewFile).replace(/\\/g, '/').replace(/\.tsx?$/, '').replace(/[^A-Za-z0-9_-]/g, '-')
  routeChunk.set(route, chunkName)
}

const assignedKeys = new Set<string>([...coreKeys])
for (const keys of viewChunks.values()) for (const key of keys) assignedKeys.add(key)
const restKeys = new Set(entries.map((entry) => entry.key).filter((key) => !assignedKeys.has(key)))

const partialBody = (keys: Set<string>) =>
  [...keys]
    .sort()
    .map((key) => `  ${quote(key)}: ${quote(entryByKey.get(key)!.pl)},`)
    .join('\n')
const partialHeader =
  `${header}import type { pl } from './pl'\n\nexport const plPartial: Partial<Record<keyof typeof pl, string>> = {\n`

await emitCatalog(join(root, 'src/lib/locales/pl.core.ts'), `${partialHeader}${partialBody(coreKeys)}\n}\n`)
await emitCatalog(join(root, 'src/lib/locales/pl.rest.ts'), `${partialHeader}${partialBody(restKeys)}\n}\n`)
const chunkFiles = new Map<string, string>()
for (const [viewFile, keys] of viewChunks) {
  const chunkName = relative(join(root, 'src', 'views'), viewFile).replace(/\\/g, '/').replace(/\.tsx?$/, '').replace(/[^A-Za-z0-9_-]/g, '-')
  const target = join(root, 'src/lib/locales/pl-split', `${chunkName}.ts`)
  chunkFiles.set(chunkName, target)
  const body = `${header}import type { pl } from '../pl'\n\nexport const plViewKeys: Partial<Record<keyof typeof pl, string>> = {\n${partialBody(keys)}\n}\n`
  await emitCatalog(target, body)
}
const sectionEntries = routeIds.map((route) => {
  const chunk = routeChunk.get(route)
  if (!chunk) return `  '${route}': undefined,`
  return `  '${route}': () => import('./pl-split/${chunk}').then((module) => module.plViewKeys),`
})
const sectionsSource = `${header}import type { pl } from './pl'\n\nexport type PlSectionLoader = () => Promise<Partial<Record<keyof typeof pl, string>>>\n\n// Generated from the route table in src/App.tsx: one lazy Polish catalog chunk\n// per view. Routes that share a view share the chunk; the default route keeps\n// its words in pl.core.ts and has no loader here.\nexport const plSectionLoaders: Record<string, PlSectionLoader | undefined> = {\n${sectionEntries.join('\n')}\n}\n`
await emitCatalog(join(root, 'src/lib/locales/pl.sections.ts'), sectionsSource)
await emitCatalog(
  join(root, 'src/lib/locales/pl.rest-loader.ts'),
  `${header}export const loadPlRest = () => import('./pl.rest').then((module) => module.plPartial)\n`,
)

process.stdout.write(
  `i18n build: ${entries.length} keys (${base.length} hand-written, ${extracted.length} extracted), de ${Object.keys(german).length}/${entries.length}, es ${spanishKeys.size}/${entries.length}, uk ${ukrainianKeys.size}/${entries.length}, fr ${frenchKeys.size}/${entries.length}, 0 gaps; pl split: core ${coreKeys.size}, ${chunkFiles.size} view chunks, rest ${restKeys.size}\n`,
)

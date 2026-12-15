// Validates the Ukrainian translation parts before they are merged into
// `src/lib/locales/uk.ts`.
//
//   npx tsx scripts/i18n-uk-parts.mts            # validate the parts
//   npx tsx scripts/i18n-uk-parts.mts --next=300 # print the next 300 keys to translate
//   npx tsx scripts/i18n-uk-parts.mts --next=10 --offset=0 --order=de
//
// The parts live in `scripts/i18n-uk/part-NN.json` and are ordered like the
// German parts (`scripts/i18n-de/*.json`, sorted by name), so the Ukrainian
// catalog can be resumed from any point and diffed against the German one.
//
// What it refuses, per part and across parts:
//   - a key that no catalog has,
//   - the same key in two parts,
//   - an empty or whitespace-only value,
//   - a value that lost or changed a `{slot}`,
//   - a value byte-identical to English that is not on the allowlist.
//
// A missing key is not an error here: the parts are a work in progress and the
// merge to `locales/uk.ts` happens only when every key is present.

import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

interface Entry {
  key: string
  en: string
}

const root = process.cwd()
const base: Array<{ key: string; en: string }> = JSON.parse(
  await readFile(join(root, 'scripts', 'i18n-base.json'), 'utf8'),
)
const extracted: Array<{ key: string }> = JSON.parse(await readFile(join(root, 'scripts', 'i18n-catalog.json'), 'utf8'))
const english: Record<string, string> = JSON.parse(await readFile(join(root, 'scripts', 'i18n-en.json'), 'utf8'))
const allow = new Set<string>(
  JSON.parse(await readFile(join(root, 'scripts', 'i18n-uk-allow-english.json'), 'utf8')) as string[],
)

// Catalog order: the extracted strings in key order (the hand-written base
// keys are covered by the German part-00 order below).
const catalog: Entry[] = extracted.map((entry) => ({ key: entry.key, en: english[entry.key]! }))
const baseByKey = new Map(base.map((entry) => [entry.key, entry.en]))
const germanFiles = (await readdir(join(root, 'scripts', 'i18n-de'))).filter((name) => name.endsWith('.json')).sort()
const order: string[] = []
for (const name of germanFiles) {
  const part: Record<string, string> = JSON.parse(await readFile(join(root, 'scripts', 'i18n-de', name), 'utf8'))
  for (const key of Object.keys(part)) order.push(key)
}

const englishOf = (key: string) => baseByKey.get(key) ?? english[key] ?? ''
const slots = (text: string) => (text.match(/\{(\w+)\}/g) ?? []).sort().join(',')

const ukDir = join(root, 'scripts', 'i18n-uk')
let ukFiles: string[] = []
try {
  ukFiles = (await readdir(ukDir)).filter((name) => name.endsWith('.json')).sort()
} catch {
  ukFiles = []
}

const errors: string[] = []
const ukrainian: Record<string, string> = {}
const owner: Record<string, string> = {}
let partCount = 0

for (const name of ukFiles) {
  let part: Record<string, unknown>
  try {
    part = JSON.parse(await readFile(join(ukDir, name), 'utf8'))
  } catch (error) {
    errors.push(`${name}: not valid JSON (${(error as Error).message})`)
    continue
  }
  partCount += 1
  for (const [key, raw] of Object.entries(part)) {
    if (typeof raw !== 'string') {
      errors.push(`${name}: ${key} is not a string`)
      continue
    }
    if (key in owner) {
      errors.push(`${name}: ${key} is already in ${owner[key]}`)
      continue
    }
    if (!baseByKey.has(key) && !(key in english)) {
      errors.push(`${name}: ${key} is not a catalog key`)
      continue
    }
    if (!raw.trim()) {
      errors.push(`${name}: ${key} is empty`)
      continue
    }
    if (slots(raw) !== slots(englishOf(key))) {
      errors.push(`${name}: ${key} changes the slots (en ${slots(englishOf(key))} / es ${slots(raw)})`)
      continue
    }
    if (raw === englishOf(key) && !allow.has(key)) {
      errors.push(`${name}: ${key} repeats the English text and is not on the allowlist`)
      continue
    }
    ukrainian[key] = raw
    owner[key] = name
  }
}

const pending = order.filter((key) => !(key in ukrainian))
const total = order.length
process.stdout.write(`uk parts: ${partCount} file(s), ${Object.keys(ukrainian).length} / ${total} keys translated, ${pending.length} pending\n`)
for (const name of ukFiles) {
  const count = Object.values(owner).filter((value) => value === name).length
  process.stdout.write(`  ${name}: ${count}\n`)
}
if (errors.length > 0) {
  process.stdout.write(`FAIL ${errors.length} error(s), first: ${errors[0]}\n`)
  for (const error of errors.slice(0, 20)) process.stdout.write(`  ${error}\n`)
  process.exit(1)
}
if (pending.length > 0) process.stdout.write(`next key: ${pending[0]}\n`)

const args = process.argv.slice(2)
const flag = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1]
const next = Number(flag('next') ?? 0)
if (next > 0) {
  const offset = Number(flag('offset') ?? 0)
  const slice = pending.slice(offset, offset + next)
  for (const key of slice) process.stdout.write(`${key} | ${englishOf(key)}\n`)
  process.stdout.write(`--- ${slice.length} key(s), offset ${offset}, next offset ${offset + slice.length}\n`)
}

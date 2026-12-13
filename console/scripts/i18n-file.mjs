// Prints the catalog strings a source file uses, in catalog order:
//   node scripts/i18n-file.mjs src/views/SomeView.tsx
import { readFileSync } from 'node:fs'
const file = process.argv[2]
const source = readFileSync(file, 'utf8')
const catalog = JSON.parse(readFileSync('scripts/i18n-catalog.json', 'utf8'))
const byKey = new Map(catalog.map((entry) => [entry.key, entry.pl]))
const used = new Set([...source.matchAll(/__t\(\s*'([^']+)'/g)].map((m) => m[1]))
const rows = catalog.filter((entry) => used.has(entry.key))
process.stdout.write(`# ${file}: ${rows.length} strings, ${rows.reduce((n, r) => n + (byKey.get(r.key) ?? '').length, 0)} chars\n`)
for (const row of rows) process.stdout.write(`${row.key}|${row.pl.replace(/\n/g, ' ')}\n`)

/*
  Lists the JavaScript in the initial page closure from the built site.

  The entry script is read from dist/client/index.html. Every chunk reachable
  through static imports is in the closure. For each chunk the script prints
  raw bytes, gzip level 9 bytes (the same measure as scripts/check-budget.mjs)
  and every static importer. It also summarizes which source sections are still
  statically bundled although they are only used below the fold or after a
  click, so deferred work can be moved out of the first paint.

  Usage: node scripts/initial-closure.mjs [dist/client]
*/
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const DIST = process.argv[2] ?? 'dist/client'
const ASSETS = join(DIST, 'assets')

const STATIC_IMPORT = /\b(?:from|import)\s*["']\.\/([^"']+\.js)["']/g
const DYNAMIC_IMPORT = /\bimport\s*\(\s*["']\.\/([^"']+\.js)["']\s*\)/g
const matches = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1])

let html
let files
try {
  html = await readFile(join(DIST, 'index.html'), 'utf8')
  files = (await readdir(ASSETS)).filter((name) => name.endsWith('.js')).sort()
} catch {
  console.error(`initial-closure: cannot read ${DIST}; run the root build first`)
  process.exit(1)
}

const entryMatch = html.match(/<script[^>]+src="\/assets\/([^"]+\.js)"/)
if (!entryMatch) {
  console.error('initial-closure: cannot find the entry script in dist/client/index.html')
  process.exit(1)
}

const entry = entryMatch[1]
const chunks = new Map()
for (const name of files) {
  const bytes = await readFile(join(ASSETS, name))
  const code = bytes.toString('utf8')
  chunks.set(name, {
    name,
    raw: bytes.length,
    gzip: gzipSync(bytes, { level: 9 }).length,
    staticImports: [...new Set(matches(code, STATIC_IMPORT))].filter((dep) => files.includes(dep)),
    dynamicImports: [...new Set(matches(code, DYNAMIC_IMPORT))].filter((dep) => files.includes(dep)),
  })
}

const initial = new Set([entry])
const queue = [entry]
while (queue.length) {
  const name = queue.pop()
  for (const dep of chunks.get(name)?.staticImports ?? []) {
    if (initial.has(dep)) continue
    initial.add(dep)
    queue.push(dep)
  }
}

const importers = new Map(files.map((name) => [name, []]))
for (const [name, chunk] of chunks) {
  for (const dep of chunk.staticImports) importers.get(dep)?.push(name)
}

const rows = [...initial].sort().map((name) => {
  const chunk = chunks.get(name)
  const all = importers.get(name) ?? []
  const initialImporters = all.filter((importer) => initial.has(importer))
  const lazyImporters = all.filter((importer) => !initial.has(importer))
  return {
    name: `assets/${name}`,
    raw: chunk.raw,
    gzip: chunk.gzip,
    entry: name === entry,
    initialImporters: name === entry ? ['index.html'] : initialImporters.sort(),
    lazyImporters: lazyImporters.sort(),
  }
})

const totalRaw = rows.reduce((sum, row) => sum + row.raw, 0)
const totalGzip = rows.reduce((sum, row) => sum + row.gzip, 0)

console.log('Initial closure (static imports from dist/client/index.html)')
console.log(`entry: assets/${entry}`)
console.log('')
console.log('| Chunk | Raw B | Gzip level 9 B | Imported by (initial closure) | Shared with on-demand chunks |')
console.log('| --- | ---: | ---: | --- | --- |')
for (const row of rows) {
  const lazy = row.lazyImporters.length === 0
    ? 'none'
    : `${row.lazyImporters.length} (${row.lazyImporters.join(', ')})`
  console.log(`| \`${row.name}\` | ${row.raw.toLocaleString('en-US')} | ${row.gzip.toLocaleString('en-US')} | ${row.initialImporters.join(', ')} | ${lazy} |`)
}
console.log(`| **Total** | **${totalRaw.toLocaleString('en-US')}** | **${totalGzip.toLocaleString('en-US')}** | | |`)
console.log('')
console.log(`Initial closure total: ${totalRaw} B raw, ${totalGzip} B gzip level 9 across ${rows.length} chunk(s).`)

/* Source audit: static section imports in Home/App are candidates for deferral
   when they are below the fold, click-only or route-only. */
const ROLES = {
  Hero: 'first paint',
  Nav: 'first paint',
  Home: 'first paint',
  Footer: 'below the fold',
  Cost: 'below the fold',
  Catalogue: 'below the fold (charts, comparison tables, scroll animations)',
  CatalogSearch: 'click-only search shell, below the fold',
  Inside: 'below the fold (chart, tables, scroll animations)',
  NotFound: '404 route only',
}

async function staticSections(file, pattern) {
  let source
  try {
    source = await readFile(file, 'utf8')
  } catch {
    return []
  }
  const found = []
  for (const match of source.matchAll(pattern)) {
    const component = match[1].trim().split(/\s+as\s+/)[0].replace(/^\{|\}$/g, '').trim()
    const moduleName = match[2]
    if (moduleName === 'layouts') continue
    found.push({ file: `src/sections/${moduleName}.tsx`, component })
  }
  return found
}

const homeSections = await staticSections('src/pages/Home.tsx', /^import\s+\{([^}]+)\}\s+from\s+'\.\.\/sections\/([^']+)'/gm)
const appSections = await staticSections('src/App.tsx', /^import\s+\{([^}]+)\}\s+from\s+'\.\/sections\/([^']+)'/gm)
const appRoutes = await staticSections('src/App.tsx', /^import\s+\{([^}]+)\}\s+from\s+'\.\/pages\/([^']+)'/gm)
const sourceAudit = [...homeSections, ...appSections, ...appRoutes]
  .map((item) => ({ ...item, role: ROLES[item.component] ?? 'unclassified' }))

console.log('')
console.log('Source audit (static section/page imports in Home.tsx and App.tsx)')
if (sourceAudit.length === 0) {
  console.log('- none found')
} else {
  for (const item of sourceAudit) {
    const flag = item.role === 'first paint' ? 'first paint' : `can be deferred: ${item.role}`
    console.log(`- ${item.file} (${item.component}): ${flag}`)
  }
}

const homeSource = await readFile('src/pages/Home.tsx', 'utf8').catch(() => '')
const deferredImports = [...new Set(matches(homeSource, /import\('\.\.\/sections\/([^']+)'\)/g))].sort()
console.log('')
console.log(`Deferred section imports in Home.tsx (already outside the initial closure): ${deferredImports.join(', ') || 'none'}`)

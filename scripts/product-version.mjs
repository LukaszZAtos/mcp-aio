/*
  Writes src/product.ts from console/package.json when the mcp-aio repository is
  next to the site (the repository root, or MCP_AIO_DIR). The footer shows both
  numbers, so a reader can see whether the page is behind the product.

  Run by `bun run build`. Outside the repository it leaves the committed value
  alone and says so.
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const PKG = join(ROOT, 'console/package.json')
const TARGET = 'src/product.ts'

const today = new Date().toISOString().slice(0, 10)
const pretty = new Date(`${today}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

let version = null
try {
  version = JSON.parse(await readFile(PKG, 'utf8')).version
} catch {
  console.log(`product-version: no ${PKG}, keeping the committed src/product.ts`)
}

if (version) {
  const body = `/*
  The product version the page was last built against, next to the version the
  page describes (FACTS.version). \`scripts/product-version.mjs\` rewrites this
  file from console/package.json when the repository is next to the site, so a
  build inside the repository always carries the real number. Outside the
  repository the committed value stays, and \`bun run check:repo\` prints the gap.
*/
export const PRODUCT = {
  version: '${version}',
  checked: '${pretty}',
} as const
`
  const current = await readFile(TARGET, 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(TARGET, body)
    console.log(`product-version: ${version} written to ${TARGET}`)
  } else {
    console.log(`product-version: ${version} already in ${TARGET}`)
  }
}

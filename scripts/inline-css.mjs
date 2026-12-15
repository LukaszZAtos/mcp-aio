/*
  Inlines the built stylesheet into index.html so the first paint does not
  wait for a second request. The CSS is the same file Vite emitted; the
  stylesheet link is replaced by a style element and the asset is removed so
  the page is not shipped twice.

  Run by `bun run build` after Vite and postbuild.
*/
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const HTML = 'dist/client/index.html'
const ASSETS = 'dist/client/assets'

const html = await readFile(HTML, 'utf8')
const link = /<link\b[^>]*rel=["']stylesheet["'][^>]*>/i
let next = html.replace(link, (tag) => {
  const href = tag.match(/href=["']([^"']+\.css)["']/i)?.[1]
  if (!href) return tag
  return `<style data-inline-css="${href}">/*__INLINE_CSS__*/</style>`
})

if (next === html) {
  console.log('inline-css: no stylesheet link found, skipped')
  process.exit(0)
}

const href = next.match(/data-inline-css="([^"]+\.css)"/)?.[1]
const file = join('dist/client', href.replace(/^\//, ''))
const css = await readFile(file, 'utf8')
next = next.replace('/*__INLINE_CSS__*/', () => css.replace(/<\/style/gi, '<\\/style'))
await writeFile(HTML, next)
await rm(file)

for (const name of await readdir(ASSETS)) {
  if (name.endsWith('.css')) await rm(join(ASSETS, name))
}

console.log(`inline-css: inlined ${href} (${(Buffer.byteLength(css) / 1024).toFixed(1)} kB)`)

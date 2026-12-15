/*
  Fetches the three Latin WOFF2 faces the page self-hosts into public/fonts/
  and checks each file by SHA-256. The files are build inputs, ignored in git
  like the responsive image steps. The URLs are the Google Fonts v20/v15/v24
  files the page used before; self-hosting removes the third-party stylesheet
  and the second origin from the critical path.

  Run by `bun run build` before Vite copies public/ into dist/.
*/
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const OUT = 'public/fonts'

const FONTS = [
  {
    name: 'jost-latin.woff2',
    url: 'https://fonts.gstatic.com/s/jost/v20/92zatBhPNqw73oTd4g.woff2',
    sha256: '7726a5cd6f3c0e876c028ea2a643d45f7aad4b0f164b70966c669f4a4668f4b9',
  },
  {
    name: 'source-serif-4-latin.woff2',
    url: 'https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gb8tc.woff2',
    sha256: 'f2ea9c12d2fe9bd3a9589b02ad2c0909da88f30938c91adc838c4f4098f9f9e0',
  },
  {
    name: 'jetbrains-mono-latin.woff2',
    url: 'https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwg.woff2',
    sha256: '83c005d49d8a6a50474c73a5a36ac0468076e9c4a29da7bdb14995d80560a5be',
  },
]

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

await mkdir(OUT, { recursive: true })
let fetched = 0

for (const font of FONTS) {
  const path = join(OUT, font.name)
  const existing = await readFile(path).catch(() => null)
  if (existing && digest(existing) === font.sha256) continue

  const res = await fetch(font.url)
  if (!res.ok) throw new Error(`fetch-fonts: ${font.url} returned ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (digest(bytes) !== font.sha256) throw new Error(`fetch-fonts: ${font.name} checksum mismatch`)
  await writeFile(path, bytes)
  fetched += 1
}

console.log(`fetch-fonts: ${FONTS.length} font(s) ready in ${OUT} (fetched ${fetched})`)

/*
  Copies the console captures the page shows from the mcp-aio repository into
  public/images/, so a fresh clone builds a page with its images and nothing
  points outside the repository.

  - hero      console/docs/proof-themes/phosphor-overview.png             (2880×1800)
  - catalogue console/docs/proof-i18n/mcp-catalog-and-bridge-en-1440.png  (1280×844)
  - approvals console/docs/proof-i18n/approval-gate-en-1440.png           (1280×844)

  These PNGs are inputs for scripts/responsive-images.mjs; postbuild removes
  them from the build, so the page ships the WebP steps only.

  Outside the repository it leaves public/images alone and says so.
*/
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const OUT = 'public/images'

const FILES = [
  ['console/docs/proof-themes/phosphor-overview.png', 'console-overview.png'],
  ['console/docs/proof-i18n/mcp-catalog-and-bridge-en-1440.png', 'console-catalog.png'],
  ['console/docs/proof-i18n/approval-gate-en-1440.png', 'console-approval.png'],
]

await mkdir(OUT, { recursive: true })
const wanted = new Set(FILES.map(([, to]) => to))

let copied = 0
for (const [from, to] of FILES) {
  const source = join(ROOT, from)
  try {
    await stat(source)
  } catch {
    console.log(`copy-images: no ${source}, keeping ${OUT}/${to}`)
    continue
  }
  await copyFile(source, join(OUT, to))
  copied += 1
  console.log(`copy-images: ${from} -> ${OUT}/${to}`)
}

/* A capture the page no longer shows cannot stay behind and hide a missing figure. */
for (const name of await readdir(OUT)) {
  if (!/^console-.*\.(png|webp)$/.test(name) || wanted.has(name)) continue
  await rm(join(OUT, name))
  console.log(`copy-images: removed stale ${OUT}/${name}`)
}

if (copied === 0) console.log('copy-images: nothing to copy, public/images is unchanged')

/*
  Copies the console captures the page shows from the mcp-aio repository into
  public/images/, so a fresh clone builds a page with its images and nothing
  points outside the repository.

  The hero is console/docs/proof-themes/phosphor-overview.png (2880×1800, the
  console at 1440 px and 2x). It is already tracked in the repository, so the
  site does not carry a second copy of the same 200 KB.

  Run by `bun run build`. Outside the repository it leaves public/images alone
  and says so.
*/
import { copyFile, mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const OUT = 'public/images'

const FILES = [
  ['console/docs/proof-themes/phosphor-overview.png', 'console-overview.png'],
]

await mkdir(OUT, { recursive: true })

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
if (copied === 0) console.log('copy-images: nothing to copy, public/images is unchanged')

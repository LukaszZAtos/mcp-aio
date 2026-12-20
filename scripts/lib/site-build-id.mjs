/*
  One deterministic identity for the root site sources.

  The id is the first 16 hex characters of SHA-256 over the paths and bytes of
  every file that can change the built page. Build outputs and files rewritten
  during `bun run build` (`src/product.ts`,   `src/release-history.generated.json`,
  `src/tools-catalog.generated.json`,
  `src/hosts.generated.json`,
  `src/hosts.generated.json`,
  `src/build-id.ts`, generated fonts,
  responsive images, captured gallery PNGs and og-image) are excluded, so the
  same commit produces the same id before and after a build or capture run.

  `scripts/build-id.mjs` writes the id into `src/build-id.ts`; `vite.config.ts`
  exposes it in the page as `<meta name="mcp-aio-build">`; and
  `scripts/check-site-build.mjs` compares the live page with the id computed
  from the checked-out main tree.
*/
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT_FILES = [
  'index.html',
  'package.json',
  'bun.lock',
  'tsconfig.json',
  'vite.config.ts',
  'console/package.json',
]

const TREES = ['src', 'scripts', 'public']

const EXCLUDED_FILES = new Set([
  'src/build-id.ts',
  'src/product.ts',
  'src/release-history.generated.json',
  'src/tools-catalog.generated.json',
  'public/og-image.png',
])

const EXCLUDED_DIRS = ['public/fonts/', 'public/images/resp/', 'public/images/captures/']

const toPosix = (value) => value.split('\\').join('/')

async function walk(root, relativeDir, files) {
  const entries = await readdir(join(root, relativeDir), { withFileTypes: true })
  for (const entry of entries) {
    const relativePath = toPosix(join(relativeDir, entry.name))
    if (entry.isDirectory()) {
      if (entry.name === '__pycache__') continue
      if (EXCLUDED_DIRS.some((dir) => `${relativePath}/`.startsWith(dir))) continue
      await walk(root, relativePath, files)
    } else if (entry.isFile()) {
      if (EXCLUDED_FILES.has(relativePath)) continue
      if (EXCLUDED_DIRS.some((dir) => relativePath.startsWith(dir))) continue
      files.push(relativePath)
    }
  }
}

export async function siteBuildFiles(root = '.') {
  const files = []
  for (const file of ROOT_FILES) files.push(file)
  for (const tree of TREES) await walk(root, tree, files)
  return [...new Set(files)].sort()
}

export async function computeSiteBuildId(root = '.') {
  const hash = createHash('sha256')
  const files = await siteBuildFiles(root)
  for (const file of files) {
    hash.update(file)
    hash.update('\0')
    hash.update(await readFile(join(root, file)))
    hash.update('\0')
  }
  return hash.digest('hex').slice(0, 16)
}

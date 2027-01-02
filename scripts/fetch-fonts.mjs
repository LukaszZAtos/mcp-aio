/*
  Fetches the six WOFF2 faces the page self-hosts into public/fonts/ and
  checks each file by SHA-256: Jost, Source Serif 4 and JetBrains Mono, each
  in the `latin` and `latin-ext` subsets. The files are build inputs, ignored
  in git like the responsive image steps. The URLs are the Google Fonts
  v20/v15/v24 files; self-hosting removes the third-party stylesheet and the
  second origin from the critical path, and `latin-ext` keeps Polish
  diacritics in the same families instead of a system fallback.

  Run by `bun run build` before Vite copies public/ into dist/.
*/
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { fetchWithRetry } from './lib/http-retry.mjs'

const OUT = 'public/fonts'

const FONTS = [
  {
    name: 'jost-latin.woff2',
    url: 'https://fonts.gstatic.com/s/jost/v20/92zatBhPNqw73oTd4g.woff2',
    sha256: '7726a5cd6f3c0e876c028ea2a643d45f7aad4b0f164b70966c669f4a4668f4b9',
  },
  {
    name: 'jost-latin-ext.woff2',
    url: 'https://fonts.gstatic.com/s/jost/v20/92zatBhPNqw73ord4iYl.woff2',
    sha256: '312ef2b80cefd8d6fd0e8553536862e7103f80be117a5aeba333dac68e4c0a6a',
  },
  {
    name: 'source-serif-4-latin.woff2',
    url: 'https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gb8tc.woff2',
    sha256: 'f2ea9c12d2fe9bd3a9589b02ad2c0909da88f30938c91adc838c4f4098f9f9e0',
  },
  {
    name: 'source-serif-4-latin-ext.woff2',
    url: 'https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gV8tenXg.woff2',
    sha256: '155f6e701097cc269cf8d5d7ac86795f263f1afbeb47c14d1d747108c9335389',
  },
  {
    name: 'jetbrains-mono-latin.woff2',
    url: 'https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwg.woff2',
    sha256: '83c005d49d8a6a50474c73a5a36ac0468076e9c4a29da7bdb14995d80560a5be',
  },
  {
    name: 'jetbrains-mono-latin-ext.woff2',
    url: 'https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPx7cwhsk.woff2',
    sha256: 'db5ff4db83e580426280e9337a58dc57d3a83784a1b03ad80914651594441d52',
  },
]

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

await mkdir(OUT, { recursive: true })
let fetched = 0

for (const font of FONTS) {
  const path = join(OUT, font.name)
  const existing = await readFile(path).catch(() => null)
  if (existing && digest(existing) === font.sha256) continue

  // R612: a runner can lose the route to fonts.gstatic.com for a moment
  // (ETIMEDOUT in the Root site browser E2E job). Retry a connection error or
  // a 429/5xx with backoff; a wrong checksum below still fails the build.
  const res = await fetchWithRetry(
    font.url,
    { timeoutMs: 20000 },
    {
      maxAttempts: 4,
      baseDelayMs: 2000,
      maxDelayMs: 10000,
      totalBudgetMs: 60000,
      retryStatuses: [429, 500, 502, 503, 504],
      retryNetworkErrors: true,
      onRetry: ({ attempt, delay, status }) => {
        console.log(`fetch-fonts: ${font.name} attempt ${attempt} failed (${status === 0 ? 'network error' : `HTTP ${status}`}), waiting ${Math.ceil(delay / 1000)} s`)
      },
    },
  )
  if (!res.ok) throw new Error(`fetch-fonts: ${font.url} returned ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (digest(bytes) !== font.sha256) throw new Error(`fetch-fonts: ${font.name} checksum mismatch`)
  await writeFile(path, bytes)
  fetched += 1
}

console.log(`fetch-fonts: ${FONTS.length} font(s) ready in ${OUT} (fetched ${fetched})`)

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Find the `console/` package root from both layouts the server runs in:
 * - TypeScript sources (`console/server.ts` or `console/agent-env-mcp-server/src/...`)
 * - the production bundle (`console/dist-server/server.mjs` or `stdio.mjs`).
 */
export function consoleRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    here,
    resolve(here, '..'),
    resolve(here, '..', '..'),
    resolve(here, '..', '..', '..'),
    process.cwd(),
    resolve(process.cwd(), '..'),
  ]
  for (const candidate of candidates) {
    try {
      const pkg = JSON.parse(readFileSync(join(candidate, 'package.json'), 'utf8')) as { name?: unknown }
      if (pkg.name === 'mcp-aio-console') return candidate
    } catch {
      // Try the next directory.
    }
  }
  return process.cwd()
}

/** True when this module runs inside the bundled `dist-server/` output. */
export function isBundledRuntime(): boolean {
  const here = dirname(fileURLToPath(import.meta.url))
  return here === resolve(consoleRoot(), 'dist-server')
}

/**
 * Resolve a file shipped with the server. In the source checkout it lives at
 * `sourceRelative`; in the production bundle it is copied to `bundledRelative`
 * under `dist-server/`.
 */
export function shippedAsset(sourceRelative: string, bundledRelative = sourceRelative): string {
  const root = consoleRoot()
  const source = resolve(root, sourceRelative)
  const bundled = resolve(root, 'dist-server', bundledRelative)
  const order = isBundledRuntime() ? [bundled, source] : [source, bundled]
  for (const candidate of order) {
    if (existsSync(candidate)) return candidate
  }
  return order[0]!
}

/** The stdio CLI entry beside the HTTP server: built JS in production, TS in dev. */
export function stdioEntry(): string {
  if (isBundledRuntime()) return resolve(consoleRoot(), 'dist-server', 'stdio.mjs')
  return resolve(consoleRoot(), 'agent-env-mcp-server', 'src', 'index.ts')
}

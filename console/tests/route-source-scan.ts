/**
 * R531: walk all console route source files, not only server.ts, so a new file
 * with a mutating Express route is discovered by the authz audit immediately.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { scanMutatingRoutes, type MutatingRouteScan } from '../agent-env-mcp-server/src/lib/route-authz-scan.js'

const SKIP_DIRS = new Set(['node_modules', 'dist', 'tests', 'docs', 'scripts', '.git', 'public', 'locales'])
const ROUTE_LINE = /^\s*(?:app|router)\.(post|patch|put|delete)\(\s*['"`]/m

export function loadMutatingRouteSources(consoleRoot: string): { files: string[]; routes: MutatingRouteScan[] } {
  const files: string[] = []
  const routes: MutatingRouteScan[] = []
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIRS.has(name)) continue
      const full = join(dir, name)
      const info = statSync(full)
      if (info.isDirectory()) {
        walk(full)
      } else if (name.endsWith('.ts')) {
        const source = readFileSync(full, 'utf8')
        if (!ROUTE_LINE.test(source)) continue
        const rel = relative(consoleRoot, full).replace(/\\/g, '/')
        files.push(rel)
        routes.push(...scanMutatingRoutes(source, rel))
      }
    }
  }
  walk(consoleRoot)
  return { files, routes }
}

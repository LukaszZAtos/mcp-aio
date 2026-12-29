/**
 * R569: server routes live in console/server.ts plus console/src/server/routes/*.ts.
 * Tests that inspect route source text read the combined text through this helper.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function readServerSource(serverTsPath: string): string {
  const parts = [readFileSync(serverTsPath, 'utf8')]
  const corePath = join(dirname(serverTsPath), 'server-core.ts')
  if (existsSync(corePath)) parts.push(readFileSync(corePath, 'utf8'))
  const routesDir = join(dirname(serverTsPath), 'src', 'server', 'routes')
  if (existsSync(routesDir)) {
    for (const name of readdirSync(routesDir).sort()) {
      if (name.endsWith('.ts')) parts.push(readFileSync(join(routesDir, name), 'utf8'))
    }
  }
  return parts.join('\n')
}

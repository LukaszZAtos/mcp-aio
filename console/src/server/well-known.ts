import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Roadmap P9: the metadata a client reads before it talks to `/mcp`.
 *
 * The name and the version come from one place. `src/facts.ts` at the
 * repository root is the file the page, the registry entry and this server
 * quote; `scripts/check-facts.mjs` keeps it equal to `console/package.json`, so
 * the console version is the fallback when the console runs outside the
 * repository (a packed install, a container).
 */
export const MCP_SERVER_NAME = 'agent-env'
export const MCP_REGISTRY_NAME = 'io.github/LukaszZAtos/agent-env-mcp-server'
export const MCP_TRANSPORT = 'streamable-http'
export const MCP_ENDPOINT = '/mcp'
export const MCP_AUTH = 'bearer'

/** The sentence a client gets when it asks for OAuth metadata. */
export const NO_OAUTH_DETAIL = 'This server does not use OAuth. Send Authorization: Bearer <token>.'

const VERSION_PATTERN = /version:\s*'([^']+)'/

/**
 * Read the product version from `src/facts.ts`. The console runs from
 * `console/`, so the file sits one level up; a direct run from the repository
 * root finds it in place. Nothing here is typed by hand.
 */
export function readProductVersion(fallback: string): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(process.cwd(), 'src', 'facts.ts'),
    resolve(process.cwd(), '..', 'src', 'facts.ts'),
    resolve(here, '..', '..', '..', 'src', 'facts.ts'),
    join(process.cwd(), 'src', 'facts.ts'),
  ]
  for (const path of candidates) {
    try {
      const match = VERSION_PATTERN.exec(readFileSync(path, 'utf8'))
      if (match?.[1]) return match[1]
    } catch {
      // The next candidate may exist; the fallback is always there.
    }
  }
  return fallback
}

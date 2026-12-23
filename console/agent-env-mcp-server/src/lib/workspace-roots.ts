import { delimiter, resolve } from 'node:path'

import type { Config } from '../config.js'
import { resolveInsideReal } from './fsx.js'

/**
 * Parse comma- or path-delimiter-separated extra workspace roots from env.
 * Returns normalized, deduplicated absolute paths.
 */
export function parseExtraWorkspaceRoots(raw: string | undefined): string[] {
  const text = raw?.trim()
  if (!text) return []
  const parts = text
    .split(new RegExp(`[,${delimiter === ':' ? ':' : ';'}]`))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && !entry.includes('\0'))
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of parts) {
    const abs = resolve(part)
    if (!seen.has(abs)) {
      seen.add(abs)
      out.push(abs)
    }
  }
  return out
}

/**
 * Return allowed roots for the given scope.
 * For `sandbox`, only `config.sandboxDir` is allowed.
 * For `workspace`, combines `config.workspaceDir`, `config.extraWorkspaceRoots`,
 * and any per-session `clientRoots` declared via `roots/list`.
 */
export function resolveWorkspaceRoots(
  config: Config,
  scope: 'workspace' | 'sandbox',
  clientRoots?: () => string[],
): string[] {
  if (scope === 'sandbox') return [config.sandboxDir]
  const candidates = [
    config.workspaceDir,
    ...(config.extraWorkspaceRoots ?? []),
    ...(clientRoots?.() ?? []),
  ]
  const seen = new Set<string>()
  const out: string[] = []
  for (const root of candidates) {
    const clean = root.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
  }
  return out
}

/**
 * Resolve `targetPath` inside the first matching allowed root.
 * Throws the first `PathError` if the path escapes all allowed roots.
 */
export async function resolveWorkspaceTarget(
  config: Config,
  scope: 'workspace' | 'sandbox',
  targetPath: string,
  clientRoots?: () => string[],
): Promise<{ root: string; target: string }> {
  const roots = resolveWorkspaceRoots(config, scope, clientRoots)
  let firstError: unknown
  for (const root of roots) {
    try {
      return { root, target: await resolveInsideReal(root, targetPath) }
    } catch (error) {
      if (firstError === undefined) firstError = error
    }
  }
  throw firstError instanceof Error ? firstError : new Error('Path is outside the allowed roots.')
}

import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * R159 (L7): client roots from `roots/list`.
 *
 * A client may expose one or more workspace roots as `file://` URIs. They are
 * an additional allowlist next to `AGENT_ENV_WORKSPACE_DIR`, never a
 * replacement: when the client declares no roots, or the request fails, the
 * configured workspace stays the only root. The cache is per MCP session so
 * one client's roots never leak into another session.
 */
export interface ClientRoot {
  uri: string
  name?: string
}

export interface ClientRootsSnapshot {
  supported: boolean
  roots: string[]
  updatedAt: string | null
  error: string | null
}

export const MAX_CLIENT_ROOTS = 20

/** Validate and normalize raw `roots/list` entries into absolute file paths. */
export function normalizeClientRootUris(raw: unknown): { roots: string[]; rejected: number } {
  if (!Array.isArray(raw)) return { roots: [], rejected: 0 }
  const roots: string[] = []
  let rejected = 0
  for (const entry of raw.slice(0, MAX_CLIENT_ROOTS * 2)) {
    const uri =
      typeof entry === 'string'
        ? entry
        : entry && typeof entry === 'object' && typeof (entry as { uri?: unknown }).uri === 'string'
          ? (entry as { uri: string }).uri
          : null
    if (!uri || uri.length > 2048 || uri.includes('\0')) {
      rejected += 1
      continue
    }
    let parsed: URL
    try {
      parsed = new URL(uri)
    } catch {
      rejected += 1
      continue
    }
    if (parsed.protocol !== 'file:') {
      rejected += 1
      continue
    }
    let path: string
    try {
      path = fileURLToPath(parsed)
    } catch {
      rejected += 1
      continue
    }
    if (!isAbsolute(path) || path.includes('\0')) {
      rejected += 1
      continue
    }
    const clean = path.length > 1 ? path.replace(/[\\/]+$/, '') : path
    if (!roots.includes(clean)) roots.push(clean)
    if (roots.length >= MAX_CLIENT_ROOTS) break
  }
  return { roots, rejected }
}

/** Keep only roots that exist and are directories. */
export async function existingDirectories(paths: readonly string[]): Promise<string[]> {
  const out: string[] = []
  for (const path of paths) {
    try {
      const info = await stat(path)
      if (info.isDirectory()) out.push(path)
    } catch {
      // A missing or unreadable root is ignored; the configured workspace stays.
    }
  }
  return out
}

export class ClientRootsRegistry {
  private readonly snapshots = new Map<string, ClientRootsSnapshot>()

  set(sessionId: string, snapshot: ClientRootsSnapshot): void {
    this.snapshots.set(sessionId, snapshot)
  }

  get(sessionId: string): ClientRootsSnapshot | undefined {
    return this.snapshots.get(sessionId)
  }

  roots(sessionId: string): string[] {
    return this.snapshots.get(sessionId)?.roots ?? []
  }

  delete(sessionId: string): void {
    this.snapshots.delete(sessionId)
  }

  clear(): void {
    this.snapshots.clear()
  }

  get size(): number {
    return this.snapshots.size
  }
}

export interface RootsCapableServer {
  getClientCapabilities?: () => unknown
  listRoots?: () => Promise<{ roots?: unknown }>
}

/**
 * Ask the client for its roots once and cache the valid directories.
 * A client without the `roots` capability, or a failed request, keeps the
 * configured workspace and records a short error without any root content.
 */
export async function refreshClientRoots(
  server: RootsCapableServer,
  sessionId: string,
  registry: ClientRootsRegistry,
): Promise<ClientRootsSnapshot> {
  const capabilities = server.getClientCapabilities?.()
  const rootsCapability =
    capabilities && typeof capabilities === 'object'
      ? (capabilities as Record<string, unknown>).roots
      : undefined
  if (!rootsCapability || typeof rootsCapability !== 'object' || typeof server.listRoots !== 'function') {
    const snapshot: ClientRootsSnapshot = {
      supported: false,
      roots: [],
      updatedAt: new Date().toISOString(),
      error: null,
    }
    registry.set(sessionId, snapshot)
    return snapshot
  }
  try {
    const result = await server.listRoots()
    const normalized = normalizeClientRootUris(result?.roots)
    const roots = await existingDirectories(normalized.roots)
    const snapshot: ClientRootsSnapshot = {
      supported: true,
      roots,
      updatedAt: new Date().toISOString(),
      error: normalized.rejected > 0 ? `${normalized.rejected} root(s) ignored` : null,
    }
    registry.set(sessionId, snapshot)
    return snapshot
  } catch {
    const snapshot: ClientRootsSnapshot = {
      supported: true,
      roots: [],
      updatedAt: new Date().toISOString(),
      error: 'roots/list failed; using the configured workspace',
    }
    registry.set(sessionId, snapshot)
    return snapshot
  }
}

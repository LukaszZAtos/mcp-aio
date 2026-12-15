import type { DatabaseSync } from 'node:sqlite'

/** Override for the derived index. JSON stays the source of truth either way. */
export type StorageBackend = 'auto' | 'sqlite' | 'json'

export function storageBackend(): StorageBackend {
  const raw = process.env.AGENT_ENV_STORAGE_BACKEND?.trim().toLowerCase()
  if (raw === 'json' || raw === 'off' || raw === 'legacy') return 'json'
  if (raw === 'sqlite' || raw === 'on') return 'sqlite'
  return 'auto'
}

export interface SqliteDriver {
  DatabaseSync: new (path: string) => DatabaseSync
}

let cachedDriver: Promise<SqliteDriver | null> | undefined

/**
 * Loads `node:sqlite` only when the runtime has it (Node 22.5+ / 24) and the
 * bundled SQLite has FTS5 trigram support. Node 20 and builds without FTS5 get
 * `null`, which keeps the plain JSON path. The import is dynamic so Node 20
 * never resolves the builtin at startup.
 */
export async function loadSqlite(): Promise<SqliteDriver | null> {
  if (storageBackend() === 'json') return null
  if (cachedDriver) return cachedDriver
  cachedDriver = (async () => {
    try {
      const module = await import('node:sqlite')
      const Database = module.DatabaseSync
      if (typeof Database !== 'function') return null
      const probe = new Database(':memory:')
      try {
        probe.exec("CREATE VIRTUAL TABLE probe_fts USING fts5(x, content='', contentless_delete=1, tokenize='trigram')")
      } finally {
        probe.close()
      }
      return { DatabaseSync: Database }
    } catch {
      return null
    }
  })()
  return cachedDriver
}

export function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === 'ENOENT'
}

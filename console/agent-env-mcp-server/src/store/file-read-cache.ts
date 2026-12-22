/**
 * R450 / T175: per-session metadata cache for read-once `fs_read`.
 *
 * The cache stores only content metadata (SHA-256, mtime, size, line count and
 * the last compact artifact id), never file bodies. Every guarded read still
 * stats the file, reads the current bytes and checks the full SHA-256, so a
 * changed file can never get a stale "unchanged" answer from this cache.
 */
export interface FileReadCacheEntry {
  sha256: string
  contentId: string
  mtimeMs: number
  size: number
  totalLines: number
  totalBytes: number
  served: 'full' | 'compact' | 'range'
  startLine: number
  endLine: number
  artifactId?: string
  updatedAt: number
}

export interface FileReadSessionCacheLimits {
  maxSessions?: number
  maxEntriesPerSession?: number
}

export class FileReadSessionCache {
  private readonly sessions = new Map<string, Map<string, FileReadCacheEntry>>()
  private readonly maxSessions: number
  private readonly maxEntriesPerSession: number

  constructor(limits: FileReadSessionCacheLimits = {}) {
    this.maxSessions = Math.max(1, Math.floor(limits.maxSessions ?? 128))
    this.maxEntriesPerSession = Math.max(1, Math.floor(limits.maxEntriesPerSession ?? 200))
  }

  get(sessionId: string, key: string): FileReadCacheEntry | null {
    const session = this.sessions.get(sessionId)
    if (!session) return null
    const entry = session.get(key)
    if (!entry) return null
    // Refresh insertion order so the least recently used entry is evicted first.
    session.delete(key)
    session.set(key, entry)
    return entry
  }

  remember(sessionId: string, key: string, entry: Omit<FileReadCacheEntry, 'updatedAt'>): void {
    let session = this.sessions.get(sessionId)
    if (!session) {
      if (this.sessions.size >= this.maxSessions) {
        const oldestSession = this.sessions.keys().next().value
        if (oldestSession !== undefined) this.sessions.delete(oldestSession)
      }
      session = new Map()
      this.sessions.set(sessionId, session)
    } else {
      this.sessions.delete(sessionId)
      this.sessions.set(sessionId, session)
    }
    if (session.has(key)) session.delete(key)
    session.set(key, { ...entry, updatedAt: Date.now() })
    while (session.size > this.maxEntriesPerSession) {
      const oldestKey = session.keys().next().value
      if (oldestKey === undefined) break
      session.delete(oldestKey)
    }
  }

  clearSession(sessionId: string): void {
    this.sessions.delete(sessionId)
  }

  stats(): { sessions: number; entries: number } {
    let entries = 0
    for (const session of this.sessions.values()) entries += session.size
    return { sessions: this.sessions.size, entries }
  }
}

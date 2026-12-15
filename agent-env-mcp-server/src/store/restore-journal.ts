import { createHash, createHmac } from 'node:crypto'
import { lstat, mkdir, open, readFile, readdir, rename, rm, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export const directFiles = {
  write: writeFileAtomic,
  unlink: (path: string) => unlink(path),
  rename: (from: string, to: string) => rename(from, to),
}

async function readOriginal(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function identity(path: string): Promise<string | null> {
  try {
    const info = await lstat(path, { bigint: true })
    return `${info.dev}:${info.ino}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

type Change =
  | { kind: 'file'; path: string; before: string | null; after: string | null }
  | { kind: 'move'; from: string; to: string; identity: string }
type Entry = { lockDir: string; name: string; change: Change }

function digest(data: Buffer | null): string | null {
  return data === null ? null : createHash('sha256').update(data).digest('hex')
}

// Both an interrupted forward operation and an interrupted rollback can leave
// the original content in place. Never undo a subsequent writer's changes.
async function undo(change: Change): Promise<void> {
  if (change.kind === 'move') {
    const source = await identity(change.from)
    const target = await identity(change.to)
    if (source === change.identity && target === null) return
    if (source !== null || target !== change.identity) throw new Error('Konflikt przywracania katalogu.')
    await rename(change.to, change.from)
    return
  }
  const current = digest(await readOriginal(change.path))
  const before = change.before === null ? null : Buffer.from(change.before, 'base64')
  if (current === digest(before)) return
  if (current !== change.after) throw new Error('Plik zmienił się po zapisie.')
  if (before === null) await unlink(change.path)
  else await writeFileAtomic(change.path, before)
}

const PREFIX = '.restore-pending-'

/** One private write-ahead journal per restore, serialized by the snapshot-restore lock. */
export class RestoreJournal {
  private sequence = 0
  private readonly dir: string

  private constructor(private root: string, readonly backupId: string, private key: string) {
    this.dir = resolve(root, PREFIX + backupId)
  }

  static async begin(root: string, backupId: string, key: string): Promise<RestoreJournal> {
    const journal = new RestoreJournal(root, backupId, key)
    await mkdir(journal.dir, { mode: 0o700 })
    await journal.saveHead()
    return journal
  }

  static async recover(root: string, key: string): Promise<void> {
    for (const name of await readdir(root)) {
      if (!name.startsWith(PREFIX)) continue
      if (!key) throw new Error('Brak klucza do weryfikacji dziennika przywracania.')
      const id = name.slice(PREFIX.length)
      if (!/^snap_[a-z0-9_]+$/.test(id)) throw new Error('Nieprawidłowy identyfikator dziennika.')
      const journal = new RestoreJournal(root, id, key)
      if (await journal.rollback()) {
        throw new Error(`Niepełne odzyskiwanie stanu. Sprawdź kopię bezpieczeństwa ${id}.`)
      }
    }
  }

  private sign(file: string, payload: string): string {
    return createHmac('sha256', this.key)
      .update('mcp-aio.restore.v1\0').update(this.dir).update('\0').update(file).update('\0').update(payload)
      .digest('hex')
  }

  private async saveHead(): Promise<void> {
    const count = String(this.sequence)
    await writeFileAtomic(join(this.dir, 'HEAD'), count + ':' + this.sign('HEAD', count))
  }

  private async prepare(entry: Entry): Promise<void> {
    const file = String(++this.sequence).padStart(10, '0') + '.json'
    const payload = JSON.stringify(entry)
    const tmp = join(this.dir, file + '.tmp')
    const handle = await open(tmp, 'wx', 0o600)
    try {
      await handle.writeFile(JSON.stringify({ payload, mac: this.sign(file, payload) }))
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(tmp, join(this.dir, file))
    await this.saveHead()
  }

  filesFor(lockDir: string, name: string): typeof directFiles {
    const prepare = (change: Change) => this.prepare({ lockDir: resolve(lockDir), name, change })
    return {
      async write(path, content) {
        const before = await readOriginal(path)
        const after = Buffer.from(content)
        if (before?.equals(after)) return
        await prepare({ kind: 'file', path: resolve(path), before: before?.toString('base64') ?? null, after: digest(after) })
        await writeFileAtomic(path, after)
      },
      async unlink(path) {
        const before = await readFile(path)
        await prepare({ kind: 'file', path: resolve(path), before: before.toString('base64'), after: null })
        await unlink(path)
      },
      async rename(from, to) {
        if (await identity(to) !== null) throw new Error('Ścieżka archiwum jest zajęta.')
        const source = await identity(from)
        if (!source) throw Object.assign(new Error('Brak katalogu źródłowego.'), { code: 'ENOENT' })
        await prepare({ kind: 'move', from: resolve(from), to: resolve(to), identity: source })
        await rename(from, to)
      },
    }
  }

  async commit(): Promise<void> {
    // Rename is the commit boundary. A crash during cleanup must never undo a successful restore.
    const done = join(this.root, '.restore-done-' + this.backupId)
    await rename(this.dir, done)
    await rm(done, { recursive: true, force: true }).catch(() => {
      console.error('Nie usunięto zakończonego dziennika przywracania.')
    })
  }

  async rollback(): Promise<number> {
    const entries: Entry[] = []
    // HEAD advances before each live mutation. An entry beyond HEAD was prepared
    // but never applied. Missing entries at or below HEAD block the entire replay.
    try {
      const head = await readOriginal(join(this.dir, 'HEAD'))
      if (!head) {
        if ((await readdir(this.dir)).some(name => name.endsWith('.json'))) throw new Error('Missing HEAD')
      } else {
        const [count, mac] = head.toString('utf8').split(':')
        if (!count || !/^\d+$/.test(count) || mac !== this.sign('HEAD', count)) throw new Error('Invalid HEAD')
        for (let n = Number(count); n > 0; n--) {
          const file = String(n).padStart(10, '0') + '.json'
          const entry = JSON.parse(await readFile(join(this.dir, file), 'utf8'))
          if (typeof entry.payload !== 'string' || entry.mac !== this.sign(file, entry.payload)) {
            throw new Error('Invalid journal entry')
          }
          entries.push(JSON.parse(entry.payload))
        }
      }
    } catch (cause) {
      throw new Error(`Nieprawidłowy dziennik przywracania. Kopia bezpieczeństwa: ${this.backupId}.`, { cause })
    }
    let failures = 0
    for (const entry of entries) {
      try {
        await withLock(entry.lockDir, entry.name, () => undo(entry.change))
      } catch {
        failures++
      }
    }
    if (failures) {
      await rename(this.dir, join(this.root, '.restore-conflict-' + this.backupId))
    } else {
      await this.commit()
    }
    return failures
  }
}

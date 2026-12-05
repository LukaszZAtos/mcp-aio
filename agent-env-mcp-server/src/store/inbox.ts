import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

/** Oldest messages are dropped beyond this, so one file cannot grow forever. */
export const INBOX_MAX_MESSAGES = 500

export interface InboxMessage {
  id: string
  /** Agent label of the sender. */
  from: string
  /** Agent label of the recipient; the label is the identity. */
  to: string
  subject: string
  body: string
  sessionId: string | null
  createdAt: string
  readAt: string | null
}

export type InboxStatus = 'unread' | 'read' | 'all'

interface InboxFile {
  version: 1
  messages: InboxMessage[]
}

function newId(): string {
  return `msg_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
}

function normalize(record: unknown): InboxMessage | null {
  if (typeof record !== 'object' || record === null) return null
  const candidate = record as Partial<InboxMessage>
  if (typeof candidate.id !== 'string') return null
  if (typeof candidate.from !== 'string' || !candidate.from.trim()) return null
  if (typeof candidate.to !== 'string' || !candidate.to.trim()) return null
  if (typeof candidate.subject !== 'string' || typeof candidate.body !== 'string') return null
  return {
    id: candidate.id,
    from: candidate.from.trim(),
    to: candidate.to.trim(),
    subject: candidate.subject,
    body: candidate.body,
    sessionId: typeof candidate.sessionId === 'string' && candidate.sessionId.trim() ? candidate.sessionId.trim() : null,
    createdAt: typeof candidate.createdAt === 'string' ? candidate.createdAt : new Date(0).toISOString(),
    readAt: typeof candidate.readAt === 'string' ? candidate.readAt : null,
  }
}

const sameAgent = (left: string, right: string): boolean => left.trim().toLowerCase() === right.trim().toLowerCase()

/**
 * One inbox file for every agent label, read and written under the same lock
 * the task plan uses. A message is visible only to the label it was sent to,
 * so two agents sharing an environment cannot read each other's mail.
 */
export class InboxStore {
  private readonly lockDir: string

  constructor(private readonly file: string) {
    this.lockDir = join(dirname(file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
  }

  private async read(): Promise<InboxMessage[]> {
    const raw = await readTextFile(this.file)
    if (raw === null) return []
    try {
      const parsed: unknown = JSON.parse(raw)
      const records = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as Partial<InboxFile>)?.messages)
          ? (parsed as InboxFile).messages
          : []
      return records
        .map((record) => normalize(record))
        .filter((message): message is InboxMessage => message !== null)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
    } catch {
      return []
    }
  }

  private async write(messages: InboxMessage[]): Promise<void> {
    const payload: InboxFile = { version: 1, messages }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async send(input: {
    from: string
    to: string
    subject: string
    body: string
    sessionId: string | null
  }): Promise<InboxMessage> {
    await this.init()
    return withLock(this.lockDir, 'inbox', async () => {
      const messages = await this.read()
      const message: InboxMessage = {
        id: newId(),
        from: input.from.trim(),
        to: input.to.trim(),
        subject: input.subject.trim(),
        body: input.body,
        sessionId: input.sessionId,
        createdAt: new Date().toISOString(),
        readAt: null,
      }
      messages.unshift(message)
      await this.write(messages.slice(0, INBOX_MAX_MESSAGES))
      return message
    })
  }

  /** Only the recipient's messages, newest first; the sender cannot list them. */
  async list(options: { to: string; status?: InboxStatus; limit: number; offset: number }): Promise<{
    total: number
    unread: number
    messages: InboxMessage[]
  }> {
    await this.init()
    const mine = (await this.read()).filter((message) => sameAgent(message.to, options.to))
    const status = options.status ?? 'all'
    const filtered = mine.filter((message) =>
      status === 'all' ? true : status === 'unread' ? message.readAt === null : message.readAt !== null,
    )
    return {
      total: filtered.length,
      unread: mine.filter((message) => message.readAt === null).length,
      messages: filtered.slice(options.offset, options.offset + options.limit),
    }
  }

  /**
   * Marks one message read. A caller who is not the recipient gets `not-yours`
   * instead of the message, so an id cannot be used to read somebody's mail.
   */
  async markRead(id: string, options: { as: string }): Promise<{ message: InboxMessage | null; reason: 'missing' | 'not-yours' | null }> {
    await this.init()
    return withLock(this.lockDir, 'inbox', async () => {
      const messages = await this.read()
      const index = messages.findIndex((message) => message.id === id.trim())
      if (index < 0) return { message: null, reason: 'missing' as const }
      const existing = messages[index]!
      if (!sameAgent(existing.to, options.as)) return { message: null, reason: 'not-yours' as const }
      if (existing.readAt !== null) return { message: existing, reason: null }
      const message: InboxMessage = { ...existing, readAt: new Date().toISOString() }
      messages[index] = message
      await this.write(messages)
      return { message, reason: null }
    })
  }

  async unreadCount(to: string): Promise<number> {
    await this.init()
    return (await this.read()).filter((message) => sameAgent(message.to, to) && message.readAt === null).length
  }
}

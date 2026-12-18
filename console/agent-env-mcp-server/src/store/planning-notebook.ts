import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'

export const NOTEBOOK_STATES = ['open', 'doing', 'blocked', 'done'] as const
export type NotebookState = (typeof NOTEBOOK_STATES)[number]

export interface PlanningNote {
  id: string
  taskId: string
  text: string
  state: NotebookState
  hypothesisId: string | null
  createdAt: string
  updatedAt: string
}

interface NotebookFileShape {
  version: 1
  notes: PlanningNote[]
}

const MAX_NOTES = 500

function isNotebookFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<NotebookFileShape>).notes)
}

export class PlanningNotebookStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await readJsonStateFile(this.filePath, { store: 'planning-notebook', validate: isNotebookFile })
  }

  private async load(): Promise<PlanningNote[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'planning-notebook', validate: isNotebookFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    return (read.value as NotebookFileShape).notes
  }

  private async persist(notes: PlanningNote[]): Promise<void> {
    await writeFileAtomic(this.filePath, JSON.stringify({ version: 1, notes }, null, 2))
  }

  async add(input: {
    taskId: string
    text: string
    state?: NotebookState
    hypothesisId?: string | null
  }): Promise<PlanningNote> {
    const taskId = input.taskId.trim()
    const text = input.text.trim()
    if (!taskId) throw new Error('taskId is required for a planning note.')
    if (!text) throw new Error('text is required for a planning note.')
    const state = input.state ?? 'open'
    const hypothesisId = input.hypothesisId?.trim() || null
    return withLock(this.lockDir, 'planning-notebook', async () => {
      const notes = await this.load()
      const now = new Date().toISOString()
      const record: PlanningNote = {
        id: `note_${randomBytes(5).toString('hex')}`,
        taskId,
        text,
        state,
        hypothesisId,
        createdAt: now,
        updatedAt: now,
      }
      const next = [record, ...notes].slice(0, MAX_NOTES)
      await this.persist(next)
      return record
    })
  }

  async update(
    id: string,
    patch: { text?: string; state?: NotebookState; hypothesisId?: string | null },
  ): Promise<PlanningNote | null> {
    return withLock(this.lockDir, 'planning-notebook', async () => {
      const notes = await this.load()
      const target = notes.find((note) => note.id === id)
      if (!target) return null
      if (patch.text !== undefined) {
        const text = patch.text.trim()
        if (!text) throw new Error('text cannot be empty when updating a planning note.')
        target.text = text
      }
      if (patch.state !== undefined) target.state = patch.state
      if (patch.hypothesisId !== undefined) {
        target.hypothesisId = patch.hypothesisId?.trim() || null
      }
      target.updatedAt = new Date().toISOString()
      await this.persist(notes)
      return { ...target }
    })
  }

  async list(options?: { taskId?: string; state?: NotebookState; hypothesisId?: string; limit?: number }): Promise<PlanningNote[]> {
    const notes = await this.load()
    const filtered = notes.filter((note) => {
      if (options?.taskId && note.taskId !== options.taskId) return false
      if (options?.state && note.state !== options.state) return false
      if (options?.hypothesisId && note.hypothesisId !== options.hypothesisId) return false
      return true
    })
    filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return filtered.slice(0, options?.limit ?? 100)
  }
}

import { randomUUID } from 'node:crypto'
import { opendir } from 'node:fs/promises'

type Log = { isRepo: boolean; commits: Array<{ hash: string }> }

// Only the configured workspace is inspected. No paths, filenames or Git errors
// leave the server. An empty hub workspace must never look like a checked project.
export async function workspaceProbe(directory: string, log: () => Promise<Log>, expected?: string) {
  const attempt = randomUUID()
  try {
    let visible = false
    for await (const entry of await opendir(directory)) {
      if (entry.name.startsWith('.') || ['node_modules', 'dist', 'build'].includes(entry.name)) continue
      if (entry.isFile() || entry.isDirectory()) {
        visible = true
        break
      }
    }
    if (!visible) return { attempt, state: 'empty' }
  } catch {
    return { attempt, state: 'unreadable' }
  }
  try {
    const result = await log()
    if (!result.isRepo) return { attempt, state: 'noRepo' }
    const revision = result.commits[0]?.hash
    if (!revision) return { attempt, state: 'noHead' }
    if (!/^[a-f0-9]{40}$/.test(revision)) return { attempt, state: 'gitError' }
    const state = !expected ? 'detected' : revision === expected.toLowerCase() ? 'match' : 'mismatch'
    return { attempt, state, revision }
  } catch {
    return { attempt, state: 'gitError' }
  }
}

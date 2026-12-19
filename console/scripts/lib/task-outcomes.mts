import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

interface Reply { status: number; payload: Record<string, unknown> }
type Call = (name: 'tool_search' | 'tool_dispatch', args: Record<string, unknown>) => Promise<Reply>

function decode({ status, payload }: Reply) {
  if (status !== 200 || payload.error || !payload.result) throw new Error('RPC failed')
  const result = payload.result as { isError?: boolean; resultType?: string; content?: { type: string; text?: string }[] }
  if (result.isError || result.resultType === 'input_required') throw new Error('tool did not complete')
  const text = result.content?.find(item => item.type === 'text')?.text
  if (!text) throw new Error('empty tool output')
  const parsed: unknown = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid tool output')
  return parsed as Record<string, unknown>
}

// Fixed arguments isolate retrieval and execution from model-specific argument generation.
// Never dispatch an unexpected tool, even inside the isolated workspace.
export async function evaluateOutcomes(workspace: string, call: Call) {
  const fixtures = [
    ['en-write', 'write a new configuration file', 'fs_write'],
    ['pl-write', 'zapisz nowy plik konfiguracyjny', 'fs_write'],
    ['en-edit', 'edit release.md to fix the version', 'fs_edit'],
    ['pl-edit', 'edytuj plik wydanie.md i popraw wersję', 'fs_edit'],
    ['en-read', 'read the README file', 'fs_read'],
    ['pl-read', 'odczytaj plik README projektu', 'fs_read'],
  ] as const
  const rows = []
  for (const [id, query, expected] of fixtures) {
    const path = id.endsWith('edit') ? (id.startsWith('pl') ? 'wydanie.md' : 'release.md')
      : id.endsWith('read') ? 'README.md' : id + '.ini'
    const file = join(workspace, path)
    const before = id + '\nversion=1\n'
    const after = id + '\nversion=2\n'
    if (expected !== 'fs_write') await writeFile(file, before)
    const args = expected === 'fs_edit' ? { path, oldText: 'version=1', newText: 'version=2' }
      : expected === 'fs_write' ? { path, content: after } : { path }
    let stage = 'search'
    let calls = 0
    let responseBytes = 0
    const invoke: Call = async (name, input) => {
      calls++
      const reply = await call(name, input)
      responseBytes += Buffer.byteLength(JSON.stringify(reply.payload))
      return reply
    }
    const start = performance.now()
    try {
      const search = decode(await invoke('tool_search', { query, limit: 3 }))
      const first = Array.isArray(search.matches) ? search.matches[0] : null
      stage = 'selection'
      if ((first?.name ?? first?.tool) === expected) {
        stage = 'dispatch'
        const result = decode(await invoke('tool_dispatch', { tool: expected, args }))
        stage = 'verification'
        const actual = await readFile(file, 'utf8')
        const verified = expected === 'fs_read'
          ? actual === before && result.content === before
          : actual === after
        if (verified) stage = 'completed'
      }
    } catch {
      // Preserve the stage, never record raw tool output, credentials or file contents.
    }
    rows.push({ id, stage, calls, responseBytes, elapsedMs: Math.round(performance.now() - start) })
  }
  return {
    tasks: rows.length, completed: rows.filter(row => row.stage === 'completed').length,
    calls: rows.reduce((sum, row) => sum + row.calls, 0),
    responseBytes: rows.reduce((sum, row) => sum + row.responseBytes, 0), rows,
  }
}

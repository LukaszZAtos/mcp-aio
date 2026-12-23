import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { fail } from '../agent-env-mcp-server/src/lib/result.js'
import { evaluateSkillRun } from '../agent-env-mcp-server/src/lib/skill-run.js'
import { SESSION_BUDGET_IDLE_MS } from '../agent-env-mcp-server/src/lib/token-budget.js'
import { RunStore } from '../agent-env-mcp-server/src/store/runs.js'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'

const root = await mkdtemp(join(tmpdir(), 'tool-error-recovery-'))
try {
  // A token-bound session must recover after a pause, and refusals must not delay that.
  const line = (minutesAgo: number, tokens: number, extra = {}) => JSON.stringify({
    id: `t${minutesAgo}`, ts: new Date(Date.now() - minutesAgo * 60_000).toISOString(), sessionId: 'agt', agent: 'a',
    kind: 'tool', tool: 'env_overview', status: 'ok', tokens, resultTokens: tokens, ...extra })
  const refused = { status: 'error', meta: { budgetStop: true } }
  const usage = async (name: string, lines: string[]) => {
    const dir = join(root, name)
    const store = new TraceStore(dir)
    store.record({ sessionId: 'other', agent: 'a', kind: 'tool', status: 'ok' })
    await store.waitForPending()
    await writeFile(join(dir, 'events.jsonl'), lines.join('\n') + '\n')
    const fresh = new TraceStore(dir)
    return {
      window: (await fresh.sessionTokenUsage('agt', undefined, SESSION_BUDGET_IDLE_MS)).tokens,
      all: (await fresh.sessionTokenUsage('agt')).tokens,
    }
  }
  assert.deepEqual(await usage('busy', [line(50, 100), line(25, 100), line(1, 100)]), { window: 300, all: 300 })
  assert.deepEqual(await usage('pause', [line(200, 900), line(5, 100)]), { window: 100, all: 1000 })
  assert.deepEqual(await usage('refused', [line(45, 900), line(20, 0, refused), line(1, 0, refused)]), { window: 0, all: 900 })
  assert.deepEqual(await usage('locked', [line(20, 900), line(1, 0, refused)]), { window: 900, all: 900 })

  // Every hint must fit the failure.
  const hint = (message: string) => JSON.parse(fail(message).content[0]!.text).hint as string
  assert.match(hint('Skill "x" not found.'), /skill_list/)
  assert.match(hint('File "a.py" not found in skill "x".'), /files list/)
  assert.match(hint('File "a.py" not found.'), /fs_list/)
  assert.match(hint('SSRF_BLOCKED: host "127.0.0.1" is blocked.'), /public http/)
  assert.match(hint('No public git repository at https://example.com/a.git (HTTP 401).'), /repository name/)
  assert.match(hint('Task "x" not found.'), /matching list tool/)

  // A limit keeps its own reason when the run also explains itself.
  const end = { id: 'e', ts: '', kind: 'session-end', status: 'error' as const, resultTokens: 1, error: 'Step limit reached.' }
  const reasons = (meta: object) => evaluateSkillRun({ ...end, meta: { calls: 1, ...meta } }, { perCallTokens: 100 }).reasons
  assert.deepEqual(reasons({ failedTool: false, runLimit: 'steps' }), ['step_limit'])
  assert.deepEqual(reasons({ failedTool: false }), ['run_error'])

  // Runs left open by an earlier process are closed; recent and finished ones stay.
  const runs = new RunStore(join(root, 'runs'))
  const make = async (title: string) => (await runs.create({ sessionId: 's', title, prompt: 'p' })).run.id
  const [oldQueued, oldRunning, recent, done] = [await make('q'), await make('r'), await make('n'), await make('d')]
  await runs.transition(oldRunning, 'running')
  await runs.transition(done, 'running')
  await runs.transition(done, 'succeeded')
  const file = (runs as unknown as { file: string }).file
  const state = JSON.parse(await readFile(file, 'utf8'))
  for (const run of state.runs) if (run.id !== recent) run.updatedAt = new Date(Date.now() - 86_400_000).toISOString()
  await writeFile(file, JSON.stringify(state))
  const closed = await runs.failAbandoned()
  assert.deepEqual(closed.sort(), [oldQueued, oldRunning].sort())
  assert.match((await runs.get(oldQueued))!.errorReason!, /left queued/)
  assert.equal((await runs.get(recent))!.status, 'queued')
  assert.equal((await runs.get(done))!.status, 'succeeded')
  assert.deepEqual(await runs.failAbandoned(), [])
} finally {
  await rm(root, { recursive: true, force: true })
}
console.log('tool-error-recovery: ok')

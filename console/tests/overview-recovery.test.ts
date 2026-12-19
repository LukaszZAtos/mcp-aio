import assert from 'node:assert/strict'
import { registerEnvTools } from '../agent-env-mcp-server/src/tools/env.js'

let overview!: () => Promise<{ content: { text: string }[] }>
let broken = true
const empty = { list: async () => [] }
const read = async () => {
  if (broken) throw new Error('private storage detail')
  return []
}
const args = [
  { registerTool(name: string, _: unknown, handler: typeof overview) {
    if (name === 'env_overview') overview = handler
  } },
  { workspaceDir: process.cwd(), name: 'recovery' },
  { list: async () => [{ key: 'available' }] },
  { list: read },
  { summary: async () => ({ events: 3 }) },
  empty,
  { list: async () => ({ apps: [], engine: { available: false } }) },
  empty,
  { counts: async () => ({ done: 2 }) },
  { names: read },
] as unknown as Parameters<typeof registerEnvTools>
registerEnvTools(...args)
const raw = (await overview()).content[0].text
assert(!raw.includes('private storage detail'))
const partial = JSON.parse(raw)
assert.equal(partial.partial, true)
assert.deepEqual(partial.unavailable, ['secrets', 'skills'])
assert.deepEqual(partial.memoryKeys, ['available'])
assert.deepEqual(partial.skills, [])
for (const key of ['skills', 'secrets']) assert.equal(partial.counts[key], null)
assert.equal(partial.counts.traces, 3)
broken = false
const recovered = JSON.parse((await overview()).content[0].text)
assert.equal(recovered.partial, undefined)
assert.equal(recovered.counts.skills, 0)

import assert from 'node:assert/strict'
import test from 'node:test'
import { githubTree } from '../dist/sources/github.js'

test('GitHub tree distinguishes malformed responses from an empty directory', async (t) => {
  const request = () => githubTree({ githubApi: 'https://example.invalid', fetchTimeoutMs: 2000 }, 'owner', 'repo', 'main')
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  for (const payload of [{}, { tree: [null] }, { tree: [{ type: 'blob' }] }]) {
    globalThis.fetch = async () => Response.json(payload)
    await assert.rejects(request(), /Invalid GitHub tree/)
  }
  globalThis.fetch = async () => Response.json({ tree: [] })
  assert.deepEqual(await request(), { entries: [], truncated: false })
})

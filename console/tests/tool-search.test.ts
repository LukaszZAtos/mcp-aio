import assert from 'node:assert/strict'
import test from 'node:test'
import { toolScorer } from '../agent-env-mcp-server/src/lib/tool-search.js'

test('search ranks exact names and bilingual intent above incidental mentions', () => {
  for (const q of ['wyszukaj notatkę', 'find my notes', 'memory_search']) {
    const rank = toolScorer(q)
    assert.ok(rank('memory_search', '') > rank('memory_delete', 'find my notes'))
    assert.equal(rank('browser_open', 'Open a web page'), 0)
  }
  assert.ok(toolScorer('')('tasks', '') > 0)
  assert.equal(toolScorer('unknownxyz')('git_status', 'repository'), 0)
})

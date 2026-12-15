/**
 * Child process for the R8c restart test.
 *
 * Opens a circuit, stores one idempotent write result in
 * AGENT_ENV_HOME/resilience.json, then kills itself with SIGKILL so the parent
 * can prove that a fresh process reads the same state from disk.
 *
 * Run from console/:
 *   npx tsx tests/fixtures/resilience-restart-child.ts <home>
 */
import { join } from 'node:path'

import { ResilienceService } from '../../agent-env-mcp-server/src/lib/resilience.js'

const home = process.argv[2]
if (!home) {
  console.error('usage: resilience-restart-child.ts <home>')
  process.exit(2)
}

const service = new ResilienceService(
  {
    defaultTimeoutMs: 1_000,
    timeoutOverrides: {},
    retryMaxAttempts: 1,
    retryBaseMs: 10,
    circuitFailureThreshold: 2,
    circuitCooldownMs: 1_500,
    idempotencyTtlMs: 60_000,
  },
  join(home, 'resilience.json'),
)

const failure = {
  isError: true,
  content: [{ type: 'text', text: JSON.stringify({ code: 'UPSTREAM_UNAVAILABLE', message: 'upstream unavailable' }) }],
}
for (let i = 0; i < 2; i += 1) {
  await service.execute(
    { tool: 'web_fetch', readOnlyHint: true, idempotentHint: true, args: { url: 'http://example.test/' } },
    async () => failure,
  )
}

const written = await service.execute(
  {
    tool: 'task_add',
    readOnlyHint: false,
    idempotentHint: false,
    idempotencyKey: 'restart-key-1',
    callerId: 'tester',
    args: { title: 'persisted' },
  },
  async () => ({ content: [{ type: 'text', text: JSON.stringify({ id: 41, title: 'persisted' }) }] }),
)
if (!written.result.content?.[0]?.text?.includes('41')) {
  console.error('the child write did not complete')
  process.exit(3)
}

// Abrupt death, like a crash or OOM kill; no cleanup hooks can run.
process.kill(process.pid, 'SIGKILL')

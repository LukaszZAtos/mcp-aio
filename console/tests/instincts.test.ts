/**
 * ECC rollout point 4: opt-in project instincts.
 *
 * Covers the structured record limits, default-off opt-in, deterministic
 * Wilson promotion (candidate below 5 successes, promoted at 5 successes,
 * rejected after failures), owner/project isolation, redaction of secrets and
 * personal data, real deletion, memory limits/eviction, the MCP tools, the
 * context_optimizer injection gate and the console endpoint.
 *
 * Run from console/:
 *   npx tsx tests/instincts.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Config } from '../agent-env-mcp-server/src/config.js'
import type { ContextOptimizerDeps } from '../agent-env-mcp-server/src/tools/context-optimizer.js'
import { registerContextOptimizerTool } from '../agent-env-mcp-server/src/tools/context-optimizer.js'
import { registerInstinctTools } from '../agent-env-mcp-server/src/tools/instincts.js'
import { ContextOptimizerStore } from '../agent-env-mcp-server/src/store/context-optimizer.js'
import {
  evaluateInstinctPromotion,
  INSTINCT_ACTION_MAX,
  INSTINCT_TRIGGER_MAX,
  InstinctStore,
  type InstinctStoreOptions,
} from '../agent-env-mcp-server/src/store/instincts.js'

type Handler = (args: Record<string, unknown>) => Promise<{
  isError?: boolean
  content?: Array<{ type?: string; text?: string }>
}>
type Parsed = Record<string, any>

function captureServer(): { server: never; handlers: Map<string, Handler> } {
  const handlers = new Map<string, Handler>()
  const server = {
    registerTool(name: string, _def: unknown, handler: Handler) {
      handlers.set(name, handler)
    },
  } as never
  return { server, handlers }
}

function textOf(result: Awaited<ReturnType<Handler>>): string {
  return (result.content ?? []).map((part) => part.text ?? '').join('\n')
}

function jsonOf(result: Awaited<ReturnType<Handler>>): Parsed {
  return JSON.parse(textOf(result)) as Parsed
}

async function testStore(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'r483-instincts-'))
  const file = join(dir, 'instincts.json')
  const clock = { tick: 0 }
  const options: InstinctStoreOptions = {
    enabled: true,
    maxPerProject: 3,
    maxGlobal: 4,
    now: () => new Date(1_700_000_000_000 + clock.tick++ * 1000),
  }
  try {
    // 1. Default is off: project opt-in is needed before any write.
    const store = new InstinctStore(file, options)
    await store.init()
    assert.equal(store.isProjectEnabled('owner-a', 'proj-a'), false)
    await assert.rejects(
      store.save('owner-a', { projectId: 'proj-a', trigger: 'before edit', action: 'read first' }),
      /opt-in is off/i,
    )
    assert.deepEqual(store.activeForPrompt('owner-a', 'proj-a'), [])
    assert.equal(await readFile(file, 'utf8').catch(() => null), null, 'nothing is written before opt-in')
    await store.setProjectEnabled('owner-a', 'proj-a', true)
    assert.equal(store.isProjectEnabled('owner-a', 'proj-a'), true)

    // 2. Structured fields and field limits.
    await assert.rejects(
      store.save('owner-a', { projectId: 'proj-a', trigger: 'x'.repeat(INSTINCT_TRIGGER_MAX + 1), action: 'ok' }),
      /at most 200/,
    )
    await assert.rejects(
      store.save('owner-a', { projectId: 'proj-a', trigger: 'ok', action: 'y'.repeat(INSTINCT_ACTION_MAX + 1) }),
      /at most 500/,
    )

    // 3. Candidate below threshold: 4 successes are not enough, and a candidate
    // is never injected into a prompt.
    const four = await store.save('owner-a', {
      projectId: 'proj-a',
      trigger: 'when editing a file',
      action: 'read the existing helper before writing a new one',
      source: 'session',
      evidence: { successes: 4, failures: 0 },
    })
    assert.match(four.instinct.id, /^inst_[a-f0-9]{16}$/)
    assert.equal(four.instinct.status, 'candidate')
    assert.equal(four.promotion.eligible, false)
    assert.ok(four.promotion.checks.some((check) => check.name === 'min_successes' && !check.ok))
    assert.equal(four.instinct.confidence, evaluateInstinctPromotion({ successes: 4, failures: 0 }).lowerBound)
    assert.deepEqual(store.activeForPrompt('owner-a', 'proj-a'), [])
    assert.equal(store.promptBlock('owner-a', 'proj-a'), null)
    assert.equal(four.instinct.projectId, 'proj-a')
    assert.equal(four.instinct.source, 'session')
    assert.equal(four.instinct.evidence.successes, 4)
    assert.equal(four.instinct.evidence.failures, 0)
    assert.equal(typeof four.instinct.createdAt, 'string')
    assert.equal(typeof four.instinct.updatedAt, 'string')
    assert.equal(JSON.stringify(four.instinct).includes('owner-a'), false, 'ownerId is internal only')

    // 4. Promotion after five successful runs, with the Wilson lower bound > 0.5.
    const five = await store.save('owner-a', {
      projectId: 'proj-a',
      id: four.instinct.id,
      trigger: 'when editing a file',
      action: 'read the existing helper before writing a new one',
      source: 'session',
      evidence: { successes: 5, failures: 0 },
    })
    assert.equal(five.instinct.status, 'promoted')
    assert.equal(five.promotion.eligible, true)
    assert.ok(five.instinct.confidence > 0.5, `expected Wilson bound above 0.5, got ${five.instinct.confidence}`)
    assert.equal(store.activeForPrompt('owner-a', 'proj-a').length, 1)
    assert.match(store.promptBlock('owner-a', 'proj-a') ?? '', /read the existing helper/)

    // 5. Failures reject promotion: 5 successes and 10 failures have a lower
    // bound below 0.5, so the instinct falls back to candidate and leaves the prompt.
    const failed = await store.save('owner-a', {
      projectId: 'proj-a',
      id: five.instinct.id,
      trigger: 'when editing a file',
      action: 'read the existing helper before writing a new one',
      source: 'eval',
      evidence: { successes: 5, failures: 10 },
    })
    assert.equal(failed.instinct.status, 'candidate')
    assert.equal(failed.promotion.eligible, false)
    assert.ok(failed.promotion.reasons.some((reason) => reason.startsWith('low_confidence')))
    assert.deepEqual(store.activeForPrompt('owner-a', 'proj-a'), [])
    const review = store.review('owner-a', 'proj-a', five.instinct.id)
    assert.equal(review.review.id, five.instinct.id)
    assert.equal(review.review.eligible, false)
    assert.deepEqual(review.candidates, [five.instinct.id])

    // 6. Redaction: secrets and personal data never reach the store or the file.
    const secret = 'sk-proj-R483SECRETabcdefghijklmnopqrstuvwxyz'
    const raw = await store.save('owner-a', {
      projectId: 'proj-a',
      trigger: 'when contacting jan.kowalski@example.com',
      action: `do not keep ${secret} or phone +48 600 700 800`,
      source: 'manual',
      evidence: { successes: 5, failures: 0 },
    })
    assert.equal(JSON.stringify(raw).includes(secret), false)
    assert.equal(JSON.stringify(raw).includes('jan.kowalski@example.com'), false)
    assert.equal(JSON.stringify(raw).includes('600 700 800'), false)
    const disk = await readFile(file, 'utf8')
    assert.equal(disk.includes(secret), false)
    assert.equal(disk.includes('jan.kowalski@example.com'), false)
    assert.equal(disk.includes('600 700 800'), false)
    assert.match(raw.instinct.trigger, /\[REDACTED:email\]/)
    assert.match(raw.instinct.action, /\[REDACTED:phone\]/)

    // 7. Owner and project isolation.
    await store.setProjectEnabled('owner-b', 'proj-a', true)
    await store.setProjectEnabled('owner-a', 'proj-b', true)
    const fromB = await store.save('owner-b', {
      projectId: 'proj-a',
      trigger: 'owner b trigger',
      action: 'owner b action',
      source: 'manual',
      evidence: { successes: 5, failures: 0 },
    })
    assert.notEqual(fromB.instinct.id, five.instinct.id)
    assert.equal(store.list('owner-b', 'proj-a').some((item) => item.id === five.instinct.id), false)
    assert.equal(store.list('owner-a', 'proj-b').length, 0)
    assert.equal(store.activeForPrompt('owner-b', 'proj-a').some((item) => item.id === five.instinct.id), false)
    assert.equal(await store.delete('owner-b', 'proj-a', five.instinct.id), false)
    assert.equal(store.list('owner-a', 'proj-a').some((item) => item.id === five.instinct.id), true)

    // 8. Delete really removes the row from disk.
    assert.equal(await store.delete('owner-a', 'proj-a', five.instinct.id), true)
    assert.equal(store.list('owner-a', 'proj-a').some((item) => item.id === five.instinct.id), false)
    const afterDelete = await readFile(file, 'utf8')
    assert.equal(afterDelete.includes(five.instinct.id), false)
    assert.equal(afterDelete.includes('read the existing helper before writing a new one'), false)

    // 9. Per-project and global limits evict the weakest/oldest rows.
    const limited = new InstinctStore(join(dir, 'limited.json'), {
      enabled: true,
      maxPerProject: 2,
      maxGlobal: 3,
      now: () => new Date(1_700_000_100_000 + clock.tick++ * 1000),
    })
    await limited.init()
    await limited.setProjectEnabled('owner-l', 'p1', true)
    await limited.setProjectEnabled('owner-l', 'p2', true)
    const first = await limited.save('owner-l', {
      projectId: 'p1', trigger: 'first', action: 'one', evidence: { successes: 5, failures: 0 },
    })
    const second = await limited.save('owner-l', {
      projectId: 'p1', trigger: 'second', action: 'two', evidence: { successes: 5, failures: 0 },
    })
    const third = await limited.save('owner-l', {
      projectId: 'p1', trigger: 'third', action: 'three', evidence: { successes: 4, failures: 0 },
    })
    assert.equal(third.evicted.includes(first.instinct.id), true, 'oldest/weakest p1 row is evicted')
    assert.equal(limited.list('owner-l', 'p1').length, 2)
    assert.equal(limited.list('owner-l', 'p1').some((item) => item.id === second.instinct.id), true)
    const otherProject = await limited.save('owner-l', {
      projectId: 'p2', trigger: 'other', action: 'other action', evidence: { successes: 5, failures: 0 },
    })
    assert.equal(otherProject.limits.global, 3)
    const overGlobal = await limited.save('owner-l', {
      projectId: 'p2', trigger: 'other 2', action: 'other action 2', evidence: { successes: 4, failures: 0 },
    })
    assert.equal(overGlobal.evicted.length >= 1, true, 'global limit evicts a row')
    assert.equal(limited.listAll('owner-l').length, 3)

    // 9b. Shared mode: every agent (token) of the instance uses one pool of lessons and one project opt-in.
    const shared = new InstinctStore(join(dir, 'shared.json'), { enabled: true, sharedAcrossAgents: true })
    await shared.init()
    assert.equal(shared.sharedAcrossAgents, true)
    await shared.setProjectEnabled('agent-a', 'proj-s', true)
    assert.equal(shared.isProjectEnabled('agent-b', 'proj-s'), true)
    const lesson = await shared.save('agent-a', {
      projectId: 'proj-s', trigger: 'shared lesson', action: 'reuse the helper', evidence: { successes: 5, failures: 0 },
    })
    assert.equal(shared.list('agent-b', 'proj-s').some((item) => item.id === lesson.instinct.id), true)
    assert.match(shared.promptBlock('agent-b', 'proj-s') ?? '', /reuse the helper/)
    assert.equal(JSON.stringify(lesson.instinct).includes('agent-a'), false, 'agent id is internal only')

    // 10. Global master switch off: no save and no prompt injection.
    const off = new InstinctStore(join(dir, 'off.json'), { enabled: false })
    await off.init()
    await assert.rejects(off.setProjectEnabled('u', 'p', true), /disabled/i)
    await assert.rejects(
      off.save('u', { projectId: 'p', trigger: 't', action: 'a' }),
      /disabled/i,
    )
    assert.deepEqual(off.activeForPrompt('u', 'p'), [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function testToolsAndInjection(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'r483-instinct-tools-'))
  try {
    const store = new InstinctStore(join(dir, 'instincts.json'), { enabled: true })
    await store.init()
    const cfg = { instinctsEnabled: true, instinctHooksEnabled: false } as unknown as Config
    let owner = 'owner-a'
    const { server, handlers } = captureServer()
    registerInstinctTools(server, {
      config: cfg,
      store,
      context: { sessionId: 's1', agent: 'tester' },
      ownerId: () => owner,
    })
    for (const name of ['instinct_save', 'instinct_list', 'instinct_toggle', 'instinct_review', 'instinct_delete']) {
      assert.ok(handlers.has(name), `missing tool ${name}`)
    }
    const call = async (name: string, args: Record<string, unknown>): Promise<Parsed> => {
      const result = await handlers.get(name)!(args)
      return { ...jsonOf(result), isError: result.isError === true }
    }
    // Off until explicitly toggled, even with the master switch on.
    const blocked = await call('instinct_save', {
      projectId: 'proj-a', trigger: 't', action: 'a', evidence: { successes: 5, failures: 0 },
    })
    assert.equal(blocked.isError, true)
    const toggled = await call('instinct_toggle', { projectId: 'proj-a', enabled: true })
    assert.equal(toggled.ok, true)
    assert.equal(toggled.enabled, true)
    assert.equal(toggled.hooksEnabled, false)
    const saved = await call('instinct_save', {
      projectId: 'proj-a', trigger: 'on deploy', action: 'run the smoke check', source: 'eval', evidence: { successes: 5, failures: 0 },
    })
    assert.equal(saved.ok, true)
    assert.equal(saved.instinct.status, 'promoted')
    assert.equal(saved.instinct.source, 'eval')
    // Updating without a source keeps the original provenance (eval), never resets it to manual.
    const updated = await call('instinct_save', {
      projectId: 'proj-a', id: saved.instinct.id, trigger: 'on deploy', action: 'run the smoke check first', evidence: { successes: 5, failures: 0 },
    })
    assert.equal(updated.ok, true)
    assert.equal(updated.instinct.source, 'eval')
    const listed = await call('instinct_list', { projectId: 'proj-a' })
    assert.equal(listed.enabled, true)
    assert.equal(listed.projectEnabled, true)
    assert.equal(listed.instincts.length, 1)
    const reviewed = await call('instinct_review', { projectId: 'proj-a', id: saved.instinct.id })
    assert.equal(reviewed.review.eligible, true)
    // A different owner sees nothing and cannot delete A's row.
    owner = 'owner-b'
    const otherList = await call('instinct_list', { projectId: 'proj-a' })
    assert.equal(otherList.instincts.length, 0)
    const otherDelete = await call('instinct_delete', { projectId: 'proj-a', id: saved.instinct.id })
    assert.equal(otherDelete.removed, false)
    owner = 'owner-a'
    const deleted = await call('instinct_delete', { projectId: 'proj-a', id: saved.instinct.id })
    assert.equal(deleted.removed, true)
    assert.equal(store.list('owner-a', 'proj-a').length, 0)

    // Disabled master config refuses writes and keeps prompt injection empty.
    const offStore = new InstinctStore(join(dir, 'off.json'), { enabled: false })
    await offStore.init()
    const offHandlers = captureServer()
    registerInstinctTools(offHandlers.server, {
      config: { instinctsEnabled: false, instinctHooksEnabled: false } as unknown as Config,
      store: offStore,
      context: { sessionId: 's2', agent: 'tester' },
      ownerId: () => 'owner-a',
    })
    const offResult = await offHandlers.handlers.get('instinct_save')!({
      projectId: 'proj-a', trigger: 't', action: 'a',
    })
    assert.equal(offResult.isError, true)
    assert.match(textOf(offResult), /disabled/i)

    // Context optimizer injection: nothing for disabled project or candidate;
    // promoted active instincts are added as a cited source.
    const optimizer = new ContextOptimizerStore(join(dir, 'context-optimizer.json'))
    await optimizer.init()
    let injectOwner = 'owner-a'
    const packHandlers = new Map<string, Handler>()
    registerContextOptimizerTool(
      {
        registerTool(name: string, _def: unknown, handler: Handler) {
          packHandlers.set(name, handler)
        },
      } as never,
      {
        config: { contextOptimizerBudget: 600 },
        optimizer,
        secrets: { rawValues: async () => [] },
        promptHistory: { list: async () => ({ entries: [], skippedLines: 0 }) },
        handovers: { list: async () => [] },
        coordinationHub: { listHandoffCapsules: async () => [] },
        traces: { read: async () => [] },
        memory: { search: async () => ({ hits: [] }), list: async () => [] },
        reflections: { list: async () => [] },
        groundedReflections: { list: async () => ({ records: [] }) },
        skills: { list: async () => [] },
        knowledgeVault: { listEntries: async () => [] },
        rag: { search: async () => ({ hits: [] }) },
        instincts: store,
        ownerId: () => injectOwner,
      } as unknown as ContextOptimizerDeps,
      { sessionId: 'pack-session', agent: 'tester' } as never,
    )
    const pack = async (): Promise<Parsed> => {
      const result = await packHandlers.get('context_optimizer')!({
        action: 'pack', query: 'deploy smoke check', projectId: 'proj-a', tokenBudget: 600,
      })
      return jsonOf(result)
    }
    // proj-a was enabled for owner-a; create a candidate first and confirm it is not injected.
    const candidate = await store.save('owner-a', {
      projectId: 'proj-a', trigger: 'on deploy', action: 'deploy smoke check first', evidence: { successes: 4, failures: 0 },
    })
    const candidatePack = await pack()
    assert.equal(candidatePack.sourcesUsed.instinct ?? 0, 0, 'candidate is not injected')
    const promoted = await store.save('owner-a', {
      projectId: 'proj-a', id: candidate.instinct.id, trigger: 'on deploy', action: 'deploy smoke check first', evidence: { successes: 5, failures: 0 },
    })
    assert.equal(promoted.instinct.status, 'promoted')
    const promotedPack = await pack()
    assert.equal(promotedPack.sourcesUsed.instinct, 1, 'promoted instinct is injected when opted in')
    assert.match(promotedPack.package, /deploy smoke check first/)

    // Disabling the project stops injection immediately.
    await store.setProjectEnabled('owner-a', 'proj-a', false)
    const disabledPack = await pack()
    assert.equal(disabledPack.sourcesUsed.instinct ?? 0, 0, 'disabled project is not injected')
    // Another owner cannot inject owner-a's instinct through the same project id.
    injectOwner = 'owner-b'
    const foreignPack = await pack()
    assert.equal(foreignPack.sourcesUsed.instinct ?? 0, 0, 'another owner is isolated')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function testEndpoint(): Promise<void> {
  const home = join('/tmp', `r483-instinct-route-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const previous = {
    home: process.env.AGENT_ENV_HOME,
    workspace: process.env.AGENT_ENV_WORKSPACE_DIR,
    enabled: process.env.AGENT_ENV_INSTINCTS_ENABLED,
    hooks: process.env.AGENT_ENV_INSTINCT_HOOKS_ENABLED,
    shared: process.env.AGENT_ENV_INSTINCTS_SHARED,
  }
  process.env.AGENT_ENV_HOME = home
  process.env.AGENT_ENV_WORKSPACE_DIR = workspace
  process.env.AGENT_ENV_INSTINCTS_ENABLED = '1'
  delete process.env.AGENT_ENV_INSTINCT_HOOKS_ENABLED
  delete process.env.AGENT_ENV_INSTINCTS_SHARED
  try {
    const { createMcpAioApp } = await import('../server.js')
    const { app, stopBackground } = await createMcpAioApp(undefined, {
      disableScheduler: true,
      allowLocalBridge: false,
      allowLocalInference: false,
    })
    const server = app.listen(0, '127.0.0.1')
    await new Promise<void>((resolve) => server.once('listening', () => resolve()))
    const address = server.address()
    if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
    const base = `http://127.0.0.1:${address.port}`
    try {
      const claim = await fetch(`${base}/api/auth/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: 'r483-instincts-password' }),
      })
      assert.equal(claim.status, 201)
      const { sessionToken } = (await claim.json()) as { sessionToken: string }
      const mint = async (label: string): Promise<string> => {
        const response = await fetch(`${base}/api/tokens`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
          body: JSON.stringify({
            label,
            role: 'admin',
            scopes: ['mcp:call', 'memory:read', 'memory:write', 'admin'],
          }),
        })
        const body = (await response.json()) as { token?: string; error?: string }
        assert.ok(body.token, `token mint failed: ${body.error ?? response.status}`)
        return body.token
      }
      const tokenA = await mint('instincts-a')
      const tokenB = await mint('instincts-b')
      const authA = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` }
      const authB = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` }
      const save = (headers: Record<string, string>, body: Record<string, unknown>) =>
        fetch(`${base}/api/instincts`, { method: 'POST', headers, body: JSON.stringify(body) })

      // Project starts off: save is refused until the explicit admin toggle.
      const beforeOptIn = await save(authA, {
        projectId: 'proj-a', trigger: 'on deploy', action: 'run smoke', evidence: { successes: 5, failures: 0 },
      })
      assert.equal(beforeOptIn.status, 403)
      assert.equal(beforeOptIn.headers.get('cache-control'), 'no-store')
      const toggle = await fetch(`${base}/api/instincts/toggle`, {
        method: 'POST', headers: authA, body: JSON.stringify({ projectId: 'proj-a', enabled: true }),
      })
      assert.equal(toggle.status, 200)
      assert.equal(toggle.headers.get('cache-control'), 'no-store')
      const saved = await save(authA, {
        projectId: 'proj-a',
        trigger: 'when releasing to production',
        action: 'run the smoke check before deploy and keep test@example.com out',
        source: 'manual',
        evidence: { successes: 5, failures: 0 },
      })
      assert.equal(saved.status, 201)
      const savedBody = (await saved.json()) as Parsed
      assert.equal(savedBody.instinct.status, 'promoted')
      assert.equal(JSON.stringify(savedBody).includes('test@example.com'), false)
      assert.equal(saved.headers.get('cache-control'), 'no-store')
      const id = String(savedBody.instinct.id)
      // Shared by default: another agent token of the same operator sees the same lesson and opt-in.
      assert.equal(process.env.AGENT_ENV_INSTINCTS_SHARED, undefined, 'shared is the default')
      const listB = await fetch(`${base}/api/instincts?projectId=proj-a`, { headers: authB })
      assert.equal(listB.status, 200)
      const listBBody = (await listB.json()) as Parsed
      assert.equal(listBBody.projectEnabled, true)
      assert.equal(listBBody.instincts.length, 1)
      assert.equal(listBBody.instincts[0].id, id)
      const listA = await fetch(`${base}/api/instincts?projectId=proj-a`, { headers: authA })
      assert.equal(listA.headers.get('cache-control'), 'no-store')
      const listBody = (await listA.json()) as Parsed
      assert.equal(listBody.projectEnabled, true)
      assert.equal(listBody.instincts.length, 1)
      const deleteB = await fetch(`${base}/api/instincts/${id}?projectId=proj-a`, { method: 'DELETE', headers: authB })
      assert.equal(deleteB.status, 200)
      const afterDelete = await fetch(`${base}/api/instincts?projectId=proj-a`, { headers: authA })
      assert.equal(((await afterDelete.json()) as Parsed).instincts.length, 0)
      const disk = await readFile(join(home, 'instincts.json'), 'utf8').catch(() => '')
      assert.equal(disk.includes('when releasing to production'), false)
      assert.equal(disk.includes('test@example.com'), false)
    } finally {
      await new Promise<void>((done) => server.close(() => done()))
      await stopBackground()
    }
  } finally {
    if (previous.home === undefined) delete process.env.AGENT_ENV_HOME
    else process.env.AGENT_ENV_HOME = previous.home
    if (previous.workspace === undefined) delete process.env.AGENT_ENV_WORKSPACE_DIR
    else process.env.AGENT_ENV_WORKSPACE_DIR = previous.workspace
    if (previous.enabled === undefined) delete process.env.AGENT_ENV_INSTINCTS_ENABLED
    else process.env.AGENT_ENV_INSTINCTS_ENABLED = previous.enabled
    if (previous.hooks === undefined) delete process.env.AGENT_ENV_INSTINCT_HOOKS_ENABLED
    else process.env.AGENT_ENV_INSTINCT_HOOKS_ENABLED = previous.hooks
    if (previous.shared === undefined) delete process.env.AGENT_ENV_INSTINCTS_SHARED
    else process.env.AGENT_ENV_INSTINCTS_SHARED = previous.shared
    await rm(home, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  await testStore()
  await testToolsAndInjection()
  await testEndpoint()
  console.log('PASS instincts tests (opt-in, Wilson promotion, isolation, shared agents, redaction, delete, limits, tools, injection, endpoint)')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

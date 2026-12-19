import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { openRealtimeEventStream, setMemoryBearerToken, setUnauthorizedHandler } from '../src/lib/api.js'

test('SSE renews single-use tickets, handles silence, and stops on cleanup or denied access', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const original = globalThis.EventSource
  const streams: FakeStream[] = []
  class FakeStream {
    closed = false
    onopen?: () => void
    onerror?: () => void
    onmessage?: (event: { data: string }) => void
    constructor(readonly url: string) { streams.push(this) }
    close() { this.closed = true }
  }
  globalThis.EventSource = FakeStream as unknown as typeof EventSource
  setMemoryBearerToken('test-session')
  let unauthorized = 0
  setUnauthorizedHandler(() => unauthorized++)
  t.after(() => {
    globalThis.EventSource = original
    setMemoryBearerToken(null)
    setUnauthorizedHandler(null)
  })
  let requests = 0
  let pending: AbortSignal | undefined
  let resolveTicket: (response: Response) => void
  let status = 200
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(path, '/api/events/ticket')
    assert.equal(init.method, 'POST')
    requests++
    if (status === 0) {
      pending = init.signal ?? undefined
      return new Promise<Response>(resolve => { resolveTicket = resolve })
    }
    return Response.json({ ticket: 'ticket/' + requests }, { status })
  })
  const opened: boolean[] = []
  const events: string[] = []
  let drops = 0
  const start = () => openRealtimeEventStream({
    onOpen: resumed => opened.push(resumed),
    onEvent: msg => events.push(msg.type),
    onDisconnect: () => drops++,
  })
  const advance = async (ms: number) => {
    t.mock.timers.tick(ms)
    await setImmediate()
  }

  const close = start()
  await setImmediate()
  const first = streams[0]!
  first.onopen!()
  first.onerror!()
  first.onerror!()
  assert.equal(first.closed, true)
  assert.equal(drops, 1)
  status = 503
  await advance(1000)
  assert.equal(requests, 2)
  status = 200
  await advance(1999)
  assert.equal(requests, 2)
  await advance(1)
  const second = streams[1]!
  assert.equal(second.url, '/api/events?ticket=ticket%2F3')
  second.onopen!()
  assert.deepEqual(opened, [false, true])
  await advance(50_000)
  first.onmessage!({ data: '{"type":"obsolete"}' })
  second.onmessage!({ data: '{"type":"heartbeat"}' })
  assert.deepEqual(events, ['heartbeat'])
  await advance(50_000)
  assert.equal(second.closed, false)
  await advance(15_000)
  assert.equal(second.closed, true)
  close()
  await advance(60_000)
  assert.equal(requests, 3)

  for (status of [401, 403]) {
    const before: number = requests
    const stop = start()
    await setImmediate()
    await advance(120_000)
    assert.equal(requests, before + 1)
    stop()
  }
  assert.equal(unauthorized, 1)

  status = 0
  for (const lateStatus of [200, 401]) {
    const stop = start()
    stop()
    assert.equal(pending?.aborted, true)
    resolveTicket!(Response.json({ ticket: 'stale' }, { status: lateStatus }))
    await setImmediate()
    assert.equal(unauthorized, 1)
    assert.equal(streams.length, 2)
  }
})

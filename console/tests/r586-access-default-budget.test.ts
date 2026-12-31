/**
 * R586 default budget policy in the Access view.
 *
 * Covers:
 * 1. GET /api/access exposes the compact default policy summary.
 * 2. Real server HTTP: POST /api/tokens uses the policy, opts out with
 *    useDefaultBudget:false, applies a custom budget and records policy history.
 * 3. Rendered Access view: checkbox checked sends no own budget, unchecked sends
 *    useDefaultBudget:false and custom fields, minted notice names the budget
 *    source, policy history shows date/author, non-admins do not see history.
 * 4. Six-language keys and Polish plural/typography.
 *
 * Run from console/:
 *   npx tsx tests/r586-access-default-budget.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = address && typeof address === 'object' ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

// ---- 1. Real server HTTP checks ----
const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r586-access-http-'))
const workspace = await mkdtemp(join(tmpdir(), 'r586-access-ws-'))
const adminToken = 'r586-access-admin'
const base = `http://127.0.0.1:${port}`
let server: ChildProcess | null = null
try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx'), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_UI_TOKEN: adminToken,
      AGENT_ENV_DEMO: '',
      AGENT_ENV_SKILL_SYNC: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const deadline = Date.now() + 60_000
  let up = false
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) {
        up = true
        break
      }
    } catch {
      // server still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  const api = async <T>(path: string, init: RequestInit = {}, token = adminToken): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    })
    const text = await res.text()
    let body: unknown = null
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
    return { status: res.status, body: body as T }
  }

  const initialAccess = await api<Json>('/api/access')
  assert.equal(initialAccess.status, 200)
  assert.equal(initialAccess.body.defaultBudgetPolicy?.enabled, true, 'access exposes an active default policy')
  assert.equal(initialAccess.body.defaultBudgetPolicy?.source, 'builtin')
  assert.equal(initialAccess.body.defaultBudgetPolicy?.policy?.period, 'day')
  assert.equal(initialAccess.body.defaultBudgetPolicy?.policy?.limitCalls, 1000)

  const configured = await api<Json>('/api/token-budgets/defaults', {
    method: 'PUT',
    body: JSON.stringify({
      policy: { period: 'week', limitCalls: 7, limitTokens: 1_000_000, limitUsd: 2, warningPct: 80, mode: 'enforce' },
    }),
  })
  assert.equal(configured.status, 200, JSON.stringify(configured.body))
  assert.equal(configured.body.source, 'configured')

  const updatedAccess = await api<Json>('/api/access')
  assert.equal(updatedAccess.status, 200)
  assert.equal(updatedAccess.body.defaultBudgetPolicy?.source, 'configured')
  assert.equal(updatedAccess.body.defaultBudgetPolicy?.policy?.limitCalls, 7, 'access returns the configured default policy')
  assert.equal(updatedAccess.body.defaultBudgetPolicy?.policy?.period, 'week')

  const history = await api<Json>('/api/config-audit?target=token-budgets.defaults&limit=20')
  assert.equal(history.status, 200)
  const entries = history.body.entries as Json[]
  assert.ok(entries.length >= 1, 'policy change is recorded in config audit')
  assert.equal(entries[0]?.target, 'token-budgets.defaults')
  assert.ok(typeof entries[0]?.actor === 'string' && entries[0].actor.length > 0, 'history entry has an author')
  assert.ok(Number.isFinite(Date.parse(entries[0]?.at)), 'history entry has a date')
  assert.equal(entries[0]?.after?.policy?.limitCalls, 7)

  // A non-admin can use the Access view summary but cannot read policy history.
  const agent = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r586-agent-audit', role: 'agent', scopes: ['traces:read'] }),
  })
  assert.equal(agent.status, 201, JSON.stringify(agent.body))
  assert.equal(agent.body.budget?.limitCalls, 7, 'agent key receives the active default policy')
  const agentHistory = await api<Json>('/api/config-audit?target=token-budgets.defaults&limit=20', {}, String(agent.body.token))
  assert.equal(agentHistory.status, 403, 'non-admin cannot read policy history')

  // Checked checkbox body (no budget/useDefaultBudget fields) receives the default policy.
  const defaultKey = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r586-default-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(defaultKey.status, 201)
  assert.equal(defaultKey.body.budget?.limitCalls, 7)
  assert.equal(defaultKey.body.budget?.period, 'week')

  // Unchecked checkbox with no limits opts out and leaves the key unbudgeted.
  const optOutKey = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r586-opt-out-key', role: 'agent', scopes: ['mcp:call'], useDefaultBudget: false }),
  })
  assert.equal(optOutKey.status, 201)
  assert.equal(optOutKey.body.budget, null, 'useDefaultBudget:false opts out of the default policy')

  // Unchecked checkbox with custom limits gets the own budget.
  const ownKey = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({
      label: 'r586-own-key',
      role: 'agent',
      scopes: ['mcp:call'],
      useDefaultBudget: false,
      budget: { period: 'day', limitCalls: 3, limitTokens: null, limitUsd: null, warningPct: 75, mode: 'log-only' },
    }),
  })
  assert.equal(ownKey.status, 201)
  assert.equal(ownKey.body.budget?.limitCalls, 3)
  assert.equal(ownKey.body.budget?.period, 'day')
  assert.equal(ownKey.body.budget?.warningPct, 75)
  assert.equal(ownKey.body.budget?.mode, 'log-only')

  // ---- 2. Rendered Access view with a mocked network ----
  const { JSDOM } = await import('jsdom')
  const requireRoot = createRequire(join(process.cwd(), 'package.json'))
  const reactRoot = requireRoot('react') as typeof import('react')
  const { act, createElement } = reactRoot
  Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/?view=access',
    pretendToBeVisual: true,
  })
  const win = dom.window as unknown as Window & typeof globalThis
  for (const key of [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLSelectElement',
    'HTMLTextAreaElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
  ]) {
    Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
  }
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
  const { loadLang, setLang, plural } = await import('../src/lib/i18n.ts')
  const { AccessSecretsView } = await import('../src/views/AccessSecretsView.tsx')

  const originalFetch = globalThis.fetch
  const defaultPolicy = {
    period: 'week',
    limitCalls: 7,
    limitTokens: 1_000_000,
    limitUsd: 2,
    warningPct: 80,
    mode: 'enforce',
  }
  const auditEntries = [
    {
      id: 'ca-r586-1',
      at: '2026-12-31T09:00:00.000Z',
      actor: 'admin',
      actorRole: 'admin',
      category: 'limit',
      action: 'update',
      target: 'token-budgets.defaults',
      before: { policy: null, source: 'disabled' },
      after: { policy: defaultPolicy, source: 'configured' },
      note: null,
    },
    {
      id: 'ca-r586-2',
      at: '2026-12-30T08:00:00.000Z',
      actor: 'ops@example.test',
      actorRole: 'operator',
      category: 'limit',
      action: 'delete',
      target: 'token-budgets.defaults',
      before: { policy: defaultPolicy, source: 'configured' },
      after: { policy: null, source: 'disabled' },
      note: null,
    },
  ]

  const jsonResponse = (data: unknown, status = 200): Response =>
    new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

  let auditStatus = 200
  interface MockCall {
    url: string
    method: string
    body: Json | null
  }
  let calls: MockCall[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = init?.method ?? 'GET'
    let body: Json | null = null
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body) as Json
      } catch {
        body = null
      }
    }
    calls.push({ url, method, body })
    if (url.startsWith('/api/access')) {
      return jsonResponse({
        tokens: [],
        secrets: [],
        scopes: ['mcp:call', 'traces:read'],
        apps: { engine: { available: false, error: 'no docker' }, apps: [] },
        mcpProfiles: [],
        mcpHttpBaseUrl: 'http://127.0.0.1:3000/mcp',
        defaultBudgetPolicy: { policy: defaultPolicy, source: 'configured', enabled: true },
      })
    }
    if (url.startsWith('/api/mcp/sessions')) {
      return jsonResponse({ summary: { totalSessions: 0, activeLast5m: 0, totalToolCalls: 0 }, sessions: [] })
    }
    if (url.startsWith('/api/config-audit')) {
      return auditStatus === 200
        ? jsonResponse({ ok: true, entries: auditEntries })
        : jsonResponse({ ok: false, error: 'forbidden' }, auditStatus)
    }
    if (url.startsWith('/api/operator/loop-guard')) {
      return jsonResponse({
        ok: true,
        defaultPolicy: {
          enabled: true,
          windowMs: 60_000,
          maxIdenticalCallsInWindow: 8,
          maxConsecutiveErrors: 5,
          cooldownMs: 60_000,
          updatedAt: new Date().toISOString(),
        },
        trackedTokens: 0,
        trippedTokens: 0,
        entries: [],
      })
    }
    if (url === '/api/tokens' && method === 'POST') {
      const payload = body ?? {}
      const budget = payload.budget ?? (payload.useDefaultBudget === false ? null : defaultPolicy)
      return jsonResponse(
        {
          record: {
            id: `tok_${calls.length}`,
            label: payload.label,
            role: payload.role,
            scopes: payload.scopes,
            active: true,
            prefix: 'aenv_test',
            uses: 0,
            createdAt: new Date().toISOString(),
            revokedAt: null,
            expiresAt: null,
            agentId: null,
            mcpProfile: payload.mcpProfile ?? null,
            mcpAllowedGroups: null,
            defaultSessionId: payload.defaultSessionId ?? null,
          },
          token: 'aenv_test_token',
          budget,
        },
        201,
      )
    }
    return jsonResponse({})
  }) as typeof fetch

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  async function waitFor(check: () => boolean, message: string): Promise<void> {
    for (let i = 0; i < 120; i++) {
      if (check()) return
      await act(async () => {
        await sleep(25)
      })
    }
    throw new Error(`timed out waiting for ${message}`)
  }

  function setInputValue(el: HTMLInputElement, value: string): void {
    const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!
    setter.call(el, value)
    el.dispatchEvent(new win.Event('input', { bubbles: true }))
  }

  let yielded = 0
  const rendered: Array<{ container: HTMLElement; unmount: () => void }> = []
  async function mount(lang: 'en' | 'pl') {
    await loadLang(lang)
    setLang(lang)
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    const navigated: string[] = []
    await act(async () => {
      rootEl.render(
        createElement(AccessSecretsView as any, {
          refreshSignal: 0,
          onNavigate: (section: string) => {
            navigated.push(section)
          },
        }),
      )
    })
    const unmount = () => {
      act(() => rootEl.unmount())
      container.remove()
    }
    rendered.push({ container, unmount })
    await waitFor(() => container.querySelector('[data-r586-use-default]') !== null, `${lang} Access form`)
    return { container, navigated, unmount }
  }

  try {
    // EN: checked default budget, history, checkout of the payloads.
    auditStatus = 200
    calls = []
    const en = await mount('en')
    await waitFor(() => en.container.querySelector('[data-r586-policy-history]') !== null, 'EN policy history')
    const hint = en.container.querySelector('[data-default-policy-hint="active"]') as HTMLElement | null
    assert.ok(hint, 'active policy hint renders')
    assert.ok(hint.textContent?.includes('Active default budget policy'), 'hint explains the active policy')
    assert.ok(hint.textContent?.includes('Calls: 7'), 'hint shows the call limit')
    assert.ok(hint.textContent?.includes('period: week'), 'hint shows the policy period')
    const policyLink = en.container.querySelector('[data-r586-policy-link]') as HTMLAnchorElement
    assert.ok(policyLink, 'policy change link renders')
    assert.equal(policyLink.getAttribute('href'), '/?view=costs')
    assert.ok(policyLink.textContent?.includes('Change in Costs'))
    await act(async () => {
      policyLink.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    assert.deepEqual(en.navigated, ['costs'], 'policy link navigates to the Costs view')

    const checkbox = en.container.querySelector('[data-r586-use-default]') as HTMLInputElement
    assert.equal(checkbox.checked, true, 'Use default budget checkbox is checked by default')
    assert.ok(en.container.querySelector('[data-r586-granted-budget]')?.textContent?.includes('The key will get the default budget'))
    assert.ok(en.container.querySelector('[data-r586-granted-budget]')?.textContent?.includes('Calls: 7'))
    assert.equal(en.container.querySelector('[data-r586-own-budget]'), null, 'own budget fields are hidden while checked')
    assert.ok(en.container.textContent?.includes('Use default budget'), 'checkbox label is localized')

    const historyEl = en.container.querySelector('[data-r586-policy-history]') as HTMLElement
    const historyRows = [...en.container.querySelectorAll('[data-r586-policy-history-entry]')]
    assert.equal(historyRows.length, 2, 'policy history lists recorded changes')
    assert.ok(historyEl.textContent?.includes('Budget policy history'))
    assert.ok(historyEl.textContent?.includes('admin'), 'history shows the author')
    assert.ok(historyEl.textContent?.includes('ops@example.test'), 'history shows every author')
    assert.ok(historyEl.textContent?.includes('Calls: 7'), 'history shows the new policy limits')
    assert.ok(historyEl.textContent?.includes('policy off'), 'history shows a disable action')
    const times = [...en.container.querySelectorAll('[data-r586-policy-history-entry] time')]
    assert.deepEqual(
      times.map((node) => node.getAttribute('datetime')),
      auditEntries.map((entry) => entry.at),
      'history entries carry dates',
    )
    assert.equal(en.container.querySelector('[data-r586-policy-history-count]')?.textContent?.trim(), '2 changes')

    // Checked submit: no budget, no useDefaultBudget -> key receives the default policy.
    let postBodies: Json[] = []
    const labelInput = en.container.querySelector('[data-r586-token-label]') as HTMLInputElement
    await act(async () => {
      setInputValue(labelInput, 'r586-checked-key')
    })
    await act(async () => {
      ;(en.container.querySelector('[data-r586-token-submit]') as HTMLButtonElement).click()
    })
    await waitFor(() => en.container.querySelector('[data-minted-budget-source]') !== null, 'minted default notice')
    postBodies = calls.filter((call) => call.method === 'POST' && call.url === '/api/tokens').map((call) => call.body ?? {})
    assert.equal(postBodies.length, 1)
    assert.equal('budget' in postBodies[0]!, false, 'checked checkbox sends no own budget')
    assert.equal('useDefaultBudget' in postBodies[0]!, false, 'checked checkbox does not opt out')
    const mintedDefault = en.container.querySelector('[data-minted-budget-source="default"]') as HTMLElement | null
    assert.ok(mintedDefault, 'minted notice reports the default budget source')
    assert.ok(mintedDefault.textContent?.includes('Key budget: default'), 'minted notice names the default source')
    assert.ok(mintedDefault.textContent?.includes('Calls: 7') && mintedDefault.textContent?.includes('period: week'))

    // Uncheck the checkbox: own fields render, payload sends useDefaultBudget:false and custom budget.
    await act(async () => {
      ;(en.container.querySelector('[data-r586-use-default]') as HTMLInputElement).click()
    })
    assert.equal((en.container.querySelector('[data-r586-use-default]') as HTMLInputElement).checked, false)
    assert.ok(en.container.querySelector('[data-r586-own-budget]'), 'own budget fields render when unchecked')
    assert.ok(en.container.textContent?.includes('Custom key budget'))
    const callsInput = en.container.querySelector('[data-r586-own-calls]') as HTMLInputElement
    const usdInput = en.container.querySelector('[data-r586-own-usd]') as HTMLInputElement
    await act(async () => {
      setInputValue(callsInput, '5')
      setInputValue(usdInput, '1.5')
      setInputValue(en.container.querySelector('[data-r586-token-label]') as HTMLInputElement, 'r586-own-key')
    })
    await act(async () => {
      ;(en.container.querySelector('[data-r586-token-submit]') as HTMLButtonElement).click()
    })
    await waitFor(() => en.container.querySelector('[data-minted-budget-source="own"]') !== null, 'minted own notice')
    const allPosts = calls.filter((call) => call.method === 'POST' && call.url === '/api/tokens').map((call) => call.body ?? {})
    const ownBody = allPosts[allPosts.length - 1]!
    assert.equal(ownBody.useDefaultBudget, false, 'unchecked checkbox sends useDefaultBudget:false')
    assert.equal(ownBody.budget?.period, 'day')
    assert.equal(ownBody.budget?.limitCalls, 5)
    assert.equal(ownBody.budget?.limitUsd, 1.5)
    assert.equal(ownBody.budget?.mode, 'enforce')
    assert.equal(ownBody.budget?.warningPct, 80)
    const mintedOwn = en.container.querySelector('[data-minted-budget-source="own"]') as HTMLElement
    assert.ok(mintedOwn.textContent?.includes('Key budget: custom'), 'minted notice names the own budget source')
    assert.ok(mintedOwn.textContent?.includes('Calls: 5') && mintedOwn.textContent?.includes('USD: 1.5'))

    // Unchecked with empty limits: opts out without sending a budget object.
    await act(async () => {
      setInputValue(callsInput, '')
      setInputValue(usdInput, '')
      setInputValue(en.container.querySelector('[data-r586-token-label]') as HTMLInputElement, 'r586-opt-out-key')
    })
    await act(async () => {
      ;(en.container.querySelector('[data-r586-token-submit]') as HTMLButtonElement).click()
    })
    await waitFor(() => en.container.querySelector('[data-minted-budget-source="none"]') !== null, 'minted none notice')
    const optOutBodies = calls.filter((call) => call.method === 'POST' && call.url === '/api/tokens').map((call) => call.body ?? {})
    const optOutBody = optOutBodies[optOutBodies.length - 1]!
    assert.equal(optOutBody.useDefaultBudget, false)
    assert.equal('budget' in optOutBody, false, 'empty own limits send no budget object')
    assert.ok(en.container.querySelector('[data-minted-budget-source="none"]')?.textContent?.includes('Key budget: none'))
    en.unmount()

    // Non-admin: config-audit answers 403 -> no policy history panel.
    auditStatus = 403
    const nonAdmin = await mount('en')
    await act(async () => {
      await sleep(80)
    })
    assert.equal(nonAdmin.container.querySelector('[data-r586-policy-history]'), null, 'non-admins do not see policy history')
    nonAdmin.unmount()

    // PL: typography, localized checkbox and plural count.
    auditStatus = 200
    const pl = await mount('pl')
    await waitFor(() => pl.container.querySelector('[data-r586-policy-history]') !== null, 'PL policy history')
    assert.ok(pl.container.textContent?.includes('Użyj domyślnego budżetu'), 'PL checkbox label')
    const plHint = pl.container.querySelector('[data-default-policy-hint="active"]')?.textContent ?? ''
    assert.ok(plHint.includes('Aktywna domyślna polityka budżetu'), 'PL policy hint')
    assert.ok(plHint.includes('1\u00A0000\u00A0000'), 'PL budget summary uses localized grouping')
    assert.ok(plHint.includes('okres: tydzień'), 'PL period has Polish typography')
    assert.equal(
      pl.container.querySelector('[data-r586-policy-history-count]')?.textContent?.trim(),
      '2\u00A0zmiany',
      'PL history counter uses the few plural form',
    )
    setLang('pl')
    assert.equal(plural('r586.access.history.count', 1), '1\u00A0zmiana')
    assert.equal(plural('r586.access.history.count', 2), '2\u00A0zmiany')
    assert.equal(plural('r586.access.history.count', 5), '5\u00A0zmian')
    assert.equal(plural('r586.access.history.count', 12), '12\u00A0zmian')
    assert.equal(plural('r586.access.history.count', 22), '22\u00A0zmiany')
    pl.unmount()

    // Six-language check: every R586 key exists in de/es/fr/uk too.
    const parts: Record<string, Record<string, string>> = {
      de: (await import('../scripts/i18n-de/part-r586-access-budget.json')).default as Record<string, string>,
      es: (await import('../scripts/i18n-es/part-r586-access-budget.json')).default as Record<string, string>,
      fr: (await import('../scripts/i18n-fr/part-r586-access-budget.json')).default as Record<string, string>,
      uk: (await import('../scripts/i18n-uk/part-r586-access-budget.json')).default as Record<string, string>,
    }
    for (const [lang, catalog] of Object.entries(parts)) {
      assert.equal(Object.keys(catalog).length, 36, `${lang}: 36 R586 keys`)
      for (const [key, value] of Object.entries(catalog)) assert.ok(value.trim().length > 0, `${lang}: ${key} is not empty`)
    }
    assert.equal(yielded, 0)
    console.log('PASS R586 Access default budget: summary hint, checkbox payloads, budget source notice, policy history, PL plurals, six languages')
  } finally {
    for (const entry of rendered) {
      try {
        entry.unmount()
      } catch {
        // already unmounted
      }
    }
    globalThis.fetch = originalFetch
  }
} finally {
  if (server && server.exitCode === null) {
    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        server!.kill('SIGKILL')
        done()
      }, 5000)
      server!.once('exit', () => {
        clearTimeout(timer)
        done()
      })
      server!.kill('SIGTERM')
    })
  }
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
}


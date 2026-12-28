/**
 * R552 budget preview and per-tool limits regression suite.
 *
 * Covers:
 * - optional per-tool limits (`toolLimits`) with inheritance from group/key and
 *   individual enabled/disabled toggle;
 * - live scoped snapshots (calls/tokens/USD, percent, status) returned by
 *   GET /api/token-budgets and rendered by TokenBudgetEditor;
 * - server-side tool-scope refusal with scopeType/scopeName;
 * - UI proof: real Chromium against the built console when available, else
 *   renderToStaticMarkup plus the API test with an explicit fallback line.
 *
 * Run from console/:
 *   npx tsx tests/r552-budget-preview.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  normalizeTokenBudgetConfig,
  resolveTokenBudgetConfig,
  type TokenBudgetConfig,
} from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import TokenBudgetEditor from '../src/components/TokenBudgetEditor'
import { loadLang, setLang } from '../src/lib/i18n'

type Json = Record<string, any>
const MODERN = '2026-07-28'

function findChromium(): string | undefined {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (!existsSync(cache)) return undefined
  const builds = readdirSync(cache).sort().reverse()
  for (const build of builds.filter((name) => name.startsWith('chromium_headless_shell-'))) {
    const candidate = join(cache, build, 'chrome-linux/headless_shell')
    if (existsSync(candidate)) return candidate
  }
  for (const build of builds.filter((name) => name.startsWith('chromium-'))) {
    const candidate = join(cache, build, 'chrome-linux/chrome')
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

// ---- 1. Resolver unit: tool limits inherit group/key and honour enabled ----
{
  const parsed = normalizeTokenBudgetConfig({
    period: 'day',
    limitTokens: 10_000,
    limitCalls: 100,
    mode: 'enforce',
    groupLimits: { memory: { limitCalls: 5, warningPct: 60 } },
    toolLimits: {
      memory_list: { enabled: true, limitCalls: 2 },
      memory_get: { enabled: false, limitCalls: 1 },
    },
  })
  assert.equal(parsed.ok, true)
  const base = (parsed as { ok: true; value: TokenBudgetConfig }).value
  assert.equal(base.toolLimits?.memory_list.enabled, true)
  assert.equal(base.toolLimits?.memory_get.enabled, false)
  const group = resolveTokenBudgetConfig(base, 'group', 'memory')
  assert.ok(group)
  const tool = resolveTokenBudgetConfig(base, 'tool', 'memory_list', group)
  assert.ok(tool)
  assert.equal(tool.limitCalls, 2, 'tool overrides its own calls limit')
  assert.equal(tool.warningPct, 60, 'tool inherits the group warning threshold')
  assert.equal(tool.limitTokens, 10_000, 'tool inherits the group/key token limit')
  assert.equal(resolveTokenBudgetConfig(base, 'tool', 'memory_get', group), null, 'disabled tool limit resolves to null')
  assert.equal(resolveTokenBudgetConfig(base, 'tool', 'absent_tool', group), null)
  const invalidEnabled = normalizeTokenBudgetConfig({
    period: 'day',
    limitTokens: 100,
    toolLimits: { memory_list: { enabled: 'yes', limitCalls: 1 } },
  })
  assert.equal(invalidEnabled.ok, false)
  assert.match(invalidEnabled.ok ? '' : invalidEnabled.error, /tool "memory_list" enabled must be a boolean/)
}

// ---- 2. Real server API, tool-scope enforcement and live scoped snapshots ----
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

function payloadOf(contentType: string, text: string): Json {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Json
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Json
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r552-budget-'))
const workspace = await mkdtemp(join(tmpdir(), 'r552-budget-ws-'))
const adminToken = 'r552-budget-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
let browser: Awaited<ReturnType<typeof import('playwright-core').chromium.launch>> | null = null
try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_BIND_HOST: '127.0.0.1',
      AGENT_ENV_AUTO_UPDATE: '0',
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
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    return { status: res.status, body: (await res.json()) as T }
  }

  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r552-budget-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201)
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)

  const budget = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 100,
        limitTokens: 100_000,
        limitUsd: 5,
        warningPct: 80,
        mode: 'enforce',
        groupLimits: { memory: { limitCalls: 3 } },
        modelLimits: { 'r552-model': { warningPct: 50 } },
        toolLimits: {
          memory_list: { enabled: true, limitCalls: 1 },
          memory_get: { enabled: false, limitCalls: 1 },
        },
      },
    }),
  })
  assert.equal(budget.status, 200, JSON.stringify(budget.body))
  assert.equal(budget.body.budget.toolLimits.memory_list.limitCalls, 1)
  assert.equal(budget.body.budget.toolLimits.memory_get.enabled, false)

  async function callTool(name: string, args: Json): Promise<Json> {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${agentToken}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': name,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r552-budget-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    return payloadOf(res.headers.get('content-type') ?? '', text) as Json
  }

  function toolBody(payload: Json): Json {
    const text = ((payload.result?.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n')
    try {
      return JSON.parse(text) as Json
    } catch {
      return { text }
    }
  }

  const first = await callTool('memory_list', { limit: 1 })
  assert.notEqual(toolBody(first).code, 'TOKEN_BUDGET_EXCEEDED', 'first tool call is under the tool limit')
  const second = await callTool('memory_list', { limit: 1 })
  assert.equal(second.result?.isError, true)
  const secondBody = toolBody(second)
  assert.equal(secondBody.code, 'TOKEN_BUDGET_EXCEEDED')
  assert.match(String(secondBody.message), /tool "memory_list"/, 'tool-scope error names the tool')
  const secondMeta = second.result?._meta?.tokenBudget ?? secondBody.tokenBudget
  assert.equal(secondMeta?.scopeType, 'tool')
  assert.equal(secondMeta?.scopeName, 'memory_list')

  // Disabled tool limit must not enforce (memory_get still runs).
  const disabledTool = await callTool('memory_get', { key: 'r552/no-such-note' })
  assert.notEqual(toolBody(disabledTool).code, 'TOKEN_BUDGET_EXCEEDED', 'disabled tool limit is not enforced')

  // Live scoped snapshots for group and tool (disabled tool is omitted).
  const rows = await api<Json>('/api/token-budgets')
  assert.equal(rows.status, 200)
  const row = (rows.body.items as Json[]).find((item) => item.tokenId === tokenId)
  assert.ok(row, 'budget row exists')
  const scoped = row.scopedSnapshots as Json[]
  const groupLive = scoped.find((item) => item.scopeType === 'group' && item.scopeName === 'memory')
  assert.ok(groupLive, 'group live snapshot exists')
  assert.equal(groupLive.snapshot?.scopeType, 'group')
  assert.equal(groupLive.snapshot?.scopeName, 'memory')
  assert.ok((groupLive.snapshot?.calls ?? 0) >= 1, 'group calls usage is live')
  assert.equal(groupLive.config?.limitCalls, 3)
  const toolLive = scoped.find((item) => item.scopeType === 'tool' && item.scopeName === 'memory_list')
  assert.ok(toolLive, 'tool live snapshot exists')
  assert.equal(toolLive.snapshot?.calls, 1)
  assert.equal(toolLive.snapshot?.limitCalls, 1)
  assert.equal(toolLive.snapshot?.state, 'stop')
  assert.equal(toolLive.snapshot?.usedPct, 100)
  assert.equal(
    scoped.some((item) => item.scopeType === 'tool' && item.scopeName === 'memory_get'),
    false,
    'disabled tool limit has no active live counter',
  )

  // ---- 3. Static markup fallback proof (also always checked) ----
  await loadLang('en')
  setLang('en')
  const markup = renderToStaticMarkup(
    React.createElement(TokenBudgetEditor as any, {
      items: rows.body.items,
      defaultMode: 'enforce',
      defaultWarningPct: 80,
      onSaved: () => undefined,
    }),
  )
  assert.ok(markup.includes('data-scope-live="group:memory"'), 'group live counter element is rendered')
  assert.ok(markup.includes('data-scope-live="tool:memory_list"'), 'tool live counter element is rendered')
  assert.ok(markup.includes('data-scope-live="tool:memory_get"'), 'disabled tool row is rendered')
  assert.match(markup, /calls [0-9]+\/3/, 'group live calls and limit appear in the UI')
  assert.match(markup, /calls 1\/1/, 'tool live calls and limit appear in the UI')
  assert.match(markup, /100%/, 'live percentage appears in the UI')
  assert.match(markup, /stop/, 'live status appears in the UI')
  assert.ok(markup.includes('type="checkbox"'), 'per-tool enabled toggle is rendered')
  assert.ok(markup.includes('memory_list'), 'tool name is rendered')

  // ---- 4. Real browser proof when Chromium and the built client are present ----
  const executablePath = findChromium()
  const distIndex = join(process.cwd(), 'dist', 'index.html')
  if (executablePath && existsSync(distIndex)) {
    const { chromium } = await import('playwright-core')
    const launchEnv: Record<string, string | undefined> = { ...process.env }
    const localLibs = '/tmp/pwlibs/usr/lib/x86_64-linux-gnu'
    if (existsSync(localLibs)) {
      launchEnv.LD_LIBRARY_PATH = launchEnv.LD_LIBRARY_PATH ? `${localLibs}:${launchEnv.LD_LIBRARY_PATH}` : localLibs
    }
    if (existsSync('/tmp/pwfonts/fonts.conf')) {
      launchEnv.FONTCONFIG_FILE = '/tmp/pwfonts/fonts.conf'
      launchEnv.FONTCONFIG_PATH = '/tmp/pwfonts'
    }
    browser = await chromium.launch({ executablePath, env: launchEnv })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce', locale: 'en' })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await page.goto(`${base}/?lang=en&view=costs`, { waitUntil: 'domcontentloaded' })
    const passcode = page.locator('#auth-credential')
    await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 }).catch(async (error) => {
      throw new Error(`${error instanceof Error ? error.message : String(error)}; pageErrors=${pageErrors.join(' | ')}; body=${(await page.locator('body').innerText().catch(() => '')).slice(0, 400)}`)
    })
    if ((await passcode.count()) > 0) {
      await passcode.fill(adminToken)
      const confirm = page.locator('#auth-confirm')
      if ((await confirm.count()) > 0) await confirm.fill(adminToken)
      await passcode.press('Enter')
    }
    await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
    const costsNav = page.locator('[data-nav-id="costs"]').first()
    if ((await costsNav.count()) > 0) {
      await costsNav.evaluate((element) => (element as HTMLElement).click())
    } else {
      await page.goto(`${base}/?lang=en&view=costs`, { waitUntil: 'domcontentloaded' })
    }
    const groupLive = page.locator('[data-scope-live="group:memory"]').first()
    await groupLive.waitFor({ state: 'attached', timeout: 20_000 })
    const groupText = await groupLive.innerText()
    assert.match(groupText, /calls \d+\/3/, `browser shows group live calls/limit: ${groupText}`)
    assert.match(groupText, /%/, `browser shows group live percent: ${groupText}`)
    const toolLiveLocator = page.locator('[data-scope-live="tool:memory_list"]').first()
    await toolLiveLocator.waitFor({ state: 'attached', timeout: 20_000 })
    const toolText = await toolLiveLocator.innerText()
    assert.match(toolText, /calls 1\/1/, `browser shows tool live calls/limit: ${toolText}`)
    assert.match(toolText, /stop/, `browser shows tool live status: ${toolText}`)
    assert.ok((await page.locator('input[type="checkbox"]').count()) >= 1, 'browser renders the per-tool enabled toggles')
    console.log('PASS R552 budget preview: browser Chromium rendered live group/tool counters, percent, status and tool toggles')
  } else {
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(
      `PASS R552 budget preview: browser fallback (${reason}); renderToStaticMarkup and API live scopes verified`,
    )
  }
} finally {
  if (browser) await browser.close().catch(() => undefined)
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
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}

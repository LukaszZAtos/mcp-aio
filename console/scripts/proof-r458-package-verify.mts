/**
 * R458 / T183 proof: real run of package_verify through the full MCP endpoint.
 *
 * Online mode: existing npm and PyPI packages, an invented npm name with its
 * near-match suggestion, a version mismatch and a cached repeat.
 * Offline mode (`--offline`, run under `unshare -rn` with loopback up): the
 * same tool must return per-name unverified errors, never "does not exist".
 */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const MODERN = '2026-07-28'

function proofConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: process.cwd(),
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
  }
}

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
}

async function callTool(base: string, token: string, name: string, args: Record<string, unknown>) {
  const response = await fetch(`${base}/mcp?profile=full`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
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
          'io.modelcontextprotocol/clientInfo': { name: 'r458-proof', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = await response.text()
  const payload = payloadOf(response.headers.get('content-type') ?? '', text)
  const result = (payload.result ?? {}) as {
    content?: Array<{ type?: string; text?: string }>
    structuredContent?: unknown
    isError?: boolean
  }
  const resultText = (result.content ?? []).map((item) => item?.text ?? '').join('\n')
  let parsed: unknown = resultText
  try {
    parsed = JSON.parse(resultText)
  } catch {
    // leave text
  }
  return { status: response.status, payload, resultText, parsed }
}

async function main(): Promise<void> {
  const offline = process.argv.includes('--offline')
  const mode = offline ? 'offline' : 'online'
  const stamp = Date.now()
  const home = join('/tmp', `r458-package-verify-${mode}-${stamp}`)
  await mkdir(home, { recursive: true })

  const { createMcpAioApp } = await import('../server.js')
  const appResult = await createMcpAioApp(proofConfig(home), { disableScheduler: true })
  const { app, stopBackground } = appResult
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('app did not bind')
  const base = `http://127.0.0.1:${address.port}`
  const close = async () => {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
  }

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'r458-proof-password' }),
    })
    if (claim.status !== 201) throw new Error(`auth claim failed: ${claim.status} ${await claim.text()}`)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'r458-proof-agent', role: 'agent', scopes: ['mcp:call', 'mcp:write'] }),
    })
    if (minted.status !== 201) throw new Error(`token mint failed: ${minted.status} ${await minted.text()}`)
    const token = ((await minted.json()) as { token: string }).token

    const toolsList = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/list',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r458-proof', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const listed = payloadOf(toolsList.headers.get('content-type') ?? '', await toolsList.text()) as {
      result?: { tools?: Array<Record<string, any>> }
    }
    const toolDef = (listed.result?.tools ?? []).find((tool) => tool.name === 'package_verify')
    assert.ok(toolDef, 'package_verify must be in tools/list')
    assert.equal(toolDef.annotations?.readOnlyHint, true)
    assert.equal(toolDef.annotations?.destructiveHint, false)
    assert.equal(toolDef.annotations?.openWorldHint, true)
    const schemaProps = Object.keys((toolDef.inputSchema as { properties?: Record<string, unknown> })?.properties ?? {})
    assert.deepEqual(schemaProps.sort(), ['ecosystem', 'packages', 'version'])

    const runs: Record<string, unknown> = {}
    if (!offline) {
      const npmExisting = await callTool(base, token, 'package_verify', { packages: ['zod'], ecosystem: 'npm' })
      const pypiExisting = await callTool(base, token, 'package_verify', { packages: ['requests'], ecosystem: 'pypi' })
      const npmInvented = await callTool(base, token, 'package_verify', { packages: ['lodashq'], ecosystem: 'npm' })
      const pypiInvented = await callTool(base, token, 'package_verify', { packages: ['requsts'], ecosystem: 'pypi' })
      const versionMismatch = await callTool(base, token, 'package_verify', {
        packages: ['zod'],
        ecosystem: 'npm',
        version: '1.0.0',
      })
      const cacheRepeat = await callTool(base, token, 'package_verify', { packages: ['zod'], ecosystem: 'npm' })

      for (const [label, call] of Object.entries({ npmExisting, pypiExisting, npmInvented, pypiInvented, versionMismatch, cacheRepeat })) {
        assert.equal(call.status, 200, `${label} HTTP status`)
      }
      const npm = npmExisting.parsed as Record<string, any>
      assert.equal(npm.ok, true)
      assert.equal(npm.packages[0].exists, true)
      assert.equal(npm.packages[0].status, 'exists')
      assert.equal(typeof npm.packages[0].latestVersion, 'string')
      assert.equal(npm.readOnly, true)
      assert.equal(npm.installs, false)
      assert.equal(npm.writes, false)
      assert.equal(npm.refuses, false)
      assert.equal(npm.policyGateDecides, true)
      assert.match(String(npm.note), /never installs, writes or refuses/)
      const pypi = pypiExisting.parsed as Record<string, any>
      assert.equal(pypi.ok, true)
      assert.equal(pypi.packages[0].exists, true)
      assert.equal(pypi.packages[0].status, 'exists')
      assert.equal(typeof pypi.packages[0].latestVersion, 'string')
      const invented = npmInvented.parsed as Record<string, any>
      assert.equal(invented.ok, true)
      assert.equal(invented.packages[0].exists, false)
      assert.equal(invented.packages[0].status, 'missing')
      assert.equal(invented.packages[0].suggestion, 'lodash')
      const pypiInventedParsed = pypiInvented.parsed as Record<string, any>
      assert.equal(pypiInventedParsed.ok, true)
      assert.equal(pypiInventedParsed.packages[0].exists, false)
      assert.equal(pypiInventedParsed.packages[0].status, 'missing')
      assert.equal(pypiInventedParsed.packages[0].suggestion, 'requests')
      const mismatch = versionMismatch.parsed as Record<string, any>
      assert.equal(mismatch.packages[0].exists, true)
      assert.equal(mismatch.packages[0].versionMatch, false)
      assert.equal(mismatch.packages[0].versionStatus, 'mismatch')
      assert.equal(mismatch.packages[0].cached, true)
      const repeat = cacheRepeat.parsed as Record<string, any>
      assert.equal(repeat.packages[0].cached, true)
      runs.npmExisting = npmExisting
      runs.pypiExisting = pypiExisting
      runs.npmInvented = npmInvented
      runs.pypiInvented = pypiInvented
      runs.versionMismatch = versionMismatch
      runs.cacheRepeat = cacheRepeat
    } else {
      const offlineNpm = await callTool(base, token, 'package_verify', {
        packages: ['zod', 'lodashq'],
        ecosystem: 'npm',
      })
      const offlinePypi = await callTool(base, token, 'package_verify', { packages: ['requests'], ecosystem: 'pypi' })
      for (const [label, call] of Object.entries({ offlineNpm, offlinePypi })) {
        assert.equal(call.status, 200, `${label} HTTP status`)
      }
      for (const call of [offlineNpm, offlinePypi]) {
        const result = call.parsed as Record<string, any>
        assert.equal(result.ok, false)
        assert.equal(result.readOnly, true)
        assert.equal(result.installs, false)
        assert.equal(result.writes, false)
        assert.equal(result.refuses, false)
        assert.equal(result.policyGateDecides, true)
        assert.equal(result.unverified, result.packages.length)
        for (const entry of result.packages) {
          assert.equal(entry.exists, null)
          assert.equal(entry.status, 'unverified')
          assert.equal(entry.versionStatus, 'unverified')
          assert.equal(typeof entry.error?.code, 'string')
          assert.match(String(entry.error?.message), /could not be reached/)
          assert.match(String(entry.error?.message), /unverified/)
          assert.doesNotMatch(String(entry.error?.message), /does not exist/i)
        }
      }
      runs.offlineNpm = offlineNpm
      runs.offlinePypi = offlinePypi
    }

    const proof = {
      generatedAt: new Date().toISOString(),
      mode,
      home,
      toolDefinition: toolDef
        ? {
            name: toolDef.name,
            description: toolDef.description,
            inputSchema: toolDef.inputSchema,
            annotations: toolDef.annotations,
          }
        : null,
      runs,
    }
    const out = `/tmp/r458-package-verify-${mode}.json`
    await writeFile(out, `${JSON.stringify(proof, null, 2)}\n`, 'utf8')
    console.log(`PASS R458 ${mode} proof: ${out}`)
    console.log(
      JSON.stringify(
        {
          mode,
          tool: proof.toolDefinition
            ? {
                name: toolDef?.name,
                description: toolDef?.description,
                annotations: toolDef?.annotations,
                parameterKeys: schemaProps,
              }
            : null,
          results: Object.fromEntries(
            Object.entries(runs).map(([key, value]) => [
              key,
              {
                status: (value as { status: number }).status,
                parsed: (value as { parsed: unknown }).parsed,
              },
            ]),
          ),
        },
        null,
        2,
      ),
    )
  } finally {
    await close()
  }
}

await main()

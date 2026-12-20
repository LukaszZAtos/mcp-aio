/**
 * R368 / R379: optional live public HTTPS upstream test.
 *
 * This file is not part of the 88-suite `npm test` command. It runs only when
 * `AGENT_ENV_LIVE_UPSTREAM_TEST=1` (the nightly workflow and the pull-request
 * step set it). Without the variable it prints SKIP and exits 0.
 *
 * R379 adds pull-request mode (`AGENT_ENV_LIVE_UPSTREAM_PR=1`): it tries one
 * public upstream once with a hard timeout and a cached successful probe,
 * skips with a clear reason on a network miss or timeout, and fails only on
 * a contract break (wrong tool shape or wrong error shape). The nightly
 * workflow keeps its full DeepWiki probe.
 *
 * Public MCP server used: DeepWiki (`https://mcp.deepwiki.com/mcp`). Override
 * with `AGENT_ENV_LIVE_UPSTREAM_URL`; optional bearer auth uses
 * `AGENT_ENV_LIVE_UPSTREAM_TOKEN` bound to that exact URL.
 *
 * Run from console/:
 *   AGENT_ENV_LIVE_UPSTREAM_TEST=1 npx tsx tests/live-upstream.test.ts
 */
import assert from 'node:assert/strict'
import { join } from 'node:path'

import { measureFederationContextCost } from '../agent-env-mcp-server/src/federation/budget.js'
import {
  isNetworkMissReason,
  LIVE_UPSTREAM_PR_TIMEOUT_MS,
  probeUnknownToolError,
  runLiveUpstreamPrCheck,
  validateLiveToolsContract,
  type LivePrAttemptResult,
  type LiveToolShape,
} from '../agent-env-mcp-server/src/federation/live-check.js'
import { probeUpstream } from '../agent-env-mcp-server/src/federation/probe.js'
import type { UpstreamRecord } from '../agent-env-mcp-server/src/federation/store.js'

const PUBLIC_SERVER = 'https://mcp.deepwiki.com/mcp'

async function main(): Promise<void> {
  if (process.env.AGENT_ENV_LIVE_UPSTREAM_TEST !== '1') {
    console.log('SKIP R368 live public HTTPS upstream: set AGENT_ENV_LIVE_UPSTREAM_TEST=1 to run')
    return
  }
  const url = process.env.AGENT_ENV_LIVE_UPSTREAM_URL?.trim() || PUBLIC_SERVER
  const token = process.env.AGENT_ENV_LIVE_UPSTREAM_TOKEN ?? ''
  const auth = token
    ? { header: 'Authorization' as const, envVar: 'AGENT_ENV_LIVE_UPSTREAM_TOKEN', prefix: 'Bearer ' as const }
    : null
  const env: NodeJS.ProcessEnv = token
    ? {
        ...process.env,
        AGENT_ENV_LIVE_UPSTREAM_TOKEN: token,
        AGENT_ENV_UPSTREAM_AUTH_URLS: JSON.stringify({ AGENT_ENV_LIVE_UPSTREAM_TOKEN: url }),
      }
    : process.env
  const record: UpstreamRecord = {
    id: 'up_live', name: 'live', url, transport: 'streamable-http', auth,
    enabled: true, status: 'probing', createdAt: '', updatedAt: '',
  }

  const prMode = process.env.AGENT_ENV_LIVE_UPSTREAM_PR === '1'
  if (prMode) {
    const cacheFile = process.env.AGENT_ENV_LIVE_UPSTREAM_CACHE_FILE?.trim()
      || join(process.cwd(), '.cache', 'live-upstream', 'probe.json')
    const attempt = async (): Promise<LivePrAttemptResult> => {
      const probe = await probeUpstream(record, [], { env, timeoutMs: LIVE_UPSTREAM_PR_TIMEOUT_MS })
      if (probe.status !== 'ready') {
        return isNetworkMissReason(probe.reason)
          ? { kind: 'network_miss', reason: probe.reason }
          : { kind: 'contract_break', reason: `wrong tool shape: probe degraded (${probe.reason})` }
      }
      const toolsBreak = validateLiveToolsContract(probe)
      if (toolsBreak) return { kind: 'contract_break', reason: toolsBreak }
      const errorCheck = await probeUnknownToolError(record, { env, timeoutMs: 3_000 }, 3_000)
      if (errorCheck.kind !== 'ok') return errorCheck
      return {
        kind: 'ready',
        tools: probe.tools as LiveToolShape[],
        toolCount: probe.toolCount,
      }
    }
    const outcome = await runLiveUpstreamPrCheck({
      url,
      cacheFile,
      timeoutMs: LIVE_UPSTREAM_PR_TIMEOUT_MS,
      attempt,
    })
    if (outcome.exitCode !== 0) process.exitCode = outcome.exitCode
    return
  }

  const started = Date.now()
  const result = await probeUpstream(record, [], { env, timeoutMs: 15_000 })
  const elapsedMs = Date.now() - started
  if (result.status !== 'ready') {
    const networkDown = isNetworkMissReason(result.reason)
    if (networkDown) {
      console.log(`SKIP R368 live public HTTPS upstream ${url}: network unavailable (${result.reason})`)
      return
    }
    assert.fail(`live upstream probe failed: ${result.reason}`)
  }
  const toolsBreak = validateLiveToolsContract(result)
  if (toolsBreak) assert.fail(`live upstream contract break: ${toolsBreak}`)
  assert.ok(result.toolCount > 0, 'live upstream must expose tools')
  const cost = await measureFederationContextCost({
    records: [{ id: record.id, name: record.name, status: 'ready', toolCount: result.toolCount, catalogTokens: result.catalogTokens }],
  })
  assert.equal(cost.readyTools, result.toolCount)
  assert.equal(cost.full.within, true, 'live catalog must fit the federation full profile limit')
  console.log(`R368 live public HTTPS upstream: ${url}`)
  console.log(`handshake: ok (initialize + notifications/initialized)`)
  console.log(`tools/list: ${result.toolCount} entries (${result.tools.map(tool => tool.resolvedName).join(', ')})`)
  console.log(`context cost: gateway=${cost.gateway.tokens}/${cost.gateway.limit} tool_search=${cost.tool_search.tokens}/${cost.tool_search.limit} full=${cost.full.tokens}/${cost.full.limit} worstCase=${cost.worstCase.tokens}/${cost.worstCase.limit}`)
  console.log(`probe time: ${elapsedMs} ms`)
}

await main()

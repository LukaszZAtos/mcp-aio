#!/usr/bin/env tsx
/**
 * R592: count and print a deterministic context pack without sending it to any
 * model. Reads local prompt history, handovers and traces from AGENT_ENV_HOME
 * (or the store path environment variables), applies the per-key/per-project
 * limit and prints the token counter, hash, clipped sections and package text.
 *
 * Examples:
 *   npx tsx scripts/context-pack-cli.mts --query "release checklist" --project mcp-aio
 *   npx tsx scripts/context-pack-cli.mts --query "release checklist" --limit 400 --json
 *   npx tsx scripts/context-pack-cli.mts --project mcp-aio --period 7d --key tok_demo --save
 */
import { HandoverStore } from '../agent-env-mcp-server/src/store/handovers.js'
import { ContextPackStore } from '../agent-env-mcp-server/src/store/context-pack.js'
import { PromptHistoryStore } from '../agent-env-mcp-server/src/store/prompt-history.js'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'
import { config } from '../agent-env-mcp-server/src/config.js'
import { buildContextPackFromStores } from '../agent-env-mcp-server/src/lib/context-pack-run.js'
import {
  CONTEXT_PACK_PERIODS,
  normalizeContextPackLimit,
  normalizeContextPackPeriod,
} from '../agent-env-mcp-server/src/lib/context-pack.js'

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    if (!arg.startsWith('--')) continue
    const name = arg.slice(2)
    if (name === 'json' || name === 'save' || name === 'help') {
      out[name] = true
      continue
    }
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`missing value for --${name}`)
    out[name] = value
    index += 1
  }
  return out
}

async function main(): Promise<void> {
  let args: Record<string, string | boolean>
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`context-pack-cli: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
    return
  }
  if (args.help) {
    console.log(
      'usage: context-pack-cli [--query TEXT] [--project ID] [--key TOKEN_ID] [--limit 200-4000] [--period 24h|7d|30d|all] [--json] [--save]',
    )
    return
  }
  const rawPeriod = typeof args.period === 'string' ? args.period : 'all'
  if (!(CONTEXT_PACK_PERIODS as readonly string[]).includes(rawPeriod)) {
    console.error(`context-pack-cli: --period must be one of ${CONTEXT_PACK_PERIODS.join(', ')}`)
    process.exitCode = 2
    return
  }
  let requestedLimit: number | null = null
  if (typeof args.limit === 'string') {
    requestedLimit = normalizeContextPackLimit(Number(args.limit))
    if (requestedLimit === null) {
      console.error('context-pack-cli: --limit must be an integer between 200 and 4000')
      process.exitCode = 2
      return
    }
  }
  const projectId = typeof args.project === 'string' && args.project.trim() ? args.project.trim() : null
  if (projectId && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(projectId)) {
    console.error('context-pack-cli: --project must match [A-Za-z0-9][A-Za-z0-9._-]{0,63}')
    process.exitCode = 2
    return
  }
  const keyId = typeof args.key === 'string' && args.key.trim() ? args.key.trim() : null
  const query = typeof args.query === 'string' ? args.query.trim() : ''
  const period = normalizeContextPackPeriod(rawPeriod)

  const promptHistory = new PromptHistoryStore(config.promptHistoryFile, {
    enabled: config.promptHistoryEnabled,
    maxBytes: config.promptHistoryMaxBytes,
  })
  const handovers = new HandoverStore(config.handoversDir)
  const traces = new TraceStore(config.tracesDir, config.traceRetention, {
    maxEntries: config.traceCacheMaxEntries,
    maxBytes: config.traceCacheMaxBytes,
    ttlMs: config.traceCacheTtlMs,
  })
  const store = new ContextPackStore(config.contextPackStateFile)
  const result = await buildContextPackFromStores({
    store,
    promptHistory,
    handovers,
    traces,
    defaultLimit: config.contextOptimizerBudget ?? 900,
    query,
    projectId,
    period,
    keyId,
    requestedLimit,
    save: args.save === true,
    actor: 'cli',
    source: 'cli',
  })
  const { built, pack, limit, counts } = result
  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          packId: pack?.id ?? null,
          package: built.package,
          hash: built.hash,
          bytes: built.bytes,
          chars: built.chars,
          usedTokens: built.usedTokens,
          limitTokens: built.limitTokens,
          remainingTokens: built.remainingTokens,
          utilizationPct: built.utilizationPct,
          tokenEstimate: built.tokenEstimate,
          clippedSections: built.clippedSections,
          clippedItems: built.clippedItems,
          sections: built.sections,
          clipped: built.clipped,
          sourceCounts: counts,
          projectId: built.projectId,
          period: built.period,
          limit,
          sentToModel: false,
        },
        null,
        2,
      ),
    )
    return
  }
  console.log(`context pack: ${built.hash}`)
  console.log(`tokens: ${built.usedTokens} / ${built.limitTokens} (${built.utilizationPct}% of hard limit, remaining ${built.remainingTokens})`)
  console.log(`bytes: ${built.bytes} chars: ${built.chars} estimate: ${built.tokenEstimate}`)
  console.log(`limit source: ${limit.source} (key ${limit.keyLimit ?? 'none'}, project ${limit.projectLimit ?? 'none'}, default ${limit.defaultLimit})`)
  console.log(
    `sections: handovers ${built.sourceCounts.handovers}, prompts ${built.sourceCounts.prompts}, traces ${built.sourceCounts.traces}; clipped sections ${built.clippedSections}, clipped items ${built.clippedItems}`,
  )
  for (const clipped of built.clipped.slice(0, 8)) {
    console.log(`  clipped ${clipped.section}:${clipped.id} reason=${clipped.reason} dropped=${clipped.droppedTokens} tokens`)
  }
  if (pack?.id) console.log(`saved: ${pack.id}`)
  console.log(`sent to model: no`)
  console.log('')
  console.log(built.package)
}

await main().catch((error) => {
  console.error(`context-pack-cli: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})

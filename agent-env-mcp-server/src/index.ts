#!/usr/bin/env node
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

import { config } from './config.js'
import { checkToolchain } from './env/toolchain.js'
import { renderHostConfig } from './hostconfig.js'
import { createUnifiedStores } from './runtime.js'
import { startUi } from './ui/server.js'

export async function serveMcp(): Promise<void> {
  const stores = await createUnifiedStores(config)
  const { server } = (await import('./runtime.js')).buildMcpServerInstance(stores, {
    enforcePolicyGates: true,
  })
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)

  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(
      `mcp-aio / agent-env-mcp v${config.version}\n\n` +
        `Usage:\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts             Start MCP server over stdio\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --ui        Start legacy standalone HTTP console\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --check     Check available CLI runtimes & browser\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --config <host>  Print MCP host config snippet\n`,
    )
    return
  }

  if (args.includes('--check')) {
    const res = await checkToolchain({
      browserCommand: config.browserBin,
      browserTimeoutMs: config.browserTimeoutMs,
      required: config.requiredTools,
    })
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`)
    process.exit(res.ok ? 0 : 1)
  }

  const cfgIdx = args.indexOf('--config')
  if (cfgIdx >= 0) {
    const host = args[cfgIdx + 1] ?? 'all'
    const entry = resolve(fileURLToPath(import.meta.url))
    process.stdout.write(renderHostConfig(host, entry))
    return
  }

  if (args.includes('--ui')) {
    const portIdx = args.indexOf('--port')
    const port = portIdx >= 0 ? Number.parseInt(args[portIdx + 1] ?? '', 10) || config.uiPort : config.uiPort
    const stores = await createUnifiedStores(config)
    const ui = await startUi(
      {
        config: stores.config,
        tokens: stores.tokens,
        traces: stores.traces,
        handovers: stores.handovers,
        memory: stores.memory,
        skills: stores.skills,
        sources: stores.sources,
        tasks: stores.tasks,
        secrets: stores.secrets,
        appStore: stores.appStore,
        apps: stores.apps,
      },
      { host: config.uiHost, port },
    )
    process.stdout.write(`Legacy agent-env console running on ${ui.url}\n`)
    return
  }

  await serveMcp()
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirect) {
  main().catch((err) => {
    process.stderr.write(`Fatal error: ${err instanceof Error ? err.message : String(err)}\n`)
    process.exit(1)
  })
}

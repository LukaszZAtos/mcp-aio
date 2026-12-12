#!/usr/bin/env node
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

import { config } from './config.js'
import { checkToolchain } from './env/toolchain.js'
import { renderHostConfig } from './hostconfig.js'
import { createUnifiedStores } from './runtime.js'
import { describeMigrationReport, migrateAgentHome } from './store/schema.js'
import { resolveMcpProfileSelection, sanitizeAgentLabel, sanitizeSessionId } from './tools/env.js'
import { startUi } from './ui/server.js'

export interface ServeMcpOptions {
  profile?: string | null
  groups?: string | null
  sessionId?: string | null
  agent?: string | null
}

function readFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag)
  if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')) {
    return args[idx + 1]
  }
  const prefix = `${flag}=`
  const inline = args.find((arg) => arg.startsWith(prefix))
  return inline ? inline.slice(prefix.length) : undefined
}

export async function serveMcp(options?: ServeMcpOptions): Promise<void> {
  const stores = await createUnifiedStores(config)
  const resolved = resolveMcpProfileSelection({
    profile: options?.profile ?? process.env.AGENT_ENV_PROFILE ?? null,
    groups: options?.groups ?? process.env.AGENT_ENV_GROUPS ?? null,
  })
  const safeSessionId = sanitizeSessionId(options?.sessionId ?? process.env.AGENT_ENV_SESSION ?? null) ?? undefined
  const safeAgent = sanitizeAgentLabel(options?.agent ?? process.env.AGENT_ENV_AGENT_LABEL ?? null) ?? undefined

  const { server } = (await import('./runtime.js')).buildMcpServerInstance(stores, {
    enforcePolicyGates: true,
    allowedGroups: resolved.groups,
    allowedExtraTools: resolved.allowedExtraTools,
    sessionId: safeSessionId,
    agent: safeAgent,
  })
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const profileFlag = readFlagValue(args, '--profile')
  const groupsFlag = readFlagValue(args, '--groups')
  const sessionFlag = readFlagValue(args, '--session')
  const agentFlag = readFlagValue(args, '--agent')

  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(
      `mcp-aio / agent-env-mcp v${config.version}\n\n` +
        `Usage:\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts [--profile <id>] [--groups <a,b>] [--session <id>] [--agent <name>]\n` +
        `      Profiles: gateway, minimal, coding, orchestrator, research, ops, full\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --ui        Start legacy standalone HTTP console\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --check     Check available CLI runtimes & browser\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --migrate [--dry-run]   Version and migrate every store in AGENT_ENV_HOME\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --config <host> [--profile <id>] [--session <id>]\n`,
    )
    return
  }

  if (args.includes('--migrate')) {
    const dryRun = args.includes('--dry-run')
    try {
      const report = await migrateAgentHome(config.home, { dryRun })
      process.stdout.write(`${describeMigrationReport(report)}\n${JSON.stringify(report, null, 2)}\n`)
      return
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
      process.exit(1)
    }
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
    const host = args[cfgIdx + 1] && !args[cfgIdx + 1].startsWith('--') ? args[cfgIdx + 1] : 'all'
    const entry = resolve(fileURLToPath(import.meta.url))
    process.stdout.write(
      renderHostConfig(host, entry, {
        profile: profileFlag,
        groups: groupsFlag,
        session: sanitizeSessionId(sessionFlag) ?? undefined,
        agent: sanitizeAgentLabel(agentFlag) ?? undefined,
      }),
    )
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

  await serveMcp({
    profile: profileFlag,
    groups: groupsFlag,
    sessionId: sessionFlag,
    agent: agentFlag,
  })
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirect) {
  main().catch((err) => {
    process.stderr.write(`Fatal error: ${err instanceof Error ? err.message : String(err)}\n`)
    process.exit(1)
  })
}

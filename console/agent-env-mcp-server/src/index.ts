#!/usr/bin/env node
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

import { config } from './config.js'
import { CONFIG_PROFILES, hostListText, renderConfigSnippet, type ConfigSnippetOptions } from './config-snippets.js'
import { formatDoctorJson, formatDoctorReport, runDoctor } from './doctor.js'
import { formatContainerDoctorJson, formatContainerDoctorReport, runContainerDoctor } from './container-doctor.js'
import { runStateCommand } from './store/state-archive.js'
import { runUpdateCommand } from './update-cli.js'
import { checkToolchain } from './env/toolchain.js'
import { renderHostConfig } from './hostconfig.js'
import { createUnifiedStores } from './runtime.js'
import { describeRegistry, findIrreversibleAction, IRREVERSIBLE_ACTIONS } from './irreversible/registry.js'
import { ConsentStore, parseConsentDuration } from './store/consents.js'
import { OobApprovalStore, oobApprovalsFileFor } from './irreversible/oob-approvals.js'
import { EventStore } from './store/events.js'
import { TokenStore } from './store/tokens.js'
import { WebhookError, WebhookService } from './store/webhooks.js'
import { describeMigrationReport, migrateAgentHome } from './store/schema.js'
import { resolveMcpProfileSelection, sanitizeAgentLabel, sanitizeSessionId } from './tools/env.js'
import { startUi } from './ui/server.js'
import { runPaidConsentCommand } from './paid/cli.js'
import { runSetupCommand, SETUP_HOSTS } from './setup-installer.js'
import { installStderrRedaction } from './lib/redact.js'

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

function cliFlag(args: string[], ...names: string[]): string | undefined {
  for (const name of names) {
    const idx = args.indexOf(`--${name}`)
    if (idx >= 0 && args[idx + 1] && !args[idx + 1]!.startsWith('--')) return args[idx + 1]
    const inline = args.find((arg) => arg.startsWith(`--${name}=`))
    if (inline) return inline.slice(name.length + 3)
  }
  return undefined
}

async function runEventsCommand(args: string[]): Promise<number> {
  const subcommand = (args[0] ?? '').toLowerCase()
  if (subcommand !== 'deliveries' && subcommand !== 'list-deliveries') {
    process.stderr.write(
      `Usage: events deliveries [--subscriptionId <id>] [--outcome <outcome|delivered|failed>] [--limit <n>] [--cursor <cursor>]\n`,
    )
    return 1
  }
  const subscriptionId = cliFlag(args, 'subscriptionId', 'subscription-id', 'subscription')
  const outcome = cliFlag(args, 'outcome', 'result')
  const cursor = cliFlag(args, 'cursor')
  const limitRaw = cliFlag(args, 'limit')
  const limit = limitRaw === undefined ? undefined : Number.parseInt(limitRaw, 10)
  if (limitRaw !== undefined && (!Number.isFinite(limit) || (limit as number) < 1 || (limit as number) > 100)) {
    process.stderr.write('--limit must be an integer from 1 to 100.\n')
    return 1
  }
  const events = new EventStore(join(config.home, 'events'))
  await events.init()
  const webhooks = new WebhookService(events, new TokenStore(join(config.home, 'tokens.json')))
  try {
    const page = await webhooks.listDeliveries({
      access: { operator: true },
      ...(subscriptionId ? { subscriptionId } : {}),
      ...(outcome ? { outcome } : {}),
      ...(cursor ? { cursor } : {}),
      ...(limit !== undefined ? { limit } : {}),
    })
    process.stdout.write(`${JSON.stringify({ resultType: 'complete', ...page }, null, 2)}\n`)
    return 0
  } catch (error) {
    if (error instanceof WebhookError) {
      process.stderr.write(`${error.message}\n`)
      return 1
    }
    throw error
  }
}

async function runConsentCommand(args: string[]): Promise<number> {
  const sub = (readFlagValue(args, '--consent') ?? 'list').trim().toLowerCase()
  const store = new ConsentStore(config.consentsFile)
  await store.init()
  const eventStoreForApprovals = new EventStore(join(config.home, 'events'))
  const oobStore = new OobApprovalStore(oobApprovalsFileFor(config.consentsFile), {
    onEvent: async (event) => {
      await eventStoreForApprovals.record(event).catch(() => undefined)
    },
  })

  if (sub === 'list') {
    const action = readFlagValue(args, '--action')
    const registry = action ? IRREVERSIBLE_ACTIONS.filter((item) => item.id === action) : IRREVERSIBLE_ACTIONS
    const listed = await store.list({
      action,
      includeInactive: args.includes('--all'),
    })
    process.stdout.write(
      `${JSON.stringify(
        {
          registry: describeRegistry(registry),
          consents: listed.consents,
          approvals: await oobStore.list({ includeInactive: args.includes('--all') }),
          skippedLines: listed.skippedLines,
          file: listed.file,
        },
        null,
        2,
      )}\n`,
    )
    return 0
  }

  if (sub === 'grant') {
    const actionId = readFlagValue(args, '--action')
    if (!actionId) {
      process.stderr.write(`Pass --action <id>. Known actions: ${IRREVERSIBLE_ACTIONS.map((a) => a.id).join(', ')}\n`)
      return 1
    }
    const definition = findIrreversibleAction(actionId)
    if (!definition || !definition.requiresConsent) {
      process.stderr.write(`Action \"${actionId}\" needs no consent or does not exist.\n`)
      return 1
    }
    const ttlRaw = readFlagValue(args, '--ttl')
    const ttlMs = ttlRaw ? parseConsentDuration(ttlRaw) : definition.consentTtlMs
    if (ttlMs === null || ttlMs === undefined) {
      process.stderr.write(`Cannot read --ttl \"${ttlRaw}\". Use 30s, 15m, 2h or 1d.\n`)
      return 1
    }
    const record = await store.grant({
      action: actionId,
      grantedBy: readFlagValue(args, '--by') ?? 'operator',
      ttlMs,
      paramsHash: readFlagValue(args, '--params') ?? null,
      note: readFlagValue(args, '--note') ?? null,
    })
    const decision = await store.check({
      action: actionId,
      fourEyes: definition.fourEyes,
    })
    process.stdout.write(
      `${JSON.stringify(
        {
          granted: record,
          satisfied: decision.ok,
          reason: decision.reason ?? null,
          fourEyes: definition.fourEyes,
          fourEyesHint:
            !decision.ok && decision.reason === 'second_eye_required'
              ? 'This action needs a second approval from another operator: repeat the grant with a different --by.'
              : null,
        },
        null,
        2,
      )}\n`,
    )
    return 0
  }

  if (sub === 'approve' || sub === 'reject') {
    const id = readFlagValue(args, '--id')
    if (!id) {
      process.stderr.write('Pass --id <oob_...>. Use --consent list --all to read the ids.\n')
      return 1
    }
    const result = await oobStore.decide(
      id,
      sub === 'approve' ? 'approved' : 'rejected',
      readFlagValue(args, '--by') ?? 'operator',
      readFlagValue(args, '--note') ?? null,
    )
    if (!result.ok) {
      process.stderr.write(
        result.reason === 'not_found'
          ? `Approval request ${id} does not exist.\n`
          : result.reason === 'expired'
            ? `Approval request ${id} expired and cannot be decided.\n`
            : `Approval request ${id} is no longer pending (current state: ${result.record?.status ?? 'unknown'}).\n`,
      )
      return 1
    }
    process.stdout.write(`${JSON.stringify({ decided: result.record }, null, 2)}\n`)
    return 0
  }

  if (sub === 'revoke') {
    const id = readFlagValue(args, '--id')
    if (!id) {
      process.stderr.write('Pass --id <cns_...>. Use --consent list to read the ids.\n')
      return 1
    }
    try {
      const revoked = await store.revoke({
        id,
        revokedBy: readFlagValue(args, '--by') ?? 'operator',
        note: readFlagValue(args, '--note') ?? null,
      })
      process.stdout.write(`${JSON.stringify({ revoked }, null, 2)}\n`)
      return 0
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
      return 1
    }
  }

  process.stderr.write(`Unknown --consent command \"${sub}\". Use list, grant, approve, reject or revoke.\n`)
  return 1
}

export async function serveMcp(options?: ServeMcpOptions): Promise<void> {
  installStderrRedaction()
  const stores = await createUnifiedStores(config)
  const resolved = resolveMcpProfileSelection({
    profile: options?.profile ?? process.env.AGENT_ENV_PROFILE ?? null,
    groups: options?.groups ?? process.env.AGENT_ENV_GROUPS ?? null,
  })
  const safeSessionId = sanitizeSessionId(options?.sessionId ?? process.env.AGENT_ENV_SESSION ?? null) ?? undefined
  const safeAgent = sanitizeAgentLabel(options?.agent ?? process.env.AGENT_ENV_AGENT_LABEL ?? null) ?? undefined

  const { server } = (await import('./runtime.js')).buildMcpServerInstance(stores, {
    guardianOperator: true,
    enforcePolicyGates: true,
    allowedGroups: resolved.groups,
    allowedExtraTools: resolved.allowedExtraTools,
    excludedTools: resolved.excludedTools,
    // A profile without the right to write cannot run an irreversible action,
    // even with a consent. The environment can only narrow this, never widen it.
    accessMode: resolved.accessMode === 'read' ? 'read' : stores.config.accessMode,
    sessionId: safeSessionId,
    agent: safeAgent,
    profile: resolved.profileId,
  })
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

async function main(): Promise<void> {
  installStderrRedaction()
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
        `  npx tsx agent-env-mcp-server/src/index.ts --consent list [--action <id>] [--all]   Irreversible actions and live consents\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --consent grant --action <id> [--ttl 30m] [--by <name>] [--note <text>] [--params <hash>]\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --consent revoke --id <cns_...> [--by <name>]\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --consent approve|reject --id <oob_...> [--by <name>] [--note <text>]   Out-of-band approval requests\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --paid-consent list [--tool <name>] [--all]   Paid-call metadata and one-time consents\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --paid-consent pending   Show unsettled paid calls\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --paid-consent reconcile --reservation <id> --outcome charged|not-charged --confirmed-stopped\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --paid-consent grant --tool <name> --amount <n> --currency <CUR> --params <fingerprint> --caller <id> [--ttl 10m] [--by <name>]\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts --config <host> [--profile <id>] [--session <id>]\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts doctor [url] [--json]     First-run diagnostics\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts config <host> [--remote|--oauth] [--auth oauth|token|client-credentials] [--oauth-client-id <id>] [--oauth-scopes <scopes>] [--profile <id>] [--token-env <VAR>]\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts setup [--host <id>] [--dry-run|--apply] [--scope project|user] [--url https://...] [--profile gateway] [--auth oauth|token|client-credentials] [--oauth-client-id <id>] [--oauth-scopes <scopes>] [--config <path>] [--json] [--print]\n` +
        `      Hosts: ${SETUP_HOSTS.join(', ')}\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts state export <file> [--with-secrets]\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts state import <file> [--force]\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts state verify <file>\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts state restore <backupDir|archiveFile> [--dry-run]\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts update --status [--json]|--rollback|--watch   Auto-update status, rollback or watchdog\n` +
        `  npx tsx agent-env-mcp-server/src/index.ts events deliveries [--subscriptionId <id>] [--outcome <outcome|delivered|failed>] [--limit <n>] [--cursor <cursor>]\n`,
    )
    return
  }

  if (args[0] === 'setup') {
    process.exitCode = await runSetupCommand(args.slice(1))
    return
  }

  if (args[0] === 'doctor') {
    const rest = args.slice(1)
    const flag = (name: string): string | undefined => {
      const idx = rest.indexOf(name)
      if (idx >= 0 && rest[idx + 1] && !rest[idx + 1]!.startsWith('--')) return rest[idx + 1]
      const inline = rest.find((arg) => arg.startsWith(`${name}=`))
      return inline ? inline.slice(name.length + 1) : undefined
    }
    const consumed = new Set<string>()
    for (const name of ['--url', '--host', '--config', '--path']) {
      const idx = rest.indexOf(name)
      if (idx >= 0 && rest[idx + 1]) consumed.add(rest[idx + 1]!)
    }
    const positional = rest.find((arg) => !arg.startsWith('--') && !consumed.has(arg))
    const url = flag('--url') ?? positional ?? undefined
    if (rest.includes('--container')) {
      const report = await runContainerDoctor({ url })
      process.stdout.write(args.includes('--json') ? formatContainerDoctorJson(report) : formatContainerDoctorReport(report))
      process.exitCode = report.exitCode
      return
    }
    const host = flag('--host')
    const configPath = flag('--config') ?? flag('--path')
    const report = await runDoctor({
      url,
      ...(host ? { host } : {}),
      ...(configPath ? { configPath } : {}),
    })
    process.stdout.write(args.includes('--json') ? formatDoctorJson(report) : formatDoctorReport(report))
    process.exitCode = report.exitCode
    return
  }

  if (args[0] === 'state') {
    process.exitCode = await runStateCommand(args.slice(1), config.home)
    return
  }

  if (args[0] === 'update') {
    process.exitCode = await runUpdateCommand(args.slice(1), { home: config.home })
    return
  }

  if (args[0] === 'events') {
    process.exitCode = await runEventsCommand(args.slice(1))
    return
  }

  if (args[0] === 'config') {
    const started = Date.now()
    const rest = args.slice(1)
    const flag = (name: string): string | undefined => {
      const idx = rest.indexOf(name)
      if (idx >= 0 && rest[idx + 1] && !rest[idx + 1]!.startsWith('--')) return rest[idx + 1]
      const inline = rest.find((arg) => arg.startsWith(`${name}=`))
      return inline ? inline.slice(name.length + 1) : undefined
    }
    if (rest.some((item) => /^--(?:token|header|oauth-client-secret|client-secret|secret|password|api-key|authorization)(?:=|$)/.test(item))) {
      process.stderr.write('Passing a token or client secret is not supported; keep the secret in the host keychain and use --oauth-client-id for the public client id.\n')
      process.exitCode = 1
      return
    }
    const consumed = new Set<string>()
    for (const name of ['--profile', '--url', '--token-env', '--env-token', '--auth', '--oauth-client-id', '--oauth-scopes']) {
      const idx = rest.indexOf(name)
      if (idx >= 0 && rest[idx + 1]) consumed.add(rest[idx + 1]!)
    }
    const host = rest.find((arg) => !arg.startsWith('--') && !consumed.has(arg)) ?? ''
    const profile = flag('--profile')
    if (profile && !(CONFIG_PROFILES as readonly string[]).includes(profile.trim().toLowerCase())) {
      process.stdout.write(`Unknown profile "${profile}". Valid profiles: ${CONFIG_PROFILES.join(', ')}\n`)
      process.exitCode = 1
      return
    }
    const authRaw = (flag('--auth') ?? (rest.includes('--headless') ? 'client-credentials' : 'oauth')).trim().toLowerCase()
    if (authRaw !== 'oauth' && authRaw !== 'client-credentials' && authRaw !== 'token') {
      process.stdout.write(`Invalid auth "${authRaw}". Use --auth oauth, --auth token (hermes only) or --auth client-credentials.\n`)
      process.exitCode = 1
      return
    }
    if (authRaw === 'token' && !['hermes', 'hermes-agent'].includes(host.trim().toLowerCase())) {
      process.stdout.write('--auth token is only supported for config hermes; use --token-env <VAR> for other hosts to write an environment reference.\n')
      process.exitCode = 1
      return
    }
    const scopesRaw = flag('--oauth-scopes')
    const oauthScopes = scopesRaw === undefined ? ['mcp:call'] : [...new Set(scopesRaw.trim().split(/\s+/).filter(Boolean))]
    const options: ConfigSnippetOptions = {
      remote: rest.includes('--remote') || rest.includes('--oauth') || rest.includes('--remote-oauth'),
      ...(profile ? { profile } : {}),
      ...(flag('--token-env') || flag('--env-token') ? { tokenEnv: flag('--token-env') ?? flag('--env-token') } : {}),
      ...(flag('--url') ? { url: flag('--url') } : {}),
      ...(authRaw === 'client-credentials' ? { auth: 'client-credentials' as const } : {}),
      ...(authRaw === 'token' ? { auth: 'token' as const } : {}),
      ...(flag('--oauth-client-id') ? { oauthClientId: flag('--oauth-client-id') } : {}),
      ...(authRaw === 'client-credentials' ? { oauthScopes } : {}),
    }
    const snippet = host ? renderConfigSnippet(host, fileURLToPath(import.meta.url), options) : null
    if (!snippet) {
      process.stdout.write(`${host ? `Unknown host "${host}". ` : ''}${hostListText()}\n`)
      process.exitCode = 1
      return
    }
    process.stdout.write(snippet)
    process.stderr.write(`config ${host} rendered in ${Date.now() - started} ms\n`)
    return
  }

  if (args.includes('--consent')) {
    process.exitCode = await runConsentCommand(args)
    return
  }

  if (args.includes('--paid-consent')) {
    process.exitCode = await runPaidConsentCommand(args, config)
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

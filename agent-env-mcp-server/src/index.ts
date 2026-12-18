#!/usr/bin/env node
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

import { AppsManager } from './apps/manager.js'
import { config } from './config.js'
import { CONFIG_PROFILES, hostListText, renderConfigSnippet, type ConfigSnippetOptions } from './config-snippets.js'
import { formatDoctorJson, formatDoctorReport, runDoctor } from './doctor.js'
import { runStateCommand } from './store/state-archive.js'
import { runSupportCommand } from './support.js'
import { runUpgradeCommand } from './upgrade.js'
import { migrateAgentHome } from './store/schema.js'
import { CloudflareDns } from './dns/cloudflare.js'
import { checkToolchain } from './env/toolchain.js'
import { HOSTS, renderHostConfig } from './hostconfig.js'
import { runSetupCommand, SETUP_HOSTS } from './setup-installer.js'
import { engineInfo } from './lib/docker.js'
import { ensureDir } from './lib/fsx.js'
import { installOutboundRedaction } from './lib/outbound.js'
import { installStderrRedaction } from './lib/redact.js'
import { installToolTracing } from './lib/tracing.js'
import { MANUAL_SUMMARY } from './manual.js'
import { CloudflarePages } from './pages/cloudflare.js'
import { ProcessManager } from './proc/manager.js'
import { registerPrompts } from './prompts.js'
import { registerResources } from './resources.js'
import { AppStore } from './store/apps.js'
import { HandoverStore } from './store/handovers.js'
import { PagesStore } from './store/pages.js'
import { InboxStore } from './store/inbox.js'
import { MemoryStore } from './store/memory.js'
import { SkillStore } from './store/skills.js'
import { SecretStore } from './store/secrets.js'
import { SourceStore, defaultSources } from './store/sources.js'
import { TaskStore } from './store/tasks.js'
import { SCOPES, TokenStore, type Scope } from './store/tokens.js'
import { TraceStore } from './store/traces.js'
import { registerAiTools } from './tools/ai.js'
import { registerAssistTools } from './tools/assist.js'
import { registerAppTools } from './tools/apps.js'
import { registerBrowserTools } from './tools/browser.js'
import { registerDnsTools } from './tools/dns.js'
import { registerPagesTools } from './tools/pages.js'
import { registerEnvTools } from './tools/env.js'
import { registerInboxTools } from './tools/inbox.js'
import * as gitToolkit from './tools/git.js'
import { registerHandoverTools } from './tools/handovers.js'
import { registerMemoryTools } from './tools/memory.js'
import { registerProcessTools } from './tools/processes.js'
import { registerSandboxTools } from './tools/sandbox.js'
import { registerSkillTools } from './tools/skills.js'
import { registerHttpTools } from './tools/http.js'
import { registerSecretTools } from './tools/secrets.js'
import { registerSourceTools } from './tools/sources.js'
import { registerTaskTools } from './tools/tasks.js'
import { newSessionId, registerTraceTools } from './tools/telemetry.js'
import { registerTokenTools } from './tools/tokens.js'
import { registerWebTools } from './tools/web.js'
import { registerWorkspaceTools } from './tools/workspace.js'
import { startUi } from './ui/server.js'
import { installToolFilter } from './lib/tool-filter.js'
import { resolveToolSelection, unknownGroupsMessage } from './tools/selection.js'

// A closed pipe (`agent-env-mcp --help | head`) must end the command quietly
// instead of crashing with an unhandled EPIPE on stdout.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') process.exit(0)
    throw error
  })
}

const HELP = `agent-env ${config.version} - an MCP environment for an AI agent

Usage:
  agent-env-mcp                     start the MCP server on stdio (how hosts run it)
  agent-env-mcp --ui                start the dashboard (tokens, traces, handovers)
                                    --port 4319  --host 127.0.0.1
  agent-env-mcp --check             this machine's browser, Docker and toolchains: what runs,
                                    what is missing, how to fix it (--json for machines)
  agent-env-mcp --print-config      print the resolved roots and limits, then exit
  agent-env-mcp doctor [url] [--json] first-run diagnostics: Node, AGENT_ENV_HOME, state
                                    files, schema versions and migration, read-only mode,
                                    port, token, /mcp and tools/list
  agent-env-mcp state export <file> [--with-secrets]   one archive with checksum and versions
  agent-env-mcp state import <file> [--force]          restore an archive (backup on overwrite)
  agent-env-mcp state verify <file>                    check checksum and schema versions
  agent-env-mcp state restore <backupDir|file> [--dry-run]  restore from a state-backup-* folder or archive (backup first)
  agent-env-mcp upgrade [--check|--dry-run]           back up state, install the latest version, run doctor
                                    and roll back on failure
  agent-env-mcp support [--out <file>] [--yes]        local support tar.gz for a problem report
  agent-env-mcp config <host>       ready host snippet (JSON/TOML) for claude-desktop,
                                    claude-code, cursor, vscode, zed, continue, gemini-cli
  agent-env-mcp setup [--host <id>]   detect a host, plan/apply the remote OAuth entry (dry-run by default)
                                    hosts: ${SETUP_HOSTS.join(', ')}
  agent-env-mcp config <host> [--remote|--oauth] [--auth oauth|token|client-credentials] [--oauth-client-id <id>] [--oauth-scopes <scopes>] [--profile <id>]   host snippet
  agent-env-mcp --print-host-config print a ready-to-paste host registration
                                    add a host: claude-code, claude-desktop, cursor,
                                    vscode, json, all (default all)
  agent-env-mcp --token-create LABEL
                                    mint an agent token for the dashboard API
                                    --scopes traces:read,traces:write  --expires-days 30
                                    --role admin for an admin token
  agent-env-mcp --token-list        list tokens (never the secret)
  agent-env-mcp --token-revoke ID   disable a token now
  agent-env-mcp --help              this text
  agent-env-mcp --version           the version

Hosting: app_deploy builds a Dockerfile or runs an image or compose file, publishes
         a port and returns the URL; app_list, app_logs, app_control, app_remove
         manage it. Needs Docker; AGENT_ENV_DOCKER picks the CLI.

Pages:   pages_deploy uploads a built static folder to Cloudflare Pages and returns
         https://<project>.pages.dev; pages_list reads every project on the account
         and pages_remove deletes one. Needs a Cloudflare API token with Pages: Edit
         (AGENT_ENV_CLOUDFLARE_TOKEN or the secret cloudflare-api-token) and the
         account id (AGENT_ENV_CLOUDFLARE_ACCOUNT_ID or cloudflare-account-id).

DNS:     dns_zones lists the zones on the account; dns_records reads a zone's
         records; dns_record_create adds one (the CNAME a Pages custom domain
         needs), dns_record_update changes an existing one with confirm: true
         and dns_record_delete removes one with confirm: true. The same token
         is used, with the Zone: Read and DNS: Edit permissions.

Browser: browser_open loads a page in a headless Chromium-family browser and
         returns its rendered text, links and status; browser_screenshot writes a
         PNG. AGENT_ENV_BROWSER picks the executable (auto-detected otherwise).
         env_check (and --check) reports every tool this machine can run.

Web:     web_fetch reads any http(s) page as text - title, text and links - with
         no browser and no install. Use browser_open for pages that need
         JavaScript; web_fetch is the cheap default for docs and APIs.

Git:     git_status, git_diff, git_log and git_branch read the repository that
         AGENT_ENV_WORKSPACE_DIR lives in: branch, ahead/behind, staged and
         unstaged paths, a capped diff, the commit history and the branches.
         Read-only: commit, reset, checkout and push stay in sandbox_exec.

Processes: proc_start runs a program in the background with argv and no shell,
         proc_list shows state, pid and uptime, proc_logs reads stdout/stderr
         from an offset, and proc_stop sends SIGTERM then SIGKILL. The registry
         is memory only: stopping the server stops the processes.

Tasks:   task_add, task_update, task_list and task_remove keep one shared plan
         that survives the context window; task_claim takes one with a lease
         (renew by claiming again, task_release gives it back) so two agents do
         not work on the same task; the console shows the plan in its Tasks tab.

Inbox:   agent_inbox sends a short message to another agent label, lists the
         caller's own mailbox (status unread/read/all) and marks one read. Each
         label reads only its own mail; the inbox file survives restarts.

Secrets: secret_set, secret_list and secret_remove keep API keys encrypted in
         $AGENT_ENV_HOME/secrets.json (AES-256-GCM; the key comes from
         AGENT_ENV_SECRET_KEY or from a generated secrets.json.key beside it).
         http_request sends a request with {{secret:name}} placeholders resolved
         in-process; a stored value is replaced with «redacted:name» in every
         tool result, trace line, server log and API response.

AI:      ai_providers lists what is configured (openai, anthropic, google, ollama and
         any openai-compatible gateway) and ai_models the models per provider; ai_chat
         asks one, with stream: true for progress and a base_url override per call;
         ai_embeddings embeds text where the family offers it (Anthropic does not).
         Keys come from AGENT_ENV_*_API_KEY, the provider's usual variable or the
         encrypted store; AGENT_ENV_AI_PROVIDER sets the default provider.

Environment:
  AGENT_ENV_HOME                  root for everything this server owns (default ./.agent-env)
  AGENT_ENV_MEMORY_DIR            memory notes (default $AGENT_ENV_HOME/memory)
  AGENT_ENV_SKILLS_DIR            skills (default $AGENT_ENV_HOME/skills)
  AGENT_ENV_SANDBOX_DIR           command sandbox (default $AGENT_ENV_HOME/sandbox)
  AGENT_ENV_TRACES_DIR            trace log (default $AGENT_ENV_HOME/traces)
  AGENT_ENV_HANDOVERS_DIR         session handovers (default $AGENT_ENV_HOME/handovers)
  AGENT_ENV_TASKS_FILE            the shared task plan (default $AGENT_ENV_HOME/tasks.json)
  AGENT_ENV_INBOX_FILE            messages between agent labels (default $AGENT_ENV_HOME/inbox.json)
  AGENT_ENV_SECRETS_FILE          encrypted secrets (default $AGENT_ENV_HOME/secrets.json)
  AGENT_ENV_SECRET_KEY            key material for the secret store; unset means
                                  a generated secrets.json.key (mode 0600)
  AGENT_ENV_TOKENS_FILE           token store (default $AGENT_ENV_HOME/tokens.json)
  AGENT_ENV_TRACE_RETENTION       trace events kept (default 5000)
  AGENT_ENV_WORKSPACE_DIR         project the fs_* tools work on (default: current directory)
  AGENT_ENV_AGENT_LABEL           label written into every trace (default local)
  AGENT_ENV_SHELL                 shell for sandbox_exec (default bash, powershell on Windows)
  AGENT_ENV_COMMAND_TIMEOUT_MS    default command timeout, 1000-300000 (default 30000)
  AGENT_ENV_MAX_OUTPUT_CHARS      output cap returned by tools (default 20000)
  AGENT_ENV_MAX_PROCESSES         long-running processes kept alive at once (default 8)
  AGENT_ENV_PROCESS_LOG_CHARS     stdout+stderr kept per process (default 200000)
  AGENT_ENV_ALLOW_UNSAFE_COMMANDS 1 to lift the destructive-command guard
  AGENT_ENV_UI_HOST               dashboard bind address (default 127.0.0.1)
  AGENT_ENV_UI_PORT               dashboard port (default 4319, 0 picks a free one)
  AGENT_ENV_UI_TOKEN              fixed dashboard admin token (for CI; unset locally)
  AGENT_ENV_DOCKER                docker CLI to use (default docker; "sudo docker", podman)
  AGENT_ENV_APPS_FILE             registry of hosted apps (default $AGENT_ENV_HOME/apps.json)
  AGENT_ENV_APPS_DIR              env files written for apps (default $AGENT_ENV_HOME/apps)
  AGENT_ENV_DOCKER_TIMEOUT_MS     build/pull timeout, 5000-900000 (default 120000)
  AGENT_ENV_PUBLIC_HOST           hostname in the URL of an app bound to 0.0.0.0 (default localhost)
  AGENT_ENV_CLOUDFLARE_TOKEN      API token for pages_* and dns_* (Pages: Edit; Zone: Read
                                  and DNS: Edit for dns_*); unset means the secret
                                  "cloudflare-api-token"
  AGENT_ENV_CLOUDFLARE_ACCOUNT_ID Cloudflare account id for pages_*; unset means the
                                  secret "cloudflare-account-id"
  AGENT_ENV_CLOUDFLARE_API        Cloudflare API base (default https://api.cloudflare.com/client/v4)
  AGENT_ENV_PAGES_FILE            registry of Pages projects deployed here (default $AGENT_ENV_HOME/pages.json)
  AGENT_ENV_PAGES_TIMEOUT_MS      timeout for one Cloudflare call, 5000-600000 (default 120000)
  AGENT_ENV_PAGES_MAX_FILES       most files one pages_deploy reads, 1-20000 (default 2000)
  AGENT_ENV_BROWSER               browser CLI for browser_* (default: auto-detect chromium/chrome/edge/brave)
  AGENT_ENV_BROWSER_DIR           default screenshot folder (default $AGENT_ENV_HOME/browser)
  AGENT_ENV_BROWSER_TIMEOUT_MS    page render timeout, 5000-120000 (default 30000)
  AGENT_ENV_REQUIRED_TOOLS        comma list that must exist for env_check/--check to be ok (default node)
  AGENT_ENV_SOURCES_FILE          source registry (default $AGENT_ENV_HOME/sources.json)
  AGENT_ENV_SOURCES_CACHE_DIR     cached remote catalogs (default $AGENT_ENV_HOME/sources)
  AGENT_ENV_GITHUB_API            GitHub API base (default https://api.github.com)
  AGENT_ENV_GITHUB_RAW            GitHub raw base (default https://raw.githubusercontent.com)
  AGENT_ENV_GITHUB_TOKEN          raises the GitHub API limit from 60 to 5000 requests an hour
  AGENT_ENV_SKILLS_SH_API         skills.sh search base (default https://skills.sh/api)
  AGENT_ENV_MCP_REGISTRY          MCP registry base (default https://registry.modelcontextprotocol.io)
  AGENT_ENV_FETCH_TIMEOUT_MS      timeout for one catalog or web_fetch request, 2000-120000 (default 30000)
  AGENT_ENV_WEB_MAX_BYTES         bytes web_fetch reads from one page, 10000-20000000 (default 2000000)
  AGENT_ENV_SOURCE_MAX_SKILLS     skills listed per source, 1-2000 (default 200)
  AGENT_ENV_SOURCE_MAX_FILES      extra files imported per skill, 0-200 (default 20)

Tools: memory_* (7), skill_* (4), fs_* (6), git_* (4), sandbox_* (3), proc_* (4),
       trace_* (4), handover_* (3), token_* (3), app_* (5), pages_* (8), dns_* (5),
       browser_* (2), source_* (3), task_* (6), secret_* (3), ai_* (4), skill_browse,
       agent_inbox, ai_summarize, diff_review, commit_message, explain_error,
       changelog_draft,
       skill_import, skill_sync, tool_search, web_fetch, http_request,
       env_overview, env_check.
       88 in total.
Resources: agentenv://manual, agentenv://memory/{key}, agentenv://skills/{name}.
Prompts: briefing.

Hosts: run --print-host-config to get the exact snippet for ${HOSTS.join(', ')}.
Docs: see docs/ in the package (getting started, configuration, dashboard, tools, security).
`

interface ParsedArgs {
  flags: Map<string, string>
  positionals: string[]
}

const VALUE_FLAGS = new Set(['port', 'host', 'scopes', 'role', 'expires-days', 'print-host-config', 'token-create', 'token-revoke', 'config'])

function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Map<string, string>()
  const positionals: string[] = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    if (!arg.startsWith('--')) {
      positionals.push(arg)
      continue
    }
    const body = arg.slice(2)
    const eq = body.indexOf('=')
    if (eq !== -1) {
      flags.set(body.slice(0, eq), body.slice(eq + 1))
      continue
    }
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith('--') && VALUE_FLAGS.has(body)) {
      flags.set(body, next)
      index += 1
      continue
    }
    flags.set(body, 'true')
  }
  return { flags, positionals }
}

function out(text: string): void {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`)
}

function openStores() {
  const memory = new MemoryStore(config.memoryDir)
  const skills = new SkillStore(config.skillsDir)
  const handovers = new HandoverStore(config.handoversDir)
  const traces = new TraceStore(config.tracesDir, config.traceRetention)
  const tokens = new TokenStore(config.tokensFile)
  const appStore = new AppStore(config.appsFile)
  const apps = new AppsManager(config, appStore)
  const sources = new SourceStore(config.sourcesFile, config.sourcesCacheDir, defaultSources(config))
  const tasks = new TaskStore(config.tasksFile)
  const inbox = new InboxStore(config.inboxFile)
  const secrets = new SecretStore(config.secretsFile, config.secretKey)
  const pages = new CloudflarePages(config, new PagesStore(config.pagesFile), secrets)
  const dns = new CloudflareDns(config, secrets)
  return { memory, skills, handovers, traces, tokens, appStore, apps, sources, tasks, inbox, secrets, pages, dns }
}

async function prepareHome(): Promise<void> {
  await Promise.all([
    ensureDir(config.home),
    ensureDir(config.memoryDir),
    ensureDir(config.skillsDir),
    ensureDir(config.sandboxDir),
    ensureDir(config.tracesDir),
    ensureDir(config.handoversDir),
    ensureDir(config.appsDir),
    ensureDir(config.browserDir),
    ensureDir(config.sourcesCacheDir),
  ])
}

function parseIntFlag(value: string | undefined, fallback: number, min: number, max: number): number {
  if (!value) return fallback
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function parseScopes(value: string | undefined): Scope[] | undefined {
  if (!value) return undefined
  const scopes = value
    .split(',')
    .map((scope) => scope.trim())
    .filter(Boolean)
  const unknown = scopes.filter((scope) => !(SCOPES as readonly string[]).includes(scope))
  if (unknown.length > 0) throw new Error(`Unknown scope(s): ${unknown.join(', ')}. Valid: ${SCOPES.join(', ')}.`)
  return scopes as Scope[]
}

async function runUi(flags: Map<string, string>): Promise<void> {
  await prepareHome()
  const stores = openStores()
  await Promise.all([
    stores.memory.init(),
    stores.skills.init(),
    stores.handovers.init(),
    stores.traces.init(),
    stores.tokens.init(),
    stores.appStore.init(),
    stores.sources.init(),
    stores.tasks.init(),
    stores.inbox.init(),
    stores.pages.init(),
    stores.secrets.init(),
  ])

  const port = parseIntFlag(flags.get('port'), config.uiPort, 0, 65_535)
  const host = flags.get('host') && flags.get('host') !== 'true' ? flags.get('host')! : config.uiHost
  const bootstrap = config.uiToken ? null : await stores.tokens.ensureAdmin()

  const ui = await startUi({ config, ...stores }, { host, port })
  const admin = config.uiToken ? 'AGENT_ENV_UI_TOKEN' : bootstrap ? 'created now, shown once below' : 'already stored (create one with --role admin if lost)'

  out(`agent-env console ${config.version}`)
  out(`  url        ${ui.url}`)
  out(`  roots      memory=${config.memoryDir}`)
  out(`             traces=${config.tracesDir}`)
  out(`             handovers=${config.handoversDir}`)
  out(`  admin      ${admin}`)
  if (bootstrap) {
    out(`  token      ${bootstrap.token}`)
    out('             paste it into the page. It is stored hashed, so copy it now.')
  }
  out(`  agents     agent-env-mcp --token-create "my-agent"`)
  out(`  stop       Ctrl+C`)

  const shutdown = async () => {
    out('agent-env console stopping')
    await ui.close()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
}

async function runTokenCommand(command: 'token-create' | 'token-list' | 'token-revoke', flags: Map<string, string>): Promise<number> {
  await prepareHome()
  const { tokens } = openStores()
  await tokens.init()

  if (command === 'token-create') {
    const label = flags.get('token-create')
    if (!label || label === 'true') {
      out('Usage: agent-env-mcp --token-create "label" [--scopes traces:read,traces:write] [--expires-days 30] [--role admin]')
      return 2
    }
    const role = flags.get('role') === 'admin' ? 'admin' : 'agent'
    const { record, token } = await tokens.create({
      label,
      role,
      ...(parseScopes(flags.get('scopes')) ? { scopes: parseScopes(flags.get('scopes')) } : {}),
      ...(flags.has('expires-days') ? { expiresInDays: parseIntFlag(flags.get('expires-days'), 0, 0, 3650) } : {}),
    })
    out('token created — the secret is shown this once')
    out(`  label    ${record.label}`)
    out(`  id       ${record.id}`)
    out(`  role     ${record.role}`)
    out(`  scopes   ${record.scopes.join(', ')}`)
    out(`  expires  ${record.expiresAt ?? 'never'}`)
    out(`  token    ${token}`)
    out('')
    out(`Use it as: Authorization: Bearer <token>`)
    out(`Console:   agent-env-mcp --ui   (${config.uiHost}:${config.uiPort})`)
    return 0
  }

  if (command === 'token-list') {
    const all = await tokens.list()
    if (all.length === 0) {
      out('No tokens yet. Create one with: agent-env-mcp --token-create "my-agent"')
      return 0
    }
    out(`${all.length} token(s):`)
    for (const token of all) {
      const state = token.revokedAt ? 'revoked' : token.expired ? 'expired' : 'active'
      out(`  ${token.id}  ${state.padEnd(7)}  ${token.role.padEnd(5)}  ${token.label.padEnd(24)}  uses=${token.uses}  last=${token.lastUsedAt ?? 'never'}  scopes=${token.scopes.join(',')}`)
    }
    return 0
  }

  const id = flags.get('token-revoke')
  if (!id || id === 'true') {
    out('Usage: agent-env-mcp --token-revoke <id or prefix>')
    return 2
  }
  const revoked = await tokens.revoke(id)
  if (!revoked) {
    out(`No token matching "${id}". Run --token-list to see the ids.`)
    return 1
  }
  out(`revoked ${revoked.id} (${revoked.label}) at ${revoked.revokedAt}`)
  return 0
}

async function runCheck(flags: Map<string, string>): Promise<number> {
  const [toolchain, engine] = await Promise.all([
    checkToolchain({
      browserCommand: config.browserBin,
      browserTimeoutMs: Math.min(config.browserTimeoutMs, 20_000),
      required: config.requiredTools,
    }),
    engineInfo(config.dockerBin, 15_000),
  ])
  const missing = toolchain.tools.filter((tool) => !tool.available)
  const available = toolchain.tools.length - missing.length

  if (flags.has('json')) {
    out(
      JSON.stringify(
        {
          ok: toolchain.ok,
          version: config.version,
          platform: toolchain.platform,
          browser: toolchain.browser,
          docker: engine,
          required: config.requiredTools,
          missing_required: toolchain.missing_required,
          tools: toolchain.tools,
          missing: toolchain.missing,
          install_hints: toolchain.install_hints,
        },
        null,
        2,
      ),
    )
    return toolchain.ok ? 0 : 1
  }

  out(`agent-env check ${config.version}`)
  out(`  platform   ${toolchain.platform.os} ${toolchain.platform.arch} · node ${toolchain.platform.node}`)
  out(
    `  browser    ${toolchain.browser.available ? `ready · ${toolchain.browser.version ?? 'version unknown'} · ${toolchain.browser.command}` : 'missing · browser_open and browser_screenshot need a Chromium-family browser'}`,
  )
  out(
    `  docker     ${engine.available ? `ready · server ${engine.serverVersion ?? 'unknown'} · client ${engine.clientVersion ?? 'unknown'}` : `not usable · ${engine.error ?? 'no answer'}`}`,
  )
  out(`  tools      ${available} of ${toolchain.tools.length} available${missing.length > 0 ? ` · missing: ${missing.map((tool) => tool.name).join(', ')}` : ''}`)
  out(`  required   ${config.requiredTools.join(', ')}`)
  if (toolchain.missing_required.length > 0) out(`  MISSING    ${toolchain.missing_required.join(', ')}`)

  const fixes = toolchain.install_hints.filter(
    (entry) => entry.tool === 'browser' || config.requiredTools.includes(entry.tool),
  )
  for (const fix of fixes) out(`  fix        ${fix.tool}: ${fix.hint}`)
  if (!engine.available && engine.hint) out(`  fix        docker: ${engine.hint}`)

  out(`  result     ${toolchain.ok ? 'ok' : 'required tools are missing'}`)
  return toolchain.ok ? 0 : 1
}

async function serveMcp(): Promise<void> {
  await prepareHome()
  await migrateAgentHome(config.home)
  const { memory, skills, handovers, traces, tokens, appStore, apps, sources, tasks, inbox, secrets, pages, dns } = openStores()
  await Promise.all([
    memory.init(),
    skills.init(),
    handovers.init(),
    traces.init(),
    tokens.init(),
    appStore.init(),
    sources.init(),
    tasks.init(),
    inbox.init(),
    pages.init(),
    // Loads the key and feeds the redaction filter before any tool can run.
    secrets.init(),
  ])

  const sessionId = newSessionId()
  const agent = config.agentLabel
  const startedAt = Date.now()
  const processes = new ProcessManager(config)
  // A dev server must not outlive the session that started it, even when the
  // host kills this process without a signal handler running to completion.
  process.once('exit', () => processes.killAllSync())

  const server = new McpServer({ name: config.name, version: config.version }, { instructions: MANUAL_SUMMARY })

  // A narrowed registry is a deliberate choice, so a typo in it must stop the
  // process with the list of real group names instead of starting a server that
  // is missing tools the user believes they asked for.
  const selection = resolveToolSelection(config.toolGroups)
  if (selection.unknown.length > 0) {
    process.stderr.write(unknownGroupsMessage(selection.unknown))
    process.exit(1)
  }
  const narrowed = selection.groups.length > 0
  // Installed before tracing, so a hidden tool costs no tokens and no trace event.
  installToolFilter(server, narrowed ? new Set(selection.tools) : null)

  // Install before registering: every tool call of every session lands in the trace log.
  installToolTracing(server, traces, sessionId, agent, secrets)
  traces.record({
    sessionId,
    agent,
    kind: 'session-start',
    status: 'ok',
    meta: {
      pid: process.pid,
      workspace: config.workspaceDir,
      version: config.version,
      ...(narrowed ? { tools: selection.groups.join(',') } : {}),
    },
  })

  const context = { sessionId, agent }

  registerMemoryTools(server, memory, config, context)
  registerSkillTools(server, skills, config, context)
  registerSourceTools(server, sources, skills, config, context)
  registerTaskTools(server, tasks, traces, context)
  registerInboxTools(server, inbox, traces, context)
  registerSecretTools(server, secrets, traces, context)
  registerHttpTools(server, secrets, config)
  registerWebTools(server, config)
  registerAiTools(server, config, secrets)
  registerAssistTools(server, config, secrets)
  registerWorkspaceTools(server, config)
  registerSandboxTools(server, config)
  gitToolkit.registerGitTools(server, config)
  registerProcessTools(server, processes, config)
  registerTraceTools(server, traces, context, handovers)
  registerHandoverTools(server, handovers, traces, context)
  registerTokenTools(server, tokens, config)
  registerAppTools(server, apps)
  registerPagesTools(server, pages)
  registerDnsTools(server, dns)
  registerBrowserTools(server, config)
  registerEnvTools(server, config, memory, skills, traces, handovers, apps, sources, tasks, secrets)
  registerResources(server, config, memory, skills)
  registerPrompts(server, config, memory, skills, handovers, traces, tasks, secrets)

  const transport = new StdioServerTransport()
  // One door for everything the server answers with: tool results, resource
  // reads, prompts and the metadata of both listings are filtered here, with
  // the registry refreshed before each message.
  installOutboundRedaction(transport, secrets)
  await server.connect(transport)

  // stdout carries the protocol; diagnostics go to stderr.
  process.stderr.write(
    `agent-env ${config.version} ready | session=${sessionId} agent=${agent} workspace=${config.workspaceDir} traces=${config.tracesDir}${
      narrowed ? ` tools=${selection.tools.length} (${selection.groups.join(',')})` : ''
    }\n`,
  )

  const shutdown = async (signal: string) => {
    process.stderr.write(`agent-env stopping (${signal})\n`)
    traces.record({
      sessionId,
      agent,
      kind: 'session-end',
      status: 'ok',
      durationMs: Date.now() - startedAt,
      meta: { signal },
    })
    try {
      await processes.stopAll()
      await traces.waitForPending()
      await server.close()
    } finally {
      process.exit(0)
    }
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

async function runConfigCommand(args: string[]): Promise<number> {
  const started = Date.now()
  const rest = args.filter((arg) => arg !== 'config')
  const flag = (name: string): string | undefined => {
    const idx = rest.indexOf(name)
    if (idx >= 0 && rest[idx + 1] && !rest[idx + 1]!.startsWith('--')) return rest[idx + 1]
    const inline = rest.find((arg) => arg.startsWith(`${name}=`))
    return inline ? inline.slice(name.length + 1) : undefined
  }
  if (rest.some((item) => /^--(?:token|header|oauth-client-secret|client-secret|secret|password|api-key|authorization)(?:=|$)/.test(item))) {
    out('Passing a token or client secret is not supported; keep the secret in the host keychain and use --oauth-client-id for the public client id.')
    return 1
  }
  const consumed = new Set<string>()
  for (const name of ['--profile', '--url', '--token-env', '--env-token', '--auth', '--oauth-client-id', '--oauth-scopes']) {
    const idx = rest.indexOf(name)
    if (idx >= 0 && rest[idx + 1]) consumed.add(rest[idx + 1]!)
  }
  const host = rest.find((arg) => !arg.startsWith('--') && !consumed.has(arg)) ?? ''
  const profile = flag('--profile')
  if (profile && !(CONFIG_PROFILES as readonly string[]).includes(profile.trim().toLowerCase())) {
    out(`Unknown profile "${profile}". Valid profiles: ${CONFIG_PROFILES.join(', ')}`)
    return 1
  }
  const authRaw = (flag('--auth') ?? (rest.includes('--headless') ? 'client-credentials' : 'oauth')).trim().toLowerCase()
  if (authRaw !== 'oauth' && authRaw !== 'client-credentials' && authRaw !== 'token') {
    out(`Invalid auth "${authRaw}". Use --auth oauth, --auth token (hermes only) or --auth client-credentials.`)
    return 1
  }
  if (authRaw === 'token' && !['hermes', 'hermes-agent'].includes(host.trim().toLowerCase())) {
    out('--auth token is only supported for config hermes; use --token-env <VAR> for other hosts to write an environment reference.')
    return 1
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
    if (host) out(`Unknown host "${host}". ${hostListText()}`)
    else out(hostListText())
    return 1
  }
  process.stdout.write(snippet)
  process.stderr.write(`config ${host} rendered in ${Date.now() - started} ms\n`)
  return 0
}

async function runDoctorCommand(args: string[]): Promise<number> {
  const rest = args.filter((arg) => arg !== 'doctor')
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
  const host = flag('--host')
  const configPath = flag('--config') ?? flag('--path')
  const report = await runDoctor({
    url,
    ...(host ? { host } : {}),
    ...(configPath ? { configPath } : {}),
  })
  process.stdout.write(args.includes('--json') ? formatDoctorJson(report) : formatDoctorReport(report))
  return report.exitCode
}

async function bootstrap(): Promise<void> {
  // Everything the server prints from here on is filtered for stored secrets.
  installStderrRedaction()
  const argv = process.argv.slice(2)
  if (argv[0] === 'setup') {
    process.exitCode = await runSetupCommand(argv.slice(1))
    return
  }
  if (argv[0] === 'doctor') {
    process.exitCode = await runDoctorCommand(argv.slice(1))
    return
  }
  if (argv[0] === 'config') {
    process.exitCode = await runConfigCommand(argv.slice(1))
    return
  }
  if (argv[0] === 'state') {
    process.exitCode = await runStateCommand(argv.slice(1), config.home)
    return
  }
  if (argv[0] === 'upgrade') {
    process.exitCode = await runUpgradeCommand(argv.slice(1))
    return
  }
  if (argv[0] === 'support') {
    process.exitCode = await runSupportCommand(argv.slice(1))
    return
  }
  const { flags } = parseArgs(argv)

  if (flags.has('help') || flags.has('h')) {
    process.stdout.write(HELP)
    return
  }
  if (flags.has('version') || flags.has('v')) {
    process.stdout.write(`${config.name} ${config.version}\n`)
    return
  }
  if (flags.has('config')) {
    const host = flags.get('config')
    process.exitCode = await runConfigCommand(host && host !== 'true' ? [host] : [])
    return
  }
  if (flags.has('check') || flags.has('doctor')) {
    process.exitCode = await runCheck(flags)
    return
  }
  if (flags.has('print-config')) {
    // The fixed UI token is a secret; print only whether one is configured.
    process.stdout.write(`${JSON.stringify({ ...config, uiToken: config.uiToken ? '[set]' : '', secretKey: config.secretKey ? '[set]' : '' }, null, 2)}\n`)
    return
  }
  if (flags.has('print-host-config')) {
    const host = flags.get('print-host-config') ?? 'all'
    const entryPoint = fileURLToPath(import.meta.url)
    process.stdout.write(renderHostConfig(host === 'true' ? 'all' : host, entryPoint))
    return
  }
  if (flags.has('ui')) {
    await runUi(flags)
    return
  }
  if (flags.has('token-create')) {
    process.exitCode = await runTokenCommand('token-create', flags)
    return
  }
  if (flags.has('token-list')) {
    process.exitCode = await runTokenCommand('token-list', flags)
    return
  }
  if (flags.has('token-revoke')) {
    process.exitCode = await runTokenCommand('token-revoke', flags)
    return
  }

  await serveMcp()
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(`agent-env failed to start: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
  process.exit(1)
})

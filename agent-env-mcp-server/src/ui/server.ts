import { timingSafeEqual } from 'node:crypto'

import { assistCatalog, assistFiles, runAssistTool } from '../ai/assist-runner.js'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

import type { AppsManager } from '../apps/manager.js'
import type { Config } from '../config.js'
import type { CloudflareDns } from '../dns/cloudflare.js'
import type { CloudflarePages } from '../pages/cloudflare.js'
import { checkToolchain } from '../env/toolchain.js'
import { HttpError as UpstreamHttpError } from '../lib/http.js'
import { redactText, redactTextKeepingFreshToken } from '../lib/redact.js'
import { describeError } from '../lib/result.js'
import { loadCatalog } from '../sources/catalog.js'
import { ImportConflictError, entryFor, importSkillEntry } from '../sources/import.js'
import type { AppStore } from '../store/apps.js'
import type { HandoverStore } from '../store/handovers.js'
import type { MemoryStore } from '../store/memory.js'
import type { SkillStore } from '../store/skills.js'
import { SecretNameError, SecretValueError, type SecretStore } from '../store/secrets.js'
import type { SourceStore } from '../store/sources.js'
import { TASK_STATUSES, leaseView, type Task, type TaskStatus, type TaskStore } from '../store/tasks.js'
import { hasScope, type Scope, type TokenRecord, type TokenStore } from '../store/tokens.js'
import type { TraceStatus, TraceStore } from '../store/traces.js'
import { TOOL_GROUPS } from '../tools/env.js'
import { DASHBOARD_HTML } from './page.js'

export interface UiContext {
  config: Config
  tokens: TokenStore
  traces: TraceStore
  handovers: HandoverStore
  memory: MemoryStore
  skills: SkillStore
  sources: SourceStore
  tasks: TaskStore
  secrets: SecretStore
  appStore: AppStore
  apps: AppsManager
  pages: CloudflarePages
  dns: CloudflareDns
}

export interface UiServer {
  url: string
  port: number
  close: () => Promise<void>
}

const MAX_BODY_BYTES = 1_000_000

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function sendJson(res: ServerResponse, status: number, value: unknown, keepFreshToken = false): void {
  // Last line of defence: no stored secret value leaves through the API, even
  // inside a trace line or a memory note that mentions it. A freshly minted
  // token in the one POST response that returns it must stay usable; every
  // other value in that response is still redacted.
  const serialized = JSON.stringify(value, null, 2)
  const body = keepFreshToken ? redactTextKeepingFreshToken(serialized) : redactText(serialized)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function sendText(res: ServerResponse, status: number, body: string, type: string): void {
  body = redactText(body)
  res.writeHead(status, {
    'content-type': type,
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, `Request body is larger than ${MAX_BODY_BYTES} bytes.`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          reject(new HttpError(400, 'Body must be a JSON object.'))
          return
        }
        resolve(parsed as Record<string, unknown>)
      } catch {
        reject(new HttpError(400, 'Body is not valid JSON.'))
      }
    })
    req.on('error', (error) => reject(new HttpError(400, describeError(error))))
  })
}

function str(body: Record<string, unknown>, key: string, max = 200): string | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new HttpError(400, `"${key}" must be a string.`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new HttpError(400, `"${key}" is longer than ${max} characters.`)
  return trimmed
}

function list(body: Record<string, unknown>, key: string): string[] | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new HttpError(400, `"${key}" must be an array of strings.`)
  }
  return (value as string[]).map((item) => item.trim()).filter(Boolean)
}

function num(body: Record<string, unknown>, key: string): number | undefined {
  const value = body[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new HttpError(400, `"${key}" must be a number.`)
  return value
}

/**
 * A task as the console reads it: the lease carries `active` and `secondsLeft`,
 * so the Tasks tab can show who holds it and how long is left without doing
 * the clock arithmetic against a timestamp the browser clock might disagree with.
 */
function taskView(task: Task): Task & { lease: ReturnType<typeof leaseView> } {
  return { ...task, lease: leaseView(task.lease) }
}

function adminRecord(): TokenRecord {
  return {
    id: 'env-admin',
    label: 'AGENT_ENV_UI_TOKEN',
    role: 'admin',
    scopes: ['admin'],
    prefix: 'env',
    hash: '',
    createdAt: new Date(0).toISOString(),
    expiresAt: null,
    lastUsedAt: null,
    uses: 0,
    revokedAt: null,
  }
}

export async function startUi(context: UiContext, options: { host: string; port: number }): Promise<UiServer> {
  const { config } = context

  async function authenticate(req: IncomingMessage): Promise<TokenRecord | null> {
    const header = req.headers.authorization ?? ''
    if (!header.toLowerCase().startsWith('bearer ')) return null
    const token = header.slice(7).trim()
    if (!token) return null
    if (config.uiToken && sameSecret(token, config.uiToken)) return adminRecord()
    return context.tokens.verify(token)
  }

  function requireScope(record: TokenRecord, scope: Scope): void {
    if (!hasScope(record, scope)) {
      throw new HttpError(403, `This token lacks the "${scope}" scope.`)
    }
  }

  async function overview(): Promise<unknown> {
    // Cached app records only: the live engine probe belongs to /api/apps.
    const [memories, skills, handoverList, tokenList, traceSummary, hostedApps, sourceList, taskCounts, secretNames] = await Promise.all([
      context.memory.list(),
      context.skills.list(),
      context.handovers.list(500),
      context.tokens.list(),
      context.traces.summary(),
      context.appStore.list(),
      context.sources.list(),
      context.tasks.counts(),
      context.secrets.names(),
    ])
    const analysis = await context.traces.analyze({ limit: config.traceRetention }, new Set(handoverList.map((item) => item.sessionId)))
    const latest = handoverList[0]
    return {
      version: config.version,
      agent: config.agentLabel,
      traceRetention: config.traceRetention,
      roots: {
        home: config.home,
        memory: config.memoryDir,
        skills: config.skillsDir,
        traces: config.tracesDir,
        handovers: config.handoversDir,
        tasks: config.tasksFile,
        secrets: config.secretsFile,
        tokens: config.tokensFile,
        sandbox: config.sandboxDir,
        workspace: config.workspaceDir,
      },
      limits: {
        shell: config.shell,
        command_timeout_ms: config.commandTimeoutMs,
        max_output_chars: config.maxOutputChars,
        unsafe_commands_allowed: config.allowUnsafeCommands,
      },
      counts: {
        memory: memories.length,
        skills: skills.length,
        handovers: handoverList.length,
        tokens: tokenList.length,
        activeTokens: tokenList.filter((token) => token.active).length,
        events: traceSummary.events,
        toolCalls: analysis.totals.calls,
        errors: analysis.totals.errors,
        errorRate: analysis.totals.errorRate,
        p50Ms: analysis.totals.p50Ms,
        p95Ms: analysis.totals.p95Ms,
        sessions: analysis.sessions.length,
        activeSessions: analysis.sessions.filter((session) => session.active).length,
        handoverCoverage: analysis.handovers.covered,
        contextTokens: analysis.totals.tokens,
        contextAverageTokens: analysis.totals.averageTokens,
        apps: hostedApps.length,
        runningApps: hostedApps.filter((app) => app.status === 'running').length,
        sources: sourceList.length,
        tasks: taskCounts.total,
        openTasks: taskCounts.open,
        secrets: secretNames.length,
      },
      toolGroups: TOOL_GROUPS,
      ...(latest
        ? { latestHandover: { id: latest.id, sessionId: latest.sessionId, title: latest.title, updatedAt: latest.updatedAt } }
        : {}),
    }
  }

  // Probing every runtime spawns ~25 short commands; the console polls, so the
  // answer is cached and the Apps tab keeps its own live engine probe.
  let capabilitiesCache: { at: number; value: unknown } | null = null
  async function capabilities(): Promise<unknown> {
    if (capabilitiesCache && Date.now() - capabilitiesCache.at < 20_000) return capabilitiesCache.value
    const [toolchain, hosted] = await Promise.all([
      checkToolchain({
        browserCommand: config.browserBin,
        browserTimeoutMs: Math.min(config.browserTimeoutMs, 20_000),
        required: config.requiredTools,
      }),
      context.apps.list(),
    ])
    const value = {
      ok: toolchain.ok,
      platform: toolchain.platform,
      required: config.requiredTools,
      missing_required: toolchain.missing_required,
      browser: toolchain.browser,
      docker: hosted.engine,
      tools: toolchain.tools,
      missing: toolchain.missing,
      install_hints: toolchain.install_hints,
      checkedAt: new Date().toISOString(),
    }
    capabilitiesCache = { at: Date.now(), value }
    return value
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const path = url.pathname
    const method = (req.method ?? 'GET').toUpperCase()

    if (method === 'GET' && (path === '/' || path === '/index.html')) {
      sendText(res, 200, DASHBOARD_HTML, 'text/html; charset=utf-8')
      return
    }
    if (method === 'GET' && path === '/api/health') {
      sendJson(res, 200, { status: 'ok', version: config.version, ui: true })
      return
    }
    if (method === 'GET' && path === '/favicon.ico') {
      res.writeHead(204).end()
      return
    }
    if (!path.startsWith('/api/')) {
      throw new HttpError(404, `No route for ${method} ${path}.`)
    }

    // An agent may have stored a secret since the last request; this process
    // must know every stored value before it renders a single response.
    await context.secrets.refreshRedactionIfChanged()

    const record = await authenticate(req)
    if (!record) {
      res.setHeader('www-authenticate', 'Bearer realm="agent-env"')
      throw new HttpError(401, 'Missing or invalid token. Send "Authorization: Bearer <token>".')
    }

    if (method === 'GET' && path === '/api/me') {
      sendJson(res, 200, {
        label: record.label,
        role: record.role,
        scopes: record.scopes,
        version: config.version,
      })
      return
    }

    if (method === 'GET' && path === '/api/capabilities') {
      sendJson(res, 200, await capabilities())
      return
    }

    if (method === 'GET' && path === '/api/overview') {
      requireScope(record, 'traces:read')
      sendJson(res, 200, await overview())
      return
    }

    if (path === '/api/traces') {
      if (method === 'GET') {
        requireScope(record, 'traces:read')
        const limit = Math.min(500, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '150', 10) || 150))
        const events = await context.traces.read({
          ...(url.searchParams.get('session_id') ? { sessionId: url.searchParams.get('session_id')! } : {}),
          ...(url.searchParams.get('tool') ? { tool: url.searchParams.get('tool')! } : {}),
          ...(url.searchParams.get('status') ? { status: url.searchParams.get('status') as TraceStatus } : {}),
          limit,
        })
        sendJson(res, 200, { total: events.length, events })
        return
      }
      if (method === 'POST') {
        requireScope(record, 'traces:write')
        const body = await readBody(req)
        const sessionId = str(body, 'sessionId', 120) ?? str(body, 'session_id', 120)
        const name = str(body, 'name', 120) ?? str(body, 'tool', 120)
        if (!sessionId) throw new HttpError(400, 'Provide "sessionId" so the event lands in a session.')
        if (!name) throw new HttpError(400, 'Provide "name" (what the step was).')
        const status = str(body, 'status', 10) === 'error' ? 'error' : 'ok'
        const event = context.traces.record({
          sessionId,
          agent: str(body, 'agent', 80) ?? `http:${record.label}`,
          kind: 'custom',
          tool: name,
          status,
          ...(num(body, 'durationMs') !== undefined ? { durationMs: num(body, 'durationMs') } : {}),
          ...(str(body, 'note', 2000) ? { args: str(body, 'note', 2000) } : {}),
        })
        sendJson(res, 201, { recorded: true, id: event.id, ts: event.ts, sessionId: event.sessionId })
        return
      }
    }

    if (method === 'GET' && path === '/api/analysis') {
      requireScope(record, 'traces:read')
      const limit = Math.min(config.traceRetention, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '2000', 10) || 2000))
      const handoverList = await context.handovers.list(500)
      const analysis = await context.traces.analyze(
        {
          ...(url.searchParams.get('session_id') ? { sessionId: url.searchParams.get('session_id')! } : {}),
          limit,
        },
        new Set(handoverList.map((item) => item.sessionId)),
      )
      sendJson(res, 200, analysis)
      return
    }

    if (path === '/api/handovers' || path.startsWith('/api/handovers/')) {
      const id = path.startsWith('/api/handovers/') ? decodeURIComponent(path.slice('/api/handovers/'.length)) : ''
      if (method === 'GET' && id) {
        requireScope(record, 'handovers:read')
        const handover = await context.handovers.get(id)
        if (!handover) throw new HttpError(404, `No handover "${id}".`)
        sendJson(res, 200, handover)
        return
      }
      if (method === 'GET') {
        requireScope(record, 'handovers:read')
        const all = await context.handovers.list(200)
        sendJson(res, 200, {
          count: all.length,
          handovers: all.map((handover) => ({
            id: handover.id,
            sessionId: handover.sessionId,
            agent: handover.agent,
            title: handover.title,
            updatedAt: handover.updatedAt,
            preview: `${handover.summary.replace(/\s+/g, ' ').trim().slice(0, 200)}`,
            counts: {
              done: handover.done.length,
              next: handover.next.length,
              blockers: handover.blockers.length,
              artifacts: handover.artifacts.length,
            },
          })),
        })
        return
      }
      if (method === 'POST') {
        requireScope(record, 'handovers:write')
        const body = await readBody(req)
        const sessionId = str(body, 'sessionId', 120) ?? str(body, 'session_id', 120)
        const title = str(body, 'title', 200)
        if (!sessionId) throw new HttpError(400, 'Provide "sessionId" — a handover belongs to a session.')
        if (!title) throw new HttpError(400, 'Provide "title" — one line naming the work.')
        const mode = str(body, 'mode', 10) === 'append' ? 'append' : 'overwrite'
        const { created, handover } = await context.handovers.save({
          sessionId,
          agent: str(body, 'agent', 80) ?? `http:${record.label}`,
          title,
          ...(str(body, 'summary', 20_000) !== undefined ? { summary: str(body, 'summary', 20_000) } : {}),
          ...(list(body, 'done') ? { done: list(body, 'done') } : {}),
          ...(list(body, 'next') ? { next: list(body, 'next') } : {}),
          ...(list(body, 'blockers') ? { blockers: list(body, 'blockers') } : {}),
          ...(list(body, 'artifacts') ? { artifacts: list(body, 'artifacts') } : {}),
          mode,
        })
        sendJson(res, created ? 201 : 200, { status: created ? 'created' : 'updated', handover })
        return
      }
      if (method === 'DELETE' && id) {
        requireScope(record, 'admin')
        const deleted = await context.handovers.delete(id)
        if (!deleted) throw new HttpError(404, `No handover "${id}".`)
        sendJson(res, 200, { deleted: true, id })
        return
      }
    }

    if (path === '/api/tokens' || path.startsWith('/api/tokens/')) {
      requireScope(record, 'admin')
      const id = path.startsWith('/api/tokens/') ? decodeURIComponent(path.slice('/api/tokens/'.length)) : ''
      if (method === 'GET' && !id) {
        const all = await context.tokens.list()
        sendJson(res, 200, { count: all.length, active: all.filter((token) => token.active).length, tokens: all })
        return
      }
      if (method === 'POST' && !id) {
        const body = await readBody(req)
        const label = str(body, 'label', 80)
        if (!label) throw new HttpError(400, 'Provide "label" so the token can be identified later.')
        const role = str(body, 'role', 10) === 'admin' ? 'admin' : 'agent'
        const scopes = list(body, 'scopes') as Scope[] | undefined
        const expiresInDays = num(body, 'expiresInDays')
        const { record: created, token } = await context.tokens.create({
          label,
          role,
          ...(role === 'agent' && scopes && scopes.length > 0 ? { scopes } : {}),
          ...(expiresInDays !== undefined ? { expiresInDays } : {}),
        })
        sendJson(
          res,
          201,
          {
            id: created.id,
            label: created.label,
            role: created.role,
            scopes: created.scopes,
            prefix: created.prefix,
            expiresAt: created.expiresAt,
            token,
            warning: 'The token is shown once. Store it now.',
          },
          true,
        )
        return
      }
      if (method === 'DELETE' && id) {
        const revoked = await context.tokens.revoke(id)
        if (!revoked) throw new HttpError(404, `No token "${id}".`)
        sendJson(res, 200, { revoked: true, token: revoked })
        return
      }
    }

    if (path === '/api/apps' || path.startsWith('/api/apps/')) {
      const rest = path.startsWith('/api/apps/') ? path.slice('/api/apps/'.length) : ''
      const [name, action] = rest.split('/').map((part) => decodeURIComponent(part))
      if (method === 'GET' && !rest) {
        requireScope(record, 'apps:read')
        sendJson(res, 200, await context.apps.list())
        return
      }
      if (method === 'GET' && name && action === 'logs') {
        requireScope(record, 'apps:read')
        const tail = Math.min(2000, Math.max(1, Number.parseInt(url.searchParams.get('tail') ?? '200', 10) || 200))
        sendJson(res, 200, await context.apps.logs(name, tail))
        return
      }
      if (method === 'POST' && name && (action === 'start' || action === 'stop' || action === 'restart')) {
        requireScope(record, 'apps:write')
        sendJson(res, 200, await context.apps.control(name, action))
        return
      }
      if (method === 'DELETE' && name && !action) {
        requireScope(record, 'apps:write')
        const volumes = url.searchParams.get('volumes') === 'true'
        const removed = await context.apps.remove(name, { volumes })
        sendJson(res, 200, { removed: true, app: removed.app, output: removed.output })
        return
      }
    }

    if (path === '/api/pages' || path.startsWith('/api/pages/')) {
      if (method === 'GET' && path === '/api/pages') {
        requireScope(record, 'apps:read')
        sendJson(res, 200, await context.pages.list())
        return
      }
      if (method === 'POST' && path === '/api/pages/deploy') {
        requireScope(record, 'apps:write')
        const body = await readBody(req)
        const directory = str(body, 'directory', 500)
        if (!directory) throw new HttpError(400, '"directory" is required: the folder in the workspace that holds the built site.')
        const project = str(body, 'project', 80)
        const branch = str(body, 'branch', 100)
        const commitMessage = str(body, 'commit_message', 384)
        sendJson(
          res,
          200,
          await context.pages.deploy({
            directory,
            ...(project ? { project } : {}),
            ...(branch ? { branch } : {}),
            ...(commitMessage ? { commitMessage } : {}),
          }),
        )
        return
      }
      const pagesParts = path.startsWith('/api/pages/') ? path.slice('/api/pages/'.length).split('/').map((part) => decodeURIComponent(part)) : []
      const [pagesProject, pagesAction, pagesDomain] = pagesParts
      if (method === 'GET' && pagesProject && pagesAction === 'deployments' && !pagesDomain) {
        requireScope(record, 'apps:read')
        sendJson(res, 200, await context.pages.deployments(pagesProject))
        return
      }
      if (method === 'POST' && pagesProject && pagesAction === 'rollback' && !pagesDomain) {
        requireScope(record, 'apps:write')
        const body = await readBody(req)
        if (body.confirm !== true) throw new HttpError(400, 'Pass "confirm": true — a rollback changes what production serves.')
        const deploymentId = str(body, 'deployment_id', 120)
        sendJson(
          res,
          200,
          await context.pages.rollback({ project: pagesProject, ...(deploymentId ? { deploymentId } : {}) }),
        )
        return
      }
      if (method === 'GET' && pagesProject && pagesAction === 'domains' && !pagesDomain) {
        requireScope(record, 'apps:read')
        sendJson(res, 200, await context.pages.domains(pagesProject))
        return
      }
      if (method === 'POST' && pagesProject && pagesAction === 'domains' && !pagesDomain) {
        requireScope(record, 'apps:write')
        const body = await readBody(req)
        const domain = str(body, 'domain', 253)
        if (!domain) throw new HttpError(400, '"domain" is required: the bare hostname to attach, e.g. www.example.com.')
        sendJson(res, 200, await context.pages.addDomain(pagesProject, domain))
        return
      }
      if (method === 'DELETE' && pagesProject && pagesAction === 'domains' && pagesDomain) {
        requireScope(record, 'apps:write')
        if (url.searchParams.get('confirm') !== 'true') {
          throw new HttpError(400, 'Pass ?confirm=true — removing a domain stops the hostname serving this project.')
        }
        sendJson(res, 200, await context.pages.removeDomain(pagesProject, pagesDomain, true))
        return
      }
      if (method === 'DELETE' && pagesProject && !pagesAction) {
        requireScope(record, 'apps:write')
        sendJson(res, 200, await context.pages.remove(pagesProject, true))
        return
      }
    }

    if (path === '/api/dns/zones' || path.startsWith('/api/dns/zones/')) {
      if (method === 'GET' && path === '/api/dns/zones') {
        requireScope(record, 'dns:read')
        sendJson(res, 200, await context.dns.zones())
        return
      }
      const dnsParts = path.startsWith('/api/dns/zones/') ? path.slice('/api/dns/zones/'.length).split('/').map((part) => decodeURIComponent(part)) : []
      const [dnsZone, dnsAction, dnsRecordId] = dnsParts
      if (method === 'GET' && dnsZone && dnsAction === 'records' && !dnsRecordId) {
        requireScope(record, 'dns:read')
        const name = url.searchParams.get('name') ?? ''
        const type = url.searchParams.get('type') ?? ''
        const limit = Math.min(500, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '200', 10) || 200))
        sendJson(
          res,
          200,
          await context.dns.records({ zone: dnsZone, ...(name ? { name } : {}), ...(type ? { type } : {}), limit }),
        )
        return
      }
      if (method === 'POST' && dnsZone && dnsAction === 'records' && !dnsRecordId) {
        requireScope(record, 'dns:write')
        const body = await readBody(req)
        const type = str(body, 'type', 20)
        const name = str(body, 'name', 255)
        const content = str(body, 'content', 2048)
        if (!type || !name || !content) throw new HttpError(400, 'Provide "type", "name" and "content" for the record.')
        const ttl = num(body, 'ttl')
        const priority = num(body, 'priority')
        const proxied = body.proxied === undefined ? undefined : body.proxied === true
        const comment = str(body, 'comment', 100)
        sendJson(
          res,
          200,
          await context.dns.create({
            zone: dnsZone,
            type,
            name,
            content,
            ...(ttl !== undefined ? { ttl } : {}),
            ...(priority !== undefined ? { priority } : {}),
            ...(proxied !== undefined ? { proxied } : {}),
            ...(comment ? { comment } : {}),
          }),
        )
        return
      }
      if (method === 'PATCH' && dnsZone && dnsAction === 'records' && dnsRecordId) {
        requireScope(record, 'dns:write')
        const body = await readBody(req)
        if (body.confirm !== true) throw new HttpError(400, 'Pass "confirm": true — changing a record changes what it answers with.')
        const type = str(body, 'type', 20)
        const name = str(body, 'name', 255)
        const content = str(body, 'content', 2048)
        const ttl = num(body, 'ttl')
        const priority = num(body, 'priority')
        const proxied = body.proxied === undefined ? undefined : body.proxied === true
        const comment = str(body, 'comment', 100)
        sendJson(
          res,
          200,
          await context.dns.update({
            zone: dnsZone,
            recordId: dnsRecordId,
            ...(type !== undefined ? { type } : {}),
            ...(name !== undefined ? { name } : {}),
            ...(content !== undefined ? { content } : {}),
            ...(ttl !== undefined ? { ttl } : {}),
            ...(proxied !== undefined ? { proxied } : {}),
            ...(priority !== undefined ? { priority } : {}),
            ...(comment !== undefined ? { comment } : {}),
          }),
        )
        return
      }
      if (method === 'DELETE' && dnsZone && dnsAction === 'records' && dnsRecordId) {
        requireScope(record, 'dns:write')
        if (url.searchParams.get('confirm') !== 'true') {
          throw new HttpError(400, 'Pass ?confirm=true — deleting a record stops whatever it points at from resolving.')
        }
        sendJson(res, 200, await context.dns.remove(dnsZone, dnsRecordId, true))
        return
      }
    }

    // The five assistance tools, run through the same functions the MCP tools
    // use. The local modes read only; a model call spends the user's quota, so
    // it needs an admin token instead of a read-only one.
    if (path === '/api/assist' || path.startsWith('/api/assist/')) {
      if (method === 'GET' && path === '/api/assist') {
        requireScope(record, 'memory:read')
        sendJson(res, 200, await assistCatalog({ config, secrets: context.secrets }))
        return
      }
      if (method === 'GET' && path === '/api/assist/files') {
        requireScope(record, 'memory:read')
        sendJson(res, 200, await assistFiles(config))
        return
      }
      const assistTool = path.startsWith('/api/assist/') ? decodeURIComponent(path.slice('/api/assist/'.length)) : ''
      if (method === 'POST' && assistTool) {
        const body = await readBody(req)
        const wantsModel = typeof body.provider === 'string' && body.provider.length > 0
        requireScope(record, wantsModel ? 'admin' : 'memory:read')
        const outcome = await runAssistTool(assistTool, { config, secrets: context.secrets }, body)
        if (!outcome.ok) {
          throw new HttpError(400, outcome.hint ? `${outcome.message}\n\n${outcome.hint}` : outcome.message)
        }
        sendJson(res, 200, { tool: assistTool, ...outcome.value })
        return
      }
      throw new HttpError(405, 'Use GET /api/assist, GET /api/assist/files or POST /api/assist/{tool}.')
    }

    if (path === '/api/memory' || path.startsWith('/api/memory/')) {
      const key = path.startsWith('/api/memory/') ? decodeURIComponent(path.slice('/api/memory/'.length)) : ''
      if (method === 'GET' && key) {
        requireScope(record, 'memory:read')
        const note = await context.memory.get(key)
        if (!note) throw new HttpError(404, `No memory stored under "${key}".`)
        sendJson(res, 200, note)
        return
      }
      if (method === 'GET') {
        requireScope(record, 'memory:read')
        const all = await context.memory.list()
        sendJson(res, 200, {
          count: all.length,
          directory: config.memoryDir,
          items: all.map((note) => ({
            key: note.key,
            tags: note.tags,
            author: note.author,
            authors: note.authors,
            updatedAt: note.updatedAt,
            chars: note.value.length,
            preview: note.value.replace(/\s+/g, ' ').slice(0, 160),
          })),
        })
        return
      }
      if (method === 'DELETE' && key) {
        requireScope(record, 'admin')
        const deleted = await context.memory.delete(key)
        if (!deleted) throw new HttpError(404, `No memory stored under "${key}".`)
        sendJson(res, 200, { deleted: true, key })
        return
      }
    }

    if (path === '/api/sources' || path.startsWith('/api/sources/')) {
      const rest = path.startsWith('/api/sources/') ? path.slice('/api/sources/'.length) : ''
      const [sourceId, action] = rest.split('/').map((part) => decodeURIComponent(part))

      if (method === 'GET' && !sourceId) {
        requireScope(record, 'memory:read')
        const [all, info] = await Promise.all([context.sources.list(), context.sources.catalogInfo()])
        sendJson(res, 200, {
          count: all.length,
          cacheDir: config.sourcesCacheDir,
          registry: config.sourcesFile,
          sources: all.map((source) => ({ ...source, catalog: info.get(source.id) ?? null })),
        })
        return
      }

      // Browsing and importing share the source lookup, its scope and the one
      // refusal that applies to both; only the body and the write differ.
      if (sourceId && method === 'POST' && (action === 'browse' || action === 'import')) {
        requireScope(record, action === 'browse' ? 'memory:read' : 'admin')
        const source = await context.sources.get(sourceId)
        if (!source) throw new HttpError(404, `No source "${sourceId}".`)
        if (source.kind === 'mcp') {
          throw new HttpError(400, `"${source.id}" is a tool registry: browse it with tool_search, it has no skills.`)
        }
        const body = await readBody(req)

        if (action === 'browse') {
          const query = str(body, 'query', 200) ?? ''
          if (source.kind === 'skills-sh' && !query) {
            throw new HttpError(400, 'The skills.sh catalog is a search service: pass a query.')
          }
          let result
          try {
            result = await loadCatalog({ source, store: context.sources, config, query, refresh: body.refresh === true })
          } catch (error) {
            throw new HttpError(502, describeError(error))
          }
          // The catalog is already capped at AGENT_ENV_SOURCE_MAX_SKILLS when it
          // is built, so the console shows all of it and filters in the browser.
          const entries = result.catalog.entries
          sendJson(res, 200, {
            source: source.id,
            cached: result.cached,
            fetchedAt: result.catalog.fetchedAt,
            count: entries.length,
            skills: entries.map((entry) => ({
              name: entry.name,
              description: entry.description,
              path: entry.path,
              url: entry.url,
              provenance: entry.provenance,
              files: entry.files?.length ?? 0,
            })),
          })
          return
        }

        const name = str(body, 'name', 120)
        if (!name) throw new HttpError(400, 'Provide "name" — the skill to import.')
        const entryPath = str(body, 'path', 1000)
        let catalog
        try {
          catalog = await loadCatalog({ source, store: context.sources, config })
        } catch (error) {
          throw new HttpError(502, describeError(error))
        }
        const entry = entryFor(catalog.catalog.entries, name, entryPath)
        if (!entry) throw new HttpError(404, `No skill "${name}" in "${source.id}". Browse the source first.`)
        try {
          const imported = await importSkillEntry({
            source,
            entry,
            skills: context.skills,
            config,
            agent: `dashboard:${record.label}`,
            overwrite: body.overwrite === true,
          })
          sendJson(res, imported.status === 'created' ? 201 : 200, {
            status: imported.status,
            skill: {
              name: imported.record.name,
              slug: imported.record.slug,
              description: imported.record.description,
              source: imported.record.source,
              sourceUrl: imported.record.sourceUrl,
              files: imported.record.files,
            },
            provenance: imported.provenance,
            ref: imported.ref,
            skippedFiles: imported.skippedFiles,
          })
        } catch (error) {
          if (error instanceof ImportConflictError) throw new HttpError(409, `${error.message} Pass overwrite to replace it.`)
          if (error instanceof UpstreamHttpError) throw new HttpError(502, describeError(error))
          throw error
        }
        return
      }
    }

    if (path === '/api/tasks' || path.startsWith('/api/tasks/')) {
      const rest = path.startsWith('/api/tasks/') ? decodeURIComponent(path.slice('/api/tasks/'.length)) : ''
      const slash = rest.indexOf('/')
      const taskId = slash >= 0 ? rest.slice(0, slash) : rest
      const taskAction = slash >= 0 ? rest.slice(slash + 1) : ''

      if (method === 'POST' && !taskId) {
        requireScope(record, 'admin')
        const body = await readBody(req)
        const title = str(body, 'title', 300)
        if (!title) throw new HttpError(400, 'Provide "title" — the task to add.')
        const status = str(body, 'status', 20)
        if (status && !TASK_STATUSES.includes(status as TaskStatus)) {
          throw new HttpError(400, `"status" must be one of ${TASK_STATUSES.join(', ')}.`)
        }
        const task = await context.tasks.add({
          title,
          ...(str(body, 'note', 4000) !== undefined ? { note: str(body, 'note', 4000)! } : {}),
          ...(status ? { status: status as TaskStatus } : {}),
          agent: `dashboard:${record.label}`,
        })
        sendJson(res, 201, { status: 'created', task, counts: await context.tasks.counts() })
        return
      }

      // The console's lease column: taking a task runs the same store call the
      // `task_claim` tool runs, so a claim made here blocks an agent and the
      // other way round. A live lease owned by somebody else is a 409 that names
      // the holder and the time left, never a silent takeover; the page renders
      // that message and leaves the lease column as it was.
      if (taskId && taskAction === 'claim' && method === 'POST') {
        requireScope(record, 'admin')
        const body = await readBody(req)
        const ttlMinutes = num(body, 'ttl_minutes') ?? num(body, 'ttlMinutes') ?? 30
        if (!(ttlMinutes >= 0.01 && ttlMinutes <= 1440)) {
          throw new HttpError(400, '"ttl_minutes" must be between 0.01 and 1440.')
        }
        const result = await context.tasks.claim(taskId, {
          owner: `dashboard:${record.label}`,
          sessionId: null,
          ttlMinutes,
        })
        if (!result.task) throw new HttpError(404, `No task with id "${taskId}".`)
        if (result.heldBy) {
          const held = leaseView(result.heldBy)!
          throw new HttpError(
            409,
            `"${result.task.title}" is leased by ${held.owner} until ${held.expiresAt} (${held.secondsLeft}s left). Only the holder can renew it; it is free once the lease expires.`,
          )
        }
        sendJson(res, 200, {
          status: result.outcome,
          task: taskView(result.task),
          lease: leaseView(result.task.lease),
          previous_owner: result.previousOwner,
          counts: await context.tasks.counts(),
        })
        return
      }

      if (taskId && taskAction === 'release' && method === 'POST') {
        requireScope(record, 'admin')
        const result = await context.tasks.release(taskId, { owner: `dashboard:${record.label}` })
        if (!result.task) throw new HttpError(404, `No task with id "${taskId}".`)
        if (result.heldBy) {
          const held = leaseView(result.heldBy)!
          throw new HttpError(409, `"${result.task.title}" is leased by ${held.owner} (${held.secondsLeft}s left); only the holder can release it before it expires.`)
        }
        sendJson(res, 200, {
          released: result.released,
          task: taskView(result.task),
          counts: await context.tasks.counts(),
        })
        return
      }

      if (taskId && taskAction && method === 'POST') {
        throw new HttpError(405, 'Use POST /api/tasks/{id}/claim or POST /api/tasks/{id}/release.')
      }

      if (taskId && !taskAction && method === 'DELETE') {
        requireScope(record, 'admin')
        const removed = await context.tasks.remove(taskId)
        if (!removed) throw new HttpError(404, `No task with id "${taskId}".`)
        sendJson(res, 200, { removed: true, id: removed.id, title: removed.title, counts: await context.tasks.counts() })
        return
      }

      if (method === 'GET' && !taskId) {
        requireScope(record, 'memory:read')
        const statusParam = url.searchParams.get('status')
        const status = TASK_STATUSES.includes(statusParam as TaskStatus) ? (statusParam as TaskStatus) : undefined
        const all = await context.tasks.list({ limit: 500 })
        const matched = await context.tasks.list({
          ...(status ? { status } : {}),
          ...(url.searchParams.get('query') ? { query: url.searchParams.get('query')! } : {}),
          limit: Math.min(500, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '200', 10) || 200)),
        })
        sendJson(res, 200, {
          count: matched.length,
          counts: {
            total: all.length,
            todo: all.filter((task) => task.status === 'todo').length,
            doing: all.filter((task) => task.status === 'doing').length,
            done: all.filter((task) => task.status === 'done').length,
            dropped: all.filter((task) => task.status === 'dropped').length,
            open: all.filter((task) => task.status === 'todo' || task.status === 'doing').length,
          },
          tasks: matched.map(taskView),
          file: config.tasksFile,
        })
        return
      }

      if (taskId && !taskAction && method === 'POST') {
        requireScope(record, 'admin')
        const body = await readBody(req)
        const status = str(body, 'status', 20)
        if (!status || !TASK_STATUSES.includes(status as TaskStatus)) {
          throw new HttpError(400, `Provide "status": one of ${TASK_STATUSES.join(', ')}.`)
        }
        const updated = await context.tasks.update(taskId, { status: status as TaskStatus, agent: `dashboard:${record.label}` })
        if (!updated) throw new HttpError(404, `No task with id "${taskId}".`)
        sendJson(res, 200, { task: taskView(updated.task), before: taskView(updated.before), counts: await context.tasks.counts() })
        return
      }
    }

    if (path === '/api/secrets' || path.startsWith('/api/secrets/')) {
      const secretName = path.startsWith('/api/secrets/') ? decodeURIComponent(path.slice('/api/secrets/'.length)) : ''

      if (method === 'GET' && !secretName) {
        requireScope(record, 'memory:read')
        const all = await context.secrets.list()
        sendJson(res, 200, {
          count: all.length,
          file: config.secretsFile,
          keySource: context.secrets.keySource,
          mode: await context.secrets.mode(),
          secrets: all,
        })
        return
      }

      if (method === 'POST' && !secretName) {
        requireScope(record, 'admin')
        const body = await readBody(req)
        const name = str(body, 'name', 64)
        const value = typeof body.value === 'string' ? body.value : ''
        if (!name) throw new HttpError(400, 'Provide "name" — the identifier to store the value under.')
        if (!value) throw new HttpError(400, 'Provide "value" — it is stored encrypted and never returned.')
        try {
          const saved = await context.secrets.set({
            name,
            value,
            ...(str(body, 'description', 500) !== undefined ? { description: str(body, 'description', 500)! } : {}),
            agent: `dashboard:${record.label}`,
            overwrite: body.overwrite === true,
          })
          sendJson(res, saved.status === 'created' ? 201 : 200, {
            status: saved.status,
            name: saved.secret.name,
            length: saved.secret.length,
            description: saved.secret.description,
            createdAt: saved.secret.createdAt,
            updatedAt: saved.secret.updatedAt,
            keySource: context.secrets.keySource,
          })
        } catch (error) {
          if (error instanceof SecretNameError || error instanceof SecretValueError) throw new HttpError(400, error.message)
          const message = describeError(error)
          throw new HttpError(/already exists/.test(message) ? 409 : 500, message)
        }
        return
      }

      if (secretName && method === 'DELETE') {
        requireScope(record, 'admin')
        const removed = await context.secrets.remove(secretName)
        if (!removed) {
          const known = await context.secrets.names()
          throw new HttpError(404, `No secret named "${secretName}". ${known.length > 0 ? `Stored: ${known.join(', ')}.` : 'None are stored.'}`)
        }
        sendJson(res, 200, { removed: true, name: removed.name, description: removed.description, length: removed.length })
        return
      }
    }

    if (path === '/api/skills' || path.startsWith('/api/skills/')) {
      const name = path.startsWith('/api/skills/') ? decodeURIComponent(path.slice('/api/skills/'.length)) : ''
      if (method === 'GET' && name) {
        requireScope(record, 'memory:read')
        const skill = await context.skills.read(name)
        if (!skill) throw new HttpError(404, `No skill named "${name}".`)
        sendJson(res, 200, skill)
        return
      }
      if (method === 'GET') {
        requireScope(record, 'memory:read')
        const all = await context.skills.list()
        sendJson(res, 200, { count: all.length, directory: config.skillsDir, skills: all })
        return
      }
      if (method === 'DELETE' && name) {
        requireScope(record, 'admin')
        const deleted = await context.skills.delete(name)
        if (!deleted) throw new HttpError(404, `No skill named "${name}".`)
        sendJson(res, 200, { deleted: true, name })
        return
      }
    }

    throw new HttpError(404, `No route for ${method} ${path}.`)
  }

  const server: Server = createServer((req, res) => {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'")
    handle(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.end()
        return
      }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message })
        return
      }
      sendJson(res, 500, { error: describeError(error) })
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, options.host, () => {
      server.removeListener('error', reject)
      resolve()
    })
  })

  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : options.port
  const shownHost = options.host === '0.0.0.0' || options.host === '::' ? '127.0.0.1' : options.host

  return {
    url: `http://${shownHost}:${port}`,
    port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      }),
  }
}

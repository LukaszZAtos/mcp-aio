/**
 * R549 external agent simulator.
 *
 * Boots the real console server on loopback and drives the complete external
 * client path for six hosts (Claude Code, Claude Desktop, Cursor, VS Code,
 * MCP Inspector, OpenCode):
 *
 *   list -> MCP Apps call + ui:// resource -> MRTR elicitation -> OAuth PKCE
 *   -> events/stream + events/subscribe + feedback event.
 *
 * The simulator uses no external network: only 127.0.0.1 loopback and a local
 * webhook receiver. The report is deterministic (no timestamps, tokens, client
 * ids, codes or subscription ids) and is written to
 * console/docs/proof/r549-external-agent-simulation.json.
 *
 * Run from console/:
 *   npx tsx scripts/external-agent-simulator.mts
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'
const REPORT_REL = 'docs/proof/r549-external-agent-simulation.json'

export const SIMULATED_HOSTS = [
  'claude-code',
  'claude-desktop',
  'cursor',
  'vscode',
  'mcp-inspector',
  'opencode',
] as const

const UI_EXTENSION = 'io.modelcontextprotocol/ui'
const UI_MIME = 'text/html;profile=mcp-app'

export interface SimulationReport {
  format: 'mcp-aio-external-agent-simulation-v1'
  protocolVersion: string
  hosts: Array<{
    host: string
    client: string
    profile: string
    steps: {
      list: { ok: boolean; toolCount: number; uiToolCount: number }
      call: { ok: boolean; tool: string; structured: boolean }
      mcpApps: { ok: boolean; resourceUri: string; mimeType: string; html5: boolean; bytes: number }
      elicitation: {
        ok: boolean
        resultType: string
        requestKey: string
        approved: boolean
        deleted: boolean
        noteRemoved: boolean
      }
      oauth: {
        ok: boolean
        protectedResource: boolean
        authorizationServer: boolean
        pkceS256: boolean
        registration: boolean
        login: boolean
        consent: boolean
        token: boolean
        scope: string
        toolsListed: boolean
        readCall: boolean
      }
      events: {
        ok: boolean
        streamActive: boolean
        subscriptionId: boolean
        eventReceived: boolean
        webhookSubscribed: boolean
        webhookUnsubscribed: boolean
      }
    }
    ok: boolean
  }>
  summary: {
    hosts: number
    okHosts: number
    allOk: boolean
    steps: string[]
  }
}

type Json = Record<string, any>

async function freePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = address && typeof address === 'object' ? address.port : 0
      probe.close(() => resolvePort(port))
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

function makePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier, 'utf8').digest('base64url')
  return { verifier, challenge }
}

function extractRequestId(html: string): string {
  const match = /name="request_id" value="([^"]+)"/.exec(html)
  if (!match?.[1]) throw new Error('oauth page is missing request_id')
  return match[1]!
}

function cookieFrom(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? ''
  const match = /mcp_aio_oauth_session=([^;]+)/.exec(raw)
  if (!match?.[1]) throw new Error('oauth login did not set the session cookie')
  return `mcp_aio_oauth_session=${match[1]}`
}

function redirectUrl(res: Response): URL {
  if (res.status !== 302 && res.status !== 303) throw new Error(`expected redirect, got ${res.status}`)
  const location = res.headers.get('location')
  if (!location) throw new Error('redirect has no Location header')
  return new URL(location, 'https://client.example')
}

async function waitForHealth(base: string): Promise<void> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch {
      // server is still starting
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
  }
  throw new Error('simulator server did not become healthy')
}

export async function runExternalAgentSimulation(options: { keepTemp?: boolean } = {}): Promise<SimulationReport> {
  const port = await freePort()
  const home = await mkdtemp(join(tmpdir(), 'mcp-aio-r549-sim-'))
  const workspace = await mkdtemp(join(tmpdir(), 'mcp-aio-r549-sim-ws-'))
  await mkdir(join(home, 'skills', '.gate'), { recursive: true })
  await writeFile(join(workspace, 'README.md'), '# R549 external agent simulation\n', 'utf8')
  const passcode = 'r549-simulator-passcode'
  const base = `http://127.0.0.1:${port}`
  const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  let server: ChildProcess | null = null
  let receiver: HttpServer | null = null
  const stderr: string[] = []

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(port),
    AGENT_ENV_HOME: home,
    AGENT_ENV_WORKSPACE_DIR: workspace,
    AGENT_ENV_UI_TOKEN: '',
    AGENT_ENV_DEMO: '',
    AGENT_ENV_SKILL_SYNC: '0',
    AGENT_ENV_EVENTS_ENABLED: '1',
    AGENT_ENV_EVENTS_WEBHOOK_ENABLED: '1',
    AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP: '1',
    AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE: '1',
    AGENT_ENV_EVENTS_WEBHOOK_POLL_MS: '50',
    AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS: '50',
    AGENT_ENV_EVENTS_MAX_ENTRIES: '128',
    AGENT_ENV_OAUTH_MAX_CLIENTS: '20',
  }

  try {
    server = spawn(join(consoleRoot, 'node_modules', '.bin', tsx), ['server.ts'], {
      cwd: consoleRoot,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    server.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 40) stderr.push(chunk.toString('utf8'))
    })
    await waitForHealth(base)

    receiver = createHttpServer((_req, res) => {
      res.statusCode = 204
      res.end()
    })
    await new Promise<void>((done) => receiver!.listen(0, '127.0.0.1', () => done()))
    const receiverAddress = receiver.address()
    if (!receiverAddress || typeof receiverAddress !== 'object') throw new Error('webhook receiver did not bind')
    const webhookUrl = `http://127.0.0.1:${receiverAddress.port}/hook`

    const claimRes = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    })
    if (claimRes.status !== 201) throw new Error(`claim failed: ${claimRes.status}`)
    const { sessionToken } = (await claimRes.json()) as { sessionToken: string }

    const mintToken = async (host: string): Promise<string> => {
      const res = await fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({
          label: `r549-sim-${host}`,
          role: 'admin',
          scopes: ['mcp:call', 'mcp:write', 'memory:read', 'memory:write', 'traces:read', 'admin'],
        }),
      })
      if (res.status !== 201) throw new Error(`token mint failed for ${host}: ${res.status}`)
      const body = (await res.json()) as { token?: string }
      if (!body.token) throw new Error(`token mint returned no token for ${host}`)
      return body.token
    }

    const capabilities = (host: string): Json => ({
      elicitation: {},
      extensions: {
        [UI_EXTENSION]: { mimeTypes: [UI_MIME] },
        'io.modelcontextprotocol/events': { methods: ['events/poll', 'events/stream', 'events/subscribe', 'events/unsubscribe'] },
      },
      clientInfo: { name: `mcp-aio-simulator/${host}`, version: '1.0.0' },
    })

    const mcp = async (
      token: string,
      method: string,
      params: Json,
      host: string,
      options: { query?: string; name?: string; capabilities?: Json } = {},
    ): Promise<{ status: number; result: Json; error: Json | undefined }> => {
      const query = options.query ?? 'profile=full'
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': method,
        ...(options.name ? { 'Mcp-Name': options.name } : {}),
      }
      const res = await fetch(`${base}/mcp?${query}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: `mcp-aio-simulator/${host}`, version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': options.capabilities ?? capabilities(host),
            },
          },
        }),
      })
      const text = await res.text()
      const payload = payloadOf(res.headers.get('content-type') ?? '', text)
      return { status: res.status, result: (payload.result ?? {}) as Json, error: payload.error as Json | undefined }
    }

    const callTool = async (
      token: string,
      host: string,
      name: string,
      args: Json,
      options: { query?: string; capabilities?: Json; requestState?: string; inputResponses?: Json } = {},
    ) => {
      const params: Json = { name, arguments: args }
      if (options.requestState) params.requestState = options.requestState
      if (options.inputResponses) params.inputResponses = options.inputResponses
      return await mcp(token, 'tools/call', params, host, {
        query: options.query,
        name,
        capabilities: options.capabilities,
      })
    }

    const jsonOf = (result: Json): Json => {
      const text = ((result.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
        .filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
        .join('\n')
      try {
        return JSON.parse(text) as Json
      } catch {
        return {}
      }
    }

    const hosts: SimulationReport['hosts'] = []
    for (const host of SIMULATED_HOSTS) {
      const token = await mintToken(host)
      const caps = capabilities(host)

      // 1. list: modern tools/list with MCP Apps capability.
      const listed = await mcp(token, 'tools/list', {}, host, { capabilities: caps })
      if (listed.status !== 200 || listed.error) throw new Error(`${host}: tools/list failed: ${JSON.stringify(listed.error)}`)
      const tools = (listed.result.tools as Array<Json>) ?? []
      const uiTools = tools.filter((tool) => tool._meta?.ui?.resourceUri)
      const statusTool = tools.find((tool) => tool.name === 'mcp_apps_status')
      const listStep = {
        ok: tools.length === 399 && uiTools.length >= 3 && statusTool?._meta?.ui?.resourceUri === 'ui://mcp-aio/server-status',
        toolCount: tools.length,
        uiToolCount: uiTools.length,
      }
      if (!listStep.ok) throw new Error(`${host}: unexpected tool list ${tools.length}/${uiTools.length}`)

      // 2. call: MCP Apps tool returns structuredContent.
      const statusCall = await callTool(token, host, 'mcp_apps_status', {}, { capabilities: caps })
      const statusStructured = Boolean(statusCall.result.structuredContent && typeof statusCall.result.structuredContent === 'object')
      const callStep = {
        ok: statusCall.status === 200 && !statusCall.result.isError && statusStructured,
        tool: 'mcp_apps_status',
        structured: statusStructured,
      }
      if (!callStep.ok) throw new Error(`${host}: mcp_apps_status failed`)

      // 2b. MCP Apps view resource via resources/read.
      const resourceUri = 'ui://mcp-aio/server-status'
      const read = await mcp(token, 'resources/read', { uri: resourceUri }, host, { name: resourceUri, capabilities: caps })
      const content = ((read.result.contents as Array<Json> | undefined) ?? [])[0] ?? {}
      const html = String(content.text ?? '')
      const appsStep = {
        ok: read.status === 200 && content.mimeType === UI_MIME && html.startsWith('<!DOCTYPE html>'),
        resourceUri,
        mimeType: String(content.mimeType ?? ''),
        html5: html.startsWith('<!DOCTYPE html>'),
        bytes: Buffer.byteLength(html, 'utf8'),
      }
      if (!appsStep.ok) throw new Error(`${host}: MCP Apps resource failed`)

      // 3. elicitation: memory_delete needs MRTR approval; accepted retry deletes.
      const noteKey = `r549-sim/${host}/note`
      const seeded = await callTool(token, host, 'memory_set', { key: noteKey, value: 'simulator approval note' }, { capabilities: caps })
      if (seeded.result.isError) throw new Error(`${host}: memory_set seed failed: ${JSON.stringify(seeded.result)}`)
      const asked = await callTool(token, host, 'memory_delete', { key: noteKey }, { capabilities: caps })
      const inputRequests = (asked.result.inputRequests as Json | undefined) ?? {}
      const requestKey = Object.keys(inputRequests)[0] ?? ''
      const askedType = String(asked.result.resultType ?? '')
      if (asked.status !== 200 || askedType !== 'input_required' || !requestKey || typeof asked.result.requestState !== 'string') {
        throw new Error(`${host}: memory_delete did not ask for approval: ${JSON.stringify(asked.result)}`)
      }
      const accepted = await callTool(token, host, 'memory_delete', { key: noteKey }, {
        capabilities: caps,
        requestState: String(asked.result.requestState),
        inputResponses: { [requestKey]: { action: 'accept', content: { approve: true } } },
      })
      const acceptedPayload = jsonOf(accepted.result)
      const deleted = accepted.result.isError !== true && acceptedPayload.deleted === true
      const afterDelete = await callTool(token, host, 'memory_get', { key: noteKey }, { capabilities: caps })
      const elaborationStep = {
        ok: deleted && afterDelete.result.isError === true,
        resultType: askedType,
        requestKey,
        approved: true,
        deleted,
        noteRemoved: afterDelete.result.isError === true,
      }
      if (!elaborationStep.ok) throw new Error(`${host}: elicitation retry failed`)

      // 4. OAuth: discovery + RFC 7591 registration + PKCE login/consent + token.
      const protectedRes = await fetch(`${base}/.well-known/oauth-protected-resource`)
      const protectedBody = (await protectedRes.json()) as Json
      const asRes = await fetch(`${base}/.well-known/oauth-authorization-server`)
      const asBody = (await asRes.json()) as Json
      const redirectUri = `https://${host}.example/callback`
      const regRes = await fetch(`${base}/oauth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: `MCP-AIO Simulator ${host}`,
          redirect_uris: [redirectUri],
          grant_types: ['authorization_code'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
      })
      if (regRes.status !== 201) throw new Error(`${host}: OAuth registration failed: ${regRes.status}`)
      const client = (await regRes.json()) as Json
      const clientId = String(client.client_id)
      const pkce = makePkce()
      const authorizeUrl = new URL(`${base}/authorize`)
      authorizeUrl.searchParams.set('response_type', 'code')
      authorizeUrl.searchParams.set('client_id', clientId)
      authorizeUrl.searchParams.set('redirect_uri', redirectUri)
      authorizeUrl.searchParams.set('scope', 'mcp:call')
      authorizeUrl.searchParams.set('state', `state-${host}`)
      authorizeUrl.searchParams.set('code_challenge', pkce.challenge)
      authorizeUrl.searchParams.set('code_challenge_method', 'S256')
      authorizeUrl.searchParams.set('resource', `${base}/mcp`)
      const authPage = await fetch(authorizeUrl, { redirect: 'manual' })
      if (authPage.status !== 200) throw new Error(`${host}: authorize page failed: ${authPage.status}`)
      const authRequestId = extractRequestId(await authPage.text())
      const login = await fetch(`${base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: authRequestId, passcode }).toString(),
        redirect: 'manual',
      })
      if (login.status !== 303) throw new Error(`${host}: OAuth login failed: ${login.status}`)
      const cookie = cookieFrom(login)
      const consentLocation = login.headers.get('location') ?? ''
      const consentPage = await fetch(`${base}${consentLocation}`, { headers: { Cookie: cookie } })
      if (consentPage.status !== 200) throw new Error(`${host}: consent page failed: ${consentPage.status}`)
      const consentRequestId = extractRequestId(await consentPage.text())
      const approve = await fetch(`${base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
        body: new URLSearchParams({ request_id: consentRequestId, decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      const callback = redirectUrl(approve)
      const code = callback.searchParams.get('code')
      if (callback.searchParams.get('state') !== `state-${host}` || !code) {
        throw new Error(`${host}: OAuth consent redirect is missing code/state`)
      }
      const tokenRes = await fetch(`${base}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          code_verifier: pkce.verifier,
          resource: `${base}/mcp`,
        }).toString(),
        redirect: 'manual',
      })
      if (tokenRes.status !== 200) throw new Error(`${host}: OAuth token exchange failed: ${tokenRes.status}`)
      const tokenBody = (await tokenRes.json()) as Json
      const oauthToken = String(tokenBody.access_token ?? '')
      if (!oauthToken.startsWith('aenv_')) throw new Error(`${host}: OAuth token is missing`)
      const oauthList = await mcp(oauthToken, 'tools/list', {}, host, { capabilities: caps })
      const oauthRead = await callTool(oauthToken, host, 'env_overview', {}, { capabilities: caps })
      const oauthStep = {
        ok: protectedRes.status === 200 &&
          asRes.status === 200 &&
          Array.isArray(asBody.code_challenge_methods_supported) &&
          asBody.code_challenge_methods_supported.includes('S256') &&
          oauthList.status === 200 &&
          oauthRead.status === 200 &&
          oauthRead.result.isError !== true,
        protectedResource: protectedRes.status === 200 && Boolean(protectedBody.authorization_servers),
        authorizationServer: asRes.status === 200 && typeof asBody.token_endpoint === 'string',
        pkceS256: Array.isArray(asBody.code_challenge_methods_supported) &&
          asBody.code_challenge_methods_supported.includes('S256'),
        registration: regRes.status === 201,
        login: login.status === 303,
        consent: consentPage.status === 200 && Boolean(code),
        token: oauthToken.startsWith('aenv_'),
        scope: String(tokenBody.scope ?? ''),
        toolsListed: oauthList.status === 200 && ((oauthList.result.tools as unknown[] | undefined)?.length ?? 0) > 0,
        readCall: oauthRead.status === 200 && oauthRead.result.isError !== true,
      }
      if (!oauthStep.ok || oauthStep.scope !== 'mcp:call') throw new Error(`${host}: OAuth flow failed: ${JSON.stringify(oauthStep)}`)

      // 5. Events: SSE subscription + webhook subscription + feedback event.
      const controller = new AbortController()
      const streamRes = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': 'events/stream',
          'Mcp-Name': 'feedback.created',
        },
        signal: controller.signal,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'events/stream',
          params: {
            name: 'feedback.created',
            cursor: null,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: `mcp-aio-simulator/${host}`, version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': caps,
            },
          },
        }),
      })
      if (streamRes.status !== 200 || !(streamRes.headers.get('content-type') ?? '').includes('text/event-stream')) {
        throw new Error(`${host}: events/stream failed: ${streamRes.status}`)
      }
      const frames: Json[] = []
      let streamDone = false
      const reader = streamRes.body!.getReader()
      const decoder = new TextDecoder()
      void (async () => {
        let buffer = ''
        try {
          for (;;) {
            const chunk = await reader.read()
            if (chunk.done) break
            buffer += decoder.decode(chunk.value, { stream: true })
            let boundary = buffer.indexOf('\n\n')
            while (boundary >= 0) {
              const frame = buffer.slice(0, boundary)
              buffer = buffer.slice(boundary + 2)
              const data = frame
                .split('\n')
                .filter((line) => line.startsWith('data:'))
                .map((line) => line.slice(5).trim())
                .join('\n')
              if (data) {
                try {
                  frames.push(JSON.parse(data) as Json)
                } catch {
                  // keepalive frame
                }
              }
              boundary = buffer.indexOf('\n\n')
            }
          }
        } catch {
          // aborted at the end of the host step
        } finally {
          streamDone = true
        }
      })()
      const waitForFrame = async (predicate: (frame: Json) => boolean, timeoutMs = 8_000): Promise<Json> => {
        const started = Date.now()
        for (;;) {
          const found = frames.find(predicate)
          if (found) return found
          if (streamDone) throw new Error(`${host}: stream ended before the expected frame`)
          if (Date.now() - started > timeoutMs) throw new Error(`${host}: timed out waiting for a stream frame`)
          await new Promise((resolveWait) => setTimeout(resolveWait, 20))
        }
      }
      try {
        const active = await waitForFrame((frame) => frame.method === 'notifications/events/active')
        const subscriptionId = active.params?._meta?.['io.modelcontextprotocol/subscriptionId']
        const webhook = await mcp(token, 'events/subscribe', { name: 'feedback.created', url: webhookUrl }, host, {
          name: 'feedback.created',
          capabilities: caps,
        })
        const webhookSubscriptionId = String(webhook.result.subscription?.id ?? '')
        const webhookSubscribed = webhook.status === 200 &&
          !webhook.error &&
          Boolean(webhookSubscriptionId) &&
          typeof webhook.result.secret === 'string'
        if (!webhookSubscribed) throw new Error(`${host}: events/subscribe failed: ${JSON.stringify(webhook.error ?? webhook.result)}`)
        const feedback = await callTool(token, host, 'submit_feedback', {
          type: 'bug',
          message: `external agent simulator feedback from ${host}`,
          tool: 'fs_read',
        }, { query: 'profile=gateway', capabilities: caps })
        const feedbackId = String(jsonOf(feedback.result).id ?? '')
        if (!feedbackId) throw new Error(`${host}: submit_feedback returned no id`)
        const eventFrame = await waitForFrame(
          (frame) => frame.method === 'notifications/events/event' && frame.params?.data?.feedbackId === feedbackId,
        )
        const unsubscribed = await mcp(token, 'events/unsubscribe', { id: webhookSubscriptionId }, host, {
          name: 'feedback.created',
          capabilities: caps,
        })
        const webhookUnsubscribed = unsubscribed.status === 200 &&
          !unsubscribed.error &&
          unsubscribed.result.removed === true
        const eventsStep = {
          ok: typeof subscriptionId === 'string' &&
            eventFrame.params?.name === 'feedback.created' &&
            webhookSubscribed &&
            webhookUnsubscribed,
          streamActive: typeof subscriptionId === 'string',
          subscriptionId: typeof subscriptionId === 'string',
          eventReceived: eventFrame.params?.name === 'feedback.created',
          webhookSubscribed,
          webhookUnsubscribed,
        }
        if (!eventsStep.ok) throw new Error(`${host}: events step failed: ${JSON.stringify(eventsStep)}`)
        const hostOk = listStep.ok && callStep.ok && appsStep.ok && elaborationStep.ok && oauthStep.ok && eventsStep.ok
        hosts.push({
          host,
          client: `mcp-aio-simulator/${host}`,
          profile: 'full',
          steps: {
            list: listStep,
            call: callStep,
            mcpApps: appsStep,
            elicitation: elaborationStep,
            oauth: oauthStep,
            events: eventsStep,
          },
          ok: hostOk,
        })
      } finally {
        controller.abort()
        try {
          await reader.cancel()
        } catch {
          // stream already closed
        }
      }
    }

    const report: SimulationReport = {
      format: 'mcp-aio-external-agent-simulation-v1',
      protocolVersion: MODERN,
      hosts,
      summary: {
        hosts: hosts.length,
        okHosts: hosts.filter((host) => host.ok).length,
        allOk: hosts.length === SIMULATED_HOSTS.length && hosts.every((host) => host.ok),
        steps: ['list', 'call', 'mcpApps', 'elicitation', 'oauth', 'events'],
      },
    }
    if (!report.summary.allOk) throw new Error('external agent simulation did not pass every host')
    return report
  } catch (error) {
    if (stderr.length > 0) {
      process.stderr.write(`simulator server stderr:\n${stderr.join('')}\n`)
    }
    throw error
  } finally {
    if (receiver) {
      receiver.closeAllConnections?.()
      await new Promise<void>((done) => receiver!.close(() => done()))
    }
    if (server && server.exitCode === null) {
      const running = server
      await new Promise<void>((done) => {
        const timer = setTimeout(() => {
          running.kill('SIGKILL')
          done()
        }, 5000)
        running.once('exit', () => {
          clearTimeout(timer)
          done()
        })
        running.kill('SIGTERM')
      })
    }
    if (!options.keepTemp) {
      await rm(home, { recursive: true, force: true })
      await rm(workspace, { recursive: true, force: true })
    }
  }
}

export async function writeSimulationReport(report: SimulationReport): Promise<string> {
  const path = join(consoleRoot, REPORT_REL)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  return path
}

export async function readSimulationReport(): Promise<SimulationReport> {
  const path = join(consoleRoot, REPORT_REL)
  return JSON.parse(await readFile(path, 'utf8')) as SimulationReport
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  const report = await runExternalAgentSimulation()
  const path = await writeSimulationReport(report)
  process.stdout.write(
    `PASS external agent simulation: hosts=${report.summary.hosts} ok=${report.summary.okHosts} report=${path}\n`,
  )
}

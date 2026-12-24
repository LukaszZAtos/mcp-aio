/**
 * Pending outbound OAuth flows (MCP-OAUTH-CLIENT-1): the half-finished authorizations between
 * "here is the URL to open" and "here is the code that came back".
 *
 * The state and the PKCE verifier are the two things that must survive between those two calls, and
 * neither can live in the tool's return value alone: the operator opens a browser, so the process
 * that asked may not be the process that receives the code. A file gives that, and a TTL keeps a
 * forgotten flow from being redeemed a week later.
 *
 * Deliberately not in the SecretStore: a pending flow is not a credential yet, and putting the
 * verifier there would make it look like one. It is discarded when used, so a replayed callback
 * fails instead of silently minting a second token.
 */
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export const OAUTH_PENDING_TTL_MS = 10 * 60_000

export interface PendingOAuthFlow {
  state: string
  serverName: string
  serverUrl: string
  resource: string
  authorizationServer: string
  authorizationEndpoint: string
  tokenEndpoint: string
  clientId: string
  redirectUri: string
  codeVerifier: string
  scopes: string[]
  createdAt: string
  expiresAt: string
}

interface PendingFile {
  version: 1
  flows: PendingOAuthFlow[]
}

export class OAuthPendingStore {
  private readonly file: string
  private readonly lockDir: string

  constructor(home: string) {
    this.file = join(home, 'oauth', 'pending.json')
    this.lockDir = join(home, 'oauth', '.locks')
  }

  get filePath(): string {
    return this.file
  }

  private async load(): Promise<PendingFile> {
    const raw = await readTextFile(this.file)
    if (!raw) return { version: 1, flows: [] }
    try {
      const parsed = JSON.parse(raw) as Partial<PendingFile>
      const flows = Array.isArray(parsed.flows) ? parsed.flows.filter((flow): flow is PendingOAuthFlow => Boolean(flow && typeof flow.state === 'string')) : []
      return { version: 1, flows }
    } catch {
      return { version: 1, flows: [] }
    }
  }

  private live(flows: PendingOAuthFlow[], nowMs: number): PendingOAuthFlow[] {
    return flows.filter((flow) => {
      const expires = Date.parse(flow.expiresAt)
      return Number.isFinite(expires) ? expires > nowMs : false
    })
  }

  async put(flow: Omit<PendingOAuthFlow, 'state' | 'createdAt' | 'expiresAt'> & { state?: string }): Promise<PendingOAuthFlow> {
    return withLock(this.lockDir, 'oauth-pending', async () => {
      await ensureDir(dirname(this.file))
      const nowMs = Date.now()
      const data = await this.load()
      const stored: PendingOAuthFlow = {
        ...flow,
        state: flow.state ?? randomBytes(24).toString('base64url'),
        createdAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + OAUTH_PENDING_TTL_MS).toISOString(),
      }
      const flows = [...this.live(data.flows, nowMs), stored]
      await writeFileAtomic(this.file, `${JSON.stringify({ version: 1, flows }, null, 2)}\n`)
      return stored
    })
  }

  /** Removes and returns the flow: a state may be redeemed exactly once. */
  async consume(state: string): Promise<PendingOAuthFlow | null> {
    return withLock(this.lockDir, 'oauth-pending', async () => {
      const nowMs = Date.now()
      const data = await this.load()
      const live = this.live(data.flows, nowMs)
      const found = live.find((flow) => flow.state === state) ?? null
      if (!found) {
        // Persist the pruned list: an expired flow must not linger in the file after a miss.
        if (live.length !== data.flows.length) {
          await ensureDir(dirname(this.file))
          await writeFileAtomic(this.file, `${JSON.stringify({ version: 1, flows: live }, null, 2)}\n`)
        }
        return null
      }
      const remaining = live.filter((flow) => flow.state !== state)
      await ensureDir(dirname(this.file))
      await writeFileAtomic(this.file, `${JSON.stringify({ version: 1, flows: remaining }, null, 2)}\n`)
      return found
    })
  }

  async list(): Promise<Array<Pick<PendingOAuthFlow, 'state' | 'serverName' | 'expiresAt'>>> {
    const data = await this.load()
    return this.live(data.flows, Date.now()).map((flow) => ({
      state: flow.state,
      serverName: flow.serverName,
      expiresAt: flow.expiresAt,
    }))
  }
}

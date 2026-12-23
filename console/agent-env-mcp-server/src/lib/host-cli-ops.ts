import { createHash, randomUUID } from 'node:crypto'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile } from './fsx.js'
import { probeHostCli, type HostCliProbeResult } from './host-cli-probe.js'
import { withLock } from './lock.js'
import type { fetchGuarded } from './ssrf.js'

export const UPDATABLE_HOST_CLIS = {
  claude: { npmPackage: '@anthropic-ai/claude-code', timeoutMs: 60_000 },
  codex: { npmPackage: '@openai/codex', timeoutMs: 60_000 },
} as const

export type UpdatableHostCli = keyof typeof UPDATABLE_HOST_CLIS

const SEMVER_EXACT_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/
const FORBIDDEN_APPROVAL_SOURCES = new Set(['catalog', 'skill', 'remote_skill', 'untrusted'])

export type HostCliOpStatus = 'planned' | 'already_at_target' | 'verified' | 'mismatch'

export interface HostCliOpRecord {
  opId: string
  idempotencyKey: string
  hostId: string
  tool: UpdatableHostCli
  npmPackage: string
  currentVersion: string | null
  targetVersion: string
  commandPreview: string[]
  timeoutMs: number
  requiresApproval: true
  approvalSource: 'operator_admin'
  catalogSelfApprovalAllowed: false
  planHash: string
  status: HostCliOpStatus
  createdAt: string
  verifiedAt: string | null
  proofVersion: string | null
  replayed: boolean
}

export class HostCliOpError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message)
    this.name = 'HostCliOpError'
  }
}

function isUpdatableCli(tool: string): tool is UpdatableHostCli {
  return Object.prototype.hasOwnProperty.call(UPDATABLE_HOST_CLIS, tool)
}

function computePlanHash(parts: {
  hostId: string
  tool: UpdatableHostCli
  npmPackage: string
  targetVersion: string
  commandPreview: string[]
}): string {
  return createHash('sha256')
    .update(`${parts.hostId}|${parts.tool}|${parts.npmPackage}|${parts.targetVersion}|${parts.commandPreview.join(' ')}`)
    .digest('hex')
    .slice(0, 32)
}

function parseLedgerLines(raw: string | null): HostCliOpRecord[] {
  if (!raw) return []
  const byOpId = new Map<string, HostCliOpRecord>()
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as HostCliOpRecord
      if (parsed && typeof parsed.opId === 'string' && typeof parsed.idempotencyKey === 'string') {
        byOpId.set(parsed.opId, parsed)
      }
    } catch {
      // Ignore damaged/truncated JSONL lines without losing valid ledger records.
    }
  }
  return [...byOpId.values()]
}

export class HostCliOpLedger {
  private readonly filePath: string
  private readonly locksDir: string

  constructor(private readonly homeDir: string) {
    this.filePath = join(homeDir, 'host-cli-ops.jsonl')
    this.locksDir = join(homeDir, '.locks')
  }

  async listOperations(limit = 50): Promise<HostCliOpRecord[]> {
    const raw = await readTextFile(this.filePath)
    const records = parseLedgerLines(raw)
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return records.slice(0, Math.max(1, Math.min(limit, 200)))
  }

  async planOperation(opts: {
    tool: string
    targetVersion?: string
    hostId?: string
    idempotencyKey?: string
    approvalSource?: string
    fetchFn?: typeof fetchGuarded
    probeFn?: (args: { tools: string[]; checkUpdates: boolean; fetchFn?: typeof fetchGuarded }) => Promise<HostCliProbeResult>
  }): Promise<HostCliOpRecord> {
    const approvalSource = (opts.approvalSource ?? 'operator_admin').trim().toLowerCase()
    if (FORBIDDEN_APPROVAL_SOURCES.has(approvalSource)) {
      throw new HostCliOpError(
        'Catalog instructions cannot approve or schedule host CLI operations.',
        403,
      )
    }
    const tool = opts.tool.trim().toLowerCase()
    if (!isUpdatableCli(tool)) {
      throw new HostCliOpError(
        `Tool "${opts.tool}" is not on the updatable CLI allowlist (${Object.keys(UPDATABLE_HOST_CLIS).join(', ')}).`,
        400,
      )
    }
    const rawTarget = (opts.targetVersion ?? 'latest').trim()
    if (rawTarget !== 'latest' && !SEMVER_EXACT_RE.test(rawTarget)) {
      throw new HostCliOpError(
        `Invalid targetVersion "${rawTarget}". Expected exact semver (e.g. 2.1.357) or "latest".`,
        400,
      )
    }
    const hostId = (opts.hostId ?? 'local').trim().slice(0, 80) || 'local'
    const spec = UPDATABLE_HOST_CLIS[tool]
    const idempotencyKey =
      opts.idempotencyKey?.trim().slice(0, 120) ||
      `${hostId}:${tool}:${rawTarget}`

    return withLock(this.locksDir, 'host-cli-ops', async () => {
      await ensureDir(this.homeDir)
      const existing = parseLedgerLines(await readTextFile(this.filePath))
      const replay = existing.find(
        (rec) => rec.hostId === hostId && rec.tool === tool && rec.idempotencyKey === idempotencyKey,
      )
      if (replay) {
        return { ...replay, replayed: true }
      }

      const runProbe = opts.probeFn ?? probeHostCli
      const probe = await runProbe({
        tools: [tool],
        checkUpdates: rawTarget === 'latest',
        fetchFn: opts.fetchFn,
      })
      const entry = probe.tools[0]
      const currentVersion = entry?.installedVersion ?? null
      const resolvedTarget = rawTarget === 'latest'
        ? (entry?.latestVersion ?? 'latest')
        : rawTarget

      const commandPreview = [
        'npm',
        'install',
        '-g',
        `${spec.npmPackage}@${resolvedTarget}`,
      ]
      const planHash = computePlanHash({
        hostId,
        tool,
        npmPackage: spec.npmPackage,
        targetVersion: resolvedTarget,
        commandPreview,
      })
      const alreadyAtTarget =
        currentVersion !== null &&
        resolvedTarget !== 'latest' &&
        currentVersion === resolvedTarget

      const record: HostCliOpRecord = {
        opId: `hco_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        idempotencyKey,
        hostId,
        tool,
        npmPackage: spec.npmPackage,
        currentVersion,
        targetVersion: resolvedTarget,
        commandPreview,
        timeoutMs: spec.timeoutMs,
        requiresApproval: true,
        approvalSource: 'operator_admin',
        catalogSelfApprovalAllowed: false,
        planHash,
        status: alreadyAtTarget ? 'already_at_target' : 'planned',
        createdAt: new Date().toISOString(),
        verifiedAt: alreadyAtTarget ? new Date().toISOString() : null,
        proofVersion: alreadyAtTarget ? currentVersion : null,
        replayed: false,
      }
      await appendFile(this.filePath, `${JSON.stringify(record)}\n`, 'utf8')
      return record
    })
  }

  async verifyOperation(
    opId: string,
    opts?: {
      probeFn?: (args: { tools: string[]; checkUpdates: boolean }) => Promise<HostCliProbeResult>
    },
  ): Promise<{
    verified: boolean
    record: HostCliOpRecord
    proof: {
      hostId: string
      tool: UpdatableHostCli
      installedVersion: string | null
      targetVersion: string
      checkedAt: string
    }
  } | null> {
    return withLock(this.locksDir, 'host-cli-ops', async () => {
      await ensureDir(this.homeDir)
      const records = parseLedgerLines(await readTextFile(this.filePath))
      const op = records.find((r) => r.opId === opId)
      if (!op) return null

      const runProbe = opts?.probeFn ?? probeHostCli
      const probe = await runProbe({ tools: [op.tool], checkUpdates: false })
      const liveVersion = probe.tools[0]?.installedVersion ?? null
      const checkedAt = new Date().toISOString()
      const matchesTarget =
        liveVersion !== null &&
        op.targetVersion !== 'latest' &&
        liveVersion === op.targetVersion

      const updated: HostCliOpRecord = {
        ...op,
        status: matchesTarget ? 'verified' : 'mismatch',
        verifiedAt: checkedAt,
        proofVersion: liveVersion,
        replayed: false,
      }
      await appendFile(this.filePath, `${JSON.stringify(updated)}\n`, 'utf8')

      return {
        verified: matchesTarget,
        record: updated,
        proof: {
          hostId: op.hostId,
          tool: op.tool,
          installedVersion: liveVersion,
          targetVersion: op.targetVersion,
          checkedAt,
        },
      }
    })
  }
}

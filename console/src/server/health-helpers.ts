// R571: health, feedback-read and code-health helper functions moved out of
// server-core.ts.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Client } from '@modelcontextprotocol/client'
import type { GitService } from '../../agent-env-mcp-server/src/git/service.js'
import type { FeedbackEntry } from '../../agent-env-mcp-server/src/store/feedback.js'
import { markUntrustedObject } from '../../agent-env-mcp-server/src/lib/untrusted.js'
import { shippedAsset, consoleRoot } from '../../agent-env-mcp-server/src/lib/asset-paths.js'
import { CODE_HEALTH_ACTIONS } from '../../agent-env-mcp-server/src/lib/code-health-constants.js'

const loadCodeIntelForHealth = () => import('../../agent-env-mcp-server/src/lib/code-intel.js')

export async function createMcpClient(options: ConstructorParameters<typeof import('@modelcontextprotocol/client').Client>[0]): Promise<Client> {
  const { Client } = await import('@modelcontextprotocol/client')
  return new Client(options)
}

/** R110: every untrusted feedback read view goes through the shared content boundary. */
export function markFeedbackEntryForRead(entry: FeedbackEntry): FeedbackEntry & { _untrustedContent?: Record<string, unknown> } {
  return markUntrustedObject(entry as unknown as Record<string, unknown>, {
    surface: 'feedback',
    identifier: `feedback:${entry.id}`,
    reviewed: entry.reviewStatus === 'reviewed',
    suspicious: entry.suspicious,
    hashSource: entry.message,
  }) as unknown as FeedbackEntry & { _untrustedContent?: Record<string, unknown> }
}

// R461: the health and cost view reads the measured profile report and runs the
// same code-health analyzer the code_health tool uses, without adding a tool.
const PROFILE_COST_ARTIFACT = 'profile-token-cost.generated.json'

export interface ProfileCostArtifactRow {
  id: string
  tools: number
  pages: number | null
  jsonChars: number | null
  estimatedTokens: number
  descriptionChars: number | null
}

export interface ProfileCostArtifact {
  available: boolean
  reason: 'report-missing' | 'report-invalid' | null
  generatedAt: string | null
  source: string | null
  tokenEstimate: string | null
  profiles: ProfileCostArtifactRow[]
}

export function readProfileTokenCostArtifact(): ProfileCostArtifact {
  const candidates = [
    shippedAsset(`docs/${PROFILE_COST_ARTIFACT}`),
    resolve(consoleRoot(), '..', 'src', PROFILE_COST_ARTIFACT),
    resolve(process.cwd(), 'src', PROFILE_COST_ARTIFACT),
    resolve(process.cwd(), '..', 'src', PROFILE_COST_ARTIFACT),
  ]
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) {
    return {
      available: false,
      reason: 'report-missing',
      generatedAt: null,
      source: null,
      tokenEstimate: null,
      profiles: [],
    }
  }
  try {
    const parsed = JSON.parse(readFileSync(found, 'utf8')) as {
      generatedAt?: unknown
      source?: unknown
      tokenEstimate?: unknown
      profiles?: unknown
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.profiles)) throw new Error('profiles')
    const rows: ProfileCostArtifactRow[] = []
    for (const raw of parsed.profiles) {
      if (!raw || typeof raw !== 'object') throw new Error('row')
      const row = raw as Record<string, unknown>
      const id = typeof row.id === 'string' ? row.id.trim() : ''
      const tools = typeof row.tools === 'number' && Number.isFinite(row.tools) ? row.tools : null
      const estimatedTokens =
        typeof row.estimatedTokens === 'number' && Number.isFinite(row.estimatedTokens) ? row.estimatedTokens : null
      if (!id || tools === null || estimatedTokens === null) throw new Error('row')
      rows.push({
        id,
        tools,
        pages: typeof row.pages === 'number' && Number.isFinite(row.pages) ? row.pages : null,
        jsonChars: typeof row.jsonChars === 'number' && Number.isFinite(row.jsonChars) ? row.jsonChars : null,
        estimatedTokens,
        descriptionChars:
          typeof row.descriptionChars === 'number' && Number.isFinite(row.descriptionChars) ? row.descriptionChars : null,
      })
    }
    rows.sort((a, b) => a.estimatedTokens - b.estimatedTokens || a.id.localeCompare(b.id))
    return {
      available: true,
      reason: null,
      generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : null,
      source: typeof parsed.source === 'string' ? parsed.source : null,
      tokenEstimate: typeof parsed.tokenEstimate === 'string' ? parsed.tokenEstimate : null,
      profiles: rows,
    }
  } catch {
    return {
      available: false,
      reason: 'report-invalid',
      generatedAt: null,
      source: null,
      tokenEstimate: null,
      profiles: [],
    }
  }
}

export function isValidChangedSinceRef(ref: string): boolean {
  return (
    ref.length > 0 &&
    ref.length <= 200 &&
    !ref.startsWith('-') &&
    !ref.includes('..') &&
    /^[A-Za-z0-9_./~^@{}+-]+$/.test(ref)
  )
}

export async function changedFilesForHealthRef(git: GitService, ref: string): Promise<Set<string>> {
  if (!(await git.isRepo())) throw new Error('NOT_A_GIT_REPO')
  const paths = new Set<string>()
  for (const options of [{ range: `${ref}..HEAD` }, { staged: true }, {}] as const) {
    const diff = await git.rangeDiff(options)
    for (const change of ((await loadCodeIntelForHealth()).parseUnifiedDiff)(diff)) {
      paths.add(change.path)
      if (change.oldPath) paths.add(change.oldPath)
    }
  }
  return paths
}

export function unavailableCodeHealthActions(): Record<string, { count: null; truncated: boolean; available: boolean }> {
  return Object.fromEntries(
    CODE_HEALTH_ACTIONS.map((action) => [action, { count: null, truncated: false, available: false }]),
  )
}

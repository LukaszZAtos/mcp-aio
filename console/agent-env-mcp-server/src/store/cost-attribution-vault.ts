import { includeEvictions, type DailyUsage, type ActivityHistory } from './daily-usage.js'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { withLock } from '../lib/lock.js'
import { readJsonStateFile } from '../lib/json-store.js'

import { readTextFile, writeFileAtomic } from '../lib/fsx.js'
import type { CollaborationStore } from './collaborations.js'
import type { DojoScheduleStore } from './dojo-scheduler.js'
import type { MemoryStore } from './memory.js'
import type { OrchestratorStore } from './orchestrator.js'
import type { RunStore } from './runs.js'
import type { TraceStore } from './traces.js'
import type { WorkflowStore } from './workflows.js'

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  const raw = await readTextFile(filePath)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await writeFileAtomic(filePath, JSON.stringify(data, null, 2))
}

export type KnowledgeVaultCategory =
  'security_finding' | 'architecture_decision' | 'verified_protocol' | 'domain_invariant' | 'incident_postmortem'

export interface KnowledgeVaultVersionRecord {
  version: number
  versionId: string
  content: string
  summary: string
  verifiedByAgent: string
  sourceRunId: string | null
  sourceSessionId: string | null
  sourceMemoryKey: string | null
  evidenceRefs: string[]
  contentSha256: string
  previousVersionSha256: string | null
  committedAt: string
}

export interface KnowledgeVaultEntry {
  slug: string
  title: string
  category: KnowledgeVaultCategory
  tags: string[]
  projectId: string | null
  latestVersion: number
  latestVersionId: string
  latestSha256: string
  immutable: true
  createdAt: string
  updatedAt: string
  versions: KnowledgeVaultVersionRecord[]
}

export interface KnowledgeVaultIntegrityFinding {
  slug: string
  versionId: string
  status: 'verified' | 'hash_mismatch' | 'broken_parent_chain'
  expectedSha256: string
  computedSha256: string
  detail: string
}

export interface KnowledgeVaultIntegrityReport {
  verifiedAt: string
  totalEntries: number
  totalVersionsChecked: number
  intact: boolean
  findings: KnowledgeVaultIntegrityFinding[]
}

interface KnowledgeVaultFile {
  version: 1
  entries: KnowledgeVaultEntry[]
}

function computeVaultVersionSha256(input: {
  slug: string
  version: number
  content: string
  previousVersionSha256: string | null
}): string {
  const canonical = JSON.stringify({
    slug: input.slug,
    version: input.version,
    content: input.content,
    previousVersionSha256: input.previousVersionSha256,
  })
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

function slugifyVaultKey(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 100) || 'vault-chunk'
  )
}

function buildBaselineKnowledgeVaultEntries(): KnowledgeVaultEntry[] {
  const seeds: Array<{
    slug: string
    title: string
    category: KnowledgeVaultCategory
    tags: string[]
    projectId: string | null
    verifiedByAgent: string
    sourceRunId: string | null
    sourceSessionId: string | null
    sourceMemoryKey: string | null
    evidenceRefs: string[]
    committedAt: string
    summary: string
    content: string
    v2?: {
      verifiedByAgent: string
      sourceRunId: string | null
      evidenceRefs: string[]
      committedAt: string
      summary: string
      content: string
    }
  }> = [
    {
      slug: 'mcp-gateway-progressive-discovery-invariant',
      title: 'MCP progressive gateway protocol (3 meta-tools = 195 tokens per turn)',
      category: 'architecture_decision',
      tags: ['mcp-gateway', 'context-window', 'finops', 'cursor-limit'],
      projectId: 'proj_mcp_platform_core',
      verifiedByAgent: 'architect-alpha',
      sourceRunId: 'run_gateway_bench_01',
      sourceSessionId: 'ses_arch_gateway',
      sourceMemoryKey: 'architecture/mcp-progressive-gateway',
      evidenceRefs: ['trc_gateway_profile_bench', 'agent-env-mcp-server/src/tools/gateway.ts'],
      committedAt: '2026-11-28T10:15:00.000Z',
      summary:
        'Exposing only tool_search, tool_dispatch and code_mode_exec cuts schema overhead by 98.3% against the full profile.',
      content: [
        '# Architectural Invariant: MCP Progressive Gateway (`?profile=gateway`)',
        '',
        '## Rationale and evidence',
        '- The full catalogue of more than 165 tools generates about 11500 schema tokens in every model turn.',
        '- The `?profile=gateway` profile registers only 3 meta-tools in `tools/list`: `tool_search`, `tool_dispatch`, `code_mode_exec` (~195 tokens per turn).',
        '',
        '## Rule enforced between runs',
        '1. An agent that connects through `/mcp?profile=gateway` discovers tools lazily with `tool_search`.',
        '2. `tool_dispatch` enforces the token permission ceiling (`dispatchCeilingGroups`), blocking permission bypass.',
      ].join('\n'),
      v2: {
        verifiedByAgent: 'security-delta',
        sourceRunId: 'run_gateway_audit_02',
        evidenceRefs: ['trc_gateway_quarantine_check', 'agent-env-mcp-server/src/runtime.ts'],
        committedAt: '2026-12-03T14:20:00.000Z',
        summary:
          'Extended guarantee v2 to exclude quarantined bridges with drift_detected and to enforce X-MCP-Token-Policy-Clamped.',
        content: [
          '# Architectural Invariant: MCP Progressive Gateway (`?profile=gateway`) — Version v2',
          '',
          '## Rationale and evidence',
          '- The full catalogue of more than 165 tools generates about 11500 schema tokens in every model turn.',
          '- The `?profile=gateway` profile registers only 3 meta-tools in `tools/list`: `tool_search`, `tool_dispatch`, `code_mode_exec` (~195 tokens per turn).',
          '',
          '## Rule enforced between runs (v2)',
          '1. An agent that connects through `/mcp?profile=gateway` discovers tools lazily with `tool_search`.',
          '2. `tool_dispatch` strictly enforces the token permission ceiling (`dispatchCeilingGroups` + the `X-MCP-Token-Policy-Clamped` header).',
          '3. External MCP Bridge servers with status `drift_detected` are cut from the `tool_search` index until the SHA-256 re-pin is approved.',
        ].join('\n'),
      },
    },
    {
      slug: 'sandbox-zero-io-and-secret-scrub-contract',
      title: 'Sandbox isolation: zero-I/O V8 VM and secret scrubbing from process.env',
      category: 'security_finding',
      tags: ['sandbox', 'security', 'zero-io', 'secret-redaction'],
      projectId: 'proj_security_hardening',
      verifiedByAgent: 'security-delta',
      sourceRunId: 'run_sandbox_audit_04',
      sourceSessionId: 'ses_sec_sandbox',
      sourceMemoryKey: 'security/sandbox-isolation-rules',
      evidenceRefs: ['trc_sandbox_vm_eval_01', 'agent-env-mcp-server/src/store/sandboxes.ts'],
      committedAt: '2026-12-01T09:40:00.000Z',
      summary:
        'Every SandboxStore execution separates the binary from the argument array (shell: false) and strips API keys and tokens from process.env.',
      content: [
        '# Confirmed security contract: SandboxStore execution isolation',
        '',
        '## Verification',
        '- The `program-args` mode starts processes only through `spawn(program, args, { shell: false })` with an explicit binary allowlist.',
        '- The `buildScrubbedSandboxEnv` function removes every variable containing `KEY`, `TOKEN`, `SECRET` or `PASSWORD` and sets `SANDBOX_ISOLATED=1`.',
        '- The `js-vm` mode uses a clean `vm.createContext` with no `process`, `require`, `fs` or network access.',
      ].join('\n'),
    },
    {
      slug: 'ed25519-snapshot-chain-and-approval-binding',
      title: 'Ed25519 snapshot cryptographic continuity and approval binding by paramsHash SHA-256',
      category: 'domain_invariant',
      tags: ['ed25519', 'sha256', 'approvals', 'immutability'],
      projectId: 'proj_security_hardening',
      verifiedByAgent: 'tester-gamma',
      sourceRunId: 'run_crypto_verify_07',
      sourceSessionId: 'ses_crypto_chain',
      sourceMemoryKey: null,
      evidenceRefs: ['trc_snapshot_verify_07', 'agent-env-mcp-server/src/store/snapshots.ts'],
      committedAt: '2026-12-04T16:05:00.000Z',
      summary:
        'No operator approval may be inherited when parameters change (canonical paramsHash SHA-256 and TTL verification).',
      content: [
        '# Domain invariant: approval binding and Ed25519 snapshot chain',
        '',
        '## Cryptographic guarantees',
        '1. An approval in `ApprovalStore` is bound to the canonical `paramsHash` digest (SHA-256), `sessionId`, `tool`, `target` and the `expiresAt` expiry.',
        '2. Changing any call argument produces a different `paramsHash` and forces a new operator decision.',
        '3. Snapshots in `SnapshotStore` keep `previousStateRootHash` and an `Ed25519` signature, blocking restore of a file modified on disk.',
      ].join('\n'),
    },
  ]

  return seeds.map((seed) => {
    const v1Hash = computeVaultVersionSha256({
      slug: seed.slug,
      version: 1,
      content: seed.content,
      previousVersionSha256: null,
    })
    const v1Record: KnowledgeVaultVersionRecord = {
      version: 1,
      versionId: 'v1',
      content: seed.content,
      summary: seed.summary,
      verifiedByAgent: seed.verifiedByAgent,
      sourceRunId: seed.sourceRunId,
      sourceSessionId: seed.sourceSessionId,
      sourceMemoryKey: seed.sourceMemoryKey,
      evidenceRefs: seed.evidenceRefs,
      contentSha256: v1Hash,
      previousVersionSha256: null,
      committedAt: seed.committedAt,
    }
    const versions: KnowledgeVaultVersionRecord[] = [v1Record]
    if (seed.v2) {
      const v2Hash = computeVaultVersionSha256({
        slug: seed.slug,
        version: 2,
        content: seed.v2.content,
        previousVersionSha256: v1Hash,
      })
      versions.push({
        version: 2,
        versionId: 'v2',
        content: seed.v2.content,
        summary: seed.v2.summary,
        verifiedByAgent: seed.v2.verifiedByAgent,
        sourceRunId: seed.v2.sourceRunId,
        sourceSessionId: seed.sourceSessionId,
        sourceMemoryKey: seed.sourceMemoryKey,
        evidenceRefs: seed.v2.evidenceRefs,
        contentSha256: v2Hash,
        previousVersionSha256: v1Hash,
        committedAt: seed.v2.committedAt,
      })
    }
    const latest = versions[versions.length - 1]!
    return {
      slug: seed.slug,
      title: seed.title,
      category: seed.category,
      tags: seed.tags,
      projectId: seed.projectId,
      latestVersion: latest.version,
      latestVersionId: latest.versionId,
      latestSha256: latest.contentSha256,
      immutable: true as const,
      createdAt: v1Record.committedAt,
      updatedAt: latest.committedAt,
      versions,
    }
  })
}

export class KnowledgeVaultStore {
  private readonly filePath: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'knowledge-vault.json')
  }

  private async load(): Promise<KnowledgeVaultFile> {
    const data = await readJsonFile<KnowledgeVaultFile>(this.filePath)
    if (!data || data.version !== 1 || !Array.isArray(data.entries)) {
      const seeded: KnowledgeVaultFile = {
        version: 1,
        entries: buildBaselineKnowledgeVaultEntries(),
      }
      await writeJsonAtomic(this.filePath, seeded)
      return seeded
    }
    return data
  }

  private async save(data: KnowledgeVaultFile): Promise<void> {
    await writeJsonAtomic(this.filePath, data)
  }

  async listEntries(filter?: {
    category?: KnowledgeVaultCategory
    tag?: string
    projectId?: string
    agent?: string
  }): Promise<KnowledgeVaultEntry[]> {
    const data = await this.load()
    return data.entries
      .filter((entry) => {
        if (filter?.category && entry.category !== filter.category) return false
        if (filter?.tag && !entry.tags.includes(filter.tag)) return false
        if (filter?.projectId && entry.projectId !== filter.projectId) return false
        if (
          filter?.agent &&
          !entry.versions.some((v) => v.verifiedByAgent.toLowerCase() === filter.agent!.toLowerCase())
        ) {
          return false
        }
        return true
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async getEntry(
    slug: string,
    version?: number,
  ): Promise<{
    entry: KnowledgeVaultEntry
    selectedVersion: KnowledgeVaultVersionRecord
  } | null> {
    const data = await this.load()
    const normalized = slugifyVaultKey(slug)
    const entry = data.entries.find((e) => e.slug === slug || e.slug === normalized)
    if (!entry) return null
    const selectedVersion =
      version !== undefined
        ? (entry.versions.find((v) => v.version === version) ?? entry.versions[entry.versions.length - 1]!)
        : entry.versions[entry.versions.length - 1]!
    return {
      entry,
      selectedVersion: {
        ...selectedVersion,
        evidenceRefs: [...selectedVersion.evidenceRefs],
      },
    }
  }

  async commitChunk(input: {
    slug?: string
    title: string
    category: KnowledgeVaultCategory
    content: string
    summary?: string
    tags?: string[]
    projectId?: string | null
    verifiedByAgent: string
    sourceRunId?: string | null
    sourceSessionId?: string | null
    sourceMemoryKey?: string | null
    evidenceRefs?: string[]
  }): Promise<{
    entry: KnowledgeVaultEntry
    committedVersion: KnowledgeVaultVersionRecord
    createdNewEntry: boolean
  }> {
    const data = await this.load()
    const slug = slugifyVaultKey(input.slug || input.title)
    const now = new Date().toISOString()
    const cleanContent = input.content.trim()
    const cleanSummary =
      (input.summary ?? '').trim() ||
      cleanContent
        .split('\n')
        .map((line) => line.replace(/^#+\s*/, '').trim())
        .find((line) => line.length > 10)
        ?.slice(0, 220) ||
      input.title

    const existing = data.entries.find((e) => e.slug === slug)
    if (!existing) {
      const sha256 = computeVaultVersionSha256({
        slug,
        version: 1,
        content: cleanContent,
        previousVersionSha256: null,
      })
      const v1: KnowledgeVaultVersionRecord = {
        version: 1,
        versionId: 'v1',
        content: cleanContent,
        summary: cleanSummary,
        verifiedByAgent: input.verifiedByAgent.trim() || 'operator',
        sourceRunId: input.sourceRunId ?? null,
        sourceSessionId: input.sourceSessionId ?? null,
        sourceMemoryKey: input.sourceMemoryKey ?? null,
        evidenceRefs: Array.from(new Set((input.evidenceRefs ?? []).filter(Boolean))),
        contentSha256: sha256,
        previousVersionSha256: null,
        committedAt: now,
      }
      const newEntry: KnowledgeVaultEntry = {
        slug,
        title: input.title.trim(),
        category: input.category,
        tags: Array.from(new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean))),
        projectId: input.projectId ?? null,
        latestVersion: 1,
        latestVersionId: 'v1',
        latestSha256: sha256,
        immutable: true,
        createdAt: now,
        updatedAt: now,
        versions: [v1],
      }
      data.entries.unshift(newEntry)
      await this.save(data)
      return {
        entry: newEntry,
        committedVersion: {
          ...v1,
          evidenceRefs: [...v1.evidenceRefs],
        },
        createdNewEntry: true,
      }
    }

    // Immutable append-only version chain: never overwrite prior versions
    const previousLatest = existing.versions[existing.versions.length - 1]!
    const nextVersionNumber = previousLatest.version + 1
    const nextSha256 = computeVaultVersionSha256({
      slug: existing.slug,
      version: nextVersionNumber,
      content: cleanContent,
      previousVersionSha256: previousLatest.contentSha256,
    })

    const nextVersionRecord: KnowledgeVaultVersionRecord = {
      version: nextVersionNumber,
      versionId: `v${nextVersionNumber}`,
      content: cleanContent,
      summary: cleanSummary,
      verifiedByAgent: input.verifiedByAgent.trim() || 'operator',
      sourceRunId: input.sourceRunId ?? previousLatest.sourceRunId,
      sourceSessionId: input.sourceSessionId ?? previousLatest.sourceSessionId,
      sourceMemoryKey: input.sourceMemoryKey ?? previousLatest.sourceMemoryKey,
      evidenceRefs: Array.from(
        new Set([...(previousLatest.evidenceRefs ?? []), ...(input.evidenceRefs ?? []).filter(Boolean)]),
      ),
      contentSha256: nextSha256,
      previousVersionSha256: previousLatest.contentSha256,
      committedAt: now,
    }

    existing.versions.push(nextVersionRecord)
    existing.title = input.title.trim() || existing.title
    existing.category = input.category || existing.category
    if (input.tags && input.tags.length > 0) {
      existing.tags = Array.from(new Set([...existing.tags, ...input.tags.map((t) => t.trim()).filter(Boolean)]))
    }
    if (input.projectId !== undefined) {
      existing.projectId = input.projectId
    }
    existing.latestVersion = nextVersionNumber
    existing.latestVersionId = nextVersionRecord.versionId
    existing.latestSha256 = nextSha256
    existing.updatedAt = now

    await this.save(data)
    return {
      entry: existing,
      committedVersion: {
        ...nextVersionRecord,
        evidenceRefs: [...nextVersionRecord.evidenceRefs],
      },
      createdNewEntry: false,
    }
  }

  async promoteFromMemory(
    memoryStore: MemoryStore,
    input: {
      memoryKey: string
      slug?: string
      title?: string
      category?: KnowledgeVaultCategory
      projectId?: string | null
      verifiedByAgent: string
      sourceRunId?: string | null
      evidenceRefs?: string[]
    },
  ): Promise<{
    entry: KnowledgeVaultEntry
    committedVersion: KnowledgeVaultVersionRecord
    createdNewEntry: boolean
    promotedMemoryKey: string
  }> {
    const mem = await memoryStore.get(input.memoryKey)
    if (!mem) {
      throw new Error(`No working memory key '${input.memoryKey}' to promote to the knowledge vault.`)
    }
    const slug = slugifyVaultKey(input.slug || input.memoryKey)
    const title = (input.title ?? '').trim() || `Verified knowledge from memory: ${mem.key}`
    const category: KnowledgeVaultCategory = input.category ?? 'verified_protocol'
    const outcome = await this.commitChunk({
      slug,
      title,
      category,
      content: mem.value,
      tags: Array.isArray(mem.tags) ? [...mem.tags, 'promoted-from-memory'] : ['promoted-from-memory'],
      projectId: input.projectId ?? null,
      verifiedByAgent: input.verifiedByAgent || mem.author || 'operator',
      sourceRunId: input.sourceRunId ?? null,
      sourceSessionId: mem.sessionId ?? null,
      sourceMemoryKey: mem.key,
      evidenceRefs: [...(input.evidenceRefs ?? []), `memory:${mem.key}`],
    })
    return {
      ...outcome,
      promotedMemoryKey: mem.key,
    }
  }

  async searchVault(input: {
    query: string
    category?: KnowledgeVaultCategory
    projectId?: string
    limit?: number
  }): Promise<
    Array<{
      slug: string
      title: string
      category: KnowledgeVaultCategory
      latestVersionId: string
      latestSha256: string
      verifiedByAgent: string
      projectId: string | null
      tags: string[]
      summary: string
      excerpt: string
      score: number
      updatedAt: string
    }>
  > {
    const entries = await this.listEntries({
      category: input.category,
      projectId: input.projectId,
    })
    const q = input.query.trim().toLowerCase()
    const terms = q.split(/\s+/).filter(Boolean)
    const limit = Math.max(1, Math.min(50, input.limit ?? 20))

    const scored = entries
      .map((entry) => {
        const latest = entry.versions[entry.versions.length - 1]!
        if (terms.length === 0) {
          return {
            slug: entry.slug,
            title: entry.title,
            category: entry.category,
            latestVersionId: entry.latestVersionId,
            latestSha256: entry.latestSha256,
            verifiedByAgent: latest.verifiedByAgent,
            projectId: entry.projectId,
            tags: entry.tags,
            summary: latest.summary,
            excerpt: latest.content.slice(0, 260),
            score: 1,
            updatedAt: entry.updatedAt,
          }
        }
        const hayTitle = entry.title.toLowerCase()
        const haySlug = entry.slug.toLowerCase()
        const hayTags = entry.tags.join(' ').toLowerCase()
        const haySummary = latest.summary.toLowerCase()
        const hayContent = latest.content.toLowerCase()

        let score = 0
        for (const term of terms) {
          if (haySlug.includes(term)) score += 6
          if (hayTitle.includes(term)) score += 5
          if (hayTags.includes(term)) score += 4
          if (haySummary.includes(term)) score += 3
          if (hayContent.includes(term)) score += 2
        }
        return {
          slug: entry.slug,
          title: entry.title,
          category: entry.category,
          latestVersionId: entry.latestVersionId,
          latestSha256: entry.latestSha256,
          verifiedByAgent: latest.verifiedByAgent,
          projectId: entry.projectId,
          tags: entry.tags,
          summary: latest.summary,
          excerpt: latest.content.slice(0, 260),
          score,
          updatedAt: entry.updatedAt,
        }
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)

    return scored
  }

  async verifyIntegrity(): Promise<KnowledgeVaultIntegrityReport> {
    const data = await this.load()
    const findings: KnowledgeVaultIntegrityFinding[] = []
    let totalVersionsChecked = 0
    let intact = true

    for (const entry of data.entries) {
      let prevSha: string | null = null
      for (const ver of entry.versions) {
        totalVersionsChecked += 1
        const computed = computeVaultVersionSha256({
          slug: entry.slug,
          version: ver.version,
          content: ver.content,
          previousVersionSha256: ver.previousVersionSha256,
        })
        if (ver.previousVersionSha256 !== prevSha) {
          intact = false
          findings.push({
            slug: entry.slug,
            versionId: ver.versionId,
            status: 'broken_parent_chain',
            expectedSha256: ver.contentSha256,
            computedSha256: computed,
            detail: `Parent digest mismatch in version ${ver.versionId}: expected ${prevSha ?? 'null'}, got ${ver.previousVersionSha256 ?? 'null'}.`,
          })
        } else if (computed !== ver.contentSha256) {
          intact = false
          findings.push({
            slug: entry.slug,
            versionId: ver.versionId,
            status: 'hash_mismatch',
            expectedSha256: ver.contentSha256,
            computedSha256: computed,
            detail: `The SHA-256 digest of version ${ver.versionId} does not match the stored signature.`,
          })
        } else {
          findings.push({
            slug: entry.slug,
            versionId: ver.versionId,
            status: 'verified',
            expectedSha256: ver.contentSha256,
            computedSha256: computed,
            detail: `Version ${ver.versionId} cryptographically verified (${computed.slice(0, 12)}…).`,
          })
        }
        prevSha = ver.contentSha256
      }
    }

    return {
      verifiedAt: new Date().toISOString(),
      totalEntries: data.entries.length,
      totalVersionsChecked,
      intact,
      findings,
    }
  }
}

// ============================================================================
// AGENT COST ATTRIBUTION ENGINE
// ============================================================================

export interface CostAttributionLedgerRecord {
  id: string
  agentId: string
  agentName: string
  projectId: string
  projectName: string
  workflowId: string
  workflowName: string
  workflowKind: 'dojo_run' | 'workflow_pipeline' | 'multi_agent_collab' | 'mcp_tool_session'
  model: string
  promptTokens: number
  completionTokens: number
  toolResultTokens: number
  totalTokens: number
  costUsd: number
  verifiedOutcome: boolean
  note: string | null
  recordedAt: string
}

export interface AgentBudgetAllocation {
  targetType: 'agent' | 'project'
  targetId: string
  allocatedBudgetUsd: number
  justificationNote: string
  updatedAt: string
}

export interface AgentCostAttributionItem {
  agentId: string
  agentName: string
  role: string
  projectIds: string[]
  promptTokens: number
  completionTokens: number
  toolResultTokens: number
  totalTokens: number
  inferenceCostUsd: number
  allocatedBudgetUsd: number
  budgetUtilizationPct: number
  runsCount: number
  succeededRunsCount: number
  costPerVerifiedOutcomeUsd: number
  dominantModel: string
  topWorkflows: Array<{
    workflowName: string
    tokens: number
    costUsd: number
  }>
  roiJustificationStatus: 'optimal_roi' | 'high_consumption_justified' | 'over_budget_review'
  allocationJustification: string
}

export interface ProjectCostAttributionItem {
  projectId: string
  projectName: string
  status: string
  totalTokens: number
  inferenceCostUsd: number
  allocatedBudgetUsd: number
  budgetUtilizationPct: number
  workflowsCount: number
  verifiedOutcomesCount: number
  costPerVerifiedOutcomeUsd: number
  contributingAgents: Array<{
    agentId: string
    agentName: string
    tokens: number
    costUsd: number
    sharePct: number
  }>
  justificationSummary: string
}

export interface WorkflowTokenConsumptionItem {
  workflowId: string
  workflowName: string
  kind: 'dojo_run' | 'workflow_pipeline' | 'multi_agent_collab' | 'mcp_tool_session'
  agentId: string
  projectId: string
  projectName: string
  model: string
  promptTokens: number
  completionTokens: number
  toolResultTokens: number
  tokensConsumed: number
  costUsd: number
  shareOfTotalPct: number
  verifiedOutcome: boolean
  efficiencyRating: 'high_efficiency' | 'balanced' | 'token_heavy'
  optimizationRecommendation: string
  executedAt: string
}

export interface PlannedProjectDojoTask {
  id: string
  projectId: string
  projectName: string
  agentId: string
  taskTitle: string
  skillSlug: string | null
  model: string
  plannedRunsCount: number
  estimatedTokensPerRun: number
  complexityTier: 'standard' | 'intensive' | 'deep_audit'
  projectedAdditionalTokens: number
  projectedAdditionalCostUsd: number
  source: 'dojo_schedule' | 'orchestrator_workstream' | 'planned_project_task'
  createdAt: string
}

export interface ProjectBudgetAlertThresholdConfig {
  projectId: string
  definedLimitUsd: number
  alertThresholdPct: number
  projectionHorizonDays: number
  updatedAt: string
}

export interface BudgetAlertNotification {
  id: string
  projectId: string
  projectName: string
  severity: 'warning' | 'critical'
  currentSpendUsd: number
  projectedAdditionalCostUsd: number
  projectedTotalCostUsd: number
  definedLimitUsd: number
  alertThresholdPct: number
  projectedUtilizationPct: number
  overageUsd: number
  triggeringTasks: string[]
  message: string
  recommendedMitigation: string
  triggeredAt: string
  acknowledged: boolean
}

export interface ProjectFutureCostProjection {
  projectId: string
  projectName: string
  currentSpendUsd: number
  projectedAdditionalCostUsd: number
  projectedTotalCostUsd: number
  p90ProjectedTotalCostUsd: number
  definedProjectLimitUsd: number
  alertThresholdPct: number
  alertTriggerUsd: number
  projectedUtilizationPct: number
  projectedOverageUsd: number
  status: 'within_budget' | 'approaching_threshold' | 'budget_alert_triggered'
  historicalExecutionPattern: {
    sampleRunsCount: number
    avgTokensPerRun: number
    avgCostPerRunUsd: number
    retryOverheadMultiplier: number
    dominantModel: string
  }
  plannedDojoTasksCount: number
  plannedRunsTotal: number
  plannedTasks: PlannedProjectDojoTask[]
}

export interface FutureCostPredictorReport {
  evaluatedAt: string
  projectionHorizonDays: number
  historicalCalibration: {
    totalHistoricalRunsSampled: number
    historicalAvgTokensPerRun: number
    historicalP95TokensPerRun: number
    historicalRetryMultiplier: number
    promptTokenSharePct: number
    completionTokenSharePct: number
    toolResultTokenSharePct: number
  }
  summary: {
    totalCurrentSpendUsd: number
    totalProjectedAdditionalCostUsd: number
    totalProjectedCostUsd: number
    totalDefinedLimitsUsd: number
    overallProjectedUtilizationPct: number
    projectsExceedingThresholdCount: number
    projectsExceedingLimitCount: number
    activeBudgetAlertsCount: number
  }
  projectProjections: ProjectFutureCostProjection[]
  activeAlerts: BudgetAlertNotification[]
  thresholdConfigs: ProjectBudgetAlertThresholdConfig[]
}

export interface AgentCostAttributionReport {
  evaluatedAt: string
  modelPricingTable: Array<{
    model: string
    inputUsdPer1MTokens: number
    outputUsdPer1MTokens: number
    blendedUsdPer1MTokens: number
  }>
  summary: {
    totalTokensConsumed: number
    totalPromptTokens: number
    totalCompletionTokens: number
    totalToolResultTokens: number
    totalInferenceCostUsd: number
    totalAllocatedBudgetUsd: number
    budgetUtilizationPct: number
    activeAgentsCount: number
    activeProjectsCount: number
    workflowsAnalyzedCount: number
    topConsumingAgent: {
      agentId: string
      costUsd: number
      tokens: number
    } | null
    topConsumingProject: {
      projectId: string
      projectName: string
      costUsd: number
      tokens: number
    } | null
    topConsumingWorkflow: {
      workflowId: string
      workflowName: string
      costUsd: number
      tokens: number
    } | null
    avgCostPerVerifiedOutcomeUsd: number
  }
  agentAttributions: AgentCostAttributionItem[]
  projectAttributions: ProjectCostAttributionItem[]
  workflowConsumptions: WorkflowTokenConsumptionItem[]
  customLedgerRecords: CostAttributionLedgerRecord[]
  futureCostPredictor: FutureCostPredictorReport
}

interface CostAttributionStoreFile {
  version: 1
  budgets: AgentBudgetAllocation[]
  evicted?: DailyUsage
  ledger: CostAttributionLedgerRecord[]
  plannedTasks?: PlannedProjectDojoTask[]
  alertConfigs?: ProjectBudgetAlertThresholdConfig[]
  acknowledgedAlertIds?: string[]
  projectionHorizonDays?: number
}

export const MODEL_PRICING_TABLE: Array<{
  model: string
  inputUsdPer1MTokens: number
  outputUsdPer1MTokens: number
  blendedUsdPer1MTokens: number
}> = [
  {
    model: 'gemini-2.5-flash',
    inputUsdPer1MTokens: 0.3,
    outputUsdPer1MTokens: 2.5,
    blendedUsdPer1MTokens: 0.95,
  },
  {
    model: 'gemini-2.5-pro',
    inputUsdPer1MTokens: 1.25,
    outputUsdPer1MTokens: 10.0,
    blendedUsdPer1MTokens: 3.8,
  },
  {
    model: 'gpt-4o',
    inputUsdPer1MTokens: 2.5,
    outputUsdPer1MTokens: 10.0,
    blendedUsdPer1MTokens: 4.75,
  },
  {
    model: 'claude-3-7-sonnet',
    inputUsdPer1MTokens: 3.0,
    outputUsdPer1MTokens: 15.0,
    blendedUsdPer1MTokens: 6.6,
  },
  {
    model: 'hermes-3-llama-3.1-70b',
    inputUsdPer1MTokens: 0.6,
    outputUsdPer1MTokens: 0.9,
    blendedUsdPer1MTokens: 0.7,
  },
]

function resolveModelPricing(modelName: string | null | undefined): {
  model: string
  inputUsdPer1MTokens: number
  outputUsdPer1MTokens: number
  blendedUsdPer1MTokens: number
} {
  const m = (modelName ?? 'gemini-2.5-flash').toLowerCase()
  for (const row of MODEL_PRICING_TABLE) {
    if (m.includes(row.model) || row.model.includes(m)) {
      return row
    }
  }
  if (m.includes('pro') || m.includes('sonnet') || m.includes('gpt-4')) {
    return MODEL_PRICING_TABLE[1]!
  }
  return MODEL_PRICING_TABLE[0]!
}

export function computeInferenceCostUsd(input: {
  model?: string | null
  promptTokens: number
  completionTokens: number
  toolResultTokens: number
}): number {
  const pricing = resolveModelPricing(input.model)
  const inputTokens = Math.max(0, input.promptTokens + input.toolResultTokens)
  const outputTokens = Math.max(0, input.completionTokens)
  const rawUsd =
    (inputTokens / 1_000_000) * pricing.inputUsdPer1MTokens + (outputTokens / 1_000_000) * pricing.outputUsdPer1MTokens
  return Math.round(rawUsd * 10000) / 10000
}

function buildSeedCostAttributionFile(): CostAttributionStoreFile {
  const now = '2026-12-05T11:30:00.000Z'
  return {
    version: 1,
    budgets: [
      {
        targetType: 'agent',
        targetId: 'architect-alpha',
        allocatedBudgetUsd: 1.5,
        justificationNote: 'Chief system architect and designer of MCP contracts and multi-module migrations.',
        updatedAt: now,
      },
      {
        targetType: 'agent',
        targetId: 'coder-beta',
        allocatedBudgetUsd: 2.0,
        justificationNote: 'Production code implementation, TypeScript refactoring and tool pipeline execution.',
        updatedAt: now,
      },
      {
        targetType: 'agent',
        targetId: 'tester-gamma',
        allocatedBudgetUsd: 1.2,
        justificationNote: 'End-to-end verification, deterministic Dojo Arena assertions and regression tests.',
        updatedAt: now,
      },
      {
        targetType: 'agent',
        targetId: 'security-delta',
        allocatedBudgetUsd: 1.25,
        justificationNote: 'Zero-I/O sandbox audit, indirect prompt injection scanning and Ed25519 chain validation.',
        updatedAt: now,
      },
      {
        targetType: 'project',
        targetId: 'proj_mcp_platform_core',
        allocatedBudgetUsd: 3.2,
        justificationNote: 'MCP-AIO core, progressive gateway and multi-agent orchestration development.',
        updatedAt: now,
      },
      {
        targetType: 'project',
        targetId: 'proj_security_hardening',
        allocatedBudgetUsd: 2.75,
        justificationNote: 'Hardening of security boundaries, SHA-256 approvals and execution isolation.',
        updatedAt: now,
      },
    ],
    ledger: [
      {
        id: 'cattr_seed_01',
        agentId: 'architect-alpha',
        agentName: 'Architect Alpha',
        projectId: 'proj_mcp_platform_core',
        projectName: 'MCP-AIO platform core and progressive gateway',
        workflowId: 'wf_progressive_gateway_design',
        workflowName: 'Progressive Gate design and benchmark (?profile=gateway)',
        workflowKind: 'workflow_pipeline',
        model: 'gemini-2.5-pro',
        promptTokens: 64_000,
        completionTokens: 28_000,
        toolResultTokens: 32_000,
        totalTokens: 124_000,
        costUsd: computeInferenceCostUsd({
          model: 'gemini-2.5-pro',
          promptTokens: 64_000,
          completionTokens: 28_000,
          toolResultTokens: 32_000,
        }),
        verifiedOutcome: true,
        note: 'Reduced MCP schema overhead by 98.3% (~11.3k tokens saved per turn).',
        recordedAt: '2026-12-03T10:15:00.000Z',
      },
      {
        id: 'cattr_seed_02',
        agentId: 'coder-beta',
        agentName: 'Coder Beta',
        projectId: 'proj_mcp_platform_core',
        projectName: 'MCP-AIO platform core and progressive gateway',
        workflowId: 'wf_macro_tool_consolidation',
        workflowName: 'Refactor tool sequences into macro-tools and auto-scale Dojo',
        workflowKind: 'dojo_run',
        model: 'gemini-2.5-flash',
        promptTokens: 110_000,
        completionTokens: 48_000,
        toolResultTokens: 54_000,
        totalTokens: 212_000,
        costUsd: computeInferenceCostUsd({
          model: 'gemini-2.5-flash',
          promptTokens: 110_000,
          completionTokens: 48_000,
          toolResultTokens: 54_000,
        }),
        verifiedOutcome: true,
        note: 'Rolled out dynamic Dojo concurrency scaling and skill consolidation.',
        recordedAt: '2026-12-04T13:40:00.000Z',
      },
      {
        id: 'cattr_seed_03',
        agentId: 'security-delta',
        agentName: 'Security Delta',
        projectId: 'proj_security_hardening',
        projectName: 'Security hardening, zero-I/O sandbox and Ed25519',
        workflowId: 'wf_lethal_trifecta_firewall',
        workflowName: 'Lethal-Trifecta audit, prompt injection firewall and SHA-256 re-pin',
        workflowKind: 'multi_agent_collab',
        model: 'claude-3-7-sonnet',
        promptTokens: 52_000,
        completionTokens: 22_000,
        toolResultTokens: 26_000,
        totalTokens: 100_000,
        costUsd: computeInferenceCostUsd({
          model: 'claude-3-7-sonnet',
          promptTokens: 52_000,
          completionTokens: 22_000,
          toolResultTokens: 26_000,
        }),
        verifiedOutcome: true,
        note: 'Detected and blocked secret exfiltration vectors and schema drift of external MCP servers.',
        recordedAt: '2026-12-04T18:20:00.000Z',
      },
      {
        id: 'cattr_seed_04',
        agentId: 'tester-gamma',
        agentName: 'Tester Gamma',
        projectId: 'proj_security_hardening',
        projectName: 'Security hardening, zero-I/O sandbox and Ed25519',
        workflowId: 'wf_e2e_regression_suite',
        workflowName: 'Full Dojo assertion evaluation and Ed25519 chain verification',
        workflowKind: 'dojo_run',
        model: 'gemini-2.5-flash',
        promptTokens: 78_000,
        completionTokens: 31_000,
        toolResultTokens: 41_000,
        totalTokens: 150_000,
        costUsd: computeInferenceCostUsd({
          model: 'gemini-2.5-flash',
          promptTokens: 78_000,
          completionTokens: 31_000,
          toolResultTokens: 41_000,
        }),
        verifiedOutcome: true,
        note: 'Confirmed 100% test suite pass rate and cryptographic snapshot integrity.',
        recordedAt: '2026-12-05T09:10:00.000Z',
      },
    ],
    projectionHorizonDays: 14,
    alertConfigs: [
      {
        projectId: 'proj_mcp_platform_core',
        definedLimitUsd: 3.2,
        alertThresholdPct: 85,
        projectionHorizonDays: 14,
        updatedAt: now,
      },
      {
        projectId: 'proj_security_hardening',
        definedLimitUsd: 2.75,
        alertThresholdPct: 80,
        projectionHorizonDays: 14,
        updatedAt: now,
      },
      {
        projectId: 'proj_dojo_autonomous_evals',
        definedLimitUsd: 1.5,
        alertThresholdPct: 85,
        projectionHorizonDays: 14,
        updatedAt: now,
      },
    ],
    acknowledgedAlertIds: [],
    plannedTasks: [
      {
        id: 'ptask_seed_01',
        projectId: 'proj_mcp_platform_core',
        projectName: 'MCP-AIO platform core and progressive gateway',
        agentId: 'architect-alpha',
        taskTitle: 'Periodic Progressive Gate and session auto-compression latency benchmark',
        skillSlug: 'mcp-progressive-gateway',
        model: 'gemini-2.5-pro',
        plannedRunsCount: 6,
        estimatedTokensPerRun: 68_000,
        complexityTier: 'intensive',
        projectedAdditionalTokens: 408_000,
        projectedAdditionalCostUsd: computeInferenceCostUsd({
          model: 'gemini-2.5-pro',
          promptTokens: 212_000,
          completionTokens: 98_000,
          toolResultTokens: 98_000,
        }),
        source: 'planned_project_task',
        createdAt: now,
      },
      {
        id: 'ptask_seed_02',
        projectId: 'proj_security_hardening',
        projectName: 'Security hardening, zero-I/O sandbox and Ed25519',
        agentId: 'security-delta',
        taskTitle: 'Deep multi-agent lethal-trifecta pentest and audit of 165 MCP tools',
        skillSlug: 'zero-trust-security-audit',
        model: 'claude-3-7-sonnet',
        plannedRunsCount: 5,
        estimatedTokensPerRun: 75_000,
        complexityTier: 'deep_audit',
        projectedAdditionalTokens: 375_000,
        projectedAdditionalCostUsd: computeInferenceCostUsd({
          model: 'claude-3-7-sonnet',
          promptTokens: 195_000,
          completionTokens: 90_000,
          toolResultTokens: 90_000,
        }),
        source: 'planned_project_task',
        createdAt: now,
      },
      {
        id: 'ptask_seed_03',
        projectId: 'proj_dojo_autonomous_evals',
        projectName: 'Autonomous Dojo Arena evaluations and macro-tools',
        agentId: 'tester-gamma',
        taskTitle: 'Automatic evaluation set verification and skill consolidation',
        skillSlug: 'dojo-eval-runner',
        model: 'gemini-2.5-flash',
        plannedRunsCount: 8,
        estimatedTokensPerRun: 42_000,
        complexityTier: 'standard',
        projectedAdditionalTokens: 336_000,
        projectedAdditionalCostUsd: computeInferenceCostUsd({
          model: 'gemini-2.5-flash',
          promptTokens: 174_000,
          completionTokens: 81_000,
          toolResultTokens: 81_000,
        }),
        source: 'planned_project_task',
        createdAt: now,
      },
    ],
  }
}

export class AgentCostAttributionStore {
  private readonly filePath: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'cost-attribution.json')
  }

  private withLedgerLock<T>(fn: () => Promise<T>): Promise<T> {
    return withLock(join(dirname(this.filePath), '.locks'), 'cost-attribution', fn)
  }

  private async load(locked = false): Promise<CostAttributionStoreFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'cost-attribution', requireObject: true })
    if (!read.ok) throw read.error
    if (read.missing) {
      // Check again under the writer lock before initializing an empty home.
      if (!locked) return this.withLedgerLock(() => this.load(true))
      const seeded = buildSeedCostAttributionFile()
      await writeJsonAtomic(this.filePath, seeded)
      return seeded
    }
    const data = read.value as CostAttributionStoreFile
    if (data.version !== 1 || !Array.isArray(data.ledger) || !Array.isArray(data.budgets)) {
      throw new Error('Invalid cost attribution store')
    }
    if (!Array.isArray(data.plannedTasks)) {
      const seed = buildSeedCostAttributionFile()
      data.plannedTasks = seed.plannedTasks
    }
    if (!Array.isArray(data.alertConfigs)) {
      const seed = buildSeedCostAttributionFile()
      data.alertConfigs = seed.alertConfigs
    }
    if (!Array.isArray(data.acknowledgedAlertIds)) {
      data.acknowledgedAlertIds = []
    }
    if (typeof data.projectionHorizonDays !== 'number') {
      data.projectionHorizonDays = 14
    }
    return data
  }

  private update<T>(change: (data: CostAttributionStoreFile) => T): Promise<T> {
    return this.withLedgerLock(async () => {
      const data = await this.load(true)
      const result = change(data)
      await writeJsonAtomic(this.filePath, data)
      return result
    })
  }

  /** The ledger as stored, so other views attribute cost from one source. */
  async listLedger(filter: { agentId?: string; limit?: number } = {}): Promise<CostAttributionLedgerRecord[]> {
    const data = await this.load()
    const needle = filter.agentId?.trim().toLowerCase()
    return data.ledger
      .filter((record) =>
        needle ? record.agentId.toLowerCase() === needle || record.agentName.toLowerCase() === needle : true,
      )
      .slice(0, filter.limit ?? 300)
      .map((record) => ({ ...record }))
  }

  async activityHistory(): Promise<ActivityHistory<CostAttributionLedgerRecord>> {
    const { ledger, evicted } = await this.load()
    return { records: ledger, evicted }
  }

  async recordAttribution(input: {
    agentId: string
    agentName?: string
    projectId: string
    projectName?: string
    workflowId?: string
    workflowName: string
    workflowKind?: 'dojo_run' | 'workflow_pipeline' | 'multi_agent_collab' | 'mcp_tool_session'
    model?: string
    promptTokens: number
    completionTokens: number
    toolResultTokens?: number
    verifiedOutcome?: boolean
    note?: string | null
  }): Promise<CostAttributionLedgerRecord> {
    return this.update(data => {
      const promptTokens = Math.max(0, Math.round(input.promptTokens))
      const completionTokens = Math.max(0, Math.round(input.completionTokens))
      const toolResultTokens = Math.max(0, Math.round(input.toolResultTokens ?? 0))
      const totalTokens = promptTokens + completionTokens + toolResultTokens
      const model = (input.model ?? 'gemini-2.5-flash').trim() || 'gemini-2.5-flash'
      const costUsd = computeInferenceCostUsd({
        model,
        promptTokens,
        completionTokens,
        toolResultTokens,
      })

      const record: CostAttributionLedgerRecord = {
        id: `cattr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        agentId: input.agentId.trim(),
        agentName: (input.agentName ?? input.agentId).trim(),
        projectId: input.projectId.trim(),
        projectName: (input.projectName ?? input.projectId).trim(),
        workflowId: (input.workflowId ?? `wf_${Date.now().toString(36)}`).trim(),
        workflowName: input.workflowName.trim(),
        workflowKind: input.workflowKind ?? 'dojo_run',
        model,
        promptTokens,
        completionTokens,
        toolResultTokens,
        totalTokens,
        costUsd,
        verifiedOutcome: input.verifiedOutcome ?? true,
        note: input.note ?? null,
        recordedAt: new Date().toISOString(),
      }

      data.ledger.unshift(record)
      data.evicted = includeEvictions(data.evicted, data.ledger.slice(300), entry =>
        [entry.recordedAt, entry.agentId, entry.agentName, entry.costUsd])
      if (data.ledger.length > 300) {
        data.ledger = data.ledger.slice(0, 300)
      }
      return { ...record }
    })
  }

  async setBudgetAllocation(input: {
    targetType: 'agent' | 'project'
    targetId: string
    allocatedBudgetUsd: number
    justificationNote?: string
  }): Promise<AgentBudgetAllocation> {
    return this.update(data => {
      const targetId = input.targetId.trim()
      const now = new Date().toISOString()
      const existing = data.budgets.find(
        (b) => b.targetType === input.targetType && b.targetId.toLowerCase() === targetId.toLowerCase(),
      )
      if (existing) {
        existing.allocatedBudgetUsd = Math.max(0.01, Math.round(input.allocatedBudgetUsd * 100) / 100)
        if (input.justificationNote !== undefined) {
          existing.justificationNote = input.justificationNote.trim()
        }
        existing.updatedAt = now
        return { ...existing }
      }
      const created: AgentBudgetAllocation = {
        targetType: input.targetType,
        targetId,
        allocatedBudgetUsd: Math.max(0.01, Math.round(input.allocatedBudgetUsd * 100) / 100),
        justificationNote: (input.justificationNote ?? 'Budget assigned by the FinOps operator.').trim(),
        updatedAt: now,
      }
      data.budgets.push(created)
      return { ...created }
    })
  }

  async addPlannedDojoTask(input: {
    projectId: string
    projectName?: string
    agentId?: string
    taskTitle: string
    skillSlug?: string | null
    model?: string
    plannedRunsCount?: number
    estimatedTokensPerRun?: number
    complexityTier?: 'standard' | 'intensive' | 'deep_audit'
  }): Promise<PlannedProjectDojoTask> {
    return this.update(data => {
      const projectId = input.projectId.trim()
      const projectName = (input.projectName ?? projectId).trim()
      const model = (input.model ?? 'gemini-2.5-pro').trim() || 'gemini-2.5-pro'
      const plannedRunsCount = Math.max(1, Math.min(500, Math.round(input.plannedRunsCount ?? 4)))
      const estimatedTokensPerRun = Math.max(
        1_000,
        Math.min(2_000_000, Math.round(input.estimatedTokensPerRun ?? 60_000)),
      )
      const complexityTier = input.complexityTier ?? 'standard'
      const tierMult = complexityTier === 'deep_audit' ? 1.6 : complexityTier === 'intensive' ? 1.28 : 1.0
      const projectedAdditionalTokens = Math.round(plannedRunsCount * estimatedTokensPerRun * tierMult)

      const promptTokens = Math.round(projectedAdditionalTokens * 0.52)
      const completionTokens = Math.round(projectedAdditionalTokens * 0.24)
      const toolResultTokens = Math.max(0, projectedAdditionalTokens - promptTokens - completionTokens)
      const projectedAdditionalCostUsd = computeInferenceCostUsd({
        model,
        promptTokens,
        completionTokens,
        toolResultTokens,
      })

      const created: PlannedProjectDojoTask = {
        id: `ptask_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        projectId,
        projectName,
        agentId: (input.agentId ?? 'dojo-runner').trim() || 'dojo-runner',
        taskTitle: input.taskTitle.trim(),
        skillSlug: input.skillSlug ?? null,
        model,
        plannedRunsCount,
        estimatedTokensPerRun,
        complexityTier,
        projectedAdditionalTokens,
        projectedAdditionalCostUsd,
        source: 'planned_project_task',
        createdAt: new Date().toISOString(),
      }

      data.plannedTasks = [created, ...(data.plannedTasks ?? [])].slice(0, 150)
      data.acknowledgedAlertIds = (data.acknowledgedAlertIds ?? []).filter((id) => !id.includes(projectId))
      return { ...created }
    })
  }

  async configureProjectBudgetAlert(input: {
    projectId: string
    definedLimitUsd?: number
    alertThresholdPct?: number
    projectionHorizonDays?: number
    justificationNote?: string
  }): Promise<ProjectBudgetAlertThresholdConfig> {
    return this.update(data => {
      const projectId = input.projectId.trim()
      const now = new Date().toISOString()

      if (typeof input.projectionHorizonDays === 'number' && Number.isFinite(input.projectionHorizonDays)) {
        data.projectionHorizonDays = Math.max(1, Math.min(90, Math.round(input.projectionHorizonDays)))
      }

      const existingBudget = data.budgets.find(
        (b) => b.targetType === 'project' && b.targetId.toLowerCase() === projectId.toLowerCase(),
      )
      const limitUsd =
        input.definedLimitUsd !== undefined
          ? Math.max(0.01, Math.round(input.definedLimitUsd * 100) / 100)
          : (existingBudget?.allocatedBudgetUsd ?? 2.5)

      if (existingBudget) {
        existingBudget.allocatedBudgetUsd = limitUsd
        if (input.justificationNote) {
          existingBudget.justificationNote = input.justificationNote.trim()
        }
        existingBudget.updatedAt = now
      } else {
        data.budgets.push({
          targetType: 'project',
          targetId: projectId,
          allocatedBudgetUsd: limitUsd,
          justificationNote: (input.justificationNote ?? 'Budget limit defined in the Future Cost Predictor.').trim(),
          updatedAt: now,
        })
      }

      const alertConfigs = data.alertConfigs ?? []
      const existingCfg = alertConfigs.find((c) => c.projectId.toLowerCase() === projectId.toLowerCase())
      const thresholdPct =
        input.alertThresholdPct !== undefined
          ? Math.max(10, Math.min(100, Math.round(input.alertThresholdPct)))
          : (existingCfg?.alertThresholdPct ?? 85)
      const horizonDays = data.projectionHorizonDays ?? 14

      let savedCfg: ProjectBudgetAlertThresholdConfig
      if (existingCfg) {
        existingCfg.definedLimitUsd = limitUsd
        existingCfg.alertThresholdPct = thresholdPct
        existingCfg.projectionHorizonDays = horizonDays
        existingCfg.updatedAt = now
        savedCfg = { ...existingCfg }
      } else {
        savedCfg = {
          projectId,
          definedLimitUsd: limitUsd,
          alertThresholdPct: thresholdPct,
          projectionHorizonDays: horizonDays,
          updatedAt: now,
        }
        alertConfigs.push(savedCfg)
      }
      data.alertConfigs = alertConfigs
      data.acknowledgedAlertIds = (data.acknowledgedAlertIds ?? []).filter((id) => !id.includes(projectId))
      return { ...savedCfg }
    })
  }

  async acknowledgeBudgetAlert(alertId: string): Promise<{ acknowledged: boolean; alertId: string }> {
    return this.update(data => {
      const cleanId = alertId.trim()
      const ackSet = new Set(data.acknowledgedAlertIds ?? [])
      ackSet.add(cleanId)
      data.acknowledgedAlertIds = Array.from(ackSet)
      return { acknowledged: true, alertId: cleanId }
    })
  }

  async buildReport(deps: {
    runs: RunStore
    traces: TraceStore
    orchestrator: OrchestratorStore
    collaborations?: CollaborationStore
    workflows?: WorkflowStore
    dojoScheduler?: DojoScheduleStore
  }): Promise<AgentCostAttributionReport> {
    const data = await this.load()
    const [runsList, orchestratorProjects, traceEvents, collabSessions, workflowDefs, scheduledDojo] =
      await Promise.all([
        deps.runs.list(100),
        deps.orchestrator.listProjects(),
        deps.traces.read({ limit: 400 }),
        deps.collaborations ? deps.collaborations.list(50) : Promise.resolve([]),
        deps.workflows ? deps.workflows.list() : Promise.resolve([]),
        deps.dojoScheduler ? deps.dojoScheduler.listAll() : Promise.resolve({ tasks: [], executions: [] }),
      ])

    // Map known projects and workstream agents from OrchestratorStore
    const projectMap = new Map<string, { projectId: string; projectName: string; status: string }>()
    const sessionToAgentProject = new Map<
      string,
      {
        agentId: string
        agentName: string
        role: string
        projectId: string
        projectName: string
      }
    >()
    const agentRoleMap = new Map<string, { agentName: string; role: string }>([
      [
        'architect-alpha',
        {
          agentName: 'Architect Alpha',
          role: 'Systems architect and MCP contracts',
        },
      ],
      [
        'coder-beta',
        {
          agentName: 'Coder Beta',
          role: 'Implementation and refactoring engineer',
        },
      ],
      ['tester-gamma', { agentName: 'Tester Gamma', role: 'End-to-end verification and Dojo assertions' }],
      [
        'security-delta',
        {
          agentName: 'Security Delta',
          role: 'Security auditor and zero-I/O sandbox',
        },
      ],
      [
        'dojo-runner',
        {
          agentName: 'Dojo Autonomous Runner',
          role: 'Autonomous Execution Arena',
        },
      ],
    ])

    for (const proj of orchestratorProjects) {
      projectMap.set(proj.id, {
        projectId: proj.id,
        projectName: proj.name,
        status: proj.status,
      })
      for (const ws of proj.workstreams) {
        agentRoleMap.set(ws.agentId, {
          agentName: ws.agentName || ws.agentId,
          role: ws.role || 'Workstream Specialist',
        })
        if (ws.boundSessionId) {
          sessionToAgentProject.set(ws.boundSessionId, {
            agentId: ws.agentId,
            agentName: ws.agentName || ws.agentId,
            role: ws.role,
            projectId: proj.id,
            projectName: proj.name,
          })
        }
      }
    }

    if (!projectMap.has('proj_mcp_platform_core')) {
      projectMap.set('proj_mcp_platform_core', {
        projectId: 'proj_mcp_platform_core',
        projectName: 'MCP-AIO platform core and progressive gateway',
        status: 'active',
      })
    }
    if (!projectMap.has('proj_security_hardening')) {
      projectMap.set('proj_security_hardening', {
        projectId: 'proj_security_hardening',
        projectName: 'Security hardening, zero-I/O sandbox and Ed25519',
        status: 'active',
      })
    }

    const workflowItems: WorkflowTokenConsumptionItem[] = []

    // 1. Include persisted ledger records
    for (const item of data.ledger) {
      if (!projectMap.has(item.projectId)) {
        projectMap.set(item.projectId, {
          projectId: item.projectId,
          projectName: item.projectName,
          status: 'active',
        })
      }
      if (!agentRoleMap.has(item.agentId)) {
        agentRoleMap.set(item.agentId, {
          agentName: item.agentName,
          role: 'MCP Execution Agent',
        })
      }
      workflowItems.push({
        workflowId: item.workflowId,
        workflowName: item.workflowName,
        kind: item.workflowKind,
        agentId: item.agentId,
        projectId: item.projectId,
        projectName: item.projectName,
        model: item.model,
        promptTokens: item.promptTokens,
        completionTokens: item.completionTokens,
        toolResultTokens: item.toolResultTokens,
        tokensConsumed: item.totalTokens,
        costUsd: item.costUsd,
        shareOfTotalPct: 0,
        verifiedOutcome: item.verifiedOutcome,
        efficiencyRating:
          item.totalTokens > 180_000 ? 'token_heavy' : item.verifiedOutcome ? 'high_efficiency' : 'balanced',
        optimizationRecommendation:
          item.totalTokens > 180_000
            ? 'Enable the ?profile=gateway profile and the cross-agent semantic tool cache to cut tool token overhead by about 35%.'
            : 'Optimal cost to verified-result ratio: keep the current model allocation.',
        executedAt: item.recordedAt,
      })
    }

    // 2. Aggregate live Dojo runs from RunStore
    for (const run of runsList) {
      const tokens = Math.max(0, run.tokensUsed || 0)
      if (tokens === 0) continue
      const bound = sessionToAgentProject.get(run.sessionId)
      const agentId = bound?.agentId ?? (run.skillSlug?.includes('sec') ? 'security-delta' : 'dojo-runner')
      const projectId = bound?.projectId ?? 'proj_mcp_platform_core'
      const projectName =
        bound?.projectName ?? projectMap.get(projectId)?.projectName ?? 'MCP-AIO platform core and progressive gateway'
      const model = run.model || 'gemini-2.5-flash'
      const promptTokens = Math.round(tokens * 0.52)
      const completionTokens = Math.round(tokens * 0.24)
      const toolResultTokens = Math.max(0, tokens - promptTokens - completionTokens)
      const costUsd = computeInferenceCostUsd({
        model,
        promptTokens,
        completionTokens,
        toolResultTokens,
      })
      workflowItems.push({
        workflowId: run.id,
        workflowName: run.title || `Dojo run (${run.skillSlug ?? 'general'})`,
        kind: 'dojo_run',
        agentId,
        projectId,
        projectName,
        model,
        promptTokens,
        completionTokens,
        toolResultTokens,
        tokensConsumed: tokens,
        costUsd,
        shareOfTotalPct: 0,
        verifiedOutcome: run.status === 'succeeded',
        efficiencyRating: tokens > 40_000 ? 'token_heavy' : run.status === 'succeeded' ? 'high_efficiency' : 'balanced',
        optimizationRecommendation:
          run.status !== 'succeeded'
            ? 'The run did not succeed: use the Pre-Flight Budget Guard and narrow allowedToolGroups before retrying.'
            : tokens > 40_000
              ? 'Consolidate the repeated tool steps of the Dojo run into a single macro-tool.'
              : 'Verified Dojo run within the token budget.',
        executedAt: run.updatedAt || run.createdAt,
      })
    }

    // 3. Aggregate multi-agent collaboration sessions
    for (const col of collabSessions) {
      const tokens = Math.max(0, col.tokensUsed || 0)
      if (tokens === 0) continue
      const agentId = col.agentAlpha?.name ? slugifyVaultKey(col.agentAlpha.name) : 'architect-alpha'
      if (!agentRoleMap.has(agentId)) {
        agentRoleMap.set(agentId, {
          agentName: col.agentAlpha?.name || agentId,
          role: col.agentAlpha?.role || 'Cooperative Agent',
        })
      }
      const promptTokens = Math.round(tokens * 0.55)
      const completionTokens = Math.round(tokens * 0.25)
      const toolResultTokens = Math.max(0, tokens - promptTokens - completionTokens)
      const model = 'gemini-2.5-pro'
      const costUsd = computeInferenceCostUsd({
        model,
        promptTokens,
        completionTokens,
        toolResultTokens,
      })
      workflowItems.push({
        workflowId: col.id,
        workflowName: `Agent collaboration: ${col.title}`,
        kind: 'multi_agent_collab',
        agentId,
        projectId: 'proj_mcp_platform_core',
        projectName: 'MCP-AIO platform core and progressive gateway',
        model,
        promptTokens,
        completionTokens,
        toolResultTokens,
        tokensConsumed: tokens,
        costUsd,
        shareOfTotalPct: 0,
        verifiedOutcome: col.status === 'succeeded',
        efficiencyRating: 'balanced',
        optimizationRecommendation:
          'Share intermediate artifacts in the knowledge vault so agent Beta does not rediscover the same facts.',
        executedAt: col.updatedAt || col.createdAt,
      })
    }

    // 4. Aggregate TraceStore tool sessions by agent
    const traceTokensByAgent = new Map<string, { tokens: number; calls: number; lastTs: string }>()
    for (const ev of traceEvents) {
      const tok = Math.max(0, ev.tokens ?? 0)
      if (tok === 0) continue
      const rawAgent = (ev.agent || 'coder-beta').trim()
      const normalizedAgent = agentRoleMap.has(rawAgent)
        ? rawAgent
        : rawAgent === 'mcp-client' || rawAgent === 'operator'
          ? 'coder-beta'
          : rawAgent
      if (!agentRoleMap.has(normalizedAgent)) {
        agentRoleMap.set(normalizedAgent, {
          agentName: normalizedAgent,
          role: 'MCP tool-session agent',
        })
      }
      const cur = traceTokensByAgent.get(normalizedAgent) ?? {
        tokens: 0,
        calls: 0,
        lastTs: ev.ts,
      }
      cur.tokens += tok
      cur.calls += 1
      if (ev.ts > cur.lastTs) cur.lastTs = ev.ts
      traceTokensByAgent.set(normalizedAgent, cur)
    }

    for (const [agentId, stat] of traceTokensByAgent.entries()) {
      const promptTokens = Math.round(stat.tokens * 0.45)
      const completionTokens = Math.round(stat.tokens * 0.2)
      const toolResultTokens = Math.max(0, stat.tokens - promptTokens - completionTokens)
      const costUsd = computeInferenceCostUsd({
        model: 'gemini-2.5-flash',
        promptTokens,
        completionTokens,
        toolResultTokens,
      })
      workflowItems.push({
        workflowId: `mcp_traces_${agentId}`,
        workflowName: `MCP tool call stream (${stat.calls} calls, ${workflowDefs.length} active workflow definitions)`,
        kind: 'mcp_tool_session',
        agentId,
        projectId: 'proj_mcp_platform_core',
        projectName: 'MCP-AIO platform core and progressive gateway',
        model: 'gemini-2.5-flash',
        promptTokens,
        completionTokens,
        toolResultTokens,
        tokensConsumed: stat.tokens,
        costUsd,
        shareOfTotalPct: 0,
        verifiedOutcome: true,
        efficiencyRating: 'high_efficiency',
        optimizationRecommendation:
          'Enable spilling of large results to ArtifactSpillStore (>8 KB) to keep the context window from overflowing.',
        executedAt: stat.lastTs,
      })
    }

    const totalTokensConsumed = workflowItems.reduce((sum, w) => sum + w.tokensConsumed, 0)
    const totalPromptTokens = workflowItems.reduce((sum, w) => sum + w.promptTokens, 0)
    const totalCompletionTokens = workflowItems.reduce((sum, w) => sum + w.completionTokens, 0)
    const totalToolResultTokens = workflowItems.reduce((sum, w) => sum + w.toolResultTokens, 0)
    const totalInferenceCostUsd = Math.round(workflowItems.reduce((sum, w) => sum + w.costUsd, 0) * 10000) / 10000

    for (const w of workflowItems) {
      w.shareOfTotalPct = totalTokensConsumed > 0 ? Math.round((w.tokensConsumed / totalTokensConsumed) * 1000) / 10 : 0
    }

    workflowItems.sort((a, b) => b.costUsd - a.costUsd || b.tokensConsumed - a.tokensConsumed)

    // Build per-agent attribution items
    const agentIds = Array.from(new Set([...Array.from(agentRoleMap.keys()), ...workflowItems.map((w) => w.agentId)]))

    const agentAttributions: AgentCostAttributionItem[] = agentIds
      .map((agentId) => {
        const meta = agentRoleMap.get(agentId) ?? {
          agentName: agentId,
          role: 'Agent MCP',
        }
        const items = workflowItems.filter((w) => w.agentId === agentId)
        const promptTokens = items.reduce((s, i) => s + i.promptTokens, 0)
        const completionTokens = items.reduce((s, i) => s + i.completionTokens, 0)
        const toolResultTokens = items.reduce((s, i) => s + i.toolResultTokens, 0)
        const totalTokens = items.reduce((s, i) => s + i.tokensConsumed, 0)
        const inferenceCostUsd = Math.round(items.reduce((s, i) => s + i.costUsd, 0) * 10000) / 10000
        const budgetEntry = data.budgets.find(
          (b) => b.targetType === 'agent' && b.targetId.toLowerCase() === agentId.toLowerCase(),
        )
        const allocatedBudgetUsd = budgetEntry?.allocatedBudgetUsd ?? 1.0
        const budgetUtilizationPct =
          allocatedBudgetUsd > 0 ? Math.round((inferenceCostUsd / allocatedBudgetUsd) * 1000) / 10 : 0
        const runsCount = items.length
        const succeededRunsCount = items.filter((i) => i.verifiedOutcome).length
        const costPerVerifiedOutcomeUsd =
          succeededRunsCount > 0
            ? Math.round((inferenceCostUsd / succeededRunsCount) * 10000) / 10000
            : inferenceCostUsd

        const modelCounts = new Map<string, number>()
        for (const i of items) {
          modelCounts.set(i.model, (modelCounts.get(i.model) ?? 0) + i.tokensConsumed)
        }
        const dominantModel =
          Array.from(modelCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'gemini-2.5-flash'

        const roiJustificationStatus: AgentCostAttributionItem['roiJustificationStatus'] =
          budgetUtilizationPct > 100
            ? 'over_budget_review'
            : inferenceCostUsd > 0.35 && succeededRunsCount > 0
              ? 'high_consumption_justified'
              : 'optimal_roi'

        const allocationJustification =
          budgetEntry?.justificationNote ??
          `The agent works in the ${meta.role} role at an average cost of $${costPerVerifiedOutcomeUsd.toFixed(4)} per verified outcome.`

        return {
          agentId,
          agentName: meta.agentName,
          role: meta.role,
          projectIds: Array.from(new Set(items.map((i) => i.projectId))),
          promptTokens,
          completionTokens,
          toolResultTokens,
          totalTokens,
          inferenceCostUsd,
          allocatedBudgetUsd,
          budgetUtilizationPct,
          runsCount,
          succeededRunsCount,
          costPerVerifiedOutcomeUsd,
          dominantModel,
          topWorkflows: items.slice(0, 4).map((i) => ({
            workflowName: i.workflowName,
            tokens: i.tokensConsumed,
            costUsd: i.costUsd,
          })),
          roiJustificationStatus,
          allocationJustification,
        }
      })
      .filter(
        (a) => a.totalTokens > 0 || data.budgets.some((b) => b.targetType === 'agent' && b.targetId === a.agentId),
      )
      .sort((a, b) => b.inferenceCostUsd - a.inferenceCostUsd || b.totalTokens - a.totalTokens)

    // Build per-project attribution items
    const projectIds = Array.from(new Set([...Array.from(projectMap.keys()), ...workflowItems.map((w) => w.projectId)]))

    const projectAttributions: ProjectCostAttributionItem[] = projectIds
      .map((projectId) => {
        const meta = projectMap.get(projectId) ?? {
          projectId,
          projectName: projectId,
          status: 'active',
        }
        const items = workflowItems.filter((w) => w.projectId === projectId)
        const totalTokens = items.reduce((s, i) => s + i.tokensConsumed, 0)
        const inferenceCostUsd = Math.round(items.reduce((s, i) => s + i.costUsd, 0) * 10000) / 10000
        const budgetEntry = data.budgets.find(
          (b) => b.targetType === 'project' && b.targetId.toLowerCase() === projectId.toLowerCase(),
        )
        const allocatedBudgetUsd = budgetEntry?.allocatedBudgetUsd ?? 2.5
        const budgetUtilizationPct =
          allocatedBudgetUsd > 0 ? Math.round((inferenceCostUsd / allocatedBudgetUsd) * 1000) / 10 : 0
        const verifiedOutcomesCount = items.filter((i) => i.verifiedOutcome).length
        const costPerVerifiedOutcomeUsd =
          verifiedOutcomesCount > 0
            ? Math.round((inferenceCostUsd / verifiedOutcomesCount) * 10000) / 10000
            : inferenceCostUsd

        const byAgent = new Map<string, { tokens: number; costUsd: number }>()
        for (const i of items) {
          const cur = byAgent.get(i.agentId) ?? { tokens: 0, costUsd: 0 }
          cur.tokens += i.tokensConsumed
          cur.costUsd = Math.round((cur.costUsd + i.costUsd) * 10000) / 10000
          byAgent.set(i.agentId, cur)
        }

        const contributingAgents = Array.from(byAgent.entries())
          .map(([agentId, stat]) => ({
            agentId,
            agentName: agentRoleMap.get(agentId)?.agentName ?? agentId,
            tokens: stat.tokens,
            costUsd: stat.costUsd,
            sharePct: totalTokens > 0 ? Math.round((stat.tokens / totalTokens) * 1000) / 10 : 0,
          }))
          .sort((a, b) => b.costUsd - a.costUsd || b.tokens - a.tokens)

        return {
          projectId,
          projectName: meta.projectName,
          status: meta.status,
          totalTokens,
          inferenceCostUsd,
          allocatedBudgetUsd,
          budgetUtilizationPct,
          workflowsCount: items.length,
          verifiedOutcomesCount,
          costPerVerifiedOutcomeUsd,
          contributingAgents,
          justificationSummary:
            budgetEntry?.justificationNote ??
            `The project covers ${items.length} execution flows and ${contributingAgents.length} contributing agents.`,
        }
      })
      .sort((a, b) => b.inferenceCostUsd - a.inferenceCostUsd || b.totalTokens - a.totalTokens)

    const totalAllocatedBudgetUsd =
      Math.round(agentAttributions.reduce((s, a) => s + a.allocatedBudgetUsd, 0) * 100) / 100
    const budgetUtilizationPct =
      totalAllocatedBudgetUsd > 0 ? Math.round((totalInferenceCostUsd / totalAllocatedBudgetUsd) * 1000) / 10 : 0

    const totalVerified = workflowItems.filter((w) => w.verifiedOutcome).length
    const avgCostPerVerifiedOutcomeUsd =
      totalVerified > 0 ? Math.round((totalInferenceCostUsd / totalVerified) * 10000) / 10000 : 0

    const topAgent = agentAttributions[0] ?? null
    const topProject = projectAttributions[0] ?? null
    const topWorkflow = workflowItems[0] ?? null

    // ========================================================================
    // FUTURE COST PREDICTOR & BUDGET ALERT THRESHOLD ENGINE
    // ========================================================================
    const horizonDays = data.projectionHorizonDays ?? 14
    const historicalTokenSamples = workflowItems
      .map((w) => w.tokensConsumed)
      .filter((t) => t > 0)
      .sort((a, b) => a - b)

    const historicalAvgTokensPerRun =
      historicalTokenSamples.length > 0
        ? Math.round(historicalTokenSamples.reduce((s, v) => s + v, 0) / historicalTokenSamples.length)
        : 48_000
    const p95Idx =
      historicalTokenSamples.length > 0
        ? Math.min(historicalTokenSamples.length - 1, Math.max(0, Math.ceil(historicalTokenSamples.length * 0.95) - 1))
        : 0
    const historicalP95TokensPerRun = historicalTokenSamples.length > 0 ? historicalTokenSamples[p95Idx]! : 140_000

    const failedRunsCount = runsList.filter((r) => r.status === 'failed' || r.status === 'timed_out').length
    const totalRunsCount = Math.max(1, runsList.length)
    const historicalRetryMultiplier =
      Math.round((1 + Math.min(0.45, (failedRunsCount / totalRunsCount) * 0.5 + 0.08)) * 100) / 100

    const promptTokenSharePct =
      totalTokensConsumed > 0 ? Math.round((totalPromptTokens / totalTokensConsumed) * 1000) / 10 : 52
    const completionTokenSharePct =
      totalTokensConsumed > 0 ? Math.round((totalCompletionTokens / totalTokensConsumed) * 1000) / 10 : 24
    const toolResultTokenSharePct =
      Math.round(Math.max(0, 100 - promptTokenSharePct - completionTokenSharePct) * 10) / 10

    // Collect planned tasks from:
    // (1) Persisted planned tasks
    // (2) Active DojoScheduleStore tasks
    // (3) Pending/active OrchestratorStore workstreams
    const allPlannedTasks: PlannedProjectDojoTask[] = [...(data.plannedTasks ?? []).map((t) => ({ ...t }))]

    for (const sched of scheduledDojo.tasks) {
      if (!sched.enabled) continue
      const pId = sched.projectId || 'proj_mcp_platform_core'
      const pName = projectMap.get(pId)?.projectName ?? 'MCP-AIO platform core and progressive gateway'
      const intervalMins = Math.max(15, sched.intervalMinutes || 240)
      const rawRunsInHorizon = Math.max(1, Math.min(14, Math.round((horizonDays * 1440) / intervalMins)))
      const tokensPerRun = Math.round(
        Math.max(12_000, Math.min(sched.maxTokenBudget || historicalAvgTokensPerRun, historicalAvgTokensPerRun)) *
          historicalRetryMultiplier,
      )
      const projectedAdditionalTokens = rawRunsInHorizon * tokensPerRun
      const model = sched.model || 'gemini-2.5-flash'
      const pTok = Math.round(projectedAdditionalTokens * (promptTokenSharePct / 100))
      const cTok = Math.round(projectedAdditionalTokens * (completionTokenSharePct / 100))
      const tTok = Math.max(0, projectedAdditionalTokens - pTok - cTok)
      const projectedAdditionalCostUsd = computeInferenceCostUsd({
        model,
        promptTokens: pTok,
        completionTokens: cTok,
        toolResultTokens: tTok,
      })

      allPlannedTasks.push({
        id: `sched_${sched.id}`,
        projectId: pId,
        projectName: pName,
        agentId: sched.registeredByAgent || 'dojo-runner',
        taskTitle: `Dojo schedule: ${sched.name}`,
        skillSlug: sched.skillSlug ?? null,
        model,
        plannedRunsCount: rawRunsInHorizon,
        estimatedTokensPerRun: tokensPerRun,
        complexityTier:
          sched.priority === 'critical' ? 'deep_audit' : sched.priority === 'high' ? 'intensive' : 'standard',
        projectedAdditionalTokens,
        projectedAdditionalCostUsd,
        source: 'dojo_schedule',
        createdAt: sched.updatedAt || sched.createdAt,
      })
    }

    for (const proj of orchestratorProjects) {
      const pendingWorkstreams = proj.workstreams.filter((ws) => ws.status !== 'done')
      for (const ws of pendingWorkstreams) {
        const tokensPerRun = Math.round(
          Math.max(24_000, Math.round(historicalAvgTokensPerRun * 0.65)) * historicalRetryMultiplier,
        )
        const plannedRunsCount = ws.priority === 'critical' || ws.priority === 'high' ? 3 : 2
        const projectedAdditionalTokens = tokensPerRun * plannedRunsCount
        const model = ws.role?.toLowerCase().includes('arch') ? 'gemini-2.5-pro' : 'gemini-2.5-flash'
        const pTok = Math.round(projectedAdditionalTokens * (promptTokenSharePct / 100))
        const cTok = Math.round(projectedAdditionalTokens * (completionTokenSharePct / 100))
        const tTok = Math.max(0, projectedAdditionalTokens - pTok - cTok)
        const projectedAdditionalCostUsd = computeInferenceCostUsd({
          model,
          promptTokens: pTok,
          completionTokens: cTok,
          toolResultTokens: tTok,
        })

        allPlannedTasks.push({
          id: `ws_plan_${ws.id}`,
          projectId: proj.id,
          projectName: proj.name,
          agentId: ws.agentId,
          taskTitle: `Orchestrator workstream: ${ws.goal || ws.role}`,
          skillSlug: null,
          model,
          plannedRunsCount,
          estimatedTokensPerRun: tokensPerRun,
          complexityTier: ws.priority === 'critical' ? 'deep_audit' : ws.priority === 'high' ? 'intensive' : 'standard',
          projectedAdditionalTokens,
          projectedAdditionalCostUsd,
          source: 'orchestrator_workstream',
          createdAt: ws.updatedAt,
        })
      }
    }

    const forecastProjectIds = Array.from(
      new Set([...projectAttributions.map((p) => p.projectId), ...allPlannedTasks.map((t) => t.projectId)]),
    )

    const ackSet = new Set(data.acknowledgedAlertIds ?? [])
    const activeAlerts: BudgetAlertNotification[] = []

    const projectProjections: ProjectFutureCostProjection[] = forecastProjectIds
      .map((projectId) => {
        const existingProj = projectAttributions.find((p) => p.projectId === projectId)
        const plannedForProj = allPlannedTasks.filter((t) => t.projectId === projectId).map((t) => ({ ...t }))
        const projectName =
          existingProj?.projectName ??
          plannedForProj[0]?.projectName ??
          projectMap.get(projectId)?.projectName ??
          projectId

        const currentSpendUsd = existingProj?.inferenceCostUsd ?? 0
        const projWorkflows = workflowItems.filter((w) => w.projectId === projectId)
        const sampleRunsCount = projWorkflows.length
        const avgTokensPerRun =
          sampleRunsCount > 0
            ? Math.round(projWorkflows.reduce((s, w) => s + w.tokensConsumed, 0) / sampleRunsCount)
            : historicalAvgTokensPerRun
        const avgCostPerRunUsd =
          sampleRunsCount > 0
            ? Math.round((projWorkflows.reduce((s, w) => s + w.costUsd, 0) / sampleRunsCount) * 10000) / 10000
            : Math.round((avgTokensPerRun / 1_000_000) * 1.5 * 10000) / 10000
        const dominantModel = projWorkflows[0]?.model ?? plannedForProj[0]?.model ?? 'gemini-2.5-flash'

        const projectedAdditionalCostUsd =
          Math.round(plannedForProj.reduce((s, t) => s + t.projectedAdditionalCostUsd, 0) * 10000) / 10000

        const projectedTotalCostUsd = Math.round((currentSpendUsd + projectedAdditionalCostUsd) * 10000) / 10000
        const p90ProjectedTotalCostUsd =
          Math.round((currentSpendUsd + projectedAdditionalCostUsd * 1.28) * 10000) / 10000

        const alertCfg = (data.alertConfigs ?? []).find((c) => c.projectId.toLowerCase() === projectId.toLowerCase())
        const budgetCfg = data.budgets.find(
          (b) => b.targetType === 'project' && b.targetId.toLowerCase() === projectId.toLowerCase(),
        )

        const definedProjectLimitUsd =
          alertCfg?.definedLimitUsd ?? budgetCfg?.allocatedBudgetUsd ?? existingProj?.allocatedBudgetUsd ?? 2.5
        const alertThresholdPct = alertCfg?.alertThresholdPct ?? 85
        const alertTriggerUsd = Math.round(definedProjectLimitUsd * (alertThresholdPct / 100) * 10000) / 10000

        const projectedUtilizationPct =
          definedProjectLimitUsd > 0 ? Math.round((projectedTotalCostUsd / definedProjectLimitUsd) * 1000) / 10 : 0

        const exceedsProjectLimit = projectedTotalCostUsd > definedProjectLimitUsd
        const exceedsAlertThreshold = projectedTotalCostUsd >= alertTriggerUsd
        const projectedOverageUsd =
          Math.round(Math.max(0, projectedTotalCostUsd - definedProjectLimitUsd) * 10000) / 10000

        const status: ProjectFutureCostProjection['status'] = exceedsProjectLimit
          ? 'budget_alert_triggered'
          : exceedsAlertThreshold
            ? 'approaching_threshold'
            : 'within_budget'

        if (exceedsAlertThreshold || exceedsProjectLimit) {
          const alertId = `balert_${projectId}`
          const triggeringTasks = plannedForProj.slice(0, 4).map((t) => t.taskTitle)

          activeAlerts.push({
            id: alertId,
            projectId,
            projectName,
            severity: exceedsProjectLimit ? 'critical' : 'warning',
            currentSpendUsd,
            projectedAdditionalCostUsd,
            projectedTotalCostUsd,
            definedLimitUsd: definedProjectLimitUsd,
            alertThresholdPct,
            projectedUtilizationPct,
            overageUsd: projectedOverageUsd,
            triggeringTasks,
            message: exceedsProjectLimit
              ? `BUDGET ALERT (CRITICAL): the projected cost of project "${projectName}" ($${projectedTotalCostUsd.toFixed(4)}) exceeds the defined limit of $${definedProjectLimitUsd.toFixed(2)} by $${projectedOverageUsd.toFixed(4)} (${projectedUtilizationPct}% of the limit).`
              : `BUDGET WARNING: the projected cost of project "${projectName}" ($${projectedTotalCostUsd.toFixed(4)}) passed the alert threshold of ${alertThresholdPct}% ($${alertTriggerUsd.toFixed(4)} of the $${definedProjectLimitUsd.toFixed(2)} limit).`,
            recommendedMitigation:
              'Switch the scheduled standard-priority Dojo runs to the gemini-2.5-flash model with the ?profile=gateway profile and enable the cross-agent semantic tool cache.',
            triggeredAt: new Date().toISOString(),
            acknowledged: ackSet.has(alertId),
          })
        }

        return {
          projectId,
          projectName,
          currentSpendUsd,
          projectedAdditionalCostUsd,
          projectedTotalCostUsd,
          p90ProjectedTotalCostUsd,
          definedProjectLimitUsd,
          alertThresholdPct,
          alertTriggerUsd,
          projectedUtilizationPct,
          projectedOverageUsd,
          status,
          historicalExecutionPattern: {
            sampleRunsCount: Math.max(1, sampleRunsCount),
            avgTokensPerRun,
            avgCostPerRunUsd,
            retryOverheadMultiplier: historicalRetryMultiplier,
            dominantModel,
          },
          plannedDojoTasksCount: plannedForProj.length,
          plannedRunsTotal: plannedForProj.reduce((s, t) => s + t.plannedRunsCount, 0),
          plannedTasks: plannedForProj,
        }
      })
      .sort((a, b) => b.projectedTotalCostUsd - a.projectedTotalCostUsd)

    const totalCurrentSpendUsd =
      Math.round(projectProjections.reduce((s, p) => s + p.currentSpendUsd, 0) * 10000) / 10000
    const totalProjectedAdditionalCostUsd =
      Math.round(projectProjections.reduce((s, p) => s + p.projectedAdditionalCostUsd, 0) * 10000) / 10000
    const totalProjectedCostUsd = Math.round((totalCurrentSpendUsd + totalProjectedAdditionalCostUsd) * 10000) / 10000
    const totalDefinedLimitsUsd =
      Math.round(projectProjections.reduce((s, p) => s + p.definedProjectLimitUsd, 0) * 100) / 100
    const overallProjectedUtilizationPct =
      totalDefinedLimitsUsd > 0 ? Math.round((totalProjectedCostUsd / totalDefinedLimitsUsd) * 1000) / 10 : 0

    const futureCostPredictor: FutureCostPredictorReport = {
      evaluatedAt: new Date().toISOString(),
      projectionHorizonDays: horizonDays,
      historicalCalibration: {
        totalHistoricalRunsSampled: Math.max(1, historicalTokenSamples.length),
        historicalAvgTokensPerRun,
        historicalP95TokensPerRun,
        historicalRetryMultiplier,
        promptTokenSharePct,
        completionTokenSharePct,
        toolResultTokenSharePct,
      },
      summary: {
        totalCurrentSpendUsd,
        totalProjectedAdditionalCostUsd,
        totalProjectedCostUsd,
        totalDefinedLimitsUsd,
        overallProjectedUtilizationPct,
        projectsExceedingThresholdCount: projectProjections.filter((p) => p.status !== 'within_budget').length,
        projectsExceedingLimitCount: projectProjections.filter((p) => p.status === 'budget_alert_triggered').length,
        activeBudgetAlertsCount: activeAlerts.length,
      },
      projectProjections,
      activeAlerts,
      thresholdConfigs: (data.alertConfigs ?? []).map((c) => ({ ...c })),
    }

    return {
      evaluatedAt: new Date().toISOString(),
      modelPricingTable: MODEL_PRICING_TABLE,
      summary: {
        totalTokensConsumed,
        totalPromptTokens,
        totalCompletionTokens,
        totalToolResultTokens,
        totalInferenceCostUsd,
        totalAllocatedBudgetUsd,
        budgetUtilizationPct,
        activeAgentsCount: agentAttributions.length,
        activeProjectsCount: projectAttributions.length,
        workflowsAnalyzedCount: workflowItems.length,
        topConsumingAgent: topAgent
          ? {
              agentId: topAgent.agentId,
              costUsd: topAgent.inferenceCostUsd,
              tokens: topAgent.totalTokens,
            }
          : null,
        topConsumingProject: topProject
          ? {
              projectId: topProject.projectId,
              projectName: topProject.projectName,
              costUsd: topProject.inferenceCostUsd,
              tokens: topProject.totalTokens,
            }
          : null,
        topConsumingWorkflow: topWorkflow
          ? {
              workflowId: topWorkflow.workflowId,
              workflowName: topWorkflow.workflowName,
              costUsd: topWorkflow.costUsd,
              tokens: topWorkflow.tokensConsumed,
            }
          : null,
        avgCostPerVerifiedOutcomeUsd,
      },
      agentAttributions,
      projectAttributions,
      workflowConsumptions: workflowItems,
      customLedgerRecords: data.ledger,
      futureCostPredictor,
    }
  }
}

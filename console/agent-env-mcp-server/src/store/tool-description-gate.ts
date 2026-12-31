/**
 * R550/R551: approval gate for tool, resource, prompt and skill descriptions.
 *
 * The first full catalogue scan seeds approved baseline descriptions. After
 * that, a changed or suspicious description creates a pending record and, in
 * enforce mode, blocks calls until an operator approves it. Log-only mode
 * records the alert and lets the call run. Every blocked call records the full
 * invocation arguments on the pending record.
 *
 * R551 adds subject kinds (tool, resource, prompt, skill), per-kind pending
 * records and configurable pending TTL with startup cleanup. Approved baseline
 * entries are never removed by cleanup.
 */
import { randomBytes } from 'node:crypto'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { writeLog } from '../lib/structured-log.js'
import {
  scanToolDefinitionMetadata,
  scanToolDescription,
  toolDefinitionMetadataHash,
  toolDefinitionMetadataParts,
  type ToolDescriptionFinding,
  type ToolDefinitionMetadata,
  type ToolMetadataScan,
} from '../lib/tool-description-guard.js'
import {
  changedToolDefinitionFields,
  toolDefinitionHash,
  toolDefinitionHashParts,
} from '../lib/tool-definition-hash.js'

export type ToolDescriptionGuardMode = 'enforce' | 'log-only'
export type ToolDescriptionSubjectKind = 'tool' | 'resource' | 'prompt' | 'skill'

export const DEFAULT_PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000

/** R581: opt-in flag for hashing the whole tool definition (default off, old behavior). */
export const TOOL_GATE_METADATA_ENV = 'MCP_TOOL_GATE_METADATA'

export function toolGateMetadataEnabled(): boolean {
  const raw = (process.env[TOOL_GATE_METADATA_ENV] ?? process.env.AGENT_ENV_TOOL_DESCRIPTION_METADATA ?? '')
    .trim()
    .toLowerCase()
  return raw === '1' || raw === 'true' || raw === 'on' || raw === 'yes'
}

export interface ApprovedToolDescription {
  tool: string
  subject?: string
  subjectKind?: ToolDescriptionSubjectKind
  objectKind?: ToolDescriptionSubjectKind
  hash: string
  /** R581: description-only digest kept so flag-off mode and legacy migration stay compatible. */
  descriptionHash?: string
  /** R581: full definition digest (description + title + annotations + schemas) when metadata mode is on. */
  metadataHash?: string
  /** R581: per-field digests used to report which definition field changed. */
  metadataParts?: Record<string, string>
  /** R582: result of the bounded metadata poisoning scan (advisory findings). */
  metadataScan?: ToolMetadataScan
  description: string
  approvedAt: string
  approvedBy: string
  /** R555: optional approval expiry; after this time the entry returns to pending. */
  expiresAt?: string | null
  source: 'baseline' | 'approval' | 'restore'
}

export interface PendingToolDescription {
  tool: string
  subject?: string
  subjectKind?: ToolDescriptionSubjectKind
  objectKind?: ToolDescriptionSubjectKind
  kind: 'new' | 'changed' | 'suspicious'
  hash: string
  previousHash: string | null
  /** R581: metadata-mode digests and changed field names for the approval diff. */
  descriptionHash?: string
  previousDescriptionHash?: string
  metadataHash?: string
  metadataParts?: Record<string, string>
  previousMetadataParts?: Record<string, string>
  /** R582: metadata poisoning scan result and previous scan kept for restore. */
  metadataScan?: ToolMetadataScan
  previousMetadataScan?: ToolMetadataScan
  changedFields?: string[]
  description: string
  previousDescription: string | null
  findings: ToolDescriptionFinding[]
  detectedAt: string
  firstAttemptAt: string | null
  lastAttemptAt: string | null
  /** R557: expiry of the approval this pending item came from, when known. */
  expiresAt?: string | null
  invocation: {
    arguments: unknown
    at: string
    sessionId: string | null
    tokenId: string | null
    agent: string | null
    tool: string
    subjectKind?: ToolDescriptionSubjectKind
    subject?: string
  } | null
}

export interface ToolDescriptionAlertRecord {
  id: string
  at: string
  kind:
    | 'new_tool'
    | 'description_changed'
    | 'suspicious_description'
    | 'log_only_would_block'
    | 'approved'
    | 'rejected'
    | 'mode_changed'
    | 'pending_pruned'
    | 'unapproved'
    | 'expired'
    | 'restored'
    | 'expiring'
  tool: string | null
  subject?: string | null
  subjectKind?: ToolDescriptionSubjectKind | null
  objectKind?: ToolDescriptionSubjectKind | null
  hash: string | null
  previousHash: string | null
  findings: ToolDescriptionFinding[]
  mode: ToolDescriptionGuardMode
  message: string
}

export interface ToolMetadataScanSummary {
  toolsScanned: number
  toolsWithFindings: number
  findingCount: number
  classes: Record<string, number>
  findings: Array<{
    subject: string
    subjectKind: ToolDescriptionSubjectKind
    field: string | null
    class: string
    severity: 'high' | 'medium'
    reason: string
  }>
}

export interface ToolDescriptionGateState {
  schemaVersion: 1
  version: 1
  bootstrapped: boolean
  mode: ToolDescriptionGuardMode
  pendingTtlMs?: number
  /** R557: default approval validity in days (null = no default expiry). */
  defaultExpiryDays?: number | null
  /** R557: selectable expiry templates in days. */
  expiryTemplates?: number[]
  /** R557: how long before expiry an operator notification fires. */
  expiryNoticeLeadMs?: number
  /** R581: count of legacy description-hash approvals migrated into metadata hashes. */
  metadataMigrations?: number
  /** R557: key -> expiresAt already notified, so each entry notifies once. */
  expiryNotifications?: Record<string, string>
  approved: Record<string, ApprovedToolDescription>
  pending: Record<string, PendingToolDescription>
  alerts: ToolDescriptionAlertRecord[]
  updatedAt: string
}

export interface ToolDescriptionCallDecision {
  action: 'allow' | 'block'
  mode: ToolDescriptionGuardMode
  tool: string
  subject?: string
  subjectKind?: ToolDescriptionSubjectKind
  objectKind?: ToolDescriptionSubjectKind
  hash: string
  reason: 'trusted' | 'new' | 'changed' | 'suspicious' | 'log-only' | null
  findings: ToolDescriptionFinding[]
  pending: PendingToolDescription | null
  /** R582: metadata poisoning scan result (advisory second gate direction). */
  metadataScan?: ToolMetadataScan
  /** R589: fields that differ from the last approved definition. */
  changedFields?: string[]
  approvedHash?: string | null
  message: string
  hint: string
}

export interface ToolDescriptionGateStatus {
  ok: true
  bootstrapped: boolean
  mode: ToolDescriptionGuardMode
  effectiveMode: ToolDescriptionGuardMode
  pendingTtlMs: number
  defaultExpiryDays: number | null
  expiryTemplates: number[]
  expiryNoticeLeadMs: number
  lastStartupPruned: number
  metadataHashEnabled: boolean
  metadataMigrations: number
  metadataScan: ToolMetadataScanSummary
  approvedCount: number
  approvedByKind: Record<ToolDescriptionSubjectKind, number>
  pending: PendingToolDescription[]
  alerts: ToolDescriptionAlertRecord[]
  updatedAt: string
}

const MAX_ALERTS = 500

function parseMode(value: unknown): ToolDescriptionGuardMode | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toLowerCase().replace(/_/g, '-')
  if (normalized === 'log-only' || normalized === 'logonly' || normalized === 'log' || normalized === 'monitor' || normalized === 'observe') {
    return 'log-only'
  }
  if (normalized === 'enforce' || normalized === 'enforced' || normalized === 'block') return 'enforce'
  return null
}

function parseSubjectKind(value: unknown): ToolDescriptionSubjectKind | null {
  return value === 'tool' || value === 'resource' || value === 'prompt' || value === 'skill' ? value : null
}

export function subjectKey(kind: ToolDescriptionSubjectKind, subject: string): string {
  return kind === 'tool' ? subject : `${kind}:${subject}`
}

function positiveTtl(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(parsed) || parsed < 1000 || parsed > 365 * 24 * 60 * 60 * 1000) return null
  return Math.floor(parsed)
}


function parseExpiryDays(value: unknown): number | null | undefined {
  if (value === null) return null
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(parsed)) return undefined
  if (parsed === 0) return null
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) return undefined
  return parsed
}

function parseExpiryTemplates(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 12) return null
  const out: number[] = []
  for (const raw of value) {
    const parsed = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : Number.NaN
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) return null
    if (!out.includes(parsed)) out.push(parsed)
  }
  return out.sort((a, b) => a - b)
}

function parseNoticeLeadMs(value: unknown): number | null {
  const hours = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(hours) || !Number.isInteger(hours) || hours < 1 || hours > 8760) return null
  return hours * 60 * 60 * 1000
}

function normalizeEntry(entry: ApprovedToolDescription | PendingToolDescription): ApprovedToolDescription | PendingToolDescription {
  const kind = parseSubjectKind((entry as { subjectKind?: unknown }).subjectKind) ?? 'tool'
  const subject = typeof (entry as { subject?: unknown }).subject === 'string' && (entry as { subject: string }).subject
    ? (entry as { subject: string }).subject
    : entry.tool
  return {
    ...entry,
    tool: subject,
    subject,
    subjectKind: kind,
    objectKind: kind,
  }
}

export class ToolDescriptionGateStore {
  private state: ToolDescriptionGateState = this.emptyState()
  private persistChain: Promise<void> = Promise.resolve()
  private readonly lockDir: string
  private lastStartupPruned = 0
  /** R555: expired approvals waiting to be written to the config audit trail. */
  private expiredEvents: ApprovedToolDescription[] = []

  constructor(private readonly filePath: string) {
    this.lockDir = `${dirname(filePath)}/.locks`
  }

  private emptyState(): ToolDescriptionGateState {
    return {
      schemaVersion: 1,
      version: 1,
      bootstrapped: false,
      mode: 'enforce',
      pendingTtlMs: DEFAULT_PENDING_TTL_MS,
      defaultExpiryDays: null,
      expiryTemplates: [7, 30],
      expiryNoticeLeadMs: 24 * 60 * 60 * 1000,
      metadataMigrations: 0,
      expiryNotifications: {},
      approved: {},
      pending: {},
      alerts: [],
      updatedAt: new Date().toISOString(),
    }
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const raw = await readFile(this.filePath, 'utf8').catch(() => null)
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<ToolDescriptionGateState>
        if (parsed && typeof parsed === 'object') {
          const mode = parseMode(parsed.mode) ?? 'enforce'
          const approved: Record<string, ApprovedToolDescription> = {}
          if (parsed.approved && typeof parsed.approved === 'object') {
            for (const [key, value] of Object.entries(parsed.approved)) {
              if (!value || typeof value !== 'object') continue
              const normalized = normalizeEntry(value as ApprovedToolDescription) as ApprovedToolDescription
              approved[key] = normalized
            }
          }
          const pending: Record<string, PendingToolDescription> = {}
          if (parsed.pending && typeof parsed.pending === 'object') {
            for (const [key, value] of Object.entries(parsed.pending)) {
              if (!value || typeof value !== 'object') continue
              const normalized = normalizeEntry(value as PendingToolDescription) as PendingToolDescription
              pending[key] = normalized
            }
          }
          this.state = {
            schemaVersion: 1,
            version: 1,
            bootstrapped: parsed.bootstrapped === true,
            mode,
            pendingTtlMs: positiveTtl(parsed.pendingTtlMs) ?? DEFAULT_PENDING_TTL_MS,
            defaultExpiryDays: parseExpiryDays(parsed.defaultExpiryDays) ?? null,
            expiryTemplates: parseExpiryTemplates(parsed.expiryTemplates) ?? [7, 30],
            expiryNoticeLeadMs:
              typeof parsed.expiryNoticeLeadMs === 'number' &&
              Number.isFinite(parsed.expiryNoticeLeadMs) &&
              parsed.expiryNoticeLeadMs >= 60 * 60 * 1000 &&
              parsed.expiryNoticeLeadMs <= 8760 * 60 * 60 * 1000
                ? Math.round(parsed.expiryNoticeLeadMs)
                : 24 * 60 * 60 * 1000,
            metadataMigrations:
              typeof parsed.metadataMigrations === 'number' && Number.isFinite(parsed.metadataMigrations)
                ? Math.max(0, Math.floor(parsed.metadataMigrations))
                : 0,
            expiryNotifications:
              parsed.expiryNotifications && typeof parsed.expiryNotifications === 'object'
                ? Object.fromEntries(
                    Object.entries(parsed.expiryNotifications as Record<string, unknown>).filter(
                      (entry): entry is [string, string] => typeof entry[1] === 'string',
                    ),
                  )
                : {},
            approved,
            pending,
            alerts: Array.isArray(parsed.alerts) ? parsed.alerts.slice(-MAX_ALERTS) : [],
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
          }
        }
      } catch {
        // A corrupt trust file starts fresh; the baseline scan rebuilds trust.
        this.state = this.emptyState()
      }
    }
    // R551: startup cleanup removes expired pending entries, never the
    // approved baseline, and writes the removed count to the structured log.
    this.lastStartupPruned = this.prunePending(Date.now())
    writeLog({
      level: this.lastStartupPruned > 0 ? 'warning' : 'info',
      msg: `tool description gate: startup cleanup removed ${this.lastStartupPruned} expired pending record(s) ttlMs=${this.effectivePendingTtlMs()}`,
    })
    if (this.lastStartupPruned > 0) this.persist()
  }

  effectiveMode(): ToolDescriptionGuardMode {
    const envMode = parseMode(process.env.AGENT_ENV_TOOL_DESCRIPTION_GUARD)
    return envMode ?? this.state.mode
  }

  effectivePendingTtlMs(): number {
    const envValue = positiveTtl(process.env.AGENT_ENV_TOOL_DESCRIPTION_PENDING_TTL_MS)
    return envValue ?? positiveTtl(this.state.pendingTtlMs) ?? DEFAULT_PENDING_TTL_MS
  }

  effectiveDefaultExpiryDays(): number | null {
    const raw = this.state.defaultExpiryDays
    return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 3650 ? raw : null
  }

  effectiveExpiryTemplates(): number[] {
    return Array.isArray(this.state.expiryTemplates) && this.state.expiryTemplates.length > 0
      ? [...this.state.expiryTemplates]
      : [7, 30]
  }

  effectiveExpiryNoticeLeadMs(): number {
    const raw = this.state.expiryNoticeLeadMs
    return typeof raw === 'number' && Number.isFinite(raw) && raw >= 60 * 60 * 1000 ? Math.round(raw) : 24 * 60 * 60 * 1000
  }

  isBootstrapped(): boolean {
    return this.state.bootstrapped
  }

  private prunePending(nowMs: number): number {
    const ttl = this.effectivePendingTtlMs()
    let removed = 0
    for (const [key, pending] of Object.entries(this.state.pending)) {
      const detected = Date.parse(pending.detectedAt)
      if (!Number.isFinite(detected) || nowMs - detected >= ttl) {
        delete this.state.pending[key]
        removed += 1
      }
    }
    if (removed > 0) this.state.updatedAt = new Date(nowMs).toISOString()
    return removed
  }

  private persist(): void {
    const snapshot = JSON.stringify(this.state, null, 2) + '\n'
    this.persistChain = this.persistChain
      .then(() => withLock(this.lockDir, 'tool-description-gate', async () => {
        await mkdir(dirname(this.filePath), { recursive: true })
        await writeFileAtomic(this.filePath, snapshot)
      }))
      .catch(() => undefined)
  }

  async flush(): Promise<void> {
    await this.persistChain
  }

  private alert(input: {
    kind: ToolDescriptionAlertRecord['kind']
    tool: string | null
    subjectKind?: ToolDescriptionSubjectKind
    hash: string | null
    previousHash: string | null
    findings: ToolDescriptionFinding[]
    message: string
  }): ToolDescriptionAlertRecord {
    const record: ToolDescriptionAlertRecord = {
      id: `tda_${randomBytes(8).toString('hex')}`,
      at: new Date().toISOString(),
      kind: input.kind,
      tool: input.tool,
      subject: input.tool,
      subjectKind: input.subjectKind ?? (input.tool ? 'tool' : null),
      objectKind: input.subjectKind ?? (input.tool ? 'tool' : null),
      hash: input.hash,
      previousHash: input.previousHash,
      findings: input.findings.slice(0, 20),
      mode: this.effectiveMode(),
      message: input.message,
    }
    this.state.alerts.push(record)
    if (this.state.alerts.length > MAX_ALERTS) this.state.alerts = this.state.alerts.slice(-MAX_ALERTS)
    this.state.updatedAt = record.at
    writeLog({
      level: 'warning',
      msg: `tool description guard: alert=${input.kind} subjectKind=${record.subjectKind ?? 'tool'} subject=${input.tool ?? 'unknown'} mode=${record.mode} ${input.message}`,
      tool: input.tool,
    })
    return record
  }

  /** R550 compatibility wrapper for tool descriptions; R581 adds optional definition metadata. */
  inspectRegistration(
    tool: string,
    description: string,
    knownTools?: string[],
    metadata?: ToolDefinitionMetadata,
  ): ToolDescriptionCallDecision {
    return this.inspectSubject({ subjectKind: 'tool', subject: tool, description, knownTools, metadata })
  }

  /** Synchronous scan used while tools, resources, prompts and skills register. */
  inspectSubject(input: {
    subjectKind: ToolDescriptionSubjectKind
    subject: string
    description: string
    knownTools?: string[]
    metadata?: ToolDefinitionMetadata
  }): ToolDescriptionCallDecision {
    const subjectKind = input.subjectKind
    const subject = input.subject
    const key = subjectKey(subjectKind, subject)
    const scan = scanToolDescription({ name: subject, description: input.description, knownTools: input.knownTools })
    const metadataScan = input.metadata
      ? scanToolDefinitionMetadata({
          name: subject,
          description: input.description,
          title: input.metadata.title ?? null,
          annotations: input.metadata.annotations ?? null,
          inputSchema: input.metadata.inputSchema,
          outputSchema: input.metadata.outputSchema,
        })
      : undefined
    const metadataFindings =
      metadataScan?.findings.filter(
        (finding) => !(finding.field === 'description' && scan.findings.some((base) => base.class === finding.class)),
      ) ?? []
    const findings = [...scan.findings, ...metadataFindings]
    const suspicious = scan.suspicious || Boolean(metadataScan?.suspicious)
    const classes = [...new Set(findings.map((finding) => finding.class))]
    const descriptionHash = scan.hash
    // R589: the definition hash gate is always on for tools. It covers name,
    // description, title, input and output schemas and annotations; key order
    // and whitespace are canonicalized away.
    const metadataMode = subjectKind === 'tool'
    const definitionInput = { name: subject, description: input.description, ...(input.metadata ?? {}) }
    const metadataParts = metadataMode ? toolDefinitionHashParts(definitionInput) : undefined
    const activeHash = metadataMode ? toolDefinitionHash(definitionInput) : descriptionHash
    const now = new Date().toISOString()
    const mode = this.effectiveMode()
    if (!this.state.bootstrapped) {
      if (suspicious) {
        const existing = this.state.pending[key]
        if (!existing || existing.hash !== activeHash) {
          this.state.pending[key] = {
            tool: subject,
            subject,
            subjectKind,
            objectKind: subjectKind,
            kind: 'suspicious',
            hash: activeHash,
            previousHash: null,
            descriptionHash,
            ...(metadataParts
              ? { metadataHash: activeHash, metadataParts, changedFields: ['description'] }
              : {}),
            ...(metadataScan ? { metadataScan } : {}),
            description: input.description,
            previousDescription: null,
            findings: findings,
            detectedAt: now,
            firstAttemptAt: null,
            lastAttemptAt: null,
            invocation: existing?.invocation ?? null,
          }
          this.alert({
            kind: 'suspicious_description',
            tool: subject,
            subjectKind,
            hash: activeHash,
            previousHash: null,
            findings: findings,
            message: `baseline ${subjectKind} description has suspicious findings (${classes.join(',')})`,
          })
          this.persist()
        }
        return this.decisionFor({ subjectKind, subject, hash: activeHash, findings: findings, metadataScan, mode, reason: 'suspicious' })
      }
      if (!this.state.approved[key] || this.state.approved[key]!.hash !== activeHash) {
        this.state.approved[key] = {
          tool: subject,
          subject,
          subjectKind,
          objectKind: subjectKind,
          hash: activeHash,
          descriptionHash,
          ...(metadataParts ? { metadataHash: activeHash, metadataParts } : {}),
          ...(metadataScan ? { metadataScan } : {}),
          description: input.description,
          approvedAt: now,
          approvedBy: 'baseline',
          source: 'baseline',
        }
        this.state.updatedAt = now
      }
      return {
        action: 'allow',
        mode,
        tool: subject,
        subject,
        subjectKind,
        objectKind: subjectKind,
        hash: activeHash,
        reason: 'trusted',
        findings: findings,
        ...(metadataScan ? { metadataScan } : {}),
        pending: null,
        message: `${subjectKind} "${subject}" description matches the baseline.`,
        hint: '',
      }
    }
    this.prunePending(Date.now())
    this.expireDueApprovals(Date.now())
    let approved = this.state.approved[key]
    // R581/R589: migrate a legacy approval to the new definition hash once,
    // without a pending block, when the stored definition fields still match.
    // Description-only legacy entries migrate when the description matches.
    if (metadataMode && approved && approved.hash !== activeHash && approved.metadataHash !== activeHash) {
      const legacyDescriptionOnly =
        !approved.metadataParts && !approved.metadataHash && (approved.hash === descriptionHash || approved.descriptionHash === descriptionHash)
      let legacyPartsMatch = false
      if (approved.metadataParts) {
        const recomputedLegacy = toolDefinitionMetadataParts({ description: input.description, ...(input.metadata ?? {}) })
        const previousParts = approved.metadataParts
        // Only a genuine R581 digest (hash of the stored legacy parts) migrates;
        // any other mismatching digest is treated as changed and blocks.
        legacyPartsMatch =
          approved.metadataHash === toolDefinitionMetadataHash(previousParts) &&
          ['description', 'title', 'annotations', 'inputSchema', 'outputSchema'].every(
            (field) => (recomputedLegacy[field] ?? '') === (previousParts[field] ?? ''),
          )
      }
      if (legacyDescriptionOnly || legacyPartsMatch) {
        const migrated: ApprovedToolDescription = {
          ...approved,
          hash: activeHash,
          descriptionHash,
          metadataHash: activeHash,
          metadataParts,
        }
        this.state.approved[key] = migrated
        this.state.metadataMigrations = (this.state.metadataMigrations ?? 0) + 1
        this.state.updatedAt = now
        this.persist()
        approved = migrated
        writeLog({
          level: 'info',
          msg: `tool description gate: migrated legacy hash for ${subjectKind} ${subject} to definition hash`,
          tool: subject,
        })
      }
    }
    const approvedMatches = metadataMode
      ? Boolean(approved && approved.hash === activeHash)
      : Boolean(approved && approved.hash === descriptionHash)
    if (approvedMatches) {
      if (this.state.pending[key]) {
        delete this.state.pending[key]
        this.persist()
      }
      return {
        action: 'allow',
        mode,
        tool: subject,
        subject,
        subjectKind,
        objectKind: subjectKind,
        hash: activeHash,
        reason: 'trusted',
        findings: findings,
        ...(metadataScan ? { metadataScan } : {}),
        pending: null,
        message: `${subjectKind} "${subject}" description is approved.`,
        hint: '',
      }
    }
    const changeKind: PendingToolDescription['kind'] = !approved
      ? suspicious ? 'suspicious' : 'new'
      : suspicious ? 'suspicious' : 'changed'
    const existing = this.state.pending[key]
    if (!existing || existing.hash !== activeHash) {
      const changedFields = metadataParts
        ? approved?.metadataParts
          ? changedToolDefinitionFields(approved.metadataParts, metadataParts)
          : ['description']
        : undefined
      this.state.pending[key] = {
        tool: subject,
        subject,
        subjectKind,
        objectKind: subjectKind,
        kind: changeKind,
        hash: activeHash,
        previousHash: approved?.hash ?? null,
        descriptionHash,
        ...(approved ? { previousDescriptionHash: approved.descriptionHash ?? (approved.metadataHash ? undefined : approved.hash) } : {}),
        ...(metadataParts
          ? { metadataHash: activeHash, metadataParts, ...(changedFields ? { changedFields } : {}) }
          : {}),
        ...(approved?.metadataParts ? { previousMetadataParts: approved.metadataParts } : {}),
        ...(metadataScan ? { metadataScan } : {}),
        ...(approved?.metadataScan ? { previousMetadataScan: approved.metadataScan } : {}),
        description: input.description,
        previousDescription: approved?.description ?? null,
        findings: findings,
        detectedAt: now,
        firstAttemptAt: null,
        lastAttemptAt: null,
        invocation: existing?.invocation ?? null,
      }
      if (!approved) {
        this.alert({
          kind: 'new_tool',
          tool: subject,
          subjectKind,
          hash: activeHash,
          previousHash: null,
          findings: findings,
          message: suspicious
            ? `new ${subjectKind} with suspicious description (${classes.join(',')})`
            : `new ${subjectKind} is waiting for explicit approval`,
        })
      } else {
        const fieldSuffix =
          changedFields && changedFields.length > 0 && changedFields.some((field) => field !== 'description')
            ? ` (${changedFields.join(', ')})`
            : ''
        this.alert({
          kind: 'description_changed',
          tool: subject,
          subjectKind,
          hash: activeHash,
          previousHash: approved.hash,
          findings: findings,
          message: suspicious
            ? `${subjectKind} description changed with suspicious findings (${classes.join(',')})`
            : `${subjectKind} description changed${fieldSuffix} and is waiting for explicit approval`,
        })
      }
      this.persist()
    }
    const pendingNow = this.state.pending[key]
    const effectiveKind = pendingNow && pendingNow.hash === activeHash ? pendingNow.kind : changeKind
    return this.decisionFor({
      subjectKind,
      subject,
      hash: activeHash,
      findings: findings,
      metadataScan,
      mode,
      reason: effectiveKind === 'suspicious' ? 'suspicious' : effectiveKind === 'changed' ? 'changed' : 'new',
    })
  }

  private decisionFor(input: {
    subjectKind: ToolDescriptionSubjectKind
    subject: string
    hash: string
    findings: ToolDescriptionFinding[]
    metadataScan?: ToolMetadataScan
    mode: ToolDescriptionGuardMode
    reason: 'new' | 'changed' | 'suspicious'
  }): ToolDescriptionCallDecision {
    const { subjectKind, subject, hash, findings, metadataScan, mode, reason } = input
    const pending = this.state.pending[subjectKey(subjectKind, subject)] ?? null
    if (mode === 'log-only') {
      return {
        action: 'allow',
        mode,
        tool: subject,
        subject,
        subjectKind,
        objectKind: subjectKind,
        hash,
        reason: 'log-only',
        findings,
        ...(metadataScan ? { metadataScan } : {}),
        pending,
        message: `Log-only mode: ${subjectKind} "${subject}" would be blocked (${reason}) until an operator approves its description.`,
        hint: 'Review the description approval in the console; switch the guard to enforce to block changed descriptions.',
      }
    }
    if (reason === 'new') {
      return {
        action: 'allow',
        mode,
        tool: subject,
        subject,
        subjectKind,
        objectKind: subjectKind,
        hash,
        reason: 'new',
        findings,
        ...(metadataScan ? { metadataScan } : {}),
        pending,
        message: `New ${subjectKind} "${subject}" is not in the trusted baseline; an alert was recorded.`,
        hint: 'Review the new description in the console and approve it to add it to the trusted baseline.',
      }
    }
    const changed = pending?.changedFields?.length ? ` (${pending.changedFields.join(', ')})` : ''
    const mismatch =
      pending?.previousHash && pending.previousHash !== hash
        ? `definition hash ${hash.slice(0, 12)} does not match approved ${pending.previousHash.slice(0, 12)}${changed}`
        : 'its description is changed'
    return {
      action: 'block',
      mode,
      tool: subject,
      subject,
      subjectKind,
      objectKind: subjectKind,
      hash,
      reason,
      findings,
      ...(metadataScan ? { metadataScan } : {}),
      pending,
      changedFields: pending?.changedFields ?? [],
      approvedHash: pending?.previousHash ?? null,
      message: `${subjectKind} "${subject}" is blocked: ${mismatch} and needs explicit operator approval.`,
      hint: 'Ask the operator to review the full invocation arguments and the definition diff in the console, then retry.',
    }
  }

  /** On-the-fly scan used before every tool call, resource read, prompt get or skill read. */
  async inspectCall(input: {
    tool: string
    description: string
    metadata?: ToolDefinitionMetadata
    arguments: unknown
    sessionId?: string | null
    tokenId?: string | null
    agent?: string | null
    subjectKind?: ToolDescriptionSubjectKind
    subject?: string
  }): Promise<ToolDescriptionCallDecision> {
    const subjectKind = input.subjectKind ?? 'tool'
    const subject = input.subject ?? input.tool
    const key = subjectKey(subjectKind, subject)
    const registration = this.inspectSubject({
      subjectKind,
      subject,
      description: input.description,
      metadata: input.metadata,
    })
    if (registration.action === 'allow' && registration.reason === 'trusted') return registration
    const now = new Date().toISOString()
    const pending = this.state.pending[key]
    if (pending) {
      pending.invocation = {
        arguments: input.arguments,
        at: now,
        sessionId: input.sessionId ?? null,
        tokenId: input.tokenId ?? null,
        agent: input.agent ?? null,
        tool: subject,
        subjectKind,
        subject,
      }
      pending.firstAttemptAt = pending.firstAttemptAt ?? now
      pending.lastAttemptAt = now
      this.state.updatedAt = now
    }
    const decision = { ...registration, pending: pending ?? registration.pending }
    if (decision.action === 'allow' && decision.reason === 'log-only') {
      const logKey = `${key}:${decision.hash}`
      if (!this.loggedLogOnly.has(logKey)) {
        this.loggedLogOnly.add(logKey)
        this.alert({
          kind: 'log_only_would_block',
          tool: subject,
          subjectKind,
          hash: decision.hash,
          previousHash: pending?.previousHash ?? null,
          findings: decision.findings,
          message: `log-only mode allowed a ${subjectKind} call that enforce mode would block`,
        })
      }
    }
    this.persist()
    await this.flush()
    return decision
  }

  private loggedLogOnly = new Set<string>()

  private findPendingKey(subject: string, subjectKind?: ToolDescriptionSubjectKind): string | null {
    if (subjectKind) {
      const key = subjectKey(subjectKind, subject)
      return this.state.pending[key] ? key : null
    }
    if (this.state.pending[subject]) return subject
    for (const [key, pending] of Object.entries(this.state.pending)) {
      if (pending.tool === subject || pending.subject === subject) return key
    }
    return null
  }

  async approve(
    tool: string,
    actor: string,
    note?: string | null,
    subjectKind?: ToolDescriptionSubjectKind,
    expiresAt?: string | null,
    confirmed?: boolean,
  ): Promise<{ ok: boolean; approved?: ApprovedToolDescription; error?: string }> {
    await this.flush()
    const key = this.findPendingKey(tool, subjectKind)
    const pending = key ? this.state.pending[key] : undefined
    if (!key || !pending) return { ok: false, error: 'no-pending-description' }
    const now = new Date().toISOString()
    const kind = pending.subjectKind ?? subjectKind ?? 'tool'
    const subject = pending.subject ?? pending.tool
    const descriptionChanged =
      pending.previousDescription !== null &&
      pending.description !== pending.previousDescription
    const changedToolDescription =
      kind === 'tool' &&
      (pending.kind === 'changed' || Boolean(pending.previousHash)) &&
      (descriptionChanged || Boolean(pending.changedFields?.includes('description')))
    if (changedToolDescription && confirmed !== true) return { ok: false, error: 'confirmation-required' }
    let normalizedExpiry: string | null = null
    if (expiresAt === undefined) {
      const defaultDays = this.effectiveDefaultExpiryDays()
      if (defaultDays !== null) normalizedExpiry = new Date(Date.now() + defaultDays * 24 * 60 * 60 * 1000).toISOString()
    } else if (expiresAt && String(expiresAt).trim()) {
      const ms = Date.parse(String(expiresAt))
      if (!Number.isFinite(ms) || ms <= Date.now()) return { ok: false, error: 'invalid-expires-at' }
      normalizedExpiry = new Date(ms).toISOString()
    }
    const approved: ApprovedToolDescription = {
      tool: subject,
      subject,
      subjectKind: kind,
      objectKind: kind,
      hash: pending.hash,
      description: pending.description,
      ...(pending.descriptionHash ? { descriptionHash: pending.descriptionHash } : {}),
      ...(pending.metadataHash ? { metadataHash: pending.metadataHash } : {}),
      ...(pending.metadataParts ? { metadataParts: pending.metadataParts } : {}),
      ...(pending.metadataScan ? { metadataScan: pending.metadataScan } : {}),
      approvedAt: now,
      approvedBy: actor,
      expiresAt: normalizedExpiry,
      source: 'approval',
    }
    this.state.approved[key] = approved
    delete this.state.pending[key]
    if (this.state.expiryNotifications) delete this.state.expiryNotifications[key]
    this.state.updatedAt = now
    this.alert({
      kind: 'approved',
      tool: subject,
      subjectKind: kind,
      hash: pending.hash,
      previousHash: pending.previousHash,
      findings: pending.findings,
      message: `${kind} description approved by ${actor}${normalizedExpiry ? ` until ${normalizedExpiry}` : ''}${note?.trim() ? `: ${note.trim().slice(0, 200)}` : ''}`,
    })
    this.persist()
    await this.flush()
    return { ok: true, approved }
  }

  /** R552: approve every pending subject, optionally filtered by kind. */
  async approveAll(
    actor: string,
    subjectKind?: ToolDescriptionSubjectKind,
    note?: string | null,
    confirmed?: boolean,
  ): Promise<{ ok: true; approvedCount: number; approved: ApprovedToolDescription[]; pendingBefore: number }> {
    await this.flush()
    const targets = Object.values(this.state.pending)
      .filter((pending) => !subjectKind || (pending.subjectKind ?? 'tool') === subjectKind)
      .map((pending) => ({ subject: pending.subject ?? pending.tool, kind: pending.subjectKind ?? 'tool' }))
    const approved: ApprovedToolDescription[] = []
    for (const target of targets) {
      const result = await this.approve(target.subject, actor, note ?? null, target.kind, undefined, confirmed)
      if (result.ok && result.approved) approved.push(result.approved)
    }
    return { ok: true, approvedCount: approved.length, approved, pendingBefore: targets.length }
  }

  /** R553: remove an approved description; the next call is blocked until re-approved. */
  async unapprove(
    subject: string,
    actor: string,
    note?: string | null,
    subjectKind?: ToolDescriptionSubjectKind,
  ): Promise<{ ok: boolean; error?: string; removed?: ApprovedToolDescription; pending?: PendingToolDescription }> {
    await this.flush()
    let approvedKey: string | null = null
    if (subjectKind) {
      const key = subjectKey(subjectKind, subject)
      if (this.state.approved[key]) approvedKey = key
    } else if (this.state.approved[subject]) {
      approvedKey = subject
    } else {
      for (const [key, approved] of Object.entries(this.state.approved)) {
        if ((approved.subject ?? approved.tool) === subject || approved.tool === subject) {
          approvedKey = key
          break
        }
      }
    }
    if (!approvedKey) return { ok: false, error: 'no-approved-description' }
    const approved = this.state.approved[approvedKey]
    if (!approved) return { ok: false, error: 'no-approved-description' }
    const kind = approved.subjectKind ?? 'tool'
    const name = approved.subject ?? approved.tool
    const now = new Date().toISOString()
    delete this.state.approved[approvedKey]
    const pending: PendingToolDescription = {
      tool: name,
      subject: name,
      subjectKind: kind,
      objectKind: kind,
      kind: 'changed',
      hash: approved.hash,
      previousHash: approved.hash,
      ...(approved.descriptionHash ? { descriptionHash: approved.descriptionHash, previousDescriptionHash: approved.descriptionHash } : {}),
      ...(approved.metadataHash ? { metadataHash: approved.metadataHash } : {}),
      ...(approved.metadataParts ? { metadataParts: approved.metadataParts, previousMetadataParts: approved.metadataParts } : {}),
      ...(approved.metadataScan ? { metadataScan: approved.metadataScan, previousMetadataScan: approved.metadataScan } : {}),
      description: approved.description,
      previousDescription: approved.description,
      findings: [],
      detectedAt: now,
      firstAttemptAt: null,
      lastAttemptAt: null,
      expiresAt: approved.expiresAt ?? null,
      invocation: null,
    }
    this.state.pending[approvedKey] = pending
    if (this.state.expiryNotifications) delete this.state.expiryNotifications[approvedKey]
    this.state.updatedAt = now
    this.alert({
      kind: 'unapproved',
      tool: name,
      subjectKind: kind,
      hash: approved.hash,
      previousHash: null,
      findings: [],
      message: `${kind} description unapproved by ${actor}${note?.trim() ? `: ${note.trim().slice(0, 200)}` : ''}`,
    })
    this.persist()
    await this.flush()
    return { ok: true, removed: approved, pending }
  }

  /**
   * R555: approvals whose optional expiresAt passed return to pending as a
   * changed entry (blocking calls until an operator re-approves or restores).
   */
  expireDueApprovals(nowMs = Date.now()): ApprovedToolDescription[] {
    const expired: ApprovedToolDescription[] = []
    let changed = false
    for (const [key, approved] of Object.entries(this.state.approved)) {
      const expiresMs = approved.expiresAt ? Date.parse(approved.expiresAt) : Number.NaN
      if (!Number.isFinite(expiresMs) || nowMs < expiresMs) continue
      const kind = approved.subjectKind ?? 'tool'
      const name = approved.subject ?? approved.tool
      const now = new Date(nowMs).toISOString()
      delete this.state.approved[key]
      const pending: PendingToolDescription = {
        tool: name,
        subject: name,
        subjectKind: kind,
        objectKind: kind,
        kind: 'changed',
        hash: approved.hash,
        previousHash: approved.hash,
        ...(approved.descriptionHash ? { descriptionHash: approved.descriptionHash, previousDescriptionHash: approved.descriptionHash } : {}),
        ...(approved.metadataHash ? { metadataHash: approved.metadataHash } : {}),
        ...(approved.metadataParts ? { metadataParts: approved.metadataParts, previousMetadataParts: approved.metadataParts } : {}),
        description: approved.description,
        previousDescription: approved.description,
        findings: [],
        detectedAt: now,
        firstAttemptAt: null,
        lastAttemptAt: null,
        expiresAt: approved.expiresAt ?? null,
        invocation: null,
      }
      this.state.pending[key] = pending
      if (this.state.expiryNotifications) delete this.state.expiryNotifications[key]
      this.alert({
        kind: 'expired',
        tool: name,
        subjectKind: kind,
        hash: approved.hash,
        previousHash: null,
        findings: [],
        message: `${kind} description approval expired at ${approved.expiresAt ?? 'unknown'} and returned to pending`,
      })
      expired.push(approved)
      this.expiredEvents.push(approved)
      changed = true
    }
    if (changed) {
      this.state.updatedAt = new Date(nowMs).toISOString()
      this.persist()
    }
    return expired
  }

  /** R555: run expiry and return all expired approvals not yet audited. */
  takeExpiredEvents(nowMs = Date.now()): ApprovedToolDescription[] {
    this.expireDueApprovals(nowMs)
    const events = this.expiredEvents.splice(0)
    return events
  }

  /**
   * R556: change an approved entry's expiry without unapproval. The entry
   * stays approved and no pending record is created; only the deadline moves.
   */
  async updateApprovalExpiry(
    subject: string,
    actor: string,
    expiresAt: string | null,
    subjectKind?: ToolDescriptionSubjectKind,
  ): Promise<{
    ok: boolean
    error?: string
    approved?: ApprovedToolDescription
    previousExpiresAt?: string | null
    direction?: 'set' | 'extended' | 'shortened' | 'cleared'
  }> {
    await this.flush()
    this.expireDueApprovals(Date.now())
    let approvedKey: string | null = null
    if (subjectKind) {
      const key = subjectKey(subjectKind, subject)
      if (this.state.approved[key]) approvedKey = key
    } else if (this.state.approved[subject]) {
      approvedKey = subject
    } else {
      for (const [key, approved] of Object.entries(this.state.approved)) {
        if ((approved.subject ?? approved.tool) === subject || approved.tool === subject) {
          approvedKey = key
          break
        }
      }
    }
    if (!approvedKey) return { ok: false, error: 'no-approved-description' }
    const current = this.state.approved[approvedKey]
    if (!current) return { ok: false, error: 'no-approved-description' }
    let normalized: string | null = null
    if (expiresAt !== null && String(expiresAt).trim() !== '') {
      const ms = Date.parse(String(expiresAt))
      if (!Number.isFinite(ms) || ms <= Date.now()) return { ok: false, error: 'invalid-expires-at' }
      normalized = new Date(ms).toISOString()
    }
    const previousExpiresAt = current.expiresAt ?? null
    const previousMs = previousExpiresAt ? Date.parse(previousExpiresAt) : Number.NaN
    const nextMs = normalized ? Date.parse(normalized) : Number.NaN
    const direction: 'set' | 'extended' | 'shortened' | 'cleared' =
      normalized === null
        ? 'cleared'
        : !Number.isFinite(previousMs)
          ? 'set'
          : nextMs > previousMs
            ? 'extended'
            : nextMs < previousMs
              ? 'shortened'
              : 'set'
    const approved: ApprovedToolDescription = {
      ...current,
      expiresAt: normalized,
    }
    this.state.approved[approvedKey] = approved
    if (this.state.expiryNotifications) delete this.state.expiryNotifications[approvedKey]
    this.state.updatedAt = new Date().toISOString()
    this.persist()
    await this.flush()
    return { ok: true, approved, previousExpiresAt, direction }
  }

  /** R555: one-click restore of an unapproved/expired description from its previous approved state. */
  async restore(
    tool: string,
    actor: string,
    note?: string | null,
    subjectKind?: ToolDescriptionSubjectKind,
  ): Promise<{ ok: boolean; approved?: ApprovedToolDescription; error?: string; restoredFromPending?: PendingToolDescription }> {
    await this.flush()
    this.expireDueApprovals(Date.now())
    const key = this.findPendingKey(tool, subjectKind)
    const pending = key ? this.state.pending[key] : undefined
    if (!key || !pending) return { ok: false, error: 'no-pending-description' }
    const kind = pending.subjectKind ?? subjectKind ?? 'tool'
    const subject = pending.subject ?? pending.tool
    const hash = pending.previousHash ?? pending.hash
    const description = pending.previousDescription ?? pending.description
    if (!hash || !description) return { ok: false, error: 'no-previous-description' }
    const now = new Date().toISOString()
    const approved: ApprovedToolDescription = {
      tool: subject,
      subject,
      subjectKind: kind,
      objectKind: kind,
      hash,
      ...(pending.previousMetadataParts ? { metadataHash: hash, metadataParts: pending.previousMetadataParts } : {}),
      ...(pending.previousMetadataScan ? { metadataScan: pending.previousMetadataScan } : {}),
      ...(pending.previousDescriptionHash ? { descriptionHash: pending.previousDescriptionHash } : {}),
      description,
      approvedAt: now,
      approvedBy: actor,
      expiresAt: null,
      source: 'restore',
    }
    this.state.approved[key] = approved
    delete this.state.pending[key]
    if (this.state.expiryNotifications) delete this.state.expiryNotifications[key]
    this.state.updatedAt = now
    this.alert({
      kind: 'restored',
      tool: subject,
      subjectKind: kind,
      hash,
      previousHash: pending.previousHash,
      findings: pending.findings,
      message: `${kind} description restored to the previous approval by ${actor}${note?.trim() ? `: ${note.trim().slice(0, 200)}` : ''}`,
    })
    this.persist()
    await this.flush()
    return { ok: true, approved, restoredFromPending: pending }
  }

  /** R554: list approved descriptions for the console bulk unapprove picker. */
  approvedList(): ApprovedToolDescription[] {
    this.expireDueApprovals(Date.now())
    return Object.values(this.state.approved)
      .map((entry) => ({
        ...entry,
        subject: entry.subject ?? entry.tool,
        subjectKind: entry.subjectKind ?? 'tool',
        objectKind: entry.objectKind ?? entry.subjectKind ?? 'tool',
      }))
      .sort((a, b) => `${a.subjectKind}:${a.subject ?? a.tool}`.localeCompare(`${b.subjectKind}:${b.subject ?? b.tool}`))
  }

  /** R554: unapprove many selected entries; missing entries are reported as skipped. */
  async unapproveMany(
    items: Array<{ tool: string; kind?: ToolDescriptionSubjectKind }>,
    actor: string,
    note?: string | null,
  ): Promise<{
    ok: true
    unapprovedCount: number
    skippedCount: number
    unapproved: Array<{ tool: string; kind: ToolDescriptionSubjectKind; hash: string }>
    skipped: Array<{ tool: string; kind: ToolDescriptionSubjectKind | null; error: string }>
  }> {
    const unapproved: Array<{ tool: string; kind: ToolDescriptionSubjectKind; hash: string }> = []
    const skipped: Array<{ tool: string; kind: ToolDescriptionSubjectKind | null; error: string }> = []
    for (const item of items) {
      const result = await this.unapprove(item.tool, actor, note ?? null, item.kind)
      if (result.ok && result.removed) {
        unapproved.push({
          tool: item.tool,
          kind: result.removed.subjectKind ?? item.kind ?? 'tool',
          hash: result.removed.hash,
        })
      } else {
        skipped.push({ tool: item.tool, kind: item.kind ?? null, error: result.error ?? 'no-approved-description' })
      }
    }
    return { ok: true, unapprovedCount: unapproved.length, skippedCount: skipped.length, unapproved, skipped }
  }

  async reject(
    tool: string,
    actor: string,
    note?: string | null,
    subjectKind?: ToolDescriptionSubjectKind,
  ): Promise<{ ok: boolean; error?: string }> {
    await this.flush()
    const key = this.findPendingKey(tool, subjectKind)
    const pending = key ? this.state.pending[key] : undefined
    if (!key || !pending) return { ok: false, error: 'no-pending-description' }
    const kind = pending.subjectKind ?? subjectKind ?? 'tool'
    const subject = pending.subject ?? pending.tool
    delete this.state.pending[key]
    this.state.updatedAt = new Date().toISOString()
    this.alert({
      kind: 'rejected',
      tool: subject,
      subjectKind: kind,
      hash: pending.hash,
      previousHash: pending.previousHash,
      findings: pending.findings,
      message: `${kind} description rejected by ${actor}${note?.trim() ? `: ${note.trim().slice(0, 200)}` : ''}`,
    })
    this.persist()
    await this.flush()
    return { ok: true }
  }

  async setMode(mode: ToolDescriptionGuardMode, actor: string): Promise<ToolDescriptionGuardMode> {
    await this.flush()
    const previous = this.state.mode
    this.state.mode = mode
    this.state.updatedAt = new Date().toISOString()
    this.alert({
      kind: 'mode_changed',
      tool: null,
      subjectKind: undefined,
      hash: null,
      previousHash: null,
      findings: [],
      message: `mode ${previous} -> ${mode} by ${actor}`,
    })
    this.persist()
    await this.flush()
    return mode
  }

  async setPendingTtlMs(ttlMs: number, actor: string): Promise<{ ttlMs: number; pruned: number }> {
    await this.flush()
    const valid = positiveTtl(ttlMs)
    if (valid === null) throw new Error('pendingTtlMs must be between 1000 and 31536000000')
    this.state.pendingTtlMs = valid
    this.state.updatedAt = new Date().toISOString()
    const pruned = this.prunePending(Date.now())
    if (pruned > 0) {
      writeLog({
        level: 'warning',
        msg: `tool description gate: TTL change by ${actor} removed ${pruned} expired pending record(s) ttlMs=${valid}`,
      })
    }
    this.persist()
    await this.flush()
    return { ttlMs: valid, pruned }
  }

  /** R557: update default expiry days, expiry templates and notice lead time. */
  async setExpiryPolicy(
    input: { defaultExpiryDays?: number | null; expiryTemplates?: number[]; expiryNoticeHours?: number },
    actor: string,
  ): Promise<{
    defaultExpiryDays: number | null
    expiryTemplates: number[]
    expiryNoticeLeadMs: number
  }> {
    await this.flush()
    let nextDefault = this.effectiveDefaultExpiryDays()
    if (input.defaultExpiryDays !== undefined) {
      const parsed = parseExpiryDays(input.defaultExpiryDays)
      if (parsed === undefined) throw new Error('defaultExpiryDays must be null or an integer between 1 and 3650.')
      nextDefault = parsed
    }
    let nextTemplates = this.effectiveExpiryTemplates()
    if (input.expiryTemplates !== undefined) {
      const parsed = parseExpiryTemplates(input.expiryTemplates)
      if (!parsed) throw new Error('expiryTemplates must contain 1-12 integers between 1 and 3650 days.')
      nextTemplates = parsed
    }
    let nextLead = this.effectiveExpiryNoticeLeadMs()
    if (input.expiryNoticeHours !== undefined) {
      const parsed = parseNoticeLeadMs(input.expiryNoticeHours)
      if (parsed === null) throw new Error('expiryNoticeHours must be an integer between 1 and 8760.')
      nextLead = parsed
    }
    this.state.defaultExpiryDays = nextDefault
    this.state.expiryTemplates = nextTemplates
    this.state.expiryNoticeLeadMs = nextLead
    this.state.updatedAt = new Date().toISOString()
    this.alert({
      kind: 'mode_changed',
      tool: null,
      subjectKind: undefined,
      hash: null,
      previousHash: null,
      findings: [],
      message: `expiry policy updated by ${actor}: defaultDays=${nextDefault ?? 'none'} templates=${nextTemplates.join(',')} noticeHours=${Math.round(nextLead / 3_600_000)}`,
    })
    this.persist()
    await this.flush()
    return { defaultExpiryDays: nextDefault, expiryTemplates: nextTemplates, expiryNoticeLeadMs: nextLead }
  }

  /** R557: collect approvals entering the pre-expiry notification window once per entry. */
  takeExpiringApprovalEvents(nowMs = Date.now()): Array<{
    tool: string
    subject: string
    subjectKind: ToolDescriptionSubjectKind
    hash: string
    expiresAt: string
    msRemaining: number
  }> {
    const leadMs = this.effectiveExpiryNoticeLeadMs()
    const notifications = this.state.expiryNotifications ?? (this.state.expiryNotifications = {})
    const events: Array<{
      tool: string
      subject: string
      subjectKind: ToolDescriptionSubjectKind
      hash: string
      expiresAt: string
      msRemaining: number
    }> = []
    let changed = false
    for (const [key, approved] of Object.entries(this.state.approved)) {
      if (!approved.expiresAt) {
        if (notifications[key]) {
          delete notifications[key]
          changed = true
        }
        continue
      }
      const expiresMs = Date.parse(approved.expiresAt)
      if (!Number.isFinite(expiresMs) || expiresMs <= nowMs || expiresMs - nowMs > leadMs) continue
      if (notifications[key] === approved.expiresAt) continue
      notifications[key] = approved.expiresAt
      changed = true
      const subject = approved.subject ?? approved.tool
      events.push({
        tool: approved.tool,
        subject,
        subjectKind: approved.subjectKind ?? 'tool',
        hash: approved.hash,
        expiresAt: approved.expiresAt,
        msRemaining: Math.max(0, expiresMs - nowMs),
      })
    }
    for (const key of Object.keys(notifications)) {
      if (!Object.prototype.hasOwnProperty.call(this.state.approved, key)) {
        delete notifications[key]
        changed = true
      }
    }
    if (changed) {
      this.state.updatedAt = new Date().toISOString()
      this.persist()
    }
    return events
  }

  /**
   * The baseline is written synchronously: catalogue builds are synchronous
   * and callers may remove a temporary home immediately after the build.
   */
  finishBootstrap(): void {
    if (this.state.bootstrapped) return
    this.state.bootstrapped = true
    this.state.updatedAt = new Date().toISOString()
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const target = this.filePath
      const temp = `${target}.tmp-${process.pid}`
      writeFileSync(temp, JSON.stringify(this.state, null, 2) + '\n', 'utf8')
      renameSync(temp, target)
    } catch {
      // A failed baseline write must not fail registration.
    }
  }

  async status(): Promise<ToolDescriptionGateStatus> {
    await this.flush()
    this.expireDueApprovals(Date.now())
    await this.flush()
    const approvedByKind: Record<ToolDescriptionSubjectKind, number> = { tool: 0, resource: 0, prompt: 0, skill: 0 }
    for (const approved of Object.values(this.state.approved)) {
      const kind = approved.subjectKind ?? 'tool'
      approvedByKind[kind] += 1
    }
    const metadataScan: ToolMetadataScanSummary = {
      toolsScanned: 0,
      toolsWithFindings: 0,
      findingCount: 0,
      classes: {},
      findings: [],
    }
    const entriesByKey = new Map<string, ApprovedToolDescription | PendingToolDescription>()
    for (const [key, entry] of Object.entries(this.state.approved)) entriesByKey.set(key, entry)
    for (const [key, entry] of Object.entries(this.state.pending)) entriesByKey.set(key, entry)
    for (const entry of entriesByKey.values()) {
      const scan = entry.metadataScan
      if (!scan) continue
      metadataScan.toolsScanned += 1
      if (scan.findings.length === 0) continue
      metadataScan.toolsWithFindings += 1
      metadataScan.findingCount += scan.findings.length
      const kind = entry.subjectKind ?? 'tool'
      const subject = entry.subject ?? entry.tool
      for (const finding of scan.findings) {
        metadataScan.classes[finding.class] = (metadataScan.classes[finding.class] ?? 0) + 1
        if (metadataScan.findings.length < 100) {
          metadataScan.findings.push({
            subject,
            subjectKind: kind,
            field: finding.field ?? null,
            class: finding.class,
            severity: finding.severity,
            reason: finding.reason,
          })
        }
      }
    }
    metadataScan.findings.sort((a, b) =>
      `${a.subjectKind}:${a.subject}:${a.class}:${a.field ?? ''}`.localeCompare(`${b.subjectKind}:${b.subject}:${b.class}:${b.field ?? ''}`),
    )
    return {
      ok: true,
      bootstrapped: this.state.bootstrapped,
      mode: this.state.mode,
      effectiveMode: this.effectiveMode(),
      pendingTtlMs: this.effectivePendingTtlMs(),
      defaultExpiryDays: this.effectiveDefaultExpiryDays(),
      expiryTemplates: this.effectiveExpiryTemplates(),
      expiryNoticeLeadMs: this.effectiveExpiryNoticeLeadMs(),
      lastStartupPruned: this.lastStartupPruned,
      metadataHashEnabled: true,
      metadataMigrations: this.state.metadataMigrations ?? 0,
      metadataScan,
      approvedCount: Object.keys(this.state.approved).length,
      approvedByKind,
      pending: Object.values(this.state.pending)
        .map((pending) => normalizeEntry(pending) as PendingToolDescription)
        .sort((a, b) => `${a.subjectKind}:${a.tool}`.localeCompare(`${b.subjectKind}:${b.tool}`)),
      alerts: this.state.alerts.slice(-100).reverse(),
      updatedAt: this.state.updatedAt,
    }
  }
}

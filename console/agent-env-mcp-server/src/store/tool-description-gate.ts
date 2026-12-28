/**
 * R550: approval gate for new or changed tool descriptions.
 *
 * The first full catalogue scan seeds approved baseline descriptions. After
 * that, a new tool or a changed description creates a pending record and, in
 * enforce mode, blocks every call until an operator approves it. Log-only mode
 * records the alert and lets the call run, like AWS AgentCore's observe mode.
 *
 * Every blocked call records the full invocation arguments on the pending
 * record, so the consent view shows the parameters and not only the tool name.
 */
import { randomBytes } from 'node:crypto'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { writeLog } from '../lib/structured-log.js'
import { scanToolDescription, type ToolDescriptionFinding } from '../lib/tool-description-guard.js'

export type ToolDescriptionGuardMode = 'enforce' | 'log-only'

export interface ApprovedToolDescription {
  tool: string
  hash: string
  description: string
  approvedAt: string
  approvedBy: string
  source: 'baseline' | 'approval'
}

export interface PendingToolDescription {
  tool: string
  kind: 'new' | 'changed' | 'suspicious'
  hash: string
  previousHash: string | null
  description: string
  previousDescription: string | null
  findings: ToolDescriptionFinding[]
  detectedAt: string
  firstAttemptAt: string | null
  lastAttemptAt: string | null
  invocation: {
    arguments: unknown
    at: string
    sessionId: string | null
    tokenId: string | null
    agent: string | null
    tool: string
  } | null
}

export interface ToolDescriptionAlertRecord {
  id: string
  at: string
  kind: 'new_tool' | 'description_changed' | 'suspicious_description' | 'log_only_would_block' | 'approved' | 'rejected' | 'mode_changed'
  tool: string | null
  hash: string | null
  previousHash: string | null
  findings: ToolDescriptionFinding[]
  mode: ToolDescriptionGuardMode
  message: string
}

export interface ToolDescriptionGateState {
  schemaVersion: 1
  version: 1
  bootstrapped: boolean
  mode: ToolDescriptionGuardMode
  approved: Record<string, ApprovedToolDescription>
  pending: Record<string, PendingToolDescription>
  alerts: ToolDescriptionAlertRecord[]
  updatedAt: string
}

export interface ToolDescriptionCallDecision {
  action: 'allow' | 'block'
  mode: ToolDescriptionGuardMode
  tool: string
  hash: string
  reason: 'trusted' | 'new' | 'changed' | 'suspicious' | 'log-only' | null
  findings: ToolDescriptionFinding[]
  pending: PendingToolDescription | null
  message: string
  hint: string
}

export interface ToolDescriptionGateStatus {
  ok: true
  bootstrapped: boolean
  mode: ToolDescriptionGuardMode
  effectiveMode: ToolDescriptionGuardMode
  approvedCount: number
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

export class ToolDescriptionGateStore {
  private state: ToolDescriptionGateState = this.emptyState()
  private persistChain: Promise<void> = Promise.resolve()
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = `${dirname(filePath)}/.locks`
  }

  private emptyState(): ToolDescriptionGateState {
    return {
      schemaVersion: 1,
      version: 1,
      bootstrapped: false,
      mode: 'enforce',
      approved: {},
      pending: {},
      alerts: [],
      updatedAt: new Date().toISOString(),
    }
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const raw = await readFile(this.filePath, 'utf8').catch(() => null)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as Partial<ToolDescriptionGateState>
      if (!parsed || typeof parsed !== 'object') return
      const mode = parseMode(parsed.mode) ?? 'enforce'
      this.state = {
        schemaVersion: 1,
        version: 1,
        bootstrapped: parsed.bootstrapped === true,
        mode,
        approved: parsed.approved && typeof parsed.approved === 'object' ? parsed.approved : {},
        pending: parsed.pending && typeof parsed.pending === 'object' ? parsed.pending : {},
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts.slice(-MAX_ALERTS) : [],
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      }
    } catch {
      // A corrupt trust file starts fresh; the baseline scan rebuilds trust.
      this.state = this.emptyState()
    }
  }

  effectiveMode(): ToolDescriptionGuardMode {
    const envMode = parseMode(process.env.AGENT_ENV_TOOL_DESCRIPTION_GUARD)
    return envMode ?? this.state.mode
  }

  isBootstrapped(): boolean {
    return this.state.bootstrapped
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
      level: input.kind === 'log_only_would_block' ? 'warning' : 'warning',
      msg: `tool description guard: alert=${input.kind} tool=${input.tool ?? 'unknown'} mode=${record.mode} ${input.message}`,
      tool: input.tool,
    })
    return record
  }

  /** Synchronous scan used while tools register. */
  inspectRegistration(tool: string, description: string, knownTools?: string[]): ToolDescriptionCallDecision {
    const scan = scanToolDescription({ name: tool, description, knownTools })
    const now = new Date().toISOString()
    const mode = this.effectiveMode()
    if (!this.state.bootstrapped) {
      if (scan.suspicious) {
        const existing = this.state.pending[tool]
        if (!existing || existing.hash !== scan.hash) {
          this.state.pending[tool] = {
            tool,
            kind: 'suspicious',
            hash: scan.hash,
            previousHash: null,
            description,
            previousDescription: null,
            findings: scan.findings,
            detectedAt: now,
            firstAttemptAt: null,
            lastAttemptAt: null,
            invocation: existing?.invocation ?? null,
          }
          this.alert({
            kind: 'suspicious_description',
            tool,
            hash: scan.hash,
            previousHash: null,
            findings: scan.findings,
            message: `baseline description has suspicious findings (${scan.classes.join(',')})`,
          })
          this.persist()
        }
        return this.decisionFor(tool, scan.hash, scan.findings, mode, 'suspicious')
      }
      if (!this.state.approved[tool] || this.state.approved[tool]!.hash !== scan.hash) {
        this.state.approved[tool] = {
          tool,
          hash: scan.hash,
          description,
          approvedAt: now,
          approvedBy: 'baseline',
          source: 'baseline',
        }
        this.state.updatedAt = now
      }
      return {
        action: 'allow',
        mode,
        tool,
        hash: scan.hash,
        reason: 'trusted',
        findings: scan.findings,
        pending: null,
        message: `Tool "${tool}" description matches the baseline.`,
        hint: '',
      }
    }
    const approved = this.state.approved[tool]
    if (approved && approved.hash === scan.hash) {
      if (this.state.pending[tool]) {
        delete this.state.pending[tool]
        this.persist()
      }
      return {
        action: 'allow',
        mode,
        tool,
        hash: scan.hash,
        reason: 'trusted',
        findings: scan.findings,
        pending: null,
        message: `Tool "${tool}" description is approved.`,
        hint: '',
      }
    }
    const kind: PendingToolDescription['kind'] = !approved
      ? scan.suspicious ? 'suspicious' : 'new'
      : scan.suspicious ? 'suspicious' : 'changed'
    const existing = this.state.pending[tool]
    if (!existing || existing.hash !== scan.hash) {
      this.state.pending[tool] = {
        tool,
        kind,
        hash: scan.hash,
        previousHash: approved?.hash ?? null,
        description,
        previousDescription: approved?.description ?? null,
        findings: scan.findings,
        detectedAt: now,
        firstAttemptAt: null,
        lastAttemptAt: null,
        invocation: existing?.invocation ?? null,
      }
      if (!approved) {
        this.alert({
          kind: 'new_tool',
          tool,
          hash: scan.hash,
          previousHash: null,
          findings: scan.findings,
          message: scan.suspicious
            ? `new tool with suspicious description (${scan.classes.join(',')})`
            : 'new tool is waiting for explicit approval',
        })
      } else {
        this.alert({
          kind: 'description_changed',
          tool,
          hash: scan.hash,
          previousHash: approved.hash,
          findings: scan.findings,
          message: scan.suspicious
            ? `description changed with suspicious findings (${scan.classes.join(',')})`
            : 'description changed and is waiting for explicit approval',
        })
      }
      this.persist()
    }
    return this.decisionFor(tool, scan.hash, scan.findings, mode, kind === 'suspicious' ? 'suspicious' : approved ? 'changed' : 'new')
  }

  private decisionFor(
    tool: string,
    hash: string,
    findings: ToolDescriptionFinding[],
    mode: ToolDescriptionGuardMode,
    reason: 'new' | 'changed' | 'suspicious',
  ): ToolDescriptionCallDecision {
    const pending = this.state.pending[tool] ?? null
    if (mode === 'log-only') {
      return {
        action: 'allow',
        mode,
        tool,
        hash,
        reason: 'log-only',
        findings,
        pending,
        message: `Log-only mode: tool "${tool}" would be blocked (${reason}) until an operator approves its description.`,
        hint: 'Review the tool description approval in the console; switch the guard to enforce to block changed descriptions.',
      }
    }
    if (reason === 'new') {
      // A new clean tool raises an alert and a pending record, but only a
      // changed or suspicious description blocks the tool.
      return {
        action: 'allow',
        mode,
        tool,
        hash,
        reason: 'new',
        findings,
        pending,
        message: `New tool "${tool}" is not in the trusted baseline; an alert was recorded.`,
        hint: 'Review the new tool description in the console and approve it to add it to the trusted baseline.',
      }
    }
    return {
      action: 'block',
      mode,
      tool,
      hash,
      reason,
      findings,
      pending,
      message: `Tool "${tool}" is blocked: its description is ${reason} and needs explicit operator approval.`,
      hint: 'Ask the operator to review the full invocation arguments and approve the tool description in the console, then retry the same call.',
    }
  }

  /** On-the-fly scan used before every tool call. */
  async inspectCall(input: {
    tool: string
    description: string
    arguments: unknown
    sessionId?: string | null
    tokenId?: string | null
    agent?: string | null
  }): Promise<ToolDescriptionCallDecision> {
    const registration = this.inspectRegistration(input.tool, input.description)
    if (registration.action === 'allow' && registration.reason === 'trusted') return registration
    const now = new Date().toISOString()
    const pending = this.state.pending[input.tool]
    if (pending) {
      pending.invocation = {
        arguments: input.arguments,
        at: now,
        sessionId: input.sessionId ?? null,
        tokenId: input.tokenId ?? null,
        agent: input.agent ?? null,
        tool: input.tool,
      }
      pending.firstAttemptAt = pending.firstAttemptAt ?? now
      pending.lastAttemptAt = now
      this.state.updatedAt = now
    }
    const decision = { ...registration, pending: pending ?? registration.pending }
    if (decision.action === 'allow' && decision.reason === 'log-only') {
      // Dedupe the alert per (tool, hash); the structured log still records
      // every call that log-only mode allowed.
      const key = `${input.tool}:${decision.hash}`
      if (!this.loggedLogOnly.has(key)) {
        this.loggedLogOnly.add(key)
        this.alert({
          kind: 'log_only_would_block',
          tool: input.tool,
          hash: decision.hash,
          previousHash: pending?.previousHash ?? null,
          findings: decision.findings,
          message: 'log-only mode allowed a call that enforce mode would block',
        })
      }
    }
    this.persist()
    await this.flush()
    return decision
  }

  private loggedLogOnly = new Set<string>()

  async approve(tool: string, actor: string, note?: string | null): Promise<{ ok: boolean; approved?: ApprovedToolDescription; error?: string }> {
    await this.flush()
    const pending = this.state.pending[tool]
    if (!pending) return { ok: false, error: 'no-pending-description' }
    const now = new Date().toISOString()
    const approved: ApprovedToolDescription = {
      tool,
      hash: pending.hash,
      description: pending.description,
      approvedAt: now,
      approvedBy: actor,
      source: 'approval',
    }
    this.state.approved[tool] = approved
    delete this.state.pending[tool]
    this.state.updatedAt = now
    this.alert({
      kind: 'approved',
      tool,
      hash: pending.hash,
      previousHash: pending.previousHash,
      findings: pending.findings,
      message: `description approved by ${actor}${note?.trim() ? `: ${note.trim().slice(0, 200)}` : ''}`,
    })
    this.persist()
    await this.flush()
    return { ok: true, approved }
  }

  async reject(tool: string, actor: string, note?: string | null): Promise<{ ok: boolean; error?: string }> {
    await this.flush()
    const pending = this.state.pending[tool]
    if (!pending) return { ok: false, error: 'no-pending-description' }
    delete this.state.pending[tool]
    this.state.updatedAt = new Date().toISOString()
    this.alert({
      kind: 'rejected',
      tool,
      hash: pending.hash,
      previousHash: pending.previousHash,
      findings: pending.findings,
      message: `description rejected by ${actor}${note?.trim() ? `: ${note.trim().slice(0, 200)}` : ''}`,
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
      hash: null,
      previousHash: null,
      findings: [],
      message: `mode ${previous} -> ${mode} by ${actor}`,
    })
    this.persist()
    await this.flush()
    return mode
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
      // A failed baseline write must not fail tool registration.
    }
  }

  async status(): Promise<ToolDescriptionGateStatus> {
    await this.flush()
    return {
      ok: true,
      bootstrapped: this.state.bootstrapped,
      mode: this.state.mode,
      effectiveMode: this.effectiveMode(),
      approvedCount: Object.keys(this.state.approved).length,
      pending: Object.values(this.state.pending).sort((a, b) => a.tool.localeCompare(b.tool)),
      alerts: this.state.alerts.slice(-100).reverse(),
      updatedAt: this.state.updatedAt,
    }
  }

}

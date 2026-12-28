/**
 * R553: persisted operator runtime settings.
 *
 * Currently stores the SEP-2243 Mcp-Method/Mcp-Name mismatch mode changed from
 * the console panel. Environment variables still override the stored value for
 * deployment-level policy; the default is always `error`.
 */
import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export type McpHeaderMismatchMode = 'error' | 'log-only'

interface RuntimeSettingsState {
  schemaVersion: 1
  mcpHeaderMismatchMode: McpHeaderMismatchMode
  /** R554: optional ISO deadline after which log-only automatically returns to error. */
  mcpHeaderMismatchLogOnlyUntil: string | null
  /** R554: window key whose automatic return was already audited. */
  mcpHeaderMismatchExpiryAuditedFor: string | null
  /** R555: mismatch rate percentage that triggers the alert/suggestion. */
  mcpHeaderMismatchAlertThresholdPct: number
  /** R557: mismatches needed before a new client triggers its one-time alert. */
  mcpNewClientDiscrepancyThreshold: number
  updatedAt: string
  updatedBy: string
}

export function parseMcpHeaderMismatchMode(value: unknown): McpHeaderMismatchMode | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toLowerCase().replace(/_/g, '-')
  if (normalized === 'error' || normalized === 'strict' || normalized === 'block') return 'error'
  if (normalized === 'log-only' || normalized === 'log' || normalized === 'observe') return 'log-only'
  return null
}

export class RuntimeSettingsStore {
  private readonly lockDir: string
  private state: RuntimeSettingsState = {
    schemaVersion: 1,
    mcpHeaderMismatchMode: 'error',
    mcpHeaderMismatchLogOnlyUntil: null,
    mcpHeaderMismatchExpiryAuditedFor: null,
    mcpHeaderMismatchAlertThresholdPct: 5,
    mcpNewClientDiscrepancyThreshold: 3,
    updatedAt: new Date(0).toISOString(),
    updatedBy: 'default',
  }

  constructor(private readonly filePath: string) {
    this.lockDir = `${dirname(filePath)}/.locks`
  }

  async init(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const raw = await readFile(this.filePath, 'utf8').catch(() => null)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as Partial<RuntimeSettingsState>
      if (!parsed || typeof parsed !== 'object') return
      const mode = parseMcpHeaderMismatchMode(parsed.mcpHeaderMismatchMode) ?? 'error'
      const rawUntil = typeof parsed.mcpHeaderMismatchLogOnlyUntil === 'string' ? parsed.mcpHeaderMismatchLogOnlyUntil : null
      const until = rawUntil && Number.isFinite(Date.parse(rawUntil)) ? new Date(rawUntil).toISOString() : null
      this.state = {
        schemaVersion: 1,
        mcpHeaderMismatchMode: mode,
        mcpHeaderMismatchLogOnlyUntil: until,
        mcpHeaderMismatchExpiryAuditedFor:
          typeof parsed.mcpHeaderMismatchExpiryAuditedFor === 'string' ? parsed.mcpHeaderMismatchExpiryAuditedFor : null,
        mcpHeaderMismatchAlertThresholdPct:
          typeof parsed.mcpHeaderMismatchAlertThresholdPct === 'number' &&
          Number.isFinite(parsed.mcpHeaderMismatchAlertThresholdPct) &&
          parsed.mcpHeaderMismatchAlertThresholdPct >= 0 &&
          parsed.mcpHeaderMismatchAlertThresholdPct <= 100
            ? parsed.mcpHeaderMismatchAlertThresholdPct
            : 5,
        mcpNewClientDiscrepancyThreshold:
          typeof parsed.mcpNewClientDiscrepancyThreshold === 'number' &&
          Number.isInteger(parsed.mcpNewClientDiscrepancyThreshold) &&
          parsed.mcpNewClientDiscrepancyThreshold >= 1 &&
          parsed.mcpNewClientDiscrepancyThreshold <= 1000
            ? parsed.mcpNewClientDiscrepancyThreshold
            : 3,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
        updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : 'stored',
      }
    } catch {
      this.state = {
        schemaVersion: 1,
        mcpHeaderMismatchMode: 'error',
        mcpHeaderMismatchLogOnlyUntil: null,
        mcpHeaderMismatchExpiryAuditedFor: null,
        mcpHeaderMismatchAlertThresholdPct: 5,
        mcpNewClientDiscrepancyThreshold: 3,
        updatedAt: new Date(0).toISOString(),
        updatedBy: 'default',
      }
    }
  }

  getState(): RuntimeSettingsState {
    return { ...this.state }
  }

  getMcpHeaderMismatchMode(): McpHeaderMismatchMode {
    return this.state.mcpHeaderMismatchMode
  }

  async setMcpHeaderMismatchMode(
    mode: McpHeaderMismatchMode,
    actor: string,
    logOnlyUntil?: string | null,
  ): Promise<{
    previous: McpHeaderMismatchMode
    previousUntil: string | null
    mode: McpHeaderMismatchMode
    logOnlyUntil: string | null
    updatedAt: string
    updatedBy: string
  }> {
    const parsed = parseMcpHeaderMismatchMode(mode)
    if (!parsed) throw new Error('mode must be "error" or "log-only".')
    let until: string | null = null
    if (parsed === 'log-only' && logOnlyUntil) {
      const ms = Date.parse(logOnlyUntil)
      if (!Number.isFinite(ms)) throw new Error('logOnlyUntil must be a valid future ISO timestamp.')
      until = new Date(ms).toISOString()
    }
    return await withLock(this.lockDir, 'runtime-settings', async () => {
      const previous = this.state.mcpHeaderMismatchMode
      const previousUntil = this.state.mcpHeaderMismatchLogOnlyUntil
      const now = new Date().toISOString()
      this.state = {
        schemaVersion: 1,
        mcpHeaderMismatchMode: parsed,
        mcpHeaderMismatchLogOnlyUntil: parsed === 'log-only' ? until : null,
        mcpHeaderMismatchExpiryAuditedFor: null,
        mcpHeaderMismatchAlertThresholdPct: this.state.mcpHeaderMismatchAlertThresholdPct,
        mcpNewClientDiscrepancyThreshold: this.state.mcpNewClientDiscrepancyThreshold,
        updatedAt: now,
        updatedBy: actor || 'operator',
      }
      await writeFileAtomic(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 })
      return {
        previous,
        previousUntil,
        mode: parsed,
        logOnlyUntil: this.state.mcpHeaderMismatchLogOnlyUntil,
        updatedAt: now,
        updatedBy: this.state.updatedBy,
      }
    })
  }

  /** R555: alert/suggestion threshold for header mismatch rate; does not change mode. */
  async setMcpHeaderMismatchAlertThreshold(
    pct: number,
    actor: string,
  ): Promise<{
    previous: number
    alertThresholdPct: number
    updatedAt: string
    updatedBy: string
  }> {
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw new Error('alertThresholdPct must be between 0 and 100.')
    }
    return await withLock(this.lockDir, 'runtime-settings', async () => {
      const previous = this.state.mcpHeaderMismatchAlertThresholdPct
      const now = new Date().toISOString()
      this.state = {
        ...this.state,
        mcpHeaderMismatchAlertThresholdPct: pct,
        updatedAt: now,
        updatedBy: actor || 'operator',
      }
      await writeFileAtomic(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 })
      return { previous, alertThresholdPct: pct, updatedAt: now, updatedBy: this.state.updatedBy }
    })
  }

  /** R557: mismatch count threshold for the one-time new-client alert. */
  async setMcpNewClientDiscrepancyThreshold(
    threshold: number,
    actor: string,
  ): Promise<{
    previous: number
    newClientDiscrepancyThreshold: number
    updatedAt: string
    updatedBy: string
  }> {
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 1000) {
      throw new Error('newClientDiscrepancyThreshold must be an integer between 1 and 1000.')
    }
    return await withLock(this.lockDir, 'runtime-settings', async () => {
      const previous = this.state.mcpNewClientDiscrepancyThreshold
      const now = new Date().toISOString()
      this.state = {
        ...this.state,
        mcpNewClientDiscrepancyThreshold: threshold,
        updatedAt: now,
        updatedBy: actor || 'operator',
      }
      await writeFileAtomic(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 })
      return { previous, newClientDiscrepancyThreshold: threshold, updatedAt: now, updatedBy: this.state.updatedBy }
    })
  }

  /** R554: audit and persist the automatic return to error once per expired window. */
  async expireHeaderMismatchWindow(
    windowKey: string,
    actor: string,
  ): Promise<{
    audited: boolean
    changed: boolean
    previousMode: McpHeaderMismatchMode
    previousUntil: string | null
    nextMode: McpHeaderMismatchMode
    nextUntil: string | null
  }> {
    return await withLock(this.lockDir, 'runtime-settings', async () => {
      const previousMode = this.state.mcpHeaderMismatchMode
      const previousUntil = this.state.mcpHeaderMismatchLogOnlyUntil
      if (this.state.mcpHeaderMismatchExpiryAuditedFor === windowKey) {
        return {
          audited: false,
          changed: false,
          previousMode,
          previousUntil,
          nextMode: previousMode,
          nextUntil: previousUntil,
        }
      }
      const changed = previousMode === 'log-only' && previousUntil === windowKey
      if (changed) {
        this.state.mcpHeaderMismatchMode = 'error'
        this.state.mcpHeaderMismatchLogOnlyUntil = null
      }
      this.state.mcpHeaderMismatchExpiryAuditedFor = windowKey
      this.state.mcpHeaderMismatchAlertThresholdPct = this.state.mcpHeaderMismatchAlertThresholdPct ?? 5
      this.state.mcpNewClientDiscrepancyThreshold = this.state.mcpNewClientDiscrepancyThreshold ?? 3
      this.state.updatedAt = new Date().toISOString()
      this.state.updatedBy = actor
      await writeFileAtomic(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 })
      return {
        audited: true,
        changed,
        previousMode,
        previousUntil,
        nextMode: changed ? 'error' : previousMode,
        nextUntil: changed ? null : previousUntil,
      }
    })
  }
}

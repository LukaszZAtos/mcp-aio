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
      this.state = {
        schemaVersion: 1,
        mcpHeaderMismatchMode: mode,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
        updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : 'stored',
      }
    } catch {
      this.state = {
        schemaVersion: 1,
        mcpHeaderMismatchMode: 'error',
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
  ): Promise<{ previous: McpHeaderMismatchMode; mode: McpHeaderMismatchMode; updatedAt: string; updatedBy: string }> {
    const parsed = parseMcpHeaderMismatchMode(mode)
    if (!parsed) throw new Error('mode must be "error" or "log-only".')
    return await withLock(this.lockDir, 'runtime-settings', async () => {
      const previous = this.state.mcpHeaderMismatchMode
      const now = new Date().toISOString()
      this.state = {
        schemaVersion: 1,
        mcpHeaderMismatchMode: parsed,
        updatedAt: now,
        updatedBy: actor || 'operator',
      }
      await writeFileAtomic(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 })
      return { previous, mode: parsed, updatedAt: now, updatedBy: this.state.updatedBy }
    })
  }
}

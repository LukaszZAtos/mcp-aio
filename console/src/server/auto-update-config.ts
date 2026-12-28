/**
 * R562: lightweight auto-update configuration reader kept out of the heavy
 * auto-update manager chunk so route-only lazy loading can check `enabled`
 * without parsing the full updater module at startup.
 */
import { join } from 'node:path'

export interface AutoUpdateConfig {
  enabled: boolean
  intervalHours: number
  branch: string
  dir: string
  /** R433: strict mode; when true a missing published checksum refuses the update. */
  requireChecksum: boolean
}

const BRANCH_RE = /^[A-Za-z0-9._/-]+$/

function parseAutoUpdateEnabled(raw: string | undefined): boolean {
  const value = raw?.trim().toLowerCase()
  if (!value) return true
  return value === '1' || value === 'true' || value === 'on' || value === 'yes'
}

function parseIntervalHours(raw: string | undefined): number {
  const value = Number.parseFloat(raw?.trim() ?? '')
  if (!Number.isFinite(value) || value <= 0) return 12
  return Math.min(24 * 30, Math.max(1 / 60, value))
}

function parseRequireChecksum(raw: string | undefined): boolean {
  const value = raw?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'on' || value === 'yes'
}

export function readAutoUpdateConfig(env: NodeJS.ProcessEnv = process.env, home: string): AutoUpdateConfig {
  const rawBranch = env.AGENT_ENV_AUTO_UPDATE_BRANCH?.trim()
  return {
    enabled: parseAutoUpdateEnabled(env.AGENT_ENV_AUTO_UPDATE),
    intervalHours: parseIntervalHours(env.AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS),
    branch: rawBranch && BRANCH_RE.test(rawBranch) && !rawBranch.includes('..') ? rawBranch : 'main',
    dir: env.AGENT_ENV_AUTO_UPDATE_DIR?.trim() || join(home, 'auto-update'),
    requireChecksum: parseRequireChecksum(env.AGENT_ENV_AUTO_UPDATE_REQUIRE_CHECKSUM),
  }
}

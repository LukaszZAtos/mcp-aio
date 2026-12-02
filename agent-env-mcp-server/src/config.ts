import { join, isAbsolute, resolve } from 'node:path'

function envPath(name: string, fallback: string): string {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  return isAbsolute(raw) ? resolve(raw) : resolve(process.cwd(), raw)
}

function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function envFlag(name: string): boolean {
  return /^(1|true|yes|on)$/i.test(process.env[name]?.trim() ?? '')
}

const defaultShell = process.platform === 'win32' ? 'powershell.exe' : 'bash'

const home = envPath('AGENT_ENV_HOME', join(process.cwd(), '.agent-env'))

/**
 * Every root is absolute and created on boot. Nothing outside these four
 * directories is reachable through the tools.
 */
export const config = {
  name: 'agent-env',
  version: '0.1.0',
  home,
  /** Persistent key/value notes that survive restarts. */
  memoryDir: envPath('AGENT_ENV_MEMORY_DIR', join(home, 'memory')),
  /** One folder per skill, each with a SKILL.md. */
  skillsDir: envPath('AGENT_ENV_SKILLS_DIR', join(home, 'skills')),
  /** Scratch space; the default cwd for sandbox_exec. */
  sandboxDir: envPath('AGENT_ENV_SANDBOX_DIR', join(home, 'sandbox')),
  /** The project the agent works on; default is the server's working directory. */
  workspaceDir: envPath('AGENT_ENV_WORKSPACE_DIR', process.cwd()),
  shell: process.env.AGENT_ENV_SHELL?.trim() || defaultShell,
  commandTimeoutMs: envInt('AGENT_ENV_COMMAND_TIMEOUT_MS', 30_000, 1_000, 300_000),
  maxTimeoutMs: 300_000,
  maxOutputChars: envInt('AGENT_ENV_MAX_OUTPUT_CHARS', 20_000, 2_000, 200_000),
  allowUnsafeCommands: envFlag('AGENT_ENV_ALLOW_UNSAFE_COMMANDS'),
} as const

export type Config = typeof config

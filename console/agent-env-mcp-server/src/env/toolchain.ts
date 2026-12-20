import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { browserInfo, type BrowserInfo } from '../browser/engine.js'
import { validateGitArgv } from '../lib/git-remote.js'

const execFileAsync = promisify(execFile)

export interface ToolProbe {
  name: string
  available: boolean
  version: string | null
  required: boolean
}

export interface ToolchainCheckResult {
  ok: boolean
  platform: NodeJS.Platform
  nodeVersion: string
  tools: ToolProbe[]
  missingRequired: string[]
  browser: BrowserInfo
}

const DEFAULT_PROBES: Array<{ name: string; bin: string; args: string[] }> = [
  { name: 'node', bin: 'node', args: ['--version'] },
  { name: 'npm', bin: 'npm', args: ['--version'] },
  { name: 'git', bin: 'git', args: ['--version'] },
  { name: 'python3', bin: 'python3', args: ['--version'] },
  { name: 'docker', bin: 'docker', args: ['--version'] },
  { name: 'sqlite3', bin: 'sqlite3', args: ['--version'] },
  { name: 'curl', bin: 'curl', args: ['--version'] },
]

async function probeBinary(bin: string, args: string[]): Promise<string | null> {
  try {
    if (bin === 'git') {
      validateGitArgv(args)
      const res = await execFileAsync(bin, args, {
        timeout: 4_000,
        maxBuffer: 256 * 1024,
        shell: false,
        env: {
          PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
          HOME: process.env.HOME ?? '/tmp',
          LANG: process.env.LANG ?? 'C.UTF-8',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
          GIT_TERMINAL_PROMPT: '0',
          GIT_ASKPASS: process.platform === 'win32' ? 'NUL' : '/bin/true',
          GIT_ALLOW_PROTOCOL: 'https:ssh',
        },
      })
      const line = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim().split(/\r?\n/)[0] ?? ''
      return line || 'available'
    }
    const res = await execFileAsync(bin, args, { timeout: 4_000, maxBuffer: 256 * 1024, shell: false })
    const line = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim().split(/\r?\n/)[0] ?? ''
    return line || 'available'
  } catch {
    return null
  }
}

export async function checkToolchain(options: {
  browserCommand?: string
  browserTimeoutMs?: number
  required?: string[]
} = {}): Promise<ToolchainCheckResult> {
  const requiredSet = new Set((options.required ?? ['node', 'npm', 'git']).map((r) => r.trim().toLowerCase()))
  const probeList = [...DEFAULT_PROBES]
  for (const req of requiredSet) {
    if (!probeList.some((p) => p.name === req)) {
      probeList.push({ name: req, bin: req, args: ['--version'] })
    }
  }

  const [tools, browser] = await Promise.all([
    Promise.all(
      probeList.map(async (p): Promise<ToolProbe> => {
        const version = await probeBinary(p.bin, p.args)
        return {
          name: p.name,
          available: Boolean(version),
          version,
          required: requiredSet.has(p.name),
        }
      }),
    ),
    browserInfo(options.browserCommand ?? '', options.browserTimeoutMs ?? 10_000),
  ])

  const missingRequired = tools.filter((t) => t.required && !t.available).map((t) => t.name)

  return {
    ok: missingRequired.length === 0,
    platform: process.platform,
    nodeVersion: process.version,
    tools,
    missingRequired,
    browser,
  }
}

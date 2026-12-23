import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { fetchGuarded } from './ssrf.js'

const execFileAsync = promisify(execFile)

export const ALLOWED_HOST_CLIS = [
  'node',
  'npm',
  'git',
  'python3',
  'codex',
  'claude',
  'agy',
  'hermes',
  'vibe',
  'docker',
  'gh',
  'uv',
] as const

export type AllowedHostCli = (typeof ALLOWED_HOST_CLIS)[number]

const ALLOWED_SET = new Set<string>(ALLOWED_HOST_CLIS)

const NPM_PACKAGE_MAP: Partial<Record<AllowedHostCli, string>> = {
  claude: '@anthropic-ai/claude-code',
  codex: '@openai/codex',
}

const DEFAULT_TOOLS: AllowedHostCli[] = ['node', 'npm', 'git', 'python3', 'claude', 'codex']
const SEMVER_RE = /(?:^|[^0-9A-Za-z])v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/

export interface HostCliStatusEntry {
  tool: AllowedHostCli
  installed: boolean
  rawVersion: string | null
  installedVersion: string | null
  latestVersion: string | null
  updateAvailable: boolean | null
  updateCheckStatus: 'checked' | 'offline' | 'not_applicable' | 'skipped'
  readOnly: true
}

export interface HostCliProbeResult {
  checkedAt: string
  readOnly: true
  tools: HostCliStatusEntry[]
  rejected: string[]
  allowed: readonly string[]
}

function cleanLine(text: string): string {
  const first = text
    .split(/\r?\n/)
    .map((line) => line.replace(/[\u0000-\u001f\u007f]/g, '').trim())
    .find(Boolean)
  return (first ?? '').slice(0, 160)
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(/[-+]/)[0]!.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pb = b.split(/[-+]/)[0]!.split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

export async function probeHostCli(opts?: {
  tools?: string[]
  checkUpdates?: boolean
  fetchFn?: typeof fetchGuarded
}): Promise<HostCliProbeResult> {
  const requested = opts?.tools && opts.tools.length > 0 ? opts.tools : [...DEFAULT_TOOLS]
  const valid: AllowedHostCli[] = []
  const rejected: string[] = []
  const seen = new Set<string>()

  for (const raw of requested) {
    const name = raw.trim().toLowerCase()
    if (!name) continue
    if (!ALLOWED_SET.has(name)) {
      if (!rejected.includes(name)) rejected.push(name)
      continue
    }
    if (!seen.has(name)) {
      seen.add(name)
      valid.push(name as AllowedHostCli)
    }
  }

  const doFetch = opts?.fetchFn ?? fetchGuarded
  const checkUpdates = opts?.checkUpdates === true

  const tools = await Promise.all(
    valid.map(async (tool): Promise<HostCliStatusEntry> => {
      let installed = false
      let rawVersion: string | null = null
      let installedVersion: string | null = null
      try {
        const { stdout, stderr } = await execFileAsync(tool, ['--version'], {
          timeout: 3000,
          maxBuffer: 65_536,
          shell: false,
        })
        const line = cleanLine(stdout || stderr)
        installed = true
        rawVersion = line || null
        installedVersion = line.match(SEMVER_RE)?.[1] ?? null
      } catch {
        installed = false
      }

      const npmPkg = NPM_PACKAGE_MAP[tool]
      if (!checkUpdates) {
        return {
          tool,
          installed,
          rawVersion,
          installedVersion,
          latestVersion: null,
          updateAvailable: null,
          updateCheckStatus: 'skipped',
          readOnly: true,
        }
      }
      if (!npmPkg) {
        return {
          tool,
          installed,
          rawVersion,
          installedVersion,
          latestVersion: null,
          updateAvailable: null,
          updateCheckStatus: 'not_applicable',
          readOnly: true,
        }
      }

      try {
        const res = await doFetch(`https://registry.npmjs.org/${npmPkg}/latest`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          timeoutMs: 4000,
          maxBytes: 256_000,
        })
        if (res.response.status >= 400) {
          throw new Error(`HTTP ${res.response.status}`)
        }
        const parsed = JSON.parse(res.body.toString('utf8')) as { version?: unknown }
        const latestVersion = typeof parsed.version === 'string' && SEMVER_RE.test(parsed.version)
          ? parsed.version.match(SEMVER_RE)![1]!
          : null
        const updateAvailable = installedVersion && latestVersion
          ? compareSemver(latestVersion, installedVersion) > 0
          : null
        return {
          tool,
          installed,
          rawVersion,
          installedVersion,
          latestVersion,
          updateAvailable,
          updateCheckStatus: 'checked',
          readOnly: true,
        }
      } catch {
        return {
          tool,
          installed,
          rawVersion,
          installedVersion,
          latestVersion: null,
          updateAvailable: null,
          updateCheckStatus: 'offline',
          readOnly: true,
        }
      }
    }),
  )

  return {
    checkedAt: new Date().toISOString(),
    readOnly: true,
    tools,
    rejected,
    allowed: ALLOWED_HOST_CLIS,
  }
}

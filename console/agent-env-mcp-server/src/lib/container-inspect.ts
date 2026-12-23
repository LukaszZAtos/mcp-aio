/**
 * Read-only host Docker container and Compose file inspector.
 *
 * - Never executes a shell (`runDocker` uses `execFile`).
 * - Never returns environment variable values from compose files (keys only)
 *   so secrets are never leaked through `app_list` or `/api/apps/containers`.
 */
import { readFile, stat } from 'node:fs/promises'

import { runDocker } from './docker.js'
import { resolveInsideReal } from './fsx.js'

export interface HostContainerSummary {
  id: string
  name: string
  image: string
  status: string
  state: string
  ports: string
  createdAt: string
  composeProject: string | null
  composeService: string | null
}

export interface ComposeServiceSummary {
  name: string
  image: string | null
  ports: string[]
  envKeys: string[]
}

export interface ComposeFileSummary {
  path: string
  services: ComposeServiceSummary[]
}

const COMPOSE_CANDIDATES = [
  'docker-compose.yml',
  'docker-compose.yaml',
  'compose.yml',
  'compose.yaml',
]
const MAX_COMPOSE_BYTES = 256 * 1024
const MAX_CONTAINERS = 100

function parseLabels(raw: unknown): Map<string, string> {
  const map = new Map<string, string>()
  if (typeof raw !== 'string' || !raw.trim()) return map
  for (const part of raw.split(',')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    map.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim())
  }
  return map
}

export function parseDockerPsJsonLines(stdout: string): HostContainerSummary[] {
  const out: HostContainerSummary[] = []
  for (const line of stdout.split(/\r?\n/)) {
    if (out.length >= MAX_CONTAINERS) break
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const rec = JSON.parse(trimmed) as Record<string, unknown>
      const rawId = typeof rec.ID === 'string' ? rec.ID : ''
      const labels = parseLabels(rec.Labels)
      out.push({
        id: rawId.slice(0, 12),
        name: typeof rec.Names === 'string' ? rec.Names : '',
        image: typeof rec.Image === 'string' ? rec.Image : '',
        status: typeof rec.Status === 'string' ? rec.Status : '',
        state: typeof rec.State === 'string' ? rec.State : '',
        ports: typeof rec.Ports === 'string' ? rec.Ports : '',
        createdAt: typeof rec.CreatedAt === 'string' ? rec.CreatedAt : '',
        composeProject: labels.get('com.docker.compose.project') ?? null,
        composeService: labels.get('com.docker.compose.service') ?? null,
      })
    } catch {
      // Ignore unparseable NDJSON lines.
    }
  }
  return out
}

export async function listHostContainers(
  dockerBin = 'docker',
  timeoutMs = 6_000,
): Promise<{ available: boolean; containers: HostContainerSummary[]; error?: string }> {
  try {
    const { stdout } = await runDocker(
      dockerBin,
      ['ps', '-a', '--no-trunc', '--format', '{{json .}}'],
      { timeoutMs },
    )
    return { available: true, containers: parseDockerPsJsonLines(stdout) }
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string }
    return {
      available: false,
      containers: [],
      error: e.code === 'ENOENT' ? `Docker binary "${dockerBin}" not found.` : (e.stderr?.trim() || e.message),
    }
  }
}

function unquoteYaml(raw: string): string {
  const s = raw.trim()
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  return s
}

export function parseComposeYamlSummary(path: string, yaml: string): ComposeFileSummary {
  const services: ComposeServiceSummary[] = []
  const lines = yaml.split(/\r?\n/)
  let inServices = false
  let serviceIndent = -1
  let current: ComposeServiceSummary | null = null
  let section: 'ports' | 'environment' | null = null
  let sectionIndent = -1

  const flush = () => {
    if (current) {
      services.push(current)
      current = null
    }
  }

  for (const rawLine of lines) {
    const stripped = rawLine.replace(/\s+#.*$/, '')
    if (!stripped.trim() || stripped.trimStart().startsWith('#')) continue
    const indent = stripped.length - stripped.trimStart().length
    const text = stripped.trim()

    if (!inServices) {
      if (indent === 0 && /^services:\s*$/.test(text)) inServices = true
      continue
    }

    if (indent === 0) {
      flush()
      inServices = false
      section = null
      continue
    }

    if (serviceIndent === -1 || indent <= serviceIndent) {
      const m = /^([A-Za-z0-9._-]+):\s*$/.exec(text)
      if (m) {
        flush()
        serviceIndent = indent
        current = { name: m[1]!, image: null, ports: [], envKeys: [] }
        section = null
        sectionIndent = -1
      }
      continue
    }

    if (!current) continue

    if (section && indent <= sectionIndent) {
      section = null
      sectionIndent = -1
    }

    if (section === 'ports') {
      if (text.startsWith('-')) {
        const val = unquoteYaml(text.slice(1))
        if (val) current.ports.push(val)
      }
      continue
    }

    if (section === 'environment') {
      // List style: `- KEY=value` or `- KEY`
      if (text.startsWith('-')) {
        const item = unquoteYaml(text.slice(1))
        const eqIdx = item.indexOf('=')
        const key = (eqIdx >= 0 ? item.slice(0, eqIdx) : item).trim()
        if (key && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key) && !current.envKeys.includes(key)) {
          current.envKeys.push(key)
        }
        continue
      }
      // Mapping style: `KEY: value` (value strictly discarded)
      const colonIdx = text.indexOf(':')
      if (colonIdx > 0) {
        const key = text.slice(0, colonIdx).trim()
        if (key && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key) && !current.envKeys.includes(key)) {
          current.envKeys.push(key)
        }
      }
      continue
    }

    const imageMatch = /^image:\s*(.+)$/.exec(text)
    if (imageMatch) {
      current.image = unquoteYaml(imageMatch[1]!)
      continue
    }
    if (/^ports:\s*$/.test(text)) {
      section = 'ports'
      sectionIndent = indent
      continue
    }
    if (/^environment:\s*$/.test(text)) {
      section = 'environment'
      sectionIndent = indent
      continue
    }
  }
  flush()

  return { path, services }
}

export async function discoverComposeFiles(workspaceDir: string): Promise<ComposeFileSummary[]> {
  const results: ComposeFileSummary[] = []
  for (const name of COMPOSE_CANDIDATES) {
    try {
      const target = await resolveInsideReal(workspaceDir, name)
      const info = await stat(target).catch(() => null)
      if (!info || !info.isFile() || info.size > MAX_COMPOSE_BYTES) continue
      const text = await readFile(target, 'utf8')
      results.push(parseComposeYamlSummary(name, text))
    } catch {
      // Ignore unreadable or symlink-escaping candidate files.
    }
  }
  return results
}

/**
 * Read-only codebase language, size, marker, and project-signal metrics
 * (`GET /api/code/metrics`). Zero subprocesses, zero external dependencies.
 */
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'

import type { Config } from '../config.js'
import { walk } from './fsx.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

export interface LanguageMetric {
  language: string
  files: number
  lines: number
}

export interface LargestFileMetric {
  path: string
  language: string
  lines: number
  bytes: number
}

export interface ProjectMetricsResult {
  ok: true
  cwd: string
  totalFiles: number
  totalLines: number
  truncated: boolean
  languages: LanguageMetric[]
  largestFiles: LargestFileMetric[]
  markers: { todo: number; fixme: number; hack: number }
  signals: {
    hasGit: boolean
    hasDocker: boolean
    hasCi: boolean
    hasTests: boolean
    hasEnvExample: boolean
  }
}

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'dist-server', 'build', '.next',
  'target', 'vendor', 'coverage',
])
const MAX_FILES = 2_000
const MAX_FILE_BYTES = 512 * 1024

const EXT_LANG: Record<string, string> = {
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript',
  '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.py': 'Python',
  '.go': 'Go',
  '.rs': 'Rust',
  '.java': 'Java',
  '.cs': 'C#',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.html': 'HTML', '.htm': 'HTML',
  '.css': 'CSS', '.scss': 'CSS',
  '.md': 'Markdown', '.mdx': 'Markdown',
  '.json': 'JSON',
  '.yml': 'YAML', '.yaml': 'YAML',
  '.toml': 'TOML',
  '.sql': 'SQL',
  '.sh': 'Shell', '.bash': 'Shell',
}

function countLines(buf: Buffer): number {
  if (buf.byteLength === 0) return 0
  let lines = 1
  for (let i = 0; i < buf.byteLength; i += 1) {
    if (buf[i] === 10) lines += 1
  }
  return buf[buf.byteLength - 1] === 10 ? lines - 1 : lines
}

export async function computeProjectMetrics(
  config: Config,
  input: { path?: string; clientRoots?: () => string[] } = {},
): Promise<ProjectMetricsResult> {
  const relPath = (input.path ?? '.').trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, input.clientRoots)
  const info = await stat(cwd).catch(() => null)
  if (!info || !info.isDirectory()) {
    throw new Error(`Directory "${relPath}" does not exist inside the workspace.`)
  }

  const entries = await walk(cwd, { limit: MAX_FILES * 2, depth: 10 })
  const byLang = new Map<string, { files: number; lines: number }>()
  const fileRows: LargestFileMetric[] = []
  let totalFiles = 0
  let totalLines = 0
  let truncated = false
  let todo = 0
  let fixme = 0
  let hack = 0
  let hasTests = false

  for (const entry of entries) {
    if (entry.type !== 'file') continue
    const norm = entry.path.replace(/\\/g, '/')
    const parts = norm.split('/')
    if (parts.some((p) => IGNORED_DIRS.has(p))) continue
    if (/(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\./i.test(norm)) hasTests = true
    if (totalFiles >= MAX_FILES) {
      truncated = true
      break
    }

    const ext = extname(norm).toLowerCase()
    const language = EXT_LANG[ext] ?? 'Other'
    let lines = 0
    if (entry.size > 0 && entry.size <= MAX_FILE_BYTES) {
      try {
        const buf = await readFile(join(cwd, entry.path))
        if (!buf.includes(0)) {
          lines = countLines(buf)
          if (language !== 'Other' && language !== 'JSON') {
            const text = buf.toString('utf8')
            const todoMatches = text.match(/\bTODO\b/g)
            const fixmeMatches = text.match(/\bFIXME\b/g)
            const hackMatches = text.match(/\bHACK\b/g)
            if (todoMatches) todo += todoMatches.length
            if (fixmeMatches) fixme += fixmeMatches.length
            if (hackMatches) hack += hackMatches.length
          }
        }
      } catch {
        // Ignore unreadable files.
      }
    }

    totalFiles += 1
    totalLines += lines
    const agg = byLang.get(language) ?? { files: 0, lines: 0 }
    agg.files += 1
    agg.lines += lines
    byLang.set(language, agg)
    fileRows.push({ path: norm, language, lines, bytes: entry.size })
  }

  const languages: LanguageMetric[] = [...byLang.entries()]
    .map(([language, stats]) => ({ language, files: stats.files, lines: stats.lines }))
    .sort((a, b) => b.lines - a.lines || b.files - a.files || a.language.localeCompare(b.language))

  const largestFiles = fileRows
    .sort((a, b) => b.lines - a.lines || b.bytes - a.bytes || a.path.localeCompare(b.path))
    .slice(0, 15)

  const hasGit = existsSync(join(cwd, '.git'))
  const hasDocker =
    existsSync(join(cwd, 'Dockerfile')) ||
    existsSync(join(cwd, 'docker-compose.yml')) ||
    existsSync(join(cwd, 'docker-compose.yaml')) ||
    existsSync(join(cwd, 'compose.yml')) ||
    existsSync(join(cwd, 'compose.yaml'))
  const hasCi =
    existsSync(join(cwd, '.github', 'workflows')) ||
    existsSync(join(cwd, '.gitlab-ci.yml')) ||
    existsSync(join(cwd, '.circleci'))
  const hasEnvExample =
    existsSync(join(cwd, '.env.example')) ||
    existsSync(join(cwd, '.env.sample')) ||
    existsSync(join(cwd, '.env.template'))

  return {
    ok: true,
    cwd,
    totalFiles,
    totalLines,
    truncated,
    languages,
    largestFiles,
    markers: { todo, fixme, hack },
    signals: { hasGit, hasDocker, hasCi, hasTests, hasEnvExample },
  }
}

/**
 * Read-only local module import graph analyzer (`GET /api/code/deps-graph`).
 *
 * Pure Node, zero subprocesses. Scans JS/TS and Python files for relative
 * imports, computing fan-in hubs, fan-out modules, candidate orphan files, and
 * canonical circular dependency chains via bounded DFS.
 */
import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, posix } from 'node:path'

import type { Config } from '../config.js'
import { walk } from './fsx.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

export interface ImportGraphNodeStat {
  file: string
  count: number
}

export interface ImportGraphResult {
  ok: true
  cwd: string
  nodeCount: number
  edgeCount: number
  truncated: boolean
  topHubs: ImportGraphNodeStat[]
  topFanOut: ImportGraphNodeStat[]
  orphanFiles: string[]
  cycles: string[][]
}

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'dist-server', 'build', '.next',
  'target', 'vendor', 'coverage',
])
const SOURCE_EXTS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py'])
const MAX_FILES = 500
const MAX_FILE_BYTES = 512 * 1024
const MAX_CYCLES = 20

const JS_IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]|(?:import|require)\(\s*['"](\.[^'"]+)['"]\s*\)/g
const PY_REL_IMPORT_RE = /^\s*from\s+(\.+[A-Za-z0-9_.]*)\s+import\b/gm
const ENTRYPOINT_RE = /^(?:index|main|server|cli|app|__init__)\./i
const TEST_FILE_RE = /(?:^|\/)(?:tests?|__tests__|spec)(?:\/|$)|\.(?:test|spec)\./i

function resolveJsSpecifier(fromRel: string, spec: string, known: Set<string>): string | null {
  const baseDir = posix.dirname(fromRel)
  const joined = posix.normalize(posix.join(baseDir, spec))
  const candidates = [joined]
  if (/\.(?:js|jsx|mjs|cjs)$/i.test(joined)) {
    const stem = joined.replace(/\.(?:js|jsx|mjs|cjs)$/i, '')
    candidates.push(`${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${stem}.cts`)
  }
  candidates.push(
    `${joined}.ts`, `${joined}.tsx`, `${joined}.mts`, `${joined}.js`, `${joined}.jsx`, `${joined}.mjs`,
    posix.join(joined, 'index.ts'), posix.join(joined, 'index.tsx'), posix.join(joined, 'index.js'),
  )
  for (const c of candidates) {
    if (known.has(c) && c !== fromRel) return c
  }
  return null
}

function resolvePySpecifier(fromRel: string, spec: string, known: Set<string>): string | null {
  const dotMatch = /^(\.+)(.*)$/.exec(spec)
  if (!dotMatch) return null
  const levels = dotMatch[1]!.length
  const rest = dotMatch[2]!.replace(/\./g, '/')
  let dir = posix.dirname(fromRel)
  for (let i = 1; i < levels; i += 1) dir = posix.dirname(dir)
  const base = rest ? posix.normalize(posix.join(dir, rest)) : dir
  for (const c of [`${base}.py`, posix.join(base, '__init__.py')]) {
    if (known.has(c) && c !== fromRel) return c
  }
  return null
}

function canonicalCycle(cycle: string[]): string {
  const core = cycle.slice(0, -1)
  if (core.length === 0) return ''
  let best = core.join('->')
  for (let i = 1; i < core.length; i += 1) {
    const rotated = [...core.slice(i), ...core.slice(0, i)].join('->')
    if (rotated < best) best = rotated
  }
  return best
}

export async function buildWorkspaceImportGraph(
  config: Config,
  input: { path?: string; clientRoots?: () => string[] } = {},
): Promise<ImportGraphResult> {
  const relPath = (input.path ?? '.').trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, input.clientRoots)
  const info = await stat(cwd).catch(() => null)
  if (!info || !info.isDirectory()) {
    throw new Error(`Directory "${relPath}" does not exist inside the workspace.`)
  }

  const entries = await walk(cwd, { limit: MAX_FILES * 4, depth: 10 })
  const files: string[] = []
  let truncated = false
  for (const entry of entries) {
    if (entry.type !== 'file') continue
    const norm = entry.path.replace(/\\/g, '/')
    if (norm.split('/').some((p) => IGNORED_DIRS.has(p))) continue
    if (!SOURCE_EXTS.has(extname(norm).toLowerCase())) continue
    if (entry.size > MAX_FILE_BYTES) continue
    if (files.length >= MAX_FILES) { truncated = true; break }
    files.push(norm)
  }

  const known = new Set(files)
  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, number>()
  for (const f of files) {
    outgoing.set(f, [])
    incoming.set(f, 0)
  }

  let edgeCount = 0
  for (const rel of files) {
    let text: string
    try {
      text = await readFile(join(cwd, rel), 'utf8')
    } catch {
      continue
    }
    const deps = new Set<string>()
    if (extname(rel).toLowerCase() === '.py') {
      PY_REL_IMPORT_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = PY_REL_IMPORT_RE.exec(text)) !== null) {
        const target = resolvePySpecifier(rel, m[1]!, known)
        if (target) deps.add(target)
      }
    } else {
      JS_IMPORT_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = JS_IMPORT_RE.exec(text)) !== null) {
        const spec = m[1] ?? m[2]
        if (!spec) continue
        const target = resolveJsSpecifier(rel, spec, known)
        if (target) deps.add(target)
      }
    }
    const depList = [...deps]
    outgoing.set(rel, depList)
    for (const d of depList) {
      incoming.set(d, (incoming.get(d) ?? 0) + 1)
      edgeCount += 1
    }
  }

  const topHubs = [...incoming.entries()]
    .filter(([, count]) => count > 0)
    .map(([file, count]) => ({ file, count }))
    .sort((a, b) => b.count - a.count || a.file.localeCompare(b.file))
    .slice(0, 15)

  const topFanOut = [...outgoing.entries()]
    .filter(([, list]) => list.length > 0)
    .map(([file, list]) => ({ file, count: list.length }))
    .sort((a, b) => b.count - a.count || a.file.localeCompare(b.file))
    .slice(0, 15)

  const orphanFiles = files
    .filter((f) => {
      if ((incoming.get(f) ?? 0) > 0) return false
      if (TEST_FILE_RE.test(f)) return false
      if (ENTRYPOINT_RE.test(basename(f))) return false
      return true
    })
    .slice(0, 25)

  // Bounded DFS cycle detection
  const cycles: string[][] = []
  const seenCycles = new Set<string>()
  const visited = new Set<string>()
  const onStack = new Set<string>()
  const stack: string[] = []

  const dfs = (node: string, depth: number): void => {
    if (cycles.length >= MAX_CYCLES || depth > 25) return
    visited.add(node)
    onStack.add(node)
    stack.push(node)
    for (const next of outgoing.get(node) ?? []) {
      if (cycles.length >= MAX_CYCLES) break
      if (onStack.has(next)) {
        const startIdx = stack.indexOf(next)
        if (startIdx >= 0) {
          const cycle = [...stack.slice(startIdx), next]
          const key = canonicalCycle(cycle)
          if (key && !seenCycles.has(key)) {
            seenCycles.add(key)
            cycles.push(cycle)
          }
        }
      } else if (!visited.has(next)) {
        dfs(next, depth + 1)
      }
    }
    stack.pop()
    onStack.delete(node)
  }

  for (const f of files) {
    if (cycles.length >= MAX_CYCLES) break
    if (!visited.has(f)) dfs(f, 0)
  }

  return {
    ok: true,
    cwd,
    nodeCount: files.length,
    edgeCount,
    truncated,
    topHubs,
    topFanOut,
    orphanFiles,
    cycles,
  }
}

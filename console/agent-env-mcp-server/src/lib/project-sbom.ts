/**
 * Read-only multi-ecosystem project SBOM generator (`GET /api/code/sbom`).
 *
 * Parses manifest files directly inside an allowed workspace root with zero
 * subprocesses and zero external npm dependencies:
 * - Node/npm: `package.json` + optional `package-lock.json` v2/v3 license lookup
 * - Python: `pyproject.toml` and `requirements.txt`
 * - Go: `go.mod`
 * - Rust: `Cargo.toml`
 */
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { Config } from '../config.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

export type SbomEcosystem = 'npm' | 'pypi' | 'go' | 'cargo'
export type SbomScope = 'runtime' | 'dev' | 'peer' | 'optional' | 'indirect'

export interface SbomDependency {
  ecosystem: SbomEcosystem
  name: string
  version: string
  scope: SbomScope
  manifest: string
  license: string | null
}

export interface ProjectSbomResult {
  ok: true
  format: 'mcp-aio-sbom-v1'
  cwd: string
  manifests: string[]
  ecosystems: Record<string, number>
  totalCount: number
  truncated: boolean
  dependencies: SbomDependency[]
}

const MAX_MANIFEST_BYTES = 2 * 1024 * 1024
const MAX_SBOM_ITEMS = 500

async function readManifestText(dir: string, filename: string): Promise<string | null> {
  const full = join(dir, filename)
  const info = await stat(full).catch(() => null)
  if (!info || !info.isFile() || info.size > MAX_MANIFEST_BYTES) return null
  return await readFile(full, 'utf8').catch(() => null)
}

function parseNpmLockLicenses(lockText: string | null): Map<string, string> {
  const map = new Map<string, string>()
  if (!lockText) return map
  try {
    const parsed = JSON.parse(lockText) as { packages?: Record<string, { license?: string }> }
    const pkgs = parsed.packages
    if (!pkgs || typeof pkgs !== 'object') return map
    for (const [key, meta] of Object.entries(pkgs)) {
      if (!key.startsWith('node_modules/')) continue
      const pkgName = key.slice('node_modules/'.length)
      if (!pkgName || pkgName.includes('node_modules/')) continue
      if (meta && typeof meta.license === 'string' && meta.license.trim()) {
        map.set(pkgName, meta.license.trim())
      }
    }
  } catch {
    // Ignore malformed lockfiles.
  }
  return map
}

function parsePackageJson(
  text: string,
  lockLicenses: Map<string, string>,
): SbomDependency[] {
  const deps: SbomDependency[] = []
  try {
    const pkg = JSON.parse(text) as Record<string, unknown>
    const sections: Array<[string, SbomScope]> = [
      ['dependencies', 'runtime'],
      ['devDependencies', 'dev'],
      ['peerDependencies', 'peer'],
      ['optionalDependencies', 'optional'],
    ]
    for (const [field, scope] of sections) {
      const obj = pkg[field]
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue
      for (const [name, version] of Object.entries(obj as Record<string, unknown>)) {
        if (typeof version !== 'string') continue
        deps.push({
          ecosystem: 'npm',
          name,
          version,
          scope,
          manifest: 'package.json',
          license: lockLicenses.get(name) ?? null,
        })
      }
    }
  } catch {
    // Ignore malformed package.json.
  }
  return deps
}

function splitPyReq(raw: string): { name: string; version: string } | null {
  const cleaned = raw.split('#')[0]!.split(';')[0]!.trim()
  if (!cleaned || cleaned.startsWith('-')) return null
  const m = /^([A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9._,-]+\])?)\s*(.*)$/.exec(cleaned)
  if (!m) return null
  return { name: m[1]!, version: m[2]!.trim() || '*' }
}

function parseRequirementsTxt(text: string): SbomDependency[] {
  const deps: SbomDependency[] = []
  for (const line of text.split(/\r?\n/)) {
    const parsed = splitPyReq(line)
    if (!parsed) continue
    deps.push({
      ecosystem: 'pypi',
      name: parsed.name,
      version: parsed.version,
      scope: 'runtime',
      manifest: 'requirements.txt',
      license: null,
    })
  }
  return deps
}

function parsePyprojectToml(text: string): SbomDependency[] {
  const deps: SbomDependency[] = []
  let section = ''
  let inDepsArray = false
  let currentScope: SbomScope = 'runtime'

  const pushQuotedStrings = (segment: string, scope: SbomScope) => {
    for (const m of segment.matchAll(/["']([^"']+)["']/g)) {
      const parsed = splitPyReq(m[1]!)
      if (!parsed) continue
      deps.push({
        ecosystem: 'pypi',
        name: parsed.name,
        version: parsed.version,
        scope,
        manifest: 'pyproject.toml',
        license: null,
      })
    }
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '').trim()
    if (!line || line.startsWith('#')) continue
    const secMatch = /^\[([^\]]+)\]$/.exec(line)
    if (secMatch) {
      section = secMatch[1]!.trim()
      inDepsArray = false
      continue
    }
    if (inDepsArray) {
      pushQuotedStrings(line, currentScope)
      if (line.includes(']')) inDepsArray = false
      continue
    }
    if (section === 'project') {
      const dm = /^dependencies\s*=\s*\[(.*)$/.exec(line)
      if (dm) {
        currentScope = 'runtime'
        pushQuotedStrings(dm[1]!, currentScope)
        if (!dm[1]!.includes(']')) inDepsArray = true
      }
      continue
    }
    if (section === 'project.optional-dependencies') {
      const om = /^[A-Za-z0-9._-]+\s*=\s*\[(.*)$/.exec(line)
      if (om) {
        currentScope = 'optional'
        pushQuotedStrings(om[1]!, currentScope)
        if (!om[1]!.includes(']')) inDepsArray = true
      }
    }
  }
  return deps
}

function parseGoMod(text: string): SbomDependency[] {
  const deps: SbomDependency[] = []
  let inRequire = false
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('//')) continue
    if (inRequire) {
      if (trimmed === ')') { inRequire = false; continue }
      const indirect = /\/\/\s*indirect\b/.test(trimmed)
      const body = trimmed.replace(/\/\/.*$/, '').trim()
      const parts = body.split(/\s+/)
      if (parts.length >= 2) {
        deps.push({
          ecosystem: 'go',
          name: parts[0]!,
          version: parts[1]!,
          scope: indirect ? 'indirect' : 'runtime',
          manifest: 'go.mod',
          license: null,
        })
      }
      continue
    }
    if (/^require\s*\($/.test(trimmed)) { inRequire = true; continue }
    const single = /^require\s+(\S+)\s+(\S+)(.*)$/.exec(trimmed)
    if (single) {
      deps.push({
        ecosystem: 'go',
        name: single[1]!,
        version: single[2]!,
        scope: /\/\/\s*indirect\b/.test(single[3] ?? '') ? 'indirect' : 'runtime',
        manifest: 'go.mod',
        license: null,
      })
    }
  }
  return deps
}

function parseCargoToml(text: string): SbomDependency[] {
  const deps: SbomDependency[] = []
  let scope: SbomScope | null = null
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '').trim()
    if (!line || line.startsWith('#')) continue
    const secMatch = /^\[([^\]]+)\]$/.exec(line)
    if (secMatch) {
      const name = secMatch[1]!.trim()
      if (name === 'dependencies' || name === 'workspace.dependencies') scope = 'runtime'
      else if (name === 'dev-dependencies') scope = 'dev'
      else scope = null
      continue
    }
    if (!scope) continue
    const strMatch = /^([A-Za-z0-9._-]+)\s*=\s*["']([^"']+)["']$/.exec(line)
    if (strMatch) {
      deps.push({
        ecosystem: 'cargo',
        name: strMatch[1]!,
        version: strMatch[2]!,
        scope,
        manifest: 'Cargo.toml',
        license: null,
      })
      continue
    }
    const tblMatch = /^([A-Za-z0-9._-]+)\s*=\s*\{(.+)\}$/.exec(line)
    if (tblMatch) {
      const verMatch = /version\s*=\s*["']([^"']+)["']/.exec(tblMatch[2]!)
      const optMatch = /optional\s*=\s*true\b/.test(tblMatch[2]!)
      deps.push({
        ecosystem: 'cargo',
        name: tblMatch[1]!,
        version: verMatch?.[1] ?? '*',
        scope: optMatch ? 'optional' : scope,
        manifest: 'Cargo.toml',
        license: null,
      })
    }
  }
  return deps
}

export async function generateProjectSbom(
  config: Config,
  input: { path?: string; clientRoots?: () => string[] } = {},
): Promise<ProjectSbomResult> {
  const relPath = (input.path ?? '.').trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, input.clientRoots)
  const info = await stat(cwd).catch(() => null)
  if (!info || !info.isDirectory()) {
    throw new Error(`Directory "${relPath}" does not exist inside the workspace.`)
  }

  const [pkgText, lockText, reqText, pyprojectText, goModText, cargoText] = await Promise.all([
    readManifestText(cwd, 'package.json'),
    readManifestText(cwd, 'package-lock.json'),
    readManifestText(cwd, 'requirements.txt'),
    readManifestText(cwd, 'pyproject.toml'),
    readManifestText(cwd, 'go.mod'),
    readManifestText(cwd, 'Cargo.toml'),
  ])

  const manifests: string[] = []
  const all: SbomDependency[] = []

  if (pkgText !== null) {
    manifests.push('package.json')
    const lockLicenses = parseNpmLockLicenses(lockText)
    if (lockText !== null) manifests.push('package-lock.json')
    all.push(...parsePackageJson(pkgText, lockLicenses))
  }
  if (pyprojectText !== null) {
    manifests.push('pyproject.toml')
    all.push(...parsePyprojectToml(pyprojectText))
  }
  if (reqText !== null) {
    manifests.push('requirements.txt')
    all.push(...parseRequirementsTxt(reqText))
  }
  if (goModText !== null) {
    manifests.push('go.mod')
    all.push(...parseGoMod(goModText))
  }
  if (cargoText !== null) {
    manifests.push('Cargo.toml')
    all.push(...parseCargoToml(cargoText))
  }

  all.sort((a, b) =>
    a.ecosystem.localeCompare(b.ecosystem) ||
    a.name.localeCompare(b.name) ||
    a.scope.localeCompare(b.scope),
  )

  const ecosystems: Record<string, number> = {}
  for (const dep of all) {
    ecosystems[dep.ecosystem] = (ecosystems[dep.ecosystem] ?? 0) + 1
  }

  const truncated = all.length > MAX_SBOM_ITEMS
  return {
    ok: true,
    format: 'mcp-aio-sbom-v1',
    cwd,
    manifests,
    ecosystems,
    totalCount: all.length,
    truncated,
    dependencies: all.slice(0, MAX_SBOM_ITEMS),
  }
}

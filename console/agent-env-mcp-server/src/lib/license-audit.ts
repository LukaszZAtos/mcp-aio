/**
 * Read-only SPDX license compliance auditor (`GET /api/code/licenses`).
 *
 * Pure Node, zero subprocesses, zero network calls. Classifies the project's
 * own license and every SBOM dependency license into permissive, weak_copyleft,
 * strong_copyleft, or unknown buckets.
 */
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { Config } from '../config.js'
import { generateProjectSbom } from './project-sbom.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

export type LicenseCategory = 'permissive' | 'weak_copyleft' | 'strong_copyleft' | 'unknown'

export interface LicenseAuditResult {
  ok: true
  cwd: string
  projectLicense: string | null
  totalDependencies: number
  summary: {
    permissive: number
    weakCopyleft: number
    strongCopyleft: number
    unknown: number
  }
  byLicense: Record<string, number>
  copyleftPackages: Array<{ ecosystem: string; name: string; license: string; category: 'weak_copyleft' | 'strong_copyleft' }>
  unknownPackages: Array<{ ecosystem: string; name: string; manifest: string }>
}

const MAX_LIST = 100

export function classifySpdxLicense(raw: string | null | undefined): LicenseCategory {
  if (!raw || !raw.trim()) return 'unknown'
  const lic = raw.trim().toUpperCase()
  if (/(?:^|[\s(])(?:AGPL|SSPL|GPL)(?:-[0-9.]+)?(?:-ONLY|-OR-LATER)?(?:$|[\s)+])/.test(lic) && !/\bLGPL\b/.test(lic)) {
    return 'strong_copyleft'
  }
  if (/(?:^|[\s(])(?:LGPL|MPL|EPL|CDDL|CPL)(?:-[0-9.]+)?/.test(lic)) {
    return 'weak_copyleft'
  }
  if (/^(?:MIT|APACHE-2\.0|APACHE-2|BSD(?:-[0-9]+-CLAUSE)?|ISC|0BSD|UNLICENSE|CC0-1\.0|BLUEOAK-1\.0\.0|WTFPL|ZLIB|PYTHON-2\.0|PSF-2\.0)$/.test(lic)) {
    return 'permissive'
  }
  if (/\b(?:MIT|APACHE|BSD|ISC|UNLICENSE|CC0)\b/.test(lic)) {
    return 'permissive'
  }
  return 'unknown'
}

async function detectProjectLicense(cwd: string): Promise<string | null> {
  try {
    const pkgPath = join(cwd, 'package.json')
    const info = await stat(pkgPath).catch(() => null)
    if (info && info.isFile() && info.size <= 512 * 1024) {
      const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as { license?: unknown }
      if (typeof pkg.license === 'string' && pkg.license.trim()) return pkg.license.trim()
    }
  } catch {
    // Fall through to LICENSE file check.
  }
  for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING']) {
    try {
      const p = join(cwd, name)
      const info = await stat(p).catch(() => null)
      if (!info || !info.isFile() || info.size > 256 * 1024) continue
      const head = (await readFile(p, 'utf8')).slice(0, 1200)
      if (/MIT License/i.test(head)) return 'MIT'
      if (/Apache License\s+Version 2\.0/i.test(head)) return 'Apache-2.0'
      if (/GNU AFFERO GENERAL PUBLIC LICENSE/i.test(head)) return 'AGPL-3.0'
      if (/GNU LESSER GENERAL PUBLIC LICENSE/i.test(head)) return 'LGPL'
      if (/GNU GENERAL PUBLIC LICENSE/i.test(head)) return 'GPL'
      if (/ISC License/i.test(head)) return 'ISC'
      if (/Mozilla Public License/i.test(head)) return 'MPL-2.0'
      return name
    } catch {
      // Ignore unreadable license file.
    }
  }
  return null
}

export async function auditWorkspaceLicenses(
  config: Config,
  input: { path?: string; clientRoots?: () => string[] } = {},
): Promise<LicenseAuditResult> {
  const relPath = (input.path ?? '.').trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, input.clientRoots)
  const [projectLicense, sbom] = await Promise.all([
    detectProjectLicense(cwd),
    generateProjectSbom(config, { path: relPath, clientRoots: input.clientRoots }),
  ])

  const summary = { permissive: 0, weakCopyleft: 0, strongCopyleft: 0, unknown: 0 }
  const byLicense: Record<string, number> = {}
  const copyleftPackages: LicenseAuditResult['copyleftPackages'] = []
  const unknownPackages: LicenseAuditResult['unknownPackages'] = []

  for (const dep of sbom.dependencies) {
    const lic = dep.license?.trim() || 'UNKNOWN'
    byLicense[lic] = (byLicense[lic] ?? 0) + 1
    const cat = classifySpdxLicense(dep.license)
    if (cat === 'permissive') summary.permissive += 1
    else if (cat === 'weak_copyleft') {
      summary.weakCopyleft += 1
      if (copyleftPackages.length < MAX_LIST) {
        copyleftPackages.push({ ecosystem: dep.ecosystem, name: dep.name, license: lic, category: cat })
      }
    } else if (cat === 'strong_copyleft') {
      summary.strongCopyleft += 1
      if (copyleftPackages.length < MAX_LIST) {
        copyleftPackages.push({ ecosystem: dep.ecosystem, name: dep.name, license: lic, category: cat })
      }
    } else {
      summary.unknown += 1
      if (unknownPackages.length < MAX_LIST) {
        unknownPackages.push({ ecosystem: dep.ecosystem, name: dep.name, manifest: dep.manifest })
      }
    }
  }

  return {
    ok: true,
    cwd,
    projectLicense,
    totalDependencies: sbom.totalCount,
    summary,
    byLicense,
    copyleftPackages,
    unknownPackages,
  }
}

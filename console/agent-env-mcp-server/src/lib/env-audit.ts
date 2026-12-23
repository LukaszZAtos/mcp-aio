/**
 * Secret-safe environment key drift auditor (`GET /api/code/env-audit`).
 *
 * STRICT INVARIANT: When reading `.env`, `.env.example`, `.env.sample`, or
 * `.env.template`, this module extracts ONLY variable key names before `=` and
 * immediately discards every value. No secret value is ever stored, logged, or
 * returned.
 */
import { readFile, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'

import type { Config } from '../config.js'
import { discoverComposeFiles } from './container-inspect.js'
import { resolveInsideReal, walk } from './fsx.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

export interface EnvAuditResult {
  ok: true
  cwd: string
  templates: string[]
  localEnvPresent: boolean
  documentedKeys: string[]
  referencedKeys: string[]
  composeKeys: string[]
  missingFromTemplate: string[]
  unusedInCode: string[]
  missingInLocalEnv: string[]
  scannedFiles: number
  truncated: boolean
}

const TEMPLATE_CANDIDATES = ['.env.example', '.env.sample', '.env.template']
const SOURCE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.sh', '.yml', '.yaml',
])
const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'dist-server', 'build', '.next',
  'target', 'vendor', 'coverage',
])
const RUNTIME_NOISE_KEYS = new Set([
  'NODE_ENV', 'PATH', 'HOME', 'USER', 'SHELL', 'PWD',
  'LANG', 'LC_ALL', 'TERM', 'TZ', 'CI', 'TMPDIR',
])
const MAX_SOURCE_FILES = 400
const MAX_SOURCE_BYTES = 256 * 1024
const MAX_ENV_BYTES = 128 * 1024
const MAX_KEYS = 300

const ENV_KEY_LINE_RE = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]{1,80})\s*=/
const ENV_REF_PATTERNS = [
  /(?:process|Bun|import\.meta)\.env\.([A-Z][A-Z0-9_]{1,80})\b/g,
  /(?:process|Bun)\.env\[['"]([A-Z][A-Z0-9_]{1,80})['"]\]/g,
  /os\.(?:environ(?:\.get)?|getenv)\s*[\[(]\s*['"]([A-Z][A-Z0-9_]{1,80})['"]/g,
  /os\.(?:Getenv|LookupEnv)\(\s*"([A-Z][A-Z0-9_]{1,80})"\s*\)/g,
  /(?:env::var|option_env!)\(\s*"([A-Z][A-Z0-9_]{1,80})"\s*\)/g,
]

async function readEnvFileKeys(dir: string, filename: string): Promise<string[] | null> {
  try {
    const target = await resolveInsideReal(dir, filename)
    const info = await stat(target).catch(() => null)
    if (!info || !info.isFile() || info.size > MAX_ENV_BYTES) return null
    const text = await readFile(target, 'utf8')
    const keys = new Set<string>()
    for (const line of text.split(/\r?\n/)) {
      const m = ENV_KEY_LINE_RE.exec(line)
      if (m) keys.add(m[1]!)
    }
    return [...keys]
  } catch {
    return null
  }
}

function capSorted(set: Set<string>): string[] {
  return [...set].sort((a, b) => a.localeCompare(b)).slice(0, MAX_KEYS)
}

export async function auditWorkspaceEnvKeys(
  config: Config,
  input: { path?: string; clientRoots?: () => string[] } = {},
): Promise<EnvAuditResult> {
  const relPath = (input.path ?? '.').trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, input.clientRoots)
  const info = await stat(cwd).catch(() => null)
  if (!info || !info.isDirectory()) {
    throw new Error(`Directory "${relPath}" does not exist inside the workspace.`)
  }

  const templates: string[] = []
  const documented = new Set<string>()
  for (const name of TEMPLATE_CANDIDATES) {
    const keys = await readEnvFileKeys(cwd, name)
    if (keys === null) continue
    templates.push(name)
    for (const k of keys) documented.add(k)
  }

  const localEnvKeysArr = await readEnvFileKeys(cwd, '.env')
  const localEnvPresent = localEnvKeysArr !== null
  const localEnvKeys = new Set(localEnvKeysArr ?? [])

  const composeKeysSet = new Set<string>()
  const composeFiles = await discoverComposeFiles(cwd)
  for (const cf of composeFiles) {
    for (const svc of cf.services) {
      for (const k of svc.envKeys) composeKeysSet.add(k)
    }
  }

  const entries = await walk(cwd, { limit: MAX_SOURCE_FILES * 3, depth: 8 })
  const referenced = new Set<string>()
  let scannedFiles = 0
  let truncated = false

  for (const entry of entries) {
    if (entry.type !== 'file') continue
    const parts = entry.path.replace(/\\/g, '/').split('/')
    if (parts.some((p) => IGNORED_DIRS.has(p))) continue
    const ext = extname(entry.path).toLowerCase()
    if (!SOURCE_EXTENSIONS.has(ext)) continue
    if (entry.size > MAX_SOURCE_BYTES) continue
    if (scannedFiles >= MAX_SOURCE_FILES) {
      truncated = true
      break
    }
    try {
      const abs = join(cwd, entry.path)
      const content = await readFile(abs, 'utf8')
      scannedFiles += 1
      for (const re of ENV_REF_PATTERNS) {
        re.lastIndex = 0
        let m: RegExpExecArray | null
        while ((m = re.exec(content)) !== null) {
          const key = m[1]!
          if (!RUNTIME_NOISE_KEYS.has(key)) referenced.add(key)
        }
      }
    } catch {
      // Ignore unreadable files.
    }
  }

  const missingFromTemplate = new Set<string>()
  for (const k of referenced) {
    if (!documented.has(k)) missingFromTemplate.add(k)
  }
  const unusedInCode = new Set<string>()
  for (const k of documented) {
    if (!referenced.has(k) && !composeKeysSet.has(k)) unusedInCode.add(k)
  }
  const missingInLocalEnv = new Set<string>()
  if (localEnvPresent) {
    for (const k of documented) {
      if (!localEnvKeys.has(k)) missingInLocalEnv.add(k)
    }
  }

  return {
    ok: true,
    cwd,
    templates,
    localEnvPresent,
    documentedKeys: capSorted(documented),
    referencedKeys: capSorted(referenced),
    composeKeys: capSorted(composeKeysSet),
    missingFromTemplate: capSorted(missingFromTemplate),
    unusedInCode: capSorted(unusedInCode),
    missingInLocalEnv: capSorted(missingInLocalEnv),
    scannedFiles,
    truncated,
  }
}

/**
 * Read-only workspace configuration, Dockerfile, package.json, and GitHub
 * Actions security validator (`GET /api/code/config-validate`).
 *
 * Zero subprocesses, zero external npm dependencies, bounded file traversal.
 */
import { readFile, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

import type { Config } from '../config.js'
import { walk } from './fsx.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

export interface ConfigFinding {
  file: string
  line: number
  severity: 'error' | 'warning' | 'info'
  rule: string
  message: string
}

export interface ConfigValidationResult {
  ok: true
  cwd: string
  filesChecked: number
  errorCount: number
  warningCount: number
  infoCount: number
  truncated: boolean
  findings: ConfigFinding[]
}

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'dist-server', 'build', '.next',
  'target', 'vendor', 'coverage',
])
const MAX_FILES = 250
const MAX_FILE_BYTES = 512 * 1024
const MAX_FINDINGS = 200

function stripJsonComments(input: string): string {
  // Preserve strings while removing // and /* */ comments in JSONC files (tsconfig, .vscode).
  let out = ''
  let inStr = false
  let escaped = false
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!
    const next = input[i + 1]
    if (inStr) {
      out += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') { inStr = true; out += ch; continue }
    if (ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') i += 1
      out += '\n'
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        if (input[i] === '\n') out += '\n'
        i += 1
      }
      i += 1
      continue
    }
    out += ch
  }
  return out
}

function isDockerfile(relPath: string): boolean {
  const base = basename(relPath)
  return base === 'Dockerfile' || base.startsWith('Dockerfile.') || /\.dockerfile$/i.test(base)
}

function isWorkflowYaml(relPath: string): boolean {
  return /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i.test(relPath)
}

function isJsoncAllowed(relPath: string): boolean {
  const base = basename(relPath).toLowerCase()
  return (
    /^tsconfig.*\.json$/.test(base) ||
    /^jsconfig.*\.json$/.test(base) ||
    /(^|\/)\.vscode\/[^/]+\.json$/i.test(relPath)
  )
}

function checkPackageJson(relPath: string, parsed: Record<string, unknown>, add: (f: ConfigFinding) => void): void {
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const obj = parsed[field]
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue
    for (const [pkg, rawVer] of Object.entries(obj as Record<string, unknown>)) {
      if (typeof rawVer !== 'string') continue
      const ver = rawVer.trim()
      if (ver === '*') {
        add({
          file: relPath,
          line: 1,
          severity: 'warning',
          rule: 'pkg-wildcard-version',
          message: `Dependency "${pkg}" in ${field} uses unpinned wildcard "*".`,
        })
      } else if (/^http:\/\//i.test(ver)) {
        add({
          file: relPath,
          line: 1,
          severity: 'warning',
          rule: 'pkg-insecure-url',
          message: `Dependency "${pkg}" in ${field} uses plain HTTP URL.`,
        })
      }
    }
  }
  const scripts = parsed.scripts
  if (scripts && typeof scripts === 'object' && !Array.isArray(scripts)) {
    for (const hook of ['preinstall', 'postinstall']) {
      if (typeof (scripts as Record<string, unknown>)[hook] === 'string') {
        add({
          file: relPath,
          line: 1,
          severity: 'info',
          rule: 'pkg-install-script',
          message: `package.json defines lifecycle script "${hook}".`,
        })
      }
    }
  }
}

function checkDockerfile(relPath: string, content: string, add: (f: ConfigFinding) => void): void {
  const lines = content.split(/\r?\n/)
  let hasUser = false
  let hasFrom = false
  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    if (/^USER\s+/i.test(trimmed)) hasUser = true
    const fromMatch = /^FROM\s+(?:--[^\s]+\s+)*(\S+)/i.exec(trimmed)
    if (fromMatch) {
      hasFrom = true
      const img = fromMatch[1]!
      if (img.toLowerCase() !== 'scratch' && !img.includes('@sha256:')) {
        if (img.endsWith(':latest') || !img.includes(':')) {
          add({
            file: relPath,
            line: lineNo,
            severity: 'warning',
            rule: 'docker-unpinned-from',
            message: `Base image "${img}" is unpinned (uses :latest or omits tag/digest).`,
          })
        }
      }
    }
    if (/^RUN\s+/i.test(trimmed) && /\b(?:curl|wget)\b[^|]*\|\s*(?:sh|bash)\b/i.test(trimmed)) {
      add({
        file: relPath,
        line: lineNo,
        severity: 'error',
        rule: 'docker-pipe-to-shell',
        message: 'Piping curl/wget output directly into a shell is unsafe.',
      })
    }
    if (/^ADD\s+https?:\/\//i.test(trimmed)) {
      add({
        file: relPath,
        line: lineNo,
        severity: 'warning',
        rule: 'docker-remote-add',
        message: 'Prefer RUN curl/wget with checksum verification instead of ADD URL.',
      })
    }
    if (/^(?:ENV|ARG)\s+[A-Z0-9_]*(?:PASSWORD|SECRET|API_KEY|TOKEN)[A-Z0-9_]*\s*=\s*\S+/i.test(trimmed)) {
      add({
        file: relPath,
        line: lineNo,
        severity: 'error',
        rule: 'docker-env-secret',
        message: 'Possible hardcoded secret detected in ENV/ARG instruction.',
      })
    }
  })
  if (hasFrom && !hasUser) {
    add({
      file: relPath,
      line: 1,
      severity: 'warning',
      rule: 'docker-root-user',
      message: 'Dockerfile has no USER directive; container may run as root.',
    })
  }
}

function checkWorkflowYaml(relPath: string, content: string, add: (f: ConfigFinding) => void): void {
  const lines = content.split(/\r?\n/)
  const hasPrTarget = /^\s*pull_request_target\b/m.test(content)
  if (hasPrTarget && /github\.event\.pull_request\.head/m.test(content)) {
    add({
      file: relPath,
      line: 1,
      severity: 'error',
      rule: 'gha-pr-target-checkout',
      message: 'Workflow combines pull_request_target with untrusted pull_request.head ref.',
    })
  }
  let inRunBlock = false
  let runIndent = -1
  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const indent = rawLine.length - rawLine.trimStart().length

    if (inRunBlock && indent <= runIndent) {
      inRunBlock = false
      runIndent = -1
    }

    const usesMatch = /^(?:-\s+)?uses:\s*['"]?([A-Za-z0-9._-]+\/[A-Za-z0-9._/-]+)@([^\s'"]+)/.exec(trimmed)
    if (usesMatch) {
      const ref = usesMatch[2]!
      if (/^(main|master|head)$/i.test(ref)) {
        add({
          file: relPath,
          line: lineNo,
          severity: 'warning',
          rule: 'gha-unpinned-action',
          message: `Action "${usesMatch[1]}@${ref}" tracks a mutable branch instead of a tag or SHA.`,
        })
      }
    }

    if (/^permissions:\s*write-all\b/i.test(trimmed)) {
      add({
        file: relPath,
        line: lineNo,
        severity: 'error',
        rule: 'gha-write-all',
        message: 'Workflow grants overly broad "permissions: write-all".',
      })
    }

    const inlineRun = /^(?:-\s+)?run:\s*(.*)$/.exec(trimmed)
    if (inlineRun) {
      const rest = inlineRun[1]!.trim()
      if (/\$\{\{\s*github\.event\.(?:issue|pull_request|comment|head_commit)\./.test(rest)) {
        add({
          file: relPath,
          line: lineNo,
          severity: 'error',
          rule: 'gha-script-injection',
          message: 'Untrusted github.event expression interpolated directly into shell run command.',
        })
      }
      if (/^[|>][+-]?$/.test(rest)) {
        inRunBlock = true
        runIndent = indent
      }
      return
    }

    if (inRunBlock && /\$\{\{\s*github\.event\.(?:issue|pull_request|comment|head_commit)\./.test(trimmed)) {
      add({
        file: relPath,
        line: lineNo,
        severity: 'error',
        rule: 'gha-script-injection',
        message: 'Untrusted github.event expression interpolated directly into shell run block.',
      })
    }
  })
}

export async function validateWorkspaceConfigs(
  config: Config,
  input: { path?: string; clientRoots?: () => string[] } = {},
): Promise<ConfigValidationResult> {
  const relPath = (input.path ?? '.').trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, input.clientRoots)
  const info = await stat(cwd).catch(() => null)
  if (!info || !info.isDirectory()) {
    throw new Error(`Directory "${relPath}" does not exist inside the workspace.`)
  }

  const findings: ConfigFinding[] = []
  let truncated = false
  const add = (finding: ConfigFinding) => {
    if (findings.length >= MAX_FINDINGS) {
      truncated = true
      return
    }
    findings.push(finding)
  }

  const entries = await walk(cwd, { limit: MAX_FILES * 4, depth: 8, includeHidden: true })
  let filesChecked = 0

  for (const entry of entries) {
    if (entry.type !== 'file') continue
    const norm = entry.path.replace(/\\/g, '/')
    const parts = norm.split('/')
    if (parts.some((p) => IGNORED_DIRS.has(p))) continue
    const ext = extname(norm).toLowerCase()
    const checkJson = ext === '.json'
    const checkDocker = isDockerfile(norm)
    const checkWorkflow = isWorkflowYaml(norm)
    if (!checkJson && !checkDocker && !checkWorkflow) continue
    if (entry.size > MAX_FILE_BYTES) continue
    if (filesChecked >= MAX_FILES) {
      truncated = true
      break
    }

    try {
      const content = await readFile(join(cwd, entry.path), 'utf8')
      filesChecked += 1
      if (checkJson) {
        const text = isJsoncAllowed(norm) ? stripJsonComments(content) : content
        try {
          const parsed = JSON.parse(text) as unknown
          if (basename(norm) === 'package.json' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            checkPackageJson(norm, parsed as Record<string, unknown>, add)
          }
        } catch (err) {
          add({
            file: norm,
            line: 1,
            severity: 'error',
            rule: 'json-syntax',
            message: err instanceof Error ? err.message.slice(0, 200) : 'Invalid JSON syntax.',
          })
        }
      } else if (checkDocker) {
        checkDockerfile(norm, content, add)
      } else if (checkWorkflow) {
        checkWorkflowYaml(norm, content, add)
      }
    } catch {
      // Ignore unreadable files.
    }
  }

  let errorCount = 0
  let warningCount = 0
  let infoCount = 0
  for (const f of findings) {
    if (f.severity === 'error') errorCount += 1
    else if (f.severity === 'warning') warningCount += 1
    else infoCount += 1
  }

  return {
    ok: true,
    cwd,
    filesChecked,
    errorCount,
    warningCount,
    infoCount,
    truncated,
    findings,
  }
}

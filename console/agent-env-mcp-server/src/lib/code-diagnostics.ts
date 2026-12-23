/**
 * Unified multi-language compiler & linter diagnostics runner (strictly read-only, `shell: false`).
 *
 * Auto-detects project toolchains inside an allowed workspace root:
 * - TypeScript (`tsconfig.json`) -> `npx --no-install tsc --noEmit --pretty false`
 * - Python (`pyproject.toml` / `ruff.toml`) -> `ruff check --output-format json` (or `pyright --outputjson`)
 * - Go (`go.mod`) -> `go vet ./...`
 * - Rust (`Cargo.toml`) -> `cargo check --message-format=json`
 *
 * Returns normalized, deterministically sorted `DiagnosticItem[]` capped at 200 items.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

import type { Config } from '../config.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

const execFileAsync = promisify(execFile)

export type DiagnosticsTool = 'auto' | 'tsc' | 'ruff' | 'pyright' | 'go' | 'cargo'

export interface DiagnosticItem {
  tool: Exclude<DiagnosticsTool, 'auto'>
  file: string
  line: number
  column: number
  severity: 'error' | 'warning'
  code: string | null
  message: string
}

export interface DiagnosticsResult {
  ok: boolean
  tool: Exclude<DiagnosticsTool, 'auto'> | null
  cwd: string
  count: number
  errorCount: number
  warningCount: number
  truncated: boolean
  diagnostics: DiagnosticItem[]
  note: string | null
}

export type ExecRunner = (
  bin: string,
  args: string[],
  opts: { cwd: string; timeout: number; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string; exitCode: number }>

const MAX_DIAGNOSTICS = 200
const DIAG_TIMEOUT_MS = 30_000
const DIAG_MAX_BYTES = 2 * 1024 * 1024

export function detectDiagnosticsTool(cwd: string): Exclude<DiagnosticsTool, 'auto'> | null {
  if (existsSync(join(cwd, 'tsconfig.json'))) return 'tsc'
  if (existsSync(join(cwd, 'ruff.toml')) || existsSync(join(cwd, '.ruff.toml'))) return 'ruff'
  if (existsSync(join(cwd, 'pyrightconfig.json'))) return 'pyright'
  if (existsSync(join(cwd, 'pyproject.toml'))) return 'ruff'
  if (existsSync(join(cwd, 'go.mod'))) return 'go'
  if (existsSync(join(cwd, 'Cargo.toml'))) return 'cargo'
  return null
}

/** Return all diagnostic toolchains whose config files exist in `cwd` (zero subprocesses). */
export async function detectDiagnosticTools(
  cwd: string,
): Promise<Array<Exclude<DiagnosticsTool, 'auto'>>> {
  const found: Array<Exclude<DiagnosticsTool, 'auto'>> = []
  if (existsSync(join(cwd, 'tsconfig.json'))) found.push('tsc')
  if (existsSync(join(cwd, 'ruff.toml')) || existsSync(join(cwd, '.ruff.toml')) || existsSync(join(cwd, 'pyproject.toml'))) {
    found.push('ruff')
  }
  if (existsSync(join(cwd, 'pyrightconfig.json'))) found.push('pyright')
  if (existsSync(join(cwd, 'go.mod'))) found.push('go')
  if (existsSync(join(cwd, 'Cargo.toml'))) found.push('cargo')
  return found
}

export function parseTscDiagnostics(output: string): DiagnosticItem[] {
  const items: DiagnosticItem[] = []
  const re = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.+)$/gm
  let match: RegExpExecArray | null
  while ((match = re.exec(output)) !== null) {
    items.push({
      tool: 'tsc',
      file: match[1]!.trim(),
      line: Number.parseInt(match[2]!, 10),
      column: Number.parseInt(match[3]!, 10),
      severity: match[4] === 'warning' ? 'warning' : 'error',
      code: match[5]!,
      message: match[6]!.trim().slice(0, 400),
    })
  }
  return items
}

export function parseRuffJsonDiagnostics(output: string): DiagnosticItem[] {
  try {
    const parsed = JSON.parse(output) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((raw): DiagnosticItem | null => {
        if (!raw || typeof raw !== 'object') return null
        const rec = raw as Record<string, unknown>
        const loc = (rec.location ?? {}) as Record<string, unknown>
        const file = typeof rec.filename === 'string' ? rec.filename : ''
        const message = typeof rec.message === 'string' ? rec.message : ''
        if (!file || !message) return null
        return {
          tool: 'ruff',
          file,
          line: typeof loc.row === 'number' ? loc.row : 1,
          column: typeof loc.column === 'number' ? loc.column : 1,
          severity: 'warning',
          code: typeof rec.code === 'string' ? rec.code : null,
          message: message.slice(0, 400),
        }
      })
      .filter((x): x is DiagnosticItem => x !== null)
  } catch {
    return []
  }
}

export function parsePyrightJsonDiagnostics(output: string): DiagnosticItem[] {
  try {
    const parsed = JSON.parse(output) as { generalDiagnostics?: unknown[] }
    const list = Array.isArray(parsed.generalDiagnostics) ? parsed.generalDiagnostics : []
    return list
      .map((raw): DiagnosticItem | null => {
        if (!raw || typeof raw !== 'object') return null
        const rec = raw as Record<string, unknown>
        const range = (rec.range ?? {}) as Record<string, unknown>
        const start = (range.start ?? {}) as Record<string, unknown>
        const file = typeof rec.file === 'string' ? rec.file : ''
        const message = typeof rec.message === 'string' ? rec.message : ''
        if (!file || !message) return null
        return {
          tool: 'pyright',
          file,
          line: typeof start.line === 'number' ? start.line + 1 : 1,
          column: typeof start.character === 'number' ? start.character + 1 : 1,
          severity: rec.severity === 'error' ? 'error' : 'warning',
          code: typeof rec.rule === 'string' ? rec.rule : null,
          message: message.slice(0, 400),
        }
      })
      .filter((x): x is DiagnosticItem => x !== null)
  } catch {
    return []
  }
}

export function parseGoVetDiagnostics(output: string): DiagnosticItem[] {
  const items: DiagnosticItem[] = []
  const re = /^([^:\s][^:]*\.go):(\d+):(\d+):\s+(.+)$/gm
  let match: RegExpExecArray | null
  while ((match = re.exec(output)) !== null) {
    items.push({
      tool: 'go',
      file: match[1]!.trim(),
      line: Number.parseInt(match[2]!, 10),
      column: Number.parseInt(match[3]!, 10),
      severity: 'error',
      code: null,
      message: match[4]!.trim().slice(0, 400),
    })
  }
  return items
}

export function parseCargoJsonDiagnostics(output: string): DiagnosticItem[] {
  const items: DiagnosticItem[] = []
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) continue
    try {
      const rec = JSON.parse(trimmed) as {
        reason?: string
        message?: {
          level?: string
          message?: string
          code?: { code?: string } | null
          spans?: Array<{ file_name?: string; line_start?: number; column_start?: number; is_primary?: boolean }>
        }
      }
      if (rec.reason !== 'compiler-message' || !rec.message) continue
      const level = rec.message.level
      if (level !== 'error' && level !== 'warning') continue
      const primary = rec.message.spans?.find((s) => s.is_primary) ?? rec.message.spans?.[0]
      if (!primary?.file_name) continue
      items.push({
        tool: 'cargo',
        file: primary.file_name,
        line: primary.line_start ?? 1,
        column: primary.column_start ?? 1,
        severity: level === 'error' ? 'error' : 'warning',
        code: rec.message.code?.code ?? null,
        message: (rec.message.message ?? '').slice(0, 400),
      })
    } catch {
      // skip non-JSON lines
    }
  }
  return items
}

async function defaultExecRunner(
  bin: string,
  args: string[],
  opts: { cwd: string; timeout: number; maxBuffer: number },
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      shell: false,
      cwd: opts.cwd,
      timeout: opts.timeout,
      maxBuffer: opts.maxBuffer,
    })
    return { stdout, stderr, exitCode: 0 }
  } catch (err) {
    const execErr = err as { code?: number | string; stdout?: string; stderr?: string; message?: string }
    if (execErr.code === 'ENOENT') throw err
    return {
      stdout: execErr.stdout ?? '',
      stderr: execErr.stderr ?? '',
      exitCode: typeof execErr.code === 'number' ? execErr.code : 1,
    }
  }
}

function commandForTool(tool: Exclude<DiagnosticsTool, 'auto'>): { bin: string; args: string[] } {
  switch (tool) {
    case 'tsc':
      return { bin: 'npx', args: ['--no-install', 'tsc', '--noEmit', '--pretty', 'false'] }
    case 'ruff':
      return { bin: 'ruff', args: ['check', '--output-format', 'json', '.'] }
    case 'pyright':
      return { bin: 'pyright', args: ['--outputjson'] }
    case 'go':
      return { bin: 'go', args: ['vet', './...'] }
    case 'cargo':
      return { bin: 'cargo', args: ['check', '--message-format=json'] }
  }
}

function parseForTool(tool: Exclude<DiagnosticsTool, 'auto'>, stdout: string, stderr: string): DiagnosticItem[] {
  const combined = `${stdout}\n${stderr}`
  switch (tool) {
    case 'tsc':
      return parseTscDiagnostics(combined)
    case 'ruff':
      return parseRuffJsonDiagnostics(stdout)
    case 'pyright':
      return parsePyrightJsonDiagnostics(stdout)
    case 'go':
      return parseGoVetDiagnostics(combined)
    case 'cargo':
      return parseCargoJsonDiagnostics(stdout)
  }
}

export async function runCodeDiagnostics(
  config: Config,
  input: { path?: string; tool?: DiagnosticsTool },
  options?: { clientRoots?: () => string[]; execRunner?: ExecRunner },
): Promise<DiagnosticsResult> {
  const relPath = input.path?.trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, options?.clientRoots)
  const requestedTool = input.tool ?? 'auto'
  const tool = requestedTool === 'auto' ? detectDiagnosticsTool(cwd) : requestedTool
  if (!tool) {
    return {
      ok: true,
      tool: null,
      cwd: relPath,
      count: 0,
      errorCount: 0,
      warningCount: 0,
      truncated: false,
      diagnostics: [],
      note: 'No supported compiler/linter config detected (tsconfig.json, ruff.toml, pyrightconfig.json, pyproject.toml, go.mod, Cargo.toml).',
    }
  }
  const cmd = commandForTool(tool)
  const runner = options?.execRunner ?? defaultExecRunner
  try {
    const res = await runner(cmd.bin, cmd.args, { cwd, timeout: DIAG_TIMEOUT_MS, maxBuffer: DIAG_MAX_BYTES })
    const all = parseForTool(tool, res.stdout, res.stderr).sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column,
    )
    const truncated = all.length > MAX_DIAGNOSTICS
    const diagnostics = all.slice(0, MAX_DIAGNOSTICS)
    const errorCount = all.filter((d) => d.severity === 'error').length
    const warningCount = all.filter((d) => d.severity === 'warning').length
    return {
      ok: res.exitCode === 0 && errorCount === 0,
      tool,
      cwd: relPath,
      count: all.length,
      errorCount,
      warningCount,
      truncated,
      diagnostics,
      note: res.exitCode !== 0 && all.length === 0 ? (res.stderr || res.stdout).trim().slice(0, 400) || `${tool} exited with code ${res.exitCode}.` : null,
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    return {
      ok: false,
      tool,
      cwd: relPath,
      count: 0,
      errorCount: 0,
      warningCount: 0,
      truncated: false,
      diagnostics: [],
      note: code === 'ENOENT' ? `Diagnostics tool "${cmd.bin}" is not installed on this host.` : `Diagnostics failed: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}

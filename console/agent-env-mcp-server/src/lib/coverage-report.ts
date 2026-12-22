import { lstat, readFile } from 'node:fs/promises'

import type { Config } from '../config.js'
import type { GitService } from '../git/service.js'
import { parseUnifiedDiff } from './code-intel.js'
import { PathError, resolveInsideReal, toPosix } from './fsx.js'

/**
 * R471 / T193: bounded read-only summary of an existing lcov or Cobertura XML
 * coverage report, plus the changed lines that no test covers. No test runner
 * is started and no percentage is guessed: unsupported or empty reports fail
 * with an explicit reason.
 */
export const COVERAGE_MAX_BYTES = 2 * 1024 * 1024
export const COVERAGE_MAX_FILES = 10_000
export const COVERAGE_MAX_LINE_RECORDS = 250_000
export const COVERAGE_TOP_FILES = 15
export const COVERAGE_CHANGED_FILES = 20
export const COVERAGE_UNCOVERED_CHANGED_LINES = 100

export class CoverageError extends Error {}

export interface CoverageFileData {
  file: string
  lines: Map<number, number>
}

export interface ParsedCoverage {
  format: 'lcov' | 'cobertura'
  files: CoverageFileData[]
  rootSummary?: { totalLines: number; coveredLines: number }
  lineRecords: number
  truncatedInput: boolean
}

export interface UncoveredChangedFile {
  file: string
  changedLines: number
  coveredChangedLines: number
  uncoveredChangedLines: number
  inCoverageReport: boolean
}

export interface CoverageSummary {
  readOnly: true
  writes: false
  network: false
  format: 'lcov' | 'cobertura'
  path: string
  bytes: number
  totalLines: number
  coveredLines: number
  percentage: number | null
  files: number
  topUncoveredFiles: Array<{
    file: string
    totalLines: number
    coveredLines: number
    uncoveredLines: number
    percentage: number
  }>
  changed: {
    available: boolean
    reason?: string
    totalChangedLines: number
    coveredChangedLines: number
    uncoveredChangedLines: number
    percentage: number | null
    files: UncoveredChangedFile[]
    uncoveredLines: Array<{ file: string; line: number }>
    truncated: boolean
  }
  limits: {
    maxBytes: number
    maxFiles: number
    maxLineRecords: number
    topUncoveredFiles: number
    changedFiles: number
    uncoveredChangedLines: number
  }
  lineRecords: number
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&amp;/g, '&')
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    attrs[match[1]!] = decodeXmlEntities(match[3] ?? match[4] ?? '')
  }
  return attrs
}

function normalizeReportPath(raw: string, workspaceDir: string): string {
  let path = toPosix(raw.trim())
  const root = toPosix(workspaceDir).replace(/\/+$/, '')
  if (root && path.startsWith(`${root}/`)) path = path.slice(root.length + 1)
  return path.replace(/^\.\//, '')
}

function addLine(lines: Map<number, number>, line: number, hits: number): void {
  const prior = lines.get(line)
  lines.set(line, prior === undefined ? hits : Math.max(prior, hits))
}

function parseLcov(text: string, workspaceDir: string): ParsedCoverage {
  const files = new Map<string, Map<number, number>>()
  let currentPath: string | null = null
  let currentLines: Map<number, number> | null = null
  let sawRecord = false
  let lineRecords = 0
  let truncatedInput = false

  const flush = (): void => {
    if (!currentPath || !currentLines) return
    const existing = files.get(currentPath)
    if (existing) {
      for (const [line, hits] of currentLines) addLine(existing, line, hits)
    } else {
      if (files.size >= COVERAGE_MAX_FILES) {
        throw new CoverageError(`Coverage report lists more than ${COVERAGE_MAX_FILES} files; refusing to summarise a partial report.`)
      }
      files.set(currentPath, currentLines)
    }
    currentPath = null
    currentLines = null
  }

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('SF:')) {
      flush()
      sawRecord = true
      const rawPath = line.slice(3).trim()
      currentPath = normalizeReportPath(rawPath, workspaceDir)
      currentLines = new Map()
      continue
    }
    if (line === 'end_of_record') {
      flush()
      continue
    }
    if (line.startsWith('DA:') && currentLines) {
      const parts = line.slice(3).split(',')
      const number = Number.parseInt(parts[0] ?? '', 10)
      const hits = Number.parseInt(parts[1] ?? '', 10)
      if (!Number.isInteger(number) || number <= 0 || !Number.isFinite(hits) || hits < 0) continue
      lineRecords += 1
      if (lineRecords > COVERAGE_MAX_LINE_RECORDS) {
        truncatedInput = true
        throw new CoverageError(
          `Coverage report has more than ${COVERAGE_MAX_LINE_RECORDS} line records; refusing to guess a partial percentage.`,
        )
      }
      addLine(currentLines, number, hits)
    }
  }
  flush()

  if (!sawRecord) {
    throw new CoverageError('Unsupported coverage format: expected lcov (SF:/DA:/end_of_record) or Cobertura XML (<coverage>).')
  }
  const output: CoverageFileData[] = [...files.entries()].map(([file, lines]) => ({ file, lines }))
  const total = output.reduce((sum, file) => sum + file.lines.size, 0)
  if (total === 0) {
    throw new CoverageError('The lcov report has no DA line records; no coverage percentage can be computed.')
  }
  return { format: 'lcov', files: output, lineRecords: total, truncatedInput }
}

function parseCobertura(text: string, workspaceDir: string): ParsedCoverage {
  const files = new Map<string, Map<number, number>>()
  let inClass = false
  let inMethods = 0
  let currentPath: string | null = null
  let currentLines: Map<number, number> | null = null
  let sawCoverage = false
  let lineRecords = 0
  let rootTotal: number | undefined
  let rootCovered: number | undefined

  const finishClass = (): void => {
    if (currentPath && currentLines) {
      const existing = files.get(currentPath)
      if (existing) {
        for (const [line, hits] of currentLines) addLine(existing, line, hits)
      } else {
        if (files.size >= COVERAGE_MAX_FILES) {
          throw new CoverageError(`Coverage report lists more than ${COVERAGE_MAX_FILES} files; refusing to summarise a partial report.`)
        }
        files.set(currentPath, currentLines)
      }
    }
    currentPath = null
    currentLines = null
    inClass = false
    inMethods = 0
  }

  const tagRe = /<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(text)) !== null) {
    const closing = match[1] === '/'
    const name = match[2]!.toLowerCase()
    const attrsRaw = match[3] ?? ''
    const selfClosing = match[4] === '/'
    if (name === 'coverage' && !closing) {
      sawCoverage = true
      if (attrsRaw.trim()) {
        const attrs = parseAttributes(attrsRaw)
        const valid = Number.parseInt(attrs['lines-valid'] ?? '', 10)
        const covered = Number.parseInt(attrs['lines-covered'] ?? '', 10)
        if (Number.isInteger(valid) && valid >= 0 && Number.isInteger(covered) && covered >= 0) {
          rootTotal = valid
          rootCovered = covered
        }
      }
      continue
    }
    if (name === 'class') {
      if (closing) {
        finishClass()
      } else if (!selfClosing) {
        if (inClass) finishClass()
        const attrs = parseAttributes(attrsRaw)
        const filename = attrs['filename'] ?? ''
        if (filename) {
          inClass = true
          currentPath = normalizeReportPath(filename, workspaceDir)
          currentLines = new Map()
        }
      }
      continue
    }
    if (name === 'methods' && inClass && !selfClosing) {
      if (!closing) inMethods += 1
      else if (inMethods > 0) inMethods -= 1
      continue
    }
    if (name === 'line' && inClass && !inMethods && currentLines) {
      const attrs = parseAttributes(attrsRaw)
      const number = Number.parseInt(attrs['number'] ?? '', 10)
      const hits = Number.parseInt(attrs['hits'] ?? '', 10)
      if (!Number.isInteger(number) || number <= 0 || !Number.isFinite(hits) || hits < 0) continue
      lineRecords += 1
      if (lineRecords > COVERAGE_MAX_LINE_RECORDS) {
        throw new CoverageError(
          `Coverage report has more than ${COVERAGE_MAX_LINE_RECORDS} line records; refusing to guess a partial percentage.`,
        )
      }
      addLine(currentLines, number, hits)
    }
  }
  if (inClass) finishClass()

  if (!sawCoverage) {
    throw new CoverageError('Unsupported coverage format: expected lcov (SF:/DA:/end_of_record) or Cobertura XML (<coverage>).')
  }
  const output: CoverageFileData[] = [...files.entries()].map(([file, lines]) => ({ file, lines }))
  const lineCount = output.reduce((sum, file) => sum + file.lines.size, 0)
  if (lineCount === 0) {
    if (rootTotal !== undefined && rootCovered !== undefined && rootTotal > 0) {
      return {
        format: 'cobertura',
        files: output,
        rootSummary: { totalLines: rootTotal, coveredLines: Math.min(rootCovered, rootTotal) },
        lineRecords: 0,
        truncatedInput: false,
      }
    }
    throw new CoverageError('The Cobertura report has no line records or coverage summary; no coverage percentage can be computed.')
  }
  return { format: 'cobertura', files: output, lineRecords: lineCount, truncatedInput: false }
}

export function parseCoverageReport(text: string, workspaceDir: string): ParsedCoverage {
  const trimmed = text.trimStart()
  if (!trimmed) throw new CoverageError('Coverage report is empty; no coverage percentage can be computed.')
  if (/<\s*(?:coverage|packages|class)\b/i.test(trimmed) || /<\?xml\b/i.test(trimmed) || /^<!DOCTYPE/i.test(trimmed)) {
    if (/<\s*coverage\b/i.test(text)) return parseCobertura(text, workspaceDir)
    throw new CoverageError(
      'Unsupported coverage format: only lcov (SF:/DA:/end_of_record) and Cobertura XML (<coverage>) are parsed.',
    )
  }
  if (/(^|\r?\n)\s*SF:/.test(text)) return parseLcov(text, workspaceDir)
  throw new CoverageError(
    'Unsupported coverage format: only lcov (SF:/DA:/end_of_record) and Cobertura XML (<coverage>) are parsed; no percentage was guessed.',
  )
}

async function resolveCoveragePath(
  config: Config,
  requestedPath: string,
): Promise<string> {
  let lastError: unknown = null
  for (const root of [config.workspaceDir, config.sandboxDir]) {
    try {
      return await resolveInsideReal(root, requestedPath)
    } catch (error) {
      lastError = error
      if (!(error instanceof PathError)) throw error
    }
  }
  throw new CoverageError(
    lastError instanceof PathError
      ? 'Coverage path is outside the allowed workspace/sandbox roots (or uses a symbolic link); no file was read.'
      : 'Coverage path could not be resolved inside the workspace or sandbox.',
  )
}

export function buildCoverageSummary(
  parsed: ParsedCoverage,
  reportPath: string,
  bytes: number,
  changedByFile: Map<string, Set<number>>,
  gitAvailable: boolean,
  gitReason?: string,
): CoverageSummary {
  let totalLines = 0
  let coveredLines = 0
  const fileStats = parsed.files.map((file) => {
    let covered = 0
    for (const hits of file.lines.values()) if (hits > 0) covered += 1
    const total = file.lines.size
    totalLines += total
    coveredLines += covered
    return {
      file: file.file,
      totalLines: total,
      coveredLines: covered,
      uncoveredLines: total - covered,
      percentage: total > 0 ? round2((covered / total) * 100) : 0,
    }
  })
  if (parsed.files.length === 0 && parsed.rootSummary) {
    totalLines = parsed.rootSummary.totalLines
    coveredLines = parsed.rootSummary.coveredLines
  }
  const percentage = totalLines > 0 ? round2((coveredLines / totalLines) * 100) : null

  const topUncoveredFiles = [...fileStats]
    .filter((file) => file.uncoveredLines > 0)
    .sort((a, b) => b.uncoveredLines - a.uncoveredLines || a.file.localeCompare(b.file))
    .slice(0, COVERAGE_TOP_FILES)

  const coverageByPath = new Map<string, CoverageFileData>()
  for (const file of parsed.files) coverageByPath.set(file.file, file)
  const findCoverageFile = (changedPath: string): CoverageFileData | undefined => {
    const direct = coverageByPath.get(changedPath)
    if (direct) return direct
    for (const [covPath, data] of coverageByPath) {
      if (covPath.endsWith(`/${changedPath}`) || changedPath.endsWith(`/${covPath}`)) return data
    }
    return undefined
  }

  const changedFiles: UncoveredChangedFile[] = []
  const uncoveredLines: Array<{ file: string; line: number }> = []
  let totalChangedLines = 0
  let coveredChangedLines = 0
  let uncoveredChangedLines = 0
  let changedTruncated = false
  const sortedChanged = [...changedByFile.entries()].sort(([a], [b]) => a.localeCompare(b))
  for (const [file, lines] of sortedChanged) {
    if (lines.size === 0) continue
    const cov = findCoverageFile(file)
    let covered = 0
    for (const line of lines) {
      const hits = cov?.lines.get(line) ?? 0
      if (hits > 0) covered += 1
      else {
        if (uncoveredLines.length < COVERAGE_UNCOVERED_CHANGED_LINES) {
          uncoveredLines.push({ file, line })
        } else {
          changedTruncated = true
        }
      }
    }
    totalChangedLines += lines.size
    coveredChangedLines += covered
    uncoveredChangedLines += lines.size - covered
    if (changedFiles.length < COVERAGE_CHANGED_FILES) {
      changedFiles.push({
        file,
        changedLines: lines.size,
        coveredChangedLines: covered,
        uncoveredChangedLines: lines.size - covered,
        inCoverageReport: Boolean(cov),
      })
    } else {
      changedTruncated = true
    }
  }
  if (sortedChanged.length > COVERAGE_CHANGED_FILES) changedTruncated = true

  return {
    readOnly: true,
    writes: false,
    network: false,
    format: parsed.format,
    path: reportPath,
    bytes,
    totalLines,
    coveredLines,
    percentage,
    files: parsed.files.length,
    topUncoveredFiles,
    changed: gitAvailable
      ? {
          available: true,
          totalChangedLines,
          coveredChangedLines,
          uncoveredChangedLines,
          percentage:
            totalChangedLines > 0 ? round2((coveredChangedLines / totalChangedLines) * 100) : null,
          files: changedFiles,
          uncoveredLines,
          truncated: changedTruncated,
        }
      : {
          available: false,
          ...(gitReason ? { reason: gitReason } : {}),
          totalChangedLines: 0,
          coveredChangedLines: 0,
          uncoveredChangedLines: 0,
          percentage: null,
          files: [],
          uncoveredLines: [],
          truncated: false,
        },
    limits: {
      maxBytes: COVERAGE_MAX_BYTES,
      maxFiles: COVERAGE_MAX_FILES,
      maxLineRecords: COVERAGE_MAX_LINE_RECORDS,
      topUncoveredFiles: COVERAGE_TOP_FILES,
      changedFiles: COVERAGE_CHANGED_FILES,
      uncoveredChangedLines: COVERAGE_UNCOVERED_CHANGED_LINES,
    },
    lineRecords: parsed.lineRecords,
  }
}

export async function summarizeCoverageReport(options: {
  config: Config
  git?: Pick<GitService, 'diff'>
  path: string
}): Promise<CoverageSummary> {
  const resolvedPath = await resolveCoveragePath(options.config, options.path)
  let info
  try {
    info = await lstat(resolvedPath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT') {
      throw new CoverageError(`Coverage report "${options.path}" was not found inside the workspace or sandbox.`)
    }
    throw new CoverageError(`Coverage report could not be inspected (${code ?? 'unknown error'}).`)
  }
  if (!info.isFile()) {
    throw new CoverageError(`Coverage path "${options.path}" is not a regular file.`)
  }
  if (info.size > COVERAGE_MAX_BYTES) {
    throw new CoverageError(`Coverage report is larger than ${COVERAGE_MAX_BYTES} bytes and was not parsed.`)
  }
  const text = await readFile(resolvedPath, 'utf8')
  const parsed = parseCoverageReport(text, options.config.workspaceDir)

  let changedByFile = new Map<string, Set<number>>()
  let gitAvailable = false
  let gitReason: string | undefined
  if (options.git) {
    try {
      const diffParts: string[] = []
      const unstaged = await options.git.diff({ fullDiff: true })
      if (unstaged.isRepo) {
        gitAvailable = true
        diffParts.push(unstaged.diff)
      }
      const staged = await options.git.diff({ fullDiff: true, staged: true })
      if (staged.isRepo) {
        gitAvailable = true
        diffParts.push(staged.diff)
      }
      if (gitAvailable) {
        for (const part of diffParts) {
          for (const change of parseUnifiedDiff(part)) {
            if (change.status === 'deleted') continue
            const path = normalizeReportPath(change.path, options.config.workspaceDir)
            const existing = changedByFile.get(path) ?? new Set<number>()
            for (const line of change.changedLines) existing.add(line)
            changedByFile.set(path, existing)
          }
        }
      } else {
        gitReason = 'workspace is not a git repository'
      }
    } catch (error) {
      gitReason = `git diff unavailable: ${error instanceof Error ? error.message : 'unknown error'}`
    }
  } else {
    gitReason = 'git service unavailable'
  }

  const summary = buildCoverageSummary(
    parsed,
    options.path,
    info.size,
    changedByFile,
    gitAvailable,
    gitReason,
  )
  if (parsed.truncatedInput) {
    summary.changed.truncated = true
  }
  return summary
}

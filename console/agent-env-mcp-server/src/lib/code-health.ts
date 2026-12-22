/**
 * R465 / T190: static code-health hints for TypeScript, JavaScript and Python.
 *
 * Everything is a bounded text analysis on top of the existing code-intel
 * parser. There is no language server, type inference, runtime execution or
 * automatic edit; every finding is a static hint and can be a false positive in
 * dynamic code.
 */
import {
  analyzeSourceContent,
  CODE_INTEL_MAX_FILE_BYTES,
  collectCodeSourceFiles,
  importedTargets,
  readCodeFile,
  stripCodeExtension,
  type CodeDefinition,
  type SourceFileAnalysis,
} from './code-intel.js'
type CodeLanguage = 'typescript' | 'javascript' | 'python'

export type CodeHealthAction = 'dead_code' | 'duplication' | 'cycles' | 'complexity'

export const CODE_HEALTH_ACTIONS: CodeHealthAction[] = ['dead_code', 'duplication', 'cycles', 'complexity']
export const CODE_HEALTH_MAX_FILES = 500
export const CODE_HEALTH_MAX_TOTAL_BYTES = 4 * 1024 * 1024
export const CODE_HEALTH_MAX_FINDINGS = 200
export const CODE_HEALTH_DEFAULT_MAX_FINDINGS = 50
export const CODE_HEALTH_COMPLEXITY_THRESHOLD = 8
const INTERNAL_FINDING_CAP = 1_000

export interface CodeHealthRelatedLocation {
  file: string
  line: number
  symbol: string | null
}

export interface CodeHealthFinding {
  rule: CodeHealthAction
  kind: string
  severity: 'low' | 'medium' | 'high'
  file: string
  line: number
  endLine: number | null
  symbol: string | null
  metric: number | null
  message: string
  related: CodeHealthRelatedLocation[]
  hintOnly: true
}

export interface CodeHealthData {
  action: CodeHealthAction
  filesScanned: number
  linesScanned: number
  bytesScanned: number
  changedSince: string | null
  changedFilesCount: number
  complexityThreshold: number | null
  findings: CodeHealthFinding[]
  truncated: boolean
  warnings: string[]
}

interface LoadedFile {
  rel: string
  language: CodeLanguage
  raw: string
  rawLines: string[]
  analysis: SourceFileAnalysis
}

function isTestPath(rel: string): boolean {
  const lower = rel.toLowerCase()
  const base = lower.split('/').pop() ?? lower
  return (
    /\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(base) ||
    base.startsWith('test_') ||
    base.endsWith('_test.py') ||
    /(^|\/)(__tests__|tests?|spec)\//.test(lower)
  )
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeCode(lines: string[]): string {
  return lines
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function fileStem(rel: string): string {
  const base = (rel.split('/').pop() ?? rel).toLowerCase()
  return stripCodeExtension(base).replace(/\.(test|spec)$/, '')
}

function exportedNames(file: LoadedFile): Set<string> {
  const names = new Set<string>()
  for (const line of file.rawLines) {
    const declaration = /^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/.exec(line)
    if (declaration) names.add(declaration[1]!)
    const list = /^\s*export\s*\{([^}]*)\}/.exec(line)
    if (list) {
      for (const part of list[1]!.split(',')) {
        const cleaned = part.trim().replace(/^type\s+/, '')
        const original = cleaned.split(/\s+as\s+/)[0]!.trim()
        if (/^[A-Za-z_$][\w$]*$/.test(original)) names.add(original)
      }
    }
    const defaultName = /^\s*export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/.exec(line)
    if (defaultName) names.add(defaultName[1]!)
  }
  return names
}

function isExportedDefinition(file: LoadedFile, def: CodeDefinition, names: Set<string>): boolean {
  if (def.container !== null) return false
  if (file.language === 'python') return !def.name.startsWith('_')
  if (names.has(def.name)) return true
  const line = file.rawLines[def.line - 1] ?? ''
  return /^\s*export\s+/.test(line)
}

function resolveImportTarget(
  target: string,
  byNoExt: Map<string, string>,
  files: LoadedFile[],
): string | null {
  const raw = target.replace(/^\.\//, '').replace(/\\/g, '/').replace(/\/+$/, '')
  if (!raw) return null
  const candidates = [raw, raw.replace(/\/index$/, ''), raw.replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py)$/i, '')]
  for (const candidate of candidates) {
    if (byNoExt.has(candidate)) return byNoExt.get(candidate)!
  }
  for (const file of files) {
    const noExt = stripCodeExtension(file.rel)
    if (candidates.some((candidate) => noExt === candidate || noExt.endsWith(`/${candidate}`) || candidate.endsWith(`/${noExt}`))) {
      return file.rel
    }
  }
  return null
}

function buildImportGraph(files: LoadedFile[]): {
  edges: Map<string, Set<string>>
  incoming: Map<string, Set<string>>
  importLines: Map<string, Map<string, number>>
} {
  const byNoExt = new Map<string, string>()
  for (const file of files) byNoExt.set(stripCodeExtension(file.rel), file.rel)
  const edges = new Map<string, Set<string>>()
  const incoming = new Map<string, Set<string>>()
  const importLines = new Map<string, Map<string, number>>()
  for (const file of files) {
    edges.set(file.rel, new Set())
    incoming.set(file.rel, new Set())
    importLines.set(file.rel, new Map())
  }
  for (const file of files) {
    const targets = importedTargets(file.raw, file.rel, file.language)
    for (const target of targets) {
      const resolved = resolveImportTarget(target, byNoExt, files)
      if (!resolved) continue
      edges.get(file.rel)!.add(resolved)
      incoming.get(resolved)!.add(file.rel)
      const lines = importLines.get(file.rel)!
      if (!lines.has(resolved)) {
        const needle = target.split('/').pop() ?? target
        const at = file.rawLines.findIndex((line) => line.includes(needle))
        lines.set(resolved, at >= 0 ? at + 1 : 1)
      }
    }
  }
  return { edges, incoming, importLines }
}

function tarjanCycles(files: LoadedFile[], edges: Map<string, Set<string>>): string[][] {
  let nextIndex = 0
  const indices = new Map<string, number>()
  const low = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const cycles: string[][] = []

  const strongConnect = (node: string): void => {
    indices.set(node, nextIndex)
    low.set(node, nextIndex)
    nextIndex += 1
    stack.push(node)
    onStack.add(node)
    for (const target of [...(edges.get(node) ?? [])].sort()) {
      if (!files.some((file) => file.rel === target)) continue
      if (!indices.has(target)) {
        strongConnect(target)
        low.set(node, Math.min(low.get(node)!, low.get(target)!))
      } else if (onStack.has(target)) {
        low.set(node, Math.min(low.get(node)!, indices.get(target)!))
      }
    }
    if (low.get(node) === indices.get(node)) {
      const component: string[] = []
      while (stack.length > 0) {
        const item = stack.pop()!
        onStack.delete(item)
        component.push(item)
        if (item === node) break
      }
      component.sort()
      if (component.length > 1 || (component.length === 1 && (edges.get(component[0]!)?.has(component[0]!) ?? false))) {
        cycles.push(component)
      }
    }
  }

  for (const file of files) {
    if (!indices.has(file.rel)) strongConnect(file.rel)
  }
  return cycles
}

function findDeadCode(files: LoadedFile[], graph: ReturnType<typeof buildImportGraph>): CodeHealthFinding[] {
  const findings: CodeHealthFinding[] = []
  const references = new Map<string, Array<{ file: string; line: number }>>()
  for (const file of files) {
    for (let i = 0; i < file.analysis.lines.length; i += 1) {
      const line = file.analysis.lines[i]!
      for (const match of line.matchAll(/[A-Za-z_$][\w$]*/g)) {
        const name = match[0]!
        const list = references.get(name) ?? []
        list.push({ file: file.rel, line: i + 1 })
        references.set(name, list)
      }
    }
  }
  const entryNames = new Set(['index', 'main', 'app', 'server', 'cli', 'setup', 'conftest', '__init__', 'init'])
  for (const file of files) {
    if (isTestPath(file.rel)) continue
    const names = exportedNames(file)
    for (const def of file.analysis.defs) {
      if (!isExportedDefinition(file, def, names)) continue
      const occurrences = references.get(def.name) ?? []
      const external = occurrences.filter((item) => !(item.file === def.file && item.line === def.line))
      if (external.length === 0) {
        findings.push({
          rule: 'dead_code',
          kind: 'dead_export',
          severity: 'low',
          file: def.file,
          line: def.line,
          endLine: def.endLine,
          symbol: def.name,
          metric: null,
          message: `Exported ${def.kind} "${def.name}" has no reference in scanned files; static hint only (external or dynamic consumers may use it).`,
          related: [],
          hintOnly: true,
        })
      }
    }
    const incoming = [...(graph.incoming.get(file.rel) ?? [])].filter((source) => source !== file.rel)
    if (incoming.length === 0 && !entryNames.has(fileStem(file.rel)) && file.analysis.defs.length > 0) {
      findings.push({
        rule: 'dead_code',
        kind: 'dead_file',
        severity: 'low',
        file: file.rel,
        line: 1,
        endLine: null,
        symbol: null,
        metric: null,
        message: `No scanned file imports "${file.rel}"; static hint only (entry points and dynamic imports may use it).`,
        related: [],
        hintOnly: true,
      })
    }
  }
  return findings
}

function findCycles(files: LoadedFile[], graph: ReturnType<typeof buildImportGraph>): CodeHealthFinding[] {
  return tarjanCycles(files, graph.edges).map((component) => {
    const first = component[0]!
    const line = graph.importLines.get(first)?.get(component[1] ?? first) ?? 1
    const chain = component.length > 1 ? `${component.join(' -> ')} -> ${first}` : `${first} -> ${first}`
    return {
      rule: 'cycles',
      kind: component.length > 1 ? 'import_cycle' : 'self_import',
      severity: 'medium',
      file: first,
      line,
      endLine: null,
      symbol: null,
      metric: component.length,
      message: `Import cycle (${component.length} file(s)): ${chain}; static hint only.`,
      related: component.map((file) => ({ file, line: 1, symbol: null })),
      hintOnly: true,
    }
  })
}

function normalizedMetric(def: CodeDefinition, files: LoadedFile[]): number | null {
  const file = files.find((item) => item.rel === def.file)
  if (!file) return null
  return normalizeCode(file.analysis.lines.slice(def.line - 1, def.endLine)).length
}

function findDuplication(files: LoadedFile[]): CodeHealthFinding[] {
  const findings: CodeHealthFinding[] = []
  const functionGroups = new Map<string, CodeDefinition[]>()
  for (const file of files) {
    for (const def of file.analysis.defs) {
      if (def.kind !== 'function' && def.kind !== 'method') continue
      if (def.endLine < def.line) continue
      const body = file.analysis.lines.slice(def.line - 1, def.endLine)
      const normalized = normalizeCode(body).replace(new RegExp(`\\b${escapeRegExp(def.name)}\\b`, 'gi'), 'fn')
      if (normalized.length < 20) continue
      const key = normalized
      const list = functionGroups.get(key) ?? []
      list.push(def)
      functionGroups.set(key, list)
    }
  }
  for (const group of functionGroups.values()) {
    if (group.length < 2) continue
    const [first, ...rest] = group
    for (const duplicate of rest) {
      findings.push({
        rule: 'duplication',
        kind: 'duplicate_function',
        severity: 'low',
        file: duplicate.file,
        line: duplicate.line,
        endLine: duplicate.endLine,
        symbol: duplicate.name,
        metric: normalizedMetric(duplicate, files),
        message: `Function "${duplicate.name}" has the same normalized body as "${first!.name}" at ${first!.file}:${first!.line}; static duplication hint only.`,
        related: [{ file: first!.file, line: first!.line, symbol: first!.name }],
        hintOnly: true,
      })
    }
  }

  const windowSize = 4
  const windows = new Map<string, { file: string; line: number }>()
  for (const file of files) {
    const nonEmpty = file.analysis.lines
      .map((line, index) => ({ line: normalizeCode([line]), number: index + 1 }))
      .filter((entry) => entry.line.length > 0 && !/^[\s{}()[\];,.:]+$/.test(entry.line))
    for (let i = 0; i + windowSize <= nonEmpty.length; i += 1) {
      const slice = nonEmpty.slice(i, i + windowSize)
      const key = slice.map((entry) => entry.line).join('\n')
      if (key.length < 48) continue
      const earlier = windows.get(key)
      if (!earlier) {
        windows.set(key, { file: file.rel, line: slice[0]!.number })
        continue
      }
      if (earlier.file === file.rel && earlier.line === slice[0]!.number) continue
      if (findings.some((item) => item.rule === 'duplication' && item.file === file.rel && item.line === slice[0]!.number)) continue
      findings.push({
        rule: 'duplication',
        kind: 'duplicate_block',
        severity: 'low',
        file: file.rel,
        line: slice[0]!.number,
        endLine: slice[slice.length - 1]!.number,
        symbol: null,
        metric: windowSize,
        message: `Block of ${windowSize} normalized lines repeats a block at ${earlier.file}:${earlier.line}; static duplication hint only.`,
        related: [{ file: earlier.file, line: earlier.line, symbol: null }],
        hintOnly: true,
      })
    }
  }
  return findings
}

function cyclomaticComplexity(file: LoadedFile, def: CodeDefinition): number {
  const body = file.analysis.lines.slice(def.line - 1, def.endLine)
  let complexity = 1
  const counts = file.language === 'python'
    ? /\b(?:if|elif|for|while|except|and|or|match|case)\b/g
    : /\b(?:if|for|while|case|catch)\b|&&|\|\||\?(?![\s.]*:?)/g
  for (const line of body) {
    complexity += [...line.matchAll(counts)].length
  }
  return complexity
}

function findComplexity(files: LoadedFile[]): CodeHealthFinding[] {
  const findings: CodeHealthFinding[] = []
  for (const file of files) {
    for (const def of file.analysis.defs) {
      if (def.kind !== 'function' && def.kind !== 'method') continue
      const complexity = cyclomaticComplexity(file, def)
      if (complexity < CODE_HEALTH_COMPLEXITY_THRESHOLD) continue
      findings.push({
        rule: 'complexity',
        kind: 'complexity_hotspot',
        severity: complexity >= 15 ? 'high' : 'medium',
        file: def.file,
        line: def.line,
        endLine: def.endLine,
        symbol: def.name,
        metric: complexity,
        message: `Function "${def.name}" has static cyclomatic complexity ${complexity} (threshold ${CODE_HEALTH_COMPLEXITY_THRESHOLD}); static hint only.`,
        related: [],
        hintOnly: true,
      })
    }
  }
  return findings
}

export async function analyzeCodeHealth(
  workspaceDir: string,
  options: { action: CodeHealthAction; changedFiles?: Set<string> | null; maxFindings: number },
): Promise<CodeHealthData> {
  const scan = await collectCodeSourceFiles(workspaceDir, '.', { language: 'auto', tool: 'code_health' })
  const warnings = [...scan.warnings]
  let truncated = scan.entriesTruncated
  const files: LoadedFile[] = []
  let bytesScanned = 0
  const limited = scan.files.slice(0, CODE_HEALTH_MAX_FILES)
  if (scan.files.length > CODE_HEALTH_MAX_FILES) {
    truncated = true
    warnings.push(`Stopped at ${CODE_HEALTH_MAX_FILES} files; more files may exist.`)
  }
  for (const file of limited) {
    if (bytesScanned >= CODE_HEALTH_MAX_TOTAL_BYTES) {
      truncated = true
      warnings.push(`Stopped at ${CODE_HEALTH_MAX_TOTAL_BYTES} total bytes; more files may exist.`)
      break
    }
    const fileWarnings: string[] = []
    const raw = await readCodeFile(file, fileWarnings)
    for (const warning of fileWarnings) {
      if (!warnings.includes(warning)) warnings.push(warning)
    }
    if (raw === null) continue
    const size = Buffer.byteLength(raw, 'utf8')
    if (size > CODE_INTEL_MAX_FILE_BYTES) continue
    bytesScanned += size
    if (bytesScanned > CODE_HEALTH_MAX_TOTAL_BYTES) {
      truncated = true
      warnings.push(`Stopped at ${CODE_HEALTH_MAX_TOTAL_BYTES} total bytes; more files may exist.`)
      break
    }
    const analysis = analyzeSourceContent(file.rel, raw, file.language)
    files.push({ rel: file.rel, language: file.language, raw, rawLines: raw.split(/\r?\n/), analysis })
  }

  const graphNeeded = options.action === 'dead_code' || options.action === 'cycles'
  const graph = graphNeeded ? buildImportGraph(files) : null
  let allFindings: CodeHealthFinding[]
  if (options.action === 'dead_code') allFindings = findDeadCode(files, graph!)
  else if (options.action === 'cycles') allFindings = findCycles(files, graph!)
  else if (options.action === 'duplication') allFindings = findDuplication(files)
  else allFindings = findComplexity(files)

  if (allFindings.length > INTERNAL_FINDING_CAP) {
    truncated = true
    warnings.push(`Finding list capped at ${INTERNAL_FINDING_CAP} during analysis.`)
    allFindings = allFindings.slice(0, INTERNAL_FINDING_CAP)
  }
  if (options.changedFiles) {
    allFindings = allFindings.filter(
      (finding) =>
        options.changedFiles!.has(finding.file) || finding.related.some((related) => options.changedFiles!.has(related.file)),
    )
  }
  allFindings.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.rule.localeCompare(b.rule) ||
      (a.symbol ?? '').localeCompare(b.symbol ?? '') ||
      a.kind.localeCompare(b.kind),
  )
  if (allFindings.length > options.maxFindings) truncated = true
  const findings = allFindings.slice(0, options.maxFindings)
  const linesScanned = files.reduce((sum, file) => sum + file.rawLines.length, 0)
  return {
    action: options.action,
    filesScanned: files.length,
    linesScanned,
    bytesScanned,
    changedSince: null,
    changedFilesCount: options.changedFiles?.size ?? 0,
    complexityThreshold: options.action === 'complexity' ? CODE_HEALTH_COMPLEXITY_THRESHOLD : null,
    findings,
    truncated,
    warnings,
  }
}

/**
 * R472: reference trace and ranked dependency impact hints.
 *
 * Everything here is bounded static text analysis over TypeScript, JavaScript
 * and Python files. It never imports or executes project code, never writes
 * workspace files and never runs a build. Regex and token rules are
 * heuristics: dynamic imports, string-built paths, path aliases and type
 * inference are out of scope and are stated in every result.
 */
import { readFile, stat } from 'node:fs/promises'
import { dirname, posix, relative } from 'node:path'

import {
  analyzeSourceContent,
  CODE_INTEL_MAX_FILES,
  CODE_INTEL_MAX_FILE_BYTES,
  collectCodeSourceFiles,
  enclosingDefinitionForLine,
  type CodeDefinition,
  type SourceFileAnalysis,
} from './code-intel.js'
import { extractDefinition, languageForExtension, type SymbolKind, type SymbolLanguage } from './symbol-search.js'
import { resolveInsideReal, toPosix } from './fsx.js'

export const SYMBOL_TRACE_DEFAULT_MAX_RESULTS = 100
export const SYMBOL_TRACE_MAX_RESULTS = 200
export const CODE_IMPACT_DEFAULT_MAX_RESULTS = 50
export const CODE_IMPACT_MAX_RESULTS = 200
export const CODE_IMPACT_ARTIFACT_THRESHOLD = 18_000
export const REFERENCE_MAX_TOTAL_BYTES = 16 * 1024 * 1024
const INTERNAL_HIT_STORAGE_CAP = 5_000
const MAX_TEXT_CHARS = 240
const MAX_EVIDENCE_PER_HIT = 4
const CODE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']

export type ReferenceKind = 'definition' | 'reference' | 'import' | 'export'
export type ImpactReason = 'direct_import' | 're_export' | 'call_site' | 'type_only_use'
export type Confidence = 'high' | 'medium' | 'low'
export type SourceLanguage = 'typescript' | 'javascript' | 'python'

export interface SymbolTraceHit {
  name: string
  file: string
  line: number
  column: number
  kind: ReferenceKind
  symbolKind: SymbolKind | null
  language: SourceLanguage
  text: string
  confidence: Confidence
  lowConfidence: boolean
}

export interface SymbolTraceData {
  filesScanned: number
  bytesScanned: number
  found: boolean
  counts: {
    definitions: number
    references: number
    imports: number
    exports: number
    total: number
    returned: number
  }
  matches: SymbolTraceHit[]
  partial: boolean
  warnings: string[]
  unsupported: { fileCount: number; languages: string[] }
}

export interface SymbolTraceOptions {
  symbol: string
  path: string
  scope: 'workspace' | 'sandbox'
  language: 'auto' | SourceLanguage
  maxResults: number
}

export interface ImpactTarget {
  file: string
  symbol: string | null
  line: number
  endLine: number
  kind: string
  exported: boolean
}

export interface ImpactDependentSymbol {
  name: string
  line: number
  kind: string
  exported: boolean
}

export interface ImpactEvidence {
  file: string
  line: number
  text: string
}

export interface ImpactHit {
  rank: number
  file: string
  reason: ImpactReason
  reasonText: string
  targetFiles: string[]
  targetSymbols: string[]
  dependentSymbols: ImpactDependentSymbol[]
  exportedSymbols: string[]
  confidence: Confidence
  lowConfidence: boolean
  score: number
  evidence: ImpactEvidence[]
}

export interface ImpactChangedFile {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  changedLines: number[]
}

export interface CodeImpactData {
  symbol: string | null
  file: string | null
  mode: 'symbol' | 'file' | 'working_tree'
  changedLines: number[]
  changedLinesSource: 'input' | 'working_tree' | 'symbol_definition' | 'none'
  isRepo: boolean
  changedFiles: ImpactChangedFile[]
  targets: ImpactTarget[]
  filesScanned: number
  bytesScanned: number
  hits: ImpactHit[]
  affectedFiles: string[]
  affectedSymbols: Array<{
    name: string
    file: string
    line: number
    kind: string
    exported: boolean
    reason: ImpactReason
    confidence: Confidence
    lowConfidence: boolean
  }>
  counts: {
    targets: number
    hits: number
    returnedHits: number
    affectedFiles: number
    affectedSymbols: number
  }
  partial: boolean
  warnings: string[]
}

export interface CodeImpactOptions {
  symbol?: string
  file?: string
  changedLines?: number[]
  scope: 'workspace' | 'sandbox'
  maxResults: number
  changes?: ImpactChangedFile[]
  workingTreeChecked?: boolean
}

export const SYMBOL_TRACE_NOTE =
  'Read-only static name scan of TypeScript, JavaScript and Python files, capped at 512 KiB per file and ignored paths. It reports definitions, imports, exports and references with a short source line. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package exports, type inference, runtime values or generated code, and a hit is a hint, not proof. Low-confidence hits are marked lowConfidence.'

export const CODE_IMPACT_NOTE =
  'Read-only static dependency hints for TypeScript, JavaScript and Python files using bounded regex and token rules. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package re-exports outside the workspace, type inference, runtime values, generated code or deleted/untracked files beyond the working-tree diff. A lower rank is stronger, but every hit is a hint, not certainty; verify before editing or deleting.'

export const CODE_IMPACT_RANKING_MODEL = {
  version: 'r472-impact-v1',
  reasonWeights: {
    re_export: 55,
    direct_import: 50,
    call_site: 40,
    type_only_use: 30,
  } as Record<ImpactReason, number>,
  confidenceMultipliers: { high: 1, medium: 0.7, low: 0.4 } as Record<Confidence, number>,
  scoreRule: 'reasonWeight * confidenceMultiplier, rounded to 2 decimals; no time, random or filesystem-order input',
  reasonOrder: ['re_export', 'direct_import', 'call_site', 'type_only_use'] as ImpactReason[],
  tieBreaker:
    'score descending, reason order (re_export, direct_import, call_site, type_only_use), file path codepoint ascending, target file and target symbol ascending, first evidence line ascending',
  reasons: {
    direct_import: 'Dependent file has a resolved import of the target symbol or target file.',
    re_export: 'Dependent file re-exports the target symbol or target file with an export-from statement.',
    call_site: 'Call or runtime use of the target symbol name was found without a resolved import; low confidence.',
    type_only_use: 'Symbol appears in a type-only import or type position; runtime impact is uncertain.',
  } as Record<ImpactReason, string>,
  cannotSee: [
    'dynamic imports and require calls with computed paths',
    'string-built module paths',
    'tsconfig path aliases and package export maps',
    'type inference, runtime values and monkey-patching',
    'generated code and files skipped by size, ignore or symlink rules',
  ],
}

const COVERAGE_READS =
  'TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.'

export function impactCoverage(): { reads: string; cannotSee: string[] } {
  return { reads: COVERAGE_READS, cannotSee: [...CODE_IMPACT_RANKING_MODEL.cannotSee] }
}

const KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'class', 'interface', 'type', 'enum',
  'namespace', 'const', 'let', 'var', 'new', 'typeof', 'await', 'async', 'import', 'export', 'from',
  'default', 'extends', 'implements', 'throws', 'else', 'do', 'try', 'finally', 'throw', 'super', 'this',
  'true', 'false', 'null', 'undefined', 'constructor', 'get', 'set', 'static', 'public', 'private',
  'protected', 'readonly', 'abstract', 'override', 'declare', 'def', 'elif', 'except', 'with', 'lambda',
  'yield', 'pass', 'break', 'continue', 'raise', 'global', 'nonlocal', 'assert', 'del', 'and', 'or', 'not',
  'in', 'is', 'None', 'True', 'False', 'self', 'cls', 'require', 'as',
])

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Mask comments and strings while preserving character offsets. */
function sanitizeLines(content: string, language: SymbolLanguage): string[] {
  const rawLines = content.split(/\r?\n/)
  const resultLines: string[] = []
  let inBlock = false
  let quote: string | null = null
  let triple = false

  for (const line of rawLines) {
    let result = ''
    let index = 0
    while (index < line.length) {
      if (inBlock) {
        if (line[index] === '*' && line[index + 1] === '/') {
          inBlock = false
          result += '  '
          index += 2
        } else {
          result += ' '
          index += 1
        }
        continue
      }
      if (quote) {
        if (triple) {
          if (line.startsWith(quote.repeat(3), index)) {
            quote = null
            triple = false
            result += '   '
            index += 3
          } else {
            result += ' '
            index += 1
          }
        } else if (line[index] === '\\') {
          result += index + 1 < line.length ? '  ' : ' '
          index += 2
        } else if (line[index] === quote) {
          quote = null
          result += ' '
          index += 1
        } else {
          result += ' '
          index += 1
        }
        continue
      }
      const ch = line[index]!
      const next = line[index + 1]
      if (language === 'python') {
        if (ch === '#') {
          result += ' '.repeat(line.length - index)
          index = line.length
          break
        }
        if (ch === "'" || ch === '"') {
          triple = line.startsWith(ch.repeat(3), index)
          quote = ch
          const width = triple ? 3 : 1
          result += ' '.repeat(width)
          index += width
          continue
        }
        result += ch
        index += 1
        continue
      }
      if (ch === '/' && next === '/') {
        result += ' '.repeat(line.length - index)
        break
      }
      if (ch === '/' && next === '*') {
        inBlock = true
        result += '  '
        index += 2
        continue
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        quote = ch
        result += ' '
        index += 1
        continue
      }
      result += ch
      index += 1
    }
    if (quote && !triple && quote !== '`') quote = null
    resultLines.push(result)
  }
  return resultLines
}

interface LoadedSourceFile {
  rel: string
  language: SymbolLanguage
  raw: string
  lines: string[]
  sanitized: string[]
  analysis?: SourceFileAnalysis
}

interface LoadedScan {
  files: LoadedSourceFile[]
  unsupported: { fileCount: number; languages: string[] }
  warnings: string[]
  bytesScanned: number
  partial: boolean
}

async function loadSourceScan(
  rootDir: string,
  targetPath: string,
  language: 'auto' | SymbolLanguage,
  tool: string,
  analyze: boolean,
): Promise<LoadedScan> {
  const scan = await collectCodeSourceFiles(rootDir, targetPath, { language, tool })
  const warnings = [...scan.warnings]
  let partial = scan.entriesTruncated
  let bytesScanned = 0
  const files: LoadedSourceFile[] = []
  const sorted = scan.files.slice().sort((a, b) => compareText(a.rel, b.rel))
  if (sorted.length > CODE_INTEL_MAX_FILES) {
    partial = true
    warnings.push(`Source scan stopped at ${CODE_INTEL_MAX_FILES} files; more files may exist.`)
  }
  for (const file of sorted.slice(0, CODE_INTEL_MAX_FILES)) {
    const info = await stat(file.abs).catch(() => null)
    if (!info || !info.isFile()) continue
    if (info.size > CODE_INTEL_MAX_FILE_BYTES) {
      warnings.push(`Skipped ${file.rel}: file is larger than ${CODE_INTEL_MAX_FILE_BYTES} bytes.`)
      partial = true
      continue
    }
    if (bytesScanned + info.size > REFERENCE_MAX_TOTAL_BYTES) {
      warnings.push(`Stopped at ${REFERENCE_MAX_TOTAL_BYTES} total bytes; more files may exist.`)
      partial = true
      break
    }
    const raw = await readFile(file.abs, 'utf8').catch(() => null)
    if (raw === null || raw.includes('\0')) continue
    bytesScanned += Buffer.byteLength(raw, 'utf8')
    const lines = raw.split(/\r?\n/)
    const sanitized = sanitizeLines(raw, file.language)
    const loaded: LoadedSourceFile = {
      rel: toPosix(file.rel),
      language: file.language,
      raw,
      lines,
      sanitized,
    }
    if (analyze) loaded.analysis = analyzeSourceContent(loaded.rel, raw, file.language)
    files.push(loaded)
  }
  return {
    files,
    unsupported: { fileCount: scan.unsupportedFileCount, languages: scan.unsupportedLanguages },
    warnings,
    bytesScanned,
    partial,
  }
}

function lineStartsImport(language: SymbolLanguage, line: string): boolean {
  if (language === 'python') return /^\s*from\s+[.\w]+\s+import\b/.test(line) || /^\s*import\s+[.\w]/.test(line)
  return /^\s*import\b/.test(line) || (/^\s*(?:const|let|var)\s+/.test(line) && /\brequire\s*\(/.test(line) && /^\s*(?:const|let|var)\s+\{/.test(line))
}

function lineExportsQuery(language: SymbolLanguage, line: string, query: string): boolean {
  if (language === 'python') return false
  const list = /^\s*export\s+(?:type\s+)?\{([^}]*)\}/.exec(line)
  if (list) {
    const names = list[1]!.split(',').map((part) =>
      part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).map((item) => item.trim()),
    )
    if (names.some((pair) => pair.includes(query))) return true
  }
  const def = /^\s*export\s+default\s+(?:async\s+)?(?:function|class)?\s*([A-Za-z_$][\w$]*)/.exec(line)
  if (def?.[1] === query && !/^\s*export\s+default\s+(?:async\s+)?(?:function|class)\b/.test(line)) return true
  if (new RegExp(`^\\s*(?:module\\.)?exports\\.${escapeRegExp(query)}\\b`).test(line)) return true
  const assigned = /^\s*(?:module\.)?exports\s*=\s*\{([^}]*)\}/.exec(line)
  if (assigned && new RegExp(`\\b${escapeRegExp(query)}\\b`).test(assigned[1]!)) return true
  return false
}

function importClauseHasQuery(language: SymbolLanguage, line: string, query: string): boolean {
  if (!lineStartsImport(language, line)) return false
  if (language === 'python') {
    const from = /^\s*from\s+[.\w]+\s+import\s+(.+)$/.exec(line)
    if (from) {
      const names = from[1]!.split(',').map((part) => part.trim().split(/\s+as\s+/).map((item) => item.trim()))
      return names.some((pair) => pair.includes(query))
    }
    const imported = /^\s*import\s+(.+)$/.exec(line)
    if (imported) {
      const names = imported[1]!.split(',').map((part) => part.trim().split(/\s+as\s+/).map((item) => item.trim().split('.').pop() ?? ''))
      return names.some((pair) => pair.includes(query))
    }
    return false
  }
  if (/^\s*import\b/.test(line)) {
    const fromMatch = /\bfrom\b/.exec(line)
    const fromAt = fromMatch ? fromMatch.index : -1
    const clause = line.slice(line.indexOf('import') + 'import'.length, fromAt >= 0 ? fromAt : line.length)
    return new RegExp(`(?<![\\w$])${escapeRegExp(query)}(?![\\w$])`).test(clause)
  }
  const requireDestructure = /\{([^}]*)\}\s*=\s*require\s*\(/.exec(line)
  if (requireDestructure) {
    const names = requireDestructure[1]!.split(',').map((part) => part.trim().split(':').map((item) => item.trim()))
    return names.some((pair) => pair.includes(query))
  }
  return false
}

function referenceConfidence(sanitizedLine: string, index: number, query: string): Confidence {
  const before = sanitizedLine.slice(0, index)
  const after = sanitizedLine.slice(index + query.length)
  if (/^\s*:/.test(after) && !/^\s*::/.test(after)) return 'low'
  if (/^\s*\(/.test(after)) return 'high'
  if (/\.\s*$/.test(before) || /\?\.\s*$/.test(before)) return 'high'
  if (/\b(?:new|extends|implements|instanceof|typeof)\s+$/.test(before)) return 'high'
  return 'medium'
}

function multilineStatementKinds(
  sanitizedLines: string[],
  language: SymbolLanguage,
  query: string,
): Map<number, 'import' | 'export'> {
  const kinds = new Map<number, 'import' | 'export'>()
  if (language === 'python') return kinds
  for (let index = 0; index < sanitizedLines.length; index += 1) {
    const line = sanitizedLines[index] ?? ''
    const trimmed = line.trim()
    if (!trimmed) continue
    const startsImport = /^\s*import\b/.test(line) && !/\bfrom\b/.test(line) && !/^\s*import\s+[^A-Za-z_$*{]/.test(line)
    const startsReExport = /^\s*export\s+(?:type\s+)?\{/.test(line) && !/\}/.test(line)
    if (!startsImport && !startsReExport) continue
    let statement = line
    let consumedTo = index
    for (let look = index + 1; look < Math.min(sanitizedLines.length, index + 25); look += 1) {
      const next = sanitizedLines[look] ?? ''
      statement += ` ${next}`
      consumedTo = look
      if (/\bfrom\b/.test(statement) || /;/.test(next)) break
    }
    if (consumedTo === index) continue
    if (startsImport && importClauseHasQuery(language, statement, query)) {
      for (let mark = index; mark <= consumedTo; mark += 1) kinds.set(mark + 1, 'import')
      index = consumedTo
    } else if (startsReExport && lineExportsQuery(language, statement, query)) {
      for (let mark = index; mark <= consumedTo; mark += 1) kinds.set(mark + 1, 'export')
      index = consumedTo
    }
  }
  return kinds
}

export async function traceSymbolReferences(
  rootDir: string,
  options: SymbolTraceOptions,
): Promise<SymbolTraceData> {
  const scan = await loadSourceScan(rootDir, options.path, options.language, 'symbol_trace', false)
  const query = options.symbol.trim()
  const tokenPattern = /[A-Za-z_$][\w$]*/g
  const warnings = [...scan.warnings]
  const allHits: SymbolTraceHit[] = []
  let stored = 0
  let partial = scan.partial
  const counts = { definitions: 0, references: 0, imports: 0, exports: 0, total: 0, returned: 0 }

  for (const file of scan.files) {
    const multilineKinds = multilineStatementKinds(file.sanitized, file.language, query)
    for (let index = 0; index < file.lines.length; index += 1) {
      const rawLine = file.lines[index]!
      if (!rawLine.trim()) continue
      const sanitizedLine = file.sanitized[index] ?? ''
      if (!sanitizedLine.includes(query)) continue
      const definition = extractDefinition(sanitizedLine, file.language)
      const definitionIndex = definition && definition.name === query ? definition.index : -1
      const mappedKind = multilineKinds.get(index + 1)
      const importLine = mappedKind === 'import' || importClauseHasQuery(file.language, sanitizedLine, query)
      const exportLine = mappedKind === 'export' || lineExportsQuery(file.language, sanitizedLine, query)
      const tokens: Array<{ value: string; index: number }> = []
      for (const match of sanitizedLine.matchAll(tokenPattern)) {
        if (match[0] === query) tokens.push({ value: match[0], index: match.index ?? 0 })
      }
      if (tokens.length === 0) continue
      const localPartialBefore = partial
      let lineMatched = false
      for (const token of tokens) {
        let kind: ReferenceKind = 'reference'
        let symbolKind: SymbolKind | null = null
        let confidence: Confidence
        if (token.index === definitionIndex && definition) {
          kind = 'definition'
          symbolKind = definition.symbolKind
          confidence = 'high'
        } else if (importLine) {
          kind = 'import'
          confidence = 'high'
        } else if (exportLine) {
          kind = 'export'
          confidence = 'high'
        } else {
          confidence = referenceConfidence(sanitizedLine, token.index, query)
        }
        counts[kind === 'definition' ? 'definitions' : kind === 'reference' ? 'references' : kind === 'import' ? 'imports' : 'exports'] += 1
        counts.total += 1
        if (stored < INTERNAL_HIT_STORAGE_CAP) {
          allHits.push({
            name: query,
            file: file.rel,
            line: index + 1,
            column: token.index + 1,
            kind,
            symbolKind,
            language: file.language as SourceLanguage,
            text: rawLine.trim().slice(0, MAX_TEXT_CHARS),
            confidence,
            lowConfidence: confidence === 'low',
          })
          stored += 1
        } else {
          partial = true
        }
        lineMatched = true
      }
      if (lineMatched && localPartialBefore !== partial) break
    }
  }

  allHits.sort(
    (a, b) =>
      compareText(a.file, b.file) ||
      a.line - b.line ||
      a.column - b.column ||
      compareText(a.kind, b.kind),
  )
  if (counts.total > options.maxResults) partial = true
  const matches = allHits.slice(0, options.maxResults)
  counts.returned = matches.length
  if (counts.total > options.maxResults) {
    warnings.push(`Result capped at maxResults=${options.maxResults}; partial contains the first matches only.`)
  }
  if (scan.partial && !warnings.some((warning) => warning.includes('Skipped') || warning.includes('Stopped'))) {
    warnings.push('Source scan was partial; more files or matches may exist outside the bounds.')
  }
  return {
    filesScanned: scan.files.length,
    bytesScanned: scan.bytesScanned,
    found: counts.total > 0,
    counts,
    matches,
    partial,
    warnings: [...new Set(warnings)],
    unsupported: scan.unsupported,
  }
}

interface ParsedName {
  imported: string
  local: string
  typeOnly: boolean
}

interface ModuleBinding {
  specifier: string
  line: number
  kind: 'import' | 're_export'
  typeOnly: boolean
  names: ParsedName[]
  namespace: string | null
  defaultLocal: string | null
  starReExport: boolean
}

function parseNamedList(clause: string, inheritedTypeOnly: boolean): ParsedName[] {
  const names: ParsedName[] = []
  for (const raw of clause.split(',')) {
    let entry = raw.trim()
    if (!entry) continue
    let typeOnly = inheritedTypeOnly
    if (/^type\s+/.test(entry)) {
      typeOnly = true
      entry = entry.replace(/^type\s+/, '').trim()
    }
    const match = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(entry)
    if (!match) continue
    names.push({ imported: match[1]!, local: match[2] ?? match[1]!, typeOnly })
  }
  return names
}

function parseModuleBindings(file: LoadedSourceFile): ModuleBinding[] {
  const bindings: ModuleBinding[] = []
  let inBlockComment = false
  for (let index = 0; index < file.lines.length; index += 1) {
    const raw = file.lines[index]!
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (file.language !== 'python') {
      if (inBlockComment) {
        if (trimmed.includes('*/')) inBlockComment = false
        continue
      }
      if (trimmed.startsWith('/*')) {
        if (!trimmed.includes('*/')) inBlockComment = true
        continue
      }
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) continue
    const line = index + 1
    let statement = raw
    if (file.language !== 'python') {
      const startsMultilineImport =
        /^\s*import\b/.test(raw) && !/\bfrom\s*['"]/.test(raw) && !/^\s*import\s*['"]/.test(raw)
      const startsMultilineReExport =
        /^\s*export\s+(?:type\s+)?\{/.test(raw) && !/\}\s*from\s*['"]/.test(raw)
      if (startsMultilineImport || startsMultilineReExport) {
        let consumedTo = index
        for (let look = index + 1; look < Math.min(file.lines.length, index + 25); look += 1) {
          const next = file.lines[look]!.trim()
          if (!next) continue
          statement += ` ${next}`
          consumedTo = look
          if (/\bfrom\s*['"]/.test(statement) || /;\s*$/.test(next)) break
          if (startsMultilineReExport && /\}\s*$/.test(next)) continue
        }
        statement = statement.replace(/\s+/g, ' ')
        if (consumedTo > index) index = consumedTo
      }
    }
    if (file.language === 'python') {
      const from = /^\s*from\s+([.\w]+)\s+import\s+(.+)$/.exec(raw)
      if (from) {
        const clause = from[2]!.replace(/\s+#.*$/, '').trim()
        if (clause === '*') {
          bindings.push({ specifier: from[1]!, line, kind: 'import', typeOnly: false, names: [], namespace: null, defaultLocal: null, starReExport: false })
        } else {
          const names = parseNamedList(clause.replace(/\s+as\s+/g, ' as '), false)
          if (names.length > 0) {
            bindings.push({ specifier: from[1]!, line, kind: 'import', typeOnly: false, names, namespace: null, defaultLocal: null, starReExport: false })
          }
        }
        continue
      }
      const imported = /^\s*import\s+([.\w]+)(?:\s+as\s+([.\w]+))?/.exec(raw)
      if (imported) {
        const local = imported[2] ?? imported[1]!.split('.').pop() ?? imported[1]!
        bindings.push({
          specifier: imported[1]!,
          line,
          kind: 'import',
          typeOnly: false,
          names: [{ imported: imported[1]!, local, typeOnly: false }],
          namespace: local,
          defaultLocal: null,
          starReExport: false,
        })
      }
      continue
    }
    const sideEffect = /^\s*import\s+['"]([^'"]+)['"]/.exec(statement)
    if (sideEffect) {
      bindings.push({ specifier: sideEffect[1]!, line, kind: 'import', typeOnly: false, names: [], namespace: null, defaultLocal: null, starReExport: false })
      continue
    }
    const imported = /^\s*import\s+(type\s+)?(.+?)\s+from\s+['"]([^'"]+)['"]/.exec(statement)
    if (imported) {
      const inheritedTypeOnly = Boolean(imported[1])
      let clause = imported[2]!.trim()
      let namespace: string | null = null
      let defaultLocal: string | null = null
      const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause)
      if (ns) {
        namespace = ns[1]!
        clause = clause.replace(ns[0], '').replace(/^[\s,]+|[\s,]+$/g, '')
      }
      const named = /\{([^}]*)\}/.exec(clause)
      let names: ParsedName[] = []
      if (named) {
        names = parseNamedList(named[1]!, inheritedTypeOnly)
        clause = clause.replace(named[0], '').replace(/^[\s,]+|[\s,]+$/g, '')
      }
      if (clause) {
        const def = /^([A-Za-z_$][\w$]*)/.exec(clause)
        if (def && def[1] !== 'type') defaultLocal = def[1]!
      }
      bindings.push({
        specifier: imported[3]!,
        line,
        kind: 'import',
        typeOnly: inheritedTypeOnly || (names.length > 0 && names.every((entry) => entry.typeOnly)),
        names,
        namespace,
        defaultLocal,
        starReExport: false,
      })
      continue
    }
    const reExport = /^\s*export\s+(type\s+)?(\{[^}]*\}|\*(?:\s+as\s+[A-Za-z_$][\w$]*)?)\s+from\s+['"]([^'"]+)['"]/.exec(statement)
    if (reExport) {
      const inheritedTypeOnly = Boolean(reExport[1])
      const target = reExport[2]!.trim()
      const starReExport = target.startsWith('*')
      const names = starReExport ? [] : parseNamedList(target.slice(1, -1), inheritedTypeOnly)
      bindings.push({
        specifier: reExport[3]!,
        line,
        kind: 're_export',
        typeOnly: inheritedTypeOnly || (names.length > 0 && names.every((entry) => entry.typeOnly)),
        names,
        namespace: null,
        defaultLocal: null,
        starReExport,
      })
      continue
    }
    const requireLine = /^\s*(?:const|let|var)\s+(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/.exec(statement)
    if (requireLine) {
      const left = requireLine[1]!.trim()
      if (left.startsWith('{')) {
        const names = parseNamedList(left.slice(1, -1), false)
        if (names.length > 0) {
          bindings.push({ specifier: requireLine[2]!, line, kind: 'import', typeOnly: false, names, namespace: null, defaultLocal: null, starReExport: false })
        }
      } else {
        bindings.push({
          specifier: requireLine[2]!,
          line,
          kind: 'import',
          typeOnly: false,
          names: [],
          namespace: left,
          defaultLocal: left,
          starReExport: false,
        })
      }
    }
  }
  return bindings
}

function exportedNamesForFile(file: LoadedSourceFile): Set<string> {
  const names = new Set<string>()
  for (const line of file.lines) {
    if (file.language === 'python') continue
    const declaration = /^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|interface|type|enum|namespace|module)\s+([A-Za-z_$][\w$]*)/.exec(line)
    if (declaration) names.add(declaration[1]!)
    const list = /^\s*export\s+(?:type\s+)?\{([^}]*)\}/.exec(line)
    if (list) {
      for (const raw of list[1]!.split(',')) {
        const entry = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/)
        if (entry[0] && /^[A-Za-z_$][\w$]*$/.test(entry[0])) names.add(entry[0])
        if (entry[1] && /^[A-Za-z_$][\w$]*$/.test(entry[1])) names.add(entry[1])
      }
    }
    const defaultName = /^\s*export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/.exec(line)
    if (defaultName) names.add(defaultName[1]!)
  }
  return names
}

function isExportedDefinition(file: LoadedSourceFile, def: CodeDefinition, exportedNames: Set<string>): boolean {
  if (def.container !== null) return false
  if (file.language === 'python') return !def.name.startsWith('_')
  if (exportedNames.has(def.name)) return true
  return /^\s*export\s+/.test(file.lines[def.line - 1] ?? '')
}

function normalizePosixPath(raw: string): string {
  const normalized = posix.normalize(raw.replace(/\\/g, '/'))
  return normalized === '.' ? '' : normalized.replace(/^\.\//, '').replace(/\/$/, '')
}

function extensionCandidates(base: string): string[] {
  const out: string[] = []
  const add = (value: string): void => {
    if (value && !out.includes(value)) out.push(value)
  }
  if (base) add(base)
  const swap = /\.(js|jsx|mjs|cjs)$/i.exec(base)
  if (swap) {
    for (const ext of ['.ts', '.tsx', '.mts', '.cts']) add(base.slice(0, -swap[0].length) + ext)
  }
  for (const ext of CODE_EXTENSIONS) add(`${base}${ext}`)
  for (const ext of CODE_EXTENSIONS) add(`${base}/index${ext}`)
  return out
}

function resolveSpecifier(
  importer: string,
  specifier: string,
  language: SymbolLanguage,
  known: Set<string>,
): string | null {
  const spec = specifier.trim()
  if (!spec) return null
  if (language === 'python') {
    if (spec.startsWith('.')) {
      const dots = /^\.+/.exec(spec)![0].length
      const rest = spec.slice(dots).replace(/\./g, '/')
      let baseDirectory = normalizePosixPath(dirname(importer) === '.' ? '' : dirname(importer))
      for (let up = 1; up < dots; up += 1) {
        baseDirectory = normalizePosixPath(posix.join(baseDirectory, '..'))
        if (baseDirectory.startsWith('..')) return null
      }
      const base = normalizePosixPath(posix.join(baseDirectory, rest))
      if (base.startsWith('..')) return null
      const candidates = [base ? `${base}.py` : '', base ? `${base}/__init__.py` : '__init__.py']
      for (const candidate of candidates) if (candidate && known.has(candidate)) return candidate
      return null
    }
    const path = spec.replace(/\./g, '/')
    const direct = [`${path}.py`, `${path}/__init__.py`]
    for (const candidate of direct) if (known.has(candidate)) return candidate
    const suffixMatches = [...known].filter(
      (file) => file === `${path}.py` || file.endsWith(`/${path}.py`) || file === `${path}/__init__.py` || file.endsWith(`/${path}/__init__.py`),
    ).sort(compareText)
    return suffixMatches.length === 1 ? suffixMatches[0]! : null
  }
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null
  const base = spec.startsWith('/')
    ? normalizePosixPath(spec.slice(1))
    : normalizePosixPath(posix.join(dirname(importer) === '.' ? '' : dirname(importer), spec))
  if (!base || base.startsWith('..')) return null
  for (const candidate of extensionCandidates(base)) {
    if (known.has(candidate)) return candidate
  }
  return null
}

function isTypeContext(sanitizedLine: string, index: number, nameLength: number): boolean {
  const before = sanitizedLine.slice(0, index)
  const after = sanitizedLine.slice(index + nameLength)
  if (/^\s*\(/.test(after)) return false
  if (/^\s*:/.test(after)) return true
  if (/:\s*$/.test(before)) return true
  if (/\b(?:type|interface|implements|extends|keyof|typeof|as)\s+$/.test(before)) return true
  if (/<\s*$/.test(before) && /^\s*[>,)]/.test(after)) return true
  if (/^\s*\[/.test(after)) return true
  return false
}

function targetKey(target: ImpactTarget): string {
  return `${target.file}:${target.symbol === null ? '*' : target.symbol}:${target.line}`
}

function targetSymbolsMap(targets: ImpactTarget[]): Map<string, Set<string> | null> {
  const map = new Map<string, Set<string> | null>()
  for (const target of targets) {
    if (target.symbol === null) {
      map.set(target.file, null)
      continue
    }
    const existing = map.get(target.file)
    if (existing === null) continue
    if (!existing) map.set(target.file, new Set([target.symbol]))
    else existing.add(target.symbol)
  }
  return map
}

interface RawCandidate {
  file: string
  reason: ImpactReason
  confidence: Confidence
  targetFile: string
  targetSymbols: Set<string>
  evidenceLines: Set<number>
  pseudoDependents: Map<string, ImpactDependentSymbol>
}

interface ProvisionalChange {
  path: string
  oldPath: string | null
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  lines: number[]
}

function mergeChanges(changes: ImpactChangedFile[]): ProvisionalChange[] {
  const map = new Map<string, ProvisionalChange>()
  for (const change of changes) {
    const path = normalizePosixPath(change.path)
    if (!path || path.startsWith('..')) continue
    const existing = map.get(path)
    if (existing) {
      existing.lines = [...new Set([...existing.lines, ...change.changedLines])].sort((a, b) => a - b)
      if (existing.status !== change.status) {
        if (change.status === 'added') existing.status = 'added'
        else if (existing.status === 'added') continue
        else if (change.status === 'deleted') existing.status = 'deleted'
        else if (existing.status === 'modified') existing.status = 'modified'
      }
    } else {
      map.set(path, {
        path,
        oldPath: null,
        status: change.status,
        lines: [...new Set(change.changedLines.filter((line) => Number.isInteger(line) && line > 0))].sort((a, b) => a - b),
      })
    }
  }
  return [...map.values()].sort((a, b) => compareText(a.path, b.path))
}

export function mergeImpactChanges(changes: ImpactChangedFile[]): ImpactChangedFile[] {
  return mergeChanges(changes).map((change) => ({ path: change.path, status: change.status, changedLines: change.lines }))
}

export async function analyzeCodeImpact(
  rootDir: string,
  options: CodeImpactOptions,
): Promise<CodeImpactData> {
  const warnings: string[] = []
  const symbol = options.symbol?.trim() || null
  const fileArg = options.file?.trim() || null
  const mode: CodeImpactData['mode'] = symbol ? 'symbol' : fileArg ? 'file' : 'working_tree'
  const scan = await loadSourceScan(rootDir, '.', 'auto', 'code_impact', true)
  warnings.push(...scan.warnings)
  const files = scan.files
  const byRel = new Map(files.map((file) => [file.rel, file]))
  const allExported = new Map(files.map((file) => [file.rel, exportedNamesForFile(file)]))
  const targetMap = new Map<string, Set<string> | null>()
  const targets: ImpactTarget[] = []
  const addTarget = (file: string, symbolName: string | null, line: number, endLine: number, kind: string, exported: boolean): void => {
    const exists = targets.some(
      (target) => target.file === file && target.symbol === symbolName && target.line === line && target.endLine === endLine,
    )
    if (!exists) targets.push({ file, symbol: symbolName, line, endLine, kind, exported })
  }
  let effectiveChangedLines: number[] = []
  let changedLinesSource: CodeImpactData['changedLinesSource'] = 'none'
  const changes = mergeChanges(options.changes ?? [])
  const changedFiles: ImpactChangedFile[] = changes.map((change) => ({
    path: change.path,
    status: change.status,
    changedLines: change.lines,
  }))

  if (symbol && fileArg) {
    throw new Error('INVALID_INPUT: pass either symbol or file, not both.')
  }

  if (symbol) {
    const matches: Array<{ file: LoadedSourceFile; def: CodeDefinition }> = []
    for (const file of files) {
      for (const def of file.analysis?.defs ?? []) {
        if (def.name === symbol) matches.push({ file, def })
      }
    }
    if (matches.length === 0) {
      warnings.push(`No definition of symbol "${symbol}" was found in ${files.length} scanned source file(s).`)
    }
    const inputLines = options.changedLines?.filter((line) => Number.isInteger(line) && line > 0)
    if (inputLines && inputLines.length > 0) {
      effectiveChangedLines = [...new Set(inputLines)].sort((a, b) => a - b)
      changedLinesSource = 'input'
      const overlapping = matches.filter(({ def }) =>
        effectiveChangedLines.some((line) => line >= def.line && line <= def.endLine),
      )
      if (overlapping.length > 0) {
        for (const { file, def } of overlapping) {
          addTarget(file.rel, def.name, def.line, def.endLine, def.kind, isExportedDefinition(file, def, allExported.get(file.rel)!))
        }
      } else {
        warnings.push(`changedLines did not overlap a definition of "${symbol}"; used the symbol definition(s).`)
        for (const { file, def } of matches) {
          addTarget(file.rel, def.name, def.line, def.endLine, def.kind, isExportedDefinition(file, def, allExported.get(file.rel)!))
        }
      }
    } else {
      for (const { file, def } of matches) {
        addTarget(file.rel, def.name, def.line, def.endLine, def.kind, isExportedDefinition(file, def, allExported.get(file.rel)!))
      }
      changedLinesSource = 'symbol_definition'
      effectiveChangedLines = [...new Set(matches.flatMap(({ def }) => [def.line, def.endLine]))].sort((a, b) => a - b)
    }
    const distinctFiles = [...new Set(matches.map(({ file }) => file.rel))]
    if (distinctFiles.length > 1) {
      warnings.push(`Symbol "${symbol}" is defined in ${distinctFiles.length} files; all definitions are included, so verify which one changed.`)
    }
  } else if (fileArg) {
    const resolved = await resolveInsideReal(rootDir, fileArg)
    const info = await stat(resolved).catch(() => null)
    if (!info || !info.isFile()) {
      throw new Error(`INVALID_INPUT: file "${fileArg}" is not a regular file inside the allowed root.`)
    }
    const rel = toPosix(relative(rootDir, resolved))
    const normalizedRel = normalizePosixPath(rel)
    let file = byRel.get(normalizedRel)
    if (!file) {
      const lang = languageForExtension(normalizedRel.slice(normalizedRel.lastIndexOf('.')))
      if (!lang) {
        warnings.push(`File "${normalizedRel}" is not a supported TypeScript, JavaScript or Python source file.`)
      } else if (info.size > CODE_INTEL_MAX_FILE_BYTES) {
        warnings.push(`Skipped ${normalizedRel}: file is larger than ${CODE_INTEL_MAX_FILE_BYTES} bytes.`)
      } else {
        const raw = await readFile(resolved, 'utf8').catch(() => null)
        if (raw !== null && !raw.includes('\0')) {
          const lines = raw.split(/\r?\n/)
          file = {
            rel: normalizedRel,
            language: lang,
            raw,
            lines,
            sanitized: sanitizeLines(raw, lang),
            analysis: analyzeSourceContent(normalizedRel, raw, lang),
          }
          files.push(file)
          byRel.set(normalizedRel, file)
          allExported.set(normalizedRel, exportedNamesForFile(file))
        }
      }
    }
    if (file) {
      let lines = options.changedLines?.filter((line) => Number.isInteger(line) && line > 0)
      if (lines && lines.length > 0) {
        effectiveChangedLines = [...new Set(lines)].sort((a, b) => a - b)
        changedLinesSource = 'input'
      } else {
        const diffChange = changes.find((change) => change.path === normalizedRel)
        if (diffChange && diffChange.lines.length > 0) {
          effectiveChangedLines = diffChange.lines
          changedLinesSource = 'working_tree'
        } else {
          changedLinesSource = 'none'
          if (!options.workingTreeChecked) warnings.push('No Git repository was found, so the default working-tree changed lines are unavailable for this file.')
          else if (options.workingTreeChecked) warnings.push(`No working-tree changed lines were found for "${normalizedRel}" and no changedLines were passed.`)
        }
      }
      if (effectiveChangedLines.length > 0) {
        const defs = file.analysis?.defs ?? []
        const overlapping = defs.filter((def) =>
          effectiveChangedLines.some((line) => line >= def.line && line <= def.endLine),
        )
        if (overlapping.length > 0) {
          for (const def of overlapping) {
            addTarget(file.rel, def.name, def.line, def.endLine, def.kind, isExportedDefinition(file, def, allExported.get(file.rel)!))
          }
        } else {
          const minLine = effectiveChangedLines[0]!
          const maxLine = effectiveChangedLines[effectiveChangedLines.length - 1]!
          addTarget(file.rel, null, minLine, maxLine, 'module', true)
        }
      }
    }
  } else {
    const workingChanges = changes
    if (workingChanges.length === 0) {
      changedLinesSource = options.workingTreeChecked ? 'working_tree' : 'none'
      if (!options.workingTreeChecked) warnings.push('The workspace is not a Git repository, so no working-tree changes can be read.')
      else warnings.push('No working-tree changes were found; pass symbol, file with changedLines, or change a tracked file.')
    } else {
      changedLinesSource = 'working_tree'
      effectiveChangedLines = [...new Set(workingChanges.flatMap((change) => change.lines))].sort((a, b) => a - b)
      for (const change of workingChanges) {
        const file = byRel.get(change.path)
        if (!file) {
          if (change.status === 'deleted') addTarget(change.path, null, 1, 1, 'module', true)
          else if (!languageForExtension(change.path.slice(change.path.lastIndexOf('.')))) {
            warnings.push(`Changed file "${change.path}" is outside TypeScript, JavaScript and Python; skipped.`)
          } else {
            warnings.push(`Changed file "${change.path}" was not found in the scanned source set; skipped.`)
          }
          continue
        }
        const defs = file.analysis?.defs ?? []
        const lines = change.lines.length > 0 ? change.lines : [1]
        const overlapping = defs.filter((def) => lines.some((line) => line >= def.line && line <= def.endLine))
        if (overlapping.length > 0) {
          for (const def of overlapping) {
            addTarget(file.rel, def.name, def.line, def.endLine, def.kind, isExportedDefinition(file, def, allExported.get(file.rel)!))
          }
        } else {
          addTarget(file.rel, null, lines[0]!, lines[lines.length - 1]!, 'module', true)
        }
      }
    }
  }

  targets.sort(
    (a, b) =>
      compareText(a.file, b.file) ||
      a.line - b.line ||
      compareText(a.symbol ?? '', b.symbol ?? '') ||
      compareText(a.kind, b.kind),
  )
  for (const [file, symbols] of targetSymbolsMap(targets)) targetMap.set(file, symbols)
  if (targets.length === 0) {
    const partial = scan.partial
    return {
      symbol,
      file: fileArg,
      mode,
      changedLines: effectiveChangedLines,
      changedLinesSource,
      isRepo: options.workingTreeChecked === true,
      changedFiles,
      targets: [],
      filesScanned: files.length,
      bytesScanned: scan.bytesScanned,
      hits: [],
      affectedFiles: [],
      affectedSymbols: [],
      counts: { targets: 0, hits: 0, returnedHits: 0, affectedFiles: 0, affectedSymbols: 0 },
      partial,
      warnings: [...new Set(warnings)],
    }
  }

  const targetFiles = new Set(targets.map((target) => target.file))
  const targetGlobalSymbols = new Set(targets.filter((target) => target.symbol !== null).map((target) => target.symbol!))
  const known = new Set<string>([...files.map((file) => file.rel), ...targetFiles])
  const candidates = new Map<string, RawCandidate>()
  const candidateKey = (file: string, reason: ImpactReason, targetFile: string): string => `${file}|${reason}|${targetFile}`
  const addCandidate = (
    file: string,
    reason: ImpactReason,
    confidence: Confidence,
    targetFile: string,
    targetSymbols: string[],
    evidenceLine: number,
    pseudo?: ImpactDependentSymbol,
  ): RawCandidate => {
    const key = candidateKey(file, reason, targetFile)
    let candidate = candidates.get(key)
    if (!candidate) {
      candidate = {
        file,
        reason,
        confidence,
        targetFile,
        targetSymbols: new Set(),
        evidenceLines: new Set(),
        pseudoDependents: new Map(),
      }
      candidates.set(key, candidate)
    }
    const confidenceRank: Record<Confidence, number> = { high: 0, medium: 1, low: 2 }
    if (confidenceRank[confidence] < confidenceRank[candidate.confidence]) candidate.confidence = confidence
    for (const symbolName of targetSymbols) candidate.targetSymbols.add(symbolName)
    candidate.evidenceLines.add(evidenceLine)
    if (pseudo) candidate.pseudoDependents.set(`${pseudo.line}:${pseudo.name}`, pseudo)
    return candidate
  }
  const exportedDependentsForLines = (
    file: LoadedSourceFile,
    lines: Iterable<number>,
    pseudo?: Map<string, ImpactDependentSymbol>,
  ): Map<string, ImpactDependentSymbol> => {
    const found = new Map<string, ImpactDependentSymbol>()
    for (const line of lines) {
      const defs = file.analysis?.defs ?? []
      const def = enclosingDefinitionForLine(defs, file.rel, line)
      if (def) {
        found.set(`${line}:${def.name}`, {
          name: def.name,
          line: def.line,
          kind: def.kind,
          exported: isExportedDefinition(file, def, allExported.get(file.rel)!),
        })
      }
    }
    if (pseudo) {
      for (const item of pseudo.values()) found.set(`${item.line}:${item.name}`, item)
    }
    return found
  }
  const scanLocalUsage = (
    file: LoadedSourceFile,
    localNames: string[],
    skipLines: Set<number>,
  ): number[] => {
    const lines: number[] = []
    if (localNames.length === 0) return lines
    const pattern = new RegExp(`(?<![\\w$])(${localNames.map(escapeRegExp).join('|')})(?![\\w$])`)
    for (let index = 0; index < file.sanitized.length; index += 1) {
      const lineNumber = index + 1
      if (skipLines.has(lineNumber)) continue
      const sanitizedLine = file.sanitized[index] ?? ''
      if (!sanitizedLine.trim()) continue
      if (/^\s*(?:import|export)\b/.test(sanitizedLine) && /\bfrom\s*['"]/.test(file.lines[index] ?? '')) continue
      if (pattern.test(sanitizedLine)) lines.push(lineNumber)
    }
    return lines
  }

  for (const file of files) {
    if (targetFiles.has(file.rel)) continue
    const bindings = parseModuleBindings(file)
    const coveredTargets = new Set<string>()
    const bindingLineSet = new Set<number>(bindings.map((binding) => binding.line))
    for (const binding of bindings) {
      const resolved = resolveSpecifier(file.rel, binding.specifier, file.language, known)
      if (!resolved || !targetMap.has(resolved)) continue
      const targetSymbols = targetMap.get(resolved)
      const targetIsFileLevel = targetSymbols === null
      const allTargetSymbols = targetIsFileLevel ? [...targetGlobalSymbols] : [...(targetSymbols ?? [])]
      if (binding.kind === 're_export') {
        const matched = binding.starReExport
          ? allTargetSymbols
          : binding.names.filter((entry) => targetIsFileLevel || targetSymbols!.has(entry.imported)).map((entry) => entry.imported)
        if (matched.length === 0 && !targetIsFileLevel && !binding.starReExport) continue
        for (const symbolName of matched) coveredTargets.add(`${resolved}:${symbolName}`)
        const reexportNames = binding.starReExport ? [] : binding.names.map((entry) => entry.local)
        for (const name of reexportNames) {
          if (!targetIsFileLevel && !targetSymbols!.has(binding.names.find((entry) => entry.local === name)?.imported ?? '')) continue
          addCandidate(file.rel, 're_export', 'high', resolved, matched, binding.line, {
            name,
            line: binding.line,
            kind: 'module',
            exported: true,
          })
        }
        if (reexportNames.length === 0) {
          addCandidate(file.rel, 're_export', 'high', resolved, matched, binding.line)
        }
        continue
      }
      const typeOnlyImport = binding.typeOnly || (binding.names.length > 0 && binding.names.every((entry) => entry.typeOnly))
      if (typeOnlyImport) {
        const matchedNamed = binding.names
          .filter((entry) => targetIsFileLevel || targetSymbols!.has(entry.imported))
          .flatMap((entry) => (targetIsFileLevel ? [entry.imported] : [entry.imported]))
        const matched = matchedNamed.length > 0 ? matchedNamed : targetIsFileLevel ? allTargetSymbols : []
        if (matched.length === 0 && !binding.namespace && !binding.defaultLocal) continue
        const localNames = binding.names.map((entry) => entry.local)
        if (binding.defaultLocal) localNames.push(binding.defaultLocal)
        if (binding.namespace) localNames.push(binding.namespace)
        const usageLines = scanLocalUsage(file, localNames, bindingLineSet)
        const evidenceLines = [binding.line, ...usageLines.slice(0, MAX_EVIDENCE_PER_HIT - 1)]
        for (const symbolName of matched) coveredTargets.add(`${resolved}:${symbolName}`)
        const typeCandidate = addCandidate(file.rel, 'type_only_use', 'high', resolved, matched, binding.line)
        for (const line of evidenceLines) typeCandidate.evidenceLines.add(line)
        continue
      }
      const named = binding.names.filter((entry) => targetIsFileLevel || targetSymbols!.has(entry.imported))
      const matchedNamed = named.flatMap((entry) => (targetIsFileLevel ? [entry.imported] : [entry.imported]))
      const localNames = named.map((entry) => entry.local)
      if (binding.defaultLocal) localNames.push(binding.defaultLocal)
      if (binding.namespace) localNames.push(binding.namespace)
      if (matchedNamed.length === 0 && !targetIsFileLevel) {
        if (binding.namespace) {
          const namespacedMatches: string[] = []
          const nsPattern = new RegExp(`\\b${escapeRegExp(binding.namespace)}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, 'g')
          for (let index = 0; index < file.sanitized.length; index += 1) {
            const line = file.sanitized[index] ?? ''
            for (const match of line.matchAll(nsPattern)) {
              const member = match[1]!
              if (!targetSymbols!.has(member)) continue
              namespacedMatches.push(member)
              coveredTargets.add(`${resolved}:${member}`)
              addCandidate(file.rel, 'direct_import', 'medium', resolved, [member], index + 1)
            }
          }
          if (namespacedMatches.length > 0) continue
        }
        continue
      }
      const matched = matchedNamed.length > 0 ? matchedNamed : allTargetSymbols
      for (const symbolName of matched) coveredTargets.add(`${resolved}:${symbolName}`)
      const directConfidence: Confidence = targetIsFileLevel ? 'high' : 'high'
      const candidate = addCandidate(file.rel, 'direct_import', directConfidence, resolved, matched, binding.line)
      const usageLines = scanLocalUsage(file, localNames, bindingLineSet)
      for (const line of usageLines.slice(0, MAX_EVIDENCE_PER_HIT - 1)) candidate.evidenceLines.add(line)
    }

    // Fallback: calls or type uses of a target symbol name without a resolved import.
    if (targetGlobalSymbols.size > 0) {
      for (let index = 0; index < file.sanitized.length; index += 1) {
        const lineNumber = index + 1
        if (bindingLineSet.has(lineNumber)) continue
        const sanitizedLine = file.sanitized[index] ?? ''
        if (!sanitizedLine.trim()) continue
        for (const symbolName of targetGlobalSymbols) {
          const pattern = new RegExp(`(?<![\\w$])${escapeRegExp(symbolName)}(?![\\w$])`, 'g')
          for (const match of sanitizedLine.matchAll(pattern)) {
            const tokenIndex = match.index ?? 0
            let covered = false
            for (const targetFile of targetFiles) {
              if (coveredTargets.has(`${targetFile}:${symbolName}`)) {
                covered = true
                break
              }
            }
            if (covered) continue
            const before = sanitizedLine.slice(0, tokenIndex)
            const after = sanitizedLine.slice(tokenIndex + symbolName.length)
            const isCall = /^\s*\(/.test(after) || /\bnew\s+$/.test(before) || /\.\s*$/.test(before)
            const typeOnly = !isCall && isTypeContext(sanitizedLine, tokenIndex, symbolName.length)
            if (!isCall && !typeOnly) continue
            let targetFile: string | null = null
            for (const target of targets) {
              if (target.symbol === symbolName) {
                targetFile = target.file
                break
              }
            }
            if (!targetFile) continue
            const reason: ImpactReason = typeOnly ? 'type_only_use' : 'call_site'
            addCandidate(file.rel, reason, 'low', targetFile, [symbolName], lineNumber)
          }
        }
      }
    }
  }

  const rawHits: Array<Omit<ImpactHit, 'rank'>> = []
  for (const candidate of candidates.values()) {
    const file = byRel.get(candidate.file)
    if (!file) continue
    const evidence: ImpactEvidence[] = []
    const lines = [...candidate.evidenceLines].sort((a, b) => a - b).slice(0, MAX_EVIDENCE_PER_HIT)
    for (const line of lines) {
      evidence.push({ file: file.rel, line, text: (file.lines[line - 1] ?? '').trim().slice(0, MAX_TEXT_CHARS) })
    }
    const dependentsMap = exportedDependentsForLines(file, lines, candidate.pseudoDependents)
    const dependentSymbols = [...dependentsMap.values()].sort(
      (a, b) => a.line - b.line || compareText(a.name, b.name) || compareText(a.kind, b.kind),
    )
    const exportedSymbols = [...new Set(dependentSymbols.filter((dep) => dep.exported).map((dep) => dep.name))].sort(compareText)
    const targetSymbols = [...candidate.targetSymbols].sort(compareText)
    const reasonText =
      candidate.reason === 're_export'
        ? `Re-export from ${candidate.targetFile}`
        : candidate.reason === 'direct_import'
          ? `Direct import from ${candidate.targetFile}${targetSymbols.length > 0 ? ` for ${targetSymbols.join(', ')}` : ''}`
          : candidate.reason === 'call_site'
            ? `Call site for ${targetSymbols.join(', ')} without a resolved import (low confidence)`
            : `Type-only use of ${targetSymbols.join(', ')} without a resolved runtime import`
    const score = Math.round(
      CODE_IMPACT_RANKING_MODEL.reasonWeights[candidate.reason] *
        CODE_IMPACT_RANKING_MODEL.confidenceMultipliers[candidate.confidence] *
        100,
    ) / 100
    rawHits.push({
      file: candidate.file,
      reason: candidate.reason,
      reasonText,
      targetFiles: [candidate.targetFile],
      targetSymbols,
      dependentSymbols,
      exportedSymbols,
      confidence: candidate.confidence,
      lowConfidence: candidate.confidence === 'low',
      score,
      evidence,
    })
  }

  if (rawHits.length === 0) {
    warnings.push(
      `No dependent files were found for ${targets.length} target definition(s) in ${files.length} scanned source file(s); this is a hint result, not a proof that nothing depends on them.`,
    )
  }
  const reasonPriority = new Map(CODE_IMPACT_RANKING_MODEL.reasonOrder.map((reason, index) => [reason, index]))
  rawHits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const reasonDiff = (reasonPriority.get(a.reason) ?? 99) - (reasonPriority.get(b.reason) ?? 99)
    if (reasonDiff !== 0) return reasonDiff
    return (
      compareText(a.file, b.file) ||
      compareText(a.targetFiles.join(','), b.targetFiles.join(',')) ||
      compareText(a.targetSymbols.join(','), b.targetSymbols.join(',')) ||
      (a.evidence[0]?.line ?? 0) - (b.evidence[0]?.line ?? 0)
    )
  })
  const totalHits = rawHits.length
  const hits = rawHits.slice(0, options.maxResults).map((hit, index) => ({ ...hit, rank: index + 1 }))
  const partial = scan.partial || totalHits > options.maxResults
  if (totalHits > options.maxResults) {
    warnings.push(`Result capped at maxResults=${options.maxResults}; ${totalHits - hits.length} lower-ranked hit(s) are omitted.`)
  }
  if (scan.partial && !warnings.some((warning) => warning.includes('Skipped') || warning.includes('Stopped') || warning.includes('partial'))) {
    warnings.push('Source scan was partial; dependents outside the bounds may be missing.')
  }
  const affectedFiles = [...new Set(hits.map((hit) => hit.file))]
  const affectedSymbols: CodeImpactData['affectedSymbols'] = []
  const seenAffected = new Set<string>()
  for (const hit of hits) {
    for (const dep of hit.dependentSymbols) {
      if (!dep.exported) continue
      const key = `${hit.file}:${dep.name}`
      if (seenAffected.has(key)) continue
      seenAffected.add(key)
      affectedSymbols.push({
        name: dep.name,
        file: hit.file,
        line: dep.line,
        kind: dep.kind,
        exported: true,
        reason: hit.reason,
        confidence: hit.confidence,
        lowConfidence: hit.lowConfidence,
      })
    }
  }
  return {
    symbol,
    file: fileArg,
    mode,
    changedLines: effectiveChangedLines,
    changedLinesSource,
    isRepo: options.workingTreeChecked === true,
    changedFiles,
    targets,
    filesScanned: files.length,
    bytesScanned: scan.bytesScanned,
    hits,
    affectedFiles,
    affectedSymbols,
    counts: {
      targets: targets.length,
      hits: totalHits,
      returnedHits: hits.length,
      affectedFiles: affectedFiles.length,
      affectedSymbols: affectedSymbols.length,
    },
    partial,
    warnings: [...new Set(warnings)],
  }
}

export function symbolTraceSummary(symbol: string, data: SymbolTraceData): string {
  if (!data.found) {
    return `No definitions or references found for "${symbol}" in ${data.filesScanned} scanned file(s).`
  }
  return `Found ${data.counts.total} hit(s) for "${symbol}" (${data.counts.definitions} definition, ${data.counts.imports} import, ${data.counts.exports} export, ${data.counts.references} reference) in ${data.filesScanned} scanned file(s)${data.partial ? '; result is partial' : ''}.`
}

export function codeImpactSummary(data: CodeImpactData): string {
  if (data.targets.length === 0) {
    if (data.mode === 'symbol' && data.symbol) return `No definitions found for symbol "${data.symbol}"; no dependents can be ranked.`
    if (data.mode === 'file' && data.file) return `No changed lines or supported definitions found for file "${data.file}"; no dependents can be ranked.`
    return 'No working-tree changes found; no dependents can be ranked.'
  }
  if (data.hits.length === 0) {
    return `No dependent files found for ${data.targets.length} target definition(s); this is a hint result, not proof.`
  }
  return `Ranked ${data.counts.hits} dependent hit(s) across ${data.counts.affectedFiles} file(s) for ${data.targets.length} target definition(s)${data.partial ? '; result is partial' : ''}.`
}

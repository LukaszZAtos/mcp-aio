/**
 * R449 / T174: static code intelligence for TypeScript, JavaScript and Python.
 *
 * Everything here reads source text only. Nothing imports or executes project
 * code, and there is no language server or type inference. Calls are matched by
 * name at call sites (plain calls, method calls, `new`, `extends` and Python
 * class bases), so the graph is an honest static approximation and says so.
 */
import { readFile, stat } from 'node:fs/promises'
import { dirname, relative } from 'node:path'

import { resolveInsideReal, toPosix, walk, type WalkEntry } from './fsx.js'
import {
  extractDefinition,
  languageForExtension,
  type SymbolKind,
  type SymbolLanguage,
} from './symbol-search.js'

export const CODE_INTEL_SUPPORTED_LANGUAGES = ['typescript', 'javascript', 'python'] as const
export const CODE_INTEL_MAX_DEPTH = 10
export const CODE_INTEL_MAX_LIMIT = 200
export const CODE_INTEL_MAX_FILES = 2_000
export const CODE_INTEL_MAX_FILE_BYTES = 512 * 1024
export const CODE_INTEL_EXPLORE_CAP = 1_000

export const CODE_INTEL_IGNORE = [
  'node_modules',
  '.git',
  'dist',
  'dist-server',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'build',
]

const UNSUPPORTED_LANGUAGE_BY_EXT: Record<string, string> = {
  '.go': 'Go',
  '.rs': 'Rust',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.kts': 'Kotlin',
  '.c': 'C',
  '.h': 'C',
  '.cc': 'C++',
  '.cpp': 'C++',
  '.cxx': 'C++',
  '.hpp': 'C++',
  '.cs': 'C#',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.swift': 'Swift',
  '.scala': 'Scala',
  '.zig': 'Zig',
  '.lua': 'Lua',
  '.ex': 'Elixir',
  '.exs': 'Elixir',
  '.sh': 'Shell',
  '.bash': 'Shell',
  '.sql': 'SQL',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
}

const CALL_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'class', 'interface', 'type', 'enum',
  'namespace', 'const', 'let', 'var', 'new', 'typeof', 'await', 'async', 'import', 'export', 'from',
  'default', 'extends', 'implements', 'throws', 'else', 'do', 'try', 'finally', 'throw', 'super', 'this',
  'true', 'false', 'null', 'undefined', 'constructor', 'get', 'set', 'static', 'public', 'private',
  'protected', 'readonly', 'abstract', 'override', 'declare', 'def', 'elif', 'except', 'with', 'lambda',
  'yield', 'pass', 'break', 'continue', 'raise', 'global', 'nonlocal', 'assert', 'del', 'and', 'or', 'not',
  'in', 'is', 'None', 'True', 'False', 'self', 'cls', 'print', 'len', 'range', 'str', 'int', 'float',
  'dict', 'list', 'set', 'tuple', 'sum', 'min', 'max', 'open', 'isinstance', 'require', 'type', 'typeof',
])

export class UnsupportedSourceLanguageError extends Error {
  constructor(file: string, ext: string, tool: string) {
    const language = UNSUPPORTED_LANGUAGE_BY_EXT[ext.toLowerCase()] ?? ext ?? 'unknown'
    super(
      `UNSUPPORTED_LANGUAGE: "${file}" is ${language} (${ext || 'no extension'}). ${tool} parses TypeScript, JavaScript and Python only and does not guess about other languages.`,
    )
    this.name = 'UnsupportedSourceLanguageError'
  }
}

export interface CodeDefinition {
  name: string
  kind: SymbolKind
  file: string
  line: number
  endLine: number
  language: SymbolLanguage
  container: string | null
  traceable: boolean
}

export interface SourceFileAnalysis {
  file: string
  language: SymbolLanguage
  lines: string[]
  defs: CodeDefinition[]
}

export interface CodeCallSite {
  name: string
  line: number
  via: 'call' | 'method' | 'new' | 'extends' | 'static'
}

export interface CodeCallEdge {
  fromKey: string
  toKey: string
  callLine: number
  relation: 'call' | 'method' | 'new' | 'extends' | 'static'
}

export interface TracedSymbol {
  name: string
  kind: SymbolKind
  file: string
  line: number
  endLine: number
  language: SymbolLanguage
  container: string | null
}

export interface TraceHit extends TracedSymbol {
  depth: number
  callLine: number
  relation: 'call' | 'method' | 'new' | 'extends' | 'static'
}

export interface TraceResult {
  found: boolean
  traceable: boolean
  definitions: CodeDefinition[]
  callers: TraceHit[]
  callees: TraceHit[]
  exploreTruncated: boolean
}

export function codeDefinitionKey(def: Pick<CodeDefinition, 'file' | 'line' | 'name'>): string {
  return `${def.file}:${def.line}:${def.name}`
}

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

function tsBraceEndLine(lines: string[], start: number): number {
  let depth = 0
  let sawOpen = false
  for (let index = start; index < lines.length; index += 1) {
    for (const ch of lines[index]!) {
      if (ch === '{') {
        depth += 1
        sawOpen = true
      } else if (ch === '}') {
        depth -= 1
        if (sawOpen && depth <= 0) return index
      }
    }
  }
  return sawOpen ? lines.length - 1 : start
}

function leadingIndent(line: string): number {
  const match = /^[ \t]*/.exec(line)
  return match ? match[0].length : 0
}

function pythonBlockEndLine(lines: string[], start: number): number {
  const baseIndent = leadingIndent(lines[start]!)
  let end = start
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]!
    if (!line.trim()) continue
    if (leadingIndent(line) <= baseIndent) break
    end = index
  }
  return end
}

export function analyzeSourceContent(
  file: string,
  content: string,
  language: SymbolLanguage,
): SourceFileAnalysis {
  const lines = sanitizeLines(content, language)
  const defs: CodeDefinition[] = []

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    if (!line.trim()) continue
    const hit = extractDefinition(line, language)
    if (!hit) continue
    let kind: SymbolKind = hit.symbolKind
    if (language !== 'python' && kind === 'const') {
      const nameAt = line.indexOf(hit.name)
      const after = nameAt >= 0 ? line.slice(nameAt + hit.name.length) : ''
      if (
        /^\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/.test(
          after,
        )
      ) {
        kind = 'function'
      }
    }
    const endIndex = language === 'python' ? pythonBlockEndLine(lines, index) : tsBraceEndLine(lines, index)
    defs.push({
      name: hit.name,
      kind,
      file,
      line: index + 1,
      endLine: endIndex + 1,
      language,
      container: null,
      traceable: false,
    })
  }

  const classes = defs.filter((def) => def.kind === 'class')
  for (const def of defs) {
    if (def.kind === 'class') continue
    let best: CodeDefinition | null = null
    for (const cls of classes) {
      if (cls.file !== def.file || cls.line >= def.line || def.line > cls.endLine) continue
      if (!best || cls.endLine - cls.line < best.endLine - best.line) best = cls
    }
    if (!best) continue
    const nestedInExecutable = defs.some(
      (other) =>
        other !== def &&
        other.file === def.file &&
        other.kind !== 'class' &&
        other.kind !== 'const' &&
        other.line < def.line &&
        def.line <= other.endLine &&
        other.line >= best!.line,
    )
    if (nestedInExecutable) continue
    def.container = best.name
    if (language === 'python' && def.kind === 'function') def.kind = 'method'
  }
  for (const def of defs) {
    def.traceable = def.kind === 'function' || def.kind === 'method' || def.kind === 'class'
  }
  defs.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name))
  return { file, language, lines, defs }
}

function removeFirstOccurrence(line: string, needle: string): string {
  const at = line.indexOf(needle)
  if (at < 0) return line
  return `${line.slice(0, at)}${' '.repeat(needle.length)}${line.slice(at + needle.length)}`
}

function extractCallSitesForDefinition(
  def: CodeDefinition,
  lines: string[],
  fileDefs: CodeDefinition[],
): CodeCallSite[] {
  const sites = new Map<string, CodeCallSite & { priority: number }>()
  const add = (name: string, line: number, via: CodeCallSite['via'], priority: number): void => {
    if (!/^[A-Za-z_$][\w$]*$/.test(name) || CALL_KEYWORDS.has(name)) return
    const key = `${line}:${name}`
    const existing = sites.get(key)
    if (!existing || priority > existing.priority) sites.set(key, { name, line, via, priority })
  }

  if (def.kind === 'class') {
    const startIndex = def.line - 1
    const header = lines[startIndex] ?? ''
    const removed = removeFirstOccurrence(header, def.name)
    if (def.language === 'python') {
      const bases = /^\s*class\s+[A-Za-z_]\w*\s*\(([^)]*)\)/.exec(header)
      if (bases) {
        for (const rawBase of bases[1]!.split(',')) {
          const base = rawBase.trim().split(/[.\s]/).pop() ?? ''
          if (base) add(base, def.line, 'extends', 5)
        }
      }
    }
    for (const match of removed.matchAll(/\bextends\s+([A-Za-z_$][\w$]*)/g)) {
      add(match[1]!, def.line, 'extends', 5)
    }
    for (const match of removed.matchAll(/\bnew\s+([A-Za-z_$][\w$]*)/g)) {
      add(match[1]!, def.line, 'new', 5)
    }
    return [...sites.values()].map(({ name, line, via }) => ({ name, line, via }))
  }

  if (def.kind === 'const' || !def.traceable) return []

  const startIndex = def.line - 1
  const endIndex = Math.min(def.endLine - 1, lines.length - 1)
  const nestedRanges = fileDefs
    .filter(
      (other) =>
        other !== def &&
        other.traceable &&
        other.file === def.file &&
        other.line >= def.line &&
        other.endLine <= def.endLine &&
        (other.line > def.line || other.endLine < def.endLine),
    )
    .map((other) => [other.line, other.endLine] as const)
  const inNested = (lineNumber: number): boolean =>
    nestedRanges.some(([start, end]) => lineNumber >= start && lineNumber <= end)

  for (let index = startIndex; index <= endIndex; index += 1) {
    const lineNumber = index + 1
    if (inNested(lineNumber)) continue
    let text = lines[index] ?? ''
    if (index === startIndex) text = removeFirstOccurrence(text, def.name)
    if (!text.trim()) continue

    for (const match of text.matchAll(/\bnew\s+([A-Za-z_$][\w$]*)/g)) {
      add(match[1]!, lineNumber, 'new', 5)
    }
    for (const match of text.matchAll(/\bextends\s+([A-Za-z_$][\w$]*)/g)) {
      add(match[1]!, lineNumber, 'extends', 5)
    }
    for (const match of text.matchAll(/\b([A-Z][A-Za-z0-9_$]*)\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
      add(match[1]!, lineNumber, 'static', 4)
      add(match[2]!, lineNumber, 'method', 3)
    }
    for (const match of text.matchAll(/\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
      add(match[1]!, lineNumber, 'method', 3)
    }
    for (const match of text.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
      add(match[1]!, lineNumber, 'call', 1)
    }
  }
  return [...sites.values()].map(({ name, line, via }) => ({ name, line, via }))
}

export class CodeIndex {
  readonly definitions: CodeDefinition[] = []
  private readonly byKey = new Map<string, CodeDefinition>()
  private readonly byName = new Map<string, CodeDefinition[]>()
  private readonly outgoing = new Map<string, CodeCallEdge[]>()
  private readonly incoming = new Map<string, CodeCallEdge[]>()
  private readonly classMethods = new Map<string, CodeCallEdge[]>()

  constructor(files: SourceFileAnalysis[]) {
    for (const file of files) {
      for (const def of file.defs) {
        this.definitions.push(def)
        const key = codeDefinitionKey(def)
        this.byKey.set(key, def)
        const named = this.byName.get(def.name) ?? []
        named.push(def)
        this.byName.set(def.name, named)
      }
    }

    for (const def of this.definitions) {
      if (!def.traceable) continue
      const file = files.find((item) => item.file === def.file)
      if (!file) continue
      const fromKey = codeDefinitionKey(def)
      const sites = extractCallSitesForDefinition(def, file.lines, file.defs)
      for (const site of sites) {
        const candidates = this.resolveSite(def, site)
        for (const candidate of candidates) {
          const toKey = codeDefinitionKey(candidate)
          if (toKey === fromKey) continue
          const edge: CodeCallEdge = { fromKey, toKey, callLine: site.line, relation: site.via }
          const outgoing = this.outgoing.get(fromKey) ?? []
          if (!outgoing.some((item) => item.toKey === toKey && item.callLine === edge.callLine && item.relation === edge.relation)) {
            outgoing.push(edge)
            this.outgoing.set(fromKey, outgoing)
          }
          const incoming = this.incoming.get(toKey) ?? []
          if (!incoming.some((item) => item.fromKey === fromKey && item.callLine === edge.callLine && item.relation === edge.relation)) {
            incoming.push(edge)
            this.incoming.set(toKey, incoming)
          }
        }
      }
      if (def.kind === 'class') {
        const methods = this.definitions
          .filter(
            (other) =>
              other.kind === 'method' &&
              other.container === def.name &&
              other.file === def.file &&
              other.line > def.line &&
              other.line <= def.endLine,
          )
          .sort((a, b) => a.line - b.line || a.name.localeCompare(b.name))
        if (methods.length > 0) {
          this.classMethods.set(
            fromKey,
            methods.map((method) => ({
              fromKey,
              toKey: codeDefinitionKey(method),
              callLine: method.line,
              relation: 'method' as const,
            })),
          )
        }
      }
    }
  }

  private resolveSite(def: CodeDefinition, site: CodeCallSite): CodeDefinition[] {
    const named = this.byName.get(site.name) ?? []
    if (site.via === 'new' || site.via === 'extends' || site.via === 'static') {
      return named.filter((item) => item.kind === 'class')
    }
    const callable = named.filter((item) => item.kind === 'function' || item.kind === 'method')
    if (callable.length > 0) return callable
    if (site.via === 'call' && def.language === 'python') {
      return named.filter((item) => item.kind === 'class')
    }
    return []
  }

  private rootDefinitions(symbol: string): CodeDefinition[] {
    const trimmed = symbol.trim()
    const dot = trimmed.indexOf('.')
    if (dot > 0 && dot === trimmed.lastIndexOf('.')) {
      const container = trimmed.slice(0, dot)
      const name = trimmed.slice(dot + 1)
      return (this.byName.get(name) ?? [])
        .filter((def) => def.container === container)
        .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
    }
    return (this.byName.get(trimmed) ?? [])
      .slice()
      .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  }

  private edgesFor(
    key: string,
    direction: 'incoming' | 'outgoing',
    includeClassMethods: boolean,
  ): CodeCallEdge[] {
    const base = direction === 'incoming' ? (this.incoming.get(key) ?? []) : (this.outgoing.get(key) ?? [])
    if (!includeClassMethods || direction !== 'outgoing') return base
    const extra = this.classMethods.get(key) ?? []
    return [...base, ...extra]
  }

  private traverse(
    roots: CodeDefinition[],
    direction: 'incoming' | 'outgoing',
    depth: number,
  ): { hits: TraceHit[]; exploreTruncated: boolean } {
    const visited = new Set(roots.map((def) => codeDefinitionKey(def)))
    const hits: TraceHit[] = []
    let frontier = roots.map((def) => codeDefinitionKey(def))
    let exploreTruncated = false
    for (let currentDepth = 1; currentDepth <= depth; currentDepth += 1) {
      const next: string[] = []
      for (const key of frontier) {
        const edges = this.edgesFor(key, direction, true)
          .slice()
          .sort((a, b) =>
            direction === 'incoming'
              ? a.callLine - b.callLine || a.fromKey.localeCompare(b.fromKey)
              : a.callLine - b.callLine || a.toKey.localeCompare(b.toKey),
          )
        for (const edge of edges) {
          const targetKey = direction === 'incoming' ? edge.fromKey : edge.toKey
          if (visited.has(targetKey)) continue
          const target = this.byKey.get(targetKey)
          if (!target) continue
          visited.add(targetKey)
          hits.push({
            name: target.name,
            kind: target.kind,
            file: target.file,
            line: target.line,
            endLine: target.endLine,
            language: target.language,
            container: target.container,
            depth: currentDepth,
            callLine: edge.callLine,
            relation: edge.relation,
          })
          next.push(targetKey)
          if (hits.length >= CODE_INTEL_EXPLORE_CAP) {
            exploreTruncated = true
            break
          }
        }
        if (exploreTruncated) break
      }
      if (exploreTruncated) break
      frontier = next
      if (frontier.length === 0) break
    }
    hits.sort(
      (a, b) =>
        a.depth - b.depth ||
        a.file.localeCompare(b.file) ||
        a.line - b.line ||
        a.name.localeCompare(b.name) ||
        a.callLine - b.callLine,
    )
    return { hits, exploreTruncated }
  }

  trace(symbol: string, options: { depth: number; direction: 'callers' | 'callees' | 'both' }): TraceResult {
    const definitions = this.rootDefinitions(symbol)
    if (definitions.length === 0) {
      return { found: false, traceable: false, definitions: [], callers: [], callees: [], exploreTruncated: false }
    }
    const traceableRoots = definitions.filter((def) => def.traceable)
    const traceable = traceableRoots.length > 0
    let callers: TraceHit[] = []
    let callees: TraceHit[] = []
    let exploreTruncated = false
    if (traceable) {
      if (options.direction === 'callers' || options.direction === 'both') {
        const result = this.traverse(traceableRoots, 'incoming', options.depth)
        callers = result.hits
        exploreTruncated = exploreTruncated || result.exploreTruncated
      }
      if (options.direction === 'callees' || options.direction === 'both') {
        const result = this.traverse(traceableRoots, 'outgoing', options.depth)
        callees = result.hits
        exploreTruncated = exploreTruncated || result.exploreTruncated
      }
    }
    return { found: true, traceable, definitions, callers, callees, exploreTruncated }
  }
}

export interface CodeSourceScan {
  root: string
  target: string
  files: Array<{ abs: string; rel: string; language: SymbolLanguage }>
  unsupportedFileCount: number
  unsupportedLanguages: string[]
  entriesTruncated: boolean
  warnings: string[]
}

function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  return dot >= 0 ? base.slice(dot).toLowerCase() : ''
}

export async function collectCodeSourceFiles(
  rootDir: string,
  targetPath: string,
  options: { language?: SymbolLanguage | 'auto'; tool: string },
): Promise<CodeSourceScan> {
  const root = await resolveInsideReal(rootDir, '.')
  const target = await resolveInsideReal(root, targetPath)
  const info = await stat(target)
  const files: Array<{ abs: string; rel: string; language: SymbolLanguage }> = []
  const warnings: string[] = []
  const unsupportedCounts = new Map<string, number>()
  let entriesTruncated = false

  if (info.isFile()) {
    const ext = extensionOf(target)
    const language = languageForExtension(ext)
    if (!language) throw new UnsupportedSourceLanguageError(targetPath, ext, options.tool)
    if (options.language && options.language !== 'auto' && language !== options.language) {
      throw new Error(
        `LANGUAGE_MISMATCH: "${targetPath}" is ${language}, but language "${options.language}" was requested.`,
      )
    }
    files.push({ abs: target, rel: toPosix(relative(root, target)), language })
  } else if (info.isDirectory()) {
    const entries: WalkEntry[] = await walk(target, {
      depth: 12,
      limit: CODE_INTEL_MAX_FILES + 1,
      ignore: CODE_INTEL_IGNORE,
    })
    if (entries.length > CODE_INTEL_MAX_FILES) {
      entriesTruncated = true
      warnings.push(`Directory scan stopped at ${CODE_INTEL_MAX_FILES} entries.`)
    }
    for (const entry of entries.slice(0, CODE_INTEL_MAX_FILES)) {
      if (entry.type !== 'file') continue
      const ext = extensionOf(entry.path)
      const language = languageForExtension(ext)
      if (!language) {
        if (options.language === 'auto' && UNSUPPORTED_LANGUAGE_BY_EXT[ext]) {
          const label = UNSUPPORTED_LANGUAGE_BY_EXT[ext]!
          unsupportedCounts.set(label, (unsupportedCounts.get(label) ?? 0) + 1)
        }
        continue
      }
      if (options.language && options.language !== 'auto' && language !== options.language) continue
      const abs = await resolveInsideReal(target, entry.path)
      files.push({ abs, rel: toPosix(relative(root, abs)), language })
    }
  } else {
    throw new Error(`Path "${targetPath}" is neither a file nor a directory.`)
  }

  const unsupportedFileCount = [...unsupportedCounts.values()].reduce((sum, count) => sum + count, 0)
  const unsupportedLanguages = [...unsupportedCounts.keys()].sort()
  if (unsupportedFileCount > 0) {
    warnings.push(
      `Skipped ${unsupportedFileCount} file(s) in unsupported languages: ${unsupportedLanguages.map((language) => `${language} (${unsupportedCounts.get(language)})`).join(', ')}. Supported languages: TypeScript, JavaScript, Python.`,
    )
  }
  return {
    root,
    target,
    files,
    unsupportedFileCount,
    unsupportedLanguages,
    entriesTruncated,
    warnings,
  }
}

export async function readCodeFile(
  file: { abs: string; rel: string },
  warnings: string[],
): Promise<string | null> {
  const info = await stat(file.abs).catch(() => null)
  if (!info || !info.isFile()) return null
  if (info.size > CODE_INTEL_MAX_FILE_BYTES) {
    warnings.push(`Skipped ${file.rel}: file is larger than ${CODE_INTEL_MAX_FILE_BYTES} bytes.`)
    return null
  }
  const content = await readFile(file.abs, 'utf8').catch(() => null)
  if (content === null || content.includes('\0')) return null
  return content
}

export interface DiffHunkLine {
  changedLines: number[]
  additions: number
  deletions: number
}

export interface DiffFileChange {
  path: string
  oldPath: string | null
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  changedLines: number[]
  additions: number
  deletions: number
}

function stripDiffPrefix(raw: string, prefix: 'a/' | 'b/'): string | null {
  const value = raw.trim().replace(/\t.*$/, '')
  if (value === '/dev/null') return null
  return value.startsWith(prefix) ? value.slice(prefix.length) : value
}

function unquoteGitPath(raw: string): string {
  let value = raw.trim()
  if (value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1)
  }
  return value.replace(/\\(["\\])/g, '$1')
}

export function parseUnifiedDiff(diffText: string): DiffFileChange[] {
  const changes: DiffFileChange[] = []
  interface Builder {
    oldPath: string | null
    newPath: string | null
    status: 'added' | 'modified' | 'deleted' | 'renamed'
    lines: Set<number>
    additions: number
    deletions: number
  }
  let current: Builder | null = null
  const finish = (): void => {
    if (!current) return
    const status = current.status
    const path = status === 'deleted' ? (current.oldPath ?? current.newPath) : (current.newPath ?? current.oldPath)
    if (path) {
      if (
        status === 'modified' &&
        current.oldPath &&
        current.newPath &&
        current.oldPath !== current.newPath
      ) {
        current.status = 'renamed'
      }
      changes.push({
        path,
        oldPath: current.oldPath,
        status: current.status,
        changedLines: [...current.lines].sort((a, b) => a - b),
        additions: current.additions,
        deletions: current.deletions,
      })
    }
    current = null
  }

  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      finish()
      const header = line.slice('diff --git '.length)
      const match = /^a\/(.+) b\/(.+)$/.exec(header)
      current = {
        oldPath: match?.[1] ? unquoteGitPath(match[1]) : null,
        newPath: match?.[2] ? unquoteGitPath(match[2]) : null,
        status: 'modified',
        lines: new Set<number>(),
        additions: 0,
        deletions: 0,
      }
      continue
    }
    if (!current) continue
    if (line.startsWith('new file mode ')) {
      current.status = 'added'
    } else if (line.startsWith('deleted file mode ')) {
      current.status = 'deleted'
    } else if (line.startsWith('rename from ')) {
      current.oldPath = unquoteGitPath(line.slice('rename from '.length))
      current.status = 'renamed'
    } else if (line.startsWith('rename to ')) {
      current.newPath = unquoteGitPath(line.slice('rename to '.length))
      current.status = 'renamed'
    } else if (line.startsWith('--- ')) {
      current.oldPath = stripDiffPrefix(line.slice(4), 'a/')
    } else if (line.startsWith('+++ ')) {
      current.newPath = stripDiffPrefix(line.slice(4), 'b/')
    } else if (line.startsWith('@@ ')) {
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
      if (!match) continue
      const oldStart = Number.parseInt(match[1]!, 10)
      const oldCount = match[2] === undefined ? 1 : Number.parseInt(match[2]!, 10)
      const newStart = Number.parseInt(match[3]!, 10)
      const newCount = match[4] === undefined ? 1 : Number.parseInt(match[4]!, 10)
      current.additions += newCount
      current.deletions += oldCount
      if (newCount > 0) {
        for (let number = newStart; number < newStart + newCount; number += 1) {
          if (number > 0) current.lines.add(number)
        }
      } else {
        const anchor = newStart > 0 ? newStart : oldStart > 0 ? oldStart : 1
        current.lines.add(anchor)
      }
    }
  }
  finish()
  return changes
}

function stripCodeExtension(path: string): string {
  return path
    .replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py)$/i, '')
    .replace(/\/index$/i, '')
    .replace(/\/__init__$/i, '')
}

function normalizePosixPath(path: string): string {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

function importedTargets(
  content: string,
  importerFile: string,
  language: SymbolLanguage,
): string[] {
  const targets: string[] = []
  if (language === 'python') {
    const importerDir = dirname(importerFile).split('\\').join('/')
    const addModule = (moduleName: string, fromImport = false): void => {
      const leadingDots = /^(\.*)/.exec(moduleName)?.[1].length ?? 0
      const rest = moduleName.slice(leadingDots)
      if (leadingDots > 0) {
        const baseParts = importerDir && importerDir !== '.' ? importerDir.split('/') : []
        const goUp = Math.max(0, leadingDots - 1)
        const base = baseParts.slice(0, Math.max(0, baseParts.length - goUp)).join('/')
        const modulePath = rest.replace(/\./g, '/')
        const joined = normalizePosixPath([base, modulePath].filter(Boolean).join('/'))
        if (joined) targets.push(joined)
        if (fromImport && rest) targets.push(joined)
      } else if (rest) {
        targets.push(rest.replace(/\./g, '/'))
      }
    }
    for (const match of content.matchAll(/^[ \t]*from\s+([.\w]+)\s+import\s+(.+)$/gm)) {
      addModule(match[1]!, true)
      const modulePath = match[1]!
      if (!modulePath.startsWith('.') && modulePath.includes('.')) {
        // `from pkg.service import x` may refer to `pkg/service.py`.
      }
      const names = match[2]!
        .replace(/[()]/g, '')
        .split(',')
        .map((item) => item.trim().split(/\s+as\s+/)[0]!.trim())
        .filter((item) => /^[A-Za-z_]\w*$/.test(item))
      for (const name of names) {
        if (modulePath.startsWith('.')) {
          const base = normalizePosixPath(
            [dirname(importerFile).split('\\').join('/'), modulePath.slice(1).replace(/\./g, '/')]
              .filter(Boolean)
              .join('/'),
          )
          if (base) targets.push(`${base}/${name}`)
        } else if (modulePath) {
          targets.push(`${modulePath.replace(/\./g, '/')}/${name}`)
        }
      }
    }
    for (const match of content.matchAll(/^[ \t]*import\s+([.\w]+(?:\s*(?:,|\s+as\s+)\s*[.\w]+)*)/gm)) {
      for (const raw of match[1]!.split(',')) {
        const moduleName = raw.trim().split(/\s+as\s+/)[0]!.trim()
        if (moduleName) addModule(moduleName)
      }
    }
  } else {
    const importerDir = dirname(importerFile).split('\\').join('/')
    const specs: string[] = []
    for (const match of content.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) specs.push(match[1]!)
    for (const match of content.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(match[1]!)
    for (const match of content.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(match[1]!)
    for (const spec of specs) {
      if (!spec.startsWith('.')) continue
      const joined = normalizePosixPath([importerDir === '.' ? '' : importerDir, spec].filter(Boolean).join('/'))
      if (joined) targets.push(joined.replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i, '').replace(/\/index$/i, ''))
    }
  }
  return targets
}

function matchesImportedTarget(targets: string[], changedNoExt: string): boolean {
  if (!changedNoExt) return false
  const changedBase = changedNoExt.split('/').pop() ?? changedNoExt
  for (const target of targets) {
    const normalized = normalizePosixPath(target)
    if (!normalized) continue
    if (normalized === changedNoExt || changedNoExt.endsWith(`/${normalized}`)) return true
    if (normalized.endsWith(`/${changedNoExt}`) || normalized === changedBase) return true
  }
  return false
}

function isTestFile(path: string, language: SymbolLanguage): boolean {
  const lower = path.toLowerCase()
  const base = lower.split('/').pop() ?? lower
  if (language === 'python') {
    return base.startsWith('test_') || base.endsWith('_test.py')
  }
  return (
    /\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(base) ||
    /(^|\/)(__tests__|tests?|spec)\//.test(lower)
  )
}

function testNameCore(testPath: string, language: SymbolLanguage): string {
  const base = (testPath.split('/').pop() ?? testPath).toLowerCase()
  if (language === 'python') {
    return base.replace(/^test_/, '').replace(/_test\.py$/, '').replace(/\.py$/, '')
  }
  return base
    .replace(/\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/, '')
    .replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/, '')
}

export function enclosingDefinitionForLine(
  defs: CodeDefinition[],
  file: string,
  line: number,
): CodeDefinition | null {
  const containing = defs.filter((def) => def.file === file && def.line <= line && line <= def.endLine)
  const executable = containing
    .filter((def) => def.traceable)
    .sort((a, b) => a.endLine - a.line - (b.endLine - b.line) || b.line - a.line)
  if (executable.length > 0) return executable[0]!
  const other = containing
    .slice()
    .sort((a, b) => a.endLine - a.line - (b.endLine - b.line) || b.line - a.line)
  return other[0] ?? null
}

export {
  importedTargets,
  matchesImportedTarget,
  isTestFile,
  testNameCore,
  stripCodeExtension,
}

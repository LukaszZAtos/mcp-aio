/**
 * R452 / T177: bounded, read-only repository pack builder.
 *
 * Walks a workspace or sandbox directory without following symlinks, applies
 * default and caller ignore rules, caps files and bytes, extracts a cheap
 * symbol skeleton for TypeScript/JavaScript/Python and keeps the complete
 * redacted contents for one immutable artifact. Pure file work lives here so
 * the workspace tool stays small and the tests can inspect the numbers.
 */
import { lstat, readFile, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'

import { resolveInsideReal, toPosix } from './fsx.js'
import { redactText } from './redact.js'
import { safeHead } from './text-safety.js'
import { languageForExtension, type SymbolLanguage } from './symbol-search.js'

export const REPO_PACK_MAX_FILES = 200
export const REPO_PACK_MAX_FILES_CAP = 500
export const REPO_PACK_MAX_BYTES = 256_000
export const REPO_PACK_MAX_BYTES_CAP = 2_000_000
export const REPO_PACK_MAX_FILE_BYTES = 128_000
export const REPO_PACK_MAX_DEPTH = 12
export const REPO_PACK_DISCOVERY_LIMIT = 5_000
export const REPO_PACK_SKIPPED_LIMIT = 200
export const REPO_PACK_IGNORED_LIMIT = 100
export const REPO_PACK_MAX_SYMBOLS_PER_FILE = 40
export const REPO_PACK_SKELETON_TEXT_LIMIT = 12_000
export const REPO_PACK_RESPONSE_SYMBOL_LIMIT = 120

export const DEFAULT_REPO_PACK_IGNORE = [
  'node_modules',
  '.git',
  'dist',
  'dist-server',
  'build',
  'coverage',
  'out',
  '.next',
  '.nuxt',
  '.wrangler',
  '__pycache__',
  '.venv',
  'venv',
  '.agent-env',
  '.cache',
  '.turbo',
  '.parcel-cache',
]

export type RepoSymbolKind =
  | 'function'
  | 'class'
  | 'interface'
  | 'type'
  | 'enum'
  | 'namespace'
  | 'const'
  | 'variable'
  | 'method'
  | 'export'
  | 'module'

export type RepoPackLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'markdown'
  | 'json'
  | 'yaml'
  | 'html'
  | 'css'
  | 'shell'
  | 'text'

export interface RepoSymbol {
  name: string
  kind: RepoSymbolKind
  exported: boolean
  line: number
  endLine: number
  signature: string
  purpose?: string
}

export interface RepoPackFileSkeleton {
  path: string
  bytes: number
  lines: number
  language: RepoPackLanguage
  purpose?: string
  symbols: RepoSymbol[]
  symbolsTruncated?: boolean
}

export interface RepoPackSkip {
  path: string
  reason: string
  bytes?: number
}

export interface RepoPackIgnored {
  path: string
  rule: string
}

export interface RepoPackBounds {
  maxFiles: number
  maxBytes: number
  maxFileBytes: number
  maxDepth: number
  ignore: string[]
}

export interface CollectRepoPackInput {
  root: string
  target: string
  pathLabel: string
  scope: 'workspace' | 'sandbox'
  maxFiles: number
  maxBytes: number
  ignore: string[]
  secrets: string[]
}

export interface RepoPackCollected {
  files: Array<RepoPackFileSkeleton & { redactedContent: string }>
  skipped: RepoPackSkip[]
  skippedCount: number
  skippedTruncated: boolean
  ignored: RepoPackIgnored[]
  ignoredCount: number
  ignoredTruncated: boolean
  boundsHit: string[]
  bounds: RepoPackBounds
  partial: boolean
  partialReasons: string[]
  discoveryTruncated: boolean
  rawBytes: number
  rawChars: number
  rawLines: number
  skeletonFull: string
  skeletonText: string
  skeletonTruncated: boolean
  skeletonTotalSymbols: number
  warnings: string[]
  artifactContent: string
}

interface Candidate {
  path: string
  abs: string
  bytes: number
}

function capture(value: string | undefined, max: number): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${safeHead(text, Math.max(0, max - 1))}…` : text
}

export function repoPackLanguage(filePath: string): RepoPackLanguage {
  const dot = filePath.lastIndexOf('.')
  const ext = dot >= 0 ? filePath.slice(dot).toLowerCase() : ''
  const code = languageForExtension(ext)
  if (code) return code
  if (['.md', '.mdx'].includes(ext)) return 'markdown'
  if (ext === '.json') return 'json'
  if (['.yml', '.yaml'].includes(ext)) return 'yaml'
  if (['.html', '.htm'].includes(ext)) return 'html'
  if (ext === '.css') return 'css'
  if (['.sh', '.bash', '.zsh'].includes(ext)) return 'shell'
  return 'text'
}

function globRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '.*')
  return new RegExp(`^${escaped}$`)
}

/** Returns the matching ignore rule, or null. Names match any path segment. */
export function repoPackIgnoreRule(relPath: string, name: string, rules: string[]): string | null {
  for (const raw of rules) {
    const rule = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    if (!rule) continue
    const re = globRegExp(rule)
    if (rule.includes('/')) {
      if (re.test(relPath) || re.test(`${relPath}/`) || relPath === rule || relPath.startsWith(`${rule}/`)) return rule
    } else {
      if (re.test(name)) return rule
      if (relPath.split('/').some((part) => part && re.test(part))) return rule
    }
  }
  return null
}

function cleanComment(raw: string): string {
  return raw
    .replace(/^\s*(?:\/\/\/?|\/\*\*?|\*+|#)\s?/, '')
    .replace(/\*\/\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function lineOfCommentCommentary(lines: string[], index: number, language: SymbolLanguage): string | undefined {
  for (let i = index - 1; i >= Math.max(0, index - 5); i -= 1) {
    const trimmed = (lines[i] ?? '').trim()
    if (!trimmed) {
      if (i < index - 1) break
      continue
    }
    if (language === 'python' && trimmed.startsWith('@')) continue
    if (
      trimmed.startsWith('//') ||
      trimmed.startsWith('/*') ||
      trimmed.startsWith('*/') ||
      trimmed.startsWith('*') ||
      (language === 'python' && trimmed.startsWith('#'))
    ) {
      const cleaned = cleanComment(trimmed)
      if (cleaned && !cleaned.startsWith('@')) return capture(cleaned, 120)
      continue
    }
    break
  }
  if (language === 'python') {
    for (let i = index + 1; i <= Math.min(lines.length - 1, index + 3); i += 1) {
      const trimmed = (lines[i] ?? '').trim()
      if (!trimmed) continue
      for (const quote of ['"""', "'''"]) {
        if (trimmed.startsWith(quote)) {
          const rest = trimmed.slice(3)
          const close = rest.indexOf(quote)
          const first = close >= 0 ? rest.slice(0, close) : rest
          if (first.trim()) return capture(first, 120)
          const next = (lines[i + 1] ?? '').trim()
          if (next && !next.startsWith(quote)) return capture(next, 120)
          return undefined
        }
      }
      break
    }
  }
  return undefined
}

function filePurposeOf(lines: string[], language: SymbolLanguage | RepoPackLanguage): string | undefined {
  if (language === 'markdown') {
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      const heading = /^#{1,6}\s+(.*)$/.exec(trimmed)
      if (heading?.[1]) return capture(heading[1].replace(/\s+#+\s*$/, ''), 120)
      return capture(trimmed.replace(/^[-*+]\s+/, ''), 120)
    }
    return undefined
  }
  if (language === 'json' || language === 'yaml' || language === 'html' || language === 'css' || language === 'shell') {
    return undefined
  }
  let start = 0
  if ((lines[0] ?? '').startsWith('#!')) start = 1
  if (language === 'python') {
    for (let i = start; i < Math.min(lines.length, start + 80); i += 1) {
      const trimmed = (lines[i] ?? '').trim()
      if (!trimmed) continue
      if (trimmed.startsWith('#')) {
        const text = cleanComment(trimmed)
        if (text) return capture(text, 120)
        continue
      }
      break
    }
    for (let i = start; i < Math.min(lines.length, start + 4); i += 1) {
      const trimmed = (lines[i] ?? '').trim()
      if (!trimmed) continue
      for (const quote of ['"""', "'''"]) {
        if (trimmed.startsWith(quote)) {
          const rest = trimmed.slice(3)
          const close = rest.indexOf(quote)
          const first = close >= 0 ? rest.slice(0, close) : rest
          if (first.trim()) return capture(first, 120)
          const next = (lines[i + 1] ?? '').trim()
          if (next && !next.startsWith(quote)) return capture(next, 120)
          return undefined
        }
      }
      break
    }
    return undefined
  }
  for (let i = start; i < Math.min(lines.length, start + 30); i += 1) {
    const trimmed = (lines[i] ?? '').trim()
    if (!trimmed) continue
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
      if (trimmed.startsWith('/*') && trimmed.includes('*/') && cleanComment(trimmed).length > 0) {
        return capture(cleanComment(trimmed), 120)
      }
      const text = cleanComment(trimmed)
      if (text && text !== '/') return capture(text, 120)
      continue
    }
    break
  }
  return undefined
}

function stripCodeLine(line: string): string {
  return line
    .replace(/\/\/.*$/, '')
    .replace(/'([^'\\]|\\.)*'/g, "''")
    .replace(/"([^"\\]|\\.)*"/g, '""')
    .replace(/`([^`\\]|\\.)*`/g, '``')
}

function braceDelta(line: string): number {
  let delta = 0
  for (const char of stripCodeLine(line)) {
    if (char === '{') delta += 1
    else if (char === '}') delta -= 1
  }
  return delta
}

function findEndLine(lines: string[], start: number, language: SymbolLanguage): number {
  if (language === 'python') {
    const baseIndent = /^\s*/.exec(lines[start] ?? '')?.[0].length ?? 0
    let end = start
    for (let i = start + 1; i < lines.length && i < start + 400; i += 1) {
      const line = lines[i] ?? ''
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const indent = /^\s*/.exec(line)?.[0].length ?? 0
      if (indent <= baseIndent) break
      end = i
    }
    return end + 1
  }
  let depth = 0
  let sawBrace = false
  for (let i = start; i < lines.length && i <= start + 400; i += 1) {
    const line = lines[i] ?? ''
    const delta = braceDelta(line)
    if (delta > 0) sawBrace = true
    depth += delta
    if (sawBrace && depth <= 0) return i + 1
    if (!sawBrace && i === start) {
      if (/[;]\s*$/.test(stripCodeLine(line)) && !/[{]\s*$/.test(stripCodeLine(line))) return i + 1
      if (!/[=]\s*\(?/.test(stripCodeLine(line)) && !/[({]\s*$/.test(line.trim())) return i + 1
    }
    if (!sawBrace && i > start && /[;]\s*$/.test(stripCodeLine(line))) return i + 1
  }
  return start + 1
}

function declarationSignature(
  lines: string[],
  index: number,
  language: SymbolLanguage,
  kind: RepoSymbolKind,
): string {
  const first = (lines[index] ?? '').trim()
  const parts = [first]
  if (language === 'python') {
    let balance = (first.match(/\(/g) ?? []).length - (first.match(/\)/g) ?? []).length
    for (let i = index + 1; i < Math.min(lines.length, index + 6) && balance > 0; i += 1) {
      const next = (lines[i] ?? '').trim()
      if (!next) break
      parts.push(next)
      balance += (next.match(/\(/g) ?? []).length - (next.match(/\)/g) ?? []).length
    }
    return capture(parts.join(' ').replace(/\s*:\s*$/, ''), 180)
  }
  const open = (first.match(/[({]/g) ?? []).length
  let done = /[;]\s*$/.test(first) || /[({]\s*$/.test(first) || /=>/.test(first)
  if (!done && (open > 0 || /[=<,]$/.test(first))) {
    for (let i = index + 1; i < Math.min(lines.length, index + 6); i += 1) {
      const next = (lines[i] ?? '').trim()
      if (!next) break
      parts.push(next)
      if (/[;({]\s*$/.test(next) || /=>/.test(next)) {
        done = true
        break
      }
    }
  }
  let signature = parts.join(' ').replace(/\s+/g, ' ').trim()
  if (kind !== 'type' && kind !== 'const' && kind !== 'variable') {
    const brace = signature.indexOf('{')
    if (brace >= 0) signature = signature.slice(0, brace).trim()
  } else if (kind === 'type') {
    const brace = signature.indexOf('{')
    if (brace >= 0) signature = `${signature.slice(0, brace).trim()} { … }`
  } else if (kind === 'const' || kind === 'variable') {
    const eq = signature.indexOf('=')
    if (eq >= 0) signature = signature.slice(0, eq).trim()
  }
  signature = signature.replace(/[;,]\s*$/, '').trim()
  return capture(signature, 180)
}

const TS_METHOD_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'const', 'let', 'var', 'function', 'class',
  'interface', 'type', 'enum', 'new', 'throw', 'await', 'typeof', 'void', 'delete', 'super', 'this',
  'else', 'do', 'try', 'finally', 'import', 'export',
])

function extractClassMethods(
  lines: string[],
  classLine: number,
  classEndLine: number,
  language: SymbolLanguage,
): RepoSymbol[] {
  if (language === 'python') return []
  const methods: RepoSymbol[] = []
  let depth = 0
  for (let i = classLine; i < classEndLine && i < lines.length; i += 1) {
    const raw = lines[i] ?? ''
    const trimmed = raw.trim()
    if (i === classLine) {
      depth += braceDelta(raw)
      continue
    }
    if (depth === 1 && trimmed && !trimmed.startsWith('//') && !trimmed.startsWith('*') && !trimmed.startsWith('/*')) {
      if (!/^\s+(?:private|protected)\b/.test(raw)) {
        const match =
          /^\s+(?:(?:public|private|protected|static|readonly|abstract|override|async|get|set)\s+)*(?:constructor|([A-Za-z_$][\w$]*))\s*(?:<[^>]*>)?\s*\(/.exec(raw)
        const name = match?.[1] ?? (match && /constructor\s*\(/.test(trimmed) ? 'constructor' : undefined)
        if (name && !TS_METHOD_KEYWORDS.has(name)) {
          const signature = declarationSignature(lines, i, language, 'method')
          methods.push({
            name,
            kind: 'method',
            exported: true,
            line: i + 1,
            endLine: findEndLine(lines, i, language),
            signature,
            ...(lineOfCommentCommentary(lines, i, language) ? { purpose: lineOfCommentCommentary(lines, i, language) } : {}),
          })
          if (methods.length >= 12) break
        }
      }
    }
    depth += braceDelta(raw)
  }
  return methods
}

/** Cheap static symbol skeleton for one file: top-level exported symbols and public class methods. */
export function analyzeRepoFile(filePath: string, content: string, language = repoPackLanguage(filePath)): RepoPackFileSkeleton {
  const lines = content.split(/\r?\n/)
  const lineCount = content.length === 0 ? 0 : content.endsWith('\n') ? lines.length - 1 : lines.length
  const symbols: RepoSymbol[] = []
  if (language === 'typescript' || language === 'javascript' || language === 'python') {
    let inBlockComment = false
    for (let i = 0; i < lines.length; i += 1) {
      const raw = lines[i] ?? ''
      const trimmed = raw.trim()
      if (inBlockComment) {
        if (trimmed.includes('*/')) inBlockComment = false
        continue
      }
      if (trimmed.startsWith('/*')) {
        if (!trimmed.includes('*/')) inBlockComment = true
        continue
      }
      if (!trimmed || trimmed.startsWith('//') || (language === 'python' && trimmed.startsWith('#'))) continue
      if (language === 'python') {
        if (/^\s/.test(raw)) continue
        const asyncDef = /^(async\s+)?def\s+([A-Za-z_]\w*)/.exec(trimmed)
        const cls = /^class\s+([A-Za-z_]\w*)/.exec(trimmed)
        const assign = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=/.exec(trimmed)
        if (asyncDef || cls || assign) {
          const name = (asyncDef?.[2] ?? cls?.[1] ?? assign?.[1]) as string
          const kind: RepoSymbolKind = asyncDef ? 'function' : cls ? 'class' : 'const'
          const exported = !name.startsWith('_')
          const purpose = lineOfCommentCommentary(lines, i, language)
          symbols.push({
            name,
            kind,
            exported,
            line: i + 1,
            endLine: findEndLine(lines, i, language),
            signature: declarationSignature(lines, i, language, kind),
            ...(purpose ? { purpose } : {}),
          })
        }
        continue
      }

      const exportList = /^export\s+(?:type\s+)?\{([^}]*)\}/.exec(trimmed)
      if (exportList) {
        const purpose = lineOfCommentCommentary(lines, i, language)
        for (const item of exportList[1]!.split(',')) {
          const piece = item.trim().split(/\s+as\s+/)
          const name = (piece[1] ?? piece[0] ?? '').trim()
          if (!/^[A-Za-z_$][\w$]*$/.test(name)) continue
          symbols.push({
            name,
            kind: 'export',
            exported: true,
            line: i + 1,
            endLine: i + 1,
            signature: capture(`export { ${item.trim()} }`, 180),
            ...(purpose ? { purpose } : {}),
          })
        }
        continue
      }

      const cjs =
        language === 'javascript' &&
        /^(?:module\.exports\s*=\s*|exports\.)/.test(trimmed)
      const isExport = /^export\b/.test(trimmed)
      if (!isExport && !cjs) continue

      if (cjs) {
        const fn = /^module\.exports\s*=\s*(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(trimmed)
        const cl = /^module\.exports\s*=\s*class\s+([A-Za-z_$][\w$]*)/.exec(trimmed)
        const member = /^(?:module\.exports|exports)\.([A-Za-z_$][\w$]*)\s*=/.exec(trimmed)
        const name = fn?.[1] ?? cl?.[1] ?? member?.[1]
        if (!name) continue
        const kind: RepoSymbolKind = fn ? 'function' : cl ? 'class' : 'const'
        const purpose = lineOfCommentCommentary(lines, i, language)
        symbols.push({
          name,
          kind,
          exported: true,
          line: i + 1,
          endLine: findEndLine(lines, i, language),
          signature: declarationSignature(lines, i, language, kind),
          ...(purpose ? { purpose } : {}),
        })
        continue
      }

      const body = trimmed.replace(/^export\s+(?:default\s+)?/, '')
      const patterns: Array<{ re: RegExp; kind: RepoSymbolKind }> = [
        { re: /^(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/, kind: 'function' },
        { re: /^(?:declare\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, kind: 'class' },
        { re: /^(?:declare\s+)?interface\s+([A-Za-z_$][\w$]*)/, kind: 'interface' },
        { re: /^(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<|=)/, kind: 'type' },
        { re: /^(?:declare\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/, kind: 'enum' },
        { re: /^(?:declare\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/, kind: 'const' },
        { re: /^(?:declare\s+)?(?:namespace|module)\s+([A-Za-z_$][\w$]*)/, kind: 'namespace' },
      ]
      for (const pattern of patterns) {
        const match = pattern.re.exec(body)
        if (!match) continue
        const name = match[1]!
        const purpose = lineOfCommentCommentary(lines, i, language)
        const endLine = findEndLine(lines, i, language)
        symbols.push({
          name,
          kind: pattern.kind,
          exported: true,
          line: i + 1,
          endLine,
          signature: declarationSignature(lines, i, language, pattern.kind),
          ...(purpose ? { purpose } : {}),
        })
        if (pattern.kind === 'class') {
          symbols.push(...extractClassMethods(lines, i, endLine, language))
        }
        break
      }
    }
  }
  symbols.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name))
  const truncated = symbols.length > REPO_PACK_MAX_SYMBOLS_PER_FILE
  const kept = symbols.slice(0, REPO_PACK_MAX_SYMBOLS_PER_FILE)
  const purpose = filePurposeOf(lines, language)
  return {
    path: filePath,
    bytes: Buffer.byteLength(content, 'utf8'),
    lines: lineCount,
    language,
    ...(purpose ? { purpose } : {}),
    symbols: kept,
    ...(truncated ? { symbolsTruncated: true } : {}),
  }
}

export function renderRepoSkeleton(files: RepoPackFileSkeleton[]): string {
  const out: string[] = []
  for (const file of files) {
    out.push(`${file.path} (${file.bytes} bytes, ${file.lines} lines, ${file.language})`)
    if (file.purpose) out.push(`  purpose: ${file.purpose}`)
    if (file.symbols.length === 0) {
      out.push('  (no exported symbols)')
    } else {
      for (const symbol of file.symbols) {
        const range = symbol.endLine > symbol.line ? `L${symbol.line}-L${symbol.endLine}` : `L${symbol.line}`
        out.push(
          `  ${range} [${symbol.kind}] ${symbol.signature}${symbol.purpose ? ` — ${symbol.purpose}` : ''}`,
        )
      }
    }
    if (file.symbolsTruncated) {
      out.push(`  … symbols truncated at ${REPO_PACK_MAX_SYMBOLS_PER_FILE}; full source is in the artifact`)
    }
  }
  return out.join('\n')
}

function capSkeletonText(text: string, limit: number): { text: string; truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false }
  const marker = `\n… [skeleton truncated at cap ${limit} chars, total ${text.length} chars; full skeleton is in the artifact]`
  return { text: `${safeHead(text, Math.max(0, limit - marker.length))}${marker}`, truncated: true }
}

export async function collectRepoPack(input: CollectRepoPackInput): Promise<RepoPackCollected> {
  const maxFiles = Math.min(Math.max(1, Math.floor(input.maxFiles)), REPO_PACK_MAX_FILES_CAP)
  const maxBytes = Math.min(Math.max(1_000, Math.floor(input.maxBytes)), REPO_PACK_MAX_BYTES_CAP)
  const ignore = [...new Set([...DEFAULT_REPO_PACK_IGNORE, ...input.ignore.map((item) => item.trim()).filter(Boolean)])]
  const bounds: RepoPackBounds = {
    maxFiles,
    maxBytes,
    maxFileBytes: Math.min(REPO_PACK_MAX_FILE_BYTES, maxBytes),
    maxDepth: REPO_PACK_MAX_DEPTH,
    ignore,
  }
  const rawRoot = await resolveInsideReal(input.root, '.')
  const target = await resolveInsideReal(input.root, input.pathLabel)
  const prefix = toPosix(relative(rawRoot, target))
  let targetInfo
  try {
    targetInfo = await lstat(target)
  } catch {
    throw new Error(`Path "${input.pathLabel}" was not found inside the ${input.scope}.`)
  }
  if (targetInfo.isSymbolicLink()) {
    throw new Error(`Path "${input.pathLabel}" uses a symbolic link, which is not allowed inside the ${input.scope}.`)
  }

  const candidates: Candidate[] = []
  const skipped: RepoPackSkip[] = []
  const ignored: RepoPackIgnored[] = []
  const warnings: string[] = []
  let skippedCount = 0
  let ignoredCount = 0
  let discovered = 0
  let discoveryTruncated = false
  const addSkipped = (path: string, reason: string, bytes?: number) => {
    skippedCount += 1
    if (skipped.length < REPO_PACK_SKIPPED_LIMIT) skipped.push({ path, ...(bytes !== undefined ? { bytes } : {}), reason })
  }
  const addIgnored = (path: string, rule: string) => {
    ignoredCount += 1
    if (ignored.length < REPO_PACK_IGNORED_LIMIT) ignored.push({ path, rule })
  }
  const displayPath = (rel: string): string => {
    if (prefix && prefix !== '.') return rel ? `${prefix}/${rel}` : prefix
    return rel
  }

  const visitDir = async (dirAbs: string, relDir: string, depth: number): Promise<void> => {
    let entries
    try {
      entries = await readdir(dirAbs, { withFileTypes: true })
    } catch {
      addSkipped(displayPath(relDir) || '.', 'unreadable')
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (discovered >= REPO_PACK_DISCOVERY_LIMIT) {
        discoveryTruncated = true
        addSkipped(displayPath(relDir) || '.', 'discovery-limit')
        return
      }
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name
      const shown = displayPath(rel)
      if (entry.name.startsWith('.')) {
        addIgnored(shown, 'hidden')
        continue
      }
      const rule = repoPackIgnoreRule(rel, entry.name, ignore)
      if (rule) {
        addIgnored(shown, rule)
        continue
      }
      discovered += 1
      const abs = join(dirAbs, entry.name)
      if (entry.isSymbolicLink()) {
        addSkipped(shown, 'symlink')
        continue
      }
      if (entry.isDirectory()) {
        if (depth >= bounds.maxDepth) {
          addSkipped(`${shown}/`, 'depth-limit')
          continue
        }
        await visitDir(abs, rel, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      const info = await lstat(abs).catch(() => null)
      if (!info || !info.isFile()) {
        addSkipped(shown, 'unreadable')
        continue
      }
      candidates.push({ path: shown, abs, bytes: info.size })
    }
  }

  if (targetInfo.isDirectory()) {
    await visitDir(target, '', 0)
  } else if (targetInfo.isFile()) {
    const shown = displayPath('') || prefix
    candidates.push({ path: shown, abs: target, bytes: targetInfo.size })
  } else {
    throw new Error(`Path "${input.pathLabel}" is neither a file nor a directory.`)
  }

  const files: Array<RepoPackFileSkeleton & { redactedContent: string }> = []
  const boundsHit = new Set<string>()
  let rawBytes = 0
  let rawChars = 0
  let rawLines = 0
  let bytesBoundHit = false
  for (const candidate of candidates) {
    if (files.length >= maxFiles) {
      boundsHit.add('maxFiles')
      addSkipped(candidate.path, 'max-files', candidate.bytes)
      continue
    }
    if (bytesBoundHit || rawBytes + candidate.bytes > maxBytes) {
      boundsHit.add('maxBytes')
      bytesBoundHit = true
      addSkipped(candidate.path, 'max-bytes', candidate.bytes)
      continue
    }
    if (candidate.bytes > bounds.maxFileBytes) {
      boundsHit.add('maxFileBytes')
      addSkipped(candidate.path, 'file-too-large', candidate.bytes)
      continue
    }
    let buffer: Buffer
    try {
      buffer = await readFile(candidate.abs)
    } catch {
      addSkipped(candidate.path, 'unreadable', candidate.bytes)
      continue
    }
    if (buffer.length > bounds.maxFileBytes) {
      boundsHit.add('maxFileBytes')
      addSkipped(candidate.path, 'file-too-large', buffer.length)
      continue
    }
    if (buffer.includes(0)) {
      addSkipped(candidate.path, 'binary', buffer.length)
      continue
    }
    const rawContent = buffer.toString('utf8')
    const language = repoPackLanguage(candidate.path)
    const skeleton = analyzeRepoFile(candidate.path, rawContent, language)
    const redactedContent = redactText(rawContent, input.secrets)
    const redactedSkeleton: RepoPackFileSkeleton = {
      ...skeleton,
      bytes: buffer.length,
      ...(skeleton.purpose ? { purpose: redactText(skeleton.purpose, input.secrets) } : {}),
      symbols: skeleton.symbols.map((symbol) => ({
        ...symbol,
        signature: redactText(symbol.signature, input.secrets),
        ...(symbol.purpose ? { purpose: redactText(symbol.purpose, input.secrets) } : {}),
      })),
    }
    files.push({ ...redactedSkeleton, redactedContent })
    rawBytes += buffer.length
    rawChars += buffer.toString('utf8').length
    rawLines += skeleton.lines
    if (files.length >= maxFiles) boundsHit.add('maxFiles')
    if (rawBytes >= maxBytes) boundsHit.add('maxBytes')
  }
  if (rawBytes > 0 && rawBytes >= maxBytes) {
    // Only flag maxBytes when another candidate was actually skipped for it.
    if (!skipped.some((entry) => entry.reason === 'max-bytes')) boundsHit.delete('maxBytes')
  }
  if (!skipped.some((entry) => entry.reason === 'max-files')) boundsHit.delete('maxFiles')

  const skeletonFull = renderRepoSkeleton(files)
  const skeletonTotalSymbols = files.reduce((sum, file) => sum + file.symbols.length, 0)
  const responseSkeleton = capSkeletonText(skeletonFull, REPO_PACK_SKELETON_TEXT_LIMIT)
  const skippedTruncated = skippedCount > skipped.length
  const ignoredTruncated = ignoredCount > ignored.length
  const partialReasons = [
    ...boundsHit,
    ...(skippedCount > 0 ? ['skipped-files'] : []),
    ...(discoveryTruncated ? ['discovery-limit'] : []),
  ]
  const partial = partialReasons.length > 0 || skippedCount > 0 || discoveryTruncated
  const artifactLines = [
    `# repo_pack ${input.scope}:${input.pathLabel}`,
    `# files=${files.length} rawBytes=${rawBytes} rawChars=${rawChars} rawLines=${rawLines} partial=${partial}`,
    `# bounds: maxFiles=${maxFiles} maxBytes=${maxBytes} maxFileBytes=${bounds.maxFileBytes} maxDepth=${bounds.maxDepth}`,
    `# ignore: ${ignore.join(', ')}`,
    ...(skipped.length > 0
      ? [`# skipped: ${skipped.map((entry) => `${entry.path} (${entry.reason})`).join(', ')}`]
      : []),
    '## Symbol skeleton',
    skeletonFull,
    '## Files',
  ]
  for (const file of files) {
    artifactLines.push(`===== ${file.path} (${file.bytes} bytes, ${file.lines} lines, ${file.language}) =====`)
    artifactLines.push(file.redactedContent)
  }
  const artifactContent = redactText(`${artifactLines.join('\n')}\n`, input.secrets)
  return {
    files,
    skipped,
    skippedCount,
    skippedTruncated,
    ignored,
    ignoredCount,
    ignoredTruncated,
    boundsHit: [...boundsHit],
    bounds,
    partial,
    partialReasons: [...new Set(partialReasons)],
    discoveryTruncated,
    rawBytes,
    rawChars,
    rawLines,
    skeletonFull,
    skeletonText: responseSkeleton.text,
    skeletonTruncated: responseSkeleton.truncated || files.some((file) => file.symbolsTruncated === true),
    skeletonTotalSymbols,
    warnings,
    artifactContent,
  }
}

/** Response files keep symbols within a compact global response cap; the artifact has the full skeleton. */
export interface RepoPackFileSummary {
  path: string
  language: RepoPackLanguage
  bytes: number
  lines: number
  symbolCount: number
  symbolsTruncated?: boolean
  purpose?: string
}

export function compactRepoPackFiles(files: RepoPackFileSkeleton[]): {
  files: RepoPackFileSummary[]
  returnedSymbols: number
} {
  const out = files.map((file) => ({
    path: file.path,
    language: file.language,
    bytes: file.bytes,
    lines: file.lines,
    symbolCount: file.symbols.length,
    ...(file.symbolsTruncated ? { symbolsTruncated: true } : {}),
    ...(file.purpose ? { purpose: file.purpose } : {}),
  }))
  return { files: out, returnedSymbols: files.reduce((sum, file) => sum + file.symbols.length, 0) }
}

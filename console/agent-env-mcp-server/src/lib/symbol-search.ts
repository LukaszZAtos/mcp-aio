/**
 * R12: static symbol lookup for TypeScript, JavaScript and Python files.
 * Reads source text only; it never imports or executes project code.
 */
export type SymbolLanguage = 'typescript' | 'javascript' | 'python'
export type SymbolRole = 'definition' | 'usage'
export type SymbolKind = 'function' | 'class' | 'interface' | 'type' | 'enum' | 'namespace' | 'const' | 'variable' | 'method' | 'module'

export interface SymbolMatch {
  name: string
  role: SymbolRole
  symbolKind: SymbolKind | null
  language: SymbolLanguage
  file: string
  line: number
  column: number
  text: string
}

export interface DefinitionHit {
  name: string
  symbolKind: SymbolKind
  index: number
}

const TS_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'class', 'interface', 'type', 'enum',
  'namespace', 'const', 'let', 'var', 'new', 'typeof', 'await', 'async', 'import', 'export', 'from',
  'default', 'extends', 'implements', 'throws', 'else', 'do', 'try', 'finally', 'throw', 'super', 'this',
  'true', 'false', 'null', 'undefined', 'constructor', 'get', 'set', 'static', 'public', 'private',
  'protected', 'readonly', 'abstract', 'override', 'declare',
])

const PY_KEYWORDS = new Set([
  'def', 'class', 'return', 'import', 'from', 'as', 'if', 'elif', 'else', 'for', 'while', 'try',
  'except', 'finally', 'with', 'lambda', 'yield', 'async', 'await', 'pass', 'break', 'continue',
  'raise', 'global', 'nonlocal', 'assert', 'del', 'and', 'or', 'not', 'in', 'is', 'None', 'True',
  'False', 'self', 'cls',
])

export function languageForExtension(ext: string): SymbolLanguage | null {
  const lower = ext.toLowerCase()
  if (['.ts', '.tsx', '.mts', '.cts'].includes(lower)) return 'typescript'
  if (['.js', '.jsx', '.mjs', '.cjs'].includes(lower)) return 'javascript'
  if (lower === '.py') return 'python'
  return null
}

function wordsOf(language: SymbolLanguage): Set<string> {
  return language === 'python' ? PY_KEYWORDS : TS_KEYWORDS
}

function findDefinitionIndex(line: string, name: string, from = 0): number {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const index = line.slice(from).search(new RegExp(`\\b${escaped}\\b`))
  return index < 0 ? -1 : from + index
}

export function extractDefinition(line: string, language: SymbolLanguage): DefinitionHit | null {
  if (language === 'python') {
    const def = /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/.exec(line)
    if (def) return { name: def[1]!, symbolKind: 'function', index: findDefinitionIndex(line, def[1]!) }
    const cls = /^\s*class\s+([A-Za-z_]\w*)/.exec(line)
    if (cls) return { name: cls[1]!, symbolKind: 'class', index: findDefinitionIndex(line, cls[1]!) }
    const assign = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=/.exec(line)
    if (assign) return { name: assign[1]!, symbolKind: 'const', index: findDefinitionIndex(line, assign[1]!) }
    return null
  }

  const tsPatterns: Array<{ re: RegExp; kind: SymbolKind }> = [
    { re: /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/, kind: 'function' },
    { re: /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, kind: 'class' },
    { re: /^\s*(?:export\s+)?(?:declare\s+)?interface\s+([A-Za-z_$][\w$]*)/, kind: 'interface' },
    { re: /^\s*(?:export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/, kind: 'type' },
    { re: /^\s*(?:export\s+)?(?:declare\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/, kind: 'enum' },
    { re: /^\s*(?:export\s+)?(?:declare\s+)?(?:namespace|module)\s+([A-Za-z_$][\w$]*)/, kind: 'namespace' },
    { re: /^\s*(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/, kind: 'const' },
  ]
  for (const pattern of tsPatterns) {
    const match = pattern.re.exec(line)
    if (match) return { name: match[1]!, symbolKind: pattern.kind, index: findDefinitionIndex(line, match[1]!) }
  }
  // Class or object method: indented identifier followed by parens and a body/return type.
  const method = /^(\s+)(?:(?:public|private|protected|static|readonly|abstract|override|async|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::[^={]+)?\s*\{/.exec(line)
  if (method && !TS_KEYWORDS.has(method[2]!)) {
    return { name: method[2]!, symbolKind: 'method', index: findDefinitionIndex(line, method[2]!) }
  }
  return null
}

export function searchSymbolsInContent(
  file: string,
  content: string,
  query: string,
  options: { kind?: 'definition' | 'usage' | 'both'; language?: SymbolLanguage; caseSensitive?: boolean; limit?: number } = {},
): { matches: SymbolMatch[]; truncated: boolean; definitions: number; usages: number } {
  const language = options.language ?? 'typescript'
  const kind = options.kind ?? 'both'
  const caseSensitive = options.caseSensitive ?? false
  const limit = options.limit ?? 100
  const needle = caseSensitive ? query : query.toLowerCase()
  const matches: SymbolMatch[] = []
  let definitions = 0
  let usages = 0
  let truncated = false
  const lines = content.split(/\r?\n/)
  const keywords = wordsOf(language)
  const identifier = /[A-Za-z_$][\w$]*/g

  for (let i = 0; i < lines.length && !truncated; i += 1) {
    const line = lines[i]!
    if (!line.trim()) continue
    const definition = extractDefinition(line, language)
    const definitionMatches = definition !== null && matchesQuery(definition.name, needle, caseSensitive)
    if (kind === 'definition' || kind === 'both') {
      if (definition && definitionMatches) {
        if (matches.length >= limit) {
          truncated = true
          break
        }
        definitions += 1
        matches.push({
          name: definition.name,
          role: 'definition',
          symbolKind: definition.symbolKind,
          language,
          file,
          line: i + 1,
          column: definition.index + 1,
          text: line.trim().slice(0, 240),
        })
      }
    }

    if (kind === 'usage' || kind === 'both') {
      for (const token of line.matchAll(identifier)) {
        const name = token[0]
        if (keywords.has(name)) continue
        if (!matchesQuery(name, needle, caseSensitive)) continue
        const start = token.index ?? 0
        if (definition && definitionMatches && start === definition.index) {
          continue
        }
        if (matches.length >= limit) {
          truncated = true
          break
        }
        usages += 1
        matches.push({
          name,
          role: 'usage',
          symbolKind: null,
          language,
          file,
          line: i + 1,
          column: start + 1,
          text: line.trim().slice(0, 240),
        })
      }
    }
  }
  return { matches, truncated, definitions, usages }
}

function matchesQuery(name: string, needle: string, caseSensitive: boolean): boolean {
  return caseSensitive ? name.includes(needle) : name.toLowerCase().includes(needle)
}

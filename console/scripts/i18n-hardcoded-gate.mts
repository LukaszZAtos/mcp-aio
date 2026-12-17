// Gate: no new user-visible text hardcoded in the console.
//
//   npm run i18n:gate
//
// Scans the console UI (`src/`) and the server error messages in `server.ts`
// and `src/server/*.ts`. A finding prints file, line, column and the raw text.
// Allowed exceptions live in `scripts/i18n-allow-hardcoded.json`; every entry
// and path there must carry a non-empty `reason`. Error strings in server files
// are allowed only when they are mapped in `src/server/error-sources.json` (they
// are translated through the catalog when a response is sent). Tests, comments,
// locales and technical values are out of scope.

import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { parse } from '@babel/parser'

const root = process.cwd()
const PL_CHARS = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/
const plWords: Set<string> = new Set(
  (
    JSON.parse(await readFile(join(root, 'scripts', 'i18n-pl-words.json'), 'utf8')) as { words: string[] }
  ).words.map((w) => w.toLowerCase()),
)

interface AllowList {
  entries: Array<{ text: string; reason: string }>
  paths: Array<{ pattern: string; reason: string }>
}
const allow: AllowList = JSON.parse(await readFile(join(root, 'scripts', 'i18n-allow-hardcoded.json'), 'utf8'))
for (const entry of allow.entries) {
  if (!entry.text || !entry.reason?.trim()) throw new Error(`allowlist entry needs text and reason: ${JSON.stringify(entry)}`)
}
for (const path of allow.paths) {
  if (!path.pattern || !path.reason?.trim()) throw new Error(`allowlist path needs pattern and reason: ${JSON.stringify(path)}`)
}
const allowedTexts = new Set(allow.entries.map((e) => e.text.replace(/\s+/g, ' ').trim()))
const allowedPaths = allow.paths.map((p) => ({ re: new RegExp(p.pattern), reason: p.reason }))

// Server error strings that are translated at send time through the catalog.
const translatedErrors = new Set<string>()
const errorSources = JSON.parse(await readFile(join(root, 'src', 'server', 'error-sources.json'), 'utf8')) as Array<[string, string]>
for (const [source] of errorSources) translatedErrors.add(source)

const VALUE_ATTRIBUTES = new Set([
  'className', 'id', 'type', 'role', 'name', 'htmlFor', 'key', 'value', 'pattern', 'autoComplete', 'target', 'rel',
  'href', 'src', 'method', 'action', 'style', 'inputMode', 'tabIndex', 'form', 'encType', 'accept', 'min', 'max',
  'step', 'lang', 'dir', 'slot', 'ref', 'as', 'variant', 'size', 'tone', 'icon', 'stroke', 'fill', 'd', 'viewBox',
  'xmlns', 'focusable',
])
const VISIBLE_ATTRIBUTES = new Set([
  'title', 'placeholder', 'label', 'alt', 'aria-label', 'aria-description', 'aria-roledescription',
  'aria-placeholder', 'aria-valuetext',
])
const STRUCTURAL_KEYS = new Set([
  'id', 'key', 'slug', 'section', 'target', 'type', 'role', 'kind', 'domain', 'action', 'mode', 'variant', 'status',
  'route', 'path', 'href', 'url', 'name', 'param', 'metric',
])
const LOOKUPS = new Set([
  'includes', 'indexOf', 'has', 'get', 'set', 'filter', 'find', 'some', 'every', 'startsWith', 'endsWith', 'test',
  'match', 'split', 'replace', 'querySelector', 'getElementById', 'toLowerCase',
])
const COMPARISONS = new Set(['===', '!==', '==', '!='])
const TYPE_NODES = new Set([
  'TSTypeAnnotation', 'TSTypeAliasDeclaration', 'TSInterfaceDeclaration', 'TSTypeParameterDeclaration',
  'TSTypeReference', 'TSLiteralType', 'TSUnionType', 'TSIntersectionType', 'TSIndexedAccessType',
  'TSAsExpression', 'TSSatisfiesExpression', 'TSTypeParameterInstantiation', 'TSTypeParameter',
])

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&middot;/g, '·').replace(/&hellip;/g, '…')
    .replace(/&times;/g, '×').replace(/&rarr;/g, '→')
}

const hasLetters = (text: string) => /\p{L}{2,}/u.test(text)
const TECH_CALL = /^(var|url|rgb|rgba|hsl|hsla|calc|env|linear-gradient|radial-gradient|translate|translateX|translateY|rotate|scale|matrix|path|polyline|M[0-9 -]|\d+(\.\d+)?\s+\d+(\.\d+)?)/
const CSS_TOKEN = /\b(flex|inline-flex|grid|inline-grid|block|inline-block|hidden|absolute|relative|fixed|sticky|items-|justify-|self-|gap-|space-[xy]-|rounded|border|bg-|text-(xs|sm|base|lg|xl|left|right|center|\[)|font-(mono|bold|medium|semibold|normal)|px-|py-|pt-|pb-|pl-|pr-|w-|h-|min-w|max-w|min-h|max-h|shrink|grow|overflow-|cursor-|transition|hover:|focus:|disabled:|opacity-|z-|top-|left-|right-|bottom-|leading-|tracking-|whitespace-|truncate|uppercase|capitalize|antialiased|select-|pointer-events-|backdrop-|shadow|ring-|outline-|duration-|ease-|animate-|scale-|translate-|inset-|order-|col-|row-|aspect-|object-|fill-|stroke-|divide-)\b/
function isTechnical(trimmed: string): boolean {
  if (TECH_CALL.test(trimmed)) return true
  if (/^--/.test(trimmed)) return true
  if (/[\\/]/.test(trimmed)) return true
  if (/[{};=<>`]/.test(trimmed)) return true
  if (/\b(fs_\w+|tool_\w+|agent_\w+|mcp_\w+|dojo_\w+|SELECT|INSERT|UPDATE|DELETE|CREATE|WHERE|curl|npm|const|return|import|export)\b/.test(trimmed)) return true
  if (/\b(tok\/s|tok\/run|p95|ms\b|tok\b|KB\b|MB\b|GB\b|SHA-256|JSON-RPC|JSON|YAML|MCP|URI|URL|API|SQL|UUID|SSE|UTC|CLI|SDK)\b/.test(trimmed) && !PL_CHARS.test(trimmed)) return true
  if (/^[\d%\-+.,·():\s]+/.test(trimmed) && !PL_CHARS.test(trimmed)) return true
  if (/^np\.\s/.test(trimmed) || /^e\.g\.\s/.test(trimmed)) return true
  if (/^[\w-]+\s*[:·→←]/.test(trimmed) && !PL_CHARS.test(trimmed)) return true
  if (/^(ui-monospace|SFMono|Menlo|monospace|system-ui|sans-serif|serif|Consolas|Courier)/i.test(trimmed)) return true
  if (/^(d3-|image\/|@|\*|#)/.test(trimmed)) return true
  if (/^(aenv_|trc_|agent_|shared\/|agentenv:\/\/|\.[a-z-]+)/.test(trimmed)) return true
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return true
  if (CSS_TOKEN.test(trimmed)) return true
  if (/\bvar\(--/.test(trimmed)) return true
  if (/^[a-z0-9-]+=[^\s]+/.test(trimmed)) return true
  if (/\bapplication\/[a-z0-9.+-]+/.test(trimmed)) return true
  if (/^[a-z]+(-[a-z0-9]+)+$/.test(trimmed)) return true
  if (/(^|[^\p{L}])[a-z]+_[a-z0-9_]+/u.test(trimmed) && !/\s/.test(trimmed)) return true
  return false
}
function isProse(text: string): boolean {
  const trimmed = text.trim()
  if (!hasLetters(trimmed)) return false
  if (isTechnical(trimmed)) return false
  if (PL_CHARS.test(trimmed)) return true
  const words = trimmed.match(/\p{L}+/gu) ?? []
  if (/^(https?:|\/|#|\.\.?\/|data:|application\/|text\/|[a-z]+:[a-z-]+$)/i.test(trimmed)) return false
  if (/^[A-Za-z0-9_$.-]+$/.test(trimmed)) return false
  if (/[{}<>;=]/.test(trimmed) && !/\s/.test(trimmed)) return false
  if (words.length === 1) return plWords.has(words[0]!.toLowerCase())
  return words.length >= 2
}

function attrName(node: any): string | null {
  if (!node || node.type !== 'JSXAttribute') return null
  if (node.name?.type === 'JSXIdentifier') return node.name.name
  if (node.name?.type === 'JSXNamespacedName') return `${node.name.namespace.name}:${node.name.name.name}`
  return null
}

function isValuePosition(node: any, ancestors: any[]): boolean {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const anc = ancestors[i]!
    if (anc.type === 'JSXAttribute') {
      const name = attrName(anc)
      if (name) {
        if (name.startsWith('data-')) return true
        if (name.startsWith('aria-')) return !VISIBLE_ATTRIBUTES.has(name)
        return VALUE_ATTRIBUTES.has(name) && !VISIBLE_ATTRIBUTES.has(name)
      }
    }
    if (anc.type === 'TSTypeAnnotation' || anc.type === 'TSTypeAliasDeclaration' || TYPE_NODES.has(anc.type)) return true
  }
  const parent = ancestors[ancestors.length - 1]
  if (!parent) return false
  if (parent.type === 'BinaryExpression' && COMPARISONS.has(parent.operator)) return true
  if (parent.type === 'SwitchCase' && parent.test === node) return true
  if ((parent.type === 'ObjectProperty' || parent.type === 'ObjectMethod' || parent.type === 'ClassProperty') && parent.key === node) return true
  if (parent.type === 'MemberExpression' && parent.property === node) return true
  if (parent.type === 'ImportDeclaration' || parent.type === 'ExportNamedDeclaration' || parent.type === 'ExportAllDeclaration') return true
  if (parent.type === 'ObjectProperty' && parent.value === node) {
    const key = parent.key?.type === 'Identifier' ? parent.key.name : parent.key?.type === 'StringLiteral' ? parent.key.value : null
    if (key && STRUCTURAL_KEYS.has(key)) return true
  }
  if (parent.type === 'CallExpression' || parent.type === 'OptionalCallExpression') {
    if (parent.arguments?.includes(node)) {
      const callee = parent.callee
      if (callee?.type === 'MemberExpression' && !callee.computed && LOOKUPS.has(callee.property?.name)) return true
      if (callee?.type === 'Identifier' && ['require', 'fetch', 'RegExp', 'import'].includes(callee.name)) return true
    }
  }
  if (parent.type === 'TemplateLiteral') {
    for (let i = ancestors.length - 2; i >= 0; i--) {
      if (ancestors[i].type === 'JSXAttribute') return true
    }
  }
  return false
}

function isErrorContext(node: any, ancestors: any[]): boolean {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const anc = ancestors[i]!
    if (anc.type === 'ObjectProperty') {
      const key = anc.key?.type === 'Identifier' ? anc.key.name : anc.key?.type === 'StringLiteral' ? anc.key.value : null
      if (key === 'error') return true
    }
    if (anc.type === 'NewExpression' && anc.callee?.type === 'Identifier' && anc.callee.name === 'Error') return true
    if (anc.type === 'CallExpression' && anc.callee?.type === 'MemberExpression' && !anc.callee.computed) {
      if (['min', 'max', 'refine', 'regex', 'length'].includes(anc.callee.property?.name) && !anc.arguments?.includes(node)) {
        // The literal is one of the call arguments, usually the message (2nd).
        if (anc.arguments?.indexOf(node) >= 1) return true
      }
    }
  }
  return false
}

interface Finding {
  file: string
  line: number
  column: number
  text: string
}
const findings: Finding[] = []

function addFinding(file: string, node: any, text: string): void {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (!normalized || allowedTexts.has(normalized)) return
  const rel = relative(root, file).replace(/\\/g, '/')
  if (allowedPaths.some((p) => p.re.test(rel))) return
  findings.push({ file: rel, line: node.loc?.start.line ?? 0, column: (node.loc?.start.column ?? 0) + 1, text: normalized })
}

async function scanFile(file: string, text: string, serverMode: boolean): Promise<void> {
  const isTsx = file.endsWith('.tsx')
  const ast = parse(text, {
    sourceType: 'module',
    plugins: isTsx ? ['typescript', 'jsx', 'decorators-legacy'] : ['typescript', 'decorators-legacy'],
  })
  const visit = (node: any, ancestors: any[]): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) visit(child, ancestors)
      return
    }
    if (typeof node.type !== 'string') return
    if (node.type === 'JSXText') {
      const value = decodeEntities(node.value)
      if (value.trim() && isProse(value) && !isTechnical(value.trim())) addFinding(file, node, value)
      return
    }
    if (node.type === 'StringLiteral' || node.type === 'JSXAttribute') {
      // JSXAttribute handled by its child literal below.
    }
    if (node.type === 'StringLiteral') {
      if (isValuePosition(node, ancestors)) return
      if (serverMode) {
        if (!isErrorContext(node, ancestors)) return
        const normalized = node.value.replace(/\s+/g, ' ').trim()
        if (!isProse(normalized) && !/^[A-Z][a-z]+ [a-z]/.test(normalized)) return
        if (translatedErrors.has(normalized)) return
        addFinding(file, node, normalized)
        return
      }
      if (isProse(node.value) && !isTechnical(node.value.trim())) addFinding(file, node, node.value)
      return
    }
    if (node.type === 'TemplateLiteral') {
      if (isValuePosition(node, ancestors)) return
      let textValue = ''
      for (let i = 0; i < node.quasis.length; i++) {
        textValue += node.quasis[i].value.cooked ?? node.quasis[i].value.raw
        if (i < node.expressions.length) textValue += '{0}'
      }
      if (serverMode) {
        if (!isErrorContext(node, ancestors)) return
        const normalized = textValue.replace(/\s+/g, ' ').trim()
        if (!isProse(normalized)) return
        if (translatedErrors.has(normalized)) return
        addFinding(file, node, normalized)
        return
      }
      if (isProse(textValue) && !isTechnical(textValue.trim())) addFinding(file, node, textValue)
      return
    }
    const next = [...ancestors, node]
    for (const key of Object.keys(node)) {
      if (['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments'].includes(key)) continue
      const child = node[key]
      if (child && typeof child === 'object') visit(child, next)
    }
  }
  visit(ast.program, [])
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['locales', 'node_modules', '__tests__', 'tests'].includes(entry.name)) continue
      if (entry.name === 'server') continue // checked only through error messages below
      out.push(...(await walk(path)))
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') && entry.name !== 'i18n.ts') {
      out.push(path)
    }
  }
  return out
}

const uiFiles = await walk(join(root, 'src'))
for (const file of uiFiles) await scanFile(file, await readFile(file, 'utf8'), false)
await scanFile(join(root, 'server.ts'), await readFile(join(root, 'server.ts'), 'utf8'), true)
for (const entry of await readdir(join(root, 'src', 'server'), { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.ts') || entry.name === 'error-i18n.ts' || entry.name === 'i18n-server.ts') continue
  const file = join(root, 'src', 'server', entry.name)
  await scanFile(file, await readFile(file, 'utf8'), true)
}

findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
for (const f of findings) process.stdout.write(`${f.file}:${f.line}:${f.column}: ${f.text}\n`)
process.stdout.write(
  findings.length === 0
    ? `i18n hardcoded gate: OK (${uiFiles.length} UI files + server files, ${allowedTexts.size} allowlisted texts, ${allowedPaths.length} allowlisted paths)\n`
    : `i18n hardcoded gate: FAIL, ${findings.length} hardcoded text(s). Move each text to the catalog or add it with a reason to scripts/i18n-allow-hardcoded.json.\n`,
)
process.exit(findings.length === 0 ? 0 : 1)

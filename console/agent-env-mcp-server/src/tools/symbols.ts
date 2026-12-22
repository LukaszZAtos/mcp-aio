import { readFile, stat } from 'node:fs/promises'
import { relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { GitService } from '../git/service.js'
import type { ArtifactSpillStore } from '../store/artifacts.js'
import {
  analyzeCodeHealth,
  CODE_HEALTH_ACTIONS,
  CODE_HEALTH_COMPLEXITY_THRESHOLD,
  CODE_HEALTH_DEFAULT_MAX_FINDINGS,
  CODE_HEALTH_MAX_FINDINGS,
  type CodeHealthAction,
} from '../lib/code-health.js'
import {
  CODE_INTEL_MAX_DEPTH,
  CODE_INTEL_MAX_LIMIT,
  CodeIndex,
  analyzeSourceContent,
  collectCodeSourceFiles,
  enclosingDefinitionForLine,
  importedTargets,
  isTestFile,
  matchesImportedTarget,
  parseUnifiedDiff,
  readCodeFile,
  stripCodeExtension,
  testNameCore,
  type CodeDefinition,
  type SourceFileAnalysis,
  type TraceHit,
} from '../lib/code-intel.js'
import { resolveInsideReal, toPosix, walk } from '../lib/fsx.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { languageForExtension, searchSymbolsInContent, type SymbolMatch } from '../lib/symbol-search.js'

const MAX_FILE_BYTES = 512 * 1024
const MAX_FILES = 2_000
const MAX_MATCHES = 200

const symbolMatchSchema = z.object({
  name: z.string(),
  role: z.enum(['definition', 'usage']),
  symbolKind: z.string().nullable(),
  language: z.enum(['typescript', 'javascript', 'python']),
  file: z.string(),
  line: z.number(),
  column: z.number(),
  text: z.string(),
})

const symbolOutputSchema = z.object({
  query: z.string(),
  scope: z.enum(['workspace', 'sandbox']),
  path: z.string(),
  kind: z.enum(['definition', 'usage', 'both']),
  language: z.enum(['auto', 'typescript', 'javascript', 'python']),
  filesScanned: z.number(),
  count: z.number(),
  truncated: z.boolean(),
  matches: z.array(symbolMatchSchema),
  warnings: z.array(z.string()),
})

const symbolKindSchema = z.enum([
  'function', 'class', 'interface', 'type', 'enum', 'namespace', 'const', 'variable', 'method', 'module',
])
const sourceLanguageSchema = z.enum(['typescript', 'javascript', 'python'])

const traceSymbolSchema = z.object({
  name: z.string(),
  kind: symbolKindSchema,
  file: z.string(),
  line: z.number(),
  endLine: z.number(),
  language: sourceLanguageSchema,
  container: z.string().nullable(),
})

const traceHitSchema = traceSymbolSchema.extend({
  depth: z.number(),
  callLine: z.number(),
  relation: z.enum(['call', 'method', 'new', 'extends', 'static']),
})

const paginationEntrySchema = z.object({
  offset: z.number(),
  limit: z.number(),
  total: z.number(),
  returned: z.number(),
  hasMore: z.boolean(),
  nextOffset: z.number().nullable(),
})

const unsupportedScanSchema = z.object({
  fileCount: z.number(),
  languages: z.array(z.string()),
})

const symbolTraceOutputSchema = z.object({
  symbol: z.string(),
  scope: z.enum(['workspace', 'sandbox']),
  path: z.string(),
  direction: z.enum(['callers', 'callees', 'both']),
  depth: z.number(),
  limit: z.number(),
  offset: z.number(),
  filesScanned: z.number(),
  found: z.boolean(),
  traceable: z.boolean(),
  definitions: z.array(traceSymbolSchema),
  counts: z.object({
    definitions: z.number(),
    callers: z.number(),
    callees: z.number(),
  }),
  callers: z.array(traceHitSchema).optional(),
  callees: z.array(traceHitSchema).optional(),
  pagination: z.object({
    callers: paginationEntrySchema.optional(),
    callees: paginationEntrySchema.optional(),
  }),
  truncated: z.boolean(),
  unsupported: unsupportedScanSchema,
  warnings: z.array(z.string()),
  note: z.string(),
  message: z.string(),
})

const impactSymbolSchema = z.object({
  name: z.string(),
  kind: symbolKindSchema,
  file: z.string(),
  line: z.number(),
  endLine: z.number(),
})

const impactChangedFileSchema = z.object({
  path: z.string(),
  status: z.enum(['added', 'modified', 'deleted', 'renamed']),
  additions: z.number(),
  deletions: z.number(),
  language: sourceLanguageSchema.nullable(),
  symbols: z.array(z.string()),
})

const impactTestSchema = z.object({
  path: z.string(),
  reason: z.enum(['imports_changed_file', 'changed_test_file', 'matching_name']),
  targets: z.array(z.string()),
})

const impactUnmappedSchema = z.object({
  file: z.string(),
  reason: z.string(),
})

const impactMappingSchema = z.enum([
  'mapped',
  'no_changes',
  'not_a_git_repo',
  'unsupported_language',
  'deleted_only',
  'no_symbols_mapped',
])

const codeImpactOutputSchema = z.object({
  source: z.enum(['working', 'staged', 'range']),
  range: z.string().nullable(),
  staged: z.boolean(),
  path: z.string(),
  isRepo: z.boolean(),
  mapped: z.boolean(),
  noMapping: z.boolean(),
  mapping: impactMappingSchema,
  message: z.string(),
  filesScanned: z.number(),
  changedFiles: z.array(impactChangedFileSchema),
  affectedSymbols: z.array(impactSymbolSchema),
  affectedFiles: z.array(z.string()),
  tests: z.array(impactTestSchema),
  unsupportedFiles: z.array(z.string()),
  unmappedReasons: z.array(impactUnmappedSchema),
  counts: z.object({
    changedFiles: z.number(),
    affectedSymbols: z.number(),
    affectedFiles: z.number(),
    tests: z.number(),
  }),
  pagination: z.object({
    changedFiles: paginationEntrySchema,
    affectedSymbols: paginationEntrySchema,
    affectedFiles: paginationEntrySchema,
    tests: paginationEntrySchema,
  }),
  truncated: z.boolean(),
  warnings: z.array(z.string()),
  note: z.string(),
})

const TRACE_NOTE =
  'Static name-based approximation for TypeScript, JavaScript and Python only; no type inference or language server. Unsupported languages are reported, not guessed.'

const IMPACT_NOTE =
  'Static diff mapping with relative-import scanning and filename heuristics; no type inference or test runner. Verify candidate tests before relying on them.'

const CODE_HEALTH_NOTE =
  'Static heuristics for TypeScript, JavaScript and Python only; no language server, type inference, execution or automatic edit. Findings are hints and can be false positives in dynamic code; verify before changing code.'

const codeHealthRelatedSchema = z.object({
  file: z.string(),
  line: z.number(),
  symbol: z.string().nullable(),
})

const codeHealthFindingSchema = z.object({
  rule: z.enum(['dead_code', 'duplication', 'cycles', 'complexity']),
  kind: z.string(),
  severity: z.enum(['low', 'medium', 'high']),
  file: z.string(),
  line: z.number(),
  endLine: z.number().nullable(),
  symbol: z.string().nullable(),
  metric: z.number().nullable(),
  message: z.string(),
  related: z.array(codeHealthRelatedSchema),
  hintOnly: z.boolean(),
})

const codeHealthOutputSchema = z.object({
  action: z.enum(['dead_code', 'duplication', 'cycles', 'complexity']),
  changedSince: z.string().nullable(),
  changedFilesCount: z.number(),
  filesScanned: z.number(),
  linesScanned: z.number(),
  bytesScanned: z.number(),
  complexityThreshold: z.number().nullable(),
  findings: z.array(codeHealthFindingSchema),
  counts: z.object({ findings: z.number() }),
  truncated: z.boolean(),
  warnings: z.array(z.string()),
  note: z.string(),
  message: z.string(),
  artifactId: z.string().optional(),
  artifactUri: z.string().optional(),
  artifactRead: z.string().optional(),
  artifactGrep: z.string().optional(),
  artifactBytes: z.number().optional(),
  savedChars: z.number().optional(),
  savedEstimatedTokens: z.number().optional(),
  _untrustedContent: z.record(z.string(), z.unknown()).optional(),
})

async function changedFilesSince(config: Config, git: GitService, ref: string): Promise<Set<string>> {
  const cleaned = ref.trim()
  if (!cleaned || cleaned.length > 200 || cleaned.startsWith('-') || cleaned.includes('..') || !/^[A-Za-z0-9_./~^@{}+-]+$/.test(cleaned)) {
    throw new Error('INVALID_ARGUMENTS: changedSince must be a simple git ref such as HEAD~1 or main, without ranges or leading dashes.')
  }
  if (!(await git.isRepo())) {
    throw new Error('NOT_A_GIT_REPO: changedSince needs a Git repository in the workspace.')
  }
  const paths = new Set<string>()
  for (const options of [{ range: `${cleaned}..HEAD` }, { staged: true }, {}] as const) {
    const diff = await git.rangeDiff(options)
    for (const change of parseUnifiedDiff(diff)) {
      paths.add(change.path)
      if (change.oldPath) paths.add(change.oldPath)
    }
  }
  return paths
}

export interface SymbolToolOptions {
  artifacts?: ArtifactSpillStore
  context?: { sessionId: string; agent: string; ownerId?: string | null }
}

function rootFor(config: Config, scope: 'workspace' | 'sandbox'): string {
  return scope === 'sandbox' ? config.sandboxDir : config.workspaceDir
}

function paginate<T>(
  items: T[],
  offset: number,
  limit: number,
): { items: T[]; meta: { offset: number; limit: number; total: number; returned: number; hasMore: boolean; nextOffset: number | null } } {
  const total = items.length
  const sliced = items.slice(offset, offset + limit)
  const consumed = offset + sliced.length
  const hasMore = consumed < total
  return {
    items: sliced,
    meta: {
      offset,
      limit,
      total,
      returned: sliced.length,
      hasMore,
      nextOffset: hasMore ? consumed : null,
    },
  }
}

function tracePublic(hit: TraceHit): z.infer<typeof traceHitSchema> {
  return {
    name: hit.name,
    kind: hit.kind,
    file: hit.file,
    line: hit.line,
    endLine: hit.endLine,
    language: hit.language,
    container: hit.container,
    depth: hit.depth,
    callLine: hit.callLine,
    relation: hit.relation,
  }
}

function definitionPublic(def: CodeDefinition): z.infer<typeof traceSymbolSchema> {
  return {
    name: def.name,
    kind: def.kind,
    file: def.file,
    line: def.line,
    endLine: def.endLine,
    language: def.language,
    container: def.container,
  }
}

function languageForPath(path: string): 'typescript' | 'javascript' | 'python' | null {
  const dot = path.lastIndexOf('.')
  return languageForExtension(dot >= 0 ? path.slice(dot) : '')
}

function impactBase(args: {
  source: 'working' | 'staged' | 'range'
  range: string | null
  staged: boolean
  path: string
  isRepo: boolean
  filesScanned: number
  mapping: z.infer<typeof impactMappingSchema>
  message: string
  warnings: string[]
}): z.infer<typeof codeImpactOutputSchema> {
  const emptyPagination = (offset: number, limit: number) => ({
    offset,
    limit,
    total: 0,
    returned: 0,
    hasMore: false,
    nextOffset: null,
  })
  return {
    source: args.source,
    range: args.range,
    staged: args.staged,
    path: args.path,
    isRepo: args.isRepo,
    mapped: false,
    noMapping: true,
    mapping: args.mapping,
    message: args.message,
    filesScanned: args.filesScanned,
    changedFiles: [],
    affectedSymbols: [],
    affectedFiles: [],
    tests: [],
    unsupportedFiles: [],
    unmappedReasons: [],
    counts: { changedFiles: 0, affectedSymbols: 0, affectedFiles: 0, tests: 0 },
    pagination: {
      changedFiles: emptyPagination(0, 1),
      affectedSymbols: emptyPagination(0, 1),
      affectedFiles: emptyPagination(0, 1),
      tests: emptyPagination(0, 1),
    },
    truncated: false,
    warnings: args.warnings,
    note: IMPACT_NOTE,
  }
}

export function registerSymbolTools(server: McpServer, config: Config, git: GitService, options?: SymbolToolOptions): void {
  server.registerTool(
    'symbol_search',
    {
      title: 'Search symbol definitions and usages in source files',
      description:
        'Find definitions and usages of a symbol in TypeScript, JavaScript and Python files without running any code. Use fs_grep for plain text and agent_efficiency_symbol_skeleton for one-file outlines.',
      inputSchema: z.object({
        query: z.string().min(1).max(200),
        path: z.string().min(1).max(400).optional().default('.'),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        kind: z.enum(['definition', 'usage', 'both']).optional().default('both'),
        language: z.enum(['auto', 'typescript', 'javascript', 'python']).optional().default('auto'),
        caseSensitive: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(MAX_MATCHES).optional().default(100),
      }),
      outputSchema: symbolOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const root = rootFor(config, args.scope)
        const target = await resolveInsideReal(root, args.path)
        const info = await stat(target)
        const files: Array<{ abs: string; rel: string; language: 'typescript' | 'javascript' | 'python' }> = []
        const warnings: string[] = []

        if (info.isFile()) {
          const language = languageForExtension(target.slice(target.lastIndexOf('.')))
          if (!language) return fail(`Unsupported source file "${args.path}". Use .ts, .tsx, .js, .jsx, .mts, .mjs, .cts, .cjs or .py.`)
          files.push({ abs: target, rel: toPosix(relative(root, target)), language })
        } else if (info.isDirectory()) {
          const entries = await walk(target, {
            depth: 12,
            limit: MAX_FILES + 1,
            ignore: ['node_modules', '.git', 'dist', 'dist-server', 'coverage', '__pycache__', '.venv', 'venv', 'build'],
          })
          if (entries.length > MAX_FILES) warnings.push(`Directory scan stopped at ${MAX_FILES} entries.`)
          for (const entry of entries.slice(0, MAX_FILES)) {
            if (entry.type !== 'file') continue
            const dot = entry.path.lastIndexOf('.')
            const language = languageForExtension(dot >= 0 ? entry.path.slice(dot) : '')
            if (!language) continue
            if (args.language !== 'auto' && language !== args.language) continue
            const abs = await resolveInsideReal(target, entry.path)
            files.push({ abs, rel: toPosix(relative(root, abs)), language })
          }
        } else {
          return fail(`Path "${args.path}" is neither a file nor a directory.`)
        }

        let matches: SymbolMatch[] = []
        let truncated = false
        let filesScanned = 0
        for (const file of files) {
          if (args.language !== 'auto' && file.language !== args.language) continue
          const fileInfo = await stat(file.abs).catch(() => null)
          if (!fileInfo || !fileInfo.isFile()) continue
          if (fileInfo.size > MAX_FILE_BYTES) {
            warnings.push(`Skipped ${file.rel}: file is larger than ${MAX_FILE_BYTES} bytes.`)
            continue
          }
          const content = await readFile(file.abs, 'utf8').catch(() => null)
          if (content === null || content.includes('\0')) continue
          filesScanned += 1
          const remaining = args.limit - matches.length
          if (remaining <= 0) {
            truncated = true
            break
          }
          const result = searchSymbolsInContent(file.rel, content, args.query, {
            kind: args.kind,
            language: file.language,
            caseSensitive: args.caseSensitive,
            limit: remaining,
          })
          matches = matches.concat(result.matches)
          if (result.truncated) {
            truncated = true
            break
          }
        }
        if (matches.length > args.limit) {
          matches = matches.slice(0, args.limit)
          truncated = true
        }
        return okJson({
          query: args.query,
          scope: args.scope,
          path: args.path,
          kind: args.kind,
          language: args.language,
          filesScanned,
          count: matches.length,
          truncated,
          matches,
          warnings,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'symbol_trace',
    {
      title: 'Trace callers and callees of a symbol in source files',
      description:
        'Trace callers and callees of a function, class or method in TypeScript, JavaScript and Python files with bounded depth and pagination. Read-only static analysis; use symbol_search for definitions and usages and code_impact for diff impact.',
      inputSchema: z.object({
        symbol: z.string().min(1).max(200),
        path: z.string().min(1).max(400).optional().default('.'),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        language: z.enum(['auto', 'typescript', 'javascript', 'python']).optional().default('auto'),
        direction: z.enum(['callers', 'callees', 'both']).optional().default('both'),
        depth: z.number().int().min(1).max(CODE_INTEL_MAX_DEPTH).optional().default(2),
        limit: z.number().int().min(1).max(CODE_INTEL_MAX_LIMIT).optional().default(50),
        offset: z.number().int().min(0).max(10_000).optional().default(0),
      }),
      outputSchema: symbolTraceOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const root = rootFor(config, args.scope)
        const scan = await collectCodeSourceFiles(root, args.path, {
          language: args.language,
          tool: 'symbol_trace',
        })
        const warnings = [...scan.warnings]
        const analyses: SourceFileAnalysis[] = []
        let filesScanned = 0
        for (const file of scan.files) {
          const content = await readCodeFile(file, warnings)
          if (content === null) continue
          filesScanned += 1
          analyses.push(analyzeSourceContent(file.rel, content, file.language))
        }
        const index = new CodeIndex(analyses)
        const result = index.trace(args.symbol, { depth: args.depth, direction: args.direction })
        const definitions = result.definitions.map(definitionPublic)
        const wantCallers = args.direction === 'callers' || args.direction === 'both'
        const wantCallees = args.direction === 'callees' || args.direction === 'both'
        const callersPage = wantCallers ? paginate(result.callers, args.offset, args.limit) : null
        const calleesPage = wantCallees ? paginate(result.callees, args.offset, args.limit) : null
        const truncated = Boolean(
          scan.entriesTruncated ||
            result.exploreTruncated ||
            callersPage?.meta.hasMore ||
            calleesPage?.meta.hasMore,
        )
        let message: string
        if (!result.found) {
          message = `No definition of "${args.symbol}" found in ${filesScanned} scanned file(s).`
        } else if (!result.traceable) {
          message = `Found ${definitions.length} definition(s) of "${args.symbol}", but none is a traceable function, class or method.`
        } else {
          const callerCount = callersPage ? callersPage.meta.total : result.callers.length
          const calleeCount = calleesPage ? calleesPage.meta.total : result.callees.length
          message = `Traced "${args.symbol}" to depth ${args.depth}: ${callerCount} caller(s) and ${calleeCount} callee(s) from ${definitions.length} definition(s).`
        }
        const output: z.infer<typeof symbolTraceOutputSchema> = {
          symbol: args.symbol,
          scope: args.scope,
          path: args.path,
          direction: args.direction,
          depth: args.depth,
          limit: args.limit,
          offset: args.offset,
          filesScanned,
          found: result.found,
          traceable: result.traceable,
          definitions,
          counts: {
            definitions: definitions.length,
            callers: result.callers.length,
            callees: result.callees.length,
          },
          pagination: {
            ...(callersPage ? { callers: callersPage.meta } : {}),
            ...(calleesPage ? { callees: calleesPage.meta } : {}),
          },
          truncated,
          unsupported: {
            fileCount: scan.unsupportedFileCount,
            languages: scan.unsupportedLanguages,
          },
          warnings,
          note: TRACE_NOTE,
          message,
        }
        if (callersPage) output.callers = callersPage.items.map(tracePublic)
        if (calleesPage) output.callees = calleesPage.items.map(tracePublic)
        return okJson(output)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'code_impact',
    {
      title: 'Map a git diff or revset range to symbols, files and likely tests',
      description:
        'Map a working-tree diff, staged diff or git revset range to affected TypeScript, JavaScript and Python symbols, dependent files and likely tests. Read-only static analysis; returns a clear no-mapping reason when it cannot tell.',
      inputSchema: z.object({
        range: z.string().min(1).max(200).optional(),
        staged: z.boolean().optional().default(false),
        path: z.string().min(1).max(400).optional().default('.'),
        limit: z.number().int().min(1).max(CODE_INTEL_MAX_LIMIT).optional().default(50),
        offset: z.number().int().min(0).max(10_000).optional().default(0),
      }),
      outputSchema: codeImpactOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const range = args.range?.trim() ?? null
        if (range && args.staged) {
          return fail('INVALID_INPUT: pass either range or staged, not both.')
        }
        const source: 'working' | 'staged' | 'range' = range ? 'range' : args.staged ? 'staged' : 'working'
        const warnings: string[] = []
        if (!(await git.isRepo())) {
          return okJson(
            impactBase({
              source,
              range,
              staged: args.staged,
              path: args.path,
              isRepo: false,
              filesScanned: 0,
              mapping: 'not_a_git_repo',
              message: 'No mapping: the workspace is not a git repository, so there is no diff to map.',
              warnings,
            }),
          )
        }
        const diffText = await git.rangeDiff({
          ...(range ? { range } : {}),
          staged: args.staged,
          path: args.path,
        })
        const changes = parseUnifiedDiff(diffText)
        if (changes.length === 0) {
          return okJson(
            impactBase({
              source,
              range,
              staged: args.staged,
              path: args.path,
              isRepo: true,
              filesScanned: 0,
              mapping: 'no_changes',
              message:
                source === 'range'
                  ? `No mapping: range "${range}" has no changes for path "${args.path}".`
                  : `No mapping: no ${source === 'staged' ? 'staged' : 'working-tree'} changes for path "${args.path}".`,
              warnings,
            }),
          )
        }

        const supportedFiles = await collectCodeSourceFiles(config.workspaceDir, '.', {
          language: 'auto',
          tool: 'code_impact',
        })
        warnings.push(...supportedFiles.warnings)
        const contentCache = new Map<string, string | null>()
        const scanFile = async (rel: string, abs: string, language: 'typescript' | 'javascript' | 'python') => {
          if (!contentCache.has(rel)) {
            contentCache.set(rel, await readCodeFile({ abs, rel }, warnings))
          }
          const content = contentCache.get(rel) ?? null
          if (content === null) return null
          return analyzeSourceContent(rel, content, language)
        }

        const symbolMap = new Map<string, z.infer<typeof impactSymbolSchema>>()
        const changedFiles: Array<z.infer<typeof impactChangedFileSchema>> = []
        let mappedChangedFiles = 0
        const unsupportedFiles: string[] = []
        const unmappedReasons: Array<z.infer<typeof impactUnmappedSchema>> = []
        const changedTargets: Array<{ path: string; noExt: string }> = []
        const changedPaths = new Set<string>()
        const changedTestPaths = new Set<string>()

        for (const change of changes) {
          changedPaths.add(change.path)
          const language = languageForPath(change.path)
          const entry: z.infer<typeof impactChangedFileSchema> = {
            path: change.path,
            status: change.status,
            additions: change.additions,
            deletions: change.deletions,
            language,
            symbols: [],
          }
          if (!language) {
            unsupportedFiles.push(change.path)
            unmappedReasons.push({ file: change.path, reason: 'unsupported_language' })
            changedFiles.push(entry)
            continue
          }
          changedTargets.push({ path: change.path, noExt: stripCodeExtension(change.path) })
          if (change.status === 'deleted') {
            unmappedReasons.push({ file: change.path, reason: 'deleted_file' })
            changedFiles.push(entry)
            if (isTestFile(change.path, language)) changedTestPaths.add(change.path)
            continue
          }
          let analysis: SourceFileAnalysis | null = null
          try {
            const abs = await resolveInsideReal(config.workspaceDir, change.path)
            const rel = toPosix(relative(supportedFiles.root, abs))
            analysis = await scanFile(rel, abs, language)
          } catch {
            analysis = null
          }
          if (!analysis) {
            unmappedReasons.push({ file: change.path, reason: 'file_not_readable' })
            changedFiles.push(entry)
            continue
          }
          const mappedDefs = new Map<string, CodeDefinition>()
          for (const line of change.changedLines) {
            const def = enclosingDefinitionForLine(analysis.defs, change.path, line)
            if (def) mappedDefs.set(`${def.file}:${def.line}:${def.name}`, def)
          }
          if (mappedDefs.size === 0) {
            const reason = change.changedLines.length === 0 ? 'no_line_hunks' : 'no_symbols_mapped'
            unmappedReasons.push({ file: change.path, reason })
            changedFiles.push(entry)
          } else {
            const names = new Set<string>()
            for (const def of mappedDefs.values()) {
              names.add(def.name)
              symbolMap.set(`${def.file}:${def.line}:${def.name}`, {
                name: def.name,
                kind: def.kind,
                file: def.file,
                line: def.line,
                endLine: def.endLine,
              })
            }
            entry.symbols = [...names].sort()
            mappedChangedFiles += 1
            changedFiles.push(entry)
          }
          if (isTestFile(change.path, language)) changedTestPaths.add(change.path)
        }

        const unmappedChanged = mappedChangedFiles < changes.length
        const hasMappedSymbols = symbolMap.size > 0
        const onlyUnsupported = changes.every((change) => !languageForPath(change.path))
        if (!hasMappedSymbols) {
          const mapping: z.infer<typeof impactMappingSchema> = onlyUnsupported
            ? 'unsupported_language'
            : changes.every((change) => change.status === 'deleted')
              ? 'deleted_only'
              : 'no_symbols_mapped'
          const languageLabels = [
            ...new Set(
              unsupportedFiles
                .map((file) => file.slice(file.lastIndexOf('.') + 1).toUpperCase())
                .filter(Boolean),
            ),
          ].sort()
          const message =
            mapping === 'unsupported_language'
              ? `No mapping: ${unsupportedFiles.length} changed file(s) use languages outside TypeScript, JavaScript and Python (${languageLabels.join(', ') || 'other'}). code_impact does not guess symbols for unsupported languages.`
              : mapping === 'deleted_only'
                ? `No mapping: all ${changes.length} changed file(s) are deleted, so there is no current symbol definition to map.`
                : `No mapping: ${changes.length} changed file(s) matched no function, class or method definition in ${args.path}.`
          const base = impactBase({
            source,
            range,
            staged: args.staged,
            path: args.path,
            isRepo: true,
            filesScanned: contentCache.size,
            mapping,
            message,
            warnings,
          })
          const changedPage = paginate(changedFiles, args.offset, args.limit)
          const emptyMeta = paginate([], args.offset, args.limit).meta
          return okJson({
            ...base,
            changedFiles: changedPage.items,
            unsupportedFiles: unsupportedFiles.slice(0, CODE_INTEL_MAX_LIMIT),
            unmappedReasons: unmappedReasons.slice(0, CODE_INTEL_MAX_LIMIT),
            counts: {
              changedFiles: changedFiles.length,
              affectedSymbols: 0,
              affectedFiles: 0,
              tests: 0,
            },
            pagination: {
              changedFiles: changedPage.meta,
              affectedSymbols: emptyMeta,
              affectedFiles: emptyMeta,
              tests: emptyMeta,
            },
            truncated: changedPage.meta.hasMore,
          })
        }

        const dependentFiles = new Set<string>()
        interface TestHint {
          path: string
          reason: 'imports_changed_file' | 'changed_test_file' | 'matching_name'
          targets: Set<string>
        }
        const testMap = new Map<string, TestHint>()
        const addTest = (
          path: string,
          reason: TestHint['reason'],
          targets: string[],
        ): void => {
          const existing = testMap.get(path)
          if (!existing) {
            testMap.set(path, { path, reason, targets: new Set(targets.slice(0, 5)) })
            return
          }
          const rank = { imports_changed_file: 0, changed_test_file: 1, matching_name: 2 } as const
          if (rank[reason] < rank[existing.reason]) existing.reason = reason
          for (const target of targets.slice(0, 5)) {
            if (existing.targets.size >= 5) break
            existing.targets.add(target)
          }
        }
        for (const path of changedTestPaths) addTest(path, 'changed_test_file', [path])

        for (const file of supportedFiles.files) {
          const content = contentCache.has(file.rel)
            ? contentCache.get(file.rel) ?? null
            : await readCodeFile(file, warnings)
          if (!contentCache.has(file.rel)) contentCache.set(file.rel, content)
          if (content === null) continue
          const imports = importedTargets(content, file.rel, file.language)
          const matchedTargets = changedTargets
            .filter((target) => matchesImportedTarget(imports, target.noExt))
            .map((target) => target.path)
          const testFile = isTestFile(file.rel, file.language)
          if (matchedTargets.length > 0) {
            if (testFile) {
              addTest(file.rel, 'imports_changed_file', matchedTargets)
            } else if (!changedPaths.has(file.rel)) {
              dependentFiles.add(file.rel)
            }
            continue
          }
          if (testFile && !testMap.has(file.rel)) {
            const core = testNameCore(file.rel, file.language)
            if (core.length >= 3) {
              const namedTargets = changedTargets
                .filter((target) => {
                  const stem = (target.noExt.split('/').pop() ?? target.noExt).toLowerCase()
                  return stem.length >= 3 && (stem === core || core.includes(stem) || stem.includes(core))
                })
                .map((target) => target.path)
              if (namedTargets.length > 0) addTest(file.rel, 'matching_name', namedTargets)
            }
          }
        }

        const affectedSymbols = [...symbolMap.values()].sort(
          (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.name.localeCompare(b.name),
        )
        const affectedFiles = [...new Set([...changes.map((change) => change.path), ...dependentFiles])].sort()
        const tests = [...testMap.values()]
          .map((hint) => ({
            path: hint.path,
            reason: hint.reason,
            targets: [...hint.targets].sort(),
          }))
          .sort((a, b) => {
            const rank = { imports_changed_file: 0, changed_test_file: 1, matching_name: 2 } as const
            return rank[a.reason] - rank[b.reason] || a.path.localeCompare(b.path)
          })

        const changedPage = paginate(changedFiles, args.offset, args.limit)
        const symbolPage = paginate(affectedSymbols, args.offset, args.limit)
        const filesPage = paginate(affectedFiles, args.offset, args.limit)
        const testsPage = paginate(tests, args.offset, args.limit)
        const truncated =
          changedPage.meta.hasMore ||
          symbolPage.meta.hasMore ||
          filesPage.meta.hasMore ||
          testsPage.meta.hasMore
        if (unmappedChanged) {
          warnings.push(
            `${unmappedReasons.length} changed file(s) were unmapped; see unmappedReasons.`,
          )
        }
        const output: z.infer<typeof codeImpactOutputSchema> = {
          source,
          range,
          staged: args.staged,
          path: args.path,
          isRepo: true,
          mapped: true,
          noMapping: false,
          mapping: 'mapped',
          message: `Mapped ${changedFiles.length} changed file(s) to ${affectedSymbols.length} symbol(s), ${affectedFiles.length} affected file(s) and ${tests.length} likely test(s).`,
          filesScanned: contentCache.size,
          changedFiles: changedPage.items,
          affectedSymbols: symbolPage.items,
          affectedFiles: filesPage.items,
          tests: testsPage.items,
          unsupportedFiles: unsupportedFiles.slice(0, CODE_INTEL_MAX_LIMIT),
          unmappedReasons: unmappedReasons.slice(0, CODE_INTEL_MAX_LIMIT),
          counts: {
            changedFiles: changedFiles.length,
            affectedSymbols: affectedSymbols.length,
            affectedFiles: affectedFiles.length,
            tests: tests.length,
          },
          pagination: {
            changedFiles: changedPage.meta,
            affectedSymbols: symbolPage.meta,
            affectedFiles: filesPage.meta,
            tests: testsPage.meta,
          },
          truncated,
          warnings,
          note: IMPACT_NOTE,
        }
        return okJson(output)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'code_health',
    {
      title: 'Find dead code, duplication, import cycles and complexity hotspots',
      description:
        'Scan TypeScript, JavaScript and Python files read-only for dead exports or files, duplicated code, import cycles or complexity hotspots, optionally limited to files changed since a Git ref. Returns static hints only; never edits or deletes code. Use code_impact for diff impact and symbol_search for definitions.',
      inputSchema: z.object({
        action: z.enum(CODE_HEALTH_ACTIONS as [CodeHealthAction, ...CodeHealthAction[]]),
        changedSince: z.string().min(1).max(200).optional().describe('Optional simple git ref; keep only findings touching files changed since it plus staged/working changes.'),
        maxFindings: z.number().int().min(1).max(CODE_HEALTH_MAX_FINDINGS).optional().default(CODE_HEALTH_DEFAULT_MAX_FINDINGS),
      }),
      outputSchema: codeHealthOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const changedFiles = args.changedSince ? await changedFilesSince(config, git, args.changedSince) : null
        const data = await analyzeCodeHealth(config.workspaceDir, {
          action: args.action,
          changedFiles,
          maxFindings: args.maxFindings ?? CODE_HEALTH_DEFAULT_MAX_FINDINGS,
        })
        const output: z.infer<typeof codeHealthOutputSchema> = {
          action: data.action,
          changedSince: args.changedSince ?? null,
          changedFilesCount: data.changedFilesCount,
          filesScanned: data.filesScanned,
          linesScanned: data.linesScanned,
          bytesScanned: data.bytesScanned,
          complexityThreshold: data.complexityThreshold,
          findings: data.findings,
          counts: { findings: data.findings.length },
          truncated: data.truncated,
          warnings: data.warnings,
          note: CODE_HEALTH_NOTE,
          message: `${data.findings.length > 0 ? `Found ${data.findings.length}` : 'No'} ${args.action.replace('_', ' ')} hint(s) in ${data.filesScanned} scanned source file(s)${args.changedSince ? `, filtered to ${data.changedFilesCount} changed file(s) since ${args.changedSince}` : ''}${data.truncated ? ' (truncated)' : ''}.`,
        }
        const serialized = JSON.stringify(output, null, 2)
        if (options?.artifacts && serialized.length > 18000) {
          try {
            const spilled = await options.artifacts.spill({
              tool: 'code_health',
              sessionId: options.context?.sessionId ?? 'unknown',
              agent: options.context?.agent ?? 'unknown',
              ownerId: options.context?.ownerId ?? null,
              argsPreview: JSON.stringify({ action: args.action, changedSince: args.changedSince ?? null, maxFindings: args.maxFindings ?? CODE_HEALTH_DEFAULT_MAX_FINDINGS }),
              content: serialized,
              inlineCharsReturned: 0,
            })
            const artifact = spilled.artifact
            output.artifactId = artifact.id
            output.artifactUri = `agentenv://artifacts/${artifact.id}`
            output.artifactRead = `artifact_read({ artifactId: "${artifact.id}", offsetLine: 1, limitLines: 120 })`
            output.artifactGrep = `artifact_grep({ artifactId: "${artifact.id}", pattern: "<text to find>" })`
            output.artifactBytes = artifact.totalBytes
            output.savedChars = artifact.savedChars
            output.savedEstimatedTokens = artifact.savedEstimatedTokens
            output.findings = output.findings.slice(0, 12)
            output.truncated = true
            output.message = `${output.message.replace(/\\.$/, '')}; full report stored as artifact ${artifact.id}.`
          } catch (artifactError) {
            output.warnings.push(`Full report was not stored as an artifact: ${describeError(artifactError)}`)
          }
        }
        return okJson(output)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

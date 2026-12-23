import { readFile, stat } from 'node:fs/promises'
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
import { parseUnifiedDiff } from '../lib/code-intel.js'
import {
  analyzeCodeImpact,
  CODE_IMPACT_ARTIFACT_THRESHOLD,
  CODE_IMPACT_DEFAULT_MAX_RESULTS,
  CODE_IMPACT_MAX_RESULTS,
  CODE_IMPACT_NOTE,
  CODE_IMPACT_RANKING_MODEL,
  SYMBOL_TRACE_DEFAULT_MAX_RESULTS,
  SYMBOL_TRACE_MAX_RESULTS,
  SYMBOL_TRACE_NOTE,
  codeImpactSummary,
  impactCoverage,
  mergeImpactChanges,
  symbolTraceSummary,
  traceSymbolReferences,
  type ImpactChangedFile,
} from '../lib/code-references.js'
import { resolveInsideReal, walk } from '../lib/fsx.js'
import { resolveWorkspaceTarget, resultPathFor } from '../lib/workspace-roots.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { languageForExtension, searchSymbolsInContent, type SymbolMatch } from '../lib/symbol-search.js'
import { mcpAppsAttachedMeta } from '../mcp-apps/spec.js'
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
const confidenceSchema = z.enum(['high', 'medium', 'low'])

const sourceLanguageSchema = z.enum(['typescript', 'javascript', 'python'])

const symbolTraceHitSchema = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number(),
  column: z.number(),
  kind: z.enum(['definition', 'reference', 'import', 'export']),
  symbolKind: symbolKindSchema.nullable(),
  language: sourceLanguageSchema,
  text: z.string(),
  confidence: confidenceSchema,
  lowConfidence: z.boolean(),
})

const coverageSchema = z.object({
  reads: z.string(),
  cannotSee: z.array(z.string()),
})

const symbolTraceOutputSchema = z.object({
  symbol: z.string(),
  scope: z.enum(['workspace', 'sandbox']),
  path: z.string(),
  language: z.enum(['auto', 'typescript', 'javascript', 'python']),
  filesScanned: z.number(),
  bytesScanned: z.number(),
  found: z.boolean(),
  counts: z.object({
    definitions: z.number(),
    references: z.number(),
    imports: z.number(),
    exports: z.number(),
    total: z.number(),
    returned: z.number(),
  }),
  matches: z.array(symbolTraceHitSchema),
  partial: z.boolean(),
  warnings: z.array(z.string()),
  unsupported: z.object({ fileCount: z.number(), languages: z.array(z.string()) }),
  coverage: coverageSchema,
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

const impactTargetSchema = z.object({
  file: z.string(),
  symbol: z.string().nullable(),
  line: z.number(),
  endLine: z.number(),
  kind: z.string(),
  exported: z.boolean(),
})

const impactDependentSymbolSchema = z.object({
  name: z.string(),
  line: z.number(),
  kind: z.string(),
  exported: z.boolean(),
})

const impactEvidenceSchema = z.object({
  file: z.string(),
  line: z.number(),
  text: z.string(),
})

const impactHitSchema = z.object({
  rank: z.number(),
  file: z.string(),
  reason: z.enum(['direct_import', 're_export', 'call_site', 'type_only_use']),
  reasonText: z.string(),
  targetFiles: z.array(z.string()),
  targetSymbols: z.array(z.string()),
  dependentSymbols: z.array(impactDependentSymbolSchema),
  exportedSymbols: z.array(z.string()),
  confidence: confidenceSchema,
  lowConfidence: z.boolean(),
  score: z.number(),
  evidence: z.array(impactEvidenceSchema),
})

const codeImpactRankingModelSchema = z.object({
  version: z.string(),
  reasonWeights: z.object({
    re_export: z.number(),
    direct_import: z.number(),
    call_site: z.number(),
    type_only_use: z.number(),
  }),
  confidenceMultipliers: z.object({
    high: z.number(),
    medium: z.number(),
    low: z.number(),
  }),
  scoreRule: z.string(),
  reasonOrder: z.array(z.enum(['direct_import', 're_export', 'call_site', 'type_only_use'])),
  tieBreaker: z.string(),
  reasons: z.object({
    direct_import: z.string(),
    re_export: z.string(),
    call_site: z.string(),
    type_only_use: z.string(),
  }),
  cannotSee: z.array(z.string()),
})

const codeImpactOutputSchema = z.object({
  symbol: z.string().nullable(),
  file: z.string().nullable(),
  scope: z.enum(['workspace', 'sandbox']),
  mode: z.enum(['symbol', 'file', 'working_tree']),
  changedLines: z.array(z.number()),
  changedLinesSource: z.enum(['input', 'working_tree', 'symbol_definition', 'none']),
  isRepo: z.boolean(),
  changedFiles: z.array(z.object({
    path: z.string(),
    status: z.enum(['added', 'modified', 'deleted', 'renamed']),
    changedLines: z.array(z.number()),
  })),
  targets: z.array(impactTargetSchema),
  filesScanned: z.number(),
  bytesScanned: z.number(),
  hits: z.array(impactHitSchema),
  affectedFiles: z.array(z.string()),
  affectedSymbols: z.array(z.object({
    name: z.string(),
    file: z.string(),
    line: z.number(),
    kind: z.string(),
    exported: z.boolean(),
    reason: z.enum(['direct_import', 're_export', 'call_site', 'type_only_use']),
    confidence: confidenceSchema,
    lowConfidence: z.boolean(),
  })),
  counts: z.object({
    targets: z.number(),
    hits: z.number(),
    returnedHits: z.number(),
    affectedFiles: z.number(),
    affectedSymbols: z.number(),
  }),
  partial: z.boolean(),
  truncated: z.boolean(),
  rankingModel: codeImpactRankingModelSchema,
  coverage: coverageSchema,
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

const CODE_HEALTH_NOTE =
  'Static heuristics for TypeScript, JavaScript and Python only; no language server, type inference, execution or automatic edit. Findings are hints and can be false positives in dynamic code; verify before changing code.'

const codeHealthRelatedSchema = z.object({
  file: z.string(),
  line: z.number(),
  symbol: z.string().nullable(),
})

const codeHealthFindingSchema = z.object({
  rule: z.enum(CODE_HEALTH_ACTIONS),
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
  /** R159 / multi-workspace: extra client roots from `roots/list`. */
  clientRoots?: () => string[]
}

function rootFor(config: Config, scope: 'workspace' | 'sandbox'): string {
  return scope === 'sandbox' ? config.sandboxDir : config.workspaceDir
}

async function gitChanges(
  git: GitService,
  options: { staged?: boolean; path?: string },
): Promise<ImpactChangedFile[]> {
  const diff = await git.rangeDiff(options)
  return parseUnifiedDiff(diff).map((change) => ({
    path: change.path,
    status: change.status,
    changedLines: change.changedLines,
  }))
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
        const { root, target } = await resolveWorkspaceTarget(config, args.scope, args.path, options?.clientRoots)
        const resultPath = await resultPathFor(config, args.scope, root)
        const info = await stat(target)
        const files: Array<{ abs: string; rel: string; language: 'typescript' | 'javascript' | 'python' }> = []
        const warnings: string[] = []
        if (info.isFile()) {
          const language = languageForExtension(target.slice(target.lastIndexOf('.')))
          if (!language) return fail(`Unsupported source file "${args.path}". Use .ts, .tsx, .js, .jsx, .mts, .mjs, .cts, .cjs or .py.`)
          files.push({ abs: target, rel: resultPath(target), language })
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
            files.push({ abs, rel: resultPath(abs), language })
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
      title: 'Trace definitions, imports, exports and references of a symbol',
      description:
        'Find every definition and reference of a symbol in TypeScript, JavaScript and Python files, with file, line, kind (definition, reference, import or export), a short surrounding line and confidence. Read-only static name scan with maxResults and a clear partial flag; hints only, does not see dynamic imports or string-built paths.',
      inputSchema: z.object({
        symbol: z.string().min(1).max(200),
        path: z.string().min(1).max(400).optional().default('.'),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        language: z.enum(['auto', 'typescript', 'javascript', 'python']).optional().default('auto'),
        maxResults: z.number().int().min(1).max(SYMBOL_TRACE_MAX_RESULTS).optional().default(SYMBOL_TRACE_DEFAULT_MAX_RESULTS),
      }),
      outputSchema: symbolTraceOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { root } = await resolveWorkspaceTarget(config, args.scope, args.path, options?.clientRoots)
        const data = await traceSymbolReferences(root, {
          symbol: args.symbol,
          path: args.path,
          scope: args.scope,
          language: args.language,
          maxResults: args.maxResults,
        })
        const output: z.infer<typeof symbolTraceOutputSchema> = {
          symbol: args.symbol,
          scope: args.scope,
          path: args.path,
          language: args.language,
          filesScanned: data.filesScanned,
          bytesScanned: data.bytesScanned,
          found: data.found,
          counts: data.counts,
          matches: data.matches,
          partial: data.partial,
          warnings: data.warnings,
          unsupported: data.unsupported,
          coverage: impactCoverage(),
          note: SYMBOL_TRACE_NOTE,
          message: symbolTraceSummary(args.symbol, data),
        }
        const serialized = JSON.stringify(output, null, 2)
        if (options?.artifacts && serialized.length > CODE_IMPACT_ARTIFACT_THRESHOLD) {
          try {
            const spilled = await options.artifacts.spill({
              tool: 'symbol_trace',
              sessionId: options.context?.sessionId ?? 'unknown',
              agent: options.context?.agent ?? 'unknown',
              ownerId: options.context?.ownerId ?? null,
              argsPreview: JSON.stringify({
                symbol: args.symbol,
                path: args.path,
                maxResults: args.maxResults,
              }),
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
            output.matches = output.matches.slice(0, 12)
            while (output.matches.length > 1 && JSON.stringify(output, null, 2).length > 17_000) output.matches.pop()
            output.partial = true
            output.message = `${output.message.replace(/\.$/, '')}; full report stored as artifact ${artifact.id}.`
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

  server.registerTool(
    'code_impact',
    {
      title: 'Rank files and exported symbols likely affected by a symbol, file or diff',
      description:
        'Rank dependent files and exported symbols for a symbol, a file with changed lines, or the current working-tree changes (default). Each hit has a deterministic score and a reason: direct_import, re_export, call_site or type_only_use, plus confidence and lowConfidence. Read-only static hints; does not see dynamic imports or string-built paths; large results spill to an artifact.',
      inputSchema: z.object({
        symbol: z.string().min(1).max(200).optional(),
        file: z.string().min(1).max(400).optional(),
        changedLines: z.array(z.number().int().min(1).max(10_000_000)).min(1).max(500).optional(),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        maxResults: z.number().int().min(1).max(CODE_IMPACT_MAX_RESULTS).optional().default(CODE_IMPACT_DEFAULT_MAX_RESULTS),
      }),
      outputSchema: codeImpactOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.symbol && args.file) {
          return fail('INVALID_INPUT: pass either symbol or file, not both.')
        }
        if (args.changedLines && !args.symbol && !args.file) {
          return fail('INVALID_INPUT: changedLines needs symbol or file.')
        }
        const mode: 'symbol' | 'file' | 'working_tree' = args.symbol ? 'symbol' : args.file ? 'file' : 'working_tree'
        const needsWorking = mode === 'working_tree' || (mode === 'file' && args.changedLines === undefined)
        let changes: ImpactChangedFile[] = []
        let workingTreeChecked = false
        if (args.scope === 'workspace' && (await git.isRepo().catch(() => false))) {
          workingTreeChecked = true
          if (needsWorking) {
            const unstaged = await gitChanges(git, mode === 'file' ? { path: args.file! } : {})
            const staged = await gitChanges(git, mode === 'file' ? { path: args.file!, staged: true } : { staged: true })
            changes = mergeImpactChanges([...unstaged, ...staged])
          }
        }
        const targetLookup = args.file ?? '.'
        const { root } = await resolveWorkspaceTarget(config, args.scope, targetLookup, options?.clientRoots)
        const data = await analyzeCodeImpact(root, {
          ...(args.symbol ? { symbol: args.symbol } : {}),
          ...(args.file ? { file: args.file } : {}),
          ...(args.changedLines ? { changedLines: args.changedLines } : {}),
          scope: args.scope,
          maxResults: args.maxResults,
          changes,
          workingTreeChecked,
        })
        const output: z.infer<typeof codeImpactOutputSchema> = {
          symbol: data.symbol,
          file: data.file,
          scope: args.scope,
          mode: data.mode,
          changedLines: data.changedLines,
          changedLinesSource: data.changedLinesSource,
          isRepo: data.isRepo,
          changedFiles: data.changedFiles,
          targets: data.targets,
          filesScanned: data.filesScanned,
          bytesScanned: data.bytesScanned,
          hits: data.hits,
          affectedFiles: data.affectedFiles,
          affectedSymbols: data.affectedSymbols,
          counts: data.counts,
          partial: data.partial,
          truncated: data.partial,
          rankingModel: CODE_IMPACT_RANKING_MODEL,
          coverage: impactCoverage(),
          warnings: data.warnings,
          note: CODE_IMPACT_NOTE,
          message: codeImpactSummary(data),
        }
        const serialized = JSON.stringify(output, null, 2)
        if (options?.artifacts && serialized.length > CODE_IMPACT_ARTIFACT_THRESHOLD) {
          try {
            const spilled = await options.artifacts.spill({
              tool: 'code_impact',
              sessionId: options.context?.sessionId ?? 'unknown',
              agent: options.context?.agent ?? 'unknown',
              ownerId: options.context?.ownerId ?? null,
              argsPreview: JSON.stringify({
                symbol: args.symbol ?? null,
                file: args.file ?? null,
                changedLines: args.changedLines ?? null,
                maxResults: args.maxResults,
              }),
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
            output.hits = output.hits.slice(0, 12)
            while (output.hits.length > 1 && JSON.stringify(output, null, 2).length > 17_000) output.hits.pop()
            output.partial = true
            output.truncated = true
            output.message = `${output.message.replace(/\.$/, '')}; full report stored as artifact ${artifact.id}.`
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
      _meta: mcpAppsAttachedMeta('code_health'),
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

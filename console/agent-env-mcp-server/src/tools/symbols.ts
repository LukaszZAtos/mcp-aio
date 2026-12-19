import { readFile, stat } from 'node:fs/promises'
import { relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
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

function rootFor(config: Config, scope: 'workspace' | 'sandbox'): string {
  return scope === 'sandbox' ? config.sandboxDir : config.workspaceDir
}

export function registerSymbolTools(server: McpServer, config: Config): void {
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
}

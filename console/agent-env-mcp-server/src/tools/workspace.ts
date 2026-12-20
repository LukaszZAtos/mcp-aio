import { rm } from 'node:fs/promises'
import { relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import type { Config } from '../config.js'
import { readTextFile, resolveInsideReal, toPosix, walk, writeFileAtomic } from '../lib/fsx.js'
import { describeError, fail, okJson, withResultLimit } from '../lib/result.js'

export interface WorkspaceToolOptions {
  /** R159: client roots from `roots/list`, an additional allowlist next to the workspace. */
  clientRoots?: () => string[]
}

/** Resolve a path inside the configured root first, then any client root. */
async function resolveWorkspaceTarget(
  config: Config,
  scope: 'workspace' | 'sandbox',
  targetPath: string,
  options?: WorkspaceToolOptions,
): Promise<{ root: string; target: string }> {
  const roots =
    scope === 'sandbox'
      ? [config.sandboxDir]
      : [config.workspaceDir, ...(options?.clientRoots?.() ?? [])]
  let firstError: unknown
  for (const root of roots) {
    try {
      return { root, target: await resolveInsideReal(root, targetPath) }
    } catch (error) {
      if (firstError === undefined) firstError = error
    }
  }
  throw firstError instanceof Error ? firstError : new Error('Path is outside the allowed roots.')
}

export function registerWorkspaceTools(server: McpServer, config: Config, options?: WorkspaceToolOptions): void {
  server.registerTool(
    'fs_list',
    {
      title: 'List workspace or sandbox files',
      description: 'List files and directories under a relative path inside the workspace or sandbox.',
      inputSchema: z.object({
        path: z.string().max(400).optional().default('.'),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        depth: z.number().int().min(1).max(8).optional().default(3),
        limit: z.number().int().min(1).max(1000).optional().default(200),
      }),
      outputSchema: outputSchemaFor('fs_list'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { target } = await resolveWorkspaceTarget(config, args.scope, args.path, options)
        const entries = await walk(target, { depth: args.depth, limit: args.limit })
        return okJson({ scope: args.scope, path: args.path, count: entries.length, entries })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'fs_read',
    {
      title: 'Read a file inside workspace or sandbox',
      description: 'Read text contents of a file with optional line range.',
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        startLine: z.number().int().min(1).optional(),
        endLine: z.number().int().min(1).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { target } = await resolveWorkspaceTarget(config, args.scope, args.path, options)
        const content = await readTextFile(target)
        if (content === null) return fail(`File "${args.path}" not found.`)
        // R338: a trailing newline ends the last line; it is not an extra
        // empty line. Empty files have zero lines. An explicit range keeps
        // the old line-slice form without a trailing newline.
        const lines = content.split('\n')
        if (content.endsWith('\n')) lines.pop()
        if (content.length === 0) lines.length = 0
        const totalLines = lines.length
        const start = Math.max(1, args.startLine ?? 1)
        const end = Math.min(totalLines, args.endLine ?? totalLines)
        const hasExplicitRange = args.startLine !== undefined || args.endLine !== undefined
        const slice = hasExplicitRange ? lines.slice(start - 1, end).join('\n') : content
        // R86: never cut here. The runtime stores the complete slice as an
        // artifact with resource_link when it exceeds the inline limit.
        return withResultLimit(
          okJson({
            scope: args.scope,
            path: args.path,
            totalLines,
            startLine: start,
            endLine: end,
            truncated: false,
            content: slice,
          }),
          config.maxOutputChars,
        )
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'fs_write',
    {
      title: 'Write a file inside workspace or sandbox',
      description: 'Atomically create or overwrite a text file inside the workspace or sandbox.',
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        content: z.string().max(500_000),
        // R331: zod v4 marks `.default()` properties as required in JSON
        // Schema. Keep the default advertised, but make scope optional so an
        // agent that omits it does not send the default on every call.
        scope: z.enum(['workspace', 'sandbox']).optional().meta({ default: 'workspace' }),
      }),
      outputSchema: outputSchemaFor('fs_write'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const scope = args.scope ?? 'workspace'
        const { target } = await resolveWorkspaceTarget(config, scope, args.path, options)
        await writeFileAtomic(target, args.content)
        return okJson({
          scope,
          path: args.path,
          bytes: Buffer.byteLength(args.content, 'utf8'),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'fs_edit',
    {
      title: 'Edit a file by exact string replacement',
      description: 'Replace an exact text snippet inside an existing file.',
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        oldText: z.string().min(1).max(100_000),
        newText: z.string().max(100_000),
        replaceAll: z.boolean().optional().default(false),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const { target } = await resolveWorkspaceTarget(config, args.scope, args.path, options)
        const existing = await readTextFile(target)
        if (existing === null) return fail(`File "${args.path}" not found.`)
        if (!existing.includes(args.oldText)) {
          return fail(`Target text was not found in "${args.path}".`)
        }
        const occurrences = existing.split(args.oldText).length - 1
        if (occurrences > 1 && !args.replaceAll) {
          return fail(`Target text matched ${occurrences} times in "${args.path}". Pass replaceAll=true or provide more context.`)
        }
        const updated = args.replaceAll
          ? existing.split(args.oldText).join(args.newText)
          : existing.replace(args.oldText, args.newText)
        await writeFileAtomic(target, updated)
        return okJson({
          scope: args.scope,
          path: args.path,
          replacements: args.replaceAll ? occurrences : 1,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'fs_grep',
    {
      title: 'Search text across files',
      description: 'Search workspace or sandbox text files for a substring or regular expression.',
      inputSchema: z.object({
        pattern: z.string().min(1).max(300),
        path: z.string().max(400).optional().default('.'),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        regex: z.boolean().optional().default(false),
        caseSensitive: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(200).optional().default(50),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { root, target } = await resolveWorkspaceTarget(config, args.scope, args.path, options)
        const rootReal = await resolveInsideReal(root, '.')
        const prefix = toPosix(relative(rootReal, target))
        const entries = await walk(target, { depth: 6, limit: 600 })
        const matcher = args.regex
          ? new RegExp(args.pattern, args.caseSensitive ? 'g' : 'gi')
          : null
        const needle = args.caseSensitive ? args.pattern : args.pattern.toLowerCase()
        const matches: Array<{ path: string; line: number; text: string }> = []

        for (const entry of entries) {
          if (matches.length >= args.limit) break
          if (entry.type !== 'file' || entry.size > 512_000) continue
          const filePath = await resolveInsideReal(target, entry.path)
          const raw = await readTextFile(filePath)
          if (!raw || raw.includes('\0')) continue
          const lines = raw.split('\n')
          for (let i = 0; i < lines.length; i++) {
            if (matches.length >= args.limit) break
            const line = lines[i]!
            const hit = matcher
              ? (matcher.lastIndex = 0, matcher.test(line))
              : (args.caseSensitive ? line : line.toLowerCase()).includes(needle)
            if (hit) {
              // R369: paths are relative to the workspace or sandbox root, so a
              // match can be passed straight to fs_read or fs_edit.
              const hitPath = prefix && prefix !== '.' ? `${prefix}/${entry.path}` : entry.path
              matches.push({ path: hitPath, line: i + 1, text: line.trim().slice(0, 240) })
            }
          }
        }
        return okJson({ pattern: args.pattern, count: matches.length, matches })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'fs_delete',
    {
      title: 'Delete a file or directory',
      description: 'Delete a file or directory inside the workspace or sandbox.',
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        recursive: z.boolean().optional().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { root, target } = await resolveWorkspaceTarget(config, args.scope, args.path, options)
        if (target === (await resolveInsideReal(root, '.'))) {
          return fail('Cannot delete the root directory itself.')
        }
        await rm(target, { recursive: args.recursive, force: true })
        return okJson({ scope: args.scope, path: args.path, deleted: true })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

import { createHash } from 'node:crypto'
import { rm, stat } from 'node:fs/promises'
import { relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import type { Config } from '../config.js'
import { readTextFile, resolveInsideReal, toPosix, walk, writeFileAtomic } from '../lib/fsx.js'
import {
  collectRepoPack,
  compactRepoPackFiles,
  REPO_PACK_MAX_BYTES,
  REPO_PACK_MAX_BYTES_CAP,
  REPO_PACK_MAX_FILES,
  REPO_PACK_MAX_FILES_CAP,
} from '../lib/repo-pack.js'
import { redactText } from '../lib/redact.js'
import { safeHead, safeSlice, safeTail } from '../lib/text-safety.js'
import { describeError, fail, okJson, withResultLimit } from '../lib/result.js'
import type { ArtifactSpillStore } from '../store/artifacts.js'
import { FileReadSessionCache } from '../store/file-read-cache.js'

export interface WorkspaceToolOptions {
  /** R159: client roots from `roots/list`, an additional allowlist next to the workspace. */
  clientRoots?: () => string[]
  /** R450: runtime context, artifact store and secrets used by compact fs_read. */
  context?: { sessionId: string; agent: string; ownerId?: string | null; artifactOperator?: boolean }
  artifacts?: ArtifactSpillStore
  secrets?: { rawValues(): Promise<string[]> }
  readCache?: FileReadSessionCache
}

const COMPACT_HEAD_LINES = 20
const COMPACT_TAIL_LINES = 10

function normalizeSha256(value: string): string | null {
  const trimmed = value.trim().toLowerCase()
  const hex = trimmed.startsWith('sha256:') ? trimmed.slice(7) : trimmed
  return /^[a-f0-9]{64}$/.test(hex) ? hex : null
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
  const localReadCache = new FileReadSessionCache()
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
      description:
        'Read text contents of a file with optional line range, a SHA-256 unchanged guard and a compact head/tail mode that keeps the full file in the artifact store.',
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        startLine: z.number().int().min(1).optional(),
        endLine: z.number().int().min(1).optional(),
        sha256: z
          .string()
          .max(80)
          .optional()
          .describe('Last full-file SHA-256 (hex or sha256:<hex>); if unchanged in this session, returns unchanged:true with no body.'),
        compact: z
          .boolean()
          .optional()
          .describe('Return head/tail key lines and store the full file in the artifact store for artifact_read and artifact_grep.'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { target } = await resolveWorkspaceTarget(config, args.scope, args.path, options)
        const content = await readTextFile(target)
        if (content === null) return fail(`File "${args.path}" not found.`)
        const info = await stat(target).catch(() => null)
        if (!info) return fail(`File "${args.path}" not found.`)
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
        const fullSha256 = createHash('sha256').update(content, 'utf8').digest('hex')
        const contentId = `sha256:${fullSha256}`
        const totalBytes = Buffer.byteLength(content, 'utf8')
        const sessionId = options?.context?.sessionId ?? 'local'
        const agent = options?.context?.agent ?? 'unknown'
        const ownerId = options?.context?.ownerId ?? null
        const readCache = options?.readCache ?? localReadCache
        const cacheKey = `${args.scope}\0${target}`
        const compact = args.compact === true
        const servedMode: 'full' | 'compact' | 'range' = compact
          ? 'compact'
          : hasExplicitRange
            ? 'range'
            : 'full'
        let guardSha: string | null = null
        if (args.sha256 !== undefined) {
          guardSha = normalizeSha256(args.sha256)
          if (!guardSha) {
            return fail(`sha256 must be a 64-character hex SHA-256 hash or contentId "sha256:<hex>" (got "${args.sha256.slice(0, 80)}").`)
          }
        }

        // R450: read-once guard. The cache is per session and stores metadata
        // only; the current file is stat'ed, read and hashed on every call, so
        // a changed file is never answered from stale cache data.
        if (guardSha !== null) {
          const cached = readCache.get(sessionId, cacheKey)
          const sameShape =
            cached !== null &&
            cached.served === servedMode &&
            (servedMode !== 'range' || (cached.startLine === start && cached.endLine === end))
          const sameFile =
            cached !== null &&
            cached.sha256 === fullSha256 &&
            cached.mtimeMs === info.mtimeMs &&
            cached.size === info.size
          if (guardSha === fullSha256 && sameShape && sameFile && cached) {
            return withResultLimit(
              okJson({
                scope: args.scope,
                path: args.path,
                totalLines,
                startLine: start,
                endLine: end,
                truncated: false,
                unchanged: true,
                bodyOmitted: true,
                sha256: fullSha256,
                contentId,
                message: 'Unchanged since last read in this session; body omitted. Omit sha256 to read in full.',
                ...(cached.artifactId
                  ? {
                      artifactId: cached.artifactId,
                      artifactUri: `agentenv://artifacts/${cached.artifactId}`,
                      artifactRead: `artifact_read({ artifactId: "${cached.artifactId}", offsetLine: 1, limitLines: 120 })`,
                      artifactGrep: `artifact_grep({ artifactId: "${cached.artifactId}", pattern: "<text to find>" })`,
                    }
                  : {}),
              }),
              config.maxOutputChars,
            )
          }
        }

        // R450: compact head/tail mode. The full original is stored as an
        // immutable artifact; artifact_read and artifact_grep read it later.
        if (compact) {
          if (!options?.artifacts) return fail('Compact mode needs the artifact store, which is not available in this server configuration.')
          const selectedLines = lines.slice(start - 1, end)
          const compactBudget = COMPACT_HEAD_LINES + COMPACT_TAIL_LINES
          let preview: string
          let omittedLines = 0
          if (selectedLines.length <= compactBudget) {
            preview = selectedLines.join('\n')
          } else {
            const head = selectedLines.slice(0, COMPACT_HEAD_LINES)
            const tail = selectedLines.slice(-COMPACT_TAIL_LINES)
            omittedLines = selectedLines.length - compactBudget
            preview = `${head.join('\n')}\n… [${omittedLines} lines omitted; full file available with artifact_read or artifact_grep] …\n${tail.join('\n')}`
          }
          const secretValues = options.secrets ? await options.secrets.rawValues().catch(() => []) : []
          // The artifact payload is written to disk, so it must never carry a
          // credential even when no SecretStore entry was involved.
          const storedContent = redactText(content, secretValues)
          if (preview.length > config.maxOutputChars) {
            const marker = `\n… [compact preview capped at ${config.maxOutputChars} chars; file is ${totalBytes} bytes / ${content.length} chars; full file available with artifact_read or artifact_grep] …\n`
            const side = Math.max(100, Math.floor((config.maxOutputChars - marker.length) / 2))
            preview = `${safeHead(preview, side)}${marker}${safeTail(preview, side)}`
          }
          const spilled = await options.artifacts.spill({
            tool: 'fs_read',
            sessionId,
            agent,
            ownerId,
            argsPreview: JSON.stringify({ scope: args.scope, path: args.path, compact: true }),
            content: storedContent,
            inlineCharsReturned: preview.length,
          })
          const artifact = spilled.artifact
          const artifactUri = `agentenv://artifacts/${artifact.id}`
          const artifactRead = `artifact_read({ artifactId: "${artifact.id}", offsetLine: 1, limitLines: 120 })`
          const artifactGrep = `artifact_grep({ artifactId: "${artifact.id}", pattern: "<text to find>" })`
          readCache.remember(sessionId, cacheKey, {
            sha256: fullSha256,
            contentId,
            mtimeMs: info.mtimeMs,
            size: info.size,
            totalLines,
            totalBytes,
            served: 'compact',
            startLine: start,
            endLine: end,
            artifactId: artifact.id,
          })
          return withResultLimit(
            okJson({
              scope: args.scope,
              path: args.path,
              totalLines,
              startLine: start,
              endLine: end,
              truncated: false,
              compact: true,
              content: preview,
              omittedLines,
              sha256: fullSha256,
              contentId,
              artifactId: artifact.id,
              artifactUri,
              artifactRead,
              artifactGrep,
              totalBytes: artifact.totalBytes,
              savedChars: artifact.savedChars,
              savedEstimatedTokens: artifact.savedEstimatedTokens,
            }),
            config.maxOutputChars,
          )
        }

        readCache.remember(sessionId, cacheKey, {
          sha256: fullSha256,
          contentId,
          mtimeMs: info.mtimeMs,
          size: info.size,
          totalLines,
          totalBytes,
          served: servedMode,
          startLine: start,
          endLine: end,
        })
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
            sha256: fullSha256,
            contentId,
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
              matches.push({ path: hitPath, line: i + 1, text: safeSlice(line.trim(), 0, 240) })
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

  server.registerTool(
    'repo_pack',
    {
      title: 'Pack a repository or directory into a redacted artifact with a symbol skeleton',
      description:
        'Pack a workspace or sandbox directory into one redacted artifact with an ignore-filtered symbol skeleton and full file contents for artifact_read and artifact_grep. Use fs_read for one file and symbol_search for one symbol.',
      inputSchema: z.object({
        path: z.string().max(400).optional().default('.'),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        ignore: z
          .array(z.string().min(1).max(120))
          .max(50)
          .optional()
          .describe('Extra ignore patterns (glob or name); node_modules, hidden files, .git and build output are always ignored.'),
        maxFiles: z.number().int().min(1).max(REPO_PACK_MAX_FILES_CAP).optional().default(REPO_PACK_MAX_FILES),
        maxBytes: z.number().int().min(1_000).max(REPO_PACK_MAX_BYTES_CAP).optional().default(REPO_PACK_MAX_BYTES),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!options?.artifacts) return fail('repo_pack needs the artifact store, which is not available in this server configuration.')
        const { root, target } = await resolveWorkspaceTarget(config, args.scope, args.path, options)
        const secretValues = options.secrets ? await options.secrets.rawValues().catch(() => []) : []
        const collected = await collectRepoPack({
          root,
          target,
          pathLabel: args.path,
          scope: args.scope,
          maxFiles: args.maxFiles ?? REPO_PACK_MAX_FILES,
          maxBytes: args.maxBytes ?? REPO_PACK_MAX_BYTES,
          ignore: args.ignore ?? [],
          secrets: secretValues,
        })
        const skeletonFiles = collected.files.map(({ redactedContent: _redactedContent, ...file }) => file)
        const compactFiles = compactRepoPackFiles(skeletonFiles)
        const skeleton = collected.skeletonText
        const savedChars = Math.max(0, collected.rawChars - skeleton.length)
        const savedPct = collected.rawChars > 0 ? Math.round((savedChars / collected.rawChars) * 1000) / 10 : 0
        const sessionId = options.context?.sessionId ?? 'local'
        const agent = options.context?.agent ?? 'unknown'
        const ownerId = options.context?.ownerId ?? null
        const spilled = await options.artifacts.spill({
          tool: 'repo_pack',
          sessionId,
          agent,
          ownerId,
          argsPreview: JSON.stringify({ scope: args.scope, path: args.path }),
          content: collected.artifactContent,
          inlineCharsReturned: skeleton.length,
        })
        const artifact = spilled.artifact
        return withResultLimit(
          okJson(
            {
              scope: args.scope,
              path: args.path,
              fileCount: collected.files.length,
              rawBytes: collected.rawBytes,
              rawChars: collected.rawChars,
              rawLines: collected.rawLines,
              partial: collected.partial,
              partialReasons: collected.partialReasons,
              boundsHit: collected.boundsHit,
              bounds: collected.bounds,
              skipped: collected.skipped,
              skippedCount: collected.skippedCount,
              skippedTruncated: collected.skippedTruncated,
              ignored: collected.ignored,
              ignoredCount: collected.ignoredCount,
              ignoredTruncated: collected.ignoredTruncated,
              files: compactFiles.files,
              skeleton,
              skeletonTruncated: collected.skeletonTruncated,
              skeletonTotalSymbols: collected.skeletonTotalSymbols,
              skeletonReturnedSymbols: compactFiles.returnedSymbols,
              skeletonChars: skeleton.length,
              skeletonEstimatedTokens: Math.ceil(skeleton.length / 4),
              rawEstimatedTokens: Math.ceil(collected.rawChars / 4),
              savedChars,
              savedEstimatedTokens: Math.ceil(savedChars / 4),
              savedPct,
              artifactId: artifact.id,
              artifactUri: `agentenv://artifacts/${artifact.id}`,
              artifactRead: `artifact_read({ artifactId: "${artifact.id}", offsetLine: 1, limitLines: 120 })`,
              artifactGrep: `artifact_grep({ artifactId: "${artifact.id}", pattern: "<text to find>" })`,
              artifactBytes: artifact.totalBytes,
              artifactChars: artifact.totalChars,
              artifactLines: artifact.totalLines,
              artifactEstimatedTokens: Math.ceil(artifact.totalChars / 4),
              artifactSavedChars: artifact.savedChars,
              artifactSavedEstimatedTokens: artifact.savedEstimatedTokens,
              warnings: collected.warnings,
            },
            secretValues,
          ),
          config.maxOutputChars,
        )
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

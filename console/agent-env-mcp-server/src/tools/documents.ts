import { readFile, stat } from 'node:fs/promises'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { readArchive } from '../lib/archive-read.js'
import { convertDocument } from '../lib/document-convert.js'
import { convertImageToMarkdown, isSupportedImagePath } from '../lib/image-ocr.js'
import { resolveWorkspaceTarget } from '../lib/workspace-roots.js'
import { describeError, fail, okJson } from '../lib/result.js'

const MAX_DOC_BYTES = 25 * 1024 * 1024
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024

export interface DocumentToolOptions {
  /** R159 / multi-workspace: extra client roots from `roots/list`. */
  clientRoots?: () => string[]
}

const docOutputSchema = z.object({
  scope: z.enum(['workspace', 'sandbox']),
  path: z.string(),
  format: z.string(),
  markdown: z.string(),
  chars: z.number(),
  truncated: z.boolean(),
  warnings: z.array(z.string()),
})

const archiveEntrySchema = z.object({
  name: z.string(),
  size: z.number(),
  compressedSize: z.number().nullable(),
  isDirectory: z.boolean(),
})

const archiveOutputSchema = z.object({
  scope: z.enum(['workspace', 'sandbox']),
  path: z.string(),
  format: z.enum(['zip', 'tar', 'tar.gz', 'gz']),
  count: z.number(),
  totalUncompressedBytes: z.number(),
  entries: z.array(archiveEntrySchema),
  truncated: z.boolean(),
  entry: z.object({ name: z.string(), size: z.number(), isDirectory: z.boolean() }).nullable(),
  content: z.string().nullable(),
  encoding: z.enum(['utf8', 'base64']).nullable(),
  bytes: z.number(),
  warnings: z.array(z.string()),
})

export function registerDocumentTools(server: McpServer, config: Config, options?: DocumentToolOptions): void {
  server.registerTool(
    'doc_to_markdown',
    {
      title: 'Convert a local document to Markdown',
      description:
        'Convert a local PDF, DOCX, XLSX, PPTX, HTML, CSV, TSV, JSON or text file to Markdown. Use fs_read for plain source text or archive_read for ZIP bundles.',
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        maxChars: z.number().int().min(200).max(500_000).optional().default(200_000),
      }),
      outputSchema: docOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { target } = await resolveWorkspaceTarget(config, args.scope, args.path, options?.clientRoots)
        const info = await stat(target)
        if (!info.isFile()) return fail(`Path "${args.path}" is not a file.`)
        if (info.size > MAX_DOC_BYTES) {
          return fail(`File "${args.path}" is ${info.size} bytes; doc_to_markdown reads files up to ${MAX_DOC_BYTES} bytes.`)
        }
        const buffer = await readFile(target)
        const converted = isSupportedImagePath(args.path)
          ? await convertImageToMarkdown(target, args.path, buffer, { maxChars: args.maxChars })
          : convertDocument(args.path, buffer, { maxChars: args.maxChars })
        return okJson({ scope: args.scope, path: args.path, ...converted })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'archive_read',
    {
      title: 'List or read entries in a local archive',
      description:
        'List or read entries from a local zip, tar, tar.gz or gz archive without extracting to disk. Use fs_read for plain text files or doc_to_markdown for Word, Excel, PowerPoint and PDF documents.',
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        scope: z.enum(['workspace', 'sandbox']).optional().default('workspace'),
        entry: z.string().min(1).max(500).optional(),
        maxBytes: z.number().int().min(1).max(2_000_000).optional().default(200_000),
        maxEntries: z.number().int().min(1).max(5000).optional().default(500),
      }),
      outputSchema: archiveOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { target } = await resolveWorkspaceTarget(config, args.scope, args.path, options?.clientRoots)
        const info = await stat(target)
        if (!info.isFile()) return fail(`Path "${args.path}" is not a file.`)
        if (info.size > MAX_ARCHIVE_BYTES) {
          return fail(`Archive "${args.path}" is ${info.size} bytes; archive_read reads archives up to ${MAX_ARCHIVE_BYTES} bytes.`)
        }
        const buffer = await readFile(target)
        const result = readArchive(args.path, buffer, {
          entry: args.entry,
          maxBytes: args.maxBytes,
          maxEntries: args.maxEntries,
        })
        return okJson({ scope: args.scope, ...result })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

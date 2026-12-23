import { readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { ensureDir, formatBytes, PathError, readTextFile, removeTree, resolveInsideReal, toPosix, walk, writeFileAtomic } from '../lib/fsx.js'
import { capText, describeError, fail, ok, okJson } from '../lib/result.js'

function describeFsError(error: unknown, root: string): string {
  if (error instanceof PathError) return error.message
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ENOENT') return `Nothing exists at that path inside ${root}.`
  if (code === 'EISDIR') return 'That path is a directory; use fs_list to inspect it.'
  if (code === 'ENOTDIR') return 'Part of that path is a file, not a directory.'
  if (code === 'EACCES') return 'Permission denied on that path.'
  return describeError(error)
}

function globToRegExp(glob: string): RegExp {
  // A pattern without a leading ** also matches at any depth: "*.ts" == "**/*.ts".
  const pattern = glob.startsWith('**') ? glob : `**/${glob}`
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0001')
    .replace(/\*\*/g, '\u0002')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0001/g, '(?:[^/]+/)*')
    .replace(/\u0002/g, '.*')
  return new RegExp(`^${escaped}$`)
}

export function registerWorkspaceTools(server: McpServer, config: Config): void {
  const root = config.workspaceDir

  server.registerTool(
    'fs_list',
    {
      title: 'List workspace files',
      description: `List files and folders below a path in the workspace (${root}). Directory entries end with "/".

Args:
  - path (string): folder relative to the workspace root, default ".".
  - depth (number): 1 = only direct children, up to 10. Default 2.
  - limit (number): max entries, 1-1000, default 200.

Returns: JSON {"root", "path", "count", "truncated", "entries": [{path, type, size}]}.
Errors: absolute paths and "../../" are refused; the workspace root is the boundary.`,
      inputSchema: z.object({
        path: z.string().max(500).default('.').describe('Folder relative to the workspace root'),
        depth: z.number().int().min(1).max(10).default(2),
        limit: z.number().int().min(1).max(1000).default(200),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const target = await resolveInsideReal(root, args.path)
        const info = await stat(target).catch(() => null)
        if (!info) return fail(`Nothing exists at "${args.path}" in the workspace.`, 'Start with fs_list on "." to see the top level.')
        if (info.isFile()) {
          return okJson({ root, path: toPosix(args.path), count: 1, entries: [{ path: toPosix(args.path), type: 'file', size: info.size }] })
        }
        const entries = await walk(target, { limit: args.limit + 1, depth: args.depth })
        const truncated = entries.length > args.limit
        return okJson({
          root,
          path: toPosix(args.path),
          count: Math.min(entries.length, args.limit),
          truncated,
          entries: entries.slice(0, args.limit).map((entry) => ({
            path: toPosix(args.path) === '.' ? entry.path : `${toPosix(args.path)}/${entry.path}`,
            type: entry.type,
            size: entry.size,
          })),
        })
      } catch (error) {
        return fail(describeFsError(error, root))
      }
    },
  )

  server.registerTool(
    'fs_read',
    {
      title: 'Read a workspace file',
      description: `Read a text file from the workspace with line numbers.

Args:
  - path (string): file relative to the workspace root.
  - offset (number): first line to return, 1-based. Default 1.
  - limit (number): max lines to return, 1-2000. Default 300.

Returns: the file header (path, size) then numbered lines, and "more lines available" with the next offset when the file continues.
Errors: "Nothing exists at that path" - list the folder with fs_list first.`,
      inputSchema: z.object({
        path: z.string().min(1).max(500).describe('File relative to the workspace root'),
        offset: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(2000).default(300),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const target = await resolveInsideReal(root, args.path)
        const raw = await readTextFile(target)
        if (raw === null) return fail(`Nothing exists at "${args.path}" in the workspace.`, 'Use fs_list to find the right path.')
        const lines = raw.split(/\r?\n/)
        const start = Math.min(args.offset, Math.max(1, lines.length))
        const slice = lines.slice(start - 1, start - 1 + args.limit)
        const numbered = slice.map((line, index) => `${String(start + index).padStart(5, ' ')}  ${line}`).join('\n')
        const capped = capText(numbered, config.maxOutputChars)
        const next = start - 1 + slice.length
        const fileBytes = Buffer.byteLength(raw, 'utf8')
        const footer = next < lines.length ? `\n\n[${lines.length - next} more lines; continue with offset: ${next + 1}]` : ''
        const capNote = capped.truncated ? `\n\n[output capped at ${config.maxOutputChars} chars; file is ${fileBytes} bytes (${raw.length} chars), ${lines.length} lines]` : ''
        return ok(`# ${toPosix(args.path)} (${lines.length} lines, ${formatBytes(fileBytes)})\n${capped.text}${footer}${capNote}`)
      } catch (error) {
        return fail(describeFsError(error, root))
      }
    },
  )

  server.registerTool(
    'fs_write',
    {
      title: 'Write a workspace file',
      description: `Create or change a text file in the workspace. Missing parent folders are created.

Args:
  - path (string): file relative to the workspace root.
  - content (string): full file content (or the text to append when mode is "append").
  - mode ("overwrite" | "append"): default "overwrite".
  - create_dirs (boolean): default true.

Returns: JSON {"path", "bytes", "mode"}.
Note: for a small in-place change to a large file, fs_edit is cheaper than rewriting it.`,
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        content: z.string().max(2_000_000),
        mode: z.enum(['overwrite', 'append']).default('overwrite'),
        create_dirs: z.boolean().default(true),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const target = await resolveInsideReal(root, args.path)
        const existing = args.mode === 'append' ? await readTextFile(target) : null
        if (args.mode === 'append' && existing === null && !args.create_dirs) {
          return fail(`"${args.path}" does not exist and create_dirs is false.`)
        }
        if (args.create_dirs) await ensureDir(dirname(target))
        const data = args.mode === 'append' ? `${existing ?? ''}${args.content}` : args.content
        await writeFileAtomic(target, data)
        return okJson({ path: toPosix(args.path), bytes: Buffer.byteLength(data, 'utf8'), mode: args.mode })
      } catch (error) {
        return fail(describeFsError(error, root))
      }
    },
  )

  server.registerTool(
    'fs_edit',
    {
      title: 'Replace text in a file',
      description: `Replace an exact string inside a workspace file, like a careful find-and-replace.

Args:
  - path (string): file relative to the workspace root.
  - find (string): exact text to look for, including indentation. Must appear in the file.
  - replace (string): the replacement text.
  - all (boolean): default false - replace only the first occurrence. Set true to replace every one.

Returns: JSON {"path", "replaced": number, "occurrences": number}.
Errors: when "find" is missing, the error says so - read the file with fs_read and copy the exact text.`,
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        find: z.string().min(1).max(20_000),
        replace: z.string().max(20_000),
        all: z.boolean().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const target = await resolveInsideReal(root, args.path)
        const raw = await readTextFile(target)
        if (raw === null) return fail(`Nothing exists at "${args.path}" in the workspace.`, 'Use fs_write to create it.')
        const occurrences = raw.split(args.find).length - 1
        if (occurrences === 0) {
          return fail(
            `"find" does not appear in ${toPosix(args.path)}.`,
            'fs_read the file and copy the exact text, including whitespace, then retry.',
          )
        }
        const next = args.all ? raw.split(args.find).join(args.replace) : raw.replace(args.find, args.replace)
        await writeFileAtomic(target, next)
        return okJson({ path: toPosix(args.path), replaced: args.all ? occurrences : 1, occurrences, bytes: Buffer.byteLength(next, 'utf8') })
      } catch (error) {
        return fail(describeFsError(error, root))
      }
    },
  )

  server.registerTool(
    'fs_grep',
    {
      title: 'Search workspace contents',
      description: `Search file contents with a regular expression and return matching lines.

Args:
  - pattern (string): JavaScript regular expression, e.g. "TODO|FIXME" or "function\\s+\\w+".
  - path (string): folder or file to search, default ".".
  - glob (string): only files whose relative path matches, e.g. "*.ts" or "src/**/*.tsx".
  - ignore_case (boolean): default false.
  - max_results (number): 1-500, default 50.

Returns: JSON {"matches": [{path, line, text}], "count", "scanned", "truncated"}.
Skips binary files, node_modules, .git and files larger than 1 MB.`,
      inputSchema: z.object({
        pattern: z.string().min(1).max(500).describe('JavaScript regular expression'),
        path: z.string().max(500).default('.'),
        glob: z.string().max(200).optional().describe('Filter like "*.ts" or "src/**/*.ts"'),
        ignore_case: z.boolean().default(false),
        max_results: z.number().int().min(1).max(500).default(50),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const target = await resolveInsideReal(root, args.path)
        const flags = args.ignore_case ? 'i' : ''
        const regex = new RegExp(args.pattern, flags)
        const pathFilter = args.glob ? globToRegExp(args.glob) : null
        const info = await stat(target).catch(() => null)
        if (!info) return fail(`Nothing exists at "${args.path}" in the workspace.`)
        const files = info.isFile()
          ? [{ path: toPosix(args.path), size: info.size, type: 'file' as const }]
          : await walk(target, { limit: 5000, depth: 12 })

        const matches: { path: string; line: number; text: string }[] = []
        let scanned = 0
        let truncated = false
        for (const entry of files) {
          if (entry.type !== 'file') continue
          if (entry.size > 1_000_000) continue
          if (/(^|\/)(node_modules|\.git|dist|\.next|\.wrangler)\//.test(entry.path)) continue
          if (pathFilter && !pathFilter.test(entry.path)) continue
          const raw = await readTextFile(join(target, entry.path))
          if (raw === null || raw.includes('\u0000')) continue
          scanned += 1
          const lines = raw.split(/\r?\n/)
          for (let index = 0; index < lines.length; index += 1) {
            if (!regex.test(lines[index])) continue
            matches.push({ path: entry.path, line: index + 1, text: lines[index].slice(0, 300) })
            if (matches.length >= args.max_results) {
              truncated = true
              break
            }
          }
          if (truncated) break
        }
        return okJson({ pattern: args.pattern, count: matches.length, scanned, truncated, matches })
      } catch (error) {
        if (error instanceof SyntaxError) {
          return fail(`Invalid regular expression: ${error.message}`, 'Escape regex metacharacters or simplify the pattern.')
        }
        return fail(describeFsError(error, root))
      }
    },
  )

  server.registerTool(
    'fs_delete',
    {
      title: 'Delete a workspace path',
      description: `Delete a file or folder inside the workspace. A non-empty folder needs recursive: true.

Args:
  - path (string): file or folder relative to the workspace root. "." is refused.
  - recursive (boolean): default false.

Returns: JSON {"deleted": true, "path", "kind"}.
This cannot be undone; prefer fs_edit when changing a file is enough.`,
      inputSchema: z.object({
        path: z.string().min(1).max(500),
        recursive: z.boolean().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.path.trim() === '.' || args.path.trim() === './') {
          return fail('Refusing to delete the workspace root.', 'Name the file or folder you want to remove.')
        }
        const target = await resolveInsideReal(root, args.path)
        const info = await stat(target).catch(() => null)
        if (!info) return fail(`Nothing exists at "${args.path}" in the workspace.`)
        if (info.isDirectory() && !args.recursive) {
          const inside = await readdir(target)
          if (inside.length > 0) return fail(`"${args.path}" is a non-empty folder.`, 'Pass recursive: true to delete it and everything inside.')
        }
        await removeTree(target)
        return okJson({ deleted: true, path: toPosix(args.path), kind: info.isDirectory() ? 'directory' : 'file' })
      } catch (error) {
        return fail(describeFsError(error, root))
      }
    },
  )
}

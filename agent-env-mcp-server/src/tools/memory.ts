import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { ensureDir, PathError, resolveInside } from '../lib/fsx.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { packTar, unpackTar } from '../lib/tar.js'
import type { MemoryRecord, MemoryStore } from '../store/memory.js'

const gzipAsync = promisify(gzip)
const gunzipAsync = promisify(gunzip)

const ARCHIVE_FORMAT = 'agent-env-memory'
const ARCHIVE_VERSION = 1

/** Turns one archived JSON file into a record this store is willing to write. */
function sanitize(parsed: unknown): MemoryRecord | null {
  if (typeof parsed !== 'object' || parsed === null) return null
  const candidate = parsed as Partial<MemoryRecord>
  if (typeof candidate.key !== 'string' || candidate.key.trim().length === 0 || candidate.key.length > 200) return null
  if (typeof candidate.value !== 'string') return null
  const tags = Array.isArray(candidate.tags) ? candidate.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 20) : []
  const author = typeof candidate.author === 'string' && candidate.author.trim() ? candidate.author.trim() : null
  const authors = Array.isArray(candidate.authors)
    ? candidate.authors.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
  const now = new Date().toISOString()
  return {
    key: candidate.key,
    value: candidate.value,
    tags,
    author,
    authors: author && !authors.includes(author) ? [...authors, author] : authors,
    sessionId: typeof candidate.sessionId === 'string' && candidate.sessionId.trim() ? candidate.sessionId.trim() : null,
    createdAt: typeof candidate.createdAt === 'string' ? candidate.createdAt : now,
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : now,
  }
}

const Tags = z.array(z.string().min(1).max(40)).max(20)

export function registerMemoryTools(server: McpServer, store: MemoryStore, config: Config, context: AgentContext): void {
  server.registerTool(
    'memory_set',
    {
      title: 'Save memory',
      description: `Write a durable note under a key. Notes survive restarts and are shared by every agent and session pointed at this memory directory - that is the point: knowledge one agent learns is on hand for the next one.

Each note records the agent label that wrote it and every agent that has touched it, so shared knowledge stays attributable. Appends are serialised with a lock, so two agents adding to the same key at the same time both keep their lines.

Use it for facts worth keeping: the project stack, decisions and why they were made, user preferences, credentials locations (never the secrets themselves), open questions, the state of a task.

Args:
  - key (string): stable identifier, e.g. "project/stack" or "user/timezone". Letters, digits, "-", ".", "_" and "/" are kept; everything else becomes "-".
  - value (string): the note. Markdown is fine.
  - tags (string[]): optional labels for filtering, e.g. ["project", "decision"].
  - mode ("overwrite" | "append"): "overwrite" (default) replaces the value, "append" adds the new value on a new line and keeps the old one.

Returns: JSON with the saved key, its tags, size, author, authors and timestamps.
Errors: "key: Too big" when the key is longer than 200 characters - use a shorter one.`,
      inputSchema: z.object({
        key: z.string().min(1).max(200).describe('Stable identifier, e.g. "project/stack"'),
        value: z.string().min(1).max(100_000).describe('The note content (markdown allowed)'),
        tags: Tags.optional().describe('Labels used to filter later, e.g. ["project"]'),
        mode: z.enum(['overwrite', 'append']).default('overwrite').describe('Replace the value or append to it'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await store.set(args.key, args.value, args.tags, args.mode, {
          author: context.agent,
          sessionId: context.sessionId,
        })
        return okJson({
          status: args.mode === 'append' ? 'appended' : 'saved',
          key: record.key,
          tags: record.tags,
          chars: record.value.length,
          author: record.author,
          authors: record.authors,
          sessionId: record.sessionId,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        })
      } catch (error) {
        return fail(describeError(error), 'Check the key and that the memory directory is writable.')
      }
    },
  )

  server.registerTool(
    'memory_get',
    {
      title: 'Read one memory',
      description: `Read a single memory note by its exact key.

Args:
  - key (string): the key used in memory_set.

Returns: JSON with key, value, tags, author, authors, sessionId, createdAt and updatedAt. author is the agent that wrote the current value; authors lists every agent that has contributed.
If the key does not exist it returns an error naming the closest matching keys, or tells you to run memory_search when there are none.`,
      inputSchema: z.object({
        key: z.string().min(1).max(200).describe('Exact memory key'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await store.get(args.key)
        if (!record) {
          const { hits } = await store.search({ query: args.key, limit: 5, offset: 0 })
          const hint =
            hits.length > 0
              ? `Did you mean one of: ${hits.map((hit) => hit.key).join(', ')}?`
              : 'Run memory_list to see every stored key, or memory_search with a word from the note.'
          return fail(`No memory stored under "${args.key}".`, hint)
        }
        return okJson(record)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_search',
    {
      title: 'Search memory',
      description: `Ranked search over every saved memory note. Case-insensitive; every word of the query has to match somewhere, in the key, the tags, the value or an author label.

Args:
  - query (string): words to match. Empty string means "any note", newest first (use with tags to filter).
  - tags (string[]): only notes carrying ALL of these tags.
  - author (string): only notes that agent has written, e.g. "reviewer" - useful for "what did the other agent learn?".
  - limit (number): 1-100, default 20.
  - offset (number): pagination offset.

Returns: JSON {"total", "count", "offset", "query", "hits": [{key, tags, author, updatedAt, snippet, score, matched}]} best first.
Ranking: an exact key 100, a key prefix 30, a key substring 20, an exact tag 25, a tag substring 12, a value match 8 (plus 2 near the start), an author label 3 - summed over the query's words, then newest wins a tie. "matched" lists which parts of the note matched (key, tag, value, author). "snippet" is a window around the first match, at most 200 characters, never the whole note.
Call memory_get with a hit's key to read the full note.`,
      inputSchema: z.object({
        query: z.string().max(500).default('').describe('Text to match; empty matches every note'),
        tags: Tags.optional().describe('Only notes with all of these tags'),
        author: z.string().min(1).max(80).optional().describe('Only notes this agent label has written'),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).default(0),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { total, hits } = await store.search(args)
        return okJson({ total, count: hits.length, offset: args.offset, query: args.query, hits })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_export',
    {
      title: 'Export memory to an archive',
      description: `Write every note into one \`.tar.gz\` you can move to another machine: \`manifest.json\` with the count and the source folder, plus one JSON file per note under \`notes/\`. The archive is a real tarball, so \`tar -tzf memory-export.tar.gz\` lists it and \`tar -xzf\` extracts it without this server.

Args:
  - path (string): where to write it, relative to the workspace, default "memory-export.tar.gz". Parent folders are created.

Returns: JSON {exported: true, path, bytes, notes, manifest: {format, version, createdAt, notes, source, tool}}.
The archive holds note values in clear text - it is a backup, not a secret store; treat it like one: do not commit it or publish it.

Errors: a path outside the workspace, an empty memory directory (writes an archive with zero notes and says so), an unwritable folder.`,
      inputSchema: z.object({
        path: z.string().min(1).max(500).default('memory-export.tar.gz').describe('Archive path, relative to the workspace'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const target = resolveInside(config.workspaceDir, args.path)
        await store.init()
        const names = (await readdir(config.memoryDir)).filter((name) => name.endsWith('.json')).sort()
        const entries: Array<{ name: string; data: Buffer }> = []
        for (const name of names) {
          const raw = await readFile(join(config.memoryDir, name), 'utf8').catch(() => null)
          if (raw === null) continue
          let parsed: unknown
          try {
            parsed = JSON.parse(raw)
          } catch {
            continue
          }
          if (!sanitize(parsed)) continue
          entries.push({ name: `notes/${name}`, data: Buffer.from(raw, 'utf8') })
        }
        const manifest = {
          format: ARCHIVE_FORMAT,
          version: ARCHIVE_VERSION,
          createdAt: new Date().toISOString(),
          notes: entries.length,
          source: config.memoryDir,
          tool: `${config.name} ${config.version}`,
        }
        const archive = await gzipAsync(
          packTar([{ name: 'manifest.json', data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8') }, ...entries]),
        )
        await ensureDir(dirname(target))
        await writeFile(target, archive)
        return okJson({
          exported: true,
          path: args.path,
          absolute_path: target,
          bytes: archive.length,
          notes: entries.length,
          manifest,
          ...(entries.length === 0 ? { hint: 'The memory directory is empty; the archive has a manifest and no notes.' } : {}),
        })
      } catch (error) {
        if (error instanceof PathError) return fail(error.message)
        return fail(describeError(error), 'Pass a path inside the workspace; parent folders are created for you.')
      }
    },
  )

  server.registerTool(
    'memory_import',
    {
      title: 'Import memory from an archive',
      description: `Read an archive written by memory_export and write its notes into this memory directory. Each note keeps its key, value, tags, author, authors and timestamps.

Args:
  - path (string): the archive, relative to the workspace.
  - overwrite (boolean): default false. Without it a note whose key already exists is skipped and counted; with it the archived value replaces the local one.

Returns: JSON {imported, skipped, overwritten, invalid, total, directory, manifest: {format, version, createdAt, notes, source}}.
An archive from another machine or another home imports the same way: the key is the identity, not the file name.

Errors: no file at that path; not a gzip archive; not a tar; a manifest with another format or version (says which); unreadable notes are counted as "invalid" instead of aborting the import.`,
      inputSchema: z.object({
        path: z.string().min(1).max(500).describe('Archive path, relative to the workspace'),
        overwrite: z.boolean().default(false).describe('Replace notes whose key already exists'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const source = resolveInside(config.workspaceDir, args.path)
        const archive = await readFile(source).catch(() => null)
        if (archive === null) {
          return fail(
            `No archive at "${args.path}" in the workspace.`,
            `The workspace root is ${config.workspaceDir}; memory_export writes there by default.`,
          )
        }

        let tar: Buffer
        try {
          tar = await gunzipAsync(archive)
        } catch {
          return fail(`"${args.path}" is not a gzip archive.`, 'Pass the .tar.gz memory_export wrote.')
        }

        let entries: Array<{ name: string; data: Buffer }>
        try {
          entries = unpackTar(tar)
        } catch (error) {
          return fail(`"${args.path}" is not a readable tar archive: ${describeError(error)}`, 'Pass the .tar.gz memory_export wrote.')
        }

        const manifestEntry = entries.find((entry) => entry.name === 'manifest.json')
        if (!manifestEntry) return fail('The archive has no manifest.json, so it is not a memory export.')

        let manifest: { format?: string; version?: number; createdAt?: string; notes?: number; source?: string }
        try {
          manifest = JSON.parse(manifestEntry.data.toString('utf8')) as typeof manifest
        } catch {
          return fail('The archive manifest is not valid JSON.')
        }
        if (manifest.format !== ARCHIVE_FORMAT) {
          return fail(`The archive format is "${manifest.format ?? 'unknown'}", not "${ARCHIVE_FORMAT}".`)
        }
        if (manifest.version !== ARCHIVE_VERSION) {
          return fail(`The archive version is ${manifest.version ?? 'unknown'}; this server reads version ${ARCHIVE_VERSION}.`)
        }

        const counts = { imported: 0, skipped: 0, overwritten: 0, invalid: 0 }
        for (const entry of entries) {
          if (!entry.name.startsWith('notes/') || !entry.name.endsWith('.json')) continue
          let record: MemoryRecord | null = null
          try {
            record = sanitize(JSON.parse(entry.data.toString('utf8')))
          } catch {
            record = null
          }
          if (!record) {
            counts.invalid += 1
            continue
          }
          const outcome = await store.importRecord(record, { overwrite: args.overwrite })
          counts[outcome] += 1
        }

        return okJson({
          ...counts,
          total: counts.imported + counts.skipped + counts.overwritten,
          directory: config.memoryDir,
          manifest,
          ...(counts.skipped > 0 ? { hint: 'Pass overwrite: true to replace the notes this import skipped.' } : {}),
        })
      } catch (error) {
        if (error instanceof PathError) return fail(error.message)
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_list',
    {
      title: 'List memories',
      description: `List saved notes, newest first, without their full text.

Args:
  - tags (string[]): only notes carrying ALL of these tags.
  - author (string): only notes that agent label has written.
  - limit (number): 1-200, default 50.
  - offset (number): pagination offset.

Returns: JSON {"total", "count", "offset", "items": [{key, tags, author, authors, updatedAt, chars, preview}]}.
Use memory_get for the full value.`,
      inputSchema: z.object({
        tags: Tags.optional(),
        author: z.string().min(1).max(80).optional().describe('Only notes this agent label has written'),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const wanted = (args.tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean)
        const author = args.author?.trim().toLowerCase() ?? ''
        const all = (await store.list())
          .filter((record) => wanted.every((tag) => record.tags.includes(tag)))
          .filter((record) => !author || record.authors.some((item) => item.toLowerCase() === author))
        const page = all.slice(args.offset, args.offset + args.limit)
        return okJson({
          total: all.length,
          count: page.length,
          offset: args.offset,
          directory: config.memoryDir,
          items: page.map((record) => ({
            key: record.key,
            tags: record.tags,
            author: record.author,
            authors: record.authors,
            updatedAt: record.updatedAt,
            chars: record.value.length,
            preview: record.value.replace(/\s+/g, ' ').slice(0, 120),
          })),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_delete',
    {
      title: 'Delete a memory',
      description: `Delete one memory note permanently.

Args:
  - key (string): exact key to delete.

Returns: JSON {"deleted": true, "key": string}.
Errors: returns an error when the key does not exist - run memory_list to see the valid keys.`,
      inputSchema: z.object({
        key: z.string().min(1).max(200),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const deleted = await store.delete(args.key)
        if (!deleted) return fail(`No memory stored under "${args.key}".`, 'Run memory_list to see every stored key.')
        return okJson({ deleted: true, key: args.key })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { MemoryStore } from '../store/memory.js'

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
      description: `Full-text and tag search over every saved memory note. Case-insensitive; matches inside keys, values and tags.

Args:
  - query (string): word or phrase. Empty string means "any note" (use with tags to filter).
  - tags (string[]): only notes carrying ALL of these tags.
  - author (string): only notes that agent has written, e.g. "reviewer" - useful for "what did the other agent learn?".
  - limit (number): 1-100, default 20.
  - offset (number): pagination offset.

Returns: JSON {"total": number, "count": number, "offset": number, "hits": [{key, tags, author, updatedAt, excerpt, score}]} sorted by relevance.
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

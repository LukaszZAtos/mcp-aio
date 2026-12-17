/**
 * R89: Events over MCP (SEP-3415, extension `io.modelcontextprotocol/events`).
 *
 * The extension adds two MCP methods, never tools:
 * - `events/list` lists the event types with their subscription input schema,
 *   payload schema and delivery modes (here only `poll`);
 * - `events/poll` returns lightweight occurrences for one event type, with
 *   `cursor: null` to start from now, or a saved cursor to resume. `since` and
 *   the subscription arguments filter by time and by event fields; `maxEvents`
 *   paginates and sets `hasMore`.
 *
 * Real sources feed the durable log: new feedback reports, finished background
 * tasks, stored or deleted artifacts, changes in a watched workspace or sandbox
 * file, and newly promoted skills. Events carry a type, time, id, short
 * description and a small triage data object: no secrets, no feedback message,
 * no file content and no artifact content. A token sees its own events and the
 * shared system events; the operator sees all.
 *
 * Push (`events/stream`) and webhook (`events/subscribe`) stay off in this
 * round and are documented as the next steps, in the order poll, push, webhook.
 */
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'

import { ProtocolError, type ServerContext, type ServerExtension } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { isModernRequest } from '../irreversible/mrtr.js'
import {
  EVENT_NAMES,
  decodeEventCursor,
  encodeEventCursor,
  type EventAccess,
  type EventName,
  type EventRecord,
  type EventStore,
  type WatchSnapshot,
} from '../store/events.js'
import { EVENTS_EXTENSION_ID } from './server-identity.js'

export { EVENTS_EXTENSION_ID }
export const EVENTS_POLL_INTERVAL_MS = 5_000
const EVENT_TYPE_PAGE_SIZE = 25

const emptyInputSchema = { type: 'object', properties: {}, additionalProperties: false } as const

export interface EventsExtensionDeps {
  access: () => EventAccess
  roots: { workspaceDir: string; sandboxDir: string }
}

function eventTypes(): Array<Record<string, unknown>> {
  return [
    {
      name: 'feedback.created',
      title: 'Feedback report created',
      description: 'Fires when submit_feedback accepts a new report. The event has the report id, type and tool only; read the report with the console or the existing feedback query API.',
      delivery: ['poll'],
      inputSchema: {
        type: 'object',
        properties: {
          type: { type: 'string', description: 'Only reports of this feedback type.' },
          tool: { type: 'string', description: 'Only reports about this tool.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          feedbackId: { type: 'string' },
          feedbackType: { type: 'string' },
          tool: { type: 'string' },
        },
        required: ['feedbackId', 'feedbackType'],
        additionalProperties: false,
      },
    },
    {
      name: 'task.finished',
      title: 'Background task finished',
      description: 'Fires when a durable task in the Tasks extension completes, fails or is cancelled. Read the full task with tasks/get.',
      delivery: ['poll'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only tasks of this tool.' },
          status: { type: 'string', enum: ['completed', 'failed', 'cancelled'], description: 'Only tasks with this final status.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          tool: { type: 'string' },
          status: { type: 'string', enum: ['completed', 'failed', 'cancelled'] },
        },
        required: ['taskId', 'tool', 'status'],
        additionalProperties: false,
      },
    },
    {
      name: 'artifact.created',
      title: 'Large result artifact created',
      description: 'Fires when a large tool result is stored as an artifact (R86). Read it with resources/read on agentenv://artifacts/<id>/content or artifact_read.',
      delivery: ['poll'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only artifacts created by this tool.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          artifactId: { type: 'string' },
          tool: { type: 'string' },
          totalBytes: { type: 'number' },
        },
        required: ['artifactId', 'tool'],
        additionalProperties: false,
      },
    },
    {
      name: 'artifact.deleted',
      title: 'Artifact deleted',
      description: 'Fires when an artifact is removed. Read the list with artifact_list.',
      delivery: ['poll'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only artifacts created by this tool.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: { artifactId: { type: 'string' } },
        required: ['artifactId'],
        additionalProperties: false,
      },
    },
    {
      name: 'file.changed',
      title: 'Watched file changed',
      description: 'Fires when a workspace or sandbox file changes between two polls of this event type with the same path and scope. The event has the path, change kind, size and a hash prefix only; read the file with fs_read.',
      delivery: ['poll'],
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path inside the workspace or sandbox.' },
          scope: { type: 'string', enum: ['workspace', 'sandbox'], default: 'workspace' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          scope: { type: 'string', enum: ['workspace', 'sandbox'] },
          change: { type: 'string', enum: ['created', 'modified', 'deleted'] },
          sizeBytes: { type: 'number' },
          sha256Prefix: { type: 'string' },
        },
        required: ['path', 'scope', 'change'],
        additionalProperties: false,
      },
    },
    {
      name: 'skill.promoted',
      title: 'Skill promoted',
      description: 'Fires when the skill gate promotes a skill. List published skills with skills/list and read one with resources/read on its skill:// URI.',
      delivery: ['poll'],
      inputSchema: emptyInputSchema,
      payloadSchema: {
        type: 'object',
        properties: { slug: { type: 'string' } },
        required: ['slug'],
        additionalProperties: false,
      },
    },
  ]
}

function isEventName(value: unknown): value is EventName {
  return typeof value === 'string' && (EVENT_NAMES as readonly string[]).includes(value)
}

const listParamsSchema = z.object({
  cursor: z.string().max(500).optional(),
  limit: z.number().int().min(1).max(EVENT_TYPE_PAGE_SIZE).optional(),
})

const pollParamsSchema = z.object({
  name: z.string().min(1).max(120),
  arguments: z.record(z.string(), z.unknown()).optional(),
  cursor: z.string().max(500).nullable().optional(),
  maxEvents: z.number().int().min(1).max(100).optional(),
  since: z.string().max(80).optional(),
})

function argumentString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function occurrence(event: EventRecord): Record<string, unknown> {
  return {
    eventId: event.id,
    name: event.name,
    timestamp: event.ts,
    description: event.description,
    data: event.data,
    cursor: encodeEventCursor(event.seq),
  }
}

function inside(root: string, target: string): boolean {
  const base = resolve(root)
  const resolved = resolve(target)
  return resolved === base || resolved.startsWith(`${base}${sep}`)
}

async function snapshotFile(root: string, relPath: string): Promise<WatchSnapshot | null> {
  if (!relPath || relPath.includes('\0') || relPath.length > 400) return null
  const target = resolve(root, relPath)
  if (!inside(root, target)) return null
  try {
    const stat = await lstat(target)
    if (!stat.isFile() || stat.isSymbolicLink()) return null
    const bytes = await readFile(target)
    return {
      exists: true,
      sizeBytes: bytes.byteLength,
      sha256Prefix: createHash('sha256').update(bytes).digest('hex').slice(0, 16),
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { exists: false, sizeBytes: 0, sha256Prefix: '' }
    return null
  }
}

function watchKey(access: EventAccess, scope: string, path: string): string {
  return `${access.ownerId ?? 'operator'}|${scope}|${path}`
}

function argumentsFilter(name: EventName, args: Record<string, unknown>): (event: EventRecord) => boolean {
  const tool = argumentString(args, 'tool')
  if (name === 'feedback.created') {
    const type = argumentString(args, 'type')
    return (event) => (!type || event.data.feedbackType === type) && (!tool || event.data.tool === tool)
  }
  if (name === 'task.finished') {
    const status = argumentString(args, 'status')
    return (event) => (!tool || event.data.tool === tool) && (!status || event.data.status === status)
  }
  if (name === 'artifact.created' || name === 'artifact.deleted') {
    return (event) => !tool || event.data.tool === tool
  }
  return () => true
}

/** The Events extension passed to `new McpServer(..., { extensions })`. */
export function createEventsExtension(store: EventStore, deps: EventsExtensionDeps): ServerExtension {
  return {
    id: EVENTS_EXTENSION_ID,
    setup(ctx) {
      ctx.capability({})
      const guard = (context: ServerContext): void => {
        if (!isModernRequest(context)) {
          throw new ProtocolError(-32601, 'events/* belongs to the 2026-07-28 revision; this request is on the 2025 era.')
        }
      }

      ctx.setRequestHandler('events/list', { params: listParamsSchema }, async (params, context) => {
        guard(context)
        const rawCursor = (params as { cursor?: string }).cursor
        const offset = rawCursor === undefined ? 0 : Number.parseInt(rawCursor, 10)
        if (!Number.isInteger(offset) || offset < 0 || (rawCursor !== undefined && String(offset) !== rawCursor)) {
          throw new ProtocolError(-32602, 'Invalid events/list cursor. Omit cursor to start from the first page.')
        }
        const limit = (params as { limit?: number }).limit ?? EVENT_TYPE_PAGE_SIZE
        const all = eventTypes()
        const page = all.slice(offset, offset + limit)
        const next = offset + limit < all.length ? String(offset + limit) : undefined
        return {
          resultType: 'complete',
          events: page,
          ...(next ? { nextCursor: next } : {}),
          deliveryModes: ['poll'],
          bufferTtlMs: store.ttlMs,
          maxEvents: store.maxEntries,
        }
      })

      ctx.setRequestHandler('events/poll', { params: pollParamsSchema }, async (rawParams, context) => {
        guard(context)
        const params = rawParams as z.infer<typeof pollParamsSchema>
        if (!isEventName(params.name)) {
          throw new ProtocolError(-32602, `Unknown event type "${params.name}". Call events/list to see the event types.`, {
            available: [...EVENT_NAMES],
          })
        }
        const name = params.name
        const args = (params.arguments ?? {}) as Record<string, unknown>
        const access = deps.access()
        const cursor = params.cursor ?? null
        if (cursor !== null && decodeEventCursor(cursor) === null) {
          throw new ProtocolError(-32602, 'Invalid events/poll cursor. Pass the cursor from the last result or null to start from now.')
        }
        let since = params.since
        if (since !== undefined && !Number.isFinite(Date.parse(since))) {
          throw new ProtocolError(-32602, 'Invalid since timestamp. Use an ISO 8601 time, or omit it.')
        }
        // Observed file: the first poll with cursor null stores a baseline and
        // returns no event; a later poll records a change with only metadata.
        if (name === 'file.changed') {
          const path = argumentString(args, 'path')
          const scope = argumentString(args, 'scope') ?? 'workspace'
          if (!path) throw new ProtocolError(-32602, 'file.changed needs arguments.path: a relative path in the workspace or sandbox.')
          if (scope !== 'workspace' && scope !== 'sandbox') {
            throw new ProtocolError(-32602, 'file.changed arguments.scope must be "workspace" or "sandbox".')
          }
          const root = scope === 'sandbox' ? deps.roots.sandboxDir : deps.roots.workspaceDir
          const current = await snapshotFile(root, path)
          if (!current) throw new ProtocolError(-32602, 'file.changed path must name a regular file inside the workspace or sandbox.')
          const key = watchKey(access, scope, path)
          const previous = await store.getWatch(key)
          if (cursor === null) {
            await store.setWatch(key, current)
            const fresh = await store.latestCursor()
            return {
              resultType: 'complete',
              events: [],
              cursor: fresh,
              hasMore: false,
              truncated: false,
              nextPollMs: EVENTS_POLL_INTERVAL_MS,
            }
          }
          if (previous && (previous.exists !== current.exists || previous.sha256Prefix !== current.sha256Prefix)) {
            const change = !previous.exists && current.exists ? 'created' : previous.exists && !current.exists ? 'deleted' : 'modified'
            await store.record({
              name: 'file.changed',
              ownerId: access.ownerId ?? null,
              data: {
                path,
                scope,
                change,
                sizeBytes: current.sizeBytes,
                sha256Prefix: current.sha256Prefix,
              },
            })
          }
          await store.setWatch(key, current)
          since = undefined
        }
        const limit = params.maxEvents ?? 20
        const page = await store.list({
          access,
          name,
          ...(cursor !== null ? { cursor } : {}),
          ...(cursor === null ? { cursor: null } : {}),
          ...(since !== undefined ? { since } : {}),
          limit,
          filter: name === 'file.changed'
            ? (event) => event.data.path === argumentString(args, 'path') &&
              event.data.scope === (argumentString(args, 'scope') ?? 'workspace')
            : argumentsFilter(name, args),
        })
        return {
          resultType: 'complete',
          events: page.events.map(occurrence),
          cursor: page.cursor,
          hasMore: page.hasMore,
          truncated: page.truncated,
          nextPollMs: page.hasMore ? 0 : EVENTS_POLL_INTERVAL_MS,
        }
      })
    },
  }
}

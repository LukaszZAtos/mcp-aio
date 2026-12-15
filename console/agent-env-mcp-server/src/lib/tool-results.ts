import { z } from 'zod'

import { failCode, type ToolTextResult } from './result.js'

/**
 * R3 result rules: compact list rows by default, one cursor pagination shape,
 * and one error constructor with a repair hint.
 *
 * Every list tool that uses this module accepts `detail` (`compact` default,
 * `full` for every field), `cursor` and `limit`, and still accepts the legacy
 * flat `offset` (when the tool had one) and `limit`. The cursor is an opaque
 * base64url offset token, so it stays stable across calls and pagination never
 * duplicates or skips an item as long as the underlying list is unchanged.
 */
export type ResultDetail = 'compact' | 'full'

export const detailField = z.enum(['compact', 'full']).optional().default('compact')

export const cursorField = z.string().max(512).optional()

export const limitField = z.number().int().min(1).max(500).optional()

export const offsetField = z.number().int().min(0).optional()

export function resolveDetail(value: unknown): ResultDetail {
  return value === 'full' ? 'full' : 'compact'
}

export function encodeCursor(offset: number): string {
  return Buffer.from(`v1:${Math.max(0, Math.floor(offset))}`, 'utf8').toString('base64url')
}

export function decodeCursor(cursor: string): number | null {
  try {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf8')
    const match = /^v1:(\d+)$/.exec(decoded)
    if (!match) return null
    const offset = Number.parseInt(match[1]!, 10)
    return Number.isSafeInteger(offset) && offset >= 0 ? offset : null
  } catch {
    return null
  }
}

export interface PageRequest {
  cursor?: unknown
  limit?: unknown
  offset?: unknown
}

export interface PageDefaults {
  defaultLimit: number
  maxLimit?: number
}

export interface PageWindow {
  offset: number
  limit: number
}

export function readPageWindow(
  request: PageRequest,
  defaults: PageDefaults,
): { window: PageWindow; error?: undefined } | { window?: undefined; error: ToolTextResult } {
  const maxLimit = Math.max(1, defaults.maxLimit ?? 500)
  const rawLimit = typeof request.limit === 'number' && Number.isFinite(request.limit) ? request.limit : defaults.defaultLimit
  const limit = Math.min(Math.max(Math.floor(rawLimit), 1), maxLimit)
  if (typeof request.cursor === 'string' && request.cursor.trim().length > 0) {
    const offset = decodeCursor(request.cursor.trim())
    if (offset === null) {
      return {
        error: failCode(
          'INVALID_CURSOR',
          'The cursor is not valid for this list tool.',
          'Pass only the nextCursor returned by the previous call, or omit cursor to start from the first page.',
        ),
      }
    }
    return { window: { offset, limit } }
  }
  const rawOffset =
    typeof request.offset === 'number' && Number.isFinite(request.offset) ? Math.floor(request.offset) : 0
  return { window: { offset: Math.max(0, rawOffset), limit } }
}

export interface PageResult<T> {
  items: T[]
  offset: number
  limit: number
  total: number
  returned: number
  nextCursor: string | null
}

export function paginateItems<T>(items: T[], window: PageWindow): PageResult<T> {
  const offset = Math.max(0, window.offset)
  const limit = Math.max(1, window.limit)
  const slice = items.slice(offset, offset + limit)
  const nextOffset = offset + slice.length
  const nextCursor = nextOffset < items.length ? encodeCursor(nextOffset) : null
  return { items: slice, offset, limit, total: items.length, returned: slice.length, nextCursor }
}

/** The one pagination shape every list result carries. */
export function pageMeta(page: PageResult<unknown>): Record<string, unknown> {
  return {
    total: page.total,
    limit: page.limit,
    nextCursor: page.nextCursor,
    pagination: {
      limit: page.limit,
      total: page.total,
      returned: page.returned,
      nextCursor: page.nextCursor,
    },
  }
}

/** Shared error constructor: stable code, domain message, repair hint. */
export function toolError(code: string, message: string, hint: string): ToolTextResult {
  return failCode(code, message, hint)
}

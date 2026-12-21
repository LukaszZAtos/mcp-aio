/**
 * R441 / T168: safe error detail for unexpected `/mcp` handler exceptions.
 *
 * An unexpected exception gets one fixed JSON-RPC error (`-32603`, "Internal
 * server error") plus a short correlation id in `error.data.correlationId`.
 * The full redacted error is logged with the same id so an operator can find
 * the line; the client response carries no internal path, module or URL.
 */
import { randomBytes } from 'node:crypto'

import { redactText } from './redact.js'
import { formatSafeError } from './safe-log.js'

export const INTERNAL_ERROR_CODE = -32603
export const INTERNAL_ERROR_MESSAGE = 'Internal server error'

const TOOL_HANDLER_ERROR_MARKER = '__mcp_aio_internal_handler_error__:'
const CORRELATION_ID_PATTERN = /^[a-f0-9]{16}$/

export function newCorrelationId(): string {
  return randomBytes(8).toString('hex')
}

export function internalErrorResponse(
  correlationId: string,
  id: string | number | null = null,
): {
  jsonrpc: '2.0'
  id: string | number | null
  error: { code: number; message: string; data: { correlationId: string } }
} {
  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: INTERNAL_ERROR_CODE,
      message: INTERNAL_ERROR_MESSAGE,
      data: { correlationId },
    },
  }
}

/** An internal marker thrown only long enough for the SDK catch to replace it. */
export function markedToolHandlerError(correlationId: string): Error {
  return new Error(`${TOOL_HANDLER_ERROR_MARKER}${correlationId}`)
}

export function correlationIdFromMarkedToolHandlerError(message: string): string | null {
  if (!message.startsWith(TOOL_HANDLER_ERROR_MARKER)) return null
  const correlationId = message.slice(TOOL_HANDLER_ERROR_MARKER.length)
  return CORRELATION_ID_PATTERN.test(correlationId) ? correlationId : null
}

/**
 * Safe server-log text for an unexpected thrown value. An Error or string is
 * formatted like `formatSafeError`; a thrown object is serialised and redacted
 * too, so an unexpected non-Error value still reaches the log without secrets.
 */
export function describeUnexpectedError(error: unknown, extraSecrets: string[] = []): string {
  const base = formatSafeError(error, { extraSecrets, includeMessage: true })
  if (error instanceof Error || typeof error === 'string') return base
  let serialized: string
  try {
    serialized = JSON.stringify(error) ?? String(error)
  } catch {
    serialized = String(error)
  }
  const redacted = redactText(serialized, extraSecrets).replace(/\s+/g, ' ').trim().slice(0, 400)
  return redacted ? `${base}: ${redacted}` : base
}

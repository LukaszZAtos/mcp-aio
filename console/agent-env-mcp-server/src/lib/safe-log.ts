/**
 * R206 (L5): shared safe error log helper.
 *
 * Logs only the error class name and a string error code by default, like
 * `logTickFailure` in `dojo-scheduler.ts` (R196). Callers can add the error
 * message with `includeMessage: true`; it is always passed through
 * `redactText` with the known secret patterns and any `extraSecrets` (for
 * example `stores.secrets.rawValues()`).
 */
import { redactText } from './redact.js'

export interface SafeErrorLogOptions {
  /** Secret values to redact from the message when it is included. */
  extraSecrets?: string[]
  /** Include the redacted error message after class and code. Default: false. */
  includeMessage?: boolean
}

export interface SafeErrorDetails {
  name: string
  code: string | null
  message: string | null
}

function errorName(error: unknown): string {
  return error instanceof Error && error.name ? error.name : 'Error'
}

function errorCode(error: unknown): string | null {
  const raw = (error as { code?: unknown } | null)?.code
  return typeof raw === 'string' && raw.length > 0 ? raw.slice(0, 80) : null
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || ''
  return typeof error === 'string' ? error : ''
}

export function safeErrorDetails(error: unknown, options: SafeErrorLogOptions = {}): SafeErrorDetails {
  const name = errorName(error)
  const code = errorCode(error)
  const raw = errorText(error)
  const message =
    options.includeMessage && raw
      ? redactText(raw, options.extraSecrets ?? []).replace(/\s+/g, ' ').trim().slice(0, 400) || null
      : null
  return { name, code, message }
}

export function formatSafeError(error: unknown, options: SafeErrorLogOptions = {}): string {
  const details = safeErrorDetails(error, options)
  const head = `${details.name}${details.code ? `, code ${details.code}` : ''}`
  return details.message ? `${head}: ${details.message}` : head
}

export function logSafeError(prefix: string, error: unknown, options: SafeErrorLogOptions = {}): void {
  process.stderr.write(`${prefix} (${formatSafeError(error, options)})\n`)
}

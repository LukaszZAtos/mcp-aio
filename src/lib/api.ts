import { getLocalTabInstanceId, notifyCrossTabMutationFromApi } from './agent-state-sync'

export class ApiRequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let inMemoryBearerToken: string | null = null
let onUnauthorizedCallback: (() => void) | null = null

export function setMemoryBearerToken(token: string | null): void {
  inMemoryBearerToken = token
}

export function getMemoryBearerToken(): string | null {
  return inMemoryBearerToken
}

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorizedCallback = fn
}

export function normalizeApiRequestBody(rawBody: unknown): {
  serializedBody: string | undefined
  normalizedBodyForSync: unknown
} {
  if (rawBody === undefined) {
    return { serializedBody: undefined, normalizedBodyForSync: undefined }
  }
  if (typeof rawBody === 'string') {
    const trimmed = rawBody.trim()
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        const parsedBody: unknown = JSON.parse(trimmed)
        if (parsedBody !== null && typeof parsedBody === 'object') {
          return {
            serializedBody: rawBody,
            normalizedBodyForSync: parsedBody,
          }
        }
      } catch {
        // Fall through to standard JSON.stringify below if string is not valid JSON object/array
      }
    }
  }
  return {
    serializedBody: JSON.stringify(rawBody),
    normalizedBodyForSync: rawBody,
  }
}

export async function apiRequest<T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    body?: unknown
    skipAuth?: boolean
    signal?: AbortSignal
  },
): Promise<T> {
  const method = options?.method ?? 'GET'
  const { serializedBody, normalizedBodyForSync } = normalizeApiRequestBody(options?.body)
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-MCP-Tab-Id': getLocalTabInstanceId(),
  }
  if (serializedBody !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (!options?.skipAuth && inMemoryBearerToken) {
    headers.Authorization = `Bearer ${inMemoryBearerToken}`
  }

  const response = await fetch(path, {
    method,
    headers,
    ...(serializedBody !== undefined ? { body: serializedBody } : {}),
    ...(options?.signal ? { signal: options.signal } : {}),
  })

  if (response.status === 204) {
    notifyCrossTabMutationFromApi(method, path, normalizedBodyForSync, null)
    return undefined as T
  }

  const rawText = await response.text()
  let parsed: unknown = null
  let parseFailed = false
  try {
    parsed = rawText.trim() ? JSON.parse(rawText) : null
  } catch {
    parsed = null
    parseFailed = true
  }

  if (!response.ok) {
    if (response.status === 401 && !options?.skipAuth && onUnauthorizedCallback) {
      onUnauthorizedCallback()
    }
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Błąd żądania HTTP (${response.status})`
    throw new ApiRequestError(response.status, errMsg)
  }

  if (parseFailed || parsed === null) {
    throw new ApiRequestError(
      response.status,
      'Serwer zwrócił nieprawidłową lub pustą odpowiedź JSON. Odśwież widok lub sprawdź połączenie z backendem.',
    )
  }

  notifyCrossTabMutationFromApi(method, path, normalizedBodyForSync, parsed)
  return parsed as T
}

export interface StreamEventMessage {
  type: string
  ts: string
  payload?: Record<string, unknown>
}

export async function openRealtimeEventStream(callbacks: {
  onOpen: () => void
  onEvent: (msg: StreamEventMessage) => void
  onDisconnect: () => void
}): Promise<() => void> {
  if (!inMemoryBearerToken) {
    callbacks.onDisconnect()
    return () => undefined
  }
  const { ticket } = await apiRequest<{ ticket: string }>('/api/events/ticket', { method: 'POST' })
  const es = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}`)

  es.onopen = () => {
    callbacks.onOpen()
  }
  es.onmessage = (evt) => {
    try {
      const parsed = JSON.parse(evt.data) as StreamEventMessage
      callbacks.onEvent(parsed)
    } catch {
      // Ignore malformed frame
    }
  }
  es.onerror = () => {
    es.close()
    callbacks.onDisconnect()
  }

  return () => {
    es.close()
  }
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return new Intl.DateTimeFormat('pl-PL', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(ms))
}

export function formatRelativeSeconds(iso: string | null | undefined): string {
  if (!iso) return '—'
  const diffSec = Math.round((Date.now() - Date.parse(iso)) / 1000)
  if (!Number.isFinite(diffSec)) return iso
  if (diffSec < 5) return 'przed chwilą'
  if (diffSec < 60) return `${diffSec} s temu`
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min temu`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} godz. temu`
  return `${Math.floor(diffSec / 86400)} dni temu`
}

export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

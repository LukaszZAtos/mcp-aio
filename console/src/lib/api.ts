import { getLocalTabInstanceId, notifyCrossTabMutationFromApi } from './agent-state-sync'
import { formatDate, formatRelative, readLang, t } from './i18n'

export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string | null

  constructor(status: number, message: string, code: string | null = null) {
    super(message)
    this.status = status
    this.code = code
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

export async function apiRequest<T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    body?: unknown
    signal?: AbortSignal
    skipAuth?: boolean
  },
): Promise<T> {
  const method = options?.method ?? 'GET'
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-MCP-Tab-Id': getLocalTabInstanceId(),
    // Server-side text (for example the product metric notes) answers in the
    // language the console is showing.
    'Accept-Language': readLang(),
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (!options?.skipAuth && inMemoryBearerToken) {
    headers.Authorization = `Bearer ${inMemoryBearerToken}`
  }

  // A caller may hand over a body that is already JSON text. Sending it through
  // JSON.stringify again would wrap it in a second layer of quotes and the server
  // would answer 400 "not valid JSON", so pass a string body through untouched.
  let requestBodyObject = options?.body
  let serializedBody: string | undefined
  if (options?.body !== undefined) {
    if (typeof options.body === 'string') {
      serializedBody = options.body
      try {
        requestBodyObject = JSON.parse(options.body) as unknown
      } catch {
        requestBodyObject = options.body
      }
    } else {
      serializedBody = JSON.stringify(options.body)
    }
  }

  const request = () => fetch(path, {
    signal: options?.signal,
    method,
    headers,
    ...(serializedBody !== undefined ? { body: serializedBody } : {}),
  })

  let response = await request()
  // Only retry dashboard reads. Never replay a completion, key change or probe.
  if (method === 'GET' && ['/api/inference/providers', '/api/inference/latency-monitor', '/api/tools/catalog', '/api/overview'].includes(path)) {
    for (const delay of [500, 1500]) {
      if (![502, 503, 504].includes(response.status)) break
      await response.body?.cancel().catch(() => undefined)
      await new Promise(resolve => setTimeout(resolve, delay))
      options?.signal?.throwIfAborted()
      if (headers.Authorization && headers.Authorization !== 'Bearer ' + inMemoryBearerToken) {
        throw new DOMException('Session changed', 'AbortError')
      }
      response = await request()
    }
  }

  if (response.status === 204) {
    notifyCrossTabMutationFromApi(method, path, requestBodyObject, null)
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
    if (response.status === 401 && !options?.skipAuth && !options?.signal?.aborted &&
      headers.Authorization === (inMemoryBearerToken ? `Bearer ${inMemoryBearerToken}` : undefined) && onUnauthorizedCallback) {
      onUnauthorizedCallback()
    }
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : t('http.error', { status: response.status })
    const code = parsed && typeof parsed === 'object' && 'code' in parsed && typeof parsed.code === 'string'
      ? parsed.code : null
    throw new ApiRequestError(response.status, errMsg, code)
  }

  if (parseFailed || parsed === null) {
    throw new ApiRequestError(
      response.status,
      t('http.badJson'),
    )
  }

  notifyCrossTabMutationFromApi(method, path, requestBodyObject, parsed)
  return parsed as T
}

export interface StreamEventMessage {
  type: string
  ts: string
  payload?: Record<string, unknown>
}

// Return cleanup immediately, even while the first one-time ticket is pending.
export function openRealtimeEventStream(callbacks: {
  onOpen: (reconnected: boolean) => void
  onEvent: (msg: StreamEventMessage) => void
  onDisconnect: () => void
}): () => void {
  const token = inMemoryBearerToken
  let stopped = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let attempt: AbortController | undefined
  let stream: EventSource | undefined

  function release() {
    clearTimeout(timer)
    attempt?.abort()
    stream?.close()
    stream = undefined
  }

  async function connect() {
    if (stopped || token !== inMemoryBearerToken) return
    if (!token) {
      callbacks.onDisconnect()
      return
    }
    const controller = new AbortController()
    attempt = controller
    const active = () => !controller.signal.aborted && token === inMemoryBearerToken

    function disconnect(retry = true) {
      if (!active()) return
      release()
      callbacks.onDisconnect()
      if (retry && !stopped) {
        const delay = Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5))
        timer = setTimeout(connect, delay)
      }
    }

    // The server emits a heartbeat every 20s. Silent proxy disconnects
    // don't always trigger EventSource.onerror, so allow three missed beats.
    function armWatchdog() {
      clearTimeout(timer)
      timer = setTimeout(() => disconnect(), 65_000)
    }

    armWatchdog()
    try {
      const { ticket } = await apiRequest<{ ticket: string }>('/api/events/ticket', {
        method: 'POST', signal: controller.signal,
      })
      if (!active()) return
      if (!ticket) return disconnect(false)
      stream = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}`)
      stream.onopen = () => {
        if (!active()) return
        armWatchdog()
        const reconnected = failures > 0
        failures = 0
        callbacks.onOpen(reconnected)
      }
      stream.onmessage = (evt) => {
        if (!active()) return
        armWatchdog()
        try {
          callbacks.onEvent(JSON.parse(evt.data) as StreamEventMessage)
        } catch {
          // Ignore malformed frames.
        }
      }
      // Native auto-reconnect would reuse an already consumed ticket.
      stream.onerror = () => disconnect()
    } catch (error) {
      disconnect(error instanceof ApiRequestError
        ? error.status >= 500 || error.status === 408 || error.status === 429
        : error instanceof TypeError)
    }
  }

  void connect()
  return () => {
    stopped = true
    release()
  }
}

// Dates and relative times go through `Intl` with the chosen language, so the
// month names, the word order and the Polish plural forms are the browser's job,
// not a hand-built string.
export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return formatDate(new Date(ms), { dateStyle: 'short', timeStyle: 'medium' })
}

export function formatRelativeSeconds(iso: string | null | undefined): string {
  return formatRelative(iso)
}

export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/**
 * Small HTTP layer for the source catalogs. Every outbound call has a timeout
 * and a size cap, and every failure is turned into a sentence an agent can act
 * on, because a remote catalog that cannot be reached must not look like a
 * broken tool.
 */

const MAX_BYTES = 4_000_000

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export interface FetchOptions {
  timeoutMs: number
  headers?: Record<string, string>
  method?: string
  body?: string
}

export interface TextResponse {
  url: string
  status: number
  text: string
  contentType: string
}

export interface JsonResponse {
  url: string
  status: number
  data: unknown
  headers: Headers
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/** A status-specific next step, so a 404 is not reported as "something failed". */
function statusHint(status: number): string {
  if (status === 401 || status === 403) return ' Check the token or credentials the service needs (AGENT_ENV_GITHUB_TOKEN for GitHub).'
  if (status === 404) return ' Check the repository, path and ref; a private repository needs a token.'
  if (status === 429) return ' The service is rate limiting: wait, or set AGENT_ENV_GITHUB_TOKEN to raise the GitHub limit.'
  if (status >= 500) return ' The service itself is failing; retry later.'
  return ''
}

export async function fetchText(url: string, options: FetchOptions): Promise<TextResponse> {
  if (!isHttpUrl(url)) throw new HttpError(0, `"${url}" is not an http(s) URL.`)
  const headers: Record<string, string> = {
    'user-agent': 'agent-env-mcp',
    ...(options.headers ?? {}),
  }
  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined ? { body: options.body } : {}),
      redirect: 'follow',
      signal: AbortSignal.timeout(options.timeoutMs),
    })
  } catch (error) {
    const name = (error as Error).name
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new HttpError(0, `No answer from ${url} within ${options.timeoutMs} ms.`)
    }
    throw new HttpError(0, `Could not reach ${url}: ${(error as Error).message}`)
  }
  if (!response.ok) {
    throw new HttpError(response.status, `${new URL(url).host} answered ${response.status} for ${url}.${statusHint(response.status)}`)
  }
  const text = await response.text()
  if (text.length > MAX_BYTES) {
    throw new HttpError(response.status, `${url} returned ${text.length} characters, more than the ${MAX_BYTES} cap.`)
  }
  return { url: response.url || url, status: response.status, text, contentType: response.headers.get('content-type') ?? '' }
}

export async function fetchJson(url: string, options: FetchOptions): Promise<JsonResponse> {
  const response = await fetchText(url, {
    ...options,
    headers: { accept: 'application/json', ...(options.headers ?? {}) },
  })
  try {
    return { url: response.url, status: response.status, data: JSON.parse(response.text) as unknown, headers: new Headers() }
  } catch {
    throw new HttpError(response.status, `${url} did not return JSON: ${response.text.slice(0, 160).replace(/\s+/g, ' ')}`)
  }
}

import { pathToFileURL } from 'node:url'

const routes = ['/api/overview', '/api/inference/providers']

// Never print response bodies, unrestricted headers, exception messages or URLs.
export async function probeDashboard(origin, token, timeoutMs = 30000) {
  const url = new URL(origin)
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('HTTPS required')
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash || !token?.trim()) {
    throw new Error('Expected a bare origin and a token')
  }
  return Promise.all(routes.map(async path => {
    const started = performance.now()
    const result = {
      timestamp: new Date().toISOString(), path, status: null, requestId: null,
      prehandlerMs: null, handlerMs: null, elapsedMs: null, outcome: 'network',
    }
    const signal = AbortSignal.timeout(timeoutMs)
    try {
      const response = await fetch(new URL(path, url), {
        signal, redirect: 'manual', headers: { Authorization: 'Bearer ' + token.trim() },
      })
      result.status = response.status
      const id = response.headers.get('x-mcp-request-id')
      if (id && /^[a-f0-9]{32}$/.test(id)) result.requestId = id
      const timing = response.headers.get('server-timing') ?? ''
      for (const match of timing.matchAll(/(?:^|,)\s*(prehandler|handler);dur=(\d{1,10})\s*(?=,|$)/g)) {
        result[match[1] + 'Ms'] = Number(match[2])
      }
      if (response.status !== 200) {
        result.outcome = 'http'
        await response.body?.cancel()
      } else {
        const data = await response.json()
        const valid = path === routes[0] ? Boolean(data?.caller) : Array.isArray(data?.providers)
        result.outcome = valid ? 'ok' : 'invalid-body'
      }
    } catch (error) {
      if (signal.aborted) result.outcome = 'timeout'
      else if (error instanceof SyntaxError) result.outcome = 'invalid-body'
    }
    result.elapsedMs = Math.round(performance.now() - started)
    return result
  }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const rows = await probeDashboard(process.argv[2], process.env.MCP_DASHBOARD_TOKEN)
    for (const row of rows) console.log(JSON.stringify(row))
    if (rows.some(row => row.outcome !== 'ok')) process.exitCode = 1
  } catch {
    console.error('Supply a trusted HTTPS origin (HTTP allowed on loopback) and MCP_DASHBOARD_TOKEN.')
    process.exitCode = 2
  }
}

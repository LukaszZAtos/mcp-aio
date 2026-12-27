#!/usr/bin/env node
// R330: short Docker health probe for the console image.
// The health route is open even when auth is on. If /api/health does not
// answer ok, a 401 from /mcp without a token also proves the process answers.
const port = process.env.PORT?.trim() || '3000'
const base = `http://127.0.0.1:${port}`
// R547: each request gets 4 s by default (2 requests stay under the Docker
// healthcheck timeout of 15 s); QEMU arm64 slow starts can raise it with
// HEALTHCHECK_TIMEOUT_MS, capped at 7 s.
const rawTimeout = Number(process.env.HEALTHCHECK_TIMEOUT_MS)
const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.min(rawTimeout, 7000) : 4000

async function probe() {
  try {
    const health = await fetch(`${base}/api/health`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (health.ok) {
      const body = await health.json().catch(() => null)
      if (body && body.ok === true) return 0
    }
  } catch {
    // Try the MCP route below as the second proof that the process answers.
  }
  try {
    const mcp = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'healthcheck', version: '1.0.0' } },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    // With auth on, /mcp answers 401 without a token; that proves the process is alive.
    return mcp.status === 401 ? 0 : 1
  } catch {
    return 1
  }
}

process.exit(await probe())

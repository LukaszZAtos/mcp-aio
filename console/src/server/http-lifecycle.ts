// R571: post-listen HTTP server helpers moved out of server-core.ts.
import { createServer as createHttpServer } from 'node:http'
import { join, extname } from 'node:path'
import express from 'express'
import { formatByteLimit, resolveRequestLimits, type RequestLimits } from '../../agent-env-mcp-server/src/lib/request-limits.js'
import { previousAssets } from './previous-assets.js'
import { gzipAssets } from './request-middleware.js'

/**
 * R475: apply HTTP server door limits. maxHeaderSize is passed to
 * createHttpServer; this installs the JSON clientError answer, the header
 * count bypass and Node's fallback timeouts. The Express guard owns the
 * per-request JSON 408/431 answers.
 */
export function applyHttpServerRequestLimits(
  httpServer: ReturnType<typeof createHttpServer>,
  limits: RequestLimits = resolveRequestLimits(),
): void {
  httpServer.maxHeadersCount = 0
  httpServer.headersTimeout = Math.min(limits.requestTimeoutMs, limits.slowBodyTimeoutMs)
  // The Express request timer answers 408 JSON first; Node's server timeout is
  // a backup for requests that never reach Express (for example slow headers).
  httpServer.requestTimeout = limits.requestTimeoutMs + 1000
  httpServer.keepAliveTimeout = Math.min(5000, limits.requestTimeoutMs)
  httpServer.on('clientError', (error, socket) => {
    if (!socket.writable || socket.destroyed) return
    const errno = (error as NodeJS.ErrnoException).code ?? ''
    const status = errno === 'HPE_HEADER_OVERFLOW' ? 431 : errno === 'ERR_HTTP_REQUEST_TIMEOUT' ? 408 : 400
    const code = status === 431 ? 'HEADERS_TOO_LARGE' : status === 408 ? 'REQUEST_TIMEOUT' : 'MALFORMED_HTTP_REQUEST'
    const message =
      status === 431
        ? 'Request headers are too large.'
        : status === 408
          ? 'Request timed out.'
          : 'Malformed HTTP request.'
    const hint =
      status === 431
        ? `Send request headers of at most ${formatByteLimit(limits.maxHeaderBytes)}.`
        : status === 408
          ? 'Retry the request.'
          : 'Send a valid HTTP request.'
    const body = JSON.stringify({
      error: message,
      code,
      hint,
      ...(status === 431 ? { limitBytes: limits.maxHeaderBytes } : {}),
      ...(status === 408 ? { timeoutMs: limits.requestTimeoutMs } : {}),
    })
    const reason =
      status === 431 ? 'Request Header Fields Too Large' : status === 408 ? 'Request Timeout' : 'Bad Request'
    try {
      socket.end(
        `HTTP/1.1 ${status} ${reason}\r\nContent-Type: application/json; charset=utf-8\r\n` +
          `Content-Length: ${Buffer.byteLength(body)}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n${body}`,
      )
    } catch {
      socket.destroy()
    }
  })
}

/**
 * T121 / R378: bind the post-listen upstream reprobe to the real listen path.
 * The callback and health endpoint never wait for the background probe.
 */
export function listenWithUpstreamReprobe(
  httpServer: ReturnType<typeof createHttpServer>,
  port: number,
  bindHost: string,
  upstreams: { reprobeEnabled: () => Promise<void> },
  onListening?: () => void,
): ReturnType<typeof createHttpServer> {
  httpServer.listen(port, bindHost, () => {
    onListening?.()
    void upstreams.reprobeEnabled().catch(() => console.warn('[federation] unable to load upstream records'))
  })
  return httpServer
}

export function consoleBindHost(env: NodeJS.ProcessEnv): string {
  return env.AGENT_ENV_BIND_HOST?.trim() || '0.0.0.0'
}

export function serveConsoleClient(
  app: express.Express,
  distPath: string,
  options?: { autoUpdateDir?: string; previousSha?: string | null },
): void {
  app.use(gzipAssets(distPath))
  app.use(express.static(distPath))
  if (options?.autoUpdateDir) {
    app.use('/assets', previousAssets(options.autoUpdateDir, options.previousSha ?? null))
  }
  app.use('/assets', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendStatus(404)
  })
  app.get('*', (req, res) => {
    res.vary('Accept')
    if (extname(req.path) || !req.accepts('html')) {
      res.setHeader('Cache-Control', 'no-store')
      res.sendStatus(404)
      return
    }
    res.sendFile(join(distPath, 'index.html'))
  })
}

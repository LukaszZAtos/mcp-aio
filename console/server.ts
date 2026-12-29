import 'dotenv/config'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { logSafeError } from './agent-env-mcp-server/src/lib/safe-log.js'
import { consoleRoot } from './agent-env-mcp-server/src/lib/asset-paths.js'
import { startupTiming } from './src/server/startup-timing.js'

const core = await import('./server-core.js')

export const {
  MCP_PROTOCOL_ERAS,
  SUPPORTED_REQUEST_ENCODINGS,
  REQUEST_BODY_JSON_LIMIT_BYTES,
  REQUEST_BODY_FORM_LIMIT_BYTES,
  createMcpAioApp,
  applyHttpServerRequestLimits,
  listenWithUpstreamReprobe,
  consoleBindHost,
  serveConsoleClient,
  startupDiag,
} = core

export type {
  AuthenticatedCaller,
  McpExchangeState,
  LegacyMcpSession,
  LegacyInFlightEntry,
  ExternalMcpSessionSummary,
  ScopeElevation,
} from './server-core.js'

async function startServer() {
  const startupPhase = startupTiming()
  startupPhase('modules')
  startupDiag('server-start')
  // R180: a rejected promise in a background consumer must not stop the
  // process. Log it and keep serving the console behind the proxy.
  process.on('unhandledRejection', (reason) => {
    logSafeError('[unhandled-rejection]', reason, { includeMessage: true })
  })
  const { app, requestLimits, stores, autoUpdate, autoUpdateConfig, stopBackground, startBackgroundTasks } = await createMcpAioApp(undefined, { startupPhase })
  startupPhase('routes')
  startupDiag('app-ready')
  const port = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000
  const httpServer = createHttpServer({ maxHeaderSize: requestLimits.maxHeaderBytes }, app)
  applyHttpServerRequestLimits(httpServer, requestLimits)

  // R148: graceful restart after a verified auto-update. Let in-flight
  // requests finish, close the listener, then either ask the entrypoint to
  // spawn the new `current` version (exit 75) or re-exec it directly.
  autoUpdate.setRestartHandler(async ({ versionDir }) => {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        httpServer.closeAllConnections?.()
        resolve()
      }, 10_000)
      timer.unref?.()
      httpServer.close(() => {
        clearTimeout(timer)
        resolve()
      })
      httpServer.closeIdleConnections?.()
    })
    try {
      await stopBackground()
    } catch {
      // A failed cleanup must not keep the old process alive forever.
    }
    if (process.env.MCP_AIO_ENTRYPOINT === '1') {
      process.exit(75)
    }
    const entry = join(versionDir, 'console', 'dist-server', 'server.mjs')
    const child = spawn(process.execPath, ['--enable-source-maps', '--max-old-space-size=192', '--max-semi-space-size=4', entry], {
      cwd: join(versionDir, 'console'),
      env: { ...process.env, PORT: String(port) },
      stdio: 'inherit',
    })
    child.unref()
    process.exit(0)
  })

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distPath = resolve(consoleRoot(), 'dist')
    if (existsSync(distPath)) {
      const previous = autoUpdateConfig.enabled ? (await autoUpdate.loadState()).previousSha : null
      serveConsoleClient(app, distPath, {
        autoUpdateDir: autoUpdateConfig.enabled ? autoUpdateConfig.dir : undefined,
        previousSha: previous,
      })
    }
  }

  const bindHost = consoleBindHost(process.env)
  listenWithUpstreamReprobe(httpServer, port, bindHost, stores.upstreams, () => {
    startupPhase('listen')
    startupDiag('listening')
    // R317: NODE_COMPILE_CACHE is off by default. When an operator opts in by
    // setting that environment variable, persist the V8 compile cache after the
    // startup modules are compiled; a long-running server does not exit on
    // SIGTERM, so Node would otherwise never write the cache to disk. Older
    // Node versions may lack these helpers, so load them through require and
    // check at runtime.
    if (process.env.NODE_COMPILE_CACHE) {
      const nodeModule = createRequire(import.meta.url)('node:module') as {
        getCompileCacheDir?: () => string | undefined
        flushCompileCache?: () => void
      }
      if (typeof nodeModule.getCompileCacheDir === 'function' && nodeModule.getCompileCacheDir()) {
        try {
          nodeModule.flushCompileCache?.()
        } catch {
          // A read-only or full cache directory must not stop the server.
        }
        startupDiag('compile-cache-flush')
      }
    }
    startBackgroundTasks()
    process.stdout.write(`MCP-AIO server listening on http://${bindHost.includes(':') ? '[' + bindHost + ']' : bindHost}:${port} (MCP HTTP: /mcp)\n`)
    void autoUpdate.markBooted().catch((error) => {
      logSafeError('[auto-update] boot mark failed', error)
    })
    void autoUpdate.start().catch((error) => {
      logSafeError('[auto-update] start failed', error)
    })
  })
}

const isDirectExecution =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectExecution) {
  startServer().catch((err) => {
    logSafeError('Failed to start MCP-AIO server', err, { includeMessage: true })
    process.exit(1)
  })
}

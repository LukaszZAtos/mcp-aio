/**
 * Minimal console process for the OAuth restart and two-replica tests.
 * It reads AGENT_ENV_HOME and AGENT_ENV_WORKSPACE_DIR from the environment,
 * listens on a free loopback port and prints OAUTH_CHILD_READY <port>.
 */
import { createMcpAioApp } from '../server.js'

const { app, stopBackground } = await createMcpAioApp(undefined, { disableScheduler: true })
const server = app.listen(0, '127.0.0.1', () => {
  const address = server.address()
  if (address && typeof address === 'object') {
    process.stdout.write(`OAUTH_CHILD_READY ${address.port}\n`)
  }
})

const shutdown = async () => {
  await stopBackground().catch(() => undefined)
  server.closeAllConnections?.()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1000).unref()
}
process.on('SIGTERM', () => void shutdown())
process.on('SIGINT', () => void shutdown())

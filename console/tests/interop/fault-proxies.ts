/**
 * Real nginx/Caddy launchers and a deterministic connection-drop proxy for the
 * failure-recovery suite. The proxy configs are the shipped templates in
 * `console/deploy/proxy/`; no test-only proxy directives are added, except
 * nginx `master_process off` so one process can be killed abruptly in a test.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { request as httpRequest } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { consoleRoot, delay, freePort } from './harness.js'

export interface ProxyRun {
  name: string
  version: string
  origin: string
  killHard(): Promise<void>
  stop(): Promise<void>
}

function findBinary(name: 'NGINX_BIN' | 'CADDY_BIN', command: string, args: string[]): { path: string; version: string } {
  const candidates: string[] = []
  const fromEnv = process.env[name]?.trim()
  if (fromEnv) candidates.push(fromEnv)
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir) candidates.push(join(dir, command))
  }
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, args, { encoding: 'utf8' })
    if (!probe.error && probe.status === 0) {
      return { path: candidate, version: `${probe.stdout ?? ''}${probe.stderr ?? ''}`.trim().split('\n')[0] ?? command }
    }
  }
  throw new Error(
    `${command} binary not found; set ${name} or add ${command} to PATH. ` +
      'The failure-recovery suite does not skip, because an unchecked proxy would hide dropped SSE events.',
  )
}

async function waitForProxy(origin: string, child: ChildProcess, getLogs: () => string): Promise<void> {
  const startedAt = Date.now()
  while (Date.now() - startedAt < 15_000) {
    if (child.exitCode !== null) {
      throw new Error(`proxy exited with code ${child.exitCode} before it was ready:\n${getLogs().slice(-2000)}`)
    }
    try {
      const res = await fetch(`${origin}/mcp?profile=full`)
      await res.arrayBuffer().catch(() => undefined)
      if (res.status > 0) return
    } catch {
      await delay(50)
    }
  }
  throw new Error(`proxy did not become ready within 15 s:\n${getLogs().slice(-2000)}`)
}

async function killChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return
  child.kill('SIGKILL')
  await Promise.race([new Promise<void>((done) => child.once('exit', () => done())), delay(1500)])
}

export async function startNginx(upstreamPort: number): Promise<ProxyRun> {
  const binary = findBinary('NGINX_BIN', 'nginx', ['-v'])
  const prefix = await mkdtemp(join(tmpdir(), 'mcp-failure-nginx-'))
  const port = await freePort()
  const nginxOrigin = `http://127.0.0.1:${port}`
  const template = await readFile(join(consoleRoot, 'deploy', 'proxy', 'nginx-mcp.conf'), 'utf8')
  const serverConf = template
    .replaceAll('__PROXY_LISTEN__', `127.0.0.1:${port}`)
    .replaceAll('__UPSTREAM__', `127.0.0.1:${upstreamPort}`)
  await mkdir(join(prefix, 'temp'), { recursive: true })
  const serverConfPath = join(prefix, 'mcp-server.conf')
  const mainConfPath = join(prefix, 'nginx.conf')
  await writeFile(serverConfPath, serverConf, 'utf8')
  await writeFile(
    mainConfPath,
    [
      'worker_processes 1;',
      'daemon off;',
      'master_process off;',
      `pid ${join(prefix, 'nginx.pid')};`,
      `error_log ${join(prefix, 'error.log')} warn;`,
      'events { worker_connections 128; }',
      'http {',
      `  access_log ${join(prefix, 'access.log')};`,
      `  client_body_temp_path ${join(prefix, 'temp', 'client_body')};`,
      `  proxy_temp_path ${join(prefix, 'temp', 'proxy')};`,
      `  fastcgi_temp_path ${join(prefix, 'temp', 'fastcgi')};`,
      `  uwsgi_temp_path ${join(prefix, 'temp', 'uwsgi')};`,
      `  scgi_temp_path ${join(prefix, 'temp', 'scgi')};`,
      `  include ${serverConfPath};`,
      '}',
      '',
    ].join('\n'),
    'utf8',
  )
  let logs = ''
  const child = spawn(binary.path, ['-p', prefix, '-c', mainConfPath], {
    cwd: consoleRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk) => {
    logs += String(chunk)
  })
  child.stderr?.on('data', (chunk) => {
    logs += String(chunk)
  })
  const stop = async (): Promise<void> => {
    if (child.exitCode === null) {
      child.kill('SIGTERM')
      await Promise.race([new Promise<void>((done) => child.once('exit', () => done())), delay(2500)])
      if (child.exitCode === null) await killChild(child)
    }
    await rm(prefix, { recursive: true, force: true }).catch(() => undefined)
  }
  try {
    await waitForProxy(nginxOrigin, child, () => logs)
    return {
      name: 'nginx',
      version: binary.version,
      origin: nginxOrigin,
      killHard: () => killChild(child),
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

export async function startCaddy(upstreamPort: number): Promise<ProxyRun> {
  const binary = findBinary('CADDY_BIN', 'caddy', ['version'])
  const prefix = await mkdtemp(join(tmpdir(), 'mcp-failure-caddy-'))
  const port = await freePort()
  const caddyOrigin = `http://127.0.0.1:${port}`
  const template = await readFile(join(consoleRoot, 'deploy', 'proxy', 'Caddyfile'), 'utf8')
  const caddyfile = `{\n\tadmin off\n}\n${template
    .replaceAll('__PROXY_PORT__', String(port))
    .replaceAll('__UPSTREAM__', `127.0.0.1:${upstreamPort}`)}`
  const configPath = join(prefix, 'Caddyfile')
  await writeFile(configPath, caddyfile, 'utf8')
  let logs = ''
  const child = spawn(binary.path, ['run', '--config', configPath, '--adapter', 'caddyfile', '--watch=false'], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(prefix, 'config'),
      XDG_DATA_HOME: join(prefix, 'data'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk) => {
    logs += String(chunk)
  })
  child.stderr?.on('data', (chunk) => {
    logs += String(chunk)
  })
  const stop = async (): Promise<void> => {
    if (child.exitCode === null) {
      child.kill('SIGTERM')
      await Promise.race([new Promise<void>((done) => child.once('exit', () => done())), delay(2500)])
      if (child.exitCode === null) await killChild(child)
    }
    await rm(prefix, { recursive: true, force: true }).catch(() => undefined)
  }
  try {
    await waitForProxy(caddyOrigin, child, () => logs)
    return {
      name: 'caddy',
      version: binary.version,
      origin: caddyOrigin,
      killHard: () => killChild(child),
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

/**
 * A real TCP/HTTP hop that forwards the request to the server, reads the whole
 * response (so the server has completed the operation and persisted the
 * idempotency record), and then closes the client socket without sending a
 * single response byte. The client sees a broken connection after the write.
 */
export interface DropProxy {
  origin: string
  drops(): number
  close(): Promise<void>
}

export async function startDropAfterResponseProxy(targetPort: number): Promise<DropProxy> {
  let drops = 0
  const server = createHttpServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      const headers: Record<string, string | string[] | undefined> = {
        ...req.headers,
        host: `127.0.0.1:${targetPort}`,
        'content-length': String(body.length),
      }
      delete headers['transfer-encoding']
      delete headers['connection']
      const upstream = httpRequest(
        {
          host: '127.0.0.1',
          port: targetPort,
          path: req.url ?? '/',
          method: req.method ?? 'POST',
          headers,
        },
        (upRes) => {
          upRes.on('data', () => undefined)
          upRes.on('end', () => {
            drops += 1
            res.destroy()
            req.socket.destroy()
          })
          upRes.on('error', () => res.destroy())
        },
      )
      upstream.on('error', () => res.destroy())
      upstream.end(body)
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('drop proxy did not bind a port')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    drops: () => drops,
    close: async () => {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

/** Small TCP port probe used by tests that need an unused port. */
export async function unusedPort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = address && typeof address === 'object' ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

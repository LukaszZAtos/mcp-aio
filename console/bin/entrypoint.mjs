#!/usr/bin/env node
// Container entrypoint: `setup`, `doctor`, `config` and `state` run the bundled stdio CLI,
// everything else starts the bundled console and /mcp server. Keeps one
// command per operation:
//   docker run --rm mcp-aio-console:ci doctor
//   docker run --rm mcp-aio-console:ci setup --print --json
//   docker run --rm mcp-aio-console:ci config claude-code --oauth
//   docker run --rm mcp-aio-console:ci state export /data/state.json
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const cli = args[0] === 'setup' || args[0] === 'doctor' || args[0] === 'config' || args[0] === 'state'
const child = cli
  ? spawn(process.execPath, [join(root, 'dist-server', 'stdio.mjs'), ...args], { cwd: root, stdio: 'inherit', env: process.env })
  : spawn(
      process.execPath,
      ['--enable-source-maps', '--max-old-space-size=192', '--max-semi-space-size=4', join(root, 'dist-server', 'server.mjs'), ...args],
      {
      cwd: root,
      stdio: 'inherit',
      env: process.env,
    })

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}
child.on('error', (error) => {
  process.stderr.write(`${error.message}\n`)
  process.exit(1)
})
child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  process.exit(code ?? 1)
})

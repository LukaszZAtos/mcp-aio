#!/usr/bin/env node
/**
 * Publish server.json to the official MCP Registry, safely and manually.
 *
 * This is a wrapper around the registry's `mcp-publisher` CLI, never a login:
 * run `mcp-publisher login github` first. CI only validates; it does not run
 * this script.
 *
 * Requires mcp-publisher v1.8.27 or newer. That release added structured
 * publish failures and two policies this script relies on:
 *
 * - Retry only for the missing package release failure: HTTP 400 with
 *   `code: package_version_not_found` and `retryable: true` (also described as
 *   `missing_package_release` in the R142 task notes). Retries are bounded by
 *   `--retry-timeout` (default 4m); schema, auth, permission, ownership and
 *   ambiguous network failures stop immediately.
 * - `--skip-existing` accepts only an identical active version. The CLI reads
 *   the public entry back and compares it with server.json (object key order and
 *   whitespace may differ). Changed content still fails and needs a new version.
 *
 * Usage:
 *   npm run publish:registry -- [--dry-run] [--retry-timeout=4m] [server.json]
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const publisher = process.env.MCP_PUBLISHER || 'mcp-publisher'
const MIN_VERSION = [1, 8, 27]
const args = process.argv.slice(2)

function usage() {
  console.log('usage: npm run publish:registry -- [--dry-run] [--retry-timeout=4m] [server.json]')
}

let dryRun = false
let retryTimeout = '4m'
let serverFile = 'server.json'

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === '--help' || arg === '-h') {
    usage()
    process.exit(0)
  } else if (arg === '--dry-run') {
    dryRun = true
  } else if (arg === '--retry-timeout') {
    retryTimeout = args[index + 1] ?? ''
    index += 1
  } else if (arg.startsWith('--retry-timeout=')) {
    retryTimeout = arg.slice('--retry-timeout='.length)
  } else if (arg.startsWith('-')) {
    console.error(`publish:registry: unknown option ${arg}`)
    usage()
    process.exit(2)
  } else if (serverFile !== 'server.json') {
    console.error('publish:registry: only one server.json path is accepted')
    process.exit(2)
  } else {
    serverFile = arg
  }
}

if (!/^(0|(\d+(\.\d+)?(ns|us|µs|ms|s|m|h))+)$/.test(retryTimeout)) {
  console.error(`publish:registry: invalid --retry-timeout ${JSON.stringify(retryTimeout)}; use a Go duration such as 4m or 0`)
  process.exit(2)
}

const serverPath = resolve(packageRoot, serverFile)
if (!existsSync(serverPath)) {
  console.error(`publish:registry: ${serverPath} does not exist`)
  process.exit(2)
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: packageRoot,
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  })
  if (result.error) {
    console.error(`publish:registry: cannot run ${command}: ${result.error.message}`)
    process.exit(127)
  }
  return result
}

const relativeServer = serverFile.startsWith('/') ? serverFile : resolve(packageRoot, serverFile)
const validateArgs = ['validate', relativeServer]
const publishArgs = ['publish', '--skip-existing', `--retry-timeout=${retryTimeout}`, relativeServer]

// A dry run only prints the two commands. It needs neither the CLI nor network
// access, so it works on a fresh checkout before mcp-publisher is installed.
if (dryRun) {
  const probe = spawnSync(publisher, ['--version'], {
    cwd: packageRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (probe.error) {
    console.log(`${publisher} is not installed on PATH; install v1.8.27 or newer before a real publish`)
  } else {
    const match = `${probe.stdout}\n${probe.stderr}`.match(/\b(\d+)\.(\d+)\.(\d+)\b/)
    console.log(
      match
        ? `mcp-publisher ${match.slice(1, 4).join('.')} (structured publish errors v1.8.27+)`
        : `cannot read the ${publisher} version; install v1.8.27 or newer before a real publish`,
    )
  }
  console.log(`validate: ${publisher} validate ${relativeServer}`)
  console.log(`publish:  ${publisher} publish --skip-existing --retry-timeout=${retryTimeout} ${relativeServer}`)
  console.log('dry run: no network call, no login, no publish')
  process.exit(0)
}

const versionResult = run(publisher, ['--version'], { capture: true })
if (versionResult.status !== 0) {
  console.error(`publish:registry: ${publisher} --version failed`)
  process.exit(versionResult.status ?? 1)
}
const versionText = `${versionResult.stdout}\n${versionResult.stderr}`
const versionMatch = versionText.match(/\b(\d+)\.(\d+)\.(\d+)\b/)
if (!versionMatch) {
  console.error('publish:registry: cannot read the mcp-publisher version')
  process.exit(1)
}
const gotVersion = versionMatch.slice(1, 4).map(Number)
const tooOld =
  gotVersion[0] < MIN_VERSION[0] ||
  (gotVersion[0] === MIN_VERSION[0] && gotVersion[1] < MIN_VERSION[1]) ||
  (gotVersion[0] === MIN_VERSION[0] && gotVersion[1] === MIN_VERSION[1] && gotVersion[2] < MIN_VERSION[2])
if (tooOld) {
  console.error(
    `publish:registry: mcp-publisher ${gotVersion.join('.')} is too old; v1.8.27 or newer is required for structured publish errors, bounded missing-release retries and --skip-existing.`,
  )
  process.exit(1)
}

// Validate first, without login or credentials. This catches schema and
// registry-rule failures before the publish retry loop can start.
const validateResult = run(publisher, validateArgs)
if (validateResult.status !== 0) process.exit(validateResult.status ?? 1)

// mcp-publisher v1.8.27 retries only package_version_not_found (retryable:
// true) inside the --retry-timeout window. --skip-existing succeeds only when
// the active version matches server.json; changed content still fails.
const publishResult = run(publisher, publishArgs)
if (publishResult.status !== 0) {
  console.error(
    'publish:registry: publish failed. Check the stable v1.8.27 error code above. Retry only package_version_not_found (missing package release); --skip-existing never accepts changed content.',
  )
  process.exit(publishResult.status ?? 1)
}

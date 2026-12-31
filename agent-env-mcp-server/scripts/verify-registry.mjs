#!/usr/bin/env node
/**
 * The registry entry and the package that ships it, compared offline.
 *
 * `server.json` is written by hand and read by the MCP Registry; `package.json`
 * is read by npm. Both describe one artifact and neither file points at the
 * other, so a version bump or a rename can leave them disagreeing. The registry
 * proves ownership by reading `mcpName` out of the published tarball, and
 * resolves the package through `packages[0]`, so a drift in any of these values
 * becomes a publish the registry refuses — after the npm version it names is
 * already immutable — or a listing nobody can install.
 *
 * `verify:install` holds the same fields to an installed tarball, which is what
 * the registry actually reads, but it needs the npm registry and a build. This
 * check reads two files: no network, no install, no build, a few milliseconds,
 * so `npm test` can run it on every machine.
 *
 * The public remote is checked the same way (R142): it must be the documented
 * HTTPS gateway URL, with no credentials, local address or secret query
 * parameter. The registry's AI Catalog only lists entries with `remotes`, so a
 * missing or local-only remote would silently hide the Server Card.
 *
 * Exit code 1 on any disagreement, naming the file and the two values.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []

console.log('verify:registry  server.json vs package.json (offline)')

function say(line = '') {
  console.log(line)
}

function check(label, condition, detail) {
  if (condition) {
    say(`ok   ${label}`)
  } else {
    failures.push(`${label}${detail ? ` -> ${detail}` : ''}`)
    say(`FAIL ${label}${detail ? ` -> ${detail}` : ''}`)
  }
  return Boolean(condition)
}

function readJson(file) {
  const path = resolve(packageRoot, file)
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    failures.push(`${file}: cannot be read as JSON -> ${error instanceof Error ? error.message : String(error)}`)
    say(`FAIL ${file}: cannot be read as JSON -> ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

const pkg = readJson('package.json')
const server = readJson('server.json')

if (pkg && server) {
  const entries = Array.isArray(server.packages) ? server.packages : []
  const entry = entries[0] ?? {}
  const name = typeof pkg.name === 'string' ? pkg.name : ''
  const version = typeof pkg.version === 'string' ? pkg.version : ''

  check(
    'package.json declares an mcpName',
    typeof pkg.mcpName === 'string' && pkg.mcpName.trim() !== '',
    `package.json has mcpName ${JSON.stringify(pkg.mcpName)}, and the registry reads the published tarball for it`,
  )
  check(
    'mcpName is the name of the registry entry',
    typeof pkg.mcpName === 'string' && pkg.mcpName === server.name,
    `package.json mcpName ${String(pkg.mcpName)} vs server.json name ${String(server.name)}`,
  )
  check(
    'the entry names the npm package this repository is',
    entry.identifier === name,
    `server.json packages[0].identifier ${String(entry.identifier)} vs package.json name ${name}`,
  )
  check(
    'the entry resolves the package through npm',
    entry.registryType === 'npm',
    `server.json packages[0].registryType ${String(entry.registryType)} for ${String(entry.identifier)}`,
  )
  // `server.json` states the version twice — the entry's own and the one a
  // client installs from `packages[0]` — and the registry reads the second, so
  // the top-level one agreeing is not enough.
  check(
    'the entry version is the package version',
    server.version === version,
    `server.json version ${String(server.version)} vs package.json version ${version}`,
  )
  check(
    'the packaged version is the package version',
    entry.version === version,
    `server.json packages[0].version ${String(entry.version)} vs package.json version ${version}`,
  )

  const remotes = Array.isArray(server.remotes) ? server.remotes : []
  const remote = remotes[0] ?? {}
  const expectedRemoteUrl = 'https://your-server.example/mcp?profile=gateway'
  check(
    'the entry publishes a remote endpoint',
    remotes.length >= 1,
    'server.json has no remotes; the registry AI Catalog only shows Server Cards for entries with remotes',
  )
  check(
    'the remote endpoint uses streamable-http',
    remote.type === 'streamable-http',
    `server.json remotes[0].type ${String(remote.type)}`,
  )
  const urlProblem = remoteUrlProblem(remote.url)
  check(
    'the remote endpoint is a public HTTPS URL without localhost, credentials or secret parameters',
    urlProblem === '',
    `server.json remotes[0].url ${String(remote.url)}${urlProblem ? ` -> ${urlProblem}` : ''}`,
  )
  check(
    'the remote endpoint is the documented gateway URL',
    remote.url === expectedRemoteUrl,
    `server.json remotes[0].url ${String(remote.url)} vs ${expectedRemoteUrl}`,
  )
  check(
    'the entry has only public HTTPS remotes',
    remotes.every((item) => remoteUrlProblem(item.url) === ''),
    'server.json remotes contain a non-public or unsafe URL',
  )
}

function remoteUrlProblem(value) {
  if (typeof value !== 'string' || value.trim() === '') return 'missing URL'
  let url
  try {
    url = new URL(value)
  } catch {
    return 'not a valid URL'
  }
  if (url.protocol !== 'https:') return 'must use https://'
  if (url.username !== '' || url.password !== '') return 'must not include credentials'
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '::1' ||
    host === '0.0.0.0' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host)
  ) {
    return 'must be a public host, not a local or private address'
  }
  const secretParam = [...url.searchParams.keys()].find((key) =>
    /token|secret|password|passwd|auth|api[-_]?key|signature|^sig$/i.test(key),
  )
  if (secretParam) return `must not carry a secret query parameter (${secretParam})`
  return ''
}

if (failures.length > 0) {
  say('')
  say(`${failures.length} disagreement(s):`)
  for (const failure of failures) say(`  ${failure}`)
  process.exit(1)
}

say('')
say(`Both files describe ${server.name} as ${pkg.name}@${pkg.version} on npm.`)

/**
 * Catalogue of known MCP servers (MCP-SERVER-CATALOG-1, faza 5 planu `docs/ecc-parity-plan.md`).
 *
 * Installing an external MCP server by hand means remembering a transport, a command, an argument
 * list and which secret goes into which variable — and a preset that is wrong only fails later, as
 * a bridge that connects and then errors on every call. The checks below pin the failure modes
 * that matter for data like this:
 *   - every preset is actually accepted by `McpBridgeService.add`, so the catalogue cannot drift
 *     away from the bridge's own validation (stdio allowlist, URL requirement);
 *   - a preset that needs a secret is not "ready" until that SecretStore entry exists, and the
 *     install path can pass it by reference instead of by value;
 *   - the file holds no credentials at all, only secret *names*.
 *
 * Run from console/:
 *   npx tsx tests/mcp-catalog.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CATALOG_STDIO_COMMANDS,
  MCP_SERVER_CATALOG,
  catalogAddInput,
  findCatalogEntry,
  searchCatalog,
} from '../agent-env-mcp-server/src/lib/mcp-catalog.js'
import { config } from '../agent-env-mcp-server/src/config.js'
import { McpBridgeService } from '../agent-env-mcp-server/src/store/bridge.js'
import { SecretStore } from '../agent-env-mcp-server/src/store/secrets.js'

async function main(): Promise<void> {
  // 1. Ids are unique and stable-looking: they are the handle an operator types.
  const ids = MCP_SERVER_CATALOG.map((entry) => entry.id)
  assert.equal(new Set(ids).size, ids.length, 'catalogue ids must be unique')
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/, `"${id}" must be a lowercase slug`)

  // 2. Every entry is shaped so the bridge accepts it: stdio has an allowlisted command,
  //    http/sse has a URL, and the description stays one sentence.
  for (const entry of MCP_SERVER_CATALOG) {
    assert.ok(entry.description.trim().length > 20, `${entry.id}: description must say something`)
    assert.equal(entry.description.trim().endsWith('.'), true, `${entry.id}: description ends with a full stop`)
    if (entry.transport === 'stdio') {
      assert.ok(entry.command, `${entry.id}: stdio needs a command`)
      assert.ok(
        (CATALOG_STDIO_COMMANDS as readonly string[]).includes(entry.command!),
        `${entry.id}: "${entry.command}" is outside the bridge allowlist`,
      )
      assert.ok(Array.isArray(entry.args) && entry.args.length > 0, `${entry.id}: stdio needs readable args`)
      assert.equal(entry.url, undefined, `${entry.id}: stdio must not carry a URL`)
    } else {
      assert.ok(entry.url && /^https?:\/\//.test(entry.url), `${entry.id}: ${entry.transport} needs an http URL`)
      assert.equal(entry.command, undefined, `${entry.id}: ${entry.transport} must not carry a command`)
    }
  }

  // 3. No credentials in the file: only secret names may appear.
  const serialized = JSON.stringify(MCP_SERVER_CATALOG)
  assert.equal(/ghp_|sk-|xoxb-|Bearer [A-Za-z0-9]/.test(serialized), false, 'catalogue must not carry tokens')
  const secretish = MCP_SERVER_CATALOG.flatMap((entry) => entry.requiredSecrets)
  for (const name of secretish) assert.match(name, /^[a-z0-9-]+$/, `"${name}" must be a SecretStore name, not a value`)

  // 4. Search is a plain filter and marks readiness by the secrets that already exist.
  const all = searchCatalog('', [])
  assert.equal(all.length, MCP_SERVER_CATALOG.length)
  assert.equal(all.filter((match) => match.ready).length, MCP_SERVER_CATALOG.filter((e) => e.requiredSecrets.length === 0).length)
  const github = searchCatalog('github', [])
  assert.equal(github.length, 1)
  assert.deepEqual(github[0]?.missingSecrets, ['github-token'])
  assert.equal(github[0]?.ready, false)
  assert.equal(searchCatalog('github', ['github-token'])[0]?.ready, true, 'a present secret makes the preset ready')
  // The query is a plain substring filter, so a word inside a description matches too — it is a
  // finding aid, not a category filter, and pretending otherwise would hide presets.
  assert.equal(searchCatalog('browser', []).some((match) => match.entry.id === 'playwright'), true)
  assert.equal(searchCatalog('filesystem', []).length, 1)
  assert.deepEqual(searchCatalog('nothing-matches-this', []), [])

  // 5. Lookup is case-insensitive and says "no such preset" by returning null.
  assert.equal(findCatalogEntry('  FILESYSTEM ')?.id, 'filesystem')
  assert.equal(findCatalogEntry('nope'), null)

  // 6. Secret plumbing: an env-var preset passes the secret by name into the variable, a
  //    header preset into the header, and an operator override wins over the preset default.
  const gh = findCatalogEntry('github')!
  const ghInput = catalogAddInput(gh)
  assert.equal(ghInput.secretName, 'github-token')
  assert.equal(ghInput.envVarName, 'GITHUB_PERSONAL_ACCESS_TOKEN')
  assert.equal(ghInput.authHeaderName, 'Authorization')
  const overridden = catalogAddInput(gh, { secretName: 'work-github-token' })
  assert.equal(overridden.secretName, 'work-github-token')
  const fsInput = catalogAddInput(findCatalogEntry('filesystem')!)
  assert.equal(fsInput.secretName, null, 'a preset without secrets must not invent one')

  // 7. The real bridge accepts every preset: the catalogue cannot drift from bridge validation.
  const home = await mkdtemp(join(tmpdir(), 'mcp-catalog-'))
  const secrets = new SecretStore(join(home, 'secrets.json'))
  const bridge = new McpBridgeService({ ...config, home, mcpBridgeFile: join(home, 'bridge.json') }, secrets)
  await bridge.init()
  for (const entry of MCP_SERVER_CATALOG) {
    const created = await bridge.add(catalogAddInput(entry))
    assert.equal(created.transport, entry.transport, `${entry.id}: bridge kept the transport`)
    assert.equal(created.command, entry.command ?? null, `${entry.id}: bridge kept the command`)
    assert.equal(created.args.length, (entry.args ?? []).length, `${entry.id}: bridge kept the args`)
    assert.equal(created.envVarName, entry.envVarName ?? null, `${entry.id}: bridge kept the env variable`)
  }
  assert.equal((await bridge.list()).length, MCP_SERVER_CATALOG.length, 'every preset is registered')
  // The bridge never starts a process on add, so this suite stays offline: a stdio preset is
  // only connected by sync(), which the install tool calls separately.
  assert.equal((await bridge.list()).every((server) => server.lastSyncAt === null), true)

  process.stdout.write('mcp-catalog: 7 checks passed\n')
}

main().catch((error) => {
  process.stderr.write(`TEST FAILURE: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})

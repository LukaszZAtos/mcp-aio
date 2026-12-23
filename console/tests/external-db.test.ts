import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import {
  assertReadOnlyExternalSql,
  assertRedisReadOnlyCommand,
  execRedisReadOnly,
  inspectExternalDbSchema,
  listExternalDbProfiles,
  parseExternalDbSpec,
  queryExternalDb,
} from '../agent-env-mcp-server/src/lib/external-db.js'

async function main() {
  // 1. Spec parsing & SQL / Redis read-only guards
  assert.deepEqual(parseExternalDbSpec('ws:data/app.sqlite'), { kind: 'ws', target: 'data/app.sqlite' })
  assert.deepEqual(parseExternalDbSpec('pg:analytics'), { kind: 'pg', target: 'analytics' })
  assert.deepEqual(parseExternalDbSpec('redis:cache'), { kind: 'redis', target: 'cache' })
  assert.equal(parseExternalDbSpec('default'), null)

  assert.equal(assertReadOnlyExternalSql('SELECT * FROM users;'), 'SELECT * FROM users')
  assert.throws(() => assertReadOnlyExternalSql('DROP TABLE users'))
  assert.throws(() => assertReadOnlyExternalSql('INSERT INTO users VALUES (1)'))
  assert.throws(() => assertReadOnlyExternalSql('SELECT 1; SELECT 2'))

  assert.deepEqual(assertRedisReadOnlyCommand(['ping']), ['PING'])
  assert.throws(() => assertRedisReadOnlyCommand(['SET', 'k', 'v']))
  assert.throws(() => assertRedisReadOnlyCommand(['FLUSHALL']))

  // 2. Profile discovery (env, no password leakage)
  const prevProfiles = process.env.AGENT_ENV_DB_PROFILES
  process.env.AGENT_ENV_DB_PROFILES = JSON.stringify({
    analytics: 'postgresql://user:supersecret@db.example.com:5432/analytics',
    cache: 'redis://:redispass@cache.example.com:6379/0',
  })
  try {
    const profiles = await listExternalDbProfiles()
    assert.equal(profiles.length, 2)
    assert.equal(JSON.stringify(profiles).includes('supersecret'), false)
    assert.equal(JSON.stringify(profiles).includes('redispass'), false)
  } finally {
    if (prevProfiles === undefined) delete process.env.AGENT_ENV_DB_PROFILES
    else process.env.AGENT_ENV_DB_PROFILES = prevProfiles
  }

  // 3. Workspace SQLite read-only adapter + path traversal guard
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-extdb-'))
  try {
    const dbPath = join(dir, 'app.sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO items (name) VALUES (\'alpha\'), (\'beta\');')
    db.close()

    const cfg = { ...baseConfig, home: dir, workspaceDir: dir }
    const schema = await inspectExternalDbSchema({ kind: 'ws', target: 'app.sqlite' }, cfg)
    assert.equal(schema.readOnly, true)
    assert.equal((schema.tables as unknown[]).length, 1)

    const res = await queryExternalDb({ kind: 'ws', target: 'app.sqlite' }, 'SELECT name FROM items ORDER BY id', [], 10, cfg)
    assert.equal(res.rowCount, 2)
    assert.equal((res.rows as Array<{ name: string }>)[0]?.name, 'alpha')

    await assert.rejects(() => queryExternalDb({ kind: 'ws', target: '../escape.sqlite' }, 'SELECT 1', [], 10, cfg))
    await assert.rejects(() => queryExternalDb({ kind: 'ws', target: 'app.sqlite' }, 'DELETE FROM items', [], 10, cfg))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  // 4. Native Redis RESP client against local mock TCP server
  const server = net.createServer((socket) => {
    let buf = ''
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8')
      if (buf.includes('PING')) {
        socket.write('+PONG\r\n')
        buf = ''
      } else if (buf.includes('GET')) {
        socket.write('$5\r\nhello\r\n')
        buf = ''
      } else if (buf.includes('INFO')) {
        const payload = 'redis_version:7.2.0\r\n'
        socket.write(`$${Buffer.byteLength(payload)}\r\n${payload}\r\n`)
        buf = ''
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as net.AddressInfo).port
  try {
    const pong = await execRedisReadOnly(`redis://127.0.0.1:${port}`, ['PING'])
    assert.equal(pong, 'PONG')
    const val = await execRedisReadOnly(`redis://127.0.0.1:${port}`, ['GET', 'greeting'])
    assert.equal(val, 'hello')
    const info = await execRedisReadOnly(`redis://127.0.0.1:${port}`, ['INFO', 'server'])
    assert.match(String(info), /redis_version:7\.2\.0/)
    await assert.rejects(() => execRedisReadOnly(`redis://127.0.0.1:${port}`, ['SET', 'a', 'b']))
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  console.log('PASS external-db tests (ws SQLite read-only, native Redis RESP, pg/mysql guards)')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

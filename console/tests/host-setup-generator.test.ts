import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { HOST_MATRIX } from '../agent-env-mcp-server/src/lib/host-matrix.js'
import { readServerSource } from './server-source.js'
import {
  generateHostSetupSnippet,
  listSupportedSetupHosts,
  validateHostClientConfig,
} from '../agent-env-mcp-server/src/lib/host-setup-generator.js'

// 1. Covers every host in HOST_MATRIX.
const hosts = listSupportedSetupHosts()
assert.equal(hosts.length, Object.keys(HOST_MATRIX).length)
assert.ok(hosts.length >= 14)

// 2. Host-specific zero-secret snippets.
const claude = generateHostSetupSnippet({ host: 'claude-code', baseUrl: 'https://your-server.example/' })
assert.ok(claude)
assert.equal(claude.recommendedProfile, 'gateway')
assert.equal(claude.format, 'cli')
assert.ok(claude.snippet.includes('claude mcp add'))
assert.ok(claude.snippet.includes('${MCP_AIO_TOKEN}'))
assert.equal(claude.snippet.includes('aenv_'), false)

const codex = generateHostSetupSnippet({ host: 'codex' })
assert.ok(codex)
assert.equal(codex.recommendedProfile, 'gateway')
assert.equal(codex.format, 'toml')
assert.ok(codex.snippet.includes('bearer_token_env_var = "MCP_AIO_TOKEN"'))

const cursor = generateHostSetupSnippet({ host: 'cursor' })
assert.ok(cursor)
assert.equal(cursor.recommendedProfile, 'coding')
assert.ok(cursor.snippet.includes('?profile=coding'))

const vscode = generateHostSetupSnippet({ host: 'vscode' })
assert.ok(vscode)
assert.ok(vscode.snippet.includes('${input:mcpAioToken}'))
assert.ok(vscode.notes.some((n) => n.includes('.mcp.json')))

const antigravity = generateHostSetupSnippet({ host: 'antigravity', transport: 'stdio' })
assert.ok(antigravity)
assert.equal(antigravity.transport, 'stdio')
assert.ok(antigravity.snippet.includes('agent-env-mcp-server'))

assert.equal(generateHostSetupSnippet({ host: 'nonexistent-host' }), null)

// 3. Offline config validation.
const valid = validateHostClientConfig({
  host: 'cursor',
  rawConfig: JSON.stringify({
    mcpServers: {
      'mcp-aio': {
        url: 'https://your-server.example/mcp?profile=coding',
        headers: { Authorization: 'Bearer ${MCP_AIO_TOKEN}' },
      },
    },
  }),
})
assert.equal(valid.ok, true)
assert.equal(valid.errorCount, 0)

const fakeSecret = 'aenv_fake_secret_token_1234567890abcdef'
const bad = validateHostClientConfig({
  host: 'cursor',
  rawConfig: JSON.stringify({
    mcpServers: {
      'mcp-aio': {
        url: 'http://your-server.example/mcp/wrong?profile=full',
        headers: { Authorization: `Bearer ${fakeSecret}` },
      },
    },
  }),
})
assert.equal(bad.ok, false)
assert.ok(bad.findings.some((f) => f.code === 'hardcoded_secret'))
assert.ok(bad.findings.some((f) => f.code === 'insecure_http_remote'))
assert.ok(bad.findings.some((f) => f.code === 'missing_mcp_path'))
assert.ok(bad.findings.some((f) => f.code === 'cursor_tool_limit_risk'))
assert.equal(JSON.stringify(bad).includes(fakeSecret), false, 'validator must never echo secrets')

const localOk = validateHostClientConfig({
  host: 'codex',
  rawConfig: 'url = "http://127.0.0.1:18467/mcp?profile=gateway"\nbearer_token_env_var = "MCP_AIO_TOKEN"',
})
assert.equal(localOk.ok, true)
assert.equal(localOk.errorCount, 0)

const staleVscode = validateHostClientConfig({
  host: 'vscode',
  configPath: '/proj/.vscode/mcp.json',
  rawConfig: '{"servers":{"mcp-aio":{"url":"https://your-server.example/mcp?profile=gateway"}}}',
})
assert.equal(staleVscode.ok, true)
assert.ok(staleVscode.findings.some((f) => f.code === 'stale_vscode_config_path'))

// 4. All 20 host snippets never contain real-secret prefixes, and server route preserves ${MCP_AIO_TOKEN}.
const REAL_SECRET_RE = /(?:aenv_|ghp_|github_pat_|sk-|AIza)[A-Za-z0-9_-]{8,}/
for (const h of hosts) {
  const snippet = generateHostSetupSnippet({ host: h.host, baseUrl: 'https://your-server.example' })
  assert.ok(snippet, `snippet must exist for host ${h.host}`)
  assert.equal(REAL_SECRET_RE.test(JSON.stringify(snippet)), false, `host ${h.host} must never embed real secret patterns`)
}
assert.ok(claude.snippet.includes('Bearer ${MCP_AIO_TOKEN}'))
const serverSrc = readServerSource(join(process.cwd(), 'server.ts'))
assert.equal(
  serverSrc.includes('sendRedactedJson(res, 200, { ok: true, setup })'),
  false,
  '/api/operator/host-setup must not redact literal ${MCP_AIO_TOKEN} placeholders',
)
assert.ok(serverSrc.includes('res.status(200).json({ ok: true, setup })'))

console.log(`PASS host-setup-generator tests (${hosts.length} hosts, zero-secret snippets, placeholder preservation, secret/http/path/cursor/vscode validation)`)

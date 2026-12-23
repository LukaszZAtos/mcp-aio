import assert from 'node:assert/strict'

import { parseForgeSpec, queryForgeApi } from '../agent-env-mcp-server/src/lib/forge-api.js'
import { formatWebhookBodyForUrl } from '../agent-env-mcp-server/src/store/webhooks.js'

const publicAddresses: Record<string, string> = {
  'api.github.com': '140.82.121.6',
  'gitlab.com': '172.65.251.78',
}

const resolveHost = async (host: string) => {
  const addr = publicAddresses[host]
  assert.ok(addr, `unexpected host: ${host}`)
  return [{ address: addr, family: 4 }]
}

async function main() {
  // 1. Spec parsing
  assert.deepEqual(parseForgeSpec('gh:LukaszZAtos/mcp-aio/issues'), {
    forge: 'github', owner: 'LukaszZAtos', repo: 'mcp-aio', resource: 'issues', number: null,
  })
  assert.deepEqual(parseForgeSpec('github:org/repo/pulls/42'), {
    forge: 'github', owner: 'org', repo: 'repo', resource: 'pulls', number: 42,
  })
  assert.deepEqual(parseForgeSpec('gitlab:group/sub/proj/pipelines'), {
    forge: 'gitlab', owner: 'group/sub', repo: 'proj', resource: 'pipelines', number: null,
  })
  assert.equal(parseForgeSpec('gh:bad'), null)

  // 2. GitHub issues list
  const issues = await queryForgeApi('gh:acme/demo/issues', {
    timeoutMs: 1500,
    userAgent: 'test/1.0',
    resolveHost,
    transport: async (url) => {
      assert.equal(url.hostname, 'api.github.com')
      assert.match(url.pathname, /\/repos\/acme\/demo\/issues$/)
      return {
        status: 200, statusText: 'OK', headers: {},
        body: Buffer.from(JSON.stringify([{ number: 7, title: 'Add FTS5', state: 'open', user: { login: 'alice' }, labels: [{ name: 'feat' }], html_url: 'https://github.com/acme/demo/issues/7' }])),
      }
    },
  })
  assert.equal(issues.ok, true)
  assert.equal(issues.count, 1)
  assert.equal((issues.items[0] as { number: number }).number, 7)

  // 3. GitHub PR details
  const pr = await queryForgeApi('gh:acme/demo/pulls/12', {
    timeoutMs: 1500,
    userAgent: 'test/1.0',
    resolveHost,
    transport: async () => ({
      status: 200, statusText: 'OK', headers: {},
      body: Buffer.from(JSON.stringify({ number: 12, title: 'Refactor router', state: 'open', merged: false, body: 'Clean PR', user: { login: 'bob' } })),
    }),
  })
  assert.equal(pr.ok, true)
  assert.equal(pr.item?.number, 12)

  // 4. GitHub Actions runs
  const runs = await queryForgeApi('gh:acme/demo/runs', {
    timeoutMs: 1500,
    userAgent: 'test/1.0',
    resolveHost,
    transport: async () => ({
      status: 200, statusText: 'OK', headers: {},
      body: Buffer.from(JSON.stringify({ workflow_runs: [{ id: 101, name: 'CI', status: 'completed', conclusion: 'success', head_branch: 'main', head_sha: 'abcdef123456' }] })),
    }),
  })
  assert.equal(runs.ok, true)
  assert.equal((runs.items[0] as { conclusion: string }).conclusion, 'success')

  // 5. GitLab pipelines
  const gl = await queryForgeApi('gitlab:myorg/backend/pipelines', {
    timeoutMs: 1500,
    userAgent: 'test/1.0',
    resolveHost,
    transport: async (url) => {
      assert.equal(url.hostname, 'gitlab.com')
      return {
        status: 200, statusText: 'OK', headers: {},
        body: Buffer.from(JSON.stringify([{ id: 55, ref: 'main', status: 'success', web_url: 'https://gitlab.com/myorg/backend/-/pipelines/55' }])),
      }
    },
  })
  assert.equal(gl.ok, true)
  assert.equal(gl.forge, 'gitlab')
  assert.equal(gl.count, 1)

  // 6. Telegram & Teams webhook formats
  const tg = JSON.parse(
    formatWebhookBodyForUrl('https://api.telegram.org/bot12345:XYZ/sendMessage?chat_id=987654', { id: 'ev_1' }, {
      name: 'approval.requested',
      description: 'Approval oob_9 is pending.',
    }),
  )
  assert.equal(tg.chat_id, '987654')
  assert.match(tg.text, /\[MCP-AIO\] approval\.requested/)
  assert.equal(tg.disable_web_page_preview, true)

  const teams = JSON.parse(
    formatWebhookBodyForUrl('https://contoso.webhook.office.com/webhookb2/abc', { id: 'ev_1' }, {
      name: 'slo.warning',
      description: 'Latency elevated.',
    }),
  )
  assert.equal(teams['@type'], 'MessageCard')
  assert.match(teams.title, /MCP-AIO: slo\.warning/)

  console.log('PASS forge-and-chat-webhooks tests (GitHub/GitLab API, Telegram/Teams webhooks)')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

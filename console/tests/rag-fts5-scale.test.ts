import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import { OobApprovalStore } from '../agent-env-mcp-server/src/irreversible/oob-approvals.js'
import { RagStore } from '../agent-env-mcp-server/src/store/rag.js'
import { formatWebhookBodyForUrl } from '../agent-env-mcp-server/src/store/webhooks.js'

async function main() {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-rag-fts5-'))
  try {
    const prevMax = process.env.AGENT_ENV_RAG_MAX_CHUNKS
    process.env.AGENT_ENV_RAG_MAX_CHUNKS = '12345'
    try {
      const indexFile = join(dir, 'rag-index.json')
      const rag = new RagStore(indexFile, { ...baseConfig, home: dir, ragIndexFile: indexFile })
      await rag.init()

      // 1. Ingest Polish + English documents
      const plDoc = await rag.ingestText({
        collection: 'docs',
        title: 'Zarządzanie środowiskiem',
        sourcePath: 'docs/env-pl.md',
        content: 'Konfiguracja wielośrodowiskowa umożliwia bezpieczne przełączanie źródeł wiedzy i uprawnień.',
        tags: ['pl'],
      })
      await rag.ingestText({
        collection: 'docs',
        title: 'Auth Guide',
        sourcePath: 'docs/auth.md',
        content: 'Token scopes control access to MCP tools, audit logs, and encrypted secrets.',
        tags: ['en'],
      })

      // 2. Diacritic-insensitive Polish FTS5 query matches
      const plHits = await rag.queryFts('zarzadzanie wielosrodowiskowa', 'docs', 10)
      assert.ok(Array.isArray(plHits), 'FTS5 should return an array of chunk IDs')
      assert.ok(plHits.length >= 1, 'diacritic-insensitive Polish query should match')

      // 3. Delete document removes it from FTS5 sidecar on next query
      const statsBefore = rag.ftsStats()
      assert.equal(statsBefore.available, true)
      assert.equal(statsBefore.chunksCount, 2)

      const deleted = await rag.deleteDocument(plDoc.document.id)
      assert.equal(deleted, true)

      const afterDeleteHits = await rag.queryFts('wielosrodowiskowa', 'docs', 10)
      assert.deepEqual(afterDeleteHits, [])
      assert.equal(rag.ftsStats().chunksCount, 1)

      // 4. Delete .fts.sqlite file and verify automatic rebuild
      await rm(rag.ftsIndexFile, { force: true })
      const rebuiltHits = await rag.queryFts('Token scopes', 'docs', 10)
      assert.ok(rebuiltHits && rebuiltHits.length === 1)
    } finally {
      if (prevMax === undefined) delete process.env.AGENT_ENV_RAG_MAX_CHUNKS
      else process.env.AGENT_ENV_RAG_MAX_CHUNKS = prevMax
    }

    // 5. OOB approval expiration event carries only triage fields
    const emitted: Array<{ name: string; ownerId: string | null; data: Record<string, unknown> }> = []
    const store = new OobApprovalStore(join(dir, 'oob.json'), {
      onEvent: (ev) => {
        emitted.push(ev)
      },
    })
    await store.init()
    const createdAt = 1_700_000_000_000
    const req = await store.request({
      action: 'git_commit',
      tool: 'git_commit',
      args: { message: 'top-secret-arg-do-not-leak' },
      profileId: 'full',
      tokenId: 'tok_owner_1',
      sessionId: 'sess_1',
      agent: 'agent',
      ttlMs: 60_000,
      now: createdAt,
    })
    const decided = await store.decide(req.id, 'approved', 'operator', 'ok', createdAt + 120_000)
    assert.equal(decided.ok, false)
    assert.equal(decided.reason, 'expired')
    const expiredEv = emitted.find((e) => e.name === 'approval.expired')
    assert.ok(expiredEv, 'approval.expired event should be emitted')
    assert.equal(expiredEv.ownerId, 'tok_owner_1')
    assert.equal(expiredEv.data.status, 'expired')
    assert.equal(JSON.stringify(expiredEv).includes('top-secret-arg-do-not-leak'), false)

    // 6. Slack & Discord webhook formatting
    const slack = JSON.parse(
      formatWebhookBodyForUrl('https://hooks.slack.com/services/T0/B0/X', { id: 'ev_1' }, {
        name: 'approval.expired',
        description: 'Approval oob_1 expired.',
      }),
    )
    assert.match(slack.text, /\[MCP-AIO\] approval\.expired/)

    const discord = JSON.parse(
      formatWebhookBodyForUrl('https://discord.com/api/webhooks/123/abc', { id: 'ev_1' }, {
        name: 'approval.expired',
        description: 'Approval oob_1 expired.',
      }),
    )
    assert.match(discord.content, /\[MCP-AIO\] \*\*approval\.expired\*\*/)

    const generic = JSON.parse(
      formatWebhookBodyForUrl('https://example.com/hook', { id: 'ev_1', custom: true }, {
        name: 'approval.expired',
        description: 'Approval oob_1 expired.',
      }),
    )
    assert.equal(generic.id, 'ev_1')
    assert.equal(generic.custom, true)

    console.log('PASS rag-fts5-scale + approval.expired + webhook format tests')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

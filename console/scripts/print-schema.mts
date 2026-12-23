#!/usr/bin/env tsx
/**
 * Print the frozen JSON Schema 2020-12 API & store contract (D8).
 *
 *   node --import tsx scripts/print-schema.mts
 *   node --import tsx scripts/print-schema.mts --full
 *   node --import tsx scripts/print-schema.mts --audit-home
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import { buildApiContractDocument } from '../agent-env-mcp-server/src/lib/api-contract.js'
import { buildMcpServerInstance, createUnifiedStores } from '../agent-env-mcp-server/src/runtime.js'

const includeToolSchemas = process.argv.includes('--full')
const includeStoreAudit = process.argv.includes('--audit-home')

const tempHome = await mkdtemp(join(tmpdir(), 'print-schema-'))
let client: Client | null = null
let closeServer: (() => Promise<void>) | null = null
try {
  const stores = await createUnifiedStores({
    ...baseConfig,
    home: tempHome,
    workspaceDir: tempHome,
    sandboxDir: join(tempHome, 'sandbox'),
    tokensFile: join(tempHome, 'tokens.json'),
    secretsFile: join(tempHome, 'secrets.json'),
    mcpBridgeFile: join(tempHome, 'mcp-bridge.json'),
    policiesFile: join(tempHome, 'policies.json'),
    approvalsFile: join(tempHome, 'approvals.json'),
    tasksFile: join(tempHome, 'tasks.json'),
    sourcesFile: join(tempHome, 'sources.json'),
    appsFile: join(tempHome, 'apps.json'),
    graphFile: join(tempHome, 'graph.json'),
    embeddingsFile: join(tempHome, 'embeddings.json'),
    reflectionsFile: join(tempHome, 'reflections.json'),
    outcomesFile: join(tempHome, 'outcomes.jsonl'),
  })

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const { server } = buildMcpServerInstance(stores, {
    enforcePolicyGates: false,
    internalCatalog: true,
  })
  closeServer = () => server.close()
  await server.connect(serverTransport)

  client = new Client({ name: 'print-schema', version: baseConfig.version })
  await client.connect(clientTransport)
  const listed = await client.listTools()

  const contract = await buildApiContractDocument({
    serverName: baseConfig.name,
    serverVersion: baseConfig.version,
    tools: (listed.tools ?? []).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema as Record<string, unknown> | undefined,
    })),
    home: includeStoreAudit ? baseConfig.home : undefined,
    includeToolSchemas,
    includeStoreAudit,
  })

  process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`)
} finally {
  if (client) await client.close().catch(() => {})
  if (closeServer) await closeServer().catch(() => {})
  await rm(tempHome, { recursive: true, force: true })
}

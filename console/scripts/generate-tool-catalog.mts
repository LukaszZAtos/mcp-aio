#!/usr/bin/env tsx
/**
 * Builds the lazy tool catalogue from the real registration code.
 *
 * The catalogue is generated at build time and embedded in the server bundle.
 * It holds everything `tools/list` needs (title, description, annotations and
 * both protocol-era JSON Schemas) and the tools digest. Runtime code builds a
 * tool's Zod schema and handler only on its first `tools/call`.
 *
 * Run from console/:
 *   npx tsx scripts/generate-tool-catalog.mts --out /tmp/tool-catalog.json
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

function homeConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    outcomesFile: join(home, 'outcomes.json'),
    promptsFile: join(home, 'prompts.json'),
    workflowsFile: join(home, 'workflows.json'),
    ragIndexFile: join(home, 'rag-index.json'),
    databasesDir: join(home, 'databases'),
    artifactsDir: join(home, 'artifacts'),
  }
}

interface WireTool {
  name: string
  title?: string
  description?: string
  inputSchema: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
  icons?: unknown
  _meta?: Record<string, unknown>
}

interface CatalogTool {
  name: string
  title?: string
  description?: string
  annotations?: Record<string, unknown>
  outputModern?: Record<string, unknown>
  outputLegacy?: Record<string, unknown>
  iconsModern?: unknown
  iconsLegacy?: unknown
  meta?: Record<string, unknown>
  inputModern: Record<string, unknown>
  inputLegacy: Record<string, unknown>
}

export interface GeneratedToolCatalog {
  version: 1
  count: number
  digestModern: string
  digestLegacy: string
  healedSignature: string
  tools: CatalogTool[]
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export async function generateToolCatalog(): Promise<GeneratedToolCatalog> {
  const home = await mkdtemp(join(tmpdir(), 'mcp-aio-tool-catalog-'))
  let traces: { waitForPending(): Promise<void> } | undefined
  try {
    const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
    const stores = await createUnifiedStores(homeConfig(home), { allowLocalBridge: false, allowLocalInference: false })
    traces = stores.traces
    const healedSignature = stores.mcpValueBooster.cachedHealedDocSignature()
    const byEra: Record<'modern' | 'legacy', { tools: WireTool[]; digest: string; order: string[] }> = {
      modern: { tools: [], digest: '', order: [] },
      legacy: { tools: [], digest: '', order: [] },
    }
    for (const era of ['modern', 'legacy'] as const) {
      const built = buildMcpServerInstance(stores, {
        cacheRegistrations: false,
        requestIsModern: era === 'modern',
        mcpApps: true,
      })
      const low = (built.server as unknown as { server: { _requestHandlers: Map<string, unknown>; getCapabilities?: () => unknown } })
        .server
      const handler = low._requestHandlers.get('tools/list') as
        | ((request: unknown, context: unknown) => Promise<{ tools: WireTool[] }>)
        | undefined
      if (typeof handler !== 'function') throw new Error('tools/list handler was not installed')
      const registered = (built.server as unknown as { _registeredTools?: Record<string, unknown> })._registeredTools ?? {}
      byEra[era].order = Object.keys(registered)
      const response = await handler({ method: 'tools/list', params: {} }, {})
      byEra[era].tools = response.tools
      const capabilities = low.getCapabilities?.() as
        | { experimental?: Record<string, { toolsDigest?: string }> }
        | undefined
      const digestEntry = Object.values(capabilities?.experimental ?? {}).find((entry) => typeof entry.toolsDigest === 'string')
      if (!digestEntry?.toolsDigest) throw new Error('tools digest was not registered')
      byEra[era].digest = digestEntry.toolsDigest
    }
    const modernByName = new Map(byEra.modern.tools.map((tool) => [tool.name, tool]))
    const legacyByName = new Map(byEra.legacy.tools.map((tool) => [tool.name, tool]))
    if (modernByName.size !== legacyByName.size) {
      throw new Error(`era tool counts differ: modern=${modernByName.size} legacy=${legacyByName.size}`)
    }
    const orderedNames = [
      ...byEra.modern.order.filter((name) => modernByName.has(name)),
      ...byEra.modern.tools.map((tool) => tool.name).filter((name) => !byEra.modern.order.includes(name)),
    ]
    const tools: CatalogTool[] = []
    for (const name of orderedNames) {
      const modern = modernByName.get(name)
      const legacy = legacyByName.get(name)
      if (!modern || !legacy) throw new Error(`tool ${name} exists in only one era`)
      if (
        modern.title !== legacy.title ||
        modern.description !== legacy.description ||
        !sameJson(modern.annotations, legacy.annotations) ||
        !sameJson(modern._meta, legacy._meta)
      ) {
        throw new Error(`tool ${name} metadata differs between protocol eras`)
      }
      const entry: CatalogTool = {
        name,
        ...(modern.title !== undefined ? { title: modern.title } : {}),
        ...(modern.description !== undefined ? { description: modern.description } : {}),
        ...(modern.annotations !== undefined ? { annotations: modern.annotations } : {}),
        ...(modern._meta !== undefined ? { meta: modern._meta } : {}),
        ...(modern.icons !== undefined ? { iconsModern: modern.icons } : {}),
        ...(legacy.icons !== undefined ? { iconsLegacy: legacy.icons } : {}),
        ...(modern.outputSchema !== undefined ? { outputModern: modern.outputSchema } : {}),
        ...(legacy.outputSchema !== undefined ? { outputLegacy: legacy.outputSchema } : {}),
        inputModern: modern.inputSchema,
        inputLegacy: legacy.inputSchema,
      }
      if (sameJson(entry.outputModern, entry.outputLegacy)) {
        delete entry.outputLegacy
      }
      if (sameJson(entry.iconsModern, entry.iconsLegacy)) {
        delete entry.iconsLegacy
      }
      tools.push(entry)
    }
    return {
      version: 1,
      count: tools.length,
      digestModern: byEra.modern.digest,
      digestLegacy: byEra.legacy.digest,
      healedSignature,
      tools,
    }
  } finally {
    // tools/list records traces asynchronously, including during catalog generation.
    await traces?.waitForPending()
    await rm(home, { recursive: true, force: true, maxRetries: 5 })
  }
}

export async function generateToolCatalogJson(): Promise<string> {
  return JSON.stringify(await generateToolCatalog())
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outIndex = process.argv.indexOf('--out')
  const out = outIndex >= 0 ? process.argv[outIndex + 1] : null
  const json = await generateToolCatalogJson()
  if (out) {
    await writeFile(out, json, 'utf8')
    console.log(`tool catalog: ${JSON.parse(json).count} tools -> ${out} (${(json.length / 1024).toFixed(1)} KiB)`)
  } else {
    process.stdout.write(json)
  }
}

import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import { config } from '../../agent-env-mcp-server/src/config.js'
import type { Config } from '../../agent-env-mcp-server/src/config.js'
import { buildMcpServerInstance, createUnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { repoStaticSkillTexts, scanSurface, type SurfaceBridgeToolInput, type SurfaceScanReport } from '../../agent-env-mcp-server/src/lib/surface-scan.js'
import type { SurfacePin } from '../../agent-env-mcp-server/src/lib/surface-pin.js'
import { loadSurfaceExemptions } from './surface-exemptions.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

function tempConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    skillGateFile: join(home, 'skills', '.gate', 'skill-gate.jsonl'),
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
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
  }
}

async function readRepoBridgeTools(): Promise<SurfaceBridgeToolInput[]> {
  const path = join(consoleRoot, '.agent-env', 'mcp-bridge.json')
  try {
    const raw = await readFile(path, 'utf8')
    const parsed = JSON.parse(raw) as { servers?: unknown }
    const servers = Array.isArray(parsed.servers) ? parsed.servers : []
    const out: SurfaceBridgeToolInput[] = []
    for (const server of servers) {
      if (!server || typeof server !== 'object') continue
      const record = server as { id?: unknown; name?: unknown; tools?: unknown }
      if (typeof record.id !== 'string' || typeof record.name !== 'string' || !Array.isArray(record.tools)) continue
      for (const tool of record.tools) {
        if (!tool || typeof tool !== 'object') continue
        const entry = tool as { name?: unknown; description?: unknown }
        if (typeof entry.name !== 'string') continue
        out.push({
          serverId: record.id,
          serverName: record.name,
          toolName: entry.name,
          description: typeof entry.description === 'string' ? entry.description : '',
        })
      }
    }
    return out
  } catch {
    return []
  }
}

export interface SurfaceCorpusTool {
  name: string
  title?: string
  description: string
  inputSchema: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
  icons?: unknown
}

/**
 * Read the actual modern `tools/list` payload for the full profile over the
 * SDK's in-memory transport. The direct runtime definitions expose the catalog
 * schema, not the published wire schema after options folding, strict object
 * closure and header declarations.
 */
async function collectWireFullTools(): Promise<SurfaceCorpusTool[]> {
  const home = await mkdtemp(join(tmpdir(), 'mcp-aio-wire-surface-'))
  try {
    const stores = await createUnifiedStores(tempConfig(home))
    const built = buildMcpServerInstance(stores, {
      enforcePolicyGates: false,
      profile: 'full',
      requestIsModern: true,
    })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'surface-corpus-wire', version: '1.0.0' })
    try {
      await built.server.connect(serverTransport)
      await client.connect(clientTransport)
      const tools: SurfaceCorpusTool[] = []
      let cursor: string | undefined
      for (let pages = 0; pages < 20; pages += 1) {
        const listed = await client.listTools(cursor ? { cursor } : {})
        const page = listed.tools ?? []
        if (page.length === 0 && pages === 0) throw new Error('wire tools/list returned no tools')
        for (const tool of page) {
          if (typeof tool.name !== 'string') continue
          tools.push({
            name: tool.name,
            ...(typeof tool.title === 'string' ? { title: tool.title } : {}),
            description: typeof tool.description === 'string' ? tool.description : '',
            inputSchema:
              tool.inputSchema && typeof tool.inputSchema === 'object'
                ? (tool.inputSchema as Record<string, unknown>)
                : {},
            ...(tool.outputSchema && typeof tool.outputSchema === 'object'
              ? { outputSchema: tool.outputSchema as Record<string, unknown> }
              : {}),
            ...(tool.annotations && typeof tool.annotations === 'object'
              ? { annotations: tool.annotations as Record<string, unknown> }
              : {}),
            ...(tool.icons !== undefined ? { icons: tool.icons } : {}),
          })
        }
        if (!listed.nextCursor) break
        cursor = listed.nextCursor
      }
      tools.sort((a, b) => a.name.localeCompare(b.name))
      return tools
    } finally {
      await client.close().catch(() => undefined)
      await built.server.close().catch(() => undefined)
    }
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
}

/** Build the full registered tool surface, scan it with the playbooks and bridge pins. */
export async function collectRepoSurface(options?: { wireSchemas?: boolean }): Promise<{
  report: SurfaceScanReport
  pin: SurfacePin
  tools: SurfaceCorpusTool[]
}> {
  const home = await mkdtemp(join(tmpdir(), 'mcp-aio-surface-'))
  try {
    let tools: SurfaceCorpusTool[]
    if (options?.wireSchemas) {
      tools = await collectWireFullTools()
    } else {
      const stores = await createUnifiedStores(tempConfig(home))
      const built = buildMcpServerInstance(stores, {
        enforcePolicyGates: false,
        profile: 'full',
        requestIsModern: true,
      })
      tools = (built.toolDefinitions ?? []).map((tool) => ({
        name: tool.name,
        ...(tool.title ? { title: tool.title } : {}),
        description: tool.description,
        inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown>,
        ...(tool.outputSchema ? { outputSchema: tool.outputSchema as Record<string, unknown> } : {}),
        ...(tool.annotations ? { annotations: tool.annotations as Record<string, unknown> } : {}),
        ...(tool.icons !== undefined ? { icons: tool.icons } : {}),
      }))
    }
    const skills = repoStaticSkillTexts()
    const bridgeTools = await readRepoBridgeTools()
    const exemptions = await loadSurfaceExemptions(join(consoleRoot, 'surface-scan-exemptions.json'))
    const report = scanSurface({
      // R499: pass the whole definition so the pin covers title, schemas,
      // annotations and icons, not only name, description and inputSchema.
      tools,
      skills,
      bridgeTools,
      exemptions,
    })
    return { report, pin: report.pin, tools }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

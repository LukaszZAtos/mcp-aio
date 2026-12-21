import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../../agent-env-mcp-server/src/config.js'
import type { Config } from '../../agent-env-mcp-server/src/config.js'
import { buildMcpServerInstance, createUnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { repoStaticSkillTexts, scanSurface, type SurfaceBridgeToolInput, type SurfaceScanReport } from '../../agent-env-mcp-server/src/lib/surface-scan.js'
import type { SurfacePin } from '../../agent-env-mcp-server/src/lib/surface-pin.js'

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

/** Build the full registered tool surface, scan it with the playbooks and bridge pins. */
export async function collectRepoSurface(): Promise<{ report: SurfaceScanReport; pin: SurfacePin }> {
  const home = await mkdtemp(join(tmpdir(), 'mcp-aio-surface-'))
  try {
    const stores = await createUnifiedStores(tempConfig(home))
    const built = buildMcpServerInstance(stores, {
      enforcePolicyGates: false,
      profile: 'full',
      requestIsModern: true,
    })
    const tools = (built.toolDefinitions ?? []).map((tool) => ({
      name: tool.name,
      description: tool.description,
    }))
    const skills = repoStaticSkillTexts()
    const bridgeTools = await readRepoBridgeTools()
    const report = scanSurface({ tools, skills, bridgeTools })
    return { report, pin: report.pin }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

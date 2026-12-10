import { createServer } from 'node:http'

import type { AppsManager } from '../apps/manager.js'
import type { Config } from '../config.js'
import type { HandoverStore } from '../store/handovers.js'
import type { MemoryStore } from '../store/memory.js'
import type { SecretStore } from '../store/secrets.js'
import type { SkillStore } from '../store/skills.js'
import type { SourceStore } from '../store/sources.js'
import type { TaskStore } from '../store/tasks.js'
import type { TokenStore } from '../store/tokens.js'
import type { TraceStore } from '../store/traces.js'
import type { AppStore } from '../store/apps.js'

export interface LegacyUiDeps {
  config: Config
  tokens: TokenStore
  traces: TraceStore
  handovers: HandoverStore
  memory: MemoryStore
  skills: SkillStore
  sources: SourceStore
  tasks: TaskStore
  secrets: SecretStore
  appStore: AppStore
  apps: AppsManager
}

export async function startUi(
  deps: LegacyUiDeps,
  options: { host: string; port: number },
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(async (_req, res) => {
    const [memories, skills, tasks, traceSummary] = await Promise.all([
      deps.memory.list(),
      deps.skills.list(),
      deps.tasks.counts(),
      deps.traces.summary(),
    ])
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        ok: true,
        name: deps.config.name,
        version: deps.config.version,
        counts: {
          memories: memories.length,
          skills: skills.length,
          tasks,
          traces: traceSummary,
        },
      }),
    )
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, options.host, () => resolve())
  })

  return {
    url: `http://${options.host}:${options.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()))
      }),
  }
}

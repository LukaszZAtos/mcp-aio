import type { Config } from '../config.js'
import {
  discoverComposeFiles,
  listHostContainers,
  type ComposeFileSummary,
  type HostContainerSummary,
} from '../lib/container-inspect.js'
import { engineInfo, runDocker, type DockerEngineInfo } from '../lib/docker.js'
import { resolveInsideReal, slugify } from '../lib/fsx.js'
import type { AppRecord, AppStore } from '../store/apps.js'

export interface AppsListResult {
  engine: DockerEngineInfo
  apps: AppRecord[]
  hostContainers: HostContainerSummary[]
  composeFiles: ComposeFileSummary[]
}

export class AppsManager {
  constructor(
    private readonly config: Config,
    private readonly store: AppStore,
  ) {}

  private availability: { available: boolean; expiresAt: number } | undefined
  private pendingProbe: Promise<boolean> | undefined

  // Only the dashboard indicator can tolerate a short-lived sample. App lists
  // and deployment checks must still probe the actual daemon each time.
  async dashboardAvailability(): Promise<boolean> {
    if (this.availability && Date.now() < this.availability.expiresAt) return this.availability.available
    if (this.pendingProbe) return this.pendingProbe
    this.pendingProbe = engineInfo(this.config.dockerBin, Math.min(this.config.dockerTimeoutMs, 2_000))
      .then(({ available }) => {
        this.availability = { available, expiresAt: Date.now() + (available ? 30_000 : 5_000) }
        return available
      })
      .finally(() => { this.pendingProbe = undefined })
    return this.pendingProbe
  }

  async list(): Promise<AppsListResult> {
    const [engine, apps, composeFiles] = await Promise.all([
      engineInfo(this.config.dockerBin, Math.min(this.config.dockerTimeoutMs, 8_000)),
      this.store.list(),
      discoverComposeFiles(this.config.workspaceDir),
    ])
    const hostContainers = engine.available
      ? (await listHostContainers(this.config.dockerBin, Math.min(this.config.dockerTimeoutMs, 6_000))).containers
      : []
    return { engine, apps, hostContainers, composeFiles }
  }

  async deploy(input: {
    name: string
    image?: string
    composePath?: string
    port?: number
    containerPort?: number
    env?: Record<string, string>
  }): Promise<AppRecord> {
    const engine = await engineInfo(this.config.dockerBin, Math.min(this.config.dockerTimeoutMs, 10_000))
    if (!engine.available) {
      throw new Error(engine.error ?? 'Docker daemon is not available on this host.')
    }

    const name = slugify(input.name, 'app')
    const now = new Date().toISOString()

    if (input.composePath) {
      const composeAbs = await resolveInsideReal(this.config.workspaceDir, input.composePath)
      const project = `mcp-aio-${name}`
      await runDocker(this.config.dockerBin, ['compose', '-p', project, '-f', composeAbs, 'up', '-d'], {
        timeoutMs: this.config.dockerTimeoutMs,
      })
      const record: AppRecord = {
        name,
        mode: 'compose',
        status: 'running',
        url: input.port ? `http://${this.config.publicHost}:${input.port}` : null,
        image: input.composePath,
        container: null,
        project,
        updatedAt: now,
        lastError: null,
      }
      await this.store.save(record)
      return record
    }

    const image = (input.image ?? '').trim()
    if (!image) {
      throw new Error('Provide either an image or composePath to deploy an app.')
    }

    const container = `mcp-aio-${name}`
    const args = ['run', '-d', '--name', container, '--restart', 'unless-stopped']
    if (input.port) {
      const cPort = input.containerPort ?? input.port
      args.push('-p', `${input.port}:${cPort}`)
    }
    for (const [k, v] of Object.entries(input.env ?? {})) {
      args.push('-e', `${k}=${v}`)
    }
    args.push(image)

    await runDocker(this.config.dockerBin, ['rm', '-f', container], { timeoutMs: 10_000 }).catch(() => {})
    await runDocker(this.config.dockerBin, args, { timeoutMs: this.config.dockerTimeoutMs })

    const record: AppRecord = {
      name,
      mode: 'container',
      status: 'running',
      url: input.port ? `http://${this.config.publicHost}:${input.port}` : null,
      image,
      container,
      project: null,
      updatedAt: now,
      lastError: null,
    }
    await this.store.save(record)
    return record
  }

  async logs(name: string, tail = 100): Promise<string> {
    const record = await this.store.get(name)
    if (!record) throw new Error(`App "${name}" not found.`)
    if (record.mode === 'compose' && record.project) {
      const res = await runDocker(this.config.dockerBin, ['compose', '-p', record.project, 'logs', '--tail', String(tail)], {
        timeoutMs: this.config.dockerTimeoutMs,
      })
      return `${res.stdout}${res.stderr}`.trim()
    }
    if (!record.container) throw new Error(`No container attached to "${name}".`)
    const res = await runDocker(this.config.dockerBin, ['logs', '--tail', String(tail), record.container], {
      timeoutMs: this.config.dockerTimeoutMs,
    })
    return `${res.stdout}${res.stderr}`.trim()
  }

  async control(name: string, action: 'start' | 'stop' | 'restart'): Promise<AppRecord> {
    const record = await this.store.get(name)
    if (!record) throw new Error(`App "${name}" not found.`)
    if (record.mode === 'compose' && record.project) {
      await runDocker(this.config.dockerBin, ['compose', '-p', record.project, action], {
        timeoutMs: this.config.dockerTimeoutMs,
      })
    } else if (record.container) {
      await runDocker(this.config.dockerBin, [action, record.container], {
        timeoutMs: this.config.dockerTimeoutMs,
      })
    }
    const updated: AppRecord = {
      ...record,
      status: action === 'stop' ? 'stopped' : 'running',
      updatedAt: new Date().toISOString(),
      lastError: null,
    }
    await this.store.save(updated)
    return updated
  }

  async remove(name: string): Promise<boolean> {
    const record = await this.store.get(name)
    if (!record) return false
    if (record.mode === 'compose' && record.project) {
      await runDocker(this.config.dockerBin, ['compose', '-p', record.project, 'down'], {
        timeoutMs: this.config.dockerTimeoutMs,
      }).catch(() => {})
    } else if (record.container) {
      await runDocker(this.config.dockerBin, ['rm', '-f', record.container], {
        timeoutMs: this.config.dockerTimeoutMs,
      }).catch(() => {})
    }
    return this.store.remove(record.name)
  }
}

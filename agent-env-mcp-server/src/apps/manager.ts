import { stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { Config } from '../config.js'
import { engineInfo, firstLine, parseCommandLine, runDocker, type DockerOutcome, type EngineInfo } from '../lib/docker.js'
import { ensureDir, pathExists, resolveInsideReal, slugify } from '../lib/fsx.js'
import { abortableSignal, OperationCancelled, requestCancelled, throwIfCancelled } from '../lib/request.js'
import type { AppMode, AppRecord, AppStatus, AppStore } from '../store/apps.js'

export interface BindMount {
  source: string
  target: string
  readonly?: boolean
}

export interface NamedVolume {
  name: string
  target: string
  readonly?: boolean
}

export interface DeployInput {
  name: string
  project?: string
  image?: string
  compose?: string
  dockerfile?: string
  command?: string
  port?: string
  bind?: string
  env?: Record<string, string>
  binds?: BindMount[]
  volumes?: NamedVolume[]
  workdir?: string
  memory?: string
  cpus?: number
  healthPath?: string
  waitMs?: number
  redeploy?: boolean
  pull?: boolean
  build?: boolean
  restartPolicy?: string
}

export interface AppView {
  name: string
  mode: AppMode
  status: AppStatus
  url: string | null
  image: string
  container: string | null
  project: string | null
  port: { container: number; host: number | null } | null
  directory: string
  composeFile: string | null
  envNames: string[]
  mounts: string[]
  restartPolicy: string
  createdAt: string
  updatedAt: string
  lastError: string | null
}

export interface DeployResult {
  app: AppView
  url: string | null
  health: { checked: boolean; ok: boolean; status: number | null; waitedMs: number; error: string | null }
  logs: string
  built: boolean
}

interface LiveApp {
  status: AppStatus
  /** The host port Docker has for the recorded container port, when it is known. */
  port: { container: number; host: number } | null
}

interface ComposeService {
  State?: string
  Status?: string
  Publishers?: { PublishedPort?: number; TargetPort?: number; Protocol?: string }[]
}

const NAME_LIMIT = 40
const PORT_PATTERN = /^(\d{1,5}:)?(\d{1,5})(\/(tcp|udp))?$/
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/
const VOLUME_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
const MEMORY = /^\d+(\.\d+)?(b|k|m|g|kb|mb|gb)$/i
const RESTART_POLICIES = new Set(['no', 'on-failure', 'always', 'unless-stopped'])

function normalizeName(raw: string): string {
  const slug = slugify(raw, 'app').slice(0, NAME_LIMIT).replace(/-+$/, '')
  if (!slug) throw new Error('Give the app a name: lowercase letters, digits and dashes.')
  return slug
}

export function parsePort(value: string): { container: number; host: number | null } {
  if (!PORT_PATTERN.test(value.trim())) {
    throw new Error(`"${value}" is not a port. Use "3000" (Docker picks the host port) or "8080:3000" (host:container).`)
  }
  const [hostPart, containerPart] = value.trim().split('/')[0]!.split(':')
  const container = Number.parseInt(hostPart && containerPart ? containerPart : hostPart!, 10)
  const host = hostPart && containerPart ? Number.parseInt(hostPart, 10) : null
  for (const port of [container, host]) {
    if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65_535)) {
      throw new Error(`Port ${port} is outside 1-65535.`)
    }
  }
  return { container, host }
}

function failureText(outcome: DockerOutcome): string {
  const detail = [outcome.stderr, outcome.stdout]
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n')
  const tail = detail.length > 900 ? `…${detail.slice(-900)}` : detail
  return tail || `docker exited with ${outcome.code ?? 'a signal'} and no output`
}

function stamp(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
}

function statusFromInspect(value: string): AppStatus {
  const state = value.trim()
  if (!state) return 'unknown'
  if (state === 'running') return 'running'
  if (['created', 'exited', 'paused', 'dead', 'removing', 'restarting', 'stopped', 'inactive'].includes(state)) return 'stopped'
  return 'unknown'
}

export class AppsManager {
  constructor(
    private readonly config: Config,
    private readonly store: AppStore,
  ) {}

  engine(): Promise<EngineInfo> {
    return engineInfo(this.config.dockerBin, this.config.dockerTimeoutMs)
  }

  private docker(args: string[], timeoutMs = this.config.dockerTimeoutMs, options: { ignoreCancellation?: boolean } = {}): Promise<DockerOutcome> {
    return runDocker(this.config.dockerBin, args, timeoutMs, options)
  }

  /**
   * Best-effort cleanup that must run although the call is already cancelled.
   * Killing the CLI can race the daemon, which may still be creating the
   * container, so it is retried briefly instead of assuming the first
   * `rm -f` found it.
   */
  private async removeContainerForCancellation(container: string): Promise<void> {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const outcome = await this.docker(['rm', '--force', container], 30_000, { ignoreCancellation: true }).catch(() => null)
      if (outcome && (outcome.code === 0 || /no such container/i.test(outcome.stderr))) return
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }

  private async removeComposeForCancellation(project: string, file: string): Promise<void> {
    await this.docker(['compose', '--project-name', project, '--file', file, 'down', '--remove-orphans'], 60_000, {
      ignoreCancellation: true,
    }).catch(() => undefined)
  }

  private requireEngine(engine: EngineInfo): void {
    if (!engine.available) {
      throw new Error(`Docker is not reachable: ${engine.error ?? 'unknown reason'}\n\n${engine.hint ?? ''}`.trim())
    }
  }

  async list(): Promise<{ engine: EngineInfo; apps: AppView[] }> {
    const engine = await this.engine()
    const records = await this.store.list()
    const apps: AppView[] = []
    for (const record of records) {
      const live = engine.available ? await this.live(record) : null
      const patch = live ? this.refresh(record, live) : {}
      if (Object.keys(patch).length > 0) {
        await this.store.patch(record.name, patch)
        Object.assign(record, patch)
      }
      apps.push(view(record))
    }
    return { engine, apps }
  }

  /**
   * One Docker read answers both halves of an app's live state: the status the
   * registry shows and the host port Docker has now. A host port Docker picked
   * is assigned when the container starts, so a restart made outside this server
   * moves it; a second CLI call for the port would only repeat the first answer.
   */
  private async live(record: AppRecord): Promise<LiveApp> {
    if (record.mode === 'compose') {
      const services = await this.composeServices(record)
      if (!services) return { status: 'unknown', port: null }
      const status = composeStatus(services)
      return { status, port: status === 'running' ? composePublishedPort(services) : null }
    }
    // `docker inspect` reports the status and the published mapping at once;
    // `docker port` alone cannot also say whether the container runs.
    const outcome = await this.docker(['inspect', '--format', '{{.State.Status}}\t{{json .NetworkSettings.Ports}}', record.container], 20_000)
    if (outcome.spawnError) return { status: 'unknown', port: null }
    if (outcome.code !== 0) return { status: /no such/i.test(outcome.stderr) ? 'missing' : 'unknown', port: null }
    const [state = '', ports = ''] = outcome.stdout.trim().split('\t')
    const status = statusFromInspect(state)
    return { status, port: status === 'running' ? publishedFromInspect(ports, record.port?.container) : null }
  }

  /** The fields a registry entry stores when Docker moved the status or the port. */
  private refresh(record: AppRecord, live: LiveApp): Partial<Pick<AppRecord, 'status' | 'port' | 'url'>> {
    const patch: Partial<Pick<AppRecord, 'status' | 'port' | 'url'>> = {}
    if (live.status !== record.status) patch.status = live.status
    // Re-read the port on every running app, or the listing keeps a URL that
    // stopped answering (docs/apps.md).
    if (live.port) {
      if (live.port.container !== record.port?.container || live.port.host !== record.port.host) patch.port = live.port
      const url = this.url(record.bind, live.port.host)
      if (url !== record.url) patch.url = url
    }
    return patch
  }

  async status(record: AppRecord): Promise<AppStatus> {
    return (await this.live(record)).status
  }

  private async publishedPort(container: string, containerPort: number): Promise<number | null> {
    const outcome = await this.docker(['port', container, String(containerPort)], 20_000)
    if (outcome.code !== 0) return null
    const line = firstLine(outcome.stdout, '')
    const match = /:(\d+)\s*$/.exec(line)
    return match ? Number.parseInt(match[1]!, 10) : null
  }

  private url(bind: string, hostPort: number | null): string | null {
    if (hostPort === null) return null
    const host = bind === '0.0.0.0' || bind === '::' ? this.config.publicHost : '127.0.0.1'
    return `http://${host}:${hostPort}`
  }

  async deploy(input: DeployInput): Promise<DeployResult> {
    const name = normalizeName(input.name)
    const engine = await this.engine()
    this.requireEngine(engine)

    if (input.compose && (input.project || input.image)) {
      throw new Error('Use either compose, project or image — not several at once.')
    }
    if (!input.compose && !input.project && !input.image) {
      throw new Error('Name what to host: project (a folder with a Dockerfile), image (an existing image), or compose (a compose file).')
    }

    const bind = input.bind ?? '127.0.0.1'
    if (bind !== '127.0.0.1' && bind !== '0.0.0.0') throw new Error('bind must be "127.0.0.1" (local only) or "0.0.0.0" (reachable from the network).')
    const restartPolicy = input.restartPolicy ?? 'unless-stopped'
    if (!RESTART_POLICIES.has(restartPolicy)) throw new Error(`restart_policy must be one of ${[...RESTART_POLICIES].join(', ')}.`)

    const existing = await this.store.get(name)
    const mode: AppMode = input.compose ? 'compose' : 'container'
    if (existing && existing.mode !== mode) {
      throw new Error(`"${name}" already exists as a ${existing.mode} app. Remove it first with app_remove, then deploy again.`)
    }
    // `redeploy: false` asks to keep what is already there. The option used to be
    // accepted and ignored, so the call replaced a running app anyway; this
    // refusal comes before the env file, the build and the pull touch anything.
    if (existing && input.redeploy === false) {
      throw new Error(
        `"${name}" is already deployed (${existing.status}) and redeploy is false, so nothing was touched. Deploy again with redeploy: true to replace it, or remove it first with app_remove.`,
      )
    }

    const port = input.port ? parsePort(input.port) : null
    const command = input.command ? parseCommandLine(input.command) : []
    const envFile = await this.writeEnvFile(name, input.env)
    const mounts = await this.resolveMounts(input.binds, input.volumes)
    if (input.memory && !MEMORY.test(input.memory)) throw new Error('memory must look like "512m" or "2g".')
    if (input.cpus !== undefined && (input.cpus <= 0 || input.cpus > 64)) throw new Error('cpus must be between 0 and 64.')

    const record: AppRecord = {
      name,
      mode,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      image: input.image ?? name,
      container: `agent-env-${name}`,
      project: `agent-env-${name}`,
      directory: this.config.workspaceDir,
      composeFile: null,
      dockerfile: null,
      url: null,
      bind,
      port,
      envFile,
      envNames: envFile ? Object.keys(input.env ?? {}) : [],
      mounts: mounts.specs,
      command,
      restartPolicy,
      status: 'unknown',
      lastError: null,
    }

    let built = false

    if (mode === 'compose') {
      const composeFile = await resolveInsideReal(this.config.workspaceDir, input.compose!)
      if (!(await pathExists(composeFile))) {
        throw new Error(`No compose file at ${composeFile}.`)
      }
      record.composeFile = composeFile
      record.directory = dirname(composeFile)
      if (existing) await this.removeCompose(existing, false)
      throwIfCancelled('The deployment was cancelled before anything started; no container of this call is left running.')
      const up = await this.docker(
        ['compose', '--project-name', record.project, '--file', composeFile, 'up', '--detach', ...(input.build ? ['--build'] : [])],
        this.config.dockerTimeoutMs,
      )
      if (up.cancelled) {
        await this.removeComposeForCancellation(record.project!, composeFile)
        throw new OperationCancelled(
          'The compose deployment was cancelled: its containers and network were removed. Images it built and named volumes are left on this machine; remove them with docker if you do not need them.',
        )
      }
      if (up.code !== 0) throw new Error(`docker compose up failed: ${failureText(up)}`)
      record.image = `${record.project} (compose)`
    } else {
      if (input.project) {
        const directory = await resolveInsideReal(this.config.workspaceDir, input.project)
        const info = await stat(directory).catch(() => null)
        if (!info || !info.isDirectory()) throw new Error(`No folder at ${input.project} in the workspace (${this.config.workspaceDir}).`)
        const dockerfile = await resolveInsideReal(directory, input.dockerfile ?? 'Dockerfile')
        if (!(await pathExists(dockerfile))) {
          throw new Error(`No Dockerfile at ${dockerfile}. Write one, or pass dockerfile: "path" or image: "name:tag".`)
        }
        record.directory = directory
        record.dockerfile = dockerfile
        record.image = `agent-env/${name}:${stamp()}`
        const build = await this.docker(
          ['build', '--file', dockerfile, '--tag', record.image, '--label', 'agent-env.managed=1', '--label', `agent-env.app=${name}`, directory],
          this.config.dockerTimeoutMs,
        )
        if (build.cancelled) {
          throw new OperationCancelled(
            'The build was cancelled and the docker CLI stopped, but Docker may finish the image build on its own. No container was started for this call; the unfinished image tag may remain.',
          )
        }
        if (build.code !== 0) {
          record.status = 'error'
          record.lastError = firstLine(build.stderr, 'build failed')
          await this.store.saveRecord(record)
          throw new Error(`docker build failed: ${failureText(build)}`)
        }
        built = true
      } else if (input.image) {
        record.image = input.image
        if (input.pull !== false) {
          const pull = await this.docker(['pull', record.image], this.config.dockerTimeoutMs)
          if (pull.cancelled) throw new OperationCancelled('The image pull was cancelled; no container was started for this call.')
          if (pull.code !== 0) throw new Error(`docker pull ${record.image} failed: ${failureText(pull)}`)
        }
      }

      // Anything left over under this name is stale: a redeploy replaces it.
      await this.removeContainer(record)

      const args = ['run', '--detach', '--name', record.container, '--label', 'agent-env.managed=1', '--label', `agent-env.app=${name}`, '--restart', restartPolicy]
      if (port) args.push('--publish', port.host === null ? `${bind}::${port.container}` : `${bind}:${port.host}:${port.container}`)
      if (envFile) args.push('--env-file', envFile)
      for (const spec of mounts.specs) args.push('--volume', spec)
      for (const spec of mounts.volumes) args.push('--volume', spec)
      if (input.workdir) args.push('--workdir', requireAbsoluteTarget(input.workdir, 'workdir'))
      if (input.memory) args.push('--memory', input.memory)
      if (input.cpus !== undefined) args.push('--cpus', String(input.cpus))
      args.push(record.image, ...command)

      throwIfCancelled('The deployment was cancelled before the container started; nothing of this call is left running.')
      const run = await this.docker(args)
      if (run.cancelled) {
        await this.removeContainerForCancellation(record.container!)
        throw new OperationCancelled(
          'The deployment was cancelled while docker run was working: the container started for this call was removed. The image remains on this machine.',
        )
      }
      if (run.code !== 0) {
        record.status = 'error'
        record.lastError = firstLine(run.stderr, 'run failed')
        await this.store.saveRecord(record)
        throw new Error(`docker run failed: ${failureText(run)}`)
      }

      if (port) {
        const hostPort = port.host ?? (await this.publishedPort(record.container, port.container))
        record.port = { container: port.container, host: hostPort }
        record.url = this.url(bind, hostPort)
      }
    }

    if (mode === 'compose') {
      const portPair = await this.composePort(record)
      if (portPair) {
        record.port = portPair
        record.url = this.url(bind, portPair.host)
      }
    }

    if (requestCancelled()) {
      if (mode === 'compose') await this.removeComposeForCancellation(record.project!, record.composeFile!)
      else await this.removeContainerForCancellation(record.container!)
      throw new OperationCancelled(
        'The deployment was cancelled after it started: its container was removed, so nothing from this call is left running. The image and any named volumes remain on this machine.',
      )
    }

    const status = await this.status(record)
    record.status = status
    if (status !== 'running') {
      const logs = await this.readLogs(record, 20)
      record.lastError = firstLine(logs, `container is ${status}`)
    }
    throwIfCancelled('The deployment was cancelled before its record was saved.')
    await this.store.saveRecord(record)

    const health = record.url
      ? await waitForHttp(`${record.url}${input.healthPath ?? ''}`, input.waitMs ?? 0).catch(async (error: unknown) => {
          if (error instanceof OperationCancelled) {
            if (mode === 'compose') await this.removeComposeForCancellation(record.project!, record.composeFile!)
            else await this.removeContainerForCancellation(record.container!)
            await this.store.remove(record.name).catch(() => undefined)
            throw new OperationCancelled(
              'The deployment was cancelled while it was waiting to answer: the container started for this call was removed. The image and any named volumes remain on this machine.',
            )
          }
          throw error
        })
      : { checked: false, ok: false, status: null, waitedMs: 0, error: null }
    const logs = status === 'running' ? '' : await this.readLogs(record, 40)

    return { app: view(record), url: record.url, health, logs, built }
  }

  private async writeEnvFile(name: string, env: Record<string, string> | undefined): Promise<string | null> {
    if (!env || Object.keys(env).length === 0) return null
    const lines: string[] = []
    for (const [key, value] of Object.entries(env)) {
      if (!ENV_KEY.test(key)) throw new Error(`"${key}" is not a valid environment variable name.`)
      if (value.includes('\n') || value.includes('\r')) throw new Error(`The value of ${key} must be a single line.`)
      if (value.length > 4000) throw new Error(`The value of ${key} is longer than 4000 characters.`)
      lines.push(`${key}=${value}`)
    }
    await ensureDir(this.config.appsDir)
    const file = join(this.config.appsDir, `${name}.env`)
    await writeFile(file, `${lines.join('\n')}\n`, { mode: 0o600 })
    return file
  }

  private async resolveMounts(binds: BindMount[] | undefined, volumes: NamedVolume[] | undefined): Promise<{ specs: string[]; volumes: string[] }> {
    const specs: string[] = []
    const volumeSpecs: string[] = []
    for (const bind of binds ?? []) {
      const source = await resolveInsideReal(this.config.workspaceDir, bind.source)
      if (!(await pathExists(source))) throw new Error(`No path at "${bind.source}" in the workspace, so it cannot be mounted.`)
      const target = requireAbsoluteTarget(bind.target, 'mount target')
      specs.push(`${source}:${target}${bind.readonly ? ':ro' : ''}`)
    }
    for (const volume of volumes ?? []) {
      if (!VOLUME_NAME.test(volume.name)) throw new Error(`"${volume.name}" is not a valid volume name.`)
      const target = requireAbsoluteTarget(volume.target, 'volume target')
      volumeSpecs.push(`${volume.name}:${target}${volume.readonly ? ':ro' : ''}`)
    }
    return { specs, volumes: volumeSpecs }
  }

  async logs(name: string, tail: number): Promise<{ app: AppView; logs: string }> {
    const record = await this.find(name)
    const logs = await this.readLogs(record, tail)
    return { app: view(record), logs }
  }

  private async readLogs(record: AppRecord, tail: number): Promise<string> {
    const outcome =
      record.mode === 'container'
        ? await this.docker(['logs', '--tail', String(tail), record.container], 30_000)
        : await this.docker(['compose', '--project-name', record.project, '--file', record.composeFile ?? 'compose.yaml', 'logs', '--tail', String(tail), '--no-color'], 30_000)
    if (outcome.spawnError) return `Could not read logs: ${outcome.spawnError}`
    const text = [outcome.stdout, outcome.stderr].filter(Boolean).join('\n').trim()
    if (outcome.code !== 0 && !text) return `Could not read logs: ${firstLine(outcome.stderr, `exit ${outcome.code}`)}`
    return text || '(no output yet)'
  }

  async control(name: string, action: 'start' | 'stop' | 'restart'): Promise<{ app: AppView; output: string }> {
    const engine = await this.engine()
    this.requireEngine(engine)
    const record = await this.find(name)
    const outcome =
      record.mode === 'container'
        ? await this.docker([action, record.container], 60_000)
        : await this.docker(['compose', '--project-name', record.project, '--file', record.composeFile ?? 'compose.yaml', action], 60_000)
    if (outcome.code !== 0) throw new Error(`docker ${action} failed: ${failureText(outcome)}`)
    // A start can move the host port Docker picked, so the same read also
    // refreshes the URL a caller gets back.
    const live = await this.live(record)
    const patch = { ...this.refresh(record, live), lastError: live.status === 'running' ? null : record.lastError }
    const updated = (await this.store.patch(record.name, patch)) ?? record
    return { app: view(updated), output: [outcome.stdout, outcome.stderr].filter(Boolean).join('\n').trim() }
  }

  async remove(name: string, options: { volumes?: boolean } = {}): Promise<{ app: AppView; output: string }> {
    const engine = await this.engine()
    this.requireEngine(engine)
    const record = await this.find(name)
    const outcome = record.mode === 'compose' ? await this.removeCompose(record, Boolean(options.volumes)) : await this.removeContainer(record)
    await this.store.remove(record.name)
    if (record.envFile) await unlink(record.envFile).catch(() => undefined)
    return { app: view(record), output: [outcome?.stdout, outcome?.stderr].filter(Boolean).join('\n').trim() }
  }

  private async removeContainer(record: AppRecord): Promise<DockerOutcome | null> {
    const outcome = await this.docker(['rm', '--force', record.container], 60_000)
    return outcome.code === 0 ? outcome : null
  }

  private async removeCompose(record: AppRecord, volumes: boolean): Promise<DockerOutcome | null> {
    const outcome = await this.docker(
      ['compose', '--project-name', record.project, '--file', record.composeFile ?? 'compose.yaml', 'down', '--remove-orphans', ...(volumes ? ['--volumes'] : [])],
      this.config.dockerTimeoutMs,
    )
    return outcome.code === 0 ? outcome : null
  }

  private async find(name: string): Promise<AppRecord> {
    const slug = normalizeName(name)
    const record = await this.store.get(slug)
    if (!record) {
      const all = await this.store.list()
      const known = all.length ? ` Known apps: ${all.map((app) => app.name).join(', ')}.` : ' No apps have been deployed yet.'
      throw new Error(`No app named "${slug}".${known}`)
    }
    return record
  }

  private async composeServices(record: AppRecord): Promise<ComposeService[] | null> {
    const outcome = await this.docker(
      ['compose', '--project-name', record.project, '--file', record.composeFile ?? 'compose.yaml', 'ps', '--all', '--format', 'json'],
      30_000,
    )
    if (outcome.spawnError || outcome.code !== 0) return null
    return parseJsonList(outcome.stdout) as ComposeService[]
  }

  private async composePort(record: AppRecord): Promise<{ container: number; host: number } | null> {
    const services = await this.composeServices(record)
    return services ? composePublishedPort(services) : null
  }
}

function composeStatus(services: ComposeService[]): AppStatus {
  if (services.length === 0) return 'missing'
  const states = services.map((service) => String(service.State ?? service.Status ?? '').toLowerCase())
  return states.some((state) => state.startsWith('running') || state.startsWith('up')) ? 'running' : 'stopped'
}

function composePublishedPort(services: ComposeService[]): { container: number; host: number } | null {
  for (const service of services) {
    for (const publisher of service.Publishers ?? []) {
      const host = Number(publisher.PublishedPort ?? 0)
      const container = Number(publisher.TargetPort ?? 0)
      if (host > 0 && container > 0 && (publisher.Protocol ?? 'tcp') === 'tcp') return { container, host }
    }
  }
  return null
}

/** The `HostPort` Docker published for one container port, from `docker inspect`. */
function publishedFromInspect(ports: string, containerPort: number | undefined): { container: number; host: number } | null {
  if (containerPort === undefined) return null
  let published: Record<string, { HostPort?: string }[] | null>
  try {
    published = JSON.parse(ports) as Record<string, { HostPort?: string }[] | null>
  } catch {
    return null
  }
  for (const binding of published?.[`${containerPort}/tcp`] ?? []) {
    const host = Number.parseInt(String(binding?.HostPort ?? ''), 10)
    if (Number.isInteger(host) && host > 0) return { container: containerPort, host }
  }
  return null
}

function requireAbsoluteTarget(value: string, label: string): string {
  const trimmed = value.trim()
  if (!trimmed.startsWith('/')) throw new Error(`The ${label} must be an absolute path inside the container, e.g. /app/data.`)
  if (trimmed.includes(':')) throw new Error(`The ${label} cannot contain ":".`)
  return trimmed
}

function parseJsonList(text: string): unknown[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return trimmed
      .split(/\r?\n/)
      .filter(Boolean)
      .flatMap((line) => {
        try {
          const parsed: unknown = JSON.parse(line)
          return Array.isArray(parsed) ? parsed : [parsed]
        } catch {
          return []
        }
      })
  }
}

async function waitForHttp(url: string, waitMs: number): Promise<DeployResult['health']> {
  if (waitMs <= 0) return { checked: false, ok: false, status: null, waitedMs: 0, error: null }
  const startedAt = Date.now()
  let lastError: string | null = null
  while (Date.now() - startedAt < waitMs) {
    throwIfCancelled('The health check was cancelled; the container it was waiting for has been removed.')
    try {
      const response = await fetch(url, { signal: abortableSignal(2_000) })
      if (response.status < 500) {
        return { checked: true, ok: response.status < 400, status: response.status, waitedMs: Date.now() - startedAt, error: null }
      }
      lastError = `HTTP ${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return { checked: true, ok: false, status: null, waitedMs: Date.now() - startedAt, error: lastError }
}

export function view(record: AppRecord): AppView {
  return {
    name: record.name,
    mode: record.mode,
    status: record.status,
    url: record.url,
    image: record.image,
    container: record.mode === 'container' ? record.container : null,
    project: record.mode === 'compose' ? record.project : null,
    port: record.port,
    directory: record.directory,
    composeFile: record.composeFile,
    envNames: record.envNames,
    mounts: record.mounts,
    restartPolicy: record.restartPolicy,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    lastError: record.lastError,
  }
}

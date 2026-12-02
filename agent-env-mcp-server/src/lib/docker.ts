import { spawn } from 'node:child_process'

/**
 * The Docker CLI, called without a shell so an app name or an image tag can
 * never turn into a second command. `AGENT_ENV_DOCKER` may be a command line
 * ("sudo docker", "podman") and is split on whitespace.
 */
export interface DockerOutcome {
  argv: string[]
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  durationMs: number
  spawnError: string | null
}

const PASSTHROUGH = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'DOCKER_HOST',
  'DOCKER_CONTEXT',
  'DOCKER_CONFIG',
  'DOCKER_TLS_VERIFY',
  'DOCKER_CERT_PATH',
  'XDG_RUNTIME_DIR',
  'APPDATA',
  'USERPROFILE',
  'SYSTEMROOT',
]

const OUTPUT_CAP = 400_000

function dockerEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of PASSTHROUGH) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  return env
}

/** Splits `sudo docker` into ["sudo", "docker"], keeping quoted groups whole. */
export function parseCommandLine(command: string): string[] {
  return (command.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((part) =>
    (part.startsWith('"') && part.endsWith('"')) || (part.startsWith("'") && part.endsWith("'")) ? part.slice(1, -1) : part,
  )
}

export function runDocker(bin: string, args: string[], timeoutMs: number): Promise<DockerOutcome> {
  const [command, ...prefix] = parseCommandLine(bin)
  const argv = [...parseCommandLine(bin), ...args]
  return new Promise<DockerOutcome>((resolve) => {
    const startedAt = Date.now()
    if (!command) {
      resolve({ argv, code: null, stdout: '', stderr: '', timedOut: false, durationMs: 0, spawnError: 'AGENT_ENV_DOCKER is empty' })
      return
    }

    let settled = false
    let stdout = ''
    let stderr = ''

    const finish = (outcome: Omit<DockerOutcome, 'argv' | 'durationMs' | 'stdout' | 'stderr'>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ...outcome, argv, stdout, stderr, durationMs: Date.now() - startedAt })
    }

    const child = spawn(command, [...prefix, ...args], {
      env: dockerEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    const append = (current: string, chunk: Buffer) =>
      current.length >= OUTPUT_CAP ? current : current + chunk.toString('utf8').slice(0, OUTPUT_CAP - current.length)
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = append(stdout, chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = append(stderr, chunk)
    })

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
      finish({ code: null, timedOut: true, spawnError: null })
    }, timeoutMs)

    child.on('error', (error: NodeJS.ErrnoException) => {
      finish({ code: null, timedOut: false, spawnError: error.code === 'ENOENT' ? 'not found' : error.message })
    })
    child.on('close', (code) => {
      finish({ code, timedOut: false, spawnError: null })
    })
  })
}

/** The first line of output that says something useful. */
export function firstLine(text: string, fallback: string): string {
  const line = text
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0)
  return line ?? fallback
}

export interface EngineInfo {
  available: boolean
  clientVersion: string | null
  serverVersion: string | null
  error: string | null
  hint: string | null
  command: string
}

export const DOCKER_HINT =
  'Install Docker (https://docs.docker.com/get-docker/) and start the daemon: Docker Desktop, `sudo systemctl start docker`, or rootless `dockerd`. Then check `docker info`. Point AGENT_ENV_DOCKER at another CLI (podman, "sudo docker") if it lives elsewhere.'

export async function engineInfo(command: string, timeoutMs: number): Promise<EngineInfo> {
  const base = {
    command,
    clientVersion: null as string | null,
    serverVersion: null as string | null,
    available: false,
    error: null as string | null,
    hint: null as string | null,
  }
  const outcome = await runDocker(command, ['version', '--format', '{{json .}}'], Math.min(timeoutMs, 20_000))

  if (outcome.spawnError === 'not found') {
    return { ...base, error: `The Docker CLI "${parseCommandLine(command)[0] ?? command}" was not found on PATH.`, hint: DOCKER_HINT }
  }
  if (outcome.spawnError) {
    return { ...base, error: `Could not run the Docker CLI: ${outcome.spawnError}`, hint: DOCKER_HINT }
  }
  if (outcome.timedOut) {
    return { ...base, error: `Docker did not answer within ${Math.min(timeoutMs, 20_000)} ms.`, hint: 'The daemon is probably starting or hung. Check `docker info`.' }
  }

  let parsed: { Client?: { Version?: string }; Server?: { Version?: string } } | null = null
  try {
    parsed = JSON.parse(outcome.stdout) as { Client?: { Version?: string }; Server?: { Version?: string } }
  } catch {
    parsed = null
  }

  const clientVersion = parsed?.Client?.Version ?? null
  const serverVersion = parsed?.Server?.Version ?? null
  const errorText = firstLine(outcome.stderr, '')

  if (outcome.code === 0 && serverVersion) {
    return { ...base, available: true, clientVersion, serverVersion }
  }
  return {
    ...base,
    clientVersion,
    error: errorText || `docker version exited with ${outcome.code ?? 'a signal'}.`,
    hint: DOCKER_HINT,
  }
}

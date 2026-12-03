import { firstLine, hostEnv, parseCommandLine, runExecutable, type ExecResult } from './cmdline.js'

export { firstLine, parseCommandLine }

/**
 * The Docker CLI, called without a shell so an app name or an image tag can
 * never turn into a second command. `AGENT_ENV_DOCKER` may be a command line
 * ("sudo docker", "podman") and is split on whitespace.
 */
export type DockerOutcome = ExecResult

const OUTPUT_CAP = 400_000

export interface DockerRunOptions {
  signal?: AbortSignal
  /** For `rm -f` cleanup after the call was cancelled. */
  ignoreCancellation?: boolean
}

export function runDocker(bin: string, args: string[], timeoutMs: number, options: DockerRunOptions = {}): Promise<DockerOutcome> {
  const argv = [...parseCommandLine(bin), ...args]
  if (!argv[0]) {
    return Promise.resolve({ argv, code: null, stdout: '', stderr: '', timedOut: false, cancelled: false, durationMs: 0, spawnError: 'AGENT_ENV_DOCKER is empty' })
  }
  return runExecutable(argv, { timeoutMs, env: hostEnv(), outputCap: OUTPUT_CAP, ...options })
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
  const probeMs = Math.min(timeoutMs, 20_000)
  const outcome = await runDocker(command, ['version', '--format', '{{json .}}'], probeMs)

  if (outcome.spawnError === 'not found') {
    return { ...base, error: `The Docker CLI "${parseCommandLine(command)[0] ?? command}" was not found on PATH.`, hint: DOCKER_HINT }
  }
  if (outcome.spawnError) {
    return { ...base, error: `Could not run the Docker CLI: ${outcome.spawnError}`, hint: DOCKER_HINT }
  }
  if (outcome.timedOut) {
    return { ...base, error: `Docker did not answer within ${probeMs} ms.`, hint: 'The daemon is probably starting or hung. Check `docker info`.' }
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

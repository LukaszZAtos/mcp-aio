import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export interface DockerEngineInfo {
  available: boolean
  binary: string
  serverVersion?: string
  clientVersion?: string
  error?: string
  hint?: string
}

export async function runDocker(
  binary: string,
  args: string[],
  options: { timeoutMs?: number; cwd?: string } = {},
): Promise<{ stdout: string; stderr: string }> {
  const res = await execFileAsync(binary, args, {
    cwd: options.cwd,
    timeout: options.timeoutMs ?? 30_000,
    maxBuffer: 8 * 1024 * 1024,
  })
  return {
    stdout: String(res.stdout ?? ''),
    stderr: String(res.stderr ?? ''),
  }
}

export async function engineInfo(binary = 'docker', timeoutMs = 8_000): Promise<DockerEngineInfo> {
  try {
    const res = await runDocker(binary, ['version', '--format', '{{.Client.Version}}|{{.Server.Version}}'], {
      timeoutMs,
    })
    const [clientVersion = '', serverVersion = ''] = res.stdout.trim().split('|')
    if (!serverVersion) {
      return {
        available: false,
        binary,
        clientVersion: clientVersion || undefined,
        error: 'Docker daemon is not responding.',
        hint: 'Start the Docker daemon or skip container deployments on this host.',
      }
    }
    return {
      available: true,
      binary,
      clientVersion: clientVersion || undefined,
      serverVersion,
    }
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: string }
    const notFound = err.code === 'ENOENT'
    return {
      available: false,
      binary,
      error: notFound ? `Docker binary "${binary}" was not found on PATH.` : (err.stderr?.trim() || err.message),
      hint: notFound
        ? 'Install Docker Engine or configure AGENT_ENV_DOCKER if you need container apps.'
        : 'Ensure the Docker daemon is running and accessible.',
    }
  }
}

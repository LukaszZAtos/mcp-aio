import { resolve } from 'node:path'

import { config } from './config.js'

export const CONFIG_HOSTS = [
  'claude-desktop',
  'claude-code',
  'cursor',
  'vscode',
  'zed',
  'continue',
  'gemini-cli',
] as const

export type ConfigHost = (typeof CONFIG_HOSTS)[number]

export const SERVER_NAME = 'agent-env'

export function isConfigHost(value: string): value is ConfigHost {
  return (CONFIG_HOSTS as readonly string[]).includes(value)
}

export function renderConfigSnippet(host: string, entryPath: string): string | null {
  const normalized = host.trim().toLowerCase()
  if (!isConfigHost(normalized)) return null
  const entry = resolve(entryPath)
  const env = {
    AGENT_ENV_HOME: resolve(config.home),
    AGENT_ENV_WORKSPACE_DIR: resolve(config.workspaceDir),
  }
  const args = [entry]
  if (normalized === 'vscode') {
    return `${JSON.stringify(
      {
        servers: {
          [SERVER_NAME]: {
            type: 'stdio',
            command: 'node',
            args,
            env,
          },
        },
      },
      null,
      2,
    )}\n`
  }
  if (normalized === 'zed') {
    return `${JSON.stringify(
      {
        context_servers: {
          [SERVER_NAME]: {
            command: {
              path: 'node',
              args,
              env,
            },
          },
        },
      },
      null,
      2,
    )}\n`
  }
  return `${JSON.stringify(
    {
      mcpServers: {
        [SERVER_NAME]: {
          command: 'node',
          args,
          env,
        },
      },
    },
    null,
    2,
  )}\n`
}

export function hostListText(): string {
  return `Available hosts: ${CONFIG_HOSTS.join(', ')}`
}

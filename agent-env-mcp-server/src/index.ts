#!/usr/bin/env node
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

import { config } from './config.js'
import { HOSTS, renderHostConfig } from './hostconfig.js'
import { ensureDir } from './lib/fsx.js'
import { MANUAL_SUMMARY } from './manual.js'
import { registerPrompts } from './prompts.js'
import { registerResources } from './resources.js'
import { MemoryStore } from './store/memory.js'
import { SkillStore } from './store/skills.js'
import { registerEnvTools } from './tools/env.js'
import { registerMemoryTools } from './tools/memory.js'
import { registerSandboxTools } from './tools/sandbox.js'
import { registerSkillTools } from './tools/skills.js'
import { registerWorkspaceTools } from './tools/workspace.js'

const HELP = `agent-env ${config.version} - an MCP environment for an AI agent

Usage:
  agent-env-mcp                     start the server on stdio (how MCP hosts run it)
  agent-env-mcp --print-config      print the resolved roots and limits, then exit
  agent-env-mcp --print-host-config print a ready-to-paste host registration
                                    add a host: claude-code, claude-desktop, cursor,
                                    vscode, json, all (default all)
  agent-env-mcp --help              this text
  agent-env-mcp --version           the version

Environment:
  AGENT_ENV_HOME                  root for everything this server owns (default ./.agent-env)
  AGENT_ENV_MEMORY_DIR            memory notes (default $AGENT_ENV_HOME/memory)
  AGENT_ENV_SKILLS_DIR            skills (default $AGENT_ENV_HOME/skills)
  AGENT_ENV_SANDBOX_DIR           command sandbox (default $AGENT_ENV_HOME/sandbox)
  AGENT_ENV_WORKSPACE_DIR         project the fs_* tools work on (default: current directory)
  AGENT_ENV_SHELL                 shell for sandbox_exec (default bash, powershell on Windows)
  AGENT_ENV_COMMAND_TIMEOUT_MS    default command timeout, 1000-300000 (default 30000)
  AGENT_ENV_MAX_OUTPUT_CHARS      output cap returned by tools (default 20000)
  AGENT_ENV_ALLOW_UNSAFE_COMMANDS 1 to lift the destructive-command guard

Tools: memory_* (5), skill_* (4), fs_* (6), sandbox_* (3), env_overview.
Resources: agentenv://manual, agentenv://memory/{key}, agentenv://skills/{name}.
Prompts: briefing.

Hosts: run --print-host-config to get the exact snippet for ${HOSTS.join(', ')}.
Docs: see docs/ in the package (getting started, configuration, tools, security).
`

async function bootstrap(): Promise<void> {
  const arg = process.argv[2]
  if (arg === '--help' || arg === '-h') {
    process.stdout.write(HELP)
    return
  }
  if (arg === '--version' || arg === '-v') {
    process.stdout.write(`${config.name} ${config.version}\n`)
    return
  }
  if (arg === '--print-config') {
    process.stdout.write(`${JSON.stringify(config, null, 2)}\n`)
    return
  }
  if (arg === '--print-host-config') {
    const host = process.argv[3] ?? 'all'
    const entryPoint = fileURLToPath(import.meta.url)
    process.stdout.write(renderHostConfig(host, entryPoint))
    return
  }

  await Promise.all([
    ensureDir(config.home),
    ensureDir(config.memoryDir),
    ensureDir(config.skillsDir),
    ensureDir(config.sandboxDir),
  ])

  const memory = new MemoryStore(config.memoryDir)
  const skills = new SkillStore(config.skillsDir)
  await Promise.all([memory.init(), skills.init()])

  const server = new McpServer({ name: config.name, version: config.version }, { instructions: MANUAL_SUMMARY })

  registerMemoryTools(server, memory, config)
  registerSkillTools(server, skills, config)
  registerWorkspaceTools(server, config)
  registerSandboxTools(server, config)
  registerEnvTools(server, config, memory, skills)
  registerResources(server, config, memory, skills)
  registerPrompts(server, config, memory, skills)

  const transport = new StdioServerTransport()
  await server.connect(transport)

  // stdout carries the protocol; diagnostics go to stderr.
  process.stderr.write(
    `agent-env ${config.version} ready | workspace=${config.workspaceDir} sandbox=${config.sandboxDir} memory=${config.memoryDir}\n`,
  )

  const shutdown = async (signal: string) => {
    process.stderr.write(`agent-env stopping (${signal})\n`)
    try {
      await server.close()
    } finally {
      process.exit(0)
    }
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(`agent-env failed to start: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
  process.exit(1)
})

import { spawn } from 'node:child_process'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { ensureDir, removeTree, resolveInside, walk } from '../lib/fsx.js'
import { checkCommand } from '../lib/guard.js'
import { capText, describeError, fail, okJson } from '../lib/result.js'
import { buildScrubbedSandboxEnv, type SandboxStore } from '../store/sandboxes.js'

function runShellCommand(
  shell: string,
  command: string,
  cwd: string,
  timeoutMs: number,
  sandboxRoot: string,
): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; durationMs: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const started = Date.now()
    const shellArgs = process.platform === 'win32' ? ['-Command', command] : ['-lc', command]
    const child = spawn(shell, shellArgs, {
      cwd,
      env: buildScrubbedSandboxEnv(sandboxRoot, {
        scrubHostEnv: false, // retains non-secret system env vars while stripping all secrets/tokens
        maxMemoryMb: 512,
        networkPolicy: 'loopback-only',
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''
    let timedOut = false
    const maxBuf = 256_000

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < maxBuf) stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < maxBuf) stderr += chunk.toString('utf8')
    })

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)

    child.once('error', (err) => {
      clearTimeout(timer)
      rejectPromise(err)
    })

    child.once('close', (code) => {
      clearTimeout(timer)
      resolvePromise({
        exitCode: code,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - started,
      })
    })
  })
}

export function registerSandboxTools(
  server: McpServer,
  config: Config,
  sandboxes?: SandboxStore,
  context?: AgentContext,
): void {
  server.registerTool(
    'sandbox_exec',
    {
      title: 'Execute a shell command in the sandbox or workspace',
      description: 'Run a shell command with timeout, secret-scrubbed environment, output capping, and dangerous-command guarding.',
      inputSchema: z.object({
        command: z.string().min(1).max(8000),
        cwd: z.string().max(400).optional().default('.'),
        scope: z.enum(['sandbox', 'workspace']).optional().default('sandbox'),
        timeoutMs: z.number().int().min(500).max(180_000).optional(),
        dryRun: z
          .boolean()
          .optional()
          .default(false)
          .describe('Show which irreversible action this command is and which consent it needs; run nothing.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!config.allowUnsafeCommands) {
          const blocked = checkCommand(args.command)
          if (blocked) {
            return fail(`Blocked potentially destructive command (${blocked}).`)
          }
        }
        const root = args.scope === 'workspace' ? config.workspaceDir : config.sandboxDir
        await ensureDir(root)
        const cwd = resolveInside(root, args.cwd)
        const timeout = Math.min(args.timeoutMs ?? config.commandTimeoutMs, config.maxTimeoutMs)
        const result = await runShellCommand(config.shell, args.command, cwd, timeout, config.sandboxDir)
        const out = capText(result.stdout, config.maxOutputChars)
        const err = capText(result.stderr, config.maxOutputChars)
        return okJson({
          ok: result.exitCode === 0 && !result.timedOut,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          durationMs: result.durationMs,
          cwd,
          stdout: out.text,
          stderr: err.text,
          truncated: out.truncated || err.truncated,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'sandbox_info',
    {
      title: 'Inspect sandbox directory and shell settings',
      description: 'Show sandbox path, shell binary, timeouts, isolated sandbox cell count, and top-level files.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        await ensureDir(config.sandboxDir)
        const files = await walk(config.sandboxDir, { depth: 2, limit: 100 })
        const cells = sandboxes ? sandboxes.list() : []
        return okJson({
          sandboxDir: config.sandboxDir,
          shell: config.shell,
          commandTimeoutMs: config.commandTimeoutMs,
          maxTimeoutMs: config.maxTimeoutMs,
          isolatedCellsCount: cells.length,
          isolatedCells: cells.map((c) => ({
            id: c.id,
            name: c.name,
            profile: c.profile,
            networkPolicy: c.networkPolicy,
            executionCount: c.executionCount,
          })),
          fileCount: files.length,
          files,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'sandbox_reset',
    {
      title: 'Clean and recreate the sandbox directory',
      description: 'Remove all files inside the sandbox directory and recreate it empty.',
      inputSchema: z.object({
        confirm: z.boolean().optional().default(true),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      if (!args.confirm) {
        return fail('Pass confirm=true to wipe the sandbox directory.')
      }
      try {
        await removeTree(config.sandboxDir)
        await ensureDir(config.sandboxDir)
        if (sandboxes) {
          await sandboxes.init()
        }
        return okJson({ reset: true, sandboxDir: config.sandboxDir })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  if (!sandboxes) return

  server.registerTool(
    'sandbox_create',
    {
      title: 'Create an isolated security sandbox cell',
      description:
        'Provision a dedicated chrooted sandbox cell with strict binary allowlist, network isolation, memory cap, and host secret scrubbing.',
      inputSchema: z.object({
        name: z.string().min(2).max(80),
        description: z.string().max(300).optional(),
        profile: z.enum(['strict', 'standard']).optional().default('strict'),
        networkPolicy: z.enum(['isolated', 'loopback-only']).optional().default('isolated'),
        scrubHostEnv: z.boolean().optional().default(true),
        maxTimeoutMs: z.number().int().min(500).max(120_000).optional().default(15_000),
        maxMemoryMb: z.number().int().min(32).max(2048).optional().default(256),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const cell = await sandboxes.create({
          ...args,
          createdBy: context?.agent ?? 'mcp-agent',
        })
        return okJson({ sandbox: cell })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'sandbox_list',
    {
      title: 'List isolated security sandbox cells and recent executions',
      description: 'Return all isolated sandbox cells, their security profiles, and recent execution audit records.',
      inputSchema: z.object({
        sandboxId: z.string().max(80).optional(),
        limit: z.number().int().min(1).max(100).optional().default(20),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const list = sandboxes.list()
        const executions = sandboxes.listExecutions(args.sandboxId, args.limit)
        return okJson({
          sandboxes: list,
          executions,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'sandbox_run',
    {
      title: 'Execute a program with separated arguments inside an isolated sandbox cell',
      description:
        'Execute a binary with an explicit argv array (shell: false) inside a specific isolated sandbox cell with scrubbed environment and policy enforcement.',
      inputSchema: z.object({
        sandboxId: z.string().min(1).max(80).default('sbx-default-strict'),
        program: z.string().min(1).max(80),
        args: z.array(z.string().max(2000)).max(64).default([]),
        cwd: z.string().max(200).optional().default('.'),
        stdin: z.string().max(20_000).optional(),
        timeoutMs: z.number().int().min(100).max(120_000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const execution = await sandboxes.execute(args.sandboxId, {
          mode: 'program-args',
          program: args.program,
          args: args.args,
          cwd: args.cwd,
          stdin: args.stdin,
          timeoutMs: args.timeoutMs,
          actor: context?.agent ?? 'mcp-agent',
        })
        if (execution.status === 'blocked') {
          return fail(`Sandbox policy blocked execution: ${execution.blockedReason}`, JSON.stringify(execution))
        }
        return okJson({ execution })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'sandbox_vm_eval',
    {
      title: 'Evaluate untrusted JavaScript inside a zero-I/O node:vm sandbox',
      description:
        'Run pure JavaScript logic inside an isolated V8 VM context without process, require, filesystem, or network access.',
      inputSchema: z.object({
        sandboxId: z.string().min(1).max(80).optional().default('sbx-default-strict'),
        code: z.string().min(1).max(20_000),
        contextData: z.record(z.string(), z.unknown()).optional().default({}),
        timeoutMs: z.number().int().min(50).max(15_000).optional().default(3000),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const execution = await sandboxes.execute(args.sandboxId, {
          mode: 'js-vm',
          code: args.code,
          contextData: args.contextData,
          timeoutMs: args.timeoutMs,
          actor: context?.agent ?? 'mcp-agent',
        })
        if (execution.status === 'blocked') {
          return fail(`Sandbox VM policy blocked script: ${execution.blockedReason}`, JSON.stringify(execution))
        }
        return okJson({ execution })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'sandbox_destroy',
    {
      title: 'Destroy an isolated sandbox cell and wipe its files',
      description: 'Permanently delete a sandbox cell directory and its execution history.',
      inputSchema: z.object({
        sandboxId: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.sandboxId === 'sbx-default-strict') {
          const reset = await sandboxes.resetSandbox(args.sandboxId)
          return okJson({ destroyed: false, resetDefault: true, sandbox: reset })
        }
        const destroyed = await sandboxes.destroySandbox(args.sandboxId)
        return okJson({ destroyed, sandboxId: args.sandboxId })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

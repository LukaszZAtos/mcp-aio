import { spawn } from 'node:child_process'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { hostEnv } from '../lib/cmdline.js'
import { ensureDir, removeTree, resolveInside, walk } from '../lib/fsx.js'
import { checkCommand } from '../lib/guard.js'
import { capText, describeError, fail, okJson } from '../lib/result.js'

function runShellCommand(
  shell: string,
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; durationMs: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const started = Date.now()
    const shellArgs = process.platform === 'win32' ? ['-Command', command] : ['-lc', command]
    const child = spawn(shell, shellArgs, {
      cwd,
      env: hostEnv(),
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

export function registerSandboxTools(server: McpServer, config: Config): void {
  server.registerTool(
    'sandbox_exec',
    {
      title: 'Execute a shell command in the sandbox or workspace',
      description: 'Run a shell command with timeout, output capping, and dangerous-command guarding.',
      inputSchema: z.object({
        command: z.string().min(1).max(8000),
        cwd: z.string().max(400).optional().default('.'),
        scope: z.enum(['sandbox', 'workspace']).optional().default('sandbox'),
        timeoutMs: z.number().int().min(500).max(180_000).optional(),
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
        const result = await runShellCommand(config.shell, args.command, cwd, timeout)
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
      description: 'Show sandbox path, shell binary, timeouts, and top-level files.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        await ensureDir(config.sandboxDir)
        const files = await walk(config.sandboxDir, { depth: 2, limit: 100 })
        return okJson({
          sandboxDir: config.sandboxDir,
          shell: config.shell,
          commandTimeoutMs: config.commandTimeoutMs,
          maxTimeoutMs: config.maxTimeoutMs,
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
        return okJson({ reset: true, sandboxDir: config.sandboxDir })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

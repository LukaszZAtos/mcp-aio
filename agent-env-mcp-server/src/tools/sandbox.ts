import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { runCommand } from '../lib/exec.js'
import { ensureDir, formatBytes, PathError, removeTree, resolveInsideReal, walk } from '../lib/fsx.js'
import { checkCommand } from '../lib/guard.js'
import { requestSignal } from '../lib/request.js'
import { capText, describeError, fail, ok, okJson } from '../lib/result.js'

function childEnv(config: Config, extra: Record<string, string> | undefined): Record<string, string> {
  const base: Record<string, string> = {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: config.sandboxDir,
    TMPDIR: join(config.sandboxDir, '.tmp'),
    TMP: join(config.sandboxDir, '.tmp'),
    TERM: 'dumb',
    LANG: process.env.LANG ?? 'C.UTF-8',
    AGENT_ENV_SANDBOX: config.sandboxDir,
    AGENT_ENV_WORKSPACE: config.workspaceDir,
  }
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    base[key] = value
  }
  return base
}

export function registerSandboxTools(server: McpServer, config: Config): void {
  server.registerTool(
    'sandbox_exec',
    {
      title: 'Run a shell command',
      description: `Run a shell command and return its output. This is the way to build, test, install, run scripts and inspect the machine.

Args:
  - command (string): the shell line to run, e.g. "ls -la && node --version".
  - workdir ("sandbox" | "workspace"): which root cwd is resolved against. "sandbox" (default) is the scratch space ${config.sandboxDir}; "workspace" is the project ${config.workspaceDir}.
  - cwd (string): folder relative to that root, default ".".
  - timeout_ms (number): default ${config.commandTimeoutMs}, max ${config.maxTimeoutMs}. The whole process group is killed when it runs out.
  - env (object): extra environment variables merged into a minimal environment.

Returns: JSON {"exit_code", "timed_out", "cancelled", "duration_ms", "stdout", "stderr", "truncated"}.
Exit code 0 means success; read stderr for the reason on any other code.

Cancellation: if the client cancels the call, the whole process group is terminated (SIGTERM, then SIGKILL after 2 s) and the result reports cancelled: true. A command the client abandoned does not keep running.

Environment: only PATH, HOME, TMPDIR, TERM, LANG and AGENT_ENV_* are passed. HOME points inside the sandbox, so tool caches land there. The parent process's other variables (tokens, secrets) are not forwarded.

Errors: refused commands ("escalate privileges", "delete the filesystem root", ...) - set AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1 to lift that guard.`,
      inputSchema: z.object({
        command: z.string().min(1).max(20_000).describe('Shell line to execute'),
        workdir: z.enum(['sandbox', 'workspace']).default('sandbox').describe('Root that cwd is resolved against'),
        cwd: z.string().max(500).default('.').describe('Folder relative to the chosen root'),
        timeout_ms: z.number().int().min(500).max(300_000).optional().describe('Kill the process group after this long'),
        env: z.record(z.string().max(100), z.string().max(4000)).optional().describe('Extra environment variables'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const blocked = config.allowUnsafeCommands ? null : checkCommand(args.command)
      if (blocked) {
        return fail(
          `Refusing to run this command: it looks like it would ${blocked}.`,
          'Narrow it to paths inside the sandbox or workspace. AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1 disables this check.',
        )
      }

      try {
        const root = args.workdir === 'workspace' ? config.workspaceDir : config.sandboxDir
        const cwd = await resolveInsideReal(root, args.cwd)
        const info = await stat(cwd).catch(() => null)
        if (!info || !info.isDirectory()) {
          return fail(`No folder at "${args.cwd}" in the ${args.workdir}.`, `The ${args.workdir} root is ${root}.`)
        }
        await ensureDir(join(config.sandboxDir, '.tmp'))

        const timeoutMs = Math.min(args.timeout_ms ?? config.commandTimeoutMs, config.maxTimeoutMs)
        const outcome = await runCommand({
          command: args.command,
          cwd,
          shell: config.shell,
          timeoutMs,
          env: childEnv(config, args.env),
          bufferLimit: config.maxOutputChars * 4,
          signal: requestSignal(),
        })

        const stdout = capText(outcome.stdout, config.maxOutputChars)
        const stderr = capText(outcome.stderr, config.maxOutputChars)
        return okJson({
          command: args.command,
          cwd,
          exit_code: outcome.exitCode,
          timed_out: outcome.timedOut,
          cancelled: outcome.cancelled,
          duration_ms: outcome.durationMs,
          stdout: stdout.text,
          stderr: stderr.text,
          truncated: stdout.truncated || stderr.truncated,
          maxOutputChars: config.maxOutputChars,
          stdoutChars: outcome.stdout.length,
          stderrChars: outcome.stderr.length,
          ...(outcome.cancelled ? { hint: 'The client cancelled the call; the process group was stopped.' } : {}),
          ...(outcome.timedOut ? { hint: `Killed after ${timeoutMs} ms. Raise timeout_ms or run the step in the background.` } : {}),
        })
      } catch (error) {
        if (error instanceof PathError) return fail(error.message)
        return fail(describeError(error), `Check that the shell "${config.shell}" exists and is executable.`)
      }
    },
  )

  server.registerTool(
    'sandbox_info',
    {
      title: 'Inspect the sandbox',
      description: `Report where the sandbox and workspace live, what is currently in the sandbox, and the active limits.

Args: none.

Returns: JSON with the roots, the sandbox file tree, total size, shell, timeout, output cap and whether unsafe commands are allowed.
Use it when a path or a limit is unclear, or before writing large files.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        await ensureDir(config.sandboxDir)
        const entries = await walk(config.sandboxDir, { limit: 500, depth: 4 })
        const files = entries.filter((entry) => entry.type === 'file')
        const total = files.reduce((sum, entry) => sum + entry.size, 0)
        return okJson({
          sandbox: config.sandboxDir,
          workspace: config.workspaceDir,
          home: config.home,
          memory: config.memoryDir,
          skills: config.skillsDir,
          sandbox_files: files.slice(0, 100).map((entry) => ({ path: entry.path, size: entry.size })),
          sandbox_file_count: files.length,
          sandbox_total_size: formatBytes(total),
          shell: config.shell,
          command_timeout_ms: config.commandTimeoutMs,
          max_output_chars: config.maxOutputChars,
          unsafe_commands_allowed: config.allowUnsafeCommands,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'sandbox_reset',
    {
      title: 'Empty the sandbox',
      description: `Delete everything inside the sandbox folder. Memory, skills and the workspace are untouched.

Args:
  - confirm (boolean): must be true, as a guard against an accidental call.

Returns: JSON {"reset": true, "removed": number}.
This cannot be undone; copy anything worth keeping into the workspace first.`,
      inputSchema: z.object({
        confirm: z.boolean().describe('Must be true'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      if (!args.confirm) return fail('Pass confirm: true to empty the sandbox.')
      try {
        await ensureDir(config.sandboxDir)
        const entries = await walk(config.sandboxDir, { limit: 5000, depth: 2 })
        const topLevel = new Set(entries.map((entry) => entry.path.split('/')[0]))
        for (const name of topLevel) {
          await removeTree(await resolveInsideReal(config.sandboxDir, name))
        }
        await ensureDir(config.sandboxDir)
        return ok(JSON.stringify({ reset: true, removed: topLevel.size, sandbox: config.sandboxDir }, null, 2))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

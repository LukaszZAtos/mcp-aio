import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'
import { mcpAppsAttachedMeta } from '../mcp-apps/spec.js'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { ensureDir, removeTree, resolveInsideReal, walk } from '../lib/fsx.js'
import { checkCommand } from '../lib/guard.js'
import { redactText } from '../lib/redact.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { describeEgress, EgressProxy, type EgressPolicy } from '../sandbox/egress.js'
import { resolveTaskSecrets, runInContainer, runInDirectory } from '../sandbox/runner.js'
import type { OutcomeStore } from '../store/outcomes.js'
import type { SecretStore } from '../store/secrets.js'
import type { SandboxStore } from '../store/sandboxes.js'

export interface SandboxRunDeps {
  outcomes?: OutcomeStore
  secrets?: SecretStore
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  const chosen = Number.isFinite(value ?? NaN) ? (value as number) : fallback
  return Math.max(min, Math.min(Math.round(chosen), max))
}

export function registerSandboxTools(
  server: McpServer,
  config: Config,
  sandboxes?: SandboxStore,
  context?: AgentContext,
  deps?: SandboxRunDeps,
): void {
  server.registerTool(
    'sandbox_exec',
    {
      title: 'Execute a shell command in the sandbox or workspace',
      description:
        'Run a shell command with enforced time, memory, CPU and output limits. It has an egress policy (closed by default), per-run secrets and a scrubbed environment. The backend is configurable: `directory` runs a child process, `container` runs it in `docker run` with no host mount but the sandbox directory. A refusal or a limit breach comes back with a stable code (SANDBOX_BACKEND_UNAVAILABLE, SANDBOX_EGRESS_DENIED, SANDBOX_SECRET_MISSING, SANDBOX_TIMEOUT, SANDBOX_MEMORY_LIMIT, SANDBOX_CPU_LIMIT, SANDBOX_OUTPUT_LIMIT) and `isError: true`; every refusal and every run is written to the outcome ledger.',
      inputSchema: z.object({
        command: z.string().min(1).max(8000),
        cwd: z.string().max(400).optional().default('.'),
        scope: z.enum(['sandbox', 'workspace']).optional().default('sandbox'),
        timeoutMs: z.number().int().min(500).max(180_000).optional(),
        maxMemoryMb: z.number().int().min(32).max(4096).optional().describe('Memory cap for this run in MB'),
        maxCpuSeconds: z.number().int().min(1).max(600).optional().describe('CPU time cap for this run in seconds'),
        maxOutputBytes: z.number().int().min(512).max(200_000).optional().describe('Output cap for this run in bytes'),
        secrets: z
          .array(z.string().min(1).max(64))
          .max(10)
          .optional()
          .default([])
          .describe('SecretStore names injected as environment variables for this run only'),
        dryRun: z
          .boolean()
          .optional()
          .default(false)
          .describe('Show which irreversible action this command is and which consent it needs; run nothing.'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      const root = args.scope === 'workspace' ? config.workspaceDir : config.sandboxDir
      const limits = {
        timeoutMs: Math.min(args.timeoutMs ?? config.commandTimeoutMs, config.maxTimeoutMs),
        maxMemoryMb: clamp(args.maxMemoryMb, config.sandboxMaxMemoryMb, 32, 4096),
        maxCpuSeconds: clamp(args.maxCpuSeconds, config.sandboxMaxCpuSeconds, 1, 600),
        maxOutputBytes: clamp(args.maxOutputBytes, config.sandboxMaxOutputBytes, 512, 200_000),
      }
      const secretNames = (args.secrets ?? []).map((name) => name.trim()).filter(Boolean)
      const egress: EgressPolicy = {
        mode: config.sandboxEgressMode,
        hosts: config.sandboxEgressHosts,
      }
      const recordRefusal = async (code: string, message: string): Promise<void> => {
        await deps?.outcomes
          ?.record({
            source: 'sandbox',
            kind: 'sandbox_refused',
            outcome: 'failed',
            sessionId: context?.sessionId,
            agent: context?.agent,
            evidence: {
              code,
              backend: config.sandboxBackend,
              command: redactText(args.command),
              scope: args.scope,
              secretNames,
              egressMode: egress.mode,
              workPerformed: false,
              message,
            },
          })
          .catch(() => undefined)
      }
      try {
        if (!config.allowUnsafeCommands) {
          const blocked = checkCommand(args.command)
          if (blocked) {
            await recordRefusal('SANDBOX_COMMAND_BLOCKED', `Blocked a potentially dangerous command (${blocked}).`)
            return {
              isError: true,
              content: [
                {
                  type: 'text' as const,
                  text: `SANDBOX_COMMAND_BLOCKED: blocked a potentially dangerous command (${blocked}). Nothing was run.`,
                },
              ],
            }
          }
        }

        await ensureDir(root)
        const cwd = await resolveInsideReal(root, args.cwd)

        // Secrets are read for this run only. A name that does not exist is a
        // refusal: a run that silently lacked its credential would look green.
        let secretValues: Record<string, string> = {}
        if (secretNames.length > 0) {
          if (!deps?.secrets) {
            await recordRefusal('SANDBOX_SECRET_MISSING', 'The secret store is not connected.')
            return {
              isError: true,
              content: [
                {
                  type: 'text' as const,
                  text: 'SANDBOX_SECRET_MISSING: the secret store is not connected. Nothing was run.',
                },
              ],
            }
          }
          const resolved = await resolveTaskSecrets((name) => deps.secrets!.get(name), secretNames)
          if (resolved.missing.length > 0) {
            await recordRefusal('SANDBOX_SECRET_MISSING', `No secret in the SecretStore: ${resolved.missing.join(', ')}.`)
            return {
              isError: true,
              content: [
                {
                  type: 'text' as const,
                  text: `SANDBOX_SECRET_MISSING: missing secret in SecretStore: ${resolved.missing.join(', ')}. Nothing was run.`,
                },
              ],
            }
          }
          secretValues = resolved.values
        }

        let proxy: EgressProxy | null = null
        try {
          let proxyUrl: string | null = null
          if (egress.mode === 'allowlist') {
            proxy = await EgressProxy.start({
              hosts: egress.hosts,
              host: config.sandboxBackend === 'container' ? '0.0.0.0' : '127.0.0.1',
            })
            proxyUrl = proxy.url(config.sandboxBackend === 'container' ? 'host.docker.internal' : '127.0.0.1')
          }

          const runInput = {
            backend: config.sandboxBackend,
            command: args.command,
            cwd,
            rootDir: root,
            limits,
            secrets: secretValues,
            secretNames,
            egress,
            dockerBinary: config.dockerBin,
            dockerImage: config.sandboxImage,
            shell: config.shell,
            proxyUrl,
          }
          const result =
            config.sandboxBackend === 'container' ? await runInContainer(runInput) : await runInDirectory(runInput)
          const deniedHosts = [...new Set((proxy?.denied() ?? []).map((entry) => entry.host))]
          let errorCode = result.errorCode
          let errorMessage = result.errorMessage
          let ok = result.ok
          if (deniedHosts.length > 0) {
            errorCode = 'SANDBOX_EGRESS_DENIED'
            ok = false
            errorMessage = `Egress blocked for: ${deniedHosts.join(', ')}. Allowed: ${egress.hosts.join(', ') || '(none)'}.`
          } else if (
            !errorCode &&
            !ok &&
            egress.mode === 'closed' &&
            /(proxy|could not resolve|couldn'?t connect|could not connect|failed to connect|connection refused|network is unreachable|no route to host|temporary failure in name resolution|ECONNREFUSED|ENOTFOUND|EAI_AGAIN)/i.test(
              `${result.stdout}\n${result.stderr}`,
            )
          ) {
            // A closed network is a policy, so a failed connection carries its code.
            errorCode = 'SANDBOX_EGRESS_DENIED'
            errorMessage = 'Egress is closed: the network connection attempt was blocked.'
          }

          const scrubValues = Object.values(secretValues)
          const payload = {
            ok,
            backend: result.backend,
            errorCode: errorCode ?? null,
            error: errorMessage ?? null,
            limitHit: result.limitHit,
            exitCode: result.exitCode,
            signal: result.signal,
            timedOut: result.timedOut,
            durationMs: result.durationMs,
            truncated: result.truncated,
            stdoutTruncated: result.stdoutTruncated,
            stderrTruncated: result.stderrTruncated,
            outputCapBytes: limits.maxOutputBytes,
            stdoutBytes: Buffer.byteLength(result.stdout, 'utf8'),
            stderrBytes: Buffer.byteLength(result.stderr, 'utf8'),
            cwd,
            limits,
            egress: {
              mode: egress.mode,
              policy: describeEgress(egress),
              allowedHosts: egress.hosts,
              deniedHosts,
            },
            secrets: {
              names: secretNames,
              injected: Object.keys(secretValues).length,
            },
            stdout: redactText(result.stdout, scrubValues),
            stderr: redactText(result.stderr, scrubValues),
          }

          // A refusal means no work started: the backend is missing, so the run is
          // recorded as a refusal, not as a failed execution.
          const refused = errorCode === 'SANDBOX_BACKEND_UNAVAILABLE'
          await deps?.outcomes
            ?.record({
              source: 'sandbox',
              kind: refused ? 'sandbox_refused' : 'sandbox_run',
              outcome: ok ? 'success' : 'failed',
              sessionId: context?.sessionId,
              agent: context?.agent,
              evidence: {
                backend: result.backend,
                errorCode: errorCode ?? null,
                limitHit: result.limitHit,
                exitCode: result.exitCode,
                durationMs: result.durationMs,
                truncated: result.truncated,
                egressMode: egress.mode,
                deniedHosts,
                secretNames,
                workPerformed: !refused,
              },
            })
            .catch(() => undefined)

          return {
            isError: !ok,
            content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
          }
        } finally {
          await proxy?.stop().catch(() => undefined)
        }
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'sandbox_policy',
    {
      title: 'Show the sandbox backend, egress allowlist and limits',
      description:
        'Read the policy `sandbox_exec` obeys: backend (directory or container), container image, Docker availability, egress mode and allowlist hosts, and the default and maximum limits for time, memory, CPU and output. Secret values are never shown, only how they are injected per run.',
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const egress: EgressPolicy = {
          mode: config.sandboxEgressMode,
          hosts: config.sandboxEgressHosts,
        }
        const docker =
          config.sandboxBackend === 'container'
            ? await (
                await import('../sandbox/runner.js')
              )
                .containerAvailable(config.dockerBin)
                .catch(() => ({ available: false }))
            : null
        return okJson({
          backend: config.sandboxBackend,
          image: config.sandboxImage,
          docker,
          egress: {
            mode: egress.mode,
            policy: describeEgress(egress),
            allowedHosts: egress.hosts,
          },
          limits: {
            timeoutMs: {
              default: config.commandTimeoutMs,
              max: config.maxTimeoutMs,
            },
            maxMemoryMb: {
              default: config.sandboxMaxMemoryMb,
              min: 32,
              max: 4096,
            },
            maxCpuSeconds: {
              default: config.sandboxMaxCpuSeconds,
              min: 1,
              max: 600,
            },
            maxOutputBytes: {
              default: config.sandboxMaxOutputBytes,
              min: 512,
              max: 200_000,
            },
          },
          secrets: {
            source: 'SecretStore',
            scope: 'per run (environment variable of one execution only)',
            inReply: 'names only, values redacted',
            inLedger: 'names only',
          },
          irreversibleAction: 'sandbox_exec (guard D3: consent and dry run)',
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
      outputSchema: outputSchemaFor('sandbox_info'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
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
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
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
      _meta: mcpAppsAttachedMeta('sandbox_list'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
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
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        if (args.sandboxId === 'sbx-default-strict') {
          const reset = await sandboxes.resetSandbox(args.sandboxId)
          return okJson({
            destroyed: false,
            resetDefault: true,
            sandbox: reset,
          })
        }
        const destroyed = await sandboxes.destroySandbox(args.sandboxId)
        return okJson({ destroyed, sandboxId: args.sandboxId })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

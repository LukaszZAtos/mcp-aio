import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { ProcessManager, ProcessRecord } from '../proc/manager.js'

function shape(record: ProcessRecord): Record<string, unknown> {
  const running = record.state === 'running'
  return {
    id: record.id,
    name: record.name,
    command: record.command,
    argv: record.argv,
    cwd: record.cwd,
    pid: record.pid,
    state: record.state,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    durationMs: record.durationMs,
    uptimeMs: running ? record.durationMs : null,
    exitCode: record.exitCode,
    signal: record.signal,
    ...(record.error ? { error: record.error } : {}),
  }
}

export function registerProcessTools(server: McpServer, processes: ProcessManager, config: Config): void {
  const limits = processes.limits
  server.registerTool(
    'proc_start',
    {
      title: 'Start a long-running process',
      description: `Start a program in the background and keep it alive after this call returns: a dev server, a watch build, a database. Read its output with proc_logs, watch it with proc_list, stop it with proc_stop.

Args:
  - argv (string[]): the program and its arguments, executed directly - there is no shell, so "npm run dev" is ["npm", "run", "dev"] and no quoting or globbing is applied.
  - cwd (string): folder inside the workspace to run in, default ".". Processes never run outside ${config.workspaceDir}.
  - name (string): label for proc_list, default the program's file name.

Returns: JSON {id, name, command, argv, cwd, pid, state, startedAt, durationMs, uptimeMs, exitCode, signal}.
The id is stable for the life of this server process and is what proc_logs and proc_stop take.

Limits: at most ${config.maxProcesses} running at once (AGENT_ENV_MAX_PROCESSES), ${config.processLogChars} characters of stdout+stderr kept per process (AGENT_ENV_PROCESS_LOG_CHARS). A process is stopped when the server shuts down, because the registry lives in this process.

Errors: an empty argv; the program not on PATH; a folder outside the workspace; the parallel limit reached (names the running ids).`,
      inputSchema: z.object({
        argv: z.array(z.string().min(1).max(2_000)).min(1).max(50).describe('Program and arguments, no shell'),
        cwd: z.string().max(500).default('.').describe('Folder inside the workspace'),
        name: z.string().max(80).optional().describe('Label for proc_list'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const record = await processes.start({
          argv: args.argv,
          cwd: args.cwd,
          ...(args.name ? { name: args.name } : {}),
        })
        return okJson({ ...shape(record), hint: 'proc_logs {id} reads its output; proc_stop {id} ends it.' })
      } catch (error) {
        return fail(describeError(error), 'Start a program the machine has, inside the workspace, with argv instead of a shell line.')
      }
    },
  )

  server.registerTool(
    'proc_list',
    {
      title: 'List the running processes',
      description: `Every process this server started, oldest first, with its state, pid, uptime or total duration, and exit code.

Args: none.

Returns: JSON {count, running, processes: [{id, name, command, argv, cwd, pid, state, startedAt, endedAt, durationMs, uptimeMs, exitCode, signal, error?}], limits: {max_processes, log_chars, retained_records}}.
"state" is "running", "exited" (the program finished on its own) or "killed" (proc_stop or shutdown ended it). An ended record keeps its logs until ${limits.retainedRecords} newer ended records push it out.

Use it after a while to check a dev server is still up, and after proc_stop to see the exit code.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const all = processes.list()
        return okJson({
          count: all.length,
          running: all.filter((record) => record.state === 'running').length,
          processes: all.map(shape),
          limits: {
            max_processes: processes.limits.maxProcesses,
            log_chars: processes.limits.logChars,
            retained_records: processes.limits.retainedRecords,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'proc_logs',
    {
      title: 'Read a process log incrementally',
      description: `The stdout and stderr a process produced since an offset, so repeated calls append instead of repeating.

Args:
  - id (string): the id from proc_start, or any prefix that matches exactly one.
  - offset (number): where to start reading, default 0. Pass the "nextOffset" of the previous result to read only what is new.
  - limit_chars (number): most characters to return in this call, 100-200000, default ${Math.min(config.maxOutputChars, 20_000)}.

Returns: JSON {id, name, state, command, offset, nextOffset, stdout, stderr, dropped, truncated, totalChars, retainedChars, hint?}.
"offset" and "nextOffset" count characters across both streams in arrival order, so one cursor covers stdout and stderr. "dropped" is what the ring had already discarded before "offset" - the output is gone, not hidden. "truncated: true" means more text is waiting at nextOffset: call again to continue.

Logs stay readable after the process ends, until ${limits.retainedRecords} newer ended records push the record out.

Errors: an unknown id (lists the ids that exist), an ambiguous prefix.`,
      inputSchema: z.object({
        id: z.string().min(1).max(120).describe('Process id or unique prefix'),
        offset: z.number().int().min(0).default(0).describe('Start offset; pass the previous nextOffset'),
        limit_chars: z.number().int().min(100).max(200_000).optional().describe('Characters to return in this call'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = processes.get(args.id)
        const appliedLimit = args.limit_chars ?? Math.min(config.maxOutputChars, 20_000)
        const delta = processes.read(args.id, args.offset, appliedLimit)
        const hints: string[] = []
        if (delta.dropped > 0) hints.push(`${delta.dropped} characters were dropped by the ring buffer before offset ${delta.offset} (ring cap ${processes.limits.logChars} chars).`)
        if (delta.truncated) hints.push(`More output is waiting: call again with offset ${delta.nextOffset}. This call is capped at ${delta.capChars} of ${delta.totalChars} total chars.`)
        if (!delta.truncated && delta.stdout.length === 0 && delta.stderr.length === 0) {
          hints.push(
            record.state === 'running'
              ? 'Nothing new yet; call again after the process writes something.'
              : 'The process has ended and there is nothing after this offset.',
          )
        }
        return okJson({
          id: record.id,
          name: record.name,
          state: record.state,
          command: record.command,
          offset: delta.offset,
          nextOffset: delta.nextOffset,
          stdout: delta.stdout,
          stderr: delta.stderr,
          dropped: delta.dropped,
          truncated: delta.truncated,
          totalChars: delta.totalChars,
          retainedChars: delta.retainedChars,
          capChars: delta.capChars,
          realTotalChars: delta.totalChars,
          returnedChars: delta.stdout.length + delta.stderr.length,
          ...(hints.length > 0 ? { hint: hints.join(' ') } : {}),
        })
      } catch (error) {
        return fail(describeError(error), 'proc_list lists the ids this server still knows.')
      }
    },
  )

  server.registerTool(
    'proc_stop',
    {
      title: 'Stop a process',
      description: `End a process this server started: SIGTERM to its whole process group, then SIGKILL if it is still alive after 3 seconds. Idempotent - stopping a process that already ended returns its final record with already_stopped: true.

Args:
  - id (string): the id from proc_start, or any prefix that matches exactly one.

Returns: JSON {stopped: true, already_stopped, signal, process: {id, name, state, exitCode, signal, durationMs, ...}}.
"state" is "killed" when this call (or shutdown) ended it and "exited" when the program had already finished. Its logs stay readable with proc_logs.

Errors: an unknown id (lists the ids that exist), an ambiguous prefix.`,
      inputSchema: z.object({
        id: z.string().min(1).max(120).describe('Process id or unique prefix'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await processes.stop(args.id)
        return okJson({
          stopped: true,
          already_stopped: result.alreadyStopped,
          signal: result.signal,
          process: shape(result.record),
          ...(result.alreadyStopped ? { hint: 'It had already ended; its logs are still readable with proc_logs.' } : {}),
        })
      } catch (error) {
        return fail(describeError(error), 'proc_list lists the ids this server still knows.')
      }
    },
  )
}

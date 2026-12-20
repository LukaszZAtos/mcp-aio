import type { McpServer } from '@modelcontextprotocol/server'
import { stat } from 'node:fs/promises'
import { z } from 'zod'

import type { Config } from '../config.js'
import { hostEnv, runExecutable } from '../lib/cmdline.js'
import { PathError, resolveInsideReal } from '../lib/fsx.js'
import { validateGitArgv } from '../lib/git-remote.js'
import { redactText } from '../lib/redact.js'
import { capText, describeError, fail, okJson, type ToolResult } from '../lib/result.js'

/**
 * Read-only git over the workspace. Every call is argv, never a shell line, and
 * the four tools here can observe a repository but not rewrite it: commit,
 * reset, checkout and push stay in `sandbox_exec`, where the command is visible
 * in the trace and behind the destructive-command guard.
 */
const GIT_TIMEOUT_MS = 20_000
const FIELD = '\u001f'
const RECORD = '\u001e'

interface GitResult {
  code: number | null
  stdout: string
  stderr: string
  missing: boolean
  timedOut: boolean
}

export async function runGit(cwd: string, args: string[], timeoutMs = GIT_TIMEOUT_MS): Promise<GitResult> {
  validateGitArgv(args)
  const result = await runExecutable(['git', '--no-pager', ...args], {
    cwd,
    // R367: safe git env, no shell, no prompt and no credential helper.
    env: {
      ...hostEnv(),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: process.platform === 'win32' ? 'NUL' : '/bin/true',
      GIT_ALLOW_PROTOCOL: 'https:ssh',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_PAGER: 'cat',
      LC_ALL: 'C',
    },
    timeoutMs,
    outputCap: 2_000_000,
  })
  return {
    code: result.code,
    stdout: result.stdout,
    stderr: redactText(result.stderr),
    missing: result.spawnError === 'not found',
    timedOut: result.timedOut,
  }
}

/** The workspace folder a call asked for, or the failure to return instead. */
export async function resolveDir(config: Config, path: string): Promise<{ dir: string } | { error: ToolResult }> {
  try {
    const dir = await resolveInsideReal(config.workspaceDir, path)
    const info = await stat(dir).catch(() => null)
    if (!info || !info.isDirectory()) {
      return { error: fail(`No folder at "${path}" in the workspace.`, `The workspace root is ${config.workspaceDir}.`) }
    }
    return { dir }
  } catch (error) {
    if (error instanceof PathError) return { error: fail(error.message) }
    return { error: fail(describeError(error)) }
  }
}

/** Fails early with the fix, instead of letting every call report a raw git error. */
export async function requireRepository(dir: string): Promise<{ root: string } | { error: ToolResult }> {
  const result = await runGit(dir, ['rev-parse', '--show-toplevel'])
  if (result.missing) {
    return {
      error: fail(
        'The git executable is not on PATH, so the git_* tools cannot run.',
        'Install git (https://git-scm.com/downloads) or use sandbox_exec with whatever version control this machine has.',
      ),
    }
  }
  if (result.timedOut) return { error: fail(`git did not answer within ${GIT_TIMEOUT_MS} ms.`) }
  if (result.code !== 0) {
    return {
      error: fail(
        `"${dir}" is not inside a git repository.`,
        `Point AGENT_ENV_WORKSPACE_DIR at a checkout, or run "git init" there with sandbox_exec. git said: ${result.stderr.trim() || 'not a git repository'}`,
      ),
    }
  }
  return { root: result.stdout.trim() }
}

function lines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => line.trim().length > 0)
}

function parsePorcelain(text: string): {
  staged: Array<{ status: string; path: string }>
  unstaged: Array<{ status: string; path: string }>
  untracked: string[]
  conflicts: string[]
} {
  const staged: Array<{ status: string; path: string }> = []
  const unstaged: Array<{ status: string; path: string }> = []
  const untracked: string[] = []
  const conflicts: string[] = []
  for (const line of lines(text)) {
    if (line.startsWith('??')) {
      untracked.push(line.slice(3))
      continue
    }
    if (line.startsWith('!!')) continue
    const index = line[0] ?? ' '
    const worktree = line[1] ?? ' '
    const path = line.slice(3)
    // U in either column, or both sides added or deleted: an unmerged path.
    if (index === 'U' || worktree === 'U' || `${index}${worktree}` === 'AA' || `${index}${worktree}` === 'DD') {
      conflicts.push(path)
      continue
    }
    if (index !== ' ') staged.push({ status: index, path })
    if (worktree !== ' ') unstaged.push({ status: worktree, path })
  }
  return { staged, unstaged, untracked, conflicts }
}

export function registerGitTools(server: McpServer, config: Config): void {
  server.registerTool(
    'git_status',
    {
      title: 'Read the working tree',
      description: `What changed and where the branch stands: the current branch, its upstream, commits ahead and behind, and every staged, unstaged, untracked and conflicted path.

Args:
  - cwd (string): folder inside the workspace to read from, default ".". The repository is found upwards from it.

Returns: JSON {root, branch, upstream, ahead, behind, clean, counts: {staged, unstaged, untracked, conflicts}, staged: [{status, path}], unstaged: [{status, path}], untracked: [path], conflicts: [path], hint}.
"status" is the porcelain column: "M" modified, "A" added, "D" deleted, "R" renamed.

Errors: no git executable (says where to install it); not a repository (names the folder and the fix); a path outside the workspace.`,
      inputSchema: z.object({
        cwd: z.string().max(500).default('.').describe('Folder inside the workspace'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const resolved = await resolveDir(config, args.cwd)
        if ('error' in resolved) return resolved.error
        const repository = await requireRepository(resolved.dir)
        if ('error' in repository) return repository.error

        const [status, branch, upstream] = await Promise.all([
          runGit(resolved.dir, ['status', '--porcelain', '--untracked-files=all']),
          runGit(resolved.dir, ['rev-parse', '--abbrev-ref', 'HEAD']),
          runGit(resolved.dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']),
        ])
        if (status.timedOut) return fail(`git status did not answer within ${GIT_TIMEOUT_MS} ms.`)
        if (status.code !== 0) return fail(`git status failed.`, status.stderr.trim() || undefined)

        const parsed = parsePorcelain(status.stdout)
        const branchName = branch.code === 0 ? branch.stdout.trim() : '(detached or unborn)'
        const upstreamName = upstream.code === 0 ? upstream.stdout.trim() : null

        let ahead: number | null = null
        let behind: number | null = null
        if (upstreamName) {
          const counts = await runGit(resolved.dir, ['rev-list', '--left-right', '--count', `${upstreamName}...HEAD`], 10_000)
          if (counts.code === 0) {
            const [left, right] = counts.stdout.trim().split(/\s+/).map((value) => Number.parseInt(value, 10))
            if (Number.isFinite(right)) ahead = right ?? null
            if (Number.isFinite(left)) behind = left ?? null
          }
        }

        const clean =
          parsed.staged.length === 0 &&
          parsed.unstaged.length === 0 &&
          parsed.untracked.length === 0 &&
          parsed.conflicts.length === 0
        const hint = clean
          ? 'The tree is clean. git_log reads history; git_branch lists the branches around it.'
          : parsed.conflicts.length > 0
            ? 'Resolve the conflicts before anything else; git_diff shows the markers.'
            : 'git_diff shows what changed, git_diff with staged: true shows what is staged.'

        return okJson({
          root: repository.root,
          branch: branchName,
          upstream: upstreamName,
          ahead,
          behind,
          clean,
          counts: {
            staged: parsed.staged.length,
            unstaged: parsed.unstaged.length,
            untracked: parsed.untracked.length,
            conflicts: parsed.conflicts.length,
          },
          staged: parsed.staged,
          unstaged: parsed.unstaged,
          untracked: parsed.untracked,
          conflicts: parsed.conflicts,
          hint,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'git_diff',
    {
      title: 'Read the changes as a diff',
      description: `The unified diff of the working tree, or of the index when staged is true. Cheaper and more precise than running git diff through a shell: the output is capped and the arguments are validated.

Args:
  - cwd (string): folder inside the workspace, default ".".
  - path (string): limit the diff to this file or folder, relative to cwd.
  - staged (boolean): diff the index against HEAD instead of the working tree, default false.
  - stat (boolean): return the "a/file | 12 +-" summary instead of the patch, default false.
  - context (number): lines of context, 0-20, default 3.

Returns: JSON {diff, files, additions, deletions, truncated, empty, hint}.
files, additions and deletions come from git's own numstat, so a capped diff still reports the full size.

Errors: no git executable, not a repository, a path outside the workspace, a path that git does not know (git's message is passed through).`,
      inputSchema: z.object({
        cwd: z.string().max(500).default('.').describe('Folder inside the workspace'),
        path: z.string().max(500).optional().describe('File or folder, relative to cwd'),
        staged: z.boolean().default(false).describe('Diff the index, not the working tree'),
        stat: z.boolean().default(false).describe('Summary instead of the patch'),
        context: z.number().int().min(0).max(20).default(3).describe('Lines of context'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const resolved = await resolveDir(config, args.cwd)
        if ('error' in resolved) return resolved.error
        const repository = await requireRepository(resolved.dir)
        if ('error' in repository) return repository.error

        let scope: string | undefined
        if (args.path) {
          try {
            scope = await resolveInsideReal(resolved.dir, args.path)
          } catch (error) {
            if (error instanceof PathError) return fail(error.message)
            throw error
          }
        }

        const base = ['diff', `--unified=${args.context}`]
        if (args.staged) base.push('--staged')
        const range = scope ? ['--', scope] : []

        const numstat = await runGit(resolved.dir, [...base, '--numstat', ...range])
        const patch = args.stat ? null : await runGit(resolved.dir, [...base, ...range])
        const summary = args.stat ? await runGit(resolved.dir, [...base, '--stat', ...range]) : null

        if (numstat.timedOut || (patch && patch.timedOut)) return fail(`git diff did not answer within ${GIT_TIMEOUT_MS} ms.`)
        if (numstat.code !== 0) return fail('git diff failed.', numstat.stderr.trim() || undefined)
        if (patch && patch.code !== 0) return fail('git diff failed.', patch.stderr.trim() || undefined)

        let files = 0
        let additions = 0
        let deletions = 0
        for (const line of lines(numstat.stdout)) {
          const [added, removed, file] = line.split('\t')
          if (!file) continue
          files += 1
          // "-" is a binary file: it counts as a file with no line numbers.
          if (added !== '-') additions += Number.parseInt(added ?? '0', 10) || 0
          if (removed !== '-') deletions += Number.parseInt(removed ?? '0', 10) || 0
        }

        const text = args.stat ? (summary?.stdout ?? '') : (patch?.stdout ?? '')
        const capped = capText(text, config.maxOutputChars)
        const diff = capped.text
        const empty = diff.trim().length === 0
        return okJson({
          diff: args.stat && empty && files === 0 ? '' : diff,
          files,
          additions,
          deletions,
          truncated: capped.truncated,
          empty,
          ...(empty
            ? {
                hint: args.staged
                  ? 'Nothing is staged. git_diff without staged: true shows the working tree.'
                  : 'No unstaged changes. Pass staged: true to read what is staged, or check git_status.',
              }
            : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'git_log',
    {
      title: 'Read the commit history',
      description: `The newest commits, one record each, with the full and short hash, author, ISO date and subject. Optionally for one path.

Args:
  - cwd (string): folder inside the workspace, default ".".
  - limit (number): 1-200 commits, default 20.
  - path (string): only commits that touched this file or folder, relative to cwd.
  - since (string): a date or a git date expression, e.g. "2 weeks ago" or "2026-01-01".

Returns: JSON {commits: [{hash, short, author, date, subject}], count, hint}.
A shallow clone stops at its boundary; that is git's answer, not an error.

Errors: no git executable, not a repository, a path outside the workspace, an unparsable --since (git's message is passed through).`,
      inputSchema: z.object({
        cwd: z.string().max(500).default('.').describe('Folder inside the workspace'),
        limit: z.number().int().min(1).max(200).default(20).describe('How many commits'),
        path: z.string().max(500).optional().describe('File or folder, relative to cwd'),
        since: z.string().max(120).optional().describe('Date or git date expression'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const resolved = await resolveDir(config, args.cwd)
        if ('error' in resolved) return resolved.error
        const repository = await requireRepository(resolved.dir)
        if ('error' in repository) return repository.error

        let scope: string | undefined
        if (args.path) {
          try {
            scope = await resolveInsideReal(resolved.dir, args.path)
          } catch (error) {
            if (error instanceof PathError) return fail(error.message)
            throw error
          }
        }

        const format = ['--pretty=format:%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1e', '--date=iso-strict', `--max-count=${args.limit}`]
        const since = args.since ? [`--since=${args.since}`] : []
        const result = await runGit(resolved.dir, ['log', '--no-color', ...format, ...since, ...(scope ? ['--', scope] : [])])
        if (result.timedOut) return fail(`git log did not answer within ${GIT_TIMEOUT_MS} ms.`)
        if (result.missing) return fail('The git executable is not on PATH, so git_log cannot run.')
        if (result.code !== 0) return fail('git log failed.', result.stderr.trim() || undefined)

        const commits = result.stdout
          .split(RECORD)
          .map((record) => record.replace(/^\r?\n/, ''))
          .filter((record) => record.trim().length > 0)
          .map((record) => {
            const [hash, short, author, date, subject] = record.split(FIELD)
            return { hash: hash ?? '', short: short ?? '', author: author ?? '', date: date ?? '', subject: subject ?? '' }
          })

        const capped = capText(JSON.stringify(commits), config.maxOutputChars)
        return okJson({
          commits: capped.truncated ? commits.slice(0, Math.max(1, Math.floor(commits.length / 2))) : commits,
          count: commits.length,
          truncated: capped.truncated,
          ...(commits.length === 0
            ? { hint: 'No commits matched. An unborn branch has no history yet; drop since or path to widen the search.' }
            : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'git_branch',
    {
      title: 'List the branches',
      description: `Local and remote branches, the current one marked, with each branch's upstream and last commit date. Answers "what else is here" without a checkout.

Args:
  - cwd (string): folder inside the workspace, default ".".
  - remote (boolean): include remote-tracking branches, default true.

Returns: JSON {current, local: [{name, current, upstream, updatedAt, subject}], remote: [{name, updatedAt, subject}], hint}.
The list is git's own, so it respects the repository's configuration and any worktree it belongs to.

Errors: no git executable, not a repository, a path outside the workspace.`,
      inputSchema: z.object({
        cwd: z.string().max(500).default('.').describe('Folder inside the workspace'),
        remote: z.boolean().default(true).describe('Include remote-tracking branches'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const resolved = await resolveDir(config, args.cwd)
        if ('error' in resolved) return resolved.error
        const repository = await requireRepository(resolved.dir)
        if ('error' in repository) return repository.error

        // `git branch --format` does not expand `%x1f`; the literal separator is
        // passed through untouched, which is what the parser splits on.
        const local = `--format=%(refname:short)${FIELD}%(HEAD)${FIELD}%(upstream:short)${FIELD}%(committerdate:iso-strict)${FIELD}%(contents:subject)`
        const remoteFormat = `--format=%(refname:short)${FIELD}%(committerdate:iso-strict)${FIELD}%(contents:subject)`
        const [localBranches, remoteBranches] = await Promise.all([
          runGit(resolved.dir, ['branch', '--no-color', local]),
          args.remote ? runGit(resolved.dir, ['branch', '--no-color', '--remotes', remoteFormat]) : null,
        ])
        if (localBranches.timedOut || remoteBranches?.timedOut) return fail(`git branch did not answer within ${GIT_TIMEOUT_MS} ms.`)
        if (localBranches.code !== 0) return fail('git branch failed.', localBranches.stderr.trim() || undefined)

        let current: string | null = null
        const locals = lines(localBranches.stdout).map((line) => {
          const [name, head, upstream, updatedAt, subject] = line.split(FIELD)
          const isCurrent = head === '*'
          if (isCurrent) current = name ?? null
          return {
            name: name ?? '',
            current: isCurrent,
            upstream: upstream ?? '',
            updatedAt: updatedAt ?? '',
            subject: subject ?? '',
          }
        })

        const remotes =
          remoteBranches && remoteBranches.code === 0
            ? lines(remoteBranches.stdout).map((line) => {
                const [name, updatedAt, subject] = line.split(FIELD)
                return { name: name ?? '', updatedAt: updatedAt ?? '', subject: subject ?? '' }
              })
            : []

        return okJson({
          current,
          local: locals,
          remote: remotes,
          ...(locals.length === 0 && remotes.length === 0
            ? { hint: 'No branch yet: an unborn branch appears after the first commit.' }
            : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

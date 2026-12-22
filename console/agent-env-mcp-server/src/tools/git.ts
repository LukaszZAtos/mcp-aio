import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { GitService } from '../git/service.js'
import { describeError, fail, okJson, withResultLimit } from '../lib/result.js'

export function registerGitTools(
  server: McpServer,
  git: GitService,
  context: { sessionId: string; agent: string },
): void {
  server.registerTool(
    'git_status',
    {
      title: 'Inspect Git repository status',
      description:
        'Return Git status plus repoConfigRisk, a read-only report of risky Git config keys; it reports only and does not fix or run them.',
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
        return okJson(await git.status())
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'git_diff',
    {
      title: 'Inspect Git diff for workspace or file',
      description:
        'Return unified diff for unstaged or staged changes in the workspace repository, optionally scoped to a relative file path.',
      inputSchema: z.object({
        path: z.string().max(400).optional().describe('Optional relative path inside workspace'),
        staged: z.boolean().default(false).describe('Inspect staged (--cached) changes instead of unstaged'),
        maxChars: z.number().int().min(500).max(50_000).default(16_000).describe('Maximum diff characters to return'),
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
        return withResultLimit(
          okJson(
            await git.diff({
              path: args.path,
              staged: args.staged,
              maxChars: args.maxChars,
              fullDiff: true,
            }),
          ),
          args.maxChars,
        )
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'git_log',
    {
      title: 'List recent Git commits',
      description: 'Return recent commits (hash, author, date, subject) from the workspace Git repository.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).default(20).describe('Number of commits to return'),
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
        return okJson(await git.log(args.limit))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'git_branch',
    {
      title: 'List or manage Git branches',
      description:
        'List local Git branches (action="list") or create, checkout, or delete a branch. Mutating actions require Approval Gate consent.',
      inputSchema: z.object({
        action: z.enum(['list', 'create', 'checkout', 'delete']).default('list').describe('Branch operation'),
        name: z.string().min(1).max(80).optional().describe('Target branch name (required for create/checkout/delete)'),
        from: z.string().min(1).max(80).optional().describe('Optional base branch/ref when creating a new branch'),
        force: z.boolean().default(false).describe('Force delete (-D) when action="delete"'),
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
        if (args.action === 'list') {
          return okJson(await git.listBranches())
        }
        if (!args.name?.trim()) {
          return fail('The "name" parameter is required for the create/checkout/delete operations.')
        }
        return okJson(
          await git.branchMutation({
            action: args.action,
            name: args.name,
            from: args.from,
            force: args.force,
          }),
        )
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'git_commit',
    {
      title: 'Stage files and create a Git commit',
      description:
        'Stage selected workspace files (or all changes) and create a Git commit. Protected by the Approval Gate.',
      inputSchema: z.object({
        message: z.string().min(1).max(500).describe('Commit message'),
        files: z.array(z.string().min(1).max(400)).max(100).optional().describe('Specific relative paths to stage'),
        stageAll: z.boolean().default(false).describe('Stage all modified and untracked files (git add -A)'),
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
        return okJson(
          await git.commit({
            message: args.message,
            files: args.files,
            stageAll: args.stageAll,
            authorName: context.agent,
          }),
        )
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { PullRequestError, type PullRequestService } from '../git/pull-request.js'
import { describeError, fail, failCode, okJson } from '../lib/result.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'

/**
 * Roadmap A5: four tools that take a branch to a pull request without leaving
 * MCP. Nothing here opens a pull request from a protected branch, forces a push,
 * tags a release or merges.
 */
function refusal(error: unknown) {
  if (error instanceof PullRequestError) {
    return failCode(error.code, error.message, error.hint)
  }
  return fail(describeError(error))
}

export function registerPullRequestTools(server: McpServer, pullRequests: PullRequestService): void {
  server.registerTool(
    'pr_prepare',
    {
      title: 'Prepare a pull request from the current branch',
      description:
        'Read the current branch against its base: changed files with line counts, the commits, a proposed title and body built from the diff, the files that must not be committed (secrets, credentials, big binaries) and the local gates. Writes nothing, commits nothing and pushes nothing.',
      inputSchema: z.object({
        base: z.string().min(1).max(120).optional().describe('Base branch or ref to compare against (default: origin/main, else main)'),
        runGates: z
          .boolean()
          .default(false)
          .describe('Run the fast declared gates (typecheck, lint) and report their exit codes'),
        maxFiles: z.number().int().min(1).max(500).default(200).describe('Maximum number of changed files to list'),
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
        return okJson(await pullRequests.prepare(args))
      } catch (error) {
        return refusal(error)
      }
    },
  )

  server.registerTool(
    'pr_create',
    {
      title: 'Commit, push the branch and open a pull request',
      description:
        'Stage the change, create one commit, push the current branch and open a pull request through the GitHub API. Needs confirm: true and a title. Refuses to run on main, master or nightly, never force-pushes, never tags and never merges. Without GITHUB_TOKEN (or GH_TOKEN) it answers with one readable error.',
      inputSchema: z.object({
        title: z.string().min(1).max(200).describe('Pull request title'),
        body: z.string().max(60_000).optional().describe('Pull request body (default: the proposal from pr_prepare)'),
        base: z.string().min(1).max(120).default('main').describe('Branch the pull request targets'),
        // Optional in the schema on purpose: a missing flag must reach the service
        // and come back as CONFIRM_REQUIRED with a hint, not a generic schema error.
        confirm: z.boolean().optional().describe('Must be true: this tool commits and pushes'),
        draft: z.boolean().default(false).describe('Open the pull request as a draft'),
        files: z.array(z.string().min(1).max(400)).max(200).optional().describe('Specific paths to stage (default: tracked changes)'),
        commitMessage: z.string().min(1).max(500).optional().describe('Commit message (default: the pull request title)'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        return okJson(await pullRequests.create(args))
      } catch (error) {
        return refusal(error)
      }
    },
  )

  server.registerTool(
    'pr_status',
    {
      title: 'Inspect a pull request: state, reviews, conflicts',
      description:
        'Return the state of one pull request (open, closed, merged), the approval and changes-requested counts, whether git reports a conflict, the last commit and the link. Finds the pull request by branch when no number is given.',
      inputSchema: z.object({
        number: z.number().int().min(1).optional().describe('Pull request number'),
        branch: z.string().min(1).max(200).optional().describe('Head branch (default: the current branch)'),
        detail: detailField,
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const result = await pullRequests.status(args)
        const detail = resolveDetail(args.detail)
        if (detail === 'full') return okJson({ ...result, detail })
        return okJson({
          id: result.number,
          number: result.number,
          title: result.title,
          state: result.state,
          merged: result.merged,
          draft: result.draft,
          url: result.url,
          branch: result.head.branch,
          detail,
        })
      } catch (error) {
        return refusal(error)
      }
    },
  )

  server.registerTool(
    'pr_checks',
    {
      title: 'Inspect pull request checks: green or red',
      description:
        'Return every check run and commit status of the pull request head: name, status, conclusion and link, plus one summary that says whether everything is green and which checks are red.',
      inputSchema: z.object({
        number: z.number().int().min(1).optional().describe('Pull request number'),
        branch: z.string().min(1).max(200).optional().describe('Head branch (default: the current branch)'),
        detail: detailField,
        cursor: cursorField,
        limit: limitField,
        offset: offsetField,
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 50, maxLimit: 500 },
        )
        if (pageArgs.error) return pageArgs.error
        const detail = resolveDetail(args.detail)
        const result = await pullRequests.checks(args)
        const page = paginateItems(result.checks, pageArgs.window)
        const checks =
          detail === 'full'
            ? page.items
            : page.items.map((check) => ({ id: check.name, name: check.name, status: check.status, conclusion: check.conclusion }))
        return okJson({
          number: result.number,
          headSha: result.headSha,
          total: result.total,
          green: result.green,
          failing: result.failing,
          pending: result.pending,
          summary: result.summary,
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          checks,
        })
      } catch (error) {
        return refusal(error)
      }
    },
  )
}

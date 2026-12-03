import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { CloudflarePages } from '../pages/cloudflare.js'
import { describeError, fail, okJson } from '../lib/result.js'

export function registerPagesTools(server: McpServer, pages: CloudflarePages): void {
  server.registerTool(
    'pages_deploy',
    {
      title: 'Publish a static site to Cloudflare Pages',
      description: `Upload a built static site to Cloudflare Pages and return the URL that serves it. This is the public host: the page answers on \`https://<project>.pages.dev\` for anyone, without this machine staying on. Use app_deploy when the thing needs a container; use pages_deploy for HTML, CSS, JS and other static files.

Args:
  - directory (string): folder in the workspace that holds the built site, e.g. "dist" or "build". An index.html at its root is what \`/\` serves.
  - project (string): Pages project name, lowercase letters, digits and dashes, up to 58 characters. Default: the folder name, normalized.
  - branch (string): the branch this deployment belongs to, default "main". A project's production branch is set when it is created, and a deploy on any other branch becomes a preview deployment.
  - commit_message (string): a label for the deployment. Cloudflare stores at most 384 bytes; longer text is truncated there.
  - wait_ms (number): 0-120000, how long to wait for Cloudflare to report the deployment stage. Default 15000.

Returns: JSON {project, url, deployment_url, deployment_id, alias, environment, branch, project_created, files, uploaded, cached, bytes, skipped, stage, stage_status, warning}.
url is the project's stable address; deployment_url is the address of this one deployment; alias is Cloudflare's own pages.dev alias for it when one was reported; environment is "production" or "preview".
uploaded counts distinct file contents sent and cached counts the distinct contents Cloudflare already had (identical files go up once); files counts paths. stage is the deployment stage Cloudflare names (usually "deploy") and stage_status is its state ("success", "failure", "active", …).

What is sent: every regular file under directory, as Cloudflare's Direct Upload expects — a JSON asset batch carrying each file's base64 bytes and content type, a check of which keys the cache already has, a manifest of path to key, then the deployment. Symlinks, node_modules/, .git/ and .wrangler/, functions/ and .DS_Store are skipped and listed in skipped. _headers and _redirects at the folder root are sent as Cloudflare's configuration fields, not as assets; _routes.json is ignored because Cloudflare only applies it together with a Pages Function bundle. A _worker.js (Pages Functions) is refused: this tool publishes static files and does not bundle a worker.

Credentials: AGENT_ENV_CLOUDFLARE_TOKEN and AGENT_ENV_CLOUDFLARE_ACCOUNT_ID, or the encrypted secrets "cloudflare-api-token" and "cloudflare-account-id" (secret_set). The token needs the "Cloudflare Pages: Edit" permission. Neither value is ever returned, logged or traced.

Errors: a missing token or account id; a folder outside the workspace, missing or empty; more files than AGENT_ENV_PAGES_MAX_FILES (default 2000); a file over 25 MiB; a \`_worker.js\`; a project connected to a Git repository (Cloudflare refuses direct uploads there); any non-2xx answer from Cloudflare, with its error code and message.`,
      inputSchema: z.object({
        directory: z.string().min(1).max(500).describe('Folder in the workspace holding the built site'),
        project: z.string().min(1).max(80).optional().describe('Pages project name; defaults to the folder name'),
        branch: z.string().min(1).max(100).optional().describe('Branch for this deployment, default main'),
        commit_message: z.string().max(384).optional().describe('Label for the deployment; Cloudflare keeps 384 bytes'),
        wait_ms: z.number().int().min(0).max(120_000).optional().describe('How long to wait for the deployment stage'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const result = await pages.deploy({
          directory: args.directory,
          ...(args.project ? { project: args.project } : {}),
          ...(args.branch ? { branch: args.branch } : {}),
          ...(args.commit_message ? { commitMessage: args.commit_message } : {}),
          ...(args.wait_ms !== undefined ? { waitMs: args.wait_ms } : {}),
        })
        return okJson({
          ...result,
          hint: `Open ${result.url} · list every project with pages_list · delete it with pages_remove {project: "${result.project}", confirm: true}`,
        })
      } catch (error) {
        return fail(
          describeError(error),
          'Build the site first (sandbox_exec), point directory at the folder with index.html, and set the token and account id named in the error.',
        )
      }
    },
  )

  server.registerTool(
    'pages_list',
    {
      title: 'List Cloudflare Pages projects',
      description: `Read the Pages projects on the Cloudflare account: each one's stable URL, its latest deployment and, when this server deployed it, the workspace folder it came from.

Args: none.

Returns: JSON {count, projects: [{project, url, createdAt, latestDeployment: {id, url, environment, stage, createdAt} | null, deployedFrom: {directory, updatedAt} | null}]}.
The list comes from Cloudflare itself, so a project created in the dashboard or by another machine appears too; deployedFrom is present only for a project pages_deploy published from this home, read from AGENT_ENV_PAGES_FILE. latestDeployment.stage and .status are Cloudflare's latest_stage name and state.

Errors: a missing token or account id, or a non-2xx answer from Cloudflare. Nothing is invented when the API cannot be read.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async () => {
      try {
        return okJson(await pages.list())
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'pages_remove',
    {
      title: 'Delete a Cloudflare Pages project',
      description: `Delete a Pages project and everything it serves, and forget its record here. The \`https://<project>.pages.dev\` address stops answering; the files in the workspace are not touched.

Args:
  - project (string): the project name, as pages_list shows it.
  - confirm (boolean): must be true.

Returns: JSON {removed: true, project, alreadyGone}. alreadyGone is true when Cloudflare no longer had the project, which is still a success: the record is cleared either way.

Errors: confirm missing or false; a missing token or account id; a non-2xx answer other than 404.`,
      inputSchema: z.object({
        project: z.string().min(1).max(80).describe('Pages project name'),
        confirm: z.boolean().describe('Must be true'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      if (!args.confirm) return fail('Pass confirm: true to delete the Pages project.')
      try {
        return okJson(await pages.remove(args.project, args.confirm))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

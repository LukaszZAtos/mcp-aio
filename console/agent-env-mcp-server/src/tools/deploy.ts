import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { DeployError, type DeploymentService } from '../deploy/deployment.js'
import { describeError, fail, failCode, okJson } from '../lib/result.js'

/**
 * Roadmap A6: three tools around one act — ship the console to Cloudflare
 * Workers. `deploy_plan` reads, `deploy_run` needs a fresh plan end an explicit
 * `confirm: true`, and `deploy_status` reads the history it wrote.
 */
function refusal(error: unknown) {
  if (error instanceof DeployError) return failCode(error.code, error.message, error.hint)
  return fail(describeError(error))
}

export function registerDeployTools(server: McpServer, deployments: DeploymentService): void {
  server.registerTool(
    'deploy_plan',
    {
      title: 'Plan a console deploy (read only)',
      description:
        'Read the state a deploy depends on: branch, commit, the last three commits, a clean working tree, the version in console/package.json, src/facts.ts and src/product.ts, the CI runs for this commit, the assets folder in wrangler.jsonc, which deploy secrets are set (names only) and a wrangler deploy --dry-run. Returns the blocks and one recommendation. Changes nothing.',
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      try {
        return okJson(await deployments.plan())
      } catch (error) {
        return refusal(error)
      }
    },
  )

  server.registerTool(
    'deploy_run',
    {
      title: 'Build and deploy the console to Cloudflare',
      description:
        'Run npm run build in the folder that produces the assets folder wrangler.jsonc uploads (the repository root for ./dist/client), then wrangler deploy with the plan you just made. Needs confirm: true and a plan from deploy_plan that is under 10 minutes old and made on the same commit. Refuses a dirty tree, a missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID, and never passes --force, never deletes a deployment and never touches DNS or domains. Writes the result to the deploy history in AGENT_ENV_HOME.',
      inputSchema: z.object({
        // Optional on purpose: a missing flag must come back as CONFIRM_REQUIRED
        // with a hint, not as a generic schema error.
        confirm: z.boolean().optional().describe('Must be true: this tool builds and deploys'),
        planId: z.string().min(1).max(120).optional().describe('planId from deploy_plan (guards against an older plan)'),
        confirmedBy: z
          .enum(['local', 'agent'])
          .default('agent')
          .describe('Who approved this deploy: a person at the console (local) or the agent itself (agent)'),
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
        return okJson(await deployments.run(args))
      } catch (error) {
        return refusal(error)
      }
    },
  )

  server.registerTool(
    'deploy_status',
    {
      title: 'Read the deploy history and the live version',
      description:
        'List the last deploys from the history in AGENT_ENV_HOME (time, commit, version, result, URL, who confirmed) and compare them with the version the live site answers now. Says "needs a deploy" when the repository is ahead of what is live.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).default(10).describe('How many history entries to return'),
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
        return okJson(await deployments.status(args))
      } catch (error) {
        return refusal(error)
      }
    },
  )
}

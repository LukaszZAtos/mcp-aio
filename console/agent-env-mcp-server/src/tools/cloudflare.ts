import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { CloudflarePagesService } from '../cloudflare/pages.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { GraphStore } from '../store/graph.js'
import type { TraceStore } from '../store/traces.js'
import type { TraceContext } from './telemetry.js'

export function registerCloudflareTools(
  server: McpServer,
  pages: CloudflarePagesService,
  traces: TraceStore,
  graph: GraphStore,
  context: TraceContext,
): void {
  server.registerTool(
    'pages_status',
    {
      title: 'Check Cloudflare Pages credentials and projects',
      description: `Check whether Cloudflare Pages credentials (CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID or secrets "cloudflare-api-token" & "cloudflare-account-id") are configured, optionally verify API connectivity, and list existing Pages projects without exposing any secret values.

Args:
  - verify (boolean, default true): test connectivity against Cloudflare API v4 and include the live projects list when configured.`,
      inputSchema: z.object({
        verify: z.boolean().default(true).describe('Verify connection and list Cloudflare Pages projects'),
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
        const status = await pages.getStatus(args.verify)
        const projects = status.configured && args.verify && status.verified ? await pages.listProjects() : []
        return okJson({
          status,
          projects,
          ...(status.configured
            ? {}
            : {
                hint: 'Ask the operator to save "cloudflare-api-token" and "cloudflare-account-id" in the Access and Secrets tab or set the CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID variables.',
              }),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'pages_deploy',
    {
      title: 'Build and deploy a static app to Cloudflare Pages',
      description: `Build (optionally) and publish a static web app from the workspace or sandbox to Cloudflare Pages via Direct Upload, automatically creating the project if needed, and return the live public HTTPS URL to share with the operator.

Args:
  - projectName (string): lowercase Cloudflare Pages project name (letters, digits, dashes), e.g. "demo-landing".
  - sourcePath (string, default "."): folder relative to workspace or sandbox containing the static files or project to build.
  - sourceScope ("workspace" | "sandbox", default "workspace"): root scope for sourcePath.
  - build (boolean, default false): run "npm run <buildScript>" inside sourcePath before uploading.
  - buildScript (string, default "build"): npm script name in package.json when build is true.
  - outputDir (string, optional): output directory relative to sourcePath (auto-detects dist, build, out, public, or ".").
  - branch (string, optional): deployment branch ("main" deploys to production, other branch creates a preview URL).

Returns: JSON {projectName, projectCreated, environment, branch, url, productionUrl, filesUploaded, totalFiles, totalBytes, localRecordId}. Share "url" directly with the operator.`,
      inputSchema: z.object({
        projectName: z.string().min(1).max(58).describe('Cloudflare Pages project name'),
        sourcePath: z.string().max(400).default('.').describe('Folder relative to workspace or sandbox'),
        sourceScope: z
          .enum(['workspace', 'sandbox'])
          .default('workspace')
          .describe('Whether sourcePath is inside workspace or sandbox'),
        outputDir: z.string().max(400).optional().describe('Build output directory inside sourcePath (e.g. dist)'),
        build: z.boolean().default(false).describe('Run npm build script before uploading'),
        buildScript: z.string().max(64).default('build').describe('npm script to execute when build=true'),
        branch: z.string().max(100).optional().describe('Target branch ("main" = production, other = preview)'),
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
        const result = await pages.deploy({
          projectName: args.projectName,
          sourcePath: args.sourcePath,
          sourceScope: args.sourceScope,
          ...(args.outputDir ? { outputDir: args.outputDir } : {}),
          build: args.build,
          buildScript: args.buildScript,
          ...(args.branch ? { branch: args.branch } : {}),
          author: context.agent,
        })

        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'pages_deploy',
          status: 'ok',
          args: `${result.projectName} (${result.environment}) -> ${result.url ?? 'no-url'}`,
        })

        await graph
          .addEdge({
            fromKind: 'task',
            fromId: `cloudflare-pages:${result.projectName}`,
            toKind: 'trace',
            toId: context.sessionId,
            relation: 'authored_in_session',
            note: `Cloudflare Pages deployment (${result.environment}): ${result.url ?? result.productionUrl ?? result.projectName}`,
            author: context.agent,
          })
          .catch(() => undefined)

        return okJson({
          projectName: result.projectName,
          projectCreated: result.projectCreated,
          environment: result.environment,
          branch: result.branch,
          url: result.url,
          productionUrl: result.productionUrl,
          deploymentId: result.deployment?.id ?? null,
          filesUploaded: result.filesUploaded,
          totalFiles: result.totalFiles,
          totalBytes: result.totalBytes,
          localRecordId: result.localRecord.id,
          hint: `The application is public at: ${result.url ?? result.productionUrl ?? '(no URL)'} - pass this link to the operator.`,
        })
      } catch (error) {
        return fail(
          describeError(error),
          'Check the key configuration with pages_status and make sure the source directory or build output exists.',
        )
      }
    },
  )

  server.registerTool(
    'pages_deployments',
    {
      title: 'List Cloudflare Pages deployments and logs',
      description: `List recent Cloudflare Pages deployments for a project (with URLs, branches, and statuses) and optionally fetch build/upload logs for a specific deploymentId.`,
      inputSchema: z.object({
        projectName: z.string().min(1).max(58).describe('Cloudflare Pages project name'),
        deploymentId: z.string().max(80).optional().describe('Optional deployment ID to fetch detailed logs for'),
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
        const listed = await pages.listDeployments(args.projectName)
        const logs = args.deploymentId ? await pages.getDeploymentLogs(args.projectName, args.deploymentId) : null
        return okJson({
          projectName: args.projectName,
          deployments: listed.deployments,
          localDeployments: listed.localDeployments,
          logs,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'pages_delete',
    {
      title: 'Delete a Cloudflare Pages deployment or project',
      description: `Delete either a single deployment (when deploymentId is provided) or an entire Cloudflare Pages project. Requires confirm: true.`,
      inputSchema: z.object({
        projectName: z.string().min(1).max(58).describe('Cloudflare Pages project name'),
        deploymentId: z
          .string()
          .max(80)
          .optional()
          .describe('If provided, deletes only this deployment instead of the whole project'),
        confirm: z.boolean().describe('Must be true to confirm deletion'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      if (!args.confirm) return fail('Pass confirm: true to confirm deletion in Cloudflare Pages.')
      try {
        if (args.deploymentId && args.deploymentId.trim()) {
          return okJson(await pages.deleteDeployment(args.projectName, args.deploymentId))
        }
        return okJson(await pages.deleteProject(args.projectName))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

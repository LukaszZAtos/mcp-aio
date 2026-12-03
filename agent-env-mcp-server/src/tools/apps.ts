import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AppsManager } from '../apps/manager.js'
import { OperationCancelled } from '../lib/request.js'
import { describeError, fail, okJson } from '../lib/result.js'

const PORT_HELP = 'A port to publish: "3000" lets Docker pick the host port, "8080:3000" pins it.'

export function registerAppTools(server: McpServer, apps: AppsManager): void {
  server.registerTool(
    'app_deploy',
    {
      title: 'Host an app in Docker',
      description: `Build and run a web app (or anything else) in a Docker container, or bring up a compose project, and return the URL it answers on. This is how the agent hosts the thing it built.

Args:
  - name (string): lowercase name for the app, e.g. "preview". It becomes the container "agent-env-<name>".
  - project (string): folder in the workspace that holds a Dockerfile. The image is built from it.
  - dockerfile (string): Dockerfile name inside project, default "Dockerfile".
  - image (string): run an existing image instead of building, e.g. "nginx:alpine". Pulled unless pull is false.
  - compose (string): path to a compose file in the workspace; runs \`docker compose up -d\` for it instead of a single container.
  - port (string): ${PORT_HELP} Used for the returned URL.
  - bind ("127.0.0.1" | "0.0.0.0"): where the port is published. Default "127.0.0.1" - only this machine. "0.0.0.0" exposes it on the network and the URL uses AGENT_ENV_PUBLIC_HOST.
  - env (object): environment variables. Written to a 0600 env file that Docker reads; only the names are recorded, never the values.
  - binds (array): {source, target, readonly} - a folder or file in the workspace mounted at an absolute path in the container.
  - volumes (array): {name, target, readonly} - a named Docker volume, good for data that must survive a redeploy.
  - command (string): override the image command, e.g. "node server.js".
  - workdir (string): absolute working directory inside the container.
  - memory ("512m"), cpus (number): resource caps.
  - health_path (string): request this path after starting, e.g. "/health".
  - wait_ms (number): 0-120000, how long to wait for health_path to answer. Default 0 (do not wait).
  - restart_policy: no | on-failure | always | unless-stopped (default unless-stopped, so it stays up when the agent exits).
  - pull (boolean, default true), redeploy (default true), build (boolean, rebuild on compose).

Returns: JSON {app, url, health, logs, built}. url is null when no port was published.
A non-zero Docker exit is an error result carrying the last lines of the build or run output.

Docker must be installed and running: check with app_list, which reports the engine. AGENT_ENV_DOCKER selects the CLI ("sudo docker", "podman").`,
      inputSchema: z.object({
        name: z.string().min(1).max(60).describe('App name; container will be agent-env-<name>'),
        project: z.string().max(500).optional().describe('Folder in the workspace with a Dockerfile'),
        dockerfile: z.string().max(200).optional().describe('Dockerfile inside project (default Dockerfile)'),
        image: z.string().min(1).max(300).optional().describe('Existing image to run'),
        compose: z.string().max(500).optional().describe('Compose file in the workspace'),
        port: z.string().max(20).optional().describe('Container port, or host:container'),
        bind: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1').describe('Where to publish the port'),
        env: z.record(z.string().max(120), z.string().max(4000)).optional().describe('Environment variables'),
        binds: z
          .array(
            z.object({
              source: z.string().min(1).max(500),
              target: z.string().min(1).max(500),
              readonly: z.boolean().optional(),
            }),
          )
          .max(20)
          .optional()
          .describe('Workspace paths mounted into the container'),
        volumes: z
          .array(
            z.object({
              name: z.string().min(1).max(80),
              target: z.string().min(1).max(500),
              readonly: z.boolean().optional(),
            }),
          )
          .max(20)
          .optional()
          .describe('Named Docker volumes'),
        command: z.string().max(1000).optional().describe('Override the container command'),
        workdir: z.string().max(500).optional().describe('Absolute working directory in the container'),
        memory: z.string().max(20).optional().describe('Memory limit, e.g. 512m'),
        cpus: z.number().min(0.1).max(64).optional().describe('CPU limit'),
        health_path: z.string().max(500).optional().describe('Path to request after start, e.g. /health'),
        wait_ms: z.number().int().min(0).max(120_000).optional().describe('How long to wait for health_path'),
        restart_policy: z.enum(['no', 'on-failure', 'always', 'unless-stopped']).default('unless-stopped'),
        pull: z.boolean().default(true).describe('Pull the image before running it'),
        redeploy: z.boolean().default(true).describe('Replace a container with the same name'),
        build: z.boolean().default(false).describe('Pass --build to docker compose up'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const result = await apps.deploy({
          name: args.name,
          ...(args.project ? { project: args.project } : {}),
          ...(args.dockerfile ? { dockerfile: args.dockerfile } : {}),
          ...(args.image ? { image: args.image } : {}),
          ...(args.compose ? { compose: args.compose } : {}),
          ...(args.port ? { port: args.port } : {}),
          bind: args.bind,
          ...(args.env ? { env: args.env } : {}),
          ...(args.binds ? { binds: args.binds } : {}),
          ...(args.volumes ? { volumes: args.volumes } : {}),
          ...(args.command ? { command: args.command } : {}),
          ...(args.workdir ? { workdir: args.workdir } : {}),
          ...(args.memory ? { memory: args.memory } : {}),
          ...(args.cpus !== undefined ? { cpus: args.cpus } : {}),
          ...(args.health_path ? { healthPath: args.health_path } : {}),
          ...(args.wait_ms !== undefined ? { waitMs: args.wait_ms } : {}),
          restartPolicy: args.restart_policy,
          pull: args.pull,
          redeploy: args.redeploy,
          build: args.build,
        })
        return okJson({
          ...result,
          ...(result.app.status === 'running'
            ? { hint: `Open ${result.url ?? 'the app'} · logs: app_logs name="${result.app.name}" · stop: app_control name="${result.app.name}" action="stop"` }
            : { hint: `The container is ${result.app.status}. Read the logs above, fix the cause, then deploy again.` }),
        })
      } catch (error) {
        if (error instanceof OperationCancelled) return okJson({ cancelled: true, name: args.name, hint: error.hint })
        return fail(describeError(error), 'Run app_list first: it reports whether the Docker engine answers, and what is already hosted.')
      }
    },
  )

  server.registerTool(
    'app_list',
    {
      title: 'List hosted apps',
      description: `Show the Docker engine and every app this server hosts, with its live status.

Args: none.

Returns: JSON {engine: {available, serverVersion, clientVersion, error, hint, command}, apps: [{name, mode, status, url, image, container, project, port, envNames, mounts, restartPolicy, createdAt, updatedAt, lastError}]}.
status is running, stopped, missing (the container is gone) or unknown (the engine did not answer).
When engine.available is false the error and hint say what to install or start; nothing else can work until it does.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async () => {
      try {
        return okJson(await apps.list())
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'app_logs',
    {
      title: 'Read app logs',
      description: `Return the last lines a hosted app printed. This is the first place to look when a deploy came up but the page is blank or the container keeps restarting.

Args:
  - name (string): the app name used at deploy time.
  - tail (number): lines to return, 1-2000, default 120.

Returns: JSON {app, logs}. Logs are the container's stdout and stderr together, oldest first within the window (Docker's own order).`,
      inputSchema: z.object({
        name: z.string().min(1).max(60).describe('App name'),
        tail: z.number().int().min(1).max(2000).default(120).describe('How many lines'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const result = await apps.logs(args.name, args.tail)
        return okJson({ app: result.app, logs: result.logs })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'app_control',
    {
      title: 'Start, stop or restart an app',
      description: `Change a hosted app's state without rebuilding it. Stopping keeps the container and its data; app_remove deletes them.

Args:
  - name (string): the app name.
  - action ("start" | "stop" | "restart"): what to do. A stopped app keeps its environment file and volumes, so start brings it back unchanged. A host port Docker picked is assigned at start, so the returned app carries the port and URL it has now.

Returns: JSON {app, output}. app.status is re-read from Docker after the action.`,
      inputSchema: z.object({
        name: z.string().min(1).max(60).describe('App name'),
        action: z.enum(['start', 'stop', 'restart']).describe('What to do'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(await apps.control(args.name, args.action))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'app_remove',
    {
      title: 'Remove a hosted app',
      description: `Delete a hosted app: the container (or compose project) and its record. Data in named volumes survives unless volumes is true.

Args:
  - name (string): the app name.
  - confirm (boolean): must be true.
  - volumes (boolean): also delete named volumes and compose data. Default false.

Returns: JSON {removed: true, app, output}. The app is forgotten even when Docker reports it already gone.`,
      inputSchema: z.object({
        name: z.string().min(1).max(60).describe('App name'),
        confirm: z.boolean().describe('Must be true'),
        volumes: z.boolean().default(false).describe('Also delete its volumes'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      if (!args.confirm) return fail('Pass confirm: true to remove the app.')
      try {
        const result = await apps.remove(args.name, { volumes: args.volumes })
        return okJson({ removed: true, app: result.app, output: result.output })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

}

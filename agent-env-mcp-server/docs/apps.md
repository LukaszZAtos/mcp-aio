# Hosting apps in Docker

The server can host what the agent builds (or anything else that runs in a container) and hand back a URL: build a Dockerfile, run an image, or bring up a compose project. The same apps appear in the console's **Apps** tab and over `/api/apps`.

This is a thin, honest wrapper around the Docker CLI: the server records what it started, publishes the port, and keeps the container running after the session ends. Docker stays the thing that runs the workload.

`npm test` exercises this page with a stand-in Docker CLI, so it needs no daemon. To check the same path against a real engine — build, URL, logs, stop/start, compose — run `npm run verify:hosting`; [Verifying Docker hosting](hosting.md) says what each result proves.

## Requirements

- Docker installed and the daemon running (`docker info` answers).
- The server process must be able to reach the Docker socket. That is a real privilege boundary — see [Security](security.md#docker).

Nothing else: no Docker SDK, no daemon of our own, no image registry account.

## Quick start

The agent asks in tools; the same steps by hand:

```sh
# 1. build a folder from the workspace and publish its port
app_deploy name="preview" project="webapp" port="3000"

# 2. or run an image that already exists
app_deploy name="docs" image="nginx:alpine" port="8080:80"

# 3. or bring up a compose project
app_deploy name="stack" compose="compose.yaml"
```

What comes back:

```json
{
  "app": {
    "name": "preview",
    "mode": "container",
    "status": "running",
    "url": "http://127.0.0.1:49153",
    "image": "agent-env/preview:20261202-185012",
    "container": "agent-env-preview",
    "port": { "container": 3000, "host": 49153 },
    "restartPolicy": "unless-stopped"
  },
  "url": "http://127.0.0.1:49153",
  "health": { "checked": false, "ok": false, "status": null, "waitedMs": 0, "error": null },
  "logs": "",
  "built": true
}
```

`project` is resolved inside `AGENT_ENV_WORKSPACE_DIR`, needs a `Dockerfile` (or pass `dockerfile: "Dockerfile.dev"`), and is built as `agent-env/<name>:<timestamp>`. A redeploy builds a fresh tag and replaces the container; the old image stays in Docker until you prune it.

## Ports and the URL

| `port` | Published as | URL |
| --- | --- | --- |
| `"3000"` | `127.0.0.1:<random>:3000` — Docker picks a free host port | `http://127.0.0.1:<random>` |
| `"8080:3000"` | `127.0.0.1:8080:3000` | `http://127.0.0.1:8080` |
| none | nothing is published | `null` — the app is running but not reachable from the host |

- `bind: "127.0.0.1"` (default) keeps the port on this machine only.
- `bind: "0.0.0.0"` publishes on every interface and the returned URL uses `AGENT_ENV_PUBLIC_HOST` (default `localhost`), so the link is useful to someone else on the network.
- Auto-picked ports are read back from Docker rather than guessed — `docker port` at deploy time, `docker inspect` in `app_list` and `app_control` — so the URL always matches what Docker did.
- Docker assigns that host port when the container starts, so a port you did not pin can change after `app_control start` or `restart`: `app_control` and `app_list` report the URL that answers now. Pin `host:container` when a link has to survive a restart.

`health_path` (for example `/health`) plus `wait_ms` makes the deploy poll `http://…/health` until it answers below 500 or the wait runs out. The result says whether it was checked and what happened; a failed health check does not delete a running container, it just reports it.

Once the URL exists, look at it: `browser_open` returns the rendered title, text and status, and `browser_screenshot` writes a PNG. A `200` with an empty body is a different problem from a `502`, and the browser tells you which you have. Details: [Browsing pages](browser.md).

## Environment, data and mounts

- **Environment variables** are written to `$AGENT_ENV_HOME/apps/<name>.env` with mode `0600` and passed with `--env-file`. Only the variable *names* go into `apps.json`: a secret given to an app never lands in the registry, the trace log or the console.
- **Workspace mounts**: `binds: [{source: "webapp", target: "/app", readonly: true}]`. `source` is resolved inside the workspace (escapes are refused), `target` must be an absolute container path. Docker creates the target if missing.
- **Named volumes**: `volumes: [{name: "preview-data", target: "/data"}]` keeps data across redeploys. `app_remove` keeps them unless you pass `volumes: true`.
- **Limits**: `memory: "512m"`, `cpus: 1.5`.
- **Restart policy**: `unless-stopped` by default, so the app survives the MCP session, a closed laptop lid and a reboot of the Docker daemon.

## Managing

| Tool | Does |
| --- | --- |
| `app_list` | the Docker engine (available, versions, error, hint) and every hosted app with live status |
| `app_logs` | the last N lines of stdout and stderr — first stop when a page is blank |
| `app_control` | `start`, `stop`, `restart` without rebuilding; the returned app carries the port and URL it has now |
| `app_remove` | deletes the container or compose project and the record; `confirm: true` required |

Status values: `running`, `stopped` (exists but not running), `missing` (the container is gone, for example after `docker rm` by hand), `unknown` (the engine did not answer). `app_list` re-reads each status from Docker, so the number on screen is the number now.

`app_deploy` never replaces a running app by accident. Pass `redeploy: false` and a deploy for a name that is already deployed is refused before the build or the pull — the error says nothing was touched — so that container keeps answering on its URL. That is how to ask for "this app, only if it is not there yet". Without it, `redeploy` defaults to `true`: a fresh tag is built and the container is replaced. Use `app_remove` to clear the name, or `redeploy: true` to say you mean it.

If the host cancels `app_deploy`, the Docker command is stopped and the container (or compose project) that call started is removed, so a cancelled deploy does not leave a service running. The result is `cancelled: true` with a hint; the image and any named volumes remain on the machine. What each tool stops: [Cancellation and progress](tools.md#cancellation-and-progress).

```sh
app_list
app_logs name="preview" tail=200
app_control name="preview" action="stop"
app_control name="preview" action="start"
app_remove name="preview" confirm=true
```

## Compose

`app_deploy` with `compose: "compose.yaml"` runs:

```sh
docker compose --project-name agent-env-<name> --file <abs path> up --detach
```

- The project name is fixed (`agent-env-<name>`), so `app_control` and `app_remove` address the same stack every time.
- The URL comes from the first published TCP port in `docker compose ps --format json`.
- `build: true` adds `--build`; `app_remove volumes: true` adds `--volumes` to `docker compose down`.
- `bind` cannot be applied to a compose file: publishing is whatever the file says. Use `ports: ["127.0.0.1:8080:80"]` in the file if that matters.

Good fit for a web app plus a database, or anything with more than one service.

## The registry

`$AGENT_ENV_HOME/apps.json`:

```json
{
  "version": 1,
  "apps": [
    {
      "name": "preview",
      "mode": "container",
      "image": "agent-env/preview:20261202-185012",
      "container": "agent-env-preview",
      "url": "http://127.0.0.1:49153",
      "bind": "127.0.0.1",
      "port": { "container": 3000, "host": 49153 },
      "envFile": "/home/you/.agent-env/apps/preview.env",
      "envNames": ["PORT"],
      "mounts": ["/home/you/project/webapp:/app:ro"],
      "restartPolicy": "unless-stopped",
      "status": "running",
      "lastError": null
    }
  ]
}
```

Every container is also labeled `agent-env.managed=1` and `agent-env.app=<name>`, so `docker ps --filter label=agent-env.managed=1` finds them even if the registry is lost.

Deleting `apps.json` forgets the apps without touching the containers; they keep running. Use `app_remove` (or `docker rm -f`) for those.

## In the console

The **Apps** tab shows the engine state at the top (with the error and the fix when it is not reachable), then one row per app: name and mode, status, a clickable URL, image, ports, when it was last updated, and buttons for logs, start/stop and remove. Logs open in the panel below the table. Tokens need `apps:read` to see the tab and `apps:write` to act on it.

HTTP:

| Method | Path | Scope |
| --- | --- | --- |
| GET | `/api/apps` | `apps:read` |
| GET | `/api/apps/{name}/logs?tail=200` | `apps:read` |
| POST | `/api/apps/{name}/start\|stop\|restart` | `apps:write` |
| DELETE | `/api/apps/{name}?volumes=true` | `apps:write` |

```sh
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4319/api/apps
curl -s -X POST -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4319/api/apps/preview/stop
```

## What it does not do

- No TLS, no domain, no reverse proxy, no certificate: a hosted app is a port on this machine (or on the network, with `bind: "0.0.0.0"`). Put your own proxy in front if it needs a real name.
- No image registry, no build cache management, no `docker system prune`. Disk fills up with old tags and stopped containers if you never clean them.
- No blue/green or zero-downtime switch: a redeploy stops the old container first.
- No Kubernetes, no Swarm, no remote hosts other than what `DOCKER_HOST`/`DOCKER_CONTEXT` points the CLI at.

## Troubleshooting

**`Docker is not reachable`** — the tool result carries Docker's own message plus the install hint. Check `docker info` as the same user that runs the server; on Linux that usually means the `docker` group, on macOS that Docker Desktop is running. Point `AGENT_ENV_DOCKER` at another CLI if needed (`"podman"`, `"sudo docker"`, or a full path).

**`docker build failed`** — the error carries the last part of the build output. Reproduce it with `sandbox_exec` (`docker build …` in the project folder) to see the whole log; a missing `.dockerignore` copying `node_modules` is the usual cause of a slow or failing build.

**`port is already allocated`** — another process owns the host port you pinned. Drop the host part (`port: "3000"`) and let Docker pick, or choose another port.

**The container is `running` but the page is blank** — `app_logs`. Typical causes: the app binds to `127.0.0.1` inside the container instead of `0.0.0.0`, it listens on a different port than the one published, or the image is for another architecture (`exec format error`, common on Apple silicon with an amd64-only image).

**The container exits immediately** — `app_logs` again, and `app_list` shows `stopped`. Run the same image in the foreground through `sandbox_exec` (`docker run --rm -it <image>`) to see why.

**`app_remove` says the app is gone but `docker ps` shows it** — the container was renamed or the registry was edited. `docker rm -f agent-env-<name>`.

**It disappeared after a reboot** — `restart_policy: "no"` or a Docker daemon that does not start on boot. The default `unless-stopped` keeps it up only if the daemon is running.

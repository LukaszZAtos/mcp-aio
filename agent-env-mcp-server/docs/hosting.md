# Verifying Docker hosting

`npm test` never touches a real Docker daemon: it drives a stand-in CLI that keeps "containers" in a JSON file. That proves the arguments, the labels and the error messages, but not hosting — not a real build, a real published port, a real HTTP answer, real logs. This page is the other half, and `scripts/verify-hosting.mjs` runs it and compares every result with the sentence that promises it in [Hosting apps](apps.md) and the [`app_deploy` schema](tools.md#app_deploy).

## Run it

On a machine with Docker (Linux, macOS with Docker Desktop, or WSL on Windows):

```sh
npm install
npm run build              # the check drives dist/index.js
npm run verify:hosting
```

Two flags, passed after `--`:

```sh
npm run verify:hosting -- --docs-only   # only re-read the docs: no Docker, no containers
npm run verify:hosting -- --keep        # keep the temporary home and print where it is
```

The image the fixtures use is `nginx:alpine` by default, and it is used as the base of the Dockerfile and as the `image` for the mounted and compose apps. A runner that cannot reach a registry, or cannot extract registry images at all, can point the same checks at its own image:

| Variable | Default | Meaning |
| --- | --- | --- |
| `VERIFY_IMAGE` | `nginx:alpine` | image for the build, the read-only mount and the compose project |
| `VERIFY_WEBROOT` | `/usr/share/nginx/html` | directory inside that image the page is copied to and mounted at |

If the image is already on the machine it is used as it is, without a pull; otherwise Docker pulls it. Which of the two happened is printed as a `note` line, not as a check, because both paths are correct.

| Exit code | Meaning |
| --- | --- |
| `0` | every check passed: the documented behaviour is what this machine does |
| `1` | a check failed; the line names the label, the doc reference, and what came back instead |
| `2` | Docker is not reachable, so nothing ran — nothing was pulled, started or changed. This is the skip, not a failure |

`exit code 2` is the honest result for a box without a daemon. It prints Docker's own message and the fix ([Troubleshooting](troubleshooting.md#docker-is-not-reachable)) and touches no files outside its temporary folder.

## What it does

- Creates a temporary `AGENT_ENV_HOME` and workspace under the OS temp directory — real memory, skills and apps are never read or written — and starts the built server over stdio as `AGENT_ENV_AGENT_LABEL=verify-hosting`. `AGENT_ENV_PUBLIC_HOST` is set to `verify.local` so the `0.0.0.0` URL can be checked.
- Writes a two-line Dockerfile, a static page, a compose file and a folder without a Dockerfile.
- Uses the fixture image (`nginx:alpine`, or `VERIFY_IMAGE`): builds one image from it, runs it with a read-only mount, and brings one compose project up. An image that is already present is used without a pull.
- Lets Docker pick its host ports; the single pinned port is taken from the OS first, so it cannot collide with something already running.
- Removes every app it created, the compose project and the temporary home in a `finally`, so a failed check still cleans up. `--keep` leaves the folder for inspection.

## What a green run proves

| Proven | Documented in |
| --- | --- |
| A folder with a Dockerfile builds, runs, and answers `200` with its own page on the returned `http://127.0.0.1:<port>`; the deploy carries a hint with `app_logs`/`app_control` | [Quick start](apps.md#quick-start) |
| A container port alone (`port: "3000"` in the guide) publishes a Docker-chosen host port, `host:container` pins the host port, no port means `url: null`, `bind: "0.0.0.0"` builds the URL from `AGENT_ENV_PUBLIC_HOST` | [Ports and the URL](apps.md#ports-and-the-url) |
| `health_path` reports the real status — `200` ok, `404` not ok — and a failing health check leaves the container running | [Ports and the URL](apps.md#ports-and-the-url) |
| Env vars reach the container from a `0600` file while `apps.json` keeps only their names; a read-only workspace mount is what gets served | [Environment, data and mounts](apps.md#environment-data-and-mounts) |
| `app_logs` shows the requests that were made; `stop` makes the URL stop answering, and `start`/`restart` answer on the URL `app_control` returns (Docker assigns a new unpinned host port); a `docker restart` made outside this server moves that port too, and `app_list` reports the URL that answers now, in its answer and in `apps.json`; `unless-stopped` and the `agent-env.managed=1`/`agent-env.app=<name>` labels are on the real container; a container removed by hand reads `missing` | [Managing](apps.md#managing), [The registry](apps.md#the-registry) |
| A compose file comes up as `agent-env-<name>`, its URL is the port the file publishes, and stop/start/remove work through the same calls, with `start` reporting the URL it answers on then | [Compose](apps.md#compose) |
| `apps.json` has the documented fields and `app_remove` cleans up, leaving no `agent-env-verify-*` container behind | [The registry](apps.md#the-registry) |
| A second `app_deploy` for a running app with `redeploy: false` is refused before the build or the pull, and that container is still the one answering on its URL | [Tool reference](tools.md#app_deploy) |
| An invalid port, a project path escaping the workspace and a folder without a Dockerfile are refused before Docker runs | [Tool reference](tools.md#app_deploy) |

Every check line printed carries the `docs/…md#anchor` it was checked against, so a pass says which paragraph is now verified on this machine. The single `note` line (which image path the run took) carries that reference too, but it is not a check and has no `ok`/`FAIL`.

## Verified on

The green run behind this page was made on 2026-12-04 in a sandboxed VM with no Docker installed and no root, so the daemon was brought up by hand first:

| What | Value |
| --- | --- |
| Docker Engine | 27.4.0, static `dockerd` and `docker` from download.docker.com, storage driver `vfs` |
| containerd / runc | 1.7.24 / 1.2.2 |
| Docker Compose | v2.29.7 (CLI plugin) |
| Kernel and namespaces | Ubuntu 24.04 userspace on kernel `4.19.0-gvisor`; one unprivileged user namespace (login user → root) with private mount and network namespaces, `iptables` disabled, ports published by Docker's userland proxy |
| Result | `75 passed, 0 failed, 0 skipped`, exit `0`; `--docs-only` 23/23; `docker ps -a` empty and no `/tmp/agent-env-hosting-*` left afterwards |

One of those checks cancels an `app_deploy` in the middle of its health check and then asks Docker for the container: it must be gone, and the call must have ended in seconds rather than after `wait_ms`. See [Cancellation](tools.md#cancellation-and-progress).

Before the suite ran, `docker run --rm hello-world` succeeded on that daemon, so the engine was proven before the checks started. Three things the kernel forces had to be worked around in the daemon's setup, and none of them touched the server:

- its cgroup v1 tree is mounted read-only and it has no cgroup namespace, so `runc` cannot create cgroups: the daemon ran with a small `runc` adapter that pre-creates the cgroup files it writes (in a private `tmpfs` over `/sys/fs/cgroup`) and removes them again on delete;
- `devpts` cannot be mounted `newinstance`, and `devpts`/`mqueue` mounts inside a container fail, so that adapter replaces them with `tmpfs`;
- only one uid/gid is mapped, and images with other owners (nginx's `/etc/shadow` is group `42`, busybox's `/home` is `65534`) cannot be extracted at all (`lchown … invalid argument`). The run therefore used `VERIFY_IMAGE=agent-env-verify-base:local` with `VERIFY_WEBROOT=/www`: a 1 MB image built from `scratch` around a static file server. Every assertion ran as written — only the fixture image differs from the `nginx:alpine` default.

A normal machine needs none of this: install Docker, `npm run build`, `npm run verify:hosting`.

## Reading a failure

Each failure line is `FAIL <what was checked>  [<doc reference>]` followed by what came back. The first thing to compare is that reference: if the docs changed, fix the docs or the check together (see below). If the docs are right, the usual causes:

| Symptom | Where to look |
| --- | --- |
| the engine check fails, or the run exits `2` | Docker not running, or this user cannot reach the socket — [Docker is not reachable](troubleshooting.md#docker-is-not-reachable) |
| the deploy fails while pulling or building | Docker's message is in the failure; a proxy, registry login or a slow network is the usual cause. Reproduce with `docker build` in the printed temporary folder (`--keep`) |
| `bind: address already in use` | something took the pinned port between the two steps; rerun — the port is chosen from the OS each time |
| the URL answers `status: null` or a `5xx` | nothing is listening inside the container — [The container is running but the page is blank](apps.md#troubleshooting) |
| compose checks are `skip` | the `docker compose` plugin is not installed; install it, or accept the skip — the container checks still ran |

## Keeping the docs and the check in step

The check reads `docs/apps.md`, `docs/tools.md` and this page before it runs Docker: each heading it cites must still exist (as its GitHub anchor) and each quoted promise must still be in the text. If a paragraph is renamed or reworded, the run fails with the anchor or phrase it could not find instead of passing a claim that no longer exists.

`npm run verify:hosting -- --docs-only` does exactly that half, without Docker, so a CI job without a daemon still catches a drifted reference. Change a documented promise, and change the check in the same commit.

## Limits

- Needs the Docker CLI on `PATH` (or `AGENT_ENV_DOCKER`, including values like `"sudo docker"` or `"podman"`) and a POSIX shell for the `docker` calls it makes directly, so Linux, macOS or WSL — not a native Windows shell.
- With the default image, the first run needs network for about 20 MB of `nginx:alpine`; with `VERIFY_IMAGE` set to a local image, no registry is contacted.
- A daemon whose user namespace maps a single uid cannot extract images that contain other owners; build one from `scratch` (as the run above did) and pass it as `VERIFY_IMAGE`.
- Publishes on loopback only: TLS, domains and reverse proxies are out of scope because the server does not do them ([What it does not do](apps.md#what-it-does-not-do)).
- It checks the tool calls, not the console's **Apps** tab or `/api/apps`; those read the same registry the checks write, and the dashboard itself is covered by `npm test`.

# Distribution

What a user installs, how it is built, and what the owner must supply. The npm
registry publication, the MCP registry entry and the macOS/Windows matrix are
owned by the repository owner: they need the owner's accounts (see
[What the owner must supply](#what-the-owner-must-supply)). Everything below
that does not need those accounts is built and checked in this repository.

## npm package: `agent-env-mcp-server`

The package lives in `agent-env-mcp-server/`. It is a single executable,
`agent-env-mcp`, built from TypeScript into `dist/`.

```sh
cd agent-env-mcp-server
npm ci
npm run build
npm pack                 # agent-env-mcp-server-0.2.0.tgz
npm publish --dry-run    # checks name, version, files, access; needs no token
```

The archive holds 303 files and 671.6 kB (671,640 bytes packed; 2.8 MB unpacked):

- `dist/` — compiled JavaScript, `.js.map` and `.d.ts` type declarations;
- `README.md`, `CHANGELOG.md`, `LICENSE` (MIT), `mcp.example.json`, `docs/`.

It holds no `node_modules`, no `proof/` screenshots, no `.agent-env` state and no
`.env` file. `files` in `package.json` names exactly these paths, so `prepack`
rebuilds `dist/` and npm never walks the working tree.

The metadata is correct for a public release: `name` `agent-env-mcp-server`,
`version` `0.2.0`, `bin` `{"agent-env-mcp": "dist/index.js"}`, `main`
`dist/index.js`, `engines.node >=20`, `repository` with
`directory: agent-env-mcp-server`, `license` MIT, `mcpName`
`io.github.LukaszZAtos/agent-env-mcp-server`.

A global install from the archive in an empty prefix starts the binary:

```sh
npm install --global ./agent-env-mcp-server-0.2.0.tgz
agent-env-mcp --version        # agent-env 0.2.0
agent-env-mcp --help           # the command list
node scripts/probe-mcp.mjs agent-env-mcp
# MCP PROBE OK agent-env 0.2.0 tools=88 first=memory_set
```

The probe is a real MCP client over stdio: it sends `initialize` and
`tools/list` and fails when no tool comes back. CI repeats it after installing
from the archive.

The npm release itself is not published. `npm view agent-env-mcp-server version`
answers `E404` until the owner runs the release path in
[releasing](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/releasing.md).

## Container image

`Dockerfile` in the repository root builds the MCP server, not the console site:

- stage one (`node:22-alpine`) runs `npm ci` and `npm run build`;
- stage two copies only `dist/` and the production dependencies, installs them
  with `npm ci --omit=dev`, creates `/data`, and runs as the unprivileged `node`
  user (uid 1000);
- `AGENT_ENV_HOME=/data` is a volume, `AGENT_ENV_UI_HOST=0.0.0.0` and
  `AGENT_ENV_UI_PORT=4319` are fixed, and port 4319 is exposed;
- the healthcheck calls `GET /api/health` on the dashboard;
- the command is `node dist/index.js --ui --host 0.0.0.0 --port 4319`.

```sh
docker build -t agent-env .
docker run -d --name agent-env -p 4319:4319 \
  -e AGENT_ENV_UI_TOKEN="$(openssl rand -hex 32)" \
  -v agent-env-data:/data agent-env
curl -fsS http://127.0.0.1:4319/api/health
docker exec agent-env node /tmp/probe-mcp.mjs node /app/dist/index.js   # after docker cp
```

`AGENT_ENV_UI_TOKEN` is required for a usable dashboard: without it the server
creates an admin token on first start and prints it once to the log. The
health endpoint itself is public.

The image is 68,905,242 bytes (65.7 MiB), measured by `docker image inspect` in
the `Container image` job of the first successful push to `main` (`25ba478`).
Local Docker is not available in this workspace (no daemon, no root), so the
local check is the Dockerfile lint with `hadolint` (clean) and the YAML
validation of the workflow; the real build, run, `/api/health` call and MCP
probe happened in GitHub Actions on Ubuntu, and the job log shows
`MCP PROBE OK agent-env 0.2.0`, with 88 tools and `memory_set` first.

CI publishes the image to `ghcr.io/lukaszzatos/mcp-aio` on `main` only, after
the package job passes, tagged with the commit SHA and `latest`. It logs in with
`GITHUB_TOKEN` and the job's `packages: write` permission; no new secret is
added.

## GitHub Action

`.github/actions/agent-env/action.yml` is a composite action that installs the
server, starts the dashboard with the operator token, waits for `/api/health`,
runs an MCP handshake, and exports the environment for the next steps.

```yaml
- uses: actions/checkout@v7
- id: agent-env
  uses: LukaszZAtos/mcp-aio/.github/actions/agent-env@main
  with:
    token: ${{ secrets.AGENT_ENV_UI_TOKEN }}
    home: ${{ runner.temp }}/agent-env-home
- run: curl -fsS "${{ steps.agent-env.outputs.url }}/api/health"
```

Inputs: `version` (npm version, default `0.2.0`), `tarball` (a local `.tgz`
instead of the registry), `home` (default `$RUNNER_TEMP/agent-env-home`),
`token` (required, `AGENT_ENV_UI_TOKEN`), `port` (default `4319`). Outputs:
`version`, `url`, `home`. The action writes `AGENT_ENV_HOME`,
`AGENT_ENV_UI_TOKEN`, `AGENT_ENV_UI_HOST` and `AGENT_ENV_UI_PORT` to
`$GITHUB_ENV` for later steps.

`Distribution` workflow proves it: the `Composite action` job downloads the
tarball built by the previous job, uses the action exactly as a user would, and
checks the output and the health endpoint. The `Container image` job builds,
runs and probes the image.

## What the owner must supply

1. **npm publication.** Run the tag path in `agent-env-mcp-server/docs/releasing.md`:
   either register this workflow as the package's trusted publisher on npmjs.com
   (then `v0.2.0` publishes with OIDC and no secret), or, for the first release,
   add `NPM_TOKEN` in the repository secrets. Then `npm view
   agent-env-mcp-server version` returns a version and the README `npx` lines
   start to work.
2. **MCP registry entry.** The `mcpName` is `io.github.LukaszZAtos/agent-env-mcp-server`;
   publishing to the official registry needs a GitHub-authenticated `mcp-publisher`
   session for that namespace and the package already on npm (step 1).
3. **Container visibility.** The first pushed image is private by default on
   ghcr.io; make the package public in the package settings if anonymous pulls
   are wanted.
4. **Storage and live checks.** The full B5 acceptance also asks for a macOS and
   a Windows job and a real-host install check; those runners and accounts are
   the owner's, and the workflow here runs Ubuntu only.

## Which profile to connect (R447, measured 2026-12-22)

Hosts pick a profile with `?profile=<id>` on the remote URL (or `--profile <id>`
for local stdio). **Every tool the host lists is paid for before the first
question:** the host loads the whole `tools/list` into the model context before
the conversation starts, whether or not any tool is called. Connect the
cheapest profile that fits the job:

| Profile | Connect it when | Tools | Pages | JSON chars | Est. tokens | Description chars |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | Hosts with a small context budget, or routed discovery | 5 | 1 | 9080 | 2270 | 1538 |
| `minimal` | Daily coding work with the smallest useful core set | 22 | 1 | 45836 | 11459 | 5090 |
| `coding` | Daily coding work: files, tests and sandboxes | 40 | 1 | 74046 | 18512 | 10345 |
| `orchestrator` | Multi-step work across tasks and agents | 62 | 1 | 140746 | 35187 | 16482 |
| `research` | Research: search, RAG, web and sources | 181 | 1 | 313794 | 78449 | 53760 |
| `ops` | Operations, hosting and governance | 229 | 1 | 395768 | 98942 | 68231 |
| `full` | Only when a host really needs everything | 397 | 1 | 733947 | 183487 | 114630 |

Measured 2026-12-22 from the real `/mcp` `tools/list` on every profile; token
estimate is `ceil(jsonChars / 4)`. Reproduce from `console/` with
`npx tsx scripts/profile-token-cost.mts --write` (all profiles) or one profile
with the profile flag `npx tsx scripts/profile-token-cost.mts --profile gateway`;
the full `npx tsx scripts/agent-ux-bench.mts` run also refreshes the report.
Full report and site-readable JSON:
[console/docs/profile-token-cost.md](../console/docs/profile-token-cost.md) and
[src/profile-token-cost.generated.json](../src/profile-token-cost.generated.json).

**Downside of `gateway`:** it needs `tool_search` called first, so it costs one
extra round trip per unfamiliar tool.

## Verification in this repository

| Check | Where | Result |
| --- | --- | --- |
| `npm pack`, archive contents, no state | `Distribution` / `npm tarball` | CI |
| `npm publish --dry-run` | `Distribution` / `npm tarball` | CI |
| install from the archive, `--version`, `--help`, MCP probe | `Distribution` / `npm tarball` | CI |
| Dockerfile lint | local `hadolint` | clean |
| image build, run, `/api/health`, MCP probe | `Distribution` / `Container image` | CI on `main` |
| action installs and starts the server | `Distribution` / `Composite action` | CI |

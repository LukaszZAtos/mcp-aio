# R388: install on every host, from clean — proof

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.73` (no version bump in R388). No publish, tag or force push. The RAG code
and the memory gate were not touched.

## 1. Install matrix script

New: `console/scripts/install-matrix.mjs`. It runs from a throwaway directory
with an isolated `HOME` and an empty npm cache (`npm_config_cache` points inside
the temporary root):

- `npx -y mcp-aio@0.1.73 --help`
- `docker run --rm mcp-aio-console:ci --help` only when that image already
  exists in the same job; otherwise it prints `SKIP` with the reason and exits 0
- for each of the 20 hosts, the generated `config <host> --oauth` and
  `config <host>` blocks, parsed with a strict JSON parser for JSON hosts and a
  strict TOML parser for Codex and Grok Build (and exact host-syntax checks for
  Google Goose / Hermes YAML, the MCP Inspector CLI command and the Postman /
  Microsoft 365 Copilot portal URL blocks)
- the generated table must match the table between the `install-matrix` markers
  in `console/docs/hosts/README.md`; a drift is a failure

It prints one `OK`, `FAIL` or `SKIP` line per row and the full table at the end.

### Public npm availability

`mcp-aio@0.1.73` is not published on npm (the registry answers `E404`; the
owner publication step is documented in `docs/distribution.md`). The exact
requested npx command was run in the clean directory and its result is reported
as `SKIP ... public npm answered E404 (package is not published)`. The script
then runs the same clean npx machinery against the packed local standalone
server tarball (`agent-env-mcp-server-0.2.0.tgz`) so the executable path is
still proved without a cache or a checkout install.

### Generator fix

Changed: `console/agent-env-mcp-server/src/config-snippets.ts`. `config
openclaw` and `config opencode` without `--oauth` now render the local
`mcpServers` `node` command line, as their host pages already documented. With
`--oauth` they still render the remote `mcp.servers` entry and URL. The
regression check was added to the existing `console/tests/host-smoke.test.ts`
suite (no new suite file).

### Full table

| Target | Local command | Remote URL | Config format |
| --- | --- | --- | --- |
| npx | npx -y mcp-aio@0.1.73 --help | - | npm/npx |
| docker | docker run --rm mcp-aio-console:ci --help | - | docker |
| claude-code | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| codex | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | TOML |
| cursor | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| vscode | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| windsurf | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| gemini-cli | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| copilot-cli | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| goose | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | YAML |
| inspector | npx @modelcontextprotocol/inspector --cli --transport http --server-url https://your-server.example/mcp?profile=gateway --method tools/list | https://your-server.example/mcp?profile=gateway | CLI |
| claude-desktop | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| zed | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| continue | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| hermes | - | https://your-server.example/mcp?profile=gateway | YAML |
| kiro | - | https://your-server.example/mcp?profile=gateway | JSON |
| openclaw | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| opencode | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| antigravity | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| grok-build | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | TOML |
| postman | - | https://your-server.example/mcp?profile=gateway | app/portal |
| microsoft-365-copilot | - | https://your-server.example/mcp?profile=gateway | app/portal |

### Local run results

Command:

```sh
node console/scripts/install-matrix.mjs
```

Output (temporary tarball path shortened for the proof):

```text
SKIP npx -y mcp-aio@0.1.73 --help: public npm answered E404 (package is not published)
OK npx -y file:<temp>/agent-env-mcp-server-0.2.0.tgz --help: local tarball printed help (public mcp-aio@0.1.73 is unavailable)
SKIP docker run --rm mcp-aio-console:ci --help: docker daemon is not present
OK claude-code: JSON config parsed; local command + remote URL
OK codex: TOML config parsed; local command + remote URL
OK cursor: JSON config parsed; local command + remote URL
OK vscode: JSON config parsed; local command + remote URL
OK windsurf: JSON config parsed; local command + remote URL
OK gemini-cli: JSON config parsed; local command + remote URL
OK copilot-cli: JSON config parsed; local command + remote URL
OK goose: YAML config parsed; local command + remote URL
OK inspector: CLI config parsed; local command + remote URL
OK claude-desktop: JSON config parsed; local command + remote URL
OK zed: JSON config parsed; local command + remote URL
OK continue: JSON config parsed; local command + remote URL
OK hermes: YAML config parsed; remote URL
OK kiro: JSON config parsed; remote URL
OK openclaw: JSON config parsed; local command + remote URL
OK opencode: JSON config parsed; local command + remote URL
OK antigravity: JSON config parsed; local command + remote URL
OK grok-build: TOML config parsed; local command + remote URL
OK postman: app/portal config parsed; remote URL
OK microsoft-365-copilot: app/portal config parsed; remote URL
OK docs table: console/docs/hosts/README.md matches the generated install matrix table
SUMMARY passed=22 failed=0 temp=removed
```

The 20 host rows all passed. The two skipped rows are the requested public
`mcp-aio@0.1.73` npx row (not published; E404) and the Docker row (no daemon in
this workspace). The local tarball npx fallback passed.

## 2. CI job

Changed: `.github/workflows/ci.yml`. New job `Host install matrix` (id
`install-matrix`), next to the packed-tarball distribution job, runs on Ubuntu
with Node 22:

- installs `console/` with `npm ci` and builds the console CLI with
  `npm run build:server`
- installs `agent-env-mcp-server/` with `npm ci` for the local tarball npx
  fallback
- runs `node console/scripts/install-matrix.mjs`

The job does not build a container image, so the Docker rows print `SKIP` with
the reason and exit 0. The npx rows and the 20 config rows run.

Manual dispatch on `main` (head `0d3491c5`): run
https://github.com/LukaszZAtos/mcp-aio/actions/runs/50628325134.

- Job `Host install matrix`:
  https://github.com/LukaszZAtos/mcp-aio/actions/runs/50628325134/job/156224427492
  — completed **success**.
- Step `Run the clean install matrix` printed `SUMMARY passed=22 failed=0
  temp=removed` with the same 20 host `OK` lines and docs-table `OK` line.
- CI rows: the requested public npx row printed `SKIP ... public npm
  answered E404 (package is not published)`; the local tarball npx fallback
  printed `OK`; the Docker row printed `SKIP ... image mcp-aio-console:ci was
  not built in this job` (Docker ran no image in this job and exited 0).

Dispatch run result: overall **success**; all 22 CI jobs completed success,
including `Operator console` (the memory recall gate was green on this
upstream head) and `Host install matrix`. Check-runs for head `0d3491c5`: 52
total, 50 success, 2 failure. The two failures are the known site checks
`Page against the repository` and `Deploy production site` (deploy credential),
in the push `Site version` run. The matching push CI run `50628295968` also
completed success, including `Host install matrix`
(https://github.com/LukaszZAtos/mcp-aio/actions/runs/50628295968/job/156221135820).

## 3. Gates

Local gates for R388:

- `npm test` (console, 88 suites): exit 0
- `npm run lint` (console): exit 0 (`tsc --noEmit`)
- `npm run build` (console): exit 0 (`dist` and `dist-server` written)
- `npm run verify:docs` (`agent-env-mcp-server`): exit 0
- `MCP_AIO_DIR=. npm run check:facts` (root): exit 0, 0.1.73 with 400 tools in
  53 groups, 88 suites, 7 profiles
- `npm run verify:generated` (console): exit 0, 8/8 artifacts fresh
- `npm run security:scan` (console): exit 0, high=0 medium=111 files=372
  packages=394 surfacePin=match surfaceManifest=match
- `npm run i18n:gate` (console): exit 0

The RAG code and memory recall gate were not touched. The two known site
checks (`Page against the repository`, `Deploy production site`) stay red on
the missing deploy credential; they were left alone.

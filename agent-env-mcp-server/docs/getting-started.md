# Getting started

Ten minutes from a packed tarball to an agent that remembers — and a dashboard that shows what it did.

Every command in steps 3–7 was run against the packed tarball, installed in an empty directory outside this repository, and the `npx` route in step 2 is checked in CI against that same tarball. Until 0.2.0 reaches npm, the working route in step 2 is the checkout half of its block; step 3 is the source-checkout route to the console.

## 1. Requirements

- Node.js 20 or newer (`node --version`)
- A shell: `bash` on Linux/macOS, `powershell.exe` on Windows
- An MCP host: Claude Code, Claude Desktop, Cursor, VS Code with Copilot agent mode, or your own client
- Optional, for `browser_*`: a Chromium-family browser ([Browsing pages](browser.md#what-it-needs))
- Optional, for `app_*`: Docker with a running daemon ([Hosting apps](apps.md#requirements))

## 2. Install: the checkout today, `npx` after the release

**0.2.0 is packed and tested, not on npm.** `npx agent-env-mcp-server …` answers `E404` until the release is published; the checkout half of the block below is the working route today and runs the same executable. After publication, `npx` fetches the package from npm into its cache and runs the single executable the package declares, so nothing is installed globally and nothing is cloned. Node.js 20 or newer is all it takes.

```sh
# today, from this repository
cd agent-env-mcp-server
npm ci
npm run build
node dist/index.js --version           # agent-env 0.2.0
node dist/index.js --check             # what this machine can run
node dist/index.js --ui                # the dashboard from step 7

# after the npm release is published
npx agent-env-mcp-server --version     # agent-env 0.2.0
npx agent-env-mcp-server --check       # what this machine can run
npx agent-env-mcp-server --ui          # the dashboard from step 7
```

Every command in the steps below has both forms — `node dist/index.js <flag>` from `agent-env-mcp-server/`, and `npx agent-env-mcp-server <flag>` once the release is on npm (`--print-host-config all`, `--token-create`, `--print-config`). A host can start the published server without a path at all:

```json
{
  "mcpServers": {
    "agent-env": {
      "command": "npx",
      "args": ["-y", "agent-env-mcp-server"],
      "env": {
        "AGENT_ENV_HOME": "/absolute/path/agent-data",
        "AGENT_ENV_WORKSPACE_DIR": "/absolute/path/your-project"
      }
    }
  }
}
```

`-y` skips the one-time install prompt, which a host cannot answer. This route needs the release on npm (`npm view agent-env-mcp-server version`, `E404` today); until then use the `node` snippet from step 9, which points at the `dist/index.js` you built, and step 5 installs the packed tarball if you want it outside the checkout.

## 3. Quickstart from this checkout

The console needs no MCP host, no Docker and no browser: Node.js 20 or newer and npm are enough. From `agent-env-mcp-server/`:

```sh
npm ci                 # installs exactly what package-lock.json records
npm run build          # tsc -> dist/

mkdir -p .agent-env
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex')+'\n')" > .agent-env/ui-token
chmod 600 .agent-env/ui-token

AGENT_ENV_UI_TOKEN="$(cat .agent-env/ui-token)" node dist/index.js --ui
```

`AGENT_ENV_UI_TOKEN` is a fixed admin token: the server reads it from the environment, never from the file, and does not store it in `tokens.json`. Keep the value in `.agent-env/ui-token` (mode `0600`, ignored by git) so the same token survives restarts; any path works as long as the command above reads it.

Open `http://127.0.0.1:4319`. Before authentication the page shows the **Connect** gate; paste the token from the file. You then land on Overview, which requests `/api/me`, `/api/overview` and `/api/capabilities` on that origin.

On PowerShell the same three steps are:

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | Set-Content -NoNewline -Encoding ascii .agent-env/ui-token
$env:AGENT_ENV_UI_TOKEN = Get-Content .agent-env/ui-token
node dist/index.js --ui
```

If you would rather not use a fixed token, omit `AGENT_ENV_UI_TOKEN`. A first start with no admin token in `./.agent-env/tokens.json` prints one token once — save it, because only its hash is stored. If it is lost, mint another with `--token-create "dashboard" --role admin` or delete `tokens.json` and restart `--ui`.

### Host, port and proxies

`--host` and `--port` apply to this run and override `AGENT_ENV_UI_HOST` and `AGENT_ENV_UI_PORT`:

```sh
AGENT_ENV_UI_TOKEN="$(cat .agent-env/ui-token)" node dist/index.js --ui --host 0.0.0.0 --port 3000
```

A dev preview, port-forward or reverse proxy has to reach the process, so it must bind `0.0.0.0` (the default `127.0.0.1` is loopback only). Open the proxy's origin, not `localhost`. Some dev previews forward only one reserved port; start the console on that port (`--port 3000` above) instead of the default 4319. The page and its `/api/*` calls are same-origin, so they follow the proxy, but the token is kept in `sessionStorage`, which is per origin: the proxy hostname, `localhost:4319` and `127.0.0.1:4319` each need the token pasted once. Keep the console private — the token is its only gate.

## 4. Build the package (once, from this repository)

```sh
cd agent-env-mcp-server
npm install
npm pack
```

`npm pack` writes `agent-env-mcp-server-0.2.0.tgz` (186 files, ~478 kB): `dist/`, `docs/`, `README.md`, `CHANGELOG.md`, `LICENSE`, `mcp.example.json`. It builds `dist/` first through `prepack`, so the tarball always matches the source it was packed from.

## 5. Install it in a clean folder

```sh
mkdir -p "$HOME/agent-env"
cd "$HOME/agent-env"
npm init -y
npm install /path/to/agent-env-mcp-server-0.2.0.tgz
```

The tarball brings its own runtime dependencies (`@modelcontextprotocol/server`, `zod`). Nothing else from this repository is needed or reachable — the installed copy runs from its own `node_modules`.

## 6. Check the installed package

```sh
cd "$HOME/agent-env"
./node_modules/.bin/agent-env-mcp --version
./node_modules/.bin/agent-env-mcp --help
./node_modules/.bin/agent-env-mcp --check
./node_modules/.bin/agent-env-mcp --print-config
./node_modules/.bin/agent-env-mcp --print-host-config all
./node_modules/.bin/agent-env-mcp --token-create "my-agent"
./node_modules/.bin/agent-env-mcp --token-list
```

Expected: `agent-env 0.2.0`, the usage text, a `--check` report naming the browser, Docker and every toolchain it found (`result ok` when `AGENT_ENV_REQUIRED_TOOLS` are present), the resolved roots (pointing at `$HOME/agent-env/.agent-env`), registration snippets for Claude Code, Claude Desktop, Cursor, VS Code and generic JSON, and one token shown once (then listed by id and prefix, never by secret).

`--check` is also available to the agent as `env_check`, which returns the same list as JSON with an install hint per missing tool. Add `--json` for machine-readable output, and set `AGENT_ENV_REQUIRED_TOOLS=node,npm,git,browser` to make it fail when one of those is absent.

`npx --no-install agent-env-mcp --version` works from that folder too, because the package declares a `bin`.

### Contributors: run the test suite from the source checkout

```sh
cd agent-env-mcp-server
npm test        # build + 555 end-to-end checks over stdio, HTTP, Docker hosting, Cloudflare Pages and DNS, the browser, web_fetch, secrets and redaction, the plan, shared knowledge, imports and the first-run path
```

`npm test` builds and runs `scripts/smoke.mjs`, which starts the server over stdio and exercises every tool group, the resources and the `briefing` prompt, then starts the dashboard on a free port and checks its page, its auth and its API — all against a temporary home directory. To run the same suite against an installed copy instead of `dist/`:

```sh
AGENT_ENV_MCP_BIN="$HOME/agent-env/node_modules/agent-env-mcp-server/dist/index.js" \
  node scripts/smoke.mjs
```

To prove the pages above rather than the checkout, `npm run verify:install` packs this build, installs the tarball into an empty temporary folder with its dependencies from the registry, and then runs every documented step against that installed copy — the CLI, the host snippet, a stdio session, `AGENT_ENV_TOOL_GROUPS` and the dashboard — asserting the output the pages quote. It needs npm registry access, so it is not part of `npm test`; the packed-tarball job in CI runs it on every push, and `.github/workflows/release.yml` runs it before `npm publish`, so the version a tag names is installed and walked the way a reader would before it reaches the registry.

## 7. Start the dashboard

```sh
cd "$HOME/agent-env"
./node_modules/.bin/agent-env-mcp --ui
```

Open `http://127.0.0.1:4319`. With no data yet, this first start creates `./.agent-env` in the package folder and prints an admin token once; paste it into the Connect form. Tokens are stored hashed, so that is the only chance to copy it — a later start prints no secret. Missed it? `./node_modules/.bin/agent-env-mcp --token-create "dashboard" --role admin`.

```
agent-env console 0.2.0
  url        http://127.0.0.1:4319
  admin      created now, shown once below
  token      aenv_1a2b3c4d_5e6f…
```

The console reads the same files the MCP server writes, so it works while a session is running: overview, live traces, analysis, handovers, tokens, memory, skills and sources. `--port 5000` moves it, `--host 0.0.0.0` exposes it for a proxy or port-forward, and it lays out down to a phone-width window. For a fixed token that survives restarts, and for proxy origins, see the quickstart above and [Dashboard](dashboard.md#first-start-from-nothing).

The **Sources** tab lists the skill and tool catalogs and can browse one and import a skill without an agent: press **browse** on `anthropics-skills`, then **import** next to a skill. That is the same path as the `skill_browse` and `skill_import` tools, and the imported folder records its `source` and `source_url`. Importing from the console needs an `admin` token; a scoped agent token can read a listing but not write to the library.

## 8. Point it at your project

The server needs two things: where your project lives, and where it keeps its own data. Both are environment variables with defaults:

| Variable | Default | Set it to |
| --- | --- | --- |
| `AGENT_ENV_WORKSPACE_DIR` | current directory | the project the agent should edit |
| `AGENT_ENV_HOME` | `./.agent-env` | a stable data folder, e.g. `$HOME/agent-env/data` |

Most people want `AGENT_ENV_HOME` outside the project (so it survives `git clean`) and `AGENT_ENV_WORKSPACE_DIR` on the project. `--print-host-config` writes both into the snippet it prints, resolved to absolute paths.

## 9. Register with your host

Print the exact snippet for yours:

```sh
./node_modules/.bin/agent-env-mcp --print-host-config claude-code
./node_modules/.bin/agent-env-mcp --print-host-config cursor
./node_modules/.bin/agent-env-mcp --print-host-config vscode
./node_modules/.bin/agent-env-mcp --print-host-config claude-desktop
./node_modules/.bin/agent-env-mcp --print-host-config json
```

Claude Code, in one line:

```sh
claude mcp add agent-env -- node "$HOME/agent-env/node_modules/agent-env-mcp-server/dist/index.js"
```

Then restart the host (or reload its window) and check that `agent-env` appears in its MCP server list. Details per host: [Integrations](integrations.md).

## 10. First session

For one host and one path, with the exact registration line, the real output of each step and the two failures worth telling apart, follow [First session](first-session.md) instead of this section.

In a fresh chat, ask the agent to run `env_overview`. It returns the resolved roots, what memory, skills, handovers, tasks and traces already exist, the workspace top level and the active limits.

Then walk through the loop this server exists for:

1. **Learn something.** "Save to memory that this project is Bun + Vite and deploys to Workers."
   → `memory_set {key: "project/stack", value: "...", tags: ["project"]}`
2. **Recall it later.** In a new session: "What stack does this project use?"
   → `memory_search {query: "stack"}` then `memory_get {key: "project/stack"}`
3. **Keep a procedure.** "Turn what we just did into a skill called release-checklist."
   → `skill_create {name, description, instructions}`; next time the agent runs `skill_list` and finds it.
4. **Work on the project.** "Read package.json and add a test script."
   → `fs_read`, then `fs_edit` with an exact anchor.
5. **Run it.** "Run the tests."
   → `sandbox_exec {command: "npm test", workdir: "workspace"}`
6. **Read the source of truth.** "Fetch the migration guide and follow it."
   → `web_fetch {url: "https://…"}` returns the title, the text and absolute links without a browser, so a docs page or a JSON API costs a fraction of a rendered page. `browser_open` stays the tool for pages that need JavaScript or a login.
7. **Use a key without seeing it.** "Store this API token and call the endpoint with it."
   → `secret_set {name: "demo-key", value: "…"}` returns only the length; `http_request {url, headers: {authorization: "Bearer {{secret:demo-key}}"}}` sends the real value and prints `«redacted:demo-key»` where the answer echoes it. `secret_list` shows the name, never the value.
8. **Keep the plan.** "Put the rest of the job on the plan."
   → `task_add {title, note}` and `task_update {id, status: "doing"}` keep one list across context windows; `task_list` opens with the counts, and the console's **Tasks** tab shows the same list.
9. **Host what you built.** "Run it in Docker on port 3000 and give me the URL."
   → `app_deploy {name: "preview", project: "webapp", port: "3000"}` returns `url`, `status` and the container name; `app_list`, `app_logs` and `app_control` manage it, and the URL appears on the console's **Apps** tab. Needs a running Docker daemon; see [Hosting apps](apps.md).
10. **Close the loop.** "Before you stop, write a handover."
   → `handover_save {title, summary, done, next, blockers}`; the next session opens with it, and the dashboard shows it next to the traces of every call that produced it.

## 11. Where the data lands

With the defaults, after those steps:

```
.agent-env/
  memory/project-stack.json
  skills/release-checklist/SKILL.md
  sandbox/
  traces/events.jsonl            # every tool call, one JSON line each
  handovers/s_mx6inl_9a1b2c.json # the session handover
  tasks.json                     # the shared plan
  secrets.json                   # AES-256-GCM ciphertext, mode 0600
  secrets.json.key               # the generated key, mode 0600, never inside secrets.json
  tokens.json                    # hashes and scopes, never the secrets
```

Plain JSON and Markdown. Back it up with `tar`, read it with `cat`, delete it with `rm`. Nothing is hidden in a database.

## Next

- [First session](first-session.md) — register, open a briefing, save and read a note, leave a handover, and what a failed registration looks like
- [Dashboard](dashboard.md) — the console, tokens, traces, handovers and the HTTP API
- [Configuration](configuration.md) — every variable and how to keep one memory across several projects
- [Hosting apps](apps.md) — Docker: build, run, compose, logs, cleanup
- [Tool reference](tools.md) — the full contract of each of the 88 tools
- [Imported skills and tools](sources.md) — pull a skill from a public repository, or find an MCP server to register
- [Security](security.md) — read this before pointing the sandbox at anything important

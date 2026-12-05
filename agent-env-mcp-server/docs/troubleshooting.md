# Troubleshooting

## The host does not list the server

**Symptom:** `agent-env` is missing from Claude Code / Claude Desktop / Cursor after adding the config.

- Check the path is absolute and exists: `ls /path/to/agent-env-mcp-server/dist/index.js`. If `dist/` is missing, run `npm run build`.
- Check the config file's shape: hosts that use `mcpServers` (Claude, Cursor) versus VS Code's `servers`.
- Restart the host, or reload its window. Most hosts read MCP config only at startup.
- Claude Code: `claude mcp list` shows what it loaded and the command it will run.
- Run the server by hand to separate "config" from "server":

```sh
node dist/index.js --print-config
printf '' | node dist/index.js    # should print one line to stderr and exit
```

## A tool is missing from `tools/list`

**Symptom:** the agent sees `memory_set` but not `pages_deploy`, and its call fails as an unknown tool.

**Cause:** `AGENT_ENV_TOOL_GROUPS` is set in the host's environment and that group is not in the list. This is a filter, not a failure: `tools/list` carries only the groups named there.

**Fix:** call `env_overview` and read `tools.exposed`, `tools.groups` and `tools.hidden_groups`, then add the group to the variable and restart the server. Keep the `environment` group in the list, or `env_overview` is hidden too and the check is `--print-config`. `AGENT_ENV_TOOL_GROUPS=all` (or removing it) exposes everything. A misspelled group name is a different case: the process refuses to start and prints `unknown group(s) in AGENT_ENV_TOOL_GROUPS` with the real names.

## `Cannot find module` on start

The build did not run or was cleaned. `npm install && npm run build` inside `agent-env-mcp-server/`. Dependencies are not committed.

## Server exits immediately with a stack trace on stderr

`bootstrap()` catches startup failures and prints the stack to stderr. Read the host's MCP log (Claude Desktop: `~/Library/Logs/Claude/mcp-server-agent-env.log`, Windows `%APPDATA%\Claude\logs`) or run it in a terminal to see the message.

Most common causes:

- Node older than 20 (`node --version`)
- `AGENT_ENV_*` pointing at a path that cannot be created (permissions)
- A packaged install missing `node_modules`: install the tarball with `npm install -g`, not by copying `dist/` alone

## `Error: "../…" escapes /path/to/root`

Working as intended: every path must be relative to its root. Rewrite the path:

- workspace files: `src/index.ts`, not `/home/you/project/src/index.ts`
- sandbox files: `build/out.txt` with `workdir: "sandbox"`
- to reach the other root, switch `workdir` in `sandbox_exec` or use the right tool group

## `Error: "find" does not appear in …`

`fs_edit` needs an exact anchor. Re-run `fs_read` for that file and copy the line including its indentation. Anchors are literal strings, not regular expressions — for pattern work use `fs_grep` to locate, `fs_read` to read, `fs_edit` to change.

## `sandbox_exec` returns `exit_code: 127`

The command was not found. Check the tool is on `PATH` inside the sandbox: `sandbox_exec {command: "echo $PATH"}`. `HOME` points inside the sandbox, so a binary installed to `~/.local/bin` in the real home is not there — put it on the workspace or pass an absolute path.

## `timed_out: true`

The command exceeded `timeout_ms` (default 30 s) and the process group was killed.

- Raise it for this call: `{ "timeout_ms": 180000 }` (max 300000).
- Raise the default: `AGENT_ENV_COMMAND_TIMEOUT_MS=180000`.
- For genuinely long jobs, start them detached inside the sandbox and poll a log file:

```sh
sandbox_exec { "command": "nohup npm run build > build.log 2>&1 &" }
sandbox_exec { "command": "tail -n 20 build.log" }
```

## Output ends with `characters truncated`

The result hit `AGENT_ENV_MAX_OUTPUT_CHARS` (default 20 000) and the middle was dropped. Narrow the command (`head`, `grep`, `--reporter=dot`), or raise the cap.

## Memory or skills are empty after restarting

The store directory moved. Each host config has its own `AGENT_ENV_HOME`; if one session used `./.agent-env` (relative to a different project directory) the data is there, not in `~/agent-data`. Run `env_overview` or `node dist/index.js --print-config` in the same configuration the host uses to see the resolved path.

## Two sessions disagree about a note

Last write wins. Each `memory_set` replaces the whole value unless `mode: "append"` was used. For concurrent agents, give each a distinct key namespace (`task/<agent-id>/…`) or append instead of overwriting.

## `Refusing to run this command: it looks like it would …`

The destructive-command guard matched. Narrow the command to paths inside the sandbox or workspace. Only if you are certain, set `AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1` and accept that the guard is off for every command afterwards.

## `EACCES` / `Permission denied`

The process user cannot touch that path. Fix ownership of the data directory (`chown -R $(id -u) …`) or point `AGENT_ENV_HOME` somewhere writable. The tools report `EACCES` as a plain error rather than swallowing it.

## The dashboard does not start

- `EADDRINUSE`: the port is taken. `--port 0` picks a free one and prints it, or pass another port.
- It prints one line and exits: read the stack trace above it — usually `AGENT_ENV_HOME` is not writable.
- The page loads but every tab says 401: the token is wrong or revoked. Mint a new admin token with `node dist/index.js --token-create "dashboard" --role admin`, or delete `tokens.json` and restart `--ui` to get a fresh token printed once.
- The page loads but Tokens says "not an admin token": you signed in with an agent token. Agent tokens cannot create or revoke tokens by design.
- A tab says 403: the token is missing that scope. Create one with `--scopes …` including it.

## The page loads but every tab says 401 after the URL or port changed

`sessionStorage` is per origin, and the console keeps its token there. `localhost:4319`, `127.0.0.1:4319`, a different `--port` and a proxy hostname are different origins: paste the token again on the new one.

To stop depending on the one-time print, keep a fixed admin token in a file and pass it at start:

```sh
mkdir -p .agent-env
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex')+'\n')" > .agent-env/ui-token
chmod 600 .agent-env/ui-token
AGENT_ENV_UI_TOKEN="$(cat .agent-env/ui-token)" node dist/index.js --ui --host 0.0.0.0 --port 3000
```

`AGENT_ENV_UI_TOKEN` is what authenticates; `.agent-env/ui-token` is only where the value is kept (mode `0600`, ignored by git). The server never reads that file. If the console is behind a dev preview or reverse proxy, open the proxy's origin and paste the token there.

## The first start printed no token

The `token` line appears **only** when `$AGENT_ENV_HOME/tokens.json` has no active admin token. A second start of the same home prints `admin  already stored (create one with --role admin if lost)` and no secret — that is the documented behaviour, not a failure. Two ways forward:

```sh
node dist/index.js --token-create "dashboard" --role admin   # mint another admin token
rm "$AGENT_ENV_HOME/tokens.json"                             # or reset every token, then restart --ui
```

If you started `--ui` from a different directory than usual, you are looking at a different home: `AGENT_ENV_HOME` defaults to `./.agent-env` **relative to the current directory**, and the banner prints the resolved `roots` lines — compare them with `--print-config` run the same way the service starts.

## I lost the admin token

Only the hash is stored, so it cannot be recovered. Delete `$AGENT_ENV_HOME/tokens.json` (this revokes every token) and restart `--ui`; a new admin token is printed once. Or keep `--token-create "recovery" --role admin` handy without deleting anything.

## The dashboard shows no traces

Traces are written by the MCP server, not by the dashboard. Check that a session actually ran with the same `AGENT_ENV_HOME` the dashboard uses (`--print-config` prints it) and look at `$AGENT_ENV_HOME/traces/events.jsonl`. A session writes `session-start` on boot, so an empty file means the host never started this server, or started it with a different home.

## Traces stop at 5000 events

`AGENT_ENV_TRACE_RETENTION` (default 5000) keeps the log bounded: older events are dropped on the next read. Raise it before a long investigation, and export the JSONL file if you need a permanent record.

## Analysis says a session has no handover

That is the point of the tab. Call `handover_save` in that session (or POST `/api/handovers` with the session id) and the warning disappears.

## Docker is not reachable

`app_list` (and any `app_deploy`) reports `Docker is not reachable` with Docker's own message and a hint. Work through it in order:

1. `docker info` in the same shell as the server. If that fails, the daemon is down or not installed — start Docker Desktop, `sudo systemctl start docker`, or install Docker.
2. If `docker info` works but the server does not, the server runs as a different user. On Linux add that user to the `docker` group (`sudo usermod -aG docker $USER`, then log out and back in) or point `AGENT_ENV_DOCKER` at a wrapper.
3. `podman`, rootless Docker and remote daemons work through the CLI too: set `AGENT_ENV_DOCKER="podman"` or `DOCKER_HOST=ssh://…` in the host's environment. A missing CLI comes back as `The Docker CLI "docker" was not found on PATH`, which means the host's `PATH` is not the shell's.

## `docker build failed` from `app_deploy`

The error carries the last lines of the build. Reproduce with the full log:

```sh
sandbox_exec { "command": "docker build -t try -f webapp/Dockerfile webapp", "workdir": "workspace" }
```

Common causes: the Dockerfile copies a path that does not exist; `node_modules` is copied without a `.dockerignore` (slow, sometimes failing); a base image for another architecture.

## `port is already allocated`

The host port you pinned is taken. Drop the host half — `port: "3000"` instead of `"8080:3000"` — and Docker picks a free one, with the URL read back from `docker port`. The same applies after a crash left a container behind: `app_list` shows it, `app_remove` clears it.

## The app is `running` but the page is blank

`app_logs name="…"`. In order of likelihood:

- the app listens on `127.0.0.1` inside the container, so nothing reaches it from outside — bind to `0.0.0.0` in the app;
- it listens on a different port than the one published — check `EXPOSE` and the `port` you passed;
- the image is `linux/amd64` on an arm64 machine (`exec format error` in the logs);
- it needs a start-up second: use `health_path` with `wait_ms: 20000`.

## `app_remove` says the app is gone but `docker ps` still shows it

The registry and Docker drifted (a renamed container, an edited `apps.json`, a second machine). Remove it directly: `docker rm -f agent-env-<name>`. Every managed container is labeled, so `docker ps -a --filter label=agent-env.managed=1` lists them all.

## Nothing is hosted after a reboot

The default `restart_policy: "unless-stopped"` only keeps a container up while the Docker daemon runs. If the daemon does not start on boot, neither do the apps; start Docker or use a compose file with `restart: unless-stopped` and a service manager for the daemon.

## `browser_open` says no browser was found

The tools drive a browser binary; nothing is bundled. Run `node dist/index.js --check` — it prints the exact install command for your platform and where it looked. Install Chromium, Chrome, Edge or Brave, or point `AGENT_ENV_BROWSER` at the executable (`--version` must work). A browser whose libraries are missing from the system (slim container, no root) still works: unpack the `.deb` packages and set `LD_LIBRARY_PATH`, exactly as in [Running without root](browser.md#running-without-root).

## `browser_open` times out or renders nothing

1. Raise `AGENT_ENV_BROWSER_TIMEOUT_MS` (default 30000) or give the page more time with `wait_ms`.
2. Check the app is listening: `status: null` with an HTTP error means nothing answered, which is an app problem, not a browser one — `app_logs` next.
3. A blank screenshot of a working page usually needs a higher `wait_ms`.

## `--check` reports missing tools

That is the report, not a failure: `result ok` means every tool in `AGENT_ENV_REQUIRED_TOOLS` is present, and each missing optional tool carries an install hint. Set `AGENT_ENV_REQUIRED_TOOLS=node,npm,git,browser,docker` to make CI fail when one of those is absent, and use `--json` to parse the result.

## A source cannot be reached

`skill_browse` reports failures per source, so a broken source does not fail the call: read `sources[].error`.

| Message | Cause and fix |
| --- | --- |
| `answered 404` | Wrong `owner/repo`, `path` or `ref`. Check the folder in a browser; a private repository needs `AGENT_ENV_GITHUB_TOKEN`. |
| `answered 403` / `429` | GitHub's 60-requests-an-hour limit for anonymous calls. Set `AGENT_ENV_GITHUB_TOKEN` (5000/hour), or wait. |
| `"…" is not a repository` | `github` wants `owner/repo`; a GitLab, Gitea or Enterprise host is `kind: "git"`. |
| `git clone failed` | The URL needs credentials, the host is unreachable, or git is not installed. Try the clone by hand; a private repository needs an SSH agent or a credential helper, and `GIT_TERMINAL_PROMPT=0` means it fails instead of asking. |
| `No answer from … within 30000 ms` | Raise `AGENT_ENV_FETCH_TIMEOUT_MS`, or check the network. |
| `No skill "…"` | Browse first: names come from the SKILL.md frontmatter, not from folder names. |
| `"pdf" exists in 2 sources` | Pass `source`; the defaults overlap because skills.sh indexes the public repositories. |
| `No folder named "…" with a SKILL.md` | A skills.sh entry whose repository does not keep the skill in a folder of that name. Add the repository as `github` with an explicit `path`. |
| `403` when importing from the console | Importing writes into the skill library, so it needs an `admin` token; a scoped agent token can browse but not import. |

A cached listing keeps answering while a source is down; `refresh: true` forces a live read, and `source_remove` clears the cache for that source.

## Windows: commands behave differently

`AGENT_ENV_SHELL` defaults to `powershell.exe`, so `&&`, `$VAR` and quoting follow PowerShell rules. Set `AGENT_ENV_SHELL=C:\\Program Files\\Git\\bin\\bash.exe` for POSIX semantics, and use POSIX paths inside the sandbox.

## Everything is slow on a huge workspace

`fs_grep` walks the tree (up to 5000 entries, depth 12) and skips `node_modules`, `.git`, `dist`, `.next`, `.wrangler`. Narrow it with `path` or `glob`:

```json
{ "pattern": "TODO", "path": "src", "glob": "*.ts" }
```

`fs_list` takes `depth` and `limit`; `env_overview` lists only the top level.

## Verifying a change to the server

```sh
npm run typecheck
npm test        # build + 555 end-to-end checks over stdio, HTTP, Docker hosting, Cloudflare Pages and DNS, the browser, shared knowledge, imports and the first-run path
```

The smoke test uses a temporary `AGENT_ENV_HOME`, so it never touches your real memory, and it drives Docker hosting through a stand-in CLI, so it needs no daemon. To check hosting against a real engine — build, URL, logs, stop/start, compose — run `npm run verify:hosting` on a machine with Docker; without one it exits `2` and changes nothing. Each line names the paragraph it was checked against: see [Verifying Docker hosting](hosting.md).

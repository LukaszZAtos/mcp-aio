# doctor and host config generator

The first ten minutes after install should not need a host to tell you that
something is broken. `doctor` checks the local install and, when a server is
reachable, `/mcp`; `config <host>` prints a ready local `stdio` snippet or,
with `--oauth`/`--remote`, the remote URL + OAuth entry.

**Before the npm release**, `npx agent-env-mcp-server ...` answers `E404`.
Use the checkout entry `node agent-env-mcp-server/dist/index.js ...`, the
console `node console/bin/entrypoint.mjs ...`, or the console Docker image
`docker run --rm mcp-aio-console:ci ...`; `npx` works after publication.

Both commands are offline-safe. `doctor` makes one HTTP request to the `/mcp`
URL and reports `warn` with the reason when nothing answers; `config` makes no
network request at all. On an empty directory both finish in well under 3 s
(node startup included).

`doctor` also runs the warn-only poisoning scan (R219): `poisoning tools`
scans the live `tools/list`, `poisoning skills` scans playbooks and skills in
the home, `poisoning bridge` scans bridge-pinned descriptions, `bridge pin`
warns on a changed bridge description digest, and `surface pin` compares the
observed tool and skill digests with `console/surface-pin.json`. Each warning
names the class and the reason; none of these lines sets a non-zero exit code.
See [poisoning-scanner.md](poisoning-scanner.md).

## setup

One command detects the host and plans the remote OAuth entry. It writes
nothing unless `--apply` (or `--write`) is explicit and `--dry-run` is the
default. A token or client secret is never accepted or written: `--token`,
`--header`, `--oauth-client-secret` and similar secret arguments are rejected
with a clear error pointing to the host keychain; `--token-env <VAR>` writes
only an environment reference. The supported hosts are `claude-code`, `codex`,
`cursor`, `vscode`, `windsurf` (Devin Desktop; aliases `devin`, `devin-desktop`),
`gemini-cli`, `copilot-cli`, `goose`, `inspector`, `claude-desktop`, `zed`,
`continue`, `hermes` (alias `hermes-agent`), `kiro` (aliases `kiro-cli`,
`kiro-ide`), `openclaw`, `opencode`, `antigravity` (alias
`google-antigravity`), `grok-build` (aliases `grok`, `grok-cli`), `postman`
and `microsoft-365-copilot` (aliases `m365-copilot`, `copilot-studio`, `m365`).

`--auth oauth|token|client-credentials` defaults to `oauth` and leaves the
default output unchanged. `setup` and `doctor --host` cover all twenty hosts:
the original nine plus Claude Desktop (`claude_desktop_config.json`), Zed
(`settings.json`, `context_servers`), Continue (`~/.continue/config.json`),
Hermes Agent (`~/.hermes/config.yaml`, `mcp_servers` YAML; alias
`hermes-agent`) and Kiro (`~/.kiro/settings/mcp.json` or
`.kiro/settings/mcp.json`, `mcpServers` JSON with `{ url, headers }`; aliases
`kiro-cli`, `kiro-ide`). The new hosts are user-level and can be pointed at
another file with `--config <path>`; detection uses the config file or its
directory, and `hermes` also detects the `hermes` command in `PATH`, while
`kiro` also detects `kiro-cli` in `PATH`. Kiro writes OAuth `url` only by
default, the token variant writes `Authorization: "Bearer ${AENV_TOKEN}"`, and
`--auth client-credentials` is accepted for Kiro CLI 3.10.1+ and explained in
`notes` (the client secret is entered in `/mcp`, never in `mcp.json`). Hermes defaults to
`auth: oauth` and merges YAML while keeping other servers, keys and comments
(inline mappings or tab indentation fail with a clear error, never an
overwrite); `--auth token` (Hermes only, or `--token-env VAR`) writes only the
`Bearer ${AENV_TOKEN}` / `${VAR}` header reference, never a secret, and
`--auth token` on another host is rejected. `setup` prints interactive
`hermes mcp add ... --auth oauth` / `hermes mcp login mcp-aio` only in
`notes`, never runs it; Hermes OAuth over SSH works by pasting the redirect
URL, and Hermes rejects URL-mode elicitation. For `copilot-cli`, `--auth client-credentials
--oauth-client-id <id> --oauth-scopes "mcp:call"` (or `--headless`; scopes
default to `mcp:call`) writes `oauthGrantType: "client_credentials"`,
`oauthPublicClient: false`, `oauthScopes` and `oauthClientId` into the JSON
entry; Copilot CLI 1.0.124+ supports `oauthScopes` (1.0.125+ keeps the
connection on refresh). Enable `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` and
add the client to `$AGENT_ENV_HOME/oauth-clients.json`; the secret stays in the
Copilot CLI keychain (the server stores only `client_secret_hash` or `jwks`),
never in the host file, argument or log. For `codex`, `claude-code` and
`gemini-cli`, `--auth client-credentials` only adds the host login step to
`notes` (`codex mcp login --oauth-client-registration auto|cimd|dcr`,
`authServerMetadataUrl` for Claude Code, `/mcp auth` for Gemini CLI) and writes
no secret.

```sh
node agent-env-mcp-server/dist/index.js setup --print --json       # candidates, no host
node agent-env-mcp-server/dist/index.js setup --host cursor       # dry-run plan
node agent-env-mcp-server/dist/index.js setup --host cursor --apply --json
node console/bin/entrypoint.mjs setup --print --json               # from console checkout / Docker
```

Without `--host`, detection checks the commands `claude`, `codex`, `gemini`,
`copilot`, `goose`, `hermes`, `kiro-cli`, `code`, `openclaw`, `opencode` and
explicit config paths in the project and home directory. No result prints the
candidates (exit 0 for dry-run/print, exit 1 for `--apply`). Devin Desktop
(formerly Windsurf) uses the documented `~/.config/devin/mcp_config.json`
(user) or `.devin/mcp_config.json` (project); `--config <path>` or `DEVEN_CONFIG`
(`WINDSURF_CONFIG` is still accepted) overrides the path. MCP Inspector uses
`~/.mcp-inspector/mcp.json` (or `MCP_CATALOG_PATH`) for user scope. Hosts with a
documented CLI (`claude-code`, `vscode`, `gemini-cli`, `copilot-cli`, `openclaw`,
`opencode`) plan that CLI and check the command exists; the other file hosts
(direct merge) merge the config while keeping other servers and keys, rename or
reuse an older `agent-env` entry, write atomically and keep a 0600 backup. No
`sudo` and no system-wide config are used. R403 write-plan coverage: 18 of 20
hosts (12 direct merge, 6 host CLI); `postman` and `microsoft-365-copilot` have
no local config file and report a specific manual reason. `env_overview` prints
one manual line for each of those two in `manualSetup` (no new tool or group).
See [proof/r403-host-write-plans.md](proof/r403-host-write-plans.md).

## doctor

```sh
node agent-env-mcp-server/dist/index.js doctor [url] [--host <id>] [--json]
# after the npm release is published:
npx agent-env-mcp-server doctor [url] [--host <id>] [--json]
```

The URL comes from the positional argument, then `--url <url>`, then
`AGENT_ENV_MCP_URL` (or `MCP_URL`), then `http://127.0.0.1:${PORT:-3000}/mcp`.
The token comes from `AENV_TOKEN` (or `AGENT_ENV_TOKEN`), is sent as a Bearer
header and is checked against the hashes in `tokens.json`; the secret is never
printed.

Every check is one line and starts with `ok`, `warn` or `fail`:

| Line | What it checks |
| --- | --- |
| `node` | Node.js version, requires `>=20`; older is `fail`. |
| `home` | `AGENT_ENV_HOME` exists, is a directory and accepts a write probe. Missing is `warn`, not writable is `fail`. |
| `readonly` | `AGENT_ENV_READONLY=1` is a `warn` (read-only mode hides write tools), unset is `ok`. |
| `state files` | Known JSON state files (`tokens.json`, `apps.json`, `tasks.json`, `resume.json`, `inbox.json`, `sources.json`, `secrets.json`, `oauth-clients.json`, `oauth-state.json`, `resilience.json`, `policies.json`, `approvals.json`) are read and parsed; missing files on a fresh home are `warn`, broken JSON or a `tokens.json` without a `tokens` array is `fail`. |
| `schema` | One line per state file: its schema version and whether it is current, pending migration or refused. A file with a newer schema than this release supports is `fail` with an upgrade/restore instruction; no file is changed. |
| `migration` | Result of the last migration from `.schema.json` (time, number of migrated files), or how many files are pending; refused files are `fail`. |
| `host` | With `--host <id>`, checks the known config file for the canonical `mcp-aio` entry or the older `agent-env` entry and reports the stored URL and auth kind without printing header values or secrets. Unknown hosts are `fail`; a missing entry is `warn`. Hosts with no local config file (`postman`, `microsoft-365-copilot`) report the specific manual instruction. |
| `host support` | With `--host <id>`, prints the versioned matrix row: minimal and verified version, Apps / Client Credentials / EMA / Skills / Tasks / Events support, default protocol era and the checked date. `host protocol` adds the era note (including the reason for every cell kept `unknown`) and `host advice` lists concrete actions such as `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` for Kiro and Copilot CLI, `--protocol-era auto` and the missing Client Credentials warning for Inspector, the reconnect workaround for Kiro #12852 and Claude Desktop #45, the `--experimental` advice for Copilot CLI Skills/Tasks, the host-specific host notes added in R209, and the audit basis for hosts outside the official client matrix. The same data is in the `hostMatrix` field of `doctor --json` and in `setup` notes. See [host-matrix.md](host-matrix.md). |
| `port` | The port of a local `/mcp` URL can be bound; in use is `warn`, an invalid or unbindable port is `fail`, remote hosts are skipped with `warn`. |
| `token` | The token is present (missing is `warn`), has the `aenv_` shape, is active in `tokens.json`, and has the `mcp:call` (or `admin`) scope. |
| `mcp endpoint` | One `tools/list` POST to `/mcp`: reachable is `ok`, unreachable/auth-rejected is `warn`, another HTTP error is `fail`. |
| `tools/list` | The reply contains `result.tools`; the line gives the tool count and the round-trip time in ms. |
| `profile` | Warn-only recommendation when the connected URL selects the `full` or `ops` profile: use `gateway`, `minimal` or `coding` for a lower `tools/list` token cost. Printed only; no exit-code change. |
| `timing` | Total time spent inside the doctor checks. |

The last line is one sentence starting with `Next:`. Exit code is `0` when there
is no `fail`, even with `warn` lines, and `1` when any check is `fail`.

`npx agent-env-mcp-server doctor --json` prints the same checks as JSON for
scripts: `ok`, `exitCode`, `next`, `version`, `durationMs`, the ordered
`checks`/`lines` array and `state` with the supported schema version, every
file's schema version/action and the last migration result. With `--host` the
JSON also carries `hostMatrix` (versions, support, era, known bugs, sources and
recommendations) from [host-matrix.md](host-matrix.md); without `--host` the
report shape and text output are unchanged. Schema versions, migration rules and the `state` commands are in
[state.md](state.md).

`npx agent-env-mcp-server upgrade` uses this `doctor` as its safety gate: after
installing a newer version it runs `doctor --json` from the installed version,
and if any check fails it installs the previous version again and restores the
state archive from `state-backup-<time>/state.json` byte for byte. The archive
is created before every real upgrade. Steps go to stderr with a timestamp and
the result is one sentence; `0` means success, `1` failure without rollback,
`2` rollback done. See [upgrade.md](upgrade.md).

When something is wrong, run `doctor` first, then `support`.
`npx agent-env-mcp-server support` builds one local `tar.gz` with a short
`README.txt`, `doctor.json`, system/tool/profile details, state file names with
sizes and schema versions, the last 200 log lines and configuration with
secrets replaced by `sha256:` digests. It prints the entry sizes to stderr
before writing, writes to stdout or `--out <file>`, and sends nothing anywhere.
See [support.md](support.md).

### Good environment

A local console is running on port 3000 with a valid token in `AENV_TOKEN` and
a state directory that already exists:

```text
ok   node: 24.22.1 (requires >=20)
ok   home: /home/me/.agent-env exists and is writable
ok   readonly: AGENT_ENV_READONLY unset (read-write mode)
ok   state files: 2 valid (tokens.json, apps.json)
warn port: 3000 is already in use (the server may already be running)
ok   token: "doctor-test" active (role=agent, scopes=mcp:call)
ok   mcp endpoint: http://127.0.0.1:3000/mcp reachable (HTTP 200, 14 ms)
ok   tools/list: 5 tools in 14 ms
ok   timing: doctor finished in 24 ms
Next: add the server to your host with "npx agent-env-mcp-server config <host>".
```

### Bad environments

Empty directory, offline, no token, no server:

```text
ok   node: 24.22.1 (requires >=20)
ok   home: /tmp/agent-env-doctor exists and is writable
ok   readonly: AGENT_ENV_READONLY unset (read-write mode)
warn state files: none yet in /tmp/agent-env-doctor (fresh install)
ok   port: 3000 is free on 127.0.0.1
warn token: AENV_TOKEN not set; /mcp auth was not checked
warn mcp endpoint: http://127.0.0.1:3000/mcp not reachable (ECONNREFUSED, 10 ms)
warn tools/list: skipped: /mcp not reachable (ECONNREFUSED)
ok   timing: doctor finished in 19 ms
Next: start the MCP server (or pass its URL as "doctor <url>"), then run doctor again.
```

Exit code `0` (only `warn`). Wall time from a shell, including Node startup:
about 0.38 s.

Corrupt `tokens.json`:

```text
ok   node: 24.22.1 (requires >=20)
ok   home: /tmp/agent-env-doctor-corrupt exists and is writable
ok   readonly: AGENT_ENV_READONLY unset (read-write mode)
fail state files: 1 invalid: tokens.json (invalid JSON)
ok   port: 3000 is free on 127.0.0.1
warn token: AENV_TOKEN not set; /mcp auth was not checked
warn mcp endpoint: http://127.0.0.1:3000/mcp not reachable (ECONNREFUSED, 9 ms)
warn tools/list: skipped: /mcp not reachable (ECONNREFUSED)
ok   timing: doctor finished in 18 ms
Next: repair or remove the corrupt state file in /tmp/agent-env-doctor-corrupt (move it aside to start fresh).
```

Exit code `1`.

Read-only `AGENT_ENV_HOME`:

```text
fail home: /tmp/agent-env-doctor-readonly is not writable: EACCES
```

Exit code `1`, with `Next: fix the permissions on AGENT_ENV_HOME (<path>) so the
server can write its state.`

## config &lt;host&gt;

```sh
npx agent-env-mcp-server config <host>
node agent-env-mcp-server/dist/index.js config <host>
```

The command prints one ready-to-paste local `stdio` snippet to stdout, or a
remote OAuth entry with `--oauth`/`--remote`. `config hermes --oauth` prints
`url` + `auth: oauth`; `--auth token` (or `--token-env AENV_TOKEN`) prints only
the `${AENV_TOKEN}` header reference and is rejected for other hosts. For
Copilot CLI headless machines,
add `--auth client-credentials --oauth-client-id <id>` (or `--headless`) and
optional `--oauth-scopes "mcp:call"` to print `oauthGrantType:
"client_credentials"`, `oauthPublicClient: false`, `oauthScopes` and
`oauthClientId`; `--oauth-client-secret`, `--token`, `--header` and similar
secret arguments are rejected (keep the secret in the host keychain).
The server name is `mcp-aio`; the command is `node` with the absolute path to the
built entry point (`agent-env-mcp-server/dist/index.js` in a checkout, or
`dist-server/stdio.mjs` in the console container, which bundles the same CLI),
and the environment sets `AGENT_ENV_HOME` and `AGENT_ENV_WORKSPACE_DIR` to the
resolved paths. Every host starts with `--profile gateway` (five tools: four
meta-tools plus `submit_feedback`, 2,533 measured tokens, the lowest token
cost); the snippet carries a `_comment` that explains how to widen
to `--profile coding` (the 40-tool coding profile) for file, test and sandbox work or
`--profile full` when a task needs them. Stdout is pure JSON; the
render time is printed to stderr.

| Host | `config <host>` | Where it goes | Top-level key |
| --- | --- | --- | --- |
| Claude Desktop | `config claude-desktop` | `claude_desktop_config.json` | `mcpServers` |
| Claude Code | `config claude-code` | `.mcp.json` | `mcpServers` |
| Cursor | `config cursor` | `.cursor/mcp.json` | `mcpServers` |
| VS Code | `config vscode` | `.vscode/mcp.json` | `servers` (`type: "stdio"`) |
| Zed | `config zed` | Zed `settings.json` | `context_servers` (`command.path` / `args` / `env`) |
| Continue | `config continue` | `~/.continue/config.json` | `mcpServers` |
| Gemini CLI | `config gemini-cli` | `.gemini/settings.json` or `~/.gemini/settings.json` | `mcpServers` |
| Hermes Agent | `config hermes` | `~/.hermes/config.yaml` | `mcp_servers` (remote YAML; `url` + `auth: oauth` by default, `headers` only on explicit token) |
| Kiro | `config kiro` | `~/.kiro/settings/mcp.json` or `.kiro/settings/mcp.json` | `mcpServers` (remote JSON; `url` + `headers` with `--token-env`) |

The config table above lists the short host list; the generator in
`config-snippets.ts` supports all twenty hosts. Hermes Agent gets a YAML
snippet for the remote `/mcp?profile=gateway` endpoint: `auth: oauth` by
default, or `Authorization: Bearer ${AENV_TOKEN}` only with `--auth token` /
`--token-env`, because `~/.hermes/config.yaml` uses the `mcp_servers` block.
Kiro gets `mcpServers` JSON with `url` only (OAuth) or `headers.Authorization:
"Bearer ${AENV_TOKEN}"` with `--token-env`.
An unknown host exits with code `1` and prints the full list of hosts.

```text
Unknown host "not-a-host". Available hosts: claude-code, codex, cursor, vscode, windsurf, gemini-cli, copilot-cli, goose, inspector, claude-desktop, zed, continue, hermes, kiro
```

Example (`config claude-code`):

```json
{
  "mcpServers": {
    "mcp-aio": {
      "command": "node",
      "args": ["/workspace/mcp-aio/agent-env-mcp-server/dist/index.js"],
      "env": {
        "AGENT_ENV_HOME": "/home/me/.agent-env",
        "AGENT_ENV_WORKSPACE_DIR": "/home/me/project"
      }
    }
  }
}
```

Every JSON snippet is parsed as JSON (or TOML/YAML for Codex, Goose and Hermes)
and checked against the canonical name `mcp-aio`, the `dist/index.js` entry
point and the two env paths in `agent-env-mcp-server/scripts/doctor-config.test.mjs`.
Hermes is checked for `mcp_servers` and the OAuth gateway `url` with no token
header; the optional token variant is checked as an environment reference only.
All twenty hosts (`claude-code`, `codex`, `cursor`, `vscode`, `windsurf`,
`gemini-cli`, `copilot-cli`, `goose`, `inspector`, `claude-desktop`, `zed`,
`continue`, `hermes`, `kiro`) are valid output; the same test also checks that this page
and [hosts/README.md](hosts/README.md) name every host. The remote HTTP host
guides in [hosts/README.md](hosts/README.md) cover OAuth first and the fallback
Bearer token; `config <host>` defaults to local stdio and switches to the
remote URL + OAuth variant with `--oauth` or `--remote`.

## Docker image

The console image starts the same CLI for `setup`, `doctor` and `config` through
`console/bin/entrypoint.mjs`, so one command runs each check:

```sh
docker build -f console/Dockerfile -t mcp-aio-console:ci .
docker run --rm mcp-aio-console:ci doctor
docker run --rm mcp-aio-console:ci setup --print --json
docker run --rm mcp-aio-console:ci config claude-code --oauth
```

`docker run --rm mcp-aio-console:ci doctor` uses the image defaults
(`AGENT_ENV_HOME=/data`, `/mcp` at `http://127.0.0.1:3000/mcp`) and exits `0`
when only warnings are present (for example no state yet or no server running
in that one-shot container). To check a running container from the host, pass
the URL and token:

```sh
docker run --rm -e AENV_TOKEN="$AENV_TOKEN" mcp-aio-console:ci \
  doctor http://127.0.0.1:3000/mcp
```

The `Console container image` CI job runs `docker run --rm mcp-aio-console:ci
doctor` against the freshly built image after its `/mcp` smoke checks.

Inside a running container, `doctor --container` checks the live server instead
of a checkout. It reads `/api/health`, `/server-card` and `/api/overview` from
the running server, uses the bundled host and language lists, and prints one
summary: version, tools, groups, hosts, languages and compile-cache state. With
auth on, `/api/health` stays open; `/api/overview` uses `AGENT_ENV_UI_TOKEN` (or
`AENV_TOKEN`) from the container, and the token is never printed:

```sh
docker exec mcp-aio-console node bin/entrypoint.mjs doctor --container
docker exec mcp-aio-console node bin/entrypoint.mjs doctor --container --json
```

The image `HEALTHCHECK` runs `node bin/healthcheck.mjs`: a short probe of
`/api/health`, with a 401 from `/mcp` without a token as a fallback that proves
the process answers when auth is on. R547 raised the probe budget to a 15 s
Docker timeout, 45 s start period and 6 retries (the script allows 4 s per
request by default, or `HEALTHCHECK_TIMEOUT_MS` up to 7 s), so an arm64 node
boot under QEMU is not marked unhealthy by a 3 s timeout. The compose
healthcheck uses the same values.

The image size budget is **85,000,000 bytes (85.0 MB)** for each of
`linux/amd64` and `linux/arm64`. The `Console container image` job builds both
platforms with `docker buildx`, publishes both under one manifest list tag in a
local registry inside CI (never a public registry), fails when either platform
image is larger than the budget, runs the amd64 smoke checks, and runs the same
smoke checks on the arm64 variant under QEMU: health `healthy`, `/api/health`
200, `/mcp` 401 without a token, and `doctor --container` counts matching
`src/facts.ts`. The warm compile cache path `/cache` stays in both variants.

## Measured timings

On this machine (Node 24.22.1, empty temporary directory, no network server):

| Command | Internal time | Wall time incl. Node startup |
| --- | --- | --- |
| `doctor` | 19 ms | 377 ms |
| `config claude-desktop` | 1 ms | 331 ms |
| `config claude-code` | 1 ms | 278 ms |
| `config cursor` | 1 ms | 258 ms |
| `config vscode` | 0 ms | 268 ms |
| `config zed` | 1 ms | 256 ms |
| `config continue` | 0 ms | 276 ms |
| `config gemini-cli` | 1 ms | 280 ms |

## Tests

`agent-env-mcp-server/scripts/doctor-config.test.mjs` runs as part of
`npm run test:gate` (and therefore `npm test` in the package) without network
access:

- `doctor` on an empty directory: exit `0`, one line per check, timing and wall
  time under 3 s, `/mcp` unreachable is `warn`.
- `doctor` with a corrupt or wrongly shaped `tokens.json`: `fail`, exit `1`.
- `doctor` with a read-only `AGENT_ENV_HOME`: `fail home`, exit `1`.
- `doctor` against a live local HTTP `/mcp` stub: active token, `mcp endpoint
  ok`, `tools/list` with a tool count and N ms, exit `0`.
- `config <host>` for all twenty hosts: valid JSON/TOML/YAML (or Inspector
  command), `mcp-aio` name, entry path or gateway URL,
  `AGENT_ENV_HOME`/`AGENT_ENV_WORKSPACE_DIR` (JSON hosts), matching docs, under
  3 s; unknown host lists all twenty.
- `setup`: host detection, dry-run leaves the filesystem unchanged, `--apply`
  merges without a duplicate, keeps other servers and writes no token; no host
  with `--print --json` returns candidates; `doctor --host` reports whether the
  entry exists and whether the endpoint answers; `--auth client-credentials`
  for Copilot writes the grant fields with no secret, default OAuth stays
  unchanged, and `--token`/`--oauth-client-secret` are rejected.
- R149 hosts: `setup --host hermes` detects the command/config/directory,
  merges `mcp_servers` YAML with `auth: oauth`, keeps other servers, keys and
  comments, writes a 0600 backup, switches to the `${AENV_TOKEN}` header only
  with `--auth token`, and prints `hermes mcp add`/`hermes mcp login` only in
  `notes`; Claude Desktop, Zed and Continue merge JSON with remote OAuth,
  keep other servers, and `doctor --host` reports each entry without secrets.
  A missing `--oauth-client-id` for Copilot `client_credentials` remains an
  error.

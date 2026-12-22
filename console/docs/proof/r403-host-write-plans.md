# R403: host write plans for the six remaining hosts

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (no version bump). No publish, tag or force push. The 20-host matrix
and the matrix capability cells were not changed; no thresholds, gates, tests,
deploy workflows, release keys or site code were touched to make this pass.

## 1. Sources checked (all read 2026-12-20)

| Host | Official source(s) read on 2026-12-20 | What it documents | Result |
| --- | --- | --- | --- |
| `windsurf` (Devin Desktop) | [Windsurf Cascade MCP](https://docs.devin.ai/windsurf/plugins/cascade/mcp); [Devin CLI MCP configuration](https://docs.devin.ai/cli/extensibility/mcp/configuration) | Cascade opens `~/.config/devin/mcp_config.json` (`$XDG_CONFIG_HOME/devin/mcp_config.json`; Windows `%APPDATA%\devin\mcp_config.json`), project `.devin/mcp_config.json`, local `.devin/mcp_config.local.json`; key `mcpServers`; remote uses `serverUrl` or `url`; legacy `~/.codeium/windsurf/mcp_config.json` is a separate editor-discovery import source. | Added: direct merge (user and project paths). |
| `inspector` (MCP Inspector) | [Configuration and flags](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/configuration) | Default writable catalog `~/.mcp-inspector/mcp.json` or `MCP_CATALOG_PATH`; `mcpServers` with remote `{ "type": "streamable-http", "url": "..." }`; `--config <path>` is read-only. | Added: direct merge for user scope. |
| `openclaw` | [Config basics](https://docs.openclaw.ai/help/faq/config-basics); [Config CLI](https://docs.openclaw.ai/cli/config); [Connect MCP servers](https://docs.openclaw.ai/tools/mcp); [Manage saved MCP servers](https://docs.openclaw.ai/cli/mcp/registry) | Default JSON5 config `~/.openclaw/openclaw.json` or `OPENCLAW_CONFIG_PATH`; `mcp.servers`; documented CLI `openclaw mcp add <name> --url <url> --transport streamable-http --auth oauth`, then `openclaw mcp login <name>`; `openclaw config file` prints the active path. | Added: host CLI plan (`openclaw mcp add`). |
| `opencode` | [Config](https://opencode.ai/docs/config); [MCP servers](https://opencode.ai/docs/mcp-servers); [CLI commands](https://opencode.ai/docs/cli/commands) | Global `~/.config/opencode/opencode.json(c)`; project `opencode.json(c)` or `.opencode/opencode.json(c)`; V2 key `mcp.servers`; documented CLI `opencode mcp add <name> --url <url>` (add `--global` for the global config). | Added: host CLI plan (`opencode mcp add`). |
| `postman` | [Create an MCP request](https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/); [Postman CLI MCP commands](https://learning.postman.com/docs/postman-cli/postman-cli-mcp/postman-cli-mcp-overview) | No local MCP config file; add the server by hand as an MCP request in the Postman app (HTTP + URL + **Load capabilities**). No `postman mcp` command edits project files; `login`/`logout` only store MCP sign-ins in the Postman home directory. | Stayed **none**: specific manual reason + URL. |
| `microsoft-365-copilot` | [Connect your agent to an existing MCP server](https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent); [Configure plugin MCP servers](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/configure-plugin-mcp-servers) | No local `mcpServers` file; add by hand in Copilot Studio (**Tools > Add a tool > New tool > Model Context Protocol**) or in a Microsoft 365 agent/plugin manifest. | Stayed **none**: specific manual reason + URL. |

## 2. What changed

- `console/agent-env-mcp-server/src/setup-installer.ts` and the root copy
  `agent-env-mcp-server/src/setup-installer.ts`:
  - export `HOST_WRITE_PLANS` and `manualSetupByHost()` (one metadata entry per
    matrix host; kind `direct merge`, `host CLI` or `none`, with a specific
    reason and one-line manual action for every `none`);
  - `windsurf` candidate paths: `~/.config/devin/mcp_config.json`,
    `.devin/mcp_config.json` / `.devin/mcp_config.local.json` (plus existing
    `DEVEN_CONFIG` / `WINDSURF_CONFIG` overrides);
  - `inspector` candidate path: `~/.mcp-inspector/mcp.json` (or
    `MCP_CATALOG_PATH`); direct JSON merge with `mcpServers` and a
    `streamable-http` entry;
  - `openclaw` plans the documented `openclaw mcp add mcp-aio ...` command;
    config path `~/.openclaw/openclaw.json` / `OPENCLAW_CONFIG_PATH` is used for
    detection and inspection; the manual snippet now includes
    `"transport": "streamable-http"`;
  - `opencode` plans the documented `opencode mcp add mcp-aio ...` command
    (`--global` for user scope); config paths are detected and inspected;
  - JSON inspection now reads `mcp.servers` for OpenClaw and OpenCode;
  - `postman` and `microsoft-365-copilot` keep no write target and return the
    specific portal/app-only reason with the documented URL.
- `console/agent-env-mcp-server/src/tools/env.ts` (and the root copy): adds
  `manualSetup` / `manual_setup` with one line per no-write-plan host. No new
  tool, no new group; `tools/list` stays at 388 tools in 52 groups.
- `console/scripts/clean-machine.mjs`: seeds fake config files for `windsurf`,
  `inspector`, `openclaw` and `opencode`; prints the full 20-host table in JSON
  with `writePlanKind` (`direct merge`, `host CLI`, `none`), `writePlanReason`
  for every `none`, `writePlanKinds` and `noneReasons`; verifies the
  `env_overview` manual lines.
- Host pages under `console/docs/hosts/` and the host/README/doctor docs were
  updated to the documented paths, commands and the measured numbers.

## 3. Clean-machine run (measured by the script)

Before (R400): `console/scripts/clean-machine.mjs` reported **14 hosts with a
write plan** (10 direct merge, 4 host CLI) and **6 without**.

After (R403): run `node console/scripts/clean-machine.mjs` (exited 0) and
`node console/scripts/clean-machine.mjs --json` (exited 0; valid JSON summary,
20,327 bytes on stdout). The script measured:

- **18 hosts with a write plan**: **12 direct merge**, **6 host CLI**
- **2 hosts with no write plan**: `postman`, `microsoft-365-copilot`
- detected config hosts: **18/18**; writable: **18**
- `tools=382`, `groups=52`, `passed=12`, `failed=0`, `temp=removed`

Full 20-host table from the script output:

```text
HOST claude-code: detected=yes; writePlan=host CLI; canWrite=yes; target=.claude.json; method=cli; plan=command "claude" was not found in PATH; this is the command to run once claude-code is installed
HOST codex: detected=yes; writePlan=direct merge; canWrite=yes; target=.codex/config.toml; method=toml; plan=dry-run would write .codex/config.toml (toml)
HOST cursor: detected=yes; writePlan=direct merge; canWrite=yes; target=.cursor/mcp.json; method=json; plan=dry-run would write .cursor/mcp.json (json)
HOST vscode: detected=yes; writePlan=host CLI; canWrite=yes; target=.config/Code/User/mcp.json; method=cli; plan=command "code" was not found in PATH; this is the command to run once vscode is installed
HOST windsurf: detected=yes; writePlan=direct merge; canWrite=yes; target=.config/devin/mcp_config.json; method=json; plan=dry-run would write .config/devin/mcp_config.json (json)
HOST gemini-cli: detected=yes; writePlan=host CLI; canWrite=yes; target=.gemini/settings.json; method=cli; plan=command "gemini" was not found in PATH; this is the command to run once gemini-cli is installed
HOST copilot-cli: detected=yes; writePlan=host CLI; canWrite=yes; target=.copilot/mcp-config.json; method=cli; plan=command "copilot" was not found in PATH; this is the command to run once copilot-cli is installed
HOST goose: detected=yes; writePlan=direct merge; canWrite=yes; target=.config/goose/config.yaml; method=yaml; plan=dry-run would write .config/goose/config.yaml (yaml)
HOST inspector: detected=yes; writePlan=direct merge; canWrite=yes; target=.mcp-inspector/mcp.json; method=json; plan=dry-run would write .mcp-inspector/mcp.json (json)
HOST claude-desktop: detected=yes; writePlan=direct merge; canWrite=yes; target=.config/Claude/claude_desktop_config.json; method=json; plan=dry-run would write .config/Claude/claude_desktop_config.json (json)
HOST zed: detected=yes; writePlan=direct merge; canWrite=yes; target=.config/zed/settings.json; method=json; plan=dry-run would write .config/zed/settings.json (json)
HOST continue: detected=yes; writePlan=direct merge; canWrite=yes; target=.continue/config.json; method=json; plan=dry-run would write .continue/config.json (json)
HOST hermes: detected=yes; writePlan=direct merge; canWrite=yes; target=.hermes/config.yaml; method=yaml; plan=dry-run would write .hermes/config.yaml (yaml)
HOST kiro: detected=yes; writePlan=direct merge; canWrite=yes; target=.kiro/settings/mcp.json; method=json; plan=dry-run would write .kiro/settings/mcp.json (json)
HOST openclaw: detected=yes; writePlan=host CLI; canWrite=yes; target=.openclaw/openclaw.json; method=cli; plan=command "openclaw" was not found in PATH; this is the command to run once openclaw is installed
HOST opencode: detected=yes; writePlan=host CLI; canWrite=yes; target=.config/opencode/opencode.json; method=cli; plan=command "opencode" was not found in PATH; this is the command to run once opencode is installed
HOST antigravity: detected=yes; writePlan=direct merge; canWrite=yes; target=.gemini/config/mcp_config.json; method=json; plan=dry-run would write .gemini/config/mcp_config.json (json)
HOST grok-build: detected=yes; writePlan=direct merge; canWrite=yes; target=.grok/config.toml; method=toml; plan=dry-run would write .grok/config.toml (toml)
HOST postman: detected=no; writePlan=none; canWrite=no; reason=portal/app only, no local MCP config file: add the server by hand as an MCP request in the Postman app at https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/ (the Postman CLI only inspects a server and stores OAuth sign-ins; it does not edit project files)
HOST microsoft-365-copilot: detected=no; writePlan=none; canWrite=no; reason=portal only, no local MCP config file: add the server by hand in Copilot Studio (Tools > Add a tool > New tool > Model Context Protocol) at https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent or in the Microsoft 365 agent manifest
OK host write report: 18 hosts have a write plan (12 direct merge, 6 host CLI); 2 report none with a specific reason (microsoft-365-copilot, postman); full 20-host table in JSON
```

Other measured lines of the same run:

```text
OK env: fresh HOME; no AGENT_ENV_* variables were inherited; runtime env has 0 AGENT_ENV_* variables; all paths under /tmp/mcp-aio-clean-machine-ZnxTHa
OK package: mcp-aio-console-0.1.75.tgz (78 files, 4713 kB) installed as mcp-aio-console@0.1.75 from the tarball; entry is inside the clean install folder
OK hosts none present: setup detected no host; listed 20 candidates and wrote nothing
OK mcp initialize: handshake completed: server=io.github.LukaszZAtos/agent-env version=0.1.75 protocol=2025-06-18
OK tools/list: 388 tools
OK tool groups: env_overview reports 52 groups; tools/list returns 388 tools in 52 groups
OK env_overview manual setup: env_overview lists one manual line each for hosts with no write plan (microsoft-365-copilot, postman); no new tool or group
OK memory write: memory_set saved key=clean-machine/zero-config
OK memory search: memory_search found key=clean-machine/zero-config back (hits=1)
OK state folder: .agent-env was created in the new HOME without a manual step (23 files, 1 memory file(s); env_overview roots.home matches)
OK hosts fake configs: detected 18/18 config-file hosts; selected host=claude-code; no command-in-PATH detection
SUMMARY passed=12 failed=0 temp=removed
```

The script ran in a fresh empty `HOME` with host location overrides stripped
(including `DEVEN_CONFIG`, `WINDSURF_CONFIG`, `MCP_CATALOG_PATH`,
`OPENCLAW_CONFIG_PATH`, `OPENCLAW_HOME`, `XDG_CONFIG_HOME`) and a `PATH` that
contains only Node. Fake configs were written under that home, then
`setup --host <host> --scope user --json` reported the detection and write plan
for all 20 hosts (dry-run only; no host config was applied or changed).

## 4. Hosts that gained a write plan

- `windsurf` — direct merge: `~/.config/devin/mcp_config.json` (user) or
  `.devin/mcp_config.json` (project).
- `inspector` — direct merge: `~/.mcp-inspector/mcp.json` (user).
- `openclaw` — host CLI: `openclaw mcp add mcp-aio --url ... --transport streamable-http --auth oauth`.
- `opencode` — host CLI: `opencode mcp add mcp-aio --url ...` (`--global` for user scope).

## 5. Hosts left without a write plan (measured count: 2)

These two have no documented local MCP config file; each now carries a specific
actionable reason and a one-line manual action in the host data, `setup`
output, `doctor --host`, and `env_overview.manualSetup`:

- `postman` — **none**: portal/app only. No local MCP config file; add the
  server by hand as an MCP request in the Postman app at
  <https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/>.
  The Postman CLI `postman mcp` only inspects a server and stores OAuth
  sign-ins; it does not edit project files.
- `microsoft-365-copilot` — **none**: portal only. No local `mcpServers` file;
  add the server by hand in Copilot Studio (**Tools > Add a tool > New tool >
  Model Context Protocol**) at
  <https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent>
  or in the Microsoft 365 agent/plugin manifest.

## 6. Gates and CI

Local gates (2026-12-20):

- `cd console && npm test` — exit 0 (all suites; suite count stays 88).
- `cd console && npm run lint` — exit 0.
- `cd console && npm run build` — exit 0 (client and server).
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (29 files, 171
  relative/repository links, 388 tools in 52 groups, 88 suites).
- `cd .. && MCP_AIO_DIR=. npm run check:facts` — exit 0 (388 tools, 52 groups,
  20 hosts, 88 suites, version 0.1.75).
- `cd console && npm run verify:generated` — exit 0, 11/11 artifacts fresh
  (after `npm run security:scan` refreshed the security report).
- `cd console && npm run security:scan` — exit 0 (high=0, medium=112,
  files=378, packages=391, poisoningTools=382, surfacePin=match,
  surfaceManifest=match).
- `cd console && npm run i18n:gate` — exit 0 (115 UI files + server files, 101
  allowlisted texts, 4 allowlisted paths).
- Memory load: `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json`
  — exit 0; `PASS memory rssAfter100Mb=133.51 (limit 450)`,
  `PASS memory growthFinalVs100Pct=4.01 (limit 15)`,
  `PASS memory rssAfterGcVsStartPct=16.63 (limit 20)`.
- Startup gate: `npx tsx scripts/bench-server.mts --startup-gate --no-write --json`
  — exit 0; `PASS startup-gate coldStartMs=451.79 (limit 675)`,
  `PASS startup-gate rssAfterStartMb=103.28 (limit 218)`,
  `PASS startup-gate rssAfter100CallsMb=131.75 (limit 270)`.
- Focused suites also passed directly: `tests/state.test.ts`,
  `tests/host-smoke.test.ts`, `tests/site-context-optimizer-data.test.ts`,
  `tests/site-start-data.test.ts`, and the clean-machine script (12/12 checks,
  exit 0).

CI (2026-12-20): R403 commit `1560b8e9` was pushed to `main`; after upstream
fixes landed on `main` (Windsurf project path test, R405 screenshot gate, handover
overview fixtures), `ci.yml` was dispatched by hand on `main` at `396424b4`.
Run
[50659741022](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50659741022)
completed **success** with **23/23 jobs success** (including Host install matrix,
Node 20/22/24, Operator console, Root site, Dependency and surface scan, Official
client interoperability, Server memory load and startup/memory limits). The
final local `npm test` on the same tree also exited 0.

Check-runs for `396424b4` at the time of the proof update: **76 total — 65
success, 3 failure, 8 in progress** (push-triggered workflows from other commits
were still running). The three failed site checks were left alone: `Deploy
production site` is BLOCKED on the missing Freebuff Sites deploy credential
(`GITHUB_TOKEN cannot authenticate to Freebuff Sites`), and `Page against the
repository` plus `Scores against the budget` received HTTP 429 from the live
site during the check (both re-check the deployed site). No deploy workflow,
credential, threshold or site code was changed.

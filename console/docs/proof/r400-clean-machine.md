# R400: zero-config clean-machine proof

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (no version bump in R400; another change on `main` bumped it from
`0.1.74` before this proof was rebased). No publish, tag or force push. The npx
publish row, site, deploy workflow, release signing keys, RAG code,
auto-update code and console UI were not touched. The runner's host config
files were not touched.

## 1. What the script does

New: `console/scripts/clean-machine.mjs`. It runs the whole zero-config first
run in one throwaway root under the system temp folder (removed at the end):

1. Creates a fresh empty `HOME`. It builds a small runtime environment with no
   inherited `AGENT_ENV_*` variable and no host location override (`XDG_CONFIG_HOME`,
   `CODEX_HOME`, `GROK_HOME`, `DEVEN_CONFIG`, etc.). `PATH` contains only Node,
   so no host command can be detected from the runner.
2. Builds the console runtime (`console/dist-server`) if missing, packs the
   runtime bundle into a local tarball with `npm pack` (the same layout as
   `console/Dockerfile`: `dist-server`, `bin`, `release-public-keys.json` and a
   manifest), then runs `npm install` on that tarball inside the temp install
   folder. It verifies the installed entry is inside that folder and its
   version matches `console/package.json`. No new dependency is added; the
   console package is private, so this local tarball is packed only in the
   temp folder and never published.
3. With no host config present, runs `setup --print --json`: it must report no
   host, list 20 candidates and write nothing. It then starts the installed
   stdio server with that empty home and no `AGENT_ENV_*` variable, completes
   the MCP `initialize` handshake, calls `tools/list`, calls `env_overview`,
   writes a memory note with `memory_set`, finds it with `memory_search`, and
   checks that `.agent-env` was created in the new home by the server itself.
4. Places fake host config files/folders under the clean home for the 14
   matrix hosts that read a config file (`claude-code`, `codex`, `cursor`,
   `vscode`, `gemini-cli`, `copilot-cli`, `goose`, `claude-desktop`, `zed`,
   `continue`, `hermes`, `kiro`, `antigravity`, `grok-build`). Detection
   (`setup --print --json`) must report all 14 with one reason per host.
   `setup --host <host> --scope user --json` for all 20 matrix hosts reports
   which ones setup has a write plan for and one clear reason per host. No
   host config is applied or changed, even in the temp home (dry-run plans
   only).
5. `--json` sends the OK/FAIL lines to stderr and prints one JSON summary
   object to stdout. Any failed step exits non-zero. `--keep` keeps the temp
   folder for debugging; the normal run deletes it and reports `temp=removed`.

Wired into `.github/workflows/ci.yml`: the existing `Host install matrix` job
runs the script after `install-matrix.mjs`, with no Docker condition:

```yaml
      - name: Prove the zero-config clean home
        shell: bash
        run: |
          set -euo pipefail
          node console/scripts/clean-machine.mjs --json | tee /tmp/r400-clean-machine.json
```

## 2. Local clean-home run output

Command: `node console/scripts/clean-machine.mjs` (exited 0, temp removed).

```text
OK env: fresh HOME; no AGENT_ENV_* variables were inherited; runtime env has 0 AGENT_ENV_* variables; all paths under /tmp/mcp-aio-clean-machine-Tww6hX
OK package: mcp-aio-console-0.1.75.tgz (78 files, 4700 kB) installed as mcp-aio-console@0.1.75 from the tarball; entry is inside the clean install folder
OK hosts none present: setup detected no host; listed 20 candidates and wrote nothing
OK mcp initialize: handshake completed: server=io.github.LukaszZAtos/agent-env version=0.1.75 protocol=2025-06-18
OK tools/list: 382 tools
OK tool groups: env_overview reports 52 groups; tools/list returns 382 tools in 52 groups
OK memory write: memory_set saved key=clean-machine/zero-config
OK memory search: memory_search found key=clean-machine/zero-config back (hits=1)
OK state folder: .agent-env was created in the new HOME without a manual step (23 files, 1 memory file(s); env_overview roots.home matches)
OK hosts fake configs: detected 14/14 config-file hosts; selected host=claude-code; no command-in-PATH detection
HOST claude-code: detected=yes (config $HOME/.claude.json exists); canWrite=yes target=.claude.json method=cli; reason=config $HOME/.claude.json exists; writePlan=command "claude" was not found in PATH; this is the command to run once claude-code is installed
HOST codex: detected=yes (config $HOME/.codex/config.toml exists); canWrite=yes target=.codex/config.toml method=toml; reason=config $HOME/.codex/config.toml exists; writePlan=dry-run would write .codex/config.toml (toml)
HOST cursor: detected=yes (config $HOME/.cursor/mcp.json exists); canWrite=yes target=.cursor/mcp.json method=json; reason=config $HOME/.cursor/mcp.json exists; writePlan=dry-run would write .cursor/mcp.json (json)
HOST vscode: detected=yes (config $HOME/.config/Code/User/mcp.json exists); canWrite=yes target=.config/Code/User/mcp.json method=cli; reason=config $HOME/.config/Code/User/mcp.json exists; writePlan=command "code" was not found in PATH; this is the command to run once vscode is installed
HOST windsurf: detected=no; canWrite=no; reason=Devin Desktop (formerly Windsurf) config path is not defined by vendor docs; pass --config <path> or set DEVEN_CONFIG (WINDSURF_CONFIG is still accepted). No path was guessed.
HOST gemini-cli: detected=yes (config $HOME/.gemini/settings.json exists); canWrite=yes target=.gemini/settings.json method=cli; reason=config $HOME/.gemini/settings.json exists; writePlan=command "gemini" was not found in PATH; this is the command to run once gemini-cli is installed
HOST copilot-cli: detected=yes (config $HOME/.copilot/mcp-config.json exists); canWrite=yes target=.copilot/mcp-config.json method=cli; reason=config $HOME/.copilot/mcp-config.json exists; writePlan=command "copilot" was not found in PATH; this is the command to run once copilot-cli is installed
HOST goose: detected=yes (config $HOME/.config/goose/config.yaml exists); canWrite=yes target=.config/goose/config.yaml method=yaml; reason=config $HOME/.config/goose/config.yaml exists; writePlan=dry-run would write .config/goose/config.yaml (yaml)
HOST inspector: detected=no; canWrite=no; reason=MCP Inspector has no persistent host config; use the printed command to verify the endpoint.
HOST claude-desktop: detected=yes (config $HOME/.config/Claude/claude_desktop_config.json exists); canWrite=yes target=.config/Claude/claude_desktop_config.json method=json; reason=config $HOME/.config/Claude/claude_desktop_config.json exists; writePlan=dry-run would write .config/Claude/claude_desktop_config.json (json)
HOST zed: detected=yes (config $HOME/.config/zed/settings.json exists); canWrite=yes target=.config/zed/settings.json method=json; reason=config $HOME/.config/zed/settings.json exists; writePlan=dry-run would write .config/zed/settings.json (json)
HOST continue: detected=yes (config $HOME/.continue/config.json exists); canWrite=yes target=.continue/config.json method=json; reason=config $HOME/.continue/config.json exists; writePlan=dry-run would write .continue/config.json (json)
HOST hermes: detected=yes (config $HOME/.hermes/config.yaml exists); canWrite=yes target=.hermes/config.yaml method=yaml; reason=config $HOME/.hermes/config.yaml exists; writePlan=dry-run would write .hermes/config.yaml (yaml)
HOST kiro: detected=yes (config $HOME/.kiro/settings/mcp.json exists); canWrite=yes target=.kiro/settings/mcp.json method=json; reason=config $HOME/.kiro/settings/mcp.json exists; writePlan=dry-run would write .kiro/settings/mcp.json (json)
HOST openclaw: detected=no; canWrite=no; reason=openclaw has no writable mcp-aio config file handled by setup; use the printed snippet in the host app or pass --config <path>.
HOST opencode: detected=no; canWrite=no; reason=opencode has no writable mcp-aio config file handled by setup; use the printed snippet in the host app or pass --config <path>.
HOST antigravity: detected=yes (config $HOME/.gemini/config/mcp_config.json exists); canWrite=yes target=.gemini/config/mcp_config.json method=json; reason=config $HOME/.gemini/config/mcp_config.json exists; writePlan=dry-run would write .gemini/config/mcp_config.json (json)
HOST grok-build: detected=yes (config $HOME/.grok/config.toml exists); canWrite=yes target=.grok/config.toml method=toml; reason=config $HOME/.grok/config.toml exists; writePlan=dry-run would write .grok/config.toml (toml)
HOST postman: detected=no; canWrite=no; reason=postman has no writable mcp-aio config file handled by setup; use the printed snippet in the host app or pass --config <path>.
HOST microsoft-365-copilot: detected=no; canWrite=no; reason=microsoft-365-copilot has no writable mcp-aio config file handled by setup; use the printed snippet in the host app or pass --config <path>.
OK host write report: 14 hosts have a write plan (10 direct file merge, 4 host-CLI plan); 6 report no writable config path; one reason per host

SUMMARY passed=11 failed=0 temp=removed
```

The same script with `--json` exited 0, printed the OK lines on stderr and
printed one valid summary object on stdout (16,254 bytes): `ok=true`,
`passed=11`, `failed=0`, `mcp.tools=382`, `mcp.groups=52`,
`hosts.fakeConfigsPresent.detectedCount=14`,
`hosts.fakeConfigsPresent.writable.length=14`, `state.folder=".agent-env"`,
`state.created=true`, `temp="removed"`.

## 3. What it found and did not find

Found in the fresh empty home:

- The installed tarball is `mcp-aio-console-0.1.75.tgz` (78 files, 4,700 kB),
  installed as `mcp-aio-console@0.1.75`; the running entry is inside the clean
  install folder, not the checkout.
- No host was detected before fake configs were added: `host=null`,
  `detectedHost=null`, 20 candidates listed, home still empty.
- The installed stdio server started with no host and no `AGENT_ENV_*`
  variable. `initialize` completed with `io.github.LukaszZAtos/agent-env`
  `0.1.75` protocol `2025-06-18`; `tools/list` returned **382 tools**;
  `env_overview` listed **52 tool groups**.
- `memory_set` saved `clean-machine/zero-config` and `memory_search` found it
  back (`hits=1`, matching key).
- The server created `.agent-env` in the new HOME with no manual step: 23
  files, 1 memory file, `roots.home` equals the new HOME's `.agent-env`.
- With fake host configs present, detection reported **14/14** config-file
  hosts with one reason each (`config $HOME/... exists`), selected
  `claude-code`, and detected nothing from PATH (PATH contains only Node).
- Setup write report for all 20 matrix hosts: **14 have a write plan**
  (10 direct file merge: `codex`, `cursor`, `goose`, `claude-desktop`, `zed`,
  `continue`, `hermes`, `kiro`, `antigravity`, `grok-build`; 4 host-CLI plans:
  `claude-code`, `vscode`, `gemini-cli`, `copilot-cli`, whose commands are not
  installed in the clean home, stated in each host's plan note). **6 have no
  writable config path** and state one clear reason: `windsurf` (path not
  defined by vendor docs; `--config`/`DEVEN_CONFIG` required), `inspector` (no
  persistent config, printed command only), `openclaw`, `opencode`, `postman`
  and `microsoft-365-copilot` (no writable mcp-aio config file handled by
  setup; printed snippet/portal only). No crash occurred on any host.
- The temp folder was removed at the end (`temp=removed`). All work was under
  that folder; no runner host config was touched.

Not found / not claimed:

- No host CLI command was present in the clean `PATH`; the four CLI-plan
  hosts are detected from their config files and report that their commands
  are missing. Setup dry-run did not apply or write any host config.
- The npx row and npm publishing were not changed.

## 4. CI and gates

Manual dispatch of `ci.yml` on `main` at `cb261ca58f9db9742a4771d4869819f7920a5a96`
(run [50641732461](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50641732461),
job `Host install matrix` [156268082877](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50641732461/job/156268082877)):
the run completed with conclusion `success`, 22 of 22 jobs succeeded. In the
`Host install matrix` job the steps `Build the console image in this job when
Docker is available`, `Run the clean install matrix` and `Prove the zero-config
clean home` all succeeded. The clean-home step needs no Docker and ran with
Docker present in this job; the script has no Docker dependency. Its JSON was
tee'd to `/tmp/r400-clean-machine.json` at the end of the job.

Dispatch job log lines (timestamps removed):

```text
OK env: fresh HOME; no AGENT_ENV_* variables were inherited; runtime env has 0 AGENT_ENV_* variables; all paths under /tmp/mcp-aio-clean-machine-8sUP2K
OK package: mcp-aio-console-0.1.75.tgz (78 files, 4698 kB) installed as mcp-aio-console@0.1.75 from the tarball; entry is inside the clean install folder
OK hosts none present: setup detected no host; listed 20 candidates and wrote nothing
OK mcp initialize: handshake completed: server=io.github.LukaszZAtos/agent-env version=0.1.75 protocol=2025-06-18
OK tools/list: 382 tools
OK tool groups: env_overview reports 52 groups; tools/list returns 382 tools in 52 groups
OK memory write: memory_set saved key=clean-machine/zero-config
OK memory search: memory_search found key=clean-machine/zero-config back (hits=1)
OK state folder: .agent-env was created in the new HOME without a manual step (23 files, 1 memory file(s); env_overview roots.home matches)
OK hosts fake configs: detected 14/14 config-file hosts; selected host=claude-code; no command-in-PATH detection
OK host write report: 14 hosts have a write plan (10 direct file merge, 4 host-CLI plan); 6 report no writable config path; one reason per host
  "ok": true,
    "tools": 382,
    "groups": 52,
      "detectedCount": 14,
  "passed": 11,
  "failed": 0,
  "temp": "removed"
```

The push run for the same head ([50641707451](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50641707451),
job 156263136215) also passed `Prove the zero-config clean home` with the same
numbers (`tools=382`, `groups=52`, `detectedCount=14`, `passed=11`, `failed=0`).

Check-runs for head `cb261ca5`: **51 total, 49 success, 2 failure**. The two
failures are the known site checks that stay red on the deploy credential:
`Page against the repository` and `Deploy production site`.

Local gates for R400:

- `npm test` (console, 88 suites): exit 0
- `npm run lint` (console): exit 0 (`tsc --noEmit`)
- `npm run build` (console): exit 0
- `npm run verify:docs` (`agent-env-mcp-server`): exit 0
- `MCP_AIO_DIR=. npm run check:facts` (root): exit 0, 0.1.75 with 382 tools in
  52 groups, 20 hosts, 88 suites, 7 profiles
- `npm run verify:generated` (console): exit 0, 9/9 artifacts fresh
- `npm run security:scan` (console, after rebase): exit 0, high=0 medium=112
  files=375 packages=391 surfacePin=match surfaceManifest=match
- `npm run i18n:gate` (console): exit 0
- New script: `node console/scripts/clean-machine.mjs`: exit 0, 11 passed,
  0 failed, temp removed; `--json` exit 0 with valid JSON summary on stdout.

The two known site checks (`Page against the repository`, `Deploy production
site`) stay red on the missing deploy credential; they were left alone.

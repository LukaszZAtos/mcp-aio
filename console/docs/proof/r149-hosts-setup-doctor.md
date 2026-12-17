# R149 — Hermes Agent and the remaining config hosts in setup/doctor

Date: 2026-12-17 (UTC). Round 15, gap L3
(`console/docs/research/round15-2026-12.md` section L3). Version stays
`0.1.72`, tools 378 in 52 groups, suites 88; no `npm publish`, tag, force push,
`server.json`, registry, nightly, site, MCP Apps or `tools/list` change.

## What changed

- `SETUP_HOSTS` (root `agent-env-mcp-server/src/setup-installer.ts` and the
  console mirror) grows from 9 to 13: `claude-desktop`, `zed`, `continue`,
  `hermes` (alias `hermes-agent`); appended so the original 9 candidates keep
  their order.
- Detection:
  - `hermes`: `hermes` command in `PATH` and `~/.hermes/config.yaml` or the
    `~/.hermes` directory.
  - Claude Desktop: `claude_desktop_config.json` or its directory
    (`~/.config/Claude` on Linux, `~/Library/Application Support/Claude` on
    macOS, `%APPDATA%\Claude` on Windows).
  - Zed: `~/.config/zed/settings.json` (Windows `%APPDATA%\Zed\settings.json`)
    or the `zed` config directory.
  - Continue: `~/.continue/config.json` or the `~/.continue` directory.
- Target files and merges:
  - Hermes YAML (`~/.hermes/config.yaml`, `mcp_servers`): line-based merge with
    no new dependency; keeps other servers (`other`), nested keys (`tools`),
    top-level keys (`model`, `lifecycle`) and comments; renames/removes legacy
    `agent-env`; replaces the entry in place; inline `mcp_servers`, inline
    entries or tab indentation fail with `INVALID_CONFIG` instead of an
    overwrite; `--config <path>` covers profile files
    (`~/.hermes/profiles/...`).
  - JSON: Claude Desktop/Continue use `mcpServers`, Zed uses `context_servers`;
    `mergeJson` keeps other servers and top-level keys; `inspectJsonText` and
    `jsonContainsEntry` understand `context_servers`.
  - Every `--apply` writes a 0600 backup and a 0600 file; dry-run changes
    nothing; second apply returns `unchanged`.
- Hermes auth:
  - Default `url` + `auth: oauth`; `setup` never runs interactive
    `hermes mcp add` and puts `hermes mcp add mcp-aio --url <url> --auth oauth`,
    `hermes mcp login mcp-aio`, OAuth-over-SSH and the URL-mode elicitation
    limitation in `notes`.
  - Explicit token variant only with `--auth token` (Hermes only) or
    `--token-env VAR`: `headers.Authorization: "Bearer ${AENV_TOKEN}"` (or
    `${VAR}`), no `auth: oauth`, no literal token. `--auth token` on another
    host is rejected (`INVALID_AUTH`).
  - `config hermes --oauth` prints `auth: oauth`; `config hermes --oauth --auth
    token` prints only the header reference; `config-snippets.ts` and
    `hostconfig.ts` (`HOSTS` now has `zed`, `continue`, `hermes`) match.
- `doctor --host hermes|claude-desktop|zed|continue` uses the same inspection:
  reports entry name, path, stored URL and auth kind (`OAuth (auth: oauth), no
  authorization header` or `authorization header reference present (value
  hidden)`), never header values or secrets; missing entry is `warn`.
- R146 rules stay: `--token`, `--oauth-client-secret`, `--header` and similar
  secret arguments are rejected without echoing the value; missing
  `--oauth-client-id` for Copilot `--auth client-credentials` is still an error.
- Docs:   `console/docs/hosts/hermes.md` (OAuth first, setup/doctor, YAML merge,
  SSH, elicitation), new cards `console/docs/hosts/claude-desktop.md`,
  `console/docs/hosts/zed.md`, `console/docs/hosts/continue.md`, updated
  `console/docs/hosts/README.md`, `console/docs/doctor.md`,
  `console/README.md`, and `console/CHANGELOG.md` under `0.1.72` (R149 entry).
- Tests only in existing files: `doctor-config.test.mjs` (config Hermes
  OAuth/token, Hermes YAML dry-run/apply/merge/backup/doctor/token switch,
  JSON Claude Desktop/Zed/Continue merge/doctor, detection + 13 candidates) and
  `verify-install.mjs` (Hermes plan/apply/doctor, `config hermes`, new hosts'
  `config --oauth`, 13 candidates and `--print-host-config all`). No new suite.

## Verification run locally

After rebasing on `origin/main` at `f46849d` (R151; includes R148/R144/R145):

| Check | Result |
| --- | --- |
| `cd agent-env-mcp-server && node --test scripts/doctor-config.test.mjs` | 15 passed, 0 failed (3 new R149 tests; 81.9 s before the rebase, repeated pass in `npm test`) |
| `cd agent-env-mcp-server && npm test` (`build`, `test:gate`, `verify:registry`, `verify:docs`, `smoke`) | exit 0; `555 passed, 0 failed`; `verify:docs 29 files` with no problems |
| `cd agent-env-mcp-server && npm run verify:install` | exit 0; `all checks passed against the installed tarball` (new checks: `setup --host hermes plans auth: oauth YAML...`, `setup --host hermes --auth token rejects a token argument...`, `setup --apply merges Hermes YAML with a 0600 backup...`, `doctor --host hermes reports...`, `config hermes defaults to auth: oauth...`, `config --oauth covers Claude Desktop, Zed and Continue...`) |
| `cd console && npm run lint` (`tsc --noEmit`) | exit 0 |
| `cd console && npm run typecheck` (`tsc --noEmit`) | exit 0 |
| `cd console && npm run build` | exit 0 (`dist-server/` rebuilt) |
| root `npm run check:facts` | exit 0: `facts match: 0.1.72 with 378 tools in 52 groups, 88 test suites, 7 client profiles (github main)` |
| `cd console && npm run security:scan` (after the last rebase) | exit 0; `high=0 medium=74 files=281 packages=391 report=docs/proof-security/dependency-scan.md`; fresh report committed (source lines 153602 -> 153804) |
| `cd console && npm test` | Not run in full on this VM (the full console suite exceeds the 5-minute command window); changes in `console/agent-env-mcp-server/src` compile/typecheck and CI runs the full suite. |

`console/p3/note.txt` was already untracked before R149; it is not staged or
included.

## CI

First commit: pending. This section is updated in the follow-up proof commit
after CI finishes on `main`.

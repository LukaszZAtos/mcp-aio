# Opt-in QA mode (extended verify tools) — R466 / T191

**Date:** 2026-12-22. **Version:** 0.1.75; default surface **391 tools in 52
groups**, 7 profiles, 20 hosts, 88 suites. **Scope:** documentation and an
operator example only. This page adds no tool, no dependency, no `tools/list`
byte and no prefix-hash change; it documents an existing opt-in switch.

## What the switch does

The default server does **not** register the extended verification tools.
Setting either environment variable before the server starts turns them on:

```bash
AGENT_ENV_EXTENDED_VERIFY=1
# or
AGENT_ENV_EXTENDED_WORKFLOWS=1
```

Both flags register the same block in `agent-env-mcp-server/src/runtime.ts`
(`registerVerificationAndWorkflowCatalogTools`) and add **15 additional tools** to the
live list of whichever profile that token/connection uses: the 11 `verify_*`
tools below, plus `workflow_match_task`, `workflow_catalog_install`,
`workflow_auto_execute` and `tool_recommend_plan`. With the flag off, the
default profile counts stay exactly as published (full 391, coding 40,
gateway 5). Turning it on is an operator decision: it widens the surface and
some tools execute local commands or open a browser/HTTP request.

## Host example (local stdio)

Pass the variable through the host's MCP server environment; never put a token
in a repository file:

```json
{
  "mcpServers": {
    "mcp-aio": {
      "command": "node",
      "args": ["/opt/mcp-aio/current/console/dist-server/stdio.mjs", "--profile", "full"],
      "env": {
        "AGENT_ENV_EXTENDED_VERIFY": "1",
        "AGENT_ENV_WORKSPACE_DIR": "/path/to/workspace"
      }
    }
  }
}
```

For the hosted console, add the same line to the systemd unit (for example a
drop-in `Environment=AGENT_ENV_EXTENDED_VERIFY=1`) and restart the service; a
running process reads the switch at start. For the remote `/mcp` endpoint the
flag belongs to the server process, not to the client URL; a token still needs
the `mcp:call` scope and its profile is clamped by the server.

## The 11 `verify_*` tools and their limits

All of them are registered only behind the switch. "Read-only" below means the
tool does not change repository state; it does not mean it is harmless.

| Tool | What it does | Side effects and limits |
| --- | --- | --- |
| `verify_typecheck` | Runs `tsc --noEmit` in the workspace and returns structured diagnostics. | Executes a local command in the workspace (`npx --no-install tsc`); can be slow on large trees; timeout is a tool argument. |
| `verify_test_suite` | Runs an allowlisted test runner (`npm_test`, `vitest`, `node_test`, or a workspace `tsx_file`) and parses pass/fail output. | Executes local test code in the workspace and may write caches/build output; runner and timeout are bounded by the schema. |
| `verify_build` | Runs the workspace production build (`npm run build`). | Executes local build and writes build output (for example `dist/`); not read-only on disk. |
| `verify_http_contract` | Sends an SSRF-guarded HTTP request and checks status, latency, text presence and required JSON dot-paths. | Outbound network to the caller URL; no arbitrary methods/body beyond the schema; credentials are not injected. |
| `verify_ui_browser_e2e` | Launches headless Chromium over CDP and checks console/network errors and Desktop+Mobile overflow. | Opens Chromium and the target URL; outbound network/browser process; needs the configured Chromium binary. |
| `verify_accessibility` | DOM rule check in headless Chromium: document `lang`, title, heading structure, `<main>` landmark, unlabeled inputs and empty interactive controls. | Launches Chromium to the URL. **This is a DOM rule check, not full axe-core/WCAG rules**; do not use it as an axe replacement or claim full WCAG conformance. |
| `verify_security_static` | Static scan of workspace source for common secret patterns, unsafe HTML sinks, `eval`, unrestricted child process, `javascript:` hrefs, dialogs and inline styles. | Local read-only scan; secret rules are the shared list from `secret_scan` (R464). Path and file caps apply; patterns are hints, not proof of absence. |
| `verify_diff_review` | Git status/diff summary, merge-conflict markers and TODO hygiene. | Local read-only Git calls; uses the safe Git environment/arguments. |
| `verify_work_gate` | Composite gate: Git diff, TypeScript, static security, optional build, HTTP contract and Chromium E2E, returning PASS/WARN/FAIL. | Runs the selected sub-checks, so it inherits every side effect above (local commands, optional build, network, Chromium); pass explicit flags to keep the scope small. |
| `verify_mcp_tools_health` | Spins up an in-memory MCP client, audits registered tool schemas/annotations and runs live read-only JSON-RPC smoke probes. | Local in-memory check; no workspace writes; schema audit of the current registry. |
| `verify_repo_secrets_hygiene` | Scans workspace files, tracked index, `.gitignore` coverage, author metadata and recent Git history for leaked credentials or sensitive files. | Local read-only Git/file scan with secret redaction; file caps apply; uses the shared secret rules from `secret_scan` (R464). |

Also behind the switch: `workflow_match_task` (matches a task to a domain
workflow), `workflow_catalog_install` (writes a workflow blueprint into the
workflow store), `workflow_auto_execute` (matches, installs and runs a
workflow, optionally running `verify_work_gate`) and `tool_recommend_plan`
(read-only minimal-toolset recommendation).

## Operator guidance

- Prefer `verify_diff_review`, `verify_security_static`,
  `verify_repo_secrets_hygiene` and `verify_typecheck` for pre-commit checks;
  run `verify_build`, `verify_ui_browser_e2e` and `verify_http_contract` only
  when the task needs them and the environment has the binary/network.
- Keep `AGENT_ENV_EXTENDED_VERIFY=1` out of shared production units unless an
  operator explicitly wants the wider surface; the default 391-tool server
  already gives agents `test_*`, `git_*`, `secret_scan` and the read-only
  browser tools.
- The existing optional flags are summarised in
  [proof/consolidation-optional-nightly.md](proof/consolidation-optional-nightly.md);
  this page is the dated, current list for QA mode.

Proof: `console/docs/proof/r466-qa-mode.md`.

# R189: red CI jobs on `main` — `Packed tarball` and `Dependency and surface scan`

Date: 2026-12-18. Base: `main` at `ab12e72d` (R183) after `git pull --rebase origin main`.
Version stays 0.1.72, 391 tools / 52 groups / 88 suites.

## 1. `Packed tarball`

### Cause

R178 added the `kiro` host to `SETUP_HOSTS`, so `agent-env-mcp-server setup --print --json`
in an empty home lists **14** candidates (`claude-code`, `codex`, `cursor`, `vscode`,
`windsurf`, `gemini-cli`, `copilot-cli`, `goose`, `inspector`, `claude-desktop`, `zed`,
`continue`, `hermes`, `kiro`). `agent-env-mcp-server/scripts/doctor-config.test.mjs`
was updated to 14, but `agent-env-mcp-server/scripts/verify-install.mjs` still asserted
`noHostPlan.candidates.length === 13` and only checked the four older hosts.
So the CI step `Follow the documented first run against the tarball`
(`npm run verify:install`) failed on the check
`setup --print --json without a host lists candidates`; the earlier npx step and
`npm run smoke` were fine.

### Fix

`agent-env-mcp-server/scripts/verify-install.mjs`: the expected candidate count is 14
and the named-host check now also requires `kiro`. The server code, hosts, docs and
other thresholds are unchanged.

### Local reproduction (as in the workflow)

- `agent-env-mcp-server`: `npm ci`, `npm run build`, `npm pack` -> `agent-env-mcp-server-0.2.0.tgz`
- installed into a fresh directory (`/tmp/agent-env-install`), `agent-env-mcp --version` -> `agent-env 0.2.0`
- `AGENT_ENV_MCP_BIN=<installed>/node_modules/agent-env-mcp-server/dist/index.js`
- before the fix: `npm run verify:install` exit 1, `1 failed` (`setup --print --json without a host lists candidates`), `npm run smoke` exit 0 (`557 passed, 0 failed`)
- after the fix: `npm run verify:install` exit 0 (`all checks passed against the installed tarball`), `npm run smoke` exit 0 (`557 passed, 0 failed`)

## 2. `Dependency and surface scan`

### Cause

The committed `console/docs/proof-security/dependency-scan.md` on `ef322bdb` was stale by
one field: it recorded `Source lines scanned | 156697`, while `npm run security:scan` on
that tree counts `156843` (the source changed in R180/R182 and the report was not
regenerated). The workflow runs `npm run security:scan` and then
`git diff --exit-code -- docs/proof-security/dependency-scan.md`, so this one-line mismatch
failed the job. No high finding exists (high=0, medium=74, files=285, packages=394).

### Fix

On current `main` (`ab12e72d`, R183) the report is already refreshed; `npm run security:scan`
on the current tree exits 0 with `high=0 medium=74 files=285 packages=394` and produces
**no diff** against the committed report. No change to the report or thresholds is needed
in this task.

## Gates (run on the final tree)

| Gate | Result |
| --- | --- |
| `agent-env-mcp-server`: `npm run verify:install` against installed tarball | exit 0 |
| `agent-env-mcp-server`: `npm run smoke` against installed copy | exit 0 (557 passed) |
| `console`: `npm run security:scan` | exit 0, high=0 medium=74 files=285 packages=394, no report diff |
| `console`: `npm test` (88 suites) | exit 0 |
| `agent-env-mcp-server`: `npm test` | exit 0 (the timing checks in `doctor-config.test.mjs` need an idle machine; one concurrent run hit the 3 s limit, rerun alone passed) |
| `console`: `npm run lint` | exit 0 |
| `console`: `npm run build` | exit 0 |
| `console`: `npm run i18n:gate` | exit 0 (103 UI files, 96 allowlisted texts, 3 allowlisted paths) |
| `agent-env-mcp-server`: `npm run verify:docs` | exit 0 |
| root: `npm run check:facts` | exit 0 |

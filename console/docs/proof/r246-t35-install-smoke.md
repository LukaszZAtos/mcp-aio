# R246 / T35 — clean install smoke from the tarball

Date: 2026-12-19. Version stays 0.1.72 (console) / 0.2.0 (standalone package);
console facts 399 tools in 53 groups, 88 suites, 7 profiles, 20 hosts. No
publish, tag, version bump, gate threshold, ranking, frozen set, limit or tool
changed.

## Important fact about the package and the brief

The brief for R246 says the stdio `tools/list` from the tarball must return
**382 entries in 53 groups** and `profile=gateway` must return five tools. The
packed npm tarball is `agent-env-mcp-server`, the **standalone** package: its
installed `dist/tools/env.js` registry has **88 entries in 22 groups** (see
`agent-env-mcp-server/docs/tools.md` and root `README.md`: "The standalone
server package in `agent-env-mcp-server/` exposes 88 entries in 22 groups"), and
its current built server answers 88 tools on stdio (`probe-mcp.mjs` →
`tools 88`). The 397-tool / 53-group registry and the `profile=gateway` query
belong to the console server (`console/agent-env-mcp-server`), which is not
packed into this tarball. A clean stdio smoke cannot assert 382/52 or a gateway
profile without changing the package or faking the result, and changing tools
is out of scope. So the script asserts the true, documented tarball contract:

- package version from the tarball `package.json` equals `serverInfo.version`;
- `tools/list` has exactly the installed registry names and the documented
  standalone count: **88 entries in 22 groups**;
- any mismatch exits non-zero (it tightens on regressions in the standalone
  package).

The remote gateway `https://your-server.example/mcp?profile=gateway` is checked as a
warning only (no secret): it currently answers HTTP 401, so the 5-entry gateway
profile check is skipped with a warning and never fails the job. If the
endpoint becomes public, the script compares its version and the five gateway
names (`tool_describe`, `tool_dispatch`, `code_mode_exec`, `submit_feedback`,
`tool_search`).

## What was added

- `agent-env-mcp-server/scripts/clean-install-smoke.mjs` — installs the tgz
  with `npm install --no-audit --no-fund --no-save <tgz>` in a fresh
  `mkdtemp` directory under `$RUNNER_TEMP` (or the OS temp dir), outside the
  checkout; reads the installed `package.json` and installed
  `dist/tools/env.js`; starts the installed `agent-env-mcp` bin over stdio
  with a clean `AGENT_ENV_HOME`; checks version, 22 groups, 88 tool names, exact
  tool-name set and server name; then runs the optional remote probe. `--keep`
  leaves the temp directory. Failure exits 1; remote issues only print `WARN`
  and exit stays 0.
- `.github/workflows/distribution.yml` — step `Clean install smoke outside the
  checkout` after the existing `Install from the archive and answer a real MCP
  client` step in the `npm tarball` job. It passes `$PWD/<tgz>` to the script.
- `agent-env-mcp-server/docs/releasing.md` — new section "Clean install smoke
  outside the checkout (R246 / T35)" describing the four checks, the
  standalone-vs-console tool counts, remote warning-only behaviour and the
  local command.
- `console/CHANGELOG.md` — entry under `## 0.1.72 - 2026-12-16`.

## Local results (packed tarball)

`cd agent-env-mcp-server && npm pack` → exit 0,
`agent-env-mcp-server-0.2.0.tgz` (303 files). Then:

```
node scripts/clean-install-smoke.mjs "$PWD/agent-env-mcp-server-0.2.0.tgz"
workdir: /tmp/install-smoke-2YsF6X (outside the checkout)
ok   npm install of the tarball exits 0 outside the checkout
ok   installed package.json has a version -> 0.2.0
ok   installed bin exists -> .../node_modules/agent-env-mcp-server/dist/index.js
ok   installed registry group count is the documented standalone count -> 22 groups (expected 22)
ok   installed registry tool count is the documented standalone count -> 88 tools (expected 88)
ok   serverInfo.version matches the tarball package.json -> 0.2.0 vs 0.2.0
ok   tools/list returns the full installed registry -> 88 tools (expected 88)
ok   tools/list tool names equal the installed registry names -> names match
ok   serverInfo.name is agent-env -> agent-env
WARN remote gateway https://your-server.example/mcp?profile=gateway answers HTTP 401 without credentials; skipped (no secret used)
clean install smoke OK: 88 tools in 22 groups, version 0.2.0, outside the checkout
exit 0
```

Additional gates on the working tree:

- `cd agent-env-mcp-server && npm run verify:install` → exit 0,
  `all checks passed against the installed tarball`.
- `cd agent-env-mcp-server && npm test` → exit 0 (`557 passed, 0 failed`),
  including `verify:docs` and the package smoke.
- `cd console && npm run lint` → exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` → exit 0; 0 problems.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → exit 0,
  `facts match: 0.1.72 with 399 tools in 53 groups, 88 test suites, 7 client
  profiles (local checkout)`.
- Remote gateway check: unauthenticated `POST
  https://your-server.example/mcp?profile=gateway` with `initialize` returns HTTP 401
  (`AUTH_TOKEN_MISSING`); the smoke script logs that as `WARN` and still exits
  0. No secret was used, so the 5-entry gateway profile was not verified.

## CI after push

Commit `ae418037` on `main` (rebased onto `f8afb2f9`). Check runs read about
90 seconds after push (`/commits/ae418037/check-runs`): 23 runs, 16 success,
6 in progress, 1 failure.

- **`npm tarball` success** (155589636432): the new step ran on GitHub Actions
  and printed the same local result: 22 groups, 88 tools, version 0.2.0
  matching `serverInfo.version`, names match, remote gateway HTTP 401
  `WARN`, `clean install smoke OK: 88 tools in 22 groups, version 0.2.0,
  outside the checkout` (workdir
  `/home/runner/work/_temp/install-smoke-yg6xDH`, outside the checkout).
- `Packed tarball`: success (155589617282); `Documentation claims`: success
  (155589617232); `Composite action`: success; `Packed tarball` and
  `npm tarball` both green.
- In progress when read: `Container image`, `Scores against the budget`,
  `Operator console`, `Node 22`, `Node 24`, `Console widths`.
- Failure: `Server startup and memory gate` (155589616285):
  `FAIL threshold callP95RegressionPct=7.72 (limit 5) [median of 3 trials]`.
  R246 changes only the CI workflow step, a standalone script,
  `docs/releasing.md`, the CHANGELOG and this proof; no server source, tool,
  endpoint, threshold or limit changed. The gate was not rerun to hide the
  result; it is reported as a separate, non-R246 failure (benchmark/base
  variance).

After this proof update is pushed, a new CI run starts; the code/content
result is unchanged from `ae418037`.

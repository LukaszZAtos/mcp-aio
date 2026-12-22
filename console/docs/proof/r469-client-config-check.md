# R469 / T194 workspace MCP client config check — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `c4f41cbc`
(R465 / T190 `code_health` and T192 / R468 OpenAPI validation already landed). Version stays `0.1.75`, 391 tools
in 52 groups, 88 suites, 7 profiles, 20 hosts.

## 1. Task

Round 41 row 6: after VS Code moved new MCP configs to `.mcp.json` /
`~/.copilot/mcp-config.json` under `mcpServers` and deprecated the `.vscode/mcp.json`
`servers` key (Local harness removed February 2027), the agent could not check a
workspace config for stale keys, unsupported `${input:...}` variables,
unsupported `envFile`, duplicate server names or plaintext credentials. Adds 0
MCP tools.

## 2. Change

- New `console/agent-env-mcp-server/src/lib/client-config-check.ts`:
  `checkClientConfigs(config, paths)` resolves each path with
  `resolveInsideReal` against `workspaceDir` then `sandboxDir` (symlinks and
  escapes refused), reads at most 10 files and 256 KiB each, never writes,
  uses no network and never includes a raw value in its result. It reuses
  `SECRET_RULES` and `maskSecretMatch` from the shared R464 secret module.
  Findings: `stale_servers_key`, `missing_mcp_servers_key`,
  `unsupported_input_variable`, `unsupported_env_file`,
  `duplicate_server_name`, `likely_plaintext_secret` (rule id + masked match +
  field path), `parse_error`, `too_large`, `not_found`, `not_a_file`,
  `outside_allowed_roots`, `unreadable`; per-file and global caps; counts and
  `truncated` flag.
- `console/agent-env-mcp-server/src/tools/env.ts`: `env_check` input schema
  gains optional `clientConfigPaths` (`string[1..300]`, max 10). The default
  call and description are unchanged; only calls that pass the array add
  `clientConfigCheck`. No new tool, no group change.
- Docs: `console/docs/hosts/README.md` gains the R469 check section and current
  measured token table; profile token tables in `console/docs/self-setup.md` and
  `docs/distribution.md` are aligned; CHANGELOG entry.
- Regenerated on the T190 base: tools snapshot, surface pin, capability map,
  host schema scan, profile token cost (`minimal 10,415`, `coding 18,338`,
  `orchestrator 33,620`, `research 77,623`, `ops 98,359`, `full 171,874`
  estimated tokens; measured r50k tokens `11,785`, `20,915`, `37,806`, `88,304`,
  `112,216`, `196,210`; gateway stays `2,554`), context-cost prefix hashes and
  model, R15 task-cost report and site facts.

## 3. Verification

```text
cd console && npx tsc --noEmit
(no output, exit 0)

cd console && npx tsx tests/execution-security.test.ts
...
PASS R469 client config check: files=5 findings=11 secrets=3 masked=yes writes=no
ALL EXECUTION SECURITY TESTS PASSED
EXIT:0
```

The new `testR469ClientConfigCheck` builds a temp workspace/sandbox and asserts:

- legacy `servers` key -> `stale_servers_key`, `${input:workspaceFolder}` ->
  `unsupported_input_variable`, `envFile` -> `unsupported_env_file`,
  `GitHub`/`github` duplicate -> `duplicate_server_name`;
- likely secrets in args, env and `Authorization` header are reported with
  masked matches (`ghp_...`/`[REDACTED]`) and the serialized result does not
  contain either raw sentinel token;
- missing file, absolute path outside both roots, lexical `..` escape and a
  symlink target produce `not_found` / `outside_allowed_roots` and are never
  read;
- result declares `readOnly: true`, `writes: false`, `network: false`.

After regeneration:

```text
cd console && npx tsx scripts/context-cost-check.mts --check
PASS context cost check: 116 USD figures ... match 59 recomputed values within $0.01

npx tsx scripts/context-cost-ci.mts --recorded
PASS context-cost CI (recorded): all 7 profile prefix hashes and token totals, every documented USD figure, and the site cost data match their committed values

npx tsx scripts/verify-generated.mts
PASS verify:generated: 18/18 artifacts fresh

npx tsx tests/site-calculator-data.test.ts   EXIT:0
npx tsx tests/site-start-data.test.ts       EXIT:0
```

R15 task-cost eval rerun (`npx tsx scripts/task-cost-eval.mts`, EXIT 0):
per-task averages gateway 59,836.6, coding 175,733.2, full 1,613,267.2 tokens
(gateway 59,837; coding 175,733; full 1,613,267 in `tasks.md`). The recorded
`R14_TASKS` arrays and all recomputed USD figures were updated and matched.

Full `npm test` EXIT:0 (all suites) passed on the same change set before T190
and T192 landed. On the final `c4f41cbc`-based tree the targeted suites
`execution-security`, `tool-surface`, `capabilities`, `search-probe-view`,
`context-ci-hook`, `tool-descriptions-scan`, `host-smoke`,
`site-calculator-data` and `site-start-data` all passed EXIT:0, together with
`context-cost-ci --recorded` and `verify:generated` 18/18. No tool count,
profile, host, version, dependency or suite count change.

## 4. Limits (stated, not fixed here)

- Client config scanning is a local heuristic: a clean result is not proof that
  a file has no secret.
- `${input:...}` is flagged as unsupported by VS Code MCP configs; `${env:NAME}`
  and other host-specific substitutions are left alone.
- Default `env_check` response and tool count are unchanged; operators must pass
  `clientConfigPaths` explicitly.

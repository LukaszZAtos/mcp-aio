# R313 — one-command setup for every documented host (proof)

Date: 2026-12-19. Base: `main` after `git pull --rebase origin main` at
`97091a13`. Version stays 0.1.72; 400 tools in 53 groups, 88 test suites, 7
client profiles, 20 hosts, 6 languages. No server behaviour, host list,
threshold, conformance baseline, site or console UI change. `runtime.ts`, git
tools, console routes, workflows, `context-cost-check.mts` and frozen probe
files were not touched.

## Coverage on main (before this round)

The host list is `SETUP_HOSTS` in
`console/agent-env-mcp-server/src/setup-installer.ts` (20 ids, checked by
`console/tests/host-smoke.test.ts` against `HOST_MATRIX`). The `config <host>`
command uses `CONFIG_HOSTS` in `config-snippets.ts`; the legacy `--config <host>`
/ `--print-host-config` path uses `HOSTS` in `hostconfig.ts` (20 host ids plus
the `json` alias). Doc pages are `console/docs/hosts/<host>.md`.

On main all 20 host ids already had a config entry in both generator tables and
an existing host page: **0 hosts gained a config and 0 still lack one**. What
was missing was the guard and the docs: no test tied the host list to the config
tables, 14 host pages did not name the `config <host>` command, the Cursor
remote entry carried a `type` field that Cursor does not read, and `doctor` did
not report coverage. This round closes those gaps.

| Host id | Config entry | Doc page | Test (after R313) |
| --- | --- | --- | --- |
| claude-code | yes | yes | yes |
| codex | yes | yes | yes |
| cursor | yes | yes | yes |
| vscode | yes | yes | yes |
| windsurf | yes | yes | yes |
| gemini-cli | yes | yes | yes |
| copilot-cli | yes | yes | yes |
| goose | yes | yes | yes |
| inspector | yes | yes | yes |
| claude-desktop | yes | yes | yes |
| zed | yes | yes | yes |
| continue | yes | yes | yes |
| hermes | yes | yes | yes |
| kiro | yes | yes | yes |
| openclaw | yes | yes | yes |
| opencode | yes | yes | yes |
| antigravity | yes | yes | yes |
| grok-build | yes | yes | yes |
| postman | yes | yes | yes |
| microsoft-365-copilot | yes | yes | yes |

"Config entry" means a non-null snippet from `renderConfigSnippet(host, entry,
{ oauth: true })` with `https://your-server.example/mcp?profile=gateway` and a token
variant that keeps only an environment reference, plus a non-error result from
the legacy `renderHostConfig(host, entry, { remote: true })`; every host also
renders a local snippet. "Test" was yes only for the matrix/doc-page checks
before R313 and is now yes for config and docs together.

## What changed

- **Drift test** in `console/tests/host-smoke.test.ts` (after the temporary
  home is set): for every `SETUP_HOSTS` id it asserts `CONFIG_HOSTS` and `HOSTS`
  contain the id, the remote/local/token snippets render, the remote snippet
  uses the gateway URL, the token variant has no `aenv_...` value, the legacy
  `renderHostConfig` renders, and `docs/hosts/<host>.md` names `config <host>`
  and links at least one vendor source. Cursor remote must have no `type` in
  both generator paths. Adding a host to the list without a config entry or a
  page now fails this test.
- **Cursor shape fix** in `agent-env-mcp-server/src/config-snippets.ts` and
  `agent-env-mcp-server/src/hostconfig.ts` (and their console mirrors, kept
  identical): remote entries are `{ url }` with optional `headers` and no
  `type`, matching `console/docs/hosts/cursor.md` and
  <https://cursor.com/docs/mcp>. Before: `"type": "http"`; after:

```json
{
  "mcpServers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}
```

- **Doc pages**: `## One-command config` added to the 14 pages that did not
  name `config <host>`: claude-code, codex, cursor, vscode, windsurf,
  gemini-cli, goose, inspector, openclaw, opencode, antigravity, grok-build,
  postman and microsoft-365-copilot. The other 6 pages (copilot-cli,
  claude-desktop, zed, continue, hermes, kiro) already documented it. Every
  page keeps its vendor doc links; the generator commands are
  `config <host> --oauth` (remote URL with `gateway` profile, OAuth) and
  `config <host> --oauth --token-env AENV_TOKEN` (Bearer as an environment
  reference), with the local `node` command line printed when `--oauth` is
  omitted. Inspector, Postman and Microsoft 365 Copilot pages note that the
  command prints the CLI/URL instructions because those hosts keep no
  persistent config file.
- **Doctor coverage** in `agent-env-mcp-server/src/doctor.ts` and the console
  copy: a `host coverage` line is always printed and a `hostCoverage` object
  is added to `doctor --json` (`hosts`, `configEntries`, `docPages`,
  `missingConfig`, `missingDocs`, `docsDir`). It checks `SETUP_HOSTS` against
  `CONFIG_HOSTS`, `HOSTS` and `docs/hosts/<id>.md`. A documented host without
  a config entry prints `warn` and never changes the exit code; only `fail`
  lines do.

Output from `cd console && npx tsx agent-env-mcp-server/src/index.ts doctor
--json` and from root `npx tsx agent-env-mcp-server/src/index.ts doctor --json`
(exit 0 both):

```
ok host coverage: 20/20 hosts have a config entry; 20/20 have a host page; 0 documented only
hostCoverage: {"hosts":20,"configEntries":20,"docPages":20,"missingConfig":[],"missingDocs":[],"docsDir":".../console/docs/hosts"}
```

## Gates

- `cd console && npm run lint` -> exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (29 files, 171
  links, claims and reference counts unchanged).
- root `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> exit 0 (0.1.72, 400
  tools in 53 groups, 88 suites, 7 profiles).
- `cd console && npm run security:scan` -> exit 0: `high=0 medium=90 files=325
  packages=394 poisoningTools=382 poisoningSkills=6 poisoningBridge=0
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match`; the script refreshed
  `console/docs/proof-security/dependency-scan.md` for the changed source
  files.
- `cd console && npx tsx tests/host-smoke.test.ts` -> exit 0 (`PASS R103 host
  smoke ... 7179 ms`), including the new R313 drift block.
- `cd console && npm test` -> ran all 60 chained entries to the final
  `context-ci-hook.test.ts: ok (...)` line with no `FAIL`, `not ok` or
  `AssertionError` in the log; the host smoke entry passed inside it
  (`PASS R103 host smoke ...`). About 9 minutes; suite count stays 88.

## Generated remote config per host (`config <host> --oauth`)

All 20 were rendered from `renderConfigSnippet` with entry path
`/tmp/entry.mjs`; no host needed a new entry on main. Full output:

```
### cursor
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "mcpServers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### claude-code
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### codex
# Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.
[mcp_servers.mcp-aio]
url = "https://your-server.example/mcp?profile=gateway"

### vscode
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "servers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### windsurf
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference. Devin Desktop (formerly Windsurf) config: ~/.config/devin/mcp_config.json or .devin/mcp_config.json; pass the path explicitly when it differs.",
  "mcpServers": {
    "mcp-aio": {
      "serverUrl": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### gemini-cli
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "mcpServers": {
    "mcp-aio": {
      "httpUrl": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### copilot-cli
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway",
      "tools": [
        "*"
      ]
    }
  }
}

### goose
# Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.
extensions:
  mcp-aio:
    type: streamable_http
    uri: "https://your-server.example/mcp?profile=gateway"
    enabled: true
    timeout: 300

### inspector
# Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.
npx @modelcontextprotocol/inspector --cli --transport http --server-url https://your-server.example/mcp?profile=gateway --method tools/list

### claude-desktop
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### zed
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "context_servers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### continue
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### hermes
# Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.
mcp_servers:
  mcp-aio:
    url: "https://your-server.example/mcp?profile=gateway"
    auth: oauth

### kiro
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.",
  "mcpServers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### openclaw
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference. Merge this mcp.servers snippet into the host config.",
  "mcp": {
    "servers": {
      "mcp-aio": {
        "url": "https://your-server.example/mcp?profile=gateway"
      }
    }
  }
}

### opencode
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference. Merge this mcp.servers snippet into the host config.",
  "mcp": {
    "servers": {
      "mcp-aio": {
        "type": "remote",
        "url": "https://your-server.example/mcp?profile=gateway"
      }
    }
  }
}

### antigravity
{
  "_comment": "Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference. Google Antigravity uses mcp_config.json shared at ~/.gemini/config/mcp_config.json.",
  "mcpServers": {
    "mcp-aio": {
      "serverUrl": "https://your-server.example/mcp?profile=gateway"
    }
  }
}

### grok-build
# Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.
[mcp_servers.mcp-aio]
url = "https://your-server.example/mcp?profile=gateway"

### postman
# Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.
Postman has no MCP config file. Add a remote MCP server in the Postman app (MCP request) or the Postman CLI.
URL: https://your-server.example/mcp?profile=gateway

### microsoft-365-copilot
# Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.
Microsoft 365 Copilot has no mcpServers file. Configure the server in the Copilot Studio portal or an agent/plugin manifest (Microsoft 365 Agents Toolkit 6.12.0+).
URL: https://your-server.example/mcp?profile=gateway

```

## CI after push

Pushed to `main` as `9df05bc88a3f10e9c90ad266e146ce7a72c41b57` (rebased on
`00be1ae8`; the generated `console/docs/proof-security/dependency-scan.md`
conflicted and was regenerated with `npm run security:scan`; lint and
`check-facts` passed again after the rebase). Check-runs about five minutes
later: 26 runs, 24 `completed/success`, 1 `completed/failure`, 1 still
`in_progress` (`Console widths`).

The single failure is `Identity and sweep preflight`, the pre-existing R307
identity check that reports six disagreements from open decisions D29/D30
(standalone package name/version 0.2.0 vs console 0.1.72 and
`agent-env-mcp-server` vs `agent-env`). It is not caused by R313 and no value
was changed; the same check fails locally on source that R313 did not touch.
All R313-related runs passed, including Operator console, Root site, Server
startup and memory gate, Agent UX evaluation, Documentation claims,
Dependency and surface scan, Context cost claims and Context cost live
measurement.

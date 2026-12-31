# Codex

## OAuth (recommended, no token)

```sh
codex mcp add mcp-aio --url "https://your-server.example/mcp?profile=gateway"
codex mcp login mcp-aio
```

Codex handles OAuth for Streamable HTTP; approve the one consent screen in the
browser (client, redirect URI, scope `mcp:call`, operator passcode and
Approve/Deny). The 401 challenge asks only for `mcp:call`, never `admin`.
`node agent-env-mcp-server/dist/index.js setup --host codex --apply`
adds the URL. The token variant below is the explicit fallback.


Codex stores MCP servers in `~/.codex/config.toml`, or in `.codex/config.toml`
at the project root (trusted projects only). A Streamable HTTP server uses
`url` and `bearer_token_env_var`; Codex sends that environment variable as
`Authorization: Bearer <value>`.

## Config (`~/.codex/config.toml` or `.codex/config.toml`)

```toml
[mcp_servers.mcp-aio]
url = "https://your-server.example/mcp?profile=gateway"
bearer_token_env_var = "AENV_TOKEN"
```

## Steps

1. Create an `aenv_` token with the `mcp:call` scope (the console mints it).
2. Export the variable in the shell that starts Codex:
   `export AENV_TOKEN='aenv_...'` (add it to your shell profile, not to the repo).
3. Add the table above to `~/.codex/config.toml` (or `.codex/config.toml` in a
   trusted project).
4. Start a new Codex session or IDE session. The server appears as `mcp-aio`.
5. Ask Codex to call `tool_search`; the server has five tools in the gateway
   profile.

The token stays out of the file: put the variable name in
`bearer_token_env_var`, not the token value. For a fixed header other than
bearer, Codex offers `http_headers` and `env_http_headers`.

Source: <https://developers.openai.com/codex/mcp> and
<https://developers.openai.com/codex/config-sample>

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config codex --oauth
node agent-env-mcp-server/dist/index.js config codex --oauth --token-env AENV_TOKEN
```

The first form prints the `[mcp_servers.mcp-aio]` TOML entry with the remote URL and OAuth. The second adds `bearer_token_env_var = "AENV_TOKEN"`, an environment reference only. Without `--oauth`, `config codex` prints the local `node` command line in TOML instead.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP no; `.agents/skills` from CWD up to the repository root; no `skills/list` or `resources/read` for skills; 0.179.0 lists local skills across enabled authorities; plugins bundle skills (source: Codex 0.179.0 2026-12-17; Codex skills docs read 2026-12-21).
- Versions: min 0.174.0, verified 0.179.0 (published 2026-12-17 UTC; in the
  18 December release wave). 0.179.0 restores MCP tools on later turns after a
  temporary HTTP startup failure (#67948), adds server-name completion for
  `/mcp login` (#67641), and honors loopback IPs and explicit ports in MCP
  OAuth callbacks (#68346). 0.178.0 (2026-12-15) added a custom MCP footer and
  skills from plugins, with no MCP protocol change. 0.180.0 builds published on
  2026-12-21 are alpha only and not verified.
- Lazy stdio start (present since 0.172.0, 2026-11-24, #62366): optional stdio
  MCP servers with a cached tool list start on their first tool call, not with
  the thread. `mcp_lazy_stdio_startup` is stable and on by default; set
  `mcp_lazy_stdio_startup = false` under `[features]` to start them with the
  thread. Without a cached list Codex starts the server with the thread; the
  first lazy call pays the startup cost and startup errors appear mid-session.
- Extensions: Apps no; Client Credentials no; EMA partial (flag off by
  default); Skills no; Tasks no; Events no.
- Default protocol era: auto on stdio (2026-07-28 with a legacy fallback);
  Streamable HTTP stays on 2025-06-18 (legacy); 0.179.0 does not change it.
- Checked: 2026-12-21 (per-row `checkedAt`; covers through 2026-12-17).
- Sources: [Codex changelog](https://developers.openai.com/codex/changelog) (read 2026-12-21),
  [Codex MCP docs](https://developers.openai.com/codex/mcp),
  [0.172.0](https://github.com/openai/codex/releases/tag/rust-v0.172.0) (read 2026-12-21),
  [0.174.0](https://github.com/openai/codex/releases/tag/rust-v0.174.0),
  [0.178.0](https://github.com/openai/codex/releases/tag/rust-v0.178.0),
  [0.179.0](https://github.com/openai/codex/releases/tag/rust-v0.179.0) (read 2026-12-21),
  [mcpclients.dev](https://mcpclients.dev/clients/codex/).

Run `doctor --host codex --json` for the same row and advice.

# Grok Build

Grok Build 2.0.15 (checked 2026-12-08) connects in the legacy era
(`initialize` on 2025-11-25). CIMD arrived in 2.0.9 (2026-12-03), so 2.0.9 is
the minimum for metadata-document sign-in. Config is TOML in `.grok/config.toml`
(project) or `~/.grok/config.toml` / `$GROK_HOME/config.toml` (user).

## Config (`~/.grok/config.toml`)

```toml
[mcp_servers.mcp-aio]
url = "https://your-server.example/mcp?profile=gateway"
```

Fallback token variant (environment reference only):

```toml
[mcp_servers.mcp-aio]
url = "https://your-server.example/mcp?profile=gateway"
bearer_token_env_var = "AENV_TOKEN"
```

## Steps

1. Run `node agent-env-mcp-server/dist/index.js setup --host grok-build
   --dry-run --json`, then `--apply` to merge `[mcp_servers.mcp-aio]` into the
   user config. `--scope project` writes `.grok/config.toml`.
2. OAuth uses CIMD on 2.0.9+; older builds need DCR or a Bearer token.
3. Keep the `gateway` profile. MCP Apps has no app bridge, Skills use
   `x.ai/skills/list`, and Tasks or Events are not supported.

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config grok-build --oauth
node agent-env-mcp-server/dist/index.js config grok-build --oauth --token-env AENV_TOKEN
```

The first form prints the `[mcp_servers.mcp-aio]` TOML entry with the remote URL and OAuth. The second adds `bearer_token_env_var = "AENV_TOKEN"`, an environment reference only. Without `--oauth`, `config grok-build` prints the local `node` command line in TOML instead.

## Host support (2026-12-18)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP no; Skills use the `x.ai/skills/list` protocol, not SEP-2640; no dated source for project skill folders (source: Grok Build 2.0.13 changelog 2026-12-05; host-matrix read 2026-12-21).
- Versions: min 2.0.9, verified 2.0.15. Unverified on 2026-12-21: the public
  changelog https://x.ai/build/changelog (updated 2026-12-09) lists Grok Build
  2.0.13 (2026-12-05), not 2.0.15.
- Extensions: Apps no; Client Credentials no; EMA no; Skills no; Tasks no;
  Events no.
- Default protocol era: legacy (2025-11-25).
- Sources: [Grok Build changelog](https://x.ai/build/changelog) (read 2026-12-21),
  [mcpclients.dev](https://mcpclients.dev/clients/grok-build/),
  [config paths](https://add-mcp.com/docs/agents).

# Gemini CLI

## OAuth (recommended, no token)

```sh
gemini mcp add --transport http mcp-aio "https://your-server.example/mcp?profile=gateway"
```

Gemini CLI detects 401, reads the protected-resource metadata and starts OAuth;
approve the one consent screen in the browser (client, redirect URI, scope
`mcp:call`, operator passcode and Approve/Deny) or run `/mcp auth mcp-aio`.
The 401 challenge asks only for `mcp:call`, never `admin`. The token variants
below are only the fallback.


Gemini CLI reads MCP servers from `mcpServers` in `.gemini/settings.json`
(project) or `~/.gemini/settings.json` (user). `httpUrl` is Streamable HTTP;
`url` is the older SSE transport. The `headers` object applies to both. Use an
alias without underscores (`mcp-aio`, not `mcp_aio`): the policy engine splits
fully qualified tool names on the first underscore after `mcp_`.

## Config (`.gemini/settings.json`)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "httpUrl": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer $AENV_TOKEN"
      }
    }
  }
}
```

Gemini CLI expands `$AENV_TOKEN` or `${AENV_TOKEN}` from its environment. Keep
the token out of the file.

## Steps

1. Create an `aenv_` token with the `mcp:call` scope (the console mints it).
2. Export the token in the shell that starts Gemini CLI:
   `export AENV_TOKEN='aenv_...'` (add it to your shell profile, not to the repo).
3. Save the JSON above as `.gemini/settings.json` in the project, or in
   `~/.gemini/settings.json` for every project.
4. Start `gemini` in a trusted folder and run `/mcp` (or `gemini mcp list`) to
   check the connection.
5. Confirm that `mcp-aio` exposes five tools.

## One command (alternative)

```sh
gemini mcp add --transport http \
  --header "Authorization: Bearer $AENV_TOKEN" \
  mcp-aio "https://your-server.example/mcp?profile=gateway"
```

Source: <https://geminicli.com/docs/reference/configuration>

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config gemini-cli --oauth
node agent-env-mcp-server/dist/index.js config gemini-cli --oauth --token-env AENV_TOKEN
```

The first form prints the `.gemini/settings.json` `mcpServers` entry with `httpUrl` set to `https://your-server.example/mcp?profile=gateway` and OAuth. The second adds `Authorization: Bearer ${env:AENV_TOKEN}`, an environment reference only. Without `--oauth`, `config gemini-cli` prints the local `node` command line and `mcpServers` snippet instead.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP no; Local Agent Skills or extension bundles; no `skills/list` or `skill://` in released 0.74.1 (the SEP-2640 prototype is a community fork) (source: Gemini CLI 0.74.1 2026-12-17; host-matrix read 2026-12-21).
- Versions: min 0.74.0, verified 0.74.1 (2026-12-17). 0.75.0-preview.1 and
  nightly builds after 2026-12-18 are prereleases and not verified.
- Extensions: Apps no; Client Credentials no (DCR and `google_credentials`
  only); EMA no; Skills no; Tasks no; Events no. R227 closed these cells as not
  supported because no source exists; the reason is in the protocol note.
- Default protocol era: legacy (`initialize`; no `server/discover` probe found).
- Known bugs: #30500 (`MCP-Protocol-Version` header), #30522 (instructions
  dropped), #30745 (OAuth scope on the consent screen).
- Sources: [Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server/),
  [0.74.1](https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1) (read 2026-12-21),
  [changelog](https://github.com/google-gemini/gemini-cli/blob/main/docs/changelogs/index.md),
  [#30500](https://github.com/google-gemini/gemini-cli/issues/30500),
  [#30522](https://github.com/google-gemini/gemini-cli/issues/30522),
  [#30745](https://github.com/google-gemini/gemini-cli/issues/30745).

Run `doctor --host gemini-cli --json` for the same row and advice.

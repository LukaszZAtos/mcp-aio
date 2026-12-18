# Gemini CLI

## OAuth (recommended, no token)

```sh
gemini mcp add --transport http mcp-aio "https://mcp.zielu.uk/mcp?profile=gateway"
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
      "httpUrl": "https://mcp.zielu.uk/mcp?profile=gateway",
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
  mcp-aio "https://mcp.zielu.uk/mcp?profile=gateway"
```

Source: <https://geminicli.com/docs/reference/configuration>

## Host support (2026-12-18)

- Versions: min 0.74.0, verified 0.74.1 (2026-12-17).
- Extensions: Apps no (no `ui` extension; tools, resources and prompts only);
  Client Credentials unknown (the OAuth docs describe `dynamic_discovery`
  (DCR) and `google_credentials` only); EMA unknown; Skills no (local Agent
  Skills and extension bundles only); Tasks unknown; Events unknown.
- Default protocol era: legacy. Gemini CLI connects with `initialize` (issue
  #30500 reports a negotiated 2025-11-25 connection); no `server/discover`
  probe was found in the docs or changelog through 0.74.1.
- Known bugs: #30500 (Streamable HTTP requests after `initialize` omit
  `MCP-Protocol-Version`), #30522 (`initialize.instructions` dropped in
  interactive mode and after a refresh), #30745 (OAuth authorization asks for
  the authorization server `scopes_supported` instead of the challenge scope).
  Keep a sessionful legacy connection, put guidance in tool descriptions and
  check the requested scopes on the consent screen.
- Sources: [Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server/),
  [changelog](https://github.com/google-gemini/gemini-cli/blob/main/docs/changelogs/index.md),
  [v0.74.0](https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.0),
  [v0.74.1](https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1),
  [#30500](https://github.com/google-gemini/gemini-cli/issues/30500),
  [#30522](https://github.com/google-gemini/gemini-cli/issues/30522),
  [#30745](https://github.com/google-gemini/gemini-cli/issues/30745).

Run `doctor --host gemini-cli --json` for the same row and advice.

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
5. Confirm that `mcp-aio` exposes three tools.

## One command (alternative)

```sh
gemini mcp add --transport http \
  --header "Authorization: Bearer $AENV_TOKEN" \
  mcp-aio "https://mcp.zielu.uk/mcp?profile=gateway"
```

Source: <https://geminicli.com/docs/reference/configuration>

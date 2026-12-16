# Connecting MCP-AIO to Claude (claude.ai and Claude Desktop)

Checked against the Anthropic documentation on 15 December 2026:

- <https://claude.com/docs/connectors/custom/add-unlisted>
- <https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp>
- <https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities>

## What Claude requires

- A **remote MCP server URL** that Claude reaches from Anthropic's
  infrastructure on the public internet, port **443**, using HTTPS. Our
  endpoint is `https://mcp.zielu.uk/mcp`. Plain HTTP or localhost will not work
  from claude.ai or Claude Desktop connectors; use a public URL or a tunnel.
- Transport: Streamable HTTP is the default. Do not enter a URL ending in `/sse`
  (that selects the older SSE transport).
- Authentication: **OAuth** (Claude's OAuth client / CIMD, automatic
  registration / DCR, or your own client), **API key**, or **No sign-in**.
  Fixed credentials can also be sent as **Request headers** (for example
  `Authorization`). Request headers work on Free, Pro, Max, Ultra, Team and
  Enterprise plans.
- Custom connectors are on all plans; the Free plan allows one custom connector.
  On Team and Enterprise plans an Owner adds the connector for the organization
  under **Organization settings > Connectors**; members then connect from their
  own connectors list.

## Current state of MCP-AIO auth

`/mcp` requires `Authorization: Bearer aenv_...` with the `mcp:call` scope.
The console publishes truthful protected-resource metadata at
`/.well-known/oauth-protected-resource` (`oauth_supported: false`,
`authentication: "operator-issued-bearer"`, `authorization_servers: []`) and
answers `/.well-known/oauth-authorization-server` with **404**
`oauth_not_supported`. The OAuth options (CIMD, DCR, your own client) have no
authorization server to talk to, so use the fixed bearer token (add
`mcp:write` for write tools on the gateway/minimal profiles):

1. In the console open **Access & Secrets** and create a token with the
   `mcp:call` scope (plus any scopes the tools you plan to call need). Copy the
   `aenv_...` value once — it is shown only then.
2. In Claude's connector dialog choose **No sign-in** (or **API key** if that
   option is shown) and add a request header:
   - header name: `Authorization`
   - header value: `Bearer aenv_your_token_here`

   The value is sent exactly as entered, so the word `Bearer` and the space must
   be included. If the dialog shows **Send as → Authorization: Bearer**, enter
   only the token value.

The token is shared by everyone who uses the connector; create a dedicated
token per connector and revoke it in the console if needed. Connector auth
settings cannot be edited after you add the connector: remove it and add it
again to change the token or URL.

## Steps — claude.ai or Claude Desktop (remote connector)

The desktop app has the same connector menu as the web app.

1. Open **Customize > Connectors** (in Claude Desktop, **Customize > Connectors**
   or **Plugins** in the sidebar, depending on the build).
2. Select **+ Add**, then **Add custom connector** (in the onboarding flow:
   hover **Custom**, choose **Web**).
3. Enter a name, for example `MCP-AIO`.
4. Enter the remote MCP server URL exactly:
   `https://mcp.zielu.uk/mcp`.
   Append `?profile=full` (default) or another profile query such as
   `?profile=ops` if you want a narrower tool surface.
5. Select **Continue** and check the sign-in settings.
6. Choose **No sign-in** or **API key**, then add the request header
   `Authorization` = `Bearer <your aenv token>` as described above. Keep the
   default OAuth setting only if you have added an OAuth gateway in front of
   `/mcp`.
7. Select **Add**, then **Connect** if Claude shows a Connect button. There is
   no browser sign-in step for a fixed bearer token.
8. In a chat, open the **+** menu, turn the connector on for the conversation,
   and ask Claude to call `mcp_apps_status`.

### Optional: local stdio server in Claude Desktop

If you prefer the server to run on your own machine instead of the remote
connector, the current Claude Desktop route is a **desktop extension** (an
`.mcpb` package) installed from **Settings > Desktop app > Manage > Extensions**.
That is a separate packaging step; the repository does not ship an `.mcpb` file
yet. The remote connector above needs no local install.

## MCP Apps views in Claude

The `mcp_apps_*` tools advertise `_meta.ui.resourceUri` only to a host that
declares `io.modelcontextprotocol/ui` with `text/html;profile=mcp-app`. If the
Claude client declares it and supports MCP Apps, the `ui://mcp-aio/...` view is
read with `resources/read` and shown in an iframe. Otherwise the tools return
normal text + `structuredContent` (fallback), so the connector still works.

## What stays manual

- Run the connector from a real Claude account with a real `aenv_...` token and
  confirm `tools/list` (367 tools by default; fewer with a profile query or a
  token pinned to a profile).
- Call `mcp_apps_status`, `mcp_apps_diff` (with `path`) and `mcp_apps_budget`
  and confirm the results.
- Verify whether this Claude build renders the MCP Apps view or shows only the
  text fallback, and record the client version.
- Confirm tool permissions in the connector settings (block any tool you do not
  want the model to call).

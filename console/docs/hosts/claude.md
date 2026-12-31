# Connecting MCP-AIO to Claude (claude.ai and Claude Desktop)

Checked against the Anthropic documentation on 15 December 2026; Claude
platform notes added on 19 December 2026:

- <https://claude.com/docs/connectors/custom/add-unlisted>
- <https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp>
- <https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities>

## What Claude requires

- A **remote MCP server URL** that Claude reaches from Anthropic's
  infrastructure on the public internet, port **443**, using HTTPS. Our
  endpoint is `https://your-server.example/mcp`. Plain HTTP or localhost will not work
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

## Claude Enterprise MCP tunnels (connection note)

Claude Enterprise MCP tunnels became generally available on 2026-12-16.
Enterprise admins can connect Claude to MCP servers inside a private network
without a public endpoint. Our hosted endpoint `https://your-server.example/mcp` is
public, so the connector and OAuth steps on this page do not change. Use a
tunnel only for an MCP server that is itself private; it is not a new host or
a replacement for the remote connector.

## Claude platform notes (2026-12-18)

These are Claude platform and Claude app notes; our hosted MCP endpoint, OAuth
flow and setup defaults do not change.

- **Images from MCP tools (beta):** the MCP connector can return images from
  MCP tools in beta on the Messages API. With `mcp-client-2026-11-21` as the
  only MCP beta header, Claude receives the image a remote tool returns and
  the response includes it in the `mcp_tool_result` block. See
  [MCP connector: images from MCP tools](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector#mcp-tool-images).
- **TLS certificates move to P-384 keys:** the certificates for the Claude API,
  Claude Console and claude.ai are changing to P-384 keys. Most clients need
  no changes. If a client or proxy uses TLS 1.2 without P-384, enable TLS 1.3
  (recommended) or P-384 now, and check certificate pins; the Claude API will
  require TLS 1.3 in the future. This is about connections to Anthropic, not
  our MCP endpoint certificate.
- **Auto mode changes on 2027-02-16:** auto mode will require server-side
  safety checks and client-side checks will stop working. Update Claude Code
  to 2.1.345 or later and Claude Desktop to 19.9903.1 or later. Any LLM gateway
  or proxy must pass requests and responses through unchanged and route them
  to a Claude model; settings that turn off server-side checks will no longer
  apply. See
  [Auto mode changes on February 16, 2027](https://claude.com/changelog/auto-mode-changes-february-16).
- Claude Desktop stays verified at 18.35363.2: 19.39161.1 is listed as latest
  on 2026-12-17 but was not probed. These notes do not change the connector
  steps below; `mcp_apps_status` and the other tools work without changes.
- Sources: [Claude Platform release notes](https://platform.claude.com/docs/en/release-notes/overview)
  and [MCP connector docs](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector).

## Current state of MCP-AIO auth

Claude's connector dialog supports **OAuth** (CIMD and dynamic registration).
The console runs an OAuth 2.1 authorization server with PKCE S256,
`POST /oauth/register` (RFC 7591 DCR fallback), Client ID Metadata Documents
(an HTTPS `client_id` whose JSON metadata the server fetches and validates),
`/authorize`, a console sign-in and consent page, and `/token`.
`AGENT_ENV_OAUTH_CIMD_ENABLED=0` disables CIMD while DCR stays available. The discovery endpoints return the real `/mcp`
resource, endpoints and scopes; a `401` points to the metadata with
`resource_metadata`. OAuth tokens are ordinary `aenv_...` token records with
only the approved scopes (`mcp:call`, optionally `mcp:write`; `admin` needs the
explicit confirmation checkbox on the consent page) and can be revoked in the
console token list.

**Recommended — OAuth:** in the connector dialog leave the default **OAuth**
option, select **Add** / **Connect**, sign in on the console page with the
operator passcode, review the requested scopes and press **Approve**. No token
is pasted into Claude.

**Alternative — fixed token:** create a token in the console (Access & Secrets
or `POST /api/tokens`) with `mcp:call` (plus `mcp:write` if write tools should
work on `gateway` or `minimal`). In the connector dialog choose **No sign-in**
(or **API key** if shown) and add the request header `Authorization` =
`Bearer aenv_your_token_here`. The word `Bearer` and the space must be included
unless the dialog shows **Send as → Authorization: Bearer**; then enter only the
token value. The token is shared by everyone who uses the connector; create a
dedicated token per connector and revoke it in the console if needed.

## Steps — claude.ai or Claude Desktop (remote connector)

The desktop app has the same connector menu as the web app.

1. Open **Customize > Connectors** (in Claude Desktop, **Customize > Connectors**
   or **Plugins** in the sidebar, depending on the build).
2. Select **+ Add**, then **Add custom connector** (in the onboarding flow:
   hover **Custom**, choose **Web**).
3. Enter a name, for example `MCP-AIO`.
4. Enter the remote MCP server URL exactly:
   `https://your-server.example/mcp`.
   Append `?profile=full` (default) or another profile query such as
   `?profile=ops` if you want a narrower tool surface.
5. Select **Continue** and check the sign-in settings.
6. Keep the default **OAuth** setting for automatic sign-in, or choose **No
   sign-in** / **API key** and add the request header `Authorization` = `Bearer
   <your aenv token>` as described above.
7. Select **Add**, then **Connect** if Claude shows a Connect button. For OAuth
   the browser opens the console sign-in and consent page; sign in with the
   operator passcode, check the scopes and press **Approve**. For a fixed token
   there is no browser step.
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

- Run the connector from a real Claude account, complete either the OAuth
  consent flow or the fixed token header, and confirm `tools/list` (399 tools
  by default; fewer with a profile query or a token pinned to a profile).
- Revoke the `oauth:...` token in the console token list if the connector is
  removed or a token leaks.
- Call `mcp_apps_status`, `mcp_apps_diff` (with `path`) and `mcp_apps_budget`
  and confirm the results.
- Verify whether this Claude build renders the MCP Apps view or shows only the
  text fallback, and record the client version.
- Confirm tool permissions in the connector settings (block any tool you do not
  want the model to call).

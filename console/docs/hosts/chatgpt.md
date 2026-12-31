# Connecting MCP-AIO to ChatGPT (custom MCP server)

Checked against the OpenAI documentation on 15 December 2026:

- <https://developers.openai.com/api/docs/guides/custom-mcp-server>
- <https://developers.openai.com/plugins/deploy/connect-chatgpt>
- <https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt>

## What ChatGPT requires

- ChatGPT on the **web** (the mobile app cannot add a custom server). Account
  or workspace policies must allow custom MCP servers.
- A **public HTTPS** MCP endpoint that OpenAI's servers can reach. Our endpoint
  is `https://your-server.example/mcp`. Supported transports are streaming HTTP and
  SSE; `/mcp` is Streamable HTTP.
- One of the authentication modes offered by the dialog: **OAuth**, **No
  authentication**, or **OAuth or no authentication**. For OAuth, the server
  must be (or advertise) an OAuth authorization server; ChatGPT cannot send an
  arbitrary static `Authorization: Bearer` header.
- Tools are discovered from `tools/list`; write tools need confirmation in the
  conversation. We mark the `mcp_apps_*` tools with `readOnlyHint: true`.

## Current state of MCP-AIO auth

ChatGPT's custom MCP server dialog supports **OAuth**; the console now runs an
OAuth 2.1 authorization server with PKCE S256, dynamic public client
registration (`POST /oauth/register`), Client ID Metadata Documents (an HTTPS
`client_id` fetched and validated by the server), and a browser consent page on
the console. `/.well-known/oauth-protected-resource` and
`/.well-known/oauth-authorization-server` return the real `/mcp` resource,
authorization and token endpoints and the scopes `mcp:call`, `mcp:write`,
`admin`. A `401` points to the protected-resource metadata with
`resource_metadata`, so ChatGPT can start the flow without a pasted token.

Choose **OAuth** in the dialog. ChatGPT registers as a public client, opens the
console sign-in page, and after the operator enters the passcode and approves
the requested scopes, ChatGPT receives an `aenv_...` access token scoped exactly
to what was approved. It can ask for `mcp:call` (read on the gateway profile),
`mcp:write` for write tools, or `admin` (which needs the explicit confirmation
checkbox on the consent page). The token appears in the console token list as
`oauth:ChatGPT` (or the client name) and can be revoked there at any time.

**No authentication** still cannot work against the protected endpoint: every
request without a token is refused with 401. The fixed-header token variant is
available for hosts that support request headers, but ChatGPT's dialog uses
OAuth.

## Steps

1. Sign in to ChatGPT on the web and open **Plugins**:
   <https://chatgpt.com/plugins>.
2. Select the **+** button, then **Add custom MCP server**.
3. Enter a name (for example `MCP-AIO`) and an optional description.
4. Under **Connection**, enter the server URL including the path:
   `https://your-server.example/mcp`. Use **Tunnel** only if you run a Secure MCP
   Tunnel instead of a public URL.
5. Choose **OAuth**. The browser opens the MCP-AIO operator sign-in page; enter
   the console passcode, check the requested scopes (and tick the admin
   confirmation checkbox only if the client asks for `admin`), then select
   **Approve**. Do not paste an `aenv_...` token into the dialog.
6. Read the risk warning, select **I understand and want to continue**, then
   **Create as a plugin**.
7. Install the plugin from your personal plugins or the workspace list.
8. In a new conversation, type `@`, select the plugin, and ask for a tool.
   For a quick smoke test ask it to call `mcp_apps_status`.

## MCP Apps views in ChatGPT

The three `mcp_apps_*` tools advertise `_meta.ui.resourceUri` only when the
host declares the `io.modelcontextprotocol/ui` extension with
`text/html;profile=mcp-app`. If ChatGPT's current plugin runtime declares it
and supports MCP Apps, the `ui://mcp-aio/...` view is fetched with
`resources/read` and rendered in an iframe. If it does not declare it, the tools
still work as normal text + `structuredContent` tools (the fallback), so nothing
breaks.

Publishing a custom server as a public plugin additionally needs the OpenAI
plugin submission flow (domain verification, automated tool scan, review). That
is not required for a private plugin used by one account or workspace.

## What stays manual

- Add the plugin in ChatGPT, complete the OAuth browser flow and approve the
  scopes on the console consent page with the operator passcode.
- Revoke the `oauth:...` token in the console token list if the plugin is
  removed or a token leaks.
- Confirm `tools/list` exposes the catalogue (399 tools in the default `full`
  profile; fewer if the URL or token pins a profile, for example
  `?profile=ops`).
- Call `mcp_apps_status`, `mcp_apps_diff` (with `path`) and `mcp_apps_budget`;
  confirm they return readable results.
- Check whether the plugin UI renders the MCP Apps view or falls back to text,
  and record which host build you tested.
- Refresh the plugin's tools after a server update (the details page has a
  refresh action).

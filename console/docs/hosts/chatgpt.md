# Connecting MCP-AIO to ChatGPT (custom MCP server)

Checked against the OpenAI documentation on 15 December 2026:

- <https://developers.openai.com/api/docs/guides/custom-mcp-server>
- <https://developers.openai.com/plugins/deploy/connect-chatgpt>
- <https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt>

## What ChatGPT requires

- ChatGPT on the **web** (the mobile app cannot add a custom server). Account
  or workspace policies must allow custom MCP servers.
- A **public HTTPS** MCP endpoint that OpenAI's servers can reach. Our endpoint
  is `https://mcp.zielu.uk/mcp`. Supported transports are streaming HTTP and
  SSE; `/mcp` is Streamable HTTP.
- One of the authentication modes offered by the dialog: **OAuth**, **No
  authentication**, or **OAuth or no authentication**. For OAuth, the server
  must be (or advertise) an OAuth authorization server; ChatGPT cannot send an
  arbitrary static `Authorization: Bearer` header.
- Tools are discovered from `tools/list`; write tools need confirmation in the
  conversation. We mark the `mcp_apps_*` tools with `readOnlyHint: true`.

## Current state of MCP-AIO auth

`/mcp` requires `Authorization: Bearer aenv_...` with the `mcp:call` scope.
The console answers `/.well-known/oauth-protected-resource` with RFC 9728 JSON
that names the real `/mcp` resource, the scopes and
`oauth_supported: false` / `authentication: "operator-issued-bearer"`; it has
`authorization_servers: []` because there is no OAuth authorization server.
`/.well-known/oauth-authorization-server` answers **404** with
`error: "oauth_not_supported"`. A `401` on `/mcp` sends the
`resource_metadata` URL. Therefore, as of today:

- **No authentication** cannot work against the protected endpoint: every
  request is refused with 401.
- **OAuth** cannot complete because there is no authorization server to
  redirect to.

A direct ChatGPT connection is blocked on authentication until one of these
manual steps is done outside this repository:

1. Put an OAuth 2.1 authorization server / gateway in front of `/mcp` that maps
   the ChatGPT OAuth token to a scoped `aenv_...` token, and make the gateway
   route the well-known OAuth metadata endpoints to that server; or
2. Publish a separate **no-auth** deployment for a trusted test workspace,
   where a reverse proxy injects the `Authorization: Bearer aenv_...` header.
   Do not expose the operator console or memory without auth in public.

> Note: the OpenAI page says that for OAuth, static credentials are used when
> provided. That means OAuth client credentials for the authorization server,
> not a static bearer header. It does not remove the need for an OAuth server.

## Steps (once auth is available)

1. Sign in to ChatGPT on the web and open **Plugins**:
   <https://chatgpt.com/plugins>.
2. Select the **+** button, then **Add custom MCP server**.
3. Enter a name (for example `MCP-AIO`) and an optional description.
4. Under **Connection**, enter the server URL including the path:
   `https://mcp.zielu.uk/mcp`. Use **Tunnel** only if you run a Secure MCP
   Tunnel instead of a public URL.
5. Configure authentication as described above. If you use a gateway that
   supports OAuth, enter that gateway's OAuth settings; if a workspace uses
   OAuth with static client credentials, put those there.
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

- Create or obtain an OAuth gateway (or a trusted no-auth gateway) for `/mcp`;
  without it ChatGPT cannot authenticate to the current bearer-only endpoint.
- Add the plugin in ChatGPT and complete the authorization flow.
- Confirm `tools/list` exposes the catalogue (368 tools in the default `full`
  profile; fewer if the URL or token pins a profile, for example
  `?profile=ops`).
- Call `mcp_apps_status`, `mcp_apps_diff` (with `path`) and `mcp_apps_budget`;
  confirm they return readable results.
- Check whether the plugin UI renders the MCP Apps view or falls back to text,
  and record which host build you tested.
- Refresh the plugin's tools after a server update (the details page has a
  refresh action).

# MCP Apps — interactive views for read tools

MCP Apps is the official MCP extension identified as `io.modelcontextprotocol/ui`
(specification revision **2026-01-26**). A server can attach an interactive HTML
view to a tool: the tool advertises a `ui://` resource in `_meta.ui.resourceUri`,
the host fetches that resource with `resources/read`, renders it in a sandboxed
iframe and forwards the tool result to the view over `postMessage` using the
MCP JSON-RPC dialect (`ui/initialize`, `ui/notifications/initialized`,
`ui/notifications/tool-result`).

The view is **always an addition, never a requirement**. Every tool below
returns the same text block and `structuredContent` on every host, with or
without MCP Apps support. The extension only decides whether `tools/list` also
carries `_meta.ui`.

Sources checked on 15 December 2026:

- <https://modelcontextprotocol.io/docs/extensions/apps>
- <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx>

## Tools and views

All three tools are read-only, declare an `outputSchema`, and live in the
`mcp_apps` group (profile `full`, which is the default when no profile is
named).

| Tool | View resource (`ui://`) | What it returns |
| :--- | :--- | :--- |
| `mcp_apps_status` | `ui://mcp-aio/server-status` | Server name and version, registered tool and group counts, every client profile with its tool count and access, the latest eval run and the latest trace event |
| `mcp_apps_diff` | `ui://mcp-aio/diff` | Read-only unified Git diff for one workspace-relative `path` (`staged` optional), with file, addition and deletion counts and parsed hunks with line kinds |
| `mcp_apps_budget` | `ui://mcp-aio/budget` | Budget envelopes (USD and token limits, spend, remaining, used percent, call count, state `ok`/`degrade`/`stop`), totals and recent journal events; `scope` and `ref` filter the list |

The view HTML is one self-contained document per resource. It loads no CDN, no
external font, image or script, and its palette is the console palette (phosphor
orange on the dark glass surface). It carries its own
`Content-Security-Policy` meta tag (`default-src 'none'`, inline style and script
only), and all motion is removed under `prefers-reduced-motion: reduce`.

## What the agent sees

The agent sees ordinary tools. The tool description, input schema and
`outputSchema` are the same with or without a UI. A call returns:

- one `text` content block with the JSON of the answer, and
- the same object as `structuredContent`.

A host that does **not** declare MCP Apps receives exactly the same tools, but
without `_meta.ui` in `tools/list`. The result is identical; there is nothing to
render and nothing breaks. This is the fallback.

`mcp_apps_diff` requires `path`. When it is missing, the tool uses the existing
R3 elicitation path (the same `ELICITATION_FIELDS` table as `memory_get`,
`fs_read`, `goal_get`, `handover_read` and `skill_read`):

- a modern (`2026-07-28`) client that declares `elicitation` gets
  `resultType: "input_required"` with one embedded `elicitation/create` form
  under `path` and a signed `requestState`; it retries the same call with
  `inputResponses`;
- a client without `elicitation` keeps `INVALID_ARGUMENTS` with a repair hint.

No second elicitation mechanism exists.

## How the host displays it

1. **Capability negotiation.** The host declares the extension in
   `initialize` under `capabilities.extensions`, or in the per-request
   `_meta.clientCapabilities` envelope on the 2026-07-28 revision:

   ```json
   {
     "extensions": {
       "io.modelcontextprotocol/ui": {
         "mimeTypes": ["text/html;profile=mcp-app"]
       }
     }
   }
   ```

   The server answers `tools/list` with `_meta.ui.resourceUri` (and
   `visibility: ["model", "app"]`) on the three tools only for such a host. The
   `/mcp` endpoint reads the capability from `params._meta` for a modern request
   and from `params.capabilities` for a 2025 `initialize`; stdio reads the
   client capabilities the SDK stored at initialization. A server instance that
   was not told otherwise checks the request envelope, then the SDK's stored
   client capabilities.

2. **Prefetch / discovery.** The host may read the `ui://` resources from
   `resources/list` (they carry `mimeType: "text/html;profile=mcp-app"`) or use
   the URI from the tool definition directly.

3. **Resource fetch.** `resources/read` for one of the three URIs returns one
   content item with `mimeType: "text/html;profile=mcp-app"`, the HTML in `text`
   and `_meta.ui.prefersBorder: true`. The resource advertises no external
   origins (`_meta.ui.csp` is omitted), so the host applies its restrictive
   default CSP; inline script and inline style are the only things the view
   needs.

4. **Sandboxed render.** The host renders the HTML in a sandboxed iframe and
   acts as the MCP peer for the view. The view sends `ui/initialize` with
   `protocolVersion: "2026-01-26"`, then `ui/notifications/initialized`. The
   host then sends `ui/notifications/tool-result` (the normal `CallToolResult`)
   and, optionally, `ui/notifications/host-context-changed`.

5. **Rendering the answer.** The view reads `structuredContent` first and falls
   back to parsing the first JSON `text` block. Outside a host (`window.parent
   === window`) the page shows a small preview notice instead of live data.

## How to disable it

There are two independent switches:

- **Host side (per client):** do not declare the
  `io.modelcontextprotocol/ui` extension (or declare it without
  `text/html;profile=mcp-app` in `mimeTypes`). `tools/list` then has no
  `_meta.ui`, and the tools answer with text and `structuredContent` only. This
  is the default for every host that does not know MCP Apps.
- **Server side (all clients):** set `AGENT_ENV_MCP_APPS=off` (also accepted:
  `0`, `false`, `disabled`) in the console or stdio server environment. The
  tools stay registered and keep working, but `_meta.ui` is stripped from
  `tools/list` for every host. Use a profile that does not include the
  `mcp_apps` group (`gateway`, `minimal`, `coding`, `orchestrator`, `research`,
  `ops`) to hide the tools themselves.

## Tests

`console/tests/mcp-apps.test.ts` boots the console against a temporary home and
check through `/mcp`:

- no MCP Apps capability: the three tools have no `_meta.ui`, and each returns
  text plus `structuredContent` (status, diff, budget);
- declared capability: each tool carries its `_meta.ui.resourceUri` and
  visibility;
- `resources/read` for all three `ui://` resources: right `mimeType`, HTML5
  document, self-contained (no `http://` / `https://`), CSP meta tag,
  `prefers-reduced-motion`, `ui/initialize`, `ui/notifications/initialized` and
  `ui/notifications/tool-result`, `_meta.ui.prefersBorder`;
- missing `path` on `mcp_apps_diff`: `input_required` with elicitation,
  `INVALID_ARGUMENTS` with a hint without it;
- `AGENT_ENV_MCP_APPS=off`: no `_meta.ui` even for a capable host.

Run it from `console/`:

```sh
npx tsx tests/mcp-apps.test.ts
```

## Host setup guides

- [ChatGPT custom MCP server](hosts/chatgpt.md)
- [Claude connectors (claude.ai and Claude Desktop)](hosts/claude.md)

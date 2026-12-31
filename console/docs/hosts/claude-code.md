# Claude Code

## OAuth (recommended, no token)

```sh
claude mcp add --transport http mcp-aio "https://your-server.example/mcp?profile=gateway" --scope project
```

Then run `/mcp` (or `claude mcp login mcp-aio`) and approve the one consent
screen in the browser: it shows the client, redirect URI, scope `mcp:call`,
the operator passcode field and Approve/Deny. The 401 challenge asks only for
`mcp:call`, so the host never requests `admin`. After the browser step,
Claude Code 2.1.353 asks you to confirm the sign-in, with **No** selected by
default; sessions that cannot show that question are sent to `/mcp`.
`node agent-env-mcp-server/dist/index.js setup --host claude-code --apply`
runs this documented command; dry-run is the default.

## Claude Code 2.1.353 MCP defaults (read 2026-12-21)

These are host-side defaults in Claude Code 2.1.353 (published 2026-12-18).
They do not change the setup command, `.mcp.json`, host count or MCP-AIO
server defaults.

- **`mcp_tool` hooks disconnect by default.** When the server connection or
  session is lost, a `mcp_tool` hook blocks the guarded action in some cases
  by default. Set `"onFailure": "continue"` on the hook as the opt-out to let
  the action go ahead.
- **`/mcp` sign-in confirmation is now the default.** MCP sign-in from a link
  asks you to confirm after the browser step, with **No** selected by default.
  Sessions that cannot show the question are sent to `/mcp`. Run `/mcp` (or
  `claude mcp login mcp-aio`) to finish sign-in.
- Source: [Claude Code v2.1.353 release notes](https://github.com/anthropics/claude-code/releases/tag/v2.1.353)
  (published 2026-12-18, read 2026-12-21).

The token header below is only the fallback when OAuth cannot be used.


Remote Streamable HTTP server with a bearer header. Claude Code requires
`"type": "http"` for a `url` entry; an entry with a `url` and no `type` is
read as a stdio server and skipped.

## Project config (`.mcp.json` in the project root)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${AENV_TOKEN}"
      }
    }
  }
}
```

`${AENV_TOKEN}` is expanded by Claude Code from the environment. Do not commit
the resolved token. Do not use a Claude Code credential variable name (such as
`ANTHROPIC_AUTH_TOKEN`) for the header: Claude Code deliberately reads those as
empty toward a remote server.

## Steps

1. Create an `aenv_` token with the `mcp:call` scope (the console mints it).
2. Export the token in the shell that starts Claude Code:
   `export AENV_TOKEN='aenv_...'` (add it to your shell profile, not to the repo).
3. Save the JSON above as `.mcp.json` in the project root.
4. Start `claude` in that directory. Approve the project MCP server when
   Claude Code asks.
5. Check the server with `/mcp` (or `claude mcp list`); the entry should show a
   checkmark and five tools.

## One command (alternative)

```sh
claude mcp add --scope project --transport http mcp-aio \
  'https://your-server.example/mcp?profile=gateway' \
  --header "Authorization: Bearer $AENV_TOKEN"
```

Put `--header` after the name and URL. `--scope project` writes `.mcp.json`;
omit it for local scope in `~/.claude.json`.

Source: <https://code.claude.com/docs/en/mcp>

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config claude-code --oauth
node agent-env-mcp-server/dist/index.js config claude-code --oauth --token-env AENV_TOKEN
```

The first form prints the remote entry for `https://your-server.example/mcp?profile=gateway` with OAuth. The second adds the Bearer header as an `AENV_TOKEN` environment reference, never a token value. Without `--oauth`, `config claude-code` prints the local `node` command line and `.mcp.json` snippet instead.

## Claude Code MCP limits and permission caveats (read 2026-12-22)

These facts are from the Claude Code MCP and permissions docs read 2026-12-22
and Claude Code 2.1.353 (2026-12-18); they do not change the setup above.

- **Tool search is on by default.** Only tool names and server instructions load
  at session start; `ENABLE_TOOL_SEARCH=false`, a gateway/model that rejects
  tool search, or `_meta["anthropic/alwaysLoad"]` loads tools upfront. Upfront
  server instructions and tool descriptions are cut at 4,096 characters;
  descriptions loaded through tool search are cut at 16,384 characters
  (`CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` overrides both, v2.1.280+).
- **Output limits:** the default `MAX_MCP_OUTPUT_TOKENS` limit is 25,000 tokens;
  a foreground successful text result over 50,000 characters is saved under
  `~/.claude/projects/.../tool-results/` and replaced by a file reference
  (`_meta["anthropic/maxResultSizeChars"]` raises the character threshold up to
  500,000 without changing the token limit). HTTP/SSE responses over 16 MiB
  after decompression fail, and a WebSocket message over 16 MiB closes the
  connection. Error text over about 11,000 characters keeps the first and last
  5,000 characters.
- **Tasks and skills:** MCP tasks need v2.1.304+; a main-conversation MCP call
  running past two minutes moves to a background task (Code Mode waits up to ten
  minutes) and is managed in `/tasks`. Skills over MCP needs v2.1.331+
  (claude.ai connectors v2.1.347+) and is generally available in 2.1.353; each
  server shows up to 100 skills, scanned skills are limited to 16 MiB and 512
  files, and `.zip` archives or system files fail to load. Events remain
  opt-in beta from v2.1.349 (`CLAUDE_CODE_EXPERIMENTAL_MCP_EVENTS=1`, 2026-07-28
  HTTP/stdio).
- **Do not rely on settings-file MCP parameter rules.** MCP parameter rules
  work only through the `--disallowedTools` CLI flag; when loading settings
  files, Claude Code skips any `mcp__` rule that has parentheses and reports it
  in the invalid-settings dialog and `claude doctor`. Use `--disallowedTools`,
  whole-tool rules such as `mcp__<server>__<tool>`, or `/permissions` for
  allow/ask/deny.
- Sources: [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) and
  [Claude Code permissions](https://code.claude.com/docs/en/permissions.md)
  (read 2026-12-22); [Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353).

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP yes; Skills over MCP needs 2.1.332+ (docs list 2.1.331; claude.ai connectors 2.1.347+), generally available in 2.1.353; project `.claude/skills/` (source: Claude Code 2.1.353 2026-12-18; Claude Code skills and MCP docs read 2026-12-21).
- Versions: min 2.1.332, verified 2.1.353 (2026-12-18). Skills from MCP servers
  are generally available since 2.1.353; public beta since 2.1.332
  (2026-11-24).
- Extensions: Apps no; Client Credentials no; EMA yes (ID-JAG, admin-policy
  gated); Skills yes; Tasks yes (needs a 2026-07-28 connection); Events partial
  (beta).
- MCP skills: 2.1.353 (2026-12-18) makes Skills from MCP servers generally
  available.
- Auth-header and hook defaults in 2.1.353 that affect MCP connections:
  - `mcp_tool` hooks disconnect by default: when the server connection or
    session is lost they block the guarded action in some cases; set
    `"onFailure": "continue"` on the hook as the opt-out to let the action go
    ahead.
  - MCP sign-in from a link now asks for confirmation after the browser step,
    with **No** selected by default; sessions that cannot ask are sent to
    `/mcp`.
  - The `x-api-key` change for requests that use `ANTHROPIC_AUTH_TOKEN` with a
    custom `ANTHROPIC_BASE_URL` is proxy model authentication, not the MCP
    `Authorization` header: only `ANTHROPIC_API_KEY`, `apiKeyHelper` or a
    custom header sets it (set one if a proxy answers 401). Our MCP connection
    still uses OAuth or `Authorization: Bearer`.
- Also in 2.1.353: Claude Code reconnects HTTP MCP servers after an `Invalid
  session ID` error and fixes duplicate MCP tool calls after an HTTP credential
  rejection.
- App-only tools in 2.1.353: tools marked `_meta.ui.visibility: ["app"]` stay
  hidden from the model, and the local Mods API `$.mcp.call` takes
  `{ asApp: true }` to call them. The release note documents a local API
  option, not a wire marker. 2.1.353 also fixes missed MCP tool list changes
  during a tool call and HTTP MCP calls that failed when only the notification
  stream dropped.
- Events: 2.1.349 (2026-12-16) adds opt-in beta MCP event subscriptions for
  Pro, Max and Ultra in interactive terminal sessions; it stays off unless the
  user opts in.
- Per-parameter MCP rules: 2.1.352 (2026-12-17) adds deny and ask rules on one
  parameter of an MCP tool in settings files (for example
  `mcp__github__create_pull_request(repo:acme*)`) and a `pluginRedirects`
  managed setting. These are host policy settings; server settings stay
  unchanged.
- Default protocol era: auto (`server/discover` on 2026-07-28, no downgrade
  accepted).
- Checked: 2026-12-21 (per-row `checkedAt`; sources read 2026-12-21).
- Sources: [Claude Code MCP docs](https://code.claude.com/docs/en/mcp),
  [v2.1.349](https://github.com/anthropics/claude-code/releases/tag/v2.1.349),
  [v2.1.352](https://github.com/anthropics/claude-code/releases/tag/v2.1.352),
  [v2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353) (read 2026-12-21),
  [mcpclients.dev](https://mcpclients.dev/clients/claude-code/).

Run `doctor --host claude-code --json` for the same row and advice.

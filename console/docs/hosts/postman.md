# Postman

Postman 12.40.2 (2026-12-09) defaults to protocol `Auto`: `server/discover` on
2026-07-28 first with a legacy fallback. Postman has no local MCP config file
for registering MCP servers. Add the remote server by hand as an MCP request in
the Postman app (choose **MCP** in the sidebar, pick HTTP, enter the URL, then
**Load capabilities**). The Postman CLI `postman mcp` is a client only: it
inspects a server and stores OAuth sign-ins, and no `postman mcp` command edits
project files. `setup --host postman` therefore has no write plan and prints
this manual instruction.

## Connection

- URL: `https://your-server.example/mcp?profile=gateway`
- Auth: OAuth 2.1 — CIMD in the app (`https://www.postman.com/.well-known/oauth/client-metadata.json`);
  the CLI uses DCR. A Bearer header is the explicit fallback.
- Profile: keep `gateway` (five entries).

## What is supported

- Events: supported since 12.39.0 (2026-11-30) with push, poll and webhook
  delivery on 2026-07-28.
- MCP Apps: partial — Preview renders server UI since 11.79.5, but Postman
  does not declare `io.modelcontextprotocol/ui`, so servers that check the
  extension hold the UI back. The text and `structuredContent` result works.
- Skills over MCP: partial — Postman 12.40.2 declares
  `io.modelcontextprotocol/skills` and calls `skills/list` and `skills/get`.
- Tasks, EMA and Client Credentials: no source; marked not supported.

Manual action (one line, also in `env_overview.manualSetup`): Postman: add the
server by hand as an MCP request in the app —
<https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/>.
Run `node agent-env-mcp-server/dist/index.js setup --host postman` for the
printed URL and notes and `doctor --host postman --json` for the matrix row.

Sources (read 2026-12-20): [Create an MCP request](https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/)
and [Postman CLI MCP commands](https://learning.postman.com/docs/postman-cli/postman-cli-mcp/postman-cli-mcp-overview)
(no command edits project files).

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config postman --oauth
node agent-env-mcp-server/dist/index.js config postman --oauth --token-env AENV_TOKEN
```

Postman has no MCP config file. `config postman` prints the remote URL with the `gateway` profile and the setup notes for the Postman app or CLI; no token value is printed.

## Host support (2026-12-18)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP partial; Declares `io.modelcontextprotocol/skills` and calls `skills/list` and `skills/get`; no dated source for local project skill folders (source: Postman docs read 2026-12-20; host-matrix read 2026-12-21).
- Versions: min 12.39.0, verified 12.40.2 (2026-12-09).
- Extensions: Apps partial; Client Credentials no; EMA no; Skills partial;
  Tasks no; Events yes.
- Default protocol era: auto.
- Config: no local MCP config file; manual MCP request in the app. Postman CLI
  only inspects servers and stores OAuth sign-ins.
- Sources: [Postman MCP support](https://mcpclients.dev/clients/postman/),
  [Events and CLI testing](https://blog.postman.com/whats-new-in-postman-mcp-events-and-cli-testing/),
  [Create an MCP request](https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/) (read 2026-12-20),
  [Postman CLI MCP commands](https://learning.postman.com/docs/postman-cli/postman-cli-mcp/postman-cli-mcp-overview) (read 2026-12-20).

# Postman

Postman 12.40.2 (2026-12-09) defaults to protocol `Auto`: `server/discover` on
2026-07-28 first with a legacy fallback. Postman has no MCP config file: add
the remote server in the Postman app UI (an MCP request) or with the Postman
CLI. Postman CLI 1.95.0 adds the same MCP support.

## Connection

- URL: `https://mcp.zielu.uk/mcp?profile=gateway`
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

Run `node agent-env-mcp-server/dist/index.js setup --host postman` for the
printed URL and notes and `doctor --host postman --json` for the matrix row.

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config postman --oauth
node agent-env-mcp-server/dist/index.js config postman --oauth --token-env AENV_TOKEN
```

Postman has no MCP config file. `config postman` prints the remote URL with the `gateway` profile and the setup notes for the Postman app or CLI; no token value is printed.

## Host support (2026-12-18)

- Versions: min 12.39.0, verified 12.40.2 (2026-12-09).
- Extensions: Apps partial; Client Credentials no; EMA no; Skills partial;
  Tasks no; Events yes.
- Default protocol era: auto.
- Sources: [Postman MCP support](https://mcpclients.dev/clients/postman/),
  [Events and CLI testing](https://blog.postman.com/whats-new-in-postman-mcp-events-and-cli-testing/),
  [MCP settings](https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/manage/).

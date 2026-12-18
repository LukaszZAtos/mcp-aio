# Protokół na `/mcp`: dwie ery, jeden serwer

Run 2026-12-18T10:20:41.033Z na zbudowanej konsoli, konto demo, profil `full` (token bez ograniczeń profilu).
Każdy wiersz pochodzi z prawdziwego żądania HTTP do `/mcp`; tabelę i `discover.json` pisze `scripts/protocol-proof.mts`.

| Era | Żądanie | HTTP | Wersja protokołu | resultType | Narzędzia | `serverInfo` | Uwaga |
| --- | --- | ---: | --- | --- | ---: | --- | --- |
| modern | `server/discover` | 200 | — | complete | — | io.github.LukaszZAtos/agent-env 0.1.72 | no initialize, envelope only |
| modern | `tools/list` | 200 | — | complete | 378 | io.github.LukaszZAtos/agent-env 0.1.72 | resultType in the result |
| modern | `tools/call memory_set` | 200 | — | complete | — | io.github.LukaszZAtos/agent-env 0.1.72 | tool result carries resultType |
| modern | `tools/list, version 2025-01-01` | 400 | — | — | — | —  | error -32022 supported ["2026-07-28"] |
| modern | `tools/list, envelope without MCP-Protocol-Version header` | 400 | — | — | — | —  | error -32020: headers and body must agree |
| legacy | `initialize 2025-11-25` | 200 | 2025-11-25 | — | — | io.github.LukaszZAtos/agent-env 0.1.72 | no envelope, no _meta; the requested revision is echoed |
| legacy | `initialize 2025-06-18` | 200 | 2025-06-18 | — | — | io.github.LukaszZAtos/agent-env 0.1.72 | no envelope, no _meta; the requested revision is echoed |
| legacy | `initialize 2025-03-26` | 200 | 2025-03-26 | — | — | io.github.LukaszZAtos/agent-env 0.1.72 | no envelope, no _meta; the requested revision is echoed |
| legacy | `initialize 2024-11-05` | 200 | 2024-11-05 | — | — | io.github.LukaszZAtos/agent-env 0.1.72 | no envelope, no _meta; the requested revision is echoed |
| legacy | `tools/list after initialize` | 200 | — | — | 378 | —  | no resultType, no _meta: the 2025 shape |
| legacy | `tools/list without initialize` | 200 | — | — | 378 | —  | stateless per-request call, as before |

## `server/discover` dosłownie

```json
{
  "result": {
    "supportedVersions": [
      "2026-07-28"
    ],
    "capabilities": {
      "logging": {},
      "extensions": {
        "io.modelcontextprotocol/tasks": {},
        "io.modelcontextprotocol/events": {
          "delivery": [
            "poll",
            "stream"
          ],
          "methods": [
            "events/list",
            "events/poll",
            "events/stream"
          ]
        },
        "io.modelcontextprotocol/skills": {}
      },
      "tools": {
        "listChanged": true
      },
      "resources": {
        "listChanged": true,
        "subscribe": true
      },
      "prompts": {},
      "experimental": {
        "io.github.LukaszZAtos/mcp-aio": {
          "toolsDigest": "b5fb6c84e927328c9096464a7d5d1297b434d95fe12a2681c4900182460e9379",
          "toolsCount": 378,
          "hashAlgorithm": "sha256",
          "definitionFields": [
            "name",
            "description",
            "inputSchema",
            "outputSchema",
            "annotations"
          ]
        }
      }
    },
    "instructions": "First connection: use profile gateway (default; ?profile=coding|full or stdio --profile <id> to widen). Auth: OAuth 2.1 with DCR/CIMD via /.well-known/oauth-protected-resource, or Authorization: Bearer <token>. Call tool_search before any tool lookup; if something is missing, call submit_feedback. MCP-AIO is a persistent agent environment. Call env_overview or knowledge_context to orient; after a restart read agentenv://resume. Use fs_list/fs_grep before large reads, fs_edit for edits, SecretStore ({{secret:name}}), and Policy Gate approvals. On gateway call tool_search, then tool_describe, then tool_dispatch with exact name and args; use code_mode_exec for chains. Playbooks (ready macros, full body on demand): first-run = First run; fix-test = Fix a failing test; research-rag = Research with RAG; deploy = Deploy; triage-pr-issue = Triage PR/issue; security-owasp = Security / OWASP audit. Read one with the resource agentenv://playbooks/<id> (index: agentenv://playbooks).",
    "resultType": "complete",
    "ttlMs": 0,
    "cacheScope": "private",
    "_meta": {
      "io.modelcontextprotocol/serverInfo": {
        "name": "io.github.LukaszZAtos/agent-env",
        "version": "0.1.72",
        "icons": [
          {
            "src": "https://mcp-aio.freebuff.site/icons/server-light-48.png",
            "mimeType": "image/png",
            "sizes": [
              "48x48"
            ],
            "theme": "light"
          },
          {
            "src": "https://mcp-aio.freebuff.site/icons/server-light-96.png",
            "mimeType": "image/png",
            "sizes": [
              "96x96"
            ],
            "theme": "light"
          },
          {
            "src": "https://mcp-aio.freebuff.site/icons/server-light.svg",
            "mimeType": "image/svg+xml",
            "sizes": [
              "any"
            ],
            "theme": "light"
          },
          {
            "src": "https://mcp-aio.freebuff.site/icons/server-dark-48.png",
            "mimeType": "image/png",
            "sizes": [
              "48x48"
            ],
            "theme": "dark"
          },
          {
            "src": "https://mcp-aio.freebuff.site/icons/server-dark-96.png",
            "mimeType": "image/png",
            "sizes": [
              "96x96"
            ],
            "theme": "dark"
          },
          {
            "src": "https://mcp-aio.freebuff.site/icons/server-dark.svg",
            "mimeType": "image/svg+xml",
            "sizes": [
              "any"
            ],
            "theme": "dark"
          }
        ]
      }
    }
  },
  "jsonrpc": "2.0",
  "id": 1
}
```

## Koperta `_meta`

- Klient wysyła `io.modelcontextprotocol/protocolVersion`, `io.modelcontextprotocol/clientInfo` i
  `io.modelcontextprotocol/clientCapabilities` w `params._meta`, plus nagłówki `MCP-Protocol-Version`,
  `Mcp-Method` i `Mcp-Name`. Serwer odsyła `io.modelcontextprotocol/serverInfo` w `result._meta`.
- Nagłówek i koperta muszą się zgadzać; rozjazd to `-32020`, nieznana wersja to `-32022` z listą `supported`.
- `server/discover` podaje wyłącznie nowoczesne rewizje (`2026-07-28`). Wersje 2025 negocjuje `initialize`.

## Ten sam serwer w obu erach

- Identyczny zbiór narzędzi: **tak** (378 nazw, porównane posortowane listy).
- Grupy: 52, narzędzia w grupach: 381.
- Profil `full`: 382 narzędzia, jak przed zmianą.

## Jak sprawdzić erę

```sh
# modern: bez initialize, z kopertą i nagłówkami
curl -s -X POST "$BASE/mcp" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'MCP-Protocol-Version: 2026-07-28' -H 'Mcp-Method: server/discover' \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'
# legacy: handshake jak dotąd
curl -s -X POST "$BASE/mcp" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
```

`GET /api/mcp/profiles` zwraca `protocol`: `{ modern, legacy, discoverMethod }`, więc operator widzi
obie listy bez zgadywania z nagłówków.

## Kolejność list i cache (0.1.51)

Cztery listy protokołu są sortowane po `name`, potem po identyfikatorze
(`uri` / `uriTemplate`), porównywane po jednostkach UTF-16, więc kolejność
rejestracji grup i `LANG` hosta nie zmieniają odpowiedzi. `nextCursor` to
base64url z `[name, uri]` ostatniej pozycji strony — nazwa, nie indeks. Każda
lista niesie `ttlMs` i `cacheScope: "private"`, bo zależy od profilu i grup
tokenu; wartości i uzasadnienie: `docs/operator-runbook.md` §30.

```sh
# ta sama lista dwa razy: te same bajty, ta sama kolejność, te same wartości cache
curl -s -X POST "$BASE/mcp?profile=full" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'MCP-Protocol-Version: 2026-07-28' -H 'Mcp-Method: tools/list' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}' \
  | jq '{ttlMs: .result.ttlMs, cacheScope: .result.cacheScope, first: .result.tools[0].name, count: (.result.tools | length)}'
```

Dowód determinizmu bez sieci: `npm test` (`runListOrderSuite`) buduje dwa serwery
z tymi samymi grupami w odwrotnej kolejności i porównuje oba `tools/list` bajt w
bajt.

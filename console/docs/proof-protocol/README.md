# Protokół na `/mcp`: dwie ery, jeden serwer

Run 2026-12-14T14:35:16.789Z na zbudowanej konsoli, konto demo, profil `full` (token bez ograniczeń profilu).
Każdy wiersz pochodzi z prawdziwego żądania HTTP do `/mcp`; tabelę i `discover.json` pisze `scripts/protocol-proof.mts`.

| Era | Żądanie | HTTP | Wersja protokołu | resultType | Narzędzia | `serverInfo` | Uwaga |
| --- | --- | ---: | --- | --- | ---: | --- | --- |
| modern | `server/discover` | 200 | — | complete | — | mcp-aio 0.6.0 | no initialize, envelope only |
| modern | `tools/list` | 200 | — | complete | 357 | mcp-aio 0.6.0 | resultType in the result |
| modern | `tools/call memory_set` | 200 | — | complete | — | mcp-aio 0.6.0 | tool result carries resultType |
| modern | `tools/list, version 2025-01-01` | 400 | — | — | — | —  | error -32022 supported ["2026-07-28"] |
| modern | `tools/list, envelope without MCP-Protocol-Version header` | 400 | — | — | — | —  | error -32020: headers and body must agree |
| legacy | `initialize 2025-11-25` | 200 | 2025-11-25 | — | — | mcp-aio 0.6.0 | no envelope, no _meta; the requested revision is echoed |
| legacy | `initialize 2025-06-18` | 200 | 2025-06-18 | — | — | mcp-aio 0.6.0 | no envelope, no _meta; the requested revision is echoed |
| legacy | `initialize 2025-03-26` | 200 | 2025-03-26 | — | — | mcp-aio 0.6.0 | no envelope, no _meta; the requested revision is echoed |
| legacy | `initialize 2024-11-05` | 200 | 2024-11-05 | — | — | mcp-aio 0.6.0 | no envelope, no _meta; the requested revision is echoed |
| legacy | `tools/list after initialize` | 200 | — | — | 357 | —  | no resultType, no _meta: the 2025 shape |
| legacy | `tools/list without initialize` | 200 | — | — | 357 | —  | stateless per-request call, as before |

## `server/discover` dosłownie

```json
{
  "result": {
    "supportedVersions": [
      "2026-07-28"
    ],
    "capabilities": {
      "tools": {
        "listChanged": true
      },
      "resources": {
        "listChanged": true
      },
      "completions": {},
      "prompts": {
        "listChanged": true
      }
    },
    "instructions": "You are connected to MCP-AIO, an all-in-one persistent agent environment. Call env_overview or knowledge_context first to orient yourself across workspace files, memory notes, skills, tasks, RAG collections, workflows, and inference providers. Use fs_list / fs_grep before reading large files, prefer fs_edit for targeted edits, keep secrets in SecretStore ({{secret:name}}), and respect Policy Gate approvals for high-risk mutations.",
    "resultType": "complete",
    "ttlMs": 0,
    "cacheScope": "private",
    "_meta": {
      "io.modelcontextprotocol/serverInfo": {
        "name": "mcp-aio",
        "version": "0.6.0"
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

- Identyczny zbiór narzędzi: **tak** (357 nazw, porównane posortowane listy).
- Grupy: 47, narzędzia w grupach: 360.
- Profil `full`: 360 narzędzi, jak przed zmianą.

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

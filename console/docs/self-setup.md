# Self-setup dla agentów AI (R135)

Cel: człowiek nie musi nic konfigurować ani czytać dokumentacji przed
pierwszym połączeniem. Serwer sam mówi agentowi, jak się podłączyć, i prowadzi
go przy pierwszym kontakcie. Bez nowego narzędzia (398 narzędzi w 53 grupach)
i bez nowej zależności; wersja zostaje 0.1.72.

## 1. `instructions` w `initialize` i `server/discover`

`MANUAL_SUMMARY` w `console/agent-env-mcp-server/src/manual.ts` zaczyna się od
krótkiego angielskiego przepisu. SDK wstawia ten tekst do `instructions`
zarówno w `initialize`, jak i w `server/discover`:

```text
First connection: use profile gateway (default; ?profile=coding|full or stdio --profile <id> to widen). Auth: OAuth 2.1 with DCR/CIMD via /.well-known/oauth-protected-resource, or Authorization: Bearer <token>. Call tool_search before any tool lookup; if something is missing, call submit_feedback.
```

Reszta `MANUAL_SUMMARY` została skrócona (bez zmiany listy playbooków ani
zasobu `agentenv://playbooks`). Rozmiar: 160 tokenów przed, 247 tokenów po
(wzrost 87 z limitu 90; limit 400) — sprawdza to `tests/playbooks.test.ts`.

Przykład odpowiedzi `initialize` (bez tokenów, fragment pól wyniku):

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "serverInfo": {
      "name": "io.github.LukaszZAtos/agent-env",
      "version": "0.1.72"
    },
    "instructions": "First connection: use profile gateway (default; ?profile=coding|full or stdio --profile <id> to widen). Auth: OAuth 2.1 with DCR/CIMD via /.well-known/oauth-protected-resource, or Authorization: Bearer <token>. Call tool_search before any tool lookup; if something is missing, call submit_feedback. MCP-AIO is a persistent agent environment. Call env_overview or knowledge_context to orient; after a restart read agentenv://resume. Use fs_list/fs_grep before large reads, fs_edit for edits, SecretStore ({{secret:name}}), and Policy Gate approvals. On gateway call tool_search, then tool_describe, then tool_dispatch with exact name and args; use code_mode_exec for chains. Playbooks (ready macros, full body on demand): first-run = First run; fix-test = Fix a failing test; research-rag = Research with RAG; deploy = Deploy; triage-pr-issue = Triage PR/issue; security-owasp = Security / OWASP audit. Read one with the resource agentenv://playbooks/<id> (index: agentenv://playbooks)."
  }
}
```

## 2. Karta serwera i katalog

`/server-card` i `/.well-known/ai-catalog.json` niosą ten sam obiekt w
`_meta["io.github.LukaszZAtos/agent-env/connection"]`:

```json
{
  "mcpUrl": "https://<publiczny-host>/mcp",
  "mcpPath": "/mcp",
  "recommendedProfile": "gateway",
  "authMethods": ["oauth2.1-dcr", "oauth2.1-cimd", "bearer"],
  "oauth": {
    "version": "2.1",
    "dcr": true,
    "cimd": true,
    "protectedResourceMetadata": "https://<publiczny-host>/.well-known/oauth-protected-resource"
  },
  "bearer": { "header": "Authorization", "scheme": "Bearer" },
  "startUrl": "https://mcp-aio.freebuff.site/#start",
  "readmeUrl": "https://github.com/LukaszZAtos/mcp-aio/blob/main/console/README.md"
}
```

Stałe są w `console/agent-env-mcp-server/src/lib/server-identity.ts`, a obiekt
buduje `console/src/server/server-card.ts`. Karta i katalog nie zawierają
tokenów, sekretów ani nazw narzędzi (sprawdza `tests/server-card.test.ts`,
w tym schemat `tests/fixtures/server-card.schema.json`).

## 2a. `/.well-known/mcp-setup.json` i `agentenv://setup` (R144)

`GET /.well-known/mcp-setup.json` zwraca maszynowy przepis połączenia pod tym
samym adresem, który koperta 401 `authorizationDenial` podaje w
`remediation.url` (na `/mcp` i `/api/mcp/elevate`). Karta ma w
`_meta["io.github.LukaszZAtos/setup"]` wskaźnik
`{ "url": "<base>/.well-known/mcp-setup.json", "version": 1 }`. Dokument ma
`version: 1`, `server` (`name`, `version`, `endpoint` =
`<base>/mcp?profile=gateway`, `transport`), `headers`, `auth` (OAuth 2.1,
`resource_metadata`, `scope` i `defaultScope` = `mcp:call`, `scopes`
`call`/`write`, `adminByDefault: false`, awaryjny `bearerHeader`), `profile`
(`gateway`, `?profile=gateway`, `X-MCP-Profile`), `resources`
(`agentenv://setup`, `agentenv://manual`) i `next` z krokami dla agenta. Nie ma
listy narzędzi, sekretów ani nazw hostów; kolejne `GET`-y są identyczne.
Kontrakt HTTP jest ten sam co karty i katalogu: `Accept`/`406`, `ETag`/`304`,
`Cache-Control: public, max-age=3600`, CORS i `OPTIONS 204`. Podgląd z
terminala: `curl -s https://your-server.example/.well-known/mcp-setup.json`.

Ten sam przepis (z bazą `APP_URL` albo `AGENT_ENV_DEPLOY_URL`) zwraca zasób
`agentenv://setup` przez `resources/read` bez sieci; jest wpisany w
`resources/list` i oznaczony jako zaufany zasób repo. Źródło prawdy to
`agent-env-mcp-server/src/lib/setup-recipe.ts` (R156); buduje z niego zarówno
`console/src/server/server-card.ts`, jak i `resources.ts`. Lustro
`console/agent-env-mcp-server/src/lib/setup-recipe.ts` i `server-identity.ts`
re-eksportują tę samą implementację, a pakiet standalone rejestruje
`agentenv://setup` w swoich `resources/list` i `resources/read`.

## 3. `next_step` w błędach pierwszego kontaktu

Koperta R114 (`structuredContent` i `_meta["io.github.LukaszZAtos/agent-env/authorizationDenial"]`)
dostaje opcjonalne pole `next_step`. Kody błędów i istniejące pola zostają bez
zmian; `next_step` pojawia się tylko tam, gdzie go nie było:

| Sytuacja | Kod koperty | `next_step` |
| --- | --- | --- |
| Brak tokenu (401) | `AUTH_TOKEN_MISSING` | OAuth 2.1 przez `/.well-known/oauth-protected-resource` albo `Authorization: Bearer <token>` |
| Zły token (401) | `AUTH_TOKEN_INVALID` | jak wyżej |
| Brak scope (403) | `AUTH_SCOPE_REQUIRED` | token z `mcp:call` |
| Nieznany `?profile=` (400 JSON-RPC) | `PROFILE_UNKNOWN` | profil `gateway`, na nim `tool_search` |
| Narzędzie spoza profilu (`tools/call`) | `TOOL_NOT_IN_PROFILE` | `tool_search`, potem `tool_dispatch`; brak dopasowania: `submit_feedback` |
| `tool_dispatch` z nazwą spoza profilu | `TOOL_NOT_IN_PROFILE` (treść błędu dalej `TOOL_ERROR` z „Token Policy Ceiling”) | `tool_search` |

Nieznany profil nie spada już po cichu do `full`: `/mcp` zwraca 400 z
`error.data.authorizationDenial` i `error.data.next_step`. Testy są w
`tests/execution-security.test.ts` (sekcja R135).

## 4. Hosty w CLI

`agent-env-mcp-server config hermes` (ósmy host w `CONFIG_HOSTS`, obie kopie
`config-snippets.ts`) drukuje YAML do `~/.hermes/config.yaml`:

```yaml
mcp_servers:
  agent-env:
    url: "https://your-server.example/mcp?profile=gateway"
    headers:
      Authorization: "Bearer ${AENV_TOKEN}"
```

Pozostałe hosty dają bez zmian lokalny snippet JSON. Przewodnik hosta:
[hosts/hermes.md](hosts/hermes.md); szczegóły generatora: [doctor.md](doctor.md).

Kiro (IDE i CLI) jest hostem `kiro` w `SETUP_HOSTS` i `CONFIG_HOSTS` (aliasy
`kiro-cli`, `kiro-ide`). `agent-env-mcp-server config kiro` drukuje JSON
`mcpServers` do `~/.kiro/settings/mcp.json` (user) albo
`.kiro/settings/mcp.json` (workspace, wygrywa przy tej samej nazwie): sam
`url` dla OAuth albo `headers.Authorization: "Bearer ${AENV_TOKEN}"` z
`--token-env`. `setup --host kiro` scala JSON bez ruszania innych serwerów,
robi kopię 0600 przy `--apply` i wykrywa hosta po pliku albo `kiro-cli` w
`PATH`; `doctor --host kiro` sprawdza wpis. Przewodnik:
[hosts/kiro.md](hosts/kiro.md).

## Connected but no tools: troubleshooting checklist (R426, read 2026-12-21)

When a host says the server is connected but shows no tools, check these
five causes in order. Each cause has one thing to check and one fix.

1. **Lazy auth: the client never saw a `401` with `WWW-Authenticate`.**
   Check the host's MCP log or debug output for the first request to `/mcp`;
   it must get HTTP `401` with a `WWW-Authenticate: Bearer` challenge pointing
   at `/.well-known/oauth-protected-resource`. Fix: re-add the server with the
   OAuth URL `https://your-server.example/mcp?profile=gateway` so the host starts
   OAuth discovery and sign-in, or set a valid `Authorization: Bearer <token>`
   and reconnect. Our resource metadata and `401` path already exist.
2. **`notifications/initialized` is not answered with `202`.** Check the
   server or proxy log after `initialize`; `notifications/initialized` must
   get HTTP `202` with an empty body. Fix: remove or update a proxy or
   middleware that rejects or rewrites the notification, then reconnect.
3. **A cached list after `notifications/tools/list_changed`.** Check whether
   a fresh reconnect or host restart shows tools, and whether the client log
   notes a cached list or an ignored list-change notice. Fix: use the host's
   refresh or reload tool list action, or restart the host or reconnect MCP.
4. **A tool schema the client rejects.** Check the client log for schema or
   validation errors that name a tool. Fix: update the host or client; if it
   still rejects a schema, use the `gateway` profile below so it loads the
   short list of discovery tools.
5. **A host that truncates or hides a long list (some hosts stop around 100
   entries).** The full profile lists 399 tools. Check how many tools the host
   shows and whether it stops at a fixed limit or has a hidden-tools or
   load-more setting. Fix: connect with the `gateway` profile
   (`?profile=gateway`). It keeps `tools/list` short: the discovery path is
   `tool_search`, then `tool_describe`, then `tool_dispatch` (with
   `code_mode_exec` for chains and `submit_feedback` as the fifth tool).

**Where `doctor` fits.** `doctor` already covers config and reachability: it
checks Node, home, state files, the host config entry with `--host`, the
token, and one `tools/list` call to `/mcp` with its tool count. It cannot see
host-side caching, the host's own schema validation, or whether the host
truncates or hides tools. If `doctor` shows the endpoint reachable and
`tools/list` with a count but the host shows none, use the checklist above.

Sources (read 2026-12-21):

- [connectorvet: MCP server connected but no tools](https://connectorvet.ai/guides/mcp-server-connected-no-tools) (2026-12-19): lazy auth `401` with `WWW-Authenticate`, `notifications/initialized` `202` with an empty body, cached tool lists and client-rejected schemas.
- [datamcp.app: MCP server tools not showing](https://datamcp.app/blog/mcp-server-tools-not-showing) (2026-12-20): cached or dropped tool lists, schema failures and deferred loading that hides listed tools.
- [AutoGPT PR #18419](https://github.com/Significant-Gravitas/AutoGPT/pull/18419) (2026-12-20): a host saw only the first 100 entries of a 275-entry list.

## Which profile to connect (R447, measured 2026-12-23)

**Every tool the host lists is paid for before the first question.** The host
loads the whole `tools/list` into the model context before the conversation
starts, whether or not any tool is called. Connect the cheapest profile that
fits the job:

| Profile | Connect it when | Tools | Pages | JSON chars | Est. tokens | Description chars |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | Hosts with a small context budget, or hosts that use routed discovery | 5 | 1 | 9080 | 2270 | 1538 |
| `minimal` | Daily coding work with the smallest useful core set | 22 | 1 | 45836 | 11459 | 5090 |
| `coding` | Daily coding work: files, tests and sandboxes | 40 | 1 | 77194 | 19299 | 10345 |
| `orchestrator` | Multi-step work across tasks and agents | 62 | 1 | 140746 | 35187 | 16482 |
| `research` | Research: search, RAG, web and sources | 181 | 1 | 330190 | 82548 | 53760 |
| `ops` | Operations, hosting and governance | 229 | 1 | 417610 | 104403 | 68231 |
| `full` | Only when a host really needs everything | 398 | 1 | 736161 | 184041 | 114912 |

Numbers are measured from the real `/mcp` `tools/list` on 2026-12-23; token
estimate is `ceil(jsonChars / 4)`. Reproduce with
`cd console && npx tsx scripts/profile-token-cost.mts --write` (all seven
profiles) or print one profile with the profile flag
`npx tsx scripts/profile-token-cost.mts --profile gateway` (also
`npx tsx scripts/agent-ux-bench.mts` refreshes the same report). Full table and
site JSON: [profile-token-cost.md](profile-token-cost.md) and
[src/profile-token-cost.generated.json](../../src/profile-token-cost.generated.json).

**Downside of `gateway`:** it needs `tool_search` called first, so it costs one
extra round trip per unfamiliar tool. `doctor` prints a short cheaper-profile
reminder when the connected URL selects `full` or `ops`; it does not change the
exit code.

## Testy i bramki

```sh
cd console
npx tsc --noEmit
npx tsx tests/playbooks.test.ts
npx tsx tests/server-card.test.ts
npx tsx tests/execution-security.test.ts
npx tsx scripts/profile-token-cost.mts --check
npm test
cd ../agent-env-mcp-server
node --test scripts/doctor-config.test.mjs
```

Dowód (wyniki i przykład `initialize`): [proof/r135-self-setup.md](proof/r135-self-setup.md);
`/.well-known/mcp-setup.json` i `agentenv://setup`: [proof/r144-mcp-setup-json.md](proof/r144-mcp-setup-json.md).

# Server Card i AI Catalog (R82)

Karta serwera (SEP-2127) i katalog AI Catalog pozwalają hostowi lub katalogowi
odkryć publiczny serwer MCP przed połączeniem. Oba dokumenty są **doradcze**,
publiczne i read-only. Nie zawierają tokenów, sekretów ani listy narzędzi;
po połączeniu nadal obowiązuje żywe `server/discover`.

## Adresy

| Metoda | Ścieżka | Media type odpowiedzi | Zawartość |
| --- | --- | --- | --- |
| `GET` | `/server-card` | `application/mcp-server-card+json; charset=utf-8` | karta pojedynczego serwera MCP |
| `GET` | `/.well-known/ai-catalog.json` | `application/ai-catalog+json; charset=utf-8` | katalog z wpisem wskazującym na `/server-card` |
| `OPTIONS` | obie ścieżki | bez treści (`204`) | nagłówki CORS dla klientów przeglądarkowych |

Oba endpointy nie wymagają uwierzytelnienia i nie zapisują błędów do logu.
Karta jest też dostępna pod adresem zasobu z prefiksem publicznego URL, np.
`https://mcp-aio.freebuff.site/server-card`; katalog wpisuje pełny URL karty
wyliczony z tego samego publicznego adresu.

## Przykładowe odpowiedzi

`GET /server-card` z `Accept: application/mcp-server-card+json`:

```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  "name": "io.github.LukaszZAtos/agent-env",
  "title": "MCP-AIO agent-env",
  "description": "Remote MCP server for memory, skills, sandbox, browser, Docker hosting and handovers.",
  "version": "0.1.72",
  "websiteUrl": "https://github.com/LukaszZAtos/mcp-aio",
  "repository": {
    "source": "github",
    "url": "https://github.com/LukaszZAtos/mcp-aio",
    "subfolder": "agent-env-mcp-server"
  },
  "resourceUrl": "https://example.test/mcp",
  "icons": [
    {
      "src": "https://mcp-aio.freebuff.site/icons/server-light-48.png",
      "mimeType": "image/png",
      "sizes": ["48x48"],
      "theme": "light"
    }
  ],
  "remotes": [
    {
      "type": "streamable-http",
      "url": "https://example.test/mcp",
      "supportedProtocolVersions": ["2026-07-28"],
      "extensionsInfo": {
        "io.modelcontextprotocol/tasks": {},
        "io.modelcontextprotocol/skills": {}
      }
    }
  ]
}
```

`GET /.well-known/ai-catalog.json` z `Accept: application/ai-catalog+json`:

```json
{
  "specVersion": "0.9",
  "entries": [
    {
      "identifier": "urn:air:github.com:LukaszZAtos/agent-env:mcp",
      "type": "application/mcp-server-card+json",
      "url": "https://example.test/server-card"
    }
  ]
}
```

Sekcja podłączenia (R135): karta i katalog niosą w
`_meta["io.github.LukaszZAtos/agent-env/connection"]` ten sam obiekt z faktami
z repo: `mcpUrl` (publiczny adres `/mcp`), `mcpPath` (`/mcp`),
`recommendedProfile` (`gateway`), `authMethods`
(`["oauth2.1-dcr","oauth2.1-cimd","bearer"]`), `oauth` (`version: "2.1"`,
`dcr: true`, `cimd: true`, `protectedResourceMetadata`), `bearer`
(`header: "Authorization"`, `scheme: "Bearer"`), `startUrl`
(`https://mcp-aio.freebuff.site/#start`) i `readmeUrl`
(`https://github.com/LukaszZAtos/mcp-aio/blob/main/console/README.md`). Pola
pochodzą ze stałych w `server-identity.ts`; test porównuje sekcję karty,
katalogu i `server/discover` (`instructions`) oraz sprawdza brak tokenów.
Szczegóły w [self-setup.md](self-setup.md).

`resourceUrl` i `remotes[0].url` to ten sam adres `/mcp`. `extensionsInfo`
zawiera teraz Tasks (`io.modelcontextprotocol/tasks`) i Skills
(`io.modelcontextprotocol/skills`, R83). Gdy
`server/discover` zacznie deklarować Skills lub Events, wpis dochodzi do
`DECLARED_EXTENSIONS` w module tożsamości i do `capabilities.extensions` w
runtime; test porównuje oba miejsca.

## Jedno źródło prawdy

Wszystkie wartości pochodzą z
`console/agent-env-mcp-server/src/lib/server-identity.ts`:

- `name` — `io.github.LukaszZAtos/agent-env`, ten sam w karcie i w
  `server/discover` (`serverInfo.name`) oraz w `initialize`;
- `version` — wersja produktu z `src/facts.ts` (albo wbudowana w build z
  `console/package.json`); `check:facts` trzyma `src/facts.ts` równy
  `console/package.json`, a test porównuje kartę i `server/discover` z wersją
  pakietu;
- `resourceUrl` i `remotes[0].url` — publiczny adres bazowy plus `/mcp`;
- `remotes[0].type` — `streamable-http`;
- `remotes[0].supportedProtocolVersions` — nowoczesne rewizje zwracane przez
  `server/discover` (`2026-07-28`); starsze wersje 2025 są negocjowane przez
  `initialize` i nie pojawiają się w odpowiedzi `server/discover`;
- `remotes[0].extensionsInfo` — klucze i puste obiekty równe
  `capabilities.extensions` z `server/discover` (teraz Tasks).

Ręczna zmiana wersji tylko w karcie, tylko w `server/discover` albo tylko w
`console/package.json` wywala `tests/server-card.test.ts`. Test sprawdza też,
że karta przechodzi walidację oficjalnym schematem Server Card. Kopia schematu
leży lokalnie w `console/tests/fixtures/server-card.schema.json` i pochodzi z
`https://raw.githubusercontent.com/modelcontextprotocol/ext-server-card/main/schema.json`;
walidacja nie potrzebuje sieci.

## Nagłówki Accept, cache i CORS

- Brak `Accept` oznacza dowolny typ. Akceptujemy `application/mcp-server-card+json`
  (dla katalogu `application/ai-catalog+json`), zakresy wieloznaczne typu
  `application/*` lub `*/*` oraz `application/json`. Odpowiedź zawsze ma
  właściwy media type karty albo katalogu.
- Niezgodny `Accept` (np. `text/html`) zwraca `406 Not Acceptable` z JSON:
  `{"error":"not_acceptable","message":"...","accepted":["application/mcp-server-card+json"],"hint":"..."}`
  i nagłówkiem `Accept` z oczekiwanym typem. Wybrano jawny błąd zamiast
  cichego zwrotu innego typu, żeby klient wiedział, czego żądać.
- Odpowiedzi `200` mają `Cache-Control: public, max-age=3600`, `ETag`,
  `Vary: Accept` i nagłówki CORS wymagane przez SEP-2127
  (`Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET`,
  `Access-Control-Allow-Headers: Content-Type, If-None-Match`,
  `Access-Control-Expose-Headers: ETag`).
- `If-None-Match` z bieżącym `ETag` (także w formie `W/...`) zwraca
  `304 Not Modified` bez treści. Dokumenty nie mają znaczników czasu ani
  losowych pól, więc kolejne `GET` dają identyczne bajty.
- W produkcji endpointy należy wystawić przez HTTPS; lokalny HTTP służy tylko
  do developmentu i testów.

## Bezpieczeństwo i granice

- Karta i katalog nie zawierają tokenów, ciasteczek, sekretów, identyfikatorów
  sesji ani nazw narzędzi. Test pobiera pełną listę narzędzi z `tools/list` i
  sprawdza, że żadna nazwa nie występuje w dokumentach odkrycia.
- Karta nie jest dowodem bezpieczeństwa ani nie przyznaje uprawnień. Klient
  powinien zweryfikować jej pola przy połączeniu i preferować żywe
  `server/discover`.
- Endpointy są tylko do odczytu i nie zapisują danych; ewentualny rate limit
  należy do warstwy reverse proxy.

## Test i bramki

```sh
cd console
npx tsx tests/server-card.test.ts
npx tsc --noEmit
```

Test jest częścią pełnego `npm test` w `console/`. Obejmuje: kształt karty wg
schematu, równość z `server/discover` i `console/package.json`, `resourceUrl`,
`remotes`, `extensionsInfo`, brak tokenów i nazw narzędzi, katalog, `Accept`,
`ETag`/`304`, nagłówki cache i CORS oraz stabilność odpowiedzi.

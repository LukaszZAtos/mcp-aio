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
| `GET` | `/.well-known/mcp-setup.json` | `application/json; charset=utf-8` | maszynowy przepis połączenia (R144) |
| `OPTIONS` | wszystkie trzy ścieżki | bez treści (`204`) | nagłówki CORS dla klientów przeglądarkowych |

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
      "url": "https://example.test/server-card",
      "displayName": "MCP-AIO agent-env",
      "description": "Remote MCP server for memory, skills, sandbox, browser, Docker hosting and handovers.",
      "version": "0.1.72",
      "publisher": {
        "identifier": "https://github.com/LukaszZAtos/mcp-aio",
        "displayName": "LukaszZAtos"
      },
      "digest": "sha256:<64 znaki hex z dokładnych bajtów /server-card>"
    }
  ]
}
```

### AI Catalog v0.9: wydawca, wersja, digest i Trust Manifest (R151)

AI Catalog v0.9 (RC z 22.11.2026) ma trzy poziomy zgodności:

- **Minimal** — wpis ma `identifier`, `type` i `url`/`data`; klient wie tylko,
  gdzie jest karta.
- **Discoverable** — wpis dodaje `displayName`, `description`, `version`,
  `publisher` (`identifier` i `displayName`) oraz `digest` karty. Klient może
  powiązać wpis z wersją produktu, odróżnić wydawcę i wykryć podmianę karty.
- **Trusted** — wpis ma `trustManifests` z `contributor`, `subject`
  (`identifier`, `type`, `version`, `digest`) i podpisem; klient musi sam
  sprawdzić podpis, zanim uzna manifest za zaufany.

MCP-AIO publikuje wpis na poziomie **Discoverable**, a przy włączonym R138
(`AGENT_ENV_SERVER_MANIFEST_SIGNING=1`) dodatkowo `trustManifests`:

- `version` pochodzi z `readProductVersion` (ta sama wersja co karta i
  `server/discover`).
- `publisher.identifier` to stały adres repozytorium
  `https://github.com/LukaszZAtos/mcp-aio`, a `displayName` to `LukaszZAtos`.
  Nie ma wymyślonego `did`; stałe `AI_CATALOG_PUBLISHER` i `AI_CATALOG_HOST`
  leżą w `server-identity.ts`.
- `digest` to `sha256:<hex>` z **dokładnych bajtów** odpowiedzi
  `GET /server-card` (te same bajty, które klient pobiera; `JSON.stringify`
  karty z tym samym `baseUrl`, wersją i podpisem). Karta zależy od publicznego
  adresu bazowego, więc digest jest inny dla każdego hosta — to poprawne.
  Digest nie obejmuje `_meta` katalogu ani żadnego `updatedAt`.
- `trustManifests` pojawia się tylko, gdy R138 jest włączony. Ma
  `contributor` (wydawca), `subject` (identyfikator wpisu, typ karty, wersja,
  digest) i pola podpisu R138: `manifestFormat`, `toolsDigest`, `signature`,
  `keyId`, `algorithm`, `publicKeyPem`, `publicKeyFingerprint`. To podpis
  Ed25519 nad kanonicznym payloadem R138, a nie JWS; dopóki klient nie
  zweryfikuje podpisu zaufanym kluczem, manifest jest tylko deklaracją, a nie
  potwierdzeniem zaufania. Przy wyłączonym R138 pole `trustManifests` w ogóle
  nie występuje (nie ma pustego manifestu).
- Katalog jest deterministyczny i bez znacznika czasu, więc `ETag` i `304`
  działają tak samo jak dla karty; przy włączonym podpisie `ETag` obejmuje
  również podpisane pola karty i manifestu.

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

Karta ma też w `_meta["io.github.LukaszZAtos/setup"]` wskaźnik
`{ "url": "<base>/.well-known/mcp-setup.json", "version": 1 }` (R144), bez
nowego pola najwyższego poziomu. Sam dokument `GET /.well-known/mcp-setup.json`
jest czystą funkcją publicznego adresu bazowego, wersji produktu i
`server-identity.ts`: ma `version: 1`, `server` (`name`, `version`, `endpoint`
z `?profile=gateway`, `transport`), `headers`, `auth` (OAuth 2.1,
`resource_metadata`, `scope` i `defaultScope` = `mcp:call`, `scopes`
`call`/`write`, `adminByDefault: false`, awaryjny `bearerHeader`),
`profile` (`gateway`, `?profile=gateway`, `X-MCP-Profile`), `resources`
(`agentenv://setup`, `agentenv://manual`) i `next` z krokami dla agenta. Nie ma
w nim listy narzędzi, sekretów ani nazw hostów, więc kolejne `GET`-y są
identyczne bajt w bajt. Ten sam przepis zwraca zasób `agentenv://setup`
(`resources/read`, bez sieci). Adres dokumentu jest równy
`remediation.url` w kopercie 401 `authorizationDenial` na `/mcp` i
`/api/mcp/elevate`.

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

- Karta, katalog i `/.well-known/mcp-setup.json` nie zawierają tokenów,
  ciasteczek, sekretów, identyfikatorów sesji ani nazw narzędzi. Test pobiera
  pełną listę narzędzi z `tools/list` i sprawdza, że żadna nazwa nie występuje
  w dokumentach odkrycia; dokument setupu nie wymienia też nazw hostów.
- Karta nie jest dowodem bezpieczeństwa ani nie przyznaje uprawnień. Klient
  powinien zweryfikować jej pola przy połączeniu i preferować żywe
  `server/discover`.
- Endpointy są tylko do odczytu i nie zapisują danych; ewentualny rate limit
  należy do warstwy reverse proxy.

## Podpisany manifest serwera (R138, L7)

Opcjonalny podpis Ed25519 nad kanonicznym JSON-em: `toolsDigest` (ten sam
hash co dziś, bez zmian w `computeToolsDigest`), kanoniczna nazwa serwera
`io.github.LukaszZAtos/agent-env` i wersja produktu. Format ma wersję:
`mcp-aio.server-manifest.v1`. Domyślnie wyłączony:
`AGENT_ENV_SERVER_MANIFEST_SIGNING=1` włącza podpis; `0`, brak zmiennej,
`false`, `off` zostawiają dokumenty bez zmian (karta i
`/.well-known/mcp-server` nie mają wtedy pól podpisu ani `toolsDigest`).

Po włączeniu **oba** dokumenty (`/server-card` i `/.well-known/mcp-server`)
niosą te same pola obok dotychczasowej treści:

| Pole | Znaczenie |
| --- | --- |
| `manifestFormat` | `mcp-aio.server-manifest.v1` — wersja formatu podpisywanego manifestu |
| `toolsDigest` | SHA-256 pełnych definicji narzędzi (64 znaki hex); równy `toolsDigest` z `server/discover` profilu `full` |
| `signature` | podpis Ed25519 w base64url nad kanonicznym JSON-em payloadu poniżej |
| `keyId` | identyfikator klucza podpisującego (ten sam co w snapshotach/audycie) |
| `algorithm` | `Ed25519` |
| `publicKeyPem` | klucz publiczny Ed25519 (SPKI PEM); prywatny nigdy nie opuszcza serwera |
| `publicKeyFingerprint` | odcisk `ed25519:<24 hex>` klucza publicznego |

Podpisywany payload (dokładne bajty UTF-8, klucze posortowane, bez spacji —
`canonicalJson` z `console/agent-env-mcp-server/src/lib/canonical.ts`):

```json
{"format":"mcp-aio.server-manifest.v1","serverName":"io.github.LukaszZAtos/agent-env","serverVersion":"0.1.72","toolsDigest":"<64 znaki hex>"}
```

Klucz to istniejący klucz Ed25519 snapshotów/checkpointów i pakietów audytu
(`SnapshotStore.signCanonicalPayload`), trzymany zaszyfrowany w
`$AGENT_ENV_HOME/snapshots/.signing-key.json` (klucz główny w
`.signing-master` albo `AGENT_ENV_SECRET_KEY`). Podpis jest deterministyczny,
więc kolejne `GET` dają identyczny `ETag` i bajty. `keyId` i `publicKeyPem`
zmieniają się razem z rotacją klucza. Prywatny klucz nie trafia do repo, do
odpowiedzi ani do logów; błąd podpisywania zwraca `500
{"error":"manifest_signing_failed"}` bez szczegółów.

### Tryb „strict” po stronie klienta/agenta

To **nie jest wymóg MCP** ani część specyfikacji Final; to propozycja
zgodna z kierunkiem SEP-3140 (który jest tylko propozycją). Serwer nie
wymusza trybu strict — to klient albo agent decyduje, czy go używa, i nie
wolno ogłaszać go jako wymogu dla innych serwerów ani klientów.

1. Zaufany klucz (`keyId` + `publicKeyPem`) jest przypięty poza pasmem
   (konfiguracja hosta, polityka organizacji), a nie pobierany z tego samego
   dokumentu, który się weryfikuje.
2. Klient pobiera `/server-card` albo `/.well-known/mcp-server`. Brak
   `signature`, `keyId`, `toolsDigest`, `manifestFormat` albo niezgodny
   `keyId`/`publicKeyPem` oznacza odrzucenie manifestu. Manifest bez
   ważnego podpisu nie może doprowadzić do rejestracji ani wywołania narzędzi.
3. Klient sprawdza `algorithm === "Ed25519"`, `manifestFormat ===
   "mcp-aio.server-manifest.v1"`, buduje kanoniczny payload (jak wyżej) i
   weryfikuje `signature` kluczem zaufanym. Błędny podpis, zły format lub
   zmieniony `toolsDigest` są odrzucane.
4. Po pierwszej akceptacji klient zapamiętuje `toolsDigest` (i `keyId`) dla
   danego serwera. Przy kolejnym połączeniu porównuje bieżący `toolsDigest` z
   zapamiętanym; równy digest nie wymaga ponownej zgody, a zmiana digestu
   (np. po zmianie opisu narzędzia) blokuje nowe wywołania i wymaga świeżej
   zgody użytkownika na nowy zestaw definicji. Zmiana klucza bez zaufania
   nowego `keyId`/klucza publicznego też jest odrzucana.

Kontrolna weryfikacja w Node (ta sama funkcja jest w
`console/src/server/server-manifest.ts`):

```ts
import { createPublicKey, verify } from 'node:crypto'
import { canonicalJson } from './console/agent-env-mcp-server/src/lib/canonical.ts'

const payload = canonicalJson({
  format: 'mcp-aio.server-manifest.v1',
  serverName: 'io.github.LukaszZAtos/agent-env',
  serverVersion: doc.version,
  toolsDigest: doc.toolsDigest,
})
const ok = verify(null, Buffer.from(payload, 'utf8'), createPublicKey(trustedPublicKeyPem), Buffer.from(doc.signature, 'base64url'))
```

Testy w `console/tests/server-card.test.ts` sprawdzają: brak pól przy
wyłączonej fladze, ważny i nieprawidłowy podpis w obu dokumentach, równość z
`toolsDigest` profilu `full`, zmianę digestu po zmianie opisu narzędzia
(unieważniającą stary podpis), weryfikację przypiętym kluczem oraz brak
prywatnego klucza w odpowiedziach i logach.

## Test i bramki

```sh
cd console
npx tsx tests/server-card.test.ts
npx tsc --noEmit
```

Test jest częścią pełnego `npm test` w `console/`. Obejmuje: kształt karty wg
schematu, równość z `server/discover` i `console/package.json`, `resourceUrl`,
`remotes`, `extensionsInfo`, brak tokenów i nazw narzędzi, katalog, `Accept`,
`ETag`/`304`, nagłówki cache i CORS, stabilność odpowiedzi, pola AI Catalog
v0.9 (`version`, `publisher`, `digest` z bajtów karty, brak `trustManifests`
przy wyłączonym R138, podpisany manifest przy włączonym) oraz podpisany
manifest R138 (ważny/błędny podpis, zmiana digestu, brak podpisu przy
wyłączonej fladze, brak prywatnego klucza w logach).

## Gotowość odkrywania (R293 / T78, sprawdzone 2026-12-19)

Ponownie sprawdzono dokumenty odkrywania wobec schematów aktualnych
2026-12-19 (dry run, bez publikacji i bez zmiany wersji): Server Card wg
schematu v1 (`https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json`),
AI Catalog v0.9, wpis `server.json` wg opublikowanego schematu 2025-12-11,
metadane OAuth RFC 9728 / RFC 8414, legacy `/.well-known/mcp-server` i
`/.well-known/mcp-registry-auth`, `/.well-known/mcp-setup.json` oraz JSON-LD
strony dla sześciu języków. Odpowiedzi na żywo z `https://your-server.example`:
`/server-card` 200 `application/mcp-server-card+json; charset=utf-8`,
`/.well-known/ai-catalog.json` 200 `application/ai-catalog+json; charset=utf-8`,
`/.well-known/mcp-setup.json`, `/.well-known/oauth-protected-resource` i
`/.well-known/oauth-authorization-server` 200 `application/json; charset=utf-8`,
legacy `/.well-known/mcp-server` i `/.well-known/mcp-registry-auth` 200
`application/json; charset=utf-8`. `/.well-known/mcp.json` nie jest zdefiniowane
przez obecne schematy i zwraca 404; katalogiem domenowym jest
`/.well-known/ai-catalog.json`. Żadne pole odpowiedzi nie wymagało zmiany.
Test R293 w `console/tests/server-card.test.ts` waliduje wszystkie te dokumenty
offline (schemat karty, reguły AI Catalog v0.9, schemat `server.json`
2025-12-11 z fixture, OAuth, legacy, setup i JSON-LD sześciu języków).
Szczegóły, braki publikacyjne i kroki dry run: [discovery-readiness.md](discovery-readiness.md).
Dowód: `console/docs/proof/r293-t78-discovery.md`.

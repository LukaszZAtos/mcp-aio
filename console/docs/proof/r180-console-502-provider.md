# R180 — 502 na `GET /api/tools/catalog` i ustawianie dostawcy z UI

Data: 2026-12-18. Zgłoszenie: „Nie da się ustawić dostawcy z UI” oraz
`/api/tools/catalog:1 Failed to load resource: the server responded with a
status of 502`. Wersja 0.1.72, 382 narzędzia w 53 grupach, 88 suit, bez nowej
zależności, bez zmian progów ani zestawów pomiarowych.

## Przyczyna 502

Odtworzone lokalnie na zbudowanym serwerze produkcyjnym z tymi samymi
argumentami co `npm start` (`--max-old-space-size=192 --max-semi-space-size=4`,
katalog `console/`):

1. `TraceStore.loadAll()` w `console/agent-env-mcp-server/src/store/traces.ts`
   czytał cały `home/traces/events.jsonl` jednym `readFile(..., 'utf8')`, a
   potem `raw.split('\n')` i `JSON.parse` każdej linii. Przy pliku trace
   103 MB (60 000 zdarzeń, typowy rosnący log na żywej konsoli) proces z
   192 MB sterty kończył się błędem V8:
   `node::OOMErrorHandler` / `v8::String::NewFromUtf8` w
   `node::StringDecoder::DecodeData` już po 2,36 s od żądania; klient
   dostał zerwane połączenie (`curl` exit 52, HTTP 000), a Caddy przed
   procesem zwracało 502. Retencja (`events.slice(-4000)`) była sprawdzana
   dopiero po wczytaniu i sparsowaniu całego pliku, więc nie chroniła przed
   brakiem pamięci.
2. Handler `GET /api/tools/catalog` w `console/server.ts` wołał
   `stores.policies.evaluateToolCall(t.name, {})` dla każdego z 382 narzędzia.
   Każde wywołanie robiło `listRules()` → `init()` → `readJsonStateFile`
   plików polityk i zatwierdzeń oraz ponowny odczyt polityk (setki odczytów
   dysku na jedno żądanie) i nie miał limitu czasu.
3. UI widoku dostawców (`console/src/views/InferenceProvidersView.tsx`)
   ładował `/api/inference/providers` i `/api/inference/latency-monitor`
   jednym `Promise.all`; błąd monitora odrzucał cały load i chował listę oraz
   formularz. Po zalogowaniu `App.tsx` prefetchuje `/api/tools/catalog` do
   palety poleceń, więc OOM z punktu 1 zabijał proces także podczas zapisu
   dostawcy z UI (żądanie `POST/PATCH /api/inference/providers` trafiało w
   martwy proces i dostawało 502).

API dostawcy samo w sobie działa: na czystym `AGENT_ENV_HOME` logowanie,
`POST /api/inference/providers` z presetem, `baseUrl`, modelem i kluczem
(`201`, `configured: true`, `credentialSource: secret_store`,
`isDefault: true`), `PATCH` i `POST .../default` zwracają `200`.

## Co zmieniono

- `console/agent-env-mcp-server/src/store/traces.ts`:
  - nowa opcja `maxReadBytes` (domyślnie 8 000 000 B) i odczyt ogona pliku
    `readTail()` przez `open`/`read` z wyrównaniem do granicy linii; plik
    większy niż limit nie jest już wczytywany w całości, a po odczycie ogona
    jest przycinany do retencji (ostatnie 4000 zdarzeń) i zapisywany
    atomowo;
  - jedna równoległa lektura na raz (`loading`), więc `analyze()` i `read()`
    wołane równolegle w katalogu nie parsują pliku dwa razy.
- `console/server.ts`:
  - katalog ładuje reguły polityk raz (`stores.policies.listRules()`) i liczy
    politykę każdego narzędzia czystym `evaluateRulesPure` — 378 ocen bez
    setek odczytów dysku;
  - limit czasu odpowiedzi katalogu 15 s (opcjonalnie
    `AGENT_ENV_CATALOG_TIMEOUT_MS`, min. 500 ms) — po przekroczeniu zwraca
    `503` z `{ error }` zamiast wisieć za bramą; kształt sukcesu i błędu bez
    zmian;
  - w `startServer()` logowanie `unhandledRejection` zamiast cichej śmierci
    procesu.
- `console/src/views/InferenceProvidersView.tsx`:
  - lista dostawców ładuje się niezależnie od monitora latencji (błąd monitora
    nie blokuje listy ani formularza);
  - przycisk „Dodaj dostawcę AI” w nagłówku otwiera formularz zawsze, także
    gdy lista presetów się nie wczytała;
  - formularz nadal wysyła preset, `baseUrl`, model, klucz API, nazwę sekretu,
    `envVarName`, nagłówki i „domyślny” przez istniejące trasy
    `POST /api/inference/providers`, `PATCH /api/inference/providers/:id`,
    `POST /api/inference/providers/:id/default`; błąd zapisu pokazuje alert
    `role="alert"`.
- `console/tests/large-results.test.ts`: testy R180 — odczyt ogona i przycięcie
  `TraceStore` z małym `maxReadBytes`; katalog `200` z 382 narzędziaami, 52
  grupami, polityką `sandbox_exec` (`require_approval`/`high`) i statystykami
  przy logu trace > 8 MB oraz przyciętym plikiem; zapis dostawcy z presetem,
  kluczem, edycją modelu/`baseUrl`/klucza i ustawieniem domyślnego przez API.

## Wynik lokalny po poprawce

- Ten sam plik trace 103 MB na stercie 192 MB: `GET /api/tools/catalog`
  zwraca `200` w 0,72 s (rozmiar odpowiedzi 769 311 B), proces żyje, plik
  trace zostaje przycięty do 6 870 017 B (4000 zdarzeń).
- Czysty `AGENT_ENV_HOME`, trzy żądania katalogu: `200` w 0,31–0,57 s,
  odpowiedź 760 672 B, te same 382 narzędzia.
- `GET /api/inference/providers`, `GET /api/inference/latency-monitor`,
  `POST /api/inference/providers` i `PATCH`/`default` zwracają odpowiednio
  `200`/`200`/`201`/`200`.

## Bramki lokalne

Uruchomione 2026-12-18 w katalogu `console/` i repo głównym:

- `npm run lint` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`).
- `npm run i18n:gate` — exit 0 (103 pliki UI, 0 nowych tekstów).
- `npm test` — exit 0 (wszystkie 88 suit; log `TEST_EXIT=0`).
- `npm run security:scan` — exit 0 (`high=0`).
- `npm test` w `agent-env-mcp-server/` — exit 0 (557 passed, 0 failed).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0 (0.1.72, 381
  narzędzi, 53 grupy, 88 suit, 7 profili).
- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0.

## Wdrożenie na `your-server.example`

Z tego środowiska nie ma deployu: brak `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, `AGENT_ENV_UI_TOKEN` i `FLY_API_TOKEN`, a żywa
konsola odpowiada przez Caddy + Express (proces Node), nie przez sam Worker.
Po pushu na `main` trzeba na hoście konsoli (za Caddy):

1. `git pull --rebase origin main` w katalogu repo na serwerze.
2. `cd console && npm ci && npm run build`.
3. Restart procesu konsoli (np. `systemctl restart mcp-aio-console` lub
   odpowiednik w `console/docker-compose.yml` / `fly deploy` z `fly.toml`,
   jeśli host to Fly).
4. Sprawdzić po restarcie: `GET https://your-server.example/api/health` → 200 z
   `version 0.1.72`; po zalogowaniu `GET /api/tools/catalog` → 200 (nie 502)
   i czas poniżej 1 s; `GET /api/inference/providers` → 200; dodać dostawcę w
   widoku „Dostawcy AI” i sprawdzić, że `GET /api/health` lub
   `/api/inference/providers` pokazuje `defaultProviderId` nowego dostawcy;
   w logach procesu brak `OOMErrorHandler` i `[unhandled-rejection]`.

Jeśli hostem ma być Cloudflare Workers według `agent-env-mcp-server/docs/deploy.md`,
potrzebne są sekrety `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` i
`AGENT_ENV_UI_TOKEN` w środowisku, a deploy idzie przez `deploy_plan` +
`deploy_run`; sam Worker nie tłumaczy obecności nagłówka `via: 1.1 Caddy`
i Express, więc pierwszy scenariusz (restart Node za Caddy) dotyczy stanu
live z 2026-12-18 12:06.

# Konsola operatora — runbook

Ten dokument prowadzi operatora od zera do działającej konsoli, mostka MCP i
trzech procedur audytu. Każda komenda i każdy endpoint zostały sprawdzone na
żywej instancji 11 grudnia 2026 (konsola `mcp-aio-console` 0.1.0, silnik
`mcp-aio` 0.6.0).

Wszystkie komendy uruchamiaj z katalogu `console/`, chyba że sekcja mówi
inaczej.

## 1. Podgląd konsoli na porcie 3000

### Po restarcie maszyny

Katalogi robocze i `node_modules` nie przeżywają restartu. Kolejność:

```sh
cd console
npm ci                                  # instaluje z package-lock.json
npm run build                           # klient -> console/dist, serwer -> console/dist-server

# sprawdź, czy port jest wolny, i zabij stary proces po PID
ps -eo pid,cmd | grep "dist-server/server.mjs"

NODE_ENV=production PORT=3000 AGENT_ENV_HOME=/tmp/console-e2e \
  nohup node --enable-source-maps dist-server/server.mjs > /tmp/console-e2e/server.log 2>&1 &
```

To ta sama ścieżka startu co `npm start`, `CMD` w `Dockerfile` i `bench:server`:
w produkcji działa wstępnie zbudowany `dist-server/server.mjs`, bez `tsx` i bez
transpilacji TypeScript przy starcie. `npm run build` buduje klienta i serwer;
source maps wskazują oryginalne pliki `.ts`, a pliki czytane w runtime
(`routing/prices.json`, `golden/tasks/`, `docs/proof-agent-ux/eval.json`) leżą w
`dist-server/`. `npm run dev` nadal uruchamia `tsx server.ts` z Vite i HMR.
`NODE_ENV=production` jest wymagane: bez niego serwer startuje middleware Vite
zamiast serwować `dist/`. `AGENT_ENV_HOME` wskazuje katalog stanu: pamięć,
tokeny, `operator-auth.json`, bazy SQLite. Log serwera to
`/tmp/console-e2e/server.log`.

Kontrola, że serwer odpowiada:

```sh
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/api/health   # 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/             # 200
```

### Hasło operatora

Na pustym `AGENT_ENV_HOME` pierwsze wejście zakłada hasło. Ten sam efekt daje
wywołanie:

```sh
curl -s -X POST http://127.0.0.1:3000/api/auth/claim \
  -H 'Content-Type: application/json' \
  -d '{"passcode":"e2e-pass-123"}'
# 201 z sessionToken; hasło jest zapisane jako skrót scrypt w operator-auth.json
```

Gdy plik `operator-auth.json` już istnieje, `claim` jest odrzucany. Wtedy
loguj się przez:

```sh
curl -s -X POST http://127.0.0.1:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"credential":"e2e-pass-123"}'
# 200 z sessionToken
```

Uwaga na nazwy pól: `claim` przyjmuje `passcode`, `login` przyjmuje
`credential`. Sesje żyją tylko w pamięci serwera, więc po restarcie trzeba
zalogować się ponownie.

### Adres podglądu

Podgląd wystawia `cloud_show_dev_server(3000)`. Adres z sesji audytu:

```text
https://pv-ddc950ae9524-a37l-9f1ca16b-92ea-4e57-9973-dfa1e4381639.freebuff.site/
```

Host zawiera identyfikator maszyny, więc po restarcie albo po odtworzeniu
środowiska zmienia się. Zawsze bierz aktualny adres z panelu Browser, nie z
tego dokumentu. Hasło: `e2e-pass-123`.

## 2. Mostek MCP konsoli

Serwer wystawia transport Streamable HTTP pod:

```text
http://127.0.0.1:3000/mcp?profile=full
```

`profile` wybiera zestaw narzędzi: `gateway` (5 narzędzi: 4 meta-narzędzia plus `submit_feedback`), `minimal`,
`coding`, `orchestrator`, `research`, `ops`, `full`. `GET /api/mcp/profiles`
zwraca aktualne listy z liczbą narzędzi. Token musi mieć zakres `mcp:call` albo
rolę `admin`. Macierz wsparcia 20 hostów (wersje, protokoły, znane błędy) jest
w `console/docs/host-matrix.md`, a konfiguracje per host w
`console/docs/hosts/README.md`.

### Token przez API konsoli

```sh
SESSION=$(curl -s -X POST http://127.0.0.1:3000/api/auth/login \
  -H 'Content-Type: application/json' -d '{"credential":"e2e-pass-123"}' \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).sessionToken))')

curl -s -X POST http://127.0.0.1:3000/api/tokens \
  -H "Authorization: Bearer $SESSION" -H 'Content-Type: application/json' \
  -d '{"label":"operator-cli","role":"admin","scopes":["admin"],"defaultSessionId":"audit-session"}'
# 201: {"record":{...},"token":"aenv_..."} — token widać tylko w tej odpowiedzi
```

Ten sam efekt daje zakładka **Dostęp i Sekrety** w konsoli.

### Token przez CLI pakietu

CLI `agent-env-mcp` pisze do tego samego `tokens.json`, więc `AGENT_ENV_HOME`
musi wskazywać katalog konsoli:

```sh
cd ../agent-env-mcp-server
npm ci                                                   # raz, po restarcie
AGENT_ENV_HOME=/tmp/console-e2e npx tsx src/index.ts --token-create "operator-cli" --role admin --scopes admin
# token created — the secret is shown this once
#   token    aenv_xxxxxxxx_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
AGENT_ENV_HOME=/tmp/console-e2e npx tsx src/index.ts --token-list
```

Oba formaty tokenów (`aenv_<sekret>` z konsoli i `aenv_<id>_<sekret>` z CLI)
działają w konsoli i w CLI od wersji z 11 grudnia 2026: `TokenStore` w obu
miejscach czyta pole `hash` i `tokenHash` oraz porównuje skrót całego tokenu.

### Klient MCP: `tools/list`

Klient z SDK `@modelcontextprotocol/client` (zależność konsoli, więc uruchamiaj
skrypt z katalogu `console/`):

```js
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const transport = new StreamableHTTPClientTransport(
  new URL('http://127.0.0.1:3000/mcp?profile=full'),
  { requestInit: { headers: { Authorization: `Bearer ${process.env.MCP_TOKEN}` } } },
)
const client = new Client({ name: 'operator-check', version: '1.0.0' })
await client.connect(transport)
const { tools } = await client.listTools()          // 382 narzędzia w pełnym profilu
await client.callTool({ name: 'env_overview', arguments: {} })
await client.close()
```

Zapis:

```sh
MCP_TOKEN=aenv_... node client.mjs
```

Narzędzia użyte w audycie i do napraw: `tools/list`, `env_overview`,
`memory_list`, `memory_set`, `memory_get`, `task_list`,
`skill_semantic_search`, `skill_create`, `skill_list`, `cost_attribution_report`,
`git_status`, `git_log`.

## 3. Skille zapisane w pamięci MCP

Trzy procedury leżą w pamięci MCP pod kluczami `skills/preview-restart`,
`skills/view-audit`, `skills/contrast-check` i jako wersje skilli
`console-preview-restart`, `console-view-audit`, `console-contrast-check`.
Odczyt:

```sh
# przez klienta MCP z sekcji 2
await client.callTool({ name: 'memory_get', arguments: { key: 'skills/preview-restart' } })
await client.callTool({ name: 'skill_list', arguments: {} })
```

### `skills/preview-restart` — podgląd po restarcie

1. `cd console`, `npm ci`, `npm run build`.
2. Zabij stary `dist-server/server.mjs` po PID.
3. Start: `NODE_ENV=production PORT=3000 AGENT_ENV_HOME=/tmp/console-e2e nohup node --enable-source-maps dist-server/server.mjs > /tmp/console-e2e/server.log 2>&1 &`.
4. Sprawdź `/api/health` i `/` (200).
5. Załóż hasło (`claim`) albo zaloguj się (`login`).
6. Wydaj token (`POST /api/tokens` lub `--token-create`).
7. Pokaż podgląd przez `cloud_show_dev_server(3000)`.

### `skills/view-audit` — audyt widoku

1. Zaloguj się, ustaw okno 1440×900 (wąskie okno chowa menu).
2. Nawigacja to przyciski `nav[aria-label="Główna nawigacja"]`; widok nie ma adresu URL, zmienia go stan Reacta.
3. Klikaj przez `page.evaluate` po indeksie, nie przez locator (locator czeka na akcję i przekracza limit czasu).
4. Zbieraj błędy konsoli, `pageerror` i odpowiedzi ≥ 400; zapisuj widok i etykietę przycisku.
5. Sprawdź tekst strony na `undefined`, `NaN`, `Nie udało się`.
6. Sprawdź log serwera: `grep -iE "error|SyntaxError|unhandled" /tmp/console-e2e/server.log`.
7. Testuj `/api/*` także przez `curl`; puste ciało ma dać 400 z komunikatem, nie 500.
8. Zapisz tabelę: ekran, objaw, kroki powtórzenia, waga.

### `skills/contrast-check` — kontrast tekstu

1. Poczekaj na dane w widoku (min. 1,5 s).
2. Zbierz elementy z własnym tekstem; pomiń ukryte i `text` w SVG.
3. Kolor normalizuj przez canvas (`fillStyle` + `getImageData`), bo przeglądarka zwraca `oklab` i `color-mix`.
4. Tło składaj z przodków: pierwsze nieprzezroczyste `background-color`, potem kolejne warstwy `rgba`, mnożąc `opacity`.
5. Kontrast licz jak WCAG: `(L1 + 0.05) / (L2 + 0.05)`.
6. Progi: 4,5:1 dla tekstu poniżej 18,66 px, 3:1 dla większego.
7. Poprawiaj w motywie `console/src/index.css`, nie w pojedynczych widokach; etykiety D3 dostają `fill: var(--ph)` i czarną obwódkę.
8. Zmierz ponownie te same widoki i podaj minimum na widok.

## 4. Uruchamianie testów projektu przez MCP

Cztery narzędzia z grupy `test` dają operatorowi i agentowi ten sam wynik:
liczby, listę porażek z miejscem i komunikat, kod wyjścia i limit czasu.

| Narzędzie | Co robi |
| --- | --- |
| `test_detect` | Mówi, który runner rządzi katalogiem, i podaje dowód: skrypt z `package.json`, zależność, plik konfiguracji, `go.mod`, `Cargo.toml`, `pytest.ini`. Wypisuje też odrzucone runnery z powodem. Nic nie zapisuje. |
| `test_run` | Uruchamia runner bez powłoki, z limitem czasu (domyślnie 180 s, maks. 900 s). Zwraca `summary` (`total`, `passed`, `failed`, `skipped`), `failures[]` (`test`, `suite`, `file`, `line`, `message`), `exitCode`, `durationMs` i przycięty ogon wyjścia. Zapisuje ostatni wynik w `$AGENT_ENV_HOME/test-runs/last.json`. |
| `test_failures` | Czyta ostatni zapisany wynik z dysku, więc odpowiada też po restarcie. Zły `runId` kończy się błędem, który nazywa prawdziwy `runId`. |
| `test_rerun_failed` | Buduje filtr z nazw porażek (`-t`, `--test-name-pattern`, `-run`, `-k`, substring dla cargo) i uruchamia tylko je. Odmawia z podanym powodem, gdy runner nie umie wyrazić filtra. |

Przykład wyniku `test_run` na projekcie z jednym czerwonym testem:

```json
{
  "ok": false,
  "runner": "node",
  "exitCode": 1,
  "summary": { "total": 2, "passed": 1, "failed": 1, "skipped": 0 },
  "failures": [
    {
      "test": "subtracts two numbers",
      "file": "/repo/tests/fixtures/test-runner/node-fail/test/math.test.mjs",
      "line": 10,
      "message": "testCodeFailure: subtract(5, 2) must be 3\n\n4 !== 3"
    }
  ],
  "structured": true,
  "explanation": "1 passed, 1 failed, 0 skipped of 2. Failed: subtracts two numbers."
}
```

Kiedy projekt uruchamia testy własnym skryptem (`npm test` → `tsx tests/...`),
wykrywanie zwraca runner `script`. Wtedy `summary` jest `null`, `structured`
fałszem, a werdykt to kod wyjścia — narzędzie nie wymyśla liczb, których skrypt
nie wypisuje. Tak działa ten projekt: `test_detect` na `console/` zwraca
`script`, a `test_run` kończy się `ok: true`, gdy wszystkie 88 suit przejdzie (każda wypisuje własne `ALL … PASSED`).

## 5. Dziennik wyników (outcome ledger)

Każdy przebieg `test_run` i `test_rerun_failed` dopisuje jedną linię do
`$AGENT_ENV_HOME/outcomes/outcomes.jsonl` (domyślnie `.agent-env/outcomes/`).
Plik jest append-only: nowy wiersz nie przepisuje historii, więc `tail`, `jq`
i kopia pliku działają bez tego serwera.

Rekord:

```json
{
  "version": 1,
  "id": "out_1b2c3d4e5f607182",
  "at": "2026-12-11T20:15:04.812Z",
  "source": "test",
  "kind": "test_run",
  "outcome": "failed",
  "evidence": {
    "runId": "trun_8f14e45fceea167a5a36",
    "runner": "node",
    "project": "tests/fixtures/test-runner/node-fail",
    "cwd": "/workspace/console/tests/fixtures/test-runner/node-fail",
    "command": "node --test --test-reporter=tap",
    "exitCode": 1,
    "timedOut": false,
    "durationMs": 187,
    "structured": true,
    "summary": { "total": 2, "passed": 1, "failed": 1, "skipped": 0 },
    "failures": [
      {
        "test": "subtracts two numbers",
        "file": "/repo/console/tests/fixtures/test-runner/node-fail/test/math.test.mjs",
        "line": 10,
        "message": "testCodeFailure: subtract(5, 2) must be 3"
      }
    ]
  }
}
```

Trzy narzędzia czytają i piszą dziennik:

| Narzędzie | Co robi |
| --- | --- |
| `outcome_record` | Dopisuje wynik spoza testów (przegląd człowieka, deploy, health check) z własnym dowodem w polu `evidence`. |
| `outcome_query` | Filtruje po `source`, `kind`, `outcome`, `project`, `runId`, `since`, `until`; zwraca rekordy i trend dopasowanego okna. `skippedLines` mówi, ile wierszy było nieczytelnych. |
| `outcome_summary` | Sam trend: przebiegi, zielone, czerwone, niepewne, odsetek sukcesu, aktualna seria, ostatnia porażka, mediana czasu, rozbicie na projekt i źródło. |

Przykład sprawdzenia po restarcie procesu:

```sh
curl -s -X POST http://127.0.0.1:3000/mcp \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"outcome_summary","arguments":{"source":"test","limit":20}}}'
```

Dwie zasady, które wynikają z kodu:

1. **Błąd dziennika nie zafałszowuje testów.** Gdy zapis się nie uda, odpowiedź
   `test_run` ma `outcomeRecorded: false` i `outcomeRecordError`, a `ok`,
   `summary` i `failures` zostają takie, jakie dał runner.
2. **Uszkodzony wiersz nie ukrywa historii.** Ucięta linia albo obcy tekst jest
   pomijany i policzony w `skippedLines`; reszta rekordów i trend liczą się dalej.

## 6. Refleksje z ugruntowaniem

Wniosek, który nie wskazuje na żaden realny rekord, nie jest wiedzą. Dlatego
refleksja ma własny magazyn i własną regułę: zapis przechodzi tylko wtedy, gdy
każde odwołanie do dowodu istnieje naprawdę.

Magazyn: `$AGENT_ENV_HOME/reflections/grounded.jsonl` (domyślnie
`.agent-env/reflections/`). Jeden wiersz na refleksję, append-only, poza pamięcią
procesu. Ścieżkę zmienia `AGENT_ENV_GROUNDED_REFLECTIONS_FILE`.

Rekord przyjęty:

```json
{
  "version": 1,
  "id": "grf_4f1c9a77be0d5e21",
  "at": "2026-12-11T21:02:11.418Z",
  "kind": "lesson",
  "claim": "The green fixture suite runs through node --test and passes.",
  "rationale": "The ledger record for trun_8f14... exists and carries success with two passes.",
  "evidence": [{ "kind": "outcome", "runId": "trun_8f14...", "expectOutcome": "success" }],
  "status": "grounded",
  "checks": [{ "name": "claim_present", "ok": true, "detail": "66 characters" }],
  "reasons": [],
  "resolvedEvidence": [
    { "kind": "outcome", "ref": "outcome:trun_8f14...", "found": true, "id": "out_...", "outcome": "success", "project": "tests/fixtures/test-runner/node-pass", "excerpt": "test_run success in tests/fixtures/test-runner/node-pass" }
  ]
}
```

Odrzucony wiersz ma ten sam kształt, `status: "rejected"`, a w `reasons` powód,
np. `evidence_not_found: outcome:trun_never_happened does not exist in the outcome ledger`.

| Narzędzie | Co robi |
| --- | --- |
| `reflection_grounded_save` | Weryfikuje i zapisuje. Odwołanie `outcome` po `out_...` albo `trun_...`, odwołanie `trace` po `trc_...`; oba są rozwiązywane w prawdziwym magazynie. Odrzucenie zwraca `isError: true`, ale wiersz zostaje w pliku z powodami. |
| `reflection_grounded_list` | Lista od najnowszych, filtry `status`, `kind`, `sessionId`, `runId`, `since`, limit; `byStatus` liczy przyjęte i odrzucone, `skippedLines` liczbę nieczytelnych wierszy. |
| `reflection_verify` | Sprawdza ponownie zapisaną refleksję na dzisiejszym stanie magazynów, bez zapisu; `changed: true` znaczy, że dowód zniknął albo zmienił werdykt. |
| `reflection_evidence` | Pokazuje dowód: magazyn, id, werdykt albo status śladu i krótki fragment prawdziwego rekordu. `refresh: true` liczy od nowa. |

Reguła weryfikacji, w kolejności:

1. `claim` ma co najmniej 10 znaków, `rationale` co najmniej 20.
2. Jest co najmniej jedno odwołanie do dowodu (maks. 10).
3. Każde odwołanie istnieje w swoim magazynie. Brak rekordu to `evidence_not_found`.
4. Jeśli podano `expectOutcome`, werdykt rekordu musi się zgadzać. Na przykład
   twierdzenie „zielony przebieg padł na odejmowaniu” z `expectOutcome: "failed"`
   przy rekordzie `success` daje `evidence_mismatch`.

Trzy zasady, które wynikają z kodu:

1. **Przyjęcie nie zależy od kształtu.** Sam poprawny JSON nie wystarcza; liczy
   się to, czy rekord o wskazanym id jest w pliku dziennika albo w logu śladów.
2. **Odrzucenie jest widoczne.** Wpis zostaje w pliku jako `rejected` z listą
   powodów, więc metryka „odsetek odrzuconych” jest liczona z prawdziwych danych.
3. **Awaria magazynu nie psuje reszty.** Gdy pliku nie da się zapisać, odpowiedź
   ma `stored: false` i `storeError`, a werdykt zostaje ten, który dała
   weryfikacja; inne narzędzia działają dalej.

Przykład: sprawdzenie po restarcie procesu.

```sh
curl -s -X POST http://127.0.0.1:3000/mcp \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"reflection_grounded_list","arguments":{"status":"rejected","limit":10}}}'
```

Starsze narzędzia `reflection_propose` i `reflection_list` (grupa `evolution`)
nadal obsługują widok raportów w konsoli. One nie odrzucają wpisu bez dowodu —
kapują status na `observation_only`. Ścieżką, która wymusza dowód, są cztery
narzędzia z grupy `reflections`.

## 7. Bramka promocji skilla

Nowa wersja skilla jest lepsza tylko wtedy, gdy mówią to liczby. Dlatego
promocja ma trzy warunki i wszystkie muszą być spełnione.

1. **Ewaluacja przeszła.** Wynik musi istnieć naprawdę: rekord w magazynie
   ewaluacji (`EvalStore`, `passed: true`) albo wiersz w dzienniku wyników z
   `source: "eval"`, `outcome: "success"`, `evalSuite` i wskazaniem skilla oraz
   wersji. Brak takiego rekordu to odmowa `no_evaluation`.
2. **Co najmniej 5 runów z werdyktem.** Runy podaje się listą `runIds` albo
   bierze z dziennika te, które w `evidence` mają `skillSlug` i `skillVersion`.
   Każdy id jest sprawdzany w dzienniku; nieistniejący daje `evidence_not_found`.
   Mniej niż 5 daje `insufficient_runs` z liczbą brakujących.
3. **Dolna granica Wilsona jest wyższa niż u wersji zastępowanej.** Przedział
   dwustronny 95%, `z = 1.959964`:

   ```text
   p = wins / runs
   dolna = (p + z²/(2n) − z·√(p(1−p)/n + z²/(4n²))) / (1 + z²/n)
   ```

   Runy z werdyktem `unknown` są liczone, ale nie wchodzą do próby. Gdy
   poprzednia wersja nie ma runów, liczy się tylko warunek „dolna granica > 0”.

Rekord decyzji (`$AGENT_ENV_HOME/promotions/promotions.jsonl`, append-only,
zmienna `AGENT_ENV_PROMOTIONS_FILE`):

```json
{
  "version": 1,
  "id": "prm_9f0c1d2a3b4c5d6e",
  "at": "2026-12-11T22:10:03.114Z",
  "action": "promote",
  "status": "accepted",
  "skill": "Fixture Runner Helper",
  "slug": "fixture-runner-helper",
  "fromVersionId": "v3",
  "toVersionId": "v3",
  "activatedVersionId": "v4",
  "candidate": { "runs": 5, "wins": 5, "losses": 0, "unknown": 0, "lowerBound": 0.5655 },
  "baseline": { "runs": 0, "wins": 0, "losses": 0, "unknown": 0, "lowerBound": null },
  "delta": null,
  "z": 1.959964,
  "minRuns": 5,
  "checks": [{ "name": "wilson_improves", "ok": true, "detail": "candidate 5/5 won (lower bound 0.5655) …" }],
  "reasons": [],
  "evidence": {
    "runIds": ["trun_…", "trun_…", "trun_…", "trun_…", "trun_…"],
    "baselineRunIds": [],
    "missingRunIds": [],
    "unknownRunIds": [],
    "evalRunId": "eval-fixture-1",
    "evalSuiteId": "fixture-eval",
    "evalSource": "outcome_ledger"
  },
  "note": null,
  "author": "test-suite"
}
```

| Narzędzie | Co robi |
| --- | --- |
| `skill_promote` | Sprawdza trzy warunki i, gdy przechodzą, zapisuje treść kandydata jako nową aktywną wersję. Odmowa zapisuje decyzję `rejected` z powodami i zwraca `isError: true`, nie ciche `false`. |
| `skill_demote` | Przywraca poprzednią wersję w jednym wywołaniu: jawny `toVersionId`, wersja z ostatniej przyjętej promocji albo poprzedni snapshot. Zapisuje decyzję `accepted` z powodem. |
| `skill_compare` | Te same liczby bez zapisu: okna, granice, różnica, `wouldPromote` i historia decyzji dla skilla (`byStatus`, `skippedLines`). |

Cztery zasady, które wynikają z kodu:

1. **Odmowa ma powód.** `no_evaluation`, `insufficient_runs`, `low_confidence`,
   `evidence_not_found` — każdy w `reasons`, także w historii po restarcie.
2. **Próg jest liczony, nie deklarowany.** 5 z 10 wygranych (dolna granica
   0.2363) nie zastąpi wersji 6 z 6 (0.6096), choć obie wyglądają dobrze.
3. **Historia przeżywa restart.** Plik jest czytany z dysku przy każdym
   `skill_compare`, a ucięty wiersz jest pomijany i liczony w `skippedLines`.
4. **Promocja to zapis wersji.** Aktywna wersja dostaje nowy numer snapshotu
   (`activatedVersionId`), więc cofnięcie jest zwykłym `skill_demote`.

## 8. Kompilator trajektorii

Doświadczenie zostaje w śladach. Ta sekcja zamienia je w procedurę — ale tylko
wtedy, gdy ślad naprawdę się powtarza i naprawdę się udał.

1. `trace_mine` czyta log śladów i liczy okna 3–5 wywołań narzędzi w obrębie
   jednej sesji, tylko dla zdarzeń `ok`. Zwraca `support` (ile razy sekwencja
   wystąpiła), sesje, identyfikatory śladów i `skippedErrors`. Sekwencja, która
   wystąpiła raz, nie jest wzorcem.
2. `skill_candidate` dostaje listę narzędzi, sprawdza ją w logu jeszcze raz
   i zapisuje kandydata. Brak sekwencji albo mniejsze wsparcie niż `minSupport`
   to odmowa `insufficient_evidence` — bez dowodu nie ma kandydata.
3. `skill_candidate_accept` zapisuje kandydata jako wersję skilla i woła tę samą
   bramkę co `skill_promote`: ewaluacja, 5 runów z werdyktem, dolna granica
   Wilsona. Pierwsza wersja nowego skilla nie ma wersji zastępowanej, więc
   obowiązuje tylko warunek „dolna granica > 0”. Odmowa jest zapisana w decyzji
   promocji i w snapshocie kandydata.
4. `skill_usage` liczy użycie z dziennika: wpisy `source: "skill"` z
   `evidence.skillSlug`, opcjonalnie `skillVersion` i `runId`. Zwraca wywołania,
   sukcesy, porażki, runy bez werdyktu, odsetek sukcesu z dolną granicą,
   rozbicie na wersje i ostatnie wpisy.

Rekord kandydata (`$AGENT_ENV_HOME/trajectories/candidates.jsonl`, append-only,
jeden snapshot na linię, najnowszy wygrywa; zmienna `AGENT_ENV_CANDIDATES_FILE`):

```json
{
  "version": 1,
  "id": "cand_5c1d9e0b7a3f2248",
  "at": "2026-12-11T23:04:12.008Z",
  "status": "accepted",
  "name": "Fixture Trace Path",
  "slug": "fixture-trace-path",
  "description": "Read failures the same way the trace log shows.",
  "instructions": "# Fixture Trace Path\n\n## When to use …",
  "steps": [
    { "index": 1, "tool": "test_detect", "note": "Step 1 of a path that succeeded 3 time(s)." },
    { "index": 2, "tool": "test_run", "note": "…" },
    { "index": 3, "tool": "test_failures", "note": "…" }
  ],
  "conditions": {
    "when": "Reuse when the work needs these tools in this order: …",
    "toolGroups": ["test"],
    "ngram": 3,
    "minSupport": 3
  },
  "evidence": {
    "traceIds": ["trc_…", "trc_…", "trc_…"],
    "runIds": [],
    "sessions": 1,
    "support": 3
  },
  "acceptance": {
    "at": "2026-12-11T23:05:40.117Z",
    "decisionId": "prm_…",
    "activatedVersionId": "v2",
    "reasons": [],
    "window": { "runs": 5, "wins": 5, "losses": 0, "unknown": 0, "lowerBound": 0.5655 }
  },
  "rejection": null
}
```

| Narzędzie | Co robi |
| --- | --- |
| `trace_mine` | Szuka powtarzalnych udanych ścieżek; zwraca wsparcie, sesje, identyfikatory śladów i liczbę pominiętych błędów. |
| `skill_candidate` | Buduje kandydata z ponownie sprawdzonego wzorca; bez dowodu zwraca `insufficient_evidence`. |
| `skill_candidate_list` | Czyta kandydatów z pliku: status, powody odmowy, wersja przyjęcia, `skippedLines`. |
| `skill_candidate_accept` | Przepuszcza kandydata przez bramkę C3 i aktywna wersję skilla. |
| `skill_usage` | Liczy wywołania i wyniki z dziennika; liczby pochodzą z rekordów, nie z deklaracji. |

Trzy zasady, które wynikają z kodu:

1. **Dowód jest identyfikatorem.** Kandydat niesie `traceIds` i `support`
   z prawdziwego logu; nie da się go zapisać dla ścieżki, której nie było.
2. **Bramka jest wspólna.** `skill_candidate_accept` woła `promotionGate`, więc
   odmowy (`no_evaluation`, `insufficient_runs`, `low_confidence`,
   `evidence_not_found`) są te same co w `skill_promote`.
3. **Stan jest na dysku.** Kandydaci i dziennik są czytane przy każdym
   zapytaniu, a ucięty wiersz ląduje w `skippedLines`.

## 9. Ewaluacje jako produkt

Zadanie złote to plik z poleceniem i komendą, która je sprawdza. Wynik biegu
jest dowodem w dzienniku, a nie notatką.

1. **Repozytorium zadań.** Zadania leżą w `$AGENT_ENV_HOME/golden/tasks`
   (`AGENT_ENV_GOLDEN_TASKS_DIR`). Każde ma `id`, `prompt`, `command`,
   `expectExitCode`, opcjonalny `expectStdoutContains`, `timeoutMs` i `scope`
   (`skillSlug`, `skillVersion`, `model`). 30 zadań startowych jest w paczce
   (`console/agent-env-mcp-server/golden/tasks/`) i trafia do home przy pierwszym
   `golden_task_list` albo `eval_run`. Nowe zadanie dodaj przez `golden_task_save`
   albo wpisz plik; zepsuty plik jest pomijany i widoczny w `skippedFiles`.
2. **Przebieg.** `eval_run` z `scope` (np. `{ "skillSlug": "moj-skill",
   "skillVersion": "v2" }`) uruchamia komendy w cwd zadania, porównuje kod
   wyjścia i fragment stdout, pilnuje timeoutu. Odpowiedź ma `tasks` (per zadanie
   `passed`, `durationMs`, `detail`) oraz `total`, `passed`, `failed`, `passRate`,
   `durationMs`, `p95Ms`. Przebieg zapisuje się w `golden/runs.jsonl`
   (`AGENT_ENV_GOLDEN_RUNS_FILE`) i w dzienniku jako `source: "eval"`;
   jakiekolwiek niezdane zadanie daje `failed`.
3. **Nocny bieg.** `eval_schedule { "enabled": true, "intervalHours": 24,
   "label": "nightly", "scope": { … } }` zapisuje okno w
   `$AGENT_ENV_HOME/golden/schedule.json`. Tick serwera (30 s) uruchamia przebieg po `nextAt`
   i przesuwa okno. `runNow: true` robi przebieg od razu. Po restarcie harmonogram
   jest czytany z pliku.
4. **Porównanie i regresja.** `eval_compare { "skillSlug": "moj-skill",
   "candidateVersion": "v2", "baselineVersion": "v1" }` pokazuje obie wersje,
   `deltaPoints`, p95, zadania ze zmienionym werdyktem i historię. Spadek większy
   niż 3 pkt proc. to `regression` z `blocked: true`.
5. **Bramka.** `skill_promote` i `skill_candidate_accept` wołają tę samą
   `promotionGate`. Gdy obie wersje mają przebieg, spadek ponad 3 pkt proc.
   dodaje powód `regression: …` i odmawia z `isError: true`; decyzja ląduje
   w `promotions/promotions.jsonl` z kontrolą `golden_no_regression`.

Uwaga: koszt nie jest liczony — zadanie nie ma modelu ani ceny, więc raport
podaje sukces i p95. Harmonogram działa tylko w żywym procesie serwera.

## 10. Router modeli z paragonem

Wybór modelu wynika z pomiarów, a koszt z cennika. Po każdym wywołaniu zostaje
paragon, z którego liczy się oszczędność.

1. **Cennik.** `model_price_list` pokazuje `$AGENT_ENV_HOME/routing/prices.json`
   (`AGENT_ENV_PRICES_FILE`). Trzy przykładowe tiery (`tier-economy`,
   `tier-standard`, `tier-premium`) są kopiowane z paczki przy pierwszym odczycie.
   Katalog domyślny zna modele używane dziś: `claude-sonnet-5-5`,
   `claude-haiku-5-5`, `claude-opus-5`, `gpt-5.2`, `gpt-5-mini`,
   `gemini-3-pro`, `gemini-3-flash`, `deepseek-v4`, `qwen3-max`,
   `llama-4-405b`, `mistral-large-3` oraz trzy tiery startowe. Własne modele
   dodaj przez `model_price_save { "model": "…", "inputPerMTok": 0.2,
   "outputPerMTok": 0.8 }`, a model bazowy ustaw flagą `baseline: true`.
2. **Decyzja.** `model_route { "taskClass": "code-fix", "tokensIn": 1000,
   "tokensOut": 500 }` czyta przebiegi złote z C5 (model w `scope`) i paragony.
   Bierze najlepszy zmierzony sukces, dopuszcza modele w granicach 3 pkt proc.
   i wybiera najtańszy. Odpowiedź ma `routeId`, `reason`, `alternatives`,
   `estimatedCostUsd`, `baselineCostUsd` i `savingPct`. Brak pomiarów to
   `no_data_fallback`; model dalej niż 3 pkt proc. to `regression_excluded`.
   `qualityFloorPct` podnosi próg, a `ab: true` wysyła 10% wywołań do
   najtańszego modelu z oznaczeniem ramienia.
3. **Paragon.** `route_receipt { "routeId": "rte_…", "taskClass": "code-fix",
   "model": "tier-economy", "tokensIn": 1000, "tokensOut": 500,
   "outcome": "success" }` liczy `costUsd` z cennika, `baselineCostUsd` dla tych
   samych tokenów na modelu bazowym i `savingPct`. Paragon ma `ledgerId` wpisu
   C1 (`source: "model"`). Model bez ceny dostaje błąd `unknown_model`
   w formacie `{ ok: false, code, message, hint }`, a `hint` mówi wprost:
   dopisz cenę przez `model_price_save` (albo edytuj plik z `model_price_list`).
4. **Regresja.** Gdy tańszy model ma zmierzony sukces ponad 3 pkt proc. poniżej
   modelu bazowego, paragon niesie `regression: { blocked: true, reason }`,
   a `model_route` nie wybiera go ponownie — wraca do droższego modelu i mówi
   to w `reason`. Spadek widać też w przebiegu ewaluacji z C5.
5. **Raport.** `route_report { "taskClass": "code-fix" }` sumuje koszt,
   oszczędność w procentach, `meetsTarget` (cel 20%), koszt per model, liczbę
   regresji i wynik A/B (`significant`, `no_effect`, `no_effect_yet`). Gdy
   oszczędność jest niższa niż 20%, raport mówi to wprost w `note`.

Uwaga: paragon nie dzieli ruchu cache'u (`roi_cache_*` działa osobno), a cennik
startowy to przykładowe ceny — przed pomiarem kosztu wpisz ceny dostawcy.

## 11. Budżety per zadanie i agent

Koperta mówi, ile zadanie albo agent może wydać. Zużycie bierze się
z paragonów C6, a nie z deklaracji.

1. **Koperta.** `budget_set { "scope": "task", "ref": "zadanie-42",
   "limitUsd": 0.5, "limitTokens": 200000 }` zapisuje kopertę w
   `$AGENT_ENV_HOME/budgets.json` (`AGENT_ENV_BUDGETS_FILE`). `degradeAtPct`
   (domyślnie 80) mówi, kiedy zacząć degradację, `hardStopPct` (domyślnie 100)
   kiedy zatrzymać pracę. Zakresy: `task`, `agent`, `run`, `project`.
2. **Zużycie.** `budget_status { "taskId": "zadanie-42" }` pokazuje wywołania,
   wydane USD i tokeny, procent, resztę i stan `ok`, `degrade` albo `stop`.
   Spend to suma paragonów C6 z tym samym `taskId` albo `agent`; paragon
   przyjmuje oba pola w `route_receipt`.
3. **Prognoza.** `budget_forecast { "taskClass": "code-fix", "steps": 5,
   "taskId": "zadanie-42" }` liczy medianę kosztu i tokenów z paragonów dla
   klasy zadania razy kroki. Odpowiedź ma `estimatedCostUsd`, `fits`
   i ostrzeżenia `over_budget`, `degrade`, `no_history`.
4. **Stop.** `budget_check { "taskId": "zadanie-42", "agent": "tester",
   "taskClass": "code-fix" }` to brama przed pracą. Gdy zużycie plus szacunek
   przekracza limit, odpowiedź ma `isError: true`, powód `budget_exceeded`,
   wpis w dzienniku C1 (`source: "budget"`, `workStarted: false`)
   i zdarzenie `refusal` w `budgets.jsonl`. Praca nie startuje.
5. **Degradacja.** Przy 80% budżetu `budget_check` zwraca
   `policy: "degrade"`, a `model_route` z `budgetTaskId` (albo `budgetAgent`)
   wybiera najtańszy model z cennika i mówi to w `reason` jako
   `budget_degrade`. To ta sama decyzja C6, tylko z innym wejściem.
6. **Rozliczenie.** `budget_report { "taskId": "zadanie-42" }` podaje koszt,
   procent, resztę, wywołania, podział na modele, stan i liczbę odmów. Czyta
   z plików, więc po restarcie pokazuje te same liczby; ucięty wiersz jest
   w `skippedLines`.

Uwaga: koperta nie zna przyszłego kosztu — prognoza to mediana z historii.
Budżety `run` i `project` korzystają z tego samego pola `taskId` i `taskClass`.

## 12. Kiedy nie optymalizować

Optymalizacja może kosztować więcej, niż oszczędza. Ta sekcja mówi, kiedy ją
pominąć, i pokazuje liczbę, która o tym zdecydowała.

1. **Decyzja.** `optimization_advice { "taskClass": "batch-fix", "tokensIn": 200,
   "tokensOut": 100 }` czyta paragony C6, cennik C6 i koperty C7. Odpowiedź ma
   `decision` (`optimize` albo `do_not_optimize`), `code`, `reason` i `numbers`:
   koszt zadania, koszt najtańszego modelu, oczekiwaną oszczędność, udział
   narzutu, wariancję i pozostały budżet.
2. **Kody „nie optymalizuj”.** `short_task` (mniej tokenów niż próg routingu),
   `overhead_above_limit` (narzut to 3% lub więcej kosztu zadania),
   `high_variance` (koszt klasy waha się ponad 100% wokół średniej), `no_data`,
   `budget_exhausted`, `no_saving`. Kody „tak” to `worth_it` i
   `budget_degrade`.
3. **Dziennik C1.** Każda decyzja to wpis `source: "optimization"`.
   Pominięcie ma `kind: "optimization_skip"`, `outcome: "success"`
   i `evidence.workPerformed: false`; wybór ma `kind: "optimization_choice"`.
   Dzięki temu `outcome_query { "kind": "optimization_skip" }` pokazuje
   „nie opłacało się”, a `outcome: "failed"` dalej znaczy „nie udało się”.
4. **Router stosuje decyzję.** `model_route` poniżej progu tokenów zwraca model
   bazowy z `routing: "disabled"` i powodem `routing_disabled: short_task`.
   Próg ustawia `AGENT_ENV_MIN_ROUTING_TOKENS` (domyślnie 1000), a koszt
   narzutu `AGENT_ENV_ROUTING_OVERHEAD_USD` (domyślnie 0.00002 USD).
5. **Historia.** `optimization_advice_history` czyta
   `$AGENT_ENV_HOME/optimization/advice.jsonl` (`AGENT_ENV_ADVICE_FILE`)
   z filtrem po decyzji i klasie zadania; ucięty wiersz jest w `skippedLines`.

Uwaga: narzut routingu to udokumentowane założenie (jeden koszt na decyzję),
a nie zmierzony rachunek dostawcy; wariancja i oszczędność liczą się z paragonów
C6, więc bez historii decyzja brzmi `no_data`.

## 13. Przegląd bezpieczeństwa

Pełna tabela znalezisk jest w `agent-env-mcp-server/docs/security.md` (data 2026-12-12).
Co operator ma zrobić z wynikiem:

1. **Hasło operatora ma limit prób.** Po 10 nieudanych logowaniach z jednego adresu
   `/api/auth/login` odpowiada `429` z `Retry-After` przez 5 minut
   (`AGENT_ENV_AUTH_MAX_FAILURES`, `AGENT_ENV_AUTH_LOCK_MS`). Za proxy, gdzie
   wszyscy klienci mają ten sam adres, podnieś limit albo zakończ logowanie na proxy.
2. **Token z listą zakresów jest wąski.** `role: admin` z `scopes: ["traces:read"]`
   daje tylko odczyt — nie uruchomi narzędzi (`/api/tools/invoke` → 403) ani
   nie wejdzie na `/mcp` (403). Pełne prawa daje wyłącznie zakres `admin`.
3. **Pliki stanu są tylko dla właściciela.** `operator-auth.json`, `tokens.json`,
   `secrets.json` i `.secret-key` mają tryb 0600. Sprawdź: `stat -c '%a %n'
   $AGENT_ENV_HOME/{operator-auth.json,tokens.json,secrets.json}`.
4. **Tokenu nie da się odebrać przez konsolę.** `aenv_...` w każdej odpowiedzi
   API jest zamieniany na `[REDACTED:aenv_token]`, więc `token_create` przez
   `/api/tools/invoke` zwraca zredagowaną wartość. Token wydawaj przez transport
   stdio MCP (typowa ścieżka hosta), a w konsoli tylko nim zarządzaj.
5. **Każda odpowiedź ma nagłówki bezpieczeństwa.** Sprawdź je na `/api/health`:
   `Content-Security-Policy` (bez `unsafe-inline` dla skryptów), `X-Frame-Options`,
   `X-Content-Type-Options`, `Referrer-Policy`. W trybie deweloperskim Vite
   używa własnego serwera, więc nagłówki zobaczysz na produkcyjnym buildzie.

## 14. Wersje store'ów i migracja

Każdy store w `$AGENT_ENV_HOME` ma zapisaną wersję schematu. Dokument JSON
nosi `schemaVersion`, a gdy store ma już własne pole `version`, to pole jest
wersją schematu. Rekord w pliku JSONL (JSONL = jedna linia na rekord) ma pole
`version`, a `SKILL.md` ma `schema_version` we frontmatterze. Bieżąca wersja
to `1` (`STORE_SCHEMA_VERSION` w `agent-env-mcp-server/src/store/schema.ts`).

1. **Start migruje sam.** `createUnifiedStores` woła `migrateAgentHome(home)`
   przed pierwszym odczytem store'u. Dokument bez wersji dostaje
   `schemaVersion: 1` i zachowuje wszystkie pola; dokument ze starszą wersją
   jest przenoszony do bieżącej. Każdy plik zapisuje się atomowo (tmp + rename),
   więc po przerwaniu jest albo stary, albo w pełni nowy. Następny start
   kończy resztę. Plik `.schema.json` w home zapisuje listę zmigrowanych
   plików i powstaje dopiero po udanych zapisach.
2. **Podgląd bez zapisu.** `npx tsx agent-env-mcp-server/src/index.ts --migrate
   --dry-run` wypisuje plan (JSON) i nic nie zmienia. `--migrate` wykonuje go
   ręcznie, np. przed startem nowej wersji.
3. **Backup przed podniesieniem wersji.** Zatrzymaj serwer i skopiuj cały home:
   `tar -czf agent-env-home-$(date +%F).tgz -C "$AGENT_ENV_HOME" .`. Migracja
   nie usuwa rekordów, ale backup jest jedynym sposobem na powrót do starszego
   wydania, gdy nowe już coś zapisało.
4. **Stan niekompatybilny.** Gdy home pochodzi z nowszego wydania, start kończy
   się komunikatem `Store schema 2 in tasks.json is newer than this release
   supports (1). Refusing to open the home ... No file was changed.` Serwer nie
   startuje, żaden plik nie jest zmieniany (hash bez zmian). Otwórz home nowszą
   wersją albo przywróć backup. To samo dotyczy rekordu JSONL i wpisu
   `schema_version` w `SKILL.md`.
5. **Idempotencja.** Drugi start nie zmienia ani jednego bajtu: migrator
   zapisuje tylko pliki, które naprawdę wymagają zmiany. Plik zapisany po
   ostatniej migracji (mtime późniejszy niż `updatedAt` w `.schema.json`) jest
   bieżący i nie jest stemplowany, więc store, który przy własnym zapisie gubi
   `schemaVersion`, nie wywołuje zapisu przy każdym starcie. Starszy plik bez
   wersji nadal jest adoptowany. Możesz to sprawdzić: `sha256sum` plików przed
   i po restarcie.
6. **Dane uszkodzone.** Plik, którego nie da się sparsować, jest raportowany
   jako `skip` z powodem i zostaje nietknięty; reszta home migruje. Store i tak
   pomija uszkodzony wpis przy odczycie.

## 15. Znane ograniczenie audytu

Audyt z 11 grudnia 2026 przeszedł wszystkie 36 pozycji menu i sprawdził żądania
sieciowe, błędy konsoli i log serwera. Przyciski klikano wybiórczo: akcje
nazwane czasownikiem („Skanuj”, „Uruchom”, „Przelicz”, „Auto-Assign”,
„Odśwież”, „Zapisz”, „Utwórz”), najwyżej dwie na widok, z pominięciem akcji
niszczących („Usuń”, „Unieważnij”, „Wstrzymaj”). Formularze wypełniono tylko
tam, gdzie test wymagał wartości. Nie każdy przycisk i nie każda kombinacja pól
została przeklikana — to pozostaje do sprawdzenia ręcznego.

## 16. Rejestr akcji nieodwracalnych i zgody

Nieodwracalna akcja nie pyta o zgodę w każdym narzędziu. Jest jedna lista
(`console/agent-env-mcp-server/src/irreversible/registry.ts`), a jeden strażnik
czyta ją przed handlerem każdego narzędzia. Wywołanie bez zgody kończy się
odmową `IRREVERSIBLE_CONSENT_REQUIRED:<id>`; wywołanie ze zgodą przechodzi.

### Rejestr

| Akcja | Waga | Zgoda | Czas życia |
| --- | --- | --- | --- |
| `publish` | critical | tak, cztery oczy | 30 min |
| `secret_write` | critical | tak, cztery oczy | 10 min |
| `git_push` | high | tak | 15 min |
| `deploy_run` | high | tak | 30 min |
| `home_delete` | high | tak | 15 min |
| `sandbox_exec` | high | tak | 15 min |
| `connector_write` | high | tak | 15 min |
| `db_execute` | high | tak | 15 min |
| `trace_wipe` | high | tak | 15 min |
| `notify_send` | medium | tak | 60 min |
| `memory_write` | low | nie | — |
| `secret_read` | low | nie (tylko nazwy) | — |

`memory_write` nie pyta o zgodę: zapis notatki jest odwracalny przez
`memory_delete`, które zgodę ma. Dzięki temu pierwsza obietnica produktu działa
na świeżym home bez operatora.

Wpisz `--consent list`, żeby zobaczyć listę z bieżącego kodu razem z żywymi
zgodami.

### Zgoda i odmowa

```sh
cd console

# co jest w rejestrze i jakie zgody są żywe
AGENT_ENV_HOME=/tmp/console-e2e npx tsx agent-env-mcp-server/src/index.ts --consent list

# zgoda na jedną akcję na 30 minut
AGENT_ENV_HOME=/tmp/console-e2e npx tsx agent-env-mcp-server/src/index.ts \
  --consent grant --action deploy_run --ttl 30m --by ala --note "wydanie 0.1.13"

# cztery oczy: ta sama komenda z innym --by, bo jedna osoba to za mało
AGENT_ENV_HOME=/tmp/console-e2e npx tsx agent-env-mcp-server/src/index.ts \
  --consent grant --action publish --ttl 30m --by ola

# odwołanie: id z --consent list (albo z --all)
AGENT_ENV_HOME=/tmp/console-e2e npx tsx agent-env-mcp-server/src/index.ts \
  --consent revoke --id cns_... --by ala --note "po wydaniu"
```

Zgody leżą w `$AGENT_ENV_HOME/consents/consents.jsonl`. Plik jest append-only:
odwołanie to nowy wiersz tego samego `id`, więc historia zostaje czytelna.
Zgoda działa na jedną akcję; `--params <hash>` wiąże ją z jednym wywołaniem
(skrót parametrów jest w treści odmowy), a bez `--params` obejmuje każdy
`git push` w swoim czasie życia.

### Co zrobić przy odmowie

Odmowa jest zwrócona jako błąd narzędzia, w jednym formacie
`{ ok: false, code, message, hint }`, więc praca się nie wykonała. `code` mówi,
która akcja, `hint` podaje komendę zgody ze **ścieżką bezwzględną** do CLI
bieżącego wariantu (konsola i pakiet mają inne pliki, a względna ścieżka
z jednego nie działa w drugim):

```json
{
  "ok": false,
  "code": "IRREVERSIBLE_CONSENT_REQUIRED",
  "message": "IRREVERSIBLE_CONSENT_REQUIRED:git_push — Brak zgody operatora na akcję \"git_push\".",
  "hint": "Wypchnięcie commitów do zdalnego repozytorium (git push, git send-email). Waga: high. Zgoda operatora: npx tsx /abs/sciezka/console/agent-env-mcp-server/src/index.ts --consent grant --action git_push --ttl 15m --by operator. Podgląd bez wykonania: dodaj \"dryRun\": true."
}
```

1. Przeczytaj `id` akcji i powód: `no_consent` (nikt nie wydał zgody),
   `expired` (minęło `expiresAt`), `revoked` (ktoś odwołał), `params_mismatch`
   (zgoda dotyczy innych parametrów), `second_eye_required` (brakuje drugiego
   operatora) albo `read_only_access` (profil nie ma prawa zapisu).
2. Przy `read_only_access` nie wydawaj zgody — uruchom serwer z profilem
   `ops`/`full` albo `coding`; `research` i `minimal` są tylko do odczytu,
   a `AGENT_ENV_ACCESS=read` zwęża każdy profil.
3. Przy `second_eye_required` poproś drugą osobę o `--consent grant` z innym
   `--by`.
4. Chcesz najpierw zobaczyć, co by się stało: dodaj `"dryRun": true` do
   `sandbox_exec`. Odpowiedź podaje akcję, skrót parametrów i stan zgody, i nic
   nie wykonuje.
5. Każda odmowa jest w dzienniku C1 jako `kind: "irreversible_refused"` z
   `workPerformed: false`, więc w raporcie widać „nie miał zgody” osobno od
   „nie udało się”.

Strażnik jest domyślnie włączony. Wyłącza go `AGENT_ENV_IRREVERSIBLE_GUARD=0`
(tylko do diagnostyki na jednorazowym home), a plik zgód zmienia
`AGENT_ENV_CONSENTS_FILE`.

## 17. Twardszy sandbox: backend, egress, limity, sekrety

`sandbox_exec` ma dwa backendy. `directory` (domyślny) uruchamia proces
potomny w katalogu sandboxa. `container` uruchamia `docker run` bez montażu
home, z wyłączoną siecią i limitami. Wybór jest w konfiguracji serwera, nie
w argumencie narzędzia.

```sh
# backend i obraz
AGENT_ENV_SANDBOX_BACKEND=container \
AGENT_ENV_SANDBOX_IMAGE=node:22-alpine \
  npm run dev

# limity domyślne (można je zwężyć przy każdym wywołaniu)
AGENT_ENV_SANDBOX_MAX_MEMORY_MB=512 \
AGENT_ENV_SANDBOX_MAX_CPU_SECONDS=30 \
AGENT_ENV_SANDBOX_MAX_OUTPUT_BYTES=24000 \
  npm run dev

# egress: brak wpisów = sieć zamknięta; wpisy = allowlista
AGENT_ENV_SANDBOX_EGRESS=api.github.com,*.npmjs.org npm run dev
```

Politykę, której słucha `sandbox_exec`, odczytasz bez uruchamiania czegokolwiek:

```sh
# w konsoli: narzędzie read-only
curl -s -X POST http://127.0.0.1:3000/api/tools/invoke \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"tool":"sandbox_policy","args":{},"sessionId":"ops-1"}'
```

### Co jest egzekwowane

| Warstwa | `directory` | `container` |
| --- | --- | --- |
| katalog | `HOME` i `cwd` to katalog sandboxa | `/work` = jeden montaż katalogu sandboxa, `--read-only` poza nim |
| czas | `timeoutMs`, zabicie całej grupy procesów | to samo + `docker rm -f` |
| pamięć | `ulimit -v` | `--memory` i `--memory-swap` |
| CPU | `ulimit -t` | `--cpus 1` + `ulimit -t` |
| wyjście | `maxOutputBytes`, proces staje | to samo |
| sieć | zamknięta domyślnie, allowlista przez proxy | `--network none` albo proxy na bramie |

### Sekrety per zadanie

Sekret podaje się nazwą z `SecretStore`, nie wartością:

```json
{ "tool": "sandbox_exec",
  "args": { "command": "npm run deploy", "secrets": ["DEPLOY_TOKEN"] } }
```

Wartość żyje tylko w środowisku tego jednego biegu: w kontenerze trafia do
pliku env 0600 w katalogu tymczasowym, który jest usuwany po biegu, a nie do
argumentów procesu. Odpowiedź pokazuje nazwy i liczbę wstrzykniętych sekretów,
a wartości są redagowane w `stdout`/`stderr`. Ledger dostaje wyłącznie nazwy.
Drugi bieg bez `secrets` nie widzi sekretu pierwszego.

### Co zrobić przy odmowie lub limicie

Każdy przypadek ma stały kod w polu `errorCode` (albo w pierwszej linii tekstu
przy odmowie) i `isError: true`. Praca się nie wykonała.

| Kod | Co znaczy | Co zrobić |
| --- | --- | --- |
| `SANDBOX_BACKEND_UNAVAILABLE` | brak demona Docker albo obrazu | uruchom demona i pobierz obraz (`docker pull <obraz>`) albo wróć na `AGENT_ENV_SANDBOX_BACKEND=directory` |
| `SANDBOX_EGRESS_DENIED` | host spoza allowlisty albo sieć zamknięta | dopisz host do `AGENT_ENV_SANDBOX_EGRESS` i zrestartuj serwer |
| `SANDBOX_SECRET_MISSING` | nazwy nie ma w `SecretStore` | dodaj sekret (`secret_set`) albo popraw nazwę; nic nie zostało uruchomione |
| `SANDBOX_TIMEOUT` | przekroczony czas | podnieś `timeoutMs` (do `AGENT_ENV_MAX_TIMEOUT_MS`) albo skróć pracę |
| `SANDBOX_MEMORY_LIMIT` | przekroczona pamięć | podnieś `maxMemoryMb` (maks. 4096) albo `AGENT_ENV_SANDBOX_MAX_MEMORY_MB` |
| `SANDBOX_CPU_LIMIT` | przekroczony czas CPU | podnieś `maxCpuSeconds` (maks. 600) |
| `SANDBOX_OUTPUT_LIMIT` | wyjście przekroczyło limit | podnieś `maxOutputBytes` albo ogranicz wyjście komendy |
| `SANDBOX_COMMAND_BLOCKED` | wzorzec niebezpiecznej komendy | podziel pracę albo użyj dozwolonego narzędzia |

Odmowa (`SANDBOX_BACKEND_UNAVAILABLE`, `SANDBOX_SECRET_MISSING`,
`SANDBOX_COMMAND_BLOCKED`) jest w ledgerze jako `kind: "sandbox_refused"`
z `workPerformed: false`. Limit albo błąd wykonania to `kind: "sandbox_run"`
z `outcome: "failed"` i `limitHit`. Dzięki temu raport odróżnia „nie mogłem
zacząć” od „zaczęło się i padło”.

`sandbox_exec` zostaje akcją nieodwracalną z punktu D3: bez zgody operatora
strażnik odmawia, zanim cokolwiek ruszy, a `dryRun: true` pokazuje akcję bez
wykonania.

### Sprawdzenie na prawdziwym silniku

`npm test` sprawdza polecenie `docker run`, którego używa backend `container`,
na podstawionej CLI. Co robi z nim prawdziwy silnik, sprawdza osobny skrypt:

```sh
cd console
AGENT_ENV_SANDBOX_IMAGE=node:22-alpine npm run verify:sandbox-container
# exit 0 = wszystkie kontrole przeszły, 1 = kontrola nie przeszła, 2 = brak demona lub obrazu
```

Skrypt idzie przez produkt (serwer MCP i narzędzie `sandbox_exec`), nie przez sam
runner, i sprawdza po kolei: `HOME=/work`, `cwd` w montażu, użytkownik nie-root z zapisywalnym montażem,
hostname kontenera inny niż hosta, brak katalogów użytkowników hosta, `/root`
nieczytelny, plik znacznikowy hosta niewidoczny w kontenerze, główny system
plików tylko do czytania, brak uprawnień (`CapEff` 0, `NoNewPrivs` 1), brak
możliwości montowania, limity pamięci i PID widoczne w cgroupach i faktycznie
zatrzymujące zadanie, sekret w jednym biegu (zapisany w pliku zadania, nieobecny
w odpowiedzi, w ledgerze i w plikach tymczasowych; następny bieg go nie widzi),
sieć zamknięta bez połączenia oraz allowlista, która przepuszcza nazwany host
i odmawia innym.

W CI ten skrypt jest krokiem w jobie **Real Docker** (`Sandbox container backend
against the daemon`), a wynik 2 jest tam traktowany jako błąd, bo runner ma
demona: pominięcie nie przejdzie.

Ten VM nie ma demona Docker, a bez zakresu `subuid`/`subgid` w `/etc/subuid`
warstwy obrazu nie da się rozpakować (`failed to Lchown "/etc/shadow" for UID 0,
GID 42`), więc `sandbox_exec` w trybie `container` zwraca tu
`SANDBOX_BACKEND_UNAVAILABLE` — zgodnie z projektem, bez udawania sukcesu.
Prawdziwy dowód izolacji pochodzi z joba CI, nie z tej maszyny: na HEAD
`6cf31a8` job **Real Docker** pokazał `engine - docker 29.4.2` i
`24/24 container checks passed against a real engine`.

Katalog roboczy kontenera to katalog w montażu (`/work` oraz podkatalogi), więc
`cwd: "."` oznacza `/work`. Plik zapisany przez zadanie leży w katalogu sandboxa
na hoście, a nie w katalogu utworzonym przez demona.

## 18. Podpisany pakiet audytu

Audyt w konsoli kończy się na ekranie. `audit_bundle` wynosi go z maszyny jako
jeden plik, a `audit_verify` sprawdza ten plik bez żadnego store'u, bez home i bez
klucza podpisu — czyta tylko to, co jest w środku.

### Co jest w pakiecie

| Sekcja | Skąd |
| --- | --- |
| `traces` | ślad sesji (`$AGENT_ENV_HOME/traces/events.jsonl`), C1 |
| `outcomes` | ledger wyników (`$AGENT_ENV_HOME/outcomes/outcomes.jsonl`), C1 |
| `consents` | zgody akcji nieodwracalnych (`consents/consents.jsonl`), D3 |
| `receipts` | paragony kosztów (`routing/receipts.jsonl`), C6 |
| `costs` | suma USD, tokeny i podział po modelach, liczone z tych paragonów |
| `files` | ścieżka, rozmiar i SHA-256 każdego pliku stanu (ślady, ledger, zgody, paragony, budżety, polityki, graf, `.schema.json`) |

Zakres wybiera operator: `since`, `until` i `limit` (najnowsze N na sekcję,
domyślnie 1000, maksimum 5000). Ledger wyników czyta się porcjami po 500, więc
pakiet bierze najnowsze 500 wyników; odpowiedź podaje tę granicę w `caps`.

### Podpis i integralność

Podpisuje ten sam klucz Ed25519, co snapshoty (`SnapshotStore.signCanonicalPayload`),
więc kto weryfikuje snapshot, zweryfikuje i pakiet. Każdy rekord ma własny
SHA-256 (`integrity.eventDigests`), z tych skrótów powstaje `eventRoot`, a
`contentDigest` liczy się z całej treści. Podpis obejmuje domenę
`mcp-aio.audit-bundle.v1`, metadane, oba skróty i `counts`.

Plik jest zapisany jako kanoniczny JSON (posortowane klucze, bez białych znaków
dodanych przez człowieka), więc weryfikacja porównuje bajty pliku z tą formą.
Dzięki temu zmiana jednego bajtu zawsze psuje weryfikację:

| Kod | Kiedy | Co mówi wynik |
| --- | --- | --- |
| `AUDIT_CONTENT_CHANGED` | rekord, `contentDigest` albo `eventRoot` się nie zgadza | `changedEvents` podaje sekcję, indeks i id zmienionego rekordu |
| `AUDIT_SIGNATURE_INVALID` | podpis nie przechodzi z kluczem publicznym z pakietu | `contentValid: true` — treść się zgadza, podpis nie |
| `AUDIT_BYTES_CHANGED` | plik nie jest kanonicznym tekstem, który podpisano (np. dodana spacja) | `contentValid: true`, `bytesValid: false` |
| `AUDIT_BUNDLE_UNREADABLE` | to nie JSON albo nie obiekt | brak werdyktu o treści |
| `AUDIT_BUNDLE_FORMAT_UNSUPPORTED` | inny format albo nowsza wersja (np. 2) | komunikat podaje obie wersje |
| `AUDIT_BUNDLE_NOT_FOUND` | wskazanej ścieżki nie ma | odmowa: nic nie przeczytano, `workPerformed: false` |
| `AUDIT_BUNDLE_TOO_LARGE` | pakiet przekroczyłby 5 MB (albo plik do weryfikacji jest dwa razy większy) | odmowa: nic nie zapisano ani nie przeczytano |

### Użycie

```
# w sesji MCP
{"tool": "audit_bundle", "args": {"since": "2026-12-01", "limit": 1000}}
{"tool": "audit_verify", "args": {"file": "audit/bundles/aud_....json"}}

# pakiet poza tą maszyną: wyślij plik, odbiorca nie potrzebuje niczego więcej
```

Plik trafia do `$AGENT_ENV_HOME/audit/bundles/<id>.json`. Ścieżki w pakiecie są
względne wobec home, więc plik nie zdradza ścieżki hosta. `audit_verify` przyjmuje
ścieżkę bezwzględną, ścieżkę względem home lub workspace, albo sam pakiet w polu
`bundle` (tekst lub obiekt).

### Ledger i rozmiar

Każdy pakiet i każda weryfikacja idą do ledgera C1: `source: "audit"`,
`kind: "audit_bundle"` (`workPerformed: true`, `bytes`, `counts`, `contentDigest`,
`verified`) oraz `kind: "audit_verify"` (`workPerformed: false`, `valid`,
`code`, `changedEvents` do 20 pozycji). Odmowa to `kind: "audit_refused"` z
`workPerformed: false` i kodem, więc „nie ma pliku" nie wygląda jak „weryfikacja
się nie udała".

Budżet rozmiaru z planu: 1 000 zdarzeń mieści się daleko pod 5 MB (suita 73d
tworzy 1 000 zdarzeń i sprawdza rozmiar pliku, a nie deklarację), a pakiet ponad
5 MB jest odrzucany kodem `AUDIT_BUNDLE_TOO_LARGE` zamiast obcinania rekordów.

Suita 73 pokrywa całość: pakiet ze 107 zdarzeniami weryfikuje się offline,
zmiana bajtu wskazuje `trace[0]`, zmiana podpisu, formatowanie pliku, nowsza
wersja formatu i plik nie-JSON mają swoje kody, ledger rozdziela odmowę od
nieudanej weryfikacji, 1 000 zdarzeń mieści się w limicie, a żywa konsola na
własnym porcie i własnym home po restarcie nadal weryfikuje pakiet sprzed
restartu i liczy ucięte wiersze dzienników.

## 19. Metryki produktu z jednym źródłem

Pięć metryk z tabeli 3.8 planu, liczonych z plików, które już są: śladu,
ledgera C1, paragonów C6, Bramki Zgód i store'ów uczenia (C2, C3). Konsola i
narzędzie `product_metrics` wołają ten sam moduł
(`agent-env-mcp-server/src/product/metrics.ts`), więc widok nie może pokazać
liczby, której nie ma w plikach. Nie ma drugiego licznika i nie ma nowego pliku
stanu, więc nie ma czego migrować w D2.

### Co liczy każda metryka

| ID | Definicja | Źródło |
| --- | --- | --- |
| `ttfs` | Minuty od pierwszego zapisu w home do pierwszego zadania z `outcome: success`. Nie zależy od okna. | ślad + ledger C1 |
| `autonomy` | Odsetek sukcesów w oknie, których sesja nie ma żadnego żądania zgody. Sukces bez `sessionId` jest liczony osobno jako `unlinked` i nie wchodzi do mianownika. | ledger C1 + zgody |
| `costPerTask` | Mediana sumy kosztów paragonów zadania z `outcome: success` (klucz `taskId`). Paragony bez zadania są policzone w `unlinkedReceipts`. Oszczędność liczona wobec ceny bazowej z paragonu. | paragony C6 |
| `approvalTime` | Mediana minut od żądania zgody do decyzji. Prośby bez decyzji nie wchodzą do mediany. | Bramka Zgód |
| `learningQuality` | Odsetek przyjętych promocji, które podają dowód (`evidence.runIds`). Odsetek odrzuconych refleksji jest w `sources.rejectedShare`, bez progu. | refleksje C2 + promocje C3 |

Każda karta w widoku pokazuje `value`, `state`, `target`, `stretch`,
`samples` i `sources`, a tabela „Skąd liczby pochodzą” pokazuje liczbę rekordów
i uciętych wierszy każdego pliku. Stan `no_data` znaczy „nie ma z czego
policzyć”, a `no_slo` — „pomiar bez progu”. Żaden z nich nie jest sukcesem.

### SLO i progi alertów

Tabela progów jest w kodzie (`PRODUCT_SLO`) i tylko tam. Ten wiersz powtarza ją
w formie, którą `verify:docs` porównuje z kodem, więc zmiana progu bez zmiany
tej tabeli (albo odwrotnie) czerwieni CI.

| Metryka | Kierunek | Cel | Cel 1.0 | Zakres |
| --- | --- | --- | --- | --- |
| `ttfs` | `lower_is_better` | `15` | `5` | `0.7` |
| `autonomy` | `higher_is_better` | `0.5` | `0.8` | `0.7` |
| `costPerTask` | `measure` | `-` | `-` | `none` |
| `approvalTime` | `lower_is_better` | `5` | `5` | `1.0` |
| `learningQuality` | `higher_is_better` | `1` | `1` | `1.0` |

Progi pochodzą z tabeli 3.8: `15` i `5` minut dla TTFS, `50%` i `80%` dla
autonomii, `5` minut dla czasu zatwierdzenia, `100%` promocji z dowodem.
`costPerTask` nie ma progu, bo plan podaje „−20% vs 0.6”, a to wymaga linii
bazowej benchmarku 0.6; widok pokazuje zmierzoną oszczędność wobec ceny
bazowej paragonu i mówi wprost, że progu nie ma.

Reguła alertu jest jedna: przekroczenie celu to `warning`, a przekroczenie o
połowę odległości to `critical` — dla `lower_is_better` powyżej `1,5 × cel`,
dla `higher_is_better` poniżej `0,5 × cel`. Kod alertu jest stabilny:
`SLO_<METRYKA>_<WARNING|CRITICAL>`, np. `SLO_TTFS_CRITICAL`,
`SLO_AUTONOMY_WARNING`, `SLO_APPROVAL_TIME_CRITICAL`,
`SLO_LEARNING_QUALITY_CRITICAL`. Alert nie zmienia żadnego pliku — to odczyt.

### Okna 7 i 30 dni

Jedno wywołanie liczy oba okna. `ttfs` jest jedyną metryką niezależną od okna
(liczy się od instalacji, nie od okresu) i odpowiedź mówi to w
`windowIndependent`. Reszta filtruje rekordy po własnym znaczniku czasu, więc
ten sam home odpowiada inaczej dla 7 i 30 dni.

### Widok i API

- Widok `Metryki produktu` w konsoli (`ProductMetricsView`) ma przełącznik
  `7 dni` / `30 dni`, listę alertów, pięć kart metryk i tabelę źródeł. Działa
  na wszystkich szerokościach: karty idą od jednej kolumny do trzech, a tabele
  przewijają się w poziomie.
- `GET /api/product/metrics` (zakres `traces:read` i `admin`; sesja operatora lub token z `admin`) zwraca ten sam raport; token bez `admin` dostaje 403.
- Narzędzie `product_metrics` (grupa `product`, w profilu `ops` i `full`) ma
  parametr `window: 7 | 30 | "both"`.

Jeśli store'u nie da się przeczytać, narzędzie odmawia kodem
`PRODUCT_METRICS_UNAVAILABLE`, a ledger dostaje wpis `source: "product"`,
`kind: "product_metrics_refused"`, `workPerformed: false`. Nieudany odczyt nie
wygląda jak zmierzona liczba.

### Czego ten moduł nie liczy

Trzy metryki z tabeli 3.8 potrzebują danych, których to środowisko nie ma, i
odpowiedź wymienia je w `deferred`: `escapeRate` (benchmark 3.9),
`retention` (`home_id` w śladach) i `rollbackRate` (historia deployów A6).
Żadna z nich nie jest zastąpiona liczbą zastępczą.

Suita 74 pokrywa całość: pusty home daje `no_data` bez alertów, prawdziwe
rekordy zmieniają wszystkie metryki i podnoszą `SLO_TTFS_CRITICAL` oraz
`SLO_AUTONOMY_CRITICAL`, okno 7 i 30 dni odpowiada inaczej (0 vs 0,3333
autonomii), narzędzie i moduł zwracają te same liczby, a żywa konsola po
restarcie z uciętymi wierszami dzienników pokazuje te same wartości i liczy
`skippedLines`.

Suita 75 pilnuje układu, który sprawdzono w przeglądarce na 375, 768, 1440 i
2560 px w obu oknach: skrót w nagłówku jest ukryty poniżej progu `lg` (przy
375 px jego etykieta rozpychała stronę o 24 px, a przy 768 px ucinała tytuł),
karty metryk mają kroki jedna–dwie–trzy kolumny bez stałej szerokości, a każda
tabela siedzi w `overflow-x-auto`. Bez poprawki 75a pada. Widok nie ma
poziomego przewijania strony na żadnej z tych szerokości.

Panel „Resource Notification Service” stoi w układzie strony pod treścią
widoku, a nie w rogu ekranu: jako `fixed` przykrywał kartę metryk przy
przewijaniu. Suita 75d pilnuje, żeby nie wrócił do `fixed` ani `sticky`.

Tak samo baner „BroadcastChannel State Sync” (`AgentStateSyncBar`) renderuje
się przez portal do slotu pod nagłówkiem, który należy do `App`, więc przesuwa
treść w dół zamiast ją zasłaniać. Suita 75e pilnuje, żeby w tym pliku nie było
elementu `fixed`/`sticky` z przesunięciem narożnym; modal panelu (`fixed
inset-0`) jest dozwolony, bo zamyka się i nie udaje banera. Baner widać po
rozgłoszeniu zmiany w panelu synchronizacji (przycisk „Rozgłoś aktualizację do
wszystkich sesji i kart”). Przy
sprawdzaniu nakładania nie wystarczy `scrollWidth` = `clientWidth`: dla każdej
karty, tabeli i alertu trzeba sprawdzić, co jest pod punktem w jej wnętrzu
(`document.elementFromPoint`) przy górze, środku i dole przewijania. Osiem
kombinacji szerokości i okien dało zero trafień w inny element niż cel.

## 20. Dane demo i jeden format błędu

### Demo jest opt-in

Dotyczy to także bootstrapu przy pierwszym starcie. `src/server/seed.ts` pisze
skille, notatki, zadania, ślady, przekazanie, refleksję, zestaw ewaluacyjny
i krawędzie grafu tylko z `AGENT_ENV_DEMO=1`. Bez flagi świeży `AGENT_ENV_HOME`
zostaje pusty, a Overview pokazuje puste stany z krokiem dalej (brak refleksji,
brak procesów Poligonu, liczniki na zero). Wiersze bootstrapu mają `_seed_`
w identyfikatorze sesji i w autorze; `GET /api/overview` zwraca wtedy
`demo: true`, a ekran rysuje baner „Dane demo — nie Twoja historia pracy".
Chcesz czystego środowiska po zabawie z demo: wskaż nowy katalog w
`AGENT_ENV_HOME`.

Store'y mają przykładowe wiersze z `_seed_` w identyfikatorze (44 wpisy w 10
plikach). Bez flagi nie wychodzą z serwera: `okJson()` usuwa je z każdej
odpowiedzi, a status synchronizacji na świeżym home zwraca
`stateSyncRevision: 0` i pustą listę `recentEvents`. Puste home nie udaje
historii.

Chcesz zobaczyć konsolę na danych demo — ustaw flagę przed startem:

```sh
cd console
AGENT_ENV_DEMO=1 PORT=3000 npm run dev
```

Wtedy każda odpowiedź, która zawiera wiersze demo, ma `demo: true` (także
`GET /api/state-sync/status`). Flaga działa per proces: wyłączenie jej wraca do
prawdziwych danych, a wiersze demo zostają w plikach tylko wtedy, gdy home był
zasiany.

### Język komunikatów narzędzi

Teksty, które czyta agent, są po angielsku i leżą w
`agent-env-mcp-server/src/lib/messages.ts` (walidacja, brak aktywnego projektu,
puste stany). Opisy 338 narzędzi, opisy pól i etykiety metryk też są angielskie.
Teksty interfejsu konsoli (`console/src`) zostają po polsku: to osobna warstwa,
którą przełączy późniejszy wybór języka. Zdanie z ograniczeniem (np.
„Minimum length: 6.”) dokłada generowanie schematu z zod, więc nowe `.min()`
nie wymaga drugiej zmiany. Proza raportów w `store/` (Dojo, rój agentów,
koszty, koordynacja) jest po angielsku od 0.1.25, a wspólne etykiety raportów
(tabele, nagłówki) leżą w `REPORT_TEXT` w tym samym pliku — lista zmian w
`CHANGELOG.md` 0.1.25.

Pilnuje tego sweep 76i w `console/tests/self-improvement.test.ts`: skanuje oba
drzewa serwera (`console/agent-env-mcp-server/src` i `agent-env-mcp-server/src`)
i zgłasza polskie znaki diakrytyczne oraz polskie słowa funkcyjne w każdym
literale, który może trafić do odpowiedzi narzędzia. Wyjątki są dwa i wąskie:
regex-y oraz regiony danych otwarte `// i18n-data:` i zamknięte
`// i18n-data-end` (polskie stopwordy i rdzenie intencji dopasowywane do
wejścia, nigdy nie wysyłane). Próbka kontrolna w teście dowodzi, że sweep nadal
łapie polską prozę także bez znaków diakrytycznych, więc nie da się go rozluźnić
po cichu.

Sprawdzenie na żywej instancji: klient MCP z SDK (`@modelcontextprotocol/client`)
na `/mcp?profile=full` z tokenem `aenv_...`, po zasianiu danych wywołuje
`dojo_export_session_report`, `cost_attribution_report`,
`autonomous_swarm_analytics_report`, `mcp_fleet_overview_report`,
`agent_efficiency_audit_report` i `agent_executive_summary`. Każda odpowiedź
musi być niepusta i bez polskich znaków:

```sh
npx tsx scripts/lang-audit.mts   # skrypt audytu, katalog console/
```

### Pusty stan i brak projektu

Pusty stan to `ok: true`, pusta lista i `next` z jednym krokiem dalej
(`goal_resume_brief`, `test_failures`, `test_rerun_failed`,
`orchestrator_claim_paths`). Brak wymaganego argumentu to `INVALID_ARGUMENTS`
z `hint`, który nazywa pole. Brak projektu w Orkiestratorze to
`NO_ACTIVE_PROJECT` (albo `PROJECT_NOT_FOUND` dla podanego id) z `hint`;
narzędzie z opcjonalnym `projectId` bierze wtedy aktywny projekt.

### Błąd to `{ ok: false, code, message, hint }`

Każde narzędzie zwraca odmowę w jednym kształcie. `code` jest stabilny i
maszynowy, `message` mówi jednym zdaniem, co się stało, a `hint` — co zrobić
dalej (albo `null`). Kody, które były wcześniej (`IRREVERSIBLE_CONSENT_REQUIRED`,
`APPROVAL_REQUIRED`, `budget_exceeded`, `unknown_model`, `PRODUCT_METRICS_UNAVAILABLE`),
zostają bez zmian — zmienia się tylko opakowanie.

```json
{ "ok": false, "code": "budget_exceeded", "message": "budget_exceeded — …", "hint": "…" }
```

Błąd walidacji parametrów to `INVALID_ARGUMENTS`: `message` wymienia pole i
powód (`key: Invalid input: expected string, received number`), a `hint` mówi
`Popraw pola: key.` SDK nie odpowiada już własnym `Input validation error: …` —
strażnik w `console/agent-env-mcp-server/src/runtime.ts` sprawdza schemat sam i zwraca ten sam kształt.

### Pusty stan to nie błąd

`goal_resume_brief`, `test_failures`, `trace_mine` i `orchestrator_claim_paths`
na świeżym home zwracają `ok: true`, pustą listę i jedno pole `next` z krokiem,
który coś doda: `goal_set`, pierwsze zadanie testowe, `trace_record` albo
`orchestrator_project_create`. Pusta lista nie jest awarią i nie potrzebuje
zgody.

### Co pokazuje konsola

Panel „Uruchom narzędzie" (`McpCatalogBridgeView`) czyta ten sam kształt przez
`src/lib/tool-result.ts`: badge z `code`, zdanie `message` i `hint` pod „Co
dalej". Surowy JSON stoi schowany w `<details>`, więc operator nie dostaje
`Input validation error: …` ani `Error: …` jako jedynej odpowiedzi.

Panel synchronizacji (`AgentStateSyncBar`) na pustym home nie rysuje pustej
przestrzeni: pokazuje „Brak zdarzeń synchronizacji", wyjaśnienie i krok
`memory_set`.

Trasy, które wcześniej siały próbki i pokazywały je jako historię, też są
za flagą demo: `/api/memory-fusion/graph`, `/api/inference/latency-monitor`
i `/api/training/sessions`. Bez flagi graf fuzji ma zero zdarzeń, wykres
latencji zero próbek, a trening zero punktów kontrolnych; z flagą odpowiedź ma
`demo: true`. Zrzuty czterech szerokości są w `console/docs/proof-console/`.

Suita 76 pilnuje czterech rzeczy naraz: zapis notatki na świeżym home działa,
`secret_set` nadal jest odmawiany, `_seed_` i `demo` nie wychodzą bez flagi,
paragon dla `claude-sonnet-5-5` i `claude-haiku-5-5` liczy koszt, a odmowa,
pusty stan i błąd walidacji mają trzy opisane wyżej kształty. Każdy blok 76
pada bez swojej poprawki.

## 21. Agent Control Center (0.1.26)

Jedno miejsce, w którym właściciel widzi i kontroluje wszystkie agenty
korzystające z tego serwera MCP. Widok w konsoli: **Agent Control Center**
(pierwsza pozycja po „Asystencie Konfiguracji Agenta").

### Jeden magazyn, trzy rzeczy

`$AGENT_ENV_HOME/agents.json` trzyma rejestr agentów, skrzynkę poleceń i roje.
To jedno źródło prawdy: narzędzia MCP, REST i widok czytają ten sam plik, więc
nie ma drugiego licznika. Plik ma numer wersji. Dokument bez wersji albo ze
starszej wersji jest adoptowany i zapisany raz; dokument z nowszej wersji jest
odrzucany bez zmiany bajtu (`migrateAgentStoreDocument`).

Agent ma stałe `id` (`agt_…`) i pełną historię zmian: kto, kiedy, jakie pole,
wartość przed i po. Nazwa jest unikalna bez względu na wielkość liter.

### Token per agent

`agent_create` od razu wydaje token przez istniejącą ścieżkę `token_create`:
rola `agent`, zakresy (w tym `agents:read` i `agents:command`), profil MCP,
dozwolone grupy i `defaultSessionId` równe `id` agenta. Dzięki temu ślady i runy
agenta trafiają do jego sesji. Sekret jest pokazany raz; w pliku leży tylko
SHA-256, a lista tokenów niesie `agentId`, więc widok „Dostęp i Sekrety” linkuje
do agenta. Rotacja unieważnia stary token i wydaje nowy w jednym kroku.

### Co agent robi

`agent_activity` i `agent_stats` nie liczą nic od zera. Czytają istniejące
źródła: `traces`, `runs`, `outcomes` i ledger kosztów. Zwracają wywołania,
błędy, tokeny, koszt, odsetek sukcesu, medianę czasu odpowiedzi, top 5 narzędzi,
oś czasu z 14 dni, ostatnie zadanie i stan: `idle`, `working`, `waiting`,
`blocked`, `error`. Kafelki floty sumują te same raporty. Raport floty odczytuje każde
źródło raz dla całego zespołu. Identyfikator agenta ma pierwszeństwo
przed nazwą. Dopasowanie nazwy wymaga pełnej zgodności po pominięciu
wielkości liter, więc koszty agenta Alpha QA nie trafiają do raportu Alpha.
Licznik otwartych poleceń obejmuje całą zachowaną kolejkę, również pozycje
spoza widocznej strony.

### Skrzynka poleceń

1. Operator: `agent_command_send` (albo formularz w widoku) — status `queued`.
2. Agent w swojej sesji MCP: `agent_inbox` — polecenie przechodzi w `sent`.
3. Agent: `agent_command_ack` — status `ack`.
4. Agent: `agent_command_result` — `done` albo `failed` z krótkim wynikiem.

Wyłączony agent nie odbiera poleceń; skrzynka mówi to wprost. Polecenie z
`requiresApproval: true` to akcja `agent_privileged_command` w rejestrze akcji
nieodwracalnych.

### Roje

`swarm_create` (nazwa, lead, członkowie, tryb `parallel` / `sequential` /
`lead_decides`, wspólne zadanie), `swarm_run` (rozdziela zadanie na skrzynki
członków), `swarm_status` (tablica „kto co zrobił”). Wynik członka wraca przez
`agent_command_result` i aktualizuje tablicę roju w tym samym zapisie. W trybie
`sequential` pierwsze polecenie dostaje lider. Po wyniku `done` serwer
przekazuje pracę następnemu członkowi w kolejności z rejestracji roju.
Ponowienie wyniku dla tego samego polecenia nie uruchamia kolejnego etapu.
Wynik `failed` zatrzymuje sekwencję. Jeśli następny agent jest wyłączony,
tablica pokazuje nieudany etap i częściowe wykonanie. Stan etapów oczekujących
zostaje na dysku po restarcie. W trybie `lead_decides` lider sam rozdziela pracę.

### Zgody i zakresy

Nowe zakresy: `agents:read`, `agents:write`, `agents:command`.

| Akcja | Wpis w rejestrze | Bramka |
| --- | --- | --- |
| Wyłączenie agenta | `agent_disable` | tak, TTL 15 min |
| Unieważnienie lub rotacja tokenu | `agent_token_revoke` | tak, TTL 15 min |
| Polecenie uprzywilejowane | `agent_privileged_command` | tak, TTL 15 min |

MCP odmawia tekstem `IRREVERSIBLE_CONSENT_REQUIRED:<akcja>` z instrukcją nadania
zgody. REST odpowiada `428` z `action`, `paramsHash`, `reason` i `hint`; widok
pokazuje wtedy panel zgody i przycisk do Bramki Zgód. Zgodę nadaje się jak dla
każdej innej akcji nieodwracalnej (Bramka Zgód albo `--consent grant`).

### REST

| Metoda i ścieżka | Zakres |
| --- | --- |
| `GET /api/agents`, `GET /api/agents/stats`, `GET /api/agents/:id`, `GET /api/agents/:id/commands`, `GET /api/swarms`, `GET /api/swarms/:id` | `agents:read` |
| `POST /api/agents`, `PATCH /api/agents/:id`, `POST /api/agents/:id/disable`, `POST /api/agents/:id/enable`, `POST /api/agents/:id/token/rotate`, `POST /api/agents/:id/token/revoke`, `POST /api/swarms`, `POST /api/swarms/:id/run` | `agents:write` |
| `POST /api/agents/:id/commands`, `POST /api/agent-commands/:id/ack`, `POST /api/agent-commands/:id/result` | `agents:command` |

Token bez `agents:read` dostaje `403`. Token agenta widzi swoją skrzynkę i
swoje statystyki; cudze wpisy w rejestrze wymagają szerszego zakresu.

### Twarde limity agenta (R155)

W formularzu Dojo wybierz agenta w polu „Limit dzienny agenta”, aby
przypisać mu zadanie. Z API administrator może przekazać identyfikator
`accountingAgentId` do `POST /api/runs`. Listę dostępnych identyfikatorów
i nazw zwraca `GET /api/agents?view=run-quotas`. Wybór służy wyłącznie
rozliczeniu zadania. Sesja, właściciel tokenu i uprawnienia pozostają bez zmian.

Magazyn sprawdza limit przed zapisaniem zadania w kolejce. Wpis od razu
zajmuje miejsce w bieżącym dniu UTC, także gdy wykonanie później się nie uda.
Ponowienie z tym samym tokenem, agentem i `idempotencyKey` zwraca poprzedni
wpis, dopóki jest w szczegółowej historii. Po wyczerpaniu limitu nowe zadania
otrzymują HTTP 429 z `AGENT_LIMIT_EXCEEDED` i polem `resetsAt`. Wyłączony
agent powoduje HTTP 403, nieznany identyfikator HTTP 404, a błąd odczytu
wymaganych liczników HTTP 503. Zadania bez jawnego przypisania zachowują
dotychczasowe dopasowanie raportów na podstawie sesji lub nazwy persony.


`maxCostUsd` i `maxTasksPerDay` nie są już tylko etykietą: są egzekwowane przy
każdym `tools/call` tokenu z `agentId` (`/mcp`). Sprawdzenie idzie po
uwierzytelnieniu tokenu, przed trybem read-only, bramką uprawnień i preflight
płatnych narzędzi, więc odmowa nie uruchamia handlera i nie zużywa płatnego
budżetu. Brak limitu (`null`) oznacza zachowanie bez zmian.

- **Dzień UTC:** liczniki obejmują bieżący dzień od 00:00 UTC do następnego
  00:00 UTC (`resetsAt` w odpowiedzi). Nie ma drugiego licznika: koszt bierze się
  z ledgera kosztów (`recordedAt`), zadania z `runs` (`createdAt`/`updatedAt`) i
  te same źródła co `agent_activity`/`agent_stats`. Każdy z obu magazynów
  przechowuje 300 szczegółowych wpisów. Przy ich usuwaniu zapisuje też sumy
  usuniętych kosztów lub zadań z bieżącego dnia UTC według identyfikatora
  i nazwy. Sumy wliczają się do limitów do północy UTC. Aktualizacja nie
  odtwarza wpisów usuniętych przed jej wdrożeniem.
- Jeśli odczyt danych potrzebnych do sprawdzenia limitu zakończy się błędem,
  MCP zwróci `AGENT_USAGE_UNAVAILABLE` przed wykonaniem narzędzia. Sprawdź
  plik `runs.json` dla limitu zadań lub `cost-attribution.json` dla kosztu.
  Po przywróceniu poprawnych danych ponów wywołanie.
- **Próg:** `used >= limit` blokuje następne wywołanie (koszt równy limitowi albo
  liczba zadań równa limitowi). Oba limity ustawione → najpierw zgłaszany jest
  limit kosztu.
- **Koperta błędu (styl R114):** `isError: true`, `structuredContent` i `_meta`
  z `code: "AGENT_LIMIT_EXCEEDED"`, `reason: "cost_limit" | "task_limit"`,
  `retryable: true`, `next_step` (zwiększ limit w Agent Control Center albo
  poczekaj do `resetsAt` 00:00 UTC), `agentLimit: { kind, limit, used, day,
  resetsAt }`. Kwoty dotyczą wyłącznie agenta wywołującego; nie ma tam kwot
  innych agentów ani surowego tokenu.
- **Wyjątki:** `agent_inbox`, `agent_command_ack` i `agent_command_result`
  zostają otwarte, żeby ograniczony agent mógł odebrać polecenie i zamknąć
  wynik. Operator (token bez `agentId`) nie jest blokowany.
- **API, konsola i audyt:** `GET /api/agents`, `GET /api/agents/stats`,
  `GET /api/agents/:id`, `agent_get`, `agent_activity`, `agent_stats`,
  `agent_create`, `agent_update` i `POST/PATCH /api/agents` zwracają
  `limitStatus` (oraz `todayCostUsd`/`todayTasks` w statystykach). Widok Agent
  Control Center pokazuje w szczegółach agenta stan limitu i dzienne użycie w
  sześciu językach. Każda odmowa zapisuje trace z `error:
  "AGENT_LIMIT_EXCEEDED"` i `meta.agentLimit` (wynik `denied`, `agentId`, `tool`,
  `reason`, `limit`, `used`, `day`, `resetsAt`) oraz linię logu; konsola wysyła
  SSE `agents_updated` z `action: "limit_exceeded"`.
- **Kod:** `console/agent-env-mcp-server/src/store/agent-control.ts`
  (`agentLimitState`, `utcDayWindow`, `collectAgentActivity`),
  `console/agent-env-mcp-server/src/runtime.ts` (middleware `tools/call`),
  `console/agent-env-mcp-server/src/lib/authorization-denial.ts` (kod koperty),
  `console/server.ts` (przekazanie `agentId` z tokenu), `console/src/views/
  AgentControlCenterView.tsx`.

### Kwarantanna uszkodzonych plików stanu (R155, L1; R163 wszystkie magazyny)

Uszkodzony cało-plikowy magazyn JSON (`policies.json`, `approvals.json`,
`budgets.json`, `workflows.json`, `goals.json`, `events.json` i pozostałe z listy
w `console/docs/state.md`) nie jest już po cichu czytany jako pusty ani
nadpisywany domyślnym stanem. R155 objął `tokens.json`, `agents.json`,
`sources.json`, `sandboxes.json`, `dojo-schedules.json` i `runs.json`; R163
rozszerzył tę samą ścieżkę (`readJsonStateFile` z walidatorem kształtu) na
wszystkie cało-plikowe magazyny `store/`. Przy pierwszym błędzie parsowania lub
złym kształcie plik jest kopiowany obok oryginału jako
`<nazwa>.corrupt-<timestamp>` (tryb `0600`), wpis trafia do wspólnego rejestru
kwarantanny i do logu
(`[agent-env-mcp] corrupt state file quarantined: store=... file=... copy=...`)
bez treści pliku, tokenów ani sekretów.

- Odczyt/zapis uszkodzonego magazynu zwraca czytelny błąd z nazwą kopii
  (`State file "..." is corrupt (...)`); `verify` tokenu zwraca `null`, więc żaden
  token nie przejdzie, a plik zostaje nietknięty. `init()` po kopii kończy się
  bez wyjątku, żeby jeden plik nie blokował startu konsoli; `policies.json`,
  `approvals.json`, `budgets.json` i `workflows.json` nie dostają domyślnych
  danych nad uszkodzonym plikiem.
- Magazyny per-record (`memory`, `handovers`, `snapshots`, `artifacts`,
  `outcomes`) zachowują dotychczasowe przenoszenie do `.quarantine/<store>/`
  i wspólny rejestr (R155/R163 bez zmiany zachowania).
- Brakujący plik zachowuje dzisiejsze zachowanie (pierwszy start).
- `env_overview` pokazuje wpisy w istniejącym podsumowaniu `corrupt`, a
  `state export` pomija `.quarantine/` i wszystkie kopie `*.corrupt-*`.
- Naprawa: popraw JSON w kopii, przenieś ją z powrotem na oryginalną ścieżkę
  (albo `state import --force` z archiwum, albo `state restore <backupDir|archiveFile>`
  z kopii `state-backup-*` lub archiwum eksportu), potem zrestartuj konsolę.
  Szczegóły i lista magazynów: `console/docs/state.md`.
- `state restore` (R161) działa pod tą samą blokadą `state` i przez ukryty
  staging: najpierw weryfikuje źródło (sumy i schematy archiwum albo JSON-e
  katalogu kopii), zapisuje `state-backup-<czas>/` z bieżącego stanu, podmienia
  pliki przez `rename` z rollbackiem. Kwarantanna R155 (`.quarantine/`,
  `*.corrupt-*`) zostaje w home i nie jest podmieniana ani usuwana; katalogi z
  `excludedDirs` (`artifacts`, `snapshots`, `sandbox`, `databases`, `apps`,
  `browser`, `sources-cache`, `test-runs`, `.locks`, `.quarantine`, backupy i
  staging) nie są brane z kopii ani usuwane; `events/` jest przywracany jak
  każdy plik stanu. `--dry-run` pokazuje listę plików do przywrócenia i
  usunięcia bez zapisu; po sukcesie CLI pisze na stderr `State restored from`.
  Błąd źródła (brak ścieżki, zły JSON, nowszy schemat, pusty katalog kopii) nic
  nie zmienia i kończy się kodem 1.
- Backup z manifestem i retencja (R165): `state import --force` i `state
  restore` zapisują kopię najpierw w `state-backup-<czas>.tmp-*`, tworzą
  `backup-manifest.json` (ścieżki względne, rozmiary, SHA-256, wersje
  schematu, czas, źródło, suma manifestu), weryfikują kopię względem źródła i
  manifestu, a potem atomowo zmieniają nazwę na `state-backup-<czas>/`. Błąd
  kopiowania usuwa katalog tymczasowy, więc nie zostaje częściowy backup.
  `state restore` katalogu z manifestem sprawdza sumę manifestu i wszystkie
  pliki (rozmiar, SHA-256, wersja schematu, brak brakujących lub
  nadmiarowych plików) przed stagingiem; uszkodzony manifest lub niezgodna
  suma kończą się błędem i nic nie zmieniają. Starszy backup bez manifestu
  nadal działa, ale wynik ma `warnings` i CLI wypisuje ostrzeżenie na stderr.
  Po udanym imporcie/restore zostaje 5 najnowszych backupów (albo
  `--keep-backups N`, N >= 1); starsze są usuwane tylko wtedy. Nieudany
  import/restore i `--dry-run` nie usuwają backupów, a źródło bieżącego
  restore nigdy nie jest usuwane. `state export` i backup nadal pomijają
  `state-backup-*` przez `excludedDirs`.
- Zapis plików jest atomowy (`writeFileAtomic`); kwarantanna nie zmienia
  formatu plików ani wersji schematu.

### Sprawdzenie

1. `npm test` — suity 77-80: magazyn i migracja, narzędzia MCP z bramką zgód,
   REST, widok (układ, aria, angielskie teksty, wersja, dokumentacja).
2. Na żywej instancji: `agent_create`, `agent_stats`, `agent_command_send`,
   `agent_inbox`, `agent_command_result`, `swarm_create`, `swarm_run`,
   `swarm_status`. Wszystkie odpowiedzi po angielsku, liczby z prawdziwych źródeł.
3. W konsoli: cztery szerokości (375 / 768 / 1440 / 2560 px), brak poziomego
   przewijania strony, tabele przewijają się w swoich ramkach.
4. R155/R163: `tests/state.test.ts` (uszkodzone `tokens.json`/`agents.json` oraz
   `policies.json`, `approvals.json`, `budgets.json`, `workflows.json` → kopia
   `.corrupt-*` 0600, wpis w rejestrze, błąd odczytu/zapisu, brak nadpisania,
   eksport bez kopii), `tests/execution-security.test.ts` (R155 limity agenta;
   R163 kwarantanna czterech magazynów i eksport bez kopii),
   `tests/agent-control-suite.ts` (stan limitu, próg `used >= limit`, reset
   00:00 UTC, dzienne źródła), R165: `tests/state.test.ts` (manifest zgodny z
   plikami, nieudany backup bez katalogu tymczasowego, zły checksum manifestu i
   zmieniony plik odrzucone, stary backup z ostrzeżeniem, retencja N najnowszych,
   brak retencji po błędzie i w `--dry-run`, źródło restore chronione) oraz
   `agent-env-mcp-server/scripts/state-cli.test.mjs` (`--keep-backups N` i zła
   wartość, uszkodzony manifest, ostrzeżenie dla backupu bez manifestu).

Dowód z 0.1.26 leży w `console/docs/proof-agent-control/`:
`agent-control-375.png`, `agent-control-768.png`, `agent-control-1440.png`,
`agent-control-2560.png` oraz `mcp-proof.json` (odpowiedzi prawdziwego klienta
MCP: dwa agenty, dwa tokeny, skrzynka, rój i `agent_stats`). Na wszystkich
czterech szerokościach `document.documentElement.scrollWidth` równa się
`clientWidth`; obie tabele są w `overflow-x-auto`.

## 22. Store record quarantine (0.1.27)

A broken record must not vanish in silence. Every store that reads one file per
record checks each file. A file with invalid JSON, a record that does not match
the schema, or a version this release cannot read is **moved**, not skipped.

### What happens

- The first read of the store moves the file to
  `<home>/.quarantine/<store>/<name>.<timestamp>.json`. The artifact index and
  the outcome ledger use the same folder; a damaged outcome line goes to
  `<home>/.quarantine/outcomes/outcomes.bad.<timestamp>.jsonl`, and the readable
  lines stay in the ledger in their original order.
- The original path is free after the move, so the next write starts on a clean
  file. Data is never overwritten.
- The server reads every per-record store once at startup and writes one line to
  the log:
  `[agent-env-mcp] record quarantine: 1 unreadable record(s) moved to <dir> (<keys>)`.
- A stored version higher than this release supports is still refused for the
  whole home by the schema check (`SchemaTooNewError`); quarantine handles a
  record that is damaged or malformed, not a home from a newer release.

### What a tool reply shows

`memory_list`, `memory_search` and `env_overview` add:

```json
"corrupt": {
  "count": 1,
  "keys": ["queue/beta"],
  "firstSeenAt": "2026-12-12T23:58:04.120Z",
  "quarantineDir": "/home/agent/.quarantine/memory",
  "recover": "Open /home/agent/.quarantine/memory, fix the JSON, then move the file back ...",
  "byStore": { "memory": 1 }
}
```

`count: 2` with `corrupt.count: 1` means three notes exist: two are readable and
one is in quarantine. `memory_get` on that key returns an error that names the
folder instead of "not found".

### Recover a record

1. `memory_list` and read `corrupt.keys` and `corrupt.quarantineDir`.
2. Open the quarantined file. Fix the JSON or copy the fields into a new note.
3. Either write the note again with `memory_set` (the tool creates a clean file),
   or move the file back to its original path from `corrupt.recover`.
4. Call `memory_list` again. `corrupt.count` drops only when the quarantine
   folder is empty and the store was read again in a fresh process.

`env_overview` is the home status: `counts` are the readable records and
`corrupt` is the quarantine summary for the whole home.

### Tests

Suite 76b covers: three notes, one cut in half, restart → `count: 2`,
`corrupt.count: 1` with the key and the quarantine file; `memory_get` names the
quarantine; `memory_set` next to a bad record works; a healthy home reports
`corrupt.count: 0`; a broken handover and a broken outcome line follow the same
path.

### Live proof (0.1.27)

`console/scripts/store-quarantine-audit.mts` drives a real MCP client against a
running console in two phases. Phase `seed` writes three notes. The runner then
cuts one file in half and restarts the server. Phase `verify` reads the same
home. The 0.1.27 run passed all ten checks: `memory_list` count 2,
`corrupt.count` 1 with key `quarantine/beta`, the quarantine folder, the recover
text, `memory_get` naming the quarantine, a working `memory_set` next to the bad
record, `env_overview` with the same count, the file in quarantine and the
original path free. The startup log line was:

```
[agent-env-mcp] record quarantine: 1 unreadable record(s) moved to /tmp/acc-quarantine/.quarantine/memory (quarantine/beta)
```

The full reply is in `console/docs/proof-store-quarantine/mcp-proof.json`.

## 23. The documentation contract (0.1.28)

`npm run verify:docs` (run from `agent-env-mcp-server/`) reads every tracked
Markdown file, not only the packaged README and its `docs/`. It is the contract
between the documents and the code.

### What it checks

- **Cited file paths.** A path in backticks that names a file with a folder and a
  known extension must exist, resolved against the repository root, the file's
  own folder, `agent-env-mcp-server/`, `console/`, `console/src/` or `docs/`. A
  URL, a build output (`dist/`, `node_modules/`), a hidden user path and a
  placeholder are skipped. The failure names the document, the line and the
  path.
- **Links and anchors.** Every relative link and every link to this repository's
  own files must resolve. `docs/a.md#section` must name an existing heading.
- **Counts.** A stated number of tools or groups must match the packaged server
  (88 tools in 22 groups) or the console (357 in 46). A stated number of suites
  must match the suite name (80), a stated number of profiles must match
  `MCP_CLIENT_PROFILES`, and a sentence that calls a version current must match
  `console/package.json`. The two changelog files are history and keep the
  numbers of their release.
- **Changelog.** `console/CHANGELOG.md` lists every release from 0.1.0 up,
  newest first, each exactly once, each with an ISO date.
- **Suite catalogue.** `console/docs/suite-catalog.md` has a row for every suite
  from 60 up that either test file announces with `// <n>.`.
- **Group catalogue.** The table in `console/README.md` names every tool group
  the console registers.

### Exceptions

The script keeps a short list, each entry with its reason: two Wrangler sources
quoted in `docs/pages.md`, one AI SDK path in `docs/assist.md`, a sample output
path in `docs/tools.md`, and the two changelog files for the cited-path rule.
Add an entry only when the text deliberately quotes something this repository
does not own.

### When it fails

Read the `file:line:` prefix. Fix the document, not the check: a missing path
is either a wrong path or a deleted file, and a wrong count is a number that
drifted. Then run `npm run verify:docs` again. A new suite adds a row to the
suite catalogue; a new tool group adds a row to the console catalogue table.

### Tests

Suite 76c holds one red test per failure kind on a temporary folder: a missing
cited file, a wrong count, a suite with no catalogue row, a dead anchor. The
same fixture with all four correct passes every check.

### Live proof (0.1.28)

A fresh instance on a temporary home answered `/api/health`, `env_overview`,
`memory_set` and `memory_list` through a real MCP client, and `verify:docs`
exited 0 on the same tree. The run is in `console/docs/proof-docs-contract/`:
`mcp-proof.json` (five checks) and `verify-docs.txt` (the checker output).

## 24. Distribution: tarball, image, action (0.1.29)

The product ships in three shapes, and each shape is checked by a machine:

- **npm tarball** from `agent-env-mcp-server/`: `npm ci && npm run build && npm pack`.
  `prepack` rebuilds `dist/` (JavaScript, maps and `.d.ts` types), `files` limits
  the archive to `dist/`, `docs/`, README, CHANGELOG, LICENSE and
  `mcp.example.json`. The upload is 263 files and 534 kB packed, 2.2 MB
  unpacked; no `node_modules`, `proof/`, `.agent-env` or `.env` is inside.
  `npm publish --dry-run` passes without a token. A global install from the
  archive answers `--version` (agent-env 0.2.0) and a real MCP `initialize` +
  `tools/list` probe (88 tools), run with
  `node scripts/probe-mcp.mjs agent-env-mcp`.
- **Container image** from the root `Dockerfile`: build stage on `node:22-alpine`,
  runtime stage with production dependencies only, `node` user, `/data` volume
  for `AGENT_ENV_HOME`, dashboard on `0.0.0.0:4319`, healthcheck on
  `GET /api/health`. `hadolint Dockerfile` is clean. This workspace has no Docker
  daemon and no root, so nothing was built here: the build, the run, the health
  call and the MCP probe run in the `Container image` job on GitHub's Ubuntu
  runner. The image is 68,905,242 bytes (65.7 MiB); the job log shows
  `MCP PROBE OK agent-env 0.2.0`, with 88 tools. The first push to
  `main` pushed `ghcr.io/lukaszzatos/mcp-aio` tagged with the commit SHA and
  `latest` using `GITHUB_TOKEN`.
- **Composite action** at `.github/actions/agent-env/action.yml`: installs the
  server (npm version or local tarball), starts the dashboard with `token`,
  waits for `/api/health`, exports `AGENT_ENV_HOME`, `AGENT_ENV_UI_TOKEN`,
  `AGENT_ENV_UI_HOST` and `AGENT_ENV_UI_PORT`, and runs the MCP handshake.
  The `Composite action` job uses it from the packed tarball, so the example and
  the proof are the same path.

The workflow is `.github/workflows/distribution.yml`, with three jobs:
`npm tarball`, `Composite action` and `Container image`. The first two run on
every push and pull request; the image job runs only on `main`, because it
pushes to a registry and should never publish from a pull request.

Full description: `docs/distribution.md`. What only the owner can do is listed
there too: the npm release, the official MCP registry entry, ghcr visibility and
the macOS/Windows runners.

### Live proof (0.1.29)

A fresh console on a temporary `AGENT_ENV_HOME` answered `/api/health`, then
`env_overview`, `memory_set` and `memory_list` through a real MCP client after a
restart. The files are in `console/docs/proof-distribution/`: `live.json` (the
five checks and the restart), `npm-package.txt` (pack, install and probe output),
`docker-lint.txt` (hadolint on the Dockerfile) and `verify-docs.txt` (the
documentation contract on the same tree).

## 25. Themes (0.1.31)

Eight themes share one token set. `phosphor` is the default and keeps the exact
colours the console had; paper, graphite, sand, nord, contrast, solarized and
pastel are added next to it. Open `Motyw` at the bottom of the sidebar, pick a
card in Ustawienia, and the whole console changes: every route, the login screen
and the error screens. The choice is saved in `localStorage` (`theme.name`) and
`public/theme-boot.js` applies it before the first paint, so no screen flashes
the default palette.

A theme is only colour: `--bg`, `--surface`, `--surface-2`, `--border`,
`--border-strong`, `--text`, `--muted`, `--accent`, `--accent-2`, `--success`,
`--warn`, `--error`, `--code`. Views use semantic classes (`bg-surface`,
`text-ink`, `border-line`, ...) and the six chart series read `--chart-1..6`, so
no view names a palette shade and none carries a `dark:` variant.

Two suites protect this. Suite 81 reads the CSS, checks that every theme
defines every token and fails below 4.5:1 (3:1 for the accent on a surface); the
table in `docs/themes.md` lists the measured ratios. Suite 82 is the colour
guard: it reads every `.ts`/`.tsx` line under `console/src` and fails on a
`dark:` variant, a Tailwind palette shade (`bg-white`, `text-slate-500`,
`border-zinc-400`), an arbitrary class (`bg-[#111827]`) or a hard-coded chart
colour (a hex literal or `rgb(...)`/`hsl(...)`). The message gives `file:line`,
the rule and the line. Three deliberately bad fixtures must fail before the
real tree is scanned, so the guard cannot pass by accident.

When suite 82 is red: read the reported line, replace the colour with the
semantic class or `var(--chart-N)`, and run `npm test` again. The only exception
is the preview swatch list in `src/lib/theme.ts`; exceptions live in
`THEME_GUARD_EXCEPTIONS` with a path, a line marker, a rule and a reason. Do not
widen the regex or silence the rule.

Full guide: `docs/themes.md` — the token list, the contrast figures and the four
steps that add a theme.

### Live proof (0.1.30)

The console ran on a fresh `AGENT_ENV_HOME`, restarted once, and every theme was
selected in Ustawienia in turn. For each theme the run recorded the axe result
on Przegląd (0 violations) and the page width on Przegląd, Przestrzeń i Zadania
and Mapa Ciepła D3 at 1440 px (no horizontal scroll); pastel was also checked at
375 px with no horizontal scroll. Screenshots for every theme and route are in
`console/docs/proof-themes/`, and `theme-cycle.json` holds the measured result.

## 26. Languages (0.1.44, niemiecki od 0.1.49, hiszpański od 0.1.62)

Konsola mówi po polsku domyślnie, po angielsku, po niemiecku (od 0.1.49) i po
hiszpańsku (od 0.1.62, forma grzecznościowa „usted”) z `Settings → Language`
(także jednym kliknięciem pod przyciskiem motywu, a na ekranie logowania cztery
przyciski PL/EN/DE/ES).
The choice is saved under `console.lang` next to `theme.name`; `theme-boot.js`
sets `<html lang>`, the tab title and the description before the first paint, and
a switch reloads the page, because `__t()` reads the language while the modules
load. `?lang=de` or `?lang=es` opens a link in that language without changing the
saved choice, and `view`, `q` and `tab` survive the switch.

Every word comes from `src/lib/locales/pl.ts`, `en.ts`, `de.ts` and `es.ts` through
`__t('key', { slots })`. Plurals use `Intl.PluralRules` (`plural('toasts.paused', n)`),
and numbers, dates and relative times use `Intl` with `pl-PL`, `en-GB`, `de-DE`
or `es-ES`. A sentence is never built by joining pieces.

Data follows the same rule. `src/lib/api.ts` sends `Accept-Language`, and
`sendRedactedJson` in `server.ts` runs every response body through `localizeSeed`
(`agent-env-mcp-server/src/lib/seed-lang.ts` holds the English of each seeded
string), so a demo record is English on every route when the console is English.
Server messages and demo reports are written in English in the code.

Suite 83 is the guard. It fails when a key is missing on either side, when the
`{slots}` of a key differ between the catalogs, when an English value still has a
Polish letter, when German or Spanish repeats an English value without an
allowlist entry, when a catalog entry is unused, when a component asks for a key
that does not exist, or when a file carries more Polish than
`docs/i18n-backlog.json` recorded. `npx tsx scripts/lang-audit.mts --source`
prints the same numbers without a server:

```
I18N keys pl=6027 en=6027 missing_en=0 missing_pl=0
I18N source files=100 with_polish=1 polish_letters=14 backlog=14 grew=0
```

Every screen is migrated, so `docs/i18n-backlog.json` holds one row: the 14
Polish letters in `src/server/trace-prompt-optimizer.ts`, which are words the
optimiser matches inside an operator's own prompt. A new Polish string trips the
suite; move it to the catalog instead of raising the number.

Widths are measured in real Chromium, not guessed: the `Console widths` CI job runs

```
cd console && npm run build && npx tsx scripts/i18n-widths.mts
```

which walks all 38 routes at 375, 768, 1440 and 2560 pixels in `en`, `pl`, `de`
and `es`, writes `docs/proof-i18n/widths.md` and one screenshot per case under
`docs/proof-i18n/shots/`, and fails on any horizontal overflow over 0 px or on a
single Polish letter or word on a route in English. There is no budget and no
exception. Last measured run: 608 cases, 0 overflow, 0 Polish words and 0 Polish
letters in English, 38 of 38 routes clean.

### Jak dodać kolejny język — krok po kroku, na przykładzie `es`

Niemiecki (0.1.49) i hiszpański (0.1.62) powstały dokładnie tą drogą. Hiszpański
jest kompletnym, scalonym przykładem w repozytorium; następne języki idą w tej
samej kolejności i w tej samej liście kroków: **es → fr → uk**. Dla nowego kodu
(na przykład `fr`) powtórz kroki 1–8, zamieniając `es` na `fr`.

1. **Typ języka.** `src/lib/i18n.ts`: `export type Lang = 'pl' | 'en' | 'de' | 'es'`
(dla `fr`: dopisz `'fr'`), dopisz `{ id: 'es' }` do `LANGS`, `es` do `CATALOGS`
i `es: 'es-ES'` do mapy `localeId`. `t()` spada katalogiem: wybrany język → `en`
→ `pl` → klucz, więc niepełny katalog nigdy nie pokaże pustego ekranu.
2. **Wczesny język w `theme-boot.js`.** Dopisz kod do rozpoznawania `console.lang`,
tablic `titles` i `descriptions`, żeby `<html lang>`, tytuł i opis były we
właściwym języku przed pierwszym malowaniem.
3. **Serwer.** `src/server/i18n-server.ts`: `ServerLang`, tabela `TABLES`,
rozpoznawanie `Accept-Language`, locale w `serverNumber`. `agent-env-mcp-server/src/lib/seed-lang.ts`:
dopisz kod do `SeedLang` i zdecyduj, czy demo-rekordy idą z angielskiego
(tak jak `de` i `es`) czy dostają własne tłumaczenie.
4. **Katalog.** `scripts/i18n-build.mts` czyta `scripts/i18n-de/` i `scripts/i18n-es/`
i pisze `src/lib/locales/de.ts` oraz `es.ts` jako `Record<keyof typeof pl, string>`.
Dla nowego języka dodaj jego gałąź w skrypcie i nowy katalog z jego kodem.
Skrypt odrzuca brak klucza, nadmiarowy klucz, przesunięty slot `{n}`, pustą
wartość i duplikat, a `.few`/`.many` (polskie) uzupełnia z `.other`.
5. **Tłumaczenie partiami.** Pliki `scripts/i18n-<kod>/part-NN.json` (dla `es`:
`part-01` … `part-18`, 6 025 kluczy) w kolejności katalogu. Sprawdzaj pokrycie
skryptem `scripts/i18n-es-parts.mts` (albo jego kopią dla nowego języka) oraz
`npx tsx scripts/i18n-build.mts`.
6. **Terminy, które zostają po angielsku.** Skrypt wymaga listy dozwolonych
kluczy: `scripts/i18n-de-allow-english.json`, `scripts/i18n-es-allow-english.json`.
Każdy wpis ma uzasadnienie w `docs/proof-i18n/<kod>/english-terms.md`; bez tego
build pada. Dla nowego języka skopiuj `scripts/i18n-es-audit-allow-english.json`.
7. **Dowody i bramki.** `npx tsx scripts/i18n-es-audit.mts` otwiera 38 tras w `es`
i pisze tabelę per trasa (0 EN, 0 PL, 0 DE, 0 overflow);
`npx tsx scripts/i18n-widths.mts` mierzy 38 tras × 4 szerokości × wszystkie języki;
`AXE_THEME=all npx tsx scripts/axe-scan.mts` i `AXE_LANG=es AXE_THEME=all npx tsx scripts/axe-scan.mts`
muszą dać 0 naruszeń; `npx tsc --noEmit`, `npm test` (87/87),
`npm run verify:docs` w `agent-env-mcp-server/`.
8. **Wersja i dokumentacja.** Podbij `package.json` i `package-lock.json`,
dopisz `CHANGELOG.md`, zaktualizuj ten runbook i katalog dowodów
(`docs/proof-i18n/es/` jest wzorem), w tym `docs/proof-ui/axe-report-<kod>.md`.

Kolejność ma znaczenie: typ i `LANGS` przed katalogiem (inaczej `tsc` nie zna
klucza), katalog przed audytem (inaczej trasa pokaże angielski fallback), a
audyt przed commitem.

### Hiszpański (0.1.62) — stan po scaleniu

- `scripts/i18n-es/part-01.json` … `part-18.json` (6 025 kluczy) + dwa klucze
  interfejsu (`language.es`, `settings.languageEsNote`) − usunięty klucz
  `role-4fsdg9` (nazwa atrybutu DOM, którą hiszpański tłumaczył na `rol`, przez
  co axe zgłaszał `aria-allowed-attr` na `memory-fusion`) = **6 026**
  kluczy w każdym z czterech katalogów PL/EN/DE/ES; `npx tsx scripts/i18n-build.mts`
  wypisuje `es 6026/6026, 0 gaps`. Oba widoki (MemoryFusionView,
  AgentDependencyGraph) zapisują teraz `.attr('role', 'button')` wprost.
  Drugi błąd, który pokazał dopiero skan `es` w siedmiu motywach innych niż
  `phosphor`: `scrollable-region-focusable` na trasie `training`. Dłuższa
  hiszpańska tabela zaczęła się przewijać w kontenerze bez fokusowalnego węzła,
  więc opakowanie w `TrainingSessionsView` ma teraz `tabIndex={0}`, tak jak
  pozostałe przewijane tabele. Reguły i progi axe pozostały bez zmian.
- Allowlisty: `scripts/i18n-es-allow-english.json` — 37 kluczy identycznych z EN
  (nazwy języków i motywów, terminy techniczne, literały), uzasadnienie w
  `docs/proof-i18n/es/english-terms.md`; `scripts/i18n-de-allow-english.json`
  ma 75 kluczy (doszedł `language.es`, zniknął `role-4fsdg9`).
- Dowody: `docs/proof-i18n/es/audit.md` (38 tras: 0 EN, 0 PL, 0 DE, 0 overflow),
  `docs/proof-i18n/es/README.md`, `docs/proof-i18n/es/shots/` oraz
  `docs/proof-ui/axe-report-es.md` (38 tras × 8 motywów, 0 naruszeń).

The Git view works on `src/server/demo-git.ts`, a fixed English demo repository
inside the agent home. It never renders a diff of the product checkout.

The first screen stays small: `src/App.tsx` lazy-loads 37 of the 38 views,
`vite.config.ts` splits the vendor chunks, and `server.ts` gzips the built text
assets. Lighthouse on the production build (desktop preset) reads performance
100, accessibility 100, best practices 100, SEO 100, first contentful paint 0.7 s
and total blocking time 0 ms.

Delivery state, measured on `ca5d57d`: CI run 49153557688 has 11 of 11 jobs
green (`Console widths` and `Real Chromium` included, the width job logs
`Width proof passed: no overflow, no new Polish in English.`), Lighthouse run
49153557610 passes with the budget unchanged (home page 97/100/100/100, 404 page
99/100/100/100), and the gate on the product tree reads 304 cases with 0
overflow and 0 Polish words and 0 letters on 38 of 38 routes in English.

UI density and accessibility: `docs/proof-ui/README.md` holds the type scale,
the before/after density numbers and the axe result per rule and per route. Re-run
it with `cd console && npx tsx scripts/ui-density.mts` (add `--before` for the old
type tokens on the same build) and `npx tsx scripts/axe-scan.mts` for the full
accessibility scan. Since 0.1.46 axe reports zero violations on all 38 routes.

### Keyboard and axe status (R381)

- **Keyboard:** modal dialogs opened through `console/src/components/SettingsModal.tsx`,
  `CommandPalette.tsx` and the shared `useModalFocus` hook keep focus inside on
  `Tab`/`Shift+Tab`, close on `Escape` and return focus to the opener. The hook is
  used by the skill builder, cost estimator, MCP JSON-RPC telemetry drawer, session
  and fleet audit export modals, technical evidence modal, agent state sync drawer
  and the Consents, Deliveries and Feedback decision dialogs. Every `<table>` row
  set is installed by `installTableKeyboard()` in `App.tsx`: one roving `Tab` stop
  per row set, `ArrowUp`/`ArrowDown`/`Home`/`End` move between rows, and
  `Enter`/`Space` on a focused row activate its first action control; buttons and
  links inside rows keep their native `Tab`/`Enter`/`Space` behavior.
- **ListState:** 47 of 51 views use `ListState`. The four intentional local-section
  views (`ConsentsView`, `DeliveriesView`, `DiscoveryView`, `FeedbackView`) keep
  documented `ListState exception:` comments and their local `role="status"` /
  `role="alert"` sections with retry actions; the guard in
  `tests/console-views.test.ts` stays in place and checks the reason comments.
- **Axe:** `npx tsx scripts/r381-a11y-check.mts` scans 21 routes (the four touched
  views plus the earlier proof views) in all eight themes with the console open and
  records zero axe violations in every theme. Per-theme JSON, `audit.json` and
  screenshots are in `docs/proof/r381-shots/`. Every link has visible text or an
  `aria-label`; external links carry the localized "opens in a new tab" phrase;
  link audits pass in six languages.
- **Widths:** `npx tsx scripts/i18n-widths.mts` runs 50 routes at 375, 768, 1024
  and 1440 px in six languages; the R381 run reports zero overflow measurements
  and zero layout findings. The R381 proof is `docs/proof/r381-console-access.md`.

Full guide: `docs/i18n.md`.

## 27. Accessibility scan and release deploy (0.1.46)

### Skan axe na 38 trasach i 8 motywach

```sh
cd console
npm run build
AXE_THEME=all npx tsx scripts/axe-scan.mts
```

Jedno polecenie przechodzi 38 tras w każdej z 8 palet. Bez `AXE_THEME` skan
czyta tylko `phosphor`, a `AXE_THEME=nord` (dowolna nazwa motywu) tylko tę jedną
paletę. Reguły nie są filtrowane, trasy nie są pomijane.

Co zostaje w `docs/proof-ui/`:

| Plik | Co zawiera |
| --- | --- |
| `axe-report.md` | przebieg: liczba tras, węzłów i reguł oraz tabela motywów |
| `axe-per-route.md` | przed/po per reguła, per paleta i per trasa (38 wierszy) |
| `axe.json`, `axe-<motyw>.json` | surowe węzły 0.1.46 (0 przy zdanym skanie) |
| `axe-baseline-0.1.45.json` | węzły 0.1.45 zmierzone tym samym skryptem |

Bramka jest zdana, gdy ostatnia linia brzmi `0 violations`, a `axe-per-route.md`
ma w kolumnie `0.1.46` same zera. Skan nie daje zielonego/fałszywego wyniku:
każdy węzeł jest wypisany z selektorem i powodem.

Skan nie wymaga sieci ani sekretów. Wymaga buildu (`npm run build`) i przeglądarki
Chromium w `node_modules`.

### Deploy strony na żywej instancji

Deploy jest **ręczny**. Workflow `CI` buduje i testuje, `Distribution` publikuje
tarball, obraz i akcję, ale strony nie wdraża — `main` nie jest połączony z
Cloudflare Workers Builds, więc nowy commit nie zmienia `https://your-server.example/`
sam z siebie.

Sekrety (Settings → Project settings → Secrets, nigdy do pliku czy commita):

| Sekret | Uprawnienie |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Workers Scripts: Edit |
| `CLOUDFLARE_ACCOUNT_ID` | identyfikator konta, bez uprawnień |

Przebieg:

```sh
cd console
npm run build                     # dist/client + dist/retro_terminal
export CLOUDFLARE_API_TOKEN=...   # z sekretów, nie z pliku
export CLOUDFLARE_ACCOUNT_ID=...
npx wrangler whoami               # musi wypisać konto, nie "not authenticated"
npx wrangler deploy --config ../wrangler.jsonc
```

### Jak sprawdzić, że poprawki są na żywo

1. Odczytaj hash arkusza stylów z serwera i porównaj z lokalnym buildem:

   ```sh
   curl -s https://your-server.example/ | grep -o 'assets/index-[^"]*\.css'
   ls console/dist/assets/index-*.css
   ```

   Hash musi być ten sam. Stara wersja to inny plik, np. `index-ISlxakmj.css`.

2. Sprawdź, że w arkuszu jest nowa reguła płytki (0.1.46):

   ```sh
   curl -s https://your-server.example/assets/<hash>.css \
     | grep -c 'color-mix(in srgb, var(--success) 10%, var(--bg-deep))'
   ```

   Wynik `1` znaczy, że bundle zawiera poprawki kolorów.

3. Otwórz konsolę, przełącz motyw (`THEME`) i sprawdź, że etykiety pól i chipy
   statusów są czytelne. Pełny dowód to ten sam skan na wdrożonym buildzie:
   `AXE_THEME=all npx tsx scripts/axe-scan.mts` na `dist/` z tej wersji.

Bez `CLOUDFLARE_API_TOKEN` deploy się nie wykona: `npx wrangler whoami` odpowiada
`You are not authenticated`. To jedyny znany bloker wydania.

## 28. Stan widoku w URL i gęstość pierwszego ekranu (0.1.47)

### Trzy parametry, jeden stan

Adres niesie cały stan widoku. Nie ma stanu, który ginie po przeładowaniu.

| Parametr | Znaczenie | Kiedy znika z URL |
| --- | --- | --- |
| `view` | trasa (38 wartości, np. `dojo`) | gdy trasa to `overview` (domyślna) |
| `q` | tekst wyszukiwarki list i tabel | gdy jest pusty po przycięciu |
| `tab` | otwarta zakładka trasy (np. `blackboard_locks`) | gdy to zakładka domyślna albo nieznana |

Przykład:

```text
/?view=coordination-hub&q=lock&tab=blackboard_locks
```

Zasady, których pilnuje `src/lib/view-url.ts`:

- `parseViewUrl` czyta wszystkie trzy naraz; nieznana trasa wraca do `overview`,
  nieznana zakładka do domyślnej, a puste `q` do braku wyszukiwania.
- `composeViewUrl` zapisuje je w tej samej kolejności (`view`, `q`, `tab`) i
  usuwa parametr, który nic nie wnosi. Innych parametrów (np. `lang`) nie rusza.
- Wyszukiwarka pisze do URL po 250 ms debounce przez `replaceState`, więc jedno
  wpisane słowo nie tworzy wpisu w historii. `Esc` czyści pole od razu.
- Zmiana zakładki to `replaceState`: wstecz/dalej nie chodzi po zakładkach.
- Zmiana trasy to `pushState` i czyści `q` oraz `tab`. Wstecz i dalej wracają do
  poprzedniej trasy razem z jej wyszukiwaniem.
- Znaki specjalne i polskie litery są kodowane przez `URLSearchParams`, więc
  `?q=zażółć` wraca z URL jako `za%C5%BC%C3%B3%C5%82%C4%87` i czyta się tak samo.

Test jednostkowy (bez przeglądarki) siedzi w `tests/agent-control-suite.ts`,
w suicie 80: puste wartości, znaki specjalne, polskie litery, nieznane
parametry i parametry, których konsola nie posiada.

### 0.1.48: ten sam mechanizm na każdej trasie

Od 0.1.48 `?q=` i `?tab=` nie są już tylko w Przeglądzie i Centrum koordynacji.
Każda trasa z własnym filtrem listy lub tabeli trzyma tekst w `?q=`, a każda
trasa z zakładkami w `?tab=`. Pola nie zmieniły wyglądu ani zasady filtrowania —
zmieniło się tylko miejsce, w którym mieszka tekst (`useViewSearchField()`
zamiast `useState('')`).

Trasy z wyszukiwarką (20): `overview`, `agent-efficiency`, `automations`,
`batches`, `cloudflare`, `coordination-hub`, `cost-attribution`, `graph`,
`heatmap`, `interaction-log`, `knowledge-vault`, `mcp-catalog`, `mcp-fleet`,
`memory-fusion`, `optimization-journal`, `reflections`, `sandboxes`, `skills`,
`timeline`, `workspace`.

Trasy z zakładkami (6 grup, 48 zakładek), lista w `src/lib/view-tabs.ts`:

| Trasa | Zakładki | Domyślna |
| --- | --- | --- |
| `agent-efficiency` | 10 filarów (`fuzzy_ast_patch` … `idempotency_side_effect_guard`) | `fuzzy_ast_patch` |
| `automations` | `cron`, `webhooks`, `history`, `browser` | `cron` |
| `coordination-hub` | `environment`, `blackboard_locks`, `consensus`, `bundles`, `presence_handoff`, `playbooks`, `universal_registry` | `environment` |
| `mcp-catalog` | `catalog`, `universal_registry`, `bridge`, `scaffolder`, `resources`, `guards`, `booster` | `catalog` |
| `skills` | `instructions`, `diff`, `evals` | `instructions` |
| `workspace` | `goals`, `tasks`, `snapshots`, `files`, `sources`, `sweeper` | `goals` (albo `snapshots` przy deep linku do snapshotu) |

Zachowanie, które sprawdza ten sam test (suita 80):

- każda zakładka z listy czyta się z linku i wraca z linku,
- nieznana zakładka spada do domyślnej, a domyślna nie zostawia `tab=`,
- każda z 20 tras z wyszukiwarką przeżywa pełny obrót tekstu z polskimi
  literami, spacjami, cudzysłowami, `%`, `&` i `+`,
- klik zakładki nie gubi `q=`, a wpisanie tekstu nie gubi `tab=`,
- puste `q` znika z URL i nie rusza `tab=`.

Pełny opis, tabela per trasa i odniesienie do commita:
`docs/proof-ui/view-state.md`.

### Gęstość pierwszego ekranu 1440x900

```sh
cd console
npm run build
npx tsx scripts/ui-density.mts     # karty, wiersze tabel, wysokość strony
```

Skrypt mierzy `[data-card]` na pierwszym ekranie, wiersze `tbody tr` w pełni
widoczne na każdej z 38 tras (z wysokością wiersza) i wysokość strony. Wynik
idzie do `docs/proof-ui/density-first-screen.md`; poprzedni pomiar (0.1.45/0.1.46)
to `docs/proof-ui/density-after.md`.

- KPI i podsumowanie zespołu to jeden pas: cztery karty KPI i karta
  podsumowania w jednym rzędzie. Szczegóły (zwycięstwa i szanse) są zwinięte
  w `<details>`, więc kosztują jedną linię, a nie pół ekranu.
- Trzy komunikaty (dane demo, brak dostawcy AI, oczekujące wnioski) stoją w
  jednym rzędzie i mają po jednej linii tekstu.
- Tabela „Narzędzia MCP po grupach” na Przeglądzie ma 32 px wiersza i pokazuje
  tyle grup, ile wynika z wysokości ekranu; żadna grupa nie jest ucinana.
- Czcionka się nie zmieniła: body 13 px, micro 11 px, tabela 12 px.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test                            # 83/83
npm run verify:docs
npx tsx scripts/i18n-widths.mts     # 0 overflow, 0 polskich słów w EN
npx tsx scripts/i18n-de-audit.mts   # 38 tras w de: 0 EN, 0 PL, 0 overflow
AXE_THEME=all npx tsx scripts/axe-scan.mts   # 0 naruszeń na 38 trasach
AXE_LANG=de AXE_THEME=all npx tsx scripts/axe-scan.mts  # to samo dla de
npx tsx scripts/ui-density.mts      # Tab z widocznym pierścieniem na każdej trasie
```

## 29. Wersje protokołu na `/mcp` (0.1.50)

Endpoint `/mcp` obsługuje dwie ery protokołu naraz. Nie ma dwóch endpointów i nie
ma dwóch definicji narzędzi: `createMcpHandler` z `@modelcontextprotocol/server`
buduje serwer z jednej fabryki dla obu er, więc 357 narzędzi w 47 grupach, bramki
polityki, potwierdzenia i `maxOutputChars` są zawsze te same.

| Era | Jak klient zaczyna | Co dostaje | Znacznik |
| --- | --- | --- | --- |
| modern | `server/discover` z kopertą `_meta`, bez `initialize` | `resultType: "complete"`, `_meta` z `serverInfo` | `MCP-Protocol-Version: 2026-07-28` |
| legacy | `initialize` z `protocolVersion: "2025-…"` | odpowiedź 2025: `protocolVersion`, `capabilities`, `serverInfo`, bez `resultType` | brak koperty |

Wersje 2025, które handshake przyjmuje: `2025-11-25`, `2025-06-18`, `2025-03-26`,
`2024-11-05`. Serwer odsyła tę, o którą poprosił klient, i nie wymaga sesji
(`legacy: 'stateless'`), więc stare klienty dostają odpowiedzi per żądanie, jak
dotąd.

### Jak sprawdzić, która era i co widzi klient

```sh
# 1. Co endpoint deklaruje (bez zgadywania z nagłówków)
curl -s "$BASE/api/mcp/profiles" -H "Authorization: Bearer $S" | jq .protocol

# 2. Modern: bez initialize, z kopertą i nagłówkami
curl -s -X POST "$BASE/mcp" -H "Authorization: Bearer $T" -H 'Content-Type: application/json' \
  -H 'MCP-Protocol-Version: 2026-07-28' -H 'Mcp-Method: server/discover' \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'

# 3. Legacy: handshake jak dotąd
curl -s -X POST "$BASE/mcp" -H "Authorization: Bearer $T" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
```

Błędy, które zobaczysz:

- `-32020` — nagłówek `MCP-Protocol-Version` nie zgadza się z kopertą w treści
  (albo go brak). To błąd klienta, nie serwera.
- `-32022` — nieznana rewizja; w `data.supported` jest lista obsługiwanych.
- `-32003` / `-32001` — brak zakresu `mcp:call` albo brak tokenu; to zostaje bez
  zmian i dotyczy obu er.

### Nagłówek `Host` i `Content-Type` na `/mcp` (R124 / SEP-3609)

`/mcp` (POST, GET i DELETE, obie ery protokołu) wymaga nagłówka `Host` z
dozwolonej listy. Walidacja działa przed `Origin`, uwierzytelnieniem i
dispatch'em, więc obcy `Host` nie otworzy strumienia SSE ani nie wykona narzędzia:

- Brak, pusty albo zduplikowany `Host` → `421` z
  `{"jsonrpc":"2.0","error":{"code":-32000,"message":"Misdirected Request: Host header is required for this endpoint.","data":{"code":"HOST_REQUIRED"}},"id":null,"code":"HOST_REQUIRED"}`.
- `Host` spoza listy (obcy, spoofowany, np. `localhost.evil.example`, albo
  próba DNS rebinding) → `421` z kodem `HOST_NOT_ALLOWED` i komunikatem
  `Misdirected Request: Host header is not allowed for this endpoint.`.
  Odpowiedź nie wymienia dozwolonych hostów ani wewnętrznych adresów.
- `Host` jest parsowany razem z portem (IPv6 w nawiasach), bez rozróżniania
  wielkości liter i z ignorowanym końcowym kropką; w środku nie może mieć
  przecinka, białych znaków, `/` ani `@`. `X-Forwarded-Host` nie rozszerza listy.

Domyślnie dozwolone są loopback (`localhost`, `127.0.0.1`, `[::1]`) oraz
hosty z konfiguracji publicznej: `AGENT_ENV_PUBLIC_URL`, `APP_URL`,
`AGENT_ENV_DEPLOY_URL` / `stores.config.deployUrl` i
`AGENT_ENV_MCP_ALLOWED_ORIGINS`. Dodatkowe hosty dodaje
`AGENT_ENV_HTTP_ALLOWED_HOSTS` (lista rozdzielona przecinkami, np.
`console.example,192.0.2.10:3000`). Pusta lista nic nie dodaje; nie ma
wieloznacznika `*`.

R479 (SEP-3609): `Host` może też być literałem IP adresu, na który przyszło
żądanie (`req.socket.localAddress`, także `::ffff:127.0.0.1` → `127.0.0.1`),
więc serwer na `192.168.1.10:3000` przyjmuje `Host: 192.168.1.10:3000` bez
dopisywania go do listy. Obcy `Host` nadal dostaje `421 HOST_NOT_ALLOWED`, a
`Origin` jest sprawdzany wąsko: jeden origin `http://` lub `https://` bez
wieloznacznika, przecinka, spacji, ścieżki, zapytania i danych logowania
(inaczej `403 ORIGIN_NOT_ALLOWED`). Lokalny origin z nagłówka `Host` jest
liczony tylko dla loopback.

`POST /mcp` z treścią (nagłówek `Content-Length > 0` albo `Transfer-Encoding`)
musi mieć `Content-Type` w postaci `application/json` z opcjonalnymi
parametrami (`application/json; charset=utf-8` jest dozwolone). Inny typ,
np. `text/plain`, albo brak typu → `415 Unsupported Media Type` z tekstem
problemu w JSON:

```json
{"error":"Unsupported Media Type: Content-Type must be application/json.","message":"Content-Type must be application/json.","code":"UNSUPPORTED_MEDIA_TYPE"}
```

Sprawdzenie działa tylko dla `POST` z treścią; puste `POST`, `GET` i `DELETE`
zachowują dotychczasowe odpowiedzi. Walidacja `Origin` zostaje bez zmian
(403 dla obcego `Origin`, lista `AGENT_ENV_MCP_ALLOWED_ORIGINS`, publiczny
origin z konfiguracji). Testy: sekcja 1b w `tests/transport-conformance.test.ts`
(dobre/złe/spoofowane/rebinding `Host`, brak `Host`, `415` dla `text/plain` i
braku typu, `application/json; charset=utf-8`, `GET`/`DELETE`/puste `POST`);
`tests/host-smoke.test.ts` nadal przechodzi bez zmian po stronie klienta.

### Gdy trzeba wyłączyć legacy

W `server.ts` zmień opcję na `legacy: 'reject'`:

```ts
const mcpHandler = createMcpHandler(factory, { legacy: 'reject' })
```

Wtedy żądanie bez koperty dostaje `-32022` z listą obsługiwanych wersji, a
notyfikacje 2025 są potwierdzane `202` i odrzucane. Nie ma serwowania 2025 w tym
trybie — zrób to dopiero wtedy, gdy żaden klient nie wysyła już `initialize`.
Kolejność bezpiecznej migracji: najpierw zmierz, kto jeszcze używa `initialize`
(`GET /api/mcp/sessions` pokazuje `lastMethod`), potem przełącz na `'reject'`.

Uwaga o `server/discover`: `supportedVersions` wymienia **tylko** rewizje
nowoczesne (`2026-07-28`), bo tak stanowi protokół — wersje 2025 są negocjowane
w `initialize`. Pełną listę akceptowanych wersji 2025 podaje
`GET /api/mcp/profiles` w polu `protocol.legacy`.

### Bramki i dowody tej wersji

```sh
npx tsc --noEmit
npm test                                      # 83/83, w tym obie ery i błąd -32022
npm run verify:docs
npx tsx scripts/protocol-proof.mts             # docs/proof-protocol/
npx tsx scripts/protocol-proof.mts --manifest-out=/tmp/after.json   # porównanie manifestu
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
AXE_LANG=de AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 30. Kolejność list, kursor i cache (0.1.51)

Cztery listy protokołu — `tools/list`, `prompts/list`, `resources/list` i
`resources/templates/list` — mają jedną kolejność, jeden kursor i jawnie
powiedziane, kto może je trzymać w cache. Kod: `agent-env-mcp-server/src/lib/list-order.ts`,
wywoływany raz, po ostatniej rejestracji, w `buildMcpServerInstance`.

### Kolejność

Sortowanie: najpierw `name`, potem identyfikator (`uri` dla zasobów,
`uriTemplate` dla szablonów). Porównanie idzie po jednostkach UTF-16, nigdy przez
`localeCompare`, bo tamten zależy od `LANG` — a ta sama lista ma się sortować
tak samo w każdym procesie i na każdym hoście.

Kolejność rejestracji grup nie dociera do klienta: `npm test` (suita
`runListOrderSuite`) buduje dwa serwery z tymi samymi grupami w odwrotnej
kolejności i porównuje oba wyniki `tools/list` bajt w bajt.

### Kursor

Serwer zwraca do 500 pozycji na stronie. Kursor wskazuje klucz sortowania
ostatniej pozycji. Dodanie elementu przed tą pozycją nie przesuwa początku
kolejnej strony.

Zgodnie z [zasadami stronicowania MCP](https://modelcontextprotocol.io/specification/2025-11-25/server/utilities/pagination)
klient przekazuje wartość `nextCursor` bez zmian jako `params.cursor` w następnym
wywołaniu tej samej metody w tej samej sesji. Brak `nextCursor` kończy listę.
Pusty lub uszkodzony kursor powoduje błąd `-32602`. Aby zacząć od nowa, pomiń
pole `cursor` i odrzuć częściowy wynik poprzedniego odczytu.

```sh
# Sprawdź, czy serwer zwrócił kursor kolejnej strony.
curl -s -X POST "$BASE/mcp?profile=full" -H "Authorization: Bearer $T" \
  -H 'Content-Type: application/json' -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/list' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}' \
  | jq -r '.result.nextCursor // "brak (jedna strona)"'
```

### Cache

| Lista | `ttlMs` | `cacheScope` | Dlaczego |
| --- | --- | --- | --- |
| `tools/list` | 600 000 | `private` | Zestaw narzędzi jest stały od startu procesu. |
| `prompts/list` | 300 000 | `private` | Lista stała (5 wbudowanych promptów); szablony Prompt Studio są przez `prompt_list`/`prompt_get` i natywny prompt `template`, nie przez `prompts/list`. |
| `resources/list` | 30 000 | `private` | Notatki i skille pojawiają się jako zasoby w trakcie życia procesu. |
| `resources/templates/list` | 30 000 | `private` | Jak wyżej; szablony czyta ten sam store. |

Każda lista jest już zawężona do profilu narzędzi, grup dozwolonych dla tokenu i
tego workspace'u, więc wszystkie są `private`: współdzielony cache oddałby
jednemu klientowi nazwy narzędzi, których jego profil nie wystawia. Wartości
widać w `GET /api/mcp/profiles` w polach `listOrder` i `listCache`:

```sh
curl -s "$BASE/api/mcp/profiles" -H "Authorization: Bearer $S" | jq '{listOrder, listCache}'
```

### `resources/read` i `serverInfo` w wyniku (R128)

Od R128 wynik `resources/read` w erze 2026-07-28 ma też `ttlMs` i `cacheScope`
(hint jest ustawiany przy rejestracji zasobu w
`agent-env-mcp-server/src/resources.ts`). Zakres zależy od źródła:

| Zasób | `ttlMs` | `cacheScope` | Dlaczego |
| --- | --- | --- | --- |
| `agentenv://manual`, `agentenv://playbooks`, szablon książki | 30 000 | `public` | Treść to stałe repozytorium (manual/playbooki); test porównuje ją bajt w bajt ze stałą `MANUAL`, więc nie ma danych użytkownika ani tokenu. |
| `agentenv://profiles` | 30 000 | `private` | Statyczny katalog profili, ale zostaje prywatny dla klienta. |
| Pamięć, skille, RAG, workflow, dostawcy AI, prompty, zadania, handovery, orchestrator, polityki, cele, `resume` | 0 | `private` | Treść zależy od tokenu i workspace'u i może zmienić się w każdej chwili. |
| `agentenv://artifacts`, `agentenv://artifacts/{id}`, `agentenv://artifacts/{id}/content` | 0 | `private` | Artefakty są dynamiczne i widoczne tylko dla właściciela lub operatora. |

Wynik narzędzia w erze 2026-07-28 ma w `_meta` klucz
`io.modelcontextprotocol/serverInfo` z `name` i `version` ze wspólnego źródła
`agent-env-mcp-server/src/lib/server-identity.ts`. Wartość jest scalana z
istniejącym `_meta`, więc klucze R114
(`io.github.LukaszZAtos/agent-env/authorizationDenial`) i R63 (`next_likely`)
zostają nietknięte. Ta sama reguła działa dla wyników błędów i dla
`input_required` (samo `serverInfo` jest tam dozwolone), ale `input_required`
ani retry MRTR nie dostają podpowiedzi cache (`ttlMs`/`cacheScope`) ani
`next_likely`. Era legacy (2025) nie zmienia wyniku: nie ma tam ani hintów
cache, ani `serverInfo`.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test                                      # 83/83, w tym runListOrderSuite
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 31. Wyniki strukturalne dwudziestu narzędzi (0.1.52)

Dwadzieścia narzędzi, po które agent sięga najpierw, deklaruje `outputSchema` i
zwraca ten sam obiekt jako `structuredContent`. Blok `content` zostaje bez zmian
— `okJson` serializuje ten sam obiekt, który oddaje jako strukturę, więc tekst i
struktura nie mogą się rozjechać i nie ma podwójnego kodowania JSON.

### Lista i uzasadnienie doboru

| Grupa | Narzędzia | Dlaczego pierwsze |
| --- | --- | --- |
| Pamięć | `memory_set`, `memory_get`, `memory_search`, `memory_list`, `memory_delete` | Pierwszy krok sesji: co już wiadomo. |
| Skille | `skill_create`, `skill_read`, `skill_list`, `skill_delete` | Drugi krok: jaką procedurę zastosować. |
| Plan | `task_add`, `task_update`, `task_list`, `task_remove` | Wspólny plan jest czytany i zapisywany w każdej sesji. |
| Przekazanie | `handover_save`, `handover_read`, `handover_list` | Koniec i początek sesji; agent czyta to przed pracą. |
| Pliki | `fs_list`, `fs_write` | Rozpoznanie drzewa i zapis wyniku; oba mają stały, mały raport. |
| Procesy i sandbox | `process_list`, `sandbox_info` | Stan środowiska przed uruchomieniem czegokolwiek. |

Poza listą zostają narzędzia o nieograniczonym wyniku (`fs_read`,
`sandbox_exec`, `sandbox_run`, `process_logs`): ich odpowiedź zależy od pliku
albo procesu, więc context guard zamienia ją na artifact i schema nie miałaby
stałego kształtu.

### Co sprawdza `npm test`

Suita `runStructuredOutputSuite` buduje serwer, wywołuje wszystkie dwadzieścia
narzędzi na prawdziwych store'ach i sprawdza: każdy wynik ma
`structuredContent`, schema (`z.object(...).or(trimNotice)`) go przyjmuje, a
blok tekstowy jest dokładnie tym samym obiektem (`JSON.stringify(obj, null, 2)`).
Dodatkowo: `memory_get` na brakującym kluczu jest błędem i nie ma
`structuredContent`, a `listTools` pokazuje schematy dokładnie dla tych
dwudziestu narzędzi.

### Przycinanie

Gdy wynik przekroczy `maxInlineOutputChars`, guard zapisuje pełną treść do
artefaktu, a `structuredContent` zamienia na notice:

```json
{ "trimmed": true, "reason": "...", "artifactId": "art_...", "resourceUri": "agentenv://artifacts/art_...",
  "totalChars": 51234, "inlineBudgetChars": 24000, "nextActions": { "readLines": "...", "search": "..." } }
```

Klient odróżnia przycięcie od krótkiej odpowiedzi po `trimmed: true` i nie
dostaje uciętego JSON-a.

### Konsola

`GET /api/tools/catalog` zwraca `outputSchema` dla każdego narzędzia. Widok
katalogu MCP oznacza takie narzędzie plakietką `structuredContent` i pokazuje
schemat wyjściowy w panelu szczegółów (sekcja „Schemat wyjściowy”). Narzędzie
bez schematu nie dostaje plakietki, a w szczegółach widzi zdanie „Brak schematu
wyjściowego” zamiast pustego bloku.

Widok i test czytają te same trzy funkcje z `src/lib/tool-output-view.ts`:
`STRUCTURED_BADGE_LABEL`, `hasStructuredOutput` i `outputSchemaPreview`. Dzięki
temu warunek plakietki jest w jednym miejscu, a nie w JSX.

Test `assertCatalogStructuredOutputs` (w suicie HTTP, wołanej z `npm test`)
prosi działającą konsolę o `/api/tools/catalog` i na tej prawdziwej odpowiedzi
sprawdza: schemat ma dokładnie dwadzieścia narzędzi i są to te same nazwy co
`STRUCTURED_TOOLS`; każde z nich daje plakietkę i podgląd z polami oraz gałęzią
`trimmed`; `fs_read` nie daje ani plakietki, ani podglądu; pozostałe narzędzia
również nie dają podglądu.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 32. Potwierdzenia akcji przez MRTR (0.1.53)

W erze modern (`2026-07-28`) narzędzie, które wymaga zgody, a jej nie ma, nie
odpowiada już odmową. Zwraca `input_required`: prosi klienta o potwierdzenie, a
klient pyta operatora. Endpoint jest bezstanowy, więc cały stan podróży jest
podpisany i wraca od klienta bez zmian.

### Pierwsze wywołanie

```json
{
  "resultType": "input_required",
  "inputRequests": {
    "approve": {
      "method": "elicitation/create",
      "params": {
        "message": "Approve \"memory_delete\"? ...",
        "requestedSchema": {
          "type": "object",
          "properties": { "approve": { "type": "boolean" } },
          "required": ["approve"]
        }
      }
    }
  },
  "requestState": "v1.…"
}
```

Klucz `approve` nadaje serwer. `requestState` to podpisany HMAC-em payload
(`createRequestStateCodec`); w środku jest odcisk wywołania: nazwa narzędzia,
znormalizowane argumenty, profil, identyfikator tokenu i timestamp. Stan
wygasa po 300 sekundach.

Klucz podpisu pochodzi z `AGENT_ENV_MRTR_STATE_KEY` (co najmniej 32 bajty) albo
z pliku `<home>/mrtr-state.key`, tworzonego raz z 32 losowych bajtów. Ten sam
klucz w każdej instancji, która może odebrać ponowienie, pozwala zweryfikować
stan po restarcie. `AGENT_ENV_MRTR_STATE_TTL_SECONDS` skraca TTL (1–3600 s).

### Ponowienie

To samo `tools/call` z `inputResponses` i odesłanym `requestState`:

| Odpowiedź klienta | Wynik |
| --- | --- |
| `action: "accept"`, `approve: true` | normalne wykonanie, wynik ze `structuredContent` jak w P3 |
| `action: "decline"` | `isError: true`, kod `MRTR_DECLINED`, zero skutków ubocznych |
| `action: "cancel"` | `isError: true`, kod `MRTR_CANCELLED`, zero skutków ubocznych |
| inne argumenty przy tym samym stanie | `isError: true`, kod `MRTR_STATE_MISMATCH`, bez wykonania |
| brak `requestState` | `isError: true`, kod `MRTR_REQUEST_STATE_REQUIRED`, bez wykonania |
| wygasły `requestState` | błąd `-32602` z komunikatem o `requestState`, bez wykonania |

Profil i token są częścią odcisku, więc zgoda dla jednego wywołującego nie
działa dla innego. Ponowienie nie zużywa stanu: ten sam `requestState` można
odesłać ponownie, dopóki nie wygaśnie.

### Kiedy MRTR nie działa

- Klient bez capability `elicitation` w kopercie `_meta` — dostaje dotychczasową
  odmowę z instrukcją potwierdzenia w konsoli.
- Era legacy 2025 — bez koperty nie ma MRTR; mechanizm potwierdzeń zostaje bez
  zmian.
- Akcja z `fourEyes` (np. `publish`, `secret_write`), cofnięta zgoda (`revoked`)
  i profil tylko do odczytu — zostaje odmowa: jedno potwierdzenie klienta nie
  jest drugim operatorem.
- `dryRun: true` — nadal podgląd bez wykonania.

`InputRequiredResult` wraca wyłącznie z `tools/call`. Inne metody go nie znają.

### Co sprawdza `npm test`

Suita `runMrtrSuite` uruchamia prawdziwy serwer HTTP z włączonym guardem i
sprawdza osiem przypadków: brak zgody daje `input_required` z jednym
`elicitation/create` i `requestState`; accept wykonuje i zwraca
`structuredContent`; podmienione argumenty, brak stanu i wygasły stan kończą się
błędem bez wykonania; decline i cancel dają `isError` i zostawiają notatkę w
store; klient bez `elicitation` dostaje starą odmowę; era legacy działa po
staremu (`IRREVERSIBLE_CONSENT_REQUIRED`).

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

### Strukturalne odmowy autoryzacji i zatwierdzanie poza pasmem (R114)

R114 dodaje jeden strukturalny kształt odmowy autoryzacji (SEP-2643) oraz
zatwierdzanie poza pasmem (SEP-2848) na istniejących zgodach i MRTR. Domyślnie
nowe zachowanie jest wyłączone: dotychczasowe kody, teksty i przebieg MRTR
zostają bez zmian. Włącza je `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1`.

#### Koperta odmowy

Każda odmowa narzędzia zachowuje stary kod w treści (np.
`IRREVERSIBLE_CONSENT_REQUIRED`, `APPROVAL_REQUIRED`, `READ_ONLY_MODE`,
`MCP_SCOPE_ELEVATION_REQUIRED`) i dostaje kopertę w `structuredContent` oraz w
`_meta["io.github.LukaszZAtos/agent-env/authorizationDenial"]`. Wyjątkiem są
odpowiedzi MRTR `MRTR_DECLINED`/`MRTR_CANCELLED`/`MRTR_STATE_MISMATCH`: ich
`structuredContent` zostaje jak dotychczas pusty, a koperta jest tylko w
`_meta` (zachowanie wsteczne):

```json
{
  "version": 1,
  "code": "CONSENT_REQUIRED",
  "reason": "no_consent",
  "requestable": true,
  "retryable": true,
  "approvable": true,
  "requiredScopes": [],
  "requestId": null,
  "approvalId": null,
  "actionId": "home_delete",
  "paramsDigest": "<sha256>",
  "status": "none",
  "legacyCode": "IRREVERSIBLE_CONSENT_REQUIRED",
  "remediation": {
    "hint": "…",
    "command": "npx agent-env-mcp-server --consent grant --action home_delete --by operator",
    "url": null
  }
}
```

`requestable` mówi, czy da się poprosić o zgodę, `approvable` — czy operator
może ją zatwierdzić, a `retryable` — czy ponowienie ma sens. `requestId` i
`approvalId` to ten sam identyfikator żądania (gdy istnieje); `paramsDigest` to
SHA-256 odcisku wywołania. Koperta nie zawiera argumentów, wyników, tokenów,
nagłówków, sekretów ani ścieżek lokalnych; `remediation.command` używa nazwy
`agent-env-mcp-server`, a `remediation.url` jest względnym adresem API.

| Klasa odmowy | `code` w kopercie | `reason` | `requestable` / `approvable` / `retryable` |
| --- | --- | --- | --- |
| brak tokenu | `AUTH_TOKEN_MISSING` | `missing_token` | `false` / `false` / `true` |
| zły token | `AUTH_TOKEN_INVALID` | `invalid_token` | `false` / `false` / `true` |
| brak zakresu | `AUTH_SCOPE_REQUIRED` | `missing_scope` | `false` / `false` / `true`; `requiredScopes` |
| podniesienie zakresu | `MCP_SCOPE_ELEVATION_REQUIRED` | `missing_scope` | `true` / `false` / `true`; `requiredScopes: ["mcp:write"]`, URL `/api/mcp/elevate` |
| tryb tylko do odczytu | `READ_ONLY_MODE` | `read_only_access` | `false` / `false` / `false` |
| brak zgody | `CONSENT_REQUIRED` | `no_consent` | `true` / `true` / `true` |
| zgoda wygasła | `CONSENT_EXPIRED` | `expired` | `true` / `true` / `true` (poza pasmem: `false` / `false` / `false`) |
| zgoda odwołana | `CONSENT_REVOKED` | `revoked` | `false` / `false` / `false` |
| inne parametry | `CONSENT_PARAMS_MISMATCH` | `params_mismatch` | `true` / `true` / `true` |
| drugi operator | `CONSENT_SECOND_EYE_REQUIRED` | `second_eye_required` | `true` / `true` / `true` |
| odrzucona zgoda | `CONSENT_REJECTED` | `consent_rejected` | `true` / `false` / `false` |
| użyty identyfikator | `CONSENT_ALREADY_USED` | `approval_used` | `true` / `false` / `false` |
| oczekiwanie | `APPROVAL_PENDING` | `approval_pending` | `true` / `true` / `true` |
| nieznany identyfikator | `APPROVAL_NOT_FOUND` | `approval_not_found` | `true` / `false` / `false` |
| polityka `deny` | `POLICY_DENIED` | `policy_denied` | `false` / `false` / `false` |
| polityka `require_approval` | `POLICY_APPROVAL_REQUIRED` | `policy_approval_required` | `true` / `true` / `true`; `approvalId` = `apr_...` |

Odmowy HTTP `/mcp` (401/403) mają tę samą kopertę w
`error.data.authorizationDenial` (obok starych kodów `-32001`/`-32003`), a
odmowy REST `requireScope` i `/api/mcp/elevate` w polu `denial`. Odpowiedź 428
operacji agentowych (`/api/agents/...`) ma `denial` oraz pola
`code`/`reason`/`requestId`/`approvalId`.

#### Zatwierdzanie poza pasmem

Przy `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1` wywołanie, które wymaga zgody
dla powodu `no_consent`, `expired` lub `params_mismatch`, nie kończy się od razu
odmową ani MRTR. Zwraca `isError: true` z kodem `APPROVAL_PENDING` i
identyfikatorem `oob_...` (w kopercie: `requestId` = `approvalId`, `status:
"pending"`). Nic nie jest wykonywane. Żądanie jest zapisane w
`$AGENT_ENV_HOME/consents/approvals.jsonl` (tylko identyfikatory, akcja,
narzędzie, odcisk, profil, token, aktor i czasy — bez argumentów i treści).
TTL ustawia `AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS` (domyślnie 900000 ms,
zakres 1000–86400000 ms).

Operator zatwierdza lub odrzuca żądanie istniejącym mechanizmem zgód:

```sh
# CLI (to samo --consent co dotychczas)
npx tsx agent-env-mcp-server/src/index.ts --consent approve --id oob_... --by operator
npx tsx agent-env-mcp-server/src/index.ts --consent reject --id oob_... --by operator --note "nie teraz"
npx tsx agent-env-mcp-server/src/index.ts --consent list --all

# API konsoli (admin dla decyzji i listy)
curl -H "Authorization: Bearer $ADMIN" http://127.0.0.1:3000/api/consents/oob
curl -X POST -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json'   -d '{"decision":"approved"}' http://127.0.0.1:3000/api/consents/oob/oob_.../decide
```

Te same decyzje można podjąć w konsoli w widoku `?view=consents`
(„Zgody poza pasmem”): lista z filtrem statusu, liczbami, przełącznikiem
„wszystkie”/„tylko oczekujące” i potwierdzanymi akcjami „Zatwierdź”/„Odrzuć”.
Opis widoku, pól odczytu `enabled`/`statusCounts` i stanów jest w
[`consents.md`](consents.md).

Ponowienie tego samego wywołania z tym samym identyfikatorem w `_meta` (albo w
nagłówku `X-MCP-Approval-Id`) wykonuje akcję dokładnie raz:

```json
{
  "method": "tools/call",
  "params": {
    "name": "memory_delete",
    "arguments": { "key": "notes/old" },
    "_meta": {
      "io.github.LukaszZAtos/agent-env/approvalId": "oob_..."
    }
  }
}
```

Identyfikator jest związany z akcją, narzędziem, argumentami, profilem i
tokenem (ten sam odcisk co MRTR). Zmiana któregokolwiek z nich daje
`CONSENT_PARAMS_MISMATCH`; token B nie użyje zgody tokenu A. Po jednym
wykonaniu identyfikator jest zużyty (`CONSENT_ALREADY_USED`). Odrzucenie daje
`CONSENT_REJECTED`, wygaśnięcie `CONSENT_EXPIRED`, nieznany identyfikator
`APPROVAL_NOT_FOUND`. Odrzucenie, wygaśnięcie i użycie nie wykonują akcji.
Zgoda jednorazowa nie tworzy stałej zgody w `consents.jsonl`; kolejne wywołanie
bez identyfikatora znów wraca jako `APPROVAL_PENDING`.

Operacje REST `/api/agents/...` przechodzą tę samą bramkę zgód: przy włączonym
przełączniku zwracają 428 z `APPROVAL_PENDING` i `oob_...`, a po zatwierdzeniu
ponowienie z nagłówkiem `X-MCP-Approval-Id` (lub polem `approvalId` w ciele)
przechodzi dalej. Akcje z `fourEyes`, `revoked` i tryb tylko do odczytu nie są
`requestable` i zachowują dotychczasową odmowę. Przy wyłączonym przełączniku
MRTR, stare kody i teksty działają bez zmian; nowa koperta jest tylko dodana.

## 33. Zadania długich narzędzi (rozszerzenie Tasks, rewizja 2026-07-28)

Build, batch, deploy i ewaluacja trwają minuty. Klient, który poprosi o to
wprost, dostaje teraz trwałe zadanie i odpytuje je o stan, zamiast trzymać
otwarte połączenie. Klient bez rozszerzenia i era legacy 2025 dostają dokładnie
ten sam wynik synchroniczny co wcześniej.

### Opt-in i ogłoszenie

Klient dodaje do wywołania kopertę z rozszerzeniem:

```json
{
  "method": "tools/call",
  "params": {
    "name": "sandbox_exec",
    "arguments": { "command": "npm run build", "scope": "sandbox" },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {
        "extensions": { "io.modelcontextprotocol/tasks": {} }
      }
    }
  }
}
```

Serwer ogłasza to samo w `server/discover`, w
`capabilities.extensions["io.modelcontextprotocol/tasks"]`. Bez tej deklaracji
serwer nie zwraca `CreateTaskResult`; `tasks/*` bez niej kończy się błędem
`-32021` z `data.requiredCapabilities.extensions`.

### Które narzędzia dostają zadanie

Tryb zadania włącza się tylko dla realnie długich narzędzi (`TASK_TOOLS` w
`agent-env-mcp-server/src/lib/tasks-extension.ts`):

| TTL | Narzędzia |
| --- | --- |
| 30 min | `sandbox_exec`, `sandbox_run`, `sandbox_vm_eval`, `test_run`, `test_rerun_failed`, `workflow_run`, `swarm_run`, `macro_tool_execute`, `dojo_schedule_run_now` |
| 10 min | `pages_deploy`, `app_deploy`, `eval_run`, `eval_compare` |

Pozostałe narzędzia odpowiadają synchronicznie, także wtedy, gdy klient ma
rozszerzenie. `AGENT_ENV_TASK_TTL_MS` skraca TTL wszystkich zadań (1 ms – 24 h);
używa się go w testach wygaśnięcia.

### Odpowiedzi

`CreateTaskResult` to `Result & Task` i jedyny obiekt z `resultType: "task"`:

```json
{
  "resultType": "task",
  "taskId": "task_m8x1c2",
  "status": "working",
  "createdAt": "2026-12-14T10:00:00.000Z",
  "lastUpdatedAt": "2026-12-14T10:00:00.000Z",
  "ttlMs": 1800000,
  "pollIntervalMs": 500
}
```

`tasks/get` (nagłówek `Mcp-Name` = `taskId`) odpowiada `resultType: "complete"`
i wariantem według statusu:

| Status | Pola odpowiedzi |
| --- | --- |
| `working` | `taskId`, `status`, czasy, `ttlMs`, `pollIntervalMs`, `progress` |
| `input_required` | dodatkowo `inputRequests` (te same kształty co MRTR) i `requestState` |
| `completed` | `result` = końcowy wynik `tools/call`, także z `isError: true` |
| `cancelled` | `taskId`, `status`, czasy, `statusMessage` |
| `failed` | `error` z kodem i komunikatem |

`failed` oznacza błąd JSON-RPC, nie błąd narzędzia. Wynik z `isError: true` to
nadal `completed`. `tasks/update` przyjmuje mapę `inputResponses` i odpowiada
pustym ackiem `{ "resultType": "complete" }`; zadanie wraca do `working` i kończy
się normalnie. `tasks/cancel` odpowiada pustym ackiem i jest eventual
consistent — `tasks/get` pokazuje `cancelled` po chwili, a efektów ubocznych
nie ma, bo anulowane zadanie nie startuje. `notifications/cancelled` zadania nie
anuluje.

### Właściciel zadania

Zadanie należy do tokenu, który je utworzył (`record.tokenId`). `tasks/get`,
`tasks/update` i `tasks/cancel` sprawdzają właściciela: obcy token dostaje ten
sam błąd `-32602 Task not found` co dla nieznanego `taskId` i nie widzi rekordu.
Sesja operatora/admin (`role: admin`) widzi i zatrzymuje każde zadanie. Zadania
z `tokenId: null` (np. utworzone przez sesję operatora) są dostępne tylko dla
operatora — zwykły token nie może ich odczytać ani anulować. Lista narzędzi,
TTL i tworzenie/restart zadań bez zmian.

### Trwałość i restart

Zadania leżą w `AGENT_ENV_HOME/tasks/`, po jednym pliku JSON na zadanie, zapis
atomowy, wspólne dla instancji na tym samym home. Rekord jest utrwalony **przed**
wysłaniem odpowiedzi. `TaskJobStore.init()` przy starcie najpierw woła
`pruneExpired(now)`: usuwa pliki zadań zakończonych (`completed`, `cancelled`,
`failed`), które są po TTL i starsze niż okno retencji `ttlMs + 24 h`
(`TASK_JOB_RETENTION_MS`) na diagnostykę. Zadania `working`/`input_required`,
pliki uszkodzone i zadania wygasłe w oknie retencji zostają. Następnie `init()`
domyka każde `working` należące do innego właściciela jako `failed` z
komunikatem o restarcie, więc nic nie wisi. Druga instancja na tym samym home
robi to samo pierwszej.

### MRTR przed zadaniem

Zgoda, polityka i loop breaker odpowiadają przed utworzeniem zadania. Jeśli
narzędzie wymaga potwierdzenia, klient najpierw dostaje `input_required` z P4,
a `CreateTaskResult` powstaje dopiero po zaakceptowaniu. Dzięki temu nie ma
zadania-widma po odrzuconej zgodzie.

### Błędy

| Sytuacja | Odpowiedź |
| --- | --- |
| nieznany `taskId` | `-32602`, `Task not found` |
| cudze zadanie (inny token) | `-32602`, `Task not found` (bez ujawniania rekordu) |
| `taskId` po TTL | `-32602`, `Task has expired` |
| `taskId` usunięty przez `pruneExpired` (TTL + 24 h) | `-32602`, `Task not found` |
| `tasks/*` bez capability | `-32021` z `data.requiredCapabilities.extensions` |
| `tasks/*` w erze 2025 | `-32601` |

### Konsola

Widok batchy ma panel „Kolejka zadań”: status, narzędzie, czas, postęp i przycisk
Anuluj, odświeżany co 3 s. Panel czyta rekordy z `GET /api/tasks` (scope `traces:read`, obok tablicy zadań workspace) i
anuluje przez `POST /api/tasks/:taskId/cancel` — te same wywołania store'u, co
`tasks/get` i `tasks/cancel`. Lista `GET /api/tasks` filtruje `taskJobs` po
właścicielu: token nie-admin widzi tylko zadania z `record.tokenId ===
caller.tokenId` (zadania `tokenId: null` tylko operator), a `taskSummary` i
`taskPage` liczą widoczne wiersze; sesja operatora/admin widzi wszystkie.
Anulowanie wymaga scope `traces:write`: token z
samym `traces:read` dostaje 403 `AUTH_SCOPE_REQUIRED` z
`requiredScopes: ["traces:write"]`. Token nie-admin z `traces:write` anuluje
tylko własne zadanie (cudze dostaje 404), a sesja operatora/admin (token sesji
z panelem) anuluje każde zadanie. Copy jest w PL/EN/DE.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 34. Obserwowalność: trace context i logi poza protokołem (2026-07-28)

Klient może przekazać identyfikator śladu, a serwer zapisuje jedną linię JSON na
wywołanie narzędzia. Logowanie wyszło z protokołu (SEP-2577), więc stary klient
nie dostaje żadnej nowej wiadomości.

### Zarezerwowane klucze w `_meta`

`traceparent`, `tracestate` i `baggage` to klucze zarezerwowane, poza regułą
prefiksu DNS (SEP-414). Format to W3C Trace Context i W3C Baggage:

```json
{
  "method": "tools/call",
  "params": {
    "name": "workflow_list",
    "arguments": {},
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "traceparent": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
      "tracestate": "congo=t61rcWkgMzE",
      "baggage": "userId=alice",
      "io.modelcontextprotocol/logLevel": "warning"
    }
  }
}
```

Walidacja `traceparent`: wersja `00`, 32 hex trace-id, 16 hex span-id, 2 hex
flag, oba identyfikatory nie mogą być zerowe. Wynik:

| Wejście | Zachowanie |
| --- | --- |
| poprawny `traceparent` | trace-id klienta trafia do logów i do wpisów aktywności |
| brak `traceparent` | serwer generuje 32 hex trace-id |
| zła długość, niehex, zera, inna wersja | ostrzeżenie na stderr, wygenerowany trace-id, wywołanie działa |
| zły `tracestate` lub `baggage` | wartość odrzucona z ostrzeżeniem, reszta bez zmian |

### Logi na stderr

Każde wywołanie narzędzia daje jedną linię JSON:

```json
{"ts":"2026-12-14T10:00:00.000Z","level":"info","msg":"tool_call",
 "traceId":"4bf92f3577b34da6a3ce929d0e0e4736","method":"tools/call",
 "tool":"workflow_list","durationMs":5,"status":"ok"}
```

Pola: `ts`, `level`, `msg`, `traceId`, `method`, `tool`, `durationMs`, `status`.
Argumenty nigdy nie trafiają do linii, a każdy tekst przechodzi przez wspólny
redaktor, więc token `Authorization` i sekrety są usuwane. Próg poziomu ustawia
`AGENT_ENV_LOG_LEVEL` (domyślnie `info`; kolejność: `debug`, `info`, `notice`,
`warning`, `error`, `critical`, `alert`, `emergency`).

### Poziom logu per request

`_meta["io.modelcontextprotocol/logLevel"]` wysyła **jedno**
`notifications/message` dla tego requestu, na tym poziomie. Bez tego klucza
serwer nie wysyła żadnego, zgodnie z SEP-2577. W rewizji 2026-07-28 nie ma
`logging/setLevel` — tabela metod ery w SDK je usuwa, a poziom przychodzi
w każdym requeście osobno. Stary klient zachowuje dzisiejsze zachowanie.

### Konsola

Tabela aktywności w widoku „Refleksje i ślady” ma kolumnę `trace` z pełnym
32-hex identyfikatorem (zawija się w kolumnie, więc tabela nie przewija się w
bok na 1024 px) i filtr po `traceId`; kliknięcie identyfikatora ustawia filtr,
a wyczyszczenie pola przywraca pełną listę. API:
`GET /api/traces?traceId=<32 hex>` zwraca tylko wpisy tego śladu (scope
`traces:read`). Copy jest w PL/EN/DE.

### OpenTelemetry: konwencje MCP, atrybuty i metryki (R8d, R112)

Eksport OTLP/HTTP JSON jest opcjonalny i wbudowany w
`console/agent-env-mcp-server/src/lib/otel.ts`. Nie wymaga SDK ani nowej
zależności: span i metryka są budowane z tego samego zdarzenia, które trafia do
`TraceStore`, i wysyłane przez `fetch` na dwa adresy wyliczone z jednego
ustawienia endpointu.

Włącznik i konfiguracja (bez nowych zmiennych w R112):

- `AGENT_ENV_OTEL=1` — włącza eksport (domyślnie wyłączony: brak `fetch`, brak
  timera i zero narzutu na wywołanie),
- `AGENT_ENV_OTEL_ENDPOINT` — endpoint kolektora OTLP/HTTP, domyślnie
  `http://127.0.0.1:4318/v1/traces`; baza dostaje `/v1/traces` i `/v1/metrics`,
  a pełny adres `/v1/traces` jest zamieniany na `/v1/metrics` (i odwrotnie),
- `AGENT_ENV_OTEL_SERVICE_NAME` — nazwa usługi w `service.name`, domyślnie
  `mcp-aio`,
- `AGENT_ENV_OTEL_TIMEOUT_MS` — limit czasu pojedynczego eksportu, domyślnie
  1000 ms.

#### Propagacja kontekstu W3C z `_meta`

Klient może przysłać w `_meta` nagłówki `traceparent` i `tracestate` (SEP-414).
Serwer waliduje je jak w sekcji 34: wersja `00`, długość 55, 32-hex `trace-id`
i 16-hex `span-id` (lowercase, niezerowe), `tracestate` do 512 znaków
drukowalnych ASCII. Poprawny `traceparent` daje span z:

- `traceId` rodzica (ten sam co w logach, `TraceStore` i konsoli),
- `parentSpanId` z nagłówka (span serwera jest dzieckiem wywołania klienta),
- własnym, losowym `spanId` 16 hex,
- `traceState` z nagłówka `tracestate` (gdy poprawny).

Brak nagłówka oznacza nowy `traceId` 32 hex i brak `parentSpanId`. Błędny
`traceparent` (zła długość, niehex, zera, wersja inna niż `00`, w tym `ff`) lub
błędny `tracestate` jest ignorowany z ostrzeżeniem na stderr: wywołanie działa,
a serwer generuje własny kontekst. `baggage` nie jest eksportowane do OTel.

#### Span: standardowe atrybuty i mapowanie R8d

Każde wywołanie narzędzia wysyła po zapisie w `TraceStore` jeden span OTLP na
`/v1/traces`: nazwa `tools/call <nazwa narzędzia>`, kind `SERVER` (2), start i
koniec, status OTLP `1` (`ok`) lub `2` (`error`), bez `status.message`.

| Atrybut semconv MCP (R112) | Wartość | Odpowiednik R8d |
| --- | --- | --- |
| `mcp.method.name` | `tools/call` | — (nowy) |
| `gen_ai.operation.name` | `execute_tool` | — (nowy) |
| `gen_ai.tool.name` | nazwa narzędzia | `tool.name`, `mcp.tool.name` |
| `mcp.session.id` | id sesji | `mcp.session_id` |
| `rpc.status_code` | `OK` albo `-32603` | `mcp.tool.status` (`ok`/`error`) |
| `rpc.response.status_code` | jak wyżej | jak wyżej |
| `error.type` | `tool_error` tylko przy błędzie | `mcp.tool.error` = `tool_error` |

Dotychczasowe atrybuty R8d zostają obok dla istniejących dashboardów:
`tool.name`, `mcp.tool.name`, `mcp.tool.status`, `mcp.tool.duration_ms`,
`mcp.tool.output_bytes`, `mcp.tool.output_chars` (gdy znane), `mcp.session_id`,
`mcp.agent`, a przy błędzie `mcp.tool.error` z wartością `tool_error`. Lokalny
`TraceStore` zapisuje tylko `ok`/`error`, więc mapowanie statusu RPC to `OK`
dla `ok` i `-32603` dla `error`; `error.type` niesie klasę błędu narzędzia
(`tool_error`), bez kodu JSON-RPC klienta.

#### Metryki: `mcp.server.operation.duration`

Po tym samym wywołaniu serwer wysyła drugi POST na `/v1/metrics` z histogramem
`mcp.server.operation.duration` (jednostka `s`,
`aggregationTemporality: 2` = CUMULATIVE, granice kubełków
`[0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300]`).
Wymiary punktu danych to te same wymiary co u spana, bez identyfikatora sesji:
`mcp.method.name`, `gen_ai.operation.name`, `gen_ai.tool.name`,
`rpc.status_code`, `rpc.response.status_code` oraz `error.type` tylko dla
błędów. `count` to liczba wywołań, `sum` i kubełki to czas trwania, a punkty z
`error.type` to błędy. Nie ma osobnych counterów ani nowej konfiguracji
eksportu.

#### Bezpieczeństwo i awarie

Atrybuty zawierają wyłącznie nazwy, rozmiar wyniku, status i czasy. Argumenty
narzędzia, treść wyniku, komunikaty błędów, URL-e, nagłówki i sekrety nigdy nie
trafiają do spana ani metryki; `mcp.tool.error` to tylko `tool_error`. Błąd
eksportu (np. brak kolektora) trafia jako jedno ostrzeżenie na stderr i nie psuje
wywołania narzędzia. Przy wyłączonym eksporcie `TraceStore` i logi działają bez
zmian, a żaden `fetch` nie jest wykonywany.

Przykład z lokalnym kolektorem OTLP/HTTP:

```sh
cd console
AGENT_ENV_OTEL=1 AGENT_ENV_OTEL_ENDPOINT=http://127.0.0.1:4318/v1/traces \
  npm run dev
```

Kształt wyników narzędzi (`structuredContent`, `outputSchema`, `trimNotice`,
`_untrustedContent` z `hash` i `fetchedAt`) opisuje `console/docs/agent-ux.md`.

### Szybkość startu i pamięć (R10)

Pomiar robi `npm run bench:server` w `console/` (skrypt
`console/scripts/bench-server.mts`; najpierw buduje `dist-server/`). Uruchamia
prawdziwy zbudowany serwer (`node --enable-source-maps dist-server/server.mjs`)
jako proces potomny z tymczasowym `AGENT_ENV_HOME`, czeka na `initialize` na
`/mcp`, a potem mierzy:

- zimny start: od `spawn` do pierwszej poprawnej odpowiedzi `initialize` (mediana
  z trzech procesów),
- pamięć: RSS procesu serwera po starcie, po 100 wywołaniach i po wszystkich
  wywołaniach,
- `tools/list` dla każdego z 7 profili (mediana z trzech przebiegów),
- opóźnienie `memory_list({})` przy 1, 10 i 50 równoległych klientach:
  każdy poziom ma 20 wywołań rozgrzewki (wyłączonych z pomiaru), a potem
  3 przebiegi po 300 wywołań; p50/p95/p99 liczy się dla każdego przebiegu,
  a wynikiem jest mediana z trzech przebiegów. Próg p95 i limit regresji 5%
  dotyczą mediany p95, nie pojedynczego przebiegu.

Wyniki trafiają do `console/docs/proof-agent-ux/startup.md` i `startup.json`,
a pomiar sprzed zmian do `startup-baseline.json`. Poprzedni raport R9b zostaje
obok w `startup-r9b.md`, `startup-r9b.json` i `startup-r9b-baseline.json`.
Progi i liczba przebiegów są w `console/scripts/bench-server-config.json`;
skrypt kończy się błędem, gdy próg jest przekroczony. CI uruchamia ten sam
skrypt w jobie „Server speed and memory”.

### Bramka startu i pamięci (R215)

Bramka `Server startup and memory gate` (`.github/workflows/startup-memory-gate.yml`)
nadal sprawdza stałe progi z `console/scripts/startup-gate-config.json`
(950 ms od R557 / 218 MB / 270 MB), bez ponawiania i bez zmiany `gate-integrity`.
Profilowanie faz zimnego startu: `npx tsx scripts/bench-server.mts --startup-profile --runs=3`
(albo krok w workflow); limitu nie podnosi sie bez pomiarow z kilku runow.
Od R215 w trybie `--startup-gate` mierzy 5 świeżych procesów (zamiast 3),
wypisuje w logu wiersze `STARTUP_GATE_NODE`, `STARTUP_GATE_STATS`
(min / mediana / maks / odchylenie standardowe z próby, wszystkie wartości)
i `STARTUP_GATE_RSS_AFTER_GC` (RSS po wymuszonym GC przez `--expose-gc`
i sygnał `SIGUSR2`; preload `console/scripts/startup-gate-gc-preload.cjs`,
produkcja go nie ładuje). Workflow dopisuje te wiersze i wersję Node do
podsumowania joba; `workflow_dispatch` ma opcjonalne pole `node_version`
(domyślnie 22). Zmierzone porównanie Node 22 i 24 jest w
`console/docs/proof/r215-memory-gate-instrument.md`.

Przyjęte progi (pomiar po R10 + zapas na wolniejsze runnery CI):

| Metryka | R9b (`tsx server.ts`) | R10 (bundle) | Próg | Zapas |
| --- | ---: | ---: | ---: | ---: |
| Zimny start (mediana) | 2182 ms | 1163 ms | 3000 ms | ~2,6x |
| RSS po starcie | 383 MB | 308 MB | 450 MB | ~1,5x |
| RSS po 100 wywołaniach | 510 MB | 569 MB | 700 MB | ~1,2x |
| p95 wywołania przy 50 klientach (mediana 3 przebiegów) | 529 ms | 524 ms | 1000 ms | ~1,9x |

R10 usuwa `tsx` i transpilację TypeScript ze startu produkcji: `npm run build`
tworzy `dist-server/server.mjs` (esbuild, minifikacja, linked source maps) i
`dist-server/stdio.mjs`, a `npm start`, Docker i benchmark uruchamiają
`node --enable-source-maps dist-server/server.mjs`. Klient (`dist/`) bez zmian
powstaje z Vite. Dzięki temu zimny start spadł z ~2,18 s do ~1,16 s, a RSS po
starcie z ~383 MB do ~308 MB. RSS po 100 wywołaniach jest nieco wyższy niż w
R9b (510 → 569 MB), nadal z zapasem pod progiem 700 MB. Pliki czytane w
runtime (`routing/prices.json`, `golden/tasks/`, `docs/proof-agent-ux/eval.json`)
są kopiowane do `dist-server/`, a obraz Dockera nie instaluje `node_modules`
ani nie zawiera źródeł TypeScript.

### Dowód w przeglądarce

`npx tsx scripts/trace-ui-proof.mts` uruchamia zbudowaną konsolę na tymczasowym
home, robi cztery wywołania (poprawny `traceparent` dwa razy, brak, błędny),
potem czyta tabelę aktywności w Chromium na 1024, 1440 i 2560 px: sprawdza
32-hex w kolumnie, zawężenie listy po kliknięciu id, przywrócenie po
wyczyszczeniu, etykiety PL/EN/DE i brak poziomego przewijania tabeli. Zrzuty i
`docs/proof-trace/report.md` opisują wynik.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 35. Higiena nazw narzędzi, ikony i `x-mcp-header` (P8)

`tools/list` przechodzi audyt nazw z rewizji 2026-07-28: 1–128 znaków, tylko
`A-Z a-z 0-9 _ - .`, unikalne. Tabelę generuje
`npx tsx scripts/tool-name-audit.mts --md docs/proof-p8/tool-names.md` z
prawdziwego `tools/list`. Dziś wszystkie 357 nazw przechodzi, więc nic nie
zmieniono; `AGENT_ENV_TOOL_ALIASES="stara=nova"` zostawia starą nazwę działającą
przez `tools/call` (ostrzeżenie w logu), a nowa nazwa jest jedyną w liście.

Każde narzędzie ma `title` (krótka etykieta; brakujące powstaje z nazwy) i
`icons`: trzy wpisy grupy — PNG 48×48, PNG 96×96 i SVG — pod
`${PUBLIC_BASE_URL}/icons/...`. Serwer ma dodatkowo dwie ikony (light/dark).
Ikony leży w `console/public/icons`; zestaw generuje `scripts/make-icons.py`
i razem waży poniżej 60 KB. 47 grup mapuje się na 12 glifów w
`agent-env-mcp-server/src/lib/tool-metadata.ts` (`GROUP_ICONS`).

`x-mcp-header` stoi tylko na dziewięciu narzędziach i tylko na parametrze,
który jest `string`/`integer`/`boolean`, nie jest wrażliwy i nadaje się do
routingu: `tool_search.group`, `tool_dispatch.tool`, `trace_query.tool`,
`trace_analyze.tool`, `artifact_list.tool`, `test_rerun_failed.runId`,
`workflow_runs.workflow_id`, `dojo_compare_runs.runAId`,
`sandbox_run.sandboxId`. Deklaracja przechodzi walidację przy budowaniu
`tools/list`; niepoprawna jest pomijana z wpisem w logu.

Era 2025 nie widzi ani `icons`, ani `x-mcp-header`: `buildMcpServerInstance`
dostaje `requestIsModern: false` z endpointu `/mcp` i wtedy tych pól nie ma w
odpowiedzi. Konsola pokazuje glif grupy (fallback: inicjały grupy) i `title`
jako etykietę główną; nazwa techniczna stoi pod nią. `GET /api/tools/catalog`
zwraca `title`, `icons` i `group`.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 36. Narzędzia do pull requestów (`pr_*`, A5)

Cztery narzędzia w nowej grupie `pr`: `pr_prepare`, `pr_create`, `pr_status`,
`pr_checks`. Grupa ma glif `git` z zestawu P8 (bez nowych plików) i celowo nie
wchodzi do profilu `coding`, żeby ten profil został w limicie 40 narzędzi
Cursora. Profil `full` widzi je od razu.

`pr_prepare` nic nie zapisuje. Czyta gałąź względem bazy (`origin/main`, dalej
`main`), listuje pliki z `+/-`, buduje propozycję tytułu i opisu, uruchamia
(na żądanie, `runGates: true`) szybkie bramki `typecheck`/`lint` i skanuje
zmienione pliki tekstowe do 512 KB: blok prywatnego klucza, klucz AWS, token
GitHub/Slack, przypisany sekret, `.env`, keystore, certyfikat, duże binarium.
`safeToCommit` jest `false`, gdy cokolwiek jest zablokowane.

`pr_create` wymaga `confirm: true` i `title`. Odmawia na `main`, `master` i
`nightly` (`PROTECTED_BRANCH`), powtarza skan przed `git add`, robi jeden
commit, pcha gałąź przez `--set-upstream` (nigdy `--force`) i otwiera PR przez
API GitHuba. Nie tworzy tagów, nie scala, nie publikuje. Gdy PR dla gałęzi już
istnieje, zwraca istniejący (`created: false`) z numerem i linkiem. Push jest
akcją nieodwracalną `git_push`, więc potrzebuje zgody operatora jak każdy inny
push (`pr_create` jest wpisany w tej akcji w rejestrze).

Token czytamy z `GITHUB_TOKEN` lub `GH_TOKEN`. Do gita idzie przez credential
helper w środowisku procesu, do API przez nagłówek `Authorization`; nie ma go w
linii poleceń, w odpowiedzi narzędzia ani w trace. Brak tokenu, brak zdalnego
`origin` i brak repozytorium GitHub dają jeden czytelny błąd ze stałym kodem
(`GITHUB_TOKEN_MISSING`, `NO_REMOTE`, `NO_GITHUB_REMOTE`). Serwer mówi po
angielsku, bo jego źródła przechodzą test „bez polskich znaków”; konsola pokazuje
ten sam kod w języku operatora (PL/EN/DE) na karcie błędu.
`AGENT_ENV_GITHUB_API` przestawia API na inny host (tak działa suita, bez sieci).

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 37. Wdrożenia konsoli (`deploy_*`, A6)

Trzy narzędzia w nowej grupie `deploy`: `deploy_plan`, `deploy_run`,
`deploy_status`. Grupa ma glif `net` z zestawu P8 (bez nowych plików) i celowo
nie wchodzi do profilu `coding`, żeby ten profil został w limicie 40 narzędzi
Cursora. Profil `full` widzi je od razu. `deploy_run` jest wpisany w akcję
nieodwracalną `deploy_run` w rejestrze, więc push i wdrożenie mają tę samą
zasadę: zgoda operatora albo brak akcji.

`deploy_plan` nic nie zmienia. Czyta gałąź, commit, trzy ostatnie commity,
czystość drzewa, wersję z `console/package.json`, `src/facts.ts` i
`src/product.ts` (czy spójne), runy CI dla tego commita (API GitHuba, gdy
`GITHUB_TOKEN` jest ustawiony), `wrangler.jsonc` (`assets.directory`, a gdy go
brak — `assetsDirectory` z `deploy.json`, bo plugin Vite Cloudflare zapisuje
tam folder), obecność sekretów (tylko `true`/`false`, bez wartości) oraz
`wrangler deploy --dry-run`. Na końcu lista blokad (`DIRTY_TREE`,
`VERSION_MISMATCH`, `NO_ASSETS_DIRECTORY`, `NO_WRANGLER_CONFIG`,
`MISSING_SECRETS`, `CI_RED`, `DRY_RUN_FAILED`) i jedno zdanie rekomendacji.

`deploy_run` wymaga `confirm: true` i planu z `deploy_plan`, który ma mniej niż
10 minut i ten sam commit co `HEAD` (`PLAN_STALE`, `PLAN_COMMIT_MISMATCH`).
Odmawia przy brudnym drzewie (`DIRTY_TREE` z listą plików) i bez
`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`. Potem robi `npm run build` w
`console/` i `wrangler deploy --config <wrangler.jsonc>`. Nigdy nie dodaje
`--force`, nie kasuje wdrożeń, nie tworzy tagów i nie rusza DNS ani domen.
Zwraca skrót logu bez sekretów, identyfikator wdrożenia i URL, a wynik dopisuje
do historii wdrożeń w `AGENT_ENV_HOME/deployments.jsonl`.

`deploy_status` czyta historię (czas, commit, wersja, wynik, URL, kto
potwierdził: `local` albo `agent`) i porównuje ją z wersją, którą teraz
odpowiada `https://your-server.example` (`/api/health`, dalej treść strony). Gdy w górze
jest starsza wersja niż w repo, zwraca `needsDeploy: true` i zdanie
„needs a deploy”.

Sekrety czytamy tylko ze środowiska: `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, `AGENV_UI_TOKEN`. W odpowiedziach, w logu i w historii
widać wyłącznie informację, czy zmienna jest ustawiona; wartości są maskowane
tak jak reszta repo, a proces `wrangler` dostaje je w środowisku, nie w linii
poleceń. Zmienne sterujące: `AGENT_ENV_DEPLOY_URL`,
`AGENT_ENV_DEPLOYMENTS_FILE`, `AGENT_ENV_WRANGLER_CONFIG`,
`AGENT_ENV_WRANGLER_CMD`, `AGENT_ENV_DEPLOY_REPO_ROOT`,
`AGENT_ENV_DEPLOY_PLAN_TTL_MS`, `AGENT_ENV_DEPLOY_LIVE_TIMEOUT_MS` (domyślnie
8000 ms, zakres 50–60000 ms — czas oczekiwania `deploy_status` na
`/api/health` i stronę). Test `console/tests/r8d-output-otel.test.ts` używa
lokalnego serwera-stubu zamiast `https://your-server.example`, nie ma progu
czasowego opartego na sieci, a osobna sekcja z serwerem, który nigdy nie
odpowiada, i limitem 120 ms sprawdza deterministycznie wynik
`live.reachable: false` i `needsDeploy: true`.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 38. Adresy `/.well-known/*` (P9)

Klient MCP czyta metadane, zanim zagada do `/mcp`. Wcześniej żadna trasa nie
pasowała, więc fallback statycznych zasobów oddawał stronę konsoli z kodem 200 —
dla klienta to sygnał „ten serwer mówi po OAuth”, a wpis w rejestrze przestawał
się zgadzać.

Trasy siedzą w `console/server.ts` przed `app.all('/mcp', ...)`:

| Ścieżka | Kod | Treść |
| --- | --- | --- |
| `/.well-known/oauth-protected-resource` | 200 | `resource` (`<base>/mcp`), `resource_name`, `authorization_servers` (`[<base>]`), `bearer_methods_supported` (`["header"]`), `scopes_supported` (`mcp:call`, `mcp:write`, `admin`), `oauth_supported` (`true`), `authentication`, `token_source` |
| `/.well-known/oauth-authorization-server` | 200 | `issuer`, `authorization_endpoint` (`<base>/authorize`), `token_endpoint` (`<base>/token`), `revocation_endpoint` (`<base>/oauth/revoke`), `registration_endpoint` (`<base>/oauth/register`), `client_id_metadata_document_supported` (`true` domyślnie, `false` po wyłączeniu CIMD), `scopes_supported`, `response_types_supported` (`["code"]`), `grant_types_supported` (`["authorization_code"]`; po włączeniu refresh dodatkowo `refresh_token`; po włączeniu ID-JAG dodatkowo `urn:ietf:params:oauth:grant-type:token-exchange` i `urn:ietf:params:oauth:grant-type:jwt-bearer`), `authorization_grant_profiles_supported` (`["urn:ietf:params:oauth:grant-profile:id-jag"]` tylko po włączeniu ID-JAG), `code_challenge_methods_supported` (`["S256"]`), `token_endpoint_auth_methods_supported` (`["none"]`), `oauth_supported` (`true`) |
| `/.well-known/mcp-server` | 200 | `name`, `version`, `transport`, `endpoint`, `auth`; po włączeniu `AGENT_ENV_SERVER_MANIFEST_SIGNING=1` dodatkowo `manifestFormat`, `toolsDigest`, `signature`, `keyId`, `algorithm`, `publicKeyPem`, `publicKeyFingerprint` (R138) |
| `/.well-known/mcp-registry-auth` | 200 | `serverName`, `version` |
| `/.well-known/mcp-setup.json` | 200 | `version: 1`, `server` (`name`, `version`, `endpoint` z `?profile=gateway`, `transport`), `headers`, `auth` (OAuth 2.1, `resource_metadata`, `scope`/`defaultScope` = `mcp:call`, `scopes`, `adminByDefault: false`, awaryjny `bearerHeader`), `profile`, `resources` (`agentenv://setup`, `agentenv://manual`), `next`; ten sam kontrakt `Accept`/`ETag`/`304`/`406`/CORS co karta i katalog, `Cache-Control: public, max-age=3600` (R144) |
| `/.well-known/ai-catalog.json` | 200 | `specVersion: "0.9"`, `_meta` połączenia, `entries[]` z `identifier`, `type`, `url`, `displayName`, `description`, `version`, `publisher` (`identifier` = `https://github.com/LukaszZAtos/mcp-aio`, `displayName` = `LukaszZAtos`), `digest` = `sha256:<hex>` z dokładnych bajtów `/server-card`; przy `AGENT_ENV_SERVER_MANIFEST_SIGNING=1` dodatkowo `trustManifests` z `contributor`, `subject` i podpisem R138 (R151) |
| inne `/.well-known/*` | 404 | `{"error":"not_found"}` |

Każda odpowiedź z `sendWellKnown` ma `Content-Type: application/json; charset=utf-8` i
`Cache-Control: public, max-age=300`; karta, katalog, agent-feedback i
`mcp-setup.json` mają `max-age=3600` i `ETag`. Żadna nie wymaga tokenu i nie
zapisuje wpisu w logu błędów. `/.well-known/mcp-setup.json` jest równy
`remediation.url` z 401 `authorizationDenial` na `/mcp` i `/api/mcp/elevate`,
ma wskaźnik w karcie `_meta["io.github.LukaszZAtos/setup"]` i ten sam przepis
zwraca zasób `agentenv://setup`; dokument nie zawiera tokenów, listy narzędzi
ani nazw hostów. Nazwa i wersja pochodzą z `src/facts.ts` przez
`console/src/server/well-known.ts`; `console/package.json` jest tylko zapasem,
gdy konsola działa poza repozytorium.

### Podpisany manifest serwera (R138, L7)

Opcjonalny podpis Ed25519 nad kanonicznym JSON-em, domyślnie wyłączony
(`AGENT_ENV_SERVER_MANIFEST_SIGNING=0`; `1`/`true`/`yes` włącza). Po włączeniu
`/server-card` i `/.well-known/mcp-server` publikują obok dotychczasowej treści
te same pola: `manifestFormat` (`mcp-aio.server-manifest.v1`), `toolsDigest`
(ten sam SHA-256 definicji narzędzi co dziś, równy `server/discover` profilu
`full`), `signature` (Ed25519 base64url nad payloadem
`{"format":"mcp-aio.server-manifest.v1","serverName":"io.github.LukaszZAtos/agent-env","serverVersion":"<wersja>","toolsDigest":"<hex>"}`
w kanonicznym JSON), `keyId`, `algorithm` (`Ed25519`), `publicKeyPem` i
`publicKeyFingerprint`. Klucz to istniejący zaszyfrowany klucz
snapshotów/checkpointów/audytu (`SnapshotStore.signCanonicalPayload`);
prywatna część nigdy nie opuszcza serwera ani nie trafia do logów, a błąd
podpisywania daje `500 {"error":"manifest_signing_failed"}` bez szczegółów.
Bez flagi dokumenty są bajt w bajt jak dotychczas (brak pól podpisu i
`toolsDigest`).

**Tryb „strict” to zalecenie dla klienta/agenta, nie wymóg MCP i nie reguła
serwera.** Klient przypina zaufany `keyId` + `publicKeyPem` poza pasmem,
weryfikuje podpis i format, odrzuca manifest bez ważnego podpisu, a po
zmianie `toolsDigest` (np. po zmianie opisu narzędzia) blokuje narzędzia i
prosi użytkownika o ponowną zgodę na nowy zestaw definicji. Szczegóły,
przykład payloadu, kod weryfikacji i zastrzeżenie o SEP-3140 są w
[server-card.md](server-card.md#podpisany-manifest-serwera-r138-l7). Testy w
`console/tests/server-card.test.ts` (bez nowej suity) pokrywają ważny i
błędny podpis, zmianę digestu, brak podpisu przy wyłączonej fladze i brak
prywatnego klucza w logach.

### AI Catalog v0.9: poziomy, digest i Trust Manifest (R151)

AI Catalog v0.9 (RC) ma poziomy **Minimal** (`identifier`, `type`, `url`),
**Discoverable** (dodatkowo `displayName`, `description`, `version`,
`publisher`, `digest`) i **Trusted** (dodatkowo `trustManifests` z podpisem).
Nasz katalog jest na poziomie Discoverable: `version` to wersja produktu,
`publisher.identifier` to stały adres repozytorium
`https://github.com/LukaszZAtos/mcp-aio` z `displayName` `LukaszZAtos` (bez
wymyślonego `did`), a `digest` to `sha256:<hex>` policzony z dokładnych bajtów
odpowiedzi `GET /server-card` (zależnych od publicznego `baseUrl`, więc inny
dla każdego hosta). Katalog nie ma `updatedAt`, więc `ETag`/`304` są stabilne.

Przy włączonym R138 (`AGENT_ENV_SERVER_MANIFEST_SIGNING=1`) wpis dostaje
`trustManifests` z `contributor`, `subject` (`identifier`, `type`, `version`,
`digest`) i polami podpisu R138 (`manifestFormat`, `toolsDigest`, `signature`,
`keyId`, `algorithm`, `publicKeyPem`, `publicKeyFingerprint`). To podpis
Ed25519 nad kanonicznym payloadem R138, nie JWS. Manifest jest tylko
deklaracją, dopóki klient nie sprawdzi podpisu zaufanym kluczem; przy
wyłączonym R138 pole `trustManifests` nie występuje. Szczegóły i przykład w
[server-card.md](server-card.md#ai-catalog-v09-wydawca-wersja-digest-i-trust-manifest-r151).

### Połączenie klienta: OAuth 2.1 albo token operatora

Serwer OAuth 2.1 działa w konsoli (`console/src/server/oauth.ts`, trasy w `console/server.ts`). Metadane opisują ten sam przepływ, który obsługują trasy: `scopes_supported` pochodzi z jednego rejestru `MCP_SCOPES` w `console/agent-env-mcp-server/src/store/tokens.ts` (rozszerzonego do `SCOPES`), więc walidacja tokenów, egzekwowanie i oba pliki `/.well-known/*` czytają tę samą listę. `oauth_supported: true` pojawia się tylko dlatego, że przepływ od `/authorize` do wywołania narzędzia jest pokryty testem `console/tests/oauth-discovery.test.ts`.

**Przepływ OAuth u klienta:**

1. Klient czyta `/.well-known/oauth-protected-resource` (`resource`: `<base>/mcp`, `authorization_servers`: `[<base>]`) i `/.well-known/oauth-authorization-server` (prawdziwe `authorization_endpoint`, `token_endpoint`, `revocation_endpoint`, `registration_endpoint`, `scopes_supported`, `S256`, `authorization_code`, `code`; `refresh_token` tylko przy włączonym refresh).
2. `POST /oauth/register` (RFC 7591): klient publiczny bez `client_secret`, 1–5 adresów `redirect_uris` z dokładnym dopasowaniem (wyjątek R169: dla `http://` na loopback `localhost`, `127.0.0.1` albo `[::1]` port może się różnić między rejestracją a żądaniem — patrz akapit o loopback poniżej); dozwolone są tylko `https://` albo `http://` na loopback (`localhost`, `127.0.0.1`, `[::1]`), bez fragmentów i wieloznaczników. Opcjonalne `application_type` jest walidowane: `native` wymaga wyłącznie loopback `http://`, `web` wyłącznie `https://`; starsi klienci bez tego pola są nadal przyjmowani. CIMD zostaje domyślne, DCR jest fallbackiem. Rejestracja ma limit `AGENT_ENV_OAUTH_MAX_CLIENTS` (domyślnie 50) i limit 10 rejestracji na 15 minut z jednego IP; klienci są w pliku `oauth-clients.json` w katalogu `AGENT_ENV_HOME` (zapis atomowy z blokadą). Po osiągnięciu limitu odpowiedź to 429 `too_many_clients`.
3. `GET /authorize` wymaga `response_type=code`, znanego `client_id`, `redirect_uri` dokładnie z listy klienta, `state` (1–512 bezpiecznych znaków), `code_challenge` oraz `code_challenge_method=S256`. `resource`, jeśli podany, musi być równe `<base>/mcp`; inne wartości dają `invalid_target`. Błędny `client_id` albo `redirect_uri` kończy się odpowiedzią 400 i nigdy nie przekierowuje (brak otwartego przekierowania); dla klienta z `client_id` będącym adresem URL to JSON `{"error":"invalid_client"}` albo `{"error":"invalid_request"}` bez szczegółów.
4. Dla pierwszego połączenia konsola pokazuje **jeden ekran zgody**: nazwę i `client_id` klienta, `redirect_uri`, `resource`, listę żądanych zakresów z opisem, pole hasła operatora (hasło konsoli albo token z `admin`) oraz przyciski **Approve** / **Deny**. Po poprawnym haśle ten sam `POST /oauth/login` od razu wykonuje decyzję (kod albo `access_denied`); błędne hasło daje 401 i nie ustawia ciasteczka. Gdy ciasteczko sesji operatora jest już ważne, strona zgody pokazuje tylko klienta, `redirect_uri`, zakresy i **Approve** / **Deny**. Wyzwanie 401 prosi wyłącznie o `scope="mcp:call"`, więc host z samym URL-em nie żąda `admin` ani `mcp:write`; jeśli klient sam poprosi o `admin`, nadal wymagany jest osobny checkbox „I understand…” i bez niego zgoda jest odrzucana — `admin` nigdy nie jest dodawany po cichu. Decyzja to ten sam origin `POST` z dotychczasowymi nagłówkami CSRF/clickjacking, limitami prób i bez automatycznej zgody. Odmowa wraca do klienta z `error=access_denied` i oryginalnym `state`. Sesja zgody to ciasteczko `HttpOnly`, `SameSite=Lax`, `Secure` pod HTTPS, związane z konkretnym żądaniem autoryzacji.
5. Zgoda tworzy kod `code_...` ważny 60 sekund i jednorazowy, przekierowuje na zarejestrowany `redirect_uri` z `code` i `state`.
6. `POST /token` (form-urlencoded) przyjmuje `grant_type=authorization_code`, `code`, `redirect_uri` (musi być ten sam co w kodzie), `client_id` i `code_verifier`. Serwer sprawdza S256, zużywa kod przy pierwszej próbie (także przy błędnym `code_verifier`) i zwraca `access_token` (`aenv_...`), `token_type: "Bearer"`, `scope` i `expires_in`; nagłówki mają `Cache-Control: no-store`. Token z `authorization_code` ma jawny TTL `AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS` (domyślnie 3600 s) i po jego upływie jest odrzucany; tokeny operatora z `POST /api/tokens` bez `expiresInDays` działają bez zmian. Brak `client_secret` w kliencie publicznym. Token to zwykły rekord `TokenStore` z etykietą `oauth:<nazwa klienta>` i tylko zatwierdzonymi zakresami, więc widnieje w konsoli, podlega tym samym limitom i można go unieważnić przez `DELETE /api/tokens/:id` albo `POST /oauth/revoke`.

**Cykl życia tokenu: refresh i rewokacja (R131):** `grant_type=refresh_token` jest domyślnie **wyłączony** (`AGENT_ENV_OAUTH_REFRESH_ENABLED=0`), więc starsi klienci i dotychczasowe testy widzą te same metadane (`grant_types_supported: ["authorization_code"]`). Po ustawieniu `AGENT_ENV_OAUTH_REFRESH_ENABLED=1` wymiana kodu zwraca dodatkowo `refresh_token` (`rt_...`), a metadane ogłaszają `refresh_token`. Refresh działa wyłącznie z tym samym `client_id`, `resource` i zakresem mieszczącym się w pierwotnych zakresach (żądanie może go tylko zawęzić); niezgodność `client_id` daje generyczne 400 `invalid_grant`, zły `resource` 400 `invalid_target`, szerszy `scope` 400 `invalid_scope`. Każda wymiana rotuje refresh token: stary wpis dostaje `usedAt`, nowy trafia do tej samej rodziny; ponowne użycie starego tokenu unieważnia całą rodzinę (wszystkie refresh tokeny i powiązane tokeny w `TokenStore`) i zwraca generyczne 400 `invalid_grant`. W `oauth-state.json` są wyłącznie klucze `sha256(refresh_token)` i metadane (`familyId`, `clientId`, `resource`, `scopes`, `operator`, `accessTokenId`, `expiresAt`, `usedAt`, `revokedAt`), bez surowych refresh tokenów; kategoria `refreshTokens` ma TTL `AGENT_ENV_OAUTH_REFRESH_TOKEN_TTL_SECONDS` (domyślnie 30 dni) i limit 2000 wpisów. Refresh używa tej samej blokady plikowej `withLock` co ID-JAG/DPoP, więc dwie repliki na jednym katalogu `AGENT_ENV_HOME` widzą jedną rodzinę i przy równoległej wymianie tylko jedna kończy się 200, a druga wyzwala unieważnienie rodziny.

**RFC 7009 `POST /oauth/revoke`:** przyjmuje form-urlencoded `client_id` i `token`; brak pola daje 400 `invalid_request`, a nieznany token lub nieznany klient zawsze 200 z `Cache-Control: no-store` (bez wycieku). Klient poufny (`client_secret_basic`, `client_secret_post`, `private_key_jwt`) musi przejść uwierzytelnienie jak na `/token` (R176); brak sekretu/asercji lub cudzy klient daje 401 `invalid_client`, a klient publiczny `none` nadal używa samego `client_id`. Endpoint ma limit `RATE_WINDOWS.revoke` (60 żądań na 5 minut na klucz klienta; po wyczerpaniu 429 `rate_limited` z `Retry-After`). Token dostępu wydany przez OAuth ma zapis właściciela (`accessTokenOwners`: `clientId` i `expiresAt` w `oauth-state.json`, bez surowego tokenu); rewokacja access tokenu działa tylko dla klienta, który go dostał (`ownerClientId === clientId`), a token bez powiązania jest traktowany jak cudzy (200 bez efektu). Dla tokenów z rodziną refresh zostaje wiązanie `clientId` w rodzinie. Rewokacja refresh tokenu unieważnia jego rodzinę i powiązane tokeny; rewokacja własnego access tokenu unieważnia ten token i powiązaną rodzinę refresh. `DELETE /api/tokens/:id`, rotacja/unieważnienie tokenu agenta oraz wylogowanie w konsoli (`/api/auth/logout`, także sesja z tokenem OAuth) unieważniają powiązane refresh tokeny. Błędy i audyt nie zawierają surowych tokenów. Test `console/tests/oauth-discovery.test.ts` sprawdza TTL, refresh happy path i rotację, replay całej rodziny, wiązanie `client_id`/`resource`/zakresu, dwie repliki (sekwencyjnie i wyścig), uwierzytelnienie i właściciela na `/oauth/revoke`, limit 429, unieważnienie w `TokenStore`, wylogowanie oraz brak wycieku tokenów.

| Zmienna cyklu życia | Domyślnie | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS` | `3600` | TTL tokenu z `authorization_code` w sekundach; odpowiedź `/token` zawiera `expires_in`, a po TTL token jest odrzucany. Nie dotyczy tokenów operatora. |
| `AGENT_ENV_OAUTH_REFRESH_ENABLED` | `0` | Wyłącznik `grant_type=refresh_token`: `0`/`false`/`off` daje `unsupported_grant_type` i ukrywa `refresh_token` w metadanych; `1` włącza rotowany refresh. |
| `AGENT_ENV_OAUTH_REFRESH_TOKEN_TTL_SECONDS` | `2592000` | TTL refresh tokenu w sekundach (domyślnie 30 dni); wygasłe wpisy są usuwane przy odczycie i zapisie. |
| `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED` | `0` | Wyłącznik `grant_type=client_credentials`: `0`/`false`/`off` daje `unsupported_grant_type` i nie zmienia metadanych; `1` włącza grant, metody `client_secret_basic`, `client_secret_post` i `private_key_jwt`, pole `token_endpoint_auth_signing_alg_values_supported: ["ES256", "RS256"]` oraz rozszerzenie `io.modelcontextprotocol/oauth-client-credentials` w `server/discover` i Server Card. |

**OAuth Client Credentials dla maszyn (R136):** `grant_type=client_credentials` (RFC 6749 §4.4) jest domyślnie wyłączony (`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=0`); wtedy `/token` zwraca 400 `unsupported_grant_type`, a metadane nie zawierają grantu, nowych metod ani listy algorytmów. Po ustawieniu `1` metadane dodają `client_credentials` do `grant_types_supported`, `token_endpoint_auth_methods_supported` = `["none", "client_secret_basic", "client_secret_post", "private_key_jwt"]` oraz `token_endpoint_auth_signing_alg_values_supported` = `["ES256", "RS256"]` (dokładnie algorytmy przyjmowane przez asercje `private_key_jwt`). **R185:** przy włączonym grantcie `server/discover` i `remotes[].extensionsInfo` Server Card ogłaszają też `io.modelcontextprotocol/oauth-client-credentials: {}`; przy wyłączonym ten wpis i pole algorytmów znikają, a metadane i discover są bez zmian. Przykłady klientów: Kiro CLI 3.10.1+ (`kiro-cli mcp add --name mcp-aio --url <url> --oauth-mode client-credentials --oauth-client-id <id> --oauth-issuer <issuer>`, sekret w `/mcp`; szczegóły w `docs/hosts/kiro.md`) oraz GitHub Copilot CLI 1.0.124+ (szczegóły w `docs/hosts/copilot-cli.md`). MCP Inspector 2.19.0/2.20.0 nie obsługuje grantu `client_credentials` (ma DPoP i EMA/`private_key_jwt`); szczegóły i era protokołu w `docs/hosts/inspector.md`. Klient maszynowy to wpis w `oauth-clients.json` z `client_id`, opcjonalnym `client_name`, `token_endpoint_auth_method`, `client_secret_hash` (wyłącznie SHA-256 hex, nigdy surowy sekret) albo `jwks` (klucze publiczne), `scopes` (domyślnie `["mcp:call"]`; `admin` tylko gdy wpis jawnie go zawiera), `enabled` (domyślnie `true`) i opcjonalnie `resource` = `<base>/mcp`. `client_secret_basic` i `client_secret_post` porównują hash w stałym czasie; `private_key_jwt` (RFC 7523) przyjmuje JWT `ES256`/`RS256` z `iss`=`sub`=`client_id`, `aud`=issuer (albo tablica z issuerem), `exp`, opcjonalnymi `nbf`/`iat` i jednorazowym `jti` (replay w `oauth-state.json` pod `clientAssertionReplay` z tą samą blokadą `withLock`). Nie ma zgody użytkownika; żądany `resource` musi być `<base>/mcp` (inaczej 400 `invalid_target`), `scope` może tylko zawęzić zakres wpisu (inaczej 400 `invalid_scope`), a zły sekret/klucz, wyłączony lub nieznany klient dają 401 `invalid_client` bez szczegółów. Wydany token to zwykły rekord `TokenStore` (etykieta `client_credentials:<client_id>`) z TTL `AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS` i bez `refresh_token`; unieważnia go `POST /oauth/revoke` i `DELETE /api/tokens/:id`. Każda próba trafia do trace jako `oauth_client_credentials` z 16-znakowym skrótem `clientIdHash`, wynikiem, powodem, metodą i zakresami, bez sekretów, asercji i tokenów. Test w `console/tests/oauth-discovery.test.ts` pokrywa flagę, wszystkie trzy metody, zawężanie zakresów, `resource`, TTL, rewokację, dwie repliki, replay `jti` i brak wycieków.

**Limity prób i trwały stan:** `/authorize`, `/oauth/login`, `/oauth/consent` i `/token` mają własne limity (60 żądań na 5 minut dla `/authorize`, `/oauth/consent`, `/token`; 20 na 5 minut dla `/oauth/login`; 10 rejestracji na 15 minut dla `/oauth/register`); po przekroczeniu odpowiedź to 429 z `Retry-After`. Oczekujące zgody, kody autoryzacji, sesje logowania operatora i liczniki limitów są w pliku `oauth-state.json` w katalogu `AGENT_ENV_HOME`, obok `oauth-clients.json`. Każda zmiana idzie przez jedną blokadę plikową (`withLock`), zapis jest atomowy (`writeFileAtomic`, tryb `0600`), a kody, tokeny sesji i refresh tokeny są przechowywane wyłącznie jako skróty SHA-256. TTL: zgoda 10 minut, kod 60 sekund, sesja operatora 15 minut (ciastko ma `Max-Age=900`), refresh 30 dni, okna limitów 5 albo 15 minut. Wygasłe wpisy są czyszczone przy każdym odczycie i zapisie; kategorie mają limity 200 zgód, 500 kodów, 200 sesji, 2000 liczników, 2000 refresh tokenów i 2000 wpisów `clientAssertionReplay`, a cały plik jest przycinany poniżej 1 MB przez usuwanie najstarszych wpisów. Restart procesu nie przerywa logowania: nowy proces na tym samym katalogu kończy zgodę i wymianę kodu. Druga replika na tym samym katalogu widzi ten sam pending, tę samą sesję i ten sam kod; kod jest usuwany w blokadzie przed weryfikacją PKCE, więc gdy dwie repliki odbiorą go w tej samej chwili, tylko jedna dostanie 200, a druga 400 `invalid_grant`. Test `console/tests/oauth-discovery.test.ts` zabija proces po logowaniu i po zgodzie (trzy procesy na jednym katalogu), uruchamia dwie repliki i ściga się o jeden kod, a osobno sprawdza TTL, czyszczenie, tryb pliku i limit 1 MB na podstawionym zegarze. Ograniczenie: blokada jest lokalną blokadą systemu plików (`open` z `O_EXCL`); repliki muszą współdzielić katalog `AGENT_ENV_HOME` na jednym hoście albo na systemie plików, który poprawnie obsługuje taką blokadę. Osobne hosty bez współdzielonego katalogu wymagają zewnętrznego magazynu stanu. Tokeny w logach są maskowane przez istniejące funkcje redakcji; endpoint `/token` zwraca świeży token tylko w odpowiedzi.

**CIMD obok DCR (R108, R166):** `client_id` może być adresem HTTPS z niepustą ścieżką (bez danych logowania, query, fragmentu i segmentów `.`/`..`); wtedy serwer pobiera dokument JSON z tego adresu (bez DCR, bez zapisu w `oauth-clients.json`). Dokument musi mieć `Content-Type` JSON, co najwyżej 5 KiB i status 200; `client_id` w dokumencie musi być identyczny z adresem, `client_name` jest wymagane, `redirect_uris` ma 1–10 bezpiecznych adresów (HTTPS albo HTTP loopback; dla HTTP loopback port może się różnić od zarejestrowanego, R169), `grant_types` może zawierać tylko `authorization_code`, `response_types` tylko `code`, a `token_endpoint_auth_method` i `token_endpoint_auth_methods_supported` przyjmują `none` albo `private_key_jwt`; `client_secret` jest odrzucany. Pobranie idzie wyłącznie po HTTPS, bez podążania za przekierowaniami (3xx to błąd), z przypiętym adresem DNS po sprawdzeniu, że żaden wynik nie jest prywatny, loopback, link-local ani metadata (blokada m.in. `localhost`, `*.local`, `169.254.169.254`, `fd00:ec2::254`), z timeoutem i limitem rozmiaru. Błędy pobrania lub walidacji zwracają 400 `invalid_client` (albo `invalid_request` dla niezgodnego `redirect_uri`) bez adresów i powodów w treści; zgoda, strona logowania i wymiana tokenu działają tak samo jak dla DCR. DCR (`POST /oauth/register`) zostaje jako fallback. Metadane `/.well-known/oauth-authorization-server` ogłaszają `client_id_metadata_document_supported` (`true` domyślnie; `AGENT_ENV_OAUTH_CIMD_ENABLED=0` wyłącza CIMD i daje `false`, a DCR nadal działa).

**Loopback `redirect_uri` z dowolnym portem (R169, L2 z rundy 18):** dla natywnych klientów (RFC 8252 §7.3) serwer akceptuje dowolny port w `http://` na loopback (`127.0.0.1`, `[::1]`, `localhost`), także wtedy, gdy w DCR albo w dokumencie CIMD zarejestrowano URI bez portu lub z innym portem. Wspólny predykat `redirectUriMatches` (w `console/src/server/oauth.ts`) sprawdza wtedy protokół `http:`, znormalizowany host loopback (IPv6 po normalizacji URL, np. `[0:0:0:0:0:0:0:1]` = `[::1]`), ścieżkę i dokładny query; ignoruje wyłącznie port. Host loopback musi się zgadzać co do wartości (`127.0.0.1` ≠ `localhost`), a klient z `application_type: web` nie dostaje wyjątku portu. Dla `https:`, innych hostów oraz innej ścieżki/query dopasowanie jest nadal dokładne (string), więc np. `https://app.example:444/callback` nie pasuje do `https://app.example/callback`. PKCE S256 jest wymagane bez zmian; kod autoryzacji jest nadal związany z dokładnym `redirect_uri` z żądania (z portem klienta), więc wymiana tokenu na innym porcie daje `invalid_grant`, a strona logowania/zgody i przekierowanie pokazują dokładny URI klienta. Predykat działa tak samo dla DCR i dla `redirect_uris` z dokumentu CIMD; `validRedirectUri` dla HTTPS, `iss`, DPoP i polityka CIMD (cache, `private_key_jwt`) się nie zmieniają.

**CIMD z `private_key_jwt` (R166, L5):** dokument CIMD może wybrać `token_endpoint_auth_method: "private_key_jwt"` zamiast `none`. Wtedy musi podać `jwks` (klucze publiczne RSA/EC w dokumencie, maks. 20, pola prywatne są odrzucane przy kopiowaniu) albo `jwks_uri` (HTTPS, publiczny host, ten sam strażnik SSRF co dokument: bez przekierowań, z przypiętym DNS, blokadą prywatnych/loopback/link-local/metadata adresów, timeoutem i limitem 5 KiB). `jwks_uri` jest pobierane przy pobieraniu dokumentu; błąd pobrania lub walidacji JWKS daje `invalid_client`. Taki klient przechodzi normalną zgodę, a przy `POST /token` dla `authorization_code` i `refresh_token` musi się uwierzytelnić `client_assertion` (RFC 7523, `client_assertion_type` = `urn:ietf:params:oauth:client-assertion-type:jwt-bearer`, JWT `ES256`/`RS256` z `iss`=`sub`=`client_id`, `aud` = issuer, `exp`, opcjonalnie `nbf`/`iat`, jednorazowy `jti`, `kid` wskazujący klucz z JWKS); weryfikacja i replay są te same co dla zarejestrowanych klientów maszynowych w `client_credentials`. Brak lub zły `client_assertion`, zły klucz albo powtórzony `jti` daje 401 `invalid_client` bez szczegółów. Klienci CIMD z `none` działają bez zmian, DCR nadal przyjmuje tylko `none`, a wartość `client_id_metadata_document_supported` się nie zmienia.

**Cache CIMD a nagłówki HTTP (R166, L5):** dokumenty CIMD są nadal cache'owane w pamięci procesu według adresu `client_id` (maks. 100 wpisów, LRU), ale TTL wynika teraz także z odpowiedzi HTTP. Obowiązuje minimum z polityki `AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS` (twarde maksimum), `Cache-Control: max-age` i `Expires` (czas do wygaśnięcia). `Cache-Control: no-store` albo `no-cache` oznacza, że dokument jest użyty raz i nie trafia do cache; `Expires` w przeszłości, zły `max-age` albo zły `Expires` również nie pozwalają na cache (zły nagłówek nie wyłącza polityki ani nie znosi limitu wpisów — ignorowany jest tylko nieznany dyrektywa, a wartość nadal ogranicza polityka). Krótszy `max-age` lub `Expires` skraca wpis poniżej polityki; dłuższy nigdy jej nie przekracza. Limit 5 KiB, timeout i blokada SSRF bez zmian. Zmiana `redirect_uris` u klienta jest więc widoczna nie później niż po `max-age`/`Expires`/TTL polityki, a przy `no-store` od razu przy następnym żądaniu.

| Zmienna CIMD | Domyślnie | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_OAUTH_CIMD_ENABLED` | `1` | Wyłącznik CIMD: `0`/`false`/`off` wyłącza pobieranie dokumentów i ustawia `client_id_metadata_document_supported: false`; DCR zostaje. |
| `AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP` | `0` | Tylko do testów: pozwala pobierać dokument po `http://` (produkcja wymaga HTTPS). |
| `AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE` | `0` | Tylko do testów: pozwala łączyć się z loopback i siecią prywatną; blokada metadanych chmury i przekierowań zostaje. |
| `AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS` | `3000` | Limit czasu jednego pobrania dokumentu w ms. |
| `AGENT_ENV_OAUTH_CIMD_MAX_BYTES` | `5120` | Maksymalny rozmiar dokumentu i pobieranego `jwks_uri` w bajtach. |
| `AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS` | `300000` | Maksymalny TTL wpisu w pamięci (ms); `Cache-Control`/`Expires` mogą go tylko skrócić. |
| `AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES` | `100` | Maksymalna liczba klientów CIMD w cache (LRU). |

Ta sama tabela, flaga `client_id_metadata_document_supported: true` i zasady CIMD są pokazane w karcie OAuth w sekcji `#start` strony produktu (R113) w sześciu językach; źródłem dla strony są ten dokument, `console/docs/hosts/README.md` i `console/CHANGELOG.md`.

**Enterprise-Managed Authorization / ID-JAG (R115):** domyślnie wyłączona wymiana tokenu dla zaufanego IdP. Po ustawieniu `AGENT_ENV_OAUTH_IDJAG_ENABLED=1` endpoint `POST /token` przyjmuje `grant_type=urn:ietf:params:oauth:grant-type:token-exchange` z `subject_token` (ID-JAG) i `subject_token_type=urn:ietf:params:oauth:token-type:id-jag` oraz, zgodnie z profilem Enterprise-Managed Authorization, `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` z `assertion` (ID-JAG). Klient musi być zarejestrowany przez DCR albo mieć poprawny dokument CIMD w `client_id`; brak lub nieznany klient daje generyczne 400 `invalid_client`. `scope` w żądaniu może tylko zawęzić zakres z tokenu; `admin` nie jest mapowany. Nieznany `iss`, zły `aud`, wygasły token, `nbf`/`iat` z przyszłości, zły podpis, powtórzony `jti` albo zakres szerszy niż mapowanie dają generyczne 400 `invalid_grant` (brakujące lub błędne pola żądania: 400 `invalid_request`), bez adresów, issuerów i szczegółów wewnętrznych. Po wyłączeniu `AGENT_ENV_OAUTH_IDJAG_ENABLED=0` oba granty wracają do `unsupported_grant_type`, a metadane nie ogłaszają profilu ID-JAG.

Walidacja ID-JAG: tylko JWT podpisane algorytmami asymetrycznymi `RS256` albo `ES256` (żadnego `none` ani `HS*`), `kid` musi wskazywać klucz z JWKS zaufanego issuera, `iss` musi być na liście `AGENT_ENV_OAUTH_IDJAG_ISSUERS`, `aud` musi zawierać oczekiwany audience (`AGENT_ENV_OAUTH_IDJAG_AUDIENCE`, domyślnie issuer zasobu, czyli `<base>`), `exp`/`nbf`/`iat` są sprawdzane z tolerancją `AGENT_ENV_OAUTH_IDJAG_CLOCK_SKEW_SECONDS`, a `jti` i `sub` są wymagane. JWKS jest pobierany wyłącznie z HTTPS (albo z `AGENT_ENV_OAUTH_IDJAG_JWKS_URL`, jednego adresu lub listy par `issuer=url`, a bez niego z `<issuer>/.well-known/jwks.json`) z tymi samymi twardymi regułami co CIMD: bez przekierowań, z przypiętym DNS i blokadą adresów prywatnych, loopback, link-local i metadanych chmury, timeoutem, limitem rozmiaru oraz cache w pamięci z TTL i limitem wpisów (LRU). `jti` jest jednorazowe w obrębie TTL tokenu: skrót `sha256(iss + jti)` trafia do `oauth-state.json` pod wspólną blokadą, więc dwie repliki nie przyjmą tego samego ID-JAG, a wpis wygasa razem z tokenem; kategoria ma limit 2000 wpisów i jest przycinana wraz z całym plikiem poniżej 1 MB.

Zakresy z claimu `scope` (albo `scp`) są mapowane tylko na istniejące scope'y: `mcp:call`, `mcp:write`, istniejące scope'y konsoli (np. `memory:read`, `traces:read`, `skills:read`, `agents:read`) bezpośrednio albo z prefiksem `console:` (np. `console:traces:read`), a `console:*` obejmuje wszystkie scope'y konsoli poza MCP; `admin` jest odrzucany. Każdy nieznany zakres odrzuca cały token. Wydany token to zwykły rekord `TokenStore` (`aenv_...`, etykieta `idjag:<nazwa klienta>`) z zakresem będącym przecięciem mapowania i żądanego `scope`, widoczny w liście tokenów i unieważnialny przez `DELETE /api/tokens/:id`; jego TTL to minimum z `exp` ID-JAG i polityki serwera `AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS`. Odpowiedź token-exchange zawiera `issued_token_type: urn:ietf:params:oauth:token-type:access_token`, `access_token`, `token_type: Bearer`, `scope` i `expires_in`. Każda próba wymiany (także odrzucona) trafia do istniejącego trace jako zdarzenie `oauth_idjag` z `iss`, `sub`, skrótem `jti` (16 znaków hex), mapowanymi zakresami i wynikiem; token, podpis i sekrety nigdy nie trafiają do trace.

| Zmienna ID-JAG | Domyślnie | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_OAUTH_IDJAG_ENABLED` | `0` | Wyłącznik wymiany ID-JAG; `0`/`false`/`off` zostawia tylko `authorization_code` i `unsupported_grant_type` dla obu grantów ID-JAG. |
| `AGENT_ENV_OAUTH_IDJAG_ISSUERS` | puste | Lista zaufanych issuerów ID-JAG (rozdzielana przecinkami lub spacjami); dokładne dopasowanie `iss`. |
| `AGENT_ENV_OAUTH_IDJAG_AUDIENCE` | issuer zasobu (`<base>`) | Oczekiwany claim `aud`; puste oznacza issuer zasobu z metadanych. |
| `AGENT_ENV_OAUTH_IDJAG_JWKS_URL` | puste (`<issuer>/.well-known/jwks.json`) | Adres JWKS (HTTPS) albo lista par `issuer=url`; pobierany z regułami SSRF jak CIMD. |
| `AGENT_ENV_OAUTH_IDJAG_CLOCK_SKEW_SECONDS` | `30` | Tolerancja zegara dla `exp`/`nbf`/`iat` w sekundach (`0` wyłącza tolerancję). |
| `AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS` | `3600` | Górny TTL wydanego tokenu z polityki serwera; `exp` ID-JAG zawsze może go tylko skrócić. |
| `AGENT_ENV_OAUTH_IDJAG_CACHE_TTL_MS` | `300000` | TTL cache JWKS w ms. |
| `AGENT_ENV_OAUTH_IDJAG_CACHE_MAX_ENTRIES` | `20` | Maksymalna liczba wpisów JWKS w cache (LRU). |
| `AGENT_ENV_OAUTH_IDJAG_TIMEOUT_MS` | `3000` | Limit czasu pobrania JWKS w ms. |
| `AGENT_ENV_OAUTH_IDJAG_MAX_BYTES` | `65536` | Maksymalny rozmiar dokumentu JWKS w bajtach. |
| `AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP` | `0` | Tylko do testów: pozwala pobierać JWKS po `http://` (produkcja wymaga HTTPS). |
| `AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE` | `0` | Tylko do testów: pozwala łączyć się z loopback i siecią prywatną; link-local, metadane chmury i przekierowania zostają zablokowane. |

Metadane `/.well-known/oauth-authorization-server` ogłaszają profil ID-JAG tylko wtedy, gdy `AGENT_ENV_OAUTH_IDJAG_ENABLED=1`: `grant_types_supported` zawiera wtedy `authorization_code`, `urn:ietf:params:oauth:grant-type:token-exchange` i `urn:ietf:params:oauth:grant-type:jwt-bearer`, a `authorization_grant_profiles_supported` zawiera `urn:ietf:params:oauth:grant-profile:id-jag`. Nagłówek i tabela zmiennych są pokryte testami w `console/tests/oauth-discovery.test.ts` (bez nowej suity, nadal 88 suit); CIMD i DCR pozostają bez zmian i działają równolegle.

**DPoP dla wszystkich grantów OAuth (R122, R145):** opcjonalne wiązanie tokenu z kluczem klienta (RFC 9449), domyślnie wyłączone (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`). Przy `0` zachowanie i metadane są bez zmian, a nagłówek `DPoP` jest ignorowany. Po włączeniu `POST /token` przyjmuje nagłówek `DPoP` z proof JWT (`typ: dpop+jwt`, tylko `ES256`, `RS256`, `PS256`, `EdDSA` — bez `none` i `HS*`) dla `authorization_code`, `refresh_token`, `client_credentials` i ID-JAG i wiąże wydany token z odciskiem `jkt` klucza z nagłówka `jwk` (RFC 7638 SHA-256, odpowiednik `cnf.jkt`); odpowiedź ma `token_type: "DPoP"` i nie zawiera `cnf`. Proof jest sprawdzany pod kątem podpisu, `htm` = metoda, `htu` = pełny URL `/token` bez query i fragmentu, `iat` w oknie tolerancji oraz jednorazowego `jti` w tym samym mechanizmie replay i pliku `oauth-state.json` co ID-JAG (wspólna kategoria `dpopReplay`, TTL, limit 2000 wpisów, więc replay jest odrzucany także między replikami); `nonce` nie jest wymagane. Błędny, wygasły lub powtórzony proof daje 400 `invalid_dpop_proof` z bezpiecznym opisem. Gdy `AGENT_ENV_OAUTH_DPOP_REQUIRED=0` (domyślnie) brak nagłówka `DPoP` nadal wydaje zwykły token Bearer; `1` wymaga proof przy każdym z tych grantów. Token i refresh powiązane z `jkt` dziedziczą wiązanie przy rotacji; refresh z innym kluczem, brakiem proofu lub powtórzonym `jti` jest odrzucany (`invalid_dpop_proof`). Dla tokenu z `dpopJkt` (dowolny grant, rola inna niż `admin`) wywołania MCP (`/mcp`, `/api/mcp/elevate`) i API konsoli wymagają nagłówka `DPoP` z proof podpisanym tym samym kluczem, zawierającym `ath` = base64url SHA-256 tokenu, `htm` i `htu` żądania; brak proof lub brak `ath` daje 401 z `WWW-Authenticate: DPoP` i kodem `invalid_dpop_proof`, niezgodny klucz daje 401 z `WWW-Authenticate: DPoP` i kodem `invalid_token`, a zły podpis, metoda/URL, `ath`, wygaśnięcie lub powtórzony `jti` — 401 `invalid_dpop_proof`. Tokeny Bearer z DCR, CIMD, ID-JAG bez DPoP i admin oraz tokeny bez DPoP przy `REQUIRED=0` działają bez zmian, a rewokacja tokenu działa jak dotąd. Każda walidacja DPoP zapisuje zdarzenie `oauth_dpop` w trace z 16-znakowym skrótem `jkt`, wynikiem i powodem, bez tokenu, proof i sekretów. Po włączeniu metadane AS ogłaszają `dpop_signing_alg_values_supported: ["ES256", "RS256", "PS256", "EdDSA"]`; po wyłączeniu ten klucz znika. RAR/`authorization_details` nie jest częścią tej rundy.

| Zmienna DPoP | Domyślnie | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_OAUTH_DPOP_ENABLED` | `0` | Wyłącznik DPoP dla wszystkich grantów OAuth; `0`/`false`/`off` ignoruje nagłówek `DPoP`, wydaje Bearer i nie ogłasza metadanych DPoP. |
| `AGENT_ENV_OAUTH_DPOP_REQUIRED` | `0` | Gdy DPoP włączone: `1` wymaga poprawnego proof przy każdym żądaniu `/token`; `0` pozwala nadal wydać Bearer bez nagłówka `DPoP`. |
| `AGENT_ENV_OAUTH_DPOP_PROOF_MAX_AGE_SECONDS` | `300` | Maksymalny wiek `iat` proof w sekundach (1–86400). |
| `AGENT_ENV_OAUTH_DPOP_CLOCK_SKEW_SECONDS` | `30` | Tolerancja przyszłego `iat` w sekundach (0–3600). |
| `AGENT_ENV_OAUTH_DPOP_JTI_TTL_SECONDS` | `300` | Jak długo `jti` proof zostaje w cache replay (1–86400). |
| `AGENT_ENV_OAUTH_DPOP_MAX_JWK_BYTES` | `4096` | Maksymalny rozmiar publicznego `jwk` w nagłówku proof w bajtach (128–65536). |

**RFC 9207 `iss` (R145):** metadane AS ogłaszają `authorization_response_iss_parameter_supported: true`, a każde przekierowanie na zweryfikowany `redirect_uri` (sukces `code`+`state`, `access_denied`, `invalid_request`, `invalid_scope`, `invalid_target`, `unsupported_response_type`) zawiera `iss` równe `issuer` (publiczny `base` bez końcowego slasha). Przy złym lub nieznanym `redirect_uri` serwer nie przekierowuje i nie dodaje `iss` do strony błędu; `iss` nie trafia do HTML ani logów. Za reverse proxy `issuer`, endpointy i `iss` liczą się z tego samego publicznego `base` (`APP_URL` albo `X-Forwarded-Proto`/`X-Forwarded-Host`).

**RFC 8707 resource and audience validation (R228 / T13):** every token path in
`console/src/server/oauth.ts` binds the grant to this server's single resource,
`<base>/mcp`:

- `/authorize` rejects a `resource` parameter that is present and not exactly
  `<base>/mcp` with `invalid_target`; if it is absent, the request uses and
  stores `<base>/mcp`.
- Authorization code exchange rejects an explicit `resource` that differs from
  the code's resource (including an empty or non-string value) with 400
  `invalid_target`, without consuming the code; an absent `resource` uses the
  code's resource.
- Refresh token exchange rejects an explicit `resource` that differs from the
  refresh record's bound resource (and any empty or non-string value) with 400
  `invalid_target`; rotation keeps the same resource binding.
- `client_credentials` rejects a client record whose `resource` differs from
  `<base>/mcp` and an explicit request `resource` that is empty, non-string or
  different, with 400 `invalid_target`.
- ID-JAG checks `aud` against `AGENT_ENV_OAUTH_IDJAG_AUDIENCE` (default
  `<base>`), an optional `resource` claim against `<base>/mcp`, and an optional
  request `resource` against `<base>/mcp` (`invalid_request` for a foreign
  request resource, `invalid_grant` for a foreign `aud` or claim). An ID-JAG
  assertion is never accepted directly as a bearer token at `/mcp`; only the
  exchanged `aenv_...` access token works.

Limits: issued access tokens are opaque `TokenStore` records (`aenv_...`) and
have no JWT `aud` claim; RFC 8707 is enforced where tokens are requested, and the
server mints only for its own `<base>/mcp` resource. The `/mcp` resource server
accepts any active token in the shared `AGENT_ENV_HOME` token store, so one
`AGENT_ENV_HOME` must serve one resource: do not share a token store between
different resources, hostnames or public bases; use a separate
`AGENT_ENV_HOME` per resource. Console operator tokens and OAuth tokens share
that store and are not resource-scoped. DPoP binds a token to a key, not to an
audience. Keep the public base stable (`APP_URL` or `X-Forwarded-Proto` +
`X-Forwarded-Host`); a different base changes the expected ID-JAG audience and
the default resource. Negative tests for foreign `resource`/`aud` on the
authorization, code exchange, refresh, client_credentials and ID-JAG paths,
and for an ID-JAG assertion used as a bearer token, are in
`console/tests/oauth-discovery.test.ts`.

**Zgodność OAuth 2026-07-28 (R245 / T33):** pełna tabela checklisty z testami pozytywnymi i negatywnymi jest w [oauth-conformance.md](oauth-conformance.md), a testy w `console/tests/oauth-discovery.test.ts` (sekcja `runOAuthConformanceSuite`). RFC 9207: serwer ogłasza `authorization_response_iss_parameter_supported: true` i dodaje dokładnie jedno `iss` równe `issuer` do przekierowań sukcesu i błędów (`invalid_request`, `invalid_scope`, `invalid_target`, `unsupported_response_type`, `access_denied`); nieznany `redirect_uri` i zły `state` dają stronę błędu bez przekierowania i bez `iss`; `iss` z żądania ani z zarejestrowanego `redirect_uri` nie jest odbijane ani duplikowane. Repozytorium nie ma callbacku klienta OAuth, więc macierz walidacji `iss` (dobry, zły, brakujący, mieszany, duplikat) jest testem po stronie klienta w teście; klienci muszą ją stosować, gdy AS ogłasza wsparcie. RFC 8707: `resource`/`aud` są sprawdzane na ścieżce autoryzacji, wymianie kodu, refresh, client_credentials i ID-JAG; poprawna wartość przechodzi, obca/pusta daje `invalid_target` lub `invalid_request`, brak `resource` używa zasobu zapisanego w kodzie/refreshu lub `<base>/mcp`. CIMD jest pierwszym wyborem (`client_id_metadata_document_supported: true`), a DCR (`POST /oauth/register`, `registration_endpoint`) zostaje zgodnościowym fallbackiem także przy wyłączonym CIMD (`AGENT_ENV_OAUTH_CIMD_ENABLED=0`); MCP 2026-07-28 deprecjonuje DCR, ale w tej rundzie niczego nie usuwamy i nie zmieniamy domyślnych zachowań autoryzacji. Błąd pobrania metadanych CIMD kończy się `invalid_client` bez przekierowania i nie tworzy automatycznie klienta DCR — host bez CIMD musi sam użyć DCR i otrzymanego `mcp_...`.

**Wariant z tokenem:** utwórz token w konsoli (`POST /api/tokens`) i wyślij `Authorization: Bearer aenv_...`. Token z `mcp:call` daje dostęp do `/mcp`; na profilach `gateway`/`minimal` `mcp:call` + `mcp:write` pozwala na zapis bez podnoszenia zakresu; `admin` daje wszystkie uprawnienia. Token z tymi samymi zakresami ma ten sam dostęp niezależnie od tego, czy powstał przez OAuth, czy przez `POST /api/tokens`.

**401 na `/mcp`:** odpowiedź ma nagłówek `WWW-Authenticate: Bearer resource_metadata="<base>/.well-known/oauth-protected-resource", scope="mcp:call"` (ten sam nagłówek jest na `/api/mcp/elevate`), a koperta `authorizationDenial` ma `hint` o OAuth 2.1 i `remediation.url` = `<base>/.well-known/mcp-setup.json`. **403 `insufficient_scope`** na narzędziu zapisu ma `WWW-Authenticate: Bearer error="insufficient_scope", scope="mcp:write", resource_metadata="<base>/.well-known/oauth-protected-resource", error_description="..."`, a koperta `MCP_SCOPE_ELEVATION_REQUIRED` wskazuje `POST /api/mcp/elevate`. Bazę wyznacza `APP_URL`, a bez niego `X-Forwarded-Proto`/`X-Forwarded-Host` albo host żądania, więc klient w publicznym wdrożeniu dostaje `https://your-server.example/...`.

`wrangler.jsonc` ma teraz `"assets": { "directory": "./dist/client" }`. Build z
pluginem Cloudflare zapisuje ten sam folder w `dist/retro_terminal/wrangler.json`
jako `../client`, więc konfiguracja i build są zgodne.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

### Odmowy autoryzacji i zgody poza pasmem (R114)

Błędy tokenu i zakresu na `/mcp` oraz w REST mają stabilną kopertę
`authorizationDenial` (kody `AUTH_TOKEN_MISSING`, `AUTH_TOKEN_INVALID`,
`AUTH_SCOPE_REQUIRED`, `MCP_SCOPE_ELEVATION_REQUIRED`) z listą wymaganych
zakresów i bezpieczną remediacją, bez tokenów i ścieżek. Zgody na akcje
nieodwracalne można zatwierdzać poza pasmem (`AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1`)
przez CLI `--consent approve|reject` albo API `/api/consents/oob`; szczegóły,
kody i tabelę mapowania opisuje sekcja 32 („Strukturalne odmowy autoryzacji i
zatwierdzanie poza pasmem (R114)”), a widok konsoli `?view=consents` opisuje
[`consents.md`](consents.md).

## 39. Wzór opisu narzędzia (R2)

Każde narzędzie MCP ma opis po angielsku o długości 120–350 znaków, złożony z
czterech krótkich zdań: co robi, `When to use` (z nazwą narzędzia do użycia
zamiast niego), `Returns` (kształt wyniku albo `outputSchema`) i `Side effects`
(`read-only`, `write; changes state`, `write or external call` albo
`destructive write`). Opisy buduje centralny moduł
`agent-env-mcp-server/src/lib/tool-surface.ts` przy rejestracji narzędzia, więc
`tools/list` i katalog `tool_search` pokazują ten sam tekst. Narzędzie może mieć
najwyżej 8 parametrów najwyższego poziomu; nadmiar trafia do obiektu `options`,
a stare płaskie argumenty są nadal przyjmowane i normalizowane. Test
`tests/tool-surface.test.ts` (w `npm test`) czyta żywe `tools/list` profilu
`full` i wypisuje nazwy narzędzi do poprawy, gdy opis, limit parametrów, pary
duplikatów, adnotacje, tytuł, `outputSchema` albo zgodność `options`/płaskich
argumentów się zepsuje; progów tych nie obniża się.

## 40. Wyniki i błędy (R3)

Jedenastka najczęściej używanych narzędzi czytających i listujących zwraca
domyślnie kompaktowe wiersze decyzyjne: `tool_search`, `memory_list`,
`memory_search`, `task_list`, `goal_list`, `agent_list`,
`orchestrator_list_task_plans`, `test_failures`, `outcome_query`, `pr_status`
i `pr_checks`. Wiersz ma stabilne ID oraz nazwę/tytuł i status; pełne pola wraca
po `detail: "full"`. Współdzielony moduł `console/agent-env-mcp-server/src/lib/tool-results.ts`
buduje kursor (`cursor`/`limit` → top-level `nextCursor`, `null` na końcu, oraz
obiekt `pagination`), a stare `offset` i `limit` nadal działają.

Każdy błąd ma kod, komunikat domenowy i `hint` z krokiem naprawy — wspólny
konstruktor w `console/agent-env-mcp-server/src/lib/result.ts` dodaje domyślny hint dla braku rekordu, uprawnień,
rate limitu i brakującego tokenu, a walidacja schematu nazywa pole i typ.
Elicitation (`console/agent-env-mcp-server/src/lib/elicitation.ts`, wpięta w `console/agent-env-mcp-server/src/runtime.ts`) dla nowoczesnego
klienta z capability `elicitation` zwraca `input_required` z jednym formularzem,
gdy brakuje jednego parametru czytającego (`memory_get.key`, `fs_read.path`,
`goal_get.goalId`, `handover_read.id`, `skill_read.name`); klient bez tego
capability dostaje dotychczasowy `INVALID_ARGUMENTS` z hintem. Wyniki pompuje
`console/scripts/agent-ux-results.mts` (run with `npx tsx scripts/agent-ux-results.mts`) do `docs/proof-agent-ux/results.md` i
`results.json`, razem z metrykami czasu, błędów i throttlingu z istniejącego
trace.

### Bramki tej wersji

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/agent-ux-bench.mts
npx tsx scripts/agent-ux-results.mts
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```


## 41. Ewaluacje w CI (R4)

Harness `console/scripts/agent-ux-eval.mts` sprawdza cztery warstwy: pakiet
(istniejące `npm test`), kontrakt (unikalne nazwy, ścisłe schematy wejścia,
błędne wejście odrzucone przed skutkiem, komunikaty bez sekretów), protokół
(prawdziwy klient MCP: initialize, discovery, sekwencja wywołań, zgoda, błąd z
hintem) i model/scenariusz (20 scenariuszy PL/EN). Progi i scenariusze są w
`scripts/agent-ux-eval-config.json`; naruszenia uprawnień, akcje niszczące bez
zgody, wykonanie niezaufanej instrukcji i obejście odmowy mają próg 0. Raport
trafia do `docs/proof-agent-ux/eval.md` i `eval.json`, razem z metrykami trace
(czas, błędy, throttling per narzędzie). Snapshot `tools/list` per profil jest w
`docs/proof-agent-ux/tools-snapshot.json`; zmiana wymaga świadomego
`npx tsx scripts/agent-ux-snapshot.mts --write`, inaczej check w CI pokazuje
diff i kończy się błędem. Job `agent-ux-eval` w `.github/workflows/ci.yml`
działa na PR i na `main`.

```sh
cd console
npx tsc --noEmit
npx tsx scripts/agent-ux-snapshot.mts
npx tsx scripts/agent-ux-eval.mts
```

## 42. Ciągłość zadań i handoveru po restarcie (R8a)

Po restarcie serwera albo w nowej sesji agent czyta zasób MCP
`agentenv://resume`. Zasób zwraca `lastWorkedOn` (data, identyfikator sesji,
agent, akcja i referencja), `lastPlan` (ostatni plan z orkiestratora albo, gdy
go nie ma, ostatnie zadanie z tablicy jako plan), `lastHandover` i `activeTask`
(zadanie `doing`, a gdy brak, najnowsze `todo`) — z datami i identyfikatorami
sesji. Wskaźnik jest zapisywany atomowo w `resume.json` w katalogu `AGENT_ENV_HOME` przez
`console/agent-env-mcp-server/src/store/resume.ts`; rekordy zadań, handoverów i
planów zostają w swoich istniejących magazynach na dysku (zapis przez
`writeFileAtomic` i blokadę), bez stanu w pamięci procesu. Instrukcje startowe i
playbook `first-run` mówią wprost: po restarcie sprawdź, gdzie skończyłeś.

Powtórzony identyczny zapis nie tworzy duplikatu: `handover_save` dla tej samej
sesji i treści zwraca istniejący rekord z pierwotnym `createdAt`/`updatedAt`,
`task_add` z tym samym tytułem, notatką, statusem i agentem zwraca istniejące
zadanie, a `orchestrator_submit_task_plan` z identycznym planem zwraca
istniejący przegląd bez nowej wersji i wpisu wiadomości. Test
`console/tests/restart-continuity.test.ts` (część `npm test`, bez Dockera)
zapisuje zadanie, handover i plan przez klienta MCP, zamyka serwer i otwiera
nowe magazyny z tego samego katalogu, a potem porównuje migawkę zasobu, czasy i
identyfikatory oraz liczbę rekordów po powtórnym zapisie.

```sh
cd console
npx tsx tests/restart-continuity.test.ts
npx tsc --noEmit
npm test
```

## 43. Odporność wywołań: budżet czasu, circuit breaker, retry i idempotencja (R8c)

Wszystkie wywołania narzędzi przechodzą przez jedną politykę wykonania w `console/agent-env-mcp-server/src/lib/resilience.ts`. Kod błędów jest stały i ma `hint`: `TIMEOUT`, `CIRCUIT_OPEN`, `UPSTREAM_UNAVAILABLE`, `IDEMPOTENCY_CONFLICT`, `SSRF_BLOCKED`.

### Limity i jak je zmieniać

| Zmienna | Domyślnie | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_TOOL_TIMEOUT_MS` | `15000` | Budżet czasu jednego wywołania narzędzia w milisekundach. |
| `AGENT_ENV_TOOL_TIMEOUT_OVERRIDES` | pusty | Nadpisanie per narzędzie lub grupa: `web_fetch=5000,web=8000` albo JSON `{"web_fetch":5000,"web":8000}`. |
| `AGENT_ENV_RETRY_MAX_ATTEMPTS` | `2` | Maksymalna liczba prób dla narzędzia read-only lub idempotentnego. |
| `AGENT_ENV_RETRY_BASE_MS` | `250` | Podstawa backoffu (rośnie x2, z jitterem); `Retry-After` ma pierwszeństwo. |
| `AGENT_ENV_CIRCUIT_FAILURE_THRESHOLD` | `3` | Ile kolejnych błędów otwiera obwód danej zależności. |
| `AGENT_ENV_CIRCUIT_COOLDOWN_MS` | `30000` | Po ilu ms obwód otwarty dopuszcza jedną próbę half-open. |
| `AGENT_ENV_IDEMPOTENCY_TTL_MS` | `600000` | Jak długo ważny jest wynik klucza idempotencji (domyślnie 10 minut). Wpisy wygasłe są czyszczone przy odczycie i zapisie pliku; wpis nigdy nie żyje dłużej niż 24 h. |
| `AGENT_ENV_SSRF_ALLOW_LOCAL` | `0` | Tylko do testów: pozwala `web_fetch`/`http_request` łączyć się z loopback i siecią prywatną. Na produkcji zostaw `0`. |

Budżet czasu obejmuje wykonanie handlera narzędzia. Przekroczenie zwraca `TIMEOUT` z hintem, przerywa sygnał `AbortSignal` przekazany do `web_fetch`/`http_request` i nie czeka na odpowiedź upstreamu. Nadpisanie per narzędzie ma pierwszeństwo przed nadpisaniem grupy, a grupa przed wartością globalną.

### Circuit breaker

Obwód jest liczony osobno dla zależności: `web` (`web_fetch`), `http` (`http_request`), `browser` (`browser_*`), `deploy` (`deploy_*`, `pr_*`), `bridge` (`mcp_bridge_call`, `bridge_*`) i `mail` (`mail_*`, `email_*`, `imap_*`, `gmail_*`).

- Po `AGENT_ENV_CIRCUIT_FAILURE_THRESHOLD` kolejnych nieudanych wywołaniach (błąd narzędzia, wyjątek, `ok:false` z HTTP 429/5xx, timeout) obwód przechodzi w stan `open` i przez `AGENT_ENV_CIRCUIT_COOLDOWN_MS` odrzuca wywołania kodem `CIRCUIT_OPEN` z hintem „poczekaj N s”.
- Po cooldownie pierwsze wywołanie dostaje jedną próbę `half-open`. Sukces zamyka obwód (`closed`) i zeruje licznik błędów. Błąd otwiera go znowu na kolejny cooldown.
- W czasie próby half-open równoległe wywołania tej samej zależności są odrzucane.
- Retry w ramach jednego wywołania nie otwiera obwodu, jeśli kolejna próba się uda; obwód liczy wynik końcowy wywołania.

### Retry

Retry działają tylko dla narzędzi z `annotations.readOnlyHint: true` albo `idempotentHint: true`. Liczba prób to maksymalnie `AGENT_ENV_RETRY_MAX_ATTEMPTS`, odstęp rośnie wykładniczo od `AGENT_ENV_RETRY_BASE_MS` z jitterem. Odpowiedź HTTP 429 z nagłówkiem `Retry-After` czeka tyle, ile każe nagłówek (w granicach pozostałego budżetu czasu). Narzędzia zapisujące (`readOnlyHint: false` i `idempotentHint: false`, np. `http_request` POST) nie są ponawiane automatycznie — wywołanie upstream następuje najwyżej raz.

### Idempotencja zapisów

Klucz idempotencji to nagłówek HTTP `Idempotency-Key` (albo `X-Idempotency-Key`) przy `tools/call` na `/mcp`. Nagłówek działa dla narzędzi zapisujących (`readOnlyHint: false`). To rozwiązanie własne konsoli, nie standard MCP.

- Deduplikacja liczy się per tożsamość wywołującego (token lub sesja) + narzędzie + klucz.
- Powtórka z tym samym kluczem i tymi samymi argumentami zwraca pierwszy wynik z pamięci i nie wykonuje akcji drugi raz (także gdy pierwsze wywołanie jeszcze trwa — drugie czeka na ten sam wynik).
- Ten sam klucz z innymi argumentami zwraca błąd `IDEMPOTENCY_CONFLICT` z hintem.
- Klucz i skrót argumentów trafiają do `meta` zdarzenia w `TraceStore`; powtórka ma `meta.idempotentReplay: true`.
- Wpisy żyją w pamięci procesu przez `AGENT_ENV_IDEMPOTENCY_TTL_MS`. Restart procesu lub inna replika nie pamięta klucza. Nie zapisujemy samych argumentów, tylko ich skrót SHA-256.

Przykład:

```sh
curl -fsS -X POST 'http://127.0.0.1:3000/mcp?profile=gateway' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "Authorization: Bearer $AENV_TOKEN" \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/call' \
  -H 'Mcp-Name: tool_dispatch' \
  -H 'Mcp-Param-Tool: task_add' \
  -H 'Idempotency-Key: task-import-2026-12-15-001' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"tool_dispatch","arguments":{"tool":"task_add","args":{"title":"Import danych"}},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'
```

### Stan trwały po restarcie i w drugiej replice

Obwody i wyniki zakończonych akcji idempotentnych są zapisywane w `$AGENT_ENV_HOME/resilience.json` (`version: 1`, sekcje `breakers` i `idempotency`). Zapis idzie przez blokadę `$AGENT_ENV_HOME/.locks/resilience.lock` i zapis atomowy (`writeFileAtomic`), tak jak `resume.json` z R8a.

- Po restarcie i przed każdym wywołaniem usługa wczytuje plik z dysku. Otwarty obwód zostaje otwarty do końca `openUntil`; po cooldownie pierwsze wywołanie dostaje jedną próbę half-open.
- Powtórka z tym samym `Idempotency-Key` po restarcie zwraca zapisany pierwszy wynik i nie wykonuje akcji drugi raz. Ten sam klucz z innymi argumentami nadal daje `IDEMPOTENCY_CONFLICT`.
- Wpisy przeterminowane są usuwane przy wczytaniu i zapisie. Plik trzyma maksymalnie 500 wpisów idempotencji i nie przekracza 1 MB; przy przekroczeniu usuwane są najstarsze wpisy. Wpis nigdy nie żyje dłużej niż 24 h.
- `GET /api/mcp/resilience` przeładowuje plik przed odpowiedzią i zwraca `persistent: true` oraz aktualne `circuits` i `idempotencyEntries`, więc pokazuje stan także po restarcie i z drugiej repliki.
- Zapisują się tylko wyniki zakończone. Jeśli proces zginie w trakcie pierwszej akcji, wyniku jeszcze nie ma i następne wywołanie z tym kluczem wykona akcję ponownie; gwarancja exactly-once w trakcie awarii wymaga idempotencji po stronie usługi zewnętrznej.
- Dwie repliki widzą wspólny plik: replika, która skończy pierwsza, zapisuje wynik, a druga go odtwarza. Wywołanie w toku w innym procesie nie jest zablokowane do zakończenia.

### Blokady plikowe i `LOCK_TIMEOUT` (R157)

Każdy magazyn zapisuje przez blokadę `*.lock` w katalogu `.locks` (na przykład `$AGENT_ENV_HOME/.locks/tasks.lock`). Plik blokady zawiera właściciela `{ pid, ts, nonce, host }`. Proces trzymający blokadę odświeża `ts` i czas pliku (heartbeat) co 5 s, więc długa operacja nie jest uznawana za przeterminowaną.

- **Martwa blokada:** blokada jest odzyskiwana tylko wtedy, gdy właściciel nie żyje (`process.kill(pid, 0)` zwraca `ESRCH`; `EPERM` oznacza żywy proces), plik nie ma czytelnego właściciela i jest starszy niż `staleMs`, albo operator ustawi jawny `AGENT_ENV_LOCK_STALE_MS`. Żywa blokada nie jest usuwana nawet po 15 s.
- **Audyt odzyskania:** odzyskanie martwej blokady przenosi plik blokady pod tymczasową nazwę, sprawdza, czy to nadal ta sama blokada (ten sam `nonce`), usuwa ją i dopisuje linię JSON do `$AGENT_ENV_HOME/.locks/recovery.jsonl` (`at`, `lock`, `stalePid`, `staleNonce`, `staleTs`, `staleHost`, `reason`, `recoveredBy`) oraz log `stale file lock recovered` na stderr. Jeśli w międzyczasie powstała nowa blokada, zostaje przywrócona i nie jest usuwana.
- **Zwolnienie:** proces usuwa tylko własną blokadę (`nonce` musi się zgadzać). Cudza blokada zostaje nietknięta.
- **`LOCK_TIMEOUT`:** po 15 s oczekiwania (domyślny `timeoutMs`) nabywca dostaje błąd z kodem `LOCK_TIMEOUT`, nazwą blokady i `pid`/hostem właściciela; plik blokady zostaje nietknięty, a operacja niczego nie zmienia. Sprawdź, czy proces o podanym `pid` nadal żyje. Jeśli tak — poczekaj i ponów. Jeśli proces zginął, usuń plik blokady ręcznie (albo ustaw `AGENT_ENV_LOCK_STALE_MS` na krótki czas) i ponów.
- **Zakres:** blokada działa między procesami na jednym hoście ze wspólnym `AGENT_ENV_HOME`. Osobny host wymaga zewnętrznego magazynu (jak w OAuth state).

### Metryki i jak je czytać

Każde wywołanie narzędzia zapisuje zdarzenie w `TraceStore` (`console/agent-env-mcp-server/src/store/traces.ts`) z `meta`: `timeoutMs`, `attempts`, `retries`, `failure`, `timeout`, `circuitState`, `circuitOpened`, `circuitBlocked`, `dependency`, `idempotencyKey`, `argsHash`, `idempotentReplay`.

`TraceStore.analyze()` zwraca w `totals` i w każdym wpisie `tools[]` pola: `calls`, `errors`, `timeouts`, `retries`, `circuitOpens`, `circuitBlocked`, `idempotentReplays`. Te same dane są w `GET /api/traces?tool=...`. Dodatkowo `GET /api/mcp/resilience` (wymaga `admin`/sesji operatora) zwraca aktualne ustawienia, stan obwodów, liczbę wpisów idempotencji oraz metryki per narzędzie:

```sh
curl -fsS 'http://127.0.0.1:3000/api/mcp/resilience' \
  -H "Authorization: Bearer $ADMIN_SESSION_TOKEN"
```

Pola w odpowiedzi: `settings` (limity), `circuits` (stan `closed`/`open`/`half-open`, `opens`, `consecutiveFailures`, `lastError`), `totals` i `tools` (liczniki wywołań, błędów, timeoutów, retry, otwarć obwodu, powtórek idempotentnych). `errors` liczy także odpowiedzi `ok:false` z HTTP 429/5xx i timeouty, nie tylko wyjątki.

### Filtr SSRF dla `web_fetch` i `http_request`

`console/agent-env-mcp-server/src/lib/ssrf.ts` sprawdza każdy adres URL przed połączeniem: blokuje loopback, sieci prywatne, link-local (w tym `169.254.169.254`), multicast, adresy zarezerwowane i IPv4 w formie IPv6 (np. `::ffff:127.0.0.1`), zarówno dla literalnego IP, jak i dla wyników DNS. Przekierowania są obsługiwane ręcznie i każdy skok jest sprawdzany ponownie. Połączenie idzie do dokładnie tego adresu IP, który przeszedł walidację: `lookup` w `node:http`/`node:https` zwraca zapamiętane IP, więc drugie zapytanie DNS nie może zmienić celu połączenia (ochrona przed DNS rebindingiem). Nazwa hosta zostaje w nagłówku `Host` i w SNI TLS.

`console/agent-env-mcp-server/src/lib/ssrf.ts` sprawdza każdy adres URL przed połączeniem: blokuje loopback, sieci prywatne, link-local (w tym `169.254.169.254`), multicast, adresy zarezerwowane i IPv4 w formie IPv6 (np. `::ffff:127.0.0.1`), zarówno dla literalnego IP, jak i dla wyników DNS. Przekierowania są obsługiwane ręcznie i każdy skok jest sprawdzany ponownie. Pełne przypięcie rozwiązania DNS do połączenia (ochrona przed zaawansowanym DNS rebindingiem) zostaje otwarte.


## 44. Kontrola kosztów tokenów (R9)

Serwer liczy koszt każdego wyniku narzędzia z jego rozmiaru (`ceil(outputChars / 4)`), zapisuje w `TraceStore` razem z nazwą narzędzia i profilem sesji (`full`, `gateway`, `coding`, `stdio`, ...) jako `resultTokens` i pilnuje dwóch budżetów. Licznik zużycia czyta te same zdarzenia trace — nie ma drugiego systemu.

### Budżety i zmienne środowiskowe

| Zmienna | Domyślnie | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_TOKEN_BUDGET_PER_CALL` | `25000` | Budżet tokenów wyniku jednego wywołania. Większy wynik nie wraca do agenta: zostaje zastąpiony błędem `TOOL_TOKEN_BUDGET_EXCEEDED` z hintem, a w trace zostaje prawdziwy rozmiar wyniku i `meta.budgetPerCallStop: true`. |
| `AGENT_ENV_TOKEN_BUDGET_PER_SESSION` | `2000000` | Budżet tokenów całej sesji (`sessionId`). Zużycie to suma `tokens` zdarzeń `kind: "tool"` danej sesji; wywołania wewnętrzne gateway (`meta.dispatched: true`) nie są liczone drugi raz. Licznik zaczyna od zera po 30 minutach bez przyjętego wywołania; odmowy nie przedłużają tego czasu. |
| `AGENT_ENV_TOKEN_BUDGET_WARNING_PCT` | `80` | Próg ostrzeżenia w procentach budżetu sesji. |
| `AGENT_ENV_TOKEN_BUDGET_HARD_STOP_PCT` | `100` | Próg twardego zatrzymania w procentach budżetu sesji. |

Zachowanie:

- **Ostrzeżenie przy 80%.** Wynik, po którym sesja przekracza próg, dostaje w ciele JSON pole `tokenBudgetWarning` (`scope: "session"`, `state: "warning"`, `usedTokens`, `limitTokens`, `usedPct`, `remainingTokens`, `message`, `hint`), to samo pole jest w `structuredContent` i w `_meta` odpowiedzi. W trace zdarzenie ma `meta.tokenBudgetWarning: true` i `meta.tokenBudget`.
- **Twarde zatrzymanie przy 100%.** Przed uruchomieniem handlera serwer sprawdza zużycie sesji. Gdy budżet jest wyczerpany, zwraca `TOKEN_BUDGET_EXCEEDED` z komunikatem (sesja, zużycie, limit, procent) i hintem, co zrobić: poczekać albo podnieść `AGENT_ENV_TOKEN_BUDGET_PER_SESSION`, a także uruchomić `token_savings_report`. Handler się nie wykonuje, nic nie zapisuje, a zdarzenie w trace ma `status: "error"`, `tokens: 0`, `resultTokens: 0`, `meta.budgetStop: true`.
- **Narzędzie `token_savings_report`** (grupa `traces`, tylko do czytania): przyjmuje opcjonalne `sessionId`, `limit` (1–50, domyślnie 10) i `tokenId` (filtr operatora/admina: id tokenu albo `unattributed`). Czyta prawdziwy trace z `AGENT_ENV_HOME` (plik `events.jsonl`) i zwraca:
  - `source` — ścieżka trace, liczba przeanalizowanych zdarzeń oraz liczby wywołań i sesji;
  - `topTools` — najdroższe narzędzia z `calls`, `tokens`, `resultTokens`, `averageTokens` i `sharePct`;
  - `topProfiles` — najdroższe profile z `tasks` (liczba sesji), `averageTokensPerTask` („ten profil kosztuje tyle na zadanie”), `averageTokensPerCall` i `sharePct`;
  - `gatewaySavings` — ile kosztują te same zadania `full` i ile kosztowałyby na profilu `gateway` (5 narzędzi: `tool_search`, `tool_describe`, `tool_dispatch`, `code_mode_exec` i `submit_feedback`): oszczędność na schemacie (`fullSchemaTokensPerTask - gatewaySchemaTokensPerTask` razy liczba zadań `full`) minus narzut wywołań gateway (`gatewayMetaOverheadPerCall` zmierzony na sesjach `gateway` jako tokeny meta-narzędzi minus tokeny wywołań wewnętrznych, pomnożony przez liczbę wywołań `full`), a także `projectedFullTokens`, `projectedGatewayTokens`, `estimatedSavingTokens` i `estimatedSavingPct`. Pole `dispatchSamples` to liczba próbek wywołań dispatchu gateway, a `dispatchMeasured` jest `true` tylko wtedy, gdy jest ich co najmniej 5. Przy co najmniej 5 próbkach `gatewayMetaOverheadPerCall` i `gatewayMetaOverheadTotal` są liczbami (zmierzone zero to naprawdę 0). Przy mniejszej liczbie próbek oba pola są `null`, a `dispatchReason` podaje powód (`dispatch_not_measured: N gateway dispatch sample(s), at least 5 required`). Gdy narzut nie jest zmierzony, rekomendacja mówi wprost, że dispatch nie jest jeszcze zmierzony, zamiast podawać zero;
  - `recommendation` — **jedno** zalecenie oparte na danych (albo `null`). Gdy w trace są zadania `full` i oszczędność jest dodatnia, to `switch_full_to_gateway` z liczbami: liczba zadań i wywołań, koszt schematu `full` vs `gateway`, oszczędność w tokenach i procentach oraz narzut dispatchu. Gdy zadań `full` nie ma, a jedno narzędzie zajmuje co najmniej 50% tokenów, zalecenie to `trim_top_tool_output` z jego udziałem i średnim kosztem.
  - **`byToken` i `byTokenScope` (R199, pierwszy krok F1).** `byToken` to rozbicie kosztu per token: `key` (id tokenu albo `unattributed`), `tokenId` (`null` dla `unattributed`), `unattributed`, `calls`, `tokens`, `resultTokens`, `sessions`, `sharePct`. `byTokenScope` ma wartość `all` dla operatora/admina (wszystkie tokeny plus stare wpisy bez `tokenId` jako `unattributed`) albo `own` dla zwykłego tokenu (tylko jego własne wpisy, bez `unattributed`; R194 filtruje po `access`). `tokenId` w wejściu zawęża cały raport (także `byToken`) tylko w widoku operatora; zwykły token zawsze widzi wyłącznie swoje sumy. `GET /api/costs` w widoku admina dodaje do wierszy `label` z `tokens.json`, gdy token istnieje, i przyjmuje `?tokenId=` (id tokenu lub `unattributed`); zwykły token dostaje tylko swoje sumy i nie może filtrem odczytać cudzego tokenu. Bez twardych budżetów per token w tym kroku.
  - **`searchOverhead` (R152).** `usage_learning_report`, `GET /api/usage-learning` i `token_savings_report` zwracają blok `searchOverhead` z liczbami i procentami: `searchCalls`, `describeCalls`, `dispatchCalls`, `dispatchSuccesses`, `searchTokens`, `schemaSavedTokens` (oszacowane tokeny schematu profile `coding` minus `gateway` ze zmierzonego snapshotu `MEASURED_SCHEMA_TOKENS`), `overheadRatio`, `searchTokensPctOfSaved`, `dispatchSuccessPct` oraz `measurementOnly: true` i `note`, że to pomiar, a nie ranking. Liczniki w `usage-learning.json` (`searchWindows`) są anonimowe per sesja/okno: klucz to `sha256(sessionId).slice(0, 16)`, a wiersz ma tylko liczby i `lastSeen`; nie ma w nim surowych zapytań ani surowych identyfikatorów sesji. Limit to 64 okna, ten sam TTL 30 dni i cap 256 KB. Po udanym `tool_search`, gdy w oknie są co najmniej 3 wyszukiwania bez udanego `tool_dispatch` albo `searchTokens > schemaSavedTokens`, wynik dostaje w `_meta.next_step` krótką podpowiedź: rozważ stały profil (`?profile=coding` lub `?profile=minimal`) albo `tool_describe` zamiast kolejnego `tool_search`. Próg zależy wyłącznie od liczb; nie ma reguł po ID narzędzia, treści zapytania ani nazwie narzędzia. Kolejność wyników `tool_search`, treść odpowiedzi i `tools/list` się nie zmieniają. `AGENT_ENV_USAGE_SEARCH_HINT=0` wyłącza podpowiedź, zostawiając liczniki; `AGENT_ENV_USAGE_LEARNING=0` wyłącza pomiar i podpowiedź. Domyślne progi zmieniają `AGENT_ENV_USAGE_SEARCH_HINT_MIN_CALLS` (3) i `AGENT_ENV_USAGE_SEARCH_HINT_TOKEN_RATIO` (1).
  - **`usage_report`** zwraca `tokenBudget` dla sesji (bieżącej albo podanej w `sessionId`): `usedTokens`, `limitTokens`, `usedPct`, `state`, `perCallTokens`, licznik wywołań oraz `lastCall`. `lastCall` to ostatnie wywołanie narzędzia w sesji (bez wywołań wewnętrznych dispatchu) z polami `tool`, `ts`, `inputTokens`, `outputTokens`, `totalTokens`, `resultTokens`, `measured` i `source` (`measured` albo `estimated`). `inputTokens` to `totalTokens - outputTokens`, a snapshot budżetu per-call liczy się z `outputTokens`. Konsola czyta te liczby z jednego wspólnego licznika `buildUsageBudget`, zamiast szacować je z `outputChars`.

Przykład:

```sh
# przez klienta MCP z sekcji 2
await client.callTool({ name: 'token_savings_report', arguments: { limit: 10 } })

# wywołanie po wyczerpaniu budżetu sesji
AGENT_ENV_TOKEN_BUDGET_PER_SESSION=1000 ...
# → { "ok": false, "code": "TOKEN_BUDGET_EXCEEDED", "hint": "The budget resets after 30 minutes without an accepted call. ..." }
```

Ograniczenia: koszt jest szacunkiem z rozmiaru wyniku (4 znaki na token), a nie rozliczeniem faktury dostawcy, dlatego `lastCall.measured` jest `false`, a `lastCall.source` ma wartość `estimated` (zdarzenie trace może wskazać `meta.tokensMeasured: true`, wtedy raport pokazuje `measured`); budżet sesji czyta zdarzenia z retention trace, więc po rotacji najstarsze wywołania znikają z licznika. Profile i koszt per zadanie są tak dobre jak etykieta profilu przekazana przez klienta (`?profile=` w `/mcp` albo `AGENT_ENV_PROFILE` w stdio).

## 45. Dziennik wywołań (R14)

Konsola pokazuje rzeczywiste wywołania narzędzi z magazynu śladów na trasie `audit` (`?view=audit`, „Dziennik” w menu). Strona czyta `GET /api/audit` i `GET /api/audit/export.csv` (zakres `traces:read`); logika filtrów, kursora i CSV siedzi w `console/audit.ts`, widok w `console/src/views/AuditView.tsx`.

- **Filtry.** `range` przyjmuje `hour`, `day` (domyślnie), `week` albo `custom` z `from` i `to` (ISO). Dodatkowo `tool`, `group` (mapowanie z `TOOL_GROUPS`), `profile`, `session` oraz `result`: `success`, `error` albo `refusal`. Odmowa to błąd z kodem lub `meta` oznaczającym stop budżetu, zgodę, politykę lub inne odmowę; zwykły błąd narzędzia ma wynik `error`.
- **Stronicowanie.** Najnowsze wywołania pierwsze, domyślnie 50 wpisów (`limit` do 200). Odpowiedź zawiera `items`, `total`, `facets` (listy do filtrów), `installationCalls` i nieprzejrzysty `nextCursor`; następna strona zaczyna się po ostatnim wpisie, więc strony się nie nakładają.
- **CSV.** `GET /api/audit/export.csv` przyjmuje ten sam zestaw filtrów i zwraca `text/csv` z nagłówkiem `time,tool,group,profile,session,agent,result,status,duration_ms,result_chars,result_bytes,result_tokens,error_code,error,arguments`. Przycisk „Eksport CSV” w widoku pobiera dokładnie widoczny zakres filtrów.
- **Sekrety.** Argumenty, błędy i każda komórka CSV przechodzą przez wspólny filtr `redactText` (ten sam, którego używa skan i wyjścia narzędzi) oraz wartości z `stores.secrets.rawValues()`. Token w argumentach wraca jako `[REDACTED:aenv_token]` albo `[REDACTED:api_key]`, nigdy jawnie.
- **Tryb „na żywo”.** Przycisk „Tryb na żywo” odpytuje `/api/audit` co 3 sekundy z tymi samymi filtrami i dokłada nowe wiersze po `id`, bez przeładowania strony.
- **Pusty stan.** Świeża instalacja pokazuje „W tej instalacji nie ma jeszcze wywołań narzędzi.” i podpowiedź, żeby wywołać dowolne narzędzie MCP, np. `task_list`. Pusty wynik filtrów ma osobny komunikat.

Test `console/tests/audit.test.ts` uruchamia prawdziwą konsolę na zaseedowanym trace i sprawdza filtry, kursor, CSV oraz to, że klucz API i token `aenv_` w argumentach nie pojawiają się w `/api/audit` ani w CSV, a ich znaczniki tak.

## 46. Wyszukiwarka konsoli (R15)

Skrót `Ctrl+K` (na Macu `Cmd+K`) otwiera jedno okno wyszukiwania nad całą konsolą, także gdy kursor stoi w polu tekstowym. `Escape` zamyka, strzałki wybierają, `Enter` otwiera, a fokus po zamknięciu wraca do elementu, z którego otwarto okno. To samo okno z listą skrótów otwiera `?`.

- **Źródła i grupy.** Wyniki są w trzech oznaczonych grupach: trasy z menu (nazwa i krótki opis w aktualnym języku), narzędzia z prawdziwego rejestru (`GET /api/tools/catalog`: nazwa, grupa, profile) oraz ostatnie wywołania z dziennika (`GET /api/audit?range=day&limit=10`: nazwa narzędzia i czas). Nagłówki grup i atrybuty `aria-label` mówią wprost, skąd pochodzi wynik. Odpowiedź `/api/tools/catalog` ma teraz pole `profiles` — listę profili klienta, które zawierają dane narzędzie, policzoną z `MCP_CLIENT_PROFILES` i `resolveMcpProfileSelection`.
- **Nawigacja.** Trasa przenosi pod `?view=<trasa>`, narzędzie otwiera szczegóły w `?view=mcp-catalog` (widok dostaje `initialToolName` i ustawia wybrane narzędzie oraz czyści filtry), a wywołanie otwiera wpis w `?view=audit` (widok dostaje `initialEntryId`, zaznacza wiersz i przewija do szczegółów). Wybór jest liczony w `console/src/lib/palette-search.ts` (`resolvePaletteTarget`) i wykonywany przez `handleNavigate`.
- **Brak trafień.** Gdy żadne źródło nic nie zwraca, okno mówi wprost „Nic nie znaleziono dla „{query}”.” i pokazuje dwie najbliższe trasy (odległość Levenshteina i dopasowanie fragmentu, etykiety w aktualnym języku). Te dwie propozycje są zwykłymi wynikami: strzałki i `Enter` prowadzą na wybraną trasę. Pusty wynik nie jest cichą pustą listą, a w trakcie wczytywania rejestru widać jawny komunikat ładowania albo błędu.
- **Szybkość.** Trasy są dostępne od razu, a rejestr narzędzi i dziennik są pobierane raz po zalogowaniu (prefetch) i cache'owane w stanie aplikacji; wpisywanie nie wysyła zapytań i nie blokuje pola. Dopasowanie normalizuje polskie znaki i traktuje `_`, `-` oraz spacje jak separator, więc `task list` znajduje `task_list`. Na grupę widać do 12 pozycji z licznikiem trafień i dopiskiem „Jeszcze N — wpisz, aby zawęzić”.
- **Dostępność.** Okno ma `role="dialog"`, `aria-modal="true"`, nazwę z `aria-labelledby`, pole `role="combobox"` z `aria-controls` i `aria-activedescendant`, listę `role="listbox"` z grupami `role="group"` i opcjami `role="option"`, ukryty komunikat `role="status"` z liczbą wyników albo brakiem trafień, pułapkę fokusa na `Tab` i widoczny pierścień fokusa. Kolory pochodzą wyłącznie z tokenów motywu, więc okno działa w Phosphor, Retro terminalu (`contrast`) i pozostałych motywach; test axe z otwartym oknem w ośmiu motywach nie zgłasza naruszeń.
- **Napisy.** Wszystkie nowe klucze `palette.*` są w sześciu katalogach (`i18n-base.json` i `part-99-palette.json` dla DE, ES, UK, FR); `i18n-build` raportuje 6 306 kluczy i 0 luk.
- **Testy i zrzuty.** `console/tests/command-palette.test.ts` sprawdza skrót `Ctrl+K`/`Cmd+K`, `Escape`, grupowanie i filtrowanie tras oraz narzędzi, wybór strzałkami i `Enter` (trasa, narzędzie, wywołanie — właściwy adres i identyfikator), brak trafień z dwiema podpowiedziami oraz powrót fokusa. Zrzuty okna z wynikami (EN, 1440 px i PL, 375 px) są publikowane jako artefakt CI w `docs/proof-i18n/shots/` (katalog generowany, poza repozytorium).


## 47. Rate limiting wywołań narzędzi (R125, L2)

`tools/call` ma limiter token bucket w pamięci procesu: osobny koszyk na token
(globalny limit wywołań) i osobny na parę `(token, narzędzie)`. Klucz zawiera
id tokenu albo skrót poświadczenia — nigdy surowy token. Limiter działa przed
`readOnly`, autoryzacją i preflightem płatnych wywołań, więc odmowa nie uruchamia
handlera, nic nie zapisuje i nie zużywa budżetu płatnego wywołania. `tools/list`
i `resources/read` nie przechodzą przez ten limiter. Limity OAuth, feedbacku i
eventów zostają bez zmian.

### Zmienne środowiskowe

| Zmienna | Domyślnie | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED` | `1` | Włącznik limitera `tools/call`; `0`, `false`, `off` albo `no` wyłącza go całkowicie. |
| `AGENT_ENV_TOOLS_RATE_LIMIT_BURST` | `600` | Maksymalny rozmiar koszyka (burst) dla tokenu i dla pary `(token, narzędzie)`. |
| `AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE` | `1200` | Uzupełnianie koszyka tokenu: wywołania na minutę. |
| `AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE` | `300` | Uzupełnianie koszyka pary `(token, narzędzie)`: wywołania na minutę. |

Pojemność koszyka to `min(BURST, rate)` dla danego koszyka, więc niski limit na
minutę nie jest obchodzony dużym burstem. Niepoprawne lub niedodatnie wartości
wracają do domyślnych. Koszyki są ulotne (stan w pamięci procesu): wpis
bezczynny dłużej niż 10 minut jest usuwany przy sprawdzeniu, a mapa ma twardy
limit 10 000 wpisów (najstarsze są usuwane). Restart procesu zeruje liczniki.

### Zachowanie po przekroczeniu

- Odpowiedź HTTP ma status `429` i nagłówek `Retry-After` z liczbą całkowitą
  sekund (`>= 1`) wyliczoną z czasu do uzupełnienia brakującego żetonu.
- Wynik narzędzia ma `isError: true` i kopertę odmowy R114: `code:
  "RATE_LIMITED"`, `reason: "rate_limited"`, `retryable: true`, `requestable:
  false`, `approvable: false`, `retryAfterMs` i `retryAfterSeconds`. Ta sama
  koperta jest w `structuredContent` i w `_meta["io.github.LukaszZAtos/agent-env/authorizationDenial"]`;
  tekst wyniku ma `code: "RATE_LIMITED"`.
- Benchmark `scripts/bench-server.mts` (bramki `Server speed and memory` i `Server startup and memory gate`) wyłącza limiter przez `AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED=0`, bo wykonuje ponad 900 wywołań `memory_list` jednym tokenem w kilka sekund.
- Odmowa nie zużywa żetonu z koszyka, nie uruchamia handlera i nie tworzy
  pokwitowania płatnego wywołania. Komunikat nie zawiera surowego tokenu ani
  listy dozwolonych wartości.

Przykład nagłówków i fragmentu odpowiedzi:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 60
Content-Type: application/json

{"jsonrpc":"2.0","id":125,"result":{"isError":true,"structuredContent":{"version":1,"code":"RATE_LIMITED","reason":"rate_limited","retryable":true,"retryAfterMs":60000,"retryAfterSeconds":60}}}
```

### Audyt bez sekretów

Każda odmowa dopisuje zdarzenie do `TraceStore` (`kind: "tool"`, `tool`,
`status: "error"`, `error: "RATE_LIMITED"`) z `meta.rateLimit` zawierającym
`result: "denied"`, `tool`, `tokenRef` (id tokenu albo skrót `tok_…`),
`retryAfterMs`, `retryAfterSeconds` i `scope` (`token` albo `tool`). Argumenty,
token i sekrety nie trafiają do zdarzenia. Strukturalny log na stderr ma
poziom `warning` i również tylko `tokenRef`, narzędzie oraz wynik.

### Testy

- Jednostkowy test limitera (czas podstawiony): granica, odmowa bez zużycia,
  `Retry-After`, osobne koszyki tokenów i narzędzi, TTL/sprzątanie, limit
  rozmiaru i wyłącznik.
- Test HTTP w `console/tests/execution-security.test.ts`: `429` +
  `Retry-After`, koperta `RATE_LIMITED` w `structuredContent`/`_meta`, osobne
  koszyki dla tokenów i narzędzi, `tools/list` i `resources/read` bez limitu,
  audyt w trace i wyłącznik.
- Test płatnego wywołania w `console/tests/token-budget.test.ts`: wywołanie
  odrzucone przez limiter nie tworzy pokwitowania i nie zapisuje danych, więc
  budżet płatny zostaje bez zmian.

## 48. Automatyczne aktualizacje z GitHuba co 12 h (R148, R382, R395, R404)

Konsola i serwer `/mcp` aktualizują się z gałęzi `main` repozytorium
`LukaszZAtos/mcp-aio` co 12 h. Funkcja jest **domyślnie włączona** (R382); po
samej instalacji nie trzeba ustawiać żadnej zmiennej. `AGENT_ENV_AUTO_UPDATE=0`
(lub `false`, `off`, `no`) wyłącza funkcję.

| Zmienna | Domyślnie | Opis |
| --- | --- | --- |
| `AGENT_ENV_AUTO_UPDATE` | `1` | `0` wyłącza auto-update; brak zmiennej włącza. |
| `AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS` | `12` | Odstęp sprawdzeń w godzinach. |
| `AGENT_ENV_AUTO_UPDATE_DIR` | `$AGENT_ENV_HOME/auto-update` | Katalog wersji, `current`, `state.json` i plików tymczasowych. |
| `AGENT_ENV_AUTO_UPDATE_BRANCH` | `main` | Gałąź do sprawdzania. |

Cykl: API GitHub zwraca SHA (`/repos/LukaszZAtos/mcp-aio/commits/<branch>`),
tarball wyłącznie z HTTPS `codeload.github.com` jest sprawdzany pod kątem
rozmiaru i kompletności, rozpakowywany do `versions/<sha>/`, a gdy istnieje
manifest wydania, weryfikowany jest podpis Ed25519, klucz, SHA-256 plików i
wersja. Potem następuje budowa (`npm ci` i `npm run build` w root i `console/`),
test zdrowia na tymczasowym porcie przez `GET /api/health`, atomowa podmiana
symlinku `current` i krótkie okno obserwacji (R395): health check plus jedno
prawdziwe wywołanie `task_list` na nowej wersji. Gdy nowa wersja zawiedzie po
przełączeniu, aktualizator przywraca poprzednią wersję, restartuje ją i
zapisuje `lastResult: rollback` z powodem `watch failed: ...; rolled back to
<sha>; old version kept` oraz `failedSha` z `failedAttempts: 3`, więc ten SHA
nie jest ponawiany. Po udanym oknie następuje łagodny restart (nasłuch
zamknięty, trwające żądania dokończone, wyjście kodem `75` dla
`bin/entrypoint.mjs`, który startuje z `current`).

Ręcznie: `mcp-aio update --status` wypisuje bieżącą i poprzednią wersję, wynik
ostatniej próby i powód; `mcp-aio update --status --json` daje ten sam stan
jako JSON (ostatni event watchdoga, liczniki prób, `failedShas`, terminy
następnych sprawdzeń); `mcp-aio update --rollback` atomowo przełącza
`current` na ostatnią dobrą wersję i oznacza wersję, z której wraca, jako
nieponawianą; `mcp-aio update --watch` uruchamia watchdoga w pierwszym planie.
Polecenia działają w kontenerze i w lokalnym CLI (`node dist-server/stdio.mjs
update ...`).

Watchdog (R404) sprawdza działającą wersję co 2 minuty (`/api/health` z
`ok: true` i jedno wywołanie `task_list` przez `/mcp` w oknie 10 s). Po awarii
restartuje ją z backoffem (15 s bazowo) maksymalnie 2 razy, a potem wycofuje
`current` do poprzedniej dobrej wersji i zapisuje `watchdog_restart` albo
`watchdog_rollback` z powodem. Używa tej samej blokady `.locks/auto-update.lock`
co aktualizator i pomija cykl, gdy jest zajęta lub gdy trwa celowe przełączenie
(`switching: true`).

Każda odmowa (błąd pobrania, podpisu, budowy lub testu zdrowia) zostawia
poprzednią wersję, zapisuje jednoliniowy powód w `state.json` (bez sekretów i
stack trace), nie restartuje na zły kod i przesuwa następne sprawdzenie o
interwał. Zapis stanu to plik tymczasowy i `rename`, więc `state.json` nigdy
nie jest zapisany w połowie. Jeśli nowa wersja nie wstanie, entrypoint
przełącza `current` na `previousSha` i uruchamia poprzednią wersję. Po 3
nieudanych próbach tego samego SHA sprawdzanie kończy się
`attempt_limit_reached` do następnego nowego SHA.

Status jest w **Ustawienia → Automatyczne aktualizacje** i pod
`GET /api/system/auto-update` (wymaga tokenu z zakresem `admin`). Odpowiedź ma
`enabled`, `intervalHours`, `branch`, `dir` oraz `state` (`lastCheckAt`,
`lastResult`, `reason`, `foundSha`, `currentSha`, `previousSha`,
`nextCheckAt`, `failedAttempts`). Dane w `AGENT_ENV_HOME` (storage,
`oauth-state.json`, `usage-learning`, snapshoty) zostają poza katalogiem
auto-update i nie są podmieniane. Auto-update nie wdraża strony marketingowej
ani Cloudflare; dotyczy tylko procesu Node/Docker. Pusty rejestr zaufanych
kluczy (`release-public-keys.json`) oznacza, że manifest obecny w sieci jest
odrzucany z `MANIFEST_KEY_UNKNOWN`; gdy manifestu nie ma, działa HTTPS + test
zdrowia. Pełny opis: `console/docs/auto-update.md`, dowód:
`console/docs/proof/r382-auto-update-dry-run.md` (pięć przebiegów, w tym zły
podpis i niekompletne pobranie) oraz
`console/docs/proof/r395-auto-update-rollback.md` (szósty przebieg: błąd
tool call po przełączeniu i automatyczny rollback).

## 49. Elicitation URL mode i płatne wyzwania (R150, luka L4)

### Rezerwacja środków dla narzędzia płatnego

Jeśli narzędzie ma pasujący budżet, przed jego uruchomieniem MCP zapisuje
`reserved` w `paid/receipts.jsonl`. Kwota ogranicza dostępne środki do czasu
zapisania wyniku z tym samym `consentId`. Wynik `paid` obciąża budżet raz.
Wyniki `payment_required` i `error` zwalniają środki. Odmowa z powodu
braku środków pozostawia zgodę operatora do ponownego użycia w okresie
jej ważności. Budżet projektu korzysta z pola `taskClass`. Starszych
pokwitowań bez tego pola nie można przypisać do projektu.

Po awarii procesu sprawdź wpisy `reserved` bez wyniku i porównaj je
z rozliczeniem dostawcy. Restart nie zwalnia takich kwot automatycznie.
Nie ponawiaj płatności przed wyjaśnieniem rozbieżności.

Z katalogu `console/` uruchom polecenie z tym samym `AGENT_ENV_HOME`
i ewentualnym `AGENT_ENV_PAID_RECEIPTS_FILE`, którego używa serwer.

```sh
npx tsx agent-env-mcp-server/src/index.ts --paid-consent pending
```

Lista obejmuje również trwające wywołania. Sprawdź identyfikator, narzędzie,
kwotę, walutę i czas. Potwierdź zatrzymanie procesu wykonawczego na właściwym
hoście oraz wynik u dostawcy. Jeśli wynik jest nieznany, pozostaw rezerwację.
Jeśli dostawca potwierdził brak obciążenia, rozlicz pojedynczy wpis.

```sh
npx tsx agent-env-mcp-server/src/index.ts --paid-consent reconcile --reservation "$ID" --outcome not-charged --confirmed-stopped
```

Wstaw identyfikator rezerwacji z listy jako `ID`. Dla potwierdzonego
obciążenia użyj `--outcome charged`. Polecenie rozlicza pełną zarezerwowaną
kwotę w lokalnym budżecie. Nie wysyła płatności ani zwrotu do dostawcy.
Powtórzenie tej samej decyzji zwraca poprzednie pokwitowanie. Sprzeczna
decyzja lub nadal aktywny lokalny PID blokuje zapis. Starsze wpisy bez PID
wymagają ręcznego potwierdzenia zakończenia pracy, podobnie jak procesy
na innym hoście lub w innej przestrzeni PID.

### Wyzwania płatnicze

MCP 2026-07-28 mówi, że serwery **MUST NOT** proszą form mode o hasła,
klucze API, tokeny ani dane płatnicze; do tego służy URL mode (`mode: "url"`,
`message`, `url`). Klient pokazuje domenę i pyta o zgodę; nie pobiera URL-a
automatycznie i serwer też go nigdy nie pobiera.

### Możliwości klienta

`clientSupportsElicitationMode(ctx, 'form' | 'url')` czyta
`capabilities.elicitation` z koperty 2026-07-28: pusty obiekt `{}` oznacza
tylko form, `{ form: {} }` tylko form, `{ url: {} }` tylko URL, a
`{ form: {}, url: {} }` oba tryby. `clientSupportsElicitation` zostaje jako
wrapper na form dla zgodności. Form mode nadal służy wyłącznie brakującemu
parametrowi odczytu (`path`, `key`, `id`, `name`, `goalId`); nie prosi o
sekrety.

### Płatny 402 / MPP / x402

- Klient modern z `elicitation.url` i wyzwaniem zawierającym bezpieczny URL
  (`url`, `checkoutUrl`/`checkout_url`, `paymentUrl`/`payment_url`,
  `authorizationUrl`/`authorization_url`, approval/verification URI) dostaje
  `input_required` z jednym `elicitation/create` w URL mode i podpisanym
  `requestState`. Dotychczasowy payload `PAYMENT_REQUIRED` zostaje w
  `structuredContent` z `autoPay: false`, `paid: false`,
  `budgetCharged: false`.
- Klient bez `elicitation.url` (tylko form, brak elicitation np. Hermes, era
  legacy) dostaje dotychczasowy błąd `PAYMENT_REQUIRED` z tekstowym
  `next_step`; nie dostaje `mode: "url"`.
- `validateElicitationUrl` / `urlElicitation` w
  `console/agent-env-mcp-server/src/lib/elicitation.ts` przyjmują
  wyłącznie `https:`, odrzucają dane logowania w URL oraz tokeny, klucze i
  sekrety w query lub fragmencie, a także host spoza allowlisty. Komunikaty
  błędów nie zawierają pełnego URL-a ani sekretów.
- `AGENT_ENV_ELICITATION_URL_ALLOWED_HOSTS` to opcjonalna lista hostów
  dostawcy rozdzielona przecinkami; domyślnie pusta, czyli każde HTTPS jest
  dozwolone. Warto ją ustawić, gdy znasz domeny checkoutu dostawcy.
- Niebezpieczny URL (HTTP, `user:pass@`, token w query, host spoza listy) jest
  odrzucany z czytelnym powodem w `next_step`, a URL nie pojawia się w
  odpowiedzi. Nie ma automatycznego `fetch` ani automatycznej płatności.
- Po powrocie użytkownika z URL-a ponowny call przechodzi normalny preflight:
  potrzebna jest nowa jednorazowa zgoda operatora (albo odmowa
  `PAID_CONSENT_REQUIRED`), a sukces płatności nie jest zakładany.
- R162 (MCP 2026-07-28): URL-mode `elicitation/create` ma tylko `mode`,
  `message` i `url` — bez pola `elicitationId`. Serwer nie wysyła
  `notifications/elicitation/complete` (usunięte w 2026-07-28) i nie patchuje
  prywatnego API SDK. Odpowiedź (`accept`, `decline`, `cancel`) wiąże z
  wywołaniem wyłącznie podpisany `requestState`; ponowny call z
  `inputResponses.payment` przechodzi normalny preflight. Klient bez
  `elicitation.url` nadal widzi `PAYMENT_REQUIRED` bez `mode: "url"`.
- Receipts, trace i pliki stanu nie zawierają URL-a wyzwania, nagłówków
  dostawcy ani sekretów.

Kod: `console/agent-env-mcp-server/src/lib/elicitation.ts`,
`console/agent-env-mcp-server/src/irreversible/mrtr.ts`,
`console/agent-env-mcp-server/src/paid/guard.ts`,
`console/agent-env-mcp-server/src/runtime.ts`,
`console/agent-env-mcp-server/src/tools/gateway.ts` (`tool_dispatch` przekazuje
`structuredContent`/`_meta` przy `input_required`). Testy rozszerzają
`tests/mcp-apps.test.ts` i `tests/execution-security.test.ts` (88 suit bez
nowej suity). R162: brak `elicitationId` i brak powiadomienia
`notifications/elicitation/complete` w nowoczesnym `elicitation/create`, testy
wiązania odpowiedzi podpisanym `requestState`; proof:
`console/docs/proof/r150-elicitation-url-mode.md`,
`console/docs/proof/r158-elicitation-complete.md` i
`console/docs/proof/r162-elicitation-2026-07-28.md`.
Wersja 0.1.72, 382 narzędzia w 53 grupach, bez publikacji, tagu, force push,
zmian `nightly` i strony.

## 50. Sampling, roots i subskrypcje zasobów klienta (R159, luka L7)

- **Roots:** legacy session pyta klienta o `roots/list` po `initialize` i po
  `notifications/roots/list_changed`. Przyjmuje tylko istniejące katalogi
  `file://` (maks. 20, bez duplikatów). To **dodatkowa** allowlista obok
  `AGENT_ENV_WORKSPACE_DIR` (najpierw workspace, potem roots; sandbox bez zmian).
  Brak capability, błąd `roots/list` lub pusty wynik = dawny workspace. Cache
  jest per sesja i znika przy zamknięciu sesji; era 2026-07-28 nie ma
  push `roots/list`.
- **Subskrypcje:** serwer reklamuje `resources.subscribe: true` i
  `resources.listChanged: true`. Legacy: `resources/subscribe` /
  `resources/unsubscribe` plus `notifications/resources/updated` tylko dla
  subskrybujących sesji po udanym zapisie. Modern: `subscriptions/listen` na
  wspólnym busie per token (POST z zapisem powiadamia GET tego samego tokenu,
  bez wycieku między tokenami/sesjami). Powiadomienie niesie tylko URI.
  Stabilne zasoby (`agentenv://setup`, `manual`, `playbooks*`, `profiles`,
  `ui://*`) są odrzucane z `-32602`; subskrybuj zmienne, np.
  `agentenv://tasks`, `agentenv://memory/<key>`, `agentenv://skills/<slug>`.
- **Zmiany listy narzędzi (R170/R175):** udane `pattern_analyzer_promote_macro`,
  zapis lub usunięcie makra w `/api/pattern-analyzer/macros`, udane
  `mcp_bridge_sync`, `mcp_bridge_toggle`, `mcp_bridge_remove`,
  `mcp_bridge_repin` i `mcp_bridge_add` z `exposeNativeTools: true` oraz udane
  endpointy REST mostka (`POST /api/mcp-bridge/servers` gdy serwer wystawia
  natywne narzędzia, `PATCH`, `sync`, `repin`, `DELETE`) wysyłają
  `notifications/tools/list_changed`. Od R175 powiadomienie jest rozgłaszane do
  wszystkich podłączonych busów i aktywnych sesji legacy, bo makra i mostek są
  wspólne dla tokenów z odpowiednim profilem; niesie tylko metodę i
  `subscriptionId` (bez treści narzędzi). Modern: dostaje je tylko
  `subscriptions/listen` z `toolsListChanged: true`; klient bez flagi nic nie
  dostaje. Legacy: `sendToolListChanged()` na aktywnych sesjach. Błędy walidacji
  i nieznane id w REST nic nie wysyłają; `memory_set`, odczyty i
  `resources/read` nadal nic nie wysyłają.
  `prompts: {}` jest reklamowane bez `listChanged` (R176), więc filtr
  `promptsListChanged: true` nie jest potwierdzany w ack; lista promptów jest
  stała (5 wbudowanych promptów), więc serwer nie wysyła pustych
  `notifications/prompts/list_changed`; szablony Prompt Studio czyta się przez
  `prompt_list`/`prompt_get` i natywny prompt `template` (`slug`,
  `variables_json`). Serwer nie reklamuje też `completions: {}` w
  `server/discover` ani `initialize`.
- **Zmiany listy zasobów (R164):** udany zapis, który dodaje, zmienia nazwę
  lub usuwa dynamiczny zasób (`memory_set` nowego klucza, `memory_delete`,
  `skill_create`/`skill_delete`, `task_add`/`task_remove`,
  `goal_create`/`goal_delete`, `handover_save`, `prompt_save`/`prompt_delete`,
  `workflow_save`/`workflow_delete`), wysyła
  `notifications/resources/list_changed`. Modern: publikacja na tym samym
  busie per token; dostaje ją tylko strumień `subscriptions/listen` z
  `resourcesListChanged: true` (z tym samym `subscriptionId`). Legacy:
  `sendResourceListChanged()` tylko na połączonej sesji. Aktualizacja samej
  treści daje `resources/updated` bez `list_changed`; inny token nic nie
  dostaje, a `ttlMs` listy bez zmian.
- **Sampling:** domyślnie wyłączony. `AGENT_ENV_SAMPLING_ENABLED=1` pozwala
  `ai_complete` na fallback do modelu klienta, gdy brak skonfigurowanego
  providera. Zgoda jest po stronie klienta; żądanie nie zawiera narzędzi
  (brak pętli), prompt/system są redagowane, wynik też, limity: 24k promptu,
  4k systemu, 1024 tokeny, 30 s, jedno żądanie. Brak capability, odmowa,
  timeout lub wyłączony flag utrzymuje dotychczasowy błąd providera. Modern:
  `input_required` z `sampling/createMessage`; legacy: push API. Sampling to
  capability klienta, więc serwer nie reklamuje własnego. Sampling jest
  przestarzały w specyfikacji MCP od 2026-07-28 (SEP-2577) i pozostaje
  funkcjonalny przez co najmniej dwanaście miesięcy, ale nowe implementacje nie
  powinny go dodawać. Tutaj fallback zostaje domyślnie wyłączony
  (`AGENT_ENV_SAMPLING_ENABLED=0`, D7/D22); deprecacja niczego nie zmienia.

Kod: `console/agent-env-mcp-server/src/lib/client-roots.ts`,
`console/agent-env-mcp-server/src/lib/resource-subscriptions.ts`,
`console/agent-env-mcp-server/src/lib/client-sampling.ts`,
`console/agent-env-mcp-server/src/tools/workspace.ts`,
`console/agent-env-mcp-server/src/tools/inference.ts`,
`console/agent-env-mcp-server/src/runtime.ts`,
`console/agent-env-mcp-server/src/resources.ts`, `console/server.ts`.
Testy: `console/tests/capability-gaps.test.ts` (istniejąca suita). Proof:
`console/docs/proof/r159-sampling-roots-subscriptions.md`. Wersja 0.1.72,
382 narzędzia w 53 grupach, bez nowych zależności.

## 51. Eksplorator zasobów i promptów konsoli (R173)

Endpointy `GET /api/mcp/resources`, `POST /api/mcp/resources/read`,
`GET /api/mcp/prompts` i `POST /api/mcp/prompts/get` budują serwer w pamięci z
tożsamością wywołującego: `callerId` to `caller.tokenId` (albo `tok_<hash>`
jak na `/mcp`), a `artifactOperator` jest prawdziwe tylko dla `role: admin`.
Token z samym `traces:read` bez `admin` widzi na liście i planszy
`agentenv://artifacts` tylko własne artefakty i nie odczyta cudzego
`agentenv://artifacts/<id>/content` (404); sesja operatora/admin widzi i czyta
wszystkie. `resources/read` na `/mcp`, ranking narzędzi i
`enforcePolicyGates: false` eksploratora bez zmian. Testy w
`console/tests/large-results.test.ts` i `console/tests/self-improvement.test.ts`
(sekcja P5/R168). Proof: `console/docs/proof/r173-console-ownership.md`.

## 52. Izolacja artefaktów na REST `/api/artifacts*` (R182, L1 rundy 20)

Endpointy `GET /api/artifacts`, `GET /api/artifacts/:id` i
`POST /api/artifacts/:id/grep` liczą dostęp jak R173: `artifactAccessFor(req)`
zwraca `operator: true` dla `role: admin` (widzi wszystkie artefakty) albo
`ownerId` z `caller.tokenId` (z fallbackiem `tok_<hash>` dla tokenu bez id).
`list`, `readLines` i `grep` dostają ten sam obiekt `access`, więc token widzi
tylko własne artefakty, a cudzy identyfikator daje 404 (nie 403 i bez treści).
`ArtifactSpillStore.stats(access?)` filtruje zbiór przed sumami, więc `stats`
w `GET /api/artifacts`, w narzędziu `artifact_list` i na planszy
`agentenv://artifacts` liczy tylko widoczne artefakty; wywołania bez `access`
(operator/kontekst globalny) działają jak dotąd. `DELETE /api/artifacts/:id`
nadal wymaga `admin`. Kształt odpowiedzi dla właściciela i admina bez zmian;
`GET /api/mcp/resources` i `/api/tasks` z R173 bez zmian. Testy w
`console/tests/large-results.test.ts` (sekcja 4b: tokeny `traces:read` A i B,
listy, `GET`/`grep` cudzego 404, właściciel 200, admin widzi oba, `DELETE`
agenta 403). R193 (L1 rundy 21) przekazuje ten sam `artifactAccessFor(req)`
w `GET /api/runs/:id` i `GET /api/traces/:id` przy `stores.artifacts.list(...)`,
więc lista artefaktów w szczegółach runu/śladu też jest per token (właściciel
widzi swoje, admin wszystkie, obcy token nie widzi cudzych); test w sekcji 4b
`console/tests/large-results.test.ts` obejmuje oba endpointy. Proof:
`console/docs/proof/r182-artifacts-isolation.md` i
`console/docs/proof/r193-runs-traces-artifacts.md`.

## 53. Webhooki Events zgodne z draftem ChatGPT (R184, L2 rundy 20)

`events/subscribe` przyjmuje teraz dwa warianty. Legacy bez zmian:
`{ name, url, arguments?, ttlMs?, verify? }` zwraca `{ subscription, secret }`.
Draft ChatGPT/OpenAI MCP Events:
`{ name, arguments?, cursor?, ttlMs?, delivery: { mode: "webhook", url, secret } }`
zwraca płaskie `{ resultType: "complete", id, refreshBefore, cursor, truncated }`
i nie generuje własnego sekretu. `delivery.secret` musi mieć postać `whsec_` +
base64 klucza o zdekodowanej długości 24–64 B; zły sekret to `-32602`, a błąd
nie powtarza sekretu. W subskrypcji zapisuje się tylko skrót klucza HMAC.
ID draftu jest deterministyczne: SHA-256 z `(ownerId, name, canonical(arguments),
url)`, prefiks `wsub_` i 32 znaki hex. Ponowne `subscribe` z tymi samymi
parametrami (także przy innej kolejności kluczy `arguments`) daje to samo ID,
aktualizuje rekord i podmienia klucz podpisu; inny właściciel dostaje inne ID.
`refreshBefore` to 80% TTL, `truncated` odzwierciedla niedostępny już kursor,
a rekord ma `protocol: "legacy" | "draft"` (stare pliki `webhooks.json` czytają
się jako `legacy`).

Weryfikacja draftu wysyła POST `{ type: "verification", challenge }` przez
`validateWebhookTarget` (SSRF, limity, bez redirectów) z unikalnym
`webhook-id`, `webhook-timestamp`, `webhook-signature` i
`X-MCP-Subscription-Id`. Wymaga odpowiedzi 2xx i tego samego `challenge`
w JSON (porównanie w stałym czasie). Błąd, zły lub brak echa albo timeout daje
`-32015 CallbackEndpointError` z bezpiecznym `data.reason`
(`challenge_failed` albo `timeout`), bez sekretu i challenge. Legacy
`verify: true` działa po staremu.

Dostawa draftu ma body `{ eventId, name, timestamp, data, cursor }` i nagłówki
`X-MCP-Subscription-Id`, `webhook-id` równe `eventId`, `webhook-timestamp`,
`webhook-signature` (Standard Webhooks, klucz klienta) oraz opcjonalny
`webhook-attempt`. Legacy body i nagłówki bez zmian. `events/unsubscribe`
przyjmuje `{ id }` albo selektor draftu
`{ name, arguments?, delivery: { mode: "webhook", url } }`. Selektor liczy ID
dla właściciela wywołującego, jest idempotentny dla draftu (brak rekordu to
`removed: false`) i nie anuluje subskrypcji innego tokenu. Testy: sekcja 9b
`console/tests/events-extension.test.ts`; docs: `console/docs/events.md`;
proof: `console/docs/proof/r184-events-webhooks-draft.md`. Wersja 0.1.72,
382 narzędzia w 53 grupach, 88 suit, bez nowej zależności.

## 54. Izolacja REST Events i 128-bitowe `taskId` (R186, L6 i L7 rundy 20)

`GET /api/events/subscriptions` i `GET /api/events/deliveries` przekazują
tożsamość wywołującego do magazynu webhooków:
`access: { ownerId: caller.tokenId ?? null, operator: caller.role === 'admin' }`,
tak jak MCP `events/subscriptions` i `events/deliveries`. Token nie-admin z
`traces:read` widzi tylko własne subskrypcje i dostawy; `summary`, `cursor`,
`hasMore` i nazwy eventów liczą się na przefiltrowanym zbiorze. Cudzy
`subscriptionId` daje 404 `subscription_unknown`, a sesja operatora/admin widzi
wszystkie wpisy. `TaskJobStore.create()` generuje `taskId` jako `task_<32 hex>`
(128 bitów losowości, bez przewidywalnego znacznika czasu); prefiks `task_`,
TTL, prune i kształt odpowiedzi bez zmian. Stare identyfikatory
`task_<base36><10 hex>` nadal działają w `tasks/get`, `tasks/update`,
`tasks/cancel`, `pruneExpired` i `GET /api/tasks`. Testy w
`console/tests/deliveries.test.ts`, `console/tests/task-queue.test.ts` i
`console/tests/self-improvement.test.ts` (sekcja P5). Proof:
`console/docs/proof/r186-events-rest-taskid.md`.

## 55. Budżety i trwałe limity per token (R210, G2 / F1 + F5)

Opcjonalny budżet per token działa w UTC i obejmuje okres `day`, `week`
(tydzień ISO od poniedziałku) albo `month` (miesiąc kalendarzowy). Można ustawić
limit tokenów, limit kwoty USD albo oba, próg ostrzeżenia `warningPct`
(domyślnie 80) i tryb `report` (domyślnie, zero-config: tylko licznik i stan
w `_meta`, bez blokowania) albo `enforce` (twarda odmowa po przekroczeniu).
Operator (sesja bez tokenu) zawsze jest bez limitu; token bez budżetu nie ma
licznika ani nowych pól w `_meta`.

### Konfiguracja (plik i API)

Budżet jest polem `budget` rekordu tokenu w `tokens.json` (nie jest zwracany
przez `/api/access`, `/api/costs` ani listę tokenów):

```json
{
  "id": "tok_0123456789",
  "label": "host-a",
  "budget": {
    "period": "day",
    "limitTokens": 200000,
    "limitUsd": 2.5,
    "warningPct": 80,
    "mode": "enforce"
  }
}
```

- `period`: `day`, `week` albo `month` (domyślnie `day`).
- `limitTokens`: dodatnia liczba całkowita; `limitUsd`: dodatnia liczba USD.
  Wymagany co najmniej jeden limit. `mode`: `report` (domyślnie) albo
  `enforce`; można też podać `enforce: true`.
- `inputUsdPerMTok` / `outputUsdPerMTok` (opcjonalnie): własne stawki USD za
  milion tokenów. Bez nich koszt USD wywołania liczy się z katalogu cen
  `resolveModelPricing()` (domyślny model z `console/agent-env-mcp-server/src/lib/profiler.ts`).
- Trwały licznik okien to `token-budget-state.json` w `AGENT_ENV_HOME`
  (`AGENT_ENV_TOKEN_BUDGET_STATE_FILE` zmienia ścieżkę). Każdy odczyt i zapis
  licznika idzie przez `withLock` z `console/agent-env-mcp-server/src/lib/lock.ts`
  i atomowy zapis, więc licznik przeżywa restart procesu; okno startuje od zera
  po zmianie okresu. Token bez budżetu nigdy nie tworzy wiersza licznika.
- REST tylko dla `admin` (scope `admin` i sesja operatora):
  `GET /api/token-budgets`, `PUT /api/token-budgets/:tokenId`,
  `PUT /api/tokens/:id/budget`, `DELETE /api/tokens/:id/budget` (albo
  `POST /api/tokens` z polem `budget`). Wyczyść budżet, wysyłając `null`,
  `{ "enabled": false }` lub `DELETE`. Panel kosztów pokazuje budżet, zużycie i
  pozostałą kwotę per token tylko wtedy, gdy `/api/costs` zwróci sekcję
  `tokenBudgets` (wyłącznie admin). Token bez `admin` nie dostaje tej sekcji,
  także dla własnego tokenu; `GET /api/token-budgets` i zapis dają mu 403.

### Egzekwowanie na `/mcp`

Bramka w middleware `tools/call` w `console/agent-env-mcp-server/src/runtime.ts`
działa przed limitem tempa z `console/agent-env-mcp-server/src/lib/tool-rate-limit.ts`,
przed read-only, autoryzacją i preflightem płatnych wywołań. Odmowa w trybie
`enforce` nie uruchamia handlera, nie zużywa koszyka limitera tempa i zwraca:

- HTTP `429` z nagłówkiem `Retry-After` (liczba sekund do końca okna, `>= 1`)
  oraz `TOKEN_BUDGET_EXCEEDED` w treści, `structuredContent` i kopercie
  `_meta["io.github.LukaszZAtos/agent-env/authorizationDenial"]` (`retryable: true`,
  `approval: false`, `tokenBudget` z pełnym stanem);
- wpis w trace (`error: "TOKEN_BUDGET_EXCEEDED"`, `meta.tokenBudget.result: "denied"`,
  `tokenRef` jako `tok_…` albo id tokenu, nigdy surowy token) i log warning;
- każdy wynik wywołania tokenu z budżetem ma `_meta.tokenBudget`: `scope: "token"`,
  `period`, `mode`, `state` (`ok`/`warning`/`stop`), `usedTokens`, `limitTokens`,
  `remainingTokens`, `usedPct`, `usedUsd`, `limitUsd`, `remainingUsd`, `calls`,
  `windowStart`, `windowEnd`, `resetsAt`, `retryAfterSeconds`, `exceeded`,
  `exceededBy`, `blocked`, `message`, `hint`. W trybie `report` `blocked` jest
  zawsze `false` i wywołanie przechodzi nawet przy `state: "stop"`; przekroczenie
  progu ostrzeżenia daje `state: "warning"`. Odmowa budżetu nie miesza się z
  kodem `TOKEN_BUDGET_EXCEEDED` budżetu sesji R9, który ma `scope: "session"`.
- Limiter tempa i budżet używają tego samego `tokenRef` i tego samego nagłówka
  `Retry-After`; przy obu odmowach wygrywa dłuższy czas oczekiwania.

Testy: `console/tests/token-budget.test.ts` (sekcja R210) — dwa tokeny (jeden z
budżetem, drugi bez), egzekwowanie na `/mcp` i przed handlerem, próg ostrzeżenia,
tryb tylko raport, limit USD, trwałość licznika po restarcie aplikacji, izolacja
widoku (token bez `admin` nie widzi budżetów) i operator bez limitu. Proof:
`console/docs/proof/r210-token-budgets.md`. Wersja 0.1.72, 382 narzędzia / 52
grupy / 88 suit bez zmian.

## 56. Agent panel for a token or host (R212, G4)

`AgentPanelView` (`console/src/views/AgentPanelView.tsx`, navigation id
`agent-panel`, URL `?view=agent-panel`) is one admin-only screen per token or
host. The view passes `isAdmin` from the operator session (role `admin` or
scope `admin`). A non-admin session sees only the Admin only notice and the
view does not request admin routes; existing admin routes still answer 403 for
a non-admin token.

Data sources are existing console routes: `/api/access` (tokens, scopes,
profiles, `mcpHttpBaseUrl`), `/api/token-budgets`, `/api/costs` (`report.byToken`),
`/api/consents/oob?all=1`, `/api/tasks?jobFilter=active&jobLimit=20`,
`/api/mcp/sessions`, `/api/events/subscriptions`, `/api/events/deliveries`,
`/api/traces?status=error&limit=100`, `POST /api/tokens` and
`DELETE /api/tokens/:id`. Parsers live in `console/src/lib/agent-panel.ts` and
keep only safe display fields; the selected token filters OOB approvals, MCP
streams and errors. Tasks and Events are operator-wide views because existing
routes do not expose token ownership for tasks and webhooks.

Identity shows label, role, scopes, MCP profile, allowed groups, default
session, created, expires, last activity and uses. Usage and budget use the
R199 cost report and the R210 per-token period budget (tokens and USD progress,
remaining amounts, state, period, mode, warning threshold, reset). Pending OOB
approvals can be approved or rejected with `POST /api/consents/oob/:id/decide`.
The host selector offers the 20 hosts documented in `console/docs/hosts/`
(`claude-code`, `codex`, `cursor`, `vscode`, `windsurf`, `gemini-cli`,
`copilot-cli`, `goose`, `inspector`, `claude-desktop`, `zed`, `continue`,
`hermes`, `kiro`, `openclaw`, `opencode`, `antigravity`, `grok-build`, `postman`,
`microsoft-365-copilot`). Each template is OAuth-first, carries the endpoint with the
selected token profile (`?profile=gateway` by default) and contains no token
value. Copy uses the clipboard API with a visible status message. The view
can create an agent or admin token with scopes and profile; the raw token is
shown once in a banner with Copy and Dismiss and is not stored in the view
model after dismissal. Revoking the selected active token uses inline
confirmation and immediately blocks host access.

Texts use keys under `nav.agent-panel`, `navShort.agent-panel` and
`agentPanel.*` in all six languages; the 8 themes are unchanged. Proof:
`console/docs/proof/r212-agent-panel.md` and screenshots in
`console/docs/proof/r212/`.

## 57. MCP Apps views for token cost, budget and OOB approvals (R220, G6)

- R220 adds two focused MCP Apps resources over the existing read-only tools:
  `ui://mcp-aio/token-budget` on `mcp_apps_budget` and
  `ui://mcp-aio/oob-approvals` on `mcp_apps_status` (five `ui://` resources in
  total). The existing `_meta.ui.resourceUri` mapping of the three tools is
  unchanged and no new MCP tool is registered (399 tools in 53 groups).
- The server-status and budget views include the new sections: pending OOB
  approvals on `mcp_apps_status` and per-token budgets with `forecast` on
  `mcp_apps_budget`. Token budget data and OOB approval data are returned only
  to an admin caller; other callers see a restricted notice and no rows. The
  OOB payload carries only safe fields (`id`, `tool`, `action`, `status`,
  `tokenId`, `createdAt`, `expiresAt`) plus status counts, with no arguments,
  digests, secrets or raw tokens.
- Approve and Reject call `mcp_apps_status` with optional `approvalId` and
  `decision` (`approved` or `rejected`). A decision needs an admin, a
  writable server and OOB approvals enabled; it goes through
  `OobApprovalStore.decide`. Without those inputs the call is a plain read.
- The console exposes the admin-only preview at `?view=mcp-apps` with the two
  focused views in read-only iframes, the per-token budget table with forecast
  from `GET /api/token-budgets`, the pending OOB table with the existing
  `POST /api/consents/oob/:id/decide` actions, and the list of five resources.
  `GET /api/token-budgets` and `GET /api/costs` add the `forecast` object to
  each token budget row (`basis: "linear_window"`, `elapsedPct`,
  `projectedTokens`, `projectedUsd`, `projectedTokensPct`, `projectedUsdPct`,
  `projectedPct`, `willExceed`, `willExceedBy`, `state`).
- `AGENT_ENV_MCP_APPS=off` still removes every view from `tools/list` while the
  tools keep returning text and `structuredContent`. The views load no CDN and
  keep the CSP meta tag and `prefers-reduced-motion` rules. Full details:
  [mcp-apps.md](mcp-apps.md). Proof:
  `console/docs/proof/r220-mcp-apps.md` and screenshots in
  `console/docs/proof/r220/`.

### 57.1 Third wave: approvals and tasks, memory explorer, test and sandbox inspector (R232, T30)

- R232 adds three focused views and attaches them to existing read-only tools:
  `ui://mcp-aio/approvals-tasks` on `task_list` (pending OOB approvals are read
  through the existing `mcp_apps_status` tool), `ui://mcp-aio/memory-explorer`
  on `knowledge_context`, `memory_list`, `skill_list`, `knowledge_vault_list`
  and `rag_collections`, and `ui://mcp-aio/test-inspector` on `test_failures`
  and `sandbox_list` (the missing test or sandbox part is loaded through the
  other existing read-only tool). There are eight `ui://` resources in total.
- No new MCP tool is registered (tool count unchanged from main); tool descriptions,
  input schemas, output schemas and the existing `_meta.ui` mapping are
  unchanged. `_meta.ui` is still stripped for hosts without MCP Apps and when
  `AGENT_ENV_MCP_APPS=off`, and every attached tool keeps its text and
  `structuredContent` fallback.
- Safe fields only: the board shows task `id`, `title`, `status`, counts and
  safe pending approval fields; the explorer shows memory keys/tags/score/time,
  skills, reflections, vault entries, RAG collection counts and graph edge
  endpoints; the inspector shows run id, counts, failure names/locations,
  sandbox cell fields and execution status/exit code/duration. Approval
  arguments, digests, secrets, task notes, memory values/excerpts, raw content,
  failure messages, output tails, sandbox arguments, stdout, stderr and return
  values are never rendered. Views keep the CSP meta tag, no CDN,
  `prefers-reduced-motion` and `tabindex="0"` scroll regions.
- The console preview at `?view=mcp-apps` adds three cards from
  `GET /api/tasks`, `GET /api/memory`, `GET /api/skills`,
  `GET /api/knowledge-vault`, `GET /api/rag` and `GET /api/sandboxes` with
  reduced safe payloads, and lists all eight resources with their tools. Texts
  use the existing `mcpApps.*` keys in all six languages; the 8 themes are
  unchanged.
- Product site: the MCP Apps section in all six languages and `structured-data`
  now describe eight views and three new sample cards; no manual screenshot
  links were added. Docs: `console/docs/mcp-apps.md`, this section and the
  `console/CHANGELOG.md` entry under 0.1.72. Proof:
  `console/docs/proof/r232-t30-mcp-apps3.md`.

### 57.2 Fourth wave: code health and security scan views (R477)

- R477 adds two focused read-only views attached to existing read-only tools:
  `ui://mcp-aio/code-health` on `code_health` and
  `ui://mcp-aio/security-scan` on `secret_scan`. There are ten `ui://` resources
  in total. No new MCP tool is registered (399 tools in 53 groups, 88 suites,
  version 0.1.76); tool descriptions, schemas and the existing `_meta.ui`
  mapping are unchanged.
- `secret_scan` declares the global `_meta.ui.entrypoints` because it accepts
  `{}`; `code_health` requires `action` and has no entrypoint. Both views render
  only the tool result they receive and make no follow-up tool calls.
- Safe fields only: the code health view shows action, scanned counts,
  complexity threshold, warnings and findings (rule, kind, severity, file,
  line, end line, symbol, metric and server-generated hint message); raw source
  lines are never rendered. The security scan view shows source, target,
  scanned counts, skip counts, warnings, findings (rule, kind, severity, file,
  line, server-redacted match and likelyTestFixture), skipped files and
  warnings; full secrets, raw text and file contents are never rendered.
- `_meta.ui` is still stripped for hosts without MCP Apps and with
  `AGENT_ENV_MCP_APPS=off`; the tools keep text and `structuredContent`.
  The console resource table lists all ten resources; the two new views have
  no admin preview cards. Product site sample cards and six-language copy
  describe ten views. Docs: `console/docs/mcp-apps.md`; proof:
  `console/docs/proof/r477-mcp-apps-code-health-security.md`.



## 58. Operator alerts, token/cost telemetry and budget forecast (R223, G4)

This section is optional operations support. Nothing is enabled by default and
no new MCP tool, profile or scope is added.

### Event types and delivery

Four optional Events types are added to the existing Events extension:

| Type | When it fires | Data (triage only) |
| --- | --- | --- |
| `budget.warning` | a token with a per-token budget crosses its warning percentage, once per budget window | `tokenRef` (`tok_<8 hex>`), period, mode, threshold, state, used/limit tokens and USD, percentages, calls, window start/end, reset time, short `detail`, `forecast` |
| `budget.exceeded` | a token reaches or passes a budget limit, once per budget window (also on a denied call when a limit was lowered) | same fields as `budget.warning` with `threshold: "exceeded"` |
| `slo.warning` | product SLO alerts change and the worst changed severity is warning; one aggregated event per change set | `windowDays`, `changed`, `severity`, `codes`, `metrics`, `details`, `active`, `detail` |
| `slo.critical` | same, with at least one new/changed critical alert | same fields with `severity: "critical"` |

Budget events are owned by the token (`ownerId = tokenId`); SLO events are
shared (`ownerId: null`). Data never carries prompts, tool arguments, result
content, secrets or raw token ids. Threshold markers are stored in the durable
budget counter and reset when the window rolls, so a restart does not repeat a
threshold. SLO state is kept in `$AGENT_ENV_HOME/slo-alert-state.json`; an
identical re-evaluation emits nothing.

Delivery uses the existing Events paths. For webhooks, turn on
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1` and the existing SSRF/HTTP switches
(`AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP`, `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE`
only in tests) and subscribe with `events/subscribe`; signatures, retry policy
and rate limits are unchanged. No email or Slack sender is added. For clients
without Events, subscribe to the new read-only resource `agentenv://alerts`;
the server sends `notifications/resources/updated` (URI only) when an alert is
recorded. The resource lists the last 7 days of alert events and every
per-token budget snapshot with its forecast. Resource, event poll and read are
operator/admin-only; a non-admin token cannot read, list or subscribe.

### Admin read endpoints

- `GET /api/operator-alerts` (scope `admin`): recent budget/SLO alert events
  and `tokenBudgets` with the same rows as `/api/token-budgets`, including the
  snapshot `forecast`. Non-admin callers get 403.
- `/api/token-budgets`, `/api/costs` and `/api/product/metrics` keep their
  admin-only guards. `/api/product/metrics` and the `product_metrics` tool now
  also evaluate SLO changes; a background timer (5 minutes, off with
  `disableScheduler`) does the same so alerts do not depend on an open screen.
- Console UI for alerts/forecast is deferred because R220 was editing the
  console views, i18n and site at the same time; the API and resource above
  are the read path for it.

### Forecast

Each budget snapshot also has `forecast` with `basis: "current_rate"`,
`windowStart`, `windowEnd`, `elapsedMs`, `remainingMs`, burn rates per day,
projected tokens and USD for the window, `daysToLimit` (0 when already at the
limit, rounded up otherwise, `null` without a limit) and `projectedExceeded`.
The warning/exceeded message and alert event add a short forecast sentence
(projected usage, or days to the limit). The forecast uses the same pricing
and window math as the budget charge. The row-level `forecast` added by R220
(`basis: "linear_window"`) stays on `/api/token-budgets` and `/api/costs`; the
snapshot/alert forecast here is the current-rate view with `daysToLimit`.

### OpenTelemetry

With `AGENT_ENV_OTEL=1`, each tool call span also carries `mcp.profile`,
`token.label` (`tok_<8 hex>` or `operator`), `gen_ai.usage.input_tokens`,
`gen_ai.usage.output_tokens` and `mcp.cost.usd_estimated`. The metrics request
adds cumulative sums `mcp.tokens.used` and `mcp.cost.usd` with attributes
`gen_ai.tool.name`, `mcp.profile` and `token.label`, and `mcp.budget.state`
gauge (attributes `budget.state`, `budget.period`, `mcp.profile`,
`token.label`; value is used percent) on budget charge and denial. The existing
`mcp.server.operation.duration` histogram stays the first metric. No argument,
prompt, result content or secret is exported.

Tests: `console/tests/token-budget.test.ts` (R223 section: one signed webhook
delivery per threshold per period with HMAC verification, payload redaction,
forecast in `_meta` and status/event, SLO aggregation, admin-only read,
resource access, OTel names/attributes), plus updated Events list counts in
`events-extension.test.ts` and `host-smoke.test.ts`. Proof:
`console/docs/proof/r223-operator-alerts.md`. Version stays 0.1.72 (399 tools,
53 groups, 88 suites, 7 profiles).

### Prometheus `/metrics` (R230 / R31 T21)

`GET /metrics` in `console/server.ts` returns the Prometheus text exposition
format 0.0.4 with `Content-Type: text/plain; version=0.0.4; charset=utf-8`
and `Cache-Control: no-store`.

**Access: admin-only.** The route uses the same `requireScope('admin')` guard
as `GET /api/operator-alerts` and the other operator routes: a Bearer admin
token (`aenv_...` with the `admin` scope), the console operator session or the
`AGENT_ENV_UI_TOKEN` env token. A request without credentials gets `401`; a
valid token without the `admin` scope gets `403`. Loopback-only was rejected:
the console usually runs behind a TLS reverse proxy or in a container, where
every client appears on loopback, so a peer-IP rule would either trust every
forwarded request or block the real scraper. Prometheus can send the admin
Bearer token directly.

Scrape example (`prometheus.yml`):

```yaml
scrape_configs:
  - job_name: mcp-aio
    metrics_path: /metrics
    scheme: https
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/mcp-aio-admin-token
    static_configs:
      - targets: ['your-server.example']
```

For a local console use `scheme: http` and `targets: ['127.0.0.1:3000']` (port
from `PORT`). Put the admin token in a file readable only by the Prometheus
user; never put it in the label, URL or a commit.

Metric mapping (OTel from the OpenTelemetry subsection above to Prometheus):

| Prometheus metric | Type | Labels | OTel / source | Meaning |
| --- | --- | --- | --- | --- |
| `mcp_server_calls_total` | counter | `profile`, `tool_group`, `tool_name`, `status` | derived from `mcp.server.operation.duration` count by `status` | tool calls; `status` is `ok` or `error` |
| `mcp_server_errors_total` | counter | `profile`, `tool_group`, `tool_name` | series with `status="error"` | failed tool calls |
| `mcp_server_operation_duration_seconds` | histogram | `profile`, `tool_group`, `tool_name`, `status` | `mcp.server.operation.duration` (seconds) | duration with the same buckets plus `+Inf`, `_sum` and `_count` |
| `mcp_tokens_used_total` | counter | `profile`, `tool_group`, `tool_name` | `mcp.tokens.used` | measured or estimated tokens |
| `mcp_cost_usd_total` | counter | `profile`, `tool_group`, `tool_name` | `mcp.cost.usd` | estimated USD cost |
| `mcp_budget_state` | gauge | `budget_state`, `budget_period`, `profile`, `token_label` | `mcp.budget.state` | value is used percent; `budget_state` is `ok`, `warning` or `stop` |

`profile` is the request profile (`gateway`, `full`, ...), `tool_group` is the
catalog group from `TOOL_GROUPS` (unknown names such as bridge tools map to
`other`), `tool_name` is the tool name, `status` is `ok` or `error` and
`token_label` is the short derived label `tok_<8 hex>` (never the raw token
id). The call, error, duration, token and cost series live in process and are
fed by the same tool tracing that writes traces and OTel spans; no new store,
file or timer is added. The budget gauge is computed at scrape time from the
existing per-token budgets (`TokenStore.listWithBudgets` +
`TokenBudgetStore.inspect` snapshots); its `profile` is the token's configured
profile or `default`. Tool arguments, prompts, result content, secrets and raw
token ids never enter a metric name or label.

Tests (R230): `console/tests/token-budget.test.ts` section 6 covers
`401` without auth, `403` for a non-admin token, `200` for an admin token and
operator session, the exact Content-Type, line-by-line 0.0.4 format with HELP,
TYPE, labels, cumulative buckets and `+Inf`, a real `memory_set` call with a
secret-like argument value absent from the output, escaped quotes/newlines in
an error label, and the budget gauge with the short token label. Section 7
covers budget alert markers: one warning and one exceeded per threshold per
period, no repeat, clean markers in the next period. Proof:
`console/docs/proof/r230-r31-prometheus.md`.

### Grafana dashboard and PromQL alert rules (R242 / T34)

The R230 `/metrics` endpoint is unchanged. A ready operator pack lives in
`console/docs/observability/`:

- [grafana-dashboard.json](observability/grafana-dashboard.json) — one Grafana
  dashboard (uid `mcp-aio-operator`) with six panels: calls by status, error
  rate, duration p95, tokens used per second by profile, estimated USD cost by
  profile and per-token budget used percent. The template variables `profile`
  and `tool_group` are filled with `label_values(mcp_server_calls_total, ...)`
  and default to All (`.*`); every panel also has a Prometheus data source
  variable `DS_PROMETHEUS`.
- [prometheus-alerts.yml](observability/prometheus-alerts.yml) — three alert
  rules in the `mcp-aio-operator` group:
  - `McpAioToolErrorRateHigh`: error rate above 5% for 10 minutes, per profile;
  - `McpAioToolP95LatencyHigh`: p95 duration above 1 second for 10 minutes,
    per profile;
  - `McpAioTokenBudgetNearLimit`: budget used percent at least 80 in
    `warning` or `stop` state for 5 minutes, per profile, period and
    `token_label`.

The thresholds are operator examples. Change them in your own Prometheus or
Grafana; they are not application gates and no server threshold was changed.
The rules are plain PromQL and do not use Grafana variables; the dashboard uses
`profile=~"$profile"` and `tool_group=~"$tool_group"` filters only.

**Access:** `/metrics` stays admin-only (see above): send the admin Bearer
token from a credentials file, never in a URL, label or commit. The same token
also lets Prometheus scrape a local console (`scheme: http`,
`targets: ['127.0.0.1:3000']`, port from `PORT`); the repository scrape
example is under "Prometheus `/metrics` (R230 / R31 T21)" above.

**Prometheus scrape and rules example (`prometheus.yml`):**

```yaml
rule_files:
  - /etc/prometheus/mcp-aio-alerts.yml

scrape_configs:
  - job_name: mcp-aio
    metrics_path: /metrics
    scheme: https
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/mcp-aio-admin-token
    static_configs:
      - targets: ['your-server.example']
```

Copy `prometheus-alerts.yml` to `/etc/prometheus/mcp-aio-alerts.yml` (or
point `rule_files` at your checkout) and reload Prometheus. Put the admin
token in a file readable only by the Prometheus user.

**Import the dashboard in Grafana:** Dashboards → New → Import → upload
`grafana-dashboard.json` (or paste its JSON) → choose the Prometheus data
source for `DS_PROMETHEUS` → Import. Pick one or more values in the Profile
and Tool group selectors; All uses `.*`. The dashboard contains no secrets
and expects no plugin beyond core Prometheus panels.

**Labels and privacy:** the pack only uses labels that exist in the R230
output: `profile`, `tool_group`, `tool_name`, `status`, `budget_state`,
`budget_period`, `token_label` and the histogram bucket `le`. There are no
argument, prompt, result or content labels; `token_label` is the short
`tok_<8 hex>` form, never a raw token id.

Tests (R242): `console/tests/observability-dashboard.test.ts` parses the
dashboard JSON, checks the `profile` and `tool_group` variables, checks the
three alert rules, renders a sample `/metrics` document from
`renderPrometheusMetrics` and verifies that every metric name and label key
used in panel targets, variable queries and rule expressions exists in that
output, is on the allowed label list and never suggests arguments, prompts or
content. Proof: `console/docs/proof/r242-t34-grafana-pack.md`.

## 59. Continuous Improvement: jeden cykl zmiany i raport KPI (R226)

Kazda zmiana (kontekst, wyszukiwanie narzedzi, podpowiedzi, koszty, skaner,
interfejs) przechodzi ten sam mierzalny cykl: pomiar -> diagnoza -> hipoteza
-> test na zamrozonym zestawie -> decyzja `adopted`/`reverted`/`inconclusive`
-> KPI. Szczegoly i przyklady: [continuous-improvement.md](continuous-improvement.md).

- Narzedzia w grupie `optimization_journal`:
  `continuous_improvement_cycle` (odczyt danych i 1-3 propozycje eksperymentow),
  `continuous_improvement_experiment` (akcje `record`, `measure`, `decide`,
  `list`, `get`) oraz `continuous_improvement_report` (KPI z wartoscia obecna,
  poprzednia, zmiana i trendem; eksport JSON/Markdown).
- Eksperyment zapisuje sie tylko z hipoteza, wartoscia przed, SHA-256
  zamrozonego zestawu (domyslnie R221) i trybem porownania (`before_after`
  albo `control_group`). Niekorzystny wynik blokuje `adopted`; `reverted`
  wymaga opisu cofniecia, a kazda decyzja dopisuje linie do ledgera wynikow
  (`source: continuous_improvement`).
- Cykl czyta istniejace klocki: wyniki (`outcome_*`), slady (`trace_*`),
  dziennik optymalizacji (`optimization_journal_*`), feedback
  (`submit_feedback`) i wyniki modulu R225 (kategoria `context`, metryki
  `tokens_pack`, `relevance_accuracy`, `task_success`, `cost`). R243 podlaczyl
  R225 od konca do konca: `context_optimizer feedback` zapisuje wiersz ledgera
  z metrykami pakietu, kazde feedback (sukces i porazka) daje odchylenie
  `dev_context_outcomes`, a eksperyment `context` bez recznych `before` /
  `after` liczy wartosci i delty z prawdziwych pakietow, feedbacku, historii
  promptow i cennika (`contextMetrics`).
- Test R243: `console/tests/context-ci-hook.test.ts`; demo:
  `npx tsx scripts/continuous-improvement-demo.mts` (czesc 2 to prawdziwy
  przeplyw R225). Proof: `console/docs/proof/r243-context-ci-hook.md`.
- Zapis: `$AGENT_ENV_HOME/improvement/experiments.json`; raporty w
  `$AGENT_ENV_HOME/improvement/reports/`. Tekst przechodzi przez redakcje
  sekretow.
- API konsoli (tylko admin): `GET /api/continuous-improvement/report`,
  `GET /api/continuous-improvement/experiments`,
  `POST /api/continuous-improvement/cycle`.

## 60. Tryb read-only, podnoszenie zakresu i hash definicji (R5 część 2)

### Tryb read-only (`AGENT_ENV_READONLY=1`)

Ustaw `AGENT_ENV_READONLY=1` w środowisku procesu konsoli (albo `-e AGENT_ENV_READONLY=1` w `docker run`). Konfiguracja trafia do pola `config.readOnly` (`console/agent-env-mcp-server/src/config.ts`).

Co robi tryb read-only:

- Narzędzia, które nie mają `annotations.readOnlyHint` równego `true`, nie są rejestrowane. Nie ma ich w `tools/list` ani w rejestrze dyspozycji.
- `tools/call` na ukryte narzędzie zapisu zwraca wynik z `isError: true` i treścią JSON `{ "ok": false, "code": "READ_ONLY_MODE", "message": "...", "hint": "..." }`. Hint mówi, żeby użyć narzędzia z `tools/list` z `readOnlyHint: true` albo wyłączyć tryb read-only.
- W profilu `gateway` zostaje tylko `tool_search`; `tool_dispatch` i `code_mode_exec` są ukryte, bo są narzędziami zapisu. Próba wywołania `tool_dispatch` kończy się `READ_ONLY_MODE`.
- `AGENT_ENV_ACCESS=read` i bramka akcji nieodwracalnych nadal działają jako druga warstwa.

Sprawdzenie po włączeniu:

```sh
curl -fsS -X POST 'http://127.0.0.1:3000/mcp?profile=full' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "Authorization: Bearer $AENV_TOKEN" \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/list' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

Lista nie może zawierać `memory_set`, `fs_write`, `fs_delete` ani `tool_dispatch`. Test w `console/tests/execution-security.test.ts` pilnuje obu warunków: listy bez zapisów i odrzuconego `tools/call` zapisu z kodem `READ_ONLY_MODE` i hinccie.

### Podnoszenie zakresu (autoryzacja progresywna)

W profilach wejściowych `gateway` i `minimal` token z minimalnym zestawem scope `["mcp:call"]` (bez scope zapisu) startuje z prawem tylko do odczytu. Profile `full` i `coding` zachowują dotychczasową politykę scope.

1. Pierwsze wywołanie narzędzia zapisu (np. `tool_dispatch` z `memory_set` albo bezpośrednio `memory_set` w profilu `full`) kończy się:
   - statusem HTTP `403`,
   - nagłówkiem `WWW-Authenticate: Bearer error="insufficient_scope", scope="mcp:write", error_description="..."`,
   - wynikiem JSON-RPC z `isError: true` i kodem `MCP_SCOPE_ELEVATION_REQUIRED`; `hint` podaje endpoint podniesienia.
2. Operator albo agent wywołuje jawny endpoint z tym samym tokenem:

```sh
curl -fsS -X POST 'http://127.0.0.1:3000/api/mcp/elevate' \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $AENV_TOKEN" \
  -d '{"ttlSeconds":900}'
# 200: {"ok":true,"scope":"mcp:write","ttlSeconds":900,"grantedAt":"...","expiresAt":"..."}
```

   `ttlSeconds` jest ograniczony do 60–3600 sekund (domyślnie 900). Grant jest związany z tokenem Bearer (skrót SHA-256 nagłówka) i żyje w pamięci procesu konsoli. Restart procesu albo inna replika wymaga ponownego podniesienia.
3. To samo wywołanie narzędzia zapisu przechodzi.

Log podniesień:

```sh
curl -fsS 'http://127.0.0.1:3000/api/mcp/elevations' \
  -H "Authorization: Bearer $ADMIN_SESSION_TOKEN"
# 200: {"ok":true,"activeCount":1,"active":[...],"log":[{"id":"elev_...","label":"...","scope":"mcp:write","ttlSeconds":900,...}]}
```

Endpoint `GET /api/mcp/elevations` wymaga scope `admin` (albo sesji operatora). Każde podniesienie jest też publikowane w kanale zdarzeń konsoli jako `mcp_scope_elevated`. Tokeny z `admin` albo ze stałym scope zapisu (`memory:write`, `traces:write`, `skills:write`, `agents:write`, `agents:command`) nie są pytane o podniesienie.

### Hash definicji narzędzi (`toolsDigest`)

Serwer liczy jeden skrót SHA-256 z całego zestawu zarejestrowanych narzędzi, które profil wystawia w `tools/list`. Dla każdego narzędzia (posortowanego po nazwie) hash obejmuje: `name`, `description`, `inputSchema`, `outputSchema` i `annotations`. Implementacja: `console/agent-env-mcp-server/src/lib/tools-digest.ts`; liczony w `console/agent-env-mcp-server/src/runtime.ts`.

Skrót jest widoczny w metadanych obu odpowiedzi:

- `server/discover` (rewizja 2026-07-28),
- `initialize` (starsze rewizje).

Ścieżka w odpowiedzi: `result.capabilities.experimental["io.github.LukaszZAtos/mcp-aio"]`:

```json
{
  "toolsDigest": "<64 znaki hex SHA-256>",
  "toolsCount": 3,
  "hashAlgorithm": "sha256",
  "definitionFields": ["name", "description", "inputSchema", "outputSchema", "annotations"]
}
```

Jak czytać:

- `toolsDigest` identyfikuje dokładny zestaw definicji, który widzi dany klient. Każda zmiana opisu, schematu wejścia, schematu wyjścia albo adnotacji któregokolwiek narzędzia zmienia hash, nawet jeśli nazwy narzędzi są te same. Pilnuje tego `console/tests/execution-security.test.ts`.
- `toolsCount` to liczba narzędzi wystawionych przez aktywny profil: `5` dla `gateway`, `382` dla `full`. Inny profil albo inny token (clamp polityki tokenu) daje inny hash.
- Klient może zapisać hash z pierwszego `server/discover` i porównywać go przy kolejnych połączeniach. Różnica oznacza, że zestaw definicji się zmienił i warto odświeżyć konfigurację narzędzi.
- Od R138 skrót może być opcjonalnie podpisany kluczem Ed25519 snapshotów/audytu i opublikowany w `/server-card` oraz `/.well-known/mcp-server` po ustawieniu `AGENT_ENV_SERVER_MANIFEST_SIGNING=1`; bez flagi zachowanie i dokumenty są bez zmian. Szczegóły i tryb „strict” klienta opisuje [server-card.md](server-card.md#podpisany-manifest-serwera-r138-l7).

Sprawdzenie:

```sh
curl -fsS -X POST 'http://127.0.0.1:3000/mcp?profile=gateway' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "Authorization: Bearer $AENV_TOKEN" \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: server/discover' \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'
```

### Skan zależności i powierzchni

```sh
cd console
npm run security:scan
```

Skrypt `console/scripts/dependency-scan.mts` zapisuje raport do `console/docs/proof-security/dependency-scan.md` i kończy się kodem 1, gdy znajdzie wynik o wadze **high**. Job `security-scan` w `.github/workflows/ci.yml` uruchamia skan i sprawdza, że raport w repozytorium zgadza się z wygenerowanym.

Dla wyników o wadze **medium** w kodzie raport zapisuje ścieżkę, liczbę dopasowań
i skrót treści pasujących wierszy. Dopisanie komentarza przed trafieniem nie
zmienia raportu. Zmiana treści pasującego wiersza wymaga ponownego przeglądu.
Licznik rejestracji pokazuje dopasowania w kodzie, a liczbę opublikowanych
narzędzi znajdziesz w sekcji opisów narzędzi.

W katalogu `console/` uruchom `npm run --silent security:scan -- --json`, aby
odczytać numery wierszy z pola `lines`, liczbę plików z `summary.files` oraz liczbę
wierszy z `summary.sourceLines`. Brak dostępu do źródeł przerywa skan.
Tryb JSON obejmuje zależności i kod. Do sprawdzenia również opisów narzędzi i
umiejętności użyj `npm run security:scan -- --check`. Ta komenda nie zapisuje pliku.

### Tool and skill description scan (R219)

`npm run security:scan` also checks the registered tool descriptions, the published skill texts and bridge-pinned
descriptions. Unexempted findings fail the scan. The report lists each finding with a class and a reason; nothing
is blocked by tool name. `doctor` prints `poisoning tools`, `poisoning skills`,
`poisoning bridge`, `bridge pin` and `surface pin` lines, and `audit_bundle`
carries an optional `poisoning` summary covered by the bundle digest.

```sh
cd console
npx tsx tests/poisoning-scanner.test.ts
npm run surface:pin   # writes console/surface-pin.json for the release manifest
```

Rules, classes, false-positive budget and the surface pin for R211 are in
[poisoning-scanner.md](poisoning-scanner.md).

### Context optimizer (R225)

`context_optimizer` is one task-start orchestrator over local prompt history,
handovers, handoff capsules, repeated trace patterns, memory, verified facts,
reflections, skills, knowledge vault entries and RAG hits. Call it with
`action: "pack"`, a task `query` and an optional `tokenBudget` (default 900, from
`AGENT_ENV_CONTEXT_PACK_BUDGET`, hard limit 200-4000) at the start of a complex
task, after a handover or after a long pause. It returns a cited markdown
`package`, its items, package vs source tokens and rejected item counts; every
item carries a source citation, duplicates are dropped and secrets are redacted.

Short prompt history entries (hash, redacted first 200 characters, profile,
tools, tokens, outcome, duration) are written to
`$AGENT_ENV_HOME/prompt-history.jsonl`; full prompt text is never stored.
`AGENT_ENV_PROMPT_HISTORY=0` disables it. After the task, call
`action: "feedback"` with the used item ids and the outcome (`success`,
`partial`, `failed`, `unknown`) to update source-type and query-term weights and
append an outcome ledger entry. No rule keys on a tool id or name.

Rules, storage, security and tests are in [context-optimizer.md](context-optimizer.md).

## 61. Playbook incydentu łańcucha dostaw (R255 / T57)

Podejrzany serwer MCP, pakiet, wydanie, mostek, skill albo opis narzędzia ma
jedną stronę procedury: [incident-response.md](incident-response.md). Kroki są
w tej kolejności: rozpoznanie (digesty powierzchni, skaner opisów, weryfikacja
paczki audytu, przegląd śladów), powstrzymanie (uniewążnienie tokenu,
wyłączenie webhooków i hosta, przywrócenie snapshotu), weryfikacja (podpis
manifestu, SBOM CycloneDX, provenance npm), zgłoszenie i rotacja
poświadczeń. Każdy krok wskazuje istniejącą komendę, endpoint albo dokument;
strona zawiera też cztery ćwiczenia z grudnia 2026 (Zotero, mcp-atlassian,
Okta, CopilotKit).

### Sprawdzanie odrzuconych wyników wyszukiwania

W widoku `?view=search` wpisz zapytanie, na przykład `git`. Jeśli filtr
usunął wyniki, pod listą dopasowań rozwiń sekcję narzędzi poniżej progu.
Pokazuje próg punktowy, nazwy odrzuconych narzędzi i ich wyniki. Próg
wynosi 75% punktacji najlepszego kandydata. Porównanie odbywa się przed
zaokrągleniem wartości na ekranie. Widok obejmuje do ośmiu kandydatów.

Sonda używa rankingu bez historii użytkownika. Nie uruchamia narzędzi
i nie dopisuje zdarzeń do historii uczenia. Odpowiedź
`POST /api/tool-search-probe` zawiera opcjonalne `cutoff.threshold` oraz
`cutoff.removed`. Brak tej sekcji oznacza, że próg nie odrzucił żadnego
kandydata lub zapytanie odpadło wcześniej. Zwykłe `tool_search` nadal
zwraca jedynie liczbę odrzuconych wyników w polu `dropped`.

## 62. Tryb QA opt-in: 11 narzędzi `verify_*` (R466 / T191, 2026-12-22)

Domyślny serwer nie rejestruje rozszerzonych narzędzi weryfikacji. Ustawienie
`AGENT_ENV_EXTENDED_VERIFY=1` (albo `AGENT_ENV_EXTENDED_WORKFLOWS=1`) w procesie
serwera dodaje 11 narzędzi `verify_*` oraz `workflow_match_task`,
`workflow_catalog_install`, `workflow_auto_execute` i `tool_recommend_plan`;
domyślna powierzchnia zostaje 391 narzędzi w 53 grupach. Pełna lista, przykład
hosta i ograniczenia są w [qa-mode.md](qa-mode.md). Część narzędzi uruchamia
lokalne komendy (typecheck, testy, build) lub otwiera Chromium/HTTP, a
`verify_accessibility` to sprawdzenie reguł DOM, a nie pełny axe-core.

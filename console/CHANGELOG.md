# Changelog — mcp-aio-console

Notable changes to the operator console in `console/`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.1.3 - 2026-12-11

### Added

- **Dziennik wyników (`outcomes`), 302 → 305 narzędzi, 35 → 36 grup.** Każdy
  przebieg `test_run` i `test_rerun_failed` dopisuje teraz jedną linię do
  `$AGENT_ENV_HOME/outcomes/outcomes.jsonl` (domyślnie `.agent-env/outcomes/`):
  czas, `source`, `kind`, `outcome` (`success`/`partial`/`failed`/`unknown`),
  dowód (`runId`, runner, projekt, `cwd`, komenda, kod wyjścia, `summary`,
  porażki, timeout, czas trwania) i `previousRunId` dla rerunu. Plik jest
  append-only: nowy wiersz nigdy nie przepisuje historii.
- `outcome_record` — zapis wyniku spoza testów (przegląd człowieka, deploy,
  health check) z własnym dowodem.
- `outcome_query` — odczyt dziennika z filtrami (`source`, `kind`, `outcome`,
  `project`, `runId`, `since`, `until`), porządkiem i limitem, plus trend dla
  dopasowanego okna.
- `outcome_summary` — trend bez rekordów: liczba przebiegów, zielone, czerwone,
  niepewne, odsetek sukcesu, aktualna seria, ostatnia porażka i ostatni sukces,
  mediana czasu, rozbicie na projekt i źródło.

### Notes

- Dziennik jest czytany z dysku przy każdym zapytaniu, więc restart, drugi
  proces albo ręczna edycja są widoczne od razu. Uszkodzony albo ucięty wiersz
  jest pomijany i policzony w `skippedLines`; nie ukrywa reszty historii.
- Błąd zapisu dziennika nie zmienia wyniku testów: odpowiedź dostaje
  `outcomeRecorded: false` i `outcomeRecordError`, a `ok`, `summary` i `failures`
  zostają nietknięte.
- Wpis bez dowodu jest `unknown`; `partial` jest zarezerwowane dla wyniku
  częściowego (np. przegląd obejmujący część ekranów).

## 0.1.2 - 2026-12-11

### Added

- **Grupa narzędzi `test` (298 → 302 narzędzi, 34 → 35 grup).** Cztery narzędzia
  dają agentowi wynik testów projektu w formie, na której mogą stanąć kolejne
  punkty planu (PR, deploy, dziennik wyników):
  - `test_detect` — który runner rządzi katalogiem i na jakiej podstawie:
    `vitest`, `jest`, `node --test` albo własny skrypt z `package.json`, `pytest`
    z `pyproject.toml`/`pytest.ini`/`test_*.py`, `go` z `go.mod`, `cargo`
    z `Cargo.toml`. Zwraca komendę, dowody i listę odrzuconych runnerów z powodem.
  - `test_run` — uruchamia runner bez powłoki, z limitem czasu (SIGTERM, po 3 s
    SIGKILL) i środowiskiem oczyszczonym z sekretów. Zwraca `summary`
    (`total`, `passed`, `failed`, `skipped`), `failures[]` z plikiem, linią i
    komunikatem, `exitCode`, `durationMs`, przycięty ogon wyjścia i `explanation`.
    Raport czytany jest z pliku, który runner sam pisze (`--reporter=json`,
    `--junitxml`, `go test -json`), nie ze zgadywania logu.
  - `test_failures` — ostatni wynik z dysku (`$AGENT_ENV_HOME/test-runs/last.json`),
    więc działa po restarcie i po innym procesie.
  - `test_rerun_failed` — filtr z nazw porażek w składni runnera; odmawia
    z powodem, gdy runner nie umie wyrazić filtra.
- Własny skrypt testowy projektu jest obsługiwany jako runner `script`: wtedy
  `summary` jest `null`, `structured` fałszem, a werdykt to kod wyjścia. Dzięki
  temu `test_run` na `console/` daje `ok: true` po `ALL 60 … PASSED`, zamiast
  zgadywać liczby z tekstu.
- `console/tests/fixtures/test-runner/`: trzy prawdziwe projekty (zielony,
  czerwony, wolny) uruchamiane przez `node --test`; `console/tests/fixtures/test-output/`:
  przechwycone raporty vitest, pytest, `go test -json` i cargo/libtest dla parserów.

### Changed

- Profil `coding` wymienia `test` i nie zawiera już `tasks`, żeby nadal mieścić
  się w limicie 40 narzędzi Cursor (39). Plan zadań jest w profilu
  `orchestrator` i w `full`.
- `console/README.md` podaje realne liczby (302 narzędzia, 35 grup, 60 suit)
  zamiast nieaktualnych „140+ / 30".

## 0.1.1 - 2026-12-11

### Fixed

- **Podwójne kodowanie ciał JSON (`console/src/lib/api.ts`).** Około 34 miejsc
  przekazywało do `apiRequest` ciało już zamienione przez `JSON.stringify`, a
  helper kodował je drugi raz. Serwer odpowiadał `400` i wypisywał
  `SyntaxError` z `body-parser`, a przyciski kończyły się błędem bez skutku.
  Helper przepuszcza teraz tekst JSON bez zmian i nadal podaje sparsowany obiekt
  do synchronizacji między kartami. Sprawdzone: `PATCH /api/roi/config` → 200,
  `POST /api/skill-matrix/auto-assign-training` → 201 (trzy luki naraz).
- **Brakująca trasa huba koordynacji (`console/src/views/McpCatalogBridgeView.tsx`).**
  Widok Katalog i Mostek MCP pytał `GET /api/coordination-hub/overview`, którego
  serwer nie ma; przeglądarka dostawała 404, a panel rejestru uniwersalnego był
  pusty. Widok czyta teraz `GET /api/coordination-hub`.
- **Alerty budżetu zasłaniały konsolę (`console/src/components/ResourceNotificationToasts.tsx`).**
  Zasiane alerty otwierały trzy wysokie karty nad prawą kolumną każdego widoku.
  Karty startują zwinięte, a stos przewija się w obrębie okna.
- **Tokeny z CLI pakietu nie działały w konsoli i ginęły z `tokens.json`.**
  Konsola i CLI pakietu mają własne `TokenStore` i pisały różne pola tego samego
  pliku (`tokenHash` kontra `hash`). Token z `--token-create` dawał `500` przy
  każdym żądaniu z `Authorization`, a zapis CLI usuwał tokeny konsoli. Oba magazyny
  czytają teraz oba pola, zapisują oba i porównują skrót całego tokenu, więc
  działają oba formaty (`aenv_<sekret>` i `aenv_<id>_<sekret>`). Sprawdzone:
  token z CLI → `GET /api/overview` 200 i `tools/list` 298 narzędzi; token z
  konsoli widoczny w `--token-list`; żaden token nie zniknął.

### Added

- `console/docs/operator-runbook.md`: podgląd na porcie 3000 po restarcie
  maszyny, hasło operatora, wydanie tokenu przez API i przez `--token-create`,
  klient MCP z `tools/list`, oraz trzy procedury audytu zapisane w pamięci MCP
  (`skills/preview-restart`, `skills/view-audit`, `skills/contrast-check`).

### Known limits

- Audyt widoków był wybiórczy: wszystkie 36 pozycji menu odwiedzone, ale
  kliknięto tylko akcje nazwane czasownikiem, najwyżej dwie na widok, bez akcji
  niszczących. Formularze sprawdzono punktowo.

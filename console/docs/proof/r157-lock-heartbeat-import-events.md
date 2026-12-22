# R157 — file lock heartbeat and atomic events import (L3 + L4)

Data: 2026-12-18. Zakres: luki L3 (blokada plikowa nie odbiera żywej blokady
ani nie zwalnia cudzej) i L4 (import/migracja stanu obejmuje `events/`, import
jest atomowy i zachowuje kwarantannę R155) z
`console/docs/research/round16-2026-12.md`. Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, bez nowej zależności, bez zmian `tools/list` i rankingu.

## L3 — co zmieniono

- `console/agent-env-mcp-server/src/lib/lock.ts`:
  - plik blokady zapisuje właściciela `{ pid, ts, nonce, host }` (losowy
    `nonce` na każde nabycie);
  - heartbeat co 5 s (domyślnie, `heartbeatMs`) odświeża `ts` i mtime pliku
    tylko wtedy, gdy `nonce` w pliku nadal należy do nas; gdy blokadę przejął
    ktoś inny, heartbeat przestaje pisać i nie nadpisuje cudzej blokady;
  - blokada jest uznawana za przeterminowaną tylko wtedy, gdy właściciel nie
    może żyć: `pid` nie istnieje (`process.kill(pid, 0)` → `ESRCH`/`EINVAL`;
    `EPERM` = żyje), plik nie ma czytelnego właściciela i jest starszy niż
    `staleMs`, właściciel jest z innego hosta i nie ma heartbeatu przez
    `staleMs`, albo operator ustawił jawny `AGENT_ENV_LOCK_STALE_MS`. Żywy
    `pid` nie jest odbierany nawet po 15 s;
  - odzyskanie martwej blokady: rename pliku pod nazwę tymczasową, sprawdzenie
    `nonce`/treści, usunięcie tylko tej samej blokady (jeśli w międzyczasie
    powstała nowa, jest przywracana przez `link` i nie jest usuwana), wpis
    audytu w `.locks/recovery.jsonl` (`at`, `lock`, `stalePid`, `staleNonce`,
    `staleTs`, `staleHost`, `reason`, `recoveredBy`) i linia stderr
    `[agent-env-mcp] stale file lock recovered: ...`;
  - zwolnienie usuwa plik tylko wtedy, gdy `nonce` w pliku równa się naszemu;
    cudza blokada zostaje;
  - po `timeoutMs` (domyślnie 15 s) leci `LockTimeoutError` z `code:
    "LOCK_TIMEOUT"`, nazwą blokady, `pid`/hostem właściciela i instrukcją;
    plik blokady zostaje nietknięty przez przegranego;
  - opcjonalny czwarty argument `withLock(lockDir, name, fn, { timeoutMs,
    staleMs, heartbeatMs })`; dotychczasowe wywołania z trzema argumentami bez
    zmian; kolejka in-process zostaje.
- `agent-env-mcp-server/src/lib/lock.ts` (pakiet standalone, blokada `mkdir`):
  ten sam właściciel w `owner.json`, heartbeat, odzyskanie tylko martwego
  właściciela z audytem w `recovery.jsonl`, zwolnienie tylko własnego katalogu
  blokady po `nonce`. Dotychczasowy komunikat o zajętej blokadzie zostaje
  (z dopisanym `pid` właściciela).
- Dokumentacja: `console/docs/operator-runbook.md` — nowa sekcja „Blokady
  plikowe i `LOCK_TIMEOUT` (R157)” (heartbeat, martwy właściciel, audyt,
  zwolnienie, co zrobić po `LOCK_TIMEOUT`, zakres jednego hosta).

## L4 — co zmieniono

- `console/agent-env-mcp-server/src/store/schema.ts` (i kopia w
  `agent-env-mcp-server/src/store/schema.ts`): migracja i `doctor` skanują
  także `events/` — pliki JSON (`events.json`, `watches.json`, `webhooks.json`)
  oraz `events/*.jsonl`. Plik lub rekord z nowszym `schemaVersion`/`version`
  w `events/` zatrzymuje otwarcie home z `SchemaTooNewError` i nie zmienia
  bajtów.
- `console/agent-env-mcp-server/src/store/state-archive.ts` (ta sama treść w
  `agent-env-mcp-server/src/store/state-archive.ts`, wraz z pomijaniem kopii
  `.corrupt-*` z R155):
  - import obejmuje `events/` w archiwum i poza nim (eksport i import już
    przenosiły te pliki; teraz mają też kontrolę schematu i test
    round-trip);
  - import trzyma blokadę `state` w `.locks` w home przez cały
    sprawdzanie → staging → backup → podmianę; nie zmienia domyślnego
    `timeoutMs` blokady;
  - każdy plik archiwum (po weryfikacji sum i schematów) jest zapisywany i
    migrowany w ukrytym katalogu `.import-<czas>/` w home (ta sama partycja);
    błąd weryfikacji, stagingu lub migracji nie zmienia żadnego pliku w home;
  - po backupie pliki są przenoszone przez `rename` (atomowo per plik); przy
    błędzie przenoszenia przeniesione pliki są usuwane, a backup kopiowany z
    powrotem; katalog staging jest zawsze usuwany;
  - `.import-*` jest pomijany przez eksport, backup i migrację; ścieżki w
    archiwum z `..`, `\` lub absolutne są odrzucane przed zapisem;
  - kwarantanna R155 zostaje: `.quarantine/` i `*.corrupt-*` nie trafiają do
    archiwum ani do podmiany i zostają w home po `state import --force`.
- Dokumentacja: `console/docs/state.md` — `events/` w tabeli wersji i
  migracji, atomowy import, zachowanie kwarantanny przy imporcie.

## Testy (w istniejących suitach, nadal 88)

- `console/tests/state.test.ts`:
  - sekcja 10 (L3): żywy `pid` ze starym mtime/ts → `LOCK_TIMEOUT` z kodem,
    nazwą blokady i `pid`, funkcja się nie uruchamia, plik i mtime nietknięte,
    brak wpisu audytu; martwy `pid` → odzyskanie, nowy `nonce`, wpis
    `recovery.jsonl` (`stalePid`, `staleNonce`, `lock`, `recoveredBy`,
    `reason`), zwolnienie usuwa własną blokadę; heartbeat odświeża `ts` i
    mtime; zwolnienie zostawia cudzą blokadę (`nonce` obcy); dwa procesy
    (`console/tests/fixtures/lock-contention-child.ts` przez `tsx`) piszą ten
    sam licznik pod `withLock` 2 × 25 razy → wynik 50 bez zgubionych zapisów.
  - sekcja 11 (L4): pliki historii w `events/` (JSON zdarzeń, JSONL zdarzeń,
    rejestr webhooks) są w eksporcie i po imporcie (treść identyczna);
    `inspectAgentHome` widzi `events/` (JSON i JSONL) jako `none`; nowszy
    schemat JSON i JSONL w `events/` → `SchemaTooNewError`/`refuse`, bajty
    nietknięte; nowszy schemat w archiwum odrzucony przed utworzeniem
    katalogu docelowego; `onBeforeSwap` rzuca błąd → `tokens.json`,
    `keep.txt` i lista plików bez zmian, brak `state-backup-*` i `.import-*`;
    kopia `*.corrupt-*` i `.quarantine/` zostają w home i nie ma ich w
    archiwum.
- `agent-env-mcp-server/scripts/state-cli.test.mjs`: eksport/import CLI
  przenosi pliki JSON i JSONL z `events/`, nie zostawia
  `.import-*`, a `doctor --json` w home z plikiem JSON w `events/` w wersji 2
  zwraca `refuse` i kod 1.

## Bramki (wynik lokalny)

| Check | Result |
| --- | --- |
| `cd console && npm run lint` | pass (`tsc --noEmit`) |
| `cd console && npm run build` | pass (client + server; `dist-server/server.mjs` 3570.8 KiB) |
| `cd console && npm run i18n:gate` | pass, 103 UI files + server files, 96 allowlisted texts, 3 paths |
| `cd console && npx tsx tests/state.test.ts` | pass |
| `cd console && npx tsx tests/events-extension.test.ts` | pass |
| `cd console && npx tsx tests/oauth-discovery.test.ts` | pass (4 grupy) |
| `cd console && npx tsx tests/resilience.test.ts` | pass |
| `cd console && npm test` | pass — exit 0 (88 suit, log `/tmp/r157-test2.log`) |
| `cd agent-env-mcp-server && npm run build && node --test scripts/state-cli.test.mjs` | pass (1/1) |
| `cd agent-env-mcp-server && npm run verify:docs` | pass |
| `npm run check:facts` (root) | pass — 0.1.72, 384 tools / 52 groups, 88 suites, 7 profiles |
| `cd console && npm run security:scan` | pass — high 0, medium 74, files 282, packages 391; `console/docs/proof-security/dependency-scan.md` regenerated |

## CI

CI na commicie z tą rundą: do sprawdzenia po pushu na `main`
(`https://api.github.com/repos/LukaszZAtos/mcp-aio/actions/runs?head_sha=<sha>`).
Bramka `Server startup and memory gate` jest znana jako flaky (R153/R154/R147);
jej progów ani testów nie ruszano i nie ponawiano.

## Czego nie zmieniono

- Rankingi, `tools/list`, liczba narzędzi/grup/profil/suit (378/52/7/88),
  wersja (`0.1.72`), zależności (brak nowych), strona i rejestr.
- Komendy `state restore <backupDir>` i listy `excludedDirs` w eksporcie z
  research L4 nie są częścią tego zakresu; zostają na osobne zlecenie.
- Progi timeoutów blokad (15 s) i testy bramki pamięci/startu bez zmian.

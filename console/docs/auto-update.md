# Automatyczne aktualizacje z GitHuba (R148, R382, R395, R404)

Konsola MCP-AIO i serwer `/mcp` sprawdzają gałąź `main` w stałym repozytorium
`LukaszZAtos/mcp-aio` co 12 godzin. Funkcja jest **domyślnie włączona**: po
samej instalacji nie trzeba ustawiać żadnej zmiennej. Nowa wersja jest pobierana
i budowana w osobnym katalogu, testowana na tymczasowym porcie, a dopiero potem
proces przełącza się na nią i restartuje.

## Włączenie i wyłączenie

Domyślnie działają: `AGENT_ENV_AUTO_UPDATE=1`, interwał 12 h, gałąź `main` i
katalog `$AGENT_ENV_HOME/auto-update`. Aby wyłączyć, ustaw `AGENT_ENV_AUTO_UPDATE=0`
(lub `false`, `off`, `no`). Każda inna wartość włącza funkcję.

| Zmienna | Domyślna wartość | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_AUTO_UPDATE` | `1` | `0`, `false`, `off` lub `no` wyłącza auto-update; brak zmiennej oznacza włączenie. |
| `AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS` | `12` | Odstęp między sprawdzeniami w godzinach (dodatnia liczba, maks. 720). |
| `AGENT_ENV_AUTO_UPDATE_DIR` | `$AGENT_ENV_HOME/auto-update` | Jedyne miejsce zapisu: wersje, `current`, `state.json`, katalog tymczasowy. |
| `AGENT_ENV_AUTO_UPDATE_BRANCH` | `main` | Gałąź do sprawdzania. |

Po włączeniu pierwsze sprawdzenie odbywa się po 60 sekundach, a kolejne nie
częściej niż co interwał. Data następnego sprawdzenia jest zapisana w
`state.json` (`nextCheckAt`), więc restart nie gubi harmonogramu. Stan i wynik
są widoczne w konsoli: **Ustawienia → Automatyczne aktualizacje** (dane z
`GET /api/system/auto-update`, dostępnego tylko dla tokenu z zakresem `admin`).
Endpoint zwraca `enabled`, `intervalHours`, `branch`, `dir` i `state`
(`lastCheckAt`, `lastResult`, `reason`, `foundSha`, `currentSha`, `previousSha`,
`nextCheckAt`, `failedAttempts`). Nie zawiera sekretów ani zmiennych
środowiskowych.

## Jak działa jeden cykl (stan na R382)

1. **Harmonogram.** `AutoUpdateManager.start()` ładuje `state.json` i planuje
   sprawdzenie po 60 s (albo wcześniej, gdy zapisane `nextCheckAt` już minęło),
   potem co 12 h. Nie ma osobnego workflow GitHub Actions; harmonogram działa w
   procesie konsoli i `/mcp`.
2. **Porównanie wersji.** `GET https://api.github.com/repos/LukaszZAtos/mcp-aio/commits/<branch>`
   zwraca pełny SHA. Gdy SHA jest już bieżący (`currentSha`) albo ostatnio
   zainstalowany (`lastSuccessSha`), cykl kończy się wynikiem
   `idle`/`up_to_date` bez pobierania, budowania i zapisu nowej wersji. Po 3
   nieudanych próbach tego samego SHA cykl kończy się `attempt_limit_reached`;
   przed upływem `retryAfterAt` wynik to `backoff`.
3. **Pobranie.** Tarball `https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/<sha>`
   jest pobierany wyłącznie po HTTPS i zapisywany w `tmp/<sha>.tgz`. Odpowiedź z
   błędem, pusty plik, przerwane połączenie albo liczba bajtów różna od
   `Content-Length` kończy cykl odmową `download failed: ...; old version kept`.
4. **Rozpakowanie.** `tar -xzf` rozpakowuje archiwum do `tmp/<sha>-src` i
   wymaga `package.json` oraz `console/package.json`. Uszkodzone lub
   niekompletne archiwum kończy cykl odmową `download failed: tarball archive is
   incomplete or unreadable: ...; old version kept`.
5. **Manifest i podpis.** Auto-update próbuje pobrać
   `https://raw.githubusercontent.com/LukaszZAtos/mcp-aio/<sha>/release-manifest.json`
   i `.sig` (albo z lokalnego/loopbackowego adresu w dry runie). Gdy manifest
   istnieje, weryfikuje: kanoniczny JSON, `treeDigest`, znany i aktywny klucz z
   `release-public-keys.json` (zainstalowana kopia, nie plik z pobranego
   tarballa), zgodność `keyId` z kluczem, podpis Ed25519, `commit` równy SHA,
   wersję w `package.json` i `console/package.json`, rozmiar i SHA-256 każdego
   pliku oraz brak nieznanych plików w rozpakowanym drzewie. Błąd kończy cykl
   odmową `manifest failed: <KOD>: ...; old version kept` jeszcze przed
   uruchomieniem `npm` i nigdy nie zmienia `current`. Gdy manifestu nie ma
   (HTTP 404), domyślna ścieżka działa dalej jak dotąd: HTTPS + budowa + test
   zdrowia, i zapisuje jedną linię w logu. Gdy manifest istnieje, a nie ma
   zaufanego klucza, cykl odmawia z `MANIFEST_KEY_UNKNOWN`.
6. **Budowa.** W `console/` aktualizator uruchamia `npm ci --include=dev --no-audit --no-fund`
   i `npm run build`. Brak `console/dist-server/server.mjs` oznacza
   błąd. Gdy manifest był zweryfikowany, po budowie pliki z manifestu są
   sprawdzane ponownie (bez sprawdzania plików nieznanych, bo `node_modules` i
   `dist-server` to wynik budowy).
7. **Test zdrowia.** Nowa wersja startuje na wolnym porcie tymczasowym z
   `AGENT_ENV_AUTO_UPDATE=0`. Nasłuchuje na `127.0.0.1` i używa osobnego
   katalogu `AGENT_ENV_HOME`, usuwanego także po błędzie. Musi odpowiedzieć `{"ok": true}` na
   `GET /api/health`. Proces testowy jest potem zamykany. Błąd kończy cykl
   odmową `health failed: ...; old version kept`; `current` się nie zmienia.
8. **Przełączenie i obserwacja (R395).** Po sukcesie symlink `current` jest
   podmieniany atomowo (tymczasowy symlink + `rename`), a stan `pendingSha`
   trafia do `state.json`. Od tej chwili `current` wskazuje nową wersję.
   Aktualizator uruchamia ją na tymczasowym porcie z osobnym katalogiem
   `AGENT_ENV_HOME` i tymczasowym tokenem `mcp:call` i przez krótkie okno
   (domyślnie 10 s) wymaga `GET /api/health` z `{"ok": true}` oraz jednego
   prawdziwego wywołania narzędzia `task_list` przez `/mcp`. Gdy to zawiedzie,
   `current` wraca na poprzednią wersję, poprzednia wersja jest restartowana,
   a `state.json` zapisuje `lastResult: rollback`, powód
   `watch failed: ...; rolled back to <sha>; old version kept` i `failedSha` z
   `failedAttempts: 3`. Ten SHA nie jest potem ponawiany (`attempt_limit_reached`),
   dopóki GitHub nie poda innego SHA.
9. **Restart.** Dopiero po udanym teście zdrowia i wywołaniu narzędzia proces
   dostaje polecenie kontrolowanego restartu: zamyka nasłuch, czeka na trwające
   żądania (do 10 s), zatrzymuje zadania w tle i wychodzi kodem `75`.
10. **Start nowej wersji.** `bin/entrypoint.mjs` (Docker) uruchamia ponownie
   serwer z katalogu wskazanego przez `current`. Nowy proces po starcie zapisuje
   sukces (`markBooted`). Bez entrypointu serwer sam uruchamia nowy proces z
   `current/console/dist-server/server.mjs` i kończy stary.

## Rollback, odmowy i stan

- Każda odmowa zapisuje wynik `rollback`, jednoliniowy powód w `state.json` i
  taką samą linię w logu `[auto-update] ...; old version kept`. Powód nie zawiera
  stack trace ani sekretów (filtr usuwa tokeny GitHub, `aenv_`, `Bearer` i
  wartości zmiennych z `TOKEN`/`SECRET`/`KEY`/`PASSWORD`).
- `state.json` jest zapisywany przez plik tymczasowy z losowym sufiksem, a potem
  `rename`; nieudany zapis usuwa plik tymczasowy. Plik stanu nigdy nie jest
  zapisywany w połowie.
- Błąd pobrania, podpisu, budowy albo testu zdrowia nie zmienia `current`;
  proces nie restartuje się na zły kod.
- Jeśli nowa wersja odpowie na `/api/health`, ale zawiedzie wywołanie narzędzia
  po przełączeniu `current`, aktualizator sam wraca do poprzedniej wersji,
  restartuje ją i zapisuje jedną linię z powodem (patrz krok 8).
- Jeśli nowa wersja nie wstanie po przełączeniu, `bin/entrypoint.mjs` wykrywa
  wyjście z błędem przy `pendingSha`, przełącza `current` z powrotem na
  `previousSha` i uruchamia poprzednią wersję. Zapis stanu jest wtedy również
  atomowy. Dotyczy to również awarii procesu zakończonego sygnałem, z wyjątkiem
  zatrzymania przez `SIGINT` lub `SIGTERM`. Pole `rollbackAssetsSha` zachowuje
  podczas restartu identyfikator starszej wersji zasobów JS i CSS. Po wycofaniu
  aktualizacji otwarte karty nadal mogą pobrać te pliki z poprzedniego wydania.
- Po każdej nieudanej próbie `nextCheckAt` i `retryAfterAt` są przesuwane o
  interwał. Po 3 nieudanych próbach tego samego SHA kolejne sprawdzenia kończą
  się `attempt_limit_reached`, dopóki GitHub nie poda innego SHA. Nowy SHA
  zaczyna licznik od zera.

## Dane i bezpieczeństwo

- Dane użytkownika zostają w `AGENT_ENV_HOME` (storage, `oauth-state.json`,
  `usage-learning`, snapshoty, bazy SQLite). Auto-update zapisuje wyłącznie w
  `AGENT_ENV_AUTO_UPDATE_DIR` i nigdy nie resetuje repozytorium roboczego ani
  nie używa `git reset --hard`.
- Brak force, brak `npm publish`, brak zmian w `MCP_SCOPES`, tokenach i
  domyślnym profilu.
- Źródło kodu jest stałe: owner `LukaszZAtos`, repo `mcp-aio`, wyłącznie HTTPS
  GitHub (poza jawnym loopbackiem w lokalnym dry runie). Pobrane archiwum musi
  zawierać `package.json` i `console/package.json`, inaczej jest odrzucane.
- Zaufane klucze wydania są w `release-public-keys.json` w katalogu instalacji
  (`/app/release-public-keys.json` w obrazie Docker). Dziś rejestr jest pusty:
  do czasu dodania klucza produkcyjnego (D3) manifest obecny w sieci jest
  odrzucany z `MANIFEST_KEY_UNKNOWN`. Gdy manifestu nie ma, ścieżka HTTPS +
  test zdrowia działa jak wcześniej.
- Endpoint statusu wymaga `admin`.

## Ręczne polecenia (R395, R404)

```sh
mcp-aio update --status
mcp-aio update --status --json
mcp-aio update --rollback
mcp-aio update --watch
```

`--status` wypisuje cztery linie: `current version`, `previous version`,
`last attempt result` i `why` (bieżący SHA z symlinku `current` albo
`state.json`, poprzedni SHA, `lastResult` i `reason`). Po nich są jeszcze:
`last watchdog event` z powodem, `failed shas` z liczbą prób, `retry counts`
(liczba nieudanych prób aktualizacji, bieżące próby watchdoga i łączna liczba
restartów watchdoga), `next check` i `watchdog next check`.

`--status --json` wypisuje ten sam stan jako JSON:

```json
{
  "currentVersion": "<sha|null>",
  "previousVersion": "<sha|null>",
  "lastAttempt": { "result": "idle|success|failure|rollback", "reason": "<text|null>", "at": "<iso|null>" },
  "lastWatchdogEvent": { "event": "watchdog_ok|watchdog_restart|watchdog_rollback|watchdog_skipped|null", "reason": "<text|null>", "at": "<iso|null>" },
  "retryCounts": { "failedAttempts": 0, "watchdogRetries": 0, "watchdogRestarts": 0 },
  "failedShas": [ { "sha": "<sha>", "attempts": 3 } ],
  "nextCheckAt": "<iso|null>",
  "watchdogNextCheckAt": "<iso|null>",
  "switching": false,
  "dir": "<AGENT_ENV_AUTO_UPDATE_DIR>"
}
```

`--rollback` przełącza
`current` atomowo na ostatnią dobrą wersję (`previousSha`, a gdy jej nie ma,
`lastSuccessSha`), jeśli katalog `versions/<sha>` istnieje. Zapisuje wtedy
`lastResult: rollback`, powód `manual rollback to <sha>; old version kept`,
`failedSha` z `failedAttempts: 3` dla wersji, z której wraca, i nowy
`nextCheckAt`. Gdy nie ma poprzedniej dobrej wersji, kończy się kodem 1 z
`rollback refused: no previous good build is available`. Oba polecenia działają
w kontenerze (`docker run ... update --status`) i w lokalnym CLI
(`node dist-server/stdio.mjs update --rollback`).

`--watch` uruchamia watchdoga w pierwszym planie: startuje proces serwera z
`current` (albo z wbudowanej wersji, gdy `current` nie istnieje), sprawdza go co
interwał watchdoga i przy awarii restartuje lub wycofuje do poprzedniej dobrej
wersji (patrz niżej). Przy włączonym watchdogu `AutoUpdateManager.start()`
robi to samo w procesie konsoli. Gdy blokada aktualizacji jest zajęta,
`--watch` kończy się kodem 0 z linią `watchdog: update lock is held; exiting clean`
i nie startuje drugiej wersji.

## Watchdog martwej wersji (R404)

R395 chroni przed złą nową wersją po przełączeniu. R404 zamyka drugą dziurę:
gdy działająca wersja padnie między sprawdzeniami, watchdog zauważa to w kilka
minut, a nie po 12 godzinach.

| Stała | Wartość | Znaczenie |
| --- | --- | --- |
| `AUTO_UPDATE_WATCHDOG_INTERVAL_MS` | `120000` (2 min) | Odstęp między sprawdzeniami działającej wersji. |
| `AUTO_UPDATE_WATCHDOG_MAX_RESTARTS` | `2` | Maksymalna liczba restartów przed wycofaniem. |
| `AUTO_UPDATE_WATCHDOG_BACKOFF_MS` | `15000` (15 s) | Bazowe oczekiwanie przed restartem; mnożone przez numer próby, plus 15 s po restarcie przed ponownym testem. |
| `AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS` | `10000` (10 s) | Okno testu `/api/health` i jednego wywołania `task_list`. |

Watchdog sprawdza tak samo jak R395: `GET /api/health` musi zwrócić
`{"ok": true}`, a jedno prawdziwe wywołanie `task_list` przez `/mcp?profile=full`
musi się udać w oknie 10 s. Token `mcp:call` jest tworzony w `AGENT_ENV_HOME`
z etykietą `auto-update-watchdog` i unieważniany przy zatrzymaniu.

- **Blokada.** Watchdog używa tej samej blokady co aktualizator:
  `$AGENT_ENV_AUTO_UPDATE_DIR/.locks/auto-update.lock` (przez `tryWithLock` z
  `agent-env-mcp-server/src/lib/lock.ts`). Aktualizator trzyma ją przez cały cykl
  pobrania, budowy, przełączenia i obserwacji. Gdy blokada jest zajęta, watchdog
  nie czeka, nic nie robi i nie restartuje; `--watch` kończy się wtedy czysto.
- **Flaga `switching`.** Przed podmianą symlinku `current` aktualizator zapisuje
  w `state.json` `switching: true` i czyści ją po zakończeniu (sukces, wyjątek,
  `markBooted`, rollback entrypointu). Watchdog czyta stan pod blokadą i gdy
  `switching` jest ustawione, zapisuje `lastWatchdogEvent: watchdog_skipped`,
  powód `update switch in progress` i pomija cykl. Nie restartuje wersji, która
  jest właśnie celowo podmieniana.
- **Restart.** Gdy test zawiedzie, watchdog zapisuje `lastWatchdogEvent:
  watchdog_restart` i powód `watchdog failed: <powód>; restarted <sha> (attempt
  <n>/2)`, czeka backoff i wywołuje restart działającej wersji (ten sam handler
  co R148/R395: wyjście kodem 75 dla entrypointu albo nowy proces). Po restarcie
  czeka backoff i ponawia test. Udany test zeruje `watchdogRetries` i zostawia
  czytelny ostatni event.
- **Rollback.** Po 2 nieudanych restartach watchdog wybiera poprzednią dobrą
  wersję (`previousSha`, a potem `lastSuccessSha`, jeśli katalog
  `versions/<sha>` istnieje), atomowo przełącza `current`, restartuje ją,
  oznacza martwy SHA jako `failedSha` z `failedAttempts: 3` i wpisem w
  `failedShas`, przesuwa `nextCheckAt` o interwał i zapisuje
  `lastResult: rollback`, `lastWatchdogEvent: watchdog_rollback`, powód
  `watchdog failed: <powód>; restarted 2 times; rolled back to <sha>; old version
  kept`. Gdy nie ma poprzedniej dobrej wersji, zapisuje
  `no previous good build is available`.
- **Spinanie z cyklem 12 h.** Watchdog ma własny timer w `AutoUpdateManager.start()`
  (uruchamiany razem z aktualizatorem, gdy `AGENT_ENV_AUTO_UPDATE` jest włączone)
  i nie czeka na `nextCheckAt`. `stop()` zatrzymuje oba timery.

Dowód z trzema przebiegami: `console/docs/proof/r404-update-watchdog.md`.
Skrypt: `cd console && npx tsx scripts/r404-update-watchdog-dry-run.mts`.

## Dry run (R382, R395)

`cd console && npx tsx scripts/r382-auto-update-dry-run.mts` uruchamia sześć
scenariuszy na jednym `AutoUpdateManager` z domyślnym środowiskiem (bez zmian
`AGENT_ENV_AUTO_UPDATE`) i lokalnym serwerem loopback, który podaje commit,
tarball, manifest i podpis. Używa prawdziwego `tar`, prawdziwego weryfikatora
manifestu, prawdziwego zapisu stanu i symlinku, prawdziwego procesu
`/api/health` i prawdziwego procesu z wywołaniem `task_list`; tylko `npm`
(budowa) i restart są podstawione. Przebieg 6 sprawdza nową wersję, która
odpowiada na `/api/health`, ale zwraca błąd JSON-RPC na `task_list` po
przełączeniu `current`: wynik to `rollback`, `current` wraca na poprzednią
wersję, poprzednia wersja jest restartowana, a kolejne sprawdzenie tego samego
SHA kończy się `attempt_limit_reached` bez budowy i restartu. Wyniki są w
`console/docs/proof/r382-auto-update-dry-run.md` i
`console/docs/proof/r395-auto-update-rollback.md`.

## Ograniczenia

- Auto-update dotyczy procesu Node/Docker (konsola i `/mcp`). **Nie** wdraża
  strony marketingowej ani Cloudflare Pages/Workers; te mają własny skrypt
  wdrożenia i działają poza tym mechanizmem.
- Manifest podpisu jest egzekwowany, gdy jest opublikowany pod adresem dla
  danego SHA. Dziś `main` nie publikuje takiego manifestu i rejestr kluczy jest
  pusty (D3); do tego czasu działają HTTPS, kontrola rozmiaru, rozpakowanie,
  budowa, test zdrowia i rollback.
- Kontener musi mieć zapisywalny `AGENT_ENV_AUTO_UPDATE_DIR` (np. wolumen
  `/data`) oraz `npm` i `tar` dostępne w obrazie. Obraz konsoli ma `git` i
  `npm` z `node:24-alpine`, a `/app` pozostaje tylko do czytania.
- Budowa w kontenerze wymaga miejsca na `node_modules` w katalogu wersji.
- Restart przez `docker stop`/`kill` nie jest sterowany przez auto-update;
  polityka `restart: unless-stopped` dotyczy tylko wyjścia procesu.
- Testy w `console/tests/restart-continuity.test.ts` używają zamockowanego
  GitHuba i budowy, bez sieci; obejmują domyślne włączenie, poprawny podpis,
  zły podpis, brak klucza, niekompletne pobranie, uszkodzone archiwum i błąd
  testu zdrowia.
- Format manifestu i generator: `console/docs/release-manifest.md` oraz
  `agent-env-mcp-server/scripts/release-manifest.mjs`.

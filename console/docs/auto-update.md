# Automatyczne aktualizacje z GitHuba (R148)

Konsola MCP-AIO i serwer `/mcp` mogą same sprawdzać gałąź `main` w stałym
repozytorium `LukaszZAtos/mcp-aio` co 12 godzin. Nowa wersja jest pobierana i
budowana w osobnym katalogu, testowana na tymczasowym porcie, a dopiero potem
proces przełącza się na nią i restartuje. Funkcja jest **domyślnie wyłączona**.

## Włączenie

Ustaw w środowisku procesu (Docker, Fly lub ręczny `node`). Dla systemd użyj procesu nadzorującego opisanego poniżej.

| Zmienna | Domyślna wartość | Znaczenie |
| --- | --- | --- |
| `AGENT_ENV_AUTO_UPDATE` | `0` | `1` lub `true` włącza automatyczne aktualizacje. |
| `AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS` | `12` | Odstęp między sprawdzeniami w godzinach (dodatnia liczba, maks. 720). |
| `AGENT_ENV_AUTO_UPDATE_DIR` | `$AGENT_ENV_HOME/auto-update` | Jedyne miejsce zapisu: wersje, `current`, `state.json`, katalog tymczasowy. |
| `AGENT_ENV_AUTO_UPDATE_BRANCH` | `main` | Gałąź do sprawdzania. |

Przykład dla Docker Compose:

```yaml
environment:
  AGENT_ENV_AUTO_UPDATE: "1"
  AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS: "12"
  AGENT_ENV_AUTO_UPDATE_DIR: /data/auto-update
```

Po włączeniu pierwsze sprawdzenie odbywa się po 60 sekundach, a kolejne nie
częściej niż co interwał. Stan i wynik są widoczne w konsoli: **Ustawienia →
Automatyczne aktualizacje** (dane z `GET /api/system/auto-update`, dostępnego
tylko dla tokenu z zakresem `admin`). Endpoint zwraca `enabled`, `intervalHours`,
`branch`, `dir` i `state` (`lastCheckAt`, `lastResult`, `reason`, `foundSha`,
`currentSha`, `previousSha`, `nextCheckAt`, `failedAttempts`). Nie zawiera
sekretów ani zmiennych środowiskowych.

## Jak działa jeden cykl

1. `GET https://api.github.com/repos/LukaszZAtos/mcp-aio/commits/<branch>` zwraca
   SHA. Gdy SHA jest już bieżący albo ostatnio zainstalowany, cykl kończy się
   wynikiem `idle`/`up_to_date` bez pobierania i budowania.
2. Tarball `https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/<sha>` jest
   pobierany tylko po HTTPS, zapisywany w `tmp/` i rozpakowywany do
   `versions/<sha>/`.
3. Aktualizator uruchamia `npm ci --include=dev` i `npm run build` w `console/`. Strona w katalogu głównym ma osobną konfigurację Bun.
   Brak `console/dist-server/server.mjs` oznacza błąd.
4. Nowa wersja startuje z osobnym, tymczasowym katalogiem danych na wolnym porcie z
   `AGENT_ENV_AUTO_UPDATE=0` i musi odpowiedzieć `{"ok": true}` na
   `GET /api/health`. Proces testowy jest potem zamykany.
5. Dopiero po sukcesie symlink `current` jest podmieniany atomowo
   (tymczasowy symlink + `rename`), a proces dostaje polecenie kontrolowanego
   restartu: zamyka nasłuch, czeka na trwające żądania (do 10 s), zatrzymuje
   zadania w tle i wychodzi kodem `75`.
6. `bin/entrypoint.mjs` (Docker) uruchamia ponownie serwer z katalogu
   wskazanego przez `current`. Nowy proces po starcie zapisuje sukces
   (`markBooted`). Bez entrypointu serwer sam uruchamia nowy proces z
   `current/console/dist-server/server.mjs` i kończy stary.

## Rollback i backoff

- Błąd pobrania, budowy albo testu zdrowia nie zmienia `current`; wynik to
  `rollback`, powód jest zapisany bez sekretów, a proces nie restartuje się na
  zły kod.
- Jeśli nowa wersja nie wstanie po przełączeniu, `bin/entrypoint.mjs` wykrywa
  wyjście z błędem przy `pendingSha`, przełącza `current` z powrotem na
  `previousSha` i uruchamia poprzednią wersję.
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
- Logi i `state.json` przechodzą przez filtr sekretów (tokeny GitHub, `aenv_`,
  `Bearer`, wartości zmiennych z `TOKEN`/`SECRET`/`KEY`/`PASSWORD`).
- Źródło kodu jest stałe: owner `LukaszZAtos`, repo `mcp-aio`, wyłącznie HTTPS
  GitHub. Pobrany archiwum musi zawierać `package.json` i `console/package.json`,
  inaczej jest odrzucane.
- Endpoint statusu wymaga `admin`; domyślnie wyłączona funkcja nie wykonuje
  żadnych żądań sieciowych i nie zapisuje stanu.

## Ograniczenia

- Auto-update dotyczy procesu Node/Docker (konsola i `/mcp`). **Nie** wdraża
  strony marketingowej ani Cloudflare Pages/Workers; te mają własny skrypt
  wdrożenia i działają poza tym mechanizmem.
- Kontener musi mieć zapisywalny `AGENT_ENV_AUTO_UPDATE_DIR` (np. wolumen
  `/data`) oraz `npm` i `tar` dostępne w obrazie. Obraz konsoli ma `git` i
  `npm` z `node:24-alpine`, a `/app` pozostaje tylko do czytania.
- Budowa w kontenerze wymaga miejsca na `node_modules` w katalogu wersji.
- Restart przez `docker stop`/`kill` nie jest sterowany przez auto-update;
  polityka `restart: unless-stopped` dotyczy tylko wyjścia procesu.
- Testy w `console/tests/restart-continuity.test.ts` używają zamockowanego
  GitHuba i budowy, bez sieci.


## Instalacja z systemd

Zbuduj proces nadzorujący z katalogu `console/` po zainstalowaniu zależności.

```sh
node_modules/.bin/esbuild bin/systemd-update.mjs --bundle --platform=node --format=esm --outfile=updater.mjs
```

Umieść plik poza drzewem pobieranych wersji. Uruchom go jako użytkownik usługi,
z własnym pustym katalogiem `AGENT_ENV_AUTO_UPDATE_DIR`, włączoną aktualizacją
i argumentem `--bootstrap`. To polecenie sprawdza pierwszą wersję na porcie
tymczasowym. Nie uruchamia stałego serwera.

Po udanej próbie zachowaj dotychczasowe ustawienia danych i portu.
W konfiguracji systemd dodaj katalog wydań przez `StateDirectory`.
Ustaw `ExecStart` na `/usr/bin/node /ścieżka/do/updater.mjs` bez argumentów,
`KillMode=mixed` i `Restart=on-failure`. Serwer nasłuchuje na 127.0.0.1.
Proces nadzorujący sprawdza gałąź przy starcie i następnie co zadany interwał.
W czasie przełączenia połączenia mogą zostać przerwane.

Proces zapisuje wynik w `state.json` i czeka do 90 sekund na odpowiedź
`/api/health`. Po nieudanym starcie uruchamia poprzedni proces. Po sukcesie
zachowuje bieżące i poprzednie wydanie. Powrót do poprzedniego kodu nie cofa
zmian w danych. Do wstrzymania aktualizacji ustaw `AGENT_ENV_AUTO_UPDATE=0`
i uruchom usługę ponownie. Zmiana samego procesu nadzorującego wymaga
ponownego zbudowania i zainstalowania pliku `updater.mjs`.

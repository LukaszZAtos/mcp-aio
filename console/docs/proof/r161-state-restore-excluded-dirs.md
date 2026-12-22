# R161 — state restore and excludedDirs (L4 completion)

Data: 2026-12-18. Zakres: dokończenie luki L4 z
`console/docs/research/round16-2026-12.md` po R157: komenda `state restore`
oraz lista `excludedDirs` w eksporcie i powiązanych wynikach. Wersja 0.1.72,
382 narzędzia w 52 grupach, 88 suit, bez nowej zależności, bez zmian
`tools/list` i rankingu.

## Co zmieniono

- `state restore <backupDir|archiveFile> [--dry-run]` w
  `console/agent-env-mcp-server/src/store/state-archive.ts` (ta sama treść w
  `agent-env-mcp-server/src/store/state-archive.ts`), funkcja `restoreState` i
  komenda w `runStateCommand`:
  - źródło: plik archiwum eksportu (`agent-env-state`, weryfikacja sum
    per-plik i archiwum oraz wersji schematu), katalog `state-backup-<czas>/`
    z surową kopią home (z `state import --force`) albo katalog kopii z
    `upgrade`, w którym `state.json` jest archiwum z sumą kontrolną (wtedy
    źródłem jest ten archiwum, a `state.json` musi być poprawny);
  - ta sama blokada `state` w `.locks` w home przez cały przebieg;
  - ukryty staging `.import-<czas>/` w home: pliki źródła są zapisywane,
    migrowane (jeśli nie `exact`) i dopiero potem podmieniane; błąd walidacji,
    stagingu lub migracji nie zmienia żadnego pliku w home;
  - backup bieżącego home do nowego `state-backup-<czas>/` (kopia pomija
    `.locks`, backupy, staging i `*.corrupt-*`), potem podmiana plików przez
    `rename` per plik; błąd `rename` usuwa przeniesione pliki i przywraca
    backup;
  - kwarantanna R155 zostaje: `.quarantine/` i `*.corrupt-*` w home nie są
    podmieniane, usuwane ani brane ze źródła; katalogi z `excludedDirs` nie są
    czytane z katalogu kopii i zostają w home; `events/` jest przywracany jak
    każdy plik stanu; istniejące pliki sekretów zostają, gdy źródło ich nie ma;
  - jasne błędy (brak ścieżki, plik niebędący archiwum, pusty katalog kopii,
    zły JSON, nowszy schemat, zepsuty `state.json` w katalogu kopii) niczego nie
    zmieniają i kończą się kodem 1; po sukcesie CLI pisze na stderr
    `State restored from <źródło> (<kind>): N file(s), M removed, backup ...`;
  - `--dry-run` waliduje źródło i zwraca listę plików do przywrócenia i
    usunięcia bez zapisu (`restored: 0`, `backup: null`);
  - `runStateCommand` i pomoc w `agent-env-mcp-server/src/index.ts` oraz
    `console/agent-env-mcp-server/src/index.ts` wymieniają nową komendę.
- `excludedDirs` (R161):
  - nowa stała `EXPORT_EXCLUDED_DIRS` = `SKIP_DIRS` + `state-backup-*` +
    `.import-*` (posortowana): `.git`, `.import-*`, `.locks`, `.quarantine`,
    `apps`, `artifacts`, `browser`, `databases`, `node_modules`, `sandbox`,
    `snapshots`, `sources-cache`, `state-backup-*`, `test-runs`; to ta sama
    lista, której używa `walkFiles` eksportu, więc zgadza się z plikami
    faktycznie pominiętymi; `events/` nie jest na liście;
  - pole `excludedDirs` jest w wyniku `state export`, w JSON archiwum, w
    wyniku `state verify` i `state import` (starsze archiwum bez pola dostaje
    bieżącą listę);
  - `walkFiles` pomija też jawnie podane katalogi (ścieżki bezwzględne), co
    pozwala nie ruszać katalogu źródła restore leżącego w home.
- Wspólny silnik podmiany `applyStateFilesLocked` używany przez `state import`
  i `state restore` (staging, migracja, hook `onBeforeSwap`, backup, `rename`,
  rollback); zachowanie `import` i `--exact` bez zmian.
- Dokumentacja: `console/docs/state.md` (sekcja restore, `excludedDirs`,
  przykład backupu z `state restore`, tabela testów) i
  `console/docs/operator-runbook.md` (krótka aktualizacja sekcji kwarantanny
  o `state restore` i kwarantannę R155).

## Testy (w istniejących suitach, nadal 88)

- `console/tests/state.test.ts` (sekcja 12): `excludedDirs` w wyniku eksportu,
  JSON archiwum, `verify` i `import`; obecność wszystkich pominiętych
  katalogów i brak `events`; eksport nie zawiera plików z tych katalogów ani
  `.corrupt-*`, a zawiera `events/`; `restoreState` z kopii `state-backup-*`
  (dry-run nic nie zmienia; prawdziwy restore przywraca `tokens.json`,
  `events/`, `original.txt`, usuwa pliki spoza kopii, tworzy nowy backup,
  zostawia kopię `*.corrupt-*`, `.quarantine/` i `artifacts/`); restore z pliku
  archiwum; restore z kopii `upgrade` (`state.json`); błędy dla brakującej
  ścieżki, złego JSON, zepsutego `state.json`, nowszego schematu w `events/`,
  pustego katalogu kopii i wyjątku `onBeforeSwap` bez zmiany home.
- `agent-env-mcp-server/scripts/state-cli.test.mjs`: `excludedDirs` w wyjściu
  eksportu CLI (`artifacts` jest, `events` nie ma); `state restore <backup>
  --dry-run` (kod 0, `dryRun: true`, `restored: 0`, komunikat `Dry run:`);
  `state restore <backup>` (kod 0, `sourceKind: "backup"`, `old.txt` wraca,
  `tokens.json` usunięty, nowy `state-backup-*`, `State restored from` na
  stderr); `state restore <archive>` (`sourceKind: "archive"`); brak źródła →
  kod 1 i `does not exist`.

## Bramki (wynik lokalny)

| Check | Result |
| --- | --- |
| `cd console && npm run lint` | pass (`tsc --noEmit`) |
| `cd console && npm run build` | pass (client + server; `dist-server/server.mjs` 3573.9 KiB) |
| `cd console && npm run i18n:gate` | pass, 103 UI files + server files, 96 allowlisted texts, 3 paths |
| `cd console && npx tsx tests/state.test.ts` | pass |
| `cd agent-env-mcp-server && npm run build && node --test scripts/state-cli.test.mjs` | pass (1/1) |
| `cd console && npm test` | pass — exit 0 (88 suit, log `/tmp/r161-test.log`) |
| `cd agent-env-mcp-server && npm run verify:docs` | pass |
| `npm run check:facts` (root) | pass — 0.1.72, 387 tools / 52 groups, 88 suites, 7 profiles |
| `cd console && npm run security:scan` | pass — high 0, medium 74, files 282, packages 391; `console/docs/proof-security/dependency-scan.md` regenerated |

## CI

CI na commicie z tą rundą: do sprawdzenia po pushu na `main`
(`https://api.github.com/repos/LukaszZAtos/mcp-aio/actions/runs?head_sha=<sha>`).
Bramka `Server startup and memory gate` jest znana jako flaky (R147/R153/R154/R157);
jej progów ani testów nie ruszano i nie ponawiano.

## Czego nie zmieniono

- Rankingi, `tools/list`, liczba narzędzi/grup/profil/suit (378/52/7/88),
  wersja (`0.1.72`), zależności (brak nowych), strona i rejestr.
- Progi timeoutów blokad (15 s) i testy bramki pamięci/startu bez zmian.
- `state restore` nie dodaje `--force` ani `--exact` w CLI (bezpieczny
  domyślny backup + `--dry-run`); restore z kopii `state-backup-*` przywraca
  tylko pliki stanu, nie katalogi z `excludedDirs`.

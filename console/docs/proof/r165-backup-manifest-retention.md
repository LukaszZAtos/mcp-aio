# Proof — R165 backup manifest, atomic rename and retention (L4, round 17)

Data: 2026-12-18. Baza: `main` na `3f6c1954` (0.1.72, po R159/R160/R161/R162/R163),
przed commitem `git pull --rebase` na `de86c17c` (doszła R164 L3:
`resources/list_changed` z innego czatu; pliki R164 nietknięte, konflikt
raportu skanu rozwiązany ponownym `npm run security:scan`).
Zakres: luka L4 z `console/docs/research/round17-2026-12.md` — backup
`state-backup-*` z `state import --force` i `state restore` nie miał manifestu
sum, weryfikacji po kopiowaniu, retencji ani sprzątania częściowego katalogu.
Bez zmian wersji (0.1.72), narzędzi (378/52), suit (88), zależności, rankingu,
`excludedDirs` i `--dry-run`. Kwarantanna R155/R163 i zachowanie
`applyStateFilesLocked` z R161 (poza nowym backupem i retencją) bez zmian.

## Co zmieniono

- `console/agent-env-mcp-server/src/store/state-archive.ts` (i kopia w
  `agent-env-mcp-server/src/store/state-archive.ts`, identyczna):
  - Stałe `BACKUP_MANIFEST_FILE = "backup-manifest.json"`,
    `BACKUP_MANIFEST_FORMAT = "agent-env-state-backup"`,
    `BACKUP_MANIFEST_VERSION = 1`, `DEFAULT_BACKUP_RETENTION = 5`.
  - `createBackup`: kopia trafia najpierw do
    `state-backup-<time>.tmp-<pid>-<rand>/`; `backup-manifest.json` ma
    `format`, `version`, `createdAt`, `source` (`state import` /
    `state restore`), posortowaną listę `files` (`path` względny POSIX,
    `size`, `sha256`, `schemaVersion` — z JSON, SKILL.md lub JSONL, `null` dla
    tekstu/nieparsowalnego), `excludedDirs` i sumę manifestu
    (`checksum.algorithm = "sha256"`, liczona z kanonicznego JSON bez
    `checksum`). Po skopiowaniu sumy są liczone ponownie z plików kopii i
    porównywane ze źródłem oraz manifestem; dopiero potem nazwa jest atomowo
    zmieniana na `state-backup-<time>/`. Przy błędzie katalog tymczasowy jest
    usuwany, a `state-backup-*` nie zostaje.
  - `copyTree` pomija `backup-manifest.json` (także przy rollbacku z backupu),
    więc manifest nie wraca do home; `isBackupName`, `excludedDirs`, eksport i
    backup nadal pomijają `state-backup-*`; `*.corrupt-*` i `.quarantine/` bez
    zmian.
  - `state restore` katalogu z manifestem: przed stagingiem sprawdza składnię
    i sumę manifestu, bezpieczeństwo ścieżek, brak duplikatów, dokładną listę
    plików (brakujący lub nadmiarowy plik to błąd), rozmiar, SHA-256 i wersję
    schematu każdego pliku. Zły manifest lub zmieniony plik kończy się
    `StateArchiveError` i niczego nie zmienia. Katalog bez manifestu (starsze
    backupy) nadal działa, ale wynik ma `warnings` z jawnym ostrzeżeniem, a CLI
    wypisuje je na stderr; nie dodano `--allow-unverified-backup`, więc
    domyślne zachowanie starych backupów jest zgodne.
  - Retencja: `DEFAULT_BACKUP_RETENTION = 5` najnowszych `state-backup-*`
    (sort po nazwie z timestampem ISO) albo `options.keepBackups` /
    `--keep-backups N` (N >= 1; zła wartość to błąd i kod 1). Usuwanie starszych
    następuje wyłącznie po udanym imporcie/restore, pod blokadą `state`;
    nieudany import/restore i `--dry-run` nic nie usuwają. Źródło bieżącego
    restore (`source.abs`) jest chronione przed usunięciem. Wyniki importu i
    restore mają `prunedBackups`, restore ma też `warnings`.
  - `usage()` i parser CLI obsługują `--keep-backups N` oraz
    `--keep-backups=N`; `npm`/testy i `upgrade` (backup `state.json`) bez zmian.
- Testy:
  - `console/tests/state.test.ts` blok 13 R165: manifest zgodny z plikami
    (ścieżki, rozmiary, SHA-256, wersje schematu, czas, źródło, suma),
    nieudany backup (hook `onBackupCopied` rzuca po częściowym skopiowaniu)
    usuwa katalog tymczasowy i nie zmienia home, zły checksum manifestu,
    zmieniony plik i niepoprawny JSON manifestu są odrzucane bez zmian w home,
    stary backup bez manifestu daje ostrzeżenie w `dryRun` i restore, retencja
    `--keep-backups 2` zostawia 2 najnowsze, błąd importu i `--dry-run` nie
    usuwają backupów, restore z `keepBackups: 1` nie usuwa źródła, domyślna
    retencja zostawia 5 z 7 backupów.
  - `agent-env-mcp-server/scripts/state-cli.test.mjs`: manifest w backupie po
    `state import --force`, uszkodzony manifest odrzucony przez CLI (kod 1,
    `Backup manifest checksum mismatch`), stary backup bez manifestu
    przywrócony z ostrzeżeniem na stderr i w `warnings`, `--keep-backups 2`
    ogranicza liczbę backupów, `--keep-backups 0` kończy się kodem 1 i niczego
    nie zmienia.
  - Bez nowej suity (88), bez nowych narzędzi.
- Dokumentacja: `console/docs/state.md` (sekcja import/restore: manifest,
  retencja, stare backupy, testy), `console/docs/operator-runbook.md` (sekcja
  R155/R163/R161 + R165 i lista sprawdzeń), wpis R165 w `console/CHANGELOG.md`
  pod 0.1.72.

## Testy i próbki

- `npx tsx tests/state.test.ts` (w `console/`) — exit 0, `all checks passed`
  (blok R163 i nowy blok R165).
- `node --test scripts/state-cli.test.mjs` (w `agent-env-mcp-server/`, po
  `npm run build`) — exit 0, 1 test pass.
- `npm test` (w `console/`) — exit 0, pełny przebieg
  (`/tmp/r165-test.log`, `/tmp/r165-test.exit`), ostatnia linia `PASS R103 host
  smoke`.
- Pełny `npm test` w `agent-env-mcp-server/` (build + `test:gate` z
  `state-cli.test.mjs` + `verify:registry` + `verify:docs` + `smoke`) — exit 0,
  `557 passed, 0 failed`.

## Bramki

- `npm run lint` (w `console/`) — pass (exit 0).
- `npm run i18n:gate` (w `console/`) — pass: 103 UI files + server files, 96
  allowlisted texts, 3 allowlisted paths.
- `npm run build` (w `console/`) — pass: klient Vite OK; `dist-server/`:
  `server.mjs=3582.3KiB`, `server.mjs.map=3764.3KiB`, `stdio.mjs=5032.3KiB`,
  `stdio.mjs.map=5283.7KiB`.
- `npm run security:scan` (w `console/`) — pass: `high=0 medium=74 files=285
  packages=393`; raport `console/docs/proof-security/dependency-scan.md`
  odświeżony po rebase na R164 (liczba linii źródeł 156412).
- `npm run check:facts` (w katalogu głównym) — pass: 382 narzędzia, 52 grupy,
  88 suit, 7 profili, 0.1.72; dane świeże.
- `npm run verify:docs` (w `agent-env-mcp-server/`) — pass: 29 plików, 170
  linków, 378/52, 88 udokumentowanych narzędzi.

## Ryzyko i co zostaje

- Stare backupy bez manifestu nadal przechodzą bez weryfikacji sum (celowo,
  z ostrzeżeniem); jeśli użytkownik chce wymuszać manifest, nie ma na razie
  flagi `--allow-unverified-backup` ani trybu ścisłego — do decyzji.
- Retencja sortuje po nazwie `state-backup-<ISO>`; ręcznie zmieniona nazwa
  katalogu może zmienić kolejność. Źródło bieżącego restore jest chronione
  niezależnie od nazwy.
- Pozostałe luki rundy 17: L1 (R162 na `main`), L2 (R163), L3 (R164 na
  `main`) i L4 (ten proof) zamknięte; zostaje L5 (CIMD cache i
  `private_key_jwt`).

# R177 — sprzątanie wygasłych rekordów zadań (`TaskJobStore`, L7)

Data: 2026-12-18. Zakres: luka L7 (P3) z `console/docs/research/round19-2026-12.md`.
Wersja 0.1.72, 382 narzędzia w 53 grupach, 88 suit, bez nowej zależności, bez
zmian domyślnych TTL, kształtu `GET /api/tasks`, eventu `task.finished`, liczników
`page` dla niewygasłych zadań ani rankingu narzędzi.

## Co było niezgodne

- `TaskJobStore` w `console/agent-env-mcp-server/src/store/task-jobs.ts` zapisuje
  każde zadanie jako `home/tasks/<taskId>.json` z pełnymi `args`, `result` i
  `error`. `ttlMs` był sprawdzany tylko przy odczycie (`isExpired`, `page`
  zwraca `expired`), a `remove(taskId)` nie miał wywołań w kodzie produktu.
  `init()` tylko zamykał zadania `working` martwego procesu, więc wygasłe wyniki
  zostawały na dysku bezterminowo.

## Co zmieniono

- `console/agent-env-mcp-server/src/store/task-jobs.ts`: dodano eksportowaną
  stałą `TASK_JOB_RETENTION_MS = 24 * 60 * 60 * 1000` (okno retencji 24 h po TTL
  na diagnostykę) oraz metodę `pruneExpired(now = Date.now())`. Metoda skanuje
  rekordy (`records()`), pomija zadania `working`/`input_required` i pliki
  nieczytelne/uszkodzone, a następnie pod blokadą `transition(taskId)` usuwa
  plik, gdy rekord nadal jest zakończony i spełnia `isExpired(record, now -
  TASK_JOB_RETENTION_MS)` (czyli `now >= createdAt + ttlMs + 24 h`). Zwraca
  liczbę usuniętych plików i czyści wpis z `rows`.
- `console/agent-env-mcp-server/src/store/task-jobs.ts`: `init()` po
  `ensureDir(this.dir)` i przed zamykaniem zadań `working` woła
  `await this.pruneExpired()`. Dzięki temu stary wygasły plik znika przy
  starcie, a bieżące zadania i `working` z martwego procesu zachowują
  dotychczasowe zachowanie (najpierw prune, potem odzyskanie `working` jako
  `failed`). Event `task.finished` i `page()` bez zmian.
- Zachowanie po usunięciu: `tasks/get` na usuniętym `taskId` zwraca `-32602
  Task not found` (standardowa ścieżka `store.get === null` w
  `console/agent-env-mcp-server/src/lib/tasks-extension.ts`), a `GET /api/tasks`
  go nie pokazuje. Zadanie wygasłe, ale jeszcze w oknie retencji, nadal daje
  `Task has expired` i widać je w filtrze `expired`.
- `console/tests/task-queue.test.ts`: nowe testy R177:
  - `pruneExpired(pruneNow)` usuwa stary zakończony rekord (po TTL + 24 h),
    zostawia świeży zakończony w oknie retencji, aktywne `working` i
    `input_required` oraz nieczytelny plik bez zmian;
  - `init()` z przesuniętym zegarem usuwa stary zakończony plik i zostawia
    aktywne zadanie.
- `console/tests/self-improvement.test.ts` (sekcja P5/R168): zadanie
  zakończone z `createdAt` starszym niż TTL + 24 h jest usuwane przez
  `pruneExpired(Date.now())`; `tasks/get` zwraca `-32602 Task not found`, a
  `GET /api/tasks` nie zawiera jego `taskId`. Dotychczasowe testy P5/TTL
  (m.in. `Task has expired` dla zadania w oknie retencji i odzyskanie
  `working` po restarcie) przechodzą bez zmian.

## `state export`

Sprawdzone w `console/agent-env-mcp-server/src/store/state-archive.ts`:
`tasks/` nie jest w `SKIP_DIRS` ani `EXPORT_EXCLUDED_DIRS`, a `isBackupName`
wyklucza tylko katalogi `state-backup-*` (oraz `.import-*` i kopie
`*.corrupt-*`). `state export` nadal zabiera pliki zadań, które są na dysku —
aktywne i wygasłe w oknie 24 h. Po starcie `init()` usuwa stare wygasłe
zakończone zadania, więc nie trafiają one do kolejnych eksportów. Nie dodawano
nowych wyjątków eksportu.

## Docs

- `console/docs/operator-runbook.md` sekcja 33: opis prune w `init()`, okna
  `ttlMs + 24 h`, zachowania `working`/`input_required`/plików uszkodzonych oraz
  wiersz błędu `-32602 Task not found` dla usuniętego zadania.
- `console/docs/state.md`: `tasks/` jako stan eksportowany oraz opis prune po
  `ttlMs + 24 h`.
- `console/CHANGELOG.md`: wpis pod 0.1.72.

## Bramki lokalne

Stan na 2026-12-18 (katalog `console/`):

- `npm run lint` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`).
- `npm run i18n:gate` — exit 0.
- `npx tsx --test tests/task-queue.test.ts` — exit 0 (11 testów).
- `npm test` — exit 0 (`TEST_EXIT=0`, wszystkie 88 suit).
- `npm run security:scan` — exit 0 (`high=0`).
- `npm test` w `agent-env-mcp-server/` — exit 0 (build, testy gate,
  verify:registry, verify:docs, smoke).
- `npm run check:facts` (katalog główny repo) — exit 0 (382 narzędzia, 53 grupy,
  88 suit, 0.1.72).
- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0.

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez zmian progów i zestawów pomiarowych, bez `npm publish`, tagu i force push.

## CI

Commit R177 i stan CI opisane w raporcie końcowym po pushu na `main`.

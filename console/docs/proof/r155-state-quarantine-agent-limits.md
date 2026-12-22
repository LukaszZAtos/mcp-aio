# R155 — state quarantine and enforced agent limits (L1 + L2)

Data: 2026-12-17. Zakres: luki L1 (kwarantanna uszkodzonych plików stanu) i L2
(twarde egzekwowanie `maxCostUsd`/`maxTasksPerDay` w Agent Control Center) z
`console/docs/research/round16-2026-12.md`. Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, bez nowej zależności, bez zmian rankingu i `tools/list`.

## L1 — co zmieniono

- Nowy wspólny czytnik `console/agent-env-mcp-server/src/lib/json-store.ts`:
  `readJsonStateFile(file, { store, requireObject })` i `CorruptStateFileError`.
  Brakujący plik → dzisiejsze zachowanie (pierwszy start). Błąd `JSON.parse`
  albo zły kształt korzenia → kopia obok oryginału
  `<nazwa>.corrupt-<timestamp>` w tym samym katalogu, tryb `0600`, wpis w
  `corruptionRegistry` (`store`, `key`, `file`, `reason`, `quarantineFile`,
  `quarantineDir`, `at`) i linia logu
  `[agent-env-mcp] corrupt state file quarantined: store=... file=... copy=...`
  bez treści pliku, tokenów i sekretów. Oryginał zostaje nietknięty; kolejne
  odczyty zwracają czytelny błąd z nazwą kopii i nie nadpisują pliku pustym
  stanem. `quarantine.ts` dostał tylko nowy powód
  `file does not match the store shape`.
- Podpięte magazyny: `console/agent-env-mcp-server/src/store/tokens.ts` (`tokens.json`), `console/agent-env-mcp-server/src/store/agent-control.ts`
  (`agents.json`), `console/agent-env-mcp-server/src/store/sources.ts` (`sources.json`), `console/agent-env-mcp-server/src/store/sandboxes.ts`
  (`sandboxes.json`), `console/agent-env-mcp-server/src/store/dojo-scheduler.ts` (`dojo-schedules.json`),
  `console/agent-env-mcp-server/src/store/runs.ts` (`runs.json`).
  - `TokenStore.init()` i `AgentControlStore.init()` wykrywają uszkodzenie i
    kwarantannują przy starcie, ale nie blokują startu konsoli; `list`,
    `create`, `update`, `revoke` i REST `/api/agents` zwracają błąd
    `State file "..." is corrupt (...)` z instrukcją. `TokenStore.verify()`
    zwraca `null` (żaden token nie przejdzie), a plik zostaje nietknięty.
  - `SourceStore.init()` nie zapisuje domyślnych źródeł nad uszkodzonym plikiem;
    odczyt/zapis zwraca błąd. `SandboxStore.init()` nie tworzy domyślnej
    piaskownicy nad uszkodzonym plikiem; `list`/`get`/`persist` zwracają błąd.
    `DojoScheduleStore` i `RunStore` zwracają błąd przy odczycie/zapisie.
- `env_overview.corrupt` (`corruptionSummary()`) pokazuje wpisy w `byStore`;
  startowy log `record quarantine` obejmuje ten sam rejestr.
- `state-archive.ts`: `state export` i kopia backupu `state import --force`
  pomijają `*.corrupt-*` (obok istniejącego pomijania `.quarantine/`).
- Eksport nie zawiera kopii kwarantanny; rejestr i log nie zawierają surowych
  tokenów ani treści plików.

## L2 — co zmieniono

- `console/agent-env-mcp-server/src/store/agent-control.ts`: czyste `utcDayWindow(now)` i
  `agentLimitState(agent, { todayCostUsd, todayTasks, now })` (bez I/O).
  `AgentLimitStatus` = `{ allowed, reason, limits, used, remaining, day,
  resetsAt, next_step }`; `used >= limit` blokuje, `null` = bez zmian, dzień
  UTC resetuje o 00:00 UTC (`resetsAt`).
  `collectAgentActivity()` liczy `todayCostUsd` z ledgera kosztów
  (`recordedAt`) i `todayTasks` z `runs` (`createdAt`/`updatedAt`) w bieżącym
  dniu UTC oraz dokłada `limitStatus` do raportu (te same źródła co
  `costUsd`/`runs`, bez drugiego licznika).
- `runtime.ts`: w middleware `tools/call` po rate limiterze, a przed trybem
  read-only, bramką uprawnień i preflightem płatnych narzędzi, sprawdzany jest
  agent z tokenu (`agentId` z `McpRequestState`/opcji). Limit `null` → brak
  zmian. Przekroczenie → odpowiedź z kopertą R114:
  `code: "AGENT_LIMIT_EXCEEDED"`, `reason: "cost_limit" | "task_limit"`,
  `retryable: true`, `next_step`, `agentLimit: { kind, limit, used, day,
  resetsAt }`, ten sam obiekt w `structuredContent` i `_meta`
  (`AUTHORIZATION_DENIAL_META_KEY`), bez surowego tokenu i bez kwot innych
  agentów. Handler nie jest uruchamiany, więc nie ma zużycia płatnego budżetu.
  Wyjątki: `agent_inbox`, `agent_command_ack`, `agent_command_result`.
  Każda odmowa zapisuje trace (`error: "AGENT_LIMIT_EXCEEDED"`,
  `meta.agentLimit` z `result: "denied"`, `agentId`, `agentName`, `tool`,
  `reason`, `limit`, `used`, `day`, `resetsAt`) i linię logu; opcjonalny
  callback `onAgentLimitDenied` wysyła SSE `agents_updated`
  (`action: "limit_exceeded"`).
- `console/agent-env-mcp-server/src/lib/authorization-denial.ts`: kod `AGENT_LIMIT_EXCEEDED` i opcjonalne pole
  `agentLimit` w kopercie.
- `server.ts`: `AuthenticatedCaller` i `authenticateTokenString` przenoszą
  `agentId` z rekordu tokenu; `/mcp` przekazuje `agentId` w
  `runWithMcpRequestState` i w opcjach serwera, a `onAgentLimitDenied` publikuje
  `agents_updated`. `POST /api/agents` i `PATCH /api/agents/:id` zwracają
  `limitStatus`; lista/statystyki/detal agenta mają `limitStatus` w `stats`
  (razem z `todayCostUsd`/`todayTasks`).
- `console/agent-env-mcp-server/src/tools/agents.ts`: `agent_create`, `agent_get`, `agent_update` zwracają
  `limitStatus` (bez zmiany nazw narzędzi ani schematów wejścia).
- Konsola: `AgentControlCenterView.tsx` pokazuje w szczegółach agenta stan
  limitu i dzienne użycie; nowe teksty wyłącznie przez `__t`/`AGENT_TEXT` w
  sześciu katalogach (`pl`, `en`, `de`, `es`, `fr`, `uk`).

## Testy

Wszystkie w istniejących suitach (nadal 88, bez nowej suity):

- `console/tests/state.test.ts` (sekcja 9): uszkodzone `tokens.json` i
  `agents.json` → kopia `*.corrupt-<timestamp>` w tym samym katalogu, tryb
  `0600`, treść kopii równa oryginałowi, oryginał nietknięty po `init()`,
  `list`/`create`/`createAgent` odrzucają z `/corrupt/i`, `verify` zwraca
  `null`, rejestr ma wpisy `tokens`/`agents` i nie zawiera surowego tokenu,
  `state export` nie zawiera kopii `.corrupt-*` ani `.quarantine/`.
- `console/tests/agent-control-suite.ts` (77e/77e2, 78a, 79b/79d):
  `todayCostUsd`/`todayTasks` z właściwego agenta i dnia, `limitStatus` w
  raporcie, czyste `agentLimitState` (brak limitu, `used = limit` blokuje,
  koszt = limit blokuje, `next_step`, `resetsAt` = następna północ UTC),
  `limitStatus` w odpowiedziach MCP (`agent_create`, `agent_get`,
  `agent_update`) i REST (`POST /api/agents`, `GET /api/agents/:id`).
- `console/tests/execution-security.test.ts` (`testR155AgentLimitsHttp`):
  agent z `maxTasksPerDay: 1` i jednym runem z dziś → `memory_set` dostaje
  `isError: true`, kopertę `AGENT_LIMIT_EXCEEDED`/`task_limit`,
  `agentLimit.kind = "tasks_per_day"`, `next_step`, `resetsAt` o 00:00 UTC,
  brak surowego tokenu; `agent_inbox` przechodzi; token operatora bez
  `agentId` nie jest blokowany, a odmówiony `memory_set` nie zapisał klucza;
  trace ma `meta.agentLimit` (`denied`, `agentId`, `reason`); agent z
  `maxCostUsd: 0` dostaje `cost_limit`/`cost_usd`; API zwraca
  `stats.limitStatus`.

## Bramki (wynik lokalny)

| Check | Result |
| --- | --- |
| `cd console && npm run lint` | pass (`tsc --noEmit`) |
| `cd console && npm run build` | pass (client + server; `dist-server/server.mjs` 3567.3 KiB) |
| `cd console && npm run i18n:gate` | pass, 103 UI files + server files, 96 allowlisted texts, 3 paths |
| `cd console && npx tsx tests/state.test.ts` | pass |
| `cd console && npx tsx tests/execution-security.test.ts` | pass — `PASS R155 agent limits: task/cost limits, envelope, exceptions, API, audit, no raw token` |
| `cd console && npm test` | pass — exit 0 (88 suit; przed rebase `/tmp/r155-test.log`, po rebase na `49ac254` `/tmp/r155-test-rebased.log`, oba `EXIT:0`) |
| `cd agent-env-mcp-server && npm run verify:docs` | pass after this proof file was added (29 files; `console/README.md` cites this file) |
| `npm run check:facts` (root) | pass — 0.1.72, 386 tools / 52 groups, 88 suites, 7 profiles |
| `cd console && npm run security:scan` | pass — high 0, medium 74, files 282, packages 391; `console/docs/proof-security/dependency-scan.md` regenerated (new file `src/lib/json-store.ts`, shifted sandbox line numbers) |

## CI

CI na commicie z tą rundą: do sprawdzenia po pushu na `main`
(`https://api.github.com/repos/LukaszZAtos/mcp-aio/actions/runs?head_sha=<sha>`).
Bramka `Server startup and memory gate` jest znana jako flaky (R153/R154); jej
progów ani testów nie ruszano i nie ponawiano.

## Czego nie zmieniono

- Rankingi, `tools/list`, liczba narzędzi/grup/profil/suit (378/52/7/88),
  wersja (`0.1.72`), zależności (brak nowych), strona i rejestr.
- L3 (blokada plikowa), L4 (`state restore`, migracja `events/`) i pozostałe
  luki z rundy 16 zostają na osobne rundy; atomowy zapis `writeFileAtomic` był
  już używany tam, gdzie L1 go potrzebował.

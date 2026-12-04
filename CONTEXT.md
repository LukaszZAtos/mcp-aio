# CONTEXT.md — MCP-AIO

## 1. CEL PRODUKTU
MCP-AIO to zunifikowane środowisko pracy, narzędzi i samodoskonalenia dla agentów AI (zarówno zewnętrznych hostów przez `stdio` i zdalne `Streamable HTTP /mcp`, jak i wbudowanego runnera AI po stronie serwera), z panelem operacyjnym o wysokim kontraście. Wszystkie trzy ścieżki współdzielą ten sam atomowy magazyn dyskowy `.agent-env`.

## 2. STACK I ŚRODOWISKO
- **Frontend**: React 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`, `@custom-variant dark`), TypeScript, `lucide-react`.
- **Backend i MCP**: Node.js, Express 4 (`server.ts`), `@modelcontextprotocol/server` v2.4.0 (`StdioServerTransport`, `WebStandardStreamableHTTPServerTransport`, `InMemoryTransport`), `@modelcontextprotocol/client` v2.4.0, `zod` v4.
- **Warstwa AI**: `@google/genai` (wyłącznie po stronie serwera w `src/server/ai-engine.ts`), modele `gemini-4-hydrogen` (runner i refleksja) oraz `gemini-embedding-2` (opcjonalne osadzenia semantyczne).
- **Bezpieczeństwo**: hasło operatora hashowane `scrypt`, tokeny `aenv_*` jako skróty SHA-256, sesje przeglądarki wyłącznie w pamięci JS (brak `localStorage`), sekrety szyfrowane AES-256-GCM z globalnym filtrem redakcji, bramki zgód wiązane skrótem `paramsHash` (SHA-256) + sesja + TTL.

## 3. MAPA ARCHITEKTURY
- `server.ts` — serwer Express na porcie 3000 (Vite dev middleware lub `dist/`), uwierzytelnianie `/api/auth/*`, strumień SSE `/api/events`, brama `/mcp` oraz pełne REST API.
- `src/server/ai-engine.ts` — `AgentRunnerManager`, maszyna stanów uruchomień, pętla function calling z wstrzymywaniem na Bramce Zgód, deterministyczna ewaluacja asercji i generator refleksji Gemini.
- `src/server/seed.ts` — początkowa inicjalizacja pustego `.agent-env` (skille v1/v2, notatki, zadania, ślady, raport refleksji, zestaw ewaluacyjny, krawędzie grafu).
- `agent-env-mcp-server/src/config.ts` — konfiguracja ścieżek magazynu i limitów wykonania.
- `agent-env-mcp-server/src/runtime.ts` — wspólna fabryka `createUnifiedStores()` i `buildMcpServerInstance()` (64 narzędzia w 18 grupach + strażnik polityk).
- `agent-env-mcp-server/src/index.ts` — lokalny punkt wejścia CLI `stdio` / `--ui` / `--check` / `--config`.
- `agent-env-mcp-server/src/store/` — atomowe magazyny JSON/JSONL na dysku (`skills.ts`, `memory.ts`, `tasks.ts`, `traces.ts`, `handovers.ts`, `secrets.ts`, `tokens.ts`, `graph.ts`, `policies.ts`, `reflections.ts`, `evals.ts`, `runs.ts`, `sources.ts`, `apps.ts`).
- `agent-env-mcp-server/src/tools/` — definicje 64 narzędzi MCP (`env.ts`, `evolution.ts`, `memory.ts`, `skills.ts`, `workspace.ts`, `sandbox.ts`, `sources.ts`, `tasks.ts`, `secrets.ts`, `http.ts`, `web.ts`, `browser.ts`, `apps.ts`, `telemetry.ts`, `handovers.ts`, `tokens.ts`).
- `src/App.tsx`, `src/types.ts`, `src/lib/api.ts`, `src/components/AuthGate.tsx`, `src/views/*` — interfejs operatora obejmujący 8 sekcji roboczych.
- `tests/self-improvement.test.ts` — testy domenowe i kontraktowe w izolowanym katalogu tymczasowym.

## 4. KLUCZOWE KONTRAKTY
- **Stany uruchomień (`RunStore`)**: `queued -> running -> awaiting_approval -> cancelling -> succeeded | failed | cancelled | timed_out`; przejścia walidowane przez `isValidRunTransition`; idempotentne uruchamianie przez `idempotencyKey`.
- **Wersjonowanie skilli (`SkillStore`)**: każda edycja zapisuje niezmienną migawkę `v1, v2...`, obsługuje porównanie linii (LCS diff) oraz audytowalny rollback tworzący nową wersję.
- **Bramka Zgód (`PolicyStore`)**: wywołania wysokiego ryzyka (np. `sandbox_exec`, mutacje HTTP, usuwanie plików) wymagają zatwierdzenia powiązanego kanonicznym SHA-256 parametrów (`paramsHash`). Zmiana parametrów unieważnia zgodę.
- **Refleksja (`ReflectionStore`)**: twarde rozdzielenie surowych dowodów (`evidence`), obserwacji i hipotezy; brak dowodów wymusza status `observation_only`; propozycje łatek nie zmieniają skilli ani pamięci bez kliknięcia operatora.

## 5. DESIGN SYSTEM
- Domyślny tryb ciemny (`dark` na `<html>`, `#0B0F17` tło, `#111827` panele, krawędzie 1 px bez zagnieżdżonych kart) z przełącznikiem Light/Dark w panelu bocznym.
- Typografia: `Plus Jakarta Sans` / `Public Sans` / `JetBrains Mono` z `tabular-nums` dla liczb i skrótów.

## 6. WERYFIKACJA
- `npm test` (`tsx tests/self-improvement.test.ts`) — testy jednostkowe i kontraktowe `/api/*` + `/mcp`.
- `npm run lint` (`tsc --noEmit`) i `npm run build` (`vite build`) — kompilacja TypeScript i bundla produkcyjnego.
- Weryfikacja działania serwera HTTP na porcie 3000 (`GET /api/health`, `GET /api/auth/status`, `GET /`).

## 7. OGRANICZENIA
- Działanie wbudowanego runnera AI i generatora refleksji wymaga ustawienia zmiennej `GEMINI_API_KEY` po stronie serwera.
- Narzędzia `app_*` (Docker) oraz `browser_*` (headless Chromium) raportują rzeczywisty stan demona/binarki na hoście (bez symulacji przy ich braku).
- W obecnym etapie integracja publikacji na Cloudflare Pages nie została jeszcze zaimplementowana (oczekuje na doprecyzowanie założeń po uruchomieniu serwera).

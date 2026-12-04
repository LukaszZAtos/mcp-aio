# CONTEXT.md — MCP-AIO

## 1. CEL PRODUKTU
MCP-AIO to zunifikowane środowisko pracy, narzędzi i samodoskonalenia dla agentów AI łączące lokalny transport `stdio` MCP, zdalny transport `Streamable HTTP /mcp` oraz wbudowany wieloagentowy serwer wykonawczy z 23-sekcyjną Konsolą Operatora. Wszystkie ścieżki współdzielą ten sam atomowy magazyn dyskowy `.agent-env`.

## 2. STACK I ŚRODOWISKO
- **Frontend**: React 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`, `@custom-variant dark`), TypeScript, D3.js v7 (`d3`), `lucide-react`.
- **Backend, Bazy i MCP**: Node.js (`>=22.6`, wbudowane `node:sqlite`), Express 4 (`server.ts`), `@modelcontextprotocol/server` v2.4.0 (`StdioServerTransport`, `WebStandardStreamableHTTPServerTransport`, `InMemoryTransport`), `@modelcontextprotocol/client` v2.4.0, `zod` v4.
- **Warstwa AI (`src/server/inference-router.ts` + `src/server/ai-engine.ts`)**: natywna obsługa Google Gemini (`@google/genai`), OpenAI-compatible (`/v1/chat/completions`, `/v1/models` — OpenAI, OpenRouter, Nous Hermes, UnoRouter, Mistral, Ollama) oraz Anthropic (`/v1/messages`), a także wektorów `gemini-embedding-2` z lokalnym fallbackiem cosinusowym.
- **Bezpieczeństwo**: hasło operatora hashowane `scrypt`, tokeny `aenv_*` jako skróty SHA-256 z zakresami (`scopes`), sesje przeglądarki wyłącznie w pamięci RAM JS, sekrety i prywatny klucz podpisu Ed25519 szyfrowane AES-256-GCM z globalnym filtrem redakcji (`sendRedactedJson`), bramki zgód wiązane kanonicznym skrótem `paramsHash` (SHA-256) + sesja + TTL, ochrona SSRF w mostkach i dostawcach AI.

## 3. MAPA ARCHITEKTURY
- `server.ts` — serwer Express na porcie 3000, uwierzytelnianie `/api/auth/*`, strumień SSE `/api/events`, brama `/mcp` oraz kompletne REST API.
- `src/server/ai-engine.ts` — `AgentRunnerManager`, maszyna stanów uruchomień Dojo, pętla tool-calling z Bramką Zgód, deterministyczna ewaluacja asercji, generator refleksji oraz wyzwalacze podpisanych Auto-Snapshotów.
- `src/server/training-sessions.ts` + `src/views/TrainingSessionsView.tsx` — `TrainingSessionStore`, śledzenie historycznych punktów kontrolnych ewolucji skilli (`skill-evolution-checkpoints`), korelacja nieudanych i naprawionych przebiegów Dojo, porównanie dostrojonych parametrów (`maxSteps`, `maxTokenBudget`, `maxDurationMs`, `allowedToolGroups`, `skillVersion`, `model`, `providerId`), wykres trajektorii **D3.js** (skuteczność % vs średnie tokeny) oraz inspektor diffów `SKILL.md`.
- `src/server/latency-monitor.ts` + `src/views/InferenceProvidersView.tsx` — `InferenceLatencyMonitorStore`, telemetria wydajności w czasie rzeczywistym dla wszystkich skonfigurowanych endpointów modeli (`tokensPerSec`, `latencyMs` p50/p95, `ttftMs`), aktywna sonda benchmarkowa (`POST /api/inference/latency-monitor/probe`) oraz wieloseryjne wykresy liniowe **D3.js** (`d3.scaleTime`, `d3.scaleLinear`, `d3.line`).
- `agent-env-mcp-server/src/store/snapshots.ts` — `SnapshotStore`, kryptograficznie podpisywane punkty kontrolne **Ed25519** ze skrótami kanonicznymi **SHA-256** (`MemoryStore`, `GraphStore`, `SkillStore`), łańcuchem skrótów (`previousStateRootHash`), wykrywaniem manipulacji na dysku, porównaniem dryfu (`diffWithWorkspace`) i bezpiecznym przywracaniem stanu.
- `src/server/performance-heatmap.ts` + `src/views/PerformanceHeatmapView.tsx` — agregacja latencji (`avg`, `p50`, `p95`, `max`), wskaźników błędów i indeksów hotspotów dla skilli oraz 5 etapów przepływu logiki / narzędzi MCP z interaktywną wizualizacją **D3.js** i inspektorem dowodowym śladów.
- `src/server/batch-runner.ts` — `BatchRunnerManager`, walidacja DAG (algorytm Kahna), równoległe wykonywanie fal i przekazywanie kontekstu `{{task.<key>.output}}`.
- `src/server/collab-runner.ts` — `CollaborationRunnerManager` + `agent-env-mcp-server/src/store/collaborations.ts`, współdzielona sesja MCP dwóch agentów (`Alpha` i `Beta`) z wymianą narzędzi, obsługą Bramki Zgód, wskazówkami operatora na żywo i zapisem wspólnej syntezy.
- `src/server/timeline-debugger.ts` — rekonstrukcja poklatkowej osi czasu sesji (`TimelineFrame[]`) z odtwarzaniem stanu pamięci roboczej (`memorySnapshot`) i normalizacją tagów w każdym kroku, zintegrowana dwukierunkowo z trybem **Timeline Mode** w `src/views/GraphMemoryView.tsx`.
- `agent-env-mcp-server/src/store/sandboxes.ts` + `src/views/SecureSandboxesView.tsx` — `SandboxStore`, izolowane klatki wykonawcze (`strict` / `standard`, `isolated` / `loopback-only`) z separacją programu od tablicy argumentów (`shell: false`), silnikiem JavaScript **V8 `node:vm` Zero-I/O**, automatycznym czyszczeniem sekretów z `process.env` (`buildScrubbedSandboxEnv`), kontrolą plików kwarantanny ze skrótami SHA-256 i rejestrem audytowym wykonań.
- `agent-env-mcp-server/src/lib/profiler.ts` — `analyzeAgentExecutionPatterns` (wykrywanie duplikatów, pętli ponowień i sekwencji narzędzi + refaktoryzacja do `SKILL.md`) oraz `estimateTaskCost` (trójwariantowa prognoza tokenów i kosztów USD przed uruchomieniem).
- `agent-env-mcp-server/src/lib/skill-vectors.ts` + `src/server/skill-semantic.ts` — indeks wektorowy i wyszukiwanie semantyczne skilli po intencji.
- `agent-env-mcp-server/src/runtime.ts` — wspólna fabryka `createUnifiedStores()` i `buildMcpServerInstance()` (ponad 130 narzędzi w 26 grupach, zasoby `agentenv://...`, prompty MCP oraz strażnik polityk).
- `src/App.tsx`, `src/components/*`, `src/views/*` — 23 sekcje operacyjne (m.in. `DojoRunsView`, `TrainingSessionsView`, `InferenceProvidersView` z D3 Latency Monitor, `PerformanceHeatmapView`, `AgentCollaborationView`, `AgentTimelineDebuggerView`, `GraphMemoryView` z przełącznikiem `Timeline Mode`, `SecureSandboxesView`, `BatchRunnerView`, `ApprovalsPoliciesView` z Symulatorem What-If, `SkillsEvalsView`, `AgentHealthView`, `WorkspaceTasksView` z zakładką Auto-Snapshotów Ed25519).
- `tests/self-improvement.test.ts` — kompleksowe testy domenowe, bezpieczeństwa i E2E REST/MCP w izolowanym katalogu tymczasowym (`11a`–`11l-6`).

## 4. KLUCZOWE KONTRAKTY
- **Stany uruchomień (`RunStore`, `CollaborationStore`, `BatchStore`)**: jawne stany procesów (`queued`, `running`, `awaiting_approval`, `cancelling`, `succeeded`, `failed`, `cancelled`, `timed_out`) walidowane po stronie serwera.
- **Punkty Kontrolne Ewolucji Skilli (`TrainingSessionStore`)**: każdy `SkillEvolutionCheckpoint` przechowuje stan przed i po dostrojeniu (`beforeParams`, `afterParams`), wyliczone różnice parametrów (`computeParameterTweaks`), przyrost skuteczności (`successRateLiftPct`), redukcję tokenów (`tokenReductionPct`) oraz powiązany diff wersji `SKILL.md`.
- **Monitor Latencji Inferencji (`InferenceLatencyMonitorStore`)**: próbkuje czas odpowiedzi, TTFT (`ttftMs`) oraz przepustowość (`tokensPerSec`) przy każdym wywołaniu `/api/inference/complete`, `/api/inference/providers/:id/test` oraz `/api/inference/latency-monitor/probe`.
- **Auto-Snapshoty Ed25519 (`SnapshotStore`)**: wyzwalane automatycznie przy kamieniach milowych (`dojo_run_succeeded`, `eval_suite_passed`, `skill_evolved`, `collab_resolved`) oraz ręcznie; przywrócenie (`restoreSnapshot`) bezwzględnie weryfikuje podpis cyfrowy Ed25519 i skróty SHA-256 oraz zapisuje migawkę awaryjną `pre_restore_safety`.
- **Izolowane Sandboxy (`SandboxStore`)**: wywołania `program-args` używają `spawn(program, args, { shell: false })` z walidacją allowlisty binarek, blokadą `..` i narzędzi sieciowych w trybie `isolated` oraz wyczyszczonym środowiskiem (`SANDBOX_ISOLATED=1`, brak sekretów hosta); wywołania `js-vm` działają w czystym kontekście `vm.createContext` bez dostępu do `process`, `require`, `fs` ani sieci.
- **Normalizacja Pamięci (`MemoryStore` + widoki UI)**: `normalizeMemoryRecord` po stronie serwera oraz defensywne `Array.isArray(mem.tags) ? mem.tags.join(', ') : ''` we wszystkich widokach UI gwarantują odporność na niekanoniczne wpisy dyskowe.

## 5. DESIGN SYSTEM
- Domyślny tryb ciemny (`#0B0F17` tło, `#111827` powierzchnie z pojedynczym obramowaniem 1 px bez zagnieżdżonych kart) z przełącznikiem Light/Dark.
- Typografia: `Plus Jakarta Sans` / `Public Sans` / `JetBrains Mono` z wymuszonym `tabular-nums` dla wszystkich metryk, kosztów USD, czasów i skrótów kryptograficznych.

## 6. WERYFIKACJA
- `npm test` (`tsx tests/self-improvement.test.ts`) — pełny pakiet 11 grup testów jednostkowych i integracyjnych (`11a`–`11l-6`) zakończony sukcesem.
- Dogfooding MCP-AIO na samym sobie poprzez `/api/tools/invoke` (`memory_set`, `source_list`, `skill_create` v1→v2, `reflection_propose`, `graph_link`, `sandbox_vm_eval`, `snapshot_create`, `handover_save`) oraz zapis punktów kontrolnych w `.agent-env`.
- `npm run lint` (`tsc --noEmit`) oraz `npm run build` (`vite build`) — weryfikacja typów i bundla produkcyjnego.
- Sprawdzenie odpowiedzi HTTP serwera na porcie 3000 (`GET /api/health`).

## 7. OGRANICZENIA
- Uruchamianie rzeczywistych modeli AI w Poligonie, Współpracy Agentów i Refleksji wymaga skonfigurowania klucza wybranego dostawcy (np. `GEMINI_API_KEY` lub klucza w sekcji Dostawcy AI).
- Narzędzia `app_*` (Docker) oraz `browser_*` (Chromium CDP) raportują rzeczywistą dostępność binarek na hoście bez symulacji przy ich braku.

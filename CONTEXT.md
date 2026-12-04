# CONTEXT.md — MCP-AIO

## 1. CEL PRODUKTU
MCP-AIO to zunifikowane środowisko pracy, narzędzi i samodoskonalenia dla agentów AI łączące lokalny transport `stdio` MCP, zdalny transport `Streamable HTTP /mcp` oraz wbudowany wieloagentowy serwer wykonawczy z 20-sekcyjną Konsolą Operatora. Wszystkie ścieżki współdzielą ten sam atomowy magazyn dyskowy `.agent-env`.

## 2. STACK I ŚRODOWISKO
- **Frontend**: React 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`, `@custom-variant dark`), TypeScript, `lucide-react`.
- **Backend, Bazy i MCP**: Node.js (`>=22.6`, wbudowane `node:sqlite`), Express 4 (`server.ts`), `@modelcontextprotocol/server` v2.4.0 (`StdioServerTransport`, `WebStandardStreamableHTTPServerTransport`, `InMemoryTransport`), `@modelcontextprotocol/client` v2.4.0, `zod` v4.
- **Warstwa AI (`src/server/inference-router.ts` + `src/server/ai-engine.ts`)**: natywna obsługa Google Gemini (`@google/genai`), OpenAI-compatible (`/v1/chat/completions`, `/v1/models` — OpenAI, OpenRouter, Nous Hermes, UnoRouter, Mistral, Ollama) oraz Anthropic (`/v1/messages`), a także wektorów `gemini-embedding-2` z lokalnym fallbackiem cosinusowym.
- **Bezpieczeństwo**: hasło operatora hashowane `scrypt`, tokeny `aenv_*` jako skróty SHA-256 z zakresami (`scopes`), sesje przeglądarki wyłącznie w pamięci RAM JS, sekrety szyfrowane AES-256-GCM z globalnym filtrem redakcji (`sendRedactedJson`), bramki zgód wiązane kanonicznym skrótem `paramsHash` (SHA-256) + sesja + TTL, ochrona SSRF w mostkach i dostawcach AI.

## 3. MAPA ARCHITEKTURY
- `server.ts` — serwer Express na porcie 3000, uwierzytelnianie `/api/auth/*`, strumień SSE `/api/events`, brama `/mcp` oraz kompletne REST API.
- `src/server/ai-engine.ts` — `AgentRunnerManager`, maszyna stanów uruchomień Dojo, pętla tool-calling z Bramką Zgód, deterministyczna ewaluacja asercji i generator refleksji.
- `src/server/batch-runner.ts` — `BatchRunnerManager`, walidacja DAG (algorytm Kahna), równoległe wykonywanie fal i przekazywanie kontekstu `{{task.<key>.output}}`.
- `src/server/collab-runner.ts` — `CollaborationRunnerManager` + `agent-env-mcp-server/src/store/collaborations.ts`, współdzielona sesja MCP dwóch agentów (`Alpha` i `Beta`) z wymianą narzędzi, obsługą Bramki Zgód, wskazówkami operatora na żywo i zapisem wspólnej syntezy.
- `src/server/timeline-debugger.ts` — rekonstrukcja poklatkowej osi czasu sesji (`TimelineFrame[]`) z odtwarzaniem stanu pamięci roboczej (`memorySnapshot`) w każdym kroku.
- `agent-env-mcp-server/src/lib/profiler.ts` — `analyzeAgentExecutionPatterns` (wykrywanie duplikatów, pętli ponowień i sekwencji narzędzi + refaktoryzacja do `SKILL.md`) oraz `estimateTaskCost` (trójwariantowa prognoza tokenów i kosztów USD przed uruchomieniem).
- `agent-env-mcp-server/src/lib/skill-vectors.ts` + `src/server/skill-semantic.ts` — indeks wektorowy i wyszukiwanie semantyczne skilli po intencji.
- `agent-env-mcp-server/src/runtime.ts` — wspólna fabryka `createUnifiedStores()` i `buildMcpServerInstance()` (ponad 120 narzędzi w 26 grupach, zasoby `agentenv://...`, prompty MCP oraz strażnik polityk).
- `src/App.tsx`, `src/components/*`, `src/views/*` — 20 sekcji operacyjnych (m.in. `DojoRunsView`, `AgentCollaborationView`, `AgentTimelineDebuggerView`, `BatchRunnerView`, `ApprovalsPoliciesView` z Symulatorem What-If, `SkillsEvalsView`, `AgentHealthView`, `WorkflowsRagView`, `SqliteDatabaseView`, `GitControlView`, `AutomationsBrowserView`, `CloudflarePagesView`).
- `tests/self-improvement.test.ts` — kompleksowe testy domenowe, bezpieczeństwa i E2E REST/MCP w izolowanym katalogu tymczasowym.

## 4. KLUCZOWE KONTRAKTY
- **Stany uruchomień (`RunStore`, `CollaborationStore`, `BatchStore`)**: jawne stany procesów (`queued`, `running`, `awaiting_approval`, `cancelling`, `succeeded`, `failed`, `cancelled`, `timed_out`) walidowane po stronie serwera.
- **Bramka Zgód i Symulacja What-If (`PolicyStore`)**: `evaluateRulesPure` i `simulateWhatIf` umożliwiają testowanie hipotetycznych reguł na scenariuszach i historycznych śladach MCP bez modyfikacji aktywnego `policies.json`.
- **Wersjonowanie skilli (`SkillStore`)**: niezmienne migawki `v1..vN`, diff LCS oraz audytowalny rollback.
- **Refleksja (`ReflectionStore`)**: rozdzielenie dowodów (`evidence`), obserwacji i hipotezy; brak dowodów wymusza `observation_only`.

## 5. DESIGN SYSTEM
- Domyślny tryb ciemny (`#0B0F17` tło, `#111827` powierzchnie z pojedynczym obramowaniem 1 px bez zagnieżdżonych kart) z przełącznikiem Light/Dark.
- Typografia: `Plus Jakarta Sans` / `Public Sans` / `JetBrains Mono` z wymuszonym `tabular-nums` dla wszystkich metryk, kosztów USD, czasów i skrótów kryptograficznych.

## 6. WERYFIKACJA
- `npm test` (`tsx tests/self-improvement.test.ts`) — pełny pakiet 11 grup testów jednostkowych i integracyjnych (w tym `11a`–`11k`).
- `npm run lint` (`tsc --noEmit`) oraz `npm run build` (`vite build`) — weryfikacja typów i bundla produkcyjnego.
- Sprawdzenie odpowiedzi HTTP serwera na porcie 3000 (`GET /api/health`).

## 7. OGRANICZENIA
- Uruchamianie rzeczywistych modeli AI w Poligonie, Współpracy Agentów i Refleksji wymaga skonfigurowania klucza wybranego dostawcy (np. `GEMINI_API_KEY` lub klucza w sekcji Dostawcy AI).
- Narzędzia `app_*` (Docker) oraz `browser_*` (Chromium CDP) raportują rzeczywistą dostępność binarek na hoście bez symulacji przy ich braku.

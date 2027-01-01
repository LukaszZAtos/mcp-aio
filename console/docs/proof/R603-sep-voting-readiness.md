# R603 — gotowość na głosowania SEP-3676 i SEP-2598 (2027-01-06)

Najnowszy funkcjonalny commit: `75bf4bb68fafd066a02d9f949e6d5f5bf96b0814` (`75bf4bb`, „fix(R603): localize readiness report to English and refresh hero screenshots”); commit proofa: `5974f1ca91f6ab6b4cb01c4519ecdf3a1b95863a` (`5974f1c`, dodanie zrzutu do proofa). Pierwszy commit R603 `65f9df96d979510b5dcffa7aa6eb7c3d8aa46477` i pierwszy run CI `53112471910` zakończyły się failure (brak zrzutu w repo, polskie teksty w EN na quality 375px, nieodświeżone hero); poprawka `75bf4bb` usunęła te błędy.

CI: run `53115676474` — **success** (34/34 jobów, w tym wszystkie 4 shardy Console widths i Documentation claims; commit `5974f1c`).
CI: run `53114687974` — failure na commicie `75bf4bb` (tylko link do zrzutu w proofie; poprawione w `5974f1c`).
CI: run `53112471910` — failure na commicie `65f9df96` (pierwszy przebieg R603; poprawione w `75bf4bb`).
Deploy produkcyjny: **succeeded** — operation `24ee44af-bdc0-4d81-aad0-4ae4d19f5c7d`, requestId `r603-sep-voting-readiness-20270101-02`, opublikowany na `https://mcp-aio.freebuff.site` (`published: true`, deployed_at `2027-01-01T09:04:26.596Z`).
Live build id: `35d4b19806eecc84` (zgodny z main `5974f1ca91f6ab6b4cb01c4519ecdf3a1b95863a`, asset `/assets/index-ijPWz5Xe.js`; `scripts/check-site-build.mjs --wait-for-live` PASS).
Live check: `EXPECTED_BUILD_ID=35d4b19806eecc84 node scripts/live-content-check.mjs` — **ALL CHECKS PASSED** dla en/pl/de/es/fr/uk; 6 stron (`/`, `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/`) HTTP 200.

## Źródła (specyfikacja MCP, repozytorium, głosowania; sprawdzone 2027-01-01)

- SEP-3676 — Unified Typed Tool Results: <https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3676>, treść SEP: <https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/3d5e427fa42166ac06955727c84b488f7039a589/seps/3676-unified-typed-tool-results.md>, głosowanie: <https://voting.modelcontextprotocol.io/p/seps/3676>.
- SEP-2598 — Pluggable Transports: <https://github.com/modelcontextprotocol/modelcontextprotocol/pull/2598>, treść SEP: <https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/cbe405b338b67b1375ee132c80cde12add5f1ec1/seps/2598-pluggable-transports.md>, głosowanie: <https://voting.modelcontextprotocol.io/p/seps/2598>.
- Agenda głosowań: <https://voting.modelcontextprotocol.io/p/agenda>; status wydania 2027-03-30: <https://voting.modelcontextprotocol.io/p/releases/2027-03-30>; watchlista: `console/docs/spec-2027-03-30.md`, plan: `docs/architecture/SPEC-2027-03-30-READINESS.md`.
- Oba SEP-y są w stanie **In review** (draft, PR otwarte, głosowanie 2027-01-06) i nie są na liście targeted wydania 2027-03-30. Nie zmieniono wire, narzędzi ani schematów przed Final.

## Tabela wymagań (stan u nas: jest / częściowo / brak)

| Wymaganie (SEP) | Źródło | Stan u nas | Plik | Test |
| --- | --- | --- | --- | --- |
| **SEP-3676 / 1.** Każde narzędzie w `tools/list` deklaruje `outputSchema` (JSON Schema 2020-12, root dowolny JSON; `{}` dla dynamicznych, `{"type":"null"}` dla side-effect-only). | PR #3676 + treść SEP §Adopting revision | **Częściowo** — 206/400 narzędzi ma `outputSchema` (206 legacy, 0 external `$ref`, 0 non-object roots), 194 bez; brak zmian na wire przed Final. | `console/agent-env-mcp-server/src/lib/output-schemas.ts`, `console/agent-env-mcp-server/src/runtime.ts`, `console/agent-env-mcp-server/src/lib/sep-voting-readiness.ts` | `console/tests/sep-voting-readiness.test.ts` (realny katalog `tools/list`) |
| **SEP-3676 / 2.** Sukces zwraca `result` i `resultSchema` zamiast `content` i `structuredContent`; wynik spełnia oba schematy. | PR #3676 + treść SEP | **Brak** — realny `okJson` zwraca `content` + `structuredContent`; `result=false`, `resultSchema=false`. Wymaga Final spec i decyzji właściciela o nowym kształcie po negocjowanej wersji protokołu. | `console/agent-env-mcp-server/src/lib/result.ts` | `console/tests/sep-voting-readiness.test.ts` (probe `okJson`/`failCode`) |
| **SEP-3676 / 3.** Schematy wyników samowystarczalne (walidacja offline, bez zewnętrznych `$ref`) i walidacja wyniku po stronie serwera. | PR #3676 + treść SEP | **Częściowo** — 206 schematów, 0 external `$ref`, 0 non-object roots; walidacja tylko dla 206/400 z zadeklarowanym `outputSchema`. Zależy od Final spec. | `console/agent-env-mcp-server/src/lib/result.ts`, `console/agent-env-mcp-server/src/runtime.ts` | `console/tests/sep-voting-readiness.test.ts` |
| **SEP-3676 / 4.** Błąd wykonania: `isError:true`, `result` jako string i `resultSchema {"type":"string"}`; brak `structuredContent`. | PR #3676 + treść SEP | **Częściowo** — realny `failCode` ma `isError:true` i tekst `content`, bez `structuredContent`, ale bez `result`/`resultSchema`. Przełączenie tylko z adopting revision (Final spec). | `console/agent-env-mcp-server/src/lib/result.ts` | `console/tests/sep-voting-readiness.test.ts` |
| **SEP-3676 / 5.** Nieznane narzędzie zwraca błąd JSON-RPC `-32602` (Invalid params), nie `-32601`. | PR #3676 | **Jest** — `runtime.ts` instaluje `setToolRequestHandlers` przed rejestracją narzędzi (R309); SDK zwraca `-32602 Tool <name> not found` na każdej ścieżce. | `console/agent-env-mcp-server/src/runtime.ts` | `console/tests/sep-voting-readiness.test.ts` + `console/tests/transport-conformance.test.ts` (R309) |
| **SEP-3676 / 6.** `annotations.audience` w wynikach i schematach narzędzi jest zabronione. | PR #3676 + treść SEP | **Jest** — w katalogu 400 narzędzi: 0 `outputSchema` z kluczem `audience`, 0 narzędzi z `annotations.audience`. | `console/agent-env-mcp-server/src/lib/output-schemas.ts`, `console/agent-env-mcp-server/src/runtime.ts` | `console/tests/sep-voting-readiness.test.ts` (skan katalogu) |
| **SEP-3676 / 7.** Klient waliduje oba schematy offline, w tym 5 wbudowanych URN `urn:mcp:*` i rozwiązywanie `$ref` bez sieci. | PR #3676 + treść SEP | **Brak (nie dotyczy)** — nie wydajemy klienta ani SDK MCP; hostową walidację wykonuje SDK klienta. Nasze schematy mają 0 external `$ref`. | brak (nie utrzymujemy klienta MCP) | `console/tests/sep-voting-readiness.test.ts` (punkt oznaczony `applicable:false`) |
| **SEP-3676 / 8.** Przełączenie łamie kompatybilność tylko po wyborze nowej wersji protokołu (adopting revision); starzy klienci zachowują `content`/`structuredContent`. | PR #3676 + treść SEP | **Brak** — brak przełącznika `result`/`resultSchema`; 2026-07-28 i legacy 2025-11-25 używają `content` + `structuredContent`. Wymaga Final spec. | `console/agent-env-mcp-server/src/runtime.ts`, `console/server-core.ts` | `console/tests/sep-voting-readiness.test.ts` |
| **SEP-2598 / 1.** Standardowe transporty `stdio` i Streamable HTTP działają bez zmian; klienci/serwery ich używające nie mają nowych wymagań. | PR #2598 + treść SEP | **Jest** — wysyłane transporty: `stdio` (`StdioServerTransport` w `index.ts`) i `streamable-http` (`/mcp`); 0 custom transportów; brak nowych pól/metod na wire. | `console/agent-env-mcp-server/src/index.ts`, `console/server-core.ts`, `console/agent-env-mcp-server/src/lib/sep-voting-readiness.ts` | `console/tests/sep-voting-readiness.test.ts` + `console/tests/transport-conformance.test.ts` |
| **SEP-2598 / 2.** Serwer z tylko standardowymi transportami nie ma obowiązku custom transportu ani nowego wire conformance. | PR #2598 + treść SEP | **Jest** — 0 custom transportów; nie wydajemy SDK, więc wymagania Tier 1 SDK nas nie dotyczą. | `console/agent-env-mcp-server/src/index.ts`, `console/server-core.ts` | `console/tests/sep-voting-readiness.test.ts` |
| **SEP-2598 / 3.** Serwery publiczne SHOULD nadal wystawiać Streamable HTTP. | PR #2598 + treść SEP | **Jest** — hostowany endpoint MCP działa pod `/mcp` (Streamable HTTP), sprawdzany w live check i suicie transportowej. | `console/server-core.ts`, `console/docs/transport-conformance.md` | `console/tests/sep-voting-readiness.test.ts` + `console/tests/transport-conformance.test.ts` |
| **SEP-2598 / 4.** Custom transport MAY używać dowolnego wire, ale MUST być transport-only, MUST bezstratnie przenosić 4 typy Data Model SEP-3498; SHOULD dokumentować mapowanie. | PR #2598 + treść SEP | **Brak (nie dotyczy)** — brak custom transportu, brak mapowania wire i dokumentacji mapowania. Zależne od SEP-3498. | brak (brak custom transportu) | `console/tests/sep-voting-readiness.test.ts` (`applicable:false`) |
| **SEP-2598 / 5.** Tier 1 SDK MUST mieć publiczny interfejs transportu klient+serwer na exchange-scoped Data Model (nie raw JSON-RPC), współbieżność, anulowanie, zaufany kontekst peera odizolowany od `metadata.meta`, dokumentację i osobne pakiety. | PR #2598 + treść SEP | **Brak (nie dotyczy)** — nie utrzymujemy SDK MCP; w repo jest tylko serwer i konsola. | brak (nie wydajemy SDK) | `console/tests/sep-voting-readiness.test.ts` (`applicable:false`) |
| **SEP-2598 / 6.** Brak nowego wire conformance dla custom transportów; stable Tier 1 >=1.0.0 ma grandfathering do następnego majora; przed Accepted wymagany jest prototyp Tier 1 SDK. | PR #2598 + treść SEP | **Brak (nie dotyczy)** — nie wydajemy SDK ani custom transportu; brak nowych scenariuszy conformance. | brak (nie wydajemy SDK) | `console/tests/sep-voting-readiness.test.ts` (`applicable:false`) |

## Ocena gotowości liczona z realnych danych

- **Katalog `tools/list`** (runtime-tool-catalog): **400 narzędzi, 206 z `outputSchema`, 194 bez**, 206/400 z pokryciem legacy, rooty `object=206`, 0 `audience`, 0 external `$ref`.
- **SEP-3676**: **50% — częściowo gotowe** (7 wymagań applicable: 2 jest, 3 częściowo, 2 brak; 1 nie dotyczy).
- **SEP-2598**: **100% — gotowe** (3 wymagania applicable: 3 jest, 0 brak; 3 nie dotyczą — SDK/SEP-3498).
- **Razem**: **65% — częściowo gotowe** (10 applicable: 5 jest, 3 częściowo, 2 brak; 4 nie dotyczą).
- API: `GET /api/sep/readiness` (scope `traces:read`), źródło: `console/src/server/routes/r603-routes.ts`, `console/agent-env-mcp-server/src/lib/sep-voting-readiness.ts`.
- Konsola: jedna sekcja „Gotowość na głosowania SEP (3676, 2598)” w widoku Jakość (`console/src/components/SepVotingReadinessPanel.tsx`, montowana w `console/src/views/QualityView.tsx`), dane wyłącznie z API i realnego katalogu; brak wartości zmysłonych.

![Sekcja gotowości SEP w konsoli (lokalny serwer produkcyjny, realne dane API; polski interfejs, techniczny raport po angielsku)](R603-sep-voting-readiness-console.png)

## Co wdrożono

- Moduł `sep-voting-readiness.ts`: inwentarz z realnego katalogu (`inventoryFromCatalog`), probe realnych `okJson`/`failCode`, ocena wymagań i wyniki procentowe; brak zmian wire.
- Endpoint `GET /api/sep/readiness` z autoryzacją `traces:read` i obsługą błędu 500.
- Panel w Quality view (PL/EN/DE/ES/FR/UK chrome; techniczny raport po angielsku) i klucze i18n (9216 łącznie w każdym języku).
- Test `console/tests/sep-voting-readiness.test.ts` (realny katalog, probe wyników, wszystkie 13 punktów, wyniki, routing, panel, źródła) dopisany do planu testów.
- Watchlista `console/docs/spec-2027-03-30.md` i plan `docs/architecture/SPEC-2027-03-30-READINESS.md` zaktualizowane; licznik kluczy w serwisie zaktualizowany do 9216.

## Otwarte / wymaga decyzji lub Final spec

1. **SEP-3676 — `outputSchema` dla 194 narzędzi**: zmiana `tools/list` jest breaking; nie dodajemy schematów na wire przed Final.
2. **SEP-3676 — `result`/`resultSchema`**, błąd jako `result` string, przełącznik po negocjowanej wersji protokołu: wymaga Final spec i decyzji właściciela; stary `content`/`structuredContent` zostaje.
3. **SEP-3676 — walidacja klienta i 5 URN `urn:mcp:*`**: nie dotyczy, dopóki nie wydajemy klienta/SDK MCP.
4. **SEP-2598 — custom transport, mapowanie Data Model SEP-3498, Tier 1 SDK**: nie dotyczy bez custom transportu/SDK; wraca tylko po decyzji o custom transporcie lub SDK.
5. **Głosowanie 2027-01-06**: wyniki głosowań i ewentualna adopting revision do sprawdzenia po głosowaniu; kolejny przegląd watchlisty 2027-01-08.

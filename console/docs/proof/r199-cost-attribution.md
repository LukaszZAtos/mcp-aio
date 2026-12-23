# R199 — raport kosztów per token na fundamencie L2 (pierwszy krok F1 rundy 21)

Data: 2026-12-18. Punkt wyjścia: `d798131d` (R195, zawiera R194) na `main`.
Zakres: pierwszy krok F1 z `console/docs/research/round21-2026-12.md` — raport
kosztów per token, bez twardych budżetów. Wersja 0.1.72, 382 narzędzia / 52
grupy / 88 suit bez zmian; bez nowej zależności, nowego narzędzia MCP, zmian
profili, rankingu ani progów.

## Co dodałem

### Magazyn i raport (`console/agent-env-mcp-server/src/store/traces.ts`)

- `TokenSavingsReport` ma teraz `byToken` i `byTokenScope`:
  - `byToken` to lista wierszy `key` (id tokenu albo `unattributed`), `tokenId`
    (`null` dla `unattributed`), `unattributed`, `calls`, `tokens`,
    `resultTokens`, `sessions`, `sharePct`, posortowana po tokenach malejąco.
  - `byTokenScope` to `all` dla widoku operatora/admina albo `own` dla widoku
    tokenu.
- `tokenSavingsReport` przyjmuje opcjonalny `tokenId` (id tokenu albo
  `unattributed`); filtr zawęża cały raport, także `byToken`. Wejście jest
  najpierw filtrowane przez `canAccessOwner` z R194, więc zwykły token nie
  zobaczy cudzych ani starych zdarzeń bez `tokenId`; dla operatora/admina
  zdarzenia bez `tokenId` trafiają do grupy `unattributed`.
- Bez zmian w `TraceEvent` i `RunStore`: używam istniejącego `tokenId` z R194.

### MCP (`console/agent-env-mcp-server/src/tools/telemetry.ts`)

- `token_savings_report` ma opcjonalny parametr `tokenId` (opisany jako filtr
  operatora/admina) i przekazuje `access` wyliczone z kontekstu wywołania tak
  samo jak narzędzia artefaktów: admin/operator (`artifactOperator`) widzi
  wszystko, token z `ownerId` widzi tylko swoje wpisy, a wywołanie
  stdio/bez tożsamości zachowuje widok operatora (zgodność istniejących
  testów). Opis narzędzia mówi o `byToken`, `byTokenScope` i filtrze; liczba
  narzędzi i grupy bez zmian. Opcjonalny parametr zmienia schemat istniejącego
  narzędzia, więc odświeżono `console/docs/proof-agent-ux/tools-snapshot.json`
  (`npx tsx scripts/agent-ux-snapshot.mts --write`): zmieniają się tylko hashe
  profili `ops` i `full` (nadal 223 i 382 narzędzia; składy profili bez zmian).

### REST (`console/server.ts`)

- `GET /api/costs` przekazuje `?tokenId=` do raportu tylko w widoku admina
  (`access.operator`); zwykły token zawsze dostaje swoje sumy i nie może
  filtrem odczytać cudzego tokenu. W widoku admina wiersze `byToken` dostają
  `label` z `TokenStore` (gdy token istnieje; w przeciwnym razie tylko
  `tokenId`). Trasa zostaje trasą per właściciel z R194 (nie zamknięta do
  admina dla zwykłego tokenu).

### Konsola (`console/src/views/CostsView.tsx` i 6 lokalizacji)

- Nowa sekcja „Koszt per token” renderowana tylko dla admina
  (`report.byTokenScope === 'all'`): tabela z etykietą tokenu (`label`, gdy
  dostępny, inaczej skrócone id), wywołaniami, tokenami, kosztem wyniku,
  sesjami i udziałem; wiersz `unattributed` ma osobną etykietę, a pusty
  `byToken` pokazuje stan pusty. Widok non-admina jest bez zmian.
- Nowe teksty `costs.section.tokens`, `costs.tokens.hint`, `costs.tokens.label`,
  `costs.tokens.sessions`, `costs.tokens.unattributed`, `costs.tokens.empty`
  są w `pl.ts`, `en.ts`, `de.ts`, `es.ts`, `fr.ts` i `uk.ts`.

### Testy

`console/tests/large-results.test.ts` dodaje zdarzenia kosztowe dla tokenu A,
tokenu B i stare zdarzenie legacy bez `tokenId` oraz sprawdza:
- admin na `/api/costs` widzi `byTokenScope: 'all'`, wiersze A i B z etykietami
  z token store oraz `unattributed` (`tokenId: null`, `unattributed: true`);
- token A i token B widzą tylko swój jeden wiersz (`scope: 'own'`), bez cudzego
  tokenu i bez `unattributed`;
- admin filtruje `?tokenId=<A>` i `?tokenId=unattributed`, a zwykły token z
  filtrem cudzego tokenu nadal widzi tylko swoje;
- `token_savings_report` (MCP) ma to samo ograniczenie dla tokenu A i dla
  admina (oba tokeny + `unattributed`, filtr `tokenId: 'unattributed'`).

## Testy i bramki lokalne

Stan na 2026-12-18:

- `npx tsx tests/large-results.test.ts` — exit 0 (`large-results.test.ts: ok`).
- `npx tsx tests/token-budget.test.ts` — exit 0.
- `npx tsx tests/console-views.test.ts` — exit 0.
- `npm run lint` (console) — exit 0 (`tsc --noEmit`).
- `npm run build` (console) — exit 0.
- `npm run i18n:gate` (console) — exit 0.
- `npx tsx scripts/agent-ux-snapshot.mts` (console) — exit 0 po odświeżeniu snapshotu (`ops`, `full`).
- `npm run security:scan` (console) — exit 0 (`high=0`), raport odświeżony.
- Pełne `npm test` w `console/` (88 suit) — exit 0.
- `npm test` w `agent-env-mcp-server/` — exit 0 (build, `test:gate`,
  `verify:registry`, `verify:docs`, smoke; 557 passed, 0 failed).
- `npm run check:facts` w katalogu głównym repo — exit 0 (0.1.72, 381
  narzędzi, 53 grupy, 88 suit, 7 profili).
- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0.

## Uwagi

- To pierwszy krok F1: raport kosztów per token. Twarde budżety per token
  zostają na później; F1 w `console/docs/research/round21-2026-12.md` nie jest
  jeszcze zamknięte.

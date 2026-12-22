# R158 — notyfikacja zakończenia elicitation URL mode (L8)

Data: 2026-12-18. Zakres: luka L8 z `console/docs/research/round16-2026-12.md`
(`notifications/elicitation/complete` po URL mode). Wersja 0.1.72, 382 narzędzia
w 52 grupach, bez nowej zależności, bez zmian rankingu, `tools/list` i
`eval:agent-ux`.

## Co zmieniono

- `console/agent-env-mcp-server/src/irreversible/mrtr.ts`:
  `MrtrStatePayload.eid` (opcjonalny identyfikator URL elicitation),
  `ELICITATION_COMPLETE_METHOD`, `installElicitationCompleteNotify(server)` i
  `urlElicitationSender(ctx)`. SDK 2.5.0 nie ma tego metody w tabeli ery
  2026-07-28, więc patch każdej instancji `Server` przepuszcza wyłącznie ten
  jeden method do `ctx.mcpReq.notify` (powiązanego z bieżącym transportem i
  `relatedRequestId`); pozostałe notyfikacje idą zwykłą ścieżką SDK.
- `console/agent-env-mcp-server/src/lib/elicitation.ts`:
  `urlElicitation` dodaje `elicitationId` do URL-mode `elicitation/create`
  (`urlElicitationIdFor`, domyślnie skrót SHA-256 `requestState`, max 128
  znaków). Bounded tracker (256 wpisów, TTL `mrtrStateTtlSeconds`) rejestruje
  wysłane URL elicitation i wysyła `notifications/elicitation/complete` z
  samym `{ elicitationId }` najwyżej raz: przy `accept`,
  `decline`/`cancel` oraz przy timeoucie (timer `.unref()`); odpowiedź klienta
  anuluje timer, a tombstone blokuje drugi wysyłkę także po TTL stanu.
  `completeUrlElicitationOnRetry` czyta odpowiedź z `inputResponses.payment` i
  `eid` z podpisanego `requestState`; klient bez
  `capabilities.elicitation.url` nie jest śledzony i nie dostaje powiadomienia.
  `validateElicitationUrl`, allowlist i `autoPay: false` bez zmian.
- `console/agent-env-mcp-server/src/paid/guard.ts`: URL challenge mintuje
  `elicitationId` i `eid` w `requestState`, buduje `urlElicitation` z tym samym
  id i rejestruje timeout z `sender` bieżącego requestu; fallback
  `PAYMENT_REQUIRED` dla form/Hermes/legacy i niebezpiecznych URL bez zmian.
- `console/agent-env-mcp-server/src/runtime.ts`: patch `Server` przy budowie
  instancji, `completeUrlElicitationOnRetry` na początku guarded handlera
  (przed politykami i preflightem płatnym), przekazanie `sender` do
  `completePaidCall`. Błąd powiadomienia nie zmienia wyniku narzędzia.
- Testy w istniejących suitach: `console/tests/mcp-apps.test.ts` (timeout,
  accept/decline/cancel, dedupe, brak wycieku URL/state, brak wsparcia URL) i
  `console/tests/execution-security.test.ts` (HTTP: `elicitationId` w
  `input_required`, powiadomienie przy accept i decline z tym samym id,
  ponowny retry bez drugiego powiadomienia, brak powiadomienia i id w
  fallbacku form-only/no-elicitation). Bez nowej suity (88).
- Docs: `console/docs/paid-tools.md`, `console/docs/operator-runbook.md`
  sekcja 49, `console/CHANGELOG.md` pod 0.1.72.

## Bramki lokalne

Stan na 2026-12-18 (Node 24.22.1, katalog `console/`):

- `npm run lint` (`tsc --noEmit`) — exit 0.
- `npm run i18n:gate` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`; pierwszy przebieg
  trafił na chwilowy brak katalogu `/tmp/mcp-aio-tool-catalog-*/traces`,
  ponowny przebieg czysty zapisał `dist-server/`).
- `npx tsx tests/mcp-apps.test.ts` — exit 0 (`ALL MCP APPS TESTS PASSED`).
- `npx tsx tests/execution-security.test.ts` — exit 0
  (`PASS R150 paid URL elicitation...`, `ALL EXECUTION SECURITY TESTS PASSED`).
- `npm run verify:docs` (z `agent-env-mcp-server/`) — exit 0 (29 plików,
  170 linków, 88 narzędzi, 382 narzędzia w 52 grupach).
- `npm run check:facts` — exit 0.
- `npm run security:scan` — exit 0 (`high=0 medium=74 files=282 packages=394`);
  odświeżony `console/docs/proof-security/dependency-scan.md` jest w commicie.

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez `npm publish`, tagu i force push.

## CI

Commit `3e8224ba` na `main`: 23/23 checków zielonych, 0 błędów (w tym
`Server startup and memory gate`, `Dependency and surface scan`, `Console widths`,
`Node 20/22/24`, `Real Docker` i `Real Chromium`).

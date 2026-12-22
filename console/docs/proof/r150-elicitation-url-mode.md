# R150 — Elicitation URL mode dla płatnych wyzwań i wrażliwych linków (luka L4)

Data: 2026-12-17. Wersja produktu bez zmian: 0.1.72, 382 narzędzia w 52 grupach,
88 suit testowych (bez nowej suity). Bez zmian `server.json`, rejestru,
`nightly`, strony i `tools/list`; bez publikacji, tagu i force push.

## Co zmieniono

- `console/agent-env-mcp-server/src/irreversible/mrtr.ts`:
  `clientSupportsElicitationMode(ctx, 'form' | 'url')`. Pusty obiekt
  `capabilities.elicitation` oznacza tylko form, `{ form: {}, url: {} }` oba
  tryby, a `{ url: {} }` tylko URL. `clientSupportsElicitation` zostaje jako
  wrapper na form dla kompatybilności i jest używany spójnie z nową funkcją.
  Form mode nadal obsługuje wyłącznie brakujący parametr odczytu i nie prosi o
  hasła, klucze ani tokeny.
- `console/agent-env-mcp-server/src/lib/elicitation.ts`:
  `validateElicitationUrl` i `urlElicitation({ message, url, requestState })`
  budują `inputRequired` z `mode: "url"`. Walidacja przyjmuje tylko `https:`,
  odrzuca `user:pass@`, tokeny/klucze/hasła/sekretne wzorce w query i
  fragmencie oraz host spoza allowlisty; powody błędów to `invalid_url`,
  `not_https`, `credentials`, `sensitive_data`, `host_not_allowed`, a komunikat
  błędu nigdy nie zawiera pełnego URL-a. Serwer nie pobiera URL-a. Allowlista:
  `AGENT_ENV_ELICITATION_URL_ALLOWED_HOSTS` (pusta domyślnie = każde HTTPS).
- `console/agent-env-mcp-server/src/config.ts`: nowe pole
  `elicitationUrlAllowedHosts` i parser listy hostów (lower-case, comma).
- `console/agent-env-mcp-server/src/paid/guard.ts`: wyciąganie URL-a wyzwania
  z pól `url`, `checkoutUrl`/`checkout_url`, `paymentUrl`/`payment_url`,
  `authorizationUrl`/`authorization_url`, approval/verification URI (także z
  JSON-a w string `body` odpowiedzi `http_request`). Gdy klient ma URL mode i
  URL jest bezpieczny, wynikiem jest `input_required` z jednym
  `elicitation/create` w URL mode, podpisanym `requestState` i dotychczasowym
  payloadem `PAYMENT_REQUIRED` w `structuredContent` (`autoPay: false`,
  `paid: false`, `budgetCharged: false`). Klient bez URL mode (form-only, brak
  elicitation np. Hermes, legacy) dostaje `PAYMENT_REQUIRED` z tekstowym
  `next_step`. Niebezpieczny URL daje fallback z powodem i bez ujawniania
  URL-a. Ponowny call po powrocie użytkownika przechodzi normalny preflight i
  wymaga świeżej zgody; nic nie płaci automatycznie.
- `console/agent-env-mcp-server/src/runtime.ts`: przekazuje kontekst elicitation
  (`ctx`, `home`, `profileId`, `tokenId`, argumenty, allowlista) do
  `completePaidCall`.
- `console/agent-env-mcp-server/src/tools/gateway.ts`: `tool_dispatch`
  przekazuje `structuredContent` i `_meta` przy `input_required`.
- Dokumentacja: `console/docs/paid-tools.md` (sekcja URL mode + tabela env),
  `console/docs/operator-runbook.md` (sekcja 49), `console/README.md` (akapit
  R116 + tabela env), `console/CHANGELOG.md` (wpis R150 pod 0.1.72).

## Testy

Rozszerzono istniejące suity, bez nowej suity (88):

- `console/tests/mcp-apps.test.ts`:
  `{ url: {} }` daje `input_required` z `mode: "url"` i HTTPS bez form mode;
  `{ form: {} }` i `{ form: {}, url: {} }` dają form mode; walidacja odrzuca
  HTTP, `user:pass@`, token w query, token we fragmencie i host spoza
  allowlisty; kształt `urlElicitation` zachowuje `structuredContent` i `_meta`,
  a błąd nie zawiera `user:pass`.
- `console/tests/execution-security.test.ts`: pełny runtime z lokalnym mockiem
  402 i `http_request`: klient z URL mode dostaje `input_required` z
  `mode: "url"`, HTTPS, `requestState`, `structuredContent` z `autoPay: false`
  i `_meta`; retry z `inputResponses.payment` i `requestState` daje
  `PAID_CONSENT_REQUIRED` bez nowego requestu (brak automatycznej płatności);
  form-only i brak elicitation dają `PAYMENT_REQUIRED` z `next_step`;
  niebezpieczne URL-e (HTTP, credentials, token w query, host spoza allowlisty)
  dają fallback bez wycieku; audyt, stany i trace nie zawierają sekretów ani
  URL-a wyzwania; allowlista `['pay.example']` jest respektowana.

## Bramki lokalne (po rebase na `origin/main` 3edecdc)

| Bramka | Wynik |
| --- | --- |
| `npx tsc --noEmit` (`npm run lint`) | OK |
| `npm run i18n:gate` | OK |
| `npm run build` | OK |
| `npm test` (pełny zestaw, 88 suit) | OK, exit 0 |
| `npm run security:scan` | OK: high=0, medium=74, files=281, packages=391; świeży `console/docs/proof-security/dependency-scan.md` |
| `npm run verify:docs` (w `agent-env-mcp-server/`) | OK, 0 problemów |
| `npm run verify:hosting -- --docs-only` | nie uruchomiono lokalnie (`agent-env-mcp-server/node_modules` nie jest zainstalowane); uruchamia CI |
| `node scripts/check-facts.mjs` (root) | OK: 0.1.72, 386 tools in 52 groups, 88 test suites, 7 client profiles |

Uwaga: po rebase na `552a5f1` pełny `npm test` zatrzymał się na
`console/tests/self-improvement.test.ts` (strażnik 75a oczekiwał
`lg:inline-flex`, a R147 świadomie zmienił skrót nagłówka na `xl:inline-flex`).
Assertion zaktualizowano do `xl:inline-flex` w osobnym commicie testowym; bez
zmian progów bramki pamięci/startu i bez zmian zachowania R147. Drugi bieg
pełnego `npm test` zatrzymał się na `console/tests/lazy-tools.test.ts`
(„gateway tools/list hash changed”): R147 zmienił opisy pięciu meta-narzędzi w
`tool-surface.ts`, a snapshot `console/docs/proof-agent-ux/tools-snapshot.json`
nie został odświeżony. Snapshot wygenerowano ponownie przez
`npx tsx scripts/agent-ux-snapshot.mts --write` (zmiana tylko opisów R147,
382 narzędzia i 52 grupy bez zmian, `tools/list` R150 nie zmienia); to również
osobny commit porządkowy. Pełny `npm test` uruchomiono ponownie po tej
poprawce.

CI: wynik zostanie dopisany po pushu i zakończeniu workflowów.

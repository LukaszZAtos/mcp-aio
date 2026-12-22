# R162 — URL-mode elicitation zgodne z MCP 2026-07-28 (L1)

Data: 2026-12-18. Zakres: luka L1 (P1) z
`console/docs/research/round17-2026-12.md`. Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, bez nowej zależności, bez zmian rankingu, `tools/list` i
`eval:agent-ux`.

## Co było niezgodne

R158 dodało do URL-mode `elicitation/create` pole `elicitationId` oraz
wysyłało `notifications/elicitation/complete` (accept/decline/cancel/timeout),
a żeby ominąć brak tej metody w tabeli ery 2026-07-28 w SDK 2.5.0,
patchowało prywatne `_notificationViaCodec` każdej instancji `Server`.
MCP 2026-07-28 usunęło **oba** elementy (changelog, minor 11: usunięte
`notifications/elicitation/complete` i pole `elicitationId` w żądaniu URL
mode). Klient 2026 dowiaduje się o wyniku z ponownego wywołania
(`input_required`, `requestState`), a nie z powiadomienia. Testy R158
utrwalały niezgodne zachowanie.

## Co zmieniono

- `console/agent-env-mcp-server/src/lib/elicitation.ts`: `urlElicitation`
  buduje `elicitation/create` tylko z `mode`, `message` i `url` — bez
  `elicitationId`; usunięto `UrlElicitationInput.elicitationId`,
  `urlElicitationIdFor`, tracker/tombstone, timeout timery,
  `registerUrlElicitation`, `completeUrlElicitation` i
  `completeUrlElicitationOnRetry`. Podpisany `requestState` nadal wiąże
  odpowiedź z wywołaniem. `validateElicitationUrl`, allowlist i
  `autoPay: false` bez zmian.
- `console/agent-env-mcp-server/src/irreversible/mrtr.ts`: usunięto
  `MrtrStatePayload.eid`, `ELICITATION_COMPLETE_METHOD`,
  `ElicitationCompleteSender`, `installElicitationCompleteNotify` (patch
  prywatnego `_notificationViaCodec`), `urlElicitationSender` i
  `newUrlElicitationId`. Prywatne API SDK nie jest już dotykane.
- `console/agent-env-mcp-server/src/paid/guard.ts`: URL challenge mintuje
  `requestState` bez `eid`, buduje `urlElicitation` bez `elicitationId` i nie
  rejestruje timeoutu ani `sender`. Fallback `PAYMENT_REQUIRED` dla
  form-only/no-elicitation/Hermes/legacy i niebezpiecznych URL bez zmian.
- `console/agent-env-mcp-server/src/runtime.ts`: usunięto hook
  `completeUrlElicitationOnRetry` z guarded handlera, `elicitationSender`
  i wywołanie `installElicitationCompleteNotify(server)`.
- Testy w istniejących suitach (88 bez nowej suity):
  `console/tests/mcp-apps.test.ts` — params URL elicitation to dokładnie
  `message`, `mode`, `url`, brak `elicitationId`, brak testów/importów
  powiadomienia; `console/tests/execution-security.test.ts` — HTTP
  `elicitation/create` bez `elicitationId`, strumień (żądanie, retry accept,
  retry decline) nie dostaje `notifications/elicitation/complete`,
  odpowiedź nadal wiąże podpisany `requestState`, retry akceptacji nadal
  wymaga świeżej zgody (`PAID_CONSENT_REQUIRED`, provider bez dodatkowego
  żądania), fallback form-only/no-elicitation bez zmian.
- Docs: `console/docs/paid-tools.md` (sekcja URL mode i testy),
  `console/docs/operator-runbook.md` sekcja 49, wpis w
  `console/CHANGELOG.md` pod 0.1.72.

## Dowody

- `rg` po `elicitationId|elicitation/complete|_notificationViaCodec|completeUrlElicitation|registerUrlElicitation|urlElicitationSender|newUrlElicitationId|ELICITATION_COMPLETE` w `console/agent-env-mcp-server/src` i `console/tests`: 0 trafień
  (poza historycznymi opisami w `console/docs/research/**` i wpisie
  CHANGELOG z R158).
- Testy 2026: `npx tsx tests/mcp-apps.test.ts` i
  `npx tsx tests/execution-security.test.ts` — exit 0 (wyniki bramek niżej).
- Retry z `inputResponses.payment` i ponowny call z `requestState` działają
  jak w R150/R158; fallback `PAYMENT_REQUIRED` bez zmian.

## Bramki lokalne

Stan na 2026-12-18 (katalog `console/`):

- `npm run lint` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`).
- `npm run i18n:gate` — exit 0.
- `npm test` — exit 0 (`TEST_EXIT:0`, wszystkie 88 suit, w tym
  `mcp-apps.test.ts` i `execution-security.test.ts`).
- `npm run verify:docs` (z `agent-env-mcp-server/`) — exit 0 (29 plików,
  170 linków, 382 narzędzia w 52 grupach, 88 suit).
- `npm run check:facts` — exit 0.
- `npm run security:scan` — exit 0 (`high=0 medium=74 files=285 packages=394`);
  `console/docs/proof-security/dependency-scan.md` odświeżony przez skan i w
  commicie.

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez `npm publish`, tagu i force push.

## CI

Commit `883f8ba` na `main`: `CI`, `Distribution`, `Lighthouse` i
`Site version` zielone. Bramka `Server startup and memory gate` (pierwsza
próba) failowała na progu `startup-gate coldStartMs=734.30 (limit 675)` przy
wszystkich pozostałych progach PASS (rss 134.25/218 MB, rss po 100 calls
185.55/270 MB, cold start 734.3/3000 ms); zmiana R162 usuwa kod i nie wpływa
na start serwera. Zgodnie z `gate-integrity` poprawka wymaga nowego commitu,
który uruchamia bramkę ponownie jako pierwszą próbę.

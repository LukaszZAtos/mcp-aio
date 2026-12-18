# R184 — Events: webhooki zgodne z draftem ChatGPT (luka L2 rundy 20)

Data: 2026-12-18. Zakres: `console/agent-env-mcp-server/src/lib/events-extension.ts`,
`console/agent-env-mcp-server/src/store/webhooks.ts`,
`console/tests/events-extension.test.ts`. Wersja 0.1.72, 382 narzędzia / 52 grupy /
88 suit bez zmian, bez nowej zależności.

## Co zmieniono

- `events/subscribe` ma dwa warianty. Legacy bez zmian:
  `{ name, url, arguments?, ttlMs?, verify? }` zwraca
  `{ resultType: "complete", subscription, secret }`. Draft:
  `{ name, arguments?, cursor?, ttlMs?, delivery: { mode: "webhook", url, secret } }`
  zwraca `{ resultType: "complete", id, refreshBefore, cursor, truncated }` i nie
  zwraca wygenerowanego sekretu.
- Walidacja `delivery.secret`: prefiks `whsec_`, standardowe base64, zdekodowana
  długość 24–64 B; błąd `-32602` bez sekretu w treści. Klucz HMAC nie jest
  zapisywany jawnie — w rekordzie zostaje tylko `secretDigest` (hex), a sekret
  nie pojawia się w logach, błędach ani `events/subscriptions`.
- ID draftu: `wsub_` + pierwsze 32 znaki hex SHA-256 z kanonicznego JSON
  `{ ownerId, name, arguments, url }`. Ta sama kolejność kluczy nie ma znaczenia;
  powtórne `subscribe`/refresh z tymi samymi parametrami daje to samo ID i
  aktualizuje jeden rekord (podmieniając klucz podpisu), a inny właściciel
  dostaje inne ID.
- Rekord subskrypcji: `protocol: "legacy" | "draft"`, `refreshBefore`
  (80% TTL) i `truncated`. Stare wpisy `webhooks.json` bez tych pól czytają się
  jako `legacy`, `refreshBefore = expiresAt`, `truncated = false`. Legacy
  odpowiedź i publiczny kształt poza nowymi polami bez zmian.
- Weryfikacja draftu: POST `{ type: "verification", challenge }` przez
  `validateWebhookTarget` i istniejący transport (SSRF, limity, bez redirectów),
  podpisany Standard Webhooks, z unikalnym `webhook-id` i
  `X-MCP-Subscription-Id`. Wymagane 2xx i echo `challenge` porównane w stałym
  czasie. Błąd, brak/złe echo lub timeout daje `-32015 CallbackEndpointError` z
  bezpiecznym `data.reason` (`challenge_failed` albo `timeout`), bez sekretu i
  challenge. Legacy `verify: true` (`webhook.verification`, `-32000`) bez zmian.
- Dostawa draftu: body `{ eventId, name, timestamp, data, cursor }`, nagłówki
  `X-MCP-Subscription-Id`, `webhook-id` równe `eventId`, `webhook-timestamp`,
  `webhook-signature` (Standard Webhooks, klucz klienta) i opcjonalny
  `webhook-attempt`. Legacy body i nagłówki bez zmian.
- `events/unsubscribe`: `{ id }` po staremu (właściciel/operator) oraz selektor
  draftu `{ name, arguments?, delivery: { mode: "webhook", url } }`, który liczy
  deterministyczne ID dla właściciela wywołującego, jest idempotentny
  (`removed: false` dla braku rekordu) i nie usuwa rekordu innego tokenu.

## Testy i pokrycie

`npx tsx tests/events-extension.test.ts` — exit 0
(`events-extension.test.ts: ok`). Nowa sekcja 9b sprawdza:

- odrzucenie złych sekretów (`-32602`, bez odbicia sekretu w błędzie);
- brak echa challenge i odpowiedź 500 → `-32015 CallbackEndpointError`,
  `data.reason = challenge_failed`, bez sekretu w błędzie;
- poprawny draft `subscribe`: płaski wynik, brak `secret`/`subscription`,
  weryfikacyjny POST z `type: "verification"`, podpisem, `webhook-id`
  `msg_verification_*` i `X-MCP-Subscription-Id`, sekret nieobecny w
  `webhooks.json`;
- `protocol: "draft"`, `refreshBefore` ≈ 80% TTL, `truncated: false`;
- ponowne `subscribe` z odwróconą kolejnością kluczy `arguments` — to samo ID,
  jeden rekord, nowy klucz podpisuje weryfikację;
- inny właściciel z tymi samymi parametrami — inne ID;
- dostawa draftu: dokładnie `{ eventId, data, cursor, name, timestamp }`,
  `webhook-id = eventId`, `X-MCP-Subscription-Id`, poprawny podpis klienta;
- selektor `unsubscribe`: idempotentny, token A nie usuwa rekordu tokenu B;
  `{ id }` cudzej subskrypcji nadal daje błąd;
- brak regresji legacy: istniejące testy sekcji 9 (sekret jednorazowy,
  dostawa, retry, `verify`, redirect, log, replay, izolacja, TTL) przechodzą, a
  legacy rekord ma `protocol: "legacy"`.

## Bramki lokalne

Uruchomione na 2026-12-18 (wyniki końcowe w raporcie R184):

- `npm run lint`, `npm run build` (console) — exit 0.
- `npm run i18n:gate` (console) — exit 0.
- `npx tsx tests/events-extension.test.ts` — exit 0.
- pełne `npm test` (console, 88 suit) — exit 0.
- `npm run security:scan` (console) — high=0.
- `npm test` w `agent-env-mcp-server/` — exit 0.
- `npm run check:facts` (repo root) — exit 0.
- `npm run verify:docs` (w `agent-env-mcp-server/`) — exit 0.

Bez `npm publish`, tagów i force push.

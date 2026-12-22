# Proof — R169 loopback redirect_uri with any port (L2, round 18)

Data: 2026-12-18. Baza: `main` na `915e4e14` (po R166 CIMD cache i
`private_key_jwt`; `git pull --rebase origin main` przed pracą i przed
commitem). Zakres: luka L2 z `console/docs/research/round18-2026-12.md` —
serwer OAuth wymagał dokładnego stringowego dopasowania `redirect_uri`, także
dla `http://` na loopback, więc natywny klient (RFC 8252 §7.3) z losowym
portem dostawał 400. Bez zmian: wersja 0.1.72, 88 suit, 382 narzędzia w 52
grupach, zero nowych zależności, CIMD cache i `private_key_jwt` z R166,
`validRedirectUri` dla HTTPS, `iss`, DPoP, progi/bramki/pomiary oraz
`src/lib/tasks-extension.ts`, `runtime.ts`, `console/server.ts` (R168 w innym
czacie).

## Co zmieniono

- `console/src/server/oauth.ts`:
  - Nowy eksportowany predykat
    `redirectUriMatches(registered, requested, client)`:
    - równe stringi → `true` (dotychczasowe zachowanie, w tym `https:` i
      nie-loopback),
    - klient z `application_type: 'web'` → bez wyjątku portu,
    - dalej tylko `http:` po obu stronach, bez danych logowania i fragmentu,
    - oba hosty muszą być loopback (`localhost`, `127.0.0.1`, `[::1]`) po
      normalizacji IPv6 (WHATWG URL normalizuje np.
      `[0:0:0:0:0:0:0:1]` do `[::1]`); `127.0.0.1` i `localhost` to różne
      hosty,
    - porównywane są dokładnie `pathname` i `search` (query bez ignorowania
      parametrów); ignorowany jest wyłącznie port.
  - `beginAuthorization` używa
    `client.redirect_uris.some((registered) => redirectUriMatches(registered, redirectUri, client))`
    (wspólne dla DCR i CIMD); treść błędu 400 mówi teraz „does not match a URI
    registered for that client”.
  - `exchangeToken` sprawdza ten sam predykat i nadal wymaga
    `code.redirectUri === redirectUri` — kod jest związany z dokładnym URI z
    żądania (z portem klienta), więc wymiana na innym porcie daje
    `invalid_grant`. `pending.redirectUri` i `code.redirectUri` to nadal
    dokładny URI klienta, więc `redirectWith`, strona logowania i zgody
    pokazują i przekazują port z żądania.
  - Bez zmian: `validRedirectUri`, walidacja rejestracji DCR, PKCE S256,
    `findClient`, cache CIMD, `private_key_jwt`, `iss`, DPoP.
- Testy (`console/tests/oauth-discovery.test.ts`, nowa sekcja
  `runLoopbackRedirectSuite`, nadal 88 suit):
  - DCR `http://127.0.0.1:41000/callback` (`native`): authorize z portem 42000
    → 200, strona logowania zawiera dokładny URI z portem 42000, zgoda
    przekierowuje na dokładny URI, token exchange na 42000 → 200; osobny kod
    z authorize na 42000 odrzucony przy exchange na 43000 (`invalid_grant`),
    a potem przyjmowany na 42000.
  - DCR `http://localhost/callback` bez portu: authorize + exchange na
    `http://localhost:43111/callback` → 200 oraz portless → 200.
  - DCR `http://[0:0:0:0:0:0:0:1]:41000/callback`: authorize + exchange na
    `http://[::1]:42000/callback` → 200 (normalizacja IPv6, inny port).
  - Odrzucenia (400 na authorize): inny host (`localhost` vs `127.0.0.1`),
    inna ścieżka (`/other`), inny query (`?x=1`), para
    `http://127.0.0.1:41000/a` vs `http://127.0.0.1:42000/b`, inna wartość
    query (`?a=1` vs `?a=2`), `https://loop.example/callback` z portem `:444`
    oraz `https://loop.example:444/callback` z `:445`; ten sam query z innym
    portem i dokładny `https` nadal działają.
  - CIMD: dokument z `redirect_uris: ["http://127.0.0.1/callback"]` + authorize
    i exchange na `http://127.0.0.1:43210/callback` → 200; exchange na 43211
    → 400 `invalid_grant`; dokument z `http://localhost/callback` + random port
    → 200; inny host loopback dla CIMD → 400 `invalid_request`.
- Dokumentacja: `console/docs/operator-runbook.md` (DCR, CIMD, nowy akapit
  R169 o loopback), `console/docs/hosts/README.md` (CIMD i DCR), wpis R169 w
  `console/CHANGELOG.md` pod 0.1.72.

## Testy i bramki (lokalnie)

- `npx tsx tests/oauth-discovery.test.ts` — exit 0, wszystkie sekcje PASS, w
  tym `PASS OAuth loopback redirect: RFC 8252 any port for http loopback (DCR
  + CIMD), exact https/host/path/query, code bound to requested port`.
- `npm run lint` — pass (exit 0).
- `npm run build` — pass: klient Vite OK; `dist-server/`:
  `server.mjs=3587.7KiB`, `server.mjs.map=3770.9KiB`, `stdio.mjs=5033.2KiB`,
  `stdio.mjs.map=5284.7KiB`.
- `npm run i18n:gate` — pass: 103 UI files + server files, 96 allowlisted
  texts, 3 allowlisted paths.
- `npm run verify:docs` (w `agent-env-mcp-server/`) — pass: 378/52, 88 suit.
- `npm run check:facts` (w katalogu głównym) — pass: 0.1.72, 382 narzędzia w
  52 grupach, 88 suit, 7 profili.
- `npm run security:scan` (w `console/`) — pass: `high=0 medium=74 files=285
  packages=394`; raport `console/docs/proof-security/dependency-scan.md` bez
  zmian.
- Pełne `npm test` w `console/` — exit 0, 88 suit, ostatnia linia `PASS R103
  host smoke: real SDK client over Streamable HTTP, R96 surfaces, sources and
  webhooks` (log `/tmp/r169-test.log`). Artefakt testu `console/p3/note.txt`
  usunięty przed commitem.

## Ryzyko i co zostaje

- Wyjątek dotyczy wyłącznie `http:` na loopback i tylko portu; protokół, host,
  ścieżka i query są porównywane dokładnie, a kod nadal działa tylko na
  dokładnym URI z żądania. `https:` z innym portem, inny host, ścieżka i query
  są odrzucane.
- R166 (CIMD cache + `private_key_jwt`) i R169 są na `main`; luki L1/L3/L4/L5
  z rundy 18 należą do innych zleceń.

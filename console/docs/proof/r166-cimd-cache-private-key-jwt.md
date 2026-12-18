# Proof — R166 CIMD cache headers and private_key_jwt (L5, round 17)

Data: 2026-12-18. Baza: `main` na `f48f214f` (po R163 `3f6c1954`, R164 `de86c17c`
i R165 `f48f214f`; `git pull --rebase origin main` przed pracą i przed commitem,
przed commitem doszły tylko R167 i `console/docs/research/round18-2026-12.md`, pliki
R166 bez konfliktu).
Zakres: luka L5 z `console/docs/research/round17-2026-12.md` — cache CIMD
ignorował nagłówki HTTP, a dokumenty z `private_key_jwt` były odrzucane.
Wybrana droga: **pełne wsparcie `private_key_jwt`** w CIMD (inline `jwks` i
`jwks_uri` + istniejąca weryfikacja `client_assertion` w `/token`), bez
mylącego „metadata is unsafe” i bez zmiany zachowania dla `none`. Opcjonalne
ostrzeżenie na stronie zgody dla redirect URI wyłącznie `localhost` **nie
zostało dodane** (strona zgody jest jednym statycznym szablonem angielskim; brak
taniej ścieżki na komunikat w sześciu językach). Bez zmian: domyślne
`client_id_metadata_document_supported`, DCR (nadal tylko `none`), DPoP,
ID-JAG, tokeny i pliki `store/` (R163/R165 nietknięte). Wersja 0.1.72 bez
podbijania, 88 suit, 382 narzędzia w 52 grupach, zero nowych zależności.

## Co zmieniono

- `console/src/server/oauth-cimd.ts`:
  - `fetchJsonDocument` zwraca teraz `{ body, cacheControl, expires }` (nagłówki
    jako tekst, tablice łączone przecinkiem); `fetchPublicJson` nadal zwraca
    sam tekst dla ID-JAG.
  - Nowa funkcja `cimdResponseCacheTtlMs(policyTtlMs, headers, nowMs)`: TTL to
    minimum z polityki `AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS` (twarde maksimum),
    ważnego `max-age` i przyszłego `Expires`. `no-store`, `no-cache`,
    `Expires` w przeszłości i zły `max-age` dają 0 (brak cache). Zły
    `Expires` jest ignorowany, nieznane dyrektywy też — polityka nadal
    ogranicza wpis. Polityka <= 0 daje 0.
  - `CimdClient.token_endpoint_auth_method` to teraz `none` albo
    `private_key_jwt`, z opcjonalnym `jwks`. `validateCimdDocument` przyjmuje
    `private_key_jwt` (i `token_endpoint_auth_methods_supported` tylko z
    wartości `none`/`private_key_jwt`, spójne z wybraną metodą); wymaga
    `jwks` albo `jwks_uri`; `jwks` ma maks. 20 kluczy RSA/EC, pola prywatne
    (`d`, `p`, `q`, `dp`, `dq`, `qi`, `oth`, `k`) są usuwane, `oct` odrzucane.
    `client_secret` nadal odrzucany.
  - `fetchCimdJwks` pobiera `jwks_uri` przez `fetchPublicJson` z tym samym
    strażnikiem: HTTPS (chyba że testowy `AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP`),
    publiczny host i blokada prywatnych/loopback/link-local/metadata adresów,
    przypięty DNS, bez przekierowań, timeout
    `AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS`, limit
    `AGENT_ENV_OAUTH_CIMD_MAX_BYTES` (5 KiB); błąd pobrania, non-JSON,
    zły JWKS to `invalid_client` bez adresów w treści.
  - `fetchCimdClientWithCacheHeaders` zwraca `{ client, cacheControl, expires }`
    i rozwiązuje `jwks_uri` (inline `jwks` ma pierwszeństwo); `fetchCimdClient`
    pozostał zgodny (zwraca klienta) dla istniejących testów.
- `console/src/server/oauth.ts`:
  - `findClient` buduje `OAuthClient` z metodą z dokumentu (i `jwks` dla
    `private_key_jwt`) i liczy `cimdResponseCacheTtlMs` z nagłówków; przy 0
    usuwa wpis i nie cache'uje dokumentu, przy > 0 stosuje dotychczasowy
    cleanup wygasłych i limit wpisów LRU.
  - `exchangeToken` dla `authorization_code`: gdy klient ma
    `token_endpoint_auth_method: private_key_jwt`, wywołuje istniejące
    `authenticateClientCredentials` (weryfikacja RFC 7523 ES256/RS256, `iss`/
    `sub`/`aud`/`exp`/`nbf`/`iat`, `kid`, JWKS, replay `jti` w
    `oauth-state.json`); brak lub zły assertion to 401 `invalid_client`.
    Klienci `none` i rejestrowani z inną metodą działają jak wcześniej.
  - `exchangeRefreshToken` robi to samo dla `private_key_jwt` (klient CIMD z
    `private_key_jwt` musi się uwierzytelnić także przy odświeżaniu).
  - Bez zmian: DCR, DPoP, ID-JAG, `client_credentials`, metadane discovery
    (`client_id_metadata_document_supported` bez zmian).
- Testy (`console/tests/oauth-discovery.test.ts`, suita `oauth-discovery`):
  - `Cache-Control: no-store` i `no-cache` — dwa żądania to dwa pobrania
    (brak cache).
  - `max-age=60` — drugie żądanie z cache, 59 000 ms nadal z cache, po
    60 001 ms ponowne pobranie.
  - `Expires` w przeszłości i zły `Cache-Control: max-age=oops` + zły
    `Expires` — brak cache; `Expires` za ~30 s cache'uje i wygasa 29 100 ms
    później.
  - Polityka `AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS=1000` nadal maksimum dla
    `max-age=3600` i nieznanej dyrektywy `stale-while-revalidate=60`.
  - `private_key_jwt`: dokument z `jwks_uri` i z inline `jwks` przechodzi
    walidację (pola prywatne usunięte), a pełny `authorization_code` z
    `client_assertion` ES256 zwraca 200; brak assertion i zły klucz dają 401
    `invalid_client`. Odrzucane są: brak `jwks`/`jwks_uri`, zły JWKS (`oct`),
    `jwks_uri` na adres metadata (SSRF), `jwks_uri` z przekierowaniem,
    `jwks_uri` większy niż 5 KiB i non-JSON.
  - `none` bez zmian (dotychczasowe testy CIMD i pełny przepływ HTTP).
- Dokumentacja: `console/docs/operator-runbook.md` (sekcja CIMD: nowe
  akapity o `private_key_jwt` i cache nagłówkach, zaktualizowana tabela
  zmiennych), `console/docs/hosts/README.md` (opis CIMD i tabela zmiennych),
  wpis R166 w `console/CHANGELOG.md` pod 0.1.72.

## Testy i bramki (lokalnie)

- `npx tsx tests/oauth-discovery.test.ts` — exit 0, wszystkie 5 sekcji PASS
  (w tym `PASS OAuth CIMD: metadata validation, SSRF/redirect/size/timeout
  guards, full flow, DCR compatibility, kill switch`).
- `npm run lint` — pass (exit 0).
- `npm run build` — pass: klient Vite OK; `dist-server/`:
  `server.mjs=3587.2KiB`, `server.mjs.map=3770.1KiB`, `stdio.mjs=5033.2KiB`,
  `stdio.mjs.map=5284.7KiB`.
- `npm run i18n:gate` — pass: 103 UI files + server files, 96 allowlisted
  texts, 3 allowlisted paths.
- `npm run verify:docs` (w `agent-env-mcp-server/`) — pass: 378/52, 88 suit,
  linki i wersje OK.
- `npm run check:facts` (w katalogu głównym) — pass: 0.1.72, 382 narzędzia w
  52 grupach, 88 suit, 7 profili.
- `npm run security:scan` (w `console/`) — pass: `high=0 medium=74 files=285
  packages=391`; raport `console/docs/proof-security/dependency-scan.md` bez
  zmian po skanie.
- `npm test` (w `console/`, pełny przebieg) — exit 0, 88 suit, ostatnia
  linia `PASS R103 host smoke: real SDK client over Streamable HTTP, R96
  surfaces, sources and webhooks` (log `/tmp/r166-test.log`). Artefakt testu
  `console/p3/note.txt` usunięty przed commitem.

## Ryzyko i co zostaje

- Cache sterowany nagłówkami może zwiększyć liczbę pobrań CIMD przy
  `no-store`/krótkim `max-age`; ogranicza to limit żądań `/authorize` (60 na
  5 min), timeout 3 s, limit 5 KiB i limit wpisów LRU. `jwks_uri` to nowe
  źródło sieciowe, ale przechodzi przez ten sam strażnik SSRF co dokument i
  jest pobierane razem z dokumentem (bez osobnego cache JWKS).
- Ostrzeżenie zgody dla redirect URI wyłącznie `localhost` (opcjonalne, SHOULD)
  nie zostało dodane.
- Pozostałe luki rundy 17: L1 (R162), L2 (R163), L3 (R164), L4 (R165) były
  zamknięte na `main`; L5 zamyka tę rundę.

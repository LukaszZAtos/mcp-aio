# Terminy zostawione po angielsku — lista i uzasadnienie

Katalog hiszpański ma 6 026 kluczy i nie ma w nim luki: każdy klucz polski ma
hiszpański odpowiednik. Pozostaje pytanie drugie — co wolno zostawić po
angielsku. Zostają cztery grupy i nic więcej.

## 1. Nazwy języków i motywów

Języki zawsze w swoim języku: `Polski`, `English`, `Deutsch`, `Español`
(`language.pl`, `language.en`, `language.de`, `language.es`). Nazwy motywów są
nazwami własnymi: `Phosphor`, `Nord`, `Solarized`, `Pastel`
(`theme.phosphor.name`, `theme.nord.name`, `theme.solarized.name`,
`theme.pastel.name`).

## 2. Nazwy produktów i skróty nawigacji

`Cloudflare Pages` i skrót `Cloudflare` (`nav.cloudflare`, `navShort.cloudflare`)
zostają, bo to nazwa usługi. `Workflows`, `Prompts`, `Sandboxes`, `Git` i `Arena`
(`navShort.workflows`, `navShort.prompts`, `navShort.sandboxes`,
`navShort.git`, `navShort.dojo`) to słowa, których hiszpański operator używa
także w interfejsie obok hiszpańskiej pełnej nazwy trasy w tooltipie; skrót
musi zmieścić się w 232 px paska nawigacji, a `Arena` jest nazwą produktu.

## 3. Terminy techniczne i jednostki, których hiszpański fachowiec używa po angielsku

`Tokens` (`toasts.tokens`), `{used} / {total} tok.` (`toasts.tokensShort`),
`TTL (min)` (`czas-ttl-min-gbtcp7`), `bytes (` (`bajtow-v5quv8`), `pts`
(`0-pkt-bcrbgu`), `err.` (`bled-npjz7e`), `err.` w skrócie błędu
(`0-bled-l96g7s`), `Error` / `error` / `ERROR` / `Error: {0}`
(`blad-nm8izw`, `blad-ca2yz0`, `blad-9tg1qs`, `blad-0-5uiqag`), `total`
(`alerty-slo-ostatnie-ca24c6`), `· actor:` / `· Actor:` (`aktor-n4zjo3`,
`aktor-qqar77`), `SecretStore AES-256` (`0-zmiennych-secretstore-aes-256-i342xf`).
Powód: to nazwy pól, jednostki i komunikaty w kodzie i logach; tłumaczenie
skrótu (`err.`, `tok.`) rozjeżdża się z tym, co operator widzi w narzędziach i
metrykach.

## 4. Literały, przykłady i placeholdery

`<PATH_TO_REPOSITORY>` (`ui.pathPlaceholder`), `{{secret:name}}`
(`ui.secretPlaceholder`), `{"command":"npm test","workdir":"sandbox"}`
(`command-npm-test-workdir-sandbox-fsv8li`), `POST /api/orders -> { id: string, status: 'queued' }...`
(`post-api-orders-id-string-ohesma`), `signoff:{0}` (`signoff-0-ygpz31`),
`" -d '&#123;"title":"Event from the webhook"&#125;'"` (`d-123-title-zdarzenie-z-uxwybc`)
oraz `No` (`nie-xmgcs7`). Powód: to przykłady poleceń, ścieżek, szablonów i
dosłowne odpowiedzi API — operator kopiuje je znak w znak, a tłumaczenie
zepsułoby przykład. `No` jest krótką odpowiedzią w tabeli wartości logicznych
i jest identyczne w obu językach.

## Jak to jest pilnowane

- `scripts/i18n-es-allow-english.json` — 37 kluczy, których hiszpański string
  jest identyczny z angielskim. Build (`scripts/i18n-build.mts`) pada na każdym
  innym takim kluczu, więc lista nie rośnie po cichu.
- `scripts/i18n-es-audit-allow-english.json` — frazy, które mogą się pokazać na
  ekranie hiszpańskim bez tłumaczenia (dziś: `MCP tool call`, rekord demo z
  serwera). Fraza zaczynająca się od `MCP` jest przepuszczana zawsze, bo nazywa
  protokół.
- `npx tsx scripts/i18n-es-audit.mts` — otwiera 38 tras po hiszpańsku i szuka
  dokładnych angielskich, polskich i niemieckich zdań z katalogu (od trzech słów).
  Wynik: 0 angielskich, 0 polskich, 0 niemieckich, 0 overflow —
  `docs/proof-i18n/es/audit.md`.

# Terminy zostawione po angielsku — lista i uzasadnienie

Katalog francuski ma tyle samo kluczy co polski i angielski (build:
`fr 6030/6030, 0 gaps`). Pozostaje pytanie, co wolno zostawić po angielsku.
Zostają cztery grupy i nic więcej.

## 1. Nazwy języków i motywów

Języki zawsze w swoim języku: `Polski`, `English`, `Deutsch`, `Español`,
`Français` (`language.pl`, `language.en`, `language.de`, `language.es`,
`language.fr`). Nazwy motywów są nazwami własnymi: `Phosphor`, `Nord`,
`Solarized`, `Pastel` (`theme.phosphor.name`, `theme.nord.name`,
`theme.solarized.name`, `theme.pastel.name`).

## 2. Nazwy produktów i skróty nawigacji

`Cloudflare Pages` i skrót `Cloudflare` (`nav.cloudflare`,
`navShort.cloudflare`) zostają, bo to nazwa usługi. `Workflows`, `Prompts`,
`Sandboxes`, `Git` i `Arena` (`navShort.workflows`, `navShort.prompts`,
`navShort.sandboxes`, `navShort.git`, `navShort.dojo`) to słowa, których
operator używa także we francuskim interfejsie obok pełnej francuskiej nazwy
trasy w tooltipie; skrót musi zmieścić się w 232 px paska nawigacji, a `Arena`
jest nazwą produktu.

## 3. Terminy techniczne i jednostki

`Tokens`, `{used} / {total} tok.`, `TTL (min)`, `bytes (`, `pts`, `err.`,
`Error` / `error` / `ERROR` / `Error: {0}`, `total`, `· actor:` / `· Actor:`,
`SecretStore AES-256`, `Standard`, `Mode`, `Type`, `Version`, `versions`,
`Webhooks`, `Session`, `sessions`, `Trace`, `traces`, `Invocations`,
`Occurrences`, `Pause`, `Source`, `Simulation…`, `Test…`, `test`, `Signature`.
Powód: to nazwy pól, jednostki, komunikaty w kodzie i logach oraz słowa, które
po francusku pisze się tak samo jak po angielsku (np. `session`, `version`,
`source`, `invocations`, `occurrences`). Tłumaczenie skrótu (`err.`, `tok.`)
rozjeżdża się z tym, co operator widzi w narzędziach i metrykach.

## 4. Literały, przykłady i placeholdery

`<PATH_TO_REPOSITORY>` (`ui.pathPlaceholder`), `{{secret:name}}`
(`ui.secretPlaceholder`), `{"command":"npm test","workdir":"sandbox"}`
(`command-npm-test-workdir-sandbox-fsv8li`), `POST /api/orders -> { id: string,
status: 'queued' }...` (`post-api-orders-id-string-ohesma`), `signoff:{0}`
(`signoff-0-ygpz31`), `" -d '&#123;"title":"Event from the webhook"&#125;'"`
(`d-123-title-zdarzenie-z-uxwybc`), ` · trace {0}` (`slad-0-otv5kg`), `p.)` i
`p. ·` (`str-i96a89`, `str-loibjv`, skrót „page”), `No` (`nie-xmgcs7`).
Powód: to przykłady poleceń, ścieżki, szablony i dosłowne odpowiedzi API —
operator kopiuje je znak w znak, a tłumaczenie zepsułoby przykład.

## Jak to jest pilnowane

- `scripts/i18n-fr-allow-english.json` — 119 kluczy, których francuski string
  jest identyczny z angielskim (nazwy języków i motywów, terminy techniczne,
  słowa o tej samej pisowni, literały). Build (`scripts/i18n-build.mts`) pada na
  każdym innym takim kluczu, więc lista nie rośnie po cichu.
- `scripts/i18n-fr-audit-allow-english.json` — frazy, które mogą się pokazać na
  ekranie francuskim bez tłumaczenia: `MCP tool call` (nazwa protokołu) i etykiety
  parametrów, które serwer buduje po angielsku w `src/server/training-sessions.ts`
  (`PARAM_LABELS`: `Step limit (maxSteps)`, `Token budget (maxTokenBudget)`,
  `Time limit (maxDurationMs)`, `MCP tool groups (allowedToolGroups)`,
  `Procedure version (skillVersion)`, `Inference model (model)`,
  `AI provider (providerId)`). Fraza zaczynająca się od `MCP` jest przepuszczana
  zawsze, bo nazywa protokół.
- `npx tsx scripts/i18n-fr-audit.mts` — otwiera 38 tras po francusku i szuka
  dokładnych angielskich, polskich, niemieckich i hiszpańskich zdań z katalogu
  (od trzech słów). Wynik: 0 angielskich, 0 polskich, 0 niemieckich, 0
  hiszpańskich, 0 overflow — `audit.md`.

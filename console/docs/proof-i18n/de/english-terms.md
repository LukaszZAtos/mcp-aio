# Terminy zostawione po angielsku — lista i uzasadnienie

Katalog niemiecki ma 5 987 kluczy i nie ma w nim luki: każdy klucz polski ma
niemiecki odpowiednik. Pozostaje pytanie drugie — co wolno zostawić po
angielsku. Zostają trzy grupy i nic więcej.

## 1. Nazwy narzędzi MCP i identyfikatory techniczne

Zostają dokładnie takie, jakie są w protokole: `fs_read`, `memory_set`,
`orchestrator_sync`, `tool_dispatch`, `env_overview`, `bridge_*`, `db_execute`,
`browser_*`, `SKILL.md`, `mcp.json`, `AES-256-GCM`, `SHA-256`, `Ed25519`,
`JSON-RPC`, `Streamable HTTP`, `WebRTC`, `SQLite`, `Cloudflare Pages`.
Powód: operator wpisuje te nazwy w konsoli i w konfiguracji, a niemieckie
tłumaczenie uczyniłoby je nie do wyszukania.

## 2. Terminy branżowe, których niemiecki fachowiec naprawdę używa po angielsku

`token`, `prompt`, `workflow`, `deployment`, `Skill`, `Budget`, `Status`,
`Stream`, `Timeline`, `Cluster`, `Frame`, `Schema`, `Gate`, `Sandbox`,
`Orchestrator`, `Blackboard`, `Memory`, `Repository`, `Commit`, `Branch`,
`Pull`, `Audit`, `Setup`, `Matrix`, `Training`, `Graph`, `Journal`, `Details`,
`Standard`, `Version`, `Webhooks`, `Deployments`, `Model`, `Data`, `Agent`.
Powód: to słownictwo, którym niemiecki zespół MLOps posługuje się w kodzie,
w ticketach i w dokumentacji; kalka („Modell” w polu tabeli obok `MCP tool`)
rozjeżdża się z tym, co operator widzi w API.

Dwa wyjątki, gdzie wybrano niemiecki, bo jest równie krótki i naturalny:
`navShort.timeline` → **Zeitachse**, `navShort.reflections` → **Spuren**,
`navShort.sandboxes` → **Sandboxen**, `nav.memory-fusion` → **Speicherfusion (D3)**.

## 3. Nazwy własne i nazwy języków

`Polski`, `English`, `Deutsch` (języki zawsze w swoim języku), nazwy motywów
(`Phosphor`, `Sand`, `Nord`, `Solarized`, `Paper`, `Graphite`, `Contrast`,
`Pastel`), `Cloudflare Pages`, `OpenRouter`, `Mistral AI`, `Anthropic`,
`OpenAI`, `Groq`, `DeepSeek`, `Together AI`, `xAI`, `Cursor`, `Claude Code`.

## Jak to jest pilnowane

- `scripts/i18n-de-allow-english.json` — 75 kluczy, których niemiecki string
  jest identyczny z angielskim. Build (`scripts/i18n-build.mts`) pada na każdym
  innym takim kluczu, więc lista nie rośnie po cichu.
- `scripts/i18n-de-audit-allow-english.json` — frazy, które mogą się pokazać na
  ekranie niemieckim bez tłumaczenia (dziś: `MCP tool call`, rekord demo z
  serwera). Fraza zaczynająca się od `MCP` jest przepuszczana zawsze, bo nazywa
  protokół.
- `npx tsx scripts/i18n-de-audit.mts` — otwiera 38 tras po niemiecku i szuka
  dokładnych angielskich i polskich zdań z katalogu (od trzech słów). Wynik:
  0 angielskich, 0 polskich, 0 overflow — `docs/proof-i18n/de/audit.md`.

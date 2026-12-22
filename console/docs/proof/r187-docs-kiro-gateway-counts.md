# R187 — notka o Kiro CLI #12852 i liczniki narzędzi gateway w dokumentacji (L5 + L8 rundy 20)

Data: 2026-12-18. Punkt wyjścia: `main` po `git pull --rebase origin main`
(`ef322bd`, zawiera R178, R179, R180 i R182). Zakres: luki L5 i L8 (P3) z
`console/docs/research/round20-2026-12.md`. Zmiana wyłącznie dokumentacyjna:
bez kodu i testów produktu, wersja 0.1.72, 382 narzędzia w 52 grupach, 88 suit,
bez nowej zależności.

## L5 — Kiro CLI #12852

- `console/docs/hosts/kiro.md` (sekcja „Hot reload and limits”): notka, że
  Kiro CLI v3 3.10.3 ignoruje `notifications/tools/list_changed`
  ([Kiro issue #12852](https://github.com/kirodotdev/Kiro/issues/12852),
  2026-12-15); po zmianie katalogu/bridge’u trzeba zrobić reconnect MCP
  (np. `/mcp`) albo zrestartować sesję Kiro CLI; hot reload `mcp.json` nadal
  działa. Bug jest przypisany tylko do Kiro CLI v3 3.10.3 (nie do IDE ani
  Kiro CLI 3.10.1).
- `console/docs/client-compatibility.md`: ta sama krótka notka o znanym
  ograniczeniu hosta (opcjonalny punkt briefu).
- `console/docs/proof/r178-kiro-host.md` bez zmian.

## L8 — profil gateway ma pięć narzędzi i 2 443 zmierzone tokeny

Źródło liczb: `agent-env-mcp-server/src/lib/schema-tokens.generated.ts:17` —
`gateway` ma 5 narzędzi (4 meta-narzędzia: `tool_search`, `tool_describe`,
`tool_dispatch`, `code_mode_exec`, plus `submit_feedback`) i 2 443 tokeny.
Poprawiono bieżącą dokumentację (pliki ręczne, bez miejsc generowanych):

- `console/docs/usage-learning.md`: oba miejsca (R127 i auto-pinning) mówią o
  pięciu narzędziach (czterech meta-narzędziach plus `submit_feedback`,
  2 443 zmierzone tokeny).
- `console/docs/doctor.md`: przykład „Good environment” pokazuje pięć narzędzi
  w `tools/list`, a opis `config <host>` mówi o pięciu narzędziach
  (cztery meta-narzędzia plus `submit_feedback`, 2 443 zmierzone tokeny).
- `console/docs/hosts/README.md`: opis profilu `gateway` wymienia pięć narzędzi
  (cztery meta-narzędzia plus `submit_feedback`, 2 443 zmierzone tokeny);
  sekcja „Check the connection” mówi o pięciu narzędziach i nagłówku
  `X-MCP-Tool-Count: 5`.
- `console/docs/agent-ux.md`: `token_savings_report` liczy profil `gateway` z
  pięcioma narzędziami (cztery meta-narzędzia plus `submit_feedback`).
- `console/docs/operator-runbook.md`: opis profili, `toolsCount` (`5` dla
  `gateway`, `378` dla `full`) i opis `gatewaySavings` mówią o pięciu
  narzędziach.
- `console/docs/hosts/codex.md`, `console/docs/hosts/gemini-cli.md`,
  `console/docs/hosts/windsurf.md`, `console/docs/hosts/cursor.md`,
  `console/docs/hosts/vscode.md`, `console/docs/hosts/claude-code.md`: kroki
  sprawdzenia połączenia mówią o pięciu narzędziach.
- `console/docs/proof-security/README.md`: opis joba CI mówi o pięciu
  narzędziach (czterech meta-narzędziach i `submit_feedback`).

Bez zmian: historyczne `console/docs/proof-agent-ux/` (stare raporty z
czterema meta-narzędziami), generowany `console/docs/tool-discovery.md` (już
pokazuje pięć narzędzi), `console/docs/proof/r178-kiro-host.md`, kod, testy i
strona. L5 i L8 są odhaczone w `console/docs/research/round20-2026-12.md`,
wpis jest w `console/CHANGELOG.md` pod 0.1.72.

## Sprawdzenia

Stan na 2026-12-18:

- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0: wszystkie linki i
  anchory się rozwiązują, 26 liczb zgadza się z rejestrem, 88 udokumentowanych
  narzędzi dla 88 zarejestrowanych, konsola i strona zgodne (382 narzędzia w
  52 grupach, 88 suit), statusy niepublikowanych wersji OK.
- `npm run check:facts` w katalogu głównym — exit 0:
  `facts match: 0.1.72 with 392 tools in 52 groups, 88 test suites, 7 client profiles (github main)`.
- `grep` w bieżącej dokumentacji poza historycznymi `console/docs/proof-agent-ux/`
  i `console/docs/research/`: brak fraz `3-tool`, `three tools`,
  `three meta-tools`, `3 narzędzia` i `4 meta-tools` jako liczby wszystkich
  narzędzi gateway; wpisy z `five tools` / `pięć narzędzi` są zgodne z
  pomiarem 2 443 tokenów.

Bez `npm publish`, tagów i force push. Commit i push na `main` opisane w
raporcie końcowym.

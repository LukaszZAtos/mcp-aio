# Niemiecki na 38 trasach — dowód z przeglądarki

Run 2026-12-14T13:24:44.217Z, Chromium 141.0.7390.37, 1440×950, `<html lang="de">`, adres `?lang=de`.

Skrypt `scripts/i18n-de-audit.mts` otwiera każdą trasę po niemiecku i czyta to,
co widzi operator: tekst na stronie oraz `aria-label`, `title`, `placeholder` i `alt`.
`klucze` to liczba niemieckich stringów katalogu widocznych na trasie, `nieużyte`
to niemieckie stringi, których trasa nie pokazuje, `angielskie` i `polskie` to
dokładne stringi z katalogu EN/PL, których nie ma w katalogu DE — czyli fallback.
Bramka: 0 angielskich, 0 polskich, 0 overflow na każdej trasie.

| Trasa | Klucze DE | Nieużyte | Angielskie | Polskie | Overflow px |
| --- | ---: | ---: | ---: | ---: | ---: |
| `overview` | 202 | 5610 | 0 | 0 | 0 |
| `product` | 144 | 5668 | 0 | 0 | 0 |
| `agent-efficiency` | 170 | 5642 | 0 | 0 | 0 |
| `agent-setup` | 105 | 5707 | 0 | 0 | 0 |
| `agents` | 104 | 5708 | 0 | 0 | 0 |
| `inference` | 154 | 5658 | 0 | 0 | 0 |
| `workflows` | 155 | 5657 | 0 | 0 | 0 |
| `prompts` | 109 | 5703 | 0 | 0 | 0 |
| `mcp-catalog` | 138 | 5674 | 0 | 0 | 0 |
| `mcp-fleet` | 216 | 5596 | 0 | 0 | 0 |
| `dojo` | 105 | 5707 | 0 | 0 | 0 |
| `brainstorming` | 173 | 5639 | 0 | 0 | 0 |
| `coordination-hub` | 187 | 5625 | 0 | 0 | 0 |
| `orchestrator` | 185 | 5627 | 0 | 0 | 0 |
| `collaboration` | 121 | 5691 | 0 | 0 | 0 |
| `interaction-log` | 140 | 5672 | 0 | 0 | 0 |
| `dojo-scheduler` | 130 | 5682 | 0 | 0 | 0 |
| `timeline` | 121 | 5691 | 0 | 0 | 0 |
| `batches` | 119 | 5693 | 0 | 0 | 0 |
| `approvals` | 139 | 5673 | 0 | 0 | 0 |
| `sandboxes` | 105 | 5707 | 0 | 0 | 0 |
| `git` | 108 | 5704 | 0 | 0 | 0 |
| `database` | 117 | 5695 | 0 | 0 | 0 |
| `automations` | 131 | 5681 | 0 | 0 | 0 |
| `skills` | 170 | 5642 | 0 | 0 | 0 |
| `skill-matrix` | 155 | 5657 | 0 | 0 | 0 |
| `training` | 111 | 5701 | 0 | 0 | 0 |
| `heatmap` | 154 | 5658 | 0 | 0 | 0 |
| `health` | 157 | 5655 | 0 | 0 | 0 |
| `reflections` | 120 | 5692 | 0 | 0 | 0 |
| `graph` | 157 | 5655 | 0 | 0 | 0 |
| `memory-fusion` | 156 | 5656 | 0 | 0 | 0 |
| `workspace` | 138 | 5674 | 0 | 0 | 0 |
| `cloudflare` | 126 | 5686 | 0 | 0 | 0 |
| `access` | 104 | 5708 | 0 | 0 | 0 |
| `optimization-journal` | 147 | 5665 | 0 | 0 | 0 |
| `cost-attribution` | 196 | 5616 | 0 | 0 | 0 |
| `knowledge-vault` | 148 | 5664 | 0 | 0 | 0 |

## Podsumowanie

- Trasy: **38**, klucze niemieckie widoczne w sumie: **5417**.
- Overflow: **0** tras.
- Angielski fallback: **0** tras.
- Polski fallback: **0** tras.
- Katalog: **5987** kluczy PL, **5987** EN, **5987** DE, brakujące w DE: **0** (build: 5987/5987, 0 gaps).

Zrzuty: `docs/proof-i18n/de/shots/overview-de-1440.png`, `dojo-de-1440.png`, `cost-attribution-de-1440.png`.


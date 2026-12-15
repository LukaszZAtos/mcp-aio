# Francuski na 38 trasach — dowód z przeglądarki

Run 2026-12-15T18:39:10.753Z, Chromium 141.0.7390.37, 1440×950, `<html lang="fr">`, adres `?lang=fr`.

Skrypt `scripts/i18n-fr-audit.mts` otwiera każdą trasę po francusku i czyta to,
co widzi operator: tekst na stronie oraz `aria-label`, `title`, `placeholder` i `alt`.
`klucze` to liczba francuskich stringów katalogu widocznych na trasie, `nieużyte`
to francuskie stringi, których trasa nie pokazuje, `angielskie`, `polskie`, `niemieckie`
oraz `hiszpańskie` to dokładne stringi z katalogu EN/PL/DE/ES, których nie ma w katalogu FR — czyli fallback.
Bramka: 0 angielskich, 0 polskich, 0 niemieckich, 0 hiszpańskich, 0 overflow na każdej trasie.

| Trasa | Klucze FR | Nieużyte | Angielskie | Polskie | Niemieckie | Hiszpańskie | Overflow px |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `overview` | 201 | 5690 | 0 | 0 | 0 | 0 | 0 |
| `product` | 141 | 5750 | 0 | 0 | 0 | 0 | 0 |
| `agent-efficiency` | 170 | 5721 | 0 | 0 | 0 | 0 | 0 |
| `agent-setup` | 168 | 5723 | 0 | 0 | 0 | 0 | 0 |
| `agents` | 107 | 5784 | 0 | 0 | 0 | 0 | 0 |
| `inference` | 161 | 5730 | 0 | 0 | 0 | 0 | 0 |
| `workflows` | 161 | 5730 | 0 | 0 | 0 | 0 | 0 |
| `prompts` | 114 | 5777 | 0 | 0 | 0 | 0 | 0 |
| `mcp-catalog` | 137 | 5754 | 0 | 0 | 0 | 0 | 0 |
| `mcp-fleet` | 121 | 5770 | 0 | 0 | 0 | 0 | 0 |
| `dojo` | 141 | 5750 | 0 | 0 | 0 | 0 | 0 |
| `brainstorming` | 173 | 5718 | 0 | 0 | 0 | 0 | 0 |
| `coordination-hub` | 195 | 5696 | 0 | 0 | 0 | 0 | 0 |
| `orchestrator` | 192 | 5699 | 0 | 0 | 0 | 0 | 0 |
| `collaboration` | 121 | 5770 | 0 | 0 | 0 | 0 | 0 |
| `interaction-log` | 150 | 5741 | 0 | 0 | 0 | 0 | 0 |
| `dojo-scheduler` | 132 | 5759 | 0 | 0 | 0 | 0 | 0 |
| `timeline` | 123 | 5768 | 0 | 0 | 0 | 0 | 0 |
| `batches` | 129 | 5762 | 0 | 0 | 0 | 0 | 0 |
| `approvals` | 146 | 5745 | 0 | 0 | 0 | 0 | 0 |
| `sandboxes` | 158 | 5733 | 0 | 0 | 0 | 0 | 0 |
| `git` | 136 | 5755 | 0 | 0 | 0 | 0 | 0 |
| `database` | 117 | 5774 | 0 | 0 | 0 | 0 | 0 |
| `automations` | 134 | 5757 | 0 | 0 | 0 | 0 | 0 |
| `skills` | 194 | 5697 | 0 | 0 | 0 | 0 | 0 |
| `skill-matrix` | 165 | 5726 | 0 | 0 | 0 | 0 | 0 |
| `training` | 170 | 5721 | 0 | 0 | 0 | 0 | 0 |
| `heatmap` | 161 | 5730 | 0 | 0 | 0 | 0 | 0 |
| `health` | 161 | 5730 | 0 | 0 | 0 | 0 | 0 |
| `reflections` | 173 | 5718 | 0 | 0 | 0 | 0 | 0 |
| `graph` | 163 | 5728 | 0 | 0 | 0 | 0 | 0 |
| `memory-fusion` | 158 | 5733 | 0 | 0 | 0 | 0 | 0 |
| `workspace` | 143 | 5748 | 0 | 0 | 0 | 0 | 0 |
| `cloudflare` | 127 | 5764 | 0 | 0 | 0 | 0 | 0 |
| `access` | 161 | 5730 | 0 | 0 | 0 | 0 | 0 |
| `optimization-journal` | 158 | 5733 | 0 | 0 | 0 | 0 | 0 |
| `cost-attribution` | 204 | 5687 | 0 | 0 | 0 | 0 | 0 |
| `knowledge-vault` | 147 | 5744 | 0 | 0 | 0 | 0 | 0 |

## Podsumowanie

- Trasy: **38**, klucze francuskie widoczne w sumie: **5813**.
- Overflow: **0** tras.
- Angielski fallback: **0** tras.
- Polski fallback: **0** tras.
- Niemiecki fallback: **0** tras.
- Hiszpański fallback: **0** tras.
- Katalog: **6028** kluczy PL, **6028** EN, **6028** DE, **6028** ES, **6028** FR, brakujące we FR: **0** (build: 6028/6028, 0 gaps).

Zrzuty: `docs/proof-i18n/fr/shots/overview-fr-1440.png`, `dojo-fr-1440.png`, `cost-attribution-fr-1440.png`.


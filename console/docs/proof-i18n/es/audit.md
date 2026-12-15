# Hiszpański na 38 trasach — dowód z przeglądarki

Run 2026-12-15T15:46:53.408Z, Chromium 141.0.7390.37, 1440×950, `<html lang="es">`, adres `?lang=es`.

Skrypt `scripts/i18n-es-audit.mts` otwiera każdą trasę po hiszpańsku i czyta to,
co widzi operator: tekst na stronie oraz `aria-label`, `title`, `placeholder` i `alt`.
`klucze` to liczba hiszpańskich stringów katalogu widocznych na trasie, `nieużyte`
to hiszpańskie stringi, których trasa nie pokazuje, `angielskie`, `polskie` i `niemieckie`
to dokładne stringi z katalogu EN/PL/DE, których nie ma w katalogu ES — czyli fallback.
Bramka: 0 angielskich, 0 polskich, 0 niemieckich, 0 overflow na każdej trasie.

| Trasa | Klucze ES | Nieużyte | Angielskie | Polskie | Niemieckie | Overflow px |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `overview` | 196 | 5713 | 0 | 0 | 0 | 0 |
| `product` | 142 | 5767 | 0 | 0 | 0 | 0 |
| `agent-efficiency` | 174 | 5735 | 0 | 0 | 0 | 0 |
| `agent-setup` | 169 | 5740 | 0 | 0 | 0 | 0 |
| `agents` | 109 | 5800 | 0 | 0 | 0 | 0 |
| `inference` | 163 | 5746 | 0 | 0 | 0 | 0 |
| `workflows` | 161 | 5748 | 0 | 0 | 0 | 0 |
| `prompts` | 115 | 5794 | 0 | 0 | 0 | 0 |
| `mcp-catalog` | 139 | 5770 | 0 | 0 | 0 | 0 |
| `mcp-fleet` | 225 | 5684 | 0 | 0 | 0 | 0 |
| `dojo` | 141 | 5768 | 0 | 0 | 0 | 0 |
| `brainstorming` | 185 | 5724 | 0 | 0 | 0 | 0 |
| `coordination-hub` | 190 | 5719 | 0 | 0 | 0 | 0 |
| `orchestrator` | 158 | 5751 | 0 | 0 | 0 | 0 |
| `collaboration` | 122 | 5787 | 0 | 0 | 0 | 0 |
| `interaction-log` | 149 | 5760 | 0 | 0 | 0 | 0 |
| `dojo-scheduler` | 133 | 5776 | 0 | 0 | 0 | 0 |
| `timeline` | 157 | 5752 | 0 | 0 | 0 | 0 |
| `batches` | 132 | 5777 | 0 | 0 | 0 | 0 |
| `approvals` | 146 | 5763 | 0 | 0 | 0 | 0 |
| `sandboxes` | 159 | 5750 | 0 | 0 | 0 | 0 |
| `git` | 115 | 5794 | 0 | 0 | 0 | 0 |
| `database` | 121 | 5788 | 0 | 0 | 0 | 0 |
| `automations` | 136 | 5773 | 0 | 0 | 0 | 0 |
| `skills` | 178 | 5731 | 0 | 0 | 0 | 0 |
| `skill-matrix` | 165 | 5744 | 0 | 0 | 0 | 0 |
| `training` | 119 | 5790 | 0 | 0 | 0 | 0 |
| `heatmap` | 164 | 5745 | 0 | 0 | 0 | 0 |
| `health` | 163 | 5746 | 0 | 0 | 0 | 0 |
| `reflections` | 172 | 5737 | 0 | 0 | 0 | 0 |
| `graph` | 165 | 5744 | 0 | 0 | 0 | 0 |
| `memory-fusion` | 160 | 5749 | 0 | 0 | 0 | 0 |
| `workspace` | 145 | 5764 | 0 | 0 | 0 | 0 |
| `cloudflare` | 132 | 5777 | 0 | 0 | 0 | 0 |
| `access` | 109 | 5800 | 0 | 0 | 0 | 0 |
| `optimization-journal` | 156 | 5753 | 0 | 0 | 0 | 0 |
| `cost-attribution` | 205 | 5704 | 0 | 0 | 0 | 0 |
| `knowledge-vault` | 149 | 5760 | 0 | 0 | 0 | 0 |

## Podsumowanie

- Trasy: **38**, klucze hiszpańskie widoczne w sumie: **5819**.
- Overflow: **0** tras.
- Angielski fallback: **0** tras.
- Polski fallback: **0** tras.
- Niemiecki fallback: **0** tras.
- Katalog: **6026** kluczy PL, **6026** EN, **6026** DE, **6026** ES, brakujące w ES: **0** (build: 6026/6026, 0 gaps).

Zrzuty: `docs/proof-i18n/es/shots/overview-es-1440.png`, `dojo-es-1440.png`, `cost-attribution-es-1440.png`.


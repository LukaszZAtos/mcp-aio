# Ukraiński na 38 trasach — dowód z przeglądarki

Run 2026-12-15T17:51:20.533Z, Chromium 141.0.7390.37, 1440×950, `<html lang="uk">`, adres `?lang=uk`.

Skrypt `scripts/i18n-uk-audit.mts` otwiera każdą trasę po ukraińsku i czyta to,
co widzi operator: tekst na stronie oraz `aria-label`, `title`, `placeholder` i `alt`.
`klucze` to liczba ukraińskich stringów katalogu widocznych na trasie, `nieużyte`
to ukraińskie stringi, których trasa nie pokazuje, `angielskie`, `polskie` i `niemieckie`
to dokładne stringi z katalogu EN/PL/DE, których nie ma w katalogu UK — czyli fallback.
Bramka: 0 angielskich, 0 polskich, 0 niemieckich, 0 overflow na każdej trasie.

| Trasa | Klucze UK | Nieużyte | Angielskie | Polskie | Niemieckie | Overflow px |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `overview` | 191 | 5695 | 0 | 0 | 0 | 0 |
| `product` | 137 | 5749 | 0 | 0 | 0 | 0 |
| `agent-efficiency` | 163 | 5723 | 0 | 0 | 0 | 0 |
| `agent-setup` | 164 | 5722 | 0 | 0 | 0 | 0 |
| `agents` | 104 | 5782 | 0 | 0 | 0 | 0 |
| `inference` | 155 | 5731 | 0 | 0 | 0 | 0 |
| `workflows` | 153 | 5733 | 0 | 0 | 0 | 0 |
| `prompts` | 109 | 5777 | 0 | 0 | 0 | 0 |
| `mcp-catalog` | 132 | 5754 | 0 | 0 | 0 | 0 |
| `mcp-fleet` | 210 | 5676 | 0 | 0 | 0 | 0 |
| `dojo` | 133 | 5753 | 0 | 0 | 0 | 0 |
| `brainstorming` | 178 | 5708 | 0 | 0 | 0 | 0 |
| `coordination-hub` | 185 | 5701 | 0 | 0 | 0 | 0 |
| `orchestrator` | 177 | 5709 | 0 | 0 | 0 | 0 |
| `collaboration` | 117 | 5769 | 0 | 0 | 0 | 0 |
| `interaction-log` | 148 | 5738 | 0 | 0 | 0 | 0 |
| `dojo-scheduler` | 125 | 5761 | 0 | 0 | 0 | 0 |
| `timeline` | 147 | 5739 | 0 | 0 | 0 | 0 |
| `batches` | 124 | 5762 | 0 | 0 | 0 | 0 |
| `approvals` | 140 | 5746 | 0 | 0 | 0 | 0 |
| `sandboxes` | 152 | 5734 | 0 | 0 | 0 | 0 |
| `git` | 132 | 5754 | 0 | 0 | 0 | 0 |
| `database` | 117 | 5769 | 0 | 0 | 0 | 0 |
| `automations` | 130 | 5756 | 0 | 0 | 0 | 0 |
| `skills` | 186 | 5700 | 0 | 0 | 0 | 0 |
| `skill-matrix` | 157 | 5729 | 0 | 0 | 0 | 0 |
| `training` | 159 | 5727 | 0 | 0 | 0 | 0 |
| `heatmap` | 158 | 5728 | 0 | 0 | 0 | 0 |
| `health` | 158 | 5728 | 0 | 0 | 0 | 0 |
| `reflections` | 161 | 5725 | 0 | 0 | 0 | 0 |
| `graph` | 157 | 5729 | 0 | 0 | 0 | 0 |
| `memory-fusion` | 150 | 5736 | 0 | 0 | 0 | 0 |
| `workspace` | 140 | 5746 | 0 | 0 | 0 | 0 |
| `cloudflare` | 125 | 5761 | 0 | 0 | 0 | 0 |
| `access` | 159 | 5727 | 0 | 0 | 0 | 0 |
| `optimization-journal` | 150 | 5736 | 0 | 0 | 0 | 0 |
| `cost-attribution` | 199 | 5687 | 0 | 0 | 0 | 0 |
| `knowledge-vault` | 145 | 5741 | 0 | 0 | 0 | 0 |

## Podsumowanie

- Trasy: **38**, klucze ukraińskie widoczne w sumie: **5727**.
- Overflow: **0** tras.
- Angielski fallback: **0** tras.
- Polski fallback: **0** tras.
- Niemiecki fallback: **0** tras.
- Katalog: **6028** kluczy PL, **6028** EN, **6028** DE, **6028** ES, **6028** UK, brakujące w UK: **0** (build: 6028/6028, 0 gaps).

Zrzuty: `docs/proof-i18n/uk/shots/overview-uk-1440.png`, `dojo-uk-1440.png`, `cost-attribution-uk-1440.png`.


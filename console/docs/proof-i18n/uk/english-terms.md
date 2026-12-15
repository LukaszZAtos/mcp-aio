# Ukraiński — terminy zostawione po angielsku

Allowlista audytu to `scripts/i18n-uk-audit-allow-english.json`. Każdy wpis ma
powód:

| Fraza | Dlaczego zostaje po angielsku |
| --- | --- |
| `MCP tool call` | Nazwa protokołu MCP i wywołania narzędzia; ten sam termin w EN, DE, ES i UK. |
| `Step limit (maxSteps)` | Etykieta kroku z demo-rekordu treningowego po stronie serwera (seedy demo są czytane po angielsku w `de`, `es` i `uk`), a `maxSteps` to nazwa parametru narzędzia. W interfejsie katalog UK ma tłumaczenie `Ліміт кроків (maxSteps)`. |

Allowlista katalogu (`scripts/i18n-uk-allow-english.json`) ma 15 wpisów: nazwy
języków (`language.pl`, `language.en`, `language.de`, `language.uk` — pisane
rodzimą nazwą, tak jak w DE i ES), nazwy motywów, `nav.cloudflare`,
`navShort.cloudflare`, `navShort.git`, placeholdery ścieżki i sekretu oraz dwa
przykłady poleceń. Każdy wpis jest identyczny z angielskim tylko wtedy, gdy
słowo jest nazwą własną, nazwą techniczną albo literałem.

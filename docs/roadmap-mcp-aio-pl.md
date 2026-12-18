# MCP-AIO — plan rozwoju i wdrożeń, 18 grudnia 2026

Celem jest skrócenie drogi od pytania użytkownika do poprawnie wykonanego zadania. Mierzymy poprawność, czas, koszt i liczbę interwencji. Sama liczba narzędzi nie świadczy o jakości.

## Punkt wyjścia i badania

Na produkcji przed zmianami odczytano 378 narzędzi, 18 skilli i 125 dokumentów RAG. Pojedynczy odczyt katalogu trwał 7,8 s. To próbka diagnostyczna, a nie percentyl. Włączono ranking. Dziewięć zapytań w raporcie to za mało, aby ocenić jego wpływ.

- [MCP tools/list](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) przewiduje paginację. Zainstalowany klient SDK sam pobiera kolejne strony w listTools() bez kursora. Zachowujemy tę obsługę i sprawdzamy ją testem integracyjnym.
- [Agent Skills](https://agentskills.io/specification) opisuje stopniowe ładowanie informacji. Najpierw dopasowujemy nazwę i opis. Instrukcje i pliki czytamy dopiero po wyborze skilla.
- [Ewaluacja narzędzi przez Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents) uzasadnia testy realistycznych zadań. Mierzymy ukończenie zadania osobno od kliknięcia i samego wyszukania.
- [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) umożliwia kontrolę list i wywołań. Przy wydaniu sprawdzamy także rzeczywistego klienta SDK w obu transportach.

## Kolejność prac

| Etap i odpowiedzialność | Zakres | Warunek przejścia |
| --- | --- | --- |
| 1. Katalog, koordynator | Pełna lista w katalogu i symulatorze, jeden odczyt historii z zachowaniem izolacji właściciela | Testy wielu stron i filtrowania. Identyczna lista przy jednej stronie |
| 2. Dopasowanie, routing i metrics | Testy PL i EN, wersje, brak dopasowania, poprawność liczenia wyborów | Testy regresji, rozdzielenie wyników bez wyboru od sukcesu |
| 3. Źródła, sync | Audyt źródeł i harmonogramu. W izolacji sprawdzić import, ponowienie, konflikt z lokalną edycją, awarię dostawcy i odzyskanie. Pokazać czas ostatniego sukcesu i powód pominięcia | Powtórzenie nie tworzy duplikatów. Awaria nie usuwa ostatniej dobrej wersji. Brak automatycznej aktywacji niezaufanych instrukcji |
| 4. Ocena skuteczności, metrics | Zestaw 100 zadań PL/EN z oczekiwanym wynikiem, w tym 20 bez właściwego narzędzia. Porównać ranking statyczny z uczonym na tych samych zadaniach | Publikować trafność top 1 i top 3, błędne aktywacje, koszt i wynik zadania. Włączyć nowy ranking po poprawie top 3 o 5 punktów procentowych bez wzrostu błędnych aktywacji |
| 5. Wydajność, koordynator | 30 pomiarów po rozgrzaniu oraz osobny zimny start na kopii danych. Profilować budowę schematów i analizę historii | Cel p95 poniżej 2 s po rozgrzaniu, zero 5xx i zero przecieków między profilami. Nie współdzielić historii użytkowników w cache |
| 6. Współpraca agentów | Test dwóch agentów na jednym zadaniu, przejęcia po awarii i ponownej dostawy wyniku. Zapisać właściciela, termin, dowód testu i decyzję recenzenta | Jeden zaakceptowany wynik, odtwarzalne przekazanie zadania, brak sekretów w pamięci |
| 7. Dostawcy i RAG | Testy lokalnym serwerem zastępczym dla 429, 5xx i timeoutu. Ocenić odpowiedzi na pytania z dokumentów i spoza zbioru | Brak powtórnego naliczenia kosztu po błędzie, poprawne źródła odpowiedzi, jawny brak danych |

## Wydawanie

Każdy etap ma osobny przegląd zmian i test regresji. W katalogu console uruchomić npm run lint, npm test i npm run build. Dla zmian wspólnego serwera uruchomić też npm test w agent-env-mcp-server. Rejestrować zakres faktycznie wykonanych kontroli. Po publikacji porównać SHA procesu i stan aktualizatora, sprawdzić health, katalog, wyszukiwanie i logi. Przy 5xx, utracie danych lub błędzie izolacji zatrzymać rollout i przywrócić ostatnią zdrową wersję. Cofnąć wadliwy commit przez git revert i sprawdzić ponownie przed wznowieniem aktualizacji.

Koordynacja przez pamięć MCP-AIO pod kluczem mcp-aio/roadmap-1812. Progi wydajności i trafności są celami do walidacji.

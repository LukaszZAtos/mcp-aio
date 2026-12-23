# MCP-AIO — plan rozwoju i wdrożeń, 23 grudnia 2026

Celem jest skrócenie drogi od pytania użytkownika do poprawnie wykonanego zadania. Mierzymy poprawność, czas, koszt i liczbę interwencji. Sama liczba narzędzi nie świadczy o jakości.

## Aktualizacja priorytetów po wdrożeniu diagnostyki

Stan na 23 grudnia 2026, po przeglądzie [rewizji 50d33822](https://github.com/LukaszZAtos/mcp-aio/commit/50d33822). Poniższa kolejność obowiązuje w najbliższych dwóch tygodniach. Dalej zachowujemy cele planu 90-dniowego. Jeśli stabilizacja potrwa dłużej, przesuwamy pilotaż wykonawcy hosta.

**Co już działa.** Konsola sprawdza domyślny katalog i porównuje pełny SHA. Dziesiąte narzędzie adaptera, `connection_check`, sprawdza widoczność funkcji katalogu i opcjonalnie ścieżkę projektu wraz z rewizją. Sam odczyt listy narzędzi nie potwierdza prawa zapisu. Na main doszły dodatkowe katalogi robocze i sprawdzanie pakietów w OSV. Nadal trzeba połączyć wybór projektu, uprawnienia i wynik sprawdzenia w jeden proces.

### Kolejka prac do 6 stycznia 2027

| Priorytet i termin | Odpowiedzialność | Zmiana i warunek zakończenia |
| --- | --- | --- |
| P0 · 24–26 XII | Wydajność | Odtworzyć wynik [CI 51322831944](https://github.com/LukaszZAtos/mcp-aio/actions/runs/51322831944). Mediana regresji p95 z 45 prób wyniosła 18,61% przy limicie 5%. Porównać wersję bazową i kandydata na tej samej maszynie, zmierzyć osobno wybór katalogu, obsługę narzędzia i serializację. Zachować wyniki obu wersji. Warunkiem odbioru jest przejście istniejącego progu bez zmiany limitu. |
| P0 · 24–26 XII | Testy i dokumentacja | Ustalić rzeczywistą pozycję deklaracji `registerSymbolTools`, poprawić źródło danych podawanych użytkownikowi i sprawdzać, czy wskazany wiersz prowadzi do deklaracji. Odtworzyć raport przez `npm run security:scan` w katalogu console. Pełny test konsoli ma przejść, a ponowne generowanie raportu ma pozostawić czyste drzewo. |
| P0 · równolegle | Operator wydania | Oddzielnie zweryfikować konsolę i [stronę Freebuff](https://github.com/LukaszZAtos/mcp-aio/actions/runs/51322831706). Ustalić właściciela publikacji, zapewnić dostęp do właściwej witryny i wdrożyć sprawdzony pakiet zgodnie z [procedurą](../console/docs/site-deploy.md). Zamknąć po potwierdzeniu identyfikatora przez `node scripts/check-site-build.mjs`. |
| P1 · 27–30 XII | Integracje i konsola | Umożliwić wybór projektu z listy dozwolonej dla konta. Powiązać próbę z klientem, kontem, identyfikatorem katalogu i SHA. Wskazać brakujące narzędzie lub uprawnienie i jedną czynność naprawczą. Przed zapisem ponownie sprawdzić powiązanie. Dwa katalogi z tym samym SHA oraz zmiana projektu w trakcie sesji mają zakończyć się zerem zapisów do obcego projektu. |
| P1 · 27 XII–2 I | QA | Zapisać 60 przypadków według podziału poniżej i uruchomić je w Claude Code oraz Codex. Opublikować dwa raporty po 60 wyników. Każdy pominięty przypadek pozostaje w mianowniku. Oddzielnie raportować odmowy, brak hosta i brak poświadczeń. |
| P1 · 3–6 I | Katalog | Udostępnić podgląd wspólnych wyników z biblioteki huba, publicznego rejestru i kopii lokalnej. Klucz wersji składa się z dostawcy, repozytorium, ścieżki i niezmiennej rewizji. Pokazać licencję, wymagane narzędzia i datę odświeżenia. Sprawdzić kolizję nazw, brak licencji i awarię jednego źródła. Awaria nie usuwa wyników pozostałych źródeł. |

### Trzy procesy do pilotażu w dniach 15–90

1. **Znajdź i zainstaluj instrukcję.** Użytkownik widzi wydawcę, różnice plików, wynik sprawdzenia zależności i zakres uprawnień. Niedostępne OSV oznacza niepełną ocenę. Instalacja przypina wersję. Po przerwaniu aktualizacji poprzednia kopia musi działać offline. Mierzymy trafność pierwszych trzech wyników i udane powroty do poprzedniej wersji.
2. **Sprawdź projekt i przygotuj poprawkę.** Agent wybiera właściwy katalog, odnajduje dokumentację z cytatem, przygotowuje zmianę i uruchamia testy. Konsola pokazuje SHA, różnice, wykonane testy i ich wynik. Przy przejściu między klientami drugi klient weryfikuje stan projektu i kontynuuje od ostatniego potwierdzonego kroku. Test odbioru obejmuje zmianę HEAD w czasie przerwy.
3. **Zaktualizuj narzędzie na wskazanym komputerze.** Najpierw udostępniamy odczyt wersji i podgląd aktualizacji. Zapis włączamy po testach zgody ograniczonej do konkretnego hosta, pakietu i wersji. Po utracie odpowiedzi klient sprawdza zainstalowaną wersję przed ponowieniem. Dowodem jest ponowny odczyt na tym samym hoście.

**Decyzja o rozszerzeniu pilotażu.** Dla każdego klienta wymagamy co najmniej 54 z 60 zadań zakończonych z dowodem, pełnej poprawności prób odmowy i braku nieuprawnionych skutków. Równolegle obowiązuje próg wyszukiwania 56/80 z tabeli poniżej. Wynik jednego klienta nie kompensuje słabszego wyniku drugiego. W razie naruszenia izolacji wyłączamy daną operację zapisu, zachowujemy diagnostykę i przed wznowieniem dodajemy test odtwarzający incydent.

## Plan na 90 dni od 23 grudnia 2026

**Cel produktu.** Użytkownik podaje rezultat. MCP-AIO rozpoznaje dostępne możliwości, dobiera narzędzie lub instrukcję, wykonuje dozwolone działania i przedstawia dowód wyniku. Ten sam proces ma działać w Claude Code, Codex i konsoli. Głównym miernikiem będzie odsetek poprawnie zakończonych zadań, dla których użytkownik nie musiał ręcznie przenosić informacji między aplikacjami.

**Stan przed wdrożeniem diagnostyki.** [Opcjonalny adapter katalogu](../integrations/skill-catalog/README.md) udostępnia dziewięć narzędzi przez stdio. Pozwala wyszukać i zaimportować instrukcje, pobrać pełny katalog z publicznego GitHuba i ponownie zweryfikować jego pliki offline. Rozdziela bibliotekę huba i lokalne kopie. Sam import nie uruchamia skryptów. Aktualny stan opisuje sekcja powyżej. Wartości docelowe nie są wynikami pomiarów.

### Przykład odbioru od początku do końca

Użytkownik pisze „Zaktualizuj Claude Code”. Agent ustala, na którym komputerze działa CLI, sprawdza jego wersję i metodę instalacji. Pokazuje źródło aktualizacji i wymagane uprawnienia. Jeśli ma uprawnienia oraz właściwe narzędzie hosta, wykonuje aktualizację i ponownie odczytuje wersję. Jeżeli wersja jest już aktualna, kończy bez zmian. Przy braku połączenia z hostem podaje konkretny brak. Wznowienie po zerwaniu połączenia zaczyna się od sprawdzenia skutku poprzedniej próby. Przypadek testujemy także z błędnym hostem, wygasłym dostępem i odmową użytkownika.

### Kolejność wdrażania

| Termin i zespół | Co dostarczamy | Warunek odbioru |
| --- | --- | --- |
| Dni 1–14 · integracje | Jedna diagnostyka klienta, konta, projektu, rewizji, dozwolonych narzędzi i osobnego hosta wykonawczego. W konsoli przycisk „Sprawdź połączenie” z identyfikatorem próby. | Testy pustego workspace, innej rewizji, braku zakresu, limitu API i niedostępnego hosta wskazują właściwą przyczynę. Zero zapisów przy niezgodnym projekcie. |
| Dni 15–30 · katalog i wyszukiwanie | Wspólne wyszukiwanie w bibliotece, rejestrach i pamięci lokalnej. Filtry języka, wydawcy, licencji, wymaganych narzędzi i zgodności z klientem. Deduplikacja po źródle, ścieżce i wersji. Osobne oznaczenia wyników niepełnych i nieaktualnych. | Na trudnym zbiorze 80 prób co najmniej 56 trafień w pierwszej trójce wobec wcześniejszych 52. Wynik nie spada na zbiorze podstawowym. Konflikt nazw zawsze pokazuje wydawców. |
| Dni 31–45 · biblioteka i bezpieczeństwo | Podgląd różnic przed aktualizacją, zapis wybranej rewizji, powrót do poprzedniej wersji i kopia offline. Osobne zezwolenia na odczyt, import i wykonanie. Dostęp do prywatnych źródeł wyłącznie w granicach właściciela. | Wszystkie testy zmienionego pliku, zmiany wydawcy, cofniętego dostępu i izolacji projektów przechodzą. Uszkodzona aktualizacja pozostawia ostatnią działającą wersję. |
| Dni 46–60 · wykonawca hosta | Pierwsze trzy jawne operacje hosta, obejmujące odczyt wersji, sprawdzenie dostępności aktualizacji i zatwierdzoną aktualizację CLI. Zdefiniowane parametry, limity czasu, podgląd skutków i zapis wyniku. | Przykład Claude Code przechodzi na dwóch klientach. Powtórzenie tej samej operacji po przerwaniu nie powoduje drugiej aktualizacji. Instrukcja z katalogu nie może sama przyznać uprawnień. |
| Dni 61–75 · automatyzacja i konsola | Widok wspólnego przebiegu dla repozytorium, testów, plików, przeglądarki i usług zewnętrznych. Punkty wznowienia, limit kosztu oraz rozdzielenie stanu „nie uruchomiono” od „test nie przeszedł”. | Wymuszone przerwanie na każdym kroku trzech przykładowych procesów pozwala wznowić pracę bez duplikatów. Brak wyniku testu nie może dać statusu ukończenia. |
| Dni 76–90 · wydania i jakość | Instalator dla nowych użytkowników, diagnostyka po aktualizacji, eksport ustawień bez sekretów i raport zgodności klientów. Pilotaż w kolejności zespół, chętni użytkownicy, wydanie stabilne. | Czysta instalacja i cofnięcie wersji przechodzą w Claude Code i Codex. Co najmniej 90% scenariuszy kończy się prawidłowym wynikiem z dowodem. Obowiązują wszystkie bramki bezpieczeństwa. |

### Jak sprawdzamy postęp

1. **W pierwszym tygodniu** przygotowujemy 60 scenariuszy, po 10 dla wyszukiwania, pracy z repozytorium, dokumentów, operacji na hoście, integracji usług i wznowień. Połowa poleceń po polsku, połowa po angielsku. Dla każdej próby zapisujemy oczekiwany efekt, sposób jego sprawdzenia oraz dopuszczalne działania. Próby wymagające odmowy oceniamy osobno.
2. **Przy każdym wydaniu** odtwarzamy te same przypadki na dwóch klientach i porównujemy z ostatnią stabilną wersją. Raport pokazuje licznik i mianownik, odsetek ukończeń z dowodem, medianę i p95 czasu do wyniku, koszt na ukończone zadanie i liczbę interwencji. Osobno mierzymy zimny start, lokalną pamięć i awarie dostawców. Nie zapisujemy treści prywatnych zadań ani tokenów.
3. **Wydanie zatrzymujemy** po choćby jednym nieautoryzowanym zapisie, naruszeniu izolacji, zdublowaniu skutku lub fałszywym potwierdzeniu sukcesu. Cofamy zmianę dla pilotażu i dodajemy przypadek do testów regresji. Przy spadku ukończeń lub wzroście p95 o ponad 20% wymagamy analizy przed rozszerzeniem wdrożenia.
4. **Co dwa tygodnie** wybieramy trzy najczęstsze przyczyny przerwania zadań. Nową integrację dodajemy, jeśli usuwa mierzalną przeszkodę albo umożliwia nowy, powtarzalny proces. W pierwszej kolejności domykamy diagnostykę i wiarygodność katalogu. Automatyczne wykonanie czeka na testy uprawnień i wznowień.

### Pierwszy sprint

- [ ] Integracje: polecenie diagnostyczne porównujące projekt, rewizję i narzędzia widoczne na obu końcach połączenia. Wynik ma być czytelny także bez konsoli.
- [x] QA — [60 zadań, 6 prób odmowy i walidator wyników](../evaluations/v1/README.md).
- [ ] QA — przygotować migawki testowe i zebrać raport bazowy dla obu klientów.
- [ ] Katalog: kontrakt wspólnego identyfikatora wersji oraz test, w którym dwa źródła oferują tę samą nazwę z inną zawartością.
- [ ] Konsola: widok ostatniej próby z przyczyną błędu i jedną konkretną czynnością naprawczą. Sprawdzenie na pustym katalogu, odciętej sieci i wygasłym dostępie.

## Punkt wyjścia i badania z 18 grudnia 2026

Na produkcji przed zmianami odczytano 382 narzędzia, 18 skilli i 125 dokumentów RAG. Pojedynczy odczyt katalogu trwał 7,8 s. To próbka diagnostyczna, a nie percentyl. Włączono ranking. Dziewięć zapytań w raporcie to za mało, aby ocenić jego wpływ.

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

## Dziennik pierwszej iteracji

- Trzej agenci potwierdzili zadania i wyniki przez MCP-AIO. Testy kolejki objęły równoległe odpowiedzi, wznowienie na innym procesie i anulowanie. Nadal trzeba sprawdzić pełny przebieg z dwiema sesjami korzystającymi z różnych klientów.
- Katalog używa jednego odczytu historii. Test SDK przeszedł na dwóch stronach. Test dwóch właścicieli potwierdził filtrowanie i zachowanie kolejności. Zapytania o wersję skilla nie powinny uruchamiać bazowego wariantu. Wskaźnik chybień daje dolną granicę, gdy nie wiadomo, ile pustych wyników zamknięto już bez wyboru.
- Weryfikacja źródeł wykazała, że okresowe pobieranie dotyczy metadanych. Odświeżanie z błędną odpowiedzią GitHuba zachowuje ostatni prawidłowy katalog. Konsola ostrzega o użyciu kopii i podaje datę. Weryfikacja na symulowanych błędach dostawcy obejmuje brak ponowienia POST po 429, 502, 504 i przekroczeniu czasu. Nie wykonano płatnych zapytań.
- W katalogu console polecenie `npx tsx scripts/agent-ux-bench.mts` mierzy wyszukiwanie, a `--catalog-only` mierzy odrębnie pierwszy odczyt i 30 kolejnych. Pierwsza seria na izolowanej instancji pod obciążeniem dała 8795 ms na starcie, medianę 1431 ms i p95 2729 ms. Każdy odczyt zwrócił te same 378 nazw. Cel 2000 ms pozostaje otwarty. To nie jest pomiar produkcji.
- Benchmark wcześniej odczytywał pole tool zamiast name. Po naprawie, przed zmianą rozpoznawania nazw plików i wyszukiwanych fraz, pierwsze miejsce dawało 51/60, pierwsza trójka 57/60. Po zmianie uzyskano 54/60 i 60/60. To zestaw użyty do strojenia wyszukiwarki, nie pomiar automatycznego uczenia ani wykonania zadań.
- Opcja `--holdout` testuje istniejące zestawy R221 i control12 poza zestawem do strojenia. Raportuje trafność osobno od błędnych sugestii przy pytaniach bez właściwego narzędzia. Dwa przypadki z tych zestawów mają identyczną treść. Wynik liczymy na przypadkach, zachowując oryginalne identyfikatory.
- W 120 zadaniach kontrolnych trafność wyniosła 91/120 na pierwszym miejscu i 97/120 w pierwszej trójce. W 24 kontrolach bez narzędzia wystąpiła jedna błędna sugestia (r221-66). Wszystkie 23 nietrafienia w pierwszej trójce pochodzą z R221. Kolejny krok to analiza przyczyn według języka, uprawnień i typu zadania na oddzielnych przykładach treningowych. Nie wolno używać wyników po strojeniu jako oceny niezależnej.

## Iteracja 2 — 19 grudnia 2026

### Ocena wyszukiwania

W katalogu console uruchom `node --import tsx scripts/usage-ranking-eval.mts`. Skrypt porównuje strategie na tej samej migawce katalogu i sprawdza sumy kontrolne zestawów, gdy je udostępniono. Używa 132 syntetycznych przykładów treningowych PL/EN i 206 odrębnych prób. Nie pobiera historii użytkowników.

| Strategia | Pierwsze miejsce | Pierwsza trójka | Błędne sugestie |
| --- | --- | --- | --- |
| Statyczna | 181/182 | 182/182 | 0/24 |
| Uczona bez przypinania przy ocenie | 179/182 | 182/182 | 0/24 |
| Uczona z przypinaniem | 176/182 | 182/182 | 0/24 |

Zestaw ma zbyt mało trudnych przykładów, żeby zmierzyć wzrost trafności pierwszej trójki o 5 punktów procentowych. Dodaj osobną serię niejednoznacznych zadań przed decyzją o zmianie rankingu. Zachowaj też warunek braku regresji na pierwszym miejscu. Powyższy pomiar dotyczy wyszukiwania w migawce i uwzględnia dopuszczalne alternatywy. Nie porównuj go bezpośrednio z testem HTTP w sześciu językach z pierwszej iteracji.

### Katalog i wdrożenia

- Aplikacja przechowuje tylko definicje narzędzi wewnętrznego katalogu do 10 sekund bezczynności i maksymalnie przez minutę. Zmiana wzbogaconego opisu unieważnia wpis. Aktywne makra i natywne narzędzia mostków omijają pamięć podręczną. Polityki, historia i statystyki nadal są obliczane dla każdego żądania.
- W lokalnym teście 30 kolejnych odczytów mediana spadła z 375 ms do 222 i 195 ms w dwóch seriach. P95 wyniosło odpowiednio 532, 621 i 292 ms. Przy większym obciążeniu trzecia seria po zmianie dała medianę 391 ms, p95 1854 ms i pierwszy odczyt 6044 ms. Obciążenie hosta zmieniało się, więc te pomiary nie dowodzą trwałej poprawy p95.
- Podczas wymiany procesu Caddy może przez krótki czas czekać na powrót backendu. Na hoście wdrożono poniższy fragment w bloku witryny MCP-AIO. Adres dopasuj do swojego serwera. Reguła dotyczy wyłącznie wymienionych odczytów. Przywrócenie poprzedniego zachowania wymaga pozostawienia tylko ostatniej dyrektywy reverse_proxy i przeładowania konfiguracji.

```caddyfile
	@catalogReads {
		method GET HEAD
		path /api/health /api/tools/catalog /api/skills /api/sources /api/overview /api/inference/providers /api/inference/latency-monitor /assets/*
	}
	reverse_proxy @catalogReads 127.0.0.1:18467 {
		lb_try_duration 20s
		lb_try_interval 250ms
	}
	reverse_proxy 127.0.0.1:18467
```

Test z opóźnionym startem lokalnego backendu potwierdził ponowienie kontroli zdrowia. POST, /mcp i /api/events omijają dodatkowe ponowienia. Długie połączenia nadal wymagają osobnego mechanizmu wznowienia. Szczegóły ustawień opisuje [dokumentacja Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

## Iteracja 3 — ochrona pierwszego wyniku i wznowienie zdarzeń

W konsoli wynik o najwyższym dopasowaniu statycznym zachowuje pierwsze miejsce. Historia użycia nadal porządkuje alternatywy. Przy remisie użytkownik z wystarczającą historią własnych wywołań może otrzymać preferowane narzędzie. Globalna popularność nie rozstrzyga takiego remisu. Kolejność po personalizacji może różnić się od kolejności według samej punktacji. Wyjaśnienie dopasowania pokazuje też wpływ premii za użycie.

Uruchom `npm run eval:usage-ranking` w katalogu console. Test porównuje strategie na tej samej historii i sprawdza każdą poprawną odpowiedź bazową. Utrata nawet jednej powoduje błąd, również gdy średnia trafność nie spadła. Dotyczy to globalnego rankingu. Zachowanie oddzielnych użytkowników i ich preferencji sprawdza usage-learning.test.ts.

| Strategia | Pierwsze miejsce | Utracone poprawne odpowiedzi |
| --- | --- | --- |
| Statyczna | 181/182 | 0 |
| Poprzednia bez przypinania | 179/182 | 2 |
| Poprzednia z przypinaniem | 176/182 | 5 |
| Z ochroną pierwszego wyniku | 181/182 | 0 |

Wszystkie warianty osiągnęły 182/182 w pierwszej trójce i 0/24 błędnych sugestii. Wynik potwierdza zachowanie trafności na tym zestawie. Wzrost skuteczności wymaga niezależnego pomiaru na trudniejszych przykładach.

Strumień konsoli /api/events pobiera nowy bilet po rozłączeniu lub 65 sekundach bez ramek. Opóźnienie ponowienia rośnie od sekundy do 30 sekund. Odpowiedź 401 lub 403 przy pobieraniu biletu zatrzymuje próby. Zamknięcie widoku anuluje oczekiwanie. Po wznowieniu konsola odświeża stan. Ten mechanizm nie odtwarza każdej utraconej ramki i nie zmienia transportu klientów /mcp.

## Iteracja 4 — wynik zadania i koszt weryfikacji

Uruchom w katalogu console polecenie `npm run eval:outcomes`. Skrypt tworzy tymczasową przestrzeń roboczą i uruchamia lokalny serwer MCP. Wysyła polskie i angielskie polecenia przez HTTP w profilu gateway. Uruchamia pierwszą sugestię wyłącznie wtedy, gdy jest zgodna z narzędziem dozwolonym dla danego zadania. Nie podmienia błędnej sugestii na narzędzie z klucza odpowiedzi.

- W sześciu próbach zapisu, edycji i odczytu test porównał zawartość pliku z oczekiwanym wynikiem. Odczyt wymaga też poprawnej treści odpowiedzi i zachowania pliku bez zmian.
- Przeszło 6/6 prób. Wykonano 12 wywołań MCP. Zserializowane odpowiedzi JSON-RPC zajęły 15 420 bajtów w przebiegu po integracji R331. Pole responseBytes nie obejmuje nagłówków HTTP i nie jest pomiarem kosztu modelu.
- Raport rozróżnia błędy wyszukiwania, wyboru, wykonania i weryfikacji. Próby z fałszywym potwierdzeniem zapisu, błędną treścią wyniku i nieoczekiwanym narzędziem mają zakończyć się niepowodzeniem.
- Argumenty narzędzi pochodzą ze scenariuszy. Test nie mierzy zdolności modelu do samodzielnego planowania ani generowania argumentów.

W osobnej ewaluacji `npm run eval:agent-ux` koszty agenta i weryfikatora są rozdzielone. W przebiegu przed integracją R331 spośród 46 wywołań w 20 scenariuszach cztery służyły weryfikacji. Odpowiadały za 320 z 10 043 szacowanych tokenów tekstu odpowiedzi. Szacunek używa długości tekstu podzielonej przez cztery i zaokrąglonej w górę dla każdego wywołania. Pierwsza próba zgłosiła błąd transportu SDK, powtórzenie bez zmiany kodu zaliczyło wszystkie progi.

Uczenie rejestruje koszt i liczbę błędów, ale nie nagradza nieudanego wywołania ani nie karze wszystkich sugestii za błąd wykonania. Prośba o uzupełnienie argumentów pozostawia wyszukiwanie otwarte do wznowienia. Do personalizacji liczą się udane wywołania. Historycznych wag nie przeliczono, ponieważ starsze agregaty nie pozwalają odtworzyć pełnej historii błędów. Następną miarą jest skuteczność wieloetapowych zadań z niezależnym sprawdzeniem stanu po wznowieniu.

## Iteracja 5 — wznowienie zadania, dobór skilli i trwałość uczenia

W katalogu `console/` polecenie `npm run eval:resume` uruchamia cztery kolejne procesy MCP przez stdio ze wspólnym tymczasowym katalogiem danych. Po zapisie pliku i przekazaniu zadania drugi proces wprowadza zmianę i kończy pracę przed zamknięciem zadania. Trzeci odczytuje stan, a czwarty sprawdza wynik i ponawia procedurę. Test wymaga dokładnie jednej edycji i jednej zmiany statusu. Logika wznowienia jest częścią scenariusza klienta. Test nie gwarantuje jednokrotnego wykonania dowolnego narzędzia po awarii.

`npm run eval:skills` sprawdza 72 syntetyczne zapytania PL/EN dla 12 anglojęzycznych skilli. Na 48 jednoznacznych przykładach trafność pierwszego wyniku wzrosła z 34 do 48, poprawne automatyczne wybory z 23 do 46, błędne spadły z 4 do 0. Dwa zapytania pozostały bez decyzji. Przy niejednoznacznych prośbach liczba zbędnych wyborów spadła z 5 do 1 na 12. Wszystkie 12 próśb spoza katalogu pozostało bez wyboru. Zestaw służył do strojenia i wykrywa regresje. Kolejnym krokiem jest niezależna ocena na nowych przykładach oraz pomiar wykonania wybranego skilla.

Przy małym limicie zapisu historia uczenia zachowuje agregaty kosztem szczegółów. Limit pliku personalizacji obejmuje również klucze, strukturę JSON i końcowy znak nowej linii. Gdy brakuje miejsca, zapis pomija najstarsze profile. Testy ponownie otwierają pliki po zapisie.

## Iteracja 6 — kontrola rekomendacji i wykonanie procedury

Optymalizator MCP stosuje teraz tę samą zasadę co konsola. Automatyczna rekomendacja wymaga zatwierdzenia aktualnej wersji, a użytkownik nadal może jawnie wskazać skill. Bez porównywalnych pomiarów pola procentowych oszczędności mają wartość `null`. W `npm run eval:resume` klient odrzuca automatyczną sugestię kandydata, sprawdza ręczny wybór i zgodność wersji, a następnie wykonuje jedyny dozwolony krok testowej procedury i niezależnie odczytuje plik. Test nie mierzy zdolności modelu do interpretacji dowolnego SKILL.md.

Osobny pomiar `npm run eval:transfer` korzysta z sześciu nowych anglojęzycznych procedur oraz 16 nowych próśb. Na 12 obsługiwanych zapytań pierwsza propozycja była poprawna 6 razy, a automatyczny wybór 4 razy (1/6 PL, 3/6 EN). Pozostałe zapytania, w tym 4 spoza katalogu, nie wywołały wyboru. Nie dostrajano algorytmu na tych danych. Kolejnym krokiem jest porównanie wyszukiwania wielojęzycznego z obecnym algorytmem na większej próbie.

Przy awarii pojedynczych źródeł `env_overview` podaje `partial`, listę `unavailable` i nieznane liczności jako `null`. Pola list pozostają tablicami. W `browser_open` pomocniczy odczyt HTTP i renderowanie działają równolegle. Odczyt HTTP sprawdza adres przed każdym przekierowaniem i ma wspólny limit czasu.

Podczas restartu odczyt zdrowia zwrócił HTTP 502 po 8,68 s. Po zwiększeniu czasu ponowień do 20 s test na osobnej instancji Caddy z opóźnionym startem backendu zakończył GET kodem 200 po 11,53 s. POST przy niedostępnym backendzie natychmiast zwrócił 502. Klient musi mieć odpowiednio długi limit czasu.

## Iteracja 7 — rozróżnianie procedur i nazw skilli

Wspólny mechanizm konsoli i MCP uwzględnia najdłuższą nazwę w miejscu jej wystąpienia. Przy zainstalowanych `api`, `api-client` i `api-client-v2` żądanie `api-client-v3` pozostaje bez wyniku. Osobne wskazanie dwóch procedur nadal wymaga wyboru.

Dla sześciu rodzajów procedur rozpoznawanych w metadanych rekomendacja uwzględnia obiekt i czynność. Wyszukiwarka może pokazać procedurę kompresji zdjęć podczas szukania obrotu zdjęcia, ale sam wspólny obiekt nie wystarcza do automatycznego wyboru. Jawna nazwa ma pierwszeństwo. To lokalne reguły językowe, których zakres ogranicza słownik.

W `console/` uruchom `npm run eval:skills` oraz `npm run eval:transfer`. W pierwszym zestawie 72 pytań pozostało 46 poprawnych wyborów na 48 jednoznacznych próśb i jedna błędna decyzja na 12 niejednoznacznych. W drugim teście pierwotna próba i dodatkowe przykłady służyły do strojenia. Łącznie 24 poprawne wybory na 24 obsługiwane prośby oraz 16 wstrzymań na 16 nieobsługiwanych.

Na osobnym katalogu i 24 nowych przykładach przygotowanych po zmianach wynik poprawił się z 6 do 9 poprawnych decyzji na 12 obsługiwanych próśb. Błędne wybory dla 12 pozostałych spadły z 1 do 0. Ten zestaw od teraz służy do regresji. Dalsza ocena wymaga nowych danych, szczególnie przykładów z wieloma podobnymi procedurami w jednym katalogu. Wszystkie trzy pomiary dotyczą wyboru, nie wykonania przez model.

### Otwarta karta po wdrożeniu konsoli

Caddy ponawia także GET i HEAD dla `/assets/*`. Podczas restartu kontrola zdrowia zakończyła się HTTP 200 po 11,1 s. W trakcie zmiany wersji z cfae6ae4 zachowano na hoście osobną kopię publicznych JS i CSS dla otwartych kart. Aplikacja przy włączonym autoupdate obsługuje nazwane skrótem pliki JS i CSS z poprzedniej wersji, jeżeli nadal jest na dysku. Pliki bieżące mają pierwszeństwo. Brak pliku w obu wersjach powoduje HTTP 404 bez buforowania. Nie należy zwracać dokumentu HTML do importu modułu.

Test `node --import tsx tests/previous-assets.test.ts` w katalogu `console/` sprawdza pierwszeństwo plików, stary moduł, HEAD dla CSS i brakujące zasoby. W przeglądarce przy błędzie ładowania sekcji pozostaje nawigacja oraz przycisk przeładowania. Użytkownik sam decyduje o przeładowaniu, gdyż sesja konsoli jest przechowywana w pamięci.

## Iteracja 8 — współbieżne przejęcie zadania

W serwerze wbudowanym w konsolę odczytaj `updatedAt` z `task_list` z parametrem `detail: full` i przekaż tę samą wartość jako `expectedUpdatedAt` w `task_update`. Sprawdzenie i zapis odbywają się pod jedną blokadą. Jeśli inna sesja już zmieniła zadanie, narzędzie zwraca `TASK_CONFLICT`, a PATCH w API konsoli zwraca HTTP 409. Przed kolejną decyzją przeczytaj aktualny stan, w tym notatkę i dowód wykonania. Konsola przekazuje wersję automatycznie. Starszy klient pomijający pole nadal może nadpisać zmiany. Kontrola wersji nie zastępuje uprawnień ani dzierżawy.

W `console/` uruchom `npm run eval:handoff`. Dwa osobne procesy MCP przez stdio równolegle zgłaszają się po jeden rekord. Test przerywa zwycięski proces po zapisie wyniku w katalogu tymczasowym i czeka na zamknięcie transportu. Drugi agent przejmuje zadanie. Osobny klient recenzenta weryfikuje plik, zatwierdza wynik i ponawia ten sam zapis. Test wymaga jednego zwycięzcy i jednej decyzji. Notatka w scenariuszu zawiera właściciela, poprzednika, termin, dowód oraz decyzję. Przejęcie inicjuje klient testowy po potwierdzonej awarii. Termin jest metadanymi scenariusza.

`node --import tsx tests/task-conflict.test.ts` sprawdza konflikt przez lokalne API, walidację, brak nadpisania i zgodność z klientem bez kontroli wersji.

Test powtarza odczyt `task_list` z identycznymi argumentami po konflikcie i odczyt `handover_list` po zapisie przez inną sesję. Obydwie listy omijają pamięć podręczną odpowiedzi sesji. Skrócona lista zadań nadal zawiera tylko identyfikator, tytuł i status.

### Ciągłość konsoli po aktualizacji hosta

Timer opisany w [scripts/host](../scripts/host/README.md) co minutę kopiuje
publiczne moduły JS i CSS potwierdzonego wydania. Caddy obsługuje je także
podczas restartu procesu konsoli. Pliki wycofane pozostają dostępne przez
siedem dni od wykrycia zmiany. Przywrócenie wydania zeruje ten okres.
Kontrola po przełączeniu hosta potwierdziła zgodność 113 plików przez HTTPS
i import obu wersji AgentCollaborationView w Chromium. Testy lokalne obejmują
też zmianę wydania, odmowę publikacji i powrót do wcześniejszej wersji.

#### Odporność wbudowanego aktualizatora konsoli

Gdy plik `state.json` zniknie lub zawiera niepełny zapis, aktualizator
sprawdza cel dowiązania `current`. Jeżeli wskazuje już żądaną wersję,
zachowuje ją bez ponownego budowania. Potwierdzenie rozruchu oczekującej
wersji nadal należy do `markBooted()`.

Aktualizator sprawdza zdrowie kandydata w katalogu tymczasowym i ponownie
odczytuje `current` przed zastąpieniem zapisanej kopii. Test w katalogu
`console/` uruchamia się przez `node --import tsx tests/restart-continuity.test.ts`.
Obejmuje uszkodzony stan, zmianę dowiązania podczas budowania, nieudaną
kompilację, odpowiedź 500 i błąd zamiany dowiązania. Gdy host używa oddzielnego
procesu do instalacji wydań, trzeba niezależnie sprawdzić jego zachowanie.

### Etap 5. Równoczesne odczyty katalogu

W katalogu console uruchom `node --import tsx tests/catalog-snapshot.test.ts`
oraz `node --import tsx scripts/agent-ux-bench.mts --catalog-burst`.
Dziesięć równoczesnych odczytów definicji o tej samej sygnaturze wywoływało
dziesięć przebudów. Po zmianie wystarcza jedna. Makra i dynamiczne narzędzia
mostów omijają pamięć podręczną. Historia, reguły i statystyki nadal są
pobierane osobno. Test obejmuje też przerwanie pierwszego żądania i zmianę
sygnatury w trakcie budowy definicji.

Pomiar lokalny 2026-12-20 na pustym profilu testowym zwrócił 382 narzędzia
w każdej z pięciu odpowiedzi równoległych (1410–2274 ms). W osobnym przebiegu
`--catalog-only` pierwszy odczyt trwał 1335 ms, a dla 30 rozgrzanych odczytów
mediana wyniosła 187 ms i p95 278 ms. Przy równoległych testach na hoście
p95 wyniosło 1285 ms. Wyniki nie opisują obciążenia produkcji.

### Etap 7. Dowód w cytacie RAG

Test `node --import tsx tests/rag-index-integrity.test.ts` z katalogu
console odtwarza przypadek, w którym właściwy plik zajmował pierwsze
miejsce, ale zwrócone 700 znaków nie zawierało szukanej stałej. Po zmianie
pytanie po angielsku zwraca fragment z wartością MAX_RETRY_ATTEMPTS,
a pytanie po polsku zwraca termin 21 dni. Test sprawdza również źródło,
zakres wierszy, granice kolekcji i brak trafień dla pytania o Księżyc.
To pomiar cytatów. Nie ocenia odpowiedzi generowanych przez dostawcę LLM.

Wynik z 2026-12-20 dla `node --import tsx scripts/memory-recall-eval.mts --gate --no-json`
na 406 plikach i 5588 fragmentach wyniósł 67,5% recall@1 oraz 87,5% recall@5.
Mediana czasu wyszukiwania wyniosła 120,842 ms, a p95 164,06 ms.
Wszystkie cztery progi przeszły bez zmiany zestawu pytań.

### Etap 7. Liczba wywołań dostawcy

W katalogu console uruchom `node --import tsx tests/inference-retry.test.ts`.
Serwer HTTP na 127.0.0.1 rejestruje każde odebrane żądanie z routera
zgodnego z OpenAI. Przed zmianą HTTP 400 dla błędnego modelu powodował dwa
żądania w trybie JSON. Po zmianie 400 i 422 dla błędnego modelu, 429, 500,
502, 503 oraz brak odpowiedzi po odebraniu całego żądania dają po jednym
POST. Tylko jawne odrzucenie formatu przez 400 lub 422 pozwala na jedną
próbę bez response_format w ramach pierwotnego limitu czasu.
Test potwierdza liczbę wywołań i odczyt zużycia tokenów z odpowiedzi
serwera zastępczego. Nie mierzy rozliczeń zewnętrznego dostawcy.

Ten sam test uruchamia SDK Gemini z lokalną atrapą funkcji `fetch`.
Dla czatu oraz JSON ze schematem sprawdza anulowanie przed wysyłką
(zero wywołań), anulowanie w toku, przekroczenie limitu czasu oraz
HTTP 429 i 503 (po jednym wywołaniu). Sprawdza też poprawną odpowiedź
i liczbę tokenów w czacie. Anulowanie zatrzymuje oczekiwanie klienta.
Dostawca może nadal przetwarzać przyjęte żądanie.

### Etap 7. Źródła w pakiecie agenta

Odpowiedź `context_optimizer` dla `action=pack` zawiera pole `rag`.
Agent może użyć liczb `retrieved` i `included` do rozróżnienia trafień
wyszukiwarki od cytatów faktycznie dostarczonych w pakiecie.

| status | Interpretacja |
|---|---|
| included | Pakiet zawiera co najmniej jeden cytat z zakresem wierszy fragmentu. |
| excluded | Wyszukiwarka zwróciła trafienia, ale selekcja lub limit pakietu je pominęły. |
| no_match | Indeks zawiera fragmenty, ale zapytanie nie zwróciło trafień. |
| empty_index | W indeksie nie ma fragmentów do przeszukania. |
| unavailable | Odczyt nie powiódł się. Pole retrieved ma wartość null. |

Przy braku cytatów agent powinien wskazać brak potwierdzenia w RAG.
Może korzystać z innych źródeł, podając ich pochodzenie. Samo trafienie
nie dowodzi odpowiedzi na pytanie. Test `node --import tsx tests/context-optimizer.test.ts`
w katalogu console sprawdza pięć stanów, zachowanie notatki przy awarii
indeksu oraz zgodność rozpoznawania słowa maximum i identyfikatora MAX.

### Dobór skilli przy podobnych procedurach

W katalogu console uruchom `npm run eval:skills` i `npm run eval:transfer`.
Przy wspólnych słowach domenowych dwie procedury potrafiły uzyskać 0,99
za różne operacje. Przy rozpoznanej czynności procedura dotycząca innej
operacji ma teraz ograniczony wynik. Automatyczny wybór wstrzymuje się
przy kilku rozpoznanych procedurach i wybranych formach zakazu PL/EN.
Reguły nie rozpoznają wszystkich parafraz ani złożonej negacji.

Na 72 przykładach regresyjnych poprawny wybór wzrósł z 46 do 48 na 48,
a liczba błędnych wyborów dla pytań niejednoznacznych spadła z 1 do 0.
Próba related obejmuje 26 przykładów używanych podczas projektowania.
Na osobnej próbie neighbors z sześcioma innymi procedurami i 24 pytaniami
porównano wersję 882e8b5a ze zmianą. Poprawne wybory dla obsługiwanych zadań
wzrosły z 6 do 10 na 12. Błędne wybory w całej próbce spadły z 9 do 0.
Bez wyboru pozostały nocna kopia i sprawdzenie sumy kontrolnej. To dane
syntetyczne. Kolejne zmiany wymagają nowej próby do oceny generalizacji.

### Aktualność faktów przy współpracy agentów

Testy `node --import tsx tests/state.test.ts` oraz
`node --import tsx tests/context-optimizer.test.ts` w katalogu console
obejmują równoczesny zapis tej samej informacji pod różnymi kluczami,
sprzeczne zapisy i powrót do wartości pierwotnej. Kolejne wersje A → B → A
pozostają czytelne w historii. W pakiecie agenta pojawia się aktualna wersja.
Tagi fact i verified nie przywracają wycofanych faktów.

Wspólna blokada zapisów obejmuje scalanie, zmianę wskazań supersededBy,
usuwanie i zastępowanie całego zbioru. Ogranicza przepustowość równoczesnych
zapisów w jednym magazynie. Nie zapewnia transakcyjności wielu plików
w razie nagłego zatrzymania procesu. Dodatkowy test na czterech lokalnych
procesach z osobnymi kluczami zwrócił jeden wpis i zachował czterech autorów.

### Odzyskanie po przerwaniu zmiany faktu

Przed zapisem sprzecznej informacji magazyn tworzy plik
`.pending-supersession` z kluczem docelowym, znacznikiem czasu nowej wersji
i kluczami zastępowanych wpisów. Nie kopiuje treści notatek. Zmiana
nazwy pliku docelowego wyznacza moment zatwierdzenia. Przy ponownym
otwarciu, odczycie lub zapisie magazyn sprawdza przerwaną operację
pod blokadą zapisów. Jeśli brakuje zatwierdzonej wersji, pozostawia
poprzednie wpisy aktywne. Jeśli wersja istnieje, uzupełnia brakujące
powiązania i usuwa plik pomocniczy.

W katalogu console test `node --import tsx tests/state.test.ts`
przerywa osobny proces przed i po zmianie nazwy oraz po powiązaniu
starszego rekordu. Każdy wariant ma zwrócić dokładnie jeden aktywny
fakt i zachować historię. Test dotyczy zakończenia procesu podczas
zapisu sprzecznych faktów. Nie sprawdza zaniku zasilania ani przerwania
pełnego importu przez replaceAll.

### Współbieżne odczyty notatek

Żądania `memory_list` w obrębie jednej instancji magazynu mogą dołączyć do
trwającego skanowania katalogu. Po zakończeniu skanowania nowe żądania
rozpoczynają własny odczyt. Zmiana katalogu podczas odczytu lub wykrycie
niezakończonego zapisu wymusza ponowne odczytanie notatek pod blokadą.
Każdy odbiorca filtruje własną listę i dostaje osobne kopie rekordów, tagów
i autorów.

W katalogu `console/` test `node --import tsx tests/state.test.ts` sprawdza
jeden skan dla 50 równoległych odczytów, niezależność wyników, zapis z innej
instancji podczas skanowania i ponowienie po błędzie. Lokalna próba z 20
notatkami dała 10 skanów zamiast 500 w dziesięciu seriach po 50 wywołań.
Czas odpowiedzi całego serwera mierzy osobno `npm run bench:server`.

### Odzyskanie magazynu notatek po przerwanym imporcie

Przy odtwarzaniu migawki `MemoryStore.replaceAll` przygotowuje pełny zestaw
plików i manifest w prywatnym katalogu na tym samym systemie plików.
Wymaga to miejsca na dodatkową kopię importowanych notatek. Niepoprawny
klucz, powtórzenie klucza lub kolizja z katalogiem zatrzymują import przed
zmianą aktywnego zbioru. Pusta lista oznacza celowe opróżnienie pamięci.

Zatwierdzenie następuje przez zmianę nazwy katalogu na
`.memory-restore-ready`. Po przerwaniu procesu przed tym krokiem poprzedni
zbiór pozostaje aktywny. Po zatwierdzeniu magazyn kończy przenoszenie
plików i usuwanie starych notatek przy następnym dostępie. Test
`node --import tsx tests/state.test.ts` w katalogu console przerywa proces
przed zatwierdzeniem, po przeniesieniu pierwszego pliku i podczas sprzątania.
Gwarancja dotyczy notatek. Graf i skille mają odrębne etapy odtwarzania.
Nie testowano zaniku zasilania.

### Tożsamość skilli po odtworzeniu migawki

Test `node --import tsx tests/snapshot-roundtrip.ts` w katalogu console
odtwarza notatkę, relację grafu i skill, którego nazwa wyświetlana różni
się od identyfikatora katalogu. Przywracanie używa zapisanego identyfikatora,
odtwarza pola source i sourceUrl również dla wartości pustych i sprawdza,
czy kopia bezpieczeństwa pozwala cofnąć zmianę.

Skille nieobecne w migawce znikają z listy aktywnych dopiero po zapisie
wszystkich docelowych instrukcji. Operator znajdzie ich katalogi i historię
wersji w `skills/.restore-archive/<id kopii bezpieczeństwa>/<slug>/`
w podkatalogach `files` i `versions`. Archiwum wymaga miejsca na dysku
i pozostaje do ręcznego przeglądu oraz usunięcia. Załączniki nie są
automatycznie odtwarzane z archiwum. Migawka nadal odnosi się do aktywnych
instrukcji. Przywracanie trzech magazynów nie jest jedną transakcją.

### Dobór skilli do kopii zapasowych i kontroli integralności

20 grudnia porównano wersję `2b42171f` ze zmianą algorytmu w
`console/src/lib/skill-recommend.ts`. Wyszukiwanie może pokazać powiązane
zadania. Przy automatycznym wyborze agent porównuje procedury pasujące do
rozpoznanej czynności. Prośba o utworzenie sumy kontrolnej kopii nie
powinna uruchamiać tworzenia nowej kopii.

W katalogu `console` uruchom `npm run eval:skills`, `npm run eval:transfer`
i `node --import tsx tests/skill-routing.test.ts`. W próbie neighbors
trafienia wzrosły z 10 do 12 na 12 obsługiwanych próśb, a w próbie
maintenance z 11 do 14 na 14. Obie próby służyły do strojenia.
Przygotowana po zmianie próba archives obejmuje 20 poleceń PL i EN.
Trafienia wzrosły z 6 do 10 na 10 obsługiwanych próśb. Dla pozostałych
10 oba warianty wstrzymały wybór. W starszej próbie holdout nadal
pozostają trzy pominięcia. To pomiary syntetyczne. Przy następnym
strojeniu potrzebna będzie nowa próba.

### Kierunek konwersji i filtrowanie poczty

W porównaniu z `14dafbc3` trzy wcześniejsze pominięcia w próbie holdout
zostały usunięte. W próbie office na 24 polecenia PL i EN liczba trafień
wzrosła z 3 do 12 na 12 obsługiwanych zadań, a błędnych wyborów spadła
z 6 do 0. Wyrazy „rows in” w środku pytania o liczbę wierszy nie powinny
wymuszać skilla `rows-in`. Pytanie o nadawcę nie uruchamia sortowania.

W dodatkowym pomiarze administration na 16 poleceniach trafienia wzrosły
z 2 do 6 na 6 obsługiwanych próśb, a liczba błędnych wyborów spadła z 8
do 0. To test syntetyczny. Reguły rozpoznają wybrane konstrukcje PL i EN.
Uruchom `npm run eval:transfer` i `node --import tsx tests/skill-routing.test.ts`
w katalogu console. Przy kolejnym strojeniu przygotuj nową próbę.

### Katalogi źródeł po awarii i ponownej rejestracji

W widoku źródeł czas ostatniego sukcesu pochodzi z zapisanej kopii katalogu.
`lastSyncAt` opisuje próbę, także nieudaną. Wbudowane katalogi skilli
odświeżają się po starcie i sześć godzin po zakończeniu poprzedniego cyklu,
jeżeli host włączył `AGENT_ENV_SKILL_SYNC=1`. Rejestr MCP i własne źródła
wymagają ręcznego odświeżenia. Pobranie katalogu nie instaluje wszystkich
pozycji w lokalnym magazynie skilli.

W katalogu console uruchom `node --import tsx tests/external-catalog.test.ts`.
Test używa zastępczych odpowiedzi HTTP i sprawdza poprawne odświeżenie,
awarię, zachowanie ostatniej kopii, filtrowanie lokalne i ponowną rejestrację.
Opóźniona odpowiedź ze starego źródła nie może zmienić katalogu ani daty
synchronizacji nowego źródła o tym samym identyfikatorze.

### Etap 4. Polecenia z kilkoma możliwymi interpretacjami

W katalogu `console` uruchom `npm run --silent eval:usage-ambiguous`.
Zestaw `scripts/usage-ranking-ambiguous.json` zawiera 50 par PL/EN
z jednym oczekiwanym narzędziem albo wartością `null`. W obu językach
oceniamy te same zamiary, więc wyniki obejmują 50 niezależnych scenariuszy.
Suma SHA-256 została ustalona przed pierwszym pomiarem. Skrypt odrzuca
powtórzenia poleceń ze zbioru kontrolnego i treningowego po normalizacji.
Do uczenia służą wyłącznie wcześniejsze 132 przykłady. Zestaw pomiarowy
pozostaje poza strojeniem. CI sprawdza jego integralność i wykonanie pomiaru.

Wyniki z 20 grudnia 2026 dla migawki 382 narzędzi na `c1189a66`

| Język | Wariant | Pierwsze miejsce | Pierwsza trójka | Błędne sugestie |
| --- | --- | --- | --- | --- |
| PL | Statyczny | 15/40 | 24/40 | 5/10 |
| PL | Z historią | 15/40 | 24/40 | 5/10 |
| EN | Statyczny | 24/40 | 31/40 | 4/10 |
| EN | Z historią | 24/40 | 31/40 | 4/10 |

W obu wariantach trafność pierwszej trójki wyniosła 55/80 (68,75%).
Historia pomogła w próbach 19-en i 24-pl. W 11-pl i 11-en narzędzie
przywracania migawki spadło z drugiego na czwarte miejsce. Raport zawiera
kolejność dla każdego przypadku. Na podstawowym zestawie regresyjnym
`npm run eval:usage-ranking` zgłasza teraz błąd także po utracie trafienia
w pierwszej trójce lub nowej błędnej sugestii, nawet przy poprawie średniej.

Rozmiar odpowiedzi wyniósł 76 178 bajtów dla rankingu statycznego i 76 069
dla rankingu z historią. Mierzymy zwracane propozycje bez wykonywania narzędzi.
Wynik nie określa kosztu modelu ani powodzenia wykonania zadania. Zysk 0 p.p.
nie spełnia progu 5 p.p. Ustawienia produkcyjne pozostają bez zmian.

### Etap 4. Cytowane polecenia w pytaniach językowych

W katalogu `console` uruchom `node --import tsx tests/language-intent.test.ts`.
Test sprawdza 18 próśb językowych PL/EN na migawce narzędzi z historią użycia
oraz osiem poleceń tłumaczenia po dodaniu przykładowego narzędzia zewnętrznego.
Osobne przypadki sprawdzają wyszukiwanie tekstu w plikach, edycję i operacje na
zadaniach. Dla rozpoznanych pytań językowych wyszukiwarka wymaga dopasowania
specjalizacji w nazwie lub tytule narzędzia. Opis widoczny wyłącznie w polu
`description` może nie wystarczyć do znalezienia zewnętrznego tłumacza.

Powtórzenie pomiaru na zestawie z `82277836` dało 2/20 błędnych sugestii
(wcześniej 9/20), po jednej w każdym języku. Pierwsze miejsce pozostało
na poziomie 39/80, a pierwsza trójka 55/80. Na podstawowym zestawie
wynik wyniósł 181/182, 182/182 i 0/24 błędnych sugestii. To ponowny
pomiar na znanych scenariuszach. Przed decyzją o zmianie wag historii
użycia potrzebny jest jeszcze niezależny pomiar.

### Etap 4. Rozpoznawanie operacji na migawkach

W katalogu `console` uruchom `node --import tsx tests/snapshot-intent.test.ts`.
Na 28 poleceniach PL/EN pierwsze miejsce poprawiło się z 16 do 28 trafień.
Test obejmuje również negację, brak odpowiedniej operacji w profilu,
zewnętrzny katalog i odróżnienie kopii stanu MCP od kopii plików lub bazy.
Przy rozpoznanym sprawdzaniu lub wyświetlaniu migawek wyszukiwarka pomija
wbudowane narzędzia tworzenia i przywracania. To reguła wyszukiwania.
Kontrola uprawnień pozostaje w warstwie wykonawczej.

Na znanym zestawie `npm run --silent eval:usage-ambiguous` pierwszy wynik
był poprawny w 41/80 przypadkach dla obu strategii. W pierwszej trójce
ranking statyczny uzyskał 55/80, a ranking z historią 57/80 bez utraty
wcześniejszych trafień. Oba warianty błędnie zasugerowały narzędzie w 2/20
przypadków. Zysk 2,5 p.p. jest poniżej progu 5 p.p. W zestawie podstawowym
pozostało 181/182 trafień na pierwszym miejscu, 182/182 w pierwszej trójce
oraz 0/24 błędnych sugestii.

### Etap 6. Przekazywanie pracy w trybie sekwencyjnym

W `console/tests/agent-control-suite.ts` testy 77–79 sprawdzają kolejność
dostaw, ponowienie wyniku, ponowne otwarcie magazynu, zmianę zadania przy
starcie i odczyt tablicy po zapisie przez inną sesję. Uruchamia je
`node --import tsx tests/self-improvement.test.ts` w katalogu `console`.
Osobno `npm run eval:handoff` sprawdza awarię procesu i przejęcie zadania.

W trybie `sequential` magazyn zapisuje polecenia oczekujące poza skrzynkami
agentów. Wynik poprzedniego etapu i wydanie następnego polecenia trafiają
do jednego zapisu pod blokadą. Powtórzenie wyniku dla tego samego identyfikatora
zwraca zapisany wynik. Nie rozsyła pracy ponownie. Tablica zespołu pokazuje
do 500 poleceń tego zespołu, także po 501 nowszych poleceniach innych agentów.
Zgłoszony błąd zatrzymuje sekwencję. Brak odpowiedzi pozostawia ją w toku.
Odzyskanie po utracie agenta wymaga odrębnej decyzji o przejęciu pracy.

### Etap 6. Dzienne limity agentów po rotacji historii

W teście z 300 wpisami cztery kolejne zapisy innego agenta usuwają
szczegóły trzech zadań i trzech kosztów. Po każdym otwarciu magazynów
liczniki nadal pokazują 3 zadania i 0,75 USD. Następnego dnia UTC oba
wracają do zera. Test w `console/tests/agent-control-suite.ts` sprawdza też
zachowanie pięciu równoczesnych zapisów kosztów. Test R155 sprawdza odmowę
wykonania narzędzia przy nieczytelnym pliku kosztów i powrót po jego naprawie.
Kontrola przed wywołaniem nie rezerwuje budżetu dla równoległych operacji.

### Etap 6. Rezerwacje dla płatnych narzędzi

Przed wywołaniem płatnego narzędzia MCP rezerwuje maksymalną kwotę
w pasujących budżetach agenta, zadania, uruchomienia i projektu. Test
`console/tests/token-budget.test.ts` uruchamia równocześnie dwa zgłoszenia
po 0,05 USD dla projektu z limitem 0,05 USD. Przechodzi tylko jedno.
Odpowiedź 402 i błąd wykonania zwalniają rezerwację. Udane wywołanie
pozostawia koszt w budżecie projektu. Dzienne limity agenta z R155 są
odrębnym mechanizmem i nadal wymagają rezerwacji przy tworzeniu zadań.

### Etap 6. Przydział miejsc w dziennym limicie Dojo

Magazyn zadań sprawdza dzienny limit i zapisuje zadanie w jednej sekcji
chronionej blokadą. W teście pięciu zgłoszeń na jedno miejsce cztery
dostają odmowę. Powtórzenie przyjętego zgłoszenia zwraca istniejące zadanie.
Formularz Dojo i API obsługują przypisanie do agenta przez `accountingAgentId`.
Kontrola obejmuje też zadania z identyfikatorem agenta jako sesją. Sprawdza
dotychczasowy koszt, bez prognozowania przyszłego kosztu inferencji.

### Etap 6. Rozliczenie po przerwaniu płatnego wywołania

Lokalne polecenia `--paid-consent pending` i `--paid-consent reconcile`
pozwalają operatorowi sprawdzić otwarte rezerwacje i zapisać zweryfikowany
wynik dostawcy. Rezerwacja pozostaje w budżecie do czasu rozliczenia.
Testy w `console/tests/token-budget.test.ts` obejmują działający proces,
wpis bez PID, równoczesne potwierdzenia oraz sprzeczne decyzje.

### Etap 4. Wpływ filtrowania na trafność pierwszej trójki

Oba pomiary `npm run --silent eval:usage-ranking` i
`npm run --silent eval:usage-ambiguous` porównują teraz tę samą listę
przed zastosowaniem progu i po nim. Pole `top3BeforeCutoff` podaje liczbę
trafień przed filtrowaniem. `lostToCutoff` i `gainedFromCutoff` liczą osobno
straty i zyski dla poszczególnych zapytań. Pomiar nie zmienia odpowiedzi MCP.

| Zestaw na katalogu 382 narzędzi z 03a9d379 | Przed progiem | Straty | Zyski | Po progu |
| --- | ---: | ---: | ---: | ---: |
| Kontrolny z historią | 182/182 | 0 | 0 | 182/182 |
| Niejednoznaczny bez historii | 55/80 | 3 | 0 | 52/80 |
| Niejednoznaczny z historią | 57/80 | 3 | 0 | 54/80 |

Zysk z historii wynosi 2,5 punktu procentowego przy celu 5 punktów.
Próba zachowania dodatkowych narzędzi odczytu dla zapytań wielowyrazowych
zwiększyła rozmiar odpowiedzi na zestawie niejednoznacznym z 37 709 do
38 425 bajtów bez poprawy trafności. Reguła nie weszła do produkcji.
Kolejne warianty należy opracowywać na odrębnych przykładach treningowych.

### Etap 4. Wyszukiwanie po identyfikatorze i prognozy

Na migawce 382 narzędzi dwa identyfikatory zawierające słowo
`forecast` trafiały do filtra pogodowego. Wyszukiwanie sprawdza teraz
pełny identyfikator w katalogu dostępnym dla wybranej grupy przed analizą
języka. Zwykła nazwa oraz nazwa w znakach kodu wskazują właściwe narzędzie
w 382 przypadkach na 382, także przy włączonym rankingu z historią.

Test `node --import tsx tests/language-intent.test.ts` w katalogu `console`
sprawdza też prognozy budżetu i kosztów w sześciu językach, z dołączoną
usługą pogodową i bez niej. Testy bramy MCP obejmują identyfikator
`budget_forecast` i polskie pytanie o prognozę kosztów projektu.
Wynik testu nazw nie mierzy trafności zapytań niejednoznacznych.

### Etap 2. Wersje skilli i równoległe rozliczanie wyników

Dojo i narzędzie `trace_optimize_prompt` stosują te same reguły doboru.
Wyłączenie automatycznego wyboru zachowuje ręcznie wskazaną wersję.
Przed użyciem automatycznie wybranego skilla zadanie ponownie sprawdza,
czy wersja nadal ma zatwierdzenie. Podgląd wersji skilla wczytanego z dysku
nie tworzy pliku migawki. Identyfikator `v1junk` nie wskazuje na `v1`.

W teście równoległym dwie instancje usługi dostały te same pięć wyników.
Przed poprawką obie zgłaszały przyjęcie wszystkich wyników. Po objęciu
blokadą odczytu, aktualizacji liczników i zapisu rejestru test potwierdza
pięć przyjętych wyników, pięć duplikatów i jedno zdarzenie zatwierdzenia.
Odtworzenie historii wykorzystuje jeden odczyt rejestru dla całej serii.
Po przerwaniu zapisu następny wpis zaczyna się od nowej linii, dzięki czemu
pozostaje czytelny. Uszkodzony wpis z rozpoznanym identyfikatorem skilla
unieważnia wcześniejsze zatwierdzenie przy odczycie rejestru.

Testy w katalogu `console` uruchamiają polecenia
`node --import tsx tests/skill-gate.test.ts` i
`node --import tsx tests/skill-routing.test.ts`.

### Etap 2. Odtwarzanie wyników po uszkodzeniu wpisu oceny

Raport odczytuje także historię wykonań. Przy uszkodzonym ostatnim wpisie
z rozpoznanym identyfikatorem skilla pięć wcześniejszych sukcesów wystarczało
do ponownego zatwierdzenia po samym odczycie raportu. Testy `skill-gate`
i `console-views` sprawdzają teraz powtarzane odczyty przez MCP i HTTP.
Raport wskazuje uszkodzone wpisy w `damagedSkillSlugs`. Dopiero ponowna
rejestracja rozpoczyna ocenę od zera. Wyniki sprzed naprawy są pomijane.

Widok oceny rozróżnia takie wpisy i skille zainstalowane poza rejestrem.
Lista instalacji wymaga dostępu do katalogu skilli. Brak tego uprawnienia
nie blokuje odczytu samego raportu przez użytkownika z dostępem do śladów.

### Etap 6. Limity w jednej odpowiedzi modelu

W teście lokalnym model zwrócił trzy wywołania przy limicie jednego.
Przed poprawką Dojo wykonywało trzy, po poprawce wykonuje jedno.
Testy obejmują też wyczerpanie tokenów i czasu. Ocena skilla odróżnia
te przyczyny od błędów narzędzi i zachowuje łączny koszt sesji.

### Etap 7. Numery wierszy po zmianie źródła

Po dodaniu dwóch pustych wierszy na początku dokumentu ponowne indeksowanie
przesuwa cytat w pakiecie agenta z L1–L2 na L3–L4. Starsze wpisy wymagają
ponownego indeksowania ze źródła. Filtr rozszerzeń obowiązuje także wtedy,
gdy podano ścieżkę jednego pliku. Przypadki obejmują testy
`rag-index-integrity.test.ts` i `context-optimizer.test.ts`.

Pomiar z 20 grudnia na 431 plikach i 5901 fragmentach przeszedł cztery
progi stałego zestawu pytań. Recall@1 wyniósł 67,5%, recall@5 87,5%,
mediana 100,445 ms i p95 115,487 ms.

### Etap 7. Ochrona kolekcji RAG przy usuwaniu

Test API w lokalnym katalogu tymczasowym potwierdził, że usunięcie
`!!!` usuwało dokument z `default`. Po zmianie API zwraca HTTP 400,
a jawne usunięcie `default` nadal działa. Do usuwania należy przekazać
identyfikator z listy kolekcji. W wyszukiwaniu pominięcie pola
`collection` przeszukuje wszystkie kolekcje, a pusty filtr jest błędem.

### Etap 7. Odświeżanie indeksu i współbieżne wyszukiwanie

Test `rag-index-integrity.test.ts` obejmuje atomową podmianę pliku z tym
samym czasem modyfikacji i rozmiarem, odczyt po błędzie i osobne wyniki
dla różnych kolekcji. Współbieżne zapytania współdzielą odczyt indeksu.
Statystyki BM25 dla kolekcji są wyliczane w ramach każdego zapytania.

20 grudnia na kopii indeksu z 4444 fragmentami porównano 60 par zapytań
w jednym procesie, na przemian zaczynając od starej i nowej wersji.
Odpowiedzi były identyczne. Mediana po rozgrzaniu spadła z 46,25 do
26,39 ms, a p95 z 94,00 do 67,39 ms. Wynik zależy od obciążenia hosta.
Na stałym zestawie pytań dla 5938 fragmentów recall@1 wyniósł 67,5%,
recall@5 87,5%. Przeszły wszystkie cztery progi.

### Etap 5. Koszt maskowania danych katalogu

Aktualizator wdrożył db3aebe2. W czasie aktualizacji 167 kontroli zdrowia
zwróciło HTTP 200, a 334 odczyty dwóch wersji modułu współpracy były zgodne
z plikami na hoście. Po przełączeniu sprawdzono 61 plików JS i CSS oraz
import trzech wersji modułu w Chromium. Testy serwera i konsoli przeszły.
Przypadek katalogu tylko do odczytu uruchomiono dodatkowo jako użytkownik
bez uprawnień administratora.

Na db3aebe2 wszystkie 30 odczytów zwróciło 382 narzędzia, ale p95 wyniosło
4929 ms. Maskowanie sekretów przeglądało środowisko procesu dla każdego
napisu. Test `tests/catalog-snapshot.test.ts` wymaga jednego odczytu listy
zmiennych dla całej odpowiedzi i wykrycia zmiany klucza przy kolejnym żądaniu.
Po poprawce lokalny `--catalog-only` dał 2187 ms dla pierwszego odczytu
i p95 934 ms dla 30 rozgrzanych odczytów. Wymaga powtórzenia na produkcji.

### Etap 5. Maskowanie odpowiedzi MCP

Testy `agent-env-mcp-server/scripts/redaction.test.mjs` i
`console/tests/catalog-snapshot.test.ts` obejmują zmianę klucza między
odpowiedziami, wspólny prefiks sekretów i zapis w tekście JSON.
W osobnym serwerze sześć lokalnych par pomiarów dla syntetycznej odpowiedzi
z 382 narzędziami dało medianę 1299 ms przed zmianą i 56 ms po zmianie.
Mierzono samo maskowanie. Testy używają wyłącznie przykładowych wartości.

### Etap 3. Równoczesne odświeżanie katalogu skilli

Dwa procesy mogą pobrać tę samą wersję katalogu do odświeżenia.
Pierwszy udany zapis zmienia identyfikator kopii. Spóźniona odpowiedź
korzysta z aktualnej kopii i pozostawia jej status bez zmian.
Starsze pliki bez identyfikatora pozostają czytelne. Lista źródeł
i wyszukiwarka korzystają z tej samej walidacji kopii.

Test `tests/external-catalog.test.ts` wykorzystuje dwie instancje magazynu
i kontroluje kolejność odpowiedzi. Obejmuje spóźniony sukces i błąd,
awarię bez równoległego sukcesu, status narzędzia `skill_sync`
i niepoprawne metadane. Odświeżenie katalogu nie instaluje instrukcji.

### Etap 2. Ocena po zapisaniu nowej wersji

Przyjęcie propozycji zmiany skilla z refleksji rejestruje wersję do oceny.
Raport i zapis nowego wyniku sprawdzają wersję już śledzonego skilla
także po przerwaniu procesu między zapisem a rejestracją. Test
`tests/skill-gate.test.ts` obejmuje przypisanie wersji do starszego wpisu,
zapis v2 i v3 poza rejestrem i spóźniony wynik v2. W Chromium po zmianie
z v1 na v2 historia poprzedniej wersji zniknęła z bieżącego zestawienia.
Progi zatwierdzania pozostają bez zmian.

### Etap 6. Ponowienie decyzji dotyczącej refleksji

Sprawdzenie decyzji i jej wykonanie odbywają się pod blokadą magazynu
refleksji. Ponowienie zapisanej decyzji zwraca bieżący raport i identyfikator
pierwotnie zastosowanej wersji. Sprzeczna decyzja zwraca HTTP 409.
Testy w `tests/self-improvement.test.ts` obejmują równoczesne zatwierdzenie,
odrzucenie, ponowienie po ręcznej edycji oraz błąd przed zapisem. W Chromium
po konflikcie konsola odświeżyła raport i usunęła przyciski decyzji.
Blokada nie zapewnia transakcji obejmującej skille, pamięć, graf i raport
przy przerwaniu procesu między zapisami.

Po zapisaniu skilla lub wpisu pamięci raport przechowuje identyfikator celu,
wersję i autora w `pendingEffects`. Do czasu ukończenia aktualizacji grafu
i ewentualnej rejestracji kandydata konsola pozwala ponowić operację.
Odrzucenie zwraca HTTP 409. Test wymusza błąd grafu dla obu typów propozycji
i sprawdza, czy ponowienie zachowuje późniejsze edycje operatora.

Przy limicie 500 raportów usuwany jest najstarszy raport bez oczekujących
`pendingEffects`. Gdy wszystkie miejsca zajmują niedokończone zapisy,
utworzenie raportu zwraca błąd i zachowuje dotychczasowe dane. Dokończenie
jednej z operacji przywraca możliwość zapisania nowego raportu.

Przed zmianą pliku magazyn pod blokadą zapisuje w raporcie `preparedWrite`.
Po przerwaniu operacji ponowienie sprawdza zapisaną wersję skilla lub
znacznik operacji we wpisie pamięci. Gdy brakuje pliku wersji, a `SKILL.md`
jest zgodny z planowanym zapisem co do bajtu, ponowienie odtwarza wersję
bez zmiany daty skilla. Zmiana celu bez potwierdzenia zapisu zatrzymuje
ponowienie do ręcznej weryfikacji. Retencja chroni też `preparedWrite`.
Test API symuluje utratę wyniku obu zapisów, brak pliku wersji, ręczne
edycje i niedostępność grafu.


W lokalnym teście trzech procesów pierwszy zakończył się po zapisie skilla,
drugi po zapisie notatki. Trzeci odzyskał stan, zachował ręczne edycje obu
celów, odrzucił sprzeczne decyzje kodem 409 i zwrócił wersje `v1` i `memory`.

Nowy plik powstaje przez przeniesienie pliku tymczasowego z tego samego
katalogu. Magazyn tworzy go przed zapisem `preparedWrite`. Jeżeli przy
ponowieniu brakuje zarówno pliku docelowego, jak i tymczasowego, API zwraca
HTTP 409 z kodem `REFLECTION_TARGET_CHANGED`. Chroni to usunięcia wykonane
przez operatora. Starsze przerwane operacje bez takiego pliku wymagają
weryfikacji ręcznej. W teście procesowym po przerwaniu obu operacji przed
przeniesieniem następny proces odzyskał blokady i dokończył oba zapisy.
Test API obejmuje też usunięcie skilla i wpisu pamięci przed ponowieniem.

### Etap 7. Pojemność indeksu oceny RAG

CI dla `63d35b81` i `ca1f55b7` przerwało budowę powyżej 6000 fragmentów.
Na `72d1962d` zliczono 6032 fragmenty. Próba zwiększenia rozmiaru wszystkich
fragmentów do 1400 znaków dała 60% trafień na pierwszym miejscu, poniżej
wymaganych 65%. W ocenie grupujemy więc tylko dane JSON po 3000 znaków,
pozostawiając domyślny podział kodu, dokumentacji i notatek. Na 438 plikach
indeks miał 5859 fragmentów. Po wyłączeniu metadanych zrzutów przez
`8fec7217` test objął 437 plików i 5847 fragmentów. W obu pomiarach na tych
samych 40 pytaniach trafność wyniosła 70% w pierwszym wyniku i 87,5%
w pierwszych pięciu. Ostatnie p95 wyniosło 78,235 ms. Nie zmieniano progów
ani produkcyjnego limitu. Wymuszony błąd odczytu podczas indeksowania
potwierdził usunięcie katalogu tymczasowego również po nieudanej budowie.

### Etap 5. Czas życia definicji katalogu

Aktualizator uruchomił `c1f47fde`. SHA procesu zgadzało się ze stanem
aktualizatora. Podczas zmiany wersji 185 odczytów zdrowia zwróciło HTTP 200,
a 370 pobrań dwóch modułów współpracy było zgodnych z plikami na hoście.
Po zmianie zweryfikowano 60 plików JS i CSS, trzy importy w Chromium,
źródła skilli i trzy próby wyszukiwania. Dwie serie po 30 odczytów katalogu
zwróciły 382 narzędzia. P95 wyniosło 2965 i 2269 ms. W drugiej serii
najwolniejsze odpowiedzi wystąpiły po wygaśnięciu definicji.

Przy aktywnym przeglądaniu każde trafienie wydłuża ważność definicji
do 10 sekund od odczytu, maksymalnie do 60 sekund od utworzenia.
Test z kontrolowanym zegarem sprawdza obie granice. Zmiana klucza,
makra i mostki nadal unieważniają wpis. Historia i polityki są pobierane
osobno. Lokalny test 30 odczytów z odstępem 500 ms po każdej odpowiedzi
dał p95 556,5 ms przed zmianą i 204,6 ms po zmianie. Pierwsze odczyty
wyniosły odpowiednio 1359,1 i 1121,6 ms. Pomiar produkcyjny po wdrożeniu
pozostaje do powtórzenia.

### Etap 2. Nazwa skilla w opisie i w poleceniu

Wyszukiwarka nadal pokazuje procedurę wymienioną po nazwie. Automatyczny
wybór przy dokładnej nazwie wymaga samego identyfikatora lub rozpoznanego
polecenia użycia. Dwie nazwy i niejednoznaczne odwołania wstrzymują wybór.
Dotyczy to wspólnej funkcji konsoli i MCP. Ręczne wskazanie wersji pozostaje
dostępne. Reguły PL i EN mogą pominąć nietypowe sformułowania.

Porównanie z `5e3a7770` w `npm run eval:transfer` objęło cztery nowe
zestawy regresyjne (delivery, media, museum, garden). Na 80 poleceniach
liczba błędnych wyborów spadła z 53 do 0, przy 20 poprawnych wyborach w obu
wariantach. Próby te służyły do strojenia. W osobnej próbie events na 20
nowych poleceniach oba warianty trafiły 8 razy na 8 próśb o użycie,
a liczba błędnych wyborów spadła z 10 do 0. To wyniki syntetyczne.

W `npm run eval:skills` zachowano 48/48 trafień i 24/24 wstrzymań.
`node --import tsx tests/skill-gate.test.ts` sprawdza na zatwierdzonym
skillu zarówno dobór przez serwer, jak i brak rekomendacji w wyniku
`trace_optimize_prompt`. Test `tests/skill-routing.test.ts` sprawdza
wyszukiwanie i wybór przy różnych zapisach numeru wersji.

#### Pytania i cytowane polecenia

Dla dokładnej nazwy skilla wyszukiwarka nadal pokazuje dopasowanie, gdy
użytkownik cytuje polecenie albo pyta o jego wcześniejsze wykonanie.
Automatyczny wybór rozróżnia „Co oznacza «użyj parcel-label»?” oraz
„Użyj «parcel-label» do przygotowania etykiet”. W pierwszym przypadku
wstrzymuje rekomendację. W drugim nadal może zaproponować zatwierdzoną
wersję. Reguła rozpoznaje wybrane konstrukcje PL i EN. Nietypowa prośba
zakończona pytajnikiem może wymagać jawnego wskazania skilla.

W porównaniu z `4c7e1622` na nowych przykładach regresyjnych liczba
niepożądanych wyborów spadła z 16 do 0. Obie wersje zachowały 8/8
bezpośrednich próśb. To próba używana przy tworzeniu reguł. Wynik osobnego
zestawu `npm run eval:skills` pozostał taki sam (48/48 wyborów, 24/24
wstrzymań). Test `tests/skill-gate.test.ts` sprawdza też, czy cytat nie
wprowadza rekomendacji do zoptymalizowanego promptu.

### Etap 6. Usuwanie zadania po przejęciu przez innego agenta

W konsoli i wbudowanym serwerze MCP `task_remove` przyjmuje
`expectedUpdatedAt` z `task_list` w trybie `detail: full`. W REST przekaż
tę wartość jako parametr zapytania `DELETE /api/tasks/:id`. Konsola robi
to automatycznie. Sprawdzenie i usunięcie odbywają się pod blokadą zadań.
Konflikt zwraca `TASK_CONFLICT` (HTTP 409) i wymaga ponownego odczytu oraz
decyzji. Starsi klienci bez tego pola nadal usuwają bezwarunkowo.

Test `npm run eval:handoff` obejmuje próbę usunięcia zaakceptowanego wyniku
na podstawie stanu sprzed recenzji. `node --import tsx tests/task-conflict.test.ts`
sprawdza też błędny format, usunięcie aktualnej wersji, brak rekordu i starszy
protokół. W pomiarze schematów zmiana dodaje 241 tokenów do profili `full`
i `orchestrator`. Pozostałe pięć profili zachowuje dotychczasowe rozmiary.

### Etap 2 i 4. Przeplatane wyszukiwania

Przed poprawką trzy wyszukiwania dwóch klientów w różnych sesjach zostawiały
tylko jeden oczekujący wybór. Wbudowany serwer wiąże wybór z klientem i sesją
także dla globalnego rankingu. Magazyn zapisuje skrót tej pary. Dwa wywołania
HTTP bez identyfikatora sesji na tym samym tokenie nadal tworzą jeden strumień.
Klient prowadzący równoległe rozmowy na jednym tokenie powinien nadawać każdej
osobną wartość `X-MCP-Session-Id` i zachować ją przy wyborze narzędzia.

W `console` test `node --import tsx tests/usage-learning.test.ts` sprawdza
przeplatane wybory, obcy błąd, ponowne otwarcie magazynu oraz dwie sesje HTTP
na wspólnym tokenie. Oba raporty ewaluacji po zmianie są identyczne bajtowo
z raportami na 107ad515. Na podstawowym zestawie oba warianty uzyskały
181/182 na pierwszym miejscu, 182/182 w pierwszej trójce i 0/24 błędnych
sugestii. Na zestawie niejednoznacznym pierwszy wynik był trafny w 41/80
przypadków. Po odcięciu wyników pierwsza trójka zawierała poprawne
narzędzie w 52/80 przypadków bez historii i 54/80 z historią. Oba warianty
miały 2/20 błędnych sugestii. Przyrost 2,5 p.p. pozostaje poniżej progu 5 p.p.
Ewaluacja mierzy sugestie, bez uruchamiania wybranych narzędzi.

### Etap 5. Weryfikacja po aktualizacji do 107ad515

20 grudnia 2026 autoupdate zmienił wersję z c1f47fde na 107ad515.
Proces, stan aktualizatora i GitHub wskazywały ten sam commit. Wszystkie
202 odczyty health zwróciły HTTP 200. W każdej próbie porównano też dwa
starsze moduły widoku współpracy z kopiami na dysku. Wszystkie porównania
przeszły. Chromium załadował trzy wersje widoku, a 60 bieżących plików
JS i CSS było identycznych z plikami wdrożenia.

Każda seria obejmowała 30 odczytów po rozgrzaniu z przerwą 500 ms po
odpowiedzi. Katalog miał stale 382 narzędzia. P95 przed zmianą wynosiło
3543 ms, po zmianie 984 i 1130 ms. W lokalnym teście na kopii 2158 zdarzeń
bez treści żądań i identyfikatorów użytkowników pierwszy odczyt trwał
1594 ms, a p95 kolejnych 30 odczytów wynosiło 367 ms.

### Etap 3. Podgląd i instalacja zależności rejestru

Mapa DAG odczytuje graf bez instalacji. Konsola wysyła identyfikator planu
dopiero przy osobnym poleceniu instalacji. Serwer odrzuca tę operację po
zmianie wersji w rejestrze lub listy zainstalowanych zależności z planu.
Przed pierwszym zapisem sprawdza wszystkie korzenie pakietu. Brak instrukcji
i cykl kończą operację bez tworzenia zastępczych skilli. Zapis zależności
nie zastępuje lokalnej edycji powstałej po odczycie listy. Awaria dysku
podczas zapisu wielu plików nadal może wymagać ponowienia operacji.

Testy w katalogu console obejmują zmianę planu i konflikt z lokalnym zapisem
w `node --import tsx tests/skill-routing.test.ts` oraz oddzielne kliknięcia
podglądu i instalacji w `node --import tsx tests/registry-review-browser.mjs`
z Chromium.

### Etap 3. Ponowienie publikacji i konflikt z lokalną edycją

Powtórne zgłoszenie bieżącej definicji zachowuje wersję i recenzje. Przy
włączonej synchronizacji zapis sprawdza pod blokadą skilla, czy lokalne
instrukcje, opis, autor i historia nadal odpowiadają poprzedniej publikacji.
Konflikt przerywa operację przed zmianą rejestru. W przypadku niezależnej
lokalnej kopii można opublikować sam wpis z `syncToSkillStore: false`.

Plik skilla i rejestr mają osobne zapisy atomowe. Po przerwaniu między
nimi plik może zawierać nowsze instrukcje. Ponowienie tego samego zgłoszenia
uzupełnia rejestr bez tworzenia kolejnej wersji lokalnej. Test
`node --import tsx tests/skill-routing.test.ts` sprawdza przerwanie,
równoczesne publikacje, powtórzenie po recenzji i konflikt nazw.

### Etap 2. Próg przypinania narzędzi dla klienta

W trybie `caller` przypięcie osobiste wymaga osiągnięcia progu przez każde
narzędzie z osobna. W `tests/usage-learning.test.ts` po ponownym otwarciu
magazynu pierwsze narzędzie ma pięć sukcesów, drugie cztery sukcesy i błąd.
Dopiero następny sukces drugiego narzędzia pozwala je przypiąć.

Raporty globalne `eval:usage-ranking` i `eval:usage-ambiguous` po zmianie
są identyczne bajtowo z wynikami na bfba0881. Przyrost top 3 na trudniejszym
zestawie to nadal 2,5 punktu procentowego (54/80 wobec 52/80). Pomiar
globalny nie ocenia jakości personalizacji pojedynczego klienta.

### Etap 5. Wdrożenie 7d609aa3 i test otwartej karty

20 grudnia 2026 pobieranie pakietów npm dla 45845143 przerwał ECONNRESET.
Proces c4ca6471 pozostał aktywny. Po dodaniu jednego ponowienia dla błędów
sieciowych i restarcie nadzorcy aktualizator wdrożył 7d609aa3. Tym razem
instalacja przeszła przy pierwszym podejściu. Test z symulowanym zerwaniem
połączenia w `tests/restart-continuity.test.ts` sprawdza ponowienie oraz
przerwanie po drugim błędzie. Nie ponawia błędów integralności ani kompilacji.

W obu próbach wdrożenia 365 odczytów health zwróciło 200. Najdłuższy trwał
7,75 s. W otwartej karcie Chromium załadowano stare i nowe moduły widoku
współpracy i dostawców. Wszystkie 60 aktywnych plików JS i CSS zgadzało
się z wersją na dysku. W każdej serii 30 rozgrzanych odczytów katalog
zawierał 382 narzędzia. P95 wynosiło 1620 ms przed zmianą i 956 ms po niej.
Pierwszy mierzony odczyt po zmianie trwał 3183 ms poza serią rozgrzaną.

### Etap 7. Pojemność testu pamięci

CI dla 45845143 przekroczyło limit 6000 fragmentów. W teście używamy rozmiaru
1500 znaków dla raportów Markdown z console/docs/proof. Pozostałe granice,
lista plików, produkcyjny limit i progi akceptacji pozostają bez zmian.
Na 7d609aa3 z tą zmianą `node --import tsx scripts/memory-recall-eval.mts --gate --json`
objął 447 plików i 5332 fragmenty. Dla 40 zamrożonych pytań trafność top 1
wyniosła 75%, top 5 92,5%, mediana 74,385 ms i p95 85,155 ms.

### Etap 8. Zakres projektu i pomiary cykli autonomicznych

Raport analityczny bez filtra obejmuje wszystkie projekty. Z filtrem zwraca
wyłącznie zapisane rundy wskazanego projektu. Pusty raport nie zawiera
przykładowych zadań. Pole `metricSource: "simulation"` oznacza, że wykonawca
cyklu nadal modeluje czas i tokeny. Wartości niemierzone, w tym odsetek
interwencji człowieka i opóźnienie negocjacji, mają wartość `null`.

Narzędzie `orchestrator_autonomous_swarm` może wybrać domyślny projekt tylko
przy pominięciu identyfikatora. Jeśli projekt zniknął, odczyt i wszystkie
trzy akcje zwracają `PROJECT_NOT_FOUND` przed zapisem. Odpowiadające im
trasy REST zwracają HTTP 404. Powtórzony parametr filtra raportu daje HTTP 400.

W katalogu `console/` test `node --import tsx tests/swarm-analytics.test.ts`
porównuje zawartość pliku stanu po każdej odmowie. Test
`node tests/swarm-analytics-browser.mjs` z ustawionym `CHROMIUM_PATH`
sprawdza spóźnioną odpowiedź, pusty raport i blokadę przycisków po HTTP 404.

### Etap 9. Izolacja symulacji od rzeczywistej pracy

W wydaniu 0.1.74 `run_autonomous_cycle` i `renegotiate_distribution`
zapisują historię rundy. Tylko `toggle_autonomous_mode` zapisuje ustawienia.
Planowanie używa kopii aktywnych strumieni pracy. Symulacja nie tworzy uruchomień
Dojo, nie podpisuje przeglądów, nie publikuje kontraktów i nie zmienia statusu
zadań ani praw do ścieżek. Wartości czasu, tokenów i sukcesu w raporcie
z `metricSource: "simulation"` służą wyłącznie do porównania scenariuszy.

Przy przeglądzie wcześniejszych projektów sprawdź pole
`legacySimulationWorkstreamIds` w wyniku `orchestrator_autonomous_swarm`
z `operation: "status"`. Obejmuje zadania ze statusem `done`, których ostatni
identyfikator wykonania wskazuje na starszą symulację w historii lub w notatce
wygenerowanej przez symulator. Historia obejmuje do 20 rund, więc pusta lista
nie dowodzi wykonania zadania. Porównaj pliki i wyniki testów z wymaganiami,
sprawdź też kontrakty o nazwach zaczynających się od `swarm_autonomous_wave_`
oraz wpisy przeglądów `[Swarm Auto-Plan`. Sam wygenerowany wpis nie potwierdza
wykonania ani niezależnej akceptacji. Aktualizacja nie cofa ręcznych zmian.

Test integracyjny w `console/tests/self-improvement.test.ts` porównuje cały
projekt przed symulacją i po niej. Test `console/tests/swarm-analytics.test.ts`
sprawdza pojedynczego agenta bez recenzenta, zadania bez ścieżek zapisu,
pomijanie ukończonych zadań i rozpoznawanie starszych wyników. Test przeglądarkowy
sprawdza widoczność identyfikatora zadania wymagającego weryfikacji.

### Etap 5. Odzyskanie widoku po przerwanym pobieraniu modułu

W katalogu `console/` uruchom `npm run build:client`, a następnie
`node tests/view-recovery-browser.mjs` ze zmienną `CHROMIUM_PATH` wskazującą
na Chromium. Test działa lokalnie z symulowanym API. Pierwsze pobranie
modułu współpracy zwraca 502, a odczyt powiadomień zwraca niepełny raport.
Użytkownik może przejść do dziennika interakcji bez przeładowania dokumentu.
Po powrocie i ręcznym przeładowaniu widok współpracy otwiera się poprawnie.
Test sprawdza liczbę pobrań i brak nieobsłużonych wyjątków w przeglądarce.
Przyczyna historycznego błędu 502 na produkcji pozostaje niepotwierdzona.

### Etap 9. Izolacja alertów testowych od zadań

Nowy magazyn powiadomień startuje pusty. Starsze przykładowe alerty `seed:`
są odfiltrowywane. Symulacje `custom:` można zamknąć. Próba wstrzymania
zadania z takiego alertu zwraca HTTP 409, a wynik MCP zawiera `paused: false`.
Nie cofamy wcześniejszych operacji na projektach.

Dla rzeczywistego alertu zadania sprawdzamy identyfikatory projektu,
zadania, agenta i ostatniego uruchomienia pod blokadą projektu. Zmiana
przypisania unieważnia stary przycisk. Alert zadania nie anuluje ostatniego
uruchomienia. Osobna akcja dla alertu Dojo zleca anulowanie konkretnego
uruchomienia, bez modyfikowania projektów.

W katalogu `console/` test `node --import tsx tests/resource-notification-targets.test.ts`
sprawdza przypisanie, zmianę uruchomienia i ponowne kliknięcie. Test
`node tests/notification-refresh-browser.mjs` wymaga `CHROMIUM_PATH` i sprawdza,
czy przycisk jest dostępny wyłącznie przy rzeczywistym alercie.

### Etap 9. Historia Dojo i przypisywanie wyników skilli

Starszy symulator zapisywał zakończone przebiegi Dojo. Rozpoznajemy je po
łącznej zgodności sesji, tytułu, wyniku i dwóch kroków narzędziowych. Historia
Dojo zachowuje te wpisy z oznaczeniem symulacji. Lista do pomiarów pomija je
przed ograniczeniem liczby wyników. Rejestr aktywności na potrzeby limitów
pozostaje bez zmian. W odczycie produkcyjnym z 20 grudnia filtr dopasował
8 z 13 wpisów, łącznie 3380 symulowanych tokenów.

Macierz pokazuje liczbę udanych wykonań skilla na podstawie ostatnich
80 przebiegów pomiarowych. Wymaga jednoznacznego powiązania z agentem przez
identyfikator rozliczeniowy lub ostatnie uruchomienie zadania. Samo przypisanie
skilla do zadania nie nadaje poziomu kompetencji. Zmiana nie przelicza dawnych
zapisanych ocen ani nie potwierdza historycznych szkoleń.

Regresje sprawdza `node --import tsx tests/swarm-analytics.test.ts` z katalogu
`console/`. Test zawiera rzeczywisty wynik z takim samym tytułem jak symulacja,
odczyty różnych właścicieli i dwa odświeżenia macierzy.

#### Porównania przebiegów Dojo

Lista porównań zawiera 100 najnowszych przebiegów pomiarowych i dwa przykłady.
Jawnie wskazany starszy przebieg jest dołączany z tej samej historii, o ile
wciąż jest przechowywany i spełnia warunki pomiaru. Gdy wybranego wpisu
brakuje, `GET /api/dojo/compare` zwraca 404, a `dojo_compare_runs` zgłasza
błąd. Powtórzenie parametru HTTP daje 400. Konsola zachowuje ostatni wybór
również przy odwrotnej kolejności odpowiedzi. Sprawdza to test
`node tests/view-recovery-browser.mjs` po zbudowaniu klienta w `console/`.

Porównanie uwzględnia typ kroku zapisany przez wykonawcę. Pole
`"error": null` w udanym wyniku diagnostyki nie obniża oceny. Wywołanie
narzędzia i jego odpowiedź liczą się jako jedno wywołanie. Raport nie dopisuje
kosztu ani czasu oczekującemu zadaniu. Dane o RAM i cenie nadal są szacunkami.

Ranking wymaga dwóch różnych udanych przebiegów. Nie porównujemy w rankingu
wbudowanego przykładu z rzeczywistym przebiegiem ani dawnych symulacji roju.
Gdy brak rozstrzygnięcia, `winnerSlot` ma wartość `tie`, a `winnerRunId`
jest pusty. Etykieta `Not ranked` odróżnia pominięte porównanie od remisu.
Pole `rootCauseCategory` przyjmuje `unknown`, gdy historia nie ustala przyczyny.

Raport pokazuje rozpoznane zapisy pamięci, skarbca i grafu na podstawie
pomyślnych odpowiedzi narzędzi. Odczyty, błędy i nieukończone wywołania nie
tworzą wpisów. Historia przechowuje skrócone argumenty i wyniki, więc zapis
bez widocznego identyfikatora może zostać pominięty. Raport nie potwierdza
obecnej zawartości magazynu. Przypadki regresji obejmuje
`node --import tsx tests/swarm-analytics.test.ts` z katalogu `console/`.

### Weryfikacja szkolenia na podstawie wyników

`skill_matrix_auto_assign_training` rejestruje szkolenie w stanie `in_progress`.
Nie podnosi oceny ani nie rozszerza uprawnień. Przekaż identyfikator szkolenia
jako `trainingId` do `POST /api/evals/suites/:id/run`. Zestaw musi sprawdzać
przypisaną umiejętność i zawierać co najmniej jedną asercję. Zmiana wersji
umiejętności powoduje odpowiedź HTTP 409. Po zakończeniu testu
`GET /api/skill-matrix` uwzględnia zgodny, zaliczony przebieg tylko raz.

W macierzy zespołu wybierz wiersz oczekującego szkolenia i otwórz listę
benchmarków. Odczyt listy nie uruchamia modelu. Dopiero kliknięcie nazwy
testu wysyła żądanie z identyfikatorem szkolenia i wersją umiejętności.
Po uruchomieniu przejdź do Dojo przez odnośnik z identyfikatorem przebiegu.
Po potwierdzeniu wyniku odnośnik pozostaje dostępny w historii szkolenia.

### Etap 9. Wyniki zespołu w podsumowaniu

Raport pokazuje do trzech wyników z 50 ostatnich wpisów dziennika.
Najpierw porównuje procent oszczędzonych tokenów. Przy remisie uwzględnia
opóźnienie i skuteczność. Licznik wpisów obejmuje cały dziennik. Prognoza
na 100 uruchomień zakłada równy udział pokazanych wyników. Proponowane
usprawnienia i luki kompetencyjne nie zwiększają tej prognozy. Pusty
dziennik daje pustą listę wyników oraz zerową prognozę.

Historia dziennika zachowuje także dawne symulacje szkolenia i szacunki.
Pole `metricSource` oznacza je jako `simulation` lub `estimate`. Ranking
wybiera 50 ostatnich porównań po wyłączeniu tych wpisów. Ten sam filtr
poprzedza limit 100 wpisów w ROI i cyklu doskonalenia. Odczyt historii
nie zmienia zapisanych danych. Brak oznaczenia oznacza wpis w dzienniku,
którego wiarygodność zależy od dostarczonych pomiarów.

### Etap 5. Odczyty panelu przy zmianie wersji

Caddy obejmuje regułą odczytu także `/api/overview`, `/api/inference/providers`
i `/api/inference/latency-monitor`. Test z opóźnionym startem backendu sprawdza,
że GET dla podsumowania i dostawców czeka na połączenie. POST dostawcy
kończy się od razu przy braku połączenia. W konsoli równoczesne odczyty
w jednej sesji i języku współdzielą tylko trwające żądanie. Po zmianie sesji
lub zakończeniu zapisu kolejny odczyt pobiera dane ponownie. Test regresji
uruchamia `node --import tsx tests/inference-retry.test.ts` z katalogu `console`.

### Etap 5. Koszt odświeżenia podsumowania

`GET /api/overview` sprawdza dostępność Dockera bez odczytu listy aplikacji.
Równoczesne wywołania w jednej instancji używają tej samej próby z limitem
2 sekund. Wskaźnik zachowuje wynik dodatni przez 30 sekund, ujemny przez
5 sekund. Lista aplikacji i wdrożenia wciąż wykonują własne sprawdzenie.
Lista otwartych zadań i liczniki pochodzą z jednego odczytu. Filtr sesji
obejmuje wszystkie zadania przed obliczeniem liczników i wyborem ośmiu
najnowszych zadań o statusie `todo` lub `doing`. Test z 103 zadaniami
sprawdza widoczność dwóch starszych otwartych zadań, gdy 101 nowszych
należy do innej sesji i ma status `done` lub `dropped`. Przy ograniczonym
dostępie endpoint pomija odczyt danych dostawców, źródeł, sekretów,
tokenów i ewaluacji przeznaczonych dla operatora. Test
`node --import tsx tests/overview-recovery.test.ts` w katalogu `console`
sprawdza współdzielenie próby oraz powrót po niedostępności Dockera.

### Etap 5. Jeden odczyt magazynu na listę dostawców

Dla jednego wywołania panelu lista dostawców i nazwy dostępnych sekretów
pochodzą z jednego odczytu magazynu. Kontrola konfiguracji sprawdza każdą
wskazaną nazwę raz i zwraca jedynie informację o dostępności. Zwykła
lista dostawców nie zwraca wykazu sekretów. Kolejne żądanie ponownie
sprawdza konfigurację, także po rotacji klucza.

Pomiar odniesienia z 20 grudnia 2026 na `2cab10cf` obejmował równoległe
odczyty obu endpointów przez HTTPS, jedną parę na rozgrzanie i 30 kolejnych
par z 3 sekundami przerwy. Wszystkie 62 żądania zwróciły HTTP 200.
Mediana i P95 po rozgrzaniu wyniosły 1268,5 i 2203 ms dla `/api/overview`
oraz 300 i 766 ms dla `/api/inference/providers`. P95 to 29. wynik
z 30 po uporządkowaniu rosnąco. Serwer równolegle obsługiwał zadania CI.

### Etap 4 — pomiar personalizacji (20 grudnia 2026)

W katalogu `console` uruchom `npm run eval:usage-ranking -- --caller` oraz
`npm run eval:usage-ambiguous -- --caller`. Zastąp flagę przez
`--caller-warm` dla pięciu powtórzeń tych samych 132 przykładów treningowych
(71 PL i 61 EN w dwóch syntetycznych profilach). Dodaj `--class-ties`, aby
przetestować rozstrzyganie remisów według historii danej klasy zapytania.
W obu wariantach ranking globalny i osobisty korzystają z tych samych obserwacji.
Nowy użytkownik musi dostać identyczne wyniki jak w rankingu globalnym.

| Wariant | Pierwsze miejsce na 182 | Pierwsza trójka na 182 | Pierwsza trójka na 80 trudnych |
| --- | ---: | ---: | ---: |
| Jeden przebieg, globalny i osobisty | 181 | 182 | 54 |
| Pięć przebiegów, globalny | 181 | 182 | 53 |
| Pięć przebiegów, osobisty | 180 | 182 | 52 |
| Pięć przebiegów, osobisty z klasami | 181 | 182 | 51 |

Dawny wariant osobisty można odtworzyć poleceniem
`npm run eval:usage-ranking -- --caller-warm --legacy-caller`. Kończy się kodem 1
dla regresji c12-19. Wariant z klasami przywraca trafienie, ale traci jeszcze
jedno na trudnych zadaniach. Pozostaje eksperymentem offline. Żaden wariant
nie osiągnął celu +5 p.p. względem statycznego wyniku 52/80.

### Etap 4 — uczenie w trybie kodu (20 grudnia 2026)

Wcześniej `mcp.search()` w `code_mode_exec` stosowało ranking bez rejestracji
wyników wyszukiwania. Teraz przy włączonym uczeniu wyszukiwanie przekazuje
klasę zapytania i listę kandydatów do tej samej sesji co `mcp.call()`.
Wywołanie narzędzia nadal liczy istniejący mechanizm śledzenia.
W polu tekstu zapytania raport pokazuje `[mcp.search]`. Klasa zapytania
może zawierać znormalizowane słowa. Pomijamy zapytania puste, dłuższe niż
500 znaków i te, które filtr danych poufnych zmieniłby przed zapisem.

Test w katalogu `console` uruchamia się przez
`node --import tsx tests/usage-learning.test.ts`. Sprawdza przyrost
liczby wyszukiwań i wyborów o jeden, wybraną funkcję oraz pomijanie
danych wymagających maskowania. Poprawność rejestracji nie przesądza
o zmianie trafności rankingu.

### Etap 4 — filtrowanie historii wyszukiwania

`tool_search` i `mcp.search()` stosują ten sam filtr przed zebraniem danych
do uczenia. Przy błędzie pobierania listy sekretów albo zmianie zapytania
przez filtr narzędzie wyszukuje dalej. Nie zapisuje wtedy treści ani klasy
zapytania w magazynie uczenia. Przy błędzie walidacji licznik błędów nadal
rośnie, ale klasa niezweryfikowanego zapytania pozostaje pusta.
Filtr rozpoznaje wzorce obsługiwane przez `redactText` i dostępne wartości
sekretów. Zwykłe zapytania mogą zawierać dane osobowe, których filtr
nie rozpoznaje. Zmiana dotyczy nowych zapisów i nie czyści wcześniejszej historii.

Test `node --import tsx tests/usage-learning.test.ts` sprawdza poprawne
i błędne wywołania, rozdzielenie równoczesnych żądań oraz brak przykładowych
sekretów w stanie pamięci i w zapisanym pliku.

### Etap 5 — diagnostyka odczytów panelu podczas aktualizacji

Po sprawdzeniu uprawnień odczyty `/api/overview` i `/api/inference/providers`
dostają losowy nagłówek odpowiedzi `X-MCP-Request-Id`. W dzienniku aplikacji
odpowiada mu pole `traceId`. Pole `method` zawiera stałą ścieżkę bez parametrów.
Identyfikator pochodzi z serwera. Dane uwierzytelniające i treść odpowiedzi
nie trafiają do tych wpisów.

| Zdarzenie | Interpretacja |
| --- | --- |
| `dashboard_read_pending` | Po 5 sekundach aplikacja wciąż obsługuje żądanie. |
| `dashboard_read_slow` | Odczyt trwał co najmniej 5 sekund i zakończył się kodem poniżej 500. |
| `dashboard_read_failed` | Aplikacja zakończyła odpowiedź HTTP 5xx. |
| `dashboard_read_interrupted` | Połączenie zamknięto przed zakończeniem odpowiedzi. Pusty status oznacza brak wysłanych nagłówków. |

Nagłówek `Server-Timing` w odpowiedziach po autoryzacji podaje w milisekundach
czas od pierwszego middleware Express do wejścia do funkcji obsługi
(`prehandler`, w tym kontrola uprawnień) i czas przygotowania odpowiedzi
do końca serializacji JSON (`handler`). Pomiar pomija oczekiwanie przed
wejściem do Express oraz przesyłanie odpowiedzi. Porównuj sumę z czasem
całego żądania w przeglądarce. Próg 5 sekund liczymy od wejścia do Express,
ale obserwację włączamy dopiero po przyznaniu dostępu.

W razie 502 porównaj czas i identyfikator z logami pośrednika i restartami
usługi. Brak identyfikatora sam w sobie nie ustala przyczyny. Pośrednik może
zastąpić odpowiedź, a proces może zakończyć się przed zapisem zdarzenia.
Przy domyślnym poziomie logowania szybkie odpowiedzi 200 nie dodają wpisów.

Konsola sprawdza miejsce na systemie plików katalogu danych MCP przy
uruchomieniu i co pięć minut, gdy harmonogram jest aktywny. Administrator
może odczytać bieżący pomiar w polu `storage` z `GET /api/system/auto-update`.
Pole `availableBytes` pomija bloki zarezerwowane dla administratora systemu.
Jeśli katalog aktualizacji jest na innym woluminie, sprawdź go oddzielnie.

W dzienniku `storage_pressure` sygnalizuje zmianę stanu. Przyjęte progi to
`low` przy maksymalnie 5% dostępnego miejsca i `critical` przy maksymalnie 1%.
Stan `unknown` oznacza brak wiarygodnego pomiaru, a `ok` powrót powyżej
progu ostrzeżenia. Pomiar nie uruchamia usuwania danych.

Gdy konsola zaczyna nasłuchiwać po co najmniej 5 sekundach od startu
procesu Node, emituje raz wpis `console_startup_slow`. Pole `durationMs`
podaje czas od startu do nasłuchu, a `processCpuMs` sumę czasu CPU procesu.
W `phasesMs` sprawdź przede wszystkim ładowanie modułów (`modules`),
planowanie i wykonanie migracji (`migration`), równoległą inicjalizację
magazynów (`init`) i sprawdzanie spójności plików (`integrity`).
Wpis powstaje po otwarciu portu. Nie obejmuje zatrzymania poprzedniej wersji
ani startu zakończonego awarią przed otwarciem portu.

Aby powtórzyć pomiar z katalogu `console`, ustaw w środowisku
`MCP_DASHBOARD_TOKEN` z uprawnieniami administratora i podaj zaufany adres
konsoli w poleceniu `node scripts/dashboard-probe.mjs https://mcp.example.org`.
Skrypt równolegle wysyła dwa żądania GET, nie śledzi przekierowań i czeka
maksymalnie 30 sekund na każde z nich. HTTP jest dozwolone tylko lokalnie.
Wynik zawiera po jednym wierszu JSON na żądanie. Pole `elapsedMs` obejmuje
pobranie i odczyt odpowiedzi, a `null` w polach czasu serwera oznacza brak
pomiaru. Kod wyjścia 1 sygnalizuje błąd odczytu, a 2 błąd konfiguracji.
Przed udostępnieniem wyników usuń identyfikatory żądań.

Testy w katalogu `console` uruchamiają polecenia
`node --import tsx tests/inference-retry.test.ts` oraz
`node --import tsx tests/large-results.test.ts`.

### Etap 5 — liczniki uruchomień i Agent Health Guardian

Panel liczy wszystkie zachowane uruchomienia widoczne dla użytkownika,
z pominięciem dawnych symulacji. Sześć najnowszych pozycji, liczniki
i identyfikatory sesji pochodzą z jednego odczytu. Publiczna lista nadal
zwraca do 200 rekordów. Test HTTP z 205 uruchomieniami obejmuje cztery
starsze aktywne procesy, izolację właścicieli i ukrywanie symulacji.

Guardian sprawdza ostatnie 80 uruchomień oraz starsze procesy w stanie
`running`. Błąd oznacza krok typu `error` zapisany przez silnik wykonawczy.
Słowa w treści poprawnej odpowiedzi diagnostycznej nie świadczą o awarii.
Udany wynik narzędzia kończy jego poprzednią serię błędów. Automatyczne
ponowienie wymaga potwierdzenia, że proces nadal działa i powtarza błędy.
Historyczne incydenty pozostają dostępne do ręcznej obsługi.

Testy w katalogu `console` uruchamiają polecenia
`node --import tsx tests/large-results.test.ts` oraz
`node --import tsx tests/swarm-analytics.test.ts`.

### Etap 5 — aktualność alertów Guardiana

Gdy w tym samym uruchomieniu zmienia się błąd, otwarty incydent zachowuje
identyfikator. Narzędzie, typ błędu, liczba powtórzeń, przykłady i wskazówki
do ponowienia pochodzą z tego samego skanu. Dla odpowiedzi JSON opis używa
krótkiego kodu błędu lub tytułu kroku, także po obcięciu odpowiedzi.
Poprawny wynik przerywa serię kolejnych błędów różnych narzędzi.

Przed automatycznym ponowieniem skaner sprawdza jeszcze raz typ i sygnaturę
błędu. Po zmianie przyczyny pomija ponowienie ze starymi wskazówkami.
Następny skan aktualizuje opis. Historia już przeprowadzonej naprawy zachowuje
pierwotne dane. Test `node --import tsx tests/swarm-analytics.test.ts`
odtwarza zmianę błędu między odczytem listy a ponowną kontrolą procesu.

### Etap 5 — równoczesne ponowienia Guardiana

Polecenia kierowane do tego samego procesu przez identyfikator incydentu
lub uruchomienia korzystają ze wspólnej blokady plikowej. Po uzyskaniu
blokady Guardian ponownie odczytuje stan. Podczas anulowania i uruchamiania
procesu blokada globalna magazynu pozostaje wolna.

Gdy naprawa nadal trwa albo już się udała, kolejne żądanie zwraca jej wynik.
Po nieudanej, anulowanej lub przeterminowanej próbie operator może ponowić
naprawę w ramach limitu. Dopóki magazyn przechowuje incydent, usunięcie
z historii rekordu ostatniej próby nie zeruje licznika. Sprzeczne identyfikatory
powodują błąd przed wywołaniem procedury naprawczej.

Test `node --import tsx tests/swarm-analytics.test.ts` z katalogu `console`
sprawdza dwa klienty tego samego magazynu, żądania ręczne, równoczesne
skany dwóch procesów i wyczerpanie limitu po usunięciu wyniku.

### Etap 5 — weryfikacja wyniku naprawy przez Guardian

Guardian sprawdza ostatnie ponowienie każdego incydentu w historii uruchomień.
Dopiero stan `succeeded` potwierdza naprawę. Wynik zbiorczy obejmuje zakończone
ponowienia poza symulacjami. Gdy brakuje wyniku, także po usunięciu uruchomienia
z historii, panel pokazuje kreskę. Starsze wpisy o sukcesie zapisane przy
starcie wymagają potwierdzenia na tych samych zasadach.

Czas naprawy liczymy od wykrycia incydentu do zakończenia udanego ponowienia.
Pole `timedRecoveryCount` podaje liczbę dostępnych pomiarów.
Przy `tokenSavingsMeasured=false` wartość zero w starszym polu oszczędności
zapewnia zgodność ze starszymi klientami i nie jest pomiarem.

Testy w katalogu `console` obejmują historię starszych wersji, symulacje
i usunięcie wyniku (`node --import tsx tests/swarm-analytics.test.ts`)
oraz odpowiedzi API (`node --import tsx tests/self-improvement.test.ts`).

### Etap 5 — uprawnienia i zapisy Guardiana

Guardian analizuje uruchomienia wielu właścicieli. W konsoli odczyt wymaga
roli operatora i zakresu `traces:read`. Skanowanie, zapis konfiguracji,
ponowienie i symulacja wymagają tej samej roli i zakresu `traces:write`.
Narzędzia MCP Guardiana przez HTTP sprawdzają rolę dla każdego żądania.
Lokalna sesja stdio działa z uprawnieniami operatora w ramach profilu.

Powtórny skan bez zmian nie zapisuje ponownie pliku incydentów.
Zmiana sygnatury błędu lub stanu procesu nadal aktualizuje zapis.
Testy w katalogu `console` obejmują zmianę wywołującego na jednym serwerze
(`tests/console-views.test.ts`), odmowy HTTP (`tests/self-improvement.test.ts`)
i czas modyfikacji pliku (`tests/swarm-analytics.test.ts`).

### Etap 5 — przekazania sesji w podsumowaniu

`/api/overview` liczy przekazania ze wszystkich czytelnych rekordów
widocznych dla wywołującego. Filtr sesji działa przed liczeniem.
Konsolowe `env_overview` podaje pełną liczbę i pięć najnowszych wpisów
z jednego odczytu katalogu. Podczas skanowania przechowuje identyfikatory
sesji i maksymalnie pięć pełnych rekordów w wyniku. Samodzielny serwer
również pobiera historię raz dla obu pól. Odczyt po identyfikatorze sesji
obejmuje wpisy starsze niż 500 najnowszych.

Testy w `console/tests/console-views.test.ts` i
`agent-env-mcp-server/scripts/storage-index.test.mjs` korzystają z 501 wpisów.

### Etap 5 — koszt odczytu podsumowania i spójność zdarzeń

Konsola i narzędzie `env_overview` czytają bieżące pliki `SKILL.md`
z kontrolą wersji schematu. Pomijają przegląd podkatalogów i wczytywanie
historii wersji. Na lokalnym zestawie 100 skilli po cztery zapisane wersje,
w ośmiu naprzemiennych pomiarach, mediana czasu odczytu katalogu wyniosła
5800 ms dla pełnej listy i 579 ms dla krótkiej listy. Powtórzenie dało
odpowiednio 3292 ms i 500 ms. Pomiar obejmuje wyłącznie magazyn skilli
na obciążonym serwerze. W katalogu `console` można go powtórzyć poleceniem
`node --import tsx scripts/bench-skill-overview.mts`. Czas całego żądania
`/api/overview` wymaga osobnego pomiaru po wdrożeniu.

Liczby zdarzeń i klucze widocznych sesji pochodzą z tego samego odczytu
historii po odfiltrowaniu rekordów innych właścicieli. Znika drugi odczyt
z limitem 5000 zdarzeń. Podczas przycinania dziennika serwer sprawdza
granicę wiersza przed początkiem okna bajtów. Dopisywanie i zamiana pliku
korzystają z tej samej blokady. Jeśli plik zmienił się po odczycie,
przycięcie zostaje odłożone, aby zachować nowe zdarzenia.

Test `node --import tsx tests/overview-recovery.test.ts` w katalogu
`console` sprawdza m.in. starsze skille, nowszy schemat, zakres widoczności
5003 zdarzeń, granicę UTF-8, buforowanie i dopisanie z drugiego magazynu.

### Etap 5 — aktualność historii po wymianie dziennika

Przed użyciem pamięci podręcznej magazyn zdarzeń porównuje urządzenie,
numer i-węzła, rozmiar i znaczniki czasu pliku. Zastąpienie dziennika
innym plikiem o tej samej długości unieważnia stary wynik. Dopisanie
zdarzenia rozszerza zapisany wynik tylko wtedy, gdy pod blokadą potwierdzono
zgodność pliku przed zapisem i oczekiwany przyrost rozmiaru po zapisie.
Po zleceniu zapisu nowy odczyt czeka na kolejkę zapisów i nie korzysta
z wcześniejszego odczytu w toku.

Test `console/tests/overview-recovery.test.ts` podmienia plik z wpisem
pierwszego właściciela na równy rozmiarem plik drugiego. Sprawdza też
podmianę przed dopisaniem oraz odczyt rozpoczęty podczas przycinania.

### Etap 4 — zastosowanie preferencji do pasujących zapytań

W trybie `caller` przypięcia i wagi osobiste działają, gdy wśród kandydatów
jest narzędzie z wymaganą liczbą udanych wywołań i przewagą wyborów nad
odrzuceniami w klasie bieżącego zapytania. W pozostałych przypadkach
wyszukiwarka korzysta z globalnych wag i przypięć. Zmiana lidera przy
remisie wymaga takiego potwierdzenia dla narzędzia wygrywającego remis.

W katalogu `console` polecenia `npm run eval:usage-ranking -- --caller-warm`
i `npm run eval:usage-ambiguous -- --caller-warm` mierzą pięć powtórzeń
historii treningowej. Raport `caller.coverage` odróżnia zapytania ocenione
osobiście, globalnie i zakończone przed nadaniem wag. Na wynik wpływa
również statyczne dopasowanie narzędzi.

| Zestaw | Osobiste | Globalne | Bez ważenia | Top 1 | Top 3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Podstawowy | 5 | 177 | 24 | 181/182 | 182/182 |
| Niejednoznaczny | 1 | 73 | 26 | 41/80 | 53/80 |

Na obu zestawach pierwsze trzy pozycje są zgodne z globalnymi. Regresja
c12-19 zniknęła. Na trudnych zadaniach pozostaje utrata trafienia 37-en
względem rankingu statycznego. Zysk netto wynosi 1,25 p.p. przy celu 5 p.p.
Brakuje dowodu przewagi personalizacji nad rankingiem globalnym.
`tests/usage-learning.test.ts` sprawdza osobno różne wybory dwóch użytkowników
w tej samej klasie, zapytanie innej klasy oraz brak narzędzia wśród kandydatów.

### Etap 4 — starzenie się preferencji

Wagi udanych wywołań, wyborów i odrzuceń narzędzia mają wspólny czas
aktualizacji. Przed doliczeniem obserwacji magazyn zmniejsza wszystkie trzy
wagi według tego samego czasu. Po jednym okresie połowicznego zaniku
odrzucenie narzędzia pozostawia połowę wagi jego wcześniejszego wyboru.
Każda para klasy zapytania i narzędzia ma osobną datę ważności.
Kolejne wybory innych narzędzi nie podtrzymują wygasłej preferencji.

Testy w `console/tests/usage-learning.test.ts` przesuwają zegar o siedem dni
i sprawdzają wagi zapisane na dysku. Osobna próba po 31 dniach potwierdza,
że aktywne narzędzie może utracić historyczną preferencję dla klasy, podczas
gdy nowsza preferencja drugiego narzędzia w tej klasie nadal działa.
Zmiana nie odtwarza wcześniejszych wag, których historii magazyn nie zapisał.

Po korekcie zaniku pięć powtórzeń historii daje 181/182 trafień Top 1
i 182/182 Top 3 na zestawie podstawowym. Na trudnym zestawie wynik
Top 3 dla obu trybów spadł z 53/80 do 52/80, czyli poziomu statycznego.
Dodatkowe wygaszanie pojedynczych preferencji nie zmieniło tego wyniku.
W obu próbach osobisty ranking zachował trafienia globalnego. Cel +5 p.p.
na trudnym zestawie pozostaje otwarty.

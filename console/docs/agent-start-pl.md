# Pierwsze połączenie agenta z MCP-AIO

## Konfiguracja klienta

Wybierz adres serwera zatwierdzony dla projektu. Poniższy przykład dla Codex
korzysta z instalacji na your-server.example. Jeśli używasz własnego serwera, zmień
adres **przed** podłączeniem tokenu. Dla innych klientów zobacz
[instrukcje konfiguracji](hosts/README.md).

1. W konsoli utwórz token agenta z uprawnieniem `mcp:call` i zakresem
   potrzebnym do zadania. Ustaw `AENV_TOKEN` w środowisku procesu klienta.
   Nie wklejaj wartości tokenu do rozmowy, adresu URL ani repozytorium.
2. Dodaj lub zaktualizuj sekcję w `~/.codex/config.toml`.

   ```toml
   [mcp_servers.mcp-aio]
   url = "https://your-server.example/mcp?profile=gateway"
   bearer_token_env_var = "AENV_TOKEN"
   ```

3. Otwórz nową sesję. Jeśli klient i serwer obsługują OAuth, możesz zamiast
   ręcznego tokenu skorzystać z logowania oferowanego przez klienta.

## Instrukcja do przekazania agentowi

> Odczytaj zasób `agentenv://playbooks/first-run`. Sprawdź połączenie
> z MCP-AIO. Porównaj `roots.workspace` z oczekiwanym projektem i podaj
> wynik. Nie zapisuj plików, zadań, pamięci ani notatek przekazania.

Skill `playbook-first-run` jest wbudowany. Klient obsługujący rozszerzenie
Skills może pobrać `skill://mcp-aio/playbook-first-run/SKILL.md`.
Nie trzeba kopiować pliku do katalogu użytkownika. Jeśli klient pokazuje
tylko narzędzia, wywołaj `skill_read` z argumentami
`{"name":"skill://mcp-aio/playbook-first-run/SKILL.md"}`. W profilu
`gateway` przekaż do `tool_dispatch` poniższy obiekt.

```json
{"tool":"skill_read","args":{"name":"skill://mcp-aio/playbook-first-run/SKILL.md"}}
```

Krótka nazwa `playbook-first-run` daje pierwszeństwo własnej instrukcji o tej
samej nazwie. Pełny adres zawsze wybiera wersję wbudowaną. Odczyt nie dodaje
kopii do biblioteki `skill_list`.

## Sprawdzenie katalogu projektu

| Narzędzie profilu gateway | Argumenty |
| --- | --- |
| `tool_search` | `{"query":"env_overview"}` |
| `tool_describe` | `{"tools":["env_overview"]}` |
| `tool_dispatch` | `{"tool":"env_overview","args":{}}` |

Jeśli profil udostępnia bezpośrednio `env_overview`, wystarczy jedno
wywołanie z `{}`. Sprawdź wynik narzędzia, nawet gdy HTTP zwróciło 200.
Katalog zdalny może mieć inną ścieżkę niż lokalny. Przed pracą na plikach
potwierdź powiązanie z projektem.

## Gdy połączenie nie działa

- **401** — sprawdź, czy proces klienta widzi zmienną z tokenem, lub ponów logowanie.
- **403** — sprawdź zakres uprawnień z operatorem. Zmiana profilu nie przyznaje uprawnień.
- **429** — odczekaj czas podany w `Retry-After`, jeśli serwer go zwrócił.
- **Brak odpowiedzi po zapisie** — sprawdź stan operacji przed kolejną próbą.
- **Tylko pięć narzędzi** — to oczekiwany widok profilu `gateway`. Pozostałe wyszukaj przez `tool_search`.

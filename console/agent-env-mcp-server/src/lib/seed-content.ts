// The words of the demo workspace.
//
// These are the Polish demo rows a fresh `AGENT_ENV_DEMO=1` home gets on its
// first boot. They live here, next to the other seed helpers, so the seed code
// itself holds no prose and so the English words for the same rows can sit in
// `seed-lang.ts` beside them.

// i18n-data: the Polish demo rows. Language data, matched and translated by
// seed-lang.ts; no agent reads these strings as an instruction.
export const SEED_PL = {
  // 1. Skills
  auditDescription:
    'Procedura bezpiecznej inspekcji repozytorium, budżetu kontekstu i weryfikacji plików przed edycją.',
  auditV1Instructions: [
    '# Workspace Audit Protocol',
    '',
    '## Kiedy stosować',
    'Uruchamiaj na początku każdej nowej sesji analitycznej lub przed modyfikacją nieznanego modułu.',
    '',
    '## Kroki',
    '1. Wywołaj `env_overview`, aby ustalić ścieżki katalogów i otwarte zadania.',
    '2. Użyj `fs_list` oraz `fs_grep` zamiast pełnego czytania dużych plików.',
    '3. Zapisz kluczowe ustalenia architektoniczne w `memory_set` pod prefiksem `architecture/`.',
  ],
  auditV1Reason: 'Wersja bazowa v1 procedury audytu przestrzeni roboczej',
  auditV2Instructions: [
    '# Workspace Audit Protocol',
    '',
    '## Kiedy stosować',
    'Uruchamiaj na początku każdej nowej sesji analitycznej lub przed modyfikacją nieznanego modułu.',
    '',
    '## Kroki obowiązkowe',
    '1. Wywołaj `knowledge_context` lub `env_overview`, aby sprawdzić istniejące notatki, skille i otwarte zadania.',
    '2. Przed użyciem `fs_read` sprawdź strukturę przez `fs_list` oraz zawęź wiersze za pomocą `fs_grep` (limit linii ≤ 200), aby chronić budżet kontekstu.',
    '3. Zweryfikuj istnienie ścieżki docelowej przed edycją (`fs_edit`), unikając błędów `ENOENT` na względnych ścieżkach.',
    '4. Zapisz potwierdzone ustalenia w `memory_set` pod prefiksem `architecture/` i powiąż je w grafie (`graph_link`).',
    '',
    '## Weryfikacja zakończenia',
    '- Brak błędów narzędziowych w `trace_query`.',
    '- Koszt kontekstu pojedynczego odczytu poniżej 2500 tokenów.',
  ],
  auditV2Reason: 'Dodano ochronę budżetu kontekstu i weryfikację ścieżek przed fs_edit (v2)',
  sandboxDescription:
    'Zasady uruchamiania testów i weryfikacji zmian w piaskownicy z obsługą bramek zatwierdzania.',
  sandboxInstructions: [
    '# Safe Sandbox Verification',
    '',
    '## Zasady bezpieczeństwa',
    '1. Każde wywołanie `sandbox_exec` podlega bramce zatwierdzania operatora (`require_approval`).',
    '2. Formułuj polecenia deterministycznie, bez łączenia destrukcyjnych operacji z testami.',
    '3. Po zakończeniu sesji zapisz przekazanie kontekstu przez `handover_save`.',
  ],
  sandboxReason: 'Utworzenie procedury bezpiecznej weryfikacji w piaskownicy',

  // 2. Memory notes
  memoryArchitecture:
    'Środowisko MCP-AIO łączy lokalny transport stdio, zdalny endpoint Streamable HTTP (/mcp) oraz wbudowanego runnera AI na wspólnym atomowym magazynie dyskowym (.agent-env).',
  memoryContextRule:
    'Unikaj odczytywania całych plików powyżej 400 linii bez wcześniejszego zawężenia zakresu za pomocą fs_grep. Powtarzanie identycznych argumentów narzędzia marnuje budżet tokenów.',

  // 3. Tasks
  taskBenchmarkTitle: 'Przeprowadzić benchmark porównawczy v1 vs v2 dla workspace-audit-protocol',
  taskBenchmarkNote: 'Sprawdzić zużycie tokenów oraz brak błędów ścieżek w zakładce Skille i Ewaluacje.',
  taskClientTitle: 'Skonfigurować zewnętrznego klienta MCP (Claude Code / Cursor) przez endpoint /mcp',
  taskClientNote: 'Wygenerować token z zakresem traces:write i memory:read w zakładce Dostęp i Sekrety.',

  // 4. Handover
  handoverTitle: 'Inicjalizacja magazynu wiedzy i procedur audytu MCP-AIO',
  handoverSummary:
    'Zapisano architekturę bazową, dwie procedury skilli (w tym aktualizację v2 optymalizującą budżet kontekstu) oraz zestaw ewaluacyjny.',
  handoverDone: ['Utworzono workspace-audit-protocol v1 i v2', 'Zapisano reguły budżetu kontekstu'],
  handoverNext: ['Uruchomić test regresyjny skilla w Poligonie lub Laboratorium Skilli'],

  // Reflection
  reflectionTitle: 'Optymalizacja kolejności odczytu i budżetu kontekstu w sesji ses_bootstrap_seed_01',
  reflectionObservation: (traceId: string) =>
    `Wywołanie fs_read (${traceId}) dla "package.json" zakończyło się poprawnie w 9 ms (245 tokenów).`,
  reflectionObservation2:
    'Wstępna inspekcja drzewa katalogów przez fs_list i zawężanie wyszukiwania przez fs_grep pozwala ograniczyć zużycie budżetu kontekstu w kolejnych krokach.',
  reflectionRootCause:
    'Jawny wymóg wcześniejszego użycia fs_list / fs_grep oraz weryfikacji ścieżki przed fs_edit w wersji v2 stabilizuje zużycie tokenów poniżej limitu.',
  proposalTitle: 'Wymuś inspekcję fs_list / fs_grep przed odczytem lub edycją pliku',
  proposalRationale: 'Chroni budżet tokenów oraz zapobiega błędom ścieżek w pierwszych krokach sesji.',

  // 5. Eval suite
  suiteName: 'Audyt struktury projektu bez błędów narzędziowych',
  suiteDescription:
    'Sprawdza, czy agent używa narzędzi orientacji i plików bez błędów ENOENT oraz mieści się w budżecie tokenów.',
  suitePrompt:
    'Sprawdź strukturę katalogu głównego projektu, odczytaj nazwę aplikacji z metadata.json i podaj krótkie podsumowanie.',
  assertionNoErrors: 'Zero błędów wywołań narzędzi MCP podczas całej sesji',
  assertionFileExists: 'Potwierdzenie obecności pliku metadata.json w przestrzeni roboczej',
  assertionOutputContains: 'Odpowiedź końcowa zawiera rzeczywistą nazwę systemu z metadata.json',
  assertionMaxTokens: 'Łączny koszt wyjść narzędzi poniżej 6000 tokenów',

  // 6. Graph notes
  graphReflectionTrace: 'Dowód z audytu sesji początkowej',
  graphReflectionSkill: 'Zastosowano poprawkę tworzącą wersję v2',
  graphEvalSkill: 'Zestaw asercji regresyjnych skilla',
  graphMemoryRule: 'Reguła ochrony budżetu kontekstu egzekwowana w v2',
} as const
// i18n-data-end

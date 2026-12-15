// English words for the Polish demo seeds.
//
// The stores keep their Polish seed records exactly as they are: the Polish
// product shows them unchanged. A request in English asks the console API for
// `lang=en`, and this module swaps the seeded human text for English on the way
// out. Lookup is by the exact string, so a number, an id or a hash never
// changes. A seeded string with no entry here stays Polish, which is why the
// render proof is the check, not a grep.
//
// The Polish side lives in `seed-content.ts` and in the store seeds
// (`store/compliance-brainstorming.ts`, `store/policies.ts`).

// `de`, `es` and `uk` read the English seeds: they are demo records (ids, tool
// names, run titles) and German, Spanish and Ukrainian operators read them in
// English, like the tool names.
export type SeedLang = 'pl' | 'en' | 'de' | 'es' | 'uk'

const block = (...lines: string[]): string => lines.join('\n')

const AUDIT_V1_EN = block(
  '# Workspace Audit Protocol',
  '',
  '## When to use',
  'Run it at the start of every new analysis session, or before you change a module you do not know.',
  '',
  '## Steps',
  '1. Call `env_overview` to learn the directory paths and the open tasks.',
  '2. Use `fs_list` and `fs_grep` instead of reading big files in full.',
  '3. Save the key architecture findings in `memory_set` under the `architecture/` prefix.',
)

const AUDIT_V2_EN = block(
  '# Workspace Audit Protocol',
  '',
  '## When to use',
  'Run it at the start of every new analysis session, or before you change a module you do not know.',
  '',
  '## Required steps',
  '1. Call `knowledge_context` or `env_overview` to check the existing notes, skills and open tasks.',
  '2. Before you use `fs_read`, check the structure with `fs_list` and narrow the lines with `fs_grep` (line limit 200 or fewer), to protect the context budget.',
  '3. Check that the target path exists before the edit (`fs_edit`), so a relative path cannot fail with `ENOENT`.',
  '4. Save the confirmed findings in `memory_set` under the `architecture/` prefix and link them in the graph (`graph_link`).',
  '',
  '## End check',
  '- No tool errors in `trace_query`.',
  '- The context cost of a single read stays under 2500 tokens.',
)

const SANDBOX_EN = block(
  '# Safe Sandbox Verification',
  '',
  '## Safety rules',
  '1. Every `sandbox_exec` call passes an operator approval gate (`require_approval`).',
  '2. Write the commands deterministically and never mix a destructive operation with a test.',
  '3. When the session ends, save the context handover with `handover_save`.',
)

// i18n-data: the Polish side of every seeded string, keyed so the English value
// can be found by exact text.
const ENGLISH: Record<string, string> = {
  // the compliance and policy seeds
  'Nadmierne uprawnienia "Lethal Trifecta" w strumieniu roboczym agenta backend-core':
    'Excessive "Lethal Trifecta" permissions in the backend-core agent workstream',
  'Agent Workstream: claude-backend (Architekt Backend & MCP)':
    'Agent workstream: claude-backend (backend architect and MCP)',
  'Zatwierdzanie nowych hashy SHA-256 i zdejmowanie kwarantanny ze zmienionego serwera MCP (Re-pin) wymaga zgody operatora.':
    'Approving new SHA-256 hashes and lifting the quarantine of a changed MCP server (a re-pin) needs the operator to agree.',

  // demo skills
  'Procedura bezpiecznej inspekcji repozytorium, budżetu kontekstu i weryfikacji plików przed edycją.':
    'Procedure for a safe repository audit, a context budget and file checks before an edit.',
  '# Workspace Audit Protocol\n\n## Kiedy stosować\nUruchamiaj na początku każdej nowej sesji analitycznej lub przed modyfikacją nieznanego modułu.\n\n## Kroki\n1. Wywołaj `env_overview`, aby ustalić ścieżki katalogów i otwarte zadania.\n2. Użyj `fs_list` oraz `fs_grep` zamiast pełnego czytania dużych plików.\n3. Zapisz kluczowe ustalenia architektoniczne w `memory_set` pod prefiksem `architecture/`.':
    AUDIT_V1_EN,
  '# Workspace Audit Protocol\n\n## Kiedy stosować\nUruchamiaj na początku każdej nowej sesji analitycznej lub przed modyfikacją nieznanego modułu.\n\n## Kroki obowiązkowe\n1. Wywołaj `knowledge_context` lub `env_overview`, aby sprawdzić istniejące notatki, skille i otwarte zadania.\n2. Przed użyciem `fs_read` sprawdź strukturę przez `fs_list` oraz zawęź wiersze za pomocą `fs_grep` (limit linii ≤ 200), aby chronić budżet kontekstu.\n3. Zweryfikuj istnienie ścieżki docelowej przed edycją (`fs_edit`), unikając błędów `ENOENT` na względnych ścieżkach.\n4. Zapisz potwierdzone ustalenia w `memory_set` pod prefiksem `architecture/` i powiąż je w grafie (`graph_link`).\n\n## Weryfikacja zakończenia\n- Brak błędów narzędziowych w `trace_query`.\n- Koszt kontekstu pojedynczego odczytu poniżej 2500 tokenów.':
    AUDIT_V2_EN,
  'Wersja bazowa v1 procedury audytu przestrzeni roboczej': 'Base v1 of the workspace audit procedure',
  'Dodano ochronę budżetu kontekstu i weryfikację ścieżek przed fs_edit (v2)':
    'Added the context budget guard and the path check before fs_edit (v2)',
  'Zasady uruchamiania testów i weryfikacji zmian w piaskownicy z obsługą bramek zatwierdzania.':
    'Rules for running tests and checking changes in the sandbox, with the approval gates in place.',
  '# Safe Sandbox Verification\n\n## Zasady bezpieczeństwa\n1. Każde wywołanie `sandbox_exec` podlega bramce zatwierdzania operatora (`require_approval`).\n2. Formułuj polecenia deterministycznie, bez łączenia destrukcyjnych operacji z testami.\n3. Po zakończeniu sesji zapisz przekazanie kontekstu przez `handover_save`.':
    SANDBOX_EN,
  'Utworzenie procedury bezpiecznej weryfikacji w piaskownicy':
    'Created the safe sandbox verification procedure',

  // demo memory
  'Środowisko MCP-AIO łączy lokalny transport stdio, zdalny endpoint Streamable HTTP (/mcp) oraz wbudowanego runnera AI na wspólnym atomowym magazynie dyskowym (.agent-env).':
    'The MCP-AIO environment joins the local stdio transport, the remote Streamable HTTP endpoint (/mcp) and the built-in AI runner on one atomic on-disk store (.agent-env).',
  'Unikaj odczytywania całych plików powyżej 400 linii bez wcześniejszego zawężenia zakresu za pomocą fs_grep. Powtarzanie identycznych argumentów narzędzia marnuje budżet tokenów.':
    'Do not read whole files longer than 400 lines without narrowing the range with fs_grep first. Repeating the same tool arguments wastes the token budget.',

  // demo tasks
  'Przeprowadzić benchmark porównawczy v1 vs v2 dla workspace-audit-protocol':
    'Run the v1 vs v2 benchmark for workspace-audit-protocol',
  'Sprawdzić zużycie tokenów oraz brak błędów ścieżek w zakładce Skille i Ewaluacje.':
    'Check the token use and that the paths raise no errors in the Skills and Evals tab.',
  'Skonfigurować zewnętrznego klienta MCP (Claude Code / Cursor) przez endpoint /mcp':
    'Set up an external MCP client (Claude Code / Cursor) through the /mcp endpoint',
  'Wygenerować token z zakresem traces:write i memory:read w zakładce Dostęp i Sekrety.':
    'Make a token with the traces:write and memory:read scopes in the Access and Secrets tab.',

  // demo handover
  'Inicjalizacja magazynu wiedzy i procedur audytu MCP-AIO':
    'Knowledge store and MCP-AIO audit procedures set up',
  'Zapisano architekturę bazową, dwie procedury skilli (w tym aktualizację v2 optymalizującą budżet kontekstu) oraz zestaw ewaluacyjny.':
    'Saved the base architecture, two skill procedures (one a v2 update that trims the context budget) and an eval suite.',
  'Utworzono workspace-audit-protocol v1 i v2': 'Created workspace-audit-protocol v1 and v2',
  'Zapisano reguły budżetu kontekstu': 'Saved the context budget rules',
  'Uruchomić test regresyjny skilla w Poligonie lub Laboratorium Skilli':
    'Run the skill regression test in the Arena or the Skill Lab',

  // demo reflection
  'Optymalizacja kolejności odczytu i budżetu kontekstu w sesji ses_bootstrap_seed_01':
    'Read order and context budget tuned in session ses_bootstrap_seed_01',
  'Wstępna inspekcja drzewa katalogów przez fs_list i zawężanie wyszukiwania przez fs_grep pozwala ograniczyć zużycie budżetu kontekstu w kolejnych krokach.':
    'A first pass over the directory tree with fs_list, and a search narrowed with fs_grep, keep the context budget lower in the next steps.',
  'Jawny wymóg wcześniejszego użycia fs_list / fs_grep oraz weryfikacji ścieżki przed fs_edit w wersji v2 stabilizuje zużycie tokenów poniżej limitu.':
    'The explicit rule to use fs_list / fs_grep first and to check the path before fs_edit in v2 keeps the token use under the limit.',
  'Wymuś inspekcję fs_list / fs_grep przed odczytem lub edycją pliku':
    'Require the fs_list / fs_grep check before a file read or edit',
  'Chroni budżet tokenów oraz zapobiega błędom ścieżek w pierwszych krokach sesji.':
    'It protects the token budget and prevents path errors in the first steps of a session.',

  // demo eval suite
  'Audyt struktury projektu bez błędów narzędziowych': 'Project structure audit with no tool errors',
  'Sprawdza, czy agent używa narzędzi orientacji i plików bez błędów ENOENT oraz mieści się w budżecie tokenów.':
    'Checks that the agent uses the orientation and file tools without an ENOENT error and stays inside the token budget.',
  'Sprawdź strukturę katalogu głównego projektu, odczytaj nazwę aplikacji z metadata.json i podaj krótkie podsumowanie.':
    'Check the structure of the project root, read the app name from metadata.json and give a short summary.',
  'Zero błędów wywołań narzędzi MCP podczas całej sesji':
    'Zero MCP tool call errors during the whole session',
  'Potwierdzenie obecności pliku metadata.json w przestrzeni roboczej':
    'The file metadata.json exists in the workspace',
  'Odpowiedź końcowa zawiera rzeczywistą nazwę systemu z metadata.json':
    'The final answer contains the real system name from metadata.json',
  'Łączny koszt wyjść narzędzi poniżej 6000 tokenów': 'Total tool output cost under 6000 tokens',

  // demo graph edge notes
  'Dowód z audytu sesji początkowej': 'Evidence from the initial session audit',
  'Zastosowano poprawkę tworzącą wersję v2': 'Applied the patch that created version v2',
  'Zestaw asercji regresyjnych skilla': 'The skill regression assertion set',
  'Reguła ochrony budżetu kontekstu egzekwowana w v2': 'Context budget rule enforced in v2',
}

// i18n-data-end

// Strings that carry a value, so an exact lookup cannot match them. The capture
// group goes into the English sentence at `{0}`.
const PATTERNS: Array<[RegExp, string]> = [
  [
    /^Wywołanie fs_read \((\S+)\) dla "package\.json" zakończyło się poprawnie w 9 ms \(245 tokenów\)\.$/,
    'The fs_read call ({0}) for "package.json" finished correctly in 9 ms (245 tokens).',
  ],
]

// i18n-data: the Polish side of the demo memory notes.

// the memory notes and the cross-pollinated knowledge the demo boot writes
const MEMORY_EN: Record<string, string> = {
  'Ograniczenie maxSteps do 5 oraz przycięcie grup narzędzi do wymaganych domen zmniejsza zużycie tokenów o 48-55% i eliminuje pętle retry w przebiegach Dojo.':
    'Capping maxSteps at 5 and trimming the tool groups to the required domains cuts the token use by 48-55% and removes the retry loops in Dojo runs.',
  'Wszystkie operacje agentów przechodzą przez UnifiedStores i szyny InMemoryTransport z aktywną kontrolą uprawnień PolicyStore oraz automatycznym śladem w TraceStore.':
    'Every agent operation goes through UnifiedStores and the InMemoryTransport channels, with the PolicyStore permission check active and an automatic trace in TraceStore.',
  'Wspólna dyrektywa wszystkich agentów: rozróżniaj obserwację ze śladu, hipotezę przyczyny głównej oraz zweryfikowane ustalenie potwierdzone testem ewaluacyjnym.':
    'The shared rule for every agent: keep an observation from a trace, a root cause hypothesis and a verified finding backed by an eval test apart.',
  '[ZAPYLONO Z security-auditor -> dojo-runner]: Przed zatwierdzeniem wyniku w Dojo Runner wykonaj deterministyczny test w sandbox_vm_eval z profilem strict i walidacją struktur tablicowych.':
    '[CROSS-POLLINATED FROM security-auditor -> dojo-runner]: Before you approve a result in the Dojo Runner, run a deterministic test in sandbox_vm_eval with the strict profile and array structure validation.',
  'Wykonywanie niezaufanego kodu wymaga profilu strict w SandboxStore (networkPolicy=isolated, scrubHostEnv=true, argument-array lub vm.runInNewContext) oraz defensywnej walidacji Array.isArray(tags).':
    'Running untrusted code needs the strict profile in the SandboxStore (networkPolicy=isolated, scrubHostEnv=true, an argument array or vm.runInNewContext) plus a defensive Array.isArray(tags) check.',
}

const lookup = (text: string): string => {
  const exact = ENGLISH[text] ?? MEMORY_EN[text]
  if (exact) return exact
  for (const [pattern, english] of PATTERNS) {
    const match = pattern.exec(text)
    if (match) return english.replace(/\{0\}/g, match[1] ?? '')
  }
  // A short preview cut from a seeded string (`value.slice(0, 180)`) keeps the
  // start of the text, so the English is cut the same way.
  for (const table of [ENGLISH, MEMORY_EN]) {
    for (const [polish, english] of Object.entries(table)) {
      if (polish.length > text.length && polish.startsWith(text)) {
        const cut = english.slice(0, text.length)
        const space = cut.lastIndexOf(' ')
        return space > 20 ? `${cut.slice(0, space)}…` : cut
      }
    }
  }
  return text
}

/**
 * A copy of `value` with every seeded Polish string translated. Only exact
 * matches change; objects, arrays and primitive fields are walked in place.
 */
export function localizeSeed<T>(value: T, lang: SeedLang): T {
  if (lang === 'pl') return value
  if (typeof value === 'string') return lookup(value) as unknown as T
  if (Array.isArray(value)) return value.map((item) => localizeSeed(item, lang)) as unknown as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = localizeSeed(item, lang)
    }
    return out as unknown as T
  }
  return value
}

/** The English for one seeded string, for code that needs a single value. */
export function seedText(text: string, lang: SeedLang): string {
  return lang === 'pl' ? text : lookup(text)
}

// Locale-aware words for seeded demo rows and product records.
//
// The stores keep their seed rows, while the console API asks for a language.
// This module translates on the way out, in the single place every route uses
// (`sendRedactedJson`):
//   - product records (role/tool bundles, playbooks, registry entries, sample
//     handoff and grounder) are matched by id/slug and translated in all six
//     languages from `product-i18n.ts`;
//   - legacy seeded strings are translated by exact text or known fragment,
//     with English as the fallback for languages that have no translated row;
//   - user/agent data (Blackboard slots, memory notes, logs) is not in any
//     table and is returned as-is.
//
// A request in Polish keeps Polish seeded text; product records still receive
// their Polish catalogue text even when the stored row was seeded in English.

import {
  PRODUCT_BUNDLES,
  PRODUCT_BUNDLE_IDS,
  PRODUCT_GROUNDERS,
  PRODUCT_HANDOFF_CAPSULES,
  PRODUCT_PLAYBOOKS,
  PRODUCT_PLAYBOOK_IDS,
  PRODUCT_STATUS_LABELS,
  PRODUCT_UNIVERSAL_SKILL_IDS,
  PRODUCT_UNIVERSAL_SKILLS,
  pickProductText,
  resolveProductKey,
} from './product-i18n.js'

export type SeedLang = 'pl' | 'en' | 'de' | 'es' | 'uk' | 'fr'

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

// Extra seeded product strings that were still stored in Polish in older demo
// records or wrote a Polish heading into an English report.
const FALLBACK_EN: Record<string, string> = {
  'Aktywna Karta Konsoli Operatora (BroadcastChannel Peer)':
    'Active Operator Console Tab (BroadcastChannel Peer)',
  'Pierwsza rejestracja w MCP Universal Registry': 'Initial registration in the MCP Universal Registry',
  'Specjalista MCP': 'MCP specialist',
  'Specjalista Wieloagentowy': 'Multi-agent specialist',
  'Specjalista Wykonawczy MCP': 'MCP execution specialist',
  'Specjalista Strumienia Roboczego': 'Workstream specialist',
  'Agent Wykonawczy MCP': 'MCP execution agent',
  'Agent Kooperacyjny': 'Cooperative agent',
  'Autonomiczny Poligon Wykonawczy': 'Autonomous execution arena',
  'Autor Propozycji RFC': 'RFC Proposal Author',
  'Wszyscy Agenci we Flocie MCP': 'All agents in the MCP fleet',
  'Pobierz kontekst z tablicy Blackboard': 'Fetch context from the Blackboard',
  'Dodaj ogrodzenie Zero-Trust (<untrusted_content>) do promptu':
    'Add the Zero-Trust fence (<untrusted_content>) to the prompt',
  'Dyrektywy zachowania (Core Directives):': 'Core Directives:',
  'Zachowania zabronione (Behavioral Guardrails):': 'Behavioral Guardrails:',
  'Preferowane procedury skilli:': 'Preferred skill procedures:',
  'Synchronizuj kluczowe ustalenia architektoniczne na tablicy Blackboard pod jednoznacznym kluczem namespace.':
    'Synchronize key architectural findings on the Blackboard under an unambiguous namespace key.',
  'PDF Document (1 strona)': 'PDF Document (1 page)',
  'Cel audytu: {{inputs.focus}}\n\n--- GIT ---\n{{steps.git_check.output}}':
    'Audit goal: {{inputs.focus}}\n\n--- GIT ---\n{{steps.git_check.output}}',
  polskim: 'English',
  'Sprawdzenie wyniku Auto-Compliance Auditor >= 85%': 'Auto-Compliance Auditor score check >= 85%',
  'Symulacja Dry-Run i aplikacja zmiany': 'Dry-run simulation and change application',
  'Zdefiniowano interfejsy BlackboardSlot, SemanticIntentLock i ConsensusProposal':
    'Defined the BlackboardSlot, SemanticIntentLock and ConsensusProposal interfaces',
  'Zbuduj widok operacyjny w src/views/AgentCoordinationHubView.tsx':
    'Build the operator view in src/views/AgentCoordinationHubView.tsx',
  'Inicjalna rejestracja globalna w MCP Universal Registry':
    'Initial global registration in the MCP Universal Registry',
  'Kontrakt blokady zapisu Write-Path Lease (ze schowka)':
    'Write-Path Lease write-lock contract (from clipboard)',
}

// Old labels inside generated prompts/reports. These are fragments, so they are
// replaced inside a longer string instead of only on an exact match.
const LEGACY_FRAGMENTS: Array<[string, string]> = [
  ['[ZAKAZ]', '[FORBIDDEN]'],
  ['Kluczowe fakty: ', 'Key facts: '],
  ['(plik: ', '(file: '],
  ['Dyrektywy zachowania (Core Directives):', 'Core Directives:'],
  ['Zachowania zabronione (Behavioral Guardrails):', 'Behavioral Guardrails:'],
  ['Preferowane procedury skilli: ', 'Preferred skill procedures: '],
  [
    'Synchronizuj kluczowe ustalenia architektoniczne na tablicy Blackboard pod jednoznacznym kluczem namespace.',
    'Synchronize key architectural findings on the Blackboard under an unambiguous namespace key.',
  ],
  ['## 4. Punkty Kontrolne Ewolucji Skilli (Skill Evolution Checkpoints)', '## 4. Skill Evolution Checkpoints'],
  ['**ID Checkpointu**', '**Checkpoint ID**'],
  ['**Przebieg bazowy vs zoptymalizowany**', '**Baseline vs optimized run**'],
  ['### Wnioski Refleksyjne i Dowodowe (', '### Reflection and Evidence Findings ('],
]

const lookup = (text: string, lang: SeedLang = 'en'): string => {
  const status = PRODUCT_STATUS_LABELS[text]
  if (status && lang !== 'pl') return pickProductText(status, lang)
  const exact = ENGLISH[text] ?? MEMORY_EN[text] ?? FALLBACK_EN[text]
  if (exact) return exact
  for (const [pattern, english] of PATTERNS) {
    const match = pattern.exec(text)
    if (match) return english.replace(/\{0\}/g, match[1] ?? '')
  }
  // A short preview cut from a seeded string (`value.slice(0, 180)`) keeps the
  // start of the text, so the English is cut the same way.
  for (const table of [ENGLISH, MEMORY_EN, FALLBACK_EN]) {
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

type RenameMap = Map<string, string>

function rememberRename(renames: RenameMap, from: unknown, to: string): void {
  if (typeof from !== 'string' || !from || from === to) return
  renames.set(from, to)
}

function collectRenames(value: unknown, lang: SeedLang, renames: RenameMap): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRenames(item, lang, renames)
    return
  }
  if (!value || typeof value !== 'object') return
  const obj = value as Record<string, unknown>
  const bundleKey = resolveProductKey(obj, PRODUCT_BUNDLES, PRODUCT_BUNDLE_IDS)
  if (bundleKey) {
    const t = PRODUCT_BUNDLES[bundleKey]!
    rememberRename(renames, obj.name, pickProductText(t.name, lang))
    rememberRename(renames, obj.targetRole, pickProductText(t.targetRole, lang))
  }
  const playbookKey = resolveProductKey(obj, PRODUCT_PLAYBOOKS, PRODUCT_PLAYBOOK_IDS)
  if (playbookKey) {
    const t = PRODUCT_PLAYBOOKS[playbookKey]!
    rememberRename(renames, obj.name, pickProductText(t.name, lang))
    rememberRename(renames, obj.targetRole, pickProductText(t.targetRole, lang))
    if (Array.isArray(obj.steps)) {
      const steps = obj.steps as Array<Record<string, unknown>>
      steps.forEach((step, index) => {
        const tr = t.steps[index]
        if (tr) rememberRename(renames, step.title, pickProductText(tr.title, lang))
      })
    }
  }
  const universalKey = resolveProductKey(obj, PRODUCT_UNIVERSAL_SKILLS, PRODUCT_UNIVERSAL_SKILL_IDS)
  if (universalKey) {
    const t = PRODUCT_UNIVERSAL_SKILLS[universalKey]!
    rememberRename(renames, obj.name, pickProductText(t.name, lang))
  }
  const handoffKey = typeof obj.id === 'string' ? (PRODUCT_HANDOFF_CAPSULES[obj.id] ? obj.id : null) : null
  if (handoffKey) {
    const t = PRODUCT_HANDOFF_CAPSULES[handoffKey]!
    rememberRename(renames, obj.taskTitle, pickProductText(t.taskTitle, lang))
    rememberRename(renames, obj.fromAgentRole, pickProductText(t.fromAgentRole, lang))
    rememberRename(renames, obj.toAgentRole, pickProductText(t.toAgentRole, lang))
  }
  const grounderKey = resolveProductKey(obj, PRODUCT_GROUNDERS)
  if (grounderKey) {
    const t = PRODUCT_GROUNDERS[grounderKey]!
    rememberRename(renames, obj.title, pickProductText(t.title, lang))
  }
  for (const item of Object.values(obj)) collectRenames(item, lang, renames)
}

function applyProductOverride(
  source: Record<string, unknown>,
  out: Record<string, unknown>,
  lang: SeedLang,
): void {
  const bundleKey = resolveProductKey(source, PRODUCT_BUNDLES, PRODUCT_BUNDLE_IDS)
  if (bundleKey) {
    const t = PRODUCT_BUNDLES[bundleKey]!
    out.name = pickProductText(t.name, lang)
    out.targetRole = pickProductText(t.targetRole, lang)
    out.description = pickProductText(t.description, lang)
    out.readinessChecklist = t.readinessChecklist.map((item) => pickProductText(item, lang))
  }
  const playbookKey = resolveProductKey(source, PRODUCT_PLAYBOOKS, PRODUCT_PLAYBOOK_IDS)
  if (playbookKey) {
    const t = PRODUCT_PLAYBOOKS[playbookKey]!
    out.name = pickProductText(t.name, lang)
    out.description = pickProductText(t.description, lang)
    out.targetRole = pickProductText(t.targetRole, lang)
    if (Array.isArray(out.steps)) {
      out.steps = (out.steps as Array<Record<string, unknown>>).map((step, index) => {
        const order = typeof step.stepOrder === 'number' ? step.stepOrder - 1 : index
        const tr = t.steps[order] ?? t.steps[index]
        if (!tr) return step
        return {
          ...step,
          title: pickProductText(tr.title, lang),
          purpose: pickProductText(tr.purpose, lang),
        }
      })
    }
  }
  const universalKey = resolveProductKey(source, PRODUCT_UNIVERSAL_SKILLS, PRODUCT_UNIVERSAL_SKILL_IDS)
  if (universalKey) {
    const t = PRODUCT_UNIVERSAL_SKILLS[universalKey]!
    out.name = pickProductText(t.name, lang)
    out.description = pickProductText(t.description, lang)
    if (Array.isArray(out.versions)) {
      out.versions = (out.versions as Array<Record<string, unknown>>).map((version) => {
        if (version.versionNumber === 1 || version.versionId === 'v1') {
          return { ...version, changelog: pickProductText(t.initialChangelog, lang) }
        }
        return version
      })
    }
  }
  const handoffKey = typeof source.id === 'string' ? (PRODUCT_HANDOFF_CAPSULES[source.id] ? source.id : null) : null
  if (handoffKey) {
    const t = PRODUCT_HANDOFF_CAPSULES[handoffKey]!
    out.taskTitle = pickProductText(t.taskTitle, lang)
    out.fromAgentRole = pickProductText(t.fromAgentRole, lang)
    out.toAgentRole = pickProductText(t.toAgentRole, lang)
    out.executiveSummary = pickProductText(t.executiveSummary, lang)
    out.completedDeliverables = t.completedDeliverables.map((item) => pickProductText(item, lang))
    out.nextStepChecklist = t.nextStepChecklist.map((item) => pickProductText(item, lang))
  }
  const grounderKey = resolveProductKey(source, PRODUCT_GROUNDERS)
  if (grounderKey) {
    const t = PRODUCT_GROUNDERS[grounderKey]!
    out.title = pickProductText(t.title, lang)
  }
}

function localizeString(text: string, lang: SeedLang, renames: RenameMap): string {
  let out = text
  if (lang !== 'pl') {
    out = lookup(out, lang)
    for (const [from, to] of LEGACY_FRAGMENTS) {
      if (out.includes(from)) out = out.split(from).join(to)
    }
  }
  for (const [from, to] of renames) {
    if (out.includes(from)) out = out.split(from).join(to)
  }
  return out
}

function localizeNode(value: unknown, lang: SeedLang, renames: RenameMap): unknown {
  if (typeof value === 'string') return localizeString(value, lang, renames)
  if (Array.isArray(value)) return value.map((item) => localizeNode(item, lang, renames))
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(source)) {
      out[key] = localizeNode(item, lang, renames)
    }
    applyProductOverride(source, out, lang)
    return out
  }
  return value
}

/**
 * A copy of `value` with product records translated by id/slug and seeded
 * Polish strings translated (English fallback for languages without a row).
 * Objects, arrays and primitive fields are walked recursively.
 */
export function localizeSeed<T>(value: T, lang: SeedLang): T {
  const renames: RenameMap = new Map()
  collectRenames(value, lang, renames)
  return localizeNode(value, lang, renames) as T
}

/** The localized text for one seeded string, for code that needs a single value. */
export function seedText(text: string, lang: SeedLang): string {
  if (lang === 'pl') return text
  return lookup(text, lang)
}

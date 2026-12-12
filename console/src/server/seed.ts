import { demoMode } from '../../agent-env-mcp-server/src/lib/demo.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

/**
 * Populates an empty .agent-env store on first boot with sample skills (including
 * v1 -> v2 version history), memory notes, tasks, an evaluation benchmark suite, a sample
 * trace session with a structured reflection report, and provenance graph edges.
 *
 * This is demo content: a fresh home must not look like a used one, so the rows are
 * written only with `AGENT_ENV_DEMO=1` (see `demoMode()`), and every row carries the
 * `_seed_` marker, which makes the API answer `demo: true`. Without the flag a fresh
 * home stays empty and the console shows its own empty states instead of fake history.
 * Never overwrites or touches an already-initialized workspace.
 */
const BOOTSTRAP_AUTHOR = 'bootstrap_seed_01'

export async function seedInitialWorkspaceIfEmpty(stores: UnifiedStores): Promise<void> {
  if (!demoMode()) return

  const [existingSkills, existingMemories, existingTraces] = await Promise.all([
    stores.skills.list(),
    stores.memory.list(),
    stores.traces.read({ limit: 5 }),
  ])

  if (existingSkills.length > 0 || existingMemories.length > 0 || existingTraces.length > 0) {
    return
  }

  // 1. Seed a real Skill with v1 -> v2 evolution so version diffing & rollback are immediately inspectable
  await stores.skills.save({
    name: 'workspace-audit-protocol',
    description: 'Procedura bezpiecznej inspekcji repozytorium, budżetu kontekstu i weryfikacji plików przed edycją.',
    instructions: [
      '# Workspace Audit Protocol',
      '',
      '## Kiedy stosować',
      'Uruchamiaj na początku każdej nowej sesji analitycznej lub przed modyfikacją nieznanego modułu.',
      '',
      '## Kroki',
      '1. Wywołaj `env_overview`, aby ustalić ścieżki katalogów i otwarte zadania.',
      '2. Użyj `fs_list` oraz `fs_grep` zamiast pełnego czytania dużych plików.',
      '3. Zapisz kluczowe ustalenia architektoniczne w `memory_set` pod prefiksem `architecture/`.',
    ].join('\n'),
    overwrite: true,
    author: BOOTSTRAP_AUTHOR,
    reason: 'Wersja bazowa v1 procedury audytu przestrzeni roboczej',
  })

  await stores.skills.save({
    name: 'workspace-audit-protocol',
    description: 'Procedura bezpiecznej inspekcji repozytorium, budżetu kontekstu i weryfikacji plików przed edycją.',
    instructions: [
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
    ].join('\n'),
    overwrite: true,
    author: BOOTSTRAP_AUTHOR,
    reason: 'Dodano ochronę budżetu kontekstu i weryfikację ścieżek przed fs_edit (v2)',
  })

  await stores.skills.save({
    name: 'safe-sandbox-verification',
    description: 'Zasady uruchamiania testów i weryfikacji zmian w piaskownicy z obsługą bramek zatwierdzania.',
    instructions: [
      '# Safe Sandbox Verification',
      '',
      '## Zasady bezpieczeństwa',
      '1. Każde wywołanie `sandbox_exec` podlega bramce zatwierdzania operatora (`require_approval`).',
      '2. Formułuj polecenia deterministycznie, bez łączenia destrukcyjnych operacji z testami.',
      '3. Po zakończeniu sesji zapisz przekazanie kontekstu przez `handover_save`.',
    ].join('\n'),
    overwrite: true,
    author: BOOTSTRAP_AUTHOR,
    reason: 'Utworzenie procedury bezpiecznej weryfikacji w piaskownicy',
  })

  // 2. Seed durable Memory notes
  const archMem = await stores.memory.set(
    'architecture/mcp-aio-overview',
    'Środowisko MCP-AIO łączy lokalny transport stdio, zdalny endpoint Streamable HTTP (/mcp) oraz wbudowanego runnera AI na wspólnym atomowym magazynie dyskowym (.agent-env).',
    ['architecture', 'mcp', 'core'],
    'overwrite',
    { author: BOOTSTRAP_AUTHOR, sessionId: 'ses_bootstrap_seed_01' },
  )

  const ruleMem = await stores.memory.set(
    'rules/context-budget-guard',
    'Unikaj odczytywania całych plików powyżej 400 linii bez wcześniejszego zawężenia zakresu za pomocą fs_grep. Powtarzanie identycznych argumentów narzędzia marnuje budżet tokenów.',
    ['rules', 'performance', 'tokens'],
    'overwrite',
    { author: BOOTSTRAP_AUTHOR, sessionId: 'ses_bootstrap_seed_01' },
  )

  // 3. Seed shared Tasks
  const t1 = await stores.tasks.add({
    title: 'Przeprowadzić benchmark porównawczy v1 vs v2 dla workspace-audit-protocol',
    note: 'Sprawdzić zużycie tokenów oraz brak błędów ścieżek w zakładce Skille i Ewaluacje.',
    status: 'todo',
    agent: BOOTSTRAP_AUTHOR,
  })

  await stores.tasks.add({
    title: 'Skonfigurować zewnętrznego klienta MCP (Claude Code / Cursor) przez endpoint /mcp',
    note: 'Wygenerować token z zakresem traces:write i memory:read w zakładce Dostęp i Sekrety.',
    status: 'doing',
    agent: BOOTSTRAP_AUTHOR,
  })

  // 4. Seed initial trace events + handover + evidence-backed reflection report
  stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'session-start',
    status: 'ok',
  })
  const okTrace = stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'tool',
    tool: 'env_overview',
    status: 'ok',
    durationMs: 18,
    outputChars: 1420,
    tokens: 355,
    args: '{}',
  })
  const readTrace = stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'tool',
    tool: 'fs_read',
    status: 'ok',
    durationMs: 9,
    outputChars: 980,
    tokens: 245,
    args: '{"path":"package.json"}',
  })
  stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'tool',
    tool: 'fs_list',
    status: 'ok',
    durationMs: 11,
    outputChars: 640,
    tokens: 160,
    args: '{"path":"src"}',
  })
  stores.traces.record({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    kind: 'session-end',
    status: 'ok',
    durationMs: 410,
  })
  await stores.traces.waitForPending()

  await stores.handovers.save({
    sessionId: 'ses_bootstrap_seed_01',
    agent: 'cursor-agent',
    title: 'Inicjalizacja magazynu wiedzy i procedur audytu MCP-AIO',
    summary: 'Zapisano architekturę bazową, dwie procedury skilli (w tym aktualizację v2 optymalizującą budżet kontekstu) oraz zestaw ewaluacyjny.',
    done: ['Utworzono workspace-audit-protocol v1 i v2', 'Zapisano reguły budżetu kontekstu'],
    next: ['Uruchomić test regresyjny skilla w Poligonie lub Laboratorium Skilli'],
    blockers: [],
    artifacts: ['package.json', 'server.ts'],
  })

  const reflection = await stores.reflections.create({
    sessionId: 'ses_bootstrap_seed_01',
    title: 'Optymalizacja kolejności odczytu i budżetu kontekstu w sesji ses_bootstrap_seed_01',
    severity: 'low',
    confidence: 'high',
    verificationStatus: 'applied_to_skill',
    observations: [
      `Wywołanie fs_read (${readTrace.id}) dla "package.json" zakończyło się poprawnie w 9 ms (245 tokenów).`,
      'Wstępna inspekcja drzewa katalogów przez fs_list i zawężanie wyszukiwania przez fs_grep pozwala ograniczyć zużycie budżetu kontekstu w kolejnych krokach.',
    ],
    rootCauseHypothesis:
      'Jawny wymóg wcześniejszego użycia fs_list / fs_grep oraz weryfikacji ścieżki przed fs_edit w wersji v2 stabilizuje zużycie tokenów poniżej limitu.',
    evidence: [
      {
        traceId: readTrace.id,
        tool: 'fs_read',
        ts: readTrace.ts,
        status: 'ok',
        rawExcerpt: '{"path":"package.json"} -> ok (245 tokens, 9 ms)',
        durationMs: readTrace.durationMs ?? 9,
        tokens: readTrace.tokens ?? 245,
      },
    ],
    proposals: [
      {
        kind: 'skill_patch',
        targetName: 'workspace-audit-protocol',
        title: 'Wymuś inspekcję fs_list / fs_grep przed odczytem lub edycją pliku',
        rationale: 'Chroni budżet tokenów oraz zapobiega błędom ścieżek w pierwszych krokach sesji.',
        proposedDescription: 'Procedura bezpiecznej inspekcji repozytorium, budżetu kontekstu i weryfikacji plików przed edycją.',
        proposedContent: (await stores.skills.read('workspace-audit-protocol'))?.instructions ?? '',
      },
    ],
    generatedBy: 'deterministic-analyzer',
  })
  if (reflection.proposals[0]) {
    await stores.reflections.updateProposalStatus(reflection.id, reflection.proposals[0].id, 'applied', 'v2')
  }

  // 5. Seed a ready-to-run Evaluation Benchmark Suite
  const suite = await stores.evals.saveSuite({
    name: 'Audyt struktury projektu bez błędów narzędziowych',
    description: 'Sprawdza, czy agent używa narzędzi orientacji i plików bez błędów ENOENT oraz mieści się w budżecie tokenów.',
    targetSkillSlug: 'workspace-audit-protocol',
    prompt: 'Sprawdź strukturę katalogu głównego projektu, odczytaj nazwę aplikacji z metadata.json i podaj krótkie podsumowanie.',
    allowedToolGroups: ['environment', 'files', 'memory', 'graph'],
    maxSteps: 6,
    timeoutMs: 60_000,
    assertions: [
      {
        kind: 'no_tool_errors',
        target: '0',
        description: 'Zero błędów wywołań narzędzi MCP podczas całej sesji',
      },
      {
        kind: 'file_exists',
        target: 'metadata.json',
        description: 'Potwierdzenie obecności pliku metadata.json w przestrzeni roboczej',
      },
      {
        kind: 'output_contains',
        target: 'MCP-AIO',
        description: 'Odpowiedź końcowa zawiera rzeczywistą nazwę systemu z metadata.json',
      },
      {
        kind: 'max_tokens',
        target: '6000',
        description: 'Łączny koszt wyjść narzędzi poniżej 6000 tokenów',
      },
    ],
  })

  // 6. Seed provenance edges in GraphStore
  await stores.graph.addEdge({
    fromKind: 'reflection',
    fromId: reflection.id,
    toKind: 'trace',
    toId: readTrace.id,
    relation: 'derived_from_trace',
    note: 'Dowód z audytu sesji początkowej',
    author: BOOTSTRAP_AUTHOR,
  })
  await stores.graph.addEdge({
    fromKind: 'reflection',
    fromId: reflection.id,
    toKind: 'skill',
    toId: 'workspace-audit-protocol',
    relation: 'improves_skill',
    note: 'Zastosowano poprawkę tworzącą wersję v2',
    author: BOOTSTRAP_AUTHOR,
  })
  await stores.graph.addEdge({
    fromKind: 'eval',
    fromId: suite.id,
    toKind: 'skill',
    toId: 'workspace-audit-protocol',
    relation: 'validates_skill',
    note: 'Zestaw asercji regresyjnych skilla',
    author: BOOTSTRAP_AUTHOR,
  })
  await stores.graph.addEdge({
    fromKind: 'memory',
    fromId: archMem.key,
    toKind: 'trace',
    toId: okTrace.id,
    relation: 'authored_in_session',
    author: BOOTSTRAP_AUTHOR,
  })
  await stores.graph.addEdge({
    fromKind: 'memory',
    fromId: ruleMem.key,
    toKind: 'skill',
    toId: 'workspace-audit-protocol',
    relation: 'relates_to',
    note: 'Reguła ochrony budżetu kontekstu egzekwowana w v2',
    author: BOOTSTRAP_AUTHOR,
  })
  await stores.graph.addEdge({
    fromKind: 'task',
    fromId: t1.id,
    toKind: 'eval',
    toId: suite.id,
    relation: 'relates_to',
    author: BOOTSTRAP_AUTHOR,
  })
}

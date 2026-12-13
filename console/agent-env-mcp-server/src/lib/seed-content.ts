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
    'Procedure for a safe repository audit, a context budget and file checks before an edit.',
  auditV1Instructions: [
    '# Workspace Audit Protocol',
    '',
    '## When to use',
    'Run it at the start of every new analysis session, or before you change a module you do not know.',
    '',
    '## Steps',
    '1. Call `env_overview` to learn the directory paths and the open tasks.',
    '2. Use `fs_list` and `fs_grep` instead of reading big files in full.',
    '3. Save the key architecture findings in `memory_set` under the `architecture/` prefix.',
  ],
  auditV1Reason: 'Wersja bazowa v1 procedury audytu przestrzeni roboczej',
  auditV2Instructions: [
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
  ],
  auditV2Reason: 'Added the context budget guard and the path check before fs_edit (v2)',
  sandboxDescription:
    'Rules for running tests and checking changes in the sandbox, with the approval gates in place.',
  sandboxInstructions: [
    '# Safe Sandbox Verification',
    '',
    '## Safety rules',
    '1. Every `sandbox_exec` call passes an operator approval gate (`require_approval`).',
    '2. Formułuj polecenia deterministycznie, bez łączenia destrukcyjnych operacji z testami.',
    '3. When the session ends, save the context handover with `handover_save`.',
  ],
  sandboxReason: 'Created the safe sandbox verification procedure',

  // 2. Memory notes
  memoryArchitecture:
    'The MCP-AIO environment joins the local stdio transport, the remote Streamable HTTP endpoint (/mcp) and a built-in AI runner on one atomic disk store (.agent-env).',
  memoryContextRule:
    'Do not read whole files over 400 lines without narrowing the range with fs_grep first. Repeating the same tool arguments wastes the token budget.',

  // 3. Tasks
  taskBenchmarkTitle: 'Run a v1 versus v2 comparison benchmark for workspace-audit-protocol',
  taskBenchmarkNote: 'Check the token use and make sure there are no path errors in the Skills and Evaluations tab.',
  taskClientTitle: 'Connect an external MCP client (Claude Code / Cursor) through the /mcp endpoint',
  taskClientNote: 'Wygenerować token z zakresem traces:write i memory:read w zakładce Dostęp i Sekrety.',

  // 4. Handover
  handoverTitle: 'Inicjalizacja magazynu wiedzy i procedur audytu MCP-AIO',
  handoverSummary:
    'Saved the base architecture, two skill procedures (including the v2 update that tunes the context budget) and the evaluation suite.',
  handoverDone: ['Utworzono workspace-audit-protocol v1 i v2', 'Saved the context budget rules'],
  handoverNext: ['Run the skill regression test in the Arena or the Skill Lab'],

  // Reflection
  reflectionTitle: 'Read order and context budget tuning in session ses_bootstrap_seed_01',
  reflectionObservation: (traceId: string) =>
    `The fs_read call (${traceId}) for "package.json" finished in 9 ms (245 tokens).`,
  reflectionObservation2:
    'Checking the directory tree with fs_list and narrowing the search with fs_grep first keeps the context budget lower in the next steps.',
  reflectionRootCause:
    'Requiring fs_list / fs_grep before a read and the path check before fs_edit in v2 holds the token use under the limit.',
  proposalTitle: 'Require an fs_list / fs_grep check before reading or editing a file',
  proposalRationale: 'Protects the token budget and prevents path errors in the first steps of a session.',

  // 5. Eval suite
  suiteName: 'Project structure audit with no tool errors',
  suiteDescription:
    'Checks that the agent uses the orientation and file tools without ENOENT errors and stays inside the token budget.',
  suitePrompt:
    'Check the root structure of the project, read the application name from metadata.json and give a short summary.',
  assertionNoErrors: 'Zero MCP tool call errors during the whole session',
  assertionFileExists: 'Potwierdzenie obecności pliku metadata.json w przestrzeni roboczej',
  assertionOutputContains: 'The final answer carries the real system name from metadata.json',
  assertionMaxTokens: 'Total cost of the tool output under 6000 tokens',

  // 6. Graph notes
  graphReflectionTrace: 'Proof from the opening session audit',
  graphReflectionSkill: 'Zastosowano poprawkę tworzącą wersję v2',
  graphEvalSkill: 'Zestaw asercji regresyjnych skilla',
  graphMemoryRule: 'The context budget rule enforced in v2',
} as const
// i18n-data-end

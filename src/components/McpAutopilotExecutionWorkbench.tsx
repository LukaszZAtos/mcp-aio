import {
  Activity,
  BookOpen,
  Check,
  Copy,
  Database,
  GitCompare,
  History,
  KeyRound,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AutopilotDagRecipe,
  AutopilotPipelineRunReport,
  AutopilotRecipesResponse,
  AutopilotVerifyAndSealReport,
  CodeModeExecResponse,
  CodeModeScratchpadResponse,
  GatewayExecutionHistoryEntry,
  GatewayExecutionHistoryResponse,
  GatewayHistoryCompareResponse,
  GatewayHistoryPromoteRecipeResponse,
  GatewayHistoryReplayResponse,
  GatewayIdempotencyCacheEntry,
  GatewayIdempotencyCacheResponse,
  GatewayTelemetryResponse,
  ScratchpadPromoteResponse,
  ScratchpadSnapshotDiffResponse,
} from '../types'

interface McpAutopilotExecutionWorkbenchProps {
  refreshSignal: number
  gatewayUrl: string
  wellKnownUrl: string
  importedStepsJson: string | null
  importedStepsSeq: number
  importedCodeModeJs?: string | null
  importedCodeModeSeq?: number
}

type ClientTargetId = 'cursor' | 'claude_code' | 'vscode' | 'windsurf' | 'codex'

const PIPELINE_PRESETS: Array<{
  id: string
  label: string
  description: string
  atomicPaths: string
  steps: Array<Record<string, unknown>>
}> = [
  {
    id: 'parallel-recon-pick',
    label: 'Równoległy rekonesans + pick + saveAs',
    description:
      'Uruchamia równoległą falę read-only (env_overview + memory_list), przycina odpowiedź przez pick oraz zapisuje pełny wynik do 0-tokenowego Scratchpada (saveAs).',
    atomicPaths: '',
    steps: [
      {
        id: 'env',
        tool: 'env_overview',
        args: {},
        pick: ['name', 'version', 'counts'],
        saveAs: 'dag_env_full',
      },
      {
        id: 'mem',
        tool: 'memory_list',
        args: { limit: 5 },
        pick: ['total', 'returned'],
      },
    ],
  },
  {
    id: 'conditional-when-branch',
    label: 'Warunkowe when + $steps',
    description:
      'Wyszukuje narzędzia, a kolejny krok wykonuje wyłącznie po spełnieniu warunku when (w przeciwnym razie bezpiecznie pomija).',
    atomicPaths: '',
    steps: [
      {
        id: 'probe',
        tool: 'tool_search',
        args: { query: 'verify goal evidence', onlyReadOnly: true, limit: 3 },
        pick: ['total', 'matches'],
      },
      {
        id: 'skip_demo',
        tool: 'memory_list',
        args: { limit: 2 },
        when: { path: '$steps.probe.total', equals: 0 },
      },
      {
        id: 'run_when_found',
        tool: 'workflow_list',
        args: {},
        when: { path: '$steps.probe.total', notEquals: 0 },
        pick: ['total'],
      },
    ],
  },
  {
    id: 'resilient-fallback-demo',
    label: 'Self-healing fallback + retry',
    description:
      'Demonstracja odpornego kroku DAG: odczyt nieistniejącego klucza pamięci automatycznie przełącza się na memory_list w tej samej turze.',
    atomicPaths: '',
    steps: [
      {
        id: 'lookup',
        tool: 'memory_get',
        args: { key: 'nonexistent/fallback-probe' },
        retry: { maxAttempts: 2, backoffMs: 50 },
        onError: 'fallback',
        fallback: {
          tool: 'memory_list',
          args: { limit: 5 },
        },
      },
    ],
  },
  {
    id: 'cross-turn-scratchpad-v26',
    label: 'Cross-turn $scratchpad (MCP 2.6)',
    description:
      'Krok 1 zapisuje przegląd środowiska do 0-tokenowego scratchpada (saveAs); krok 2 używa warunku when oraz interpolacji $scratchpad.<klucz> bez zużywania tokenów LLM.',
    atomicPaths: '',
    steps: [
      {
        id: 'seed_ctx',
        tool: 'env_overview',
        args: {},
        pick: ['name', 'version'],
        saveAs: 'dag_env_full',
      },
      {
        id: 'use_ctx',
        tool: 'tool_search',
        args: { query: '{{$scratchpad.dag_env_full.name}} memory', onlyReadOnly: true, limit: 3 },
        when: { path: '$scratchpad.dag_env_full.name', exists: true },
        pick: ['total', 'matches'],
      },
    ],
  },
  {
    id: 'rich-when-operators-v27',
    label: 'Bogate when: gt / contains / in (MCP 2.7)',
    description:
      'Deklaratywne rozgałęzianie DAG z operatorami numerycznymi (gt/gte/lt/lte), wyszukiwaniem podciągów (contains) i przynależnością do zbioru (in) bez wywoływania JS.',
    atomicPaths: '',
    steps: [
      {
        id: 'probe',
        tool: 'tool_search',
        args: { query: 'memory list', onlyReadOnly: true, limit: 4 },
        pick: ['total', 'matches'],
      },
      {
        id: 'run_gt',
        tool: 'workflow_list',
        args: {},
        when: { path: '$steps.probe.total', gt: 0 },
        pick: ['total'],
      },
      {
        id: 'skip_high_threshold',
        tool: 'memory_list',
        args: { prefix: 'audit/' },
        when: { path: '$steps.probe.total', gte: 9999 },
      },
    ],
  },
  {
    id: 'dag-fanout-fanin-v28',
    label: 'Fan-out / Fan-in DAG (dependsOn — MCP 2.8)',
    description:
      'Topologiczny graf zależności dependsOn: Fala 1 (root) → Fala 2 równolegle (branch_wf + branch_goals) → Fala 3 (join) z wykrywaniem cykli.',
    atomicPaths: '',
    steps: [
      { id: 'root', tool: 'env_overview', args: {}, pick: ['name', 'version'] },
      { id: 'branch_wf', tool: 'workflow_list', dependsOn: ['root'], args: {}, pick: ['total'] },
      { id: 'branch_goals', tool: 'memory_list', dependsOn: ['root'], args: { limit: 5 }, pick: ['total'] },
      {
        id: 'join',
        tool: 'tool_search',
        dependsOn: ['branch_wf', 'branch_goals'],
        args: { query: 'audit', onlyReadOnly: true, limit: 3 },
        pick: ['total'],
      },
    ],
  },
  {
    id: 'self-verifying-dag-v29',
    label: 'Self-verifying DAG (timeoutMs + assert — MCP 2.9)',
    description:
      'Każdy krok deklaruje własny limit czasu timeoutMs oraz asercję wyniku assert ($output.<pole>); niespełniona asercja z onError: "skip" bezpiecznie izoluje błąd bez zatrzymania potoku.',
    atomicPaths: '',
    steps: [
      {
        id: 'env_check',
        tool: 'env_overview',
        args: {},
        timeoutMs: 4000,
        assert: { path: '$output.name', exists: true },
        pick: ['name', 'version'],
      },
      {
        id: 'strict_optional',
        tool: 'memory_list',
        dependsOn: ['env_check'],
        args: {},
        timeoutMs: 3000,
        assert: { path: '$output.count', gte: 99999 },
        onError: 'skip',
      },
      {
        id: 'final_wf',
        tool: 'workflow_list',
        dependsOn: ['strict_optional'],
        args: {},
        timeoutMs: 3000,
        assert: { path: '$output.count', gte: 0 },
        pick: ['count'],
      },
    ],
  },
]

const CODE_MODE_PRESETS: Array<{
  id: string
  label: string
  description: string
  code: string
}> = [
  {
    id: 'parallel-memo-zero-token',
    label: 'Parallel + mcp.memo (0-token cache)',
    description:
      'Pierwsze uruchomienie pobiera env_overview i memory_list równolegle; drugie uruchomienie w tej samej sesji trafia w cache scratchpada (0 wywołań narzędzi).',
    code: `const snapshot = await mcp.memo('workbench_recon_v1', async () => {
  const [env, mem] = await mcp.parallel([
    { tool: 'env_overview', args: {} },
    { tool: 'memory_list', args: { limit: 5 } },
  ]);
  mcp.assert(env.ok && mem.ok, 'Równoległy rekonesans musi zakończyć się sukcesem');
  return {
    server: env.data?.name ?? 'mcp-aio',
    memoriesTotal: mem.data?.total ?? mem.data?.count ?? 0,
    cachedAt: new Date().toISOString(),
  };
});
mcp.assert(Boolean(snapshot && snapshot.server), 'Snapshot musi zawierać nazwę środowiska');
console.log('Scratchpad keys:', mcp.scratchpad.keys());
return snapshot;`,
  },
  {
    id: 'schema-and-assert',
    label: 'Introspekcja mcp.schema + mcp.assert',
    description:
      'Sprawdza adnotacje i wymagane pola schematu narzędzia w runtime, wykonuje bezpieczne wywołanie read-only i weryfikuje kontrakt przez mcp.assert().',
    code: `const meta = mcp.schema('memory_list');
mcp.assert(meta.exists && meta.annotations?.readOnlyHint === true, 'memory_list musi być read-only');
const res = await mcp.call('memory_list', { limit: 3 });
mcp.assert(res.ok === true, 'Wywołanie memory_list musi zakończyć się sukcesem');
return {
  tool: meta.tool,
  readOnly: meta.annotations.readOnlyHint,
  requiredParameters: meta.requiredParameters,
  allowedProperties: meta.allowedProperties,
  totalMemories: res.data?.total ?? res.data?.count ?? 0,
};`,
  },
  {
    id: 'recipe-in-code-mode',
    label: 'Wywołanie przepisu mcp.recipe()',
    description:
      'Uruchamia zapisany parametryzowany przepis DAG workspace-health-recon bezpośrednio z piaskownicy Code Mode 2.3 z kontrolą asercji.',
    code: `const run = await mcp.recipe('workspace-health-recon', {}, { dryRun: false });
mcp.assert(run.ok && run.data?.report?.ok === true, 'Przepis workspace-health-recon powinien zakończyć się sukcesem');
return {
  recipe: run.data?.recipe?.slug ?? 'workspace-health-recon',
  executedSteps: run.data?.report?.executedSteps ?? 0,
  durationMs: run.data?.report?.durationMs ?? 0,
};`,
  },
  {
    id: 'batch-and-budget-v24',
    label: 'DAG mcp.batch() + mcp.budget()',
    description:
      'Uruchamia deklaratywny potok DAG (retry/fallback + pick + saveAs) wewnątrz Code Mode 2.4 i kontroluje pozostały budżet wywołań/czasu przez mcp.budget().',
    code: `const before = mcp.budget();
const dag = await mcp.batch([
  { id: 'env', tool: 'env_overview', args: {}, pick: ['name', 'version'], saveAs: 'cm_batch_env' },
  {
    id: 'heal',
    tool: 'memory_get',
    args: { key: 'nonexistent/cm-batch-probe' },
    onError: 'fallback',
    fallback: { tool: 'memory_list', args: { limit: 3 } },
    pick: ['total', 'count'],
  },
]);
const after = mcp.budget();
mcp.assert(dag.ok === true, 'Potok mcp.batch powinien zakończyć się sukcesem');
mcp.assert(after.callsRemaining < before.callsRemaining, 'Budżet wywołań powinien zostać odliczony');
return {
  dagOk: dag.ok,
  executedSteps: dag.executedSteps,
  scratchpadSaved: Boolean(mcp.scratchpad.get('cm_batch_env')),
  budgetAfter: { callsUsed: after.callsUsed, callsRemaining: after.callsRemaining, remainingMs: after.remainingMs },
};`,
  },
  {
    id: 'code-mode-v25-primitives',
    label: 'Code Mode 2.5: map + diff + pick + retry',
    description:
      'Równoległe mapowanie mcp.map(), bezpieczny ponawiacz mcp.retry(), przycinanie mcp.pick() oraz beztokenowe porównanie strukturalne mcp.diff() w V8.',
    code: `const targets = ['memory_list', 'workflow_list', 'goal_list'];
const inspected = await mcp.map(
  targets,
  async (toolName) => {
    const meta = mcp.schema(toolName);
    return mcp.pick(meta, ['tool', 'exists', 'annotations.readOnlyHint']);
  },
  { concurrency: 3 },
);
const liveMem = await mcp.retry(
  async () => mcp.call('memory_list', { limit: 3 }),
  { maxAttempts: 2, backoffMs: 50 },
);
mcp.assert(liveMem.ok === true, 'Wywołanie memory_list z mcp.retry musi się powieść');
const delta = mcp.diff(
  { toolsChecked: 2, status: 'draft' },
  { toolsChecked: inspected.length, status: 'verified' },
);
mcp.scratchpad.set('v25_audit_snapshot', { inspected, delta });
return { inspectedCount: inspected.length, diffChanged: delta.changed, modifiedCount: delta.modifiedCount };`,
  },
  {
    id: 'code-mode-v26-validate-scratchpad',
    label: 'Code Mode 2.6: mcp.validate() + $scratchpad',
    description:
      'Waliduje argumenty w 0 ms przez mcp.validate() (wykrywa literówki i brakujące pola), zapisuje kontekst w scratchpadzie i używa $scratchpad.<klucz> wewnątrz mcp.batch().',
    code: `const okCheck = mcp.validate('memory_list', { prefix: 'audit/' });
const typoCheck = mcp.validate('memory_list', { prefx: 'audit/' });
mcp.assert(okCheck.valid === true, 'Poprawne argumenty memory_list powinny przejść walidację');
mcp.assert(typoCheck.valid === false && typoCheck.unknownProperties.includes('prefx'), 'Literówka prefx powinna zostać wykryta');
mcp.scratchpad.set('v26_query_cfg', { query: 'security audit', limit: 3 });
const batch = await mcp.batch([
  {
    id: 'find_sec',
    tool: 'tool_search',
    when: { path: '$scratchpad.v26_query_cfg.query', exists: true },
    args: { query: '$scratchpad.v26_query_cfg.query', limit: '$scratchpad.v26_query_cfg.limit', onlyReadOnly: true },
    pick: ['total'],
  },
]);
mcp.assert(batch.ok === true, 'Potok z interpolacją $scratchpad powinien się powieść');
return {
  validArgsOk: okCheck.valid,
  typoDetected: typoCheck.unknownProperties,
  typoSuggestion: typoCheck.suggestions,
  batchExecutedSteps: batch.executedSteps,
  matchesFound: batch.steps[0]?.data?.total ?? 0,
};`,
  },
  {
    id: 'code-mode-v27-plan-and-rich-when',
    label: 'Code Mode 2.7: mcp.plan() + when gt/contains',
    description:
      'Planuje wielokrokowy DAG i fale równoległe w 0 ms przez mcp.plan() (zero efektów ubocznych), weryfikuje literówki w parametrach, a potem uruchamia czysty potok z operatorem when.gt.',
    code: `const badPlan = mcp.plan([
  { id: 'bad', tool: 'memory_list', args: { prefx: 'audit/' } },
]);
mcp.assert(badPlan.ok === false && badPlan.issues.length > 0, 'mcp.plan powinien wykryć literówkę prefx');
const steps = [
  { id: 'env', tool: 'env_overview', args: {}, pick: ['name', 'version'] },
  { id: 'scan', tool: 'tool_search', args: { query: 'memory', onlyReadOnly: true, limit: 3 }, pick: ['total'] },
  { id: 'follow', tool: 'workflow_list', args: {}, when: { path: '$steps.scan.total', gt: 0 }, pick: ['total'] },
];
const goodPlan = mcp.plan(steps, { parallelReadOnly: true });
mcp.assert(goodPlan.ok === true && goodPlan.plannedWavesCount === 2, 'Niezależne kroki read-only powinny trafić do fali 1, a krok z when do fali 2');
const executed = await mcp.batch(steps);
mcp.assert(executed.ok === true && executed.executedSteps === 3, 'Potok po akceptacji mcp.plan powinien wykonać wszystkie 3 kroki');
  return {
  badPlanIssues: badPlan.issues,
  plannedWaves: goodPlan.waves,
  executedSteps: executed.executedSteps,
  matchesTotal: executed.steps[1]?.data?.total ?? 0,
};`,
  },
  {
    id: 'code-mode-v28-dag-snapshots',
    label: 'Code Mode 2.8: mcp.plan(dependsOn) + scratchpad.snapshot()',
    description:
      'Wykrywa cykl DAG w 0 ms przez mcp.plan(), planuje 3-falowy fan-out/fan-in z dependsOn oraz demonstruje checkpointy mcp.scratchpad.snapshot / diffSnapshot / restore.',
    code: `const cyclicPlan = mcp.plan([
  { id: 'a', tool: 'env_overview', dependsOn: ['b'], args: {} },
  { id: 'b', tool: 'memory_list', dependsOn: ['a'], args: {} },
]);
mcp.assert(cyclicPlan.ok === false && cyclicPlan.issues.some((x) => x.includes('DAG_CYCLE_DETECTED')), 'mcp.plan powinien wykryć cykl DAG');
const diamondPlan = mcp.plan([
  { id: 'root', tool: 'env_overview', args: {} },
  { id: 'b1', tool: 'workflow_list', dependsOn: ['root'], args: {} },
  { id: 'b2', tool: 'memory_list', dependsOn: ['root'], args: {} },
  { id: 'join', tool: 'tool_search', dependsOn: ['b1', 'b2'], args: { query: 'memory', limit: 2 } },
], { parallelReadOnly: true });
mcp.assert(diamondPlan.ok === true && diamondPlan.usedExplicitDag === true && diamondPlan.plannedWavesCount === 3, 'Graf diamentowy powinien dać 3 fale (1 -> [2 równoległe] -> 1)');
mcp.scratchpad.set('v28_state', { phase: 'clean', rev: 1 });
mcp.scratchpad.snapshot('cp_clean');
mcp.scratchpad.set('v28_state', { phase: 'mutated', rev: 2 });
const diff = mcp.scratchpad.diffSnapshot('cp_clean');
mcp.assert(diff.diff.changed === true, 'diffSnapshot powinien wykryć mutację po zapisie checkpointu');
mcp.scratchpad.restore('cp_clean');
const restored = mcp.scratchpad.get('v28_state');
mcp.assert(restored?.phase === 'clean', 'restore powinien przywrócić stan sprzed mutacji');
return {
  cycleBlocked: !cyclicPlan.ok,
  diamondWaves: diamondPlan.waves,
  diffModifiedCount: diff.diff.modifiedCount,
  restoredState: restored,
  snapshots: mcp.scratchpad.listSnapshots(),
};`,
  },
  {
    id: 'code-mode-v29-history-assert',
    label: 'Code Mode 2.9: mcp.history() + batch assert/timeoutMs',
    description:
      'Łączy introspekcję historii bieżącej sesji mcp.history(5) z samoweryfikującym potokiem mcp.batch() wykorzystującym timeoutMs i deklaratywne assert ($output.<pole>).',
    code: `const recentHistory = mcp.history(5);
const dag = await mcp.batch([
  {
    id: 'env',
    tool: 'env_overview',
    args: {},
    timeoutMs: 4000,
    assert: { path: '$output.name', exists: true },
    pick: ['name', 'version'],
  },
  {
    id: 'guarded_skip',
    tool: 'memory_list',
    dependsOn: ['env'],
    args: {},
    timeoutMs: 3000,
    assert: { path: '$output.count', gt: 99999 },
    onError: 'skip',
  },
  {
    id: 'wf',
    tool: 'workflow_list',
    dependsOn: ['guarded_skip'],
    args: {},
    timeoutMs: 3000,
    assert: { path: '$output.count', gte: 0 },
    pick: ['count'],
  },
]);
mcp.assert(dag.ok === true && dag.skippedSteps === 1, 'Potok powinien zakończyć się sukcesem z 1 pominiętym krokiem po asercji');
return {
  recentHistoryCount: recentHistory.length,
  latestHistoryId: recentHistory[0]?.id ?? null,
  dagOk: dag.ok,
  skippedSteps: dag.skippedSteps,
  wavesExecuted: dag.wavesExecuted,
};`,
  },
]

const CLIENT_TARGETS: Array<{ id: ClientTargetId; label: string; fileHint: string }> = [
  { id: 'cursor', label: 'Cursor', fileHint: '.cursor/mcp.json' },
  { id: 'claude_code', label: 'Claude Code', fileHint: 'CLI (terminal)' },
  { id: 'vscode', label: 'VS Code', fileHint: '.vscode/mcp.json' },
  { id: 'windsurf', label: 'Windsurf', fileHint: '~/.codeium/windsurf/mcp_config.json' },
  { id: 'codex', label: 'Codex CLI', fileHint: '~/.codex/config.toml' },
]

function buildClientConfigSnippet(target: ClientTargetId, gatewayUrl: string): string {
  const safeUrl = gatewayUrl || 'http://127.0.0.1:3000/mcp?profile=gateway'
  if (target === 'cursor') {
    return JSON.stringify(
      {
        mcpServers: {
          'mcp-aio-gateway': {
            url: safeUrl,
            headers: {
              Authorization: 'Bearer <YOUR_MCP_TOKEN>',
              'MCP-Protocol-Version': '2026-07-28',
            },
          },
        },
      },
      null,
      2,
    )
  }
  if (target === 'claude_code') {
    return `claude mcp add --transport http mcp-aio-gateway "${safeUrl}" \\\n  --header "Authorization: Bearer <YOUR_MCP_TOKEN>" \\\n  --header "MCP-Protocol-Version: 2026-07-28"`
  }
  if (target === 'vscode') {
    return JSON.stringify(
      {
        servers: {
          'mcp-aio-gateway': {
            type: 'http',
            url: safeUrl,
            headers: {
              Authorization: 'Bearer ${input:mcp_aio_token}',
              'MCP-Protocol-Version': '2026-07-28',
            },
          },
        },
      },
      null,
      2,
    )
  }
  if (target === 'windsurf') {
    return JSON.stringify(
      {
        mcpServers: {
          'mcp-aio-gateway': {
            serverUrl: safeUrl,
            headers: {
              Authorization: 'Bearer <YOUR_MCP_TOKEN>',
            },
          },
        },
      },
      null,
      2,
    )
  }
  return [
    '[mcp_servers.mcp_aio_gateway]',
    `url = "${safeUrl}"`,
    'bearer_token_env_var = "MCP_AIO_TOKEN"',
  ].join('\n')
}

export function McpAutopilotExecutionWorkbench({
  refreshSignal,
  gatewayUrl,
  wellKnownUrl,
  importedStepsJson,
  importedStepsSeq,
  importedCodeModeJs,
  importedCodeModeSeq = 0,
}: McpAutopilotExecutionWorkbenchProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Live Gateway 2.3 Telemetry
  const [telemetryData, setTelemetryData] = useState<GatewayTelemetryResponse | null>(null)
  const [telemetryLoading, setTelemetryLoading] = useState(true)

  // Parameterized DAG Recipe Library
  const [recipes, setRecipes] = useState<AutopilotDagRecipe[]>([])
  const [recipesLoading, setRecipesLoading] = useState(true)
  const [recipesError, setRecipesError] = useState<string | null>(null)
  const [selectedRecipeSlug, setSelectedRecipeSlug] = useState<string>('')
  const [recipeInputs, setRecipeInputs] = useState<Record<string, string>>({})
  const [recipeBusy, setRecipeBusy] = useState<'dry' | 'live' | 'delete' | null>(null)
  const [saveRecipeOpen, setSaveRecipeOpen] = useState(false)
  const [newRecipeSlug, setNewRecipeSlug] = useState('')
  const [newRecipeTitle, setNewRecipeTitle] = useState('')
  const [newRecipeDesc, setNewRecipeDesc] = useState('')
  const [saveRecipeBusy, setSaveRecipeBusy] = useState(false)
  const [saveRecipeFeedback, setSaveRecipeFeedback] = useState<string | null>(null)

  // Section 04: Interactive DAG Pipeline Runner
  const [pipelineLabel, setPipelineLabel] = useState('ui-dag-recon')
  const [pipelineJson, setPipelineJson] = useState(() =>
    JSON.stringify(PIPELINE_PRESETS[0]!.steps, null, 2),
  )
  const [atomicPathsText, setAtomicPathsText] = useState('')
  const [parallelReadOnly, setParallelReadOnly] = useState(true)
  const [pipelineBusyMode, setPipelineBusyMode] = useState<'dry' | 'live' | null>(null)
  const [pipelineError, setPipelineError] = useState<string | null>(null)
  const [pipelineReport, setPipelineReport] = useState<AutopilotPipelineRunReport | null>(null)

  // Section 04B: Interactive Code Mode 2.4 Sandbox Console
  const [codeModeSessionId, setCodeModeSessionId] = useState('workbench-cm')
  const [codeModeMaxCalls, setCodeModeMaxCalls] = useState(12)
  const [codeModeTimeoutMs, setCodeModeTimeoutMs] = useState(8000)
  const [codeModeSource, setCodeModeSource] = useState(() => CODE_MODE_PRESETS[0]!.code)
  const [codeModeBusy, setCodeModeBusy] = useState(false)
  const [codeModeError, setCodeModeError] = useState<string | null>(null)
  const [codeModeResult, setCodeModeResult] = useState<CodeModeExecResponse | null>(null)

  // Section 04C: Gateway Execution History, Auto-Param Promotion & Idempotency Cache
  const [historyEntries, setHistoryEntries] = useState<GatewayExecutionHistoryEntry[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyModeFilter, setHistoryModeFilter] = useState<'all' | 'batch' | 'code_mode' | 'single'>('all')
  const [autoParameterizePromote, setAutoParameterizePromote] = useState(true)
  const [historyNotice, setHistoryNotice] = useState<string | null>(null)
  const [replayingHistoryId, setReplayingHistoryId] = useState<string | null>(null)
  const [promotingHistoryId, setPromotingHistoryId] = useState<string | null>(null)
  const [replayResult, setReplayResult] = useState<GatewayHistoryReplayResponse | null>(null)
  const [compareIdA, setCompareIdA] = useState<string>('')
  const [compareIdB, setCompareIdB] = useState<string>('')
  const [compareBusy, setCompareBusy] = useState(false)
  const [compareError, setCompareError] = useState<string | null>(null)
  const [compareResult, setCompareResult] = useState<GatewayHistoryCompareResponse | null>(null)
  const [idempotencyEntries, setIdempotencyEntries] = useState<GatewayIdempotencyCacheEntry[]>([])
  const [idempotencyLoading, setIdempotencyLoading] = useState(true)
  const [clearingIdempotencyKey, setClearingIdempotencyKey] = useState<string | null>(null)

  // Section 05A: Verify & Seal SHA-256
  const [sealSummary, setSealSummary] = useState(
    'Zweryfikowano konfigurację bramy MCP All-in-One oraz kontrakty narzędzi w trybie audytu operacyjnego.',
  )
  const [sealPathsText, setSealPathsText] = useState('agent-env-mcp-server/src/tools/gateway.ts')
  const [sealMemoryKey, setSealMemoryKey] = useState('')
  const [sealVaultSlug, setSealVaultSlug] = useState('')
  const [sealBusy, setSealBusy] = useState(false)
  const [sealError, setSealError] = useState<string | null>(null)
  const [sealReport, setSealReport] = useState<AutopilotVerifyAndSealReport | null>(null)

  // Section 05B: Code Mode Scratchpad Inspector
  const [scratchpad, setScratchpad] = useState<CodeModeScratchpadResponse | null>(null)
  const [scratchpadLoading, setScratchpadLoading] = useState(true)
  const [scratchpadError, setScratchpadError] = useState<string | null>(null)
  const [scratchpadNotice, setScratchpadNotice] = useState<string | null>(null)
  const [promotingKey, setPromotingKey] = useState<string | null>(null)
  const [clearingSession, setClearingSession] = useState<string | null>(null)
  const [snapshotBusySession, setSnapshotBusySession] = useState<string | null>(null)
  const [snapshotDiffBusyKey, setSnapshotDiffBusyKey] = useState<string | null>(null)
  const [snapshotDiffResult, setSnapshotDiffResult] = useState<ScratchpadSnapshotDiffResponse | null>(null)
  const [confirmResetAffinity, setConfirmResetAffinity] = useState(false)
  const [resettingAffinity, setResettingAffinity] = useState(false)

  // Section 05C: Client Config Generator
  const [clientTarget, setClientTarget] = useState<ClientTargetId>('cursor')

  useEffect(() => {
    if (importedStepsJson && importedStepsSeq > 0) {
      setPipelineJson(importedStepsJson)
      setPipelineLabel('autopilot-brief-dag')
      setPipelineError(null)
    }
  }, [importedStepsJson, importedStepsSeq])

  useEffect(() => {
    if (importedCodeModeJs && importedCodeModeSeq > 0) {
      setCodeModeSource(importedCodeModeJs)
      setCodeModeError(null)
    }
  }, [importedCodeModeJs, importedCodeModeSeq])

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyTextSafe(text)
    if (ok) {
      setCopiedKey(key)
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 1800)
    }
  }

  const loadTelemetry = useCallback(async () => {
    setTelemetryLoading(true)
    try {
      const data = await apiRequest<GatewayTelemetryResponse>('/api/mcp/all-in-one/telemetry')
      setTelemetryData(data)
    } catch {
      // Telemetry is auxiliary; preserve last known values silently if unavailable
    } finally {
      setTelemetryLoading(false)
    }
  }, [])

  const loadRecipes = useCallback(async () => {
    setRecipesLoading(true)
    setRecipesError(null)
    try {
      const data = await apiRequest<AutopilotRecipesResponse>('/api/mcp/all-in-one/recipes')
      setRecipes(data.recipes)
      setSelectedRecipeSlug((prev) => {
        if (prev && data.recipes.some((r) => r.slug === prev)) return prev
        return data.recipes[0]?.slug ?? ''
      })
    } catch (err) {
      setRecipesError(
        err instanceof Error ? err.message : 'Nie udało się pobrać biblioteki przepisów DAG.',
      )
    } finally {
      setRecipesLoading(false)
    }
  }, [])

  const loadScratchpad = useCallback(async () => {
    setScratchpadLoading(true)
    setScratchpadError(null)
    try {
      const data = await apiRequest<CodeModeScratchpadResponse>('/api/mcp/all-in-one/scratchpad')
      setScratchpad(data)
    } catch (err) {
      setScratchpadError(
        err instanceof Error
          ? err.message
          : 'Nie udało się pobrać stanu sesyjnego scratchpada Code Mode.',
      )
    } finally {
      setScratchpadLoading(false)
    }
  }, [])

  const loadHistory = useCallback(async (mode: 'all' | 'batch' | 'code_mode' | 'single' = historyModeFilter) => {
    setHistoryLoading(true)
    try {
      const qs = mode === 'all' ? '?limit=20' : `?limit=20&mode=${encodeURIComponent(mode)}`
      const data = await apiRequest<GatewayExecutionHistoryResponse>(`/api/mcp/all-in-one/history${qs}`)
      setHistoryEntries(data.entries)
    } catch {
      // Preserve last known entries silently if auxiliary history fetch fails
    } finally {
      setHistoryLoading(false)
    }
  }, [historyModeFilter])

  const loadIdempotency = useCallback(async () => {
    setIdempotencyLoading(true)
    try {
      const data = await apiRequest<GatewayIdempotencyCacheResponse>('/api/mcp/all-in-one/idempotency?limit=25')
      setIdempotencyEntries(data.entries)
    } catch {
      // Auxiliary cache panel; keep last known list silently on transient error
    } finally {
      setIdempotencyLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadScratchpad()
    void loadRecipes()
    void loadTelemetry()
    void loadHistory()
    void loadIdempotency()
  }, [loadScratchpad, loadRecipes, loadTelemetry, loadHistory, loadIdempotency, refreshSignal])

  const selectedRecipe = recipes.find((r) => r.slug === selectedRecipeSlug) ?? null

  const selectRecipe = (recipe: AutopilotDagRecipe) => {
    setSelectedRecipeSlug(recipe.slug)
    const defaults: Record<string, string> = {}
    for (const p of recipe.parameters) {
      defaults[p.name] = p.defaultValue ?? ''
    }
    setRecipeInputs(defaults)
    setRecipesError(null)
  }

  const handleRunRecipe = async (dryRun: boolean) => {
    if (!selectedRecipe) return
    setRecipeBusy(dryRun ? 'dry' : 'live')
    setRecipesError(null)
    setPipelineError(null)
    try {
      const inputsPayload: Record<string, unknown> = {}
      for (const param of selectedRecipe.parameters) {
        const val = recipeInputs[param.name]
        inputsPayload[param.name] = val !== undefined && val !== '' ? val : (param.defaultValue ?? '')
      }
      const res = await apiRequest<{
        recipe: { slug: string; title: string }
        report: AutopilotPipelineRunReport
      }>(`/api/mcp/all-in-one/recipes/${encodeURIComponent(selectedRecipe.slug)}/run`, {
        method: 'POST',
        body: { inputs: inputsPayload, dryRun },
      })
      setPipelineReport(res.report)
      setPipelineLabel(`recipe:${selectedRecipe.slug}`)
      void loadTelemetry()
      void loadHistory()
      if (!dryRun) {
        void loadRecipes()
        void loadScratchpad()
      }
    } catch (err) {
      setRecipesError(
        err instanceof Error ? err.message : 'Nie udało się uruchomić przepisu DAG.',
      )
    } finally {
      setRecipeBusy(null)
    }
  }

  const handleDeleteRecipe = async (slug: string) => {
    setRecipeBusy('delete')
    setRecipesError(null)
    try {
      const res = await apiRequest<{ deleted: boolean; recipes: AutopilotDagRecipe[] }>(
        `/api/mcp/all-in-one/recipes/${encodeURIComponent(slug)}`,
        { method: 'DELETE' },
      )
      setRecipes(res.recipes)
      if (selectedRecipeSlug === slug) {
        setSelectedRecipeSlug(res.recipes[0]?.slug ?? '')
      }
      void loadTelemetry()
    } catch (err) {
      setRecipesError(
        err instanceof Error ? err.message : 'Nie udało się usunąć przepisu DAG.',
      )
    } finally {
      setRecipeBusy(null)
    }
  }

  const handleSaveCurrentAsRecipe = async () => {
    setSaveRecipeFeedback(null)
    setPipelineError(null)
    let parsedSteps: unknown
    try {
      parsedSteps = JSON.parse(pipelineJson)
    } catch (err) {
      setPipelineError(
        `Nieprawidłowy JSON kroków przed zapisem przepisu: ${err instanceof Error ? err.message : String(err)}`,
      )
      return
    }
    if (!Array.isArray(parsedSteps) || parsedSteps.length === 0) {
      setPipelineError('Podaj niepustą tablicę kroków JSON przed zapisem przepisu DAG.')
      return
    }
    const cleanSlug = newRecipeSlug.trim().toLowerCase()
    if (!/^[a-z0-9][a-z0-9-]{1,79}$/.test(cleanSlug)) {
      setPipelineError('Slug przepisu musi zawierać 2..80 znaków (małe litery, cyfry i myślniki).')
      return
    }
    if (newRecipeTitle.trim().length < 3) {
      setPipelineError('Tytuł przepisu musi mieć co najmniej 3 znaki.')
      return
    }
    setSaveRecipeBusy(true)
    try {
      const atomicWorkspacePaths = atomicPathsText
        .split(/[\n,]+/)
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 20)
      const res = await apiRequest<{ ok: boolean; recipe: AutopilotDagRecipe; recipes: AutopilotDagRecipe[] }>(
        '/api/mcp/all-in-one/recipes',
        {
          method: 'POST',
          body: {
            slug: cleanSlug,
            title: newRecipeTitle.trim(),
            description:
              newRecipeDesc.trim().length >= 5
                ? newRecipeDesc.trim()
                : `Własny przepis DAG zapisany z edytora (${parsedSteps.length} kroków).`,
            category: 'custom',
            parallelReadOnly,
            stopOnError: true,
            steps: parsedSteps,
            ...(atomicWorkspacePaths.length > 0 ? { atomicWorkspacePaths } : {}),
            tags: ['custom', 'workbench'],
          },
        },
      )
      setRecipes(res.recipes)
      setSelectedRecipeSlug(res.recipe.slug)
      setSaveRecipeFeedback(`Zapisano przepis "${res.recipe.slug}" w .agent-env/autopilot-recipes.json.`)
      setNewRecipeSlug('')
      setNewRecipeTitle('')
      setNewRecipeDesc('')
      setSaveRecipeOpen(false)
      void loadTelemetry()
    } catch (err) {
      setPipelineError(
        err instanceof Error ? err.message : 'Nie udało się zapisać przepisu DAG.',
      )
    } finally {
      setSaveRecipeBusy(false)
    }
  }

  const handleRunPipeline = async (dryRun: boolean) => {
    setPipelineError(null)
    let parsedSteps: unknown
    try {
      parsedSteps = JSON.parse(pipelineJson)
    } catch (err) {
      setPipelineError(
        `Nieprawidłowy JSON kroków potoku: ${err instanceof Error ? err.message : String(err)}`,
      )
      return
    }
    if (!Array.isArray(parsedSteps) || parsedSteps.length === 0) {
      setPipelineError('Podaj niepustą tablicę JSON kroków (1..12 elementów).')
      return
    }
    setPipelineBusyMode(dryRun ? 'dry' : 'live')
    try {
      const atomicWorkspacePaths = atomicPathsText
        .split(/[\n,]+/)
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 20)
      const cleanSess = codeModeSessionId.trim()
      const res = await apiRequest<{ report: AutopilotPipelineRunReport }>(
        '/api/mcp/all-in-one/pipeline-run',
        {
          method: 'POST',
          body: {
            label: pipelineLabel.trim() || 'ui-dag-pipeline',
            steps: parsedSteps,
            parallelReadOnly,
            stopOnError: true,
            dryRun,
            atomicWorkspacePaths,
            ...(cleanSess && /^[a-zA-Z0-9._:-]{1,64}$/.test(cleanSess) ? { sessionId: cleanSess } : {}),
          },
        },
      )
      setPipelineReport(res.report)
      void loadTelemetry()
      void loadHistory()
      if (!dryRun) {
        void loadScratchpad()
      }
    } catch (err) {
      setPipelineError(
        err instanceof Error ? err.message : 'Nie udało się wykonać potoku DAG MCP.',
      )
    } finally {
      setPipelineBusyMode(null)
    }
  }

  const handleVerifyAndSeal = async () => {
    const trimmed = sealSummary.trim()
    if (trimmed.length < 5) {
      setSealError('Wprowadź podsumowanie prac (minimum 5 znaków).')
      return
    }
    const cleanVaultSlug = sealVaultSlug.trim().toLowerCase()
    if (cleanVaultSlug && !/^[a-z0-9-]+$/.test(cleanVaultSlug)) {
      setSealError('Slug Knowledge Vault może zawierać wyłącznie małe litery, cyfry i myślniki.')
      return
    }
    setSealBusy(true)
    setSealError(null)
    try {
      const changedPaths = sealPathsText
        .split(/[\n,]+/)
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 25)
      const body: Record<string, unknown> = {
        summary: trimmed,
        ...(changedPaths.length > 0 ? { changedPaths } : {}),
        ...(sealMemoryKey.trim() ? { memoryKey: sealMemoryKey.trim() } : {}),
        ...(cleanVaultSlug ? { vaultSlug: cleanVaultSlug } : {}),
      }
      const res = await apiRequest<{ report: AutopilotVerifyAndSealReport }>(
        '/api/mcp/all-in-one/verify-and-seal',
        { method: 'POST', body },
      )
      setSealReport(res.report)
    } catch (err) {
      setSealError(
        err instanceof Error
          ? err.message
          : 'Nie udało się uruchomić weryfikacji i pieczęci SHA-256.',
      )
    } finally {
      setSealBusy(false)
    }
  }

  const handleClearScratchpadSession = async (sessionId: string) => {
    setClearingSession(sessionId)
    setScratchpadError(null)
    try {
      const res = await apiRequest<CodeModeScratchpadResponse>(
        `/api/mcp/all-in-one/scratchpad/${encodeURIComponent(sessionId)}`,
        { method: 'DELETE' },
      )
      setScratchpad({ stats: res.stats, sessions: res.sessions })
      void loadTelemetry()
    } catch (err) {
      setScratchpadError(
        err instanceof Error ? err.message : 'Nie udało się wyczyścić sesji scratchpada.',
      )
    } finally {
      setClearingSession(null)
    }
  }

  const handlePromoteScratchpadEntry = async (sessionId: string, key: string) => {
    const token = `${sessionId}::${key}`
    setPromotingKey(token)
    setScratchpadError(null)
    setScratchpadNotice(null)
    try {
      const res = await apiRequest<ScratchpadPromoteResponse>('/api/mcp/all-in-one/scratchpad/promote', {
        method: 'POST',
        body: { sessionId, key },
      })
      setScratchpadNotice(
        `Wypromowano klucz "${res.sourceKey}" do trwałej pamięci MCP pod kluczem "${res.memoryKey}" (${res.bytes} B).`,
      )
      void loadTelemetry()
    } catch (err) {
      setScratchpadError(
        err instanceof Error ? err.message : 'Nie udało się wypromować klucza scratchpada do pamięci.',
      )
    } finally {
      setPromotingKey(null)
    }
  }

  const handleCreateScratchpadSnapshot = async (sessionId: string) => {
    setSnapshotBusySession(sessionId)
    setScratchpadError(null)
    setScratchpadNotice(null)
    const snapName = `cp_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`
    try {
      const res = await apiRequest<{
        ok: boolean
        name: string
        keyCount: number
        sessions: CodeModeScratchpadResponse['sessions']
      }>(`/api/mcp/all-in-one/scratchpad/${encodeURIComponent(sessionId)}/snapshot`, {
        method: 'POST',
        body: { name: snapName },
      })
      setScratchpad((prev) => (prev ? { ...prev, sessions: res.sessions } : prev))
      setScratchpadNotice(`Zapisano snapshot "${res.name}" dla sesji "${sessionId}" (${res.keyCount} kluczy).`)
      void loadTelemetry()
    } catch (err) {
      setScratchpadError(
        err instanceof Error ? err.message : 'Nie udało się zapisać snapshotu scratchpada.',
      )
    } finally {
      setSnapshotBusySession(null)
    }
  }

  const handleRestoreScratchpadSnapshot = async (sessionId: string, name: string) => {
    setSnapshotBusySession(sessionId)
    setScratchpadError(null)
    setScratchpadNotice(null)
    try {
      const res = await apiRequest<{
        ok: boolean
        name: string
        restoredKeys: number
        sessions: CodeModeScratchpadResponse['sessions']
      }>(`/api/mcp/all-in-one/scratchpad/${encodeURIComponent(sessionId)}/restore`, {
        method: 'POST',
        body: { name },
      })
      setScratchpad((prev) => (prev ? { ...prev, sessions: res.sessions } : prev))
      setScratchpadNotice(`Przywrócono snapshot "${res.name}" dla sesji "${sessionId}" (${res.restoredKeys} kluczy).`)
      void loadScratchpad()
    } catch (err) {
      setScratchpadError(
        err instanceof Error ? err.message : 'Nie udało się przywrócić snapshotu scratchpada.',
      )
    } finally {
      setSnapshotBusySession(null)
    }
  }

  const handleResetAffinity = async () => {
    setResettingAffinity(true)
    try {
      await apiRequest('/api/mcp/all-in-one/affinity', { method: 'DELETE' })
      setConfirmResetAffinity(false)
      void loadTelemetry()
    } catch {
      // Telemetry refresh will reflect current server state
    } finally {
      setResettingAffinity(false)
    }
  }

  const handleRunCodeMode = async () => {
    setCodeModeError(null)
    const trimmedCode = codeModeSource.trim()
    if (!trimmedCode) {
      setCodeModeError('Wpisz kod JavaScript do uruchomienia w piaskownicy Code Mode 2.3.')
      return
    }
    const cleanSession = codeModeSessionId.trim() || 'workbench-cm'
    if (!/^[a-zA-Z0-9._:-]{1,64}$/.test(cleanSession)) {
      setCodeModeError('Identyfikator sesji może zawierać wyłącznie litery, cyfry oraz znaki . _ : - (maks. 64).')
      return
    }
    setCodeModeBusy(true)
    try {
      const res = await apiRequest<CodeModeExecResponse>('/api/mcp/all-in-one/code-mode-exec', {
        method: 'POST',
        body: {
          code: trimmedCode,
          sessionId: cleanSession,
          maxCalls: Math.min(Math.max(codeModeMaxCalls, 1), 20),
          timeoutMs: Math.min(Math.max(codeModeTimeoutMs, 100), 15_000),
        },
      })
      setCodeModeResult(res)
      void loadScratchpad()
      void loadTelemetry()
      void loadHistory()
    } catch (err) {
      setCodeModeError(
        err instanceof Error ? err.message : 'Nie udało się wykonać skryptu w piaskownicy Code Mode 2.4.',
      )
    } finally {
      setCodeModeBusy(false)
    }
  }

  const handleLoadHistoryEntryIntoEditor = (entry: GatewayExecutionHistoryEntry) => {
    setHistoryNotice(null)
    if (entry.replayPayload.mode === 'code_mode') {
      setCodeModeSource(entry.replayPayload.code)
      setCodeModeTimeoutMs(entry.replayPayload.timeoutMs)
      setCodeModeMaxCalls(entry.replayPayload.maxCalls)
      if (/^[a-zA-Z0-9._:-]{1,64}$/.test(entry.sessionId)) {
        setCodeModeSessionId(entry.sessionId)
      }
      setCodeModeError(null)
      setHistoryNotice(`Załadowano skrypt Code Mode (${entry.id}) do edytora 04B.`)
    } else if (entry.replayPayload.mode === 'batch') {
      setPipelineJson(JSON.stringify(entry.replayPayload.steps, null, 2))
      setParallelReadOnly(entry.replayPayload.parallelReadOnly)
      setPipelineLabel(`replay-${entry.id}`)
      setPipelineError(null)
      setHistoryNotice(`Załadowano potok DAG (${entry.id}) do Runnera 04.`)
    } else {
      setPipelineJson(
        JSON.stringify(
          [{ id: 'replay_1', tool: entry.replayPayload.tool, args: entry.replayPayload.args }],
          null,
          2,
        ),
      )
      setPipelineLabel(`replay-${entry.replayPayload.tool}`)
      setPipelineError(null)
      setHistoryNotice(`Załadowano pojedyncze narzędzie ${entry.replayPayload.tool} (${entry.id}) jako krok DAG w sekcji 04.`)
    }
  }

  const handleClearHistory = async () => {
    setHistoryNotice(null)
    setReplayResult(null)
    try {
      await apiRequest('/api/mcp/all-in-one/history', { method: 'DELETE' })
      setHistoryEntries([])
      setHistoryNotice('Wyczyszczono rejestr historii wykonań bramy.')
    } catch {
      // ignore silently
    }
  }

  const handleReplayHistoryEntry = async (entry: GatewayExecutionHistoryEntry) => {
    setReplayingHistoryId(entry.id)
    setHistoryNotice(null)
    setReplayResult(null)
    try {
      const res = await apiRequest<GatewayHistoryReplayResponse>(
        `/api/mcp/all-in-one/history/${encodeURIComponent(entry.id)}/replay`,
        {
          method: 'POST',
          body: { dryRun: false },
        },
      )
      setReplayResult(res)
      setHistoryNotice(
        res.ok
          ? `Odtworzono wykonanie ${entry.id} (${res.mode}) z sukcesem w sesji ${res.sessionId}.`
          : `Odtworzenie ${entry.id} (${res.mode}) zakończyło się błędem — sprawdź podgląd wyniku poniżej.`,
      )
      void loadHistory()
      void loadTelemetry()
      void loadScratchpad()
    } catch (err) {
      setHistoryNotice(
        err instanceof Error ? err.message : `Nie udało się odtworzyć wykonania ${entry.id}.`,
      )
    } finally {
      setReplayingHistoryId(null)
    }
  }

  const handlePromoteHistoryEntryToRecipe = async (entry: GatewayExecutionHistoryEntry) => {
    if (entry.replayPayload.mode === 'code_mode') return
    setPromotingHistoryId(entry.id)
    setHistoryNotice(null)
    try {
      const res = await apiRequest<GatewayHistoryPromoteRecipeResponse>(
        `/api/mcp/all-in-one/history/${encodeURIComponent(entry.id)}/promote-recipe`,
        {
          method: 'POST',
          body: { autoParameterize: autoParameterizePromote },
        },
      )
      setRecipes(res.recipes)
      setSelectedRecipeSlug(res.recipe.slug)
      const extractedCount = res.autoParameterizedCount ?? res.recipe.parameters.length
      setHistoryNotice(
        `Zapisano wykonanie ${entry.id} jako trwały przepis DAG "${res.recipe.slug}" (${res.recipe.steps.length} kroków${extractedCount > 0 ? `, auto-wyekstrahowano ${extractedCount} parametrów {{inputs.*}}` : ''}).`,
      )
      void loadTelemetry()
    } catch (err) {
      setHistoryNotice(
        err instanceof Error ? err.message : `Nie udało się wypromować wykonania ${entry.id} do przepisu DAG.`,
      )
    } finally {
      setPromotingHistoryId(null)
    }
  }

  const handleClearIdempotency = async (key?: string) => {
    const busyToken = key ?? '__ALL__'
    setClearingIdempotencyKey(busyToken)
    setHistoryNotice(null)
    try {
      const qs = key ? `?key=${encodeURIComponent(key)}` : ''
      const res = await apiRequest<{ clearedCount: number; remaining: number; entries: GatewayIdempotencyCacheEntry[] }>(
        `/api/mcp/all-in-one/idempotency${qs}`,
        { method: 'DELETE' },
      )
      setIdempotencyEntries(res.entries)
      setHistoryNotice(
        key
          ? `Unieważniono klucz idempotencyKey "${key}" (usunięto: ${res.clearedCount}, pozostało: ${res.remaining}).`
          : `Wyczyszczono bufor idempotencyKey (usunięto: ${res.clearedCount}).`,
      )
      void loadTelemetry()
    } catch (err) {
      setHistoryNotice(
        err instanceof Error ? err.message : 'Nie udało się unieważnić wpisu w buforze idempotencyKey.',
      )
    } finally {
      setClearingIdempotencyKey(null)
    }
  }

  const handleCompareHistory = async () => {
    const idA = compareIdA || historyEntries[1]?.id || ''
    const idB = compareIdB || historyEntries[0]?.id || ''
    if (!idA || !idB) {
      setCompareError('Wybierz dwa wykonania (A i B) do porównania.')
      return
    }
    setCompareBusy(true)
    setCompareError(null)
    try {
      const res = await apiRequest<GatewayHistoryCompareResponse>(
        `/api/mcp/all-in-one/history/compare?a=${encodeURIComponent(idA)}&b=${encodeURIComponent(idB)}`,
      )
      setCompareResult(res)
    } catch (err) {
      setCompareResult(null)
      setCompareError(err instanceof Error ? err.message : 'Nie udało się porównać wybranych wykonań.')
    } finally {
      setCompareBusy(false)
    }
  }

  const handleDiffScratchpadSnapshot = async (sessionId: string, snapshotName: string) => {
    const busyKey = `${sessionId}::${snapshotName}`
    setSnapshotDiffBusyKey(busyKey)
    setScratchpadError(null)
    try {
      const res = await apiRequest<ScratchpadSnapshotDiffResponse>(
        `/api/mcp/all-in-one/scratchpad/${encodeURIComponent(sessionId)}/diff?snapshot=${encodeURIComponent(snapshotName)}`,
      )
      setSnapshotDiffResult(res)
    } catch (err) {
      setSnapshotDiffResult(null)
      setScratchpadError(
        err instanceof Error ? err.message : `Nie udało się obliczyć różnic dla snapshotu ${snapshotName}.`,
      )
    } finally {
      setSnapshotDiffBusyKey(null)
    }
  }

  const activeClientMeta = CLIENT_TARGETS.find((c) => c.id === clientTarget) ?? CLIENT_TARGETS[0]!
  const clientSnippet = buildClientConfigSnippet(clientTarget, gatewayUrl)
  const tel = telemetryData?.telemetry
  const topAffinityTools = telemetryData?.affinity?.topTools ?? []
  const degradedAffinityTools = telemetryData?.affinity?.degradedTools ?? []

  return (
    <div className="space-y-6">
      {/* Live Gateway 2.8 Efficiency Telemetry Strip */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-5 py-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Telemetria Bramy MCP 2.9 (na żywo · agentenv://gateway/telemetry)
            </span>
            {tel?.persistence?.enabled && (
              <span className="inline-flex items-center gap-1 rounded border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                <Database className="w-3 h-3" />
                Trwały stan: {tel.persistence.fileName ?? 'gateway-state.json'} · affinity: {tel.persistence.persistedAffinityTools ?? 0}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
            <span>Potoki DAG: {tel?.batchPipelineRuns ?? 0}</span>
            <span>Fale DAG dependsOn: {tel?.dagDependencyWaves ?? 0}</span>
            <span>Asercje DAG: {tel?.stepAssertionsChecked ?? 0}</span>
            <span>Timeouty kroków: {tel?.stepTimeoutsTriggered ?? 0}</span>
            <span>Dry-Run: {tel?.dryRunPreflights ?? 0}</span>
            <span>Code Mode: {tel?.codeModeRuns ?? 0}</span>
            <span>Plany mcp.plan: {tel?.dagPlansComputed ?? 0}</span>
            <span>Snapshoty scratchpad: {tel?.scratchpadSnapshots ?? 0}</span>
            <span>Walidacje: {tel?.schemaValidations ?? 0}</span>
            <span>$scratchpad: {tel?.scratchpadInterpolations ?? 0}</span>
            <span>Idempotency hits: {tel?.idempotencyHits ?? 0} ({idempotencyEntries.length} akt.)</span>
            <span>map/diff: {(tel?.codeModeMapRuns ?? 0) + (tel?.codeModeDiffOps ?? 0)}</span>
            <span>Pominięte (when): {tel?.conditionalStepsSkipped ?? 0}</span>
            <span>Odzysk retry/fallback: {(tel?.retryRecoveries ?? 0) + (tel?.fallbackRecoveries ?? 0)}</span>
            <span>Trafienia mcp.memo: {tel?.memoCacheHits ?? 0}</span>
            <span>Mostek saveAs: {tel?.scratchpadBridgedSaves ?? 0}</span>
            <span>Promocje: {(tel?.scratchpadPromotions ?? 0) + (tel?.historyRecipePromotions ?? 0)}</span>
            <span>Odtworzenia: {tel?.historyReplays ?? 0}</span>
            <span>Oszczędność pick: ~{tel?.estimatedProjectionCharsSaved ?? 0} zn.</span>
            <span>Przepisy DAG: {telemetryData?.recipesSummary.total ?? recipes.length}</span>
            <button
              type="button"
              disabled={telemetryLoading}
              onClick={() => {
                void loadTelemetry()
                void loadIdempotency()
              }}
              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              aria-label="Odśwież telemetrię bramy"
            >
              <RefreshCw className={`w-3 h-3 ${telemetryLoading ? 'animate-spin' : ''}`} />
              <span>Odśwież</span>
            </button>
          </div>
        </div>
        {(topAffinityTools.length > 0 || degradedAffinityTools.length > 0) && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-sans font-medium text-slate-700 dark:text-slate-300">
                Adaptive Affinity (agentenv://gateway/affinity):
              </span>
              {topAffinityTools.slice(0, 5).map((entry) => {
                const nextHint = telemetryData?.affinity?.coOccurrences?.[entry.tool]?.[0]
                return (
                  <span key={entry.tool} className="text-slate-600 dark:text-slate-300">
                    {entry.tool} ({entry.invocations}× · {entry.successRatePct}% · {entry.avgDurationMs} ms
                    {nextHint ? ` → ${nextHint.nextTool}` : ''})
                  </span>
                )
              })}
              {degradedAffinityTools.length > 0 && (
                <span className="font-sans font-medium text-amber-700 dark:text-amber-400">
                  Degradacja (&le;75% OK):{' '}
                  {degradedAffinityTools
                    .slice(0, 3)
                    .map((d) => `${d.tool} (${d.successRatePct}%, err:${d.errors})`)
                    .join(', ')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 font-sans shrink-0">
              {confirmResetAffinity ? (
                <>
                  <button
                    type="button"
                    disabled={resettingAffinity}
                    onClick={() => void handleResetAffinity()}
                    className="text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {resettingAffinity ? 'Resetowanie…' : 'Potwierdź reset Affinity'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetAffinity(false)}
                    className="text-[11px] text-slate-500 dark:text-slate-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Anuluj
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetAffinity(true)}
                  className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Resetuj Affinity
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Section 04: Interactive DAG Pipeline Runner + Parameterized Recipe Library */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              04. Interaktywny Runner Potoków DAG i Biblioteka Przepisów (when · pick · retry/fallback · Rollback SHA-256)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Uruchamiaj gotowe parametryzowane przepisy DAG lub buduj własne potoki wielonarzędziowe z warunkami{' '}
              <span className="font-mono">when</span>, projekcją <span className="font-mono">pick</span>, samonaprawą{' '}
              <span className="font-mono">retry / onError: fallback</span> oraz sprawdzeniem polityk przed wykonaniem.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSaveRecipeOpen((v) => !v)
                setSaveRecipeFeedback(null)
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Zapisz jako Przepis</span>
            </button>
            <button
              type="button"
              disabled={pipelineBusyMode !== null}
              onClick={() => void handleRunPipeline(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{pipelineBusyMode === 'dry' ? 'Sprawdzanie…' : 'Dry-Run Pre-Flight'}</span>
            </button>
            <button
              type="button"
              disabled={pipelineBusyMode !== null}
              onClick={() => void handleRunPipeline(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{pipelineBusyMode === 'live' ? 'Wykonywanie…' : 'Uruchom Potok DAG'}</span>
            </button>
          </div>
        </div>

        {/* Parameterized DAG Recipe Library Bar */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B0F17]/50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Biblioteka Przepisów DAG ({recipes.length}) · zasób{' '}
                <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
                  agentenv://autopilot/recipes
                </span>
              </span>
            </div>
            <button
              type="button"
              disabled={recipesLoading}
              onClick={() => void loadRecipes()}
              className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${recipesLoading ? 'animate-spin' : ''}`} />
              <span>Odśwież przepisy</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {recipes.map((recipe) => {
              const active = recipe.slug === selectedRecipeSlug
              return (
                <button
                  key={recipe.slug}
                  type="button"
                  onClick={() => selectRecipe(recipe)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                      : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {recipe.title}{' '}
                  <span className="opacity-70 font-mono text-[10px]">
                    ({recipe.builtin ? 'wbud.' : 'własny'} · {recipe.steps.length})
                  </span>
                </button>
              )
            })}
          </div>

          {selectedRecipe && (
            <div className="p-3.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {selectedRecipe.slug}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      kategoria: {selectedRecipe.category} · uruchomień: {selectedRecipe.runCount}
                      {selectedRecipe.lastRunAt ? ` · ostatnio: ${formatTimestamp(selectedRecipe.lastRunAt)}` : ''}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{selectedRecipe.description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setPipelineLabel(selectedRecipe.slug)
                      setPipelineJson(JSON.stringify(selectedRecipe.steps, null, 2))
                      setAtomicPathsText((selectedRecipe.atomicWorkspacePaths ?? []).join(', '))
                      setParallelReadOnly(selectedRecipe.parallelReadOnly)
                      setPipelineError(null)
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    Wczytaj do edytora
                  </button>
                  <button
                    type="button"
                    disabled={recipeBusy !== null}
                    onClick={() => void handleRunRecipe(true)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {recipeBusy === 'dry' ? 'Dry-Run…' : 'Dry-Run Przepisu'}
                  </button>
                  <button
                    type="button"
                    disabled={recipeBusy !== null}
                    onClick={() => void handleRunRecipe(false)}
                    className="px-3 py-1.5 text-xs font-medium rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {recipeBusy === 'live' ? 'Uruchamianie…' : 'Uruchom Przepis'}
                  </button>
                  {!selectedRecipe.builtin && (
                    <button
                      type="button"
                      disabled={recipeBusy !== null}
                      onClick={() => void handleDeleteRecipe(selectedRecipe.slug)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Usuń</span>
                    </button>
                  )}
                </div>
              </div>

              {selectedRecipe.parameters.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {selectedRecipe.parameters.map((param) => (
                    <div key={param.name}>
                      <label
                        htmlFor={`recipe-param-${param.name}`}
                        className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        <span className="font-mono">{`{{inputs.${param.name}}}`}</span>
                        {param.required ? ' *' : ''} — {param.description}
                      </label>
                      <input
                        id={`recipe-param-${param.name}`}
                        type="text"
                        value={recipeInputs[param.name] ?? param.defaultValue ?? ''}
                        onChange={(e) =>
                          setRecipeInputs((prev) => ({ ...prev, [param.name]: e.target.value }))
                        }
                        placeholder={param.defaultValue ?? ''}
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {recipesError && (
            <div
              role="alert"
              className="p-2.5 rounded-md border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {recipesError}
            </div>
          )}

          {saveRecipeFeedback && (
            <div className="p-2.5 rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
              {saveRecipeFeedback}
            </div>
          )}
        </div>

        {/* Save Current DAG as Reusable Recipe Drawer */}
        {saveRecipeOpen && (
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-blue-50/40 dark:bg-blue-950/20 space-y-3">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Zapisz bieżący potok z edytora JSON jako trwały przepis DAG (mcp_autopilot_recipe_save)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="new-recipe-slug"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Slug (a-z, 0-9, -)
                </label>
                <input
                  id="new-recipe-slug"
                  type="text"
                  value={newRecipeSlug}
                  onChange={(e) => setNewRecipeSlug(e.target.value)}
                  placeholder="np. audit-memory-sync"
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="new-recipe-title"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Tytuł przepisu
                </label>
                <input
                  id="new-recipe-title"
                  type="text"
                  value={newRecipeTitle}
                  onChange={(e) => setNewRecipeTitle(e.target.value)}
                  placeholder="np. Audyt i synchronizacja pamięci"
                  className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="new-recipe-desc"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Krótki opis zastosowania
                </label>
                <input
                  id="new-recipe-desc"
                  type="text"
                  value={newRecipeDesc}
                  onChange={(e) => setNewRecipeDesc(e.target.value)}
                  placeholder="Co automatyzuje ten potok?"
                  className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saveRecipeBusy}
                onClick={() => void handleSaveCurrentAsRecipe()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saveRecipeBusy ? 'Zapisywanie…' : 'Zapisz przepis w bibliotece'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSaveRecipeOpen(false)}
                className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
              >
                Anuluj
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left: Pipeline Editor */}
          <div className="xl:col-span-6 p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {PIPELINE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setPipelineLabel(preset.id)
                    setPipelineJson(JSON.stringify(preset.steps, null, 2))
                    setAtomicPathsText(preset.atomicPaths)
                    setPipelineError(null)
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Szablon: {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="dag-pipeline-label"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Etykieta potoku
                </label>
                <input
                  id="dag-pipeline-label"
                  type="text"
                  value={pipelineLabel}
                  onChange={(e) => setPipelineLabel(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="dag-atomic-paths"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Ścieżki chronione transakcją SHA-256 (opcjonalnie)
                </label>
                <input
                  id="dag-atomic-paths"
                  type="text"
                  value={atomicPathsText}
                  onChange={(e) => setAtomicPathsText(e.target.value)}
                  placeholder="np. tmp/draft.json"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="dag-steps-json"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Definicja kroków DAG (JSON: id, tool, args, opcjonalnie when, pick, retry, onError, fallback)
              </label>
              <textarea
                id="dag-steps-json"
                rows={11}
                value={pipelineJson}
                onChange={(e) => setPipelineJson(e.target.value)}
                spellCheck={false}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-950 text-slate-100 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={parallelReadOnly}
                onChange={(e) => setParallelReadOnly(e.target.checked)}
              />
              <span>Grupuj niezależne kroki read-only w równoległe fale wykonania</span>
            </label>

            {pipelineError && (
              <div
                role="alert"
                className="p-3 rounded-md border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
              >
                {pipelineError}
              </div>
            )}
          </div>

          {/* Right: Pipeline Execution & Pre-Flight Report */}
          <div className="xl:col-span-6 flex flex-col">
            {!pipelineReport ? (
              <div className="p-6 space-y-2 text-xs text-slate-500 dark:text-slate-400">
                <p className="font-medium text-slate-800 dark:text-slate-200">
                  Gotowy do symulacji Pre-Flight lub wykonania na żywo
                </p>
                <p>
                  Użyj „Dry-Run Pre-Flight”, aby bez skutków ubocznych zweryfikować fale równoległe, istnienie
                  narzędzi (w tym narzędzi fallback), akcje Bramki Zgód oraz dzierżawy plików — lub uruchom przepis / potok.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                <div className="px-5 py-3 bg-slate-50/60 dark:bg-[#0B0F17]/60 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums text-[11px]">
                  <span
                    className={
                      pipelineReport.ok
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : 'font-semibold text-red-700 dark:text-red-400'
                    }
                  >
                    {pipelineReport.dryRun
                      ? pipelineReport.ok
                        ? 'DRY-RUN: GOTOWY DO WYKONANIA'
                        : 'DRY-RUN: WYKRYTO BLOKADY'
                      : pipelineReport.ok
                        ? 'POTOK ZAKOŃCZONY SUKCESEM'
                        : 'POTOK ZATRZYMANY BŁĘDEM'}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Kroki: {pipelineReport.totalSteps} · Wykonano: {pipelineReport.executedSteps} · Pominięto:{' '}
                    {pipelineReport.skippedSteps} · Czas: {pipelineReport.durationMs} ms · Tx:{' '}
                    {pipelineReport.transaction.status}
                  </span>
                </div>

                {pipelineReport.preflight && (
                  <div className="px-5 py-3 space-y-1 text-[11px] font-mono tabular-nums bg-slate-50/40 dark:bg-[#0B0F17]/30">
                    <div>
                      Planowane fale: {pipelineReport.preflight.plannedWaves} · Brakujące narzędzia:{' '}
                      {pipelineReport.preflight.missingTools.length} · Zablokowane polityką:{' '}
                      {pipelineReport.preflight.deniedSteps.length} · Wymagające zgody:{' '}
                      {pipelineReport.preflight.approvalRequiredSteps.length} · Konflikty dzierżaw:{' '}
                      {pipelineReport.preflight.leaseConflicts.length}
                    </div>
                    {pipelineReport.preflight.approvalRequiredSteps.length > 0 && (
                      <div className="text-amber-700 dark:text-amber-400">
                        Wymagana zgoda operatora:{' '}
                        {pipelineReport.preflight.approvalRequiredSteps
                          .map((s) => `${s.id}:${s.tool} (${s.riskLevel})`)
                          .join(', ')}
                      </div>
                    )}
                    {pipelineReport.preflight.leaseConflicts.length > 0 && (
                      <div className="text-red-700 dark:text-red-400">
                        Konflikty ścieżek:{' '}
                        {pipelineReport.preflight.leaseConflicts
                          .map((c) => `${c.path}: ${c.reason}`)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                )}

                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                  {pipelineReport.steps.map((step) => (
                    <div key={step.id} className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="text-slate-400">Fala {step.wave}</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {step.id} → {step.tool}
                          </span>
                          {step.projected && (
                            <span className="text-blue-600 dark:text-blue-400">[pick]</span>
                          )}
                          {step.attempts && step.attempts > 1 && (
                            <span className="text-amber-700 dark:text-amber-400">
                              [próby: {step.attempts}]
                            </span>
                          )}
                          {step.fallbackUsed && (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              [fallback → {step.fallbackTool}]
                            </span>
                          )}
                        </div>
                        <span
                          className={
                            step.skipped
                              ? 'text-slate-500 dark:text-slate-400'
                              : step.ok
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {step.skipped
                            ? 'POMINIĘTO'
                            : pipelineReport.dryRun
                              ? `policy: ${step.policyAction ?? 'allow'}`
                              : step.ok
                                ? `OK · ${step.durationMs} ms`
                                : `BŁĄD · ${step.durationMs} ms`}
                        </span>
                      </div>
                      {step.skipReason && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{step.skipReason}</p>
                      )}
                      {step.errorText && (
                        <p
                          className={`text-[11px] font-mono ${
                            step.ok
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-red-700 dark:text-red-300'
                          }`}
                        >
                          {step.errorText}
                        </p>
                      )}
                      <pre className="p-2.5 rounded bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto max-h-32">
                        {JSON.stringify(step.data, null, 2)}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 04B: Interactive Code Mode 2.4 Sandbox Console */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              04B. Interaktywna Konsola Code Mode 2.4 (V8 Zero-I/O · mcp.batch · mcp.budget · mcp.parallel · mcp.memo · mcp.recipe · mcp.assert)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Uruchamiaj wieloetapowe skrypty orkiestracji w izolowanym kontekście V8 z pełnym egzekwowaniem Bramki Zgód,
              redakcją sekretów i współdzielonym scratchpadem 0-tokenów (zasilanym także przez <span className="font-mono">saveAs</span> w Runnerze DAG).
            </p>
          </div>
          <button
            type="button"
            disabled={codeModeBusy}
            onClick={() => void handleRunCodeMode()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{codeModeBusy ? 'Wykonywanie w V8…' : 'Uruchom w Code Mode 2.4'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left: JS Editor & Parameters */}
          <div className="xl:col-span-6 p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CODE_MODE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setCodeModeSource(preset.code)
                    setCodeModeError(null)
                  }}
                  title={preset.description}
                  className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label
                  htmlFor="code-mode-session"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Sesja Scratchpad (sessionId)
                </label>
                <input
                  id="code-mode-session"
                  type="text"
                  value={codeModeSessionId}
                  onChange={(e) => setCodeModeSessionId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="code-mode-max-calls"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Limit wywołań (1..20)
                </label>
                <input
                  id="code-mode-max-calls"
                  type="number"
                  min={1}
                  max={20}
                  value={codeModeMaxCalls}
                  onChange={(e) => setCodeModeMaxCalls(Number(e.target.value) || 12)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="code-mode-timeout"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Timeout (ms)
                </label>
                <input
                  id="code-mode-timeout"
                  type="number"
                  min={100}
                  max={15000}
                  step={500}
                  value={codeModeTimeoutMs}
                  onChange={(e) => setCodeModeTimeoutMs(Number(e.target.value) || 8000)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="code-mode-editor"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Skrypt orkiestracji (async body — użyj <span className="font-mono">return ...</span>)
              </label>
              <textarea
                id="code-mode-editor"
                rows={10}
                spellCheck={false}
                value={codeModeSource}
                onChange={(e) => setCodeModeSource(e.target.value)}
                className="w-full px-3 py-2.5 text-xs font-mono rounded-md bg-slate-950 text-slate-100 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {codeModeError && (
              <div
                role="alert"
                className="p-3 rounded-md border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
              >
                {codeModeError}
              </div>
            )}
          </div>

          {/* Right: Code Mode 2.3 Output & Trace */}
          <div className="xl:col-span-6 flex flex-col">
            {!codeModeResult ? (
              <div className="p-6 space-y-2 text-xs text-slate-500 dark:text-slate-400">
                <p className="font-medium text-slate-800 dark:text-slate-200">
                  Piaskownica V8 Zero-I/O gotowa do wykonania
                </p>
                <p>
                  Wybierz preset (np. <span className="font-mono">Parallel + mcp.memo</span> — uruchom go dwa razy, aby
                  zobaczyć spadek wywołań z 2 do 0 dzięki sesyjnemu scratchpadowi) albo załaduj szablon z sekcji 03.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                <div className="px-5 py-3 bg-slate-50/60 dark:bg-[#0B0F17]/60 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums text-[11px]">
                  <span
                    className={
                      !codeModeResult.isError
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : 'font-semibold text-red-700 dark:text-red-400'
                    }
                  >
                    {!codeModeResult.isError ? 'CODE MODE 2.3: SUKCES' : 'CODE MODE 2.3: BŁĄD / BLOKADA'}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Sesja: {codeModeResult.sessionId}
                    {codeModeResult.payload
                      ? ` · Wywołania: ${codeModeResult.payload.callsCount} · Scratchpad: ${codeModeResult.payload.scratchpadKeys} kluczy · ${codeModeResult.payload.durationMs} ms`
                      : ''}
                  </span>
                </div>

                {codeModeResult.payload && codeModeResult.payload.calls.length > 0 && (
                  <div className="px-5 py-3 space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      Ślad wywołań narzędzi MCP ({codeModeResult.payload.calls.length})
                    </div>
                    <div className="space-y-1 font-mono text-[11px]">
                      {codeModeResult.payload.calls.map((c) => (
                        <div key={`${c.index}-${c.tool}`} className="flex items-center justify-between gap-2">
                          <span className="text-slate-800 dark:text-slate-200 truncate">
                            #{c.index} {c.tool}
                          </span>
                          <span
                            className={
                              c.isError
                                ? 'text-red-600 dark:text-red-400 shrink-0'
                                : 'text-emerald-700 dark:text-emerald-400 shrink-0'
                            }
                          >
                            {c.isError ? 'BŁĄD' : 'OK'} · {c.durationMs} ms
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {codeModeResult.payload && codeModeResult.payload.logs.length > 0 && (
                  <div className="px-5 py-3 space-y-1">
                    <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      Logi konsoli (zredagowane)
                    </div>
                    <pre className="p-2.5 rounded bg-slate-100 dark:bg-[#0B0F17] text-slate-800 dark:text-slate-200 font-mono text-[11px] overflow-x-auto max-h-28">
                      {codeModeResult.payload.logs.join('\n')}
                    </pre>
                  </div>
                )}

                <div className="p-5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      {codeModeResult.isError ? 'Komunikat błędu / polityki' : 'Zwrócony wynik JSON'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(
                          'code-mode-out',
                          codeModeResult.payload
                            ? JSON.stringify(codeModeResult.payload.result, null, 2)
                            : codeModeResult.text,
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {copiedKey === 'code-mode-out' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'code-mode-out' ? 'Skopiowano' : 'Kopiuj wynik'}</span>
                    </button>
                  </div>
                  <pre className="p-3 rounded bg-slate-950 text-slate-100 font-mono text-[11px] overflow-x-auto max-h-60 whitespace-pre-wrap break-words">
                    {codeModeResult.payload
                      ? JSON.stringify(codeModeResult.payload.result, null, 2)
                      : codeModeResult.text}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 04C: Gateway Execution History & 1-Click Replay Ledger */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <History className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                04C. Historia i Odtwarzanie Wykonań Bramy (agentenv://gateway/history)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Zredagowany dziennik ostatnich wywołań <span className="font-mono">tool_dispatch</span>, potoków DAG i{' '}
                <span className="font-mono">code_mode_exec</span> z możliwością 1-klikowego załadowania do edytora i odtworzenia.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="history-auto-param-toggle"
              className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer select-none"
            >
              <input
                id="history-auto-param-toggle"
                type="checkbox"
                checked={autoParameterizePromote}
                onChange={(e) => setAutoParameterizePromote(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600"
              />
              <span>Auto-parametryzuj {'{{inputs.*}}'}</span>
            </label>
            {(['all', 'batch', 'code_mode', 'single'] as const).map((modeKey) => (
              <button
                key={modeKey}
                type="button"
                onClick={() => {
                  setHistoryModeFilter(modeKey)
                  void loadHistory(modeKey)
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap shrink-0 ${
                  historyModeFilter === modeKey
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {modeKey === 'all'
                  ? 'Wszystkie'
                  : modeKey === 'batch'
                    ? 'Potoki DAG'
                    : modeKey === 'code_mode'
                      ? 'Code Mode'
                      : 'Pojedyncze'}
              </button>
            ))}
            <button
              type="button"
              disabled={historyLoading}
              onClick={() => {
                void loadHistory()
                void loadIdempotency()
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${historyLoading ? 'animate-spin' : ''}`} />
              <span>Odśwież</span>
            </button>
            {historyEntries.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearHistory()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Wyczyść</span>
              </button>
            )}
          </div>
        </div>

        {historyNotice && (
          <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-emerald-50/60 dark:bg-emerald-950/20 text-xs text-emerald-800 dark:text-emerald-300">
            {historyNotice}
          </div>
        )}

        {historyEntries.length === 0 ? (
          <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
            Brak zarejestrowanych wykonań bramy w bieżącej sesji serwera. Uruchom potok DAG, przepis lub skrypt w Code Mode 2.7,
            aby pojawił się tutaj wraz z opcją 1-klikowego odtworzenia, załadowania do edytora lub zapisu jako parametryzowany Przepis DAG.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-[#0B0F17]">
                  <th className="py-2 px-4">Czas / ID</th>
                  <th className="py-2 px-4">Tryb / Sesja</th>
                  <th className="py-2 px-4">Status</th>
                  <th className="py-2 px-4">Narzędzia i podsumowanie</th>
                  <th className="py-2 px-4 text-right">Wywołania / Czas</th>
                  <th className="py-2 px-4 text-right">Akcja</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {historyEntries.slice(0, 12).map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-[11px] whitespace-nowrap">
                      <div className="text-slate-800 dark:text-slate-200">{formatTimestamp(entry.ts)}</div>
                      <div className="text-slate-500 dark:text-slate-400">{entry.id}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] whitespace-nowrap">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">{entry.mode}</div>
                      <div className="text-slate-500 dark:text-slate-400 truncate max-w-[140px]">{entry.sessionId}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] whitespace-nowrap">
                      <span
                        className={
                          entry.ok
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : 'font-semibold text-red-700 dark:text-red-400'
                        }
                      >
                        {entry.ok ? 'OK' : 'BŁĄD'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-800 dark:text-slate-200 text-[11px]">{entry.summary}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[360px]">
                        {entry.tools.join(' · ') || '—'}
                        {entry.savedScratchpadKeys.length > 0
                          ? ` · saveAs: [${entry.savedScratchpadKeys.join(', ')}]`
                          : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[11px] whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {entry.callsCount} wyw. · {entry.durationMs} ms
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-3">
                        <button
                          type="button"
                          disabled={replayingHistoryId === entry.id}
                          onClick={() => void handleReplayHistoryEntry(entry)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          <span>{replayingHistoryId === entry.id ? 'Odtwarzanie…' : 'Odtwórz teraz'}</span>
                        </button>
                        {entry.replayPayload.mode !== 'code_mode' && (
                          <button
                            type="button"
                            disabled={promotingHistoryId === entry.id}
                            onClick={() => void handlePromoteHistoryEntryToRecipe(entry)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            <Save className="w-3 h-3" />
                            <span>{promotingHistoryId === entry.id ? 'Zapisywanie…' : 'Zapisz jako Przepis'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleLoadHistoryEntryIntoEditor(entry)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Załaduj do Edytora</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {replayResult && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Wynik odtworzenia {replayResult.replayedFromId} ({replayResult.mode}) ·{' '}
                <span className={replayResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                  {replayResult.ok ? 'OK' : 'BŁĄD'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setReplayResult(null)}
                className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Ukryj wynik
              </button>
            </div>
            <pre className="p-3 rounded bg-slate-950 text-slate-100 font-mono text-[11px] overflow-x-auto max-h-48 whitespace-pre-wrap break-words">
              {replayResult.payload ? JSON.stringify(replayResult.payload, null, 2) : replayResult.text}
            </pre>
          </div>
        )}

        {/* Execution History Compare A vs B Inspector (MCP 2.9) */}
        {historyEntries.length >= 2 && (
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-[#0B0F17]/50 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <GitCompare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Porównaj wykonania (A vs B · wykrywanie regresji)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="history-compare-a">
                  Wykonanie bazowe A
                </label>
                <select
                  id="history-compare-a"
                  value={compareIdA || historyEntries[1]?.id || ''}
                  onChange={(e) => setCompareIdA(e.target.value)}
                  className="px-2 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 max-w-[180px]"
                >
                  {historyEntries.slice(0, 12).map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      A: {entry.id} ({entry.mode})
                    </option>
                  ))}
                </select>
                <label className="sr-only" htmlFor="history-compare-b">
                  Wykonanie docelowe B
                </label>
                <select
                  id="history-compare-b"
                  value={compareIdB || historyEntries[0]?.id || ''}
                  onChange={(e) => setCompareIdB(e.target.value)}
                  className="px-2 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 max-w-[180px]"
                >
                  {historyEntries.slice(0, 12).map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      B: {entry.id} ({entry.mode})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={compareBusy}
                  onClick={() => void handleCompareHistory()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <GitCompare className="w-3 h-3" />
                  <span>{compareBusy ? 'Porównywanie…' : 'Porównaj A vs B'}</span>
                </button>
                {compareResult && (
                  <button
                    type="button"
                    onClick={() => setCompareResult(null)}
                    className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Ukryj
                  </button>
                )}
              </div>
            </div>

            {compareError && (
              <div role="alert" className="text-xs text-red-700 dark:text-red-300">
                {compareError}
              </div>
            )}

            {compareResult && (
              <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-2 text-[11px] font-mono tabular-nums">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700 dark:text-slate-200">
                  <span>
                    Czas: {compareResult.entryA.durationMs} ms → {compareResult.entryB.durationMs} ms (
                    <span
                      className={
                        compareResult.delta.durationMs > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }
                    >
                      {compareResult.delta.durationMs >= 0 ? '+' : ''}
                      {compareResult.delta.durationMs} ms / {compareResult.delta.durationPct >= 0 ? '+' : ''}
                      {compareResult.delta.durationPct}%
                    </span>
                    )
                  </span>
                  <span>
                    Wywołania: {compareResult.entryA.callsCount} → {compareResult.entryB.callsCount} (
                    {compareResult.delta.callsCount >= 0 ? '+' : ''}
                    {compareResult.delta.callsCount})
                  </span>
                  <span>
                    Status: {compareResult.entryA.ok ? 'OK' : 'BŁĄD'} → {compareResult.entryB.ok ? 'OK' : 'BŁĄD'}
                  </span>
                  <span>
                    Diff ładunku: +{compareResult.delta.replayDiff.addedCount} / -{compareResult.delta.replayDiff.removedCount} / ~
                    {compareResult.delta.replayDiff.modifiedCount}
                  </span>
                </div>
                {(compareResult.delta.addedTools.length > 0 || compareResult.delta.removedTools.length > 0) && (
                  <div className="text-slate-600 dark:text-slate-400">
                    {compareResult.delta.addedTools.length > 0 && (
                      <span className="text-emerald-700 dark:text-emerald-400 mr-3">
                        +Narzędzia: {compareResult.delta.addedTools.join(', ')}
                      </span>
                    )}
                    {compareResult.delta.removedTools.length > 0 && (
                      <span className="text-red-700 dark:text-red-400">
                        -Narzędzia: {compareResult.delta.removedTools.join(', ')}
                      </span>
                    )}
                  </div>
                )}
                {compareResult.delta.replayDiff.entries.length > 0 && (
                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1 max-h-36 overflow-y-auto">
                    {compareResult.delta.replayDiff.entries.slice(0, 10).map((item, idx) => (
                      <div key={`${item.path}-${idx}`} className="truncate text-slate-600 dark:text-slate-300">
                        <span
                          className={
                            item.kind === 'added'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : item.kind === 'removed'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          [{item.kind}]
                        </span>{' '}
                        {item.path}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Active Idempotency Deduplication Cache Inspector (MCP 2.7) */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B0F17]/60 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <KeyRound className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Aktywne klucze idempotencyKey ({idempotencyEntries.length})
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                agentenv://gateway/idempotency
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={idempotencyLoading}
                onClick={() => void loadIdempotency()}
                className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${idempotencyLoading ? 'animate-spin' : ''}`} />
                <span>Odśwież bufor</span>
              </button>
              {idempotencyEntries.length > 0 && (
                <button
                  type="button"
                  disabled={clearingIdempotencyKey !== null}
                  onClick={() => void handleClearIdempotency()}
                  className="inline-flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400 hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{clearingIdempotencyKey === '__ALL__' ? 'Czyszczenie…' : 'Wyczyść bufor'}</span>
                </button>
              )}
            </div>
          </div>

          {idempotencyEntries.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Brak aktywnych wpisów deduplikacji (okno TTL 15 min). Gdy agent wywoła{' '}
              <span className="font-mono">tool_dispatch</span> z parametrem{' '}
              <span className="font-mono">idempotencyKey</span>, klucz pojawi się tutaj z opcją ręcznego unieważnienia.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
              {idempotencyEntries.slice(0, 8).map((item) => (
                <div
                  key={`${item.sessionId}::${item.idempotencyKey}`}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.idempotencyKey}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      sesja: {item.sessionId} · {item.mode}
                    </span>
                    {item.executionId && (
                      <span className="text-slate-500 dark:text-slate-400">{item.executionId}</span>
                    )}
                    <span className={item.isError ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}>
                      {item.isError ? 'BŁĄD' : 'OK'} · TTL {Math.ceil(item.ttlRemainingMs / 1000)}s
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={clearingIdempotencyKey === item.idempotencyKey}
                    onClick={() => void handleClearIdempotency(item.idempotencyKey)}
                    className="text-red-600 dark:text-red-400 hover:underline disabled:opacity-50 cursor-pointer shrink-0 font-sans"
                  >
                    {clearingIdempotencyKey === item.idempotencyKey ? 'Unieważnianie…' : 'Unieważnij klucz'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Section 05: Verify & Seal SHA-256 + Live Scratchpad Inspector + 1-Click Client Configs */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* 05A: Verify & Seal SHA-256 */}
        <section className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                05. Weryfikator i Pieczęć SHA-256 (mcp_autopilot_verify_and_seal)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Sprawdza istnienie zmodyfikowanych plików, dzierżawy wieloagentowe i statyczną higienę bezpieczeństwa,
                po czym generuje audytowalną pieczęć SHA-256 i opcjonalnie utrwala wynik w Pamięci / Knowledge Vault.
              </p>
            </div>

            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="verify-seal-summary"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Podsumowanie wykonanych zmian i dowodów
                </label>
                <textarea
                  id="verify-seal-summary"
                  rows={2}
                  value={sealSummary}
                  onChange={(e) => setSealSummary(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label
                  htmlFor="verify-seal-paths"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Ścieżki plików do weryfikacji (oddzielone przecinkiem)
                </label>
                <input
                  id="verify-seal-paths"
                  type="text"
                  value={sealPathsText}
                  onChange={(e) => setSealPathsText(e.target.value)}
                  placeholder="np. server.ts, CONTEXT.md"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="verify-seal-memkey"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Klucz pamięci (opcjonalnie)
                  </label>
                  <input
                    id="verify-seal-memkey"
                    type="text"
                    value={sealMemoryKey}
                    onChange={(e) => setSealMemoryKey(e.target.value)}
                    placeholder="np. audit/mcp-wave3"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label
                    htmlFor="verify-seal-vault"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Slug Knowledge Vault (opcjonalnie)
                  </label>
                  <input
                    id="verify-seal-vault"
                    type="text"
                    value={sealVaultSlug}
                    onChange={(e) => setSealVaultSlug(e.target.value)}
                    placeholder="np. mcp-wave3-receipt"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={sealBusy}
                onClick={() => void handleVerifyAndSeal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{sealBusy ? 'Weryfikowanie…' : 'Zweryfikuj i zapieczętuj SHA-256'}</span>
              </button>
            </div>
          </div>

          {sealError && (
            <div
              role="alert"
              className="px-5 py-3 border-b border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {sealError}
            </div>
          )}

          {sealReport ? (
            <div className="p-5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                <span
                  className={
                    sealReport.verdict === 'VERIFIED_AND_SEALED'
                      ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                      : sealReport.verdict === 'VERIFIED_WITH_WARNINGS'
                        ? 'font-semibold text-amber-700 dark:text-amber-400'
                        : 'font-semibold text-red-700 dark:text-red-400'
                  }
                >
                  {sealReport.verdict}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {sealReport.durationMs} ms · Skan: {sealReport.securityCheck.scanned ? 'TAK' : 'NIE'} · H:
                  {sealReport.securityCheck.highCount} M:{sealReport.securityCheck.mediumCount} L:
                  {sealReport.securityCheck.lowCount}
                </span>
              </div>
              <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 font-mono text-[11px] break-all">
                SHA-256: {sealReport.receiptSha256}
              </div>
              {(sealReport.sealedArtifacts.memoryKey || sealReport.sealedArtifacts.vaultSlug) && (
                <div className="p-2.5 rounded bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 font-mono text-[11px] space-y-0.5 text-emerald-800 dark:text-emerald-300">
                  {sealReport.sealedArtifacts.memoryKey && (
                    <div>Zapisano pamięć: {sealReport.sealedArtifacts.memoryKey}</div>
                  )}
                  {sealReport.sealedArtifacts.vaultSlug && (
                    <div className="break-all">
                      Knowledge Vault: {sealReport.sealedArtifacts.vaultSlug} (v
                      {sealReport.sealedArtifacts.vaultVersion ?? 1})
                      {sealReport.sealedArtifacts.vaultContentSha256
                        ? ` · ${sealReport.sealedArtifacts.vaultContentSha256.slice(0, 16)}…`
                        : ''}
                    </div>
                  )}
                </div>
              )}
              {sealReport.fileChecks.length > 0 && (
                <div className="space-y-1 font-mono text-[11px]">
                  {sealReport.fileChecks.map((fc) => (
                    <div key={fc.path} className="flex items-center justify-between gap-2">
                      <span className="truncate text-slate-700 dark:text-slate-300">{fc.path}</span>
                      <span
                        className={
                          fc.exists && fc.leaseAllowed
                            ? 'text-emerald-700 dark:text-emerald-400 shrink-0'
                            : 'text-red-700 dark:text-red-400 shrink-0'
                        }
                      >
                        {fc.exists ? `${fc.bytes} B` : 'BRAK PLIKU'} ·{' '}
                        {fc.leaseAllowed ? 'dzierżawa OK' : fc.leaseReason ?? 'konflikt'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {sealReport.securityCheck.topFindings.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800 font-mono text-[11px]">
                  <div className="font-semibold text-amber-700 dark:text-amber-400">
                    Ustalenia statycznej kontroli bezpieczeństwa:
                  </div>
                  {sealReport.securityCheck.topFindings.slice(0, 5).map((finding, idx) => (
                    <div
                      key={`${finding.file}-${finding.line}-${idx}`}
                      className="text-slate-700 dark:text-slate-300 truncate"
                    >
                      [{finding.severity.toUpperCase()}] {finding.rule} — {finding.file}:{finding.line}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Brak wygenerowanej pieczęci w tej sesji. Uruchom weryfikację, aby uzyskać skrót SHA-256 i raport plików.
            </div>
          )}
        </section>

        {/* 05B & 05C: Scratchpad Inspector + 1-Click Client Config Generator */}
        <section className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
          {/* 1-Click AI Client Config Generator */}
          <div className="p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  06. Szybkie Podłączenie Klientów AI (?profile=gateway — 3 narzędzia, -98.6% tokenów)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Gotowa konfiguracja dla Cursor, Claude Code, VS Code, Windsurf i Codex CLI z zasobami{' '}
                  <span className="font-mono">agentenv://autopilot/recipes</span>,{' '}
                  <span className="font-mono">agentenv://autopilot/readiness</span> i promptem{' '}
                  <span className="font-mono">autopilot_mission</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(`client-${clientTarget}`, clientSnippet)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedKey === `client-${clientTarget}` ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedKey === `client-${clientTarget}` ? 'Skopiowano' : `Kopiuj (${activeClientMeta.fileHint})`}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {CLIENT_TARGETS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setClientTarget(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    clientTarget === item.id
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <pre className="p-3.5 rounded-md bg-slate-950 text-slate-100 font-mono text-[11px] overflow-x-auto">
              {clientSnippet}
            </pre>

            {wellKnownUrl && (
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <span className="truncate">Discovery: {wellKnownUrl}</span>
                <span>
                  Zasoby: agentenv://gateway/telemetry · agentenv://gateway/affinity · agentenv://autopilot/recipes · Prompty: verify_and_close_mission, optimize_dag_pipeline
                </span>
              </div>
            )}
          </div>

          {/* Code Mode 0-Token Session Scratchpad Inspector */}
          <div className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-slate-500" />
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Inspektor Scratchpada Code Mode (0 tokenów LLM · mcp.memo / mcp.schema)
                  </h4>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Sesje: {scratchpad?.stats.activeSessions ?? 0} · Klucze:{' '}
                    {scratchpad?.stats.totalStoredKeys ?? 0} · Zajętość:{' '}
                    {scratchpad?.stats.totalStoredBytes ?? 0} B (wartości zredagowane)
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={scratchpadLoading}
                onClick={() => void loadScratchpad()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scratchpadLoading ? 'animate-spin' : ''}`} />
                <span>Odśwież</span>
              </button>
            </div>

            {scratchpadNotice && (
              <div className="p-3 rounded-md bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
                {scratchpadNotice}
              </div>
            )}

            {scratchpadError && (
              <div
                role="alert"
                className="p-3 rounded-md bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
              >
                {scratchpadError}
              </div>
            )}

            {!scratchpad || scratchpad.sessions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Brak aktywnych sesji scratchpada. Gdy agent zapisze dane pośrednie przez{' '}
                <span className="font-mono">mcp.scratchpad.set(key, val)</span> lub{' '}
                <span className="font-mono">mcp.memo(key, fn)</span> w{' '}
                <span className="font-mono">code_mode_exec</span>, pojawią się tutaj wraz z bezpiecznym podglądem i promocją do Pamięci.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                {scratchpad.sessions.slice(0, 6).map((sess) => (
                  <div key={sess.sessionId} className="p-3 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sess.sessionId}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          {sess.keyCount} kluczy · {sess.totalBytes} B · {formatTimestamp(sess.updatedAt)}
                        </span>
                        <button
                          type="button"
                          disabled={snapshotBusySession === sess.sessionId}
                          onClick={() => void handleCreateScratchpadSnapshot(sess.sessionId)}
                          className="inline-flex items-center gap-1 font-sans text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Save className="w-3 h-3" />
                          <span>{snapshotBusySession === sess.sessionId ? 'Zapisywanie…' : 'Zapisz snapshot'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={clearingSession === sess.sessionId}
                          onClick={() => void handleClearScratchpadSession(sess.sessionId)}
                          className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Wyczyść</span>
                        </button>
                      </div>
                    </div>
                    {sess.snapshots && sess.snapshots.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        <span className="font-sans font-medium text-slate-600 dark:text-slate-300">Snapshoty:</span>
                        {sess.snapshots.slice(0, 4).map((snap) => {
                          const diffToken = `${sess.sessionId}::${snap.name}`
                          return (
                            <span key={snap.name} className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={snapshotBusySession === sess.sessionId}
                                onClick={() => void handleRestoreScratchpadSnapshot(sess.sessionId, snap.name)}
                                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                title={`Przywróć snapshot ${snap.name} (${snap.keyCount} kluczy · ${snap.totalBytes} B)`}
                              >
                                <span>Przywróć {snap.name} ({snap.keyCount})</span>
                              </button>
                              <button
                                type="button"
                                disabled={snapshotDiffBusyKey === diffToken}
                                onClick={() => void handleDiffScratchpadSnapshot(sess.sessionId, snap.name)}
                                className="inline-flex items-center gap-0.5 font-sans text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                title={`Porównaj snapshot ${snap.name} z bieżącym stanem scratchpada`}
                              >
                                <span>{snapshotDiffBusyKey === diffToken ? '…' : 'Diff'}</span>
                              </button>
                            </span>
                          )
                        })}
                      </div>
                    )}
                    {snapshotDiffResult && snapshotDiffResult.sessionId === sess.sessionId && (
                      <div className="mt-1.5 p-2.5 rounded border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/20 text-[11px] font-mono tabular-nums space-y-1">
                        <div className="flex items-center justify-between gap-2 text-slate-800 dark:text-slate-200">
                          <span>
                            Diff snapshotu {snapshotDiffResult.name}: +{snapshotDiffResult.diff.addedCount} / -
                            {snapshotDiffResult.diff.removedCount} / ~{snapshotDiffResult.diff.modifiedCount}{' '}
                            {snapshotDiffResult.diff.changed ? '(zmiany wykryte)' : '(brak zmian)'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSnapshotDiffResult(null)}
                            className="font-sans text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            Zamknij
                          </button>
                        </div>
                        {snapshotDiffResult.diff.entries.length > 0 && (
                          <div className="space-y-0.5 max-h-28 overflow-y-auto text-slate-600 dark:text-slate-300">
                            {snapshotDiffResult.diff.entries.slice(0, 8).map((ch, idx) => (
                              <div key={`${ch.path}-${idx}`} className="truncate">
                                [{ch.kind}] {ch.path}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="space-y-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {sess.keys.slice(0, 4).map((entry) => {
                        const promoteToken = `${sess.sessionId}::${entry.key}`
                        return (
                          <div key={entry.key} className="flex items-center justify-between gap-2">
                            <div className="truncate min-w-0">
                              <span className="text-slate-800 dark:text-slate-200">{entry.key}</span> ({entry.bytes} B):{' '}
                              {entry.valuePreview}
                            </div>
                            <button
                              type="button"
                              disabled={promotingKey === promoteToken}
                              onClick={() => void handlePromoteScratchpadEntry(sess.sessionId, entry.key)}
                              className="inline-flex items-center gap-1 text-[11px] font-sans font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Database className="w-3 h-3" />
                              <span>{promotingKey === promoteToken ? 'Zapisywanie…' : 'Promuj do Pamięci'}</span>
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

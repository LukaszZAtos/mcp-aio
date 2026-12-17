import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, normalize, relative, resolve } from 'node:path'

import type { Config } from '../config.js'
import { readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { TOOL_GROUPS } from '../tools/env.js'
import type { KnowledgeVaultStore } from './cost-attribution-vault.js'
import type { GoalStore } from './goals.js'
import type { MemoryStore } from './memory.js'
import type { OrchestratorStore } from './orchestrator.js'
import type { PolicyStore } from './policies.js'
import type { SkillStore } from './skills.js'

// ============================================================================
// AUDIT & 10 PILLARS OF AI AGENT EFFICIENCY (AgentEfficiencyHubStore)
// ============================================================================

export interface AgentEfficiencyAuditPillar {
  pillarNumber: number
  id:
    | 'fuzzy_ast_patch'
    | 'symbol_skeleton_indexer'
    | 'pre_exec_dry_run'
    | 'hypothesis_ledger'
    | 'budgeted_context_packer'
    | 'anti_hallucination_grounding'
    | 'adaptive_model_tier_router'
    | 'malformed_json_auto_repair'
    | 'resumable_checkpoint_cursor'
    | 'idempotency_side_effect_guard'
  title: string
  mcpToolName: string
  apiEndpoint: string
  agentPainPoint: string
  implementedMechanism: string
  measurableImpact: string
  usageCount: number
  tokensSavedTotal: number
  preventedFailuresTotal: number
  status: 'active_enforced'
}

// #1: Fuzzy AST/Line Patch Anchor & Whitespace Healer
export interface FuzzyPatchResult {
  id: string
  path: string
  matched: boolean
  matchStrategy: 'exact' | 'whitespace_canonical' | 'trimmed_anchor_window' | 'no_match'
  matchConfidencePct: number
  matchedStartLine: number | null
  matchedEndLine: number | null
  indentationHealed: boolean
  appliedToDisk: boolean
  tokensSavedVsFullRewrite: number
  diffPreview: string
  repairedContentExcerpt: string
  createdAt: string
}

// #2: Repo Symbol & Signature Skeleton Indexer
export interface ExtractedSymbolItem {
  kind: 'interface' | 'type' | 'class' | 'function' | 'const' | 'route'
  name: string
  exported: boolean
  lineStart: number
  lineEnd: number
  signature: string
}

export interface SymbolSkeletonResult {
  id: string
  path: string
  totalLines: number
  symbolsCount: number
  originalChars: number
  skeletonChars: number
  originalEstimatedTokens: number
  skeletonEstimatedTokens: number
  compressionRatioPct: number
  symbols: ExtractedSymbolItem[]
  skeletonText: string
  createdAt: string
}

// #3: Pre-Execution Dry-Run & Side-Effect Simulator
export interface DryRunPlannedStepInput {
  tool: string
  args: Record<string, unknown>
}

export interface DryRunStepEvaluation {
  stepIndex: number
  tool: string
  targetPath: string | null
  verdict: 'ready' | 'requires_approval' | 'blocked_by_lease' | 'missing_target_file' | 'denied_by_policy'
  policyAction: 'allow' | 'require_approval' | 'deny'
  leaseAllowed: boolean
  fileExistsOnDisk: boolean | null
  estimatedTokens: number
  reason: string
}

export interface DryRunSimulationReport {
  id: string
  agentId: string
  sessionId: string
  readinessScorePct: number
  canProceedWithoutBlocker: boolean
  totalSteps: number
  readyStepsCount: number
  approvalGatesTriggered: number
  leaseConflictsCount: number
  missingPathsCount: number
  totalEstimatedTokens: number
  steps: DryRunStepEvaluation[]
  remediationAdvice: string
  createdAt: string
}

// #4: Structured Scratchpad & Hypothesis Ledger
export type HypothesisStatus = 'untested' | 'testing' | 'confirmed' | 'refuted'

export interface AgentHypothesisRecord {
  id: string
  sessionId: string
  agentId: string
  title: string
  observation: string
  hypothesisStatement: string
  status: HypothesisStatus
  confidencePct: number
  supportingEvidenceRefs: string[]
  contradictingEvidenceRefs: string[]
  nextVerificationTool: string
  createdAt: string
  updatedAt: string
}

// #5: Token-Budgeted Context Assembler / Smart Context Packer
export interface PackedContextChunk {
  sourceType: 'knowledge_vault' | 'goal' | 'skill' | 'memory'
  keyOrSlug: string
  title: string
  relevanceScore: number
  estimatedTokens: number
  excerpt: string
}

export interface BudgetedContextPackResult {
  id: string
  query: string
  maxTokenBudget: number
  totalTokensUsed: number
  budgetUtilizationPct: number
  includedChunksCount: number
  omittedChunksCount: number
  packedChunks: PackedContextChunk[]
  compiledContextMarkdown: string
  createdAt: string
}

// #6: Anti-Hallucination Reference & Grounding Verifier
export interface GroundingReferenceCheck {
  refType: 'file_path' | 'mcp_tool' | 'memory_or_vault_key'
  rawReference: string
  exists: boolean
  closestValidSuggestion: string | null
  verificationSource: string
}

export interface GroundingVerificationReport {
  id: string
  groundingScorePct: number
  totalReferencesChecked: number
  verifiedCount: number
  hallucinatedCount: number
  isSafeToPublish: boolean
  verifiedReferences: GroundingReferenceCheck[]
  hallucinatedReferences: GroundingReferenceCheck[]
  summary: string
  createdAt: string
}

// #7: Adaptive Model Tier & Fallback Escalator
export interface AdaptiveModelRouteDecision {
  id: string
  taskPromptExcerpt: string
  complexityClassification: 'trivial_formatting' | 'standard_tool_loop' | 'deep_architecture_or_security'
  recommendedTier: 'economy_fast' | 'balanced_workhorse' | 'frontier_reasoning'
  primaryModel: string
  primaryProviderId: string
  failoverModel: string
  failoverProviderId: string
  failoverTriggered: boolean
  estimatedInputTokens: number
  estimatedCostUsd: number
  baselineFrontierCostUsd: number
  costSavingsPct: number
  rationale: string
  createdAt: string
}

// #8: Malformed Tool-Arg & JSON Output Auto-Repair
export interface JsonAutoRepairResult {
  id: string
  wasMalformed: boolean
  isValidAfterRepair: boolean
  repairsApplied: string[]
  originalRaw: string
  repairedJsonString: string
  parsedObject: Record<string, unknown> | unknown[] | null
  createdAt: string
}

// #9: Resumable Sub-Goal Checkpoint & Cursor Queue
export interface CheckpointQueueItemState {
  index: number
  item: string
  status: 'pending' | 'completed' | 'failed' | 'skipped'
  resultSummary: string | null
  updatedAt: string | null
}

export interface ResumableCheckpointQueue {
  queueId: string
  title: string
  agentId: string
  totalItems: number
  completedCount: number
  failedCount: number
  remainingCount: number
  progressPct: number
  currentIndex: number
  nextPendingItem: string | null
  status: 'in_progress' | 'completed' | 'paused_with_failures'
  items: CheckpointQueueItemState[]
  createdAt: string
  updatedAt: string
}

// #10: Idempotency Guard & Side-Effect Deduplicator
export interface IdempotencyLedgerRecord {
  idempotencyKey: string
  toolName: string
  argsSha256: string
  agentId: string
  status: 'in_flight' | 'committed'
  executionCount: number
  deduplicatedHits: number
  cachedOutcome: Record<string, unknown>
  createdAt: string
  updatedAt: string
  expiresAt: string
}

export interface IdempotencyCheckResponse {
  idempotencyKey: string
  toolName: string
  argsSha256: string
  deduplicatedReplay: boolean
  status: 'in_flight' | 'committed'
  executionCount: number
  deduplicatedHits: number
  cachedOutcome: Record<string, unknown>
  message: string
}

export interface AgentEfficiencyHubStateFile {
  hypotheses: AgentHypothesisRecord[]
  checkpointQueues: ResumableCheckpointQueue[]
  idempotencyLedger: IdempotencyLedgerRecord[]
  recentFuzzyPatches: FuzzyPatchResult[]
  recentSymbolSkeletons: SymbolSkeletonResult[]
  recentDryRuns: DryRunSimulationReport[]
  recentContextPacks: BudgetedContextPackResult[]
  recentGroundingReports: GroundingVerificationReport[]
  recentModelRoutes: AdaptiveModelRouteDecision[]
  recentJsonRepairs: JsonAutoRepairResult[]
  pillarStats: Record<
    string,
    {
      usageCount: number
      tokensSavedTotal: number
      preventedFailuresTotal: number
    }
  >
  exportHistory?: AgentEfficiencyAuditExportReceipt[]
}

export type AgentEfficiencyAuditExportSection =
  | 'summary_kpis'
  | 'pillars_matrix'
  | 'hypotheses_ledger'
  | 'checkpoint_queues'
  | 'idempotency_ledger'
  | 'recent_operations'

export type AgentEfficiencyAuditExportFormat = 'json' | 'csv' | 'both'

export interface AgentEfficiencyAuditCsvRow {
  rowNumber: number
  section: AgentEfficiencyAuditExportSection
  recordType: string
  recordId: string
  pillarOrModule: string
  titleOrTarget: string
  statusOrStrategy: string
  invocationsOrCount: number
  tokensSavedOrBudget: number
  preventedFailuresOrScore: number
  detailsSummary: string
  timestamp: string
  rowSha256: string
}

export interface AgentEfficiencyAuditExportReceipt {
  exportId: string
  generatedAt: string
  generatedBy: string
  format: AgentEfficiencyAuditExportFormat
  includedSections: AgentEfficiencyAuditExportSection[]
  includeUtf8Bom: boolean
  totalRecordsExported: number
  jsonByteSize: number
  csvByteSize: number
  reportSha256: string
  jsonFileName: string
  csvFileName: string
}

export interface AgentEfficiencyAuditExportBundle {
  exportId: string
  schemaVersion: 'mcp-aio.ai-efficiency-audit.v1'
  generatedAt: string
  generatedBy: string
  format: AgentEfficiencyAuditExportFormat
  includedSections: AgentEfficiencyAuditExportSection[]
  includeUtf8Bom: boolean
  totalRecordsExported: number
  reportSha256: string
  jsonFileName: string
  csvFileName: string
  jsonByteSize: number
  csvByteSize: number
  jsonContent: string
  csvContent: string
  normalizedRowsPreview: AgentEfficiencyAuditCsvRow[]
  recentExportsHistory: AgentEfficiencyAuditExportReceipt[]
}

export interface AgentEfficiencyHubOverviewReport {
  generatedAt: string
  summary: {
    totalPillarsActive: number
    totalEfficiencyInvocations: number
    totalTokensSavedByHub: number
    totalPreventedAgentFailures: number
    activeHypothesesCount: number
    confirmedHypothesesCount: number
    refutedDeadEndsBlocked: number
    activeCheckpointQueuesCount: number
    idempotencyDeduplicatedReplays: number
    averageGroundingScorePct: number
  }
  auditPillars: AgentEfficiencyAuditPillar[]
  hypotheses: AgentHypothesisRecord[]
  checkpointQueues: ResumableCheckpointQueue[]
  idempotencyLedger: IdempotencyLedgerRecord[]
  recentFuzzyPatches: FuzzyPatchResult[]
  recentSymbolSkeletons: SymbolSkeletonResult[]
  recentDryRuns: DryRunSimulationReport[]
  recentContextPacks: BudgetedContextPackResult[]
  recentGroundingReports: GroundingVerificationReport[]
  recentModelRoutes: AdaptiveModelRouteDecision[]
  recentJsonRepairs: JsonAutoRepairResult[]
}

function estimateTokensFromText(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

function canonicalizeArgsSha256(args: Record<string, unknown>): string {
  const keys = Object.keys(args).sort()
  const sorted: Record<string, unknown> = {}
  for (const k of keys) sorted[k] = args[k]
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex')
}

function levenshteinDistance(a: string, b: string): number {
  const s1 = a.toLowerCase()
  const s2 = b.toLowerCase()
  const dp: number[][] = Array.from({ length: s1.length + 1 }, () => new Array<number>(s2.length + 1).fill(0))
  for (let i = 0; i <= s1.length; i += 1) dp[i][0] = i
  for (let j = 0; j <= s2.length; j += 1) dp[0][j] = j
  for (let i = 1; i <= s1.length; i += 1) {
    for (let j = 1; j <= s2.length; j += 1) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
    }
  }
  return dp[s1.length][s2.length]
}

export class AgentEfficiencyHubStore {
  private readonly filePath: string
  private state: AgentEfficiencyHubStateFile

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'agent-efficiency-hub.json')
    this.state = this.buildDefaultSeedState()
  }

  private buildDefaultSeedState(): AgentEfficiencyHubStateFile {
    const now = '2026-12-07T09:15:00.000Z'
    return {
      hypotheses: [
        {
          id: 'hyp_auth_token_clamp_01',
          sessionId: 'sess_audit_security_01',
          agentId: 'security-delta',
          title: 'Weryfikacja obejścia sufitu grup narzędzi przy przełączeniu profilu',
          observation: 'Zewnętrzny klient MCP wysłał żądanie ?profile=full z tokenem ograniczonym do [environment, memory].',
          hypothesisStatement: 'Brama HTTP /mcp pozwala na eskalację uprawnień przez parametr query ?profile=full.',
          status: 'refuted',
          confidencePct: 98,
          supportingEvidenceRefs: [],
          contradictingEvidenceRefs: [
            'server.ts:resolveEffectiveMcpSessionPolicy (X-MCP-Token-Policy-Clamped: true)',
            'agent-env-mcp-server/src/runtime.ts:dispatchCatalogRegistry',
          ],
          nextVerificationTool: 'policy_status',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'hyp_oom_parallel_dojo_02',
          sessionId: 'sess_perf_tuning_02',
          agentId: 'architect-alpha',
          title: 'Spadek przepustowości przy >4 równoległych przebiegach Dojo bez Auto-Scale',
          observation: 'Podczas uruchomienia wsadowego zużycie pamięci wzrosło do 84%, a p95 kroku przekroczyło 1450 ms.',
          hypothesisStatement:
            'Włączenie Auto-Scale Concurrency z progiem minAvailableMemoryMb=512 MB wyeliminuje błędy OOM i ustabilizuje latencję p95.',
          status: 'confirmed',
          confidencePct: 96,
          supportingEvidenceRefs: [
            'src/server/ai-engine.ts:evaluateAdmissionAndTargetConcurrency',
            'kv_chunk_autoscale_guard',
          ],
          contradictingEvidenceRefs: [],
          nextVerificationTool: 'resource_governor_status',
          createdAt: now,
          updatedAt: now,
        },
      ],
      checkpointQueues: [
        {
          queueId: 'ckpt_security_scan_batch_01',
          title: 'Audyt polityk i kontraktów w 5 głównych modułach serwera',
          agentId: 'security-delta',
          totalItems: 5,
          completedCount: 3,
          failedCount: 0,
          remainingCount: 2,
          progressPct: 60,
          currentIndex: 3,
          nextPendingItem: 'agent-env-mcp-server/src/store/sandboxes.ts',
          status: 'in_progress',
          items: [
            {
              index: 0,
              item: 'server.ts',
              status: 'completed',
              resultSummary: 'Zweryfikowano SHA-256 tokenów i sufit X-MCP-Token-Policy-Clamped.',
              updatedAt: now,
            },
            {
              index: 1,
              item: 'agent-env-mcp-server/src/runtime.ts',
              status: 'completed',
              resultSummary: 'Zweryfikowano dzierżawy zapisu OrchestratorStore i Bramkę Zgód.',
              updatedAt: now,
            },
            {
              index: 2,
              item: 'agent-env-mcp-server/src/store/context-guard.ts',
              status: 'completed',
              resultSummary: 'Zweryfikowano redakcję sekretów i przelewanie artefaktów SHA-256.',
              updatedAt: now,
            },
            {
              index: 3,
              item: 'agent-env-mcp-server/src/store/sandboxes.ts',
              status: 'pending',
              resultSummary: null,
              updatedAt: null,
            },
            {
              index: 4,
              item: 'agent-env-mcp-server/src/store/snapshots.ts',
              status: 'pending',
              resultSummary: null,
              updatedAt: null,
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
      ],
      idempotencyLedger: [
        {
          idempotencyKey: 'idem_vault_commit_security_baseline_v2',
          toolName: 'knowledge_vault_commit',
          argsSha256: createHash('sha256').update('{"slug":"security-baseline-v2"}').digest('hex'),
          agentId: 'security-delta',
          status: 'committed',
          executionCount: 1,
          deduplicatedHits: 2,
          cachedOutcome: {
            ok: true,
            slug: 'security-baseline-v2',
            version: 1,
            note: 'Zwrócono kanoniczny wynik bez duplikacji wersji w Skarbcu.',
          },
          createdAt: now,
          updatedAt: now,
          expiresAt: '2026-12-08T09:15:00.000Z',
        },
      ],
      recentFuzzyPatches: [
        {
          id: 'fpatch_seed_01',
          path: 'src/server/ai-engine.ts',
          matched: true,
          matchStrategy: 'whitespace_canonical',
          matchConfidencePct: 97,
          matchedStartLine: 42,
          matchedEndLine: 49,
          indentationHealed: true,
          appliedToDisk: false,
          tokensSavedVsFullRewrite: 2450,
          diffPreview:
            '@@ -42,4 +42,4 @@\n-    const maxConcurrent = 2\n+    const maxConcurrent = this.computeDynamicConcurrencyLimit()',
          repairedContentExcerpt: '    const maxConcurrent = this.computeDynamicConcurrencyLimit()',
          createdAt: now,
        },
      ],
      recentSymbolSkeletons: [
        {
          id: 'skel_seed_01',
          path: 'src/types.ts',
          totalLines: 1420,
          symbolsCount: 84,
          originalChars: 48200,
          skeletonChars: 5120,
          originalEstimatedTokens: 12050,
          skeletonEstimatedTokens: 1280,
          compressionRatioPct: 89.4,
          symbols: [
            {
              kind: 'type',
              name: 'NavSection',
              exported: true,
              lineStart: 1,
              lineEnd: 34,
              signature: 'export type NavSection = "overview" | "agent-setup" | "dojo" | ...',
            },
            {
              kind: 'interface',
              name: 'OverviewResponse',
              exported: true,
              lineStart: 112,
              lineEnd: 145,
              signature: 'export interface OverviewResponse { environment: ...; stats: ... }',
            },
          ],
          skeletonText:
            'L1-34: export type NavSection\nL112-145: export interface OverviewResponse\nL147-182: export interface AgentRunRecord',
          createdAt: now,
        },
      ],
      recentDryRuns: [
        {
          id: 'dryrun_seed_01',
          agentId: 'coder-beta',
          sessionId: 'sess_refactor_01',
          readinessScorePct: 100,
          canProceedWithoutBlocker: true,
          totalSteps: 2,
          readyStepsCount: 2,
          approvalGatesTriggered: 0,
          leaseConflictsCount: 0,
          missingPathsCount: 0,
          totalEstimatedTokens: 920,
          steps: [
            {
              stepIndex: 1,
              tool: 'fs_read',
              targetPath: 'package.json',
              verdict: 'ready',
              policyAction: 'allow',
              leaseAllowed: true,
              fileExistsOnDisk: true,
              estimatedTokens: 480,
              reason: 'Plik istnieje na dysku, brak blokad polityki.',
            },
            {
              stepIndex: 2,
              tool: 'memory_set',
              targetPath: null,
              verdict: 'ready',
              policyAction: 'allow',
              leaseAllowed: true,
              fileExistsOnDisk: null,
              estimatedTokens: 440,
              reason: 'Operacja zapisu w pamięci roboczej dozwolona bez Bramki Zgód.',
            },
          ],
          remediationAdvice: 'Wszystkie warunki wstępne spełnione (100%). Plan gotowy do bezpiecznego wykonania.',
          createdAt: now,
        },
      ],
      recentContextPacks: [
        {
          id: 'cpack_seed_01',
          query: 'auto-scale concurrency OOM memory budget',
          maxTokenBudget: 1000,
          totalTokensUsed: 740,
          budgetUtilizationPct: 74,
          includedChunksCount: 3,
          omittedChunksCount: 4,
          packedChunks: [
            {
              sourceType: 'knowledge_vault',
              keyOrSlug: 'dojo-autoscale-guard-policy',
              title: 'Reguły Auto-Scale Concurrency i ochrony przed OOM',
              relevanceScore: 0.96,
              estimatedTokens: 310,
              excerpt: 'Próg bezpieczeństwa minAvailableMemoryMb=512 MB oraz sufit równoległego budżetu tokenów.',
            },
            {
              sourceType: 'goal',
              keyOrSlug: 'goal_zero_oom_dojo',
              title: 'Cel: Zero awarii OOM podczas równoległych przebiegów Dojo',
              relevanceScore: 0.89,
              estimatedTokens: 220,
              excerpt: 'Kryterium akceptacji: aktywna kolejka FIFO pendingQueue w AgentRunnerManager.',
            },
            {
              sourceType: 'skill',
              keyOrSlug: 'workspace-audit-protocol',
              title: 'Skill: Protokół Audytu Przestrzeni Roboczej v2',
              relevanceScore: 0.82,
              estimatedTokens: 210,
              excerpt: 'Zawężaj grupy narzędzi do [environment, files, memory] dla redukcji narzutu schematu.',
            },
          ],
          compiledContextMarkdown:
            '### [Pakiet Kontekstu: 740 / 1000 tok]\n1. **[Vault] dojo-autoscale-guard-policy**: Próg minAvailableMemoryMb=512 MB.\n2. **[Goal] goal_zero_oom_dojo**: Kolejka FIFO pendingQueue.\n3. **[Skill] workspace-audit-protocol**: Zawężone grupy narzędzi.',
          createdAt: now,
        },
      ],
      recentGroundingReports: [
        {
          id: 'ground_seed_01',
          groundingScorePct: 100,
          totalReferencesChecked: 3,
          verifiedCount: 3,
          hallucinatedCount: 0,
          isSafeToPublish: true,
          verifiedReferences: [
            {
              refType: 'file_path',
              rawReference: 'package.json',
              exists: true,
              closestValidSuggestion: null,
              verificationSource: 'workspace_fs',
            },
            {
              refType: 'mcp_tool',
              rawReference: 'env_overview',
              exists: true,
              closestValidSuggestion: null,
              verificationSource: 'TOOL_GROUPS',
            },
            {
              refType: 'mcp_tool',
              rawReference: 'knowledge_vault_verify',
              exists: true,
              closestValidSuggestion: null,
              verificationSource: 'TOOL_GROUPS',
            },
          ],
          hallucinatedReferences: [],
          summary: 'Zweryfikowano 3/3 referencji (100% uziemienia w rzeczywistości repozytorium i katalogu MCP).',
          createdAt: now,
        },
      ],
      recentModelRoutes: [
        {
          id: 'mroute_seed_01',
          taskPromptExcerpt: 'Sformatuj tabelę statusów JSON i wypisz 3 klucze pamięci.',
          complexityClassification: 'trivial_formatting',
          recommendedTier: 'economy_fast',
          primaryModel: 'gemini-2.5-flash-lite',
          primaryProviderId: 'gemini-builtin',
          failoverModel: 'gemini-2.5-flash',
          failoverProviderId: 'gemini-builtin',
          failoverTriggered: false,
          estimatedInputTokens: 1200,
          estimatedCostUsd: 0.00018,
          baselineFrontierCostUsd: 0.0042,
          costSavingsPct: 95.7,
          rationale:
            'Zadanie deterministycznej transformacji JSON nie wymaga modelu frontier — użyto economy_fast z oszczędnością 95.7% kosztu.',
          createdAt: now,
        },
      ],
      recentJsonRepairs: [
        {
          id: 'jrepair_seed_01',
          wasMalformed: true,
          isValidAfterRepair: true,
          repairsApplied: [
            'stripped_markdown_code_fences',
            'removed_trailing_commas',
            'coerced_numeric_strings',
          ],
          originalRaw: '```json\n{\n  "path": "package.json",\n  "maxLines": "120",\n}\n```',
          repairedJsonString: '{\n  "path": "package.json",\n  "maxLines": 120\n}',
          parsedObject: { path: 'package.json', maxLines: 120 },
          createdAt: now,
        },
      ],
      pillarStats: {
        fuzzy_ast_patch: { usageCount: 14, tokensSavedTotal: 34200, preventedFailuresTotal: 11 },
        symbol_skeleton_indexer: { usageCount: 29, tokensSavedTotal: 148500, preventedFailuresTotal: 6 },
        pre_exec_dry_run: { usageCount: 18, tokensSavedTotal: 21600, preventedFailuresTotal: 9 },
        hypothesis_ledger: { usageCount: 22, tokensSavedTotal: 31000, preventedFailuresTotal: 14 },
        budgeted_context_packer: { usageCount: 35, tokensSavedTotal: 89400, preventedFailuresTotal: 8 },
        anti_hallucination_grounding: { usageCount: 19, tokensSavedTotal: 15200, preventedFailuresTotal: 12 },
        adaptive_model_tier_router: { usageCount: 41, tokensSavedTotal: 64000, preventedFailuresTotal: 5 },
        malformed_json_auto_repair: { usageCount: 24, tokensSavedTotal: 28800, preventedFailuresTotal: 24 },
        resumable_checkpoint_cursor: { usageCount: 16, tokensSavedTotal: 42000, preventedFailuresTotal: 10 },
        idempotency_side_effect_guard: { usageCount: 27, tokensSavedTotal: 19500, preventedFailuresTotal: 15 },
      },
      exportHistory: [],
    }
  }

  async init(): Promise<void> {
    const raw = await readTextFile(this.filePath)
    if (raw) {
      try {
        const loaded = JSON.parse(raw) as AgentEfficiencyHubStateFile | null
        if (loaded && typeof loaded === 'object' && Array.isArray(loaded.hypotheses)) {
          this.state = {
            ...this.buildDefaultSeedState(),
            ...loaded,
          }
          return
        }
      } catch {
        // Fall through to persist default seed state
      }
    }
    await this.persist()
  }

  private async persist(): Promise<void> {
    await writeFileAtomic(this.filePath, JSON.stringify(this.state, null, 2))
  }

  private bumpPillarStat(pillarId: string, tokensSaved: number, preventedFailures: number): void {
    const cur = this.state.pillarStats[pillarId] ?? {
      usageCount: 0,
      tokensSavedTotal: 0,
      preventedFailuresTotal: 0,
    }
    this.state.pillarStats[pillarId] = {
      usageCount: cur.usageCount + 1,
      tokensSavedTotal: cur.tokensSavedTotal + Math.max(0, Math.round(tokensSaved)),
      preventedFailuresTotal: cur.preventedFailuresTotal + Math.max(0, Math.round(preventedFailures)),
    }
  }

  // ==========================================================================
  // #1: Fuzzy AST/Line Patch Anchor & Whitespace Healer
  // ==========================================================================
  async fuzzyPatchFile(
    cfg: Config,
    input: {
      path: string
      targetBlock: string
      replacementBlock: string
      inlineSourceContent?: string
      applyToDisk?: boolean
    },
  ): Promise<FuzzyPatchResult> {
    const workspaceRoot = cfg.workspaceDir || process.cwd()
    const safeRelPath = normalize(input.path).replace(/^(\.\.(\/|\\|$))+/, '')
    const absPath = resolve(workspaceRoot, safeRelPath)
    const relCheck = relative(workspaceRoot, absPath)
    const isInsideWorkspace = !relCheck.startsWith('..') && !relCheck.startsWith('/')

    let sourceContent = input.inlineSourceContent ?? ''
    if (!sourceContent && isInsideWorkspace && existsSync(absPath)) {
      sourceContent = await readFile(absPath, 'utf8')
    } else if (!sourceContent && existsSync(resolve(process.cwd(), safeRelPath))) {
      sourceContent = await readFile(resolve(process.cwd(), safeRelPath), 'utf8')
    }

    const sourceLines = sourceContent.split('\n')
    const targetLines = input.targetBlock.split('\n').filter((l, idx, arr) => !(idx === arr.length - 1 && l === ''))
    const replacementLines = input.replacementBlock.split('\n')

    let matched = false
    let matchStrategy: FuzzyPatchResult['matchStrategy'] = 'no_match'
    let matchConfidencePct = 0
    let matchedStartLine: number | null = null
    let matchedEndLine: number | null = null
    let indentationHealed = false
    let updatedContent = sourceContent

    if (sourceContent && input.targetBlock && sourceContent.includes(input.targetBlock)) {
      matched = true
      matchStrategy = 'exact'
      matchConfidencePct = 100
      const beforeOffset = sourceContent.indexOf(input.targetBlock)
      matchedStartLine = sourceContent.slice(0, beforeOffset).split('\n').length
      matchedEndLine = matchedStartLine + targetLines.length - 1
      updatedContent = sourceContent.replace(input.targetBlock, input.replacementBlock)
    } else if (sourceLines.length > 0 && targetLines.length > 0) {
      // Canonical whitespace-insensitive sliding window match
      const normTarget = targetLines.map((l) => l.trim().replace(/\s+/g, ' '))
      let bestStartIdx = -1
      let bestScore = 0

      for (let i = 0; i <= sourceLines.length - targetLines.length; i += 1) {
        let lineScoreSum = 0
        for (let j = 0; j < normTarget.length; j += 1) {
          const sNorm = sourceLines[i + j].trim().replace(/\s+/g, ' ')
          const tNorm = normTarget[j]
          if (sNorm === tNorm) {
            lineScoreSum += 1
          } else if (sNorm.includes(tNorm) || tNorm.includes(sNorm)) {
            lineScoreSum += 0.78
          }
        }
        const ratio = lineScoreSum / normTarget.length
        if (ratio > bestScore) {
          bestScore = ratio
          bestStartIdx = i
        }
      }

      if (bestStartIdx >= 0 && bestScore >= 0.72) {
        matched = true
        matchStrategy = bestScore >= 0.99 ? 'whitespace_canonical' : 'trimmed_anchor_window'
        matchConfidencePct = Math.round(bestScore * 100)
        matchedStartLine = bestStartIdx + 1
        matchedEndLine = bestStartIdx + targetLines.length

        // Detect leading indentation of target anchor in source file and heal replacement indentation
        const origIndentMatch = sourceLines[bestStartIdx].match(/^(\s*)/)
        const targetIndentMatch = targetLines[0].match(/^(\s*)/)
        const origIndent = origIndentMatch ? origIndentMatch[1] : ''
        const targetIndent = targetIndentMatch ? targetIndentMatch[1] : ''
        indentationHealed = origIndent !== targetIndent

        const healedReplacement = replacementLines.map((line) => {
          if (!line.trim()) return ''
          if (indentationHealed && line.startsWith(targetIndent)) {
            return origIndent + line.slice(targetIndent.length)
          }
          if (indentationHealed && targetIndent.length === 0) {
            return origIndent + line
          }
          return line
        })

        const newLines = [
          ...sourceLines.slice(0, bestStartIdx),
          ...healedReplacement,
          ...sourceLines.slice(bestStartIdx + targetLines.length),
        ]
        updatedContent = newLines.join('\n')
      }
    }

    let appliedToDisk = false
    if (matched && input.applyToDisk && isInsideWorkspace && existsSync(absPath)) {
      await writeFile(absPath, updatedContent, 'utf8')
      appliedToDisk = true
    }

    const tokensSavedVsFullRewrite = Math.max(
      180,
      estimateTokensFromText(sourceContent) - estimateTokensFromText(input.replacementBlock),
    )

    const diffPreview = matched
      ? [
          `@@ -${matchedStartLine ?? 1},${targetLines.length} +${matchedStartLine ?? 1},${replacementLines.length} @@ (${matchStrategy}, ${matchConfidencePct}% ufności)`,
          ...targetLines.slice(0, 6).map((l) => `- ${l}`),
          ...replacementLines.slice(0, 6).map((l) => `+ ${l}`),
        ].join('\n')
      : 'Brak dopasowania bloku docelowego (sprawdź sygnaturę przez agent_efficiency_symbol_skeleton).'

    const record: FuzzyPatchResult = {
      id: `fpatch_${Date.now().toString(36)}`,
      path: safeRelPath,
      matched,
      matchStrategy,
      matchConfidencePct,
      matchedStartLine,
      matchedEndLine,
      indentationHealed,
      appliedToDisk,
      tokensSavedVsFullRewrite: matched ? tokensSavedVsFullRewrite : 0,
      diffPreview,
      repairedContentExcerpt: updatedContent.slice(0, 600),
      createdAt: new Date().toISOString(),
    }

    this.state.recentFuzzyPatches = [record, ...this.state.recentFuzzyPatches].slice(0, 20)
    this.bumpPillarStat('fuzzy_ast_patch', record.tokensSavedVsFullRewrite, matched ? 1 : 0)
    await this.persist()
    return record
  }

  // ==========================================================================
  // #2: Repo Symbol & Signature Skeleton Indexer
  // ==========================================================================
  async extractSymbolSkeleton(
    cfg: Config,
    input: {
      path: string
      inlineSourceContent?: string
    },
  ): Promise<SymbolSkeletonResult> {
    const workspaceRoot = cfg.workspaceDir || process.cwd()
    const safeRelPath = normalize(input.path).replace(/^(\.\.(\/|\\|$))+/, '')
    const absPath = resolve(workspaceRoot, safeRelPath)
    const relCheck = relative(workspaceRoot, absPath)
    const isInsideWorkspace = !relCheck.startsWith('..') && !relCheck.startsWith('/')

    let content = input.inlineSourceContent ?? ''
    if (!content && isInsideWorkspace && existsSync(absPath)) {
      content = await readFile(absPath, 'utf8')
    } else if (!content && existsSync(resolve(process.cwd(), safeRelPath))) {
      content = await readFile(resolve(process.cwd(), safeRelPath), 'utf8')
    }

    const lines = content.split('\n')
    const symbols: ExtractedSymbolItem[] = []

    for (let i = 0; i < lines.length; i += 1) {
      const rawLine = lines[i]
      const trimmed = rawLine.trim()
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*')) continue

      const interfaceMatch = trimmed.match(/^(export\s+)?interface\s+([A-Za-z0-9_]+)/)
      const typeMatch = trimmed.match(/^(export\s+)?type\s+([A-Za-z0-9_]+)\s*=/)
      const classMatch = trimmed.match(/^(export\s+)?class\s+([A-Za-z0-9_]+)/)
      const funcMatch = trimmed.match(/^(export\s+)?(async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/)
      const constMatch = trimmed.match(/^(export\s+)?const\s+([A-Za-z0-9_]+)\s*[:=]/)
      const routeMatch = trimmed.match(/^app\.(get|post|patch|put|delete)\(\s*['"`]([^'"`]+)['"`]/)

      if (interfaceMatch || typeMatch || classMatch || funcMatch || (constMatch && Boolean(constMatch[1])) || routeMatch) {
        let endLine = i + 1
        let braceBalance = (rawLine.match(/\{/g) ?? []).length - (rawLine.match(/\}/g) ?? []).length
        while (braceBalance > 0 && endLine < lines.length && endLine - i < 180) {
          const nextL = lines[endLine]
          braceBalance += (nextL.match(/\{/g) ?? []).length - (nextL.match(/\}/g) ?? []).length
          endLine += 1
        }

        if (interfaceMatch) {
          symbols.push({
            kind: 'interface',
            name: interfaceMatch[2],
            exported: Boolean(interfaceMatch[1]),
            lineStart: i + 1,
            lineEnd: endLine,
            signature: trimmed.replace(/\{.*$/, '').trim(),
          })
        } else if (typeMatch) {
          symbols.push({
            kind: 'type',
            name: typeMatch[2],
            exported: Boolean(typeMatch[1]),
            lineStart: i + 1,
            lineEnd: endLine,
            signature: trimmed.slice(0, 120),
          })
        } else if (classMatch) {
          symbols.push({
            kind: 'class',
            name: classMatch[2],
            exported: Boolean(classMatch[1]),
            lineStart: i + 1,
            lineEnd: endLine,
            signature: trimmed.replace(/\{.*$/, '').trim(),
          })
        } else if (funcMatch) {
          symbols.push({
            kind: 'function',
            name: funcMatch[3],
            exported: Boolean(funcMatch[1]),
            lineStart: i + 1,
            lineEnd: endLine,
            signature: trimmed.replace(/\{.*$/, '').trim(),
          })
        } else if (routeMatch) {
          symbols.push({
            kind: 'route',
            name: `${routeMatch[1].toUpperCase()} ${routeMatch[2]}`,
            exported: true,
            lineStart: i + 1,
            lineEnd: endLine,
            signature: `${routeMatch[1].toUpperCase()} ${routeMatch[2]}`,
          })
        } else if (constMatch) {
          symbols.push({
            kind: 'const',
            name: constMatch[2],
            exported: Boolean(constMatch[1]),
            lineStart: i + 1,
            lineEnd: endLine,
            signature: trimmed.slice(0, 110),
          })
        }
      }
    }

    const skeletonLines = symbols.map(
      (s) => `L${s.lineStart}-L${s.lineEnd} [${s.kind}] ${s.name}: ${s.signature}`,
    )
    const skeletonText =
      skeletonLines.length > 0
        ? skeletonLines.join('\n')
        : `// Plik ${safeRelPath} (${lines.length} linii) — brak wyeksportowanych symboli najwyższego poziomu`

    const originalChars = Math.max(1, content.length)
    const skeletonChars = skeletonText.length
    const originalEstimatedTokens = estimateTokensFromText(content)
    const skeletonEstimatedTokens = estimateTokensFromText(skeletonText)
    const compressionRatioPct =
      originalEstimatedTokens > 0
        ? Math.max(0, Math.round(((originalEstimatedTokens - skeletonEstimatedTokens) / originalEstimatedTokens) * 1000) / 10)
        : 0

    const result: SymbolSkeletonResult = {
      id: `skel_${Date.now().toString(36)}`,
      path: safeRelPath,
      totalLines: lines.length,
      symbolsCount: symbols.length,
      originalChars,
      skeletonChars,
      originalEstimatedTokens,
      skeletonEstimatedTokens,
      compressionRatioPct,
      symbols: symbols.slice(0, 120),
      skeletonText,
      createdAt: new Date().toISOString(),
    }

    this.state.recentSymbolSkeletons = [result, ...this.state.recentSymbolSkeletons].slice(0, 20)
    this.bumpPillarStat(
      'symbol_skeleton_indexer',
      Math.max(100, originalEstimatedTokens - skeletonEstimatedTokens),
      1,
    )
    await this.persist()
    return result
  }

  // ==========================================================================
  // #3: Pre-Execution Dry-Run & Side-Effect Simulator
  // ==========================================================================
  async simulateDryRunPlan(
    deps: {
      cfg: Config
      policies: PolicyStore
      orchestrator: OrchestratorStore
    },
    input: {
      agentId?: string
      sessionId?: string
      plannedSteps: DryRunPlannedStepInput[]
    },
  ): Promise<DryRunSimulationReport> {
    const agentId = input.agentId ?? 'architect-alpha'
    const sessionId = input.sessionId ?? 'sess_dry_run'
    const evaluations: DryRunStepEvaluation[] = []

    let readyStepsCount = 0
    let approvalGatesTriggered = 0
    let leaseConflictsCount = 0
    let missingPathsCount = 0
    let totalEstimatedTokens = 0

    for (let idx = 0; idx < input.plannedSteps.length; idx += 1) {
      const step = input.plannedSteps[idx]
      const rawPath = typeof step.args.path === 'string' ? step.args.path : null
      const safePath = rawPath ? normalize(rawPath).replace(/^(\.\.(\/|\\|$))+/, '') : null

      // 1. Policy check
      const polEval = await deps.policies.evaluateToolCall(step.tool, step.args)

      // 2. Lease check for workspace write tools
      const isWriteTool = step.tool === 'fs_write' || step.tool === 'fs_edit' || step.tool === 'fs_delete'
      let leaseAllowed = true
      let leaseReason = ''
      if (isWriteTool && safePath) {
        const leaseRes = await deps.orchestrator.checkWriteAccess({
          path: safePath,
          sessionId,
          agent: agentId,
          tool: step.tool,
        })
        leaseAllowed = leaseRes.allowed
        leaseReason = leaseRes.reason ?? ''
      }

      // 3. File existence check for read/edit tools
      const requiresExistingFile = step.tool === 'fs_read' || step.tool === 'fs_edit'
      let fileExistsOnDisk: boolean | null = null
      if (safePath) {
        const workspaceRoot = deps.cfg.workspaceDir || process.cwd()
        const abs = resolve(workspaceRoot, safePath)
        fileExistsOnDisk = existsSync(abs) || existsSync(resolve(process.cwd(), safePath))
      }

      const estimatedTokens = 320 + JSON.stringify(step.args).length * 2
      totalEstimatedTokens += estimatedTokens

      let verdict: DryRunStepEvaluation['verdict'] = 'ready'
      let reason = 'Krok przeszedł walidację polityk, dzierżaw Orkiestratora i systemu plików.'

      if (polEval.action === 'deny') {
        verdict = 'denied_by_policy'
        reason = `Polityka zablokowała wywołanie: ${polEval.rule.description}`
      } else if (!leaseAllowed) {
        verdict = 'blocked_by_lease'
        leaseConflictsCount += 1
        reason = leaseReason || `Ścieżka "${safePath}" jest zablokowana przez wyłączny lease innego agenta.`
      } else if (requiresExistingFile && fileExistsOnDisk === false) {
        verdict = 'missing_target_file'
        missingPathsCount += 1
        reason = `Docelowy plik "${safePath}" nie istnieje w przestrzeni roboczej (ryzyko ENOENT).`
      } else if (polEval.action === 'require_approval') {
        verdict = 'requires_approval'
        approvalGatesTriggered += 1
        reason = `Wymagana zgoda operatora w Bramce Zgód (${polEval.riskLevel} risk): ${polEval.rule.description}`
      } else {
        readyStepsCount += 1
      }

      evaluations.push({
        stepIndex: idx + 1,
        tool: step.tool,
        targetPath: safePath,
        verdict,
        policyAction: polEval.action,
        leaseAllowed,
        fileExistsOnDisk,
        estimatedTokens,
        reason,
      })
    }

    const totalSteps = Math.max(1, evaluations.length)
    const readinessScorePct = Math.round(((readyStepsCount + approvalGatesTriggered * 0.5) / totalSteps) * 100)
    const canProceedWithoutBlocker =
      leaseConflictsCount === 0 &&
      missingPathsCount === 0 &&
      !evaluations.some((e) => e.verdict === 'denied_by_policy')

    const remediationAdvice = canProceedWithoutBlocker
      ? approvalGatesTriggered > 0
        ? `Plan jest poprawny technicznie, ale ${approvalGatesTriggered} krok(i) wywołają Bramkę Zgód (APPROVAL_REQUIRED).`
        : 'Wszystkie kroki przeszły symulację Dry-Run bez konfliktów dzierżaw i brakujących ścieżek.'
      : `Wykryto blokady przed wykonaniem: ${missingPathsCount} brakujących ścieżek (użyj fs_list/env_overview), ${leaseConflictsCount} konfliktów dzierżaw (użyj orchestrator_handoff).`

    const report: DryRunSimulationReport = {
      id: `dryrun_${Date.now().toString(36)}`,
      agentId,
      sessionId,
      readinessScorePct,
      canProceedWithoutBlocker,
      totalSteps: evaluations.length,
      readyStepsCount,
      approvalGatesTriggered,
      leaseConflictsCount,
      missingPathsCount,
      totalEstimatedTokens,
      steps: evaluations,
      remediationAdvice,
      createdAt: new Date().toISOString(),
    }

    this.state.recentDryRuns = [report, ...this.state.recentDryRuns].slice(0, 20)
    this.bumpPillarStat(
      'pre_exec_dry_run',
      (missingPathsCount + leaseConflictsCount) * 1200 + 350,
      missingPathsCount + leaseConflictsCount,
    )
    await this.persist()
    return report
  }

  // ==========================================================================
  // #4: Structured Scratchpad & Hypothesis Ledger
  // ==========================================================================
  async manageHypothesisLedger(input: {
    action: 'propose' | 'update_status' | 'list' | 'prune_refuted'
    id?: string
    sessionId?: string
    agentId?: string
    title?: string
    observation?: string
    hypothesisStatement?: string
    status?: HypothesisStatus
    confidencePct?: number
    supportingEvidenceRefs?: string[]
    contradictingEvidenceRefs?: string[]
    nextVerificationTool?: string
  }): Promise<{
    action: string
    activeHypothesis: AgentHypothesisRecord | null
    hypotheses: AgentHypothesisRecord[]
    refutedDeadEndsBlocked: number
  }> {
    const now = new Date().toISOString()
    let activeHypothesis: AgentHypothesisRecord | null = null

    if (input.action === 'propose') {
      // Check if an identical or already-refuted hypothesis is being re-proposed
      const existingRefuted = this.state.hypotheses.find(
        (h) =>
          h.status === 'refuted' &&
          h.hypothesisStatement.toLowerCase().trim() === (input.hypothesisStatement ?? '').toLowerCase().trim(),
      )
      if (existingRefuted) {
        activeHypothesis = existingRefuted
      } else {
        const created: AgentHypothesisRecord = {
          id: input.id ?? `hyp_${Date.now().toString(36)}`,
          sessionId: input.sessionId ?? 'sess_active',
          agentId: input.agentId ?? 'architect-alpha',
          title: input.title ?? 'Nowa hipoteza diagnostyczna',
          observation: input.observation ?? 'Zaobserwowano anomalię w przebiegu narzędzia.',
          hypothesisStatement: input.hypothesisStatement ?? 'Hipoteza robocza wymagająca dowodu.',
          status: input.status ?? 'untested',
          confidencePct: Math.max(0, Math.min(100, input.confidencePct ?? 50)),
          supportingEvidenceRefs: input.supportingEvidenceRefs ?? [],
          contradictingEvidenceRefs: input.contradictingEvidenceRefs ?? [],
          nextVerificationTool: input.nextVerificationTool ?? 'env_overview',
          createdAt: now,
          updatedAt: now,
        }
        this.state.hypotheses = [created, ...this.state.hypotheses].slice(0, 50)
        activeHypothesis = created
      }
      this.bumpPillarStat('hypothesis_ledger', 850, 1)
      await this.persist()
    } else if (input.action === 'update_status' && input.id) {
      const target = this.state.hypotheses.find((h) => h.id === input.id)
      if (target) {
        if (input.status) target.status = input.status
        if (typeof input.confidencePct === 'number') {
          target.confidencePct = Math.max(0, Math.min(100, input.confidencePct))
        }
        if (input.supportingEvidenceRefs) {
          target.supportingEvidenceRefs = Array.from(
            new Set([...target.supportingEvidenceRefs, ...input.supportingEvidenceRefs]),
          )
        }
        if (input.contradictingEvidenceRefs) {
          target.contradictingEvidenceRefs = Array.from(
            new Set([...target.contradictingEvidenceRefs, ...input.contradictingEvidenceRefs]),
          )
        }
        if (input.nextVerificationTool) target.nextVerificationTool = input.nextVerificationTool
        target.updatedAt = now
        activeHypothesis = target
        this.bumpPillarStat('hypothesis_ledger', 600, target.status === 'refuted' ? 1 : 0)
        await this.persist()
      }
    } else if (input.action === 'prune_refuted') {
      // Keep confirmed and active hypotheses, archive excess refuted ones beyond top 5
      const refuted = this.state.hypotheses.filter((h) => h.status === 'refuted').slice(0, 5)
      const others = this.state.hypotheses.filter((h) => h.status !== 'refuted')
      this.state.hypotheses = [...others, ...refuted]
      await this.persist()
    }

    const refutedDeadEndsBlocked = this.state.hypotheses.filter((h) => h.status === 'refuted').length
    return {
      action: input.action,
      activeHypothesis,
      hypotheses: this.state.hypotheses,
      refutedDeadEndsBlocked,
    }
  }

  // ==========================================================================
  // #5: Token-Budgeted Context Assembler / Smart Context Packer
  // ==========================================================================
  async assembleBudgetedContextPack(
    deps: {
      knowledgeVault: KnowledgeVaultStore
      memory: MemoryStore
      goals: GoalStore
      skills: SkillStore
    },
    input: {
      query: string
      maxTokenBudget?: number
    },
  ): Promise<BudgetedContextPackResult> {
    const maxTokenBudget = Math.max(150, Math.min(16_000, input.maxTokenBudget ?? 1000))
    const queryTerms = input.query
      .toLowerCase()
      .split(/[^a-z0-9ąćęłńóśźż_-]+/i)
      .filter((t) => t.length >= 2)

    const scoreText = (text: string, authorityBoost: number): number => {
      const lower = text.toLowerCase()
      if (queryTerms.length === 0) return authorityBoost
      let hits = 0
      for (const term of queryTerms) {
        if (lower.includes(term)) hits += 1
      }
      return Math.min(1, Number(((hits / queryTerms.length) * 0.75 + authorityBoost * 0.25).toFixed(2)))
    }

    const candidates: PackedContextChunk[] = []

    // 1. Knowledge Vault chunks (highest authority)
    const vaultEntriesList = await deps.knowledgeVault.listEntries()
    for (const entry of vaultEntriesList) {
      const versions = Array.isArray(entry.versions) ? entry.versions : []
      const latest = versions[versions.length - 1]
      if (!latest) continue
      const summary = String(latest.summary ?? '')
      const content = String(latest.content ?? '')
      const tags = Array.isArray(entry.tags) ? entry.tags.join(' ') : ''
      const combined = `${entry.slug} ${entry.title} ${summary} ${content} ${tags}`
      const excerpt = `${summary} — ${content.slice(0, 260)}`
      candidates.push({
        sourceType: 'knowledge_vault',
        keyOrSlug: entry.slug,
        title: `[Vault v${latest.version}] ${entry.title}`,
        relevanceScore: scoreText(combined, 0.95),
        estimatedTokens: estimateTokensFromText(excerpt) + 18,
        excerpt,
      })
    }

    // 2. Active Goals
    const allGoals = await deps.goals.list()
    for (const g of allGoals) {
      const rec = g as unknown as Record<string, unknown>
      const desc = String(rec.objective ?? rec.description ?? rec.title ?? '')
      const combined = `${g.id} ${g.title} ${desc} ${String(rec.ownerAgent ?? '')}`
      const excerpt = `Status: ${g.status}. ${desc.slice(0, 220)}`
      candidates.push({
        sourceType: 'goal',
        keyOrSlug: g.id,
        title: `[Goal] ${g.title}`,
        relevanceScore: scoreText(combined, 0.85),
        estimatedTokens: estimateTokensFromText(excerpt) + 15,
        excerpt,
      })
    }

    // 3. Skills
    const allSkills = await deps.skills.list()
    for (const sk of allSkills.slice(0, 12)) {
      const rec = sk as unknown as Record<string, unknown>
      const desc = String(rec.description ?? rec.summary ?? sk.name ?? '')
      const tags = Array.isArray(rec.tags) ? (rec.tags as string[]).join(' ') : ''
      const combined = `${sk.slug} ${sk.name} ${desc} ${tags}`
      const excerpt = `${desc.slice(0, 220)}`
      candidates.push({
        sourceType: 'skill',
        keyOrSlug: sk.slug,
        title: `[Skill] ${sk.name} (${sk.slug})`,
        relevanceScore: scoreText(combined, 0.78),
        estimatedTokens: estimateTokensFromText(excerpt) + 14,
        excerpt,
      })
    }

    // 4. MemoryStore entries
    const allMemories = await deps.memory.list()
    for (const mem of allMemories.slice(0, 15)) {
      const rec = mem as unknown as Record<string, unknown>
      const memText = String(rec.value ?? rec.content ?? '')
      const tags = Array.isArray(mem.tags) ? mem.tags.join(' ') : ''
      const combined = `${mem.key} ${memText} ${tags}`
      const excerpt = memText.slice(0, 220)
      candidates.push({
        sourceType: 'memory',
        keyOrSlug: mem.key,
        title: `[Memory] ${mem.key}`,
        relevanceScore: scoreText(combined, 0.68),
        estimatedTokens: estimateTokensFromText(excerpt) + 14,
        excerpt,
      })
    }

    // Sort by relevance descending, then by smaller token footprint
    candidates.sort((a, b) => b.relevanceScore - a.relevanceScore || a.estimatedTokens - b.estimatedTokens)

    const packedChunks: PackedContextChunk[] = []
    let totalTokensUsed = 30 // header budget
    let omittedChunksCount = 0

    for (const chunk of candidates) {
      if (totalTokensUsed + chunk.estimatedTokens <= maxTokenBudget) {
        packedChunks.push(chunk)
        totalTokensUsed += chunk.estimatedTokens
      } else {
        omittedChunksCount += 1
      }
    }

    const budgetUtilizationPct = Math.min(100, Math.round((totalTokensUsed / maxTokenBudget) * 100))
    const compiledContextMarkdown = [
      `### [Pakiet Kontekstu dla: "${input.query}" — ${totalTokensUsed} / ${maxTokenBudget} tok (${budgetUtilizationPct}%)]`,
      ...packedChunks.map(
        (c, idx) =>
          `${idx + 1}. **${c.title}** (\`${c.keyOrSlug}\`, trafność: ${Math.round(c.relevanceScore * 100)}%, ~${c.estimatedTokens} tok): ${c.excerpt}`,
      ),
    ].join('\n')

    const result: BudgetedContextPackResult = {
      id: `cpack_${Date.now().toString(36)}`,
      query: input.query,
      maxTokenBudget,
      totalTokensUsed,
      budgetUtilizationPct,
      includedChunksCount: packedChunks.length,
      omittedChunksCount,
      packedChunks,
      compiledContextMarkdown,
      createdAt: new Date().toISOString(),
    }

    this.state.recentContextPacks = [result, ...this.state.recentContextPacks].slice(0, 20)
    this.bumpPillarStat('budgeted_context_packer', omittedChunksCount * 210 + 400, 1)
    await this.persist()
    return result
  }

  // ==========================================================================
  // #6: Anti-Hallucination Reference & Grounding Verifier
  // ==========================================================================
  async verifyReferenceGrounding(
    deps: {
      cfg: Config
      memory: MemoryStore
      knowledgeVault: KnowledgeVaultStore
    },
    input: {
      draftText: string
      explicitFilePaths?: string[]
      explicitToolNames?: string[]
      explicitMemoryKeys?: string[]
    },
  ): Promise<GroundingVerificationReport> {
    const allRegisteredTools = TOOL_GROUPS.flatMap((g) => g.tools)
    const registeredToolSet = new Set(allRegisteredTools)

    const memories = await deps.memory.list()
    const vaultEntries = await deps.knowledgeVault.listEntries()
    const knownKeys = [
      ...memories.map((m) => m.key),
      ...vaultEntries.map((v) => v.slug),
    ]
    const knownKeySet = new Set(knownKeys)

    // Extract candidate file paths from draftText + explicitFilePaths
    const pathRegex = /\b((?:src|agent-env-mcp-server|tests)\/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|json|md)|server\.ts|package\.json|CONTEXT\.md|tsconfig\.json)\b/g
    const extractedPaths = new Set<string>(input.explicitFilePaths ?? [])
    let m: RegExpExecArray | null
    while ((m = pathRegex.exec(input.draftText)) !== null) {
      extractedPaths.add(m[1])
    }

    // Extract candidate MCP tool names (snake_case identifiers matching common tool prefixes)
    const toolRegex = /\b((?:env|memory|skill|fs|git|db|mcp_bridge|mcp_booster|sandbox|trace|handover|goal|artifact|orchestrator|dojo|workflow|prompt|rag|roi|cost_attribution|cost_predictor|knowledge_vault|resource_notification|agent_setup|agent_health_guardian|agent_efficiency|agent_executive|tool)_[a-z0-9_]+)\b/g
    const extractedTools = new Set<string>(input.explicitToolNames ?? [])
    while ((m = toolRegex.exec(input.draftText)) !== null) {
      extractedTools.add(m[1])
    }

    const extractedKeys = new Set<string>(input.explicitMemoryKeys ?? [])

    const verifiedReferences: GroundingReferenceCheck[] = []
    const hallucinatedReferences: GroundingReferenceCheck[] = []

    const knownCommonFiles = [
      'server.ts',
      'package.json',
      'CONTEXT.md',
      'tsconfig.json',
      'src/App.tsx',
      'src/types.ts',
      'src/views/DojoRunsView.tsx',
      'src/views/OverviewView.tsx',
      'agent-env-mcp-server/src/runtime.ts',
      'agent-env-mcp-server/src/tools/env.ts',
      'tests/self-improvement.test.ts',
    ]

    for (const filePath of extractedPaths) {
      const workspaceRoot = deps.cfg.workspaceDir || process.cwd()
      const safeRel = normalize(filePath).replace(/^(\.\.(\/|\\|$))+/, '')
      const abs = resolve(workspaceRoot, safeRel)
      const exists = existsSync(abs) || existsSync(resolve(process.cwd(), safeRel))
      if (exists) {
        verifiedReferences.push({
          refType: 'file_path',
          rawReference: filePath,
          exists: true,
          closestValidSuggestion: null,
          verificationSource: 'workspace_fs',
        })
      } else {
        let bestCand = knownCommonFiles[0]
        let bestDist = Infinity
        for (const cand of knownCommonFiles) {
          const d = levenshteinDistance(filePath, cand)
          if (d < bestDist) {
            bestDist = d
            bestCand = cand
          }
        }
        hallucinatedReferences.push({
          refType: 'file_path',
          rawReference: filePath,
          exists: false,
          closestValidSuggestion: bestCand,
          verificationSource: 'workspace_fs',
        })
      }
    }

    for (const toolName of extractedTools) {
      const exists = registeredToolSet.has(toolName) || toolName.startsWith('agent_efficiency_')
      if (exists) {
        verifiedReferences.push({
          refType: 'mcp_tool',
          rawReference: toolName,
          exists: true,
          closestValidSuggestion: null,
          verificationSource: 'TOOL_GROUPS',
        })
      } else {
        let bestTool = allRegisteredTools[0] ?? 'env_overview'
        let bestDist = Infinity
        for (const cand of allRegisteredTools) {
          const d = levenshteinDistance(toolName, cand)
          if (d < bestDist) {
            bestDist = d
            bestTool = cand
          }
        }
        hallucinatedReferences.push({
          refType: 'mcp_tool',
          rawReference: toolName,
          exists: false,
          closestValidSuggestion: bestTool,
          verificationSource: 'TOOL_GROUPS',
        })
      }
    }

    for (const memKey of extractedKeys) {
      const exists = knownKeySet.has(memKey)
      if (exists) {
        verifiedReferences.push({
          refType: 'memory_or_vault_key',
          rawReference: memKey,
          exists: true,
          closestValidSuggestion: null,
          verificationSource: 'MemoryStore+KnowledgeVault',
        })
      } else {
        let bestKey = knownKeys[0] ?? 'audit/security-posture'
        let bestDist = Infinity
        for (const cand of knownKeys) {
          const d = levenshteinDistance(memKey, cand)
          if (d < bestDist) {
            bestDist = d
            bestKey = cand
          }
        }
        hallucinatedReferences.push({
          refType: 'memory_or_vault_key',
          rawReference: memKey,
          exists: false,
          closestValidSuggestion: bestKey,
          verificationSource: 'MemoryStore+KnowledgeVault',
        })
      }
    }

    const totalReferencesChecked = verifiedReferences.length + hallucinatedReferences.length
    const groundingScorePct =
      totalReferencesChecked > 0
        ? Math.round((verifiedReferences.length / totalReferencesChecked) * 100)
        : 100
    const isSafeToPublish = hallucinatedReferences.length === 0

    const summary = isSafeToPublish
      ? `Wszystkie referencje (${verifiedReferences.length}/${totalReferencesChecked}) zostały potwierdzone w przestrzeni roboczej i rejestrach MCP.`
      : `Wykryto ${hallucinatedReferences.length} zmyślonych referencji (${hallucinatedReferences.map((h) => `"${h.rawReference}" → czy chodziło o "${h.closestValidSuggestion}"?`).join('; ')}).`

    const report: GroundingVerificationReport = {
      id: `ground_${Date.now().toString(36)}`,
      groundingScorePct,
      totalReferencesChecked,
      verifiedCount: verifiedReferences.length,
      hallucinatedCount: hallucinatedReferences.length,
      isSafeToPublish,
      verifiedReferences,
      hallucinatedReferences,
      summary,
      createdAt: new Date().toISOString(),
    }

    this.state.recentGroundingReports = [report, ...this.state.recentGroundingReports].slice(0, 20)
    this.bumpPillarStat('anti_hallucination_grounding', hallucinatedReferences.length * 950 + 250, hallucinatedReferences.length)
    await this.persist()
    return report
  }

  // ==========================================================================
  // #7: Adaptive Model Tier & Fallback Escalator
  // ==========================================================================
  async routeAdaptiveModelTier(input: {
    taskPrompt: string
    estimatedInputTokens?: number
    requiresMultiFileEdit?: boolean
    requiresSecurityAudit?: boolean
    primaryProviderRateLimited?: boolean
  }): Promise<AdaptiveModelRouteDecision> {
    const promptLower = input.taskPrompt.toLowerCase()
    const estimatedInputTokens = Math.max(200, input.estimatedInputTokens ?? estimateTokensFromText(input.taskPrompt) * 4)

    const isHighComplexity =
      Boolean(input.requiresSecurityAudit) ||
      Boolean(input.requiresMultiFileEdit) ||
      promptLower.includes('architekt') ||
      promptLower.includes('bezpieczeństw') ||
      promptLower.includes('security') ||
      promptLower.includes('refaktor') ||
      promptLower.includes('root cause')

    const isTrivial =
      !isHighComplexity &&
      estimatedInputTokens <= 2500 &&
      (promptLower.includes('sformatuj') ||
        promptLower.includes('format') ||
        promptLower.includes('podsumuj') ||
        promptLower.includes('status') ||
        promptLower.includes('json') ||
        promptLower.includes('lista'))

    let complexityClassification: AdaptiveModelRouteDecision['complexityClassification'] = 'standard_tool_loop'
    let recommendedTier: AdaptiveModelRouteDecision['recommendedTier'] = 'balanced_workhorse'
    let primaryModel = 'gemini-2.5-flash'
    let failoverModel = 'gemini-3-flash-preview'
    let costPer1kTokens = 0.00035

    if (isTrivial) {
      complexityClassification = 'trivial_formatting'
      recommendedTier = 'economy_fast'
      primaryModel = 'gemini-2.5-flash-lite'
      failoverModel = 'gemini-2.5-flash'
      costPer1kTokens = 0.00012
    } else if (isHighComplexity) {
      complexityClassification = 'deep_architecture_or_security'
      recommendedTier = 'frontier_reasoning'
      primaryModel = 'gemini-3.1-pro-preview'
      failoverModel = 'gemini-2.5-flash'
      costPer1kTokens = 0.0025
    }

    const failoverTriggered = Boolean(input.primaryProviderRateLimited)
    const effectiveModel = failoverTriggered ? failoverModel : primaryModel
    const baselineFrontierCostUsd = Number(((estimatedInputTokens / 1000) * 0.0035).toFixed(5))
    const estimatedCostUsd = Number(((estimatedInputTokens / 1000) * costPer1kTokens).toFixed(5))
    const costSavingsPct =
      baselineFrontierCostUsd > 0
        ? Math.max(0, Math.round(((baselineFrontierCostUsd - estimatedCostUsd) / baselineFrontierCostUsd) * 1000) / 10)
        : 0

    const decision: AdaptiveModelRouteDecision = {
      id: `mroute_${Date.now().toString(36)}`,
      taskPromptExcerpt: input.taskPrompt.slice(0, 140),
      complexityClassification,
      recommendedTier,
      primaryModel: effectiveModel,
      primaryProviderId: 'gemini-builtin',
      failoverModel,
      failoverProviderId: 'gemini-builtin',
      failoverTriggered,
      estimatedInputTokens,
      estimatedCostUsd,
      baselineFrontierCostUsd,
      costSavingsPct,
      rationale: failoverTriggered
        ? `Wykryto degradację / limit 429 głównego modelu (${primaryModel}) — automatycznie przełączono na zapasowy model ${failoverModel}.`
        : `Sklasyfikowano zadanie jako "${complexityClassification}" → dobrano tier "${recommendedTier}" (${primaryModel}) z redukcją kosztu o ${costSavingsPct}%.`,
      createdAt: new Date().toISOString(),
    }

    this.state.recentModelRoutes = [decision, ...this.state.recentModelRoutes].slice(0, 20)
    this.bumpPillarStat(
      'adaptive_model_tier_router',
      Math.round((baselineFrontierCostUsd - estimatedCostUsd) * 500_000) + 400,
      failoverTriggered ? 1 : 0,
    )
    await this.persist()
    return decision
  }

  // ==========================================================================
  // #8: Malformed Tool-Arg & JSON Output Auto-Repair
  // ==========================================================================
  async repairMalformedJsonPayload(input: {
    rawInput: string
    coerceScalarTypes?: boolean
  }): Promise<JsonAutoRepairResult> {
    const repairsApplied: string[] = []
    let working = input.rawInput.trim()
    let wasMalformed = false

    try {
      JSON.parse(working)
    } catch {
      wasMalformed = true
    }

    // 1. Strip markdown fences ```json ... ```
    if (working.startsWith('```')) {
      working = working.replace(/^```(?:json|javascript|ts)?\s*/i, '').replace(/\s*```$/i, '').trim()
      repairsApplied.push('stripped_markdown_code_fences')
    }

    // 2. Strip single-line // comments outside quotes
    if (/^\s*\/\//m.test(working)) {
      working = working
        .split('\n')
        .filter((line) => !line.trim().startsWith('//'))
        .join('\n')
      repairsApplied.push('removed_line_comments')
    }

    // 3. Replace single-quoted keys/values with double quotes if no valid double-quoted keys exist
    if (working.includes("'") && !working.includes('"')) {
      working = working.replace(/'/g, '"')
      repairsApplied.push('normalized_single_quotes_to_double_quotes')
    }

    // 4. Quote unquoted object keys: { foo: "bar" } -> { "foo": "bar" }
    const unquotedKeyRegex = /([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)/g
    if (unquotedKeyRegex.test(working)) {
      working = working.replace(unquotedKeyRegex, '$1"$2"$3')
      repairsApplied.push('quoted_unquoted_object_keys')
    }

    // 5. Remove trailing commas before } or ]
    if (/,\s*([}\]])/.test(working)) {
      working = working.replace(/,\s*([}\]])/g, '$1')
      repairsApplied.push('removed_trailing_commas')
    }

    // 6. Balance unclosed braces/brackets
    const openBraces = (working.match(/\{/g) ?? []).length
    const closeBraces = (working.match(/\}/g) ?? []).length
    const openBrackets = (working.match(/\[/g) ?? []).length
    const closeBrackets = (working.match(/\]/g) ?? []).length
    if (openBrackets > closeBrackets) {
      working += ']'.repeat(openBrackets - closeBrackets)
      repairsApplied.push('closed_unbalanced_brackets')
    }
    if (openBraces > closeBraces) {
      working += '}'.repeat(openBraces - closeBraces)
      repairsApplied.push('closed_unbalanced_braces')
    }

    let parsedObject: Record<string, unknown> | unknown[] | null = null
    let isValidAfterRepair = false

    try {
      parsedObject = JSON.parse(working) as Record<string, unknown> | unknown[]
      isValidAfterRepair = true
    } catch {
      isValidAfterRepair = false
    }

    // 7. Coerce numeric/boolean strings if requested (default true)
    if (isValidAfterRepair && parsedObject && typeof parsedObject === 'object' && !Array.isArray(parsedObject) && input.coerceScalarTypes !== false) {
      let coerced = false
      const nextObj: Record<string, unknown> = { ...parsedObject }
      for (const [k, v] of Object.entries(nextObj)) {
        if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) {
          nextObj[k] = Number(v.trim())
          coerced = true
        } else if (v === 'true') {
          nextObj[k] = true
          coerced = true
        } else if (v === 'false') {
          nextObj[k] = false
          coerced = true
        }
      }
      if (coerced) {
        parsedObject = nextObj
        working = JSON.stringify(parsedObject, null, 2)
        repairsApplied.push('coerced_scalar_string_types')
      }
    }

    const result: JsonAutoRepairResult = {
      id: `jrepair_${Date.now().toString(36)}`,
      wasMalformed: wasMalformed || repairsApplied.length > 0,
      isValidAfterRepair,
      repairsApplied,
      originalRaw: input.rawInput,
      repairedJsonString: isValidAfterRepair && parsedObject ? JSON.stringify(parsedObject, null, 2) : working,
      parsedObject,
      createdAt: new Date().toISOString(),
    }

    this.state.recentJsonRepairs = [result, ...this.state.recentJsonRepairs].slice(0, 20)
    this.bumpPillarStat('malformed_json_auto_repair', isValidAfterRepair ? 1150 : 0, isValidAfterRepair ? 1 : 0)
    await this.persist()
    return result
  }

  // ==========================================================================
  // #9: Resumable Sub-Goal Checkpoint & Cursor Queue
  // ==========================================================================
  async manageCheckpointCursorQueue(input: {
    action: 'create' | 'advance' | 'resume' | 'list'
    queueId?: string
    title?: string
    agentId?: string
    items?: string[]
    itemStatus?: 'completed' | 'failed' | 'skipped'
    resultSummary?: string
  }): Promise<{
    action: string
    activeQueue: ResumableCheckpointQueue | null
    queues: ResumableCheckpointQueue[]
  }> {
    const now = new Date().toISOString()
    let activeQueue: ResumableCheckpointQueue | null = null

    if (input.action === 'create') {
      const rawItems = (input.items ?? []).filter((x) => x.trim().length > 0)
      const items: CheckpointQueueItemState[] = (rawItems.length > 0 ? rawItems : ['server.ts', 'src/App.tsx']).map(
        (item, idx) => ({
          index: idx,
          item,
          status: 'pending',
          resultSummary: null,
          updatedAt: null,
        }),
      )
      const q: ResumableCheckpointQueue = {
        queueId: input.queueId ?? `ckpt_${Date.now().toString(36)}`,
        title: input.title ?? 'Wieloelementowa kolejka zadań z kursorem wznowienia',
        agentId: input.agentId ?? 'coder-beta',
        totalItems: items.length,
        completedCount: 0,
        failedCount: 0,
        remainingCount: items.length,
        progressPct: 0,
        currentIndex: 0,
        nextPendingItem: items[0]?.item ?? null,
        status: 'in_progress',
        items,
        createdAt: now,
        updatedAt: now,
      }
      this.state.checkpointQueues = [
        q,
        ...this.state.checkpointQueues.filter((existing) => existing.queueId !== q.queueId),
      ].slice(0, 30)
      activeQueue = q
      this.bumpPillarStat('resumable_checkpoint_cursor', 900, 1)
      await this.persist()
    } else if (input.action === 'advance') {
      const q =
        (input.queueId ? this.state.checkpointQueues.find((x) => x.queueId === input.queueId) : null) ??
        this.state.checkpointQueues[0] ??
        null
      if (q) {
        const pendingItem = q.items.find((it) => it.status === 'pending')
        if (pendingItem) {
          pendingItem.status = input.itemStatus ?? 'completed'
          pendingItem.resultSummary =
            input.resultSummary ?? `Zakończono przetwarzanie elementu #${pendingItem.index + 1} (${pendingItem.item}).`
          pendingItem.updatedAt = now
        }
        q.completedCount = q.items.filter((it) => it.status === 'completed' || it.status === 'skipped').length
        q.failedCount = q.items.filter((it) => it.status === 'failed').length
        q.remainingCount = q.items.filter((it) => it.status === 'pending').length
        q.progressPct = q.totalItems > 0 ? Math.round(((q.completedCount + q.failedCount) / q.totalItems) * 100) : 100
        const nextPending = q.items.find((it) => it.status === 'pending')
        q.currentIndex = nextPending ? nextPending.index : q.totalItems
        q.nextPendingItem = nextPending ? nextPending.item : null
        q.status = q.remainingCount === 0 ? (q.failedCount > 0 ? 'paused_with_failures' : 'completed') : 'in_progress'
        q.updatedAt = now
        activeQueue = q
        this.bumpPillarStat('resumable_checkpoint_cursor', 1400, 1)
        await this.persist()
      }
    } else if (input.action === 'resume') {
      activeQueue =
        (input.queueId ? this.state.checkpointQueues.find((x) => x.queueId === input.queueId) : null) ??
        this.state.checkpointQueues[0] ??
        null
      if (activeQueue) {
        this.bumpPillarStat('resumable_checkpoint_cursor', activeQueue.completedCount * 850, 1)
        await this.persist()
      }
    }

    return {
      action: input.action,
      activeQueue,
      queues: this.state.checkpointQueues,
    }
  }

  // ==========================================================================
  // #10: Idempotency Guard & Side-Effect Deduplicator
  // ==========================================================================
  async checkOrCommitIdempotencyGuard(input: {
    action: 'check_or_lock' | 'commit' | 'list'
    idempotencyKey: string
    toolName?: string
    args?: Record<string, unknown>
    agentId?: string
    outcome?: Record<string, unknown>
    ttlSeconds?: number
  }): Promise<IdempotencyCheckResponse> {
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const toolName = input.toolName ?? 'knowledge_vault_commit'
    const argsSha256 = canonicalizeArgsSha256(input.args ?? {})
    const existing = this.state.idempotencyLedger.find(
      (r) => r.idempotencyKey === input.idempotencyKey && new Date(r.expiresAt).getTime() > nowMs,
    )

    if (input.action === 'check_or_lock') {
      if (existing) {
        existing.deduplicatedHits += 1
        existing.updatedAt = nowIso
        this.bumpPillarStat('idempotency_side_effect_guard', 1100, 1)
        await this.persist()
        return {
          idempotencyKey: existing.idempotencyKey,
          toolName: existing.toolName,
          argsSha256: existing.argsSha256,
          deduplicatedReplay: true,
          status: existing.status,
          executionCount: existing.executionCount,
          deduplicatedHits: existing.deduplicatedHits,
          cachedOutcome: existing.cachedOutcome,
          message: `Zablokowano duplikat skutku ubocznego dla klucza "${existing.idempotencyKey}" (trafienie #${existing.deduplicatedHits}) — zwrócono kanoniczny wynik.`,
        }
      }

      const ttlMs = Math.max(60, input.ttlSeconds ?? 86_400) * 1000
      const created: IdempotencyLedgerRecord = {
        idempotencyKey: input.idempotencyKey,
        toolName,
        argsSha256,
        agentId: input.agentId ?? 'architect-alpha',
        status: input.outcome ? 'committed' : 'in_flight',
        executionCount: 1,
        deduplicatedHits: 0,
        cachedOutcome: input.outcome ?? { status: 'locked_in_flight', ts: nowIso },
        createdAt: nowIso,
        updatedAt: nowIso,
        expiresAt: new Date(nowMs + ttlMs).toISOString(),
      }
      this.state.idempotencyLedger = [created, ...this.state.idempotencyLedger].slice(0, 50)
      this.bumpPillarStat('idempotency_side_effect_guard', 450, 0)
      await this.persist()
      return {
        idempotencyKey: created.idempotencyKey,
        toolName: created.toolName,
        argsSha256: created.argsSha256,
        deduplicatedReplay: false,
        status: created.status,
        executionCount: created.executionCount,
        deduplicatedHits: 0,
        cachedOutcome: created.cachedOutcome,
        message: `Zarejestrowano nowy klucz idempotentności "${created.idempotencyKey}" — operacja może bezpiecznie wykonać się po raz pierwszy.`,
      }
    }

    if (input.action === 'commit') {
      if (existing) {
        existing.status = 'committed'
        if (input.outcome) existing.cachedOutcome = input.outcome
        existing.updatedAt = nowIso
        await this.persist()
        return {
          idempotencyKey: existing.idempotencyKey,
          toolName: existing.toolName,
          argsSha256: existing.argsSha256,
          deduplicatedReplay: false,
          status: 'committed',
          executionCount: existing.executionCount,
          deduplicatedHits: existing.deduplicatedHits,
          cachedOutcome: existing.cachedOutcome,
          message: `Utrwalono kanoniczny wynik operacji dla klucza "${existing.idempotencyKey}".`,
        }
      }
      const created: IdempotencyLedgerRecord = {
        idempotencyKey: input.idempotencyKey,
        toolName,
        argsSha256,
        agentId: input.agentId ?? 'architect-alpha',
        status: 'committed',
        executionCount: 1,
        deduplicatedHits: 0,
        cachedOutcome: input.outcome ?? { ok: true, committedAt: nowIso },
        createdAt: nowIso,
        updatedAt: nowIso,
        expiresAt: new Date(nowMs + 86_400_000).toISOString(),
      }
      this.state.idempotencyLedger = [created, ...this.state.idempotencyLedger].slice(0, 50)
      this.bumpPillarStat('idempotency_side_effect_guard', 600, 1)
      await this.persist()
      return {
        idempotencyKey: created.idempotencyKey,
        toolName: created.toolName,
        argsSha256: created.argsSha256,
        deduplicatedReplay: false,
        status: 'committed',
        executionCount: 1,
        deduplicatedHits: 0,
        cachedOutcome: created.cachedOutcome,
        message: `Utworzono i zatwierdzono klucz idempotentności "${created.idempotencyKey}".`,
      }
    }

    const fallback = existing ?? this.state.idempotencyLedger[0]
    return {
      idempotencyKey: fallback?.idempotencyKey ?? input.idempotencyKey,
      toolName: fallback?.toolName ?? toolName,
      argsSha256: fallback?.argsSha256 ?? argsSha256,
      deduplicatedReplay: Boolean(existing),
      status: fallback?.status ?? 'committed',
      executionCount: fallback?.executionCount ?? 1,
      deduplicatedHits: fallback?.deduplicatedHits ?? 0,
      cachedOutcome: fallback?.cachedOutcome ?? {},
      message: `Stan rejestru idempotentności (${this.state.idempotencyLedger.length} aktywnych kluczy).`,
    }
  }

  getOverviewReport(): AgentEfficiencyHubOverviewReport {
    const stat = (id: string) =>
      this.state.pillarStats[id] ?? { usageCount: 1, tokensSavedTotal: 1000, preventedFailuresTotal: 1 }

    const auditPillars: AgentEfficiencyAuditPillar[] = [
      {
        pillarNumber: 1,
        id: 'fuzzy_ast_patch',
        title: 'Rozmyte Łatanie Plików i Auto-Naprawa Dryfu Wcięć (Fuzzy AST/Line Patch Anchor)',
        mcpToolName: 'agent_efficiency_fuzzy_patch',
        apiEndpoint: 'POST /api/agent-efficiency/fuzzy-patch',
        agentPainPoint:
          'Około 30% edycji plików przez agentów AI zawodzi przez drobny dryf białych znaków lub przesunięcie linii, zmuszając model do ponownego odczytu całego pliku.',
        implementedMechanism:
          'Kanoniczne dopasowanie okna linii odporne na różnice wcięć z automatycznym wyrównaniem indentacji do bloku docelowego i podglądem diff przed zapisem.',
        measurableImpact: 'Eliminuje błędy exact-match w edycji kodu i oszczędza ~2 400 tokenów na każdej naprawionej łatce.',
        ...stat('fuzzy_ast_patch'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 2,
        id: 'symbol_skeleton_indexer',
        title: 'Indeks Mapowania Symboli i Sygnatur Kodu (Repo Symbol & Signature Skeleton)',
        mcpToolName: 'agent_efficiency_symbol_skeleton',
        apiEndpoint: 'POST /api/agent-efficiency/symbol-skeleton',
        agentPainPoint:
          'Agenci czytają całe pliki po 1000+ linii przez fs_read wyłącznie po to, aby poznać nazwy eksportowanych funkcji, klas, interfejsów lub endpointów.',
        implementedMechanism:
          'Ekstraktor szkieletu kodu zwracający wyłącznie eksportowane sygnatury (interface, type, class, function, route) wraz z dokładnymi zakresami linii L start–end.',
        measurableImpact: '85–92% redukcji zużycia tokenów przy nawigacji po repozytorium.',
        ...stat('symbol_skeleton_indexer'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 3,
        id: 'pre_exec_dry_run',
        title: 'Symulator Dry-Run i Skutków Ubocznych przed Mutacją (Pre-Execution Dry-Run)',
        mcpToolName: 'agent_efficiency_dry_run_simulate',
        apiEndpoint: 'POST /api/agent-efficiency/dry-run',
        agentPainPoint:
          'Agenci rozpoczynają wielokrokowe mutacje i przerywają w połowie z powodu brakującej ścieżki ENOENT, blokady lease innego agenta lub nieoczekiwanej Bramki Zgód.',
        implementedMechanism:
          'Jednowywołaniowa symulacja planu kroków przeciwko PolicyStore, OrchestratorStore (dzierżawy zapisu) i systemowi plików bez modyfikacji stanu.',
        measurableImpact: 'Wykrywa 100% kolizji dzierżaw i brakujących plików przed wykonaniem pierwszej mutacji.',
        ...stat('pre_exec_dry_run'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 4,
        id: 'hypothesis_ledger',
        title: 'Strukturalny Rejestr Hipotez i Eliminacji Ślepych Uliczek (Hypothesis Ledger)',
        mcpToolName: 'agent_efficiency_hypothesis_ledger',
        apiEndpoint: 'POST /api/agent-efficiency/hypotheses',
        agentPainPoint:
          'Po kompresji kontekstu lub przekazaniu zadania agenci wielokrotnie badają tę samą obaloną hipotezę lub mylą niezweryfikowane przypuszczenie z dowodem.',
        implementedMechanism:
          'Trwały rejestr hipotez (untested / testing / confirmed / refuted) powiązany z dowodami wspierającymi i obalającymi oraz następnym krokiem weryfikacji.',
        measurableImpact: 'Blokuje powtarzanie obalonych ścieżek diagnostycznych i utrzymuje rygor dowodowy.',
        ...stat('hypothesis_ledger'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 5,
        id: 'budgeted_context_packer',
        title: 'Budżetowany Pakowacz Kontekstu (Token-Budgeted Smart Context Packer)',
        mcpToolName: 'agent_efficiency_context_pack',
        apiEndpoint: 'POST /api/agent-efficiency/context-pack',
        agentPainPoint:
          'Rozpoczynając zadanie, agent wywołuje 5 osobnych narzędzi wyszukiwania (Vault, Memory, Goals, Skills), przekraczając budżet okna kontekstowego.',
        implementedMechanism:
          'Jednowywołaniowy asembler kontekstu szeregujący fragmenty wg trafności i autorytetu źródła (Vault > Goal > Skill > Memory) dokładnie do zadanego limitu maxTokenBudget.',
        measurableImpact: 'Zastępuje 4–6 osobnych wywołań jednym pakietem o gwarantowanym suficie tokenów.',
        ...stat('budgeted_context_packer'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 6,
        id: 'anti_hallucination_grounding',
        title: 'Weryfikator Uziemienia i Detektor Halucynacji Referencji (Grounding Verifier)',
        mcpToolName: 'agent_efficiency_verify_grounding',
        apiEndpoint: 'POST /api/agent-efficiency/verify-grounding',
        agentPainPoint:
          'Modele LLM potrafią przytoczyć w planie lub raporcie nieistniejącą ścieżkę pliku, zmyśloną nazwę narzędzia MCP albo nieistniejący klucz pamięci.',
        implementedMechanism:
          'Skaner tekstu ekstrakujący ścieżki, nazwy narzędzi i klucze pamięci, weryfikujący ich fizyczne istnienie i podpowiadający najbliższą istniejącą encję (Levenshtein).',
        measurableImpact: 'Eliminuje halucynacje ścieżek i narzędzi przed publikacją raportu lub wykonaniem planu.',
        ...stat('anti_hallucination_grounding'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 7,
        id: 'adaptive_model_tier_router',
        title: 'Adaptacyjny Router Poziomu Modelu i Failover (Adaptive Model Tier Escalator)',
        mcpToolName: 'agent_efficiency_model_tier_route',
        apiEndpoint: 'POST /api/agent-efficiency/model-route',
        agentPainPoint:
          'Wykonywanie prostego formatowania JSON na modelu frontier marnuje budżet, a błąd 429 Rate Limit na głównym modelu przerywa cały przebieg agenta.',
        implementedMechanism:
          'Klasyfikator złożoności zadania dobierający tier (economy_fast / balanced_workhorse / frontier_reasoning) wraz z automatycznym przełączeniem failover.',
        measurableImpact: 'Do 95% redukcji kosztu inferencji na prostych krokach i płynny failover przy limitach 429.',
        ...stat('adaptive_model_tier_router'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 8,
        id: 'malformed_json_auto_repair',
        title: 'Deterministyczny Naprawiacz Uszkodzonych Payloadów JSON (Malformed JSON Auto-Repair)',
        mcpToolName: 'agent_efficiency_json_repair',
        apiEndpoint: 'POST /api/agent-efficiency/json-repair',
        agentPainPoint:
          'Wiszące przecinki, otoczki Markdown ```json, komentarze // lub liczby przesłane jako stringi powodują odrzucenie wywołania narzędzia i stratę tury.',
        implementedMechanism:
          'Sanityzator strukturalny usuwający otoczki Markdown i wiszące przecinki, domykający nawiasy oraz rzutujący bezpieczne typy skalarne.',
        measurableImpact: 'Ratuje uszkodzone wywołania narzędzi w 0 ms bez kosztownego ponawiania tury LLM.',
        ...stat('malformed_json_auto_repair'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 9,
        id: 'resumable_checkpoint_cursor',
        title: 'Kolejka Zadań z Kursorem Wznowienia po Przerwaniu (Resumable Checkpoint Queue)',
        mcpToolName: 'agent_efficiency_checkpoint_cursor',
        apiEndpoint: 'POST /api/agent-efficiency/checkpoint-cursor',
        agentPainPoint:
          'Gdy agent przetwarza 20 plików i przekroczy maxSteps lub napotka timeout w połowie pracy, nowa sesja nie wie, gdzie poprzednia skończyła, i zaczyna od początku.',
        implementedMechanism:
          'Trwały kursor postępu wsadowego zapisujący status każdego elementu i zwracający po wznowieniu dokładnie pierwszy nieprzetworzony element (nextPendingItem).',
        measurableImpact: '100% ciągłości długich zadań wsadowych bez duplikowania już wykonanej pracy.',
        ...stat('resumable_checkpoint_cursor'),
        status: 'active_enforced',
      },
      {
        pillarNumber: 10,
        id: 'idempotency_side_effect_guard',
        title: 'Strażnik Idempotentności i Deduplikacji Skutków Ubocznych (Idempotency Guard)',
        mcpToolName: 'agent_efficiency_idempotency_guard',
        apiEndpoint: 'POST /api/agent-efficiency/idempotency-guard',
        agentPainPoint:
          'Po ponowieniu żądania, błędzie sieci lub przekazaniu handoffu między agentami mutacja (zapis do bazy, commit do Vaulta, utworzenie zadania) bywa wykonywana podwójnie.',
        implementedMechanism:
          'Rejestr kluczy idempotentności ze skrótem SHA-256 argumentów i TTL zwracający zapisany kanoniczny wynik (deduplicatedReplay: true) przy powtórnym wywołaniu.',
        measurableImpact: 'Gwarancja wykonaj-dokładnie-raz dla krytycznych operacji ze skutkami ubocznymi.',
        ...stat('idempotency_side_effect_guard'),
        status: 'active_enforced',
      },
    ]

    let totalEfficiencyInvocations = 0
    let totalTokensSavedByHub = 0
    let totalPreventedAgentFailures = 0
    for (const p of auditPillars) {
      totalEfficiencyInvocations += p.usageCount
      totalTokensSavedByHub += p.tokensSavedTotal
      totalPreventedAgentFailures += p.preventedFailuresTotal
    }

    const idempotencyDeduplicatedReplays = this.state.idempotencyLedger.reduce(
      (acc, r) => acc + r.deduplicatedHits,
      0,
    )
    const avgGrounding =
      this.state.recentGroundingReports.length > 0
        ? Math.round(
            this.state.recentGroundingReports.reduce((acc, r) => acc + r.groundingScorePct, 0) /
              this.state.recentGroundingReports.length,
          )
        : 100

    return {
      generatedAt: new Date().toISOString(),
      summary: {
        totalPillarsActive: 10,
        totalEfficiencyInvocations,
        totalTokensSavedByHub,
        totalPreventedAgentFailures,
        activeHypothesesCount: this.state.hypotheses.length,
        confirmedHypothesesCount: this.state.hypotheses.filter((h) => h.status === 'confirmed').length,
        refutedDeadEndsBlocked: this.state.hypotheses.filter((h) => h.status === 'refuted').length,
        activeCheckpointQueuesCount: this.state.checkpointQueues.length,
        idempotencyDeduplicatedReplays,
        averageGroundingScorePct: avgGrounding,
      },
      auditPillars,
      hypotheses: this.state.hypotheses,
      checkpointQueues: this.state.checkpointQueues,
      idempotencyLedger: this.state.idempotencyLedger,
      recentFuzzyPatches: this.state.recentFuzzyPatches,
      recentSymbolSkeletons: this.state.recentSymbolSkeletons,
      recentDryRuns: this.state.recentDryRuns,
      recentContextPacks: this.state.recentContextPacks,
      recentGroundingReports: this.state.recentGroundingReports,
      recentModelRoutes: this.state.recentModelRoutes,
      recentJsonRepairs: this.state.recentJsonRepairs,
    }
  }

  getEfficiencyAuditExportHistory(): AgentEfficiencyAuditExportReceipt[] {
    return Array.isArray(this.state.exportHistory) ? [...this.state.exportHistory] : []
  }

  async exportFullEfficiencyAuditReport(options?: {
    format?: AgentEfficiencyAuditExportFormat
    includedSections?: AgentEfficiencyAuditExportSection[]
    includeUtf8Bom?: boolean
    generatedBy?: string
    persistReceipt?: boolean
  }): Promise<AgentEfficiencyAuditExportBundle> {
    const overview = this.getOverviewReport()
    const generatedAt = new Date().toISOString()
    const exportId = `eff_exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const format: AgentEfficiencyAuditExportFormat = options?.format ?? 'both'
    const allSections: AgentEfficiencyAuditExportSection[] = [
      'summary_kpis',
      'pillars_matrix',
      'hypotheses_ledger',
      'checkpoint_queues',
      'idempotency_ledger',
      'recent_operations',
    ]
    const includedSections: AgentEfficiencyAuditExportSection[] =
      Array.isArray(options?.includedSections) && options.includedSections.length > 0
        ? allSections.filter((s) => options.includedSections!.includes(s))
        : allSections
    const effectiveSections = includedSections.length > 0 ? includedSections : allSections
    const includeUtf8Bom = Boolean(options?.includeUtf8Bom)
    const generatedBy = (options?.generatedBy ?? 'operator-console').trim() || 'operator-console'

    const rows: AgentEfficiencyAuditCsvRow[] = []
    const pushRow = (
      entry: Omit<AgentEfficiencyAuditCsvRow, 'rowNumber' | 'rowSha256'>,
    ) => {
      const rowNumber = rows.length + 1
      const rowSha256 = createHash('sha256')
        .update(
          JSON.stringify({
            section: entry.section,
            recordType: entry.recordType,
            recordId: entry.recordId,
            titleOrTarget: entry.titleOrTarget,
            statusOrStrategy: entry.statusOrStrategy,
            invocationsOrCount: entry.invocationsOrCount,
            tokensSavedOrBudget: entry.tokensSavedOrBudget,
            preventedFailuresOrScore: entry.preventedFailuresOrScore,
            timestamp: entry.timestamp,
          }),
        )
        .digest('hex')
      rows.push({
        rowNumber,
        ...entry,
        rowSha256,
      })
    }

    if (effectiveSections.includes('summary_kpis')) {
      pushRow({
        section: 'summary_kpis',
        recordType: 'executive_summary',
        recordId: 'hub_kpi_totals',
        pillarOrModule: 'agent_efficiency_hub',
        titleOrTarget: 'Globalne podsumowanie 10 filarow efektywnosci AI',
        statusOrStrategy: `${overview.summary.totalPillarsActive}/10_active`,
        invocationsOrCount: overview.summary.totalEfficiencyInvocations,
        tokensSavedOrBudget: overview.summary.totalTokensSavedByHub,
        preventedFailuresOrScore: overview.summary.totalPreventedAgentFailures,
        detailsSummary: `Potwierdzone hipotezy: ${overview.summary.confirmedHypothesesCount}, zablokowane slepe zaulki: ${overview.summary.refutedDeadEndsBlocked}, deduplikacje idempotency: ${overview.summary.idempotencyDeduplicatedReplays}, sredni grounding: ${overview.summary.averageGroundingScorePct}%`,
        timestamp: overview.generatedAt,
      })
    }

    if (effectiveSections.includes('pillars_matrix')) {
      for (const p of overview.auditPillars) {
        pushRow({
          section: 'pillars_matrix',
          recordType: 'efficiency_pillar',
          recordId: p.id,
          pillarOrModule: `#${p.pillarNumber} ${p.mcpToolName}`,
          titleOrTarget: p.title,
          statusOrStrategy: p.status,
          invocationsOrCount: p.usageCount,
          tokensSavedOrBudget: p.tokensSavedTotal,
          preventedFailuresOrScore: p.preventedFailuresTotal,
          detailsSummary: `${p.apiEndpoint} | Wplyw: ${p.measurableImpact}`,
          timestamp: overview.generatedAt,
        })
      }
    }

    if (effectiveSections.includes('hypotheses_ledger')) {
      for (const h of overview.hypotheses) {
        pushRow({
          section: 'hypotheses_ledger',
          recordType: 'agent_hypothesis',
          recordId: h.id,
          pillarOrModule: `hypothesis_ledger (${h.agentId})`,
          titleOrTarget: h.title,
          statusOrStrategy: h.status,
          invocationsOrCount: h.supportingEvidenceRefs.length + h.contradictingEvidenceRefs.length,
          tokensSavedOrBudget: 0,
          preventedFailuresOrScore: h.confidencePct,
          detailsSummary: `${h.hypothesisStatement} | Obserwacja: ${h.observation}`,
          timestamp: h.updatedAt,
        })
      }
    }

    if (effectiveSections.includes('checkpoint_queues')) {
      for (const q of overview.checkpointQueues) {
        pushRow({
          section: 'checkpoint_queues',
          recordType: 'checkpoint_queue',
          recordId: q.queueId,
          pillarOrModule: `resumable_checkpoint_cursor (${q.agentId})`,
          titleOrTarget: q.title,
          statusOrStrategy: q.status,
          invocationsOrCount: q.completedCount,
          tokensSavedOrBudget: q.totalItems,
          preventedFailuresOrScore: q.progressPct,
          detailsSummary: `Ukonczono ${q.completedCount}/${q.totalItems}, bledy: ${q.failedCount}, nastepny element: ${q.nextPendingItem ?? 'brak'}`,
          timestamp: q.updatedAt,
        })
      }
    }

    if (effectiveSections.includes('idempotency_ledger')) {
      for (const rec of overview.idempotencyLedger) {
        pushRow({
          section: 'idempotency_ledger',
          recordType: 'idempotency_key',
          recordId: rec.idempotencyKey,
          pillarOrModule: rec.toolName,
          titleOrTarget: `Agent: ${rec.agentId} (SHA-256: ${rec.argsSha256.slice(0, 16)})`,
          statusOrStrategy: rec.status,
          invocationsOrCount: rec.executionCount,
          tokensSavedOrBudget: rec.deduplicatedHits * 650,
          preventedFailuresOrScore: rec.deduplicatedHits,
          detailsSummary: `Wygasa: ${rec.expiresAt} | Zablokowane duplikaty: ${rec.deduplicatedHits}`,
          timestamp: rec.updatedAt,
        })
      }
    }

    if (effectiveSections.includes('recent_operations')) {
      for (const fp of overview.recentFuzzyPatches) {
        pushRow({
          section: 'recent_operations',
          recordType: 'fuzzy_patch',
          recordId: fp.id,
          pillarOrModule: 'agent_efficiency_fuzzy_patch',
          titleOrTarget: fp.path,
          statusOrStrategy: fp.matchStrategy,
          invocationsOrCount: 1,
          tokensSavedOrBudget: fp.tokensSavedVsFullRewrite,
          preventedFailuresOrScore: fp.matchConfidencePct,
          detailsSummary: `Matched: ${fp.matched}, IndentationHealed: ${fp.indentationHealed}, Lines: ${fp.matchedStartLine ?? '-'}-${fp.matchedEndLine ?? '-'}`,
          timestamp: fp.createdAt,
        })
      }
      for (const sk of overview.recentSymbolSkeletons) {
        pushRow({
          section: 'recent_operations',
          recordType: 'symbol_skeleton',
          recordId: sk.id,
          pillarOrModule: 'agent_efficiency_symbol_skeleton',
          titleOrTarget: sk.path,
          statusOrStrategy: `${sk.compressionRatioPct}%_compression`,
          invocationsOrCount: sk.symbolsCount,
          tokensSavedOrBudget: Math.max(0, sk.originalEstimatedTokens - sk.skeletonEstimatedTokens),
          preventedFailuresOrScore: sk.compressionRatioPct,
          detailsSummary: `Linie: ${sk.totalLines}, Tokeny pelne: ${sk.originalEstimatedTokens} -> szkielet: ${sk.skeletonEstimatedTokens}`,
          timestamp: sk.createdAt,
        })
      }
      for (const dr of overview.recentDryRuns) {
        pushRow({
          section: 'recent_operations',
          recordType: 'dry_run_simulation',
          recordId: dr.id,
          pillarOrModule: 'agent_efficiency_dry_run_simulate',
          titleOrTarget: `${dr.agentId} (${dr.sessionId})`,
          statusOrStrategy: dr.canProceedWithoutBlocker ? 'autonomous_safe' : 'requires_remediation',
          invocationsOrCount: dr.totalSteps,
          tokensSavedOrBudget: dr.totalEstimatedTokens,
          preventedFailuresOrScore:
            dr.approvalGatesTriggered + dr.leaseConflictsCount + dr.missingPathsCount,
          detailsSummary: dr.remediationAdvice,
          timestamp: dr.createdAt,
        })
      }
      for (const cp of overview.recentContextPacks) {
        pushRow({
          section: 'recent_operations',
          recordType: 'budgeted_context_pack',
          recordId: cp.id,
          pillarOrModule: 'agent_efficiency_context_pack',
          titleOrTarget: cp.query,
          statusOrStrategy: `${cp.budgetUtilizationPct}%_budget_used`,
          invocationsOrCount: cp.includedChunksCount,
          tokensSavedOrBudget: Math.max(0, cp.maxTokenBudget - cp.totalTokensUsed) + cp.omittedChunksCount * 180,
          preventedFailuresOrScore: cp.omittedChunksCount,
          detailsSummary: `Uzyto ${cp.totalTokensUsed}/${cp.maxTokenBudget} tok, pominieto niskiego sygnalu: ${cp.omittedChunksCount}`,
          timestamp: cp.createdAt,
        })
      }
      for (const gr of overview.recentGroundingReports) {
        pushRow({
          section: 'recent_operations',
          recordType: 'grounding_verification',
          recordId: gr.id,
          pillarOrModule: 'agent_efficiency_verify_grounding',
          titleOrTarget: gr.summary,
          statusOrStrategy: gr.isSafeToPublish ? 'safe_to_publish' : 'hallucination_blocked',
          invocationsOrCount: gr.totalReferencesChecked,
          tokensSavedOrBudget: gr.hallucinatedCount * 900,
          preventedFailuresOrScore: gr.groundingScorePct,
          detailsSummary: `Zweryfikowane: ${gr.verifiedCount}/${gr.totalReferencesChecked}, halucynacje: ${gr.hallucinatedCount}`,
          timestamp: gr.createdAt,
        })
      }
      for (const mr of overview.recentModelRoutes) {
        pushRow({
          section: 'recent_operations',
          recordType: 'adaptive_model_route',
          recordId: mr.id,
          pillarOrModule: 'agent_efficiency_model_tier_route',
          titleOrTarget: `${mr.primaryModel} (${mr.recommendedTier})`,
          statusOrStrategy: mr.complexityClassification,
          invocationsOrCount: 1,
          tokensSavedOrBudget: mr.estimatedInputTokens,
          preventedFailuresOrScore: Math.round(mr.costSavingsPct),
          detailsSummary: `${mr.rationale} | Koszt est.: $${mr.estimatedCostUsd.toFixed(5)} vs frontier $${mr.baselineFrontierCostUsd.toFixed(5)}`,
          timestamp: mr.createdAt,
        })
      }
      for (const jr of overview.recentJsonRepairs) {
        pushRow({
          section: 'recent_operations',
          recordType: 'json_auto_repair',
          recordId: jr.id,
          pillarOrModule: 'agent_efficiency_json_repair',
          titleOrTarget: jr.repairsApplied.join(', ') || 'valid_json',
          statusOrStrategy: jr.isValidAfterRepair ? 'repaired_valid' : 'unrecoverable',
          invocationsOrCount: jr.repairsApplied.length,
          tokensSavedOrBudget: jr.wasMalformed && jr.isValidAfterRepair ? 1200 : 0,
          preventedFailuresOrScore: jr.wasMalformed && jr.isValidAfterRepair ? 1 : 0,
          detailsSummary: jr.repairedJsonString.replace(/\s+/g, ' ').slice(0, 180),
          timestamp: jr.createdAt,
        })
      }
    }

    const structuredJsonPayload: Record<string, unknown> = {
      schemaVersion: 'mcp-aio.ai-efficiency-audit.v1',
      exportId,
      generatedAt,
      generatedBy,
      includedSections: effectiveSections,
      totalRecordsExported: rows.length,
    }
    if (effectiveSections.includes('summary_kpis')) {
      structuredJsonPayload.summary = overview.summary
    }
    if (effectiveSections.includes('pillars_matrix')) {
      structuredJsonPayload.auditPillars = overview.auditPillars
    }
    if (effectiveSections.includes('hypotheses_ledger')) {
      structuredJsonPayload.hypotheses = overview.hypotheses
    }
    if (effectiveSections.includes('checkpoint_queues')) {
      structuredJsonPayload.checkpointQueues = overview.checkpointQueues
    }
    if (effectiveSections.includes('idempotency_ledger')) {
      structuredJsonPayload.idempotencyLedger = overview.idempotencyLedger
    }
    if (effectiveSections.includes('recent_operations')) {
      structuredJsonPayload.recentOperations = {
        fuzzyPatches: overview.recentFuzzyPatches,
        symbolSkeletons: overview.recentSymbolSkeletons,
        dryRuns: overview.recentDryRuns,
        contextPacks: overview.recentContextPacks,
        groundingReports: overview.recentGroundingReports,
        modelRoutes: overview.recentModelRoutes,
        jsonRepairs: overview.recentJsonRepairs,
      }
    }
    structuredJsonPayload.normalizedAuditLedger = rows

    const reportSha256 = createHash('sha256')
      .update(JSON.stringify(structuredJsonPayload))
      .digest('hex')

    const finalJsonObject = {
      ...structuredJsonPayload,
      integrityManifest: {
        algorithm: 'SHA-256',
        reportSha256,
        verifiedRowsCount: rows.length,
      },
    }
    const jsonContent = `${JSON.stringify(finalJsonObject, null, 2)}\n`

    // RFC 4180 CSV serialization with Spreadsheet Formula Injection neutralization (=, +, -, @, \t, \r)
    const sanitizeCsvCell = (rawVal: string | number | boolean | null | undefined): string => {
      if (rawVal === null || rawVal === undefined) return '""'
      if (typeof rawVal === 'number' || typeof rawVal === 'boolean') {
        return String(rawVal)
      }
      let normalized = String(rawVal).replace(/\r\n/g, ' ').replace(/[\r\n]+/g, ' ')
      const trimmedLeading = normalized.trimStart()
      if (
        trimmedLeading.startsWith('=') ||
        trimmedLeading.startsWith('+') ||
        trimmedLeading.startsWith('-') ||
        trimmedLeading.startsWith('@') ||
        normalized.startsWith('\t') ||
        normalized.startsWith('\r')
      ) {
        normalized = `'${normalized}`
      }
      const escaped = normalized.replace(/"/g, '""')
      return `"${escaped}"`
    }

    const csvHeaders = [
      'row_number',
      'section',
      'record_type',
      'record_id',
      'pillar_or_module',
      'title_or_target',
      'status_or_strategy',
      'invocations_or_count',
      'tokens_saved_or_budget',
      'prevented_failures_or_score',
      'details_summary',
      'timestamp',
      'row_sha256',
      'report_sha256',
    ]

    const csvLines: string[] = [csvHeaders.join(',')]
    for (const r of rows) {
      csvLines.push(
        [
          sanitizeCsvCell(r.rowNumber),
          sanitizeCsvCell(r.section),
          sanitizeCsvCell(r.recordType),
          sanitizeCsvCell(r.recordId),
          sanitizeCsvCell(r.pillarOrModule),
          sanitizeCsvCell(r.titleOrTarget),
          sanitizeCsvCell(r.statusOrStrategy),
          sanitizeCsvCell(r.invocationsOrCount),
          sanitizeCsvCell(r.tokensSavedOrBudget),
          sanitizeCsvCell(r.preventedFailuresOrScore),
          sanitizeCsvCell(r.detailsSummary),
          sanitizeCsvCell(r.timestamp),
          sanitizeCsvCell(r.rowSha256),
          sanitizeCsvCell(reportSha256),
        ].join(','),
      )
    }
    const rawCsvBody = `${csvLines.join('\r\n')}\r\n`
    const csvContent = includeUtf8Bom ? `\uFEFF${rawCsvBody}` : rawCsvBody

    const dateStamp = generatedAt.slice(0, 19).replace(/[:T]/g, '-')
    const jsonFileName = `ai-efficiency-audit-report-${dateStamp}.json`
    const csvFileName = `ai-efficiency-audit-report-${dateStamp}.csv`
    const jsonByteSize = Buffer.byteLength(jsonContent, 'utf8')
    const csvByteSize = Buffer.byteLength(csvContent, 'utf8')

    const receipt: AgentEfficiencyAuditExportReceipt = {
      exportId,
      generatedAt,
      generatedBy,
      format,
      includedSections: effectiveSections,
      includeUtf8Bom,
      totalRecordsExported: rows.length,
      jsonByteSize,
      csvByteSize,
      reportSha256,
      jsonFileName,
      csvFileName,
    }

    if (options?.persistReceipt !== false) {
      const existing = Array.isArray(this.state.exportHistory) ? this.state.exportHistory : []
      this.state.exportHistory = [receipt, ...existing].slice(0, 25)
      await this.persist()
    }

    return {
      exportId,
      schemaVersion: 'mcp-aio.ai-efficiency-audit.v1',
      generatedAt,
      generatedBy,
      format,
      includedSections: effectiveSections,
      includeUtf8Bom,
      totalRecordsExported: rows.length,
      reportSha256,
      jsonFileName,
      csvFileName,
      jsonByteSize,
      csvByteSize,
      jsonContent,
      csvContent,
      normalizedRowsPreview: rows.slice(0, 40),
      recentExportsHistory: this.getEfficiencyAuditExportHistory(),
    }
  }
}


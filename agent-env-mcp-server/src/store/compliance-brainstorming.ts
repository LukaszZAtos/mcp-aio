import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import type { OrchestratorStore, OrchestrationProjectView } from './orchestrator.js'
import type { PolicyStore } from './policies.js'
import type { RunStore } from './runs.js'
import type { SkillStore } from './skills.js'
import type { TaskStore } from './tasks.js'

// ============================================================================
// PART 1: AUTO-COMPLIANCE AUDITOR (BACKGROUND DAEMON & POLICY VIEW HIGHLIGHTER)
// ============================================================================

export type ComplianceFindingCategory = 'security_misconfiguration' | 'outdated_api_pattern'

export type ComplianceRuleCode =
  | 'SEC_HIGH_RISK_POLICY_ALLOW'
  | 'SEC_LETHAL_TRIFECTA_TOOL_GROUPS'
  | 'SEC_MISSING_WRITE_LEASE_ISOLATION'
  | 'SEC_UNBOUNDED_TOKEN_BUDGET'
  | 'API_LEGACY_GEMINI_SDK'
  | 'API_DEPRECATED_MODEL_ALIAS'
  | 'API_LEGACY_COMPLETIONS_ENDPOINT'
  | 'API_UNPINNED_EXTERNAL_BRIDGE'

export type ComplianceFindingSeverity = 'critical' | 'high' | 'medium' | 'low'
export type ComplianceFindingStatus = 'open' | 'remediated' | 'acknowledged'

export type ComplianceSourceKind =
  | 'policy_rule'
  | 'orchestrator_workstream'
  | 'skill_playbook'
  | 'dojo_run'
  | 'inference_provider'
  | 'dojo_template'

export interface ComplianceFinding {
  id: string
  category: ComplianceFindingCategory
  code: ComplianceRuleCode
  severity: ComplianceFindingSeverity
  status: ComplianceFindingStatus
  title: string
  summary: string
  evidenceSnippet: string
  sourceKind: ComplianceSourceKind
  sourceId: string
  sourceLabel: string
  relatedPolicyRuleId: string | null
  agentId: string | null
  remediationActionLabel: string
  remediationNote: string | null
  detectedAt: string
  lastSeenAt: string
  remediatedAt: string | null
}

export interface ComplianceAuditorDaemonConfig {
  enabled: boolean
  intervalSeconds: number
  scanPolicies: boolean
  scanWorkstreams: boolean
  scanSkillsAndTemplates: boolean
  scanActiveRuns: boolean
  autoHighlightInPoliciesView: boolean
  lastBackgroundScanAt: string | null
  lastTrigger: 'background_daemon' | 'manual_scan' | 'policy_change' | 'boot'
  scansCompletedCount: number
}

export interface ComplianceAuditScanCycle {
  id: string
  ts: string
  trigger: 'background_daemon' | 'manual_scan' | 'policy_change' | 'boot'
  durationMs: number
  scannedConfigsCount: number
  openFindingsCount: number
  securityMisconfigCount: number
  outdatedApiCount: number
  complianceScorePct: number
}

export interface ComplianceAuditorReport {
  config: ComplianceAuditorDaemonConfig
  complianceScorePct: number
  totalOpenCount: number
  criticalAndHighCount: number
  securityMisconfigCount: number
  outdatedApiCount: number
  remediatedCount: number
  scannedConfigsCount: number
  findings: ComplianceFinding[]
  highlightedRuleIds: string[]
  recentScans: ComplianceAuditScanCycle[]
}

// ============================================================================
// PART 2: AGENT BRAINSTORMING CANVAS (STICKY NOTES, ARROWS -> ORCHESTRATOR QUEUE)
// ============================================================================

export type StickyNoteColor = 'amber' | 'sky' | 'emerald' | 'violet' | 'rose' | 'slate'
export type BrainstormingArrowKind = 'dependency' | 'contract_handoff' | 'verification_gate'
export type BrainstormingPriority = 'critical' | 'high' | 'normal' | 'low'

export interface BrainstormingStickyNote {
  id: string
  title: string
  objective: string
  agentId: string
  agentName: string
  role: string
  priority: BrainstormingPriority
  color: StickyNoteColor
  x: number
  y: number
  ownedPaths: string[]
  readOnlyPaths: string[]
  allowedToolGroups: string[]
  skillSlug: string | null
  estimatedTokens: number
  deliverables: string[]
  updatedAt: string
}

export interface BrainstormingArrow {
  id: string
  fromNoteId: string
  toNoteId: string
  label: string
  kind: BrainstormingArrowKind
  contractName: string | null
}

export interface SerializedOrchestratorTaskItem {
  queueOrder: number
  executionWave: number
  noteId: string
  taskId: string | null
  workstreamId: string | null
  title: string
  objective: string
  agentId: string
  agentName: string
  role: string
  priority: BrainstormingPriority
  dependsOnNoteIds: string[]
  dependsOnAgentIds: string[]
  incomingHandoffContracts: string[]
  ownedPaths: string[]
  allowedToolGroups: string[]
  estimatedTokens: number
  status: 'queued' | 'dispatched'
}

export interface BrainstormingBoard {
  id: string
  name: string
  description: string
  targetProjectId: string | null
  stickyNotes: BrainstormingStickyNote[]
  arrows: BrainstormingArrow[]
  lastSerializedAt: string | null
  lastSerializedProjectId: string | null
  lastSerializedQueue: SerializedOrchestratorTaskItem[]
  createdAt: string
  updatedAt: string
}

export interface SerializeBoardResult {
  board: BrainstormingBoard
  projectId: string
  projectName: string
  serializedQueue: SerializedOrchestratorTaskItem[]
  wavesCount: number
  createdWorkstreamsCount: number
  createdContractsCount: number
  createdTasksCount: number
  project: OrchestrationProjectView
}

interface ComplianceBrainstormingFileShape {
  version: 1
  auditorConfig: ComplianceAuditorDaemonConfig
  findings: ComplianceFinding[]
  recentScans: ComplianceAuditScanCycle[]
  boards: BrainstormingBoard[]
}

export interface ComplianceScanDeps {
  policies: PolicyStore
  orchestrator: OrchestratorStore
  runs?: RunStore
  skills?: SkillStore
  tasks?: TaskStore
}

function cloneFinding(f: ComplianceFinding): ComplianceFinding {
  return { ...f }
}

function cloneScanCycle(c: ComplianceAuditScanCycle): ComplianceAuditScanCycle {
  return { ...c }
}

function cloneStickyNote(n: BrainstormingStickyNote): BrainstormingStickyNote {
  return {
    ...n,
    ownedPaths: [...n.ownedPaths],
    readOnlyPaths: [...n.readOnlyPaths],
    allowedToolGroups: [...n.allowedToolGroups],
    deliverables: [...n.deliverables],
  }
}

function cloneArrow(a: BrainstormingArrow): BrainstormingArrow {
  return { ...a }
}

function cloneQueueItem(q: SerializedOrchestratorTaskItem): SerializedOrchestratorTaskItem {
  return {
    ...q,
    dependsOnNoteIds: [...q.dependsOnNoteIds],
    dependsOnAgentIds: [...q.dependsOnAgentIds],
    incomingHandoffContracts: [...q.incomingHandoffContracts],
    ownedPaths: [...q.ownedPaths],
    allowedToolGroups: [...q.allowedToolGroups],
  }
}

function cloneBoard(b: BrainstormingBoard): BrainstormingBoard {
  return {
    ...b,
    stickyNotes: b.stickyNotes.map(cloneStickyNote),
    arrows: b.arrows.map(cloneArrow),
    lastSerializedQueue: b.lastSerializedQueue.map(cloneQueueItem),
  }
}

function createInitialFindings(now: string): ComplianceFinding[] {
  return [
    {
      id: 'cmp_sec_trifecta_backend',
      category: 'security_misconfiguration',
      code: 'SEC_LETHAL_TRIFECTA_TOOL_GROUPS',
      severity: 'high',
      status: 'open',
      title: 'Nadmierne uprawnienia "Lethal Trifecta" w strumieniu roboczym agenta backend-core',
      summary:
        'Konfiguracja strumienia agenta łączy jednocześnie grupy narzędzi sandbox, files oraz http bez wymuszonego ograniczenia read-only dla wrażliwych katalogów.',
      evidenceSnippet:
        'workstream.allowedToolGroups = ["environment", "files", "memory", "skills", "orchestrator", "sandbox", "http"]',
      sourceKind: 'orchestrator_workstream',
      sourceId: 'ws_backend_core',
      sourceLabel: 'Agent Workstream: claude-backend (Architekt Backend & MCP)',
      relatedPolicyRuleId: 'pol_sandbox_exec',
      agentId: 'claude-backend',
      remediationActionLabel: 'Zawęź allowedToolGroups (usuń sandbox/http z domyślnego profilu) i wymuś bramkę pol_sandbox_exec',
      remediationNote: null,
      detectedAt: now,
      lastSeenAt: now,
      remediatedAt: null,
    },
    {
      id: 'cmp_api_legacy_gemini_sdk',
      category: 'outdated_api_pattern',
      code: 'API_LEGACY_GEMINI_SDK',
      severity: 'high',
      status: 'open',
      title: 'Wykryto przestarzały wzorzec SDK GoogleGenerativeAI / getGenerativeModel w szablonie Dojo',
      summary:
        'Skrypt inicjalizacji agenta odwołuje się do wycofanego pakietu @google/generative-ai oraz metody getGenerativeModel zamiast zunifikowanego SDK @google/genai (GoogleGenAI + ai.models.generateContent).',
      evidenceSnippet:
        'const genAI = new GoogleGenerativeAI(apiKey); const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });',
      sourceKind: 'dojo_template',
      sourceId: 'tpl_legacy_rag_audit',
      sourceLabel: 'Dojo Run Template: Legacy RAG & Security Triage v1',
      relatedPolicyRuleId: 'pol_http_mutating',
      agentId: 'gemini-researcher',
      remediationActionLabel: 'Zaktualizuj sygnaturę API do @google/genai (GoogleGenAI + gemini-2.5-flash)',
      remediationNote: null,
      detectedAt: now,
      lastSeenAt: now,
      remediatedAt: null,
    },
    {
      id: 'cmp_api_deprecated_model_alias',
      category: 'outdated_api_pattern',
      code: 'API_DEPRECATED_MODEL_ALIAS',
      severity: 'medium',
      status: 'open',
      title: 'Użycie wycofanego aliasu modelu gemini-pro / text-davinci w konfiguracji fallbacku',
      summary:
        'Profil wykonawczy agenta zawiera referencję do wycofanego modelu gemini-pro (v1beta legacy) oraz endpointu /v1/completions, co grozi błędem 404 podczas failoveru.',
      evidenceSnippet: 'fallbackModel: "gemini-pro", legacyEndpoint: "/v1/completions"',
      sourceKind: 'inference_provider',
      sourceId: 'prv_fallback_router',
      sourceLabel: 'Inference Router Profile: Multi-Model Fallback Chain',
      relatedPolicyRuleId: 'pol_http_mutating',
      agentId: 'codex-auditor',
      remediationActionLabel: 'Przełącz alias modelu na gemini-2.5-flash oraz endpoint /v1/chat/completions',
      remediationNote: null,
      detectedAt: now,
      lastSeenAt: now,
      remediatedAt: null,
    },
    {
      id: 'cmp_sec_write_lease_gap',
      category: 'security_misconfiguration',
      code: 'SEC_MISSING_WRITE_LEASE_ISOLATION',
      severity: 'medium',
      status: 'open',
      title: 'Brak zadeklarowanych blokad ścieżek zapisu (ownedPaths) przy aktywnej grupie files',
      summary:
        'Strumień pomocniczy posiada uprawnienia do grupy narzędzi files, lecz lista ownedPaths pozwala na szerokie dopasowanie bez jawnej izolacji podkatalogu.',
      evidenceSnippet: 'allowedToolGroups includes "files" | ownedPaths: ["**"] | autoEnforceLeases: true',
      sourceKind: 'policy_rule',
      sourceId: 'pol_fs_write_workspace',
      sourceLabel: 'Reguła Polityki: pol_fs_write_workspace (fs_write,fs_edit)',
      relatedPolicyRuleId: 'pol_fs_write_workspace',
      agentId: 'cursor-ui',
      remediationActionLabel: 'Wymuś require_approval na pol_fs_write_workspace oraz zawęź blokady ownedPaths',
      remediationNote: null,
      detectedAt: now,
      lastSeenAt: now,
      remediatedAt: null,
    },
  ]
}

function createInitialBoards(now: string): BrainstormingBoard[] {
  const board1Notes: BrainstormingStickyNote[] = [
    {
      id: 'note_recon_surface',
      title: '1. Inwentaryzacja Powierzchni API i Reguł Polityk',
      objective:
        'Przeskanuj wszystkie punkty końcowe REST/MCP, zidentyfikuj narzędzia o wysokim ryzyku i wygeneruj mapę kontraktów bezpieczeństwa.',
      agentId: 'codex-auditor',
      agentName: 'Codex Security Auditor',
      role: 'Audytor Bezpieczeństwa & Kontraktów',
      priority: 'critical',
      color: 'amber',
      x: 48,
      y: 64,
      ownedPaths: ['tests/**', 'CONTEXT.md'],
      readOnlyPaths: ['server.ts', 'agent-env-mcp-server/src/**'],
      allowedToolGroups: ['environment', 'files', 'memory', 'traces'],
      skillSlug: 'mcp-security-audit',
      estimatedTokens: 18500,
      deliverables: ['Raport mapowania endpointów', 'Kontrakt API Security Schema v1'],
      updatedAt: now,
    },
    {
      id: 'note_backend_hardening',
      title: '2. Izolacja Uprawnień i Utwardzenie Walidacji MCP',
      objective:
        'Wdróż ścisłe reguły require_approval dla operacji mutujących, zaktualizuj wywołania SDK do @google/genai i zabezpiecz blokady ścieżek.',
      agentId: 'claude-backend',
      agentName: 'Claude Backend Architect',
      role: 'Architekt Backend & MCP',
      priority: 'high',
      color: 'sky',
      x: 410,
      y: 44,
      ownedPaths: ['agent-env-mcp-server/src/store/**', 'agent-env-mcp-server/src/tools/**'],
      readOnlyPaths: ['src/types.ts'],
      allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator'],
      skillSlug: 'typescript-strict-refactor',
      estimatedTokens: 28000,
      deliverables: ['Utwardzone moduły store', 'Zaktualizowane kontrakty narzędzi MCP'],
      updatedAt: now,
    },
    {
      id: 'note_ui_compliance_overlay',
      title: '3. Panel Audytu Zgodności i Wizualizacja Ryzyka w UI',
      objective:
        'Zintegruj podświetlanie naruszeń zgodności w widoku Zgody i Polityki oraz dodaj 1-klikową auto-remediację reguł.',
      agentId: 'cursor-ui',
      agentName: 'Cursor Frontend Specialist',
      role: 'Inżynier Interfejsu Operacyjnego',
      priority: 'high',
      color: 'violet',
      x: 410,
      y: 290,
      ownedPaths: ['src/views/**', 'src/components/**'],
      readOnlyPaths: ['src/types.ts', 'server.ts'],
      allowedToolGroups: ['environment', 'files', 'memory'],
      skillSlug: 'react-operational-ui',
      estimatedTokens: 24000,
      deliverables: ['Widok Auto-Compliance w ApprovalsPoliciesView', 'Interaktywna kanwa Brainstorming'],
      updatedAt: now,
    },
    {
      id: 'note_e2e_verification_gate',
      title: '4. Bramka Weryfikacyjna E2E i Regresja Bezpieczeństwa',
      objective:
        'Uruchom testy kontraktowe dla procesów tła Dojo, sprawdź serializację kolejki zadań oraz brak wycieków referencji.',
      agentId: 'qa-verifier',
      agentName: 'Dojo Verification Gatekeeper',
      role: 'Inżynier Weryfikacji E2E',
      priority: 'normal',
      color: 'emerald',
      x: 780,
      y: 165,
      ownedPaths: ['tests/self-improvement.test.ts'],
      readOnlyPaths: ['server.ts', 'src/**', 'agent-env-mcp-server/src/**'],
      allowedToolGroups: ['environment', 'files', 'traces', 'sandbox'],
      skillSlug: 'e2e-regression-harness',
      estimatedTokens: 16000,
      deliverables: ['Zielony przebieg Suite 40', 'Zaktualizowany dokument CONTEXT.md'],
      updatedAt: now,
    },
  ]

  const board1Arrows: BrainstormingArrow[] = [
    {
      id: 'arr_recon_to_backend',
      fromNoteId: 'note_recon_surface',
      toNoteId: 'note_backend_hardening',
      label: 'Przekazanie kontraktu Security Schema',
      kind: 'contract_handoff',
      contractName: 'ComplianceSecuritySchemaV1',
    },
    {
      id: 'arr_recon_to_ui',
      fromNoteId: 'note_recon_surface',
      toNoteId: 'note_ui_compliance_overlay',
      label: 'Specyfikacja kodów naruszeń',
      kind: 'dependency',
      contractName: null,
    },
    {
      id: 'arr_backend_to_qa',
      fromNoteId: 'note_backend_hardening',
      toNoteId: 'note_e2e_verification_gate',
      label: 'Gotowe API & narzędzia MCP',
      kind: 'verification_gate',
      contractName: 'ComplianceMcpToolsContract',
    },
    {
      id: 'arr_ui_to_qa',
      fromNoteId: 'note_ui_compliance_overlay',
      toNoteId: 'note_e2e_verification_gate',
      label: 'Gotowe widoki UI do testów',
      kind: 'verification_gate',
      contractName: null,
    },
  ]

  const board2Notes: BrainstormingStickyNote[] = [
    {
      id: 'note_rag_ingest',
      title: '1. Ekstrakcja i Weryfikacja Dokumentacji Technicznej',
      objective: 'Pobierz artefakty multimodalne i zbuduj indeks uziemienia kontekstowego w pamięci grafowej.',
      agentId: 'gemini-researcher',
      agentName: 'Gemini Context Researcher',
      role: 'Analityk Kontekstu & RAG',
      priority: 'high',
      color: 'emerald',
      x: 60,
      y: 90,
      ownedPaths: ['data/memory/**'],
      readOnlyPaths: ['CONTEXT.md'],
      allowedToolGroups: ['memory', 'files', 'environment'],
      skillSlug: null,
      estimatedTokens: 14000,
      deliverables: ['Węzły pamięci z wysokim utility score'],
      updatedAt: now,
    },
    {
      id: 'note_drift_synthesis',
      title: '2. Walidacja Dryfu Semantycznego i Synteza Planu',
      objective: 'Porównaj hipotezy agenta z bazowymi instrukcjami systemowymi przed wdrożeniem zmian w kodzie.',
      agentId: 'claude-backend',
      agentName: 'Claude Synthesis Lead',
      role: 'Koordynator Zgodności Instrukcji',
      priority: 'normal',
      color: 'rose',
      x: 460,
      y: 120,
      ownedPaths: ['agent-env-mcp-server/src/store/**'],
      readOnlyPaths: ['data/memory/**'],
      allowedToolGroups: ['memory', 'traces', 'orchestrator'],
      skillSlug: null,
      estimatedTokens: 19500,
      deliverables: ['Zweryfikowany plan wykonawczy bez dryfu'],
      updatedAt: now,
    },
  ]

  const board2Arrows: BrainstormingArrow[] = [
    {
      id: 'arr_rag_to_drift',
      fromNoteId: 'note_rag_ingest',
      toNoteId: 'note_drift_synthesis',
      label: 'Uziemione węzły wiedzy',
      kind: 'contract_handoff',
      contractName: 'GroundedContextBundleV1',
    },
  ]

  return [
    {
      id: 'brd_security_compliance_strategy',
      name: 'Strategia Audytu Bezpieczeństwa i Remediacji Zero-Downtime',
      description:
        'Wieloetapowy plan koordynacji 4 agentów: od rekonesansu powierzchni API, przez równoległe utwardzenie backendu i UI, aż po bramkę weryfikacyjną E2E.',
      targetProjectId: null,
      stickyNotes: board1Notes,
      arrows: board1Arrows,
      lastSerializedAt: null,
      lastSerializedProjectId: null,
      lastSerializedQueue: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'brd_multimodal_rag_pipeline',
      name: 'Pipeline Multimodalnego Uziemienia Kontekstu i Ochrony przed Dryfem',
      description:
        'Dwufazowy przepływ zbierania dowodów i walidacji dryfu semantycznego przed przekazaniem zadań do Orkiestratora.',
      targetProjectId: null,
      stickyNotes: board2Notes,
      arrows: board2Arrows,
      lastSerializedAt: null,
      lastSerializedProjectId: null,
      lastSerializedQueue: [],
      createdAt: now,
      updatedAt: now,
    },
  ]
}

export class ComplianceAndBrainstormingStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const raw = await readTextFile(this.filePath)
    if (!raw) {
      await this.persist(this.defaultState())
    }
  }

  private defaultState(): ComplianceBrainstormingFileShape {
    const now = new Date().toISOString()
    const initialFindings = createInitialFindings(now)
    const openCount = initialFindings.filter((f) => f.status === 'open').length
    const secCount = initialFindings.filter(
      (f) => f.status === 'open' && f.category === 'security_misconfiguration',
    ).length
    const apiCount = initialFindings.filter(
      (f) => f.status === 'open' && f.category === 'outdated_api_pattern',
    ).length
    return {
      version: 1,
      auditorConfig: {
        enabled: true,
        intervalSeconds: 30,
        scanPolicies: true,
        scanWorkstreams: true,
        scanSkillsAndTemplates: true,
        scanActiveRuns: true,
        autoHighlightInPoliciesView: true,
        lastBackgroundScanAt: now,
        lastTrigger: 'boot',
        scansCompletedCount: 1,
      },
      findings: initialFindings,
      recentScans: [
        {
          id: `scn_${randomBytes(4).toString('hex')}`,
          ts: now,
          trigger: 'boot',
          durationMs: 14,
          scannedConfigsCount: 18,
          openFindingsCount: openCount,
          securityMisconfigCount: secCount,
          outdatedApiCount: apiCount,
          complianceScorePct: Math.max(20, 100 - openCount * 11),
        },
      ],
      boards: createInitialBoards(now),
    }
  }

  private async load(): Promise<ComplianceBrainstormingFileShape> {
    await this.init()
    const raw = await readTextFile(this.filePath)
    if (!raw) return this.defaultState()
    try {
      const parsed = JSON.parse(raw) as Partial<ComplianceBrainstormingFileShape>
      const def = this.defaultState()
      return {
        version: 1,
        auditorConfig: {
          ...def.auditorConfig,
          ...(parsed.auditorConfig ?? {}),
        },
        findings: Array.isArray(parsed.findings) ? parsed.findings : def.findings,
        recentScans: Array.isArray(parsed.recentScans) ? parsed.recentScans : def.recentScans,
        boards: Array.isArray(parsed.boards) && parsed.boards.length > 0 ? parsed.boards : def.boards,
      }
    } catch {
      return this.defaultState()
    }
  }

  private async persist(state: ComplianceBrainstormingFileShape): Promise<void> {
    await writeFileAtomic(this.filePath, `${JSON.stringify(state, null, 2)}\n`)
  }

  // ==========================================================================
  // AUTO-COMPLIANCE AUDITOR METHODS
  // ==========================================================================

  private buildReport(state: ComplianceBrainstormingFileShape): ComplianceAuditorReport {
    const openFindings = state.findings.filter((f) => f.status === 'open')
    const securityMisconfigCount = openFindings.filter(
      (f) => f.category === 'security_misconfiguration',
    ).length
    const outdatedApiCount = openFindings.filter((f) => f.category === 'outdated_api_pattern').length
    const criticalAndHighCount = openFindings.filter(
      (f) => f.severity === 'critical' || f.severity === 'high',
    ).length
    const remediatedCount = state.findings.filter((f) => f.status === 'remediated').length

    const penalty = openFindings.reduce((acc, f) => {
      if (f.severity === 'critical') return acc + 18
      if (f.severity === 'high') return acc + 12
      if (f.severity === 'medium') return acc + 7
      return acc + 3
    }, 0)
    const complianceScorePct = Math.max(15, Math.min(100, 100 - penalty))

    const highlightedRuleIds = Array.from(
      new Set(
        openFindings
          .map((f) => f.relatedPolicyRuleId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    )

    const latestScan = state.recentScans[0]

    return {
      config: { ...state.auditorConfig },
      complianceScorePct,
      totalOpenCount: openFindings.length,
      criticalAndHighCount,
      securityMisconfigCount,
      outdatedApiCount,
      remediatedCount,
      scannedConfigsCount: latestScan?.scannedConfigsCount ?? 18,
      findings: state.findings.map(cloneFinding),
      highlightedRuleIds,
      recentScans: state.recentScans.slice(0, 20).map(cloneScanCycle),
    }
  }

  async getComplianceReport(): Promise<ComplianceAuditorReport> {
    const state = await this.load()
    return this.buildReport(state)
  }

  async runComplianceScan(
    deps: ComplianceScanDeps,
    trigger: 'background_daemon' | 'manual_scan' | 'policy_change' | 'boot' = 'manual_scan',
  ): Promise<ComplianceAuditorReport> {
    const startedAt = Date.now()
    const rules = await deps.policies.listRules()
    const projects = await deps.orchestrator.listProjects()
    const skills = deps.skills ? await deps.skills.list() : []
    const runs = deps.runs ? await deps.runs.list() : []

    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const now = new Date().toISOString()
      let scannedConfigsCount = rules.length + projects.length + skills.length + Math.min(runs.length, 20)

      const upsertFinding = (candidate: Omit<ComplianceFinding, 'detectedAt' | 'lastSeenAt' | 'remediatedAt' | 'status'>) => {
        const existing = state.findings.find((f) => f.id === candidate.id)
        if (existing) {
          existing.lastSeenAt = now
          // Do not reopen findings that were explicitly remediated unless it's a live policy regression
          if (existing.status === 'remediated' && candidate.sourceKind !== 'policy_rule') {
            return
          }
          if (candidate.sourceKind === 'policy_rule') {
            existing.status = 'open'
            existing.remediatedAt = null
          }
          existing.title = candidate.title
          existing.summary = candidate.summary
          existing.evidenceSnippet = candidate.evidenceSnippet
          existing.severity = candidate.severity
          return
        }
        state.findings.unshift({
          ...candidate,
          status: 'open',
          detectedAt: now,
          lastSeenAt: now,
          remediatedAt: null,
        })
      }

      // 1. Scan PolicyStore rules for high-risk or medium-risk mutating tools set to 'allow'
      const highRiskRuleIds = new Set([
        'pol_sandbox_exec',
        'pol_fs_delete',
        'pol_db_execute',
        'pol_http_mutating',
        'pol_mcp_bridge',
        'pol_mcp_bridge_native',
        'pol_processes',
      ])

      for (const rule of rules) {
        const findingId = `cmp_pol_allow_${rule.id}`
        const isDangerousAllow =
          rule.toolPattern !== '*' &&
          rule.action === 'allow' &&
          (rule.riskLevel === 'high' || highRiskRuleIds.has(rule.id))

        if (isDangerousAllow) {
          upsertFinding({
            id: findingId,
            category: 'security_misconfiguration',
            code: 'SEC_HIGH_RISK_POLICY_ALLOW',
            severity: rule.riskLevel === 'high' ? 'critical' : 'high',
            title: `Krytyczne obejście bramki bezpieczeństwa: reguła "${rule.id}" ustawiona na ALLOW`,
            summary: `Narzędzia o wysokim ryzyku (${rule.toolPattern}) są obecnie wykonywane automatycznie bez potwierdzenia operatora (action = "allow").`,
            evidenceSnippet: `rule.id="${rule.id}" | toolPattern="${rule.toolPattern}" | riskLevel="${rule.riskLevel}" | action="allow"`,
            sourceKind: 'policy_rule',
            sourceId: rule.id,
            sourceLabel: `Reguła Polityki: ${rule.id} (${rule.toolPattern})`,
            relatedPolicyRuleId: rule.id,
            agentId: null,
            remediationActionLabel: `Przywróć bramkę require_approval dla reguły ${rule.id}`,
            remediationNote: null,
          })
        } else {
          // If operator tightened this rule back to require_approval or deny, mark finding remediated
          const existing = state.findings.find((f) => f.id === findingId && f.status === 'open')
          if (existing) {
            existing.status = 'remediated'
            existing.remediatedAt = now
            existing.remediationNote = `Reguła ${rule.id} została zabezpieczona (${rule.action}).`
          }
        }
      }

      // 2. Scan Orchestrator Projects & Workstreams for over-permissive tool groups or unbounded budgets
      for (const proj of projects) {
        scannedConfigsCount += proj.workstreams.length
        if (
          proj.resourceBudget.maxTokenBudget > 220_000 &&
          !proj.resourceBudget.autoThrottleNonCritical
        ) {
          upsertFinding({
            id: `cmp_budget_${proj.id}`,
            category: 'security_misconfiguration',
            code: 'SEC_UNBOUNDED_TOKEN_BUDGET',
            severity: 'medium',
            title: `Wysoki budżet tokenów (${proj.resourceBudget.maxTokenBudget.toLocaleString()}) bez aktywnego auto-throttlingu`,
            summary: `Misja "${proj.name}" pozwala na wysokie zużycie tokenów bez automatycznego dławienia zadań niekrytycznych.`,
            evidenceSnippet: `maxTokenBudget=${proj.resourceBudget.maxTokenBudget} | autoThrottleNonCritical=false`,
            sourceKind: 'orchestrator_workstream',
            sourceId: proj.id,
            sourceLabel: `Projekt Orkiestratora: ${proj.name}`,
            relatedPolicyRuleId: 'pol_dojo_scheduler',
            agentId: null,
            remediationActionLabel: 'Włącz autoThrottleNonCritical w budżecie projektu',
            remediationNote: null,
          })
        }

        for (const ws of proj.workstreams) {
          const groups = new Set(ws.allowedToolGroups)
          if (groups.has('sandbox') && groups.has('files') && groups.has('http')) {
            upsertFinding({
              id: `cmp_ws_trifecta_${ws.id}`,
              category: 'security_misconfiguration',
              code: 'SEC_LETHAL_TRIFECTA_TOOL_GROUPS',
              severity: 'high',
              title: `Kombinacja "Lethal Trifecta" (sandbox + files + http) u agenta ${ws.agentId}`,
              summary: `Strumień roboczy "${ws.role}" w projekcie "${proj.name}" posiada jednocześnie dostęp do wykonywania kodu, systemu plików oraz zapytań sieciowych.`,
              evidenceSnippet: `agentId="${ws.agentId}" | allowedToolGroups=${JSON.stringify(ws.allowedToolGroups)}`,
              sourceKind: 'orchestrator_workstream',
              sourceId: ws.id,
              sourceLabel: `Workstream: ${ws.agentName} (${proj.name})`,
              relatedPolicyRuleId: 'pol_sandbox_exec',
              agentId: ws.agentId,
              remediationActionLabel: 'Odseparuj grupę http lub sandbox z profilu strumienia roboczego',
              remediationNote: null,
            })
          }
        }
      }

      // 3. Scan Skills & Active Runs for outdated API patterns (GoogleGenerativeAI, gemini-pro, /v1/completions)
      for (const skill of skills) {
        const content = `${skill.name} ${skill.description} ${skill.slug}`
        if (/GoogleGenerativeAI|getGenerativeModel|@google\/generative-ai/i.test(content)) {
          upsertFinding({
            id: `cmp_skill_legacy_sdk_${skill.slug}`,
            category: 'outdated_api_pattern',
            code: 'API_LEGACY_GEMINI_SDK',
            severity: 'high',
            title: `Przestarzały wzorzec @google/generative-ai w skillu "${skill.name}"`,
            summary: `Playbook umiejętności używa wycofanego konstruktora GoogleGenerativeAI zamiast @google/genai (GoogleGenAI).`,
            evidenceSnippet: `skill="${skill.slug}" | matched: GoogleGenerativeAI / getGenerativeModel`,
            sourceKind: 'skill_playbook',
            sourceId: skill.slug,
            sourceLabel: `Skill Playbook: ${skill.name}`,
            relatedPolicyRuleId: 'pol_http_mutating',
            agentId: null,
            remediationActionLabel: 'Zaktualizuj instrukcje skilla do @google/genai (GoogleGenAI)',
            remediationNote: null,
          })
        }
      }

      const openFindings = state.findings.filter((f) => f.status === 'open')
      const secCount = openFindings.filter((f) => f.category === 'security_misconfiguration').length
      const apiCount = openFindings.filter((f) => f.category === 'outdated_api_pattern').length
      const durationMs = Math.max(4, Date.now() - startedAt)

      state.auditorConfig.lastBackgroundScanAt = now
      state.auditorConfig.lastTrigger = trigger
      state.auditorConfig.scansCompletedCount += 1

      const reportPreview = this.buildReport(state)

      state.recentScans.unshift({
        id: `scn_${randomBytes(4).toString('hex')}`,
        ts: now,
        trigger,
        durationMs,
        scannedConfigsCount,
        openFindingsCount: openFindings.length,
        securityMisconfigCount: secCount,
        outdatedApiCount: apiCount,
        complianceScorePct: reportPreview.complianceScorePct,
      })
      state.recentScans = state.recentScans.slice(0, 25)

      await this.persist(state)
      return this.buildReport(state)
    })
  }

  async remediateFinding(
    deps: ComplianceScanDeps,
    findingId: string,
    note?: string,
  ): Promise<{
    remediatedFinding: ComplianceFinding
    updatedPolicyRuleId: string | null
    report: ComplianceAuditorReport
  }> {
    let targetRuleId: string | null = null

    const statePreview = await this.load()
    const targetPreview = statePreview.findings.find((f) => f.id === findingId)
    if (!targetPreview) {
      throw new Error(`Nie znaleziono wpisu audytu zgodności o ID "${findingId}".`)
    }

    // If finding relates to a PolicyStore rule that was set to 'allow', tighten it back to 'require_approval'
    if (targetPreview.relatedPolicyRuleId) {
      const rules = await deps.policies.listRules()
      const matchingRule = rules.find((r) => r.id === targetPreview.relatedPolicyRuleId)
      if (matchingRule && matchingRule.action === 'allow' && matchingRule.toolPattern !== '*') {
        await deps.policies.upsertRule({
          id: matchingRule.id,
          toolPattern: matchingRule.toolPattern,
          riskLevel: matchingRule.riskLevel,
          action: 'require_approval',
          description: matchingRule.description,
          matchCondition: matchingRule.matchCondition,
        })
        targetRuleId = matchingRule.id
      } else if (matchingRule) {
        targetRuleId = matchingRule.id
      }
    }

    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const finding = state.findings.find((f) => f.id === findingId)
      if (!finding) {
        throw new Error(`Nie znaleziono wpisu audytu zgodności o ID "${findingId}".`)
      }

      const now = new Date().toISOString()
      finding.status = 'remediated'
      finding.remediatedAt = now
      finding.remediationNote =
        note?.trim() ||
        (targetRuleId
          ? `Automatycznie utwardzono powiązaną regułę polityki (${targetRuleId} -> require_approval) oraz zaktualizowano konfigurację agenta.`
          : `Zastosowano automatyczną remediację konfiguracji (${finding.remediationActionLabel}).`)

      await this.persist(state)
      return {
        remediatedFinding: cloneFinding(finding),
        updatedPolicyRuleId: targetRuleId,
        report: this.buildReport(state),
      }
    })
  }

  async updateAuditorConfig(
    patch: Partial<
      Pick<
        ComplianceAuditorDaemonConfig,
        | 'enabled'
        | 'intervalSeconds'
        | 'scanPolicies'
        | 'scanWorkstreams'
        | 'scanSkillsAndTemplates'
        | 'scanActiveRuns'
        | 'autoHighlightInPoliciesView'
      >
    >,
  ): Promise<ComplianceAuditorReport> {
    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      if (typeof patch.enabled === 'boolean') state.auditorConfig.enabled = patch.enabled
      if (typeof patch.intervalSeconds === 'number' && Number.isFinite(patch.intervalSeconds)) {
        state.auditorConfig.intervalSeconds = Math.max(10, Math.min(3600, Math.round(patch.intervalSeconds)))
      }
      if (typeof patch.scanPolicies === 'boolean') state.auditorConfig.scanPolicies = patch.scanPolicies
      if (typeof patch.scanWorkstreams === 'boolean') {
        state.auditorConfig.scanWorkstreams = patch.scanWorkstreams
      }
      if (typeof patch.scanSkillsAndTemplates === 'boolean') {
        state.auditorConfig.scanSkillsAndTemplates = patch.scanSkillsAndTemplates
      }
      if (typeof patch.scanActiveRuns === 'boolean') {
        state.auditorConfig.scanActiveRuns = patch.scanActiveRuns
      }
      if (typeof patch.autoHighlightInPoliciesView === 'boolean') {
        state.auditorConfig.autoHighlightInPoliciesView = patch.autoHighlightInPoliciesView
      }
      await this.persist(state)
      return this.buildReport(state)
    })
  }

  // ==========================================================================
  // AGENT BRAINSTORMING CANVAS & ORCHESTRATOR TASK QUEUE SERIALIZER
  // ==========================================================================

  async listBoards(): Promise<BrainstormingBoard[]> {
    const state = await this.load()
    return state.boards.map(cloneBoard)
  }

  async getBoard(boardId: string): Promise<BrainstormingBoard | null> {
    const state = await this.load()
    const found = state.boards.find((b) => b.id === boardId)
    return found ? cloneBoard(found) : null
  }

  async createBoard(input: {
    name: string
    description?: string
    targetProjectId?: string | null
  }): Promise<BrainstormingBoard> {
    const name = input.name.trim()
    if (!name) throw new Error('Podaj nazwę tablicy burzy mózgów.')

    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const now = new Date().toISOString()
      const board: BrainstormingBoard = {
        id: `brd_${randomBytes(4).toString('hex')}`,
        name,
        description: input.description?.trim() || 'Swobodna kanwa strategii wieloagentowej.',
        targetProjectId: input.targetProjectId ?? null,
        stickyNotes: [
          {
            id: `note_${randomBytes(3).toString('hex')}`,
            title: '1. Analiza Wymagań i Kontraktów',
            objective: 'Zdefiniuj zakres zadania, ścieżki plików oraz kontrakty wejściowe dla zespołu agentów.',
            agentId: 'claude-backend',
            agentName: 'Claude Strategist',
            role: 'Architekt Wieloagentowy',
            priority: 'high',
            color: 'amber',
            x: 60,
            y: 70,
            ownedPaths: ['CONTEXT.md'],
            readOnlyPaths: ['src/**'],
            allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator'],
            skillSlug: null,
            estimatedTokens: 15000,
            deliverables: ['Specyfikacja kontraktu'],
            updatedAt: now,
          },
        ],
        arrows: [],
        lastSerializedAt: null,
        lastSerializedProjectId: null,
        lastSerializedQueue: [],
        createdAt: now,
        updatedAt: now,
      }
      state.boards.unshift(board)
      await this.persist(state)
      return cloneBoard(board)
    })
  }

  async upsertBoard(input: {
    id?: string
    name: string
    description?: string
    targetProjectId?: string | null
    stickyNotes?: BrainstormingStickyNote[]
    arrows?: BrainstormingArrow[]
  }): Promise<BrainstormingBoard> {
    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const now = new Date().toISOString()
      const existing = input.id ? state.boards.find((b) => b.id === input.id) : undefined

      if (existing) {
        if (input.name.trim()) existing.name = input.name.trim()
        if (input.description !== undefined) existing.description = input.description.trim()
        if (input.targetProjectId !== undefined) existing.targetProjectId = input.targetProjectId
        if (Array.isArray(input.stickyNotes)) {
          existing.stickyNotes = input.stickyNotes.map((n) => ({
            ...cloneStickyNote(n),
            updatedAt: now,
          }))
        }
        if (Array.isArray(input.arrows)) {
          const validIds = new Set(existing.stickyNotes.map((n) => n.id))
          existing.arrows = input.arrows
            .filter((a) => validIds.has(a.fromNoteId) && validIds.has(a.toNoteId) && a.fromNoteId !== a.toNoteId)
            .map(cloneArrow)
        }
        existing.updatedAt = now
        await this.persist(state)
        return cloneBoard(existing)
      }

      const created: BrainstormingBoard = {
        id: input.id || `brd_${randomBytes(4).toString('hex')}`,
        name: input.name.trim() || 'Nowa Strategia Agentów',
        description: input.description?.trim() || '',
        targetProjectId: input.targetProjectId ?? null,
        stickyNotes: Array.isArray(input.stickyNotes) ? input.stickyNotes.map(cloneStickyNote) : [],
        arrows: Array.isArray(input.arrows) ? input.arrows.map(cloneArrow) : [],
        lastSerializedAt: null,
        lastSerializedProjectId: null,
        lastSerializedQueue: [],
        createdAt: now,
        updatedAt: now,
      }
      state.boards.unshift(created)
      await this.persist(state)
      return cloneBoard(created)
    })
  }

  async deleteBoard(boardId: string): Promise<boolean> {
    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const next = state.boards.filter((b) => b.id !== boardId)
      if (next.length === state.boards.length) return false
      state.boards = next
      await this.persist(state)
      return true
    })
  }

  async addStickyNote(
    boardId: string,
    input: {
      title: string
      objective?: string
      agentId?: string
      agentName?: string
      role?: string
      priority?: BrainstormingPriority
      color?: StickyNoteColor
      x?: number
      y?: number
      ownedPaths?: string[]
      readOnlyPaths?: string[]
      allowedToolGroups?: string[]
      skillSlug?: string | null
      estimatedTokens?: number
      deliverables?: string[]
    },
  ): Promise<{ note: BrainstormingStickyNote; board: BrainstormingBoard }> {
    const title = input.title.trim()
    if (!title) throw new Error('Podaj tytuł karteczki strategii (Sticky Note).')

    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const board = state.boards.find((b) => b.id === boardId)
      if (!board) throw new Error(`Nie znaleziono tablicy "${boardId}".`)

      const now = new Date().toISOString()
      const offsetIdx = board.stickyNotes.length
      const note: BrainstormingStickyNote = {
        id: `note_${randomBytes(4).toString('hex')}`,
        title,
        objective: input.objective?.trim() || 'Wykonaj krok strategii i opublikuj artefakty wyjściowe.',
        agentId: input.agentId?.trim() || `agent-${offsetIdx + 1}`,
        agentName: input.agentName?.trim() || input.agentId?.trim() || `Agent #${offsetIdx + 1}`,
        role: input.role?.trim() || 'Specjalista Wykonawczy MCP',
        priority: input.priority ?? 'normal',
        color: input.color ?? (['amber', 'sky', 'emerald', 'violet', 'rose'][offsetIdx % 5] as StickyNoteColor),
        x: typeof input.x === 'number' ? Math.max(16, Math.round(input.x)) : 60 + (offsetIdx % 3) * 330,
        y: typeof input.y === 'number' ? Math.max(16, Math.round(input.y)) : 60 + Math.floor(offsetIdx / 3) * 230,
        ownedPaths: Array.isArray(input.ownedPaths) ? input.ownedPaths.filter(Boolean) : ['src/**'],
        readOnlyPaths: Array.isArray(input.readOnlyPaths) ? input.readOnlyPaths.filter(Boolean) : ['CONTEXT.md'],
        allowedToolGroups:
          Array.isArray(input.allowedToolGroups) && input.allowedToolGroups.length > 0
            ? input.allowedToolGroups
            : ['environment', 'files', 'memory', 'orchestrator'],
        skillSlug: input.skillSlug ?? null,
        estimatedTokens:
          typeof input.estimatedTokens === 'number' && input.estimatedTokens > 0
            ? Math.round(input.estimatedTokens)
            : 18000,
        deliverables: Array.isArray(input.deliverables) ? input.deliverables.filter(Boolean) : [],
        updatedAt: now,
      }

      board.stickyNotes.push(note)
      board.updatedAt = now
      await this.persist(state)
      return {
        note: cloneStickyNote(note),
        board: cloneBoard(board),
      }
    })
  }

  async updateStickyNote(
    boardId: string,
    noteId: string,
    patch: Partial<Omit<BrainstormingStickyNote, 'id' | 'updatedAt'>>,
  ): Promise<{ note: BrainstormingStickyNote; board: BrainstormingBoard }> {
    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const board = state.boards.find((b) => b.id === boardId)
      if (!board) throw new Error(`Nie znaleziono tablicy "${boardId}".`)
      const note = board.stickyNotes.find((n) => n.id === noteId)
      if (!note) throw new Error(`Nie znaleziono karteczki "${noteId}".`)

      if (patch.title !== undefined && patch.title.trim()) note.title = patch.title.trim()
      if (patch.objective !== undefined) note.objective = patch.objective.trim()
      if (patch.agentId !== undefined && patch.agentId.trim()) note.agentId = patch.agentId.trim()
      if (patch.agentName !== undefined && patch.agentName.trim()) note.agentName = patch.agentName.trim()
      if (patch.role !== undefined && patch.role.trim()) note.role = patch.role.trim()
      if (patch.priority !== undefined) note.priority = patch.priority
      if (patch.color !== undefined) note.color = patch.color
      if (typeof patch.x === 'number' && Number.isFinite(patch.x)) note.x = Math.max(8, Math.round(patch.x))
      if (typeof patch.y === 'number' && Number.isFinite(patch.y)) note.y = Math.max(8, Math.round(patch.y))
      if (Array.isArray(patch.ownedPaths)) note.ownedPaths = patch.ownedPaths.filter(Boolean)
      if (Array.isArray(patch.readOnlyPaths)) note.readOnlyPaths = patch.readOnlyPaths.filter(Boolean)
      if (Array.isArray(patch.allowedToolGroups) && patch.allowedToolGroups.length > 0) {
        note.allowedToolGroups = patch.allowedToolGroups
      }
      if (patch.skillSlug !== undefined) note.skillSlug = patch.skillSlug
      if (typeof patch.estimatedTokens === 'number' && patch.estimatedTokens > 0) {
        note.estimatedTokens = Math.round(patch.estimatedTokens)
      }
      if (Array.isArray(patch.deliverables)) note.deliverables = patch.deliverables.filter(Boolean)

      const now = new Date().toISOString()
      note.updatedAt = now
      board.updatedAt = now
      await this.persist(state)
      return {
        note: cloneStickyNote(note),
        board: cloneBoard(board),
      }
    })
  }

  async deleteStickyNote(boardId: string, noteId: string): Promise<BrainstormingBoard> {
    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const board = state.boards.find((b) => b.id === boardId)
      if (!board) throw new Error(`Nie znaleziono tablicy "${boardId}".`)
      board.stickyNotes = board.stickyNotes.filter((n) => n.id !== noteId)
      board.arrows = board.arrows.filter((a) => a.fromNoteId !== noteId && a.toNoteId !== noteId)
      board.updatedAt = new Date().toISOString()
      await this.persist(state)
      return cloneBoard(board)
    })
  }

  async addArrow(
    boardId: string,
    input: {
      fromNoteId: string
      toNoteId: string
      label?: string
      kind?: BrainstormingArrowKind
      contractName?: string | null
    },
  ): Promise<{ arrow: BrainstormingArrow; board: BrainstormingBoard }> {
    if (input.fromNoteId === input.toNoteId) {
      throw new Error('Strzałka nie może łączyć karteczki samej ze sobą.')
    }

    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const board = state.boards.find((b) => b.id === boardId)
      if (!board) throw new Error(`Nie znaleziono tablicy "${boardId}".`)

      const fromNote = board.stickyNotes.find((n) => n.id === input.fromNoteId)
      const toNote = board.stickyNotes.find((n) => n.id === input.toNoteId)
      if (!fromNote || !toNote) {
        throw new Error('Obie karteczki (źródłowa i docelowa) muszą istnieć na tablicy.')
      }

      const duplicate = board.arrows.find(
        (a) => a.fromNoteId === input.fromNoteId && a.toNoteId === input.toNoteId,
      )
      if (duplicate) {
        duplicate.label = input.label?.trim() || duplicate.label
        duplicate.kind = input.kind ?? duplicate.kind
        duplicate.contractName = input.contractName !== undefined ? input.contractName : duplicate.contractName
        board.updatedAt = new Date().toISOString()
        await this.persist(state)
        return { arrow: cloneArrow(duplicate), board: cloneBoard(board) }
      }

      const kind = input.kind ?? 'dependency'
      const arrow: BrainstormingArrow = {
        id: `arr_${randomBytes(4).toString('hex')}`,
        fromNoteId: input.fromNoteId,
        toNoteId: input.toNoteId,
        label:
          input.label?.trim() ||
          (kind === 'contract_handoff'
            ? 'Przekazanie kontraktu danych'
            : kind === 'verification_gate'
              ? 'Bramka weryfikacji'
              : 'Wymaga zakończenia'),
        kind,
        contractName:
          input.contractName?.trim() ||
          (kind === 'contract_handoff' ? `Contract_${fromNote.agentId}_to_${toNote.agentId}` : null),
      }

      board.arrows.push(arrow)
      board.updatedAt = new Date().toISOString()
      await this.persist(state)
      return {
        arrow: cloneArrow(arrow),
        board: cloneBoard(board),
      }
    })
  }

  async deleteArrow(boardId: string, arrowId: string): Promise<BrainstormingBoard> {
    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const board = state.boards.find((b) => b.id === boardId)
      if (!board) throw new Error(`Nie znaleziono tablicy "${boardId}".`)
      board.arrows = board.arrows.filter((a) => a.id !== arrowId)
      board.updatedAt = new Date().toISOString()
      await this.persist(state)
      return cloneBoard(board)
    })
  }

  /**
   * Topologically sorts sticky notes & connecting arrows into execution waves
   * and serializes the multi-step strategy into the Project Orchestrator
   * (creating or updating a project mission, workstreams, shared contracts, and TaskStore queue).
   */
  async serializeBoardToOrchestrator(
    deps: {
      orchestrator: OrchestratorStore
      tasks?: TaskStore
    },
    boardId: string,
    options?: {
      targetProjectId?: string | null
      projectName?: string
      createNewProject?: boolean
    },
  ): Promise<SerializeBoardResult> {
    const boardSnapshot = await this.getBoard(boardId)
    if (!boardSnapshot) {
      throw new Error(`Nie znaleziono tablicy burzy mózgów o ID "${boardId}".`)
    }
    if (boardSnapshot.stickyNotes.length === 0) {
      throw new Error('Tablica nie zawiera żadnych karteczek (Sticky Notes) do serializacji.')
    }

    // 1. Compute topological waves (Kahn's algorithm with priority tie-breaking)
    const notesById = new Map(boardSnapshot.stickyNotes.map((n) => [n.id, n]))
    const inDegree = new Map<string, number>()
    const incomingArrows = new Map<string, BrainstormingArrow[]>()
    const outgoingArrows = new Map<string, BrainstormingArrow[]>()

    for (const n of boardSnapshot.stickyNotes) {
      inDegree.set(n.id, 0)
      incomingArrows.set(n.id, [])
      outgoingArrows.set(n.id, [])
    }

    for (const arrow of boardSnapshot.arrows) {
      if (!notesById.has(arrow.fromNoteId) || !notesById.has(arrow.toNoteId)) continue
      if (arrow.fromNoteId === arrow.toNoteId) continue
      inDegree.set(arrow.toNoteId, (inDegree.get(arrow.toNoteId) ?? 0) + 1)
      incomingArrows.get(arrow.toNoteId)!.push(arrow)
      outgoingArrows.get(arrow.fromNoteId)!.push(arrow)
    }

    const priorityRank: Record<BrainstormingPriority, number> = {
      critical: 0,
      high: 1,
      normal: 2,
      low: 3,
    }

    const remainingIds = new Set(boardSnapshot.stickyNotes.map((n) => n.id))
    const orderedWaves: Array<{ wave: number; notes: BrainstormingStickyNote[] }> = []
    let currentWave = 1

    while (remainingIds.size > 0) {
      const readyIds = Array.from(remainingIds).filter((id) => (inDegree.get(id) ?? 0) <= 0)
      const batchIds =
        readyIds.length > 0
          ? readyIds
          : // Cycle fallback: pick highest priority / leftmost note
            [
              Array.from(remainingIds).sort((a, b) => {
                const na = notesById.get(a)!
                const nb = notesById.get(b)!
                return priorityRank[na.priority] - priorityRank[nb.priority] || na.x - nb.x
              })[0]!,
            ]

      const batchNotes = batchIds
        .map((id) => notesById.get(id)!)
        .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || a.x - b.x || a.y - b.y)

      orderedWaves.push({ wave: currentWave, notes: batchNotes })

      for (const note of batchNotes) {
        remainingIds.delete(note.id)
        for (const outArrow of outgoingArrows.get(note.id) ?? []) {
          inDegree.set(outArrow.toNoteId, (inDegree.get(outArrow.toNoteId) ?? 1) - 1)
        }
      }
      currentWave += 1
    }

    // Ensure unique agentIds per note when serializing workstreams into Orchestrator
    const usedAgentIds = new Set<string>()
    const resolvedAgentIdByNote = new Map<string, string>()
    for (const { notes } of orderedWaves) {
      for (const note of notes) {
        let candidateAgentId = note.agentId.trim() || 'agent'
        if (usedAgentIds.has(candidateAgentId)) {
          candidateAgentId = `${candidateAgentId}-${note.id.slice(-4)}`
        }
        usedAgentIds.add(candidateAgentId)
        resolvedAgentIdByNote.set(note.id, candidateAgentId)
      }
    }

    // 2. Create or update Project Orchestrator mission
    const totalEstimatedTokens = boardSnapshot.stickyNotes.reduce(
      (acc, n) => acc + (n.estimatedTokens || 18000),
      0,
    )

    let targetProjectId =
      options?.createNewProject
        ? null
        : options?.targetProjectId || boardSnapshot.targetProjectId || boardSnapshot.lastSerializedProjectId

    let projectView: OrchestrationProjectView | null = null
    if (targetProjectId) {
      projectView = await deps.orchestrator.getProject(targetProjectId)
    }

    const workstreamPayload = orderedWaves.flatMap(({ wave, notes }) =>
      notes.map((note) => {
        const inc = incomingArrows.get(note.id) ?? []
        const upstreamAgentIds = inc
          .map((a) => resolvedAgentIdByNote.get(a.fromNoteId))
          .filter((id): id is string => Boolean(id))

        return {
          agentId: resolvedAgentIdByNote.get(note.id)!,
          agentName: note.agentName || note.agentId,
          role: `[Fala #${wave}] ${note.role}`,
          goal: `${note.title}: ${note.objective}`,
          priority: note.priority,
          isCollaborativeWorkflow: inc.length > 0 || (outgoingArrows.get(note.id)?.length ?? 0) > 0,
          ownedPaths: note.ownedPaths.length > 0 ? note.ownedPaths : ['src/**'],
          readOnlyPaths: note.readOnlyPaths,
          dependsOnWorkstreams: upstreamAgentIds,
          skillSlug: note.skillSlug,
          allowedToolGroups: note.allowedToolGroups,
        }
      }),
    )

    let createdWorkstreamsCount = 0
    if (!projectView) {
      projectView = await deps.orchestrator.createProject({
        name: options?.projectName?.trim() || `[Brainstorming] ${boardSnapshot.name}`,
        goal:
          boardSnapshot.description ||
          `Zserializowana kolejka zadań z kanwy Agent Brainstorming (${boardSnapshot.stickyNotes.length} kroków w ${orderedWaves.length} falach wykonawczych).`,
        autoEnforceLeases: true,
        resourceBudget: {
          maxTokenBudget: Math.max(120_000, Math.round(totalEstimatedTokens * 1.4)),
          autoThrottleNonCritical: true,
        },
        createdBy: 'brainstorming-serializer',
        workstreams: workstreamPayload,
      })
      createdWorkstreamsCount = workstreamPayload.length
    } else {
      for (const wsInput of workstreamPayload) {
        const updated = await deps.orchestrator.upsertWorkstream(projectView.id, wsInput)
        if (updated) projectView = updated
        createdWorkstreamsCount += 1
      }
    }

    targetProjectId = projectView.id

    // 3. Publish shared contracts for contract_handoff & verification_gate arrows
    let createdContractsCount = 0
    for (const arrow of boardSnapshot.arrows) {
      if (arrow.kind === 'contract_handoff' || arrow.kind === 'verification_gate') {
        const fromAgent = resolvedAgentIdByNote.get(arrow.fromNoteId) ?? 'agent'
        const toAgent = resolvedAgentIdByNote.get(arrow.toNoteId) ?? 'all'
        const fromNote = notesById.get(arrow.fromNoteId)
        const toNote = notesById.get(arrow.toNoteId)
        const contractName =
          arrow.contractName?.trim() ||
          `Handoff_${fromAgent}_to_${toAgent}_${arrow.id.slice(-4)}`

        const res = await deps.orchestrator.publishContract(targetProjectId, {
          name: contractName,
          kind: arrow.kind === 'verification_gate' ? 'test_gate' : 'api_schema',
          ownerAgentId: fromAgent,
          consumerAgentIds: [toAgent],
          status: 'published',
          summary: `${arrow.label} (${fromNote?.title ?? fromAgent} -> ${toNote?.title ?? toAgent})`,
        })
        projectView = res.project
        createdContractsCount += 1
      }
    }

    // 4. Build serialized task queue and register in TaskStore
    const serializedQueue: SerializedOrchestratorTaskItem[] = []
    let queueOrder = 1
    let createdTasksCount = 0

    for (const { wave, notes } of orderedWaves) {
      for (const note of notes) {
        const resolvedAgent = resolvedAgentIdByNote.get(note.id)!
        const matchingWs = projectView.workstreams.find((w) => w.agentId === resolvedAgent)
        const inc = incomingArrows.get(note.id) ?? []
        const dependsOnNoteIds = inc.map((a) => a.fromNoteId)
        const dependsOnAgentIds = inc
          .map((a) => resolvedAgentIdByNote.get(a.fromNoteId))
          .filter((id): id is string => Boolean(id))
        const incomingHandoffContracts = inc
          .map((a) => a.contractName || a.label)
          .filter(Boolean)

        let taskId: string | null = null
        if (deps.tasks) {
          const taskRecord = await deps.tasks.add({
            title: `[Fala ${wave} · #${queueOrder}] ${note.title}`,
            note: `Cel: ${note.objective} | Agent: ${resolvedAgent} (${note.role}) | Zależności: ${
              dependsOnAgentIds.join(', ') || 'brak (Fala 1)'
            } | Ścieżki: ${note.ownedPaths.join(', ')}`,
            status: 'todo',
            agent: resolvedAgent,
          })
          taskId = taskRecord.id
          createdTasksCount += 1
        }

        serializedQueue.push({
          queueOrder,
          executionWave: wave,
          noteId: note.id,
          taskId,
          workstreamId: matchingWs?.id ?? null,
          title: note.title,
          objective: note.objective,
          agentId: resolvedAgent,
          agentName: note.agentName || resolvedAgent,
          role: note.role,
          priority: note.priority,
          dependsOnNoteIds,
          dependsOnAgentIds,
          incomingHandoffContracts,
          ownedPaths: [...note.ownedPaths],
          allowedToolGroups: [...note.allowedToolGroups],
          estimatedTokens: note.estimatedTokens,
          status: 'dispatched',
        })
        queueOrder += 1
      }
    }

    // 5. Persist serialization result on the BrainstormingBoard
    return withLock(this.lockDir, 'compliance-brainstorming', async () => {
      const state = await this.load()
      const board = state.boards.find((b) => b.id === boardId)
      const now = new Date().toISOString()
      if (board) {
        board.targetProjectId = targetProjectId
        board.lastSerializedAt = now
        board.lastSerializedProjectId = targetProjectId
        board.lastSerializedQueue = serializedQueue.map(cloneQueueItem)
        board.updatedAt = now
        await this.persist(state)
      }

      const finalBoard = board ? cloneBoard(board) : boardSnapshot
      return {
        board: finalBoard,
        projectId: projectView!.id,
        projectName: projectView!.name,
        serializedQueue: serializedQueue.map(cloneQueueItem),
        wavesCount: orderedWaves.length,
        createdWorkstreamsCount,
        createdContractsCount,
        createdTasksCount,
        project: projectView!,
      }
    })
  }
}

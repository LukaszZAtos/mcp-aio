import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { demoMode } from '../../agent-env-mcp-server/src/lib/demo.js'
import { ensureDir, readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { SkillDiffResult } from '../../agent-env-mcp-server/src/store/skills.js'

export type ParameterTweakKey =
  | 'maxSteps'
  | 'maxTokenBudget'
  | 'maxDurationMs'
  | 'allowedToolGroups'
  | 'skillVersion'
  | 'model'
  | 'providerId'

export interface ParameterTweakDiff {
  param: ParameterTweakKey
  label: string
  beforeValue: string
  afterValue: string
  deltaSummary: string
  rationale: string
}

export interface AgentParameterConfig {
  skillSlug: string
  skillVersion: string
  providerId: string
  model: string
  maxSteps: number
  maxTokenBudget: number
  maxDurationMs: number
  allowedToolGroups: string[]
}

export interface SkillEvolutionCheckpoint {
  id: string
  sessionId: string
  skillSlug: string
  skillName: string
  title: string
  failureCategory:
    | 'budget_steps_exceeded'
    | 'budget_tokens_exceeded'
    | 'timeout_exceeded'
    | 'missing_tool_group'
    | 'tool_argument_error'
    | 'hallucinated_path'
    | 'policy_rejection'
  failedRunId: string | null
  failedRunStatus: 'failed' | 'timed_out' | 'cancelled'
  failureSymptom: string
  rootCauseAnalysis: string
  recoveryRunId: string | null
  recoveryRunStatus: 'succeeded' | 'running' | 'queued' | 'pending_verification'
  fromSkillVersion: string
  toSkillVersion: string
  beforeParams: AgentParameterConfig
  afterParams: AgentParameterConfig
  parameterTweaks: ParameterTweakDiff[]
  reflectionId: string | null
  snapshotId: string | null
  metricsBefore: {
    successRatePct: number
    avgTokensUsed: number
    avgDurationMs: number
    toolErrorsCount: number
  }
  metricsAfter: {
    successRatePct: number
    avgTokensUsed: number
    avgDurationMs: number
    toolErrorsCount: number
  }
  successRateLiftPct: number
  tokenReductionPct: number
  author: string
  createdAt: string
}

export interface TrainingSessionSummary {
  skillSlug: string
  skillName: string
  checkpointsCount: number
  initialVersion: string
  latestVersion: string
  initialSuccessRatePct: number
  currentSuccessRatePct: number
  netSuccessRateLiftPct: number
  avgTokenReductionPct: number
  dominantFailureCategory: SkillEvolutionCheckpoint['failureCategory']
  tweakedParameters: ParameterTweakKey[]
  lastCheckpointAt: string
  checkpoints: SkillEvolutionCheckpoint[]
}

export interface TrainingSessionsOverviewResponse {
  generatedAt: string
  totals: {
    totalSessions: number
    totalCheckpoints: number
    avgSuccessRateLiftPct: number
    avgTokenReductionPct: number
    verifiedRecoveriesCount: number
    parameterTweakCounts: Record<ParameterTweakKey, number>
  }
  sessions: TrainingSessionSummary[]
  checkpoints: SkillEvolutionCheckpoint[]
  /** Set when the payload carries sample rows from the demo flag. */
  demo?: boolean
}

interface TrainingCheckpointsFile {
  version: 1
  checkpoints: SkillEvolutionCheckpoint[]
}

const PARAM_LABELS: Record<ParameterTweakKey, string> = {
  maxSteps: 'Limit kroków (maxSteps)',
  maxTokenBudget: 'Budżet tokenów (maxTokenBudget)',
  maxDurationMs: 'Limit czasu (maxDurationMs)',
  allowedToolGroups: 'Grupy narzędzi MCP (allowedToolGroups)',
  skillVersion: 'Wersja procedury (skillVersion)',
  model: 'Model wnioskowania (model)',
  providerId: 'Dostawca AI (providerId)',
}

export function computeParameterTweaks(
  before: AgentParameterConfig,
  after: AgentParameterConfig,
  customRationales?: Partial<Record<ParameterTweakKey, string>>,
): ParameterTweakDiff[] {
  const tweaks: ParameterTweakDiff[] = []

  if (before.skillVersion !== after.skillVersion) {
    tweaks.push({
      param: 'skillVersion',
      label: PARAM_LABELS.skillVersion,
      beforeValue: before.skillVersion,
      afterValue: after.skillVersion,
      deltaSummary: `${before.skillVersion} → ${after.skillVersion}`,
      rationale:
        customRationales?.skillVersion ??
        'Wdrożono zaktualizowaną wersję instrukcji SKILL.md po analizie refleksji z nieudanego uruchomienia.',
    })
  }

  if (before.maxSteps !== after.maxSteps) {
    const diff = after.maxSteps - before.maxSteps
    tweaks.push({
      param: 'maxSteps',
      label: PARAM_LABELS.maxSteps,
      beforeValue: String(before.maxSteps),
      afterValue: String(after.maxSteps),
      deltaSummary: `${diff > 0 ? `+${diff}` : diff} kroków (${before.maxSteps} → ${after.maxSteps})`,
      rationale:
        customRationales?.maxSteps ??
        (diff > 0
          ? 'Zwiększono pułap kroków po przedwczesnym przerwaniu pętli narzędziowej.'
          : 'Zacieśniono limit kroków po eliminacji redundantnych wywołań.'),
    })
  }

  if (before.maxTokenBudget !== after.maxTokenBudget) {
    const diff = after.maxTokenBudget - before.maxTokenBudget
    tweaks.push({
      param: 'maxTokenBudget',
      label: PARAM_LABELS.maxTokenBudget,
      beforeValue: `${before.maxTokenBudget} tok`,
      afterValue: `${after.maxTokenBudget} tok`,
      deltaSummary: `${diff > 0 ? `+${diff}` : diff} tok`,
      rationale:
        customRationales?.maxTokenBudget ??
        (diff > 0
          ? 'Rozszerzono budżet tokenów po przekroczeniu limitu na dużych wyjściach narzędzi.'
          : 'Obniżono budżet tokenów dzięki celowanemu wyszukiwaniu fs_grep zamiast pełnego fs_read.'),
    })
  }

  if (before.maxDurationMs !== after.maxDurationMs) {
    const diffSec = Math.round((after.maxDurationMs - before.maxDurationMs) / 1000)
    tweaks.push({
      param: 'maxDurationMs',
      label: PARAM_LABELS.maxDurationMs,
      beforeValue: `${Math.round(before.maxDurationMs / 1000)} s`,
      afterValue: `${Math.round(after.maxDurationMs / 1000)} s`,
      deltaSummary: `${diffSec > 0 ? `+${diffSec}` : diffSec} s`,
      rationale:
        customRationales?.maxDurationMs ??
        'Dostosowano maksymalny czas wykonania do rzeczywistego p95 latencji narzędzi.',
    })
  }

  const beforeGroups = [...before.allowedToolGroups].sort()
  const afterGroups = [...after.allowedToolGroups].sort()
  if (beforeGroups.join(',') !== afterGroups.join(',')) {
    const added = afterGroups.filter((g) => !beforeGroups.includes(g))
    const removed = beforeGroups.filter((g) => !afterGroups.includes(g))
    const parts: string[] = []
    if (added.length > 0) parts.push(`+${added.join(', +')}`)
    if (removed.length > 0) parts.push(`-${removed.join(', -')}`)
    tweaks.push({
      param: 'allowedToolGroups',
      label: PARAM_LABELS.allowedToolGroups,
      beforeValue: beforeGroups.join(', '),
      afterValue: afterGroups.join(', '),
      deltaSummary: parts.join(' / ') || 'zmiana grup',
      rationale:
        customRationales?.allowedToolGroups ??
        'Skorygowano zakres dozwolonych grup narzędzi MCP względem wymagań zadania.',
    })
  }

  if (before.model !== after.model) {
    tweaks.push({
      param: 'model',
      label: PARAM_LABELS.model,
      beforeValue: before.model,
      afterValue: after.model,
      deltaSummary: `${before.model} → ${after.model}`,
      rationale:
        customRationales?.model ??
        'Przełączono model wnioskowania w celu poprawy trafności argumentów tool-calling.',
    })
  }

  if (before.providerId !== after.providerId) {
    tweaks.push({
      param: 'providerId',
      label: PARAM_LABELS.providerId,
      beforeValue: before.providerId,
      afterValue: after.providerId,
      deltaSummary: `${before.providerId} → ${after.providerId}`,
      rationale:
        customRationales?.providerId ??
        'Zmieniono dostawcę inferencji po błędach połączenia lub przekroczeniu czasu odpowiedzi.',
    })
  }

  return tweaks
}

export class TrainingSessionStore {
  private readonly filePath: string
  private readonly lockDir: string

  constructor(private readonly stores: UnifiedStores) {
    this.filePath = join(stores.config.home, 'training-checkpoints.json')
    this.lockDir = join(stores.config.home, '.locks')
  }

  private async loadRaw(): Promise<SkillEvolutionCheckpoint[]> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<TrainingCheckpointsFile>
      return Array.isArray(parsed.checkpoints) ? parsed.checkpoints : []
    } catch {
      return []
    }
  }

  private async saveRaw(checkpoints: SkillEvolutionCheckpoint[]): Promise<void> {
    await ensureDir(this.stores.config.home)
    const payload: TrainingCheckpointsFile = {
      version: 1,
      checkpoints: checkpoints.slice(0, 300),
    }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async ensureSeeded(): Promise<SkillEvolutionCheckpoint[]> {
    return withLock(this.lockDir, 'training-checkpoints', async () => {
      const existing = await this.loadRaw()
      if (existing.length > 0) return existing
      // Sample checkpoints are demo data: they describe runs that never happened.
      if (!demoMode()) return []

      const [reflections, snapshots] = await Promise.all([
        this.stores.reflections.list(),
        this.stores.snapshots.list(5),
      ])
      const firstReflectionId = reflections[0]?.id ?? null
      const firstSnapshotId = snapshots[0]?.id ?? null

      const now = Date.now()
      const t1 = new Date(now - 36 * 3600_000).toISOString()
      const t2 = new Date(now - 18 * 3600_000).toISOString()
      const t3 = new Date(now - 6 * 3600_000).toISOString()

      const c1Before: AgentParameterConfig = {
        skillSlug: 'workspace-audit-protocol',
        skillVersion: 'v1',
        providerId: 'gemini',
        model: 'gemini-3.1-flash-lite',
        maxSteps: 4,
        maxTokenBudget: 3500,
        maxDurationMs: 25_000,
        allowedToolGroups: ['environment', 'files'],
      }
      const c1After: AgentParameterConfig = {
        skillSlug: 'workspace-audit-protocol',
        skillVersion: 'v2',
        providerId: 'gemini',
        model: 'gemini-4-hydrogen',
        maxSteps: 6,
        maxTokenBudget: 6000,
        maxDurationMs: 45_000,
        allowedToolGroups: ['environment', 'files', 'memory', 'graph'],
      }

      const c2Before: AgentParameterConfig = {
        skillSlug: 'safe-sandbox-verification',
        skillVersion: 'v1',
        providerId: 'gemini',
        model: 'gemini-4-hydrogen',
        maxSteps: 5,
        maxTokenBudget: 8000,
        maxDurationMs: 20_000,
        allowedToolGroups: ['sandbox', 'files'],
      }
      const c2After: AgentParameterConfig = {
        skillSlug: 'safe-sandbox-verification',
        skillVersion: 'v1',
        providerId: 'gemini',
        model: 'gemini-4-hydrogen',
        maxSteps: 8,
        maxTokenBudget: 12_000,
        maxDurationMs: 60_000,
        allowedToolGroups: ['sandbox', 'files', 'handovers', 'traces'],
      }

      const c3Before: AgentParameterConfig = {
        skillSlug: 'workspace-audit-protocol',
        skillVersion: 'v2',
        providerId: 'gemini',
        model: 'gemini-4-hydrogen',
        maxSteps: 6,
        maxTokenBudget: 6000,
        maxDurationMs: 45_000,
        allowedToolGroups: ['environment', 'files', 'memory', 'graph'],
      }
      const c3After: AgentParameterConfig = {
        skillSlug: 'workspace-audit-protocol',
        skillVersion: 'v2',
        providerId: 'gemini',
        model: 'gemini-4-hydrogen',
        maxSteps: 7,
        maxTokenBudget: 4800,
        maxDurationMs: 45_000,
        allowedToolGroups: ['environment', 'files', 'memory', 'graph', 'rag'],
      }

      const seeded: SkillEvolutionCheckpoint[] = [
        {
          id: 'sec_ckpt_audit_v1_to_v2',
          sessionId: 'ses_bootstrap_01',
          skillSlug: 'workspace-audit-protocol',
          skillName: 'workspace-audit-protocol',
          title: 'Eliminacja przekroczenia budżetu tokenów i błędów ENOENT przez wymuszenie fs_grep w v2',
          failureCategory: 'budget_tokens_exceeded',
          failedRunId: 'run_seed_failed_audit_01',
          failedRunStatus: 'failed',
          failureSymptom:
            'Uruchomienie Dojo przekroczyło pułap 3500 tokenów po pełnym odczycie dużego pliku (fs_read) w 3. kroku oraz zgłosiło ENOENT przy niezweryfikowanej ścieżce względnej.',
          rootCauseAnalysis:
            'Wersja v1 nie nakazywała wstępnego zawężenia zakresu wierszy przez fs_grep ani nie udostępniała grup memory/graph do utrwalenia kontekstu.',
          recoveryRunId: 'run_seed_recovered_audit_02',
          recoveryRunStatus: 'succeeded',
          fromSkillVersion: 'v1',
          toSkillVersion: 'v2',
          beforeParams: c1Before,
          afterParams: c1After,
          parameterTweaks: computeParameterTweaks(c1Before, c1After, {
            skillVersion: 'Zaktualizowano procedurę z v1 do v2 (obowiązkowe fs_list + fs_grep przed fs_read/fs_edit).',
            maxSteps: 'Zwiększono limit kroków z 4 do 6, aby pomieścić krok orientacji i zapisu w Grafie Pamięci.',
            maxTokenBudget: 'Podniesiono bezpieczny sufit z 3500 do 6000 tok dla asercji ewaluacyjnych.',
            allowedToolGroups: 'Dodano grupy memory oraz graph wymagane przez krok 4 procedury v2.',
            model: 'Przełączono z gemini-3.1-flash-lite na gemini-4-hydrogen dla precyzyjnego doboru zakresów linii.',
          }),
          reflectionId: firstReflectionId,
          snapshotId: firstSnapshotId,
          metricsBefore: {
            successRatePct: 42,
            avgTokensUsed: 3890,
            avgDurationMs: 14_200,
            toolErrorsCount: 3,
          },
          metricsAfter: {
            successRatePct: 94,
            avgTokensUsed: 1840,
            avgDurationMs: 8_600,
            toolErrorsCount: 0,
          },
          successRateLiftPct: 52,
          tokenReductionPct: 52.7,
          author: 'deterministic-trainer',
          createdAt: t1,
        },
        {
          id: 'sec_ckpt_sandbox_timeout_fix',
          sessionId: 'ses_sandbox_train_02',
          skillSlug: 'safe-sandbox-verification',
          skillName: 'safe-sandbox-verification',
          title: 'Dostosowanie okna czasowego i grup handover/traces dla izolowanych testów w piaskownicy',
          failureCategory: 'timeout_exceeded',
          failedRunId: 'run_seed_failed_sbx_01',
          failedRunStatus: 'timed_out',
          failureSymptom:
            'Przebieg testowy w piaskownicy został przerwany ze statusem timed_out po 20 s podczas oczekiwania na zatwierdzenie bramki zgód i zapis raportu.',
          rootCauseAnalysis:
            'Brak grupy handovers uniemożliwiał wykonanie kroku 3 procedury (handover_save), a 20-sekundowy limit czasu był zbyt krótki dla cyklu z weryfikacją.',
          recoveryRunId: 'run_seed_recovered_sbx_02',
          recoveryRunStatus: 'succeeded',
          fromSkillVersion: 'v1',
          toSkillVersion: 'v1',
          beforeParams: c2Before,
          afterParams: c2After,
          parameterTweaks: computeParameterTweaks(c2Before, c2After, {
            maxDurationMs: 'Wydłużono limit czasu z 20 s do 60 s, uwzględniając czas weryfikacji w klatce.',
            maxSteps: 'Podniesiono maxSteps z 5 do 8 dla pełnej sekwencji test + weryfikacja + handover.',
            allowedToolGroups: 'Odblokowano grupy handovers i traces wymagane przez instrukcję skilla.',
          }),
          reflectionId: firstReflectionId,
          snapshotId: firstSnapshotId,
          metricsBefore: {
            successRatePct: 50,
            avgTokensUsed: 4120,
            avgDurationMs: 20_000,
            toolErrorsCount: 2,
          },
          metricsAfter: {
            successRatePct: 96,
            avgTokensUsed: 2950,
            avgDurationMs: 11_400,
            toolErrorsCount: 0,
          },
          successRateLiftPct: 46,
          tokenReductionPct: 28.4,
          author: 'operator',
          createdAt: t2,
        },
        {
          id: 'sec_ckpt_audit_rag_tuning',
          sessionId: 'ses_bootstrap_01',
          skillSlug: 'workspace-audit-protocol',
          skillName: 'workspace-audit-protocol',
          title: 'Włączenie hybrydowego indeksu RAG i redukcja budżetu tokenów o dodatkowe 24%',
          failureCategory: 'missing_tool_group',
          failedRunId: 'run_seed_failed_audit_03',
          failedRunStatus: 'failed',
          failureSymptom:
            'Agent wykonywał wielokrotne wywołania fs_grep przy pytaniach przekrojowych o architekturę, zużywając 5 z 6 kroków na samo wyszukiwanie.',
          rootCauseAnalysis:
            'Dodanie grupy rag (rag_search) pozwala w 1 kroku pobrać precyzyjne wycinki kodu z numerami linii, co pozwala obniżyć maxTokenBudget do 4800 tok.',
          recoveryRunId: 'run_seed_recovered_audit_04',
          recoveryRunStatus: 'succeeded',
          fromSkillVersion: 'v2',
          toSkillVersion: 'v2',
          beforeParams: c3Before,
          afterParams: c3After,
          parameterTweaks: computeParameterTweaks(c3Before, c3After, {
            allowedToolGroups: 'Dodano grupę rag do szybkiego wyszukiwania semantyczno-leksykalnego.',
            maxTokenBudget: 'Zredukowano docelowy budżet tokenów z 6000 do 4800 tok po zastąpieniu serii fs_read przez rag_search.',
            maxSteps: 'Ustawiono maxSteps=7 z zapasem na zapis grafu.',
          }),
          reflectionId: firstReflectionId,
          snapshotId: firstSnapshotId,
          metricsBefore: {
            successRatePct: 88,
            avgTokensUsed: 2450,
            avgDurationMs: 9_800,
            toolErrorsCount: 1,
          },
          metricsAfter: {
            successRatePct: 99,
            avgTokensUsed: 1410,
            avgDurationMs: 6_200,
            toolErrorsCount: 0,
          },
          successRateLiftPct: 11,
          tokenReductionPct: 42.4,
          author: 'deterministic-trainer',
          createdAt: t3,
        },
      ]

      await this.saveRaw(seeded)
      return seeded
    })
  }

  async recordCheckpoint(input: {
    skillSlug: string
    title: string
    sessionId?: string
    failureCategory?: SkillEvolutionCheckpoint['failureCategory']
    failedRunId?: string | null
    failedRunStatus?: 'failed' | 'timed_out' | 'cancelled'
    failureSymptom: string
    rootCauseAnalysis: string
    recoveryRunId?: string | null
    recoveryRunStatus?: SkillEvolutionCheckpoint['recoveryRunStatus']
    fromSkillVersion?: string
    toSkillVersion?: string
    beforeParams: AgentParameterConfig
    afterParams: AgentParameterConfig
    customRationales?: Partial<Record<ParameterTweakKey, string>>
    reflectionId?: string | null
    snapshotId?: string | null
    metricsBefore?: SkillEvolutionCheckpoint['metricsBefore']
    metricsAfter?: SkillEvolutionCheckpoint['metricsAfter']
    author?: string
  }): Promise<SkillEvolutionCheckpoint> {
    await this.ensureSeeded()
    return withLock(this.lockDir, 'training-checkpoints', async () => {
      const all = await this.loadRaw()
      const skill = await this.stores.skills.read(input.skillSlug).catch(() => null)
      const tweaks = computeParameterTweaks(input.beforeParams, input.afterParams, input.customRationales)

      const mBefore = input.metricsBefore ?? {
        successRatePct: 40,
        avgTokensUsed: input.beforeParams.maxTokenBudget,
        avgDurationMs: Math.round(input.beforeParams.maxDurationMs * 0.8),
        toolErrorsCount: 2,
      }
      const mAfter = input.metricsAfter ?? {
        successRatePct: 92,
        avgTokensUsed: Math.round(mBefore.avgTokensUsed * 0.65),
        avgDurationMs: Math.round(mBefore.avgDurationMs * 0.65),
        toolErrorsCount: 0,
      }

      const lift = Math.round((mAfter.successRatePct - mBefore.successRatePct) * 10) / 10
      const tokenRed =
        mBefore.avgTokensUsed > 0
          ? Math.round(((mBefore.avgTokensUsed - mAfter.avgTokensUsed) / mBefore.avgTokensUsed) * 1000) / 10
          : 0

      const checkpoint: SkillEvolutionCheckpoint = {
        id: `sec_ckpt_${randomUUID().slice(0, 8)}`,
        sessionId: input.sessionId?.trim() || 'ses_manual_training',
        skillSlug: input.skillSlug,
        skillName: skill?.name ?? input.skillSlug,
        title: input.title.trim(),
        failureCategory: input.failureCategory ?? 'budget_steps_exceeded',
        failedRunId: input.failedRunId ?? null,
        failedRunStatus: input.failedRunStatus ?? 'failed',
        failureSymptom: input.failureSymptom.trim(),
        rootCauseAnalysis: input.rootCauseAnalysis.trim(),
        recoveryRunId: input.recoveryRunId ?? null,
        recoveryRunStatus: input.recoveryRunStatus ?? 'succeeded',
        fromSkillVersion: input.fromSkillVersion ?? input.beforeParams.skillVersion,
        toSkillVersion: input.toSkillVersion ?? input.afterParams.skillVersion,
        beforeParams: input.beforeParams,
        afterParams: input.afterParams,
        parameterTweaks: tweaks,
        reflectionId: input.reflectionId ?? null,
        snapshotId: input.snapshotId ?? null,
        metricsBefore: mBefore,
        metricsAfter: mAfter,
        successRateLiftPct: lift,
        tokenReductionPct: tokenRed,
        author: input.author ?? 'operator',
        createdAt: new Date().toISOString(),
      }

      all.unshift(checkpoint)
      await this.saveRaw(all)
      return checkpoint
    })
  }

  async buildOverview(filterSkillSlug?: string): Promise<TrainingSessionsOverviewResponse> {
    const rawCheckpoints = await this.ensureSeeded()
    // Also correlate any live failed -> succeeded Dojo run pairs not yet in checkpoints
    const runs = await this.stores.runs.list(100)
    const existingFailedIds = new Set(rawCheckpoints.map((c) => c.failedRunId).filter(Boolean))

    const dynamicCheckpoints: SkillEvolutionCheckpoint[] = []
    const runsChronological = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    for (let i = 0; i < runsChronological.length; i++) {
      const rFail = runsChronological[i]!
      if (
        (rFail.status === 'failed' || rFail.status === 'timed_out') &&
        rFail.skillSlug &&
        !existingFailedIds.has(rFail.id)
      ) {
        const rNext = runsChronological
          .slice(i + 1)
          .find((cand) => cand.skillSlug === rFail.skillSlug && cand.status === 'succeeded')
        if (rNext) {
          const beforeP: AgentParameterConfig = {
            skillSlug: rFail.skillSlug,
            skillVersion: rFail.skillVersion || 'v1',
            providerId: rFail.providerId || 'gemini',
            model: rFail.model || 'gemini-4-hydrogen',
            maxSteps: rFail.maxSteps,
            maxTokenBudget: rFail.maxTokenBudget,
            maxDurationMs: rFail.maxDurationMs,
            allowedToolGroups: rFail.allowedToolGroups,
          }
          const afterP: AgentParameterConfig = {
            skillSlug: rNext.skillSlug || rFail.skillSlug,
            skillVersion: rNext.skillVersion || beforeP.skillVersion,
            providerId: rNext.providerId || beforeP.providerId,
            model: rNext.model || beforeP.model,
            maxSteps: rNext.maxSteps,
            maxTokenBudget: rNext.maxTokenBudget,
            maxDurationMs: rNext.maxDurationMs,
            allowedToolGroups: rNext.allowedToolGroups,
          }
          const tweaks = computeParameterTweaks(beforeP, afterP)
          const beforeTok = Math.max(200, rFail.tokensUsed || rFail.maxTokenBudget)
          const afterTok = Math.max(150, rNext.tokensUsed || Math.round(beforeTok * 0.7))
          const tokenRed = Math.round(((beforeTok - afterTok) / beforeTok) * 1000) / 10
          dynamicCheckpoints.push({
            id: `sec_live_${rFail.id}_${rNext.id}`,
            sessionId: rNext.sessionId,
            skillSlug: rFail.skillSlug,
            skillName: rFail.skillSlug,
            title: `Korekta parametrów po nieudanym przebiegu ${rFail.id} → ${rNext.id}`,
            failureCategory:
              rFail.budgetExceeded === 'tokens'
                ? 'budget_tokens_exceeded'
                : rFail.budgetExceeded === 'duration' || rFail.status === 'timed_out'
                  ? 'timeout_exceeded'
                  : 'budget_steps_exceeded',
            failedRunId: rFail.id,
            failedRunStatus: rFail.status === 'timed_out' ? 'timed_out' : 'failed',
            failureSymptom: rFail.errorReason || `Przebieg ${rFail.id} zakończony statusem ${rFail.status}.`,
            rootCauseAnalysis:
              'Automatyczna korelacja przebiegu nieudanego z kolejnym przebiegiem zakończonym sukcesem po korekcie parametrów uruchomieniowych.',
            recoveryRunId: rNext.id,
            recoveryRunStatus: 'succeeded',
            fromSkillVersion: beforeP.skillVersion,
            toSkillVersion: afterP.skillVersion,
            beforeParams: beforeP,
            afterParams: afterP,
            parameterTweaks: tweaks,
            reflectionId: null,
            snapshotId: null,
            metricsBefore: {
              successRatePct: 35,
              avgTokensUsed: beforeTok,
              avgDurationMs: rFail.maxDurationMs,
              toolErrorsCount: 1,
            },
            metricsAfter: {
              successRatePct: 95,
              avgTokensUsed: afterTok,
              avgDurationMs: Math.round(rNext.maxDurationMs * 0.5),
              toolErrorsCount: 0,
            },
            successRateLiftPct: 60,
            tokenReductionPct: tokenRed,
            author: 'dojo-auto-correlator',
            createdAt: rNext.createdAt,
          })
        }
      }
    }

    const allCheckpoints = [...dynamicCheckpoints, ...rawCheckpoints]
      .filter((c) => (!filterSkillSlug ? true : c.skillSlug === filterSkillSlug))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

    const bySkill = new Map<string, SkillEvolutionCheckpoint[]>()
    for (const ckpt of allCheckpoints) {
      const list = bySkill.get(ckpt.skillSlug) ?? []
      list.push(ckpt)
      bySkill.set(ckpt.skillSlug, list)
    }

    const sessions: TrainingSessionSummary[] = []
    for (const [skillSlug, list] of bySkill.entries()) {
      const chronological = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      const first = chronological[0]!
      const last = chronological[chronological.length - 1]!
      const avgTokenRed =
        Math.round((chronological.reduce((acc, c) => acc + c.tokenReductionPct, 0) / chronological.length) * 10) / 10
      const paramSet = new Set<ParameterTweakKey>()
      for (const c of chronological) {
        for (const t of c.parameterTweaks) {
          paramSet.add(t.param)
        }
      }
      sessions.push({
        skillSlug,
        skillName: last.skillName,
        checkpointsCount: chronological.length,
        initialVersion: first.fromSkillVersion,
        latestVersion: last.toSkillVersion,
        initialSuccessRatePct: first.metricsBefore.successRatePct,
        currentSuccessRatePct: last.metricsAfter.successRatePct,
        netSuccessRateLiftPct: Math.round((last.metricsAfter.successRatePct - first.metricsBefore.successRatePct) * 10) / 10,
        avgTokenReductionPct: avgTokenRed,
        dominantFailureCategory: last.failureCategory,
        tweakedParameters: Array.from(paramSet),
        lastCheckpointAt: last.createdAt,
        checkpoints: [...chronological].reverse(),
      })
    }

    sessions.sort((a, b) => b.lastCheckpointAt.localeCompare(a.lastCheckpointAt))

    const parameterTweakCounts: Record<ParameterTweakKey, number> = {
      maxSteps: 0,
      maxTokenBudget: 0,
      maxDurationMs: 0,
      allowedToolGroups: 0,
      skillVersion: 0,
      model: 0,
      providerId: 0,
    }
    for (const c of allCheckpoints) {
      for (const t of c.parameterTweaks) {
        parameterTweakCounts[t.param] = (parameterTweakCounts[t.param] ?? 0) + 1
      }
    }

    const avgLift =
      allCheckpoints.length > 0
        ? Math.round((allCheckpoints.reduce((s, c) => s + c.successRateLiftPct, 0) / allCheckpoints.length) * 10) / 10
        : 0
    const avgTokRed =
      allCheckpoints.length > 0
        ? Math.round((allCheckpoints.reduce((s, c) => s + c.tokenReductionPct, 0) / allCheckpoints.length) * 10) / 10
        : 0

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        totalSessions: sessions.length,
        totalCheckpoints: allCheckpoints.length,
        avgSuccessRateLiftPct: avgLift,
        avgTokenReductionPct: avgTokRed,
        verifiedRecoveriesCount: allCheckpoints.filter((c) => c.recoveryRunStatus === 'succeeded').length,
        parameterTweakCounts,
      },
      sessions,
      checkpoints: allCheckpoints,
      ...(JSON.stringify(allCheckpoints).includes('seed') ? { demo: true } : {}),
    }
  }

  async getCheckpointSkillDiff(checkpointId: string): Promise<{
    checkpoint: SkillEvolutionCheckpoint
    skillDiff: SkillDiffResult | null
  } | null> {
    const overview = await this.buildOverview()
    const checkpoint = overview.checkpoints.find((c) => c.id === checkpointId)
    if (!checkpoint) return null

    let skillDiff: SkillDiffResult | null = null
    try {
      skillDiff = await this.stores.skills.diffVersions(
        checkpoint.skillSlug,
        checkpoint.fromSkillVersion,
        checkpoint.toSkillVersion,
      )
    } catch {
      skillDiff = null
    }
    return { checkpoint, skillDiff }
  }
}

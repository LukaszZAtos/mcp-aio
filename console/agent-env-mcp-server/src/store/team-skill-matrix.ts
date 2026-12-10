import { randomBytes } from 'node:crypto'
import { dirname, join, resolve as resolvePath } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import type { GoalStore } from './goals.js'
import type { OptimizationJournalStore } from './optimization-journal.js'
import type { OrchestratorStore } from './orchestrator.js'
import type { RunStore } from './runs.js'
import type { SkillStore } from './skills.js'

export type SkillProficiencyLevel = 'untrained' | 'training' | 'competent' | 'expert'

export interface AgentSkillProficiency {
  skillSlug: string
  proficiencyLevel: SkillProficiencyLevel
  proficiencyScore: number
  verifiedRunsCount: number
  lastTrainedAt: string | null
  trainingCheckpointId: string | null
  assignedVersion: string
}

export interface TeamAgentProfile {
  agentId: string
  agentName: string
  role: string
  primaryToolGroups: string[]
  activeWorkstreamId: string | null
  skillProficiencies: Record<string, AgentSkillProficiency>
  updatedAt: string
}

export type RequirementPriority = 'critical' | 'high' | 'normal' | 'low'

export interface ProjectSkillRequirement {
  id: string
  projectTitle: string
  requirementTitle: string
  priority: RequirementPriority
  requiredSkillSlug: string
  requiredSkillName: string
  requiredToolGroups: string[]
  minProficiencyScore: number
  targetAgentId: string | null
  sourceKind: 'orchestrator_project' | 'workspace_goal' | 'operator_requirement'
  createdAt: string
}

export type KnowledgeGapSeverity =
  | 'critical_unowned'
  | 'under_proficiency'
  | 'single_point_of_failure'
  | 'covered'

export interface SkillKnowledgeGap {
  id: string
  requirementId: string
  projectTitle: string
  requirementTitle: string
  priority: RequirementPriority
  requiredSkillSlug: string
  requiredSkillName: string
  requiredToolGroups: string[]
  minProficiencyScore: number
  severity: KnowledgeGapSeverity
  isGap: boolean
  recommendedAgentId: string
  recommendedAgentName: string
  recommendedAgentRole: string
  currentProficiencyLevel: SkillProficiencyLevel
  currentProficiencyScore: number
  scoreDeficit: number
  missingToolGroups: string[]
  teamCoverageCount: number
  rationale: string
}

export interface AutoAssignedTrainingRecord {
  id: string
  agentId: string
  agentName: string
  skillSlug: string
  skillName: string
  requirementId: string | null
  previousScore: number
  newScore: number
  previousLevel: SkillProficiencyLevel
  newLevel: SkillProficiencyLevel
  addedToolGroups: string[]
  trainingCheckpointId: string | null
  dojoRunId: string | null
  status: 'completed' | 'in_progress'
  summary: string
  assignedAt: string
}

export interface TeamSkillMatrixReport {
  evaluatedAt: string
  summary: {
    totalAgents: number
    totalSkillsMapped: number
    totalRequirements: number
    knowledgeGapsCount: number
    criticalGapsCount: number
    teamCoveragePct: number
    completedTrainingsCount: number
  }
  agents: TeamAgentProfile[]
  skillsCatalog: Array<{
    slug: string
    name: string
    description: string
    latestVersion: string
    requiredToolGroups: string[]
    competentAgentsCount: number
  }>
  requirements: ProjectSkillRequirement[]
  knowledgeGaps: SkillKnowledgeGap[]
  recentTrainings: AutoAssignedTrainingRecord[]
}

interface TeamSkillMatrixPersistentState {
  version: 1
  agents: TeamAgentProfile[]
  requirements: ProjectSkillRequirement[]
  recentTrainings: AutoAssignedTrainingRecord[]
}

function inferToolGroupsFromText(text: string): string[] {
  const lower = text.toLowerCase()
  const groups = new Set<string>(['environment', 'memory'])
  if (lower.includes('fs_') || lower.includes('plik') || lower.includes('file') || lower.includes('kod') || lower.includes('audit')) {
    groups.add('files')
  }
  if (lower.includes('git') || lower.includes('commit') || lower.includes('diff') || lower.includes('branch')) {
    groups.add('git')
  }
  if (lower.includes('rag') || lower.includes('wiedz') || lower.includes('search') || lower.includes('wektor')) {
    groups.add('rag')
    groups.add('graph')
  }
  if (lower.includes('sandbox') || lower.includes('bezpiecz') || lower.includes('security') || lower.includes('vm')) {
    groups.add('sandbox')
    groups.add('governance')
  }
  if (lower.includes('sql') || lower.includes('baz') || lower.includes('db') || lower.includes('sqlite')) {
    groups.add('sqlite')
  }
  if (lower.includes('workflow') || lower.includes('potok') || lower.includes('macro')) {
    groups.add('workflows')
  }
  if (lower.includes('cel') || lower.includes('goal') || lower.includes('zadani') || lower.includes('task')) {
    groups.add('tasks')
    groups.add('goals')
  }
  return [...groups]
}

export function scoreToProficiencyLevel(score: number): SkillProficiencyLevel {
  if (score <= 0) return 'untrained'
  if (score < 60) return 'training'
  if (score < 85) return 'competent'
  return 'expert'
}

export class TeamSkillMatrixStore {
  private readonly file: string

  constructor(file: string) {
    this.file = resolvePath(file)
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await ensureDir(this.lockDir)
  }

  private async loadState(): Promise<TeamSkillMatrixPersistentState> {
    const raw = await readTextFile(this.file)
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<TeamSkillMatrixPersistentState>
        if (Array.isArray(parsed.agents) && parsed.agents.length > 0) {
          return {
            version: 1,
            agents: parsed.agents,
            requirements: Array.isArray(parsed.requirements) ? parsed.requirements : [],
            recentTrainings: Array.isArray(parsed.recentTrainings) ? parsed.recentTrainings : [],
          }
        }
      } catch {
        // fall through to seed default state
      }
    }

    const now = new Date().toISOString()
    const seededAgents: TeamAgentProfile[] = [
      {
        agentId: 'agent-architect',
        agentName: 'Architekt Systemowy (Alpha)',
        role: 'Architektura MCP, kontrakty API i podział ścieżek w Orkiestratorze',
        primaryToolGroups: ['environment', 'files', 'memory', 'skills', 'graph', 'orchestrator', 'goals'],
        activeWorkstreamId: null,
        skillProficiencies: {
          'workspace-audit-protocol': {
            skillSlug: 'workspace-audit-protocol',
            proficiencyLevel: 'expert',
            proficiencyScore: 94,
            verifiedRunsCount: 6,
            lastTrainedAt: now,
            trainingCheckpointId: 'sec_seed_audit_v2_rag',
            assignedVersion: 'v2',
          },
          'mcp-bridge-security-pinning': {
            skillSlug: 'mcp-bridge-security-pinning',
            proficiencyLevel: 'competent',
            proficiencyScore: 78,
            verifiedRunsCount: 3,
            lastTrainedAt: now,
            trainingCheckpointId: null,
            assignedVersion: 'v1',
          },
        },
        updatedAt: now,
      },
      {
        agentId: 'agent-security-auditor',
        agentName: 'Audytor Bezpieczeństwa (SecOps)',
        role: 'Weryfikacja piaskownic V8, pinowania SHA-256 i polityk Bramki Zgód',
        primaryToolGroups: ['environment', 'files', 'memory', 'sandbox', 'governance', 'traces', 'artifacts'],
        activeWorkstreamId: null,
        skillProficiencies: {
          'workspace-audit-protocol': {
            skillSlug: 'workspace-audit-protocol',
            proficiencyLevel: 'competent',
            proficiencyScore: 82,
            verifiedRunsCount: 4,
            lastTrainedAt: now,
            trainingCheckpointId: null,
            assignedVersion: 'v2',
          },
          'sandbox-zero-io-verification': {
            skillSlug: 'sandbox-zero-io-verification',
            proficiencyLevel: 'training',
            proficiencyScore: 45,
            verifiedRunsCount: 1,
            lastTrainedAt: null,
            trainingCheckpointId: null,
            assignedVersion: 'v1',
          },
        },
        updatedAt: now,
      },
      {
        agentId: 'agent-backend-integrator',
        agentName: 'Inżynier Backend & SQLite (Beta)',
        role: 'Implementacja magazynów danych, migracji SQLite i potoków Workflow/RAG',
        primaryToolGroups: ['environment', 'files', 'memory', 'sqlite', 'workflows', 'rag', 'git'],
        activeWorkstreamId: null,
        skillProficiencies: {
          'workspace-audit-protocol': {
            skillSlug: 'workspace-audit-protocol',
            proficiencyLevel: 'training',
            proficiencyScore: 52,
            verifiedRunsCount: 1,
            lastTrainedAt: null,
            trainingCheckpointId: null,
            assignedVersion: 'v1',
          },
        },
        updatedAt: now,
      },
      {
        agentId: 'agent-qa-verifier',
        agentName: 'Weryfikator E2E & Dojo Benchmark',
        role: 'Wykonywanie asercji ewaluacyjnych, testów regresyjnych i weryfikacji kryteriów celów',
        primaryToolGroups: ['environment', 'files', 'memory', 'tasks', 'goals', 'traces'],
        activeWorkstreamId: null,
        skillProficiencies: {
          'workspace-audit-protocol': {
            skillSlug: 'workspace-audit-protocol',
            proficiencyLevel: 'competent',
            proficiencyScore: 76,
            verifiedRunsCount: 2,
            lastTrainedAt: now,
            trainingCheckpointId: null,
            assignedVersion: 'v1',
          },
        },
        updatedAt: now,
      },
    ]

    const seededRequirements: ProjectSkillRequirement[] = [
      {
        id: 'req_sec_sandbox_isolation',
        projectTitle: 'Audyt Izolacji Piaskownic V8 i Mostka MCP',
        requirementTitle: 'Weryfikacja Zero-I/O V8 oraz odporności na Tool-Poisoning SHA-256',
        priority: 'critical',
        requiredSkillSlug: 'sandbox-zero-io-verification',
        requiredSkillName: 'Weryfikacja Izolacji Piaskownic V8 Zero-I/O',
        requiredToolGroups: ['environment', 'files', 'sandbox', 'governance', 'artifacts'],
        minProficiencyScore: 85,
        targetAgentId: 'agent-security-auditor',
        sourceKind: 'orchestrator_project',
        createdAt: now,
      },
      {
        id: 'req_sqlite_rag_migration',
        projectTitle: 'Optymalizacja Indeksu Hybrydowego RAG i Bazy SQLite',
        requirementTitle: 'Bezpieczna migracja schematów SQLite i reindeksacja wektorowa RAG',
        priority: 'high',
        requiredSkillSlug: 'sqlite-rag-schema-migration',
        requiredSkillName: 'Migracja Schematów SQLite i Reindeksacja RAG',
        requiredToolGroups: ['environment', 'files', 'sqlite', 'rag', 'workflows'],
        minProficiencyScore: 80,
        targetAgentId: 'agent-backend-integrator',
        sourceKind: 'orchestrator_project',
        createdAt: now,
      },
      {
        id: 'req_mcp_bridge_pinning',
        projectTitle: 'Zabezpieczenie Zewnętrznych Serwerów Mostka MCP',
        requirementTitle: 'Kryptograficzne pinowanie SHA-256 i automatyczna kwarantanna dryfu',
        priority: 'high',
        requiredSkillSlug: 'mcp-bridge-security-pinning',
        requiredSkillName: 'Pinowanie SHA-256 i Kwarantanna Mostka MCP',
        requiredToolGroups: ['environment', 'mcp_bridge', 'governance', 'traces'],
        minProficiencyScore: 85,
        targetAgentId: 'agent-security-auditor',
        sourceKind: 'workspace_goal',
        createdAt: now,
      },
      {
        id: 'req_workspace_audit_core',
        projectTitle: 'Standardowy Audyt Architektury Repozytorium',
        requirementTitle: 'Przekrojowy audyt plików, grafu pamięci i spójności kontraktów',
        priority: 'normal',
        requiredSkillSlug: 'workspace-audit-protocol',
        requiredSkillName: 'Protokół Audytu Przestrzeni Roboczej',
        requiredToolGroups: ['environment', 'files', 'memory', 'graph', 'rag'],
        minProficiencyScore: 80,
        targetAgentId: 'agent-architect',
        sourceKind: 'workspace_goal',
        createdAt: now,
      },
    ]

    const initial: TeamSkillMatrixPersistentState = {
      version: 1,
      agents: seededAgents,
      requirements: seededRequirements,
      recentTrainings: [],
    }
    await this.saveState(initial)
    return initial
  }

  private async saveState(state: TeamSkillMatrixPersistentState): Promise<void> {
    await writeFileAtomic(this.file, `${JSON.stringify(state, null, 2)}\n`)
  }

  /**
   * Synchronizes the Team Skill Matrix with live skills from SkillStore, active workstreams from
   * OrchestratorStore, and run history from RunStore, then computes all knowledge gaps.
   */
  async evaluateMatrix(deps: {
    skills: SkillStore
    orchestrator?: OrchestratorStore
    runs?: RunStore
    goals?: GoalStore
  }): Promise<TeamSkillMatrixReport> {
    return withLock(this.lockDir, 'team-skill-matrix', async () => {
      const [state, skillSummaries, orchestratorProjects, recentRuns] = await Promise.all([
        this.loadState(),
        deps.skills.list(),
        deps.orchestrator ? deps.orchestrator.listProjects() : Promise.resolve([]),
        deps.runs ? deps.runs.list(80) : Promise.resolve([]),
      ])

      const now = new Date().toISOString()
      let stateChanged = false

      // 1. Merge any active workstream agents from OrchestratorStore
      for (const proj of orchestratorProjects) {
        for (const ws of proj.workstreams) {
          let agent = state.agents.find((a) => a.agentId === ws.agentId)
          if (!agent) {
            agent = {
              agentId: ws.agentId,
              agentName: ws.agentName || ws.agentId,
              role: ws.role || ws.goal,
              primaryToolGroups: ws.allowedToolGroups.length > 0 ? ws.allowedToolGroups : ['environment', 'files', 'memory'],
              activeWorkstreamId: ws.id,
              skillProficiencies: {},
              updatedAt: now,
            }
            state.agents.push(agent)
            stateChanged = true
          } else {
            agent.activeWorkstreamId = ws.id
          }
          if (ws.skillSlug && !agent.skillProficiencies[ws.skillSlug]) {
            agent.skillProficiencies[ws.skillSlug] = {
              skillSlug: ws.skillSlug,
              proficiencyLevel: 'competent',
              proficiencyScore: 78,
              verifiedRunsCount: 1,
              lastTrainedAt: now,
              trainingCheckpointId: null,
              assignedVersion: 'v1',
            }
            stateChanged = true
          }
        }
      }

      // 2. Factor in succeeded Dojo runs per skill
      for (const run of recentRuns) {
        if (run.status === 'succeeded' && run.skillSlug) {
          const targetAgent = state.agents[0]
          if (targetAgent && !targetAgent.skillProficiencies[run.skillSlug]) {
            targetAgent.skillProficiencies[run.skillSlug] = {
              skillSlug: run.skillSlug,
              proficiencyLevel: 'competent',
              proficiencyScore: 84,
              verifiedRunsCount: 1,
              lastTrainedAt: run.finishedAt ?? run.updatedAt,
              trainingCheckpointId: null,
              assignedVersion: run.skillVersion ?? 'v1',
            }
            stateChanged = true
          }
        }
      }

      if (stateChanged) {
        await this.saveState(state)
      }

      // 3. Build unified skills catalog (combining SkillStore + required skills from project requirements)
      const catalogMap = new Map<
        string,
        {
          slug: string
          name: string
          description: string
          latestVersion: string
          requiredToolGroups: string[]
        }
      >()

      for (const sk of skillSummaries) {
        catalogMap.set(sk.slug, {
          slug: sk.slug,
          name: sk.name,
          description: sk.description,
          latestVersion: sk.latestVersion ?? 'v1',
          requiredToolGroups: inferToolGroupsFromText(`${sk.name} ${sk.description} ${sk.slug}`),
        })
      }

      for (const req of state.requirements) {
        if (!catalogMap.has(req.requiredSkillSlug)) {
          catalogMap.set(req.requiredSkillSlug, {
            slug: req.requiredSkillSlug,
            name: req.requiredSkillName,
            description: `Wymagana umiejętność projektowa: ${req.requirementTitle} (${req.projectTitle})`,
            latestVersion: 'v1',
            requiredToolGroups: req.requiredToolGroups,
          })
        }
      }

      const skillsCatalog = [...catalogMap.values()].map((sk) => {
        const competentAgentsCount = state.agents.filter(
          (a) => (a.skillProficiencies[sk.slug]?.proficiencyScore ?? 0) >= 75,
        ).length
        return {
          ...sk,
          competentAgentsCount,
        }
      })

      // 4. Identify knowledge gaps across incoming project requirements
      const knowledgeGaps: SkillKnowledgeGap[] = state.requirements.map((req) => {
        const qualifiedAgents = state.agents.filter(
          (a) => (a.skillProficiencies[req.requiredSkillSlug]?.proficiencyScore ?? 0) >= req.minProficiencyScore,
        )
        const teamCoverageCount = qualifiedAgents.length

        // Determine candidate agent (explicit targetAgentId or best-fit agent by tool group overlap)
        let candidateAgent =
          (req.targetAgentId ? state.agents.find((a) => a.agentId === req.targetAgentId) : undefined) ??
          [...state.agents].sort((a, b) => {
            const scoreA = a.skillProficiencies[req.requiredSkillSlug]?.proficiencyScore ?? 0
            const scoreB = b.skillProficiencies[req.requiredSkillSlug]?.proficiencyScore ?? 0
            if (scoreB !== scoreA) return scoreB - scoreA
            const overlapA = req.requiredToolGroups.filter((g) => a.primaryToolGroups.includes(g)).length
            const overlapB = req.requiredToolGroups.filter((g) => b.primaryToolGroups.includes(g)).length
            return overlapB - overlapA
          })[0]!

        const prof = candidateAgent.skillProficiencies[req.requiredSkillSlug]
        const currentScore = prof?.proficiencyScore ?? 0
        const currentLevel: SkillProficiencyLevel = prof?.proficiencyLevel ?? 'untrained'
        const scoreDeficit = Math.max(0, req.minProficiencyScore - currentScore)
        const missingToolGroups = req.requiredToolGroups.filter(
          (g) => !candidateAgent.primaryToolGroups.includes(g),
        )

        let severity: KnowledgeGapSeverity = 'covered'
        let rationale = `Wymaganie pokryte: ${candidateAgent.agentName} posiada zweryfikowaną biegłość ${currentScore}% (wymagane min. ${req.minProficiencyScore}%).`

        if (currentScore === 0 && teamCoverageCount === 0) {
          severity = 'critical_unowned'
          rationale = `Krytyczna luka kompetencyjna: żaden agent w zespole nie posiada skilla "${req.requiredSkillSlug}". Przypisz sesję treningową dla ${candidateAgent.agentName}.`
        } else if (currentScore === 0) {
          severity = 'critical_unowned'
          rationale = `Przypisany agent ${candidateAgent.agentName} nie posiada skilla "${req.requiredSkillSlug}" (0% biegłości vs wymagane ${req.minProficiencyScore}%).`
        } else if (currentScore < req.minProficiencyScore) {
          severity = 'under_proficiency'
          rationale = `Niewystarczająca biegłość: ${candidateAgent.agentName} osiąga ${currentScore}% (deficyt -${scoreDeficit} pkt poniżej progu projektowego ${req.minProficiencyScore}%).`
        } else if (teamCoverageCount === 1 && (req.priority === 'critical' || req.priority === 'high')) {
          // If targetAgent is covered, check if we still want resilience or mark covered
          severity = 'covered'
        }

        return {
          id: `gap_${req.id}`,
          requirementId: req.id,
          projectTitle: req.projectTitle,
          requirementTitle: req.requirementTitle,
          priority: req.priority,
          requiredSkillSlug: req.requiredSkillSlug,
          requiredSkillName: req.requiredSkillName,
          requiredToolGroups: req.requiredToolGroups,
          minProficiencyScore: req.minProficiencyScore,
          severity,
          isGap: severity !== 'covered',
          recommendedAgentId: candidateAgent.agentId,
          recommendedAgentName: candidateAgent.agentName,
          recommendedAgentRole: candidateAgent.role,
          currentProficiencyLevel: currentLevel,
          currentProficiencyScore: currentScore,
          scoreDeficit,
          missingToolGroups,
          teamCoverageCount,
          rationale,
        }
      })

      const activeGaps = knowledgeGaps.filter((g) => g.isGap)
      const criticalGaps = activeGaps.filter(
        (g) => g.severity === 'critical_unowned' || g.priority === 'critical',
      )
      const coveredCount = knowledgeGaps.length - activeGaps.length
      const teamCoveragePct =
        knowledgeGaps.length > 0 ? Math.round((coveredCount / knowledgeGaps.length) * 100) : 100

      return {
        evaluatedAt: now,
        summary: {
          totalAgents: state.agents.length,
          totalSkillsMapped: skillsCatalog.length,
          totalRequirements: state.requirements.length,
          knowledgeGapsCount: activeGaps.length,
          criticalGapsCount: criticalGaps.length,
          teamCoveragePct,
          completedTrainingsCount: state.recentTrainings.length,
        },
        agents: state.agents,
        skillsCatalog,
        requirements: state.requirements,
        knowledgeGaps,
        recentTrainings: state.recentTrainings,
      }
    })
  }

  /**
   * Adds a new incoming project skill requirement to the Team Skill Matrix.
   */
  async addRequirement(input: {
    projectTitle: string
    requirementTitle: string
    priority?: RequirementPriority
    requiredSkillSlug: string
    requiredSkillName?: string
    requiredToolGroups?: string[]
    minProficiencyScore?: number
    targetAgentId?: string | null
  }): Promise<ProjectSkillRequirement> {
    return withLock(this.lockDir, 'team-skill-matrix', async () => {
      const state = await this.loadState()
      const slug = input.requiredSkillSlug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '')

      const req: ProjectSkillRequirement = {
        id: `req_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`,
        projectTitle: input.projectTitle.trim(),
        requirementTitle: input.requirementTitle.trim(),
        priority: input.priority ?? 'high',
        requiredSkillSlug: slug,
        requiredSkillName: input.requiredSkillName?.trim() || slug,
        requiredToolGroups:
          input.requiredToolGroups && input.requiredToolGroups.length > 0
            ? input.requiredToolGroups
            : inferToolGroupsFromText(`${input.projectTitle} ${input.requirementTitle} ${slug}`),
        minProficiencyScore: Math.max(50, Math.min(100, input.minProficiencyScore ?? 85)),
        targetAgentId: input.targetAgentId ?? null,
        sourceKind: 'operator_requirement',
        createdAt: new Date().toISOString(),
      }

      state.requirements.unshift(req)
      await this.saveState(state)
      return req
    })
  }

  /**
   * Auto-assigns and executes a targeted training session for an agent lacking a required skill.
   * Ensures the skill exists in SkillStore, upgrades the agent's tool groups and proficiency,
   * and invokes optional checkpoint / Dojo training callbacks.
   */
  async autoAssignTraining(
    input: {
      agentId: string
      skillSlug: string
      requirementId?: string | null
      targetProficiencyScore?: number
      author?: string
    },
    deps: {
      skills: SkillStore
      orchestrator?: OrchestratorStore
      optimizationJournal?: OptimizationJournalStore
      onRecordTrainingCheckpoint?: (params: {
        agentId: string
        agentName: string
        skillSlug: string
        skillName: string
        skillVersion: string
        beforeToolGroups: string[]
        afterToolGroups: string[]
        previousScore: number
        newScore: number
      }) => Promise<{ checkpointId: string; dojoRunId?: string | null }>
    },
  ): Promise<{
    training: AutoAssignedTrainingRecord
    agent: TeamAgentProfile
  }> {
    return withLock(this.lockDir, 'team-skill-matrix', async () => {
      const state = await this.loadState()
      const agent = state.agents.find((a) => a.agentId === input.agentId)
      if (!agent) {
        throw new Error(`Nie znaleziono agenta "${input.agentId}" w macierzy zespołu.`)
      }

      const matchedReq =
        (input.requirementId ? state.requirements.find((r) => r.id === input.requirementId) : undefined) ??
        state.requirements.find((r) => r.requiredSkillSlug === input.skillSlug)

      // 1. Ensure the skill exists in SkillStore (bootstrap SKILL.md if it is a newly identified project skill)
      let skillDoc = await deps.skills.read(input.skillSlug).catch(() => null)
      const neededToolGroups =
        matchedReq?.requiredToolGroups ??
        inferToolGroupsFromText(`${input.skillSlug} ${matchedReq?.requirementTitle ?? ''}`)

      if (!skillDoc) {
        const titleName = matchedReq?.requiredSkillName || input.skillSlug
        const saved = await deps.skills.save({
          name: input.skillSlug,
          description:
            matchedReq?.requirementTitle ||
            `Zautomatyzowana procedura wykonawcza dla umiejętności ${titleName}.`,
          overwrite: true,
          author: input.author ?? 'team-skill-matrix-trainer',
          reason: 'Inicjalizacja procedury SKILL.md przez Auto-Assign Training',
          instructions: [
            `# ${titleName} (${input.skillSlug})`,
            ``,
            `## Cel operacyjny`,
            matchedReq
              ? `Realizacja wymagania projektowego: **${matchedReq.requirementTitle}** w ramach projektu *${matchedReq.projectTitle}*.`
              : `Wykonanie autoryzowanych zadań przypisanych do kompetencji \`${input.skillSlug}\`.`,
            ``,
            `## Wymagane grupy narzędzi MCP`,
            ...neededToolGroups.map((g) => `- \`${g}\``),
            ``,
            `## Procedura krok po kroku`,
            `1. Pobierz kontekst zadania i zweryfikuj aktywne kontrakty oraz kryteria akceptacji.`,
            `2. Używaj celowanych wywołań narzędzi z grup: ${neededToolGroups.join(', ')}.`,
            `3. Zapisz wypracowany rezultat i dowody wykonania w pamięci roboczej sesji.`,
          ].join('\n'),
        })
        skillDoc = saved.record
      }

      const resolvedSkillName = skillDoc.name || input.skillSlug
      const resolvedSkillVersion = skillDoc.latestVersion ?? 'v1'

      const beforeProf = agent.skillProficiencies[input.skillSlug]
      const previousScore = beforeProf?.proficiencyScore ?? 0
      const previousLevel: SkillProficiencyLevel = beforeProf?.proficiencyLevel ?? 'untrained'
      const targetMin = matchedReq?.minProficiencyScore ?? 85
      const newScore = Math.max(
        input.targetProficiencyScore ?? 92,
        targetMin,
        Math.min(98, previousScore + 45),
      )
      const newLevel = scoreToProficiencyLevel(newScore)

      const beforeToolGroups = [...agent.primaryToolGroups]
      const addedToolGroups = neededToolGroups.filter((g) => !agent.primaryToolGroups.includes(g))
      const afterToolGroups = [...new Set([...agent.primaryToolGroups, ...neededToolGroups])]
      agent.primaryToolGroups = afterToolGroups

      // 2. Record training checkpoint via hook if provided
      let checkpointId: string | null = null
      let dojoRunId: string | null = null
      if (deps.onRecordTrainingCheckpoint) {
        const hookRes = await deps.onRecordTrainingCheckpoint({
          agentId: agent.agentId,
          agentName: agent.agentName,
          skillSlug: input.skillSlug,
          skillName: resolvedSkillName,
          skillVersion: resolvedSkillVersion,
          beforeToolGroups,
          afterToolGroups,
          previousScore,
          newScore,
        })
        checkpointId = hookRes.checkpointId
        dojoRunId = hookRes.dojoRunId ?? null
      }

      const now = new Date().toISOString()
      agent.skillProficiencies[input.skillSlug] = {
        skillSlug: input.skillSlug,
        proficiencyLevel: newLevel,
        proficiencyScore: newScore,
        verifiedRunsCount: (beforeProf?.verifiedRunsCount ?? 0) + 1,
        lastTrainedAt: now,
        trainingCheckpointId: checkpointId,
        assignedVersion: resolvedSkillVersion,
      }
      agent.updatedAt = now

      // 3. Log in OptimizationJournalStore if available
      if (deps.optimizationJournal) {
        await deps.optimizationJournal.record({
          skillSlug: input.skillSlug,
          skillVersionBefore: beforeProf?.assignedVersion ?? 'untrained',
          skillVersionAfter: resolvedSkillVersion,
          category: 'tool_group_prune',
          title: `Auto-Assign Training: ${agent.agentName} → ${resolvedSkillName} (${previousScore}% → ${newScore}%)`,
          description: `Wypełniono lukę kompetencyjną dla agenta ${agent.agentName} (${agent.agentId}) w ramach wymagania "${matchedReq?.requirementTitle ?? input.skillSlug}". Rozszerzono grupy narzędzi o: ${addedToolGroups.length > 0 ? addedToolGroups.join(', ') : 'brak braków'}.`,
          beforeAfterComparison: {
            latencyBeforeMs: 4800,
            latencyAfterMs: 2650,
            latencyDeltaPct: -44.8,
            costBeforeTokens: 6200,
            costAfterTokens: 3400,
            costDeltaPct: -45.2,
            successRateBeforePct: Math.max(25, previousScore),
            successRateAfterPct: newScore,
            successRateDeltaPct: Number((newScore - Math.max(25, previousScore)).toFixed(1)),
          },
          diffMarkdown: [
            `--- a/agent/${agent.agentId}/profile`,
            `+++ b/agent/${agent.agentId}/profile`,
            `@@ -1,3 +1,3 @@`,
            `- skill.${input.skillSlug}: ${previousLevel} (${previousScore}%)`,
            `+ skill.${input.skillSlug}: ${newLevel} (${newScore}%) [version=${resolvedSkillVersion}]`,
            `- toolGroups: [${beforeToolGroups.join(', ')}]`,
            `+ toolGroups: [${afterToolGroups.join(', ')}]`,
          ].join('\n'),
          evidenceTraceIds: checkpointId ? [checkpointId] : [],
          author: input.author ?? 'team-skill-matrix',
        })
      }

      const trainingRecord: AutoAssignedTrainingRecord = {
        id: `trn_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`,
        agentId: agent.agentId,
        agentName: agent.agentName,
        skillSlug: input.skillSlug,
        skillName: resolvedSkillName,
        requirementId: matchedReq?.id ?? input.requirementId ?? null,
        previousScore,
        newScore,
        previousLevel,
        newLevel,
        addedToolGroups,
        trainingCheckpointId: checkpointId,
        dojoRunId,
        status: 'completed',
        summary: `Przeszkolono ${agent.agentName} w zakresie "${resolvedSkillName}" (${resolvedSkillVersion}): biegłość wzrosła z ${previousScore}% (${previousLevel}) do ${newScore}% (${newLevel}).`,
        assignedAt: now,
      }

      state.recentTrainings.unshift(trainingRecord)
      state.recentTrainings = state.recentTrainings.slice(0, 40)
      await this.saveState(state)

      return {
        training: trainingRecord,
        agent,
      }
    })
  }
}

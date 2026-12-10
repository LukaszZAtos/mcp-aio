import {
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  KeyRound,
  Layers,
  Lock,
  Network,
  PackagePlus,
  Play,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  Unlock,
  Vote,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatRelativeSeconds, formatTimestamp } from '../lib/api'
import type {
  AgentCapabilityBundle,
  AgentCoordinationHubOverview,
  AgentPresenceNode,
  AgentPresenceStatus,
  AgentSkillPullReceipt,
  AgentSwarmHelpRequest,
  BlackboardSlot,
  BlackboardSlotStatus,
  ConsensusCategory,
  ConsensusProposal,
  ConsensusVoteChoice,
  ContextHandoffCapsule,
  DojoRunPrefillDraft,
  EnvironmentDoctorReport,
  NavSection,
  SemanticResourceKind,
  SharedEnvSyncCheckpoint,
  SharedTeamEnvironmentPack,
  SharedToolSkillPlaybook,
  SwarmHelpCategory,
  SwarmToolbeltFederationReceipt,
  TaskAuctionBidResult,
  TaskBundleMatchResult,
  UniversalRegistrySkillEntry,
  UniversalSkillCategory,
  UniversalSkillDependencyResolution,
} from '../types'

interface Props {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string, draft?: DojoRunPrefillDraft) => void
}

type HubTab =
  | 'environment'
  | 'blackboard_locks'
  | 'consensus'
  | 'bundles'
  | 'presence_handoff'
  | 'playbooks'
  | 'universal_registry'

const BLACKBOARD_STATUS_META: Record<
  BlackboardSlotStatus,
  { label: string; badgeClass: string }
> = {
  verified: {
    label: 'Potwierdzony fakt (Verified)',
    badgeClass:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  in_progress: {
    label: 'W trakcie weryfikacji (In Progress)',
    badgeClass: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  },
  hypothesis: {
    label: 'Hipoteza robocza (Hypothesis)',
    badgeClass:
      'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  blocked: {
    label: 'Zablokowane (Blocked)',
    badgeClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
  },
}

export function AgentCoordinationHubView({ refreshSignal, onNavigate }: Props) {
  const [activeTab, setActiveTab] = useState<HubTab>('environment')
  const [data, setData] = useState<AgentCoordinationHubOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionBanner, setActionBanner] = useState<{
    kind: 'ok' | 'error'
    text: string
  } | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Blackboard filter & form state
  const [bbStatusFilter, setBbStatusFilter] = useState<'all' | BlackboardSlotStatus>('all')
  const [bbSearch, setBbSearch] = useState('')
  const [selectedSlotKey, setSelectedSlotKey] = useState<string | null>(null)
  const [bbKey, setBbKey] = useState('shared/contracts/mcp-gateway-session-schema')
  const [bbNamespace, setBbNamespace] = useState('shared-architecture')
  const [bbTitle, setBbTitle] = useState('')
  const [bbStatus, setBbStatus] = useState<BlackboardSlotStatus>('verified')
  const [bbSummary, setBbSummary] = useState('')
  const [bbOwnerId, setBbOwnerId] = useState('agent-arch-lead')
  const [bbOwnerRole, setBbOwnerRole] = useState('Architekt Systemowy AI')
  const [bbConfidence, setBbConfidence] = useState(95)
  const [bbEvidenceRefs, setBbEvidenceRefs] = useState('server.ts, agent-env-mcp-server/src/runtime.ts')
  const [bbSubmitting, setBbSubmitting] = useState(false)

  // Semantic lock form state
  const [lockKey, setLockKey] = useState('symbol:createMcpAioApp')
  const [lockKind, setLockKind] = useState<SemanticResourceKind>('code_symbol')
  const [lockAgentId, setLockAgentId] = useState('agent-backend-builder')
  const [lockRole, setLockRole] = useState('Inżynier Backend & MCP')
  const [lockIntent, setLockIntent] = useState(
    'Rejestracja nowych endpointów koordynacji wieloagentowej i walidacja schematów Zod',
  )
  const [lockTtlMinutes, setLockTtlMinutes] = useState(20)
  const [lockSubmitting, setLockSubmitting] = useState(false)

  // Consensus RFC state
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null)
  const [voteAgentId, setVoteAgentId] = useState('agent-qa-verifier')
  const [voteAgentRole, setVoteAgentRole] = useState('Quality & Regression Specialist')
  const [voteOptionId, setVoteOptionId] = useState('')
  const [voteChoice, setVoteChoice] = useState<ConsensusVoteChoice>('approve')
  const [voteWeight, setVoteWeight] = useState(1.2)
  const [voteRationale, setVoteRationale] = useState(
    'Opcja minimalizuje narzut tokenów schematu i zachowuje pełną izolację uprawnień.',
  )
  const [voteSubmitting, setVoteSubmitting] = useState(false)

  // New Consensus RFC form
  const [showNewProposalForm, setShowNewProposalForm] = useState(false)
  const [newRfcTitle, setNewRfcTitle] = useState('')
  const [newRfcCategory, setNewRfcCategory] =
    useState<ConsensusCategory>('architecture_contract')
  const [newRfcProblem, setNewRfcProblem] = useState('')
  const [newRfcAuthorId, setNewRfcAuthorId] = useState('agent-arch-lead')
  const [newRfcOption1Label, setNewRfcOption1Label] = useState('')
  const [newRfcOption1Summary, setNewRfcOption1Summary] = useState('')
  const [newRfcOption2Label, setNewRfcOption2Label] = useState('')
  const [newRfcOption2Summary, setNewRfcOption2Summary] = useState('')
  const [rfcSubmitting, setRfcSubmitting] = useState(false)

  // Smart Task-to-Bundle Matcher state
  const [taskObjectiveInput, setTaskObjectiveInput] = useState(
    'Przeprowadź audyt bezpieczeństwa OWASP i zweryfikuj reguły Approval Gate dla narzędzi shell i procesów',
  )
  const [matchResult, setMatchResult] = useState<TaskBundleMatchResult | null>(null)
  const [matchingTask, setMatchingTask] = useState(false)

  // Custom Bundle Assembly form
  const [showAssembleForm, setShowAssembleForm] = useState(false)
  const [bundleName, setBundleName] = useState('')
  const [bundleRole, setBundleRole] = useState('')
  const [bundleDesc, setBundleDesc] = useState('')
  const [bundleToolGroups, setBundleToolGroups] = useState('environment, workspace, memory, skills, traces')
  const [bundlePinnedTools, setBundlePinnedTools] = useState(
    'agent_shared_env_bootstrap, agent_blackboard_query, tool_search',
  )
  const [bundleSkills, setBundleSkills] = useState('mcp-tool-verification')
  const [bundleNamespace, setBundleNamespace] = useState('shared/custom-team/')
  const [bundleSubmitting, setBundleSubmitting] = useState(false)

  // Environment Dependency Doctor state
  const [doctorRunning, setDoctorRunning] = useState(false)

  // Presence heartbeat form state
  const [presAgentId, setPresAgentId] = useState('agent-perf-optimizer')
  const [presAgentName, setPresAgentName] = useState('Delta (Token & Latency Optimizer)')
  const [presRole, setPresRole] = useState('Inżynier Optymalizacji Kontekstu i Śladów')
  const [presStatus, setPresStatus] = useState<AgentPresenceStatus>('idle')
  const [presBundleSlug, setPresBundleSlug] = useState('fullstack-feature-implementer')
  const [presToolGroups, setPresToolGroups] = useState('environment, traces, memory, skills, workflows')
  const [presSkillSlugs, setPresSkillSlugs] = useState('mcp-tool-verification, repo-context-onboarding')
  const [presContextPct, setPresContextPct] = useState(19)
  const [presTaskSummary, setPresTaskSummary] = useState('Gotowy do przejęcia zadań optymalizacyjnych')
  const [presSubmitting, setPresSubmitting] = useState(false)

  // Capability-Scored Task Auction state
  const [auctionTitle, setAuctionTitle] = useState('Weryfikacja kontraktów API i testy regresji E2E')
  const [auctionObjective, setAuctionObjective] = useState(
    'Uruchom testy regresji i zweryfikuj zgodność schematów Zod oraz izolację uprawnień Approval Gate',
  )
  const [auctionToolGroups, setAuctionToolGroups] = useState('evals, traces, workspace, processes')
  const [auctionSkills, setAuctionSkills] = useState('mcp-tool-verification')
  const [auctionResult, setAuctionResult] = useState<TaskAuctionBidResult | null>(null)
  const [auctionRunning, setAuctionRunning] = useState(false)

  // Zero-Loss Context Handoff Capsule state
  const [handoffFromId, setHandoffFromId] = useState('agent-backend-builder')
  const [handoffFromRole, setHandoffFromRole] = useState('Inżynier Backend & MCP')
  const [handoffToId, setHandoffToId] = useState('agent-qa-verifier')
  const [handoffToRole, setHandoffToRole] = useState('Inżynier Jakości, Ewaluacji i Regresji')
  const [handoffTitle, setHandoffTitle] = useState('Przekazanie wdrożonych endpointów MCP do weryfikacji E2E')
  const [handoffSummary, setHandoffSummary] = useState(
    'Zaimplementowano 6 nowych narzędzi MCP koordynacji wieloagentowej oraz endpointy REST /api/coordination-hub/*.',
  )
  const [handoffNextSteps, setHandoffNextSteps] = useState(
    'Uruchom Suite 42 w self-improvement.test.ts, Zweryfikuj transfer blokad semantycznych, Potwierdź wynik na Blackboardzie',
  )
  const [handoffSubmitting, setHandoffSubmitting] = useState(false)

  // Shared Composite Tool-Skill Playbook composer state
  const [showPlaybookForm, setShowPlaybookForm] = useState(false)
  const [pbName, setPbName] = useState('')
  const [pbCategory, setPbCategory] =
    useState<SharedToolSkillPlaybook['category']>('coordination')
  const [pbDesc, setPbDesc] = useState('')
  const [pbRoles, setPbRoles] = useState('Inżynier Backend & MCP')
  const [pbToolGroups, setPbToolGroups] = useState('environment, workspace, memory, skills, evals')
  const [pbSkills, setPbSkills] = useState('mcp-tool-verification')
  const [pbStep1Title, setPbStep1Title] = useState('Bootstrap manifestu i weryfikacja skilli')
  const [pbStep1Tool, setPbStep1Tool] = useState('agent_env_dependency_doctor')
  const [pbStep2Title, setPbStep2Title] = useState('Publikacja zweryfikowanego artefaktu na Blackboard')
  const [pbStep2Tool, setPbStep2Tool] = useState('agent_blackboard_upsert')
  const [pbSubmitting, setPbSubmitting] = useState(false)

  // MCP Universal Registry state
  const [uregQuery, setUregQuery] = useState('')
  const [uregCategoryFilter, setUregCategoryFilter] = useState<'all' | UniversalSkillCategory>('all')
  const [showUregForm, setShowUregForm] = useState(false)
  const [uregSlug, setUregSlug] = useState('')
  const [uregName, setUregName] = useState('')
  const [uregArtifactKind, setUregArtifactKind] = useState<'skill' | 'tool_definition'>('skill')
  const [uregCat, setUregCat] = useState<UniversalSkillCategory>('coordination')
  const [uregDesc, setUregDesc] = useState('')
  const [uregInstructions, setUregInstructions] = useState(
    '# Custom Global Skill\n1. Sprawdź zależności DAG.\n2. Wykonaj operację z dowodem.\n3. Zapisz wynik na Blackboardzie.',
  )
  const [uregAuthor, setUregAuthor] = useState('architect-alpha')
  const [uregChangelog, setUregChangelog] = useState('Rejestracja nowej wersji skilla w Universal Registry')
  const [uregRequiresSkills, setUregRequiresSkills] = useState('multi-agent-orchestration, mcp-tool-verification')
  const [uregRequiresTools, setUregRequiresTools] = useState('agent_blackboard_query, agent_semantic_lock_acquire')
  const [uregToolGroups, setUregToolGroups] = useState('environment, skills, optimization_journal')
  const [uregPinnedTools, setUregPinnedTools] = useState('agent_blackboard_query, mcp_universal_registry_resolve_deps')
  const [uregSubmitting, setUregSubmitting] = useState(false)
  const [depResolution, setDepResolution] = useState<UniversalSkillDependencyResolution | null>(null)
  const [resolvingSlug, setResolvingSlug] = useState<string | null>(null)
  const [pullTargetAgentId, setPullTargetAgentId] = useState('coder-beta')
  const [pullingSlug, setPullingSlug] = useState<string | null>(null)
  const [verifyingSlug, setVerifyingSlug] = useState<string | null>(null)

  // Shared Team Environment Pack Assembler state
  const [showPackForm, setShowPackForm] = useState(false)
  const [packTitle, setPackTitle] = useState('')
  const [packDesc, setPackDesc] = useState('')
  const [packRootSkills, setPackRootSkills] = useState(
    'enterprise-api-contract-governance, security-approval-gate-auditing',
  )
  const [packTargetAgents, setPackTargetAgents] = useState('coder-beta, auditor-gamma')
  const [packProfileId, setPackProfileId] = useState('gateway')
  const [packSubmitting, setPackSubmitting] = useState(false)

  // Swarm Help & Sync Checkpoint state
  const [helpTitle, setHelpTitle] = useState('')
  const [helpCategory, setHelpCategory] = useState<SwarmHelpCategory>('architecture_unblock')
  const [helpUrgency, setHelpUrgency] = useState<'normal' | 'high' | 'critical'>('high')
  const [helpProblem, setHelpProblem] = useState('')
  const [helpRequiredSkills, setHelpRequiredSkills] = useState('mcp-tool-verification')
  const [helpSubmitting, setHelpSubmitting] = useState(false)
  const [checkpointLabel, setCheckpointLabel] = useState('Synchronizacja środowiska i wersji Universal Registry')
  const [checkpointSubmitting, setCheckpointSubmitting] = useState(false)

  const loadHub = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<AgentCoordinationHubOverview>('/api/coordination-hub')
      setData(res)
      setError(null)
      if (!selectedSlotKey && res.blackboardSlots.length > 0) {
        setSelectedSlotKey(res.blackboardSlots[0]!.key)
      }
      if (!selectedProposalId && res.consensusProposals.length > 0) {
        const firstProp = res.consensusProposals[0]!
        setSelectedProposalId(firstProp.id)
        if (firstProp.options.length > 0) {
          setVoteOptionId(firstProp.options[0]!.id)
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się pobrać stanu Centrum Koordynacji i Wspólnego Środowiska.',
      )
    } finally {
      setLoading(false)
    }
  }, [selectedProposalId, selectedSlotKey])

  useEffect(() => {
    void loadHub()
  }, [loadHub, refreshSignal])

  const filteredBlackboardSlots = useMemo(() => {
    if (!data) return []
    const q = bbSearch.trim().toLowerCase()
    return data.blackboardSlots.filter((slot) => {
      if (bbStatusFilter !== 'all' && slot.status !== bbStatusFilter) return false
      if (!q) return true
      return (
        slot.key.toLowerCase().includes(q) ||
        slot.title.toLowerCase().includes(q) ||
        slot.summary.toLowerCase().includes(q) ||
        slot.namespace.toLowerCase().includes(q) ||
        slot.ownerAgentId.toLowerCase().includes(q) ||
        slot.ownerRole.toLowerCase().includes(q)
      )
    })
  }, [data, bbStatusFilter, bbSearch])

  const selectedSlot: BlackboardSlot | null = useMemo(() => {
    if (!data || data.blackboardSlots.length === 0) return null
    return (
      data.blackboardSlots.find((s) => s.key === selectedSlotKey) ??
      filteredBlackboardSlots[0] ??
      data.blackboardSlots[0] ??
      null
    )
  }, [data, selectedSlotKey, filteredBlackboardSlots])

  const selectedProposal: ConsensusProposal | null = useMemo(() => {
    if (!data || data.consensusProposals.length === 0) return null
    return (
      data.consensusProposals.find((p) => p.id === selectedProposalId) ??
      data.consensusProposals[0] ??
      null
    )
  }, [data, selectedProposalId])

  async function handleCopyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000)
    } catch {
      setActionBanner({ kind: 'error', text: 'Schowek niedostępny w tym kontekście przeglądarki.' })
    }
  }

  async function handleUpsertBlackboard(e: React.FormEvent) {
    e.preventDefault()
    if (!bbKey.trim() || !bbTitle.trim() || !bbSummary.trim()) return
    setBbSubmitting(true)
    setActionBanner(null)
    try {
      const evidenceRefs = bbEvidenceRefs
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{ slot: BlackboardSlot }>('/api/coordination-hub/blackboard', {
        method: 'POST',
        body: {
          key: bbKey.trim(),
          namespace: bbNamespace.trim() || 'shared-team',
          title: bbTitle.trim(),
          status: bbStatus,
          summary: bbSummary.trim(),
          ownerAgentId: bbOwnerId.trim() || 'agent-lead',
          ownerRole: bbOwnerRole.trim() || 'Specjalista MCP',
          confidencePct: Number(bbConfidence) || 85,
          evidenceRefs,
        },
      })
      setSelectedSlotKey(res.slot.key)
      setBbTitle('')
      setBbSummary('')
      setActionBanner({
        kind: 'ok',
        text: `Zapisano fakt "${res.slot.key}" (v${res.slot.version}) na tablicy Blackboard oraz w pamięci współdzielonej.`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd zapisu na tablicy Blackboard.',
      })
    } finally {
      setBbSubmitting(false)
    }
  }

  async function handleAcquireLock(e: React.FormEvent) {
    e.preventDefault()
    if (!lockKey.trim() || !lockAgentId.trim() || !lockIntent.trim()) return
    setLockSubmitting(true)
    setActionBanner(null)
    try {
      const res = await apiRequest<{
        acquired: boolean
        queued: boolean
        message: string
      }>('/api/coordination-hub/locks/acquire', {
        method: 'POST',
        body: {
          resourceKey: lockKey.trim(),
          resourceKind: lockKind,
          holderAgentId: lockAgentId.trim(),
          holderRole: lockRole.trim() || 'Specjalista MCP',
          intentDescription: lockIntent.trim(),
          ttlMinutes: Number(lockTtlMinutes) || 20,
        },
      })
      setActionBanner({
        kind: res.acquired ? 'ok' : 'error',
        text: res.message,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd zakładania blokady semantycznej.',
      })
    } finally {
      setLockSubmitting(false)
    }
  }

  async function handleReleaseLock(lockIdOrKey: string, holderAgentId: string) {
    setActionBanner(null)
    try {
      const res = await apiRequest<{
        released: boolean
        promotedNextAgentId: string | null
      }>('/api/coordination-hub/locks/release', {
        method: 'POST',
        body: {
          lockIdOrKey,
          agentId: holderAgentId,
        },
      })
      setActionBanner({
        kind: 'ok',
        text: res.promotedNextAgentId
          ? `Zwolniono blokadę "${lockIdOrKey}" i automatycznie awansowano oczekującego agenta: ${res.promotedNextAgentId}.`
          : `Zwolniono blokadę semantyczną "${lockIdOrKey}".`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd zwalniania blokady semantycznej.',
      })
    }
  }

  async function handleCastVote(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedProposal || !voteOptionId || !voteRationale.trim()) return
    setVoteSubmitting(true)
    setActionBanner(null)
    try {
      const res = await apiRequest<{ proposal: ConsensusProposal }>(
        '/api/coordination-hub/consensus/vote',
        {
          method: 'POST',
          body: {
            proposalId: selectedProposal.id,
            agentId: voteAgentId.trim(),
            agentRole: voteAgentRole.trim() || 'Specialist Agent',
            selectedOptionId: voteOptionId,
            choice: voteChoice,
            weight: Number(voteWeight) || 1.0,
            rationale: voteRationale.trim(),
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: `Zarejestrowano głos agenta ${voteAgentId} w RFC "${res.proposal.title}" (status: ${res.proposal.status}).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd rejestrowania głosu RFC.',
      })
    } finally {
      setVoteSubmitting(false)
    }
  }

  async function handleCreateProposal(e: React.FormEvent) {
    e.preventDefault()
    if (
      !newRfcTitle.trim() ||
      !newRfcProblem.trim() ||
      !newRfcOption1Label.trim() ||
      !newRfcOption2Label.trim()
    ) {
      return
    }
    setRfcSubmitting(true)
    setActionBanner(null)
    try {
      const res = await apiRequest<{ proposal: ConsensusProposal }>(
        '/api/coordination-hub/consensus/propose',
        {
          method: 'POST',
          body: {
            title: newRfcTitle.trim(),
            category: newRfcCategory,
            problemStatement: newRfcProblem.trim(),
            proposerAgentId: newRfcAuthorId.trim() || 'agent-arch-lead',
            quorumThresholdPct: 70,
            requiredVotersCount: 2,
            options: [
              {
                id: 'opt-a',
                label: newRfcOption1Label.trim(),
                technicalSummary:
                  newRfcOption1Summary.trim() || 'Wariant podstawowy o niskim narzucie kontekstowym.',
              },
              {
                id: 'opt-b',
                label: newRfcOption2Label.trim(),
                technicalSummary: newRfcOption2Summary.trim() || 'Wariant alternatywny.',
              },
            ],
          },
        },
      )
      setSelectedProposalId(res.proposal.id)
      setVoteOptionId(res.proposal.options[0]?.id ?? '')
      setShowNewProposalForm(false)
      setNewRfcTitle('')
      setNewRfcProblem('')
      setNewRfcOption1Label('')
      setNewRfcOption1Summary('')
      setNewRfcOption2Label('')
      setNewRfcOption2Summary('')
      setActionBanner({
        kind: 'ok',
        text: `Otwarto nową propozycję konsensusu RFC: "${res.proposal.title}".`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd tworzenia propozycji RFC.',
      })
    } finally {
      setRfcSubmitting(false)
    }
  }

  async function handleMatchTaskBundle(e?: React.FormEvent) {
    if (e) e.preventDefault()
    if (!taskObjectiveInput.trim()) return
    setMatchingTask(true)
    setActionBanner(null)
    try {
      const res = await apiRequest<TaskBundleMatchResult>(
        '/api/coordination-hub/bundles/match-task',
        {
          method: 'POST',
          body: { taskObjective: taskObjectiveInput.trim() },
        },
      )
      setMatchResult(res)
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd dopasowania pakietu narzędzi do zadania.',
      })
    } finally {
      setMatchingTask(false)
    }
  }

  async function handleAssembleBundle(e: React.FormEvent) {
    e.preventDefault()
    if (!bundleName.trim() || !bundleRole.trim() || !bundleDesc.trim()) return
    setBundleSubmitting(true)
    setActionBanner(null)
    try {
      const toolGroups = bundleToolGroups
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const pinnedTools = bundlePinnedTools
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const skillSlugs = bundleSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)

      const res = await apiRequest<{ bundle: AgentCapabilityBundle }>(
        '/api/coordination-hub/bundles/assemble',
        {
          method: 'POST',
          body: {
            name: bundleName.trim(),
            targetRole: bundleRole.trim(),
            description: bundleDesc.trim(),
            toolGroups: toolGroups.length > 0 ? toolGroups : ['environment', 'memory'],
            pinnedTools,
            skillSlugs,
            memoryNamespacePrefix: bundleNamespace.trim() || 'shared/team/',
          },
        },
      )
      setShowAssembleForm(false)
      setBundleName('')
      setBundleRole('')
      setBundleDesc('')
      setActionBanner({
        kind: 'ok',
        text: `Utworzono pakiet roli i narzędzi "${res.bundle.name}" (${res.bundle.slug}).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd składania pakietu roli agenta.',
      })
    } finally {
      setBundleSubmitting(false)
    }
  }

  function handleLaunchDojoWithBundle(bundle: AgentCapabilityBundle, customTask?: string) {
    onNavigate('dojo', undefined, {
      title: `Sesja Roli: ${bundle.name}`,
      prompt:
        customTask?.trim() ||
        `Działasz w roli "${bundle.targetRole}". Wykorzystaj pakiet narzędzi (${bundle.toolGroups.join(', ')}), przestrzeń pamięci "${bundle.memoryNamespacePrefix}" oraz tablicę Blackboard do wykonania zadania.`,
      skillSlug: bundle.skillSlugs[0] ?? null,
      allowedToolGroups: bundle.toolGroups,
      maxSteps: 10,
      maxTokenBudget: 48000,
    })
  }

  function handleLaunchDojoWithPlaybook(playbook: SharedToolSkillPlaybook) {
    const stepsText = playbook.steps
      .map(
        (s) =>
          `${s.stepOrder}. [${s.toolName}] ${s.title} -> cel: ${s.purpose}${
            s.blackboardOutputKey ? ` (Blackboard: "${s.blackboardOutputKey}")` : ''
          }`,
      )
      .join('\n')
    onNavigate('dojo', undefined, {
      title: `Playbook: ${playbook.name}`,
      prompt: `Wykonaj wielokrokowy potok narzędzi i skilli "${playbook.name}":\n${stepsText}`,
      skillSlug: playbook.requiredSkillSlugs[0] ?? null,
      allowedToolGroups: playbook.requiredToolGroups,
      maxSteps: Math.max(8, playbook.steps.length * 3),
      maxTokenBudget: 48000,
    })
  }

  async function handleRunEnvDoctor(autoProvisionMissing: boolean) {
    setDoctorRunning(true)
    setActionBanner(null)
    try {
      const res = await apiRequest<EnvironmentDoctorReport>(
        '/api/coordination-hub/env-doctor',
        {
          method: 'POST',
          body: { autoProvisionMissing },
        },
      )
      setActionBanner({
        kind: 'ok',
        text:
          res.provisionedSkillSlugs.length > 0
            ? `Doktor Środowiska automatycznie wygenerował i zainstalował brakujące skille w SkillStore: ${res.provisionedSkillSlugs.join(', ')} (Zdrowie: ${res.healthScorePct}%).`
            : `Audyt Doktora Środowiska zakończony — stan: ${res.healthScorePct}% (${res.issues.length} uwag).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd uruchamiania Doktora Środowiska.',
      })
    } finally {
      setDoctorRunning(false)
    }
  }

  async function handleRegisterPresence(e: React.FormEvent) {
    e.preventDefault()
    if (!presAgentId.trim() || !presAgentName.trim() || !presRole.trim()) return
    setPresSubmitting(true)
    setActionBanner(null)
    try {
      const mountedToolGroups = presToolGroups
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const mountedSkillSlugs = presSkillSlugs
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{ node: AgentPresenceNode }>(
        '/api/coordination-hub/presence',
        {
          method: 'POST',
          body: {
            agentId: presAgentId.trim(),
            agentName: presAgentName.trim(),
            role: presRole.trim(),
            status: presStatus,
            activeBundleSlug: presBundleSlug.trim() || 'rapid-code-builder-cursor-pack',
            mountedToolGroups,
            mountedSkillSlugs,
            contextWindowUtilizationPct: Number(presContextPct) || 20,
            currentTaskSummary: presTaskSummary.trim() || null,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: `Zaktualizowano obecność (Heartbeat) agenta "${res.node.agentName}" (${res.node.status}, kontekst: ${res.node.contextWindowUtilizationPct}%).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd aktualizacji obecności agenta.',
      })
    } finally {
      setPresSubmitting(false)
    }
  }

  async function handleRunTaskAuction(e: React.FormEvent) {
    e.preventDefault()
    if (!auctionTitle.trim() || !auctionObjective.trim()) return
    setAuctionRunning(true)
    setActionBanner(null)
    try {
      const requiredToolGroups = auctionToolGroups
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const requiredSkillSlugs = auctionSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<TaskAuctionBidResult>('/api/coordination-hub/auction', {
        method: 'POST',
        body: {
          taskTitle: auctionTitle.trim(),
          taskObjective: auctionObjective.trim(),
          requiredToolGroups,
          requiredSkillSlugs,
        },
      })
      setAuctionResult(res)
      setActionBanner({
        kind: 'ok',
        text: `Aukcja rozstrzygnięta: zadanie przydzielono agentowi "${res.winningAgentName}" (wynik: ${res.winningScorePct}%) i zapisano na Blackboardzie pod kluczem "${res.blackboardDelegationKey}".`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd aukcji zadania.',
      })
    } finally {
      setAuctionRunning(false)
    }
  }

  async function handleCreateHandoffCapsule(e: React.FormEvent) {
    e.preventDefault()
    if (
      !handoffFromId.trim() ||
      !handoffToId.trim() ||
      !handoffTitle.trim() ||
      !handoffSummary.trim()
    ) {
      return
    }
    setHandoffSubmitting(true)
    setActionBanner(null)
    try {
      const nextStepChecklist = handoffNextSteps
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{ capsule: ContextHandoffCapsule }>(
        '/api/coordination-hub/handoff-capsules',
        {
          method: 'POST',
          body: {
            fromAgentId: handoffFromId.trim(),
            fromAgentRole: handoffFromRole.trim() || 'Source Agent',
            toAgentId: handoffToId.trim(),
            toAgentRole: handoffToRole.trim() || 'Target Agent',
            taskTitle: handoffTitle.trim(),
            executiveSummary: handoffSummary.trim(),
            nextStepChecklist:
              nextStepChecklist.length > 0 ? nextStepChecklist : ['Kontynuuj weryfikację'],
            transferSemanticLocks: true,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: `Utworzono kapsułę Handoff SHA-256 (${res.capsule.capsuleSha256.slice(0, 12)}…) od ${res.capsule.fromAgentId} do ${res.capsule.toAgentId}. Przeniesione blokady semantyczne: ${res.capsule.transferredSemanticLocks.length}.`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd tworzenia kapsuły Handoff.',
      })
    } finally {
      setHandoffSubmitting(false)
    }
  }

  async function handleComposePlaybook(e: React.FormEvent) {
    e.preventDefault()
    if (!pbName.trim() || !pbDesc.trim() || !pbStep1Title.trim() || !pbStep2Title.trim()) {
      return
    }
    setPbSubmitting(true)
    setActionBanner(null)
    try {
      const requiredToolGroups = pbToolGroups
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const requiredSkillSlugs = pbSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{ playbook: SharedToolSkillPlaybook }>(
        '/api/coordination-hub/playbooks',
        {
          method: 'POST',
          body: {
            name: pbName.trim(),
            category: pbCategory,
            description: pbDesc.trim(),
            targetRole: pbRoles.trim() || 'Specjalista MCP',
            requiredToolGroups:
              requiredToolGroups.length > 0 ? requiredToolGroups : ['environment', 'memory'],
            requiredSkillSlugs,
            steps: [
              {
                title: pbStep1Title.trim(),
                toolName: pbStep1Tool.trim() || 'agent_env_dependency_doctor',
                skillSlug: requiredSkillSlugs[0] || null,
                purpose: 'Weryfikacja stanu wspólnego środowiska i zależności',
                blackboardOutputKey: 'shared/playbooks/step-1-verified',
              },
              {
                title: pbStep2Title.trim(),
                toolName: pbStep2Tool.trim() || 'agent_blackboard_upsert',
                skillSlug: null,
                purpose: 'Zapis potwierdzonego rezultatu dla kolejnych agentów',
                blackboardOutputKey: 'shared/playbooks/final-verified-output',
              },
            ],
          },
        },
      )
      setShowPlaybookForm(false)
      setPbName('')
      setPbDesc('')
      setActionBanner({
        kind: 'ok',
        text: `Opublikowano nowy wspólny potok narzędzi i skilli (Playbook): "${res.playbook.name}" (${res.playbook.slug}).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd zapisu Playbooka.',
      })
    } finally {
      setPbSubmitting(false)
    }
  }

  async function handleRegisterUniversalSkill(e: React.FormEvent) {
    e.preventDefault()
    if (!uregName.trim() || !uregDesc.trim() || !uregInstructions.trim()) return
    setUregSubmitting(true)
    setActionBanner(null)
    try {
      const requiresSkills = uregRequiresSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const requiresTools = uregRequiresTools
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const requiredToolGroups = uregToolGroups
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const pinnedMcpTools = uregPinnedTools
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{ entry: UniversalRegistrySkillEntry }>(
        '/api/coordination-hub/universal-registry/register',
        {
          method: 'POST',
          body: {
            slug: uregSlug.trim() || undefined,
            name: uregName.trim(),
            artifactKind: uregArtifactKind,
            category: uregCat,
            description: uregDesc.trim(),
            instructions: uregInstructions.trim(),
            authorAgentId: uregAuthor.trim() || 'architect-alpha',
            changelog: uregChangelog.trim() || undefined,
            requiresSkills,
            requiresTools,
            requiredToolGroups,
            pinnedMcpTools,
            syncToSkillStore: true,
          },
        },
      )
      setShowUregForm(false)
      setUregSlug('')
      setUregName('')
      setUregDesc('')
      setActionBanner({
        kind: 'ok',
        text: `Zarejestrowano w MCP Universal Registry: "${res.entry.name}" (${res.entry.slug} @ ${res.entry.semver} / ${res.entry.latestVersionId}) i zsynchronizowano z SkillStore.`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd rejestracji w MCP Universal Registry.',
      })
    } finally {
      setUregSubmitting(false)
    }
  }

  async function handleResolveSkillDeps(slug: string, autoInstall: boolean) {
    setResolvingSlug(slug)
    setActionBanner(null)
    try {
      const res = await apiRequest<UniversalSkillDependencyResolution>(
        '/api/coordination-hub/universal-registry/resolve-deps',
        {
          method: 'POST',
          body: {
            slug,
            autoInstallToSkillStore: autoInstall,
          },
        },
      )
      setDepResolution(res)
      setActionBanner({
        kind: 'ok',
        text: `Rozwiązano drzewo zależności DAG dla "${res.rootSlug}": kolejność instalacji [${res.installOrder.join(' → ')}]${
          res.autoInstalledSlugs.length > 0
            ? `, doinstalowano w SkillStore: ${res.autoInstalledSlugs.join(', ')}`
            : ''
        }.`,
      })
      if (autoInstall) {
        await loadHub()
      }
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd rozwiązywania drzewa zależności skilla.',
      })
    } finally {
      setResolvingSlug(null)
    }
  }

  async function handleRecordSkillUsage(slug: string, succeeded: boolean) {
    setActionBanner(null)
    try {
      const res = await apiRequest<{ entry: UniversalRegistrySkillEntry }>(
        '/api/coordination-hub/universal-registry/record-usage',
        {
          method: 'POST',
          body: {
            slug,
            succeeded,
            latencyMs: 280,
            tokensSaved: 2200,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: `Zaktualizowano telemetrię użycia skilla "${res.entry.slug}": skuteczność ${res.entry.successRatePct}%, nowy wynik rankingu: ${res.entry.effectivenessRankScore}/100 (${res.entry.usageCount} wywołań).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd zapisu telemetrii skilla.',
      })
    }
  }

  async function handlePullSkillToAgent(slug: string) {
    const targetId = pullTargetAgentId.trim() || 'coder-beta'
    setPullingSlug(slug)
    setActionBanner(null)
    try {
      const res = await apiRequest<{
        receipt: AgentSkillPullReceipt
        entry: UniversalRegistrySkillEntry
        agentPresence: AgentPresenceNode
      }>('/api/coordination-hub/universal-registry/pull', {
        method: 'POST',
        body: {
          slug,
          targetAgentId: targetId,
          includeTransitiveDeps: true,
        },
      })
      setActionBanner({
        kind: 'ok',
        text: `Pobrano (Pull) skill "${res.entry.slug}" @ v${res.entry.semver} wraz z zależnościami DAG [${res.receipt.resolvedDependencySlugs.join(' → ')}] na agenta "${res.agentPresence.agentName}". Pokwitowanie SHA-256: ${res.receipt.receiptSha256.slice(0, 12)}…`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd pobierania skilla do agenta (Pull).',
      })
    } finally {
      setPullingSlug(null)
    }
  }

  async function handleVerifyUniversalSkill(
    slug: string,
    status: 'peer_verified' | 'gold_standard',
  ) {
    setVerifyingSlug(slug)
    setActionBanner(null)
    try {
      const res = await apiRequest<{ entry: UniversalRegistrySkillEntry }>(
        '/api/coordination-hub/universal-registry/verify',
        {
          method: 'POST',
          body: {
            slug,
            verifierAgentId: 'auditor-gamma',
            status,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: `Zweryfikowano skill "${res.entry.slug}" statusem "${res.entry.verificationStatus}" (weryfikatorzy: ${(res.entry.verifiedByAgents ?? []).join(', ')}; ranking: ${res.entry.effectivenessRankScore}/100).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd weryfikacji skilla w Universal Registry.',
      })
    } finally {
      setVerifyingSlug(null)
    }
  }

  async function handleAssembleEnvPack(e: React.FormEvent) {
    e.preventDefault()
    if (!packTitle.trim() || !packDesc.trim()) return
    setPackSubmitting(true)
    setActionBanner(null)
    try {
      const rootSkillSlugs = packRootSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const targetAgentIds = packTargetAgents
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{ pack: SharedTeamEnvironmentPack }>(
        '/api/coordination-hub/env-packs/assemble',
        {
          method: 'POST',
          body: {
            title: packTitle.trim(),
            description: packDesc.trim(),
            rootSkillSlugs:
              rootSkillSlugs.length > 0 ? rootSkillSlugs : ['enterprise-api-contract-governance'],
            targetAgentIds,
            mcpProfileId: packProfileId,
            createdByAgent: 'architect-alpha',
          },
        },
      )
      setShowPackForm(false)
      setPackTitle('')
      setPackDesc('')
      setActionBanner({
        kind: 'ok',
        text: `Złożono pakiet wspólnego środowiska "${res.pack.title}" (${res.pack.slug}): rozwiązano ${res.pack.resolvedTransitiveSkillSlugs.length} skilli DAG i zamontowano na agentach: ${res.pack.mountedByAgents.join(', ')}.`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd składania pakietu wspólnego środowiska.',
      })
    } finally {
      setPackSubmitting(false)
    }
  }

  async function handleCreateSwarmHelp(e: React.FormEvent) {
    e.preventDefault()
    if (!helpTitle.trim() || !helpProblem.trim()) return
    setHelpSubmitting(true)
    setActionBanner(null)
    try {
      const requiredSkills = helpRequiredSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{ helpRequest: AgentSwarmHelpRequest }>(
        '/api/coordination-hub/swarm-help',
        {
          method: 'POST',
          body: {
            requesterAgentId: 'coder-beta',
            requesterRole: 'Full-Stack & UI Implementation Agent',
            title: helpTitle.trim(),
            category: helpCategory,
            urgency: helpUrgency,
            problemDescription: helpProblem.trim(),
            requiredSkills,
            requiredToolGroups: ['environment', 'evals', 'optimization_journal'],
          },
        },
      )
      setHelpTitle('')
      setHelpProblem('')
      setActionBanner({
        kind: 'ok',
        text: `Opublikowano prośbę o pomoc Swarm: "${res.helpRequest.title}". Automatycznie przypisano specjalistę: ${
          res.helpRequest.matchedHelperName ?? 'brak'
        } (${res.helpRequest.matchScorePct}% dopasowania).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd wysyłania zgłoszenia pomocy Swarm.',
      })
    } finally {
      setHelpSubmitting(false)
    }
  }

  async function handleResolveSwarmHelp(reqItem: AgentSwarmHelpRequest) {
    setActionBanner(null)
    try {
      const res = await apiRequest<{ helpRequest: AgentSwarmHelpRequest }>(
        `/api/coordination-hub/swarm-help/${reqItem.id}/resolve`,
        {
          method: 'POST',
          body: {
            resolvedByAgentId: reqItem.matchedHelperAgentId || 'auditor-gamma',
            resolutionSummary: `Zweryfikowano drzewo zależności DAG oraz reguły bezpieczeństwa dla "${reqItem.title}". Kontrakt potwierdzony i opublikowany na tablicy Blackboard.`,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: `Rozwiązano zgłoszenie Swarm "${res.helpRequest.title}" i opublikowano na tablicy Blackboard pod kluczem "${res.helpRequest.blackboardSlotKey}".`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd zamykania zgłoszenia pomocy Swarm.',
      })
    }
  }

  async function handleCreateSyncCheckpoint(e: React.FormEvent) {
    e.preventDefault()
    if (!checkpointLabel.trim()) return
    setCheckpointSubmitting(true)
    setActionBanner(null)
    try {
      const res = await apiRequest<{ checkpoint: SharedEnvSyncCheckpoint }>(
        '/api/coordination-hub/sync-checkpoints',
        {
          method: 'POST',
          body: {
            label: checkpointLabel.trim(),
            authorAgentId: 'architect-alpha',
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: `Rozgłoszono punkt synchronizacji środowiska SHA-256 (${res.checkpoint.checkpointSha256.slice(0, 12)}…) z przypiętymi wersjami ${res.checkpoint.pinnedSkillVersions.length} skilli Universal Registry.`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd tworzenia punktu synchronizacji.',
      })
    } finally {
      setCheckpointSubmitting(false)
    }
  }

  const [federatingToolbelt, setFederatingToolbelt] = useState(false)
  async function handleFederateSwarmToolbelt() {
    setFederatingToolbelt(true)
    setActionBanner(null)
    try {
      const res = await apiRequest<{ receipt: SwarmToolbeltFederationReceipt }>(
        '/api/coordination-hub/federate-toolbelt',
        {
          method: 'POST',
          body: {
            initiatorAgentId: 'architect-alpha',
            onlyGoldStandard: false,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: `Federacja Pasów Narzędzi i Skilli Roju zakończona! Zsynchronizowano ${res.receipt.unifiedSkillSlugs.length} skilli DAG i ${res.receipt.unifiedToolGroups.length} grup MCP na ${res.receipt.federatedAgentIds.length} agentach (SHA-256: ${res.receipt.federationSha256.slice(0, 14)}…).`,
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Błąd federacji pasów narzędziowych roju.',
      })
    } finally {
      setFederatingToolbelt(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-sm text-slate-500 dark:text-slate-400">
        Ładowanie Centrum Koordynacji i Wspólnego Środowiska Agentów…
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-rose-300 dark:border-rose-800/70 rounded-lg p-6 space-y-3">
        <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-semibold text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Błąd pobierania danych koordynacji wieloagentowej</span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300">{error}</p>
        <button
          type="button"
          onClick={() => void loadHub()}
          className="px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
        >
          Ponów próbę
        </button>
      </div>
    )
  }

  if (!data) return null
  const { manifest, doctorReport } = data
  const activeSemanticLocks = data.semanticLocks.filter((l) => l.status === 'active')

  return (
    <div className="space-y-6">
      {/* Header & Top Summary Bar */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                Multi-Agent Coordination &amp; Shared Env Hub
              </span>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                SHA-256: {manifest.manifestFingerprintSha256.slice(0, 16)}…
              </span>
            </div>
            <h2 className="text-base font-bold tracking-tight">
              Centrum Koordynacji Pracy Agentów AI, Wspólnego Środowiska, Narzędzi i Skilli
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
              Jednolite środowisko wykonawcze MCP umożliwiające wielu agentom AI współdzielenie
              potwierdzonych faktów na tablicy Blackboard, bezkolizyjne blokowanie zasobów
              semantycznych, głosowanie nad kontraktami RFC, aukcyjny podział zadań oraz
              bezstratne kapsuły Handoff SHA-256.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadHub()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Odśwież manifest</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('mcp-catalog')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
            >
              <Boxes className="w-3.5 h-3.5" />
              <span>Katalog MCP ({manifest.environmentReadiness.totalRegisteredTools})</span>
            </button>
            <button
              type="button"
              disabled={federatingToolbelt}
              onClick={() => void handleFederateSwarmToolbelt()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {federatingToolbelt ? 'Federacja…' : 'Federuj Pasy Narzędzi i Skille Roju'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('skills')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Biblioteka Skilli ({manifest.environmentReadiness.activeSkillsCount})</span>
            </button>
          </div>
        </div>

        {/* Key Operational Metrics Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Gotowość i Doktor Środowiska
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {doctorReport.healthScorePct}%
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              {manifest.environmentReadiness.totalRegisteredTools} narzędzi /{' '}
              {manifest.environmentReadiness.totalRegisteredToolGroups} grup
            </span>
          </div>

          <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Fakty na Blackboardzie
            </span>
            <span className="text-lg font-bold font-mono tabular-nums">
              {manifest.activeCoordinationState.verifiedFactsCount} /{' '}
              {manifest.activeCoordinationState.activeBlackboardSlotsCount}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              potwierdzonych ustaleń
            </span>
          </div>

          <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Blokady Semantyczne
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {manifest.activeCoordinationState.activeSemanticLocksCount}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              aktywnych rezerwacji
            </span>
          </div>

          <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Agenci Online &amp; Handoffy
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
              {data.agentPresence.length} / {data.handoffCapsules.length}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              aktywnych agentów / kapsuł SHA-256
            </span>
          </div>

          <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Pakiety Ról i Playbooki
            </span>
            <span className="text-lg font-bold font-mono tabular-nums">
              {data.capabilityBundles.length} / {data.playbooks.length}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              ról / wielokrokowych potoków
            </span>
          </div>

          <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Wspólna Pamięć &amp; Reguły
            </span>
            <span className="text-lg font-bold font-mono tabular-nums">
              {manifest.environmentReadiness.sharedMemoryEntriesCount}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              rekordów / {manifest.environmentReadiness.activePolicyRulesCount} reguł
            </span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800"
          role="tablist"
          aria-label="Moduły Centrum Koordynacji Agentów"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'environment'}
            onClick={() => setActiveTab('environment')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'environment'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>1. Wspólne Środowisko i Doktor Zależności</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'blackboard_locks'}
            onClick={() => setActiveTab('blackboard_locks')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'blackboard_locks'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>
              2. Tablica Blackboard ({data.blackboardSlots.length}) i Blokady (
              {activeSemanticLocks.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'consensus'}
            onClick={() => setActiveTab('consensus')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'consensus'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            <span>3. Konsensus RFC ({data.consensusProposals.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bundles'}
            onClick={() => setActiveTab('bundles')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'bundles'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>4. Pakiety Ról i Skilli ({data.capabilityBundles.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'presence_handoff'}
            onClick={() => setActiveTab('presence_handoff')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'presence_handoff'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>
              5. Obecność Agentów ({data.agentPresence.length}), Aukcje Zadań &amp; Handoff SHA-256 (
              {data.handoffCapsules.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'playbooks'}
            onClick={() => setActiveTab('playbooks')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'playbooks'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>6. Wspólne Potoki Narzędzi i Skilli — Playbooks ({data.playbooks.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'universal_registry'}
            onClick={() => setActiveTab('universal_registry')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'universal_registry'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5" />
            <span>
              7. MCP Universal Registry ({(data.universalRegistry ?? []).length}), Zależności DAG &amp; Pomoc Swarm
            </span>
          </button>
        </div>
      </section>

      {actionBanner && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            actionBanner.kind === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="underline font-medium cursor-pointer shrink-0"
          >
            Zamknij
          </button>
        </div>
      )}

      {/* TAB 1: SHARED ENVIRONMENT BOOTSTRAPPER, 1-CLICK MANIFEST & DEPENDENCY DOCTOR */}
      {activeTab === 'environment' && (
        <div className="space-y-6">
          {/* Environment Dependency Doctor & Auto-Provisioner Card */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <h3 className="text-sm font-bold">
                    Doktor Zależności Wspólnego Środowiska i Auto-Provisioner Skilli (Environment
                    Dependency Doctor)
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                      doctorReport.missingSkillsCount === 0
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    Zdrowie: {doctorReport.healthScorePct}%
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Weryfikuje spójność wszystkich pakietów ról ({doctorReport.bundlesAuditedCount}),
                  wielokrokowych Playbooków ({doctorReport.playbooksAuditedCount}) oraz plików
                  SKILL.md w SkillStore ({doctorReport.installedSkillsCount} zainstalowanych).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={doctorRunning}
                  onClick={() => void handleRunEnvDoctor(false)}
                  className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
                >
                  {doctorRunning ? 'Skanowanie…' : 'Skanuj Zależności'}
                </button>
                <button
                  type="button"
                  disabled={doctorRunning}
                  onClick={() => void handleRunEnvDoctor(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Napraw i Dozbrój Brakujące Skille (Auto-Provision)</span>
                </button>
              </div>
            </div>

            {doctorReport.issues.length === 0 ? (
              <div className="p-3.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  Wszystkie skille wymagane przez Pakiety Ról i Playbooki są zainstalowane w
                  SkillStore, a grupy narzędzi MCP i okna kontekstowe agentów są w normie.
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {doctorReport.issues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`p-3 rounded-md border text-xs space-y-1 ${
                      issue.status === 'provisioned'
                        ? 'bg-emerald-500/5 border-emerald-500/30'
                        : 'bg-amber-500/5 border-amber-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {issue.targetSlugOrKey}
                      </code>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                          issue.status === 'provisioned'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {issue.status === 'provisioned' ? 'AUTO-PROVISIONED' : issue.kind}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">{issue.description}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Wymagane przez: {issue.referencedBy}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-blue-500" />
                    <span>Zunifikowane Punkty Podłączenia Środowiska MCP (1-Click Endpoints)</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Wszystkie agenty podłączone do poniższych punktów współdzielą ten sam katalog
                    narzędzi, bibliotekę skilli, graf pamięci oraz tablicę Blackboard.
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  sesja: {manifest.sharedSessionId}
                </span>
              </div>

              <div className="space-y-3">
                {[
                  {
                    key: 'gateway',
                    label: 'Profil Gateway (Progressive Disclosure — 94% mniej tokenów schematu)',
                    desc: 'Zalecany dla większości agentów: udostępnia tool_search i tool_dispatch z dostępem do pełnego katalogu na żądanie.',
                    value: manifest.mcpEndpoints.gatewayProfileUrl,
                  },
                  {
                    key: 'orchestrator',
                    label: 'Profil Orchestrator (Koordynacja, Blackboard, Konsensus i Handoffy)',
                    desc: 'Dla agentów prowadzących i koordynatorów zarządzających podzadaniami oraz blokadami semantycznymi.',
                    value: manifest.mcpEndpoints.orchestratorProfileUrl,
                  },
                  {
                    key: 'full_http',
                    label: 'Pełny Strumień MCP Streamable HTTP (Wszystkie narzędzia bezpośrednie)',
                    desc: 'Standardowy endpoint HTTP/SSE zgodny z klientami MCP obsługującymi nagłówek X-MCP-Session-Id.',
                    value: manifest.mcpEndpoints.streamableHttpUrl,
                  },
                  {
                    key: 'stdio',
                    label: 'Lokalny Transport STDIO (Dla lokalnych procesów CLI / IDE)',
                    desc: 'Komenda startowa uruchamiająca serwer MCP bezpośrednio na tym samym katalogu stanu .agent-env.',
                    value: manifest.mcpEndpoints.stdioCommand,
                  },
                ].map((endpoint) => (
                  <div
                    key={endpoint.key}
                    className="p-3.5 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{endpoint.label}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(endpoint.key, endpoint.value)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium cursor-pointer"
                      >
                        {copiedKey === endpoint.key ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span>Skopiowano</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Kopiuj</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{endpoint.desc}</p>
                    <div className="px-2.5 py-1.5 rounded bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto">
                      {endpoint.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-3.5 rounded-md bg-blue-500/5 border border-blue-500/20 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold flex items-center gap-1.5 text-blue-700 dark:text-blue-300">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Kryptograficzny Fingerprint Manifestu Wspólnego Środowiska (SHA-256)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText('fingerprint', manifest.manifestFingerprintSha256)
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-blue-500/30 text-[11px] text-blue-700 dark:text-blue-300 hover:bg-blue-500/10 cursor-pointer"
                  >
                    {copiedKey === 'fingerprint' ? 'Skopiowano SHA-256' : 'Kopiuj SHA-256'}
                  </button>
                </div>
                <p className="font-mono text-xs break-all text-slate-700 dark:text-slate-300">
                  {manifest.manifestFingerprintSha256}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Agenty porównują ten skrót poprzez narzędzie MCP{' '}
                  <code className="font-mono">agent_shared_env_bootstrap</code>, aby upewnić się, że
                  korzystają z identycznej wersji katalogu narzędzi, skilli i reguł bezpieczeństwa.
                </p>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-emerald-500" />
                  <span>Protokół Onboardingu Nowego Agenta do Wspólnego Środowiska</span>
                </h3>
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                  {manifest.quickOnboardingInstructions.map((step, idx) => (
                    <li
                      key={idx}
                      className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex items-start gap-2.5"
                    >
                      <span className="w-5 h-5 rounded-full bg-blue-600/15 text-blue-600 dark:text-blue-400 font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Network className="w-4 h-4 text-blue-500" />
                  <span>Narzędzia MCP Koordynacji Wieloagentowej (16 narzędzi)</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {[
                    {
                      name: 'agent_shared_env_bootstrap',
                      desc: 'Pobiera manifest SHA-256, endpointy MCP i stan środowiska',
                    },
                    {
                      name: 'agent_env_dependency_doctor',
                      desc: 'Audytuje i automatycznie dozbraja brakujące skille w SkillStore',
                    },
                    {
                      name: 'agent_blackboard_upsert',
                      desc: 'Publikuje fakt/hipotezę na tablicy Blackboard + w pamięci',
                    },
                    {
                      name: 'agent_blackboard_query',
                      desc: 'Filtruje tablicę faktów wg przestrzeni, statusu i słów kluczowych',
                    },
                    {
                      name: 'agent_semantic_lock_acquire',
                      desc: 'Rezerwuje zasób logiczny (symbol, API, migrację) z kolejką',
                    },
                    {
                      name: 'agent_semantic_lock_release',
                      desc: 'Zwalnia blokadę i awansuje kolejnego oczekującego agenta',
                    },
                    {
                      name: 'agent_consensus_propose',
                      desc: 'Otwiera głosowanie RFC nad architekturą lub kontraktem',
                    },
                    {
                      name: 'agent_consensus_vote',
                      desc: 'Oddaje ważony głos agenta i wylicza syntezę kworum',
                    },
                    {
                      name: 'agent_bundle_list',
                      desc: 'Zwraca gotowe pakiety ról (narzędzia + skille + zasady)',
                    },
                    {
                      name: 'agent_bundle_assemble',
                      desc: 'Tworzy nowy współdzielony pakiet roli dla zespołu agentów',
                    },
                    {
                      name: 'agent_bundle_match_task',
                      desc: 'Automatycznie dobiera najlepszy pakiet roli i skilli do zadania',
                    },
                    {
                      name: 'agent_presence_heartbeat',
                      desc: 'Rejestruje żywą obecność, zamontowane narzędzia i użycie okna kontekstu',
                    },
                    {
                      name: 'agent_task_auction_delegate',
                      desc: 'Przeprowadza aukcję zadania i deleguje je najlepszemu agentowi',
                    },
                    {
                      name: 'agent_handoff_capsule_create',
                      desc: 'Tworzy kapsułę Handoff SHA-256 z automatycznym transferem blokad',
                    },
                    {
                      name: 'agent_playbook_list',
                      desc: 'Pobiera katalog wielokrokowych potoków narzędzi i skilli',
                    },
                    {
                      name: 'agent_playbook_compose',
                      desc: 'Tworzy nowy współdzielony potok narzędziowo-skillowy (Playbook)',
                    },
                  ].map((tool) => (
                    <div
                      key={tool.name}
                      className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50"
                    >
                      <code className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400 block">
                        {tool.name}
                      </code>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tool.desc}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SHARED BLACKBOARD & SEMANTIC INTENT LOCKS */}
      {activeTab === 'blackboard_locks' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Blackboard Table & Filters */}
            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold">
                    Współdzielona Tablica Faktów i Hipotez (Shared Agent Blackboard)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Każdy wpis rozróżnia hipotezę od potwierdzonego ustalenia z dowodami i jest
                    automatycznie replikowany do MemoryStore (<code className="font-mono">blackboard/*</code>).
                  </p>
                </div>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={bbSearch}
                    onChange={(e) => setBbSearch(e.target.value)}
                    placeholder="Szukaj po kluczu, tytule, przestrzeni lub agencie…"
                    aria-label="Szukaj na tablicy Blackboard"
                    className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                {(['all', 'verified', 'in_progress', 'hypothesis', 'blocked'] as const).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setBbStatusFilter(st)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                        bbStatusFilter === st
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {st === 'all'
                        ? 'Wszystkie'
                        : st === 'verified'
                          ? 'Potwierdzone'
                          : st === 'in_progress'
                            ? 'W toku'
                            : st === 'hypothesis'
                              ? 'Hipotezy'
                              : 'Zablokowane'}
                    </button>
                  ),
                )}
              </div>

              {filteredBlackboardSlots.length === 0 ? (
                <div className="p-6 rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                  Brak wpisów na tablicy Blackboard pasujących do wybranego filtra.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredBlackboardSlots.map((slot) => {
                    const meta = BLACKBOARD_STATUS_META[slot.status]
                    const isSelected = selectedSlot?.key === slot.key
                    return (
                      <div
                        key={slot.key}
                        onClick={() => setSelectedSlotKey(slot.key)}
                        className={`p-3.5 rounded-md border transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-blue-500 bg-blue-500/5'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <code className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                              {slot.key}
                            </code>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              v{slot.version}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-medium border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="text-xs font-semibold mt-1">{slot.title}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                          {slot.summary}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>
                            Właściciel: <strong className="font-medium">{slot.ownerRole}</strong> (
                            <code className="font-mono">{slot.ownerAgentId}</code>)
                          </span>
                          <span className="font-mono tabular-nums">
                            Pewność: {slot.confidencePct}% • Dowody: {slot.evidenceRefs.length} •{' '}
                            {formatRelativeSeconds(slot.updatedAt)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Selected Blackboard Inspector & Publish Form */}
            <div className="lg:col-span-5 space-y-6">
              {selectedSlot && (
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Szczegóły i Dowody Ustalenia
                    </span>
                    <code className="text-xs font-mono text-blue-600 dark:text-blue-400">
                      {selectedSlot.key} (v{selectedSlot.version})
                    </code>
                  </div>
                  <h4 className="text-sm font-bold">{selectedSlot.title}</h4>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {selectedSlot.summary}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <span className="text-[11px] text-slate-500 block">Przestrzeń nazw:</span>
                      <code className="font-mono">{selectedSlot.namespace}</code>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Poziom pewności:</span>
                      <span className="font-mono font-semibold">{selectedSlot.confidencePct}%</span>
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block mb-1">
                      Referencje dowodowe (pliki / ślady / kontrakty):
                    </span>
                    {selectedSlot.evidenceRefs.length === 0 ? (
                      <span className="text-xs text-amber-600 dark:text-amber-400">
                        Brak podpiętych dowodów (oznaczono jawnie jako brak dowodu)
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedSlot.evidenceRefs.map((ref) => (
                          <code
                            key={ref}
                            className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px]"
                          >
                            {ref}
                          </code>
                        ))}
                      </div>
                    )}
                  </div>
                  {Object.keys(selectedSlot.structuredPayload).length > 0 && (
                    <div>
                      <span className="text-[11px] text-slate-500 block mb-1">
                        Strukturalny Payload JSON:
                      </span>
                      <pre className="p-2.5 rounded bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto max-h-40">
                        {JSON.stringify(selectedSlot.structuredPayload, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              <form
                onSubmit={(e) => void handleUpsertBlackboard(e)}
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
              >
                <h4 className="text-sm font-bold flex items-center gap-2">
                  <Plus className="w-4 h-4 text-blue-500" />
                  <span>Opublikuj lub Zaktualizuj Fakt na Tablicy Blackboard</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">Klucz slotu (Key)</span>
                    <input
                      type="text"
                      required
                      value={bbKey}
                      onChange={(e) => setBbKey(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">Status weryfikacji</span>
                    <select
                      value={bbStatus}
                      onChange={(e) => setBbStatus(e.target.value as BlackboardSlotStatus)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="verified">Potwierdzony fakt (verified)</option>
                      <option value="in_progress">W trakcie weryfikacji (in_progress)</option>
                      <option value="hypothesis">Hipoteza robocza (hypothesis)</option>
                      <option value="blocked">Zablokowane (blocked)</option>
                    </select>
                  </label>
                </div>

                <label className="block text-xs space-y-1">
                  <span className="font-medium">Tytuł ustalenia / kontraktu</span>
                  <input
                    type="text"
                    required
                    value={bbTitle}
                    onChange={(e) => setBbTitle(e.target.value)}
                    placeholder="np. Kontrakt sesji MCP Streamable HTTP zweryfikowany"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </label>

                <label className="block text-xs space-y-1">
                  <span className="font-medium">Synteza i treść ustalenia dla pozostałych agentów</span>
                  <textarea
                    rows={2}
                    required
                    value={bbSummary}
                    onChange={(e) => setBbSummary(e.target.value)}
                    placeholder="Opisz dokładnie ustalenie, parametry kontraktu oraz co zostało potwierdzone…"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">ID Agenta</span>
                    <input
                      type="text"
                      value={bbOwnerId}
                      onChange={(e) => setBbOwnerId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">Rola Agenta</span>
                    <input
                      type="text"
                      value={bbOwnerRole}
                      onChange={(e) => setBbOwnerRole(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">Pewność (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={bbConfidence}
                      onChange={(e) => setBbConfidence(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                    />
                  </label>
                </div>

                <label className="block text-xs space-y-1">
                  <span className="font-medium">Dowody (ścieżki plików / ID śladów po przecinku)</span>
                  <input
                    type="text"
                    value={bbEvidenceRefs}
                    onChange={(e) => setBbEvidenceRefs(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                  />
                </label>

                <button
                  type="submit"
                  disabled={bbSubmitting}
                  className="w-full py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {bbSubmitting
                    ? 'Zapisywanie na tablicy Blackboard…'
                    : 'Zapisz Fakt na Blackboardzie i w MemoryStore'}
                </button>
              </form>
            </div>
          </div>

          {/* Distributed Semantic Intent Locks Section */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-500" />
                  <span>
                    Rozproszone Blokady Semantyczne (Distributed Semantic Intent Locks)
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chronią funkcje, kontrakty API, schematy migracji i skille współdzielone przed
                  jednoczesną, sprzeczną edycją przez dwa agenty. Po zwolnieniu blokady pierwszy
                  agent z kolejki oczekujących automatycznie przejmuje rezerwację.
                </p>
              </div>

              {activeSemanticLocks.length === 0 ? (
                <div className="p-6 rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                  Brak aktywnych blokad semantycznych — wszystkie zasoby są wolne.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeSemanticLocks.map((lock) => (
                    <div
                      key={lock.id}
                      className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <code className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                            {lock.resourceKey}
                          </code>
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-slate-200 dark:bg-slate-800">
                            {lock.resourceKind}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleReleaseLock(lock.resourceKey, lock.holderAgentId)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-rose-500/10 hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-400 text-[11px] font-medium cursor-pointer"
                        >
                          <Unlock className="w-3 h-3" />
                          <span>Zwolnij blokadę</span>
                        </button>
                      </div>

                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        {lock.intentDescription}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                        <span>
                          Właściciel blokady:{' '}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {lock.holderRole}
                          </strong>{' '}
                          (<code className="font-mono">{lock.holderAgentId}</code>)
                        </span>
                        <span className="font-mono">Wygasa: {formatTimestamp(lock.expiresAt)}</span>
                      </div>

                      {lock.waitingAgentIds.length > 0 && (
                        <div className="px-2.5 py-1.5 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between">
                          <span>
                            Kolejka oczekujących agentów (automatyczny awans po zwolnieniu):
                          </span>
                          <code className="font-mono font-semibold">
                            {lock.waitingAgentIds.join(' → ')}
                          </code>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => void handleAcquireLock(e)}
              className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
            >
              <h4 className="text-sm font-bold flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-500" />
                <span>Zarezerwuj Zasób Semantyczny (Acquire Lock / Queue)</span>
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Jeśli zasób jest już trzymany przez innego agenta, podany agent zostanie dopisany do
                kolejki oczekujących (<code className="font-mono">waitingAgentIds</code>).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs space-y-1">
                  <span className="font-medium">Klucz Zasobu Semantycznego</span>
                  <input
                    type="text"
                    required
                    value={lockKey}
                    onChange={(e) => setLockKey(e.target.value)}
                    placeholder="np. symbol:buildMcpServerInstance"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-medium">Kategoria zasobu</span>
                  <select
                    value={lockKind}
                    onChange={(e) => setLockKind(e.target.value as SemanticResourceKind)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    <option value="code_symbol">Symbol / Funkcja (code_symbol)</option>
                    <option value="api_contract">Kontrakt API (api_contract)</option>
                    <option value="db_schema">Schemat SQLite (db_schema)</option>
                    <option value="shared_skill">Skill współdzielony (shared_skill)</option>
                    <option value="deployment_slot">Slot wdrożenia (deployment_slot)</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs space-y-1">
                  <span className="font-medium">ID Agenta</span>
                  <input
                    type="text"
                    required
                    value={lockAgentId}
                    onChange={(e) => setLockAgentId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-medium">Rola Agenta</span>
                  <input
                    type="text"
                    value={lockRole}
                    onChange={(e) => setLockRole(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-medium">Czas TTL (min)</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={lockTtlMinutes}
                    onChange={(e) => setLockTtlMinutes(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                  />
                </label>
              </div>

              <label className="block text-xs space-y-1">
                <span className="font-medium">Cel operacji (Intent Description)</span>
                <textarea
                  rows={2}
                  required
                  value={lockIntent}
                  onChange={(e) => setLockIntent(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </label>

              <button
                type="submit"
                disabled={lockSubmitting}
                className="w-full py-2 rounded-md bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {lockSubmitting
                  ? 'Rezerwowanie zasobu…'
                  : 'Załóż Blokadę Semantyczną lub Dołącz do Kolejki'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: MULTI-AGENT CONSENSUS & QUORUM VOTING (RFC) */}
      {activeTab === 'consensus' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold">Propozycje Konsensusu Wieloagentowego (RFC)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ważone głosowanie agentów nad decyzjami architektonicznymi i kontraktami.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewProposalForm((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nowe RFC</span>
              </button>
            </div>

            {showNewProposalForm && (
              <form
                onSubmit={(e) => void handleCreateProposal(e)}
                className="p-3.5 rounded-md border border-blue-500/30 bg-blue-500/5 space-y-2.5 text-xs"
              >
                <h4 className="font-bold text-blue-700 dark:text-blue-300">
                  Otwórz nową propozycję RFC dla zespołu agentów
                </h4>
                <input
                  type="text"
                  required
                  value={newRfcTitle}
                  onChange={(e) => setNewRfcTitle(e.target.value)}
                  placeholder="Tytuł RFC, np. Wybór formatu wersjonowania kontraktów API"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newRfcCategory}
                    onChange={(e) => setNewRfcCategory(e.target.value as ConsensusCategory)}
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="architecture_contract">Kontrakt Architektoniczny</option>
                    <option value="schema_migration">Migracja Schematu</option>
                    <option value="tool_bundle_change">Zmiana Pakietu Narzędzi</option>
                    <option value="conflict_resolution">Rozstrzygnięcie Konfliktu</option>
                  </select>
                  <input
                    type="text"
                    value={newRfcAuthorId}
                    onChange={(e) => setNewRfcAuthorId(e.target.value)}
                    placeholder="ID Agenta autora"
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <textarea
                  rows={2}
                  required
                  value={newRfcProblem}
                  onChange={(e) => setNewRfcProblem(e.target.value)}
                  placeholder="Opis problemu technicznego wymagającego decyzji kworum…"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <div className="space-y-1.5">
                  <input
                    type="text"
                    required
                    value={newRfcOption1Label}
                    onChange={(e) => setNewRfcOption1Label(e.target.value)}
                    placeholder="Opcja A — nazwa rozwiązania"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    value={newRfcOption1Summary}
                    onChange={(e) => setNewRfcOption1Summary(e.target.value)}
                    placeholder="Opcja A — podsumowanie techniczne"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <input
                    type="text"
                    required
                    value={newRfcOption2Label}
                    onChange={(e) => setNewRfcOption2Label(e.target.value)}
                    placeholder="Opcja B — nazwa rozwiązania"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    value={newRfcOption2Summary}
                    onChange={(e) => setNewRfcOption2Summary(e.target.value)}
                    placeholder="Opcja B — podsumowanie techniczne"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={rfcSubmitting}
                  className="w-full py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                >
                  {rfcSubmitting ? 'Publikowanie RFC…' : 'Opublikuj Propozycję RFC'}
                </button>
              </form>
            )}

            <div className="space-y-2.5">
              {data.consensusProposals.map((prop) => {
                const isSelected = selectedProposal?.id === prop.id
                return (
                  <div
                    key={prop.id}
                    onClick={() => {
                      setSelectedProposalId(prop.id)
                      if (prop.options.length > 0) {
                        setVoteOptionId(prop.winningOptionId ?? prop.options[0]!.id)
                      }
                    }}
                    className={`p-3.5 rounded-md border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-blue-500 bg-blue-500/5'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-slate-200 dark:bg-slate-800">
                        {prop.category}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                          prop.status === 'quorum_reached'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : prop.status === 'open'
                              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {prop.status === 'quorum_reached'
                          ? 'Kworum osiągnięte'
                          : prop.status === 'open'
                            ? 'Otwarte głosowanie'
                            : prop.status === 'escalated_to_operator'
                              ? 'Eskalacja do Operatora'
                              : 'Odrzucone'}
                      </span>
                    </div>
                    <h4 className="text-xs font-bold mt-1.5">{prop.title}</h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Głosy: {prop.votes.length} / wymagane {prop.requiredVotersCount} • Poparcie:{' '}
                      {prop.approvalRatioPct}% (próg {prop.quorumThresholdPct}%)
                    </p>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-6">
            {selectedProposal && (
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      ID: {selectedProposal.id} • Autor: {selectedProposal.proposerAgentId}
                    </span>
                    <h3 className="text-base font-bold mt-0.5">{selectedProposal.title}</h3>
                  </div>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/60 p-3 rounded border border-slate-200 dark:border-slate-800">
                  {selectedProposal.problemStatement}
                </p>

                {selectedProposal.resolvedSynthesis && (
                  <div className="p-3.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">Werdykt i Synteza Konsensusu:</span>
                      <span>{selectedProposal.resolvedSynthesis}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Porównanie Wariantów Decyzji
                  </h4>
                  {selectedProposal.options.map((opt) => {
                    const isWinner = selectedProposal.winningOptionId === opt.id
                    const optionVotes = selectedProposal.votes.filter(
                      (v) => v.selectedOptionId === opt.id && v.choice === 'approve',
                    )
                    const totalWeight = optionVotes.reduce((acc, v) => acc + v.weight, 0)
                    return (
                      <div
                        key={opt.id}
                        className={`p-3.5 rounded-md border ${
                          isWinner
                            ? 'border-emerald-500 bg-emerald-500/5'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <code className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                              [{opt.id}]
                            </code>
                            <span className="text-xs font-bold">{opt.label}</span>
                            {isWinner && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500 text-white">
                                WYBRANY WARIANT
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-mono">
                            Waga głosów ZA: {totalWeight.toFixed(1)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                          {opt.technicalSummary}
                        </p>
                      </div>
                    )
                  })}
                </div>

                {/* Cast Vote Form */}
                <form
                  onSubmit={(e) => void handleCastVote(e)}
                  className="p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 space-y-3"
                >
                  <h4 className="text-xs font-bold flex items-center gap-1.5">
                    <Vote className="w-4 h-4 text-blue-500" />
                    <span>Oddaj Ważony Głos Agenta w tym RFC</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <label className="space-y-1">
                      <span className="font-medium">ID Agenta</span>
                      <input
                        type="text"
                        required
                        value={voteAgentId}
                        onChange={(e) => setVoteAgentId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium">Rola Agenta</span>
                      <input
                        type="text"
                        value={voteAgentRole}
                        onChange={(e) => setVoteAgentRole(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium">Waga głosu (0.5 - 5.0)</span>
                      <input
                        type="number"
                        step="0.1"
                        min={0.5}
                        max={5}
                        value={voteWeight}
                        onChange={(e) => setVoteWeight(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <label className="space-y-1">
                      <span className="font-medium">Wybierz Wariant</span>
                      <select
                        value={voteOptionId}
                        onChange={(e) => setVoteOptionId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        {selectedProposal.options.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            [{opt.id}] {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium">Decyzja</span>
                      <select
                        value={voteChoice}
                        onChange={(e) =>
                          setVoteChoice(e.target.value as ConsensusVoteChoice)
                        }
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="approve">Popieram wariant (approve)</option>
                        <option value="reject">Zgłaszam sprzeciw / weto (reject)</option>
                        <option value="abstain_with_caveat">
                          Wstrzymuję się z zastrzeżeniem (abstain_with_caveat)
                        </option>
                      </select>
                    </label>
                  </div>

                  <label className="block text-xs space-y-1">
                    <span className="font-medium">Uzasadnienie techniczne głosu</span>
                    <input
                      type="text"
                      required
                      value={voteRationale}
                      onChange={(e) => setVoteRationale(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={voteSubmitting}
                    className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    {voteSubmitting ? 'Zapisywanie głosu…' : 'Zarejestruj Głos i Przelicz Kworum'}
                  </button>
                </form>

                {/* Existing Votes Audit Trail */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Rejestr Oddanych Głosów ({selectedProposal.votes.length})
                  </h4>
                  {selectedProposal.votes.map((v) => (
                    <div
                      key={`${v.agentId}-${v.votedAt}`}
                      className="p-2.5 rounded border border-slate-200 dark:border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div>
                        <span className="font-semibold">{v.agentId}</span> •{' '}
                        <span className="text-slate-500">{v.agentRole}</span>
                        <p className="text-slate-600 dark:text-slate-300 mt-0.5">{v.rationale}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                          Opcja: {v.selectedOptionId}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            v.choice === 'approve'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : v.choice === 'reject'
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                : 'bg-slate-200 dark:bg-slate-700'
                          }`}
                        >
                          {v.choice} (waga {v.weight})
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ROLE-BASED TOOL & SKILL PACKAGER + SMART TASK MATCHER */}
      {activeTab === 'bundles' && (
        <div className="space-y-6">
          {/* Smart Task-to-Bundle Matcher */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-500" />
                  <span>
                    Inteligentny Dobór Pakietu Narzędzi, Skilli i Pamięci do Zadania (Smart Task
                    Matcher)
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Wpisz cel zadania dla agenta, aby automatycznie dobrać optymalny pakiet roli,
                  dodatkowe narzędzia MCP, skille z biblioteki oraz klucze na tablicy Blackboard.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAssembleForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer shrink-0"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>Złóż nowy pakiet roli</span>
              </button>
            </div>

            <form
              onSubmit={(e) => void handleMatchTaskBundle(e)}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="text"
                value={taskObjectiveInput}
                onChange={(e) => setTaskObjectiveInput(e.target.value)}
                placeholder="Opisz cel zadania, np. Wdróż nowy endpoint REST, testy E2E i zaktualizuj schemat bazy SQLite…"
                className="flex-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              <button
                type="submit"
                disabled={matchingTask}
                className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                {matchingTask ? 'Analizowanie zadania…' : 'Dobierz Pakiet Narzędzi i Skilli'}
              </button>
            </form>

            {matchResult && (
              <div className="p-4 rounded-md bg-blue-500/5 border border-blue-500/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-mono uppercase text-blue-600 dark:text-blue-400 font-semibold">
                      Rekomendowany Pakiet Roli (Dopasowanie: {matchResult.matchScorePct}%)
                    </span>
                    <h4 className="text-sm font-bold">
                      {matchResult.recommendedBundle.name} —{' '}
                      <span className="font-normal text-slate-600 dark:text-slate-300">
                        {matchResult.recommendedBundle.targetRole}
                      </span>
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleLaunchDojoWithBundle(
                        matchResult.recommendedBundle,
                        matchResult.taskObjective,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Uruchom w Poligonie Dojo z tym Pakietem</span>
                  </button>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300">
                  {matchResult.rationale}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-2 border-t border-blue-500/20">
                  <div>
                    <span className="text-[11px] text-slate-500 block mb-1">
                      Dodatkowe rekomendowane narzędzia MCP:
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {matchResult.suggestedAdditionalTools.map((t) => (
                        <code
                          key={t}
                          className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                        >
                          {t}
                        </code>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block mb-1">
                      Pasujące Skille z biblioteki:
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {matchResult.suggestedSkillSlugs.map((sk) => (
                        <code
                          key={sk}
                          className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono text-[11px]"
                        >
                          {sk}
                        </code>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block mb-1">
                      Sugerowane klucze Blackboard:
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {matchResult.suggestedBlackboardKeys.map((k) => (
                        <code
                          key={k}
                          className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 font-mono text-[11px]"
                        >
                          {k}
                        </code>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {showAssembleForm && (
              <form
                onSubmit={(e) => void handleAssembleBundle(e)}
                className="p-4 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 space-y-3 text-xs"
              >
                <h4 className="font-bold text-sm">
                  Złóż Nowy Współdzielony Pakiet Roli, Narzędzi i Skilli
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">Nazwa pakietu</span>
                    <input
                      type="text"
                      required
                      value={bundleName}
                      onChange={(e) => setBundleName(e.target.value)}
                      placeholder="np. Audytor Kontraktów API"
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Rola Agenta</span>
                    <input
                      type="text"
                      required
                      value={bundleRole}
                      onChange={(e) => setBundleRole(e.target.value)}
                      placeholder="np. API Contract & Schema Specialist"
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Prefiks pamięci</span>
                    <input
                      type="text"
                      value={bundleNamespace}
                      onChange={(e) => setBundleNamespace(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">Opis przeznaczenia pakietu</span>
                  <input
                    type="text"
                    required
                    value={bundleDesc}
                    onChange={(e) => setBundleDesc(e.target.value)}
                    placeholder="Opisz, jakie zadania rozwiązuje ten profil agenta…"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">Grupy narzędzi MCP (po przecinku)</span>
                    <input
                      type="text"
                      value={bundleToolGroups}
                      onChange={(e) => setBundleToolGroups(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Przypięte narzędzia (po przecinku)</span>
                    <input
                      type="text"
                      value={bundlePinnedTools}
                      onChange={(e) => setBundlePinnedTools(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Skille (slugi po przecinku)</span>
                    <input
                      type="text"
                      value={bundleSkills}
                      onChange={(e) => setBundleSkills(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={bundleSubmitting}
                  className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                >
                  {bundleSubmitting ? 'Tworzenie pakietu…' : 'Zapisz Pakiet w Katalogu Ról'}
                </button>
              </form>
            )}
          </div>

          {/* Capability Bundles Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {data.capabilityBundles.map((bundle) => (
              <div
                key={bundle.slug}
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <code className="text-xs font-mono text-blue-600 dark:text-blue-400 font-semibold">
                          {bundle.slug}
                        </code>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-slate-800">
                          profil: {bundle.recommendedMcpProfile}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold mt-1">{bundle.name}</h4>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {bundle.targetRole}
                      </span>
                    </div>
                    <span className="px-2.5 py-1 rounded text-xs font-mono bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 shrink-0">
                      ~{bundle.estimatedSchemaTokens} tok.
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {bundle.description}
                  </p>

                  <div className="space-y-2 text-xs">
                    <div>
                      <span className="text-[11px] text-slate-500 block mb-1">
                        Grupy narzędzi MCP ({bundle.toolGroups.length}):
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {bundle.toolGroups.map((g) => (
                          <span
                            key={g}
                            className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px]"
                          >
                            {g}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-500 block mb-1">
                        Przypięte narzędzia priorytetowe:
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {bundle.pinnedTools.map((pt) => (
                          <code
                            key={pt}
                            className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 font-mono text-[11px]"
                          >
                            {pt}
                          </code>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-500 block mb-1">
                        Zintegrowane Skille i Przestrzeń Pamięci:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <code className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 font-mono text-[11px]">
                          ns: {bundle.memoryNamespacePrefix}
                        </code>
                        {bundle.skillSlugs.map((sk) => (
                          <code
                            key={sk}
                            className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono text-[11px]"
                          >
                            skill:{sk}
                          </code>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                    <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Lista kontrolna gotowości roli:</span>
                    </span>
                    <ul className="text-[11px] text-slate-600 dark:text-slate-400 list-disc list-inside space-y-0.5">
                      {bundle.readinessChecklist.map((rule, i) => (
                        <li key={i}>{rule}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        `bundle-${bundle.slug}`,
                        JSON.stringify(bundle, null, 2),
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>
                      {copiedKey === `bundle-${bundle.slug}`
                        ? 'Skopiowano JSON'
                        : 'Kopiuj Manifest Roli'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleLaunchDojoWithBundle(bundle)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Uruchom Agenta z tym Pakietem</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: LIVE AGENT PRESENCE, CAPABILITY-SCORED TASK AUCTIONS & ZERO-LOSS HANDOFF CAPSULES */}
      {activeTab === 'presence_handoff' && (
        <div className="space-y-6">
          {/* Live Agent Presence & Heartbeat Registry */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Network className="w-4 h-4 text-blue-500" />
                    <span>
                      Rejestr Żywej Obecności Agentów we Wspólnym Środowisku (Live Agent Presence)
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Agenty zgłaszają swoje zamontowane grupy narzędzi MCP, skille oraz stopień
                    zapełnienia okna kontekstowego (<code className="font-mono">agent_presence_heartbeat</code>).
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {data.agentPresence.map((node) => (
                  <div
                    key={node.agentId}
                    className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <code className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                            {node.agentId}
                          </code>
                          <span className="text-xs font-bold">{node.agentName}</span>
                        </div>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {node.role} • pakiet: <code className="font-mono">{node.activeBundleSlug}</code>
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                            node.status === 'idle'
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                              : node.status === 'busy'
                                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                                : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/30'
                          }`}
                        >
                          {node.status.toUpperCase()}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-200/70 dark:bg-slate-800">
                          Kontekst: {node.contextWindowUtilizationPct}%
                        </span>
                      </div>
                    </div>

                    {node.currentTaskSummary && (
                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        Aktualne zadanie: {node.currentTaskSummary}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                      <div className="flex flex-wrap gap-1">
                        {node.mountedToolGroups.map((g) => (
                          <span
                            key={g}
                            className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-mono text-[10px]"
                          >
                            {g}
                          </span>
                        ))}
                        {node.mountedSkillSlugs.map((sk) => (
                          <span
                            key={sk}
                            className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]"
                          >
                            skill:{sk}
                          </span>
                        ))}
                      </div>
                      <span>Heartbeat: {formatRelativeSeconds(node.lastHeartbeatAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Presence Heartbeat Form */}
            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-500" />
                <span>Zarejestruj / Odśwież Obecność Agenta (Heartbeat)</span>
              </h3>
              <form onSubmit={(e) => void handleRegisterPresence(e)} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium">ID Agenta</span>
                    <input
                      type="text"
                      required
                      value={presAgentId}
                      onChange={(e) => setPresAgentId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Nazwa Agenta</span>
                    <input
                      type="text"
                      required
                      value={presAgentName}
                      onChange={(e) => setPresAgentName(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium">Rola Agenta</span>
                    <input
                      type="text"
                      required
                      value={presRole}
                      onChange={(e) => setPresRole(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Status</span>
                    <select
                      value={presStatus}
                      onChange={(e) => setPresStatus(e.target.value as AgentPresenceStatus)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="idle">idle (gotowy)</option>
                      <option value="busy">busy (w trakcie zadania)</option>
                      <option value="awaiting_handoff">awaiting_handoff</option>
                      <option value="offline">offline</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Zużycie okna (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={presContextPct}
                      onChange={(e) => setPresContextPct(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium">Zamontowane grupy narzędzi</span>
                    <input
                      type="text"
                      value={presToolGroups}
                      onChange={(e) => setPresToolGroups(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Zamontowane skille</span>
                    <input
                      type="text"
                      value={presSkillSlugs}
                      onChange={(e) => setPresSkillSlugs(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">Opis bieżącego zadania</span>
                  <input
                    type="text"
                    value={presTaskSummary}
                    onChange={(e) => setPresTaskSummary(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </label>

                <button
                  type="submit"
                  disabled={presSubmitting}
                  className="w-full px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                >
                  {presSubmitting ? 'Rejestrowanie…' : 'Wyślij Heartbeat Obecności Agenta'}
                </button>
              </form>
            </div>
          </div>

          {/* Capability-Scored Task Auction Engine */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Scale className="w-4 h-4 text-blue-500" />
                <span>
                  Aukcyjny Przydział Zadań wg Kompetencji, Narzędzi i Wolnego Okna Kontekstowego
                  (Capability-Scored Task Auction)
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Silnik aukcyjny ocenia każdego zarejestrowanego agenta pod kątem pokrycia wymaganych
                grup narzędzi MCP (40%), skilli (30%), wolnego okna kontekstowego (20%) oraz
                dostępności (10%) i automatycznie deleguje zadanie na tablicę Blackboard.
              </p>
            </div>

            <form
              onSubmit={(e) => void handleRunTaskAuction(e)}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end"
            >
              <label className="md:col-span-3 space-y-1">
                <span className="font-medium">Tytuł zadania</span>
                <input
                  type="text"
                  required
                  value={auctionTitle}
                  onChange={(e) => setAuctionTitle(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </label>
              <label className="md:col-span-4 space-y-1">
                <span className="font-medium">Cel zadania</span>
                <input
                  type="text"
                  required
                  value={auctionObjective}
                  onChange={(e) => setAuctionObjective(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </label>
              <label className="md:col-span-2 space-y-1">
                <span className="font-medium">Wymagane grupy narzędzi</span>
                <input
                  type="text"
                  value={auctionToolGroups}
                  onChange={(e) => setAuctionToolGroups(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </label>
              <label className="md:col-span-2 space-y-1">
                <span className="font-medium">Wymagane skille</span>
                <input
                  type="text"
                  value={auctionSkills}
                  onChange={(e) => setAuctionSkills(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </label>
              <div className="md:col-span-1">
                <button
                  type="submit"
                  disabled={auctionRunning}
                  className="w-full px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                >
                  {auctionRunning ? '…' : 'Aukcja'}
                </button>
              </div>
            </form>

            {auctionResult && (
              <div className="p-4 rounded-md bg-emerald-500/5 border border-emerald-500/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-mono uppercase text-emerald-700 dark:text-emerald-300 font-semibold">
                      Zwycięzca Aukcji Zadania ({auctionResult.winningScorePct}% dopasowania)
                    </span>
                    <h4 className="text-sm font-bold">
                      {auctionResult.winningAgentName} ({auctionResult.winningAgentId})
                    </h4>
                  </div>
                  <code className="px-2.5 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono">
                    Blackboard: {auctionResult.blackboardDelegationKey}
                  </code>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                  {auctionResult.bids.map((bid, idx) => (
                    <div
                      key={bid.agentId}
                      className={`p-3 rounded border ${
                        idx === 0
                          ? 'border-emerald-500 bg-white dark:bg-slate-900'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">
                          #{idx + 1} {bid.agentName}
                        </span>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                          {bid.totalFitScorePct}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">{bid.rationale}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Zero-Loss Context Handoff Capsules with SHA-256 & Automatic Semantic Lock Transfer */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-emerald-500" />
                  <span>
                    Bezstratne Kapsuły Przekazania Kontekstu i Blokad Semantycznych (SHA-256 Handoff
                    Capsules)
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Każda kapsuła zawiera skrót kryptograficzny SHA-256 przekazywanego stanu i
                  automatycznie przepisuje aktywne blokady semantyczne z agenta przekazującego na
                  agenta przejmującego.
                </p>
              </div>

              <div className="space-y-3">
                {data.handoffCapsules.map((cap) => (
                  <div
                    key={cap.id}
                    className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-blue-500/10 text-blue-700 dark:text-blue-300 font-semibold">
                          {cap.fromAgentId} → {cap.toAgentId}
                        </span>
                        <span className="text-xs font-bold">{cap.taskTitle}</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        SHA-256: {cap.capsuleSha256.slice(0, 14)}…
                      </span>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-slate-300">
                      {cap.executiveSummary}
                    </p>

                    <div className="text-xs space-y-1">
                      <span className="text-[11px] font-semibold text-slate-500 block">
                        Kolejne kroki dla agenta przyjmującego ({cap.toAgentId}):
                      </span>
                      <ul className="list-disc list-inside text-[11px] text-slate-600 dark:text-slate-300">
                        {cap.nextStepChecklist.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                      <div className="flex flex-wrap gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 font-mono">
                          Przeniesione blokady: {cap.transferredSemanticLocks.length}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono">
                          Pakiet: {cap.recommendedBundleSlug}
                        </span>
                      </div>
                      <span>{formatTimestamp(cap.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Unlock className="w-4 h-4 text-emerald-500" />
                <span>Utwórz Kapsułę Handoff SHA-256 z Transferem Blokad</span>
              </h3>
              <form
                onSubmit={(e) => void handleCreateHandoffCapsule(e)}
                className="space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium">Od Agenta (ID)</span>
                    <input
                      type="text"
                      required
                      value={handoffFromId}
                      onChange={(e) => setHandoffFromId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Do Agenta (ID)</span>
                    <input
                      type="text"
                      required
                      value={handoffToId}
                      onChange={(e) => setHandoffToId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">Tytuł przekazywanego zadania</span>
                  <input
                    type="text"
                    required
                    value={handoffTitle}
                    onChange={(e) => setHandoffTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium">Podsumowanie wykonanej pracy i dowodów</span>
                  <textarea
                    rows={2}
                    required
                    value={handoffSummary}
                    onChange={(e) => setHandoffSummary(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium">Następne kroki (po przecinku)</span>
                  <input
                    type="text"
                    required
                    value={handoffNextSteps}
                    onChange={(e) => setHandoffNextSteps(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </label>

                <button
                  type="submit"
                  disabled={handoffSubmitting}
                  className="w-full px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  {handoffSubmitting
                    ? 'Generowanie kapsuły SHA-256…'
                    : 'Przekaż Kontekst i Przenieś Blokady Semantyczne'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: SHARED COMPOSITE TOOL-SKILL PLAYBOOKS */}
      {activeTab === 'playbooks' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-500" />
                  <span>
                    Współdzielone Wielokrokowe Potoki Narzędzi i Skilli (Composite Tool-Skill
                    Playbooks)
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Gotowe, wieloetapowe sekwencje łączące wywołania narzędzi MCP, dedykowane skille
                  oraz docelowe klucze weryfikacji na tablicy Blackboard dla całego zespołu agentów.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPlaybookForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Skomponuj nowy Playbook</span>
              </button>
            </div>

            {showPlaybookForm && (
              <form
                onSubmit={(e) => void handleComposePlaybook(e)}
                className="p-4 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 space-y-3 text-xs"
              >
                <h4 className="font-bold text-sm">
                  Skomponuj Nowy Wspólny Potok Narzędzi i Skilli (Playbook)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">Nazwa Playbooka</span>
                    <input
                      type="text"
                      required
                      value={pbName}
                      onChange={(e) => setPbName(e.target.value)}
                      placeholder="np. Potok Weryfikacji Schematów i Kontraktów MCP"
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Kategoria</span>
                    <select
                      value={pbCategory}
                      onChange={(e) =>
                        setPbCategory(e.target.value as SharedToolSkillPlaybook['category'])
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="coordination">coordination</option>
                      <option value="security_audit">security_audit</option>
                      <option value="fullstack_delivery">fullstack_delivery</option>
                      <option value="knowledge_synthesis">knowledge_synthesis</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Docelowa rola</span>
                    <input
                      type="text"
                      value={pbRoles}
                      onChange={(e) => setPbRoles(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">Opis przepływu i korzyści</span>
                  <input
                    type="text"
                    required
                    value={pbDesc}
                    onChange={(e) => setPbDesc(e.target.value)}
                    placeholder="Opisz, jak ten potok koordynuje narzędzia i skille…"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">Wymagane grupy narzędzi MCP</span>
                    <input
                      type="text"
                      value={pbToolGroups}
                      onChange={(e) => setPbToolGroups(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Wymagane skille</span>
                    <input
                      type="text"
                      value={pbSkills}
                      onChange={(e) => setPbSkills(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">Krok 1 — tytuł i narzędzie MCP</span>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={pbStep1Title}
                        onChange={(e) => setPbStep1Title(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <input
                        type="text"
                        required
                        value={pbStep1Tool}
                        onChange={(e) => setPbStep1Tool(e.target.value)}
                        className="w-48 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Krok 2 — tytuł i narzędzie MCP</span>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={pbStep2Title}
                        onChange={(e) => setPbStep2Title(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <input
                        type="text"
                        required
                        value={pbStep2Tool}
                        onChange={(e) => setPbStep2Tool(e.target.value)}
                        className="w-48 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                    </div>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={pbSubmitting}
                  className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                >
                  {pbSubmitting ? 'Zapisywanie Playbooka…' : 'Opublikuj Wspólny Playbook'}
                </button>
              </form>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6">
            {data.playbooks.map((pb) => (
              <div
                key={pb.slug}
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <code className="text-xs font-mono text-blue-600 dark:text-blue-400 font-semibold">
                        {pb.slug}
                      </code>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-slate-100 dark:bg-slate-800">
                        {pb.category}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                        Oszczędność: ~{pb.estimatedTokensSaved} tokenów
                      </span>
                    </div>
                    <h4 className="text-sm font-bold mt-1">{pb.name}</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      {pb.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLaunchDojoWithPlaybook(pb)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Uruchom Potok w Poligonie Dojo</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {pb.steps.map((step) => (
                    <div
                      key={step.stepOrder}
                      className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-blue-600 dark:text-blue-400">
                          Krok #{step.stepOrder}
                        </span>
                        <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-mono text-[10px]">
                          {step.toolName}
                        </code>
                      </div>
                      <p className="font-semibold">{step.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {step.purpose}
                      </p>
                      {step.blackboardOutputKey && (
                        <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[10px] font-mono text-emerald-700 dark:text-emerald-300">
                          Out: {step.blackboardOutputKey}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 7: MCP UNIVERSAL SKILL & TOOL REGISTRY, DAG DEPENDENCIES, RANKING & SWARM HELP */}
      {activeTab === 'universal_registry' && (
        <div className="space-y-6">
          {/* Universal Registry Header, Search, Filter, Browse & Pull Target Agent & Register Form */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <PackagePlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>
                    MCP Universal Registry — Centralny Hub Narzędzi i Skilli z Wersjonowaniem Semantycznym, Grafem DAG oraz Systemem „Browse &amp; Pull” między Agentami
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Agenty przeglądają zweryfikowane skille i definicje narzędzi opublikowane przez innych agentów z zespołu, weryfikują je (<code className="font-mono">peer_verified</code> / <code className="font-mono">gold_standard</code>) i jednym kliknięciem pobierają (<code className="font-mono">Pull</code>) wraz z całym drzewem zależności DAG bezpośrednio na swój profil wykonawczy z pokwitowaniem SHA-256.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowUregForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {showUregForm ? 'Ukryj formularz' : 'Zarejestruj / Zaktualizuj Skill lub Narzędzie'}
                </span>
              </button>
            </div>

            {/* Search, Category Filter & Target Agent for Browse & Pull */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2 relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={uregQuery}
                  onChange={(e) => setUregQuery(e.target.value)}
                  placeholder="Szukaj po nazwie, slugu, zależnościach DAG lub narzędziach MCP…"
                  className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <select
                value={uregCategoryFilter}
                onChange={(e) =>
                  setUregCategoryFilter(e.target.value as 'all' | UniversalSkillCategory)
                }
                aria-label="Filtr kategorii w MCP Universal Registry"
                className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="all">Wszystkie kategorie ({(data.universalRegistry ?? []).length})</option>
                <option value="coordination">Koordynacja Wieloagentowa (coordination)</option>
                <option value="security_governance">Bezpieczeństwo i Policy Gate (security_governance)</option>
                <option value="code_synthesis">Inżynieria Kodu i AST (code_synthesis)</option>
                <option value="memory_rag">Pamięć Współdzielona i RAG (memory_rag)</option>
                <option value="evaluation_qa">Weryfikacja i Testy E2E (evaluation_qa)</option>
              </select>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Pull do Agenta:
                </span>
                <select
                  value={pullTargetAgentId}
                  onChange={(e) => setPullTargetAgentId(e.target.value)}
                  aria-label="Docelowy agent do operacji Pull"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-blue-500/40 bg-blue-500/5 text-xs font-mono font-semibold text-blue-700 dark:text-blue-300"
                >
                  {(data.agentPresence ?? []).map((ag) => (
                    <option key={ag.agentId} value={ag.agentId}>
                      {ag.agentId} ({ag.mountedSkillSlugs.length} skilli)
                    </option>
                  ))}
                  {!(data.agentPresence ?? []).some((a) => a.agentId === 'coder-beta') && (
                    <option value="coder-beta">coder-beta</option>
                  )}
                </select>
              </div>
            </div>

            {showUregForm && (
              <form
                onSubmit={handleRegisterUniversalSkill}
                className="p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">Nazwa skilla / narzędzia</span>
                    <input
                      type="text"
                      required
                      value={uregName}
                      onChange={(e) => setUregName(e.target.value)}
                      placeholder="np. Zaawansowana Koordynacja Kontraktów API"
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Opcjonalny slug (v1 → v2)</span>
                    <input
                      type="text"
                      value={uregSlug}
                      onChange={(e) => setUregSlug(e.target.value)}
                      placeholder="np. multi-agent-orchestration"
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Typ artefaktu</span>
                    <select
                      value={uregArtifactKind}
                      onChange={(e) =>
                        setUregArtifactKind(e.target.value as 'skill' | 'tool_definition')
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="skill">Skill (SKILL.md + DAG)</option>
                      <option value="tool_definition">Wersjonowana definicja narzędzia MCP</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Kategoria</span>
                    <select
                      value={uregCat}
                      onChange={(e) => setUregCat(e.target.value as UniversalSkillCategory)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="coordination">coordination</option>
                      <option value="security_governance">security_governance</option>
                      <option value="code_synthesis">code_synthesis</option>
                      <option value="memory_rag">memory_rag</option>
                      <option value="evaluation_qa">evaluation_qa</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">Opis zastosowania dla innych agentów</span>
                    <input
                      type="text"
                      required
                      value={uregDesc}
                      onChange={(e) => setUregDesc(e.target.value)}
                      placeholder="Kiedy i dlaczego agent powinien wybrać ten skill…"
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Wymagane inne skille (zależności DAG)</span>
                    <input
                      type="text"
                      value={uregRequiresSkills}
                      onChange={(e) => setUregRequiresSkills(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Wymagane narzędzia MCP (requiresTools)</span>
                    <input
                      type="text"
                      value={uregRequiresTools}
                      onChange={(e) => setUregRequiresTools(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">Wymagane grupy narzędzi MCP</span>
                    <input
                      type="text"
                      value={uregToolGroups}
                      onChange={(e) => setUregToolGroups(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Przypięte narzędzia MCP</span>
                    <input
                      type="text"
                      value={uregPinnedTools}
                      onChange={(e) => setUregPinnedTools(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Notatka wersji (Changelog)</span>
                    <input
                      type="text"
                      value={uregChangelog}
                      onChange={(e) => setUregChangelog(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">Instrukcje procedury wykonawczej (SKILL.md)</span>
                  <textarea
                    rows={3}
                    required
                    value={uregInstructions}
                    onChange={(e) => setUregInstructions(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </label>

                <button
                  type="submit"
                  disabled={uregSubmitting}
                  className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                >
                  {uregSubmitting
                    ? 'Rejestrowanie w MCP Universal Registry…'
                    : 'Opublikuj w Universal Registry i Zsynchronizuj ze Wspólnym Środowiskiem'}
                </button>
              </form>
            )}

            {/* Active DAG Dependency Resolution Inspector */}
            {depResolution && (
              <div className="p-4 rounded-md border border-blue-500/30 bg-blue-500/5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-blue-700 dark:text-blue-300 flex items-center gap-2">
                    <Network className="w-4 h-4" />
                    <span>
                      Drzewo zależności DAG dla skilla: <code className="font-mono">{depResolution.rootSlug}</code>
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                      depResolution.hasCycle
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {depResolution.hasCycle
                      ? `Wykryto cykl: ${depResolution.cyclePath.join(' → ')}`
                      : 'Graf acykliczny (DAG OK)'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-500 dark:text-slate-400">
                    Porządek topologiczny instalacji (installOrder):
                  </span>
                  {depResolution.installOrder.map((stepSlug, idx) => (
                    <span
                      key={stepSlug}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                    >
                      <span className="text-blue-600 dark:text-blue-400 font-bold">#{idx + 1}</span>
                      <span>{stepSlug}</span>
                    </span>
                  ))}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  Połączone grupy narzędzi MCP:{' '}
                  <code className="font-mono">{depResolution.combinedToolGroups.join(', ')}</code>
                </div>
              </div>
            )}

            {/* Ranked Universal Registry Skills & Tools Cards with Browse & Pull */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {(data.universalRegistry ?? [])
                .filter((item) => {
                  if (uregCategoryFilter !== 'all' && item.category !== uregCategoryFilter) {
                    return false
                  }
                  if (uregQuery.trim()) {
                    const q = uregQuery.trim().toLowerCase()
                    const hay = `${item.slug} ${item.name} ${item.description} ${item.requiresSkills.join(' ')} ${(item.requiresTools ?? []).join(' ')} ${item.pinnedMcpTools.join(' ')}`.toLowerCase()
                    if (!hay.includes(q)) return false
                  }
                  return true
                })
                .map((entry, rankIdx) => (
                  <div
                    key={entry.slug}
                    className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-blue-600 text-white font-mono text-[11px] font-bold">
                            #{rankIdx + 1} · Rank {entry.effectivenessRankScore}/100
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[10px] uppercase">
                            {entry.artifactKind === 'tool_definition' ? 'TOOL DEF' : 'SKILL'}
                          </span>
                          <code className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400">
                            {entry.slug}
                          </code>
                          <span className="px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 font-mono text-[11px]">
                            v{entry.semver} ({entry.latestVersionId})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold uppercase ${
                              entry.verificationStatus === 'gold_standard'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            }`}
                          >
                            {entry.verificationStatus === 'gold_standard'
                              ? '★ GOLD STANDARD'
                              : '✓ PEER VERIFIED'}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500">
                          Autor: {entry.authorAgentId} · SHA-256: {entry.contentSha256.slice(0, 8)}…
                        </span>
                      </div>

                      <h4 className="text-sm font-bold">{entry.name}</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{entry.description}</p>

                      {/* Dependency DAG badges */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                        <span className="font-semibold text-slate-500 dark:text-slate-400">
                          Wymaga skilli (DAG):
                        </span>
                        {entry.requiresSkills.length === 0 ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono">
                            Brak (Skill Bazowy / Root)
                          </span>
                        ) : (
                          entry.requiresSkills.map((dep) => (
                            <span
                              key={dep}
                              className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 font-mono"
                            >
                              ↳ {dep}
                            </span>
                          ))
                        )}
                      </div>

                      {/* Required Tools & Peer Verification Info */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Zweryfikowali:{' '}
                          <code className="font-mono text-slate-700 dark:text-slate-300">
                            {(entry.verifiedByAgents ?? [entry.authorAgentId]).join(', ')}
                          </code>
                        </span>
                        <span>
                          Pobrano (Pulls):{' '}
                          <strong className="font-mono text-blue-600 dark:text-blue-400">
                            {entry.pullCount ?? (entry.pulledByAgents ?? []).length}
                          </strong>{' '}
                          ({(entry.pulledByAgents ?? []).join(', ') || 'brak'})
                        </span>
                      </div>

                      {/* Usage & Effectiveness Telemetry */}
                      <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono">
                        <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                          <span className="text-slate-400 block">Skuteczność</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            {entry.successRatePct}% ({entry.successCount}/{entry.usageCount})
                          </span>
                        </div>
                        <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                          <span className="text-slate-400 block">Oszczędność</span>
                          <span className="font-bold">~{entry.avgTokensSaved} tok.</span>
                        </div>
                        <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                          <span className="text-slate-400 block">Śr. opóźnienie</span>
                          <span className="font-bold">{entry.avgLatencyMs} ms</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/70 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={pullingSlug === entry.slug}
                          onClick={() => void handlePullSkillToAgent(entry.slug)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>
                            {pullingSlug === entry.slug
                              ? 'Pobieranie (Pull)…'
                              : `Pull do ${pullTargetAgentId} (+ DAG)`}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={resolvingSlug === entry.slug}
                          onClick={() => void handleResolveSkillDeps(entry.slug, true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          <Network className="w-3 h-3" />
                          <span>
                            {resolvingSlug === entry.slug ? 'DAG…' : 'Mapa DAG'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={verifyingSlug === entry.slug}
                          onClick={() =>
                            void handleVerifyUniversalSkill(entry.slug, 'gold_standard')
                          }
                          className="px-2.5 py-1.5 rounded border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px] font-medium cursor-pointer"
                        >
                          ★ Peer-Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRecordSkillUsage(entry.slug, true)}
                          className="px-2 py-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium cursor-pointer"
                        >
                          +1 Użycie
                        </button>
                      </div>
                      <span className="text-[11px] text-slate-400 font-mono">
                        Wersji: {entry.versions.length}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {/* Shared Team Environment Packs Assembler & Cross-Agent Pull Receipts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Shared Team Environment Packs Assembler */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Layers className="w-4 h-4 text-emerald-500" />
                    <span>
                      Pakiety Wspólnego Środowiska Zespołu (Shared Team Environment Packs)
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Jednym kliknięciem gromadzi zweryfikowane skille z Universal Registry, ich pełne
                    drzewo zależności DAG, grupy narzędzi MCP i klucze Blackboard dla całego zespołu.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPackForm((v) => !v)}
                  className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  {showPackForm ? 'Ukryj formularz' : '+ Złóż Pakiet Środowiska'}
                </button>
              </div>

              {showPackForm && (
                <form
                  onSubmit={handleAssembleEnvPack}
                  className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2.5 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={packTitle}
                      onChange={(e) => setPackTitle(e.target.value)}
                      placeholder="Tytuł pakietu środowiska (np. Full-Stack & Security Squad Pack)…"
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <select
                      value={packProfileId}
                      onChange={(e) => setPackProfileId(e.target.value)}
                      aria-label="Profil połączenia MCP"
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="gateway">Profil Gateway (-94% tokenów schematu)</option>
                      <option value="coding">Profil Coding</option>
                      <option value="orchestrator">Profil Orchestrator</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    required
                    value={packDesc}
                    onChange={(e) => setPackDesc(e.target.value)}
                    placeholder="Opis przeznaczenia pakietu dla zespołu agentów…"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-500">Główne skille (automatycznie rozwiąże DAG)</span>
                      <input
                        type="text"
                        value={packRootSkills}
                        onChange={(e) => setPackRootSkills(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-500">Agenci do automatycznego zamontowania</span>
                      <input
                        type="text"
                        value={packTargetAgents}
                        onChange={(e) => setPackTargetAgents(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={packSubmitting}
                    className="px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                  >
                    {packSubmitting
                      ? 'Składanie pakietu i montowanie DAG…'
                      : 'Złóż Pakiet i Zamontuj na Agentach Zespołu'}
                  </button>
                </form>
              )}

              <div className="space-y-3">
                {(data.sharedEnvPacks ?? []).map((pack) => (
                  <div
                    key={pack.id}
                    className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold">{pack.title}</span>
                        <code className="ml-2 text-[11px] font-mono text-blue-600 dark:text-blue-400">
                          {pack.slug}
                        </code>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]">
                        Oszczędność kontekstu: -{pack.estimatedContextSavingsPct}% · SHA-256:{' '}
                        {pack.packSha256.slice(0, 10)}…
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{pack.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {pack.resolvedTransitiveSkillSlugs.map((sk) => (
                        <span
                          key={`${pack.id}_${sk}`}
                          className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]"
                        >
                          ✓ {sk}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                      <span>
                        Zamontowano u agentów:{' '}
                        <code className="font-mono text-slate-700 dark:text-slate-300">
                          {pack.mountedByAgents.join(', ')}
                        </code>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`pack_${pack.id}`, pack.cursorMcpJson)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-mono cursor-pointer"
                      >
                        {copiedKey === `pack_${pack.id}` ? 'Skopiowano JSON' : 'Kopiuj mcp.json'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Cross-Agent Skill Pull Receipts Log (SHA-256) */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-blue-500" />
                  <span>
                    Rejestr Pokwitowań „Browse &amp; Pull” między Agentami (Pull Receipts SHA-256)
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Każde pobranie skilla lub definicji narzędzia przez agenta z zespołu zapisuje
                  kryptograficzne pokwitowanie SHA-256 z listą doinstalowanych zależności DAG.
                </p>
              </div>

              <div className="space-y-3">
                {(data.pullReceipts ?? []).map((rcp) => (
                  <div
                    key={rcp.id}
                    className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 space-y-1.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        <code className="font-mono text-emerald-600 dark:text-emerald-400">
                          {rcp.targetAgentId}
                        </code>{' '}
                        ← pull{' '}
                        <code className="font-mono text-blue-600 dark:text-blue-400">
                          {rcp.skillSlug}@{rcp.semver}
                        </code>
                      </span>
                      <code className="font-mono text-[10px] text-slate-500">
                        SHA-256: {rcp.receiptSha256.slice(0, 14)}…
                      </code>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      Rozwiązane i zamontowane drzewo DAG:{' '}
                      <code className="font-mono">
                        {rcp.resolvedDependencySlugs.join(' → ')}
                      </code>
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Autor źródłowy: <code className="font-mono">{rcp.sourceAuthorAgentId}</code> ·
                        Grupy MCP: <code className="font-mono">{rcp.mountedToolGroups.join(', ')}</code>
                      </span>
                      <span>{formatTimestamp(rcp.pulledAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Cross-Agent Swarm Help & Peer-Review Queue + Shared Env Sync Checkpoints */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Swarm Help Queue */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold">
                  Kolejka Pomocy i Peer-Review w Roju Agentów (Cross-Agent Swarm Help)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Gdy agent napotka blokadę lub wymaga weryfikacji bezpieczeństwa, zgłasza problem,
                  a system automatycznie dobiera pomocnika z najwyższym pokryciem skilli.
                </p>
              </div>

              <form onSubmit={handleCreateSwarmHelp} className="space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={helpTitle}
                    onChange={(e) => setHelpTitle(e.target.value)}
                    placeholder="Tytuł blokady lub prośby o peer-review…"
                    className="sm:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <select
                    value={helpCategory}
                    onChange={(e) => setHelpCategory(e.target.value as SwarmHelpCategory)}
                    aria-label="Kategoria zgłoszenia pomocy Swarm"
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="architecture_unblock">Odblokowanie architektury</option>
                    <option value="security_verification">Weryfikacja bezpieczeństwa</option>
                    <option value="code_review">Przegląd kodu (Peer-Review)</option>
                    <option value="tool_troubleshooting">Diagnostyka narzędzia MCP</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={helpProblem}
                    onChange={(e) => setHelpProblem(e.target.value)}
                    placeholder="Szczegółowy opis problemu i oczekiwanego dowodu…"
                    className="sm:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={helpSubmitting}
                    className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                  >
                    {helpSubmitting ? 'Wysyłanie…' : 'Zgłoś do Roju'}
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {(data.swarmHelpRequests ?? []).map((reqItem) => (
                  <div
                    key={reqItem.id}
                    className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">{reqItem.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[10px] uppercase ${
                          reqItem.status === 'resolved'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {reqItem.status === 'resolved' ? 'Rozwiązane (Verified)' : `Otwarte · ${reqItem.urgency}`}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{reqItem.problemDescription}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                      <span>
                        Zgłosił: <code className="font-mono">{reqItem.requesterAgentId}</code> → Dopasowany pomocnik:{' '}
                        <code className="font-mono text-blue-600 dark:text-blue-400">
                          {reqItem.matchedHelperName ?? 'auto'} ({reqItem.matchScorePct}%)
                        </code>
                      </span>
                      {reqItem.status === 'open' ? (
                        <button
                          type="button"
                          onClick={() => void handleResolveSwarmHelp(reqItem)}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                        >
                          Rozwiąż i Opublikuj na Blackboard
                        </button>
                      ) : (
                        <code className="font-mono text-emerald-600 dark:text-emerald-400">
                          {reqItem.blackboardSlotKey}
                        </code>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Shared Environment Workspace Sync Checkpoints */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold">
                  Atomowe Punkty Synchronizacji Wspólnego Środowiska (Sync Checkpoints SHA-256)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Zapisuje migawkę wersji skilli w MCP Universal Registry, potwierdzonych faktów
                  Blackboard i aktywnych blokad semantycznych dla wszystkich agentów w sesji.
                </p>
              </div>

              <form onSubmit={handleCreateSyncCheckpoint} className="flex gap-2 text-xs">
                <input
                  type="text"
                  required
                  value={checkpointLabel}
                  onChange={(e) => setCheckpointLabel(e.target.value)}
                  placeholder="Etykieta punktu synchronizacji…"
                  className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={checkpointSubmitting}
                  className="px-3.5 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer shrink-0"
                >
                  {checkpointSubmitting ? 'Tworzenie…' : 'Utwórz Sync Checkpoint'}
                </button>
              </form>

              <div className="space-y-3">
                {(data.syncCheckpoints ?? []).map((chk) => (
                  <div
                    key={chk.id}
                    className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">{chk.label}</span>
                      <code className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                        SHA-256: {chk.checkpointSha256.slice(0, 14)}…
                      </code>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {chk.pinnedSkillVersions.map((pv) => (
                        <span
                          key={`${chk.id}_${pv.slug}`}
                          className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]"
                        >
                          {pv.slug}@{pv.semver}
                        </span>
                      ))}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between">
                      <span>
                        Autor: <code className="font-mono">{chk.authorAgentId}</code> · Gotowość:{' '}
                        <strong>{chk.readinessScorePct}%</strong>
                      </span>
                      <span>Faktów Blackboard: {chk.verifiedBlackboardKeys.length}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}


import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useUrlTab, useViewSearchField } from '../lib/view-state'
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

/** The seven tabs of this route, in the order the tab list draws them. */
const HUB_TABS: readonly HubTab[] = [
  'environment',
  'blackboard_locks',
  'consensus',
  'bundles',
  'presence_handoff',
  'playbooks',
  'universal_registry',
]

const BLACKBOARD_STATUS_META: Record<
  BlackboardSlotStatus,
  { label: string; badgeClass: string }
> = {
  verified: {
    label: __t('potwierdzony-fakt-verified-my76am'),
    badgeClass:
      'bg-ok/10 text-ok border-ok/30',
  },
  in_progress: {
    label: __t('w-trakcie-weryfikacji-in-progress-5m4xam'),
    badgeClass: 'bg-accent/10 text-accent border-accent/30',
  },
  hypothesis: {
    label: __t('hipoteza-robocza-hypothesis-q6drni'),
    badgeClass:
      'bg-warn/10 text-warn border-warn/30',
  },
  blocked: {
    label: __t('zablokowane-blocked-rq7hg3'),
    badgeClass: 'bg-danger/10 text-danger border-danger/30',
  },
}

export function AgentCoordinationHubView({ refreshSignal, onNavigate }: Props) {
  // The open tab lives in `?tab=`, so a link opens the same tab. A tab click
  // replaces the URL instead of pushing, so Back still steps between routes.
  const [activeTab, selectTab] = useUrlTab(HUB_TABS, 'environment')
  const setActiveTab = (tab: HubTab) => selectTab(tab)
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
  const [bbSearch, setBbSearch] = useViewSearchField()
  const [selectedSlotKey, setSelectedSlotKey] = useState<string | null>(null)
  const [bbKey, setBbKey] = useState('shared/contracts/mcp-gateway-session-schema')
  const [bbNamespace, setBbNamespace] = useState('shared-architecture')
  const [bbTitle, setBbTitle] = useState('')
  const [bbStatus, setBbStatus] = useState<BlackboardSlotStatus>('verified')
  const [bbSummary, setBbSummary] = useState('')
  const [bbOwnerId, setBbOwnerId] = useState('agent-arch-lead')
  const [bbOwnerRole, setBbOwnerRole] = useState(__t('architekt-systemowy-ai-c1f8hk'))
  const [bbConfidence, setBbConfidence] = useState(95)
  const [bbEvidenceRefs, setBbEvidenceRefs] = useState('server.ts, agent-env-mcp-server/src/runtime.ts')
  const [bbSubmitting, setBbSubmitting] = useState(false)

  // Semantic lock form state
  const [lockKey, setLockKey] = useState('symbol:createMcpAioApp')
  const [lockKind, setLockKind] = useState<SemanticResourceKind>('code_symbol')
  const [lockAgentId, setLockAgentId] = useState('agent-backend-builder')
  const [lockRole, setLockRole] = useState(__t('inzynier-backend-mcp-m85ynl'))
  const [lockIntent, setLockIntent] = useState(
    __t('rejestracja-nowych-endpointow-koordynacji-wieloa-5cuwzo'),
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
    __t('opcja-minimalizuje-narzut-tokenow-schematu-omq5ms'),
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
    __t('przeprowadz-audyt-bezpieczenstwa-owasp-i-x6skjg'),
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
  const [presRole, setPresRole] = useState(__t('inzynier-optymalizacji-kontekstu-i-sladow-cld1sn'))
  const [presStatus, setPresStatus] = useState<AgentPresenceStatus>('idle')
  const [presBundleSlug, setPresBundleSlug] = useState('fullstack-feature-implementer')
  const [presToolGroups, setPresToolGroups] = useState('environment, traces, memory, skills, workflows')
  const [presSkillSlugs, setPresSkillSlugs] = useState('mcp-tool-verification, repo-context-onboarding')
  const [presContextPct, setPresContextPct] = useState(19)
  const [presTaskSummary, setPresTaskSummary] = useState(__t('gotowy-do-przejecia-zadan-optymalizacyjnych-wt9wos'))
  const [presSubmitting, setPresSubmitting] = useState(false)

  // Capability-Scored Task Auction state
  const [auctionTitle, setAuctionTitle] = useState(__t('weryfikacja-kontraktow-api-i-testy-i8e6ws'))
  const [auctionObjective, setAuctionObjective] = useState(
    __t('uruchom-testy-regresji-i-zweryfikuj-2zpok2'),
  )
  const [auctionToolGroups, setAuctionToolGroups] = useState('evals, traces, workspace, processes')
  const [auctionSkills, setAuctionSkills] = useState('mcp-tool-verification')
  const [auctionResult, setAuctionResult] = useState<TaskAuctionBidResult | null>(null)
  const [auctionRunning, setAuctionRunning] = useState(false)

  // Zero-Loss Context Handoff Capsule state
  const [handoffFromId, setHandoffFromId] = useState('agent-backend-builder')
  const [handoffFromRole, setHandoffFromRole] = useState(__t('inzynier-backend-mcp-m85ynl'))
  const [handoffToId, setHandoffToId] = useState('agent-qa-verifier')
  const [handoffToRole, setHandoffToRole] = useState(__t('inzynier-jakosci-ewaluacji-i-regresji-ijuxog'))
  const [handoffTitle, setHandoffTitle] = useState(__t('przekazanie-wdrozonych-endpointow-mcp-do-motgmu'))
  const [handoffSummary, setHandoffSummary] = useState(
    __t('zaimplementowano-6-nowych-narzedzi-mcp-kbtsgl'),
  )
  const [handoffNextSteps, setHandoffNextSteps] = useState(
    __t('uruchom-suite-42-w-self-ddugtv'),
  )
  const [handoffSubmitting, setHandoffSubmitting] = useState(false)

  // Shared Composite Tool-Skill Playbook composer state
  const [showPlaybookForm, setShowPlaybookForm] = useState(false)
  const [pbName, setPbName] = useState('')
  const [pbCategory, setPbCategory] =
    useState<SharedToolSkillPlaybook['category']>('coordination')
  const [pbDesc, setPbDesc] = useState('')
  const [pbRoles, setPbRoles] = useState(__t('inzynier-backend-mcp-m85ynl'))
  const [pbToolGroups, setPbToolGroups] = useState('environment, workspace, memory, skills, evals')
  const [pbSkills, setPbSkills] = useState('mcp-tool-verification')
  const [pbStep1Title, setPbStep1Title] = useState(__t('bootstrap-manifestu-i-weryfikacja-skilli-v1pv3a'))
  const [pbStep1Tool, setPbStep1Tool] = useState('agent_env_dependency_doctor')
  const [pbStep2Title, setPbStep2Title] = useState(__t('publikacja-zweryfikowanego-artefaktu-na-blackboa-ag258d'))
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
  const [uregInstructions, setUregInstructions] = useState(__t('ureg.defaultInstructions'))
  const [uregChangelog, setUregChangelog] = useState(__t('rejestracja-nowej-wersji-skilla-w-egjzf3'))
  const [uregRequiresSkills, setUregRequiresSkills] = useState('multi-agent-orchestration, mcp-tool-verification')
  const [uregRequiresTools, setUregRequiresTools] = useState('agent_blackboard_query, agent_semantic_lock_acquire')
  const [uregToolGroups, setUregToolGroups] = useState('environment, skills, optimization_journal')
  const [uregPinnedTools, setUregPinnedTools] = useState('agent_blackboard_query, mcp_universal_registry_resolve_deps')
  const [uregSubmitting, setUregSubmitting] = useState(false)
  const [depResolution, setDepResolution] = useState<UniversalSkillDependencyResolution | null>(null)
  const [resolvingSlug, setResolvingSlug] = useState<string | null>(null)
  const [pullTargetAgentId, setPullTargetAgentId] = useState('')
  const [pullingSlug, setPullingSlug] = useState<string | null>(null)
  const [recordingSlug, setRecordingSlug] = useState<string | null>(null)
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
  const [checkpointLabel, setCheckpointLabel] = useState(__t('synchronizacja-srodowiska-i-wersji-universal-sfmbms'))
  const [checkpointSubmitting, setCheckpointSubmitting] = useState(false)

  const loadHub = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<AgentCoordinationHubOverview>('/api/coordination-hub')
      setData(res)
      setPullTargetAgentId(current => res.agentPresence?.some(agent => agent.agentId === current) ? current : '')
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
          : __t('nie-udalo-sie-pobrac-stanu-x0calu'),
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
      setActionBanner({ kind: 'error', text: __t('schowek-niedostepny-w-tym-kontekscie-lugh4y') })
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
          ownerRole: bbOwnerRole.trim() || __t('specjalista-mcp-nay2ui'),
          confidencePct: Number(bbConfidence) || 85,
          evidenceRefs,
        },
      })
      setSelectedSlotKey(res.slot.key)
      setBbTitle('')
      setBbSummary('')
      setActionBanner({
        kind: 'ok',
        text: __t('zapisano-fakt-0-v-1-gv5gj2', { 0: res.slot.key, 1: res.slot.version }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-zapisu-na-tablicy-blackboard-hci3fe'),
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
          holderRole: lockRole.trim() || __t('specjalista-mcp-nay2ui'),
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
        text: err instanceof Error ? err.message : __t('blad-zakladania-blokady-semantycznej-x8fqlf'),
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
          ? __t('zwolniono-blokade-0-i-automatycznie-boehgd', { 0: lockIdOrKey, 1: res.promotedNextAgentId })
          : __t('zwolniono-blokade-semantyczna-0-xzztw3', { 0: lockIdOrKey }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-zwalniania-blokady-semantycznej-v9pcql'),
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
            agentRole: voteAgentRole.trim() || __t('specialist-agent-y0ujj9'),
            selectedOptionId: voteOptionId,
            choice: voteChoice,
            weight: Number(voteWeight) || 1.0,
            rationale: voteRationale.trim(),
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: __t('zarejestrowano-glos-agenta-0-w-aqel9c', { 0: voteAgentId, 1: res.proposal.title, 2: res.proposal.status }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-rejestrowania-glosu-rfc-hspwrn'),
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
                  newRfcOption1Summary.trim() || __t('wariant-podstawowy-o-niskim-narzucie-ffcgpo'),
              },
              {
                id: 'opt-b',
                label: newRfcOption2Label.trim(),
                technicalSummary: newRfcOption2Summary.trim() || __t('wariant-alternatywny-4n1jt9'),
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
        text: __t('otwarto-nowa-propozycje-konsensusu-rfc-kukbmi', { 0: res.proposal.title }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-tworzenia-propozycji-rfc-8bn6ml'),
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
        text: err instanceof Error ? err.message : __t('blad-dopasowania-pakietu-narzedzi-do-5r82kx'),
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
        text: __t('utworzono-pakiet-roli-i-narzedzi-sd9dgw', { 0: res.bundle.name, 1: res.bundle.slug }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-skladania-pakietu-roli-agenta-4lpbel'),
      })
    } finally {
      setBundleSubmitting(false)
    }
  }

  function handleLaunchDojoWithBundle(bundle: AgentCapabilityBundle, customTask?: string) {
    onNavigate('dojo', undefined, {
      title: __t('sesja-roli-0-hcwjon', { 0: bundle.name }),
      prompt:
        customTask?.trim() ||
        __t('dzialasz-w-roli-0-wykorzystaj-3gbhtu', { 0: bundle.targetRole, 1: bundle.toolGroups.join(', '), 2: bundle.memoryNamespacePrefix }),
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
          __t('0-1-2-cel-3-803oui', { 0: s.stepOrder, 1: s.toolName, 2: s.title, 3: s.purpose, 4: s.blackboardOutputKey ? ` (Blackboard: "${s.blackboardOutputKey}")` : '' }),
      )
      .join('\n')
    onNavigate('dojo', undefined, {
      title: `Playbook: ${playbook.name}`,
      prompt: __t('wykonaj-wielokrokowy-potok-narzedzi-i-ejwiwe', { 0: playbook.name, 1: stepsText }),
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
            ? __t('doktor-srodowiska-automatycznie-wygenerowal-i-xfrkia', { 0: res.provisionedSkillSlugs.join(', '), 1: res.healthScorePct })
            : __t('audyt-doktora-srodowiska-zakonczony-stan-mjmzou', { 0: res.healthScorePct, 1: res.issues.length }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-uruchamiania-doktora-srodowiska-8sd45k'),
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
        text: __t('zaktualizowano-obecnosc-heartbeat-agenta-0-gzjbxt', { 0: res.node.agentName, 1: res.node.status, 2: res.node.contextWindowUtilizationPct }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-aktualizacji-obecnosci-agenta-12ht8h'),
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
        text: __t('aukcja-rozstrzygnieta-zadanie-przydzielono-agent-t9mdmn', { 0: res.winningAgentName, 1: res.winningScorePct, 2: res.blackboardDelegationKey }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-aukcji-zadania-fu31lb'),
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
            fromAgentRole: handoffFromRole.trim() || __t('source-agent-ujuekp'),
            toAgentId: handoffToId.trim(),
            toAgentRole: handoffToRole.trim() || __t('target-agent-xlo9ax'),
            taskTitle: handoffTitle.trim(),
            executiveSummary: handoffSummary.trim(),
            nextStepChecklist:
              nextStepChecklist.length > 0 ? nextStepChecklist : [__t('kontynuuj-weryfikacje-rolqrm')],
            transferSemanticLocks: true,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: __t('utworzono-kapsule-handoff-sha-256-qrfic8', { 0: res.capsule.capsuleSha256.slice(0, 12), 1: res.capsule.fromAgentId, 2: res.capsule.toAgentId, 3: res.capsule.transferredSemanticLocks.length }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-tworzenia-kapsuly-handoff-rra22u'),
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
            targetRole: pbRoles.trim() || __t('specjalista-mcp-nay2ui'),
            requiredToolGroups:
              requiredToolGroups.length > 0 ? requiredToolGroups : ['environment', 'memory'],
            requiredSkillSlugs,
            steps: [
              {
                title: pbStep1Title.trim(),
                toolName: pbStep1Tool.trim() || 'agent_env_dependency_doctor',
                skillSlug: requiredSkillSlugs[0] || null,
                purpose: __t('weryfikacja-stanu-wspolnego-srodowiska-i-rtl9d1'),
                blackboardOutputKey: 'shared/playbooks/step-1-verified',
              },
              {
                title: pbStep2Title.trim(),
                toolName: pbStep2Tool.trim() || 'agent_blackboard_upsert',
                skillSlug: null,
                purpose: __t('zapis-potwierdzonego-rezultatu-dla-kolejnych-0b2zen'),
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
        text: __t('opublikowano-nowy-wspolny-potok-narzedzi-jsk3ml', { 0: res.playbook.name, 1: res.playbook.slug }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-zapisu-playbooka-ywqf6i'),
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
        text: __t('zarejestrowano-w-mcp-universal-registry-vuc9cy', { 0: res.entry.name, 1: res.entry.slug, 2: res.entry.semver, 3: res.entry.latestVersionId }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-rejestracji-w-mcp-universal-10supx'),
      })
    } finally {
      setUregSubmitting(false)
    }
  }

  async function handleResolveSkillDeps(slug: string, autoInstall: boolean) {
    if (resolvingSlug) return
    if (!autoInstall) setDepResolution(null)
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
            expectedPlanId: autoInstall ? depResolution?.planId : undefined,
          },
        },
      )
      setDepResolution(res)
      if (autoInstall) {
        setActionBanner({
          kind: 'ok',
          text: res.autoInstalledSlugs.length
            ? __t('coordination.installedSkills', { skills: res.autoInstalledSlugs.join(', ') })
            : __t('rozwiazano-drzewo-zaleznosci-dag-dla-fy1oda', { 0: res.rootSlug, 1: res.installOrder.join(' → '), 2: '' }),
        })
        await loadHub()
      }
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-rozwiazywania-drzewa-zaleznosci-skilla-a62xho'),
      })
    } finally {
      setResolvingSlug(null)
    }
  }

  async function handleRecordSkillUsage(slug: string, succeeded: boolean) {
    if (recordingSlug) return
    setRecordingSlug(slug)
    setActionBanner(null)
    try {
      const res = await apiRequest<{ entry: UniversalRegistrySkillEntry }>(
        '/api/coordination-hub/universal-registry/record-usage',
        {
          method: 'POST',
          body: {
            slug,
            succeeded,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: __t('zaktualizowano-telemetrie-uzycia-skilla-0-ukqo38', { 0: res.entry.slug, 1: res.entry.successRatePct, 2: res.entry.effectivenessRankScore, 3: res.entry.usageCount }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-zapisu-telemetrii-skilla-2gcq7i'),
      })
    } finally {
      setRecordingSlug(null)
    }
  }

  const targetId = pullTargetAgentId.trim()
  const canPull = !loading && !error && !pullingSlug && targetId.length >= 2 && targetId.length <= 80 &&
    (!data?.agentPresence?.length || data.agentPresence.some(agent => agent.agentId === targetId))

  async function handlePullSkillToAgent(slug: string) {
    if (!canPull) return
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
        text: __t('pobrano-pull-skill-0-v-rzrbsc', { 0: res.entry.slug, 1: res.entry.semver, 2: res.receipt.resolvedDependencySlugs.join(' → '), 3: res.agentPresence.agentName, 4: res.receipt.receiptSha256.slice(0, 12) }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-pobierania-skilla-do-agenta-f0upgd'),
      })
    } finally {
      setPullingSlug(null)
    }
  }

  async function handleVerifyUniversalSkill(
    entry: UniversalRegistrySkillEntry,
    status: 'peer_verified' | 'gold_standard',
  ) {
    const { slug } = entry
    setVerifyingSlug(slug)
    setActionBanner(null)
    try {
      const res = await apiRequest<{ entry: UniversalRegistrySkillEntry }>(
        '/api/coordination-hub/universal-registry/verify',
        {
          method: 'POST',
          body: {
            slug,
            expectedVersionId: entry.latestVersionId,
            status,
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: __t('zweryfikowano-skill-0-statusem-1-avyt2z', { 0: res.entry.slug, 1: res.entry.verificationStatus, 2: (res.entry.verifiedByAgents ?? []).join(', '), 3: res.entry.effectivenessRankScore }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-weryfikacji-skilla-w-universal-0ryba3'),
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
        text: __t('zlozono-pakiet-wspolnego-srodowiska-0-ns0gjh', { 0: res.pack.title, 1: res.pack.slug, 2: res.pack.resolvedTransitiveSkillSlugs.length, 3: res.pack.mountedByAgents.join(', ') }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-skladania-pakietu-wspolnego-srodowiska-4lx4u5'),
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
            requesterRole: __t('full-stack-ui-implementation-agent-xll1zy'),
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
        text: __t('opublikowano-prosbe-o-pomoc-swarm-cww8or', { 0: res.helpRequest.title, 1: res.helpRequest.matchedHelperName ?? __t('brak-vgti7p'), 2: res.helpRequest.matchScorePct }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-wysylania-zgloszenia-pomocy-swarm-6yilo0'),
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
            resolutionSummary: __t('zweryfikowano-drzewo-zaleznosci-dag-oraz-3ch0gn', { 0: reqItem.title }),
          },
        },
      )
      setActionBanner({
        kind: 'ok',
        text: __t('rozwiazano-zgloszenie-swarm-0-i-qfqjw1', { 0: res.helpRequest.title, 1: res.helpRequest.blackboardSlotKey }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-zamykania-zgloszenia-pomocy-swarm-4c8bva'),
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
        text: __t('rozgloszono-punkt-synchronizacji-srodowiska-sha-9r3xyx', { 0: res.checkpoint.checkpointSha256.slice(0, 12), 1: res.checkpoint.pinnedSkillVersions.length }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-tworzenia-punktu-synchronizacji-7oma8y'),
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
        text: __t('federacja-pasow-narzedzi-i-skilli-who14o', { 0: res.receipt.unifiedSkillSlugs.length, 1: res.receipt.unifiedToolGroups.length, 2: res.receipt.federatedAgentIds.length, 3: res.receipt.federationSha256.slice(0, 14) }),
      })
      await loadHub()
    } catch (err) {
      setActionBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : __t('blad-federacji-pasow-narzedziowych-roju-qi9wvq'),
      })
    } finally {
      setFederatingToolbelt(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="bg-surface border border-line rounded-lg p-6 text-sm text-muted-ink">
        {__t('ladowanie-centrum-koordynacji-i-wspolnego-b0pbcq')}</div>
    )
  }

  if (error && !data) {
    return (
      <ListState
        kind="error"
        message={safeErrorMessage(error, __t('blad-pobierania-danych-koordynacji-wieloagentowe-vxb0oe'))}
        onAction={() => void loadHub()}
      />
    )
  }

  if (!data) return null
  const unavailableSkills = depResolution?.nodes
    .filter(node => !node.installedInSkillStore && !node.inUniversalRegistry)
    .map(node => node.slug) ?? []
  const { manifest, doctorReport } = data
  const activeSemanticLocks = data.semanticLocks.filter((l) => l.status === 'active')

  return (
    <div className="space-y-6">
      {/* Header & Top Summary Bar */}
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 text-xs font-mono uppercase tracking-wider rounded bg-accent/10 text-ink border border-accent/20">
                {__t('multi-agent-coordination-shared-env-hub-1pap80')}</span>
              <span className="text-xs font-mono text-muted-ink">
                SHA-256: {manifest.manifestFingerprintSha256.slice(0, 16)}…
              </span>
            </div>
            <h2 className="text-base font-bold tracking-tight">
              {__t('centrum-koordynacji-pracy-agentow-ai-cdx9t9')}</h2>
            <p className="text-xs text-ink max-w-3xl">
              {__t('jednolite-srodowisko-wykonawcze-mcp-umozliwiajac-0etghq')}</p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadHub()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-line hover:bg-raised text-xs font-medium cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{__t('odswiez-manifest-8k5s4n')}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('mcp-catalog')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-line hover:bg-raised text-xs font-medium cursor-pointer"
            >
              <Boxes className="w-3.5 h-3.5" />
              <span>{__t('katalog-mcp-nc7eik')}{manifest.environmentReadiness.totalRegisteredTools})</span>
            </button>
            <button
              type="button"
              disabled={federatingToolbelt}
              onClick={() => void handleFederateSwarmToolbelt()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-ok hover:bg-ok text-on-accent text-xs font-medium disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {federatingToolbelt ? __t('federacja-zqryi0') : __t('federuj-pasy-narzedzi-i-skille-pscky9')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('skills')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-medium cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{__t('biblioteka-skilli-tyi09n')}{manifest.environmentReadiness.activeSkillsCount})</span>
            </button>
          </div>
        </div>

        {/* Key Operational Metrics Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-line">
          <div className="p-3 rounded-md bg-raised border border-line/80">
            <span className="text-xs text-muted-ink block">
              {__t('gotowosc-i-doktor-srodowiska-bdlqld')}</span>
            <span className="text-lg font-bold font-mono tabular-nums text-ok">
              {doctorReport.healthScorePct}%
            </span>
            <span className="text-xs text-muted-ink block">
              {manifest.environmentReadiness.totalRegisteredTools} {__t('narzedzi-d91mal')}{' '}
              {manifest.environmentReadiness.totalRegisteredToolGroups} {__t('grup-fzzp0h')}{' '}</span>
          </div>

          <div className="p-3 rounded-md bg-raised border border-line/80">
            <span className="text-xs text-muted-ink block">
              {__t('fakty-na-blackboardzie-5spxo8')}</span>
            <span className="text-lg font-bold font-mono tabular-nums">
              {manifest.activeCoordinationState.verifiedFactsCount} /{' '}
              {manifest.activeCoordinationState.activeBlackboardSlotsCount}
            </span>
            <span className="text-xs text-muted-ink block">
              {__t('potwierdzonych-ustalen-1lmyio')}</span>
          </div>

          <div className="p-3 rounded-md bg-raised border border-line/80">
            <span className="text-xs text-muted-ink block">
              {__t('blokady-semantyczne-481ntw')}</span>
            <span className="text-lg font-bold font-mono tabular-nums text-warn">
              {manifest.activeCoordinationState.activeSemanticLocksCount}
            </span>
            <span className="text-xs text-muted-ink block">
              {__t('aktywnych-rezerwacji-fhm9z1')}</span>
          </div>

          <div className="p-3 rounded-md bg-raised border border-line/80">
            <span className="text-xs text-muted-ink block">
              {__t('agenci-online-handoffy-i5sqf4')}</span>
            <span className="text-lg font-bold font-mono tabular-nums text-accent">
              {data.agentPresence.length} / {data.handoffCapsules.length}
            </span>
            <span className="text-xs text-muted-ink block">
              {__t('aktywnych-agentow-kapsul-sha-256-lfazc1')}</span>
          </div>

          <div className="p-3 rounded-md bg-raised border border-line/80">
            <span className="text-xs text-muted-ink block">
              {__t('pakiety-rol-i-playbooki-t3nz9m')}</span>
            <span className="text-lg font-bold font-mono tabular-nums">
              {data.capabilityBundles.length} / {data.playbooks.length}
            </span>
            <span className="text-xs text-muted-ink block">
              {__t('rol-wielokrokowych-potokow-am6i13')}</span>
          </div>

          <div className="p-3 rounded-md bg-raised border border-line/80">
            <span className="text-xs text-muted-ink block">
              {__t('wspolna-pamiec-reguly-k12cqu')}</span>
            <span className="text-lg font-bold font-mono tabular-nums">
              {manifest.environmentReadiness.sharedMemoryEntriesCount}
            </span>
            <span className="text-xs text-muted-ink block">
              {__t('rekordow-lebwh3')}{' '}{manifest.environmentReadiness.activePolicyRulesCount} {__t('regul-vxm7ra')}{' '}</span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          className="flex flex-wrap items-center gap-2 pt-2 border-t border-line"
          role="tablist"
          aria-label={__t('moduly-centrum-koordynacji-agentow-9y1awt')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'environment'}
            onClick={() => setActiveTab('environment')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'environment'
                ? 'bg-accent text-on-accent'
                : 'bg-raised text-ink hover:bg-raised'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>{__t('1-wspolne-srodowisko-i-doktor-fkq9yd')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'blackboard_locks'}
            onClick={() => setActiveTab('blackboard_locks')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'blackboard_locks'
                ? 'bg-accent text-on-accent'
                : 'bg-raised text-ink hover:bg-raised'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>
              {__t('2-tablica-blackboard-tnnsgm')}{data.blackboardSlots.length}{__t('i-blokady-rs036j')}{' '}{activeSemanticLocks.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'consensus'}
            onClick={() => setActiveTab('consensus')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'consensus'
                ? 'bg-accent text-on-accent'
                : 'bg-raised text-ink hover:bg-raised'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            <span>{__t('3-konsensus-rfc-0-9d4kq', { 0: data.consensusProposals.length })}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bundles'}
            onClick={() => setActiveTab('bundles')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'bundles'
                ? 'bg-accent text-on-accent'
                : 'bg-raised text-ink hover:bg-raised'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{__t('4-pakiety-rol-i-skilli-winjz8')}{data.capabilityBundles.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'presence_handoff'}
            onClick={() => setActiveTab('presence_handoff')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'presence_handoff'
                ? 'bg-accent text-on-accent'
                : 'bg-raised text-ink hover:bg-raised'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>
              {__t('5-obecnosc-agentow-sua8x9')}{data.agentPresence.length}{__t('aukcje-zadan-handoff-sha-256-sao38x')}{' '}{data.handoffCapsules.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'playbooks'}
            onClick={() => setActiveTab('playbooks')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'playbooks'
                ? 'bg-accent text-on-accent'
                : 'bg-raised text-ink hover:bg-raised'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{__t('6-wspolne-potoki-narzedzi-i-bejg81')}{data.playbooks.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'universal_registry'}
            onClick={() => setActiveTab('universal_registry')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'universal_registry'
                ? 'bg-accent text-on-accent'
                : 'bg-raised text-ink hover:bg-raised'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5" />
            <span>
              {__t('coordination.registryTabPrefix')}{(data.universalRegistry ?? []).length}{__t('zaleznosci-dag-pomoc-swarm-9mosk6')}{' '}</span>
          </button>
        </div>
      </section>

      {actionBanner && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            actionBanner.kind === 'ok'
              ? 'bg-ok/10 border-ok/30 text-ok'
              : 'bg-danger/10 border-danger/30 text-danger'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="underline font-medium cursor-pointer shrink-0"
          >
            {__t('zamknij-0pdbt5')}</button>
        </div>
      )}

      {/* TAB 1: SHARED ENVIRONMENT BOOTSTRAPPER, 1-CLICK MANIFEST & DEPENDENCY DOCTOR */}
      {activeTab === 'environment' && (
        <div className="space-y-6">
          {/* Environment Dependency Doctor & Auto-Provisioner Card */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-ok" />
                  <h3 className="text-sm font-bold">
                    {__t('doktor-zaleznosci-wspolnego-srodowiska-i-qqhkpu')}</h3>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-mono font-semibold ${
                      doctorReport.missingSkillsCount === 0
                        ? 'bg-ok/10 text-ok border border-ok/30'
                        : 'bg-warn/10 text-warn border border-warn/30'
                    }`}
                  >
                    {__t('zdrowie-d50r93')}{' '}{doctorReport.healthScorePct}%
                  </span>
                </div>
                <p className="text-xs text-muted-ink mt-0.5">
                  {__t('weryfikuje-spojnosc-wszystkich-pakietow-rol-udlwf7')}{doctorReport.bundlesAuditedCount}{__t('wielokrokowych-playbookow-qwq7x2')}{doctorReport.playbooksAuditedCount}{__t('oraz-plikow-skill-md-w-g10skx')}{__t('coordination.doctorInstalledCount', { 0: doctorReport.installedSkillsCount })}
                </p>
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={doctorRunning}
                  onClick={() => void handleRunEnvDoctor(false)}
                  className="px-3 py-1.5 rounded-md border border-line hover:bg-raised text-xs font-medium cursor-pointer"
                >
                  {doctorRunning ? __t('skanowanie-gh7icb') : __t('skanuj-zaleznosci-v55wc7')}
                </button>
                <button
                  type="button"
                  disabled={doctorRunning}
                  onClick={() => void handleRunEnvDoctor(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-ok hover:bg-ok text-on-accent text-xs font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{__t('napraw-i-dozbroj-brakujace-skille-dklkbv')}</span>
                </button>
              </div>
            </div>

            {doctorReport.issues.length === 0 ? (
              <div className="p-3.5 rounded-md bg-ok/10 border border-ok/25 text-xs text-ink flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-ok shrink-0" />
                <span>
                  {__t('wszystkie-skille-wymagane-przez-pakiety-urbxy1')}</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {doctorReport.issues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`p-3 rounded-md border text-xs space-y-1 ${
                      issue.status === 'provisioned'
                        ? 'bg-ok/5 border-ok/30'
                        : 'bg-warn/5 border-warn/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono font-semibold text-accent">
                        {issue.targetSlugOrKey}
                      </code>
                      <span
                        className={`px-2 py-0.5 rounded text-micro font-mono uppercase ${
                          issue.status === 'provisioned'
                            ? 'bg-ok/15 text-ok'
                            : 'bg-warn/15 text-warn'
                        }`}
                      >
                        {issue.status === 'provisioned' ? __t('coordination.autoProvisioned') : issue.kind}
                      </span>
                    </div>
                    <p className="text-ink">{issue.description}</p>
                    <p className="text-xs text-muted-ink">
                      {__t('wymagane-przez-hd13zt')}{' '}{issue.referencedBy}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-accent" />
                    <span>{__t('zunifikowane-punkty-podlaczenia-srodowiska-mcp-qj4336')}</span>
                  </h3>
                  <p className="text-xs text-muted-ink mt-0.5">
                    {__t('wszystkie-agenty-podlaczone-do-ponizszych-8ojlj8')}</p>
                </div>
                <span className="px-2 py-0.5 rounded text-xs font-mono bg-raised text-ink">
                  {__t('sesja-yoenv7')}{' '}{manifest.sharedSessionId}
                </span>
              </div>

              <div className="space-y-3">
                {[
                  {
                    key: 'gateway',
                    label: __t('profil-gateway-progressive-disclosure-94-rxgeu0'),
                    desc: __t('zalecany-dla-wiekszosci-agentow-udostepnia-t2qtiv'),
                    value: manifest.mcpEndpoints.gatewayProfileUrl,
                  },
                  {
                    key: 'orchestrator',
                    label: __t('profil-orchestrator-koordynacja-blackboard-2w8r5'),
                    desc: __t('dla-agentow-prowadzacych-i-koordynatorow-rwh1w8'),
                    value: manifest.mcpEndpoints.orchestratorProfileUrl,
                  },
                  {
                    key: 'full_http',
                    label: __t('pelny-strumien-mcp-streamable-http-pb8u7y'),
                    desc: __t('standardowy-endpoint-http-sse-zgodny-k9jd0r'),
                    value: manifest.mcpEndpoints.streamableHttpUrl,
                  },
                  {
                    key: 'stdio',
                    label: __t('lokalny-transport-stdio-dla-lokalnych-0e5v0t'),
                    desc: __t('komenda-startowa-uruchamiajaca-serwer-mcp-5cicnb'),
                    value: manifest.mcpEndpoints.stdioCommand,
                  },
                ].map((endpoint) => (
                  <div
                    key={endpoint.key}
                    className="p-3.5 rounded-md bg-raised border border-line space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{endpoint.label}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(endpoint.key, endpoint.value)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-line hover:bg-raised text-xs font-medium cursor-pointer"
                      >
                        {copiedKey === endpoint.key ? (
                          <>
                            <Check className="w-3 h-3 text-ok" />
                            <span>{__t('skopiowano-qkqmur')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>{__t('kopiuj-wvoq9f')}</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-xs text-muted-ink">{endpoint.desc}</p>
                    <div className="px-2.5 py-1.5 rounded bg-raised text-ink font-mono text-xs overflow-x-auto">
                      {endpoint.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-3.5 rounded-md bg-accent/5 border border-accent/20 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold flex items-center gap-1.5 text-accent">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{__t('kryptograficzny-fingerprint-manifestu-wspolnego--zr2j7t')}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText('fingerprint', manifest.manifestFingerprintSha256)
                    }
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-0.5 rounded border border-accent/30 text-xs text-ink hover:bg-accent/10 cursor-pointer"
                  >
                    {copiedKey === 'fingerprint' ? __t('skopiowano-sha-256-gpd8xd') : __t('kopiuj-sha-256-0kyxm9')}
                  </button>
                </div>
                <p className="font-mono text-xs break-all text-ink">
                  {manifest.manifestFingerprintSha256}
                </p>
                <p className="text-xs text-muted-ink">
                  {__t('agenty-porownuja-ten-skrot-poprzez-eomvc6')}{' '}
                  <code className="font-mono">agent_shared_env_bootstrap</code>{__t('aby-upewnic-sie-ze-korzystaja-9usp3u')}{' '}</p>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-6">
              <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-ok" />
                  <span>{__t('protokol-onboardingu-nowego-agenta-do-om1d1o')}</span>
                </h3>
                <ol className="space-y-2.5 text-xs text-ink">
                  {manifest.quickOnboardingInstructions.map((step, idx) => (
                    <li
                      key={idx}
                      className="p-2.5 rounded-md bg-raised border border-line/80 flex items-start gap-2.5"
                    >
                      <span className="w-5 h-5 rounded-full bg-accent/15 text-ink font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="bg-surface border border-line rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Network className="w-4 h-4 text-accent" />
                  <span>{__t('narzedzia-mcp-koordynacji-wieloagentowej-16-cdlw35')}</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {[
                    {
                      name: 'agent_shared_env_bootstrap',
                      desc: __t('pobiera-manifest-sha-256-endpointy-m054gj'),
                    },
                    {
                      name: 'agent_env_dependency_doctor',
                      desc: __t('audytuje-i-automatycznie-dozbraja-brakujace-vxopny'),
                    },
                    {
                      name: 'agent_blackboard_upsert',
                      desc: __t('publikuje-fakt-hipoteze-na-tablicy-282hrj'),
                    },
                    {
                      name: 'agent_blackboard_query',
                      desc: __t('filtruje-tablice-faktow-wg-przestrzeni-dugi6g'),
                    },
                    {
                      name: 'agent_semantic_lock_acquire',
                      desc: __t('rezerwuje-zasob-logiczny-symbol-api-392gpy'),
                    },
                    {
                      name: 'agent_semantic_lock_release',
                      desc: __t('zwalnia-blokade-i-awansuje-kolejnego-egssw2'),
                    },
                    {
                      name: 'agent_consensus_propose',
                      desc: __t('otwiera-glosowanie-rfc-nad-architektura-8zrhjq'),
                    },
                    {
                      name: 'agent_consensus_vote',
                      desc: __t('oddaje-wazony-glos-agenta-i-ue7i0s'),
                    },
                    {
                      name: 'agent_bundle_list',
                      desc: __t('zwraca-gotowe-pakiety-rol-narzedzia-grvth9'),
                    },
                    {
                      name: 'agent_bundle_assemble',
                      desc: __t('tworzy-nowy-wspoldzielony-pakiet-roli-0i7v7k'),
                    },
                    {
                      name: 'agent_bundle_match_task',
                      desc: __t('automatycznie-dobiera-najlepszy-pakiet-roli-02p7bw'),
                    },
                    {
                      name: 'agent_presence_heartbeat',
                      desc: __t('rejestruje-zywa-obecnosc-zamontowane-narzedzia-ebk8q7'),
                    },
                    {
                      name: 'agent_task_auction_delegate',
                      desc: __t('przeprowadza-aukcje-zadania-i-deleguje-d4xq7u'),
                    },
                    {
                      name: 'agent_handoff_capsule_create',
                      desc: __t('tworzy-kapsule-handoff-sha-256-2g9vgk'),
                    },
                    {
                      name: 'agent_playbook_list',
                      desc: __t('pobiera-katalog-wielokrokowych-potokow-narzedzi-xp0hje'),
                    },
                    {
                      name: 'agent_playbook_compose',
                      desc: __t('tworzy-nowy-wspoldzielony-potok-narzedziowo-3n9tso'),
                    },
                  ].map((tool) => (
                    <div
                      key={tool.name}
                      className="p-2.5 rounded border border-line bg-raised/70"
                    >
                      <code className="font-mono text-xs font-semibold text-accent block">
                        {tool.name}
                      </code>
                      <span className="text-xs text-muted-ink">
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
            <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold">
                    {__t('wspoldzielona-tablica-faktow-i-hipotez-d4dyf2')}</h3>
                  <p className="text-xs text-muted-ink">
                    {__t('kazdy-wpis-rozroznia-hipoteze-od-pvqkwe')}<code className="font-mono">blackboard/*</code>).
                  </p>
                </div>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-muted-ink absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={bbSearch}
                    onChange={(e) => setBbSearch(e.target.value)}
                    placeholder={__t('szukaj-po-kluczu-tytule-przestrzeni-9desfi')}
                    aria-label={__t('szukaj-na-tablicy-blackboard-cz0clt')}
                    className="w-full pl-8 pr-3 py-1.5 rounded-md border border-line bg-surface text-xs"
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
                          ? 'bg-accent text-on-accent'
                          : 'bg-raised text-ink'
                      }`}
                    >
                      {st === 'all'
                        ? __t('wszystkie-h9h1as')
                        : st === 'verified'
                          ? __t('potwierdzone-ras2bv')
                          : st === 'in_progress'
                            ? __t('w-toku-9dycib')
                            : st === 'hypothesis'
                              ? __t('hipotezy-tdiy79')
                              : __t('zablokowane-fnzqhk')}
                    </button>
                  ),
                )}
              </div>

              {filteredBlackboardSlots.length === 0 ? (
                <div className="p-6 rounded-md border border-dashed border-line text-center text-xs text-muted-ink">
                  {__t('brak-wpisow-na-tablicy-blackboard-prjapo')}</div>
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
                            ? 'border-accent bg-accent/5'
                            : 'border-line bg-raised/60 hover:border-line'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <code className="font-mono text-xs font-semibold text-accent">
                              {slot.key}
                            </code>
                            <span className="px-1.5 py-0.5 rounded text-micro font-mono bg-raised/70 text-ink">
                              v{slot.version}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-medium border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="text-xs font-semibold mt-1">{slot.title}</p>
                        <p className="text-xs text-ink mt-1 line-clamp-2">
                          {slot.summary}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-2 border-t border-line/70 text-xs text-muted-ink">
                          <span>
                            {__t('wlasciciel-nnruit')}{' '}<strong className="font-medium">{slot.ownerRole}</strong> (
                            <code className="font-mono">{slot.ownerAgentId}</code>)
                          </span>
                          <span className="font-mono tabular-nums">
                            {__t('pewnosc-qht3s8')}{' '}{slot.confidencePct}{__t('dowody-2yqkfo')}{' '}{slot.evidenceRefs.length} •{' '}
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
                <div className="bg-surface border border-line rounded-lg p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-ink">
                      {__t('szczegoly-i-dowody-ustalenia-xa1ilo')}</span>
                    <code className="text-xs font-mono text-accent">
                      {selectedSlot.key} (v{selectedSlot.version})
                    </code>
                  </div>
                  <h4 className="text-sm font-bold">{selectedSlot.title}</h4>
                  <p className="text-xs text-ink leading-relaxed">
                    {selectedSlot.summary}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-line">
                    <div>
                      <span className="text-xs text-muted-ink block">{__t('przestrzen-nazw-4nl2ew')}</span>
                      <code className="font-mono">{selectedSlot.namespace}</code>
                    </div>
                    <div>
                      <span className="text-xs text-muted-ink block">{__t('poziom-pewnosci-8v6v0v')}</span>
                      <span className="font-mono font-semibold">{selectedSlot.confidencePct}%</span>
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-ink block mb-1">
                      {__t('referencje-dowodowe-pliki-slady-kontrakty-3835nk')}</span>
                    {selectedSlot.evidenceRefs.length === 0 ? (
                      <span className="text-xs text-warn">
                        {__t('brak-podpietych-dowodow-oznaczono-jawnie-qm7ue4')}</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedSlot.evidenceRefs.map((ref) => (
                          <code
                            key={ref}
                            className="px-2 py-0.5 rounded bg-raised font-mono text-xs"
                          >
                            {ref}
                          </code>
                        ))}
                      </div>
                    )}
                  </div>
                  {Object.keys(selectedSlot.structuredPayload).length > 0 && (
                    <div>
                      <span className="text-xs text-muted-ink block mb-1">
                        {__t('strukturalny-payload-json-2kvv1h')}</span>
                      <pre tabIndex={0} className="p-2.5 rounded bg-raised text-ink font-mono text-xs overflow-x-auto max-h-40">
                        {JSON.stringify(selectedSlot.structuredPayload, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              <form
                onSubmit={(e) => void handleUpsertBlackboard(e)}
                className="bg-surface border border-line rounded-lg p-5 space-y-3"
              >
                <h4 className="text-sm font-bold flex items-center gap-2">
                  <Plus className="w-4 h-4 text-accent" />
                  <span>{__t('opublikuj-lub-zaktualizuj-fakt-na-s88guh')}</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">{__t('klucz-slotu-key-5yufeh')}</span>
                    <input aria-label={__t('szukaj-na-tablicy-blackboard-cz0clt')}
                      type="text"
                      required
                      value={bbKey}
                      onChange={(e) => setBbKey(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">{__t('status-weryfikacji-a8pqgr')}</span>
                    <select
                      value={bbStatus}
                      onChange={(e) => setBbStatus(e.target.value as BlackboardSlotStatus)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                    >
                      <option value="verified">{__t('potwierdzony-fakt-verified-dai4qm')}</option>
                      <option value="in_progress">{__t('w-trakcie-weryfikacji-in-progress-ciwup1')}</option>
                      <option value="hypothesis">{__t('hipoteza-robocza-hypothesis-l1rcf2')}</option>
                      <option value="blocked">{__t('zablokowane-blocked-tfyl0z')}</option>
                    </select>
                  </label>
                </div>

                <label className="block text-xs space-y-1">
                  <span className="font-medium">{__t('tytul-ustalenia-kontraktu-r5r17p')}</span>
                  <input
                    type="text"
                    required
                    value={bbTitle}
                    onChange={(e) => setBbTitle(e.target.value)}
                    placeholder={__t('np-kontrakt-sesji-mcp-streamable-bc5l4i')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                  />
                </label>

                <label className="block text-xs space-y-1">
                  <span className="font-medium">{__t('synteza-i-tresc-ustalenia-dla-wpqkgh')}</span>
                  <textarea
                    rows={2}
                    required
                    value={bbSummary}
                    onChange={(e) => setBbSummary(e.target.value)}
                    placeholder={__t('opisz-dokladnie-ustalenie-parametry-kontraktu-ldz8q5')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">{__t('id-agenta-td8v5s')}</span>
                    <input
                      type="text"
                      value={bbOwnerId}
                      onChange={(e) => setBbOwnerId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">{__t('rola-agenta-kiwpy7')}</span>
                    <input
                      type="text"
                      value={bbOwnerRole}
                      onChange={(e) => setBbOwnerRole(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="font-medium">{__t('pewnosc-hv8cm4')}</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={bbConfidence}
                      onChange={(e) => setBbConfidence(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                    />
                  </label>
                </div>

                <label className="block text-xs space-y-1">
                  <span className="font-medium">{__t('dowody-sciezki-plikow-id-sladow-eqeky8')}</span>
                  <input
                    type="text"
                    value={bbEvidenceRefs}
                    onChange={(e) => setBbEvidenceRefs(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                  />
                </label>

                <button
                  type="submit"
                  disabled={bbSubmitting}
                  className="w-full py-2 rounded-md bg-accent hover:bg-accent disabled:grayscale disabled:cursor-not-allowed text-on-accent text-xs font-semibold cursor-pointer"
                >
                  {bbSubmitting
                    ? __t('zapisywanie-na-tablicy-blackboard-jgx5tz')
                    : __t('zapisz-fakt-na-blackboardzie-i-nrljww')}
                </button>
              </form>
            </div>
          </div>

          {/* Distributed Semantic Intent Locks Section */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Lock className="w-4 h-4 text-warn" />
                  <span>
                    {__t('rozproszone-blokady-semantyczne-distributed-sema-uzz7br')}</span>
                </h3>
                <p className="text-xs text-muted-ink">
                  {__t('chronia-funkcje-kontrakty-api-schematy-8zbpks')}</p>
              </div>

              {activeSemanticLocks.length === 0 ? (
                <div className="p-6 rounded-md border border-dashed border-line text-center text-xs text-muted-ink">
                  {__t('brak-aktywnych-blokad-semantycznych-wszystkie-sz0j2c')}</div>
              ) : (
                <div className="space-y-2.5">
                  {activeSemanticLocks.map((lock) => (
                    <div
                      key={lock.id}
                      className="p-3.5 rounded-md border border-line bg-raised/70 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <code className="font-mono text-xs font-bold text-warn">
                            {lock.resourceKey}
                          </code>
                          <span className="px-2 py-0.5 rounded text-micro font-mono uppercase bg-raised">
                            {lock.resourceKind}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleReleaseLock(lock.resourceKey, lock.holderAgentId)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-line hover:bg-danger/10 hover:border-danger/40 hover:text-danger text-xs font-medium cursor-pointer"
                        >
                          <Unlock className="w-3 h-3" />
                          <span>{__t('zwolnij-blokade-93x75q')}</span>
                        </button>
                      </div>

                      <p className="text-xs text-ink">
                        {lock.intentDescription}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink pt-1 border-t border-line/70">
                        <span>
                          {__t('wlasciciel-blokady-xadzn1')}{' '}
                          <strong className="text-ink">
                            {lock.holderRole}
                          </strong>{' '}
                          (<code className="font-mono">{lock.holderAgentId}</code>)
                        </span>
                        <span className="font-mono">{__t('wygasa-gq04vl')}{' '}{formatTimestamp(lock.expiresAt)}</span>
                      </div>

                      {lock.waitingAgentIds.length > 0 && (
                        <div className="px-2.5 py-1.5 rounded bg-warn/10 border border-warn/30 text-xs text-ink flex items-center justify-between">
                          <span>
                            {__t('kolejka-oczekujacych-agentow-automatyczny-awans-xmnd56')}</span>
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
              className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-3"
            >
              <h4 className="text-sm font-bold flex items-center gap-2">
                <Lock className="w-4 h-4 text-warn" />
                <span>{__t('zarezerwuj-zasob-semantyczny-acquire-lock-bogxu0')}</span>
              </h4>
              <p className="text-xs text-muted-ink">
                {__t('jesli-zasob-jest-juz-trzymany-w1s432')}<code className="font-mono">waitingAgentIds</code>).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs space-y-1">
                  <span className="font-medium">{__t('klucz-zasobu-semantycznego-oa2gur')}</span>
                  <input
                    type="text"
                    required
                    value={lockKey}
                    onChange={(e) => setLockKey(e.target.value)}
                    placeholder={__t('r130.example', { example: 'symbol:buildMcpServerInstance' })}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-medium">{__t('kategoria-zasobu-k9ehku')}</span>
                  <select
                    value={lockKind}
                    onChange={(e) => setLockKind(e.target.value as SemanticResourceKind)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                  >
                    <option value="code_symbol">{__t('symbol-funkcja-code-symbol-xve72b')}</option>
                    <option value="api_contract">{__t('kontrakt-api-api-contract-4cv0mr')}</option>
                    <option value="db_schema">{__t('schemat-sqlite-db-schema-m4ofil')}</option>
                    <option value="shared_skill">{__t('skill-wspoldzielony-shared-skill-p4yhgl')}</option>
                    <option value="deployment_slot">{__t('slot-wdrozenia-deployment-slot-ukatov')}</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs space-y-1">
                  <span className="font-medium">{__t('id-agenta-td8v5s')}</span>
                  <input
                    type="text"
                    required
                    value={lockAgentId}
                    onChange={(e) => setLockAgentId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-medium">{__t('rola-agenta-kiwpy7')}</span>
                  <input
                    type="text"
                    value={lockRole}
                    onChange={(e) => setLockRole(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-medium">{__t('czas-ttl-min-gbtcp7')}</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={lockTtlMinutes}
                    onChange={(e) => setLockTtlMinutes(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                  />
                </label>
              </div>

              <label className="block text-xs space-y-1">
                <span className="font-medium">{__t('cel-operacji-intent-description-fym15j')}</span>
                <textarea
                  rows={2}
                  required
                  value={lockIntent}
                  onChange={(e) => setLockIntent(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                />
              </label>

              <button
                type="submit"
                disabled={lockSubmitting}
                className="w-full py-2 rounded-md bg-warn hover:bg-warn disabled:grayscale disabled:cursor-not-allowed text-on-accent text-xs font-semibold cursor-pointer"
              >
                {lockSubmitting
                  ? __t('rezerwowanie-zasobu-v9zle9')
                  : __t('zaloz-blokade-semantyczna-lub-dolacz-ftqt0u')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: MULTI-AGENT CONSENSUS & QUORUM VOTING (RFC) */}
      {activeTab === 'consensus' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold">{__t('propozycje-konsensusu-wieloagentowego-rfc-onw48s')}</h3>
                <p className="text-xs text-muted-ink">
                  {__t('wazone-glosowanie-agentow-nad-decyzjami-g5qczc')}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewProposalForm((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{__t('nowe-rfc-na49v7')}</span>
              </button>
            </div>

            {showNewProposalForm && (
              <form
                onSubmit={(e) => void handleCreateProposal(e)}
                className="p-3.5 rounded-md border border-accent/30 bg-accent/5 space-y-2.5 text-xs"
              >
                <h4 className="font-bold text-accent">
                  {__t('otworz-nowa-propozycje-rfc-dla-4cltwv')}</h4>
                <input
                  type="text"
                  required
                  value={newRfcTitle}
                  onChange={(e) => setNewRfcTitle(e.target.value)}
                  placeholder={__t('tytul-rfc-np-wybor-formatu-2t79qg')}
                  className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newRfcCategory}
                    onChange={(e) => setNewRfcCategory(e.target.value as ConsensusCategory)}
                    className="px-2.5 py-1.5 rounded border border-line bg-surface"
                  >
                    <option value="architecture_contract">{__t('kontrakt-architektoniczny-rjvy04')}</option>
                    <option value="schema_migration">{__t('migracja-schematu-ncpx8x')}</option>
                    <option value="tool_bundle_change">{__t('zmiana-pakietu-narzedzi-o1c1xr')}</option>
                    <option value="conflict_resolution">{__t('rozstrzygniecie-konfliktu-ahx8z1')}</option>
                  </select>
                  <input
                    type="text"
                    value={newRfcAuthorId}
                    onChange={(e) => setNewRfcAuthorId(e.target.value)}
                    placeholder={__t('id-agenta-autora-o0tfey')}
                    className="px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                  />
                </div>
                <textarea
                  rows={2}
                  required
                  value={newRfcProblem}
                  onChange={(e) => setNewRfcProblem(e.target.value)}
                  placeholder={__t('opis-problemu-technicznego-wymagajacego-decyzji-8ve8jr')}
                  className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                />
                <div className="space-y-1.5">
                  <input
                    type="text"
                    required
                    value={newRfcOption1Label}
                    onChange={(e) => setNewRfcOption1Label(e.target.value)}
                    placeholder={__t('opcja-a-nazwa-rozwiazania-03m59h')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                  <input
                    type="text"
                    value={newRfcOption1Summary}
                    onChange={(e) => setNewRfcOption1Summary(e.target.value)}
                    placeholder={__t('opcja-a-podsumowanie-techniczne-gn3yfb')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                </div>
                <div className="space-y-1.5">
                  <input
                    type="text"
                    required
                    value={newRfcOption2Label}
                    onChange={(e) => setNewRfcOption2Label(e.target.value)}
                    placeholder={__t('opcja-b-nazwa-rozwiazania-75r36w')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                  <input
                    type="text"
                    value={newRfcOption2Summary}
                    onChange={(e) => setNewRfcOption2Summary(e.target.value)}
                    placeholder={__t('opcja-b-podsumowanie-techniczne-av18uq')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                </div>
                <button
                  type="submit"
                  disabled={rfcSubmitting}
                  className="w-full py-1.5 rounded bg-accent hover:bg-accent text-on-accent font-semibold cursor-pointer"
                >
                  {rfcSubmitting ? __t('publikowanie-rfc-87r9q0') : __t('opublikuj-propozycje-rfc-tixtas')}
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
                        ? 'border-accent bg-accent/5'
                        : 'border-line bg-raised/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded text-micro font-mono uppercase bg-raised">
                        {prop.category}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-medium border ${
                          prop.status === 'quorum_reached'
                            ? 'bg-ok/10 text-ok border-ok/30'
                            : prop.status === 'open'
                              ? 'bg-warn/10 text-warn border-warn/30'
                              : 'bg-danger/10 text-danger border-danger/30'
                        }`}
                      >
                        {prop.status === 'quorum_reached'
                          ? __t('kworum-osiagniete-r263n4')
                          : prop.status === 'open'
                            ? __t('otwarte-glosowanie-0c8569')
                            : prop.status === 'escalated_to_operator'
                              ? __t('eskalacja-do-operatora-ur6go8')
                              : __t('odrzucone-pe8wtu')}
                      </span>
                    </div>
                    <h4 className="text-xs font-bold mt-1.5">{prop.title}</h4>
                    <p className="text-xs text-muted-ink mt-1">
                      {__t('glosy-ig04dp')}{' '}{prop.votes.length} {__t('wymagane-jxup7x')}{' '}{prop.requiredVotersCount} {__t('r130.supportPrefix')}{' '}
                      {prop.approvalRatioPct}{__t('prog-utwtcg')}{' '}{prop.quorumThresholdPct}%)
                    </p>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-6">
            {selectedProposal && (
              <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-mono text-muted-ink">
                      ID: {selectedProposal.id} {__t('autor-a3gyv4')}{' '}{selectedProposal.proposerAgentId}
                    </span>
                    <h3 className="text-base font-bold mt-0.5">{selectedProposal.title}</h3>
                  </div>
                </div>

                <p className="text-xs text-ink bg-raised p-3 rounded border border-line">
                  {selectedProposal.problemStatement}
                </p>

                {selectedProposal.resolvedSynthesis && (
                  <div className="p-3.5 rounded-md bg-ok/10 border border-ok/30 text-xs text-ink flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-ok shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">{__t('werdykt-i-synteza-konsensusu-8sttnu')}</span>
                      <span>{selectedProposal.resolvedSynthesis}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-ink">
                    {__t('porownanie-wariantow-decyzji-7yr5at')}</h4>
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
                            ? 'border-ok bg-ok/5'
                            : 'border-line bg-raised/50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <code className="font-mono text-xs font-bold text-accent">
                              [{opt.id}]
                            </code>
                            <span className="text-xs font-bold">{opt.label}</span>
                            {isWinner && (
                              <span className="px-2 py-0.5 rounded text-micro font-bold bg-ok text-on-accent">
                                {__t('wybrany-wariant-d98agv')}</span>
                            )}
                          </div>
                          <span className="text-xs font-mono">
                            {__t('waga-glosow-za-oa90uf')}{' '}{totalWeight.toFixed(1)}
                          </span>
                        </div>
                        <p className="text-xs text-ink mt-1">
                          {opt.technicalSummary}
                        </p>
                      </div>
                    )
                  })}
                </div>

                {/* Cast Vote Form */}
                <form
                  onSubmit={(e) => void handleCastVote(e)}
                  className="p-4 rounded-md border border-line bg-raised/60 space-y-3"
                >
                  <h4 className="text-xs font-bold flex items-center gap-1.5">
                    <Vote className="w-4 h-4 text-accent" />
                    <span>{__t('oddaj-wazony-glos-agenta-w-uprb7w')}</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <label className="space-y-1">
                      <span className="font-medium">{__t('id-agenta-td8v5s')}</span>
                      <input
                        type="text"
                        required
                        value={voteAgentId}
                        onChange={(e) => setVoteAgentId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium">{__t('rola-agenta-kiwpy7')}</span>
                      <input
                        type="text"
                        value={voteAgentRole}
                        onChange={(e) => setVoteAgentRole(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium">{__t('waga-glosu-0-5-5-bqfep5')}</span>
                      <input
                        type="number"
                        step="0.1"
                        min={0.5}
                        max={5}
                        value={voteWeight}
                        onChange={(e) => setVoteWeight(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <label className="space-y-1">
                      <span className="font-medium">{__t('wybierz-wariant-rspl2h')}</span>
                      <select
                        value={voteOptionId}
                        onChange={(e) => setVoteOptionId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                      >
                        {selectedProposal.options.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            [{opt.id}] {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium">{__t('decyzja-cujg21')}</span>
                      <select
                        value={voteChoice}
                        onChange={(e) =>
                          setVoteChoice(e.target.value as ConsensusVoteChoice)
                        }
                        className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                      >
                        <option value="approve">{__t('popieram-wariant-approve-9048q0')}</option>
                        <option value="reject">{__t('zglaszam-sprzeciw-weto-reject-k1sit7')}</option>
                        <option value="abstain_with_caveat">
                          {__t('wstrzymuje-sie-z-zastrzezeniem-abstain-m8hvv6')}</option>
                      </select>
                    </label>
                  </div>

                  <label className="block text-xs space-y-1">
                    <span className="font-medium">{__t('uzasadnienie-techniczne-glosu-66bz6e')}</span>
                    <input
                      type="text"
                      required
                      value={voteRationale}
                      onChange={(e) => setVoteRationale(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={voteSubmitting}
                    className="px-4 py-2 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-semibold cursor-pointer"
                  >
                    {voteSubmitting ? __t('zapisywanie-glosu-xweyc3') : __t('zarejestruj-glos-i-przelicz-kworum-8j1fu6')}
                  </button>
                </form>

                {/* Existing Votes Audit Trail */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-ink">
                    {__t('rejestr-oddanych-glosow-kx6g0f')}{selectedProposal.votes.length})
                  </h4>
                  {selectedProposal.votes.map((v) => (
                    <div
                      key={`${v.agentId}-${v.votedAt}`}
                      className="p-2.5 rounded border border-line text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div>
                        <span className="font-semibold">{v.agentId}</span> •{' '}
                        <span className="text-muted-ink">{v.agentRole}</span>
                        <p className="text-ink mt-0.5">{v.rationale}</p>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-2 font-mono text-xs">
                        <span className="px-2 py-0.5 rounded bg-raised">
                          {__t('opcja-h9d610')}{' '}{v.selectedOptionId}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            v.choice === 'approve'
                              ? 'bg-ok/10 text-ok'
                              : v.choice === 'reject'
                                ? 'bg-danger/10 text-danger'
                                : 'bg-raised'
                          }`}
                        >
                          {v.choice} {__t('waga-pbjwqv')}{' '}{v.weight})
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
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-accent" />
                  <span>
                    {__t('inteligentny-dobor-pakietu-narzedzi-skilli-yuscb0')}</span>
                </h3>
                <p className="text-xs text-muted-ink">
                  {__t('wpisz-cel-zadania-dla-agenta-j15fhk')}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAssembleForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-line hover:bg-raised text-xs font-medium cursor-pointer shrink-0"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>{__t('zloz-nowy-pakiet-roli-v5ml3z')}</span>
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
                placeholder={__t('opisz-cel-zadania-np-wdroz-gtofc7')}
                className="flex-1 px-3 py-2 rounded-md border border-line bg-surface text-xs"
              />
              <button
                type="submit"
                disabled={matchingTask}
                className="px-4 py-2 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-semibold cursor-pointer shrink-0"
              >
                {matchingTask ? __t('analizowanie-zadania-wiq0gh') : __t('dobierz-pakiet-narzedzi-i-skilli-6wh4w0')}
              </button>
            </form>

            {matchResult && (
              <div className="p-4 rounded-md bg-accent/5 border border-accent/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-mono uppercase text-accent font-semibold">
                      {__t('rekomendowany-pakiet-roli-dopasowanie-x7hbcm')}{' '}{matchResult.matchScorePct}%)
                    </span>
                    <h4 className="text-sm font-bold">
                      {matchResult.recommendedBundle.name} —{' '}
                      <span className="font-normal text-ink">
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{__t('uruchom-w-poligonie-dojo-z-7tzq49')}</span>
                  </button>
                </div>

                <p className="text-xs text-ink">
                  {matchResult.rationale}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-2 border-t border-accent/20">
                  <div>
                    <span className="text-xs text-muted-ink block mb-1">
                      {__t('dodatkowe-rekomendowane-narzedzia-mcp-uzma3w')}</span>
                    <div className="flex flex-wrap gap-1">
                      {matchResult.suggestedAdditionalTools.map((t) => (
                        <code
                          key={t}
                          className="px-2 py-0.5 rounded bg-surface border border-line font-mono text-xs"
                        >
                          {t}
                        </code>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-ink block mb-1">
                      {__t('pasujace-skille-z-biblioteki-gtw51t')}</span>
                    <div className="flex flex-wrap gap-1">
                      {matchResult.suggestedSkillSlugs.map((sk) => (
                        <code
                          key={sk}
                          className="px-2 py-0.5 rounded bg-ok/10 text-ink font-mono text-xs"
                        >
                          {sk}
                        </code>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-ink block mb-1">
                      {__t('sugerowane-klucze-blackboard-4a8cxi')}</span>
                    <div className="flex flex-wrap gap-1">
                      {matchResult.suggestedBlackboardKeys.map((k) => (
                        <code
                          key={k}
                          className="px-2 py-0.5 rounded bg-warn/10 text-ink font-mono text-xs"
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
                className="p-4 rounded-md border border-line bg-raised space-y-3 text-xs"
              >
                <h4 className="font-bold text-sm">
                  {__t('zloz-nowy-wspoldzielony-pakiet-roli-wc5vd6')}</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('nazwa-pakietu-nfhg5j')}</span>
                    <input
                      type="text"
                      required
                      value={bundleName}
                      onChange={(e) => setBundleName(e.target.value)}
                      placeholder={__t('np-audytor-kontraktow-api-7nes6j')}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('rola-agenta-kiwpy7')}</span>
                    <input
                      type="text"
                      required
                      value={bundleRole}
                      onChange={(e) => setBundleRole(e.target.value)}
                      placeholder={__t('np-api-contract-schema-specialist-jkxfs9')}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('prefiks-pamieci-5ya0cl')}</span>
                    <input
                      type="text"
                      value={bundleNamespace}
                      onChange={(e) => setBundleNamespace(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">{__t('opis-przeznaczenia-pakietu-j8jbe1')}</span>
                  <input
                    type="text"
                    required
                    value={bundleDesc}
                    onChange={(e) => setBundleDesc(e.target.value)}
                    placeholder={__t('opisz-jakie-zadania-rozwiazuje-ten-mpgj81')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('grupy-narzedzi-mcp-po-przecinku-nclg42')}</span>
                    <input
                      type="text"
                      value={bundleToolGroups}
                      onChange={(e) => setBundleToolGroups(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('przypiete-narzedzia-po-przecinku-kqtlg8')}</span>
                    <input
                      type="text"
                      value={bundlePinnedTools}
                      onChange={(e) => setBundlePinnedTools(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('skille-slugi-po-przecinku-4bc44o')}</span>
                    <input
                      type="text"
                      value={bundleSkills}
                      onChange={(e) => setBundleSkills(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={bundleSubmitting}
                  className="px-4 py-2 rounded-md bg-accent hover:bg-accent text-on-accent font-semibold cursor-pointer"
                >
                  {bundleSubmitting ? __t('tworzenie-pakietu-07u70x') : __t('zapisz-pakiet-w-katalogu-rol-4zautw')}
                </button>
              </form>
            )}
          </div>

          {/* Capability Bundles Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {data.capabilityBundles.map((bundle) => (
              <div
                key={bundle.slug}
                className="bg-surface border border-line rounded-lg p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <code className="text-xs font-mono text-accent font-semibold">
                          {bundle.slug}
                        </code>
                        <span className="px-2 py-0.5 rounded text-micro font-mono bg-raised">
                          {__t('profil-vhajkv')}{' '}{bundle.recommendedMcpProfile}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold mt-1">{bundle.name}</h4>
                      <span className="text-xs text-muted-ink">
                        {bundle.targetRole}
                      </span>
                    </div>
                    <span className="px-2.5 py-1 rounded text-xs font-mono bg-ok/10 text-ink border border-ok/20 shrink-0">
                      ~{bundle.estimatedSchemaTokens} tok.
                    </span>
                  </div>

                  <p className="text-xs text-ink leading-relaxed">
                    {bundle.description}
                  </p>

                  <div className="space-y-2 text-xs">
                    <div>
                      <span className="text-xs text-muted-ink block mb-1">
                        {__t('grupy-narzedzi-mcp-04utop')}{bundle.toolGroups.length}):
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {bundle.toolGroups.map((g) => (
                          <span
                            key={g}
                            className="px-2 py-0.5 rounded bg-raised font-mono text-xs"
                          >
                            {g}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="text-xs text-muted-ink block mb-1">
                        {__t('przypiete-narzedzia-priorytetowe-xlfkny')}</span>
                      <div className="flex flex-wrap gap-1">
                        {bundle.pinnedTools.map((pt) => (
                          <code
                            key={pt}
                            className="px-2 py-0.5 rounded bg-accent/10 text-ink font-mono text-xs"
                          >
                            {pt}
                          </code>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="text-xs text-muted-ink block mb-1">
                        {__t('zintegrowane-skille-i-przestrzen-pamieci-vdnfty')}</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <code className="px-2 py-0.5 rounded bg-warn/10 text-ink font-mono text-xs">
                          ns: {bundle.memoryNamespacePrefix}
                        </code>
                        {bundle.skillSlugs.map((sk) => (
                          <code
                            key={sk}
                            className="px-2 py-0.5 rounded bg-ok/10 text-ink font-mono text-xs"
                          >
                            skill:{sk}
                          </code>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-line space-y-1">
                    <span className="text-xs font-semibold text-muted-ink flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-ok" />
                      <span>{__t('lista-kontrolna-gotowosci-roli-0tk2cg')}</span>
                    </span>
                    <ul className="text-xs text-ink list-disc list-inside space-y-0.5">
                      {bundle.readinessChecklist.map((rule, i) => (
                        <li key={i}>{rule}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="pt-3 border-t border-line flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        `bundle-${bundle.slug}`,
                        JSON.stringify(bundle, null, 2),
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-line hover:bg-raised text-xs font-medium cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>
                      {copiedKey === `bundle-${bundle.slug}`
                        ? __t('skopiowano-json-mhzl7b')
                        : __t('kopiuj-manifest-roli-ievm0k')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleLaunchDojoWithBundle(bundle)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{__t('uruchom-agenta-z-tym-pakietem-xvqj96')}</span>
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
            <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Network className="w-4 h-4 text-accent" />
                    <span>
                      {__t('rejestr-zywej-obecnosci-agentow-we-6iarkd')}</span>
                  </h3>
                  <p className="text-xs text-muted-ink">
                    {__t('agenty-zglaszaja-swoje-zamontowane-grupy-8ov4i6')}<code className="font-mono">agent_presence_heartbeat</code>).
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {data.agentPresence.map((node) => (
                  <div
                    key={node.agentId}
                    className="p-3.5 rounded-md border border-line bg-raised/70 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <code className="font-mono text-xs font-bold text-accent">
                            {node.agentId}
                          </code>
                          <span className="text-xs font-bold">{node.agentName}</span>
                        </div>
                        <span className="text-xs text-muted-ink">
                          {node.role} {__t('pakiet-rjnrw5')}{' '}<code className="font-mono">{node.activeBundleSlug}</code>
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-mono font-semibold ${
                            node.status === 'idle'
                              ? 'bg-ok/10 text-ok border border-ok/30'
                              : node.status === 'busy'
                                ? 'bg-warn/10 text-warn border border-warn/30'
                                : 'bg-accent/10 text-accent border border-accent/30'
                          }`}
                        >
                          {node.status.toUpperCase()}
                        </span>
                        <span className="px-2 py-0.5 rounded text-xs font-mono bg-raised/70">
                          {__t('kontekst-98p8qc')}{' '}{node.contextWindowUtilizationPct}%
                        </span>
                      </div>
                    </div>

                    {node.currentTaskSummary && (
                      <p className="text-xs text-ink">
                        {__t('aktualne-zadanie-2llgca')}{' '}{node.currentTaskSummary}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink pt-1 border-t border-line/70">
                      <div className="flex flex-wrap gap-1">
                        {node.mountedToolGroups.map((g) => (
                          <span
                            key={g}
                            className="px-1.5 py-0.5 rounded bg-raised/70 font-mono text-micro"
                          >
                            {g}
                          </span>
                        ))}
                        {node.mountedSkillSlugs.map((sk) => (
                          <span
                            key={sk}
                            className="px-1.5 py-0.5 rounded bg-ok/10 text-ink font-mono text-micro"
                          >
                            skill:{sk}
                          </span>
                        ))}
                      </div>
                      <span>{__t('heartbeat-v824fr')}{' '}{formatRelativeSeconds(node.lastHeartbeatAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Presence Heartbeat Form */}
            <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Plus className="w-4 h-4 text-accent" />
                <span>{__t('zarejestruj-odswiez-obecnosc-agenta-heartbeat-w3hn2z')}</span>
              </h3>
              <form onSubmit={(e) => void handleRegisterPresence(e)} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('id-agenta-td8v5s')}</span>
                    <input
                      type="text"
                      required
                      value={presAgentId}
                      onChange={(e) => setPresAgentId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('nazwa-agenta-hbwgmi')}</span>
                    <input
                      type="text"
                      required
                      value={presAgentName}
                      onChange={(e) => setPresAgentName(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('rola-agenta-kiwpy7')}</span>
                    <input
                      type="text"
                      required
                      value={presRole}
                      onChange={(e) => setPresRole(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('status-03pd73')}</span>
                    <select
                      value={presStatus}
                      onChange={(e) => setPresStatus(e.target.value as AgentPresenceStatus)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    >
                      <option value="idle">{__t('idle-gotowy-gujrnj')}</option>
                      <option value="busy">{__t('busy-w-trakcie-zadania-6ian3x')}</option>
                      <option value="awaiting_handoff">{__t('r130.awaitingHandoff')}</option>
                      <option value="offline">{__t('r130.offline')}</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('zuzycie-okna-chgi03')}</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={presContextPct}
                      onChange={(e) => setPresContextPct(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('zamontowane-grupy-narzedzi-lyzlqi')}</span>
                    <input
                      type="text"
                      value={presToolGroups}
                      onChange={(e) => setPresToolGroups(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('zamontowane-skille-mc6e0u')}</span>
                    <input
                      type="text"
                      value={presSkillSlugs}
                      onChange={(e) => setPresSkillSlugs(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">{__t('opis-biezacego-zadania-p229nh')}</span>
                  <input
                    type="text"
                    value={presTaskSummary}
                    onChange={(e) => setPresTaskSummary(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                </label>

                <button
                  type="submit"
                  disabled={presSubmitting}
                  className="w-full px-4 py-2 rounded-md bg-accent hover:bg-accent text-on-accent font-semibold cursor-pointer"
                >
                  {presSubmitting ? __t('r130.registering') : __t('wyslij-heartbeat-obecnosci-agenta-7q3rrq')}
                </button>
              </form>
            </div>
          </div>

          {/* Capability-Scored Task Auction Engine */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Scale className="w-4 h-4 text-accent" />
                <span>
                  {__t('aukcyjny-przydzial-zadan-wg-kompetencji-ihdzdj')}</span>
              </h3>
              <p className="text-xs text-muted-ink">
                {__t('silnik-aukcyjny-ocenia-kazdego-zarejestrowanego-wd112p')}</p>
            </div>

            <form
              onSubmit={(e) => void handleRunTaskAuction(e)}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end"
            >
              <label className="md:col-span-3 space-y-1">
                <span className="font-medium">{__t('tytul-zadania-2fowe3')}</span>
                <input
                  type="text"
                  required
                  value={auctionTitle}
                  onChange={(e) => setAuctionTitle(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                />
              </label>
              <label className="md:col-span-4 space-y-1">
                <span className="font-medium">{__t('cel-zadania-ic3amt')}</span>
                <input
                  type="text"
                  required
                  value={auctionObjective}
                  onChange={(e) => setAuctionObjective(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                />
              </label>
              <label className="md:col-span-2 space-y-1">
                <span className="font-medium">{__t('wymagane-grupy-narzedzi-1ko8ua')}</span>
                <input
                  type="text"
                  value={auctionToolGroups}
                  onChange={(e) => setAuctionToolGroups(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                />
              </label>
              <label className="md:col-span-2 space-y-1">
                <span className="font-medium">{__t('wymagane-skille-7xq2vq')}</span>
                <input
                  type="text"
                  value={auctionSkills}
                  onChange={(e) => setAuctionSkills(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                />
              </label>
              <div className="md:col-span-1">
                <button
                  type="submit"
                  disabled={auctionRunning}
                  className="w-full px-3 py-1.5 rounded-md bg-accent hover:bg-accent text-on-accent font-semibold cursor-pointer"
                >
                  {auctionRunning ? '…' : __t('aukcja-r00h6w')}
                </button>
              </div>
            </form>

            {auctionResult && (
              <div className="p-4 rounded-md bg-ok/5 border border-ok/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-mono uppercase text-ok font-semibold">
                      {__t('zwyciezca-aukcji-zadania-grimyh')}{auctionResult.winningScorePct}{__t('dopasowania-gqo9qn')}{' '}</span>
                    <h4 className="text-sm font-bold">
                      {auctionResult.winningAgentName} ({auctionResult.winningAgentId})
                    </h4>
                  </div>
                  <code className="px-2.5 py-1 rounded bg-surface border border-line text-xs font-mono">
                    {__t('blackboard-i3x0jm')}{' '}{auctionResult.blackboardDelegationKey}
                  </code>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                  {auctionResult.bids.map((bid, idx) => (
                    <div
                      key={bid.agentId}
                      className={`p-3 rounded border ${
                        idx === 0
                          ? 'border-ok bg-surface'
                          : 'border-line bg-raised/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">
                          #{idx + 1} {bid.agentName}
                        </span>
                        <span className="font-mono font-bold text-accent">
                          {bid.totalFitScorePct}%
                        </span>
                      </div>
                      <p className="text-xs text-muted-ink mt-1">{bid.rationale}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Zero-Loss Context Handoff Capsules with SHA-256 & Automatic Semantic Lock Transfer */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-ok" />
                  <span>
                    {__t('bezstratne-kapsuly-przekazania-kontekstu-i-mo9zsn')}</span>
                </h3>
                <p className="text-xs text-muted-ink">
                  {__t('kazda-kapsula-zawiera-skrot-kryptograficzny-6cides')}</p>
              </div>

              <div className="space-y-3">
                {data.handoffCapsules.map((cap) => (
                  <div
                    key={cap.id}
                    className="p-3.5 rounded-md border border-line bg-raised/70 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-xs font-mono bg-accent/10 text-ink font-semibold">
                          {cap.fromAgentId} → {cap.toAgentId}
                        </span>
                        <span className="text-xs font-bold">{cap.taskTitle}</span>
                      </div>
                      <span className="text-xs font-mono text-muted-ink">
                        SHA-256: {cap.capsuleSha256.slice(0, 14)}…
                      </span>
                    </div>

                    <p className="text-xs text-ink">
                      {cap.executiveSummary}
                    </p>

                    <div className="text-xs space-y-1">
                      <span className="text-xs font-semibold text-muted-ink block">
                        {__t('kolejne-kroki-dla-agenta-przyjmujacego-6htkpc')}{cap.toAgentId}):
                      </span>
                      <ul className="list-disc list-inside text-xs text-ink">
                        {cap.nextStepChecklist.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/80 text-xs text-muted-ink">
                      <div className="flex flex-wrap gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-warn/10 text-ink font-mono">
                          {__t('przeniesione-blokady-tonb2c')}{' '}{cap.transferredSemanticLocks.length}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-ok/10 text-ink font-mono">
                          {__t('pakiet-0y745b')}{' '}{cap.recommendedBundleSlug}
                        </span>
                      </div>
                      <span>{formatTimestamp(cap.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Unlock className="w-4 h-4 text-ok" />
                <span>{__t('utworz-kapsule-handoff-sha-256-j0bqif')}</span>
              </h3>
              <form
                onSubmit={(e) => void handleCreateHandoffCapsule(e)}
                className="space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('od-agenta-id-cqsyle')}</span>
                    <input
                      type="text"
                      required
                      value={handoffFromId}
                      onChange={(e) => setHandoffFromId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('do-agenta-id-29lsz4')}</span>
                    <input
                      type="text"
                      required
                      value={handoffToId}
                      onChange={(e) => setHandoffToId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">{__t('tytul-przekazywanego-zadania-6f4yn0')}</span>
                  <input
                    type="text"
                    required
                    value={handoffTitle}
                    onChange={(e) => setHandoffTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium">{__t('podsumowanie-wykonanej-pracy-i-dowodow-8pf5ix')}</span>
                  <textarea
                    rows={2}
                    required
                    value={handoffSummary}
                    onChange={(e) => setHandoffSummary(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium">{__t('nastepne-kroki-po-przecinku-2cy162')}</span>
                  <input
                    type="text"
                    required
                    value={handoffNextSteps}
                    onChange={(e) => setHandoffNextSteps(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                </label>

                <button
                  type="submit"
                  disabled={handoffSubmitting}
                  className="w-full px-4 py-2 rounded-md bg-ok hover:bg-ok text-on-accent font-semibold cursor-pointer"
                >
                  {handoffSubmitting
                    ? __t('generowanie-kapsuly-sha-256-vkx5rc')
                    : __t('przekaz-kontekst-i-przenies-blokady-4l9ul3')}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: SHARED COMPOSITE TOOL-SKILL PLAYBOOKS */}
      {activeTab === 'playbooks' && (
        <div className="space-y-6">
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-accent" />
                  <span>
                    {__t('wspoldzielone-wielokrokowe-potoki-narzedzi-i-ov5nl6')}</span>
                </h3>
                <p className="text-xs text-muted-ink">
                  {__t('gotowe-wieloetapowe-sekwencje-laczace-wywolania-qd9wib')}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPlaybookForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-line hover:bg-raised text-xs font-medium cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{__t('skomponuj-nowy-playbook-gvq3vd')}</span>
              </button>
            </div>

            {showPlaybookForm && (
              <form
                onSubmit={(e) => void handleComposePlaybook(e)}
                className="p-4 rounded-md border border-line bg-raised space-y-3 text-xs"
              >
                <h4 className="font-bold text-sm">
                  {__t('skomponuj-nowy-wspolny-potok-narzedzi-q3ta2l')}</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('nazwa-playbooka-az1e54')}</span>
                    <input
                      type="text"
                      required
                      value={pbName}
                      onChange={(e) => setPbName(e.target.value)}
                      placeholder={__t('np-potok-weryfikacji-schematow-i-y1fyi6')}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('kategoria-kkhro8')}</span>
                    <select
                      value={pbCategory}
                      onChange={(e) =>
                        setPbCategory(e.target.value as SharedToolSkillPlaybook['category'])
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    >
                      <option value="coordination">coordination</option>
                      <option value="security_audit">security_audit</option>
                      <option value="fullstack_delivery">fullstack_delivery</option>
                      <option value="knowledge_synthesis">knowledge_synthesis</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('docelowa-rola-igcf03')}</span>
                    <input
                      type="text"
                      value={pbRoles}
                      onChange={(e) => setPbRoles(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">{__t('opis-przeplywu-i-korzysci-mgpuax')}</span>
                  <input
                    type="text"
                    required
                    value={pbDesc}
                    onChange={(e) => setPbDesc(e.target.value)}
                    placeholder={__t('opisz-jak-ten-potok-koordynuje-hd95kx')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('wymagane-grupy-narzedzi-mcp-k5ji0i')}</span>
                    <input
                      type="text"
                      value={pbToolGroups}
                      onChange={(e) => setPbToolGroups(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('wymagane-skille-7xq2vq')}</span>
                    <input
                      type="text"
                      value={pbSkills}
                      onChange={(e) => setPbSkills(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('krok-1-tytul-i-narzedzie-ysrp2s')}</span>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={pbStep1Title}
                        onChange={(e) => setPbStep1Title(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded border border-line bg-surface"
                      />
                      <input
                        type="text"
                        required
                        value={pbStep1Tool}
                        onChange={(e) => setPbStep1Tool(e.target.value)}
                        className="w-48 px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                      />
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('krok-2-tytul-i-narzedzie-y5zwt1')}</span>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={pbStep2Title}
                        onChange={(e) => setPbStep2Title(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded border border-line bg-surface"
                      />
                      <input
                        type="text"
                        required
                        value={pbStep2Tool}
                        onChange={(e) => setPbStep2Tool(e.target.value)}
                        className="w-48 px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                      />
                    </div>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={pbSubmitting}
                  className="px-4 py-2 rounded-md bg-accent hover:bg-accent text-on-accent font-semibold cursor-pointer"
                >
                  {pbSubmitting ? __t('zapisywanie-playbooka-ik5bbr') : __t('opublikuj-wspolny-playbook-qq8h0f')}
                </button>
              </form>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6">
            {data.playbooks.map((pb) => (
              <div
                key={pb.slug}
                className="bg-surface border border-line rounded-lg p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <code className="text-xs font-mono text-accent font-semibold">
                        {pb.slug}
                      </code>
                      <span className="px-2 py-0.5 rounded text-micro font-mono uppercase bg-raised">
                        {pb.category === 'fullstack_delivery'
                          ? __t('coordination.playbookCategoryFullstack')
                          : pb.category === 'security_audit'
                            ? __t('coordination.playbookCategorySecurity')
                            : pb.category}
                      </span>
                      <span className="px-2 py-0.5 rounded text-micro font-mono bg-ok/10 text-ink">
                        {__t('oszczednosc-qopjmm')}{pb.estimatedTokensSaved} {__t('tokenow-l705yk')}{' '}</span>
                    </div>
                    <h4 className="text-sm font-bold mt-1">{pb.name}</h4>
                    <p className="text-xs text-ink mt-0.5">
                      {pb.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLaunchDojoWithPlaybook(pb)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{__t('uruchom-potok-w-poligonie-dojo-5r8v28')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {pb.steps.map((step) => (
                    <div
                      key={step.stepOrder}
                      className="p-3 rounded-md border border-line bg-raised/70 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-accent">
                          {__t('krok-d5oxt3')}{step.stepOrder}
                        </span>
                        <code className="px-1.5 py-0.5 rounded bg-raised/70 font-mono text-micro">
                          {step.toolName}
                        </code>
                      </div>
                      <p className="font-semibold">{step.title}</p>
                      <p className="text-xs text-muted-ink">
                        {step.purpose}
                      </p>
                      {step.blackboardOutputKey && (
                        <div className="pt-1 border-t border-line/70 text-micro font-mono text-ok">
                          {__t('out-iaerrz')}{' '}{step.blackboardOutputKey}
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
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <PackagePlus className="w-4 h-4 text-accent" />
                  <span>
                    {__t('mcp-universal-registry-centralny-hub-ygoxwd')}</span>
                </h3>
                <p className="text-xs text-muted-ink mt-0.5">
                  {__t('agenty-przegladaja-zweryfikowane-skille-i-rzlddx')}<code className="font-mono">peer_verified</code> / <code className="font-mono">gold_standard</code>{__t('i-jednym-kliknieciem-pobieraja-0ma9fs')}<code className="font-mono">{__t('pull-t2mpi6')}</code>{__t('wraz-z-calym-drzewem-zaleznosci-srcykq')}{' '}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowUregForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-semibold cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {showUregForm ? __t('ukryj-formularz-ldbb8g') : __t('zarejestruj-zaktualizuj-skill-lub-narzedzie-ihc24z')}
                </span>
              </button>
            </div>

            {/* Search, Category Filter & Target Agent for Browse & Pull */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2 relative">
                <Search className="w-3.5 h-3.5 text-muted-ink absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={uregQuery}
                  onChange={(e) => setUregQuery(e.target.value)}
                  placeholder={__t('szukaj-po-nazwie-slugu-zaleznosciach-86cr92')}
                  className="w-full pl-8 pr-3 py-1.5 rounded-md border border-line bg-surface text-xs"
                />
              </div>
              <select
                value={uregCategoryFilter}
                onChange={(e) =>
                  setUregCategoryFilter(e.target.value as 'all' | UniversalSkillCategory)
                }
                aria-label={__t('filtr-kategorii-w-mcp-universal-6whvr8')}
                className="px-2.5 py-1.5 rounded-md border border-line bg-surface text-xs"
              >
                <option value="all">{__t('wszystkie-kategorie-m0an63')}{(data.universalRegistry ?? []).length})</option>
                <option value="coordination">{__t('koordynacja-wieloagentowa-coordination-aqdkz2')}</option>
                <option value="security_governance">{__t('bezpieczenstwo-i-policy-gate-security-bx8xe5')}</option>
                <option value="code_synthesis">{__t('inzynieria-kodu-i-ast-code-dd5sqw')}</option>
                <option value="memory_rag">{__t('pamiec-wspoldzielona-i-rag-memory-qvjfi3')}</option>
                <option value="evaluation_qa">{__t('weryfikacja-i-testy-e2e-evaluation-u62qeh')}</option>
              </select>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-muted-ink whitespace-nowrap">
                  {__t('pull-do-agenta-juvzzp')}</span>
                {data.agentPresence?.length ? (
                  <select
                    value={pullTargetAgentId}
                    onChange={(e) => setPullTargetAgentId(e.target.value)}
                    aria-label={__t('docelowy-agent-do-operacji-pull-wl3o6t')}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-accent/40 bg-accent/5 text-xs font-mono font-semibold text-ink"
                  >
                    <option value="" disabled>—</option>
                    {(data.agentPresence ?? []).map((ag) => (
                      <option key={ag.agentId} value={ag.agentId}>
                        {ag.agentId} ({ag.mountedSkillSlugs.length} {__t('skilli-77mgq4')}{' '}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    maxLength={80}
                    value={pullTargetAgentId}
                    onChange={(e) => setPullTargetAgentId(e.target.value)}
                    aria-label={__t('docelowy-agent-do-operacji-pull-wl3o6t')}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-accent/40 bg-accent/5 text-xs font-mono font-semibold text-ink"
                  />
                )}
              </div>
            </div>

            {showUregForm && (
              <form
                onSubmit={handleRegisterUniversalSkill}
                className="p-4 rounded-md border border-line bg-raised/70 space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('nazwa-skilla-narzedzia-g6cs17')}</span>
                    <input
                      type="text"
                      required
                      value={uregName}
                      onChange={(e) => setUregName(e.target.value)}
                      placeholder={__t('np-zaawansowana-koordynacja-kontraktow-api-dvpiyx')}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('opcjonalny-slug-v1-v2-crs6zh')}</span>
                    <input
                      type="text"
                      value={uregSlug}
                      onChange={(e) => setUregSlug(e.target.value)}
                      placeholder={__t('r130.example', { example: 'multi-agent-orchestration' })}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('typ-artefaktu-jc7kzb')}</span>
                    <select
                      value={uregArtifactKind}
                      onChange={(e) =>
                        setUregArtifactKind(e.target.value as 'skill' | 'tool_definition')
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    >
                      <option value="skill">{__t('skill-skill-md-dag-b9609a')}</option>
                      <option value="tool_definition">{__t('wersjonowana-definicja-narzedzia-mcp-746v0m')}</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('kategoria-kkhro8')}</span>
                    <select
                      value={uregCat}
                      onChange={(e) => setUregCat(e.target.value as UniversalSkillCategory)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    >
                      <option value="coordination">{__t('koordynacja-wieloagentowa-coordination-aqdkz2')}</option>
                      <option value="security_governance">{__t('bezpieczenstwo-i-policy-gate-security-bx8xe5')}</option>
                      <option value="code_synthesis">{__t('inzynieria-kodu-i-ast-code-dd5sqw')}</option>
                      <option value="memory_rag">{__t('pamiec-wspoldzielona-i-rag-memory-qvjfi3')}</option>
                      <option value="evaluation_qa">{__t('weryfikacja-i-testy-e2e-evaluation-u62qeh')}</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('opis-zastosowania-dla-innych-agentow-h8jtrs')}</span>
                    <input
                      type="text"
                      required
                      value={uregDesc}
                      onChange={(e) => setUregDesc(e.target.value)}
                      placeholder={__t('kiedy-i-dlaczego-agent-powinien-5h88mp')}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('wymagane-inne-skille-zaleznosci-dag-3lm2t1')}</span>
                    <input
                      type="text"
                      value={uregRequiresSkills}
                      onChange={(e) => setUregRequiresSkills(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('wymagane-narzedzia-mcp-requirestools-nq4yv0')}</span>
                    <input
                      type="text"
                      value={uregRequiresTools}
                      onChange={(e) => setUregRequiresTools(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium">{__t('wymagane-grupy-narzedzi-mcp-k5ji0i')}</span>
                    <input
                      type="text"
                      value={uregToolGroups}
                      onChange={(e) => setUregToolGroups(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('przypiete-narzedzia-mcp-8khf33')}</span>
                    <input
                      type="text"
                      value={uregPinnedTools}
                      onChange={(e) => setUregPinnedTools(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">{__t('notatka-wersji-changelog-rhlgfi')}</span>
                    <input
                      type="text"
                      value={uregChangelog}
                      onChange={(e) => setUregChangelog(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium">{__t('instrukcje-procedury-wykonawczej-skill-md-fkyjnf')}</span>
                  <textarea
                    rows={3}
                    required
                    value={uregInstructions}
                    onChange={(e) => setUregInstructions(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                  />
                </label>

                <button
                  type="submit"
                  disabled={uregSubmitting}
                  className="px-4 py-2 rounded-md bg-accent hover:bg-accent text-on-accent font-semibold cursor-pointer"
                >
                  {uregSubmitting
                    ? __t('rejestrowanie-w-mcp-universal-registry-8qs070')
                    : __t('opublikuj-w-universal-registry-i-ekrg8l')}
                </button>
              </form>
            )}

            {/* Active DAG Dependency Resolution Inspector */}
            {depResolution && (
              <div className="p-4 rounded-md border border-accent/30 bg-accent/5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-accent flex items-center gap-2">
                    <Network className="w-4 h-4" />
                    <span>
                      {__t('drzewo-zaleznosci-dag-dla-skilla-89c4z7')}{' '}<code className="font-mono">{depResolution.rootSlug}</code>
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-xs ${
                      depResolution.hasCycle
                        ? 'bg-danger/15 text-danger'
                        : 'bg-ok/15 text-ok'
                    }`}
                  >
                    {depResolution.hasCycle
                      ? __t('wykryto-cykl-0-weba7b', { 0: depResolution.cyclePath.join(' → ') })
                      : __t('graf-acykliczny-dag-ok-8febbf')}
                  </span>
                </div>
                {unavailableSkills.length > 0 && (
                  <p role="alert" className="text-danger">
                    {__t('coordination.unavailableSkills', { skills: unavailableSkills.join(', ') })}
                  </p>
                )}
                {!depResolution.hasCycle && unavailableSkills.length === 0 && (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-muted-ink">
                        {__t('porzadek-topologiczny-instalacji-installorder-xrvnmc')}</span>
                      {depResolution.installOrder.map((stepSlug, idx) => (
                        <span
                          key={stepSlug}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface border border-line font-mono text-xs"
                        >
                          <span className="text-accent font-bold">#{idx + 1}</span>
                          <span>{stepSlug}</span>
                        </span>
                      ))}
                    </div>
                    {depResolution.planId && depResolution.missingInSkillStore.length > 0 && (
                      <button type="button" disabled={resolvingSlug !== null}
                        className="rounded bg-accent px-3 py-1.5 text-on-accent disabled:opacity-50"
                        onClick={() => void handleResolveSkillDeps(depResolution.rootSlug, true)}
                      >
                        {__t('coordination.installMissing', { count: depResolution.missingInSkillStore.length })}
                      </button>
                    )}
                  </>
                )}
                <div className="text-xs text-ink">
                  {__t('polaczone-grupy-narzedzi-mcp-3ex5ly')}{' '}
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
                    className="p-4 rounded-lg border border-line bg-raised/50 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-accent text-on-accent font-mono text-xs font-bold">
                            {__t('coordination.rankLabel', { 0: rankIdx + 1, 1: entry.effectivenessRankScore })}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-raised font-mono text-micro uppercase">
                            {entry.artifactKind === 'tool_definition' ? __t('coordination.artifactToolDef') : 'SKILL'}
                          </span>
                          <code className="text-xs font-mono font-bold text-accent">
                            {entry.slug}
                          </code>
                          <span className="px-2 py-0.5 rounded bg-raised/80 font-mono text-xs">
                            v{entry.semver} ({entry.latestVersionId})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-micro font-semibold uppercase ${
                              entry.verificationStatus === 'gold_standard'
                                ? 'bg-warn/15 text-warn border border-warn/30'
                                : 'bg-ok/15 text-ok border border-ok/30'
                            }`}
                          >
                            {entry.verificationStatus === 'gold_standard'
                              ? __t('gold-standard-kvjp83')
                              : __t('peer-verified-44vk3u')}
                          </span>
                        </div>
                        <span className="text-xs font-mono text-muted-ink">
                          {__t('autor-8waw76')}{' '}{entry.authorAgentId} · SHA-256: {entry.contentSha256.slice(0, 8)}…
                        </span>
                      </div>

                      <h4 className="text-sm font-bold">{entry.name}</h4>
                      <p className="text-xs text-ink">{entry.description}</p>

                      {/* Dependency DAG badges */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                        <span className="font-semibold text-muted-ink">
                          {__t('wymaga-skilli-dag-30ix90')}</span>
                        {entry.requiresSkills.length === 0 ? (
                          <span className="px-2 py-0.5 rounded bg-ok/10 text-ink font-mono">
                            {__t('brak-skill-bazowy-root-l52n5a')}</span>
                        ) : (
                          entry.requiresSkills.map((dep) => (
                            <span
                              key={dep}
                              className="px-2 py-0.5 rounded bg-warn/10 text-ink border border-warn/20 font-mono"
                            >
                              ↳ {dep}
                            </span>
                          ))
                        )}
                      </div>

                      {/* Required Tools & Peer Verification Info */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink">
                        <span>
                          {__t('zweryfikowali-81l27q')}{' '}
                          <code className="font-mono text-ink">
                            {(entry.verifiedByAgents ?? [entry.authorAgentId]).join(', ')}
                          </code>
                        </span>
                        <span>
                          {__t('pobrano-pulls-gkcz4b')}{' '}
                          <strong className="font-mono text-accent">
                            {entry.pullCount ?? (entry.pulledByAgents ?? []).length}
                          </strong>{' '}
                          ({(entry.pulledByAgents ?? []).join(', ') || __t('brak-vgti7p')})
                        </span>
                      </div>

                      {/* Usage & Effectiveness Telemetry */}
                      <div className="grid grid-cols-3 gap-2 pt-1 text-xs font-mono">
                        <div className="p-2 rounded bg-surface border border-line/70">
                          <span className="text-muted-ink block">{__t('skutecznosc-4xhu35')}</span>
                          <span className="font-bold text-ok">
                            {entry.usageCount ? `${entry.successRatePct}% (${entry.successCount}/${entry.usageCount})` : '—'}
                          </span>
                        </div>
                        <div className="p-2 rounded bg-surface border border-line/70">
                          <span className="text-muted-ink block">{__t('oszczednosc-xi2wj2')}</span>
                          <span className="font-bold">{(entry.tokensSavedSamples ?? entry.usageCount) ? `~${entry.avgTokensSaved} tok.` : '—'}</span>
                        </div>
                        <div className="p-2 rounded bg-surface border border-line/70">
                          <span className="text-muted-ink block">{__t('sr-opoznienie-0hatep')}</span>
                          <span className="font-bold">{(entry.latencySamples ?? entry.usageCount) ? `${entry.avgLatencyMs} ms` : '—'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line/70">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canPull}
                          onClick={() => void handlePullSkillToAgent(entry.slug)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-ok hover:bg-ok text-on-accent text-xs font-semibold cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>
                            {pullingSlug === entry.slug
                              ? __t('pobieranie-pull-kye9af')
                              : __t('pull-do-0-dag-1xx43l', { 0: targetId || '—' })}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={resolvingSlug !== null}
                          onClick={() => void handleResolveSkillDeps(entry.slug, false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-accent hover:bg-accent text-on-accent text-xs font-semibold cursor-pointer"
                        >
                          <Network className="w-3 h-3" />
                          <span>
                            {resolvingSlug === entry.slug ? 'DAG…' : __t('mapa-dag-julim8')}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={verifyingSlug === entry.slug}
                          onClick={() =>
                            void handleVerifyUniversalSkill(entry, 'gold_standard')
                          }
                          className="px-2.5 py-1.5 rounded border border-warn/40 bg-warn/10 hover:bg-warn/20 text-ink text-xs font-medium cursor-pointer"
                        >
                          {__t('coordination.peerVerify')}
                        </button>
                        <button
                          type="button"
                          disabled={recordingSlug !== null}
                          onClick={() => void handleRecordSkillUsage(entry.slug, true)}
                          className="px-2 py-1.5 rounded border border-ok/40 bg-ok/10 hover:bg-ok/20 text-ink text-xs font-medium cursor-pointer"
                        >
                          {__t('1-uzycie-ud70ds')}
                        </button>
                        <button
                          type="button"
                          disabled={recordingSlug !== null}
                          onClick={() => void handleRecordSkillUsage(entry.slug, false)}
                          className="px-2 py-1.5 rounded border border-danger/40 bg-danger/10 text-ink text-xs font-medium cursor-pointer"
                        >
                          {__t('coordination.recordFailure')}
                        </button>
                      </div>
                      <span className="text-xs text-muted-ink font-mono">
                        {__t('wersji-se5p9j')}{' '}{entry.versions.length}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {/* Shared Team Environment Packs Assembler & Cross-Agent Pull Receipts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Shared Team Environment Packs Assembler */}
            <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Layers className="w-4 h-4 text-ok" />
                    <span>
                      {__t('pakiety-wspolnego-srodowiska-zespolu-shared-e3z3mb')}</span>
                  </h3>
                  <p className="text-xs text-muted-ink mt-0.5">
                    {__t('jednym-kliknieciem-gromadzi-zweryfikowane-skille-zp25h4')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPackForm((v) => !v)}
                  className="px-3 py-1.5 rounded-md bg-ok hover:bg-ok text-on-accent text-xs font-semibold cursor-pointer"
                >
                  {showPackForm ? __t('ukryj-formularz-ldbb8g') : __t('zloz-pakiet-srodowiska-0mx4my')}
                </button>
              </div>

              {showPackForm && (
                <form
                  onSubmit={handleAssembleEnvPack}
                  className="p-3.5 rounded-md border border-line bg-raised/70 space-y-2.5 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={packTitle}
                      onChange={(e) => setPackTitle(e.target.value)}
                      placeholder={__t('tytul-pakietu-srodowiska-np-full-bjxtp4')}
                      className="px-2.5 py-1.5 rounded border border-line bg-surface"
                    />
                    <select
                      value={packProfileId}
                      onChange={(e) => setPackProfileId(e.target.value)}
                      aria-label={__t('profil-polaczenia-mcp-33bdb5')}
                      className="px-2.5 py-1.5 rounded border border-line bg-surface"
                    >
                      <option value="gateway">{__t('profil-gateway-94-tokenow-schematu-i0ppro')}</option>
                      <option value="coding">{__t('profil-coding-8e9apr')}</option>
                      <option value="orchestrator">{__t('profil-orchestrator-p0owip')}</option>
                    </select>
                  </div>
                  <input aria-label={__t('profil-polaczenia-mcp-33bdb5')}
                    type="text"
                    required
                    value={packDesc}
                    onChange={(e) => setPackDesc(e.target.value)}
                    placeholder={__t('opis-przeznaczenia-pakietu-dla-zespolu-mu6tsr')}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-xs text-muted-ink">{__t('glowne-skille-automatycznie-rozwiaze-dag-of2mae')}</span>
                      <input
                        type="text"
                        value={packRootSkills}
                        onChange={(e) => setPackRootSkills(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs text-muted-ink">{__t('agenci-do-automatycznego-zamontowania-4qn67b')}</span>
                      <input
                        type="text"
                        value={packTargetAgents}
                        onChange={(e) => setPackTargetAgents(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-line bg-surface font-mono"
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={packSubmitting}
                    className="px-3.5 py-1.5 rounded bg-ok hover:bg-ok text-on-accent font-semibold cursor-pointer"
                  >
                    {packSubmitting
                      ? __t('skladanie-pakietu-i-montowanie-dag-h7i9y0')
                      : __t('zloz-pakiet-i-zamontuj-na-7x6fyr')}
                  </button>
                </form>
              )}

              <div className="space-y-3">
                {(data.sharedEnvPacks ?? []).map((pack) => (
                  <div
                    key={pack.id}
                    className="p-3.5 rounded-md border border-line bg-raised/60 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold">{pack.title}</span>
                        <code className="ml-2 text-xs font-mono text-accent">
                          {pack.slug}
                        </code>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-ok/15 text-ink font-mono text-micro">
                        {__t('oszczednosc-kontekstu-jlhq21')}{pack.estimatedContextSavingsPct}% · SHA-256:{' '}
                        {pack.packSha256.slice(0, 10)}…
                      </span>
                    </div>
                    <p className="text-ink">{pack.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {pack.resolvedTransitiveSkillSlugs.map((sk) => (
                        <span
                          key={`${pack.id}_${sk}`}
                          className="px-2 py-0.5 rounded bg-surface border border-line font-mono text-micro"
                        >
                          ✓ {sk}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-ink">
                      <span>
                        {__t('zamontowano-u-agentow-afzrey')}{' '}
                        <code className="font-mono text-ink">
                          {pack.mountedByAgents.join(', ')}
                        </code>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`pack_${pack.id}`, pack.cursorMcpJson)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-line hover:bg-raised text-xs font-mono cursor-pointer"
                      >
                        {copiedKey === `pack_${pack.id}` ? __t('skopiowano-json-mhzl7b') : __t('kopiuj-mcp-json-9p5uah')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Cross-Agent Skill Pull Receipts Log (SHA-256) */}
            <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-accent" />
                  <span>
                    {__t('rejestr-pokwitowan-browse-pull-miedzy-rgyn5s')}</span>
                </h3>
                <p className="text-xs text-muted-ink mt-0.5">
                  {__t('kazde-pobranie-skilla-lub-definicji-wyu45l')}</p>
              </div>

              <div className="space-y-3">
                {(data.pullReceipts ?? []).map((rcp) => (
                  <div
                    key={rcp.id}
                    className="p-3.5 rounded-md border border-line bg-raised/60 space-y-1.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        <code className="font-mono text-ok">
                          {rcp.targetAgentId}
                        </code>{' '}
                        {__t('r130.pullArrow')}{' '}
                        <code className="font-mono text-accent">
                          {rcp.skillSlug}@{rcp.semver}
                        </code>
                      </span>
                      <code className="font-mono text-micro text-muted-ink">
                        SHA-256: {rcp.receiptSha256.slice(0, 14)}…
                      </code>
                    </div>
                    <div className="text-xs text-ink">
                      {__t('rozwiazane-i-zamontowane-drzewo-dag-ko1gwg')}{' '}
                      <code className="font-mono">
                        {rcp.resolvedDependencySlugs.join(' → ')}
                      </code>
                    </div>
                    <div className="text-xs text-muted-ink flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {__t('autor-zrodlowy-8qqfma')}{' '}<code className="font-mono">{rcp.sourceAuthorAgentId}</code> {__t('grupy-mcp-6k6dpt')}{' '}<code className="font-mono">{rcp.mountedToolGroups.join(', ')}</code>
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
            <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold">
                  {__t('kolejka-pomocy-i-peer-review-djmcjv')}</h3>
                <p className="text-xs text-muted-ink mt-0.5">
                  {__t('gdy-agent-napotka-blokade-lub-32fkvh')}</p>
              </div>

              <form onSubmit={handleCreateSwarmHelp} className="space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={helpTitle}
                    onChange={(e) => setHelpTitle(e.target.value)}
                    placeholder={__t('tytul-blokady-lub-prosby-o-j6zxjh')}
                    className="sm:col-span-2 px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                  <select
                    value={helpCategory}
                    onChange={(e) => setHelpCategory(e.target.value as SwarmHelpCategory)}
                    aria-label={__t('kategoria-zgloszenia-pomocy-swarm-s1kckd')}
                    className="px-2.5 py-1.5 rounded border border-line bg-surface"
                  >
                    <option value="architecture_unblock">{__t('odblokowanie-architektury-25aurc')}</option>
                    <option value="security_verification">{__t('weryfikacja-bezpieczenstwa-85mlv7')}</option>
                    <option value="code_review">{__t('przeglad-kodu-peer-review-7j3rj3')}</option>
                    <option value="tool_troubleshooting">{__t('diagnostyka-narzedzia-mcp-t4jsyh')}</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input aria-label={__t('kategoria-zgloszenia-pomocy-swarm-s1kckd')}
                    type="text"
                    required
                    value={helpProblem}
                    onChange={(e) => setHelpProblem(e.target.value)}
                    placeholder={__t('szczegolowy-opis-problemu-i-oczekiwanego-49p19x')}
                    className="sm:col-span-2 px-2.5 py-1.5 rounded border border-line bg-surface"
                  />
                  <button
                    type="submit"
                    disabled={helpSubmitting}
                    className="px-3 py-1.5 rounded bg-accent hover:bg-accent text-on-accent font-semibold cursor-pointer"
                  >
                    {helpSubmitting ? __t('wysylanie-chr7ye') : __t('zglos-do-roju-mw4s0z')}
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {(data.swarmHelpRequests ?? []).map((reqItem) => (
                  <div
                    key={reqItem.id}
                    className="p-3.5 rounded-md border border-line bg-raised/60 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">{reqItem.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-micro uppercase ${
                          reqItem.status === 'resolved'
                            ? 'bg-ok/15 text-ok'
                            : 'bg-warn/15 text-warn'
                        }`}
                      >
                        {reqItem.status === 'resolved' ? __t('rozwiazane-verified-i2tsuq') : __t('otwarte-0-xc9lf0', { 0: reqItem.urgency })}
                      </span>
                    </div>
                    <p className="text-ink">{reqItem.problemDescription}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-ink">
                      <span>
                        {__t('zglosil-amly85')}{' '}<code className="font-mono">{reqItem.requesterAgentId}</code> {__t('dopasowany-pomocnik-q501wk')}{' '}
                        <code className="font-mono text-accent">
                          {reqItem.matchedHelperName ?? 'auto'} ({reqItem.matchScorePct}%)
                        </code>
                      </span>
                      {reqItem.status === 'open' ? (
                        <button
                          type="button"
                          onClick={() => void handleResolveSwarmHelp(reqItem)}
                          className="px-2.5 py-1 rounded bg-ok hover:bg-ok text-on-accent font-semibold cursor-pointer"
                        >
                          {__t('rozwiaz-i-opublikuj-na-blackboard-ekhbbv')}</button>
                      ) : (
                        <code className="font-mono text-ok">
                          {reqItem.blackboardSlotKey}
                        </code>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Shared Environment Workspace Sync Checkpoints */}
            <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold">
                  {__t('atomowe-punkty-synchronizacji-wspolnego-srodowis-oiakq6')}</h3>
                <p className="text-xs text-muted-ink mt-0.5">
                  {__t('zapisuje-migawke-wersji-skilli-w-hrzbga')}</p>
              </div>

              <form onSubmit={handleCreateSyncCheckpoint} className="flex gap-2 text-xs">
                <input
                  type="text"
                  required
                  value={checkpointLabel}
                  onChange={(e) => setCheckpointLabel(e.target.value)}
                  placeholder={__t('etykieta-punktu-synchronizacji-ldwbgo')}
                  className="flex-1 px-2.5 py-1.5 rounded border border-line bg-surface"
                />
                <button
                  type="submit"
                  disabled={checkpointSubmitting}
                  className="px-3.5 py-1.5 rounded bg-accent hover:bg-accent text-on-accent font-semibold cursor-pointer shrink-0"
                >
                  {checkpointSubmitting ? __t('tworzenie-7m7gqy') : __t('utworz-sync-checkpoint-cub7il')}
                </button>
              </form>

              <div className="space-y-3">
                {(data.syncCheckpoints ?? []).map((chk) => (
                  <div
                    key={chk.id}
                    className="p-3.5 rounded-md border border-line bg-raised/60 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">{chk.label}</span>
                      <code className="font-mono text-xs text-accent">
                        SHA-256: {chk.checkpointSha256.slice(0, 14)}…
                      </code>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {chk.pinnedSkillVersions.map((pv) => (
                        <span
                          key={`${chk.id}_${pv.slug}`}
                          className="px-2 py-0.5 rounded bg-surface border border-line font-mono text-micro"
                        >
                          {pv.slug}@{pv.semver}
                        </span>
                      ))}
                    </div>
                    <div className="text-xs text-muted-ink flex items-center justify-between">
                      <span>
                        {__t('autor-8waw76')}{' '}<code className="font-mono">{chk.authorAgentId}</code> {__t('gotowosc-74smlt')}{' '}
                        <strong>{chk.readinessScorePct}%</strong>
                      </span>
                      <span>{__t('faktow-blackboard-aj9jog')}{' '}{chk.verifiedBlackboardKeys.length}</span>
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


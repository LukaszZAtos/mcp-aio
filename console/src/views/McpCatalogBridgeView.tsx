import { __t } from '../lib/i18n'
import { ROUTE_TABS, type McpCatalogTabId } from '../lib/view-tabs'
import { replaceSearch, useUrlTab, useViewSearchField } from '../lib/view-state'
import { toolDeepLinkUrl, withDeepLinkParams } from '../lib/deep-link'
import { withParam } from '../lib/view-url'
import { ListState, safeErrorMessage } from '../components/ListState'
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  FileCode2,
  MessageSquareText,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unplug,
  Wrench,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ContextGuardArtifactsPanel } from '../components/ContextGuardArtifactsPanel'
import { McpPluginScaffolderPanel } from '../components/McpPluginScaffolderPanel'
import { McpValueBoosterPanel } from '../components/McpValueBoosterPanel'
import { ToolGroupIcon } from '../components/ToolGroupIcon'
import {
  extractArtifactIdsFromText,
  TechnicalEvidenceModal,
  type TechnicalEvidenceSubject,
} from '../components/TechnicalEvidenceModal'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import { parseToolError, toolErrorCodeNote } from '../lib/tool-result'
import { hasStructuredOutput, outputSchemaPreview, STRUCTURED_BADGE_LABEL } from '../lib/tool-output-view'
import type {
  AgentCoordinationHubOverview,
  AgentPresenceNode,
  AgentSkillPullReceipt,
  BridgedServerRecord,
  CatalogToolItem,
  ErrorRecoveryDiagnosisRecord,
  McpPromptItem,
  McpResourceItem,
  McpResourceTemplateItem,
  McpValueBoosterReport,
  NavSection,
  SharedTeamEnvironmentPack,
  UniversalRegistrySkillEntry,
} from '../types'

interface McpCatalogBridgeViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
  /** Tool chosen in the console search; opens its details on arrival. */
  initialToolName?: string | null
  /** Catalog filters carried by a deep link. */
  initialProfile?: string | null
  initialGroup?: string | null
}

interface CatalogResponse {
  groups: Array<{ group: string; tools: string[] }>
  bridgeNativeToolsCount?: number
  tools: CatalogToolItem[]
  bridgeServers: BridgedServerRecord[]
}

interface ResourcesResponse {
  resources: McpResourceItem[]
  resourceTemplates: McpResourceTemplateItem[]
}

interface PromptsResponse {
  prompts: McpPromptItem[]
}

interface ToolInvokeResponse {
  tool: string
  sessionId?: string
  traceId?: string | null
  approvalRequiredId?: string | null
  isError: boolean
  durationMs: number
  output: string
}

interface BridgeCallOutcome {
  text: string
  isError: boolean
  spilled?: boolean
  artifactId?: string | null
  sessionId?: string
  traceId?: string
  durationMs?: number
}

function buildTemplateFromSchema(schema?: Record<string, unknown>, requiredOnly = false): string {
  if (!schema || typeof schema.properties !== 'object' || !schema.properties || Array.isArray(schema.properties)) {
    return '{}'
  }
  const props = schema.properties as Record<string, Record<string, unknown>>
  const reqList = Array.isArray(schema.required)
    ? schema.required.filter((x): x is string => typeof x === 'string')
    : []
  const keys = requiredOnly && reqList.length > 0 ? reqList : Object.keys(props)
  const out: Record<string, unknown> = {}
  for (const key of keys) {
    const def = props[key] ?? {}
    if ('default' in def && def.default !== undefined) {
      out[key] = def.default
    } else if (Array.isArray(def.enum) && def.enum.length > 0) {
      out[key] = def.enum[0]
    } else if (def.type === 'number' || def.type === 'integer') {
      out[key] = 0
    } else if (def.type === 'boolean') {
      out[key] = false
    } else if (def.type === 'array') {
      out[key] = []
    } else if (def.type === 'object') {
      out[key] = {}
    } else {
      out[key] = ''
    }
  }
  return JSON.stringify(out, null, 2)
}

function extractUriTemplateParams(uriTemplate: string): string[] {
  const params: string[] = []
  const re = /\{([a-zA-Z0-9_-]+)\}/g
  let match = re.exec(uriTemplate)
  while (match) {
    if (match[1] && !params.includes(match[1])) {
      params.push(match[1])
    }
    match = re.exec(uriTemplate)
  }
  return params
}

export function McpCatalogBridgeView({
  refreshSignal,
  onNavigate,
  initialToolName,
  initialProfile,
  initialGroup,
}: McpCatalogBridgeViewProps) {
  // The open tab lives in `?tab=`; a click replaces the URL, so Back stays on
  // the route rather than walking through tabs.
  const [tab, setTab] = useUrlTab<McpCatalogTabId>(ROUTE_TABS['mcp-catalog'], 'catalog')
  const [groups, setGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [tools, setTools] = useState<CatalogToolItem[]>([])
  const [bridgeServers, setBridgeServers] = useState<BridgedServerRecord[]>([])
  const [bridgeNativeToolsCount, setBridgeNativeToolsCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // MCP Universal Registry (Browse & Pull) state
  const [uregEntries, setUregEntries] = useState<UniversalRegistrySkillEntry[]>([])
  const [uregAgents, setUregAgents] = useState<AgentPresenceNode[]>([])
  const [uregPullReceipts, setUregPullReceipts] = useState<AgentSkillPullReceipt[]>([])
  const [uregEnvPacks, setUregEnvPacks] = useState<SharedTeamEnvironmentPack[]>([])
  const [uregTargetAgentId, setUregTargetAgentId] = useState('')
  const [uregBusySlug, setUregBusySlug] = useState<string | null>(null)

  // Catalog filter, sorting & workbench state
  const [search, setSearch] = useViewSearchField()
  const [groupFilter, setGroupFilter] = useState(initialGroup ?? 'all')
  const [profileFilter, setProfileFilter] = useState(initialProfile ?? 'all')
  const [policyFilter, setPolicyFilter] = useState<'all' | 'allow' | 'require_approval' | 'deny'>('all')
  const [sortBy, setSortBy] = useState<'name' | 'calls' | 'latency' | 'errors' | 'tokens'>('name')
  const [onlyUsedTools, setOnlyUsedTools] = useState(false)
  const [selectedToolName, setSelectedToolName] = useState<string | null>(null)
  const [argsJson, setArgsJson] = useState('{}')
  const [bypassGate, setBypassGate] = useState(true)
  const [runBusy, setRunBusy] = useState(false)
  const [healBusy, setHealBusy] = useState(false)
  const [diagBusy, setDiagBusy] = useState(false)
  const [runResult, setRunResult] = useState<ToolInvokeResponse | null>(null)
  const [inlineDiagnosis, setInlineDiagnosis] = useState<ErrorRecoveryDiagnosisRecord | null>(null)
  const [evidenceModal, setEvidenceModal] = useState<TechnicalEvidenceSubject | null>(null)

  // Bridge form state
  const [bridgeName, setBridgeName] = useState('')
  const [bridgeTransport, setBridgeTransport] = useState<'streamable-http' | 'sse' | 'stdio'>('streamable-http')
  const [bridgeUrl, setBridgeUrl] = useState('')
  const [bridgeCommand, setBridgeCommand] = useState('npx')
  const [bridgeArgsText, setBridgeArgsText] = useState('')
  const [bridgeSecretName, setBridgeSecretName] = useState('')
  const [bridgeEnvVarName, setBridgeEnvVarName] = useState('')
  const [bridgeExposeNative, setBridgeExposeNative] = useState(false)
  const [bridgeBusy, setBridgeBusy] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Bridged tool call bench
  const [selectedBridgeServerId, setSelectedBridgeServerId] = useState<string | null>(null)
  const [bridgeToolName, setBridgeToolName] = useState('')
  const [bridgeToolArgsJson, setBridgeToolArgsJson] = useState('{}')
  const [bridgeCallOutcome, setBridgeCallOutcome] = useState<BridgeCallOutcome | null>(null)

  // MCP Resources & Prompts Explorer state
  const [resources, setResources] = useState<McpResourceItem[]>([])
  const [resourceTemplates, setResourceTemplates] = useState<McpResourceTemplateItem[]>([])
  const [prompts, setPrompts] = useState<McpPromptItem[]>([])
  const [explorerLoading, setExplorerLoading] = useState(false)
  const [resourceSearch, setResourceSearch] = useState('')
  const [activeTemplateUri, setActiveTemplateUri] = useState<string | null>(null)
  const [templateParamValues, setTemplateParamValues] = useState<Record<string, string>>({})
  const [resourceUriInput, setResourceUriInput] = useState('agentenv://manual')
  const [resourceReadBusy, setResourceReadBusy] = useState(false)
  const [resourceReadResult, setResourceReadResult] = useState<{
    uri: string
    contents: Array<{ uri: string; mimeType?: string; text?: string }>
  } | null>(null)
  const [selectedPromptName, setSelectedPromptName] = useState<string>('briefing')
  const [promptArgValues, setPromptArgValues] = useState<Record<string, string>>({})
  const [promptRenderBusy, setPromptRenderBusy] = useState(false)
  const [promptRenderResult, setPromptRenderResult] = useState<{
    name: string
    description: string | null
    messages: Array<{ role: string; content: { type?: string; text?: string } }>
  } | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const catalogRequest = useRef(0)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const loadCatalog = useCallback(async () => {
    const request = ++catalogRequest.current
    try {
      const res = await apiRequest<CatalogResponse>('/api/tools/catalog')
      if (request !== catalogRequest.current) return
      setGroups(Array.isArray(res.groups) ? res.groups : [])
      setTools(Array.isArray(res.tools) ? res.tools : [])
      setBridgeServers(Array.isArray(res.bridgeServers) ? res.bridgeServers : [])
      setBridgeNativeToolsCount(res.bridgeNativeToolsCount ?? 0)
      setSelectedToolName((prev) => prev ?? res.tools?.[0]?.name ?? null)
      setSelectedBridgeServerId((prev) => prev ?? res.bridgeServers?.[0]?.id ?? null)
      setCatalogError(null)
    } catch (err) {
      if (request !== catalogRequest.current) return
      setCatalogError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-katalogu-mcuq4k'))
    } finally {
      if (request === catalogRequest.current) setLoading(false)
    }
  }, [])

  const registryRequest = useRef(0)
  const [registryLoading, setRegistryLoading] = useState(true)
  const [registryError, setRegistryError] = useState<string | null>(null)
  const loadRegistry = useCallback(async () => {
    const request = ++registryRequest.current
    setRegistryLoading(true)
    try {
      const hubRes = await apiRequest<AgentCoordinationHubOverview>('/api/coordination-hub')
      if (request !== registryRequest.current) return
      setUregEntries(Array.isArray(hubRes.universalRegistry) ? hubRes.universalRegistry : [])
      const agents = Array.isArray(hubRes.agentPresence) ? hubRes.agentPresence : []
      setUregAgents(agents)
      setUregTargetAgentId(current => agents.some(agent => agent.agentId === current) ? current : '')
      setUregPullReceipts(Array.isArray(hubRes.pullReceipts) ? hubRes.pullReceipts : [])
      setUregEnvPacks(Array.isArray(hubRes.sharedEnvPacks) ? hubRes.sharedEnvPacks : [])
      setRegistryError(null)
    } catch (err) {
      if (request !== registryRequest.current) return
      setRegistryError(safeErrorMessage(err, __t('r352.error.none')))
    } finally {
      if (request === registryRequest.current) setRegistryLoading(false)
    }
  }, [])

  const pullTarget = uregTargetAgentId.trim()
  const canPull = !registryLoading && !registryError && pullTarget.length >= 2 && pullTarget.length <= 80 &&
    (!uregAgents.length || uregAgents.some(agent => agent.agentId === pullTarget))

  async function handleUregPull(slug: string) {
    if (!canPull || uregBusySlug) return
    setUregBusySlug(slug)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        receipt: AgentSkillPullReceipt
        entry: UniversalRegistrySkillEntry
      }>('/api/coordination-hub/universal-registry/pull', {
        method: 'POST',
        body: {
          slug,
          targetAgentId: pullTarget,
          includeTransitiveDeps: true,
        },
      })
      setFeedback(
        __t('pobrano-i-zamontowano-0-1-o1pgyd', { 0: slug, 1: res.receipt.resolvedDependencySlugs.length, 2: pullTarget, 3: res.receipt.receiptSha256.slice(0, 12) }),
      )
      await Promise.all([loadCatalog(), loadRegistry()])
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wykonac-operacji-snfcgv'))
    } finally {
      setUregBusySlug(null)
    }
  }

  async function handleUregVerify(entry: UniversalRegistrySkillEntry, status: 'peer_verified' | 'gold_standard') {
    const { slug } = entry
    setUregBusySlug(slug)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/coordination-hub/universal-registry/verify', {
        method: 'POST',
        body: {
          slug,
          expectedVersionId: entry.latestVersionId,
          status,
          verificationNote: __t('zweryfikowano-z-katalogu-i-mostka-mcp-q1b7tu'),
        },
      })
      setFeedback(__t('nadano-status-0-dla-1-gocx24', { 0: status === 'gold_standard' ? __t('gold-standard-h7g070') : __t('peer-verified-x8b3dz'), 1: slug }))
      await Promise.all([loadCatalog(), loadRegistry()])
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zweryfikowac-artefaktu-d8lkhi'))
    } finally {
      setUregBusySlug(null)
    }
  }

  const explorerRequest = useRef(0)
  const [explorerError, setExplorerError] = useState<string | null>(null)
  const loadExplorer = useCallback(async () => {
    setExplorerLoading(true)
    const request = ++explorerRequest.current
    try {
      const [resData, prmData] = await Promise.all([
        apiRequest<ResourcesResponse>('/api/mcp/resources'),
        apiRequest<PromptsResponse>('/api/mcp/prompts'),
      ])
      if (request !== explorerRequest.current) return
      setResources(Array.isArray(resData.resources) ? resData.resources : [])
      setResourceTemplates(Array.isArray(resData.resourceTemplates) ? resData.resourceTemplates : [])
      const loadedPrompts = Array.isArray(prmData.prompts) ? prmData.prompts : []
      setPrompts(loadedPrompts)
      if (loadedPrompts.length > 0) {
        setSelectedPromptName((prev) =>
          loadedPrompts.some((p) => p.name === prev) ? prev : loadedPrompts[0]!.name,
        )
      }
      setExplorerError(null)
    } catch (err) {
      if (request !== explorerRequest.current) return
      setExplorerError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-zasobow-hpg8k0'))
    } finally {
      if (request === explorerRequest.current) setExplorerLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCatalog()
    void loadRegistry()
  }, [loadCatalog, loadRegistry, refreshSignal])

  useEffect(() => {
    if (initialProfile !== undefined) setProfileFilter(initialProfile ?? 'all')
    if (initialGroup !== undefined) setGroupFilter(initialGroup ?? 'all')
  }, [initialProfile, initialGroup])

  useEffect(() => {
    if (!initialToolName) return
    setSelectedToolName(initialToolName)
    setTab('catalog')
    setSearch('')
    setGroupFilter(initialGroup ?? 'all')
    setProfileFilter(initialProfile ?? 'all')
    setPolicyFilter('all')
    setSortBy('name')
    setOnlyUsedTools(false)
  }, [initialToolName, initialGroup, initialProfile, setSearch, setTab])

  function updateGroupFilter(value: string) {
    setGroupFilter(value)
    replaceSearch(withDeepLinkParams(window.location.search, { group: value === 'all' ? null : value }))
  }

  function updateProfileFilter(value: string) {
    setProfileFilter(value)
    replaceSearch(withDeepLinkParams(window.location.search, { profile: value === 'all' ? null : value }))
  }

  function clearCatalogFilters() {
    setSearch('')
    setGroupFilter('all')
    setProfileFilter('all')
    setPolicyFilter('all')
    setOnlyUsedTools(false)
    replaceSearch(withDeepLinkParams(window.location.search, { group: null, profile: null }))
  }

  useEffect(() => {
    if (tab === 'resources' && resources.length === 0 && prompts.length === 0) {
      void loadExplorer()
    }
  }, [tab, resources.length, prompts.length, loadExplorer])

  const toolGroupMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const g of groups) {
      for (const name of g.tools) map.set(name, g.group)
    }
    return map
  }, [groups])

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matching = tools.filter((t) => {
      const grp = t.isBridgedNative
        ? 'mcp_bridge'
        : t.isMacroTool
          ? 'optimization_journal'
          : (toolGroupMap.get(t.name) ?? 'other')
      if (groupFilter !== 'all' && grp !== groupFilter) return false
      if (profileFilter !== 'all' && !(t.profiles ?? []).includes(profileFilter)) return false
      if (policyFilter !== 'all' && (t.policy?.action ?? 'allow') !== policyFilter) return false
      if (onlyUsedTools && (!t.stats || t.stats.calls === 0)) return false
      if (!q) return true
      return (
        t.name.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        grp.toLowerCase().includes(q)
      )
    })
    return [...matching].sort((a, b) => {
      if (sortBy === 'calls') {
        return (b.stats?.calls ?? 0) - (a.stats?.calls ?? 0) || a.name.localeCompare(b.name)
      }
      if (sortBy === 'latency') {
        return (b.stats?.p50Ms ?? 0) - (a.stats?.p50Ms ?? 0) || a.name.localeCompare(b.name)
      }
      if (sortBy === 'errors') {
        return (b.stats?.errors ?? 0) - (a.stats?.errors ?? 0) || a.name.localeCompare(b.name)
      }
      if (sortBy === 'tokens') {
        return (b.estimatedSchemaTokens ?? 0) - (a.estimatedSchemaTokens ?? 0) || a.name.localeCompare(b.name)
      }
      return a.name.localeCompare(b.name)
    })
  }, [tools, toolGroupMap, groupFilter, profileFilter, policyFilter, onlyUsedTools, search, sortBy])

  const availableProfiles = useMemo(
    () => [...new Set(tools.flatMap((tool) => tool.profiles ?? []))].sort((a, b) => a.localeCompare(b)),
    [tools],
  )

  const selectedTool = tools.find((t) => t.name === selectedToolName) ?? null
  const selectedBridge = bridgeServers.find((s) => s.id === selectedBridgeServerId) ?? null
  const selectedBridgedToolMeta =
    selectedBridge?.tools.find((t) => t.name === bridgeToolName) ?? null
  const selectedPrompt = prompts.find((p) => p.name === selectedPromptName) ?? null
  const totalBridgedTools = bridgeServers.reduce((acc, s) => acc + s.tools.length, 0)
  const healedCount = useMemo(() => tools.filter((t) => t.isHealed).length, [tools])

  async function handleCopyText(id: string, value: string) {
    const ok = await copyTextSafe(value)
    if (ok) {
      setCopiedId(id)
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000)
    }
  }

  async function handleHealSelectedTool() {
    if (!selectedTool) return
    setHealBusy(true)
    setError(null)
    setFeedback(null)
    try {
      const grp = selectedTool.isBridgedNative
        ? 'mcp_bridge'
        : (toolGroupMap.get(selectedTool.name) ?? 'general')
      await apiRequest('/api/mcp-booster/heal-docstring', {
        method: 'POST',
        body: {
          toolName: selectedTool.name,
          group: grp,
          originalDescription: selectedTool.originalDescription ?? selectedTool.description,
        },
      })
      await loadCatalog()
      setFeedback(
        __t('wzbogacono-i-wdrozono-kontrakt-operacyjny-35ilyz', { 0: selectedTool.name }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wzbogacic-docstringa-vkajf0'))
    } finally {
      setHealBusy(false)
    }
  }

  // The one error shape every tool returns: code, message, hint. The card below
  // reads it, so the panel never prints raw JSON as the only answer.
  const runError = useMemo(() => parseToolError(runResult?.output), [runResult])
  const runErrorNote = useMemo(() => (runError ? toolErrorCodeNote(runError.code) : null), [runError])

  async function handleRunTool() {
    if (!selectedTool) return
    setRunBusy(true)
    setError(null)
    setRunResult(null)
    setInlineDiagnosis(null)
    try {
      let parsedArgs: Record<string, unknown> = {}
      if (argsJson.trim()) {
        const parsed = JSON.parse(argsJson) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error(__t('argumenty-narzedzia-musza-byc-obiektem-al2wpw'))
        }
        parsedArgs = parsed as Record<string, unknown>
      }
      const res = await apiRequest<ToolInvokeResponse>('/api/tools/invoke', {
        method: 'POST',
        body: {
          tool: selectedTool.name,
          args: parsedArgs,
          bypassApprovalGate: bypassGate,
        },
      })
      setRunResult(res)
      void loadCatalog()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wykonania-narzedzia-1vvvdh'))
    } finally {
      setRunBusy(false)
    }
  }

  async function handleDiagnoseToolError() {
    if (!selectedTool || !runResult) return
    setDiagBusy(true)
    setError(null)
    try {
      let parsedArgs: Record<string, unknown> = {}
      if (argsJson.trim()) {
        try {
          parsedArgs = JSON.parse(argsJson) as Record<string, unknown>
        } catch {
          parsedArgs = {}
        }
      }
      const res = await apiRequest<{
        diagnosis: ErrorRecoveryDiagnosisRecord
        report: McpValueBoosterReport
      }>('/api/mcp-booster/diagnose-error', {
        method: 'POST',
        body: {
          toolName: selectedTool.name,
          errorMessage: runResult.output.slice(0, 1500),
          failedArgs: parsedArgs,
        },
      })
      setInlineDiagnosis(res.diagnosis)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wygenerowac-playbooka-vbhgwa'))
    } finally {
      setDiagBusy(false)
    }
  }

  async function handleAddBridge(e: React.FormEvent) {
    e.preventDefault()
    setBridgeBusy('add')
    setError(null)
    setFeedback(null)
    try {
      const argsList = bridgeArgsText
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{ server: BridgedServerRecord; syncWarning?: string | null }>(
        '/api/mcp-bridge/servers',
        {
          method: 'POST',
          body: {
            name: bridgeName.trim(),
            transport: bridgeTransport,
            url: bridgeTransport === 'stdio' ? null : bridgeUrl.trim(),
            command: bridgeTransport === 'stdio' ? bridgeCommand.trim() : null,
            args: bridgeTransport === 'stdio' ? argsList : [],
            secretName: bridgeSecretName.trim() || null,
            envVarName: bridgeTransport === 'stdio' ? bridgeEnvVarName.trim() || null : null,
            syncNow: true,
            exposeNativeTools: bridgeExposeNative,
          },
        },
      )
      setBridgeName('')
      setBridgeUrl('')
      setBridgeArgsText('')
      setBridgeSecretName('')
      setBridgeEnvVarName('')
      setBridgeExposeNative(false)
      setSelectedBridgeServerId(res.server.id)
      await loadCatalog()
      setFeedback(
        res.syncWarning
          ? __t('zarejestrowano-serwer-0-ale-synchronizacja-hqbpw2', { 0: res.server.name, 1: res.syncWarning })
          : __t('zarejestrowano-i-zsynchronizowano-serwer-0-pa7w7m', { 0: res.server.name, 1: res.server.tools.length }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zarejestrowac-zewnetrznego-x4xsk0'))
    } finally {
      setBridgeBusy(null)
    }
  }

  async function handleSyncBridge(id: string) {
    setBridgeBusy(id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ server: BridgedServerRecord }>(
        `/api/mcp-bridge/servers/${encodeURIComponent(id)}/sync`,
        {
          method: 'POST',
        },
      )
      await loadCatalog()
      if (res.server.pinStatus === 'drift_detected') {
        setFeedback(
          __t('uwaga-wykryto-dryf-definicji-narzedzi-9r19oy', { 0: res.server.name, 1: res.server.driftEvents?.length ?? 0 }),
        )
      } else {
        setFeedback(
          __t('zsynchronizowano-0-odkryto-1-narzedzi-y5wb8e', { 0: res.server.name, 1: res.server.tools.length }),
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-synchronizacji-serwera-mcp-ov79y5'))
    } finally {
      setBridgeBusy(null)
    }
  }

  async function handleRepinBridge(id: string) {
    setBridgeBusy(id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ server: BridgedServerRecord }>(
        `/api/mcp-bridge/servers/${encodeURIComponent(id)}/repin`,
        {
          method: 'POST',
        },
      )
      await loadCatalog()
      setFeedback(
        __t('zatwierdzono-nowe-hashe-sha-256-qra2id', { 0: res.server.name, 1: res.server.pinnedFingerprint?.slice(0, 12) ?? '—' }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zatwierdzic-nowych-k5hi3g'))
    } finally {
      setBridgeBusy(null)
    }
  }

  async function handlePatchBridge(
    server: BridgedServerRecord,
    patch: { enabled?: boolean; exposeNativeTools?: boolean },
  ) {
    setBridgeBusy(server.id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ server: BridgedServerRecord }>(
        `/api/mcp-bridge/servers/${encodeURIComponent(server.id)}`,
        {
          method: 'PATCH',
          body: patch,
        },
      )
      await loadCatalog()
      if (patch.exposeNativeTools !== undefined) {
        setFeedback(
          res.server.exposeNativeTools
            ? __t('narzedzia-serwera-0-sa-teraz-ll4t37', { 0: res.server.name })
            : __t('wylaczono-bezposrednie-montowanie-bridge-dla-pq29p8', { 0: res.server.name }),
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaktualizowac-konfiguracji-71rusp'))
    } finally {
      setBridgeBusy(null)
    }
  }

  async function handleDeleteBridge(id: string) {
    setBridgeBusy(id)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/mcp-bridge/servers/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setConfirmDeleteId(null)
      if (selectedBridgeServerId === id) setSelectedBridgeServerId(null)
      await loadCatalog()
      setFeedback(__t('usunieto-zewnetrzny-serwer-z-mostka-0vdt8o'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-serwera-t0d57l'))
    } finally {
      setBridgeBusy(null)
    }
  }

  async function handleCallBridgedTool() {
    if (!selectedBridge || !bridgeToolName.trim()) return
    setBridgeBusy('call')
    setError(null)
    setBridgeCallOutcome(null)
    try {
      const parsed = bridgeToolArgsJson.trim() ? JSON.parse(bridgeToolArgsJson) : {}
      const res = await apiRequest<{ outcome: BridgeCallOutcome }>(
        `/api/mcp-bridge/servers/${encodeURIComponent(selectedBridge.id)}/call`,
        {
          method: 'POST',
          body: { toolName: bridgeToolName.trim(), arguments: parsed },
        },
      )
      setBridgeCallOutcome(res.outcome)
      void loadCatalog()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wywolania-zewnetrznego-narzedzia-mcp-kmfi71'))
    } finally {
      setBridgeBusy(null)
    }
  }

  function handleSelectResourceTemplate(tmpl: McpResourceTemplateItem) {
    setActiveTemplateUri(tmpl.uriTemplate)
    const params = extractUriTemplateParams(tmpl.uriTemplate)
    const defaults: Record<string, string> = {}
    for (const p of params) {
      defaults[p] =
        p === 'key'
          ? 'architect/contracts/unified-stores-boundary'
          : p === 'slug'
            ? 'mcp-self-evolution-protocol'
            : ''
    }
    setTemplateParamValues(defaults)
    let resolved = tmpl.uriTemplate
    for (const [k, v] of Object.entries(defaults)) {
      if (v.trim()) {
        resolved = resolved.replace(`{${k}}`, v.trim())
      }
    }
    setResourceUriInput(resolved)
  }

  function handleUpdateTemplateParam(paramName: string, value: string) {
    const next = { ...templateParamValues, [paramName]: value }
    setTemplateParamValues(next)
    if (activeTemplateUri) {
      let resolved = activeTemplateUri
      for (const [k, v] of Object.entries(next)) {
        if (v.trim()) {
          resolved = resolved.replace(`{${k}}`, v.trim())
        }
      }
      setResourceUriInput(resolved)
    }
  }

  async function handleReadResource(uriToRead?: string) {
    const uri = (uriToRead ?? resourceUriInput).trim()
    if (!uri) return
    if (/\{[a-zA-Z0-9_-]+\}/.test(uri)) {
      setError(__t('uzupelnij-parametry-szablonu-uri-np-o278mg'))
      return
    }
    setResourceUriInput(uri)
    setResourceReadBusy(true)
    setError(null)
    try {
      const res = await apiRequest<{
        uri: string
        contents: Array<{ uri: string; mimeType?: string; text?: string }>
      }>('/api/mcp/resources/read', {
        method: 'POST',
        body: { uri },
      })
      setResourceReadResult(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-odczytac-zasobu-dxm4sm'))
    } finally {
      setResourceReadBusy(false)
    }
  }

  async function handleRenderPrompt() {
    if (!selectedPrompt) return
    setPromptRenderBusy(true)
    setError(null)
    try {
      const cleanArgs: Record<string, string> = {}
      for (const arg of selectedPrompt.arguments ?? []) {
        const val = promptArgValues[arg.name]
        if (val !== undefined && val.trim() !== '') {
          cleanArgs[arg.name] = val
        }
      }
      const res = await apiRequest<{
        name: string
        description: string | null
        messages: Array<{ role: string; content: { type?: string; text?: string } }>
      }>('/api/mcp/prompts/get', {
        method: 'POST',
        body: {
          name: selectedPrompt.name,
          arguments: cleanArgs,
        },
      })
      setPromptRenderResult(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wyrenderowac-promptu-p5ssos'))
    } finally {
      setPromptRenderBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Metrics & Tab Switcher */}
      <div className="bg-surface border border-line rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">{__t('centralny-katalog-mostek-i-eksplorator-lf5ars')}</h2>
          <p className="text-xs text-muted-ink font-mono tabular-nums mt-0.5">
            {__t('narzedzia-w-rejestrze-9uru6m')}{' '}{tools.length}
            {__t('mostek-statystyka-grupy-docstringi-4r2k9d', {
              0: groups.length,
              1: healedCount,
              2: bridgeServers.length,
              3: totalBridgedTools,
              4: bridgeNativeToolsCount,
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-raised">
            <button
              type="button"
              onClick={() => setTab('catalog')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'catalog'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink hover:text-ink'
              }`}
            >
              {__t('katalog-narzedzi-t40m81')}{tools.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('universal_registry')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'universal_registry'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink hover:text-ink'
              }`}
            >
              {__t('r130.registryTabPrefix')}{registryError ? '—' : registryLoading ? '…' : uregEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('bridge')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'bridge'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink hover:text-ink'
              }`}
            >
              {__t('mostek-mcp-0-m8x2vw', { 0: bridgeServers.length })}
            </button>
            <button
              type="button"
              onClick={() => setTab('scaffolder')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'scaffolder'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink hover:text-ink'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              {__t('mcp-plugin-scaffolder-ts-axbkw1')}{' '}</button>
            <button
              type="button"
              onClick={() => setTab('resources')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'resources'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink hover:text-ink'
              }`}
            >
              {__t('zasoby-i-prompty-mcp-r4t8wk')}
            </button>
            <button
              type="button"
              onClick={() => setTab('guards')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'guards'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink hover:text-ink'
              }`}
            >
              {__t('straznik-kontekstu-i-artefakty-yi252h')}</button>
            <button
              type="button"
              onClick={() => setTab('booster')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'booster'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink hover:text-ink'
              }`}
            >
              {__t('10-filarow-wartosci-mcp-rafxlm')}</button>
          </div>
            <button
              type="button"
              onClick={() => onNavigate('mcp-fleet')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-accent bg-accent-soft/70 text-ink hover:bg-accent-soft cursor-pointer shrink-0"
            >
              {__t('flota-serwerow-mcp-fleet-overview-rge6g7')}</button>
            <button
              type="button"
              onClick={() => {
                void loadCatalog()
                void loadRegistry()
                if (tab === 'resources') void loadExplorer()
              }}
              className="p-2 rounded-md border border-line hover:bg-raised cursor-pointer shrink-0"
              aria-label={__t('odswiez-katalog-ty1t59')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading || explorerLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

      {error && (
        <div role="alert" className="rounded-lg border border-danger bg-danger-soft px-4 py-3 text-body text-ink">
          {safeErrorMessage(error, __t('r352.error.none'))}
          <button type="button" className="ml-3 underline" onClick={() => setError(null)}>{__t('zamknij-0pdbt5')}</button>
        </div>
      )}
      {tab === 'resources' && explorerError && (
        <ListState
          kind="error"
          message={safeErrorMessage(explorerError, __t('r352.error.none'))}
          onAction={() => void loadExplorer()}
        />
      )}
      {tab === 'universal_registry' && registryError && (
        <ListState kind="error" message={registryError} onAction={() => void loadRegistry()} />
      )}
      {catalogError && (
        <ListState
          kind="error"
          message={safeErrorMessage(catalogError, __t('r352.error.none'))}
          onAction={() => void loadCatalog()}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {tab === 'catalog' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Filterable & Sortable Tool List */}
          <section className="lg:col-span-5 bg-surface border border-line rounded-lg overflow-hidden">
            <div className="p-4 border-b border-line space-y-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-ink absolute left-3 top-1/2 -translate-y-1/2" />
                <input aria-label={__t('odswiez-katalog-ty1t59')}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={__t('szukaj-po-nazwie-grupie-lub-hoy7hk')}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <select
                  aria-label={__t('filtr-grupy-narzedzi-rg19cm')}
                  value={groupFilter}
                  onChange={(e) => updateGroupFilter(e.target.value)}
                  className="min-h-8 px-2 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="all">{__t('wszystkie-grupy-oa268f')}{groups.length})</option>
                  {groups.map((g) => (
                    <option key={g.group} value={g.group}>
                      {g.group} ({g.tools.length})
                    </option>
                  ))}
                </select>
                <select
                  aria-label={__t('r352.filterProfile')}
                  value={profileFilter}
                  onChange={(e) => updateProfileFilter(e.target.value)}
                  className="min-h-8 px-2 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="all">{__t('r352.allProfiles')}</option>
                  {availableProfiles.map((profile) => (
                    <option key={profile} value={profile}>
                      {profile}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={__t('filtr-polityki-bezpieczenstwa-6dstmb')}
                  value={policyFilter}
                  onChange={(e) => setPolicyFilter(e.target.value as typeof policyFilter)}
                  className="min-h-8 px-2 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="all">{__t('wszystkie-polityki-s09j4d')}</option>
                  <option value="allow">{__t('r130.action.allow')}</option>
                  <option value="require_approval">{__t('r130.action.requireApproval')}</option>
                  <option value="deny">{__t('r130.action.deny')}</option>
                </select>
                <select
                  aria-label={__t('sortowanie-narzedzi-v8d4jf')}
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="min-h-8 px-2 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="name">{__t('sortuj-nazwa-a-z-d0x54v')}</option>
                  <option value="calls">{__t('sortuj-wywolania-iw9syh')}</option>
                  <option value="latency">{__t('sortuj-latencja-p50-cpbyvj')}</option>
                  <option value="errors">{__t('sortuj-bledy-03fwy8')}</option>
                  <option value="tokens">{__t('sortuj-tokeny-schematu-3bjl8s')}</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <label className="inline-flex min-h-6 w-full min-w-0 items-center gap-2 py-0.5 text-xs text-ink cursor-pointer sm:w-auto">
                  <input aria-label={__t('sortowanie-narzedzi-v8d4jf')}
                    type="checkbox"
                    checked={onlyUsedTools}
                    onChange={(e) => setOnlyUsedTools(e.target.checked)}
                  />
                  <span>{__t('tylko-narzedzia-z-historia-w-w0df96')}</span>
                </label>
                <span className="shrink-0 text-xs font-mono tabular-nums text-muted-ink">
                  {__t('widoczne-3cmbhu')}{' '}{filteredTools.length} / {tools.length}
                </span>
              </div>
            </div>

            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-12 rounded bg-raised animate-pulse" />
                ))}
              </div>
            ) : filteredTools.length === 0 ? (
              <div className="p-4">
                {search || groupFilter !== 'all' || profileFilter !== 'all' || policyFilter !== 'all' || onlyUsedTools ? (
                  <ListState
                    kind="empty"
                    message={__t('r352.empty.filtered')}
                    actionLabel={__t('r352.action.clearFilters')}
                    onAction={clearCatalogFilters}
                  />
                ) : (
                  <ListState
                    kind="empty"
                    message={__t('r352.empty.none')}
                    actionLabel={__t('r352.action.refresh')}
                    onAction={() => void loadCatalog()}
                  />
                )}
              </div>
            ) : (
              <div className="divide-y divide-line max-h-[600px] overflow-y-auto">
                {filteredTools.map((tool) => {
                  const grp = tool.isBridgedNative
                    ? 'mcp_bridge'
                    : tool.isMacroTool
                      ? 'optimization_journal'
                      : (toolGroupMap.get(tool.name) ?? 'other')
                  const action = tool.policy?.action ?? 'allow'
                  return (
                    <button
                      key={tool.name}
                      type="button"
                      data-tool-row={tool.name}
                      data-tool-title={tool.title || tool.name}
                      onClick={() => {
                        setSelectedToolName(tool.name)
                        setArgsJson(buildTemplateFromSchema(tool.inputSchema, true))
                        setRunResult(null)
                        setInlineDiagnosis(null)
                        replaceSearch(withParam(window.location.search, 'tool', tool.name))
                      }}
                      className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                        selectedToolName === tool.name
                          ? 'bg-accent-soft/70'
                          : 'hover:bg-raised'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <span className="flex min-w-0 flex-1 basis-52 items-center gap-2">
                          <ToolGroupIcon icons={tool.icons} group={tool.group ?? grp} />
                          <span className="min-w-0 flex-1">
                            {/* Roadmap P8: the title is the label a person reads;
                                the technical name stays under it in mono. */}
                            <span
                              data-i18n-skip="tool-title"
                              className="line-clamp-2 text-xs font-semibold"
                              title={tool.title || tool.name}
                            >
                              {tool.title || tool.name}
                            </span>
                            <span className="block truncate text-[11px] font-mono text-muted-ink" title={tool.name}>{tool.name}</span>
                          </span>
                        </span>
                        {hasStructuredOutput(tool) ? (
                          <span
                            title={tool.name}
                            className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-accent/50 text-accent shrink-0"
                          >
                            {STRUCTURED_BADGE_LABEL}
                          </span>
                        ) : null}
                        <span
                          className={`text-xs font-mono shrink-0 ${
                            action === 'require_approval'
                              ? 'text-warn'
                              : action === 'deny'
                                ? 'text-danger'
                                : 'text-ok'
                          }`}
                        >
                          {action}
                        </span>
                      </div>
                      <p
                        title={`${grp} · ~${tool.estimatedSchemaTokens ?? 0} tok${tool.isHealed ? ' · WHEN/PARAMS/RECOVERY' : ''}${tool.stats ? __t('0-wyw-1-ms-fi7i41', { 0: tool.stats.calls, 1: tool.stats.p50Ms }) : ''}`}
                        className="text-xs text-muted-ink truncate mt-0.5 font-mono tabular-nums"
                      >
                        {grp} · ~{tool.estimatedSchemaTokens ?? 0} tok
                        {tool.isHealed ? ' · WHEN/PARAMS/RECOVERY' : ''}
                        {tool.stats ? __t('0-wyw-1-ms-fi7i41', { 0: tool.stats.calls, 1: tool.stats.p50Ms }) : ''}
                      </p>
                    </button>
                  )
                })}
              </div>
            )}
          </section>

          {/* Right: Tool Inspector, Docstring Auto-Healer, Live Test Runner & Recent Traces */}
          <section className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
            {!selectedTool ? (
              <p className="text-xs text-muted-ink">
                {__t('wybierz-narzedzie-z-listy-aby-1nd24c')}</p>
            ) : (
              <>
                <div data-tool-detail={selectedTool.name} className="pb-3 border-b border-line flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <ToolGroupIcon icons={selectedTool.icons} group={selectedTool.group ?? toolGroupMap.get(selectedTool.name)} size={30} />
                      <h3 data-i18n-skip="tool-title" className="min-w-0 break-words text-sm font-semibold">
                        {selectedTool.title || selectedTool.name}
                      </h3>
                      <span className="min-w-0 break-words text-xs font-mono text-muted-ink">{selectedTool.name}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText('tool_name', selectedTool.name)}
                        className="shrink-0 text-xs text-muted-ink hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === 'tool_name' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedId === 'tool_name' ? __t('skopiowano-qkqmur') : __t('kopiuj-nazwe-nc1a5e')}</span>
                      </button>
                      <button
                        type="button"
                        data-copy-link="tool"
                        onClick={() =>
                          void handleCopyText(
                            'tool_link',
                            toolDeepLinkUrl(selectedTool.name, window.location.origin, window.location.pathname),
                          )
                        }
                        className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 text-xs text-muted-ink hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
                      >
                        {copiedId === 'tool_link' ? <Check className="w-3 h-3" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                        <span>{copiedId === 'tool_link' ? __t('r352.copiedLink') : __t('r352.copyLink')}</span>
                      </button>
                    </div>
                    <p className="text-xs text-muted-ink mt-1 font-mono tabular-nums">
                      {__t('grupa-a33u5q')}{' '}
                      {selectedTool.isBridgedNative
                        ? 'mcp_bridge'
                        : selectedTool.isMacroTool
                          ? 'optimization_journal'
                          : (toolGroupMap.get(selectedTool.name) ?? 'other')}{' '}
                      {__t('polityka-c4jlx7')}{' '}{selectedTool.policy?.action ?? 'allow'} {__t('ryzyko-afwyn2')}{' '}
                      {selectedTool.policy?.riskLevel ?? 'low'} {__t('koszt-schematu-wcme5v')}{' '}{selectedTool.estimatedSchemaTokens ?? 0} tok
                      {selectedTool.stats
                        ? __t('telemetria-0-wyw-1-bledow-hly700', { 0: selectedTool.stats.calls, 1: selectedTool.stats.errors, 2: selectedTool.stats.p50Ms })
                        : __t('brak-zarejestrowanych-wywolan-xv81re')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!selectedTool.isHealed && (
                      <button
                        type="button"
                        disabled={healBusy}
                        onClick={() => void handleHealSelectedTool()}
                        className="inline-flex max-w-full items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-accent/50 text-ink hover:bg-accent-soft whitespace-normal text-left sm:whitespace-nowrap cursor-pointer"
                      >
                        <Wrench className="w-3 h-3" />
                        <span>{healBusy ? __t('r130.enriching') : __t('wzbogac-docstring-when-params-recovery-shfvdn')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate('approvals')}
                      className="text-xs text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {__t('edytuj-w-bramce-zgod-c3w225')}</button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-ink">
                      {__t('aktywny-opis-operacyjny-przekazywany-do-xap411')}</p>
                    {selectedTool.isHealed && (
                      <span className="text-xs font-mono text-ok">
                        {__t('aktywny-kontrakt-when-params-recovery-t8mnvk')}</span>
                    )}
                  </div>
                  <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap">
                    {selectedTool.description}
                  </p>
                  {selectedTool.isHealed && selectedTool.originalDescription && (
                    <p className="text-xs text-muted-ink font-mono">
                      {__t('oryginalny-opis-przed-wzbogaceniem-g15kkm')}{' '}{selectedTool.originalDescription}
                    </p>
                  )}
                </div>

                <div>
                  <p className="text-xs font-medium text-ink mb-1.5">{__t('schemat-wejsciowy-json-schema-1uht2q')}</p>
                  <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-48">
                    {JSON.stringify(selectedTool.inputSchema ?? {}, null, 2)}
                  </pre>
                </div>

                <div>
                  <p className="text-xs font-medium text-ink mb-1.5">{__t('schemat-wyjsciowy-json-schema-p3out')}</p>
                  {outputSchemaPreview(selectedTool) ? (
                    <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-48">
                      {outputSchemaPreview(selectedTool)}
                    </pre>
                  ) : (
                    <p className="text-xs text-muted-ink">{__t('brak-schematu-wyjsciowego-p3none')}</p>
                  )}
                </div>

                <div className="pt-3 border-t border-line space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="tool-args-json" className="text-xs font-medium text-ink">
                      {__t('argumenty-wywolania-json-7nwtex')}</label>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <button
                        type="button"
                        onClick={() => setArgsJson(buildTemplateFromSchema(selectedTool.inputSchema, false))}
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        {__t('wypelnij-wszystkie-pola-ze-schematu-rrjeor')}{' '}</button>
                      <label className="inline-flex max-w-full min-h-6 min-w-0 items-start gap-1.5 py-0.5 text-xs text-muted-ink cursor-pointer">
                        <input aria-label={__t('argumenty-wywolania-json-7nwtex')}
                          type="checkbox"
                          checked={bypassGate}
                          onChange={(e) => setBypassGate(e.target.checked)}
                          className="mt-0.5 shrink-0"
                        />
                        <span className="min-w-0">{__t('tryb-administratora-pomin-bramke-zgod-hamcue')}</span>
                      </label>
                    </div>
                  </div>
                  <textarea
                    id="tool-args-json"
                    rows={5}
                    value={argsJson}
                    onChange={(e) => setArgsJson(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={runBusy}
                      onClick={() => void handleRunTool()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{runBusy ? __t('wykonywanie-nx9y64') : __t('uruchom-0-heofss', { 0: selectedTool.name })}</span>
                    </button>
                  </div>

                  {runResult && (
                    <div className="space-y-2 pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-mono tabular-nums text-muted-ink">
                          {__t('wynik-eovhch')}{' '}
                          <span className={runResult.isError ? 'text-danger font-semibold' : 'text-ok font-semibold'}>
                            {runResult.isError ? __t('blad-ca2yz0') : __t('sukces-rx1qln')}
                          </span>{' '}
                          {__t('czas-ll12uv')}{' '}{runResult.durationMs} ms
                          {runResult.sessionId ? __t('sesja-0-sjwzrs', { 0: runResult.sessionId }) : ''}
                          {runResult.traceId ? __t('slad-0-839q8t', { 0: runResult.traceId }) : ''}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {runResult.approvalRequiredId && (
                            <button
                              type="button"
                              onClick={() => onNavigate('approvals', runResult.approvalRequiredId ?? undefined)}
                              className="px-2.5 py-1 text-xs rounded border border-warn/60 text-ink hover:bg-warn-soft whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {__t('otworz-wniosek-nakqx2')}{' '}{runResult.approvalRequiredId} {__t('w-bramce-zgod-76xb3s')}{' '}</button>
                          )}
                          {runResult.isError && (
                            <button
                              type="button"
                              disabled={diagBusy}
                              onClick={() => void handleDiagnoseToolError()}
                              className="px-2.5 py-1 text-xs rounded border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {diagBusy ? __t('r130.diagnosing') : __t('diagnozuj-blad-playbook-samonaprawy-8a0fh1')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEvidenceModal({
                                title: __t('dowod-wywolania-narzedzia-0-p8pje9', { 0: selectedTool.name }),
                                sessionId: runResult.sessionId ?? 'operator',
                                traceId: runResult.traceId ?? null,
                                tool: selectedTool.name,
                                status: runResult.isError ? 'error' : 'ok',
                                durationMs: runResult.durationMs,
                                argsText: argsJson,
                                rawOutputOrExcerpt: runResult.output,
                                artifactId: extractArtifactIdsFromText(runResult.output)[0] ?? null,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{__t('pelny-dowod-artefakt-sha-256-20cqc7')}</span>
                          </button>
                        </div>
                      </div>
                      {runError && (
                        <div
                          data-testid="tool-error-card"
                          className="p-3 rounded-md border border-danger/40 bg-danger-soft space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-danger text-on-accent text-micro font-mono font-semibold uppercase tracking-wide">
                              {runError.code}
                            </span>
                            <span className="text-xs font-semibold text-danger">{__t('narzedzie-odmowilo-wykonania-l0bt6s')}</span>
                          </div>
                          <p className="text-xs text-ink break-words">{runError.message}</p>
                          {runErrorNote && <p className="text-xs text-ink break-words">{runErrorNote}</p>}
                          {runError.hint && (
                            <p className="text-xs text-ink break-words">
                              <span className="font-semibold">{__t('co-dalej-srey8x')}</span>
                              {runError.hint}
                            </p>
                          )}
                        </div>
                      )}
                      {runError ? (
                        <details className="rounded-md bg-raised text-ink">
                          <summary className="px-3 py-2 text-xs font-mono cursor-pointer select-none">
                            {__t('surowa-odpowiedz-json-tof94i')}</summary>
                          <pre tabIndex={0} className="px-3 pb-3 text-xs font-mono overflow-x-auto max-h-64 whitespace-pre-wrap break-all">
                            {runResult.output}
                          </pre>
                        </details>
                      ) : (
                        <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-64 whitespace-pre-wrap break-all">
                          {runResult.output}
                        </pre>
                      )}

                      {inlineDiagnosis && (
                        <div className="p-3.5 rounded-md bg-raised border border-line space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">
                              {__t('playbook-samonaprawy-y4nduw')}{inlineDiagnosis.category} {__t('oszczednosc-a01gxt')}{' '}{inlineDiagnosis.estimatedTurnsSaved} {__t('tur-l631sr')}{' '}</span>
                            <span className="font-mono text-accent">
                              {__t('zalecane-nastepne-narzedzie-dxi8k6')}{' '}{inlineDiagnosis.suggestedNextTool}
                            </span>
                          </div>
                          <p className="text-ink">{inlineDiagnosis.rootCauseSummary}</p>
                          <ol className="list-decimal list-inside space-y-1 text-ink">
                            {inlineDiagnosis.recoveryPlaybookSteps.map((step, idx) => (
                              <li key={idx}>{step}</li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Recent Per-Tool Execution Traces */}
                <div className="pt-3 border-t border-line space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-ink">
                      {__t('ostatnie-slady-wykonania-w-tracestore-tllos9')}{(selectedTool.recentTraces ?? []).length})
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigate('reflections')}
                      className="text-xs text-accent hover:underline cursor-pointer"
                    >
                      {__t('otworz-pelny-rejestr-sladow-kcbqgv')}</button>
                  </div>
                  {(selectedTool.recentTraces ?? []).length === 0 ? (
                    <p className="text-xs text-muted-ink">
                      {__t('brak-zarejestrowanych-wywolan-tego-narzedzia-erg6ul')}</p>
                  ) : (
                    <div className="divide-y divide-line border border-line rounded-md">
                      {(selectedTool.recentTraces ?? []).map((tr) => (
                        <div
                          key={tr.id}
                          className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <div className="min-w-0 flex-1">
                            <span className={tr.status === 'error' ? 'text-danger font-semibold' : 'text-ok'}>
                              {tr.status}
                            </span>{' '}
                            · <span>{tr.id}</span> · <span>{tr.sessionId}</span> ·{' '}
                            <span className="text-muted-ink">{tr.durationMs ?? 0} ms</span>
                            {tr.error && <span className="text-danger ml-2 truncate">{tr.error}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setEvidenceModal({
                                title: __t('slad-wykonania-narzedzia-0-8xijah', { 0: tr.tool ?? selectedTool.name }),
                                sessionId: tr.sessionId,
                                traceId: tr.id,
                                trace: tr,
                                tool: tr.tool ?? selectedTool.name,
                                status: tr.status,
                                durationMs: tr.durationMs ?? null,
                                argsText: tr.args ?? null,
                                errorText: tr.error ?? null,
                              })
                            }
                            className="px-2 py-1 text-xs rounded border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {__t('dowod-zx5yum')}</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'bridge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Connected Bridge Servers + Register Form */}
          <div className="lg:col-span-5 space-y-6">
            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-line">
                <h3 className="text-sm font-semibold">{__t('zarejestrowane-zewnetrzne-serwery-mcp-9q3h7c')}</h3>
                <p className="text-xs text-muted-ink">
                  {__t('poswiadczenia-pobierane-sa-wylacznie-z-2ckvyv')}</p>
              </div>
              {bridgeServers.length === 0 ? (
                <div className="p-5 text-xs text-muted-ink">
                  {__t('nie-podpieto-jeszcze-zadnego-zewnetrznego-xkrsj2')}</div>
              ) : (
                <div className="divide-y divide-line">
                  {bridgeServers.map((srv) => (
                    <div
                      key={srv.id}
                      onClick={() => setSelectedBridgeServerId(srv.id)}
                      className={`px-5 py-3.5 cursor-pointer transition-colors ${
                        selectedBridgeServerId === srv.id
                          ? 'bg-accent-soft/70'
                          : 'hover:bg-raised'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{srv.name}</span>
                        <span
                          className={`text-xs font-mono ${
                            srv.pinStatus === 'drift_detected'
                              ? 'text-danger font-semibold'
                              : srv.enabled
                                ? 'text-ok'
                                : 'text-muted-ink'
                          }`}
                        >
                          {srv.pinStatus === 'drift_detected'
                            ? __t('kwarantanna-dryf-sha-256-a98o3j')
                            : srv.enabled
                              ? __t('aktywny-tu7p0i')
                              : __t('wstrzymany-0exgjr')}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-muted-ink truncate mt-0.5">
                        {srv.transport} · {srv.url || `${srv.command} ${srv.args.join(' ')}`}
                      </p>
                      <p className="text-xs text-muted-ink font-mono tabular-nums mt-0.5">
                        {__t('narzedzia-b1huiz')}{' '}{srv.tools.length} · Pin:{' '}
                        {srv.pinStatus === 'drift_detected'
                          ? __t('dryf-0-0ahqd5', { 0: srv.driftEvents?.length ?? 0 })
                          : srv.pinStatus === 'pinned'
                            ? `SHA-256 ${srv.pinnedFingerprint?.slice(0, 8) ?? ''}`
                            : __t('brak-vgti7p')}{' '}
                        · Sync: {formatTimestamp(srv.lastSyncAt)}
                      </p>
                      {srv.lastError && <p className="text-xs text-danger mt-1 break-words">{srv.lastError}</p>}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Add External Server Form */}
            <form
              onSubmit={(e) => void handleAddBridge(e)}
              className="bg-surface border border-line rounded-lg p-5 space-y-3"
            >
              <h3 className="text-sm font-semibold">{__t('podlacz-zewnetrzny-serwer-mcp-a360yc')}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bridge-name" className="block text-xs text-ink mb-1">
                    {__t('nazwa-serwera-beqp7x')}</label>
                  <input aria-label={__t('nazwa-serwera-beqp7x')}
                    id="bridge-name"
                    required
                    value={bridgeName}
                    onChange={(e) => setBridgeName(e.target.value)}
                    placeholder={__t('np-github-mcp-l6ncrm')}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label htmlFor="bridge-transport" className="block text-xs text-ink mb-1">
                    {__t('transport-13o52q')}</label>
                  <select
                    id="bridge-transport"
                    value={bridgeTransport}
                    onChange={(e) => setBridgeTransport(e.target.value as typeof bridgeTransport)}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  >
                    <option value="streamable-http">streamable-http</option>
                    <option value="sse">sse</option>
                    <option value="stdio">stdio</option>
                  </select>
                </div>
              </div>

              {bridgeTransport === 'stdio' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="bridge-cmd" className="block text-xs text-ink mb-1">
                      {__t('program-node-npx-uvx-python3-uzh62q')}</label>
                    <input
                      id="bridge-cmd"
                      required
                      value={bridgeCommand}
                      onChange={(e) => setBridgeCommand(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                    />
                  </div>
                  <div>
                    <label htmlFor="bridge-args" className="block text-xs text-ink mb-1">
                      {__t('argumenty-cli-umwtvv')}</label>
                    <input aria-label={__t('argumenty-cli-umwtvv')}
                      id="bridge-args"
                      value={bridgeArgsText}
                      onChange={(e) => setBridgeArgsText(e.target.value)}
                      placeholder="-y @modelcontextprotocol/server-..."
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="bridge-url" className="block text-xs text-ink mb-1">
                    {__t('adres-url-endpointu-mcp-https-rayzrb')}</label>
                  <input aria-label={__t('adres-url-endpointu-mcp-https-rayzrb')}
                    id="bridge-url"
                    required
                    type="url"
                    value={bridgeUrl}
                    onChange={(e) => setBridgeUrl(e.target.value)}
                    placeholder="https://mcp.example.com/mcp"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bridge-secret" className="block text-xs text-ink mb-1">
                    {__t('nazwa-sekretu-ze-skarbca-opcjonalnie-touiky')}</label>
                  <input aria-label={__t('nazwa-sekretu-ze-skarbca-opcjonalnie-touiky')}
                    id="bridge-secret"
                    value={bridgeSecretName}
                    onChange={(e) => setBridgeSecretName(e.target.value)}
                    placeholder={__t('r130.example', { example: 'github-mcp-token' })}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
                {bridgeTransport === 'stdio' && (
                  <div>
                    <label htmlFor="bridge-envvar" className="block text-xs text-ink mb-1">
                      {__t('nazwa-zmiennej-env-dla-sekretu-qne0f5')}</label>
                    <input aria-label={__t('nazwa-zmiennej-env-dla-sekretu-qne0f5')}
                      id="bridge-envvar"
                      value={bridgeEnvVarName}
                      onChange={(e) => setBridgeEnvVarName(e.target.value)}
                      placeholder={__t('r130.example', { example: 'GITHUB_TOKEN' })}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                    />
                  </div>
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={bridgeExposeNative}
                  onChange={(e) => setBridgeExposeNative(e.target.checked)}
                />
                <span>{__t('montuj-odkryte-narzedzia-bezposrednio-jako-vfxz0l')}</span>
              </label>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('access')}
                  className="text-xs text-accent hover:underline cursor-pointer"
                >
                  {__t('zarzadzaj-sekretami-j9ehp3')}</button>
                <button
                  type="submit"
                  disabled={bridgeBusy === 'add'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{bridgeBusy === 'add' ? __t('laczenie-optji7') : __t('dodaj-i-synchronizuj-9z5jtg')}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right: Selected Bridged Server Details & Call Bench */}
          <section className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
            {!selectedBridge ? (
              <div className="text-xs text-muted-ink flex items-center gap-2">
                <Unplug className="w-4 h-4 shrink-0" />
                <span>{__t('wybierz-podlaczony-serwer-mcp-aby-ue54ah')}</span>
              </div>
            ) : (
              <>
                <div className="pb-3 border-b border-line flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold">{selectedBridge.name}</h3>
                    <p className="text-xs font-mono text-muted-ink">
                      ID: {selectedBridge.id} · {selectedBridge.transport} {__t('sekret-43p5pc')}{' '}{selectedBridge.secretName ?? __t('brak-vgti7p')}
                    </p>
                    <p className="text-xs font-mono tabular-nums mt-1 flex items-center gap-1.5">
                      {selectedBridge.pinStatus === 'drift_detected' ? (
                        <>
                          <ShieldAlert className="w-3.5 h-3.5 text-danger shrink-0" />
                          <span className="text-danger font-semibold">
                            {__t('kwarantanna-ochrona-tool-poisoning-wywolania-p0908j')}</span>
                        </>
                      ) : selectedBridge.pinStatus === 'pinned' ? (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5 text-ok shrink-0" />
                          <span className="text-ok">
                            {__t('przypiety-sha-256-5712ll')}{' '}{selectedBridge.pinnedFingerprint?.slice(0, 14) ?? '—'} ·{' '}
                            {formatTimestamp(selectedBridge.pinnedAt ?? null)}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-ink">
                          {__t('status-pinowania-sha-256-oczekuje-6dsgb9')}</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={bridgeBusy === selectedBridge.id}
                      onClick={() =>
                        void handlePatchBridge(selectedBridge, {
                          exposeNativeTools: !selectedBridge.exposeNativeTools,
                        })
                      }
                      className={`px-3 py-1.5 text-xs rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedBridge.exposeNativeTools
                          ? 'border-accent/60 bg-accent-soft text-accent'
                          : 'border-line hover:bg-raised'
                      }`}
                    >
                      {selectedBridge.exposeNativeTools ? __t('montowanie-bridge-wl-sa7s3k') : __t('montuj-jako-bridge-9yerq1')}
                    </button>
                    <button
                      type="button"
                      disabled={bridgeBusy === selectedBridge.id}
                      onClick={() => void handleSyncBridge(selectedBridge.id)}
                      className="px-3 py-1.5 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {__t('synchronizuj-narzedzia-t6rs89')}</button>
                    <button
                      type="button"
                      disabled={bridgeBusy === selectedBridge.id}
                      onClick={() => void handlePatchBridge(selectedBridge, { enabled: !selectedBridge.enabled })}
                      className="px-3 py-1.5 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {selectedBridge.enabled ? __t('wstrzymaj-e6tk7s') : __t('aktywuj-0srsdc')}
                    </button>
                    {confirmDeleteId === selectedBridge.id ? (
                      <button
                        type="button"
                        disabled={bridgeBusy === selectedBridge.id}
                        onClick={() => void handleDeleteBridge(selectedBridge.id)}
                        className="px-3 py-1.5 text-xs rounded-md bg-danger text-on-accent hover:bg-danger whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {__t('potwierdz-usuniecie-5ag4nd')}</button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedBridge.id)}
                        className="p-1.5 rounded-md border border-line text-ink hover:bg-danger-soft cursor-pointer"
                        aria-label={__t('usun-serwer-c5g6sk')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {selectedBridge.pinStatus === 'drift_detected' && (
                  <div
                    role="alert"
                    className="p-4 rounded-md bg-danger-soft/80 border border-danger space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-danger">
                          {__t('wykryto-nieautoryzowana-zmiane-definicji-narzedz-jbvc1n')}</p>
                        <p className="text-xs text-ink">
                          {__t('wywolania-tego-serwera-wyszukiwanie-w-z6yb03')}</p>
                      </div>
                      <button
                        type="button"
                        disabled={bridgeBusy === selectedBridge.id}
                        onClick={() => void handleRepinBridge(selectedBridge.id)}
                        className="px-3.5 py-2 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {bridgeBusy === selectedBridge.id ? __t('zatwierdzanie-zfin3m') : __t('zatwierdz-nowe-hashe-re-pin-qq3bkf')}
                      </button>
                    </div>
                    {(selectedBridge.driftEvents ?? []).length > 0 && (
                      <div className="divide-y divide-danger-soft border-t border-danger-soft pt-2 space-y-2">
                        {(selectedBridge.driftEvents ?? []).map((ev) => (
                          <div key={`${ev.toolName}-${ev.kind}`} className="pt-2 first:pt-0 text-xs space-y-0.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                              <span className="font-semibold text-ink">
                                {ev.toolName} ·{' '}
                                {ev.kind === 'modified'
                                  ? __t('zmodyfikowane-pcmwno')
                                  : ev.kind === 'added'
                                    ? __t('dodane-0ganrq')
                                    : __t('usuniete-5d5f5g')}
                              </span>
                              <span className="text-ink tabular-nums">
                                {ev.oldHash ? ev.oldHash.slice(0, 10) : __t('brak-vgti7p')} → {ev.newHash ? ev.newHash.slice(0, 10) : __t('brak-vgti7p')}
                              </span>
                            </div>
                            {ev.oldDescription && ev.oldDescription !== ev.newDescription && (
                              <p className="text-ink break-words">
                                {__t('poprzedni-opis-17lfq3')}{' '}{ev.oldDescription}
                              </p>
                            )}
                            {ev.newDescription && (
                              <p className="text-danger break-words">
                                {__t('nowy-opis-u57ht5')}{' '}{ev.newDescription}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-medium text-ink">
                    {__t('odkryte-narzedzia-8quy8x')}{selectedBridge.tools.length})
                  </p>
                  {selectedBridge.tools.length === 0 ? (
                    <p className="text-xs text-muted-ink">
                      {__t('brak-odkrytych-narzedzi-kliknij-synchronizuj-hkhz2z')}</p>
                  ) : (
                    <div className="divide-y divide-line border border-line rounded-md max-h-56 overflow-y-auto">
                      {selectedBridge.tools.map((t) => (
                        <button
                          key={t.name}
                          type="button"
                          onClick={() => {
                            setBridgeToolName(t.name)
                            setBridgeToolArgsJson(buildTemplateFromSchema(t.inputSchema, false))
                            setBridgeCallOutcome(null)
                          }}
                          className={`w-full px-3 py-2 text-left cursor-pointer ${
                            bridgeToolName === t.name
                              ? 'bg-accent-soft/70'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-mono font-medium truncate" title={t.name}>{t.name}</p>
                            {t.schemaHash && (
                              <span className="text-micro font-mono tabular-nums text-muted-ink shrink-0">
                                sha256:{t.schemaHash.slice(0, 10)}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-ink truncate">{t.description || __t('brak-opisu-8umj87')}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {selectedBridgedToolMeta?.inputSchema && (
                  <div>
                    <p className="text-xs font-medium text-ink mb-1.5">
                      {__t('schemat-wybranego-narzedzia-6hm6ka')}{selectedBridgedToolMeta.name})
                    </p>
                    <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-40">
                      {JSON.stringify(selectedBridgedToolMeta.inputSchema, null, 2)}
                    </pre>
                  </div>
                )}

                <div className="pt-3 border-t border-line space-y-2.5">
                  <p className="text-xs font-medium text-ink">
                    {__t('wywolanie-narzedzia-przez-mostek-z-cwvq18')}</p>
                  <input aria-label={__t('usun-serwer-c5g6sk')}
                    type="text"
                    value={bridgeToolName}
                    onChange={(e) => setBridgeToolName(e.target.value)}
                    placeholder={__t('nazwa-zewnetrznego-narzedzia-ep7wfe')}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                  <textarea
                    rows={4}
                    value={bridgeToolArgsJson}
                    onChange={(e) => setBridgeToolArgsJson(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                  <button
                    type="button"
                    disabled={
                      bridgeBusy === 'call' ||
                      !bridgeToolName.trim() ||
                      selectedBridge.pinStatus === 'drift_detected'
                    }
                    onClick={() => void handleCallBridgedTool()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {selectedBridge.pinStatus === 'drift_detected'
                        ? __t('zablokowane-kwarantanna-sha-256-lx4cb9')
                        : bridgeBusy === 'call'
                          ? __t('wywolywanie-5ehqdw')
                          : __t('wywolaj-narzedzie-jjf0k8')}
                    </span>
                  </button>
                  {bridgeCallOutcome && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-mono tabular-nums text-muted-ink">
                          {__t('status-k6dje7')}{' '}
                          <span className={bridgeCallOutcome.isError ? 'text-danger font-semibold' : 'text-ok font-semibold'}>
                            {bridgeCallOutcome.isError ? __t('blad-ca2yz0') : __t('sukces-rx1qln')}
                          </span>
                          {bridgeCallOutcome.durationMs !== undefined ? __t('czas-0-ms-9drio1', { 0: bridgeCallOutcome.durationMs }) : ''}
                          {bridgeCallOutcome.traceId ? __t('slad-0-839q8t', { 0: bridgeCallOutcome.traceId }) : ''}
                          {bridgeCallOutcome.artifactId ? __t('przelano-do-0-ilyft8', { 0: bridgeCallOutcome.artifactId }) : ''}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setEvidenceModal({
                              title: __t('dowod-mostka-mcp-0-1-skrt4q', { 0: selectedBridge.name, 1: bridgeToolName }),
                              sessionId: bridgeCallOutcome.sessionId ?? 'bridge',
                              traceId: bridgeCallOutcome.traceId ?? null,
                              tool: `bridge:${selectedBridge.name}:${bridgeToolName}`,
                              status: bridgeCallOutcome.isError ? 'error' : 'ok',
                              durationMs: bridgeCallOutcome.durationMs ?? null,
                              argsText: bridgeToolArgsJson,
                              rawOutputOrExcerpt: bridgeCallOutcome.text,
                              artifactId:
                                bridgeCallOutcome.artifactId ??
                                extractArtifactIdsFromText(bridgeCallOutcome.text)[0] ??
                                null,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{__t('pelny-dowod-artefakt-sha-256-20cqc7')}</span>
                        </button>
                      </div>
                      <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-56 whitespace-pre-wrap break-all">
                        {bridgeCallOutcome.text}
                      </pre>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'resources' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: MCP Resources & Resource Templates Inspector */}
          <section className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-accent shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold">{__t('zasoby-mcp-resources-list-templates-zxoqgn')}</h3>
                  <p className="text-xs text-muted-ink font-mono tabular-nums">
                    {__t('statyczne-aw2sjo')}{' '}{resources.length} {__t('szablony-uri-depieg')}{' '}{resourceTemplates.length}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadExplorer()}
                className="px-3 py-1.5 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
              >
                {__t('odswiez-rx68qi')}</button>
            </div>

            {explorerLoading && resources.length === 0 ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 rounded bg-raised animate-pulse" />
                ))}
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-ink">
                      {__t('zarejestrowane-zasoby-i-szablony-uri-9mz7vq')}</p>
                    <input
                      type="text"
                      value={resourceSearch}
                      onChange={(e) => setResourceSearch(e.target.value)}
                      placeholder={__t('filtruj-uri-lub-opis-rlcvwr')}
                      className="w-48 px-2.5 py-1 text-xs rounded-md bg-raised border border-line"
                    />
                  </div>
                  {(() => {
                    const q = resourceSearch.trim().toLowerCase()
                    const visibleResources = q
                      ? resources.filter(
                          (r) =>
                            r.uri.toLowerCase().includes(q) ||
                            (r.title ?? '').toLowerCase().includes(q) ||
                            (r.description ?? '').toLowerCase().includes(q),
                        )
                      : resources
                    const visibleTemplates = q
                      ? resourceTemplates.filter(
                          (t) =>
                            t.uriTemplate.toLowerCase().includes(q) ||
                            (t.title ?? '').toLowerCase().includes(q) ||
                            (t.description ?? '').toLowerCase().includes(q),
                        )
                      : resourceTemplates
                    return (
                      <div className="divide-y divide-line border border-line rounded-md max-h-60 overflow-y-auto">
                        {visibleResources.map((r) => (
                          <button
                            key={r.uri}
                            type="button"
                            onClick={() => {
                              setActiveTemplateUri(null)
                              setTemplateParamValues({})
                              void handleReadResource(r.uri)
                            }}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-raised cursor-pointer"
                          >
                            <p className="text-xs font-mono font-semibold truncate">{r.uri}</p>
                            <p className="text-xs text-muted-ink truncate mt-0.5">
                              {r.title || r.name} · {r.mimeType ?? 'text/plain'}
                            </p>
                          </button>
                        ))}
                        {visibleTemplates.map((tmpl) => (
                          <button
                            key={tmpl.uriTemplate}
                            type="button"
                            onClick={() => handleSelectResourceTemplate(tmpl)}
                            className={`w-full px-3.5 py-2.5 text-left cursor-pointer ${
                              activeTemplateUri === tmpl.uriTemplate
                                ? 'bg-accent-soft/70'
                                : 'hover:bg-raised'
                            }`}
                          >
                            <p className="text-xs font-mono font-semibold truncate text-accent">
                              {tmpl.uriTemplate}
                            </p>
                            <p className="text-xs text-muted-ink truncate mt-0.5">
                              {__t('szablon-uri-3qqhaz')}{' '}{tmpl.title || tmpl.name} · {tmpl.mimeType ?? 'application/json'}
                            </p>
                          </button>
                        ))}
                        {visibleResources.length === 0 && visibleTemplates.length === 0 && (
                          <p className="p-4 text-xs text-muted-ink">
                            {q ? __t('brak-zasobow-pasujacych-do-filtra-7iuur4') : __t('brak-zarejestrowanych-zasobow-mcp-e4d6hl')}
                          </p>
                        )}
                      </div>
                    )
                  })()}
                </div>

                {activeTemplateUri && extractUriTemplateParams(activeTemplateUri).length > 0 && (
                  <div className="p-3 rounded-md bg-raised border border-line space-y-2">
                    <p className="text-xs font-medium text-ink">
                      {__t('parametry-szablonu-uri-kt22e6')}{activeTemplateUri})
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {extractUriTemplateParams(activeTemplateUri).map((paramName) => (
                        <div key={paramName}>
                          <label
                            htmlFor={`uri-tmpl-param-${paramName}`}
                            className="block text-xs font-mono text-muted-ink mb-1"
                          >
                            {`{${paramName}}`}
                          </label>
                          <input
                            id={`uri-tmpl-param-${paramName}`}
                            type="text"
                            value={templateParamValues[paramName] ?? ''}
                            onChange={(e) => handleUpdateTemplateParam(paramName, e.target.value)}
                            placeholder={__t('wartosc-dla-0-fgofh5', { 0: paramName })}
                            className="w-full px-2.5 py-1 text-xs font-mono rounded bg-surface border border-line"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2 pt-2 border-t border-line">
                  <label htmlFor="mcp-resource-uri" className="block text-xs font-medium text-ink">
                    {__t('odczytaj-zasob-po-uri-resources-lsrhw2')}</label>
                  <div className="flex gap-2">
                    <input aria-label={__t('odczytaj-zasob-po-uri-resources-lsrhw2')}
                      id="mcp-resource-uri"
                      type="text"
                      value={resourceUriInput}
                      onChange={(e) => setResourceUriInput(e.target.value)}
                      placeholder={__t('np-agentenv-manual-lub-agentenv-kl104x')}
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                    />
                    <button
                      type="button"
                      disabled={resourceReadBusy || !resourceUriInput.trim()}
                      onClick={() => void handleReadResource()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      <span>{resourceReadBusy ? __t('odczyt-iexxis') : __t('czytaj-uri-n67siw')}</span>
                    </button>
                  </div>
                </div>

                {resourceReadResult && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-muted-ink truncate">
                        {resourceReadResult.uri}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            'resource',
                            resourceReadResult.contents.map((c) => c.text ?? '').join('\n'),
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedId === 'resource' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === 'resource' ? __t('skopiowano-qkqmur') : __t('kopiuj-wvoq9f')}
                      </button>
                    </div>
                    <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-80 whitespace-pre-wrap break-words">
                      {resourceReadResult.contents.map((c) => c.text ?? JSON.stringify(c, null, 2)).join('\n\n')}
                    </pre>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Right: MCP Prompts Inspector & Live Briefing Renderer */}
          <section className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-line">
              <MessageSquareText className="w-4 h-4 text-accent shrink-0" />
              <div>
                <h3 className="text-sm font-semibold">{__t('prompty-mcp-prompts-list-prompts-hh8ozz')}</h3>
                <p className="text-xs text-muted-ink font-mono tabular-nums">
                  {__t('zarejestrowane-prompty-serwerowe-tbzwgl')}{' '}{prompts.length}
                </p>
              </div>
            </div>

            {prompts.length === 0 ? (
              <p className="text-xs text-muted-ink">
                {explorerLoading ? __t('ladowanie-promptow-mcp-52rejg') : __t('brak-zarejestrowanych-promptow-mcp-dfn6lm')}
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <label htmlFor="mcp-prompt-select" className="block text-xs font-medium text-ink">
                    {__t('wybierz-prompt-mcp-us9mtv')}</label>
                  <select aria-label={__t('wybierz-prompt-mcp-us9mtv')}
                    id="mcp-prompt-select"
                    value={selectedPromptName}
                    onChange={(e) => {
                      setSelectedPromptName(e.target.value)
                      setPromptArgValues({})
                      setPromptRenderResult(null)
                    }}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  >
                    {prompts.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name} — {p.title || p.description || 'MCP prompt'}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedPrompt && (
                  <div className="space-y-3">
                    <p className="text-xs text-ink leading-relaxed">
                      {selectedPrompt.description || __t('brak-opisu-promptu-ycr3oc')}
                    </p>

                    {(selectedPrompt.arguments ?? []).length > 0 && (
                      <div className="space-y-2.5 pt-2 border-t border-line">
                        <p className="text-xs font-medium text-ink">{__t('argumenty-promptu-htfl88')}</p>
                        {(selectedPrompt.arguments ?? []).map((arg) => (
                          <div key={arg.name}>
                            <label
                              htmlFor={`prompt-arg-${arg.name}`}
                              className="block text-xs text-ink mb-1 font-mono"
                            >
                              {arg.name}
                              {arg.required ? ' *' : ''}
                              {arg.description ? (
                                <span className="font-sans text-muted-ink"> — {arg.description}</span>
                              ) : null}
                            </label>
                            <input
                              id={`prompt-arg-${arg.name}`}
                              type="text"
                              value={promptArgValues[arg.name] ?? ''}
                              onChange={(e) =>
                                setPromptArgValues((prev) => ({ ...prev, [arg.name]: e.target.value }))
                              }
                              className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={promptRenderBusy}
                      onClick={() => void handleRenderPrompt()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{promptRenderBusy ? __t('r130.rendering') : __t('renderuj-prompt-0-1r1w0q', { 0: selectedPrompt.name })}</span>
                    </button>
                  </div>
                )}

                {promptRenderResult && (
                  <div className="space-y-2 pt-2 border-t border-line">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-muted-ink">
                        {__t('wyrenderowano-1q2f0l')}{' '}{promptRenderResult.name} ({promptRenderResult.messages.length} {__t('wiadomosci-u3qwzp')}{' '}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            'prompt',
                            promptRenderResult.messages.map((m) => m.content?.text ?? '').join('\n\n'),
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedId === 'prompt' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === 'prompt' ? __t('skopiowano-qkqmur') : __t('kopiuj-tresc-j0gvwo')}
                      </button>
                    </div>
                    <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-80 whitespace-pre-wrap break-words">
                      {promptRenderResult.messages
                        .map((m) => `[${m.role}]\n${m.content?.text ?? JSON.stringify(m.content)}`)
                        .join('\n\n')}
                    </pre>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'universal_registry' && !registryError && (
        <div className="space-y-4">
          <div className="bg-surface border border-line rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {__t('mcp-universal-registry-centralny-hub-b31wlx')}</h3>
              <p className="text-xs text-muted-ink mt-0.5">
                {__t('przegladaj-zweryfikowane-narzedzia-i-skille-ls7gz7')}</p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="catalog-ureg-target-agent" className="text-xs font-medium text-ink">
                {__t('docelowy-agent-pull-fbsf6o')}</label>
              {uregAgents.length ? (
                <select
                  id="catalog-ureg-target-agent"
                  value={uregTargetAgentId}
                  onChange={e => setUregTargetAgentId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line font-mono"
                >
                  <option value="" disabled>—</option>
                  {uregAgents.map(a => (
                    <option key={a.agentId} value={a.agentId}>{a.agentId} ({a.role})</option>
                  ))}
                </select>
              ) : (
                <input
                  id="catalog-ureg-target-agent"
                  value={uregTargetAgentId}
                  maxLength={80}
                  disabled={registryLoading}
                  onChange={e => setUregTargetAgentId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line font-mono"
                />
              )}
              <button
                type="button"
                onClick={() => onNavigate('coordination-hub')}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                {__t('otworz-pelny-hub-koordynacji-w5i4ca')}</button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 space-y-3">
              {uregEntries.map((item) => (
                <div
                  key={item.id}
                  className="bg-surface border border-line rounded-lg p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-accent/15 text-ink">
                        {item.slug}
                      </span>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-ok/15 text-ink">
                        v{item.semver} ({item.latestVersionId})
                      </span>
                      <span
                        className={`text-xs font-mono px-2 py-0.5 rounded ${
                          item.verificationStatus === 'gold_standard'
                            ? 'bg-warn/15 text-warn font-semibold'
                            : 'bg-ok/15 text-ok'
                        }`}
                      >
                        {item.verificationStatus === 'gold_standard' ? __t('gold-standard-h7g070') : __t('peer-verified-x8b3dz')}
                      </span>
                      <span className="text-xs font-mono text-muted-ink">
                        {__t('rank-yj122v')}{' '}{item.effectivenessRankScore}/100 · Pulls: {item.pullCount ?? 0}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={uregBusySlug !== null || registryLoading}
                        onClick={() => void handleUregVerify(item, 'gold_standard')}
                        className="px-2.5 py-1 text-xs font-medium rounded border border-warn/40 bg-warn/10 text-ink hover:bg-warn/20 disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        {__t('verify-gold-standard-2mac9j')}</button>
                      <button
                        type="button"
                        disabled={!canPull || uregBusySlug !== null}
                        onClick={() => void handleUregPull(item.slug)}
                        className="px-3 py-1 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        {uregBusySlug === item.slug ? 'Pulling…' : `Pull + DAG → ${pullTarget || '—'}`}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-ink">{item.name}</p>
                  <p className="text-xs text-ink">{item.description}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-mono text-muted-ink">
                    <span>{__t('autor-8waw76')}{' '}{item.authorAgentId}</span>
                    <span>·</span>
                    <span>
                      {__t('zaleznosci-dag-x0tdhf')}{' '}
                      {item.requiresSkills.length > 0 ? item.requiresSkills.join(', ') : __t('brak-root-0wamzo')}
                    </span>
                    <span>·</span>
                    <span>{__t('grupy-mcp-ngv64y')}{' '}{item.requiredToolGroups.join(', ')}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-4 space-y-4">
              <div className="bg-surface border border-line rounded-lg p-4 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                  {__t('pakiety-wspolnego-srodowiska-zespolu-y51p3b')}{uregEnvPacks.length})
                </h4>
                {uregEnvPacks.map((pack) => (
                  <div
                    key={pack.id}
                    className="p-3 rounded-md bg-raised border border-line space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        {pack.title}
                      </span>
                      <span className="text-micro font-mono px-1.5 py-0.5 rounded bg-accent/15 text-ink">
                        {pack.resolvedTransitiveSkillSlugs.length} {__t('skilli-dag-nb1qul')}{' '}</span>
                    </div>
                    <p className="text-xs text-muted-ink">{pack.description}</p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-micro font-mono text-muted-ink">
                        SHA-256: {pack.packSha256.slice(0, 12)}…
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`pack-${pack.id}`, pack.cursorMcpJson)}
                        className="text-xs text-accent hover:underline cursor-pointer"
                      >
                        {copiedId === `pack-${pack.id}` ? __t('skopiowano-mcp-json-0bi7dl') : __t('kopiuj-mcp-json-9p5uah')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-surface border border-line rounded-lg p-4 space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                  {__t('ostatnie-pokwitowania-pull-sha-256-x22ccy')}{uregPullReceipts.length})
                </h4>
                {uregPullReceipts.slice(0, 5).map((r) => (
                  <div
                    key={r.id}
                    className="p-2.5 rounded bg-raised border border-line text-xs font-mono space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">
                        {r.skillSlug}@{r.semver}
                      </span>
                      <span className="text-ok">→ {r.targetAgentId}</span>
                    </div>
                    <div className="text-muted-ink truncate">
                      SHA-256: {r.receiptSha256}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'scaffolder' && (
        <McpPluginScaffolderPanel
          onPrefillBridgeRegistration={(draft) => {
            setBridgeName(draft.name)
            setBridgeTransport(draft.transport)
            if (draft.command) setBridgeCommand(draft.command)
            if (draft.args.length > 0) setBridgeArgsText(draft.args.join(' '))
            if (draft.url) setBridgeUrl(draft.url)
            setTab('bridge')
            setFeedback(
              __t('wstepnie-wypelniono-formularz-mostka-mcp-p1u783', { 0: draft.name }),
            )
          }}
        />
      )}
      {tab === 'guards' && <ContextGuardArtifactsPanel refreshSignal={refreshSignal} />}
      {tab === 'booster' && <McpValueBoosterPanel refreshSignal={refreshSignal} />}

      <TechnicalEvidenceModal
        subject={evidenceModal}
        onClose={() => setEvidenceModal(null)}
        onOpenTimeline={(sessionId) => onNavigate('timeline', sessionId)}
      />
    </div>
  )
}

import {
  Activity,
  AppWindow,
  Bell,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Cpu,
  ExternalLink,
  FileJson,
  FolderLock,
  KeyRound,
  Layers,
  Lock,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest } from '../lib/api'
import type {
  Mcp2026AsyncTask,
  Mcp2026CompletionResult,
  Mcp2026ElicitationRequest,
  Mcp2026ProtocolOverviewResponse,
  Mcp2026RootCheckResult,
  McpProtocolLabTab,
  NavSection,
} from '../types'

interface McpProtocolLabViewProps {
  refreshSignal: number
  initialTab?: string | null
  onNavigate?: (section: NavSection, entityId?: string) => void
}

const VALID_TABS: McpProtocolLabTab[] = [
  'tasks',
  'elicitation',
  'structured',
  'oauth',
  'subscriptions',
  'apps',
  'primitives',
]

function normalizeTab(raw?: string | null): McpProtocolLabTab {
  if (raw && VALID_TABS.includes(raw as McpProtocolLabTab)) {
    return raw as McpProtocolLabTab
  }
  return 'tasks'
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function taskStatusBadgeClass(status: Mcp2026AsyncTask['status']): string {
  switch (status) {
    case 'working':
      return 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30'
    case 'input_required':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
    case 'completed':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
    case 'failed':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
    case 'cancelled':
      return 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300 border-zinc-500/30'
  }
}

function elicitationStatusBadgeClass(status: Mcp2026ElicitationRequest['status']): string {
  switch (status) {
    case 'pending':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
    case 'accepted':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
    case 'declined':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
    default:
      return 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300 border-zinc-500/30'
  }
}

export function McpProtocolLabView({ refreshSignal, initialTab, onNavigate }: McpProtocolLabViewProps) {
  const [activeTab, setActiveTab] = useState<McpProtocolLabTab>(() => normalizeTab(initialTab))
  const [data, setData] = useState<Mcp2026ProtocolOverviewResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [banner, setBanner] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  // Tab 1: Tasks state
  const [newTaskTool, setNewTaskTool] = useState('env_overview')
  const [newTaskLabel, setNewTaskLabel] = useState('Asynchroniczny przegląd środowiska (real tool)')
  const [newTaskArgsJson, setNewTaskArgsJson] = useState('{}')
  const [newTaskRequireElicit, setNewTaskRequireElicit] = useState(false)
  const [newTaskElicitMode, setNewTaskElicitMode] = useState<'form' | 'url'>('form')
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | Mcp2026AsyncTask['status']>('all')

  // Tab 2: Elicitation state
  const [formDrafts, setFormDrafts] = useState<Record<string, Record<string, unknown>>>({})
  const [newElicitMode, setNewElicitMode] = useState<'form' | 'url'>('form')
  const [newElicitMessage, setNewElicitMessage] = useState(
    'Zatwierdź parametry okna wdrożeniowego dla bramy policy_deployment_gate.',
  )
  const [newElicitUrl, setNewElicitUrl] = useState('https://auth.example.com/mcp-consent/approval')

  // Tab 3: Structured Outputs state
  const [selectedSchemaTool, setSelectedSchemaTool] = useState('dojo_benchmark_suite')
  const [customPayloadText, setCustomPayloadText] = useState('')
  const [schemaTestResult, setSchemaTestResult] = useState<{
    toolName: string
    structuredContent: Record<string, unknown>
    textFallback: string
    validation: { valid: boolean; errors: string[] }
  } | null>(null)

  // Tab 4: OAuth 2.1 & Stateless Interop state
  const [cimdUrl, setCimdUrl] = useState('https://clients.example.com/mcp-inspector/client-metadata.json')
  const [cimdName, setCimdName] = useState('MCP 2026 Enterprise Inspector')
  const [challengeScope, setChallengeScope] = useState('tasks:write')
  const [challengeResource, setChallengeResource] = useState('')
  const [challengeOutput, setChallengeOutput] = useState<{
    statusCode: number
    wwwAuthenticate: string
    resourceCheck: { ok: boolean; expectedResource?: string; reason?: string; canonicalResource?: string }
  } | null>(null)
  const [discoverProfile, setDiscoverProfile] = useState('gateway')
  const [discoverOutput, setDiscoverOutput] = useState<Record<string, unknown> | null>(null)

  // Tab 5: Subscriptions state
  const [newSubUri, setNewSubUri] = useState('agentenv://fleet/health')
  const [newSubKind, setNewSubKind] = useState<'resource' | 'tools_list' | 'resources_list' | 'prompts_list'>('resource')
  const [emitMethod, setEmitMethod] = useState<
    | 'notifications/resources/updated'
    | 'notifications/tools/list_changed'
    | 'notifications/resources/list_changed'
    | 'notifications/prompts/list_changed'
  >('notifications/tools/list_changed')
  const [emitSummary, setEmitSummary] = useState('Zarejestrowano nowy kontrakt outputSchema w katalogu narzędzi.')

  // Tab 6: MCP Apps Sandbox state + Custom Builder & Wire Inspector
  const [selectedAppUri, setSelectedAppUri] = useState('ui://mcp-aio/fleet-pulse-widget')
  const [customAppName, setCustomAppName] = useState('Mój Panel Diagnostyczny MCP')
  const [customAppDesc, setCustomAppDesc] = useState('Własny widget sandboxed odpytujący serwer MCP 2026.')
  const [customAppTool, setCustomAppTool] = useState('env_overview')
  const [customAppAllowMethods, setCustomAppAllowMethods] = useState<string[]>(['ui/ping', 'server/discover', 'tasks/list'])
  const [wireMethod, setWireMethod] = useState<
    | 'server/discover'
    | 'tasks/list'
    | 'tasks/get'
    | 'tasks/result'
    | 'elicitation/list'
    | 'resources/subscribe'
    | 'roots/list'
    | 'completion/complete'
    | 'sampling/createMessage'
  >('server/discover')
  const [wireParamsJson, setWireParamsJson] = useState('{"profile":"gateway"}')
  const [wireResponse, setWireResponse] = useState<{
    httpStatus: number
    durationMs: number
    headers: Record<string, string>
    jsonRpcResponse: Record<string, unknown>
  } | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)

  // Tab 7: MCP 2026 Primitives (Roots, Completions, Sampling, ETag 304)
  const [newRootName, setNewRootName] = useState('Katalog źródeł (src)')
  const [newRootRelPath, setNewRootRelPath] = useState('src')
  const [newRootReadOnly, setNewRootReadOnly] = useState(true)
  const [rootCheckInput, setRootCheckInput] = useState('src/server/mcp-protocol-2026.ts')
  const [rootCheckResult, setRootCheckResult] = useState<Mcp2026RootCheckResult | null>(null)

  const [compRefType, setCompRefType] = useState<'ref/prompt' | 'ref/resource'>('ref/prompt')
  const [compArgName, setCompArgName] = useState('workflow')
  const [compArgValue, setCompArgValue] = useState('')
  const [compResult, setCompResult] = useState<Mcp2026CompletionResult | null>(null)

  const [samplingTool, setSamplingTool] = useState('workflow_auto_execute')
  const [samplingPrompt, setSamplingPrompt] = useState(
    'Przeanalizuj stan serwera MCP 2026 i wskaż priorytetowe kroki hardeningu bezpieczeństwa.',
  )
  const [samplingContext, setSamplingContext] = useState<'none' | 'thisServer' | 'allServers'>('thisServer')
  const [samplingMaxTokens, setSamplingMaxTokens] = useState(512)
  const [samplingCostPrio, setSamplingCostPrio] = useState(0.3)
  const [samplingSpeedPrio, setSamplingSpeedPrio] = useState(0.5)
  const [samplingIntelPrio, setSamplingIntelPrio] = useState(0.85)
  const [samplingHint, setSamplingHint] = useState('gemini')
  const [samplingAutoExec, setSamplingAutoExec] = useState(false)

  const [etagTestReport, setEtagTestReport] = useState<{
    firstStatus: number
    secondStatus: number
    etag: string
    cacheControl: string
    durationFirstMs: number
    durationSecondMs: number
  } | null>(null)

  useEffect(() => {
    if (initialTab) {
      setActiveTab(normalizeTab(initialTab))
    }
  }, [initialTab])

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const res = await apiRequest<Mcp2026ProtocolOverviewResponse>('/api/mcp-protocol/overview')
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować stanu MCP Protocol Lab.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOverview(data !== null)
  }, [loadOverview, refreshSignal])

  const selectedApp = useMemo(() => {
    if (!data) return null
    return data.appTemplates.find((a) => a.uri === selectedAppUri) ?? data.appTemplates[0] ?? null
  }, [data, selectedAppUri])

  // Sandboxed MCP App postMessage -> Server JSON-RPC Audit Gate -> postMessage back to iframe
  useEffect(() => {
    if (activeTab !== 'apps' || !selectedApp) return

    const handleMessage = async (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return
      const envelope = event.data as { __mcpAppBridge?: boolean; payload?: Record<string, unknown> } | null
      if (!envelope || envelope.__mcpAppBridge !== true || !envelope.payload) return

      try {
        const res = await apiRequest<{
          allowed: boolean
          jsonRpcResponse: Record<string, unknown>
        }>('/api/mcp-protocol/apps/rpc', {
          method: 'POST',
          body: {
            appUri: selectedApp.uri,
            sessionId: 'console-sandbox',
            rpcPayload: envelope.payload,
          },
        })
        iframeRef.current?.contentWindow?.postMessage(
          { __mcpHostBridge: true, payload: res.jsonRpcResponse },
          '*',
        )
        void loadOverview(true)
      } catch (err) {
        iframeRef.current?.contentWindow?.postMessage(
          {
            __mcpHostBridge: true,
            payload: {
              jsonrpc: '2.0',
              id: envelope.payload.id ?? null,
              error: {
                code: -32603,
                message: err instanceof Error ? err.message : 'Błąd bramy audytowej MCP App',
              },
            },
          },
          '*',
        )
      }
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [activeTab, selectedApp, loadOverview])

  const filteredTasks = useMemo(() => {
    if (!data) return []
    if (taskStatusFilter === 'all') return data.tasks
    return data.tasks.filter((t) => t.status === taskStatusFilter)
  }, [data, taskStatusFilter])

  const selectedSchemaItem = useMemo(() => {
    if (!data) return null
    return data.structuredSchemas.find((s) => s.toolName === selectedSchemaTool) ?? data.structuredSchemas[0] ?? null
  }, [data, selectedSchemaTool])

  async function handleStartAsyncTask() {
    setBusyAction('create-task')
    setBanner(null)
    try {
      let parsedArgs: Record<string, unknown> = {}
      if (newTaskArgsJson.trim()) {
        const raw = JSON.parse(newTaskArgsJson) as unknown
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new Error('Argumenty narzędzia muszą być poprawnym obiektem JSON.')
        }
        parsedArgs = raw as Record<string, unknown>
      }
      const res = await apiRequest<{ task: Mcp2026AsyncTask }>('/api/mcp-protocol/tasks', {
        method: 'POST',
        body: {
          toolName: newTaskTool,
          label: newTaskLabel,
          args: parsedArgs,
          requireElicitation: newTaskRequireElicit,
          elicitationMode: newTaskElicitMode,
          stepDelayMs: 550,
        },
      })
      setBanner({
        tone: 'ok',
        text: `Utworzono asynchroniczne zadanie ${res.task.taskId} (${res.task.toolName}).`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd uruchamiania zadania.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRunWireInspect() {
    setBusyAction('wire-inspect')
    setBanner(null)
    try {
      const parsedParams = wireParamsJson.trim()
        ? (JSON.parse(wireParamsJson) as Record<string, unknown>)
        : {}
      const res = await apiRequest<{
        httpStatus: number
        durationMs: number
        headers: Record<string, string>
        jsonRpcResponse: Record<string, unknown>
      }>('/api/mcp-protocol/wire-inspect', {
        method: 'POST',
        body: { method: wireMethod, params: parsedParams },
      })
      setWireResponse(res)
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd wywołania Wire Inspector.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCreateCustomApp() {
    setBusyAction('create-app')
    setBanner(null)
    try {
      const res = await apiRequest<{ app: { uri: string; name: string } }>('/api/mcp-protocol/apps', {
        method: 'POST',
        body: {
          name: customAppName,
          description: customAppDesc,
          toolBinding: customAppTool,
          allowedRpcMethods: customAppAllowMethods,
          actions: [
            { label: 'Ping Hosta (ui/ping)', method: 'ui/ping', params: {} },
            { label: 'Stateless Discover', method: 'server/discover', params: { profile: 'gateway' } },
            { label: 'Lista zadań MCP', method: 'tasks/list', params: { limit: 5 } },
            { label: 'Test blokady (root/exec)', method: 'root/exec', params: {}, danger: true },
          ],
        },
      })
      setSelectedAppUri(res.app.uri)
      setBanner({ tone: 'ok', text: `Zarejestrowano własną aplikację sandbox MCP App: ${res.app.uri}` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Nie udało się utworzyć aplikacji MCP App.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleDeleteCustomApp(id: string) {
    setBusyAction(`del-app-${id}`)
    try {
      await apiRequest(`/api/mcp-protocol/apps/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setSelectedAppUri('ui://mcp-aio/fleet-pulse-widget')
      setBanner({ tone: 'ok', text: `Usunięto własny szablon MCP App (${id}).` })
      await loadOverview(true)
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCancelTask(taskId: string) {
    setBusyAction(`cancel-${taskId}`)
    try {
      await apiRequest(`/api/mcp-protocol/tasks/${encodeURIComponent(taskId)}/cancel`, {
        method: 'POST',
        body: { reason: 'Anulowano ręcznie z panelu MCP Protocol Lab' },
      })
      setBanner({ tone: 'ok', text: `Anulowano zadanie ${taskId}.` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Nie udało się anulować zadania.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCreateElicitation() {
    setBusyAction('create-elicit')
    setBanner(null)
    try {
      const res = await apiRequest<{ elicitation: Mcp2026ElicitationRequest }>('/api/mcp-protocol/elicitations', {
        method: 'POST',
        body: {
          mode: newElicitMode,
          message: newElicitMessage,
          toolName: 'policy_deployment_gate',
          ...(newElicitMode === 'url' ? { url: newElicitUrl } : {}),
        },
      })
      setBanner({
        tone: 'ok',
        text: `Dodano żądanie Elicitation ${res.elicitation.elicitationId} (tryb: ${res.elicitation.mode}).`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd tworzenia Elicitation.' })
    } finally {
      setBusyAction(null)
    }
  }

  function updateElicitField(elicitId: string, key: string, value: unknown) {
    setFormDrafts((prev) => ({
      ...prev,
      [elicitId]: {
        ...(prev[elicitId] ?? {}),
        [key]: value,
      },
    }))
  }

  async function handleRespondElicitation(
    reqItem: Mcp2026ElicitationRequest,
    action: 'accept' | 'decline' | 'cancel',
  ) {
    setBusyAction(`elicit-${reqItem.elicitationId}`)
    setBanner(null)
    try {
      const defaults: Record<string, unknown> = {}
      if (reqItem.requestedSchema) {
        for (const [k, prop] of Object.entries(reqItem.requestedSchema.properties)) {
          if (prop.default !== undefined) defaults[k] = prop.default
        }
      }
      const mergedContent = { ...defaults, ...(formDrafts[reqItem.elicitationId] ?? {}) }
      await apiRequest(`/api/mcp-protocol/elicitations/${encodeURIComponent(reqItem.elicitationId)}/respond`, {
        method: 'POST',
        body: {
          action,
          requestState: reqItem.requestState,
          ...(action === 'accept' ? { content: reqItem.mode === 'form' ? mergedContent : { urlFlowVerified: true } } : {}),
        },
      })
      setBanner({
        tone: 'ok',
        text: `Odpowiedź "${action}" dla ${reqItem.elicitationId} zapisana i zweryfikowana.`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Błąd walidacji formularza Elicitation.',
      })
      await loadOverview(true)
    } finally {
      setBusyAction(null)
    }
  }

  async function handleTestStructuredOutput(forceInvalid = false) {
    setBusyAction('test-schema')
    setBanner(null)
    try {
      let parsedSample: Record<string, unknown> | undefined
      if (forceInvalid) {
        parsedSample = { invalidFieldOnly: 'missing-required-keys', passed: 'not-an-integer' }
        setCustomPayloadText(JSON.stringify(parsedSample, null, 2))
      } else if (customPayloadText.trim()) {
        parsedSample = JSON.parse(customPayloadText) as Record<string, unknown>
      }
      const res = await apiRequest<{
        toolName: string
        structuredContent: Record<string, unknown>
        textFallback: string
        validation: { valid: boolean; errors: string[] }
      }>('/api/mcp-protocol/structured-schemas/test', {
        method: 'POST',
        body: {
          toolName: selectedSchemaTool,
          ...(parsedSample ? { samplePayload: parsedSample } : {}),
        },
      })
      setSchemaTestResult(res)
      if (!forceInvalid && !customPayloadText.trim()) {
        setCustomPayloadText(JSON.stringify(res.structuredContent, null, 2))
      }
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd testu outputSchema.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleToggleStrictResource() {
    if (!data) return
    setBusyAction('oauth-toggle')
    try {
      await apiRequest('/api/mcp-protocol/oauth/config', {
        method: 'POST',
        body: { strictResourceIndicator: !data.oauthConfig.strictResourceIndicator },
      })
      setBanner({
        tone: 'ok',
        text: `Wymóg RFC 8707 Resource Indicator został ${!data.oauthConfig.strictResourceIndicator ? 'włączony' : 'wyłączony'}.`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd zapisu konfiguracji OAuth 2.1.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleValidateCimd(overrideUrl?: string) {
    setBusyAction('cimd')
    setBanner(null)
    const targetUrl = overrideUrl ?? cimdUrl
    try {
      await apiRequest('/api/mcp-protocol/oauth/cimd/validate', {
        method: 'POST',
        body: {
          clientIdUrl: targetUrl,
          metadataDocument: {
            client_id: targetUrl,
            client_name: cimdName,
            redirect_uris: ['https://clients.example.com/callback'],
            grant_types: ['authorization_code'],
            token_endpoint_auth_method: 'none',
          },
        },
      })
      setBanner({ tone: 'ok', text: `Klient CIMD (${targetUrl}) przeszedł walidację bezpieczeństwa.` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Klient CIMD został odrzucony przez politykę bezpieczeństwa.' })
      await loadOverview(true)
    } finally {
      setBusyAction(null)
    }
  }

  async function handleSimulateChallenge() {
    setBusyAction('challenge')
    try {
      const res = await apiRequest<{
        statusCode: number
        wwwAuthenticate: string
        resourceCheck: { ok: boolean; expectedResource?: string; reason?: string; canonicalResource?: string }
      }>('/api/mcp-protocol/oauth/simulate-challenge', {
        method: 'POST',
        body: {
          requiredScope: challengeScope,
          requestedResource: challengeResource.trim() || undefined,
        },
      })
      setChallengeOutput(res)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd symulacji WWW-Authenticate.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRunStatelessDiscovery() {
    setBusyAction('discover')
    try {
      const res = await apiRequest<Record<string, unknown>>('/api/mcp-protocol/discover', {
        method: 'POST',
        body: { profile: discoverProfile },
      })
      setDiscoverOutput(res)
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd wykonania server/discover.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleAddSubscription() {
    setBusyAction('sub-add')
    try {
      await apiRequest('/api/mcp-protocol/subscriptions', {
        method: 'POST',
        body: { uri: newSubUri, kind: newSubKind, subscriberLabel: 'Operator Console Lab' },
      })
      setBanner({ tone: 'ok', text: `Dodano subskrypcję ${newSubUri}.` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd dodawania subskrypcji.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRemoveSubscription(subscriptionId: string) {
    setBusyAction(`sub-del-${subscriptionId}`)
    try {
      await apiRequest(`/api/mcp-protocol/subscriptions/${encodeURIComponent(subscriptionId)}`, {
        method: 'DELETE',
      })
      await loadOverview(true)
    } finally {
      setBusyAction(null)
    }
  }

  async function handleEmitSubscriptionEvent() {
    setBusyAction('sub-emit')
    try {
      await apiRequest('/api/mcp-protocol/subscriptions/emit', {
        method: 'POST',
        body: {
          notificationMethod: emitMethod,
          uri: emitMethod === 'notifications/resources/updated' ? newSubUri : null,
          summary: emitSummary,
          payload: { source: 'mcp-protocol-lab', ts: new Date().toISOString() },
        },
      })
      setBanner({ tone: 'ok', text: `Wyemitowano powiadomienie ${emitMethod} przez magistralę SSE.` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd emisji powiadomienia.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRegisterRoot() {
    setBusyAction('root-add')
    setBanner(null)
    try {
      await apiRequest('/api/mcp-protocol/roots', {
        method: 'POST',
        body: { name: newRootName, relativePath: newRootRelPath, readOnly: newRootReadOnly },
      })
      setBanner({ tone: 'ok', text: `Zarejestrowano katalog MCP Root "${newRootName}" i wyemitowano notifications/roots/list_changed.` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd rejestracji MCP Root.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRemoveRoot(rootId: string) {
    setBusyAction(`root-del-${rootId}`)
    setBanner(null)
    try {
      await apiRequest(`/api/mcp-protocol/roots/${encodeURIComponent(rootId)}`, { method: 'DELETE' })
      setBanner({ tone: 'ok', text: 'Usunięto niestandardowy katalog MCP Root.' })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Nie udało się usunąć katalogu Root.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCheckRootPath(overridePath?: string) {
    setBusyAction('root-check')
    const targetPath = overridePath ?? rootCheckInput
    if (overridePath !== undefined) setRootCheckInput(overridePath)
    try {
      const res = await apiRequest<{ check: Mcp2026RootCheckResult }>('/api/mcp-protocol/roots/check', {
        method: 'POST',
        body: { path: targetPath },
      })
      setRootCheckResult(res.check)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd sprawdzania granicy Workspace Root.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRunCompletion(overrideArgName?: string, overrideValue?: string) {
    setBusyAction('completion-run')
    const argName = overrideArgName ?? compArgName
    const argVal = overrideValue ?? compArgValue
    try {
      const res = await apiRequest<Mcp2026CompletionResult>('/api/mcp-protocol/completions', {
        method: 'POST',
        body: {
          ref: { type: compRefType, name: compRefType === 'ref/prompt' ? 'operator_task' : undefined, uri: compRefType === 'ref/resource' ? 'agentenv://catalog/{arg}' : undefined },
          argument: { name: argName, value: argVal },
        },
      })
      setCompResult(res)
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd wywołania completion/complete.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCreateSampling() {
    setBusyAction('sampling-create')
    setBanner(null)
    try {
      await apiRequest('/api/mcp-protocol/sampling', {
        method: 'POST',
        body: {
          originTool: samplingTool,
          includeContext: samplingContext,
          maxTokens: samplingMaxTokens,
          autoExecute: samplingAutoExec,
          modelPreferences: {
            hints: samplingHint.trim() ? [{ name: samplingHint.trim() }] : [],
            costPriority: samplingCostPrio,
            speedPriority: samplingSpeedPrio,
            intelligencePriority: samplingIntelPrio,
          },
          messages: [{ role: 'user', content: { type: 'text', text: samplingPrompt } }],
        },
      })
      setBanner({
        tone: 'ok',
        text: samplingAutoExec
          ? 'Wykonano żądanie sampling/createMessage.'
          : 'Dodano żądanie sampling/createMessage do kolejki przeglądu HITL.',
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd tworzenia żądania sampling.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleDecideSampling(samplingId: string, decision: 'approve' | 'reject') {
    setBusyAction(`samp-${decision}-${samplingId}`)
    setBanner(null)
    try {
      await apiRequest(`/api/mcp-protocol/sampling/${encodeURIComponent(samplingId)}/decide`, {
        method: 'POST',
        body: { decision },
      })
      setBanner({
        tone: 'ok',
        text: decision === 'approve' ? 'Zatwierdzono i wykonano sampling/createMessage.' : 'Odrzucono żądanie sampling/createMessage.',
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd decyzji HITL dla sampling.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleTestEtagCaching() {
    setBusyAction('etag-test')
    setBanner(null)
    try {
      const t1 = performance.now()
      const first = await fetch('/api/mcp-protocol/discover?profile=gateway', {
        method: 'GET',
        credentials: 'same-origin',
      })
      const d1 = Math.max(1, Math.round(performance.now() - t1))
      const etag = first.headers.get('etag') || ''
      const cacheControl = first.headers.get('cache-control') || ''

      const t2 = performance.now()
      const second = await fetch('/api/mcp-protocol/discover?profile=gateway', {
        method: 'GET',
        credentials: 'same-origin',
        headers: etag ? { 'If-None-Match': etag } : {},
      })
      const d2 = Math.max(1, Math.round(performance.now() - t2))

      setEtagTestReport({
        firstStatus: first.status,
        secondStatus: second.status,
        etag,
        cacheControl,
        durationFirstMs: d1,
        durationSecondMs: d2,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd testu ETag 304.' })
    } finally {
      setBusyAction(null)
    }
  }

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Ładowanie centrum zgodności MCP Protocol Lab 2026...
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-700 dark:text-rose-300">
        {error}
      </div>
    )
  }

  const tabs: Array<{ id: McpProtocolLabTab; label: string; icon: typeof Layers; badge?: number }> = [
    { id: 'tasks', label: 'Async Tasks', icon: Layers, badge: data?.summary.activeTasks || undefined },
    {
      id: 'elicitation',
      label: 'Elicitation & MRTR',
      icon: ClipboardCheck,
      badge: data?.summary.pendingElicitations || undefined,
    },
    { id: 'structured', label: 'Structured Outputs', icon: FileJson },
    { id: 'oauth', label: 'OAuth 2.1 & Discovery', icon: KeyRound },
    {
      id: 'subscriptions',
      label: 'Live Subscriptions',
      icon: Radio,
      badge: data?.summary.activeSubscriptions || undefined,
    },
    { id: 'apps', label: 'MCP Apps Sandbox', icon: AppWindow },
    {
      id: 'primitives',
      label: 'Roots · Completions · Sampling',
      icon: Cpu,
      badge: data?.summary.pendingSamplingRequests || undefined,
    },
  ]

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 p-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
              <Sparkles className="h-3.5 w-3.5" />
              MCP Spec {data?.protocolVersion ?? '2026-07-28'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
              <ShieldCheck className="h-3.5 w-3.5" />
              Zgodność {data?.complianceScorePct ?? 100}% ({data?.capabilities.length ?? 7}/{data?.capabilities.length ?? 7} rozszerzeń)
            </span>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            MCP Protocol Lab 2026
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Centrum diagnostyczne i operacyjne: MCP Tasks, HITL Elicitation/MRTR, outputSchema JSON Schema 2020-12, OAuth 2.1 Discovery, ETag 304, MCP Apps Sandbox oraz Roots, Completions i Sampling.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('mcp-catalog')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
              >
                Katalog MCP
              </button>
              <button
                type="button"
                onClick={() => onNavigate('mcp-fleet')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
              >
                Flota MCP
              </button>
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
              >
                Bramka Zgód
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void loadOverview(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Odśwież
          </button>
        </div>
      </div>

      {/* Capabilities Status Strip */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          {data.capabilities.map((cap) => {
            const tabTarget: McpProtocolLabTab =
              cap.id === 'tasks'
                ? 'tasks'
                : cap.id === 'elicitation'
                  ? 'elicitation'
                  : cap.id === 'structured'
                    ? 'structured'
                    : cap.id === 'oauth21'
                      ? 'oauth'
                      : cap.id === 'stateless'
                        ? 'subscriptions'
                        : cap.id === 'primitives'
                          ? 'primitives'
                          : 'apps'
            const isSelected = activeTab === tabTarget
            return (
              <button
                key={cap.id}
                type="button"
                onClick={() => setActiveTab(tabTarget)}
                className={`text-left rounded-xl border p-3 transition-colors ${
                  isSelected
                    ? 'border-indigo-500/60 bg-indigo-500/10 dark:bg-indigo-500/15'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {cap.title}
                  </span>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                </div>
                <div className="mt-1 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                  {cap.specRef}
                </div>
                <div className="mt-2 text-xs font-medium text-indigo-700 dark:text-indigo-300 tabular-nums">
                  {cap.metricLabel}
                </div>
              </button>
            )
          })}
        </div>
      )}

      {/* Status Notification Banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
            banner.tone === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs opacity-70 hover:opacity-100"
          >
            Zamknij
          </button>
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2">
        {tabs.map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span
                  className={`ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: ASYNC TASKS                                                */}
      {/* ================================================================= */}
      {activeTab === 'tasks' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Launcher Card */}
          <div className="lg:col-span-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3 h-fit">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Play className="h-4 w-4 text-indigo-500" />
              Uruchom nieblokujące zadanie MCP Task
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Tworzy trwały uchwyt `tools/call` (task handle) z postępem, opcją pauzy na formularz HITL Elicitation oraz możliwością anulowania `tasks/cancel`.
            </p>
            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Narzędzie docelowe (prawdziwe narzędzie MCP lub kontrakt 2026)
                </label>
                <select
                  value={newTaskTool}
                  onChange={(e) => setNewTaskTool(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <optgroup label="Prawdziwe narzędzia MCP-AIO (Real Execution)">
                    <option value="env_overview">env_overview (real tool — stan środowiska)</option>
                    <option value="tool_search">tool_search (real tool — wyszukiwanie gateway)</option>
                    <option value="memory_search">memory_search (real tool — pamięć semantyczna)</option>
                    <option value="task_list">task_list (real tool — lista zadań)</option>
                    <option value="goal_list">goal_list (real tool — lista celów)</option>
                  </optgroup>
                  <optgroup label="Kontrakty demonstracyjne MCP 2026">
                    {data.structuredSchemas.map((s) => (
                      <option key={s.toolName} value={s.toolName}>
                        {s.toolName} ({s.group})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Etykieta operacyjna
                </label>
                <input
                  type="text"
                  value={newTaskLabel}
                  onChange={(e) => setNewTaskLabel(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Argumenty JSON (`arguments`)
                </label>
                <input
                  type="text"
                  value={newTaskArgsJson}
                  onChange={(e) => setNewTaskArgsJson(e.target.value)}
                  placeholder='{"query":"mcp"}'
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newTaskRequireElicit}
                  onChange={(e) => setNewTaskRequireElicit(e.target.checked)}
                  className="rounded border-zinc-300 dark:border-zinc-700"
                />
                Wstrzymaj w połowie i wywołaj HITL Elicitation (`input_required`)
              </label>
              {newTaskRequireElicit && (
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Tryb Elicitation
                  </label>
                  <select
                    value={newTaskElicitMode}
                    onChange={(e) => setNewTaskElicitMode(e.target.value as 'form' | 'url')}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="form">Form-Mode (walidowany JSON Schema)</option>
                    <option value="url">URL-Mode (zewnętrzny link + MRTR requestState)</option>
                  </select>
                </div>
              )}
              <button
                type="button"
                disabled={busyAction === 'create-task'}
                onClick={() => void handleStartAsyncTask()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
              >
                <Play className="h-3.5 w-3.5" />
                {busyAction === 'create-task' ? 'Uruchamianie...' : 'Uruchom zadanie asynchroniczne'}
              </button>
            </div>
          </div>

          {/* Tasks Queue */}
          <div className="lg:col-span-8 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Kolejka zadań MCP Tasks ({filteredTasks.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {(['all', 'working', 'input_required', 'completed', 'cancelled'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTaskStatusFilter(st)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      taskStatusFilter === st
                        ? 'bg-indigo-600 text-white'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {filteredTasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Brak zadań dla wybranego filtra. Uruchom nowe zadanie asynchroniczne po lewej stronie lub przez `/mcp` (`tools/call` z parametrem `task`).
              </div>
            ) : (
              <div className="space-y-3">
                {filteredTasks.map((task) => (
                  <div
                    key={task.taskId}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {task.label}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${taskStatusBadgeClass(task.status)}`}
                          >
                            {task.status}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                            {task.taskId}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                          Narzędzie: <span className="font-mono text-zinc-900 dark:text-zinc-200">{task.toolName}</span> • {task.statusMessage}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {task.status === 'input_required' && task.elicitationId && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('elicitation')}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-200 hover:bg-amber-500/25"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            Wypełnij Elicitation
                          </button>
                        )}
                        {(task.status === 'working' || task.status === 'input_required') && (
                          <button
                            type="button"
                            disabled={busyAction === `cancel-${task.taskId}`}
                            onClick={() => void handleCancelTask(task.taskId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                          >
                            <Square className="h-3 w-3" />
                            Anuluj (`tasks/cancel`)
                          </button>
                        )}
                      </div>
                    </div>

                    {/* SVG Progress Bar (zero inline CSS styles) */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        <span>Postęp wykonania</span>
                        <span>{task.progress}%</span>
                      </div>
                      <svg className="w-full h-2 rounded-full overflow-hidden" viewBox="0 0 100 4" preserveAspectRatio="none">
                        <rect x="0" y="0" width="100" height="4" className="fill-zinc-200 dark:fill-zinc-800" />
                        <rect
                          x="0"
                          y="0"
                          width={Math.max(0, Math.min(100, task.progress))}
                          height="4"
                          className={
                            task.status === 'completed'
                              ? 'fill-emerald-500'
                              : task.status === 'cancelled' || task.status === 'failed'
                                ? 'fill-rose-500'
                                : task.status === 'input_required'
                                  ? 'fill-amber-500'
                                  : 'fill-indigo-500'
                          }
                        />
                      </svg>
                    </div>

                    {/* Steps timeline */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {task.steps.map((step, idx) => (
                        <div
                          key={`${task.taskId}-step-${idx}`}
                          className="rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-2.5 py-2 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-zinc-400">#{idx + 1}</span>
                            <span
                              className={
                                step.status === 'done'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                  : step.status === 'running'
                                    ? 'text-sky-600 dark:text-sky-400 font-medium'
                                    : step.status === 'cancelled'
                                      ? 'text-rose-500'
                                      : 'text-zinc-400'
                              }
                            >
                              {step.status}
                            </span>
                          </div>
                          <div className="mt-1 text-zinc-700 dark:text-zinc-300 line-clamp-2">{step.label}</div>
                        </div>
                      ))}
                    </div>

                    {task.result?.structuredContent && (
                      <div className="rounded-lg border border-emerald-500/25 bg-zinc-950 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-400 mb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold">Wynik structuredContent (tasks/result)</span>
                            {task.result.executionMode === 'real_mcp_tool' && (
                              <span className="rounded bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                                REAL MCP TOOL {task.result.durationMs ? `(${task.result.durationMs} ms)` : ''}
                              </span>
                            )}
                          </div>
                          <span>{task.result.schemaValid ? 'Schema Valid' : 'Schema Warning'}</span>
                        </div>
                        <pre className="text-[11px] font-mono text-zinc-200 overflow-x-auto max-h-40">
                          {JSON.stringify(task.result.structuredContent, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: ELICITATION & MRTR                                         */}
      {/* ================================================================= */}
      {activeTab === 'elicitation' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Create Elicitation Card */}
          <div className="lg:col-span-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3 h-fit">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <ClipboardCheck className="h-4 w-4 text-amber-500" />
              Symuluj żądanie Elicitation / MRTR
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Generuje żądanie danych od człowieka (tryb formularza JSON Schema lub bezpieczny przepływ URL out-of-band z tokenem kontynuacji `requestState`).
            </p>
            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Tryb Elicitation
                </label>
                <select
                  value={newElicitMode}
                  onChange={(e) => setNewElicitMode(e.target.value as 'form' | 'url')}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="form">Form-Mode (JSON Schema 2020-12)</option>
                  <option value="url">URL-Mode (Out-of-Band HTTPS + requestState)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Komunikat dla operatora
                </label>
                <textarea
                  rows={3}
                  value={newElicitMessage}
                  onChange={(e) => setNewElicitMessage(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
              {newElicitMode === 'url' && (
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Docelowy adres HTTPS (walidacja anty-SSRF)
                  </label>
                  <input
                    type="text"
                    value={newElicitUrl}
                    onChange={(e) => setNewElicitUrl(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              )}
              <button
                type="button"
                disabled={busyAction === 'create-elicit'}
                onClick={() => void handleCreateElicitation()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
              >
                Utwórz żądanie Elicitation
              </button>
            </div>
          </div>

          {/* Elicitation Queue */}
          <div className="lg:col-span-8 space-y-3">
            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Kolejka HITL Elicitation & MRTR ({data.elicitations.length})
            </div>

            {data.elicitations.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Brak oczekujących formularzy Elicitation. Utwórz żądanie po lewej lub uruchom zadanie MCP Task z pauzą HITL.
              </div>
            ) : (
              data.elicitations.map((el) => {
                const draft = formDrafts[el.elicitationId] ?? {}
                return (
                  <div
                    key={el.elicitationId}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${elicitationStatusBadgeClass(el.status)}`}
                          >
                            {el.status}
                          </span>
                          <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-indigo-700 dark:text-indigo-300">
                            {el.mode}-mode
                          </span>
                          <span className="font-mono text-[11px] text-zinc-500">{el.elicitationId}</span>
                          {el.taskId && (
                            <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400">
                              Task: {el.taskId}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {el.message}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                        {formatTime(el.createdAt)}
                      </span>
                    </div>

                    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 flex flex-wrap items-center justify-between gap-2">
                      <span>MRTR requestState: {el.requestState.slice(0, 22)}...</span>
                      <span>Narzędzie: {el.toolName}</span>
                    </div>

                    {/* Dynamic JSON Schema Form */}
                    {el.status === 'pending' && el.mode === 'form' && el.requestedSchema && (
                      <div className="space-y-3 rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 bg-zinc-50/70 dark:bg-zinc-950/40">
                        <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                          {el.requestedSchema.title || 'Formularz JSON Schema'}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {Object.entries(el.requestedSchema.properties).map(([key, prop]) => {
                            const isReq = el.requestedSchema?.required?.includes(key)
                            const currentVal = draft[key] ?? prop.default ?? (prop.type === 'boolean' ? false : '')
                            return (
                              <div key={key} className="space-y-1">
                                <label className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                                  {prop.title || key} {isReq && <span className="text-rose-500">*</span>}
                                </label>
                                {prop.enum ? (
                                  <select
                                    value={String(currentVal)}
                                    onChange={(e) => updateElicitField(el.elicitationId, key, e.target.value)}
                                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                                  >
                                    {prop.enum.map((opt) => (
                                      <option key={String(opt)} value={String(opt)}>
                                        {String(opt)}
                                      </option>
                                    ))}
                                  </select>
                                ) : prop.type === 'boolean' ? (
                                  <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 pt-1">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(currentVal)}
                                      onChange={(e) => updateElicitField(el.elicitationId, key, e.target.checked)}
                                    />
                                    Tak / Potwierdzam
                                  </label>
                                ) : (
                                  <input
                                    type={prop.type === 'number' || prop.type === 'integer' ? 'number' : 'text'}
                                    value={String(currentVal)}
                                    onChange={(e) =>
                                      updateElicitField(
                                        el.elicitationId,
                                        key,
                                        prop.type === 'number' || prop.type === 'integer'
                                          ? Number(e.target.value)
                                          : e.target.value,
                                      )
                                    }
                                    placeholder={prop.minLength ? `min. ${prop.minLength} zn.` : ''}
                                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                                  />
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {/* URL-Mode Verification Card */}
                    {el.status === 'pending' && el.mode === 'url' && el.url && (
                      <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-800 dark:text-sky-200">
                          <ExternalLink className="h-3.5 w-3.5" />
                          Zweryfikowany przepływ zewnętrzny URL-Mode (HTTPS)
                        </div>
                        <div className="font-mono text-[11px] break-all text-sky-900 dark:text-sky-100">
                          {el.url}
                        </div>
                        <p className="text-[11px] text-sky-700 dark:text-sky-300">
                          Po zakończeniu autoryzacji out-of-band potwierdź powrót z tokenem `requestState`.
                        </p>
                      </div>
                    )}

                    {el.validationErrors.length > 0 && (
                      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-300 space-y-1">
                        {el.validationErrors.map((vErr, i) => (
                          <div key={i}>• {vErr}</div>
                        ))}
                      </div>
                    )}

                    {el.status === 'pending' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyAction === `elicit-${el.elicitationId}`}
                          onClick={() => void handleRespondElicitation(el, 'accept')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {el.mode === 'form' ? 'Wyślij i zatwierdź' : 'Potwierdź powrót URL'}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `elicit-${el.elicitationId}`}
                          onClick={() => void handleRespondElicitation(el, 'decline')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Odrzuć (`decline`)
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `elicit-${el.elicitationId}`}
                          onClick={() => void handleRespondElicitation(el, 'cancel')}
                          className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300"
                        >
                          Anuluj
                        </button>
                      </div>
                    ) : (
                      el.responseContent && (
                        <pre className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-950 p-2.5 text-[11px] font-mono text-emerald-300 overflow-x-auto">
                          {JSON.stringify(el.responseContent, null, 2)}
                        </pre>
                      )
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: STRUCTURED OUTPUTS & SEP-973 TOOL ICONS                    */}
      {/* ================================================================= */}
      {activeTab === 'structured' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-2.5">
            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Kontrakty outputSchema + Ikony SEP-973
            </div>
            {data.structuredSchemas.map((item) => {
              const selected = item.toolName === selectedSchemaTool
              return (
                <button
                  key={item.toolName}
                  type="button"
                  onClick={() => {
                    setSelectedSchemaTool(item.toolName)
                    setCustomPayloadText('')
                    setSchemaTestResult(null)
                  }}
                  className={`w-full text-left rounded-xl border p-3.5 transition-colors flex items-start gap-3 ${
                    selected
                      ? 'border-indigo-500/60 bg-indigo-500/10'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  {item.icons[0] && (
                    <img
                      src={item.icons[0].src}
                      alt={item.toolName}
                      className="h-9 w-9 rounded-lg shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {item.toolName}
                      </span>
                      <span className="rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:text-zinc-400">
                        {item.group}
                      </span>
                      {item.supportsAsyncTask && (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-700 dark:text-sky-300">
                          async task
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2">
                      {item.description}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>

          <div className="lg:col-span-7 space-y-4">
            {selectedSchemaItem && (
              <>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Code2 className="h-4 w-4 text-indigo-500" />
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {selectedSchemaItem.toolName} — outputSchema (JSON Schema 2020-12)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTestStructuredOutput(false)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        Waliduj structuredContent
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleTestStructuredOutput(true)}
                        className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                      >
                        Test błędnego ładunku
                      </button>
                    </div>
                  </div>
                  <pre className="rounded-lg bg-zinc-950 p-3 text-[11px] font-mono text-sky-300 overflow-x-auto max-h-56">
                    {JSON.stringify(selectedSchemaItem.outputSchema, null, 2)}
                  </pre>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Przykładowy ładunek JSON do walidacji (puste = generacja automatyczna)
                    </label>
                    <textarea
                      rows={5}
                      value={customPayloadText}
                      onChange={(e) => setCustomPayloadText(e.target.value)}
                      placeholder='{"suiteName": "smoke", "passed": 10, "failed": 0, "passRatePct": 100}'
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 p-2.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                {schemaTestResult && (
                  <div
                    className={`rounded-xl border p-4 space-y-3 ${
                      schemaTestResult.validation.valid
                        ? 'border-emerald-500/35 bg-emerald-500/5'
                        : 'border-rose-500/35 bg-rose-500/5'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Wynik walidacji JSON Schema 2020-12
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                          schemaTestResult.validation.valid
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {schemaTestResult.validation.valid ? 'PASSED — ZGODNY' : 'FAILED — BŁĘDY SCHEMATU'}
                      </span>
                    </div>
                    {schemaTestResult.validation.errors.length > 0 && (
                      <div className="text-xs text-rose-700 dark:text-rose-300 space-y-1">
                        {schemaTestResult.validation.errors.map((err, i) => (
                          <div key={i}>• {err}</div>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <div className="text-[11px] font-medium text-zinc-500 mb-1">
                          structuredContent (MCP 2026)
                        </div>
                        <pre className="rounded-lg bg-zinc-950 p-2.5 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-48">
                          {JSON.stringify(schemaTestResult.structuredContent, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-zinc-500 mb-1">
                          content[0].text (kompatybilność wsteczna)
                        </div>
                        <pre className="rounded-lg bg-zinc-950 p-2.5 text-[11px] font-mono text-zinc-300 overflow-x-auto max-h-48">
                          {schemaTestResult.textFallback}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: OAUTH 2.1 DISCOVERY (RFC 9728 / 8707 / CIMD) & STATELESS   */}
      {/* ================================================================= */}
      {activeTab === 'oauth' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* RFC 9728 + RFC 8707 */}
          <div className="lg:col-span-6 space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  <KeyRound className="h-4 w-4 text-indigo-500" />
                  RFC 9728 Protected Resource Metadata
                </div>
                <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                  GET /.well-known/oauth-protected-resource
                </span>
              </div>
              <pre className="rounded-lg bg-zinc-950 p-3 text-[11px] font-mono text-indigo-200 overflow-x-auto">
                {JSON.stringify(data.oauthMetadata, null, 2)}
              </pre>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="text-xs text-zinc-700 dark:text-zinc-300">
                  Wymagaj wskaźnika zasobu RFC 8707 (`X-MCP-Resource`) na `/mcp`:
                </div>
                <button
                  type="button"
                  disabled={busyAction === 'oauth-toggle'}
                  onClick={() => void handleToggleStrictResource()}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    data.oauthConfig.strictResourceIndicator
                      ? 'bg-emerald-600 text-white'
                      : 'border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  {data.oauthConfig.strictResourceIndicator ? 'RFC 8707: WYMUSZONY' : 'RFC 8707: OPCJONALNY'}
                </button>
              </div>
            </div>

            {/* Incremental Scope WWW-Authenticate Simulator */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Symulator WWW-Authenticate (Incremental Scope + RFC 8707)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Wymagany scope</label>
                  <input
                    type="text"
                    value={challengeScope}
                    onChange={(e) => setChallengeScope(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Testowy `resource` URI (opcjonalny)</label>
                  <input
                    type="text"
                    value={challengeResource}
                    onChange={(e) => setChallengeResource(e.target.value)}
                    placeholder="np. https://evil.example/mcp"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSimulateChallenge()}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Generuj odpowiedź challenge
              </button>
              {challengeOutput && (
                <div className="rounded-lg bg-zinc-950 p-3 text-[11px] font-mono space-y-1.5 text-amber-300">
                  <div>HTTP {challengeOutput.statusCode}</div>
                  <div className="break-all">WWW-Authenticate: {challengeOutput.wwwAuthenticate}</div>
                </div>
              )}
            </div>

            {/* RFC 8414 Authorization Server Metadata */}
            {data.oauthAuthServerMetadata && (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    RFC 8414 Authorization Server Metadata
                  </div>
                  <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                    GET /.well-known/oauth-authorization-server
                  </span>
                </div>
                <pre className="rounded-lg bg-zinc-950 p-3 text-[11px] font-mono text-sky-200 overflow-x-auto max-h-48">
                  {JSON.stringify(data.oauthAuthServerMetadata, null, 2)}
                </pre>
              </div>
            )}
          </div>

          {/* CIMD Validator & Stateless Discovery */}
          <div className="lg:col-span-6 space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Walidator Client ID Metadata Documents (CIMD) + Ochrona SSRF
              </div>
              <div className="space-y-2">
                <input
                  type="text"
                  value={cimdUrl}
                  onChange={(e) => setCimdUrl(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                />
                <input
                  type="text"
                  value={cimdName}
                  onChange={(e) => setCimdName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction === 'cimd'}
                    onClick={() => void handleValidateCimd()}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Zweryfikuj dokument CIMD
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'cimd'}
                    onClick={() => void handleValidateCimd('http://169.254.169.254/latest/meta-data')}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300"
                  >
                    Test blokady adresu metadanych (SSRF)
                  </button>
                </div>
              </div>
              {data.cimdCache.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {data.cimdCache.map((c) => (
                    <div
                      key={`${c.clientIdUrl}-${c.verifiedAt}`}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 text-[11px] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono truncate text-zinc-900 dark:text-zinc-100">{c.clientIdUrl}</div>
                        {c.reason && <div className="text-rose-600 dark:text-rose-400">{c.reason}</div>}
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          c.status === 'verified'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Stateless server/discover */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Stateless `server/discover` & Header Routing (`Mcp-Method`)
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={discoverProfile}
                    onChange={(e) => setDiscoverProfile(e.target.value)}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="gateway">gateway</option>
                    <option value="coding">coding</option>
                    <option value="orchestrator">orchestrator</option>
                    <option value="full">full</option>
                  </select>
                  <button
                    type="button"
                    disabled={busyAction === 'discover'}
                    onClick={() => void handleRunStatelessDiscovery()}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    Wywołaj server/discover
                  </button>
                </div>
              </div>
              {discoverOutput && (
                <pre className="rounded-lg bg-zinc-950 p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-56">
                  {JSON.stringify(discoverOutput, null, 2)}
                </pre>
              )}
            </div>

            {/* Live JSON-RPC 2.0 Wire Inspector */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Inspektor przewodowy JSON-RPC 2.0 (`/mcp` Wire Console)
                </div>
                <span className="font-mono text-[10px] text-zinc-500">HTTP Headers + RPC</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={wireMethod}
                  onChange={(e) =>
                    setWireMethod(
                      e.target.value as
                        | 'server/discover'
                        | 'tasks/list'
                        | 'tasks/get'
                        | 'tasks/result'
                        | 'elicitation/list'
                        | 'resources/subscribe'
                        | 'roots/list'
                        | 'completion/complete'
                        | 'sampling/createMessage',
                    )
                  }
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                >
                  <option value="server/discover">server/discover</option>
                  <option value="tasks/list">tasks/list</option>
                  <option value="tasks/get">tasks/get</option>
                  <option value="tasks/result">tasks/result</option>
                  <option value="elicitation/list">elicitation/list</option>
                  <option value="resources/subscribe">resources/subscribe</option>
                  <option value="roots/list">roots/list</option>
                  <option value="completion/complete">completion/complete</option>
                  <option value="sampling/createMessage">sampling/createMessage</option>
                </select>
                <input
                  type="text"
                  value={wireParamsJson}
                  onChange={(e) => setWireParamsJson(e.target.value)}
                  placeholder='{"profile":"gateway"}'
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <button
                type="button"
                disabled={busyAction === 'wire-inspect'}
                onClick={() => void handleRunWireInspect()}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {busyAction === 'wire-inspect' ? 'Wysyłanie...' : 'Wyślij ramkę JSON-RPC'}
              </button>
              {wireResponse && (
                <div className="space-y-2">
                  <div className="rounded-lg bg-zinc-950 p-2.5 text-[11px] font-mono text-amber-300 space-y-0.5 tabular-nums">
                    <div>
                      HTTP {wireResponse.httpStatus} • {wireResponse.durationMs} ms
                    </div>
                    {Object.entries(wireResponse.headers).map(([hk, hv]) => (
                      <div key={hk}>
                        {hk}: {hv}
                      </div>
                    ))}
                  </div>
                  <pre className="rounded-lg bg-zinc-950 p-2.5 text-[11px] font-mono text-sky-300 overflow-x-auto max-h-44">
                    {JSON.stringify(wireResponse.jsonRpcResponse, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: LIVE SUBSCRIPTIONS & HEADER ROUTING TELEMETRY              */}
      {/* ================================================================= */}
      {activeTab === 'subscriptions' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <Radio className="h-4 w-4 text-emerald-500" />
                Dodaj subskrypcję (`resources/subscribe`)
              </div>
              <div className="space-y-2">
                <input
                  type="text"
                  value={newSubUri}
                  onChange={(e) => setNewSubUri(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                />
                <select
                  value={newSubKind}
                  onChange={(e) =>
                    setNewSubKind(
                      e.target.value as 'resource' | 'tools_list' | 'resources_list' | 'prompts_list',
                    )
                  }
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="resource">Zasób (`notifications/resources/updated`)</option>
                  <option value="tools_list">Lista narzędzi (`notifications/tools/list_changed`)</option>
                  <option value="resources_list">Lista zasobów (`notifications/resources/list_changed`)</option>
                  <option value="prompts_list">Lista promptów (`notifications/prompts/list_changed`)</option>
                </select>
                <button
                  type="button"
                  disabled={busyAction === 'sub-add'}
                  onClick={() => void handleAddSubscription()}
                  className="w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Subskrybuj kanał
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <Bell className="h-4 w-4 text-indigo-500" />
                Wyzwól powiadomienie live (`list_changed` / `updated`)
              </div>
              <select
                value={emitMethod}
                onChange={(e) =>
                  setEmitMethod(
                    e.target.value as
                      | 'notifications/resources/updated'
                      | 'notifications/tools/list_changed'
                      | 'notifications/resources/list_changed'
                      | 'notifications/prompts/list_changed',
                  )
                }
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
              >
                <option value="notifications/tools/list_changed">notifications/tools/list_changed</option>
                <option value="notifications/resources/updated">notifications/resources/updated</option>
                <option value="notifications/resources/list_changed">notifications/resources/list_changed</option>
                <option value="notifications/prompts/list_changed">notifications/prompts/list_changed</option>
              </select>
              <input
                type="text"
                value={emitSummary}
                onChange={(e) => setEmitSummary(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
              />
              <button
                type="button"
                disabled={busyAction === 'sub-emit'}
                onClick={() => void handleEmitSubscriptionEvent()}
                className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Publikuj zdarzenie SSE
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {/* Active Subscriptions */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2.5">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Aktywne subskrypcje ({data.subscriptions.filter((s) => s.active).length})
              </div>
              <div className="space-y-2">
                {data.subscriptions
                  .filter((s) => s.active)
                  .map((sub) => (
                    <div
                      key={sub.subscriptionId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-zinc-900 dark:text-zinc-100 truncate">{sub.uri}</div>
                        <div className="text-[11px] text-zinc-500 tabular-nums">
                          {sub.kind} • {sub.eventCount} zdarzeń • ostatnie: {formatTime(sub.lastEventAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveSubscription(sub.subscriptionId)}
                        className="rounded p-1 text-zinc-400 hover:text-rose-500"
                        title="Anuluj subskrypcję"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
              </div>
            </div>

            {/* Header Routing Table */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <Activity className="h-4 w-4 text-sky-500" />
                Telemetria nagłówków bram API (`Mcp-Method` / `Mcp-Name`)
              </div>
              {data.headerRoutingMetrics.length === 0 ? (
                <div className="text-xs text-zinc-500">
                  Brak zarejestrowanych wywołań — wywołaj `server/discover` lub dowolną metodę `/mcp`.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500">
                        <th className="py-1.5 pr-3">Mcp-Method</th>
                        <th className="py-1.5 pr-3">Mcp-Name</th>
                        <th className="py-1.5 pr-3 text-right">Wywołania</th>
                        <th className="py-1.5 text-right">Śr. czas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70 font-mono text-[11px] tabular-nums">
                      {data.headerRoutingMetrics.slice(0, 10).map((m, idx) => (
                        <tr key={`${m.method}-${m.toolOrTarget}-${idx}`}>
                          <td className="py-1.5 pr-3 text-indigo-700 dark:text-indigo-300">{m.method}</td>
                          <td className="py-1.5 pr-3 text-zinc-700 dark:text-zinc-300">{m.toolOrTarget}</td>
                          <td className="py-1.5 pr-3 text-right">{m.count}</td>
                          <td className="py-1.5 text-right text-emerald-600 dark:text-emerald-400">
                            {m.avgDurationMs} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Live Events Stream */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Strumień powiadomień ({data.subscriptionEvents.length})
              </div>
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {data.subscriptionEvents.length === 0 ? (
                  <div className="text-xs text-zinc-500">Brak wyemitowanych zdarzeń.</div>
                ) : (
                  data.subscriptionEvents.slice(0, 15).map((evt) => (
                    <div
                      key={evt.eventId}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                          {evt.notificationMethod}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                          {formatTime(evt.timestamp)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-zinc-700 dark:text-zinc-300">{evt.summary}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 6: MCP APPS SANDBOX + JSON-RPC AUDIT LOG                      */}
      {/* ================================================================= */}
      {activeTab === 'apps' && data && selectedApp && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Sandbox Preview Column */}
          <div className="lg:col-span-7 space-y-3">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  <Lock className="h-4 w-4 text-emerald-500" />
                  Izolowany Host MCP Apps (`ui://`)
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedApp.uri}
                    onChange={(e) => setSelectedAppUri(e.target.value)}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  >
                    {data.appTemplates.map((app) => (
                      <option key={app.uri} value={app.uri}>
                        {app.name} ({app.uri})
                      </option>
                    ))}
                  </select>
                  {selectedApp.sourceServer === 'custom-operator' && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteCustomApp(selectedApp.id)}
                      className="rounded-lg border border-rose-500/30 p-1.5 text-rose-500 hover:bg-rose-500/10"
                      title="Usuń własny szablon MCP App"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Sandbox Security Policy Badges */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-emerald-700 dark:text-emerald-300">
                  sandbox=&quot;{selectedApp.sandboxPolicy.sandboxAttribute}&quot;
                </span>
                <span className="rounded-md border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 font-mono text-zinc-600 dark:text-zinc-300">
                  same-origin: BLOCKED
                </span>
                <span className="rounded-md border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 font-mono text-zinc-600 dark:text-zinc-300">
                  allowlist: {selectedApp.sandboxPolicy.allowedRpcMethods.join(', ')}
                </span>
              </div>

              {/* Strictly Sandboxed iframe */}
              <div className="rounded-xl overflow-hidden border border-zinc-300 dark:border-zinc-700 bg-slate-950">
                <iframe
                  ref={iframeRef}
                  title={selectedApp.name}
                  sandbox="allow-scripts"
                  srcDoc={selectedApp.htmlTemplate}
                  className="w-full h-[360px] border-0"
                />
              </div>

              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Kliknij dowolny przycisk wewnątrz aplikacji powyżej (w tym czerwony przycisk testu blokady), aby zobaczyć przechwyt `postMessage`, weryfikację białej listy metod po stronie serwera oraz wpis w dzienniku audytowym JSON-RPC obok.
              </p>
            </div>

            {/* Custom Sandboxed MCP App Builder */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Kreator własnej aplikacji MCP App (`ui://custom/...`)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={customAppName}
                  onChange={(e) => setCustomAppName(e.target.value)}
                  placeholder="Nazwa widgetu"
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                />
                <input
                  type="text"
                  value={customAppTool}
                  onChange={(e) => setCustomAppTool(e.target.value)}
                  placeholder="Powiązane narzędzie (np. env_overview)"
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <input
                type="text"
                value={customAppDesc}
                onChange={(e) => setCustomAppDesc(e.target.value)}
                placeholder="Opis aplikacji sandboxed"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
              />
              <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-700 dark:text-zinc-300">
                {(['ui/ping', 'server/discover', 'tasks/list', 'tasks/create', 'schemas/list'] as const).map((m) => {
                  const checked = customAppAllowMethods.includes(m)
                  return (
                    <label key={m} className="inline-flex items-center gap-1.5 font-mono text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setCustomAppAllowMethods((prev) =>
                            e.target.checked ? [...prev, m] : prev.filter((x) => x !== m),
                          )
                        }
                      />
                      {m}
                    </label>
                  )
                })}
              </div>
              <button
                type="button"
                disabled={busyAction === 'create-app'}
                onClick={() => void handleCreateCustomApp()}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                {busyAction === 'create-app' ? 'Rejestrowanie...' : 'Utwórz bezpieczny szablon MCP App'}
              </button>
            </div>
          </div>

          {/* Live JSON-RPC Audit Log */}
          <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3 h-fit">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <ShieldAlert className="h-4 w-4 text-indigo-500" />
                Dziennik audytowy JSON-RPC
              </div>
              <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300 font-semibold">
                  {data.summary.appAuditAllowed} OK
                </span>
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-700 dark:text-rose-300 font-semibold">
                  {data.summary.appAuditBlocked} BLOCK
                </span>
              </div>
            </div>

            {data.appAuditLog.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center text-xs text-zinc-500">
                Brak zapisanych wywołań JSON-RPC. Użyj przycisków wewnątrz aplikacji sandbox po lewej stronie.
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {data.appAuditLog.slice(0, 30).map((entry) => (
                  <div
                    key={entry.auditId}
                    className={`rounded-lg border p-2.5 text-xs space-y-1 ${
                      entry.decision === 'allowed'
                        ? 'border-emerald-500/25 bg-emerald-500/5'
                        : 'border-rose-500/35 bg-rose-500/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {entry.method}
                      </span>
                      <div className="flex items-center gap-1.5 tabular-nums">
                        <span className="text-[10px] text-zinc-500">{entry.durationMs} ms</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            entry.decision === 'allowed'
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {entry.decision}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400">{entry.reason}</div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                      <span className="truncate">{entry.appUri}</span>
                      <span>{formatTime(entry.timestamp)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: MCP 2026 PRIMITIVES (ROOTS, LIVE COMPLETIONS, SAMPLING HITL & ETAG 304) */}
      {activeTab === 'primitives' && data && (
        <div className="space-y-5">
          {/* Row 1: MCP Roots + Live Completions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* MCP Roots & Workspace Boundary Guard */}
            <div className="lg:col-span-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  <FolderLock className="h-4 w-4 text-indigo-500" />
                  MCP Roots &amp; Granice katalogu roboczego (`roots/list`)
                </div>
                <span className="font-mono text-xs text-zinc-500 tabular-nums">
                  {data.roots?.length ?? 0} roots
                </span>
              </div>

              {/* Registered roots list */}
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {(data.roots ?? []).map((root) => (
                  <div
                    key={root.rootId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {root.name}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {root.readOnly ? 'read-only' : 'read-write'}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {root.uri}
                      </div>
                    </div>
                    {!root.isDefault && (
                      <button
                        type="button"
                        disabled={busyAction === `root-del-${root.rootId}`}
                        onClick={() => void handleRemoveRoot(root.rootId)}
                        className="rounded-lg border border-rose-500/30 p-1.5 text-rose-500 hover:bg-rose-500/10"
                        title="Usuń katalog MCP Root"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Add workspace-confined sub-root */}
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 space-y-2.5">
                <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Zarejestruj podkatalog w granicach Workspace Root
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newRootName}
                    onChange={(e) => setNewRootName(e.target.value)}
                    placeholder="Nazwa (np. Katalog src)"
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                  <input
                    type="text"
                    value={newRootRelPath}
                    onChange={(e) => setNewRootRelPath(e.target.value)}
                    placeholder="Ścieżka względna (np. src)"
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newRootReadOnly}
                      onChange={(e) => setNewRootReadOnly(e.target.checked)}
                    />
                    Tylko do odczytu (read-only)
                  </label>
                  <button
                    type="button"
                    disabled={busyAction === 'root-add'}
                    onClick={() => void handleRegisterRoot()}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    {busyAction === 'root-add' ? 'Rejestrowanie...' : 'Dodaj MCP Root'}
                  </button>
                </div>
              </div>

              {/* Path boundary tester */}
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 space-y-2.5">
                <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Tester granicy ścieżek (Workspace Boundary Guard)
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={rootCheckInput}
                    onChange={(e) => setRootCheckInput(e.target.value)}
                    placeholder="Ścieżka względna lub file://..."
                    className="flex-1 min-w-[180px] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    disabled={busyAction === 'root-check'}
                    onClick={() => void handleCheckRootPath()}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Sprawdź
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'root-check'}
                    onClick={() => void handleCheckRootPath('../../etc/passwd')}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300"
                  >
                    Test blokady `../`
                  </button>
                </div>
                {rootCheckResult && (
                  <div
                    className={`rounded-lg border p-2.5 text-xs space-y-1 ${
                      rootCheckResult.allowed
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    <div className="font-semibold">
                      {rootCheckResult.allowed
                        ? rootCheckResult.readOnly
                          ? 'DOZWOLONY (TYLKO ODCZYT)'
                          : 'DOZWOLONY (ODCZYT / ZAPIS)'
                        : 'ZABLOKOWANY'}
                    </div>
                    <div>{rootCheckResult.reason}</div>
                    {rootCheckResult.fileUri && (
                      <div className="font-mono text-[11px] opacity-80 truncate">{rootCheckResult.fileUri}</div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Live Argument Completions + HTTP-Native ETag 304 Verifier */}
            <div className="lg:col-span-6 space-y-4">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    <Search className="h-4 w-4 text-indigo-500" />
                    Podpowiedzi na żywo (`completion/complete`)
                  </div>
                  <span className="font-mono text-xs text-zinc-500 tabular-nums">
                    {data.summary.completionsCount ?? 0} zapytań
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={compRefType}
                    onChange={(e) => setCompRefType(e.target.value as 'ref/prompt' | 'ref/resource')}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="ref/prompt">ref/prompt</option>
                    <option value="ref/resource">ref/resource</option>
                  </select>
                  <select
                    value={compArgName}
                    onChange={(e) => setCompArgName(e.target.value)}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="workflow">workflow</option>
                    <option value="domain">domain</option>
                    <option value="skill">skill</option>
                    <option value="memory">memory</option>
                    <option value="goal">goal</option>
                    <option value="prompt">prompt</option>
                    <option value="root">root</option>
                    <option value="profile">profile</option>
                    <option value="scope">scope</option>
                  </select>
                  <input
                    type="text"
                    value={compArgValue}
                    onChange={(e) => setCompArgValue(e.target.value)}
                    placeholder="Prefiks (np. sec)"
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <button
                  type="button"
                  disabled={busyAction === 'completion-run'}
                  onClick={() => void handleRunCompletion()}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  {busyAction === 'completion-run' ? 'Wyszukiwanie...' : 'Wywołaj completion/complete'}
                </button>

                {compResult && (
                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/70 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 tabular-nums">
                      <span>Źródło: {compResult.source}</span>
                      <span>
                        {compResult.completion.values.length} / {compResult.completion.total} wyników • {compResult.durationMs} ms
                      </span>
                    </div>
                    {compResult.completion.values.length === 0 ? (
                      <div className="text-zinc-500">Brak pasujących sugestii dla podanego prefiksu.</div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {compResult.completion.values.map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setCompArgValue(val)}
                            className="rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-800 dark:text-zinc-200 hover:border-indigo-500"
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* HTTP-Native ETag 304 Conditional Cache Verifier */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    HTTP-Native Caching (`ETag` + `If-None-Match` → `304`)
                  </div>
                  <span className="font-mono text-xs text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {data.summary.etagCacheHits ?? 0} hitów 304
                  </span>
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Wysyła dwa kolejne żądania discovery: pierwsze pobiera deterministyczny hash `ETag` (`200 OK`), drugie przekazuje `If-None-Match` i weryfikuje natywną odpowiedź `304 Not Modified`.
                </p>
                <button
                  type="button"
                  disabled={busyAction === 'etag-test'}
                  onClick={() => void handleTestEtagCaching()}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  {busyAction === 'etag-test' ? 'Testowanie...' : 'Przetestuj ETag / 304 Not Modified'}
                </button>
                {etagTestReport && (
                  <div className="rounded-lg bg-zinc-950 p-3 font-mono text-[11px] text-emerald-300 space-y-1 tabular-nums">
                    <div>
                      Żądanie #1 (GET /api/mcp-protocol/discover): HTTP {etagTestReport.firstStatus} ({etagTestReport.durationFirstMs} ms)
                    </div>
                    <div>ETag: {etagTestReport.etag || '—'}</div>
                    <div>Cache-Control: {etagTestReport.cacheControl || '—'}</div>
                    <div className={etagTestReport.secondStatus === 304 ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
                      Żądanie #2 (z nagłówkiem If-None-Match): HTTP {etagTestReport.secondStatus} ({etagTestReport.durationSecondMs} ms)
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Row 2: Server-Initiated Sampling (sampling/createMessage) with Model Preferences & HITL Queue */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <Bot className="h-4 w-4 text-indigo-500" />
                Inicjuj `sampling/createMessage` (Server → Client)
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={samplingTool}
                  onChange={(e) => setSamplingTool(e.target.value)}
                  placeholder="Narzędzie źródłowe"
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                />
                <select
                  value={samplingContext}
                  onChange={(e) => setSamplingContext(e.target.value as 'none' | 'thisServer' | 'allServers')}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                >
                  <option value="thisServer">includeContext: thisServer</option>
                  <option value="none">includeContext: none</option>
                  <option value="allServers">includeContext: allServers</option>
                </select>
              </div>

              <textarea
                rows={3}
                value={samplingPrompt}
                onChange={(e) => setSamplingPrompt(e.target.value)}
                placeholder="Treść wiadomości przekazywanej do modelu klienta..."
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
              />

              <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                <label className="space-y-1">
                  <span className="block text-[11px] text-zinc-500">Intelligence ({samplingIntelPrio.toFixed(2)})</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={samplingIntelPrio}
                    onChange={(e) => setSamplingIntelPrio(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-zinc-500">Speed ({samplingSpeedPrio.toFixed(2)})</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={samplingSpeedPrio}
                    onChange={(e) => setSamplingSpeedPrio(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-zinc-500">Cost ({samplingCostPrio.toFixed(2)})</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={samplingCostPrio}
                    onChange={(e) => setSamplingCostPrio(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={samplingHint}
                  onChange={(e) => setSamplingHint(e.target.value)}
                  placeholder="Model hint (np. gemini)"
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                />
                <input
                  type="number"
                  min={32}
                  max={4096}
                  value={samplingMaxTokens}
                  onChange={(e) => setSamplingMaxTokens(Number(e.target.value) || 512)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 tabular-nums"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={samplingAutoExec}
                    onChange={(e) => setSamplingAutoExec(e.target.checked)}
                  />
                  Wykonaj od razu (pomiń kolejkę HITL)
                </label>
                <button
                  type="button"
                  disabled={busyAction === 'sampling-create'}
                  onClick={() => void handleCreateSampling()}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  {busyAction === 'sampling-create' ? 'Wysyłanie...' : 'Utwórz żądanie Sampling'}
                </button>
              </div>
            </div>

            {/* Sampling HITL Queue */}
            <div className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Kolejka HITL &amp; Historia `sampling/createMessage`
                </div>
                <span className="font-mono text-xs text-zinc-500 tabular-nums">
                  {data.summary.pendingSamplingRequests ?? 0} oczekujących / {data.samplingRequests?.length ?? 0} łącznie
                </span>
              </div>

              {(data.samplingRequests ?? []).length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center text-xs text-zinc-500">
                  Brak żądań sampling/createMessage. Utwórz żądanie w formularzu obok, aby przetestować routing modelu i zatwierdzanie HITL.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {(data.samplingRequests ?? []).slice(0, 20).map((req) => (
                    <div
                      key={req.samplingId}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-3 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {req.originTool}
                          </span>
                          <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                            {req.selectedRouting.tier} → {req.selectedRouting.model}
                          </span>
                        </div>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            req.status === 'completed'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : req.status === 'pending'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>

                      <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        {req.selectedRouting.rationale}
                      </div>

                      {req.status === 'pending' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={busyAction === `samp-approve-${req.samplingId}`}
                            onClick={() => void handleDecideSampling(req.samplingId, 'approve')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Zatwierdź i wykonaj
                          </button>
                          <button
                            type="button"
                            disabled={busyAction === `samp-reject-${req.samplingId}`}
                            onClick={() => void handleDecideSampling(req.samplingId, 'reject')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Odrzuć
                          </button>
                        </div>
                      )}

                      {req.response && (
                        <div className="rounded-lg bg-zinc-950 p-2.5 space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 tabular-nums">
                            <span>
                              {req.response.executionMode} • {req.response.model}
                            </span>
                            <span>
                              {req.response.usageTokens} tok • {req.response.durationMs} ms
                            </span>
                          </div>
                          <pre className="whitespace-pre-wrap text-[11px] font-mono text-emerald-200">
                            {req.response.content.text}
                          </pre>
                        </div>
                      )}

                      {req.rejectionReason && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400">
                          Powód odrzucenia: {req.rejectionReason}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

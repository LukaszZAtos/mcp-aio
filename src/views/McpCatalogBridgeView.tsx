import {
  BookOpen,
  Check,
  Copy,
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
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { ContextGuardArtifactsPanel } from '../components/ContextGuardArtifactsPanel'
import { McpValueBoosterPanel } from '../components/McpValueBoosterPanel'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  BridgedServerRecord,
  CatalogToolItem,
  McpPromptItem,
  McpResourceItem,
  McpResourceTemplateItem,
  NavSection,
} from '../types'

interface McpCatalogBridgeViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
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

function buildTemplateFromSchema(schema?: Record<string, unknown>, requiredOnly = false): string {
  if (!schema || typeof schema.properties !== 'object' || !schema.properties || Array.isArray(schema.properties)) {
    return '{}'
  }
  const props = schema.properties as Record<string, Record<string, unknown>>
  const reqList = Array.isArray(schema.required)
    ? schema.required.filter((x): x is string => typeof x === 'string')
    : []
  const reqSet = new Set(reqList)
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

export function McpCatalogBridgeView({ refreshSignal, onNavigate }: McpCatalogBridgeViewProps) {
  const [tab, setTab] = useState<'catalog' | 'bridge' | 'resources' | 'guards' | 'booster'>('catalog')
  const [groups, setGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [tools, setTools] = useState<CatalogToolItem[]>([])
  const [bridgeServers, setBridgeServers] = useState<BridgedServerRecord[]>([])
  const [bridgeNativeToolsCount, setBridgeNativeToolsCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Catalog filter & workbench state
  const [search, setSearch] = useState('')
  const [groupFilter, setGroupFilter] = useState('all')
  const [policyFilter, setPolicyFilter] = useState<'all' | 'allow' | 'require_approval' | 'deny'>('all')
  const [onlyUsedTools, setOnlyUsedTools] = useState(false)
  const [selectedToolName, setSelectedToolName] = useState<string | null>(null)
  const [argsJson, setArgsJson] = useState('{}')
  const [bypassGate, setBypassGate] = useState(true)
  const [runBusy, setRunBusy] = useState(false)
  const [runResult, setRunResult] = useState<{ isError: boolean; durationMs: number; output: string; sessionId?: string } | null>(null)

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
  const [bridgeCallOutput, setBridgeCallOutput] = useState<string | null>(null)

  // MCP Resources & Prompts Explorer state
  const [resources, setResources] = useState<McpResourceItem[]>([])
  const [resourceTemplates, setResourceTemplates] = useState<McpResourceTemplateItem[]>([])
  const [prompts, setPrompts] = useState<McpPromptItem[]>([])
  const [explorerLoading, setExplorerLoading] = useState(false)
  const [resourceSearch, setResourceSearch] = useState('')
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

  const loadCatalog = useCallback(async () => {
    try {
      const res = await apiRequest<CatalogResponse>('/api/tools/catalog')
      setGroups(Array.isArray(res.groups) ? res.groups : [])
      setTools(Array.isArray(res.tools) ? res.tools : [])
      setBridgeServers(Array.isArray(res.bridgeServers) ? res.bridgeServers : [])
      setBridgeNativeToolsCount(res.bridgeNativeToolsCount ?? 0)
      setSelectedToolName((prev) => prev ?? res.tools?.[0]?.name ?? null)
      setSelectedBridgeServerId((prev) => prev ?? res.bridgeServers?.[0]?.id ?? null)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować katalogu narzędzi MCP.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadExplorer = useCallback(async () => {
    setExplorerLoading(true)
    try {
      const [resData, prmData] = await Promise.all([
        apiRequest<ResourcesResponse>('/api/mcp/resources'),
        apiRequest<PromptsResponse>('/api/mcp/prompts'),
      ])
      setResources(Array.isArray(resData.resources) ? resData.resources : [])
      setResourceTemplates(Array.isArray(resData.resourceTemplates) ? resData.resourceTemplates : [])
      const loadedPrompts = Array.isArray(prmData.prompts) ? prmData.prompts : []
      setPrompts(loadedPrompts)
      if (loadedPrompts.length > 0) {
        setSelectedPromptName((prev) =>
          loadedPrompts.some((p) => p.name === prev) ? prev : loadedPrompts[0]!.name,
        )
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać zasobów i promptów MCP.')
    } finally {
      setExplorerLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog, refreshSignal])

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
    return tools.filter((t) => {
      const grp = t.isBridgedNative ? 'mcp_bridge' : (toolGroupMap.get(t.name) ?? 'other')
      if (groupFilter !== 'all' && grp !== groupFilter) return false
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
  }, [tools, toolGroupMap, groupFilter, policyFilter, onlyUsedTools, search])

  const selectedTool = tools.find((t) => t.name === selectedToolName) ?? null
  const selectedBridge = bridgeServers.find((s) => s.id === selectedBridgeServerId) ?? null
  const selectedBridgedToolMeta =
    selectedBridge?.tools.find((t) => t.name === bridgeToolName) ?? null
  const selectedPrompt = prompts.find((p) => p.name === selectedPromptName) ?? null
  const totalBridgedTools = bridgeServers.reduce((acc, s) => acc + s.tools.length, 0)

  async function handleCopyText(id: string, value: string) {
    const ok = await copyTextSafe(value)
    if (ok) {
      setCopiedId(id)
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000)
    }
  }

  async function handleRunTool() {
    if (!selectedTool) return
    setRunBusy(true)
    setError(null)
    setRunResult(null)
    try {
      let parsedArgs: Record<string, unknown> = {}
      if (argsJson.trim()) {
        const parsed = JSON.parse(argsJson) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Argumenty narzędzia muszą być obiektem JSON (np. {"limit": 10}).')
        }
        parsedArgs = parsed as Record<string, unknown>
      }
      const res = await apiRequest<{ isError: boolean; durationMs: number; output: string; sessionId?: string }>(
        '/api/tools/invoke',
        {
          method: 'POST',
          body: {
            tool: selectedTool.name,
            args: parsedArgs,
            bypassApprovalGate: bypassGate,
          },
        },
      )
      setRunResult(res)
      void loadCatalog()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonania narzędzia.')
    } finally {
      setRunBusy(false)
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
          ? `Zarejestrowano serwer "${res.server.name}", ale synchronizacja narzędzi zgłosiła ostrzeżenie: ${res.syncWarning}`
          : `Zarejestrowano i zsynchronizowano serwer "${res.server.name}" (${res.server.tools.length} narzędzi).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zarejestrować zewnętrznego serwera MCP.')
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
          `UWAGA: Wykryto dryf definicji narzędzi na "${res.server.name}" (${res.server.driftEvents?.length ?? 0} zmian). Serwer objęto kwarantanną do czasu weryfikacji i Re-pin.`,
        )
      } else {
        setFeedback(
          `Zsynchronizowano "${res.server.name}" — odkryto ${res.server.tools.length} narzędzi (SHA-256 zweryfikowany).`,
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd synchronizacji serwera MCP.')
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
        `Zatwierdzono nowe hashe SHA-256 dla "${res.server.name}" (odcisk: ${res.server.pinnedFingerprint?.slice(0, 12) ?? '—'}). Kwarantanna została zdjęta.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zatwierdzić nowych hashy (Re-pin).')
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
            ? `Narzędzia serwera "${res.server.name}" są teraz montowane bezpośrednio jako bridge_* w Katalogu i dla agentów.`
            : `Wyłączono bezpośrednie montowanie bridge_* dla "${res.server.name}" (nadal dostępne przez mcp_bridge_call).`,
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zaktualizować konfiguracji serwera.')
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
      setFeedback('Usunięto zewnętrzny serwer z Mostka MCP.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć serwera.')
    } finally {
      setBridgeBusy(null)
    }
  }

  async function handleCallBridgedTool() {
    if (!selectedBridge || !bridgeToolName.trim()) return
    setBridgeBusy('call')
    setError(null)
    setBridgeCallOutput(null)
    try {
      const parsed = bridgeToolArgsJson.trim() ? JSON.parse(bridgeToolArgsJson) : {}
      const res = await apiRequest<{ outcome: { text: string; isError: boolean } }>(
        `/api/mcp-bridge/servers/${encodeURIComponent(selectedBridge.id)}/call`,
        {
          method: 'POST',
          body: { toolName: bridgeToolName.trim(), arguments: parsed },
        },
      )
      setBridgeCallOutput(res.outcome.text)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wywołania zewnętrznego narzędzia MCP.')
    } finally {
      setBridgeBusy(null)
    }
  }

  async function handleReadResource(uriToRead?: string) {
    const uri = (uriToRead ?? resourceUriInput).trim()
    if (!uri) return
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
      setError(err instanceof Error ? err.message : 'Nie udało się odczytać zasobu MCP.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się wyrenderować promptu MCP.')
    } finally {
      setPromptRenderBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Metrics & Tab Switcher */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Centralny Katalog, Mostek i Eksplorator MCP</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
            Narzędzia w rejestrze: {tools.length} · Grupy: {groups.length} · Mostek: {bridgeServers.length} serwerów (
            {totalBridgedTools} odkrytych, {bridgeNativeToolsCount} natywnych bridge_*)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17]">
            <button
              type="button"
              onClick={() => setTab('catalog')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'catalog'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Katalog Narzędzi ({tools.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('bridge')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'bridge'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Mostek MCP ({bridgeServers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('resources')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'resources'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Zasoby i Prompty MCP
            </button>
            <button
              type="button"
              onClick={() => setTab('guards')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'guards'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Strażnik Kontekstu i Artefakty
            </button>
            <button
              type="button"
              onClick={() => setTab('booster')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'booster'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              10 Filarów Wartości MCP
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadCatalog()
              if (tab === 'resources') void loadExplorer()
            }}
            className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Odśwież katalog"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || explorerLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {tab === 'catalog' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Filterable Tool List */}
          <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Szukaj po nazwie, grupie lub opisie…"
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Filtr grupy narzędzi"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="all">Wszystkie grupy ({groups.length})</option>
                  {groups.map((g) => (
                    <option key={g.group} value={g.group}>
                      {g.group} ({g.tools.length})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filtr polityki bezpieczeństwa"
                  value={policyFilter}
                  onChange={(e) => setPolicyFilter(e.target.value as typeof policyFilter)}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="all">Wszystkie polityki</option>
                  <option value="allow">allow</option>
                  <option value="require_approval">require_approval</option>
                  <option value="deny">deny</option>
                </select>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyUsedTools}
                  onChange={(e) => setOnlyUsedTools(e.target.checked)}
                />
                <span>Pokaż tylko narzędzia z historią wywołań w TraceStore</span>
              </label>
            </div>

            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-12 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : filteredTools.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                Brak narzędzi pasujących do bieżących filtrów.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[560px] overflow-y-auto">
                {filteredTools.map((tool) => {
                  const grp = tool.isBridgedNative ? 'mcp_bridge' : (toolGroupMap.get(tool.name) ?? 'other')
                  const action = tool.policy?.action ?? 'allow'
                  return (
                    <button
                      key={tool.name}
                      type="button"
                      onClick={() => {
                        setSelectedToolName(tool.name)
                        setArgsJson(buildTemplateFromSchema(tool.inputSchema, true))
                        setRunResult(null)
                      }}
                      className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                        selectedToolName === tool.name
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold truncate">{tool.name}</span>
                        <span
                          className={`text-[11px] font-mono shrink-0 ${
                            action === 'require_approval'
                              ? 'text-amber-600 dark:text-amber-400'
                              : action === 'deny'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {action}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 font-mono tabular-nums">
                        {grp} · {tool.title}
                        {tool.stats ? ` · ${tool.stats.calls} wyw. (${tool.stats.p50Ms} ms)` : ''}
                      </p>
                    </button>
                  )
                })}
              </div>
            )}
          </section>

          {/* Right: Tool Inspector & Live Test Runner */}
          <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            {!selectedTool ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Wybierz narzędzie z listy, aby przejrzeć jego schemat parametrów, statystyki wywołań i wykonać testowe wywołanie.
              </p>
            ) : (
              <>
                <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-mono font-semibold">{selectedTool.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                      Grupa: {selectedTool.isBridgedNative ? 'mcp_bridge' : (toolGroupMap.get(selectedTool.name) ?? 'other')} · Polityka:{' '}
                      {selectedTool.policy?.action ?? 'allow'} · Ryzyko: {selectedTool.policy?.riskLevel ?? 'low'}
                      {selectedTool.stats
                        ? ` · Telemetria: ${selectedTool.stats.calls} wyw. / ${selectedTool.stats.errors} błędów / p50 ${selectedTool.stats.p50Ms} ms / ~${selectedTool.stats.averageTokens} tok`
                        : ' · Brak zarejestrowanych wywołań'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('approvals')}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Edytuj w Bramce Zgód
                  </button>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {selectedTool.description}
                </p>

                <div>
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Schemat wejściowy (JSON Schema)</p>
                  <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-48">
                    {JSON.stringify(selectedTool.inputSchema ?? {}, null, 2)}
                  </pre>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="tool-args-json" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Argumenty wywołania (JSON)
                    </label>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setArgsJson(buildTemplateFromSchema(selectedTool.inputSchema, false))}
                        className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        Wypełnij wszystkie pola ze schematu
                      </button>
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bypassGate}
                          onChange={(e) => setBypassGate(e.target.checked)}
                        />
                        <span>Tryb administratora (pomiń Bramkę Zgód)</span>
                      </label>
                    </div>
                  </div>
                  <textarea
                    id="tool-args-json"
                    rows={5}
                    value={argsJson}
                    onChange={(e) => setArgsJson(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    disabled={runBusy}
                    onClick={() => void handleRunTool()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{runBusy ? 'Wykonywanie…' : `Uruchom ${selectedTool.name}`}</span>
                  </button>

                  {runResult && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Wynik:{' '}
                        <span className={runResult.isError ? 'text-red-500' : 'text-emerald-500'}>
                          {runResult.isError ? 'błąd' : 'sukces'}
                        </span>{' '}
                        · Czas: {runResult.durationMs} ms
                        {runResult.sessionId ? ` · Sesja: ${runResult.sessionId}` : ''}
                      </p>
                      <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-64 whitespace-pre-wrap break-all">
                        {runResult.output}
                      </pre>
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
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold">Zarejestrowane zewnętrzne serwery MCP</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Poświadczenia pobierane są wyłącznie z zaszyfrowanego Skarbca po stronie serwera
                </p>
              </div>
              {bridgeServers.length === 0 ? (
                <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
                  Nie podpięto jeszcze żadnego zewnętrznego serwera MCP. Użyj formularza poniżej, aby dodać serwer HTTP, SSE lub stdio.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {bridgeServers.map((srv) => (
                    <div
                      key={srv.id}
                      onClick={() => setSelectedBridgeServerId(srv.id)}
                      className={`px-5 py-3.5 cursor-pointer transition-colors ${
                        selectedBridgeServerId === srv.id
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{srv.name}</span>
                        <span
                          className={`text-[11px] font-mono ${
                            srv.pinStatus === 'drift_detected'
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : srv.enabled
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-500'
                          }`}
                        >
                          {srv.pinStatus === 'drift_detected'
                            ? 'KWARANTANNA (dryf SHA-256)'
                            : srv.enabled
                              ? 'aktywny'
                              : 'wstrzymany'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {srv.transport} · {srv.url || `${srv.command} ${srv.args.join(' ')}`}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        Narzędzia: {srv.tools.length} · Pin:{' '}
                        {srv.pinStatus === 'drift_detected'
                          ? `DRYF (${srv.driftEvents?.length ?? 0})`
                          : srv.pinStatus === 'pinned'
                            ? `SHA-256 ${srv.pinnedFingerprint?.slice(0, 8) ?? ''}`
                            : 'brak'}{' '}
                        · Sync: {formatTimestamp(srv.lastSyncAt)}
                      </p>
                      {srv.lastError && <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 break-words">{srv.lastError}</p>}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Add External Server Form */}
            <form
              onSubmit={(e) => void handleAddBridge(e)}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
            >
              <h3 className="text-sm font-semibold">Podłącz zewnętrzny serwer MCP</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bridge-name" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                    Nazwa serwera
                  </label>
                  <input
                    id="bridge-name"
                    required
                    value={bridgeName}
                    onChange={(e) => setBridgeName(e.target.value)}
                    placeholder="np. GitHub MCP"
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label htmlFor="bridge-transport" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                    Transport
                  </label>
                  <select
                    id="bridge-transport"
                    value={bridgeTransport}
                    onChange={(e) => setBridgeTransport(e.target.value as typeof bridgeTransport)}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                    <label htmlFor="bridge-cmd" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                      Program (node, npx, uvx, python3)
                    </label>
                    <input
                      id="bridge-cmd"
                      required
                      value={bridgeCommand}
                      onChange={(e) => setBridgeCommand(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="bridge-args" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                      Argumenty CLI
                    </label>
                    <input
                      id="bridge-args"
                      value={bridgeArgsText}
                      onChange={(e) => setBridgeArgsText(e.target.value)}
                      placeholder="-y @modelcontextprotocol/server-..."
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="bridge-url" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                    Adres URL endpointu MCP (https://)
                  </label>
                  <input
                    id="bridge-url"
                    required
                    type="url"
                    value={bridgeUrl}
                    onChange={(e) => setBridgeUrl(e.target.value)}
                    placeholder="https://mcp.example.com/mcp"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bridge-secret" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                    Nazwa sekretu ze Skarbca (opcjonalnie)
                  </label>
                  <input
                    id="bridge-secret"
                    value={bridgeSecretName}
                    onChange={(e) => setBridgeSecretName(e.target.value)}
                    placeholder="np. github-mcp-token"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                {bridgeTransport === 'stdio' && (
                  <div>
                    <label htmlFor="bridge-envvar" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                      Nazwa zmiennej ENV dla sekretu
                    </label>
                    <input
                      id="bridge-envvar"
                      value={bridgeEnvVarName}
                      onChange={(e) => setBridgeEnvVarName(e.target.value)}
                      placeholder="np. GITHUB_TOKEN"
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={bridgeExposeNative}
                  onChange={(e) => setBridgeExposeNative(e.target.checked)}
                />
                <span>Montuj odkryte narzędzia bezpośrednio jako bridge_* (chronione Bramką Zgód)</span>
              </label>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('access')}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Zarządzaj sekretami
                </button>
                <button
                  type="submit"
                  disabled={bridgeBusy === 'add'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{bridgeBusy === 'add' ? 'Łączenie…' : 'Dodaj i synchronizuj'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right: Selected Bridged Server Details & Call Bench */}
          <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            {!selectedBridge ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Unplug className="w-4 h-4 shrink-0" />
                <span>Wybierz podłączony serwer MCP, aby przeglądać odkryte narzędzia i testować wywołania przez mostek.</span>
              </div>
            ) : (
              <>
                <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold">{selectedBridge.name}</h3>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      ID: {selectedBridge.id} · {selectedBridge.transport} · sekret: {selectedBridge.secretName ?? 'brak'}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums mt-1 flex items-center gap-1.5">
                      {selectedBridge.pinStatus === 'drift_detected' ? (
                        <>
                          <ShieldAlert className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                          <span className="text-red-600 dark:text-red-400 font-semibold">
                            KWARANTANNA (ochrona Tool-Poisoning) · wywołania zablokowane
                          </span>
                        </>
                      ) : selectedBridge.pinStatus === 'pinned' ? (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Przypięty SHA-256: {selectedBridge.pinnedFingerprint?.slice(0, 14) ?? '—'} ·{' '}
                            {formatTimestamp(selectedBridge.pinnedAt ?? null)}
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          Status pinowania SHA-256: oczekuje na pierwszą synchronizację
                        </span>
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
                          ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                          : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {selectedBridge.exposeNativeTools ? 'Montowanie bridge_*: WŁ.' : 'Montuj jako bridge_*'}
                    </button>
                    <button
                      type="button"
                      disabled={bridgeBusy === selectedBridge.id}
                      onClick={() => void handleSyncBridge(selectedBridge.id)}
                      className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Synchronizuj narzędzia
                    </button>
                    <button
                      type="button"
                      disabled={bridgeBusy === selectedBridge.id}
                      onClick={() => void handlePatchBridge(selectedBridge, { enabled: !selectedBridge.enabled })}
                      className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {selectedBridge.enabled ? 'Wstrzymaj' : 'Aktywuj'}
                    </button>
                    {confirmDeleteId === selectedBridge.id ? (
                      <button
                        type="button"
                        disabled={bridgeBusy === selectedBridge.id}
                        onClick={() => void handleDeleteBridge(selectedBridge.id)}
                        className="px-3 py-1.5 text-xs rounded-md bg-red-600 text-white hover:bg-red-500 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Potwierdź usunięcie
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedBridge.id)}
                        className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        aria-label="Usuń serwer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {selectedBridge.pinStatus === 'drift_detected' && (
                  <div
                    role="alert"
                    className="p-4 rounded-md bg-red-50/80 dark:bg-red-950/30 border border-red-300 dark:border-red-900/80 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                          Wykryto nieautoryzowaną zmianę definicji narzędzi (Rug-Pull / Tool-Poisoning)
                        </p>
                        <p className="text-xs text-slate-700 dark:text-slate-300">
                          Wywołania tego serwera oraz montowanie natywne bridge_* zostały automatycznie zablokowane. Sprawdź poniższe zmiany i zatwierdź nowe hashe SHA-256 tylko jeśli aktualizacja jest zamierzona.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={bridgeBusy === selectedBridge.id}
                        onClick={() => void handleRepinBridge(selectedBridge.id)}
                        className="px-3.5 py-2 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {bridgeBusy === selectedBridge.id ? 'Zatwierdzanie…' : 'Zatwierdź nowe hashe (Re-pin)'}
                      </button>
                    </div>
                    {(selectedBridge.driftEvents ?? []).length > 0 && (
                      <div className="divide-y divide-red-200 dark:divide-red-900/60 border-t border-red-200 dark:border-red-900/60 pt-2 space-y-2">
                        {(selectedBridge.driftEvents ?? []).map((ev) => (
                          <div key={`${ev.toolName}-${ev.kind}`} className="pt-2 first:pt-0 text-[11px] space-y-0.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {ev.toolName} ·{' '}
                                {ev.kind === 'modified'
                                  ? 'ZMODYFIKOWANE'
                                  : ev.kind === 'added'
                                    ? 'DODANE'
                                    : 'USUNIĘTE'}
                              </span>
                              <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                                {ev.oldHash ? ev.oldHash.slice(0, 10) : 'brak'} → {ev.newHash ? ev.newHash.slice(0, 10) : 'brak'}
                              </span>
                            </div>
                            {ev.oldDescription && ev.oldDescription !== ev.newDescription && (
                              <p className="text-slate-600 dark:text-slate-400 break-words">
                                Poprzedni opis: {ev.oldDescription}
                              </p>
                            )}
                            {ev.newDescription && (
                              <p className="text-red-700 dark:text-red-300 break-words">
                                Nowy opis: {ev.newDescription}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Odkryte narzędzia ({selectedBridge.tools.length})
                  </p>
                  {selectedBridge.tools.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Brak odkrytych narzędzi. Kliknij „Synchronizuj narzędzia", aby pobrać katalog ze zdalnego serwera.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md max-h-56 overflow-y-auto">
                      {selectedBridge.tools.map((t) => (
                        <button
                          key={t.name}
                          type="button"
                          onClick={() => {
                            setBridgeToolName(t.name)
                            setBridgeToolArgsJson(buildTemplateFromSchema(t.inputSchema, false))
                            setBridgeCallOutput(null)
                          }}
                          className={`w-full px-3 py-2 text-left cursor-pointer ${
                            bridgeToolName === t.name
                              ? 'bg-blue-50/70 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-mono font-medium truncate">{t.name}</p>
                            {t.schemaHash && (
                              <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                                sha256:{t.schemaHash.slice(0, 10)}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{t.description || 'Brak opisu'}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {selectedBridgedToolMeta?.inputSchema && (
                  <div>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Schemat wybranego narzędzia ({selectedBridgedToolMeta.name})
                    </p>
                    <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-40">
                      {JSON.stringify(selectedBridgedToolMeta.inputSchema, null, 2)}
                    </pre>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Wywołanie narzędzia przez mostek</p>
                  <input
                    type="text"
                    value={bridgeToolName}
                    onChange={(e) => setBridgeToolName(e.target.value)}
                    placeholder="Nazwa zewnętrznego narzędzia…"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <textarea
                    rows={4}
                    value={bridgeToolArgsJson}
                    onChange={(e) => setBridgeToolArgsJson(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    disabled={
                      bridgeBusy === 'call' ||
                      !bridgeToolName.trim() ||
                      selectedBridge.pinStatus === 'drift_detected'
                    }
                    onClick={() => void handleCallBridgedTool()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {selectedBridge.pinStatus === 'drift_detected'
                        ? 'Zablokowane (Kwarantanna SHA-256)'
                        : bridgeBusy === 'call'
                          ? 'Wywoływanie…'
                          : 'Wywołaj narzędzie'}
                    </span>
                  </button>
                  {bridgeCallOutput !== null && (
                    <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-56 whitespace-pre-wrap break-all">
                      {bridgeCallOutput}
                    </pre>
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
          <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold">Zasoby MCP (resources/list &amp; templates)</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Statyczne: {resources.length} · Szablony URI: {resourceTemplates.length}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadExplorer()}
                className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Odśwież
              </button>
            </div>

            {explorerLoading && resources.length === 0 ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Zarejestrowane zasoby i szablony URI
                    </p>
                    <input
                      type="text"
                      value={resourceSearch}
                      onChange={(e) => setResourceSearch(e.target.value)}
                      placeholder="Filtruj URI lub opis…"
                      className="w-48 px-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md max-h-60 overflow-y-auto">
                        {visibleResources.map((r) => (
                          <button
                            key={r.uri}
                            type="button"
                            onClick={() => void handleReadResource(r.uri)}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                          >
                            <p className="text-xs font-mono font-semibold truncate">{r.uri}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {r.title || r.name} · {r.mimeType ?? 'text/plain'}
                            </p>
                          </button>
                        ))}
                        {visibleTemplates.map((tmpl) => (
                          <button
                            key={tmpl.uriTemplate}
                            type="button"
                            onClick={() => setResourceUriInput(tmpl.uriTemplate)}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                          >
                            <p className="text-xs font-mono font-semibold truncate text-blue-600 dark:text-blue-400">
                              {tmpl.uriTemplate}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              Szablon · {tmpl.title || tmpl.name} · {tmpl.mimeType ?? 'application/json'}
                            </p>
                          </button>
                        ))}
                        {visibleResources.length === 0 && visibleTemplates.length === 0 && (
                          <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                            {q ? 'Brak zasobów pasujących do filtra.' : 'Brak zarejestrowanych zasobów MCP.'}
                          </p>
                        )}
                      </div>
                    )
                  })()}
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label htmlFor="mcp-resource-uri" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Odczytaj zasób po URI (`resources/read`)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="mcp-resource-uri"
                      type="text"
                      value={resourceUriInput}
                      onChange={(e) => setResourceUriInput(e.target.value)}
                      placeholder="np. agentenv://manual lub agentenv://memory/klucz"
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                    <button
                      type="button"
                      disabled={resourceReadBusy || !resourceUriInput.trim()}
                      onClick={() => void handleReadResource()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      <span>{resourceReadBusy ? 'Odczyt…' : 'Czytaj URI'}</span>
                    </button>
                  </div>
                </div>

                {resourceReadResult && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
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
                        className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedId === 'resource' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === 'resource' ? 'Skopiowano' : 'Kopiuj'}
                      </button>
                    </div>
                    <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-80 whitespace-pre-wrap break-words">
                      {resourceReadResult.contents.map((c) => c.text ?? JSON.stringify(c, null, 2)).join('\n\n')}
                    </pre>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Right: MCP Prompts Inspector & Live Briefing Renderer */}
          <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <MessageSquareText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold">Prompty MCP (prompts/list &amp; prompts/get)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Zarejestrowane prompty serwerowe: {prompts.length}
                </p>
              </div>
            </div>

            {prompts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {explorerLoading ? 'Ładowanie promptów MCP…' : 'Brak zarejestrowanych promptów MCP.'}
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <label htmlFor="mcp-prompt-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Wybierz prompt MCP
                  </label>
                  <select
                    id="mcp-prompt-select"
                    value={selectedPromptName}
                    onChange={(e) => {
                      setSelectedPromptName(e.target.value)
                      setPromptArgValues({})
                      setPromptRenderResult(null)
                    }}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {selectedPrompt.description || 'Brak opisu promptu.'}
                    </p>

                    {(selectedPrompt.arguments ?? []).length > 0 && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Argumenty promptu</p>
                        {(selectedPrompt.arguments ?? []).map((arg) => (
                          <div key={arg.name}>
                            <label
                              htmlFor={`prompt-arg-${arg.name}`}
                              className="block text-xs text-slate-600 dark:text-slate-300 mb-1 font-mono"
                            >
                              {arg.name}
                              {arg.required ? ' *' : ''}
                              {arg.description ? (
                                <span className="font-sans text-slate-500 dark:text-slate-400"> — {arg.description}</span>
                              ) : null}
                            </label>
                            <input
                              id={`prompt-arg-${arg.name}`}
                              type="text"
                              value={promptArgValues[arg.name] ?? ''}
                              onChange={(e) =>
                                setPromptArgValues((prev) => ({ ...prev, [arg.name]: e.target.value }))
                              }
                              className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={promptRenderBusy}
                      onClick={() => void handleRenderPrompt()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{promptRenderBusy ? 'Renderowanie…' : `Renderuj prompt ${selectedPrompt.name}`}</span>
                    </button>
                  </div>
                )}

                {promptRenderResult && (
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        Wyrenderowano: {promptRenderResult.name} ({promptRenderResult.messages.length} wiadomości)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            'prompt',
                            promptRenderResult.messages.map((m) => m.content?.text ?? '').join('\n\n'),
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedId === 'prompt' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === 'prompt' ? 'Skopiowano' : 'Kopiuj treść'}
                      </button>
                    </div>
                    <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-80 whitespace-pre-wrap break-words">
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

      {tab === 'guards' && <ContextGuardArtifactsPanel refreshSignal={refreshSignal} />}
      {tab === 'booster' && <McpValueBoosterPanel refreshSignal={refreshSignal} />}
    </div>
  )
}

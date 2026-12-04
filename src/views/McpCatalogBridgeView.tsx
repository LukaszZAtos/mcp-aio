import { Play, Plus, RefreshCw, Search, Trash2, Unplug } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type { BridgedServerRecord, CatalogToolItem, NavSection } from '../types'

interface McpCatalogBridgeViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

interface CatalogResponse {
  groups: Array<{ group: string; tools: string[] }>
  tools: CatalogToolItem[]
  bridgeServers: BridgedServerRecord[]
}

export function McpCatalogBridgeView({ refreshSignal, onNavigate }: McpCatalogBridgeViewProps) {
  const [tab, setTab] = useState<'catalog' | 'bridge'>('catalog')
  const [groups, setGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [tools, setTools] = useState<CatalogToolItem[]>([])
  const [bridgeServers, setBridgeServers] = useState<BridgedServerRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Catalog filter & workbench state
  const [search, setSearch] = useState('')
  const [groupFilter, setGroupFilter] = useState('all')
  const [policyFilter, setPolicyFilter] = useState<'all' | 'allow' | 'require_approval' | 'deny'>('all')
  const [selectedToolName, setSelectedToolName] = useState<string | null>(null)
  const [argsJson, setArgsJson] = useState('{}')
  const [bypassGate, setBypassGate] = useState(true)
  const [runBusy, setRunBusy] = useState(false)
  const [runResult, setRunResult] = useState<{ isError: boolean; durationMs: number; output: string } | null>(null)

  // Bridge form state
  const [bridgeName, setBridgeName] = useState('')
  const [bridgeTransport, setBridgeTransport] = useState<'streamable-http' | 'sse' | 'stdio'>('streamable-http')
  const [bridgeUrl, setBridgeUrl] = useState('')
  const [bridgeCommand, setBridgeCommand] = useState('npx')
  const [bridgeArgsText, setBridgeArgsText] = useState('')
  const [bridgeSecretName, setBridgeSecretName] = useState('')
  const [bridgeEnvVarName, setBridgeEnvVarName] = useState('')
  const [bridgeBusy, setBridgeBusy] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Bridged tool call bench
  const [selectedBridgeServerId, setSelectedBridgeServerId] = useState<string | null>(null)
  const [bridgeToolName, setBridgeToolName] = useState('')
  const [bridgeToolArgsJson, setBridgeToolArgsJson] = useState('{}')
  const [bridgeCallOutput, setBridgeCallOutput] = useState<string | null>(null)

  const loadCatalog = useCallback(async () => {
    try {
      const res = await apiRequest<CatalogResponse>('/api/tools/catalog')
      setGroups(Array.isArray(res.groups) ? res.groups : [])
      setTools(Array.isArray(res.tools) ? res.tools : [])
      setBridgeServers(Array.isArray(res.bridgeServers) ? res.bridgeServers : [])
      setSelectedToolName((prev) => prev ?? res.tools?.[0]?.name ?? null)
      setSelectedBridgeServerId((prev) => prev ?? res.bridgeServers?.[0]?.id ?? null)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować katalogu narzędzi MCP.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog, refreshSignal])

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
      const grp = toolGroupMap.get(t.name) ?? 'other'
      if (groupFilter !== 'all' && grp !== groupFilter) return false
      if (policyFilter !== 'all' && (t.policy?.action ?? 'allow') !== policyFilter) return false
      if (!q) return true
      return (
        t.name.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        grp.toLowerCase().includes(q)
      )
    })
  }, [tools, toolGroupMap, groupFilter, policyFilter, search])

  const selectedTool = tools.find((t) => t.name === selectedToolName) ?? null
  const selectedBridge = bridgeServers.find((s) => s.id === selectedBridgeServerId) ?? null
  const totalBridgedTools = bridgeServers.reduce((acc, s) => acc + s.tools.length, 0)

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
      const res = await apiRequest<{ isError: boolean; durationMs: number; output: string }>('/api/tools/run', {
        method: 'POST',
        body: {
          tool: selectedTool.name,
          args: parsedArgs,
          bypassApprovalGate: bypassGate,
        },
      })
      setRunResult(res)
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
      const res = await apiRequest<{ server: BridgedServerRecord; syncWarning?: string | null }>('/api/mcp-bridge/servers', {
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
        },
      })
      setBridgeName('')
      setBridgeUrl('')
      setBridgeArgsText('')
      setBridgeSecretName('')
      setBridgeEnvVarName('')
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
      const res = await apiRequest<{ server: BridgedServerRecord }>(`/api/mcp-bridge/servers/${encodeURIComponent(id)}/sync`, {
        method: 'POST',
      })
      await loadCatalog()
      setFeedback(`Zsynchronizowano "${res.server.name}" — odkryto ${res.server.tools.length} narzędzi.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd synchronizacji serwera MCP.')
    } finally {
      setBridgeBusy(null)
    }
  }

  async function handleToggleBridge(server: BridgedServerRecord) {
    setBridgeBusy(server.id)
    setError(null)
    try {
      await apiRequest(`/api/mcp-bridge/servers/${encodeURIComponent(server.id)}`, {
        method: 'PATCH',
        body: { enabled: !server.enabled },
      })
      await loadCatalog()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić stanu serwera.')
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

  return (
    <div className="space-y-6">
      {/* Header Metrics & Tab Switcher */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Centralny Katalog i Mostek MCP</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
            Wbudowane narzędzia: {tools.length} · Grupy: {groups.length} · Zewnętrzne serwery: {bridgeServers.length} ({totalBridgedTools} narzędzi)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17]">
            <button
              type="button"
              onClick={() => setTab('catalog')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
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
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'bridge'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Mostek MCP ({bridgeServers.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadCatalog()}
            className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Odśwież katalog"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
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

      {tab === 'catalog' ? (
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
                  const grp = toolGroupMap.get(tool.name) ?? 'other'
                  const action = tool.policy?.action ?? 'allow'
                  return (
                    <button
                      key={tool.name}
                      type="button"
                      onClick={() => {
                        setSelectedToolName(tool.name)
                        setArgsJson('{}')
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
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {grp} · {tool.title}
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
                Wybierz narzędzie z listy, aby przejrzeć jego schemat parametrów, regułę polityki i wykonać testowe wywołanie.
              </p>
            ) : (
              <>
                <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-mono font-semibold">{selectedTool.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Grupa: <span className="font-mono">{toolGroupMap.get(selectedTool.name) ?? 'other'}</span> · Polityka:{' '}
                      <span className="font-mono">{selectedTool.policy?.action ?? 'allow'}</span> · Ryzyko:{' '}
                      <span className="font-mono">{selectedTool.policy?.riskLevel ?? 'low'}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('approvals')}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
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
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="tool-args-json" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Argumenty wywołania (JSON)
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bypassGate}
                        onChange={(e) => setBypassGate(e.target.checked)}
                      />
                      <span>Tryb administratora (pomiń Bramkę Zgód)</span>
                    </label>
                  </div>
                  <textarea
                    id="tool-args-json"
                    rows={4}
                    value={argsJson}
                    onChange={(e) => setArgsJson(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    disabled={runBusy}
                    onClick={() => void handleRunTool()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{runBusy ? 'Wykonywanie…' : `Uruchom ${selectedTool.name}`}</span>
                  </button>

                  {runResult && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Wynik: <span className={runResult.isError ? 'text-red-500' : 'text-emerald-500'}>{runResult.isError ? 'błąd' : 'sukces'}</span> · Czas: {runResult.durationMs} ms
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
      ) : (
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
                        <span className={`text-[11px] font-mono ${srv.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                          {srv.enabled ? 'aktywny' : 'wstrzymany'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {srv.transport} · {srv.url || `${srv.command} ${srv.args.join(' ')}`}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        Narzędzia: {srv.tools.length} · Sync: {formatTimestamp(srv.lastSyncAt)}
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
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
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
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={bridgeBusy === selectedBridge.id}
                      onClick={() => void handleSyncBridge(selectedBridge.id)}
                      className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Synchronizuj narzędzia
                    </button>
                    <button
                      type="button"
                      disabled={bridgeBusy === selectedBridge.id}
                      onClick={() => void handleToggleBridge(selectedBridge)}
                      className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {selectedBridge.enabled ? 'Wstrzymaj' : 'Aktywuj'}
                    </button>
                    {confirmDeleteId === selectedBridge.id ? (
                      <button
                        type="button"
                        disabled={bridgeBusy === selectedBridge.id}
                        onClick={() => void handleDeleteBridge(selectedBridge.id)}
                        className="px-3 py-1.5 text-xs rounded-md bg-red-600 text-white hover:bg-red-500 cursor-pointer"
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
                            setBridgeToolArgsJson('{}')
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                        >
                          <p className="text-xs font-mono font-medium">{t.name}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{t.description || 'Brak opisu'}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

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
                    rows={3}
                    value={bridgeToolArgsJson}
                    onChange={(e) => setBridgeToolArgsJson(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    disabled={bridgeBusy === 'call' || !bridgeToolName.trim()}
                    onClick={() => void handleCallBridgedTool()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{bridgeBusy === 'call' ? 'Wywoływanie…' : 'Wywołaj narzędzie'}</span>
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
    </div>
  )
}

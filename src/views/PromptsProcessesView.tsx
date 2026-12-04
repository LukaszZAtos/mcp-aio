import {
  Check,
  Copy,
  FileCode2,
  Play,
  Plus,
  RefreshCw,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  ManagedProcessSummary,
  McpResourceCatalogItem,
  PromptTemplateRecord,
} from '../types'

interface PromptsProcessesViewProps {
  refreshSignal: number
}

export function PromptsProcessesView({ refreshSignal }: PromptsProcessesViewProps) {
  const [subTab, setSubTab] = useState<'prompts' | 'processes'>('prompts')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Prompts & MCP Resources state
  const [prompts, setPrompts] = useState<PromptTemplateRecord[]>([])
  const [resources, setResources] = useState<McpResourceCatalogItem[]>([])
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null)
  const [renderArgs, setRenderArgs] = useState<Record<string, string>>({})
  const [renderedOutput, setRenderedOutput] = useState<string | null>(null)
  const [copiedRendered, setCopiedRendered] = useState(false)

  const [showPromptForm, setShowPromptForm] = useState(false)
  const [newSlug, setNewSlug] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newCategory, setNewCategory] = useState('custom')
  const [newTemplate, setNewTemplate] = useState('Przeanalizuj {{target}} i przygotuj plan zmian dla {{goal}}.')
  const [savingPrompt, setSavingPrompt] = useState(false)

  // Background Processes state
  const [processes, setProcesses] = useState<ManagedProcessSummary[]>([])
  const [procName, setProcName] = useState('')
  const [procCommand, setProcCommand] = useState('')
  const [procWorkdir, setProcWorkdir] = useState<'sandbox' | 'workspace'>('sandbox')
  const [procCwd, setProcCwd] = useState('.')
  const [startingProc, setStartingProc] = useState(false)
  const [selectedProcId, setSelectedProcId] = useState<string | null>(null)
  const [procLogs, setProcLogs] = useState<string[]>([])

  const loadData = useCallback(async () => {
    try {
      const [pRes, procRes] = await Promise.all([
        apiRequest<{ prompts: PromptTemplateRecord[]; resources: McpResourceCatalogItem[] }>('/api/prompts'),
        apiRequest<{ processes: ManagedProcessSummary[] }>('/api/processes'),
      ])
      setPrompts(pRes.prompts)
      setResources(pRes.resources)
      setSelectedSlug((prev) => prev ?? pRes.prompts[0]?.slug ?? null)
      setProcesses(procRes.processes)
      setSelectedProcId((prev) => prev ?? procRes.processes[0]?.id ?? null)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać szablonów promptów i procesów.')
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  const loadProcessLogs = useCallback(async (id: string) => {
    try {
      const res = await apiRequest<{ process: ManagedProcessSummary; lines: string[] }>(
        `/api/processes/${encodeURIComponent(id)}/logs?tail=150`,
      )
      setProcLogs(res.lines)
    } catch {
      setProcLogs([])
    }
  }, [])

  useEffect(() => {
    if (!selectedProcId) {
      setProcLogs([])
      return
    }
    void loadProcessLogs(selectedProcId)
  }, [selectedProcId, refreshSignal, loadProcessLogs])

  const selectedPrompt = prompts.find((p) => p.slug === selectedSlug) ?? null

  async function handleRenderPrompt(e: FormEvent) {
    e.preventDefault()
    if (!selectedPrompt) return
    setError(null)
    try {
      const res = await apiRequest<{ rendered: string; missingRequired: string[] }>(
        `/api/prompts/${encodeURIComponent(selectedPrompt.slug)}/render`,
        {
          method: 'POST',
          body: { arguments: renderArgs },
        },
      )
      setRenderedOutput(res.rendered)
      if (res.missingRequired.length > 0) {
        setFeedback(`Wyrenderowano z brakującymi polami wymaganymi: ${res.missingRequired.join(', ')}.`)
      } else {
        setFeedback('Wyrenderowano gotowy prompt.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wyrenderować promptu.')
    }
  }

  async function handleSavePrompt(e: FormEvent) {
    e.preventDefault()
    setSavingPrompt(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ prompt: PromptTemplateRecord }>('/api/prompts', {
        method: 'POST',
        body: {
          slug: newSlug.trim(),
          title: newTitle.trim(),
          description: newDesc.trim(),
          category: newCategory.trim() || 'custom',
          template: newTemplate,
        },
      })
      setSelectedSlug(res.prompt.slug)
      setShowPromptForm(false)
      setNewSlug('')
      setNewTitle('')
      setNewDesc('')
      setFeedback(`Zapisano szablon promptu "${res.prompt.slug}" (dostępny także przez MCP prompts/get).`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać promptu.')
    } finally {
      setSavingPrompt(false)
    }
  }

  async function handleDeletePrompt(slug: string) {
    setError(null)
    try {
      await apiRequest(`/api/prompts/${encodeURIComponent(slug)}`, { method: 'DELETE' })
      if (selectedSlug === slug) setSelectedSlug(null)
      setFeedback(`Usunięto szablon "${slug}".`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć szablonu.')
    }
  }

  async function handleStartProcess(e: FormEvent) {
    e.preventDefault()
    if (!procCommand.trim()) return
    setStartingProc(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ process: ManagedProcessSummary }>('/api/processes/start', {
        method: 'POST',
        body: {
          name: procName.trim() || undefined,
          command: procCommand.trim(),
          workdir: procWorkdir,
          cwd: procCwd.trim() || '.',
        },
      })
      setProcName('')
      setProcCommand('')
      setSelectedProcId(res.process.id)
      setFeedback(`Uruchomiono proces ${res.process.id} (PID: ${res.process.pid ?? '—'}).`)
      await loadData()
      setTimeout(() => void loadProcessLogs(res.process.id), 350)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić procesu.')
    } finally {
      setStartingProc(false)
    }
  }

  async function handleStopProcess(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/processes/${encodeURIComponent(id)}/stop`, { method: 'POST' })
      setFeedback(`Zatrzymano proces ${id}.`)
      await loadData()
      await loadProcessLogs(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zatrzymać procesu.')
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('prompts')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'prompts'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Szablony Promptów i Zasoby MCP ({prompts.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('processes')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'processes'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Procesy w Tle ({processes.filter((p) => p.status === 'running').length} aktywnych)
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'prompts' && (
            <button
              type="button"
              onClick={() => setShowPromptForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showPromptForm ? 'Zamknij formularz' : 'Nowy szablon promptu'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Odśwież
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

      {subTab === 'prompts' ? (
        <div className="space-y-5">
          {showPromptForm && (
            <form
              onSubmit={handleSavePrompt}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold">Nowy szablon promptu MCP (zmienne {'{{nazwa}}'} wykrywane automatycznie)</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Slug</label>
                  <input
                    type="text"
                    required
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                    placeholder="np. security-audit"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Tytuł</label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Audyt bezpieczeństwa"
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Kategoria</label>
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Opis</label>
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Treść szablonu</label>
                <textarea
                  rows={4}
                  required
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPromptForm(false)}
                  className="px-3.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={savingPrompt}
                  className="px-4 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {savingPrompt ? 'Zapisywanie…' : 'Zapisz szablon'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <aside className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold">Biblioteka szablonów ({prompts.length})</h2>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {prompts.map((p) => (
                  <button
                    key={p.slug}
                    type="button"
                    onClick={() => {
                      setSelectedSlug(p.slug)
                      setRenderArgs({})
                      setRenderedOutput(null)
                    }}
                    className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                      p.slug === selectedSlug ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <p className="text-xs font-semibold">{p.title}</p>
                    <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                      {p.slug} · {p.category} · {p.arguments.length} param.
                    </p>
                  </button>
                ))}
              </div>
            </aside>

            <div className="lg:col-span-8 space-y-5">
              {selectedPrompt && (
                <form
                  onSubmit={handleRenderPrompt}
                  className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <h3 className="text-base font-semibold">{selectedPrompt.title}</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{selectedPrompt.description}</p>
                      <p className="text-[11px] font-mono text-slate-500 mt-1">
                        URI: agentenv://prompts/{selectedPrompt.slug}
                      </p>
                    </div>
                    {!selectedPrompt.builtin && (
                      <button
                        type="button"
                        onClick={() => void handleDeletePrompt(selectedPrompt.slug)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Usuń
                      </button>
                    )}
                  </div>

                  <pre className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs font-mono whitespace-pre-wrap">
                    {selectedPrompt.template}
                  </pre>

                  {selectedPrompt.arguments.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {selectedPrompt.arguments.map((arg) => (
                        <div key={arg.name}>
                          <label className="block text-xs font-medium mb-1">
                            <span className="font-mono">{arg.name}</span>
                            {arg.required ? ' *' : ''} — <span className="text-slate-500 font-normal">{arg.description}</span>
                          </label>
                          <input
                            type="text"
                            value={renderArgs[arg.name] ?? ''}
                            onChange={(e) => setRenderArgs((prev) => ({ ...prev, [arg.name]: e.target.value }))}
                            placeholder={arg.defaultValue ?? ''}
                            className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" /> Renderuj prompt
                    </button>
                    {renderedOutput && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (await copyTextSafe(renderedOutput)) {
                            setCopiedRendered(true)
                            setTimeout(() => setCopiedRendered(false), 1800)
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        {copiedRendered ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedRendered ? 'Skopiowano' : 'Kopiuj wynik'}
                      </button>
                    )}
                  </div>

                  {renderedOutput && (
                    <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono whitespace-pre-wrap">
                      {renderedOutput}
                    </pre>
                  )}
                </form>
              )}

              {/* Exposed MCP Native Resources Catalog */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-semibold">Natywne zasoby MCP (resources/list · {resources.length})</h3>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
                  {resources.map((r) => (
                    <div key={r.uri} className="px-4 py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-blue-600 dark:text-blue-400 truncate">{r.uri}</p>
                        <p className="text-[11px] text-slate-500 truncate">{r.title}</p>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">{r.mimeType}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>
      ) : (
        /* Managed Background Processes Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleStartProcess}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold">Uruchom proces w tle (dev server / watcher / skrypt)</h2>
              <div>
                <label className="block text-xs font-medium mb-1">Nazwa procesu (opcjonalnie)</label>
                <input
                  type="text"
                  value={procName}
                  onChange={(e) => setProcName(e.target.value)}
                  placeholder="np. Lokalny serwer testowy"
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Polecenie</label>
                <input
                  type="text"
                  required
                  value={procCommand}
                  onChange={(e) => setProcCommand(e.target.value)}
                  placeholder="np. node -e 'setInterval(() => console.log(Date.now()), 2000)'"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Zakres katalogu</label>
                  <select
                    value={procWorkdir}
                    onChange={(e) => setProcWorkdir(e.target.value as 'sandbox' | 'workspace')}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="sandbox">sandbox (piaskownica)</option>
                    <option value="workspace">workspace (repozytorium)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Podkatalog (cwd)</label>
                  <input
                    type="text"
                    value={procCwd}
                    onChange={(e) => setProcCwd(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={startingProc}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {startingProc ? 'Uruchamianie…' : 'Start procesu'}
              </button>
            </form>

            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold">Lista procesów ({processes.length})</h3>
              </div>
              {processes.length === 0 ? (
                <div className="p-5 text-xs text-slate-500">Brak uruchomionych procesów w tle.</div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {processes.map((proc) => (
                    <div
                      key={proc.id}
                      onClick={() => setSelectedProcId(proc.id)}
                      className={`px-4 py-3 cursor-pointer flex items-center justify-between gap-2 ${
                        proc.id === selectedProcId ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{proc.name}</p>
                        <p className="text-[11px] font-mono text-slate-500 truncate">
                          {proc.id} · PID {proc.pid ?? '—'} · {proc.status} · {proc.logLinesCount} linii
                        </p>
                      </div>
                      {proc.status === 'running' && (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation()
                            void handleStopProcess(proc.id)
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-red-600 hover:bg-red-500 text-white shrink-0 cursor-pointer"
                        >
                          <Square className="w-3 h-3" /> Stop
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Strumień logów (stdout / stderr)</h3>
              {selectedProcId && (
                <button
                  type="button"
                  onClick={() => void loadProcessLogs(selectedProcId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Odśwież logi
                </button>
              )}
            </div>
            {!selectedProcId ? (
              <p className="text-xs text-slate-500">Wybierz proces z listy po lewej stronie, aby podejrzeć jego wyjście.</p>
            ) : (
              <>
                {processes
                  .filter((p) => p.id === selectedProcId)
                  .map((p) => (
                    <p key={p.id} className="text-xs font-mono text-slate-500 break-all">
                      {p.command} · {p.workdir}/{p.cwd} · start: {formatTimestamp(p.startedAt)}
                      {p.exitCode !== null ? ` · exit=${p.exitCode}` : ''}
                    </p>
                  ))}
                <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-auto max-h-[420px] whitespace-pre-wrap break-words">
                  {procLogs.length > 0 ? procLogs.join('\n') : '(Brak zapisanych linii wyjścia)'}
                </pre>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

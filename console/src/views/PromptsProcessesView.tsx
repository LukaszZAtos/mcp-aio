import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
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
  const [newTemplate, setNewTemplate] = useState(__t('przeanalizuj-target-i-przygotuj-plan-yeaiim'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-szablonow-xdqnz0'))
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
        setFeedback(__t('wyrenderowano-z-brakujacymi-polami-wymaganymi-tzq46s', { 0: res.missingRequired.join(', ') }))
      } else {
        setFeedback(__t('wyrenderowano-gotowy-prompt-pv036o'))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wyrenderowac-promptu-6o4s7w'))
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
      setFeedback(__t('zapisano-szablon-promptu-0-dostepny-mrcbnh', { 0: res.prompt.slug }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-promptu-ehzyu1'))
    } finally {
      setSavingPrompt(false)
    }
  }

  async function handleDeletePrompt(slug: string) {
    setError(null)
    try {
      await apiRequest(`/api/prompts/${encodeURIComponent(slug)}`, { method: 'DELETE' })
      if (selectedSlug === slug) setSelectedSlug(null)
      setFeedback(__t('usunieto-szablon-0-61s8l2', { 0: slug }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-szablonu-hla8jq'))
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
      setFeedback(__t('uruchomiono-proces-0-pid-1-udobnc', { 0: res.process.id, 1: res.process.pid ?? '—' }))
      await loadData()
      setTimeout(() => void loadProcessLogs(res.process.id), 350)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-procesu-ryfqeh'))
    } finally {
      setStartingProc(false)
    }
  }

  async function handleStopProcess(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/processes/${encodeURIComponent(id)}/stop`, { method: 'POST' })
      setFeedback(__t('zatrzymano-proces-0-bvuzyy', { 0: id }))
      await loadData()
      await loadProcessLogs(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zatrzymac-procesu-9nu3g1'))
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-raised/70 border border-line">
          <button
            type="button"
            onClick={() => setSubTab('prompts')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'prompts'
                ? 'bg-surface text-ink'
                : 'text-ink'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            {__t('szablony-promptow-i-zasoby-mcp-rtl9o8')}{prompts.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('processes')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'processes'
                ? 'bg-surface text-ink'
                : 'text-ink'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            {__t('procesy-w-tle-qhek4a')}{processes.filter((p) => p.status === 'running').length} {__t('aktywnych-hf5b4o')}{' '}</button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'prompts' && (
            <button
              type="button"
              onClick={() => setShowPromptForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showPromptForm ? __t('zamknij-formularz-u5j0zn') : __t('nowy-szablon-promptu-351jfs')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> {__t('odswiez-rx68qi')}{' '}</button>
        </div>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadData()}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {subTab === 'prompts' ? (
        <div className="space-y-5">
          {showPromptForm && (
            <form
              onSubmit={handleSavePrompt}
              className="bg-surface border border-line rounded-lg p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold">
                {__t('nowy-szablon-promptu-mcp-zmienne-x0htvu')} {__t('wykrywane-automatycznie-auto-7c1m4p')}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('slug-plkttq')}</label>
                  <input
                    type="text"
                    required
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                    placeholder={__t('r130.example', { example: 'security-audit' })}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('tytul-tkhwux')}</label>
                  <input aria-label={__t('tytul-tkhwux')}
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder={__t('audyt-bezpieczenstwa-obytoq')}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('kategoria-kkhro8')}</label>
                  <input aria-label={__t('kategoria-kkhro8')}
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{__t('opis-jjirfi')}</label>
                <input aria-label={__t('opis-jjirfi')}
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{__t('tresc-szablonu-ldtx0q')}</label>
                <textarea aria-label={__t('tresc-szablonu-ldtx0q')}
                  rows={4}
                  required
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPromptForm(false)}
                  className="px-3.5 py-1.5 text-xs rounded-md border border-line cursor-pointer"
                >
                  {__t('anuluj-kr93jw')}</button>
                <button
                  type="submit"
                  disabled={savingPrompt}
                  className="px-4 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingPrompt ? __t('zapisywanie-ara9b5') : __t('zapisz-szablon-4h4mod')}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-line">
                <h2 className="text-sm font-semibold">{__t('biblioteka-szablonow-xhz5xk')}{prompts.length})</h2>
              </div>
              <div className="divide-y divide-line">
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
                      p.slug === selectedSlug ? 'bg-accent-soft/70' : 'hover:bg-raised'
                    }`}
                  >
                    <p className="text-xs font-semibold">{p.title}</p>
                    <p className="text-xs font-mono text-muted-ink mt-0.5">
                      {p.slug} · {p.category} · {p.arguments.length} param.
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-8 space-y-5">
              {selectedPrompt && (
                <form
                  onSubmit={handleRenderPrompt}
                  className="bg-surface border border-line rounded-lg p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-line">
                    <div>
                      <h3 className="text-base font-semibold">{selectedPrompt.title}</h3>
                      <p className="text-xs text-muted-ink mt-0.5">{selectedPrompt.description}</p>
                      <p className="text-xs font-mono text-muted-ink mt-1">
                        URI: agentenv://prompts/{selectedPrompt.slug}
                      </p>
                    </div>
                    {!selectedPrompt.builtin && (
                      <button
                        type="button"
                        onClick={() => void handleDeletePrompt(selectedPrompt.slug)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-danger text-danger cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> {__t('usun-t27asg')}{' '}</button>
                    )}
                  </div>

                  <pre tabIndex={0} className="p-3 rounded-md bg-raised border border-line text-xs font-mono whitespace-pre-wrap">
                    {selectedPrompt.template}
                  </pre>

                  {selectedPrompt.arguments.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {selectedPrompt.arguments.map((arg) => (
                        <div key={arg.name}>
                          <label className="block text-xs font-medium mb-1">
                            <span className="font-mono">{arg.name}</span>
                            {arg.required ? ' *' : ''} — <span className="text-muted-ink font-normal">{arg.description}</span>
                          </label>
                          <input
                            type="text"
                            value={renderArgs[arg.name] ?? ''}
                            onChange={(e) => setRenderArgs((prev) => ({ ...prev, [arg.name]: e.target.value }))}
                            placeholder={arg.defaultValue ?? ''}
                            className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" /> {__t('renderuj-prompt-rkbi74')}{' '}</button>
                    {renderedOutput && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (await copyTextSafe(renderedOutput)) {
                            setCopiedRendered(true)
                            setTimeout(() => setCopiedRendered(false), 1800)
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md border border-line cursor-pointer"
                      >
                        {copiedRendered ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedRendered ? __t('skopiowano-qkqmur') : __t('kopiuj-wynik-so4nzh')}
                      </button>
                    )}
                  </div>

                  {renderedOutput && (
                    <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink text-xs font-mono whitespace-pre-wrap">
                      {renderedOutput}
                    </pre>
                  )}
                </form>
              )}

              {/* Exposed MCP Native Resources Catalog */}
              <section className="bg-surface border border-line rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-line">
                  <h3 className="text-sm font-semibold">{__t('natywne-zasoby-mcp-resources-list-gefooi')}{' '}{resources.length})</h3>
                </div>
                <div tabIndex={0} className="divide-y divide-line max-h-64 overflow-y-auto text-xs">
                  {resources.map((r) => (
                    <div key={r.uri} className="px-4 py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-accent truncate" title={r.uri}>{r.uri}</p>
                        <p className="text-xs text-muted-ink truncate" title={r.title}>{r.title}</p>
                      </div>
                      <span className="font-mono text-xs text-muted-ink shrink-0">{r.mimeType}</span>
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
              className="bg-surface border border-line rounded-lg p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold">{__t('uruchom-proces-w-tle-dev-ye4qd0')}</h2>
              <div>
                <label className="block text-xs font-medium mb-1">{__t('nazwa-procesu-opcjonalnie-opxcko')}</label>
                <input aria-label={__t('nazwa-procesu-opcjonalnie-opxcko')}
                  type="text"
                  value={procName}
                  onChange={(e) => setProcName(e.target.value)}
                  placeholder={__t('np-lokalny-serwer-testowy-krfiri')}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{__t('polecenie-f9rq5t')}</label>
                <input aria-label={__t('polecenie-f9rq5t')}
                  type="text"
                  required
                  value={procCommand}
                  onChange={(e) => setProcCommand(e.target.value)}
                  placeholder={__t('r130.example', { example: "node -e 'setInterval(() => console.log(Date.now()), 2000)'" })}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('zakres-katalogu-ky746x')}</label>
                  <select aria-label={__t('zakres-katalogu-ky746x')}
                    value={procWorkdir}
                    onChange={(e) => setProcWorkdir(e.target.value as 'sandbox' | 'workspace')}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  >
                    <option value="sandbox">{__t('sandbox-piaskownica-hvf88u')}</option>
                    <option value="workspace">{__t('workspace-repozytorium-fvhzmg')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('podkatalog-cwd-grqgly')}</label>
                  <input
                    type="text"
                    value={procCwd}
                    onChange={(e) => setProcCwd(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={startingProc}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {startingProc ? __t('uruchamianie-1rqxaw') : __t('start-procesu-eq6v2o')}
              </button>
            </form>

            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-line">
                <h3 className="text-sm font-semibold">{__t('lista-procesow-tu8keu')}{processes.length})</h3>
              </div>
              {processes.length === 0 ? (
                <div className="p-4">
                  <ListState
                    kind="empty"
                    message={__t('r352.empty.none')}
                    actionLabel={__t('r352.action.refresh')}
                    onAction={() => void loadData()}
                  />
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {processes.map((proc) => (
                    <div
                      key={proc.id}
                      onClick={() => setSelectedProcId(proc.id)}
                      className={`px-4 py-3 cursor-pointer flex items-center justify-between gap-2 ${
                        proc.id === selectedProcId ? 'bg-accent-soft/70' : 'hover:bg-raised'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate" title={proc.name}>{proc.name}</p>
                        <p className="text-xs font-mono text-muted-ink truncate" title={`${proc.id} · PID ${proc.pid ?? '—'} · ${proc.status} · ${proc.logLinesCount} ${__t('linii-mrcf8e')}`}>
                          {proc.id} · PID {proc.pid ?? '—'} · {proc.status} · {proc.logLinesCount} {__t('linii-mrcf8e')}{' '}</p>
                      </div>
                      {proc.status === 'running' && (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation()
                            void handleStopProcess(proc.id)
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-danger hover:bg-danger text-on-accent shrink-0 cursor-pointer"
                        >
                          <Square className="w-3 h-3" /> {__t('stop-ky4lc5')}{' '}</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{__t('strumien-logow-stdout-stderr-iftkk9')}</h3>
              {selectedProcId && (
                <button
                  type="button"
                  onClick={() => void loadProcessLogs(selectedProcId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-line cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> {__t('odswiez-logi-xg18xj')}{' '}</button>
              )}
            </div>
            {!selectedProcId ? (
              <p className="text-xs text-muted-ink">{__t('wybierz-proces-z-listy-po-h5dkmt')}</p>
            ) : (
              <>
                {processes
                  .filter((p) => p.id === selectedProcId)
                  .map((p) => (
                    <p key={p.id} className="text-xs font-mono text-muted-ink break-all">
                      {p.command} · {p.workdir}/{p.cwd} · {__t('r130.startedAtLabel')} {formatTimestamp(p.startedAt)}
                      {p.exitCode !== null ? ` · exit=${p.exitCode}` : ''}
                    </p>
                  ))}
                <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink text-xs font-mono overflow-auto max-h-[420px] whitespace-pre-wrap break-words">
                  {procLogs.length > 0 ? procLogs.join('\n') : __t('brak-zapisanych-linii-wyjscia-50lypt')}
                </pre>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

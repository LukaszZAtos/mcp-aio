import {
  BookOpen,
  FolderSearch,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Workflow,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { WorkflowRoutingFlowchartPanel } from '../components/WorkflowRoutingFlowchartPanel'
import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  InferenceProvidersResponse,
  InferenceProviderView,
  NavSection,
  RagCollectionSummary,
  RagDocumentRecord,
  RagSearchHit,
  SkillMeta,
  WorkflowDefinition,
  WorkflowRunRecord,
  WorkflowStepDefinition,
  WorkflowStepKind,
} from '../types'

interface WorkflowsRagViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

interface StepDraft {
  id: string
  title: string
  kind: WorkflowStepKind
  toolName: string
  toolArgsJson: string
  prompt: string
  providerId: string
  model: string
  skillSlug: string
  allowedToolGroups: string[]
  maxSteps: number
  waitForCompletion: boolean
  continueOnError: boolean
}

interface CatalogToolOption {
  name: string
  title: string
  group?: string
  isBridgedNative?: boolean
}

function emptyStep(idx: number): StepDraft {
  return {
    id: `step_${idx}`,
    title: `Krok ${idx}`,
    kind: 'mcp_tool',
    toolName: 'env_overview',
    toolArgsJson: '{}',
    prompt: '',
    providerId: '',
    model: '',
    skillSlug: '',
    allowedToolGroups: ['environment', 'files', 'memory', 'skills'],
    maxSteps: 6,
    waitForCompletion: true,
    continueOnError: false,
  }
}

function defaultStarterSteps(): StepDraft[] {
  return [
    {
      id: 'search_code',
      title: 'Przeszukaj bazę RAG',
      kind: 'mcp_tool',
      toolName: 'rag_search',
      toolArgsJson: '{"query": "{{inputs.topic}}", "limit": 5}',
      prompt: '',
      providerId: '',
      model: '',
      skillSlug: '',
      allowedToolGroups: [],
      maxSteps: 6,
      waitForCompletion: true,
      continueOnError: false,
    },
    {
      id: 'summarize',
      title: 'Synteza AI z wyników RAG',
      kind: 'ai_prompt',
      toolName: '',
      toolArgsJson: '{}',
      prompt: 'Podsumuj najważniejsze informacje dla tematu "{{inputs.topic}}" na podstawie kontekstu:\n\n{{steps.search_code.output}}',
      providerId: '',
      model: '',
      skillSlug: '',
      allowedToolGroups: [],
      maxSteps: 6,
      waitForCompletion: true,
      continueOnError: false,
    },
  ]
}

export function WorkflowsRagView({ refreshSignal, onNavigate }: WorkflowsRagViewProps) {
  const [subTab, setSubTab] = useState<'workflows' | 'rag'>('workflows')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Workflows state
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([])
  const [runs, setRuns] = useState<WorkflowRunRecord[]>([])
  const [providers, setProviders] = useState<InferenceProviderView[]>([])
  const [skills, setSkills] = useState<SkillMeta[]>([])
  const [toolGroups, setToolGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [catalogTools, setCatalogTools] = useState<CatalogToolOption[]>([])
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null)
  const [runInputsRaw, setRunInputsRaw] = useState('{\n  "focus": "przegląd stanu repozytorium"\n}')
  const [runningWorkflowId, setRunningWorkflowId] = useState<string | null>(null)
  const [selectedRun, setSelectedRun] = useState<WorkflowRunRecord | null>(null)

  // Workflow builder state
  const [showBuilder, setShowBuilder] = useState(false)
  const [editingWorkflowId, setEditingWorkflowId] = useState<string | null>(null)
  const [wfName, setWfName] = useState('')
  const [wfDesc, setWfDesc] = useState('')
  const [wfSteps, setWfSteps] = useState<StepDraft[]>(() => defaultStarterSteps())
  const [savingWorkflow, setSavingWorkflow] = useState(false)

  // RAG state
  const [collections, setCollections] = useState<RagCollectionSummary[]>([])
  const [documents, setDocuments] = useState<RagDocumentRecord[]>([])
  const [totalChunks, setTotalChunks] = useState(0)
  const [indexPath, setIndexPath] = useState('src')
  const [indexCollection, setIndexCollection] = useState('workspace')
  const [indexMaxFiles, setIndexMaxFiles] = useState(60)
  const [indexing, setIndexing] = useState(false)

  const [ingestTitle, setIngestTitle] = useState('')
  const [ingestCollection, setIngestCollection] = useState('docs')
  const [ingestContent, setIngestContent] = useState('')
  const [ingesting, setIngesting] = useState(false)

  const [ragQuery, setRagQuery] = useState('')
  const [ragSearchCol, setRagSearchCol] = useState('')
  const [searchingRag, setSearchingRag] = useState(false)
  const [ragHits, setRagHits] = useState<RagSearchHit[] | null>(null)

  const loadAll = useCallback(async () => {
    try {
      const [wfRes, ragRes, infRes, skillsRes, catRes] = await Promise.all([
        apiRequest<{ workflows: WorkflowDefinition[]; runs: WorkflowRunRecord[] }>('/api/workflows'),
        apiRequest<{ collections: RagCollectionSummary[]; documents: RagDocumentRecord[]; totalChunks: number }>('/api/rag'),
        apiRequest<InferenceProvidersResponse>('/api/inference/providers').catch(() => null),
        apiRequest<{ skills: SkillMeta[] }>('/api/skills').catch(() => null),
        apiRequest<{ groups: Array<{ group: string; tools: string[] }>; tools: CatalogToolOption[] }>('/api/tools/catalog').catch(
          () => null,
        ),
      ])
      setWorkflows(wfRes.workflows)
      setRuns(wfRes.runs)
      setSelectedWorkflowId((prev) => prev ?? wfRes.workflows[0]?.id ?? null)
      setSelectedRun((prev) => prev ?? wfRes.runs[0] ?? null)
      setCollections(ragRes.collections)
      setDocuments(ragRes.documents)
      setTotalChunks(ragRes.totalChunks)
      if (infRes) setProviders(infRes.providers.filter((p) => p.enabled))
      if (skillsRes) setSkills(skillsRes.skills)
      if (catRes) {
        setToolGroups(catRes.groups)
        setCatalogTools(catRes.tools)
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać danych Workflows i RAG.')
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll, refreshSignal])

  function openNewBuilder() {
    setEditingWorkflowId(null)
    setWfName('')
    setWfDesc('')
    setWfSteps(defaultStarterSteps())
    setShowBuilder(true)
    setError(null)
  }

  function openEditBuilder(wf: WorkflowDefinition) {
    setEditingWorkflowId(wf.id)
    setWfName(wf.name)
    setWfDesc(wf.description)
    setWfSteps(
      wf.steps.map((st) => ({
        id: st.id,
        title: st.title,
        kind: st.kind,
        toolName: st.toolName ?? '',
        toolArgsJson: JSON.stringify(st.toolArgs ?? {}, null, 0),
        prompt: st.prompt ?? '',
        providerId: st.providerId ?? '',
        model: st.model ?? '',
        skillSlug: st.skillSlug ?? '',
        allowedToolGroups: Array.isArray(st.allowedToolGroups) ? st.allowedToolGroups : [],
        maxSteps: st.maxSteps ?? 6,
        waitForCompletion: st.waitForCompletion !== false,
        continueOnError: Boolean(st.continueOnError),
      })),
    )
    setShowBuilder(true)
    setError(null)
  }

  function toggleStepGroup(stepIdx: number, group: string) {
    setWfSteps((prev) =>
      prev.map((step, idx) => {
        if (idx !== stepIdx) return step
        const exists = step.allowedToolGroups.includes(group)
        return {
          ...step,
          allowedToolGroups: exists
            ? step.allowedToolGroups.filter((g) => g !== group)
            : [...step.allowedToolGroups, group],
        }
      }),
    )
  }

  async function handleRunWorkflow(workflowId: string) {
    setError(null)
    setFeedback(null)
    let parsedInputs: Record<string, string> = {}
    if (runInputsRaw.trim()) {
      try {
        const obj = JSON.parse(runInputsRaw) as Record<string, unknown>
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          setError('Parametry wejściowe muszą być obiektem JSON, np. {"focus": "audyt"}.')
          return
        }
        for (const [k, v] of Object.entries(obj)) parsedInputs[k] = String(v ?? '')
      } catch {
        setError('Niepoprawny JSON w polu parametrów wejściowych.')
        return
      }
    }
    setRunningWorkflowId(workflowId)
    try {
      const res = await apiRequest<{ run: WorkflowRunRecord }>(`/api/workflows/${encodeURIComponent(workflowId)}/run`, {
        method: 'POST',
        body: { inputs: parsedInputs },
      })
      setSelectedRun(res.run)
      setFeedback(`Workflow zakończony ze statusem: ${res.run.status} (${res.run.durationMs} ms).`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonania workflow.')
    } finally {
      setRunningWorkflowId(null)
    }
  }

  async function handleSaveWorkflow(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (!wfName.trim()) {
      setError('Podaj nazwę nowego workflow.')
      return
    }
    const builtSteps: WorkflowStepDefinition[] = []
    for (const s of wfSteps) {
      let parsedArgs: Record<string, unknown> = {}
      if (s.kind === 'mcp_tool') {
        try {
          parsedArgs = JSON.parse(s.toolArgsJson || '{}') as Record<string, unknown>
        } catch {
          setError(`Niepoprawny JSON argumentów w kroku "${s.id}".`)
          return
        }
      }
      builtSteps.push({
        id: s.id.trim(),
        title: s.title.trim() || s.id.trim(),
        kind: s.kind,
        toolName: s.kind === 'mcp_tool' ? s.toolName.trim() : null,
        toolArgs: s.kind === 'mcp_tool' ? parsedArgs : undefined,
        prompt: s.kind !== 'mcp_tool' ? s.prompt.trim() : null,
        providerId: s.providerId || null,
        model: s.model.trim() || null,
        skillSlug: s.kind === 'agent_run' && s.skillSlug ? s.skillSlug : null,
        allowedToolGroups:
          s.kind === 'agent_run' && s.allowedToolGroups.length > 0 ? s.allowedToolGroups : undefined,
        maxSteps: s.kind === 'agent_run' ? Math.min(30, Math.max(1, s.maxSteps || 6)) : undefined,
        waitForCompletion: s.kind === 'agent_run' ? s.waitForCompletion : undefined,
        continueOnError: s.continueOnError,
      })
    }

    setSavingWorkflow(true)
    try {
      const res = await apiRequest<{ workflow: WorkflowDefinition }>('/api/workflows', {
        method: 'POST',
        body: {
          ...(editingWorkflowId ? { id: editingWorkflowId } : {}),
          name: wfName.trim(),
          description: wfDesc.trim(),
          steps: builtSteps,
        },
      })
      setSelectedWorkflowId(res.workflow.id)
      setShowBuilder(false)
      const wasEdit = Boolean(editingWorkflowId)
      setEditingWorkflowId(null)
      setWfName('')
      setWfDesc('')
      setFeedback(
        `${wasEdit ? 'Zaktualizowano' : 'Zapisano'} workflow „${res.workflow.name}” (${res.workflow.steps.length} kroków).`,
      )
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać workflow.')
    } finally {
      setSavingWorkflow(false)
    }
  }

  async function handleDeleteWorkflow(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (selectedWorkflowId === id) setSelectedWorkflowId(null)
      setFeedback('Usunięto definicję workflow.')
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć workflow.')
    }
  }

  async function handleIndexWorkspace(e: FormEvent) {
    e.preventDefault()
    setIndexing(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        collection: string
        indexedFiles: number
        skippedFiles: number
        totalChunksAdded: number
      }>('/api/rag/index-workspace', {
        method: 'POST',
        body: {
          path: indexPath.trim() || '.',
          collection: indexCollection.trim() || 'workspace',
          maxFiles: indexMaxFiles,
        },
      })
      setFeedback(
        `Zaindeksowano ${res.indexedFiles} plików (${res.totalChunksAdded} fragmentów) do kolekcji "${res.collection}". Pominięto: ${res.skippedFiles}.`,
      )
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zaindeksować katalogu.')
    } finally {
      setIndexing(false)
    }
  }

  async function handleIngestText(e: FormEvent) {
    e.preventDefault()
    setIngesting(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ document: RagDocumentRecord }>('/api/rag/ingest', {
        method: 'POST',
        body: {
          title: ingestTitle.trim(),
          collection: ingestCollection.trim() || 'docs',
          content: ingestContent,
        },
      })
      setIngestTitle('')
      setIngestContent('')
      setFeedback(`Dodano dokument "${res.document.title}" (${res.document.chunkCount} fragmentów) do kolekcji "${res.document.collection}".`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się dodać dokumentu.')
    } finally {
      setIngesting(false)
    }
  }

  async function handleRagSearch(e: FormEvent) {
    e.preventDefault()
    if (!ragQuery.trim()) return
    setSearchingRag(true)
    setError(null)
    try {
      const res = await apiRequest<{ hits: RagSearchHit[] }>('/api/rag/search', {
        method: 'POST',
        body: {
          query: ragQuery.trim(),
          collection: ragSearchCol || undefined,
          limit: 10,
        },
      })
      setRagHits(res.hits)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wyszukiwania w bazie RAG.')
    } finally {
      setSearchingRag(false)
    }
  }

  async function handleDeleteDoc(docId: string) {
    setError(null)
    try {
      await apiRequest(`/api/rag/documents/${encodeURIComponent(docId)}`, { method: 'DELETE' })
      setFeedback('Usunięto dokument z indeksu RAG.')
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć dokumentu.')
    }
  }

  const selectedWorkflow = workflows.find((w) => w.id === selectedWorkflowId) ?? null

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('workflows')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'workflows'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Workflow className="w-3.5 h-3.5" />
            Workflows i Pipeline-y ({workflows.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rag')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'rag'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Lokalna Baza RAG ({documents.length} dok. / {totalChunks} fragm.)
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'workflows' && (
            <button
              type="button"
              onClick={() => (showBuilder ? (setShowBuilder(false), setEditingWorkflowId(null)) : openNewBuilder())}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showBuilder ? 'Zamknij kreator' : 'Nowy Workflow'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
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

      {subTab === 'workflows' ? (
        <div className="space-y-5">
          {showBuilder && (
            <form
              onSubmit={handleSaveWorkflow}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
            >
              <datalist id="wf-mcp-tools-datalist">
                {catalogTools.map((t) => (
                  <option
                    key={t.name}
                    value={t.name}
                    label={`${t.title}${t.isBridgedNative ? ' [bridge]' : t.group ? ` [${t.group}]` : ''}`}
                  />
                ))}
              </datalist>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">
                    {editingWorkflowId
                      ? `Edycja Workflow (${editingWorkflowId})`
                      : 'Kreator wieloetapowego Workflow (MCP + AI + Pod-agenci)'}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Katalog narzędzi zawiera <span className="font-mono tabular-nums">{catalogTools.length}</span> pozycji (w tym zamontowane narzędzia <code className="font-mono">bridge_*</code>).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWfSteps((prev) => [...prev, emptyStep(prev.length + 1)])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Dodaj krok
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Nazwa workflow</label>
                  <input
                    type="text"
                    value={wfName}
                    onChange={(e) => setWfName(e.target.value)}
                    placeholder="np. RAG + Synteza Mistral + Zapis pamięci"
                    className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Opis</label>
                  <input
                    type="text"
                    value={wfDesc}
                    onChange={(e) => setWfDesc(e.target.value)}
                    placeholder="Krótki opis celu pipeline-u"
                    className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>

              <div className="space-y-3">
                {wfSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                      <div>
                        <label className="block text-[11px] font-medium mb-1">ID kroku (używane w {'{{steps.<id>.output}}'})</label>
                        <input
                          type="text"
                          value={step.id}
                          onChange={(e) =>
                            setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, id: e.target.value } : it)))
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-1">Tytuł kroku</label>
                        <input
                          type="text"
                          value={step.title}
                          onChange={(e) =>
                            setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, title: e.target.value } : it)))
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-1">Typ kroku</label>
                        <select
                          value={step.kind}
                          onChange={(e) =>
                            setWfSteps((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, kind: e.target.value as WorkflowStepKind } : it)),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="mcp_tool">Wywołanie narzędzia MCP</option>
                          <option value="ai_prompt">Prompt AI (dowolny dostawca)</option>
                          <option value="agent_run">Uruchomienie pod-agenta (Poligon)</option>
                        </select>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={step.continueOnError}
                            onChange={(e) =>
                              setWfSteps((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, continueOnError: e.target.checked } : it)),
                              )
                            }
                          />
                          Kontynuuj przy błędzie
                        </label>
                        {wfSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setWfSteps((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer"
                            aria-label="Usuń krok"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {step.kind === 'mcp_tool' ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium mb-1">Nazwa narzędzia MCP (autouzupełnianie z katalogu)</label>
                          <input
                            type="text"
                            list="wf-mcp-tools-datalist"
                            value={step.toolName}
                            onChange={(e) =>
                              setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, toolName: e.target.value } : it)))
                            }
                            placeholder="np. rag_search, git_status, memory_set, bridge_*"
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium mb-1">Argumenty (JSON z interpolacją {'{{inputs.*}}'})</label>
                          <input
                            type="text"
                            value={step.toolArgsJson}
                            onChange={(e) =>
                              setWfSteps((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, toolArgsJson: e.target.value } : it)),
                              )
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium mb-1">Dostawca AI (opcjonalnie)</label>
                            <select
                              value={step.providerId}
                              onChange={(e) =>
                                setWfSteps((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, providerId: e.target.value } : it)),
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                            >
                              <option value="">Domyślny aktywny dostawca</option>
                              {providers.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.defaultModel})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium mb-1">Nadpisanie modelu (opcjonalnie)</label>
                            <input
                              type="text"
                              value={step.model}
                              onChange={(e) =>
                                setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, model: e.target.value } : it)))
                              }
                              placeholder="domyślny model dostawcy"
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                            />
                          </div>
                        </div>

                        {step.kind === 'agent_run' && (
                          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                              <div>
                                <label className="block text-[11px] font-medium mb-1">Skill pod-agenta (opcjonalnie)</label>
                                <select
                                  value={step.skillSlug}
                                  onChange={(e) =>
                                    setWfSteps((prev) =>
                                      prev.map((it, i) => (i === idx ? { ...it, skillSlug: e.target.value } : it)),
                                    )
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                                >
                                  <option value="">(Brak przypiętego skilla)</option>
                                  {skills.map((sk) => (
                                    <option key={sk.slug} value={sk.slug}>
                                      {sk.name} ({sk.latestVersion ?? 'v1'})
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium mb-1">Limit kroków pod-agenta (1–30)</label>
                                <input
                                  type="number"
                                  min={1}
                                  max={30}
                                  value={step.maxSteps}
                                  onChange={(e) =>
                                    setWfSteps((prev) =>
                                      prev.map((it, i) =>
                                        i === idx ? { ...it, maxSteps: Number.parseInt(e.target.value, 10) || 6 } : it,
                                      ),
                                    )
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                                />
                              </div>
                              <label className="inline-flex items-center gap-2 text-xs pb-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={step.waitForCompletion}
                                  onChange={(e) =>
                                    setWfSteps((prev) =>
                                      prev.map((it, i) => (i === idx ? { ...it, waitForCompletion: e.target.checked } : it)),
                                    )
                                  }
                                />
                                <span>Czekaj na wynik końcowy (do interpolacji)</span>
                              </label>
                            </div>

                            {toolGroups.length > 0 && (
                              <div>
                                <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                                  Dozwolone grupy narzędzi pod-agenta ({step.allowedToolGroups.length || 'domyślne wszystkie'}):
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {toolGroups.map((grp) => {
                                    const active = step.allowedToolGroups.includes(grp.group)
                                    return (
                                      <button
                                        key={grp.group}
                                        type="button"
                                        onClick={() => toggleStepGroup(idx, grp.group)}
                                        className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                                          active
                                            ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                                            : 'bg-white dark:bg-[#111827] border-slate-300 dark:border-slate-700 text-slate-500'
                                        }`}
                                      >
                                        {grp.group} ({grp.tools.length})
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div>
                          <label className="block text-[11px] font-medium mb-1">Treść promptu</label>
                          <textarea
                            rows={2}
                            value={step.prompt}
                            onChange={(e) =>
                              setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, prompt: e.target.value } : it)))
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowBuilder(false)
                    setEditingWorkflowId(null)
                  }}
                  className="px-3.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={savingWorkflow}
                  className="px-4 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {savingWorkflow
                    ? 'Zapisywanie…'
                    : editingWorkflowId
                      ? 'Zapisz zmiany'
                      : 'Zapisz Workflow'}
                </button>
              </div>
            </form>
          )}

          <WorkflowRoutingFlowchartPanel
            workflowId={selectedWorkflowId}
            refreshSignal={refreshSignal}
            isWorkflowRunning={runningWorkflowId !== null}
            onNavigate={onNavigate}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <aside className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold">Zapisane Workflow ({workflows.length})</h2>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {workflows.map((wf) => (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => setSelectedWorkflowId(wf.id)}
                    className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                      wf.id === selectedWorkflowId ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <p className="text-xs font-semibold">{wf.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{wf.description}</p>
                    <p className="text-[11px] font-mono text-slate-500 mt-1">
                      {wf.id} · {wf.steps.length} kroków
                    </p>
                  </button>
                ))}
              </div>
            </aside>

            <div className="lg:col-span-8 space-y-5">
              {selectedWorkflow && (
                <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <h3 className="text-base font-semibold">{selectedWorkflow.name}</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{selectedWorkflow.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={runningWorkflowId === selectedWorkflow.id}
                        onClick={() => void handleRunWorkflow(selectedWorkflow.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningWorkflowId === selectedWorkflow.id ? 'Wykonywanie…' : 'Uruchom pipeline'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditBuilder(selectedWorkflow)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edytuj
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteWorkflow(selectedWorkflow.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Usuń
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1">Parametry wejściowe (JSON dla {'{{inputs.*}}'})</label>
                    <textarea
                      rows={3}
                      value={runInputsRaw}
                      onChange={(e) => setRunInputsRaw(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Kroki pipeline-u:</p>
                    {selectedWorkflow.steps.map((st, idx) => (
                      <div
                        key={st.id}
                        className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <div>
                            <span className="font-mono tabular-nums text-slate-500 mr-2">#{idx + 1} [{st.id}]</span>
                            <span className="font-semibold">{st.title}</span>
                            <span className="ml-2 font-mono text-[11px] text-blue-600 dark:text-blue-400">
                              {st.kind === 'mcp_tool'
                                ? `MCP: ${st.toolName}`
                                : `${st.kind}${st.model ? ` (${st.model})` : ''}`}
                            </span>
                          </div>
                          {st.kind === 'agent_run' && (
                            <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {[
                                st.skillSlug ? `skill: ${st.skillSlug}` : null,
                                `maxSteps: ${st.maxSteps ?? 6}`,
                                st.waitForCompletion === false ? 'asynchroniczny' : 'oczekuje na wynik',
                                st.allowedToolGroups && st.allowedToolGroups.length > 0
                                  ? `grupy: ${st.allowedToolGroups.join(', ')}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                        {st.continueOnError && <span className="text-[11px] font-mono text-slate-500">continueOnError</span>}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Execution History & Step Trace */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Historia wykonań ({runs.length})</h3>
                  {runs.length > 0 && (
                    <select
                      value={selectedRun?.id ?? ''}
                      onChange={(e) => setSelectedRun(runs.find((r) => r.id === e.target.value) ?? null)}
                      className="px-2.5 py-1 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    >
                      {runs.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.id} · {r.workflowName} · {r.status} ({r.durationMs} ms)
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {!selectedRun ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Brak zarejestrowanych uruchomień workflow. Kliknij „Uruchom pipeline”, aby wykonać wybrany scenariusz.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs font-mono text-slate-500">
                      Run: {selectedRun.id} · Status: {selectedRun.status} · Czas: {selectedRun.durationMs} ms · Start: {formatTimestamp(selectedRun.startedAt)}
                    </p>
                    {selectedRun.stepResults.map((sr) => (
                      <div
                        key={sr.stepId}
                        className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold">
                            [{sr.stepId}] {sr.title}
                          </span>
                          <span
                            className={`font-mono ${
                              sr.status === 'ok'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : sr.status === 'error'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-500'
                            }`}
                          >
                            {sr.status} · {sr.durationMs} ms
                          </span>
                        </div>
                        {sr.runId && (
                          <button
                            type="button"
                            onClick={() => onNavigate('dojo', sr.runId!)}
                            className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            Otwórz uruchomienie agenta {sr.runId} w Poligonie →
                          </button>
                        )}
                        {sr.error && <p className="text-xs text-red-600 dark:text-red-400 font-mono">{sr.error}</p>}
                        {sr.output && (
                          <pre className="p-2.5 rounded bg-slate-900 text-slate-100 text-[11px] font-mono overflow-auto max-h-48 whitespace-pre-wrap break-words">
                            {sr.output}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      ) : (
        /* Local Hybrid RAG Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleIndexWorkspace}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <FolderSearch className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-sm font-semibold">Indeksuj pliki projektu do RAG</h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Automatycznie pomija <code className="font-mono">.env</code>, klucze prywatne, <code className="font-mono">node_modules</code>, <code className="font-mono">.git</code> oraz binaria.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Ścieżka w repozytorium</label>
                  <input
                    type="text"
                    value={indexPath}
                    onChange={(e) => setIndexPath(e.target.value)}
                    placeholder="np. src lub ."
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Kolekcja</label>
                  <input
                    type="text"
                    value={indexCollection}
                    onChange={(e) => setIndexCollection(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="text-xs text-slate-600 dark:text-slate-400">
                  Limit plików:
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={indexMaxFiles}
                    onChange={(e) => setIndexMaxFiles(Number.parseInt(e.target.value, 10) || 60)}
                    className="ml-2 w-20 px-2 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </label>
                <button
                  type="submit"
                  disabled={indexing}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {indexing ? 'Indeksowanie…' : 'Indeksuj teraz'}
                </button>
              </div>
            </form>

            <form
              onSubmit={handleIngestText}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold">Dodaj własny dokument / specyfikację</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Tytuł dokumentu</label>
                  <input
                    type="text"
                    required
                    value={ingestTitle}
                    onChange={(e) => setIngestTitle(e.target.value)}
                    placeholder="np. Architektura API v2"
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Kolekcja</label>
                  <input
                    type="text"
                    value={ingestCollection}
                    onChange={(e) => setIngestCollection(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
              <textarea
                rows={4}
                required
                value={ingestContent}
                onChange={(e) => setIngestContent(e.target.value)}
                placeholder="Wklej treść dokumentacji, procedury lub fragment kodu…"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <button
                type="submit"
                disabled={ingesting}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {ingesting ? 'Zapisywanie…' : 'Dodaj do indeksu RAG'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <form
              onSubmit={handleRagSearch}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-sm font-semibold">Wyszukiwanie hybrydowe (BM25 + semantyka trigramowa)</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="search"
                  value={ragQuery}
                  onChange={(e) => setRagQuery(e.target.value)}
                  placeholder="Zadaj pytanie lub podaj słowa kluczowe z kodu / dokumentacji…"
                  className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <select
                  value={ragSearchCol}
                  onChange={(e) => setRagSearchCol(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="">Wszystkie kolekcje</option>
                  {collections.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.documentsCount})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={searchingRag}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {searchingRag ? 'Szukanie…' : 'Szukaj'}
                </button>
              </div>

              {ragHits !== null && (
                <div className="space-y-2.5 pt-2">
                  {ragHits.length === 0 ? (
                    <p className="text-xs text-slate-500">Brak dopasowań dla tego zapytania.</p>
                  ) : (
                    ragHits.map((hit) => (
                      <div
                        key={`${hit.docId}-${hit.chunkIndex}`}
                        className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                          <span className="font-semibold text-blue-600 dark:text-blue-400">
                            {hit.sourcePath ?? hit.title} (L{hit.startLine}–{hit.endLine})
                          </span>
                          <span className="text-slate-500">
                            kolekcja: {hit.collection} · score: {hit.score}
                          </span>
                        </div>
                        <pre className="p-2.5 rounded bg-slate-900 text-slate-100 text-[11px] font-mono overflow-auto max-h-40 whitespace-pre-wrap break-words">
                          {hit.excerpt}
                        </pre>
                      </div>
                    ))
                  )}
                </div>
              )}
            </form>

            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-semibold">Zaindeksowane dokumenty ({documents.length})</h3>
                <span className="text-xs font-mono text-slate-500">{collections.length} kolekcji</span>
              </div>
              {documents.length === 0 ? (
                <div className="p-5 text-xs text-slate-500">
                  Indeks RAG jest pusty. Zaindeksuj katalog <code className="font-mono">src</code> po lewej stronie lub dodaj własny dokument.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto">
                  {documents.map((doc) => (
                    <div key={doc.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{doc.title}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {doc.collection} · {doc.chunkCount} fragmentów · {doc.charCount} znaków
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteDoc(doc.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded shrink-0 cursor-pointer"
                        aria-label="Usuń dokument"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  )
}

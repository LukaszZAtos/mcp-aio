import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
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
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'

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
    title: __t('krok-0-y37vcw', { 0: idx }),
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
      title: __t('przeszukaj-baze-rag-91vqqi'),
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
      title: __t('synteza-ai-z-wynikow-rag-eirncj'),
      kind: 'ai_prompt',
      toolName: '',
      toolArgsJson: '{}',
      prompt: __t('podsumuj-najwazniejsze-informacje-dla-tematu-x7oxq9'),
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
  const [runInputsRaw, setRunInputsRaw] = useState(__t('focus-przeglad-stanu-repozytorium-c13c30'))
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

  const activeSearch = useRef<AbortController | null>(null)
  const indexRevision = useRef<string | null>(null)
  const refreshId = useRef(0)
  const invalidateSearch = useCallback(() => {
    activeSearch.current?.abort()
    activeSearch.current = null
    setRagHits(null)
    setSearchingRag(false)
  }, [])

  useEffect(() => () => {
    refreshId.current++
    activeSearch.current?.abort()
  }, [])

  const loadAll = useCallback(async () => {
    const id = ++refreshId.current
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
      if (id !== refreshId.current) return
      const revision = JSON.stringify(ragRes.documents.map(doc => [doc.id, doc.collection, doc.updatedAt, doc.contentHash]))
      if (indexRevision.current !== null && indexRevision.current !== revision) invalidateSearch()
      indexRevision.current = revision
      setRagSearchCol(prev => ragRes.collections.some(c => c.name === prev) ? prev : '')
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
      if (id !== refreshId.current) return
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-danych-svfr88'))
    }
  }, [invalidateSearch])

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
          setError(__t('parametry-wejsciowe-musza-byc-obiektem-0ktlpb'))
          return
        }
        for (const [k, v] of Object.entries(obj)) parsedInputs[k] = String(v ?? '')
      } catch {
        setError(__t('niepoprawny-json-w-polu-parametrow-92csp9'))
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
      setFeedback(__t('workflow-zakonczony-ze-statusem-0-rfj9fj', { 0: res.run.status, 1: res.run.durationMs }))
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wykonania-workflow-vgx4y0'))
    } finally {
      setRunningWorkflowId(null)
    }
  }

  async function handleSaveWorkflow(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (!wfName.trim()) {
      setError(__t('podaj-nazwe-nowego-workflow-hx8i4u'))
      return
    }
    const builtSteps: WorkflowStepDefinition[] = []
    for (const s of wfSteps) {
      let parsedArgs: Record<string, unknown> = {}
      if (s.kind === 'mcp_tool') {
        try {
          parsedArgs = JSON.parse(s.toolArgsJson || '{}') as Record<string, unknown>
        } catch {
          setError(__t('niepoprawny-json-argumentow-w-kroku-qsg30n', { 0: s.id }))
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
        __t('0-workflow-1-2-krokow-h24emk', { 0: wasEdit ? __t('zaktualizowano-cdweci') : __t('zapisano-r7ieb8'), 1: res.workflow.name, 2: res.workflow.steps.length }),
      )
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-workflow-szu59h'))
    } finally {
      setSavingWorkflow(false)
    }
  }

  async function handleDeleteWorkflow(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (selectedWorkflowId === id) setSelectedWorkflowId(null)
      setFeedback(__t('usunieto-definicje-workflow-f4utx5'))
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-workflow-px7qjr'))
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
        __t('zaindeksowano-0-plikow-1-fragmentow-r97xro', { 0: res.indexedFiles, 1: res.totalChunksAdded, 2: res.collection, 3: res.skippedFiles }),
      )
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaindeksowac-katalogu-rgdlj8'))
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
      invalidateSearch()
      setIngestTitle('')
      setIngestContent('')
      setFeedback(__t('dodano-dokument-0-1-fragmentow-v0ftu8', { 0: res.document.title, 1: res.document.chunkCount, 2: res.document.collection }))
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-dodac-dokumentu-0cna9i'))
    } finally {
      setIngesting(false)
    }
  }

  async function handleRagSearch(e: FormEvent) {
    e.preventDefault()
    if (!ragQuery.trim()) return
    invalidateSearch()
    const request = new AbortController()
    activeSearch.current = request
    setSearchingRag(true)
    setError(null)
    try {
      const res = await apiRequest<{ hits: RagSearchHit[] }>('/api/rag/search', {
        signal: request.signal,
        method: 'POST',
        body: {
          query: ragQuery.trim(),
          collection: ragSearchCol || undefined,
          limit: 10,
        },
      })
      if (!request.signal.aborted) setRagHits(res.hits)
    } catch (err) {
      if (request.signal.aborted) return
      setError(err instanceof Error ? err.message : __t('blad-wyszukiwania-w-bazie-rag-i1hy3m'))
    } finally {
      if (activeSearch.current === request) {
        activeSearch.current = null
        setSearchingRag(false)
      }
    }
  }

  async function handleDeleteDoc(docId: string) {
    setError(null)
    try {
      await apiRequest(`/api/rag/documents/${encodeURIComponent(docId)}`, { method: 'DELETE' })
      invalidateSearch()
      setFeedback(__t('usunieto-dokument-z-indeksu-rag-wyxcuf'))
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-dokumentu-uzj6fs'))
    }
  }

  const selectedWorkflow = workflows.find((w) => w.id === selectedWorkflowId) ?? null

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-raised/70 border border-line">
          <button
            type="button"
            onClick={() => setSubTab('workflows')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'workflows'
                ? 'bg-surface text-ink'
                : 'text-ink'
            }`}
          >
            <Workflow className="w-3.5 h-3.5" />
            {__t('r130.workflowsTab', { count: workflows.length })}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rag')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'rag'
                ? 'bg-surface text-ink'
                : 'text-ink'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            {__t('r130.ragTab', { docs: documents.length, chunks: totalChunks })}
          </button>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {subTab === 'workflows' && (
            <button
              type="button"
              onClick={() => (showBuilder ? (setShowBuilder(false), setEditingWorkflowId(null)) : openNewBuilder())}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showBuilder ? __t('zamknij-kreator-9rd6qh') : __t('nowy-workflow-lxc5gf')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> {__t('odswiez-rx68qi')}{' '}</button>
        </div>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadAll()}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {subTab === 'workflows' ? (
        <div className="space-y-5">
          {showBuilder && (
            <form
              onSubmit={handleSaveWorkflow}
              className="bg-surface border border-line rounded-lg p-5 space-y-4"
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
                      ? __t('edycja-workflow-0-jy3knr', { 0: editingWorkflowId })
                      : __t('kreator-wieloetapowego-workflow-mcp-ai-nrnthx')}
                  </h2>
                  <p className="text-xs text-muted-ink mt-0.5">
                    {__t('katalog-narzedzi-zawiera-mvzt4g')}{' '}<span className="font-mono tabular-nums">{catalogTools.length}</span> {__t('pozycji-w-tym-zamontowane-narzedzia-iiesof')}{' '}<code className="font-mono">bridge_*</code>).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWfSteps((prev) => [...prev, emptyStep(prev.length + 1)])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> {__t('dodaj-krok-xpw20u')}{' '}</button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('nazwa-workflow-ofizrv')}</label>
                  <input aria-label={__t('nazwa-workflow-ofizrv')}
                    type="text"
                    value={wfName}
                    onChange={(e) => setWfName(e.target.value)}
                    placeholder={__t('np-rag-synteza-mistral-zapis-9156qm')}
                    className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('opis-jjirfi')}</label>
                  <input aria-label={__t('opis-jjirfi')}
                    type="text"
                    value={wfDesc}
                    onChange={(e) => setWfDesc(e.target.value)}
                    placeholder={__t('krotki-opis-celu-pipeline-u-ld6ber')}
                    className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
              </div>

              <div className="space-y-3">
                {wfSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-md bg-raised border border-line space-y-3"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                      <div>
                        <label className="block text-xs font-medium mb-1">{__t('id-kroku-uzywane-w-89cn92')}{' '}{'{{steps.<id>.output}}'})</label>
                        <input aria-label={__t('id-kroku-uzywane-w-89cn92')}
                          type="text"
                          value={step.id}
                          onChange={(e) =>
                            setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, id: e.target.value } : it)))
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">{__t('tytul-kroku-df95bj')}</label>
                        <input aria-label={__t('tytul-kroku-df95bj')}
                          type="text"
                          value={step.title}
                          onChange={(e) =>
                            setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, title: e.target.value } : it)))
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">{__t('typ-kroku-1a0nno')}</label>
                        <select aria-label={__t('typ-kroku-1a0nno')}
                          value={step.kind}
                          onChange={(e) =>
                            setWfSteps((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, kind: e.target.value as WorkflowStepKind } : it)),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                        >
                          <option value="mcp_tool">{__t('wywolanie-narzedzia-mcp-chb4ka')}</option>
                          <option value="ai_prompt">{__t('prompt-ai-dowolny-dostawca-yufraw')}</option>
                          <option value="agent_run">{__t('uruchomienie-pod-agenta-poligon-u1rzdn')}</option>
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
                          {__t('kontynuuj-przy-bledzie-a92l02')}{' '}</label>
                        {wfSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setWfSteps((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 text-ink hover:bg-danger-soft rounded cursor-pointer"
                            aria-label={__t('usun-krok-9yhca3')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {step.kind === 'mcp_tool' ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium mb-1">{__t('nazwa-narzedzia-mcp-autouzupelnianie-z-84vmr3')}</label>
                          <input aria-label={__t('nazwa-narzedzia-mcp-autouzupelnianie-z-84vmr3')}
                            type="text"
                            list="wf-mcp-tools-datalist"
                            value={step.toolName}
                            onChange={(e) =>
                              setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, toolName: e.target.value } : it)))
                            }
                            placeholder={__t('np-rag-search-git-status-ulkmbd')}
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">{__t('argumenty-json-z-interpolacja-g9owln')}{' '}{'{{inputs.*}}'})</label>
                          <input aria-label={__t('argumenty-json-z-interpolacja-g9owln')}
                            type="text"
                            value={step.toolArgsJson}
                            onChange={(e) =>
                              setWfSteps((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, toolArgsJson: e.target.value } : it)),
                              )
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium mb-1">{__t('dostawca-ai-opcjonalnie-nh9eaq')}</label>
                            <select aria-label={__t('dostawca-ai-opcjonalnie-nh9eaq')}
                              value={step.providerId}
                              onChange={(e) =>
                                setWfSteps((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, providerId: e.target.value } : it)),
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                            >
                              <option value="">{__t('domyslny-aktywny-dostawca-eou88l')}</option>
                              {providers.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.defaultModel})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium mb-1">{__t('nadpisanie-modelu-opcjonalnie-rbs4gm')}</label>
                            <input aria-label={__t('nadpisanie-modelu-opcjonalnie-rbs4gm')}
                              type="text"
                              value={step.model}
                              onChange={(e) =>
                                setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, model: e.target.value } : it)))
                              }
                              placeholder={__t('domyslny-model-dostawcy-ao4su1')}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                            />
                          </div>
                        </div>

                        {step.kind === 'agent_run' && (
                          <div className="space-y-3 pt-2 border-t border-line">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                              <div>
                                <label className="block text-xs font-medium mb-1">{__t('skill-pod-agenta-opcjonalnie-ug86jd')}</label>
                                <select aria-label={__t('skill-pod-agenta-opcjonalnie-ug86jd')}
                                  value={step.skillSlug}
                                  onChange={(e) =>
                                    setWfSteps((prev) =>
                                      prev.map((it, i) => (i === idx ? { ...it, skillSlug: e.target.value } : it)),
                                    )
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                                >
                                  <option value="">{__t('brak-przypietego-skilla-28ijgm')}</option>
                                  {skills.map((sk) => (
                                    <option key={sk.slug} value={sk.slug}>
                                      {sk.name} ({sk.latestVersion ?? 'v1'})
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-medium mb-1">{__t('limit-krokow-pod-agenta-1-kqp0ud')}</label>
                                <input aria-label={__t('limit-krokow-pod-agenta-1-kqp0ud')}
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
                                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-surface border border-line"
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
                                <span>{__t('czekaj-na-wynik-koncowy-do-spuy3s')}</span>
                              </label>
                            </div>

                            {toolGroups.length > 0 && (
                              <div>
                                <p className="text-xs font-medium text-ink mb-1.5">
                                  {__t('dozwolone-grupy-narzedzi-pod-agenta-wlfjae')}{step.allowedToolGroups.length || __t('domyslne-wszystkie-75p2jf')}):
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {toolGroups.map((grp) => {
                                    const active = step.allowedToolGroups.includes(grp.group)
                                    return (
                                      <button
                                        key={grp.group}
                                        type="button"
                                        onClick={() => toggleStepGroup(idx, grp.group)}
                                        className={`px-2 py-1 text-xs font-mono rounded border transition-colors cursor-pointer ${
                                          active
                                            ? 'bg-accent/15 border-accent text-accent'
                                            : 'bg-surface border-line text-muted-ink'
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
                          <label className="block text-xs font-medium mb-1">{__t('tresc-promptu-wd3bb1')}</label>
                          <textarea aria-label={__t('tresc-promptu-wd3bb1')}
                            rows={2}
                            value={step.prompt}
                            onChange={(e) =>
                              setWfSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, prompt: e.target.value } : it)))
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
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
                  className="px-3.5 py-1.5 text-xs rounded-md border border-line cursor-pointer"
                >
                  {__t('anuluj-kr93jw')}</button>
                <button
                  type="submit"
                  disabled={savingWorkflow}
                  className="px-4 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingWorkflow
                    ? __t('zapisywanie-ara9b5')
                    : editingWorkflowId
                      ? __t('zapisz-zmiany-pgkr68')
                      : __t('zapisz-workflow-c3m5jz')}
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
            <div className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-line">
                <h2 className="text-sm font-semibold">{__t('zapisane-workflow-2insjb')}{workflows.length})</h2>
              </div>
              <div className="divide-y divide-line">
                {workflows.map((wf) => (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => setSelectedWorkflowId(wf.id)}
                    className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                      wf.id === selectedWorkflowId ? 'bg-accent-soft/70' : 'hover:bg-raised'
                    }`}
                  >
                    <p className="text-xs font-semibold">{wf.name}</p>
                    <p className="text-xs text-muted-ink mt-0.5 line-clamp-2">{wf.description}</p>
                    <p className="text-xs font-mono text-muted-ink mt-1">
                      {wf.id} · {wf.steps.length} {__t('krokow-2444tg')}{' '}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-8 space-y-5">
              {selectedWorkflow && (
                <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-line">
                    <div>
                      <h3 className="text-base font-semibold">{selectedWorkflow.name}</h3>
                      <p className="text-xs text-muted-ink mt-0.5">{selectedWorkflow.description}</p>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={runningWorkflowId === selectedWorkflow.id}
                        onClick={() => void handleRunWorkflow(selectedWorkflow.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningWorkflowId === selectedWorkflow.id ? __t('wykonywanie-nx9y64') : __t('uruchom-pipeline-pkgh2s')}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditBuilder(selectedWorkflow)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" /> {__t('edytuj-3g3i3m')}{' '}</button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteWorkflow(selectedWorkflow.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-danger text-ink hover:bg-danger-soft whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> {__t('usun-t27asg')}{' '}</button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1">{__t('parametry-wejsciowe-json-dla-6krn03')}{' '}{'{{inputs.*}}'})</label>
                    <textarea aria-label={__t('parametry-wejsciowe-json-dla-6krn03')}
                      rows={3}
                      value={runInputsRaw}
                      onChange={(e) => setRunInputsRaw(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                    />
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-ink">{__t('kroki-pipeline-u-f2npx3')}</p>
                    {selectedWorkflow.steps.map((st, idx) => (
                      <div
                        key={st.id}
                        className="p-3 rounded-md bg-raised border border-line text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <div>
                            <span className="font-mono tabular-nums text-muted-ink mr-2">#{idx + 1} [{st.id}]</span>
                            <span className="font-semibold">{st.title}</span>
                            <span className="ml-2 font-mono text-xs text-accent">
                              {st.kind === 'mcp_tool'
                                ? `MCP: ${st.toolName}`
                                : `${st.kind}${st.model ? ` (${st.model})` : ''}`}
                            </span>
                          </div>
                          {st.kind === 'agent_run' && (
                            <p className="text-xs font-mono tabular-nums text-muted-ink">
                              {[
                                st.skillSlug ? `skill: ${st.skillSlug}` : null,
                                `maxSteps: ${st.maxSteps ?? 6}`,
                                st.waitForCompletion === false ? 'asynchroniczny' : __t('oczekuje-na-wynik-tdmqcm'),
                                st.allowedToolGroups && st.allowedToolGroups.length > 0
                                  ? __t('grupy-0-tohrok', { 0: st.allowedToolGroups.join(', ') })
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                        {st.continueOnError && <span className="text-xs font-mono text-muted-ink">continueOnError</span>}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Execution History & Step Trace */}
              <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{__t('historia-wykonan-3ne253')}{runs.length})</h3>
                  {runs.length > 0 && (
                    <select
                      value={selectedRun?.id ?? ''}
                      onChange={(e) => setSelectedRun(runs.find((r) => r.id === e.target.value) ?? null)}
                      className="px-2.5 py-1 text-xs font-mono rounded-md bg-raised border border-line"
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
                  <p className="text-xs text-muted-ink">
                    {__t('brak-zarejestrowanych-uruchomien-workflow-klikni-nl739n')}</p>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs font-mono text-muted-ink">
                      {__t('run-m3dddc')}{' '}{selectedRun.id} {__t('status-d5q1nm')}{' '}{selectedRun.status} {__t('czas-ll12uv')}{' '}{selectedRun.durationMs} ms · Start: {formatTimestamp(selectedRun.startedAt)}
                    </p>
                    {selectedRun.stepResults.map((sr) => (
                      <div
                        key={sr.stepId}
                        className="p-3 rounded-md bg-raised border border-line space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold">
                            [{sr.stepId}] {sr.title}
                          </span>
                          <span
                            className={`font-mono ${
                              sr.status === 'ok'
                                ? 'text-ok'
                                : sr.status === 'error'
                                  ? 'text-danger'
                                  : 'text-muted-ink'
                            }`}
                          >
                            {sr.status} · {sr.durationMs} ms
                          </span>
                        </div>
                        {sr.runId && (
                          <button
                            type="button"
                            onClick={() => onNavigate('dojo', sr.runId!)}
                            className="text-xs text-accent hover:underline cursor-pointer"
                          >
                            {__t('otworz-uruchomienie-agenta-yxlemf')}{' '}{sr.runId} {__t('w-poligonie-ycpudc')}{' '}</button>
                        )}
                        {sr.error && <p className="text-xs text-danger font-mono">{sr.error}</p>}
                        {sr.output && (
                          <pre tabIndex={0} className="p-2.5 rounded bg-raised text-ink text-xs font-mono overflow-auto max-h-48 whitespace-pre-wrap break-words">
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
              className="bg-surface border border-line rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <FolderSearch className="w-4 h-4 text-accent" />
                <h2 className="text-sm font-semibold">{__t('indeksuj-pliki-projektu-do-rag-d3v1ts')}</h2>
              </div>
              <p className="text-xs text-muted-ink">
                {__t('automatycznie-pomija-fou620')}{' '}<code className="font-mono">.env</code>{__t('klucze-prywatne-cwct09')}{' '}<code className="font-mono">node_modules</code>, <code className="font-mono">.git</code> {__t('oraz-binaria-9ct16r')}{' '}</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('sciezka-w-repozytorium-sy6ico')}</label>
                  <input aria-label={__t('sciezka-w-repozytorium-sy6ico')}
                    type="text"
                    value={indexPath}
                    onChange={(e) => setIndexPath(e.target.value)}
                    placeholder={__t('np-src-lub-p29aqs')}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('kolekcja-rcqqqr')}</label>
                  <input
                    type="text"
                    value={indexCollection}
                    onChange={(e) => setIndexCollection(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="text-xs text-ink">
                  {__t('limit-plikow-7ujtdk')}{' '}<input
                    type="number"
                    min={1}
                    max={200}
                    value={indexMaxFiles}
                    onChange={(e) => setIndexMaxFiles(Number.parseInt(e.target.value, 10) || 60)}
                    className="ml-2 w-20 px-2 py-1 text-xs font-mono rounded bg-raised border border-line"
                  />
                </label>
                <button
                  type="submit"
                  disabled={indexing}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  {indexing ? __t('indeksowanie-vzq1te') : __t('indeksuj-teraz-xrep9s')}
                </button>
              </div>
            </form>

            <form
              onSubmit={handleIngestText}
              className="bg-surface border border-line rounded-lg p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold">{__t('dodaj-wlasny-dokument-specyfikacje-ke633k')}</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('tytul-dokumentu-4dz18p')}</label>
                  <input aria-label={__t('tytul-dokumentu-4dz18p')}
                    type="text"
                    required
                    value={ingestTitle}
                    onChange={(e) => setIngestTitle(e.target.value)}
                    placeholder={__t('np-architektura-api-v2-xjybvm')}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('kolekcja-rcqqqr')}</label>
                  <input
                    type="text"
                    value={ingestCollection}
                    onChange={(e) => setIngestCollection(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
              </div>
              <textarea
                rows={4}
                required
                value={ingestContent}
                onChange={(e) => setIngestContent(e.target.value)}
                placeholder={__t('wklej-tresc-dokumentacji-procedury-lub-l1qm5k')}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
              <button
                type="submit"
                disabled={ingesting}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
              >
                {ingesting ? __t('zapisywanie-ara9b5') : __t('dodaj-do-indeksu-rag-as7x67')}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <form
              onSubmit={handleRagSearch}
              className="bg-surface border border-line rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-accent" />
                <h2 className="text-sm font-semibold">{__t('wyszukiwanie-hybrydowe-bm25-semantyka-trigramowa-k91lv6')}</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="search"
                  value={ragQuery}
                  onChange={(e) => { invalidateSearch(); setRagQuery(e.target.value) }}
                  placeholder={__t('zadaj-pytanie-lub-podaj-slowa-01n7ea')}
                  className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-md bg-raised border border-line"
                />
                <select
                  value={ragSearchCol}
                  onChange={(e) => { invalidateSearch(); setRagSearchCol(e.target.value) }}
                  className="px-2.5 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                >
                  <option value="">{__t('wszystkie-kolekcje-rxtcxa')}</option>
                  {collections.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.documentsCount})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={searchingRag}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  {searchingRag ? __t('r130.searching') : __t('szukaj-43ywun')}
                </button>
              </div>

              {ragHits !== null && (
                <div className="space-y-2.5 pt-2">
                  {ragHits.length === 0 ? (
                    <p className="text-xs text-muted-ink">{__t('brak-dopasowan-dla-tego-zapytania-75rasi')}</p>
                  ) : (
                    ragHits.map((hit) => (
                      <div
                        key={`${hit.docId}-${hit.chunkIndex}`}
                        className="p-3 rounded-md bg-raised border border-line space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                          <span className="font-semibold text-accent">
                            {hit.sourcePath ?? hit.title} (L{hit.startLine}–{hit.endLine})
                          </span>
                          <span className="text-muted-ink">
                            {__t('r130.ragHitMeta', { collection: hit.collection, score: hit.score })}
                          </span>
                        </div>
                        <pre tabIndex={0} className="p-2.5 rounded bg-raised text-ink text-xs font-mono overflow-auto max-h-40 whitespace-pre-wrap break-words">
                          {hit.excerpt}
                        </pre>
                      </div>
                    ))
                  )}
                </div>
              )}
            </form>

            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-line flex items-center justify-between">
                <h3 className="text-sm font-semibold">{__t('zaindeksowane-dokumenty-v2xtta')}{documents.length})</h3>
                <span className="text-xs font-mono text-muted-ink">{collections.length} {__t('kolekcji-emdye3')}</span>
              </div>
              {documents.length === 0 ? (
                <div className="p-5 text-xs text-muted-ink">
                  {__t('indeks-rag-jest-pusty-zaindeksuj-poue1z')}{' '}<code className="font-mono">src</code> {__t('po-lewej-stronie-lub-dodaj-sd5vw1')}{' '}</div>
              ) : (
                <div className="divide-y divide-line max-h-80 overflow-y-auto">
                  {documents.map((doc) => (
                    <div key={doc.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{doc.title}</p>
                        <p className="text-xs font-mono text-muted-ink">
                          {doc.collection} · {doc.chunkCount} {__t('fragmentow-st5vp2')}{' '}{doc.charCount} {__t('znakow-0rdmrv')}{' '}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteDoc(doc.id)}
                        className="p-1.5 text-ink hover:bg-danger-soft rounded shrink-0 cursor-pointer"
                        aria-label={__t('usun-dokument-gjphk1')}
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

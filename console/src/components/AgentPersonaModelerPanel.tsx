import {
  Check,
  Code2,
  Copy,
  FileCode2,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentPersonaArchetype,
  AgentPersonaModelerReport,
  AgentPersonaYamlPreview,
} from '../types'

interface AgentPersonaModelerPanelProps {
  refreshSignal: number
  onApplyPersonaToDojoDraft?: (persona: AgentPersonaArchetype) => void
  onPersonaReportChanged?: (report: AgentPersonaModelerReport) => void
}

const NEW_CUSTOM_YAML_TEMPLATE = `# Agent Persona Archetype: Custom Behavioral Profile
archetype_name: Performance Refactor Specialist
slug: performance-refactor-specialist
category: debugging
summary: Specjalista optymalizacji ścieżek krytycznych, redukcji alokacji i eliminacji zbędnych wywołań I/O.
role_directive: Jesteś inżynierem wydajności i profilowania. Przed każdą zmianą zmierz koszt operacji i wskaż wąskie gardło w kodzie lub zapytaniach.
tone: Analityczny, konkretny, zorientowany na mierzalne metryki (latencja, p95, tokeny)
risk_tolerance: conservative
verification_policy: strict_evidence_first
tool_usage_strategy: Najpierw odczytaj ślady wykonania i profil modułu, a po zmianie porównaj wynik przed i po optymalizacji.
max_steps_hint: 8
token_budget_hint: 28000
auto_inject_in_dojo: false
core_directives:
  - Wskazuj dokładną złożoność obliczeniową i koszt I/O badanego fragmentu kodu.
  - Zachowuj 100% kompatybilności wstecznej istniejących kontraktów API i testów.
  - Dokumentuj uzyskane przyspieszenie lub redukcję rozmiaru kontekstu.
forbidden_behaviors:
  - Nie wprowadzaj przedwczesnych mikro-optymalizacji kosztem czytelności architektury.
  - Nie zmieniaj zachowania biznesowego bez jawnego potwierdzenia w testach.
recommended_tool_groups:
  - environment
  - files
  - traces
  - memory
  - skills
recommended_skills:
  - ast-surgical-fuzzy-patcher
  - mcp-tool-verification`

export function AgentPersonaModelerPanel({
  refreshSignal,
  onApplyPersonaToDojoDraft,
  onPersonaReportChanged,
}: AgentPersonaModelerPanelProps) {
  const [report, setReport] = useState<AgentPersonaModelerReport | null>(null)
  const [selectedSlug, setSelectedSlug] = useState<string>('conservative-debugger')
  const [yamlDraft, setYamlDraft] = useState<string>('')
  const [autoInjectDraft, setAutoInjectDraft] = useState<boolean>(true)
  const [livePreview, setLivePreview] = useState<AgentPersonaYamlPreview | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [saving, setSaving] = useState<boolean>(false)
  const [previewBusy, setPreviewBusy] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const loadPersonas = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await apiRequest<AgentPersonaModelerReport>('/api/dojo/personas')
      setReport(data)
      onPersonaReportChanged?.(data)
      const current =
        data.archetypes.find((a) => a.slug === selectedSlug) ??
        data.activeDefaultPersona ??
        data.archetypes[0] ??
        null
      if (current) {
        setSelectedSlug(current.slug)
        setYamlDraft(current.yamlTemplate)
        setAutoInjectDraft(current.autoInjectInDojo)
        setLivePreview({
          valid: true,
          errors: [],
          parsedSpec: current.parsedSpec,
          compiledSystemPromptModifier: current.compiledSystemPromptModifier,
          modifierSha256: current.modifierSha256,
        })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać archetypów Agent Persona Modeler.')
    } finally {
      setLoading(false)
    }
  }, [selectedSlug, onPersonaReportChanged])

  useEffect(() => {
    void loadPersonas()
  }, [loadPersonas, refreshSignal])

  const handleSelectArchetype = (persona: AgentPersonaArchetype) => {
    setSelectedSlug(persona.slug)
    setYamlDraft(persona.yamlTemplate)
    setAutoInjectDraft(persona.autoInjectInDojo)
    setError(null)
    setFeedback(null)
    setLivePreview({
      valid: true,
      errors: [],
      parsedSpec: persona.parsedSpec,
      compiledSystemPromptModifier: persona.compiledSystemPromptModifier,
      modifierSha256: persona.modifierSha256,
    })
  }

  const handleNewArchetypeDraft = () => {
    setSelectedSlug('performance-refactor-specialist')
    setYamlDraft(NEW_CUSTOM_YAML_TEMPLATE)
    setAutoInjectDraft(false)
    setFeedback('Wczytano szablon YAML dla nowego archetypu behawioralnego. Dostosuj pola i kliknij „Skompiluj i zapisz archetyp YAML”.')
    void handleCompilePreview(NEW_CUSTOM_YAML_TEMPLATE)
  }

  const handleCompilePreview = async (yamlText?: string) => {
    const targetYaml = yamlText ?? yamlDraft
    if (!targetYaml.trim()) return
    setPreviewBusy(true)
    try {
      const preview = await apiRequest<AgentPersonaYamlPreview>('/api/dojo/personas/preview-yaml', {
        method: 'POST',
        body: { yamlTemplate: targetYaml },
      })
      setLivePreview(preview)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się skompilować podglądu YAML.')
    } finally {
      setPreviewBusy(false)
    }
  }

  const handleSavePersonaYaml = async (e: FormEvent) => {
    e.preventDefault()
    if (!yamlDraft.trim()) return
    setSaving(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        persona: AgentPersonaArchetype
        report: AgentPersonaModelerReport
      }>('/api/dojo/personas', {
        method: 'POST',
        body: {
          yamlTemplate: yamlDraft,
          autoInjectInDojo: autoInjectDraft,
          exclusiveDefault: true,
        },
      })
      setReport(res.report)
      onPersonaReportChanged?.(res.report)
      setSelectedSlug(res.persona.slug)
      setYamlDraft(res.persona.yamlTemplate)
      setAutoInjectDraft(res.persona.autoInjectInDojo)
      setLivePreview({
        valid: true,
        errors: [],
        parsedSpec: res.persona.parsedSpec,
        compiledSystemPromptModifier: res.persona.compiledSystemPromptModifier,
        modifierSha256: res.persona.modifierSha256,
      })
      setFeedback(
        `Zapisano i skompilowano archetyp YAML "${res.persona.name}" (${res.persona.slug}, SHA-256: ${res.persona.modifierSha256.slice(0, 12)})${
          res.persona.autoInjectInDojo ? ' — aktywne automatyczne wstrzykiwanie do nowych sesji Dojo.' : '.'
        }`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd zapisu szablonu YAML persony.')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleAutoInject = async (persona: AgentPersonaArchetype, nextAutoInject: boolean) => {
    setSaving(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        persona: AgentPersonaArchetype
        report: AgentPersonaModelerReport
      }>(`/api/dojo/personas/${encodeURIComponent(persona.slug)}/auto-inject`, {
        method: 'PATCH',
        body: {
          autoInjectInDojo: nextAutoInject,
          exclusiveDefault: true,
        },
      })
      setReport(res.report)
      onPersonaReportChanged?.(res.report)
      if (selectedSlug === res.persona.slug) {
        setAutoInjectDraft(res.persona.autoInjectInDojo)
      }
      setFeedback(
        nextAutoInject
          ? `Ustawiono "${res.persona.name}" jako domyślną personę automatycznie wstrzykiwaną do system-promptu wszystkich nowych sesji Dojo.`
          : `Wyłączono automatyczne wstrzykiwanie persony "${res.persona.name}" w Dojo.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przełączyć statusu Auto-Inject.')
    } finally {
      setSaving(false)
    }
  }

  const handleDeletePersona = async (persona: AgentPersonaArchetype) => {
    if (persona.isBuiltInPreset) return
    setSaving(true)
    setError(null)
    try {
      const res = await apiRequest<{ deleted: boolean; report: AgentPersonaModelerReport }>(
        `/api/dojo/personas/${encodeURIComponent(persona.slug)}`,
        { method: 'DELETE' },
      )
      setReport(res.report)
      onPersonaReportChanged?.(res.report)
      const fallback = res.report.activeDefaultPersona ?? res.report.archetypes[0] ?? null
      if (fallback) {
        handleSelectArchetype(fallback)
      }
      setFeedback(`Usunięto niestandardowy archetyp "${persona.name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć archetypu.')
    } finally {
      setSaving(false)
    }
  }

  const handleCopy = async (key: string, text: string) => {
    await copyTextSafe(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000)
  }

  const selectedPersona =
    report?.archetypes.find((a) => a.slug === selectedSlug) ??
    report?.activeDefaultPersona ??
    report?.archetypes[0] ??
    null

  return (
    <div className="space-y-5">
      {/* Top Banner & Summary Metrics */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Agent Persona Modeler (Szablony Behawioralne YAML &amp; Auto-Iniekcja System-Promptu w Dojo)
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
              Definiuj wysokopoziomowe archetypy zachowania agentów (np. <strong>Conservative Debugger</strong>,{' '}
              <strong>Creative Prototyper</strong>, <strong>Zero-Trust Security Sentinel</strong>) za pomocą deklaratywnych
              szablonów YAML. System kompiluje je do deterministycznych modyfikatorów <code>systemInstruction</code> i
              automatycznie wstrzykuje do nowych sesji w Poligonie Dojo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleNewArchetypeDraft}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nowy archetyp YAML
            </button>
            <button
              type="button"
              onClick={() => void loadPersonas()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Odśwież
            </button>
          </div>
        </div>

        {/* Summary KPI Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Aktywny domyślny modyfikator Dojo (Auto-Inject)
            </div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-1 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {report?.activeDefaultPersona
                  ? `${report.activeDefaultPersona.name} (${report.activeDefaultPersona.slug})`
                  : 'Brak aktywnej domyślnej persony'}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Zarejestrowane archetypy YAML
            </div>
            <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {report?.archetypes.length ?? 0} archetypów ({report?.autoInjectEnabledCount ?? 0} auto-inject)
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Łączna liczba wstrzyknięć do sesji Dojo
            </div>
            <div className="text-sm font-mono font-semibold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
              {report?.totalInjectionsCount ?? 0} sesji agentowych
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* Main 3-Column / 2-Column Layout: Archetypes List -> YAML Template Editor & Compiler Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left column: Behavioral Archetypes Catalog */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Archetypy Behawioralne ({report?.archetypes.length ?? 0})
              </h3>
              <span className="text-[11px] font-mono text-slate-500">YAML v1</span>
            </div>

            <div className="space-y-2.5">
              {(report?.archetypes ?? []).map((persona) => {
                const isSelected = persona.slug === selectedSlug
                return (
                  <div
                    key={persona.id}
                    className={`p-3.5 rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-500 dark:border-blue-500'
                        : 'bg-slate-50/70 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectArchetype(persona)}
                        className="text-left flex-1 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {persona.name}
                          </span>
                          {persona.autoInjectInDojo && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                              AUTO-INJECT DOJO
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          {persona.slug} · ryzyko: {persona.parsedSpec.riskTolerance} · wstrzyknięć:{' '}
                          {persona.injectionsCount}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 line-clamp-2">
                          {persona.summary}
                        </p>
                      </button>

                      {!persona.isBuiltInPreset && (
                        <button
                          type="button"
                          onClick={() => void handleDeletePersona(persona)}
                          title="Usuń niestandardowy archetyp"
                          className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => void handleToggleAutoInject(persona, !persona.autoInjectInDojo)}
                        disabled={saving}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                          persona.autoInjectInDojo
                            ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-500'
                            : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {persona.autoInjectInDojo ? 'Domyślny w Dojo (Aktywny)' : 'Ustaw jako Auto-Inject w Dojo'}
                      </button>

                      {onApplyPersonaToDojoDraft && (
                        <button
                          type="button"
                          onClick={() => onApplyPersonaToDojoDraft(persona)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          Użyj w nowym zadaniu Dojo
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Right column: YAML Template Editor & Live Compiled System-Prompt Modifier */}
        <div className="lg:col-span-8 space-y-4">
          <form
            onSubmit={handleSavePersonaYaml}
            className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Edytor Szablonu YAML Archetypu Behawioralnego</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Obsługiwane klucze: <code>archetype_name</code>, <code>slug</code>, <code>category</code>,{' '}
                  <code>role_directive</code>, <code>tone</code>, <code>risk_tolerance</code>,{' '}
                  <code>verification_policy</code>, <code>core_directives</code>, <code>forbidden_behaviors</code>,{' '}
                  <code>recommended_tool_groups</code>, <code>recommended_skills</code>.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCompilePreview()}
                  disabled={previewBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  Waliduj i odśwież podgląd promptu
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {saving ? 'Kompilacja YAML…' : 'Skompiluj i zapisz archetyp YAML'}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="persona-yaml-editor"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Definicja YAML ({selectedPersona?.name ?? 'Nowy archetyp'})
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoInjectDraft}
                    onChange={(e) => setAutoInjectDraft(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700"
                  />
                  <span>Automatycznie wstrzykuj jako domyślny system-prompt dla nowych sesji Dojo</span>
                </label>
              </div>

              <textarea
                id="persona-yaml-editor"
                value={yamlDraft}
                onChange={(e) => {
                  setYamlDraft(e.target.value)
                }}
                rows={18}
                spellCheck={false}
                className="w-full font-mono text-xs leading-relaxed p-3.5 rounded-lg bg-slate-950 text-slate-100 border border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Live Compiled System-Prompt Modifier Output */}
            {livePreview && (
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded ${
                        livePreview.valid
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                          : 'bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-300'
                      }`}
                    >
                      {livePreview.valid ? 'YAML ZWERYFIKOWANY' : 'BŁĄD WALIDACJI YAML'}
                    </span>
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Skompilowany Modyfikator System-Promptu (wstrzykiwany do Dojo Runner)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-slate-500">
                      SHA-256: {livePreview.modifierSha256.slice(0, 14)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy('compiled-prompt', livePreview.compiledSystemPromptModifier)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {copiedKey === 'compiled-prompt' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          Skopiowano
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Kopiuj System-Prompt
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {!livePreview.valid && livePreview.errors.length > 0 && (
                  <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 space-y-1">
                    {livePreview.errors.map((err, idx) => (
                      <div key={idx}>• {err}</div>
                    ))}
                  </div>
                )}

                <pre className="p-3 rounded bg-slate-900 text-emerald-200 font-mono text-xs whitespace-pre-wrap overflow-x-auto border border-slate-800">
                  {livePreview.compiledSystemPromptModifier}
                </pre>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
                  <span>
                    Rekomendowane grupy narzędzi:{' '}
                    <strong className="font-mono">
                      {livePreview.parsedSpec.recommendedToolGroups.join(', ') || 'brak'}
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    Sugerowany limit kroków: <strong className="font-mono">{livePreview.parsedSpec.maxStepsHint}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    Budżet tokenów:{' '}
                    <strong className="font-mono">
                      {livePreview.parsedSpec.tokenBudgetHint.toLocaleString('pl-PL')}
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </form>

          {/* Recent Dojo System-Prompt Injection Audit Ledger */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Rejestr Wstrzyknięć System-Promptu do Sesji Dojo ({report?.recentInjectionReceipts.length ?? 0})
              </h3>
              <span className="text-[11px] text-slate-500">Dowody wykonania (Run ID &amp; SHA-256)</span>
            </div>

            {(report?.recentInjectionReceipts ?? []).length === 0 ? (
              <div className="text-xs text-slate-500 py-3">
                Brak zarejestrowanych wstrzyknięć persony. Uruchom nowe zadanie w Poligonie Dojo, aby zobaczyć ślad
                automatycznej iniekcji system-promptu.
              </div>
            ) : (
              <div className="space-y-2">
                {(report?.recentInjectionReceipts ?? []).slice(0, 6).map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{rec.personaName}</span>
                        <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300">
                          {rec.injectionMode === 'auto_default' ? 'AUTO-DEFAULT' : 'EXPLICIT'}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">Run: {rec.runId}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Sesja: {rec.sessionId} · Hash promptu: {rec.modifierSha256.slice(0, 12)}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">{formatTimestamp(rec.injectedAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

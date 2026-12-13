import { __t } from '../lib/i18n'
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
summary: Specialist for critical-path optimisation, allocation reduction and removing needless I/O calls.
role_directive: You are a performance and profiling engineer. Before every change, measure the cost of the operation and point to the bottleneck in the code or the queries.
tone: Analytical, concrete, focused on measurable metrics (latency, p95, tokens)
risk_tolerance: conservative
verification_policy: strict_evidence_first
tool_usage_strategy: Read the execution traces and the module profile first, then compare the result before and after the optimisation.
max_steps_hint: 8
token_budget_hint: 28000
auto_inject_in_dojo: false
core_directives:
  - State the exact computational complexity and I/O cost of the code you examine.
  - Keep 100% backward compatibility with the existing API contracts and tests.
  - Document the speed-up or the context-size reduction you achieved.
forbidden_behaviors:
  - Do not add premature micro-optimisations at the cost of architectural clarity.
  - Do not change business behaviour without explicit confirmation in the tests.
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-archetypow-u4wmpx'))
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
    setFeedback(__t('wczytano-szablon-yaml-dla-nowego-7okwmu'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-skompilowac-podgladu-1hfwp1'))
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
        __t('zapisano-i-skompilowano-archetyp-yaml-qywyea', { 0: res.persona.name, 1: res.persona.slug, 2: res.persona.modifierSha256.slice(0, 12), 3: res.persona.autoInjectInDojo ? __t('aktywne-automatyczne-wstrzykiwanie-do-nowych-zzh7kq') : '.' }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-zapisu-szablonu-yaml-persony-u6vf7n'))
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
          ? __t('ustawiono-0-jako-domyslna-persone-buiryi', { 0: res.persona.name })
          : __t('wylaczono-automatyczne-wstrzykiwanie-persony-0-nbdcj9', { 0: res.persona.name }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przelaczyc-statusu-00vdyq'))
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
      setFeedback(__t('usunieto-niestandardowy-archetyp-0-d9c5t9', { 0: persona.name }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-archetypu-33s9u9'))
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
      <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-accent" />
              <h2 className="text-base font-semibold text-ink">
                {__t('agent-persona-modeler-szablony-behawioralne-2zotjn')}</h2>
            </div>
            <p className="text-xs text-ink max-w-3xl">
              {__t('definiuj-wysokopoziomowe-archetypy-zachowania-ag-3pqmjx')}{' '}<strong>Conservative Debugger</strong>,{' '}
              <strong>Creative Prototyper</strong>, <strong>Zero-Trust Security Sentinel</strong>{__t('za-pomoca-deklaratywnych-szablonow-yaml-illa3y')}{' '}<code>systemInstruction</code> {__t('i-automatycznie-wstrzykuje-do-nowych-uqwwep')}{' '}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleNewArchetypeDraft}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line bg-surface text-ink hover:bg-raised cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {__t('nowy-archetyp-yaml-mxqm6x')}{' '}</button>
            <button
              type="button"
              onClick={() => void loadPersonas()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {__t('odswiez-rx68qi')}{' '}</button>
          </div>
        </div>

        {/* Summary KPI Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-line">
          <div className="p-3 rounded-md bg-raised border border-line">
            <div className="text-[11px] text-muted-ink">
              {__t('aktywny-domyslny-modyfikator-dojo-auto-duc66o')}</div>
            <div className="text-xs font-semibold text-ink mt-1 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-ok shrink-0" />
              <span>
                {report?.activeDefaultPersona
                  ? `${report.activeDefaultPersona.name} (${report.activeDefaultPersona.slug})`
                  : __t('brak-aktywnej-domyslnej-persony-djyban')}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-md bg-raised border border-line">
            <div className="text-[11px] text-muted-ink">
              {__t('zarejestrowane-archetypy-yaml-hfkh4l')}</div>
            <div className="text-sm font-mono font-semibold text-ink mt-1 tabular-nums">
              {report?.archetypes.length ?? 0} {__t('archetypow-lndspf')}{report?.autoInjectEnabledCount ?? 0} auto-inject)
            </div>
          </div>

          <div className="p-3 rounded-md bg-raised border border-line">
            <div className="text-[11px] text-muted-ink">
              {__t('laczna-liczba-wstrzykniec-do-sesji-jqh2qw')}</div>
            <div className="text-sm font-mono font-semibold text-accent mt-1 tabular-nums">
              {report?.totalInjectionsCount ?? 0} {__t('sesji-agentowych-h49628')}{' '}</div>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-danger flex items-center justify-between gap-4"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ok flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* Main 3-Column / 2-Column Layout: Archetypes List -> YAML Template Editor & Compiler Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left column: Behavioral Archetypes Catalog */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-surface border border-line rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                {__t('archetypy-behawioralne-v6ifwn')}{report?.archetypes.length ?? 0})
              </h3>
              <span className="text-[11px] font-mono text-muted-ink">YAML v1</span>
            </div>

            <div className="space-y-2.5">
              {(report?.archetypes ?? []).map((persona) => {
                const isSelected = persona.slug === selectedSlug
                return (
                  <div
                    key={persona.id}
                    className={`p-3.5 rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-accent-soft/70 border-accent'
                        : 'bg-raised/70 border-line hover:border-line'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectArchetype(persona)}
                        className="text-left flex-1 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-ink">
                            {persona.name}
                          </span>
                          {persona.autoInjectInDojo && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded bg-ok-soft text-ok border border-ok">
                              AUTO-INJECT DOJO
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-muted-ink mt-0.5">
                          {persona.slug} {__t('ryzyko-nxynsu')}{' '}{persona.parsedSpec.riskTolerance} {__t('wstrzykniec-pkgsvt')}{' '}
                          {persona.injectionsCount}
                        </div>
                        <p className="text-xs text-ink mt-1.5 line-clamp-2">
                          {persona.summary}
                        </p>
                      </button>

                      {!persona.isBuiltInPreset && (
                        <button
                          type="button"
                          onClick={() => void handleDeletePersona(persona)}
                          title={__t('usun-niestandardowy-archetyp-51fq6u')}
                          className="p-1 text-muted-ink hover:text-danger cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-line/80">
                      <button
                        type="button"
                        onClick={() => void handleToggleAutoInject(persona, !persona.autoInjectInDojo)}
                        disabled={saving}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                          persona.autoInjectInDojo
                            ? 'bg-ok text-on-accent border-ok hover:bg-ok'
                            : 'bg-surface text-ink border-line hover:bg-raised'
                        }`}
                      >
                        {persona.autoInjectInDojo ? __t('domyslny-w-dojo-aktywny-2y6eyd') : __t('ustaw-jako-auto-inject-w-8p7by6')}
                      </button>

                      {onApplyPersonaToDojoDraft && (
                        <button
                          type="button"
                          onClick={() => onApplyPersonaToDojoDraft(persona)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-accent hover:bg-accent text-on-accent cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          {__t('uzyj-w-nowym-zadaniu-dojo-1appk8')}{' '}</button>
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
            className="bg-surface border border-line rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-accent" />
                  <span>{__t('edytor-szablonu-yaml-archetypu-behawioralnego-e67iq3')}</span>
                </h3>
                <p className="text-xs text-muted-ink mt-0.5">
                  {__t('obslugiwane-klucze-ug5bf9')}{' '}<code>archetype_name</code>, <code>slug</code>, <code>category</code>,{' '}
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  {__t('waliduj-i-odswiez-podglad-promptu-uob1cf')}{' '}</button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {saving ? __t('kompilacja-yaml-kal7n1') : __t('skompiluj-i-zapisz-archetyp-yaml-38t7y0')}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="persona-yaml-editor"
                  className="text-xs font-medium text-ink"
                >
                  {__t('definicja-yaml-3zeslx')}{selectedPersona?.name ?? __t('nowy-archetyp-bntzqm')})
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoInjectDraft}
                    onChange={(e) => setAutoInjectDraft(e.target.checked)}
                    className="rounded border-line"
                  />
                  <span>{__t('automatycznie-wstrzykuj-jako-domyslny-system-nki0js')}</span>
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
                className="w-full font-mono text-xs leading-relaxed p-3.5 rounded-lg bg-raised text-ink border border-line-strong focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            {/* Live Compiled System-Prompt Modifier Output */}
            {livePreview && (
              <div className="p-4 rounded-lg bg-raised border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded ${
                        livePreview.valid
                          ? 'bg-ok-soft text-ok'
                          : 'bg-danger-soft text-danger'
                      }`}
                    >
                      {livePreview.valid ? __t('yaml-zweryfikowany-lqbfxr') : __t('blad-walidacji-yaml-y8729z')}
                    </span>
                    <span className="text-xs font-semibold text-ink">
                      {__t('skompilowany-modyfikator-system-promptu-wstrzyki-lu8smc')}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-muted-ink">
                      SHA-256: {livePreview.modifierSha256.slice(0, 14)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy('compiled-prompt', livePreview.compiledSystemPromptModifier)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-line hover:bg-raised cursor-pointer"
                    >
                      {copiedKey === 'compiled-prompt' ? (
                        <>
                          <Check className="w-3 h-3 text-ok" />
                          {__t('skopiowano-qkqmur')}{' '}</>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          {__t('kopiuj-system-prompt-3srtzp')}{' '}</>
                      )}
                    </button>
                  </div>
                </div>

                {!livePreview.valid && livePreview.errors.length > 0 && (
                  <div className="p-2.5 rounded bg-danger-soft border border-danger-soft text-xs text-danger space-y-1">
                    {livePreview.errors.map((err, idx) => (
                      <div key={idx}>• {err}</div>
                    ))}
                  </div>
                )}

                <pre tabIndex={0} className="p-3 rounded bg-raised text-ok font-mono text-xs whitespace-pre-wrap overflow-x-auto border border-line-strong">
                  {livePreview.compiledSystemPromptModifier}
                </pre>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink">
                  <span>
                    {__t('rekomendowane-grupy-narzedzi-az0mik')}{' '}
                    <strong className="font-mono">
                      {livePreview.parsedSpec.recommendedToolGroups.join(', ') || __t('brak-vgti7p')}
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    {__t('sugerowany-limit-krokow-dsz5zd')}{' '}<strong className="font-mono">{livePreview.parsedSpec.maxStepsHint}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    {__t('budzet-tokenow-11ipb4')}{' '}
                    <strong className="font-mono">
                      {livePreview.parsedSpec.tokenBudgetHint.toLocaleString('pl-PL')}
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </form>

          {/* Recent Dojo System-Prompt Injection Audit Ledger */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                {__t('rejestr-wstrzykniec-system-promptu-do-h19xvl')}{report?.recentInjectionReceipts.length ?? 0})
              </h3>
              <span className="text-[11px] text-muted-ink">{__t('dowody-wykonania-run-id-sha-pzjucp')}</span>
            </div>

            {(report?.recentInjectionReceipts ?? []).length === 0 ? (
              <div className="text-xs text-muted-ink py-3">
                {__t('brak-zarejestrowanych-wstrzykniec-persony-urucho-agvnlg')}</div>
            ) : (
              <div className="space-y-2">
                {(report?.recentInjectionReceipts ?? []).slice(0, 6).map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3 rounded-md bg-raised border border-line flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-ink">{rec.personaName}</span>
                        <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-accent-soft text-accent">
                          {rec.injectionMode === 'auto_default' ? 'AUTO-DEFAULT' : 'EXPLICIT'}
                        </span>
                        <span className="font-mono text-[11px] text-muted-ink">Run: {rec.runId}</span>
                      </div>
                      <div className="text-[11px] font-mono text-muted-ink">
                        {__t('sesja-bl52wj')}{' '}{rec.sessionId} {__t('hash-promptu-yg46an')}{' '}{rec.modifierSha256.slice(0, 12)}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-muted-ink">{formatTimestamp(rec.injectedAt)}</span>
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

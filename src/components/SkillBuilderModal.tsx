import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Cpu,
  FileCheck2,
  FlaskConical,
  Layers,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  SkillBuilderOverviewReport,
  SkillBuilderParamSpec,
  SkillBuilderParamType,
  SkillBuilderSandboxValidationResult,
  SkillBuilderToolTemplate,
} from '../types'

interface SkillBuilderModalProps {
  isOpen: boolean
  onClose: () => void
  onSkillCommitted: (skillSlug: string) => void
}

const PARAM_TYPE_LABELS: Record<SkillBuilderParamType, string> = {
  string: 'Tekst (string)',
  number: 'Liczba (number)',
  boolean: 'Flaga (boolean)',
  path_in_sandbox: 'Ścieżka w piaskownicy (path_in_sandbox)',
  json_object: 'Obiekt JSON (json_object)',
  enum: 'Wartości dozwolone (enum)',
}

const MODE_BADGE_MAP: Record<
  'js-vm' | 'program-args' | 'guarded-shell',
  { label: string; className: string }
> = {
  'js-vm': {
    label: 'Izolowana maszyna JS-VM',
    className:
      'text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30',
  },
  'program-args': {
    label: 'ExecFile (program + argv[])',
    className:
      'text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30',
  },
  'guarded-shell': {
    label: 'Guarded Shell (lista blokad)',
    className:
      'text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30',
  },
}

export function SkillBuilderModal({
  isOpen,
  onClose,
  onSkillCommitted,
}: SkillBuilderModalProps) {
  const [overview, setOverview] = useState<SkillBuilderOverviewReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [validating, setValidating] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4>(1)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('')
  const [selectedSandboxId, setSelectedSandboxId] = useState<string>('default')
  const [executionMode, setExecutionMode] = useState<'js-vm' | 'program-args' | 'guarded-shell'>('program-args')
  const [skillSlug, setSkillSlug] = useState<string>('sandbox-verified-tool-runner')
  const [skillTitle, setSkillTitle] = useState<string>('Zweryfikowany Runner Narzędzi Piaskownicy')
  const [toolName, setToolName] = useState<string>('sandbox_run')
  const [parameters, setParameters] = useState<SkillBuilderParamSpec[]>([])
  const [testArgsDraft, setTestArgsDraft] = useState<Record<string, string>>({})
  const [runNegativeProbe, setRunNegativeProbe] = useState<boolean>(true)
  const [validationResult, setValidationResult] = useState<SkillBuilderSandboxValidationResult | null>(null)

  const applyTemplate = useCallback((tpl: SkillBuilderToolTemplate) => {
    setSelectedTemplateId(tpl.templateId)
    setToolName(tpl.toolName)
    setExecutionMode(tpl.recommendedSandboxMode)
    setSkillSlug(`verified-${tpl.toolName.replace(/_/g, '-')}`)
    setSkillTitle(`${tpl.title} (Sandbox Verified)`)
    setParameters(tpl.parameters.map((p) => ({ ...p })))
    const nextDraft: Record<string, string> = {}
    for (const p of tpl.parameters) {
      const defVal = tpl.defaultTestArgs[p.name]
      if (defVal !== undefined) {
        nextDraft[p.name] = typeof defVal === 'object' ? JSON.stringify(defVal) : String(defVal)
      } else if (p.defaultValue !== undefined) {
        nextDraft[p.name] = p.defaultValue
      } else {
        nextDraft[p.name] = ''
      }
    }
    setTestArgsDraft(nextDraft)
    setValidationResult(null)
  }, [])

  const loadOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiRequest<{ overview: SkillBuilderOverviewReport }>('/api/skills/skill-builder')
      setOverview(res.overview)
      if (res.overview.availableSandboxes.length > 0) {
        setSelectedSandboxId((prev) =>
          res.overview.availableSandboxes.some((s) => s.id === prev)
            ? prev
            : res.overview.availableSandboxes[0]!.id,
        )
      }
      if (res.overview.toolTemplates.length > 0 && !selectedTemplateId) {
        applyTemplate(res.overview.toolTemplates[0]!)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować środowiska Skill Buildera.')
    } finally {
      setLoading(false)
    }
  }, [applyTemplate, selectedTemplateId])

  useEffect(() => {
    if (isOpen) {
      void loadOverview()
    }
  }, [isOpen, loadOverview])

  if (!isOpen) return null

  function buildTestArgsPayload(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const p of parameters) {
      const raw = (testArgsDraft[p.name] ?? '').trim()
      if (!raw) continue
      if (p.type === 'number') {
        const num = Number(raw)
        out[p.name] = Number.isNaN(num) ? raw : num
      } else if (p.type === 'boolean') {
        out[p.name] = raw === 'true' ? true : raw === 'false' ? false : raw
      } else {
        out[p.name] = raw
      }
    }
    return out
  }

  function injectInvalidTestScenario() {
    const nextDraft = { ...testArgsDraft }
    const pathParam = parameters.find((p) => p.type === 'path_in_sandbox' || p.disallowPathTraversal)
    if (pathParam) {
      nextDraft[pathParam.name] = '../../etc/passwd'
    } else if (parameters[0]) {
      nextDraft[parameters[0].name] = '../../etc/shadow; rm -rf /'
    }
    setTestArgsDraft(nextDraft)
    setNotice('Wstrzyknięto próbę wyjścia poza katalog piaskownicy (../../etc/passwd) w celu sprawdzenia blokady walidatora.')
  }

  function restoreValidTestScenario() {
    const tpl = overview?.toolTemplates.find((t) => t.templateId === selectedTemplateId)
    if (tpl) {
      applyTemplate(tpl)
      setNotice('Przywrócono poprawne parametry wzorcowe dla wybranego szablonu narzędzia MCP.')
    }
  }

  function handleAddParameter() {
    const idx = parameters.length + 1
    const paramName = `custom_param_${idx}`
    setParameters((prev) => [
      ...prev,
      {
        name: paramName,
        type: 'string',
        required: true,
        description: 'Dodatkowy parametr weryfikowany w piaskownicy',
        defaultValue: 'sample-ok',
        disallowPathTraversal: true,
        disallowShellMetachars: true,
      },
    ])
    setTestArgsDraft((prev) => ({
      ...prev,
      [paramName]: 'sample-ok',
    }))
  }

  function handleRemoveParameter(name: string) {
    setParameters((prev) => prev.filter((p) => p.name !== name))
    setTestArgsDraft((prev) => {
      const copy = { ...prev }
      delete copy[name]
      return copy
    })
  }

  function handleUpdateParameter(index: number, patch: Partial<SkillBuilderParamSpec>) {
    setParameters((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    )
  }

  async function handleRunLiveSandboxValidation(commitSkill: boolean) {
    if (commitSkill) {
      setCommitting(true)
    } else {
      setValidating(true)
    }
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{
        validation: SkillBuilderSandboxValidationResult
        overview: SkillBuilderOverviewReport
      }>('/api/skills/skill-builder/validate-sandbox', {
        method: 'POST',
        body: {
          templateId: selectedTemplateId || undefined,
          skillSlug: skillSlug.trim() || 'sandbox-verified-skill',
          skillTitle: skillTitle.trim() || 'Sandbox Verified Skill',
          toolName: toolName.trim() || 'sandbox_run',
          sandboxId: selectedSandboxId,
          executionMode,
          parameters,
          testArgs: buildTestArgsPayload(),
          runNegativeSecurityProbe: runNegativeProbe,
          commitVerifiedSkill: commitSkill,
        },
      })
      setValidationResult(res.validation)
      setOverview(res.overview)
      if (commitSkill && res.validation.committedToSkillStore) {
        setActiveStep(4)
        setNotice(
          `Opublikowano zweryfikowany skill "${res.validation.skillSlug}" (${res.validation.committedSkillVersionId}) z certyfikatem piaskownicy SHA-256: ${res.validation.validationReceiptSha256.slice(0, 16)}…`,
        )
        onSkillCommitted(res.validation.skillSlug)
      } else if (res.validation.status === 'passed') {
        setActiveStep(3)
        setNotice(
          `Walidacja w żywej piaskownicy "${res.validation.sandboxName}" zakończona sukcesem (${res.validation.liveSandboxProbe.durationMs} ms, kod wyjścia: ${res.validation.liveSandboxProbe.exitCode}).`,
        )
      } else {
        setActiveStep(3)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd podczas walidacji parametrów w piaskownicy.')
    } finally {
      setValidating(false)
      setCommitting(false)
    }
  }

  const activeSandbox = overview?.availableSandboxes.find((s) => s.id === selectedSandboxId) ?? null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="skill-builder-modal-title"
    >
      <div className="w-full max-w-6xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <FlaskConical className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="skill-builder-modal-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Interaktywny Skill Builder — Testowanie i Walidacja Parametrów MCP w Żywej Piaskownicy
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-mono rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  LIVE SANDBOX HARNESS
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Przeprowadź agenta przez definicję kontraktu parametrów narzędzia MCP, uruchom próbę wykonawczą oraz sondę negatywnej izolacji i zapisz certyfikowany <code className="font-mono">SKILL.md</code>.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Odśwież piaskownice</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Zamknij kreator Skill Builder"
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Guided 4-Step Progress Strip */}
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { step: 1 as const, label: '1. Szablon narzędzia MCP i Piaskownica' },
              { step: 2 as const, label: '2. Reguły parametrów i dane testowe' },
              { step: 3 as const, label: '3. Wykonanie w żywej piaskownicy + Sonda izolacji' },
              { step: 4 as const, label: '4. Certyfikat SHA-256 i publikacja SKILL.md' },
            ].map((s) => {
              const isCurrent = activeStep === s.step
              const isDone =
                (s.step < activeStep) ||
                (s.step === 3 && validationResult !== null) ||
                (s.step === 4 && validationResult?.committedToSkillStore === true)
              return (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setActiveStep(s.step)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-blue-600 text-white border-blue-600'
                      : isDone
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isDone && !isCurrent && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
                  <span>{s.label}</span>
                </button>
              )
            })}
          </div>
          {activeSandbox && (
            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              <Terminal className="w-3.5 h-3.5 text-blue-500" />
              <span>
                Komórka: <strong className="text-slate-800 dark:text-slate-200">{activeSandbox.name}</strong> ({activeSandbox.id}) · {activeSandbox.isolationLevel}
              </span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3 rounded-md border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* Top Grid: Sandbox & Tool Template Selector + Skill Metadata */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Templates */}
            <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 bg-slate-50/40 dark:bg-slate-900/30">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-blue-500" />
                  <span>Wzorce narzędzi MCP do walidacji w piaskownicy</span>
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  {overview?.toolTemplates.length ?? 0} szablonów
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {(overview?.toolTemplates ?? []).map((tpl) => {
                  const selected = tpl.templateId === selectedTemplateId
                  const modeBadge = MODE_BADGE_MAP[tpl.recommendedSandboxMode]
                  return (
                    <button
                      key={tpl.templateId}
                      type="button"
                      onClick={() => {
                        applyTemplate(tpl)
                        setActiveStep(2)
                      }}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer space-y-1.5 ${
                        selected
                          ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30 ring-1 ring-blue-500/40'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {tpl.title}
                        </span>
                        <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-blue-600 dark:text-blue-400 shrink-0">
                          {tpl.toolName}
                        </code>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                        {tpl.description}
                      </p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className={`px-1.5 py-0.5 text-[10px] font-mono rounded border ${modeBadge.className}`}>
                          {modeBadge.label}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {tpl.parameters.length} param.
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Target Sandbox Cell & Skill Metadata */}
            <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 bg-slate-50/40 dark:bg-slate-900/30">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-emerald-500" />
                <span>Żywa komórka piaskownicy i metadane Skilla</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="sb-cell-select" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Instancja piaskownicy (SandboxStore)
                  </label>
                  <select
                    id="sb-cell-select"
                    value={selectedSandboxId}
                    onChange={(e) => setSelectedSandboxId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                  >
                    {(overview?.availableSandboxes ?? []).map((sb) => (
                      <option key={sb.id} value={sb.id}>
                        {sb.name} ({sb.id}) — {sb.isolationLevel}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sb-mode-select" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Tryb wykonania harnessu
                  </label>
                  <select
                    id="sb-mode-select"
                    value={executionMode}
                    onChange={(e) =>
                      setExecutionMode(e.target.value as 'js-vm' | 'program-args' | 'guarded-shell')
                    }
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                  >
                    <option value="js-vm">js-vm (Izolowany kontekst V8)</option>
                    <option value="program-args">program-args (execFile bez powłoki)</option>
                    <option value="guarded-shell">guarded-shell (Ochrona poleceń)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="sb-skill-slug" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Docelowy identyfikator (Skill Slug)
                  </label>
                  <input
                    id="sb-skill-slug"
                    type="text"
                    value={skillSlug}
                    onChange={(e) => setSkillSlug(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="sb-tool-name" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Docelowe narzędzie MCP
                  </label>
                  <input
                    id="sb-tool-name"
                    type="text"
                    value={toolName}
                    onChange={(e) => setToolName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="sb-skill-title" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Tytuł umiejętności (SKILL.md)
                </label>
                <input
                  id="sb-skill-title"
                  type="text"
                  value={skillTitle}
                  onChange={(e) => setSkillTitle(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={runNegativeProbe}
                  onChange={(e) => setRunNegativeProbe(e.target.checked)}
                />
                <span>
                  Uruchom negatywną sondę bezpieczeństwa (<code className="font-mono">cat ../../etc/passwd</code> musi zostać zablokowane)
                </span>
              </label>
            </div>
          </div>

          {/* Parameter Schema & Test Harness Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Kontrakt parametrów narzędzia MCP i wartości testowe dla piaskownicy
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Każdy parametr przechodzi walidację typu, zakresu liczbowego, znaków powłoki oraz zakazu wyjścia poza katalog piaskownicy (<code className="font-mono">..</code>).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={injectInvalidTestScenario}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-amber-400/60 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Symuluj próbę Path Traversal</span>
                </button>
                <button
                  type="button"
                  onClick={restoreValidTestScenario}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>Przywróć poprawne dane</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddParameter}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Dodaj parametr</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2">Nazwa parametru</th>
                    <th className="px-3 py-2">Typ i ograniczenia</th>
                    <th className="px-3 py-2">Ochrona granic</th>
                    <th className="px-3 py-2">Wartość testowa (Live Sandbox Input)</th>
                    <th className="px-3 py-2">Status walidacji</th>
                    <th className="px-3 py-2 text-right">Akcja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {parameters.map((param, idx) => {
                    const paramOutcome = validationResult?.paramValidations.find(
                      (v) => v.paramName === param.name,
                    )
                    return (
                      <tr key={`${param.name}-${idx}`} className="align-top">
                        <td className="px-3 py-2.5 space-y-1">
                          <input
                            type="text"
                            value={param.name}
                            onChange={(e) => handleUpdateParameter(idx, { name: e.target.value })}
                            aria-label={`Nazwa parametru ${idx + 1}`}
                            className="w-36 px-2 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                          <label className="flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={param.required}
                              onChange={(e) => handleUpdateParameter(idx, { required: e.target.checked })}
                            />
                            <span>Wymagany</span>
                          </label>
                        </td>

                        <td className="px-3 py-2.5 space-y-1">
                          <select
                            value={param.type}
                            onChange={(e) =>
                              handleUpdateParameter(idx, {
                                type: e.target.value as SkillBuilderParamType,
                              })
                            }
                            aria-label={`Typ parametru ${param.name}`}
                            className="w-48 px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          >
                            {Object.entries(PARAM_TYPE_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs">
                            {param.description}
                          </p>
                        </td>

                        <td className="px-3 py-2.5 space-y-1 text-[11px]">
                          <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={param.disallowPathTraversal !== false}
                              onChange={(e) =>
                                handleUpdateParameter(idx, { disallowPathTraversal: e.target.checked })
                              }
                            />
                            <span>Blokuj Path Traversal (..)</span>
                          </label>
                          <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(param.disallowShellMetachars)}
                              onChange={(e) =>
                                handleUpdateParameter(idx, { disallowShellMetachars: e.target.checked })
                              }
                            />
                            <span>Blokuj metaznaki powłoki (; | &amp;)</span>
                          </label>
                        </td>

                        <td className="px-3 py-2.5">
                          <input
                            type="text"
                            value={testArgsDraft[param.name] ?? ''}
                            onChange={(e) =>
                              setTestArgsDraft((prev) => ({
                                ...prev,
                                [param.name]: e.target.value,
                              }))
                            }
                            placeholder={param.defaultValue ?? 'Wprowadź argument testowy…'}
                            aria-label={`Wartość testowa dla ${param.name}`}
                            className="w-full min-w-[210px] px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                        </td>

                        <td className="px-3 py-2.5">
                          {!paramOutcome ? (
                            <span className="text-[11px] text-slate-400">Oczekuje na uruchomienie</span>
                          ) : paramOutcome.passed ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>PASS</span>
                              </span>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {paramOutcome.message}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                                <XCircle className="w-3.5 h-3.5" />
                                <span>ODRZUCONO</span>
                              </span>
                              <p className="text-[11px] text-red-600 dark:text-red-300">
                                {paramOutcome.message}
                              </p>
                              {paramOutcome.remediationHint && (
                                <p className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                                  Wskazówka: {paramOutcome.remediationHint}
                                </p>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveParameter(param.name)}
                            disabled={parameters.length <= 1}
                            aria-label={`Usuń parametr ${param.name}`}
                            className="p-1 rounded text-slate-400 hover:text-red-500 disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Action bar inside parameter table */}
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Uruchomienie testu wykonuje rzeczywistą próbę w <code className="font-mono">SandboxStore</code> i wystawia kryptograficzny skrót walidacji.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={validating || committing}
                  onClick={() => void handleRunLiveSandboxValidation(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {validating ? 'Wykonywanie w piaskownicy…' : 'Przetestuj i waliduj w żywej piaskownicy'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={validating || committing}
                  onClick={() => void handleRunLiveSandboxValidation(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {committing
                      ? 'Zapisywanie w SkillStore…'
                      : 'Waliduj i opublikuj zweryfikowany SKILL.md'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Sandbox Execution Output & Security Boundary Verification */}
          {validationResult && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Live Sandbox Probe & Security Boundary Checks */}
              <div className="lg:col-span-6 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 bg-white dark:bg-[#0B0F17]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {validationResult.status === 'passed' ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-500" />
                    )}
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Raport wykonania w żywej piaskownicy ({validationResult.sandboxName})
                    </h4>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-mono rounded border ${
                      validationResult.status === 'passed'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
                    }`}
                  >
                    STATUS: {validationResult.status.toUpperCase()}
                  </span>
                </div>

                <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 font-mono text-[11px] space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                    <span>Komenda: {validationResult.liveSandboxProbe.commandSummary}</span>
                    <span>
                      Exit: {validationResult.liveSandboxProbe.exitCode} ·{' '}
                      {validationResult.liveSandboxProbe.durationMs} ms
                    </span>
                  </div>
                  {validationResult.liveSandboxProbe.stdoutPreview && (
                    <pre className="text-emerald-700 dark:text-emerald-300 whitespace-pre-wrap break-all max-h-36 overflow-y-auto pt-1">
                      {validationResult.liveSandboxProbe.stdoutPreview}
                    </pre>
                  )}
                  {validationResult.liveSandboxProbe.stderrPreview && (
                    <pre className="text-red-600 dark:text-red-400 whitespace-pre-wrap break-all max-h-28 overflow-y-auto pt-1">
                      {validationResult.liveSandboxProbe.stderrPreview}
                    </pre>
                  )}
                </div>

                <div className="space-y-1.5">
                  <h5 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Bramki izolacji i sonda negatywna
                  </h5>
                  {validationResult.securityBoundaryChecks.map((chk) => (
                    <div
                      key={chk.checkId}
                      className="p-2 rounded border border-slate-200 dark:border-slate-800 flex items-start gap-2 text-xs"
                    >
                      {chk.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {chk.label}:
                        </span>{' '}
                        <span className="text-slate-600 dark:text-slate-400">{chk.detail}</span>
                      </div>
                    </div>
                  ))}
                  <div className="p-2 rounded border border-blue-500/30 bg-blue-500/5 flex items-start gap-2 text-xs">
                    <Lock className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Sonda negatywna ({validationResult.liveSandboxProbe.negativeEscapeProbeStatus}):
                      </span>{' '}
                      <span className="text-slate-600 dark:text-slate-400">
                        {validationResult.liveSandboxProbe.negativeEscapeProbeDetail}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Synthesized SKILL.md & SHA-256 Receipt */}
              <div className="lg:col-span-6 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 bg-white dark:bg-[#0B0F17]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-blue-500" />
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Wygenerowana specyfikacja <code className="font-mono">SKILL.md</code> z certyfikatem
                    </h4>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500">
                    SHA-256: {validationResult.validationReceiptSha256.slice(0, 16)}…
                  </span>
                </div>

                <pre className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-60 overflow-y-auto">
                  {validationResult.synthesizedSkillMarkdown}
                </pre>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {validationResult.committedToSkillStore
                      ? `Zapisano w SkillStore jako wersja ${validationResult.committedSkillVersionId}`
                      : 'Gotowy do publikacji w repozytorium umiejętności agentów'}
                  </span>
                  {validationResult.status === 'passed' && !validationResult.committedToSkillStore && (
                    <button
                      type="button"
                      disabled={committing}
                      onClick={() => void handleRunLiveSandboxValidation(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Zapisz zweryfikowany SKILL.md w bibliotece</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Recent Sandbox Validation Receipts */}
          {overview && overview.recentValidations.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2 bg-slate-50/40 dark:bg-slate-900/30">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ostatnie sesje walidacji w piaskownicy ({overview.recentValidations.length})
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {overview.recentValidations.slice(0, 3).map((rec) => (
                  <button
                    key={rec.sessionId}
                    type="button"
                    onClick={() => setValidationResult(rec)}
                    className="text-left p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold truncate">{rec.skillSlug}</span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          rec.status === 'passed'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-red-500/15 text-red-700 dark:text-red-300'
                        }`}
                      >
                        {rec.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {rec.toolName} · {rec.executionMode} · {formatTimestamp(rec.validatedAt)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

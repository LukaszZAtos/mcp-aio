import { __t } from '../lib/i18n'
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
import { useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { useModalFocus } from '../lib/modal-focus'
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
  string: __t('tekst-string-58ksx8'),
  number: __t('liczba-number-jejvpm'),
  boolean: __t('flaga-boolean-l4ou8x'),
  path_in_sandbox: __t('sciezka-w-piaskownicy-path-in-g0nqic'),
  json_object: __t('obiekt-json-json-object-1nq1te'),
  enum: __t('wartosci-dozwolone-enum-a2ij6u'),
}

const MODE_BADGE_MAP: Record<
  'js-vm' | 'program-args' | 'guarded-shell',
  { label: string; className: string }
> = {
  'js-vm': {
    label: __t('izolowana-maszyna-js-vm-qhjhjb'),
    className:
      'text-ok border-ok bg-ok-soft',
  },
  'program-args': {
    label: 'ExecFile (program + argv[])',
    className:
      'text-accent border-accent bg-accent-soft',
  },
  'guarded-shell': {
    label: __t('guarded-shell-lista-blokad-r87t00'),
    className:
      'text-warn border-warn bg-warn-soft',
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
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocus(isOpen, onClose, dialogRef)

  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4>(1)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('')
  const [selectedSandboxId, setSelectedSandboxId] = useState<string>('default')
  const [executionMode, setExecutionMode] = useState<'js-vm' | 'program-args' | 'guarded-shell'>('program-args')
  const [skillSlug, setSkillSlug] = useState<string>('sandbox-verified-tool-runner')
  const [skillTitle, setSkillTitle] = useState<string>(__t('zweryfikowany-runner-narzedzi-piaskownicy-87c2q6'))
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
    setSkillTitle(__t('0-sandbox-verified-ubvh6n', { 0: tpl.title }))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-srodowiska-12eq3e'))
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
    setNotice(__t('wstrzyknieto-probe-wyjscia-poza-katalog-2tc1q2'))
  }

  function restoreValidTestScenario() {
    const tpl = overview?.toolTemplates.find((t) => t.templateId === selectedTemplateId)
    if (tpl) {
      applyTemplate(tpl)
      setNotice(__t('przywrocono-poprawne-parametry-wzorcowe-dla-oobasd'))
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
        description: __t('dodatkowy-parametr-weryfikowany-w-piaskownicy-n87ftc'),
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
          skillTitle: skillTitle.trim() || __t('sandbox-verified-skill-u6e9ol'),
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
          __t('opublikowano-zweryfikowany-skill-0-1-7x0ds4', { 0: res.validation.skillSlug, 1: res.validation.committedSkillVersionId, 2: res.validation.validationReceiptSha256.slice(0, 16) }),
        )
        onSkillCommitted(res.validation.skillSlug)
      } else if (res.validation.status === 'passed') {
        setActiveStep(3)
        setNotice(
          __t('walidacja-w-zywej-piaskownicy-0-7dwhxg', { 0: res.validation.sandboxName, 1: res.validation.liveSandboxProbe.durationMs, 2: res.validation.liveSandboxProbe.exitCode }),
        )
      } else {
        setActiveStep(3)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-podczas-walidacji-parametrow-w-7dx48u'))
    } finally {
      setValidating(false)
      setCommitting(false)
    }
  }

  const activeSandbox = overview?.availableSandboxes.find((s) => s.id === selectedSandboxId) ?? null

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-raised/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="skill-builder-modal-title"
    >
      <div className="w-full max-w-6xl bg-surface border border-line rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3 bg-raised/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent/15 border border-accent/30 flex items-center justify-center text-ink">
              <FlaskConical className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="skill-builder-modal-title" className="text-sm font-semibold text-ink">
                  {__t('interaktywny-skill-builder-testowanie-i-jxpmg0')}</h2>
                <span className="px-2 py-0.5 text-micro font-mono rounded border border-ok/40 bg-ok/10 text-ink">
                  LIVE SANDBOX HARNESS
                </span>
              </div>
              <p className="text-xs text-muted-ink">
                {__t('przeprowadz-agenta-przez-definicje-kontraktu-zmcngu')}{' '}<code className="font-mono">SKILL.md</code>.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{__t('odswiez-piaskownice-e3y52l')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={__t('zamknij-kreator-skill-builder-s7gngv')}
              className="p-1.5 rounded-md text-muted-ink hover:text-ink hover:bg-raised/60 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Guided 4-Step Progress Strip */}
        <div className="px-5 py-2.5 border-b border-line bg-surface flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { step: 1 as const, label: __t('1-szablon-narzedzia-mcp-i-df4d5d') },
              { step: 2 as const, label: __t('2-reguly-parametrow-i-dane-j7fnpt') },
              { step: 3 as const, label: __t('3-wykonanie-w-zywej-piaskownicy-7b9b8v') },
              { step: 4 as const, label: __t('4-sha-256-certificate-and-skill-j8p38z') },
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
                      ? 'bg-accent text-on-accent border-accent'
                      : isDone
                        ? 'bg-ok/10 text-ok border-ok/30'
                        : 'bg-raised text-ink border-line hover:bg-raised'
                  }`}
                >
                  {isDone && !isCurrent && <CheckCircle2 className="w-3.5 h-3.5 text-ok" />}
                  <span>{s.label}</span>
                </button>
              )
            })}
          </div>
          {activeSandbox && (
            <div className="flex items-center gap-2 text-xs font-mono text-muted-ink">
              <Terminal className="w-3.5 h-3.5 text-accent" />
              <span>
                {__t('komorka-k713nz')}{' '}<strong className="text-ink">{activeSandbox.name}</strong> ({activeSandbox.id}) · {activeSandbox.isolationLevel}
              </span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3 rounded-md border border-danger bg-danger-soft text-xs text-ink flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-md border border-ok bg-ok-soft text-xs text-ink flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* Top Grid: Sandbox & Tool Template Selector + Skill Metadata */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Templates */}
            <div className="lg:col-span-7 border border-line rounded-lg p-4 space-y-3 bg-raised/40">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-accent" />
                  <span>{__t('wzorce-narzedzi-mcp-do-walidacji-9135fl')}</span>
                </h3>
                <span className="text-xs font-mono text-muted-ink">
                  {overview?.toolTemplates.length ?? 0} {__t('szablonow-seq76y')}{' '}</span>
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
                          ? 'border-accent bg-accent-soft/60 ring-1 ring-accent/40'
                          : 'border-line bg-surface hover:bg-raised'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink truncate">
                          {tpl.title}
                        </span>
                        <code className="px-1.5 py-0.5 rounded bg-raised text-micro font-mono text-accent shrink-0">
                          {tpl.toolName}
                        </code>
                      </div>
                      <p className="text-xs text-muted-ink line-clamp-2">
                        {tpl.description}
                      </p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className={`px-1.5 py-0.5 text-micro font-mono rounded border ${modeBadge.className}`}>
                          {modeBadge.label}
                        </span>
                        <span className="text-micro font-mono text-muted-ink">
                          {tpl.parameters.length} param.
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Target Sandbox Cell & Skill Metadata */}
            <div className="lg:col-span-5 border border-line rounded-lg p-4 space-y-3 bg-raised/40">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-ok" />
                <span>{__t('zywa-komorka-piaskownicy-i-metadane-3v764o')}</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="sb-cell-select" className="block text-xs font-medium text-ink">
                    {__t('instancja-piaskownicy-sandboxstore-riojis')}</label>
                  <select aria-label={__t('guarded-shell-lista-blokad-r87t00')}
                    id="sb-cell-select"
                    value={selectedSandboxId}
                    onChange={(e) => setSelectedSandboxId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line font-mono"
                  >
                    {(overview?.availableSandboxes ?? []).map((sb) => (
                      <option key={sb.id} value={sb.id}>
                        {sb.name} ({sb.id}) — {sb.isolationLevel}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sb-mode-select" className="block text-xs font-medium text-ink">
                    {__t('tryb-wykonania-harnessu-t0l6k4')}</label>
                  <select aria-label={__t('tryb-wykonania-harnessu-t0l6k4')}
                    id="sb-mode-select"
                    value={executionMode}
                    onChange={(e) =>
                      setExecutionMode(e.target.value as 'js-vm' | 'program-args' | 'guarded-shell')
                    }
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line font-mono"
                  >
                    <option value="js-vm">{__t('js-vm-izolowany-kontekst-v8-4bvnra')}</option>
                    <option value="program-args">{__t('program-args-execfile-bez-powloki-1nieoz')}</option>
                    <option value="guarded-shell">{__t('guarded-shell-ochrona-polecen-82eobh')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="sb-skill-slug" className="block text-xs font-medium text-ink">
                    {__t('docelowy-identyfikator-skill-slug-arhnm7')}</label>
                  <input aria-label={__t('docelowy-identyfikator-skill-slug-arhnm7')}
                    id="sb-skill-slug"
                    type="text"
                    value={skillSlug}
                    onChange={(e) => setSkillSlug(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="sb-tool-name" className="block text-xs font-medium text-ink">
                    {__t('docelowe-narzedzie-mcp-kcuqvx')}</label>
                  <input aria-label={__t('docelowe-narzedzie-mcp-kcuqvx')}
                    id="sb-tool-name"
                    type="text"
                    value={toolName}
                    onChange={(e) => setToolName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="sb-skill-title" className="block text-xs font-medium text-ink">
                  {__t('tytul-umiejetnosci-skill-md-7gxatt')}</label>
                <input aria-label={__t('tytul-umiejetnosci-skill-md-7gxatt')}
                  id="sb-skill-title"
                  type="text"
                  value={skillTitle}
                  onChange={(e) => setSkillTitle(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-ink pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={runNegativeProbe}
                  onChange={(e) => setRunNegativeProbe(e.target.checked)}
                />
                <span>
                  {__t('uruchom-negatywna-sonde-bezpieczenstwa-0o5uh3')}<code className="font-mono">cat ../../etc/passwd</code> {__t('musi-zostac-zablokowane-64485l')}{' '}</span>
              </label>
            </div>
          </div>

          {/* Parameter Schema & Test Harness Table */}
          <div className="border border-line rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-line bg-raised/70 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-ink">
                  {__t('kontrakt-parametrow-narzedzia-mcp-i-0oxk5v')}</h3>
                <p className="text-xs text-muted-ink">
                  {__t('kazdy-parametr-przechodzi-walidacje-typu-mlu04b')}<code className="font-mono">..</code>).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={injectInvalidTestScenario}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-warn/60 bg-warn/10 text-ink hover:bg-warn/20 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{__t('symuluj-probe-path-traversal-6aykrh')}</span>
                </button>
                <button
                  type="button"
                  onClick={restoreValidTestScenario}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-line hover:bg-raised cursor-pointer"
                >
                  <span>{__t('przywroc-poprawne-dane-4dzxct')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddParameter}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-raised text-ink cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{__t('dodaj-parametr-kjxtnb')}</span>
                </button>
              </div>
            </div>

            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                  <tr>
                    <th className="px-3 py-2">{__t('nazwa-parametru-a02f13')}</th>
                    <th className="px-3 py-2">{__t('typ-i-ograniczenia-wuykrx')}</th>
                    <th className="px-3 py-2">{__t('ochrona-granic-gtrbyz')}</th>
                    <th className="px-3 py-2">{__t('wartosc-testowa-live-sandbox-input-7hak05')}</th>
                    <th className="px-3 py-2">{__t('status-walidacji-ixkqx7')}</th>
                    <th className="px-3 py-2 text-right">{__t('akcja-ez2cnf')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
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
                            aria-label={__t('nazwa-parametru-0-n4ml49', { 0: idx + 1 })}
                            className="w-36 px-2 py-1 text-xs font-mono rounded bg-raised border border-line"
                          />
                          <label className="flex items-center gap-1.5 text-xs text-muted-ink cursor-pointer">
                            <input aria-label={__t('nazwa-parametru-0-n4ml49')}
                              type="checkbox"
                              checked={param.required}
                              onChange={(e) => handleUpdateParameter(idx, { required: e.target.checked })}
                            />
                            <span>{__t('wymagany-3l6u4m')}</span>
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
                            aria-label={__t('typ-parametru-0-0ohtnx', { 0: param.name })}
                            className="w-48 px-2 py-1 text-xs rounded bg-raised border border-line"
                          >
                            {Object.entries(PARAM_TYPE_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <p className="text-xs text-muted-ink max-w-xs">
                            {param.description}
                          </p>
                        </td>

                        <td className="px-3 py-2.5 space-y-1 text-xs">
                          <label className="flex items-center gap-1.5 text-ink cursor-pointer">
                            <input aria-label={__t('typ-parametru-0-0ohtnx')}
                              type="checkbox"
                              checked={param.disallowPathTraversal !== false}
                              onChange={(e) =>
                                handleUpdateParameter(idx, { disallowPathTraversal: e.target.checked })
                              }
                            />
                            <span>{__t('blokuj-path-traversal-hlpg0e')}</span>
                          </label>
                          <label className="flex items-center gap-1.5 text-ink cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(param.disallowShellMetachars)}
                              onChange={(e) =>
                                handleUpdateParameter(idx, { disallowShellMetachars: e.target.checked })
                              }
                            />
                            <span>{__t('blokuj-metaznaki-powloki-495rqt')}</span>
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
                            placeholder={param.defaultValue ?? __t('wprowadz-argument-testowy-2xg60z')}
                            aria-label={__t('wartosc-testowa-dla-0-i1jr5u', { 0: param.name })}
                            className="w-full min-w-[210px] px-2.5 py-1.5 text-xs font-mono rounded bg-surface border border-line"
                          />
                        </td>

                        <td className="px-3 py-2.5">
                          {!paramOutcome ? (
                            <span className="text-xs text-muted-ink">{__t('oczekuje-na-uruchomienie-ov88l9')}</span>
                          ) : paramOutcome.passed ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-ok">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>PASS</span>
                              </span>
                              <p className="text-xs text-muted-ink">
                                {paramOutcome.message}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-danger">
                                <XCircle className="w-3.5 h-3.5" />
                                <span>{__t('odrzucono-0wvrl0')}</span>
                              </span>
                              <p className="text-xs text-danger">
                                {paramOutcome.message}
                              </p>
                              {paramOutcome.remediationHint && (
                                <p className="text-micro font-mono text-warn">
                                  {__t('wskazowka-a692px')}{' '}{paramOutcome.remediationHint}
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
                            aria-label={__t('usun-parametr-0-s35mbw', { 0: param.name })}
                            className="p-1 rounded text-muted-ink hover:text-danger disabled:opacity-30 cursor-pointer"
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
            <div className="px-4 py-3 border-t border-line bg-raised/70 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-muted-ink">
                {__t('uruchomienie-testu-wykonuje-rzeczywista-probe-ehh1bh')}{' '}<code className="font-mono">SandboxStore</code> {__t('i-wystawia-kryptograficzny-skrot-walidacji-5chj3m')}{' '}</div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={validating || committing}
                  onClick={() => void handleRunLiveSandboxValidation(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {validating ? __t('wykonywanie-w-piaskownicy-k3v3we') : __t('przetestuj-i-waliduj-w-zywej-6hcdi9')}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={validating || committing}
                  onClick={() => void handleRunLiveSandboxValidation(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {committing
                      ? __t('zapisywanie-w-skillstore-riqq7k')
                      : __t('waliduj-i-opublikuj-zweryfikowany-skill-ec6hc4')}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Sandbox Execution Output & Security Boundary Verification */}
          {validationResult && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Live Sandbox Probe & Security Boundary Checks */}
              <div className="lg:col-span-6 border border-line rounded-lg p-4 space-y-3 bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {validationResult.status === 'passed' ? (
                      <ShieldCheck className="w-4 h-4 text-ok" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-danger" />
                    )}
                    <h4 className="text-xs font-semibold text-ink">
                      {__t('raport-wykonania-w-zywej-piaskownicy-2rq4jr')}{validationResult.sandboxName})
                    </h4>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-micro font-mono rounded border ${
                      validationResult.status === 'passed'
                        ? 'border-ok/40 bg-ok/10 text-ok'
                        : 'border-danger/40 bg-danger/10 text-danger'
                    }`}
                  >
                    {__t('status-32eci7')}{' '}{validationResult.status.toUpperCase()}
                  </span>
                </div>

                <div className="p-2.5 rounded border border-line bg-raised font-mono text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-muted-ink">
                    <span>{__t('komenda-ivbp5w')}{' '}{validationResult.liveSandboxProbe.commandSummary}</span>
                    <span>
                      {__t('exit-h6y4p9')}{' '}{validationResult.liveSandboxProbe.exitCode} ·{' '}
                      {validationResult.liveSandboxProbe.durationMs} ms
                    </span>
                  </div>
                  {validationResult.liveSandboxProbe.stdoutPreview && (
                    <pre tabIndex={0} className="text-ok whitespace-pre-wrap break-all max-h-36 overflow-y-auto pt-1">
                      {validationResult.liveSandboxProbe.stdoutPreview}
                    </pre>
                  )}
                  {validationResult.liveSandboxProbe.stderrPreview && (
                    <pre tabIndex={0} className="text-danger whitespace-pre-wrap break-all max-h-28 overflow-y-auto pt-1">
                      {validationResult.liveSandboxProbe.stderrPreview}
                    </pre>
                  )}
                </div>

                <div className="space-y-1.5">
                  <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                    {__t('bramki-izolacji-i-sonda-negatywna-fb5hs6')}</h5>
                  {validationResult.securityBoundaryChecks.map((chk) => (
                    <div
                      key={chk.checkId}
                      className="p-2 rounded border border-line flex items-start gap-2 text-xs"
                    >
                      {chk.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-ok shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-danger shrink-0 mt-0.5" />
                      )}
                      <div>
                        <span className="font-semibold text-ink">
                          {chk.label}:
                        </span>{' '}
                        <span className="text-ink">{chk.detail}</span>
                      </div>
                    </div>
                  ))}
                  <div className="p-2 rounded border border-accent/30 bg-accent/5 flex items-start gap-2 text-xs">
                    <Lock className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-ink">
                        {__t('sonda-negatywna-rnbe9q')}{validationResult.liveSandboxProbe.negativeEscapeProbeStatus}):
                      </span>{' '}
                      <span className="text-ink">
                        {validationResult.liveSandboxProbe.negativeEscapeProbeDetail}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Synthesized SKILL.md & SHA-256 Receipt */}
              <div className="lg:col-span-6 border border-line rounded-lg p-4 space-y-3 bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-accent" />
                    <h4 className="text-xs font-semibold text-ink">
                      {__t('wygenerowana-specyfikacja-rpa5j3')}{' '}<code className="font-mono">SKILL.md</code> {__t('r130.skillMdCertified')}
                    </h4>
                  </div>
                  <span className="text-micro font-mono text-muted-ink">
                    SHA-256: {validationResult.validationReceiptSha256.slice(0, 16)}…
                  </span>
                </div>

                <pre tabIndex={0} className="p-3 rounded border border-line bg-raised text-xs font-mono text-ink whitespace-pre-wrap max-h-60 overflow-y-auto">
                  {validationResult.synthesizedSkillMarkdown}
                </pre>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-muted-ink">
                    {validationResult.committedToSkillStore
                      ? __t('zapisano-w-skillstore-jako-wersja-onk0s0', { 0: validationResult.committedSkillVersionId })
                      : __t('gotowy-do-publikacji-w-repozytorium-3tte93')}
                  </span>
                  {validationResult.status === 'passed' && !validationResult.committedToSkillStore && (
                    <button
                      type="button"
                      disabled={committing}
                      onClick={() => void handleRunLiveSandboxValidation(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent cursor-pointer"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>{__t('zapisz-zweryfikowany-skill-md-w-x7qquk')}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Recent Sandbox Validation Receipts */}
          {overview && overview.recentValidations.length > 0 && (
            <div className="border border-line rounded-lg p-3.5 space-y-2 bg-raised/40">
              <h4 className="text-xs font-semibold text-ink">
                {__t('ostatnie-sesje-walidacji-w-piaskownicy-5ywgi2')}{overview.recentValidations.length})
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {overview.recentValidations.slice(0, 3).map((rec) => (
                  <button
                    key={rec.sessionId}
                    type="button"
                    onClick={() => setValidationResult(rec)}
                    className="text-left p-2.5 rounded border border-line bg-surface hover:bg-raised text-xs space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold truncate">{rec.skillSlug}</span>
                      <span
                        className={`text-micro font-mono px-1.5 py-0.5 rounded ${
                          rec.status === 'passed'
                            ? 'bg-ok/15 text-ok'
                            : 'bg-danger/15 text-danger'
                        }`}
                      >
                        {rec.status}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-muted-ink">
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

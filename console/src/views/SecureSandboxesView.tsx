import { __t } from '../lib/i18n'
import { useViewSearchField } from '../lib/view-state'
import {
  AlertTriangle,
  Box,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileText,
  FolderLock,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  SandboxDetailResponse,
  SandboxExecutionMode,
  SandboxExecutionRecord,
  SandboxFileEntryRecord,
  SandboxInstanceRecord,
  SandboxesListResponse,
  SandboxNetworkPolicy,
  SandboxSecurityProfile,
} from '../types'

interface Props {
  refreshSignal: number
}

const PRESET_PROGRAM_SCENARIOS: Array<{
  label: string
  program: string
  args: string[]
  description: string
}> = [
  {
    label: __t('inspekcja-wyczyszczonego-env-qrertc'),
    program: 'env',
    args: [],
    description: __t('weryfikuje-ze-zmienne-srodowiskowe-hosta-8a73jg'),
  },
  {
    label: __t('skrypt-node-js-argv-bez-1snq1c'),
    program: 'node',
    args: ['-e', 'console.log(JSON.stringify({ pid: process.pid, cwd: process.cwd(), home: process.env.HOME, tier: process.env.SANDBOX_TIER }, null, 2))'],
    description: __t('uruchamia-proces-node-js-z-4w0pec'),
  },
  {
    label: __t('suma-sha-256-plikow-klatki-q6ud9l'),
    program: 'sha256sum',
    args: ['README-SANDBOX.txt'],
    description: __t('oblicza-kryptograficzny-skrot-sha-256-a7swf7'),
  },
  {
    label: __t('test-blokady-path-traversal-7cnmhp'),
    program: 'cat',
    args: ['../secrets.json'],
    description: __t('symuluje-probe-wyjscia-poza-katalog-nfbkug'),
  },
]

export function SecureSandboxesView({ refreshSignal }: Props) {
  const [sandboxes, setSandboxes] = useState<SandboxInstanceRecord[]>([])
  const [selectedSandboxId, setSelectedSandboxId] = useState<string>('sbx-default-strict')
  const [files, setFiles] = useState<SandboxFileEntryRecord[]>([])
  const [executions, setExecutions] = useState<SandboxExecutionRecord[]>([])
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // New sandbox form
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newProfile, setNewProfile] = useState<SandboxSecurityProfile>('strict')
  const [newNetworkPolicy, setNewNetworkPolicy] = useState<SandboxNetworkPolicy>('isolated')
  const [newMaxMemoryMb, setNewMaxMemoryMb] = useState(256)
  const [newMaxTimeoutMs, setNewMaxTimeoutMs] = useState(15000)
  const [newScrubEnv, setNewScrubEnv] = useState(true)
  const [creating, setCreating] = useState(false)

  // Execution runner state
  const [execMode, setExecMode] = useState<SandboxExecutionMode>('program-args')
  const [programInput, setProgramInput] = useState('node')
  const [argsInputText, setArgsInputText] = useState(
    __t('e-console-log-izolowany-proces-4n961e'),
  )
  const [vmCodeInput, setVmCodeInput] = useState(
    '// Zero-I/O V8 Context (brak process, require, fs, sieci)\nconst items = Array.isArray(input.values) ? input.values : [12, 28, 44, 19];\nconst sum = items.reduce((a, b) => a + b, 0);\nconsole.log("Processed elements:", items.length);\n({ count: items.length, sum, avg: sum / items.length, verifiedAt: new Date().toISOString() });',
  )
  const [vmContextJson, setVmContextJson] = useState('{\n  "values": [15, 30, 45, 90]\n}')
  const [shellCommandInput, setShellCommandInput] = useState('ls -la && cat README-SANDBOX.txt')
  const [timeoutInputMs, setTimeoutInputMs] = useState(10000)
  const [running, setRunning] = useState(false)

  // File inspector & writer state
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null)
  const [selectedFileContent, setSelectedFileContent] = useState<{
    path: string
    content: string
    size: number
    sha256: string
    truncated: boolean
  } | null>(null)
  const [fileLoading, setFileLoading] = useState(false)
  const [showWriteFileForm, setShowWriteFileForm] = useState(false)
  const [writeFilePath, setWriteFilePath] = useState('payload.json')
  const [writeFileBody, setWriteFileBody] = useState('{\n  "target": "audit-check",\n  "isolated": true\n}')
  const [writingFile, setWritingFile] = useState(false)

  // Execution filter & copy state
  const [execSearch, setExecSearch] = useViewSearchField()
  const [execStatusFilter, setExecStatusFilter] = useState<string>('all')
  const [copiedField, setCopiedField] = useState<string | null>(null)

  const loadSandboxesList = useCallback(async () => {
    try {
      const res = await apiRequest<SandboxesListResponse>('/api/sandboxes')
      setSandboxes(res.sandboxes)
      if (res.sandboxes.length > 0 && !res.sandboxes.some((s) => s.id === selectedSandboxId)) {
        setSelectedSandboxId(res.sandboxes[0]!.id)
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-listy-2zuky4'))
    } finally {
      setLoading(false)
    }
  }, [selectedSandboxId])

  const loadSandboxDetail = useCallback(async (sandboxId: string) => {
    if (!sandboxId) return
    try {
      const res = await apiRequest<SandboxDetailResponse>(`/api/sandboxes/${encodeURIComponent(sandboxId)}`)
      setFiles(res.files)
      setExecutions(res.executions)
      setSelectedExecutionId((prev) => {
        if (prev && res.executions.some((e) => e.id === prev)) return prev
        return res.executions[0]?.id ?? null
      })
      setSandboxes((prev) => prev.map((s) => (s.id === res.sandbox.id ? res.sandbox : s)))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-szczegolow-jrr0v3'))
    }
  }, [])

  useEffect(() => {
    void loadSandboxesList()
  }, [loadSandboxesList, refreshSignal])

  useEffect(() => {
    if (selectedSandboxId) {
      void loadSandboxDetail(selectedSandboxId)
    }
  }, [selectedSandboxId, loadSandboxDetail, refreshSignal])

  const activeSandbox = useMemo(
    () => sandboxes.find((s) => s.id === selectedSandboxId) ?? sandboxes[0] ?? null,
    [sandboxes, selectedSandboxId],
  )

  const filteredExecutions = useMemo(() => {
    const q = execSearch.trim().toLowerCase()
    return executions.filter((e) => {
      if (execStatusFilter !== 'all' && e.status !== execStatusFilter) return false
      if (!q) return true
      const argsText = Array.isArray(e.args) ? e.args.join(' ') : ''
      return (
        e.commandDisplay.toLowerCase().includes(q) ||
        e.program.toLowerCase().includes(q) ||
        argsText.toLowerCase().includes(q) ||
        (e.blockedReason ?? '').toLowerCase().includes(q) ||
        e.stdout.toLowerCase().includes(q) ||
        e.stderr.toLowerCase().includes(q)
      )
    })
  }, [executions, execSearch, execStatusFilter])

  const activeExecution = useMemo(
    () => filteredExecutions.find((e) => e.id === selectedExecutionId) ?? filteredExecutions[0] ?? null,
    [filteredExecutions, selectedExecutionId],
  )

  async function handleCreateSandbox(e: FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return
    setCreating(true)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ sandbox: SandboxInstanceRecord }>('/api/sandboxes', {
        method: 'POST',
        body: {
          name: newName.trim(),
          description: newDesc.trim() || undefined,
          profile: newProfile,
          networkPolicy: newNetworkPolicy,
          maxMemoryMb: newMaxMemoryMb,
          maxTimeoutMs: newMaxTimeoutMs,
          scrubHostEnv: newScrubEnv,
        },
      })
      setSandboxes((prev) => [res.sandbox, ...prev])
      setSelectedSandboxId(res.sandbox.id)
      setNewName('')
      setNewDesc('')
      setShowCreateForm(false)
      setNotice(__t('utworzono-izolowana-klatke-0-1-8b73hc', { 0: res.sandbox.name, 1: res.sandbox.id }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-tworzenia-sandboxa-hw18z3'))
    } finally {
      setCreating(false)
    }
  }

  async function handleRunInSandbox(e: FormEvent) {
    e.preventDefault()
    if (!activeSandbox) return
    setRunning(true)
    setError(null)
    setNotice(null)

    try {
      let body: Record<string, unknown> = {
        mode: execMode,
        timeoutMs: timeoutInputMs,
      }

      if (execMode === 'program-args') {
        const parsedArgs = argsInputText
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0)
        body = {
          ...body,
          program: programInput.trim(),
          args: parsedArgs,
        }
      } else if (execMode === 'js-vm') {
        let parsedContext: Record<string, unknown> = {}
        if (vmContextJson.trim()) {
          try {
            const raw = JSON.parse(vmContextJson)
            if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
              parsedContext = raw as Record<string, unknown>
            } else {
              throw new Error(__t('kontekst-json-musi-byc-obiektem-mstb4o'))
            }
          } catch (parseErr) {
            setError(parseErr instanceof Error ? __t('blad-skladni-json-kontekstu-0-x33jys', { 0: parseErr.message }) : __t('niepoprawny-json-g8ceyh'))
            setRunning(false)
            return
          }
        }
        body = {
          ...body,
          code: vmCodeInput,
          contextData: parsedContext,
        }
      } else {
        body = {
          ...body,
          command: shellCommandInput,
        }
      }

      const res = await apiRequest<{
        execution: SandboxExecutionRecord
        files: SandboxFileEntryRecord[]
      }>(`/api/sandboxes/${encodeURIComponent(activeSandbox.id)}/run`, {
        method: 'POST',
        body,
      })

      setFiles(res.files)
      setExecutions((prev) => [res.execution, ...prev])
      setSelectedExecutionId(res.execution.id)
      await loadSandboxesList()

      if (res.execution.status === 'blocked') {
        setNotice(__t('wykonanie-zablokowane-przez-polityke-sandboxa-xw4o8l', { 0: res.execution.blockedReason }))
      } else {
        setNotice(__t('zakonczono-wykonanie-0-status-1-5ju6c8', { 0: res.execution.id, 1: res.execution.status, 2: res.execution.durationMs }))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wykonania-w-sandboxie-hkncuh'))
    } finally {
      setRunning(false)
    }
  }

  async function handleInspectFile(relPath: string) {
    if (!activeSandbox) return
    setSelectedFilePath(relPath)
    setFileLoading(true)
    setError(null)
    try {
      const res = await apiRequest<{
        file: { path: string; content: string; size: number; sha256: string; truncated: boolean }
      }>(`/api/sandboxes/${encodeURIComponent(activeSandbox.id)}/files/read?path=${encodeURIComponent(relPath)}`)
      setSelectedFileContent(res.file)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-odczytac-pliku-pdclw3'))
    } finally {
      setFileLoading(false)
    }
  }

  async function handleWriteFile(e: FormEvent) {
    e.preventDefault()
    if (!activeSandbox || !writeFilePath.trim()) return
    setWritingFile(true)
    setError(null)
    try {
      const res = await apiRequest<{
        file: SandboxFileEntryRecord
        files: SandboxFileEntryRecord[]
      }>(`/api/sandboxes/${encodeURIComponent(activeSandbox.id)}/files`, {
        method: 'POST',
        body: {
          path: writeFilePath.trim(),
          content: writeFileBody,
        },
      })
      setFiles(res.files)
      setShowWriteFileForm(false)
      setNotice(__t('zapisano-plik-0-sha-256-nhgbkq', { 0: res.file.path, 1: res.file.sha256.slice(0, 12) }))
      await handleInspectFile(res.file.path)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-pliku-ztngbq'))
    } finally {
      setWritingFile(false)
    }
  }

  async function handleResetSandbox() {
    if (!activeSandbox) return
    setError(null)
    try {
      const res = await apiRequest<{
        sandbox: SandboxInstanceRecord
        files: SandboxFileEntryRecord[]
      }>(`/api/sandboxes/${encodeURIComponent(activeSandbox.id)}/reset`, {
        method: 'POST',
      })
      setFiles(res.files)
      setSelectedFilePath(null)
      setSelectedFileContent(null)
      setNotice(__t('wyczyszczono-zawartosc-systemu-plikow-klatki-ombu6j', { 0: res.sandbox.name }))
      await loadSandboxesList()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-resetowania-klatki-lowdco'))
    }
  }

  async function handleDestroySandbox(sandboxId: string) {
    if (sandboxId === 'sbx-default-strict') return
    setError(null)
    try {
      await apiRequest(`/api/sandboxes/${encodeURIComponent(sandboxId)}`, {
        method: 'DELETE',
      })
      setNotice(__t('usunieto-klatke-sandboxa-0-ikogtj', { 0: sandboxId }))
      setSelectedSandboxId('sbx-default-strict')
      await loadSandboxesList()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-usuwania-klatki-fq3w6p'))
    }
  }

  function copyText(key: string, value: string) {
    navigator.clipboard.writeText(value).catch(() => undefined)
    setCopiedField(key)
    setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1800)
  }

  const allowedBinariesText =
    activeSandbox && Array.isArray(activeSandbox.allowedBinaries)
      ? activeSandbox.allowedBinaries.join(', ')
      : ''

  return (
    <div className="space-y-6">
      {/* Header & Security Boundary Summary */}
      <div className="bg-surface border border-line rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FolderLock className="w-5 h-5 text-accent" />
              <h2 className="text-base font-semibold">{__t('bezpieczne-sandboxy-wykonawcze-isolated-executio-mvnz6p')}</h2>
            </div>
            <p className="text-xs text-ink max-w-3xl">
              {__t('izolowane-klatki-wykonawcze-z-separacja-ycas34')}<code className="font-mono">shell: false</code>),
              silnikiem <code className="font-mono">node:vm</code> {__t('zero-i-o-automatycznym-czyszczeniem-qxbdv6')}<code className="font-mono">..</code>).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{__t('nowa-klatka-sandbox-nwva2b')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void loadSandboxesList()
                if (activeSandbox) void loadSandboxDetail(activeSandbox.id)
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-line hover:bg-raised cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{__t('odswiez-rx68qi')}</span>
            </button>
          </div>
        </div>

        {/* Create Sandbox Modal/Panel */}
        {showCreateForm && (
          <form
            onSubmit={(e) => void handleCreateSandbox(e)}
            className="mt-4 pt-4 border-t border-line grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div>
              <label className="block text-xs font-medium mb-1">{__t('nazwa-klatki-5i9zyg')}</label>
              <input aria-label={__t('nazwa-klatki-5i9zyg')}
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={__t('np-analiza-artefaktow-http-czcjjn')}
                className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{__t('profil-bezpieczenstwa-ysob8f')}</label>
              <select aria-label={__t('profil-bezpieczenstwa-ysob8f')}
                value={newProfile}
                onChange={(e) => setNewProfile(e.target.value as SandboxSecurityProfile)}
                className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
              >
                <option value="strict">{__t('strict-allowlista-binarek-blokada-sciezek-xtp20z')}</option>
                <option value="standard">{__t('standard-ochrona-guard-chroot-cwd-7ls5qo')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{__t('polityka-sieciowa-u7w610')}</label>
              <select aria-label={__t('polityka-sieciowa-u7w610')}
                value={newNetworkPolicy}
                onChange={(e) => setNewNetworkPolicy(e.target.value as SandboxNetworkPolicy)}
                className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
              >
                <option value="isolated">{__t('isolated-blokada-curl-wget-nc-4l6ryc')}</option>
                <option value="loopback-only">{__t('loopback-only-dozwolone-narzedzia-lokalne-inppf1')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{__t('limit-pamieci-v8-node-mb-3ysvwv')}</label>
              <input aria-label={__t('limit-pamieci-v8-node-mb-3ysvwv')}
                type="number"
                min={32}
                max={2048}
                value={newMaxMemoryMb}
                onChange={(e) => setNewMaxMemoryMb(Number(e.target.value) || 256)}
                className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{__t('maksymalny-timeout-ms-190z53')}</label>
              <input aria-label={__t('maksymalny-timeout-ms-190z53')}
                type="number"
                min={500}
                max={120000}
                step={500}
                value={newMaxTimeoutMs}
                onChange={(e) => setNewMaxTimeoutMs(Number(e.target.value) || 15000)}
                className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{__t('opis-przeznaczenia-rz3bd8')}</label>
              <input aria-label={__t('opis-przeznaczenia-rz3bd8')}
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder={__t('opcjonalny-opis-zakresu-testow-hipazg')}
                className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
              />
            </div>

            <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={newScrubEnv}
                  onChange={(e) => setNewScrubEnv(e.target.checked)}
                />
                <span>{__t('wyczysc-wszystkie-zmienne-srodowiskowe-hosta-7yypx5')}</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="px-3 py-1.5 text-xs rounded border border-line cursor-pointer"
                >
                  {__t('anuluj-kr93jw')}</button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-1.5 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  {creating ? __t('tworzenie-7m7gqy') : __t('utworz-klatke-jdkm6c')}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-danger/10 border border-danger/30 text-xs text-ink flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer">
            {__t('zamknij-0pdbt5')}</button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-ok/10 border border-ok/30 text-xs text-ink flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
            OK
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Sandbox Instances List */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-surface border border-line rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                {__t('klatki-wykonawcze-esppc9')}{sandboxes.length})
              </h3>
            </div>

            {loading ? (
              <p className="text-xs text-muted-ink py-4">{__t('ladowanie-klatek-sandbox-e0itf3')}</p>
            ) : sandboxes.length === 0 ? (
              <p className="text-xs text-muted-ink py-4">{__t('brak-skonfigurowanych-klatek-h5oack')}</p>
            ) : (
              <div className="space-y-2">
                {sandboxes.map((sbx) => {
                  const active = activeSandbox?.id === sbx.id
                  return (
                    <button
                      key={sbx.id}
                      type="button"
                      onClick={() => setSelectedSandboxId(sbx.id)}
                      className={`w-full text-left p-3 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'border-accent bg-accent/5'
                          : 'border-line hover:bg-raised'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate" title={sbx.name}>{sbx.name}</span>
                        <span
                          className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                            sbx.profile === 'strict'
                              ? 'bg-ok/10 text-ok'
                              : 'bg-warn/10 text-warn'
                          }`}
                        >
                          {sbx.profile}
                        </span>
                      </div>
                      <p className="text-xs text-muted-ink mt-1 line-clamp-2">
                        {sbx.description}
                      </p>
                      <div className="mt-2 pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-ink">
                        <span>{__t('siec-nmqndt')}{' '}{sbx.networkPolicy}</span>
                        <span>
                          {__t('wykonan-2nngcs')}{' '}{sbx.executionCount}
                          {sbx.blockedCount > 0 ? __t('blok-0-yr1y3i', { 0: sbx.blockedCount }) : ''}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Active Sandbox Security Contract Card */}
          {activeSandbox && (
            <div className="bg-surface border border-line rounded-lg p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-ok" />
                  {__t('kontrakt-izolacji-klatki-31tx9m')}{' '}</span>
                <span className="font-mono text-xs text-muted-ink">{activeSandbox.id}</span>
              </div>

              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-ink">{__t('czyszczenie-env-hosta-e4mzia')}</dt>
                  <dd className="font-mono font-medium text-ok">
                    {activeSandbox.scrubHostEnv ? __t('tak-strict-scrub-bvgq0k') : __t('tylko-redakcja-sekretow-miyr5d')}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-ink">{__t('limit-pamieci-czasu-fmgvdh')}</dt>
                  <dd className="font-mono">
                    {activeSandbox.maxMemoryMb} MB / {activeSandbox.maxTimeoutMs} ms
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-ink mb-0.5">{__t('dozwolone-binarki-x19hlm')}{activeSandbox.allowedBinaries.length}):</dt>
                  <dd className="font-mono text-xs text-ink bg-raised p-2 rounded break-words">
                    {allowedBinariesText || __t('brak-o0e5qt')}
                  </dd>
                </div>
              </dl>

              <div className="pt-2 border-t border-line flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleResetSandbox()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-line hover:bg-raised text-xs cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{__t('wyczysc-pliki-klatki-cm1s2s')}</span>
                </button>

                {activeSandbox.id !== 'sbx-default-strict' && (
                  <button
                    type="button"
                    onClick={() => void handleDestroySandbox(activeSandbox.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-danger/40 text-ink hover:bg-danger/10 text-xs cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{__t('usun-klatke-irn7ja')}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Workbench: Runner, Quarantine Files, Audit Ledger */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Isolated Runner */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-accent" />
                  <span>{__t('uruchomienie-w-klatce-tv4hgh')}{' '}{activeSandbox?.name ?? '—'}</span>
                </h3>
                <p className="text-xs text-muted-ink">
                  {__t('wybierz-tryb-wykonania-separacja-programu-vzkglt')}</p>
              </div>

              <div className="inline-flex rounded-md border border-line overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setExecMode('program-args')}
                  className={`px-3 py-1.5 font-medium cursor-pointer ${
                    execMode === 'program-args'
                      ? 'bg-accent text-on-accent'
                      : 'bg-surface text-ink'
                  }`}
                >
                  {__t('program-argumenty-argv-mh63g9')}</button>
                <button
                  type="button"
                  onClick={() => setExecMode('js-vm')}
                  className={`px-3 py-1.5 font-medium border-l border-line cursor-pointer ${
                    execMode === 'js-vm'
                      ? 'bg-accent text-on-accent'
                      : 'bg-surface text-ink'
                  }`}
                >
                  {__t('silnik-js-node-vm-vbl89s')}</button>
                <button
                  type="button"
                  onClick={() => setExecMode('guarded-shell')}
                  className={`px-3 py-1.5 font-medium border-l border-line cursor-pointer ${
                    execMode === 'guarded-shell'
                      ? 'bg-accent text-on-accent'
                      : 'bg-surface text-ink'
                  }`}
                >
                  Guarded Shell
                </button>
              </div>
            </div>

            {execMode === 'program-args' && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-xs text-muted-ink mr-1">{__t('scenariusze-testowe-0eydm0')}</span>
                {PRESET_PROGRAM_SCENARIOS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setProgramInput(preset.program)
                      setArgsInputText(preset.args.join('\n'))
                    }}
                    title={preset.description}
                    className="px-2.5 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={(e) => void handleRunInSandbox(e)} className="space-y-3">
              {execMode === 'program-args' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium mb-1">
                      {__t('program-binarka-bez-sciezki-r7g6yh')}</label>
                    <input aria-label={__t('program-binarka-bez-sciezki-r7g6yh')}
                      type="text"
                      required
                      value={programInput}
                      onChange={(e) => setProgramInput(e.target.value)}
                      placeholder="node, python3, sha256sum, env…"
                      className="w-full px-3 py-2 text-xs font-mono rounded border border-line bg-surface"
                    />
                  </div>
                  <div className="md:col-span-8">
                    <label className="block text-xs font-medium mb-1">
                      {__t('tablica-argumentow-bvl9e4')}{' '}<code className="font-mono">argv[]</code> {__t('1-argument-w-kazdym-wierszu-sibsg9')}{' '}</label>
                    <textarea aria-label={__t('tablica-argumentow-bvl9e4')}
                      rows={3}
                      value={argsInputText}
                      onChange={(e) => setArgsInputText(e.target.value)}
                      placeholder="-e&#10;console.log(process.cwd())"
                      className="w-full px-3 py-2 text-xs font-mono rounded border border-line bg-surface"
                    />
                  </div>
                </div>
              )}

              {execMode === 'js-vm' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-8">
                    <label className="block text-xs font-medium mb-1">
                      {__t('kod-javascript-izolowany-kontekst-cr928v')}{' '}<code className="font-mono">vm.createContext</code> {__t('bez-i-o-i-sieci-6doc02')}{' '}</label>
                    <textarea aria-label={__t('kod-javascript-izolowany-kontekst-cr928v')}
                      rows={6}
                      required
                      value={vmCodeInput}
                      onChange={(e) => setVmCodeInput(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono rounded border border-line bg-surface"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium mb-1">
                      {__t('dane-wejsciowe-302fwv')}{' '}<code className="font-mono">input</code> (JSON)
                    </label>
                    <textarea
                      rows={6}
                      value={vmContextJson}
                      onChange={(e) => setVmContextJson(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono rounded border border-line bg-surface"
                    />
                  </div>
                </div>
              )}

              {execMode === 'guarded-shell' && (
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {__t('polecenie-powloki-weryfikowane-przez-guard-qnsx4v')}{' '}<code className="font-mono">..</code> {__t('oraz-narzedzi-sieciowych-w-trybie-k57omb')}{' '}</label>
                  <textarea aria-label={__t('polecenie-powloki-weryfikowane-przez-guard-qnsx4v')}
                    rows={3}
                    required
                    value={shellCommandInput}
                    onChange={(e) => setShellCommandInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded border border-line bg-surface"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2 text-xs">
                  <label className="text-muted-ink">{__t('limit-czasu-ms-fx6ljz')}</label>
                  <input aria-label={__t('limit-czasu-ms-fx6ljz')}
                    type="number"
                    min={100}
                    max={120000}
                    step={500}
                    value={timeoutInputMs}
                    onChange={(e) => setTimeoutInputMs(Number(e.target.value) || 10000)}
                    className="w-28 px-2.5 py-1 text-xs font-mono rounded border border-line bg-surface"
                  />
                </div>

                <button
                  type="submit"
                  disabled={running || !activeSandbox}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{running ? __t('wykonywanie-w-klatce-ui9ijn') : __t('uruchom-w-izolowanym-sandboxie-sw392j')}</span>
                </button>
              </div>
            </form>
          </div>

          {/* 2. Quarantine Files Inspector */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Box className="w-4 h-4 text-accent" />
                  <span>{__t('system-plikow-klatki-2imbo4')}{files.length})</span>
                </h3>
                <p className="text-xs text-muted-ink">
                  {__t('kazdy-plik-posiada-weryfikowany-skrot-uk2wgh')}</p>
              </div>

              <button
                type="button"
                onClick={() => setShowWriteFileForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-line hover:bg-raised text-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{__t('zapisz-plik-w-klatce-uw8zff')}</span>
              </button>
            </div>

            {showWriteFileForm && (
              <form
                onSubmit={(e) => void handleWriteFile(e)}
                className="p-3.5 rounded-md border border-line bg-raised space-y-3"
              >
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('sciezka-wzgledna-w-klatce-pzd2cn')}</label>
                  <input aria-label={__t('sciezka-wzgledna-w-klatce-pzd2cn')}
                    type="text"
                    required
                    value={writeFilePath}
                    onChange={(e) => setWriteFilePath(e.target.value)}
                    placeholder={__t('r130.example', { example: 'input/sample.json' })}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{__t('zawartosc-pliku-4i1rhy')}</label>
                  <textarea aria-label={__t('zawartosc-pliku-4i1rhy')}
                    rows={4}
                    value={writeFileBody}
                    onChange={(e) => setWriteFileBody(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowWriteFileForm(false)}
                    className="px-3 py-1 text-xs rounded border border-line cursor-pointer"
                  >
                    {__t('anuluj-kr93jw')}</button>
                  <button
                    type="submit"
                    disabled={writingFile}
                    className="px-3.5 py-1 text-xs font-medium rounded bg-accent text-on-accent cursor-pointer"
                  >
                    {writingFile ? __t('zapisywanie-ara9b5') : __t('zapisz-plik-06ocvy')}
                  </button>
                </div>
              </form>
            )}

            {files.length === 0 ? (
              <p className="text-xs text-muted-ink py-2">{__t('klatka-nie-zawiera-zadnych-plikow-wjobzl')}</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-5 space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {files.map((file) => {
                    const selected = selectedFilePath === file.path
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => void handleInspectFile(file.path)}
                        className={`w-full text-left px-3 py-2 rounded border text-xs flex items-center justify-between gap-2 cursor-pointer ${
                          selected
                            ? 'border-accent bg-accent/10'
                            : 'border-line hover:bg-raised'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 shrink-0 text-muted-ink" />
                          <span className="font-mono truncate" title={file.path}>{file.path}</span>
                        </span>
                        <span className="font-mono text-xs text-muted-ink shrink-0">{file.size} B</span>
                      </button>
                    )
                  })}
                </div>

                <div className="md:col-span-7 border border-line rounded-md p-3 bg-raised">
                  {fileLoading ? (
                    <p className="text-xs text-muted-ink">{__t('odczytywanie-pliku-l23yjm')}</p>
                  ) : selectedFileContent ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line text-xs font-mono">
                        <span className="font-semibold">{selectedFileContent.path}</span>
                        <span className="text-muted-ink" title={selectedFileContent.sha256}>
                          SHA-256: {selectedFileContent.sha256.slice(0, 16)}…
                        </span>
                      </div>
                      <pre tabIndex={0} className="text-xs font-mono whitespace-pre-wrap break-words max-h-44 overflow-y-auto text-ink">
                        {selectedFileContent.content || __t('plik-pusty-m3ce23')}
                      </pre>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-ink">
                      {__t('wybierz-plik-z-listy-po-sgx8aq')}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3. Execution Audit Ledger & Evidence Inspector */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-accent" />
                  <span>{__t('rejestr-audytowy-wykonan-u9kit9')}{filteredExecutions.length})</span>
                </h3>
                <p className="text-xs text-muted-ink">
                  {__t('pelny-dowod-wykonania-oddzielony-program-cnda4l')}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={execSearch}
                    onChange={(e) => setExecSearch(e.target.value)}
                    placeholder={__t('szukaj-w-komendach-i-wyjsciu-k5lq5d')}
                    className="pl-8 pr-3 py-1 text-xs rounded border border-line bg-surface"
                  />
                </div>

                <select
                  aria-label={__t('ui.statusFilter')}
                  value={execStatusFilter}
                  onChange={(e) => setExecStatusFilter(e.target.value)}
                  className="px-2.5 py-1 text-xs rounded border border-line bg-surface"
                >
                  <option value="all">{__t('wszystkie-statusy-v5v84t')}</option>
                  <option value="succeeded">{__t('r130.status.succeeded')}</option>
                  <option value="blocked">{__t('blocked-zablokowane-q2guad')}</option>
                  <option value="failed">{__t('r130.status.failed')}</option>
                  <option value="timed_out">{__t('r130.status.timed_out')}</option>
                </select>
              </div>
            </div>

            {filteredExecutions.length === 0 ? (
              <p className="text-xs text-muted-ink py-4">
                {__t('brak-zarejestrowanych-wykonan-spelniajacych-kryt-j09dmi')}</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                {/* Execution table/list */}
                <div className="md:col-span-5 space-y-2 max-h-96 overflow-y-auto pr-1">
                  {filteredExecutions.map((ex) => {
                    const selected = activeExecution?.id === ex.id
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => setSelectedExecutionId(ex.id)}
                        className={`w-full text-left p-3 rounded-md border text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'border-accent bg-accent/10'
                            : 'border-line hover:bg-raised'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold truncate">{ex.program}</span>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-mono ${
                              ex.status === 'succeeded'
                                ? 'bg-ok/10 text-ok'
                                : ex.status === 'blocked'
                                  ? 'bg-warn/15 text-warn'
                                  : 'bg-danger/10 text-danger'
                            }`}
                          >
                            {ex.status === 'succeeded' && <CheckCircle2 className="w-3 h-3" />}
                            {ex.status === 'blocked' && <ShieldAlert className="w-3 h-3" />}
                            {(ex.status === 'failed' || ex.status === 'timed_out') && <XCircle className="w-3 h-3" />}
                            {ex.status}
                          </span>
                        </div>
                        <p className="font-mono text-xs text-ink truncate mt-1">
                          {ex.commandDisplay}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between text-micro font-mono text-muted-ink">
                          <span>{ex.mode}</span>
                          <span>{ex.durationMs} ms</span>
                        </div>
                      </button>
                    )
                  })}
                </div>

                {/* Selected Execution Evidence Detail */}
                <div className="md:col-span-7 border border-line rounded-md p-4 bg-raised space-y-3 text-xs">
                  {activeExecution ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line">
                        <div>
                          <span className="font-mono font-semibold">{activeExecution.id}</span>
                          <span className="text-muted-ink ml-2">({formatTimestamp(activeExecution.createdAt)})</span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className="px-2 py-0.5 rounded bg-raised">
                            exit: {activeExecution.exitCode ?? '—'}
                          </span>
                          {activeExecution.envScrubbed && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-ok/10 text-ink">
                              <Lock className="w-3 h-3" />
                              env scrubbed
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1 text-xs">
                        <div className="flex flex-wrap gap-2">
                          <span className="text-muted-ink">{__t('program-6jubgj')}</span>
                          <code className="font-mono font-semibold">{activeExecution.program}</code>
                          <span className="text-muted-ink ml-2">{__t('tryb-1w88je')}</span>
                          <code className="font-mono">{activeExecution.mode}</code>
                          <span className="text-muted-ink ml-2">{__t('siec-nmqndt')}</span>
                          <code className="font-mono">{activeExecution.networkPolicy}</code>
                        </div>
                        <div>
                          <span className="text-muted-ink">{__t('argumenty-argv-31wbes')}</span>{' '}
                          <code className="font-mono break-all">
                            {Array.isArray(activeExecution.args) && activeExecution.args.length > 0
                              ? JSON.stringify(activeExecution.args)
                              : '[]'}
                          </code>
                        </div>
                        <div className="text-muted-ink font-mono">
                          {__t('sha-256-dowodu-3c4iab')}{' '}{activeExecution.outputSha256}
                        </div>
                      </div>

                      {activeExecution.blockedReason && (
                        <div className="p-3 rounded bg-warn/10 border border-warn/30 text-ink flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold">{__t('zablokowano-przez-polityke-bezpieczenstwa-sandbo-uf2lcq')}</p>
                            <p className="mt-0.5">{activeExecution.blockedReason}</p>
                          </div>
                        </div>
                      )}

                      {activeExecution.returnValue !== null && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-xs uppercase tracking-wider text-muted-ink">
                              {__t('wartosc-zwrocona-vm-return-value-i5qc3g')}</span>
                            <button
                              type="button"
                              onClick={() => copyText('ret', activeExecution.returnValue ?? '')}
                              className="inline-flex items-center gap-1 text-xs text-accent cursor-pointer"
                            >
                              {copiedField === 'ret' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedField === 'ret' ? __t('skopiowano-qkqmur') : __t('kopiuj-wvoq9f')}</span>
                            </button>
                          </div>
                          <pre tabIndex={0} className="p-2.5 rounded bg-raised text-ok font-mono text-xs whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                            {activeExecution.returnValue}
                          </pre>
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs uppercase tracking-wider text-muted-ink">
                            {__t('standardowe-wyjscie-stdout-iosnm7')}</span>
                          {activeExecution.stdout && (
                            <button
                              type="button"
                              onClick={() => copyText('stdout', activeExecution.stdout)}
                              className="inline-flex items-center gap-1 text-xs text-accent cursor-pointer"
                            >
                              {copiedField === 'stdout' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedField === 'stdout' ? __t('skopiowano-qkqmur') : __t('kopiuj-wvoq9f')}</span>
                            </button>
                          )}
                        </div>
                        <pre tabIndex={0} className="p-2.5 rounded bg-raised text-ink font-mono text-xs whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                          {activeExecution.stdout || __t('brak-danych-na-stdout-t5wpa3')}
                        </pre>
                      </div>

                      {activeExecution.stderr && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-xs uppercase tracking-wider text-danger">
                              {__t('wyjscie-bledow-stderr-t5uzln')}</span>
                            <button
                              type="button"
                              onClick={() => copyText('stderr', activeExecution.stderr)}
                              className="inline-flex items-center gap-1 text-xs text-accent cursor-pointer"
                            >
                              {copiedField === 'stderr' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedField === 'stderr' ? __t('skopiowano-qkqmur') : __t('kopiuj-wvoq9f')}</span>
                            </button>
                          </div>
                          <pre tabIndex={0} className="p-2.5 rounded bg-danger/80 border border-danger/30 text-ink font-mono text-xs whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                            {activeExecution.stderr}
                          </pre>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-muted-ink">{__t('wybierz-wykonanie-z-listy-po-o96wgb')}</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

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
    label: 'Inspekcja wyczyszczonego ENV',
    program: 'env',
    args: [],
    description: 'Weryfikuje, że zmienne środowiskowe hosta (sekrety, tokeny API) zostały usunięte.',
  },
  {
    label: 'Skrypt Node.js (argv bez powłoki)',
    program: 'node',
    args: ['-e', 'console.log(JSON.stringify({ pid: process.pid, cwd: process.cwd(), home: process.env.HOME, tier: process.env.SANDBOX_TIER }, null, 2))'],
    description: 'Uruchamia proces Node.js z bezpośrednią tablicą argumentów (shell: false).',
  },
  {
    label: 'Suma SHA-256 plików klatki',
    program: 'sha256sum',
    args: ['README-SANDBOX.txt'],
    description: 'Oblicza kryptograficzny skrót SHA-256 pliku wewnątrz izolowanej klatki.',
  },
  {
    label: 'Test blokady Path Traversal (..)',
    program: 'cat',
    args: ['../secrets.json'],
    description: 'Symuluje próbę wyjścia poza katalog klatki — blokowane przez walidator przed uruchomieniem procesu.',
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
    '-e\nconsole.log("Izolowany proces:", process.cwd(), "HOME=", process.env.HOME)',
  )
  const [vmCodeInput, setVmCodeInput] = useState(
    '// Zero-I/O V8 Context (brak process, require, fs, sieci)\nconst items = Array.isArray(input.values) ? input.values : [12, 28, 44, 19];\nconst sum = items.reduce((a, b) => a + b, 0);\nconsole.log("Przetworzono elementów:", items.length);\n({ count: items.length, sum, avg: sum / items.length, verifiedAt: new Date().toISOString() });',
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
  const [execSearch, setExecSearch] = useState('')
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać listy bezpiecznych sandboxów.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać szczegółów klatki sandboxa.')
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
      setNotice(`Utworzono izolowaną klatkę "${res.sandbox.name}" (${res.sandbox.id}).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd tworzenia sandboxa.')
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
              throw new Error('Kontekst JSON musi być obiektem.')
            }
          } catch (parseErr) {
            setError(parseErr instanceof Error ? `Błąd składni JSON kontekstu: ${parseErr.message}` : 'Niepoprawny JSON.')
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
        setNotice(`Wykonanie zablokowane przez politykę sandboxa: ${res.execution.blockedReason}`)
      } else {
        setNotice(`Zakończono wykonanie ${res.execution.id} (status: ${res.execution.status}, ${res.execution.durationMs} ms).`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonania w sandboxie.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się odczytać pliku z klatki.')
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
      setNotice(`Zapisano plik "${res.file.path}" (SHA-256: ${res.file.sha256.slice(0, 12)}…).`)
      await handleInspectFile(res.file.path)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać pliku w klatce.')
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
      setNotice(`Wyczyszczono zawartość systemu plików klatki "${res.sandbox.name}".`)
      await loadSandboxesList()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd resetowania klatki.')
    }
  }

  async function handleDestroySandbox(sandboxId: string) {
    if (sandboxId === 'sbx-default-strict') return
    setError(null)
    try {
      await apiRequest(`/api/sandboxes/${encodeURIComponent(sandboxId)}`, {
        method: 'DELETE',
      })
      setNotice(`Usunięto klatkę sandboxa "${sandboxId}".`)
      setSelectedSandboxId('sbx-default-strict')
      await loadSandboxesList()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd usuwania klatki.')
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
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FolderLock className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-semibold">Bezpieczne Sandboxy Wykonawcze (Isolated Execution Cells)</h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
              Izolowane klatki wykonawcze z separacją programu od tablicy argumentów (<code className="font-mono">shell: false</code>),
              silnikiem <code className="font-mono">node:vm</code> Zero-I/O, automatycznym czyszczeniem sekretów ze zmiennych środowiskowych
              oraz blokadą wyjścia poza katalog klatki (<code className="font-mono">..</code>).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nowa Klatka Sandbox</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void loadSandboxesList()
                if (activeSandbox) void loadSandboxDetail(activeSandbox.id)
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Odśwież</span>
            </button>
          </div>
        </div>

        {/* Create Sandbox Modal/Panel */}
        {showCreateForm && (
          <form
            onSubmit={(e) => void handleCreateSandbox(e)}
            className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div>
              <label className="block text-xs font-medium mb-1">Nazwa klatki</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="np. Analiza artefaktów HTTP"
                className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Profil bezpieczeństwa</label>
              <select
                value={newProfile}
                onChange={(e) => setNewProfile(e.target.value as SandboxSecurityProfile)}
                className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="strict">strict (allowlista binarek + blokada ścieżek spoza klatki)</option>
                <option value="standard">standard (ochrona guard + chroot cwd)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Polityka sieciowa</label>
              <select
                value={newNetworkPolicy}
                onChange={(e) => setNewNetworkPolicy(e.target.value as SandboxNetworkPolicy)}
                className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="isolated">isolated (blokada curl/wget/nc/ssh + blackhole proxy)</option>
                <option value="loopback-only">loopback-only (dozwolone narzędzia lokalne)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Limit pamięci V8/Node (MB)</label>
              <input
                type="number"
                min={32}
                max={2048}
                value={newMaxMemoryMb}
                onChange={(e) => setNewMaxMemoryMb(Number(e.target.value) || 256)}
                className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Maksymalny timeout (ms)</label>
              <input
                type="number"
                min={500}
                max={120000}
                step={500}
                value={newMaxTimeoutMs}
                onChange={(e) => setNewMaxTimeoutMs(Number(e.target.value) || 15000)}
                className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Opis przeznaczenia</label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Opcjonalny opis zakresu testów"
                className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>

            <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newScrubEnv}
                  onChange={(e) => setNewScrubEnv(e.target.checked)}
                />
                <span>Wyczyść wszystkie zmienne środowiskowe hosta (Scrub Host Env — zalecane)</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {creating ? 'Tworzenie…' : 'Utwórz klatkę'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer">
            Zamknij
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
            OK
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Sandbox Instances List */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Klatki Wykonawcze ({sandboxes.length})
              </h3>
            </div>

            {loading ? (
              <p className="text-xs text-slate-500 py-4">Ładowanie klatek sandbox…</p>
            ) : sandboxes.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Brak skonfigurowanych klatek.</p>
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
                          ? 'border-blue-600 bg-blue-600/5 dark:bg-blue-500/10'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{sbx.name}</span>
                        <span
                          className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                            sbx.profile === 'strict'
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {sbx.profile}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                        {sbx.description}
                      </p>
                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        <span>Sieć: {sbx.networkPolicy}</span>
                        <span>
                          Wykonań: {sbx.executionCount}
                          {sbx.blockedCount > 0 ? ` (blok: ${sbx.blockedCount})` : ''}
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
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Kontrakt Izolacji Klatki
                </span>
                <span className="font-mono text-[11px] text-slate-500">{activeSandbox.id}</span>
              </div>

              <dl className="space-y-1.5 text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Czyszczenie ENV hosta:</dt>
                  <dd className="font-mono font-medium text-emerald-600 dark:text-emerald-400">
                    {activeSandbox.scrubHostEnv ? 'TAK (Strict Scrub)' : 'Tylko redakcja sekretów'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Limit pamięci / czasu:</dt>
                  <dd className="font-mono">
                    {activeSandbox.maxMemoryMb} MB / {activeSandbox.maxTimeoutMs} ms
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 mb-0.5">Dozwolone binarki ({activeSandbox.allowedBinaries.length}):</dt>
                  <dd className="font-mono text-[11px] text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900 p-2 rounded break-words">
                    {allowedBinariesText || 'Brak'}
                  </dd>
                </div>
              </dl>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleResetSandbox()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Wyczyść pliki klatki</span>
                </button>

                {activeSandbox.id !== 'sbx-default-strict' && (
                  <button
                    type="button"
                    onClick={() => void handleDestroySandbox(activeSandbox.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-[11px] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Usuń klatkę</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Workbench: Runner, Quarantine Files, Audit Ledger */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Isolated Runner */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Uruchomienie w Klatce: {activeSandbox?.name ?? '—'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Wybierz tryb wykonania: separacja programu od argumentów, bezstanowy kontekst V8 VM lub chroniona powłoka.
                </p>
              </div>

              <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setExecMode('program-args')}
                  className={`px-3 py-1.5 font-medium cursor-pointer ${
                    execMode === 'program-args'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Program + Argumenty (argv)
                </button>
                <button
                  type="button"
                  onClick={() => setExecMode('js-vm')}
                  className={`px-3 py-1.5 font-medium border-l border-slate-300 dark:border-slate-700 cursor-pointer ${
                    execMode === 'js-vm'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Silnik JS (node:vm)
                </button>
                <button
                  type="button"
                  onClick={() => setExecMode('guarded-shell')}
                  className={`px-3 py-1.5 font-medium border-l border-slate-300 dark:border-slate-700 cursor-pointer ${
                    execMode === 'guarded-shell'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Guarded Shell
                </button>
              </div>
            </div>

            {execMode === 'program-args' && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-slate-500 mr-1">Scenariusze testowe:</span>
                {PRESET_PROGRAM_SCENARIOS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setProgramInput(preset.program)
                      setArgsInputText(preset.args.join('\n'))
                    }}
                    title={preset.description}
                    className="px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
                      Program (binarka bez ścieżki)
                    </label>
                    <input
                      type="text"
                      required
                      value={programInput}
                      onChange={(e) => setProgramInput(e.target.value)}
                      placeholder="node, python3, sha256sum, env…"
                      className="w-full px-3 py-2 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="md:col-span-8">
                    <label className="block text-xs font-medium mb-1">
                      Tablica argumentów <code className="font-mono">argv[]</code> (1 argument w każdym wierszu — brak interpolacji powłoki)
                    </label>
                    <textarea
                      rows={3}
                      value={argsInputText}
                      onChange={(e) => setArgsInputText(e.target.value)}
                      placeholder="-e&#10;console.log(process.cwd())"
                      className="w-full px-3 py-2 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}

              {execMode === 'js-vm' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-8">
                    <label className="block text-xs font-medium mb-1">
                      Kod JavaScript (izolowany kontekst <code className="font-mono">vm.createContext</code> — bez I/O i sieci)
                    </label>
                    <textarea
                      rows={6}
                      required
                      value={vmCodeInput}
                      onChange={(e) => setVmCodeInput(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium mb-1">
                      Dane wejściowe <code className="font-mono">input</code> (JSON)
                    </label>
                    <textarea
                      rows={6}
                      value={vmContextJson}
                      onChange={(e) => setVmContextJson(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}

              {execMode === 'guarded-shell' && (
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Polecenie powłoki (weryfikowane przez Guard, blokada <code className="font-mono">..</code> oraz narzędzi sieciowych w trybie isolated)
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={shellCommandInput}
                    onChange={(e) => setShellCommandInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2 text-xs">
                  <label className="text-slate-500">Limit czasu (ms):</label>
                  <input
                    type="number"
                    min={100}
                    max={120000}
                    step={500}
                    value={timeoutInputMs}
                    onChange={(e) => setTimeoutInputMs(Number(e.target.value) || 10000)}
                    className="w-28 px-2.5 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  disabled={running || !activeSandbox}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{running ? 'Wykonywanie w klatce…' : 'Uruchom w izolowanym sandboxie'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* 2. Quarantine Files Inspector */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Box className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>System Plików Klatki ({files.length})</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Każdy plik posiada weryfikowany skrót SHA-256 i podgląd tekstowy bez wykonywania aktywnej zawartości.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowWriteFileForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Zapisz plik w klatce</span>
              </button>
            </div>

            {showWriteFileForm && (
              <form
                onSubmit={(e) => void handleWriteFile(e)}
                className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-3"
              >
                <div>
                  <label className="block text-xs font-medium mb-1">Ścieżka względna w klatce</label>
                  <input
                    type="text"
                    required
                    value={writeFilePath}
                    onChange={(e) => setWriteFilePath(e.target.value)}
                    placeholder="np. input/sample.json"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Zawartość pliku</label>
                  <textarea
                    rows={4}
                    value={writeFileBody}
                    onChange={(e) => setWriteFileBody(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowWriteFileForm(false)}
                    className="px-3 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={writingFile}
                    className="px-3.5 py-1 text-xs font-medium rounded bg-blue-600 text-white cursor-pointer"
                  >
                    {writingFile ? 'Zapisywanie…' : 'Zapisz plik'}
                  </button>
                </div>
              </form>
            )}

            {files.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">Klatka nie zawiera żadnych plików.</p>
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
                            ? 'border-blue-600 bg-blue-600/10'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                          <span className="font-mono truncate">{file.path}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 shrink-0">{file.size} B</span>
                      </button>
                    )
                  })}
                </div>

                <div className="md:col-span-7 border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50 dark:bg-slate-900/60">
                  {fileLoading ? (
                    <p className="text-xs text-slate-500">Odczytywanie pliku…</p>
                  ) : selectedFileContent ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800 text-[11px] font-mono">
                        <span className="font-semibold">{selectedFileContent.path}</span>
                        <span className="text-slate-500" title={selectedFileContent.sha256}>
                          SHA-256: {selectedFileContent.sha256.slice(0, 16)}…
                        </span>
                      </div>
                      <pre className="text-xs font-mono whitespace-pre-wrap break-words max-h-44 overflow-y-auto text-slate-800 dark:text-slate-200">
                        {selectedFileContent.content || '(plik pusty)'}
                      </pre>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Wybierz plik z listy po lewej stronie, aby bezpiecznie wyświetlić jego zawartość tekstową i sumę SHA-256.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3. Execution Audit Ledger & Evidence Inspector */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Rejestr Audytowy Wykonań ({filteredExecutions.length})</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pełny dowód wykonania: oddzielony program i argumenty, kod wyjścia, suma SHA-256 wyjścia i powód ewentualnej blokady.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={execSearch}
                    onChange={(e) => setExecSearch(e.target.value)}
                    placeholder="Szukaj w komendach i wyjściu…"
                    className="pl-8 pr-3 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <select
                  value={execStatusFilter}
                  onChange={(e) => setExecStatusFilter(e.target.value)}
                  className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="all">Wszystkie statusy</option>
                  <option value="succeeded">succeeded</option>
                  <option value="blocked">blocked (zablokowane)</option>
                  <option value="failed">failed</option>
                  <option value="timed_out">timed_out</option>
                </select>
              </div>
            </div>

            {filteredExecutions.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                Brak zarejestrowanych wykonań spełniających kryteria filtra.
              </p>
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
                            ? 'border-blue-600 bg-blue-600/10'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold truncate">{ex.program}</span>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono ${
                              ex.status === 'succeeded'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                : ex.status === 'blocked'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-red-500/10 text-red-700 dark:text-red-400'
                            }`}
                          >
                            {ex.status === 'succeeded' && <CheckCircle2 className="w-3 h-3" />}
                            {ex.status === 'blocked' && <ShieldAlert className="w-3 h-3" />}
                            {(ex.status === 'failed' || ex.status === 'timed_out') && <XCircle className="w-3 h-3" />}
                            {ex.status}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate mt-1">
                          {ex.commandDisplay}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-500">
                          <span>{ex.mode}</span>
                          <span>{ex.durationMs} ms</span>
                        </div>
                      </button>
                    )
                  })}
                </div>

                {/* Selected Execution Evidence Detail */}
                <div className="md:col-span-7 border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-slate-50 dark:bg-slate-900/60 space-y-3 text-xs">
                  {activeExecution ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                        <div>
                          <span className="font-mono font-semibold">{activeExecution.id}</span>
                          <span className="text-slate-500 ml-2">({formatTimestamp(activeExecution.createdAt)})</span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                            exit: {activeExecution.exitCode ?? '—'}
                          </span>
                          {activeExecution.envScrubbed && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                              <Lock className="w-3 h-3" />
                              env scrubbed
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1 text-[11px]">
                        <div className="flex flex-wrap gap-2">
                          <span className="text-slate-500">Program:</span>
                          <code className="font-mono font-semibold">{activeExecution.program}</code>
                          <span className="text-slate-500 ml-2">Tryb:</span>
                          <code className="font-mono">{activeExecution.mode}</code>
                          <span className="text-slate-500 ml-2">Sieć:</span>
                          <code className="font-mono">{activeExecution.networkPolicy}</code>
                        </div>
                        <div>
                          <span className="text-slate-500">Argumenty (argv):</span>{' '}
                          <code className="font-mono break-all">
                            {Array.isArray(activeExecution.args) && activeExecution.args.length > 0
                              ? JSON.stringify(activeExecution.args)
                              : '[]'}
                          </code>
                        </div>
                        <div className="text-slate-500 font-mono">
                          SHA-256 dowodu: {activeExecution.outputSha256}
                        </div>
                      </div>

                      {activeExecution.blockedReason && (
                        <div className="p-3 rounded bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold">Zablokowano przez politykę bezpieczeństwa sandboxa</p>
                            <p className="mt-0.5">{activeExecution.blockedReason}</p>
                          </div>
                        </div>
                      )}

                      {activeExecution.returnValue !== null && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                              Wartość Zwrócona VM (Return Value)
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText('ret', activeExecution.returnValue ?? '')}
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 cursor-pointer"
                            >
                              {copiedField === 'ret' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedField === 'ret' ? 'Skopiowano' : 'Kopiuj'}</span>
                            </button>
                          </div>
                          <pre className="p-2.5 rounded bg-slate-900 text-emerald-300 font-mono text-xs whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                            {activeExecution.returnValue}
                          </pre>
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                            Standardowe Wyjście (STDOUT)
                          </span>
                          {activeExecution.stdout && (
                            <button
                              type="button"
                              onClick={() => copyText('stdout', activeExecution.stdout)}
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 cursor-pointer"
                            >
                              {copiedField === 'stdout' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedField === 'stdout' ? 'Skopiowano' : 'Kopiuj'}</span>
                            </button>
                          )}
                        </div>
                        <pre className="p-2.5 rounded bg-slate-900 text-slate-100 font-mono text-xs whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                          {activeExecution.stdout || '(brak danych na stdout)'}
                        </pre>
                      </div>

                      {activeExecution.stderr && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[11px] uppercase tracking-wider text-red-500">
                              Wyjście Błędów (STDERR)
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText('stderr', activeExecution.stderr)}
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 cursor-pointer"
                            >
                              {copiedField === 'stderr' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedField === 'stderr' ? 'Skopiowano' : 'Kopiuj'}</span>
                            </button>
                          </div>
                          <pre className="p-2.5 rounded bg-red-950/60 border border-red-500/30 text-red-200 font-mono text-xs whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                            {activeExecution.stderr}
                          </pre>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-slate-500">Wybierz wykonanie z listy po lewej stronie.</p>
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

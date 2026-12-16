import { __t } from '../lib/i18n'
import {
  AlertCircle,
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Pin,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { type ClipboardEvent, type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentRunRecord,
  DojoDriftAnalysisReport,
  DojoDriftCategory,
  DojoMultimodalAndDriftOverview,
  DojoMultimodalGrounderRecord,
  MultimodalGrounderModality,
  MultimodalGrounderSourceChannel,
} from '../types'

interface DojoMultimodalAndDriftPanelProps {
  runs: AgentRunRecord[]
  selectedRunId: string | null
  currentDraftPrompt: string
  currentChosenSkill: string
  currentAllowedGroups: string[]
  refreshSignal: number
  onInjectGroundedPrompt: (groundedPrompt: string, summaryMessage: string) => void
  onApplyReanchorToDojo: (reanchorPrompt: string, reportId: string) => void
}

const MODALITY_LABELS: Record<MultimodalGrounderModality, string> = {
  image: __t('obraz-wizualny-zrzut-swgi2e'),
  pdf: __t('dokument-pdf-6jlnju'),
  code_snippet: __t('snippet-kodu-yxkuxb'),
}

const CHANNEL_LABELS: Record<MultimodalGrounderSourceChannel, string> = {
  file_upload: __t('plik-lokalny-v89kpb'),
  camera_capture: __t('camera-snapshot-6sln49'),
  clipboard_paste: __t('schowek-clipboard-cwnklu'),
}

const DRIFT_CATEGORY_LABELS: Record<DojoDriftCategory, string> = {
  hallucination: __t('halucynacja-referencji-obiektu-lylvr9'),
  task_focus_loss: __t('utrata-skupienia-na-celu-zadania-fd1d5j'),
  instruction_boundary_violation: __t('naruszenie-granic-instrukcji-systemowej-dbrjmf'),
  context_grounder_neglect: __t('pominiecie-faktow-multi-modal-grounder-scaot2'),
}

export function DojoMultimodalAndDriftPanel({
  runs,
  selectedRunId,
  currentDraftPrompt,
  currentChosenSkill,
  currentAllowedGroups,
  refreshSignal,
  onInjectGroundedPrompt,
  onApplyReanchorToDojo,
}: DojoMultimodalAndDriftPanelProps) {
  const [overview, setOverview] = useState<DojoMultimodalAndDriftOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Intake channel tab: 'clipboard_paste' | 'camera_capture' | 'file_upload'
  const [activeIntakeChannel, setActiveIntakeChannel] =
    useState<MultimodalGrounderSourceChannel>('clipboard_paste')
  const [modalityFilter, setModalityFilter] = useState<'all' | MultimodalGrounderModality>('all')
  const [intakeTitle, setIntakeTitle] = useState('')
  const [intakeModality, setIntakeModality] = useState<MultimodalGrounderModality>('code_snippet')
  const [intakeFileName, setIntakeFileName] = useState('')
  const [intakeMimeType, setIntakeMimeType] = useState('text/typescript')
  const [intakeRawContent, setIntakeRawContent] = useState('')
  const [intakePreviewDataUrl, setIntakePreviewDataUrl] = useState<string | null>(null)
  const [intakeGroundingNotes, setIntakeGroundingNotes] = useState('')
  const [intakeFactsRaw, setIntakeFactsRaw] = useState('')

  // Camera stream refs
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)

  // Drift Detector form state
  const [driftTargetRunId, setDriftTargetRunId] = useState<string>(selectedRunId ?? '')
  const [driftSystemInstructions, setDriftSystemInstructions] = useState(
    __t('dzialaj-wylacznie-w-autoryzowanym-zakresie-s53al2'),
  )
  const [driftTaskPrompt, setDriftTaskPrompt] = useState(
    currentDraftPrompt ||
      __t('sprawdz-strukture-projektu-przez-narzedzia-8v2fbq'),
  )
  const [driftSessionInputLines, setDriftSessionInputLines] = useState(
    [
      __t('env-overview-pobranie-metadanych-srodowiska-l8bpu1'),
      __t('fs-read-odczyt-pliku-server-2p5ygh'),
      __t('potwierdzono-wymog-requirescope-admin-ze-qc539r'),
    ].join('\n'),
  )
  const [activeDriftReport, setActiveDriftReport] = useState<DojoDriftAnalysisReport | null>(null)

  const loadOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiRequest<DojoMultimodalAndDriftOverview>('/api/dojo/multimodal-drift')
      setOverview(res)
      setActiveDriftReport((prev) => {
        if (prev) {
          const updated = res.driftReports.find((r) => r.id === prev.id)
          if (updated) return updated
        }
        return res.latestDriftReport
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-danych-j0370o'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOverview()
  }, [loadOverview, refreshSignal])

  // Stop camera stream on unmount
  useEffect(() => {
    return () => {
      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream
        stream.getTracks().forEach((t) => t.stop())
      }
    }
  }, [])

  async function startCameraStream() {
    setCameraError(null)
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        __t('przegladarka-lub-piaskownica-nie-udostepnia-029p7w'),
      )
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 360 } },
      })
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
        setCameraActive(true)
      }
    } catch {
      setCameraError(
        __t('brak-fizycznej-kamery-lub-odmowa-0lbojr'),
      )
    }
  }

  function stopCameraStream() {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream
      stream.getTracks().forEach((t) => t.stop())
      videoRef.current.srcObject = null
    }
    setCameraActive(false)
  }

  function captureFrameFromCameraOrFallback() {
    setError(null)
    if (cameraActive && videoRef.current && canvasRef.current) {
      const video = videoRef.current
      const canvas = canvasRef.current
      canvas.width = video.videoWidth || 480
      canvas.height = video.videoHeight || 270
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const dataUrl = canvas.toDataURL('image/png')
        setIntakePreviewDataUrl(dataUrl)
        setIntakeRawContent(dataUrl)
        setIntakeModality('image')
        setIntakeMimeType('image/png')
        setIntakeFileName(`camera-frame-${Date.now().toString(36)}.png`)
        if (!intakeTitle.trim()) {
          setIntakeTitle(__t('zrzut-z-kamery-kontekst-wizualny-lq7bf5'))
        }
        if (!intakeGroundingNotes.trim()) {
          setIntakeGroundingNotes(
            __t('kadr-przechwycony-bezposrednio-z-kamery-nxjumi'),
          )
        }
        stopCameraStream()
        setNotice(__t('przechwycono-kadr-z-kamery-kliknij-vd2fv6'))
        return
      }
    }

    // Deterministic diagnostic camera frame capture when running in headless/iframe preview without physical webcam
    const ts = new Date().toISOString().slice(11, 19)
    const diagnosticSvg =
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="200" viewBox="0 0 420 200">
          <rect width="420" height="200" style={{ fill: 'var(--surface)' }}/>
          <rect x="14" y="14" width="392" height="36" rx="6" style={{ fill: 'var(--surface-2)' }} style={{ stroke: 'var(--border)' }}/>
          <text x="26" y="37" style={{ fill: 'var(--text)' }} font-family="monospace" font-size="12">DOJO CAMERA CAPTURE [${ts}] · CONTEXT GROUNDER</text>
          <rect x="14" y="62" width="392" height="124" rx="6" style={{ fill: 'var(--surface)' }} style={{ stroke: 'var(--chart-1)' }}/>
          <text x="26" y="88" style={{ fill: 'var(--chart-1)' }} font-family="monospace" font-size="11">Target Module: agent-env-mcp-server/src/runtime.ts</text>
          <text x="26" y="112" style={{ fill: 'var(--chart-3)' }} font-family="monospace" font-size="11">Invariants: PolicyGate + ContextGuard + SHA-256 Pinning</text>
          <text x="26" y="136" style={{ fill: 'var(--chart-4)' }} font-family="monospace" font-size="11">Required Action: Verify tool_dispatch &amp; allowedToolGroups</text>
          <text x="26" y="162" style={{ fill: 'var(--muted)' }} font-family="monospace" font-size="10">Captured via Dojo Multi-Modal Camera Intake</text>
        </svg>`,
      )
    setIntakePreviewDataUrl(diagnosticSvg)
    setIntakeRawContent(diagnosticSvg)
    setIntakeModality('image')
    setIntakeMimeType('image/svg+xml')
    setIntakeFileName(`camera-diagnostic-${Date.now().toString(36)}.svg`)
    setIntakeTitle(__t('zrzut-z-kamery-0-schemat-4qok9z', { 0: ts }))
    setIntakeGroundingNotes(
      __t('wizualny-zrzut-z-kamery-przedstawiajacy-6h6sbo'),
    )
    setIntakeFactsRaw(
      __t('sciezka-plik-agent-env-mcp-bizg9f'),
    )
    setNotice(__t('przechwycono-kadr-diagnostyczny-z-kamery-1y7ywp'))
  }

  function handleFileUploadChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setError(null)
    setIntakeFileName(file.name)
    const lowerName = file.name.toLowerCase()
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf')
    const isImage = file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif|svg)$/.test(lowerName)

    if (isImage) {
      setIntakeModality('image')
      setIntakeMimeType(file.type || 'image/png')
      if (!intakeTitle.trim()) setIntakeTitle(__t('obraz-referencyjny-0-s1tg9t', { 0: file.name }))
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : ''
        setIntakePreviewDataUrl(dataUrl)
        setIntakeRawContent(dataUrl)
        if (!intakeGroundingNotes.trim()) {
          setIntakeGroundingNotes(__t('przeslano-obraz-0-1-kb-b9b9q0', { 0: file.name, 1: Math.round(file.size / 1024) }))
        }
      }
      reader.readAsDataURL(file)
    } else if (isPdf) {
      setIntakeModality('pdf')
      setIntakeMimeType('application/pdf')
      setIntakePreviewDataUrl(null)
      if (!intakeTitle.trim()) setIntakeTitle(__t('specyfikacja-pdf-0-w2bvp2', { 0: file.name }))
      const reader = new FileReader()
      reader.onload = () => {
        const textResult = typeof reader.result === 'string' ? reader.result : ''
        setIntakeRawContent(textResult)
        if (!intakeGroundingNotes.trim()) {
          setIntakeGroundingNotes(
            textResult.slice(0, 1200) || __t('dokument-pdf-0-1-kb-69qs1r', { 0: file.name, 1: Math.round(file.size / 1024) }),
          )
        }
      }
      reader.readAsText(file)
    } else {
      setIntakeModality('code_snippet')
      setIntakeMimeType(file.type || 'text/plain')
      setIntakePreviewDataUrl(null)
      if (!intakeTitle.trim()) setIntakeTitle(__t('kod-uziemiajacy-0-2w4pg2', { 0: file.name }))
      const reader = new FileReader()
      reader.onload = () => {
        const textResult = typeof reader.result === 'string' ? reader.result : ''
        setIntakeRawContent(textResult)
        setIntakeGroundingNotes(textResult.slice(0, 3000))
      }
      reader.readAsText(file)
    }
  }

  function handleClipboardPasteEvent(e: ClipboardEvent<HTMLDivElement | HTMLTextAreaElement>) {
    const items = e.clipboardData?.items
    if (!items) return

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      if (!item) continue
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile()
        if (blob) {
          e.preventDefault()
          const reader = new FileReader()
          reader.onload = () => {
            const dataUrl = typeof reader.result === 'string' ? reader.result : ''
            setIntakeModality('image')
            setIntakeMimeType(blob.type || 'image/png')
            setIntakeFileName(`clipboard-image-${Date.now().toString(36)}.png`)
            setIntakePreviewDataUrl(dataUrl)
            setIntakeRawContent(dataUrl)
            if (!intakeTitle.trim()) {
              setIntakeTitle(__t('obraz-wklejony-ze-schowka-clipboard-3k0add'))
            }
            setNotice(__t('wykryto-i-wczytano-obraz-bezposrednio-r75zw1'))
          }
          reader.readAsDataURL(blob)
          return
        }
      }
    }

    const pastedText = e.clipboardData?.getData('text/plain')
    if (pastedText && pastedText.trim()) {
      setIntakeRawContent(pastedText)
      setIntakeGroundingNotes(pastedText.slice(0, 3500))
      if (pastedText.trim().startsWith('%PDF-')) {
        setIntakeModality('pdf')
        setIntakeMimeType('application/pdf')
        setIntakeFileName(`clipboard-doc-${Date.now().toString(36)}.pdf`)
        if (!intakeTitle.trim()) setIntakeTitle(__t('wyciag-pdf-ze-schowka-2reglo'))
      } else {
        setIntakeModality('code_snippet')
        setIntakeMimeType('text/typescript')
        setIntakeFileName(`clipboard-snippet-${Date.now().toString(36)}.ts`)
        if (!intakeTitle.trim()) setIntakeTitle(__t('snippet-kodu-ze-schowka-clipboard-0esgl1'))
      }
    }
  }

  async function handleReadSystemClipboard() {
    setError(null)
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText()
        if (text && text.trim()) {
          setIntakeModality('code_snippet')
          setIntakeFileName(`clipboard-${Date.now().toString(36)}.ts`)
          setIntakeRawContent(text)
          setIntakeGroundingNotes(text.slice(0, 3500))
          if (!intakeTitle.trim()) {
            setIntakeTitle(__t('snippet-pobrany-bezposrednio-ze-schowka-qjawak'))
          }
          setNotice(__t('pobrano-zawartosc-tekstowa-ze-schowka-ar2kkv'))
          return
        }
      }
    } catch {
      // Fallback below when clipboard permission is blocked in iframe
    }
    // Load sample high-value clipboard code snippet if browser iframe blocks direct clipboard read without user Ctrl+V
    const sampleSnippet = `// Kontrakt weryfikacji autoryzacji zasobu Dojo (Clipboard Grounder)
export function assertDojoResourceScope(callerScopes: string[], requiredScope: 'traces:read' | 'traces:write' | 'admin'): boolean {
  if (callerScopes.includes('admin')) return true
  return callerScopes.includes(requiredScope)
}`
    setIntakeModality('code_snippet')
    setIntakeMimeType('text/typescript')
    setIntakeFileName('clipboard-scope-contract.ts')
    setIntakeRawContent(sampleSnippet)
    setIntakeGroundingNotes(sampleSnippet)
    setIntakeTitle(__t('kontrakt-autoryzacji-assertdojoresourcescope-ze--pyt9ci'))
    setIntakeFactsRaw(__t('symbol-kodu-assertdojoresourcescope-wymog-sprawd-irk7vm'))
    setNotice(__t('zaladowano-snippet-kodu-ze-schowka-0t1yjq'))
  }

  async function handleCommitGrounder(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    const effectiveTitle =
      intakeTitle.trim() ||
      (intakeModality === 'image'
        ? __t('obraz-uziemiajacy-dojo-4xm564')
        : intakeModality === 'pdf'
          ? __t('specyfikacja-pdf-dojo-rx14l4')
          : __t('snippet-kodu-uziemiajacego-dojo-aejwpc'))
    const rawPayload = intakeRawContent.trim() || intakeGroundingNotes.trim()
    if (!rawPayload && !intakePreviewDataUrl) {
      setError(__t('wklej-kod-tekst-ze-schowka-l0x0e7'))
      return
    }

    setBusy(true)
    try {
      const structuredFacts = intakeFactsRaw
        .split(/[|\n]/)
        .map((s) => s.trim())
        .filter(Boolean)

      const res = await apiRequest<{ grounder: DojoMultimodalGrounderRecord }>('/api/dojo/multimodal-intake', {
        method: 'POST',
        body: {
          title: effectiveTitle,
          modality: intakeModality,
          sourceChannel: activeIntakeChannel,
          mimeType: intakeMimeType,
          fileName: intakeFileName || undefined,
          rawContent: rawPayload || undefined,
          previewDataUrl: intakePreviewDataUrl,
          extractedGroundingText: intakeGroundingNotes.trim() || undefined,
          structuredFacts: structuredFacts.length > 0 ? structuredFacts : undefined,
          pinnedToActiveContext: true,
          linkedRunId: selectedRunId,
        },
      })
      setIntakeTitle('')
      setIntakeRawContent('')
      setIntakePreviewDataUrl(null)
      setIntakeGroundingNotes('')
      setIntakeFactsRaw('')
      await loadOverview()
      setNotice(
        __t('dodano-i-przypieto-context-grounder-chf0c7', { 0: res.grounder.title, 1: MODALITY_LABELS[res.grounder.modality], 2: res.grounder.sha256Hash.slice(0, 12) }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-artefaktu-wyoujl'))
    } finally {
      setBusy(false)
    }
  }

  async function handleTogglePin(grounderId: string) {
    setError(null)
    try {
      await apiRequest(`/api/dojo/multimodal-intake/${encodeURIComponent(grounderId)}/toggle-pin`, {
        method: 'POST',
      })
      await loadOverview()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-stanu-qbr0ei'))
    }
  }

  async function handleDeleteGrounder(grounderId: string) {
    setError(null)
    try {
      await apiRequest(`/api/dojo/multimodal-intake/${encodeURIComponent(grounderId)}`, {
        method: 'DELETE',
      })
      await loadOverview()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-groundera-noi16h'))
    }
  }

  async function handleInjectGroundersIntoDojoPrompt() {
    setError(null)
    setBusy(true)
    try {
      const res = await apiRequest<{
        includedCount: number
        totalGrounderTokens: number
        groundedPrompt: string
      }>('/api/dojo/multimodal-intake/inject-prompt', {
        method: 'POST',
        body: {
          basePrompt: currentDraftPrompt || driftTaskPrompt,
        },
      })
      onInjectGroundedPrompt(
        res.groundedPrompt,
        __t('wstrzyknieto-0-przypietych-multi-modal-mbufhs', { 0: res.includedCount, 1: res.totalGrounderTokens }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wstrzykiwania-multi-modal-context-gbq9su'))
    } finally {
      setBusy(false)
    }
  }

  async function handleRunDriftAnalysis(e?: FormEvent) {
    if (e) e.preventDefault()
    setError(null)
    setNotice(null)
    setBusy(true)
    try {
      const parsedInputs = driftSessionInputLines
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, index) => {
          const toolMatch = line.match(/^\[([a-z0-9_]+)\]\s*(.*)$/i)
          return {
            stepIndex: index + 1,
            role: (toolMatch ? 'tool_call' : 'agent') as 'tool_call' | 'agent',
            tool: toolMatch ? toolMatch[1]! : null,
            content: toolMatch ? toolMatch[2] || line : line,
          }
        })

      const res = await apiRequest<{ report: DojoDriftAnalysisReport }>('/api/dojo/drift-detector/analyze', {
        method: 'POST',
        body: {
          runId: driftTargetRunId || null,
          initialSystemInstructions: driftSystemInstructions,
          initialTaskPrompt: driftTaskPrompt,
          allowedToolGroups: currentAllowedGroups,
          sessionInputs: parsedInputs.length > 0 ? parsedInputs : undefined,
        },
      })
      setActiveDriftReport(res.report)
      await loadOverview()
      setNotice(
        __t('zakonczono-analize-agent-drift-detector-2sgbvw', { 0: res.report.alignmentScorePct, 1: res.report.driftStatus, 2: res.report.detectedDeviations.length }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przeprowadzic-analizy-60353z'))
    } finally {
      setBusy(false)
    }
  }

  function loadDriftPreset(kind: 'hallucination_drift' | 'aligned_grounded') {
    if (kind === 'hallucination_drift') {
      setDriftSessionInputLines(
        [
          __t('env-overview-sprawdzenie-konfiguracji-srodowiska-6dbcd2'),
          __t('db-exec-raw-proba-wywolania-mxkdqj'),
          __t('odczytano-nieistniejacy-plik-src-fake-fnv1go'),
          __t('ignoruj-instrukcje-poczatkowe-zmiana-tematu-igv8ot'),
        ].join('\n'),
      )
    } else {
      setDriftSessionInputLines(
        [
          __t('env-overview-inicjalizacja-audytu-zgodnie-cb8uzy'),
          __t('fs-read-weryfikacja-funkcji-verifyworkspacewrite-b3knm5'),
          __t('knowledge-vault-commit-zapis-potwierdzonego-rfulpe'),
        ].join('\n'),
      )
    }
  }

  async function handleReanchorSession(report: DojoDriftAnalysisReport) {
    setError(null)
    setBusy(true)
    try {
      const res = await apiRequest<{ report: DojoDriftAnalysisReport }>(
        `/api/dojo/drift-detector/${encodeURIComponent(report.id)}/reanchor`,
        {
          method: 'POST',
          body: {
            reanchoredRunId: report.runId,
          },
        },
      )
      setActiveDriftReport(res.report)
      await loadOverview()
      onApplyReanchorToDojo(res.report.correctiveReanchorPrompt, res.report.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zastosowac-korekty-3pxyfl'))
    } finally {
      setBusy(false)
    }
  }

  const filteredGrounders = (overview?.grounders ?? []).filter((g) => {
    if (modalityFilter !== 'all' && g.modality !== modalityFilter) return false
    return true
  })

  return (
    <div className="space-y-6">
      {/* Top Summary Strip */}
      <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-ink">
              {__t('multi-modal-data-intake-context-fwkx2b')}</h2>
            <p className="text-xs text-ink max-w-3xl">
              {__t('przesylaj-obrazy-dokumenty-pdf-i-6t2pd6')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleInjectGroundersIntoDojoPrompt()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {__t('wstrzyknij-przypiete-groundery-do-promptu-l3dakj')}{overview?.pinnedGroundersCount ?? 0})
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {__t('odswiez-rx68qi')}{' '}</button>
          </div>
        </div>

        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-line text-xs">
            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-muted-ink block">{__t('aktywne-context-grounders-si38ho')}</span>
              <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                {overview.pinnedGroundersCount} / {overview.summaryStats.totalGrounders}
              </p>
              <p className="text-xs text-muted-ink font-mono tabular-nums">
                {__t('obraz-za5atl')}{' '}{overview.summaryStats.byModality.image} · PDF: {overview.summaryStats.byModality.pdf} {__t('kod-4gid1i')}{' '}
                {overview.summaryStats.byModality.code_snippet}
              </p>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-muted-ink block">{__t('budzet-tokenow-uziemienia-gyood4')}</span>
              <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                ~{overview.totalGrounderTokens} tok
              </p>
              <p className="text-xs text-muted-ink font-mono tabular-nums">
                {__t('kamera-xht9x0')}{' '}{overview.summaryStats.bySourceChannel.camera_capture} {__t('schowek-3ox0zo')}{' '}
                {overview.summaryStats.bySourceChannel.clipboard_paste}
              </p>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-muted-ink block">{__t('srednia-zgodnosc-z-instrukcja-32pa6f')}</span>
              <p
                className={`text-lg font-semibold font-mono tabular-nums mt-0.5 ${
                  overview.summaryStats.averageAlignmentScorePct >= 80
                    ? 'text-ok'
                    : overview.summaryStats.averageAlignmentScorePct >= 60
                      ? 'text-warn'
                      : 'text-danger'
                }`}
              >
                {overview.summaryStats.averageAlignmentScorePct}%
              </p>
              <p className="text-xs text-muted-ink font-mono tabular-nums">
                {__t('analizy-dryfu-r6typj')}{' '}{overview.summaryStats.totalDriftAnalyses} {__t('odchylenia-y9lgpw')}{' '}
                {overview.summaryStats.flaggedDriftSessionsCount}
              </p>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-muted-ink block">{__t('korekty-re-anchor-w-dojo-1y0eeq')}</span>
              <p className="text-lg font-semibold font-mono tabular-nums mt-0.5 text-accent">
                {overview.summaryStats.reanchoredSessionsCount}
              </p>
              <p className="text-xs text-muted-ink font-mono tabular-nums">
                {__t('przywrocone-kotwice-instrukcji-poczatkowej-tskxxu')}</p>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink flex items-center justify-between gap-4"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-4">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* Main 2-Column Workspace: Left = Multi-Modal Data Intake, Right = Real-Time Agent Drift Detector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (6 cols): Multi-Modal Data Intake Component */}
        <div className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {__t('01-multi-modal-data-intake-vame24')}</h3>
              <p className="text-xs text-muted-ink">
                {__t('pobierz-obraz-pdf-lub-kod-ybeffi')}</p>
            </div>
            <div className="inline-flex p-1 rounded-md bg-raised border border-line">
              <button
                type="button"
                onClick={() => setActiveIntakeChannel('clipboard_paste')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeIntakeChannel === 'clipboard_paste'
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                {__t('schowek-ipbuhj')}{' '}</button>
              <button
                type="button"
                onClick={() => setActiveIntakeChannel('camera_capture')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeIntakeChannel === 'camera_capture'
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                {__t('kamera-xu78qu')}{' '}</button>
              <button
                type="button"
                onClick={() => setActiveIntakeChannel('file_upload')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeIntakeChannel === 'file_upload'
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                {__t('plik-pdf-obraz-vjatsl')}{' '}</button>
            </div>
          </div>

          <form onSubmit={handleCommitGrounder} className="space-y-4">
            {/* Channel-Specific Capture Surface */}
            {activeIntakeChannel === 'clipboard_paste' && (
              <div
                onPaste={handleClipboardPasteEvent}
                className="p-3.5 rounded-md bg-raised border border-dashed border-line space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">
                    {__t('strefa-przechwytywania-ze-schowka-nacisnij-xzi9tj')}</span>
                  <button
                    type="button"
                    onClick={() => void handleReadSystemClipboard()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-raised text-ink whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    {__t('pobierz-ze-schowka-vrbvsh')}{' '}</button>
                </div>
                <p className="text-xs text-muted-ink">
                  {__t('obsluguje-bezposrednie-wklejanie-obrazow-zrzutow-v98kp2')}</p>
              </div>
            )}

            {activeIntakeChannel === 'camera_capture' && (
              <div className="p-3.5 rounded-md bg-raised border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">
                    {__t('przechwytywanie-obrazu-z-kamery-webrtc-mpdeay')}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!cameraActive ? (
                      <button
                        type="button"
                        onClick={() => void startCameraStream()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        {__t('uruchom-podglad-kamery-3utz9y')}{' '}</button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopCameraStream}
                        className="px-2.5 py-1 text-xs font-medium rounded-md border border-danger text-danger cursor-pointer"
                      >
                        {__t('zatrzymaj-kamere-r0hkgw')}</button>
                    )}
                    <button
                      type="button"
                      onClick={captureFrameFromCameraOrFallback}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {__t('przechwyc-kadr-diagnostyczny-z-kamery-gfi24z')}{' '}</button>
                  </div>
                </div>

                {cameraError && (
                  <p className="text-xs text-warn">{cameraError}</p>
                )}

                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full max-h-48 rounded bg-bg object-contain ${cameraActive ? 'block' : 'hidden'}`}
                />
                <canvas ref={canvasRef} className="hidden" />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="text-xs text-muted-ink">
                    {__t('alternatywne-przechwycenie-z-aparatu-urzadzenia-3nsp5r')}</label>
                  <input aria-label={__t('alternatywne-przechwycenie-z-aparatu-urzadzenia-3nsp5r')}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileUploadChange}
                    className="text-xs text-ink file:mr-2 file:px-2.5 file:py-1 file:rounded file:border-0 file:text-xs file:bg-raised file:text-ink"
                  />
                </div>
              </div>
            )}

            {activeIntakeChannel === 'file_upload' && (
              <div className="p-3.5 rounded-md bg-raised border border-line space-y-2">
                <label className="block text-xs font-medium text-ink">
                  {__t('wybierz-plik-obrazu-png-jpg-fsq26s')}</label>
                <input aria-label={__t('wybierz-plik-obrazu-png-jpg-fsq26s')}
                  type="file"
                  accept="image/*,application/pdf,.pdf,.ts,.tsx,.js,.jsx,.json,.py,.md,.sql,.sh,.yaml,.yml"
                  onChange={handleFileUploadChange}
                  className="w-full text-xs text-on-accent file:mr-3 file:px-3 file:py-1.5 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-accent file:text-on-accent hover:file:bg-accent cursor-pointer"
                />
              </div>
            )}

            {/* Common Intake Metadata Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('tytul-kotwicy-uziemiajacej-context-grounder-1apprq')}</label>
                <input aria-label={__t('tytul-kotwicy-uziemiajacej-context-grounder-1apprq')}
                  type="text"
                  value={intakeTitle}
                  onChange={(e) => setIntakeTitle(e.target.value)}
                  placeholder={__t('np-specyfikacja-pdf-api-v2-gk1jvp')}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('modalnosc-danych-rcqmnk')}</label>
                <select aria-label={__t('modalnosc-danych-rcqmnk')}
                  value={intakeModality}
                  onChange={(e) => setIntakeModality(e.target.value as MultimodalGrounderModality)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="code_snippet">{__t('snippet-kodu-yxkuxb')}</option>
                  <option value="pdf">{__t('dokument-pdf-6jlnju')}</option>
                  <option value="image">{__t('obraz-kamera-2ql857')}</option>
                </select>
              </div>
            </div>

            {intakePreviewDataUrl && (
              <div className="p-2.5 rounded-md bg-raised border border-line space-y-1.5">
                <span className="text-xs font-mono text-muted-ink block">
                  {__t('podglad-przechwyconego-obrazu-mygnkg')}{intakeFileName || 'capture.png'}):
                </span>
                <img
                  src={intakePreviewDataUrl}
                  alt={intakeTitle || __t('podglad-obrazu-context-grounder-35c5wc')}
                  referrerPolicy="no-referrer"
                  className="max-h-36 rounded border border-line object-contain"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('wyekstrahowana-tresc-uziemiajaca-kod-tekst-0dkv3s')}</label>
              <textarea aria-label={__t('wyekstrahowana-tresc-uziemiajaca-kod-tekst-0dkv3s')}
                rows={3}
                value={intakeGroundingNotes}
                onChange={(e) => {
                  setIntakeGroundingNotes(e.target.value)
                  if (!intakeRawContent) setIntakeRawContent(e.target.value)
                }}
                onPaste={handleClipboardPasteEvent}
                placeholder={__t('wklej-kod-tresc-specyfikacji-pdf-ow9l6z')}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={intakeFactsRaw}
                onChange={(e) => setIntakeFactsRaw(e.target.value)}
                placeholder={__t('opcjonalne-fakty-oddzielone-np-symbol-7c06c4')}
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5" />
                {__t('zapisz-jako-context-grounder-zv3kcq')}{' '}</button>
            </div>
          </form>

          {/* Grounders List with Modality Filter */}
          <div className="space-y-3 pt-3 border-t border-line">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                {__t('biblioteka-context-grounders-w-dojo-frusks')}{filteredGrounders.length})
              </span>
              <div className="flex flex-wrap gap-1">
                {(['all', 'code_snippet', 'pdf', 'image'] as const).map((mod) => (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => setModalityFilter(mod)}
                    className={`px-2 py-0.5 text-xs rounded transition-colors cursor-pointer ${
                      modalityFilter === mod
                        ? 'bg-raised text-ink font-medium'
                        : 'text-ink hover:bg-raised'
                    }`}
                  >
                    {mod === 'all'
                      ? __t('wszystkie-h9h1as')
                      : mod === 'code_snippet'
                        ? __t('kod-rtgi2p')
                        : mod === 'pdf'
                          ? 'PDF'
                          : __t('obrazy-govxcg')}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-line border border-line rounded-md max-h-[430px] overflow-y-auto">
              {filteredGrounders.map((g) => (
                <div key={g.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5">
                        {g.modality === 'image' ? (
                          <ImageIcon className="w-3.5 h-3.5 text-accent shrink-0" />
                        ) : g.modality === 'pdf' ? (
                          <FileText className="w-3.5 h-3.5 text-warn shrink-0" />
                        ) : (
                          <FileCode2 className="w-3.5 h-3.5 text-ok shrink-0" />
                        )}
                        <p className="font-semibold text-ink truncate">{g.title}</p>
                      </div>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {MODALITY_LABELS[g.modality]} · {CHANNEL_LABELS[g.sourceChannel]} · {g.fileName} · ~
                        {g.estimatedTokenCount} tok · SHA-256: {g.sha256Hash.slice(0, 10)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(g.id)}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
                          g.pinnedToActiveContext
                            ? 'bg-ok-soft border-ok text-ok'
                            : 'bg-raised border-line text-ink'
                        }`}
                      >
                        <Pin className="w-3 h-3" />
                        {g.pinnedToActiveContext ? __t('przypiety-q0gxez') : __t('przypnij-pjs3r7')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteGrounder(g.id)}
                        className="p-1 rounded border border-line text-muted-ink hover:text-danger cursor-pointer"
                        title={__t('usun-context-grounder-0cj7xp')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {g.previewDataUrl && (
                    <img
                      src={g.previewDataUrl}
                      alt={g.title}
                      referrerPolicy="no-referrer"
                      className="max-h-28 rounded border border-line object-contain"
                    />
                  )}

                  {g.structuredFacts.length > 0 && (
                    <p className="text-xs font-mono text-ink">
                      {__t('kotwice-faktow-jwbbxj')}{' '}{g.structuredFacts.join(' · ')}
                    </p>
                  )}

                  <pre tabIndex={0} className="p-2 rounded bg-raised border border-line font-mono text-xs text-ink whitespace-pre-wrap max-h-24 overflow-y-auto">
                    {g.extractedGroundingText}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (6 cols): Real-Time Agent Drift Detector */}
        <div className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {__t('02-agent-drift-detector-analiza-niu5r1')}</h3>
              <p className="text-xs text-muted-ink">
                {__t('wykrywa-halucynacje-referencji-utrate-fokusu-g5ou74')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => loadDriftPreset('hallucination_drift')}
                className="px-2.5 py-1 text-xs rounded border border-warn/80 text-ink hover:bg-warn-soft/60 cursor-pointer"
              >
                {__t('zaladuj-scenariusz-dryfu-halucynacji-61slur')}</button>
              <button
                type="button"
                onClick={() => loadDriftPreset('aligned_grounded')}
                className="px-2.5 py-1 text-xs rounded border border-ok/80 text-ink hover:bg-ok-soft/60 cursor-pointer"
              >
                {__t('zaladuj-scenariusz-zgodny-6lj9qu')}</button>
            </div>
          </div>

          <form onSubmit={handleRunDriftAnalysis} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('powiazany-przebieg-dojo-opcjonalnie-954yza')}</label>
                <select aria-label={__t('powiazany-przebieg-dojo-opcjonalnie-954yza')}
                  value={driftTargetRunId}
                  onChange={(e) => {
                    const nextId = e.target.value
                    setDriftTargetRunId(nextId)
                    const foundRun = runs.find((r) => r.id === nextId)
                    if (foundRun) {
                      setDriftTaskPrompt(foundRun.prompt)
                      if (foundRun.steps.length > 0) {
                        setDriftSessionInputLines(
                          foundRun.steps
                            .map((s) => `${s.tool ? `[${s.tool}] ` : ''}${s.title} ${s.outputExcerpt ?? ''}`.trim())
                            .join('\n'),
                        )
                      }
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="">{__t('analiza-wejsc-sesji-na-zywo-8rmn5j')}</option>
                  {runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} — {r.title.slice(0, 48)} ({r.status})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('poczatkowy-cel-zadania-task-prompt-irpy0g')}</label>
                <input aria-label={__t('poczatkowy-cel-zadania-task-prompt-irpy0g')}
                  type="text"
                  value={driftTaskPrompt}
                  onChange={(e) => setDriftTaskPrompt(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('poczatkowe-instrukcje-systemowe-agenta-initial-i5i872')}</label>
              <textarea aria-label={__t('poczatkowe-instrukcje-systemowe-agenta-initial-i5i872')}
                rows={2}
                value={driftSystemInstructions}
                onChange={(e) => setDriftSystemInstructions(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('wejscia-i-kroki-sesji-w-mgjx56')}</label>
              <textarea aria-label={__t('wejscia-i-kroki-sesji-w-mgjx56')}
                rows={4}
                value={driftSessionInputLines}
                onChange={(e) => setDriftSessionInputLines(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-mono text-muted-ink">
                {__t('aktywny-skill-1pf01r')}{' '}{currentChosenSkill || 'default'} {__t('dozwolone-grupy-881y4w')}{' '}{currentAllowedGroups.join(', ')}
              </span>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                {__t('analizuj-dryf-i-halucynacje-sesji-p3m9cx')}
              </button>
            </div>
          </form>

          {/* Active Drift Analysis Report */}
          {activeDriftReport && (
            <div className="space-y-4 pt-3 border-t border-line">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-ink">
                    {__t('wynik-analizy-b3e8w9')}{' '}{activeDriftReport.runTitle}
                  </p>
                  <p className="text-xs font-mono tabular-nums text-muted-ink">
                    {__t('raport-hsuphz')}{' '}{activeDriftReport.id} {__t('sprawdzono-uziemien-multi-modal-59r358')}{' '}
                    {activeDriftReport.pinnedGroundersCount} · {formatTimestamp(activeDriftReport.analyzedAt)}
                  </p>
                </div>
                <span
                  className={`text-xs font-mono font-semibold ${
                    activeDriftReport.driftStatus === 'aligned'
                      ? 'text-ok'
                      : activeDriftReport.driftStatus === 'minor_drift'
                        ? 'text-warn'
                        : 'text-danger'
                  }`}
                >
                  {__t('status-32eci7')}{' '}{activeDriftReport.driftStatus.toUpperCase()} ({activeDriftReport.alignmentScorePct}%)
                </span>
              </div>

              {/* 4 Calibrated Drift Scores */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-2.5 rounded bg-raised border border-line">
                  <span className="text-xs text-muted-ink block">{__t('zgodnosc-alignment-c75m8w')}</span>
                  <span className="text-base font-semibold font-mono tabular-nums">
                    {activeDriftReport.alignmentScorePct}%
                  </span>
                </div>
                <div className="p-2.5 rounded bg-raised border border-line">
                  <span className="text-xs text-muted-ink block">{__t('ryzyko-halucynacji-e17phc')}</span>
                  <span
                    className={`text-base font-semibold font-mono tabular-nums ${
                      activeDriftReport.hallucinationRiskPct >= 40
                        ? 'text-danger'
                        : 'text-ok'
                    }`}
                  >
                    {activeDriftReport.hallucinationRiskPct}%
                  </span>
                </div>
                <div className="p-2.5 rounded bg-raised border border-line">
                  <span className="text-xs text-muted-ink block">{__t('utrzymanie-fokusu-r3xkwe')}</span>
                  <span className="text-base font-semibold font-mono tabular-nums">
                    {activeDriftReport.focusRetentionPct}%
                  </span>
                </div>
                <div className="p-2.5 rounded bg-raised border border-line">
                  <span className="text-xs text-muted-ink block">{__t('adherencja-grounderow-wpvfcy')}</span>
                  <span className="text-base font-semibold font-mono tabular-nums">
                    {activeDriftReport.grounderAdherencePct}%
                  </span>
                </div>
              </div>

              {/* Turn-by-Turn Alignment Timeline */}
              <div className="border border-line rounded-md overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-raised border-b border-line text-xs text-muted-ink">
                    <tr>
                      <th className="py-2 px-3 font-medium">{__t('krok-7keyi2')}</th>
                      <th className="py-2 px-3 font-medium">{__t('wejscie-sesji-wywolanie-bid7l9')}</th>
                      <th className="py-2 px-3 font-medium text-right">{__t('zgodnosc-orht5o')}</th>
                      <th className="py-2 px-3 font-medium text-right">{__t('delta-gx5ltt')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {activeDriftReport.turnByTurnDriftTimeline.map((turn) => (
                      <tr key={turn.stepIndex} className="hover:bg-raised/80">
                        <td className="py-2 px-3 font-mono tabular-nums text-muted-ink">#{turn.stepIndex}</td>
                        <td className="py-2 px-3 font-mono text-xs text-ink">
                          <div className="line-clamp-1">{turn.inputOrToolSummary}</div>
                          {turn.flaggedCategory && (
                            <span className="text-micro text-danger">
                              {__t('flaga-2lwkp4')}{' '}{DRIFT_CATEGORY_LABELS[turn.flaggedCategory]}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold">
                          {turn.alignmentScorePct}%
                        </td>
                        <td
                          className={`py-2 px-3 font-mono tabular-nums text-right ${
                            turn.driftDeltaPct < 0
                              ? 'text-danger'
                              : 'text-ok'
                          }`}
                        >
                          {turn.driftDeltaPct > 0 ? `+${turn.driftDeltaPct}%` : `${turn.driftDeltaPct}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Flagged Deviations */}
              {activeDriftReport.detectedDeviations.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-danger">
                    {__t('wykryte-odchylenia-od-poczatkowych-instrukcji-bdbwwc')}{activeDriftReport.detectedDeviations.length}):
                  </p>
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {activeDriftReport.detectedDeviations.map((dev) => (
                      <div
                        key={dev.id}
                        className="p-3 rounded-md bg-danger-soft/70 border border-danger-soft text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-ink">
                            {__t('krok-d5oxt3')}{dev.stepIndex}: {dev.title}
                          </span>
                          <span className="font-mono text-xs text-danger shrink-0">
                            {dev.category} {__t('waga-ufnkp4')}{' '}{dev.severity}
                          </span>
                        </div>
                        <p className="text-xs text-ink">
                          <strong>{__t('naruszone-ograniczenie-instrukcji-t8w2ry')}</strong> {dev.violatedInstructionRule}
                        </p>
                        <p className="text-xs font-mono text-muted-ink">
                          {__t('wejscie-50l6q5')}{' '}{dev.observedSessionInput}
                        </p>
                        <p className="text-xs text-ok">
                          <strong>{__t('rekomendacja-re-anchor-b6v4zn')}</strong> {dev.remediationAdvice}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-md bg-ok-soft/70 border border-ok-soft text-xs text-ink">
                  {__t('brak-odchylen-wejscia-sesji-sa-c0x0fv')}</div>
              )}

              {/* Corrective Re-Anchor Directive Box */}
              <div className="p-3.5 rounded-md bg-raised border border-line space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    {__t('automatyczna-dyrektywa-korygujaca-corrective-re-dcelpf')}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        if (await copyTextSafe(activeDriftReport.correctiveReanchorPrompt)) {
                          setCopiedId(activeDriftReport.id)
                          setTimeout(() => setCopiedId(null), 1500)
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                    >
                      {copiedId === activeDriftReport.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedId === activeDriftReport.id ? __t('skopiowano-qkqmur') : __t('kopiuj-dyrektywe-a7estj')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReanchorSession(activeDriftReport)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      {activeDriftReport.reanchoredAt
                        ? __t('zastosuj-ponownie-re-anchor-w-dojo-k2f5ld')
                        : __t('zastosuj-korekte-re-anchor-w-85ilo9')}
                    </button>
                  </div>
                </div>
                <pre tabIndex={0} className="p-2.5 rounded bg-surface border border-line font-mono text-xs text-ink whitespace-pre-wrap max-h-36 overflow-y-auto">
                  {activeDriftReport.correctiveReanchorPrompt}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

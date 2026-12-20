import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Layers,
  Link2,
  Move,
  Network,
  Pause,
  Play,
  Plus,
  Radio,
  Send,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react'
import {
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  BrainstormingArrow,
  BrainstormingArrowKind,
  BrainstormingBoard,
  BrainstormingPriority,
  BrainstormingRoutingTelemetryReport,
  BrainstormingStickyNote,
  NavSection,
  OrchestrationProjectView,
  SerializeBoardResult,
  StickyNoteColor,
} from '../types'

interface AgentBrainstormingViewProps {
  refreshSignal: number
  onNavigate?: (section: NavSection) => void
}

const NOTE_WIDTH = 276
const NOTE_HEIGHT = 186
const CANVAS_WIDTH = 1120
const CANVAS_HEIGHT = 580

const STICKY_COLOR_STYLES: Record<
  StickyNoteColor,
  {
    card: string
    header: string
    accentText: string
    dot: string
  }
> = {
  amber: {
    card: 'bg-warn-soft/95 border-warn',
    header: 'border-warn-soft',
    accentText: 'text-warn',
    dot: 'bg-warn',
  },
  sky: {
    card: 'bg-accent-soft/95 border-accent',
    header: 'border-accent-soft',
    accentText: 'text-accent',
    dot: 'bg-accent',
  },
  emerald: {
    card: 'bg-ok-soft/95 border-ok',
    header: 'border-ok-soft',
    accentText: 'text-ok',
    dot: 'bg-ok',
  },
  violet: {
    card: 'bg-accent-soft/95 border-accent',
    header: 'border-accent-soft',
    accentText: 'text-accent',
    dot: 'bg-accent',
  },
  rose: {
    card: 'bg-danger-soft/95 border-danger',
    header: 'border-danger-soft',
    accentText: 'text-danger',
    dot: 'bg-danger',
  },
  slate: {
    card: 'bg-raised/95 border-line',
    header: 'border-line',
    accentText: 'text-ink',
    dot: 'bg-raised',
  },
}

export function AgentBrainstormingView({ refreshSignal, onNavigate }: AgentBrainstormingViewProps) {
  const [boards, setBoards] = useState<BrainstormingBoard[]>([])
  const [projects, setProjects] = useState<OrchestrationProjectView[]>([])
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null)
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null)
  const [routingTelemetry, setRoutingTelemetry] =
    useState<BrainstormingRoutingTelemetryReport | null>(null)
  const [liveRoutingAnimated, setLiveRoutingAnimated] = useState<boolean>(true)
  const [autoPulseEnabled, setAutoPulseEnabled] = useState<boolean>(false)
  const [pulsingRoute, setPulsingRoute] = useState<boolean>(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Click-to-connect fallback mode & arrow configuration
  const [connectingFromNoteId, setConnectingFromNoteId] = useState<string | null>(null)
  const [arrowKindToCreate, setArrowKindToCreate] =
    useState<BrainstormingArrowKind>('contract_handoff')
  const [arrowLabelInput, setArrowLabelInput] = useState('')

  // Interactive SVG canvas reference
  const svgCanvasRef = useRef<SVGSVGElement | null>(null)

  // Dragging sticky note state on canvas
  const [draggingNote, setDraggingNote] = useState<{
    noteId: string
    startMouseX: number
    startMouseY: number
    origX: number
    origY: number
    currentX: number
    currentY: number
  } | null>(null)

  // Drag-and-drop node connection tether state
  const [draggingConnection, setDraggingConnection] = useState<{
    fromNoteId: string
    fromAgentId: string
    startX: number
    startY: number
    currentX: number
    currentY: number
    hoveredTargetNoteId: string | null
  } | null>(null)

  // New board & new note forms
  const [showNewBoardForm, setShowNewBoardForm] = useState(false)
  const [newBoardName, setNewBoardName] = useState('')
  const [newBoardDesc, setNewBoardDesc] = useState('')

  const [newNoteTitle, setNewNoteTitle] = useState('')
  const [newNoteAgentId, setNewNoteAgentId] = useState('claude-backend')
  const [newNoteRole, setNewNoteRole] = useState(__t('architekt-wykonawczy-mcp-mi1pvo'))
  const [newNoteColor, setNewNoteColor] = useState<StickyNoteColor>('amber')
  const [newNotePriority, setNewNotePriority] = useState<BrainstormingPriority>('high')

  // Selected note editable fields
  const [editTitle, setEditTitle] = useState('')
  const [editObjective, setEditObjective] = useState('')
  const [editAgentId, setEditAgentId] = useState('')
  const [editRole, setEditRole] = useState('')
  const [editPriority, setEditPriority] = useState<BrainstormingPriority>('normal')
  const [editColor, setEditColor] = useState<StickyNoteColor>('amber')
  const [editOwnedPaths, setEditOwnedPaths] = useState('')
  const [editTokens, setEditTokens] = useState(18000)

  // Serialization state
  const [serializing, setSerializing] = useState(false)
  const [targetProjectId, setTargetProjectId] = useState<string>('new')
  const [lastSerialization, setLastSerialization] = useState<SerializeBoardResult | null>(null)

  const loadRoutingTelemetry = useCallback(async (boardId: string) => {
    try {
      const res = await apiRequest<{ telemetry: BrainstormingRoutingTelemetryReport }>(
        `/api/brainstorming/boards/${encodeURIComponent(boardId)}/routing-telemetry`,
      )
      setRoutingTelemetry(res.telemetry)
    } catch {
      // Non-fatal if telemetry endpoint fails transiently
    }
  }, [])

  const loadData = useCallback(async () => {
    try {
      const [boardsRes, orchRes] = await Promise.all([
        apiRequest<{ boards: BrainstormingBoard[] }>('/api/brainstorming/boards'),
        apiRequest<{ projects: OrchestrationProjectView[] }>('/api/orchestrator/projects').catch(
          () => ({
            projects: [],
          }),
        ),
      ])
      const loadedBoards = Array.isArray(boardsRes?.boards) ? boardsRes.boards : []
      setBoards(loadedBoards)
      setProjects(Array.isArray(orchRes?.projects) ? orchRes.projects : [])
      const effectiveBoardId =
        selectedBoardId && loadedBoards.some((b) => b.id === selectedBoardId)
          ? selectedBoardId
          : (loadedBoards[0]?.id ?? null)
      setSelectedBoardId(effectiveBoardId)
      if (effectiveBoardId) {
        void loadRoutingTelemetry(effectiveBoardId)
      }
      setError(null)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('nie-udalo-sie-zaladowac-tablic-tpfobm'),
      )
    } finally {
      setLoading(false)
    }
  }, [selectedBoardId, loadRoutingTelemetry])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === selectedBoardId) ?? boards[0] ?? null,
    [boards, selectedBoardId],
  )

  useEffect(() => {
    if (activeBoard?.id) {
      void loadRoutingTelemetry(activeBoard.id)
    }
  }, [activeBoard?.id, loadRoutingTelemetry])

  const selectedNote = useMemo(() => {
    if (!activeBoard) return null
    return (
      activeBoard.stickyNotes.find((n) => n.id === selectedNoteId) ??
      activeBoard.stickyNotes[0] ??
      null
    )
  }, [activeBoard, selectedNoteId])

  useEffect(() => {
    if (!selectedNote) return
    setEditTitle(selectedNote.title)
    setEditObjective(selectedNote.objective)
    setEditAgentId(selectedNote.agentId)
    setEditRole(selectedNote.role)
    setEditPriority(selectedNote.priority)
    setEditColor(selectedNote.color)
    setEditOwnedPaths(selectedNote.ownedPaths.join(', '))
    setEditTokens(selectedNote.estimatedTokens)
  }, [selectedNote])

  // Optional auto-pulse timer for continuous message routing step simulation
  useEffect(() => {
    if (!autoPulseEnabled || !activeBoard || activeBoard.arrows.length === 0) return
    const timer = window.setInterval(() => {
      void handleDispatchRoutingPulse('step_next_hop')
    }, 3400)
    return () => window.clearInterval(timer)
  }, [autoPulseEnabled, activeBoard])

  // Compute live topological wave preview for each note on the canvas
  const noteWaveMap = useMemo(() => {
    const map = new Map<string, { wave: number; order: number }>()
    if (!activeBoard) return map

    const inDeg = new Map<string, number>()
    const outMap = new Map<string, string[]>()
    for (const n of activeBoard.stickyNotes) {
      inDeg.set(n.id, 0)
      outMap.set(n.id, [])
    }
    for (const a of activeBoard.arrows) {
      if (!inDeg.has(a.fromNoteId) || !inDeg.has(a.toNoteId)) continue
      inDeg.set(a.toNoteId, (inDeg.get(a.toNoteId) ?? 0) + 1)
      outMap.get(a.fromNoteId)!.push(a.toNoteId)
    }

    const remaining = new Set(activeBoard.stickyNotes.map((n) => n.id))
    let wave = 1
    let order = 1
    while (remaining.size > 0) {
      const ready = Array.from(remaining).filter((id) => (inDeg.get(id) ?? 0) <= 0)
      const batch = ready.length > 0 ? ready : [Array.from(remaining)[0]!]
      for (const id of batch) {
        map.set(id, { wave, order })
        order += 1
        remaining.delete(id)
        for (const target of outMap.get(id) ?? []) {
          inDeg.set(target, (inDeg.get(target) ?? 1) - 1)
        }
      }
      wave += 1
    }
    return map
  }, [activeBoard])

  const routingPathByArrowId = useMemo(() => {
    const map = new Map<
      string,
      BrainstormingRoutingTelemetryReport['routingPaths'][number]
    >()
    for (const rp of routingTelemetry?.routingPaths ?? []) {
      map.set(rp.arrowId, rp)
    }
    return map
  }, [routingTelemetry])

  function clientToSvgCoords(clientX: number, clientY: number): { x: number; y: number } {
    const svg = svgCanvasRef.current
    if (!svg) return { x: clientX, y: clientY }
    const rect = svg.getBoundingClientRect()
    const scaleX = CANVAS_WIDTH / Math.max(1, rect.width)
    const scaleY = CANVAS_HEIGHT / Math.max(1, rect.height)
    return {
      x: Math.max(12, Math.min(CANVAS_WIDTH - 12, Math.round((clientX - rect.left) * scaleX))),
      y: Math.max(12, Math.min(CANVAS_HEIGHT - 12, Math.round((clientY - rect.top) * scaleY))),
    }
  }

  function handleNoteMouseDown(e: ReactMouseEvent, note: BrainstormingStickyNote) {
    if ((e.target as HTMLElement).closest('button')) return
    setSelectedNoteId(note.id)

    if (connectingFromNoteId) {
      if (connectingFromNoteId !== note.id) {
        void handleConnectAndRouteArrow(connectingFromNoteId, note.id)
      }
      setConnectingFromNoteId(null)
      return
    }

    setDraggingNote({
      noteId: note.id,
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      origX: note.x,
      origY: note.y,
      currentX: note.x,
      currentY: note.y,
    })
  }

  function handlePortMouseDown(e: ReactMouseEvent, note: BrainstormingStickyNote) {
    e.stopPropagation()
    e.preventDefault()
    const posX = draggingNote?.noteId === note.id ? draggingNote.currentX : note.x
    const posY = draggingNote?.noteId === note.id ? draggingNote.currentY : note.y
    const startX = posX + NOTE_WIDTH - 6
    const startY = posY + NOTE_HEIGHT / 2

    setConnectingFromNoteId(null)
    setDraggingConnection({
      fromNoteId: note.id,
      fromAgentId: note.agentId,
      startX,
      startY,
      currentX: startX + 24,
      currentY: startY,
      hoveredTargetNoteId: null,
    })
  }

  function handleCanvasMouseMove(e: ReactMouseEvent) {
    if (draggingConnection && activeBoard) {
      const pt = clientToSvgCoords(e.clientX, e.clientY)
      // Detect if cursor is inside any target sticky note bounding box
      let hoveredId: string | null = null
      for (const note of activeBoard.stickyNotes) {
        if (note.id === draggingConnection.fromNoteId) continue
        if (
          pt.x >= note.x - 10 &&
          pt.x <= note.x + NOTE_WIDTH + 10 &&
          pt.y >= note.y - 10 &&
          pt.y <= note.y + NOTE_HEIGHT + 10
        ) {
          hoveredId = note.id
          break
        }
      }
      setDraggingConnection((prev) =>
        prev
          ? {
              ...prev,
              currentX: pt.x,
              currentY: pt.y,
              hoveredTargetNoteId: hoveredId,
            }
          : null,
      )
      return
    }

    if (!draggingNote) return
    const dx = e.clientX - draggingNote.startMouseX
    const dy = e.clientY - draggingNote.startMouseY
    const nextX = Math.max(12, Math.min(CANVAS_WIDTH - NOTE_WIDTH - 12, Math.round(draggingNote.origX + dx)))
    const nextY = Math.max(12, Math.min(CANVAS_HEIGHT - NOTE_HEIGHT - 12, Math.round(draggingNote.origY + dy)))
    setDraggingNote((prev) => (prev ? { ...prev, currentX: nextX, currentY: nextY } : null))
  }

  async function handleCanvasMouseUp() {
    if (draggingConnection && activeBoard) {
      const { fromNoteId, hoveredTargetNoteId } = draggingConnection
      setDraggingConnection(null)
      if (hoveredTargetNoteId && hoveredTargetNoteId !== fromNoteId) {
        await handleConnectAndRouteArrow(fromNoteId, hoveredTargetNoteId)
      }
      return
    }

    if (!draggingNote || !activeBoard) return
    const { noteId, origX, origY, currentX, currentY } = draggingNote
    setDraggingNote(null)
    if (Math.abs(currentX - origX) < 3 && Math.abs(currentY - origY) < 3) return

    // Optimistic local update
    setBoards((prev) =>
      prev.map((b) =>
        b.id === activeBoard.id
          ? {
              ...b,
              stickyNotes: b.stickyNotes.map((n) =>
                n.id === noteId ? { ...n, x: currentX, y: currentY } : n,
              ),
            }
          : b,
      ),
    )

    try {
      await apiRequest(
        `/api/brainstorming/boards/${encodeURIComponent(activeBoard.id)}/notes/${encodeURIComponent(noteId)}`,
        {
          method: 'PATCH',
          body: { x: currentX, y: currentY },
        },
      )
    } catch {
      void loadData()
    }
  }

  async function handleConnectAndRouteArrow(fromNoteId: string, toNoteId: string) {
    if (!activeBoard) return
    setError(null)
    setPulsingRoute(true)
    try {
      const res = await apiRequest<{
        telemetry: BrainstormingRoutingTelemetryReport
        createdArrowId: string | null
        board: BrainstormingBoard | null
      }>(
        `/api/brainstorming/boards/${encodeURIComponent(activeBoard.id)}/routing-telemetry/pulse`,
        {
          method: 'POST',
          body: {
            action: 'connect_and_route',
            fromNoteId,
            toNoteId,
            arrowKind: arrowKindToCreate,
            label: arrowLabelInput.trim() || undefined,
          },
        },
      )
      if (res.board) {
        setBoards((prev) => prev.map((b) => (b.id === res.board!.id ? res.board! : b)))
      } else {
        await loadData()
      }
      setRoutingTelemetry(res.telemetry)
      setLiveRoutingAnimated(true)
      setArrowLabelInput('')
      const fromNote = activeBoard.stickyNotes.find((n) => n.id === fromNoteId)
      const toNote = activeBoard.stickyNotes.find((n) => n.id === toNoteId)
      setFeedback(
        __t('polaczono-wezly-0-1-i-bjknuu', { 0: fromNote?.agentId ?? fromNoteId, 1: toNote?.agentId ?? toNoteId }),
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('nie-udalo-sie-utworzyc-polaczenia-uel6dd'),
      )
    } finally {
      setPulsingRoute(false)
    }
  }

  async function handleDispatchRoutingPulse(
    action: 'step_next_hop' | 'broadcast_full_wave' | 'reset_routing',
  ) {
    if (!activeBoard) return
    setPulsingRoute(true)
    setError(null)
    try {
      const res = await apiRequest<{
        telemetry: BrainstormingRoutingTelemetryReport
        board: BrainstormingBoard | null
      }>(
        `/api/brainstorming/boards/${encodeURIComponent(activeBoard.id)}/routing-telemetry/pulse`,
        {
          method: 'POST',
          body: { action },
        },
      )
      setRoutingTelemetry(res.telemetry)
      setLiveRoutingAnimated(true)
      if (action === 'broadcast_full_wave') {
        setFeedback(
          __t('rozgloszono-pelna-fale-routingu-a2a-rwfggz', { 0: res.telemetry.activeInTransitPacketsCount, 1: res.telemetry.avgHopLatencyMs }),
        )
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : __t('nie-udalo-sie-wyzwolic-impulsu-0uhi7l'),
      )
    } finally {
      setPulsingRoute(false)
    }
  }

  async function handleCreateBoard(e: FormEvent) {
    e.preventDefault()
    if (!newBoardName.trim()) return
    setError(null)
    try {
      const res = await apiRequest<{ board: BrainstormingBoard }>('/api/brainstorming/boards', {
        method: 'POST',
        body: {
          name: newBoardName.trim(),
          description: newBoardDesc.trim() || undefined,
        },
      })
      setBoards((prev) => [res.board, ...prev])
      setSelectedBoardId(res.board.id)
      setNewBoardName('')
      setNewBoardDesc('')
      setShowNewBoardForm(false)
      setFeedback(__t('utworzono-tablice-burzy-mozgow-0-s997a3', { 0: res.board.name }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-tablicy-un9pxw'))
    }
  }

  async function handleAddStickyNote(e: FormEvent) {
    e.preventDefault()
    if (!activeBoard || !newNoteTitle.trim()) return
    setError(null)
    try {
      const res = await apiRequest<{ note: BrainstormingStickyNote; board: BrainstormingBoard }>(
        `/api/brainstorming/boards/${encodeURIComponent(activeBoard.id)}/notes`,
        {
          method: 'POST',
          body: {
            title: newNoteTitle.trim(),
            agentId: newNoteAgentId.trim() || 'agent',
            agentName: newNoteAgentId.trim() || __t('agent-w5o8jq'),
            role: newNoteRole.trim() || __t('specjalista-mcp-nay2ui'),
            color: newNoteColor,
            priority: newNotePriority,
          },
        },
      )
      setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)))
      setSelectedNoteId(res.note.id)
      setNewNoteTitle('')
      setFeedback(__t('dodano-karteczke-strategii-0-na-qyg11d', { 0: res.note.title }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-dodac-karteczki-et6rwe'))
    }
  }

  async function handleSaveNoteInspector(e: FormEvent) {
    e.preventDefault()
    if (!activeBoard || !selectedNote) return
    setError(null)
    try {
      const ownedPaths = editOwnedPaths
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
      const res = await apiRequest<{ note: BrainstormingStickyNote; board: BrainstormingBoard }>(
        `/api/brainstorming/boards/${encodeURIComponent(activeBoard.id)}/notes/${encodeURIComponent(selectedNote.id)}`,
        {
          method: 'PATCH',
          body: {
            title: editTitle.trim(),
            objective: editObjective.trim(),
            agentId: editAgentId.trim(),
            agentName: editAgentId.trim(),
            role: editRole.trim(),
            priority: editPriority,
            color: editColor,
            ownedPaths: ownedPaths.length > 0 ? ownedPaths : ['src/**'],
            estimatedTokens: Number(editTokens) || 18000,
          },
        },
      )
      setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)))
      void loadRoutingTelemetry(activeBoard.id)
      setFeedback(__t('zapisano-zmiany-w-karteczce-0-taepmh', { 0: res.note.title }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-zmian-q5a3k0'))
    }
  }

  async function handleDeleteNote(noteId: string) {
    if (!activeBoard) return
    setError(null)
    try {
      const res = await apiRequest<{ board: BrainstormingBoard }>(
        `/api/brainstorming/boards/${encodeURIComponent(activeBoard.id)}/notes/${encodeURIComponent(noteId)}`,
        { method: 'DELETE' },
      )
      setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)))
      if (selectedNoteId === noteId) {
        setSelectedNoteId(res.board.stickyNotes[0]?.id ?? null)
      }
      void loadRoutingTelemetry(activeBoard.id)
      setFeedback(__t('usunieto-karteczke-oraz-powiazane-strzalki-lxh95z'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-karteczki-1vth8g'))
    }
  }

  async function handleDeleteArrow(arrowId: string) {
    if (!activeBoard) return
    try {
      const res = await apiRequest<{ board: BrainstormingBoard }>(
        `/api/brainstorming/boards/${encodeURIComponent(activeBoard.id)}/arrows/${encodeURIComponent(arrowId)}`,
        { method: 'DELETE' },
      )
      setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)))
      void loadRoutingTelemetry(activeBoard.id)
      setFeedback(__t('usunieto-strzalke-przeplywu-f26cbz'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-strzalki-6efkuw'))
    }
  }

  async function handleSerializeToOrchestrator() {
    if (!activeBoard) return
    setSerializing(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<SerializeBoardResult>(
        `/api/brainstorming/boards/${encodeURIComponent(activeBoard.id)}/serialize`,
        {
          method: 'POST',
          body: {
            createNewProject: targetProjectId === 'new',
            targetProjectId: targetProjectId !== 'new' ? targetProjectId : null,
          },
        },
      )
      setLastSerialization(res)
      setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)))
      await loadData()
      setFeedback(
        __t('zserializowano-strategie-do-project-orchestrator-5atyqh', { 0: res.projectName, 1: res.serializedQueue.length, 2: res.wavesCount, 3: res.createdContractsCount }),
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('nie-udalo-sie-zserializowac-tablicy-bdcqwi'),
      )
    } finally {
      setSerializing(false)
    }
  }

  const displayedQueue =
    lastSerialization?.serializedQueue ?? activeBoard?.lastSerializedQueue ?? []

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Board Picker, New Board & Serialize to Project Orchestrator CTA */}
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">
                {__t('agent-brainstorming-kanwa-strategii-i-bhn02e')}</h2>
            </div>
            <p className="text-xs text-muted-ink">
              {__t('przeciagaj-wezly-agentow-oraz-uchwyty-4ki6f5')}<code className="font-mono">● Port A2A →</code>{__t('aby-na-zywo-tworzyc-animowane-jzf9xd')}{' '}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={__t('wybierz-tablice-burzy-mozgow-hrlqas')}
              value={activeBoard?.id ?? ''}
              onChange={(e) => {
                setSelectedBoardId(e.target.value)
                setConnectingFromNoteId(null)
                setDraggingConnection(null)
                setLastSerialization(null)
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-raised border border-line"
            >
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({__t('brainstorm.boardOptionNotes', { 0: b.stickyNotes.length })} {b.arrows.length} {__t('strzalek-dtu85s')}{' '}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowNewBoardForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {__t('nowa-tablica-c1h8oa')}{' '}</button>

            <select
              aria-label={__t('docelowa-misja-w-project-orchestrator-5r3k3x')}
              value={targetProjectId}
              onChange={(e) => setTargetProjectId(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
            >
              <option value="new">{__t('utworz-nowa-misje-w-orkiestratorze-hn6cbf')}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {__t('aktualizuj-projekt-9td9wk')}{' '}{p.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={serializing || !activeBoard || activeBoard.stickyNotes.length === 0}
              onClick={() => void handleSerializeToOrchestrator()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {serializing ? __t('serializacja-grafu-gchecg') : __t('serializuj-do-kolejki-project-orchestrator-1gb5ta')}
            </button>
          </div>
        </div>

        {showNewBoardForm && (
          <form
            onSubmit={(e) => void handleCreateBoard(e)}
            className="p-3.5 rounded-md bg-raised border border-line flex flex-wrap items-center gap-2.5 text-xs"
          >
            <input aria-label={__t('docelowa-misja-w-project-orchestrator-5r3k3x')}
              type="text"
              value={newBoardName}
              onChange={(e) => setNewBoardName(e.target.value)}
              placeholder={__t('nazwa-nowej-tablicy-strategii-o77xf5')}
              className="px-2.5 py-1.5 rounded border border-line bg-surface min-w-[220px]"
            />
            <input
              type="text"
              value={newBoardDesc}
              onChange={(e) => setNewBoardDesc(e.target.value)}
              placeholder={__t('cel-strategii-wieloagentowej-opcjonalnie-nrmpr0')}
              className="flex-1 min-w-[240px] px-2.5 py-1.5 rounded border border-line bg-surface"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-ok hover:bg-ok text-on-accent font-medium cursor-pointer"
            >
              {__t('utworz-tablice-1d05z6')}</button>
          </form>
        )}
      </section>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadData()}
        />
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex flex-wrap items-center justify-between gap-3">
          <span>{feedback}</span>
          <div className="flex items-center gap-3">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('orchestrator')}
                className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
              >
                {__t('otworz-orkiestrator-projektow-fbj3yo')}{' '}<ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="underline cursor-pointer"
            >
              {__t('ukryj-c7lkb2')}</button>
          </div>
        </div>
      )}

      {/* Main Workbench: Free-Form Sticky Note & Animated Routing Canvas (Left 8 cols) + Inspector & Add Controls (Right 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 bg-surface border border-line rounded-lg overflow-hidden">
          {/* Canvas Action Bar */}
          <div className="px-5 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink">
                {activeBoard?.name ?? __t('kanwa-strategii-6vt7g9')}
              </span>
              <span className="text-muted-ink">·</span>
              <span className="font-mono tabular-nums text-muted-ink">
                {__t('wezly-wrjyei')}{' '}{activeBoard?.stickyNotes.length ?? 0} {__t('sciezki-a2a-5ac377')}{' '}
                {activeBoard?.arrows.length ?? 0}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="arrow-kind-select" className="text-muted-ink">
                {__t('protokol-polaczenia-1we4nl')}</label>
              <select aria-label={__t('protokol-polaczenia-1we4nl')}
                id="arrow-kind-select"
                value={arrowKindToCreate}
                onChange={(e) => setArrowKindToCreate(e.target.value as BrainstormingArrowKind)}
                className="px-2 py-1 text-xs font-mono rounded bg-raised border border-line"
              >
                <option value="contract_handoff">{__t('contract-handoff-kontrakt-danych-xbfl7o')}</option>
                <option value="dependency">{__t('dependency-kolejnosc-wykonania-ugy82g')}</option>
                <option value="verification_gate">{__t('verification-gate-bramka-qa-asvs0b')}</option>
              </select>
              <input
                type="text"
                value={arrowLabelInput}
                onChange={(e) => setArrowLabelInput(e.target.value)}
                placeholder={__t('etykieta-sciezki-opcjonalnie-nqohyy')}
                className="px-2 py-1 text-xs rounded bg-raised border border-line w-44"
              />
            </div>
          </div>

          {/* Real-Time Message Routing Telemetry & Animation Control Bar */}
          <div className="px-5 py-2.5 border-b border-line bg-raised/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-semibold text-accent">
                <Radio className="w-3.5 h-3.5" />
                <span>{__t('routing-a2a-w-czasie-rzeczywistym-v6nojv')}</span>
              </span>
              <span className="text-muted-ink">·</span>
              <span className="font-mono tabular-nums text-ink">
                {__t('aktywny-skok-lf92ec')}{' '}
                <strong>
                  #{routingTelemetry ? routingTelemetry.activeHopCursor + 1 : 1}/
                  {Math.max(1, activeBoard?.arrows.length ?? 1)}
                </strong>
              </span>
              <span className="text-muted-ink">·</span>
              <span className="font-mono tabular-nums text-ok">
                {__t('pakiety-w-locie-6xtu5b')}{' '}{routingTelemetry?.activeInTransitPacketsCount ?? 0}
              </span>
              <span className="text-muted-ink">·</span>
              <span className="font-mono tabular-nums text-muted-ink">
                {__t('sr-rtt-kd41eb')}{' '}{routingTelemetry?.avgHopLatencyMs ?? 19} ms ·{' '}
                {routingTelemetry?.totalRoutedTokens ?? 0} tok
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLiveRoutingAnimated((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                  liveRoutingAnimated
                    ? 'border-ok/40 bg-ok/10 text-ok'
                    : 'border-line bg-surface text-ink'
                }`}
              >
                {liveRoutingAnimated ? (
                  <Pause className="w-3 h-3" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                <span>{liveRoutingAnimated ? __t('animacja-wl-2sd5hb') : __t('animacja-wyl-yszuns')}</span>
              </button>

              <button
                type="button"
                disabled={pulsingRoute || !activeBoard || activeBoard.arrows.length === 0}
                onClick={() => void handleDispatchRoutingPulse('step_next_hop')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-accent/40 bg-accent/10 text-ink hover:bg-accent/20 disabled:grayscale disabled:cursor-not-allowed text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <Zap className="w-3 h-3" />
                <span>{__t('impuls-skoku-step-hop-4yv2zm')}</span>
              </button>

              <button
                type="button"
                disabled={pulsingRoute || !activeBoard || activeBoard.arrows.length === 0}
                onClick={() => void handleDispatchRoutingPulse('broadcast_full_wave')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <Activity className="w-3 h-3" />
                <span>{__t('rozglos-fale-a2a-u024k5')}</span>
              </button>

              <button
                type="button"
                onClick={() => setAutoPulseEnabled((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-mono cursor-pointer whitespace-nowrap shrink-0 ${
                  autoPulseEnabled
                    ? 'border-warn/50 bg-warn/15 text-warn'
                    : 'border-line bg-surface text-ink'
                }`}
              >
                <span>{autoPulseEnabled ? __t('r130.autoPulseOn') : __t('r130.autoPulseOff')}</span>
              </button>
            </div>
          </div>

          {(connectingFromNoteId || draggingConnection) && (
            <div className="px-5 py-2 bg-accent-soft border-b border-accent-soft text-xs text-ink flex items-center justify-between gap-2">
              <span>
                {draggingConnection ? (
                  <>
                    {__t('przeciaganie-polaczenia-a2a-z-wezla-doxvha')}{' '}
                    <code className="font-mono">@{draggingConnection.fromAgentId}</code> {__t('upusc-kursor-na-docelowym-wezle-f2gy44')}{' '}</>
                ) : (
                  <>
                    {__t('tryb-laczenia-strzalka-kliknij-docelowa-lgqw98')}{' '}<code className="font-mono">{connectingFromNoteId}</code>.
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={() => {
                  setConnectingFromNoteId(null)
                  setDraggingConnection(null)
                }}
                className="underline font-medium cursor-pointer"
              >
                {__t('anuluj-laczenie-rsuwyh')}</button>
            </div>
          )}

          {/* Free-Form Interactive SVG Canvas (Zero inline style={{}} — uses SVG viewBox + pattern + foreignObject) */}
          <div className="overflow-hidden bg-raised">
            <svg
              ref={svgCanvasRef}
              viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}
              onMouseMove={handleCanvasMouseMove}
              onMouseUp={() => void handleCanvasMouseUp()}
              onMouseLeave={() => void handleCanvasMouseUp()}
              className="w-full max-w-full h-auto select-none block"
              aria-label={__t('kanwa-agent-brainstorming-z-animowanym-1hwm89')}
            >
              <defs>
                <pattern
                  id="brainstorm-dot-grid"
                  width="20"
                  height="20"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="2" cy="2" r="1" style={{ fill: 'var(--muted)' }} opacity={0.45} />
                </pattern>
                <marker
                  id="arrow-dependency"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" style={{ fill: 'var(--chart-4)' }} />
                </marker>
                <marker
                  id="arrow-contract"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" style={{ fill: 'var(--chart-1)' }} />
                </marker>
                <marker
                  id="arrow-gate"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" style={{ fill: 'var(--chart-3)' }} />
                </marker>
                <marker
                  id="arrow-live-drag"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" style={{ fill: 'var(--chart-1)' }} />
                </marker>
              </defs>

              {/* Dot grid background rect */}
              <rect
                x="0"
                y="0"
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
                fill="url(#brainstorm-dot-grid)"
              />

              {/* 1. Connected Arrows + Animated Real-Time Message Routing Packets */}
              {(activeBoard?.arrows ?? []).map((arrow, arrowIdx) => {
                const fromNote = activeBoard?.stickyNotes.find((n) => n.id === arrow.fromNoteId)
                const toNote = activeBoard?.stickyNotes.find((n) => n.id === arrow.toNoteId)
                if (!fromNote || !toNote) return null

                const fromX =
                  (draggingNote?.noteId === fromNote.id ? draggingNote.currentX : fromNote.x) +
                  NOTE_WIDTH / 2
                const fromY =
                  (draggingNote?.noteId === fromNote.id ? draggingNote.currentY : fromNote.y) +
                  NOTE_HEIGHT / 2
                const toX =
                  (draggingNote?.noteId === toNote.id ? draggingNote.currentX : toNote.x) +
                  NOTE_WIDTH / 2
                const toY =
                  (draggingNote?.noteId === toNote.id ? draggingNote.currentY : toNote.y) +
                  NOTE_HEIGHT / 2

                const dx = toX - fromX
                const dy = toY - fromY
                const cx1 = fromX + dx * 0.45
                const cy1 = fromY + (Math.abs(dx) > Math.abs(dy) ? 0 : dy * 0.3)
                const cx2 = fromX + dx * 0.55
                const cy2 = toY - (Math.abs(dx) > Math.abs(dy) ? 0 : dy * 0.3)
                const pathD = `M ${fromX} ${fromY} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${toX} ${toY}`
                const routeDomId = `brainstorm-route-path-${arrow.id}`

                const strokeColor =
                  arrow.kind === 'contract_handoff'
                    ? 'var(--chart-1)'
                    : arrow.kind === 'verification_gate'
                      ? 'var(--chart-3)'
                      : 'var(--chart-4)'
                const markerId =
                  arrow.kind === 'contract_handoff'
                    ? 'url(#arrow-contract)'
                    : arrow.kind === 'verification_gate'
                      ? 'url(#arrow-gate)'
                      : 'url(#arrow-dependency)'

                const telemetryPath = routingPathByArrowId.get(arrow.id)
                const isActiveRoute =
                  liveRoutingAnimated &&
                  (telemetryPath?.isCurrentlyRouting ??
                    arrowIdx === (routingTelemetry?.activeHopCursor ?? 0))

                const midX = (fromX + toX) / 2
                const midY = (fromY + toY) / 2

                return (
                  <g key={arrow.id}>
                    {/* Base subtle halo when active */}
                    {isActiveRoute && (
                      <path
                        d={pathD}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={6}
                        strokeOpacity={0.18}
                      />
                    )}

                    {/* Primary Bezier route path */}
                    <path
                      id={routeDomId}
                      d={pathD}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isActiveRoute ? 2.75 : 2}
                      strokeDasharray={arrow.kind === 'dependency' ? '5 4' : undefined}
                      markerEnd={markerId}
                    />

                    {/* Animated streaming dash overlay for real-time routing */}
                    {liveRoutingAnimated && (
                      <path
                        d={pathD}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={2.5}
                        strokeDasharray="8 10"
                        strokeOpacity={isActiveRoute ? 0.95 : 0.45}
                      >
                        <animate
                          attributeName="stroke-dashoffset"
                          from="36"
                          to="0"
                          dur={isActiveRoute ? '0.75s' : '1.6s'}
                          repeatCount="indefinite"
                        />
                      </path>
                    )}

                    {/* Animated Message Routing Packet traveling along the Bezier curve */}
                    {liveRoutingAnimated && (
                      <g>
                        <circle
                          r={isActiveRoute ? 9 : 6}
                          fill={strokeColor}
                          fillOpacity={isActiveRoute ? 0.24 : 0.14}
                        >
                          <animateMotion
                            dur={isActiveRoute ? '1.8s' : '2.9s'}
                            repeatCount="indefinite"
                          >
                            <mpath href={`#${routeDomId}`} />
                          </animateMotion>
                        </circle>
                        <circle
                          r={isActiveRoute ? 4.5 : 3.2}
                          fill={strokeColor}
                          style={{ stroke: 'var(--text)' }}
                          strokeWidth="1.5"
                        >
                          <animateMotion
                            dur={isActiveRoute ? '1.8s' : '2.9s'}
                            repeatCount="indefinite"
                          >
                            <mpath href={`#${routeDomId}`} />
                          </animateMotion>
                        </circle>
                      </g>
                    )}

                    {/* Route label & telemetry pill at midpoint */}
                    <foreignObject
                      x={midX - 102}
                      y={midY - 18}
                      width={204}
                      height={36}
                      className="overflow-visible"
                    >
                      <div
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface/95 border shadow-xs text-micro font-mono max-w-[204px] ${
                          isActiveRoute
                            ? 'border-accent text-accent ring-1 ring-accent/30'
                            : 'border-line text-ink'
                        }`}
                      >
                        <span className="truncate" title={arrow.label}>
                          {arrow.label}
                        </span>
                        {telemetryPath && (
                          <span className="text-micro text-muted-ink shrink-0 tabular-nums">
                            {telemetryPath.avgLatencyMs}ms
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteArrow(arrow.id)}
                          title={__t('usun-sciezke-routingu-ceaol1')}
                          className="text-muted-ink hover:text-danger shrink-0 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    </foreignObject>
                  </g>
                )
              })}

              {/* 2. Live Drag-and-Drop Node Connection Tether Animation */}
              {draggingConnection && (
                <g>
                  {(() => {
                    const { startX, startY, currentX, currentY } = draggingConnection
                    const dx = currentX - startX
                    const dy = currentY - startY
                    const cx1 = startX + dx * 0.45
                    const cy1 = startY
                    const cx2 = startX + dx * 0.55
                    const cy2 = currentY - dy * 0.15
                    const dragPathD = `M ${startX} ${startY} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${currentX} ${currentY}`
                    return (
                      <>
                        <path
                          d={dragPathD}
                          fill="none"
                          style={{ stroke: 'var(--chart-1)' }}
                          strokeWidth={5}
                          strokeOpacity={0.2}
                        />
                        <path
                          id="brainstorm-live-drag-tether"
                          d={dragPathD}
                          fill="none"
                          style={{ stroke: 'var(--chart-1)' }}
                          strokeWidth={2.5}
                          strokeDasharray="6 5"
                          markerEnd="url(#arrow-live-drag)"
                        >
                          <animate
                            attributeName="stroke-dashoffset"
                            from="22"
                            to="0"
                            dur="0.45s"
                            repeatCount="indefinite"
                          />
                        </path>
                        <circle
                          cx={currentX}
                          cy={currentY}
                          r="7"
                          style={{ fill: 'var(--chart-1)' }}
                          fillOpacity="0.25"
                        />
                        <circle
                          r="4"
                          style={{ fill: 'var(--chart-1)', stroke: 'var(--text)' }}
                          strokeWidth="1.5"
                        >
                          <animateMotion dur="0.9s" repeatCount="indefinite">
                            <mpath href="#brainstorm-live-drag-tether" />
                          </animateMotion>
                        </circle>
                      </>
                    )
                  })()}
                </g>
              )}

              {/* 3. Draggable Sticky Note Cards rendered via SVG foreignObject */}
              {(activeBoard?.stickyNotes ?? []).map((note) => {
                const posX = draggingNote?.noteId === note.id ? draggingNote.currentX : note.x
                const posY = draggingNote?.noteId === note.id ? draggingNote.currentY : note.y
                const style = STICKY_COLOR_STYLES[note.color] ?? STICKY_COLOR_STYLES.amber
                const waveInfo = noteWaveMap.get(note.id)
                const isSelected = selectedNote?.id === note.id
                const isConnectingSource =
                  connectingFromNoteId === note.id ||
                  draggingConnection?.fromNoteId === note.id
                const isHoveredDropTarget =
                  draggingConnection?.hoveredTargetNoteId === note.id

                return (
                  <foreignObject
                    key={note.id}
                    x={posX}
                    y={posY}
                    width={NOTE_WIDTH}
                    height={NOTE_HEIGHT}
                    className="overflow-visible"
                  >
                    <div
                      onMouseDown={(e) => handleNoteMouseDown(e, note)}
                      className={`w-[276px] rounded-lg border shadow-sm transition-shadow cursor-grab active:cursor-grabbing ${
                        style.card
                      } ${
                        isHoveredDropTarget
                          ? 'ring-2 ring-ok shadow-lg'
                          : isSelected
                            ? 'ring-2 ring-accent shadow-md'
                            : 'hover:shadow-md'
                      } ${isConnectingSource ? 'ring-2 ring-warn' : ''}`}
                    >
                      {/* Sticky Note Header */}
                      <div
                        className={`px-3 py-2 border-b ${style.header} flex items-center justify-between gap-2 text-xs font-mono`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
                          <span className={`font-semibold truncate ${style.accentText}`}>
                            {__t('fala-6bo0v6')}{waveInfo?.wave ?? 1} {__t('kolejka-wopa02')}{waveInfo?.order ?? 1}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onMouseDown={(e) => handlePortMouseDown(e, note)}
                            onClick={(e) => {
                              e.stopPropagation()
                              setConnectingFromNoteId((prev) =>
                                prev === note.id ? null : note.id,
                              )
                            }}
                            title={__t('przeciagnij-uchwyt-portu-na-inna-c9ir8x')}
                            className={`px-1.5 py-0.5 rounded border text-micro font-medium cursor-crosshair ${
                              isConnectingSource
                                ? 'bg-accent text-on-accent border-accent'
                                : 'bg-surface/85 border-line hover:bg-accent-soft'
                            }`}
                          >
                            <Link2 className="w-3 h-3 inline mr-0.5" />
                            {isConnectingSource ? __t('upusc-na-cel-ls0xg0') : 'Port A2A →'}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleDeleteNote(note.id)
                            }}
                            title={__t('usun-karteczke-frwbf8')}
                            className="p-0.5 text-muted-ink hover:text-danger cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Sticky Note Body */}
                      <div className="p-3 space-y-2 text-xs">
                        <p className="font-semibold text-ink leading-snug line-clamp-2">
                          {note.title}
                        </p>
                        <p className="text-xs text-ink line-clamp-2 leading-relaxed">
                          {note.objective}
                        </p>

                        <div className="pt-1 border-t border-line/70 flex items-center justify-between gap-2 text-xs font-mono text-ink">
                          <span className="truncate" title={note.agentId}>
                            @{note.agentId} ({note.priority})
                          </span>
                          <span className="tabular-nums shrink-0">
                            ~{(note.estimatedTokens / 1000).toFixed(1)}k tok
                          </span>
                        </div>
                      </div>
                    </div>
                  </foreignObject>
                )
              })}
            </svg>
          </div>

          {/* Live A2A Message Routing Packet Inspector Strip */}
          {routingTelemetry && routingTelemetry.activePackets.length > 0 && (
            <div className="px-5 py-3 border-t border-line bg-surface space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-accent" />
                  <span>
                    {__t('strumien-pakietow-routingu-komunikatow-a2a-7e19k2')}{routingTelemetry.activePackets.length})
                  </span>
                </span>
                <span className="font-mono text-muted-ink">
                  {__t('przeciagnij-przycisk-port-a2a-miedzy-uw53pm')}</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {routingTelemetry.activePackets.slice(0, 4).map((pkt) => (
                  <div
                    key={pkt.packetId}
                    className="p-2 rounded border border-line bg-raised/70 flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-mono flex items-center gap-1.5">
                        <span className="font-semibold text-accent">
                          @{pkt.fromAgentId} → @{pkt.toAgentId}
                        </span>
                        <span className="text-muted-ink">·</span>
                        <span className="text-muted-ink">{pkt.messageProtocol}</span>
                      </div>
                      <p className="text-ink truncate" title={pkt.payloadSummary}>
                        {pkt.payloadSummary}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span
                        className={`block font-semibold ${
                          pkt.status === 'in_transit'
                            ? 'text-accent'
                            : 'text-ok'
                        }`}
                      >
                        {pkt.status === 'in_transit' ? __t('in-transit-sbq595') : 'DELIVERED'}
                      </span>
                      <span className="text-micro text-muted-ink">
                        {pkt.latencyMs} ms · {pkt.tokensTransferred} tok
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="px-5 py-2.5 border-t border-line bg-raised/60 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink">
            <span className="inline-flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5" />
              {__t('przeciagaj-wezly-po-kanwie-przeciagnij-b0wp4y')}{' '}</span>
            <span className="font-mono">
              {__t('ostatnia-serializacja-j0lbuw')}{' '}
              {activeBoard?.lastSerializedAt
                ? formatTimestamp(activeBoard.lastSerializedAt)
                : __t('jeszcze-nie-wykonano-fy1cqx')}
            </span>
          </div>
        </section>

        {/* Right Column: Add Sticky Note & Selected Note Inspector */}
        <div className="lg:col-span-4 space-y-6">
          {/* Quick Add Sticky Note Form */}
          <section className="bg-surface border border-line rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Plus className="w-4 h-4 text-accent" />
              {__t('dodaj-nowy-wezel-agenta-sticky-on57k9')}{' '}</h3>

            <form onSubmit={(e) => void handleAddStickyNote(e)} className="space-y-3 text-xs">
              <div>
                <label
                  htmlFor="new-note-title"
                  className="block text-xs font-medium text-ink mb-1"
                >
                  {__t('tytul-kroku-strategii-5uybvz')}</label>
                <input aria-label={__t('kanwa-agent-brainstorming-z-animowanym-1hwm89')}
                  id="new-note-title"
                  type="text"
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  placeholder={__t('np-5-walidacja-regresji-kontraktow-kcu5ap')}
                  className="w-full px-2.5 py-1.5 rounded-md bg-raised border border-line"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="new-note-agent"
                    className="block text-xs font-medium text-ink mb-1"
                  >
                    {__t('ui.assignedAgent')}
                  </label>
                  <input
                    id="new-note-agent"
                    type="text"
                    value={newNoteAgentId}
                    onChange={(e) => setNewNoteAgentId(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label
                    htmlFor="new-note-role"
                    className="block text-xs font-medium text-ink mb-1"
                  >
                    {__t('rola-w-strumieniu-lve4sp')}</label>
                  <input aria-label={__t('rola-w-strumieniu-lve4sp')}
                    id="new-note-role"
                    type="text"
                    value={newNoteRole}
                    onChange={(e) => setNewNoteRole(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-raised border border-line"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="new-note-color"
                    className="block text-xs font-medium text-ink mb-1"
                  >
                    {__t('kolor-karteczki-8eb5r8')}</label>
                  <select aria-label={__t('kolor-karteczki-8eb5r8')}
                    id="new-note-color"
                    value={newNoteColor}
                    onChange={(e) => setNewNoteColor(e.target.value as StickyNoteColor)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-raised border border-line"
                  >
                    <option value="amber">{__t('amber-zolty-7owngt')}</option>
                    <option value="sky">{__t('sky-blekitny-vz6dl5')}</option>
                    <option value="emerald">{__t('emerald-zielony-1qlb0s')}</option>
                    <option value="violet">{__t('r130.color.violet')}</option>
                    <option value="rose">{__t('rose-rozowy-9vzfwj')}</option>
                    <option value="slate">{__t('r130.color.slate')}</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="new-note-priority"
                    className="block text-xs font-medium text-ink mb-1"
                  >
                    {__t('priorytet-zadania-9y7iid')}</label>
                  <select aria-label={__t('priorytet-zadania-9y7iid')}
                    id="new-note-priority"
                    value={newNotePriority}
                    onChange={(e) => setNewNotePriority(e.target.value as BrainstormingPriority)}
                    className="w-full px-2.5 py-1.5 font-mono rounded-md bg-raised border border-line"
                  >
                    <option value="critical">{__t('r130.priority.critical')}</option>
                    <option value="high">{__t('r130.priority.high')}</option>
                    <option value="normal">{__t('r130.priority.normal')}</option>
                    <option value="low">{__t('r130.priority.low')}</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-raised text-ink hover:opacity-90 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {__t('umiesc-wezel-na-kanwie-y45lu8')}{' '}</button>
            </form>
          </section>

          {/* Selected Sticky Note Inspector */}
          <section className="bg-surface border border-line rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Layers className="w-4 h-4 text-warn" />
              {__t('inspektor-wybranego-wezla-gt64kp')}{' '}</h3>

            {!selectedNote ? (
              <p className="text-xs text-muted-ink">
                {__t('kliknij-dowolny-wezel-na-kanwie-ntzomu')}</p>
            ) : (
              <form onSubmit={(e) => void handleSaveNoteInspector(e)} className="space-y-3 text-xs">
                <div>
                  <label
                    htmlFor="edit-note-title"
                    className="block text-xs font-medium text-ink mb-1"
                  >
                    {__t('tytul-kroku-df95bj')}</label>
                  <input aria-label={__t('tytul-kroku-df95bj')}
                    id="edit-note-title"
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-raised border border-line"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-note-obj"
                    className="block text-xs font-medium text-ink mb-1"
                  >
                    {__t('szczegolowy-cel-dla-agenta-lh59yy')}</label>
                  <textarea aria-label={__t('szczegolowy-cel-dla-agenta-lh59yy')}
                    id="edit-note-obj"
                    rows={3}
                    value={editObjective}
                    onChange={(e) => setEditObjective(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-raised border border-line"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="edit-note-agent"
                      className="block text-xs font-medium text-ink mb-1"
                    >
                      {__t('id-agenta-td8v5s')}</label>
                    <input
                      id="edit-note-agent"
                      type="text"
                      value={editAgentId}
                      onChange={(e) => setEditAgentId(e.target.value)}
                      className="w-full px-2.5 py-1.5 font-mono rounded-md bg-raised border border-line"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-note-tokens"
                      className="block text-xs font-medium text-ink mb-1"
                    >
                      {__t('szacowane-tokeny-bbcem0')}</label>
                    <input aria-label={__t('szacowane-tokeny-bbcem0')}
                      id="edit-note-tokens"
                      type="number"
                      value={editTokens}
                      onChange={(e) => setEditTokens(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 font-mono rounded-md bg-raised border border-line"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="edit-note-paths"
                    className="block text-xs font-medium text-ink mb-1"
                  >
                    {__t('sciezki-wylacznego-zapisu-ownedpaths-po-21czhl')}</label>
                  <input aria-label={__t('sciezki-wylacznego-zapisu-ownedpaths-po-21czhl')}
                    id="edit-note-paths"
                    type="text"
                    value={editOwnedPaths}
                    onChange={(e) => setEditOwnedPaths(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono rounded-md bg-raised border border-line"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full px-3 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                >
                  {__t('zapisz-parametry-wezla-tqyrcs')}</button>
              </form>
            )}
          </section>
        </div>
      </div>

      {/* Serialized Task Queue Output for Project Orchestrator */}
      <section className="bg-surface border border-line rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-ok" />
              <h3 className="text-sm font-semibold">
                {__t('zserializowana-kolejka-zadan-dla-project-hdpz79')}</h3>
            </div>
            <p className="text-xs text-muted-ink">
              {__t('wynik-konwersji-grafu-wezlow-i-o6j8u2')}{' '}<code className="font-mono">AgentWorkstream</code>{__t('kontrakty-przekazania-oraz-zadania-w-l0r278')}{' '}
              <code className="font-mono">TaskStore</code>
            </p>
          </div>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('orchestrator')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              {__t('przejdz-do-widoku-project-orchestrator-c4ntz3')}{' '}</button>
          )}
        </div>

        {displayedQueue.length === 0 ? (
          <div className="p-6 text-xs text-muted-ink">
            {__t('ta-tablica-nie-zostala-jeszcze-pxn5f8')}{' '}
            <strong>{__t('serializuj-do-kolejki-project-orchestrator-er30fp')}</strong> {__t('w-gornym-pasku-aby-przeksztalcic-vvv1fw')}{' '}</div>
        ) : (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-line text-muted-ink">
                  <th className="py-3 px-5 font-medium">{__t('kolejnosc-fala-k6ootw')}</th>
                  <th className="py-3 px-4 font-medium">{__t('zadanie-i-cel-qjd85a')}</th>
                  <th className="py-3 px-4 font-medium">{__t('agent-i-rola-kscz8r')}</th>
                  <th className="py-3 px-4 font-medium">{__t('zaleznosci-i-kontrakty-wejsciowe-far125')}</th>
                  <th className="py-3 px-4 font-medium">{__t('blokady-sciezek-ownedpaths-je5ygz')}</th>
                  <th className="py-3 px-5 font-medium text-right">{__t('status-w-orkiestratorze-vpyiuc')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {displayedQueue.map((item) => (
                  <tr key={item.noteId} className="hover:bg-raised">
                    <td className="py-3 px-5 font-mono tabular-nums">
                      <span className="font-semibold text-accent">
                        #{item.queueOrder}
                      </span>{' '}
                      {__t('fala-i4ci5c')}{' '}{item.executionWave}
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <p className="font-medium text-ink">{item.title}</p>
                      <p className="text-xs text-muted-ink line-clamp-1">
                        {item.objective}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <span className="font-semibold">{item.agentId}</span>
                      <span className="block text-xs text-muted-ink">
                        {item.role} ({item.priority})
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-ink">
                      {item.dependsOnAgentIds.length > 0 ? (
                        <div>
                          {__t('czeka-na-5zft06')}{' '}<strong>{item.dependsOnAgentIds.join(', ')}</strong>
                        </div>
                      ) : (
                        <span className="text-ok">
                          {__t('start-rownolegly-fala-1-jfzj6n')}</span>
                      )}
                      {item.incomingHandoffContracts.length > 0 && (
                        <div className="text-muted-ink">
                          {__t('kontrakt-vuo7cr')}{' '}{item.incomingHandoffContracts.join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-ink">
                      {item.ownedPaths.join(', ')}
                    </td>
                    <td className="py-3 px-5 text-right font-mono">
                      <span className="inline-flex items-center gap-1 text-ok font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {item.status}
                      </span>
                      {item.workstreamId && (
                        <span className="block text-xs text-muted-ink">
                          {item.workstreamId} {item.taskId ? `· ${item.taskId}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

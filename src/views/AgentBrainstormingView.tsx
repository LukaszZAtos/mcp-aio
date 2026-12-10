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
    card: 'bg-amber-50/95 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800/80',
    header: 'border-amber-200 dark:border-amber-800/70',
    accentText: 'text-amber-800 dark:text-amber-300',
    dot: 'bg-amber-500',
  },
  sky: {
    card: 'bg-sky-50/95 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800/80',
    header: 'border-sky-200 dark:border-sky-800/70',
    accentText: 'text-sky-800 dark:text-sky-300',
    dot: 'bg-sky-500',
  },
  emerald: {
    card: 'bg-emerald-50/95 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800/80',
    header: 'border-emerald-200 dark:border-emerald-800/70',
    accentText: 'text-emerald-800 dark:text-emerald-300',
    dot: 'bg-emerald-500',
  },
  violet: {
    card: 'bg-violet-50/95 dark:bg-violet-950/40 border-violet-300 dark:border-violet-800/80',
    header: 'border-violet-200 dark:border-violet-800/70',
    accentText: 'text-violet-800 dark:text-violet-300',
    dot: 'bg-violet-500',
  },
  rose: {
    card: 'bg-rose-50/95 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800/80',
    header: 'border-rose-200 dark:border-rose-800/70',
    accentText: 'text-rose-800 dark:text-rose-300',
    dot: 'bg-rose-500',
  },
  slate: {
    card: 'bg-slate-100/95 dark:bg-slate-900/85 border-slate-300 dark:border-slate-700',
    header: 'border-slate-200 dark:border-slate-800',
    accentText: 'text-slate-800 dark:text-slate-200',
    dot: 'bg-slate-500',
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
  const [newNoteRole, setNewNoteRole] = useState('Architekt Wykonawczy MCP')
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
          : 'Nie udało się załadować tablic Agent Brainstorming.',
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
        `Połączono węzły (@${fromNote?.agentId ?? fromNoteId} → @${toNote?.agentId ?? toNoteId}) i uruchomiono animację strumienia komunikatów A2A w czasie rzeczywistym.`,
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się utworzyć połączenia i uruchomić ścieżki routingu.',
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
          `Rozgłoszono pełną falę routingu A2A (${res.telemetry.activeInTransitPacketsCount} aktywnych pakietów w locie, średnie opóźnienie ${res.telemetry.avgHopLatencyMs} ms).`,
        )
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Nie udało się wyzwolić impulsu routingu A2A.',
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
      setFeedback(`Utworzono tablicę burzy mózgów "${res.board.name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć tablicy.')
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
            agentName: newNoteAgentId.trim() || 'Agent',
            role: newNoteRole.trim() || 'Specjalista MCP',
            color: newNoteColor,
            priority: newNotePriority,
          },
        },
      )
      setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)))
      setSelectedNoteId(res.note.id)
      setNewNoteTitle('')
      setFeedback(`Dodano karteczkę strategii "${res.note.title}" na kanwę.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się dodać karteczki.')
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
      setFeedback(`Zapisano zmiany w karteczce "${res.note.title}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać zmian w karteczce.')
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
      setFeedback('Usunięto karteczkę oraz powiązane strzałki z kanwy.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć karteczki.')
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
      setFeedback('Usunięto strzałkę przepływu.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć strzałki.')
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
        `Zserializowano strategię do Project Orchestrator ("${res.projectName}"): utworzono ${res.serializedQueue.length} zadań w ${res.wavesCount} falach wykonawczych oraz ${res.createdContractsCount} kontraktów handoff.`,
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zserializować tablicy do Orkiestratora Projektów.',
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
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Agent Brainstorming — Kanwa Strategii i Animowany Routing Komunikatów A2A w Czasie Rzeczywistym
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Przeciągaj węzły agentów oraz uchwyty portów połączeń (<code className="font-mono">● Port A2A →</code>), aby na żywo tworzyć animowane ścieżki routingu komunikatów, wizualizować pakiety przekazywania kontraktów i serializować graf do Project Orchestrator.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Wybierz tablicę burzy mózgów"
              value={activeBoard?.id ?? ''}
              onChange={(e) => {
                setSelectedBoardId(e.target.value)
                setConnectingFromNoteId(null)
                setDraggingConnection(null)
                setLastSerialization(null)
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.stickyNotes.length} karteczek · {b.arrows.length} strzałek)
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowNewBoardForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Nowa tablica
            </button>

            <select
              aria-label="Docelowa misja w Project Orchestrator"
              value={targetProjectId}
              onChange={(e) => setTargetProjectId(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              <option value="new">+ Utwórz nową misję w Orkiestratorze</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  Aktualizuj projekt: {p.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={serializing || !activeBoard || activeBoard.stickyNotes.length === 0}
              onClick={() => void handleSerializeToOrchestrator()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {serializing ? 'Serializacja grafu…' : 'Serializuj do Kolejki Project Orchestrator'}
            </button>
          </div>
        </div>

        {showNewBoardForm && (
          <form
            onSubmit={(e) => void handleCreateBoard(e)}
            className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5 text-xs"
          >
            <input
              type="text"
              value={newBoardName}
              onChange={(e) => setNewBoardName(e.target.value)}
              placeholder="Nazwa nowej tablicy strategii…"
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] min-w-[220px]"
            />
            <input
              type="text"
              value={newBoardDesc}
              onChange={(e) => setNewBoardDesc(e.target.value)}
              placeholder="Cel strategii wieloagentowej (opcjonalnie)…"
              className="flex-1 min-w-[240px] px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium cursor-pointer"
            >
              Utwórz tablicę
            </button>
          </form>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-3">
          <span>{feedback}</span>
          <div className="flex items-center gap-3">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('orchestrator')}
                className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
              >
                Otwórz Orkiestrator Projektów <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="underline cursor-pointer"
            >
              Ukryj
            </button>
          </div>
        </div>
      )}

      {/* Main Workbench: Free-Form Sticky Note & Animated Routing Canvas (Left 8 cols) + Inspector & Add Controls (Right 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {/* Canvas Action Bar */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeBoard?.name ?? 'Kanwa strategii'}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Węzły: {activeBoard?.stickyNotes.length ?? 0} · Ścieżki A2A:{' '}
                {activeBoard?.arrows.length ?? 0}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="arrow-kind-select" className="text-slate-500 dark:text-slate-400">
                Protokół połączenia:
              </label>
              <select
                id="arrow-kind-select"
                value={arrowKindToCreate}
                onChange={(e) => setArrowKindToCreate(e.target.value as BrainstormingArrowKind)}
                className="px-2 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="contract_handoff">contract_handoff (kontrakt danych)</option>
                <option value="dependency">dependency (kolejność wykonania)</option>
                <option value="verification_gate">verification_gate (bramka QA)</option>
              </select>
              <input
                type="text"
                value={arrowLabelInput}
                onChange={(e) => setArrowLabelInput(e.target.value)}
                placeholder="Etykieta ścieżki (opcjonalnie)…"
                className="px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 w-44"
              />
            </div>
          </div>

          {/* Real-Time Message Routing Telemetry & Animation Control Bar */}
          <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700 dark:text-blue-300">
                <Radio className="w-3.5 h-3.5" />
                <span>Real-Time A2A Routing</span>
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                Aktywny skok:{' '}
                <strong>
                  #{routingTelemetry ? routingTelemetry.activeHopCursor + 1 : 1}/
                  {Math.max(1, activeBoard?.arrows.length ?? 1)}
                </strong>
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                Pakiety w locie: {routingTelemetry?.activeInTransitPacketsCount ?? 0}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Śr. RTT: {routingTelemetry?.avgHopLatencyMs ?? 19} ms ·{' '}
                {routingTelemetry?.totalRoutedTokens ?? 0} tok
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLiveRoutingAnimated((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                  liveRoutingAnimated
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-600 dark:text-slate-400'
                }`}
              >
                {liveRoutingAnimated ? (
                  <Pause className="w-3 h-3" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                <span>{liveRoutingAnimated ? 'Animacja: WŁ.' : 'Animacja: WYŁ.'}</span>
              </button>

              <button
                type="button"
                disabled={pulsingRoute || !activeBoard || activeBoard.arrows.length === 0}
                onClick={() => void handleDispatchRoutingPulse('step_next_hop')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 disabled:opacity-50 text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <Zap className="w-3 h-3" />
                <span>Impuls skoku (Step Hop)</span>
              </button>

              <button
                type="button"
                disabled={pulsingRoute || !activeBoard || activeBoard.arrows.length === 0}
                onClick={() => void handleDispatchRoutingPulse('broadcast_full_wave')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <Activity className="w-3 h-3" />
                <span>Rozgłoś falę A2A</span>
              </button>

              <button
                type="button"
                onClick={() => setAutoPulseEnabled((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-mono cursor-pointer whitespace-nowrap shrink-0 ${
                  autoPulseEnabled
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-600 dark:text-slate-400'
                }`}
              >
                <span>{autoPulseEnabled ? 'Auto-Pulse: ON' : 'Auto-Pulse: OFF'}</span>
              </button>
            </div>
          </div>

          {(connectingFromNoteId || draggingConnection) && (
            <div className="px-5 py-2 bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between gap-2">
              <span>
                {draggingConnection ? (
                  <>
                    Przeciąganie połączenia A2A z węzła{' '}
                    <code className="font-mono">@{draggingConnection.fromAgentId}</code> — upuść
                    kursor na docelowym węźle agenta, aby utworzyć animowaną ścieżkę routingu
                    komunikatów.
                  </>
                ) : (
                  <>
                    Tryb łączenia strzałką: kliknij docelową karteczkę na kanwie, do której ma
                    prowadzić ścieżka z <code className="font-mono">{connectingFromNoteId}</code>.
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
                Anuluj łączenie
              </button>
            </div>
          )}

          {/* Free-Form Interactive SVG Canvas (Zero inline style={{}} — uses SVG viewBox + pattern + foreignObject) */}
          <div className="overflow-auto bg-slate-50 dark:bg-[#0B0F17]">
            <svg
              ref={svgCanvasRef}
              viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}
              onMouseMove={handleCanvasMouseMove}
              onMouseUp={() => void handleCanvasMouseUp()}
              onMouseLeave={() => void handleCanvasMouseUp()}
              className="w-full min-w-[1120px] h-[580px] select-none block"
              aria-label="Kanwa Agent Brainstorming z animowanym routingiem komunikatów między agentami"
            >
              <defs>
                <pattern
                  id="brainstorm-dot-grid"
                  width="20"
                  height="20"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="2" cy="2" r="1" fill="rgba(148, 163, 184, 0.3)" />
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
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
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
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563eb" />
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
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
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
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#3b82f6" />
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
                    ? '#2563eb'
                    : arrow.kind === 'verification_gate'
                      ? '#059669'
                      : '#d97706'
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
                          stroke="#ffffff"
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
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-white/95 dark:bg-[#111827]/95 border shadow-xs text-[10px] font-mono max-w-[204px] ${
                          isActiveRoute
                            ? 'border-blue-500 text-blue-700 dark:text-blue-300 ring-1 ring-blue-500/30'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <span className="truncate" title={arrow.label}>
                          {arrow.label}
                        </span>
                        {telemetryPath && (
                          <span className="text-[9px] text-slate-500 shrink-0 tabular-nums">
                            {telemetryPath.avgLatencyMs}ms
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteArrow(arrow.id)}
                          title="Usuń ścieżkę routingu"
                          className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 shrink-0 cursor-pointer"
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
                          stroke="#3b82f6"
                          strokeWidth={5}
                          strokeOpacity={0.2}
                        />
                        <path
                          id="brainstorm-live-drag-tether"
                          d={dragPathD}
                          fill="none"
                          stroke="#3b82f6"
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
                          fill="#3b82f6"
                          fillOpacity="0.25"
                        />
                        <circle
                          r="4"
                          fill="#3b82f6"
                          stroke="#ffffff"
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
                          ? 'ring-2 ring-emerald-500 shadow-lg'
                          : isSelected
                            ? 'ring-2 ring-blue-600 dark:ring-blue-400 shadow-md'
                            : 'hover:shadow-md'
                      } ${isConnectingSource ? 'ring-2 ring-amber-500' : ''}`}
                    >
                      {/* Sticky Note Header */}
                      <div
                        className={`px-3 py-2 border-b ${style.header} flex items-center justify-between gap-2 text-[11px] font-mono`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
                          <span className={`font-semibold truncate ${style.accentText}`}>
                            Fala #{waveInfo?.wave ?? 1} · Kolejka #{waveInfo?.order ?? 1}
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
                            title="Przeciągnij uchwyt portu na inną karteczkę lub kliknij, aby połączyć ścieżką routingu A2A"
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-crosshair ${
                              isConnectingSource
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white/85 dark:bg-slate-900/85 border-slate-300 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                            }`}
                          >
                            <Link2 className="w-3 h-3 inline mr-0.5" />
                            {isConnectingSource ? 'Upuść na cel…' : 'Port A2A →'}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleDeleteNote(note.id)
                            }}
                            title="Usuń karteczkę"
                            className="p-0.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Sticky Note Body */}
                      <div className="p-3 space-y-2 text-xs">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                          {note.title}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                          {note.objective}
                        </p>

                        <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-400">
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
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>
                    Strumień Pakietów Routingu Komunikatów A2A ({routingTelemetry.activePackets.length})
                  </span>
                </span>
                <span className="font-mono text-slate-500">
                  Przeciągnij przycisk „Port A2A →” między dwoma węzłami, aby utworzyć nową animowaną ścieżkę
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {routingTelemetry.activePackets.slice(0, 4).map((pkt) => (
                  <div
                    key={pkt.packetId}
                    className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-start justify-between gap-2 text-[11px]"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-mono flex items-center gap-1.5">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">
                          @{pkt.fromAgentId} → @{pkt.toAgentId}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500">{pkt.messageProtocol}</span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 truncate" title={pkt.payloadSummary}>
                        {pkt.payloadSummary}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span
                        className={`block font-semibold ${
                          pkt.status === 'in_transit'
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {pkt.status === 'in_transit' ? 'IN TRANSIT' : 'DELIVERED'}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {pkt.latencyMs} ms · {pkt.tokensTransferred} tok
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B0F17] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5" />
              Przeciągaj węzły po kanwie · Przeciągnij uchwyt „Port A2A →” z węzła źródłowego na docelowy, aby animować połączenie i routing komunikatów.
            </span>
            <span className="font-mono">
              Ostatnia serializacja:{' '}
              {activeBoard?.lastSerializedAt
                ? formatTimestamp(activeBoard.lastSerializedAt)
                : 'jeszcze nie wykonano'}
            </span>
          </div>
        </section>

        {/* Right Column: Add Sticky Note & Selected Note Inspector */}
        <div className="lg:col-span-4 space-y-6">
          {/* Quick Add Sticky Note Form */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Dodaj nowy węzeł agenta (Sticky Note)
            </h3>

            <form onSubmit={(e) => void handleAddStickyNote(e)} className="space-y-3 text-xs">
              <div>
                <label
                  htmlFor="new-note-title"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Tytuł kroku strategii
                </label>
                <input
                  id="new-note-title"
                  type="text"
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  placeholder="Np. 5. Walidacja regresji kontraktów API"
                  className="w-full px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="new-note-agent"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Przypisany agent (agentId)
                  </label>
                  <input
                    id="new-note-agent"
                    type="text"
                    value={newNoteAgentId}
                    onChange={(e) => setNewNoteAgentId(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label
                    htmlFor="new-note-role"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Rola w strumieniu
                  </label>
                  <input
                    id="new-note-role"
                    type="text"
                    value={newNoteRole}
                    onChange={(e) => setNewNoteRole(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="new-note-color"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Kolor karteczki
                  </label>
                  <select
                    id="new-note-color"
                    value={newNoteColor}
                    onChange={(e) => setNewNoteColor(e.target.value as StickyNoteColor)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="amber">amber (żółty)</option>
                    <option value="sky">sky (błękitny)</option>
                    <option value="emerald">emerald (zielony)</option>
                    <option value="violet">violet (fioletowy)</option>
                    <option value="rose">rose (różowy)</option>
                    <option value="slate">slate (szary)</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="new-note-priority"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Priorytet zadania
                  </label>
                  <select
                    id="new-note-priority"
                    value={newNotePriority}
                    onChange={(e) => setNewNotePriority(e.target.value as BrainstormingPriority)}
                    className="w-full px-2.5 py-1.5 font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="critical">critical</option>
                    <option value="high">high</option>
                    <option value="normal">normal</option>
                    <option value="low">low</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Umieść węzeł na kanwie
              </button>
            </form>
          </section>

          {/* Selected Sticky Note Inspector */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-500" />
              Inspektor wybranego węzła
            </h3>

            {!selectedNote ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Kliknij dowolny węzeł na kanwie, aby edytować jego cel, izolację ścieżek zapisu (ownedPaths) i budżet tokenów.
              </p>
            ) : (
              <form onSubmit={(e) => void handleSaveNoteInspector(e)} className="space-y-3 text-xs">
                <div>
                  <label
                    htmlFor="edit-note-title"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Tytuł kroku
                  </label>
                  <input
                    id="edit-note-title"
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-note-obj"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Szczegółowy cel dla agenta
                  </label>
                  <textarea
                    id="edit-note-obj"
                    rows={3}
                    value={editObjective}
                    onChange={(e) => setEditObjective(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="edit-note-agent"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                    >
                      Agent ID
                    </label>
                    <input
                      id="edit-note-agent"
                      type="text"
                      value={editAgentId}
                      onChange={(e) => setEditAgentId(e.target.value)}
                      className="w-full px-2.5 py-1.5 font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-note-tokens"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                    >
                      Szacowane tokeny
                    </label>
                    <input
                      id="edit-note-tokens"
                      type="number"
                      value={editTokens}
                      onChange={(e) => setEditTokens(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="edit-note-paths"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Ścieżki wyłącznego zapisu (ownedPaths, po przecinku)
                  </label>
                  <input
                    id="edit-note-paths"
                    type="text"
                    value={editOwnedPaths}
                    onChange={(e) => setEditOwnedPaths(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full px-3 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                >
                  Zapisz parametry węzła
                </button>
              </form>
            )}
          </section>
        </div>
      </div>

      {/* Serialized Task Queue Output for Project Orchestrator */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">
                Zserializowana Kolejka Zadań dla Project Orchestrator (Topologiczne Fale Wykonawcze)
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Wynik konwersji grafu węzłów i ścieżek routingu na uporządkowane strumienie robocze (
              <code className="font-mono">AgentWorkstream</code>), kontrakty przekazania oraz zadania w{' '}
              <code className="font-mono">TaskStore</code>
            </p>
          </div>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('orchestrator')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Przejdź do widoku Project Orchestrator
            </button>
          )}
        </div>

        {displayedQueue.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Ta tablica nie została jeszcze zserializowana. Kliknij przycisk{' '}
            <strong>„Serializuj do Kolejki Project Orchestrator”</strong> w górnym pasku, aby przekształcić węzły i ścieżki routingu w aktywne strumienie robocze i zadania.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5 font-medium">Kolejność / Fala</th>
                  <th className="py-3 px-4 font-medium">Zadanie i cel</th>
                  <th className="py-3 px-4 font-medium">Agent i rola</th>
                  <th className="py-3 px-4 font-medium">Zależności i kontrakty wejściowe</th>
                  <th className="py-3 px-4 font-medium">Blokady ścieżek (ownedPaths)</th>
                  <th className="py-3 px-5 font-medium text-right">Status w Orkiestratorze</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {displayedQueue.map((item) => (
                  <tr key={item.noteId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-5 font-mono tabular-nums">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">
                        #{item.queueOrder}
                      </span>{' '}
                      · Fala {item.executionWave}
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{item.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                        {item.objective}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <span className="font-semibold">{item.agentId}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {item.role} ({item.priority})
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {item.dependsOnAgentIds.length > 0 ? (
                        <div>
                          Czeka na: <strong>{item.dependsOnAgentIds.join(', ')}</strong>
                        </div>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Start równoległy (Fala 1)
                        </span>
                      )}
                      {item.incomingHandoffContracts.length > 0 && (
                        <div className="text-slate-500 dark:text-slate-400">
                          Kontrakt: {item.incomingHandoffContracts.join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {item.ownedPaths.join(', ')}
                    </td>
                    <td className="py-3 px-5 text-right font-mono">
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {item.status}
                      </span>
                      {item.workstreamId && (
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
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

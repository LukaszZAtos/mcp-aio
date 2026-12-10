import {
  Activity,
  Check,
  Code2,
  Copy,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Send,
  Terminal,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  McpToolJsonRpcTelemetryReport,
  McpToolJsonRpcTraceFrame,
} from '../types'

interface McpJsonRpcTelemetryDrawerProps {
  isOpen: boolean
  toolName: string | null
  serverId?: string
  availableTools: Array<{ toolName: string; serverId: string; toolGroup: string }>
  onSelectTool: (toolName: string, serverId?: string) => void
  onClose: () => void
}

export function McpJsonRpcTelemetryDrawer({
  isOpen,
  toolName,
  serverId,
  availableTools,
  onSelectTool,
  onClose,
}: McpJsonRpcTelemetryDrawerProps) {
  const [telemetry, setTelemetry] = useState<McpToolJsonRpcTelemetryReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [liveStreamEnabled, setLiveStreamEnabled] = useState<boolean>(true)
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null)
  const [customArgsText, setCustomArgsText] = useState<string>(
    '{\n  "operation": "inspect_live_state",\n  "includeVerificationProof": true\n}',
  )
  const [simulateErrorToggle, setSimulateErrorToggle] = useState<boolean>(false)
  const [copiedTarget, setCopiedTarget] = useState<'request' | 'response' | null>(null)

  const activeToolName = toolName || availableTools[0]?.toolName || 'memory_search'

  const loadJsonRpcTelemetry = useCallback(
    async (isBackgroundPoll = false) => {
      if (!isOpen || !activeToolName) return
      if (!isBackgroundPoll) {
        setLoading(true)
        setError(null)
      }
      try {
        const query = new URLSearchParams({
          toolName: activeToolName,
          ...(serverId && serverId !== 'all' ? { serverId } : {}),
          limit: '15',
        })
        const res = await apiRequest<{ telemetry: McpToolJsonRpcTelemetryReport }>(
          `/api/mcp/fleet-overview/jsonrpc-telemetry?${query.toString()}`,
        )
        setTelemetry(res.telemetry)
        if (res.telemetry.frames.length > 0) {
          setSelectedFrameId((prev) => {
            const exists = res.telemetry.frames.some((f) => f.frameId === prev)
            return exists ? prev : res.telemetry.frames[0]!.frameId
          })
        }
      } catch (err) {
        if (!isBackgroundPoll) {
          setError(
            err instanceof Error
              ? err.message
              : 'Nie udało się pobrać strumienia ramek JSON-RPC 2.0 dla wybranego narzędzia MCP.',
          )
        }
      } finally {
        if (!isBackgroundPoll) {
          setLoading(false)
        }
      }
    },
    [isOpen, activeToolName, serverId],
  )

  useEffect(() => {
    if (isOpen) {
      void loadJsonRpcTelemetry(false)
    }
  }, [isOpen, loadJsonRpcTelemetry])

  // Real-time live polling loop while drawer is open
  useEffect(() => {
    if (!isOpen || !liveStreamEnabled) return
    const timer = window.setInterval(() => {
      void loadJsonRpcTelemetry(true)
    }, 3500)
    return () => {
      window.clearInterval(timer)
    }
  }, [isOpen, liveStreamEnabled, loadJsonRpcTelemetry])

  async function handleCaptureLiveJsonRpcFrame() {
    setCapturing(true)
    setError(null)
    let parsedArgs: Record<string, unknown> | undefined
    try {
      const parsed = JSON.parse(customArgsText)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        parsedArgs = parsed as Record<string, unknown>
      }
    } catch {
      setError('Podany JSON argumentów wywołania jest niepoprawny składniowo.')
      setCapturing(false)
      return
    }

    try {
      const res = await apiRequest<{
        capturedFrame: McpToolJsonRpcTraceFrame
        telemetry: McpToolJsonRpcTelemetryReport
      }>('/api/mcp/fleet-overview/jsonrpc-telemetry/capture', {
        method: 'POST',
        body: {
          toolName: activeToolName,
          serverId: serverId && serverId !== 'all' ? serverId : undefined,
          agentId: 'architect-alpha',
          argumentsPayload: parsedArgs,
          simulateError: simulateErrorToggle,
        },
      })
      setTelemetry(res.telemetry)
      setSelectedFrameId(res.capturedFrame.frameId)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Błąd podczas przechwytywania ramki JSON-RPC 2.0.',
      )
    } finally {
      setCapturing(false)
    }
  }

  async function handleCopyJson(kind: 'request' | 'response', payload: unknown) {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
      setCopiedTarget(kind)
      window.setTimeout(() => setCopiedTarget(null), 1800)
    } catch {
      // Clipboard fallback ignored in restricted frames
    }
  }

  if (!isOpen) return null

  const activeFrame: McpToolJsonRpcTraceFrame | null =
    telemetry?.frames.find((f) => f.frameId === selectedFrameId) ??
    telemetry?.frames[0] ??
    null

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Szuflada Telemetrii JSON-RPC 2.0 na Żywo"
    >
      <div className="w-full max-w-4xl h-full bg-white dark:bg-[#0B0F17] border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-2xl">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#111827] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live JSON-RPC 2.0 Telemetry Drawer — Surowe Wejścia i Wyjścia Narzędzia MCP
              </h2>
              <p className="text-[11px] text-slate-500 font-mono">
                Narzędzie: {activeToolName} · Grupa: {telemetry?.toolGroup ?? 'core'} · Transport:{' '}
                {telemetry?.transport ?? 'stdio'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLiveStreamEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                liveStreamEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              {liveStreamEnabled ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{liveStreamEnabled ? 'Strumień Live: Aktywny' : 'Strumień Live: Wstrzymany'}</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadJsonRpcTelemetry(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Odśwież</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Zamknij szufladę telemetrii JSON-RPC"
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Tool Picker + Live JSON-RPC Dispatch Probe */}
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#111827] space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-5">
                <label
                  htmlFor="jsonrpc-drawer-tool-select"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Śledzone Narzędzie MCP we Flocie
                </label>
                <select
                  id="jsonrpc-drawer-tool-select"
                  value={activeToolName}
                  onChange={(e) => {
                    const found = availableTools.find((t) => t.toolName === e.target.value)
                    onSelectTool(e.target.value, found?.serverId)
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  {availableTools.map((t) => (
                    <option key={`${t.serverId}:${t.toolName}`} value={t.toolName}>
                      {t.toolName} ({t.toolGroup})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4 flex items-center gap-3 pb-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simulateErrorToggle}
                    onChange={(e) => setSimulateErrorToggle(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700"
                  />
                  <span>Symuluj błąd JSON-RPC (-32602)</span>
                </label>
              </div>

              <div className="md:col-span-3 flex justify-end">
                <button
                  type="button"
                  disabled={capturing}
                  onClick={() => void handleCaptureLiveJsonRpcFrame()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{capturing ? 'Wysyłanie…' : 'Wyślij Sondę JSON-RPC'}</span>
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="jsonrpc-custom-args"
                className="block text-[11px] font-mono text-slate-500 mb-1"
              >
                Argumenty Szybko-Testowej Ramki tools/call (JSON):
              </label>
              <textarea
                id="jsonrpc-custom-args"
                rows={2}
                value={customArgsText}
                onChange={(e) => setCustomArgsText(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-md bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {/* Telemetry Metrics Strip */}
          {telemetry && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#111827]">
                <div className="text-[10px] text-slate-500">Przechwycone Ramki</div>
                <div className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {telemetry.totalTracedFramesCount} ({telemetry.okFramesCount} OK / {telemetry.errorFramesCount} Err)
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#111827]">
                <div className="text-[10px] text-slate-500">Średnie Opóźnienie RTT</div>
                <div className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {telemetry.avgLatencyMs} ms (p95: {telemetry.p95LatencyMs} ms)
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#111827]">
                <div className="text-[10px] text-slate-500">Średni Rozmiar Payloadu</div>
                <div className="text-sm font-bold tabular-nums text-blue-600 dark:text-blue-400">
                  {telemetry.avgPayloadBytes} B
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#111827]">
                <div className="text-[10px] text-slate-500">Serwer Docelowy</div>
                <div className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100">
                  {telemetry.serverName}
                </div>
              </div>
            </div>
          )}

          {/* Frame Selector + Raw JSON-RPC 2.0 Request & Response Inspector */}
          {telemetry && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Captured JSON-RPC Frames Stream */}
              <div className="lg:col-span-4 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] flex items-center justify-between text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Strumień Ramek ({telemetry.frames.length})</span>
                  </span>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[440px] overflow-y-auto">
                  {telemetry.frames.map((frame) => {
                    const isSelected = frame.frameId === activeFrame?.frameId
                    return (
                      <button
                        key={frame.frameId}
                        type="button"
                        onClick={() => setSelectedFrameId(frame.frameId)}
                        className={`w-full text-left p-2.5 space-y-1 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/90 dark:bg-blue-950/35'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-mono">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {frame.jsonRpcId}
                          </span>
                          <span
                            className={`text-[10px] font-semibold ${
                              frame.status === 'ok'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {frame.status === 'ok' ? '200 OK' : 'RPC ERR'} · {frame.latencyMs} ms
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                          <span>Agent: {frame.agentId}</span>
                          <span>{frame.requestBytes + frame.responseBytes} B</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          SHA-256: {frame.payloadSha256.slice(0, 18)}… · {formatTimestamp(frame.capturedAt)}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Right: Raw JSON-RPC 2.0 Input & Output Envelopes */}
              <div className="lg:col-span-8 space-y-3">
                {activeFrame ? (
                  <>
                    {/* Raw Request JSON-RPC 2.0 */}
                    <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-slate-50/40 dark:bg-[#111827]">
                      <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-mono font-semibold text-blue-600 dark:text-blue-400">
                          <Code2 className="w-3.5 h-3.5" />
                          <span>
                            JSON-RPC 2.0 Request (tools/call → {activeFrame.toolName}) · {activeFrame.requestBytes} B
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyJson('request', activeFrame.rawRequestJsonRpc)
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {copiedTarget === 'request' ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span>Skopiowano</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Kopiuj Request</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="p-3.5 text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-[210px]">
                        {JSON.stringify(activeFrame.rawRequestJsonRpc, null, 2)}
                      </pre>
                    </div>

                    {/* Raw Response JSON-RPC 2.0 */}
                    <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-slate-50/40 dark:bg-[#111827]">
                      <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                          <Activity className="w-3.5 h-3.5" />
                          <span>
                            JSON-RPC 2.0 Response (id: {activeFrame.jsonRpcId}) · {activeFrame.responseBytes} B ·{' '}
                            {activeFrame.tokensCount} tok
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyJson('response', activeFrame.rawResponseJsonRpc)
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {copiedTarget === 'response' ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span>Skopiowano</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Kopiuj Response</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="p-3.5 text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-[230px]">
                        {JSON.stringify(activeFrame.rawResponseJsonRpc, null, 2)}
                      </pre>
                    </div>
                  </>
                ) : (
                  <div className="p-6 text-xs text-slate-500 border border-slate-200 dark:border-slate-800 rounded-md">
                    Brak ramek JSON-RPC dla wybranego narzędzia. Kliknij „Wyślij Sondę JSON-RPC”, aby przechwycić wywołanie.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

import { __t } from '../lib/i18n'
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
import { useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { useModalFocus } from '../lib/modal-focus'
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
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocus(isOpen, onClose, dialogRef)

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
              : __t('nie-udalo-sie-pobrac-strumienia-p5f1ra'),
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
      setError(__t('podany-json-argumentow-wywolania-jest-vofpof'))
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
          : __t('blad-podczas-przechwytywania-ramki-json-fdi621'),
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
      ref={dialogRef}
      className="fixed inset-0 z-50 flex justify-end bg-raised/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={__t('szuflada-telemetrii-json-rpc-2-6pbfg4')}
    >
      <div className="w-full max-w-4xl h-full bg-surface border-l border-line flex flex-col overflow-hidden shadow-2xl">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-line bg-raised/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 text-accent shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                {__t('live-json-rpc-2-0-vok83h')}</h2>
              <p className="text-xs text-muted-ink font-mono">
                {__t('narzedzie-cscev3')}{' '}{activeToolName} {__t('grupa-0ea0zd')}{' '}{telemetry?.toolGroup ?? 'core'} · Transport:{' '}
                {telemetry?.transport ?? 'stdio'}
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLiveStreamEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                liveStreamEnabled
                  ? 'border-ok/40 bg-ok/10 text-ok'
                  : 'border-line text-ink'
              }`}
            >
              {liveStreamEnabled ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{liveStreamEnabled ? __t('strumien-live-aktywny-2zzvwl') : __t('strumien-live-wstrzymany-vy99ge')}</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadJsonRpcTelemetry(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{__t('odswiez-rx68qi')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={__t('zamknij-szuflade-telemetrii-json-rpc-1hz94n')}
              className="p-1.5 rounded-md text-muted-ink hover:text-ink hover:bg-raised/60 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Tool Picker + Live JSON-RPC Dispatch Probe */}
          <div className="p-3.5 rounded-lg border border-line bg-raised/60 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="min-w-0 md:col-span-6">
                <label
                  htmlFor="jsonrpc-drawer-tool-select"
                  className="block text-xs font-medium text-ink mb-1"
                >
                  {__t('sledzone-narzedzie-mcp-we-flocie-9pdcp6')}</label>
                <select aria-label={__t('szuflada-telemetrii-json-rpc-2-6pbfg4')}
                  title={activeToolName}
                  id="jsonrpc-drawer-tool-select"
                  value={activeToolName}
                  onChange={(e) => {
                    const found = availableTools.find((t) => t.toolName === e.target.value)
                    onSelectTool(e.target.value, found?.serverId)
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                >
                  {availableTools.map((t) => (
                    <option key={`${t.serverId}:${t.toolName}`} value={t.toolName} title={`${t.toolName} (${t.toolGroup})`}>
                      {t.toolName} ({t.toolGroup})
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0 md:col-span-3 flex items-center gap-3 pb-1">
                <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simulateErrorToggle}
                    onChange={(e) => setSimulateErrorToggle(e.target.checked)}
                    className="rounded border-line"
                  />
                  <span>{__t('symuluj-blad-json-rpc-32602-4l01bq')}</span>
                </label>
              </div>

              <div className="md:col-span-3 flex justify-end">
                <button
                  type="button"
                  disabled={capturing}
                  onClick={() => void handleCaptureLiveJsonRpcFrame()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{capturing ? __t('wysylanie-chr7ye') : __t('wyslij-sonde-json-rpc-f12rsa')}</span>
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="jsonrpc-custom-args"
                className="block text-xs font-mono text-muted-ink mb-1"
              >
                {__t('argumenty-szybko-testowej-ramki-tools-ul5r8o')}</label>
              <textarea aria-label={__t('argumenty-szybko-testowej-ramki-tools-ul5r8o')}
                id="jsonrpc-custom-args"
                rows={2}
                value={customArgsText}
                onChange={(e) => setCustomArgsText(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-md bg-danger/10 border border-danger/30 text-xs text-ink">
              {error}
            </div>
          )}

          {/* Telemetry Metrics Strip */}
          {telemetry && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
              <div className="p-2.5 rounded border border-line bg-raised/50">
                <div className="text-micro text-muted-ink">{__t('przechwycone-ramki-hggjoi')}</div>
                <div className="text-sm font-bold tabular-nums text-ink">
                  {telemetry.totalTracedFramesCount} ({telemetry.okFramesCount} OK / {telemetry.errorFramesCount} Err)
                </div>
              </div>
              <div className="p-2.5 rounded border border-line bg-raised/50">
                <div className="text-micro text-muted-ink">{__t('srednie-opoznienie-rtt-ihyu10')}</div>
                <div className="text-sm font-bold tabular-nums text-ok">
                  {telemetry.avgLatencyMs} ms (p95: {telemetry.p95LatencyMs} ms)
                </div>
              </div>
              <div className="p-2.5 rounded border border-line bg-raised/50">
                <div className="text-micro text-muted-ink">{__t('sredni-rozmiar-payloadu-slfyt8')}</div>
                <div className="text-sm font-bold tabular-nums text-accent">
                  {telemetry.avgPayloadBytes} B
                </div>
              </div>
              <div className="p-2.5 rounded border border-line bg-raised/50">
                <div className="text-micro text-muted-ink">{__t('serwer-docelowy-wt6yhr')}</div>
                <div className="text-xs font-semibold truncate text-ink" title={telemetry.serverName}>
                  {telemetry.serverName}
                </div>
              </div>
            </div>
          )}

          {/* Frame Selector + Raw JSON-RPC 2.0 Request & Response Inspector */}
          {telemetry && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Captured JSON-RPC Frames Stream */}
              <div className="lg:col-span-4 border border-line rounded-md overflow-hidden">
                <div className="px-3 py-2 border-b border-line bg-raised flex items-center justify-between text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-ok" />
                    <span>{__t('strumien-ramek-gahp28')}{telemetry.frames.length})</span>
                  </span>
                </div>

                <div className="divide-y divide-line max-h-[440px] overflow-y-auto">
                  {telemetry.frames.map((frame) => {
                    const isSelected = frame.frameId === activeFrame?.frameId
                    return (
                      <button
                        key={frame.frameId}
                        type="button"
                        onClick={() => setSelectedFrameId(frame.frameId)}
                        className={`w-full text-left p-2.5 space-y-1 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-accent-soft/90'
                            : 'hover:bg-raised'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-mono">
                          <span className="font-semibold text-ink truncate" title={frame.jsonRpcId}>
                            {frame.jsonRpcId}
                          </span>
                          <span
                            className={`text-micro font-semibold ${
                              frame.status === 'ok'
                                ? 'text-ok'
                                : 'text-danger'
                            }`}
                          >
                            {frame.status === 'ok' ? '200 OK' : 'RPC ERR'} · {frame.latencyMs} ms
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-mono text-muted-ink">
                          <span>Agent: {frame.agentId}</span>
                          <span>{frame.requestBytes + frame.responseBytes} B</span>
                        </div>
                        <div
                          className="text-micro font-mono text-muted-ink truncate"
                          title={`SHA-256: ${frame.payloadSha256.slice(0, 18)}… · ${formatTimestamp(frame.capturedAt)}`}
                        >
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
                    <div className="border border-line rounded-md overflow-hidden bg-raised/40">
                      <div className="px-3.5 py-2 border-b border-line flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-mono font-semibold text-accent">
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
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono rounded border border-line hover:bg-raised cursor-pointer"
                        >
                          {copiedTarget === 'request' ? (
                            <>
                              <Check className="w-3 h-3 text-ok" />
                              <span>{__t('skopiowano-qkqmur')}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>{__t('kopiuj-request-50pjqm')}</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre tabIndex={0} className="p-3.5 text-xs font-mono text-ink overflow-x-auto max-h-[210px]">
                        {JSON.stringify(activeFrame.rawRequestJsonRpc, null, 2)}
                      </pre>
                    </div>

                    {/* Raw Response JSON-RPC 2.0 */}
                    <div className="border border-line rounded-md overflow-hidden bg-raised/40">
                      <div className="px-3.5 py-2 border-b border-line flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-mono font-semibold text-ok">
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
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono rounded border border-line hover:bg-raised cursor-pointer"
                        >
                          {copiedTarget === 'response' ? (
                            <>
                              <Check className="w-3 h-3 text-ok" />
                              <span>{__t('skopiowano-qkqmur')}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>{__t('kopiuj-response-k6jcky')}</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre tabIndex={0} className="p-3.5 text-xs font-mono text-ink overflow-x-auto max-h-[230px]">
                        {JSON.stringify(activeFrame.rawResponseJsonRpc, null, 2)}
                      </pre>
                    </div>
                  </>
                ) : (
                  <div className="p-6 text-xs text-muted-ink border border-line rounded-md">
                    {__t('brak-ramek-json-rpc-dla-3xyvks')}</div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ExternalLink,
  HardDrive,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { apiRequest } from '../lib/api'
import {
  isWebAudioSupported,
  playDojoVramOverloadChime,
  unlockGpuAlertAudioContext,
} from '../lib/gpuAlertAudio'
import type {
  DojoGpuAlertNotificationMode,
  DojoRealtimeHardwareMonitorReport,
  DojoVramOverloadAlertEvent,
} from '../types'

interface DojoVramOverloadRealtimeAlertBannerProps {
  liveAlert: DojoVramOverloadAlertEvent | null
  notificationMode: DojoGpuAlertNotificationMode
  cooldownMs: number
  currentSection: string
  onChangeMode: (nextMode: DojoGpuAlertNotificationMode) => void
  onAcknowledged: () => void
  onOpenDojoMonitor: () => void
}

export function DojoVramOverloadRealtimeAlertBanner({
  liveAlert,
  notificationMode,
  cooldownMs,
  currentSection,
  onChangeMode,
  onAcknowledged,
  onOpenDojoMonitor,
}: DojoVramOverloadRealtimeAlertBannerProps) {
  const [acknowledging, setAcknowledging] = useState(false)
  const [audioFeedback, setAudioFeedback] = useState<string | null>(null)

  useEffect(() => {
    if (!liveAlert || liveAlert.acknowledged) return
    if (notificationMode === 'visual_and_audio') {
      const outcome = playDojoVramOverloadChime({
        alertId: liveAlert.alertId,
        cooldownMs,
      })
      if (outcome.reason === 'context_suspended') {
        setAudioFeedback(
          'Kliknij „Testuj Dźwięk VRAM”, aby odblokować alarm akustyczny Web Audio w przeglądarce.',
        )
      } else if (outcome.played) {
        setAudioFeedback(null)
      }
    }
  }, [liveAlert, notificationMode, cooldownMs])

  if (!liveAlert || liveAlert.acknowledged || notificationMode === 'muted') {
    return null
  }

  async function handleTestChime() {
    await unlockGpuAlertAudioContext()
    const res = playDojoVramOverloadChime({ force: true, cooldownMs })
    setAudioFeedback(
      res.played
        ? 'Odtworzono alarmowy sygnał dźwiękowy Web Audio (>90% VRAM).'
        : isWebAudioSupported()
          ? 'Przeglądarka zablokowała wyjście audio.'
          : 'Web Audio API niedostępne w tym środowisku.',
    )
  }

  async function handleAcknowledge() {
    if (!liveAlert) return
    setAcknowledging(true)
    try {
      await apiRequest<DojoRealtimeHardwareMonitorReport>(
        '/api/dojo/hardware-monitor/vram-alerts/acknowledge',
        {
          method: 'POST',
          body: { alertId: liveAlert.alertId },
        },
      )
      onAcknowledged()
    } catch {
      onAcknowledged()
    } finally {
      setAcknowledging(false)
    }
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="mx-4 sm:mx-6 mt-3 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-8 h-8 rounded-md bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5">
          <HardDrive className="w-4 h-4 motion-safe:animate-pulse" />
        </div>
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <p className="text-xs sm:text-sm font-bold tracking-tight">
              Alarm pamięci VRAM środowiska Dojo:{' '}
              <span className="font-mono tabular-nums underline decoration-rose-500">
                {liveAlert.vramUtilizationPct.toFixed(1)}%
              </span>{' '}
              (próg alarmowy &gt;{liveAlert.thresholdPct}%)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-rose-800 dark:text-rose-200/90">
            <span>
              VRAM: {liveAlert.gpuVramUsedMb} / {liveAlert.gpuVramTotalMb} MB (wolne:{' '}
              {liveAlert.gpuVramFreeMb} MB)
            </span>
            <span aria-hidden="true">·</span>
            <span>Aktywne modele: {liveAlert.activeModelsCount}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-xs">
              Dominujący model: {liveAlert.topModelLabel} ({liveAlert.topModelVramMb} MB)
            </span>
            <span aria-hidden="true">·</span>
            <span>GPU: {liveAlert.gpuUtilizationPct.toFixed(1)}%</span>
          </div>
          {audioFeedback && (
            <p className="text-[11px] text-rose-700 dark:text-rose-300">{audioFeedback}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <div
          className="inline-flex items-center p-0.5 rounded-md bg-white/80 dark:bg-slate-900/80 border border-rose-200 dark:border-rose-800"
          role="group"
          aria-label="Tryb powiadomień przekroczenia pamięci VRAM 90%"
        >
          <button
            type="button"
            onClick={() => onChangeMode('visual_and_audio')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              notificationMode === 'visual_and_audio'
                ? 'bg-rose-600 text-white'
                : 'text-rose-900 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/40'
            }`}
          >
            <Volume2 className="w-3 h-3" />
            <span>Audio + Wizualne</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('visual_only')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              notificationMode === 'visual_only'
                ? 'bg-rose-600 text-white'
                : 'text-rose-900 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/40'
            }`}
          >
            <Bell className="w-3 h-3" />
            <span>Tylko Wizualne</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('muted')}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded text-rose-900 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <VolumeX className="w-3 h-3" />
            <span>Wycisz</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleTestChime()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-100 hover:bg-rose-100 dark:hover:bg-rose-900/50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>Testuj Dźwięk VRAM</span>
        </button>

        {currentSection !== 'dojo' && (
          <button
            type="button"
            onClick={onOpenDojoMonitor}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-100 hover:bg-rose-100 dark:hover:bg-rose-900/50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Monitor Dojo</span>
          </button>
        )}

        <button
          type="button"
          disabled={acknowledging}
          onClick={() => void handleAcknowledge()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{acknowledging ? 'Potwierdzanie…' : 'Potwierdź Alarm VRAM'}</span>
        </button>
      </div>
    </div>
  )
}

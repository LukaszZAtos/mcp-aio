/**
 * Synthesizes real-time operational acoustic alerts via Web Audio API
 * when Dojo Tensor GPU utilization exceeds the 90% critical threshold.
 * Zero external audio files required; enforces cooldown deduplication.
 */

let sharedAudioContext: AudioContext | null = null
let lastChimePlayedAtMs = 0
let lastChimedAlertId: string | null = null
let lastVramChimePlayedAtMs = 0
let lastVramChimedAlertId: string | null = null

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext
}

export function isWebAudioSupported(): boolean {
  if (typeof window === 'undefined') return false
  const win = window as WindowWithWebkitAudio
  return typeof window.AudioContext === 'function' || typeof win.webkitAudioContext === 'function'
}

function getOrCreateAudioContext(): AudioContext | null {
  if (!isWebAudioSupported()) return null
  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    return sharedAudioContext
  }
  try {
    const win = window as WindowWithWebkitAudio
    const Ctor = window.AudioContext ?? win.webkitAudioContext
    if (!Ctor) return null
    sharedAudioContext = new Ctor()
    return sharedAudioContext
  } catch {
    return null
  }
}

export async function unlockGpuAlertAudioContext(): Promise<boolean> {
  const ctx = getOrCreateAudioContext()
  if (!ctx) return false
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume()
    } catch {
      return false
    }
  }
  return ctx.state === 'running'
}

export function playDojoGpuOverloadChime(options?: {
  force?: boolean
  cooldownMs?: number
  alertId?: string | null
}): {
  played: boolean
  reason: 'played' | 'cooldown' | 'duplicate_alert' | 'audio_unsupported' | 'context_suspended'
} {
  const force = options?.force ?? false
  const cooldownMs = Math.max(2000, options?.cooldownMs ?? 8000)
  const alertId = options?.alertId ?? null
  const nowMs = Date.now()

  if (!force) {
    if (alertId && lastChimedAlertId === alertId) {
      return { played: false, reason: 'duplicate_alert' }
    }
    if (nowMs - lastChimePlayedAtMs < cooldownMs) {
      return { played: false, reason: 'cooldown' }
    }
  }

  const ctx = getOrCreateAudioContext()
  if (!ctx) {
    return { played: false, reason: 'audio_unsupported' }
  }

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined)
    if (!force) {
      return { played: false, reason: 'context_suspended' }
    }
  }

  try {
    const start = ctx.currentTime + 0.01

    // Dual-pulse operational alert tone: A5 (880 Hz) -> D6 (1174.66 Hz) -> E6 (1318.51 Hz)
    const scheduleTone = (freqHz: number, offsetSec: number, durationSec: number, peakGain: number) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freqHz, start + offsetSec)

      gain.gain.setValueAtTime(0.0001, start + offsetSec)
      gain.gain.exponentialRampToValueAtTime(peakGain, start + offsetSec + 0.018)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offsetSec + durationSec)

      osc.connect(gain)
      gain.connect(ctx.destination)

      osc.start(start + offsetSec)
      osc.stop(start + offsetSec + durationSec + 0.01)
    }

    scheduleTone(880, 0, 0.14, 0.16)
    scheduleTone(1174.66, 0.17, 0.16, 0.18)
    scheduleTone(1318.51, 0.36, 0.18, 0.14)

    lastChimePlayedAtMs = nowMs
    if (alertId) {
      lastChimedAlertId = alertId
    }
    return { played: true, reason: 'played' }
  } catch {
    return { played: false, reason: 'audio_unsupported' }
  }
}

export function playDojoVramOverloadChime(options?: {
  force?: boolean
  cooldownMs?: number
  alertId?: string | null
}): {
  played: boolean
  reason: 'played' | 'cooldown' | 'duplicate_alert' | 'audio_unsupported' | 'context_suspended'
} {
  const force = options?.force ?? false
  const cooldownMs = Math.max(2000, options?.cooldownMs ?? 7000)
  const alertId = options?.alertId ?? null
  const nowMs = Date.now()

  if (!force) {
    if (alertId && lastVramChimedAlertId === alertId) {
      return { played: false, reason: 'duplicate_alert' }
    }
    if (nowMs - lastVramChimePlayedAtMs < cooldownMs) {
      return { played: false, reason: 'cooldown' }
    }
  }

  const ctx = getOrCreateAudioContext()
  if (!ctx) {
    return { played: false, reason: 'audio_unsupported' }
  }

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined)
    if (!force) {
      return { played: false, reason: 'context_suspended' }
    }
  }

  try {
    const start = ctx.currentTime + 0.01

    // Distinct 4-pulse VRAM >90% critical memory pressure chime: C6 (1046.50 Hz) -> E6 (1318.51 Hz) -> G6 (1567.98 Hz) -> B6 (1975.53 Hz)
    const scheduleVramTone = (
      freqHz: number,
      offsetSec: number,
      durationSec: number,
      peakGain: number,
      wave: OscillatorType = 'sine',
    ) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = wave
      osc.frequency.setValueAtTime(freqHz, start + offsetSec)

      gain.gain.setValueAtTime(0.0001, start + offsetSec)
      gain.gain.exponentialRampToValueAtTime(peakGain, start + offsetSec + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offsetSec + durationSec)

      osc.connect(gain)
      gain.connect(ctx.destination)

      osc.start(start + offsetSec)
      osc.stop(start + offsetSec + durationSec + 0.01)
    }

    scheduleVramTone(1046.5, 0, 0.12, 0.17, 'triangle')
    scheduleVramTone(1318.51, 0.14, 0.12, 0.18, 'triangle')
    scheduleVramTone(1567.98, 0.28, 0.13, 0.19, 'sine')
    scheduleVramTone(1975.53, 0.43, 0.18, 0.16, 'sine')

    lastVramChimePlayedAtMs = nowMs
    if (alertId) {
      lastVramChimedAlertId = alertId
    }
    return { played: true, reason: 'played' }
  } catch {
    return { played: false, reason: 'audio_unsupported' }
  }
}

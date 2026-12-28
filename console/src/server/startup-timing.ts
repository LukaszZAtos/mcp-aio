// Fixed labels only. Never include a path, store content or request data.
type StartupPhase = 'modules' | 'home' | 'migration' | 'setup' | 'init' | 'integrity' | 'seed' | 'extensions' | 'routes' | 'listen'

export function startupTiming(
  now = () => performance.now(),
  warn = (message: string) => console.warn(message),
) {
  let previous = 0
  let finished = false
  const phasesMs: Partial<Record<StartupPhase, number>> = {}
  return (phase: StartupPhase) => {
    if (finished) return
    const elapsed = now()
    phasesMs[phase] = Math.round(elapsed - previous)
    previous = elapsed
    if (phase !== 'listen') return
    finished = true
    if (process.env.AGENT_ENV_STARTUP_PROFILE === '1') {
      const { user, system } = process.cpuUsage()
      warn(JSON.stringify({
        level: 'info', msg: 'console_startup_profile', durationMs: Math.round(elapsed),
        processCpuMs: Math.round((user + system) / 1000), phasesMs,
      }))
    }
    if (elapsed < 5000) return
    const { user, system } = process.cpuUsage()
    warn(JSON.stringify({
      level: 'warning', msg: 'console_startup_slow', durationMs: Math.round(elapsed),
      processCpuMs: Math.round((user + system) / 1000), phasesMs,
    }))
  }
}

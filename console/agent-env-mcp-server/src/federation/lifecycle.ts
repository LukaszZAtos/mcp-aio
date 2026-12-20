/**
 * R358 / T112: federation upstream lifecycle (path A step 1).
 *
 * A record can be in one of four states. Step 1 only creates records in
 * `probing` or `disabled` and moves between those two on create/update; the
 * probe transitions are pure helpers for the next task and do no I/O here.
 */
export const UPSTREAM_STATUSES = ['probing', 'ready', 'degraded', 'disabled'] as const

export type UpstreamStatus = (typeof UPSTREAM_STATUSES)[number]

export function isUpstreamStatus(value: unknown): value is UpstreamStatus {
  return typeof value === 'string' && (UPSTREAM_STATUSES as readonly string[]).includes(value)
}

/** A new enabled record starts in `probing`; a disabled one starts in `disabled`. */
export function initialUpstreamStatus(enabled: boolean): UpstreamStatus {
  return enabled ? 'probing' : 'disabled'
}

/**
 * Create or update resets an enabled record to `probing`, because no verified
 * snapshot exists for the new URL or auth reference. `enabled: false` turns it
 * off. A later probe task moves it to `ready` or `degraded`.
 */
export function upstreamStatusAfterUpdate(enabled: boolean): UpstreamStatus {
  return initialUpstreamStatus(enabled)
}

export function upstreamStatusAfterDisable(): UpstreamStatus {
  return 'disabled'
}

export function upstreamStatusAfterEnable(): UpstreamStatus {
  return 'probing'
}

export function upstreamStatusAfterProbeSuccess(): UpstreamStatus {
  return 'ready'
}

export function upstreamStatusAfterProbeFailure(): UpstreamStatus {
  return 'degraded'
}

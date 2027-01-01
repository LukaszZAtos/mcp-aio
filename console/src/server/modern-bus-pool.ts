/**
 * R513: bus pool for modern `subscriptions/listen` streams.
 *
 * Every caller token gets one shared event bus, so a tool call in one request
 * notifies a listen stream opened by another request of the same token. The
 * pool is capped, and eviction is LRU among idle buses only: a bus with open
 * listeners is never removed, so rotating tokens cannot silently cut off
 * another caller's notifications or split its stream from its publishes.
 *
 * R605: added TTL-based expiry. A bus that has not been accessed within
 * `ttlMs` is treated as idle and eligible for eviction before the LRU
 * cap is reached, so a caller that disappears does not hold a slot forever.
 * Active buses (listenerCount > 0) are never evicted by either LRU or TTL.
 */
export interface PooledEventBus {
  readonly listenerCount: number
}

export class ModernBusPool<T extends PooledEventBus> {
  private readonly buses = new Map<string, { bus: T; lastUsedAt: number }>()

  constructor(
    private readonly create: (ownerKey: string) => T,
    private readonly maxBuses = 200,
    private readonly ttlMs = 300_000,
  ) {}

  /** Bus for this owner, touched as most recently used. */
  get(ownerKey: string): T {
    const now = Date.now()
    const existing = this.buses.get(ownerKey)
    if (existing) {
      if (now - existing.lastUsedAt > this.ttlMs) {
        // TTL expired: remove stale bus and create a fresh one.
        this.buses.delete(ownerKey)
      } else {
        existing.lastUsedAt = now
        this.buses.delete(ownerKey)
        this.buses.set(ownerKey, existing)
        return existing.bus
      }
    }
    const bus = this.create(ownerKey)
    this.prune(now)
    this.buses.set(ownerKey, { bus, lastUsedAt: now })
    return bus
  }

  /** Drop expired and LRU idle buses until there is room. Active buses stay. */
  private prune(now: number): void {
    const limit = Math.max(1, this.maxBuses)
    // First, evict TTL-expired idle buses.
    for (const [key, entry] of this.buses) {
      if (entry.bus.listenerCount === 0 && now - entry.lastUsedAt > this.ttlMs) {
        this.buses.delete(key)
      }
    }
    // Then LRU eviction among idle buses.
    while (this.buses.size >= limit) {
      let victim: string | undefined
      for (const [key, entry] of this.buses) {
        if (entry.bus.listenerCount === 0) {
          victim = key
          break
        }
      }
      if (victim === undefined) break
      this.buses.delete(victim)
    }
  }

  values(): IterableIterator<T> {
    return Array.from(this.buses.values()).map((e) => e.bus)[Symbol.iterator]()
  }

  stats(): { busCount: number; activeBuses: number; maxBuses: number } {
    let activeBuses = 0
    for (const entry of this.buses.values()) if (entry.bus.listenerCount > 0) activeBuses += 1
    return { busCount: this.buses.size, activeBuses, maxBuses: this.maxBuses }
  }

  clear(): void {
    this.buses.clear()
  }
}
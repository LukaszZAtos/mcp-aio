/**
 * R513: bus pool for modern `subscriptions/listen` streams.
 *
 * Every caller token gets one shared event bus, so a tool call in one request
 * notifies a listen stream opened by another request of the same token. The
 * pool is capped, and eviction is LRU among idle buses only: a bus with open
 * listeners is never removed, so rotating tokens cannot silently cut off
 * another caller's notifications or split its stream from its publishes.
 */
export interface PooledEventBus {
  readonly listenerCount: number
}

export class ModernBusPool<T extends PooledEventBus> {
  private readonly buses = new Map<string, T>()

  constructor(
    private readonly create: (ownerKey: string) => T,
    private readonly maxBuses = 200,
  ) {}

  /** Bus for this owner, touched as most recently used. */
  get(ownerKey: string): T {
    const existing = this.buses.get(ownerKey)
    if (existing) {
      this.buses.delete(ownerKey)
      this.buses.set(ownerKey, existing)
      return existing
    }
    const bus = this.create(ownerKey)
    this.pruneIdle()
    this.buses.set(ownerKey, bus)
    return bus
  }

  /** Drop the least recently used idle buses until there is room. Active buses stay. */
  private pruneIdle(): void {
    const limit = Math.max(1, this.maxBuses)
    while (this.buses.size >= limit) {
      let victim: string | undefined
      for (const [key, bus] of this.buses) {
        if (bus.listenerCount === 0) {
          victim = key
          break
        }
      }
      if (victim === undefined) break
      this.buses.delete(victim)
    }
  }

  values(): IterableIterator<T> {
    return this.buses.values()
  }

  stats(): { busCount: number; activeBuses: number; maxBuses: number } {
    let activeBuses = 0
    for (const bus of this.buses.values()) if (bus.listenerCount > 0) activeBuses += 1
    return { busCount: this.buses.size, activeBuses, maxBuses: this.maxBuses }
  }

  clear(): void {
    this.buses.clear()
  }
}

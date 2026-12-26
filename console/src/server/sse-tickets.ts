/**
 * R515: bounded table of short-lived one-time SSE tickets.
 *
 * Tickets are grouped by caller token. Expired tickets are reclaimed first;
 * when the global or per-caller cap is reached the request is refused with a
 * wait time instead of evicting a live ticket that another caller is about
 * to exchange for a stream.
 */
export interface SseTicketGrant {
  expiresAt: number
  ownerKey?: string
}

export type SseTicketReserve =
  | { ok: true }
  | { ok: false; reason: 'caller' | 'total'; retryAfterSec: number; limit: number }

export const SSE_TICKETS_PER_CALLER = 10

export function reserveSseTicket<T extends SseTicketGrant>(
  tickets: Map<string, T>,
  ticket: string,
  ownerKey: string,
  entry: T,
  maxTickets: number,
  maxPerCaller: number,
  now: number,
): SseTicketReserve {
  for (const [k, v] of tickets.entries()) {
    if (v.expiresAt <= now) tickets.delete(k)
  }
  const waitSec = (predicate: (v: T) => boolean): number => {
    let earliest = Number.POSITIVE_INFINITY
    for (const v of tickets.values()) {
      if (predicate(v) && v.expiresAt < earliest) earliest = v.expiresAt
    }
    return Number.isFinite(earliest) ? Math.max(1, Math.ceil((earliest - now) / 1000)) : 1
  }
  const perCallerLimit = Math.max(1, maxPerCaller)
  let owned = 0
  for (const v of tickets.values()) if ((v.ownerKey ?? '') === ownerKey) owned += 1
  if (owned >= perCallerLimit) {
    return { ok: false, reason: 'caller', limit: perCallerLimit, retryAfterSec: waitSec((v) => (v.ownerKey ?? '') === ownerKey) }
  }
  const totalLimit = Math.max(1, maxTickets)
  if (tickets.size >= totalLimit) {
    return { ok: false, reason: 'total', limit: totalLimit, retryAfterSec: waitSec(() => true) }
  }
  tickets.set(ticket, { ...entry, ownerKey })
  return { ok: true }
}

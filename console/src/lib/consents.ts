/**
 * Defensive view model for the R123 out-of-band approvals console view
 * (`?view=consents`). Reads GET /api/consents/oob and posts decisions to
 * POST /api/consents/oob/:id/decide.
 *
 * The ledger contains only ids, action/tool names, digests, profile/token ids
 * and timestamps. This parser keeps only safe display fields: never the digest,
 * tokenId, sessionId, agent, requestedBy/decidedBy, decisionNote or any raw
 * record extras.
 */

export const OOB_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'expired',
  'consumed',
] as const

export type OobApprovalStatus = (typeof OOB_APPROVAL_STATUSES)[number]
export type OobApprovalDecision = 'approved' | 'rejected'

export interface OobApprovalView {
  id: string
  tool: string
  action: string | null
  profileId: string | null
  status: OobApprovalStatus
  createdAt: string | null
  expiresAt: string | null
  decidedAt: string | null
}

export interface OobApprovalsPageView {
  enabled: boolean
  approvals: OobApprovalView[]
  statusCounts: Record<OobApprovalStatus, number>
  skippedItems: number
}

export interface ConsentsFilters {
  status: OobApprovalStatus | null
  showAll: boolean
}

export const DEFAULT_CONSENTS_FILTERS: ConsentsFilters = {
  status: null,
  showAll: false,
}

export type ConsentsErrorState = 'forbidden' | 'missing' | 'invalid' | 'network' | 'failed'
export type ConsentDecisionErrorState =
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'invalid'
  | 'missing'
  | 'network'
  | 'failed'

const ID_LIMIT = 160
const TEXT_LIMIT = 140

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function cleanText(value: unknown, limit = TEXT_LIMIT): string | null {
  if (typeof value !== 'string') return null
  const clean = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit)
  return clean || null
}

function isoOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function nonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export function isOobApprovalStatus(value: unknown): value is OobApprovalStatus {
  return typeof value === 'string' && (OOB_APPROVAL_STATUSES as readonly string[]).includes(value)
}

function emptyStatusCounts(): Record<OobApprovalStatus, number> {
  return { pending: 0, approved: 0, rejected: 0, expired: 0, consumed: 0 }
}

/** Parse one approval record; returns null for malformed rows. */
export function parseOobApproval(raw: unknown): OobApprovalView | null {
  const row = recordOf(raw)
  if (!row) return null
  const id = cleanText(row.id, ID_LIMIT)
  const tool = cleanText(row.tool, TEXT_LIMIT)
  if (!id || !tool || !isOobApprovalStatus(row.status)) return null
  return {
    id,
    tool,
    action: cleanText(row.action, TEXT_LIMIT),
    profileId: cleanText(row.profileId, TEXT_LIMIT),
    status: row.status,
    createdAt: isoOrNull(row.createdAt),
    expiresAt: isoOrNull(row.expiresAt),
    decidedAt: isoOrNull(row.decidedAt),
  }
}

/**
 * Parse GET /api/consents/oob. Returns null when the body has no readable
 * approvals array; malformed rows are skipped. A missing `enabled` field stays
 * true for compatibility with older servers; explicit `false` shows the
 * disabled state.
 */
export function parseOobApprovalsPage(raw: unknown): OobApprovalsPageView | null {
  const source = recordOf(raw)
  if (!source) return null
  if (source.ok === false) return null
  if (!Array.isArray(source.approvals)) return null
  const approvals: OobApprovalView[] = []
  let skippedItems = 0
  for (const entry of source.approvals) {
    const item = parseOobApproval(entry)
    if (!item) {
      skippedItems += 1
      continue
    }
    approvals.push(item)
  }
  const counts = emptyStatusCounts()
  const rawCounts = recordOf(source.statusCounts)
  if (rawCounts) {
    for (const status of OOB_APPROVAL_STATUSES) counts[status] = nonNegativeInt(rawCounts[status])
  } else {
    for (const item of approvals) counts[item.status] += 1
  }
  return {
    enabled: source.enabled !== false,
    approvals,
    statusCounts: counts,
    skippedItems,
  }
}

/** Parse POST /api/consents/oob/:id/decide success body `{ ok: true, approval }`. */
export function parseOobDecisionResult(raw: unknown): OobApprovalView | null {
  const source = recordOf(raw)
  if (!source || source.ok !== true) return null
  return parseOobApproval(source.approval)
}

/** Build the read path. `showAll` maps to the API/CLI `all=1` flag. */
export function consentsRequestPath(
  filters: ConsentsFilters = DEFAULT_CONSENTS_FILTERS,
): string {
  const params = new URLSearchParams()
  if (filters.showAll) params.set('all', '1')
  if (filters.status) params.set('status', filters.status)
  const query = params.toString()
  return query ? `/api/consents/oob?${query}` : '/api/consents/oob'
}

export function consentDecisionPath(id: string): string {
  return `/api/consents/oob/${encodeURIComponent(id)}/decide`
}

function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('status' in error)) return undefined
  const status = (error as { status?: unknown }).status
  return typeof status === 'number' ? status : undefined
}

/** Map a GET /api/consents/oob failure to a readable view state. */
export function classifyConsentsError(error: unknown): ConsentsErrorState {
  const status = errorStatus(error)
  if (status === undefined) return 'network'
  if (status === 401 || status === 403) return 'forbidden'
  if (status === 404 || status === 405) return 'missing'
  if (status === 400) return 'invalid'
  return 'failed'
}

/** Map a POST decide failure to a readable dialog error state. */
export function classifyConsentDecisionError(error: unknown): ConsentDecisionErrorState {
  const status = errorStatus(error)
  if (status === undefined) return 'network'
  if (status === 401 || status === 403) return 'forbidden'
  if (status === 400) return 'invalid'
  if (status === 404) return 'not_found'
  if (status === 405) return 'missing'
  if (status === 409) return 'conflict'
  return 'failed'
}

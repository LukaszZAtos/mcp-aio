/**
 * Guard for the R85 feedback console route (`?view=feedback`).
 *
 * - The defensive parser reads a full GET /api/feedback page, shortens long
 *   messages, skips malformed rows and keeps only safe display fields.
 * - Bad bodies return null and API failures map to readable view states.
 * - The route is registered in the sidebar, palette source, width proof, axe
 *   scan and six-language catalog.
 * - The real FeedbackView renders the full list with counts, cursor paging,
 *   empty state, disabled/403 state, missing endpoint and invalid data without
 *   crashing or showing raw feedback.jsonl secrets.
 *
 * Run from console/:
 *   npx tsx tests/feedback-view.test.ts
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'

import {
  FEEDBACK_RANGES,
  FEEDBACK_REVIEW_STATUSES,
  FEEDBACK_TYPES,
  classifyFeedbackError,
  classifyFeedbackReviewError,
  composeFeedbackFiltersUrl,
  DEFAULT_FEEDBACK_FILTERS,
  feedbackRequestPath,
  feedbackReviewPath,
  hasActiveFeedbackFilters,
  parseFeedbackFilters,
  parseFeedbackItem,
  parseFeedbackPage,
  parseFeedbackReviewResult,
  shortenFeedbackMessage,
} from '../src/lib/feedback.ts'
import {
  classifyConsentDecisionError,
  classifyConsentsError,
  consentDecisionPath,
  consentsRequestPath,
  DEFAULT_CONSENTS_FILTERS,
  OOB_APPROVAL_STATUSES,
  parseOobApprovalsPage,
  parseOobDecisionResult,
} from '../src/lib/consents.ts'

const consoleRoot = process.cwd()

// --- pure parser: full, bad rows, counts, cursor, shortening -----------------
const longMessage = `${'Long feedback message '.repeat(20)}SECRET_TAIL`
const full = parseFeedbackPage({
  ok: true,
  generatedAt: '2026-12-17T10:00:00.000Z',
  items: [
    {
      id: 'fb-1',
      ts: '2026-12-17T09:55:00.000Z',
      type: 'bug',
      message: longMessage,
      tool: 'tool_search',
      agent: 'agent-secret-value',
      sessionId: 'session-secret-value',
      extraSecret: 'TOP_SECRET_VALUE',
    },
    { id: 'fb-2', ts: '2026-12-17T09:50:00.000Z', type: 'missing_capability', message: '  No   image tool  ' },
    { id: 'bad-ts', ts: 'not-a-date', type: 'bug', message: 'skip me' },
    { id: 'bad-type', ts: '2026-12-17T09:40:00.000Z', type: 'made_up', message: 'skip me too' },
    { id: '', ts: '2026-12-17T09:30:00.000Z', type: 'other', message: 'no id' },
    'not-an-object',
  ],
  total: 12,
  limit: 50,
  nextCursor: 'cursor-2',
  counts: {
    byType: { bug: 7, missing_capability: 3, other: 2, unknown: 99, performance: -4 },
    byTool: { tool_search: 8, unspecified: 4, memory_get: 2, bad: -1 },
  },
})
assert.ok(full, 'full page parses')
assert.equal(full.generatedAt, '2026-12-17T10:00:00.000Z')
assert.equal(full.total, 12)
assert.equal(full.limit, 50)
assert.equal(full.nextCursor, 'cursor-2')
assert.equal(full.items.length, 2)
assert.equal(full.skippedItems, 4)
assert.equal(full.items[0]?.id, 'fb-1')
assert.equal(full.items[0]?.type, 'bug')
assert.equal(full.items[0]?.tool, 'tool_search')
assert.ok(longMessage.startsWith(full.items[0]!.message.replace(/…$/, '')), 'shortened message keeps the start')
assert.ok(full.items[0]!.message.endsWith('…'), 'shortened message ends with an ellipsis')
assert.equal(full.items[0]!.message.length, 240)
assert.ok(!full.items[0]!.message.includes('SECRET_TAIL'), 'long tail is cut')
assert.equal(full.items[1]?.message, 'No image tool', 'message whitespace is collapsed')
assert.equal(full.items[1]?.tool, null, 'missing tool is null')
assert.equal(full.items[0]?.reviewStatus, 'new', 'missing reviewStatus defaults to new')
assert.equal(full.items[0]?.suspicious, false, 'missing suspicious defaults to false')
assert.deepEqual(full.statusCounts, { new: 2, reviewed: 0, quarantined: 0 }, 'status counts fall back to parsed items')
assert.ok(!JSON.stringify(full).includes('_untrustedContent'), 'untrusted envelope is not kept in the view model')
assert.deepEqual(full.countsByType, {
  missing_capability: 3,
  bug: 7,
  unclear_documentation: 0,
  unexpected_response: 0,
  unhelpful_error: 0,
  performance: 0,
  other: 2,
})
assert.deepEqual(full.byTool, [
  { tool: 'tool_search', count: 8 },
  { tool: 'unspecified', count: 4 },
  { tool: 'memory_get', count: 2 },
])
assert.ok(!JSON.stringify(full).includes('agent-secret-value'), 'agent is not kept')
assert.ok(!JSON.stringify(full).includes('session-secret-value'), 'session is not kept')
assert.ok(!JSON.stringify(full).includes('TOP_SECRET_VALUE'), 'raw extra fields are not kept')

assert.equal(shortenFeedbackMessage('  a\n\nb  '), 'a b')
assert.equal(shortenFeedbackMessage('a'.repeat(300), 20), `${'a'.repeat(19)}…`)

// Counts fallback from the visible page when the counts object is missing.
const fallback = parseFeedbackPage({
  ok: true,
  items: [
    { id: '1', ts: '2026-12-17T09:00:00.000Z', type: 'bug', message: 'x', tool: 'task_list' },
    { id: '2', ts: '2026-12-17T08:00:00.000Z', type: 'bug', message: 'y' },
  ],
})
assert.ok(fallback)
assert.equal(fallback.countsByType.bug, 2)
assert.deepEqual(fallback.byTool, [
  { tool: 'task_list', count: 1 },
  { tool: 'unspecified', count: 1 },
])
assert.equal(fallback.total, 2)
assert.equal(fallback.limit, 50)
assert.equal(fallback.nextCursor, null)
assert.equal(fallback.generatedAt, null)
assert.equal(fallback.skippedItems, 0)

// Defensive empty/bad responses.
const empty = parseFeedbackPage({ ok: true, items: [], total: 0, counts: { byType: {}, byTool: {} } })
assert.ok(empty)
assert.equal(empty.items.length, 0)
assert.equal(empty.total, 0)
assert.equal(parseFeedbackPage(null), null)
assert.equal(parseFeedbackPage('nope'), null)
assert.equal(parseFeedbackPage([]), null)
assert.equal(parseFeedbackPage({ ok: true }), null)
assert.equal(parseFeedbackPage({ ok: true, items: 'nope' }), null)
assert.equal(parseFeedbackPage({ ok: false, items: [] }), null)

assert.equal(feedbackRequestPath(), '/api/feedback?limit=50')
assert.equal(feedbackRequestPath('cursor-2'), '/api/feedback?limit=50&cursor=cursor-2')

// R117: review fields, status counts, review result parser and review errors.
const reviewItem = parseFeedbackItem({
  id: 'fb-r',
  ts: '2026-12-17T09:00:00.000Z',
  type: 'bug',
  message: 'Review me',
  reviewStatus: 'quarantined',
  suspicious: true,
  reviewedBy: 'operator-secret',
  extraSecret: 'SECRET',
})
assert.ok(reviewItem)
assert.equal(reviewItem.reviewStatus, 'quarantined')
assert.equal(reviewItem.suspicious, true)
assert.ok(!JSON.stringify(reviewItem).includes('operator-secret'), 'reviewer identity is not kept')
assert.equal(parseFeedbackItem({ ...reviewItem, reviewStatus: 'made_up' })?.reviewStatus, 'new', 'unknown review status falls back to new')
assert.equal(parseFeedbackItem({ ...reviewItem, suspicious: 'yes' })?.suspicious, false, 'non-boolean suspicious is false')
const reviewPage = parseFeedbackPage({
  ok: true,
  items: [
    { id: 'r1', ts: '2026-12-17T09:00:00.000Z', type: 'bug', message: 'one', reviewStatus: 'new', suspicious: true },
    { id: 'r2', ts: '2026-12-17T08:00:00.000Z', type: 'bug', message: 'two', reviewStatus: 'reviewed' },
    { id: 'r3', ts: '2026-12-17T07:00:00.000Z', type: 'bug', message: 'three', reviewStatus: 'quarantined' },
  ],
  total: 3,
  statusCounts: { new: 5, reviewed: 4, quarantined: 3, ignored: 99 },
  counts: { byType: { bug: 3 }, byTool: { tool_search: 3 } },
})
assert.ok(reviewPage)
assert.deepEqual(reviewPage.statusCounts, { new: 5, reviewed: 4, quarantined: 3 })
assert.equal(reviewPage.items[0]?.suspicious, true)
assert.equal(reviewPage.items[1]?.reviewStatus, 'reviewed')
assert.equal(reviewPage.items[2]?.reviewStatus, 'quarantined')
assert.equal(parseFeedbackReviewResult({ ok: true, item: reviewItem })?.reviewStatus, 'quarantined')
assert.equal(parseFeedbackReviewResult({ ok: false, item: reviewItem }), null)
assert.equal(parseFeedbackReviewResult({ ok: true, item: { id: 'bad' } }), null)
assert.equal(feedbackReviewPath('fb/1 x'), '/api/feedback/fb%2F1%20x/review')
assert.deepEqual(FEEDBACK_REVIEW_STATUSES, ['new', 'reviewed', 'quarantined'])
assert.equal(classifyFeedbackReviewError({ status: 401 }), 'forbidden')
assert.equal(classifyFeedbackReviewError({ status: 403 }), 'forbidden')
assert.equal(classifyFeedbackReviewError({ status: 400 }), 'invalid')
assert.equal(classifyFeedbackReviewError({ status: 404 }), 'not_found')
assert.equal(classifyFeedbackReviewError({ status: 500 }), 'failed')
assert.equal(classifyFeedbackReviewError(new Error('network')), 'failed')

// --- R90 filters: parsing, URL state and request paths ----------------------
assert.deepEqual(parseFeedbackFilters(''), DEFAULT_FEEDBACK_FILTERS)
assert.deepEqual(parseFeedbackFilters('?view=feedback&lang=en'), DEFAULT_FEEDBACK_FILTERS)
assert.deepEqual(parseFeedbackFilters('?type=bug&tool=tool_search&range=week'), {
  type: 'bug',
  tool: 'tool_search',
  status: null,
  range: 'week',
  from: null,
  to: null,
})
assert.deepEqual(parseFeedbackFilters('?type=made_up&tool=%20%20&range=year'), DEFAULT_FEEDBACK_FILTERS)
assert.deepEqual(parseFeedbackFilters('?type=other&tool=memory_get&range=all&from=bad&to=bad'), {
  type: 'other',
  tool: 'memory_get',
  status: null,
  range: 'all',
  from: null,
  to: null,
})
assert.deepEqual(parseFeedbackFilters('?status=quarantined'), { ...DEFAULT_FEEDBACK_FILTERS, status: 'quarantined' })
assert.deepEqual(parseFeedbackFilters('?status=made_up'), DEFAULT_FEEDBACK_FILTERS, 'unknown status falls back to all')
const customFrom = '2026-12-01T00:00:00.000Z'
const customTo = '2026-12-02T00:00:00.000Z'
assert.deepEqual(parseFeedbackFilters(`?range=custom&from=${encodeURIComponent(customFrom)}&to=${encodeURIComponent(customTo)}`), {
  type: null,
  tool: null,
  status: null,
  range: 'custom',
  from: customFrom,
  to: customTo,
})
assert.deepEqual(parseFeedbackFilters('?range=custom&from=bad&to=2026-12-02T00:00:00.000Z'), DEFAULT_FEEDBACK_FILTERS)
assert.deepEqual(
  parseFeedbackFilters('?range=custom&from=2026-12-03T00:00:00.000Z&to=2026-12-02T00:00:00.000Z'),
  DEFAULT_FEEDBACK_FILTERS,
  'from after to falls back to all',
)
assert.equal(hasActiveFeedbackFilters(DEFAULT_FEEDBACK_FILTERS), false)
assert.equal(hasActiveFeedbackFilters({ ...DEFAULT_FEEDBACK_FILTERS, type: 'bug' }), true)
assert.equal(hasActiveFeedbackFilters({ ...DEFAULT_FEEDBACK_FILTERS, tool: 'tool_search' }), true)
assert.equal(hasActiveFeedbackFilters({ ...DEFAULT_FEEDBACK_FILTERS, range: 'month' }), true)
assert.equal(hasActiveFeedbackFilters({ ...DEFAULT_FEEDBACK_FILTERS, status: 'reviewed' }), true)
assert.equal(
  composeFeedbackFiltersUrl('?view=feedback', { ...DEFAULT_FEEDBACK_FILTERS, status: 'quarantined' }),
  '?view=feedback&status=quarantined',
  'status filter is written to the URL',
)
assert.equal(
  composeFeedbackFiltersUrl('?view=feedback&status=quarantined', DEFAULT_FEEDBACK_FILTERS),
  '?view=feedback',
  'clearing removes the status filter',
)
assert.equal(
  feedbackRequestPath(null, { ...DEFAULT_FEEDBACK_FILTERS, status: 'reviewed' }),
  '/api/feedback?limit=50&status=reviewed',
  'status filter is sent on read',
)
assert.equal(
  composeFeedbackFiltersUrl('?view=feedback&lang=en', DEFAULT_FEEDBACK_FILTERS),
  '?view=feedback&lang=en',
  'defaults do not clutter the URL',
)
assert.equal(
  composeFeedbackFiltersUrl('?view=feedback&lang=en', { ...DEFAULT_FEEDBACK_FILTERS, type: 'bug', tool: 'tool_search', range: 'week' }),
  '?view=feedback&lang=en&type=bug&tool=tool_search&range=week',
  'active filters are added next to view and lang',
)
assert.equal(
  composeFeedbackFiltersUrl('?view=feedback&lang=en&type=bug&tool=tool_search&range=week', DEFAULT_FEEDBACK_FILTERS),
  '?view=feedback&lang=en',
  'clearing filters removes filter parameters only',
)
const customUrl = composeFeedbackFiltersUrl('?view=feedback', {
  ...DEFAULT_FEEDBACK_FILTERS,
  range: 'custom',
  from: customFrom,
  to: customTo,
})
assert.ok(customUrl.includes('range=custom'), 'custom range is written to URL')
assert.ok(customUrl.includes('from=2026-12-01'), 'custom from is written to URL')
assert.ok(customUrl.includes('to=2026-12-02'), 'custom to is written to URL')
assert.equal(
  feedbackRequestPath('cursor-9', { ...DEFAULT_FEEDBACK_FILTERS, type: 'bug', tool: 'tool_search', range: 'week' }),
  '/api/feedback?limit=50&type=bug&tool=tool_search&range=week&cursor=cursor-9',
)
const customPath = feedbackRequestPath(null, {
  ...DEFAULT_FEEDBACK_FILTERS,
  range: 'custom',
  from: customFrom,
  to: customTo,
})
const customParams = new URL(customPath, 'http://127.0.0.1').searchParams
assert.equal(customParams.get('range'), 'custom')
assert.equal(customParams.get('from'), customFrom)
assert.equal(customParams.get('to'), customTo)
assert.ok(!customPath.includes('cursor='), 'filtered first page has no cursor')
assert.equal(FEEDBACK_RANGES.join(','), 'hour,day,week,month,all,custom')
assert.equal(classifyFeedbackError({ status: 401 }), 'forbidden')
assert.equal(classifyFeedbackError({ status: 403 }), 'forbidden')
assert.equal(classifyFeedbackError({ status: 404 }), 'missing')
assert.equal(classifyFeedbackError({ status: 405 }), 'missing')
assert.equal(classifyFeedbackError({ status: 400 }), 'invalid')
assert.equal(classifyFeedbackError({ status: 500 }), 'failed')
assert.equal(classifyFeedbackError(new Error('network')), 'failed')

// --- route registration and catalog coverage --------------------------------
const appSource = readFileSync(join(consoleRoot, 'src', 'App.tsx'), 'utf8')
assert.ok(appSource.includes("id: 'feedback'"), 'sidebar has the feedback route')
assert.ok(appSource.includes("labelKey: 'nav.feedback'"), 'sidebar label uses the catalog key')
assert.ok(appSource.includes('FeedbackView'), 'App lazy-loads FeedbackView')
assert.ok(appSource.includes("section === 'feedback'"), 'App renders FeedbackView for the route')
assert.ok(readFileSync(join(consoleRoot, 'src', 'types.ts'), 'utf8').includes("| 'feedback'"), 'NavSection includes feedback')
assert.ok(readFileSync(join(consoleRoot, 'scripts', 'i18n-widths.mts'), 'utf8').includes("id: 'feedback'"), 'width proof includes feedback')
assert.ok(readFileSync(join(consoleRoot, 'scripts', 'axe-scan.mts'), 'utf8').includes("'feedback'"), 'axe scan includes feedback')
const base = JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-base.json'), 'utf8')) as Array<{ key: string }>
const baseKeys = new Set(base.map((entry) => entry.key))
const feedbackKeys = [
  'nav.feedback',
  'navShort.feedback',
  'feedback.title',
  'feedback.badge',
  'feedback.subtitle',
  'feedback.loading',
  'feedback.refresh',
  'feedback.note',
  'feedback.summary.title',
  'feedback.summary.totalLabel',
  'feedback.summary.shownLabel',
  'feedback.summary.generatedLabel',
  'feedback.summary.unknown',
  'feedback.summary.shown',
  'feedback.summary.filteredScope',
  'feedback.summary.rangeScope',
  'feedback.counts.byType',
  'feedback.counts.byTool',
  'feedback.counts.toolsNone',
  'feedback.counts.unspecified',
  'feedback.list.title',
  ...FEEDBACK_TYPES.map((type) => `feedback.type.${type}`),
  'feedback.item.tool',
  'feedback.item.noTool',
  'feedback.more',
  'feedback.more.loading',
  'feedback.more.failed',
  'feedback.empty.title',
  'feedback.empty.help',
  'feedback.error.forbidden.title',
  'feedback.error.forbidden.help',
  'feedback.error.missing.title',
  'feedback.error.missing.help',
  'feedback.error.invalid.title',
  'feedback.error.invalid.help',
  'feedback.error.failed.title',
  'feedback.error.failed.help',
  'feedback.error.retry',
  'feedback.filters.title',
  'feedback.filters.type',
  'feedback.filters.tool',
  'feedback.filters.range',
  'feedback.filters.allTypes',
  'feedback.filters.allTools',
  'feedback.filters.clear',
  'feedback.filters.from',
  'feedback.filters.to',
  'feedback.filters.status',
  'feedback.filters.allStatuses',
  'feedback.status.new',
  'feedback.status.reviewed',
  'feedback.status.quarantined',
  'feedback.badge.suspicious',
  'feedback.counts.byStatus',
  'feedback.review.actionsLabel',
  'feedback.review.markReviewed',
  'feedback.review.quarantine',
  'feedback.review.restoreNew',
  'feedback.review.aria.markReviewed',
  'feedback.review.aria.quarantine',
  'feedback.review.aria.restoreNew',
  'feedback.review.quarantineTitle',
  'feedback.review.quarantineDescription',
  'feedback.review.cancel',
  'feedback.review.confirmQuarantine',
  'feedback.review.sending',
  'feedback.review.successTitle',
  'feedback.review.success',
  'feedback.review.error.forbidden',
  'feedback.review.error.invalid',
  'feedback.review.error.notFound',
  'feedback.review.error.failed',
  'feedback.summary.statusFilteredScope',
  'feedback.range.all',
  'feedback.range.hour',
  'feedback.range.day',
  'feedback.range.week',
  'feedback.range.month',
  'feedback.range.custom',
  'feedback.filteredEmpty.title',
  'feedback.filteredEmpty.help',
  'feedback.live.count',
]
for (const key of feedbackKeys) assert.ok(baseKeys.has(key), `base catalog has ${key}`)
const { CATALOGS, loadLang } = await import('../src/lib/i18n.ts')
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) await loadLang(lang)
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
  for (const key of feedbackKeys) {
    const text = (CATALOGS[lang] as Record<string, string>)[key]
    assert.ok(text && text.trim(), `${lang} catalog has ${key}`)
  }
}
for (const type of FEEDBACK_TYPES) {
  assert.ok(baseKeys.has(`feedback.type.${type}`), `catalog has type ${type}`)
}

// --- R123 out-of-band approvals: parser, paths, errors and i18n -----------
const oobSecretArgs = JSON.stringify({ token: 'RAW_TOKEN_SECRET', body: 'args-secret' })
const oobPage = parseOobApprovalsPage({
  ok: true,
  enabled: true,
  approvals: [
    {
      id: 'oob_pending_1',
      version: 1,
      action: 'deploy.production',
      tool: 'deploy_release',
      digest: 'digest-secret',
      profileId: 'prod',
      tokenId: 'token-secret-id',
      sessionId: 'session-secret-id',
      agent: 'agent-secret-id',
      requestedBy: 'requester-secret',
      decidedBy: 'decider-secret',
      decisionNote: 'note-secret',
      arguments: { raw: oobSecretArgs },
      _meta: { secret: 'META_SECRET' },
      createdAt: '2026-12-17T09:00:00.000Z',
      expiresAt: '2026-12-17T09:15:00.000Z',
      status: 'pending',
    },
    {
      id: 'oob_expired_1',
      action: 'delete.database',
      tool: 'db_delete',
      profileId: 'prod',
      createdAt: '2026-12-17T08:00:00.000Z',
      expiresAt: '2026-12-17T08:15:00.000Z',
      status: 'expired',
    },
    { id: 'bad-status', tool: 'x', status: 'made_up' },
    { id: '', tool: 'x', status: 'pending' },
    'not-an-object',
  ],
  statusCounts: { pending: 3, approved: 2, rejected: 1, expired: 4, consumed: 5, bogus: 99 },
})
assert.ok(oobPage, 'R114 approval page parses')
assert.equal(oobPage.enabled, true)
assert.equal(oobPage.approvals.length, 2)
assert.equal(oobPage.skippedItems, 3)
assert.deepEqual(oobPage.statusCounts, { pending: 3, approved: 2, rejected: 1, expired: 4, consumed: 5 })
assert.deepEqual(OOB_APPROVAL_STATUSES, ['pending', 'approved', 'rejected', 'expired', 'consumed'])
const oobSerialized = JSON.stringify(oobPage)
for (const secret of ['digest-secret', 'token-secret-id', 'session-secret-id', 'agent-secret-id', 'requester-secret', 'decider-secret', 'note-secret', 'RAW_TOKEN_SECRET', 'META_SECRET', 'args-secret']) {
  assert.ok(!oobSerialized.includes(secret), `view model drops ${secret}`)
}
assert.equal(oobPage.approvals[0]?.status, 'pending')
assert.equal(oobPage.approvals[1]?.status, 'expired')
const oobNoCounts = parseOobApprovalsPage({
  ok: true,
  approvals: [
    { id: 'oob_a', tool: 't', status: 'pending', expiresAt: '2026-12-17T09:00:00.000Z' },
    { id: 'oob_b', tool: 't', status: 'pending', expiresAt: '2026-12-17T09:00:00.000Z' },
  ],
})
assert.ok(oobNoCounts)
assert.equal(oobNoCounts.enabled, true, 'missing enabled defaults to true')
assert.deepEqual(oobNoCounts.statusCounts, { pending: 2, approved: 0, rejected: 0, expired: 0, consumed: 0 })
const oobDisabled = parseOobApprovalsPage({ ok: true, enabled: false, approvals: [] })
assert.ok(oobDisabled)
assert.equal(oobDisabled.enabled, false, 'explicit enabled false is kept')
assert.equal(parseOobApprovalsPage(null), null)
assert.equal(parseOobApprovalsPage({ ok: true }), null)
assert.equal(parseOobApprovalsPage({ ok: true, approvals: 'nope' }), null)
assert.equal(parseOobApprovalsPage({ ok: false, approvals: [] }), null)
assert.equal(parseOobDecisionResult({ ok: true, approval: { id: 'oob_x', tool: 't', status: 'approved' } })?.status, 'approved')
assert.equal(parseOobDecisionResult({ ok: false, approval: { id: 'oob_x', tool: 't', status: 'approved' } }), null)
assert.equal(parseOobDecisionResult({ ok: true, approval: { id: 'oob_x', tool: 't', status: 'nope' } }), null)
assert.equal(consentsRequestPath(), '/api/consents/oob')
assert.equal(consentsRequestPath(DEFAULT_CONSENTS_FILTERS), '/api/consents/oob')
assert.equal(consentsRequestPath({ status: null, showAll: true }), '/api/consents/oob?all=1')
assert.equal(consentsRequestPath({ status: 'approved', showAll: false }), '/api/consents/oob?status=approved')
assert.equal(consentsRequestPath({ status: 'approved', showAll: true }), '/api/consents/oob?all=1&status=approved')
assert.equal(consentDecisionPath('oob/1 x'), '/api/consents/oob/oob%2F1%20x/decide')
assert.equal(classifyConsentsError({ status: 401 }), 'forbidden')
assert.equal(classifyConsentsError({ status: 403 }), 'forbidden')
assert.equal(classifyConsentsError({ status: 404 }), 'missing')
assert.equal(classifyConsentsError({ status: 405 }), 'missing')
assert.equal(classifyConsentsError({ status: 400 }), 'invalid')
assert.equal(classifyConsentsError(new Error('offline')), 'network')
assert.equal(classifyConsentsError({ status: 500 }), 'failed')
assert.equal(classifyConsentDecisionError({ status: 401 }), 'forbidden')
assert.equal(classifyConsentDecisionError({ status: 403 }), 'forbidden')
assert.equal(classifyConsentDecisionError({ status: 404 }), 'not_found')
assert.equal(classifyConsentDecisionError({ status: 409 }), 'conflict')
assert.equal(classifyConsentDecisionError({ status: 400 }), 'invalid')
assert.equal(classifyConsentDecisionError({ status: 405 }), 'missing')
assert.equal(classifyConsentDecisionError(new Error('offline')), 'network')
assert.equal(classifyConsentDecisionError({ status: 500 }), 'failed')
const consentsKeys = [
  'nav.consents',
  'navShort.consents',
  'consents.title',
  'consents.badge',
  'consents.subtitle',
  'consents.refresh',
  'consents.loading',
  'consents.note',
  'consents.live.count',
  'consents.filters.title',
  'consents.filters.scope',
  'consents.filters.pendingOnly',
  'consents.filters.all',
  'consents.filters.status',
  'consents.filters.allStatuses',
  'consents.filters.clear',
  'consents.counts.title',
  'consents.list.title',
  'consents.item.tool',
  'consents.item.action',
  'consents.item.profile',
  'consents.item.expires',
  'consents.item.expiredNote',
  'consents.item.created',
  'consents.item.decided',
  'consents.item.unknownTime',
  'consents.actions.label',
  'consents.actions.approve',
  'consents.actions.reject',
  'consents.actions.ariaApprove',
  'consents.actions.ariaReject',
  'consents.dialog.approveTitle',
  'consents.dialog.rejectTitle',
  'consents.dialog.approveDescription',
  'consents.dialog.rejectDescription',
  'consents.dialog.cancel',
  'consents.dialog.confirmApprove',
  'consents.dialog.confirmReject',
  'consents.dialog.sending',
  'consents.notice.title',
  'consents.notice.success',
  'consents.disabled.title',
  'consents.disabled.help',
  'consents.empty.title',
  'consents.empty.allTitle',
  'consents.empty.help',
  'consents.filteredEmpty.title',
  'consents.filteredEmpty.help',
  'consents.error.retry',
  'consents.status.pending',
  'consents.status.approved',
  'consents.status.rejected',
  'consents.status.expired',
  'consents.status.consumed',
  'consents.error.forbidden.title',
  'consents.error.forbidden.help',
  'consents.error.missing.title',
  'consents.error.missing.help',
  'consents.error.invalid.title',
  'consents.error.invalid.help',
  'consents.error.network.title',
  'consents.error.network.help',
  'consents.error.failed.title',
  'consents.error.failed.help',
  'consents.decision.error.forbidden',
  'consents.decision.error.notFound',
  'consents.decision.error.conflict',
  'consents.decision.error.invalid',
  'consents.decision.error.missing',
  'consents.decision.error.network',
  'consents.decision.error.failed',
]
const baseCatalog = JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-base.json'), 'utf8')) as Array<{ key: string }>
const consentsBaseKeys = new Set(baseCatalog.map((entry) => entry.key))
for (const key of consentsKeys) assert.ok(consentsBaseKeys.has(key), `base catalog has ${key}`)
const { CATALOGS: consentCatalogs } = await import('../src/lib/i18n.ts')
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
  for (const key of consentsKeys) {
    const value = (consentCatalogs[lang] as Record<string, string>)[key]
    assert.ok(value && value.trim(), `${lang} catalog has ${key}`)
  }
}
const appSourceR123 = readFileSync(join(consoleRoot, 'src', 'App.tsx'), 'utf8')
assert.ok(appSourceR123.includes("id: 'consents'"), 'consents route is in the sidebar nav')
assert.ok(appSourceR123.includes("section === 'consents'"), 'consents route is rendered')
const widthsSourceR123 = readFileSync(join(consoleRoot, 'scripts', 'i18n-widths.mts'), 'utf8')
assert.ok(widthsSourceR123.includes("id: 'consents'"), 'width proof covers consents')
const axeSourceR123 = readFileSync(join(consoleRoot, 'scripts', 'axe-scan.mts'), 'utf8')
assert.ok(axeSourceR123.includes("'consents'"), 'axe scan covers consents')

// --- real view renders all states ------------------------------------------
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/?view=feedback&lang=en',
  pretendToBeVisual: true,
})
const win = dom.window as unknown as Window & typeof globalThis
const copy: Array<keyof typeof win> = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'Element',
  'Node',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
  'CustomEvent',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'MutationObserver',
]
for (const key of copy) {
  const value = (win as unknown as Record<string, unknown>)[key as string]
  Object.defineProperty(globalThis, key as string, { value, configurable: true, writable: true })
}
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
win.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof win.matchMedia

type FetchMode = { kind: 'body'; body: unknown } | { kind: 'fail'; status: number }

let fetchMode: FetchMode = { kind: 'body', body: {} }
let dynamicFetch: ((url: string) => unknown) | null = null
let reviewFetch: ((url: string, body: Record<string, unknown>) => { status: number; body: unknown }) | null = null
const calls: string[] = []
const postCalls: Array<{ url: string; body: Record<string, unknown> }> = []
const originalFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input)
  if (init?.method === 'POST') {
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    calls.push(`POST ${url}`)
    postCalls.push({ url, body })
    const result = reviewFetch ? reviewFetch(url, body) : { status: 500, body: { ok: false, error: 'no review handler' } }
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      text: async () => JSON.stringify(result.body),
    } as Response
  }
  calls.push(url)
  if (fetchMode.kind === 'fail') {
    const error = new Error('request failed') as Error & { status: number }
    error.status = fetchMode.status
    throw error
  }
  let body = dynamicFetch ? await dynamicFetch(url) : fetchMode.body
  if (!dynamicFetch && url.includes('cursor=cursor-2')) {
    body = {
      ok: true,
      generatedAt: '2026-12-17T10:00:00.000Z',
      items: [
        {
          id: 'fb-3',
          ts: '2026-12-17T09:30:00.000Z',
          type: 'performance',
          message: 'Second page feedback',
          tool: 'memory_get',
        },
      ],
      total: 12,
      limit: 50,
      nextCursor: null,
      counts: { byType: { bug: 7 }, byTool: { tool_search: 8 } },
    }
  }
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  } as Response
}) as typeof fetch

const mounted: Array<{ unmount: () => void }> = []
try {
  const { createRoot } = await import('react-dom/client')
  const { applyLang, loadLang, saveLang } = await import('../src/lib/i18n.ts')
  await loadLang('en')
  saveLang('en')
  applyLang('en')
  const { FeedbackView } = await import('../src/views/FeedbackView.tsx')

  async function mount() {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push(root)
    await act(async () => {
      root.render(createElement(FeedbackView))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    return { root, container }
  }

  function setUrl(search: string) {
    win.history.replaceState(null, '', `/${search}`)
  }

  function findButton(container: HTMLElement, label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll('button')).find((button) =>
      (button.textContent ?? '').includes(label),
    )
  }

  async function changeSelect(select: HTMLSelectElement, value: string) {
    await act(async () => {
      select.value = value
      select.dispatchEvent(new win.Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
  }

  fetchMode = {
    kind: 'body',
    body: {
      ok: true,
      generatedAt: '2026-12-17T10:00:00.000Z',
      items: [
        {
          id: 'fb-1',
          ts: '2026-12-17T09:55:00.000Z',
          type: 'bug',
          message: longMessage,
          tool: 'tool_search',
          agent: 'agent-secret-value',
          sessionId: 'session-secret-value',
        },
        {
          id: 'fb-2',
          ts: '2026-12-17T09:50:00.000Z',
          type: 'missing_capability',
          message: 'No image tool',
        },
      ],
      total: 12,
      limit: 50,
      nextCursor: 'cursor-2',
      counts: { byType: { bug: 7, missing_capability: 3 }, byTool: { tool_search: 8, unspecified: 4 } },
    },
  }
  const fullMount = await mount()
  let text = fullMount.container.textContent ?? ''
  assert.ok(text.includes('Agent feedback'), 'title is visible')
  assert.ok(text.includes('Feedback summary'), 'summary heading is visible')
  assert.ok(text.includes('Bug'), 'type label bug is visible')
  assert.ok(text.includes('Missing capability'), 'type label missing capability is visible')
  assert.ok(text.includes('Tool: tool_search'), 'tool name is visible')
  assert.ok(text.includes('No tool'), 'missing tool gets the localized label')
  assert.ok(text.includes('No image tool'), 'short message is visible')
  assert.ok(text.includes('…'), 'long message is shortened')
  assert.ok(!text.includes('SECRET_TAIL'), 'shortened message does not show the raw tail')
  assert.ok(!text.includes('agent-secret-value'), 'agent value is never shown')
  assert.ok(!text.includes('session-secret-value'), 'session value is never shown')
  assert.ok(calls[0] === '/api/feedback?limit=50', 'first request uses the API path and limit')
  assert.equal(fullMount.container.querySelector('[role="alert"]'), null, 'full state has no error alert')

  const moreButton = Array.from(fullMount.container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes('Show more'),
  )
  assert.ok(moreButton, 'show more button is visible when nextCursor is set')
  await act(async () => {
    moreButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  text = fullMount.container.textContent ?? ''
  assert.ok(calls[1]?.includes('/api/feedback?limit=50&cursor=cursor-2'), 'cursor is sent on show more')
  assert.ok(text.includes('Second page feedback'), 'next page feedback is appended')
  assert.ok(text.includes('Performance'), 'next page type label is visible')
  assert.ok(text.includes('Tool: tool_search'), 'earlier items stay on screen after paging')
  const moreAfter = Array.from(fullMount.container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes('Show more'),
  )
  assert.equal(moreAfter, undefined, 'show more disappears when nextCursor is null')
  await act(async () => fullMount.root.unmount())

  // Empty list.
  calls.length = 0
  fetchMode = {
    kind: 'body',
    body: { ok: true, generatedAt: '2026-12-17T10:00:00.000Z', items: [], total: 0, limit: 50, nextCursor: null, counts: { byType: {}, byTool: {} } },
  }
  const emptyMount = await mount()
  text = emptyMount.container.textContent ?? ''
  assert.ok(text.includes('No feedback yet'), 'empty state title is visible')
  assert.ok(text.includes('Agents have not sent any feedback'), 'empty state help is visible')
  assert.equal(emptyMount.container.querySelector('[role="alert"]'), null, 'empty state is not an error alert')
  await act(async () => emptyMount.root.unmount())

  // Disabled/403 state.
  calls.length = 0
  fetchMode = { kind: 'fail', status: 403 }
  const forbiddenMount = await mount()
  text = forbiddenMount.container.textContent ?? ''
  assert.ok(text.includes('Feedback access is not available'), '403 title is visible')
  assert.ok(text.includes('Feedback is disabled for this token'), '403 help explains disabled or missing scope')
  assert.ok(forbiddenMount.container.querySelector('[role="alert"]'), '403 is an error alert')
  const retry = Array.from(forbiddenMount.container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes('Try again'),
  )
  assert.ok(retry, '403 state offers retry')
  await act(async () => forbiddenMount.root.unmount())

  // Missing endpoint.
  fetchMode = { kind: 'fail', status: 404 }
  const missingMount = await mount()
  text = missingMount.container.textContent ?? ''
  assert.ok(text.includes('Feedback endpoint is missing'), '404 title is visible')
  assert.ok(text.includes('does not provide GET /api/feedback'), '404 help is visible')
  await act(async () => missingMount.root.unmount())

  // Bad data.
  fetchMode = { kind: 'body', body: { ok: true, items: 'broken' } }
  const invalidMount = await mount()
  text = invalidMount.container.textContent ?? ''
  assert.ok(text.includes('Feedback data cannot be read'), 'invalid data title is visible')
  assert.ok(text.includes('cannot be read safely'), 'invalid data help is visible')
  await act(async () => invalidMount.root.unmount())

  // Retry after 403 loads the real page once access is back.
  fetchMode = { kind: 'fail', status: 403 }
  const retryMount = await mount()
  const retryButton = Array.from(retryMount.container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes('Try again'),
  )
  assert.ok(retryButton, 'retry button is present for the retry check')
  fetchMode = {
    kind: 'body',
    body: { ok: true, items: [{ id: 'ok', ts: '2026-12-17T09:00:00.000Z', type: 'bug', message: 'Recovered', tool: 'task_list' }], total: 1, limit: 50, nextCursor: null, counts: { byType: { bug: 1 }, byTool: { task_list: 1 } } },
  }
  await act(async () => {
    retryButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  text = retryMount.container.textContent ?? ''
  assert.ok(text.includes('Recovered'), 'retry loads the feedback list')
  assert.equal(retryMount.container.querySelector('[role="alert"]'), null, 'retry clears the error alert')
  let finishRefresh!: (value: unknown) => void
  dynamicFetch = () => new Promise(resolve => { finishRefresh = resolve })
  await act(async () => retryMount.root.render(createElement(FeedbackView, { refreshSignal: 1 })))
  assert.ok(retryMount.container.textContent?.includes('Recovered'), 'background refresh keeps the current list visible')
  await act(async () => {
    finishRefresh({ ok: true, items: [{ id: 'later', ts: '2026-12-17T09:10:00.000Z', type: 'bug',
      message: 'New response', tool: 'task_list' }], total: 1, limit: 50, nextCursor: null,
      counts: { byType: { bug: 1 }, byTool: { task_list: 1 } } })
  })
  assert.ok(retryMount.container.textContent?.includes('New response'))
  assert.ok(!retryMount.container.textContent?.includes('Recovered'))
  dynamicFetch = null
  await act(async () => retryMount.root.unmount())

  // R90: filter change sends the query, resets the cursor/list and writes the URL.
  setUrl('?view=feedback&lang=en')
  calls.length = 0
  const bugPage = (extra: Record<string, unknown> = {}) => ({
    ok: true,
    generatedAt: '2026-12-17T10:00:00.000Z',
    items: [
      {
        id: 'fb-bug-1',
        ts: '2026-12-17T09:55:00.000Z',
        type: 'bug',
        message: 'Filtered bug feedback',
        tool: 'tool_search',
      },
    ],
    total: 2,
    limit: 50,
    nextCursor: 'cursor-bug',
    counts: { byType: { bug: 2 }, byTool: { tool_search: 2 } },
    ...extra,
  })
  fetchMode = {
    kind: 'body',
    body: {
      ok: true,
      generatedAt: '2026-12-17T10:00:00.000Z',
      items: [
        { id: 'fb-1', ts: '2026-12-17T09:55:00.000Z', type: 'bug', message: 'Initial bug feedback', tool: 'tool_search' },
        { id: 'fb-2', ts: '2026-12-17T09:50:00.000Z', type: 'missing_capability', message: 'Initial missing capability', tool: 'memory_get' },
      ],
      total: 12,
      limit: 50,
      nextCursor: 'cursor-2',
      counts: { byType: { bug: 7, missing_capability: 3 }, byTool: { tool_search: 8, unspecified: 4 } },
    },
  }
  dynamicFetch = (url) => {
    if (url.includes('type=bug') && url.includes('tool=tool_search') && url.includes('cursor=cursor-bug')) {
      return bugPage({
        items: [
          {
            id: 'fb-bug-2',
            ts: '2026-12-17T09:54:00.000Z',
            type: 'bug',
            message: 'Second filtered page',
            tool: 'tool_search',
          },
        ],
        total: 2,
        nextCursor: null,
      })
    }
    if (url.includes('type=bug')) return bugPage()
    return fetchMode.kind === 'body' ? fetchMode.body : {}
  }
  const filterMount = await mount()
  text = filterMount.container.textContent ?? ''
  const typeSelect = filterMount.container.querySelector('#feedback-filter-type') as HTMLSelectElement | null
  const toolSelect = filterMount.container.querySelector('#feedback-filter-tool') as HTMLSelectElement | null
  const rangeSelect = filterMount.container.querySelector('#feedback-filter-range') as HTMLSelectElement | null
  assert.ok(typeSelect && toolSelect && rangeSelect, 'filter controls render with labels')
  assert.ok(filterMount.container.querySelector('label[for="feedback-filter-type"]'), 'type filter has a label')
  assert.ok(filterMount.container.querySelector('label[for="feedback-filter-tool"]'), 'tool filter has a label')
  assert.ok(filterMount.container.querySelector('label[for="feedback-filter-range"]'), 'range filter has a label')
  const toolOptionValues = Array.from(toolSelect.options).map((option) => option.value)
  assert.ok(toolOptionValues.includes('tool_search'), 'tool options come from the response')
  assert.ok(!toolOptionValues.includes('unspecified'), 'the unspecified bucket is not a selectable tool')
  assert.ok(text.includes('Initial missing capability'), 'initial unfiltered list is shown')
  const scopeNote = filterMount.container.querySelector('#feedback-scope-note')?.textContent ?? ''
  assert.ok(
    scopeNote.includes('Counts and report totals cover all feedback in the selected time range.'),
    'unfiltered scope note describes all feedback in the range',
  )
  assert.ok(!scopeNote.includes('active type/tool filter'), 'unfiltered scope note does not mention type/tool filter')
  const liveBefore = filterMount.container.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? ''
  assert.ok(liveBefore.includes('Showing 2 of 12'), 'live region announces visible and total counts')

  await changeSelect(typeSelect, 'bug')
  assert.equal(calls[calls.length - 1], '/api/feedback?limit=50&type=bug', 'type filter is sent to the API')
  assert.ok(!calls[calls.length - 1]?.includes('cursor='), 'changing a filter resets the cursor')
  assert.ok(win.location.search.includes('type=bug'), 'filter state is written to the URL')
  assert.ok(win.location.search.includes('view=feedback'), 'URL update preserves view')
  assert.ok(win.location.search.includes('lang=en'), 'URL update preserves lang')
  text = filterMount.container.textContent ?? ''
  assert.ok(text.includes('Filtered bug feedback'), 'filtered response is shown')
  assert.ok(!text.includes('Initial missing capability'), 'filter change replaces the list')
  const filteredScopeNote = filterMount.container.querySelector('#feedback-scope-note')?.textContent ?? ''
  assert.ok(
    filteredScopeNote.includes('Counts and report totals reflect the active type/tool filter and selected time range.'),
    'filtered scope note mentions the active type/tool filter and range',
  )
  assert.ok(!filteredScopeNote.includes('cover all feedback'), 'filtered scope note is not the unfiltered copy')
  assert.ok(
    (filterMount.container.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? '').includes('Showing 1 of 2'),
    'live region updates after filtering',
  )
  const countsSection = filterMount.container.querySelector('section[aria-labelledby="feedback-counts-heading"]')
  const typeRows = Array.from(countsSection?.querySelectorAll('ul') ?? [])[0]?.querySelectorAll('li') ?? []
  const bugCountText = Array.from(typeRows).find((row) => row.textContent?.includes('Bug'))?.textContent ?? ''
  assert.ok(bugCountText.includes('2'), 'type counters use filtered API values, not a client recount')
  const toolRows = countsSection?.querySelector('[role="group"] ul')?.querySelectorAll('li') ?? []
  const toolCountText = Array.from(toolRows).find((row) => row.textContent?.includes('tool_search'))?.textContent ?? ''
  assert.ok(toolCountText.includes('2'), 'tool counters use filtered API values')
  assert.equal(
    filterMount.container.querySelectorAll('[aria-live]').length,
    1,
    'only one live region announces count changes (no double reading)',
  )

  await changeSelect(toolSelect, 'tool_search')
  assert.equal(
    calls[calls.length - 1],
    '/api/feedback?limit=50&type=bug&tool=tool_search',
    'tool filter is sent together with type',
  )
  assert.ok(win.location.search.includes('tool=tool_search'), 'tool filter is written to the URL')
  assert.ok(win.location.search.includes('type=bug'), 'earlier filter stays in the URL')
  const filteredMore = findButton(filterMount.container, 'Show more')
  assert.ok(filteredMore, 'show more is available with active filters')
  await act(async () => {
    filteredMore.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.equal(
    calls[calls.length - 1],
    '/api/feedback?limit=50&type=bug&tool=tool_search&cursor=cursor-bug',
    'show more carries the active filters and the filtered cursor',
  )
  text = filterMount.container.textContent ?? ''
  assert.ok(text.includes('Second filtered page'), 'show more appends the filtered next page')
  assert.ok(text.includes('Filtered bug feedback'), 'earlier filtered items stay on screen')

  await changeSelect(rangeSelect, 'week')
  assert.equal(
    calls[calls.length - 1],
    '/api/feedback?limit=50&type=bug&tool=tool_search&range=week',
    'range filter is sent and resets paging',
  )
  assert.ok(!calls[calls.length - 1]?.includes('cursor='), 'range change resets the cursor')
  assert.ok(win.location.search.includes('range=week'), 'range is written to the URL')
  text = filterMount.container.textContent ?? ''
  assert.ok(!text.includes('Second filtered page'), 'range change resets the visible list')
  await act(async () => filterMount.root.unmount())

  // R90: URL state initializes all filters, including custom range inputs.
  setUrl('?view=feedback&lang=en&type=bug&tool=tool_search&range=custom&from=2026-12-01T00%3A00%3A00.000Z&to=2026-12-02T00%3A00%3A00.000Z')
  calls.length = 0
  dynamicFetch = () => bugPage({ nextCursor: null, items: [{ id: 'fb-url', ts: '2026-12-01T12:00:00.000Z', type: 'bug', message: 'From URL filters', tool: 'tool_search' }] })
  const urlMount = await mount()
  const urlParams = new URL(calls[0] ?? '/api/feedback', 'http://127.0.0.1').searchParams
  assert.equal(urlParams.get('type'), 'bug')
  assert.equal(urlParams.get('tool'), 'tool_search')
  assert.equal(urlParams.get('range'), 'custom')
  assert.equal(urlParams.get('from'), customFrom)
  assert.equal(urlParams.get('to'), customTo)
  assert.equal((urlMount.container.querySelector('#feedback-filter-type') as HTMLSelectElement).value, 'bug')
  assert.equal((urlMount.container.querySelector('#feedback-filter-tool') as HTMLSelectElement).value, 'tool_search')
  assert.equal((urlMount.container.querySelector('#feedback-filter-range') as HTMLSelectElement).value, 'custom')
  assert.ok(urlMount.container.querySelector('#feedback-filter-from'), 'custom from input is visible')
  assert.ok(urlMount.container.querySelector('#feedback-filter-to'), 'custom to input is visible')
  text = urlMount.container.textContent ?? ''
  assert.ok(text.includes('From URL filters'), 'URL filter state loads the filtered list')
  assert.ok(findButton(urlMount.container, 'Clear filters'), 'active filters expose a clear action')
  await act(async () => urlMount.root.unmount())

  // R90: empty result after a filter has its own message and clear action.
  setUrl('?view=feedback&lang=en&type=bug&tool=no_such_tool')
  calls.length = 0
  dynamicFetch = (url) => {
    if (url.includes('tool=no_such_tool')) {
      return { ok: true, items: [], total: 0, limit: 50, nextCursor: null, counts: { byType: {}, byTool: { tool_search: 3 } } }
    }
    return {
      ok: true,
      generatedAt: '2026-12-17T10:00:00.000Z',
      items: [{ id: 'fb-clear', ts: '2026-12-17T09:00:00.000Z', type: 'bug', message: 'Recovered after clear', tool: 'tool_search' }],
      total: 1,
      limit: 50,
      nextCursor: null,
      counts: { byType: { bug: 1 }, byTool: { tool_search: 1 } },
    }
  }
  const filteredEmptyMount = await mount()
  text = filteredEmptyMount.container.textContent ?? ''
  assert.ok(text.includes('No feedback matches these filters'), 'filtered empty title is visible')
  assert.ok(text.includes('Change the filters or clear them'), 'filtered empty help is visible')
  assert.ok(
    (filteredEmptyMount.container.querySelector('#feedback-scope-note')?.textContent ?? '').includes(
      'Counts and report totals reflect the active type/tool filter and selected time range.',
    ),
    'filtered empty state keeps the filtered scope note',
  )
  assert.ok(!text.includes('No feedback yet'), 'generic empty copy is not used for filtered empty state')
  assert.ok(filteredEmptyMount.container.querySelector('#feedback-filtered-empty-heading'), 'filtered empty heading is addressable')
  const clearInEmpty = Array.from(filteredEmptyMount.container.querySelectorAll('section button')).find((button) =>
    (button.textContent ?? '').includes('Clear filters'),
  )
  assert.ok(clearInEmpty, 'filtered empty state offers clear filters')
  await act(async () => {
    clearInEmpty.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.equal(calls[calls.length - 1], '/api/feedback?limit=50', 'clearing filters loads the unfiltered first page')
  assert.ok(!win.location.search.includes('type='), 'clearing removes type from the URL')
  assert.ok(!win.location.search.includes('tool='), 'clearing removes tool from the URL')
  assert.ok(win.location.search.includes('view=feedback'), 'clearing preserves view')
  assert.ok(win.location.search.includes('lang=en'), 'clearing preserves lang')
  text = filteredEmptyMount.container.textContent ?? ''
  assert.ok(text.includes('Recovered after clear'), 'clearing filters restores the list')
  assert.ok(!text.includes('No feedback matches these filters'), 'filtered empty message disappears after clear')
  assert.ok(
    (filteredEmptyMount.container.querySelector('#feedback-scope-note')?.textContent ?? '').includes(
      'Counts and report totals cover all feedback in the selected time range.',
    ),
    'clearing filters switches the scope note back to all feedback in range',
  )
  await act(async () => filteredEmptyMount.root.unmount())

  // R95: history.back() (popstate) reads filters from the URL and reloads.
  setUrl('?view=feedback&lang=en&range=week')
  win.history.pushState(null, '', '/?view=feedback&lang=en&type=bug&tool=tool_search&range=week')
  calls.length = 0
  dynamicFetch = (url) => {
    if (url.includes('type=bug') && url.includes('tool=tool_search')) {
      return bugPage({ nextCursor: null })
    }
    return {
      ok: true,
      generatedAt: '2026-12-17T10:00:00.000Z',
      items: [{ id: 'fb-pop', ts: '2026-12-17T09:40:00.000Z', type: 'bug', message: 'Back to range only', tool: 'tool_search' }],
      total: 5,
      limit: 50,
      nextCursor: null,
      counts: { byType: { bug: 5 }, byTool: { tool_search: 5 } },
    }
  }
  const popMount = await mount()
  assert.equal(
    calls[0],
    '/api/feedback?limit=50&type=bug&tool=tool_search&range=week',
    'history entry loads with its filters before going back',
  )
  assert.equal((popMount.container.querySelector('#feedback-filter-type') as HTMLSelectElement).value, 'bug')
  assert.equal((popMount.container.querySelector('#feedback-filter-tool') as HTMLSelectElement).value, 'tool_search')
  const callsBeforeBack = calls.length
  await act(async () => {
    win.history.back()
    await new Promise((resolve) => setTimeout(resolve, 120))
  })
  assert.ok(win.location.search.includes('range=week'), 'popstate restores the previous URL range')
  assert.ok(!win.location.search.includes('type='), 'popstate URL has no type filter')
  assert.ok(!win.location.search.includes('tool='), 'popstate URL has no tool filter')
  assert.equal(calls.length, callsBeforeBack + 1, 'popstate sends one request without a replaceState loop')
  assert.equal(calls[calls.length - 1], '/api/feedback?limit=50&range=week', 'popstate reloads with the URL filters')
  assert.equal((popMount.container.querySelector('#feedback-filter-type') as HTMLSelectElement).value, '')
  assert.equal((popMount.container.querySelector('#feedback-filter-tool') as HTMLSelectElement).value, '')
  assert.equal((popMount.container.querySelector('#feedback-filter-range') as HTMLSelectElement).value, 'week')
  text = popMount.container.textContent ?? ''
  assert.ok(text.includes('Back to range only'), 'popstate replaces the list with the URL filter result')
  assert.ok(!text.includes('Filtered bug feedback'), 'stale filtered rows leave after popstate')
  const popScopeNote = popMount.container.querySelector('#feedback-scope-note')?.textContent ?? ''
  assert.ok(
    popScopeNote.includes('Counts and report totals cover all feedback in the selected time range.'),
    'popstate without type/tool shows the range-wide scope note even with a range filter',
  )
  assert.ok(!popScopeNote.includes('active type/tool filter'), 'popstate scope note has no stale type/tool filter copy')
  assert.equal(popMount.container.querySelectorAll('[aria-live]').length, 1, 'popstate keeps a single live region')
  await act(async () => popMount.root.unmount())

  // R117: review statuses, suspicious marker, status filter, actions,
  // quarantine confirmation dialog, refresh, aria-live notice and errors.
  setUrl('?view=feedback&lang=en')
  calls.length = 0
  postCalls.length = 0
  type ReviewRow = {
    id: string
    ts: string
    type: 'bug'
    message: string
    tool?: string
    reviewStatus: 'new' | 'reviewed' | 'quarantined'
    suspicious: boolean
    reviewedBy?: string
    agent?: string
    sessionId?: string
    extraSecret?: string
    _untrustedContent?: Record<string, unknown>
  }
  let reviewItems: ReviewRow[] = [
    {
      id: 'fb-new',
      ts: '2026-12-17T09:55:00.000Z',
      type: 'bug',
      message: 'Review action target',
      tool: 'tool_search',
      reviewStatus: 'new',
      suspicious: true,
      agent: 'agent-secret-value',
      sessionId: 'session-secret-value',
      reviewedBy: 'operator-secret-value',
      extraSecret: 'TOP_SECRET_VALUE',
      _untrustedContent: { dataOnly: true, raw: 'SECRET_ENVELOPE' },
    },
    {
      id: 'fb-rev',
      ts: '2026-12-17T09:50:00.000Z',
      type: 'bug',
      message: 'Already reviewed item',
      tool: 'tool_search',
      reviewStatus: 'reviewed',
      suspicious: false,
    },
    {
      id: 'fb-quar',
      ts: '2026-12-17T09:45:00.000Z',
      type: 'bug',
      message: 'Quarantined item',
      tool: 'tool_search',
      reviewStatus: 'quarantined',
      suspicious: false,
    },
    {
      id: 'fb-new-2',
      ts: '2026-12-17T09:40:00.000Z',
      type: 'bug',
      message: 'Second new item',
      tool: 'tool_search',
      reviewStatus: 'new',
      suspicious: false,
    },
  ]
  const allStatusCounts = () => ({
    new: reviewItems.filter((item) => item.reviewStatus === 'new').length,
    reviewed: reviewItems.filter((item) => item.reviewStatus === 'reviewed').length,
    quarantined: reviewItems.filter((item) => item.reviewStatus === 'quarantined').length,
  })
  dynamicFetch = (url) => {
    const statusParam = new URL(url, 'http://127.0.0.1').searchParams.get('status')
    const visible = statusParam
      ? reviewItems.filter((item) => item.reviewStatus === statusParam)
      : reviewItems
    const byType: Record<string, number> = {}
    const byTool: Record<string, number> = {}
    for (const item of visible) {
      byType[item.type] = (byType[item.type] ?? 0) + 1
      const tool = item.tool ?? 'unspecified'
      byTool[tool] = (byTool[tool] ?? 0) + 1
    }
    return {
      ok: true,
      generatedAt: '2026-12-17T10:00:00.000Z',
      items: visible,
      total: visible.length,
      limit: 50,
      nextCursor: null,
      statusCounts: allStatusCounts(),
      counts: { byType, byTool },
    }
  }
  const updateReview = (url: string, body: Record<string, unknown>) => {
    const id = decodeURIComponent(url.split('/')[3] ?? '')
    const item = reviewItems.find((row) => row.id === id)
    if (!item) return { status: 404, body: { ok: false, error: 'not found' } }
    if (body.status !== 'new' && body.status !== 'reviewed' && body.status !== 'quarantined') {
      return { status: 400, body: { ok: false, error: 'invalid status' } }
    }
    item.reviewStatus = body.status
    return { status: 200, body: { ok: true, item } }
  }
  reviewFetch = updateReview
  const reviewMount = await mount()
  text = reviewMount.container.textContent ?? ''
  assert.ok(text.includes('Counts by status'), 'status count section is visible')
  const statusCountsGroup = reviewMount.container.querySelector('[aria-labelledby="feedback-status-counts-heading"]')
  const statusCountText = statusCountsGroup?.textContent ?? ''
  assert.ok(statusCountText.includes('New') && statusCountText.includes('2'), 'new count is shown')
  assert.ok(statusCountText.includes('Reviewed') && statusCountText.includes('1'), 'reviewed count is shown')
  assert.ok(statusCountText.includes('Quarantined') && statusCountText.includes('1'), 'quarantined count is shown')
  assert.ok(text.includes('Suspicious'), 'suspicious marker is visible for a suspicious entry')
  const reviewStatusSelect = reviewMount.container.querySelector('#feedback-filter-status') as HTMLSelectElement | null
  assert.ok(reviewStatusSelect, 'status filter control renders')
  assert.ok(reviewMount.container.querySelector('label[for="feedback-filter-status"]'), 'status filter has a label')
  assert.deepEqual(
    Array.from(reviewStatusSelect.options).map((option) => option.value),
    ['', 'new', 'reviewed', 'quarantined'],
    'status filter offers all, new, reviewed and quarantined',
  )
  assert.ok(!text.includes('agent-secret-value'), 'agent secret is never shown in the DOM')
  assert.ok(!text.includes('session-secret-value'), 'session secret is never shown in the DOM')
  assert.ok(!text.includes('operator-secret-value'), 'reviewer identity is never shown in the DOM')
  assert.ok(!text.includes('TOP_SECRET_VALUE'), 'extra fields are never shown in the DOM')
  assert.ok(!text.includes('SECRET_ENVELOPE') && !text.includes('_untrustedContent'), 'untrusted envelope is not rendered')
  assert.equal(reviewMount.container.querySelectorAll('[aria-live]').length, 1, 'single live region remains')

  // Direct action: mark reviewed, POST, refresh entry and announce in aria-live.
  calls.length = 0
  postCalls.length = 0
  const markReviewedButton = reviewMount.container.querySelector(
    'button[aria-label="Mark as reviewed: fb-new"]',
  ) as HTMLButtonElement | null
  assert.ok(markReviewedButton, 'mark-reviewed button has an accessible name with the id')
  await act(async () => {
    markReviewedButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
  assert.deepEqual(postCalls[0], {
    url: '/api/feedback/fb-new/review',
    body: { status: 'reviewed' },
  }, 'mark reviewed posts the target status')
  assert.ok(calls.includes('/api/feedback?limit=50'), 'success refreshes the feedback list')
  assert.ok(reviewMount.container.querySelector('#feedback-review-notice-heading'), 'success notice is rendered')
  assert.equal(
    win.document.activeElement?.id,
    'feedback-review-notice-heading',
    'success notice receives focus',
  )
  const liveAfterReview = reviewMount.container.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? ''
  assert.ok(liveAfterReview.includes('Feedback status is now: Reviewed.'), 'aria-live announces the new status')
  const newRowAfterReview = Array.from(reviewMount.container.querySelectorAll('li')).find((row) =>
    (row.textContent ?? '').includes('Review action target'),
  )
  assert.ok((newRowAfterReview?.textContent ?? '').includes('Reviewed'), 'refreshed entry shows the reviewed status')
  assert.ok(!(newRowAfterReview?.textContent ?? '').includes('Mark as reviewed'), 'reviewed entry hides the mark-reviewed action')

  // Quarantine requires a dialog; Escape and cancel do not POST.
  const quarantineButton = reviewMount.container.querySelector(
    'button[aria-label="Move to quarantine: fb-new"]',
  ) as HTMLButtonElement | null
  assert.ok(quarantineButton, 'quarantine button has an accessible name with the id')
  postCalls.length = 0
  await act(async () => {
    quarantineButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const dialog = reviewMount.container.querySelector('[role="dialog"]') as HTMLElement | null
  assert.ok(dialog, 'quarantine confirmation dialog opens')
  assert.equal(dialog.getAttribute('aria-modal'), 'true', 'dialog is modal')
  assert.ok((dialog.textContent ?? '').includes('fb-new'), 'dialog names the target entry')
  assert.ok((dialog.textContent ?? '').includes('does not affect ranking or approvals'), 'dialog explains quarantine side effects')
  assert.equal(postCalls.length, 0, 'opening the dialog does not send a POST')
  assert.equal(win.document.activeElement?.textContent ?? '', 'Move to quarantine', 'confirm button receives focus')
  await act(async () => {
    dialog.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  assert.equal(reviewMount.container.querySelector('[role="dialog"]'), null, 'Escape closes the dialog')
  assert.equal(postCalls.length, 0, 'Escape does not send a POST')
  assert.equal(win.document.activeElement, quarantineButton, 'focus returns to the quarantine trigger after Escape')

  await act(async () => {
    quarantineButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const confirmQuarantine = Array.from(
    reviewMount.container.querySelectorAll('[role="dialog"] button'),
  ).find((button) => (button.textContent ?? '').includes('Move to quarantine')) as HTMLButtonElement | undefined
  assert.ok(confirmQuarantine, 'dialog has a confirm button')
  await act(async () => {
    confirmQuarantine.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
  assert.deepEqual(postCalls[0], {
    url: '/api/feedback/fb-new/review',
    body: { status: 'quarantined' },
  }, 'confirm posts the quarantined status')
  assert.equal(reviewMount.container.querySelector('[role="dialog"]'), null, 'dialog closes after success')
  const liveAfterQuarantine = reviewMount.container.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? ''
  assert.ok(liveAfterQuarantine.includes('Feedback status is now: Quarantined.'), 'aria-live announces quarantine')
  const quarantinedRow = Array.from(reviewMount.container.querySelectorAll('li')).find((row) =>
    (row.textContent ?? '').includes('Review action target'),
  )
  assert.ok((quarantinedRow?.textContent ?? '').includes('Quarantined'), 'refreshed entry shows the quarantined status')

  // Restore as new.
  postCalls.length = 0
  const restoreButton = reviewMount.container.querySelector(
    'button[aria-label="Restore as new: fb-rev"]',
  ) as HTMLButtonElement | null
  assert.ok(restoreButton, 'restore-as-new button exists for a reviewed entry')
  await act(async () => {
    restoreButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
  assert.deepEqual(postCalls[0], {
    url: '/api/feedback/fb-rev/review',
    body: { status: 'new' },
  }, 'restore posts the new status')
  const restoredRow = Array.from(reviewMount.container.querySelectorAll('li')).find((row) =>
    (row.textContent ?? '').includes('Already reviewed item'),
  )
  assert.ok((restoredRow?.textContent ?? '').includes('New'), 'restored entry shows the new status')

  // Permission, invalid status/id and generic errors are readable.
  const restoreTrigger = reviewMount.container.querySelector(
    'button[aria-label="Restore as new: fb-quar"]',
  ) as HTMLButtonElement | null
  assert.ok(restoreTrigger, 'restore button for error checks exists')
  const errorCases: Array<{ status: number; expected: string }> = [
    { status: 403, expected: 'Missing traces:write permission' },
    { status: 400, expected: 'invalid identifier or unknown status' },
    { status: 404, expected: 'Feedback entry not found' },
    { status: 500, expected: 'Could not save the review status' },
  ]
  for (const errorCase of errorCases) {
    reviewFetch = () => ({ status: errorCase.status, body: { ok: false, error: 'fail' } })
    await act(async () => {
      restoreTrigger.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    const alert = Array.from(reviewMount.container.querySelectorAll('[role="alert"]')).find((node) =>
      (node.textContent ?? '').includes(errorCase.expected),
    )
    assert.ok(alert, `error ${errorCase.status} shows a readable message`)
  }
  reviewFetch = updateReview

  // Status filter is sent on read, written to the URL and keeps status counts.
  calls.length = 0
  await changeSelect(reviewStatusSelect, 'quarantined')
  assert.equal(
    calls[calls.length - 1],
    '/api/feedback?limit=50&status=quarantined',
    'status filter is sent to the API',
  )
  assert.ok(win.location.search.includes('status=quarantined'), 'status filter is written to the URL')
  text = reviewMount.container.textContent ?? ''
  assert.ok(text.includes('Review action target'), 'quarantined filtered response is shown')
  assert.ok(!text.includes('Already reviewed item'), 'other statuses leave the filtered list')
  assert.ok(
    (reviewMount.container.querySelector('#feedback-scope-note')?.textContent ?? '').includes(
      'Counts and report totals reflect the active status filter and selected time range.',
    ),
    'status filter updates the scope note',
  )
  const filteredStatusText = reviewMount.container.querySelector('[aria-labelledby="feedback-status-counts-heading"]')?.textContent ?? ''
  assert.ok(filteredStatusText.includes('Quarantined') && filteredStatusText.includes('2'), 'status counts stay complete under a status filter')
  await changeSelect(reviewStatusSelect, 'reviewed')
  text = reviewMount.container.textContent ?? ''
  assert.ok(text.includes('No feedback matches these filters'), 'empty status result uses the filtered-empty state')
  assert.ok(reviewMount.container.querySelector('#feedback-status-counts-heading'), 'status counts remain visible on filtered empty')
  assert.ok(findButton(reviewMount.container, 'Clear filters'), 'filtered empty offers clear filters')
  await act(async () => reviewMount.root.unmount())
  reviewFetch = null
  dynamicFetch = null

  // --- R123: out-of-band approvals view states and decisions --------------
  const { ConsentsView } = await import('../src/views/ConsentsView.tsx')
  type ConsentRow = Record<string, unknown>
  let consentRows: ConsentRow[] = []
  let consentLastRead = ''
  let consentPostPlan: { status: number; body: unknown } | null = null
  const consentCounts = () => {
    const counts: Record<string, number> = { pending: 0, approved: 0, rejected: 0, expired: 0, consumed: 0 }
    for (const row of consentRows) {
      const status = String(row.status)
      if (status in counts) counts[status] += 1
    }
    return counts
  }
  dynamicFetch = (url) => {
    if (!url.startsWith('/api/consents/oob')) return fetchMode.kind === 'body' ? fetchMode.body : {}
    consentLastRead = url
    const parsed = new URL(url, 'http://127.0.0.1')
    const status = parsed.searchParams.get('status')
    const all = parsed.searchParams.get('all') === '1'
    let visible = [...consentRows]
    if (status) visible = visible.filter((row) => row.status === status)
    else if (!all) visible = visible.filter((row) => row.status === 'pending')
    return { ok: true, enabled: true, approvals: visible, statusCounts: consentCounts() }
  }
  reviewFetch = (url, body) => {
    if (!url.startsWith('/api/consents/oob/')) return { status: 500, body: { ok: false } }
    if (consentPostPlan) {
      if (consentPostPlan.status === 0) throw new Error('offline')
      return consentPostPlan
    }
    const rawId = url.slice('/api/consents/oob/'.length, -'/decide'.length)
    const id = decodeURIComponent(rawId)
    const row = consentRows.find((item) => item.id === id)
    if (!row) return { status: 404, body: { ok: false } }
    row.status = body.decision
    row.decidedAt = '2026-12-17T10:05:00.000Z'
    return { status: 200, body: { ok: true, approval: row } }
  }
  async function mountConsents() {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push(root)
    await act(async () => {
      root.render(createElement(ConsentsView))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    return { root, container }
  }
  function pendingRow(overrides: ConsentRow = {}): ConsentRow {
    return {
      id: 'oob_pending_1',
      action: 'deploy.production',
      tool: 'deploy_release',
      digest: 'digest-secret',
      profileId: 'prod',
      tokenId: 'token-secret-id',
      sessionId: 'session-secret-id',
      agent: 'agent-secret-id',
      requestedBy: 'requester-secret',
      decidedBy: 'decider-secret',
      decisionNote: 'note-secret',
      arguments: { token: 'RAW_TOKEN_SECRET' },
      _meta: { secret: 'META_SECRET' },
      createdAt: '2026-12-17T09:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      status: 'pending',
      ...overrides,
    }
  }
  consentRows = [
    pendingRow(),
    pendingRow({ id: 'oob_pending_2', tool: 'db_delete', action: 'delete.database' }),
    pendingRow({ id: 'oob_approved_1', status: 'approved', decidedAt: '2026-12-17T09:30:00.000Z' }),
    pendingRow({ id: 'oob_expired_1', status: 'expired', expiresAt: '2026-12-17T08:00:00.000Z' }),
    pendingRow({ id: 'oob_consumed_1', status: 'consumed', expiresAt: '2026-12-17T09:15:00.000Z' }),
  ]
  calls.length = 0
  postCalls.length = 0
  dynamicFetch = ((baseFetch: typeof dynamicFetch) => (url: string) => {
    if (url.startsWith('/api/consents/oob')) return baseFetch!(url)
    return fetchMode.kind === 'body' ? fetchMode.body : {}
  })(dynamicFetch)
  const consentMount = await mountConsents()
  let consentText = consentMount.container.textContent ?? ''
  assert.equal(calls[0], '/api/consents/oob', 'default consents request loads pending only')
  assert.ok(consentText.includes('Out-of-band approvals'), 'consents title is visible')
  assert.ok(consentText.includes('review & decide'), 'consents badge is visible')
  assert.ok(consentText.includes('oob_pending_1'), 'pending id is visible')
  assert.ok(consentText.includes('Tool: deploy_release'), 'tool name is visible')
  assert.ok(consentText.includes('Action: deploy.production'), 'action is visible')
  assert.ok(consentText.includes('Profile: prod'), 'profile is visible')
  assert.ok(consentText.includes('Expires:'), 'expiry time is visible')
  assert.ok(!consentText.includes('oob_approved_1'), 'pending-only hides approved rows')
  assert.equal(
    consentMount.container.querySelector('[data-consent-count="approved"]')?.textContent?.trim(),
    'Approved1',
    'status counts show all statuses even in pending-only scope',
  )
  const serializedDom = consentMount.container.innerHTML
  for (const secret of ['digest-secret', 'token-secret-id', 'session-secret-id', 'agent-secret-id', 'requester-secret', 'decider-secret', 'note-secret', 'RAW_TOKEN_SECRET', 'META_SECRET']) {
    assert.ok(!serializedDom.includes(secret), `DOM never contains ${secret}`)
  }
  const pendingLi = consentMount.container.querySelector('li[data-consent-id="oob_pending_1"]') as HTMLElement
  assert.ok(pendingLi.querySelector('button[aria-label="Approve request oob_pending_1"]'), 'pending row has approve action')
  assert.ok(pendingLi.querySelector('button[aria-label="Reject request oob_pending_1"]'), 'pending row has reject action')
  const approvedOnlyLiBefore = consentMount.container.querySelector('li[data-consent-id="oob_approved_1"]')
  assert.equal(approvedOnlyLiBefore, null, 'approved row is not in pending-only list')

  // Filter selects a non-pending status and switches to all mode.
  const consentStatusSelect = consentMount.container.querySelector('#consents-filter-status') as HTMLSelectElement | null
  assert.ok(consentStatusSelect, 'status filter select renders with a label')
  assert.ok(consentMount.container.querySelector('label[for="consents-filter-status"]'), 'status filter has a label')
  await changeSelect(consentStatusSelect, 'rejected')
  assert.equal(consentLastRead, '/api/consents/oob?all=1&status=rejected', 'non-pending status filter requests all + status')
  consentText = consentMount.container.textContent ?? ''
  assert.ok(consentText.includes('No approvals match these filters'), 'empty filtered result uses filtered-empty state')
  assert.ok(consentMount.container.querySelector('#consents-counts-heading'), 'status counts remain visible on filtered empty')
  assert.ok(findButton(consentMount.container, 'Clear filters'), 'filtered empty offers clear filters')
  await act(async () => {
    findButton(consentMount.container, 'Clear filters')!.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.equal(consentLastRead, '/api/consents/oob', 'clearing filters returns to pending-only scope')
  consentText = consentMount.container.textContent ?? ''
  assert.ok(consentText.includes('oob_pending_1'), 'pending rows return after clearing filters')

  // All toggle matches CLI --all and shows every status plus expiry note.
  const allToggle = Array.from(consentMount.container.querySelectorAll('button')).find(
    (button) => (button.textContent ?? '').trim() === 'All',
  ) as HTMLButtonElement | undefined
  assert.ok(allToggle, 'all toggle is present')
  await act(async () => {
    allToggle.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.equal(consentLastRead, '/api/consents/oob?all=1', 'all toggle requests all=1')
  consentText = consentMount.container.textContent ?? ''
  assert.ok(consentText.includes('oob_approved_1'), 'all scope shows approved rows')
  assert.ok(consentText.includes('oob_expired_1'), 'all scope shows expired rows')
  assert.ok(consentText.includes('oob_consumed_1'), 'all scope shows consumed rows')
  assert.ok(consentText.includes('The request expired'), 'expired row shows expiry explanation')
  assert.equal(
    consentMount.container.querySelector('li[data-consent-id="oob_approved_1"] button'),
    null,
    'non-pending row has no decision buttons',
  )
  const pendingToggle = Array.from(consentMount.container.querySelectorAll('button')).find(
    (button) => (button.textContent ?? '').trim() === 'Pending only',
  ) as HTMLButtonElement | undefined
  assert.ok(pendingToggle, 'pending-only toggle is present')
  await act(async () => {
    pendingToggle.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.equal(consentLastRead, '/api/consents/oob', 'pending-only toggle hides non-pending rows')
  assert.ok(!(consentMount.container.textContent ?? '').includes('oob_approved_1'), 'approved row leaves pending scope')
  await act(async () => {
    allToggle.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })

  // Approve: dialog, Escape/focus return, POST, refresh, focus and aria-live.
  const approveButton = consentMount.container.querySelector(
    'button[aria-label="Approve request oob_pending_1"]',
  ) as HTMLButtonElement
  postCalls.length = 0
  await act(async () => {
    approveButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const approveDialog = consentMount.container.querySelector('[role="dialog"]') as HTMLElement
  assert.ok(approveDialog, 'approve opens confirmation dialog')
  assert.equal(approveDialog.getAttribute('aria-modal'), 'true', 'approve dialog is modal')
  assert.ok((approveDialog.textContent ?? '').includes('Confirm approval'), 'approve dialog title is visible')
  assert.ok((approveDialog.textContent ?? '').includes('oob_pending_1'), 'approve dialog names the request')
  assert.ok((approveDialog.textContent ?? '').includes('deploy_release'), 'approve dialog names the tool')
  assert.equal(postCalls.length, 0, 'opening approve dialog does not POST')
  assert.equal(win.document.activeElement?.textContent ?? '', 'Approve', 'confirm button receives focus')
  await act(async () => {
    approveDialog.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  assert.equal(consentMount.container.querySelector('[role="dialog"]'), null, 'Escape closes approve dialog')
  assert.equal(postCalls.length, 0, 'Escape does not POST')
  assert.equal(win.document.activeElement, approveButton, 'focus returns to approve trigger after Escape')
  await act(async () => {
    approveButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const dialogApproveConfirm = Array.from(
    consentMount.container.querySelectorAll('[role="dialog"] button'),
  ).find((button) => (button.textContent ?? '').trim() === 'Approve') as HTMLButtonElement | undefined
  assert.ok(dialogApproveConfirm, 'approve dialog has confirm button')
  await act(async () => {
    dialogApproveConfirm.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
  assert.deepEqual(postCalls[0], {
    url: '/api/consents/oob/oob_pending_1/decide',
    body: { decision: 'approved' },
  }, 'approve posts the decision')
  assert.equal(consentLastRead, '/api/consents/oob?all=1', 'success refreshes the current query')
  assert.equal(consentMount.container.querySelector('[role="dialog"]'), null, 'dialog closes after success')
  assert.equal(win.document.activeElement?.id, 'consents-notice-heading', 'success notice receives focus')
  const liveAfterApprove = consentMount.container.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? ''
  assert.ok(liveAfterApprove.includes('Request oob_pending_1 status: Approved.'), 'aria-live announces approval')
  const approvedLi = consentMount.container.querySelector('li[data-consent-id="oob_pending_1"]') as HTMLElement
  assert.equal(approvedLi.querySelector('[data-consent-status]')?.getAttribute('data-consent-status'), 'approved', 'refreshed row shows approved')
  assert.equal(approvedLi.querySelector('button'), null, 'approved row hides decision buttons')

  // Reject also uses a confirmation dialog and POSTs rejected.
  const rejectButton = consentMount.container.querySelector(
    'button[aria-label="Reject request oob_pending_2"]',
  ) as HTMLButtonElement
  postCalls.length = 0
  await act(async () => {
    rejectButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const rejectDialog = consentMount.container.querySelector('[role="dialog"]') as HTMLElement
  assert.ok(rejectDialog, 'reject opens confirmation dialog')
  assert.ok((rejectDialog.textContent ?? '').includes('Confirm rejection'), 'reject dialog title is visible')
  assert.ok((rejectDialog.textContent ?? '').includes('will not run'), 'reject dialog explains the action will not run')
  const dialogRejectConfirm = Array.from(
    rejectDialog.querySelectorAll('button'),
  ).find((button) => (button.textContent ?? '').trim() === 'Reject') as HTMLButtonElement | undefined
  assert.ok(dialogRejectConfirm, 'reject dialog has confirm button')
  await act(async () => {
    dialogRejectConfirm.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
  assert.deepEqual(postCalls[0], {
    url: '/api/consents/oob/oob_pending_2/decide',
    body: { decision: 'rejected' },
  }, 'reject posts the decision')
  const liveAfterReject = consentMount.container.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? ''
  assert.ok(liveAfterReject.includes('Request oob_pending_2 status: Rejected.'), 'aria-live announces rejection')
  const rejectedLi = consentMount.container.querySelector('li[data-consent-id="oob_pending_2"]') as HTMLElement
  assert.equal(rejectedLi.querySelector('[data-consent-status]')?.getAttribute('data-consent-status'), 'rejected', 'refreshed row shows rejected')
  await act(async () => consentMount.root.unmount())

  // Decision errors stay readable inside the open dialog.
  consentRows = [pendingRow({ id: 'oob_err_1' })]
  calls.length = 0
  postCalls.length = 0
  const errorMount = await mountConsents()
  const consentDecisionErrorCases: Array<{ status: number; expected: string }> = [
    { status: 403, expected: 'Missing permission' },
    { status: 404, expected: 'Approval not found (404)' },
    { status: 409, expected: 'already decided or expired (409)' },
    { status: 400, expected: 'server rejected the request (400)' },
    { status: 405, expected: 'Decision endpoint missing (405)' },
    { status: 0, expected: 'Cannot reach the server' },
    { status: 500, expected: 'Could not save the decision' },
  ]
  for (const errorCase of consentDecisionErrorCases) {
    consentPostPlan = { status: errorCase.status, body: { ok: false, error: 'fail' } }
    const rejectErrorButton = errorMount.container.querySelector(
      'button[aria-label="Reject request oob_err_1"]',
    ) as HTMLButtonElement
    assert.ok(rejectErrorButton, 'error test trigger is present')
    await act(async () => {
      rejectErrorButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    const errorDialog = errorMount.container.querySelector('[role="dialog"]') as HTMLElement
    const errorConfirm = Array.from(errorDialog.querySelectorAll('button')).find(
      (button) => (button.textContent ?? '').trim() === 'Reject',
    ) as HTMLButtonElement
    await act(async () => {
      errorConfirm.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    const alertText = errorDialog.querySelector('[role="alert"]')?.textContent ?? ''
    assert.ok(alertText.includes(errorCase.expected), `decision error ${errorCase.status} is readable`)
    assert.ok(errorMount.container.querySelector('[role="dialog"]'), 'dialog stays open after decision error')
    await act(async () => {
      errorDialog.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }
  consentPostPlan = null
  await act(async () => errorMount.root.unmount())

  // GET errors and retry.
  dynamicFetch = null
  fetchMode = { kind: 'fail', status: 403 }
  const consentForbidden = await mountConsents()
  consentText = consentForbidden.container.textContent ?? ''
  assert.ok(consentText.includes('No access to out-of-band approvals'), '401/403 GET shows readable title')
  assert.ok(consentText.includes('needs traces:read'), '401/403 GET explains scope requirements')
  assert.ok(consentForbidden.container.querySelector('[role="alert"]'), 'GET error is an alert')
  fetchMode = { kind: 'fail', status: 404 }
  const consentMissing = await mountConsents()
  assert.ok((consentMissing.container.textContent ?? '').includes('Out-of-band approvals endpoint is missing'), '404 GET shows missing endpoint')
  fetchMode = { kind: 'fail', status: 400 }
  const consentInvalid = await mountConsents()
  assert.ok((consentInvalid.container.textContent ?? '').includes('Approval data is invalid'), '400 GET shows invalid data')
  fetchMode = { kind: 'fail', status: 500 }
  const consentFailed = await mountConsents()
  assert.ok((consentFailed.container.textContent ?? '').includes('Could not load approvals'), '500 GET shows generic error')
  fetchMode = { kind: 'body', body: {} }
  dynamicFetch = () => { throw new Error('offline') }
  const consentNetwork = await mountConsents()
  assert.ok((consentNetwork.container.textContent ?? '').includes('Cannot reach the server'), 'network GET shows readable error')
  assert.ok(findButton(consentNetwork.container, 'Try again'), 'GET error offers retry')
  await act(async () => {
    consentForbidden.root.unmount()
    consentMissing.root.unmount()
    consentInvalid.root.unmount()
    consentFailed.root.unmount()
    consentNetwork.root.unmount()
  })
  dynamicFetch = null

  // Disabled state: not an empty list, explains where to enable.
  fetchMode = {
    kind: 'body',
    body: { ok: true, enabled: false, approvals: [pendingRow()], statusCounts: { pending: 1, approved: 0, rejected: 0, expired: 0, consumed: 0 } },
  }
  const consentDisabled = await mountConsents()
  consentText = consentDisabled.container.textContent ?? ''
  assert.ok(consentText.includes('Out-of-band approvals are disabled'), 'disabled state title is visible')
  assert.ok(consentText.includes('AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1'), 'disabled state explains where to enable')
  assert.ok(consentText.includes('The approvals list is hidden while the feature is disabled'), 'disabled state is not shown as an empty list')
  assert.equal(consentDisabled.container.querySelector('#consents-filter-status'), null, 'disabled state hides filters')
  assert.equal(consentDisabled.container.querySelector('[data-consent-id]'), null, 'disabled state shows no rows')
  assert.ok(consentDisabled.container.querySelector('[data-consents-disabled="true"]'), 'disabled marker is present')
  assert.ok(!consentText.includes('No pending approvals'), 'disabled state does not show the empty title')
  await act(async () => consentDisabled.root.unmount())

  // Empty and all-empty states.
  fetchMode = {
    kind: 'body',
    body: { ok: true, enabled: true, approvals: [], statusCounts: { pending: 0, approved: 0, rejected: 0, expired: 0, consumed: 0 } },
  }
  const consentEmpty = await mountConsents()
  consentText = consentEmpty.container.textContent ?? ''
  assert.ok(consentText.includes('No pending approvals'), 'pending-only empty state is visible')
  assert.ok(consentText.includes('When an agent requests approval'), 'empty state help is visible')
  const emptyAllToggle = Array.from(consentEmpty.container.querySelectorAll('button')).find(
    (button) => (button.textContent ?? '').trim() === 'All',
  ) as HTMLButtonElement
  await act(async () => {
    emptyAllToggle.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok((consentEmpty.container.textContent ?? '').includes('No out-of-band approvals'), 'all-empty title is visible')
  await act(async () => consentEmpty.root.unmount())
  dynamicFetch = null
} finally {
  for (const root of mounted) {
    try {
      await act(async () => root.unmount())
    } catch {
      // already unmounted
    }
  }
  globalThis.fetch = originalFetch
}

// --- R130: all console UI leftovers live in the six-language catalog ---------
const r130Keys = baseCatalog.filter((entry) => entry.key.startsWith('r130.')).map((entry) => entry.key)
assert.ok(r130Keys.length >= 139, `R130 catalog keys are present (${r130Keys.length})`)
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
  for (const key of r130Keys) {
    const value = (consentCatalogs[lang] as Record<string, string>)[key]
    assert.ok(value && value.trim(), `${lang} catalog has R130 key ${key}`)
    if (lang !== 'pl') {
      assert.equal(/[ąćęłńśźż]/i.test(value), false, `${lang} R130 text ${key} has no Polish-only letters`)
    }
  }
}
const r130Allowlist = JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-allow-hardcoded.json'), 'utf8')) as { entries: Array<{ text: string }> }
for (const fixed of ['Memory Digest (', 'Graph Digest (', 'Skills Digest (', 'profile default', 'member(s) ·', 'staged (--cached)', 'Workflows i Pipeline-y (', 'o priorytecie krytycznym', 'BroadcastChannel State Sync (rev #']) {
  assert.equal(r130Allowlist.entries.some((entry) => entry.text === fixed), false, `allowlist no longer permits ${fixed}`)
}
function walkR130(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'locales' ? [] : walkR130(full)
    return /\.(tsx?|mts)$/.test(entry.name) ? [full] : []
  })
}
const r130SourceFiles = walkR130(join(consoleRoot, 'src'))
for (const file of r130SourceFiles) {
  const source = readFileSync(file, 'utf8')
  assert.equal(/placeholder=["'`]np\./.test(source), false, `${file} has no hardcoded Polish np. placeholder`)
  assert.equal(source.includes('member(s) ·'), false, `${file} has no hardcoded member(s) label`)
  assert.equal(source.includes('Zresetowane i ponowione'), false, `${file} has no hardcoded retry summary`)
}

// --- R188: no missing console keys and no hardcoded Polish unit fragments ---
for (const file of r130SourceFiles) {
  const source = readFileSync(file, 'utf8')
  assert.equal(/narz\./.test(source), false, `${file} has no hardcoded narz. unit`)
  assert.equal(source.includes('z certyfikatem'), false, `${file} has no hardcoded z certyfikatem fragment`)
}
const r188Keys = [
  'aktywne-automatyczne-wstrzykiwanie-do-nowych-zzh7kq',
  'agent-limit-available-r155',
  'agent-limit-blocked-r155',
  'agent-limit-usage-r155',
  'agent-limit-resets-r155',
  'r130.toolCallCount',
  'r130.skillMdCertified',
]
for (const key of r188Keys) {
  for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
    const value = (consentCatalogs[lang] as Record<string, string>)[key]
    assert.ok(value && value.trim(), `${lang} catalog has R188 key ${key}`)
    if (lang !== 'pl') assert.equal(/[ąćęłńśźż]/i.test(value), false, `${lang} R188 text ${key} has no Polish-only letters`)
  }
}
const r188Missing: string[] = []
const r188RouteDir = join(consoleRoot, 'src', 'server', 'routes')
const r188RouteFiles = existsSync(r188RouteDir) ? readdirSync(r188RouteDir).filter((name) => name.endsWith('.ts')).map((name) => join(r188RouteDir, name)) : []
const r188SourceFiles = [join(consoleRoot, 'server.ts'), ...r188RouteFiles, ...r130SourceFiles]
const r188KeyPatterns = [/(?:__t|\bt)\(\s*'([^'\n]+)'/g, /\bst\(\s*[^,\n]+,\s*'([^'\n]+)'/g]
for (const file of r188SourceFiles) {
  const source = readFileSync(file, 'utf8')
  for (const pattern of r188KeyPatterns) {
    for (const match of source.matchAll(pattern)) {
      const key = match[1]
      if (key === '…') continue
      for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
        if (!(consentCatalogs[lang] as Record<string, string>)[key]) r188Missing.push(`${lang}:${key} (${file})`)
      }
    }
  }
}
assert.ok(r188SourceFiles.some((file) => file.endsWith('server.ts')), 'the key check includes console/server.ts')
assert.deepEqual(r188Missing, [], `every literal t()/__t()/st() key exists in all six catalogs: ${r188Missing.slice(0, 8).join(', ')}`)

// --- R147: UI polish regressions ---------------------------------------------
const r147Keys = ['app.skipToMain', 'search.lists.placeholder']
for (const key of r147Keys) {
  assert.ok(baseKeys.has(key), `R147 base catalog has ${key}`)
  for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
    const value = (consentCatalogs[lang] as Record<string, string>)[key]
    assert.ok(value && value.trim(), `${lang} catalog has R147 key ${key}`)
    if (lang !== 'pl') assert.equal(/[ąćęłńśźż]/i.test(value), false, `${lang} R147 text ${key} has no Polish-only letters`)
  }
}
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
  const help = (consentCatalogs[lang] as Record<string, string>)['consents.disabled.help']
  assert.ok(help && help.trim(), `${lang} has consents.disabled.help`)
  assert.equal(/not empty|nicht leer|no está vacía|n’est pas vide|не порожній|nie jest pusta/i.test(help), false, `${lang} disabled consent help no longer claims the list is not empty`)
}
assert.ok(/hidden|ukryta|ausgeblendet|oculta|masquée|приховано/i.test((consentCatalogs.en as Record<string, string>)['consents.disabled.help']), 'English disabled help says the list is hidden')
assert.ok(appSource.includes("url.searchParams.set('lang', next)"), 'language switch updates a pinned ?lang query')
assert.ok(!appSource.includes('window.location.reload()'), 'language switch stays in place and keeps the in-memory session')
assert.ok(readFileSync(join(consoleRoot, 'src', 'components', 'SettingsModal.tsx'), 'utf8').includes('dialogRef'), 'settings dialog traps focus and restores it on close')
assert.ok(appSource.includes('className="skip-link"'), 'App has a skip-to-main link')
assert.ok(appSource.includes('id="main" tabIndex={-1}'), 'main is the skip-link target')
assert.ok(appSource.includes('navShort.${currentNav.id}'), 'header route title uses the short rail label with the full name in title')
assert.ok(appSource.includes("t('search.lists.placeholder')"), 'header search uses the short placeholder catalog key')
const r147Css = readFileSync(join(consoleRoot, 'src', 'index.css'), 'utf8')
assert.ok(r147Css.includes('.route-header h1') && r147Css.includes('.skip-link'), 'CSS keeps the route title on one line and styles the skip link')
assert.ok(readFileSync(join(consoleRoot, 'server.ts'), 'utf8').includes('new Set(TOOL_GROUPS.flatMap((g) => g.tools)).size') || r188SourceFiles.some((file) => file.includes('routes') && readFileSync(file, 'utf8').includes('new Set(TOOL_GROUPS.flatMap((g) => g.tools)).size')), 'overview tool total counts unique tools')
const { surfaceDescriptionFor } = await import('../agent-env-mcp-server/src/lib/tool-surface.ts')
const searchDesc = surfaceDescriptionFor({ name: 'tool_search', baseDescription: 'Find tools.', readOnlyHint: true, hasOutputSchema: true })
assert.ok(searchDesc.includes('use tool_describe'), 'tool_search points to tool_describe next')
assert.equal(/use source_list/.test(searchDesc), false, 'tool_search does not send agents to source_list')
const feedbackDesc = surfaceDescriptionFor({ name: 'submit_feedback', baseDescription: 'Report what blocked.', idempotentHint: false })
assert.ok(feedbackDesc.includes('blocked') && feedbackDesc.includes('use tool_search'), 'submit_feedback explains when to use it and the capability lookup alternative')
for (const desc of [searchDesc, feedbackDesc]) {
  assert.ok(desc.length >= 120 && desc.length <= 350, `R147 meta description length is 120-350 (${desc.length})`)
  assert.ok(/When to use: .+\./.test(desc) && /Returns: .+\./.test(desc) && /Side effects: .+\./.test(desc), 'R147 meta description keeps the surface shape')
}

console.log('feedback-view: parser, defensive states, cursor paging, filters, filtered counts, scope note, popstate, URL state, route, i18n catalog and R147 UI polish regressions OK')

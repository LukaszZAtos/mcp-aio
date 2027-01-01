/**
 * R93/R96 host smoke: real MCP SDK client over Streamable HTTP against the live
 * console server, with an isolated AGENT_ENV_HOME and temporary tokens.
 *
 * Covers the protocol surfaces that unit tests call with raw fetch:
 * - initialize (legacy client) and server/discover (modern client): identity,
 *   io.modelcontextprotocol/skills and io.modelcontextprotocol/events
 *   extensions (delivery and methods), declared resources;
 * - R86 large results through the client: resource_link, resources/read of
 *   the full artifact, exact size and sha256, complete:false; small result
 *   stays inline without a resource_link;
 * - R83 Skills extension through the client: skills/list and skills/get
 *   publish only promoted skills, resources/read matches the manifest digest;
 * - R89/R92 Events extension through the client: events/list with pagination
 *   and delivery modes, events/poll with type filters, a real event without
 *   message content or secrets;
 * - R92 events/stream: active frame, live event, heartbeat, TTL end, resume
 *   from cursor and Last-Event-ID without duplicates, and stream-limit release
 *   after disconnect;
 * - token isolation: a second token cannot read another token's artifact and
 *   cannot see its artifact, feedback or stream events;
 * - R103 Event sources through events/poll: file.changed, artifact.deleted,
 *   task.finished and skill.promoted, each light with no content or secret;
 * - R103 webhooks (R94/R97): opt-in env, local HTTP receiver, one-time
 *   `whsec_` secret, Standard Webhooks signature, events/deliveries log,
 *   events/replay with a new webhook-id, list_changed only on the owner's
 *   stream, unsubscribe stops delivery, and the disabled state returns
 *   -32000 with no webhook methods in the capability;
 * - public discovery documents: /server-card, /.well-known/ai-catalog.json and
 *   /.well-known/agent-feedback (status, media type, ETag/304, 406 on a bad
 *   Accept);
 * - an unauthenticated /mcp request: 401 without a token or path leak.
 *
 * Runs locally and in CI as part of console `npm test` (the Operator console
 * job). It uses only loopback and the SDK already installed in the console; no
 * public network and no child process are needed.
 *
 * Run from console/:
 *   npx tsx tests/host-smoke.test.ts
 */
import assert from 'node:assert/strict'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { z } from 'zod'

import {
  AI_CATALOG_MEDIA_TYPE,
  AI_CATALOG_PATH,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_PATH,
} from '../src/server/server-card.js'

const SERVER_NAME = 'io.github.LukaszZAtos/agent-env'
const MODERN = '2026-07-28'
const RAW_SECRET = 'sk-proj-HOSTSMOKESECRETABCDEFGHIJKLMNOPQRSTUV'
const NEEDLE = 'HOST_SMOKE_NEEDLE_93'
const PRIVATE_NOTE = 'PRIVATE-HOST-SMOKE-FEEDBACK-NEVER-IN-EVENTS'
const PRIVATE_FILE = 'PRIVATE-HOST-SMOKE-FILE-CONTENT-NEVER-IN-EVENTS'
const AGENT_FEEDBACK_PATH = '/.well-known/agent-feedback'
const AGENT_FEEDBACK_MEDIA_TYPE = 'application/json'

function gateEntry(skill: string, slug: string, status: 'candidate' | 'promoted' | 'demoted' | 'rejected'): Record<string, unknown> {
  const now = new Date().toISOString()
  return {
    version: 1,
    skill,
    slug,
    status,
    registeredAt: now,
    updatedAt: now,
    promotedAt: status === 'promoted' ? now : null,
    demotedAt: status === 'demoted' ? now : null,
    rejectedAt: status === 'rejected' ? now : null,
    statusReason: status,
    baseline: { averageCostTokens: 100, source: 'explicit' },
    thresholds: {
      minSuccessfulRuns: 5,
      minSuccessRatePct: 90,
      minConfidenceUpperBoundPct: 80,
      maxCostRatioPct: 100,
      candidateMaxAgeHours: 168,
      maxConsecutiveFailures: 3,
      demoteAfterBadRuns: 2,
      baselineCostTokens: 1200,
    },
    runs: {
      total: status === 'promoted' ? 5 : 0,
      successful: status === 'promoted' ? 5 : 0,
      unsuccessful: 0,
      totalCostTokens: status === 'promoted' ? 500 : 0,
      totalDurationMs: 1000,
      averageCostTokens: 100,
      averageDurationMs: 200,
      consecutiveFailures: 0,
      consecutiveBadRuns: 0,
      cancelledByUser: 0,
      outOfBudget: 0,
    },
    seenRunIds: [],
    recent: [],
    lastRun: null,
  }
}

async function writeSkill(home: string, slug: string, description: string, instructions: string): Promise<void> {
  const dir = join(home, 'skills', slug)
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'SKILL.md'),
    `---\nname: ${slug}\ndescription: ${description}\nupdated: 2026-12-17\n---\n\n${instructions}\n`,
    'utf8',
  )
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs} ms waiting for ${label}`)), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

type RawRequest = (
  request: { method: string; params?: Record<string, unknown> },
  schema: z.ZodType,
  options?: { signal?: AbortSignal; timeout?: number },
) => Promise<unknown>

async function customRequest(
  client: Client,
  method: string,
  params: Record<string, unknown> = {},
  options?: { signal?: AbortSignal; timeout?: number },
): Promise<Record<string, any>> {
  const request = (client as unknown as { request: RawRequest }).request.bind(client)
  const result = await request({ method, params }, z.looseObject({}), options)
  return result as Record<string, any>
}

interface StreamFrame {
  method: string
  params: Record<string, any>
  rawParams?: Record<string, any>
}

interface StreamTracker {
  frames: StreamFrame[]
  waitFor: (predicate: (frame: StreamFrame) => boolean, timeoutMs?: number) => Promise<StreamFrame>
}

function trackStreamNotifications(client: Client): StreamTracker {
  const frames: StreamFrame[] = []
  const methods = [
    'notifications/events/active',
    'notifications/events/event',
    'notifications/events/heartbeat',
    'notifications/events/end',
    'notifications/events/list_changed',
  ] as const
  for (const method of methods) {
    client.setNotificationHandler(
      method,
      { params: z.looseObject({}) },
      (params: Record<string, any>, notification?: { params?: Record<string, any> }) => {
        frames.push({ method, params, rawParams: notification?.params })
      },
    )
  }
  const waitFor = async (
    predicate: (frame: StreamFrame) => boolean,
    timeoutMs = 4_000,
  ): Promise<StreamFrame> => {
    const started = Date.now()
    for (;;) {
      const found = frames.find(predicate)
      if (found) return found
      if (Date.now() - started > timeoutMs) {
        throw new Error(`timed out waiting for a stream frame: ${JSON.stringify(frames)}`)
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 10))
    }
  }
  return { frames, waitFor }
}

function streamSubscriptionId(frame: StreamFrame): string | undefined {
  return (frame.params._meta ?? frame.rawParams?._meta)?.['io.modelcontextprotocol/subscriptionId']
}

function delay(ms: number): Promise<void> {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms))
}

async function withEnv<T>(overrides: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const previous: Record<string, string | undefined> = {}
  for (const key of Object.keys(overrides)) previous[key] = process.env[key]
  for (const [key, value] of Object.entries(overrides)) process.env[key] = value
  try {
    return await fn()
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

interface StreamHandle {
  controller: AbortController
  done: Promise<Record<string, any>>
  active: StreamFrame
  close: () => Promise<void>
}

async function main(): Promise<void> {
  // R206 (L6) + R209: the root package and console copies of the host matrix
  // must stay identical; a change in one copy alone fails this check. The
  // matrix keys must match SETUP_HOSTS, and the docs table and host pages must
  // agree with the code.
  const rootMatrix = await readFile(join(process.cwd(), '..', 'agent-env-mcp-server', 'src', 'lib', 'host-matrix.ts'), 'utf8')
  const consoleMatrix = await readFile(join(process.cwd(), 'agent-env-mcp-server', 'src', 'lib', 'host-matrix.ts'), 'utf8')
  assert.equal(consoleMatrix, rootMatrix, 'host-matrix.ts copies must stay identical (R197/R206 L6)')
  const matrixModule = await import('../agent-env-mcp-server/src/lib/host-matrix.js')
  const setupModule = await import('../agent-env-mcp-server/src/setup-installer.js')
  const { HOST_MATRIX, HOST_MATRIX_CHECKED, hostMatrixEntry, hostMatrixReport, hostMatrixCoverageError } = matrixModule
  const { SETUP_HOSTS } = setupModule
  assert.deepEqual(
    Object.keys(HOST_MATRIX).sort(),
    [...SETUP_HOSTS].sort(),
    'HOST_MATRIX keys must match SETUP_HOSTS (R209)',
  )
  // R256 (T54): host matrix freshness is per row. Each entry may carry an
  // optional `checkedAt` ISO date; without it the validated global
  // HOST_MATRIX_CHECKED is the fallback. An `unknown` cell or default era needs
  // a concrete reason in the row's optional `unknownReason` (protocolNote stays
  // the fallback), for example "Protocol era is unknown: no source states ...".
  // A row older than 45 days prints a refresh warning naming the host and its
  // effective checked date; set HOST_MATRIX_FRESHNESS_STRICT=1 to make an old
  // row fail the test.
  assert.equal(Object.keys(HOST_MATRIX).length, 20, 'the host matrix must keep 20 hosts (R247)')
  assert.equal(SETUP_HOSTS.length, 20, 'SETUP_HOSTS must keep 20 hosts (R247)')
  const parseCheckedDate = (value: string, label: string): Date => {
    assert.match(value, /^\d{4}-\d{2}-\d{2}$/, `${label} must be an ISO date (YYYY-MM-DD)`)
    const date = new Date(`${value}T00:00:00Z`)
    assert.equal(Number.isNaN(date.getTime()), false, `${label} is not a real date: ${value}`)
    assert.equal(date.toISOString().slice(0, 10), value, `${label} is not a real calendar date: ${value}`)
    return date
  }
  const globalCheckedAt = parseCheckedDate(HOST_MATRIX_CHECKED, 'HOST_MATRIX_CHECKED')
  const todayUtc = new Date().toISOString().slice(0, 10) // date-audit: allow temp dir date suffix only
  assert.ok(HOST_MATRIX_CHECKED <= todayUtc, `HOST_MATRIX_CHECKED ${HOST_MATRIX_CHECKED} is in the future (today ${todayUtc})`)
  const supportFields = ['apps', 'clientCredentials', 'enterpriseAuth', 'skills', 'tasks', 'events'] as const
  const hasUnknownReason = (note: string): boolean =>
    /unknown/i.test(note) && /(no source|no public source|not stated|not documented|no .*source)/i.test(note)
  for (const host of SETUP_HOSTS) {
    const entry = HOST_MATRIX[host]
    assert.ok(entry, `HOST_MATRIX entry for ${host} must exist (R247)`)
    const rowCheckedAt = entry.checkedAt ?? HOST_MATRIX_CHECKED
    const rowDate = entry.checkedAt === undefined ? globalCheckedAt : parseCheckedDate(entry.checkedAt, `${host}.checkedAt`)
    assert.ok(rowCheckedAt <= todayUtc, `${host}.checkedAt ${rowCheckedAt} is in the future (today ${todayUtc})`)
    const freshnessDays = Math.floor((Date.parse(`${todayUtc}T00:00:00Z`) - rowDate.getTime()) / 86_400_000)
    if (entry.unknownReason !== undefined) {
      assert.ok(hasUnknownReason(entry.unknownReason), `${host}.unknownReason must state the unknown with a concrete reason (for example "unknown: no source states ...")`)
    }
    const unknownReason = entry.unknownReason ?? entry.protocolNote
    for (const field of supportFields) {
      if (entry[field] === 'unknown') {
        assert.ok(hasUnknownReason(unknownReason), `${host}.${field} is unknown without an explicit reason in unknownReason or protocolNote (allowed example: "unknown: no source states ...")`)
      }
    }
    if (entry.defaultProtocolEra === 'unknown') {
      assert.ok(hasUnknownReason(unknownReason), `${host}.defaultProtocolEra is unknown without an explicit reason in unknownReason or protocolNote (allowed example: "Protocol era is unknown: no source states ...")`)
    }
    if (freshnessDays > 45) {
      const message = `${entry.name} (${host}) checked ${rowCheckedAt} is ${freshnessDays} days old (limit 45); refresh according to docs/host-matrix.md`
      if (process.env.HOST_MATRIX_FRESHNESS_STRICT === '1') assert.fail(message)
      console.warn(`WARN host-matrix refresh due: ${message}`)
    }
  }

  // R410 (T133): one offline check fails when a dated host row is older than
  // the host release date it claims to cover (coversThrough). The failure
  // message names the host, its checked date and the claimed coverage date.
  for (const host of SETUP_HOSTS) {
    const entry = HOST_MATRIX[host]
    if (entry.coversThrough === undefined) continue
    parseCheckedDate(entry.coversThrough, `${host}.coversThrough`)
    assert.ok(entry.coversThrough <= todayUtc, `${host}.coversThrough ${entry.coversThrough} is in the future (today ${todayUtc})`)
    const error = hostMatrixCoverageError(entry)
    assert.equal(error, null, error ?? `R410: ${host} coverage check failed`)
  }

  const matrixDoc = await readFile(join(process.cwd(), 'docs', 'host-matrix.md'), 'utf8')
  const matrixRows = new Map<string, string[]>()
  for (const line of matrixDoc.split('\n')) {
    const match = /^\|\s*[^|]+\(`([a-z0-9-]+)`\)\s*\|/.exec(line)
    if (!match) continue
    matrixRows.set(match[1]!, line.split('|').slice(1, -1).map((cell) => cell.trim()))
  }
  const supportLabel = (value: string, delivery?: string): string =>
    value === 'partial' && delivery ? `partial (${delivery})` : value
  const validSupport = new Set(['yes', 'partial', 'no', 'unknown'])
  for (const host of SETUP_HOSTS) {
    const entry = hostMatrixEntry(host)
    assert.equal(entry.host, host, `HOST_MATRIX entry for ${host} must name its host`)
    assert.ok(entry.sources.length > 0, `${host} must list at least one source`)
    const report = hostMatrixReport(entry)
    assert.equal(report.host, host, `hostMatrixReport host for ${host}`)
    assert.ok(report.recommendations.length > 0, `${host} must give at least one recommendation`)
    const values = [entry.apps, entry.clientCredentials, entry.enterpriseAuth, entry.skills, entry.tasks, entry.events]
    for (const value of values) {
      assert.ok(validSupport.has(value), `${host}: invalid support value ${value}`)
    }
    if (values.includes('unknown')) {
      assert.match(entry.protocolNote, /unknown/i, `${host}: unknown cells must have a reason in protocolNote`)
    }
    assert.ok(entry.minVersion, `${host} must have a minimum version or an explicit unknown reason`)
    assert.ok(entry.verifiedVersion, `${host} must have a verified version`)
    const row = matrixRows.get(host)
    assert.ok(row, `docs/host-matrix.md must have a table row for ${host}`)
    assert.equal(row![1], entry.minVersion, `${host}: docs min version must match the code`)
    assert.equal(row![2], entry.verifiedVersion, `${host}: docs verified version must match the code`)
    assert.equal(row![3], entry.apps, `${host}: docs Apps must match the code`)
    assert.equal(row![4], entry.clientCredentials, `${host}: docs Client Credentials must match the code`)
    assert.equal(row![5], entry.enterpriseAuth, `${host}: docs EMA must match the code`)
    assert.equal(row![6], entry.skills, `${host}: docs Skills must match the code`)
    assert.equal(row![7], entry.tasks, `${host}: docs Tasks must match the code`)
    assert.equal(row![8], supportLabel(entry.events, entry.eventsDelivery), `${host}: docs Events must match the code`)
    assert.ok(row![9].startsWith(entry.defaultProtocolEra), `${host}: docs default era must match the code`)
    const hostDoc = await readFile(join(process.cwd(), 'docs', 'hosts', `${host}.md`), 'utf8')
    assert.ok(hostDoc.startsWith('# ') && hostDoc.length > 100, `docs/hosts/${host}.md must be a host page`)
    assert.ok(
      hostDoc.includes(`## Host support (${entry.checkedAt ?? HOST_MATRIX_CHECKED})`),
      `docs/hosts/${host}.md must have the Host support (${entry.checkedAt ?? HOST_MATRIX_CHECKED}) section`,
    )
    assert.ok(hostDoc.includes(entry.verifiedVersion ?? ''), `docs/hosts/${host}.md must state the verified version`)
  }
  // R266 (T60) + R410 (T133): December host releases are refreshed with dated
  // sources. Claude Code 2.1.353 (2026-12-18), Codex 0.179.0 (published
  // 2026-12-17 UTC) and Goose v1.64.0 (2026-12-17) carry checkedAt 2026-12-21;
  // the Devin identity-header connection note stays at 2026-12-19. Claude
  // Desktop stays verified at 18.35363.2 because 19.39161.4 was not probed.
  const claudeCodeRow = hostMatrixEntry('claude-code')
  assert.equal(claudeCodeRow.verifiedVersion, '2.1.353')
  assert.equal(claudeCodeRow.checkedAt, '2026-12-21')
  assert.equal(claudeCodeRow.coversThrough, '2026-12-18')
  assert.equal(claudeCodeRow.skills, 'yes')
  assert.ok(claudeCodeRow.sources.includes('https://github.com/anthropics/claude-code/releases/tag/v2.1.353'))
  assert.match(claudeCodeRow.protocolNote, /generally available/i)
  assert.match(claudeCodeRow.protocolNote, /mcp_tool hooks disconnect by default/)
  assert.match(claudeCodeRow.protocolNote, /block the guarded action/i)
  assert.match(claudeCodeRow.protocolNote, /"onFailure": "continue" on the hook as the opt-out/)
  assert.match(claudeCodeRow.protocolNote, /No selected by default/)
  assert.match(claudeCodeRow.protocolNote, /sent to \/mcp/)
  assert.match(claudeCodeRow.protocolNote, /x-api-key/)
  assert.match(claudeCodeRow.protocolNote, /not the MCP Authorization header/i)
  // R418 (T146): the Claude host page states the same 2.1.353 MCP defaults
  // as the matrix row, with the read date 2026-12-21.
  const claudeCodeHostDoc = await readFile(join(process.cwd(), 'docs', 'hosts', 'claude-code.md'), 'utf8')
  assert.match(claudeCodeHostDoc, /Claude Code 2\.1\.353 MCP defaults \(read 2026-12-21\)/)
  assert.match(claudeCodeHostDoc, /`mcp_tool` hooks disconnect by default/)
  assert.match(claudeCodeHostDoc, /`"onFailure": "continue"` on the hook as the opt-out/)
  assert.match(claudeCodeHostDoc, /`\/mcp` sign-in confirmation is now the default/)
  assert.match(claudeCodeHostDoc, /No\*\* selected by default/)
  assert.match(claudeCodeHostDoc, /Sessions that cannot show the question are sent to `\/mcp`/)
  assert.match(claudeCodeHostDoc, /Checked: 2026-12-21 \(per-row `checkedAt`; sources read 2026-12-21\)/)
  assert.ok(claudeCodeHostDoc.includes('https://github.com/anthropics/claude-code/releases/tag/v2.1.353'))
  const claudeCodeAdvice = hostMatrixReport(claudeCodeRow).recommendations.join('\n')
  assert.match(claudeCodeAdvice, /mcp_tool hooks disconnect by default/)
  assert.match(claudeCodeAdvice, /read 2026-12-21/)
  assert.match(claudeCodeAdvice, /No selected by default/)
  assert.match(claudeCodeAdvice, /sent to \/mcp/)
  const codexRow = hostMatrixEntry('codex')
  assert.equal(codexRow.verifiedVersion, '0.179.0')
  assert.equal(codexRow.checkedAt, '2026-12-21')
  assert.equal(codexRow.coversThrough, '2026-12-17')
  assert.ok(codexRow.sources.includes('https://github.com/openai/codex/releases/tag/rust-v0.179.0'))
  assert.ok(codexRow.sources.includes('https://github.com/openai/codex/releases/tag/rust-v0.172.0'))
  assert.ok(codexRow.sources.includes('https://developers.openai.com/codex/changelog'))
  assert.match(codexRow.protocolNote, /0\.179\.0/)
  assert.match(codexRow.protocolNote, /temporary HTTP startup failure/i)
  assert.match(codexRow.protocolNote, /#67948/)
  assert.match(codexRow.protocolNote, /0\.172\.0/)
  assert.match(codexRow.protocolNote, /lazy/i)
  assert.match(codexRow.protocolNote, /#62366/)
  assert.match(codexRow.protocolNote, /first tool call/i)
  assert.match(codexRow.protocolNote, /mcp_lazy_stdio_startup/)
  assert.match(claudeCodeRow.protocolNote, /app-only/i)
  assert.match(claudeCodeRow.protocolNote, /_meta\.ui\.visibility/)
  assert.match(claudeCodeRow.protocolNote, /asApp/)
  assert.match(claudeCodeRow.protocolNote, /\$\.mcp\.call/)
  const windsurfRow = hostMatrixEntry('windsurf')
  assert.equal(windsurfRow.verifiedVersion, '3.17.16')
  assert.equal(windsurfRow.checkedAt, '2026-12-19')
  assert.ok(windsurfRow.sources.includes('https://docs.devin.ai/release-notes/overview'))
  assert.match(windsurfRow.protocolNote, /X-Devin-Session-Id/)
  assert.match(windsurfRow.protocolNote, /X-Devin-Bot-Id/)
  assert.match(windsurfRow.protocolNote, /X-Devin-Automation-Id/)
  assert.match(windsurfRow.protocolNote, /off by default/i)
  assert.match(windsurfRow.protocolNote, /not authentication/i)
  const claudeDesktopRow = hostMatrixEntry('claude-desktop')
  assert.equal(claudeDesktopRow.verifiedVersion, '18.35363.2')
  assert.equal(claudeDesktopRow.checkedAt, '2026-12-21')
  assert.equal(claudeDesktopRow.coversThrough, '2026-12-18')
  assert.match(claudeDesktopRow.unverifiedReason ?? '', /19\.39161\.4/)
  // R410 (T133): refreshed rows, new versions, missing notes and the staleness
  // check. Goose moves to v1.64.0, VS Code to 1.151.1, Copilot CLI to
  // 1.0.129, OpenClaw to 2026.12.17, OpenCode to 2.6.4 (skills yes) and
  // Antigravity CLI to 1.6.1; host count and setup defaults stay unchanged.
  const gooseRow = hostMatrixEntry('goose')
  assert.equal(gooseRow.minVersion, '1.62.0')
  assert.equal(gooseRow.verifiedVersion, '1.64.0')
  assert.equal(gooseRow.checkedAt, '2026-12-21')
  assert.equal(gooseRow.coversThrough, '2026-12-17')
  assert.ok(gooseRow.sources.includes('https://github.com/aaif-goose/goose/releases/tag/v1.64.0'))
  assert.match(gooseRow.protocolNote, /#13956/)
  assert.match(gooseRow.protocolNote, /#14150/)
  assert.match(gooseRow.protocolNote, /#14059/)
  assert.match(gooseRow.protocolNote, /Unicode tags/i)
  assert.equal(hostMatrixEntry('vscode').verifiedVersion, '1.151.1')
  assert.equal(hostMatrixEntry('vscode').checkedAt, '2026-12-21')
  assert.equal(hostMatrixEntry('copilot-cli').verifiedVersion, '1.0.129')
  assert.equal(hostMatrixEntry('copilot-cli').checkedAt, '2026-12-21')
  assert.equal(hostMatrixEntry('openclaw').verifiedVersion, '2026.12.17')
  assert.equal(hostMatrixEntry('openclaw').checkedAt, '2026-12-21')
  assert.equal(hostMatrixEntry('opencode').verifiedVersion, '2.6.4')
  assert.equal(hostMatrixEntry('opencode').skills, 'yes')
  assert.equal(hostMatrixEntry('antigravity').verifiedVersion, 'App 2.39.0 / CLI 1.6.1')
  assert.equal(hostMatrixEntry('inspector').checkedAt, '2026-12-21')
  assert.equal(hostMatrixEntry('hermes').checkedAt, '2026-12-21')
  assert.match(hostMatrixEntry('hermes').unverifiedReason ?? '', /v1\.0\.8/)
  assert.match(hostMatrixEntry('grok-build').unverifiedReason ?? '', /2\.0\.13/)
  assert.equal(windsurfRow.coversThrough, '2026-12-17')
  // R410: prove the staleness check catches a row older than its claim.
  const staleRow = { ...gooseRow, checkedAt: '2026-12-16', coversThrough: '2026-12-17' }
  assert.equal(
    hostMatrixCoverageError(staleRow),
    'R410: Goose (goose) is dated 2026-12-16 but claims to cover host releases through 2026-12-17; re-read the row sources or lower coversThrough',
    'R410: staleness check must fail a row older than the date it claims to cover',
  )
  const hostMatrixDoc = await readFile(join(process.cwd(), 'docs', 'host-matrix.md'), 'utf8')
  const claudeHostDoc = await readFile(join(process.cwd(), 'docs', 'hosts', 'claude.md'), 'utf8')
  for (const text of [hostMatrixDoc, claudeHostDoc]) {
    assert.match(text, /mcp-client-2026-11-21/)
    assert.match(text, /P-384/)
    assert.match(text, /2027-02-16/)
  }
  // R410: the dated source table has one row per host with the exact URL read
  // and read date 2026-12-21.
  const datedRows = new Map<string, string>()
  for (const line of hostMatrixDoc.split('\n')) {
    const match = /^\|\s*`([a-z0-9-]+)`\s*\|/.exec(line)
    if (!match) continue
    datedRows.set(match[1]!, line)
  }
  assert.equal(datedRows.size, 20, 'R410: docs/host-matrix.md dated source table must have 20 host rows')
  for (const host of SETUP_HOSTS) {
    const line = datedRows.get(host)
    assert.ok(line, `R410: docs/host-matrix.md dated source table must have a row for ${host}`)
    assert.match(line!, /read 2026-12-21/, `R410: ${host} dated source row must record read 2026-12-21`)
  }
  // R279 (T68): the dated host-capability addendum covers each of the 20 host
  // ids, states the mcpclients.dev source date and keeps sampling off by
  // default (D7/D22, SEP-2577). It does not change the host matrix or setup.
  const capabilityDoc = await readFile(join(process.cwd(), 'docs', 'host-capabilities.md'), 'utf8')
  assert.match(capabilityDoc, /2026-12-14/, 'host-capabilities.md must state the mcpclients.dev source date 2026-12-14')
  assert.match(capabilityDoc, /mcpclients\.dev/, 'host-capabilities.md must cite mcpclients.dev')
  assert.match(capabilityDoc, /SEP-2577/, 'host-capabilities.md must cite the SEP-2577 sampling deprecation')
  assert.match(capabilityDoc, /off by default/i, 'host-capabilities.md must state that sampling stays off by default')
  assert.match(capabilityDoc, /AGENT_ENV_SAMPLING_ENABLED=0/, 'host-capabilities.md must state the sampling-default flag')
  assert.match(capabilityDoc, /D7\/D22/, 'host-capabilities.md must reference D7/D22 for the sampling default')
  const capabilityRows = new Map<string, string[]>()
  for (const line of capabilityDoc.split('\n')) {
    const match = /^\|\s*[^|]+\(`([a-z0-9-]+)`\)\s*\|/.exec(line)
    if (!match) continue
    capabilityRows.set(match[1]!, line.split('|').slice(1, -1).map((cell) => cell.trim()))
  }
  assert.equal(capabilityRows.size, 20, 'host-capabilities.md must have one row for each of the 20 hosts (R279)')
  for (const host of SETUP_HOSTS) {
    const row = capabilityRows.get(host)
    assert.ok(row, `docs/host-capabilities.md must have a table row for ${host}`)
    assert.equal(row!.length, 8, `${host}: host-capabilities row must have 8 columns`)
    for (const value of row!.slice(1, 7)) {
      assert.ok(validSupport.has(value), `${host}: invalid capability value ${value}`)
    }
    assert.equal(row![6], 'unknown', `${host}: sampling capability stays unknown without a dated source`)
    assert.match(row![7]!, /mcpclients\.dev 2026-12-14|no source/, `${host}: capability row needs a dated source or an explicit no-source note`)
  }
  // R407 (T135): the addendum carries the date of its supporting sources, and
  // this check fails when that date is older than the newest dated supporting
  // source already in the repository.
  const capabilitySourceDate = /^Source date: \*\*(\d{4}-\d{2}-\d{2})\*\*\.$/m.exec(capabilityDoc)
  assert.ok(capabilitySourceDate, 'host-capabilities.md must carry a Source date: **YYYY-MM-DD**. marker')
  const capabilityDate = capabilitySourceDate![1]!
  const supportingDates: string[] = []
  const collectDates = (text: string, pattern: RegExp): void => {
    for (const match of text.matchAll(pattern)) supportingDates.push(match[1]!)
  }
  const round36 = await readFile(join(process.cwd(), 'docs', 'research', 'round36-2026-12.md'), 'utf8')
  collectDates(round36, /\*\*Date:\*\* (\d{4}-\d{2}-\d{2})/g)
  for (const name of ['mcp-apps.md', 'host-matrix.md']) {
    const text = await readFile(join(process.cwd(), 'docs', name), 'utf8')
    collectDates(text, /\bread (\d{4}-\d{2}-\d{2})/g)
    collectDates(text, /\b(?:Checked on|rechecked on) \*\*(\d{4}-\d{2}-\d{2})\*\*/g)
  }
  for (const name of await readdir(join(process.cwd(), 'docs', 'hosts'))) {
    if (!name.endsWith('.md')) continue
    const text = await readFile(join(process.cwd(), 'docs', 'hosts', name), 'utf8')
    collectDates(text, /\bread (\d{4}-\d{2}-\d{2})/g)
  }
  const matrixSource = await readFile(
    join(process.cwd(), 'agent-env-mcp-server', 'src', 'lib', 'host-matrix.ts'),
    'utf8',
  )
  collectDates(matrixSource, /HOST_MATRIX_CHECKED = '(\d{4}-\d{2}-\d{2})'/g)
  collectDates(matrixSource, /checkedAt: '(\d{4}-\d{2}-\d{2})'/g)
  assert.ok(supportingDates.length > 0, 'R407: supporting source dates must be discoverable')
  const newestSupportingDate = supportingDates.sort().at(-1)!
  assert.ok(
    capabilityDate >= newestSupportingDate,
    `R407: host-capabilities.md source date ${capabilityDate} is older than newest supporting source ${newestSupportingDate}`,
  )
  // R407 (T135): per-host detail table covers all 20 hosts with the December
  // capabilities, keeps undocumented cells explicit, and cites Goose,
  // VS Code #349603 and Cursor. The 20-host list and setup defaults stay.
  assert.match(capabilityDoc, /Goose v1\.64\.0/, 'host-capabilities.md must cite Goose v1.64.0')
  assert.match(capabilityDoc, /#349603/, 'host-capabilities.md must cite VS Code issue #349603')
  assert.match(capabilityDoc, /Cursor IDE 3\.31/, 'host-capabilities.md must cite Cursor release notes')
  assert.match(capabilityDoc, /_meta\.ui\.visibility/, 'host-capabilities.md must cover _meta.ui.visibility')
  assert.match(capabilityDoc, /App-origin marker/, 'host-capabilities.md must cover the app-origin marker')
  // R470 (T195): dated host guidance refresh (read 2026-12-22) must keep the
  // version dates and exact limits; the check is offline and reads only docs.
  const t195CapabilityMust = [
    /Host guidance refresh \(T195 \/ R470, read 2026-12-22\)/,
    /Claude Code 2\.1\.353 \(2026-12-18; MCP and permissions docs read 2026-12-22\)/,
    /tool search is on by default/i,
    /50,000 characters/,
    /25,000 tokens/,
    /16 MiB/,
    /--disallowedTools/,
    /skips[\s\S]*?mcp__[\s\S]*?parentheses/,
    /VS Code 1\.147 \(2026-11-18; release notes read 2026-12-22\)/,
    /chat\.agentHost\.mcpSkills\.enabled/,
    /Copilot CLI 1\.0\.125 \(2026-12-11; release notes read 2026-12-22\)/,
    /45 seconds/,
    /stored MCP secrets/,
  ]
  for (const pattern of t195CapabilityMust) {
    assert.match(capabilityDoc, pattern, `host-capabilities.md R470 dated guidance missing ${pattern}`)
  }
  assert.match(hostMatrixDoc, /Host guidance refresh \(T195 \/ R470, read 2026-12-22\)/)
  assert.match(hostMatrixDoc, /VS Code 1\.147 \(2026-11-18\)/)
  assert.match(hostMatrixDoc, /Copilot CLI 1\.0\.125 \(2026-12-11\)/)
  assert.match(hostMatrixDoc, /--disallowedTools/)
  const t195ClaudeDoc = await readFile(join(process.cwd(), 'docs', 'hosts', 'claude-code.md'), 'utf8')
  const t195VscodeDoc = await readFile(join(process.cwd(), 'docs', 'hosts', 'vscode.md'), 'utf8')
  const t195CopilotDoc = await readFile(join(process.cwd(), 'docs', 'hosts', 'copilot-cli.md'), 'utf8')
  assert.match(t195ClaudeDoc, /## Claude Code MCP limits and permission caveats \(read 2026-12-22\)/)
  assert.match(t195ClaudeDoc, /50,000 characters/)
  assert.match(t195ClaudeDoc, /25,000 tokens/)
  assert.match(t195ClaudeDoc, /--disallowedTools/)
  assert.match(t195ClaudeDoc, /skips[\s\S]*?parentheses/)
  assert.match(t195VscodeDoc, /## VS Code 1\.147 skills default and config migration \(read 2026-12-22\)/)
  assert.match(t195VscodeDoc, /2026-11-18/)
  assert.match(t195VscodeDoc, /chat\.agentHost\.mcpSkills\.enabled/)
  assert.match(t195CopilotDoc, /## Copilot CLI 1\.0\.125 timeouts and secret scoping \(read 2026-12-22\)/)
  assert.match(t195CopilotDoc, /2026-12-11/)
  assert.match(t195CopilotDoc, /45 seconds/)
  assert.match(t195CopilotDoc, /stored MCP secrets/)
  assert.match(capabilityDoc, /Structured output/, 'host-capabilities.md must cover structured output')
  assert.match(capabilityDoc, /undocumented/, 'host-capabilities.md must mark undocumented capabilities')
  assert.match(capabilityDoc, /ext-apps\/issues\/738/, 'host-capabilities.md must cite ext-apps issue #738')
  const detailStart = capabilityDoc.indexOf('## Per-host detail table')
  assert.ok(detailStart >= 0, 'host-capabilities.md must have a per-host detail table')
  const detailText = capabilityDoc.slice(detailStart)
  const detailHeader = detailText.split('\n').find((line) => line.startsWith('| Host id |'))
  assert.ok(detailHeader, 'host-capabilities.md must have a per-host detail table')
  assert.equal(detailHeader!.split('|').slice(1, -1).length, 10, 'detail table must have 10 columns')
  const detailRows = new Map<string, string[]>()
  for (const line of detailText.split('\n')) {
    const match = /^\|\s*`([a-z0-9-]+)`\s*\|/.exec(line)
    if (!match) continue
    detailRows.set(match[1]!, line.split('|').slice(1, -1).map((cell) => cell.trim()))
  }
  assert.equal(detailRows.size, 20, 'detail table must have one row for each of the 20 hosts')
  const detailValues = new Set(['yes', 'partial', 'no', 'undocumented'])
  for (const host of SETUP_HOSTS) {
    const row = detailRows.get(host)
    assert.ok(row, `detail table must have a row for ${host}`)
    assert.equal(row!.length, 10, `${host}: detail row must have 10 columns`)
    for (const value of row!.slice(1, 8)) {
      assert.ok(detailValues.has(value), `${host}: invalid detail value ${value}`)
    }
    assert.match(row![9]!, /2026-\d{2}-\d{2}/, `${host}: detail row needs a dated source`)
  }
  // R417 (T145): the dated Inspector advisory GHSA-pm8r-w6jq-59hg and the
  // 2.20.0 minimum safe version must stay in the security and host guidance.
  // Pure document text checks; no network, no host row or setup change.
  const assertInspectorAdvisoryGuidance = (text: string, label: string): void => {
    assert.ok(text.includes('GHSA-pm8r-w6jq-59hg'), `${label} must cite GHSA-pm8r-w6jq-59hg (R417)`)
    assert.ok(
      text.includes('https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-pm8r-w6jq-59hg'),
      `${label} must link the GHSA-pm8r-w6jq-59hg advisory (R417)`,
    )
    assert.ok(text.includes('`@modelcontextprotocol/inspector` <= 2.19.0'), `${label} must state the affected Inspector range <= 2.19.0 (R417)`)
    assert.ok(text.includes('fixed in 2.20.0'), `${label} must state the fix in 2.20.0 (R417)`)
    assert.match(text, /Inspector 2\.20\.0 or\s+newer\s+is the minimum\s+safe\s+version/i, `${label} must state Inspector 2.20.0 or newer is the minimum safe version (R417)`)
    assert.match(text, /read\s+2026-12-21/, `${label} must date the advisory source read 2026-12-21 (R417)`)
  }
  for (const rel of ['security.md', 'mcp-apps.md', 'host-capabilities.md', join('hosts', 'inspector.md')]) {
    const doc = await readFile(join(process.cwd(), 'docs', rel), 'utf8')
    assertInspectorAdvisoryGuidance(doc, `docs/${rel}`)
  }
  const r417InspectorDoc = await readFile(join(process.cwd(), 'docs', 'hosts', 'inspector.md'), 'utf8')
  assert.throws(
    () => assertInspectorAdvisoryGuidance(r417InspectorDoc.replaceAll('GHSA-pm8r-w6jq-59hg', 'GHSA-removed'), 'removed id'),
    /must cite GHSA-pm8r-w6jq-59hg/,
    'R417: the doc check must fail if the advisory id disappears',
  )
  assert.throws(
    () => assertInspectorAdvisoryGuidance(r417InspectorDoc.replaceAll('Inspector 2.20.0 or newer is the minimum safe version', 'Use a recent build'), 'removed minimum'),
    /minimum safe version/,
    'R417: the doc check must fail if the 2.20.0 minimum disappears',
  )
  assert.equal(Object.keys(HOST_MATRIX).length, 20, 'R417: the host count stays 20')
  assert.equal(SETUP_HOSTS.length, 20, 'R417: SETUP_HOSTS stays 20')

  // R425 (T153): per-host skills availability (project skill folders and
  // Skills over MCP) is dated read 2026-12-21 in host-capabilities.md, matches
  // every host page and agrees with the matrix Skills column. A host that
  // claims yes/partial without a dated source fails.
  const skillsHeader = '## Skills availability (R425 / T153, read 2026-12-21)'
  const skillsStart = capabilityDoc.indexOf(skillsHeader)
  assert.ok(skillsStart >= 0, 'R425: host-capabilities.md must have the Skills availability section (read 2026-12-21)')
  const skillsEnd = capabilityDoc.indexOf('\n## ', skillsStart + skillsHeader.length)
  const skillsSection = capabilityDoc.slice(skillsStart, skillsEnd < 0 ? undefined : skillsEnd)
  const skillValues = new Set(['yes', 'partial', 'no', 'undocumented'])
  const parseSkillsRows = (section: string): Map<string, string[]> => {
    const rows = new Map<string, string[]>()
    for (const line of section.split('\n')) {
      const match = /^\|\s*`([a-z0-9-]+)`\s*\|/.exec(line)
      if (!match) continue
      rows.set(match[1]!, line.split('|').slice(1, -1).map((cell) => cell.trim()))
    }
    return rows
  }
  const assertSkillsTable = (section: string, label: string): Map<string, string[]> => {
    const rows = parseSkillsRows(section)
    assert.equal(rows.size, 20, `${label} must have one row for each of the 20 hosts`)
    for (const host of SETUP_HOSTS) {
      const row = rows.get(host)
      assert.ok(row, `${label} must have a row for ${host}`)
      assert.equal(row!.length, 5, `${label}: ${host} row must have 5 columns`)
      assert.ok(skillValues.has(row![1]!), `${label}: ${host} invalid project skill folder value ${row![1]}`)
      assert.ok(skillValues.has(row![2]!), `${label}: ${host} invalid Skills over MCP value ${row![2]}`)
      if (row![1] === 'yes' || row![1] === 'partial' || row![2] === 'yes' || row![2] === 'partial') {
        assert.match(row![4]!, /2026-12-21/, `${label}: ${host} claims skill support without a dated source (read 2026-12-21)`)
      }
      assert.match(row![4]!, /\d{4}-\d{2}-\d{2}/, `${label}: ${host} skills row needs a dated source`)
    }
    return rows
  }
  const skillsRows = assertSkillsTable(skillsSection, 'host-capabilities.md Skills availability')
  const skillsPagePattern =
    /^- Skills availability \(read 2026-12-21\): project skill folders ([a-z]+); Skills over MCP ([a-z]+); .+ \(source: .*2026-\d{2}-\d{2}.*\)\.$/
  const assertSkillsLine = (
    host: string,
    pageLine: string,
    tableRow: string[],
    matrixEntry: { skills: string },
  ): void => {
    const pageMatch = skillsPagePattern.exec(pageLine)
    assert.ok(pageMatch, `R425: docs/hosts/${host}.md skills availability line is malformed`)
    assert.equal(pageMatch![1], tableRow[1], `R425: ${host} host page project skill folders (${pageMatch![1]}) disagrees with host-capabilities.md (${tableRow[1]})`)
    assert.equal(pageMatch![2], tableRow[2], `R425: ${host} host page Skills over MCP (${pageMatch![2]}) disagrees with host-capabilities.md (${tableRow[2]})`)
    assert.equal(tableRow[2], matrixEntry.skills, `R425: ${host} host-capabilities.md Skills over MCP (${tableRow[2]}) disagrees with matrix (${matrixEntry.skills})`)
  }
  let claudeSkillsLine = ''
  for (const host of SETUP_HOSTS) {
    const row = skillsRows.get(host)!
    const entry = hostMatrixEntry(host)
    const hostSkillsDoc = await readFile(join(process.cwd(), 'docs', 'hosts', `${host}.md`), 'utf8')
    const skillsLine = hostSkillsDoc.split('\n').find((line) => line.startsWith('- Skills availability (read 2026-12-21):'))
    assert.ok(skillsLine, `R425: docs/hosts/${host}.md must state Skills availability (read 2026-12-21)`)
    assertSkillsLine(host, skillsLine!, row, entry)
    if (host === 'claude-code') claudeSkillsLine = skillsLine!
  }
  assert.equal(hostMatrixEntry('vscode').skills, 'partial', 'R425: VS Code Skills over MCP is partial (experimental opt-in)')
  assert.match(capabilityDoc, /Skills over MCP/, 'R425: host-capabilities.md must cover Skills over MCP')
  assert.match(capabilityDoc, /Project skill folders/, 'R425: host-capabilities.md must cover project skill folders')
  assert.match(capabilityDoc, /SEP-2640/, 'R425: host-capabilities.md must cite SEP-2640')
  assert.match(capabilityDoc, /generally available/, 'R425: host-capabilities.md must state Claude Code 2.1.353 GA')
  assert.match(capabilityDoc, /OpenCode 2\.6\.0/, 'R425: host-capabilities.md must state OpenCode 2.6.0 server skills by default')
  assert.match(capabilityDoc, /Codex 0\.179\.0/, 'R425: host-capabilities.md must state Codex 0.179.0 local skills')
  const agentSkillDoc = await readFile(join(process.cwd(), 'docs', 'agent-skill.md'), 'utf8')
  assert.match(agentSkillDoc, /## Host availability \(read 2026-12-21\)/, 'R425: docs/agent-skill.md must have the dated Host availability section')
  assert.match(agentSkillDoc, /Claude Code 2\.1\.353 \(2026-12-18\)/)
  assert.match(agentSkillDoc, /generally available/)
  assert.match(agentSkillDoc, /OpenCode 2\.6\.0 \(2026-12-17\)/)
  assert.match(agentSkillDoc, /Codex 0\.179\.0 \(2026-12-17\)/)
  assert.match(agentSkillDoc, /does not call `skills\/list`/)
  assert.match(agentSkillDoc, /VS Code GitHub Copilot 1\.151\.1/)
  const claudeSkillsRow = skillsRows.get('claude-code')!
  const claudeSkillsSectionLine = skillsSection.split('\n').find((line) => line.startsWith('| `claude-code` |'))!
  assert.throws(
    () => assertSkillsTable(
      skillsSection.replace(claudeSkillsSectionLine, claudeSkillsSectionLine.replace(/2026-\d{2}-\d{2}/g, 'undated')),
      'undated skills table',
    ),
    /claims skill support without a dated source/,
    'R425: a host that claims skill support without a dated source must fail',
  )
  const hermesSkillsSectionLine = skillsSection.split('\n').find((line) => line.startsWith('| `hermes` |'))!
  assert.throws(
    () => assertSkillsTable(skillsSection.replace(hermesSkillsSectionLine, '| `hermes` | undocumented | no | missing source | none |'), 'bad source skills table'),
    /skills row needs a dated source/,
    'R425: a skills row without any dated source must fail',
  )
  assert.throws(
    () => assertSkillsLine('claude-code', claudeSkillsLine.replace('project skill folders yes', 'project skill folders no'), claudeSkillsRow, claudeCodeRow),
    /disagrees with host-capabilities\.md/,
    'R425: a host page that disagrees with the skills table must fail',
  )
  assert.throws(
    () => assertSkillsLine('claude-code', claudeSkillsLine, claudeSkillsRow, { ...claudeCodeRow, skills: 'no' }),
    /disagrees with matrix/,
    'R425: a skills table that disagrees with the matrix must fail',
  )
  assert.equal(Object.keys(HOST_MATRIX).length, 20, 'R425: the host count stays 20')
  assert.equal(SETUP_HOSTS.length, 20, 'R425: SETUP_HOSTS stays 20')
  const startedAt = performance.now()
  const previousHome = process.env.AGENT_ENV_HOME
  const previousWorkspace = process.env.AGENT_ENV_WORKSPACE_DIR
  const previousSkillSync = process.env.AGENT_ENV_SKILL_SYNC
  const home = await mkdtemp(join(tmpdir(), 'host-smoke-'))
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  await mkdir(join(home, 'skills', '.gate'), { recursive: true })

  // The server and config read AGENT_ENV_HOME when they load, so set both
  // values before the dynamic imports below. Nothing outside `home` is read.
  process.env.AGENT_ENV_HOME = home
  process.env.AGENT_ENV_WORKSPACE_DIR = workspace
  process.env.AGENT_ENV_SKILL_SYNC = '0'

  // R313: every id in the host list must have a `config <host>` entry (both the
  // config-snippets generator and the legacy hostconfig table), a rendered
  // remote/local snippet, and a host page that names its `config <host>`
  // command. A host added to SETUP_HOSTS without these fails here, so the host
  // list, the config entries and the docs cannot drift apart again.
  {
    const { CONFIG_HOSTS, renderConfigSnippet } = await import('../agent-env-mcp-server/src/config-snippets.js')
    const { HOSTS, renderHostConfig } = await import('../agent-env-mcp-server/src/hostconfig.js')
    const entry = join(process.cwd(), 'dist-entry.mjs')
    for (const host of SETUP_HOSTS) {
      assert.ok((CONFIG_HOSTS as readonly string[]).includes(host), `R313: config command has an entry for ${host}`)
      assert.ok((HOSTS as readonly string[]).includes(host), `R313: legacy hostconfig has an entry for ${host}`)
      const remoteSnippet = renderConfigSnippet(host, entry, { oauth: true })
      assert.ok(remoteSnippet && !remoteSnippet.startsWith('Unknown'), `R313: config ${host} renders a remote snippet`)
      assert.ok(
        remoteSnippet!.includes('https://your-server.example/mcp?profile=gateway'),
        `R313: config ${host} uses the remote URL with the gateway profile`,
      )
      const tokenSnippet = renderConfigSnippet(host, entry, { oauth: true, tokenEnv: 'AENV_TOKEN' })
      assert.ok(tokenSnippet && !/aenv_[0-9a-f]/.test(tokenSnippet), `R313: config ${host} token variant keeps only an env reference`)
      const localSnippet = renderConfigSnippet(host, entry)
      assert.ok(localSnippet && !localSnippet.startsWith('Unknown'), `R313: config ${host} renders a local snippet`)
      if (host === 'openclaw' || host === 'opencode') {
        const localEntry = JSON.parse(localSnippet ?? '{}').mcpServers?.['mcp-aio']
        assert.equal(localEntry?.command, 'node', `R388: config ${host} without --oauth renders the local node command`)
        assert.deepEqual(localEntry?.args, [entry, '--profile', 'gateway'], `R388: config ${host} local args name the entry and gateway profile`)
      }
      const legacyRemote = renderHostConfig(host, entry, { remote: true })
      assert.ok(legacyRemote && !legacyRemote.startsWith('Unknown host'), `R313: --config ${host} renders a remote snippet`)
      const doc = await readFile(join('docs', 'hosts', `${host}.md`), 'utf8')
      assert.ok(doc.includes(`config ${host}`), `R313: docs/hosts/${host}.md names config ${host}`)
      assert.ok(/https:\/\//.test(doc), `R313: docs/hosts/${host}.md links a vendor source`)
    }
    // Cursor remote entries use url and headers only; there is no type field
    // (cursor.md). Both generator paths must keep that shape.
    const cursorSnippet = JSON.parse(renderConfigSnippet('cursor', entry, { oauth: true }) ?? '{}') as {
      mcpServers?: Record<string, Record<string, unknown>>
    }
    assert.equal(cursorSnippet.mcpServers?.['mcp-aio']?.type, undefined, 'R313: config cursor remote has no type field')
    const cursorLegacy = JSON.parse(renderHostConfig('cursor', entry, { remote: true })) as {
      mcpServers?: Record<string, Record<string, unknown>>
    }
    assert.equal(cursorLegacy.mcpServers?.['mcp-aio']?.type, undefined, 'R313: --config cursor remote has no type field')
  }

  await writeFile(join(workspace, 'small.txt'), 'small host smoke result', 'utf8')
  const lines: string[] = []
  for (let line = 1; line <= 220; line += 1) {
    if (line === 1) lines.push('BIG_START')
    else if (line === 100) lines.push(`${NEEDLE}`)
    else if (line === 150) lines.push(`${RAW_SECRET}`)
    else if (line === 220) lines.push('BIG_END')
    else lines.push(`LINE_${String(line).padStart(3, '0')}: ${'x'.repeat(60)}`)
  }
  await writeFile(join(workspace, 'big.txt'), `${lines.join('\n')}\n`, 'utf8')

  await writeSkill(home, 'deploy-checklist', 'Checklist before a deploy', 'Read the release notes, then run the smoke test.')
  await writeSkill(home, 'candidate-skill', 'A candidate that is not promoted yet', 'Candidate body: never published.')
  await writeSkill(home, 'demoted-skill', 'A demoted skill', 'Demoted body: never published.')
  await writeSkill(home, 'secret-skill', `Leaked key ${RAW_SECRET}`, `Use the key ${RAW_SECRET} to call the API.`)
  await writeFile(
    join(home, 'skills', '.gate', 'skill-gate.jsonl'),
    [
      gateEntry('Deploy checklist', 'deploy-checklist', 'promoted'),
      gateEntry('Candidate skill', 'candidate-skill', 'candidate'),
      gateEntry('Demoted skill', 'demoted-skill', 'demoted'),
      gateEntry('Secret skill', 'secret-skill', 'promoted'),
    ]
      .map((entry) => JSON.stringify(entry))
      .join('\n') + '\n',
    'utf8',
  )

  let server: Server | null = null
  let appStores: Record<string, any> | null = null
  let stopBackground: (() => Promise<void> | void) | null = null
  let legacyClient: Client | null = null
  let legacyTransport: StreamableHTTPClientTransport | null = null
  let modernClient: Client | null = null
  let modernTransport: StreamableHTTPClientTransport | null = null
  const extraClients: Array<{ client: Client; transport: StreamableHTTPClientTransport }> = []
  const watchdog = setTimeout(() => {
    console.error('FAIL host-smoke: watchdog fired after 90 s')
    process.exitCode = 1
    process.exit(1)
  }, 90_000)
  const step = async <T>(label: string, fn: () => Promise<T>, timeoutMs = 15_000): Promise<T> => {
    try {
      return await withTimeout(fn(), timeoutMs, label)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`${label}: ${message}`)
    }
  }
  const submitFeedback = async (client: Client, type = 'bug', message = `${PRIVATE_NOTE} ${RAW_SECRET}`): Promise<string> => {
    const submitted = await client.callTool({
      name: 'submit_feedback',
      arguments: { type, message, tool: 'fs_read' },
    })
    assert.notEqual(submitted.isError, true, `submit_feedback failed: ${JSON.stringify(submitted.content).slice(0, 300)}`)
    const ack = JSON.parse(String((submitted.content as Array<{ text?: string }>)[0]?.text ?? '{}')) as Record<string, any>
    assert.ok(typeof ack.id === 'string' && ack.id, 'submit_feedback must return an id')
    return ack.id as string
  }
  const openStream = async (
    client: Client,
    tracker: StreamTracker,
    params: Record<string, unknown>,
  ): Promise<StreamHandle> => {
    const controller = new AbortController()
    const activeBefore = tracker.frames.filter((frame) => frame.method === 'notifications/events/active').length
    const done = customRequest(client, 'events/stream', params, { signal: controller.signal, timeout: 14_000 })
    done.catch(() => undefined)
    let closed = false
    const close = async (): Promise<void> => {
      if (closed) return
      closed = true
      controller.abort()
      await done.catch(() => undefined)
    }
    const waitForActive = async (): Promise<StreamFrame> => {
      const started = Date.now()
      for (;;) {
        const actives = tracker.frames.filter((frame) => frame.method === 'notifications/events/active')
        if (actives.length > activeBefore) return actives[activeBefore]!
        if (Date.now() - started > 5_000) {
          throw new Error(`timed out waiting for notifications/events/active: ${JSON.stringify(tracker.frames)}`)
        }
        await delay(10)
      }
    }
    const active = await Promise.race([
      waitForActive(),
      done.then(
        () => {
          throw new Error('events/stream ended before notifications/events/active')
        },
        (error: unknown) => {
          throw error
        },
      ),
    ])
    return { controller, done, active, close }
  }
  const waitForPollEvent = async (
    client: Client,
    name: string,
    cursor: string,
    predicate: (event: Record<string, any>) => boolean,
    extra: Record<string, unknown> = {},
    timeoutMs = 3_000,
  ): Promise<{ event: Record<string, any>; poll: Record<string, any> }> => {
    const started = Date.now()
    let nextCursor = cursor
    for (;;) {
      const poll = await customRequest(client, 'events/poll', { name, cursor: nextCursor, ...extra })
      const event = (poll.events as Array<Record<string, any>>).find(predicate)
      if (event) return { event, poll }
      nextCursor = typeof poll.cursor === 'string' ? poll.cursor : nextCursor
      if (Date.now() - started > timeoutMs) {
        throw new Error(`timed out waiting for a ${name} event: ${JSON.stringify(poll)}`)
      }
      await delay(30)
    }
  }

  try {
    const { config } = await import('../agent-env-mcp-server/src/config.js')
    const { createMcpAioApp } = await import('../server.js')
    const previousEventsEnabled = process.env.AGENT_ENV_EVENTS_ENABLED
    process.env.AGENT_ENV_EVENTS_ENABLED = '1'
    const created = await createMcpAioApp(
      { ...config, home, workspaceDir: workspace, irreversibleGuard: false },
      { disableScheduler: true, allowLocalBridge: false, allowLocalInference: false },
    )
    appStores = created.stores as unknown as Record<string, any>
    stopBackground = created.stopBackground
    server = created.app.listen(0, '127.0.0.1')
    await new Promise<void>((done) => {
      server!.once('listening', () => done())
    })
    const address = server.address()
    if (!address || typeof address !== 'object') throw new Error('the server did not bind a loopback port')
    const base = `http://127.0.0.1:${address.port}`

    // Temporary token through the same claim + mint path an operator uses.
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'host-smoke-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed in a fresh AGENT_ENV_HOME')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'host-smoke', role: 'admin', scopes: ['mcp:call', 'mcp:write', 'traces:read', 'admin'] }),
    })
    assert.equal(minted.status, 201, `token mint failed: ${minted.status}`)
    const mintBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintBody.token, `token mint returned no token: ${mintBody.error ?? minted.status}`)
    const token = mintBody.token!
    const headers = { Authorization: `Bearer ${token}` }
    const mintToken = async (label: string, role: 'admin' | 'agent', scopes: string[]): Promise<string> => {
      const response = await fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ label, role, scopes }),
      })
      assert.equal(response.status, 201, `token mint failed for ${label}: ${response.status}`)
      const body = (await response.json()) as { token?: string; error?: string }
      assert.ok(body.token, `token mint returned no token for ${label}: ${body.error ?? response.status}`)
      return body.token!
    }
    const tokenA = await mintToken('host-smoke-agent-a', 'agent', ['mcp:call', 'mcp:write'])
    const tokenB = await mintToken('host-smoke-agent-b', 'agent', ['mcp:call'])
    const openModern = async (
      name: string,
      bearer: string,
      extraHeaders: Record<string, string> = {},
      query = 'profile=full&maxOutputChars=1000',
    ): Promise<{ client: Client; transport: StreamableHTTPClientTransport }> => {
      const transport = new StreamableHTTPClientTransport(
        new URL(`${base}/mcp?${query}&session=${encodeURIComponent(name)}`),
        { requestInit: { headers: { Authorization: `Bearer ${bearer}`, ...extraHeaders } } },
      )
      const client = new Client({ name, version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
      await client.connect(transport)
      const entry = { client, transport }
      extraClients.push(entry)
      return entry
    }

    // 1. initialize via the real client in the legacy era.
    legacyTransport = new StreamableHTTPClientTransport(new URL(`${base}/mcp?profile=full&maxOutputChars=1000&session=host-smoke-legacy`), {
      requestInit: { headers },
    })
    legacyClient = new Client({ name: 'host-smoke-legacy', version: '1.0.0' })
    await step('initialize', async () => {
      await legacyClient!.connect(legacyTransport!)
      const version = legacyClient!.getServerVersion()
      assert.equal(version?.name, SERVER_NAME, 'initialize serverInfo.name')
      assert.equal(legacyClient!.getNegotiatedProtocolVersion(), '2025-11-25', 'legacy protocol version')
      const capabilities = legacyClient!.getServerCapabilities() as Record<string, any> | undefined
      assert.ok(capabilities?.resources, 'initialize must declare resources')
      assert.ok(capabilities?.extensions?.['io.modelcontextprotocol/skills'], 'initialize must advertise skills')
      assert.ok(capabilities?.extensions?.['io.modelcontextprotocol/events'], 'initialize must advertise events')
    })

    // 2. server/discover via the real client in the modern era.
    modernTransport = new StreamableHTTPClientTransport(new URL(`${base}/mcp?profile=full&maxOutputChars=1000&session=host-smoke-modern`), {
      requestInit: { headers },
    })
    modernClient = new Client(
      { name: 'host-smoke-modern', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } },
    )
    let discover: Record<string, any> = {}
    await step('server/discover', async () => {
      await modernClient!.connect(modernTransport!)
      assert.equal(modernClient!.getNegotiatedProtocolVersion(), MODERN, 'modern protocol version')
      const discovered = modernClient!.getDiscoverResult() ?? (await modernClient!.discover())
      discover = discovered as unknown as Record<string, any>
      const serverInfo = discover._meta?.['io.modelcontextprotocol/serverInfo'] as { name?: string; version?: string } | undefined
      assert.equal(serverInfo?.name, SERVER_NAME, 'server/discover serverInfo.name')
      assert.ok(serverInfo?.version, 'server/discover serverInfo.version')
      const capabilities = discover.capabilities as Record<string, any>
      assert.ok(capabilities.resources, 'server/discover must declare resources')
      const extensions = capabilities.extensions as Record<string, unknown>
      assert.ok(extensions?.['io.modelcontextprotocol/skills'], 'server/discover must advertise skills')
      assert.ok(extensions?.['io.modelcontextprotocol/events'], 'server/discover must advertise events')
      const eventsCapability = extensions?.['io.modelcontextprotocol/events'] as Record<string, any>
      assert.deepEqual(eventsCapability.delivery, ['poll', 'stream'], 'events capability delivery modes without webhook')
      for (const method of ['events/list', 'events/poll', 'events/stream']) {
        assert.ok(eventsCapability.methods?.includes(method), `events capability must include ${method}`)
      }
      assert.equal(eventsCapability.methods?.includes('events/subscribe'), false, 'webhook stays off by default')
    })

    let agentAClient: Client | null = null
    let agentBClient: Client | null = null
    await step('modern clients for tokens A and B', async () => {
      agentAClient = (await openModern('host-smoke-agent-a', tokenA)).client
      agentBClient = (await openModern('host-smoke-agent-b', tokenB)).client
    })

    // 3. Skills extension: only promoted skills, get matches list, resource
    // read matches the manifest digest and size.
    await step('skills/list + skills/get + resources/read', async () => {
      const listed = await customRequest(modernClient!, 'skills/list')
      const skills = listed.skills as Array<Record<string, any>>
      assert.ok(Array.isArray(skills), 'skills/list must return a skills array')
      const names = skills.map((skill) => skill.frontmatter.name as string)
      assert.ok(names.includes('deploy-checklist'), 'promoted skill must be listed')
      assert.ok(names.some((name) => name.startsWith('playbook-')), 'repository playbooks must be listed')
      for (const hidden of ['candidate-skill', 'demoted-skill', 'secret-skill']) {
        assert.equal(names.includes(hidden), false, `${hidden} must not be listed`)
      }
      assert.equal(JSON.stringify(skills).includes(RAW_SECRET), false, 'skills/list must not leak a secret')
      const deploy = skills.find((skill) => skill.frontmatter.name === 'deploy-checklist')!
      assert.equal(deploy.uri, 'skill://mcp-aio/deploy-checklist/SKILL.md')
      const got = await customRequest(modernClient!, 'skills/get', { uri: deploy.uri })
      assert.deepEqual(got.skill, deploy, 'skills/get must return the same entry as skills/list')
      await assert.rejects(
        () => customRequest(modernClient!, 'skills/get', { uri: 'skill://mcp-aio/candidate-skill/SKILL.md' }),
        'skills/get must refuse a candidate skill',
      )
      const manifestResource = (deploy.resources as Array<Record<string, any>>).find((resource) => resource.uri === deploy.uri)!
      assert.ok(manifestResource, 'the manifest must list the SKILL.md resource')
      const read = await modernClient!.readResource({ uri: deploy.uri })
      assert.equal(read.contents.length, 1)
      const text = (read.contents[0] as { text?: string }).text ?? ''
      assert.match(text, /name: deploy-checklist/)
      assert.equal(`sha256:${sha256(text)}`, manifestResource.digest, 'resources/read must match the manifest digest')
      assert.equal(Buffer.byteLength(text, 'utf8'), manifestResource.size, 'resources/read must match the manifest size')
    })

    // 4. Events extension: list and poll a real event; no content or secret.
    let feedbackId: string | null = null
    let artifactCursor: string | null = null
    let feedbackCursor: string | null = null
    await step('events/list + events/poll', async () => {
      const listed = await customRequest(modernClient!, 'events/list')
      assert.deepEqual(listed.deliveryModes, ['poll', 'stream'], 'events/list delivery modes without webhook')
      assert.ok(typeof listed.bufferTtlMs === 'number' && listed.bufferTtlMs > 0, 'events/list exposes bufferTtlMs')
      assert.ok(typeof listed.maxEvents === 'number' && listed.maxEvents > 0, 'events/list exposes maxEvents')
      const eventTypes = listed.events as Array<Record<string, any>>
      const typeNames = eventTypes.map((type) => type.name as string).sort()
      assert.deepEqual(typeNames, [
        'approval.decided',
        'approval.expired',
        'approval.requested',
        'artifact.created',
        'artifact.deleted',
        'budget.exceeded',
        'budget.warning',
        'feedback.created',
        'file.changed',
        'memory.changed',
        'observability.effectiveness.decline',
        'observability.osiris.task.stalled',
        'observability.regression.opened',
        'observability.sla.breached',
        'observability.sla.digest',
        'observability.sla.escalated',
        'skill.promoted',
        'skills.sync.diff',
        'slo.critical',
        'slo.warning',
        'task.finished',
        'tool.alert',
        'tool.alert.resolved',
      ])
      for (const type of eventTypes) {
        assert.deepEqual(type.delivery, ['poll', 'stream'], `${type.name} delivery modes without webhook`)
        assert.equal(type.inputSchema.type, 'object')
        assert.equal(type.payloadSchema.type, 'object')
      }
      const pages: Array<Record<string, any>> = [
        await customRequest(modernClient!, 'events/list', { limit: 2 }),
      ]
      assert.equal(pages[0]!.events.length, 2)
      assert.equal(typeof pages[0]!.nextCursor, 'string')
      while (typeof pages[pages.length - 1]!.nextCursor === 'string') {
        pages.push(
          await customRequest(modernClient!, 'events/list', {
            limit: 2,
            cursor: pages[pages.length - 1]!.nextCursor as string,
          }),
        )
      }
      const pagedNames = pages.flatMap((page) => (page.events as Array<Record<string, any>>).map((type) => type.name as string))
      assert.deepEqual([...pagedNames].sort(), typeNames, 'events/list cursor pages cover each type once')
      assert.equal(new Set(pagedNames).size, typeNames.length, 'events/list cursor pages cover every event type')
      await assert.rejects(
        () => customRequest(modernClient!, 'events/list', { cursor: 'not-a-cursor' }),
        'events/list must refuse an invalid cursor',
      )
      const artifactStart = await customRequest(modernClient!, 'events/poll', { name: 'artifact.created', cursor: null })
      assert.deepEqual(artifactStart.events, [], 'cursor null starts from now')
      assert.equal(typeof artifactStart.cursor, 'string')
      artifactCursor = artifactStart.cursor as string
      const feedbackStart = await customRequest(modernClient!, 'events/poll', { name: 'feedback.created', cursor: null })
      assert.deepEqual(feedbackStart.events, [], 'cursor null starts from now')
      assert.equal(typeof feedbackStart.cursor, 'string')
      feedbackCursor = feedbackStart.cursor as string
    })

    // 5. Large R86 result through the client: resource_link, full artifact via
    // resources/read, exact size and sha256, complete:false.
    let artifactId: string | null = null
    await step('large result + artifact resources/read', async () => {
      const result = await modernClient!.callTool({ name: 'fs_read', arguments: { path: 'big.txt' } })
      assert.notEqual(result.isError, true, `fs_read failed: ${JSON.stringify(result.content).slice(0, 300)}`)
      const blocks = (result.content ?? []) as Array<Record<string, any>>
      const link = blocks.find((block) => block.type === 'resource_link')
      assert.ok(link, `a large result must carry a resource_link; got ${JSON.stringify(blocks.map((block) => block.type))}`)
      assert.match(String(link!.uri), /^agentenv:\/\/artifacts\/[^/]+\/content$/, 'resource_link artifact URI')
      artifactId = String(link!.uri).split('/')[3] ?? null
      const textBlock = blocks.find((block) => block.type === 'text')
      assert.ok(textBlock?.text, 'the large result must carry its envelope text')
      const envelope = JSON.parse(textBlock!.text as string) as Record<string, any>
      assert.equal(envelope.complete, false, 'a large result must report complete:false')
      assert.equal(envelope.spilledToArtifact, true)
      assert.equal(envelope.artifactId, artifactId)
      assert.equal(envelope.resourceUriComplete, link!.uri)
      assert.equal(envelope.totalBytes, link!.size)
      assert.match(String(link!.description ?? ''), new RegExp(`sha256:${envelope.sha256}`))
      assert.equal(JSON.stringify(result.content).includes(RAW_SECRET), false, 'a secret must not leak in the envelope')
      const read = await modernClient!.readResource({ uri: String(link!.uri) })
      assert.equal(read.contents.length, 1)
      const contents = read.contents[0] as { text?: string; mimeType?: string }
      const artifactText = contents.text ?? ''
      assert.equal(contents.mimeType, 'text/plain')
      assert.ok(artifactText.includes(NEEDLE), 'the full artifact must contain the middle line')
      assert.ok(artifactText.includes('BIG_START') && artifactText.includes('BIG_END'), 'the full artifact must include both ends')
      assert.equal(artifactText.includes(RAW_SECRET), false, 'the full artifact must be secret-redacted')
      const artifactMarkerIndex = artifactText.lastIndexOf('\n[UNTRUSTED_CONTENT')
      assert.ok(artifactMarkerIndex > 0, 'the full artifact must carry the untrusted-content marker')
      const artifactMarker = artifactText.slice(artifactMarkerIndex + 1)
      assert.match(artifactMarker, /^\[UNTRUSTED_CONTENT source=artifact:resource hash=/)
      assert.ok(artifactMarker.includes(`hash=${envelope.sha256}`), 'artifact marker hash must match the envelope')
      assert.ok(Buffer.byteLength(artifactText.slice(0, artifactMarkerIndex), 'utf8') <= link!.size, 'sanitised artifact body fits the link size')
      assert.equal(artifactText.split('[UNTRUSTED_CONTENT').length - 1, 1, 'artifact marker must appear once')
    })

    // 6. Small result stays inline and has no resource_link.
    await step('small result inline', async () => {
      const result = await modernClient!.callTool({ name: 'fs_read', arguments: { path: 'small.txt' } })
      assert.notEqual(result.isError, true)
      const blocks = (result.content ?? []) as Array<Record<string, any>>
      assert.equal(blocks.length, 1, 'a small result has one text block')
      assert.equal(blocks[0]!.type, 'text')
      assert.equal(blocks.some((block) => block.type === 'resource_link'), false, 'a small result has no resource_link')
      const text = String(blocks[0]!.text ?? '')
      assert.equal(text.includes('spilledToArtifact'), false)
      assert.equal(text.includes('resource_link'), false)
      const structured = result.structuredContent as Record<string, any> | undefined
      assert.equal(structured?.content, 'small host smoke result')
      assert.equal(structured?.truncated, false)
    })

    // 7. Artifact and feedback events through events/poll; metadata only.
    await step('events/poll delivered events', async () => {
      assert.ok(artifactId, 'large result must have created an artifact id')
      const artifactPoll = await customRequest(modernClient!, 'events/poll', {
        name: 'artifact.created',
        cursor: artifactCursor,
      })
      const artifactEvent = (artifactPoll.events as Array<Record<string, any>>).find(
        (event) => event.data?.artifactId === artifactId,
      )
      assert.ok(artifactEvent, 'the large result must create an artifact.created event')
      assert.equal(artifactEvent.name, 'artifact.created')
      assert.equal(artifactEvent.data.tool, 'fs_read')
      const artifactEventJson = JSON.stringify(artifactPoll)
      assert.equal(artifactEventJson.includes(NEEDLE), false, 'artifact content must never enter an event')
      assert.equal(artifactEventJson.includes(RAW_SECRET), false, 'a secret must never enter an event')

      const submitted = await modernClient!.callTool({
        name: 'submit_feedback',
        arguments: {
          type: 'bug',
          message: `${PRIVATE_NOTE} ${RAW_SECRET}`,
          tool: 'fs_read',
        },
      })
      assert.notEqual(submitted.isError, true, `submit_feedback failed: ${JSON.stringify(submitted.content).slice(0, 300)}`)
      const ack = JSON.parse(String((submitted.content as Array<{ text?: string }>)[0]?.text ?? '{}')) as Record<string, any>
      feedbackId = typeof ack.id === 'string' ? ack.id : null
      assert.ok(feedbackId, 'submit_feedback must return an id')
      assert.equal(JSON.stringify(submitted.content).includes(RAW_SECRET), false, 'feedback answer must not echo a secret')
      const feedbackPoll = await customRequest(modernClient!, 'events/poll', {
        name: 'feedback.created',
        cursor: feedbackCursor,
      })
      const feedbackEvent = (feedbackPoll.events as Array<Record<string, any>>).find(
        (event) => event.data?.feedbackId === feedbackId,
      )
      assert.ok(feedbackEvent, 'accepted feedback must create a feedback.created event')
      assert.equal(feedbackEvent.name, 'feedback.created')
      assert.equal(feedbackEvent.data.feedbackType, 'bug')
      assert.equal(feedbackEvent.data.tool, 'fs_read')
      const feedbackEventJson = JSON.stringify(feedbackPoll)
      assert.equal(feedbackEventJson.includes(PRIVATE_NOTE), false, 'the feedback message must never enter an event')
      assert.equal(feedbackEventJson.includes(RAW_SECRET), false, 'a secret must never enter an event')
      assert.equal(feedbackEventJson.includes('message'), false, 'event data must not have a message field')
      assert.equal(feedbackPoll.hasMore, false)
      assert.equal(feedbackPoll.truncated, false)
      assert.equal(typeof feedbackPoll.nextPollMs, 'number')
      // R92 type filter on events/poll: bug events match, performance does not.
      const bugOnly = await customRequest(modernClient!, 'events/poll', {
        name: 'feedback.created',
        cursor: feedbackCursor,
        arguments: { type: 'bug' },
      })
      assert.ok(
        (bugOnly.events as Array<Record<string, any>>).some((event) => event.data?.feedbackId === feedbackId),
        'events/poll arguments.type=bug must include the bug event',
      )
      const performanceOnly = await customRequest(modernClient!, 'events/poll', {
        name: 'feedback.created',
        cursor: feedbackCursor,
        arguments: { type: 'performance' },
      })
      assert.equal(
        (performanceOnly.events as Array<Record<string, any>>).some((event) => event.data?.feedbackId === feedbackId),
        false,
        'events/poll arguments.type must exclude another feedback type',
      )
    })

    // 7b. Token isolation: token A creates an artifact and feedback; token B
    // cannot read the artifact, see its event in events/poll or events/list,
    // while A still reads its own artifact and sees its own events.
    await step('token isolation: artifact and events', async () => {
      const aArtCursor = (await customRequest(agentAClient!, 'events/poll', { name: 'artifact.created', cursor: null }))
        .cursor as string
      const aFeedbackCursor = (await customRequest(agentAClient!, 'events/poll', { name: 'feedback.created', cursor: null }))
        .cursor as string
      const bArtStart = await customRequest(agentBClient!, 'events/poll', { name: 'artifact.created', cursor: null })
      const bFeedbackStart = await customRequest(agentBClient!, 'events/poll', { name: 'feedback.created', cursor: null })
      assert.deepEqual(bArtStart.events, [])
      assert.deepEqual(bFeedbackStart.events, [])
      assert.equal(typeof bArtStart.cursor, 'string')
      assert.equal(typeof bFeedbackStart.cursor, 'string')

      const readA = await agentAClient!.callTool({ name: 'fs_read', arguments: { path: 'big.txt' } })
      assert.notEqual(readA.isError, true, `fs_read for token A failed: ${JSON.stringify(readA.content).slice(0, 300)}`)
      const aBlocks = (readA.content ?? []) as Array<Record<string, any>>
      const aLink = aBlocks.find((block) => block.type === 'resource_link')
      assert.ok(aLink, 'token A large result must carry a resource_link')
      assert.match(String(aLink!.uri), /^agentenv:\/\/artifacts\/[^/]+\/content$/)
      const aArtifactId = String(aLink!.uri).split('/')[3] ?? null
      assert.ok(aArtifactId, 'token A artifact must have an id')
      const aEnvelope = JSON.parse(String(aBlocks.find((block) => block.type === 'text')?.text ?? '{}')) as Record<string, any>
      assert.equal(aEnvelope.complete, false)
      assert.equal(aEnvelope.artifactId, aArtifactId)

      const denied = await agentBClient!.readResource({ uri: String(aLink!.uri) }).then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      )
      assert.equal(denied.ok, false, 'token B must be refused on token A artifact resources/read')
      const deniedText = denied.ok
        ? ''
        : `${denied.error instanceof Error ? denied.error.message : ''} ${JSON.stringify(denied.error)}`
      assert.equal(deniedText.includes(NEEDLE), false, 'refusal must not include artifact content')
      assert.equal(deniedText.includes('BIG_START'), false, 'refusal must not include artifact content')
      assert.equal(deniedText.includes(RAW_SECRET), false, 'refusal must not include a secret')

      const ownRead = await agentAClient!.readResource({ uri: String(aLink!.uri) })
      assert.equal(ownRead.contents.length, 1)
      const ownText = (ownRead.contents[0] as { text?: string }).text ?? ''
      assert.ok(ownText.includes(NEEDLE), 'token A must still read its own artifact')
      assert.equal(ownText.includes(RAW_SECRET), false, 'token A artifact stays secret-redacted')
      const ownMarkerIndex = ownText.lastIndexOf('\n[UNTRUSTED_CONTENT')
      assert.ok(ownMarkerIndex > 0, 'token A artifact carries the untrusted marker')
      const ownMarker = ownText.slice(ownMarkerIndex + 1)
      assert.ok(ownMarker.includes(`hash=${aEnvelope.sha256}`), 'token A artifact marker carries the raw hash')
      assert.ok(Buffer.byteLength(ownText.slice(0, ownMarkerIndex), 'utf8') <= aLink!.size, 'sanitised artifact body fits the link size')

      const submittedA = await agentAClient!.callTool({
        name: 'submit_feedback',
        arguments: { type: 'bug', message: `${PRIVATE_NOTE} ${RAW_SECRET}`, tool: 'fs_read' },
      })
      assert.notEqual(submittedA.isError, true, `submit_feedback for token A failed: ${JSON.stringify(submittedA.content).slice(0, 300)}`)
      const aAck = JSON.parse(String((submittedA.content as Array<{ text?: string }>)[0]?.text ?? '{}')) as Record<string, any>
      const aFeedbackId = typeof aAck.id === 'string' ? aAck.id : null
      assert.ok(aFeedbackId, 'token A feedback must return an id')

      const aArtPoll = await customRequest(agentAClient!, 'events/poll', {
        name: 'artifact.created',
        cursor: aArtCursor,
      })
      assert.ok(
        (aArtPoll.events as Array<Record<string, any>>).some((event) => event.data?.artifactId === aArtifactId),
        'token A must see its artifact.created event',
      )
      const aFeedbackPoll = await customRequest(agentAClient!, 'events/poll', {
        name: 'feedback.created',
        cursor: aFeedbackCursor,
      })
      assert.ok(
        (aFeedbackPoll.events as Array<Record<string, any>>).some((event) => event.data?.feedbackId === aFeedbackId),
        'token A must see its feedback.created event',
      )

      const bArtPoll = await customRequest(agentBClient!, 'events/poll', {
        name: 'artifact.created',
        cursor: bArtStart.cursor,
      })
      assert.deepEqual(bArtPoll.events, [], 'token B must not see token A artifact event through events/poll cursor')
      const bFeedbackPoll = await customRequest(agentBClient!, 'events/poll', {
        name: 'feedback.created',
        cursor: bFeedbackStart.cursor,
      })
      assert.deepEqual(bFeedbackPoll.events, [], 'token B must not see token A feedback event through events/poll cursor')
      const since = new Date(Date.now() - 60_000).toISOString()
      const bArtSince = await customRequest(agentBClient!, 'events/poll', { name: 'artifact.created', since })
      const bFeedbackSince = await customRequest(agentBClient!, 'events/poll', { name: 'feedback.created', since })
      assert.equal(
        JSON.stringify(bArtSince).includes(String(aArtifactId)),
        false,
        'token B must not see token A artifact event through events/poll since',
      )
      assert.equal(
        JSON.stringify(bFeedbackSince).includes(String(aFeedbackId)),
        false,
        'token B must not see token A feedback event through events/poll since',
      )
      const bListed = await customRequest(agentBClient!, 'events/list')
      assert.equal((bListed.events as unknown[]).length, 23, 'token B events/list still lists event types only')
      assert.deepEqual(bListed.deliveryModes, ['poll', 'stream'])
      const bListedJson = JSON.stringify(bListed)
      assert.equal(bListedJson.includes(String(aArtifactId)), false, 'events/list must not expose occurrence ids')
      assert.equal(bListedJson.includes(String(aFeedbackId)), false, 'events/list must not expose occurrence ids')
      assert.equal(bListedJson.includes(RAW_SECRET), false, 'events/list must not expose secrets')
    })

    // 7c. R92 events/stream: active frame, live event, heartbeat, no content
    // or secret, and token B isolation on its own stream.
    await step('events/stream live event, heartbeat and isolation', async () => {
      await withEnv({ AGENT_ENV_EVENTS_HEARTBEAT_MS: '100' }, async () => {
        const trackerA = trackStreamNotifications(agentAClient!)
        const trackerB = trackStreamNotifications(agentBClient!)
        let streamA: StreamHandle | null = null
        let streamB: StreamHandle | null = null
        try {
          streamB = await openStream(agentBClient!, trackerB, { name: 'feedback.created', cursor: null, maxAgeMs: 5_000 })
          assert.ok(streamSubscriptionId(streamB.active), 'token B stream must have a subscription id')
          streamA = await openStream(agentAClient!, trackerA, {
            name: 'feedback.created',
            cursor: null,
            maxAgeMs: 5_000,
            arguments: { type: 'bug' },
          })
          const activeA = streamA.active
          assert.equal(typeof activeA.params.cursor, 'string')
          assert.equal(activeA.params.truncated, false)
          assert.equal(activeA.params.heartbeatMs, 100, 'AGENT_ENV_EVENTS_HEARTBEAT_MS must set heartbeatMs')
          const subscriptionId = streamSubscriptionId(activeA)
          assert.ok(subscriptionId, 'active frame must carry a subscription id')

          const liveId = await submitFeedback(agentAClient!, 'bug', `${PRIVATE_NOTE} ${RAW_SECRET}`)
          const liveEvent = await trackerA.waitFor(
            (frame) => frame.method === 'notifications/events/event' && frame.params.data?.feedbackId === liveId,
          )
          assert.equal(liveEvent.params.name, 'feedback.created')
          assert.equal(liveEvent.params.data.feedbackType, 'bug')
          assert.equal(liveEvent.params.data.tool, 'fs_read')
          assert.equal(typeof liveEvent.params.cursor, 'string')
          assert.equal(typeof liveEvent.params.eventId, 'string')
          assert.equal(streamSubscriptionId(liveEvent), subscriptionId)
          const liveFramesJson = JSON.stringify(trackerA.frames)
          assert.equal(liveFramesJson.includes(PRIVATE_NOTE), false, 'stream must not carry the feedback message')
          assert.equal(liveFramesJson.includes(RAW_SECRET), false, 'stream must not carry secrets')
          assert.equal(liveFramesJson.includes('message'), false, 'stream event data must not have a message field')
          const filteredOutId = await submitFeedback(agentAClient!, 'performance', 'stream type filter check')

          const beat = await trackerA.waitFor(
            (frame) => frame.method === 'notifications/events/heartbeat' && streamSubscriptionId(frame) === subscriptionId,
            3_000,
          )
          assert.equal(typeof beat.params.cursor, 'string')
          assert.equal(streamSubscriptionId(beat), subscriptionId)

          await delay(400)
          assert.equal(
            trackerA.frames.some(
              (frame) =>
                frame.method === 'notifications/events/event' && frame.params.data?.feedbackId === filteredOutId,
            ),
            false,
            'events/stream arguments.type must filter out another feedback type',
          )
          assert.equal(
            trackerB.frames.some(
              (frame) => frame.method === 'notifications/events/event' && frame.params.data?.feedbackId === liveId,
            ),
            false,
            'token B stream must not see token A event',
          )
          assert.equal(JSON.stringify(trackerB.frames).includes(RAW_SECRET), false, 'token B stream must not carry secrets')
        } finally {
          await streamA?.close()
          await streamB?.close()
        }
      })
    })

    // 7d. R92 events/stream TTL: shortened AGENT_ENV_EVENTS_STREAM_TTL_MS ends
    // the stream with notifications/events/end and a complete result.
    await step('events/stream TTL end', async () => {
      await withEnv({ AGENT_ENV_EVENTS_HEARTBEAT_MS: '100', AGENT_ENV_EVENTS_STREAM_TTL_MS: '350' }, async () => {
        const tracker = trackStreamNotifications(agentAClient!)
        let stream: StreamHandle | null = null
        try {
          stream = await openStream(agentAClient!, tracker, { name: 'feedback.created', cursor: null })
          const active = stream.active
          assert.equal(active.params.heartbeatMs, 100)
          const subscriptionId = streamSubscriptionId(active)
          assert.ok(subscriptionId)
          const end = await tracker.waitFor((frame) => frame.method === 'notifications/events/end', 3_000)
          assert.equal(end.params.reason, 'ttl')
          assert.equal(typeof end.params.cursor, 'string')
          assert.equal(streamSubscriptionId(end), subscriptionId)
          const result = await stream.done
          assert.equal(result.reason, 'ttl')
          assert.equal(typeof result.cursor, 'string')
        } finally {
          await stream?.close()
        }
      })
    })

    // 7e. R92 resume from cursor and Last-Event-ID: backlog then live, each
    // event exactly once, with no duplicates.
    await step('events/stream resume cursor and Last-Event-ID', async () => {
      await withEnv({ AGENT_ENV_EVENTS_HEARTBEAT_MS: '100' }, async () => {
        let stream: StreamHandle | null = null
        let headerStream: StreamHandle | null = null
        let headerClient: Client | null = null
        let headerTransport: StreamableHTTPClientTransport | null = null
        try {
          const trackerA = trackStreamNotifications(agentAClient!)
          const startCursor = (await customRequest(agentAClient!, 'events/poll', { name: 'feedback.created', cursor: null }))
            .cursor as string
          const backlogId = await submitFeedback(agentAClient!, 'bug', 'resume cursor backlog')
          stream = await openStream(agentAClient!, trackerA, {
            name: 'feedback.created',
            cursor: startCursor,
            maxAgeMs: 5_000,
          })
          assert.equal(stream.active.params.cursor, startCursor)
          const backlog = await trackerA.waitFor(
            (frame) => frame.method === 'notifications/events/event' && frame.params.data?.feedbackId === backlogId,
          )
          assert.equal(typeof backlog.params.eventId, 'string')
          const liveId = await submitFeedback(agentAClient!, 'bug', 'resume cursor live')
          const live = await trackerA.waitFor(
            (frame) => frame.method === 'notifications/events/event' && frame.params.data?.feedbackId === liveId,
          )
          assert.equal(typeof live.params.cursor, 'string')
          const eventFrames = trackerA.frames.filter((frame) => frame.method === 'notifications/events/event')
          assert.equal(
            eventFrames.filter((frame) => frame.params.data?.feedbackId === backlogId).length,
            1,
            'cursor resume must deliver the backlog event once',
          )
          assert.equal(
            eventFrames.filter((frame) => frame.params.data?.feedbackId === liveId).length,
            1,
            'cursor resume must deliver the live event once',
          )
          const eventIds = eventFrames.map((frame) => frame.params.eventId as string)
          assert.equal(new Set(eventIds).size, eventIds.length, 'cursor resume must not duplicate events')
          await stream.close()
          stream = null

          const headerCursor = (await customRequest(agentAClient!, 'events/poll', { name: 'feedback.created', cursor: null }))
            .cursor as string
          const lastEventBacklogId = await submitFeedback(agentAClient!, 'bug', 'Last-Event-ID backlog')
          const headerEntry = await openModern('host-smoke-last-event-id', tokenA, { 'Last-Event-ID': headerCursor })
          headerClient = headerEntry.client
          headerTransport = headerEntry.transport
          const trackerH = trackStreamNotifications(headerClient)
          headerStream = await openStream(headerClient, trackerH, { name: 'feedback.created', maxAgeMs: 5_000 })
          assert.equal(headerStream.active.params.cursor, headerCursor, 'Last-Event-ID must set the stream cursor')
          const headerBacklog = await trackerH.waitFor(
            (frame) =>
              frame.method === 'notifications/events/event' && frame.params.data?.feedbackId === lastEventBacklogId,
          )
          assert.equal(typeof headerBacklog.params.eventId, 'string')
          const lastEventLiveId = await submitFeedback(agentAClient!, 'bug', 'Last-Event-ID live')
          const headerLive = await trackerH.waitFor(
            (frame) => frame.method === 'notifications/events/event' && frame.params.data?.feedbackId === lastEventLiveId,
          )
          assert.equal(typeof headerLive.params.cursor, 'string')
          const headerFrames = trackerH.frames.filter((frame) => frame.method === 'notifications/events/event')
          assert.equal(
            headerFrames.filter((frame) => frame.params.data?.feedbackId === lastEventBacklogId).length,
            1,
            'Last-Event-ID resume must deliver the backlog event once',
          )
          assert.equal(
            headerFrames.filter((frame) => frame.params.data?.feedbackId === lastEventLiveId).length,
            1,
            'Last-Event-ID resume must deliver the live event once',
          )
          const headerEventIds = headerFrames.map((frame) => frame.params.eventId as string)
          assert.equal(new Set(headerEventIds).size, headerEventIds.length, 'Last-Event-ID resume must not duplicate events')
        } finally {
          await stream?.close()
          await headerStream?.close()
          await headerClient?.close().catch(() => undefined)
          await headerTransport?.close().catch(() => undefined)
        }
      })
    })

    // 7f. R92 per-token stream limit: three open streams succeed, a fourth is
    // refused, and after disconnect a new stream opens again.
    await step('events/stream limit and release after disconnect', async () => {
      await withEnv({ AGENT_ENV_EVENTS_HEARTBEAT_MS: '100' }, async () => {
        const tracker = trackStreamNotifications(agentAClient!)
        const handles: StreamHandle[] = []
        let reopened: StreamHandle | null = null
        try {
          for (let index = 0; index < 3; index += 1) {
            handles.push(
              await openStream(agentAClient!, tracker, { name: 'feedback.created', cursor: null, maxAgeMs: 5_000 }),
            )
          }
          const subscriptions = new Set(handles.map((handle) => streamSubscriptionId(handle.active)))
          assert.equal(subscriptions.size, 3, 'three concurrent streams must get distinct subscription ids')
          const over = await customRequest(agentAClient!, 'events/stream', {
            name: 'feedback.created',
            cursor: null,
            maxAgeMs: 5_000,
          }).then(
            () => ({ ok: true as const }),
            (error: unknown) => ({ ok: false as const, error }),
          )
          assert.equal(over.ok, false, 'a fourth concurrent stream must be refused')
          if (!over.ok) {
            const error = over.error as Record<string, any>
            const text = `${error?.message ?? ''} ${JSON.stringify(over.error)}`
            assert.equal(error?.code, -32000, `stream limit error code: ${text}`)
            assert.match(text, /limit 3/i, `stream limit error message: ${text}`)
          }
          for (const handle of handles.splice(0)) await handle.close()
          const releaseStart = Date.now()
          while (!reopened && Date.now() - releaseStart < 3_000) {
            const attemptTracker = trackStreamNotifications(agentAClient!)
            try {
              reopened = await openStream(agentAClient!, attemptTracker, {
                name: 'feedback.created',
                cursor: null,
                maxAgeMs: 5_000,
              })
            } catch {
              await delay(50)
            }
          }
          const released = reopened as StreamHandle | null
          assert.ok(released, 'a stream slot must be released after disconnect')
          await released.close()
          reopened = null
        } finally {
          for (const handle of handles) await handle.close()
          const leftover = reopened as StreamHandle | null
          if (leftover) await leftover.close()
        }
      })
    })

    // 7g. Remaining real event sources through events/poll: file.changed,
    // artifact.deleted, task.finished and skill.promoted. Each event must be
    // light and must not carry file content, task result, message or secret.
    await step('events/poll file.changed source', async () => {
      const watchName = 'smoke-watch.txt'
      const watchArgs = { path: watchName, scope: 'workspace' }
      const watchPath = join(workspace, watchName)
      try {
        await writeFile(watchPath, 'host smoke watch baseline\n', 'utf8')
        const start = await customRequest(agentAClient!, 'events/poll', {
          name: 'file.changed',
          arguments: watchArgs,
          cursor: null,
        })
        assert.deepEqual(start.events, [], 'file.changed baseline must start empty')
        assert.equal(typeof start.cursor, 'string')
        await writeFile(watchPath, `${PRIVATE_FILE} ${RAW_SECRET}\n`, 'utf8')
        const poll = await customRequest(agentAClient!, 'events/poll', {
          name: 'file.changed',
          arguments: watchArgs,
          cursor: start.cursor as string,
        })
        const event = (poll.events as Array<Record<string, any>>).find(
          (entry) => entry.data?.path === watchName,
        )
        assert.ok(event, `a changed workspace file must create a file.changed event: ${JSON.stringify(poll)}`)
        assert.equal(event.name, 'file.changed')
        assert.equal(event.data.scope, 'workspace')
        assert.equal(event.data.change, 'modified')
        assert.equal(typeof event.data.sizeBytes, 'number')
        assert.match(String(event.data.sha256Prefix ?? ''), /^[0-9a-f]{16}$/)
        assert.equal(typeof event.eventId, 'string')
        assert.equal(typeof event.description, 'string')
        assert.equal(typeof event.cursor, 'string')
        assert.ok(Number.isFinite(Date.parse(event.timestamp)))
        const pollJson = JSON.stringify(poll)
        assert.equal(pollJson.includes(PRIVATE_FILE), false, 'file.changed must not carry file content')
        assert.equal(pollJson.includes(RAW_SECRET), false, 'file.changed must not carry secrets')
        assert.equal('content' in event.data, false)
        assert.equal('text' in event.data, false)
      } finally {
        await rm(watchPath, { force: true }).catch(() => undefined)
      }
    })

    await step('events/poll artifact.deleted source', async () => {
      assert.ok(artifactId, 'the large result must have created an artifact to delete')
      const start = await customRequest(modernClient!, 'events/poll', { name: 'artifact.deleted', cursor: null })
      assert.deepEqual(start.events, [], 'artifact.deleted starts empty')
      const removed = await modernClient!.callTool({ name: 'artifact_delete', arguments: { artifactId } })
      assert.notEqual(removed.isError, true, `artifact_delete failed: ${JSON.stringify(removed.content).slice(0, 300)}`)
      const { event, poll } = await waitForPollEvent(
        modernClient!,
        'artifact.deleted',
        start.cursor as string,
        (entry) => entry.data?.artifactId === artifactId,
      )
      assert.equal(event.name, 'artifact.deleted')
      assert.equal(typeof event.eventId, 'string')
      assert.equal(typeof event.description, 'string')
      assert.equal(typeof event.cursor, 'string')
      assert.equal(typeof poll.cursor, 'string')
      const eventJson = JSON.stringify(poll)
      assert.equal(eventJson.includes(NEEDLE), false, 'artifact.deleted must not carry artifact content')
      assert.equal(eventJson.includes('BIG_START'), false, 'artifact.deleted must not carry artifact content')
      assert.equal(eventJson.includes(RAW_SECRET), false, 'artifact.deleted must not carry secrets')
    })

    await step('events/poll task.finished source', async () => {
      assert.ok(appStores, 'the app must expose its stores for the real source hooks')
      const start = await customRequest(modernClient!, 'events/poll', { name: 'task.finished', cursor: null })
      assert.deepEqual(start.events, [], 'task.finished starts empty')
      let taskId: string | null = null
      try {
        const task = await appStores!.taskJobs.create({
          tool: 'sandbox_exec',
          args: { command: 'echo host-smoke-task' },
          ttlMs: 60_000,
          pollIntervalMs: 20,
          profile: 'full',
          tokenId: null,
        })
        taskId = String(task.taskId)
        await appStores!.taskJobs.run(
          taskId,
          async () => ({ content: [{ type: 'text', text: `${PRIVATE_NOTE} ${RAW_SECRET}` }] }),
          0,
        )
        let finished = false
        for (let attempt = 0; attempt < 100; attempt += 1) {
          const view = await appStores!.taskJobs.get(taskId)
          if (view && (view.status === 'completed' || view.status === 'failed' || view.status === 'cancelled')) {
            finished = true
            break
          }
          await delay(20)
        }
        assert.equal(finished, true, 'the durable task must finish')
        const { event, poll } = await waitForPollEvent(
          modernClient!,
          'task.finished',
          start.cursor as string,
          (entry) => entry.data?.taskId === taskId,
        )
        assert.equal(event.name, 'task.finished')
        assert.equal(event.data.tool, 'sandbox_exec')
        assert.equal(event.data.status, 'completed')
        assert.equal(typeof event.description, 'string')
        assert.equal(typeof event.eventId, 'string')
        const pollJson = JSON.stringify(poll)
        assert.equal(pollJson.includes(PRIVATE_NOTE), false, 'task.finished must not carry the task result')
        assert.equal(pollJson.includes(RAW_SECRET), false, 'task.finished must not carry secrets')
        assert.equal('result' in event.data, false)
        assert.equal('content' in event.data, false)
      } finally {
        if (taskId) await appStores!.taskJobs.cancel?.(taskId).catch(() => undefined)
      }
    })

    await step('events/poll skill.promoted source', async () => {
      assert.ok(appStores, 'the app must expose its stores for the real source hooks')
      const start = await customRequest(modernClient!, 'events/poll', { name: 'skill.promoted', cursor: null })
      assert.deepEqual(start.events, [], 'skill.promoted starts empty')
      await appStores!.skillGate.registerCandidate('Host smoke skill', 'host-smoke-skill', {
        baselineAverageTokens: 100,
      })
      for (let index = 0; index < 5; index += 1) {
        const outcome: Record<string, any> | null = await appStores!.skillGate.observeTraceEvent({
          id: `evt-host-smoke-skill-${index}`,
          ts: new Date().toISOString(),
          status: 'ok',
          resultTokens: 50,
          durationMs: 100,
          meta: {
            skillSlug: 'host-smoke-skill',
            skillName: 'Host smoke skill',
            skillRunId: `host-smoke-skill-run-${index}`,
            calls: 1,
          },
        })
        assert.ok(outcome, 'observeTraceEvent must return an outcome')
        if (index < 4) assert.equal(outcome.transition, null)
        else assert.equal(outcome.transition, 'promoted')
      }
      const { event, poll } = await waitForPollEvent(
        modernClient!,
        'skill.promoted',
        start.cursor as string,
        (entry) => entry.data?.slug === 'host-smoke-skill',
      )
      assert.equal(event.name, 'skill.promoted')
      assert.deepEqual(event.data, { slug: 'host-smoke-skill' })
      assert.match(String(event.description), /host-smoke-skill/)
      assert.equal(typeof event.eventId, 'string')
      assert.equal(typeof event.cursor, 'string')
      const pollJson = JSON.stringify(poll)
      assert.equal(pollJson.includes(PRIVATE_NOTE), false, 'skill.promoted must stay light')
      assert.equal(pollJson.includes(RAW_SECRET), false, 'skill.promoted must not carry secrets')
    })

    // 7h. R94/R97 webhooks through the real client: opt-in env, local HTTP
    // receiver, one-time secret, Standard Webhooks signature, delivery log,
    // replay, list_changed isolation, unsubscribe and default-off again.
    await step('webhooks enabled: subscribe, delivery, replay, list_changed, unsubscribe', async () => {
      await withEnv(
        {
          AGENT_ENV_EVENTS_WEBHOOK_ENABLED: '1',
          AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP: '1',
          AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE: '1',
          AGENT_ENV_EVENTS_WEBHOOK_POLL_MS: '20',
          AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS: '20',
          AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS: '500',
        },
        async () => {
          const trackerA = trackStreamNotifications(agentAClient!)
          const trackerB = trackStreamNotifications(agentBClient!)
          const received: Array<{ path: string; headers: Record<string, string>; body: string }> = []
          let streamA: StreamHandle | null = null
          let streamB: StreamHandle | null = null
          let receiver: Server | null = null
          let subscriptionId: string | null = null
          try {
            receiver = createServer((req, res) => {
              let body = ''
              req.on('data', (chunk) => {
                body += String(chunk)
              })
              req.on('end', () => {
                const headers: Record<string, string> = {}
                for (const [key, value] of Object.entries(req.headers)) {
                  headers[key.toLowerCase()] = Array.isArray(value) ? value.join(',') : String(value ?? '')
                }
                received.push({ path: req.url ?? '/', headers, body })
                res.writeHead(200, { 'Content-Type': 'application/json' })
                res.end('{"ok":true}')
              })
            })
            await new Promise<void>((resolveListen, rejectListen) => {
              receiver!.once('error', rejectListen)
              receiver!.listen(0, '127.0.0.1', () => resolveListen())
            })
            const receiverAddress = receiver.address()
            if (!receiverAddress || typeof receiverAddress !== 'object') {
              throw new Error('webhook receiver did not bind a loopback port')
            }
            const receiverBase = `http://127.0.0.1:${receiverAddress.port}`
            const webhookPath = '/host-smoke-hook'
            const webhookUrl = `${receiverBase}${webhookPath}`
            const waitForReceived = async (
              predicate: (entry: { path: string; headers: Record<string, string>; body: string }) => boolean,
              timeoutMs = 4_000,
            ): Promise<{ path: string; headers: Record<string, string>; body: string }> => {
              const started = Date.now()
              for (;;) {
                const found = received.find(predicate)
                if (found) return found
                if (Date.now() - started > timeoutMs) {
                  throw new Error(`timed out waiting for a webhook: ${JSON.stringify(received.map((entry) => entry.body))}`)
                }
                await delay(20)
              }
            }
            const verifySignature = (secret: string, headers: Record<string, string>, body: string): boolean => {
              const webhookId = headers['webhook-id'] ?? ''
              const timestamp = headers['webhook-timestamp'] ?? ''
              const actualText = headers['webhook-signature'] ?? ''
              const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
              const expected = `v1,${createHmac('sha256', key).update(`${webhookId}.${timestamp}.${body}`).digest('base64')}`
              const actual = Buffer.from(actualText, 'utf8')
              const wanted = Buffer.from(expected, 'utf8')
              return actual.length === wanted.length && timingSafeEqual(actual, wanted)
            }

            streamB = await openStream(agentBClient!, trackerB, {
              name: 'feedback.created',
              cursor: null,
              maxAgeMs: 10_000,
            })
            assert.ok(streamSubscriptionId(streamB.active), 'token B stream must be active')
            streamA = await openStream(agentAClient!, trackerA, {
              name: 'feedback.created',
              cursor: null,
              maxAgeMs: 10_000,
            })
            assert.ok(streamSubscriptionId(streamA.active), 'token A stream must be active')

            const enabledList = await customRequest(agentAClient!, 'events/list')
            assert.deepEqual(enabledList.deliveryModes, ['poll', 'stream', 'webhook'])
            for (const type of enabledList.events as Array<Record<string, any>>) {
              assert.deepEqual(type.delivery, ['poll', 'stream', 'webhook'], 'webhook is advertised while enabled')
            }
            const enabledDiscover = await customRequest(agentAClient!, 'server/discover', {})
            const enabledCapabilities = enabledDiscover.capabilities as Record<string, any>
            const enabledEventsCap = enabledCapabilities.extensions?.['io.modelcontextprotocol/events'] as Record<string, any>
            assert.deepEqual(enabledEventsCap.delivery, ['poll', 'stream', 'webhook'])
            for (const method of [
              'events/subscribe',
              'events/unsubscribe',
              'events/subscriptions',
              'events/deliveries',
              'events/replay',
            ]) {
              assert.ok(enabledEventsCap.methods?.includes(method), `enabled capability must include ${method}`)
            }
            const enabledCard = (await (
              await fetch(`${base}${SERVER_CARD_PATH}`, { headers: { Accept: SERVER_CARD_MEDIA_TYPE } })
            ).json()) as Record<string, any>
            assert.deepEqual(
              enabledCard.remotes?.[0]?.extensionsInfo,
              enabledCapabilities.extensions,
              'enabled server card must match server/discover',
            )

            const subscribed = await customRequest(agentAClient!, 'events/subscribe', {
              name: 'feedback.created',
              url: webhookUrl,
              arguments: { type: 'bug' },
              ttlMs: 30_000,
            })
            subscriptionId = String(subscribed.subscription?.id ?? '')
            assert.ok(subscriptionId, 'events/subscribe must return a subscription id')
            const secret = String(subscribed.secret ?? '')
            assert.match(secret, /^whsec_/, 'events/subscribe must return a whsec_ secret once')
            assert.equal(subscribed.subscription.secret, undefined)
            assert.equal(subscribed.subscription.secretDigest, undefined)
            const listedSubs = await customRequest(agentAClient!, 'events/subscriptions')
            assert.ok(
              (listedSubs.subscriptions as Array<Record<string, any>>).some((sub) => sub.id === subscriptionId),
              'the owner must see its subscription',
            )
            const listedSubsJson = JSON.stringify(listedSubs)
            assert.equal(listedSubsJson.includes(secret), false, 'events/subscriptions must not return the secret again')
            assert.equal(listedSubsJson.includes(secret.replace(/^whsec_/, '')), false, 'events/subscriptions must not return the key')
            const otherSubs = await customRequest(agentBClient!, 'events/subscriptions')
            assert.deepEqual(otherSubs.subscriptions, [], 'token B must not see token A subscriptions')

            const createdNotice = await trackerA.waitFor(
              (frame) =>
                frame.method === 'notifications/events/list_changed' &&
                frame.params.subscriptionId === subscriptionId &&
                frame.params.reason === 'created',
              3_000,
            )
            assert.equal(createdNotice.params.name, 'feedback.created')
            assert.equal(typeof createdNotice.params.cursor, 'string')
            assert.ok(streamSubscriptionId(createdNotice), 'list_changed must carry the stream subscription id')
            const createdNoticesJson = JSON.stringify(
              trackerA.frames.filter((frame) => frame.method === 'notifications/events/list_changed'),
            )
            assert.equal(createdNoticesJson.includes(webhookUrl), false, 'list_changed must not carry the URL')
            assert.equal(createdNoticesJson.includes(secret), false, 'list_changed must not carry the secret')

            const webhookFeedbackId = await submitFeedback(agentAClient!, 'bug', `${PRIVATE_NOTE} ${RAW_SECRET}`)
            const delivered = await waitForReceived(
              (entry) => entry.path === webhookPath && entry.body.includes(webhookFeedbackId),
            )
            const originalWebhookId = delivered.headers['webhook-id'] ?? ''
            assert.ok(originalWebhookId.startsWith(`msg_${subscriptionId}_`), 'webhook-id must name the subscription')
            assert.match(delivered.headers['webhook-timestamp'] ?? '', /^\d+$/, 'webhook-timestamp must be Unix seconds')
            assert.match(delivered.headers['webhook-signature'] ?? '', /^v1,/, 'webhook-signature must be v1')
            assert.equal(
              verifySignature(secret, delivered.headers, delivered.body),
              true,
              'the receiver must verify the Standard Webhooks signature',
            )
            const deliveredBody = JSON.parse(delivered.body) as Record<string, any>
            assert.equal(deliveredBody.type, 'feedback.created')
            assert.equal(deliveredBody.data?.feedbackId, webhookFeedbackId)
            assert.equal(deliveredBody.data?.feedbackType, 'bug')
            assert.equal(deliveredBody.subscriptionId, subscriptionId)
            assert.equal(typeof deliveredBody.id, 'string')
            assert.equal(delivered.body.includes(PRIVATE_NOTE), false, 'webhook must not carry the feedback message')
            assert.equal(delivered.body.includes(RAW_SECRET), false, 'webhook must not carry secrets')
            assert.equal(delivered.body.includes('message'), false)

            const deliveries = await customRequest(agentAClient!, 'events/deliveries', { subscriptionId })
            const logEntry = (deliveries.deliveries as Array<Record<string, any>>).find(
              (entry) => entry.webhookId === originalWebhookId,
            )
            assert.ok(logEntry, 'events/deliveries must log the delivered attempt')
            assert.equal(logEntry.outcome, 'delivered')
            assert.equal(logEntry.httpStatus, 200)
            assert.equal(logEntry.attempt, 1)
            assert.equal(logEntry.replay, false)
            assert.equal(typeof logEntry.durationMs, 'number')
            const deliveriesJson = JSON.stringify(deliveries)
            for (const forbidden of [PRIVATE_NOTE, RAW_SECRET, secret, webhookUrl, '"headers"', '"body"', '"data"']) {
              assert.equal(
                deliveriesJson.includes(forbidden),
                false,
                `events/deliveries must not contain ${forbidden}`,
              )
            }

            const replay = await customRequest(agentAClient!, 'events/replay', {
              subscriptionId,
              webhookId: originalWebhookId,
            })
            assert.equal(replay.replayed, 1)
            assert.equal(replay.delivered, 1)
            const replayRecord = (replay.deliveries as Array<Record<string, any>>)[0]
            assert.ok(replayRecord, 'events/replay must return the replay delivery record')
            assert.ok(String(replayRecord.webhookId).startsWith('msg_replay_'), 'replay must get a new msg_replay_ webhook-id')
            assert.notEqual(replayRecord.webhookId, originalWebhookId)
            assert.equal(replayRecord.replay, true)
            const replayDelivery = await waitForReceived(
              (entry) => entry.path === webhookPath && entry.headers['webhook-id'] === replayRecord.webhookId,
            )
            assert.equal(
              verifySignature(secret, replayDelivery.headers, replayDelivery.body),
              true,
              'the replayed delivery must carry a valid standard signature with the new webhook-id',
            )
            const replayBody = JSON.parse(replayDelivery.body) as Record<string, any>
            assert.equal(replayBody.data?.feedbackId, webhookFeedbackId, 'replay must send the same light event body')
            assert.equal(replayDelivery.body.includes(PRIVATE_NOTE), false)
            assert.equal(replayDelivery.body.includes(RAW_SECRET), false)
            const afterReplayLog = await customRequest(agentAClient!, 'events/deliveries', { subscriptionId })
            const replayLogEntry = (afterReplayLog.deliveries as Array<Record<string, any>>).find(
              (entry) => entry.webhookId === replayRecord.webhookId,
            )
            assert.ok(replayLogEntry, 'the replay attempt must be in the delivery log')
            assert.equal(replayLogEntry.replay, true)
            assert.equal(replayLogEntry.outcome, 'delivered')

            const unsubscribed = await customRequest(agentAClient!, 'events/unsubscribe', { id: subscriptionId })
            assert.equal(unsubscribed.removed, true)
            const deletedNotice = await trackerA.waitFor(
              (frame) =>
                frame.method === 'notifications/events/list_changed' &&
                frame.params.subscriptionId === subscriptionId &&
                frame.params.reason === 'deleted',
              3_000,
            )
            assert.equal(deletedNotice.params.name, 'feedback.created')
            assert.equal(typeof deletedNotice.params.cursor, 'string')
            subscriptionId = null
            await delay(100)
            const bListChanged = trackerB.frames.filter(
              (frame) => frame.method === 'notifications/events/list_changed',
            )
            assert.equal(
              bListChanged.some((frame) => frame.params.subscriptionId === createdNotice.params.subscriptionId),
              false,
              'token B stream must not get token A list_changed notices',
            )

            const countBefore = received.filter((entry) => entry.path === webhookPath).length
            const afterUnsubscribeId = await submitFeedback(agentAClient!, 'bug', `${PRIVATE_NOTE} after unsubscribe`)
            await delay(300)
            assert.equal(
              received.filter((entry) => entry.path === webhookPath).length,
              countBefore,
              'events/unsubscribe must stop deliveries',
            )
            assert.equal(
              received.some((entry) => entry.body.includes(afterUnsubscribeId)),
              false,
              'feedback after unsubscribe must not reach the webhook receiver',
            )
          } finally {
            await streamA?.close()
            await streamB?.close()
            if (subscriptionId) {
              await customRequest(agentAClient!, 'events/unsubscribe', { id: subscriptionId }).catch(() => undefined)
            }
            if (receiver) {
              receiver.closeAllConnections?.()
              if (receiver.listening) {
                await new Promise<void>((done) => receiver!.close(() => done()))
              }
            }
          }
        },
      )
    })

    // 7i. Webhooks off again: events/subscribe answers -32000 and the
    // capability, server card and events/list no longer advertise webhooks.
    await step('webhooks disabled: subscribe error and capability without webhook', async () => {
      await withEnv(
        {
          AGENT_ENV_EVENTS_WEBHOOK_ENABLED: '',
          AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP: '',
          AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE: '',
        },
        async () => {
          const refused = await customRequest(agentAClient!, 'events/subscribe', {
            name: 'feedback.created',
            url: 'http://127.0.0.1:1/hook',
          }).then(
            () => ({ ok: true as const }),
            (error: unknown) => ({ ok: false as const, error }),
          )
          assert.equal(refused.ok, false, 'events/subscribe must be refused without AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1')
          if (!refused.ok) {
            const error = refused.error as Record<string, any>
            const text = `${error?.message ?? ''} ${JSON.stringify(refused.error)}`
            assert.equal(error?.code, -32000, `disabled webhook error code: ${text}`)
            assert.match(text, /AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1/, `disabled webhook error message: ${text}`)
          }
          const discovered = await customRequest(agentAClient!, 'server/discover', {})
          const capabilities = discovered.capabilities as Record<string, any>
          const eventsCapability = capabilities.extensions?.['io.modelcontextprotocol/events'] as Record<string, any>
          assert.ok(eventsCapability, 'events capability must exist while webhooks are disabled')
          assert.deepEqual(eventsCapability.delivery, ['poll', 'stream'])
          for (const method of [
            'events/subscribe',
            'events/unsubscribe',
            'events/subscriptions',
            'events/deliveries',
            'events/replay',
          ]) {
            assert.equal(
              eventsCapability.methods?.includes(method),
              false,
              `disabled capability must not include ${method}`,
            )
          }
          for (const method of ['events/list', 'events/poll', 'events/stream']) {
            assert.ok(eventsCapability.methods?.includes(method), `disabled capability keeps ${method}`)
          }
          const card = (await (
            await fetch(`${base}${SERVER_CARD_PATH}`, { headers: { Accept: SERVER_CARD_MEDIA_TYPE } })
          ).json()) as Record<string, any>
          const cardEvents = card.remotes?.[0]?.extensionsInfo?.['io.modelcontextprotocol/events'] as Record<string, any>
          assert.deepEqual(cardEvents?.delivery, ['poll', 'stream'])
          assert.equal(cardEvents?.methods?.includes('events/subscribe'), false)
          assert.equal(cardEvents?.methods?.includes('events/deliveries'), false)
          assert.equal(cardEvents?.methods?.includes('events/replay'), false)
          const list = await customRequest(agentAClient!, 'events/list')
          assert.deepEqual(list.deliveryModes, ['poll', 'stream'])
          for (const type of list.events as Array<Record<string, any>>) {
            assert.deepEqual(type.delivery, ['poll', 'stream'], 'webhook is not advertised after disabling')
          }
        },
      )
    })

    // 8. Public discovery documents: status, media type, ETag/304 and 406.
    await step('discovery documents', async () => {
      const card = await fetch(`${base}${SERVER_CARD_PATH}`, { headers: { Accept: SERVER_CARD_MEDIA_TYPE } })
      assert.equal(card.status, 200)
      assert.match(card.headers.get('content-type') ?? '', /^application\/mcp-server-card\+json; charset=utf-8$/)
      const cardEtag = card.headers.get('etag')
      assert.ok(cardEtag, 'server card must carry an ETag')
      const cardBody = (await card.json()) as Record<string, any>
      assert.equal(cardBody.name, SERVER_NAME)
      const cardExtensions = cardBody.remotes?.[0]?.extensionsInfo as Record<string, unknown>
      assert.ok(cardExtensions?.['io.modelcontextprotocol/skills'], 'server card extensionsInfo must include skills')
      assert.ok(cardExtensions?.['io.modelcontextprotocol/events'], 'server card extensionsInfo must include events')
      assert.deepEqual(cardExtensions, discover.capabilities.extensions, 'card extensionsInfo must equal server/discover')
      assert.ok(discover.capabilities.resources, 'server/discover must declare resources')
      const card304 = await fetch(`${base}${SERVER_CARD_PATH}`, {
        headers: { Accept: SERVER_CARD_MEDIA_TYPE, 'If-None-Match': cardEtag! },
      })
      assert.equal(card304.status, 304)
      assert.equal(await card304.text(), '')
      const card406 = await fetch(`${base}${SERVER_CARD_PATH}`, { headers: { Accept: 'text/html' } })
      assert.equal(card406.status, 406)

      const catalog = await fetch(`${base}${AI_CATALOG_PATH}`, { headers: { Accept: AI_CATALOG_MEDIA_TYPE } })
      assert.equal(catalog.status, 200)
      assert.match(catalog.headers.get('content-type') ?? '', /^application\/ai-catalog\+json; charset=utf-8$/)
      const catalogEtag = catalog.headers.get('etag')
      assert.ok(catalogEtag, 'AI Catalog must carry an ETag')
      const catalogBody = (await catalog.json()) as Record<string, any>
      assert.ok(Array.isArray(catalogBody.entries), 'AI Catalog must have entries')
      const catalog304 = await fetch(`${base}${AI_CATALOG_PATH}`, {
        headers: { Accept: AI_CATALOG_MEDIA_TYPE, 'If-None-Match': catalogEtag! },
      })
      assert.equal(catalog304.status, 304)
      const catalog406 = await fetch(`${base}${AI_CATALOG_PATH}`, { headers: { Accept: 'text/html' } })
      assert.equal(catalog406.status, 406)

      const feedback = await fetch(`${base}${AGENT_FEEDBACK_PATH}`, {
        headers: { Accept: AGENT_FEEDBACK_MEDIA_TYPE },
      })
      assert.equal(feedback.status, 200)
      assert.match(feedback.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/, 'agent-feedback media type')
      const feedbackEtag = feedback.headers.get('etag')
      assert.ok(feedbackEtag, 'agent-feedback must carry an ETag')
      const feedbackBody = (await feedback.json()) as Record<string, any>
      assert.equal(feedbackBody.spec_version, '0.1')
      assert.equal(feedbackBody.tool, 'submit_feedback')
      assert.ok(String(feedbackBody.endpoint).endsWith('/mcp'))
      const feedback304 = await fetch(`${base}${AGENT_FEEDBACK_PATH}`, {
        headers: { Accept: AGENT_FEEDBACK_MEDIA_TYPE, 'If-None-Match': feedbackEtag! },
      })
      assert.equal(feedback304.status, 304, 'matching If-None-Match on agent-feedback must return 304')
      assert.equal(await feedback304.text(), '')
      assert.equal(feedback304.headers.get('etag'), feedbackEtag)
      const feedback406 = await fetch(`${base}${AGENT_FEEDBACK_PATH}`, { headers: { Accept: 'text/html' } })
      assert.equal(feedback406.status, 406, 'incompatible Accept on agent-feedback must return 406')
      const feedback406Body = (await feedback406.json()) as Record<string, any>
      assert.equal(feedback406Body.error, 'not_acceptable')
    })

    // 9. No token: 401 with a generic body, no token, home path or secret.
    await step('unauthenticated /mcp returns 401', async () => {
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'host-smoke-no-token', version: '1.0.0' },
          },
        }),
      })
      assert.equal(response.status, 401, 'a request without a token must return 401')
      const body = await response.text()
      assert.equal(body.includes(token), false, '401 body must not leak the token')
      assert.equal(body.includes(sessionToken), false, '401 body must not leak the session token')
      assert.equal(body.includes(home), false, '401 body must not leak the AGENT_ENV_HOME path')
      assert.equal(body.includes(RAW_SECRET), false, '401 body must not leak a secret')
      assert.equal(/\n\s+at\s/.test(body), false, '401 body must not include a stack trace')
      assert.match(response.headers.get('www-authenticate') ?? '', /^Bearer\b/, '401 must challenge with Bearer')
      let parsed: Record<string, any> = {}
      try {
        parsed = JSON.parse(body) as Record<string, any>
      } catch {
        // The shape check below is skipped only if the body is not JSON.
      }
      const errorMessage =
        typeof parsed.error === 'string'
          ? parsed.error
          : typeof parsed.error?.message === 'string'
            ? parsed.error.message
            : typeof parsed.message === 'string'
              ? parsed.message
              : ''
      assert.ok(errorMessage.length > 0, '401 must return a readable JSON error')
    })

    const elapsedMs = Math.round(performance.now() - startedAt)
    console.log(`PASS R103 host smoke: real SDK client over Streamable HTTP, R96 surfaces, sources and webhooks, ${elapsedMs} ms`)
  } finally {
    clearTimeout(watchdog)
    for (const [client, transport] of [
      [modernClient, modernTransport],
      [legacyClient, legacyTransport],
    ] as Array<[Client | null, StreamableHTTPClientTransport | null]>) {
      await client?.close().catch(() => undefined)
      await transport?.close().catch(() => undefined)
    }
    for (const entry of extraClients) {
      await entry.client.close().catch(() => undefined)
      await entry.transport.close().catch(() => undefined)
    }
    if (server) {
      server.closeAllConnections?.()
      await new Promise<void>((done) => server!.close(() => done()))
    }
    try {
      await stopBackground?.()
    } catch {
      // Cleanup must not hide the smoke result.
    }
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
    if (previousHome === undefined) delete process.env.AGENT_ENV_HOME
    else process.env.AGENT_ENV_HOME = previousHome
    if (previousSkillSync === undefined) delete process.env.AGENT_ENV_SKILL_SYNC
    else process.env.AGENT_ENV_SKILL_SYNC = previousSkillSync
    if (previousWorkspace === undefined) delete process.env.AGENT_ENV_WORKSPACE_DIR
    else process.env.AGENT_ENV_WORKSPACE_DIR = previousWorkspace
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})

import { randomBytes, createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { canonicalJson } from '../lib/canonical.js'
import type { AgentContext } from '../lib/context.js'
import { toPosix, ensureDir, resolveInsideReal, writeFileAtomic } from '../lib/fsx.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { SurfaceScanReport } from '../lib/surface-scan.js'
import {
  AUDIT_BUNDLE_MAX_BYTES,
  AUDIT_MAX_EVENTS,
  AUDIT_VERIFY_CODES,
  prepareAuditBundle,
  sealAuditBundle,
  serializeAuditBundle,
  verifyAuditBundle,
  type AuditFileHash,
} from '../store/audit-bundle.js'
import type { ConsentStore } from '../store/consents.js'
import type { OutcomeStore } from '../store/outcomes.js'
import { ReceiptStore } from '../store/routing.js'
import type { SnapshotStore } from '../store/snapshots.js'
import type { TraceStore } from '../store/traces.js'

export interface AuditToolDeps {
  config: Config
  traces: TraceStore
  outcomes: OutcomeStore
  consents: ConsentStore
  snapshots: SnapshotStore
  context?: AgentContext
  /** R219: warn-only scan of tool descriptions, skills and bridge-pinned tools. */
  surfaceScan?: () => Promise<SurfaceScanReport>
}

/** One stable code per way the work can stop, so a caller can branch on it. */
const BUNDLE_REFUSAL_CODES = {
  tooLarge: AUDIT_VERIFY_CODES.tooLarge,
  notFound: AUDIT_VERIFY_CODES.notFound,
} as const

function sha256Hex(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex')
}

function withinWindow(at: string | undefined, since: string | null, until: string | null): boolean {
  if (!at) return since === null && until === null
  if (since && at < since) return false
  if (until && at > until) return false
  return true
}

function byTime<T extends Record<string, unknown>>(records: T[], field: string): T[] {
  return [...records].sort((a, b) => {
    const left = typeof a[field] === 'string' ? (a[field] as string) : ''
    const right = typeof b[field] === 'string' ? (b[field] as string) : ''
    return left.localeCompare(right) || String(a.id ?? '').localeCompare(String(b.id ?? ''))
  })
}

export function registerAuditTools(server: McpServer, deps: AuditToolDeps): void {
  const { config, traces, outcomes, consents, snapshots, context } = deps
  const bundlesDir = join(config.home, 'audit', 'bundles')

  /** The state files the bundle fingerprints, named the way a reader sees them. */
  const stateFiles = (): string[] => [
    join(config.tracesDir, 'events.jsonl'),
    config.outcomesFile,
    config.consentsFile,
    config.receiptsFile,
    config.budgetsFile,
    config.budgetsJournalFile,
    config.policiesFile,
    config.graphFile,
    join(config.home, '.schema.json'),
  ]

  const hashStateFiles = async (): Promise<AuditFileHash[]> => {
    const hashes: AuditFileHash[] = []
    for (const file of stateFiles()) {
      const path = toPosix(relative(config.home, file))
      try {
        const bytes = await readFile(file)
        hashes.push({ path, bytes: bytes.byteLength, sha256: sha256Hex(bytes), missing: false })
      } catch {
        hashes.push({ path, bytes: null, sha256: null, missing: true })
      }
    }
    return hashes.sort((a, b) => a.path.localeCompare(b.path))
  }

  server.registerTool(
    'audit_bundle',
    {
      title: 'Build, sign and export one audit bundle',
      description:
        'Collect the trace, the outcome ledger, the consents, the cost receipts and the SHA-256 of every state file into one JSON file, sign it with the Ed25519 key the checkpoints use, and write it under the home directory. The reply reports the file, its size, its digest and the result of verifying what was just written. A bundle larger than 5 MB is refused with AUDIT_BUNDLE_TOO_LARGE instead of being trimmed.',
      inputSchema: z.object({
        since: z.string().max(40).optional().describe('Keep records at or after this ISO timestamp'),
        until: z.string().max(40).optional().describe('Keep records at or before this ISO timestamp'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(AUDIT_MAX_EVENTS)
          .optional()
          .default(1000)
          .describe('Most records per section, newest first'),
        label: z.string().max(200).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      const since = args.since?.trim() || null
      const until = args.until?.trim() || null
      const limit = args.limit ?? 1000
      try {
        // Newest records inside the window, then oldest-first, so two runs over
        // the same records produce the same bundle.
        const traceEvents = byTime(
          (
            await traces.read({ limit: AUDIT_MAX_EVENTS })
          ).filter((event) => withinWindow(event.ts, since, until)) as unknown as Array<Record<string, unknown>>,
          'ts',
        ).slice(-limit)

        const outcomePage = await outcomes.query({
          since: since ?? undefined,
          until: until ?? undefined,
          limit: Math.min(limit, 500),
          order: 'newest',
        })
        const outcomeRecords = byTime(
          outcomePage.records as unknown as Array<Record<string, unknown>>,
          'at',
        ).slice(-limit)

        const consentPage = await consents.list({ includeInactive: true })
        const consentRecords = byTime(
          consentPage.consents
            .filter((record) => withinWindow(record.grantedAt, since, until))
            .map((record) => record as unknown as Record<string, unknown>),
          'grantedAt',
        ).slice(-limit)

        const receiptRecords = byTime(
          (await new ReceiptStore(config.receiptsFile).all())
            .filter((receipt) => withinWindow(receipt.at, since, until))
            .map((receipt) => receipt as unknown as Record<string, unknown>),
          'at',
        ).slice(-limit)

        const files = await hashStateFiles()
        const surfaceReport = deps.surfaceScan ? await deps.surfaceScan().catch(() => null) : null
        const poisoning = surfaceReport
          ? {
              warnOnly: true as const,
              tools: surfaceReport.counts.tools,
              skills: surfaceReport.counts.skills,
              bridgeTools: surfaceReport.counts.bridgeTools,
              blocking: surfaceReport.counts.blocking,
              warnings: surfaceReport.counts.warnings,
              findings: surfaceReport.findings.map((row) => ({
                surface: row.surface,
                name: row.name,
                class: row.class,
                severity: row.severity,
                reason: row.reason,
                ...(row.code ? { code: row.code } : {}),
                ...(row.count !== undefined ? { count: row.count } : {}),
                ...(row.classes ? { classes: row.classes } : {}),
              })),
            }
          : undefined
        const createdAt = new Date().toISOString()
        const id = `aud_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
        const { body, signingPayload } = prepareAuditBundle({
          id,
          createdAt,
          createdBy: { agent: context?.agent ?? config.agentLabel, sessionId: context?.sessionId ?? 'unknown' },
          window: { since, until },
          traces: traceEvents,
          outcomes: outcomeRecords,
          consents: consentRecords,
          receipts: receiptRecords,
          files,
          ...(poisoning ? { poisoning } : {}),
        })
        const stamp = await snapshots.signCanonicalPayload(signingPayload)
        const bundle = sealAuditBundle(body, stamp)
        const text = serializeAuditBundle(bundle)
        const bytes = Buffer.byteLength(text, 'utf8')

        if (bytes > AUDIT_BUNDLE_MAX_BYTES) {
          await outcomes
            .record({
              source: 'audit',
              kind: 'audit_refused',
              outcome: 'failed',
              sessionId: context?.sessionId,
              agent: context?.agent,
              evidence: {
                code: BUNDLE_REFUSAL_CODES.tooLarge,
                bytes,
                maxBytes: AUDIT_BUNDLE_MAX_BYTES,
                counts: body.counts,
                workPerformed: false,
              },
            })
            .catch(() => undefined)
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: `AUDIT_BUNDLE_TOO_LARGE: the bundle would be ${bytes} bytes, over the ${AUDIT_BUNDLE_MAX_BYTES}-byte limit. Nothing was written; narrow the window with since/until or a smaller limit.`,
              },
            ],
          }
        }

        await ensureDir(bundlesDir)
        const file = join(bundlesDir, `${id}.json`)
        await writeFileAtomic(file, text)
        const verification = verifyAuditBundle(text)

        await outcomes
          .record({
            source: 'audit',
            kind: 'audit_bundle',
            outcome: verification.valid ? 'success' : 'failed',
            sessionId: context?.sessionId,
            agent: context?.agent,
            evidence: {
              bundleId: id,
              file: toPosix(relative(config.home, file)),
              bytes,
              events: body.counts.events,
              counts: body.counts,
              contentDigest: body.integrity.contentDigest,
              signature: {
                algorithm: 'Ed25519',
                keyId: stamp.keyId,
                publicKeyFingerprint: stamp.publicKeyFingerprint,
              },
              verified: verification.valid,
              code: verification.code,
              ...(poisoning
                ? {
                    poisoning: {
                      warnOnly: true,
                      tools: poisoning.tools,
                      skills: poisoning.skills,
                      bridgeTools: poisoning.bridgeTools,
                      blocking: poisoning.blocking,
                      warnings: poisoning.warnings,
                    },
                  }
                : {}),
              workPerformed: true,
            },
          })
          .catch(() => undefined)

        return okJson({
          ok: verification.valid,
          bundleId: id,
          label: args.label ?? null,
          file,
          relativeFile: toPosix(relative(config.home, file)),
          bytes,
          maxBytes: AUDIT_BUNDLE_MAX_BYTES,
          counts: body.counts,
          caps: { outcomes: 500 },
          costs: body.costs,
          files: body.files,
          ...(body.poisoning ? { poisoning: body.poisoning } : {}),
          integrity: {
            hashAlgorithm: body.integrity.hashAlgorithm,
            contentDigest: body.integrity.contentDigest,
            eventRoot: body.integrity.eventRoot,
            signature: {
              algorithm: 'Ed25519',
              keyId: stamp.keyId,
              publicKeyFingerprint: stamp.publicKeyFingerprint,
              signedAt: stamp.signedAt,
            },
          },
          verification: {
            valid: verification.valid,
            code: verification.code,
            reason: verification.reason,
            events: verification.events,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'audit_verify',
    {
      title: 'Verify an audit bundle offline',
      description:
        'Check one audit bundle without any store, home or signing key: recompute the SHA-256 of every record, the content digest and the event root, verify the Ed25519 signature with the public key the bundle carries, and compare the file bytes to the canonical form that was signed. A bundle with one changed byte comes back with isError, a stable code (AUDIT_CONTENT_CHANGED, AUDIT_SIGNATURE_INVALID, AUDIT_BYTES_CHANGED, AUDIT_BUNDLE_UNREADABLE, AUDIT_BUNDLE_FORMAT_UNSUPPORTED) and the section, index and id of the record that changed.',
      inputSchema: z
        .object({
          file: z.string().min(1).max(600).optional().describe('Path to a bundle: absolute, or relative to the home or the workspace'),
          bundle: z.union([z.string(), z.record(z.string(), z.unknown())]).optional().describe('The bundle itself, when it is not on this disk'),
        })
        .refine((value) => Boolean(value.file) || value.bundle !== undefined, {
          message: 'Pass either file or bundle.',
        }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const recordVerification = async (
        verification: ReturnType<typeof verifyAuditBundle>,
        file: string | null,
      ): Promise<void> => {
        await outcomes
          .record({
            source: 'audit',
            kind: 'audit_verify',
            outcome: verification.valid ? 'success' : 'failed',
            sessionId: context?.sessionId,
            agent: context?.agent,
            evidence: {
              bundleId: verification.bundleId,
              file,
              valid: verification.valid,
              code: verification.code,
              events: verification.events,
              changedEvents: verification.changedEvents.slice(0, 20),
              sizeBytes: verification.sizeBytes,
              workPerformed: false,
            },
          })
          .catch(() => undefined)
      }

      try {
        let rawText: string
        let reportedFile: string | null = null
        if (args.file) {
          const raw = args.file.trim()
          // Absolute paths are accepted only inside the home or workspace
          // roots; resolveInsideReal applies both lexical containment and the
          // symlink check before any stat/read happens.
          const candidates: string[] = []
          for (const root of [config.home, config.workspaceDir]) {
            try {
              candidates.push(await resolveInsideReal(root, raw))
            } catch {
              // A path outside this root is not a match; try the next root.
            }
          }
          let found: string | null = null
          for (const candidate of candidates) {
            const info = await stat(candidate).catch(() => null)
            if (info?.isFile()) {
              found = candidate
              break
            }
          }
          if (!found) {
            await outcomes
              .record({
                source: 'audit',
                kind: 'audit_refused',
                outcome: 'failed',
                sessionId: context?.sessionId,
                agent: context?.agent,
                evidence: {
                  code: BUNDLE_REFUSAL_CODES.notFound,
                  file: raw,
                  workPerformed: false,
                },
              })
              .catch(() => undefined)
            return {
              isError: true,
              content: [
                {
                  type: 'text' as const,
                  text: `AUDIT_BUNDLE_NOT_FOUND: no bundle at "${raw}". Nothing was read, and no verdict was given.`,
                },
              ],
            }
          }
          const info = await stat(found)
          if (info.size > AUDIT_BUNDLE_MAX_BYTES * 2) {
            await outcomes
              .record({
                source: 'audit',
                kind: 'audit_refused',
                outcome: 'failed',
                sessionId: context?.sessionId,
                agent: context?.agent,
                evidence: {
                  code: BUNDLE_REFUSAL_CODES.tooLarge,
                  bytes: info.size,
                  workPerformed: false,
                },
              })
              .catch(() => undefined)
            return {
              isError: true,
              content: [
                {
                  type: 'text' as const,
                  text: `AUDIT_BUNDLE_TOO_LARGE: the file is ${info.size} bytes and a bundle is at most ${AUDIT_BUNDLE_MAX_BYTES}. Nothing was read.`,
                },
              ],
            }
          }
          rawText = await readFile(found, 'utf8')
          reportedFile = toPosix(relative(config.home, found)).startsWith('..')
            ? found
            : toPosix(relative(config.home, found))
        } else if (typeof args.bundle === 'string') {
          rawText = args.bundle
        } else {
          // The bundle arrives as an object: seal it in the same canonical form
          // the file uses, so the byte check still means something.
          rawText = `${canonicalJson(args.bundle)}\n`
        }

        const verification = verifyAuditBundle(rawText)
        await recordVerification(verification, reportedFile)
        const payload = { ...verification, file: reportedFile }
        if (!verification.valid) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
          }
        }
        return okJson(payload)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

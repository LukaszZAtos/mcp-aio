/**
 * R534: offline verification of a signed SLA metrics export against the audit
 * chain file (JSON or NDJSON from the operator chain endpoint).
 */
import { verifySlaMetricsChain, verifySlaMetricsExport } from './sla-metrics-export.js'

export interface ParsedSlaChainFile {
  entries: unknown[]
  format: 'json' | 'ndjson'
  trimmedStart?: boolean
  firstIndex?: number | null
}

export function parseSlaChainFile(raw: string): ParsedSlaChainFile {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error('EMPTY_CHAIN_FILE')
  if (trimmed.startsWith('[')) {
    const entries = JSON.parse(trimmed) as unknown
    if (!Array.isArray(entries)) throw new Error('INVALID_CHAIN_FILE')
    return { entries, format: 'json' }
  }
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { entries?: unknown; trimmedStart?: unknown; firstIndex?: unknown }
      if (!Array.isArray(parsed.entries)) throw new Error('INVALID_CHAIN_FILE')
      return {
        entries: parsed.entries,
        format: 'json',
        trimmedStart: parsed.trimmedStart === true,
        firstIndex: typeof parsed.firstIndex === 'number' ? parsed.firstIndex : null,
      }
    } catch (error) {
      if ((error as Error).message === 'INVALID_CHAIN_FILE') throw error
      // fall through to NDJSON parsing
    }
  }
  const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const entries: unknown[] = []
  let meta: { trimmedStart?: unknown; firstIndex?: unknown } | null = null
  for (const line of lines) {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      throw new Error('INVALID_CHAIN_FILE')
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed as { kind?: unknown }).kind === 'meta') {
      meta = parsed as { trimmedStart?: unknown; firstIndex?: unknown }
      continue
    }
    entries.push(parsed)
  }
  return {
    entries,
    format: 'ndjson',
    trimmedStart: meta?.trimmedStart === true,
    firstIndex: typeof meta?.firstIndex === 'number' ? meta.firstIndex : null,
  }
}

export function verifySlaExportArtifact(
  fileRaw: unknown,
  chainEntries: readonly unknown[] | null = null,
): {
  ok: boolean
  file: ReturnType<typeof verifySlaMetricsExport>
  chain: ReturnType<typeof verifySlaMetricsChain> | null
  matchedEntry: boolean
  errors: string[]
} {
  const errors: string[] = []
  const file = verifySlaMetricsExport(fileRaw)
  if (!file.ok) errors.push(`export_file:${file.reason}`)
  let chain: ReturnType<typeof verifySlaMetricsChain> | null = null
  let matchedEntry = false
  if (chainEntries !== null) {
    chain = verifySlaMetricsChain(chainEntries)
    if (!chain.ok) errors.push(`chain:${chain.reason}${chain.brokenAt !== null ? `@${chain.brokenAt}` : ''}`)
    if (file.ok) {
      const record = fileRaw as Record<string, unknown>
      const id = typeof record.id === 'string' ? record.id : ''
      const signature = record.signature && typeof record.signature === 'object' && !Array.isArray(record.signature)
        ? record.signature as Record<string, unknown>
        : null
      const entry = chainEntries.find((row) => Boolean(row) && typeof row === 'object' && !Array.isArray(row) && (row as { id?: unknown }).id === id) as Record<string, unknown> | undefined
      if (!entry) {
        errors.push('chain_entry_missing')
      } else {
        const fileChain = record.chain && typeof record.chain === 'object' && !Array.isArray(record.chain)
          ? record.chain as Record<string, unknown>
          : {}
        const checks: Array<[string, unknown, unknown]> = [
          ['index', entry.index, record.index],
          ['prevHash', entry.prevHash, fileChain.prevHash],
          ['entryHash', entry.entryHash, fileChain.entryHash],
          ['contentSha256', entry.contentSha256, record.contentSha256],
          ['format', entry.format, record.format],
          ['createdAt', entry.createdAt, record.createdAt],
        ]
        if (typeof entry.signature === 'string' && signature && typeof signature.signature === 'string') {
          checks.push(['signature', entry.signature, signature.signature])
        }
        if (typeof entry.signedAt === 'string' && signature && typeof signature.signedAt === 'string') {
          checks.push(['signedAt', entry.signedAt, signature.signedAt])
        }
        if (typeof entry.keyId === 'string' && signature && typeof signature.keyId === 'string') {
          checks.push(['keyId', entry.keyId, signature.keyId])
        }
        const mismatches = checks.filter(([, left, right]) => left !== right).map(([name]) => name)
        if (mismatches.length > 0) errors.push(`chain_entry_mismatch:${mismatches.join(',')}`)
        else matchedEntry = true
      }
    }
  }
  return { ok: errors.length === 0, file, chain, matchedEntry, errors }
}

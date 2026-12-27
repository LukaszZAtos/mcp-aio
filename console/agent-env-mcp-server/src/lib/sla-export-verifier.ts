/**
 * R534: offline verification of a signed SLA metrics export against the audit
 * chain file (JSON or NDJSON from the operator chain endpoint).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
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

export interface SlaExportBatchRow {
  exportFile: string
  ok: boolean
  id: string | null
  index: number | null
  format: string | null
  file: ReturnType<typeof verifySlaMetricsExport> | null
  chain: ReturnType<typeof verifySlaMetricsChain> | null
  matchedEntry: boolean
  errors: string[]
  error?: string
}

export interface SlaExportBatchResult {
  ok: boolean
  total: number
  passed: number
  failed: number
  usageErrors: number
  chainFile: string | null
  chainFormat: string | null
  chain: ReturnType<typeof verifySlaMetricsChain> | null
  chainError: string | null
  results: SlaExportBatchRow[]
}

/** R535: verify several exported files against one chain in a single pass. */
export function verifySlaExportBatchFiles(
  exportPaths: readonly string[],
  chainPath: string | null = null,
): SlaExportBatchResult {
  const base = {
    chainFile: chainPath || null,
    chainFormat: null as string | null,
    chain: null as ReturnType<typeof verifySlaMetricsChain> | null,
    chainError: null as string | null,
    results: [] as SlaExportBatchRow[],
  }
  let chainEntries: unknown[] | null = null
  if (chainPath) {
    try {
      const parsed = parseSlaChainFile(readFileSync(chainPath, 'utf8'))
      chainEntries = parsed.entries
      base.chainFormat = parsed.format
      base.chain = verifySlaMetricsChain(parsed.entries)
    } catch (error) {
      base.chainError = error instanceof Error ? error.message : String(error)
      return { ok: false, total: exportPaths.length, passed: 0, failed: 0, usageErrors: exportPaths.length, ...base, results: [] }
    }
  }
  const results: SlaExportBatchRow[] = []
  let passed = 0
  let failed = 0
  let usageErrors = 0
  for (const exportFile of exportPaths) {
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(exportFile, 'utf8'))
    } catch (error) {
      usageErrors += 1
      results.push({
        exportFile, ok: false, id: null, index: null, format: null, file: null, chain: base.chain, matchedEntry: false,
        errors: [`read_error:${error instanceof Error ? error.message : String(error)}`], error: 'read_error',
      })
      continue
    }
    const verified = verifySlaExportArtifact(raw, chainEntries)
    const record = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
    const row: SlaExportBatchRow = {
      exportFile,
      ok: verified.ok,
      id: typeof record.id === 'string' ? record.id : null,
      index: typeof record.index === 'number' ? record.index : null,
      format: typeof record.format === 'string' ? record.format : null,
      file: verified.file,
      chain: verified.chain ?? base.chain,
      matchedEntry: verified.matchedEntry,
      errors: verified.errors,
    }
    if (verified.ok) passed += 1
    else failed += 1
    results.push(row)
  }
  return {
    ok: usageErrors === 0 && failed === 0 && passed > 0,
    total: exportPaths.length,
    passed,
    failed,
    usageErrors,
    ...base,
    results,
  }
}

export interface SlaExportDirectoryResult extends SlaExportBatchResult {
  mode: 'dir'
  directory: string
  scannedFiles: number
  error?: string
}

/** R536: verify every SLA export in one directory against the chain in one pass. */
export function verifySlaExportDirectory(
  directory: string,
  chainPath: string | null = null,
): SlaExportDirectoryResult {
  const base = {
    mode: 'dir' as const,
    directory,
    scannedFiles: 0,
    chainFile: chainPath || null,
    chainFormat: null as string | null,
    chain: null as ReturnType<typeof verifySlaMetricsChain> | null,
    chainError: null as string | null,
    results: [] as SlaExportBatchRow[],
  }
  let names: string[]
  try {
    if (!statSync(directory).isDirectory()) {
      return { ok: false, total: 0, passed: 0, failed: 0, usageErrors: 1, ...base, error: 'directory_not_directory' }
    }
    names = readdirSync(directory).filter((name) => /^slaexp_[a-f0-9]{16}\.json$/.test(name)).sort()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, total: 0, passed: 0, failed: 0, usageErrors: 1, ...base, error: `directory_unreadable:${reason}` }
  }
  if (names.length === 0) {
    return { ok: false, total: 0, passed: 0, failed: 0, usageErrors: 1, ...base, error: 'directory_empty' }
  }
  const batch = verifySlaExportBatchFiles(names.map((name) => join(directory, name)), chainPath)
  return { ...batch, mode: 'dir', directory, scannedFiles: names.length }
}

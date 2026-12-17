import { createHash, randomBytes } from 'node:crypto'

import { redactText } from '../lib/redact.js'
import type { PagesLocalDeploymentRecord } from '../store/cloudflare.js'
import type {
  CloudflareDeploymentSummary,
  CloudflareProjectSummary,
  CloudflareStatusView,
} from './pages.js'

export type NormalizedDeploymentStatus = 'succeeded' | 'failed' | 'in_progress' | 'canceled'
export type DeploymentStatusFilterValue = 'all' | NormalizedDeploymentStatus
export type DeploymentEnvironmentFilterValue = 'all' | 'production' | 'preview'

export interface UnifiedCloudflareDeploymentRow {
  id: string
  shortId: string
  projectName: string
  environment: 'production' | 'preview'
  branch: string
  rawStatus: string
  normalizedStatus: NormalizedDeploymentStatus
  url: string | null
  commitOrSource: string
  buildRan: boolean
  filesUploaded: number | null
  totalBytes: number | null
  author: string | null
  createdAt: string | null
  sourceKind: 'cloudflare_api' | 'local_mcp'
}

export interface CloudflareReportStatistics {
  totalProjects: number
  customDomainsCount: number
  totalDeployments: number
  matchedDeployments: number
  succeededCount: number
  failedCount: number
  inProgressCount: number
  canceledCount: number
  successRatePct: number
  productionCount: number
  previewCount: number
  buildsExecutedCount: number
  totalFilesUploaded: number
  totalBytesUploaded: number
}

export interface CloudflareReportExportRequest {
  format: 'pdf' | 'csv' | 'both'
  projectName?: string | null
  statusFilter?: DeploymentStatusFilterValue
  environmentFilter?: DeploymentEnvironmentFilterValue
  searchQuery?: string
  clientDeployments?: CloudflareDeploymentSummary[]
}

export interface CloudflareReportExportResult {
  exportId: string
  generatedAt: string
  generatedBy: string
  appliedFilters: {
    projectName: string | null
    statusFilter: DeploymentStatusFilterValue
    environmentFilter: DeploymentEnvironmentFilterValue
    searchQuery: string
  }
  statistics: CloudflareReportStatistics
  reportSha256: string
  pdf: {
    fileName: string
    mimeType: 'application/pdf'
    pdfVersion: '1.4'
    pageCount: number
    byteSize: number
    base64: string
  } | null
  csv: {
    fileName: string
    mimeType: 'text/csv;charset=utf-8'
    rowCount: number
    byteSize: number
    content: string
  } | null
}

export function classifyCloudflareDeploymentStatus(
  rawStatus: string | null | undefined,
): NormalizedDeploymentStatus {
  const s = (rawStatus ?? '').trim().toLowerCase()
  if (s === 'success' || s === 'succeeded' || s === 'ok') return 'succeeded'
  if (s === 'failure' || s === 'failed' || s === 'error') return 'failed'
  if (s === 'canceled' || s === 'cancelled' || s === 'skipped' || s === 'aborted') return 'canceled'
  return 'in_progress'
}

export function statusLabelPolish(status: NormalizedDeploymentStatus): string {
  switch (status) {
    case 'succeeded':
      return 'Udane'
    case 'failed':
      return 'Nieudane'
    case 'canceled':
      return 'Anulowane'
    case 'in_progress':
      return 'W toku'
  }
}

export function formatBytesCompact(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const DIACRITIC_MAP: Record<string, string> = {
  '\u0105': 'a',
  '\u0107': 'c',
  '\u0119': 'e',
  '\u0142': 'l',
  '\u0144': 'n',
  '\u00f3': 'o',
  '\u015b': 's',
  '\u017a': 'z',
  '\u017c': 'z',
  '\u0104': 'A',
  '\u0106': 'C',
  '\u0118': 'E',
  '\u0141': 'L',
  '\u0143': 'N',
  '\u00d3': 'O',
  '\u015a': 'S',
  '\u0179': 'Z',
  '\u017b': 'Z',
  '·': '|',
  '—': '-',
  '–': '-',
  '→': '->',
  '„': '"',
  '”': '"',
  '…': '...',
}

function normalizePdfAsciiText(input: string): string {
  let out = ''
  for (const ch of input) {
    if (DIACRITIC_MAP[ch] !== undefined) {
      out += DIACRITIC_MAP[ch]
    } else {
      const code = ch.charCodeAt(0)
      out += code >= 32 && code <= 126 ? ch : ' '
    }
  }
  return out
}

function escapePdfStringLiteral(input: string): string {
  const ascii = normalizePdfAsciiText(input)
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function wrapPdfLine(text: string, maxWidthChars: number): string[] {
  const cleaned = normalizePdfAsciiText(text).replace(/\r?\n/g, ' ')
  if (cleaned.length <= maxWidthChars) return [cleaned]
  const words = cleaned.split(' ')
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (!current) {
      if (word.length > maxWidthChars) {
        for (let i = 0; i < word.length; i += maxWidthChars) {
          lines.push(word.slice(i, i + maxWidthChars))
        }
      } else {
        current = word
      }
    } else if (current.length + 1 + word.length <= maxWidthChars) {
      current += ` ${word}`
    } else {
      lines.push(current)
      if (word.length > maxWidthChars) {
        for (let i = 0; i < word.length; i += maxWidthChars) {
          lines.push(word.slice(i, i + maxWidthChars))
        }
        current = ''
      } else {
        current = word
      }
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '""'
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  const redacted = redactText(value).replace(/\r?\n/g, ' ').trim()
  const safeFormula = /^[=+\-@\t\r]/.test(redacted) ? `'${redacted}` : redacted
  return `"${safeFormula.replace(/"/g, '""')}"`
}

export function buildUnifiedDeploymentRows(params: {
  remoteDeployments: CloudflareDeploymentSummary[]
  localDeployments: PagesLocalDeploymentRecord[]
}): UnifiedCloudflareDeploymentRow[] {
  const localByCfId = new Map<string, PagesLocalDeploymentRecord>()
  const matchedLocalIds = new Set<string>()
  for (const loc of params.localDeployments) {
    if (loc.cloudflareId) {
      localByCfId.set(loc.cloudflareId, loc)
    }
  }

  const rows: UnifiedCloudflareDeploymentRow[] = []

  for (const rem of params.remoteDeployments) {
    const linkedLocal =
      localByCfId.get(rem.id) ??
      (rem.localRecordId ? params.localDeployments.find((l) => l.id === rem.localRecordId) : undefined)
    if (linkedLocal) {
      matchedLocalIds.add(linkedLocal.id)
    }
    rows.push({
      id: rem.id,
      shortId: rem.shortId || rem.id.slice(0, 8),
      projectName: rem.projectName,
      environment: rem.environment,
      branch: rem.branch ?? linkedLocal?.branch ?? '—',
      rawStatus: rem.status,
      normalizedStatus: classifyCloudflareDeploymentStatus(rem.status),
      url: rem.url ?? linkedLocal?.url ?? null,
      commitOrSource: redactText(
        rem.commitMessage ??
          (linkedLocal ? `${linkedLocal.sourceScope}:${linkedLocal.sourcePath} -> ${linkedLocal.outputPath}` : 'Direct Upload'),
      ),
      buildRan: rem.buildRan || Boolean(linkedLocal?.buildRan),
      filesUploaded: linkedLocal?.filesUploaded ?? null,
      totalBytes: linkedLocal?.totalBytes ?? null,
      author: linkedLocal?.author ?? null,
      createdAt: rem.createdOn ?? linkedLocal?.createdAt ?? null,
      sourceKind: 'cloudflare_api',
    })
  }

  for (const loc of params.localDeployments) {
    if (matchedLocalIds.has(loc.id)) continue
    rows.push({
      id: loc.cloudflareId ?? loc.id,
      shortId: (loc.cloudflareId ?? loc.id).slice(0, 10),
      projectName: loc.projectName,
      environment: loc.environment,
      branch: loc.branch ?? '—',
      rawStatus: loc.status,
      normalizedStatus: classifyCloudflareDeploymentStatus(loc.status),
      url: loc.url ?? loc.productionUrl ?? null,
      commitOrSource: redactText(
        loc.error
          ? `${loc.sourceScope}:${loc.sourcePath} (blad: ${loc.error.slice(0, 90)})`
          : `${loc.sourceScope}:${loc.sourcePath} -> ${loc.outputPath}`,
      ),
      buildRan: loc.buildRan,
      filesUploaded: loc.filesUploaded,
      totalBytes: loc.totalBytes,
      author: loc.author,
      createdAt: loc.createdAt,
      sourceKind: 'local_mcp',
    })
  }

  return rows.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}

export function filterUnifiedDeploymentRows(
  rows: UnifiedCloudflareDeploymentRow[],
  filters: {
    projectName?: string | null
    statusFilter?: DeploymentStatusFilterValue
    environmentFilter?: DeploymentEnvironmentFilterValue
    searchQuery?: string
  },
): UnifiedCloudflareDeploymentRow[] {
  const projNeedle = filters.projectName?.trim().toLowerCase() || null
  const statusFilter = filters.statusFilter ?? 'all'
  const envFilter = filters.environmentFilter ?? 'all'
  const q = (filters.searchQuery ?? '').trim().toLowerCase()

  return rows.filter((row) => {
    if (projNeedle && row.projectName.toLowerCase() !== projNeedle) return false
    if (statusFilter !== 'all' && row.normalizedStatus !== statusFilter) return false
    if (envFilter !== 'all' && row.environment !== envFilter) return false
    if (!q) return true
    return (
      row.projectName.toLowerCase().includes(q) ||
      row.id.toLowerCase().includes(q) ||
      row.shortId.toLowerCase().includes(q) ||
      row.branch.toLowerCase().includes(q) ||
      row.rawStatus.toLowerCase().includes(q) ||
      statusLabelPolish(row.normalizedStatus).toLowerCase().includes(q) ||
      row.environment.toLowerCase().includes(q) ||
      (row.url ?? '').toLowerCase().includes(q) ||
      row.commitOrSource.toLowerCase().includes(q) ||
      (row.author ?? '').toLowerCase().includes(q)
    )
  })
}

export function computeCloudflareReportStatistics(params: {
  projects: CloudflareProjectSummary[]
  allRows: UnifiedCloudflareDeploymentRow[]
  matchedRows: UnifiedCloudflareDeploymentRow[]
}): CloudflareReportStatistics {
  const target = params.matchedRows
  let succeededCount = 0
  let failedCount = 0
  let inProgressCount = 0
  let canceledCount = 0
  let productionCount = 0
  let previewCount = 0
  let buildsExecutedCount = 0
  let totalFilesUploaded = 0
  let totalBytesUploaded = 0

  for (const row of target) {
    if (row.normalizedStatus === 'succeeded') succeededCount += 1
    else if (row.normalizedStatus === 'failed') failedCount += 1
    else if (row.normalizedStatus === 'canceled') canceledCount += 1
    else inProgressCount += 1

    if (row.environment === 'production') productionCount += 1
    else previewCount += 1

    if (row.buildRan) buildsExecutedCount += 1
    if (typeof row.filesUploaded === 'number') totalFilesUploaded += row.filesUploaded
    if (typeof row.totalBytes === 'number') totalBytesUploaded += row.totalBytes
  }

  const finishedDenominator = succeededCount + failedCount
  const successRatePct =
    finishedDenominator > 0
      ? Number(((succeededCount / finishedDenominator) * 100).toFixed(1))
      : target.length > 0
        ? 100
        : 0

  const customDomainsCount = params.projects.reduce((acc, p) => acc + p.domains.length, 0)

  return {
    totalProjects: params.projects.length,
    customDomainsCount,
    totalDeployments: params.allRows.length,
    matchedDeployments: target.length,
    succeededCount,
    failedCount,
    inProgressCount,
    canceledCount,
    successRatePct,
    productionCount,
    previewCount,
    buildsExecutedCount,
    totalFilesUploaded,
    totalBytesUploaded,
  }
}

function compileCloudflarePdf14Buffer(params: {
  exportId: string
  generatedAt: string
  generatedBy: string
  reportSha256: string
  status: CloudflareStatusView
  appliedFilters: CloudflareReportExportResult['appliedFilters']
  statistics: CloudflareReportStatistics
  projects: CloudflareProjectSummary[]
  rows: UnifiedCloudflareDeploymentRow[]
}): { buffer: Buffer; pageCount: number } {
  const structuredLines: Array<{ text: string; bold?: boolean; size?: number }> = []

  const addLine = (text: string, bold = false, size = 9) => {
    const wrapped = wrapPdfLine(text, bold ? 86 : 95)
    for (const w of wrapped) {
      structuredLines.push({ text: w, bold, size })
    }
  }

  const s = params.statistics
  const f = params.appliedFilters

  addLine('================================================================================', true, 10)
  addLine('RAPORT STATYSTYK I WDROZEN CLOUDFLARE PAGES (PDF 1.4)', true, 12)
  addLine('================================================================================', true, 10)
  addLine(`Identyfikator raportu: ${params.exportId}`, true, 9)
  addLine(`Data wygenerowania:    ${params.generatedAt} (Operator: ${params.generatedBy})`)
  addLine(
    `Status integracji:     ${params.status.configured ? 'Skonfigurowano' : 'Tryb lokalny MCP'} | Token: ${params.status.tokenSource} | Account: ${params.status.accountSource}`,
  )
  addLine(
    `Aktywne filtry:        Projekt=${f.projectName ?? 'WSZYSTKIE'} | Status=${f.statusFilter} | Srodowisko=${f.environmentFilter} | Szukaj="${f.searchQuery || '-'}"`,
  )
  addLine(`Pieczec SHA-256:       ${params.reportSha256}`)
  addLine('--------------------------------------------------------------------------------')

  addLine('1. PODSUMOWANIE STATYSTYK WDROZEN CLOUDFLARE PAGES', true, 11)
  addLine(
    `Projekty Pages: ${s.totalProjects} (domeny niestandardowe: ${s.customDomainsCount}) | Wdrozenia w raporcie: ${s.matchedDeployments} z ${s.totalDeployments}`,
    true,
    9,
  )
  addLine(
    `Skutecznosc wdrozen: ${s.successRatePct}% | Udane: ${s.succeededCount} | Nieudane: ${s.failedCount} | W toku: ${s.inProgressCount} | Anulowane: ${s.canceledCount}`,
  )
  addLine(
    `Podzial srodowisk: Production=${s.productionCount} | Preview=${s.previewCount} | Z automatycznym buildem: ${s.buildsExecutedCount}`,
  )
  addLine(
    `Wolumen przeslanych zasobow Direct Upload: ${s.totalFilesUploaded} plikow (${formatBytesCompact(s.totalBytesUploaded)})`,
  )
  addLine('--------------------------------------------------------------------------------')

  addLine('2. ZAREJESTROWANE PROJEKTY CLOUDFLARE PAGES', true, 11)
  if (params.projects.length === 0) {
    addLine('Brak zdalnych projektow na liscie (lub brak aktywnego polaczenia API Cloudflare).')
  } else {
    params.projects.slice(0, 30).forEach((proj, idx) => {
      addLine(
        `${idx + 1}. ${proj.name} | galaz: ${proj.productionBranch} | URL: ${proj.productionUrl ?? `${proj.name}.pages.dev`} | ostatni status: ${proj.latestDeploymentStatus ?? 'brak'}`,
        idx === 0,
        9,
      )
    })
  }
  addLine('--------------------------------------------------------------------------------')

  addLine(`3. REJESTR WDROZEN (${params.rows.length} POZYCJI PO FILTROWANIU)`, true, 11)
  if (params.rows.length === 0) {
    addLine('Brak wdrozen spelniajacych wybrane kryteria filtrowania.')
  } else {
    params.rows.slice(0, 120).forEach((row, idx) => {
      addLine(
        `${idx + 1}. [${statusLabelPolish(row.normalizedStatus).toUpperCase()}] ${row.projectName} (${row.shortId}) | ${row.environment} | galaz: ${row.branch} | ${row.createdAt ?? '-'}`,
        true,
        9,
      )
      const filesInfo =
        row.filesUploaded !== null
          ? ` | pliki: ${row.filesUploaded} (${formatBytesCompact(row.totalBytes)})`
          : ''
      addLine(
        `   URL: ${row.url ?? '-'} | build: ${row.buildRan ? 'tak' : 'nie'}${filesInfo} | zrodlo: ${row.commitOrSource.slice(0, 90)}`,
        false,
        8,
      )
    })
  }
  addLine('--------------------------------------------------------------------------------')

  const LINES_PER_PAGE = 44
  const pages: Array<Array<{ text: string; bold?: boolean; size?: number }>> = []
  for (let i = 0; i < structuredLines.length; i += LINES_PER_PAGE) {
    pages.push(structuredLines.slice(i, i + LINES_PER_PAGE))
  }
  if (pages.length === 0) {
    pages.push([{ text: 'Cloudflare Pages Statistics Report', bold: true, size: 12 }])
  }

  const objects: Array<{ id: number; body: string }> = []
  const pageObjIds: number[] = []
  for (let p = 0; p < pages.length; p++) {
    pageObjIds.push(5 + p * 2)
  }

  objects.push({ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' })
  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  })
  objects.push({ id: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' })
  objects.push({ id: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>' })

  for (let p = 0; p < pages.length; p++) {
    const pageObjId = 5 + p * 2
    const contentObjId = 6 + p * 2
    const pageLines = pages[p]!

    const streamOps: string[] = ['BT']
    let currentY = 795
    for (const lineItem of pageLines) {
      const fontRef = lineItem.bold ? '/F2' : '/F1'
      const fontSize = lineItem.size ?? 9
      const escaped = escapePdfStringLiteral(lineItem.text)
      streamOps.push(`${fontRef} ${fontSize} Tf`)
      streamOps.push(`1 0 0 1 42 ${currentY} Tm`)
      streamOps.push(`(${escaped}) Tj`)
      currentY -= fontSize + 6
    }
    streamOps.push('/F1 8 Tf')
    streamOps.push('1 0 0 1 42 28 Tm')
    streamOps.push(
      `(${escapePdfStringLiteral(`Strona ${p + 1} z ${pages.length} | Cloudflare Pages Report | SHA-256: ${params.reportSha256.slice(0, 24)}...`)}) Tj`,
    )
    streamOps.push('ET')

    const streamContent = streamOps.join('\n')
    const streamByteLength = Buffer.byteLength(streamContent, 'utf8')

    objects.push({
      id: pageObjId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`,
    })
    objects.push({
      id: contentObjId,
      body: `<< /Length ${streamByteLength} >>\nstream\n${streamContent}\nendstream`,
    })
  }

  let pdfText = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const offsets: number[] = [0]

  for (const obj of objects) {
    offsets[obj.id] = Buffer.byteLength(pdfText, 'utf8')
    pdfText += `${obj.id} 0 obj\n${obj.body}\nendobj\n`
  }

  const xrefOffset = Buffer.byteLength(pdfText, 'utf8')
  const totalObjCount = objects.length + 1
  pdfText += `xref\n0 ${totalObjCount}\n`
  pdfText += '0000000000 65535 f \n'
  for (let i = 1; i < totalObjCount; i++) {
    const off = String(offsets[i] ?? 0).padStart(10, '0')
    pdfText += `${off} 00000 n \n`
  }

  pdfText += `trailer\n<< /Size ${totalObjCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return {
    buffer: Buffer.from(pdfText, 'utf8'),
    pageCount: pages.length,
  }
}

function compileCloudflareCsvContent(params: {
  exportId: string
  generatedAt: string
  appliedFilters: CloudflareReportExportResult['appliedFilters']
  statistics: CloudflareReportStatistics
  rows: UnifiedCloudflareDeploymentRow[]
}): { content: string; rowCount: number } {
  const s = params.statistics
  const f = params.appliedFilters
  const lines: string[] = []

  // Section 1: Summary KPI metadata rows (prefixed clearly as summary section)
  lines.push(
    [
      'Sekcja',
      'Projekt',
      'ID Wdrozenia',
      'Srodowisko',
      'Galaz',
      'Status',
      'Status Surowy',
      'Publiczny URL',
      'Build Uruchomiony',
      'Przeslane Pliki',
      'Rozmiar (B)',
      'Autor / Zrodlo',
      'Commit / Sciezka',
      'Data Utworzenia',
    ]
      .map(escapeCsvCell)
      .join(','),
  )

  lines.push(
    [
      'PODSUMOWANIE_STATYSTYK',
      f.projectName ?? 'WSZYSTKIE_PROJEKTY',
      params.exportId,
      f.environmentFilter,
      `szukaj:${f.searchQuery || '-'}`,
      `Skutecznosc: ${s.successRatePct}%`,
      `Udane:${s.succeededCount} | Nieudane:${s.failedCount} | W_toku:${s.inProgressCount} | Anulowane:${s.canceledCount}`,
      `Projekty:${s.totalProjects} | Domeny:${s.customDomainsCount}`,
      s.buildsExecutedCount > 0,
      s.totalFilesUploaded,
      s.totalBytesUploaded,
      `Prod:${s.productionCount} / Preview:${s.previewCount}`,
      `Dopasowane: ${s.matchedDeployments} z ${s.totalDeployments}`,
      params.generatedAt,
    ]
      .map(escapeCsvCell)
      .join(','),
  )

  for (const row of params.rows) {
    lines.push(
      [
        'WDROZENIE',
        row.projectName,
        row.id,
        row.environment,
        row.branch,
        statusLabelPolish(row.normalizedStatus),
        row.rawStatus,
        row.url ?? '',
        row.buildRan,
        row.filesUploaded ?? '',
        row.totalBytes ?? '',
        row.author ?? row.sourceKind,
        row.commitOrSource,
        row.createdAt ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    )
  }

  // Prepend UTF-8 BOM for clean Polish diacritics in spreadsheet editors
  return {
    content: `\uFEFF${lines.join('\n')}\n`,
    rowCount: params.rows.length,
  }
}

export function generateCloudflarePagesStatisticsReport(params: {
  request: CloudflareReportExportRequest
  generatedBy: string
  status: CloudflareStatusView
  projects: CloudflareProjectSummary[]
  remoteDeployments: CloudflareDeploymentSummary[]
  localDeployments: PagesLocalDeploymentRecord[]
}): CloudflareReportExportResult {
  const exportId = `cfrep_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
  const generatedAt = new Date().toISOString()
  const dateSlug = generatedAt.slice(0, 10)
  const projSlug = params.request.projectName
    ? params.request.projectName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 32)
    : 'flota'

  const appliedFilters: CloudflareReportExportResult['appliedFilters'] = {
    projectName: params.request.projectName?.trim() || null,
    statusFilter: params.request.statusFilter ?? 'all',
    environmentFilter: params.request.environmentFilter ?? 'all',
    searchQuery: (params.request.searchQuery ?? '').trim(),
  }

  const allRows = buildUnifiedDeploymentRows({
    remoteDeployments: params.remoteDeployments,
    localDeployments: params.localDeployments,
  })
  const matchedRows = filterUnifiedDeploymentRows(allRows, appliedFilters)
  const statistics = computeCloudflareReportStatistics({
    projects: params.projects,
    allRows,
    matchedRows,
  })

  const reportSha256 = createHash('sha256')
    .update(
      JSON.stringify({
        exportId,
        generatedAt,
        appliedFilters,
        statistics,
        rowIds: matchedRows.map((r) => `${r.projectName}:${r.id}:${r.rawStatus}`),
      }),
    )
    .digest('hex')

  let pdf: CloudflareReportExportResult['pdf'] = null
  if (params.request.format === 'pdf' || params.request.format === 'both') {
    const compiledPdf = compileCloudflarePdf14Buffer({
      exportId,
      generatedAt,
      generatedBy: params.generatedBy,
      reportSha256,
      status: params.status,
      appliedFilters,
      statistics,
      projects: params.projects,
      rows: matchedRows,
    })
    pdf = {
      fileName: `cloudflare-pages-raport-${projSlug}-${dateSlug}.pdf`,
      mimeType: 'application/pdf',
      pdfVersion: '1.4',
      pageCount: compiledPdf.pageCount,
      byteSize: compiledPdf.buffer.byteLength,
      base64: compiledPdf.buffer.toString('base64'),
    }
  }

  let csv: CloudflareReportExportResult['csv'] = null
  if (params.request.format === 'csv' || params.request.format === 'both') {
    const compiledCsv = compileCloudflareCsvContent({
      exportId,
      generatedAt,
      appliedFilters,
      statistics,
      rows: matchedRows,
    })
    csv = {
      fileName: `cloudflare-pages-raport-${projSlug}-${dateSlug}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      rowCount: compiledCsv.rowCount,
      byteSize: Buffer.byteLength(compiledCsv.content, 'utf8'),
      content: compiledCsv.content,
    }
  }

  return {
    exportId,
    generatedAt,
    generatedBy: params.generatedBy,
    appliedFilters,
    statistics,
    reportSha256,
    pdf,
    csv,
  }
}

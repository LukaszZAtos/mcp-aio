// R574: retention audit export/view/annotation/share/anomaly helpers moved out of server-core.ts.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

export type RetentionAuditGroup = 'actor' | 'trigger' | 'token'
export interface RetentionAuditView {
  id: string
  name: string
  createdAt: string
  createdBy: string
  actorTokenId: string | null
  actor: string | null
  dryRun: boolean | null
  from: string | null
  to: string | null
  eventId: string | null
  minCount: number | null
  maxCount: number | null
  trigger: 'operator' | 'schedule' | null
  summary: string | null
  groupBy: RetentionAuditGroup | null
  compareFrom: string | null
  compareTo: string | null
  format: string | null
  shared?: boolean
  sharedWith?: string[] | null
  sharedAt?: string | null
  sharedBy?: string | null
  ownerTokenId?: string | null
}
export type RetentionAuditChart = { title: string; categories: string[]; series: Array<{ name: string; values: number[] }> }
export interface RetentionAuditAnnotation { id: string; eventId: string; note: string; actor: string; actorTokenId: string | null; createdAt: string; updatedAt: string; updatedBy: string; updatedByTokenId: string | null }
export interface RetentionAuditShareLink { token: string; viewId: string; user: string; userTokenId: string | null; createdAt: string; expiresAt: string; revoked: boolean }

export interface R569Deps {
  stores: UnifiedStores
  parseRetentionTimeValue: (raw: unknown) => { ok: true; ms: number | null } | { ok: false }
}

export function createRetentionAuditHelpers(deps: R569Deps) {
  const { stores, parseRetentionTimeValue } = deps

// R537/R538: operator history of retention prune audit events. Newest first;
// cursor `before`/`after` is bound to the normalized filter context, and
// `format=csv|json` exports all matching events with readable columns.
// R542: audit compare grouping, XLSX/JSON exports with per-actor changes and saved filter views.
const RETENTION_AUDIT_VIEWS_FILE = 'retention-audit-views.json'
const RETENTION_AUDIT_VIEWS_MAX = 50
function retentionAuditXlsxEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\u0000-\u0008\u000b\u000c\u000e-\u001f/g, '')
}
function retentionAuditCrc32(input: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input[i]!
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}
function retentionAuditXlsxColumn(index: number): string {
  let value = index + 1
  let out = ''
  while (value > 0) {
    const rem = (value - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    value = Math.floor((value - 1) / 26)
  }
  return out
}
function retentionAuditXlsxSheetXml(rows: unknown[][], withDrawing = false): string {
  const body = rows.map((row, rowIndex) => {
    const cells = row.map((cell, colIndex) => {
      const ref = `${retentionAuditXlsxColumn(colIndex)}${rowIndex + 1}`
      if (typeof cell === 'number' && Number.isFinite(cell)) return `<c r="${ref}"><v>${cell}</v></c>`
      if (typeof cell === 'boolean') return `<c r="${ref}" t="b"><v>${cell ? 1 : 0}</v></c>`
      if (cell === null || cell === undefined) return ''
      const text = retentionAuditXlsxEscape(typeof cell === 'object' ? JSON.stringify(cell) : String(cell))
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`
    }).join('')
    return `<row r="${rowIndex + 1}">${cells}</row>`
  }).join('')
  const drawing = withDrawing ? '<drawing r:id="rId1"/>' : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData>${body}</sheetData>${drawing}</worksheet>`
}
function retentionAuditXlsxChartXml(sheetName: string, chart: RetentionAuditChart): string {
  const count = chart.categories.length
  if (count === 0) return ''
  const quoted = `'${sheetName.replace(/'/g, "''")}'`
  const series = chart.series.map((serie, index) => {
    const col = retentionAuditXlsxColumn(index + 1)
    const range = `${quoted}!$${col}$2:$${col}$${count + 1}`
    const catRange = `${quoted}!$A$2:$A$${count + 1}`
    return `<c:ser><c:idx val="${index}"/><c:order val="${index}"/><c:tx><c:v>${retentionAuditXlsxEscape(serie.name)}</c:v></c:tx><c:cat><c:strRef><c:f>${retentionAuditXlsxEscape(catRange)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${retentionAuditXlsxEscape(range)}</c:f></c:numRef></c:val><c:smooth val="0"/></c:ser>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${retentionAuditXlsxEscape(chart.title)}</a:t></a:r></a:p></c:rich></c:tx></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/><c:axId val="1"/><c:axId val="2"/></c:lineChart><c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`
}
function buildRetentionAuditXlsx(sheets: Array<{ name: string; rows: unknown[][]; chart?: RetentionAuditChart }>): Buffer {
  const usedNames = new Set<string>()
  const safeSheets = sheets.slice(0, 12).map((sheet, index) => {
    let base = (sheet.name || `Sheet${index + 1}`).replace(/[\\/?*\[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${index + 1}`
    let name = base
    let suffix = 2
    while (usedNames.has(name)) { base = base.slice(0, 29); name = `${base}-${suffix}`; suffix += 1 }
    usedNames.add(name)
    const hasChart = Boolean(sheet.chart && sheet.chart.categories.length > 0 && sheet.chart.series.length > 0)
    return { name, xml: retentionAuditXlsxSheetXml(sheet.rows, hasChart), chart: hasChart ? sheet.chart! : null }
  })
  const chartSheetIndex = safeSheets.findIndex((sheet) => sheet.chart !== null)
  const files: Array<{ path: string; content: Buffer }> = []
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${safeSheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${chartSheetIndex >= 0 ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' : ''}</Types>`
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${safeSheets.map((sheet, index) => `<sheet name="${retentionAuditXlsxEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${safeSheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`
  files.push({ path: '[Content_Types].xml', content: Buffer.from(contentTypes) })
  files.push({ path: '_rels/.rels', content: Buffer.from(rels) })
  files.push({ path: 'xl/workbook.xml', content: Buffer.from(workbook) })
  files.push({ path: 'xl/_rels/workbook.xml.rels', content: Buffer.from(workbookRels) })
  files.push({ path: 'xl/styles.xml', content: Buffer.from(styles) })
  safeSheets.forEach((sheet, index) => files.push({ path: `xl/worksheets/sheet${index + 1}.xml`, content: Buffer.from(sheet.xml) }))
  if (chartSheetIndex >= 0) {
    const chartSheet = safeSheets[chartSheetIndex]!
    const sheetRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`
    const drawing = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>8</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>18</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Trend chart"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`
    const drawingRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>`
    files.push({ path: `xl/worksheets/_rels/sheet${chartSheetIndex + 1}.xml.rels`, content: Buffer.from(sheetRels) })
    files.push({ path: 'xl/drawings/drawing1.xml', content: Buffer.from(drawing) })
    files.push({ path: 'xl/drawings/_rels/drawing1.xml.rels', content: Buffer.from(drawingRels) })
    files.push({ path: 'xl/charts/chart1.xml', content: Buffer.from(retentionAuditXlsxChartXml(chartSheet.name, chartSheet.chart!)) })
  }
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0
  const dosTime = 0
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1
  files.forEach((file) => {
    const name = Buffer.from(file.path)
    const raw = file.content
    const compressed = deflateRawSync(raw)
    const crc = retentionAuditCrc32(raw)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8)
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28)
    localParts.push(local, name, compressed)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10)
    central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30); central.writeUInt16LE(0, 32); central.writeUInt16LE(0, 34); central.writeUInt16LE(0, 36); central.writeUInt32LE(0, 38); central.writeUInt32LE(offset, 42)
    centralParts.push(central, name)
    offset += local.length + name.length + compressed.length
  })
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10); eocd.writeUInt32LE(centralSize, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...localParts, ...centralParts, eocd])
}
function retentionAuditViewPayload(raw: Record<string, unknown>): { ok: true; view: Omit<RetentionAuditView, 'id' | 'name' | 'createdAt' | 'createdBy'> } | { ok: false; code: string } {
  const fail = { ok: false as const, code: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD' }
  const textOrNull = (key: string, max: number, pattern?: RegExp): string | null | 'invalid' => {
    const value = raw[key]
    if (value === undefined || value === null || value === '') return null
    if (typeof value !== 'string') return 'invalid'
    const trimmed = value.trim()
    if (!trimmed) return null
    if (trimmed.length > max || /[\u0000-\u001f\u007f]/.test(trimmed)) return 'invalid'
    if (pattern && !pattern.test(trimmed)) return 'invalid'
    return trimmed
  }
  const actor = textOrNull('actor', 120)
  const actorTokenId = textOrNull('actorTokenId', 200)
  const eventId = textOrNull('eventId', 200, /^[A-Za-z0-9_.:-]{1,200}$/)
  const from = textOrNull('from', 80)
  const to = textOrNull('to', 80)
  const compareFrom = textOrNull('compareFrom', 80)
  const compareTo = textOrNull('compareTo', 80)
  if ([actor, actorTokenId, eventId, from, to, compareFrom, compareTo].includes('invalid')) return fail
  for (const timeValue of [from, to, compareFrom, compareTo]) {
    if (typeof timeValue === 'string') {
      const parsedTime = parseRetentionTimeValue(timeValue)
      if (!parsedTime.ok) return fail
    }
  }
  const dryRun = raw.dryRun === undefined || raw.dryRun === null || raw.dryRun === '' ? null : raw.dryRun
  if (dryRun !== null && typeof dryRun !== 'boolean') return fail
  const rawTrigger = textOrNull('trigger', 20)
  if (rawTrigger === 'invalid' || (rawTrigger !== null && rawTrigger !== 'operator' && rawTrigger !== 'schedule' && rawTrigger !== 'all')) return fail
  const rawSummary = textOrNull('summary', 20)
  const rawGroup = textOrNull('groupBy', 20) ?? textOrNull('group', 20)
  if (rawSummary === 'invalid' || rawGroup === 'invalid') return fail
  if (rawSummary !== null && !['actor', 'trigger', 'token', 'none'].includes(rawSummary)) return fail
  if (rawGroup !== null && !['actor', 'trigger', 'token'].includes(rawGroup)) return fail
  const rawFormat = textOrNull('format', 20)
  if (rawFormat === 'invalid' || (rawFormat !== null && !['csv', 'json', 'xlsx', 'ndjson'].includes(rawFormat))) return fail
  const parseBound = (value: unknown): number | null | 'invalid' => {
    if (value === undefined || value === null || value === '') return null
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
    if (typeof value === 'string' && /^(0|[1-9]\d{0,8})$/.test(value.trim())) return Number(value.trim())
    return 'invalid'
  }
  const minCount = parseBound(raw.minCount)
  const maxCount = parseBound(raw.maxCount)
  if (minCount === 'invalid' || maxCount === 'invalid' || (minCount !== null && maxCount !== null && minCount > maxCount)) return fail
  return {
    ok: true,
    view: {
      actorTokenId, actor, dryRun, from, to, eventId, minCount, maxCount,
      trigger: rawTrigger === 'operator' || rawTrigger === 'schedule' ? rawTrigger : null,
      summary: rawSummary, groupBy: (rawGroup as RetentionAuditGroup | null) ?? null,
      compareFrom, compareTo, format: rawFormat,
    },
  }
}
async function readRetentionAuditViews(): Promise<{ version: number; views: RetentionAuditView[] }> {
  try {
    const raw = JSON.parse(await readFile(join(stores.config.home, RETENTION_AUDIT_VIEWS_FILE), 'utf8')) as Record<string, unknown>
    const views = Array.isArray(raw.views) ? raw.views.filter((view): view is RetentionAuditView => Boolean(view && typeof view === 'object' && typeof (view as Record<string, unknown>).id === 'string' && typeof (view as Record<string, unknown>).name === 'string')).slice(0, RETENTION_AUDIT_VIEWS_MAX) : []
    return { version: 1, views }
  } catch { return { version: 1, views: [] } }
}
async function writeRetentionAuditViews(data: { version: number; views: RetentionAuditView[] }): Promise<void> {
  await writeFileAtomic(join(stores.config.home, RETENTION_AUDIT_VIEWS_FILE), `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
}
function retentionAuditChangesByActor(events: Array<Record<string, unknown>>, compare: boolean): Array<Record<string, unknown>> {
  const map = new Map<string, { actor: string; runsA: number; changedA: number; errorsA: number; runsB: number; changedB: number; errorsB: number; runs: number; changed: number; errors: number; droppedEntries: number; actorTokenIds: Set<string> }>()
  for (const event of events) {
    const actor = String(event.actor ?? 'operator')
    let row = map.get(actor)
    if (!row) { row = { actor, runsA: 0, changedA: 0, errorsA: 0, runsB: 0, changedB: 0, errorsB: 0, runs: 0, changed: 0, errors: 0, droppedEntries: 0, actorTokenIds: new Set() }; map.set(actor, row) }
    if (typeof event.actorTokenId === 'string' && event.actorTokenId) row.actorTokenIds.add(event.actorTokenId)
    const changedStates = Array.isArray(event.changedStates) ? event.changedStates as string[] : []
    const errorStates = Array.isArray(event.errorStates) ? event.errorStates as string[] : []
    const counts = (event.counts ?? {}) as Record<string, number>
    const changed = changedStates.length > 0 || Object.values(counts).some((value) => value > 0) ? 1 : 0
    const errors = errorStates.length > 0 ? 1 : 0
    const dropped = Number(counts.droppedEntries ?? 0)
    if (compare) {
      if (event.inPeriodA === true) { row.runsA += 1; row.changedA += changed; row.errorsA += errors }
      if (event.inPeriodB === true) { row.runsB += 1; row.changedB += changed; row.errorsB += errors }
    } else {
      row.runs += 1; row.changed += changed; row.errors += errors; row.droppedEntries += dropped
    }
  }
  return [...map.values()].map((row) => ({
    actor: row.actor,
    actorTokenIds: [...row.actorTokenIds].sort(),
    runs: compare ? row.runsA + row.runsB : row.runs,
    changed: compare ? row.changedA + row.changedB : row.changed,
    errors: compare ? row.errorsA + row.errorsB : row.errors,
    droppedEntries: row.droppedEntries,
    ...(compare ? {
      periodA: { runs: row.runsA, changed: row.changedA, errors: row.errorsA },
      periodB: { runs: row.runsB, changed: row.changedB, errors: row.errorsB },
      delta: { runs: row.runsB - row.runsA, changed: row.changedB - row.changedA, errors: row.errorsB - row.errorsA },
    } : {}),
  })).sort((a, b) => Number(b.runs) - Number(a.runs) || String(a.actor).localeCompare(String(b.actor)))
}

function retentionAuditTrendSheet(events: Array<Record<string, unknown>>): { name: string; rows: unknown[][]; chart: RetentionAuditChart } {
  const buckets = new Map<string, { period: string; runs: number; changed: number; errors: number; changedStates: number; droppedEntries: number }>()
  for (const event of events) {
    const ts = String(event.ts ?? '')
    const period = ts ? ts.slice(0, 10) : 'unknown'
    let row = buckets.get(period)
    if (!row) { row = { period, runs: 0, changed: 0, errors: 0, changedStates: 0, droppedEntries: 0 }; buckets.set(period, row) }
    const counts = (event.counts ?? {}) as Record<string, number>
    const changedStates = Array.isArray(event.changedStates) ? (event.changedStates as string[]) : []
    const errorStates = Array.isArray(event.errorStates) ? (event.errorStates as string[]) : []
    row.runs += 1
    if (changedStates.length > 0 || Object.values(counts).some((value) => value > 0)) row.changed += 1
    if (errorStates.length > 0) row.errors += 1
    row.changedStates += changedStates.length
    row.droppedEntries += Number(counts.droppedEntries ?? 0)
  }
  const list = [...buckets.values()].sort((a, b) => a.period.localeCompare(b.period))
  const rows: unknown[][] = [['period', 'runs', 'changed', 'errors', 'changedStates', 'droppedEntries'], ...list.map((row) => [row.period, row.runs, row.changed, row.errors, row.changedStates, row.droppedEntries])]
  return {
    name: 'Trends', rows,
    chart: { title: 'Retention audit trend', categories: list.map((row) => row.period), series: [
      { name: 'Runs', values: list.map((row) => row.runs) },
      { name: 'Changed', values: list.map((row) => row.changed) },
      { name: 'Errors', values: list.map((row) => row.errors) },
    ] },
  }
}
function retentionAuditPeriodsTrendSheet(rows: Array<Record<string, unknown>>, periodLabels: string[]): { name: string; rows: unknown[][]; chart: RetentionAuditChart } {
  const totals = periodLabels.map((label, index) => {
    let runs = 0; let changed = 0; let errors = 0
    for (const row of rows) {
      const periods = Array.isArray(row.periods) ? row.periods as Array<Record<string, unknown>> : []
      const p = periods[index]
      if (!p) continue
      runs += Number(p.runs ?? 0); changed += Number(p.changed ?? 0); errors += Number(p.errors ?? 0)
    }
    return { label, runs, changed, errors }
  })
  const sheetRows: unknown[][] = [['period', 'runs', 'changed', 'errors'], ...totals.map((row) => [row.label, row.runs, row.changed, row.errors])]
  return {
    name: 'Trends', rows: sheetRows,
    chart: { title: 'Retention audit multi-period trend', categories: totals.map((row) => row.label), series: [
      { name: 'Runs', values: totals.map((row) => row.runs) },
      { name: 'Changed', values: totals.map((row) => row.changed) },
      { name: 'Errors', values: totals.map((row) => row.errors) },
    ] },
  }
}

// R544: operator annotations on audit events (CRUD, audited), per-actor trend anomalies and signed read-only share links.
const RETENTION_AUDIT_ANNOTATIONS_FILE = 'retention-audit-annotations.json'
const RETENTION_AUDIT_SHARE_LINKS_FILE = 'retention-audit-share-links.json'
async function readRetentionAuditAnnotations(): Promise<{ version: number; annotations: RetentionAuditAnnotation[] }> {
  try {
    const raw = JSON.parse(await readFile(join(stores.config.home, RETENTION_AUDIT_ANNOTATIONS_FILE), 'utf8')) as Record<string, unknown>
    const annotations = Array.isArray(raw.annotations) ? raw.annotations.filter((entry): entry is RetentionAuditAnnotation => Boolean(entry) && typeof entry === 'object' && typeof (entry as Record<string, unknown>).id === 'string' && typeof (entry as Record<string, unknown>).eventId === 'string' && typeof (entry as Record<string, unknown>).note === 'string') : []
    return { version: 1, annotations }
  } catch { return { version: 1, annotations: [] } }
}
async function writeRetentionAuditAnnotations(data: { version: number; annotations: RetentionAuditAnnotation[] }): Promise<void> {
  await writeFileAtomic(join(stores.config.home, RETENTION_AUDIT_ANNOTATIONS_FILE), `${JSON.stringify({ version: 1, annotations: data.annotations.slice(-500) }, null, 2)}\n`, { mode: 0o600 })
}
async function readRetentionAuditShareLinks(): Promise<{ version: number; links: RetentionAuditShareLink[] }> {
  try {
    const raw = JSON.parse(await readFile(join(stores.config.home, RETENTION_AUDIT_SHARE_LINKS_FILE), 'utf8')) as Record<string, unknown>
    const links = Array.isArray(raw.links) ? raw.links.filter((entry): entry is RetentionAuditShareLink => Boolean(entry) && typeof entry === 'object' && typeof (entry as Record<string, unknown>).token === 'string') : []
    return { version: 1, links }
  } catch { return { version: 1, links: [] } }
}
async function writeRetentionAuditShareLinks(data: { version: number; links: RetentionAuditShareLink[] }): Promise<void> {
  await writeFileAtomic(join(stores.config.home, RETENTION_AUDIT_SHARE_LINKS_FILE), `${JSON.stringify({ version: 1, links: data.links.slice(-500) }, null, 2)}\n`, { mode: 0o600 })
}
function retentionAuditShareSecret(): Buffer {
  return createHash('sha256').update(`mcp-aio-retention-audit-share:${stores.config.uiToken ?? 'local'}:${stores.config.home}`).digest()
}
function retentionAuditShareToken(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = createHmac('sha256', retentionAuditShareSecret()).update(body).digest('base64url')
  return `${body}.${sig}`
}
function verifyRetentionAuditShareToken(token: string): { ok: true; payload: Record<string, unknown> } | { ok: false; code: string } {
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TOKEN' }
  const expected = createHmac('sha256', retentionAuditShareSecret()).update(parts[0]).digest('base64url')
  const left = Buffer.from(parts[1], 'utf8'); const right = Buffer.from(expected, 'utf8')
  if (left.length !== right.length || !timingSafeEqual(left, right)) return { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TOKEN' }
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as Record<string, unknown>
    if (!payload || typeof payload !== 'object' || typeof payload.viewId !== 'string' || typeof payload.exp !== 'number') return { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TOKEN' }
    return { ok: true, payload }
  } catch { return { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TOKEN' } }
}
function retentionAuditAnomaliesFromEvents(events: Array<{ ts: string; data: Record<string, unknown> }>, options: { fromMs: number; toMs: number; actorFilter?: string | null; windowHours?: number; minCount?: number }): Record<string, unknown> {
  const windowHours = Math.max(1, Math.min(168, Math.trunc(options.windowHours ?? 24)))
  const bucketMs = 3_600_000
  const endBucket = Math.floor(options.toMs / bucketMs) * bucketMs
  const startBucket = endBucket - (windowHours - 1) * bucketMs
  const buckets = new Map<string, Map<number, number>>()
  for (const event of events) {
    const ts = Date.parse(event.ts)
    if (!Number.isFinite(ts) || ts < options.fromMs || ts > options.toMs) continue
    const actor = typeof event.data.actor === 'string' && event.data.actor.trim() ? event.data.actor.trim() : 'operator'
    if (options.actorFilter && actor !== options.actorFilter) continue
    const bucket = Math.floor(ts / bucketMs) * bucketMs
    if (bucket < startBucket || bucket > endBucket) continue
    let series = buckets.get(actor)
    if (!series) { series = new Map(); buckets.set(actor, series) }
    series.set(bucket, (series.get(bucket) ?? 0) + 1)
  }
  const minCount = Math.max(1, Math.trunc(options.minCount ?? 3))
  const actors: Array<Record<string, unknown>> = []
  const anomalies: Array<Record<string, unknown>> = []
  for (const [actor, series] of buckets) {
    const counts: number[] = []
    let total = 0
    for (let bucket = startBucket; bucket <= endBucket; bucket += bucketMs) {
      const count = series.get(bucket) ?? 0
      counts.push(count); total += count
    }
    const mean = counts.length > 0 ? total / counts.length : 0
    const variance = counts.length > 0 ? counts.reduce((sum, value) => sum + (value - mean) ** 2, 0) / counts.length : 0
    const std = Math.sqrt(variance)
    const latestCount = counts[counts.length - 1] ?? 0
    const baselineCounts = counts.slice(0, -1)
    const baselineMean = baselineCounts.length > 0 ? baselineCounts.reduce((sum, value) => sum + value, 0) / baselineCounts.length : 0
    const baselineStd = baselineCounts.length > 0 ? Math.sqrt(baselineCounts.reduce((sum, value) => sum + (value - baselineMean) ** 2, 0) / baselineCounts.length) : 0
    const zScore = baselineStd > 0 ? (latestCount - baselineMean) / baselineStd : latestCount > baselineMean ? latestCount : 0
    const isAnomaly = latestCount >= minCount && latestCount > baselineMean * 2 + 1 && (zScore >= 2 || baselineStd === 0)
    const row = { actor, total, mean: Math.round(mean * 100) / 100, std: Math.round(std * 100) / 100, baselineMean: Math.round(baselineMean * 100) / 100, baselineStd: Math.round(baselineStd * 100) / 100, latestCount, latestBucketAt: new Date(endBucket).toISOString(), bucketHours: 1, windowHours, zScore: Math.round(zScore * 100) / 100, anomaly: isAnomaly, direction: latestCount > baselineMean ? 'spike' : latestCount < baselineMean ? 'drop' : 'flat' }
    actors.push(row)
    if (isAnomaly) anomalies.push(row)
  }
  actors.sort((a, b) => Number(b.latestCount) - Number(a.latestCount) || String(a.actor).localeCompare(String(b.actor)))
  anomalies.sort((a, b) => Number(b.zScore) - Number(a.zScore) || String(a.actor).localeCompare(String(b.actor)))
  return { ok: true, bucket: 'hour', windowHours, from: new Date(startBucket).toISOString(), to: new Date(endBucket + bucketMs - 1).toISOString(), actorCount: actors.length, actors, anomalies, count: anomalies.length }
}

  return { retentionAuditXlsxEscape, retentionAuditCrc32, retentionAuditXlsxColumn, retentionAuditXlsxSheetXml, retentionAuditXlsxChartXml, buildRetentionAuditXlsx, retentionAuditViewPayload, readRetentionAuditViews, writeRetentionAuditViews, retentionAuditChangesByActor, retentionAuditTrendSheet, retentionAuditPeriodsTrendSheet, readRetentionAuditAnnotations, writeRetentionAuditAnnotations, readRetentionAuditShareLinks, writeRetentionAuditShareLinks, retentionAuditShareSecret, retentionAuditShareToken, verifyRetentionAuditShareToken, retentionAuditAnomaliesFromEvents, RETENTION_AUDIT_VIEWS_FILE, RETENTION_AUDIT_VIEWS_MAX, RETENTION_AUDIT_ANNOTATIONS_FILE, RETENTION_AUDIT_SHARE_LINKS_FILE }
}

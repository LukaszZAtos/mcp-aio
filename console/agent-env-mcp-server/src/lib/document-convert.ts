/**
 * R11 capability gaps: local document-to-Markdown conversion with Node
 * built-ins only. Supports PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, EPUB, EML,
 * ICS, HTML, CSV, TSV, JSON and plain text/markdown files.
 */
import { inflateRawSync, inflateSync } from 'node:zlib'

import { readZipEntries, readZipEntryData } from './archive-read.js'

export interface DocConvertResult {
  format: string
  markdown: string
  chars: number
  truncated: boolean
  warnings: string[]
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function stripXmlTags(xml: string): string {
  return decodeXmlEntities(xml.replace(/<[^>]+>/g, ''))
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>').trim()
}

function markdownTable(rows: string[][]): string {
  const cleaned = rows.filter((row) => row.some((cell) => cell.trim().length > 0))
  if (cleaned.length === 0) return ''
  const width = Math.max(...cleaned.map((row) => row.length))
  const pad = (row: string[]): string[] => Array.from({ length: width }, (_v, i) => escapeCell(row[i] ?? ''))
  const header = pad(cleaned[0]!)
  const lines = [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`]
  for (const row of cleaned.slice(1)) lines.push(`| ${pad(row).join(' | ')} |`)
  return lines.join('\n')
}

function htmlToMarkdown(html: string): string {
  let text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|head|svg)\b[\s\S]*?<\/\1>/gi, '')
  text = text.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => {
    return `\n${'#'.repeat(Number(level))} ${stripXmlTags(inner).replace(/\s+/g, ' ').trim()}\n`
  })
  text = text.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    return `\n\`\`\`\n${decodeXmlEntities(inner.replace(/<[^>]+>/g, ''))}\n\`\`\`\n`
  })
  text = text.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => `\`${stripXmlTags(inner)}\``)
  text = text.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _tag: string, inner: string) => `**${stripXmlTags(inner)}**`)
  text = text.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _tag: string, inner: string) => `*${stripXmlTags(inner)}*`)
  text = text.replace(/<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    const label = stripXmlTags(inner).trim()
    return label ? `[${label}](${decodeXmlEntities(href)})` : decodeXmlEntities(href)
  })
  text = text.replace(/<img\b[^>]*alt=["']([^"']*)["'][^>]*>/gi, (_m, alt: string) => `![${decodeXmlEntities(alt)}]()`)
  text = text.replace(/<li\b[^>]*>/gi, '\n- ')
  text = text.replace(/<blockquote\b[^>]*>/gi, '\n> ')
  text = text.replace(/<br\s*\/?>/gi, '\n')
  text = text.replace(/<\/(p|div|section|article|header|footer|blockquote|li|tr)>/gi, '\n')
  text = text.replace(/<[^>]+>/g, '')
  text = decodeXmlEntities(text)
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
    .join('\n')
  return text.replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        field += char
      }
    } else if (char === '"' && field.length === 0) {
      quoted = true
    } else if (char === delimiter) {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function docxParagraphText(xml: string): string {
  const parts: string[] = []
  const token = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g
  for (const match of xml.matchAll(token)) {
    if (match[1] !== undefined) parts.push(decodeXmlEntities(match[1]))
    else if (match[0].startsWith('<w:tab')) parts.push(' ')
    else parts.push('\n')
  }
  return parts.join('').trim()
}

function docxToMarkdown(buffer: Buffer, warnings: string[]): string {
  const entries = readZipEntries(buffer)
  const doc = entries.find((entry) => entry.name === 'word/document.xml')
  if (!doc) throw new Error('DOCX archive has no word/document.xml.')
  const xml = readZipEntryData(buffer, doc, 32 * 1024 * 1024).toString('utf8')
  const bodyMatch = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(xml)
  const body = bodyMatch?.[1] ?? xml
  const blocks: string[] = []
  const token = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g
  for (const match of body.matchAll(token)) {
    const chunk = match[0]
    if (chunk.startsWith('<w:tbl')) {
      const rows: string[][] = []
      const rowToken = /<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g
      for (const rowMatch of chunk.matchAll(rowToken)) {
        const cells: string[] = []
        const cellToken = /<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g
        for (const cellMatch of rowMatch[0].matchAll(cellToken)) {
          const paragraphs = [...cellMatch[0].matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)].map((p) => docxParagraphText(p[0]))
          cells.push(paragraphs.filter(Boolean).join('\n'))
        }
        if (cells.length > 0) rows.push(cells)
      }
      const table = markdownTable(rows)
      if (table) blocks.push(table)
      continue
    }
    if (chunk.startsWith('<w:p')) {
      if (chunk.endsWith('/>')) continue
      const text = docxParagraphText(chunk)
      if (!text) continue
      const style = /<w:pStyle\b[^>]*w:val=["']([^"']+)["']/i.exec(chunk)?.[1] ?? ''
      const heading = /heading\s*(\d)/i.exec(style) ?? /^Heading(\d)$/i.exec(style)
      if (heading) blocks.push(`${'#'.repeat(Math.min(6, Math.max(1, Number(heading[1]))))} ${text}`)
      else if (/^title$/i.test(style)) blocks.push(`# ${text}`)
      else blocks.push(text)
    }
  }
  if (blocks.length === 0) warnings.push('DOCX body contained no readable paragraphs.')
  return blocks.join('\n\n')
}

function columnIndexFromRef(ref: string): number {
  const letters = /^([A-Z]+)/i.exec(ref)?.[1]?.toUpperCase() ?? 'A'
  let index = 0
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64)
  return index - 1
}

function xlsxToMarkdown(buffer: Buffer, warnings: string[]): string {
  const entries = readZipEntries(buffer)
  const byName = new Map(entries.map((entry) => [entry.name, entry]))
  const read = (name: string): string | null => {
    const entry = byName.get(name)
    return entry ? readZipEntryData(buffer, entry, 32 * 1024 * 1024).toString('utf8') : null
  }
  const sharedXml = read('xl/sharedStrings.xml') ?? ''
  const shared: string[] = []
  for (const si of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const parts = [...si[1]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlEntities(m[1]!))
    shared.push(parts.join(''))
  }
  const relsXml = read('xl/_rels/workbook.xml.rels') ?? ''
  const rels = new Map<string, string>()
  for (const rel of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId=["']([^"']+)["']/.exec(rel[0])?.[1]
    const target = /\bTarget=["']([^"']+)["']/.exec(rel[0])?.[1]
    if (id && target) rels.set(id, target.replace(/^\/?xl\//, '').replace(/^\//, ''))
  }
  const workbookXml = read('xl/workbook.xml') ?? ''
  const sheets: Array<{ name: string; path: string }> = []
  for (const sheet of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = /\bname=["']([^"']*)["']/.exec(sheet[0])?.[1] ?? `Sheet ${sheets.length + 1}`
    const relId = /\br:id=["']([^"']+)["']/.exec(sheet[0])?.[1]
    const relTarget = relId ? rels.get(relId) : undefined
    const path = relTarget && byName.has(`xl/${relTarget}`)
      ? `xl/${relTarget}`
      : (relTarget && byName.has(relTarget) ? relTarget : `xl/worksheets/sheet${sheets.length + 1}.xml`)
    sheets.push({ name: decodeXmlEntities(name), path })
  }
  if (sheets.length === 0) {
    const fallback = entries
      .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const entry of fallback) sheets.push({ name: entry.name.replace(/^.*\//, ''), path: entry.name })
  }
  const sections: string[] = []
  for (const sheet of sheets) {
    const xml = read(sheet.path)
    if (!xml) {
      warnings.push(`Sheet "${sheet.name}" XML (${sheet.path}) was not found.`)
      continue
    }
    const rows: string[][] = []
    let rowCount = 0
    for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      if (rowCount >= 500) {
        warnings.push(`Sheet "${sheet.name}" was limited to 500 rows.`)
        break
      }
      const cells: string[] = []
      const cellToken = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
      for (const cellMatch of rowMatch[1]!.matchAll(cellToken)) {
        const attrs = cellMatch[1] ?? ''
        const inner = cellMatch[2] ?? ''
        const ref = /\br=["']([^"']+)["']/.exec(attrs)?.[1] ?? ''
        const type = /\bt=["']([^"']+)["']/.exec(attrs)?.[1] ?? 'n'
        const col = ref ? columnIndexFromRef(ref) : cells.length
        const valueMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? ''
        let value: string
        if (type === 's') value = shared[Number(valueMatch)] ?? ''
        else if (type === 'inlineStr') {
          value = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlEntities(m[1]!)).join('')
        } else if (type === 'b') value = valueMatch === '1' ? 'TRUE' : 'FALSE'
        else value = decodeXmlEntities(valueMatch)
        while (cells.length < col) cells.push('')
        cells[col] = value
      }
      if (cells.some((cell) => cell.trim().length > 0)) {
        rows.push(cells)
        rowCount += 1
      }
    }
    const table = markdownTable(rows)
    sections.push(`## ${sheet.name}\n\n${table || '_(empty sheet)_'}`)
  }
  if (sections.length === 0) throw new Error('XLSX archive contains no worksheets.')
  return sections.join('\n\n')
}

function pptxToMarkdown(buffer: Buffer, warnings: string[]): string {
  const entries = readZipEntries(buffer)
  const slides = entries
    .map((entry) => ({ entry, match: /^ppt\/slides\/slide(\d+)\.xml$/.exec(entry.name) }))
    .filter((item): item is { entry: (typeof entries)[number]; match: RegExpExecArray } => item.match !== null)
    .sort((a, b) => Number(a.match[1]) - Number(b.match[1]))
  if (slides.length === 0) throw new Error('PPTX archive contains no slides.')
  const sections = slides.map(({ entry, match }) => {
    const xml = readZipEntryData(buffer, entry, 16 * 1024 * 1024).toString('utf8')
    const lines: string[] = []
    for (const paragraph of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
      const text = [...paragraph[1]!.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)]
        .map((item) => decodeXmlEntities(item[1]!))
        .join('')
        .trim()
      if (text) lines.push(text)
    }
    return `## Slide ${match[1]}\n\n${lines.length > 0 ? lines.join('\n\n') : '_(no text)_'}`
  })
  if (sections.every((section) => section.endsWith('_(no text)_'))) {
    warnings.push('PPTX slides contain no text (images or scanned content are not converted).')
  }
  return sections.join('\n\n')
}

function decodePdfString(raw: string): string {
  const out: number[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const char = raw[i]!
    if (char !== '\\') {
      out.push(char.charCodeAt(0))
      continue
    }
    const next = raw[i + 1]
    if (next === undefined) break
    if (next === 'n') { out.push(10); i += 1 }
    else if (next === 'r') { out.push(13); i += 1 }
    else if (next === 't') { out.push(9); i += 1 }
    else if (next === 'b') { out.push(8); i += 1 }
    else if (next === 'f') { out.push(12); i += 1 }
    else if (next === '(' || next === ')' || next === '\\') { out.push(next.charCodeAt(0)); i += 1 }
    else if (/[0-7]/.test(next)) {
      let octal = next
      let j = i + 2
      while (j < raw.length && octal.length < 3 && /[0-7]/.test(raw[j]!)) {
        octal += raw[j]
        j += 1
      }
      out.push(Number.parseInt(octal, 8))
      i = j - 1
    } else {
      out.push(next.charCodeAt(0))
      i += 1
    }
  }
  return Buffer.from(out).toString('latin1')
}

function pdfContentText(content: string): string {
  const chunks: string[] = []
  for (const block of content.matchAll(/BT\b([\s\S]*?)ET\b/g)) {
    const body = block[1]!
    let line = ''
    const token = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|T\*|Td|TD|Tj|TJ|'|"/g
    for (const match of body.matchAll(token)) {
      const item = match[0]
      if (item.startsWith('(')) {
        line += decodePdfString(item.slice(1, -1))
      } else if (item.startsWith('<') && item !== '<>') {
        const hex = item.slice(1, -1).replace(/\s+/g, '')
        const padded = hex.length % 2 === 1 ? `${hex}0` : hex
        line += Buffer.from(padded, 'hex').toString('latin1')
      } else if (item === 'Td' || item === 'TD' || item === 'T*' || item === "'" || item === '"') {
        if (line.trim()) chunks.push(line.trim())
        line = ''
      }
    }
    if (line.trim()) chunks.push(line.trim())
  }
  return chunks.join('\n')
}

function pdfToMarkdown(buffer: Buffer, warnings: string[]): string {
  const latin = buffer.toString('latin1')
  if (!latin.startsWith('%PDF-')) throw new Error('Not a PDF file (missing %PDF- header).')
  if (/\/Encrypt\b/.test(latin)) warnings.push('PDF is encrypted; text extraction may be empty or incomplete.')
  const streams: string[] = []
  const streamRe = /stream\r?\n([\s\S]*?)endstream/g
  for (const match of latin.matchAll(streamRe)) {
    const start = match.index ?? 0
    const dict = latin.slice(Math.max(0, start - 400), start)
    const raw = Buffer.from(match[1]!, 'latin1')
    let decoded: Buffer = raw
    if (/\/FlateDecode\b/.test(dict)) {
      try {
        decoded = inflateSync(raw, { maxOutputLength: 16 * 1024 * 1024 })
      } catch {
        try {
          decoded = inflateRawSync(raw, { maxOutputLength: 16 * 1024 * 1024 })
        } catch {
          continue
        }
      }
    }
    if (/\bBT\b/.test(decoded.toString('latin1'))) streams.push(pdfContentText(decoded.toString('latin1')))
  }
  const text = streams.filter(Boolean).join('\n\n').trim()
  if (!text) {
    warnings.push('No selectable text was found in this PDF. It may be scanned or use font encodings that need OCR; no OCR is available.')
  }
  return text
}

function odfCellText(xml: string): string {
  const parts: string[] = []
  for (const p of xml.matchAll(/<text:(?:p|h)\b[^>]*>([\s\S]*?)<\/text:(?:p|h)>/g)) {
    const t = stripXmlTags(p[1]!).replace(/\s+/g, ' ').trim()
    if (t) parts.push(t)
  }
  return parts.join('\n')
}

function odfTableToMarkdown(tableXml: string, maxRows = 500): { rows: string[][]; truncated: boolean } {
  const rows: string[][] = []
  let truncated = false
  for (const rowMatch of tableXml.matchAll(/<table:table-row\b[^>]*>([\s\S]*?)<\/table:table-row>/g)) {
    if (rows.length >= maxRows) {
      truncated = true
      break
    }
    const cells: string[] = []
    const cellRe = /<table:table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:table-cell>)/g
    for (const cellMatch of rowMatch[1]!.matchAll(cellRe)) {
      const attrs = cellMatch[1] ?? ''
      const inner = cellMatch[2] ?? ''
      const repeatRaw = /table:number-columns-repeated=["'](\d+)["']/.exec(attrs)?.[1]
      const repeat = Math.min(50, Math.max(1, repeatRaw ? Number.parseInt(repeatRaw, 10) : 1))
      const text = inner ? odfCellText(inner) : ''
      if (!text && repeat > 20) {
        // Avoid trailing huge empty repeated cells in ODS sheets.
        break
      }
      for (let r = 0; r < repeat; r += 1) {
        if (cells.length >= 50) break
        cells.push(text)
      }
    }
    while (cells.length > 0 && !cells[cells.length - 1]!.trim()) cells.pop()
    if (cells.some((c) => c.trim().length > 0)) rows.push(cells)
  }
  return { rows, truncated }
}

function odtToMarkdown(buffer: Buffer, warnings: string[]): string {
  const entries = readZipEntries(buffer)
  const content = entries.find((entry) => entry.name === 'content.xml')
  if (!content) throw new Error('ODT archive has no content.xml.')
  const xml = readZipEntryData(buffer, content, 32 * 1024 * 1024).toString('utf8')
  const bodyMatch = /<office:text\b[^>]*>([\s\S]*)<\/office:text>/.exec(xml)
  const body = bodyMatch?.[1] ?? xml
  const blocks: string[] = []
  const token = /<table:table\b[^>]*>[\s\S]*?<\/table:table>|<text:h\b[^>]*>[\s\S]*?<\/text:h>|<text:p\b[^>]*>[\s\S]*?<\/text:p>/g
  for (const match of body.matchAll(token)) {
    const chunk = match[0]
    if (chunk.startsWith('<table:table')) {
      const { rows, truncated } = odfTableToMarkdown(chunk)
      if (truncated) warnings.push('ODT table was limited to 500 rows.')
      const tbl = markdownTable(rows)
      if (tbl) blocks.push(tbl)
      continue
    }
    if (chunk.startsWith('<text:h')) {
      const levelRaw = /text:outline-level=["'](\d+)["']/.exec(chunk)?.[1]
      const level = Math.min(6, Math.max(1, levelRaw ? Number.parseInt(levelRaw, 10) : 1))
      const text = stripXmlTags(chunk).replace(/\s+/g, ' ').trim()
      if (text) blocks.push(`${'#'.repeat(level)} ${text}`)
      continue
    }
    const text = stripXmlTags(chunk).replace(/\s+/g, ' ').trim()
    if (text) blocks.push(text)
  }
  if (blocks.length === 0) warnings.push('ODT body contained no readable paragraphs.')
  return blocks.join('\n\n')
}

function odsToMarkdown(buffer: Buffer, warnings: string[]): string {
  const entries = readZipEntries(buffer)
  const content = entries.find((entry) => entry.name === 'content.xml')
  if (!content) throw new Error('ODS archive has no content.xml.')
  const xml = readZipEntryData(buffer, content, 32 * 1024 * 1024).toString('utf8')
  const sections: string[] = []
  let sheetIdx = 0
  for (const tblMatch of xml.matchAll(/<table:table\b([^>]*)>([\s\S]*?)<\/table:table>/g)) {
    sheetIdx += 1
    const rawName = /table:name=["']([^"']*)["']/.exec(tblMatch[1] ?? '')?.[1] ?? `Sheet ${sheetIdx}`
    const name = decodeXmlEntities(rawName)
    const { rows, truncated } = odfTableToMarkdown(tblMatch[0], 500)
    if (truncated) warnings.push(`Sheet "${name}" was limited to 500 rows.`)
    const table = markdownTable(rows)
    sections.push(`## ${name}\n\n${table || '_(empty sheet)_'}`)
  }
  if (sections.length === 0) warnings.push('ODS archive contained no tables.')
  return sections.join('\n\n')
}

function odpToMarkdown(buffer: Buffer, warnings: string[]): string {
  const entries = readZipEntries(buffer)
  const content = entries.find((entry) => entry.name === 'content.xml')
  if (!content) throw new Error('ODP archive has no content.xml.')
  const xml = readZipEntryData(buffer, content, 32 * 1024 * 1024).toString('utf8')
  const sections: string[] = []
  let slideIdx = 0
  for (const pageMatch of xml.matchAll(/<draw:page\b([^>]*)>([\s\S]*?)<\/draw:page>/g)) {
    slideIdx += 1
    const nameRaw = /draw:name=["']([^"']*)["']/.exec(pageMatch[1] ?? '')?.[1]
    const label = nameRaw ? ` (${decodeXmlEntities(nameRaw)})` : ''
    const lines: string[] = []
    for (const block of pageMatch[2]!.matchAll(/<text:(?:h|p)\b[^>]*>([\s\S]*?)<\/text:(?:h|p)>/g)) {
      const text = stripXmlTags(block[1]!).replace(/\s+/g, ' ').trim()
      if (text) lines.push(text)
    }
    sections.push(`## Slide ${slideIdx}${label}\n\n${lines.length > 0 ? lines.join('\n\n') : '_(no text)_'}`)
  }
  if (sections.length === 0) warnings.push('ODP archive contained no slides.')
  return sections.join('\n\n')
}

function normalizeZipPath(baseDir: string, href: string): string {
  const cleanHref = decodeURIComponent(href.split('#')[0]!.split('?')[0]!).replace(/\\/g, '/')
  const joined = baseDir && !cleanHref.startsWith('/') ? `${baseDir}/${cleanHref}` : cleanHref.replace(/^\/+/, '')
  const out: string[] = []
  for (const part of joined.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

function epubToMarkdown(buffer: Buffer, warnings: string[]): string {
  const entries = readZipEntries(buffer)
  const byName = new Map(entries.map((e) => [e.name, e]))
  const containerEntry = byName.get('META-INF/container.xml')
  let opfPath: string | null = null
  if (containerEntry) {
    const containerXml = readZipEntryData(buffer, containerEntry, 1024 * 1024).toString('utf8')
    opfPath = /full-path=["']([^"']+)["']/.exec(containerXml)?.[1] ?? null
  }
  if (!opfPath) {
    const fallbackOpf = entries.find((e) => /\.opf$/i.test(e.name))
    if (fallbackOpf) {
      opfPath = fallbackOpf.name
      warnings.push('EPUB container.xml missing full-path; fell back to first OPF file.')
    }
  }
  if (!opfPath || !byName.has(opfPath)) {
    throw new Error('EPUB archive has no readable OPF package file.')
  }
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : ''
  const opfXml = readZipEntryData(buffer, byName.get(opfPath)!, 4 * 1024 * 1024).toString('utf8')
  const manifest = new Map<string, string>()
  for (const item of opfXml.matchAll(/<item\b([^>]*?)\/?>/gi)) {
    const attrs = item[1] ?? ''
    const id = /\bid=["']([^"']+)["']/i.exec(attrs)?.[1]
    const href = /\bhref=["']([^"']+)["']/i.exec(attrs)?.[1]
    if (id && href) manifest.set(id, href)
  }
  const spineHrefs: string[] = []
  for (const ref of opfXml.matchAll(/<itemref\b([^>]*?)\/?>/gi)) {
    const idref = /\bidref=["']([^"']+)["']/i.exec(ref[1] ?? '')?.[1]
    const href = idref ? manifest.get(idref) : undefined
    if (href) spineHrefs.push(href)
  }
  const chapters = spineHrefs.length > 0 ? spineHrefs : [...manifest.values()].filter((h) => /\.(x?html?|htm)$/i.test(h))
  const maxChapters = 50
  if (chapters.length > maxChapters) warnings.push(`EPUB was limited to the first ${maxChapters} chapters.`)
  const sections: string[] = []
  for (const href of chapters.slice(0, maxChapters)) {
    const zipPath = normalizeZipPath(opfDir, href)
    const entry = byName.get(zipPath)
    if (!entry) continue
    const html = readZipEntryData(buffer, entry, 8 * 1024 * 1024).toString('utf8')
    const md = htmlToMarkdown(html).trim()
    if (md) sections.push(md)
  }
  if (sections.length === 0) warnings.push('EPUB contained no readable XHTML chapters.')
  return sections.join('\n\n---\n\n')
}

function decodeQuotedPrintable(input: string): string {
  const unfolded = input.replace(/=\r?\n/g, '')
  const bytes: number[] = []
  for (let i = 0; i < unfolded.length; i += 1) {
    const ch = unfolded[i]!
    if (ch === '=' && i + 2 < unfolded.length && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(unfolded.slice(i + 1, i + 3), 16))
      i += 2
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff)
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

function parseMimeHeaders(rawHeaders: string): Map<string, string> {
  const unfolded = rawHeaders.replace(/\r?\n[ \t]+/g, ' ')
  const map = new Map<string, string>()
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim().toLowerCase()
    const val = line.slice(idx + 1).trim()
    if (!map.has(key)) map.set(key, val)
  }
  return map
}

function decodeMimeBody(body: string, transferEncoding: string): string {
  const enc = transferEncoding.trim().toLowerCase()
  if (enc === 'quoted-printable') return decodeQuotedPrintable(body)
  if (enc === 'base64') {
    try {
      return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8')
    } catch {
      return body
    }
  }
  return body
}

function extractEmlPart(rawContentType: string, rawEncoding: string, body: string): string {
  const ct = rawContentType.toLowerCase()
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(rawContentType)
  if (ct.includes('multipart/') && boundaryMatch) {
    const boundary = boundaryMatch[1] ?? boundaryMatch[2]!
    const parts = body.split(`--${boundary}`).slice(1)
    let plainText = ''
    let htmlFallback = ''
    for (const part of parts) {
      if (part.trimStart().startsWith('--')) break
      const trimmed = part.replace(/^\r?\n/, '')
      const sep = /\r?\n\r?\n/.exec(trimmed)
      if (!sep) continue
      const pHeaders = parseMimeHeaders(trimmed.slice(0, sep.index))
      const pBody = trimmed.slice(sep.index + sep[0].length).replace(/\r?\n$/, '')
      const pCt = pHeaders.get('content-type') ?? 'text/plain'
      const pEnc = pHeaders.get('content-transfer-encoding') ?? ''
      const pCtLower = pCt.toLowerCase()
      if (pCtLower.includes('multipart/')) {
        const nested = extractEmlPart(pCt, pEnc, pBody)
        if (nested && !plainText) plainText = nested
      } else if (pCtLower.includes('text/plain') && !plainText) {
        plainText = decodeMimeBody(pBody, pEnc).trim()
      } else if (pCtLower.includes('text/html') && !htmlFallback) {
        htmlFallback = htmlToMarkdown(decodeMimeBody(pBody, pEnc)).trim()
      }
    }
    return plainText || htmlFallback
  }
  const decoded = decodeMimeBody(body, rawEncoding)
  return ct.includes('text/html') ? htmlToMarkdown(decoded).trim() : decoded.trim()
}

function emlToMarkdown(buffer: Buffer, warnings: string[]): string {
  const raw = buffer.toString('utf8').replace(/^\uFEFF/, '')
  const sep = /\r?\n\r?\n/.exec(raw)
  if (!sep) {
    warnings.push('EML file has no header/body separator; returning raw content.')
    return raw.trim()
  }
  const headers = parseMimeHeaders(raw.slice(0, sep.index))
  const body = raw.slice(sep.index + sep[0].length)
  const subject = headers.get('subject') || '(no subject)'
  const meta: string[] = []
  if (headers.get('from')) meta.push(`- **From:** ${headers.get('from')}`)
  if (headers.get('to')) meta.push(`- **To:** ${headers.get('to')}`)
  if (headers.get('date')) meta.push(`- **Date:** ${headers.get('date')}`)
  const extracted = extractEmlPart(
    headers.get('content-type') ?? 'text/plain',
    headers.get('content-transfer-encoding') ?? '',
    body,
  )
  const out = [`# ${subject}`]
  if (meta.length > 0) out.push(meta.join('\n'))
  out.push(extracted || '_(empty body)_')
  return out.join('\n\n')
}

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim()
}

function icsToMarkdown(buffer: Buffer, warnings: string[]): string {
  const unfolded = buffer
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r?\n[ \t]/g, '')
  const lines = unfolded.split(/\r?\n/)
  const blocks: string[] = []
  let kind: 'EVENT' | 'TODO' | null = null
  let fields = new Map<string, string>()
  const maxItems = 200
  let truncated = false

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT' || line === 'BEGIN:VTODO') {
      kind = line === 'BEGIN:VEVENT' ? 'EVENT' : 'TODO'
      fields = new Map()
      continue
    }
    if (line === 'END:VEVENT' || line === 'END:VTODO') {
      if (kind) {
        if (blocks.length >= maxItems) {
          truncated = true
        } else {
          const summary = fields.get('SUMMARY') || `(untitled ${kind.toLowerCase()})`
          const meta: string[] = [`- **Type:** ${kind}`]
          if (fields.get('DTSTART')) meta.push(`- **Start:** ${fields.get('DTSTART')}`)
          if (fields.get('DTEND')) meta.push(`- **End:** ${fields.get('DTEND')}`)
          if (fields.get('DUE')) meta.push(`- **Due:** ${fields.get('DUE')}`)
          if (fields.get('LOCATION')) meta.push(`- **Location:** ${fields.get('LOCATION')}`)
          if (fields.get('STATUS')) meta.push(`- **Status:** ${fields.get('STATUS')}`)
          const desc = fields.get('DESCRIPTION')
          const parts = [`## ${summary}`, meta.join('\n')]
          if (desc) parts.push(desc)
          blocks.push(parts.join('\n\n'))
        }
      }
      kind = null
      continue
    }
    if (!kind) continue
    const colonIdx = line.indexOf(':')
    if (colonIdx <= 0) continue
    const key = line.slice(0, colonIdx).split(';')[0]!.toUpperCase()
    const val = unescapeIcsText(line.slice(colonIdx + 1))
    if (!fields.has(key)) fields.set(key, val)
  }

  if (truncated) warnings.push(`ICS calendar was limited to the first ${maxItems} items.`)
  if (blocks.length === 0) warnings.push('ICS file contained no VEVENT or VTODO items.')
  return blocks.join('\n\n')
}

function jsonlToMarkdown(text: string, warnings: string[]): string {
  const maxLines = 200
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length > maxLines) warnings.push(`JSONL output was limited to the first ${maxLines} records.`)
  const parsed: unknown[] = []
  let invalidCount = 0
  for (const line of lines.slice(0, maxLines)) {
    try {
      parsed.push(JSON.parse(line))
    } catch {
      invalidCount += 1
    }
  }
  if (invalidCount > 0) warnings.push(`${invalidCount} malformed JSONL line(s) could not be parsed.`)
  if (parsed.length === 0) return ''

  const allFlatObjects = parsed.every((item) => item !== null && typeof item === 'object' && !Array.isArray(item))
  if (allFlatObjects) {
    const keys: string[] = []
    for (const item of parsed as Array<Record<string, unknown>>) {
      for (const k of Object.keys(item)) {
        if (!keys.includes(k)) keys.push(k)
      }
    }
    if (keys.length > 0 && keys.length <= 12) {
      const rows = [keys]
      for (const item of parsed as Array<Record<string, unknown>>) {
        rows.push(keys.map((k) => {
          const v = item[k]
          if (v === null || v === undefined) return ''
          return typeof v === 'object' ? JSON.stringify(v) : String(v)
        }))
      }
      return markdownTable(rows)
    }
  }
  return parsed.map((item) => `\`\`\`json\n${JSON.stringify(item, null, 2)}\n\`\`\``).join('\n\n')
}

function svgToMarkdown(svg: string, warnings: string[]): string {
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(svg)?.[1]
  const desc = /<desc\b[^>]*>([\s\S]*?)<\/desc>/i.exec(svg)?.[1]
  const rootTag = /<svg\b([^>]*)>/i.exec(svg)?.[1] ?? ''
  const width = /\bwidth=["']([^"']+)["']/i.exec(rootTag)?.[1] ?? null
  const height = /\bheight=["']([^"']+)["']/i.exec(rootTag)?.[1] ?? null
  const viewBox = /\bviewBox=["']([^"']+)["']/i.exec(rootTag)?.[1] ?? null

  const parts: string[] = []
  parts.push(`# ${title ? stripXmlTags(title).trim() : 'SVG Graphic'}`)
  const meta: string[] = []
  if (width) meta.push(`- **Width:** ${width}`)
  if (height) meta.push(`- **Height:** ${height}`)
  if (viewBox) meta.push(`- **ViewBox:** ${viewBox}`)
  if (meta.length > 0) parts.push(meta.join('\n'))
  if (desc) parts.push(stripXmlTags(desc).trim())

  const textNodes: string[] = []
  for (const m of svg.matchAll(/<(?:text|tspan)\b[^>]*>([\s\S]*?)<\/(?:text|tspan)>/gi)) {
    if (textNodes.length >= 200) {
      warnings.push('SVG text extraction was limited to 200 nodes.')
      break
    }
    const clean = stripXmlTags(m[1]!).replace(/\s+/g, ' ').trim()
    if (clean) textNodes.push(clean)
  }
  if (textNodes.length > 0) {
    parts.push(`## Text\n\n${textNodes.map((t) => `- ${t}`).join('\n')}`)
  }
  return parts.join('\n\n')
}

export function convertDocument(
  path: string,
  buffer: Buffer,
  options: { maxChars?: number } = {},
): DocConvertResult {
  const maxChars = Math.max(200, Math.min(options.maxChars ?? 200_000, 2_000_000))
  const warnings: string[] = []
  const lower = path.toLowerCase()
  let format = 'text'
  let markdown = ''

  if (lower.endsWith('.pdf')) {
    format = 'pdf'
    markdown = pdfToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.docx')) {
    format = 'docx'
    markdown = docxToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.xlsx')) {
    format = 'xlsx'
    markdown = xlsxToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.pptx')) {
    format = 'pptx'
    markdown = pptxToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.odt')) {
    format = 'odt'
    markdown = odtToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.ods')) {
    format = 'ods'
    markdown = odsToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.odp')) {
    format = 'odp'
    markdown = odpToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.epub')) {
    format = 'epub'
    markdown = epubToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.eml')) {
    format = 'eml'
    markdown = emlToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.ics')) {
    format = 'ics'
    markdown = icsToMarkdown(buffer, warnings)
  } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    format = 'html'
    markdown = htmlToMarkdown(buffer.toString('utf8'))
  } else if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
    const delimiter = lower.endsWith('.tsv') ? '\t' : ','
    format = delimiter === '\t' ? 'tsv' : 'csv'
    const rows = parseDelimited(buffer.toString('utf8'), delimiter)
    if (rows.length > 500) warnings.push('Table was limited to the first 500 rows.')
    markdown = markdownTable(rows.slice(0, 500))
  } else if (lower.endsWith('.json')) {
    format = 'json'
    try {
      markdown = `\`\`\`json\n${JSON.stringify(JSON.parse(buffer.toString('utf8')), null, 2)}\n\`\`\``
    } catch {
      warnings.push('JSON did not parse; returning the raw text in a code block.')
      markdown = `\`\`\`json\n${buffer.toString('utf8')}\n\`\`\``
    }
  } else if (lower.endsWith('.jsonl') || lower.endsWith('.ndjson')) {
    format = 'jsonl'
    markdown = jsonlToMarkdown(buffer.toString('utf8'), warnings)
  } else if (lower.endsWith('.svg')) {
    format = 'svg'
    markdown = svgToMarkdown(buffer.toString('utf8'), warnings)
  } else if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    format = 'markdown'
    markdown = buffer.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim()
  } else if (/\.(txt|log|xml|ya?ml|toml|ini|conf|sql|ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|c|cpp|h|css|sh)$/i.test(lower)) {
    format = 'text'
    markdown = buffer.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim()
  } else {
    const head = buffer.subarray(0, 8)
    if (head.subarray(0, 5).toString('latin1') === '%PDF-') {
      format = 'pdf'
      markdown = pdfToMarkdown(buffer, warnings)
    } else if (head.length >= 4 && head.readUInt32LE(0) === 0x04034b50) {
      throw new Error(`Unsupported file type for "${path}". Use archive_read for ZIP archives, or pass a PDF, DOCX, XLSX, PPTX, HTML, CSV, TSV, JSON or text file.`)
    } else {
      throw new Error(`Unsupported file type for "${path}". Supported: PDF, DOCX, XLSX, PPTX, HTML, CSV, TSV, JSON and plain text. Read plain source with fs_read.`)
    }
  }

  const truncated = markdown.length > maxChars
  if (truncated) {
    markdown = markdown.slice(0, maxChars)
    warnings.push(`Output was cut at ${maxChars} characters.`)
  }
  return { format, markdown, chars: markdown.length, truncated, warnings }
}

/**
 * R11 capability gaps: local document-to-Markdown conversion with Node
 * built-ins only. Supports PDF, DOCX, XLSX, PPTX, HTML, CSV, TSV, JSON and
 * plain text/markdown files.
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

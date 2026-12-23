/**
 * Stage 10 tests: ODT, ODS, ODP, EPUB, EML, ICS document conversion and
 * document-aware `RagStore.indexWorkspace()`.
 *
 * Run from console/:
 *   npx tsx tests/extended-docs-and-rag.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import { convertDocument } from '../agent-env-mcp-server/src/lib/document-convert.js'
import { RagStore } from '../agent-env-mcp-server/src/store/rag.js'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function makeZip(files: Array<{ name: string; data: string | Buffer }>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const raw = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8')
    const crc = crc32(raw)
    const name = Buffer.from(file.name, 'utf8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(raw.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, raw)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(raw.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += 30 + name.length + raw.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, eocd])
}

async function run(): Promise<void> {
  // ODT
  const odtBuf = makeZip([
    {
      name: 'content.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content><office:body><office:text>
  <text:h text:outline-level="1">Architecture Handbook</text:h>
  <text:p>This document explains the odtquantum pipeline.</text:p>
  <table:table>
    <table:table-row><table:table-cell><text:p>Component</text:p></table:table-cell><table:table-cell><text:p>Status</text:p></table:table-cell></table:table-row>
    <table:table-row><table:table-cell><text:p>Parser</text:p></table:table-cell><table:table-cell><text:p>Ready</text:p></table:table-cell></table:table-row>
  </table:table>
</office:text></office:body></office:document-content>`,
    },
  ])
  const odt = convertDocument('notes.odt', odtBuf)
  assert.equal(odt.format, 'odt')
  assert.match(odt.markdown, /# Architecture Handbook/)
  assert.match(odt.markdown, /odtquantum pipeline/)
  assert.match(odt.markdown, /\| Component \| Status \|/)

  // ODS
  const odsBuf = makeZip([
    {
      name: 'content.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content><office:body><office:spreadsheet>
  <table:table table:name="Metrics">
    <table:table-row><table:table-cell><text:p>Key</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"><text:p>Val</text:p></table:table-cell></table:table-row>
    <table:table-row><table:table-cell><text:p>Latency</text:p></table:table-cell><table:table-cell><text:p>12ms</text:p></table:table-cell><table:table-cell><text:p>18ms</text:p></table:table-cell></table:table-row>
  </table:table>
</office:spreadsheet></office:body></office:document-content>`,
    },
  ])
  const ods = convertDocument('sheet.ods', odsBuf)
  assert.equal(ods.format, 'ods')
  assert.match(ods.markdown, /## Metrics/)
  assert.match(ods.markdown, /\| Key \| Val \| Val \|/)
  assert.match(ods.markdown, /\| Latency \| 12ms \| 18ms \|/)

  // ODP
  const odpBuf = makeZip([
    {
      name: 'content.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content><office:body><office:presentation>
  <draw:page draw:name="Intro"><draw:frame><text:p>Welcome Deck</text:p></draw:frame></draw:page>
  <draw:page draw:name="Roadmap"><draw:frame><text:p>Wave 3 Launch</text:p></draw:frame></draw:page>
</office:presentation></office:body></office:document-content>`,
    },
  ])
  const odp = convertDocument('deck.odp', odpBuf)
  assert.equal(odp.format, 'odp')
  assert.match(odp.markdown, /## Slide 1 \(Intro\)/)
  assert.match(odp.markdown, /Wave 3 Launch/)

  // EPUB
  const epubBuf = makeZip([
    {
      name: 'META-INF/container.xml',
      data: `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
    },
    {
      name: 'OEBPS/content.opf',
      data: `<package>
  <manifest>
    <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="ch1"/><itemref idref="ch2"/></spine>
</package>`,
    },
    {
      name: 'OEBPS/text/ch1.xhtml',
      data: `<html><body><h1>Chapter One</h1><p>First chapter epub content.</p></body></html>`,
    },
    {
      name: 'OEBPS/text/ch2.xhtml',
      data: `<html><body><h2>Chapter Two</h2><p>Second chapter epub content.</p></body></html>`,
    },
  ])
  const epub = convertDocument('book.epub', epubBuf)
  assert.equal(epub.format, 'epub')
  assert.match(epub.markdown, /# Chapter One/)
  assert.match(epub.markdown, /Second chapter epub content\./)

  // EML (multipart + quoted-printable)
  const emlRaw = [
    'From: alice@example.com',
    'To: bob@example.com',
    'Subject: Release Plan',
    'Date: Wed, 23 Dec 2026 10:00:00 +0100',
    'Content-Type: multipart/alternative; boundary="bnd42"',
    '',
    '--bnd42',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'Deploy token: emlalpha=3Dready',
    'Line break =\r\njoined smoothly.',
    '--bnd42',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<p>HTML fallback</p>',
    '--bnd42--',
    '',
  ].join('\r\n')
  const eml = convertDocument('notice.eml', Buffer.from(emlRaw, 'utf8'))
  assert.equal(eml.format, 'eml')
  assert.match(eml.markdown, /# Release Plan/)
  assert.match(eml.markdown, /\*\*From:\*\* alice@example\.com/)
  assert.match(eml.markdown, /emlalpha=ready/)
  assert.match(eml.markdown, /Line break joined smoothly\./)

  // Malformed EML without separator must not crash
  const badEml = convertDocument('broken.eml', Buffer.from('just raw text', 'utf8'))
  assert.equal(badEml.format, 'eml')
  assert.equal(badEml.markdown, 'just raw text')
  assert.ok(badEml.warnings.length > 0)

  // ICS (VEVENT + VTODO + line folding)
  const icsRaw = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'SUMMARY:Wave 3 Sync',
    'DTSTART:20261223T120000Z',
    'DTEND:20261223T130000Z',
    'LOCATION:HQ Room 1',
    'DESCRIPTION:Discuss icsomega roll',
    ' out\\, notes\\; and next steps.',
    'END:VEVENT',
    'BEGIN:VTODO',
    'SUMMARY:Ship Docs',
    'DUE:20261224T090000Z',
    'STATUS:NEEDS-ACTION',
    'END:VTODO',
    'END:VCALENDAR',
  ].join('\r\n')
  const ics = convertDocument('calendar.ics', Buffer.from(icsRaw, 'utf8'))
  assert.equal(ics.format, 'ics')
  assert.match(ics.markdown, /## Wave 3 Sync/)
  assert.match(ics.markdown, /icsomega rollout, notes; and next steps\./)
  assert.match(ics.markdown, /## Ship Docs/)
  assert.match(ics.markdown, /\*\*Type:\*\* TODO/)

  // Document-aware RagStore.indexWorkspace()
  const root = await mkdtemp(join(tmpdir(), 'mcp-aio-stage10-'))
  try {
    const home = join(root, 'home')
    const ws = join(root, 'ws')
    await (await import('node:fs/promises')).mkdir(home, { recursive: true })
    await (await import('node:fs/promises')).mkdir(ws, { recursive: true })
    await writeFile(join(ws, 'arch.odt'), odtBuf)
    await writeFile(join(ws, 'mail.eml'), emlRaw, 'utf8')
    await writeFile(join(ws, 'sched.ics'), icsRaw, 'utf8')
    await writeFile(join(ws, 'readme.md'), '# Workspace\nPlain markdown note.', 'utf8')

    const testCfg: Config = { ...config, home, workspaceDir: ws, sandboxDir: join(root, 'sbx'), extraWorkspaceRoots: [] }
    const rag = new RagStore(join(home, 'rag.json'), testCfg)
    const idx = await rag.indexWorkspace({ collection: 'docs' })
    assert.equal(idx.indexedFiles, 4)
    assert.equal(idx.skippedFiles, 0)

    const odtHit = await rag.search({ query: 'odtquantum', collection: 'docs', limit: 3 })
    assert.ok(odtHit.hits.some((h) => h.sourcePath === 'arch.odt'), 'expected ODT hit')
    const emlHit = await rag.search({ query: 'emlalpha', collection: 'docs', limit: 3 })
    assert.ok(emlHit.hits.some((h) => h.sourcePath === 'mail.eml'), 'expected EML hit')
    const icsHit = await rag.search({ query: 'icsomega', collection: 'docs', limit: 3 })
    assert.ok(icsHit.hits.some((h) => h.sourcePath === 'sched.ics'), 'expected ICS hit')
  } finally {
    await rm(root, { recursive: true, force: true })
  }

  console.log('PASS extended-docs-and-rag tests (ODT, ODS, ODP, EPUB, EML, ICS, document-aware RAG)')
}

await run()

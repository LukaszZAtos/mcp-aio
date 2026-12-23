import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { convertImageToMarkdown, inspectImageBuffer, isSupportedImagePath } from '../agent-env-mcp-server/src/lib/image-ocr.js'

function makePngHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24)
  buf[0] = 0x89; buf[1] = 0x50; buf[2] = 0x4e; buf[3] = 0x47
  buf[4] = 0x0d; buf[5] = 0x0a; buf[6] = 0x1a; buf[7] = 0x0a
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  return buf
}

function makeGifHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(10)
  buf.write('GIF89a', 0, 'ascii')
  buf.writeUInt16LE(width, 6)
  buf.writeUInt16LE(height, 8)
  return buf
}

function makeBmpHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(26)
  buf[0] = 0x42; buf[1] = 0x4d
  buf.writeInt32LE(width, 18)
  buf.writeInt32LE(height, 22)
  return buf
}

function makeJpegHeader(width: number, height: number): Buffer {
  const buf = Buffer.from([
    0xff, 0xd8, // SOI
    0xff, 0xc0, // SOF0
    0x00, 0x11, // length
    0x08,       // precision
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9,
  ])
  return buf
}

async function main() {
  assert.equal(isSupportedImagePath('shot.png'), true)
  assert.equal(isSupportedImagePath('photo.JPEG'), true)
  assert.equal(isSupportedImagePath('readme.md'), false)

  assert.deepEqual(inspectImageBuffer('a.png', makePngHeader(640, 480)), { format: 'png', width: 640, height: 480, bytes: 24 })
  assert.deepEqual(inspectImageBuffer('b.gif', makeGifHeader(320, 200)), { format: 'gif', width: 320, height: 200, bytes: 10 })
  assert.deepEqual(inspectImageBuffer('c.bmp', makeBmpHeader(100, 50)), { format: 'bmp', width: 100, height: 50, bytes: 26 })
  assert.deepEqual(inspectImageBuffer('d.jpg', makeJpegHeader(800, 600)), { format: 'jpeg', width: 800, height: 600, bytes: 23 })

  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-img-ocr-'))
  try {
    const pngPath = join(dir, 'sample.png')
    const pngBuf = makePngHeader(128, 64)
    await writeFile(pngPath, pngBuf)

    // 1. Successful OCR
    const okRes = await convertImageToMarkdown(pngPath, 'sample.png', pngBuf, {
      runOcr: async () => 'Invoice #2026-42 Total: 199 USD',
    })
    assert.equal(okRes.format, 'png')
    assert.match(okRes.markdown, /128x64 px/)
    assert.match(okRes.markdown, /Invoice #2026-42/)
    assert.equal(okRes.warnings.length, 0)

    // 2. Truncation check
    const truncRes = await convertImageToMarkdown(pngPath, 'sample.png', pngBuf, {
      maxChars: 200,
      runOcr: async () => 'A'.repeat(1000),
    })
    assert.equal(truncRes.truncated, true)
    assert.equal(truncRes.chars, 200)

    // 3. ENOENT graceful fallback when tesseract is missing
    const enoentRes = await convertImageToMarkdown(pngPath, 'sample.png', pngBuf, {
      tesseractBin: 'missing-tesseract-bin',
      runOcr: async () => {
        const err = new Error('not found') as NodeJS.ErrnoException
        err.code = 'ENOENT'
        throw err
      },
    })
    assert.equal(enoentRes.format, 'png')
    assert.match(enoentRes.markdown, /128x64 px/)
    assert.ok(enoentRes.warnings.some((w) => /not installed/i.test(w)))

    console.log('PASS doc-image-ocr tests (PNG/GIF/BMP/JPEG headers, OCR, truncation, ENOENT fallback)')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

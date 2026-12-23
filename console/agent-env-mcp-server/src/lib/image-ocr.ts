/**
 * Pure-Node image header inspection (PNG, JPEG, GIF, BMP, WebP, TIFF)
 * plus optional local Tesseract OCR (`shell: false`, timeout 15 s) for `doc_to_markdown`.
 */
import { execFile } from 'node:child_process'
import { extname } from 'node:path'
import { promisify } from 'node:util'

import type { DocConvertResult } from './document-convert.js'

const execFileAsync = promisify(execFile)

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff'])

export interface ImageMetadata {
  format: string
  width: number | null
  height: number | null
  bytes: number
}

export function isSupportedImagePath(filePath: string): boolean {
  return IMAGE_EXTENSIONS.has(extname(filePath).toLowerCase())
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

function parseGifDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 10) return null
  const sig = buf.subarray(0, 6).toString('ascii')
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return null
  return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
}

function parseBmpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 26) return null
  if (buf[0] !== 0x42 || buf[1] !== 0x4d) return null
  const width = buf.readInt32LE(18)
  const height = Math.abs(buf.readInt32LE(22))
  if (width <= 0 || height <= 0) return null
  return { width, height }
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let offset = 2
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = buf[offset + 1]!
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    const length = buf.readUInt16BE(offset + 2)
    if (length < 2) break
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb)) {
      if (offset + 9 <= buf.length) {
        return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) }
      }
      break
    }
    offset += 2 + length
  }
  return null
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WEBP') {
    return null
  }
  const chunk = buf.subarray(12, 16).toString('ascii')
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + buf.readUIntLE(24, 3)
    const height = 1 + buf.readUIntLE(27, 3)
    return { width, height }
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff
    const height = buf.readUInt16LE(28) & 0x3fff
    return { width, height }
  }
  return null
}

export function inspectImageBuffer(filePath: string, buffer: Buffer): ImageMetadata {
  const ext = extname(filePath).toLowerCase()
  let format = ext.replace(/^\./, '') || 'image'
  let dims: { width: number; height: number } | null = null

  if (ext === '.png') {
    format = 'png'
    dims = parsePngDimensions(buffer)
  } else if (ext === '.gif') {
    format = 'gif'
    dims = parseGifDimensions(buffer)
  } else if (ext === '.bmp') {
    format = 'bmp'
    dims = parseBmpDimensions(buffer)
  } else if (ext === '.jpg' || ext === '.jpeg') {
    format = 'jpeg'
    dims = parseJpegDimensions(buffer)
  } else if (ext === '.webp') {
    format = 'webp'
    dims = parseWebpDimensions(buffer)
  } else if (ext === '.tif' || ext === '.tiff') {
    format = 'tiff'
  }

  return {
    format,
    width: dims?.width ?? null,
    height: dims?.height ?? null,
    bytes: buffer.byteLength,
  }
}

async function defaultRunTesseract(bin: string, absPath: string): Promise<string> {
  const { stdout } = await execFileAsync(bin, [absPath, 'stdout', '--psm', '3'], {
    shell: false,
    timeout: 15_000,
    maxBuffer: 2 * 1024 * 1024,
  })
  return stdout
}

export async function convertImageToMarkdown(
  absPath: string,
  displayPath: string,
  buffer: Buffer,
  options?: {
    maxChars?: number
    tesseractBin?: string
    runOcr?: (bin: string, filePath: string) => Promise<string>
  },
): Promise<DocConvertResult> {
  const maxChars = Math.min(Math.max(Math.floor(options?.maxChars ?? 200_000), 200), 500_000)
  const meta = inspectImageBuffer(displayPath, buffer)
  const warnings: string[] = []
  const lines = [
    `# Image: ${displayPath}`,
    '',
    `- Format: ${meta.format.toUpperCase()}`,
    `- Dimensions: ${meta.width !== null && meta.height !== null ? `${meta.width}x${meta.height} px` : 'unknown'}`,
    `- Size: ${meta.bytes} bytes`,
  ]

  const bin = options?.tesseractBin?.trim() || process.env.AGENT_ENV_TESSERACT_BIN?.trim() || 'tesseract'
  const runner = options?.runOcr ?? defaultRunTesseract
  try {
    const ocrText = (await runner(bin, absPath)).trim()
    if (ocrText) {
      lines.push('', '## Extracted Text (OCR)', '', ocrText)
    } else {
      warnings.push('OCR completed via tesseract but extracted no text from this image.')
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT') {
      warnings.push(
        `Local OCR binary "${bin}" is not installed; returning image metadata only. Install tesseract-ocr (or set AGENT_ENV_TESSERACT_BIN) to extract text.`,
      )
    } else {
      warnings.push(`OCR failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const fullMarkdown = `${lines.join('\n')}\n`
  const truncated = fullMarkdown.length > maxChars
  const markdown = truncated ? fullMarkdown.slice(0, maxChars) : fullMarkdown
  return {
    format: meta.format,
    markdown,
    chars: markdown.length,
    truncated,
    warnings,
  }
}

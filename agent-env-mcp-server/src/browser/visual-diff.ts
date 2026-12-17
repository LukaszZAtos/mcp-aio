import { deflateSync, inflateSync } from 'node:zlib'

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcInput = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

export interface DecodedRgbaImage {
  width: number
  height: number
  rgba: Uint8Array
}

export function decodePngRgba(png: Buffer): DecodedRgbaImage {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Nieprawidłowa sygnatura pliku PNG.')
  }

  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idatParts: Buffer[] = []

  let offset = 8
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.subarray(offset + 4, offset + 8).toString('ascii')
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > png.length) break

    if (type === 'IHDR') {
      width = png.readUInt32BE(dataStart)
      height = png.readUInt32BE(dataStart + 4)
      bitDepth = png[dataStart + 8]!
      colorType = png[dataStart + 9]!
      const interlace = png[dataStart + 12]!
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
        throw new Error(`Nieobsługiwany format PNG (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace}).`)
      }
    } else if (type === 'IDAT') {
      idatParts.push(png.subarray(dataStart, dataEnd))
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (!width || !height || idatParts.length === 0) {
    throw new Error('Niekompletny obraz PNG (brak IHDR lub IDAT).')
  }

  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  const inflated = inflateSync(Buffer.concat(idatParts))
  const expectedLen = height * (stride + 1)
  if (inflated.length < expectedLen) {
    throw new Error('Zdekompresowane dane PNG są zbyt krótkie.')
  }

  const recon = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)]!
    const rowIn = y * (stride + 1) + 1
    const rowOut = y * stride
    const prevRow = (y - 1) * stride

    for (let x = 0; x < stride; x++) {
      const raw = inflated[rowIn + x]!
      const a = x >= bpp ? recon[rowOut + x - bpp]! : 0
      const b = y > 0 ? recon[prevRow + x]! : 0
      const c = x >= bpp && y > 0 ? recon[prevRow + x - bpp]! : 0

      let val: number
      if (filter === 0) val = raw
      else if (filter === 1) val = (raw + a) & 0xff
      else if (filter === 2) val = (raw + b) & 0xff
      else if (filter === 3) val = (raw + ((a + b) >>> 1)) & 0xff
      else if (filter === 4) val = (raw + paethPredictor(a, b, c)) & 0xff
      else throw new Error(`Nieobsługiwany filtr PNG: ${filter}`)

      recon[rowOut + x] = val
    }
  }

  if (bpp === 4) {
    return { width, height, rgba: recon }
  }

  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0, j = 0; i < width * height; i++, j += 3) {
    const k = i * 4
    rgba[k] = recon[j]!
    rgba[k + 1] = recon[j + 1]!
    rgba[k + 2] = recon[j + 2]!
    rgba[k + 3] = 255
  }
  return { width, height, rgba }
}

export function encodePngRgba(width: number, height: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const stride = width * 4
  const raw = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y++) {
    const outStart = y * (stride + 1)
    raw[outStart] = 0 // None filter
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), outStart + 1)
  }

  const compressed = deflateSync(raw, { level: 6 })
  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ])
}

export interface PixelDiffResult {
  width: number
  height: number
  dimensionsChanged: boolean
  baselineDimensions: { width: number; height: number }
  currentDimensions: { width: number; height: number }
  totalPixels: number
  diffPixels: number
  diffPercent: number
  passed: boolean
  thresholdPercent: number
  diffPngBuffer: Buffer
}

export function comparePngBuffers(
  baselinePng: Buffer,
  currentPng: Buffer,
  options?: { pixelTolerance?: number; maxDiffPercent?: number },
): PixelDiffResult {
  const base = decodePngRgba(baselinePng)
  const curr = decodePngRgba(currentPng)
  const pixelTolerance = Math.max(0, Math.min(options?.pixelTolerance ?? 18, 100))
  const maxDiffPercent = Math.max(0, Math.min(options?.maxDiffPercent ?? 1.5, 100))

  const width = Math.max(base.width, curr.width)
  const height = Math.max(base.height, curr.height)
  const dimensionsChanged = base.width !== curr.width || base.height !== curr.height
  const totalPixels = width * height
  const diffRgba = new Uint8Array(totalPixels * 4)
  let diffPixels = 0

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const outIdx = (y * width + x) * 4
      const inBase = x < base.width && y < base.height
      const inCurr = x < curr.width && y < curr.height

      if (!inBase || !inCurr) {
        diffPixels++
        diffRgba[outIdx] = 239
        diffRgba[outIdx + 1] = 68
        diffRgba[outIdx + 2] = 68
        diffRgba[outIdx + 3] = 255
        continue
      }

      const bIdx = (y * base.width + x) * 4
      const cIdx = (y * curr.width + x) * 4
      const dr = Math.abs(base.rgba[bIdx]! - curr.rgba[cIdx]!)
      const dg = Math.abs(base.rgba[bIdx + 1]! - curr.rgba[cIdx + 1]!)
      const db = Math.abs(base.rgba[bIdx + 2]! - curr.rgba[cIdx + 2]!)
      const da = Math.abs(base.rgba[bIdx + 3]! - curr.rgba[cIdx + 3]!)

      if (dr > pixelTolerance || dg > pixelTolerance || db > pixelTolerance || da > pixelTolerance) {
        diffPixels++
        // Highlight regression pixel in crisp crimson
        diffRgba[outIdx] = 225
        diffRgba[outIdx + 1] = 29
        diffRgba[outIdx + 2] = 72
        diffRgba[outIdx + 3] = 255
      } else {
        // Dimmed grayscale context of unchanged pixel for clear visual orientation
        const lum = Math.round(curr.rgba[cIdx]! * 0.299 + curr.rgba[cIdx + 1]! * 0.587 + curr.rgba[cIdx + 2]! * 0.114)
        const muted = Math.round(lum * 0.45 + 140)
        diffRgba[outIdx] = muted
        diffRgba[outIdx + 1] = muted
        diffRgba[outIdx + 2] = muted
        diffRgba[outIdx + 3] = 255
      }
    }
  }

  const diffPercent = totalPixels > 0 ? Number(((diffPixels / totalPixels) * 100).toFixed(3)) : 0
  const diffPngBuffer = encodePngRgba(width, height, diffRgba)

  return {
    width,
    height,
    dimensionsChanged,
    baselineDimensions: { width: base.width, height: base.height },
    currentDimensions: { width: curr.width, height: curr.height },
    totalPixels,
    diffPixels,
    diffPercent,
    passed: !dimensionsChanged && diffPercent <= maxDiffPercent,
    thresholdPercent: maxDiffPercent,
    diffPngBuffer,
  }
}

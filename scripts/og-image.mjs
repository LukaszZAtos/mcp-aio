/*
  Writes the 1200×630 sharing card from the hero capture, at build time, so the
  picture in a link preview is the same console the page shows and nobody
  assembles it by hand.

  Input:  public/images/hero/console-overview-en.png (2880×1800)
  Output: public/og-image.png, 1200×630, cropped from the top so the header and
          the numbers stay in frame. The root page and link preview are English.
*/
import { mkdir, stat } from 'node:fs/promises'
import sharp from 'sharp'

const SRC = 'public/images/hero/console-overview-en.png'
const OUT = 'public/og-image.png'

try {
  await stat(SRC)
} catch {
  console.log(`og-image: no ${SRC}, keeping the card as it is`)
  process.exit(0)
}

await mkdir('public', { recursive: true })
const info = await sharp(SRC)
  .resize(1200, 630, { fit: 'cover', position: 'top' })
  .png({ compressionLevel: 9, palette: true, quality: 92 })
  .toFile(OUT)

console.log(`og-image: ${OUT} — 1200×630, ${Math.round(info.size / 1024)} kB`)

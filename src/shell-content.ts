/*
  First-screen technical constants. Hero, Nav and the browser metadata need
  these before the below-the-fold chunks load; the rest of src/content.ts is
  re-exported from here for the lazy sections and the scripts.
*/
export const REPO = 'https://github.com/LukaszZAtos/mcp-aio'
export const DOCS = `${REPO}/tree/main/console/docs`

/* Real console captures; alt text and captions live in the catalogs under `shots`.
   Each language has its own source capture and responsive set: there is no
   shared or Polish fallback. `src/hero.generated.json` records the capture
   version, facts, checksums and dimensions checked by scripts/check-images.mjs. */
export type ShotLang = 'en' | 'pl' | 'de' | 'es' | 'fr' | 'uk'
export type ShotKey = 'overview'
export type ShotDatum = { key: ShotKey; file: string; w: number; h: number }

export const SHOT_LANGS: ShotLang[] = ['en', 'pl', 'de', 'es', 'fr', 'uk']
export const HERO_AVIF_WIDTHS = [640, 960, 1280, 1920]
export const HERO_BASE = 'console-overview-'

export const CONSOLE_SHOTS: ShotDatum[] = SHOT_LANGS.map((lang) => ({
  key: 'overview',
  file: `${HERO_BASE}${lang}.png`,
  w: 2880,
  h: 1800,
}))

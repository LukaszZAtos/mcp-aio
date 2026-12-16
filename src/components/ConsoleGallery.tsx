import { useEffect, useState } from 'react'

import galleryJson from '../console-gallery.generated.json'
import { useI18n } from '../i18n'
import type { LazyCopy } from '../i18n/copy/lazy-en'
import { cx } from '../lib/cx'

type GalleryOutput = {
  file: string
  bytes: number
  sha256: string
  width: number
  height: number
}

type GalleryShot = {
  id: string
  theme: string
  route: string
  lang: string
  version: string
  width: number
  height: number
  widths: number[]
  folder: string
  files: Record<string, string>
  outputs: Record<string, GalleryOutput>
  sha256: string
  capturedAt: string
  alt: { pl: string; en: string }
}

type GalleryData = {
  generatedBy: string
  capturedAt: string
  version: string
  lang: string
  viewport: { width: number; height: number; deviceScaleFactor: number }
  themes: string[]
  routes: string[]
  shots: GalleryShot[]
}

const gallery = galleryJson as unknown as GalleryData

/* Small decorative palette chips so a theme can be recognised before its
   screenshot loads. Every chip is aria-hidden: the button text names the
   theme. */
const SWATCHES: Record<string, { bg: string; fg: string; accent: string }> = {
  phosphor: { bg: '#140f09', fg: '#ff9f43', accent: '#ffcc66' },
  paper: { bg: '#f6f4ee', fg: '#2b2a26', accent: '#b85c1e' },
  graphite: { bg: '#1b1e24', fg: '#d8dee9', accent: '#6ea8fe' },
  sand: { bg: '#efe4cf', fg: '#4a3a28', accent: '#a45a20' },
  nord: { bg: '#2e3440', fg: '#d8dee9', accent: '#88c0d0' },
  contrast: { bg: '#000000', fg: '#ffffff', accent: '#ffe600' },
  solarized: { bg: '#fdf6e3', fg: '#586e75', accent: '#268bd2' },
  pastel: { bg: '#fbe8f1', fg: '#4a3045', accent: '#d67fa8' },
}

type Props = { copy: LazyCopy['console']['gallery'] }

/*
  One real capture at a time, selected by theme and route. All 24 pairs exist
  as checksummed WebP files in the generated manifest; only the chosen image is
  mounted, with width and height plus a fixed 16:10 frame so nothing jumps.
  Theme and route buttons are native buttons in the tab order, and the visible
  caption is an aria-live region so a change is announced as well as seen.
*/
export function ConsoleGallery({ copy }: Props) {
  const { lang, t } = useI18n()
  const [theme, setTheme] = useState(gallery.themes[0] ?? 'phosphor')
  const [route, setRoute] = useState(gallery.routes[0] ?? 'overview')
  const [failed, setFailed] = useState(false)

  const shot = gallery.shots.find((item) => item.theme === theme && item.route === route) ?? gallery.shots[0]

  useEffect(() => {
    setFailed(false)
  }, [shot?.id])

  if (!shot) return null

  const themeName = copy.themeNames[theme as keyof typeof copy.themeNames] ?? theme
  const routeName = copy.routeNames[route as keyof typeof copy.routeNames] ?? route
  const routeDescription = copy.routeAlt[route as keyof typeof copy.routeAlt] ?? routeName
  const captureLang = shot.lang.toUpperCase()
  const version = shot.version
  const alt =
    lang === 'pl' ? shot.alt.pl : lang === 'en' ? shot.alt.en : copy.alt(themeName, routeDescription, version, captureLang)
  const caption = copy.caption(themeName, routeName, version, captureLang)
  const large = shot.files['1280'] ?? shot.files[String(shot.widths[shot.widths.length - 1])]
  const srcSet = shot.widths
    .map((width) => `${shot.files[String(width)]} ${width}w`)
    .filter((entry) => !entry.startsWith('undefined '))
    .join(', ')

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-12" data-gallery="console">
      <div className="min-w-0 lg:col-span-3">
        <div role="group" aria-label={copy.routesGroup}>
          <p className="t-mono text-[13px] tracking-[0.14em] uppercase text-faint">{copy.meta.route}</p>
          <div className="mt-2 flex flex-wrap gap-2 lg:grid lg:grid-cols-1">
            {gallery.routes.map((id) => {
              const active = id === route
              return (
                <button
                  key={id}
                  type="button"
                  data-gallery-route={id}
                  aria-pressed={active}
                  onClick={() => setRoute(id)}
                  className={cx(
                    'flex min-h-9 cursor-pointer items-center border px-2.5 py-1.5 text-left t-body-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                    active
                      ? 'border-brand bg-brand text-on-brand'
                      : 'border-line-strong bg-page text-muted hover:border-brand hover:text-fg',
                  )}
                >
                  {copy.routeNames[id as keyof typeof copy.routeNames] ?? id}
                </button>
              )
            })}
          </div>
        </div>

        <div role="group" aria-label={copy.themesGroup} className="mt-5">
          <p className="t-mono text-[13px] tracking-[0.14em] uppercase text-faint">{copy.meta.theme}</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-2 lg:grid-cols-1">
            {gallery.themes.map((id) => {
              const active = id === theme
              const swatch = SWATCHES[id] ?? SWATCHES.paper!
              return (
                <button
                  key={id}
                  type="button"
                  data-gallery-theme={id}
                  aria-pressed={active}
                  onClick={() => setTheme(id)}
                  className={cx(
                    'flex min-h-9 cursor-pointer items-center gap-2.5 border px-2.5 py-1.5 text-left t-body-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                    active
                      ? 'border-brand bg-brand text-on-brand'
                      : 'border-line-strong bg-page text-muted hover:border-brand hover:text-fg',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="flex size-4 shrink-0 overflow-hidden rounded-[3px] ring-1 ring-inset ring-line-strong"
                    style={{ background: swatch.bg }}
                  >
                    <span className="h-full w-1/2" style={{ background: swatch.fg }} />
                    <span className="h-full w-1/2" style={{ background: swatch.accent }} />
                  </span>
                  <span className="min-w-0">{copy.themeNames[id as keyof typeof copy.themeNames] ?? id}</span>
                </button>
              )
            })}
          </div>
        </div>

        <p className="mt-4 t-mono text-[12px] leading-[1.5] text-faint">{copy.countLabel}</p>
      </div>

      <div className="min-w-0 lg:col-span-9">
        <figure
          className="min-w-0"
          data-theme={theme}
          data-route={route}
          data-shot={shot.id}
          data-version={version}
          data-capture-lang={shot.lang}
        >
          <div
            className="overflow-hidden rounded-card-sm bg-page ring-1 ring-inset ring-line-strong"
            style={{ aspectRatio: `${shot.width} / ${shot.height}` }}
          >
            {failed ? (
              <div
                role="img"
                aria-label={`${alt} ${t.ui.screenshotFailed}`}
                className="grid h-full w-full place-items-center px-6 text-center t-mono text-faint"
              >
                <span>
                  {t.ui.screenshotNotLoaded}
                  <br />
                  {shot.width} × {shot.height}
                </span>
              </div>
            ) : (
              <img
                data-gallery-image=""
                src={large}
                srcSet={srcSet}
                sizes="(min-width: 1024px) 840px, calc(100vw - 48px)"
                alt={alt}
                width={shot.width}
                height={shot.height}
                loading="lazy"
                decoding="async"
                onError={() => setFailed(true)}
                className="block h-full w-full object-cover"
              />
            )}
          </div>

          <figcaption
            id="console-gallery-caption"
            aria-live="polite"
            aria-atomic="true"
            className="mt-3"
          >
            <p className="t-body-sm text-muted">{caption}</p>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 t-mono text-[12px] text-faint">
              <li>
                {copy.meta.theme}: <span className="text-fg">{themeName}</span>
              </li>
              <li>
                {copy.meta.route}: <span className="text-fg">{routeName}</span>
              </li>
              <li>
                {copy.meta.lang}: <span className="text-fg">{captureLang}</span>
              </li>
              <li>
                {copy.meta.version}: <span className="text-fg">{version}</span>
              </li>
            </ul>
          </figcaption>
        </figure>
      </div>
    </div>
  )
}

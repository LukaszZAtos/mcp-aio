import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

import { useI18n, type Lang } from '../i18n'
import type { LazyCopy } from '../i18n/copy/lazy-en'
import { cx } from '../lib/cx'

type GalleryOutput = {
  file: string
  bytes: number
  sha256: string
  width: number
  height: number
}

type GalleryNarrow = {
  width: number
  height: number
  widths: number[]
  folder: string
  files: Record<string, string>
  outputs: Record<string, GalleryOutput>
  sha256: string
  alt: string
}

type GalleryShot = {
  id: string
  lang: string
  theme: string
  route: string
  version: string
  width: number
  height: number
  widths: number[]
  folder: string
  files: Record<string, string>
  outputs: Record<string, GalleryOutput>
  sha256: string
  capturedAt: string
  heading: string
  alt: string
  narrow?: GalleryNarrow
}

type GalleryData = {
  generatedBy: string
  capturedAt: string
  version: string
  lang: string
  viewport: { width: number; height: number; deviceScaleFactor: number }
  themes: string[]
  routes: string[]
  newViewTheme: string
  newViewRoutes: string[]
  shots: GalleryShot[]
  newViews: GalleryShot[]
}

/* One lazy JSON slice per site language. Vite emits one small chunk per
   language, so a German page never downloads the Polish or Ukrainian
   manifest. The paths are static imports on purpose: a missing language file
   fails the build instead of falling back to another language. */
const loaders: Record<Lang, () => Promise<{ default: GalleryData }>> = {
  en: () => import('../console-gallery-data/gallery-en.json'),
  de: () => import('../console-gallery-data/gallery-de.json'),
  es: () => import('../console-gallery-data/gallery-es.json'),
  fr: () => import('../console-gallery-data/gallery-fr.json'),
  uk: () => import('../console-gallery-data/gallery-uk.json'),
  pl: () => import('../console-gallery-data/gallery-pl.json'),
}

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

const frameStyle = { aspectRatio: '2880 / 1800' }

type ChoiceRefs = { current: (HTMLButtonElement | null)[] }

function moveChoice(
  event: KeyboardEvent<HTMLButtonElement>,
  index: number,
  ids: string[],
  select: (id: string) => void,
  refs: ChoiceRefs,
) {
  const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
  const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
  let next: number | null = null
  if (forward) next = (index + 1) % ids.length
  else if (backward) next = (index - 1 + ids.length) % ids.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = ids.length - 1
  if (next === null) return
  event.preventDefault()
  const id = ids[next]
  if (!id) return
  select(id)
  refs.current[next]?.focus()
}

/*
  One real capture at a time, selected by the current site language, theme and
  route. The page loads only its own language slice from console-gallery-data;
  only the chosen image is mounted, with width and height plus a fixed 16:10
  frame so nothing jumps. Theme and route buttons are native buttons in the
  tab order, and the visible caption is an aria-live region so a change is
  announced as well as seen. There is no language switch in the gallery and
  no fallback to another language: a missing language or shot shows an error
  panel, and check-images fails the build first.
*/
export function ConsoleGallery({ copy }: Props) {
  const { lang, t } = useI18n()
  const [data, setData] = useState<GalleryData | null>(null)
  const [failed, setFailed] = useState(false)
  const [failedNew, setFailedNew] = useState<Record<string, boolean>>({})
  const [failedNarrow, setFailedNarrow] = useState<Record<string, boolean>>({})
  const [loadFailed, setLoadFailed] = useState(false)
  const [theme, setTheme] = useState('phosphor')
  const [route, setRoute] = useState('overview')
  const routeRefs = useRef<(HTMLButtonElement | null)[]>([])
  const themeRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    let alive = true
    setData(null)
    setFailed(false)
    setFailedNew({})
    setFailedNarrow({})
    setLoadFailed(false)
    loaders[lang]()
      .then((module) => {
        if (!alive) return
        const slice = module.default as unknown as GalleryData
        if (
          !slice ||
          slice.lang !== lang ||
          !Array.isArray(slice.shots) ||
          slice.shots.length === 0 ||
          !Array.isArray(slice.newViews) ||
          slice.newViews.length === 0
        ) {
          setLoadFailed(true)
          return
        }
        setTheme(slice.themes[0] ?? 'phosphor')
        setRoute(slice.routes[0] ?? 'overview')
        setData(slice)
      })
      .catch(() => {
        if (alive) setLoadFailed(true)
      })
    return () => {
      alive = false
    }
  }, [lang])

  const activeData = data && data.lang === lang ? data : null
  const shot = activeData?.shots.find((item) => item.lang === lang && item.theme === theme && item.route === route)

  useEffect(() => {
    setFailed(false)
  }, [shot?.id])

  if (!activeData) {
    return (
      <div className="grid min-w-0 gap-6 lg:grid-cols-12" data-gallery="console" aria-busy={!loadFailed}>
        <div className="min-w-0 lg:col-span-3" />
        <div className="min-w-0 lg:col-span-9">
          {loadFailed ? (
            <div
              role="img"
              aria-label={t.ui.screenshotFailed}
              className="grid w-full place-items-center rounded-card-sm bg-page px-6 text-center t-mono text-faint ring-1 ring-inset ring-line-strong"
              style={frameStyle}
            >
              <span>{t.ui.screenshotNotLoaded}</span>
            </div>
          ) : (
            <div
              className="w-full rounded-card-sm bg-page ring-1 ring-inset ring-line-strong"
              style={frameStyle}
              aria-hidden="true"
            />
          )}
        </div>
      </div>
    )
  }

  if (!shot) {
    return (
      <div className="min-w-0 lg:col-span-9" data-gallery="console">
        <div
          role="img"
          aria-label={t.ui.screenshotFailed}
          className="grid w-full place-items-center rounded-card-sm bg-page px-6 text-center t-mono text-faint ring-1 ring-inset ring-line-strong"
          style={frameStyle}
        >
          <span>{t.ui.screenshotNotLoaded}</span>
        </div>
      </div>
    )
  }

  const themes = activeData.themes
  const routes = activeData.routes
  const newViews = activeData.newViews.filter((item) => item.lang === lang)
  const themeName = copy.themeNames[theme as keyof typeof copy.themeNames] ?? theme
  const routeName = copy.routeNames[route as keyof typeof copy.routeNames] ?? route
  const captureLang = shot.lang.toUpperCase()
  const version = shot.version
  const alt = shot.alt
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
            {routes.map((id, index) => {
              const active = id === route
              return (
                <button
                  key={id}
                  ref={(el) => {
                    routeRefs.current[index] = el
                  }}
                  type="button"
                  data-gallery-route={id}
                  aria-pressed={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setRoute(id)}
                  onKeyDown={(event) => moveChoice(event, index, routes, setRoute, routeRefs)}
                  className={cx(
                    'flex min-h-9 cursor-pointer items-center border px-2.5 py-1.5 text-left t-body-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text',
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
            {themes.map((id, index) => {
              const active = id === theme
              const swatch = SWATCHES[id] ?? SWATCHES.paper!
              return (
                <button
                  key={id}
                  ref={(el) => {
                    themeRefs.current[index] = el
                  }}
                  type="button"
                  data-gallery-theme={id}
                  aria-pressed={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setTheme(id)}
                  onKeyDown={(event) => moveChoice(event, index, themes, setTheme, themeRefs)}
                  className={cx(
                    'flex min-h-9 cursor-pointer items-center gap-2.5 border px-2.5 py-1.5 text-left t-body-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text',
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
            <p className="t-body-sm text-muted">{copy.caption(themeName, routeName, version, captureLang)}</p>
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

      <section
        aria-labelledby="console-gallery-new-views-title"
        className="min-w-0 border-t border-line pt-6 lg:col-span-12"
        data-gallery-new-views=""
      >
        <h3
          id="console-gallery-new-views-title"
          className="t-mono text-[13px] tracking-[0.14em] uppercase text-faint"
        >
          {copy.newViewsGroup}
        </h3>
        <div className="mt-4 grid min-w-0 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {newViews.map((item) => {
            const largeNew = item.files['1280'] ?? item.files[String(item.widths[item.widths.length - 1])]
            const srcSetNew = item.widths
              .map((width) => `${item.files[String(width)]} ${width}w`)
              .filter((entry) => !entry.startsWith('undefined '))
              .join(', ')
            const narrow = item.narrow
            const largeNarrow = narrow
              ? narrow.files[String(narrow.widths[narrow.widths.length - 1])] ??
                narrow.files[String(narrow.widths[0])]
              : undefined
            const srcSetNarrow = narrow
              ? narrow.widths
                  .map((width) => `${narrow.files[String(width)]} ${width}w`)
                  .filter((entry) => !entry.startsWith('undefined '))
                  .join(', ')
              : ''
            const routeName = copy.routeNames[item.route as keyof typeof copy.routeNames] ?? item.route
            const description =
              copy.newViewDescriptions[item.route as keyof typeof copy.newViewDescriptions] ?? ''
            return (
              <figure
                key={item.id}
                className={narrow ? 'min-w-0 sm:col-span-2' : 'min-w-0'}
                data-new-view={item.route}
                data-shot={item.id}
                data-theme={item.theme}
                data-version={item.version}
                data-capture-lang={item.lang}
              >
                <div
                  className={
                    narrow
                      ? 'grid min-w-0 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_6.5rem]'
                      : undefined
                  }
                >
                  <div
                    className="overflow-hidden rounded-card-sm bg-page ring-1 ring-inset ring-line-strong"
                    style={{ aspectRatio: `${item.width} / ${item.height}` }}
                  >
                    {failedNew[item.id] ? (
                      <div
                        role="img"
                        aria-label={`${item.alt} ${t.ui.screenshotFailed}`}
                        className="grid h-full w-full place-items-center px-6 text-center t-mono text-faint"
                      >
                        <span>
                          {t.ui.screenshotNotLoaded}
                          <br />
                          {item.width} × {item.height}
                        </span>
                      </div>
                    ) : (
                      <img
                        data-gallery-image=""
                        src={largeNew}
                        srcSet={srcSetNew}
                        sizes={
                          narrow
                            ? '(min-width: 640px) 460px, calc(100vw - 48px)'
                            : '(min-width: 1024px) 360px, (min-width: 640px) 420px, calc(100vw - 48px)'
                        }
                        alt={item.alt}
                        width={item.width}
                        height={item.height}
                        loading="lazy"
                        decoding="async"
                        onError={() => setFailedNew((previous) => ({ ...previous, [item.id]: true }))}
                        className="block h-full w-full object-cover"
                      />
                    )}
                  </div>
                  {narrow && (
                    <div
                      data-health-cost-narrow={item.route}
                      className="overflow-hidden rounded-card-sm bg-page ring-1 ring-inset ring-line-strong sm:self-start"
                      style={{ aspectRatio: `${narrow.width} / ${narrow.height}` }}
                    >
                      {failedNarrow[item.id] ? (
                        <div
                          role="img"
                          aria-label={`${narrow.alt} ${t.ui.screenshotFailed}`}
                          className="grid h-full w-full place-items-center px-2 text-center t-mono text-faint"
                        >
                          <span>
                            {t.ui.screenshotNotLoaded}
                            <br />
                            {narrow.width} × {narrow.height}
                          </span>
                        </div>
                      ) : (
                        <img
                          data-gallery-image=""
                          src={largeNarrow}
                          srcSet={srcSetNarrow}
                          sizes="(min-width: 640px) 104px, 30vw"
                          alt={narrow.alt}
                          width={narrow.width}
                          height={narrow.height}
                          loading="lazy"
                          decoding="async"
                          onError={() =>
                            setFailedNarrow((previous) => ({ ...previous, [item.id]: true }))
                          }
                          className="block h-full w-full object-cover"
                        />
                      )}
                    </div>
                  )}
                </div>
                <figcaption className="mt-3">
                  <p className="t-body-sm font-medium text-fg">{routeName}</p>
                  <p className="mt-1 break-words t-body-sm text-muted">{description}</p>
                </figcaption>
              </figure>
            )
          })}
        </div>
      </section>
    </div>
  )
}

import { useState } from 'react'

import { useI18n } from '../i18n'
import { cx } from '../lib/cx'

/*
  A real screenshot from the console, shipped as the WebP steps that
  scripts/responsive-images.mjs writes during the build. `w` and `h` are the
  file's own pixels, so the figure keeps its shape while it loads. If the file
  never arrives, the space stays: a plain panel of the same height takes its
  place and says what is missing, so nothing on the page jumps.
*/
export function Shot({
  file,
  alt,
  caption,
  w = 2880,
  h = 1800,
  widths = [640, 1280],
  sizes = '(min-width: 1024px) 45vw, calc(100vw - 48px)',
  eager,
  avifWidths,
  className,
}: {
  file: string
  alt: string
  caption: string
  w?: number
  h?: number
  widths?: number[]
  sizes?: string
  eager?: boolean
  /*
    The hero also ships AVIF steps, written by scripts/responsive-images.mjs.
    When this is set, `widths` is the WebP fallback list and this is the AVIF
    list, so the two srcsets always name files that exist.
  */
  avifWidths?: number[]
  className?: string
}) {
  const { t } = useI18n()
  const base = file.replace(/\.png$/, '')
  const largest = widths[widths.length - 1]
  const srcSet = widths.map((width) => `/images/resp/${base}-${width}.webp ${width}w`).join(', ')
  const avifSet = (avifWidths ?? []).map((width) => `/images/resp/${base}-${width}.avif ${width}w`).join(', ')
  const [failed, setFailed] = useState(false)
  /* The hero capture is below the first phone screen, where the LCP element is
     text. Keep it eager on desktop, but let a narrow screen load it natively
     when it approaches the viewport instead of competing with the fonts. */
  const desktop = typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 1024px)').matches
  const eagerLoad = Boolean(eager && desktop)

  return (
    <figure className={cx('min-w-0', className)}>
      {failed ? (
        <div
          role="img"
          aria-label={`${alt} ${t.ui.screenshotFailed}`}
          style={{ aspectRatio: `${w} / ${h}` }}
          className="grid place-items-center rounded-card-sm bg-raised px-6 text-center t-mono text-faint ring-1 ring-inset ring-line-strong"
        >
          <span>
            {t.ui.screenshotNotLoaded}
            <br />
            {w} × {h}
          </span>
        </div>
      ) : (
        <picture>
          {avifWidths ? <source type="image/avif" srcSet={avifSet} sizes={sizes} /> : null}
          <img
            src={`/images/resp/${base}-${largest}.webp`}
            srcSet={srcSet}
            sizes={sizes}
            alt={alt}
            width={w}
            height={h}
            loading={eagerLoad ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={eagerLoad ? 'high' : undefined}
            onError={() => setFailed(true)}
            className="block h-auto w-full rounded-card-sm ring-1 ring-inset ring-line-strong"
          />
        </picture>
      )}
      <figcaption className="mt-2.5 t-body-sm text-faint">{caption}</figcaption>
    </figure>
  )
}

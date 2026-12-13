import { useState } from 'react'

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
  className?: string
}) {
  const base = file.replace(/\.png$/, '')
  const largest = widths[widths.length - 1]
  const srcSet = widths.map((width) => `/images/resp/${base}-${width}.webp ${width}w`).join(', ')
  const [failed, setFailed] = useState(false)

  return (
    <figure className={cx('min-w-0', className)}>
      {failed ? (
        <div
          role="img"
          aria-label={`${alt} The screenshot did not load.`}
          style={{ aspectRatio: `${w} / ${h}` }}
          className="grid place-items-center rounded-card-sm bg-raised px-6 text-center t-mono text-faint ring-1 ring-inset ring-line-strong"
        >
          <span>
            screenshot not loaded
            <br />
            {w} × {h}
          </span>
        </div>
      ) : (
        <img
          src={`/images/resp/${base}-${largest}.webp`}
          srcSet={srcSet}
          sizes={sizes}
          alt={alt}
          width={w}
          height={h}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : undefined}
          onError={() => setFailed(true)}
          className="block h-auto w-full rounded-card-sm ring-1 ring-inset ring-line-strong"
        />
      )}
      <figcaption className="mt-2.5 t-body-sm text-faint">{caption}</figcaption>
    </figure>
  )
}

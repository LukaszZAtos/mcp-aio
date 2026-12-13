import { cx } from '../lib/cx'

/*
  A real screenshot from the console. Files live in public/images/, copied there
  from console/docs by scripts/copy-images.mjs; scripts/responsive-images.mjs
  writes the WebP steps the <source> lists, so a phone downloads 640 px and a
  desktop takes 1280 or 1920 px. `w` and `h` are the file's own pixels, so the
  figure keeps its shape while it loads. If no file loads, the figure hides
  itself; scripts/check-images.mjs makes sure that cannot happen in a build.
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
  const srcSet = widths.map((width) => `/images/resp/${base}-${width}.webp ${width}w`).join(', ')

  return (
    <figure className={cx('min-w-0', className)}>
      <picture>
        <source type="image/webp" srcSet={srcSet} sizes={sizes} />
        <img
          src={`/images/${file}`}
          alt={alt}
          width={w}
          height={h}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : undefined}
          className="block h-auto w-full rounded-card-sm ring-1 ring-inset ring-line-strong"
          onError={(e) => {
            const figure = e.currentTarget.closest('figure')
            if (figure) figure.style.display = 'none'
          }}
        />
      </picture>
      <figcaption className="mt-2.5 t-body-sm text-faint">{caption}</figcaption>
    </figure>
  )
}

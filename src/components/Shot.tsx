import { cx } from '../lib/cx'

/*
  A real screenshot from the console. Files live in public/images/, copied there
  from console/docs by scripts/copy-images.mjs. `w` and `h` are the file's own
  pixels, so the figure keeps its shape while it loads. The image is one PNG:
  there is no WebP variant to go missing. If no file loads, the figure hides
  itself; scripts/check-images.mjs makes sure that cannot happen in a build.
*/
export function Shot({
  file,
  alt,
  caption,
  w = 2880,
  h = 1800,
  eager,
  className,
}: {
  file: string
  alt: string
  caption: string
  w?: number
  h?: number
  eager?: boolean
  className?: string
}) {
  return (
    <figure className={cx('min-w-0', className)}>
      <img
        src={`/images/${file}`}
        alt={alt}
        width={w}
        height={h}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={eager ? 'high' : undefined}
        className="block h-auto w-full rounded-card-sm ring-1 ring-inset ring-white/10"
        onError={(e) => {
          const figure = e.currentTarget.closest('figure')
          if (figure) figure.style.display = 'none'
        }}
      />
      <figcaption className="mt-2.5 text-[13px] leading-relaxed text-faint">{caption}</figcaption>
    </figure>
  )
}

import { cx } from '../lib/cx'

/*
  A real screenshot from the console. Files live in public/images/: the PNG is
  the original (1440 px logical at 2x) and two WebP sizes are served first.
  `single` skips the WebP sources for a capture that ships as one PNG only.
  If no file loads, the figure hides itself, so a missing asset never leaves a
  broken frame on the page.
*/
export function Shot({ file, alt, caption, eager, single, className }: { file: string; alt: string; caption: string; eager?: boolean; single?: boolean; className?: string }) {
  const base = file.replace(/\.png$/, '')
  return (
    <figure className={cx('min-w-0', className)}>
      <picture>
        {!single && (
          <source
            type="image/webp"
            srcSet={`/images/${base}-1440.webp 1440w, /images/${base}-2200.webp 2200w`}
            sizes="(min-width: 1024px) 1100px, (min-width: 640px) 560px, 100vw"
          />
        )}
        <img
          src={`/images/${file}`}
          alt={alt}
          width={2880}
          height={1800}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : undefined}
          className="block h-auto w-full rounded-card-sm ring-1 ring-inset ring-white/10"
          onError={(e) => {
            const figure = e.currentTarget.closest('figure')
            if (figure) figure.style.display = 'none'
          }}
        />
      </picture>
      <figcaption className="mt-2.5 text-[13px] leading-relaxed text-faint">{caption}</figcaption>
    </figure>
  )
}

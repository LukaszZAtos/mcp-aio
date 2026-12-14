import type { ToolIcon } from '../types'

/**
 * Roadmap P8: the glyph of a tool's group. The server advertises absolute URLs
 * (a client on stdio has no page to resolve a relative one against), so the
 * console keeps only the path it already serves from `public/icons`.
 *
 * A tool without icons (the 2025 era, or a group the server does not map) shows
 * its group initials instead, so the row keeps its shape.
 */
function localSrc(icon: ToolIcon): string {
  try {
    const url = new URL(icon.src)
    return url.pathname.startsWith('/icons/') ? url.pathname : icon.src
  } catch {
    return icon.src
  }
}

export function ToolGroupIcon({
  icons,
  group,
  size = 26,
}: {
  icons?: ToolIcon[]
  group?: string
  size?: number
}) {
  const png =
    icons?.find((icon) => icon.mimeType === 'image/png' && icon.sizes?.[0] === '48x48') ??
    icons?.find((icon) => icon.mimeType === 'image/png') ??
    icons?.[0]
  // Two letters of the group name, never more: `optimization_journal` is `OP`.
  const initials = (group ?? 'tool').replace(/[^a-z]/gi, '').slice(0, 2).toUpperCase() || 'TL'
  if (!png) {
    return (
      <span
        aria-hidden="true"
        className="shrink-0 rounded border border-line bg-raised text-[10px] font-mono font-semibold text-muted-ink inline-flex items-center justify-center"
        style={{ width: size, height: size }}
      >
        {initials}
      </span>
    )
  }
  return (
    <img
      src={localSrc(png)}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="shrink-0 rounded"
    />
  )
}

// D3 sometimes has to parse a colour (interpolation, gradients, colour scales),
// and it cannot parse `var(--x)`. Charts read the resolved token at draw time
// instead. The view is re-mounted when the theme changes (App keys <main> on
// the theme), so every chart draws again with the new values.

const TOKENS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6'] as const

function read(token: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
  return value || fallback
}

/** The six series colours of the active theme, as d3 can parse them. */
export function chartPalette(): string[] {
  return TOKENS.map((token) => read(token, 'currentColor'))
}

/** One theme colour by token name, e.g. `chartColor('accent')`. */
export function chartColor(name: string, fallback = 'currentColor'): string {
  return read(`--${name}`, fallback)
}

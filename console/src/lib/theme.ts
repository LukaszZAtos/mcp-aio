// The theme is a name and a set of colour tokens. `index.css` owns the values;
// this module owns the list, the saved choice and the switch on <html>.

import { t, type CatalogKey } from './i18n'
//
// Adding a theme is three steps: a `[data-theme='name']` block with the eleven
// tokens in `src/index.css`, one entry in `THEMES`, and a row in the contrast
// test's expectation (the test reads the CSS, so a missing token fails there).

export const THEMES = [
  {
    id: 'phosphor',
    name: 'Phosphor',
    description: 'Retro terminal: black glass, orange phosphor.',
    swatches: ['#0b0f17', '#111827', '#ff9f2e', '#ffb03a'],
  },
  {
    id: 'paper',
    name: 'Paper',
    description: 'Light and minimal: white cards, ink text.',
    swatches: ['#f6f5f1', '#ffffff', '#a03d00', '#1b1a16'],
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'Dark grey with a cool blue accent.',
    swatches: ['#16181b', '#1f2226', '#7cc4ff', '#eceef1'],
  },
  {
    id: 'sand',
    name: 'Sand',
    description: 'Warm beige and brown, easy in daylight.',
    swatches: ['#f3ead9', '#fdf7ea', '#8a4a10', '#33291d'],
  },
  {
    id: 'nord',
    name: 'Nord',
    description: 'Cold blue-grey in the northern style.',
    swatches: ['#2e3440', '#3b4252', '#8fd0e1', '#eceff4'],
  },
  {
    id: 'contrast',
    name: 'Contrast',
    description: 'Black and white with vivid signals; for weak eyesight.',
    swatches: ['#000000', '#0a0a0a', '#ffe600', '#ffffff'],
  },
  {
    id: 'solarized',
    name: 'Solarized',
    description: 'Solarized Light: cream paper, teal ink.',
    swatches: ['#fdf6e3', '#eee8d5', '#006a8e', '#073642'],
  },
  {
    id: 'pastel',
    name: 'Pastel',
    description: 'Soft rose and violet, muted contrast.',
    swatches: ['#fdf3f7', '#fffdfe', '#8a2f7a', '#42253f'],
  },
] as const

export type ThemeId = (typeof THEMES)[number]['id']

export const DEFAULT_THEME: ThemeId = 'phosphor'

const STORAGE_KEY = 'theme.name'

function isTheme(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEMES.some((theme) => theme.id === value)
}

export function readTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return isTheme(saved) ? saved : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function applyTheme(id: ThemeId): void {
  document.documentElement.dataset.theme = id
  // The browser chrome (form controls, scrollbars) follows the same choice.
  const theme = THEMES.find((entry) => entry.id === id)
  document.documentElement.style.colorScheme = id === 'paper' || id === 'sand' || id === 'solarized' || id === 'pastel' ? 'light' : 'dark'
  document.documentElement.dataset.themeName = theme?.name ?? id
}

export function saveTheme(id: ThemeId): void {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // A private window can refuse storage; the session keeps the theme anyway.
  }
}

// The visible name and description come from the i18n catalog, so a theme is
// called the same thing the interface is written in.
export function themeName(id: ThemeId): string {
  return t(`theme.${id}.name` as CatalogKey)
}

export function themeDescription(id: ThemeId): string {
  return t(`theme.${id}.description` as CatalogKey)
}

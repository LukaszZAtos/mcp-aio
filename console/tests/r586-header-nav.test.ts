/**
 * R586 compact header: five inline links plus a "More" dropdown.
 *
 * Checks:
 * 1. the six language shells keep the same section list and order, and all
 *    carry the translated "More" label with no gaps;
 * 2. every language renders exactly five inline links and the remaining nine
 *    links inside the More dropdown, which is closed by default;
 * 3. the dropdown is keyboard and pointer accessible: toggle with
 *    aria-expanded/aria-controls, ArrowDown opens and focuses the first link,
 *    Escape closes and returns focus, a click outside closes, and the active
 *    section is highlighted in the dropdown and on the More button;
 * 4. the header row fits its container at 1280, 1366, 1440, 1536 and 1920 px
 *    in PL and DE (monospace text budget from the rendered labels);
 * 5. the narrow-screen hamburger menu still renders every section.
 *
 * Run from console/:
 *   npx tsx tests/r586-header-nav.test.ts
 */
import assert from 'node:assert/strict'
import { unlinkSync } from 'node:fs'
import { access, readFile, symlink } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { INLINE_NAV_COUNT, Nav, splitNavItems } from '../../src/sections/Nav.tsx'
import { shellEn } from '../../src/i18n/shell/en.ts'
import { shellPl } from '../../src/i18n/shell/pl.ts'
import { shellDe } from '../../src/i18n/shell/de.ts'
import { shellEs } from '../../src/i18n/shell/es.ts'
import { shellFr } from '../../src/i18n/shell/fr.ts'
import { shellUk } from '../../src/i18n/shell/uk.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const
const SHELLS = { en: shellEn, pl: shellPl, de: shellDe, es: shellEs, fr: shellFr, uk: shellUk } as const
const VIEWPORTS = [1280, 1366, 1440, 1536, 1920] as const

const rootNodeModules = join(root, 'node_modules')
let linkedNodeModules = false
try {
  await access(rootNodeModules)
} catch {
  await symlink(join(root, 'console', 'node_modules'), rootNodeModules, process.platform === 'win32' ? 'junction' : 'dir')
  linkedNodeModules = true
  process.once('exit', () => {
    try {
      unlinkSync(rootNodeModules)
    } catch {
      // The link is already gone.
    }
  })
}

/* Monospace advance for t-mono at 13 px (0.6 em) plus the 0.01 em tracking. */
const MONO_ADVANCE = 13 * 0.6 + 0.13
const monoWidth = (text: string) => Array.from(text).length * MONO_ADVANCE

/* The header row width model, matching the Tailwind classes in Nav.tsx. */
function rowWidth(lang: keyof typeof SHELLS, viewport: number) {
  const copy = SHELLS[lang]
  const labels = copy.nav.items.slice(0, INLINE_NAV_COUNT).map((item) => item.label)
  const inner = Math.min(viewport, 1280) - 64 /* lg:px-8 = 32 px each side */
  const logo = 118
  const link = (label: string) => monoWidth(label) + 12 /* px-1.5 */
  const inline = labels.reduce((sum, label) => sum + link(label), 0)
  const more = link(copy.nav.more) + 4 /* gap-1 */ + 14 /* ChevronDown size-3.5 */
  const navGaps = INLINE_NAV_COUNT * 8 /* xl:gap-2 between five links, More */
  const rowGaps = 24 /* gap-3 logo | nav | actions, twice */
  const language = 6 * 32 + 4 + 2 /* six sm:min-w-8 pills, p-0.5, border */
  const github = monoWidth('GITHUB') + 7 /* uppercase tracking */ + 28 /* px-3.5 */
  const docs = viewport >= 1536 ? monoWidth(copy.nav.docs) + 6 + 16 /* gap + icon */ : 0
  const actions = language + github + (docs ? docs + 8 : 0)
  return { total: logo + rowGaps + inline + more + navGaps + actions, inner }
}

function makeEl(id: string, top: number) {
  const el = document.createElement('div')
  el.id = id
  el.getBoundingClientRect = () =>
    ({ top, bottom: top + 100, left: 0, right: 0, width: 0, height: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
  return el
}

async function main() {
  // 1. Section list, order and the "More" label are complete in all six languages.
  const ids = shellEn.nav.items.map((item) => item.id)
  assert.equal(ids.length, 14, 'the nav keeps all 14 section links')
  assert.equal(INLINE_NAV_COUNT, 5, 'five inline links at most')
  const split = splitNavItems(shellEn.nav.items)
  assert.equal(split.inline.length, 5, 'five links are inline')
  assert.equal(split.overflow.length, 9, 'nine links live in the More dropdown')
  assert.deepEqual([...split.inline, ...split.overflow].map((item) => item.id), ids, 'splitting keeps the section order')
  for (const code of LANGS) {
    const copy = SHELLS[code]
    assert.deepEqual(copy.nav.items.map((item) => item.id), ids, `${code}: section ids and order match EN`)
    for (const item of copy.nav.items) {
      assert.ok(typeof item.label === 'string' && item.label.trim().length > 0, `${code}: ${item.id} has a label`)
    }
    assert.ok(typeof copy.nav.more === 'string' && copy.nav.more.trim().length > 0, `${code}: More label is present`)
    if (code !== 'en') assert.notEqual(copy.nav.more, shellEn.nav.more, `${code}: More label is translated`)
  }
  assert.equal(shellPl.nav.more, 'Wi\u0119cej', 'PL More label')
  assert.equal(shellDe.nav.more, 'Mehr', 'DE More label')

  // 2/3/4/5. Render the real component in jsdom.
  const { JSDOM } = await import('jsdom')
  const requireRoot = createRequire(join(root, 'package.json'))
  const reactRoot = requireRoot('react') as typeof import('react')
  const { act, createElement } = reactRoot
  Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/',
    pretendToBeVisual: true,
  })
  const win = dom.window as unknown as Window & typeof globalThis
  for (const key of [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'Element',
    'Node',
    'Event',
    'CustomEvent',
    'MouseEvent',
    'KeyboardEvent',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'getComputedStyle',
  ]) {
    Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
  }
  // Resolve react-dom from the same tree as the root site's react, so the test
  // never renders with two React copies when both node_modules folders exist.
  const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
  const { I18nProvider } = await import('../../src/i18n/index.tsx')
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

  const settle = async (ms = 40) => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms))
    })
  }

  for (const code of LANGS) {
    document.body.querySelectorAll('[data-test-root]').forEach((el) => el.remove())
    const section = makeEl('auto-update', 100)
    document.body.appendChild(section)
    const container = document.createElement('div')
    container.setAttribute('data-test-root', '')
    document.body.appendChild(container)
    const mount = createRoot(container)
    await act(async () => {
      mount.render(createElement(I18nProvider, { initial: { lang: code, t: SHELLS[code] }, children: createElement(Nav) }))
    })
    await settle(60)

    const copy = SHELLS[code]
    const mainNav = container.querySelector('nav[aria-label]')
    assert.ok(mainNav, `${code}: main nav renders`)
    const inlineLinks = Array.from(container.querySelectorAll('nav[aria-label] > a'))
    assert.equal(inlineLinks.length, 5, `${code}: exactly five inline links`)
    assert.deepEqual(
      inlineLinks.map((a) => a.textContent?.trim()),
      copy.nav.items.slice(0, 5).map((item) => item.label),
      `${code}: inline labels match the first five sections`,
    )
    for (const a of inlineLinks) {
      assert.ok(a.className.includes('whitespace-nowrap'), `${code}: inline link does not wrap`)
    }

    const more = container.querySelector('[data-nav-more]') as HTMLButtonElement | null
    const panel = container.querySelector('#more-nav') as HTMLElement | null
    assert.ok(more && panel, `${code}: More button and dropdown render`)
    assert.equal(more!.textContent?.includes(copy.nav.more), true, `${code}: More button shows its localized label`)
    assert.equal(more!.getAttribute('aria-expanded'), 'false', `${code}: dropdown starts closed`)
    assert.equal(more!.getAttribute('aria-controls'), 'more-nav', `${code}: button controls the dropdown`)
    assert.equal(panel!.hidden, true, `${code}: dropdown is hidden by default`)
    const overflowLinks = Array.from(panel!.querySelectorAll('a'))
    assert.equal(overflowLinks.length, 9, `${code}: nine links in the dropdown`)
    assert.deepEqual(
      overflowLinks.map((a) => a.textContent?.trim()),
      copy.nav.items.slice(5).map((item) => item.label),
      `${code}: dropdown labels match the remaining sections in order`,
    )

    // Active section (auto-update lives in the dropdown) is highlighted.
    const activeLink = overflowLinks.find((a) => a.getAttribute('href') === '/#auto-update')
    assert.ok(activeLink, `${code}: dropdown holds the auto-update link`)
    assert.equal(activeLink!.getAttribute('aria-current'), 'location', `${code}: active dropdown link is marked`)
    assert.ok(activeLink!.className.includes('bg-raised'), `${code}: active dropdown link is highlighted`)
    assert.ok(more!.className.includes('text-fg'), `${code}: More button is highlighted while its section is active`)

    // Click opens, Escape closes and returns focus.
    await act(async () => {
      more!.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    })
    assert.equal(more!.getAttribute('aria-expanded'), 'true', `${code}: click opens the dropdown`)
    assert.equal(panel!.hidden, false, `${code}: dropdown becomes visible`)
    await act(async () => {
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    assert.equal(more!.getAttribute('aria-expanded'), 'false', `${code}: Escape closes the dropdown`)
    assert.equal(panel!.hidden, true, `${code}: dropdown hides on Escape`)
    assert.equal(document.activeElement, more, `${code}: Escape returns focus to the More button`)

    // Keyboard ArrowDown opens and focuses the first dropdown link.
    await act(async () => {
      more!.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    await settle(10)
    assert.equal(more!.getAttribute('aria-expanded'), 'true', `${code}: ArrowDown opens the dropdown`)
    assert.equal(document.activeElement, overflowLinks[0], `${code}: ArrowDown focuses the first dropdown link`)
    assert.ok(overflowLinks[0]!.className.includes('whitespace-nowrap'), `${code}: dropdown link does not wrap`)

    // A click outside closes it.
    await act(async () => {
      document.body.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true }))
    })
    assert.equal(more!.getAttribute('aria-expanded'), 'false', `${code}: outside click closes the dropdown`)
    assert.equal(panel!.hidden, true, `${code}: dropdown hides on outside click`)

    // The narrow-screen hamburger menu still renders all sections.
    const toggle = container.querySelector('[aria-controls="mobile-nav"]') as HTMLButtonElement | null
    assert.ok(toggle, `${code}: hamburger button renders`)
    await act(async () => {
      toggle!.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    })
    const mobile = container.querySelector('#mobile-nav')
    assert.ok(mobile, `${code}: mobile menu opens`)
    assert.equal(mobile!.querySelectorAll('ul > li').length, copy.nav.items.length + 2, `${code}: mobile menu lists every section plus docs and GitHub`)

    await act(async () => {
      mount.unmount()
    })
    container.remove()
    section.remove()
  }

  // 4. Header width budget at the requested viewports in PL and DE.
  for (const lang of ['pl', 'de'] as const) {
    for (const viewport of VIEWPORTS) {
      const { total, inner } = rowWidth(lang, viewport)
      assert.ok(total <= inner, `${lang} at ${viewport}px: header row ${Math.round(total)}px overflows ${inner}px`)
    }
  }

  // The source keeps the compact layout rules.
  const navSource = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  assert.ok(navSource.includes('max-w-[1280px]'), 'header keeps the narrow 1280px shell')
  assert.ok(!navSource.includes('min-[1700px]'), 'header no longer widens or reveals extra links at 1700px')
  assert.ok(navSource.includes('whitespace-nowrap'), 'nav links do not wrap')
  assert.ok(navSource.includes('aria-expanded={moreOpen}') && navSource.includes('aria-controls="more-nav"'), 'dropdown exposes its state and control id')
  assert.ok(navSource.includes("e.key !== 'Escape'"), 'Escape closes the dropdown')
  assert.ok(navSource.includes("addEventListener('mousedown'"), 'outside click closes the dropdown')
  assert.ok(navSource.includes("e.key !== 'ArrowDown'"), 'ArrowDown opens the dropdown from the keyboard')

  if (linkedNodeModules) {
    // Cleanup is registered on exit; nothing else to do here.
  }
  console.log(`PASS r586 header nav: ${LANGS.length} languages, ${VIEWPORTS.join('/')} px budgets, dropdown keyboard and outside click, mobile menu`)
}

await main()

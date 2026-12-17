/**
 * Root site "Start in 2 minutes" suite: the host configs in src/start-data.ts
 * must match console/docs/hosts/*.md byte for byte, contain environment
 * placeholders only (no token or secret values), and be rendered in all six
 * languages with copy buttons, aria-live feedback and keyboard-focusable
 * code regions.
 *
 * Run from console/:
 *   npx tsx tests/site-start-data.test.ts
 */
import assert from 'node:assert/strict'
import { access, readFile, symlink } from 'node:fs/promises'
import { unlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { START_ENDPOINT, START_HOSTS } from '../../src/start-data.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

// CI installs dependencies only under console/, while this suite renders the
// root site modules. Link console/node_modules at the repository root when a
// root install is not present so React resolves for the root site imports.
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
      // The link is already gone; nothing to clean up.
    }
  })
}

const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const

const EYEBROWS: Record<string, string> = {
  en: 'Start in 2 minutes',
  pl: 'Zacznij w 2 minuty',
  de: 'Start in 2 Minuten',
  es: 'Empieza en 2 minutos',
  fr: 'Démarrer en 2 minutes',
  uk: 'Почніть за 2 хвилини',
}
const COPIED: Record<string, string> = {
  en: 'Copied',
  pl: 'Skopiowano',
  de: 'Kopiert',
  es: 'Copiado',
  fr: 'Copié',
  uk: 'Скопійовано',
}

async function main(): Promise<void> {
  assert.equal(START_ENDPOINT, 'https://mcp.zielu.uk/mcp?profile=gateway')
  assert.deepEqual(
    START_HOSTS.map((host) => host.id),
    ['claude-code', 'cursor-vscode', 'codex'],
  )
  const blocks = START_HOSTS.flatMap((host) => host.blocks.map((block) => ({ host, block })))
  assert.equal(blocks.length, 4, 'three host cards and four config blocks')
  assert.deepEqual(blocks.map(({ block }) => block.file), ['.mcp.json', '.cursor/mcp.json', '.mcp.json', '~/.codex/config.toml'])

  // Every block matches a fenced block in the documented host file.
  const docs: Record<string, string> = {
    'claude-code.md': await readFile(join(root, 'console', 'docs', 'hosts', 'claude-code.md'), 'utf8'),
    'cursor.md': await readFile(join(root, 'console', 'docs', 'hosts', 'cursor.md'), 'utf8'),
    'vscode.md': await readFile(join(root, 'console', 'docs', 'hosts', 'vscode.md'), 'utf8'),
    'codex.md': await readFile(join(root, 'console', 'docs', 'hosts', 'codex.md'), 'utf8'),
  }
  for (const { host, block } of blocks) {
    const doc = block.doc ? docs[block.doc] : undefined
    assert.ok(doc, `${host.id} ${block.id} has a host doc`)
    assert.ok(doc.includes('```') && doc.includes(block.code), `${host.id} ${block.id} matches console/docs/hosts/${block.doc}`)
    assert.ok(block.code.includes(START_ENDPOINT), `${block.id} uses the documented endpoint`)
    assert.match(block.code, /AENV_TOKEN/, `${block.id} uses the environment variable placeholder`)
    assert.ok(!/aenv_[A-Za-z0-9]{8,}/.test(block.code), `${block.id} has no token value`)
    assert.ok(!/Bearer\s+(?!\$\{)/.test(block.code), `${block.id} has no literal bearer token`)
    assert.ok(!/sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}/.test(block.code), `${block.id} has no secret`)
  }
  assert.ok(blocks[0]!.block.code.includes('"type": "http"'), 'Claude Code declares http')
  assert.ok(blocks[1]!.block.code.includes('${env:AENV_TOKEN}'), 'Cursor uses its env interpolation')
  assert.ok(!blocks[1]!.block.code.includes('"type"'), 'Cursor has no type field')
  assert.ok(blocks[2]!.block.code.includes('"type": "http"'), 'VS Code declares http')
  assert.ok(blocks[3]!.block.code.includes('bearer_token_env_var = "AENV_TOKEN"'), 'Codex reads the env variable')

  // Section, copy button and keyboard/focus contract in source.
  const section = await readFile(join(root, 'src', 'sections', 'Start.tsx'), 'utf8')
  for (const marker of [
    'id="start"',
    'data-start-steps',
    'data-start-step',
    'data-start-hosts',
    'data-start-host=',
    'data-start-block=',
    'tabIndex={0}',
    'role="region"',
    'aria-label={s.blockAria',
    'overflow-x-auto',
    'CopyButton',
    'ariaLabel={s.copyAria',
  ]) {
    assert.ok(section.includes(marker), `Start.tsx has ${marker}`)
  }
  const copyButton = await readFile(join(root, 'src', 'components', 'CopyButton.tsx'), 'utf8')
  assert.ok(copyButton.includes('type="button"'), 'CopyButton is a native button')
  assert.ok(copyButton.includes('onClick={copy}'), 'CopyButton handles click and keyboard activation')
  assert.ok(copyButton.includes('aria-live="polite"'), 'CopyButton announces through aria-live')
  assert.ok(copyButton.includes('aria-label={ariaLabel ?'), 'CopyButton names its block')
  assert.ok(copyButton.includes('${visible} — ${ariaLabel}'), 'accessible name keeps the visible label')
  const nav = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  assert.ok(nav.includes("'start'"), 'Nav tracks the start section')

  for (const lang of LANGS) {
    const base = await readFile(join(root, 'src', 'i18n', `${lang}.ts`), 'utf8')
    assert.ok(base.includes("{ id: 'start', label:"), `${lang} nav has the start link`)
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${lang}.ts`), 'utf8')
    assert.ok(copy.includes('start: {'), `${lang} lazy copy has the start block`)
    assert.ok(copy.includes(`eyebrow: '${EYEBROWS[lang]}'`), `${lang} has a localized eyebrow`)
    for (const marker of [
      'stepsTitle:',
      'steps: [',
      'hostsTitle:',
      'hostsNote:',
      'copyAria:',
      'blockAria:',
      'readmeLabel:',
      'https://mcp.zielu.uk/mcp?profile=gateway',
      'mcp:call',
      'POST /api/tokens',
      '?profile=gateway',
      'coding',
      'full',
      'tools/list',
      'X-MCP-Profile',
      'X-MCP-Tool-Count',
      'AENV_TOKEN',
    ]) {
      assert.ok(copy.includes(marker), `${lang} start copy mentions ${marker}`)
    }
  }
  const home = await readFile(join(root, 'src', 'pages', 'Home.tsx'), 'utf8')
  assert.ok(home.includes("deferred('start'"), 'Home loads Start lazily')
  assert.ok(home.includes("import('../sections/Start')"), 'Home imports Start on demand')
  assert.ok(!home.includes("import { Start }"), 'Start is not a static import')

  // Real render of Start in all six languages with a copy click and focus checks.
  const { JSDOM } = await import('jsdom')
  const requireRoot = createRequire(join(root, 'package.json'))
  const reactRoot = requireRoot('react') as typeof import('react')
  const { act, createElement } = reactRoot
  Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/?lang=en',
    pretendToBeVisual: true,
  })
  const win = dom.window as unknown as Window & typeof globalThis
  const globals = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ]
  for (const key of globals) {
    Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
  }
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  let clipboardText = ''
  Object.defineProperty(win.navigator, 'clipboard', {
    value: { writeText: async (text: string) => { clipboardText = text } },
    configurable: true,
  })
  const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
  const { I18nProvider } = await import('../../src/i18n/index.tsx')
  const { Start } = await import('../../src/sections/Start.tsx')
  const baseCopy = {
    en: (await import('../../src/i18n/en.ts')).en,
    pl: (await import('../../src/i18n/pl.ts')).pl,
    de: (await import('../../src/i18n/de.ts')).de,
    es: (await import('../../src/i18n/es.ts')).es,
    fr: (await import('../../src/i18n/fr.ts')).fr,
    uk: (await import('../../src/i18n/uk.ts')).uk,
  }
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(createElement(I18nProvider, { initial: { lang, t: baseCopy[lang] }, children: createElement(Start) }))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    assert.ok(container.querySelector('#start'), `${lang}: start section renders`)
    assert.ok(container.textContent?.includes(EYEBROWS[lang]), `${lang}: localized eyebrow renders`)
    assert.equal(container.querySelectorAll('[data-start-step]').length, 3, `${lang}: three steps`)
    assert.equal(container.querySelectorAll('[data-start-host]').length, 3, `${lang}: three host cards`)
    const pres = Array.from(container.querySelectorAll('[data-start-block] pre')) as HTMLPreElement[]
    assert.equal(pres.length, 4, `${lang}: four config blocks`)
    for (const [index, pre] of pres.entries()) {
      const expected = blocks[index]!.block
      assert.equal(pre.textContent, expected.code, `${lang}: ${expected.id} renders exact code`)
      assert.equal(pre.getAttribute('tabindex'), '0', `${lang}: ${expected.id} is keyboard reachable`)
      assert.equal(pre.getAttribute('role'), 'region', `${lang}: ${expected.id} is a region`)
      assert.ok((pre.getAttribute('aria-label') ?? '').trim().length > 0, `${lang}: ${expected.id} has an accessible label`)
      assert.ok(pre.className.includes('overflow-x-auto'), `${lang}: ${expected.id} scrolls horizontally inside`)
    }
    const buttons = Array.from(container.querySelectorAll('[data-start-block] button')) as HTMLButtonElement[]
    assert.equal(buttons.length, 4, `${lang}: one copy button per block`)
    for (const [index, button] of buttons.entries()) {
      assert.equal(button.tagName, 'BUTTON', `${lang}: copy control ${index} is a button`)
      assert.equal(button.getAttribute('type'), 'button')
      assert.ok((button.getAttribute('aria-label') ?? '').length > 0, `${lang}: copy button names its block`)
      const live = button.querySelector('[aria-live="polite"]')
      assert.ok(live, `${lang}: copy button announces through aria-live`)
    }
    clipboardText = ''
    const first = buttons[0]!
    await act(async () => {
      first.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    assert.equal(clipboardText, blocks[0]!.block.code, `${lang}: copy writes the exact config block`)
    assert.equal(first.querySelector('[aria-live="polite"]')?.textContent, COPIED[lang], `${lang}: aria-live reports copied`)
    first.focus()
    assert.equal(win.document.activeElement, first, `${lang}: copy button takes keyboard focus`)
    rootEl.unmount()
    container.remove()
  }
  console.log('site start data tests passed: 3 host cards, 4 blocks match docs, 6 languages rendered, copy and keyboard checks')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

/*
  First-screen copy for UK. Keep this module small: it is the only
  language copy in the initial JavaScript closure. Below-the-fold copy is
  loaded on demand from the lazy copy chunks.
*/
import type { ShellCopy } from './en'
import { ISSUES, REPO, TOOL_REF } from '../../content'
import { FACTS, MEASURED } from '../../shell-facts'

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('uk-UA', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true })

const pct = (value: number, digits = 0) => `${fmt(value, digits)}\u00A0%`

const usd = (value: number) => `${fmt(value, 2)}\u00A0дол. США`


export const shellUk: ShellCopy = {
  meta: {
    title: 'MCP-AIO: найповніше робоче середовище для агента MCP',
    description: `Один сервер MCP із ${FACTS.tools} інструментами в ${FACTS.groups} групах, 53 маршрути консолі, 52 вигляди та 9\u00A0246 ключів перекладу: пам’ять, навички, файли, пісочниця, цілі, оркестратор, RAG, хостинг Docker і Cloudflare, виведення та консоль із розподілом витрат і шлюзом згоди.`,
    locale: 'uk_UA',
    imageAlt: 'Огляд консолі MCP-AIO: кількість інструментів і груп, останні трасування без помилок та аудит ефективності.',
    notFoundTitle: 'Сторінку не знайдено',
  },
  ui: {
    skipToContent: 'Перейти до вмісту',
    language: 'Мова',
    languageEn: 'Англійська',
    languageDe: 'Німецька',
    languageEs: 'Іспанська',
    languageFr: 'Французька',
    languageUk: 'Українська',
    languagePl: 'Польська',
    openMenu: 'Відкрити меню',
    closeMenu: 'Закрити меню',
    mainNav: 'Головна',
    sectionsNav: 'Розділи',
    homeLabel: 'Головна MCP-AIO',
    copy: 'Копіювати',
    copied: 'Скопійовано',
    yes: 'Так',
    no: 'Ні',
    screenshotFailed: 'Знімок екрана не завантажився.',
    screenshotNotLoaded: 'знімок не завантажено',
    source: 'джерело',
    tokensUnit: 'токенів',
    date: '15 груд. 2026',
    keysUnit: 'ключів',
  },
  brand: {
    name: 'MCP-AIO',
    tagline: 'Найповніше робоче середовище, яке може мати агент MCP',
  },
  nav: {
    items: [
      { id: 'start', label: 'Старт за 2 хв' },
      { id: 'savings', label: 'Чому це вигідно' },
      { id: 'tools', label: 'Каталог' },
      { id: 'memory-search', label: 'Пам\'ять' },
      { id: 'new-features', label: 'Нове' },
      { id: 'security', label: 'Безпека' },
      { id: 'console', label: 'Консоль' },
      { id: 'inside', label: 'Усередині' },
      { id: 'proof', label: 'Докази' },
      { id: 'verified', label: 'Перевірено' },
      { id: 'install', label: 'Встановлення' },
      { id: 'faq', label: 'Питання' },
      { id: 'auto-update', label: 'Автооновлення' },
      { id: 'whats-new', label: 'Що нового' },
    ],
    docs: 'Документація',
    github: 'GitHub',
    more: 'Ще',
  },
  shots: {
    overview: {
      alt: 'Огляд у темі «фосфор»: таблиця інструментів за групами, останні трасування з 0 помилок, виконавче резюме агента та конфігурація клієнта MCP для профілю програмування.',
      caption: `Огляд: таблиця інструментів за групами, останні трасування з 0 помилок, виконавче резюме агента та профіль програмування, який тримає в контексті ${fmt(MEASURED.manifest.coding.tools)} інструментів.`,
    },
  },
  hero: {
    eyebrow: `Сервер MCP · ${FACTS.tools} інструментів у ${FACTS.groups} групах`,
    titleOne: 'Найповніше',
    titleTwo: 'місце для роботи вашого агента',
    sub: 'Пам’ять, навички, файли, пісочниця, цілі, оркестратор, RAG, хостинг Docker, Cloudflare, виведення ШІ та консоль для людини. Один сервер MCP, одна тека на диску і жодних підписок.',
    primaryLabel: 'Побачити, чому це вигідно',
    secondaryLabel: `Усі ${FACTS.tools} інструментів`,
    notes: ['Без плати за робоче місце', 'Спочатку локально, ключі залишаються всередині', 'Усе зберігається як прості файли'],
    terminalTitle: 'MCP-AIO · одна сесія',
    terminalAria: 'Приклад сесії MCP',
    terminalLines: [
      { text: '$ agent-env-mcp --check', tone: 'cmd' },
      { text: `  tools     ${FACTS.groups} груп · ${FACTS.tools} зареєстровано`, tone: 'out' },
      { text: '  browser   готово · Chromium 141', tone: 'out' },
      { text: '  docker    готово · сервер 27.4', tone: 'out' },
      { text: '> orchestrator_claim_paths', tone: 'call' },
      { text: '  paths 3 · робочий потік аудит · оренда 30 хв', tone: 'out' },
      { text: '> memory_search "deploy backoff"', tone: 'call' },
      { text: '  1 збіг · ключ точний · фрагмент 190 символів', tone: 'out' },
      { text: '> test_run runner=vitest', tone: 'call' },
      { text: '  42 пройдено · 0 помилок · вихід 0', tone: 'out' },
      { text: '> budget_status', tone: 'call' },
      { text: `  ${pct(17.9, 1)} від ${usd(6.95)} · прогноз ${usd(5.09)} на 14 днів`, tone: 'out' },
    ],
    numbers: [
      { value: String(FACTS.tools), label: 'інструментів на одному сервері' },
      { value: String(FACTS.groups), label: 'груп, від пам’яті до аудиту' },
      { value: String(FACTS.suites), label: 'тестових наборів' },
      { value: '0', label: 'місць або ключів для старту' },
    ],
  },

  notFound: {
    eyebrow: 'Помилка 404',
    title: 'Такого інструменту немає',
    sub: 'Адреса не відповідає жодній сторінці. Можливо, вона переїхала, або в посиланні є помилка.',
    primaryLabel: 'На головну',
    secondaryLabel: 'Читати документацію',
    expectedLabel: 'очікувалося',
    pageToken: 'сторінка',
    gotLabel: 'отримано',
    undefinedToken: 'невизначено',
    lookingPrefix: 'Шукаєте щось на сторінці? ',
    separator: ', ',
    conjunction: ' та ',
    suffix: ' — за один клік.',
    links: [
      { href: '/#tools', label: 'каталог інструментів' },
      { href: '/#install', label: 'кроки встановлення' },
      { href: '/#faq', label: 'питання' },
    ],
  },

  footer: {
    blurb: 'Сервер MCP і консоль, що дають агенту програмування пам’ять, навички, файли, пісочницю, цілі, хостинг і слід аудиту, з поданням для людини, яка за цим стежить.',
    columns: [
      {
        title: 'Продукт',
        links: [
          { label: 'Чому це вигідно', href: '/#savings' },
          { label: `Усі ${FACTS.tools} інструментів`, href: '/#tools' },
          { label: 'Безпека', href: '/#security' },
          { label: 'Консоль', href: '/#console' },
          { label: 'Федерація', href: '/#federation' },
          { label: 'Встановлення', href: '/#install' },
          { label: 'Питання', href: '/#faq' },
        ],
      },
      {
        title: 'Усередині',
        links: [
          { label: 'Керування агентами', href: '/#agents' },
          { label: 'Теми й мови', href: '/#inside' },
          { label: 'Докази', href: '/#proof' },
          { label: 'Релізи', href: '/#whats-new' },
        ],
      },
      {
        title: 'Документація',
        links: [
          { label: 'README консолі', href: TOOL_REF },
          { label: 'Архітектура', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Журнал змін', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Усунення несправностей', href: TOOL_REF },
        ],
      },
      {
        title: 'Репозиторій',
        links: [
          { label: 'mcp-aio на GitHub', href: REPO },
          { label: 'Проблеми', href: ISSUES },
          { label: 'Ліцензія MIT', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · ліцензія MIT · Сервер, консоль і цей сайт живуть у репозиторії mcp-aio.',
    versionLine: (page: string, product: string) => `ця сторінка описує версію ${page} · продукт: ${product}`,
  },
}


/*
  Українська версія англійського каталогу. Така сама форма, перевірена через
  `Copy`, і завантажується лише тоді, коли вибрано українську мову.
*/
import { GROUP_COUNTS } from '../chart-data'
import { ISSUES, REPO, TOOL_REF } from '../content'
import { FACTS, MEASURED, RESULTS } from '../facts'
import type { Copy } from './en'

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('uk-UA', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true })
const pct = (value: number, digits = 0) => `${fmt(value, digits)}\u00A0%`
const usd = (value: number) => `${fmt(value, 2)}\u00A0дол. США`
const entries = GROUP_COUNTS.reduce((sum, group) => sum + group.tools, 0)
const gatewaySavedPct = Math.round((1 - MEASURED.manifest.gateway.tokens / MEASURED.manifest.full.tokens) * 100)
const date = '15 груд. 2026'
/* Ukrainian has three plural forms: one (1, 21), few (2–4), many (0, 5–20). */
const plural = (count: number, forms: { one: string; few: string; many: string }) => {
  const n = Math.abs(Math.trunc(count))
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return forms.one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms.few
  return forms.many
}
export const uk: Copy = {
  meta: {
    title: 'MCP-AIO: найповніше робоче середовище для агента MCP',
    description: `Один сервер MCP із ${FACTS.tools} інструментами в ${FACTS.groups} групах: пам’ять, навички, файли, пісочниця, цілі, оркестратор, RAG, хостинг Docker і Cloudflare, виведення та консоль із розподілом витрат і шлюзом згоди.`,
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
      { id: 'security', label: 'Безпека' },
      { id: 'console', label: 'Консоль' },
      { id: 'inside', label: 'Усередині' },
      { id: 'proof', label: 'Докази' },
      { id: 'install', label: 'Встановлення' },
      { id: 'faq', label: 'Питання' },
      { id: 'whats-new', label: 'Що нового' },
    ],
    docs: 'Документація',
    github: 'GitHub',
  },
  shots: {
    overview: {
      alt: 'Огляд у темі «фосфор»: таблиця інструментів за групами, останні трасування з 0 помилок, виконавче резюме агента та конфігурація клієнта MCP для профілю програмування.',
      caption: 'Огляд: таблиця інструментів за групами, останні трасування з 0 помилок, виконавче резюме агента та профіль програмування, який тримає в контексті 40 інструментів.',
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
  cost: {
    heading: {
      eyebrow: 'Чому це вигідно',
      title: 'Більшість часу агента втрачається на чотирьох витратах',
      sub: 'Час, гроші, контекст і ризик: кожна виміряна, жодна не заявлена без доказів.',
    },
    cards: [
      {
        kicker: 'Час',
        title: 'Знання, які ніколи не починаються з нуля',
        body: 'Пам’ять, навички, цілі, спільний план і передавання живуть в одній теці. Нова сесія читає брифінг і продовжує з того місця, де зупинилася попередня, замість того щоб заново відкривати проєкт.',
        points: [
          'Брифінг відкриває сесію з коренями, планом, назвами секретів, останніми передаваннями та записами пам’яті, що відповідають меті.',
          'Навички — це процедури, збережені один раз, із версіями, різницями та відкатом: наступний агент читає кроки, а не виводить їх заново.',
          'Два агенти в одній теці поділяють ті самі знання, з авторством кожного запису та орендою шляхів замість зіткнень.',
          'Передавання зі зробленим, наступним і блокаторами — найдешевше продовження, яке існує.',
        ],
      },
      {
        kicker: 'Гроші',
        title: 'Менші витрати моделі на завершене завдання',
        body: `Кожен виклик трасується з розміром і оціненою вартістю, інструмент бюджету прогнозує наступні 14 днів, а ${FACTS.profiles} клієнтських профілів відкривають лише ті групи, які потрібні сесії. Допоміжні інструменти виконують п’ять завдань зовсім без ключа й мережі.`,
        points: [
          `Профіль шлюзу тримає в контексті ${MEASURED.manifest.gateway.tools} інструменти: ${fmt(MEASURED.manifest.gateway.tokens)} токенів проти ${fmt(MEASURED.manifest.full.tokens)} для повного, на ${pct(gatewaySavedPct, 0)} менше токенів схеми за хід.`,
          'Каталоги, підігнані під профіль, від шлюзу до повного: сесія програмування ніколи не платить за групи, які не може викликати.',
          'П’ять локальних допоміжних інструментів — резюме, огляд різниці, повідомлення коміту, пояснення помилки та журнал змін — нічого не надсилають і нічого не коштують.',
          'Один процес на вашій машині замінює платне робоче місце для пам’яті, хостингу, попереднього перегляду й сторінки стану.',
        ],
      },
      {
        kicker: 'Ресурси',
        title: 'Найстрогіший бюджет контексту, який можна встановити',
        body: 'Вікно контексту — найдефіцитніше, що витрачає агент, і кожен результат оплачується знову на кожному наступному ході. Інструменти обмежують кожен вихід, журнал трасувань фіксує вартість, а інструменти бюджету перетворюють витрати на прогноз.',
        points: [
          'Кожен результат інструмента обмежено, початок і кінець збережено, тож один неспокійний лог не може заповнити вікно.',
          'usage_report і trace_analyze називають найважчі виклики, повторні виклики та витрачені даремно токени.',
          'Логи процесів — це кільце з курсором зсуву, тож друге читання додає, а не повторює.',
          'Фонова робота обмежена: процеси, символи логів і завершені записи мають ліміт.',
        ],
      },
      {
        kicker: 'Ризик',
        title: 'Менше ключів, менше копій, менше помилок',
        body: 'Ключі залишаються зашифрованими й ніколи не потрапляють до моделі. Файли залишаються в робочому просторі. Записи атомарні. Один відфільтрований вихід приховує збережені значення в результатах, промптах, трасуваннях, логах і відповідях API однаково.',
        points: [
          'AES-256-GCM у стані спокою; secret_list відповідає лише назвами та довжинами.',
          '{{secret:name}} підставляється всередині процесу, тож ключ API ніколи не потрапляє до промпту.',
          'Шляхи розв’язуються всередині їхнього кореня: абсолютні шляхи, виходи через .. і символічні посилання відхиляються.',
          'Правила політик і шлюз згоди ставлять людське рішення перед ризикованим викликом.',
        ],
      },
    ],
    stats: [
      { value: `${FACTS.groups}`, label: 'груп, які можна приховати', note: 'Профіль відкриває лише групи, потрібні сесії.' },
      { value: `${FACTS.profiles}`, label: 'клієнтських профілів', note: 'шлюз, мінімальний, програмування, оркестратор, дослідження, операції та повний.' },
      { value: pct(gatewaySavedPct, 0), label: 'менше схеми за хід', note: 'Профіль шлюзу тримає в контексті набір інструментів шлюзу замість каталогу.' },
    ],
    filter: {
      title: 'Скоротити каталог до першого ходу',
      body: 'Визначення інструментів оплачуються на кожному підключенні, до того як модель прочитає завдання. Профіль вибирає групи, потрібні клієнту: Cursor і Claude Code можуть працювати з профілем програмування, агент досліджень — із профілем досліджень, а профіль шлюзу ставить чотири мета-інструменти (tool_search, tool_describe, tool_dispatch, code_mode_exec) та submit_feedback перед рештою.',
      code: 'MCP_CLIENT_PROFILES = gateway · minimal · coding · orchestrator · research · ops · full',
      after: 'Сесія програмування платить за групи програмування, а не за весь каталог.',
    },
    advice: {
      title: 'Що інструменти бюджету кажуть агенту',
      items: [
        'budget_status показує витрати щодо ліміту, а budget_forecast проєктує наступні 14 днів з історії та запланованих завдань.',
        'usage_report називає найважчі виклики, повторні виклики та витрачені даремно токени.',
        'trace_analyze перетворює затримку, збої та витрати токенів на одну таблицю на інструмент.',
        'route_report показує, яка модель виконала кожне завдання, і скільки коштував би дешевший маршрут.',
      ],
    },
  },
  profiles: {
    gateway: { label: 'Шлюз', blurb: `${MEASURED.manifest.gateway.tools} інструментів шлюзу в контексті, весь каталог за tool_search.` },
    minimal: { label: 'Мінімальний', blurb: 'Пам’ять, навички, середовище та джерела. Найменша схема, яку варто мати.' },
    coding: { label: 'Програмування', blurb: 'Файли, git, тести, пісочниця, пам’ять, навички й артефакти: 40 інструментів.' },
    orchestrator: { label: 'Оркестратор', blurb: 'Оренда шляхів, контракти, цілі та передавання для кількох агентів в одній теці.' },
    research: { label: 'Дослідження', blurb: 'RAG, граф знань, веб, HTTP, промпти й джерела, лише для читання.' },
    ops: { label: 'Операції', blurb: 'Трасування, бюджет, робочі процеси, автоматизації, SQLite і міст MCP.' },
    full: { label: 'Повний', blurb: 'Кожна група реєстру, без жодного фільтра.' },
  },
  catalogue: {
    head: {
      eyebrow: 'Каталог',
      title: `${FACTS.tools} інструментів у ${FACTS.groups} групах`,
      sub: 'Кожна група, кожна кількість, кожен клієнтський профіль і те, за що кожен платить до початку завдання.',
      note: `Реєстр містить ${fmt(entries)} записів, бо три інструменти належать до двох груп; ${FACTS.tools} — кількість унікальних інструментів.`,
    },
    compare: {
      title: 'Той самий сервер у семи розмірах',
      sub: 'Кожен клієнтський профіль вирішує, яку частину каталогу сесія оплатить до того як прочитає завдання.',
      note: `Виміряно на живому tools/list із ${MEASURED.ref}, ${date}, серверним токенізатором gpt-tokenizer r50k_base (легкий BPE, ліниве завантаження), тим самим, що й трасування. Усі ${FACTS.profiles} профілів постачаються із сервером; профіль фільтрує каталог, а не запускає другий сервер. Шлюз, програмування, оркестратор, операції та повний можуть писати; мінімальний і дослідження відкриваються лише для читання.`,
      chartTitle: 'Вага tools/list на профіль, в оцінених токенах',
      logNote: 'логарифмічна шкала · одна відповідь tools/list · джерело ·',
      tableCaption: `Інструменти, групи й оцінені токени tools/list за хід для всіх семи клієнтських профілів, виміряно ${date}.`,
      columns: { profile: 'Профіль', tools: 'Інструменти', groups: 'Групи', tokens: 'Токени', saved: 'Економія' },
      source: { label: 'console/docs/proof-agent-ux/gateway.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md` },
    },
    searchLabel: 'Пошук у групах інструментів',
    searchPlaceholder: `Пошук у ${FACTS.groups} групах`,
    profileFilterAria: 'Фільтрувати за клієнтським профілем',
    all: 'Усі',
    summary: (shown: number, groups: number, count: number, meta?: { label: string; access: 'read' | 'write' }) =>
      `${fmt(shown)} з ${fmt(groups)} ${plural(groups, { one: 'групи', few: 'груп', many: 'груп' })} · ${fmt(count)} ${plural(count, { one: 'запис групи', few: 'записи групи', many: 'записів групи' })}${meta ? ` · профіль ${meta.label.toLowerCase()}, ${meta.access === 'read' ? 'лише читання' : 'запис'}` : ''}`,
    showAll: (groups: number) => `Показати всі ${fmt(groups)}`,
    noMatch: (query: string) => `Жодна група не відповідає «${query}». Спробуйте пам’ять, git, хостинг або аудит.`,
    selection: {
      heading: 'Вибір правильного інструмента',
      intro: `tool_search на ${fmt(MEASURED.selection.queries)} реалістичних командах (30 польською, 30 англійською), виміряно в профілі шлюзу.`,
      chartTitle: `Якість вибору інструментів на ${fmt(MEASURED.selection.queries)} запитах`,
      bars: [
        { label: 'top-1', value: MEASURED.selection.top1, display: pct(MEASURED.selection.top1, 1), tone: 'brand' as const },
        { label: 'top-3', value: MEASURED.selection.top3, display: pct(MEASURED.selection.top3, 1), tone: 'proof' as const },
        { label: 'MRR', value: MEASURED.selection.mrr * 100, display: fmt(MEASURED.selection.mrr, 3), tone: 'amber' as const },
      ],
      note: 'MRR — середній обернений ранг на шкалі 0–1; його смуга поділяє шкалу 0–100. джерело ·',
      tableCaption: `Точність tool_search на ${fmt(MEASURED.selection.queries)} запитах, звіт R2, виміряно ${date}.`,
      columns: { measure: 'Показник', result: 'Результат' },
      rows: [
        { label: 'точність top-1', value: `${pct(MEASURED.selection.top1, 1)} (${fmt(MEASURED.selection.hitsTop1)} з ${fmt(MEASURED.selection.queries)})` },
        { label: 'точність top-3', value: `${pct(MEASURED.selection.top3, 1)} (${fmt(MEASURED.selection.hitsTop3)} з ${fmt(MEASURED.selection.queries)})` },
        { label: 'MRR', value: `${fmt(MEASURED.selection.mrr, 3)} (${fmt(MEASURED.selection.rawMrr, 4)} без обробки)` },
        { label: 'запити без результату', value: fmt(MEASURED.selection.zeroResult) },
      ],
      source: { label: 'console/docs/proof-agent-ux/surface.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/surface.md` },
    },
    limits: {
      heading: 'Два обмеження, які тримаються',
      charsLabel: 'символів на результат',
      charsNote: `Приблизно ${fmt(MEASURED.resultCap.tokens)} токенів, ${pct(Math.round((MEASURED.resultCap.tokens / MEASURED.window) * 100), 0)} вікна на ${fmt(MEASURED.window)} токенів. Початок і кінець зберігаються.`,
      groupsLabel: 'груп у профілі програмування',
      groupsNote: 'Кожен інструмент, до якого звертається сесія програмування, і жодного, який вона не може викликати.',
    },
    reference: {
      linkLabel: 'Довідник каталогу',
      suffix: 'описує кожен інструмент, аргумент і результат.',
    },
    results: {
      eyebrow: 'Результати та помилки · 0.1.64',
      title: 'Компактні результати, зрозуміліші помилки',
      sub: `${fmt(RESULTS.tools)} часто вживаних інструментів читання й списків за замовчуванням повертають компактні рядки рішень. Кількість токенів результату падає на ${pct(RESULTS.reductionPct, 1)}, з ${fmt(RESULTS.fullTokens)} до ${fmt(RESULTS.compactTokens)}, а detail: "full" усе ще повертає повне навантаження.`,
      statValue: pct(RESULTS.reductionPct, 1),
      statLabel: 'менше токенів результату',
      statNote: `${fmt(RESULTS.fullTokens)} → ${fmt(RESULTS.compactTokens)} токенів у ${fmt(RESULTS.tools)} інструментах читання/списків.`,
      points: [
        {
          title: 'Компактні рядки за замовчуванням, повні на запит',
          body: 'Одинадцять інструментів читання/списків зберігають стабільні ідентифікатори, назву/заголовок і стан у кожному рядку; detail: "full" повертає попереднє повне навантаження.',
        },
        {
          title: 'Помилки містять підказку',
          body: 'Кожна помилка зберігає свій код і додає підказку з кроком виправлення; перевірка схеми називає поле, тип і дозволені значення.',
        },
        {
          title: 'Уточнення запитує один відсутній параметр',
          body: 'Клієнт із можливістю уточнення, який пропускає один обов’язковий параметр читання, отримує одну форму input_required (memory_get.key, fs_read.path, goal_get.goalId, handover_read.id, skill_read.name); інші клієнти зберігають помилку INVALID_ARGUMENTS із підказкою.',
        },
        {
          title: 'Пагінація курсором',
          body: 'Інструменти списків приймають cursor і limit та повертають nextCursor верхнього рівня (null на останній сторінці) і спільний об’єкт pagination; старі offset і limit усе ще працюють.',
        },
      ],
      chartTitle: `Токени результату в ${fmt(RESULTS.tools)} інструментах читання/списків: повне навантаження проти компактного замовчування`,
      chartNote: `оцінені токени, ceil(символи / 4) · джерело · console/docs/proof-agent-ux/results.md · results.json · ${date}`,
      bars: [
        { label: 'Повний', value: RESULTS.fullTokens, display: fmt(RESULTS.fullTokens), tone: 'faint' as const },
        { label: 'Компактний', value: RESULTS.compactTokens, display: fmt(RESULTS.compactTokens), tone: 'proof' as const },
      ],
      tableCaption: `Токени результату для ${fmt(RESULTS.tools)} виміряних інструментів читання/списків, повне навантаження проти компактного замовчування, виміряно ${date}.`,
      rows: [
        { label: 'Виміряно інструментів читання/списків', value: fmt(RESULTS.tools) },
        { label: 'Токени повного навантаження', value: fmt(RESULTS.fullTokens) },
        { label: 'Токени компактного замовчування', value: fmt(RESULTS.compactTokens) },
        { label: 'Зекономлено токенів', value: `${pct(RESULTS.reductionPct, 1)} (${fmt(RESULTS.savedTokens)})` },
      ],
      source: {
        label: 'джерело ·',
        links: [
          { label: 'console/docs/proof-agent-ux/results.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.md` },
          { label: 'console/docs/proof-agent-ux/results.json', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.json` },
          { label: 'console/docs/operator-runbook.md §40', href: `${REPO}/blob/main/console/docs/operator-runbook.md` },
        ],
      },
    },
    groupBars: {
      heading: 'Інструменти за групами',
      intro: `Усі ${FACTS.groups} груп реєстру, від найбільшої. Три інструменти належать до двох груп, тож смуги додаються до ${fmt(entries)} записів для ${FACTS.tools} унікальних інструментів.`,
      chartTitle: `Кількість інструментів у кожній із ${FACTS.groups} груп`,
    },
    groups: [
      { id: 'environment', name: 'Середовище' },
      { id: 'memory', name: 'Пам’ять' },
      { id: 'skills', name: 'Навички' },
      { id: 'evolution', name: 'Еволюція' },
      { id: 'graph', name: 'Граф' },
      { id: 'governance', name: 'Управління' },
      { id: 'audit', name: 'Аудит' },
      { id: 'product', name: 'Продукт' },
      { id: 'sources', name: 'Джерела' },
      { id: 'tasks', name: 'Завдання' },
      { id: 'agent_self', name: 'Сам агент' },
      { id: 'agents', name: 'Агенти' },
      { id: 'secrets', name: 'Секрети' },
      { id: 'http', name: 'HTTP' },
      { id: 'web', name: 'Веб' },
      { id: 'files', name: 'Файли' },
      { id: 'git', name: 'Git' },
      { id: 'pr', name: 'PR' },
      { id: 'deploy', name: 'Розгортання' },
      { id: 'test', name: 'Тести' },
      { id: 'outcomes', name: 'Результати' },
      { id: 'reflections', name: 'Рефлексії' },
      { id: 'promotion', name: 'Просування' },
      { id: 'trajectory', name: 'Траєкторія' },
      { id: 'evaluation', name: 'Оцінювання' },
      { id: 'routing', name: 'Маршрутизація' },
      { id: 'budget', name: 'Бюджет' },
      { id: 'optimization_advice', name: 'Поради з оптимізації' },
      { id: 'sqlite', name: 'SQLite' },
      { id: 'mcp_bridge', name: 'Міст MCP' },
      { id: 'inference', name: 'Виведення' },
      { id: 'automations', name: 'Автоматизації' },
      { id: 'sandbox', name: 'Пісочниця' },
      { id: 'traces', name: 'Трасування' },
      { id: 'handovers', name: 'Передавання' },
      { id: 'tokens', name: 'Токени' },
      { id: 'apps', name: 'Застосунки' },
      { id: 'cloudflare', name: 'Cloudflare' },
      { id: 'browser', name: 'Браузер' },
      { id: 'rag', name: 'RAG' },
      { id: 'workflows', name: 'Робочі процеси' },
      { id: 'prompts', name: 'Промпти' },
      { id: 'processes', name: 'Процеси' },
      { id: 'orchestrator', name: 'Оркестратор' },
      { id: 'dojo_scheduler', name: 'Планувальник Dojo' },
      { id: 'gateway', name: 'Шлюз' },
      { id: 'goals', name: 'Цілі' },
      { id: 'optimization_journal', name: 'Журнал оптимізації' },
      { id: 'mcp_apps', name: 'MCP Apps' },
      { id: 'artifacts', name: 'Артефакти' },
      { id: 'discovery', name: 'Виявлення' },
      { id: 'feedback', name: 'Відгуки' },
    ],
  },
  diagrams: {
    oneServer: {
      title: 'Сім клієнтських профілів, один сервер',
      desc: `Шлюз, мінімальний, програмування, оркестратор, дослідження, операції та повний — назви профілів на одному підключенні. Кожен профіль вибирає групи, які сесія може викликати. Усі сім ведуть до того самого сервера, який відповідає ${FACTS.tools} інструментами в ${FACTS.groups} групах.`,
      server: 'Один сервер',
      tools: `${FACTS.tools} інструментів`,
      groups: `${FACTS.groups} груп`,
      folder: 'одна тека',
      caption: 'Назви профілів і доступ із `src/profile-data.ts`; кількості з `src/facts.ts`, перевірені за реєстром у версії ' + FACTS.version + '. Профіль фільтрує каталог; він ніколи не запускає другий сервер.',
    },
  },
  inside: {
    heading: {
      eyebrow: 'Усередині консолі',
      title: 'Вісім тем, шість мов, один набір токенів',
      sub: 'Жодне подання консолі не називає колір чи слово; обидва походять зі сховища.',
    },
    themes: {
      title: 'Тема — це набір кольорів, а не шар фарби',
      sub: 'Вісім палітр, чотири пари контрасту й набір 81, що падає нижче порогу.',
      foldTitle: 'Таблиця тем · 8 рядків',
      required: 'текст на тлі 4.5:1 · приглушений текст на поверхні 4.5:1 · акцент на тлі 4.5:1 · акцент на поверхні 3:1',
      columns: { theme: 'Тема', accent: 'Акцент', contrast: 'Контраст' },
      defaultLabel: 'типова',
      looks: {
        phosphor: 'Ретро-термінал: чорне скло, помаранчевий фосфор, лінії розгортки',
        paper: 'Світла й мінімальна: білі картки, чорнильний текст',
        graphite: 'Темно-сіра з холодним синім акцентом',
        sand: 'Теплий бежевий і коричневий, зручний при денному світлі',
        nord: 'Холодний синьо-сірий у північному стилі',
        contrast: 'Чорний і білий із яскравими сигналами, для слабкого зору',
        solarized: 'Solarized Light: кремовий папір, бірюзове чорнило',
        pastel: 'М’який рожевий і фіолетовий, приглушений контраст',
      },
      note: 'Набір 82 далі сканує кожен рядок під console/src і падає на варіанті dark:, відтінку палітри, довільному класі кольору або зашифрованому в коді кольорі графіка. Є один виняток: зразки попереднього перегляду, які мають показати іншу тему до її вибору.',
      source: { label: 'console/docs/themes.md', href: `${REPO}/blob/main/console/docs/themes.md` },
    },
    languages: {
      title: 'Польська за замовчуванням, шість мов у консолі',
      subInline: `Один каталог на мову, ${fmt(7827)} ключів, перемикається без перезавантаження.`,
      stats: [
        { value: fmt(7827), label: 'ключів у кожному каталозі', note: 'pl.ts — це список ключів; en.ts, de.ts, es.ts, uk.ts і fr.ts несуть ті самі 7\u00A0827 ключів.' },
        { value: '6', label: 'активних мов', note: 'pl, en, de, es, uk і fr підключені в console/src/lib/i18n.ts.' },
        { value: '50', label: 'маршрутів консолі', note: 'Усі 50 маршрутів перевірено на 375/768/1024/1440 px шістьма мовами: 0 переповнень, 0 польського тексту англійською і 0 зауважень макета 18 грудня 2026.' },
        { value: '14', label: 'польських літер у коді', note: 'Один файл, src/server/trace-prompt-optimizer.ts. Список відставання дозволяє їм зменшуватися, але ніколи не рости.' },
      ],
      keysHeading: 'Ключі в кожному активному каталозі',
      keysChartTitle: 'Ключі перекладу в кожному активному каталозі',
      keysFoldTitle: 'Таблиця ключів · 8 рядків',
      keysTableCaption: 'Ключі на активний каталог і маршрути, які їх читають',
      keysTableHeaders: { measure: 'Показник', value: 'Значення' },
      keysIn: (id: string) => `ключів у ${id}.ts`,
      consoleRoutes: 'маршрутів консолі',
      polishLetters: 'польських літер у коді',
      points: [
        { title: 'Без перезавантаження', body: 'Налаштування → Мова, рядок бічної панелі й екран входу перемикають мову. App встановлює її до рендерингу дерева й перемальовує кожне подання.' },
        { title: 'Текст сервера теж слідує', body: 'console/src/server/i18n-server.ts визначає ?lang, потім Accept-Language, потім польську, для pl, en, de, es, uk і fr. Демонстраційні записи й текст сервера відповідають цією мовою.' },
        { title: 'Множина й дати через Intl', body: 'plural() вибирає форму через Intl.PluralRules, а formatNumber, formatDate і formatRelative використовують pl-PL, en-GB, de-DE, es-ES, uk-UA або fr-FR, тож підпис таблиці й вісь графіка збігаються.' },
        { title: 'Французька приходить у ввічливій формі', body: 'Французька («vous») постачається шостим каталогом у console/src/lib/locales/fr.ts, із перемикачем мови, ?lang=fr і поточним аудитом 50 маршрутів у console/docs/proof-i18n/widths.md.' },
      ],
      sources: [
        { label: 'console/src/lib/i18n.ts', href: `${REPO}/blob/main/console/src/lib/i18n.ts` },
        { label: 'console/docs/proof-i18n/uk/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/uk/audit.md` },
        { label: 'console/docs/proof-i18n/fr/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/fr/audit.md` },
        { label: 'console/docs/proof-i18n/widths.md', href: `${REPO}/blob/main/console/docs/proof-i18n/widths.md` },
        { label: 'console/docs/i18n-backlog.json', href: `${REPO}/blob/main/console/docs/i18n-backlog.json` },
      ],
    },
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
  catalogSearch: {
    eyebrow: 'Пошук у каталозі',
    title: 'Знайдіть інструмент, не підключаючи сервер',
    sub: 'Браузер читає справжній знімок із репозиторію. Виберіть групу або введіть, що потрібно; назви й описи залишаються англійською, бо саме так сервер їх віддає.',
    open: 'Відкрити пошук у каталозі',
    openHint: 'Індекс інструментів завантажується лише після натискання.',
    loading: 'Завантаження індексу інструментів…',
  },
  faq: {
    heading: {
      eyebrow: 'Питання',
      title: 'Питання перед першим встановленням',
      sub: 'Ключі, вартість, дані, хости й обмеження — відповіді так, як відповідає репозиторій.',
    },
    items: [
      {
        q: 'Чи потрібен ключ API для старту?',
        a: 'Ні. Встановіть пакет, зареєструйте його у своєму хості, і працюватимуть усі локальні інструменти: файли, пам’ять, навички, git, тести, SQLite та пісочниця. П’ять допоміжних інструментів — резюме, огляд різниці, повідомлення коміту, пояснення помилки й журнал змін — відповідають із наданого тексту без ключа й мережі. Ключ потрібен лише для виведення та функцій, які викликають модель.',
      },
      {
        q: 'Чи є пакет у npm?',
        a: 'Ще ні. Зберіть його в репозиторії через npm pack і встановіть архів, як показують три кроки вище. Встановлена копія працює зі свого node_modules і ніколи не звертається назад до робочої копії.',
      },
      {
        q: 'З якими хостами він працює?',
        a: 'Працюють усі двадцять хостів із console/docs/hosts, зокрема Claude Code, Cursor, VS Code і Kiro.',
      },
      {
        q: 'Де живуть мої дані?',
        a: 'В одній теці, AGENT_ENV_HOME. Стан — JSON і SQLite, навички — теки з SKILL.md, секрети — зашифровані файли з правами 0600. Ніщо не ховається в базі, яку ви не можете прочитати: ls, diff, tar і rm працюють із нею.',
      },
      {
        q: 'Скільки коштує робота?',
        a: 'Ліцензія MIT, без робочих місць, підписки чи хостингового плану. Ви платите за модель, якою вже користуєтеся, а інструменти бюджету вимірюють, обмежують і прогнозують ці витрати до того, як вони вас здивують. Локальні допоміжні інструменти не коштують нічого.',
      },
      {
        q: 'Чи можуть два агенти ділити одну теку?',
        a: 'Так. Обидва читають ту саму пам’ять, навички, цілі й передавання, і кожен запис фіксує агента та сесію. Оренда шляху не пускає двох агентів до тих самих файлів, контракт фіксує інтерфейс до того, як хтось пише код, а передавання віддає роботу далі зі зробленим, наступним і блокаторами.',
      },
      {
        q: 'Чи потрібні Docker або браузер?',
        a: 'Ні. Docker потрібен лише для хостингових інструментів app_*, браузер родини Chromium — лише для browser_*, а токен Cloudflare — лише для Pages. Усе інше працює з самим Node.',
      },
      {
        q: 'Як це тестується?',
        a: `${fmt(FACTS.suites)} тестових наборів запускають сервер і консоль на тимчасовій домашній теці, тож справжні дані ніколи не зачіпаються. Окремі завдання використовують справжній Docker і справжній Chromium. CI запускає ті самі набори на кожен push у main.`,
      },
      {
        q: 'Як тримати контекст малим?',
        a: `Виберіть клієнтський профіль: програмування тримає в контексті ${fmt(MEASURED.manifest.coding.tools)} інструментів із ${fmt(MEASURED.manifest.coding.groups)} груп, шлюз — ${fmt(MEASURED.manifest.gateway.tools)} інструментів замість ${fmt(MEASURED.manifest.full.tools)}. Кожен результат також обмежено, тож один довгий лог не заповнить вікно.`,
      },
      {
        q: 'Які є обмеження?',
        a: 'Прямо сказано в «Доказах»: пісочниця ізольована політикою, а не гіпервізором; пошук RAG використовує лексичний індекс із токенізацією, що враховує код, і на замороженому наборі з 40 питань міряє медіану 67,38 мс на 393 файлах і 5367 фрагментах; браузер читає одну сторінку за виклик; Pages перевірено на локальній заміні, а не на справжньому акаунті.',
      },
    ],
    noAnswerPrefix: 'Немає відповіді тут?',
    issueLabel: 'Відкрити issue',
    noAnswerSuffix: 'і відповідь потрапить до цього списку.',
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
}

import type { MemorySearchCopy } from './memory-search-en'

export const memorySearchUk: MemorySearchCopy = {
  eyebrow: 'Пам\'ять і пошук',
  title: 'Нотатки, що повертаються, коли вони потрібні',
  sub: (toolCount, profileCount, totalProfiles, group) =>
    `${toolCount} інструментів у групі ${group} зберігають, шукають, перелічують і консолідують нотатки. ${profileCount} з ${totalProfiles} профілів клієнта перелічують їх напряму; профіль gateway дістає їх через tool_search і tool_dispatch.`,
  demo: {
    title: 'Питання надходить. Збережений факт повертається.',
    questionBadge: 'питання',
    question: 'Де лежить runbook резервного копіювання?',
    queryLabel: 'пошук',
    query: 'memory_search("де runbook резервної копії")',
    hitBadge: 'збіг memory_search → memory_get',
    noteKey: 'r344/profile-coding/notes/runbook',
    noteValue: 'The backup runbook lives in docs/runbook.md and restores from the nightly archive.',
    caption: 'Збережена нотатка походить із тесту просторів імен R461 у console/tests/state.test.ts; питання та шлях пошуку — ілюстративні.',
  },
  cards: {
    saveTitle: 'Зберегти нотатку',
    saveBody: (keyMax, valueMax, tagsMax, tagMax) =>
      `memory_set зберігає нотатку під ієрархічним ключем (до ${keyMax} символів) зі значенням до ${valueMax} символів і до ${tagsMax} тегів по ${tagMax} символів кожен. mode — overwrite або append; memory_get повертає одну нотатку цілком за ключем.`,
    searchTitle: 'Знайти нотатку за словами',
    searchBody: (excerptChars, excerptBefore, defaultLimit, maxLimit) =>
      `memory_search перевіряє ключі, теги та значення без урахування регістру. Точний збіг усього запиту дає 10 для ключа, 6 для тегів і 5 для значення; кожне слово додає 4, 3 або 2. Збіг повертає уривок із ${excerptChars} символів, що починається до ${excerptBefore} символів перед знайденим місцем, ${defaultLimit} збігів на сторінку за замовчуванням і до ${maxLimit}; заміщені нотатки приховані, доки includeSuperseded не true.`,
    recallTitle: 'Згадати без точних слів',
    recallBody: (dim, cosine, questions, paraphrase, ragProfiles, ragGroup) =>
      `memory_search потребує спільного слова. rag_search (група ${ragGroup}, перелічують ${ragProfiles}) додає локальний векторний шлях: ${dim}-вимірний int8-ембедер хешує слова, триграми символів, біграми слів і польсько-англійський глосарій, а потім змішує лексичну оцінку з векторним косинусом. Суто векторний збіг потребує косинуса щонайменше ${cosine} і спільної триграми. Заморожений набір із ${questions} питань перевіряє recall@1 і recall@5; другий набір додає ${paraphrase} перефразованих питань.`,
    recallLimit: 'Це не мовна модель: збіг потребує спільного слова, n-грами символів або терміна глосарію. Локальний ембедер працює офлайн без мережевого виклику.',
  },
  isolation: {
    title: 'Один профіль зберігає власні нотатки',
    body: 'Батьківський шлях до останньої косої риски — це простір імен нотатки. Дедуплікація та заміщення порівнюють нотатки лише в межах одного простору імен, тож нотатка за шляхом одного профілю ніколи не перезаписує й не виводить з обігу нотатку іншого. Перелік із prefix показує лише один профіль.',
    keysLabel: 'Той самий факт, два шляхи профілю',
    gatewayKey: 'r344/profile-gateway/notes/runbook',
    codingKey: 'r344/profile-coding/notes/runbook',
    sameFact: 'Збереження того самого речення під обома ключами створює дві нотатки й не змінює першу.',
    profilesLabel: 'Профілі, що перелічують інструменти пам\'яті',
    gateway: (reachTools) => `gateway не має прямого інструменту пам'яті; він дістає їх через ${reachTools}.`,
    listPrefix: 'memory_list із prefix "r344/profile-coding" повертає лише нотатки цього профілю.',
  },
  statsTitle: 'Числа з коду сервера',
  stats: {
    tools: 'Інструменти пам\'яті · група',
    profiles: 'Профілі, що перелічують їх напряму',
    keyMax: 'Максимальна довжина ключа (символи)',
    valueMax: 'Максимальне значення нотатки (символи)',
    tags: 'Теги на нотатку · символів кожен',
    duplicate: 'Поріг майже дублікатів (Jaccard)',
    searchLimit: 'Збіги пошуку за замовчуванням / макс.',
    listLimit: 'Рядки списку за замовчуванням / макс.',
    ragChunks: 'Максимум фрагментів індексу RAG',
    ragBytes: 'Максимум байтів RAG текст / вектор',
    vectorDim: 'Локальні виміри вектора (int8)',
    vectorCosine: 'Мінімальний косинус, суто векторний збіг',
    frozenSet: 'Заморожені питання recall + перефрази',
    gate: 'Мінімум recall@1 / recall@5',
    latency: 'Медіана / p95 максимум recall (мс)',
  },
  statsNote: (version, reachTools) =>
    `Прочитано зі схем інструментів, сховищ і конфігурації воріт recall у v${version} скриптом scripts/memory-data.mjs. Профіль gateway не має прямого інструменту пам'яті; він дістає їх через ${reachTools}.`,
  sourceLabel: 'Джерела',
}

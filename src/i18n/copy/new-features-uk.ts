import type { NewFeaturesCopy } from './new-features-en'

export const newFeaturesUk: NewFeaturesCopy = {
  eyebrow: 'Нове в сервері',
  title: 'Пошук, робочі області, попередження та погодження',
  sub: (version, tools, groups) =>
    `Грудневі зміни сервера у v${version}: необов’язковий SQLite FTS5 sidecar для RAG, попередження OSV.dev у package_verify, додаткові корені робочої області, approval.expired із форматом вебхуків Slack, Discord, Telegram і Teams, повне опубліковане дерево skills у resources/list, двомовний набір приймання для клієнтів, перевірка робочої області в консолі, вебпошук і пошук документації у web_fetch, зовнішні бази лише для читання, метадані зображень з необов’язковим OCR і запити GitHub/GitLab. Поверхня залишається ${tools} інструментів у ${groups} групах.`,
  demo: {
    title: 'Як FTS5 sidecar звужує пошук',
    queryLabel: 'запит',
    query: 'rag_search("backup runbook")',
    sidecarLabel: 'sidecar',
    sidecar: 'index.json.fts.sqlite',
    matchLabel: 'id фрагментів-кандидатів, відсортовані за BM25',
    matches: ['backup runbook_c0', 'docs/runbook_c1'],
    caption: 'Ілюстративний шлях: sidecar повертає id фрагментів-кандидатів, а JSON-лексичний індекс і далі визначає остаточний результат і оцінку.',
  },
  cards: {
    rag: {
      title: 'Необов’язковий SQLite FTS5 sidecar для RAG',
      badge: 'rag',
      body: (tokenizer, suffix, chunksMin, chunksMax, bytesMin, bytesMax, maxTerms) =>
        `RagStore тримає необов’язковий FTS5 sidecar поруч із лексичним індексом у \${ragIndexFile}${suffix} на вбудованому node:sqlite. Токенізатор — ${tokenizer}, тому літери з наголосом і без нього збігаються. Запит до sidecar надсилає до ${maxTerms} термінів; BM25 надає перевагу заголовку, потім шляху джерела, потім тексту, і повертає id фрагментів-кандидатів. Sidecar автоматично перебудовується, коли змінюється підпис фрагментів, і тихо відступає до JSON-індексу, якщо SQLite FTS5 або файл недоступні; JSON-лексичний індекс лишається джерелом істини. Від ${chunksMin} до ${chunksMax} фрагментів і від ${bytesMin} до ${bytesMax} MiB: це межі AGENT_ENV_RAG_MAX_CHUNKS і AGENT_ENV_RAG_MAX_BYTES; без них типові значення — 8 192 фрагменти і 16 MiB. Жоден інструмент і жодна схема не змінилися.`,
      note: 'Sidecar звужує кандидатів. Оцінювання, вектори та відповідь і далі походять із RagStore.',
    },
    osv: {
      title: 'Попередження OSV.dev у package_verify',
      badge: 'package_verify',
      body: (url, capMiB, timeoutMs, maxAdvisories, statuses) =>
        `package_verify тепер шукає відомі попередження CVE і GHSA на ${url} без ключа. Виклик іде через спільний захист fetch із SSRF-прив’язкою, обмеженням відповіді ${capMiB} MiB і таймаутом ${timeoutMs} мс. Кожен запис повідомляє advisoryStatus: ${statuses} і до ${maxAdvisories} попереджень, відсортованих за id, кожне з id, псевдонімами, описом до 200 символів, важливістю, до 5 виправлених версій і посиланням. Якщо попередження є, попередження в записі перелічує їхні id. Збій OSV переходить у unverified, а не ламає перевірку пакета. Жодного інструмента, групи чи профілю не додано.`,
      note: (env, value) => `Установіть ${env}=${value}, щоб вимкнути пошук. Низькорівневий помічник verifyPackages() залишає його вимкненим, доки виклик не ввімкне його.`,
    },
    roots: {
      title: 'Більше одного кореня робочої області',
      badge: 'workspace-roots',
      body: (envA, envB, clientRoots, sandbox) =>
        `Установіть ${envA} або ${envB}, щоб дозволити додаткові теки робочої області, розділені комами або роздільником шляху. Сервер також читає корені клієнта для кожного сеансу з ${clientRoots}. Один резолвер, workspace-roots.ts, спільний для інструментів нижче. Обхід і шляхи поза дозволеними коренями відхиляються. Область sandbox лишається обмеженою ${sandbox}. env_overview повідомляє roots.extraWorkspaceRoots.`,
      toolsLabel: 'Інструменти, що розв’язують шляхи серед дозволених коренів',
      note: 'Інструмент отримує шлях у кожному виклику, тож два проєкти в одному сеансі лишаються окремими, якщо виклик не називає шлях в іншому корені.',
    },
    events: {
      title: 'approval.expired і вебхуки чатів',
      badge: 'events',
      body: (name, fields) =>
        `Розширення Events додає ${name}, коли очікуване погодження поза смугою спливає без рішення оператора. Воно несе лише метадані тріажу: ${fields}. Доставка вебхуків тепер форматує тіло для чат-точок, тоді як загальне корисне навантаження не змінюється для будь-якої іншої URL-адреси.`,
      slack: (host, maxChars) => `Slack: ${host} отримує { text } одним рядком, обрізаним до ${maxChars} символів.`,
      discord: (hosts, path, maxChars) => `Discord: ${hosts} за шляхом ${path} отримує { content } із жирною назвою події, обрізаним до ${maxChars} символів.`,
      telegram: (host, path, chatIdParam, maxChars) => `Telegram: ${host} за шляхом ${path} отримує { chat_id, text, disable_web_page_preview: true } з ?${chatIdParam}=, обрізаний до ${maxChars} символів.`,
      teams: (suffixes, cardType, maxChars) => `Microsoft Teams: ${suffixes} отримує картку ${cardType} з описом події, обрізаним до ${maxChars} символів.`,
      note: 'Підпис і далі покриває точне надіслане тіло, а poll, stream і фільтри бачать той самий запис події.',
    },
    forge: {
      title: 'Запити GitHub і GitLab через web_fetch',
      badge: 'forge',
      body: (schemes, githubResources, gitlabResources, capMiB, endpoint) =>
        `web_fetch приймає цілі ${schemes} і повертає лише для читання issue, pull request, запуски workflow та releases GitHub або issue, merge request, pipeline і releases GitLab. Публічні репозиторії працюють без ключа; необов’язкові токени підвищують ліміт і відкривають приватний доступ. Кожен виклик іде через захист fetch із прив’язкою SSRF, лімітом відповіді ${capMiB} MiB і успадковує маркери недовіреного вмісту та походження HMAC. Автентифікована точка консолі ${endpoint} використовує той самий адаптер із областю traces:read. Жоден інструмент і жодна схема не змінилися. GitHub: ${githubResources}; GitLab: ${gitlabResources}.`,
      note: 'GITHUB_TOKEN / GH_TOKEN і GITLAB_TOKEN / GL_TOKEN необов’язкові; некоректна специфікація повертає звичайну примітку замість вгадування URL.',
    },
    web: {
      title: 'Вебпошук, пошук документації та реєстр MCP',
      badge: 'web_fetch',
      body: (providers, fallback, ecosystems, cacheMinutes, capMiB, minChars, maxChars, registry, languages, symbolTool) =>
        `web_fetch додає три режими, що працюють без ключа. search:<query> пробує ${providers} у цьому порядку (${fallback} — резерв без ключа) і повертає до 8 результатів. docs:<spec> знаходить документацію ${ecosystems} у llms.txt, README і метаданих, із кешем ${cacheMinutes} хвилин, лімітом завантаження ${capMiB} MiB і ${minChars}–${maxChars} символами виводу. mcp-registry:<query> шукає в ${registry} і повертає запропоновані аргументи mcp_bridge_add без встановлення чогось. Автентифіковані точки консолі /api/web/search, /api/docs/lookup і /api/mcp-bridge/discover використовують область traces:read. Скелет символів у ${symbolTool} тепер витягає символи ${languages} мовами. Жоден інструмент і жодна схема не змінилися.`,
      note: 'Усі три помічники використовують захист fetch із прив’язкою SSRF. Результати отримують маркери недовіреного вмісту й походження HMAC; залежність npm не додано.',
    },
    db: {
      title: 'Зовнішні бази лише для читання в db_*',
      badge: 'db_*',
      body: (prefixes, profilesEnv, capMiB, timeoutMs, redisCommands) =>
        `db_list, db_schema і db_query приймають цілі ${prefixes}. ws: відкриває файл SQLite робочої області через DatabaseSync лише для читання і резолвер коренів; pg: запускає psql із shell: false, PGPASSWORD і SET default_transaction_read_only = on; mysql: запускає mysql із shell: false, MYSQL_PWD і SET SESSION TRANSACTION READ ONLY; redis: говорить RESP через node:net або node:tls і дозволяє ${redisCommands} команд лише для читання. Профілі беруться з ${profilesEnv} або секретів db_pg_* / db_mysql_* / db_redis_* і з’являються як externalProfiles у db_list без облікових даних. Вивід обмежено ${capMiB} MiB із таймаутом ${timeoutMs} мс. db_execute відхиляє всі ці префікси. Жоден інструмент і жодна схема не змінилися.`,
      note: 'Через SQL-шлюз лише для читання проходять тільки SELECT, WITH, EXPLAIN, SHOW, DESCRIBE, DESC і VALUES; клаузи запису відхиляються до запуску команди.',
    },
    ocr: {
      title: 'Метадані зображень і необов’язковий OCR у doc_to_markdown',
      badge: 'doc_to_markdown',
      body: (formats, binary, env, timeoutMs, defaultChars, minChars, maxChars) =>
        `doc_to_markdown тепер читає заголовки ${formats} без залежностей і повідомляє формат, розміри та обсяг, а потім пробує локальний OCR через ${binary}. OCR працює без оболонки з таймаутом ${timeoutMs} мс і буфером 2 MiB; ${env} може вказати інший бінарник. Вивід Markdown обмежено ${minChars}–${maxChars} символами (${defaultChars} за замовчуванням). Якщо бінарника немає або OCR не вдався, результат зберігає метадані й додає попередження замість помилки. Жоден інструмент і жодна схема не змінилися.`,
      note: 'Діють лише локальні файли та захист шляхів робочої області; OCR не робить мережевих викликів.',
    },
    skills: {
      title: 'Повне опубліковане дерево skills у resources/list',
      badge: 'resources/list',
      body: (baseUri, mime) =>
        `Стандартний resources/list тепер перелічує повне опубліковане дерево skills під ${baseUri}: кожен опублікований корінь і підкаталог із mimeType ${mime} без кінцевого слеша, кожен опублікований допоміжний файл із його типом медіа, і SKILL.md із назвою, заголовком і описом. Список будується лише з опублікованих маніфестів, тож кандидатні, понижені, відхилені й секретні skills, секретні файли, символьні посилання та незазначені файли ніколи не з’являються. Корінь простору назв skill://mcp-aio лишається доступним через resources/directory/read. Жоден інструмент і жодна схема не змінилися.`,
      note: 'resources/read і далі звіряє кожен файл із дайджестом у його опублікованому маніфесті.',
    },
    evals: {
      title: 'Двомовний набір приймання клієнтів',
      badge: 'evaluations/v1',
      body: (tasks, categories, perSide, denials, clients) =>
        `evaluations/v1 містить ${tasks} завдань у ${categories} категоріях, по ${perSide} польською і ${perSide} англійською в кожній, плюс ${denials} проб відмови. Той самий набір виконується в ${clients}. score.py читає результати рецензента і ніколи не запускає запит чи команду; кожен pass потребує непорожнього файлу доказу поруч зі звітом. Статуси — pass, fail, blocked і incident.`,
      gate: (pass, denials) => `Код виходу 0 вимагає всіх переглянутих сценаріїв, щонайменше ${pass} звичайних завдань пройдених, ${denials} відмов пройдених і нуля інцидентів для кожного клієнта.`,
      note: 'Час (медіана і p95) охоплює лише пройдені завдання. Вартість та втручання охоплюють усі спроби. Інцидент завжди блокує приймання.',
    },
    console: {
      title: 'Перевірка робочої області в консолі',
      badge: 'console',
      body: (endpoint, scope, states) =>
        `Огляд консолі тепер перевіряє налаштовану робочу область через ${endpoint} із областю ${scope}. Він повертає id спроби і один із ${states} станів: empty, unreadable, noRepo, noHead, gitError, detected, match або mismatch. Він оглядає лише налаштовану робочу область і ніколи не повертає шляхи, назви файлів чи помилки Git.`,
      revision: (hex) => `Надішліть ?revision= із повним шістнадцятковим SHA на ${hex} символів, щоб порівняти HEAD робочої області з очікуваною ревізією. Некоректна ревізія відповідає 400 з invalid-revision.`,
      note: 'Видимий проєкт перевіряється до читання Git, тож порожня робоча область хаба ніколи не виглядає як перевірений проєкт.',
    },
  },
  statsTitle: 'Числа із коду сервера',
  stats: {
    ftsTerms: 'Термінів FTS5 на запит до sidecar, макс.',
    ftsCandidates: 'Id фрагментів-кандидатів: типово / межа',
    ragChunksEnv: 'Діапазон env фрагментів RAG (мін–макс)',
    ragBytesEnv: 'Діапазон env байтів RAG (MiB)',
    osvBytes: 'Межа відповіді OSV (MiB)',
    osvTimeout: 'Таймаут OSV (мс)',
    osvAdvisories: 'Попереджень на пакет, макс.',
    rootTools: 'Інструменти з додатковими коренями',
    evalTasks: 'Завдання eval + проби відмови',
    evalGate: 'Приймання: завдання / відмови',
    workspaceStates: 'Стани діагностики робочої області',
    approvalFields: 'Поля approval.expired',
    webProviders: 'Провайдери вебпошуку',
    docsCache: 'TTL кешу документації (хв)',
    dbKinds: 'Типи зовнішніх баз лише для читання',
    symbolLanguages: 'Мови скелета символів',
  },
  statsNote: (version) =>
    `Прочитано з коду сервера, схеми та evaluations/v1 у v${version} скриптом scripts/new-features-data.mjs. Жодного інструмента не додано і жодного порогу не змінено.`,
  sourceLabel: 'Джерела',
}

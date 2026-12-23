import type { NewFeaturesCopy } from './new-features-en'

export const newFeaturesUk: NewFeaturesCopy = {
  eyebrow: 'Нове в сервері',
  title: 'Пошук, робочі області, попередження та погодження',
  sub: (version, tools, groups) =>
    `Грудневі зміни сервера у v${version}: необов’язковий SQLite FTS5 sidecar для RAG, попередження OSV.dev у package_verify, додаткові корені робочої області, approval.expired із форматом вебхуків Slack, Discord, Telegram і Teams, повне опубліковане дерево skills у resources/list, двомовний набір приймання для клієнтів, перевірка робочої області в консолі, вебпошук і пошук документації у web_fetch, зовнішні бази лише для читання, метадані зображень з необов’язковим OCR і запити GitHub/GitLab, діагностику компіляторів і лінтерів, конвертацію OpenDocument/EPUB/пошти/календаря, дослідницькі канали, інспектор Docker/Compose лише для читання та імпорт skills із публічних Git-репозиторіїв, пошук пакетів у реєстрах, валідацію конфігурації робочої області, конвертацію JSONL/SVG, перевірку стану сервісів, спільного доктора робочої області та вбудовані playbooks у skill_read. Поверхня залишається ${tools} інструментів у ${groups} групах.`,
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
    diagnostics: {
      title: 'Діагностика компіляторів і лінтерів через /api/code/diagnostics',
      badge: 'diagnostics',
      body: (f) =>
        `Консоль тепер запускає перевірки компіляторів і лінтерів лише для читання в дозволеному корені робочої області. Автовизначення використовує файли конфігурації й обирає ${f.tools} для ${f.languages}: tsc --noEmit, ruff або pyright для Python, go vet ./... та cargo check --message-format=json. Команди працюють без оболонки з таймаутом ${f.timeout} і буфером виводу ${f.maxBytes}; результати сортуються за файлом, рядком і стовпцем і обмежені ${f.maxItems} елементами. Автентифікована точка ${f.endpoint} з областю ${f.scope} приймає ?path=. і ?tool=auto, тримає шляхи в резолвері коренів і повертає ok, tool, cwd, лічильники, truncated, diagnostics і note. Жоден інструмент і жодна схема не змінилися.`,
      note: (tool, field) => `${tool} тепер повертає ${field} із визначення файлів конфігурації без запуску дочірнього процесу.`,
    },
    docs: {
      title: 'Конвертація OpenDocument, EPUB, EML та ICS і RAG із урахуванням документів',
      badge: 'doc_to_markdown',
      body: (f) =>
        `convertDocument і doc_to_markdown тепер читають шість додаткових форматів: ${f.converters}. OpenDocument охоплює .odt, .ods та .odp; EPUB читає container.xml і spine OPF до ${f.chapters} розділів; EML обробляє заголовки, multipart, quoted-printable, base64 і запасний HTML; ICS розбирає складені рядки VEVENT і VTODO за RFC 5545. Таблиці ODT, аркуші ODS і таблиці CSV зупиняються на ${f.tableRows} рядках. rag_index_workspace тепер конвертує й індексує ${f.formats}. Конвертований документ може мати до ${f.maxMiB} MiB, а його Markdown обмежений ${f.maxChars} символами; текстові файли зберігають межу ${f.maxTextBytes} байтів. Жоден інструмент і жодна схема не змінилися.`,
      note: 'Нечитабельні документи й порожні конвертації пропускаються під час індексації RAG і не зривають увесь запуск робочої області.',
    },
    intel: {
      title: 'Дослідницькі канали, Вікіпедія та дані CVE/OSV у web_fetch',
      badge: 'web_fetch',
      body: (f) =>
        `web_fetch тепер приймає ${f.schemes}. rss: і feed: розбирають RSS 2.0 та Atom із CDATA й декодуванням сутностей, до ${f.rssItems} елементів. sitemap: читає urlset і sitemapindex, до ${f.sitemapEntries} записів. arxiv: шукає за ID або запитом і повертає до ${f.arxivPapers} робіт із до ${f.authors} авторами та PDF-посиланнями. wiki: повертає підсумок Wikipedia REST для англійської або <lang>/<title>, з витягом до ${f.wikiChars} символів. cve: і osv: повертають деталі OSV.dev /v1/vulns/<id> до ${f.osvDetails} символів, до ${f.osvAliases} псевдонімів, ${f.osvAffected} записів affected і ${f.osvRefs} посилань. Кожен режим використовує захищений від SSRF fetch із власними лімітами байтів: канали ${f.feedMiB} MiB, карта сайту ${f.sitemapMiB} MiB, Вікіпедія ${f.wikiKiB} KiB і OSV ${f.osvMiB} MiB. Автентифікована точка ${f.endpoint} використовує область ${f.scope}. Жоден інструмент і жодна схема не змінилися.`,
      note: 'Неправильний префікс, ID, код мови або URL повертає просту помилку; нічого не вгадується.',
    },
    containers: {
      title: 'Інспекція Docker і Compose лише для читання',
      badge: 'app_list',
      body: (f) =>
        `app_list тепер додає ${f.appsListFields}. hostContainers походить із docker ps -a --no-trunc --format '{{json .}}' із таймаутом ${f.timeout}, лише для читання, без оболонки й до ${f.maxContainers} контейнерів; кожен запис має ${f.idChars}-символьний id, назву, образ, статус, стан, порти, час створення та мітки проєкту й сервісу Compose. composeFiles перевіряє чотири кореневі файли ${f.composeFiles} до ${f.maxComposeKiB} KiB кожен і подає сервіси, образи, порти та лише назви ключів середовища, ніколи значення. Якщо Docker недоступний, список лишається доступним без контейнерів. Автентифікована точка ${f.endpoint} з областю ${f.scope} повертає engine, containers і composeFiles. ${f.testField} також повертає виявлені ланцюжки діагностичних інструментів без запуску команди. Жоден інструмент і жодна схема не змінилися.`,
      note: 'Значення середовища Compose ніколи не повертаються; читаються лише назви ключів і оголошені порти.',
    },
    skillRepo: {
      title: 'Skills із будь-якого публічного Git-репозиторію',
      badge: 'skill_browse',
      body: (f) =>
        `skill_browse і skill_import приймають repo: owner/repo, owner/repo@skill, сторінку GitHub, GitLab, Codeberg або skills.sh чи будь-який публічний https Git URL, з необов’язковими ref і path; skill_import із all: true встановлює всі знайдені skills. Імпорт зберігає всю теку skill, включно зі скриптами, посиланнями й бінарними файлами, а символьні посилання та приховані файли потрапляють у skippedFiles. Межі — ${f.maxFiles} файлів і ${f.maxTotalMiB} MiB на skill через ${f.envTotal}, а також ${f.maxSkillKiB} KiB на SKILL.md через ${f.envSkill}. Повторний імпорт того самого вмісту нічого не записує (unchanged); інший вміст потребує overwrite: true, а локальні файли, яких немає в репозиторії, лишаються в extraFiles. skill_read приймає file і повертає текст або бінарний data URL. Git працює під захистом SSRF із таймаутом ${f.gitTimeout}, без хуків, фільтрів, облікових даних і символьних посилань; нічого не виконується, приватні репозиторії не підтримуються, знахідки сканера отруєння повертаються як warnings, а імпортовані skills лишаються кандидатами брами. Жодного інструмента, групи чи профілю не додано.`,
      note: (tools) => `${tools}: відсутній репозиторій, невідомий ref або URL із обліковими даними повертає зрозумілу помилку й нічого не записує.`,
    },
    pkgAudit: {
      title: "Пошук пакетів у реєстрах і аудит залежностей",
      badge: "pkg:",
      body: (f) =>
        `web_fetch приймає pkg:<екосистема>/<назва> для ${f.ecosystems}: npm, PyPI, crates.io, проксі Go і Docker Hub, і повертає останню версію, ліцензію, якщо реєстр її надає, опис до ${f.descriptionChars} символів, головну сторінку й додаткові дані реєстру. Виклики використовують захищене від SSRF завантаження з лімітом відповіді ${f.maxRegistryMiB} MiB і таймаутом ${f.timeout} (мінімум ${f.timeoutMin}). Автентифікована точка ${f.endpoint} з областю ${f.scope} аудитує залежності runtime із SBOM робочої області: ?limit= типово ${f.auditLimitDefault}, обмежений ${f.auditLimitMin}–${f.auditLimitMax}, із ${f.concurrency} паралельними перевірками й таймаутом ${f.lookupTimeout} на перевірку. Кожен запис має статус ${f.statuses}; невдалі перевірки лишаються unverified і не зривають аудит. Жоден інструмент і жодна схема не змінилися.`,
      note: "Аудит читає лише залежності runtime і ніколи не встановлює, не оновлює й не запускає пакети.",
    },
    configValidate: {
      title: "Валідація конфігурації, Dockerfile і Actions, а також конвертація JSONL і SVG",
      badge: "config-validate",
      body: (f) =>
        `Консоль валідує конфігурацію робочої області без дочірніх процесів: синтаксис JSON (коментарі дозволені в tsconfig, jsconfig і файлах .vscode), версії з зірочкою, HTTP-адреси та скрипти встановлення в package.json, базові образи без версії, віддалений ADD, curl/wget у конвеєрі до оболонки, вписані в ENV/ARG секрети й відсутній USER у Dockerfile, а також workflow GitHub Actions із pull_request_target і ref pull request head, рухомими гілками дій, permissions: write-all і ненадійними виразами github.event у кроках run. ${f.rules} правил перевіряють до ${f.maxFiles} файлів до ${f.maxFileKiB} KiB на глибині ${f.depth}, пропускають ${f.ignoredDirs} каталогів збірки й залежностей і зупиняються на ${f.maxFindings} знахідках. GET ${f.endpoint} з областю ${f.scope} повертає лічильники, truncated і знахідки; шляхи лишаються в резолвері коренів робочої області. doc_to_markdown і convertDocument також конвертують JSONL/NDJSON (до ${f.jsonlMaxLines} записів, таблиця до ${f.jsonlMaxKeys} ключів) і SVG (заголовок, опис, розмір, viewBox і до ${f.svgTextMaxNodes} текстових вузлів). Жоден інструмент і жодна схема не змінилися.`,
      note: "JSONL і SVG обробляються в конвертації doc_to_markdown; список форматів rag_index_workspace не змінився.",
    },
    statusDoctor: {
      title: "Перевірка стану сервісів і спільний доктор робочої області",
      badge: "status:",
      body: (f) =>
        `web_fetch приймає status:<сервіс> для ${f.aliases} і будь-яку адресу Statuspage v2 (до https-адреси без .json додається /api/v2/summary.json), використовуючи захищене від SSRF завантаження з лімітом ${f.maxBytesMiB} MiB і таймаутом ${f.timeout} (мінімум ${f.timeoutMin}). Він повертає індикатор і опис сторінки, до ${f.degradedMax} компонентів не в стані operational і до ${f.incidentMax} активних інцидентів через ${f.webIntelEndpoint}. Автентифікована точка ${f.doctorEndpoint} з областю ${f.doctorScope} створює один звіт лише для читання: метрики проєкту, підсумок SBOM, аудит ключів середовища, валідацію конфігурації, ланцюжки діагностичних інструментів і кількість файлів Compose. Оцінка починається з ${f.scoreStart} і лишається в ${f.scoreMin}–${f.scoreMax} із оцінкою ${f.grades}: помилки конфігурації коштують до ${f.errorPenalty}, попередження до ${f.warningPenalty}, відсутні ключі шаблону середовища до ${f.envPenalty}, а відсутність тестів або CI по ${f.missingTestsPenalty}. Він повертає до ${f.maxRecommendations} рекомендацій і ${f.topFindings} головних знахідок, тримає шляхи в резолвері коренів робочої області й не запускає дочірніх процесів. Жоден інструмент і жодна схема не змінилися.`,
      note: "Перевірка стану читає лише публічні дані статусу; доктор працює лише для читання й ніколи не змінює робочу область.",
    },
    builtinSkills: {
      title: "skill_read читає вбудовані playbooks",
      badge: "skill_read",
      body: (f) =>
        `skill_read тепер розпізнає ${f.count} вбудованих playbooks (${f.playbooks}) як вбудовані skills. Передайте коротку назву ${f.prefix}<id> або точний URI ${f.baseUri}${f.prefix}<id>/${f.files}; запис має джерело builtin, один файл ${f.files}, YAML frontmatter і текст playbook. Читання вбудованого playbook нічого не записує. Збережена skill із тією самою короткою назвою все одно має пріоритет; точний URI skill:// вибирає вбудовану копію. Вбудована skill не має теки на диску, тож file повертає для неї помилку, а перевірка секретів виконується перед поверненням playbook. Жодного інструмента, групи чи профілю не додано.`,
      note: "Вбудовані playbooks лишаються лише для читання; польський посібник першого підключення є документацією і не записує жодного запису skill.",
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
    diagTools: 'Інструменти діагностики компіляторів і лінтерів',
    docFormats: 'Формати документів, які конвертуються й індексуються',
    intelModes: 'Режими каналів і досліджень у web_fetch',
    containerCap: 'Макс. контейнерів хоста для читання',
    skillRepoFiles: 'Макс. файлів на skill із репозиторію',
    pkgEcosystems: "Екосистеми пакетів у pkg:",
    depAuditLimit: "Ліміт аудиту залежностей: типово / макс.",
    configFiles: "Перевірені файли конфігурації, макс.",
    configRules: "Правила валідації конфігурації та CI",
    statusAliases: "Псевдоніми сервісів Statuspage",
    playbooks: "Вбудовані playbooks у skill_read",
  },
  statsNote: (version) =>
    `Прочитано з коду сервера, схеми та evaluations/v1 у v${version} скриптом scripts/new-features-data.mjs. Жодного інструмента не додано і жодного порогу не змінено.`,
  sourceLabel: 'Джерела',
}

/*
  Refreshes the real console captures shown by the #console gallery.

  It builds the local console client once, starts console/server.ts on a free
  loopback port in demo mode, signs in with a one-time token, and captures
  every combination of 8 themes and 3 routes in all six console languages
  (pl, en, de, es, fr, uk) at 1440x900 with deviceScaleFactor 2 (2880x1800
  PNG). It also captures the eight new views (healthCost, quality, learning,
  search, feedback, feedbackReview, discovery and deliveries) in the default
  phosphor theme and all six languages. That is 192 captures and 396 WebP files
  at 640 and 1280 pixels, plus a narrow 300/450 pixel pair for the health and
  cost element capture. The health and cost captures take element screenshots
  of the view at 1440x900 and 390x844 and check the summary, all seven profile
  cost rows, the four code_health actions and the changed-only toggle. The
  discovery captures open the real ?view=discovery route
  from GET /api/discovery and check the card name, the current card version, catalog
  specVersion 0.9, remotes, Skills/Tasks/Events extensions, feedback media type,
  ETag/304/406 probes and the raw JSON copy control. The deliveries captures
  seed the R109 webhook log in the temporary AGENT_ENV_HOME, open the real
  ?view=deliveries route from GET /api/events/deliveries and check the summary,
  byResult, filters, table, replay badge and privacy markers. The feedbackReview
  captures open ?view=feedback with the R117 review statuses, suspicious marker,
  status counts, review actions and quarantine dialog check. WebP quality is 26
  so the 32-shot lazy set plus the narrow pair stays under 1.8 MB per language
  after adding the health and cost pair. The
  temporary AGENT_ENV_HOME holds
  a usage-learning.json seed with transitions, hint statistics and failure
  counters so the learning route shows the next-tool hint and failed-calls
  sections from the real server API; those captures scroll to the live section
  so both sections are visible in the 1440x900 viewport. The search captures
  fill the query field with a localized example and wait for real scored hits
  from the live tool catalog. The feedback captures seed feedback.jsonl in
  the temporary home, open the real ?view=feedback route from GET /api/feedback and
  apply the type=bug and range=week filters through the UI. A second feedback
  tile (feedbackReview) shows the review statuses, status counts and actions.

  Every capture checks the rendered console DOM: the html lang, the localized
  navigation, route heading and table headers must match the console locale
  catalogue for that language. A missing locale, a missing translation or a
  failed capture stops the script with a non-zero exit code before the old
  manifest or image folder is replaced. There is no fallback to Polish.

  The script writes:
  - public/images/gallery/<sha256-prefix>/<lang>-<theme>-<route>-<width>.webp
  - src/console-gallery.generated.json (canonical manifest with all entries)
  - src/console-gallery-data/gallery-<lang>.json (lazy per-language slice)

  Requirements: root and console dependencies installed, plus Chromium. Point
  UI_PROOF_BROWSER at a browser binary, or keep one in the Playwright cache
  (~/.cache/ms-playwright). Run from the repository root:

    node scripts/capture-console-gallery.mjs
*/
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CONSOLE_ROOT = join(ROOT, 'console')
const PUBLIC_GALLERY = join(ROOT, 'public', 'images', 'gallery')
const MANIFEST_FILE = join(ROOT, 'src', 'console-gallery.generated.json')
const LANGUAGE_DATA_DIR = join(ROOT, 'src', 'console-gallery-data')

const LANGS = ['pl', 'en', 'de', 'es', 'fr', 'uk']
const VIEWPORT = { width: 1440, height: 900 }
const DEVICE_SCALE = 2
const WIDTHS = [640, 1280]
const NARROW_WIDTHS = [300, 450]
const HEALTH_COST_NARROW_VIEWPORT = { width: 390, height: 844 }
const HEALTH_COST_ROUTE = 'healthCost'
const WEBP_QUALITY = 26

const THEMES = ['phosphor', 'paper', 'graphite', 'sand', 'nord', 'contrast', 'solarized', 'pastel']
const ROUTES = ['overview', 'costs', 'audit']
const NEW_VIEW_ROUTES = ['healthCost', 'quality', 'learning', 'search', 'feedback', 'feedbackReview', 'discovery', 'deliveries']
const NEW_VIEW_THEME = 'phosphor'
const NEW_VIEW_QUERIES = {
  pl: 'zapisz notatkę w pamięci',
  en: 'save a note in memory',
  de: 'eine Notiz im Gedächtnis speichern',
  es: 'guarda una nota en la memoria',
  fr: 'enregistrer une note en mémoire',
  uk: 'зберегти нотатку в памʼяті',
}

const THEME_NAMES = {
  pl: {
    phosphor: 'Retro terminal',
    paper: 'Papier',
    graphite: 'Grafit',
    sand: 'Piasek',
    nord: 'Nord',
    contrast: 'Wysoki kontrast',
    solarized: 'Solarized',
    pastel: 'Pastel',
  },
  en: {
    phosphor: 'Retro terminal',
    paper: 'Paper',
    graphite: 'Graphite',
    sand: 'Sand',
    nord: 'Nord',
    contrast: 'High contrast',
    solarized: 'Solarized',
    pastel: 'Pastel',
  },
  de: {
    phosphor: 'Retro-Terminal',
    paper: 'Papier',
    graphite: 'Graphit',
    sand: 'Sand',
    nord: 'Nord',
    contrast: 'Hoher Kontrast',
    solarized: 'Solarized',
    pastel: 'Pastell',
  },
  es: {
    phosphor: 'Terminal retro',
    paper: 'Papel',
    graphite: 'Grafito',
    sand: 'Arena',
    nord: 'Nord',
    contrast: 'Alto contraste',
    solarized: 'Solarized',
    pastel: 'Pastel',
  },
  fr: {
    phosphor: 'Terminal rétro',
    paper: 'Papier',
    graphite: 'Graphite',
    sand: 'Sable',
    nord: 'Nord',
    contrast: 'Contraste élevé',
    solarized: 'Solarized',
    pastel: 'Pastel',
  },
  uk: {
    phosphor: 'Ретро-термінал',
    paper: 'Папір',
    graphite: 'Графіт',
    sand: 'Пісок',
    nord: 'Nord',
    contrast: 'Високий контраст',
    solarized: 'Solarized',
    pastel: 'Пастель',
  },
}

const ROUTE_ALT = {
  pl: {
    overview: 'widok Przeglądu z kartami liczników, tabelą narzędzi według grup i panelem konfiguracji klienta MCP',
    costs: 'widok Kosztów z budżetami tokenów, tabelą najdroższych narzędzi i podziałem kosztów według profilu',
    audit: 'widok Dziennika z filtrami wywołań i tabelą wywołań narzędzi z czasem, sesją i wynikiem',
    quality: 'widok Jakości wyszukiwania narzędzi z wykresem pierwszych przebiegów do control12, panelem ślepego pomiaru bazowego vs po poprawkach, tabelą zestawów pomiarowych, grupą tuningową i sumą zbiorczą',
    learning: 'widok Nauki z użycia ze zrzutem przewiniętym do danych z serwera: podpowiedź następnego narzędzia, nieudane wywołania i najczęściej używane narzędzia',
    search: 'widok Próbnika wyszukiwania z polem zapytania, wpisanym zapytaniem i listą trafień z punktacją oraz powodami',
    feedback: 'widok Zgłoszeń agenta z filtrami typu, narzędzia i zakresu czasu, aktywnym filtrem typu i licznikami z GET /api/feedback',
    feedbackReview: 'widok Feedbacku agentów z prawdziwego GET /api/feedback: statusy new, reviewed i quarantined (Nowy, Sprawdzony, W kwarantannie), znacznik suspicious, akcje Oznacz jako sprawdzony, Przenieś do kwarantanny i Przywróć jako nowy przez POST /api/feedback/:id/review, dialog potwierdzenia kwarantanny, filtr statusu z liczbą wpisów w każdym statusie z statusCounts przed filtrem statusu, jeden komunikat aria-live i czytelny błąd 401/403 bez traces:write',
    discovery: 'widok Karty serwera i katalogu z lokalnego GET /api/discovery: serverInfo io.github.LukaszZAtos/agent-env, wersja karty {version}, specVersion katalogu 0.9, remotes, rozszerzenia Skills, Tasks i Events, typ mediów punktu zgłoszeń application/json, odpowiedzi ETag/304/406 i surowy JSON z kopiowaniem',
    deliveries: 'widok Dostarczeń zdarzeń z lokalnego GET /api/events/deliveries: podsumowanie prób, dostarczonych i nieudanych z rozkładem byResult dla przefiltrowanego zbioru przed limitem, filtry wyniku i subskrypcji, limit i paginacja kursorami, lista bez treści, adresów URL, nagłówków i sekretów oraz wiersz ręcznego replay z nowym webhook-id msg_replay_… i replay: true',
  },
  en: {
    overview: 'the Overview view with counter cards, the tool table by group and the MCP client configuration panel',
    costs: 'the Costs view with token budgets, the most expensive tools table and cost by profile',
    audit: 'the Audit log view with call filters and a table of tool calls with time, session and result',
    quality: 'the Tool search quality view with the first-run chart through control12, the blind baseline vs after-fix panel, the measurement sets table, the tuning sets group and the combined row',
    learning: 'the Usage learning view scrolled to live server data: next-tool hint statistics, failed calls and most-used tools',
    search: 'the Search probe view with a query field, a filled query and a list of scored hits with reasons',
    feedback: 'the Agent feedback view with type, tool and time-range filters, an active type filter and counters from GET /api/feedback',
    feedbackReview: 'the Agent feedback review view from the real GET /api/feedback: review status new, reviewed and quarantined labels, a suspicious marker, Mark as reviewed, Move to quarantine and Restore as new through POST /api/feedback/:id/review, a quarantine confirmation dialog, a status filter with counts per status from statusCounts before the status filter, one aria-live notice and a readable 401/403 error without traces:write',
    discovery: 'the Server card & catalog view from the real GET /api/discovery: serverInfo io.github.LukaszZAtos/agent-env, the current card version, catalog specVersion 0.9, remotes, Skills, Tasks and Events extensions, feedback endpoint media type application/json, ETag/304/406 probes and raw JSON with copy',
    deliveries: 'the Event deliveries view from the local GET /api/events/deliveries: attempts, delivered and failed summary with the byResult breakdown for the filtered set before the limit, outcome and subscription filters, limit and cursor pagination, a list without content, URLs, headers or secrets, and a manual replay row with a new msg_replay_… webhook-id and replay: true',
  },
  de: {
    overview: 'die Übersicht mit Kennzahlenkarten, der Werkzeugtabelle nach Gruppen und der MCP-Client-Konfiguration',
    costs: 'die Kostenansicht mit Token-Budgets, der Tabelle der teuersten Werkzeuge und der Kostenverteilung nach Profil',
    audit: 'die Protokollansicht mit Aufruf-Filtern und einer Tabelle der Werkzeugaufrufe mit Zeit, Sitzung und Ergebnis',
    quality: 'die Ansicht Qualität der Werkzeugsuche mit dem Diagramm der ersten Läufe bis control12, der Ansicht Baseline vs. nach Korrekturen, der Tabelle der Messsätze, der Tuning-Gruppe und der Summenzeile',
    learning: 'die Ansicht Nutzungslernen mit Live-Daten vom Server: Hinweis auf das nächste Werkzeug, fehlgeschlagene Aufrufe und meistgenutzte Werkzeuge',
    search: 'die Ansicht Suchprobe mit Abfragefeld, eingegebener Frage und einer Liste bewerteter Treffer mit Gründen',
    feedback: 'die Ansicht Agent-Rückmeldungen mit Filtern für Typ, Werkzeug und Zeitraum, aktivem Typfilter und Zählern aus GET /api/feedback',
    feedbackReview: 'die Ansicht Agenten-Feedback aus dem echten GET /api/feedback: Prüfstatus new, reviewed und quarantined, eine suspicious-Markierung, Als geprüft markieren, In Quarantäne verschieben und Als neu wiederherstellen über POST /api/feedback/:id/review, ein Quarantäne-Bestätigungsdialog, ein Statusfilter mit Zahlen je Status aus statusCounts vor dem Statusfilter, eine aria-live-Meldung und ein lesbarer 401/403-Fehler ohne traces:write',
    discovery: 'die Ansicht Serverkarte & Katalog aus dem echten GET /api/discovery: serverInfo io.github.LukaszZAtos/agent-env, Kartenversion {version}, Katalog-specVersion 0.9, remotes, Erweiterungen Fähigkeiten, Aufgaben und Ereignisse, Medientyp des Feedback-Endpunkts application/json, ETag/304/406-Prüfungen und rohes JSON mit Kopieren',
    deliveries: 'die Ansicht Ereigniszustellungen aus dem lokalen GET /api/events/deliveries: Zusammenfassung der Versuche, zugestellten und fehlgeschlagenen mit der byResult-Verteilung für die gefilterte Menge vor dem Limit, Filter für Ergebnis und Abonnement, Limit und Cursor-Paginierung, eine Liste ohne Inhalt, URLs, Header oder Geheimnisse sowie eine manuelle Wiederholungszeile mit neuer webhook-id msg_replay_… und replay: true',
  },
  es: {
    overview: 'la vista Resumen con tarjetas de recuento, la tabla de herramientas por grupo y el panel de configuración del cliente MCP',
    costs: 'la vista Costes con presupuestos de tokens, la tabla de herramientas más caras y el coste por perfil',
    audit: 'la vista Registro con filtros de llamadas y una tabla de llamadas a herramientas con hora, sesión y resultado',
    quality: 'la vista Calidad de la búsqueda de herramientas con el gráfico de primeras ejecuciones hasta control12, el panel de base ciega frente a tras corregir, la tabla de conjuntos de medición, el grupo de ajuste y la fila combinada',
    learning: 'la vista Aprendizaje por uso con datos en vivo del servidor: sugerencia del siguiente recurso, llamadas fallidas y herramientas más usadas',
    search: 'la vista Sonda de búsqueda con un campo de consulta, una consulta escrita y una lista de resultados puntuados con motivos',
    feedback: 'la vista Comentarios de agentes con filtros de tipo, herramienta y rango de tiempo, un filtro de tipo activo y contadores de GET /api/feedback',
    feedbackReview: 'la vista Feedback de agentes del GET /api/feedback real: estados de revisión new, reviewed y quarantined, una marca suspicious, Marcar como revisado, Mover a cuarentena y Restaurar como nuevo mediante POST /api/feedback/:id/review, un diálogo de confirmación de cuarentena, un filtro de estado con recuentos por estado de statusCounts antes del filtro de estado, un aviso aria-live y un error legible 401/403 sin traces:write',
    discovery: 'la vista Tarjeta del servidor y catálogo del GET /api/discovery real: serverInfo io.github.LukaszZAtos/agent-env, versión de la tarjeta {version}, specVersion del catálogo 0.9, remotes, extensiones Habilidades, Tareas y Eventos, tipo de medios del punto de comentarios application/json, pruebas ETag/304/406 y JSON sin procesar con copia',
    deliveries: 'la vista Entregas de eventos del GET /api/events/deliveries local: resumen de intentos, entregados y fallidos con el desglose byResult para el conjunto filtrado antes del límite, filtros de resultado y suscripción, límite y paginación por cursor, una lista sin contenido, URL, cabeceras ni secretos, y una fila de repetición manual con nuevo webhook-id msg_replay_… y replay: true',
  },
  fr: {
    overview: 'la vue Vue d’ensemble avec les cartes de compteurs, le tableau des outils par groupe et le panneau de configuration du client MCP',
    costs: 'la vue Coûts avec les budgets de tokens, le tableau des outils les plus coûteux et le coût par profil',
    audit: 'la vue Journal avec les filtres d’appels et un tableau des appels d’outils avec heure, session et résultat',
    quality: 'la vue Qualité de la recherche d’outils avec le graphique des premières exécutions jusqu’à control12, le panneau base à l’aveugle vs après corrections, le tableau des jeux de mesure, le groupe de réglage et la ligne combinée',
    learning: 'la vue Apprentissage par l’usage avec les données en direct du serveur : suggestion du prochain outil, appels échoués et outils les plus utilisés',
    search: 'la vue Sonde de recherche avec un champ de requête, une requête saisie et une liste de résultats notés avec leurs raisons',
    feedback: 'la vue Retours des agents avec filtres de type, d’outil et de période, un filtre de type actif et les compteurs de GET /api/feedback',
    feedbackReview: 'la vue Feedback des agents du vrai GET /api/feedback : statuts de révision new, reviewed et quarantined, un marqueur suspicious, Marquer comme vérifié, Mettre en quarantaine et Rétablir comme nouveau via POST /api/feedback/:id/review, une boîte de dialogue de confirmation de quarantaine, un filtre de statut avec les nombres par statut de statusCounts avant le filtre de statut, une annonce aria-live et une erreur lisible 401/403 sans traces:write',
    discovery: 'la vue Carte du serveur et catalogue du vrai GET /api/discovery : serverInfo io.github.LukaszZAtos/agent-env, version de la carte {version}, specVersion du catalogue 0.9, remotes, extensions Compétences, Tâches et Événements, type de média du point de retours application/json, contrôles ETag/304/406 et JSON brut avec copie',
    deliveries: 'la vue Livraisons d’événements du GET /api/events/deliveries local : résumé des tentatives, livrées et échouées avec la répartition byResult pour l’ensemble filtré avant la limite, filtres de résultat et d’abonnement, limite et pagination par curseur, une liste sans contenu, URL, en-têtes ni secrets, et une ligne de rejeu manuel avec un nouvel webhook-id msg_replay_… et replay: true',
  },
  uk: {
    overview: 'вигляд «Огляд» з картками показників, таблицею інструментів за групами та панеллю налаштування клієнта MCP',
    costs: 'вигляд «Витрати» з бюджетами токенів, таблицею найдорожчих інструментів і розподілом витрат за профілем',
    audit: 'вигляд «Журнал» з фільтрами викликів і таблицею викликів інструментів із часом, сесією та результатом',
    quality: 'вигляд «Якість пошуку інструментів» з графіком перших прогонів до control12, панеллю сліпої бази проти результату після виправлень, таблицею наборів вимірювання, групою налаштування й підсумковим рядком',
    learning: 'вигляд «Навчання з використання» з живими даними сервера: підказка наступного інструмента, невдалі виклики та найуживаніші інструменти',
    search: 'вигляд «Проба пошуку» з полем запиту, введеним запитом і списком оцінених результатів із причинами',
    feedback: 'вигляд «Відгуки агентів» із фільтрами типу, інструмента й діапазону часу, активним фільтром типу та лічильниками з GET /api/feedback',
    feedbackReview: 'вигляд «Фідбек агентів» із реального GET /api/feedback: статуси перегляду new, reviewed і quarantined, позначка suspicious, дії «Позначити як перевірений», «Перемістити в карантин» і «Відновити як новий» через POST /api/feedback/:id/review, діалог підтвердження карантину, фільтр статусу з лічильниками statusCounts перед фільтром статусу, одне повідомлення aria-live і зрозуміла помилка 401/403 без traces:write',
    discovery: 'вигляд «Картка сервера й каталог» із реального GET /api/discovery: serverInfo io.github.LukaszZAtos/agent-env, версія картки {version}, specVersion каталогу 0.9, remotes, розширення Навички, Завдання й Події, тип медіа точки відгуків application/json, перевірки ETag/304/406 і сирий JSON із копіюванням',
    deliveries: 'вигляд «Доставки подій» із локального GET /api/events/deliveries: підсумок спроб, доставлених і невдалих із розподілом byResult для відфільтрованого набору до ліміту, фільтри результату й підписки, ліміт і курсорна пагінація, список без вмісту, URL-адрес, заголовків і секретів та рядок ручного повтору з новим webhook-id msg_replay_… і replay: true',
  },
}

const HEALTH_COST_ALT = {
  pl: 'widok Zdrowia repozytorium i kosztu narzędzi z tabelą kosztu tools/list siedmiu profili MCP, czterema licznikami code_health (martwy kod, duplikacja, cykle importu, złożoność) i przełącznikiem Tylko zmienione',
  en: 'the Repository health and tool cost view with the tools/list cost table for all seven MCP profiles, four code_health counts (dead code, duplication, import cycles, complexity) and the Changed only toggle',
  de: 'die Ansicht Repository-Zustand und Werkzeugkosten mit der tools/list-Kostentabelle aller sieben MCP-Profile, vier code_health-Zählern (toter Code, Duplikation, Importzyklen, Komplexität) und dem Schalter Nur geänderte',
  es: 'la vista Salud del repositorio y coste de herramientas con la tabla de coste tools/list de los siete perfiles MCP, cuatro recuentos de code_health (código muerto, duplicación, ciclos de importación, complejidad) y el interruptor Solo modificados',
  fr: 'la vue Santé du dépôt et coût des outils avec le tableau de coût tools/list des sept profils MCP, quatre compteurs code_health (code mort, duplication, cycles d’importation, complexité) et le commutateur Modifiés uniquement',
  uk: 'вигляд «Стан репозиторію та вартість інструментів» з таблицею вартості tools/list для семи профілів MCP, чотирма лічильниками code_health (мертвий код, дублювання, цикли імпорту, складність) і перемикачем «Лише змінені»',
}

const NARROW_ALT = {
  pl: 'szeroko\u015b\u0107 w\u0105ska 390 px',
  en: 'narrow width 390 px',
  de: 'schmale Breite 390 px',
  es: 'ancho estrecho 390 px',
  fr: 'largeur étroite 390 px',
  uk: 'вузька ширина 390 px',
}

const altText = (lang, theme, route, version) => {
  const themeName = THEME_NAMES[lang][theme]
  const routeDescription = route === HEALTH_COST_ROUTE ? HEALTH_COST_ALT[lang] : ROUTE_ALT[lang][route]
  const description = routeDescription.replace('{version}', version)
  const captureLang = lang.toUpperCase()
  if (lang === 'pl') return `Zrzut konsoli MCP-AIO w motywie ${themeName}: ${description}. Wersja ${version}, język zrzutu ${captureLang}.`
  if (lang === 'en') return `Screenshot of the MCP-AIO console in the ${themeName} theme: ${description}. Version ${version}, capture language ${captureLang}.`
  if (lang === 'de') return `Screenshot der MCP-AIO-Konsole im Theme ${themeName}: ${description}. Version ${version}, Sprache der Aufnahme ${captureLang}.`
  if (lang === 'es') return `Captura de la consola MCP-AIO con el tema ${themeName}: ${description}. Versión ${version}, idioma de captura ${captureLang}.`
  if (lang === 'fr') return `Capture de la console MCP-AIO avec le thème ${themeName} : ${description}. Version ${version}, langue de capture ${captureLang}.`
  if (lang === 'uk') return `Знімок консолі MCP-AIO у темі ${themeName}: ${description}. Версія ${version}, мова знімка ${captureLang}.`
  throw new Error(`No alt template for language ${lang}`)
}

const narrowAltText = (lang, theme, route, version) => `${altText(lang, theme, route, version)} ${NARROW_ALT[lang]}.`

const NAV_KEYS = [
  'navShort.overview',
  'navShort.health-cost',
  'navShort.costs',
  'navShort.audit',
  'navShort.quality',
  'navShort.learning',
  'navShort.search',
  'navShort.feedback',
  'navShort.discovery',
  'navShort.deliveries',
]
const ROUTE_UI = {
  healthCost: {
    heading: 'healthCost.title',
    columns: [
      'healthCost.cost.col.profile',
      'healthCost.cost.col.tools',
      'healthCost.cost.col.tokens',
      'healthCost.cost.col.chars',
    ],
    labels: [
      'healthCost.subtitle',
      'healthCost.cost.title',
      'healthCost.health.title',
      'healthCost.health.changedOnly',
      'healthCost.health.ref',
      'healthCost.action.dead_code',
      'healthCost.action.duplication',
      'healthCost.action.cycles',
      'healthCost.action.complexity',
    ],
  },
  overview: {
    heading: 'tools.groups.title',
    columns: ['tools.groups.column.group', 'tools.groups.column.count', 'tools.groups.column.tools'],
  },
  costs: {
    heading: 'costs.title',
    columns: [
      'costs.table.tool',
      'costs.table.calls',
      'costs.table.tokens',
      'costs.table.resultTokens',
      'costs.table.share',
    ],
  },
  audit: {
    heading: 'audit.title',
    columns: [
      'audit.table.time',
      'audit.table.tool',
      'audit.table.session',
      'audit.table.duration',
      'audit.table.result',
    ],
  },
  quality: {
    heading: 'quality.title',
    columns: [
      'quality.table.set',
      'quality.table.queries',
      'quality.table.firstTop1',
      'quality.table.afterFix',
    ],
  },
  learning: {
    heading: 'learning.title',
    columns: [
      'learning.table.set',
      'learning.table.role',
      'learning.table.before',
      'learning.table.after',
      'learning.table.delta',
    ],
    liveTool: 'memory_get',
    sections: ['learning.transitions.title', 'learning.failures.title'],
  },
  search: {
    heading: 'search.title',
    columns: [],
    field: 'search.form.queryLabel',
    query: NEW_VIEW_QUERIES,
    expectTool: 'memory_set',
  },
  feedback: {
    heading: 'feedback.title',
    columns: [],
    labels: [
      'feedback.filters.title',
      'feedback.filters.type',
      'feedback.filters.allTypes',
      'feedback.filters.range',
      'feedback.filters.clear',
      'feedback.type.bug',
      'feedback.list.title',
      'feedback.summary.shown',
    ],
    filter: { type: 'bug', range: 'week' },
    expectFiltered: 3,
  },
  feedbackReview: {
    heading: 'feedback.title',
    columns: [],
    navId: 'feedback',
    view: 'feedback',
    labels: [
      'feedback.title',
      'feedback.filters.title',
      'feedback.filters.status',
      'feedback.filters.allStatuses',
      'feedback.filters.type',
      'feedback.status.new',
      'feedback.status.reviewed',
      'feedback.status.quarantined',
      'feedback.counts.byStatus',
      'feedback.badge.suspicious',
      'feedback.list.title',
      'feedback.note',
      'feedback.review.actionsLabel',
      'feedback.review.markReviewed',
      'feedback.review.quarantine',
      'feedback.review.restoreNew',
      'feedback.review.aria.quarantine',
      'feedback.review.quarantineTitle',
      'feedback.review.quarantineDescription',
      'feedback.review.cancel',
      'feedback.review.confirmQuarantine',
      'feedback.filteredEmpty.title',
      'feedback.filters.clear',
    ],
    expectRows: 4,
    expectStatusCounts: [2, 1, 1],
    emptyScopeCounts: [1, 0, 0],
    dialogLang: 'pl',
  },
  discovery: {
    heading: 'discovery.title',
    columns: [],
    labels: [
      'discovery.overview.title',
      'discovery.remotes.title',
      'discovery.extensions.title',
      'discovery.probes.title',
      'discovery.raw.title',
      'discovery.raw.copy',
    ],
    expect: {
      serverInfo: 'io.github.LukaszZAtos/agent-env',
      catalogSpecVersion: '0.9',
      feedbackMediaType: 'application/json',
      remoteType: 'streamable-http',
      extensionIds: [
        'io.modelcontextprotocol/skills',
        'io.modelcontextprotocol/tasks',
        'io.modelcontextprotocol/events',
      ],
      probePaths: ['/server-card', '/.well-known/ai-catalog.json', '/.well-known/agent-feedback'],
    },
  },
  deliveries: {
    heading: 'deliveries.title',
    columns: [],
    labels: [
      'deliveries.filters.title',
      'deliveries.filters.outcome',
      'deliveries.filters.subscription',
      'deliveries.filters.limit',
      'deliveries.summary.title',
      'deliveries.summary.scope',
      'deliveries.summary.attempts',
      'deliveries.summary.delivered',
      'deliveries.summary.failed',
      'deliveries.summary.byResult',
      'deliveries.outcome.delivered',
      'deliveries.list.title',
      'deliveries.note',
      'deliveries.replay.button',
      'deliveries.row.replayBadge',
    ],
    expect: {
      attempts: 4,
      delivered: 2,
      failed: 2,
      rows: 4,
      replayWebhookId: 'msg_replay_wsub_second_4_15348529',
    },
  },
}
const DISCOVERY_EXTENSION_KEYS = [
  'discovery.extension.skills',
  'discovery.extension.tasks',
  'discovery.extension.events',
]
const UI_CATALOG_KEYS = [
  ...NAV_KEYS,
  ...Object.values(ROUTE_UI).flatMap((route) => [
    route.heading,
    ...route.columns,
    ...(route.sections ? route.sections : []),
    ...(route.labels ? route.labels : []),
    ...(route.field ? [route.field] : []),
  ]),
  'learning.live.loading',
]
const THEME_NAME_KEYS = THEMES.map((id) => `theme.${id}.name`)
const REQUIRED_CATALOG_KEYS = [...UI_CATALOG_KEYS, ...DISCOVERY_EXTENSION_KEYS, ...THEME_NAME_KEYS]

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function unescapeCatalogString(value) {
  return value
    .replace(/\\(['"\\])/g, '$1')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
}

async function readConsoleCatalog(lang) {
  const file = join(CONSOLE_ROOT, 'src', 'lib', 'locales', `${lang}.ts`)
  if (!existsSync(file)) throw new Error(`console locale catalogue is missing for ${lang}: ${file}`)
  const source = await readFile(file, 'utf8')
  const entries = new Map()
  for (const match of source.matchAll(/^\s*'((?:\\.|[^'\\])+)':\s*'((?:\\.|[^'\\])*)',?\s*$/gm)) {
    entries.set(unescapeCatalogString(match[1]), unescapeCatalogString(match[2]))
  }
  const catalog = {}
  for (const key of REQUIRED_CATALOG_KEYS) {
    const value = entries.get(key)
    if (!value?.trim()) throw new Error(`console locale ${lang} has no translation for ${key}`)
    catalog[key] = value
  }
  return catalog
}

function findChromium() {
  const named = process.env.UI_PROOF_BROWSER ?? process.env.AGENT_ENV_BROWSER
  if (named && existsSync(named)) return named
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (existsSync(cache)) {
    const builds = readdirSync(cache).sort().reverse()
    for (const build of builds.filter((name) => name.startsWith('chromium_headless_shell-'))) {
      const candidate = join(cache, build, 'chrome-linux/headless_shell')
      if (existsSync(candidate)) return candidate
    }
    for (const build of builds.filter((name) => name.startsWith('chromium-'))) {
      const candidate = join(cache, build, 'chrome-linux/chrome')
      if (existsSync(candidate)) return candidate
    }
  }
  throw new Error('No Chromium found. Set UI_PROOF_BROWSER to a browser binary.')
}

function freePort() {
  return new Promise((accept, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => accept(port))
    })
  })
}

async function waitForServer(base) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const answer = await fetch(`${base}/api/auth/status`)
      if (answer.ok) return
    } catch {
      // Not up yet.
    }
    await sleep(400)
  }
  throw new Error(`The console did not answer on ${base}.`)
}

async function stopServer(server) {
  if (!server || server.exitCode !== null) return
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      server.kill('SIGKILL')
      resolve()
    }, 5000)
    server.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    server.kill('SIGTERM')
  })
}

async function main() {
  const pkg = JSON.parse(await readFile(join(CONSOLE_ROOT, 'package.json'), 'utf8'))
  const version = pkg.version
  const themeSource = await readFile(join(CONSOLE_ROOT, 'src', 'lib', 'theme.ts'), 'utf8')
  const missingThemes = THEMES.filter((id) => !themeSource.includes(`'${id}'`))
  if (missingThemes.length) throw new Error(`console/src/lib/theme.ts is missing: ${missingThemes.join(', ')}`)

  /* Read every locale catalogue before starting Chromium. A language without a
     catalogue, or with a missing navigation/heading/table key, is a hard error. */
  const catalogs = {}
  for (const lang of LANGS) catalogs[lang] = await readConsoleCatalog(lang)
  /* A few valid translations have the same spelling as Polish (German "Typ");
     only those exact key/language pairs may match the Polish catalogue. */
  const SAME_AS_POLISH_OK = new Set([
    'de:feedback.filters.type',
    'en:deliveries.table.id',
    'de:healthCost.cost.col.profile',
    'fr:healthCost.cost.col.profile',
  ])
  for (const lang of LANGS) {
    if (lang === 'pl') continue
    for (const key of UI_CATALOG_KEYS) {
      if (SAME_AS_POLISH_OK.has(`${lang}:${key}`)) continue
      if (catalogs[lang][key] === catalogs.pl[key]) {
        throw new Error(`console locale ${lang} still uses the Polish text for ${key}: ${catalogs[lang][key]}`)
      }
    }
  }
  if (LANGS.length !== 6) throw new Error(`expected six capture languages, got ${LANGS.length}`)

  if (!process.env.GALLERY_SKIP_BUILD) {
    console.log('capture-console-gallery: building the console client')
    const built = spawnSync('npm', ['run', 'build:client'], { cwd: CONSOLE_ROOT, stdio: 'inherit' })
    if (built.status !== 0) throw new Error('console client build failed')
  }
  if (!existsSync(join(CONSOLE_ROOT, 'dist', 'index.html'))) {
    throw new Error('console/dist/index.html is missing; run npm run build:client in console/')
  }

  const requireFromConsole = createRequire(join(CONSOLE_ROOT, 'package.json'))
  const playwrightEntry = requireFromConsole.resolve('playwright-core')
  const playwright = await import(pathToFileURL(playwrightEntry).href)
  const chromium = playwright.chromium ?? playwright.default?.chromium
  if (!chromium) throw new Error('playwright-core did not expose chromium')

  const token = `gallery-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-gallery-${Date.now()}`)
  await mkdir(home, { recursive: true })
  /* Seed local usage-learning state in the temporary home so the learning view
     shows the R70 next-tool hint and R74 failed-calls sections from the real
     server API in the captures. The file is removed with the temporary home
     after the run. */
  const seedAt = new Date()
  const seedIso = seedAt.toISOString()
  const seedOlder = new Date(seedAt.getTime() - 4 * 60_000).toISOString()
  const seedLater = new Date(seedAt.getTime() - 2 * 60_000).toISOString()
  const usageSeed = {
    version: 1,
    updatedAt: seedIso,
    config: { rankingWeight: 0.15, decayHalfLifeMs: 7 * 24 * 3600_000, ttlMs: 30 * 24 * 3600_000, pinLimit: 5 },
    tools: {
      tool_search: { tool: 'tool_search', calls: 12, errors: 0, resultTokens: 5736, lastUsed: seedIso, usageWeight: 12, selectedWeight: 0, rejectedWeight: 0, weightUpdatedAt: seedIso },
      memory_get: { tool: 'memory_get', calls: 8, errors: 1, resultTokens: 1200, lastUsed: seedLater, usageWeight: 8, selectedWeight: 6, rejectedWeight: 0, weightUpdatedAt: seedLater },
      task_list: { tool: 'task_list', calls: 5, errors: 0, resultTokens: 650, lastUsed: seedOlder, usageWeight: 5, selectedWeight: 4, rejectedWeight: 0, weightUpdatedAt: seedOlder },
    },
    queries: {
      'none:search+tools': { classKey: 'none:search+tools', queries: 12, zeroResults: 2, top1: 7, top3: 9, later: 1, none: 4, lastSeen: seedIso, toolWeights: {} },
    },
    pending: [],
    zeroQueries: [
      { query: 'find something unknown', classKey: 'none:search+tools', ts: seedIso },
      { query: 'schedule a meeting on mars', classKey: 'none:search+tools', ts: seedLater },
    ],
    recentQueries: [],
    transitions: {
      'orchestrator_status->orchestrator_sync': { from: 'orchestrator_status', to: 'orchestrator_sync', count: 22, weight: 22, updatedAt: seedIso },
      'orchestrator_sync->task_list': { from: 'orchestrator_sync', to: 'task_list', count: 18, weight: 18, updatedAt: seedIso },
      'task_list->memory_get': { from: 'task_list', to: 'memory_get', count: 15, weight: 15, updatedAt: seedLater },
    },
    hintStats: { shown: 565, followed: 508, missed: 0, expired: 57, updatedAt: seedIso },
    lastSuccess: null,
    pendingHint: null,
    callsTotal: 25,
    queriesTotal: 12,
    failureTotal: 120,
    failureHintedTotal: 94,
    failureByKind: {
      unknown_tool: { count: 44, hinted: 36, lastSeen: seedIso },
      invalid_arguments: { count: 36, hinted: 28, lastSeen: seedLater },
      missing_field: { count: 22, hinted: 18, lastSeen: seedOlder },
      wrong_type: { count: 18, hinted: 12, lastSeen: seedLater },
    },
    failureByTool: {
      tool_dispatch: { count: 42, hinted: 36, lastSeen: seedIso },
      tool_search: { count: 22, hinted: 20, lastSeen: seedLater },
      task_create: { count: 12, hinted: 10, lastSeen: seedOlder },
    },
    failurePairs: {
      'unknown_tool|tool_dispatch|': { kind: 'unknown_tool', tool: 'tool_dispatch', queryClass: null, count: 28, hinted: 26, lastSeen: seedIso },
      'invalid_arguments|tool_search|task:list': { kind: 'invalid_arguments', tool: 'tool_search', queryClass: 'task:list', count: 22, hinted: 20, lastSeen: seedLater },
      'missing_field|tool_dispatch|': { kind: 'missing_field', tool: 'tool_dispatch', queryClass: null, count: 14, hinted: 14, lastSeen: seedOlder },
      'wrong_type|task_create|': { kind: 'wrong_type', tool: 'task_create', queryClass: null, count: 12, hinted: 10, lastSeen: seedLater },
    },
  }
  await writeFile(join(home, 'usage-learning.json'), `${JSON.stringify(usageSeed, null, 2)}\n`)
  /* Seed feedback.jsonl in the temporary home so ?view=feedback shows real
     GET /api/feedback data. The type=bug + range=week filter in the R98 capture
     matches exactly three bug reports from the last seven days; one older bug
     and six other report types stay outside that filter. The R126 feedbackReview
     capture adds type=bug with range=all: four bug reports cover all three
     review statuses (new 2, reviewed 1, quarantined 1) and one suspicious flag. */
  const ago = (ms) => new Date(seedAt.getTime() - ms).toISOString()
  const feedbackSeed = [
    { id: 'fb_gallery_01', ts: ago(20 * 60_000), type: 'bug', message: 'tool_search ranked an unrelated calendar tool first for a memory question. The memory tool matched only after scrolling.', tool: 'tool_search', reviewStatus: 'new', suspicious: true, agent: 'gallery-agent-a', sessionId: 'gallery-session-1', _meta: { secret: 'META_SECRET_VALUE' }, _untrustedContent: { raw: 'ENVELOPE_SECRET_VALUE' }, extraSecret: 'EXTRA_SECRET_VALUE' },
    { id: 'fb_gallery_02', ts: ago(3 * 3600_000), type: 'bug', message: 'fs_read returned a cut file without a warning; the complete text should be kept or linked.', tool: 'fs_read', reviewStatus: 'new', suspicious: false, agent: 'gallery-agent-a', sessionId: 'gallery-session-2' },
    { id: 'fb_gallery_03', ts: ago(2 * 24 * 3600_000), type: 'bug', message: 'code_mode_exec lost the last lines of stdout when the output was long.', tool: 'code_mode_exec', reviewStatus: 'reviewed', suspicious: false, reviewedAt: ago(1 * 24 * 3600_000), reviewedBy: 'gallery-reviewer-secret', agent: 'gallery-agent-b', sessionId: 'gallery-session-3' },
    { id: 'fb_gallery_04', ts: ago(12 * 24 * 3600_000), type: 'bug', message: 'An older report outside the last seven days.', tool: 'http_request', reviewStatus: 'quarantined', suspicious: false, reviewedAt: ago(10 * 24 * 3600_000), reviewedBy: 'gallery-reviewer-secret', agent: 'gallery-agent-b', sessionId: 'gallery-session-4' },
    { id: 'fb_gallery_05', ts: ago(5 * 3600_000), type: 'missing_capability', message: 'Looking for a prompt-template library; no matching tool exists in the catalog.', tool: 'memory_get', agent: 'gallery-agent-a', sessionId: 'gallery-session-1' },
    { id: 'fb_gallery_06', ts: ago(1 * 24 * 3600_000), type: 'unclear_documentation', message: 'The digest mismatch error does not explain how to refresh the manifest.', tool: 'skills/get', agent: 'gallery-agent-c', sessionId: 'gallery-session-5' },
    { id: 'fb_gallery_07', ts: ago(4 * 3600_000), type: 'unexpected_response', message: 'web_fetch returned HTML where the page title was expected.', tool: 'web_fetch', agent: 'gallery-agent-c', sessionId: 'gallery-session-6' },
    { id: 'fb_gallery_08', ts: ago(6 * 3600_000), type: 'unhelpful_error', message: 'git_diff error message did not name the missing path argument.', tool: 'git_diff', agent: 'gallery-agent-b', sessionId: 'gallery-session-3' },
    { id: 'fb_gallery_09', ts: ago(8 * 3600_000), type: 'performance', message: 'browser_open took several seconds on a small static page.', tool: 'browser_open', agent: 'gallery-agent-a', sessionId: 'gallery-session-2' },
    { id: 'fb_gallery_10', ts: ago(30 * 60_000), type: 'other', message: 'General note about the console layout on a narrow screen.', agent: 'gallery-agent-c', sessionId: 'gallery-session-6' },
  ]
  await writeFile(join(home, 'feedback.jsonl'), `${feedbackSeed.map((entry) => JSON.stringify(entry)).join('\n')}\n`)
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`

  let server = null
  let browser = null
  try {
    server = spawn(join(CONSOLE_ROOT, 'node_modules/.bin/tsx'), ['server.ts'], {
      cwd: CONSOLE_ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        AGENT_ENV_HOME: home,
        AGENT_ENV_UI_TOKEN: token,
        AGENT_ENV_DEMO: '1',
        AGENT_ENV_AUTO_UPDATE: '0',
        AGENT_ENV_EVENTS_ENABLED: '1',
        AGENT_ENV_EVENTS_WEBHOOK_ENABLED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    server.stderr.on('data', (chunk) => process.stderr.write(`[console] ${chunk}`))
    await waitForServer(base)
    // Seed the R109 delivery log through a real admin token so the deliveries
    // view reads real GET /api/events/deliveries data in every capture.
    const tokenResponse = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'gallery-deliveries', role: 'admin' }),
    })
    if (!tokenResponse.ok) {
      throw new Error(`could not create the gallery delivery token: HTTP ${tokenResponse.status}`)
    }
    const tokenBody = await tokenResponse.json()
    const ownerId = tokenBody?.record?.id
    if (typeof ownerId !== 'string' || !ownerId) throw new Error('gallery delivery token has no id')
    const eventsDir = join(home, 'events')
    await mkdir(eventsDir, { recursive: true })
    const deliveryNow = Date.now()
    const deliveryIso = (offsetMs) => new Date(deliveryNow - offsetMs).toISOString()
    const deliveryExpires = new Date(deliveryNow + 24 * 3600_000).toISOString()
    const deliveryCursor = Buffer.from(JSON.stringify({ v: 1, seq: 0 }), 'utf8').toString('base64url')
    const subscription = (id, name, url) => ({
      id,
      ownerId,
      operator: true,
      name,
      url,
      arguments: {},
      createdAt: deliveryIso(6 * 3600_000),
      expiresAt: deliveryExpires,
      secretDigest: 'a'.repeat(64),
      cursor: deliveryCursor,
      lastAttemptAt: null,
      lastDeliveredAt: null,
      lastStatus: null,
      lastError: null,
    })
    await writeFile(
      join(eventsDir, 'webhooks.json'),
      `${JSON.stringify({
        version: 1,
        subscriptions: [
          subscription('wsub_demo', 'feedback.created', 'https://hook.example/SECRET_URL?token=WEBHOOK_SECRET'),
          subscription('wsub_second', 'task.finished', 'https://hook.example/second'),
        ],
      }, null, 2)}\n`,
    )
    const delivery = (seq, subscriptionId, eventId, eventSeq, webhookId, attempt, replay, timestamp, durationMs, outcome, httpStatus) => ({
      id: `wdel_${seq}_gallery`,
      seq,
      subscriptionId,
      ownerId,
      eventId,
      eventSeq,
      webhookId,
      attempt,
      replay,
      timestamp,
      durationMs,
      outcome,
      httpStatus,
      error: null,
      url: 'https://hook.example/SECRET_URL',
      headers: { Authorization: 'Bearer HEADER_SECRET' },
      content: 'EVENT_BODY_SECRET',
    })
    await writeFile(
      join(eventsDir, 'webhook-deliveries.json'),
      `${JSON.stringify({
        version: 1,
        nextSeq: 5,
        entries: [
          delivery(1, 'wsub_demo', 'evt_1', 1, 'msg_wsub_demo_1', 1, false, deliveryIso(4 * 3600_000), 18, 'delivered', 200),
          delivery(2, 'wsub_demo', 'evt_2', 2, 'msg_wsub_demo_2', 2, false, deliveryIso(3 * 3600_000), 120, 'http_error', 500),
          delivery(3, 'wsub_second', 'evt_3', 3, 'msg_wsub_second_3', 2, false, deliveryIso(1 * 3600_000), 5000, 'timeout', null),
          delivery(4, 'wsub_second', 'evt_4', 4, 'msg_replay_wsub_second_4_15348529', 1, true, deliveryIso(30 * 60_000), 21, 'delivered', 200),
        ],
      }, null, 2)}\n`,
    )
    console.log(`capture-console-gallery: console ${version} on ${base}`)

    browser = await chromium.launch({
      executablePath: findChromium(),
      args: ['--no-sandbox', '--disable-gpu'],
    })
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: DEVICE_SCALE,
      reducedMotion: 'reduce',
      locale: 'pl-PL',
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))

    const capturedAt = new Date().toISOString()
    const shots = []
    const newViews = []
    const pngOutputs = new Map()

    async function selectTheme(catalog, theme) {
      const themeLabel = catalog[`theme.${theme}.name`]
      await page.locator('aside button[aria-haspopup="dialog"]').first().click()
      const dialog = page.locator('[role="dialog"]')
      await dialog.waitFor({ state: 'visible', timeout: 5000 })
      const themeRadios = dialog.locator('[role="radiogroup"] button[role="radio"]:not([lang])')
      const radioCount = await themeRadios.count()
      let selectedTheme = false
      for (let i = 0; i < radioCount; i++) {
        const label = (await themeRadios.nth(i).locator('span').first().textContent())?.trim()
        if (label === themeLabel) {
          await themeRadios.nth(i).click()
          selectedTheme = true
          break
        }
      }
      if (!selectedTheme) throw new Error(`theme option "${themeLabel}" is not in the console settings`)
      await page.keyboard.press('Escape')
      await page.waitForFunction((id) => document.documentElement.dataset.theme === id, theme, { timeout: 5000 })
      const themeButtonText = await page.locator('aside button[aria-haspopup="dialog"]').first().textContent()
      if (!themeButtonText?.includes(themeLabel)) {
        throw new Error(`sidebar shows the wrong theme label: ${themeButtonText}`)
      }
    }

    async function captureRoute(lang, catalog, theme, route, sink) {
      const themeLabel = catalog[`theme.${theme}.name`]
      const ui = ROUTE_UI[route]
      const navId = ui.navId ?? route
      const expectedView = ui.view ?? route
      const expectedHeading = catalog[ui.heading]
      const expectedColumns = ui.columns.map((key) => catalog[key])
      const expectedSections = (ui.sections ?? []).map((key) => catalog[key])
      await page.locator(`[data-nav-id="${navId}"]`).first().click()
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForFunction(
        ({ id, language, heading, columns }) => {
          if (document.documentElement.lang !== language) return false
          if (!document.querySelector(`[data-nav-id="${id}"][aria-current="page"]`)) return false
          const main = document.querySelector('main')
          if (!main) return false
          const text = main.textContent || ''
          if (!text.includes(heading)) return false
          if (columns.length === 0) return true
          const headers = [...document.querySelectorAll('main table thead th')].map((el) => el.textContent || '')
          if (!columns.every((column) => headers.some((header) => header.includes(column)))) return false
          return [...document.querySelectorAll('main table tbody tr')].some((row) => row.querySelectorAll('td').length > 0)
        },
        { id: navId, language: lang, heading: expectedHeading, columns: expectedColumns },
        { timeout: 30_000 },
      )
      if (route === 'quality') {
        await page.waitForFunction(
          () => {
            const main = document.querySelector('main')
            const text = main?.textContent ?? ''
            return text.includes('control12') && /0[.,]583/.test(text) && /1[.,]000/.test(text)
          },
          { timeout: 30_000 },
        )
      }
      if (route === 'feedback') {
        const filter = ui.filter
        const labels = Object.fromEntries(
          ['feedback.filters.title', 'feedback.filters.clear', 'feedback.type.bug', 'feedback.list.title', 'feedback.summary.shown'].map(
            (key) => [key, catalog[key]],
          ),
        )
        const expectedShown = labels['feedback.summary.shown']
          .replace('{shown}', String(ui.expectFiltered))
          .replace('{total}', String(ui.expectFiltered))
        await page.waitForFunction(
          ({ filtersTitle, listTitle }) => {
            const main = document.querySelector('main')
            const text = main?.textContent ?? ''
            const select = document.querySelector('#feedback-filter-type')
            return Boolean(
              select &&
                text.includes(filtersTitle) &&
                text.includes(listTitle) &&
                document.querySelectorAll('main ol li').length > 0,
            )
          },
          { filtersTitle: labels['feedback.filters.title'], listTitle: labels['feedback.list.title'] },
          { timeout: 30_000 },
        )
        await page.locator('#feedback-filter-type').selectOption(filter.type)
        await page.waitForFunction(
          (type) => new URL(location.href).searchParams.get('type') === type,
          filter.type,
          { timeout: 10_000 },
        )
        await page.locator('#feedback-filter-range').selectOption(filter.range)
        await page.waitForFunction(
          ({ type, range, bugLabel, clearLabel, expectedShown, count }) => {
            const url = new URL(location.href)
            if (url.searchParams.get('view') !== 'feedback') return false
            if (url.searchParams.get('type') !== type || url.searchParams.get('range') !== range) return false
            const typeSelect = document.querySelector('#feedback-filter-type')
            const rangeSelect = document.querySelector('#feedback-filter-range')
            if (typeSelect?.value !== type || rangeSelect?.value !== range) return false
            const main = document.querySelector('main')
            const text = main?.textContent ?? ''
            if (!text.includes(bugLabel) || !text.includes(clearLabel) || !text.includes(expectedShown)) return false
            const rows = [...document.querySelectorAll('main ol li')]
            return rows.length === count && rows.every((row) => (row.textContent ?? '').includes(bugLabel))
          },
          {
            ...filter,
            bugLabel: labels['feedback.type.bug'],
            clearLabel: labels['feedback.filters.clear'],
            expectedShown,
            count: ui.expectFiltered,
          },
          { timeout: 30_000 },
        )
        const counters = await page.evaluate(() => {
          const readItems = (items) =>
            Object.fromEntries(
              [...items].map((li) => {
                const spans = [...li.querySelectorAll('span')]
                const label = spans[0]?.textContent?.trim() ?? ''
                const value = spans[spans.length - 1]?.textContent?.trim() ?? ''
                return [label, value]
              }),
            )
          const typeSection = document.querySelector('#feedback-counts-heading')?.closest('section')
          const typeList = typeSection ? [...typeSection.children].find((el) => el.tagName === 'UL') : null
          const toolGroup = document.querySelector('#feedback-tools-heading')?.closest('[role="group"]')
          return {
            byType: readItems(typeList?.querySelectorAll('li') ?? []),
            byTool: readItems(toolGroup?.querySelectorAll('li') ?? []),
          }
        })
        if (
          counters.byType[labels['feedback.type.bug']] !== String(ui.expectFiltered) ||
          Object.entries(counters.byType).some(([label, count]) => label !== labels['feedback.type.bug'] && count !== '0') ||
          JSON.stringify(Object.entries(counters.byTool).sort(([a], [b]) => a.localeCompare(b))) !==
            JSON.stringify([['code_mode_exec', '1'], ['fs_read', '1'], ['tool_search', '1']])
        ) {
          throw new Error(`${lang}/${route}: filtered counters do not match the seeded GET /api/feedback data: ${JSON.stringify(counters)}`)
        }
      }
      if (route === 'feedbackReview') {
        const label = (key) => catalog[key]
        const labels = Object.fromEntries(ui.labels.map((key) => [key, catalog[key]]))
        const statusLabels = [
          label('feedback.status.new'),
          label('feedback.status.reviewed'),
          label('feedback.status.quarantined'),
        ]
        await page.locator('#feedback-filter-type').waitFor({ state: 'visible', timeout: 30_000 })
        await page.locator('#feedback-filter-type').selectOption('bug')
        await page.locator('#feedback-filter-range').selectOption('all')
        const readStatusCounts = () =>
          page.evaluate(() => {
            const group = document.querySelector('[aria-labelledby="feedback-status-counts-heading"]')
            return [...(group?.querySelectorAll('ul li') ?? [])].map((li) => {
              const spans = [...li.querySelectorAll('span')]
              return [spans[0]?.textContent?.trim() ?? '', spans[spans.length - 1]?.textContent?.trim() ?? '']
            })
          })
        await page.waitForFunction(
          ({ expectedStatuses, expectedRows, suspiciousLabel, allStatusesLabel }) => {
            const url = new URL(location.href)
            if (url.searchParams.get('view') !== 'feedback' || url.searchParams.get('type') !== 'bug') return false
            const rows = [...document.querySelectorAll('main ol li')]
            if (rows.length !== expectedRows) return false
            const text = document.querySelector('main')?.textContent ?? ''
            if (!expectedStatuses.every((status) => text.includes(status))) return false
            if (rows.filter((row) => (row.textContent ?? '').includes(suspiciousLabel)).length !== 1) return false
            const group = document.querySelector('[aria-labelledby="feedback-status-counts-heading"]')
            if (!group || group.querySelectorAll('ul li').length !== 3) return false
            const statusOptions = [...document.querySelectorAll('#feedback-filter-status option')].map((option) => (option.textContent ?? '').trim())
            if (!statusOptions.includes(allStatusesLabel)) return false
            if (!expectedStatuses.every((status) => statusOptions.includes(status))) return false
            const live = document.querySelectorAll('[aria-live]')
            return live.length === 1 && live[0].getAttribute('aria-live') === 'polite'
          },
          {
            expectedStatuses: statusLabels,
            expectedRows: ui.expectRows,
            suspiciousLabel: label('feedback.badge.suspicious'),
            allStatusesLabel: label('feedback.filters.allStatuses'),
          },
          { timeout: 30_000 },
        )
        const counts = await readStatusCounts()
        if (
          JSON.stringify(counts.map(([status]) => status)) !== JSON.stringify(statusLabels) ||
          JSON.stringify(counts.map(([, value]) => value)) !== JSON.stringify(ui.expectStatusCounts.map(String))
        ) {
          throw new Error(`${lang}/${route}: status counts are ${JSON.stringify(counts)}`)
        }
        const rowState = await page.evaluate(
          ({ statuses, suspiciousLabel }) => {
            const rows = [...document.querySelectorAll('main ol li')]
            return {
              rows: rows.length,
              byStatus: statuses.map((status) => rows.filter((row) => (row.textContent ?? '').includes(status)).length),
              suspicious: rows.filter((row) => (row.textContent ?? '').includes(suspiciousLabel)).length,
              leaks: ['gallery-agent-a', 'gallery-session-1', 'gallery-reviewer-secret', 'EXTRA_SECRET_VALUE', 'META_SECRET_VALUE', 'ENVELOPE_SECRET_VALUE', '_untrustedContent', 'dataOnly', '_meta', 'reviewedBy'].filter((marker) =>
                (document.querySelector('main')?.innerText ?? '').includes(marker),
              ),
            }
          },
          { statuses: statusLabels, suspiciousLabel: label('feedback.badge.suspicious') },
        )
        if (rowState.byStatus.some((count) => count === 0)) {
          throw new Error(`${lang}/${route}: a review status label is missing from the list rows: ${JSON.stringify(rowState)}`)
        }
        if (rowState.suspicious !== 1) {
          throw new Error(`${lang}/${route}: suspicious marker count is ${rowState.suspicious}, expected 1`)
        }
        if (rowState.leaks.length) {
          throw new Error(`${lang}/${route}: rendered feedback view leaks ${rowState.leaks.join(', ')}`)
        }
        for (const actionKey of ['feedback.review.markReviewed', 'feedback.review.quarantine', 'feedback.review.restoreNew']) {
          const visible = await page.evaluate((action) =>
            [...document.querySelectorAll('main ol li button')].some((button) => (button.textContent ?? '').trim() === action),
            label(actionKey),
          )
          if (!visible) throw new Error(`${lang}/${route}: review action ${actionKey} is missing`)
        }
        // The status filter keeps all three counts from statusCounts.
        await page.locator('#feedback-filter-status').selectOption('reviewed')
        await page.waitForFunction(
          ({ reviewedLabel }) => {
            const rows = [...document.querySelectorAll('main ol li')]
            return rows.length === 1 && (rows[0].textContent ?? '').includes(reviewedLabel)
          },
          { reviewedLabel: label('feedback.status.reviewed') },
          { timeout: 15_000 },
        )
        const filteredCounts = await readStatusCounts()
        if (JSON.stringify(filteredCounts.map(([, value]) => value)) !== JSON.stringify(ui.expectStatusCounts.map(String))) {
          throw new Error(`${lang}/${route}: status counts changed under a status filter: ${JSON.stringify(filteredCounts)}`)
        }
        await page.locator('#feedback-filter-status').selectOption('')
        await page.waitForFunction((expectedRows) => document.querySelectorAll('main ol li').length === expectedRows, ui.expectRows, { timeout: 15_000 })
        // An empty filtered result keeps the status counts section visible.
        await page.locator('#feedback-filter-type').selectOption('other')
        await page.locator('#feedback-filter-status').selectOption('quarantined')
        await page.waitForFunction(
          ({ emptyTitle, clearLabel }) => {
            const heading = document.querySelector('#feedback-filtered-empty-heading')
            if (!heading || heading.textContent?.trim() !== emptyTitle) return false
            if (document.querySelectorAll('main ol li').length !== 0) return false
            return (heading.parentElement?.textContent ?? '').includes(clearLabel)
          },
          { emptyTitle: label('feedback.filteredEmpty.title'), clearLabel: label('feedback.filters.clear') },
          { timeout: 15_000 },
        )
        const emptyCounts = await readStatusCounts()
        if (
          JSON.stringify(emptyCounts.map(([status]) => status)) !== JSON.stringify(statusLabels) ||
          JSON.stringify(emptyCounts.map(([, value]) => value)) !== JSON.stringify(ui.emptyScopeCounts.map(String))
        ) {
          throw new Error(`${lang}/${route}: empty filtered result hides or changes status counts: ${JSON.stringify(emptyCounts)}`)
        }
        await page.locator('#feedback-filter-type').selectOption('bug')
        await page.locator('#feedback-filter-status').selectOption('')
        await page.waitForFunction((expectedRows) => document.querySelectorAll('main ol li').length === expectedRows, ui.expectRows, { timeout: 15_000 })
        if (lang === ui.dialogLang) {
          const targetId = 'fb_gallery_01'
          const quarantineLabel = label('feedback.review.quarantine')
          const description = label('feedback.review.quarantineDescription').replace('{id}', targetId)
          await page.evaluate((actionLabel) => {
            const row = document.querySelector('main ol li')
            const button = [...(row?.querySelectorAll('button') ?? [])].find((item) =>
              (item.getAttribute('aria-label') ?? '').startsWith(actionLabel),
            )
            button?.click()
          }, quarantineLabel)
          await page.waitForFunction(
            ({ title, descriptionText, cancelLabel, confirmLabel }) => {
              const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')
              if (!dialog) return false
              if (dialog.getAttribute('aria-labelledby') !== 'feedback-quarantine-title') return false
              if (dialog.getAttribute('aria-describedby') !== 'feedback-quarantine-description') return false
              const text = dialog.textContent ?? ''
              if (!text.includes(title) || !text.includes(descriptionText) || !text.includes(cancelLabel) || !text.includes(confirmLabel)) {
                return false
              }
              const active = document.activeElement
              return active instanceof HTMLElement && active.textContent?.trim() === confirmLabel
            },
            {
              title: label('feedback.review.quarantineTitle'),
              descriptionText: description,
              cancelLabel: label('feedback.review.cancel'),
              confirmLabel: label('feedback.review.confirmQuarantine'),
            },
            { timeout: 15_000 },
          )
          await page.keyboard.press('Escape')
          await page.waitForFunction(
            ({ actionLabel }) => {
              if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false
              const active = document.activeElement
              return active instanceof HTMLElement && (active.getAttribute('aria-label') ?? '').startsWith(actionLabel)
            },
            { actionLabel: quarantineLabel },
            { timeout: 15_000 },
          )
        }
      }
      if (route === 'discovery') {
        const expect = ui.expect
        const extensionLabels = DISCOVERY_EXTENSION_KEYS.map((key) => catalog[key])
        const discoveryWait = page.waitForFunction(
          ({
            language,
            labels,
            serverInfo,
            cardVersion,
            catalogSpecVersion,
            feedbackMediaType,
            remoteType,
            extensionLabels: expectedExtensions,
            extensionIds,
            probePaths,
            rawCopyLabel,
          }) => {
            if (document.documentElement.lang !== language) return false
            if (!document.querySelector('[data-nav-id="discovery"][aria-current="page"]')) return false
            const main = document.querySelector('main')
            if (!main) return false
            const text = main.textContent || ''
            if (!labels.every((label) => text.includes(label))) return false
            if (
              !text.includes(serverInfo) ||
              !text.includes(cardVersion) ||
              !text.includes(catalogSpecVersion) ||
              !text.includes(feedbackMediaType) ||
              !text.includes(remoteType)
            ) {
              return false
            }
            if (!expectedExtensions.every((label) => text.includes(label))) return false
            if (!extensionIds.every((id) => text.includes(id))) return false
            const probes = document.querySelector('#discovery-probes-heading')?.closest('section')
            const probeText = probes?.textContent || ''
            if (!probePaths.every((path) => probeText.includes(path))) return false
            if (!probeText.includes('200') || !probeText.includes('304') || !probeText.includes('406')) {
              return false
            }
            const raw = document.querySelector('#discovery-raw')
            if (!raw || raw.hasAttribute('open')) return false
            const rawText = raw.querySelector('pre')?.textContent || ''
            if (!rawText.includes('"serverInfo"') || !rawText.includes('"probes"') || !rawText.includes(serverInfo)) {
              return false
            }
            return [...raw.querySelectorAll('button')].some((button) =>
              (button.textContent || '').includes(rawCopyLabel),
            )
          },
          {
            language: lang,
            labels: ui.labels.map((key) => catalog[key]),
            serverInfo: expect.serverInfo,
            cardVersion: version,
            catalogSpecVersion: expect.catalogSpecVersion,
            feedbackMediaType: expect.feedbackMediaType,
            remoteType: expect.remoteType,
            extensionLabels,
            extensionIds: expect.extensionIds,
            probePaths: expect.probePaths,
            rawCopyLabel: catalog['discovery.raw.copy'],
          },
          { timeout: 30_000 },
        )
        try {
          await discoveryWait
        } catch (error) {
          const debug = await page.evaluate(({ serverInfo, cardVersion, probePaths, labels, extensionLabels, extensionIds, probeTexts, feedbackMediaType, catalogSpecVersion, remoteType, rawCopyLabel }) => {
            const main = document.querySelector('main')
            const text = main?.textContent || ''
            const probes = document.querySelector('#discovery-probes-heading')?.closest('section')
            const probeText = probes?.textContent || ''
            const raw = document.querySelector('#discovery-raw')
            const rawText = raw?.querySelector('pre')?.textContent || ''
            return {
              url: location.href,
              lang: document.documentElement.lang,
              nav: document.querySelector('[data-nav-id="discovery"]')?.getAttribute('aria-current'),
              missingLabels: labels.filter((label) => !text.includes(label)),
              hasServerInfo: text.includes(serverInfo),
              hasCardVersion: text.includes(cardVersion),
              hasCatalogSpecVersion: text.includes(catalogSpecVersion),
              hasFeedbackMediaType: text.includes(feedbackMediaType),
              hasRemoteType: text.includes(remoteType),
              missingExtensions: extensionLabels.filter((label) => !text.includes(label)),
              missingExtensionIds: extensionIds.filter((id) => !text.includes(id)),
              missingPaths: probePaths.filter((path) => !probeText.includes(path)),
              has200: probeText.includes('200'),
              has304: probeText.includes('304'),
              has406: probeText.includes('406'),
              rawOpen: raw ? raw.hasAttribute('open') : null,
              rawHasServerInfoKey: rawText.includes('"serverInfo"'),
              rawHasProbesKey: rawText.includes('"probes"'),
              rawHasServerInfo: rawText.includes(serverInfo),
              rawButtons: [...(raw?.querySelectorAll('button') ?? [])].map((button) => button.textContent || ''),
              rawCopyLabel,
              probeText: probeText.slice(0, 600),
              text: text.slice(0, 700),
            }
          }, { serverInfo: expect.serverInfo, cardVersion: version, probePaths: expect.probePaths, labels: ui.labels.map((key) => catalog[key]), extensionLabels, extensionIds: expect.extensionIds, feedbackMediaType: expect.feedbackMediaType, catalogSpecVersion: expect.catalogSpecVersion, remoteType: expect.remoteType, rawCopyLabel: catalog['discovery.raw.copy'] })
          throw new Error(`${lang}/${route}: discovery wait failed: ${JSON.stringify(debug)} (${error instanceof Error ? error.message : String(error)})`)
        }
      }
      if (route === 'deliveries') {
        const expect = ui.expect
        const labels = ui.labels.map((key) => catalog[key])
        const replayBadge = catalog['deliveries.row.replayBadge']
        await page.waitForFunction(
          ({ language, labels: expectedLabels, expect: expected, replayBadge: badge }) => {
            if (document.documentElement.lang !== language) return false
            if (!document.querySelector('[data-nav-id="deliveries"][aria-current="page"]')) return false
            const main = document.querySelector('main')
            if (!main) return false
            const text = main.textContent || ''
            if (!expectedLabels.every((label) => text.includes(label))) return false
            const summary = document.querySelector('section[aria-labelledby="deliveries-summary-heading"]')
            if (!summary) return false
            const dd = [...summary.querySelectorAll('dl dd')].map((el) => (el.textContent || '').trim())
            if (dd.join(',') !== `${expected.attempts},${expected.delivered},${expected.failed}`) return false
            if (summary.querySelectorAll('ul li').length !== 3) return false
            const rows = [...document.querySelectorAll('main table tbody tr')]
            if (rows.length !== expected.rows) return false
            if (!text.includes(expected.replayWebhookId)) return false
            if (!text.includes(badge)) return false
            for (const marker of ['hook.example', 'SECRET_URL', 'WEBHOOK_SECRET', 'HEADER_SECRET', 'EVENT_BODY_SECRET']) {
              if ((main.innerText || '').includes(marker)) return false
            }
            return true
          },
          { language: lang, labels, expect, replayBadge },
          { timeout: 30_000 },
        )
      }
      if (ui.query) {
        const query = ui.query[lang]
        if (!query) throw new Error(`${lang}/${route}: no localized search query configured`)
        await page.locator('#search-probe-query').waitFor({ state: 'visible', timeout: 30_000 })
        await page.locator('#search-probe-query').fill(query)
        await page.locator('#search-probe-lang').selectOption(lang)
        await page.locator('main form button[type="submit"]').click()
        await page.waitForFunction(
          ({ tool, expectedQuery, expectedLabel, expectedLang }) => {
            const main = document.querySelector('main')
            const text = main?.textContent ?? ''
            const input = document.querySelector('#search-probe-query')
            const label = document.querySelector('label[for="search-probe-query"]')
            const select = document.querySelector('#search-probe-lang')
            return (
              input?.value === expectedQuery &&
              label?.textContent?.trim() === expectedLabel &&
              select?.value === expectedLang &&
              text.includes(tool) &&
              [...document.querySelectorAll('main ol li')].length > 0
            )
          },
          {
            tool: ui.expectTool,
            expectedQuery: query,
            expectedLabel: catalog[ui.field],
            expectedLang: lang,
          },
          { timeout: 30_000 },
        )
      }
      if (ui.liveTool) {
        await page.waitForFunction(
          ({ tool, loading }) => {
            const main = document.querySelector('main')
            const text = main?.textContent ?? ''
            return text.includes(tool) && !text.includes(loading)
          },
          { tool: ui.liveTool, loading: catalog['learning.live.loading'] },
          { timeout: 30_000 },
        )
      }
      if (ui.sections) {
        await page.waitForFunction(
          ({ titles }) => {
            const transitions = document.querySelector('#learning-transitions-heading')
            const failures = document.querySelector('#learning-failures-heading')
            if (!transitions || !failures) return false
            const text = document.querySelector('main')?.textContent ?? ''
            if (!titles.every((title) => text.includes(title))) return false
            return (
              transitions.textContent?.trim() === titles[0] &&
              failures.textContent?.trim() === titles[1]
            )
          },
          { titles: expectedSections },
          { timeout: 30_000 },
        )
      }
      if (route === 'feedbackReview') {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await page.waitForTimeout(150)
      }
      await page.waitForTimeout(350)
      await page.evaluate(() => document.fonts.ready)
      if (ui.sections) {
        const sectionTop = await page.evaluate(() => {
          const section = document.querySelector('#learning-transitions-heading')?.closest('section')
          if (!section) return null
          return section.getBoundingClientRect().top + window.scrollY
        })
        if (sectionTop === null) throw new Error(`${lang}/${route}: live sections are missing`)
        await page.evaluate((y) => window.scrollTo(0, Math.max(0, y - 12)), sectionTop)
        await page.waitForTimeout(150)
        const headingsVisible = await page.evaluate(() =>
          ['#learning-transitions-heading', '#learning-failures-heading'].every((selector) => {
            const rect = document.querySelector(selector)?.getBoundingClientRect()
            return Boolean(rect && rect.top >= 0 && rect.bottom <= window.innerHeight)
          }),
        )
        if (!headingsVisible) {
          throw new Error(`${lang}/${route}: next-tool hint and failed-calls sections are not both visible`)
        }
      }
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      })
      await page.mouse.move(VIEWPORT.width - 20, 20)

      if (route === 'feedback' || route === 'feedbackReview') {
        const expected = route === 'feedbackReview' ? ui.expectRows : ui.expectFiltered
        await page.waitForFunction(count => document.querySelectorAll('main ol li').length === count,
          expected, { timeout: 30_000 })
      }
      const info = await page.evaluate(() => {
        const main = document.querySelector('main')
        const headers = [...document.querySelectorAll('main table thead th')].map((el) => (el.textContent || '').trim())
        return {
          lang: document.documentElement.lang,
          theme: document.documentElement.dataset.theme,
          themeButton: document.querySelector('aside button[aria-haspopup="dialog"]')?.textContent?.trim() ?? '',
          authVisible: Boolean(document.querySelector('#auth-credential')),
          view: new URL(location.href).searchParams.get('view'),
          text: main?.textContent ?? '',
          visibleText: main?.innerText ?? '',
          headers,
          inputValue: document.querySelector('#search-probe-query')?.value ?? '',
          queryLang: document.querySelector('#search-probe-lang')?.value ?? '',
          queryLabel:
            document.querySelector('label[for="search-probe-query"]')?.textContent?.trim() ?? '',
          resultRows: document.querySelectorAll('main ol li').length,
          sections: {
            transitions:
              document.querySelector('#learning-transitions-heading')?.textContent?.trim() ?? '',
            failures: document.querySelector('#learning-failures-heading')?.textContent?.trim() ?? '',
          },
          feedbackType: document.querySelector('#feedback-filter-type')?.value ?? '',
          feedbackRange: document.querySelector('#feedback-filter-range')?.value ?? '',
          feedbackRows: document.querySelectorAll('main ol li').length,
          deliveryRows: document.querySelectorAll('main table tbody tr').length,
          deliverySummary: [...document.querySelectorAll('section[aria-labelledby="deliveries-summary-heading"] dl dd')].map((el) => (el.textContent || '').trim()),
          deliveryByResult: [...document.querySelectorAll('section[aria-labelledby="deliveries-summary-heading"] ul li')].map((el) => (el.textContent || '').trim()),
          scrollY: Math.round(window.scrollY),
        }
      })
      if (info.lang !== lang) throw new Error(`${lang}/${theme}/${route}: console language is ${info.lang}`)
      if (info.theme !== theme) throw new Error(`${lang}/${theme}/${route}: console theme is ${info.theme}`)
      if (!info.themeButton.includes(themeLabel)) {
        throw new Error(`${lang}/${theme}/${route}: sidebar theme label is "${info.themeButton}", expected "${themeLabel}"`)
      }
      if (info.authVisible) throw new Error(`${lang}/${theme}/${route}: capture landed on the login screen`)
      if (route !== 'overview' && info.view !== expectedView) throw new Error(`${lang}/${theme}/${route}: url view is ${info.view}`)
      if (!info.text.includes(expectedHeading)) {
        throw new Error(`${lang}/${theme}/${route}: rendered page lacks "${expectedHeading}"`)
      }
      for (const column of expectedColumns) {
        if (!info.headers.some((header) => header.includes(column))) {
          throw new Error(`${lang}/${theme}/${route}: rendered table lacks "${column}"`)
        }
      }
      if (ui.sections) {
        if (
          info.sections.transitions !== expectedSections[0] ||
          info.sections.failures !== expectedSections[1]
        ) {
          throw new Error(`${lang}/${theme}/${route}: live section headings are missing or not localized`)
        }
        if (info.scrollY <= 0) {
          throw new Error(`${lang}/${theme}/${route}: live sections are not scrolled into view`)
        }
      }
      if (route === 'feedback') {
        if (info.feedbackType !== ui.filter.type || info.feedbackRange !== ui.filter.range) {
          throw new Error(`${lang}/${theme}/${route}: active filter is ${info.feedbackType}/${info.feedbackRange}`)
        }
        if (info.feedbackRows !== ui.expectFiltered) {
          throw new Error(`${lang}/${theme}/${route}: filtered list has ${info.feedbackRows} rows, expected ${ui.expectFiltered}`)
        }
      }
      if (route === 'feedbackReview') {
        if (info.feedbackRows !== ui.expectRows) {
          throw new Error(`${lang}/${theme}/${route}: review list has ${info.feedbackRows} rows, expected ${ui.expectRows}`)
        }
        if (info.view !== 'feedback') {
          throw new Error(`${lang}/${theme}/${route}: feedback review URL view is ${info.view}`)
        }
      }
      if (route === 'discovery') {
        for (const marker of [
          ui.expect.serverInfo,
          version,
          ui.expect.catalogSpecVersion,
          ui.expect.feedbackMediaType,
          ui.expect.remoteType,
          ...ui.expect.extensionIds,
        ]) {
          if (!info.text.includes(marker)) {
            throw new Error(`${lang}/${theme}/${route}: rendered discovery view lacks ${marker}`)
          }
        }
        if (info.view !== 'discovery') {
          throw new Error(`${lang}/${theme}/${route}: discovery URL view is ${info.view}`)
        }
      }
      if (route === 'deliveries') {
        if (info.deliveryRows !== ui.expect.rows) {
          throw new Error(`${lang}/${theme}/${route}: delivery table has ${info.deliveryRows} rows, expected ${ui.expect.rows}`)
        }
        if (info.deliverySummary.join(',') !== `${ui.expect.attempts},${ui.expect.delivered},${ui.expect.failed}`) {
          throw new Error(`${lang}/${theme}/${route}: delivery summary is ${info.deliverySummary.join('/')}`)
        }
        if (info.deliveryByResult.length !== 3) {
          throw new Error(`${lang}/${theme}/${route}: byResult has ${info.deliveryByResult.length} rows, expected 3`)
        }
        if (!info.text.includes(ui.expect.replayWebhookId)) {
          throw new Error(`${lang}/${theme}/${route}: rendered deliveries view lacks ${ui.expect.replayWebhookId}`)
        }
        if (!info.text.includes(catalog['deliveries.row.replayBadge'])) {
          throw new Error(`${lang}/${theme}/${route}: rendered deliveries view lacks the replay badge`)
        }
        for (const marker of ['hook.example', 'SECRET_URL', 'WEBHOOK_SECRET', 'HEADER_SECRET', 'EVENT_BODY_SECRET']) {
          if (info.visibleText.includes(marker)) {
            throw new Error(`${lang}/${theme}/${route}: rendered deliveries view leaks ${marker}`)
          }
        }
      }
      if (ui.query) {
        const expectedQuery = ui.query[lang]
        if (info.inputValue !== expectedQuery) {
          throw new Error(`${lang}/${theme}/${route}: query field shows "${info.inputValue}"`)
        }
        if (info.queryLabel !== catalog[ui.field]) {
          throw new Error(`${lang}/${theme}/${route}: query label is "${info.queryLabel}"`)
        }
        if (info.queryLang !== lang) {
          throw new Error(`${lang}/${theme}/${route}: query language is "${info.queryLang}"`)
        }
        if (info.resultRows === 0) throw new Error(`${lang}/${theme}/${route}: no search results`)
        if (!info.text.includes(ui.expectTool)) {
          throw new Error(`${lang}/${theme}/${route}: results lack ${ui.expectTool}`)
        }
      }
      if (lang !== 'pl' && /[ąćęłńśźż]/i.test(info.visibleText)) {
        throw new Error(`${lang}/${theme}/${route}: rendered page contains Polish text`)
      }

      const png = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
      const meta = await sharp(png).metadata()
      if (meta.width !== 2880 || meta.height !== 1800) {
        throw new Error(`${lang}/${theme}/${route}: screenshot is ${meta.width}x${meta.height}, expected 2880x1800`)
      }
      const hash = sha256(png)
      const folder = hash.slice(0, 12)
      const files = {}
      const outputs = {}
      for (const width of WIDTHS) {
        const converted = await sharp(png)
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: WEBP_QUALITY, effort: 6, smartSubsample: true })
          .toBuffer({ resolveWithObject: true })
        const file = `${lang}-${theme}-${route}-${width}.webp`
        files[width] = `/images/gallery/${folder}/${file}`
        outputs[width] = {
          file,
          bytes: converted.data.length,
          sha256: sha256(converted.data),
          width: converted.info.width,
          height: converted.info.height,
        }
        pngOutputs.set(files[width].slice(1), converted.data)
      }

      sink.push({
        id: `${lang}-${theme}-${route}`,
        lang,
        theme,
        route,
        version,
        width: 2880,
        height: 1800,
        widths: WIDTHS,
        folder,
        files,
        outputs,
        sha256: hash,
        capturedAt,
        heading: expectedHeading,
        alt: altText(lang, theme, route, version),
      })
      console.log(
        `capture-console-gallery: ${lang}/${theme}/${route} — ${WIDTHS.map((w) => `${w}w ${Math.round(outputs[w].bytes / 1024)} kB`).join(', ')}`,
      )
    }

    async function captureHealthCost(lang, catalog, theme, sink) {
      const themeLabel = catalog[`theme.${theme}.name`]
      const ui = ROUTE_UI[HEALTH_COST_ROUTE]
      const expectedHeading = catalog[ui.heading]
      const expectedColumns = ui.columns.map((key) => catalog[key])
      const labels = Object.fromEntries(ui.labels.map((key) => [key, catalog[key]]))
      await page.locator('[data-nav-id="health-cost"]').first().click()
      await page.evaluate(() => window.scrollTo(0, 0))
      const healthWait = page.waitForFunction(
        ({ heading, columns, loading, unavailable }) => {
          if (!document.querySelector('[data-nav-id="health-cost"][aria-current="page"]')) return false
          const main = document.querySelector('main')
          if (!main) return false
          const text = main.textContent || ''
          if (!text.includes(heading)) return false
          if (text.includes(loading) || unavailable.some((label) => text.includes(label))) return false
          const headers = [...document.querySelectorAll('main table thead th')].map((el) => el.textContent || '')
          if (!columns.every((column) => headers.some((header) => header.includes(column)))) return false
          if (document.querySelectorAll('main tr[data-testid^="cost-row-"]').length !== 7) return false
          if (!document.querySelector('[data-testid="health-cost-summary"]')) return false
          const scope = document.querySelector('[data-testid="health-scope"]')?.textContent?.trim() ?? ''
          if (!scope) return false
          const counts = [...document.querySelectorAll('[data-testid^="health-action-"] dd')]
          return counts.length === 4 && counts.every((el) => /\d/.test(el.textContent || ''))
        },
        {
          heading: expectedHeading,
          columns: expectedColumns,
          loading: catalog['healthCost.summary.loading'],
          unavailable: [catalog['healthCost.summary.costUnavailable'], catalog['healthCost.summary.healthUnavailable']],
        },
        { timeout: 30_000 },
      )
      try {
        await healthWait
      } catch (error) {
        const debug = await page.evaluate(({ heading, columns, loading, unavailable }) => {
          const main = document.querySelector('main')
          const text = main?.textContent || ''
          return {
            url: location.href,
            lang: document.documentElement.lang,
            nav: document.querySelector('[data-nav-id="health-cost"]')?.getAttribute('aria-current'),
            authVisible: Boolean(document.querySelector('#auth-credential')),
            hasHeading: text.includes(heading),
            hasLoading: text.includes(loading),
            unavailable: unavailable.filter((label) => text.includes(label)),
            headers: [...document.querySelectorAll('main table thead th')].map((el) => (el.textContent || '').trim()),
            rows: document.querySelectorAll('main tr[data-testid^="cost-row-"]').length,
            hasSummary: Boolean(document.querySelector('[data-testid="health-cost-summary"]')),
            scope: document.querySelector('[data-testid="health-scope"]')?.textContent?.trim() ?? '',
            counts: [...document.querySelectorAll('[data-testid^="health-action-"] dd')].map((el) => (el.textContent || '').trim()),
            text: text.slice(0, 600),
          }
        }, { heading: expectedHeading, columns: expectedColumns, loading: catalog['healthCost.summary.loading'], unavailable: [catalog['healthCost.summary.costUnavailable'], catalog['healthCost.summary.healthUnavailable']] })
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: health wait failed: ${JSON.stringify(debug)} (${error instanceof Error ? error.message : String(error)})`)
      }
      await page.locator('[data-testid="changed-only-toggle"]').waitFor({ state: 'visible', timeout: 30_000 })
      await page.waitForTimeout(350)
      await page.evaluate(() => document.fonts.ready)
      // R579: a periodic data refresh can briefly replace the table between
      // the first wait and the capture; wait for the ready state again.
      await page.waitForFunction(
        ({ heading, columns, loading, unavailable }) => {
          const main = document.querySelector('main')
          if (!main) return false
          const text = main.textContent || ''
          if (!text.includes(heading)) return false
          if (text.includes(loading) || unavailable.some((label) => text.includes(label))) return false
          const headers = [...document.querySelectorAll('main table thead th')].map((el) => el.textContent || '')
          if (!columns.every((column) => headers.some((header) => header.includes(column)))) return false
          if (document.querySelectorAll('main tr[data-testid^="cost-row-"]').length !== 7) return false
          if (!document.querySelector('[data-testid="health-cost-summary"]')) return false
          return Boolean(document.querySelector('[data-testid="health-scope"]')?.textContent?.trim())
        },
        {
          heading: expectedHeading,
          columns: expectedColumns,
          loading: catalog['healthCost.summary.loading'],
          unavailable: [catalog['healthCost.summary.costUnavailable'], catalog['healthCost.summary.healthUnavailable']],
        },
        { timeout: 30_000 },
      )
      const info = await page.evaluate(() => {
        const main = document.querySelector('main')
        const headers = [...document.querySelectorAll('main table thead th')].map((el) => (el.textContent || '').trim())
        const summary = document.querySelector('[data-testid="health-cost-summary"]')?.textContent?.trim() ?? ''
        return {
          lang: document.documentElement.lang,
          theme: document.documentElement.dataset.theme,
          themeButton: document.querySelector('aside button[aria-haspopup="dialog"]')?.textContent?.trim() ?? '',
          authVisible: Boolean(document.querySelector('#auth-credential')),
          view: new URL(location.href).searchParams.get('view'),
          text: main?.textContent ?? '',
          visibleText: main?.innerText ?? '',
          headers,
          summary,
          rows: document.querySelectorAll('main tr[data-testid^="cost-row-"]').length,
          current: document.querySelector('main tr[data-current="true"]')?.getAttribute('data-testid') ?? '',
          changedOnly: Boolean(document.querySelector('[data-testid="changed-only-toggle"]')?.checked),
          scope: document.querySelector('[data-testid="health-scope"]')?.textContent?.trim() ?? '',
          actionCounts: [...document.querySelectorAll('[data-testid^="health-action-"] dd')].map((el) => (el.textContent || '').trim()),
        }
      })
      if (info.lang !== lang) throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: console language is ${info.lang}`)
      if (info.theme !== theme) throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: console theme is ${info.theme}`)
      if (!info.themeButton.includes(themeLabel)) {
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: sidebar theme label is ${JSON.stringify(info.themeButton)}, expected ${JSON.stringify(themeLabel)}`)
      }
      if (info.authVisible) throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: capture landed on the login screen`)
      if (info.view !== 'health-cost') throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: url view is ${info.view}`)
      if (!info.text.includes(expectedHeading)) {
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: rendered page lacks ${JSON.stringify(expectedHeading)}`)
      }
      for (const column of expectedColumns) {
        if (!info.headers.some((header) => header.includes(column))) {
          throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: rendered table lacks ${JSON.stringify(column)}`)
        }
      }
      for (const [key, label] of Object.entries(labels)) {
        if (!info.text.includes(label)) {
          throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: rendered page lacks ${key} ${JSON.stringify(label)}`)
        }
      }
      if (info.rows !== 7) throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: cost table has ${info.rows} rows, expected 7`)
      if (info.current && !info.current.startsWith('cost-row-')) {
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: current row is ${info.current}`)
      }
      if (info.changedOnly) throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: changed-only toggle starts checked`)
      if (!info.scope) throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: health scope is empty`)
      if (info.summary.includes(catalog['healthCost.summary.loading'])) {
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: summary is still loading`)
      }
      if (info.actionCounts.length !== 4 || info.actionCounts.some((count) => !/\d/.test(count))) {
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: code_health counts are ${JSON.stringify(info.actionCounts)}`)
      }
      if (lang !== 'pl' && /[ąćęłńśźż]/i.test(info.visibleText)) {
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: rendered page contains Polish text`)
      }

      const view = page.locator('#main > div').first()
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForTimeout(150)
      const png = await view.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
      const meta = await sharp(png).metadata()
      if (!meta.width || !meta.height || meta.width <= meta.height) {
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: desktop element screenshot is ${meta.width}x${meta.height}`)
      }
      const hash = sha256(png)
      const folder = hash.slice(0, 12)
      const files = {}
      const outputs = {}
      for (const width of WIDTHS) {
        const converted = await sharp(png)
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: WEBP_QUALITY, effort: 6, smartSubsample: true })
          .toBuffer({ resolveWithObject: true })
        const file = `${lang}-${theme}-${HEALTH_COST_ROUTE}-${width}.webp`
        files[width] = `/images/gallery/${folder}/${file}`
        outputs[width] = {
          file,
          bytes: converted.data.length,
          sha256: sha256(converted.data),
          width: converted.info.width,
          height: converted.info.height,
        }
        pngOutputs.set(files[width].slice(1), converted.data)
      }

      await page.setViewportSize(HEALTH_COST_NARROW_VIEWPORT)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForTimeout(350)
      await page.evaluate(() => document.fonts.ready)
      const narrowView = page.locator('#main > div').first()
      const narrowPng = await narrowView.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
      const narrowMeta = await sharp(narrowPng).metadata()
      if (!narrowMeta.width || !narrowMeta.height || narrowMeta.height <= narrowMeta.width) {
        throw new Error(`${lang}/${theme}/${HEALTH_COST_ROUTE}: narrow element screenshot is ${narrowMeta.width}x${narrowMeta.height}`)
      }
      const narrowHash = sha256(narrowPng)
      const narrowFolder = narrowHash.slice(0, 12)
      const narrowFiles = {}
      const narrowOutputs = {}
      for (const width of NARROW_WIDTHS) {
        const converted = await sharp(narrowPng)
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: WEBP_QUALITY, effort: 6, smartSubsample: true })
          .toBuffer({ resolveWithObject: true })
        const file = `${lang}-${theme}-${HEALTH_COST_ROUTE}-narrow-${width}.webp`
        narrowFiles[width] = `/images/gallery/${narrowFolder}/${file}`
        narrowOutputs[width] = {
          file,
          bytes: converted.data.length,
          sha256: sha256(converted.data),
          width: converted.info.width,
          height: converted.info.height,
        }
        pngOutputs.set(narrowFiles[width].slice(1), converted.data)
      }
      await page.setViewportSize({ width: VIEWPORT.width, height: VIEWPORT.height })
      await page.waitForTimeout(200)

      sink.push({
        id: `${lang}-${theme}-${HEALTH_COST_ROUTE}`,
        lang,
        theme,
        route: HEALTH_COST_ROUTE,
        version,
        width: meta.width,
        height: meta.height,
        widths: WIDTHS,
        folder,
        files,
        outputs,
        sha256: hash,
        capturedAt,
        heading: expectedHeading,
        alt: altText(lang, theme, HEALTH_COST_ROUTE, version),
        narrow: {
          width: narrowMeta.width,
          height: narrowMeta.height,
          widths: NARROW_WIDTHS,
          folder: narrowFolder,
          files: narrowFiles,
          outputs: narrowOutputs,
          sha256: narrowHash,
          alt: narrowAltText(lang, theme, HEALTH_COST_ROUTE, version),
        },
      })
      console.log(
        `capture-console-gallery: ${lang}/${theme}/${HEALTH_COST_ROUTE} — element ${meta.width}x${meta.height} (${WIDTHS.map((w) => `${w}w ${Math.round(outputs[w].bytes / 1024)} kB`).join(', ')}), narrow ${narrowMeta.width}x${narrowMeta.height} (${NARROW_WIDTHS.map((w) => `${w}w ${Math.round(narrowOutputs[w].bytes / 1024)} kB`).join(', ')})`,
      )
    }

    for (const lang of LANGS) {
      const catalog = catalogs[lang]
      await page.goto(`${base}/?lang=${lang}&view=overview`, { waitUntil: 'domcontentloaded' })
      await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
      const passcode = page.locator('#auth-credential')
      if ((await passcode.count()) > 0) {
        await passcode.fill(token)
        const confirm = page.locator('#auth-confirm')
        if ((await confirm.count()) > 0) await confirm.fill(token)
        await passcode.press('Enter')
      }
      await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 30_000 })
      await page.waitForFunction((expected) => document.documentElement.lang === expected, lang, { timeout: 15_000 })
      await page.evaluate((expected) => {
        try {
          localStorage.setItem('console.lang', expected)
        } catch {
          /* Storage can be blocked in a private window. */
        }
      }, lang)

      const navInfo = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        labels: Object.fromEntries(
          [...document.querySelectorAll('[data-nav-id]')]
            .slice(0, 40)
            .map((el) => [el.getAttribute('data-nav-id'), el.textContent?.trim() ?? '']),
        ),
      }))
      if (navInfo.lang !== lang) throw new Error(`${lang}: console language is ${navInfo.lang}`)
      for (const key of NAV_KEYS) {
        const id = key.split('.').at(-1)
        if (navInfo.labels[id] !== catalog[key]) {
          throw new Error(`${lang}: navigation ${id} is "${navInfo.labels[id]}", expected "${catalog[key]}"`)
        }
      }

      const langStart = shots.length
      for (const theme of THEMES) {
        await selectTheme(catalog, theme)
        for (const route of ROUTES) await captureRoute(lang, catalog, theme, route, shots)
      }
      const langCount = shots.length - langStart
      if (langCount !== THEMES.length * ROUTES.length) {
        throw new Error(`${lang}: captured ${langCount} shots, expected ${THEMES.length * ROUTES.length}`)
      }

      await selectTheme(catalog, NEW_VIEW_THEME)
      const newViewStart = newViews.length
      for (const route of NEW_VIEW_ROUTES) {
        if (route === HEALTH_COST_ROUTE) await captureHealthCost(lang, catalog, NEW_VIEW_THEME, newViews)
        else await captureRoute(lang, catalog, NEW_VIEW_THEME, route, newViews)
      }
      const newViewCount = newViews.length - newViewStart
      if (newViewCount !== NEW_VIEW_ROUTES.length) {
        throw new Error(`${lang}: captured ${newViewCount} new views, expected ${NEW_VIEW_ROUTES.length}`)
      }
      console.log(
        `capture-console-gallery: ${lang.toUpperCase()} done (${langCount} theme shots + ${newViewCount} new views)`,
      )
    }

    if (errors.length) throw new Error(`console page errors during capture:\n${errors.join('\n')}`)
    const expectedTotal = LANGS.length * THEMES.length * ROUTES.length
    if (shots.length !== expectedTotal) throw new Error(`captured ${shots.length} shots, expected ${expectedTotal}`)
    const expectedNewViews = LANGS.length * NEW_VIEW_ROUTES.length
    if (newViews.length !== expectedNewViews) {
      throw new Error(`captured ${newViews.length} new views, expected ${expectedNewViews}`)
    }
    const unique = new Set([...shots, ...newViews].map((shot) => shot.sha256))
    if (unique.size !== shots.length + newViews.length) throw new Error('two gallery shots produced identical pixels')
    const narrowShots = newViews.filter((shot) => shot.narrow)
    if (narrowShots.length !== LANGS.length) throw new Error(`captured ${narrowShots.length} narrow element shots, expected ${LANGS.length}`)
    const uniqueNarrow = new Set(narrowShots.map((shot) => shot.narrow.sha256))
    if (uniqueNarrow.size !== narrowShots.length) throw new Error('two narrow element shots produced identical pixels')
    for (const lang of LANGS) {
      const forLang = shots.filter((shot) => shot.lang === lang)
      if (forLang.length !== THEMES.length * ROUTES.length) throw new Error(`${lang}: missing shots before write`)
      const newForLang = newViews.filter((shot) => shot.lang === lang)
      if (newForLang.length !== NEW_VIEW_ROUTES.length) throw new Error(`${lang}: missing new views before write`)
    }

    await rm(PUBLIC_GALLERY, { recursive: true, force: true })
    for (const [relativePath, data] of pngOutputs) {
      const target = join(ROOT, 'public', relativePath)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, data)
    }

    const manifest = {
      generatedBy: 'scripts/capture-console-gallery.mjs',
      capturedAt,
      version,
      langs: LANGS,
      viewport: { ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE },
      themes: THEMES,
      routes: ROUTES,
      newViewTheme: NEW_VIEW_THEME,
      newViewRoutes: NEW_VIEW_ROUTES,
      shots,
      newViews,
    }
    await writeFile(MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`)

    await rm(LANGUAGE_DATA_DIR, { recursive: true, force: true })
    await mkdir(LANGUAGE_DATA_DIR, { recursive: true })
    for (const lang of LANGS) {
      const slice = {
        generatedBy: manifest.generatedBy,
        capturedAt,
        version,
        lang,
        viewport: manifest.viewport,
        themes: THEMES,
        routes: ROUTES,
        newViewTheme: NEW_VIEW_THEME,
        newViewRoutes: NEW_VIEW_ROUTES,
        shots: shots.filter((shot) => shot.lang === lang),
        newViews: newViews.filter((shot) => shot.lang === lang),
      }
      await writeFile(join(LANGUAGE_DATA_DIR, `gallery-${lang}.json`), `${JSON.stringify(slice, null, 2)}\n`)
    }

    let totalBytes = 0
    const langBytes = {}
    for (const lang of LANGS) {
      let bytes = 0
      for (const shot of [...shots, ...newViews].filter((item) => item.lang === lang)) {
        for (const width of WIDTHS) bytes += shot.outputs[String(width)].bytes
        if (shot.narrow) for (const width of NARROW_WIDTHS) bytes += shot.narrow.outputs[String(width)].bytes
      }
      langBytes[lang] = bytes
      totalBytes += bytes
    }
    const folders = await readdir(PUBLIC_GALLERY)
    let writtenBytes = 0
    for (const folder of folders) {
      for (const name of await readdir(join(PUBLIC_GALLERY, folder))) {
        writtenBytes += (await stat(join(PUBLIC_GALLERY, folder, name))).size
      }
    }
    if (writtenBytes !== totalBytes) throw new Error(`wrote ${writtenBytes} bytes, expected ${totalBytes}`)
    const webpFiles = WIDTHS.length * (shots.length + newViews.length) + NARROW_WIDTHS.length * narrowShots.length
    console.log(
      `capture-console-gallery: wrote ${shots.length} theme shots + ${newViews.length} new views, ${webpFiles} WebP files (${Math.round(totalBytes / 1024)} kB) and ${MANIFEST_FILE.replace(`${ROOT}/`, '')}`,
    )
    console.log(
      `capture-console-gallery: per language kB — ${LANGS.map((lang) => `${lang.toUpperCase()} ${Math.round(langBytes[lang] / 1024)}`).join(', ')}`,
    )
    for (const lang of LANGS) {
      const sliceFile = join('src', 'console-gallery-data', `gallery-${lang}.json`)
      console.log(`capture-console-gallery: ${sliceFile}`)
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
    await stopServer(server)
    await rm(home, { recursive: true, force: true }).catch(() => {})
  }
}

main().catch((error) => {
  console.error(`capture-console-gallery: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})

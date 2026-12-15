/**
 * Natural-language search over the MCP tool catalog (Roadmap R1, Gateway 2.0).
 *
 * The catalog is small enough to score in process: every call tokenises the
 * query, folds Polish diacritics, expands synonyms, scores tool name, title,
 * group, description and parameters with IDF weights, and returns ranked hits.
 * The synonym table is language data, not agent-facing text.
 */

import { paginateItems } from '../lib/tool-results.js'

export type ToolSearchDetail = 'compact' | 'names' | 'summary' | 'full'

export interface SearchableTool {
  name: string
  title: string
  description: string
  group: string
  source: 'builtin' | 'bridge'
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  bridgeServer?: {
    id: string
    name: string
    remoteToolName: string
    nativeMounted: boolean
  }
}

export interface ToolSearchHit {
  name: string
  tool?: string
  title: string
  group: string
  source?: 'builtin' | 'bridge'
  description?: string
  score?: number
  relevance?: number
  approximate?: boolean
  requiredParams?: string[]
  optionalParams?: string[]
  callHint?: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  bridgeServer?: SearchableTool['bridgeServer']
}

export interface ToolSearchResult {
  query: string
  group: string | null
  detail: ToolSearchDetail
  total: number
  returned: number
  approximate: boolean
  hint?: string
  expandedTerms: string[]
  matches: ToolSearchHit[]
  limit: number
  nextCursor: string | null
  pagination: { limit: number; total: number; returned: number; nextCursor: string | null }
}

// i18n-data: synonym clusters and stopwords used for query matching only.
const SYNONYM_CLUSTERS: string[][] = [
  ['memory', 'memories', 'memo', 'note', 'notes', 'pamiec', 'pamieci', 'pamiecia', 'notatka', 'notatke', 'notatki', 'notatek', 'wpis', 'wpisy', 'wpisu', 'zapamietaj', 'remember'],
  ['set', 'save', 'store', 'write', 'create', 'add', 'make', 'insert', 'ingest', 'zapisz', 'zapisywac', 'dodaj', 'dodac', 'utworz', 'nowy', 'nowa', 'nowe', 'nowego', 'ustaw'],
  ['edit', 'modify', 'update', 'replace', 'patch', 'zmien', 'edytuj', 'edytowac', 'popraw', 'poprawic', 'aktualizuj'],
  ['list', 'show', 'display', 'print', 'enumerate', 'wylistuj', 'wypisz', 'pokaz', 'pokazac', 'wyswietl', 'wyswietlic', 'lista', 'listy', 'wszystkie', 'all'],
  ['read', 'get', 'retrieve', 'inspect', 'view', 'odczytaj', 'odczyt', 'czytaj', 'readme'],
  ['search', 'find', 'query', 'lookup', 'grep', 'match', 'szukaj', 'znajdz', 'wyszukaj', 'wyszukiwanie', 'przeszukaj', 'szukanie', 'podobne', 'similar'],
  ['delete', 'remove', 'drop', 'destroy', 'clear', 'erase', 'reset', 'usun', 'skasuj', 'wyczysc', 'wyczyscic', 'usuwanie'],
  ['git', 'repo', 'repository', 'repozytorium'],
  ['commit', 'commits', 'commitow'],
  ['branch', 'branches', 'galaz', 'galezie'],
  ['diff', 'changes', 'zmian', 'zmiany', 'zmiana'],
  ['history', 'historia', 'historie', 'historii', 'log', 'logi', 'recent', 'ostatni', 'ostatniego', 'ostatnie'],
  ['status', 'state', 'stan', 'check', 'sprawdz', 'sprawdzic'],
  ['test', 'tests', 'testy', 'testow', 'testu', 'testowanie', 'suite'],
  ['run', 'runs', 'running', 'execute', 'exec', 'start', 'trigger', 'uruchom', 'uruchomic', 'wykonaj', 'wykonac', 'play', 'zagraj', 'graj', 'wdroz', 'wdrozyc'],
  ['fail', 'failed', 'failures', 'failure', 'nieudane', 'nieudany', 'nieudanych', 'blad', 'bledy', 'errors'],
  ['sandbox', 'sandboxie', 'sandboxa', 'sandboxem', 'piaskownica', 'piaskownicy'],
  ['deploy', 'deployment', 'deploymentu', 'deployments', 'wdrozenie', 'wdrozenia', 'wdrozeniu', 'release', 'publish', 'produkcja', 'produkcje', 'production', 'prod'],
  ['app', 'applications', 'application', 'aplikacja', 'aplikacje', 'aplikacji', 'aplikacje'],
  ['pr', 'pull', 'request', 'requesta', 'requests', 'pullrequest'],
  ['trace', 'traces', 'slad', 'sladu', 'wywolanie', 'wywolania', 'wywolan', 'call', 'calls', 'invoke'],
  ['cost', 'costs', 'koszt', 'koszty', 'kosztow', 'kosztu', 'expense', 'spend', 'usd', 'billing'],
  ['report', 'raport', 'raportu', 'raporty', 'summary', 'podsumowanie'],
  ['analyze', 'analyse', 'analiza', 'przeanalizuj', 'analizuj'],
  ['usage', 'tokens', 'tokeny', 'tokenow', 'tokenu', 'zuzycie', 'zuzyje', 'zuzyl', 'zuzyly', 'consumption', 'consume', 'used', 'use', 'uzycie', 'wykorzystanie'],
  ['token', 'tokenu', 'tokenow', 'tokeny', 'tokens', 'bearer', 'api'],
  ['budget', 'budzet', 'budzetu', 'budzety', 'envelope', 'limit'],
  ['task', 'tasks', 'zadanie', 'zadania', 'zadan', 'zadaniu', 'todo'],
  ['goal', 'goals', 'cel', 'celu', 'cele', 'celem', 'objective'],
  ['rag'],
  ['file', 'files', 'plik', 'pliki', 'plikow', 'plikach', 'pliku', 'katalog', 'katalogu', 'directory', 'folder', 'path', 'sciezka', 'sciezki'],
  ['document', 'documents', 'documentation', 'doc', 'dokument', 'dokumentu', 'dokumenty', 'text', 'tekst', 'markdown', 'tresc'],
  ['index', 'indeks', 'indexuj', 'zaindeksuj', 'chunk', 'ingest'],
  ['graph', 'graf', 'grafie', 'node', 'nodes', 'wezel', 'wezla', 'wezly', 'edge', 'krawedz', 'link', 'polacz', 'connect', 'relacja', 'relationship', 'sasiadow', 'neighbors'],
  ['web', 'www', 'strona', 'strony', 'internet', 'internetowa', 'page', 'url', 'fetch', 'pobierz', 'download'],
  ['http', 'api', 'endpoint'],
  ['browser', 'przeglarka', 'przegladarka', 'screenshot', 'zrzut', 'ekran', 'click', 'klik', 'type', 'wpisz', 'navigate', 'otworz', 'open', 'nawiguj'],
  ['secret', 'secrets', 'sekret', 'sekrety', 'sekretu', 'sejf', 'vault', 'credential', 'haslo', 'password'],
  ['agent', 'agents', 'agenta', 'agentow', 'agentem', 'swarm', 'team', 'zespol'],
  ['artifact', 'artifacts', 'artefakt', 'artefakty', 'artefaktu'],
  ['snapshot', 'snapshots', 'migawka', 'backup', 'kopia', 'restore', 'przywroc', 'przywrocic'],
  ['skill', 'skills', 'umiejetnosc', 'umiejetnosci'],
  ['workflow', 'workflows', 'przeplyw', 'przeplywu', 'automation', 'automatyzacja', 'pipeline'],
  ['prompt', 'prompts', 'promptu', 'szablon', 'template'],
  ['process', 'processes', 'proces', 'procesu', 'procesy', 'background'],
  ['db', 'database', 'baza', 'bazy', 'sql', 'sqlite', 'query', 'zapytanie', 'tabela', 'table', 'schema', 'schemat'],
  ['dojo', 'trening', 'training', 'sparring'],
  ['performance', 'latency', 'wydajnosc', 'wydajnosci', 'szybkosc'],
  ['today', 'dzisiejszy', 'dzisiaj', 'daily'],
]

const EXTRA_EXPANSIONS: Record<string, string[]> = {
  wdroz: ['deploy', 'release', 'execute', 'run', 'trigger'],
  wdrozyc: ['deploy', 'release', 'execute', 'run', 'trigger'],
  pokaz: ['list', 'show', 'read'],
  wyswietl: ['list', 'show', 'read'],
  sprawdz: ['status', 'check', 'inspect', 'read'],
  // German
  notiz: ['memory', 'note'],
  notizen: ['memory', 'notes'],
  gedachtnis: ['memory'],
  speichern: ['save', 'set', 'store', 'write'],
  sichern: ['save', 'set'],
  schreiben: ['write', 'create'],
  erstellen: ['create', 'add', 'make'],
  hinzufugen: ['add', 'create'],
  bearbeiten: ['edit', 'update', 'modify'],
  andern: ['change', 'update', 'edit'],
  aktualisieren: ['update', 'edit'],
  auflisten: ['list', 'show'],
  zeigen: ['show', 'display', 'list'],
  anzeigen: ['show', 'display'],
  liste: ['list'],
  lesen: ['read', 'get'],
  abrufen: ['get', 'read', 'retrieve'],
  offnen: ['open', 'get'],
  suchen: ['search', 'find', 'query'],
  finden: ['find', 'search'],
  durchsuchen: ['search', 'grep'],
  loschen: ['delete', 'remove'],
  entfernen: ['delete', 'remove'],
  bereinigen: ['clear', 'reset'],
  prufen: ['check', 'status', 'verify'],
  testen: ['test', 'run'],
  ausfuhren: ['run', 'execute'],
  starten: ['start', 'run'],
  bereitstellen: ['deploy', 'release', 'publish'],
  veroffentlichen: ['publish', 'deploy', 'release'],
  ausrollen: ['deploy', 'release'],
  datei: ['file'],
  dateien: ['files'],
  verzeichnis: ['directory', 'folder'],
  ordner: ['folder', 'directory'],
  aufgabe: ['task'],
  aufgaben: ['tasks'],
  ziel: ['goal'],
  ziele: ['goals'],
  kosten: ['cost', 'costs'],
  ausgaben: ['spend', 'cost'],
  verbrauch: ['usage', 'consumption'],
  verlauf: ['history', 'recent'],
  letzte: ['last', 'recent'],
  letzten: ['last', 'recent'],
  zweig: ['branch'],
  geheimnis: ['secret'],
  geheimnisse: ['secrets'],
  passwort: ['password', 'secret'],
  team: ['agent', 'agents', 'swarm'],
  knoten: ['node', 'nodes'],
  verbinden: ['link', 'connect'],
  seite: ['page', 'web'],
  aufnahme: ['screenshot', 'snapshot'],
  protokoll: ['trace', 'log'],
  aufruf: ['call', 'trace'],
  aufrufe: ['calls', 'traces'],
  // French
  memoire: ['memory'],
  souvenir: ['memory', 'note'],
  enregistrer: ['save', 'set', 'store'],
  sauvegarder: ['save', 'store'],
  creer: ['create', 'add', 'set'],
  ajouter: ['add', 'create'],
  ecrire: ['write', 'create'],
  modifier: ['edit', 'update'],
  editer: ['edit', 'update'],
  lister: ['list', 'show'],
  afficher: ['show', 'display', 'list'],
  montrer: ['show', 'display'],
  tous: ['all'],
  toutes: ['all'],
  lire: ['read', 'get'],
  obtenir: ['get', 'retrieve'],
  ouvrir: ['open'],
  chercher: ['search', 'find'],
  trouver: ['find', 'search'],
  rechercher: ['search'],
  supprimer: ['delete', 'remove'],
  effacer: ['clear', 'delete'],
  enlever: ['remove', 'delete'],
  etat: ['state', 'status'],
  verifier: ['check', 'verify', 'inspect'],
  controler: ['check', 'verify'],
  tester: ['test', 'run'],
  executer: ['run', 'execute'],
  lancer: ['run', 'start', 'execute'],
  demarrer: ['start', 'run'],
  deployer: ['deploy', 'release'],
  publier: ['publish', 'release'],
  fichier: ['file'],
  fichiers: ['files'],
  dossier: ['folder', 'directory'],
  repertoire: ['directory', 'folder'],
  tache: ['task'],
  taches: ['tasks'],
  objectif: ['goal'],
  objectifs: ['goals'],
  cout: ['cost'],
  couts: ['costs'],
  depense: ['spend', 'cost'],
  consommation: ['usage', 'consumption'],
  limite: ['limit'],
  historique: ['history'],
  recent: ['recent', 'last'],
  derniers: ['last', 'recent'],
  branche: ['branch'],
  motdepasse: ['password', 'secret'],
  equipe: ['team', 'agent'],
  graphe: ['graph'],
  noeud: ['node'],
  noeuds: ['nodes'],
  lier: ['link', 'connect'],
  navigateur: ['browser'],
  capture: ['screenshot', 'snapshot'],
  appel: ['call', 'trace'],
  appels: ['calls', 'traces'],
  resume: ['summary', 'report'],
  rapport: ['report', 'summary'],
  analyser: ['analyze', 'analyse'],
  analyse: ['analyze', 'analysis'],
  utilisation: ['usage'],
  jetons: ['tokens'],
  aujourdhui: ['today'],
  quotidien: ['daily', 'today'],
  latence: ['latency', 'performance'],
  // Spanish
  memoria: ['memory'],
  recuerdo: ['memory', 'note'],
  guardar: ['save', 'set', 'store'],
  agregar: ['add', 'create'],
  anadir: ['add', 'create'],
  crear: ['create', 'add'],
  escribir: ['write', 'create'],
  editar: ['edit', 'update'],
  actualizar: ['update', 'edit'],
  listar: ['list', 'show'],
  mostrar: ['show', 'display', 'list'],
  todos: ['all'],
  todas: ['all'],
  leer: ['read', 'get'],
  obtener: ['get', 'retrieve'],
  abrir: ['open'],
  buscar: ['search', 'find'],
  encontrar: ['find', 'search'],
  eliminar: ['delete', 'remove'],
  borrar: ['delete', 'clear'],
  quitar: ['remove', 'delete'],
  estatus: ['status', 'state'],
  comprobar: ['check', 'verify'],
  verificar: ['check', 'verify'],
  probar: ['test', 'try'],
  prueba: ['test'],
  pruebas: ['tests'],
  ejecutar: ['run', 'execute'],
  lanzar: ['run', 'start', 'launch'],
  iniciar: ['start', 'run'],
  desplegar: ['deploy', 'release'],
  publicar: ['publish', 'release'],
  archivo: ['file'],
  archivos: ['files'],
  carpeta: ['folder', 'directory'],
  directorio: ['directory', 'folder'],
  tarea: ['task'],
  tareas: ['tasks'],
  objetivo: ['goal'],
  objetivos: ['goals'],
  meta: ['goal'],
  costo: ['cost'],
  costos: ['costs'],
  gasto: ['spend', 'cost'],
  gastos: ['spend', 'costs'],
  consumo: ['usage', 'consumption'],
  presupuesto: ['budget'],
  historial: ['history'],
  reciente: ['recent'],
  ultimos: ['last', 'recent'],
  rama: ['branch'],
  secreto: ['secret'],
  secretos: ['secrets'],
  contrasena: ['password', 'secret'],
  agente: ['agent'],
  agentes: ['agents'],
  equipo: ['team'],
  grafo: ['graph'],
  nodo: ['node'],
  nodos: ['nodes'],
  enlazar: ['link', 'connect'],
  pagina: ['page', 'web'],
  sitio: ['site', 'web'],
  navegador: ['browser'],
  captura: ['screenshot', 'snapshot'],
  traza: ['trace'],
  llamada: ['call'],
  llamadas: ['calls'],
  informe: ['report', 'summary'],
  resumen: ['summary', 'report'],
  analizar: ['analyze', 'analyse'],
  analisis: ['analysis', 'analyze'],
  uso: ['usage'],
  hoy: ['today'],
  diario: ['daily', 'today'],
  // Ukrainian (normalised without apostrophes)
  память: ['memory'],
  нотатка: ['note', 'memory'],
  нотатки: ['notes', 'memory'],
  запис: ['note', 'memory'],
  зберегти: ['save', 'set', 'store'],
  додати: ['add', 'create'],
  створити: ['create', 'add'],
  записати: ['write', 'save'],
  редагувати: ['edit', 'update'],
  оновити: ['update', 'edit'],
  змінити: ['change', 'update'],
  список: ['list'],
  показати: ['show', 'display', 'list'],
  вивести: ['list', 'show'],
  всі: ['all'],
  прочитати: ['read', 'get'],
  читати: ['read'],
  отримати: ['get', 'retrieve'],
  відкрити: ['open'],
  пошук: ['search'],
  шукати: ['search', 'find'],
  знайти: ['find', 'search'],
  видалити: ['delete', 'remove'],
  очистити: ['clear', 'delete'],
  прибрати: ['remove', 'delete'],
  статус: ['status'],
  стан: ['state', 'status'],
  перевірити: ['check', 'verify'],
  тест: ['test'],
  тести: ['tests'],
  перевірка: ['test', 'check'],
  запустити: ['run', 'start', 'execute'],
  виконати: ['execute', 'run'],
  старт: ['start', 'run'],
  розгорнути: ['deploy', 'release'],
  опублікувати: ['publish', 'release'],
  файл: ['file'],
  файли: ['files'],
  теки: ['folder', 'directory'],
  папка: ['folder', 'directory'],
  завдання: ['task', 'tasks'],
  задачі: ['tasks'],
  ціль: ['goal'],
  цілі: ['goals'],
  мета: ['goal'],
  витрати: ['cost', 'spend', 'usage'],
  вартість: ['cost'],
  використання: ['usage'],
  бюджет: ['budget'],
  ліміт: ['limit'],
  історія: ['history'],
  останні: ['last', 'recent'],
  недавні: ['recent'],
  гілка: ['branch'],
  гілки: ['branches'],
  секрет: ['secret'],
  секрети: ['secrets'],
  пароль: ['password', 'secret'],
  агент: ['agent'],
  агенти: ['agents'],
  команда: ['team'],
  граф: ['graph'],
  вузол: ['node'],
  вузли: ['nodes'],
  звязати: ['link', 'connect'],
  сторінка: ['page', 'web'],
  сайт: ['site', 'web'],
  веб: ['web'],
  браузер: ['browser'],
  знімок: ['screenshot', 'snapshot'],
  трасування: ['trace'],
  виклик: ['call'],
  виклики: ['calls'],
  звіт: ['report', 'summary'],
  підсумок: ['summary', 'report'],
  аналізувати: ['analyze'],
  аналіз: ['analysis', 'analyze'],
  сьогодні: ['today'],
  щоденний: ['daily', 'today'],
}

const STOPWORDS = new Set(
  'a an the to of in on for with and or is are be by from at as it this that my me i we you your do does did how many jak na do w z ze i o od po za dla sie jest sa oraz lub albo aby ze gdy kiedy nowy nowe nowa moich mojej swojego swojej prosze please can could would should will ile'.split(
    ' ',
  ),
)
// i18n-data-end

const FORM_TO_EXPANSIONS = new Map<string, Set<string>>()
for (const cluster of SYNONYM_CLUSTERS) {
  const unique = [...new Set(cluster)]
  for (const form of unique) {
    const set = FORM_TO_EXPANSIONS.get(form) ?? new Set<string>()
    for (const word of unique) set.add(word)
    FORM_TO_EXPANSIONS.set(form, set)
  }
}
for (const [form, extras] of Object.entries(EXTRA_EXPANSIONS)) {
  const set = FORM_TO_EXPANSIONS.get(form) ?? new Set<string>()
  for (const word of extras) set.add(word)
  FORM_TO_EXPANSIONS.set(form, set)
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ł/g, 'l')
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/ø/g, 'o')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// Action intent groups in the six console languages. They are used only to
// rank actions: when a query clearly asks for a status or a list, a sibling
// such as *_checks or *_get is demoted instead of winning on shared words.
const INTENT_TOKENS: Record<string, string[]> = {
  read: ['show', 'display', 'print', 'pokaz', 'pokazac', 'wyswietl', 'wyswietlic', 'zeigen', 'anzeigen', 'afficher', 'montrer', 'mostrar', 'показати', 'вивести'],
  status: ['status', 'state', 'stan', 'zustand', 'statut', 'etat', 'estado', 'статус', 'стан'],
  check: ['check', 'checks', 'verify', 'sprawdz', 'sprawdzic', 'prufen', 'verifier', 'controler', 'comprobar', 'verificar', 'перевірити'],
  list: ['list', 'enumerate', 'wylistuj', 'wypisz', 'lista', 'liste', 'auflisten', 'lister', 'listar', 'список'],
  get: ['get', 'read', 'retrieve', 'inspect', 'view', 'odczytaj', 'czytaj', 'readme', 'lesen', 'abrufen', 'lire', 'obtenir', 'leer', 'obtener', 'прочитати', 'читати', 'отримати'],
  set: ['set', 'save', 'store', 'write', 'create', 'add', 'make', 'insert', 'zapisz', 'dodaj', 'utworz', 'speichern', 'erstellen', 'schreiben', 'enregistrer', 'sauvegarder', 'creer', 'ajouter', 'ecrire', 'guardar', 'crear', 'anadir', 'agregar', 'escribir', 'зберегти', 'додати', 'створити', 'записати'],
  update: ['edit', 'modify', 'update', 'replace', 'patch', 'zmien', 'edytuj', 'popraw', 'aktualizuj', 'bearbeiten', 'andern', 'aktualisieren', 'modifier', 'editer', 'actualizar', 'editar', 'редагувати', 'оновити', 'змінити'],
  delete: ['delete', 'remove', 'drop', 'destroy', 'clear', 'erase', 'reset', 'usun', 'skasuj', 'wyczysc', 'loschen', 'entfernen', 'bereinigen', 'supprimer', 'effacer', 'enlever', 'eliminar', 'borrar', 'quitar', 'видалити', 'очистити', 'прибрати'],
  search: ['search', 'find', 'query', 'lookup', 'grep', 'match', 'szukaj', 'znajdz', 'wyszukaj', 'przeszukaj', 'suchen', 'finden', 'durchsuchen', 'chercher', 'trouver', 'rechercher', 'buscar', 'encontrar', 'пошук', 'шукати', 'знайти'],
  run: ['run', 'execute', 'exec', 'start', 'trigger', 'uruchom', 'wykonaj', 'ausfuhren', 'starten', 'executer', 'lancer', 'demarrer', 'ejecutar', 'lanzar', 'iniciar', 'запустити', 'виконати'],
  deploy: ['deploy', 'release', 'publish', 'wdroz', 'wdrozenie', 'bereitstellen', 'veroffentlichen', 'ausrollen', 'deployer', 'publier', 'desplegar', 'publicar', 'розгорнути', 'опублікувати'],
  test: ['test', 'tests', 'testy', 'testow', 'testowanie', 'suite', 'testen', 'tester', 'probar', 'prueba', 'pruebas', 'тест', 'тести'],
}

const ACTION_TOKEN_CANON = new Map<string, Set<string>>()
for (const [canonical, tokens] of Object.entries(INTENT_TOKENS)) {
  for (const token of tokens) {
    const normalized = token.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const set = ACTION_TOKEN_CANON.get(normalized) ?? new Set<string>()
    set.add(canonical)
    ACTION_TOKEN_CANON.set(normalized, set)
  }
}

const INTENT_COMPAT: Record<string, Set<string>> = {
  read: new Set(['list', 'get', 'search', 'status']),
  status: new Set(['status']),
  check: new Set(['check']),
  list: new Set(['list']),
  get: new Set(['get']),
  search: new Set(['search']),
  set: new Set(['set']),
  update: new Set(['update']),
  delete: new Set(['delete']),
  run: new Set(['run']),
  deploy: new Set(['run', 'deploy']),
  test: new Set(['run', 'test']),
}
const READ_ACTIONS = new Set(['read', 'list', 'get', 'search', 'status', 'check'])

function rawTokens(text: string): string[] {
  return normalizeText(text).split(/\s+/).filter(Boolean)
}

function stem(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1)
  if (token.length > 5 && token.endsWith('ing')) return token.slice(0, -3)
  if (token.length > 4 && token.endsWith('ed')) return token.slice(0, -2)
  return token
}

function expandToken(raw: string): string[] {
  const out = new Set([raw, stem(raw)])
  const cluster = FORM_TO_EXPANSIONS.get(raw)
  if (cluster) for (const word of cluster) out.add(word)
  if (raw.length > 4) {
    for (const suffix of ['ami', 'ach', 'owi', 'ego', 'iej', 'ych', 'ich', 'ie', 'em', 'om', 'ow']) {
      if (raw.endsWith(suffix) && raw.length - suffix.length >= 3) {
        const base = raw.slice(0, -suffix.length)
        out.add(base)
        const stemmedCluster = FORM_TO_EXPANSIONS.get(base)
        if (stemmedCluster) for (const word of stemmedCluster) out.add(word)
        break
      }
    }
  }
  return [...out]
}

interface QueryTerm {
  raw: string
  expansions: string[]
}

function actionCanonOfToken(token: string): Set<string> {
  return ACTION_TOKEN_CANON.get(token) ?? ACTION_TOKEN_CANON.get(stem(token)) ?? new Set<string>()
}

function toolFamilyAndAction(name: string): { family: string; action: Set<string> } {
  const parts = name.toLowerCase().split('_')
  const last = parts[parts.length - 1] ?? ''
  const action = actionCanonOfToken(last)
  if (action.size > 0 && parts.length > 1) {
    return { family: parts.slice(0, -1).join('_'), action }
  }
  return { family: name.toLowerCase(), action: new Set<string>() }
}

function toolActionCanon(name: string): Set<string> {
  return toolFamilyAndAction(name).action
}

function detectQueryIntents(terms: QueryTerm[]): { intents: Set<string>; primary: string | null } {
  const ordered: string[] = []
  let hasStatusNoun = false
  const statusNouns = new Set(['status', 'state', 'stan', 'zustand', 'statut', 'etat', 'estado', 'статус', 'стан'])
  for (const term of terms) {
    for (const candidate of [term.raw, stem(term.raw)]) {
      const canon = ACTION_TOKEN_CANON.get(candidate)
      if (!canon) continue
      for (const value of canon) {
        if (!ordered.includes(value)) ordered.push(value)
        if (value === 'status' && statusNouns.has(candidate)) hasStatusNoun = true
      }
    }
  }
  // Explicit status noun wins ("sprawdź status" asks for status, not checks);
  // otherwise the first non-generic verb is the action ("add ... list" -> add).
  const primary = hasStatusNoun ? 'status' : (ordered.find((value) => value !== 'read') ?? ordered[0] ?? null)
  return { intents: new Set(ordered), primary }
}

function parseQuery(query: string): {
  terms: QueryTerm[]
  normalized: string
  expanded: string[]
  intents: Set<string>
  primaryIntent: string | null
} {
  const normalized = normalizeText(query)
  const terms: QueryTerm[] = []
  const expanded = new Set<string>()
  for (const raw of normalized ? normalized.split(' ') : []) {
    if (STOPWORDS.has(raw) || raw.length < 2) continue
    const expansions = expandToken(raw)
    terms.push({ raw, expansions })
    for (const value of expansions) expanded.add(value)
  }
  const detected = detectQueryIntents(terms)
  return { terms, normalized, expanded: [...expanded].sort(), intents: detected.intents, primaryIntent: detected.primary }
}

interface IndexedTool {
  entry: SearchableTool
  nameTokens: Set<string>
  titleTokens: Set<string>
  descTokens: Set<string>
  groupTokens: Set<string>
  paramTokens: Set<string>
  allTokens: Set<string>
}

function tokensOf(text: string): Set<string> {
  return new Set(rawTokens(text).flatMap((token) => [token, stem(token)]))
}

function indexTool(entry: SearchableTool): IndexedTool {
  const nameTokens = new Set(entry.name.toLowerCase().split('_').flatMap((token) => [token, stem(token)]))
  const titleTokens = tokensOf(entry.title)
  const descTokens = tokensOf(entry.description)
  const groupTokens = new Set(entry.group.toLowerCase().split('_').flatMap((token) => [token, stem(token)]))
  const props =
    entry.inputSchema && typeof entry.inputSchema === 'object' && entry.inputSchema.properties && typeof entry.inputSchema.properties === 'object' && !Array.isArray(entry.inputSchema.properties)
      ? Object.keys(entry.inputSchema.properties as Record<string, unknown>)
      : []
  const paramTokens = new Set([...props.map((prop) => prop.toLowerCase()), ...props.flatMap((prop) => prop.toLowerCase().split('_'))])
  return {
    entry,
    nameTokens,
    titleTokens,
    descTokens,
    groupTokens,
    paramTokens,
    allTokens: new Set([...nameTokens, ...titleTokens, ...descTokens, ...groupTokens, ...paramTokens]),
  }
}

function fieldMatch(term: string, fieldTokens: Set<string>): number {
  return fieldTokens.has(term) || fieldTokens.has(stem(term)) ? 1 : 0
}

function buildIdf(tools: IndexedTool[]): Map<string, number> {
  const df = new Map<string, number>()
  for (const tool of tools) for (const token of tool.allTokens) df.set(token, (df.get(token) ?? 0) + 1)
  const total = Math.max(tools.length, 1)
  const out = new Map<string, number>()
  for (const [token, count] of df) {
    out.set(token, 0.5 + 0.5 * Math.log(1 + total / count) / Math.log(1 + total))
  }
  return out
}

function scoreTool(
  tool: IndexedTool,
  query: { terms: QueryTerm[]; normalized: string; intents?: Set<string>; primaryIntent?: string | null },
  idf: Map<string, number>,
  context: { familyMatchesIntent?: boolean } = {},
): { score: number; matched: number } {
  let score = 0
  let matched = 0
  for (const term of query.terms) {
    let best = 0
    let groupMatch = false
    for (const expanded of term.expansions) {
      const weight = idf.get(stem(expanded)) ?? 1
      // R8b field weights: name > title > description > group > parameters.
      // The group only refines a hit; it must not outrank the tool's own name.
      if (fieldMatch(expanded, tool.groupTokens) > 0) groupMatch = true
      const raw =
        fieldMatch(expanded, tool.nameTokens) * 16 +
        fieldMatch(expanded, tool.titleTokens) * 7 +
        fieldMatch(expanded, tool.descTokens) * 5 +
        fieldMatch(expanded, tool.groupTokens) * 3.5 +
        fieldMatch(expanded, tool.paramTokens) * 1
      const scaled = raw * weight
      if (scaled > best) best = scaled
    }
    if (best > 0) {
      matched += 1
      score += best
    }
    // Group/profile awareness is additive: a query word that names the tool's
    // group (e.g. "tasks") lifts the tool even when its name does not repeat it.
    if (groupMatch) score += 6
  }
  score += matched * 3

  // Action intent: prefer the tool whose verb answers the question and demote
  // near-duplicate siblings (e.g. pr_checks vs pr_status for "sprawdź status").
  const primary = query.primaryIntent ?? null
  const compatible = primary ? (INTENT_COMPAT[primary] ?? new Set([primary])) : null
  const action = toolActionCanon(tool.entry.name)
  if (primary && compatible && action.size > 0) {
    let agrees = false
    for (const value of action) if (compatible.has(value)) agrees = true
    if (agrees) {
      score *= 1.25
    } else if (context.familyMatchesIntent) {
      const toolIsRead = [...action].some((value) => READ_ACTIONS.has(value))
      const primaryIsRead = READ_ACTIONS.has(primary)
      score *= primaryIsRead && toolIsRead ? 0.8 : 0.7
    }
  }

  // Literal tool name in the query is the strongest signal.
  const namePhrase = tool.entry.name.toLowerCase().replace(/_/g, ' ')
  if (query.normalized === namePhrase) score += 140
  else if (` ${query.normalized} `.includes(` ${namePhrase} `)) score += 100
  else {
    const compact = query.normalized.replace(/\s+/g, '')
    if (compact && (compact === tool.entry.name.replace(/_/g, '') || query.normalized === tool.entry.name)) score += 60
  }
  return { score, matched }
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function relevanceOf(score: number): number {
  return score > 0 ? round(score / (score + 12)) : 0
}

function schemaParams(schema?: Record<string, unknown>): { required: string[]; optional: string[] } {
  if (!schema || typeof schema !== 'object') return { required: [], optional: [] }
  const properties =
    schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? Object.keys(schema.properties as Record<string, unknown>)
      : []
  const requiredSet = new Set(
    Array.isArray(schema.required) ? schema.required.filter((value): value is string => typeof value === 'string') : [],
  )
  return {
    required: properties.filter((prop) => requiredSet.has(prop)),
    optional: properties.filter((prop) => !requiredSet.has(prop)),
  }
}

function oneLinePurpose(entry: { title: string; description: string }): string {
  const line = (entry.title || entry.description || '').replace(/\s+/g, ' ').trim()
  return line.length > 100 ? `${line.slice(0, 97)}...` : line
}

function renderHit(
  tool: IndexedTool,
  input: { score: number; detail: ToolSearchDetail; approximate?: boolean },
): ToolSearchHit {
  const entry = tool.entry
  const params = schemaParams(entry.inputSchema)
  if (input.detail === 'compact') {
    // Compact hit budget: name, one-line purpose (title), group and relevance.
    // `tool` stays as the compatibility alias used by gateway callers.
    return {
      name: entry.name,
      title: oneLinePurpose(entry),
      group: entry.group,
      relevance: relevanceOf(input.score),
      ...(input.approximate ? { approximate: true } : {}),
    }
  }
  const base: ToolSearchHit = {
    name: entry.name,
    tool: entry.name,
    title: entry.title,
    group: entry.group,
    source: entry.source,
    ...(input.approximate ? { approximate: true } : {}),
    ...(entry.bridgeServer ? { bridgeServer: entry.bridgeServer } : {}),
  }
  const description =
    input.detail === 'names'
      ? entry.description.slice(0, 110)
      : input.detail === 'summary'
        ? entry.description.slice(0, 260)
        : entry.description
  base.description = description
  base.score = round(input.score)
  base.relevance = relevanceOf(input.score)
  if (input.detail === 'names') return base
  base.requiredParams = params.required
  base.optionalParams = input.detail === 'full' ? params.optional : params.optional.slice(0, 12)
  base.callHint = `${entry.name}({ ${params.required.map((param) => `${param}: ...`).join(', ')} })`
  if (input.detail === 'full') {
    if (entry.inputSchema) base.inputSchema = entry.inputSchema
    if (entry.outputSchema) base.outputSchema = entry.outputSchema
  }
  return base
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost)
    }
    previous = current
  }
  return previous[b.length]!
}

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length)
  return max === 0 ? 0 : 1 - levenshtein(a, b) / max
}

function approximateHit(candidates: IndexedTool[], query: { terms: QueryTerm[]; normalized: string; expanded: string[] }, detail: ToolSearchDetail): { hit: ToolSearchHit; hint: string } {
  const queryTokens = new Set(query.terms.flatMap((term) => [term.raw, ...term.expansions]))
  const groups = new Map<string, IndexedTool[]>()
  for (const tool of candidates) {
    const list = groups.get(tool.entry.group) ?? []
    list.push(tool)
    groups.set(tool.entry.group, list)
  }
  let bestGroup = ''
  let bestGroupScore = -1
  for (const group of groups.keys()) {
    const groupTokens = group.toLowerCase().split('_')
    const overlap = groupTokens.reduce((sum, token) => sum + (queryTokens.has(token) || queryTokens.has(stem(token)) ? 1 : 0), 0)
    const groupScore = overlap * 10 + similarity(query.normalized.replace(/\s+/g, ''), group.replace(/_/g, ''))
    if (groupScore > bestGroupScore || (groupScore === bestGroupScore && group < bestGroup)) {
      bestGroupScore = groupScore
      bestGroup = group
    }
  }
  const pool = groups.get(bestGroup) ?? candidates
  let bestTool = pool[0]!
  let bestToolScore = -1
  for (const tool of pool) {
    const nameTokens = [...tool.nameTokens]
    const overlap = queryTokens.has([...nameTokens][0] ?? '') ? 1 : 0
    const toolScore =
      overlap * 4 +
      Math.max(
        ...query.terms.flatMap((term) => term.expansions.map((expanded) => similarity(expanded, tool.entry.name))),
        0,
      ) +
      similarity(query.normalized.replace(/\s+/g, ''), tool.entry.name.replace(/_/g, ''))
    if (toolScore > bestToolScore || (toolScore === bestToolScore && tool.entry.name < bestTool.entry.name)) {
      bestToolScore = toolScore
      bestTool = tool
    }
  }
  const hit = renderHit(bestTool, { score: 0, detail, approximate: true })
  const hint = `No direct match for "${query.normalized}". Showing one approximation from group "${bestGroup}": ${bestTool.entry.name}. This is a guess, not a confirmed hit. Narrow the search with group="${bestGroup}", a shorter query, or detail="names".`
  return { hit, hint }
}

export function searchToolCatalog(
  entries: SearchableTool[],
  options: {
    query: string
    group?: string | null
    detail?: ToolSearchDetail
    limit?: number
    offset?: number
  },
): ToolSearchResult {
  const query = parseQuery(options.query)
  const detail: ToolSearchDetail = options.detail ?? 'compact'
  const limit = Math.min(Math.max(options.limit ?? 8, 1), 100)
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const groupFilter = options.group ? options.group.trim().toLowerCase().replace(/^bridge$/, 'mcp_bridge') : null
  const candidates = entries
    .filter((entry) => !groupFilter || entry.group.toLowerCase() === groupFilter)
    .map(indexTool)

  if (candidates.length === 0) {
    return {
      query: options.query,
      group: groupFilter,
      detail,
      total: 0,
      returned: 0,
      approximate: false,
      hint: 'No tools are available for this group or profile. Call tool_search without group to list the allowed tools.',
      expandedTerms: query.expanded,
      matches: [],
      limit,
      nextCursor: null,
      pagination: { limit, total: 0, returned: 0, nextCursor: null },
    }
  }

  if (query.terms.length === 0) {
    const sorted = [...candidates].sort((a, b) => a.entry.group.localeCompare(b.entry.group) || a.entry.name.localeCompare(b.entry.name))
    const page = paginateItems(sorted, { offset, limit })
    const matches = page.items.map((tool) => renderHit(tool, { score: 0, detail }))
    return {
      query: options.query,
      group: groupFilter,
      detail,
      total: page.total,
      returned: matches.length,
      approximate: false,
      expandedTerms: query.expanded,
      matches,
      limit: page.limit,
      nextCursor: page.nextCursor,
      pagination: { limit: page.limit, total: page.total, returned: page.returned, nextCursor: page.nextCursor },
    }
  }

  const idf = buildIdf(candidates)
  const familyActions = new Map<string, Set<string>>()
  for (const candidate of candidates) {
    const { family, action } = toolFamilyAndAction(candidate.entry.name)
    if (action.size === 0) continue
    const set = familyActions.get(family) ?? new Set<string>()
    for (const value of action) set.add(value)
    familyActions.set(family, set)
  }
  const compatible = query.primaryIntent ? (INTENT_COMPAT[query.primaryIntent] ?? new Set([query.primaryIntent])) : null
  const scored = candidates
    .map((tool) => {
      const { family } = toolFamilyAndAction(tool.entry.name)
      const siblings = familyActions.get(family)
      const familyMatchesIntent = Boolean(compatible && siblings && [...siblings].some((value) => compatible.has(value)))
      return { tool, ...scoreTool(tool, query, idf, { familyMatchesIntent }) }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.tool.entry.name.localeCompare(b.tool.entry.name))

  if (scored.length === 0) {
    const fallback = approximateHit(candidates, query, detail)
    return {
      query: options.query,
      group: groupFilter,
      detail,
      total: 0,
      returned: 1,
      approximate: true,
      hint: fallback.hint,
      expandedTerms: query.expanded,
      matches: [fallback.hit],
      limit,
      nextCursor: null,
      pagination: { limit, total: 0, returned: 1, nextCursor: null },
    }
  }

  const page = paginateItems(scored, { offset, limit })
  const matches = page.items.map((item) => renderHit(item.tool, { score: item.score, detail }))
  return {
    query: options.query,
    group: groupFilter,
    detail,
    total: page.total,
    returned: matches.length,
    approximate: false,
    expandedTerms: query.expanded,
    matches,
    limit: page.limit,
    nextCursor: page.nextCursor,
    pagination: { limit: page.limit, total: page.total, returned: page.returned, nextCursor: page.nextCursor },
  }
}

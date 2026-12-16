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
  ['history', 'historia', 'historie', 'historii', 'log', 'logi', 'recent', 'ostatni', 'ostatnie', 'ostatniego', 'ostatnich', 'ostatnim', 'latest'],
  ['log', 'logs', 'logi', 'logow', 'logu'],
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
  ['task', 'tasks', 'zadanie', 'zadania', 'zadan', 'zadaniu', 'todo', 'job', 'jobs'],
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
  // R8b-hard: general natural-language, inflection and domain aliases gathered
  // while reviewing human paraphrases. These are language data, not tool names.
  // English
  approve: ['approve', 'approval', 'review', 'reviews', 'status', 'pr', 'pull', 'request'],
  approved: ['approve', 'approved', 'approval', 'reviews', 'status', 'pr', 'pull', 'request'],
  approval: ['approval', 'approve', 'approved', 'reviews', 'status', 'pr', 'pull', 'request'],
  approvals: ['approvals', 'approval', 'reviews', 'status', 'pr', 'pull', 'request'],
  approving: ['approve', 'approval', 'reviews', 'status'],
  validation: ['validation', 'check', 'checks', 'verify', 'valid'],
  validate: ['validation', 'check', 'checks', 'verify'],
  validated: ['validation', 'check', 'checks', 'verify'],
  merge: ['merge', 'pr', 'pull', 'request'],
  merging: ['merge', 'pr', 'pull', 'request'],
  merged: ['merge', 'pr', 'pull', 'request'],
  proposed: ['proposed', 'proposal', 'pr', 'pull', 'request'],
  proposal: ['proposal', 'pr', 'pull', 'request'],
  red: ['red', 'failed', 'failure', 'checks', 'check'],
  printed: ['log', 'logs', 'output', 'stdout', 'report'],
  print: ['log', 'logs', 'output', 'stdout', 'report'],
  prints: ['log', 'logs', 'output', 'stdout', 'report'],
  output: ['output', 'stdout', 'log', 'logs', 'report'],
  standard: ['standard', 'stdout', 'output'],
  running: ['run', 'active'],
  queue: ['queue', 'queued', 'pending', 'waiting', 'inbox'],
  queued: ['queued', 'queue', 'pending', 'waiting', 'inbox'],
  job: ['job', 'jobs', 'task', 'tasks', 'work', 'inbox'],
  jobs: ['jobs', 'job', 'task', 'tasks', 'work', 'inbox'],
  assistant: ['agent', 'agents', 'assistant', 'fleet'],
  assistants: ['agents', 'agent', 'assistants', 'assistant', 'fleet'],
  fleet: ['fleet', 'agents', 'stats', 'statistics', 'totals', 'activity'],
  total: ['total', 'totals', 'stats', 'statistics', 'count', 'summary'],
  totals: ['totals', 'total', 'stats', 'statistics', 'count', 'summary'],
  active: ['active', 'activity', 'stats', 'usage'],
  activity: ['activity', 'active', 'stats', 'usage'],
  archive: ['archive', 'vault', 'knowledge', 'store'],
  archives: ['archives', 'archive', 'vault', 'knowledge'],
  entry: ['entry', 'record', 'item'],
  entries: ['entries', 'entry', 'records', 'items'],
  identifier: ['identifier', 'id', 'key'],
  reminder: ['reminder', 'note', 'memory', 'remember'],
  reminders: ['reminders', 'reminder', 'note', 'memory'],
  durable: ['durable', 'persistent', 'keep', 'memory'],
  survives: ['survive', 'persist', 'durable', 'restart'],
  survive: ['survive', 'persist', 'durable', 'restart'],
  restarts: ['restart', 'resume', 'session'],
  restart: ['restart', 'resume', 'session'],
  recurring: ['recurring', 'repeated', 'repeat', 'schedule', 'scheduled', 'cron'],
  repeated: ['repeated', 'recurring', 'repeat', 'schedule', 'scheduled', 'cron'],
  repeat: ['repeat', 'recurring', 'schedule', 'scheduled', 'cron'],
  repeating: ['repeating', 'recurring', 'repeat', 'schedule', 'cron'],
  automatic: ['automatic', 'automation', 'automated', 'schedule', 'scheduled', 'cron'],
  automatically: ['automatically', 'automatic', 'automation', 'schedule', 'scheduled', 'cron'],
  automated: ['automated', 'automatic', 'automation', 'schedule', 'scheduled', 'cron'],
  daily: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
  day: ['day', 'daily', 'schedule', 'scheduled', 'cron', 'today'],
  morning: ['morning', 'daily', 'schedule', 'scheduled', 'cron'],
  acceptance: ['acceptance', 'criteria', 'verify', 'goal'],
  criteria: ['criteria', 'criterion', 'acceptance', 'verify', 'goal'],
  prove: ['prove', 'verify', 'check', 'evidence'],
  proves: ['proves', 'prove', 'verify', 'check'],
  proof: ['proof', 'prove', 'verify', 'evidence'],
  another: ['another', 'external', 'other', 'additional', 'new'],
  connect: ['connect', 'connection', 'register', 'link', 'bridge'],
  connects: ['connect', 'connection', 'register', 'link', 'bridge'],
  latest: ['last', 'recent', 'latest'],
  // Polish (normalised without diacritics)
  zobacz: ['see', 'read', 'view', 'get', 'inspect'],
  zobaczyc: ['see', 'read', 'view', 'get', 'inspect'],
  otworz: ['open', 'read', 'view', 'get', 'inspect'],
  otworzyc: ['open', 'read', 'view', 'get', 'inspect'],
  szczegol: ['detail', 'details', 'inspect', 'get', 'read', 'single'],
  szczegoly: ['detail', 'details', 'inspect', 'get', 'read', 'single'],
  szczegolow: ['detail', 'details', 'inspect', 'get', 'read', 'single'],
  tresc: ['content', 'text', 'body', 'read', 'full', 'template'],
  definicja: ['definition', 'describe', 'inspect', 'get'],
  definicje: ['definition', 'describe', 'inspect', 'get'],
  definicji: ['definition', 'describe', 'inspect', 'get'],
  kroki: ['step', 'steps'],
  krokow: ['step', 'steps'],
  zabezpieczyc: ['backup', 'snapshot', 'protect', 'secure'],
  zabezpiecz: ['backup', 'snapshot', 'protect', 'secure'],
  odtworzyc: ['restore', 'recover'],
  odtworzy: ['restore', 'recover'],
  przekazanie: ['handover', 'handoff', 'continue', 'save'],
  przekazania: ['handover', 'handoff', 'continue', 'save'],
  przekazac: ['handover', 'handoff', 'save'],
  zostaw: ['leave', 'save', 'set', 'handover'],
  zostawic: ['leave', 'save', 'set', 'handover'],
  dokonczyc: ['finish', 'complete', 'continue', 'resume'],
  dokonczy: ['finish', 'complete', 'continue', 'resume'],
  nastepnej: ['next', 'following'],
  nastepna: ['next', 'following'],
  nastepny: ['next', 'following'],
  sesji: ['session', 'handover'],
  sesja: ['session', 'handover'],
  sesje: ['session', 'handover'],
  skopiowac: ['copy', 'clone', 'duplicate'],
  skopiuj: ['copy', 'clone', 'duplicate'],
  kopiuj: ['copy', 'clone', 'duplicate'],
  wspomnienie: ['memory', 'memories', 'memo'],
  wspomnienia: ['memory', 'memories', 'memo'],
  wspomnien: ['memory', 'memories', 'memo'],
  obszar: ['namespace', 'workspace', 'area'],
  obszaru: ['namespace', 'workspace', 'area'],
  obszarze: ['namespace', 'workspace', 'area'],
  poprawka: ['fix', 'patch', 'change', 'update', 'pr'],
  poprawke: ['fix', 'patch', 'change', 'update', 'pr'],
  poprawki: ['fix', 'patch', 'change', 'update', 'pr'],
  poprawek: ['fix', 'patch', 'change', 'update', 'pr'],
  wyslac: ['send', 'push', 'submit', 'open'],
  wyslij: ['send', 'push', 'submit', 'open'],
  wyslanie: ['send', 'push', 'submit', 'open'],
  wysylac: ['send', 'push', 'submit', 'open'],
  przejrzec: ['review', 'inspect', 'read'],
  przejrzyj: ['review', 'inspect', 'read'],
  zaakceptowal: ['approve', 'approved', 'approval', 'reviews', 'status'],
  zaakceptowany: ['approve', 'approved', 'approval', 'reviews', 'status'],
  zaakceptuj: ['approve', 'approved', 'approval', 'reviews', 'status'],
  zatwierdzic: ['approve', 'approved', 'approval', 'reviews', 'status'],
  zatwierdz: ['approve', 'approved', 'approval', 'reviews', 'status'],
  zatwierdzony: ['approve', 'approved', 'approval', 'reviews', 'status'],
  walidacja: ['validation', 'check', 'checks', 'verify'],
  walidacje: ['validation', 'check', 'checks', 'verify'],
  weryfikacja: ['validation', 'check', 'checks', 'verify'],
  weryfikacje: ['validation', 'check', 'checks', 'verify'],
  weryfikacji: ['validation', 'check', 'checks', 'verify'],
  scalenie: ['merge', 'pr', 'pull', 'request'],
  scalenia: ['merge', 'pr', 'pull', 'request'],
  scaleniu: ['merge', 'pr', 'pull', 'request'],
  podpisana: ['sign', 'signed', 'signature'],
  podpisany: ['sign', 'signed', 'signature'],
  podpisane: ['sign', 'signed', 'signature'],
  podpisac: ['sign', 'signed', 'signature'],
  podpisz: ['sign', 'signed', 'signature'],
  podpis: ['sign', 'signed', 'signature'],
  kopie: ['snapshot', 'backup', 'copy'],
  kopii: ['snapshot', 'backup', 'copy'],
  awaria: ['failure', 'incident', 'backup', 'recover'],
  awarii: ['failure', 'incident', 'backup', 'recover'],
  awarie: ['failure', 'incident', 'backup', 'recover'],
  przebieg: ['run', 'runs', 'history'],
  przebiegu: ['run', 'runs', 'history'],
  sprawdzian: ['test', 'tests', 'exam', 'suite'],
  sprawdziany: ['test', 'tests', 'exam', 'suite'],
  sprawdzianow: ['test', 'tests', 'exam', 'suite'],
  sprawdzianie: ['test', 'tests', 'exam', 'suite'],
  udalo: ['fail', 'failed', 'failure', 'error'],
  udac: ['fail', 'failed', 'failure', 'error'],
  udala: ['fail', 'failed', 'failure', 'error'],
  wypisal: ['log', 'logs', 'output', 'stdout'],
  wypisala: ['log', 'logs', 'output', 'stdout'],
  wypisalo: ['log', 'logs', 'output', 'stdout'],
  koperta: ['budget', 'envelope', 'limit'],
  koperty: ['budget', 'envelope', 'limit'],
  koperte: ['budget', 'envelope', 'limit'],
  wydano: ['spend', 'spent', 'usage', 'cost'],
  wydac: ['spend', 'spent', 'usage', 'cost'],
  wydatki: ['spend', 'spent', 'usage', 'cost'],
  rozliczenie: ['report', 'settle', 'summary', 'budget'],
  rozliczenia: ['report', 'settle', 'summary', 'budget'],
  koncowe: ['final', 'end', 'report'],
  koncowy: ['final', 'end', 'report'],
  koncowa: ['final', 'end', 'report'],
  zmieniaj: ['update', 'change', 'modify'],
  zmieniac: ['update', 'change', 'modify'],
  uruchamiaj: ['run', 'start', 'execute'],
  uruchamiac: ['run', 'start', 'execute'],
  wypisuj: ['list', 'show', 'display'],
  wypisywac: ['list', 'show', 'display'],
  czysc: ['delete', 'remove', 'clear'],
  czyscic: ['delete', 'remove', 'clear'],
  usunac: ['delete', 'remove'],
  skasowac: ['delete', 'remove'],
  komit: ['commit', 'commits'],
  komity: ['commit', 'commits'],
  komitem: ['commit', 'commits'],
  komita: ['commit', 'commits'],
  fraza: ['phrase', 'text', 'string', 'search', 'grep'],
  frazy: ['phrase', 'text', 'string', 'search', 'grep'],
  fraze: ['phrase', 'text', 'string', 'search', 'grep'],
  kontener: ['container', 'app'],
  kontenera: ['container', 'app'],
  kontenery: ['container', 'app'],
  kontenerze: ['container', 'app'],
  kontenerem: ['container', 'app'],
  konsola: ['console', 'stdout', 'log', 'logs', 'output'],
  konsole: ['console', 'stdout', 'log', 'logs', 'output'],
  konsoli: ['console', 'stdout', 'log', 'logs', 'output'],
  ostatnich: ['last', 'recent'],
  ostatnim: ['last', 'recent'],
  wdrozen: ['deploy', 'deployment', 'history', 'recent'],
  budzetowej: ['budget'],
  budzetowy: ['budget'],
  budzetowe: ['budget'],
  nazwa: ['name', 'named', 'slug', 'id'],
  nazwie: ['name', 'named', 'slug', 'id'],
  nazwy: ['name', 'named', 'slug', 'id'],
  nazwe: ['name', 'named', 'slug', 'id'],
  praca: ['work', 'job', 'task'],
  prace: ['work', 'job', 'task'],
  pracy: ['work', 'job', 'task'],
  container: ['container', 'app', 'docker'],
  containers: ['containers', 'container', 'app', 'docker'],
  // German (normalised without umlauts)
  zeig: ['show', 'display', 'list', 'read'],
  zeige: ['show', 'display', 'list', 'read'],
  ausgabe: ['output', 'log', 'logs', 'report'],
  hintergrundprozess: ['process', 'background', 'log'],
  hintergrundprozesses: ['process', 'background', 'log'],
  hintergrundprozessen: ['process', 'background', 'log'],
  schlussel: ['key'],
  alle: ['all'],
  automatisch: ['automatic', 'automation', 'schedule', 'scheduled'],
  automatische: ['automatic', 'automation', 'schedule', 'scheduled'],
  taglich: ['daily', 'schedule', 'scheduled'],
  taeglich: ['daily', 'schedule', 'scheduled'],
  wiederkehrend: ['recurring', 'repeat', 'schedule', 'scheduled'],
  wiederholen: ['recurring', 'repeat', 'schedule', 'scheduled'],
  speicher: ['save', 'set', 'store'],
  speichere: ['save', 'set', 'store'],
  speichre: ['save', 'set', 'store', 'speichern'],
  starte: ['run', 'start', 'execute'],
  // French (normalised without accents)
  enregistre: ['save', 'set', 'store', 'write', 'record'],
  enregistres: ['save', 'set', 'store', 'write', 'record'],
  enregistrez: ['save', 'set', 'store', 'write', 'record'],
  cle: ['key'],
  cles: ['key'],
  derniere: ['last', 'recent'],
  dernier: ['last', 'recent'],
  dernieres: ['last', 'recent'],
  modification: ['change', 'changes', 'diff', 'edit'],
  modifications: ['change', 'changes', 'diff', 'edit'],
  depot: ['repo', 'repository', 'git'],
  depots: ['repo', 'repository', 'git'],
  montre: ['show', 'display', 'list', 'read'],
  montrez: ['show', 'display', 'list', 'read'],
  sauvegarde: ['save', 'set', 'store'],
  cree: ['create', 'add', 'set'],
  ajoute: ['add', 'create', 'set'],
  ecris: ['write', 'create', 'set'],
  // Spanish (normalised without accents)
  guarda: ['save', 'set', 'store', 'write'],
  guarde: ['save', 'set', 'store', 'write'],
  guardra: ['save', 'set', 'store', 'write'],
  nota: ['memory', 'note', 'notes'],
  notas: ['memory', 'notes', 'note'],
  clave: ['key'],
  claves: ['key'],
  ultima: ['last', 'recent'],
  ultimo: ['last', 'recent'],
  ultimas: ['last', 'recent'],
  borra: ['delete', 'remove'],
  borre: ['delete', 'remove'],
  elimina: ['delete', 'remove'],
  elimine: ['delete', 'remove'],
  anadi: ['add', 'create', 'set'],
  anade: ['add', 'create', 'set'],
  agrega: ['add', 'create', 'set'],
  crea: ['create', 'add', 'set'],
  escribe: ['write', 'create', 'set'],
  actual: ['current', 'status'],
  // Ukrainian (normalised; apostrophes are removed before tokenisation)
  памяті: ['memory'],
  нотатку: ['note', 'memory', 'notes'],
  збережи: ['save', 'set', 'store', 'write'],
  зміни: ['changes', 'change', 'diff'],
  репозиторії: ['repo', 'repository', 'git'],
  репозиторій: ['repo', 'repository', 'git'],
  репозиторію: ['repo', 'repository', 'git'],
  покажи: ['show', 'display', 'list', 'read'],
  останнього: ['last', 'recent'],
  впали: ['fail', 'failed', 'failure'],
  впав: ['fail', 'failed', 'failure'],
  впала: ['fail', 'failed', 'failure'],
  впасти: ['fail', 'failed', 'failure'],
  перевір: ['check', 'verify', 'inspect', 'read'],
  // English procedure synonyms
  procedure: ['workflow', 'process', 'pipeline', 'procedure'],
  procedures: ['workflow', 'process', 'pipeline', 'procedure'],
  // Italian (normalised without accents)
  salva: ['save', 'set', 'store', 'write'],
  salvare: ['save', 'set', 'store', 'write'],
  salve: ['save', 'set', 'store', 'write'],
  salvo: ['save', 'set', 'store', 'write'],
  mostra: ['show', 'display', 'list', 'read'],
  mostrare: ['show', 'display', 'list', 'read'],
  mostrami: ['show', 'display', 'list', 'read'],
  note: ['memory', 'notes', 'note'],
  chiave: ['key'],
  chiavi: ['key'],
  riunione: ['meeting'],
  ultime: ['last', 'recent'],
  ultimi: ['last', 'recent'],
  modifica: ['change', 'changes', 'diff', 'edit'],
  modifiche: ['change', 'changes', 'diff', 'edit'],
  falliti: ['fail', 'failed', 'failure'],
  fallito: ['fail', 'failed', 'failure'],
  fallite: ['fail', 'failed', 'failure'],
  esecuzione: ['run', 'runs', 'execution'],
  repository: ['repo', 'repository', 'git'],
  // Portuguese (normalised without accents)
  guardo: ['save', 'set', 'store', 'write'],
  salvar: ['save', 'set', 'store', 'write'],
  mostre: ['show', 'display', 'list', 'read'],
  chave: ['key'],
  chaves: ['key'],
  projeto: ['project'],
  projetos: ['project'],
  alteracao: ['change', 'changes', 'diff', 'edit'],
  alteracoes: ['change', 'changes', 'diff', 'edit'],
  repositorio: ['repo', 'repository', 'git'],
  repositorios: ['repo', 'repository', 'git'],
  apaga: ['delete', 'remove'],
  testy: ['check', 'checks', 'verify', 'test', 'tests', 'suite'],
  apague: ['delete', 'remove'],
  apagar: ['delete', 'remove'],
  tarefa: ['task', 'tasks'],
  tarefas: ['task', 'tasks'],
  adicionei: ['add', 'create', 'set'],
  adicionar: ['add', 'create', 'set'],
  adiciona: ['add', 'create', 'set'],
  // Dutch
  sla: ['save', 'set', 'store', 'write'],
  opslaan: ['save', 'set', 'store', 'write'],
  bewaar: ['save', 'set', 'store', 'write'],
  bewaren: ['save', 'set', 'store', 'write'],
  notitie: ['note', 'memory', 'notes'],
  notities: ['notes', 'note', 'memory'],
  geheugen: ['memory'],
  sleutel: ['key'],
  sleutels: ['key'],
  laat: ['show', 'display', 'list', 'read'],
  zien: ['show', 'read'],
  laatste: ['last', 'recent'],
  wijziging: ['change', 'changes', 'diff', 'edit'],
  wijzigingen: ['change', 'changes', 'diff', 'edit'],
  verwijder: ['delete', 'remove'],
  verwijderen: ['delete', 'remove'],
  taak: ['task', 'tasks'],
  taken: ['task', 'tasks'],
  lijst: ['list'],
  lijsten: ['list'],
  toevoegen: ['add', 'create', 'set'],
  toegevoegd: ['add', 'create', 'set'],
  voeg: ['add', 'create', 'set'],
  maak: ['create', 'add', 'set'],
  maken: ['create', 'add', 'set'],
  zoek: ['search', 'find'],
  zoeken: ['search', 'find'],
  stuur: ['send'],
  sturen: ['send'],
  openen: ['open', 'get'],
  lees: ['read', 'get'],
  lezen: ['read', 'get'],
  bekijk: ['show', 'read', 'view'],
  bekijken: ['show', 'read', 'view'],
  bijwerken: ['update', 'edit'],
  uitvoeren: ['run', 'execute'],
  uitvoering: ['run', 'execution'],
  bestand: ['file'],
  bestanden: ['files', 'file'],
  logboek: ['log', 'logs'],
  // Czech (normalised without accents)
  uloz: ['save', 'set', 'store', 'write'],
  ulozit: ['save', 'set', 'store', 'write'],
  ukladat: ['save', 'set', 'store', 'write'],
  poznamka: ['note', 'memory'],
  poznamku: ['note', 'memory'],
  poznamky: ['notes', 'note', 'memory'],
  pamet: ['memory'],
  pameti: ['memory'],
  klic: ['key'],
  klice: ['key'],
  klicem: ['key'],
  schuzka: ['meeting'],
  ukaz: ['show', 'display', 'list', 'read'],
  ukazat: ['show', 'display', 'list', 'read'],
  zobrazit: ['show', 'display', 'list', 'read'],
  posledni: ['last', 'recent'],
  zmena: ['change', 'changes', 'diff', 'edit'],
  zmeny: ['change', 'changes', 'diff', 'edit'],
  zmen: ['change', 'changes', 'diff', 'edit'],
  repozitar: ['repo', 'repository', 'git'],
  repozitari: ['repo', 'repository', 'git'],
  smaz: ['delete', 'remove'],
  smazat: ['delete', 'remove'],
  odstran: ['delete', 'remove'],
  odstranit: ['delete', 'remove'],
  ukol: ['task', 'tasks'],
  ukoly: ['task', 'tasks'],
  ukolu: ['task', 'tasks'],
  seznam: ['list'],
  seznamu: ['list'],
  pridal: ['add', 'create', 'set'],
  pridat: ['add', 'create', 'set'],
  pridej: ['add', 'create', 'set'],
  vytvor: ['create', 'add', 'set'],
  vytvorit: ['create', 'add', 'set'],
  uprav: ['update', 'edit'],
  upravit: ['update', 'edit'],
  aktualizuj: ['update', 'edit'],
  hledej: ['search', 'find'],
  hledat: ['search', 'find'],
  spust: ['run', 'execute'],
  spustit: ['run', 'execute'],
  posli: ['send'],
  poslat: ['send'],
  otevri: ['open', 'get'],
  otevrit: ['open', 'get'],
  cti: ['read', 'get'],
  cist: ['read', 'get'],
  zkontroluj: ['check', 'status', 'verify'],
  zkontrolovat: ['check', 'status', 'verify'],
  vypis: ['list', 'show'],
  vypsat: ['list', 'show'],
  soubor: ['file'],
  soubory: ['files', 'file'],
  kontejner: ['container', 'app'],
  protokol: ['log', 'logs'],
  proces: ['process'],
  selhani: ['fail', 'failed', 'failure'],
  selhaly: ['fail', 'failed', 'failure'],
  // R8b-hard: negation and detail cues are handled in parseQuery.
}

const STOPWORDS = new Set(
  'a an the to of in on for with and or is are be by from at as it this that my me i we you your do does did how many jak na do w z ze i o od po za dla sie jest sa oraz lub albo aby ze gdy kiedy nowy nowe nowa moich mojej swojego swojej prosze please can could would should will ile co ja ty on ona ono to ten ta te tych tego tej ci mnie mi nam wam ich jego jej'.split(
    ' ',
  ),
)

// Neutral meaning: words that negate the action or thing that follows them.
const NEGATORS = new Set(
  'nie not no never without kein keine keinen ohne pas aucun aucune sans nunca sin ne не ні без non nao niet'.split(' '),
)
// Single-item / definition cues: a generic read verb plus one of these asks
// for one specific record (get/read) rather than a list.
const DETAIL_CUES = new Set(
  'jeden jednego jedna jednej pojedynczy pojedynczego pojedyncza pojedynczej tylko szczegol szczegoly szczegolow definicja definicje definicji nazwie single one specific particular only detail details definition slug identyfikatorze einzelne einzelnen einzelner nur details definition namens seul seule seulement nomme solo sola solamente detalles definicion solo sola soltanto apenas somente apenas alleen enkel seulement pouze jen jeden jednoho jednom einen один одного одне лише тільки деталі детально'.split(' '),
)
const APPROVAL_TERMS = new Set(
  'approve approved approval approvals approving zaakceptowal zaakceptowany zaakceptuj zatwierdzic zatwierdz zatwierdzony'.split(' '),
)
const NAME_CUES = new Set('nazwie named called slug identyfikatorze id'.split(' '))
const FAIL_IDIOMS = new Set('udalo udac udala'.split(' '))
// Goal requests without a clear action verb default to the set/create intent
// ("I need a durable reminder" -> save a memory note).
const GOAL_CUES = new Set(
  'want wants wanted need needs needed wish wishing looking chce chcem potrzebuje potrzebujesz brauche mochte will veux besoin voglio bisogno quero preciso nodig potrebuji potrebuju хочу потрібно треба'.split(' '),
)

// German/French/Spanish etc. stopwords that carry no domain meaning.
const EXTRA_STOPWORDS = new Set(
  'eine einer einem einen der die das des dem den mir dich sich bitte fur unter auf von zu im am und oder ist sind war were alle une un des du la le les dans avec pour moi mon ma mes mes ce cette ces est sont et ou qui que quoi el los las una uno unos unas con del por para mi mis es son y o que como una uno del della delle dei degli nel nella nello con per che chi cosa come dove quando sono il lo la i gli le al alla alle ai agli da di su tra fra non nao uma um do da dos das no na nos nas com por para que quem qual quais como onde quando sao e o os as em ao aos een de het van in op te met voor naar uit om dat die wat hoe waar wanneer is zijn ik je jij mij mijn heb aan als en of niet geen do na v ve se si je jsou byl byla bylo co kde kdy jak ktery ktera ktere jsem jsi jsme jste pod pro s z ze ale nebo pouze jen'.split(' '),
)
for (const word of EXTRA_STOPWORDS) STOPWORDS.add(word)
for (const word of ['які', 'що', 'про', 'у', 'в', 'до', 'на', 'та', 'і', 'й', 'це', 'чи', 'як', 'де', 'коли', 'хто']) STOPWORDS.add(word)
for (const word of ['anyone', 'anybody', 'yet', 'before', 'what', 'why', 'whom', 'exist', 'exists', 'have', 'has', 'had']) STOPWORDS.add(word)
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
    .replace(/['’ʼ`]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// R8b-hard: typo tolerance. An unknown word of five or more letters may map to
// the nearest dictionary key (distance 1 up to six letters, 2 from seven),
// using optimal-string-alignment distance so a swapped pair counts once.
const FUZZY_DICTIONARY = [...FORM_TO_EXPANSIONS.keys()].filter((key) => key.length >= 4)
const FUZZY_CACHE = new Map<string, string | null>()

function osaDistance(a: string, b: string, limit: number): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  const rows = a.length + 1
  const cols = b.length + 1
  const d: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0))
  for (let i = 0; i < rows; i += 1) d[i]![0] = i
  for (let j = 0; j < cols; j += 1) d[0]![j] = j
  for (let i = 1; i < rows; i += 1) {
    let rowMin = limit + 1
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let value = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, d[i - 2]![j - 2]! + 1)
      }
      d[i]![j] = value
      if (value < rowMin) rowMin = value
    }
    if (rowMin > limit) return limit + 1
  }
  return d[rows - 1]![cols - 1]!
}

function fuzzyDictionaryKey(raw: string): string | null {
  if (raw.length < 5) return null
  if (FUZZY_CACHE.has(raw)) return FUZZY_CACHE.get(raw) ?? null
  const limit = 1
  let best: string | null = null
  let bestDistance = limit + 1
  for (const key of FUZZY_DICTIONARY) {
    if (Math.abs(key.length - raw.length) > limit) continue
    if (key === raw) continue
    const distance = osaDistance(raw, key, limit)
    if (distance < bestDistance || (distance === bestDistance && best !== null && key < best)) {
      best = key
      bestDistance = distance
    }
  }
  const result = bestDistance <= limit ? best : null
  FUZZY_CACHE.set(raw, result)
  return result
}

// Action intent groups in the six console languages. They are used only to
// rank actions: when a query clearly asks for a status or a list, a sibling
// such as *_checks or *_get is demoted instead of winning on shared words.
// i18n-data: action intent vocabulary used for query matching only.
const INTENT_TOKENS: Record<string, string[]> = {
  read: ['show', 'shows', 'showing', 'display', 'displays', 'print', 'prints', 'pokaz', 'pokazac', 'zobacz', 'zobaczyc', 'zobaczy', 'otworz', 'otworzyc', 'wyswietl', 'wyswietlic', 'zeigen', 'zeig', 'zeige', 'anzeigen', 'afficher', 'montrer', 'montre', 'montrez', 'mostrar', 'muestra', 'muestre', 'показати', 'покажи', 'вивести'],
  status: ['status', 'state', 'stan', 'stanu', 'zustand', 'statut', 'etat', 'estado', 'статус', 'стан'],
  check: ['check', 'checks', 'checking', 'checked', 'verify', 'verifies', 'verified', 'sprawdz', 'sprawdzic', 'prufen', 'verifier', 'controler', 'comprobar', 'verificar', 'перевірити', 'перевір', 'prove', 'proves', 'proof', 'valider', 'valida'],
  list: ['list', 'lists', 'listed', 'listing', 'enumerate', 'wylistuj', 'wypisz', 'wypisuj', 'wypisywac', 'lista', 'liste', 'auflisten', 'zeig', 'zeige', 'lister', 'listar', 'mostra', 'muestra', 'список', 'покажи'],
  get: ['get', 'gets', 'getting', 'read', 'reads', 'reading', 'retrieve', 'inspect', 'view', 'open', 'opens', 'opened', 'opening', 'odczytaj', 'czytaj', 'readme', 'zobacz', 'zobaczyc', 'zobaczy', 'otworz', 'otworzyc', 'lesen', 'abrufen', 'lire', 'obtenir', 'leer', 'obtener', 'прочитати', 'читати', 'отримати'],
  set: ['set', 'save', 'store', 'write', 'create', 'add', 'make', 'insert', 'ingest', 'ingests', 'sets', 'setting', 'zapisz', 'zapisywac', 'dodaj', 'dodac', 'utworz', 'utworzyc', 'stworz', 'stworzyc', 'ustaw', 'ustawic', 'zrob', 'zrobic', 'speichern', 'speichere', 'speicher', 'erstellen', 'schreiben', 'enregistrer', 'enregistre', 'enregistrez', 'sauvegarder', 'creer', 'cree', 'ajouter', 'ajoute', 'ecrire', 'ecris', 'guardar', 'guarda', 'guarde', 'crear', 'crea', 'anadir', 'anade', 'anadi', 'agregar', 'agrega', 'escribir', 'escribe', 'зберегти', 'збережи', 'додати', 'додай', 'створити', 'створи', 'записати', 'запиши', 'connect', 'connecte', 'connecter', 'verbinden', 'conectar', 'protect', 'secure', 'backup', 'zabezpieczyc', 'zabezpiecz'],
  update: ['edit', 'modify', 'update', 'updates', 'updated', 'updating', 'replace', 'patch', 'toggle', 'toggles', 'toggled', 'pause', 'pauses', 'paused', 'resume', 'resumes', 'resumed', 'enable', 'enables', 'enabled', 'disable', 'disables', 'disabled', 'suspend', 'suspends', 'suspended', 'zmien', 'zmieniaj', 'zmieniac', 'edytuj', 'edytowac', 'popraw', 'poprawic', 'aktualizuj', 'bearbeiten', 'bearbeite', 'andern', 'aktualisieren', 'modifier', 'modifie', 'editer', 'edite', 'actualizar', 'actualiza', 'editar', 'edita', 'pausar', 'pausieren', 'reprendre', 'activer', 'desactiver', 'reanudar', 'редагувати', 'редагуй', 'оновити', 'онови', 'змінити', 'зміни'],
  delete: ['delete', 'deletes', 'deleted', 'deleting', 'remove', 'removes', 'removed', 'removing', 'drop', 'destroy', 'clear', 'erase', 'reset', 'usun', 'usunac', 'skasuj', 'skasowac', 'czysc', 'czyscic', 'wyczysc', 'wyczyscic', 'loschen', 'losche', 'entfernen', 'entferne', 'bereinigen', 'supprimer', 'supprime', 'effacer', 'efface', 'enlever', 'eliminar', 'elimina', 'elimine', 'borrar', 'borra', 'borre', 'quitar', 'видалити', 'видали', 'очистити', 'очисти', 'прибрати', 'прибери'],
  search: ['search', 'searches', 'searched', 'searching', 'find', 'lookup', 'query', 'match', 'szukaj', 'znajdz', 'wyszukaj', 'przeszukaj', 'suchen', 'suche', 'finden', 'durchsuchen', 'chercher', 'trouver', 'rechercher', 'buscar', 'busca', 'encontrar', 'пошук', 'шукати', 'шукай', 'знайти', 'знайди'],
  run: ['run', 'runs', 'running', 'ran', 'execute', 'exec', 'start', 'trigger', 'launch', 'play', 'graj', 'zagraj', 'started', 'starting', 'uruchom', 'uruchamiac', 'uruchamiaj', 'wykonaj', 'wykonac', 'ausfuhren', 'ausfuhre', 'starten', 'starte', 'executer', 'execute', 'lancer', 'lance', 'demarrer', 'demarre', 'ejecutar', 'ejecuta', 'lanzar', 'lanza', 'iniciar', 'inicia', 'запустити', 'запусти', 'виконати', 'виконай'],
  deploy: ['deploy', 'release', 'publish', 'wdroz', 'wdrozenie', 'bereitstellen', 'veroffentlichen', 'ausrollen', 'deployer', 'deploie', 'publier', 'publie', 'desplegar', 'despliega', 'publicar', 'publica', 'розгорнути', 'опублікувати'],
  test: ['test', 'tests', 'testing', 'tested', 'testy', 'testow', 'testowanie', 'suite', 'testen', 'teste', 'tester', 'probar', 'prueba', 'pruebas', 'тест', 'тести'],
  send: ['send', 'sends', 'sent', 'sending', 'push', 'submit', 'wyslij', 'wyslac', 'wyslanie', 'wysylac', 'envoyer', 'envoie', 'enviar', 'envia', 'senden', 'sende', 'verschicken', 'надіслати', 'відправити'],
  schedule: ['schedule', 'scheduled', 'scheduling', 'recurring', 'repeated', 'repeat', 'automatically', 'daily', 'codziennie', 'dziennie', 'automatycznie', 'taglich', 'taeglich', 'automatisch', 'quotidien', 'quotidiennement', 'automatiquement', 'diariamente', 'automaticamente', 'щодня', 'автоматично'],
}
// i18n-data-end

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
  check: new Set(['check', 'status']),
  list: new Set(['list']),
  get: new Set(['get']),
  search: new Set(['search']),
  set: new Set(['set']),
  update: new Set(['update']),
  delete: new Set(['delete']),
  run: new Set(['run']),
  deploy: new Set(['run', 'deploy']),
  test: new Set(['run', 'test']),
  send: new Set(['send', 'set', 'run']),
  schedule: new Set(['schedule', 'set', 'run']),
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
    for (const suffix of ['owej', 'owym', 'owych', 'ami', 'ach', 'owi', 'ego', 'iej', 'ych', 'ich', 'ie', 'em', 'om', 'ow']) {
      if (raw.endsWith(suffix) && raw.length - suffix.length >= 3) {
        const base = raw.slice(0, -suffix.length)
        out.add(base)
        const stemmedCluster = FORM_TO_EXPANSIONS.get(base)
        if (stemmedCluster) for (const word of stemmedCluster) out.add(word)
        break
      }
    }
  }
  // Elided articles joined by apostrophe removal (`nell'ultima` -> `nellultima`,
  // `l'URL` -> `lurl`): also look up the stem after a common article prefix.
  if (!FORM_TO_EXPANSIONS.has(raw)) {
    for (const prefix of ['dell', 'nell', 'all', 'dall', 'sull', 'coll', 'l']) {
      if (raw.startsWith(prefix) && raw.length - prefix.length >= 3) {
        const base = raw.slice(prefix.length)
        const elided = FORM_TO_EXPANSIONS.get(base)
        if (elided) {
          for (const word of elided) out.add(word)
          break
        }
      }
    }
  }
  return [...out]
}

interface QueryTerm {
  raw: string
  expansions: string[]
  negated: boolean
  corrected?: string
  literal: boolean
  actionCanons: Set<string>
  actionOnly: boolean
}

function actionCanonOfToken(token: string): Set<string> {
  return ACTION_TOKEN_CANON.get(token) ?? ACTION_TOKEN_CANON.get(stem(token)) ?? new Set<string>()
}

function namePartsWithoutVersion(name: string): string[] {
  const parts = name.toLowerCase().split('_')
  while (parts.length > 1 && /^v\d+$/.test(parts[parts.length - 1] ?? '')) parts.pop()
  return parts
}

function toolFamilyAndAction(name: string): { family: string; action: Set<string> } {
  const parts = namePartsWithoutVersion(name)
  const last = parts[parts.length - 1] ?? ''
  const action = actionCanonOfToken(last)
  if (action.size > 0 && parts.length > 1) {
    return { family: parts.slice(0, -1).join('_'), action }
  }
  return { family: parts.join('_'), action: new Set<string>() }
}

function toolActionCanon(name: string): Set<string> {
  return toolFamilyAndAction(name).action
}

const STATUS_NOUNS = new Set([
  'status',
  'state',
  'stan',
  'stanu',
  'zustand',
  'statut',
  'etat',
  'estado',
  'статус',
  'стан',
])

function detectQueryIntents(terms: QueryTerm[]): {
  intents: Set<string>
  primary: string | null
  negated: Set<string>
} {
  const ordered: string[] = []
  const negated = new Set<string>()
  let hasStatusNoun = false
  let hasDetailCue = false
  let hasGoalCue = false
  for (const term of terms) {
    if (term.negated) {
      for (const value of term.actionCanons) negated.add(value)
      continue
    }
    if (term.literal) continue
    if (GOAL_CUES.has(term.raw) || GOAL_CUES.has(stem(term.raw))) hasGoalCue = true
    for (const value of term.actionCanons) {
      if (!ordered.includes(value)) ordered.push(value)
      if (value === 'status' && STATUS_NOUNS.has(term.raw)) hasStatusNoun = true
    }
    if (APPROVAL_TERMS.has(term.raw) || APPROVAL_TERMS.has(stem(term.raw))) {
      hasStatusNoun = true
      if (!ordered.includes('status')) ordered.push('status')
    }
    if (DETAIL_CUES.has(term.raw)) hasDetailCue = true
  }
  // A strong action (set/update/delete/run/deploy/send/list/search/test) beats a
  // status noun ("zabezpiecz stan"); a status noun beats only a generic
  // read/check ("sprawdź stan"). Schedule is preferred only over a bare run:
  // "run automatically every day" schedules, but "pause scheduled job" toggles.
  const strong = ordered.find((value) => !['read', 'check', 'status'].includes(value))
  let primary: string | null
  if (strong) primary = strong === 'run' && ordered.includes('schedule') ? 'schedule' : strong
  else if (hasStatusNoun) primary = 'status'
  else primary = ordered.find((value) => value !== 'read') ?? ordered[0] ?? null
  if (!primary && hasGoalCue) primary = 'set'
  if (hasDetailCue && primary === 'read') primary = 'get'
  return { intents: new Set(ordered), primary, negated }
}

function parseQuery(query: string): {
  terms: QueryTerm[]
  normalized: string
  expanded: string[]
  intents: Set<string>
  primaryIntent: string | null
  negatedActions: Set<string>
} {
  const normalized = normalizeText(query)
  const terms: QueryTerm[] = []
  const expanded = new Set<string>()
  const tokens = normalized ? normalized.split(' ') : []
  let negatedLeft = 0
  let literalLeft = 0
  for (let index = 0; index < tokens.length; index += 1) {
    const raw = tokens[index]!
    if (raw === 'no') {
      // "no" is a negator in Spanish/English, but a common preposition in
      // Portuguese ("no repositorio" = "in the repository"). Negate only
      // when a verb-like action or Spanish auxiliary follows.
      const next = tokens[index + 1] ?? ''
      const nextExpansions = next ? expandToken(next) : []
      const nextIsAction =
        actionCanonOfToken(next).size > 0 ||
        nextExpansions.some((word) => actionCanonOfToken(word).size > 0) ||
        ['quiero', 'quieres', 'quiere', 'puedo', 'puedes', 'puede', 'debo', 'debes', 'debe', 'hay', 'existe', 'existen', 'hace', 'hacen', 'toca'].includes(next)
      if (!nextIsAction) continue
    }
    if (NEGATORS.has(raw)) {
      const next = tokens[index + 1] ?? ''
      // "nie udało się" is a failure idiom, not a negated failure.
      if ((raw === 'nie' || raw === 'not') && FAIL_IDIOMS.has(next)) continue
      negatedLeft = 2
      continue
    }
    if (STOPWORDS.has(raw) || raw.length < 2) continue
    const negated = negatedLeft > 0
    if (negated) negatedLeft -= 1
    const literal = literalLeft > 0
    if (literal) literalLeft -= 1
    if (NAME_CUES.has(raw)) literalLeft = 2
    const expansions = expandToken(raw)
    const corrected = !FORM_TO_EXPANSIONS.has(raw) ? fuzzyDictionaryKey(raw) : null
    if (corrected) {
      for (const word of FORM_TO_EXPANSIONS.get(corrected) ?? []) {
        if (!expansions.includes(word)) expansions.push(word)
      }
    }
    const actionCanons = new Set<string>()
    for (const candidate of [raw, stem(raw), ...(corrected ? [corrected] : [])]) {
      for (const value of actionCanonOfToken(candidate)) actionCanons.add(value)
    }
    // A command word can be non-English (`salva`, `ukaz`, `verwijder`) and
    // reveal its action only through the synonym expansion. Accept that when
    // every expansion is an action word; mixed content words such as
    // `automatic` (schedule + automatic) stay content, not an action command.
    if (actionCanons.size === 0 && expansions.length > 0) {
      const expandedCanons = new Set<string>()
      let sawClusterWord = false
      for (const expanded of expansions) {
        if (expanded === raw || expanded === stem(raw)) continue
        sawClusterWord = true
        const canons = actionCanonOfToken(expanded)
        if (canons.size === 0) {
          expandedCanons.clear()
          break
        }
        for (const value of canons) expandedCanons.add(value)
      }
      if (sawClusterWord) for (const value of expandedCanons) actionCanons.add(value)
    }
    const actionOnly = !literal && actionCanons.size > 0
    terms.push({
      raw,
      expansions,
      negated,
      ...(corrected ? { corrected } : {}),
      literal,
      actionCanons,
      actionOnly,
    })
    if (!negated) {
      for (const value of expansions) expanded.add(value)
    }
  }
  const detected = detectQueryIntents(terms)
  return {
    terms,
    normalized,
    expanded: [...expanded].sort(),
    intents: detected.intents,
    primaryIntent: detected.primary,
    negatedActions: detected.negated,
  }
}

const PARSE_CACHE = new Map<string, ReturnType<typeof parseQuery>>()

function parseQueryCached(input: string): ReturnType<typeof parseQuery> {
  const cached = PARSE_CACHE.get(input)
  if (cached) return cached
  const parsed = parseQuery(input)
  if (PARSE_CACHE.size >= 4096) PARSE_CACHE.clear()
  PARSE_CACHE.set(input, parsed)
  return parsed
}

interface IndexedTool {
  entry: SearchableTool
  nameTokens: Set<string>
  titleTokens: Set<string>
  descTokens: Set<string>
  groupTokens: Set<string>
  paramTokens: Set<string>
  allTokens: Set<string>
  finalNameToken: string
  finalNameStem: string
  versioned: boolean
  family: string
  action: Set<string>
  namePhrase: string
  compactName: string
}

function tokensOf(text: string): Set<string> {
  return new Set(rawTokens(text).flatMap((token) => [token, stem(token)]))
}

function indexTool(entry: SearchableTool): IndexedTool {
  const nameTokens = new Set(entry.name.toLowerCase().split('_').flatMap((token) => [token, stem(token)]))
  const titleTokens = tokensOf(entry.title)
  // Drop generated guidance after the purpose sentence ("When to use: ...",
  // "Returns: ...", "Side effects: ..."). That boilerplate repeats other tool
  // names and generic words (write, state, data) and adds ranking noise.
  const purposeDescription = (entry.description || '')
    .split(/\b(?:When to use:|Returns:|Side effects:)/i)[0]!
    .trim()
  const descTokens = tokensOf(purposeDescription)
  const groupTokens = new Set(entry.group.toLowerCase().split('_').flatMap((token) => [token, stem(token)]))
  const props =
    entry.inputSchema && typeof entry.inputSchema === 'object' && entry.inputSchema.properties && typeof entry.inputSchema.properties === 'object' && !Array.isArray(entry.inputSchema.properties)
      ? Object.keys(entry.inputSchema.properties as Record<string, unknown>)
      : []
  const paramTokens = new Set([...props.map((prop) => prop.toLowerCase()), ...props.flatMap((prop) => prop.toLowerCase().split('_'))])
  const partsWithoutVersion = namePartsWithoutVersion(entry.name)
  const finalNameToken = partsWithoutVersion[partsWithoutVersion.length - 1] ?? ''
  const { family, action } = toolFamilyAndAction(entry.name)
  return {
    entry,
    nameTokens,
    titleTokens,
    descTokens,
    groupTokens,
    paramTokens,
    allTokens: new Set([...nameTokens, ...titleTokens, ...descTokens, ...groupTokens, ...paramTokens]),
    finalNameToken,
    finalNameStem: stem(finalNameToken),
    versioned: /_v\d+$/i.test(entry.name),
    family,
    action,
    namePhrase: entry.name.toLowerCase().replace(/_/g, ' '),
    compactName: entry.name.toLowerCase().replace(/_/g, ''),
  }
}

// The catalog and its tool entries are stable between searches; index each
// entry once per process instead of re-tokenizing 369+ tools on every query.
const INDEX_CACHE = new WeakMap<SearchableTool, IndexedTool>()

function getIndexedTool(entry: SearchableTool): IndexedTool {
  let indexed = INDEX_CACHE.get(entry)
  if (!indexed) {
    indexed = indexTool(entry)
    INDEX_CACHE.set(entry, indexed)
  }
  return indexed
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

interface PreparedExpansion {
  expanded: string
  stemmed: string
  isAction: boolean
  declarable: boolean
  baseWeight: number
}

interface PreparedTerm {
  negated: boolean
  expansions: PreparedExpansion[]
}

interface PreparedQuery {
  terms: PreparedTerm[]
  normalized: string
  primaryIntent: string | null
}

function prepareTerms(terms: QueryTerm[], idf: Map<string, number>): PreparedTerm[] {
  return terms.map((term) => ({
    negated: term.negated,
    expansions: term.expansions.map((expanded) => {
      const stemmed = stem(expanded)
      const isAction = actionCanonOfToken(expanded).size > 0
      return {
        expanded,
        stemmed,
        isAction,
        declarable: isAction && term.actionCanons.size > 0,
        // Action words are generic; their IDF must not decide between two
        // verbs (`add` vs `remove`), the action intent does that.
        baseWeight: isAction ? 0.25 : (idf.get(stemmed) ?? 1),
      }
    }),
  }))
}

interface CatalogState {
  candidates: IndexedTool[]
  idf: Map<string, number>
  familyActions: Map<string, Set<string>>
}

const CATALOG_CACHE = new WeakMap<SearchableTool[], Map<string, CatalogState>>()

function getCatalogState(entries: SearchableTool[], groupFilter: string | null): CatalogState {
  const key = groupFilter ?? '\u0000all'
  let byGroup = CATALOG_CACHE.get(entries)
  if (!byGroup) {
    byGroup = new Map<string, CatalogState>()
    CATALOG_CACHE.set(entries, byGroup)
  }
  const cached = byGroup.get(key)
  if (cached) return cached
  const candidates = entries
    .filter((entry) => !groupFilter || entry.group.toLowerCase() === groupFilter)
    .map(getIndexedTool)
  const idf = buildIdf(candidates)
  const familyActions = new Map<string, Set<string>>()
  for (const candidate of candidates) {
    if (candidate.action.size === 0) continue
    const set = familyActions.get(candidate.family) ?? new Set<string>()
    for (const value of candidate.action) set.add(value)
    familyActions.set(candidate.family, set)
  }
  const state = { candidates, idf, familyActions }
  byGroup.set(key, state)
  return state
}

function scoreTool(
  tool: IndexedTool,
  query: PreparedQuery,
  context: { familyMatchesIntent?: boolean; negatedOnly?: Set<string> } = {},
): { score: number; matched: number; contentMatched: number } {
  let score = 0
  let matched = 0
  let contentMatched = 0
  const finalNameToken = tool.finalNameToken
  const finalNameStem = tool.finalNameStem
  for (const term of query.terms) {
    // A negated term is not a request for that thing ("nie listę", "nie
    // uruchamiaj", "a nie końcowe rozliczenie"), so it adds no score.
    if (term.negated) continue
    let best = 0
    let groupMatch = false
    let contentMatchedHere = false
    for (const expansion of term.expansions) {
      const { expanded, stemmed, isAction, declarable, baseWeight } = expansion
      const isDeclaredAction =
        declarable &&
        (expanded === finalNameToken ||
          stemmed === finalNameToken ||
          expanded === finalNameStem ||
          stemmed === finalNameStem)
      const weight = isDeclaredAction ? 0.75 : baseWeight
      // R8b field weights: name > title > description > group > parameters.
      // The group only refines a hit; it must not outrank the tool's own name.
      // One term contributes its best field match (not a sum of repeated
      // words), so a generic word repeated in name, title and description does
      // not beat a specific domain word in the title.
      // An action word scores in the tool name only when it is the declared
      // final action verb (`deploy_status`, `memory_set`). A rotated action
      // verb in a near-duplicate (`*_list_v2`, `*_run_v3`) is not final, so it
      // cannot win on a generic "show/list/run" word alone.
      const groupHit = tool.groupTokens.has(expanded) || tool.groupTokens.has(stemmed) ? 1 : 0
      if (groupHit > 0) groupMatch = true
      const nameScore =
        !isAction || isDeclaredAction
          ? (tool.nameTokens.has(expanded) || tool.nameTokens.has(stemmed) ? 16 : 0)
          : 0
      const titleScore = tool.titleTokens.has(expanded) || tool.titleTokens.has(stemmed) ? 7 : 0
      const descScore = tool.descTokens.has(expanded) || tool.descTokens.has(stemmed) ? 5 : 0
      const paramScore = tool.paramTokens.has(expanded) || tool.paramTokens.has(stemmed) ? 1 : 0
      const raw = Math.max(nameScore, titleScore, descScore, groupHit * 3.5, paramScore)
      if (raw > 0 && !isAction) contentMatchedHere = true
      const scaled = raw * weight
      if (scaled > best) best = scaled
    }
    if (best > 0) {
      matched += 1
      if (contentMatchedHere) contentMatched += 1
      score += best
    }
    // Group/profile awareness is additive: a query word that names the tool's
    // group (e.g. "tasks") lifts the tool even when its name does not repeat it.
    if (groupMatch && best > 0) score += 6
  }
  score += matched * 3

  // Action intent: prefer the tool whose verb answers the question and demote
  // near-duplicate siblings (e.g. pr_checks vs pr_status for "sprawdź status").
  const primary = query.primaryIntent ?? null
  const compatible = primary ? (INTENT_COMPAT[primary] ?? new Set([primary])) : null
  const action = tool.action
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
    const negatedOnly = context.negatedOnly
    if (!agrees && negatedOnly && negatedOnly.size > 0) {
      let isNegated = false
      for (const value of action) if (negatedOnly.has(value)) isNegated = true
      if (isNegated) score *= 0.55
    }
  }

  // Versioned near-duplicate copies (`*_v2`) are a stress copy of a canonical
  // tool: keep them searchable, but do not let a copy outrank its base tool.
  if (tool.versioned) score *= 0.5

  // Literal tool name in the query is the strongest signal.
  const namePhrase = tool.namePhrase
  if (query.normalized === namePhrase) score += 140
  else if (` ${query.normalized} `.includes(` ${namePhrase} `)) score += 100
  else {
    const compact = query.normalized.replace(/\s+/g, '')
    if (compact && (compact === tool.compactName || query.normalized === tool.entry.name)) score += 60
  }
  return { score, matched, contentMatched }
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
  const query = parseQueryCached(options.query)
  const detail: ToolSearchDetail = options.detail ?? 'compact'
  const limit = Math.min(Math.max(options.limit ?? 8, 1), 100)
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const groupFilter = options.group ? options.group.trim().toLowerCase().replace(/^bridge$/, 'mcp_bridge') : null
  const { candidates, idf, familyActions } = getCatalogState(entries, groupFilter)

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

  const preparedQuery: PreparedQuery = {
    normalized: query.normalized,
    primaryIntent: query.primaryIntent,
    terms: prepareTerms(query.terms, idf),
  }
  const compatible = query.primaryIntent ? (INTENT_COMPAT[query.primaryIntent] ?? new Set([query.primaryIntent])) : null
  const negatedOnly = new Set([...query.negatedActions].filter((value) => !query.intents.has(value)))
  const scored = candidates
    .map((tool) => {
      const siblings = familyActions.get(tool.family)
      const familyMatchesIntent = Boolean(compatible && siblings && [...siblings].some((value) => compatible.has(value)))
      return { tool, ...scoreTool(tool, preparedQuery, { familyMatchesIntent, negatedOnly }) }
    })
    .filter((item) => item.score > 0)
  // A generic action alone ("zagraj", "ustaw", "wyślij") is not a match: if
  // none of the tools matched a non-action domain word, return the no-match
  // fallback instead of a confident wrong tool.
  if (!scored.some((item) => item.contentMatched > 0)) scored.length = 0
  scored.sort((a, b) => b.score - a.score || a.tool.entry.name.length - b.tool.entry.name.length || a.tool.entry.name.localeCompare(b.tool.entry.name))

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

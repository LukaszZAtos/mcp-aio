/**
 * Natural-language search over the MCP tool catalog (Roadmap R1, Gateway 2.0).
 *
 * The catalog is small enough to score in process: every call tokenises the
 * query, folds Polish diacritics, expands synonyms, scores tool name, title,
 * group, description and parameters with IDF weights, and returns ranked hits.
 * The synonym table is language data, not agent-facing text.
 */

import type { UsageRankingProvider } from '../store/usage-learning.js'
import { lookupCapabilities, nearestCapability } from '../lib/capabilities.js'
import { oneSentence, whenToUseFor } from '../lib/tool-discovery.js'

export function upstreamSearchEntry(tool: import('../lib/tool-discovery.js').DescribedTool): SearchableTool {
  return {
    name: tool.name, title: tool.description, description: tool.description,
    group: 'upstream', source: 'upstream', inputSchema: tool.inputSchema, whenToUse: tool.whenToUse,
  }
}

export interface SearchableTool {
  name: string
  title: string
  description: string
  group: string
  source: 'builtin' | 'bridge' | 'upstream'
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  bridgeServer?: {
    id: string
    name: string
    remoteToolName: string
    nativeMounted: boolean
  }
  /** Optional real condition; omitted from a hit when it only repeats the description. */
  whenToUse?: string
}

/** R65: read-only scoring trace for the console probe. It never changes a score. */
export type ToolSearchReasonField = 'name' | 'title' | 'description' | 'group' | 'params'

export interface ToolSearchTermReason {
  term: string
  field: ToolSearchReasonField
  points: number
  action: boolean
}

export interface ToolSearchScoreEvent {
  kind: string
  op: 'add' | 'multiply'
  value: number
}

export interface ToolSearchExplanation {
  score: number
  actionIntent: string | null
  actionMatched: boolean
  terms: ToolSearchTermReason[]
  events: ToolSearchScoreEvent[]
}

interface ScoreTrace {
  actionIntent: string | null
  actionMatched: boolean
  terms: ToolSearchTermReason[]
  events: ToolSearchScoreEvent[]
}

/** R13 compact hit: identifier, one-sentence description, one-sentence when to use. */
export interface ToolSearchHit {
  name: string
  description: string
  whenToUse?: string
  /** R65: only present when the caller asks for `explain: true`. */
  explanation?: ToolSearchExplanation
}

export interface ToolSearchNearestCategory {
  id: string
  category: string
  tools: string[]
}

export interface SearchCutoffTrace {
  threshold: number
  candidates: Array<{ name: string; score: number; kept: boolean }>
}

export interface ToolSearchResult {
  query: string
  count: number
  matches: ToolSearchHit[]
  missing: string | null
  nearestCategory: ToolSearchNearestCategory | null
  /** R345: weak matches dropped from the requested limit by the relative cutoff. */
  dropped?: number
}

export type { UsageRankingProvider }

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
  ['diff', 'changes', 'zmian', 'zmiany', 'zmiana', 'roznica', 'roznice', 'roznicy', 'roznic', 'roznicach'],
  ['history', 'historia', 'historie', 'historii', 'log', 'logi', 'recent', 'last', 'ostatni', 'ostatnie', 'ostatniego', 'ostatnich', 'ostatnim', 'latest'],
  ['handover', 'handovers', 'przekazanie', 'przekazania', 'przekazaniu', 'przekazac'],
  ['version', 'versions', 'wersja', 'wersje', 'wersji', 'wersjonowanie'],
  ['log', 'logs', 'logi', 'logow', 'logu', 'логи', 'логів', 'логі', 'лог'],
  ['status', 'state', 'stan', 'check', 'sprawdz', 'sprawdzic'],
  ['test', 'tests', 'testy', 'testow', 'testu', 'testowanie', 'suite'],
  ['run', 'runs', 'running', 'execute', 'exec', 'start', 'trigger', 'uruchom', 'uruchomic', 'wykonaj', 'wykonac', 'play', 'zagraj', 'graj', 'wdroz', 'wdrozyc'],
  ['fail', 'failed', 'failures', 'failure', 'nieudane', 'nieudany', 'nieudanych', 'blad', 'bledy', 'errors'],
  ['sandbox', 'sandboxie', 'sandboxa', 'sandboxem', 'piaskownica', 'piaskownicy'],
  ['deploy', 'deployment', 'deploymentu', 'deployments', 'wdrozenie', 'wdrozenia', 'wdrozeniu', 'release', 'publish', 'produkcja', 'produkcje', 'production', 'prod'],
  ['app', 'applications', 'application', 'aplikacja', 'aplikacje', 'aplikacji', 'aplicacion', 'aplicaciones', 'anwendung', 'anwendungen', 'застосунок', 'застосунки', 'застосунку'],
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
  ['web', 'www', 'strona', 'strony', 'internet', 'internetowa', 'page', 'url'],
  ['fetch', 'fetching', 'download', 'downloads', 'pobierz', 'pobrac', 'retrieve', 'retrieval'],
  ['http', 'api', 'endpoint'],
  ['browser', 'przeglarka', 'przegladarka', 'browsers', 'headless'],
  ['screenshot', 'screenshots', 'zrzut', 'zrzutu', 'zrzutem', 'ekran', 'ekranu', 'screen'],
  ['click', 'klik', 'kliknij', 'type', 'wpisz', 'navigate', 'nawiguj'],
  ['secret', 'secrets', 'sekret', 'sekrety', 'sekretu', 'sejf', 'vault', 'credential', 'haslo', 'password', 'encrypted', 'encrypt'],
  ['agent', 'agents', 'agenta', 'agentow', 'agentem', 'team', 'zespol'],
  ['swarm', 'swarms', 'roju', 'rój'],
  ['artifact', 'artifacts', 'artefakt', 'artefakty', 'artefaktu', 'artefakte', 'artefakten', 'artefact', 'artefacts', 'artefacto', 'artefactos', 'артефакт', 'артефакти', 'артефактів', 'артефакту', 'артефактах'],
  ['snapshot', 'snapshots', 'migawka', 'backup', 'kopia', 'kopie', 'kopii', 'checkpoint', 'checkpointu'],
  ['cache', 'cached', 'caching', 'podreczna', 'podreczny', 'podrecznej', 'podreczne', 'podrecznych'],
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
  // General Polish/international vocabulary for planning, notes, schemas, shells,
  // functions, cache and restoration. These are words, not tool names.
  rano: ['morning'],
  dnia: ['day', 'daily', 'schedule', 'scheduled'],
  dzien: ['day', 'daily'],
  dzienny: ['day', 'daily'],
  kazdego: ['every', 'daily', 'schedule', 'scheduled'],
  ponownie: ['again', 'repeat', 'rerun'],
  again: ['again', 'repeat', 'rerun'],
  rerun: ['rerun', 'again', 'repeat'],
  zaplanuj: ['schedule', 'scheduled', 'cron'],
  zaplanowac: ['schedule', 'scheduled', 'cron'],
  zaplanuje: ['schedule', 'scheduled', 'cron'],
  planuj: ['schedule', 'scheduled', 'plan'],
  codzienny: ['daily', 'schedule', 'scheduled', 'cron'],
  codzienna: ['daily', 'schedule', 'scheduled', 'cron'],
  codzienne: ['daily', 'schedule', 'scheduled', 'cron'],
  codziennego: ['daily', 'schedule', 'scheduled', 'cron'],
  codziennym: ['daily', 'schedule', 'scheduled', 'cron'],
  notatnik: ['notebook', 'note', 'notes'],
  notatniku: ['notebook', 'note', 'notes'],
  notatnika: ['notebook', 'note', 'notes'],
  notatniki: ['notebook', 'note', 'notes'],
  planowanie: ['plan', 'planning'],
  planowania: ['plan', 'planning'],
  planowaniu: ['plan', 'planning'],
  planem: ['plan', 'planning'],
  planu: ['plan', 'planning'],
  plany: ['plan', 'planning'],
  struktur: ['schema', 'structure'],
  struktura: ['schema', 'structure'],
  strukture: ['schema', 'structure'],
  struktury: ['schema', 'structure'],
  strukturze: ['schema', 'structure'],
  polecenie: ['command', 'shell'],
  polecenia: ['command', 'shell'],
  poleceniu: ['command', 'shell'],
  powloka: ['shell'],
  powloki: ['shell'],
  powloce: ['shell'],
  powloke: ['shell'],
  funkcja: ['function', 'symbol', 'definition'],
  funkcje: ['function', 'symbol', 'definition'],
  funkcji: ['function', 'symbol', 'definition'],
  metoda: ['function', 'symbol', 'definition'],
  metody: ['function', 'symbol', 'definition'],
  function: ['function', 'symbol', 'definition', 'usage'],
  functions: ['function', 'symbol', 'definition', 'usage'],
  przywroc: ['restore', 'restored', 'rollback'],
  przywrocic: ['restore', 'restored', 'rollback'],
  przywracac: ['restore', 'restored', 'rollback'],
  turn: ['update', 'toggle', 'change'],
  turns: ['update', 'toggle', 'change'],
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
  ouvre: ['open'],
  ouvrez: ['open'],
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
  capture: ['capture', 'screenshot', 'screen'],
  appel: ['call', 'trace'],
  appels: ['calls', 'traces', 'call', 'usage'],
  resume: ['summary', 'report'],
  rapport: ['report', 'summary'],
  analyser: ['analyze', 'analyse'],
  analyse: ['analyze', 'analysis'],
  utilisation: ['usage'],
  jetons: ['tokens'],
  aujourdhui: ['today'],
  quotidien: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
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
  captura: ['captura', 'screenshot', 'screen'],
  traza: ['trace'],
  llamada: ['call'],
  llamadas: ['calls', 'call', 'usage'],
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
  щоденний: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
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
  morning: ['morning', 'morn', 'daytime', 'daily', 'schedule', 'scheduled', 'cron'],
  plan: ['plan', 'planning'],
  link: ['link', 'web', 'url', 'http', 'fetch', 'download'],
  текст: ['text', 'document', 'page', 'content'],
  витягни: ['fetch', 'extract', 'get', 'read', 'pull', 'download'],
  витягти: ['fetch', 'extract', 'get', 'read', 'pull', 'download'],
  видобути: ['fetch', 'extract', 'get', 'read'],
  solde: ['solde', 'balance', 'budget', 'status', 'current'],
  actuel: ['actuel', 'current', 'status', 'state', 'budget'],
  actuelle: ['actuelle', 'current', 'status', 'state', 'budget'],
  actuels: ['actuels', 'current', 'status', 'state', 'budget'],
  actuelles: ['actuelles', 'current', 'status', 'state', 'budget'],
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
  awaria: ['failure', 'incident', 'backup', 'recover', 'snapshot'],
  awarii: ['failure', 'incident', 'backup', 'recover', 'snapshot'],
  awarie: ['failure', 'incident', 'backup', 'recover', 'snapshot'],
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
  changement: ['change', 'changes', 'diff', 'edit'],
  changements: ['change', 'changes', 'diff', 'edit'],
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
  коміт: ['commit', 'commits', 'commitow', 'log', 'history'],
  коміти: ['commit', 'commits', 'commitow', 'log', 'history'],
  комітів: ['commit', 'commits', 'commitow', 'log', 'history'],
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
  процес: ['process'],
  процесу: ['process'],
  процеси: ['process'],
  процесів: ['process'],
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
  // General natural-language vocabulary for first-time users in all console
  // languages: inflections, compounds, colloquial verbs and time phrases.
  // These are concepts, not tool names.
  change: ['change', 'changes', 'changed', 'diff', 'update', 'edit'],
  changed: ['change', 'changes', 'changed', 'diff', 'different'],
  changing: ['change', 'changes', 'diff', 'update'],
  uncommitted: ['uncommitted', 'changes', 'diff', 'commit', 'staged', 'unstaged', 'untracked', 'repository', 'workspace'],
  uncommited: ['uncommitted', 'changes', 'diff', 'commit', 'staged', 'unstaged', 'untracked', 'repository', 'workspace'],
  committed: ['committed', 'commit', 'saved'],
  commitow: ['commit', 'commits', 'commitow', 'log', 'history'],
  wrote: ['write', 'note', 'memory', 'record'],
  broken: ['fail', 'failed', 'failure', 'error', 'broke'],
  broke: ['fail', 'failed', 'failure', 'error', 'broken'],
  readable: ['read', 'text', 'extract'],
  grab: ['get', 'read', 'retrieve'],
  every: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  each: ['each', 'every', 'daily', 'schedule', 'scheduled', 'cron'],
  today: ['today', 'daily'],
  // German inflections, compounds and colloquial forms.
  leg: ['add', 'create', 'set', 'make', 'new'],
  lege: ['add', 'create', 'set', 'make', 'new'],
  legen: ['add', 'create', 'set', 'make', 'new'],
  neu: ['new', 'create', 'add', 'set'],
  neue: ['new', 'create', 'add', 'set'],
  neuen: ['new', 'create', 'add', 'set'],
  neuer: ['new', 'create', 'add', 'set'],
  neues: ['new', 'create', 'add', 'set'],
  zuletzt: ['last', 'recent', 'latest'],
  geandert: ['change', 'changes', 'changed', 'diff', 'different'],
  geanderte: ['change', 'changes', 'changed', 'diff'],
  geanderten: ['change', 'changes', 'changed', 'diff'],
  testlauf: ['test', 'tests', 'run', 'test run'],
  testlaufs: ['test', 'tests', 'run'],
  testlaeufe: ['test', 'tests', 'run'],
  testlaufe: ['test', 'tests', 'run'],
  rot: ['fail', 'failed', 'failure', 'error'],
  roter: ['fail', 'failed', 'failure', 'error'],
  rotes: ['fail', 'failed', 'failure', 'error'],
  mach: ['make', 'create', 'do', 'set'],
  machen: ['make', 'create', 'do', 'set'],
  mache: ['make', 'create', 'do', 'set'],
  macht: ['make', 'create', 'do', 'set'],
  bildschirmfoto: ['screenshot', 'screen'],
  bildschirmfotos: ['screenshot', 'screen'],
  bildschirmaufnahme: ['screenshot', 'screen'],
  morgen: ['tomorrow', 'morning'],
  jeden: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  jede: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  jeder: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  jedes: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  tag: ['day', 'daily', 'schedule', 'scheduled', 'cron'],
  tage: ['day', 'daily', 'schedule', 'scheduled', 'cron'],
  // French colloquial and service vocabulary.
  planifie: ['schedule', 'scheduled', 'cron', 'plan'],
  planifier: ['schedule', 'scheduled', 'cron', 'plan'],
  planifiez: ['schedule', 'scheduled', 'cron', 'plan'],
  planifions: ['schedule', 'scheduled', 'cron', 'plan'],
  chaque: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  jour: ['day', 'daily', 'schedule', 'scheduled'],
  jours: ['day', 'daily', 'schedule', 'scheduled'],
  matin: ['morning', 'daily', 'schedule', 'scheduled', 'cron'],
  matins: ['morning', 'daily', 'schedule', 'scheduled', 'cron'],
  soir: ['evening', 'daily', 'schedule', 'scheduled', 'cron'],
  soirs: ['evening', 'daily', 'schedule', 'scheduled', 'cron'],
  auto: ['automatic', 'automatically', 'schedule', 'scheduled', 'cron'],
  ecran: ['screenshot', 'screen', 'capture'],
  fais: ['make', 'create', 'take'],
  faire: ['make', 'create', 'take'],
  retien: ['remember', 'memory', 'note', 'save', 'set'],
  retiens: ['remember', 'memory', 'note', 'save', 'set'],
  retenir: ['remember', 'memory', 'note', 'save', 'set'],
  retenez: ['remember', 'memory', 'note', 'save', 'set'],
  echoue: ['fail', 'failed', 'failure', 'error'],
  echouer: ['fail', 'failed', 'failure', 'error'],
  echouent: ['fail', 'failed', 'failure', 'error'],
  echoues: ['fail', 'failed', 'failure', 'error'],
  echec: ['fail', 'failed', 'failure', 'error'],
  echecs: ['fail', 'failed', 'failure', 'error'],
  tombe: ['fail', 'failed', 'failure', 'error'],
  tombes: ['fail', 'failed', 'failure', 'error'],
  tomber: ['fail', 'failed', 'failure', 'error'],
  tombent: ['fail', 'failed', 'failure', 'error'],
  // Spanish colloquial and service vocabulary.
  apunta: ['remember', 'memory', 'note', 'save', 'set'],
  apuntar: ['remember', 'memory', 'note', 'save', 'set'],
  anota: ['remember', 'memory', 'note', 'save', 'set'],
  anotar: ['remember', 'memory', 'note', 'save', 'set'],
  muestrame: ['show', 'display', 'list', 'read'],
  mostrame: ['show', 'display', 'list', 'read'],
  ensename: ['show', 'display', 'list', 'read'],
  programa: ['schedule', 'scheduled', 'cron', 'program'],
  programar: ['schedule', 'scheduled', 'cron', 'program'],
  programe: ['schedule', 'scheduled', 'cron', 'program'],
  recordatorio: ['reminder', 'note', 'memory'],
  recordatorios: ['reminder', 'note', 'memory'],
  cada: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  manana: ['morning', 'tomorrow', 'daily', 'schedule', 'scheduled', 'cron'],
  mananas: ['morning', 'daily', 'schedule', 'scheduled', 'cron'],
  haz: ['make', 'create', 'set'],
  hacer: ['make', 'create', 'set'],
  pantalla: ['screen', 'screenshot', 'display'],
  cambio: ['change', 'changes', 'changed', 'diff'],
  cambios: ['change', 'changes', 'changed', 'diff'],
  cambiar: ['change', 'changes', 'changed', 'diff'],
  fallaron: ['fail', 'failed', 'failure', 'error'],
  fallo: ['fail', 'failed', 'failure', 'error'],
  falla: ['fail', 'failed', 'failure', 'error'],
  fallos: ['fail', 'failed', 'failure', 'error'],
  cayeron: ['fail', 'failed', 'failure', 'error'],
  caido: ['fail', 'failed', 'failure', 'error'],
  caida: ['fail', 'failed', 'failure', 'error'],
  caidos: ['fail', 'failed', 'failure', 'error'],
  caidas: ['fail', 'failed', 'failure', 'error'],
  // Ukrainian inflections and colloquial forms (normalised without apostrophes).
  заплануй: ['schedule', 'scheduled', 'cron'],
  запланувати: ['schedule', 'scheduled', 'cron'],
  заплануйте: ['schedule', 'scheduled', 'cron'],
  автоматичний: ['automatic', 'automation', 'schedule', 'scheduled', 'cron'],
  автоматична: ['automatic', 'automation', 'schedule', 'scheduled', 'cron'],
  автоматичне: ['automatic', 'automation', 'schedule', 'scheduled', 'cron'],
  автоматичні: ['automatic', 'automation', 'schedule', 'scheduled', 'cron'],
  запуск: ['run', 'start', 'launch', 'execute'],
  запуску: ['run', 'start', 'launch', 'execute'],
  щоранку: ['morning', 'daily', 'every', 'schedule', 'scheduled', 'cron'],
  кожен: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  кожного: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  кожній: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  день: ['day', 'daily', 'schedule', 'scheduled', 'cron'],
  дня: ['day', 'daily', 'schedule', 'scheduled', 'cron'],
  дні: ['day', 'daily', 'schedule', 'scheduled', 'cron'],
  зроби: ['make', 'create', 'set'],
  зробити: ['make', 'create', 'set'],
  зробіть: ['make', 'create', 'set'],
  скрін: ['screenshot', 'screen', 'capture'],
  скріншот: ['screenshot', 'screen', 'capture'],
  скріни: ['screenshot', 'screen', 'capture'],
  скріншоти: ['screenshot', 'screen', 'capture'],
  екран: ['screen', 'screenshot'],
  сторінки: ['page', 'web'],
  сторінок: ['page', 'web'],
  сторінку: ['page', 'web'],
  сторінці: ['page', 'web'],
  // Polish inflections and colloquial forms (normalised without diacritics).
  codziennie: ['daily', 'schedule', 'scheduled', 'cron'],
  przypomnienie: ['reminder', 'note', 'memory'],
  przypomnienia: ['reminder', 'note', 'memory'],
  przypomnien: ['reminder', 'note', 'memory'],
  notatkach: ['notes', 'note', 'memory'],
  notatka: ['notes', 'note', 'memory'],
  notatki: ['notes', 'note', 'memory'],
  projekcie: ['project'],
  projekt: ['project'],
  projekty: ['project'],
  wysypalo: ['fail', 'failed', 'failure', 'error'],
  wysypal: ['fail', 'failed', 'failure', 'error'],
  wysypala: ['fail', 'failed', 'failure', 'error'],
  padl: ['fail', 'failed', 'failure', 'error'],
  padla: ['fail', 'failed', 'failure', 'error'],
  padlo: ['fail', 'failed', 'failure', 'error'],
  padly: ['fail', 'failed', 'failure', 'error'],
  // R51 general vocabulary: git history plural, workflow scheduling, encryption,
  // file/config/workspace terms, search strings and task completion forms.
  commits: ['commits', 'commit', 'commitow', 'log', 'logs', 'history'],
  // R52 general vocabulary: nightly/daily scheduling, pause/resume wording,
  // report nouns, remembering/noting phrases and note-search inflections.
  schedule: ['schedule', 'scheduled', 'cron'],
  scheduled: ['scheduled', 'schedule', 'cron'],
  nightly: ['nightly', 'night', 'schedule', 'scheduled', 'cron'],
  nocturno: ['nightly', 'night', 'schedule', 'scheduled', 'cron'],
  nocturna: ['nightly', 'night', 'schedule', 'scheduled', 'cron'],
  nocturnos: ['nightly', 'night', 'schedule', 'scheduled', 'cron'],
  nocturnas: ['nightly', 'night', 'schedule', 'scheduled', 'cron'],
  nocturne: ['nightly', 'night', 'schedule', 'scheduled', 'cron'],
  nocturnes: ['nightly', 'night', 'schedule', 'scheduled', 'cron'],
  quotidienne: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
  quotidiennes: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
  quotidiens: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
  tagliche: ['daily', 'schedule', 'scheduled', 'cron'],
  taglicher: ['daily', 'schedule', 'scheduled', 'cron'],
  tagliches: ['daily', 'schedule', 'scheduled', 'cron'],
  taglichen: ['daily', 'schedule', 'scheduled', 'cron'],
  taglichem: ['daily', 'schedule', 'scheduled', 'cron'],
  bericht: ['report', 'summary'],
  berichte: ['report', 'summary'],
  berichten: ['report', 'summary'],
  berichts: ['report', 'summary'],
  pausa: ['pause', 'stop', 'update', 'toggle'],
  pausas: ['pause', 'stop', 'update', 'toggle'],
  pausiere: ['pause', 'stop', 'update', 'toggle'],
  pausieren: ['pause', 'stop', 'update', 'toggle'],
  pausiert: ['pause', 'stop', 'update', 'toggle'],
  pausiertest: ['pause', 'stop', 'update', 'toggle'],
  pausse: ['pause', 'update', 'toggle'],
  paussez: ['pause', 'update', 'toggle'],
  deploiement: ['deployment', 'deploy', 'release'],
  deploiements: ['deployment', 'deploy', 'release'],
  despliegue: ['deployment', 'deploy', 'release'],
  despliegues: ['deployment', 'deploy', 'release'],
  bereitstellung: ['deployment', 'deploy', 'release'],
  bereitstellungen: ['deployment', 'deploy', 'release'],
  розгортання: ['deployment', 'deploy', 'release'],
  poszukaj: ['search', 'find'],
  poszukajcie: ['search', 'find'],
  mets: ['pause', 'update', 'set'],
  met: ['pause', 'update', 'set'],
  mettre: ['pause', 'update', 'set'],
  зупини: ['pause', 'stop', 'update', 'toggle'],
  зупинити: ['pause', 'stop', 'update', 'toggle'],
  зупиніть: ['pause', 'stop', 'update', 'toggle'],
  щоденна: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
  щоденне: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
  щоденні: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
  щоденно: ['daily', 'today', 'schedule', 'scheduled', 'cron'],
  notiert: ['noted', 'note', 'notes', 'memory', 'recorded', 'write'],
  notieren: ['noted', 'note', 'notes', 'memory', 'recorded', 'write'],
  notierte: ['noted', 'note', 'notes', 'memory', 'recorded', 'write'],
  notierten: ['noted', 'note', 'notes', 'memory', 'recorded', 'write'],
  geschrieben: ['written', 'write', 'note', 'notes', 'memory', 'recorded'],
  aufgeschrieben: ['written', 'write', 'note', 'notes', 'memory', 'recorded'],
  apuntamos: ['remember', 'memory', 'note', 'notes', 'write', 'recorded'],
  anotamos: ['remember', 'memory', 'note', 'notes', 'write', 'recorded'],
  escribimos: ['remember', 'memory', 'note', 'notes', 'write', 'wrote', 'recorded'],
  guardamos: ['remember', 'memory', 'note', 'notes', 'write', 'recorded'],
  registramos: ['remember', 'memory', 'note', 'notes', 'write', 'recorded'],
  zapisalismy: ['remember', 'memory', 'note', 'notes', 'write', 'wrote', 'recorded'],
  zapisalysmy: ['remember', 'memory', 'note', 'notes', 'write', 'wrote', 'recorded'],
  zanotowalismy: ['remember', 'memory', 'note', 'notes', 'write', 'wrote', 'recorded'],
  notowalismy: ['remember', 'memory', 'note', 'notes', 'write', 'wrote', 'recorded'],
  записали: ['remember', 'memory', 'note', 'notes', 'write', 'wrote', 'recorded'],
  записували: ['remember', 'memory', 'note', 'notes', 'write', 'wrote', 'recorded'],
  занотували: ['remember', 'memory', 'note', 'notes', 'write', 'wrote', 'recorded'],
  запамятай: ['remember', 'memory', 'note', 'notes', 'save', 'set'],
  запамятати: ['remember', 'memory', 'note', 'notes', 'save', 'set'],
  запамʼятай: ['remember', 'memory', 'note', 'notes', 'save', 'set'],
  памятай: ['remember', 'memory', 'note', 'notes', 'save', 'set'],
  erinnerung: ['reminder', 'remember', 'memory', 'note', 'notes'],
  erinnerungen: ['reminder', 'remember', 'memory', 'note', 'notes'],
  erinnere: ['remind', 'remember', 'memory', 'note', 'save', 'set'],
  erinnern: ['remind', 'remember', 'memory', 'note', 'save', 'set'],
  rappel: ['reminder', 'remember', 'memory', 'note', 'notes'],
  rappels: ['reminder', 'remember', 'memory', 'note', 'notes'],
  rappelle: ['remind', 'remember', 'memory', 'note', 'save', 'set'],
  rappeler: ['remind', 'remember', 'memory', 'note', 'save', 'set'],
  нагадування: ['reminder', 'remember', 'memory', 'note', 'notes'],
  нагадай: ['remind', 'remember', 'memory', 'note', 'save', 'set'],
  нагадати: ['remind', 'remember', 'memory', 'note', 'save', 'set'],
  przypomnij: ['remind', 'remember', 'memory', 'note', 'save', 'set'],
  przypomniec: ['remind', 'remember', 'memory', 'note', 'save', 'set'],
  string: ['string', 'str', 'text', 'pattern', 'grep'],
  strings: ['strings', 'string', 'str', 'text', 'pattern', 'grep'],
  proyecto: ['project'],
  proyectos: ['project'],
  palabra: ['word', 'text', 'string', 'pattern', 'grep'],
  palabras: ['words', 'text', 'string', 'pattern', 'grep'],
  configuracion: ['config', 'configuration', 'settings', 'file'],
  configuraciones: ['config', 'configuration', 'settings', 'files'],
  projekte: ['project'],
  projektdatei: ['project', 'file', 'files'],
  projektdateien: ['project', 'files', 'file'],
  projektdatein: ['project', 'files', 'file'],
  begriff: ['term', 'word', 'text', 'string', 'pattern', 'grep'],
  begriffe: ['terms', 'word', 'text', 'string', 'pattern', 'grep'],
  konfiguration: ['config', 'configuration', 'settings', 'file'],
  konfigurationsdatei: ['config', 'file', 'files'],
  verschlusselt: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  verschlusselte: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  verschlusseltes: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  verschlusselter: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  verschlusseln: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  cifrado: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  cifrada: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  encriptado: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  encriptada: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  cifrar: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  chiffre: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  chiffree: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  chiffrer: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  zaszyfrowany: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  zaszyfrowane: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  szyfrowany: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  szyfrowane: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  зашифрований: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  зашифроване: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  шифрований: ['secret', 'secrets', 'vault', 'credential', 'encrypted', 'encrypt'],
  zaplanowany: ['schedule', 'scheduled', 'cron', 'planned'],
  zaplanowana: ['schedule', 'scheduled', 'cron', 'planned'],
  zaplanowane: ['schedule', 'scheduled', 'cron', 'planned'],
  zaplanowanego: ['schedule', 'scheduled', 'cron', 'planned'],
  zaplanowanej: ['schedule', 'scheduled', 'cron', 'planned'],
  zaplanowanych: ['schedule', 'scheduled', 'cron', 'planned'],
  harmonogram: ['schedule', 'scheduled', 'cron', 'timetable'],
  harmonogramu: ['schedule', 'scheduled', 'cron', 'timetable'],
  harmonogramy: ['schedule', 'scheduled', 'cron', 'timetable'],
  harmonogramow: ['schedule', 'scheduled', 'cron', 'timetable'],
  harmonogramem: ['schedule', 'scheduled', 'cron', 'timetable'],
  nocny: ['nightly', 'night', 'nighttime'],
  nocne: ['nightly', 'night', 'nighttime'],
  nocnej: ['nightly', 'night', 'nighttime'],
  nocnego: ['nightly', 'night', 'nighttime'],
  stary: ['old', 'previous', 'recent'],
  stara: ['old', 'previous', 'recent'],
  stare: ['old', 'previous', 'recent'],
  starego: ['old', 'previous', 'recent'],
  starej: ['old', 'previous', 'recent'],
  starych: ['old', 'previous', 'recent'],
  roboczy: ['workspace', 'working'],
  roboczego: ['workspace', 'working'],
  roboczej: ['workspace', 'working'],
  robocza: ['workspace', 'working'],
  robocze: ['workspace', 'working'],
  konfiguracja: ['config', 'configuration', 'settings', 'file'],
  konfiguracji: ['config', 'configuration', 'settings', 'file'],
  konfiguracyjny: ['config', 'configuration', 'settings', 'file'],
  konfiguracyjne: ['config', 'configuration', 'settings', 'file'],
  konfiguracyjnego: ['config', 'configuration', 'settings', 'file'],
  wdrozeniowe: ['deployment', 'deploy', 'release'],
  zakonczone: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  zakonczony: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  zakonczona: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  zakonczyc: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  termine: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  terminee: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  termines: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  terminees: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  terminer: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  erledigt: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  abgeschlossen: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  terminada: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  terminado: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  completada: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  completado: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  завершено: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  виконано: ['done', 'complete', 'completed', 'finished', 'status', 'update'],
  тестів: ['test', 'tests', 'suite'],
  тесту: ['test', 'tests'],
  тестування: ['test', 'testing'],
  набір: ['suite', 'set', 'collection'],
  помилка: ['error', 'errors', 'failure', 'failures', 'fail', 'failed'],
  помилки: ['error', 'errors', 'failure', 'failures', 'fail', 'failed'],
  помилок: ['error', 'errors', 'failure', 'failures', 'fail', 'failed'],
  помилку: ['error', 'errors', 'failure', 'failures', 'fail', 'failed'],
  помилками: ['error', 'errors', 'failure', 'failures', 'fail', 'failed'],
  помилкам: ['error', 'errors', 'failure', 'failures', 'fail', 'failed'],
  проект: ['project'],
  проекту: ['project'],
  проекти: ['project'],
  проектів: ['project'],
  проєкт: ['project'],
  проєкту: ['project'],
  проєкти: ['project'],
  проєктів: ['project'],
  файлах: ['files', 'file'],
  файлів: ['files', 'file'],
  файлу: ['file', 'files'],
  файлом: ['file', 'files'],
  файлі: ['file', 'files'],
  конфігурація: ['config', 'configuration', 'settings', 'file'],
  конфігурації: ['config', 'configuration', 'settings', 'file'],
  конфігурацію: ['config', 'configuration', 'settings', 'file'],
  конфігурацій: ['config', 'configuration', 'settings', 'file'],
  конфіг: ['config', 'configuration', 'settings', 'file'],
  робочої: ['workspace', 'working'],
  робочий: ['workspace', 'working'],
  робоча: ['workspace', 'working'],
  робоче: ['workspace', 'working'],
  робочого: ['workspace', 'working'],
  робочому: ['workspace', 'working'],
  робочій: ['workspace', 'working'],
  область: ['workspace', 'area'],
  області: ['workspace', 'area'],
  областю: ['workspace', 'area'],
  згадка: ['mention', 'mentions', 'text', 'string', 'pattern'],
  згадки: ['mention', 'mentions', 'text', 'string', 'pattern'],
  згадок: ['mention', 'mentions', 'text', 'string', 'pattern'],
  згадку: ['mention', 'mentions', 'text', 'string', 'pattern'],
  done: ['done', 'complete', 'completed', 'finished', 'status'],
  complete: ['done', 'complete', 'completed', 'finished', 'status'],
  completed: ['done', 'complete', 'completed', 'finished', 'status'],
  finished: ['done', 'complete', 'completed', 'finished', 'status'],
  // R8b-hard: negation and detail cues are handled in parseQuery.
  // R68: general language vocabulary for documentation paraphrases (schedules,
  // git state, multi-step workflows, memory participles, usage/report, prompts).
  saved: ['saved', 'stored', 'kept', 'persisted'],
  stored: ['stored', 'saved', 'kept', 'persisted'],
  summarize: ['summarize', 'summary', 'report', 'overview'],
  summarise: ['summarize', 'summary', 'report', 'overview'],
  // German
  auftrag: ['job', 'task'],
  auftrage: ['jobs', 'tasks', 'job', 'task'],
  auftragen: ['jobs', 'tasks'],
  geplant: ['planned', 'scheduled', 'schedule', 'cron'],
  geplante: ['planned', 'scheduled', 'schedule', 'cron'],
  geplanten: ['planned', 'scheduled', 'schedule', 'cron'],
  geplantes: ['planned', 'scheduled', 'schedule', 'cron'],
  anderung: ['change', 'changes', 'diff'],
  anderungen: ['change', 'changes', 'diff'],
  aenderung: ['change', 'changes', 'diff'],
  aenderungen: ['change', 'changes', 'diff'],
  bestatigt: ['confirmed', 'committed', 'approved'],
  bestatigte: ['confirmed', 'committed', 'approved'],
  bestatigten: ['confirmed', 'committed', 'approved'],
  gespeichert: ['stored', 'saved'],
  gespeicherte: ['stored', 'saved'],
  gespeicherten: ['stored', 'saved'],
  mehrstufig: ['multi', 'step', 'steps', 'workflow'],
  mehrstufige: ['multi', 'step', 'steps', 'workflow'],
  mehrstufigen: ['multi', 'step', 'steps', 'workflow'],
  automatisierung: ['automation', 'automated', 'workflow'],
  automatisierungen: ['automation', 'automated', 'workflow'],
  werkzeug: ['tool', 'tools'],
  werkzeuge: ['tool', 'tools'],
  werkzeugen: ['tool', 'tools'],
  werkzeugaufruf: ['tool', 'tools', 'call', 'calls', 'usage'],
  werkzeugaufrufe: ['tool', 'tools', 'call', 'calls', 'usage'],
  werkzeugaufrufen: ['tool', 'tools', 'call', 'calls', 'usage'],
  zusammenfassung: ['summary', 'report', 'summarize', 'usage'],
  verbraucht: ['used', 'usage', 'consumption'],
  // usage/report vocabulary across languages
  herramientas: ['tool', 'tools', 'usage'],
  herramienta: ['tool', 'tools', 'usage'],
  usado: ['used', 'usage'],
  utilises: ['used', 'usage'],
  utilise: ['used', 'usage'],
  outils: ['tool', 'tools', 'usage'],
  doutils: ['tool', 'tools', 'usage'],
  doutil: ['tool', 'tools', 'usage'],
  dappels: ['call', 'calls', 'usage'],
  dappel: ['call', 'calls', 'usage'],
  // Spanish
  trabajo: ['job', 'work', 'task'],
  trabajos: ['jobs', 'work', 'tasks'],
  programado: ['scheduled', 'schedule', 'planned', 'cron'],
  programada: ['scheduled', 'schedule', 'planned', 'cron'],
  programados: ['scheduled', 'schedule', 'planned', 'cron'],
  programadas: ['scheduled', 'schedule', 'planned', 'cron'],
  automatizacion: ['automation', 'workflow'],
  automatizaciones: ['automation', 'workflow'],
  automatizado: ['automated', 'automation', 'workflow'],
  automatizada: ['automated', 'automation', 'workflow'],
  automatizados: ['automated', 'automation', 'workflow'],
  automatizadas: ['automated', 'automation', 'workflow'],
  guardado: ['saved', 'stored'],
  guardada: ['saved', 'stored'],
  guardados: ['saved', 'stored'],
  guardadas: ['saved', 'stored'],
  paso: ['step', 'steps'],
  pasos: ['step', 'steps'],
  varios: ['several', 'multiple', 'multi'],
  varias: ['several', 'multiple', 'multi'],
  enumera: ['list', 'enumerate', 'show'],
  enumerar: ['list', 'enumerate', 'show'],
  enumere: ['list', 'enumerate', 'show'],
  ejecutaran: ['run', 'execute', 'scheduled'],
  ejecutara: ['run', 'execute', 'scheduled'],
  ejecutarse: ['run', 'execute', 'scheduled'],
  // French
  planifiee: ['scheduled', 'schedule', 'planned'],
  planifies: ['scheduled', 'schedule', 'planned'],
  planifiees: ['scheduled', 'schedule', 'planned'],
  automatise: ['automated', 'automation', 'workflow'],
  automatisee: ['automated', 'automation', 'workflow'],
  automatises: ['automated', 'automation', 'workflow'],
  automatisees: ['automated', 'automation', 'workflow'],
  valide: ['validated', 'confirmed', 'approved'],
  validee: ['validated', 'confirmed', 'approved'],
  validees: ['validated', 'confirmed', 'approved'],
  valider: ['validate', 'confirm', 'approve'],
  // Polish
  zapisany: ['saved', 'stored'],
  zapisana: ['saved', 'stored'],
  zapisane: ['saved', 'stored'],
  zapisani: ['saved', 'stored'],
  wieloetapowy: ['multi', 'step', 'steps', 'workflow'],
  wieloetapowa: ['multi', 'step', 'steps', 'workflow'],
  wieloetapowe: ['multi', 'step', 'steps', 'workflow'],
  wieloetapowych: ['multi', 'step', 'steps', 'workflow'],
  niezatwierdzony: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  niezatwierdzona: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  niezatwierdzone: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  niezatwierdzonych: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  niezapisane: ['uncommitted', 'changes', 'diff'],
  podsumuj: ['summarize', 'summary', 'report', 'usage'],
  podsumowac: ['summarize', 'summary', 'report', 'usage'],
  // Ukrainian (normalised forms)
  шаблон: ['template', 'templates', 'prompt'],
  шаблони: ['template', 'templates', 'prompt'],
  шаблонів: ['template', 'templates', 'prompt'],
  промпт: ['prompt', 'prompts', 'template'],
  промпти: ['prompt', 'prompts', 'template'],
  промптів: ['prompt', 'prompts', 'template'],
  багаторазовий: ['reusable'],
  багаторазова: ['reusable'],
  багаторазове: ['reusable'],
  багаторазові: ['reusable'],
  токен: ['token', 'tokens', 'usage'],
  токени: ['token', 'tokens', 'usage'],
  токенів: ['token', 'tokens', 'usage'],
  викликів: ['call', 'calls', 'usage'],
  інструмент: ['tool', 'tools'],
  інструменти: ['tool', 'tools'],
  інструментів: ['tool', 'tools'],
  використали: ['used', 'usage'],
  використовували: ['used', 'usage'],
  підсумуй: ['summarize', 'summary', 'report', 'usage'],
  підсумувати: ['summarize', 'summary', 'report', 'usage'],
  перелічи: ['list', 'enumerate', 'show'],
  перелічити: ['list', 'enumerate', 'show'],
  перелік: ['list'],
  автоматизація: ['automation', 'workflow'],
  автоматизації: ['automation', 'workflow'],
  автоматизацій: ['automation', 'workflow'],
  багатокроковий: ['multi', 'step', 'steps', 'workflow'],
  багатокрокова: ['multi', 'step', 'steps', 'workflow'],
  багатокрокові: ['multi', 'step', 'steps', 'workflow'],
  багатокрокових: ['multi', 'step', 'steps', 'workflow'],
  запланований: ['scheduled', 'planned', 'schedule', 'cron'],
  запланована: ['scheduled', 'planned', 'schedule', 'cron'],
  заплановане: ['scheduled', 'planned', 'schedule', 'cron'],
  заплановані: ['scheduled', 'planned', 'schedule', 'cron'],
  запланованих: ['scheduled', 'planned', 'schedule', 'cron'],
  запустяться: ['run', 'execute', 'scheduled'],
  запуститься: ['run', 'execute', 'scheduled'],
  збережений: ['saved', 'stored'],
  збережена: ['saved', 'stored'],
  збережене: ['saved', 'stored'],
  збережені: ['saved', 'stored'],
  збережених: ['saved', 'stored'],
  незакомічений: ['uncommitted', 'changes', 'diff', 'commit'],
  незакомічена: ['uncommitted', 'changes', 'diff', 'commit'],
  незакомічене: ['uncommitted', 'changes', 'diff', 'commit'],
  незакомічені: ['uncommitted', 'changes', 'diff', 'commit'],
  незакомічених: ['uncommitted', 'changes', 'diff', 'commit'],


  // R80 general vocabulary: time-of-day/time-zone questions, git working tree
  // and uncommitted state, shared tasks/documents, test runs and failed tests.
  hour: ['time', 'timezone', 'zone'],
  hours: ['time', 'timezone', 'zone'],
  timezone: ['time', 'timezone', 'zone'],
  timezones: ['time', 'timezone', 'zone'],
  godzina: ['time', 'timezone', 'zone'],
  godzine: ['time', 'timezone', 'zone'],
  godzinie: ['time', 'timezone', 'zone'],
  godziny: ['time', 'timezone', 'zone'],
  godzin: ['time', 'timezone', 'zone'],
  czas: ['time', 'timezone', 'zone'],
  czasu: ['time', 'timezone', 'zone'],
  czasie: ['time', 'timezone', 'zone'],
  strefa: ['zone', 'timezone'],
  strefy: ['zone', 'timezone'],
  strefie: ['zone', 'timezone'],
  uhr: ['time', 'timezone', 'zone'],
  stunde: ['time', 'timezone', 'zone'],
  stunden: ['time', 'timezone', 'zone'],
  zeit: ['time', 'timezone', 'zone'],
  zeiten: ['time', 'timezone', 'zone'],
  spat: ['time', 'timezone', 'zone'],
  spaet: ['time', 'timezone', 'zone'],
  zeitzone: ['time', 'timezone', 'zone'],
  zeitzonen: ['time', 'timezone', 'zone'],
  hora: ['time', 'timezone', 'zone'],
  horas: ['time', 'timezone', 'zone'],
  huso: ['time', 'timezone', 'zone'],
  zona: ['zone', 'timezone'],
  zonas: ['zone', 'timezone'],
  heure: ['time', 'timezone', 'zone'],
  heures: ['time', 'timezone', 'zone'],
  fuseau: ['time', 'timezone', 'zone'],
  fuseaux: ['time', 'timezone', 'zone'],
  година: ['time', 'timezone', 'zone'],
  години: ['time', 'timezone', 'zone'],
  годині: ['time', 'timezone', 'zone'],
  годину: ['time', 'timezone', 'zone'],
  годин: ['time', 'timezone', 'zone'],
  час: ['time', 'timezone', 'zone'],
  часу: ['time', 'timezone', 'zone'],
  arbeitsverzeichnis: ['repository', 'repo', 'git', 'workspace', 'changes', 'staged', 'unstaged', 'untracked'],
  arbeitsverzeichnisses: ['repository', 'repo', 'git', 'workspace', 'changes', 'staged', 'unstaged', 'untracked'],
  arbeitsverzeichnissen: ['repository', 'repo', 'git', 'workspace', 'changes', 'staged', 'unstaged', 'untracked'],
  unbestatigt: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  unbestatigte: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  unbestatigten: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  unbestatigter: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  unbestatigtes: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  niezatwierdzonego: ['uncommitted', 'changes', 'repository', 'workspace', 'staged', 'unstaged', 'untracked', 'diff', 'commit'],
  commite: ['commit', 'commits', 'commitow'],
  docs: ['document', 'documentation', 'doc'],
  gemeinsam: ['shared', 'common'],
  gemeinsame: ['shared', 'common'],
  gemeinsamen: ['shared', 'common'],
  gemeinsamer: ['shared', 'common'],
  gemeinsames: ['shared', 'common'],
  aufgabenliste: ['task', 'tasks', 'shared', 'list'],
  aufgabenlisten: ['task', 'tasks', 'shared', 'list'],
  onboardingsdoku: ['document', 'documentation', 'doc', 'docs'],
  onboardingsdokumentation: ['document', 'documentation', 'doc', 'docs'],
  aktualisierung: ['update', 'edit'],
  aktualisierungen: ['update', 'edit'],
  actualizacion: ['update', 'edit'],
  actualizaciones: ['update', 'edit'],
  compartidas: ['shared', 'common'],
  compartidos: ['shared', 'common'],
  compartida: ['shared', 'common'],
  compartido: ['shared', 'common'],
  partagee: ['shared', 'common'],
  partagees: ['shared', 'common'],
  partages: ['shared', 'common'],
  partage: ['shared', 'common'],
  wspolne: ['shared', 'common'],
  wspolnych: ['shared', 'common'],
  wspolna: ['shared', 'common'],
  wspolny: ['shared', 'common'],
  wspolnym: ['shared', 'common'],
  wspolnej: ['shared', 'common'],
  оновлення: ['update', 'edit'],
  оновлень: ['update', 'edit'],
  документації: ['document', 'documentation', 'doc', 'docs'],
  документація: ['document', 'documentation', 'doc', 'docs'],
  документацію: ['document', 'documentation', 'doc', 'docs'],
  документів: ['document', 'documentation', 'doc', 'docs'],
  спільних: ['shared', 'common'],
  спільні: ['shared', 'common'],
  спільна: ['shared', 'common'],
  спільне: ['shared', 'common'],
  спільну: ['shared', 'common'],
  спільний: ['shared', 'common'],
  завдань: ['task', 'tasks'],
  testsuite: ['test', 'tests', 'suite'],
  laufen: ['run', 'execute'],
  lass: ['run', 'execute'],
  strukturierten: ['structured', 'report'],
  strukturierte: ['structured', 'report'],
  strukturierter: ['structured', 'report'],
  strukturiertes: ['structured', 'report'],
  подивитися: ['see', 'read', 'view', 'inspect', 'list'],
  подивитись: ['see', 'read', 'view', 'inspect', 'list'],
  провалилися: ['fail', 'failed', 'failure', 'error'],
  провалився: ['fail', 'failed', 'failure', 'error'],
  провалилась: ['fail', 'failed', 'failure', 'error'],
  провалилося: ['fail', 'failed', 'failure', 'error'],
  провалено: ['fail', 'failed', 'failure', 'error'],
  провалені: ['fail', 'failed', 'failure', 'error'],
  провалений: ['fail', 'failed', 'failure', 'error'],
  провалена: ['fail', 'failed', 'failure', 'error'],
  провалене: ['fail', 'failed', 'failure', 'error'],
  збій: ['fail', 'failed', 'failure', 'error'],
  збої: ['fail', 'failed', 'failure', 'error'],
  // R84: general feedback reporting, recurring schedules, typo and
  // multilingual action vocabulary used only for query matching.
  feedback: ['feedback', 'report', 'bug', 'issue', 'problem', 'suggestion'],
  // R106: French retour/retours is feedback or a report, not an ordinary return.
  retour: ['feedback', 'report'],
  retours: ['feedback', 'report'],
  agian: ['again', 'retry', 'rerun', 'repeat'],
  evry: ['every', 'each', 'daily', 'schedule', 'scheduled', 'cron'],
  rihgt: ['right', 'time', 'now'],
  passge: ['passage', 'run', 'test'],
  zglosic: ['feedback', 'report', 'bug', 'submit'],
  zglosisz: ['feedback', 'report', 'bug', 'submit'],
  zglos: ['feedback', 'report', 'bug', 'submit'],
  zgloszenie: ['feedback', 'report', 'bug'],
  zgloszenia: ['feedback', 'report', 'bug'],
  melden: ['report', 'feedback', 'submit'],
  melde: ['report', 'feedback', 'submit'],
  meldet: ['report', 'feedback', 'submit'],
  fehler: ['error', 'bug'],
  fehlers: ['error', 'bug'],
  fehlende: ['missing', 'feedback', 'feature'],
  fehlenden: ['missing', 'feedback', 'feature'],
  fehlender: ['missing', 'feedback', 'feature'],
  wunsch: ['request', 'feedback'],
  reportar: ['report', 'feedback', 'bug'],
  reporta: ['report', 'feedback', 'bug'],
  signaler: ['report', 'feedback', 'submit'],
  signale: ['report', 'feedback', 'submit'],
  відгук: ['feedback', 'report'],
  відгуку: ['feedback', 'report'],
  відгуки: ['feedback', 'report'],
  повідомити: ['report', 'feedback'],
  повідом: ['report', 'feedback'],
  повідомте: ['report', 'feedback'],
  hol: ['get', 'read', 'fetch'],
  hole: ['get', 'read', 'fetch'],
  komplette: ['complete', 'full', 'whole'],
  kompletten: ['complete', 'full', 'whole'],
  komplett: ['complete', 'full', 'whole'],
  antwort: ['response', 'result', 'output'],
  antworten: ['response', 'result', 'output'],
  anfrage: ['request', 'http'],
  anfragen: ['request', 'http'],
  vuelve: ['again', 'retry', 'rerun', 'repeat'],
  vuelvan: ['again', 'retry', 'rerun', 'repeat'],
  ejecutarlas: ['run', 'execute', 'test'],
  ejecutarlo: ['run', 'execute', 'test'],
  ejecutarla: ['run', 'execute', 'test'],
  ejecutarlos: ['run', 'execute', 'test'],
  relance: ['again', 'rerun', 'retry', 'run'],
  relancer: ['again', 'rerun', 'retry', 'run'],
  relancez: ['again', 'rerun', 'retry', 'run'],
}

const STOPWORDS = new Set(
  'a an the to of in on for with and or is are be by from at as it this that my me i we you your do does did how many jak na do w z ze i o od po za dla sie jest sa oraz lub albo aby ze gdy kiedy moich mojej swojego swojej prosze please can could would should will ile co ja ty on ona ono to ten ta te tych tego tej ci mnie mi nam wam ich jego jej one two three four five six seven eight nine ten'.split(
    ' ',
  ),
)

// Neutral meaning: words that negate the action or thing that follows them.
const NEGATORS = new Set(
  'nie not no never without kein keine keinen ohne pas aucun aucune sans nunca sin не ні без non nao niet'.split(' '),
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
  'eine einer einem einen der die das des dem den mir dich sich bitte fur unter auf von zu im am und oder ist sind war were alle une un des du la le les dans avec pour moi mon ma mes mes ce cette ces est sont et ou qui que quoi el los las una uno unos unas con del por para mi mis es son y o que como una uno del della delle dei degli nel nella nello con per che chi cosa come dove quando sono il lo la i gli le al alla alle ai agli da di su tra fra non nao uma um do da dos das no na nos nas com por para que quem qual quais como onde quando sao e o os as em ao aos een de het van in op te met voor naar uit om dat die wat hoe waar wanneer is zijn ik je jij mij mijn heb aan als en of niet geen do na v ve se si je jsou byl byla bylo co kde kdy jak ktery ktera ktere jsem jsi jsme jste pod pro s z ze ale nebo pouze jen todos todas'.split(' '),
)
for (const word of EXTRA_STOPWORDS) STOPWORDS.add(word)
for (const word of ['які', 'що', 'про', 'у', 'в', 'до', 'на', 'та', 'і', 'й', 'це', 'чи', 'як', 'де', 'коли', 'хто', 'скільки']) STOPWORDS.add(word)
for (const word of ['anyone', 'anybody', 'yet', 'before', 'what', 'why', 'whom', 'exist', 'exists', 'have', 'has', 'had', 'which', 'ones', 'right', 'now', 'next', 'week', 'viele', 'hinzu']) STOPWORDS.add(word)
// Common function and question words across the console languages. Keeping them
// out of the content index also stops fuzzy spelling correction from matching a
// real word such as Polish `które` or German `mach` to an unrelated concept.
const LANGUAGE_STOPWORDS = [
  'dass', 'kurz', 'zum', 'muss', 'warum', 'wieso', 'weshalb', 'welche', 'welcher', 'welches', 'welchen', 'welchem',
  'haben', 'habt', 'hat', 'hatte', 'hatten', 'ne', 'ein', 'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'uns', 'euch',
  'mein', 'meine', 'meinen', 'meinem', 'meiner', 'sein', 'seine', 'davon', 'dazu', 'damit',
  'esta', 'este', 'esto', 'estas', 'estos', 'cuales', 'cual', 'se', 'lo', 'le', 'les', 'me', 'te', 'nos', 'os', 'muy', 'ya',
  'tambien', 'nada',
  'ont', 'suis', 'es', 'sommes', 'etes', 'ai', 'as', 'avons', 'avez', 'sur', 'lesquels', 'lesquelles', 'quel', 'quelle',
  'quels', 'quelles', 'mon', 'ton', 'son', 'notre', 'votre', 'leur',
  'цієі', 'цей', 'ця', 'це', 'ці', 'той', 'та', 'те', 'ті', 'які', 'яка', 'яке', 'який', 'мене', 'тебе', 'його', 'її', 'нас', 'вас',
  'їх', 'свої', 'мої', 'моїх', 'мою', 'цю',
  'cos', 'ktore', 'ktory', 'ktora', 'ktorego', 'ktorej', 'ktorych', 'ktorym', 'jakie', 'jaki', 'jaka', 'jakich', 'jakim',
  'gdzie', 'kiedy', 'dlaczego', 'czemu', 'czy', 'sin', 'ob', 'jako',
]
for (const word of LANGUAGE_STOPWORDS) STOPWORDS.add(word)
// i18n-data-end

const FORM_TO_EXPANSIONS = new Map<string, Set<string>>()
for (const cluster of SYNONYM_CLUSTERS) {
  const unique = [...new Set(cluster.map((word) => normalizeText(word)).filter(Boolean))]
  for (const form of unique) {
    const set = FORM_TO_EXPANSIONS.get(form) ?? new Set<string>()
    for (const word of unique) set.add(word)
    FORM_TO_EXPANSIONS.set(form, set)
  }
}
for (const [rawForm, extras] of Object.entries(EXTRA_EXPANSIONS)) {
  const form = normalizeText(rawForm)
  if (!form) continue
  const set = FORM_TO_EXPANSIONS.get(form) ?? new Set<string>()
  for (const rawWord of extras) {
    const word = normalizeText(rawWord)
    if (word) set.add(word)
  }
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

// Multi-word concepts that would otherwise split into two unrelated domain
// words (`pamięć podręczna` -> memory + cache). Applied after normalisation so
// inflected Polish forms and missing diacritics behave the same.
const PHRASE_ALIASES: Array<[RegExp, string]> = [
  [/\b(?:pamiec|pamieci|pamiecia)\s+podreczn[a-z]*\b/g, 'cache'],
  [/\b(?:memory|ram)\s+cache\b/g, 'cache'],
  [/\b(?:scheduled|recurring|repeated)\s+(?:job|task)\b/g, 'cron job'],
  [/\b(?:zaplanowane|zaplanowanego|powtarzajace|cykliczne)\s+(?:zadanie|zadania)\b/g, 'cron job'],
  [/\bwhat (?:did|do|does|have|has|had) (?:i|we|you|they|he|she) (?:write|wrote|written|note|noted|save|saved|jot|jotted|record|recorded|log|logged)(?: down)?\b/g, 'search memory notes'],
  [/\bwhat (?:did|have) i (?:write|wrote|note|noted|save|saved|jot)(?: down)?\b/g, 'search memory notes'],
  [/\bque (?:escribi|anote|guarde|apunte|registre|escribio|anoto|guardo|apuntamos|anotamos|escribimos|guardamos|registramos)\b/g, 'search memory notes'],
  [/\bque (?:escribi|anote|guarde)\b/g, 'search memory notes'],
  [/\bwrite down\b/g, 'save memory note'],
  [/\bnote\s+(?:this|that)\b/g, 'save note'],
  [/\b(?:working|dirty)\s+tree\b/g, 'repo changes'],
  [/\bdrzewo\s+robocze\b/g, 'repo changes'],
  [/\barbeitsverzeichnis\w*\b/g, 'repo changes'],
  [/\barbre\s+de\s+travail\b/g, 'repo changes'],
  [/\barbol\s+de\s+trabajo\b/g, 'repo changes'],
  [/робоч\w*\s+дерев\w*/gu, 'repo changes'],
  [/\bunbestatigt\w*\b/g, 'uncommitted'],
  [/\bniezatwierdzon\w*\b/g, 'uncommitted'],
  [/\bmise\s+a\s+jour\b/g, 'update'],
  [/\bshared\s+tasks?\b/g, 'shared tasks'],
  [/\bshared\s+(?:task\s+)?(?:board|list|plan)\b/g, 'shared tasks'],
  [/\bwspoln\w*\s+zadan\w*\b/g, 'shared tasks'],
  [/\bgemeinsam\w*\s+(?:aufgabenliste|aufgabenlisten|aufgaben|liste)\b/g, 'shared tasks'],
  [/\btareas?\s+compartid[oa]s?\b/g, 'shared tasks'],
  [/\btaches?\s+partagee?s?\b/g, 'shared tasks'],
  [/спільн[а-яіїєґ]*\s+завдан[а-яіїєґ]*/gu, 'shared tasks'],
  [/\b(?:put|set|write|leave|save|make)\s+(?:me\s+)?(?:a|an|some)?\s*reminder\b/g, 'save memory note'],
  [/\bwhat are my\b/g, 'list my'],
  [/\bwas (?:haben|habt|hat|habe|hab|hatten) (?:wir|ich)\b(?=[^]*\b(?:notiert|geschrieben|aufgeschrieben|gespeichert)\b)/g, 'search memory notes'],
  [/\bwas (?:hab|habe|hat) ich\b(?=.*\bgeschrieben\b)/g, 'search memory notes'],
  [/\bqu est ce qu on a (?:note|notee|ecrit|enregistre|sauvegarde)\b/g, 'search memory notes'],
  [/\bquest ce quon a (?:note|notee|ecrit|enregistre|sauvegarde)\b/g, 'search memory notes'],
  [/\bquon a (?:note|notee|ecrit|enregistre|sauvegarde)\b/g, 'search memory notes'],
  [/\bco (?:zapisalismy|zapisalysmy|zanotowalismy|notowalismy|zapisal|zapisala|zanotowal|zanotowala)\b/g, 'search memory notes'],
  [/(?<![\p{L}\p{N}])що (?:ми )?(?:записали|записували|занотували|нотували|запамятали)(?![\p{L}\p{N}])/gu, 'search memory notes'],
  [/\bmets en pause\b/g, 'pause'],
  [/\bmet en pause\b/g, 'pause'],
  [/\bmettre en pause\b/g, 'pause'],
  [/\b(?:speichre?|speichere?)\s+kurz\b/g, 'remember'],
  [/\b(?:merk|merke|merken)\s+dir\b/g, 'remember'],
  [/\bnie\s+(?:przeszly|przeszla|przeszedl|przeszlo)\b/g, 'failed'],
  [/(?<![\p{L}\p{N}])не\s+про[ий]шл[\p{L}]*/gu, 'failed'],
  [/\b(?:did ?nt|did not|does not|doesnt|do not)\s+pass\b/g, 'failed'],
  [/\bcodziennie\s+rano\b/g, 'codziennie zaplanuj rano'],
  // R68: multilingual phrases for shared task plans, scheduled jobs, multi-step
  // workflows and separable German verbs. These are language phrases, not tool names.
  [/\bshared\s+plan\b/g, 'shared tasks'],
  [/\b(?:naszej\s+|naszym\s+|wspoln\w*\s+)?(?:liscie|liscia|lista|listy|liste|wykaz\w*)\s+zadan\b/g, 'shared tasks'],
  [/\bgemeinsam\w*\s+plan\b/g, 'shared tasks'],
  [/\bplan\s+compartid[oa]s?\b/g, 'shared tasks'],
  [/\bplan\s+partag\w*\b/g, 'shared tasks'],
  [/спільн[а-яіїєґ]*\s+план[а-яіїєґ]*/gu, 'shared tasks'],
  [/\bgeplant\w*\s+(?:aufgabe\w*|auftrag\w*)\b/g, 'cron job'],
  [/\b(?:trabajos?|tareas?)\s+programad[oa]s?\b/g, 'cron job'],
  [/\btaches?\s+planifiee?s?\b/g, 'cron job'],
  [/запланован[а-яіїєґ]*\s+завданн[а-яіїєґ]*/gu, 'cron job'],
  [/\bwieloetapow\w*\s+(?:proces\w*\s+)?(?:automatyzac\w*|automatyzacji)\b/g, 'workflow'],
  [/\bmehrstufig\w*\s+(?:automatisierung\w*|prozess\w*|ablauf\w*)\b/g, 'workflow'],
  [/\bautomatizacion\w*\s+guardad\w*(?:\s+de\s+varios\s+pasos)?\b/g, 'workflow'],
  [/\bprocessus\s+automatis\w*\b/g, 'workflow'],
  [/багатокроков[а-яіїєґ]*\s+(?:автоматизац[а-яіїєґ]*|процес[а-яіїєґ]*)/gu, 'workflow'],
  [/\bfuge\b(?=.*\bhinzu\b)/g, 'hinzufugen'],
  [/\bfasse\b(?=.*\bzusammen\b)/g, 'summarize'],
  [/\bzusammenfassen\b/g, 'summarize'],
  [/\bnicht\s+bestatigt\w*\b/g, 'uncommitted'],
  [/\bsin\s+confirmar\b/g, 'uncommitted'],
  [/\bnon\s+validee?s?\b/g, 'uncommitted'],
  [/\bapi\s+token\b/g, 'token'],
  [/\btoken\s+de\s+api\b/g, 'token'],
  [/\bнабір\s+тест[а-яіїєґ]*\b/g, 'test suite'],
  [/\bknowledge\s+base\b/g, 'rag knowledge base'],
  [/\bbase\s+de\s+conocimiento\b/g, 'rag knowledge base'],
  [/\bwissensbasis\b/g, 'rag knowledge base'],
  [/\bbase\s+de\s+connaissances\b/g, 'rag knowledge base'],
  [/\bbaza\s+wiedzy\b/g, 'rag knowledge base'],
  [/\bбаза\s+знань\b/g, 'rag knowledge base'],
  [/\b(?:zadanie|zadania)\s+harmonogramu\b/g, 'cron job'],
  // R84: feedback report phrases and server capability questions in six
  // languages; recurring weekday phrases become schedule jobs.
  [/\bapi\s+(?:docs?|documentation)\b/g, 'documentation'],
  [/\breport\b(?=[^]*\b(?:bug|error|issue|problem)\b[^]*\b(?:team|maintainers?|agents?|developers?|support)\b)/g, 'feedback'],
  [/\bfehler\b(?=[^]*\b(?:melden|team|agenten?)\b)/g, 'feedback'],
  [/\breportar\b(?=[^]*\b(?:fallo|error|problema|bug)\b)/g, 'feedback'],
  [/\bsignaler\b(?=[^]*\b(?:bug|probleme|erreur)\b)/g, 'feedback'],
  [/\benvia(?:r|me)?\b(?=[^]*\bopinion(?:es)?\b)/g, 'feedback'],
  [/\benvoie(?:r|z)?\b(?=[^]*\bretour\b)/g, 'feedback'],
  [/(?<![\p{L}])повідомити(?=[^]*помилк[\p{L}]*)/gu, 'feedback'],
  [/(?<![\p{L}])відгук[\p{L}]*/gu, 'feedback'],
  [/\bgarde\s+en\s+memoire\b/g, 'save memory note'],
  [/\bwhat can (?:this |the )?(?:mcp )?server do(?: for me)?\b/g, 'capability lookup'],
  [/\bco (?:ten )?(?:serwer mcp )?potrafi\b/g, 'capability lookup'],
  [/\bwelche (?:aufgaben|fahigkeiten|funktionen) kann (?:dieser )?(?:mcp )?server(?: ubernehmen)?\b/g, 'capability lookup'],
  [/\bque puede hacer (?:este )?(?:servidor mcp|servidor)\b/g, 'capability lookup'],
  [/\bque peut faire (?:ce )?(?:serveur mcp|serveur)\b/g, 'capability lookup'],
  [/(?<![\p{L}])які (?:можливості|функції) (?:це[ий] )?(?:mcp[\s-]+)?сервер[\p{L}]*/gu, 'capability lookup'],
  [/(?<![\p{L}])що (?:вміє|може робити) (?:це[ий] )?(?:mcp[\s-]+)?сервер[\p{L}]*/gu, 'capability lookup'],
  [/\b(?:every|each|evry)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekday|week|day|morning|evening)\b/g, 'cron job'],
  [/\b(?:w\s+)?kazd\w*\s+(?:poniedzial\w*|wtorek|srod\w*|czwart\w*|piatek|sobot\w*|niedziel\w*|tydzien|dzien|rano)\b/g, 'cron job'],
  [/\b(?:jeden|jede|jedes|alle)\s+(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|woche|tag|morgen)\b/g, 'cron job'],
  [/\bwiederkehrend\w*\s+erinnerung\w*\b/g, 'cron job'],
  [/\bcada\s+(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|semana|dia|manana)\b/g, 'cron job'],
  [/\bchaque\s+(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|semaine|jour|matin|soir)\b/g, 'cron job'],
  [/що(?:пятниц|понеділк|вівторк|серед|четвер|субот|неділ)[а-яіїєґ]*/gu, 'cron job'],
  [/(?<![\p{L}])кожн[а-яіїєґ]*\s+(?:понеділк|вівторк|серед|четверг|пятниц|субот|неділ|тиждень|день)[а-яіїєґ]*/gu, 'cron job'],
  [/\btrag(?:e|st|t)?\b(?=[^]*\bein\b)/g, 'add'],
]

function applyPhraseAliases(normalized: string): string {
  let text = normalized
  for (const [pattern, replacement] of PHRASE_ALIASES) text = text.replace(pattern, replacement)
  return text
}

// R8b-hard: typo tolerance. An unknown word of five or more letters may map to
// the nearest dictionary key (distance 1 up to six letters, 2 from seven),
// using optimal-string-alignment distance so a swapped pair counts once.
const QUESTION_WORD_TARGETS = new Set(
  'which what where when why how who whose czy jakie jaki jaka jakich ile welche welcher welches welchen welchem cual cuales que cuantos cuantas cuanto cuanta quels quelles quel quelle combien скільки які яка яке який'.split(' '),
)
const FUZZY_DICTIONARY = [...new Set([...FORM_TO_EXPANSIONS.keys(), ...QUESTION_WORD_TARGETS])].filter((key) => key.length >= 4)
// i18n-data: common-word list matched against input, never sent to the agent
const FUZZY_SKIP = new Set('order other about after before there these those where which while would could should first great small large house water music movie caly kazdy tylko moze inne wiecej mniej one two three four five six seven eight nine ten next right now which ones mesa ktore login'.split(' '))
// i18n-data-end
const FUZZY_CACHE = new Map<string, string | null>()
const FUZZY_CACHE_MAX = 4096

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
  if (raw.length < 4 || FUZZY_SKIP.has(raw)) return null
  if (FUZZY_CACHE.has(raw)) return FUZZY_CACHE.get(raw) ?? null
  const limit = 1
  // Four-letter words are only corrected when the letters are a transposition
  // (same letters, e.g. `taks` -> `task`). A single substitution at four letters
  // turns real words such as Spanish `mesa` into `meta` or `next` into `text`.
  const rawLetters = raw.length === 4 ? [...raw].sort().join('') : ''
  let best: string | null = null
  let bestDistance = limit + 1
  for (const key of FUZZY_DICTIONARY) {
    const isQuestionKey = QUESTION_WORD_TARGETS.has(key)
    if (raw.length === 4) {
      const anagram = key.length === 4 && [...key].sort().join('') === rawLetters
      const questionTypo =
        isQuestionKey &&
        key.length === 5 &&
        key[0] === raw[0]
      if (!anagram && !questionTypo) continue
    } else {
      if (isQuestionKey) continue
      if (Math.abs(key.length - raw.length) > limit) continue
      // Longer corrections keep the first two letters: changing the start
      // usually means a different real word, not a typo (`które` must not
      // become `store`, `korki` must not become `kroki`).
      if (key[0] !== raw[0]) continue
      if (raw.length >= 5 && key.length >= 5 && key.slice(0, 2) !== raw.slice(0, 2)) continue
    }
    if (key === raw) continue
    const distance = osaDistance(raw, key, limit)
    if (distance < bestDistance || (distance === bestDistance && best !== null && key < best)) {
      best = key
      bestDistance = distance
    }
  }
  const result = bestDistance <= limit ? best : null
  if (FUZZY_CACHE.size >= FUZZY_CACHE_MAX) FUZZY_CACHE.clear()
  FUZZY_CACHE.set(raw, result)
  return result
}

// Action intent groups in the six console languages. They are used only to
// rank actions: when a query clearly asks for a status or a list, a sibling
// such as *_checks or *_get is demoted instead of winning on shared words.
// i18n-data: action intent vocabulary used for query matching only.
const INTENT_TOKENS: Record<string, string[]> = {
  read: ['show', 'shows', 'showing', 'display', 'displays', 'print', 'prints', 'pokaz', 'pokazac', 'zobacz', 'zobaczyc', 'zobaczy', 'otworz', 'otworzyc', 'wyswietl', 'wyswietlic', 'zeigen', 'zeig', 'zeige', 'anzeigen', 'afficher', 'montrer', 'montre', 'montrez', 'mostrar', 'muestra', 'muestre', 'muestrame', 'mostrame', 'ensename', 'показати', 'покажи', 'вивести'],
  status: ['status', 'state', 'stan', 'stanu', 'zustand', 'statut', 'etat', 'estado', 'current', 'aktuell', 'actuel', 'статус', 'стан'],
  check: ['check', 'checks', 'checking', 'checked', 'verify', 'verifies', 'verified', 'sprawdz', 'sprawdzic', 'prufen', 'verifier', 'controler', 'comprobar', 'verificar', 'перевірити', 'перевір', 'prove', 'proves', 'proof', 'valider', 'valida'],
  list: ['list', 'lists', 'listed', 'listing', 'enumerate', 'wylistuj', 'wypisz', 'wypisuj', 'wypisywac', 'lista', 'liste', 'auflisten', 'zeig', 'zeige', 'lister', 'listar', 'mostra', 'muestra', 'muestrame', 'mostrame', 'ensename', 'enumera', 'enumerar', 'enumere', 'список', 'покажи', 'перелічи', 'перелічити'],
  get: ['get', 'gets', 'getting', 'read', 'reads', 'reading', 'retrieve', 'inspect', 'view', 'open', 'opens', 'opened', 'opening', 'odczytaj', 'czytaj', 'readme', 'zobacz', 'zobaczyc', 'zobaczy', 'otworz', 'otworzyc', 'przeczytaj', 'przeczytajcie', 'przeczytac', 'lesen', 'lies', 'lest', 'abrufen', 'lire', 'lis', 'lisez', 'ouvre', 'ouvrir', 'ouvrez', 'obtenir', 'leer', 'lee', 'lees', 'lea', 'lean', 'obtener', 'прочитати', 'прочитай', 'прочитайте', 'читати', 'отримати'],
  set: ['set', 'save', 'store', 'write', 'create', 'add', 'make', 'new', 'insert', 'ingest', 'ingests', 'sets', 'setting', 'zapisz', 'zapisywac', 'dodaj', 'dodac', 'utworz', 'utworzyc', 'stworz', 'stworzyc', 'nowy', 'nowa', 'nowe', 'nowego', 'nowej', 'nowych', 'ustaw', 'ustawic', 'zrob', 'zrobic', 'speichern', 'speichere', 'speicher', 'erstellen', 'schreiben', 'enregistrer', 'enregistre', 'enregistrez', 'sauvegarder', 'creer', 'cree', 'ajouter', 'ajoute', 'ecrire', 'ecris', 'guardar', 'guarda', 'guarde', 'crear', 'crea', 'anadir', 'anade', 'anadi', 'agregar', 'agrega', 'escribir', 'escribe', 'зберегти', 'збережи', 'додати', 'додай', 'створити', 'створи', 'записати', 'запиши', 'создати', 'зроби', 'зробити', 'зробіть', 'connect', 'connecte', 'connecter', 'verbinden', 'conectar', 'protect', 'secure', 'backup', 'zabezpieczyc', 'zabezpiecz'],
  remember: ['remember', 'remembers', 'remembered', 'reminder', 'reminders', 'retien', 'retiens', 'retenir', 'retenez', 'zapamietaj', 'zapamietac', 'pamietaj', 'pamietac', 'apunta', 'apuntar', 'anota', 'anotar', 'recuerda', 'recuerde', 'recuerdalo', 'запамятай', 'запамятати', 'запамʼятай', 'erinnerung', 'erinnerungen', 'rappel', 'rappels', 'recordatorio', 'recordatorios', 'przypomnienie', 'przypomnienia', 'нагадування', 'нагадай', 'нагадати'],
  update: ['edit', 'modify', 'update', 'updates', 'updated', 'updating', 'replace', 'patch', 'toggle', 'toggles', 'toggled', 'pause', 'pauses', 'paused', 'resume', 'resumes', 'resumed', 'enable', 'enables', 'enabled', 'disable', 'disables', 'disabled', 'suspend', 'suspends', 'suspended', 'stop', 'stops', 'stopped', 'halt', 'mark', 'marks', 'marked', 'marking', 'markiere', 'markieren', 'marca', 'marcar', 'marque', 'marquer', 'marquez', 'oznacz', 'oznaczyc', 'oznaczaj', 'wstrzymaj', 'wstrzymac', 'познач', 'позначити', 'zatrzymaj', 'zatrzymac', 'restore', 'restores', 'restored', 'rollback', 'przywroc', 'przywrocic', 'przywracac', 'turn', 'turns', 'zmien', 'zmieniaj', 'zmieniac', 'edytuj', 'edytowac', 'popraw', 'poprawic', 'aktualizuj', 'bearbeiten', 'bearbeite', 'andern', 'aktualisieren', 'modifier', 'modifie', 'editer', 'edite', 'actualizar', 'actualiza', 'editar', 'edita', 'pausar', 'pausa', 'pausas', 'pausiere', 'pausieren', 'pausiert', 'mets', 'met', 'mettre', 'reprendre', 'activer', 'desactiver', 'reanudar', 'редагувати', 'редагуй', 'оновити', 'онови', 'змінити', 'зміни', 'зупини', 'зупинити', 'зупиніть'],
  delete: ['delete', 'deletes', 'deleted', 'deleting', 'remove', 'removes', 'removed', 'removing', 'drop', 'destroy', 'clear', 'erase', 'reset', 'invalidate', 'invalidates', 'invalidated', 'uniewaznij', 'usun', 'usunac', 'skasuj', 'skasowac', 'czysc', 'czyscic', 'wyczysc', 'wyczyscic', 'loschen', 'losche', 'entfernen', 'entferne', 'bereinigen', 'supprimer', 'supprime', 'effacer', 'efface', 'enlever', 'eliminar', 'elimina', 'elimine', 'borrar', 'borra', 'borre', 'quitar', 'видалити', 'видали', 'очистити', 'очисти', 'прибрати', 'прибери'],
  search: ['search', 'searches', 'searched', 'searching', 'find', 'lookup', 'query', 'match', 'grep', 'szukaj', 'znajdz', 'wyszukaj', 'przeszukaj', 'suchen', 'suche', 'finden', 'durchsuchen', 'durchsuche', 'chercher', 'cherche', 'cherchez', 'trouver', 'trouve', 'rechercher', 'buscar', 'busca', 'busque', 'encontrar', 'пошук', 'шукати', 'шукай', 'знайти', 'знайди'],
  run: ['run', 'runs', 'running', 'ran', 'execute', 'exec', 'start', 'trigger', 'launch', 'play', 'graj', 'zagraj', 'started', 'starting', 'uruchom', 'uruchamiac', 'uruchamiaj', 'uruchamianie', 'uruchomienie', 'wykonaj', 'wykonac', 'ausfuhren', 'ausfuhre', 'starten', 'starte', 'executer', 'execute', 'lancer', 'lance', 'demarrer', 'demarre', 'ejecutar', 'ejecuta', 'ejecutaran', 'ejecutara', 'ejecutarse', 'lanzar', 'lanza', 'iniciar', 'inicia', 'запустити', 'запусти', 'запустяться', 'запуститься', 'виконати', 'виконай'],
  deploy: ['deploy', 'release', 'publish', 'wdroz', 'wdrozenie', 'bereitstellen', 'veroffentlichen', 'ausrollen', 'deployer', 'deploie', 'publier', 'publie', 'desplegar', 'despliega', 'publicar', 'publica', 'розгорнути', 'опублікувати'],
  test: ['test', 'tests', 'testing', 'tested', 'testy', 'testow', 'testowanie', 'suite', 'testen', 'teste', 'tester', 'probar', 'prueba', 'pruebas', 'тест', 'тести'],
  send: ['send', 'sends', 'sent', 'sending', 'push', 'submit', 'wyslij', 'wyslac', 'wyslanie', 'wysylac', 'envoyer', 'envoie', 'enviar', 'envia', 'senden', 'sende', 'verschicken', 'надіслати', 'відправити'],
  summarize: ['summarize', 'summarizes', 'summarized', 'summarizing', 'summarise', 'summarises', 'summarised', 'summarising', 'podsumuj', 'podsumowac', 'podsumuje', 'zusammenfassen', 'zusammenfasse', 'resume', 'resumer', 'resumes', 'підсумуй', 'підсумувати', 'підсумуйте', 'підсумовуй', 'підсумовувати'],
  schedule: ['schedule', 'scheduled', 'scheduling', 'recurring', 'repeated', 'repeat', 'automatically', 'daily', 'day', 'every', 'each', 'cron', 'plane', 'planen', 'plant', 'geplant', 'geplante', 'geplanten', 'geplantes', 'codziennie', 'dziennie', 'automatycznie', 'zaplanuj', 'zaplanowac', 'zaplanuje', 'codzienny', 'codzienna', 'codzienne', 'codziennego', 'codziennym', 'taglich', 'taeglich', 'tagliche', 'taglichen', 'quotidien', 'quotidienne', 'quotidiennement', 'automatiquement', 'planifie', 'planifier', 'planifiez', 'planifions', 'diariamente', 'automaticamente', 'programa', 'programar', 'programe', 'щодня', 'автоматично', 'заплануй', 'запланувати', 'заплануйте', 'щоранку'],
}
INTENT_TOKENS.set!.push('put', 'puts', 'place', 'places', 'setz', 'setze', 'setzen', 'leg', 'lege', 'legen')
INTENT_TOKENS.update!.push('aktualisierung', 'aktualisierungen', 'actualizacion', 'actualizaciones', 'оновлення')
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
  remember: new Set(['set']),
  run: new Set(['run']),
  deploy: new Set(['run', 'deploy', 'status']),
  test: new Set(['run', 'test']),
  send: new Set(['send', 'set', 'run']),
  schedule: new Set(['schedule', 'set', 'run']),
  summarize: new Set(['summarize']),
}
const READ_ACTIONS = new Set(['read', 'list', 'get', 'search', 'status', 'check'])
// Action groups that change state when they lead the query. A question that
// starts with an interrogative and has no leading mutation command asks for a
// list/read result, even when a verb later in the sentence describes the items
// ("which scheduled jobs run automatically").
const MUTATION_INTENTS = new Set(['set', 'update', 'delete', 'run', 'deploy', 'send', 'test'])
const LEADING_QUESTION_BLOCKS = new Set(['set', 'update', 'delete', 'run', 'deploy', 'send', 'test', 'read', 'list', 'get', 'search'])
// i18n-data: question words used only for query understanding, never output.
const QUESTION_START_WORDS = new Set([
  ...QUESTION_WORD_TARGETS,
  'can', 'could', 'would', 'should', 'is', 'are', 'does', 'do', 'did',
  'czy', 'jakie', 'jaki', 'jaka', 'jakich', 'ktore', 'ktory', 'ktora', 'ile', 'co', 'gdzie', 'kiedy',
  'welche', 'welcher', 'welches', 'welchen', 'welchem', 'was', 'wie', 'ob',
  'que', 'cual', 'cuales', 'cuantos', 'cuantas', 'cuanto', 'cuanta', 'quels', 'quelles', 'quel', 'quelle', 'combien',
  'які', 'яка', 'яке', 'який', 'скільки', 'чи', 'що', 'як', 'котра',
])
// i18n-data-end
// Past participles and plural -es forms are descriptive states, not commands:
// English "saved/scheduled", French "enregistrées/planifiées". They still add
// content through their expansions, but must not set the primary action.
function isParticipialForm(raw: string): boolean {
  if (!/^[a-z]+$/.test(raw)) return false
  if (raw.length >= 4 && raw.endsWith('ed')) return true
  if (raw.length >= 5 && (raw.endsWith('ees') || raw.endsWith('es'))) return true
  return false
}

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
  const rawStem = stem(raw)
  const out = new Set([raw])
  // A stem that removes a final "s" from an unknown foreign word (French
  // "pres" -> "pre") must not create a short accidental match such as the
  // generic prefix in "Pre-flight". Keep short stems only for known forms.
  if (rawStem === raw || rawStem.length >= 4 || FORM_TO_EXPANSIONS.has(raw) || FORM_TO_EXPANSIONS.has(rawStem)) {
    out.add(rawStem)
  }
  const cluster = FORM_TO_EXPANSIONS.get(raw)
  if (cluster) for (const word of cluster) out.add(word)
  // Inflected forms (failing -> fail) inherit the cluster of their stem.
  if (rawStem !== raw) {
    const stemCluster = FORM_TO_EXPANSIONS.get(rawStem)
    if (stemCluster) for (const word of stemCluster) out.add(word)
  }
  if (raw.length > 4) {
    for (const suffix of ['owej', 'owym', 'owych', 'ami', 'ach', 'owi', 'ego', 'iej', 'ych', 'ich', 'ie', 'em', 'om', 'ow']) {
      if (raw.endsWith(suffix) && raw.length - suffix.length >= 3) {
        const base = raw.slice(0, -suffix.length)
        out.add(base)
        const stemmedCluster = FORM_TO_EXPANSIONS.get(base)
        if (stemmedCluster) for (const word of stemmedCluster) out.add(word)
        if (!stemmedCluster) {
          for (const ending of ['a', 'i', 'e', 'y', 'o']) {
            const repaired = FORM_TO_EXPANSIONS.get(`${base}${ending}`)
            if (repaired) {
              out.add(`${base}${ending}`)
              for (const word of repaired) out.add(word)
              break
            }
          }
        }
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
  // A tool whose last name part is "report" is a summary tool even when the
  // query noun "report" itself stays content ("daily cost report").
  if (last === 'report' && parts.length > 1) {
    return { family: parts.slice(0, -1).join('_'), action: new Set(['summarize']) }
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
  // read/check ("sprawdź stan"). Schedule is preferred only over a bare
  // run/set: "run automatically every day" schedules, but a concrete action
  // such as "pause scheduled job" or "delete scheduled task" decides first.
  const strong = ordered.find((value) => !['read', 'check', 'status', 'schedule', 'summarize'].includes(value))
  const hasSchedule = ordered.includes('schedule')
  let primary: string | null
  if (strong) primary = hasSchedule && ['run', 'set'].includes(strong) ? 'schedule' : strong
  else if (hasSchedule) primary = 'schedule'
  else if (hasStatusNoun) primary = 'status'
  else primary = ordered.find((value) => value !== 'read') ?? ordered[0] ?? null
  // "resume"/"résume" is both update (resume a paused job) and summarize
  // (French résumer). With usage/call/token/report context it is a summary.
  const summaryContext = terms.some(
    (term) =>
      !term.negated &&
      !['resume', 'resumes', 'resumer', 'resumez'].includes(term.raw) &&
      term.expansions.some((word) =>
        ['usage', 'token', 'tokens', 'call', 'calls', 'tool', 'tools', 'report', 'reports'].includes(word),
      ),
  )
  if (primary === 'update' && ordered.includes('summarize') && summaryContext) primary = 'summarize'
  if (!primary && hasGoalCue) primary = 'set'
  if (hasDetailCue && primary === 'read') primary = 'get'
  return { intents: new Set(ordered), primary, negated }
}

// A quoted command inside a language exercise is text, even when it contains
// an exact operational tool name. Keep specialist discovery in the caller's catalog.
function languageRequest(text: string, command: string): string | null {
  if (!/\s/.test(command)) return null
  const request = text.replace(/^(?:please|prosze|can you|could you|czy mozesz) /, '')
  if (/^(?:(?:can you|could you|czy mozesz)\s+)?(?:translate|przetlumacz(?:yc)?)\s+["'“„]/iu.test(command.replace(/ł/giu, 'l')) ||
      /^(?:translate|przetlumacz(?:yc)?|tlumacz) (?:the |this |a )?(?:word|phrase|sentence|expression|slowo|fraze|zdanie|wyrazenie)\b/.test(request) ||
      /^(?:what is|whats|jaki jest) (?:the )?(?:\w+ )?(?:translation of|odpowiednik slowa)\b/.test(request)) {
    return 'translate translation tlumaczenie'
  }
  if (/^(?:give|find|suggest|podaj|znajdz|what is|whats) (?:me )?(?:a |an |the )?(?:synonym|antonym|another word|synonim|antonim)\b/.test(request)) {
    return /\b(?:antonym|antonim)\b/.test(request)
      ? 'antonym antonim thesaurus dictionary slownik'
      : 'synonym synonim thesaurus dictionary slownik'
  }
  if (/^(?:is|are|czy) .*\b(?:grammatically|gramatycznie|passive voice|active voice|bezosobowe)\b/.test(request)) {
    return 'grammar grammatical gramatyka'
  }
  if (/^(?:tell|write|make up|opowiedz|wymysl) (?:me )?(?:a )?(?:joke|zart|dowcip)\b/.test(request)) {
    return 'joke jokes dowcip zart'
  }
  if (/^(?:what rhymes with|co sie rymuje|(?:find|give|podaj|uloz|znajdz) (?:a )?(?:rhyme|rym))\b/.test(request)) {
    return 'rhyme rhymes rym rymy'
  }
  if (/^(?:explain|what does|wyjasnij|co oznacza) (?:the |znaczenie )?(?:idiom|expression|metaphor|metafora|zwrotu|wyrazenia)\b/.test(request)) {
    return 'dictionary idiom slownik'
  }
  return null
}

// Distinguish the requested operation from the contents of a checkpoint.
// "Verify before restoring" and "restore after verifying" have different heads.
type SnapshotRequest = 'create' | 'restore' | 'verify' | 'list' | 'negated' | 'external'

function snapshotRequest(text: string): SnapshotRequest | null {
  const request = text.replace(/^(?:please|prosze|can you|could you|czy mozesz) /, '')
  const head = request.split(/\b(?:before|after|przed|zanim|po)\b/, 1)[0]!
  if (/^back up (?:my |the )?(?:workspace(?: state)?|memory|knowledge graph|skills)$/.test(head.trim())) return 'create'
  if (!/\b(?:snapshots?|checkpoints?|backups?|migawk\w*|kopi\w+ zapasow\w+|punkt\w* kontroln\w+)\b/.test(head)) return null
  const restore = /^(?:restore|recover|revert|roll back|przywroc|odtworz|cofnij|wczytaj)\b/.test(head)
  // Workspace snapshots cover memory, graph and skills only.
  if (restore && /\b(?:files?|plik\w*|credentials?|passwords?|hasl\w*|database\w*|baz\w* danych|volumes?|disks?|dysk\w*)\b/.test(head)) return 'external'
  // Other resources can have the same title or use a different rollback mechanism.
  if (/\b(?:named|called|nazwie|about|notes?|notatk\w*|plik\w*|files?|database|disk|volume|git|workflow\w*|schedule\w*|cron|jobs?|tasks?|zadani\w*|harmonogram\w*|version\w*|wersj\w*)\b/.test(head)) return null
  if (/^(?:do not|dont|never|nie) (?:restore|recover|przywracaj|przywroc|odtwarzaj)\b/.test(head)) {
    if (/\b(?:list|show|pokaz|wyswietl)\b/.test(head)) return 'list'
    return /\b(?:check|verify|validate|sprawdz|zweryfikuj)\b/.test(head) ? 'verify' : 'negated'
  }
  if (/^(?:list|show|which|wyswietl|pokaz|jakie|ktore)\b/.test(head) ||
      /^(?:check|sprawdz) .*\b(?:available|exist|there are|dostepn\w*|istniej\w*)\b/.test(head)) return 'list'
  if (/^(?:check|verify|validate|sprawdz|zweryfikuj)\b/.test(head) ||
      /^(?:is|czy) .*\b(?:valid|intact|corrupt|poprawn\w*|uszkodzon\w*|spojn\w*)\b/.test(head)) return 'verify'
  if (/^(?:take|create|make|save|utworz|zrob|zapisz|stworz)\b/.test(head)) return 'create'
  if (restore) return 'restore'
  return null
}

function parseQuery(query: string): {
  language: string | null
  snapshot: SnapshotRequest | null
  terms: QueryTerm[]
  normalized: string
  expanded: string[]
  intents: Set<string>
  primaryIntent: string | null
  negatedActions: Set<string>
  asksAboutFailure: boolean
  asksRerun: boolean
  gitPresence: boolean
  asksFeedback: boolean
  asksFeedbackRead: boolean
  asksCapability: boolean
  asksProtocolSurface: boolean
  asksEventWebhookSurface: boolean
  recurringSchedule: boolean
  targetsFailedTests: boolean
} {
  // A file name or search needle is an argument, not a competing domain
  // (e.g. "edit billing.py" does not request the billing tools).
  const command = query.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^(?:please|prosze)\s+/iu, '')
  // Extract a single argument before checking its shape. Quoted paths can
  // contain spaces, and a decimal or a release number alone is not a path.
  const edit = /^(?:edit|modify|patch|edytuj|zmien)\s+(?:(?:the\s+)?file\s+|plik\s+)?(?:([`"'])(.+?)\1|([^\s`"']+))/iu.exec(command)
  const path = edit?.[2] ?? edit?.[3]?.replace(/[.,;:!?]+$/, '') ?? ''
  const editPath = /^(?:[a-z]:[\\/])?[\p{L}\p{N}_. /\\-]*\.[a-z0-9]{1,10}$/iu.test(path) && !/^v?\d+(?:\.\d+)+$/i.test(path)
  const grepText = /^(?:(?:find|search for)\s+files\s+(?:mentioning|containing)|(?:znajdz|wyszukaj)\s+pliki\s+zawierajace)\s+\S/iu
  const commandText = editPath ? 'edit workspace file'
    : grepText.test(command) ? 'grep text in workspace files'
    : normalizeText(query)
  const language = languageRequest(commandText, command)
  const snapshot = language ? null : snapshotRequest(commandText)
  const rawNormalized = snapshot && snapshot !== 'external' && snapshot !== 'negated'
    ? snapshot + ' snapshot' : language ?? commandText
  const normalized = applyPhraseAliases(rawNormalized)
  const terms: QueryTerm[] = []
  const expanded = new Set<string>()
  const tokens = normalized ? normalized.split(' ') : []
  let negatedLeft = 0
  let literalLeft = 0
  let questionTypo = false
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
      // French "pas" negates one following word ("pas cher"); taking two
      // swallowed the destination noun in "pas cher pour Rome".
      negatedLeft = raw === 'pas' ? 1 : 2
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
    if (corrected && raw.length === 4 && QUESTION_WORD_TARGETS.has(corrected) && !QUESTION_WORD_TARGETS.has(raw)) {
      questionTypo = true
    }
    if (corrected && QUESTION_WORD_TARGETS.has(corrected)) continue
    if (corrected) {
      for (const word of FORM_TO_EXPANSIONS.get(corrected) ?? []) {
        if (!expansions.includes(word)) expansions.push(word)
      }
    }
    const actionCanons = new Set<string>()
    if (!isParticipialForm(raw)) {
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
  const intents = new Set(detected.intents)
  let primary = detected.primary
  const normalizedTokens = normalized.split(' ').filter(Boolean)
  const questionFraming = QUESTION_START_WORDS.has(normalizedTokens[0] ?? '') || questionTypo
  const presenceMarker = normalizedTokens.some((word) => ['whether', 'if', 'czy', 'ob', 'si', 'sil', 'чи'].includes(word))
  const hasExpansion = (pattern: RegExp) =>
    terms.some((term) => !term.negated && term.expansions.some((word) => pattern.test(word)))
  const repoMention =
    normalizedTokens.some((word) => /^(?:repo|depot|repositorio|репоз)/u.test(word)) ||
    hasExpansion(/^(?:repo|repository|git|depot|depots|repositorio|репозитор)/u)
  const changeMention =
    normalizedTokens.some((word) =>
      /^(?:change|uncommitted|uncommited|diff|modif|changement|zmian|zmien|anderung|aenderung|cambio|змін|незакоміч|valide|staged|unstaged|untracked)/u.test(word),
    ) ||
    hasExpansion(/^(?:change|changes|uncommitted|diff|modified|staged|unstaged|untracked)/u)
  const uncommittedMarker =
    normalizedTokens.some((word) => /^(?:uncommitted|uncommited|niezatwierdz|unbestatigt|незакоміч)/u.test(word)) ||
    hasExpansion(/^uncommitted$/)
  const commitContext = hasExpansion(/^(?:commit|commits|git|repo|repository)$/)
  const statusCheckMarker = normalizedTokens.some((word) =>
    ['check', 'sprawdz', 'prufe', 'revisa', 'verifie', 'перевір'].includes(word),
  )
  const explicitDiffWord = normalizedTokens.some((word) =>
    ['diff', 'commit', 'commits', 'log', 'branch'].includes(word),
  )
  const asksGitPresence =
    (presenceMarker || (statusCheckMarker && !explicitDiffWord)) &&
    changeMention &&
    (repoMention || uncommittedMarker || commitContext)
  if (asksGitPresence) {
    intents.add('status')
    primary = 'status'
  } else if (questionFraming) {
    const firstContentIdx = terms.findIndex((term) => !term.negated && !term.actionOnly)
    const leadingEnd = firstContentIdx === -1 ? terms.length : firstContentIdx
    let leadingBlocks = false
    for (let index = 0; index < leadingEnd; index += 1) {
      const term = terms[index]!
      if (term.negated) continue
      for (const canon of term.actionCanons) {
        if (LEADING_QUESTION_BLOCKS.has(canon)) leadingBlocks = true
      }
    }
    if (!leadingBlocks) {
      intents.add('list')
      primary = 'list'
    }
  }
  // A time-of-day/time-zone question is a catalog request even when it starts
  // with a non-question word ("si en...", "sais-tu...", "en..."). Mark the
  // question-shaped list intent so the unsupported-topic guard does not drop it
  // just because the city names add several unmatched content words.
  const hasTimeConcept =
    terms.some((term) => !term.negated && TIME_QUESTION_TERMS.has(term.raw)) ||
    TIME_QUESTION_PATTERNS.some((pattern) => pattern.test(rawNormalized))
  const asksCapability = CAPABILITY_QUESTION_PATTERNS.some((pattern) => pattern.test(rawNormalized))
  if (asksCapability) {
    intents.add('list')
    primary = 'list'
  }
  if (hasTimeConcept && !primary) {
    intents.add('list')
    primary = 'list'
  }
  const asksAboutFailure = terms.some(
    (term) =>
      !term.negated &&
      term.expansions.some((word) => FAILURE_WORDS.has(word) || FAILURE_WORDS.has(stem(word))),
  )
  const firstTerm = terms.find((term) => !term.negated)
  const startsWithRun = Boolean(firstTerm && firstTerm.actionCanons.has('run'))
  const explicitRunCommand = terms.some((term, index) => {
    if (term.negated || !term.actionCanons.has('run')) return false
    if (RUN_COMMAND_WORDS.has(term.raw) || RUN_COMMAND_WORDS.has(stem(term.raw))) return true
    if (term.raw !== 'run') return false
    return terms.slice(index + 1).some((next) => !next.negated && next.actionCanons.has('test'))
  })
  const asksRerun =
    startsWithRun ||
    explicitRunCommand ||
    terms.some(
      (term) =>
        !term.negated &&
        (RERUN_WORDS.has(term.raw) ||
          RERUN_WORDS.has(stem(term.raw)) ||
          term.expansions.some((word) => RERUN_WORDS.has(word))),
    )
  const asksFeedback = terms.some(
    (term) => !term.negated && term.expansions.some((word) => word === 'feedback'),
  )
  const feedbackSubmitCue =
    /\b(?:bug|bugs|missing|feature|features|fehlende\w*|brakuj\w*|fallo|fallos|fehler|erreurs?|errors?|помилк[а-яіїєґ]*)\b/.test(rawNormalized) ||
    /\breport\b[^]*\b(?:agent|team|maintainers?|support)\b/.test(rawNormalized)
  const asksFeedbackRead =
    asksFeedback &&
    (intents.has('read') || intents.has('list') || intents.has('get')) &&
    !intents.has('send') &&
    !feedbackSubmitCue
  // R106: server discovery, Server Card, AI Catalog, MCP event surfaces and
  // event webhook subscription/delivery/replay requests have no catalog tool.
  // They are protocol endpoints or console surfaces, not ordinary tasks.
  const asksProtocolSurface = PROTOCOL_SURFACE_PATTERNS.some((pattern) => pattern.test(rawNormalized))
  const asksEventWebhookSurface =
    EVENT_WEBHOOK_TERM_PATTERN.test(rawNormalized) &&
    EVENT_WEBHOOK_SURFACE_PATTERN.test(rawNormalized)
  if (asksFeedback && !primary) {
    intents.add('list')
    primary = 'list'
  }
  const recurringSchedule = terms.some((term) => !term.negated && term.raw === 'cron')
  const targetsFailedTests =
    /\bonly\b[^]*\btests?\b[^]*\b(?:failed|faild|failing)\b/.test(rawNormalized) ||
    /\btests?\s+that\s+(?:failed|faild|fail)\b/.test(rawNormalized) ||
    /\b(?:failed|faild)\s+tests?\b/.test(rawNormalized) ||
    /\bnieudn\w*\s+test\w*/.test(rawNormalized) ||
    /\btylko\b[^]*\bnieudn\w*/.test(rawNormalized) ||
    /\bnur\b[^]*\b(?:fehlgeschlagen\w*)\s+test\w*/.test(rawNormalized) ||
    /\bsolo\b[^]*\btest\w*[^]*\bfall\w*/.test(rawNormalized) ||
    /\bseulement\b[^]*\btests?\b[^]*\b(?:echoue|echoues|rate)\w*/.test(rawNormalized) ||
    /(?<![\p{L}])лише\b[^]*\bневдал\w*\s+тест\w*/u.test(rawNormalized)
  return {
    terms,
    language,
    snapshot,
    normalized,
    expanded: [...expanded].sort(),
    intents,
    primaryIntent: primary,
    negatedActions: detected.negated,
    asksAboutFailure,
    asksRerun,
    gitPresence: asksGitPresence,
    asksFeedback,
    asksFeedbackRead,
    asksCapability,
    asksProtocolSurface,
    asksEventWebhookSurface,
    recurringSchedule,
    targetsFailedTests,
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

let usageClusterIds: Map<string, string> | null = null

function usageClusterId(word: string): string | null {
  if (!usageClusterIds) {
    usageClusterIds = new Map()
    SYNONYM_CLUSTERS.forEach((cluster, index) => {
      for (const entry of cluster) {
        const normalized = normalizeText(entry)
        if (normalized && !usageClusterIds!.has(normalized)) usageClusterIds!.set(normalized, `c${index}`)
      }
    })
  }
  return usageClusterIds.get(normalizeText(word)) ?? null
}

/**
 * R54: class of a search query, built from its action intent and the synonym
 * clusters of its content words. Paraphrases and different languages that ask
 * for the same thing share one class. No query id, exact query text or tool
 * name is part of the key.
 */
export function usageQueryClass(query: string): string {
  const parsed = parseQueryCached(query)
  const parts = new Set<string>()
  for (const term of parsed.terms) {
    if (term.negated || term.actionOnly) continue
    const raw = term.corrected ?? term.raw
    const key = usageClusterId(raw) ?? usageClusterId(term.raw) ?? normalizeText(raw)
    if (key) parts.add(key)
  }
  const intent = parsed.primaryIntent ?? 'none'
  return `${intent}:${[...parts].sort().slice(0, 6).join('+') || 'general'}`
}

interface IndexedTool {
  entry: SearchableTool
  nameTokens: Set<string>
  titleTokens: Set<string>
  descTokens: Set<string>
  groupTokens: Set<string>
  paramTokens: Set<string>
  allTokens: Set<string>
  nameHeadTokens: Set<string>
  namePrefixTokens: Set<string>
  finalNameToken: string
  finalNameStem: string
  versioned: boolean
  family: string
  prefixFamily: string
  action: Set<string>
  namePhrase: string
  compactName: string
}

function tokensOf(text: string): Set<string> {
  return new Set(rawTokens(text).flatMap((token) => [token, stem(token)]))
}

/**
 * Ranking reads only the opening of a description, which says what the tool
 * does. The details after it name things other tools own: counting them in full
 * dropped top-1 on the 508 measurement queries from 0.995 to 0.983.
 */
const DESCRIPTION_OPENING_CHARS = 28

function indexTool(entry: SearchableTool): IndexedTool {
  const nameTokens = new Set(entry.name.toLowerCase().split('_').flatMap((token) => [token, stem(token)]))
  const titleTokens = tokensOf(entry.title)
  // Drop generated guidance after the purpose sentence ("When to use: ...",
  // "Returns: ...", "Side effects: ..."). That boilerplate repeats other tool
  // names and generic words (write, state, data) and adds ranking noise.
  const purposeDescription = (entry.description || '')
    .split(/\b(?:When to use:|Returns:|Side effects:)/i)[0]!
    .trim()
  const opening = purposeDescription.length > DESCRIPTION_OPENING_CHARS
    ? purposeDescription.slice(0, DESCRIPTION_OPENING_CHARS).replace(/\S*$/, '')
    : purposeDescription
  const descTokens = tokensOf(opening)
  const groupTokens = new Set(entry.group.toLowerCase().split('_').flatMap((token) => [token, stem(token)]))
  const props =
    entry.inputSchema && typeof entry.inputSchema === 'object' && entry.inputSchema.properties && typeof entry.inputSchema.properties === 'object' && !Array.isArray(entry.inputSchema.properties)
      ? Object.keys(entry.inputSchema.properties as Record<string, unknown>)
      : []
  const paramTokens = new Set([...props.map((prop) => prop.toLowerCase()), ...props.flatMap((prop) => prop.toLowerCase().split('_'))])
  const partsWithoutVersion = namePartsWithoutVersion(entry.name)
  const finalNameToken = partsWithoutVersion[partsWithoutVersion.length - 1] ?? ''
  const namePrefixTokens = new Set(
    partsWithoutVersion
      .slice(0, -1)
      .flatMap((token) => [token, stem(token)]),
  )
  const head = partsWithoutVersion[0] ?? ''
  const nameHeadTokens = new Set(head ? [head, stem(head)] : [])
  const { family, action } = toolFamilyAndAction(entry.name)
  const prefixFamily = partsWithoutVersion.slice(0, -1).join('_') || family
  return {
    entry,
    nameTokens,
    titleTokens,
    descTokens,
    groupTokens,
    paramTokens,
    allTokens: new Set([...nameTokens, ...titleTokens, ...descTokens, ...groupTokens, ...paramTokens]),
    nameHeadTokens,
    namePrefixTokens,
    finalNameToken,
    finalNameStem: stem(finalNameToken),
    versioned: /_v\d+$/i.test(entry.name),
    family,
    prefixFamily,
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
  direct: boolean
  baseWeight: number
}

interface PreparedTerm {
  raw: string
  negated: boolean
  actionOnly: boolean
  actionCanons: Set<string>
  expansions: PreparedExpansion[]
}

interface PreparedQuery {
  terms: PreparedTerm[]
  normalized: string
  primaryIntent: string | null
  asksAboutFailure: boolean
  asksRerun: boolean
  gitPresence: boolean
  asksFeedback: boolean
  asksCapability: boolean
  recurringSchedule: boolean
  targetsFailedTests: boolean
  firstContentIndex: number
  expandedWords: Set<string>
}

function prepareTerms(terms: QueryTerm[], idf: Map<string, number>): PreparedTerm[] {
  return terms.map((term) => ({
    raw: term.raw,
    negated: term.negated,
    actionOnly: term.actionOnly,
    actionCanons: term.actionCanons,
    expansions: term.expansions.map((expanded) => {
      const rawStem = stem(expanded)
      const skipShortStem =
        expanded === term.raw &&
        rawStem !== expanded &&
        rawStem.length < 4 &&
        !FORM_TO_EXPANSIONS.has(expanded) &&
        !FORM_TO_EXPANSIONS.has(rawStem)
      const stemmed = skipShortStem ? expanded : rawStem
      const isAction = actionCanonOfToken(expanded).size > 0
      return {
        expanded,
        stemmed,
        isAction,
        declarable: isAction && term.actionCanons.size > 0,
        direct: expanded === term.raw || expanded === stem(term.raw),
        // Action words are generic; their IDF must not decide between two
        // verbs (`add` vs `remove`), the action intent does that.
        baseWeight: isAction ? 0.25 : (idf.get(stemmed) ?? 1),
      }
    }),
  }))
}

interface CatalogState {
  byName: Map<string, IndexedTool>
  candidates: IndexedTool[]
  idf: Map<string, number>
  familyActions: Map<string, Set<string>>
}

const EXACT_NAME_SCORE = 140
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
  const state = { candidates, idf, familyActions, byName: new Map(candidates.map(tool => [tool.entry.name, tool])) }
  byGroup.set(key, state)
  return state
}

// Generic list/history words describe the shape of a result, not its domain.
// They can still match a tool name, but at title weight instead of full name
// weight, so a domain word (deploy, test, git) decides between candidates.
const GENERIC_HISTORY_TERMS = new Set(
  'history historia historie historii recent ostatni ostatnie ostatniego ostatnich ostatnim ostatnia last latest'.split(' '),
)
// Action groups whose words are also domain nouns ("testy" = tests, "run
// tests"). They rank as a command intent and as content when they match a tool
// name or title, so a short request with no other domain word still finds the
// test tools instead of returning no match.
const DOMAIN_ACTION_CANONS = new Set(['test', 'schedule', 'remember', 'deploy'])
// Generic hypernyms appear in many unrelated tool names. They still match
// their own tools, but get ordinary content weight instead of the strong
// head-of-name bonus, so a specific object word (`screenshot`, `diff`) wins.
// i18n-data: generic hypernyms used only for query matching.
const GENERIC_HEAD_TERMS = new Set(
  'page pages web www site strona strony strone pagina paginas pagina pagina'.split(' '),
)
// i18n-data-end
// Failure wording asks for a failure report unless the user explicitly asks to
// rerun or repeat something. Read-only tools then beat destructive rerun/run
// tools even when the query also mentions a test run.
// i18n-data: failure and rerun vocabulary used only for query matching.
const FAILURE_WORDS = new Set(
  'fail failed failing failure failures error errors blad bladem bledem bledy bledow nieudane nieudany nieudanych nieudanego fehlgeschlagen fehler echoue echouer echouent echoues echec echecs erreur erreurs tombe tombes tomber tombent errores fallo falla fallos fallaron cayeron caido caida caidos caidas broke broken rot roter rotes wysypalo wysypal wysypala padl padla padlo padly провалилися провалився провалилась провалилося провалено провалені провалений провалена провалене збій збої'.split(' '),
)
// R80: explicit imperative run-command forms used only to distinguish a request
// to run tests ("lance les tests", "запусти тести") from a failure report.
// i18n-data: run-command vocabulary used for query matching only.
const RUN_COMMAND_WORDS = new Set(
  'executes execute start launches launch uruchom uruchomcie wykonaj wykonajcie uruchamiaj odpal odpalcie ausfuhren ausfuhre starten starte lass laufen laufenlassen executer execute executer lancer lance lancez demarrer demarre demarrez ejecutar ejecuta ejecutan lanzar lanza iniciar inicia corre correr запустити запусти запустіть виконати виконай виконайте'.split(' '),
)
// General everyday weather concepts in six console languages. A weather
// question has no covered catalog tool; this guard keeps time/schedule words
// such as "tomorrow morning"/"mañana" from turning it into a cron request.
// i18n-data: weather stems used only for no-tool detection.
const WEATHER_STEMS = [
  'weather', 'temperatur', 'rain', 'snow', 'sunn', 'windy',
  'pogod', 'deszcz', 'snieg', 'slonc', 'wiatr',
  'wetter', 'regen', 'schnee', 'sonnig',
  'clima', 'lluvia', 'llov', 'niev', 'solead', 'viento',
  'meteo', 'pluie', 'neige', 'soleil', 'vent',
  'погод', 'температур', 'дощ', 'сніг', 'соняч', 'вітер',
]
// A forecast needs a domain. Bare forecasts still use the weather guard.
// i18n-data: forecast and financial terms in the console languages.
const FORECAST_STEMS = ['forecast', 'prognoz', 'vorhersag', 'prognos', 'pronostic', 'prevision', 'прогноз']
const BUDGET_STEMS = ['budget', 'budzet', 'presupuest', 'бюджет']
const COST_STEMS = ['cost', 'koszt', 'kosten', 'cout', 'витрат', 'вартіст']
const TOOL_OPERATION_CANONS = new Set(['set', 'update', 'delete', 'remember', 'run', 'test', 'send', 'deploy', 'schedule'])
// A weather request can use a mounted weather service.
// i18n-data: weather-domain token stems used only for no-tool detection.
const WEATHER_TOOL_STEMS = ['weather', 'wetter', 'meteo', 'clima', 'погод', 'pogod']
// Explicit time-of-day/time-zone question nouns used only to mark a catalog
// time question. Generic words such as "time" or "hour(s)" and the Ukrainian
// duration genitive "годин" do not trigger it.
// i18n-data: time-question nouns used for query matching only.
const TIME_QUESTION_TERMS = new Set([
  'godzina', 'godzine', 'godzinie', 'godziny',
  'uhr', 'stunde', 'stunden', 'spat', 'spaet', 'zeit', 'zeiten',
  'hora', 'horas', 'heure', 'heures',
  'година', 'години', 'годині', 'годину',
])
const RERUN_WORDS = new Set(
  'rerun reruns ponownie again retry retries powtorz powtorzyc wiederholen repetir reintentar encore'.split(' '),
)
// R84: general patterns for time questions in context sentences, capability
// questions about the MCP server, and recurring reminder creation.
// i18n-data: question patterns used only for query matching.
const TIME_QUESTION_PATTERNS = [/\bwhat\s+time\s+is\s+it\b/]
const CAPABILITY_QUESTION_PATTERNS = [
  /\bwhat can (?:this |the )?(?:mcp )?server do\b/,
  /\bco (?:ten )?(?:serwer mcp )?potrafi\b/,
  /\bwelche (?:aufgaben|fahigkeiten|funktionen) kann (?:dieser )?(?:mcp )?server\b/,
  /\bque puede hacer (?:este )?(?:servidor mcp|servidor)\b/,
  /\bque peut faire (?:ce )?(?:serveur mcp|serveur)\b/,
  /(?:^| )(?:які (?:можливості|функції)|що (?:вміє|може робити)) (?:це[ий] )?(?:mcp[ -])?сервер/,
]
// R106: explicit MCP protocol-surface documents and event surfaces. Generic
// "MCP server" wording (capability questions, bridge servers) is not matched;
// only the surface names themselves and the event type/stream/delivery wording.
// i18n-data: protocol-surface nouns used only for no-tool detection.
const PROTOCOL_SURFACE_PATTERNS = [
  /\bserver[ -]?card\b/,
  /\bserverkarte\b/,
  /\bkart[a-z]*\s+serwera\b/,
  /\btarjeta\s+del\s+servidor\b/,
  /\bcarte\s+du\s+serveur\b/,
  /картк[а-яіїєґ]*\s+(?:mcp[ -]*)?сервер[а-яіїєґ]*/u,
  /\b(?:ai|ki)[ -]?catalog\b/,
  /\bkatalog\s+(?:ai|ki)\b/,
  /\b(?:catalogo|catalogue)\s+(?:ai|ki|ia)\b/,
  /каталог\s+(?:ai|ші)/u,
  /\bserver\s*\/\s*discover\b/,
  /\bserver[ -]+discover\b/,
  /\bodkrywania\s+serwera\b/,
  /\b(?:decouverte|descubrimiento|erkennung)\s+(?:du\s+|del\s+|des\s+)?(?:serveur|servidor|servers?)\b/,
  /(?:відкриття|виявлення)\s+(?:mcp[ -]*)?сервер[а-яіїєґ]*/u,
  /\bevent\s+types?\b/,
  /\btypes?\s+(?:of\s+)?events?\b/,
  /\b(?:delivery\s+modes?|zustellmodi|modes?\s+de\s+livraison|modos?\s+de\s+entrega|tryby\s+dostawy)\b/,
  /\bevent[ -]?stream\b/,
  /\b(?:ereignis[ -]?stream|fluss\s+der\s+ereignisse)\b/,
  /\bstream\s+(?:of\s+)?events?\b/,
  /\b(?:flux|flujo|strumien)\s+(?:d['’]?|de\s+|des\s+)?(?:evenements?|eventos?|zdarzen)\b/,
  /(?:потік|стрім)\s+(?:mcp[ -]*)?подій/u,
]
// R106: event webhook subscriptions, delivery logs and replay are MCP event
// surfaces; automation webhook CRUD requests do not use these words.
// i18n-data: webhook-surface nouns used only for no-tool detection.
const EVENT_WEBHOOK_TERM_PATTERN = /webhook[а-яіїєґa-z]*|вебхук[а-яіїєґ]*/u
const EVENT_WEBHOOK_SURFACE_PATTERN = new RegExp(
  [
    '(?:un)?subscrib[a-z]*|subscriptions?',
    'subskrypc[a-z]*|zasubskrybuj[a-z]*|wypisz sie',
    'abonn[a-z]*|abonnement[a-z]*',
    'suscrib[a-z]*|suscripcion[a-z]*|suscripciones',
    'підпис[а-яіїєґ]*|підписа[а-яіїєґ]*',
    'deliver(?:y|ies)|replay[s]?|replayed',
    'livraison[s]?|rejou[a-z]*',
    'zustellung[a-z]*|lieferung[a-z]*|wiedergabe',
    'entrega[s]?|reproduci[a-z]*|repetir|reenviar',
    'dostaw[a-z]*|dostarczen[a-z]*|odtworz[a-z]*',
    'доставк[а-яіїєґ]*|доставок|відтвор[а-яіїєґ]*|повтор[а-яіїєґ]*',
  ].join('|'),
)
// i18n-data-end
const READ_ONLY_DESCRIPTION = /Side effects:\s*read-only/i

function scoreTool(
  tool: IndexedTool,
  query: PreparedQuery,
  context: { familyMatchesIntent?: boolean; negatedOnly?: Set<string>; statusFamilySibling?: boolean } = {},
  trace?: ScoreTrace,
): { score: number; matched: number; contentMatched: number; strongContentMatched: boolean; strongContentCount: number } {
  let score = 0
  let matched = 0
  let contentMatched = 0
  let strongContentMatched = false
  let strongContentCount = 0
  let actionBest = 0
  const finalNameToken = tool.finalNameToken
  const finalNameStem = tool.finalNameStem
  let firstContentNameMatch = false
  let agreesPrimary = false
  let actionTitleScore = 0
  let scheduleHits = 0
  for (let termIndex = 0; termIndex < query.terms.length; termIndex += 1) {
    const term = query.terms[termIndex]!
    // A negated term is not a request for that thing ("nie listę", "nie
    // uruchamiaj", "a nie końcowe rozliczenie"), so it adds no score.
    if (term.negated) continue
    const domainAction = term.actionOnly && [...term.actionCanons].some((canon) => DOMAIN_ACTION_CANONS.has(canon))
    let best = 0
    let bestForAction = 0
    let bestField: ToolSearchReasonField = 'params'
    let bestIsAction = false
    let weakTitleBest = 0
    let groupMatch = false
    let contentMatchedHere = false
    let strongContentHere = false
    for (const expansion of term.expansions) {
      const { expanded, stemmed, isAction, declarable, direct, baseWeight } = expansion
      const isDeclaredAction =
        declarable &&
        (expanded === finalNameToken ||
          stemmed === finalNameToken ||
          expanded === finalNameStem ||
          stemmed === finalNameStem)
      const isPrefixAction =
        isAction &&
        (tool.namePrefixTokens.has(expanded) || tool.namePrefixTokens.has(stemmed))
      // A direct action word in the request (`add` in `task_add`) is stronger
      // than a synonym expansion (`set` in `set budget`).
      const weight = isDeclaredAction
        ? direct
          ? 0.6
          : 0.4
        : isPrefixAction
          ? tool.nameHeadTokens.has(expanded) || tool.nameHeadTokens.has(stemmed)
            ? 0.85
            : 0.65
          : baseWeight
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
      const nameMatch = tool.nameTokens.has(expanded) || tool.nameTokens.has(stemmed)
      const headMatch = tool.nameHeadTokens.has(expanded) || tool.nameHeadTokens.has(stemmed)
      const genericHistory = GENERIC_HISTORY_TERMS.has(expanded) || GENERIC_HISTORY_TERMS.has(stemmed)
      const nameScore =
        nameMatch
          ? genericHistory
            ? 7
            : !isAction || isDeclaredAction || isPrefixAction
              ? headMatch && !isAction && !GENERIC_HEAD_TERMS.has(expanded) && !GENERIC_HEAD_TERMS.has(stemmed)
                ? 28
                : 16
              : 0
          : 0
      const titleScore = tool.titleTokens.has(expanded) || tool.titleTokens.has(stemmed) ? (genericHistory ? 3.5 : 7) : 0
      const descScore = tool.descTokens.has(expanded) || tool.descTokens.has(stemmed) ? 5 : 0
      const paramScore = tool.paramTokens.has(expanded) || tool.paramTokens.has(stemmed) ? 1 : 0
      const raw = Math.max(nameScore, titleScore, descScore, groupHit * 3.5, paramScore)
      // A parameter-only hit (raw 1) is a weak clue and must not alone make a
      // confident match; a name or title hit is a strong content signal.
      const expansionDomainAction = isAction && [...actionCanonOfToken(expanded)].some((canon) => DOMAIN_ACTION_CANONS.has(canon))
      if (raw >= 3.5 && ((!isAction && !term.actionOnly) || ((domainAction || expansionDomainAction) && raw >= 7 && (nameScore > 0 || titleScore > 0 || descScore > 0)))) {
        contentMatchedHere = true
        if (raw >= 7) {
          strongContentMatched = true
          strongContentHere = true
        }
      }
      // An explicit scheduling command (schedule/zaplanuj/daily) is itself a
      // domain signal for a scheduler tool whose name or title matches it.
      if (query.primaryIntent === 'schedule' && raw >= 7 && (nameScore > 0 || titleScore > 0)) {
        contentMatchedHere = true
        strongContentMatched = true
      }
      const scaled = raw * weight
      if (scaled > best) {
        best = scaled
        bestIsAction = isAction || isDeclaredAction
        if (nameScore > 0 && nameScore >= titleScore && nameScore >= descScore && nameScore >= groupHit * 3.5 && nameScore >= paramScore) bestField = 'name'
        else if (titleScore > 0 && titleScore >= descScore && titleScore >= groupHit * 3.5 && titleScore >= paramScore) bestField = 'title'
        else if (descScore > 0 && descScore >= groupHit * 3.5 && descScore >= paramScore) bestField = 'description'
        else if (groupHit > 0 && groupHit * 3.5 >= paramScore) bestField = 'group'
        else bestField = 'params'
      }
      if (nameScore > 0 || isDeclaredAction || isPrefixAction) {
        if (scaled > bestForAction) bestForAction = scaled
      }
      if (term.actionOnly && !domainAction && nameScore === 0 && titleScore > 0) {
        const weak = titleScore * (isAction ? baseWeight : weight)
        if (weak > weakTitleBest) weakTitleBest = weak
      }
      if (termIndex === query.firstContentIndex && nameScore > 0 && contentMatchedHere) firstContentNameMatch = true
    }
    if (strongContentHere) strongContentCount += 1
    if (best > 0) {
      if (term.actionOnly && !domainAction) {
        // Command words are scaffolding: they only contribute when they match
        // the tool name or its declared action, not a generic `List ...` title.
        // A title-only verb match is a weak clue (helps `Show ...` titles break
        // ties between siblings) and adds no matched-word baseline.
        if (bestForAction > 0) {
          actionBest = Math.max(actionBest, bestForAction + (groupMatch ? 6 : 0))
          trace?.terms.push({ term: term.raw, field: bestField, points: round(bestForAction + (groupMatch ? 6 : 0)), action: true })
        } else if (weakTitleBest > 0) {
          trace?.terms.push({ term: term.raw, field: 'title', points: round(weakTitleBest), action: true })
        }
        actionTitleScore += weakTitleBest
      } else {
        matched += 1
        if (contentMatchedHere) contentMatched += 1
        score += best
        if (groupMatch) score += 6
        trace?.terms.push({ term: term.raw, field: bestField, points: round(best + (groupMatch ? 6 : 0)), action: bestIsAction || term.actionOnly })
      }
      if (term.actionCanons.has('schedule')) scheduleHits += 1
    }
  }
  if (actionBest > 0) score += actionBest
  score += actionTitleScore
  score += matched * 3
  if (trace && matched > 0) trace.events.push({ kind: 'word_bonus', op: 'add', value: matched * 3 })

  // Action intent: prefer the tool whose verb answers the question and demote
  // near-duplicate siblings (e.g. pr_checks vs pr_status for "sprawdź status").
  const primary = query.primaryIntent ?? null
  const compatible = primary ? (INTENT_COMPAT[primary] ?? new Set([primary])) : null
  const action = tool.action
  let actionMatchesIntent = false
  if (primary && compatible && action.size > 0) {
    for (const value of action) if (compatible.has(value)) actionMatchesIntent = true
  }
  if (trace) trace.actionMatched = actionMatchesIntent
  // A generic read wrapper (show/display/print/pokaż) does not choose an
  // action by itself; the domain content decides. A generic check verb
  // (check/sprawdź) is also a weaker wrapper than a specific command.
  if (primary && primary !== 'read' && compatible) {
    if (action.size > 0) {
      let agrees = false
      for (const value of action) if (compatible.has(value)) agrees = true
      if (agrees) {
        agreesPrimary = true
        const factor =
          primary === 'check'
            ? 1.1
            : primary === 'get'
              ? 1.5
              : primary === 'status'
                ? query.gitPresence
                  ? 2.2
                  : 1.8
                : primary === 'summarize'
                  ? 1.5
                  : primary === 'schedule'
                    ? 1.6
                    : 1.35
        score *= factor
        trace?.events.push({ kind: 'action_match', op: 'multiply', value: factor })
      } else if (context.familyMatchesIntent) {
        const toolIsRead = [...action].some((value) => READ_ACTIONS.has(value))
        const primaryIsRead = READ_ACTIONS.has(primary)
        const factor = primary === 'status' && query.gitPresence ? 0.55 : primaryIsRead && toolIsRead ? 0.8 : 0.7
        score *= factor
        trace?.events.push({
          kind: primary === 'status' && query.gitPresence ? 'status_sibling' : primaryIsRead && toolIsRead ? 'family_read' : 'family_fallback',
          op: 'multiply',
          value: factor,
        })
      } else if ((primary === 'get' || primary === 'search' || primary === 'list') && [...action].some((value) => READ_ACTIONS.has(value))) {
        // A specific retrieval verb should prefer a tool whose declared action
        // matches it over another retrieval tool that only shares incidental
        // words (for example symbol_search for "read config file").
        score *= 0.85
        trace?.events.push({ kind: 'read_fallback', op: 'multiply', value: 0.85 })
      }
      const negatedOnly = context.negatedOnly
      if (!agrees && negatedOnly && negatedOnly.size > 0) {
        let isNegated = false
        for (const value of action) if (negatedOnly.has(value)) isNegated = true
        if (isNegated) {
          score *= 0.55
          trace?.events.push({ kind: 'negated_action', op: 'multiply', value: 0.55 })
        }
      }
    }
  }
  // A repository presence/status question prefers a tool whose declared action
  // is status and demotes its prefix-family siblings (diff/commit/log/etc.),
  // even when those siblings end in a verb outside the query intent table.
  if (query.gitPresence && context.statusFamilySibling) {
    score *= 0.55
    trace?.events.push({ kind: 'status_sibling', op: 'multiply', value: 0.55 })
  }
  // A plain display request ("show me the saved notes") asks to list when the
  // query has no search verb; keep a small edge for list tools over search.
  if (primary === 'read' && action.has('list') && !query.terms.some((term) => !term.negated && term.actionCanons.has('search'))) {
    score *= 1.03
  }

  // Scheduling objective: a query that explicitly schedules something should
  // prefer tools that match the scheduling vocabulary over tools that only
  // match a reminder, task or report noun. This also applies to list/read
  // requests ("list scheduled jobs"), not only mutation commands.
  if (
    scheduleHits > 0 &&
    ['schedule', 'update', 'delete', 'run', 'list', 'get', 'read', 'search', 'status'].includes(primary ?? '')
  ) {
    const factor =
      primary === 'schedule'
        ? 1 + Math.min(0.45, 0.2 * scheduleHits)
        : 1 + Math.min(0.8, 0.45 * scheduleHits)
    score *= factor
    trace?.events.push({ kind: 'schedule_boost', op: 'multiply', value: factor })
  }

  // For information-retrieval requests, a tool that matches the requested
  // action AND several name/title content concepts is a better fit than a tool
  // matching one broad concept in its description (e.g. workspace file tools
  // over a memory note for "notes file", or the RAG knowledge base over
  // memory for "knowledge base ... notes"). Description-only matches do not
  // count here. Cap the bonus at two extra concepts.
  if ((primary === 'read' || primary === 'search' || primary === 'get' || primary === 'set' || primary === 'summarize') && (actionMatchesIntent || (primary === 'set' && action.size === 0)) && strongContentCount > 1) {
    const factor = 1 + (primary === 'search' ? 0.3 : 0.22) * Math.min(strongContentCount - 1, 2)
    score *= factor
    trace?.events.push({ kind: 'multi_content', op: 'multiply', value: factor })
  }

  // Action-object binding: in an imperative request the direct object of the
  // action verb ("add a task ... budget", "leg ... aufgabe an budget prüfen")
  // belongs to the tool whose name matches both that first object and the
  // declared action. A later purpose-clause noun must not steal the match.
  if (firstContentNameMatch && primary === 'set' && (agreesPrimary || action.size === 0)) {
    score *= 1.8
    trace?.events.push({ kind: 'name_binding', op: 'multiply', value: 1.8 })
  }

  // A first word that directly names the tool's final domain/action token
  // (an unlisted imperative verb such as "commit ...") breaks ties for tools
  // that match content but have no action intent in the lexicon yet.
  const firstToken = query.normalized.split(' ')[0] ?? ''
  if (
    primary === null &&
    contentMatched > 0 &&
    firstToken &&
    (tool.finalNameToken === firstToken ||
      tool.finalNameStem === firstToken ||
      tool.finalNameToken === stem(firstToken))
  ) {
    score *= 1.2
    trace?.events.push({ kind: 'first_token', op: 'multiply', value: 1.2 })
  }

  // Versioned near-duplicate copies (`*_v2`) are a stress copy of a canonical
  // tool: keep them searchable, but do not let a copy outrank its base tool.
  // A tool whose name has a distinctive domain word that the query never
  // mentions (dojo in dojo_schedule_create, plans/orchestrator in
  // orchestrator_list_task_plans) is a domain-bound variant; a generic cron or
  // task_list answer should beat it when every other word agrees.
  let unmatchedNameParts = 0
  const nameParts = namePartsWithoutVersion(tool.entry.name)
  for (const part of nameParts) {
    if (part === finalNameToken && tool.action.size > 0) continue
    if (query.expandedWords.has(part) || query.expandedWords.has(stem(part))) continue
    unmatchedNameParts += 1
  }
  if (unmatchedNameParts > 0) {
    const factor = Math.max(0.75, 1 - 0.08 * unmatchedNameParts)
    score *= factor
    trace?.events.push({ kind: 'unmatched_name', op: 'multiply', value: factor })
  }

  if (tool.versioned) {
    score *= 0.5
    trace?.events.push({ kind: 'versioned_copy', op: 'multiply', value: 0.5 })
  }

  // Literal tool name in the query is the strongest signal.
  const namePhrase = tool.namePhrase
  if (query.normalized === namePhrase) {
    score += EXACT_NAME_SCORE
    trace?.events.push({ kind: 'exact_name', op: 'add', value: EXACT_NAME_SCORE })
  } else if (` ${query.normalized} `.includes(` ${namePhrase} `)) {
    score += 100
    trace?.events.push({ kind: 'exact_name', op: 'add', value: 100 })
  } else {
    const compact = query.normalized.replace(/\s+/g, '')
    if (compact && (compact === tool.compactName || query.normalized === tool.entry.name)) {
      score += 60
      trace?.events.push({ kind: 'exact_name', op: 'add', value: 60 })
    }
  }
  return { score, matched, contentMatched, strongContentMatched, strongContentCount }
}

// R345: a match clearly below the leader is not useful just to fill the
// requested limit. The cutoff is relative to the leader score, never keyed on
// text, query ids or tool names.
export const RELATIVE_MATCH_CUTOFF = 0.75

export function isWeakRelativeMatch(score: number, leaderScore: number): boolean {
  return leaderScore > 0 && score < leaderScore * RELATIVE_MATCH_CUTOFF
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

function renderCompactHit(tool: IndexedTool): ToolSearchHit {
  const entry = tool.entry
  const whenToUse = entry.source === 'upstream' ? entry.whenToUse : whenToUseFor(entry)
  return {
    name: entry.name,
    description: oneSentence(entry.title || entry.description || entry.name),
    ...(whenToUse ? { whenToUse } : {}),
  }
}

function emptyResult(query: string): ToolSearchResult {
  const nearest = nearestCapability(query)
  const detail = nearest.status === 'none'
    ? `Missing: ${nearest.missing ?? nearest.limitation}`
    : nearest.missing
      ? `Nearest category: ${nearest.category} (${nearest.id}); missing: ${nearest.missing}`
      : `Nearest category: ${nearest.category} (${nearest.id}); limit: ${nearest.limitation}`
  return {
    query,
    count: 0,
    matches: [],
    missing: `No tool matches this request. ${detail}`,
    nearestCategory: { id: nearest.id, category: nearest.category, tools: nearest.tools.slice(0, 5) },
  }
}

export function searchToolCatalog(
  entries: SearchableTool[],
  options: {
    query: string
    group?: string | null
    limit?: number
    /** R54: optional usage-learning boost and gateway pinned list. */
    usage?: UsageRankingProvider | null
    /** Only offline comparisons should opt out of protecting the strongest semantic match. */
    protectLeader?: boolean
    /** Local measurement only. Never include discarded tools in the MCP payload. */
    onCutoff?: (trace: SearchCutoffTrace) => void
    /** R65: attach the read-only score trace to each hit; default output is unchanged. */
    explain?: boolean
  },
): ToolSearchResult {
  const limit = Math.min(Math.max(options.limit ?? 8, 1), 8)
  const groupFilter = options.group ? options.group.trim().toLowerCase().replace(/^bridge$/, 'mcp_bridge') : null
  const { candidates: available, idf, familyActions, byName: toolsByName } = getCatalogState(entries, groupFilter)
  // Resolve a whole identifier against the scoped catalog before interpreting
  // its components as natural language. Never extract names from a sentence.
  const text = options.query.trim()
  const identifier = /^([`"'])([\w.-]+)\1$/.exec(text)?.[2] ?? text
  const isIdentifier = /^[\w.-]+$/.test(identifier)
  const exact = isIdentifier ? toolsByName.get(identifier) : undefined
  if (exact) {
    const hit = renderCompactHit(exact)
    const score = EXACT_NAME_SCORE
    if (options.explain) hit.explanation = {
      score, actionIntent: null, actionMatched: false, terms: [],
      events: [{ kind: 'exact_name', op: 'add', value: score }],
    }
    options.onCutoff?.({ threshold: score * RELATIVE_MATCH_CUTOFF, candidates: [{ name: identifier, score, kept: true }] })
    return { query: options.query, matches: [hit], count: 1, missing: null, nearestCategory: null }
  }
  if (isIdentifier && groupFilter && entries.some(entry => entry.name === identifier)) {
    return { ...emptyResult(options.query), nearestCategory: null }
  }
  const query = parseQueryCached(options.query)
  if (query.snapshot === 'negated') return emptyResult(options.query)
  const languageTerms = query.language?.split(' ')
  let candidates = available
  if (languageTerms) {
    candidates = available.filter(tool => languageTerms.some(term => tool.nameTokens.has(term) || tool.titleTokens.has(term)))
  } else if (query.snapshot) {
    // When a profile hides snapshot tools, never substitute unrelated state mutations.
    const action = query.snapshot === 'external' ? 'restore' : query.snapshot
    candidates = available.filter(tool => {
      if (tool.entry.source === 'builtin') return query.snapshot !== 'external' && tool.entry.name === 'snapshot_' + action
      const matches = (term: string) => tool.nameTokens.has(term) || tool.titleTokens.has(term)
      return matches(action) && ['backup', 'checkpoint', 'snapshot'].some(matches)
    })
  }
  if (candidates.length === 0 || query.terms.length === 0) return emptyResult(options.query)
  const hasWeatherConcept = query.terms.some(
    (term) =>
      !term.negated &&
      (WEATHER_STEMS.some((prefix) => term.raw.startsWith(prefix)) ||
        term.expansions.some((word) => WEATHER_STEMS.some((prefix) => word.startsWith(prefix)))),
  )
  const hasToolOperation = query.terms.some(
    (term) => !term.negated && [...term.actionCanons].some((canon) => TOOL_OPERATION_CANONS.has(canon)),
  )
  const hasStem = (stems: string[]) => query.terms.some(term =>
    !term.negated && stems.some(prefix => term.raw.startsWith(prefix)))
  const forecast = hasStem(FORECAST_STEMS)
  const budgetForecast = forecast && hasStem(BUDGET_STEMS)
  const financial = forecast && !hasWeatherConcept && (budgetForecast || hasStem(COST_STEMS))
  if (financial) {
    candidates = candidates.filter(tool => {
      const has = (word: string) => tool.nameTokens.has(word) || tool.titleTokens.has(word)
      return has('forecast') && has(budgetForecast ? 'budget' : 'cost')
    })
    if (!candidates.length) return emptyResult(options.query)
  }
  if ((hasWeatherConcept || (forecast && !financial)) && !hasToolOperation) {
    // A mounted weather service must not unlock financial forecasts for rain.
    candidates = candidates.filter(tool =>
      [...tool.nameTokens, ...tool.titleTokens].some(token =>
        WEATHER_TOOL_STEMS.some(prefix => token.startsWith(prefix))))
    if (!candidates.length) return emptyResult(options.query)
  }
  // R91/R106: on this catalog feedback reports and statistics are read only
  // through the console API, not through submit_feedback; a read/list question
  // about feedback (including French retour/retours) has no tool.
  if (query.asksFeedbackRead) return emptyResult(options.query)
  // R106: the server's own discovery/card/catalog and event surfaces, plus
  // event webhook subscriptions/deliveries/replay, are not catalog tasks.
  if (query.asksProtocolSurface || query.asksEventWebhookSurface) return emptyResult(options.query)

  // R13: rank with the same capability categories and keywords as capability_lookup.
  const capabilityBoost = new Map<string, number>()
  try {
    const lookup = lookupCapabilities(query.snapshot || query.language ? query.normalized : options.query, 3)
    for (const [index, match] of lookup.matches.entries()) {
      const bonus = [6, 3, 1][index] ?? 0
      if (bonus === 0) continue
      for (const tool of match.tools) capabilityBoost.set(tool.name, Math.max(capabilityBoost.get(tool.name) ?? 0, bonus))
    }
  } catch {
    // An empty or invalid query falls through to the empty result.
  }

  const preparedTerms = prepareTerms(query.terms, idf)
  const expandedWords = new Set<string>()
  for (const term of preparedTerms) {
    if (term.negated) continue
    for (const expansion of term.expansions) {
      expandedWords.add(expansion.expanded)
      expandedWords.add(expansion.stemmed)
    }
  }
  const asksLogs = preparedTerms.some(
    (term) =>
      !term.negated &&
      ['log', 'logs', 'logi', 'logow', 'logu', 'логи', 'логів', 'логі', 'лог'].includes(term.raw),
  )
  const preparedQuery: PreparedQuery = {
    normalized: query.normalized,
    primaryIntent: query.primaryIntent,
    terms: preparedTerms,
    asksAboutFailure: query.asksAboutFailure,
    asksRerun: query.asksRerun,
    gitPresence: query.gitPresence,
    asksFeedback: query.asksFeedback,
    asksCapability: query.asksCapability,
    recurringSchedule: query.recurringSchedule,
    targetsFailedTests: query.targetsFailedTests,
    firstContentIndex: preparedTerms.findIndex((term) => !term.negated && !term.actionOnly),
    expandedWords,
  }
  const compatible = query.primaryIntent ? (INTENT_COMPAT[query.primaryIntent] ?? new Set([query.primaryIntent])) : null
  const negatedOnly = new Set([...query.negatedActions].filter((value) => !query.intents.has(value)))
  const statusFamilies = new Set(
    candidates.filter((tool) => tool.action.has('status')).map((tool) => tool.prefixFamily).filter(Boolean),
  )
  const scored = candidates
    .map((tool) => {
      const siblings = familyActions.get(tool.family)
      const familyMatchesIntent = Boolean(compatible && siblings && [...siblings].some((value) => compatible.has(value)))
      const statusFamilySibling = Boolean(
        query.gitPresence && tool.prefixFamily && statusFamilies.has(tool.prefixFamily) && !tool.action.has('status'),
      )
      const trace: ScoreTrace | undefined = options.explain
        ? { actionIntent: query.primaryIntent, actionMatched: false, terms: [], events: [] }
        : undefined
      const base = scoreTool(tool, preparedQuery, { familyMatchesIntent, negatedOnly, statusFamilySibling }, trace)
      const capability = capabilityBoost.get(tool.entry.name) ?? 0
      let score = base.score + capability
      if (trace && capability > 0) trace.events.push({ kind: 'capability', op: 'add', value: capability })
      // R84: general intent refinements. Feedback reporting prefers the
      // feedback tool; recurring reminders prefer the cron creator over a
      // one-off memory note; capability questions prefer the capability lookup.
      if (query.asksFeedback && (tool.groupTokens.has('feedback') || tool.nameTokens.has('feedback'))) {
        score *= 2.5
        trace?.events.push({ kind: 'feedback_boost', op: 'multiply', value: 2.5 })
      }
      // R88: an explicit log noun prefers tools whose name carries log/logs,
      // not a same-prefix list tool (process_list vs process_logs).
      if (asksLogs && (tool.nameTokens.has('log') || tool.nameTokens.has('logs'))) {
        score *= 1.5
        trace?.events.push({ kind: 'log_tool_boost', op: 'multiply', value: 1.5 })
      }
      if (query.recurringSchedule && tool.groupTokens.has('memory')) {
        score *= 0.35
        trace?.events.push({ kind: 'recurring_memory_demote', op: 'multiply', value: 0.35 })
      }
      if (query.recurringSchedule && tool.nameTokens.has('cron') && (tool.action.has('set') || tool.nameTokens.has('create'))) {
        score *= 1.5
        trace?.events.push({ kind: 'recurring_cron_boost', op: 'multiply', value: 1.5 })
      }
      if (query.asksCapability && tool.nameTokens.has('capability') && tool.nameTokens.has('lookup')) {
        score *= 2.5
        trace?.events.push({ kind: 'capability_question_boost', op: 'multiply', value: 2.5 })
      }
      if (query.asksRerun && query.asksAboutFailure && !query.targetsFailedTests) {
        if (tool.nameTokens.has('test') && tool.action.has('run')) {
          score *= 1.4
          trace?.events.push({ kind: 'rerun_whole_suite', op: 'multiply', value: 1.4 })
        }
        if (tool.nameTokens.has('test') && tool.nameTokens.has('failed')) {
          score *= 0.65
          trace?.events.push({ kind: 'rerun_failed_target_demote', op: 'multiply', value: 0.65 })
        }
      }
      // A failure question ("what failed", "last failed test run") looks for a
      // report; destructive rerun/run tools must not win just because they share
      // the words test/run, even with a capability-category boost. An explicit
      // rerun/again request keeps the action bias.
      if (query.asksAboutFailure && !query.asksRerun && !query.asksFeedback) {
        const factor = READ_ONLY_DESCRIPTION.test(tool.entry.description) ? 1.5 : 0.5
        score *= factor
        trace?.events.push({ kind: factor > 1 ? 'failure_read_only' : 'failure_penalty', op: 'multiply', value: factor })
      }
      return { tool, ...base, score, staticScore: score, trace }
    })
    .filter((item) => item.score > 0)
  // A generic action alone ("zagraj", "ustaw", "wyślij") is not a match: if
  // none of the tools matched a non-action domain word, return the no-match
  // result instead of a confident wrong tool.
  if (scored.length === 0 || !scored.some((item) => item.contentMatched > 0)) return emptyResult(options.query)
  // A generic action verb (`find`, `search`) can match many tools with zero
  // content overlap. If the best content-matched tool is much weaker than a
  // content-free action match, the request is an unsupported topic, not a
  // confident tool match ("find a cheap flight to Rome").
  let bestOverall = 0
  let bestContent = 0
  for (const item of scored) {
    if (item.score > bestOverall) bestOverall = item.score
    if (item.contentMatched > 0 && item.score > bestContent) bestContent = item.score
  }
  if (bestContent <= 0 || bestOverall > bestContent * 1.35) return emptyResult(options.query)
  // A pure action wrapper that beats every content match ("find an Italian
  // restaurant near the train station" ranked tool_search above a weak word
  // overlap) is not a tool request.
  const topOverall = scored.reduce((best, item) => (item.score > best.score ? item : best), scored[0]!)
  if (topOverall.contentMatched === 0) return emptyResult(options.query)
  // An unsupported request with no action verb that names several unknown
  // concepts and matches only one generic word (restaurant "table" matching
  // database schema tools) is not a tool request.
  const contentTermCount = preparedQuery.terms.filter((term) => !term.negated && !term.actionOnly).length
  if (query.primaryIntent === null && contentTermCount >= 3) {
    let topContentMatched = 0
    let topContentScore = -1
    for (const item of scored) {
      if (item.contentMatched > 0 && item.score > topContentScore) {
        topContentScore = item.score
        topContentMatched = item.contentMatched
      }
    }
    if (topContentMatched <= 1) {
      const contentFirst = scored
        .filter((item) => item.contentMatched > 0)
        .sort((a, b) => b.score - a.score)[0]
      const firstToken = query.normalized.split(' ')[0] ?? ''
      const namesFirstToken =
        Boolean(firstToken) &&
        contentFirst &&
        (contentFirst.tool.finalNameToken === firstToken ||
          contentFirst.tool.finalNameStem === firstToken ||
          contentFirst.tool.finalNameToken === firstToken.replace(/s$/, ''))
      if (!namesFirstToken) return emptyResult(options.query)
    }
  }
  // R54: small usage bonus/penalty after the no-match guards, so an empty or
  // unknown request behaves exactly as before. With no usage data the boost is
  // zero and the order is identical to the baseline.
  const byName = (a: typeof scored[number], b: typeof scored[number]) =>
    a.tool.entry.name.length - b.tool.entry.name.length || a.tool.entry.name.localeCompare(b.tool.entry.name)
  const leader = options.usage && options.protectLeader !== false
    ? scored.reduce((best, item) => item.score > best.score ||
        (item.score === best.score && byName(item, best) < 0) ? item : best)
    : null
  const queryClass = options.usage ? usageQueryClass(options.query) : ''
  // Unrelated personal activity must not reorder a new class of requests.
  // Check only eligible candidates, never the entire tool registry.
  let usage = options.usage
  if (usage?.globalFallback && !scored.some(item =>
    usage?.hasPersonalHistory?.(item.tool.entry.name, queryClass))) {
    usage = usage.globalFallback()
  }
  if (usage) {
    for (const item of scored) {
      const boost = usage.boost(item.tool.entry.name, queryClass)
      item.score += boost
      if (boost) item.trace?.events.push({ kind: 'usage_boost', op: 'add', value: boost })
    }
  }
  scored.sort((a, b) => b.score - a.score || byName(a, b))
  // R54 auto-pinning (gateway profile): the most used tools that are a strong
  // match (at least 70% of the best score) go to the front in usage order; a
  // weak keyword overlap never displaces a clearly better tool. The tool list
  // itself is unchanged.
  if (usage && usage.pinned.length > 0 && scored.length > 0) {
    const pinIndex = new Map(usage.pinned.map((name, index) => [name, index]))
    const bestScore = scored[0]!.score
    if (bestScore > 0) {
      scored.sort((a, b) => {
        const aPinned = (pinIndex.get(a.tool.entry.name) ?? Infinity) !== Infinity && a.score >= bestScore * 0.7
        const bPinned = (pinIndex.get(b.tool.entry.name) ?? Infinity) !== Infinity && b.score >= bestScore * 0.7
        const ai = aPinned ? pinIndex.get(a.tool.entry.name)! : Infinity
        const bi = bPinned ? pinIndex.get(b.tool.entry.name)! : Infinity
        if (ai !== Infinity && bi !== Infinity) return ai - bi
        if (ai !== Infinity) return -1
        if (bi !== Infinity) return 1
        return 0
      })
    }
  }
  // Global popularity can order alternatives, but not displace the static
  // winner. A personal tie also needs positive feedback for this class.
  if (leader && scored[0] !== leader) {
    const first = scored[0]!
    const personalTie = first.staticScore === bestOverall &&
      usage?.hasPersonalHistory?.(first.tool.entry.name, queryClass)
    if (!personalTie) scored.unshift(scored.splice(scored.indexOf(leader), 1)[0]!)
  }
  const topCandidates = scored.slice(0, limit)
  // Use the static relevance leader, not a usage-learning bonus, so a learned
  // boost cannot make an unrelated strong match look weak relative to it. A
  // match is dropped only when both its static relevance and its final score
  // are weak; a strong learned boost keeps a useful match in the ranking.
  const leaderScore = topCandidates.reduce((best, item) => Math.max(best, item.staticScore), 0)
  const kept = topCandidates.filter(
    (item) =>
      !isWeakRelativeMatch(item.staticScore, leaderScore) ||
      !isWeakRelativeMatch(item.score, leaderScore),
  )
  options.onCutoff?.({
    threshold: leaderScore * RELATIVE_MATCH_CUTOFF,
    candidates: topCandidates.map(item => ({
      name: item.tool.entry.name, score: item.score, kept: kept.includes(item),
    })),
  })
  const dropped = topCandidates.length - kept.length
  const matches = kept.map((item) => {
    const hit = renderCompactHit(item.tool)
    if (options.explain && item.trace) {
      hit.explanation = {
        score: round(item.score),
        actionIntent: item.trace.actionIntent,
        actionMatched: item.trace.actionMatched,
        terms: item.trace.terms,
        events: item.trace.events,
      }
    }
    return hit
  })
  return {
    query: options.query,
    count: matches.length,
    matches,
    missing: null,
    nearestCategory: null,
    ...(dropped > 0 ? { dropped } : {}),
  }
}
